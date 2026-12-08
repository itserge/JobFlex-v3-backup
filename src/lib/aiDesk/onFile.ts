import "server-only";

// A CALLER THE SHOP ALREADY HAS ON FILE (2026-11-25; the AI desk audit of 2026-11-24, "connect AI Desk to existing
// automations", and the owner the next day: "how about AI desk, if it's getting connected with CRM, follow-up, check").
//
// What the check found: a visit the desk booked knew its caller (the client, or their open lead — lib/bookingBook);
// a MESSAGE did not. Every message made a new lead, so a person who rang three times was three leads; a caller who
// only asked a question and had a lead already was read as a stranger; and no message ever reached the Inbox, where
// the team answers people. Here:
//   messageOnLead   a message from a caller with an open lead joins that lead, and the team hears "called again"
//   calledAgain     a call from such a caller that booked nothing and left no message is still that lead's call
//   messageToInbox  every message the desk takes moves the person's Inbox thread to "needs a reply"
//   deskPromise     "someone will call you back", said to a CLIENT: on the promise tracker (lib/promises), so the
//                   office is reminded the day it is due (2026-11-25, with the call's result card — callResult)

import { db } from "@/lib/db";
import { appBaseUrl } from "@/lib/appUrl";
import { logActivity } from "@/lib/activityLog";
import { sendToMembersByPref } from "@/lib/notificationPrefs";
import { textOffice } from "@/lib/sms/send";
import { fileInboundCall } from "@/lib/inbox/server";
import { buildDeskMessageAgain, deskMessageAgainLine } from "@/lib/email/build/deskMessage";
import { detailsFromNotes, emailFromNotes } from "./intakeNotes";
import { againNote, callerSaid, PROMISED_NOTE } from "./onFileShared";
import { teamDay } from "./callResult";
import { dueInstant } from "@/lib/promises/shared";
import { isPageLocked } from "@/lib/customPageAccess";
import { prettyPhone } from "./shared";

type LeadOnFile = { name: string; description: string | null; address: string | null; projectType: string | null; email: string | null; assignedToId: string | null; claimedById: string | null };

const LEAD_ON_FILE = { name: true, description: true, address: true, projectType: true, email: true, assignedToId: true, claimedById: true } as const;

async function leadAndClock(organizationId: string, leadId: string): Promise<{ lead: LeadOnFile; tz: string } | null> {
  const [lead, org] = await Promise.all([
    db.lead.findFirst({ where: { id: leadId, organizationId }, select: LEAD_ON_FILE }),
    db.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } }),
  ]);
  return lead ? { lead, tz: org?.timezone || "America/New_York" } : null;
}

/** The owner, and whoever has the lead — the people a new lead's notice goes to (lib/notify notifyLeadCreated). */
async function tellTeam(organizationId: string, leadId: string, lead: LeadOnFile, input: { caller: string; phone: string; about: string; wanted?: boolean }): Promise<void> {
  const notice = { caller: input.caller, phone: prettyPhone(input.phone), about: input.about, href: `${(await appBaseUrl()).replace(/\/$/, "")}/dashboard/leads/${leadId}`, wanted: input.wanted === true };
  await textOffice(organizationId, "lead-assigned", deskMessageAgainLine(notice), { roles: ["OWNER"], alsoUserIds: [lead.assignedToId, lead.claimedById] }).catch(() => null);
  await sendToMembersByPref(organizationId, "lead-assigned", buildDeskMessageAgain(notice), { roles: ["OWNER"] }).catch(() => null);
}

/**
 * A message from a caller with an open lead: it joins the lead — dated, under what the lead already says — with
 * whatever the desk learned that the lead did not have (the address, the job, an email). The call's row points at
 * the lead. Returns the name the lead goes by. `callBack`: the desk calls them back itself (lib/aiDesk/callBack) —
 * the line says so, and the team is not asked to call.
 */
export async function messageOnLead(organizationId: string, leadId: string, callSid: string, input: { name: string; phone: string; about: string; words: string; callBack?: string }, now = new Date()): Promise<{ who: string } | null> {
  const found = await leadAndClock(organizationId, leadId);
  if (!found) return null;
  const { lead, tz } = found;
  const who = callerSaid(lead.name, input.name);
  const learned = detailsFromNotes(input.about);
  const email = emailFromNotes(input.about);
  const note = [againNote({ at: now, tz, onFile: lead.name, given: input.name, words: input.words }), input.callBack ? `Call back: they asked to be called back — the AI desk calls them ${input.callBack}.` : ""].filter(Boolean).join("\n");
  await db.lead.update({
    where: { id: leadId },
    data: {
      description: [lead.description, note].filter(Boolean).join("\n\n").slice(0, 12_000),
      ...(!lead.address && learned.address ? { address: learned.address.slice(0, 200) } : {}),
      ...(!lead.projectType && learned.job ? { projectType: learned.job.slice(0, 120) } : {}),
      ...(!lead.email && email ? { email } : {}),
    },
  });
  await db.aiPhoneCall.updateMany({ where: { callSid, organizationId }, data: { leadId, summary: input.callBack ? `Call back ${input.callBack} — ${who}: ${input.about.slice(0, 100)}` : `Message from ${who}: ${input.about.slice(0, 100)}` } });
  await logActivity({ organizationId, actorId: null, kind: "CALL", summary: input.callBack ? `${who} (${input.phone}) called again and asked the AI desk for a call back: ${input.about.slice(0, 120)}` : `${who} (${input.phone}) called again and left a message with the AI desk: ${input.about.slice(0, 120)}`, leadId, meta: { callSid, again: true } });
  if (!input.callBack) await tellTeam(organizationId, leadId, lead, { caller: who, phone: input.phone, about: input.words });
  return { who };
}

/**
 * A caller with an open lead rang, talked, booked nothing and left no message: the call is still that lead's — its
 * row points at the lead (so the transcript makes no second lead) and the lead's trail says they called. `promised`:
 * the desk told them someone would call and wrote nothing down — the lead says so and the team is told to call.
 * `wanted` (2026-11-25, lib/aiDesk/callResult wantedNote): they asked about a visit and none was booked — the lead
 * says which time they asked for, and the team is told to set one.
 */
export async function calledAgain(organizationId: string, leadId: string, callSid: string, opts: { phone: string; promised: boolean; wanted?: string | null }, now = new Date()): Promise<void> {
  const found = await leadAndClock(organizationId, leadId);
  if (!found) return;
  const { lead, tz } = found;
  const who = callerSaid(lead.name, "");
  const wanted = opts.wanted?.trim() || "";
  if (opts.promised || wanted) {
    const day = againNote({ at: now, tz, onFile: lead.name, given: "", words: PROMISED_NOTE });
    // "Called again Nov 25. <what the lead should say>"
    const note = wanted ? [day.replace(PROMISED_NOTE, wanted), opts.promised ? PROMISED_NOTE : ""].filter(Boolean).join(" ") : day;
    await db.lead.update({ where: { id: leadId }, data: { description: [lead.description, note].filter(Boolean).join("\n\n").slice(0, 12_000) } }).catch(() => null);
  }
  const trail = wanted
    ? `${who} called again and asked the AI desk about a visit — none was booked. Please call them to set a time.`
    : opts.promised
      ? `${who} called again. The AI desk told them they would be called back, and no message was written down — please call them.`
      : `${who} called again and talked with the AI desk`;
  await logActivity({ organizationId, actorId: null, kind: "CALL", summary: trail, leadId, meta: { callSid, again: true } });
  if (wanted) await tellTeam(organizationId, leadId, lead, { caller: who, phone: opts.phone, about: wanted, wanted: true });
  else if (opts.promised) await tellTeam(organizationId, leadId, lead, { caller: who, phone: opts.phone, about: PROMISED_NOTE });
}

/** A message the desk took: the person's Inbox thread — the client's own, or the one for that number — moves and
 *  waits for a reply. The call itself is already in the thread (lib/inbox/server reads AiPhoneCall by number). */
export async function messageToInbox(organizationId: string, who: { clientId: string | null; leadId: string | null; name: string; phone: string }, words: string): Promise<void> {
  await fileInboundCall(organizationId, { clientId: who.clientId, leadId: who.leadId, name: who.name, phone: who.phone }, `Message taken by the AI desk: ${words}`);
}

/**
 * "Someone will call you back", said by the desk to a CLIENT — after a message, or with nothing written down. It goes
 * on the promise tracker (lib/promises: Smart CRM → Today), nobody's in particular, so the office is reminded the day
 * it is due and once more when it is late; a call placed to the client from JobFlex closes it, or a person ticks it.
 * Due the day of the call, or the next when the call ended late in the day (callResult teamDay). One open promise of
 * the desk's per client: a second message the same day adds to the lead and the Inbox, not to this list. Callers who
 * are not clients yet have no promise row — a promise belongs to a client (ClientPromise.clientId); they are on
 * CRM → Today as leads. Not on a plan without Smart CRM, as with promises caught in messages.
 */
export async function deskPromise(organizationId: string, clientId: string, input: { callSid: string; words: string | null }, now = new Date()): Promise<boolean> {
  if (await isPageLocked(organizationId, "smart-crm")) return false;
  const open = await db.clientPromise.findFirst({ where: { organizationId, clientId, status: "OPEN", direction: "OURS", kind: "CALL", sourceKind: "CALL" }, select: { id: true } });
  if (open) return false;
  const org = await db.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } });
  const said = (input.words ?? "").replace(/\s+/g, " ").trim();
  await db.clientPromise.create({
    data: {
      organizationId,
      clientId,
      direction: "OURS",
      text: (said ? `Call them back — the AI desk took a message: ${said}` : "Call them back — the AI desk told them someone would call").slice(0, 240),
      kind: "CALL",
      dueAt: dueInstant(teamDay(now, org?.timezone || "America/New_York")),
      ownerId: null,
      sourceKind: "CALL",
      sourceId: input.callSid,
      sourceAt: now,
    },
  });
  return true;
}
