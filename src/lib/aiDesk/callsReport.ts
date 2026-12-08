// THE DESK'S CALLS IN REPORTS, AND TEST CALLS (2026-11-26; the AI desk audit of 2026-11-24: "calls in the Reports
// funnel, tests apart"; the owner: "do it"). No Reports page read the desk's calls, and a call the owner placed from
// his own phone to try the desk counted as a customer's.
//
// The owner's two answers (2026-11-26):
//   · a call is a TEST by itself when it comes from the team — a member's own mobile, a crew phone, an extra office
//     number — and anyone can mark or unmark a call by hand on the Calls page ("Automatic + a button");
//   · a test call changes NOTHING else: it is tagged on the Calls page and left out of the Reports numbers. It still
//     makes its lead, lands in the Inbox and gets the team's reminders — the way to try the whole chain from one's own
//     phone ("Nothing else").
//
// Pure and browser-safe (relative imports only): the rule for "test", and the tally Reports draws. The database half
// is lib/aiDesk/callsReportServer. Proved by qa/tests/logic/desk-calls-report.check.ts.
import type { CallResultKind } from "./callResult";

/* ── Test calls ───────────────────────────────────────────────────────── */

/** `by`: "hand" — someone marked or unmarked it; "team" — it came from a team number; null — an ordinary call. */
export type CallTest = { on: boolean; by: "hand" | "team" | null };

/** A mark made by hand wins, either way; else a call from a team number is a test. */
export function callTest(override: boolean | null | undefined, fromTeam: boolean): CallTest {
  if (typeof override === "boolean") return { on: override, by: "hand" };
  return fromTeam ? { on: true, by: "team" } : { on: false, by: null };
}

/** The stored mark (SyncState `calltest:<callSid>`): "1" a test, "0" not a test — anything else, no mark. */
export const parseTestMark = (cursor: string | null | undefined): boolean | null => (cursor === "1" ? true : cursor === "0" ? false : null);

/** Why the call's sheet says it is (or is not) a test — one line. */
export function callTestWords(t: CallTest): string {
  if (t.on) return t.by === "team" ? "Marked as a test by itself: it came from one of your team's numbers. Test calls are left out of Reports; everything else about the call is the same." : "Marked as a test. Test calls are left out of Reports; everything else about the call is the same.";
  return t.by === "hand" ? "Marked as a real call by hand — it counts in Reports." : "";
}

/* ── The tally ────────────────────────────────────────────────────────── */

/** One call the desk took (or placed), as Reports reads it. */
export type ReportCall = { startedAt: Date; direction: "INBOUND" | "OUTBOUND"; seconds: number; kind: CallResultKind; leadId: string | null; test: boolean; quality?: { passed: number; total: number } | null };

export type DeskCallsReport = {
  /** Calls the desk answered — test calls left out. */
  calls: number;
  booked: number;
  /** A message taken, or a call back promised with nothing written down: the team owes a call. */
  message: number;
  /** Asked about a visit and none was booked. */
  wanted: number;
  /** The desk set a call back of its own. */
  callBack: number;
  /** Answered, or handed to a person: nothing more needed. */
  answered: number;
  /** Nobody spoke, or the desk could not take the call. */
  none: number;
  /** Different leads those calls are on. */
  leads: number;
  /** Calls the desk placed itself (to new leads, call backs), and how many reached the person. */
  placed: number;
  reached: number;
  /** Minutes on the line, both ways. */
  minutes: number;
  /** Test calls in the range — in none of the numbers above. */
  tests: number;
  /** Answered calls with a quality check (2026-11-26, lib/aiDesk/callQuality), and how many missed something. */
  checked: number;
  flagged: number;
};

export const EMPTY_DESK_REPORT: DeskCallsReport = { calls: 0, booked: 0, message: 0, wanted: 0, callBack: 0, answered: 0, none: 0, leads: 0, placed: 0, reached: 0, minutes: 0, tests: 0, checked: 0, flagged: 0 };

type Bucket = "booked" | "message" | "wanted" | "callBack" | "answered" | "none";
/** Which line of the breakdown an answered call is on. Every kind is on exactly one. */
const BUCKET: Record<CallResultKind, Bucket> = {
  booked: "booked",
  message: "message",
  promised: "message",
  "no-time": "wanted",
  "call-back": "callBack",
  answered: "answered",
  transfer: "answered",
  talked: "answered",
  silent: "none",
  failed: "none",
  missed: "none",
};
const REACHED = new Set<CallResultKind>(["booked", "message", "call-back", "talked", "answered", "transfer", "no-time", "promised"]);

/** The calls from `from` on, counted. Test calls are counted as tests and in nothing else. */
export function tallyDeskCalls(calls: readonly ReportCall[], from: Date): DeskCallsReport {
  const r: DeskCallsReport = { ...EMPTY_DESK_REPORT };
  const leads = new Set<string>();
  let seconds = 0;
  for (const c of calls) {
    if (c.startedAt < from) continue;
    if (c.test) {
      r.tests++;
      continue;
    }
    seconds += Math.max(0, c.seconds);
    if (c.direction === "OUTBOUND") {
      r.placed++;
      if (REACHED.has(c.kind)) r.reached++;
      continue;
    }
    r.calls++;
    r[BUCKET[c.kind]]++;
    if (c.leadId) leads.add(c.leadId);
    if (c.quality && c.quality.total > 0) {
      r.checked++;
      if (c.quality.passed < c.quality.total) r.flagged++;
    }
  }
  r.leads = leads.size;
  r.minutes = Math.round(seconds / 60);
  return r;
}

/** The breakdown's lines, in the order the card draws them — every answered call is on exactly one. */
export function deskReportRows(r: DeskCallsReport): Array<{ key: Bucket; label: string; count: number }> {
  return [
    { key: "booked", label: "Booked a visit", count: r.booked },
    { key: "message", label: "Took a message", count: r.message },
    { key: "wanted", label: "Wanted a visit — not booked", count: r.wanted },
    { key: "callBack", label: "Set a call back", count: r.callBack },
    { key: "answered", label: "Answered — nothing more needed", count: r.answered },
    { key: "none", label: "No conversation", count: r.none },
  ];
}

/** The card's line under the breakdown: leads, the desk's own calls, minutes, tests left out. */
export function deskReportNotes(r: DeskCallsReport): string[] {
  const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
  return [
    r.calls ? `${n(r.leads, "lead")} from these calls` : "",
    r.placed ? `The desk placed ${n(r.placed, "call")} itself and reached ${r.reached}` : "",
    r.calls || r.placed ? `${n(r.minutes, "minute")} on the line` : "",
    r.checked ? (r.flagged ? `Quality: ${r.flagged} of ${n(r.checked, "call")} checked missed something` : `Quality: all ${n(r.checked, "call")} checked passed`) : "",
    r.tests ? `${n(r.tests, "test call")} left out` : "",
  ].filter(Boolean);
}
