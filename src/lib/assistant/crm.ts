import "server-only";
// THE CRM BY VOICE — VOICE CONTROL, PART 2 (owner, 2026-12-08: "full control to follow up leads … full voice control of
// CRM, control everything with voice"). The things a person does on the Leads page, a client's page and the Inbox,
// said instead of tapped — each through the page's own core, so the Operator and the page can never disagree:
//
//   add_note      "note on Dana: she wants composite, call after 5" — a note on the lead's or the client's record (the
//                 client page's Activity, the lead page's trail). Read back word for word: a misheard note is caught.
//   lead_owner    "give Dana's lead to Mike", "I'll take the Lee lead" — lib/leads/assign: the lead becomes theirs and
//                 they hear it by text and email. A manager gives any lead; a sales rep only takes one for themselves.
//   lead_status   "mark Dana contacted", "the Lee lead is lost", "we won the Smith deck" — lib/leads/status, the page's
//                 own move: a rep's own leads only, the first "contacted" stops the speed-to-lead clock.
//   inbox_mark    "close Olga's conversation", "mark John's message urgent", "I'll take that one" — the Inbox's own
//                 buttons. It reaches nobody and is undone the same way, so it is done at once (like cancel_reminder).
//   smartbook     "have SmartBook offer Dana times", "pause SmartBook for Dana" — the lead page's SmartBook card:
//                 Offer times (a new conversation, or a closed one started again) and Pause. Offering times texts or
//                 emails the lead, so it is read back first.
//
// Every refusal is a sentence the Operator can say as it is, and it comes BEFORE any read-back.
import { z } from "zod";
import { db } from "@/lib/db";
import type { ReadTool, WriteTool } from "@/lib/assistant/tools";
import type { AssistantActor } from "@/lib/assistant/actor";
import { contactNamed } from "@/lib/assistant/contact";
import { findClientForLead } from "@/lib/leadClient";
import { logActivity } from "@/lib/activityLog";
import { isPageLocked } from "@/lib/customPageAccess";
import { isSalesRole } from "@/lib/orgContext";
import { giveLeadAs, leadPeople, type TeamMember } from "@/lib/leads/assign";
import { setLeadStatusAs } from "@/lib/leads/status";
import { salesCanTouchLead } from "@/lib/leads/salesAccess";
import { setThreadStatus, setThreadUrgent } from "@/lib/inbox/server";
import { leadSmartBook } from "@/lib/smartbook/office";
import { offerTimesByHand, pauseSmartBook, restartSmartBook } from "@/lib/smartbook/engine";

const ID = z.string().min(1).max(64);
const NAME = z.string().min(1).max(120);
const WHO = z.enum(["client", "lead"]).nullable();

const first = (name: string) => name.trim().split(/\s+/)[0] || name;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const by = (actor: AssistantActor) => ({ actorId: actor.userId, who: actor.userName?.trim() || "Someone on your team" });

// ── add_note ─────────────────────────────────────────────────────────────────

const NOTE_MAX = 600;
const noteArgs = z.object({
  name: NAME.describe("the person's name as said"),
  who: WHO.describe("client or lead when they said which; null when they didn't — both are searched"),
  id: ID.nullable().describe("the client's or the lead's id when a look-up in this conversation gave it; null otherwise"),
  note: z.string().min(2).max(NOTE_MAX).describe("the note, in their words, tidied — what to remember about this person"),
});
type NoteArgs = z.infer<typeof noteArgs>;
const notePayload = z.object({ what: z.enum(["client", "lead"]), id: ID, name: z.string(), clientId: z.string().nullable(), note: z.string() });

const addNote: WriteTool<NoteArgs, z.infer<typeof notePayload>> = {
  kind: "write",
  name: "add_note",
  need: "clients.write",
  card: {
    label: "Note",
    purpose: "A note on a lead's or a client's record — what to remember about them — seen on their page by the whole team.",
    when: "'Note on Dana: she wants composite, call after 5', 'add a note to the Lee lead that the gate code is 4411', 'remember that Olga's dog is in the yard': add_note(name, who, id, note). Write the note as they said it, tidied; never add what they didn't say. A client's phone, email or address is update_client / update_lead, not a note.",
    objects: ["client", "lead"],
    effect: "record",
    group: "people",
    version: 1,
    since: "2026-12-09",
    samples: [
      { say: "note on Dana Lee: she wants composite and prefers calls after 5", args: { name: "Dana Lee", who: null, id: null, note: "Wants composite. Prefers calls after 5 PM." } },
      { say: "add a note to the Smith client that the gate code is 4411", args: { name: "Smith", who: "client", id: null, note: "Gate code is 4411." } },
    ],
  },
  description:
    "Add a note to ONE lead's or client's record: what to remember about them (what they want, when to call, the gate code, the dog). The whole team sees it on their page — a client's Activity, a lead's trail. Read back word for word, kept on a yes. Not for their phone, email or address (update_client / update_lead), not a message to them (send_message), not a reminder to yourself (remind_me).",
  params: noteArgs,
  payload: notePayload,
  async plan({ actor }, a) {
    const got = await contactNamed(actor, { name: a.name, who: a.who, id: a.id }, { prefer: "open-lead" });
    if (!got.ok) return got;
    const c = got.c;
    const note = a.note.replace(/\s+/g, " ").trim().slice(0, NOTE_MAX);
    // A lead who is already a client: the note is on both, so it is seen from either page.
    const asClient = c.what === "lead" ? await findClientForLead(actor.organizationId, { email: c.email, phone: c.phone }).catch(() => null) : null;
    return {
      ok: true,
      payload: { what: c.what, id: c.id, name: c.name, clientId: c.what === "client" ? c.id : (asClient?.id ?? null), note },
      readback: `Note on ${c.name} (${c.what}): "${note}"`,
    };
  },
  async execute({ actor }, p) {
    await logActivity({
      organizationId: actor.organizationId,
      actorId: actor.userId,
      kind: "NOTE",
      summary: `Note: ${p.note}`,
      leadId: p.what === "lead" ? p.id : null,
      clientId: p.clientId,
      meta: { by: "operator" },
    });
    return { say: `Noted on ${p.name}'s ${p.what === "lead" ? "lead" : "record"}.`, result: p.what === "lead" ? { leadId: p.id } : { clientId: p.id } };
  },
};

// ── lead_owner ───────────────────────────────────────────────────────────────

/** The teammate the words name: "me", or every word of what was said in their name. */
export function memberNamed(team: readonly TeamMember[], said: string, selfId: string): { ok: true; m: TeamMember } | { ok: false; say: string } {
  const w = norm(said);
  if (/^(?:me|myself|i|mine|my self)$/.test(w)) {
    const me = team.find((m) => m.userId === selfId);
    return me ? { ok: true, m: me } : { ok: false, say: "You don't work leads in this company." };
  }
  const words = w.split(" ").filter(Boolean);
  if (!words.length) return { ok: false, say: "Who should get it? Say their name." };
  const hits = team.filter((m) => {
    const n = ` ${norm(m.name)} `;
    return words.every((x) => n.includes(` ${x}`));
  });
  if (hits.length === 1) return { ok: true, m: hits[0] };
  if (!hits.length) return { ok: false, say: `Nobody named ${said.trim()} works leads here. ${team.length ? `The team: ${team.slice(0, 6).map((m) => m.name).join(", ")}.` : ""}`.trim() };
  return { ok: false, say: `Which one? ${hits.slice(0, 4).map((m, i) => `${i + 1}. ${m.name}`).join(" ")}` };
}

const ownerArgs = z.object({
  name: NAME.describe("the lead's name as said"),
  id: ID.nullable().describe("the lead's id when a look-up in this conversation gave it; null otherwise"),
  to: z.string().min(1).max(80).describe("who gets it: a teammate's name as said, or \"me\" when they take it themselves"),
});
type OwnerArgs = z.infer<typeof ownerArgs>;
const ownerPayload = z.object({ leadId: ID, name: z.string(), toUserId: ID, toName: z.string(), self: z.boolean() });

const leadOwner: WriteTool<OwnerArgs, z.infer<typeof ownerPayload>> = {
  kind: "write",
  name: "lead_owner",
  need: "leads.write",
  card: {
    label: "Give a lead",
    purpose: "Put a lead in one person's hands — a salesperson, a manager, or yourself — who then hears about it by text and email.",
    when: "'Give Dana's lead to Mike', 'assign the Lee lead to Sarah', 'I'll take the new deck lead', 'claim Dana': lead_owner(name, id, to) — to = the teammate's name, or \"me\". Only an owner or a manager gives a lead to someone else.",
    objects: ["lead"],
    effect: "record",
    group: "people",
    version: 1,
    since: "2026-12-09",
    samples: [
      { say: "give Dana Lee's lead to Mike", args: { name: "Dana Lee", id: null, to: "Mike" } },
      { say: "I'll take the Lee lead", args: { name: "Lee", id: null, to: "me" } },
    ],
  },
  description:
    "Give ONE lead to one person on the team (or take it yourself): the lead becomes theirs — assigned to them and claimed by them, out of the shared pool if it was new — and they get a text and an email about it (their own notification settings). Read back, done on a yes. Only owners and managers give a lead to someone else; a sales rep can take a new lead, or one already theirs. The crew and estimators don't get leads. A Lead Center lead must be accepted on its page first.",
  params: ownerArgs,
  payload: ownerPayload,
  async plan({ actor }, a) {
    const got = await contactNamed(actor, { name: a.name, who: "lead", id: a.id }, { prefer: "open-lead" });
    if (!got.ok) return got;
    const c = got.c;
    const team = await leadPeople(actor.organizationId);
    const m = memberNamed(team, a.to, actor.userId);
    if (!m.ok) return m;
    const self = m.m.userId === actor.userId;
    if (isSalesRole(actor.role) && !self) return { ok: false, say: "Only an owner or a manager can give a lead to someone else. You can take a lead for yourself." };
    const lead = await db.lead.findFirst({ where: { id: c.id, organizationId: actor.organizationId }, select: { assignedToId: true, claimedById: true, status: true } });
    if (!lead) return { ok: false, say: "I couldn't find that lead." };
    if (isSalesRole(actor.role) && !salesCanTouchLead(lead, actor.userId)) return { ok: false, say: `${c.name} is another rep's lead — only a manager can move it.` };
    if (lead.assignedToId === m.m.userId && lead.claimedById === m.m.userId) return { ok: false, say: `${c.name}'s lead is already ${self ? "yours" : `${m.m.name}'s`}.` };
    return {
      ok: true,
      payload: { leadId: c.id, name: c.name, toUserId: m.m.userId, toName: m.m.name, self },
      readback: self ? `Take ${c.name}'s lead yourself.` : `Give ${c.name}'s lead to ${m.m.name} — they get a text and an email about it.`,
    };
  },
  async execute({ actor, now }, p) {
    const r = await giveLeadAs({ organizationId: actor.organizationId, userId: actor.userId, role: actor.role, name: actor.userName }, p.leadId, p.toUserId, now);
    if (!r.ok) throw new Error(r.error);
    if (r.unchanged) return { say: `${p.name}'s lead was already ${p.self ? "yours" : `${p.toName}'s`}.`, result: { leadId: p.leadId } };
    return { say: p.self ? `${p.name}'s lead is yours now.` : `${p.name}'s lead is ${first(p.toName)}'s now — they've been told.`, result: { leadId: p.leadId } };
  },
};

// ── lead_status ──────────────────────────────────────────────────────────────

const STATUS_SAID = { contacted: "CONTACTED", quoted: "QUOTED", won: "WON", lost: "LOST", archived: "ARCHIVED", new: "NEW" } as const;
type StatusSaid = keyof typeof STATUS_SAID;
const STATUS_WORDS: Record<StatusSaid, string> = { contacted: "contacted", quoted: "quoted", won: "won", lost: "lost", archived: "archived", new: "new again" };

const statusArgs = z.object({
  name: NAME.describe("the lead's name as said"),
  id: ID.nullable().describe("the lead's id when a look-up in this conversation gave it; null otherwise"),
  status: z.enum(["contacted", "quoted", "won", "lost", "archived", "new"]).describe("where the lead is now: contacted (we've talked), quoted (an estimate went), won, lost, archived (put away), new (back to new)"),
});
type StatusArgs = z.infer<typeof statusArgs>;
const statusPayload = z.object({ leadId: ID, name: z.string(), status: z.enum(["contacted", "quoted", "won", "lost", "archived", "new"]) });

const leadStatus: WriteTool<StatusArgs, z.infer<typeof statusPayload>> = {
  kind: "write",
  name: "lead_status",
  need: "leads.write",
  card: {
    label: "Lead status",
    purpose: "Move a lead along: contacted, quoted, won, lost or archived — as the Leads page does.",
    when: "'Mark Dana contacted', 'the Lee lead is lost', 'we won the Smith deck', 'archive the spam lead': lead_status(name, id, status). A proposal's deal stage is move_deal, not this.",
    objects: ["lead"],
    effect: "record",
    group: "people",
    version: 1,
    since: "2026-12-09",
    samples: [
      { say: "mark Dana Lee contacted", args: { name: "Dana Lee", id: null, status: "contacted" } },
      { say: "the Lee lead is lost", args: { name: "Lee", id: null, status: "lost" } },
    ],
  },
  description:
    "Move ONE lead to a new status, as the Leads page does: contacted (someone talked with them — this stops the speed-to-lead clock), quoted, won, lost, archived, or back to new. Read back, done on a yes. A sales rep moves only their own leads. A proposal's place in the pipeline is move_deal.",
  params: statusArgs,
  payload: statusPayload,
  async plan({ actor }, a) {
    const got = await contactNamed(actor, { name: a.name, who: "lead", id: a.id }, { prefer: "open-lead" });
    if (!got.ok) return got;
    const c = got.c;
    const lead = await db.lead.findFirst({ where: { id: c.id, organizationId: actor.organizationId }, select: { status: true } });
    if (!lead) return { ok: false, say: "I couldn't find that lead." };
    if (lead.status === STATUS_SAID[a.status]) return { ok: false, say: `${c.name}'s lead is already ${STATUS_WORDS[a.status]}.` };
    return { ok: true, payload: { leadId: c.id, name: c.name, status: a.status }, readback: `Mark ${c.name}'s lead ${STATUS_WORDS[a.status]} (it was ${lead.status.toLowerCase()}).` };
  },
  async execute({ actor }, p) {
    const r = await setLeadStatusAs({ organizationId: actor.organizationId, userId: actor.userId, role: actor.role }, p.leadId, STATUS_SAID[p.status]);
    if (!r.ok) throw new Error(r.reason === "not-yours" ? `${p.name} is another rep's lead — only they or a manager can move it.` : "That lead isn't here any more.");
    return { say: r.unchanged ? `${p.name}'s lead was already ${STATUS_WORDS[p.status]}.` : `Done — ${p.name}'s lead is ${STATUS_WORDS[p.status]}.`, result: { leadId: p.leadId } };
  },
};

// ── inbox_mark ───────────────────────────────────────────────────────────────

type MarkArgs = { name: string; who: "client" | "lead" | null; id: string | null; mark: "close" | "reopen" | "urgent" | "not_urgent" | "mine" };
const MARK_DONE: Record<MarkArgs["mark"], (n: string) => string> = {
  close: (n) => `Closed ${n}'s conversation in the Inbox.`,
  reopen: (n) => `${n}'s conversation is open again in the Inbox.`,
  urgent: (n) => `${n}'s conversation is marked urgent.`,
  not_urgent: (n) => `${n}'s conversation is no longer urgent.`,
  mine: (n) => `${n}'s conversation is yours now — it's under Mine in the Inbox.`,
};

/** "Close Olga's conversation" reaches nobody and is undone the same way (the Inbox's own buttons), so it is done at
 *  once — a read-shaped tool, as cancel_reminder is. */
const inboxMark: ReadTool<MarkArgs> = {
  kind: "read",
  name: "inbox_mark",
  need: "clients.write",
  card: {
    label: "Inbox: close, urgent, mine",
    purpose: "Close or reopen a client's or a lead's conversation in the Inbox, mark it urgent or not, or take it as yours — the Inbox's own buttons.",
    when: "'Close Olga's conversation', 'mark John's message urgent', 'it's not urgent any more', 'reopen Dana's thread', 'I'll take Olga's conversation': inbox_mark(name, who, id, mark). Done at once — nothing to confirm; say what was done.",
    objects: ["client", "lead"],
    // (read-shaped, as cancel_reminder: it reaches nobody and the Inbox undoes it the same way — no yes)
    effect: "read",
    group: "people",
    version: 1,
    since: "2026-12-09",
    samples: [
      { say: "close Olga's conversation", args: { name: "Olga", who: null, id: null, mark: "close" } },
      { say: "mark John Smith's message urgent", args: { name: "John Smith", who: null, id: null, mark: "urgent" } },
    ],
  },
  description:
    "Change ONE conversation in the Inbox: close it (answered, nothing more to do — closing also takes urgent off), reopen it, mark it urgent or not urgent, or take it as yours (it shows under Mine). Done at once: it reaches nobody and the Inbox undoes it the same way.",
  params: z.object({
    name: NAME.describe("the person's name as said"),
    who: WHO.describe("client or lead when they said which; null when they didn't"),
    id: ID.nullable().describe("the client's or the lead's id when a look-up gave it; null otherwise"),
    mark: z.enum(["close", "reopen", "urgent", "not_urgent", "mine"]).describe("close, reopen, urgent, not_urgent, or mine (take it as yours)"),
  }),
  async run({ actor }, a) {
    const org = actor.organizationId;
    if (await isPageLocked(org, "smart-crm").catch(() => false)) return { notAllowed: "The Inbox isn't in your plan yet (Settings → Billing)." };
    const got = await contactNamed(actor, { name: a.name, who: a.who, id: a.id }, { prefer: "client" });
    if (!got.ok) return { notDone: got.say };
    const c = got.c;
    const asClient = c.what === "lead" ? await findClientForLead(org, { email: c.email, phone: c.phone }).catch(() => null) : null;
    const thread = await db.clientThread.findFirst({
      where: { organizationId: org, OR: [c.what === "client" ? { clientId: c.id } : { leadId: c.id }, ...(asClient ? [{ clientId: asClient.id }] : [])] },
      orderBy: { lastAt: "desc" },
      select: { id: true, status: true, urgent: true, assignedToId: true },
    });
    if (!thread) return { notDone: `There's no conversation with ${c.name} in the Inbox yet.` };
    const already =
      (a.mark === "close" && thread.status === "CLOSED") ||
      (a.mark === "reopen" && thread.status !== "CLOSED") ||
      (a.mark === "urgent" && thread.urgent) ||
      (a.mark === "not_urgent" && !thread.urgent) ||
      (a.mark === "mine" && thread.assignedToId === actor.userId);
    if (already) return { done: true, say: `${c.name}'s conversation already is ${a.mark === "close" ? "closed" : a.mark === "reopen" ? "open" : a.mark === "urgent" ? "urgent" : a.mark === "not_urgent" ? "not urgent" : "yours"}.` };
    if (a.mark === "close" || a.mark === "reopen") await setThreadStatus(thread.id, org, a.mark === "close" ? "CLOSED" : "OPEN");
    else if (a.mark === "urgent" || a.mark === "not_urgent") await setThreadUrgent(thread.id, org, a.mark === "urgent");
    else await db.clientThread.updateMany({ where: { id: thread.id, organizationId: org }, data: { assignedToId: actor.userId } });
    return { done: true, say: MARK_DONE[a.mark](c.name), page: "/dashboard/inbox" };
  },
};

// ── smartbook ────────────────────────────────────────────────────────────────

const bookArgs = z.object({
  name: NAME.describe("the lead's name as said"),
  id: ID.nullable().describe("the lead's id when a look-up in this conversation gave it; null otherwise"),
  step: z.enum(["offer", "pause"]).describe("offer = SmartBook texts or emails them open times to book a visit (starts again if it had stopped); pause = SmartBook stops writing to them"),
});
type BookArgs = z.infer<typeof bookArgs>;
const bookPayload = z.object({ leadId: ID, name: z.string(), step: z.enum(["offer", "restart", "pause"]) });

const smartBook: WriteTool<BookArgs, z.infer<typeof bookPayload>> = {
  kind: "write",
  name: "smartbook",
  need: "leads.write",
  card: {
    label: "SmartBook",
    purpose: "Have SmartBook offer a lead open times to book a visit, by text or email — or pause it for that lead.",
    when: "'Have SmartBook offer Dana times', 'send the Lee lead times to book', 'let SmartBook book Mike', 'pause SmartBook for Dana', 'stop SmartBook with the Lee lead': smartbook(name, id, step). Offering times writes to the lead, so it is read back.",
    objects: ["lead"],
    effect: "message",
    group: "people",
    version: 1,
    since: "2026-12-09",
    samples: [
      { say: "have SmartBook offer Dana Lee times", args: { name: "Dana Lee", id: null, step: "offer" } },
      { say: "pause SmartBook for the Lee lead", args: { name: "Lee", id: null, step: "pause" } },
    ],
  },
  description:
    "SmartBook for ONE lead — the lead page's SmartBook card. offer: SmartBook texts (when they agreed to texts) or emails them a few open times from the calendar to book a visit, and carries the conversation on (a new conversation, or one that had stopped started again). pause: SmartBook stops writing to them until it is offered again. Read back, done on a yes.",
  params: bookArgs,
  payload: bookPayload,
  async plan({ actor }, a) {
    const org = actor.organizationId;
    const got = await contactNamed(actor, { name: a.name, who: "lead", id: a.id }, { prefer: "open-lead" });
    if (!got.ok) return got;
    const c = got.c;
    // The lead page's own card says what may be done (lib/smartbook/office) — the same buttons, the same refusals.
    const view = await leadSmartBook(org, c.id).catch(() => null);
    if (!view) return { ok: false, say: `SmartBook can't work with ${c.name}'s lead right now.` };
    const where = view.headline.replace(/\.$/, "");
    if (a.step === "pause") {
      if (!view.can.pause) return { ok: false, say: `SmartBook isn't writing to ${c.name} right now (${where}).` };
      return { ok: true, payload: { leadId: c.id, name: c.name, step: "pause" }, readback: `Pause SmartBook for ${c.name} — it stops writing to them.` };
    }
    if (await isPageLocked(org, "smartbook").catch(() => false)) return { ok: false, say: "SmartBook isn't on your plan yet (Settings → Billing)." };
    if (!view.can.offer && !view.can.restart) return { ok: false, say: `SmartBook is already talking with ${c.name}: ${view.headline}` };
    if (view.can.offer && view.blocked) return { ok: false, say: `SmartBook can't offer ${c.name} times: ${view.blocked}` };
    const how = c.phone && c.email ? "by text or email" : c.phone ? "by text" : "by email";
    return {
      ok: true,
      payload: { leadId: c.id, name: c.name, step: view.can.restart ? "restart" : "offer" },
      readback: `${view.can.restart ? "Start SmartBook again for" : "Have SmartBook offer"} ${c.name} open times ${how} to book a visit.`,
    };
  },
  async execute({ actor }, p) {
    const org = actor.organizationId;
    if (p.step === "pause") {
      const ok = await pauseSmartBook(org, p.leadId, by(actor));
      if (!ok) throw new Error(`SmartBook isn't writing to ${p.name} right now.`);
      return { say: `SmartBook is paused for ${p.name}.`, result: { leadId: p.leadId } };
    }
    const r = p.step === "restart" ? await restartSmartBook(org, p.leadId, by(actor)) : await offerTimesByHand(p.leadId, by(actor));
    if (!r.ok) throw new Error(r.error);
    const view = await leadSmartBook(org, p.leadId).catch(() => null);
    return { say: `SmartBook sent ${p.name} open times${view?.channel ? ` by ${view.channel}` : ""}. Their answer lands on the lead's page.`, result: { leadId: p.leadId } };
  },
};

export const CRM_TOOLS = [addNote, leadOwner, leadStatus, inboxMark, smartBook] as const;
