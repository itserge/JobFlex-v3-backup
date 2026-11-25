// Phone — the ONE loader both editions read.
//
// /dashboard/phone (desktop sheet + handheld build behind the viewport switch)
// and the /mobile-phone-v2 preview route call this. The call log, the three
// stat figures, the Twilio configuration state and the webhook URL are all
// read here — the same four queries, the same `await isTwilioEnabled()` check and
// the same `TWILIO_APP_URL ?? appBaseUrl()` webhook the archived classic page
// used, so both editions describe the same line.

import { redirect } from "next/navigation";
import { NoOrgError, UnauthorizedError, requireOrg } from "@/lib/orgContext";
import { db } from "@/lib/db";
import { appBaseUrl } from "@/lib/appUrl";
import { isTwilioEnabled } from "@/lib/sdk/twilio";
import { relative } from "@/lib/format";
import type { CallOutcome } from "@/lib/aiDesk/liveCall";
import { DESK_OUTCOME_LABEL, deskOutcomeWord, minutesOf, prettyPhone } from "@/lib/aiDesk/shared";
import { deskStripFor } from "@/lib/aiDesk/strip";
import { recordingPath } from "@/lib/aiDesk/recording";
import { capturedRows, type CapturedRow } from "@/lib/aiDesk/intakeNotes";
import { readDeskUse } from "@/lib/aiDesk/usage";
import type { PhoneContentProps } from "@/components/v3/phone-blueprint/phone-content";
import type { Call, CallDesk, CallScriptLine } from "@/components/v3/phone-blueprint/phone-data";
import { zoneName } from "@/lib/companyClock";
import { cleanAsks, NOTHING_AFTER, resultView, type AfterCall } from "@/lib/aiDesk/callResult";
import { callBackKey, parseCallBack, type CallBack } from "@/lib/aiDesk/callBackShared";
import { toE164 } from "@/lib/phone";

export type PhoneProps = PhoneContentProps;

/** Speaker prefixes a transcript may carry, and which side of the sheet each
 *  belongs on. Twilio's raw transcription has no labels at all; OpenAI-shaped
 *  and hand-pasted transcripts usually do. */
const SPEAKER_LINE = /^([A-Za-z][A-Za-z ]{0,14}?)\s*[:：]\s*(.+)$/;
const AGENT_SPEAKERS = new Set(["agent", "shop", "rep", "receptionist", "you", "assistant", "ai"]);
/** The AI desk's own side of a call it answered (lib/aiDesk/liveCall writes "Desk: …"). */
const DESK_SPEAKERS = new Set(["desk", "ai desk"]);

/**
 * Split a transcript into the sheet's two-column script.
 *
 * All-or-nothing on purpose: if ANY non-blank line lacks a speaker prefix the
 * text is not a labelled dialogue, and guessing would attribute half a
 * conversation to the wrong person. The caller then renders `transcript` as one
 * block instead — which is what the classic sheet did with every transcript.
 */
function parseTranscript(raw: string | null): CallScriptLine[] {
  if (!raw) return [];
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  const out: CallScriptLine[] = [];
  for (const line of lines) {
    const m = SPEAKER_LINE.exec(line);
    if (!m) return [];
    const key = m[1].trim().toLowerCase();
    const who = DESK_SPEAKERS.has(key) ? "desk" : AGENT_SPEAKERS.has(key) ? "agent" : "caller";
    out.push([who, m[2].trim()]);
  }
  return out;
}

/**
 * @param nextPath where the login redirect should return to — the route that
 *   called this, so a preview URL comes back to the preview.
 */
export async function loadPhoneProps(nextPath: string): Promise<PhoneProps> {
  let organizationId: string;
  try {
    const ctx = await requireOrg();
    organizationId = ctx.organizationId;
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      redirect(`/auth/login?next=${encodeURIComponent(nextPath)}`);
    }
    if (err instanceof NoOrgError) redirect("/dashboard?error=forbidden");
    throw err;
  }

  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const startOfWeek = new Date();
  startOfWeek.setDate(startOfWeek.getDate() - 7);

  const [calls, todayCount, weekCount, leadsCreated, use, strip, org] = await Promise.all([
    db.aiPhoneCall.findMany({
      where: { organizationId },
      orderBy: { startedAt: "desc" },
      take: 100,
    }),
    db.aiPhoneCall.count({ where: { organizationId, startedAt: { gte: startOfDay } } }),
    db.aiPhoneCall.count({ where: { organizationId, startedAt: { gte: startOfWeek } } }),
    db.aiPhoneCall.count({
      where: { organizationId, leadId: { not: null }, startedAt: { gte: startOfWeek } },
    }),
    readDeskUse(organizationId),
    deskStripFor(organizationId).catch(() => null),
    db.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } }),
  ]);

  // What the AI desk did on each call it answered (2026-10-13): the outcome rows the
  // voice server posted (SyncState `callout:<sid>`, no schema change) and the visits it
  // booked, so a row can say "booked a visit" and open it on the calendar.
  const outcomes = new Map<string, CallOutcome>();
  if (calls.length) {
    const rows = await db.syncState.findMany({ where: { key: { in: calls.map((c) => `callout:${c.callSid}`) } }, select: { key: true, cursor: true } });
    for (const r of rows) {
      try {
        outcomes.set(r.key.slice("callout:".length), JSON.parse(r.cursor) as CallOutcome);
      } catch {
        /* an unreadable row shows as a call the desk did not take */
      }
    }
  }
  // Who was on the line: the lead the call is on (a call the desk took, or one turned into a lead).
  const leadIds = Array.from(new Set(calls.map((c) => c.leadId).filter((x): x is string => !!x)));
  const leads = leadIds.length
    ? await db.lead.findMany({
        where: { id: { in: leadIds }, organizationId },
        select: { id: true, name: true, phone: true, email: true, address: true, description: true, scope: true, status: true, contactedAt: true, assignedTo: { select: { name: true } }, claimedBy: { select: { name: true } } },
      })
    : [];
  const nameByLead = new Map(leads.map((l) => [l.id, l.name?.trim() || null]));
  const leadById = new Map(leads.map((l) => [l.id, l]));
  const apptIds = Array.from(outcomes.values()).map((o) => o.appointmentId).filter((x): x is string => !!x);
  // …and who the visit is with (2026-11-21): the person it is assigned to, or the one whose reserved hours it was made in.
  const appts = apptIds.length
    ? await db.appointment.findMany({
        where: { id: { in: apptIds }, organizationId },
        select: { id: true, startsAt: true, createdBy: { select: { name: true } }, assignments: { select: { worker: { select: { displayName: true, user: { select: { name: true } } } } }, take: 1 } },
      })
    : [];
  const withOf = (a: (typeof appts)[number]): string | null => (a.assignments[0]?.worker.user?.name || a.assignments[0]?.worker.displayName || a.createdBy?.name || "").trim().split(/\s+/)[0] || null;
  const apptById = new Map(appts.map((a) => [a.id, a]));
  const tz = org?.timezone || "America/New_York";

  // THE RESULT CARD (2026-11-25, lib/aiDesk/callResult): the result, why, the next step, who, by when — and whether
  // that step is still open, read from what happened with the caller since: a visit booked for them, the lead
  // reached, a call placed to their number, an answer from the Inbox, the lead closed, the desk's own call back.
  const deskCalls = calls.filter((c) => outcomes.has(c.callSid));
  const oldest = deskCalls.length ? new Date(Math.min(...deskCalls.map((c) => c.startedAt.getTime()))) : null;
  const deskLeadIds = Array.from(new Set(deskCalls.map((c) => c.leadId).filter((x): x is string => !!x)));
  const [laterVisits, answered, callBackRows] = await Promise.all([
    oldest && deskLeadIds.length
      ? db.appointment.findMany({ where: { organizationId, leadId: { in: deskLeadIds }, status: { not: "CANCELED" }, createdAt: { gte: oldest } }, select: { id: true, leadId: true, createdAt: true }, orderBy: { createdAt: "asc" }, take: 500 }).catch(() => [])
      : Promise.resolve([]),
    oldest ? db.clientThread.findMany({ where: { organizationId, lastDirection: "OUT", lastAt: { gte: oldest }, phone: { not: null } }, select: { phone: true, lastAt: true }, take: 300 }).catch(() => []) : Promise.resolve([]),
    deskLeadIds.length ? db.syncState.findMany({ where: { key: { in: deskLeadIds.map((id) => callBackKey(organizationId, id)) } }, select: { cursor: true } }).catch(() => []) : Promise.resolve([]),
  ]);
  const callBackByLead = new Map<string, CallBack>();
  for (const r of callBackRows) {
    const cb = parseCallBack(r.cursor);
    if (cb) callBackByLead.set(cb.leadId, cb);
  }
  const answeredBy = new Map<string, Date>();
  for (const t of answered) {
    const n = toE164(t.phone ?? "");
    if (n && (!answeredBy.has(n) || answeredBy.get(n)! < t.lastAt)) answeredBy.set(n, t.lastAt);
  }
  // A call that went out to them AND reached them: the other end spoke (or, on a call from before that was kept, it
  // ran long enough to be a talk). A call nobody picked up settles nothing.
  const reached = (c: (typeof calls)[number]): boolean => {
    const o = outcomes.get(c.callSid);
    if (o && (o.appointmentId || o.messageTaken || o.spoke === true)) return true;
    return typeof o?.spoke === "boolean" ? false : (c.durationSeconds ?? 0) >= 45;
  };
  const outgoing = calls.filter((c) => c.direction === "OUTBOUND" && reached(c)).map((c) => ({ to: toE164(c.toNumber), at: c.startedAt }));
  const first = (name: string | null | undefined): string | null => (name ?? "").trim().split(/\s+/)[0] || null;
  /** A minute's grace: what the call itself wrote as it ended is not "since". */
  const GRACE_MS = 120_000;
  const afterOf = (c: (typeof calls)[number], o: CallOutcome): AfterCall => {
    const ended = (c.endedAt ?? c.startedAt).getTime() + GRACE_MS;
    const lead = c.leadId ? leadById.get(c.leadId) : null;
    const number = toE164(c.direction === "OUTBOUND" ? c.toNumber : c.fromNumber);
    const visit = c.leadId ? laterVisits.find((v) => v.leadId === c.leadId && v.id !== o.appointmentId && v.createdAt.getTime() > ended) : null;
    const called = number ? outgoing.filter((x) => x.to === number && x.at.getTime() > ended).sort((a, b) => a.at.getTime() - b.at.getTime())[0] : null;
    const reply = number ? answeredBy.get(number) : null;
    const cb = c.leadId ? callBackByLead.get(c.leadId) : null;
    return {
      ...NOTHING_AFTER,
      visitAt: visit?.createdAt ?? null,
      reachedAt: lead?.contactedAt && lead.contactedAt.getTime() > ended ? lead.contactedAt : null,
      calledAt: called?.at ?? null,
      answeredAt: reply && reply.getTime() > ended ? reply : null,
      closed: !!lead && ["WON", "LOST", "ARCHIVED"].includes(lead.status),
      callBack: cb && cb.fromCallSid === c.callSid ? { status: cb.status, note: cb.note } : null,
    };
  };
  const now = new Date();
  const resultOf = (c: (typeof calls)[number], o: CallOutcome) => {
    const a = o.appointmentId ? apptById.get(o.appointmentId) : null;
    const lead = c.leadId ? leadById.get(c.leadId) : null;
    return resultView(
      {
        direction: c.direction === "OUTBOUND" ? "OUTBOUND" : "INBOUND",
        outcome: o.outcome,
        at: c.endedAt ?? c.startedAt,
        booked: o.appointmentId ? { startsAt: a?.startsAt ?? null, with: a ? withOf(a) : null } : null,
        messageTaken: o.messageTaken,
        callBackAt: o.callBackAt ? new Date(o.callBackAt) : null,
        promised: o.promised === true,
        asks: cleanAsks(o.asks),
        spoke: typeof o.spoke === "boolean" ? o.spoke : null,
        error: typeof o.error === "string" && o.error ? o.error : null,
        owner: first(lead?.assignedTo?.name) ?? first(lead?.claimedBy?.name),
      },
      afterOf(c, o),
      now,
      tz,
    );
  };

  const deskOf = (c: (typeof calls)[number]): CallDesk | null => {
    const o = outcomes.get(c.callSid);
    if (!o) return null;
    const word = deskOutcomeWord(o);
    const a = o.appointmentId ? apptById.get(o.appointmentId) : null;
    const result = resultOf(c, o);
    return {
      word,
      // The row says the result (2026-11-25): "wanted a visit — not booked" was "answered" until now.
      label: result.label || DESK_OUTCOME_LABEL[word],
      result,
      seconds: o.seconds,
      // On the company's clock, and said so (2026-11-25): the calendar draws the same visit on the device's clock, and
      // the two were read as one ("10:00 AM" on the call, "7:00 AM" on the calendar — lib/companyClock).
      appointment: a ? { id: a.id, when: `${a.startsAt.toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: tz })} · ${zoneName(tz)}`, date: localDate(a.startsAt, tz), with: withOf(a) } : null,
      error: typeof o.error === "string" && o.error ? o.error : null,
    };
  };

  // What the desk captured on the call, as rows (2026-11-21) — from the lead the call is on and the visit it booked.
  // Only for a call the desk took: a forwarded call's lead was typed by a person, and is theirs to read on the lead.
  const capturedOf = (c: (typeof calls)[number], desk: CallDesk | null): CapturedRow[] => {
    if (!desk || desk.word === "failed") return [];
    const lead = c.leadId ? leadById.get(c.leadId) : null;
    if (!lead && !desk.appointment) return [];
    return capturedRows({
      name: lead?.name,
      phone: prettyPhone(lead?.phone || (c.direction === "OUTBOUND" ? c.toNumber : c.fromNumber)),
      email: lead?.email,
      address: lead?.address,
      notes: [lead?.scope, lead?.description].filter(Boolean).join("\n"),
      visit: desk.appointment ? { when: desk.appointment.when, with: desk.appointment.with } : null,
    });
  };

  const entries: Call[] = calls.map((c) => {
    const desk = deskOf(c);
    return {
    id: c.id,
    // Numbers as people read them: "(509) 555-0173", not "+15095550173" (a non-US number stays as stored).
    from: prettyPhone(c.fromNumber),
    to: prettyPhone(c.toNumber),
    dir: c.direction,
    status: c.status,
    dur: c.durationSeconds,
    // The page's own address for the recording (lib/aiDesk/recording) — never Twilio's, which asks for a sign-in.
    rec: c.recordingUrl ? recordingPath(c.id) : null,
    lead: c.leadId,
    when: relative(c.startedAt),
    summary: c.summary,
    script: parseTranscript(c.transcript),
    transcript: c.transcript,
    desk,
    captured: capturedOf(c, desk),
    name: c.leadId ? (nameByLead.get(c.leadId) ?? null) : null,
    };
  });

  const appUrl = await appBaseUrl();
  const webhookUrl = `${process.env.TWILIO_APP_URL ?? appUrl}/api/twilio/voice`;

  return {
    entries,
    stats: { today: todayCount, week: weekCount, leads: leadsCreated, deskMinutes: minutesOf(use.callSeconds + use.testSeconds) },
    webhookUrl,
    twilioConfigured: await isTwilioEnabled(),
    desk: strip,
  };
}

/** `2026-10-14` in the company's zone — the calendar's `?date=` for the day of a visit. */
function localDate(d: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}
