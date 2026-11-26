import "server-only";

// A CALL'S NEXT STEP — THE DATABASE HALF (2026-11-25; the rules are lib/aiDesk/callResult).
//
//   callCards        for one company: the result card of every call the desk took among the calls given, with whether
//                    its step is still to do, late or done — read from what happened with the caller since. One place,
//                    so the Calls page and the reminders can never disagree about "done".
//   sweepCallSteps   hourly (the follow-ups cron): a step of the team's that is still not done is said again — an
//                    email and an office text to the owner and the person who has the lead, once at 3 PM the day it
//                    is due and once more at 9 AM the next morning (owner, 2026-11-25: "Email + text"; and the desk
//                    does not call such a caller by itself — "Not yet, team only")
//   markStepDone     a person pressed "Mark done" on the call's card: the card says so and the reminders stop — the
//                    one way to tell JobFlex about a call made from a phone of one's own
//
// Kept beside the call (SyncState `callstep:<callSid>`, no schema change): when the team was reminded, who marked it
// done. Nothing here is ever sent to a caller.

import { db } from "@/lib/db";
import { toE164 } from "@/lib/phone";
import { appBaseUrl } from "@/lib/appUrl";
import { logActivity } from "@/lib/activityLog";
import { textOffice } from "@/lib/sms/send";
import { sendToMembersByPref, sendToUserByPref } from "@/lib/notificationPrefs";
import { renderEmail } from "@/lib/email/renderEmail";
import { buildCallStep } from "@/lib/email/build/deskCallStep";
import type { CallOutcome } from "./liveCall";
import { callBackKey, parseCallBack, type CallBack } from "./callBackShared";
import { realName } from "./onFileShared";
import { prettyPhone } from "./shared";
import { callResult, cleanAsks, cleanStepLog, nextStepState, NOTHING_AFTER, stepNoticeLine, stepReminder, stepWhat, viewOf, type AfterCall, type CallAsks, type CallResult, type CallResultView, type StepLog, type StepNotice, type StepState } from "./callResult";

export type DeskCallRow = { id: string; callSid: string; direction: string; fromNumber: string; toNumber: string; startedAt: Date; endedAt: Date | null; durationSeconds: number | null; leadId: string | null };

export type CardLead = {
  id: string;
  name: string | null;
  phone: string | null;
  status: string;
  contactedAt: Date | null;
  assignedToId: string | null;
  claimedById: string | null;
  assignedTo: { name: string | null } | null;
  claimedBy: { name: string | null } | null;
};

export type CallCard = { call: DeskCallRow; outcome: CallOutcome; asks: CallAsks | null; result: CallResult; state: StepState; view: CallResultView; lead: CardLead | null; log: StepLog; logRaw: string | null };

const outcomeKey = (callSid: string) => `callout:${callSid}`;
const stepKey = (callSid: string) => `callstep:${callSid}`;
const CARD_LEAD = { id: true, name: true, phone: true, status: true, contactedAt: true, assignedToId: true, claimedById: true, assignedTo: { select: { name: true } }, claimedBy: { select: { name: true } } } as const;
/** What the call itself wrote as it ended is not "since". */
const GRACE_MS = 120_000;
const first = (name: string | null | undefined): string | null => (name ?? "").trim().split(/\s+/)[0] || null;
const other = (c: DeskCallRow): string => (c.direction === "OUTBOUND" ? c.toNumber : c.fromNumber);

/** How each call the desk took went (SyncState `callout:<sid>`, lib/aiDesk/liveCall finishCall). */
export async function readCallOutcomes(callSids: readonly string[]): Promise<Map<string, CallOutcome>> {
  const out = new Map<string, CallOutcome>();
  if (!callSids.length) return out;
  const rows = await db.syncState.findMany({ where: { key: { in: callSids.map(outcomeKey) } }, select: { key: true, cursor: true } });
  for (const r of rows) {
    try {
      out.set(r.key.slice("callout:".length), JSON.parse(r.cursor) as CallOutcome);
    } catch {
      /* an unreadable row is a call the desk did not take */
    }
  }
  return out;
}

/**
 * The cards. `calls`: the company's calls of the stretch being looked at — the desk's own among them are read, and
 * the outgoing ones say whether someone called a person back. `have`: what the caller already loaded (the Calls page
 * has the outcomes, the leads and the booked visits in hand).
 */
export async function callCards(
  organizationId: string,
  calls: readonly DeskCallRow[],
  tz: string,
  now = new Date(),
  have: { outcomes?: ReadonlyMap<string, CallOutcome>; leads?: ReadonlyMap<string, CardLead>; visits?: ReadonlyMap<string, { startsAt: Date; with: string | null }> } = {},
): Promise<Map<string, CallCard>> {
  const cards = new Map<string, CallCard>();
  const outcomes = have.outcomes ?? (await readCallOutcomes(calls.map((c) => c.callSid)));
  const desk = calls.filter((c) => outcomes.has(c.callSid));
  if (!desk.length) return cards;
  const oldest = new Date(Math.min(...desk.map((c) => c.startedAt.getTime())));
  const leadIds = Array.from(new Set(desk.map((c) => c.leadId).filter((x): x is string => !!x)));
  const visitIds = Array.from(new Set(desk.map((c) => outcomes.get(c.callSid)?.appointmentId).filter((x): x is string => !!x)));
  const [leadRows, visitRows, laterVisits, threads, callBackRows, stepRows] = await Promise.all([
    have.leads || !leadIds.length ? Promise.resolve([]) : db.lead.findMany({ where: { id: { in: leadIds }, organizationId }, select: CARD_LEAD }).catch(() => []),
    have.visits || !visitIds.length ? Promise.resolve([]) : db.appointment.findMany({ where: { id: { in: visitIds }, organizationId }, select: { id: true, startsAt: true } }).catch(() => []),
    leadIds.length
      ? db.appointment.findMany({ where: { organizationId, leadId: { in: leadIds }, status: { not: "CANCELED" }, createdAt: { gte: oldest } }, select: { id: true, leadId: true, createdAt: true }, orderBy: { createdAt: "asc" }, take: 500 }).catch(() => [])
      : Promise.resolve([]),
    // Their Inbox conversation: answered since (the newest item is ours), or closed by someone on the team.
    db.clientThread
      .findMany({ where: { organizationId, phone: { not: null }, OR: [{ lastDirection: "OUT", lastAt: { gte: oldest } }, { status: "CLOSED", updatedAt: { gte: oldest } }] }, select: { phone: true, lastAt: true, lastDirection: true, status: true, updatedAt: true }, take: 400 })
      .catch(() => []),
    leadIds.length ? db.syncState.findMany({ where: { key: { in: leadIds.map((id) => callBackKey(organizationId, id)) } }, select: { cursor: true } }).catch(() => []) : Promise.resolve([]),
    db.syncState.findMany({ where: { key: { in: desk.map((c) => stepKey(c.callSid)) } }, select: { key: true, cursor: true } }).catch(() => []),
  ]);
  const leads: ReadonlyMap<string, CardLead> = have.leads ?? new Map(leadRows.map((l) => [l.id, l]));
  const visits: ReadonlyMap<string, { startsAt: Date; with: string | null }> = have.visits ?? new Map(visitRows.map((v) => [v.id, { startsAt: v.startsAt, with: null }]));
  const callBackByLead = new Map<string, CallBack>();
  for (const r of callBackRows) {
    const cb = parseCallBack(r.cursor);
    if (cb) callBackByLead.set(cb.leadId, cb);
  }
  const answeredBy = new Map<string, Date>();
  const closedBy = new Map<string, Date>();
  const later = (m: Map<string, Date>, n: string, at: Date) => {
    if (!m.has(n) || m.get(n)! < at) m.set(n, at);
  };
  for (const t of threads) {
    const n = toE164(t.phone ?? "");
    if (!n) continue;
    if (t.lastDirection === "OUT") later(answeredBy, n, t.lastAt);
    if (t.status === "CLOSED") later(closedBy, n, t.updatedAt);
  }
  const logs = new Map<string, { log: StepLog; raw: string }>();
  for (const r of stepRows) {
    try {
      logs.set(r.key.slice("callstep:".length), { log: cleanStepLog(JSON.parse(r.cursor)), raw: r.cursor });
    } catch {
      /* an unreadable row: nothing was sent, nothing was marked */
    }
  }
  // A call that went out to them AND reached them: the other end spoke (or, on a call from before that was kept, it
  // ran long enough to be a talk). A call nobody picked up settles nothing.
  const reached = (c: DeskCallRow): boolean => {
    const o = outcomes.get(c.callSid);
    if (o && (o.appointmentId || o.messageTaken || o.spoke === true)) return true;
    return typeof o?.spoke === "boolean" ? false : (c.durationSeconds ?? 0) >= 45;
  };
  const outgoing = calls.filter((c) => c.direction === "OUTBOUND" && reached(c)).map((c) => ({ to: toE164(c.toNumber), at: c.startedAt }));
  // "Mark done" is pressed on one call and means the person: someone who rang twice and was then called back is done
  // on both cards — the mark counts for every earlier call of theirs.
  const person = (c: DeskCallRow): string => c.leadId ?? `n:${toE164(other(c)) ?? other(c)}`;
  const marks = new Map<string, Array<{ at: Date; by: string | null }>>();
  for (const c of desk) {
    const done = logs.get(c.callSid)?.log.doneAt;
    if (done) marks.set(person(c), [...(marks.get(person(c)) ?? []), { at: new Date(done), by: logs.get(c.callSid)?.log.doneBy ?? null }]);
  }

  for (const c of desk) {
    const o = outcomes.get(c.callSid)!;
    const ended = (c.endedAt ?? c.startedAt).getTime() + GRACE_MS;
    const lead = c.leadId ? (leads.get(c.leadId) ?? null) : null;
    const number = toE164(other(c));
    const visit = c.leadId ? laterVisits.find((v) => v.leadId === c.leadId && v.id !== o.appointmentId && v.createdAt.getTime() > ended) : null;
    const called = number ? outgoing.filter((x) => x.to === number && x.at.getTime() > ended).sort((a, b) => a.at.getTime() - b.at.getTime())[0] : null;
    const reply = number ? answeredBy.get(number) : null;
    const shut = number ? closedBy.get(number) : null;
    const cb = c.leadId ? callBackByLead.get(c.leadId) : null;
    const kept = logs.get(c.callSid) ?? null;
    const log = kept?.log ?? {};
    const mark = log.doneAt ? { at: new Date(log.doneAt), by: log.doneBy ?? null } : ((marks.get(person(c)) ?? []).filter((m) => m.at.getTime() > ended - GRACE_MS).sort((a, b) => a.at.getTime() - b.at.getTime())[0] ?? null);
    const after: AfterCall = {
      ...NOTHING_AFTER,
      visitAt: visit?.createdAt ?? null,
      reachedAt: lead?.contactedAt && lead.contactedAt.getTime() > ended ? lead.contactedAt : null,
      calledAt: called?.at ?? null,
      answeredAt: reply && reply.getTime() > ended ? reply : null,
      inboxClosedAt: shut && shut.getTime() > ended ? shut : null,
      markedAt: mark?.at ?? null,
      markedBy: mark?.by ?? null,
      closed: !!lead && ["WON", "LOST", "ARCHIVED"].includes(lead.status),
      callBack: cb && cb.fromCallSid === c.callSid ? { status: cb.status, note: cb.note } : null,
    };
    const booked = o.appointmentId ? (visits.get(o.appointmentId) ?? null) : null;
    const asks = cleanAsks(o.asks);
    const result = callResult(
      {
        direction: c.direction === "OUTBOUND" ? "OUTBOUND" : "INBOUND",
        outcome: o.outcome,
        at: c.endedAt ?? c.startedAt,
        booked: o.appointmentId ? { startsAt: booked?.startsAt ?? null, with: booked?.with ?? null } : null,
        messageTaken: o.messageTaken,
        callBackAt: o.callBackAt ? new Date(o.callBackAt) : null,
        promised: o.promised === true,
        asks,
        spoke: typeof o.spoke === "boolean" ? o.spoke : null,
        error: typeof o.error === "string" && o.error ? o.error : null,
        owner: first(lead?.assignedTo?.name) ?? first(lead?.claimedBy?.name),
      },
      tz,
    );
    const state = nextStepState(result, after, now, tz);
    cards.set(c.callSid, { call: c, outcome: o, asks, result, state, view: viewOf(result, state, now, tz, log), lead, log, logRaw: kept?.raw ?? null });
  }
  return cards;
}

/* ── Mark done ────────────────────────────────────────────────────────── */

/** "Mark done" on the call's card. True when it was written (false: already marked, or not this company's call). */
export async function markStepDone(organizationId: string, callId: string, by: { id: string; name: string | null }, now = new Date()): Promise<{ ok: true; words: string } | { ok: false; error: string }> {
  const call = await db.aiPhoneCall.findFirst({ where: { id: callId, organizationId }, select: { id: true, callSid: true, direction: true, fromNumber: true, toNumber: true, startedAt: true, endedAt: true, durationSeconds: true, leadId: true } });
  if (!call) return { ok: false, error: "That call was not found." };
  const org = await db.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } });
  const tz = org?.timezone || "America/New_York";
  const card = (await callCards(organizationId, [call], tz, now)).get(call.callSid);
  if (!card) return { ok: false, error: "The AI desk did not take that call." };
  if (card.state.state === "done") return { ok: true, words: card.state.words };
  if (!card.result.owed) return { ok: false, error: "Nothing is owed on that call." };
  const key = stepKey(call.callSid);
  const name = first(by.name);
  const next = JSON.stringify({ ...card.log, doneAt: now.toISOString(), doneBy: name });
  await db.syncState.upsert({ where: { key }, create: { key, cursor: next }, update: { cursor: next } });
  if (call.leadId) {
    await logActivity({ organizationId, actorId: by.id, kind: "CALL", summary: `${name ?? "Someone"} marked the AI desk call's next step done: ${card.result.next}`, leadId: call.leadId, meta: { callSid: call.callSid, stepDone: true } }).catch(() => null);
  }
  const state = nextStepState(card.result, { ...NOTHING_AFTER, markedAt: now, markedBy: name }, now, tz);
  return { ok: true, words: state.words };
}

/* ── The hourly sweep ─────────────────────────────────────────────────── */

/** How far back a call is still chased: its step's day, and two days of being late (callResult STEP_CHASE_DAYS). */
const WINDOW_MS = 5 * 86_400_000;

/** One reminder kept before it is sent, so two overlapping runs never send it twice. */
async function claim(card: CallCard, step: "due" | "late", now: Date): Promise<boolean> {
  const key = stepKey(card.call.callSid);
  const next = JSON.stringify({ ...card.log, [step]: now.toISOString() });
  if (card.logRaw === null) {
    try {
      await db.syncState.create({ data: { key, cursor: next } });
      return true;
    } catch {
      return false;
    }
  }
  const r = await db.syncState.updateMany({ where: { key, cursor: card.logRaw }, data: { cursor: next } });
  return r.count > 0;
}

async function remind(organizationId: string, card: CallCard, step: "due" | "late", base: string, now: Date): Promise<void> {
  const number = other(card.call);
  const lead = card.lead;
  const notice: StepNotice = {
    kind: card.result.kind,
    caller: realName(lead?.name) ? (lead?.name ?? "").trim() : prettyPhone(number),
    phone: prettyPhone(lead?.phone || number),
    why: card.result.why,
    next: card.result.next,
    late: step === "late",
    lateWords: card.state.state === "late" ? card.state.words.replace(/^Late — /, "") + " late" : "Late",
    href: `${base}/dashboard/phone?call=${encodeURIComponent(card.call.id)}`,
  };
  const theirs = [lead?.assignedToId, lead?.claimedById].filter((x): x is string => !!x);
  await textOffice(organizationId, "lead-assigned", stepNoticeLine(notice), { roles: ["OWNER"], alsoUserIds: theirs, now }).catch(() => null);
  const doc = buildCallStep(notice);
  await sendToMembersByPref(organizationId, "lead-assigned", doc, { roles: ["OWNER"], now }).catch(() => null);
  // The person who has the lead, when they are not an owner (the owners have it already).
  if (theirs.length) {
    const others = await db.membership.findMany({ where: { organizationId, userId: { in: theirs }, role: { not: "OWNER" } }, select: { userId: true } }).catch(() => []);
    const mail = renderEmail(doc);
    for (const m of others) await sendToUserByPref(m.userId, "lead-assigned", mail).catch(() => null);
  }
  if (lead) {
    await logActivity({ organizationId, actorId: null, kind: "CALL", summary: `Reminder to the team (${step === "late" ? "late" : "due today"}): ${notice.caller} ${stepWhat(card.result.kind)} — ${card.result.next}`, leadId: lead.id, meta: { callSid: card.call.callSid, stepReminder: step } }).catch(() => null);
  }
}

/**
 * Every company's calls of the last days: a step of the team's that is still not done is said again. Per person the
 * newest such call only (someone who rang twice is one reminder). A call from before the result card was kept
 * (no `spoke` beside it) is never chased — the day this went live did not send a reminder for every old message.
 */
export async function sweepCallSteps(now = new Date(), budgetMs = 40_000): Promise<{ companies: number; checked: number; reminded: number }> {
  const out = { companies: 0, checked: 0, reminded: 0 };
  const until = Date.now() + budgetMs;
  const rows = await db.aiPhoneCall.findMany({
    where: { startedAt: { gte: new Date(now.getTime() - WINDOW_MS) }, status: { not: "IN_PROGRESS" }, organization: { deletedAt: null } },
    select: { id: true, callSid: true, organizationId: true, direction: true, fromNumber: true, toNumber: true, startedAt: true, endedAt: true, durationSeconds: true, leadId: true },
    orderBy: { startedAt: "desc" },
    take: 4000,
  });
  if (!rows.length) return out;
  const byOrg = new Map<string, typeof rows>();
  for (const r of rows) byOrg.set(r.organizationId, [...(byOrg.get(r.organizationId) ?? []), r]);
  const orgs = await db.organization.findMany({ where: { id: { in: [...byOrg.keys()] } }, select: { id: true, timezone: true } });
  const base = (await appBaseUrl()).replace(/\/$/, "");
  for (const org of orgs) {
    if (Date.now() > until) break;
    const calls = byOrg.get(org.id) ?? [];
    const tz = org.timezone || "America/New_York";
    try {
      const outcomes = await readCallOutcomes(calls.map((c) => c.callSid));
      // Nothing the desk took since the card was kept: nothing to chase here.
      if (![...outcomes.values()].some((o) => typeof o.spoke === "boolean")) continue;
      out.companies++;
      const cards = await callCards(org.id, calls, tz, now, { outcomes });
      const seen = new Set<string>();
      for (const c of calls) {
        const card = cards.get(c.callSid);
        if (!card || typeof card.outcome.spoke !== "boolean") continue;
        if (!card.result.owed || (card.state.state !== "open" && card.state.state !== "late")) continue;
        const who = c.leadId ?? `n:${toE164(other(c)) ?? other(c)}`;
        if (seen.has(who)) continue;
        seen.add(who);
        out.checked++;
        const step = stepReminder(card.result, card.state, card.log, c.endedAt ?? c.startedAt, now, tz);
        if (!step || !(await claim(card, step, now))) continue;
        await remind(org.id, card, step, base, now);
        out.reminded++;
      }
    } catch (err) {
      console.warn("[desk-call-steps] company skipped:", org.id, err instanceof Error ? err.message : err);
    }
  }
  return out;
}
