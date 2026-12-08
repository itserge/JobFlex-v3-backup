import "server-only";

// THE DESK'S CALLS IN REPORTS, AND TEST CALLS — THE DATABASE HALF (2026-11-26; the rules are lib/aiDesk/callsReport).
//
//   teamNumbers       the numbers a test call comes from: members' own mobiles, crew phones, extra office numbers
//                     (the set lib/sms/consent isTeamPhone knows). NOT the company's main phone: a carrier that
//                     forwards it to the desk can show that number as the caller, and every forwarded customer call
//                     would be read as a test.
//   callTests         for the calls given: is each a test, and why (a mark by hand wins)
//   setCallTest       "Mark as a test call" / "Not a test call" on the Calls page
//   deskCallsRollup   Reports: the calls the desk took, by result, for each range — tests left out
//
// The mark is kept beside the call (SyncState `calltest:<callSid>`, no schema change).

import { db } from "@/lib/db";
import { toE164 } from "@/lib/phone";
import type { CallOutcome } from "./liveCall";
import { callResult, cleanAsks } from "./callResult";
import { callTest, parseTestMark, tallyDeskCalls, type CallTest, type DeskCallsReport, type ReportCall } from "./callsReport";
import { cleanQuality } from "./callQuality";

const testKey = (callSid: string) => `calltest:${callSid}`;
const chunks = <T,>(xs: readonly T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** The team's own numbers, E.164. */
export async function teamNumbers(organizationId: string): Promise<Set<string>> {
  const [members, workers, extras] = await Promise.all([
    db.membership.findMany({ where: { organizationId, user: { smsPhone: { not: null } } }, select: { user: { select: { smsPhone: true } } }, take: 500 }).catch(() => []),
    db.workerProfile.findMany({ where: { organizationId, phone: { not: null } }, select: { phone: true }, take: 500 }).catch(() => []),
    db.notificationPhone.findMany({ where: { organizationId }, select: { phone: true }, take: 50 }).catch(() => []),
  ]);
  const out = new Set<string>();
  for (const p of [...members.map((m) => m.user?.smsPhone), ...workers.map((w) => w.phone), ...extras.map((x) => x.phone)]) {
    const n = toE164(p ?? "");
    if (n) out.add(n);
  }
  return out;
}

type TestCall = { callSid: string; direction: string; fromNumber: string; toNumber: string };

/** Is each call a test? The other end's number against the team's, and the mark made by hand. */
export async function callTests(organizationId: string, calls: readonly TestCall[]): Promise<Map<string, CallTest>> {
  const out = new Map<string, CallTest>();
  if (!calls.length) return out;
  const [team, marks] = await Promise.all([
    teamNumbers(organizationId),
    Promise.all(chunks(calls.map((c) => testKey(c.callSid)), 500).map((keys) => db.syncState.findMany({ where: { key: { in: keys } }, select: { key: true, cursor: true } }).catch(() => []))).then((x) => x.flat()),
  ]);
  const byHand = new Map(marks.map((m) => [m.key.slice("calltest:".length), parseTestMark(m.cursor)]));
  for (const c of calls) {
    const other = toE164(c.direction === "OUTBOUND" ? c.toNumber : c.fromNumber);
    out.set(c.callSid, callTest(byHand.get(c.callSid) ?? null, !!other && team.has(other)));
  }
  return out;
}

/** The mark by hand. Null when the call is not this company's. */
export async function setCallTest(organizationId: string, callId: string, test: boolean): Promise<CallTest | null> {
  const call = await db.aiPhoneCall.findFirst({ where: { id: callId, organizationId }, select: { callSid: true } });
  if (!call) return null;
  const key = testKey(call.callSid);
  const cursor = test ? "1" : "0";
  await db.syncState.upsert({ where: { key }, create: { key, cursor }, update: { cursor } });
  return { on: test, by: "hand" };
}

/** How far back Reports reads, and the most calls it reads (the newest). */
const MAX_CALLS = 5000;

/**
 * Reports' "AI desk calls": every call the desk took or placed since `windowStart`, read once and counted for each
 * range. Only calls the desk itself handled count (they have an outcome beside them); a call that rang the company
 * phone and never reached the desk is not the desk's.
 */
export async function deskCallsRollup<K extends string>(organizationId: string, starts: Record<K, Date>, windowStart: Date): Promise<Record<K, DeskCallsReport>> {
  const [rows, org] = await Promise.all([
    db.aiPhoneCall.findMany({
      where: { organizationId, startedAt: { gte: windowStart } },
      select: { callSid: true, direction: true, fromNumber: true, toNumber: true, startedAt: true, endedAt: true, durationSeconds: true, leadId: true },
      orderBy: { startedAt: "desc" },
      take: MAX_CALLS,
    }),
    db.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } }),
  ]);
  const tz = org?.timezone || "America/New_York";
  const outcomeRows = (await Promise.all(chunks(rows.map((c) => `callout:${c.callSid}`), 500).map((keys) => db.syncState.findMany({ where: { key: { in: keys } }, select: { key: true, cursor: true } }).catch(() => [])))).flat();
  const outcomes = new Map<string, CallOutcome>();
  for (const r of outcomeRows) {
    try {
      outcomes.set(r.key.slice("callout:".length), JSON.parse(r.cursor) as CallOutcome);
    } catch {
      /* an unreadable row is a call the desk did not take */
    }
  }
  const desk = rows.filter((c) => outcomes.has(c.callSid));
  const tests = await callTests(organizationId, desk);
  const calls: ReportCall[] = desk.map((c) => {
    const o = outcomes.get(c.callSid)!;
    const direction = c.direction === "OUTBOUND" ? ("OUTBOUND" as const) : ("INBOUND" as const);
    const kind = callResult(
      { direction, outcome: o.outcome, at: c.endedAt ?? c.startedAt, booked: o.appointmentId ? { startsAt: null, with: null } : null, messageTaken: o.messageTaken, callBackAt: o.callBackAt ? new Date(o.callBackAt) : null, promised: o.promised === true, asks: cleanAsks(o.asks), spoke: typeof o.spoke === "boolean" ? o.spoke : null, error: null, owner: null },
      tz,
    ).kind;
    const q = cleanQuality(o.quality);
    return { startedAt: c.startedAt, direction, seconds: o.seconds ?? c.durationSeconds ?? 0, kind, leadId: c.leadId, test: tests.get(c.callSid)?.on === true, quality: q ? { passed: q.passed, total: q.total } : null };
  });
  const out = {} as Record<K, DeskCallsReport>;
  for (const key of Object.keys(starts) as K[]) out[key] = tallyDeskCalls(calls, starts[key]);
  return out;
}
