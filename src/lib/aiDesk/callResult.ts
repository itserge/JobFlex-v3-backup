// THE RESULT OF A CALL, ON ONE CARD (2026-11-25; the AI desk audit of 2026-11-24 — "a clear action at the end of each
// call" — and the owner the next day: "how about AI desk, if it's getting connected with CRM, follow-up, check… do it").
//
// Until now a call the desk took read as one of five words — booked, took a message, handed to you, answered,
// couldn't take it — over one sentence a general prompt wrote. A caller who asked for Thursday at two, heard it was
// not open and hung up read "answered", the same as someone who asked what the hours are. Nothing said what to do
// next, who does it, or by when.
//
// Here, with no I/O: from what the call DID (never from a guess at what was said) —
//   callResult      the result, why, the next step, who does it, by when
//   nextStepState   whether that step is still open, done, or late — read from what happened since
//   wantedVisit     the caller asked about a visit and none was booked (its own row on CRM → Today)
//   stepReminder    when the team is reminded of a step still not done (owner, 2026-11-25: "Email + text" — once at
//                   3 PM the day it is due, once more at 9 AM the next morning) — and never once someone marked it done
// The facts are kept beside the call (SyncState `callout:<callSid>`, lib/aiDesk/liveCall CallOutcome — no schema
// change), so the words here can get better and every past call follows.
//
// Pure and browser-safe, relative imports only: the Calls page, the phone's, CRM → Today and the checks read it.
// Proved by qa/tests/logic/desk-call-result.check.ts.
import { dayKey, dueInstant } from "../promises/shared";
import { addDays } from "./askedTime";
import { callBackTimeWords } from "./callBackShared";

/* ── What the call looked for on the calendar ─────────────────────────── */

/** Kept while a call runs (SyncState `callasks:<callSid>`, lib/aiDesk/callAsks), then with the call's outcome. */
export type CallAsks = {
  /** How many open times the desk was given to read out (open_times, and check_time's nearest). */
  offered: number;
  /** A day and hour the caller asked for that was not open, as the desk heard it: "Thursday, November 26 at 2 PM".
   *  Oldest first, five at most. */
  notOpen: string[];
  /** There was nothing to offer at all: the calendar was full, or booking by phone is off. */
  none: "nothing-open" | "booking-off" | null;
};

export const NO_ASKS: CallAsks = { offered: 0, notOpen: [], none: null };

export function cleanAsks(raw: unknown): CallAsks | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Partial<CallAsks>;
  const offered = typeof o.offered === "number" && Number.isFinite(o.offered) && o.offered > 0 ? Math.min(99, Math.round(o.offered)) : 0;
  const notOpen = Array.isArray(o.notOpen) ? o.notOpen.filter((w): w is string => typeof w === "string" && !!w.trim()).map((w) => w.replace(/\s+/g, " ").trim().slice(0, 80)).slice(-5) : [];
  const none = o.none === "nothing-open" || o.none === "booking-off" ? o.none : null;
  return offered || notOpen.length || none ? { offered, notOpen, none } : null;
}

/** One more look at the calendar, folded into what the call has asked so far. */
export function addAsk(have: CallAsks | null, more: { offered?: number; notOpen?: string | null; none?: CallAsks["none"] }): CallAsks {
  const base = have ?? NO_ASKS;
  const word = (more.notOpen ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  const notOpen = word && !base.notOpen.includes(word) ? [...base.notOpen, word].slice(-5) : base.notOpen;
  return {
    offered: Math.min(99, base.offered + Math.max(0, Math.round(more.offered ?? 0))),
    notOpen,
    // Times found later on the same call outrank an earlier "nothing open".
    none: more.offered ? null : (more.none ?? base.none),
  };
}

/** The caller asked about a visit on this call. */
export const askedForVisit = (asks: CallAsks | null | undefined): boolean => !!asks && (asks.offered > 0 || asks.notOpen.length > 0 || asks.none !== null);

const listed = (words: string[]): string => (words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);

/** Why a caller who asked about a visit has none — only what the calendar answered, in a sentence. */
export function wantedWhy(asks: CallAsks | null | undefined): string {
  if (!asks) return "";
  if (asks.none === "booking-off") return "They asked for a visit, and booking by phone is turned off.";
  if (asks.notOpen.length) return `They asked for ${listed(asks.notOpen)} — not open.${asks.offered ? " The desk offered other times, and none was booked." : ""}`;
  if (asks.none === "nothing-open") return "They asked for a visit, and the calendar had no open time to offer.";
  return asks.offered ? "The desk read out open times, and none was booked." : "";
}

/** The day and hour they asked for, for a one-line row: "asked for Thursday, November 26 at 2 PM". */
export function wantedShort(asks: CallAsks | null | undefined): string {
  if (!asks) return "";
  if (asks.notOpen.length) return `asked for ${asks.notOpen[asks.notOpen.length - 1]}`;
  if (asks.none === "booking-off") return "booking by phone is off";
  if (asks.none === "nothing-open") return "no open time to offer";
  return asks.offered ? "heard the open times" : "";
}

/** The line a lead gains when its caller asked about a visit and none was booked. */
export function wantedNote(asks: CallAsks | null | undefined): string {
  return ["Wanted a visit — none was booked on the call.", wantedWhy(asks), "Please call them to set a time."].filter(Boolean).join(" ");
}

/* ── The card ─────────────────────────────────────────────────────────── */

export type CallResultKind =
  | "booked"
  | "call-back"
  | "message"
  | "no-time"
  | "promised"
  | "transfer"
  | "answered"
  | "silent"
  | "failed"
  // The desk's own call to a lead (lib/aiDesk/leadCalls):
  | "talked"
  | "missed";

export type CallFacts = {
  direction: "INBOUND" | "OUTBOUND";
  outcome: "done" | "transfer" | "voicemail" | "failed";
  /** When the call ended. */
  at: Date;
  /** The visit it booked: when, and who is coming. `startsAt` null: booked, the visit no longer on the calendar. */
  booked: { startsAt: Date | null; with: string | null } | null;
  messageTaken: boolean;
  /** A call back of the desk's own, set on this call. */
  callBackAt: Date | null;
  /** The desk told them someone would call, and nothing was written down. */
  promised: boolean;
  asks: CallAsks | null;
  /** Somebody spoke on the other end — null on a call from before this was kept. */
  spoke: boolean | null;
  error: string | null;
  /** Whose lead it is, by first name — null: the team's. */
  owner: string | null;
};

export type CallResult = {
  kind: CallResultKind;
  /** The card's head: "Wanted a visit — not booked". */
  title: string;
  /** The same in a row of the log: "wanted a visit — not booked". */
  label: string;
  why: string | null;
  next: string;
  /** "Dana", "Your team", "The AI desk", or "" when there is nothing to do. */
  who: string;
  whoKind: "team" | "desk" | "none";
  /** `time`: at that moment. `day`: some time that day (kept as 5 PM UTC of it, as a promise's day is). */
  by: { at: string; kind: "time" | "day" } | null;
  /** Someone on the team owes this caller something. */
  owed: boolean;
};

const TITLE: Record<CallResultKind, string> = {
  booked: "Booked a visit",
  "call-back": "Set a call back",
  message: "Took a message",
  "no-time": "Wanted a visit — not booked",
  promised: "Promised a call back",
  transfer: "Handed the call to you",
  answered: "Answered their questions",
  silent: "Nobody spoke",
  failed: "Couldn't take the call",
  talked: "Talked with them",
  missed: "Didn't reach them",
};

/** In a row of the log, after "AI desk ·". */
export const RESULT_LABEL: Record<CallResultKind, string> = {
  booked: "booked a visit",
  "call-back": "call back set",
  message: "took a message",
  "no-time": "wanted a visit — not booked",
  promised: "promised a call back",
  transfer: "handed to you",
  answered: "answered",
  silent: "nobody spoke",
  failed: "couldn't take it",
  talked: "talked with them",
  missed: "didn't reach them",
};

/** A call that ends by this hour of the company's day is answered that day; a later one, the next. */
export const SAME_DAY_UNTIL_HOUR = 17;

function hourOf(at: Date, tz: string): number {
  try {
    return Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).format(at)) % 24;
  } catch {
    return at.getUTCHours();
  }
}

/** The day the team owes the call back by, on the company's calendar: "2026-11-25". */
export function teamDay(at: Date, tz: string): string {
  const day = dayKey(at, tz);
  return hourOf(at, tz) < SAME_DAY_UNTIL_HOUR ? day : addDays(day, 1);
}

export function callResult(f: CallFacts, tz: string): CallResult {
  const team = f.owner?.trim() || "Your team";
  const day = (): CallResult["by"] => ({ at: dueInstant(teamDay(f.at, tz)).toISOString(), kind: "day" });
  const make = (kind: CallResultKind, rest: Omit<CallResult, "kind" | "title" | "label">): CallResult => ({ kind, title: TITLE[kind], label: RESULT_LABEL[kind], ...rest });
  const nothing = { who: "", whoKind: "none" as const, by: null, owed: false };
  const wanted = !f.booked && askedForVisit(f.asks);

  if (f.booked) {
    return make("booked", {
      why: null,
      next: "The visit is on the calendar. Nothing to do before it.",
      who: f.booked.with?.trim() || team,
      whoKind: "team",
      by: f.booked.startsAt ? { at: f.booked.startsAt.toISOString(), kind: "time" } : null,
      owed: false,
    });
  }
  if (f.callBackAt) {
    return make("call-back", {
      why: wanted ? wantedWhy(f.asks) : null,
      next: "The AI desk calls them back itself. If it cannot, it tells you to call.",
      who: "The AI desk",
      whoKind: "desk",
      by: { at: f.callBackAt.toISOString(), kind: "time" },
      owed: false,
    });
  }
  if (f.messageTaken) {
    return make("message", {
      why: wanted ? wantedWhy(f.asks) : null,
      next: wanted ? "Call them back and set a time for the visit." : "Call them back, or answer from the Inbox.",
      who: team,
      whoKind: "team",
      by: day(),
      owed: true,
    });
  }
  // The desk could not start: whoever called was sent to leave a recording.
  if (f.outcome === "failed" && f.spoke !== true) {
    if (f.direction === "OUTBOUND") return make("missed", { why: f.error ? `The call did not go through: ${f.error}` : "The call did not go through.", next: "Try them yourself — the desk did not reach them.", who: team, whoKind: "team", by: day(), owed: true });
    return make("failed", {
      why: f.error ? `The desk could not start: ${f.error}` : "The desk could not start on this call.",
      next: "Call them back — the desk did not help them. They were asked to leave a message.",
      who: team,
      whoKind: "team",
      by: day(),
      owed: true,
    });
  }
  if (f.outcome === "transfer") {
    return make("transfer", { why: null, next: "Make sure someone picked up. If nobody did, call them back.", who: team, whoKind: "team", by: null, owed: false });
  }
  if (f.direction === "OUTBOUND") {
    if (f.spoke === false) return make("missed", { why: "Nobody picked up, or a machine answered.", next: "Try them yourself — the desk did not reach them.", who: team, whoKind: "team", by: day(), owed: true });
    return make("talked", { why: wanted ? wantedWhy(f.asks) : null, next: wanted ? "Call them and set a time for the visit." : "Nothing was booked on this call — follow up from the lead.", who: team, whoKind: "team", by: wanted ? day() : null, owed: wanted });
  }
  if (f.spoke === false) return make("silent", { why: "The caller said nothing — a wrong number or a dropped call.", next: "Nothing to do.", ...nothing });
  if (wanted) return make("no-time", { why: wantedWhy(f.asks), next: "Call them and set a time for the visit.", who: team, whoKind: "team", by: day(), owed: true });
  if (f.promised) {
    return make("promised", { why: "The desk told them someone would call back, and no message was written down.", next: "Call them back — they are waiting for the call.", who: team, whoKind: "team", by: day(), owed: true });
  }
  return make("answered", { why: null, next: "Nothing to do — no visit was asked for and no message left.", ...nothing });
}

/** The caller asked about a visit and has none — the card's "no-time", and a message or a talk that says the same. */
export const wantedVisit = (r: Pick<CallResult, "kind" | "why">, asks: CallAsks | null | undefined): boolean => r.kind === "no-time" || ((r.kind === "message" || r.kind === "talked") && askedForVisit(asks));

/* ── Is the next step still open ──────────────────────────────────────── */

/** What happened with this caller after the call — each the first such moment, or null. */
export type AfterCall = {
  /** A visit was put on the calendar for them. */
  visitAt: Date | null;
  /** Someone on the team reached them (the lead's first contact). */
  reachedAt: Date | null;
  /** A call went out to their number and reached them. */
  calledAt: Date | null;
  /** Someone answered them from the Inbox. */
  answeredAt: Date | null;
  /** The lead was closed (won, lost, archived). */
  closed: boolean;
  /** The desk's own call back: how it ended. */
  callBack?: { status: "waiting" | "calling" | "done" | "missed" | "cancelled"; note: string | null } | null;
  /** Their Inbox conversation was closed by someone on the team. */
  inboxClosedAt?: Date | null;
  /** Someone on the team pressed "Mark done" on the call's card — and who. */
  markedAt?: Date | null;
  markedBy?: string | null;
};

export const NOTHING_AFTER: AfterCall = { visitAt: null, reachedAt: null, calledAt: null, answeredAt: null, closed: false, callBack: null, inboxClosedAt: null, markedAt: null, markedBy: null };

export type StepState = { state: "open" | "late" | "done" | "none"; words: string };

const shortDay = (at: Date, tz: string): string => {
  try {
    return at.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz });
  } catch {
    return at.toISOString().slice(0, 10);
  }
};

const daysLate = (byDay: string, today: string): number => Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${byDay}T12:00:00Z`)) / 86_400_000);

/**
 * Open, late or done. A step of the team's is done by what JobFlex can see: a visit booked for them since, the lead
 * reached, a call from JobFlex that got through to them, an answer from the Inbox (or the conversation closed
 * there), the lead closed. A call made from a phone of your own leaves no trace here — "Mark done" on the card is
 * how it learns of that one.
 */
export function nextStepState(r: CallResult, after: AfterCall, now: Date, tz: string): StepState {
  if (r.kind === "call-back") {
    const cb = after.callBack;
    // No row of this call's own: a later call set another call back in its place — that call's card says how it went.
    if (!cb) return { state: "none", words: "" };
    if (cb.status === "waiting" || cb.status === "calling") return { state: "open", words: "Waiting — the desk has not called yet" };
    if (cb.status === "missed") return { state: "late", words: `The desk could not call them back${cb.note ? `: ${cb.note}` : ""}. Call them.` };
    return { state: "done", words: cb.status === "cancelled" ? `Called off${cb.note ? ` — ${cb.note}` : ""}` : `Done${cb.note ? ` — ${cb.note}` : ""}` };
  }
  if (!r.owed) return { state: "none", words: "" };
  if (after.visitAt) return { state: "done", words: `Done — a visit was booked ${shortDay(after.visitAt, tz)}` };
  if (after.reachedAt) return { state: "done", words: `Done — reached ${shortDay(after.reachedAt, tz)}` };
  if (after.calledAt) return { state: "done", words: `Done — called ${shortDay(after.calledAt, tz)}` };
  if (after.answeredAt) return { state: "done", words: `Done — answered ${shortDay(after.answeredAt, tz)}` };
  if (after.markedAt) return { state: "done", words: `Done — marked ${after.markedBy?.trim() ? `by ${after.markedBy.trim()} ` : ""}${shortDay(after.markedAt, tz)}` };
  if (after.inboxClosedAt) return { state: "done", words: `Done — closed in the Inbox ${shortDay(after.inboxClosedAt, tz)}` };
  if (after.closed) return { state: "done", words: "The lead was closed" };
  if (r.by?.kind === "day") {
    const late = daysLate(dayKey(new Date(r.by.at), tz), dayKey(now, tz));
    if (late > 0) return { state: "late", words: `Late — ${late} day${late === 1 ? "" : "s"}` };
  }
  return { state: "open", words: "Still to do" };
}

/** "today" · "tomorrow" · "Thu, Nov 26" for a day; "today at 12:21 PM" for a moment — on the company's clock. */
export function byWords(by: CallResult["by"], now: Date, tz: string): string {
  if (!by) return "";
  const at = new Date(by.at);
  if (by.kind === "time") return callBackTimeWords(at, now, tz);
  const day = dayKey(at, tz);
  const today = dayKey(now, tz);
  if (day === today) return "today";
  if (day === addDays(today, 1)) return "tomorrow";
  // A calendar day, not an instant: worded from the key, so no zone can shift it.
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(new Date(`${day}T12:00:00Z`));
}

/** What the card shows — the result with its words worked out for the person looking. */
export type CallResultView = {
  kind: CallResultKind;
  title: string;
  label: string;
  why: string | null;
  next: string;
  who: string;
  /** "today", "tomorrow at 9:30 AM" — empty when the step has no time. */
  by: string;
  state: StepState["state"];
  stateWords: string;
  /** The team owes the step and it is not done: the card offers "Mark done". */
  canMark?: boolean;
  /** "Reminder sent to the team Nov 25, 3:00 PM" — when one went. */
  reminded?: string | null;
};

export function viewOf(r: CallResult, s: StepState, now: Date, tz: string, log: StepLog | null = null): CallResultView {
  return { kind: r.kind, title: r.title, label: r.label, why: r.why, next: r.next, who: r.who, by: byWords(r.by, now, tz), state: s.state, stateWords: s.words, canMark: r.owed && (s.state === "open" || s.state === "late"), reminded: remindedWords(log, tz) };
}

export function resultView(f: CallFacts, after: AfterCall, now: Date, tz: string, log: StepLog | null = null): CallResultView {
  const r = callResult(f, tz);
  return viewOf(r, nextStepState(r, after, now, tz), now, tz, log);
}

/* ── Reminding the team (owner, 2026-11-25: "Email + text") ───────────── */

/** What is kept beside a call about its next step (SyncState `callstep:<callSid>`, no schema change): when the team
 *  was reminded, and who marked it done. */
export type StepLog = { due?: string | null; late?: string | null; doneAt?: string | null; doneBy?: string | null };

const isoOf = (v: unknown): string | null => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null);

export function cleanStepLog(raw: unknown): StepLog {
  if (!raw || typeof raw !== "object") return {};
  const o = raw as Record<string, unknown>;
  const by = typeof o.doneBy === "string" ? o.doneBy.replace(/\s+/g, " ").trim().slice(0, 60) : "";
  return { due: isoOf(o.due), late: isoOf(o.late), doneAt: isoOf(o.doneAt), doneBy: by || null };
}

/** The day a step is due, the team is reminded from this hour; any later day, from this one. */
export const STEP_DUE_HOUR = 15;
export const STEP_LATE_HOUR = 9;
/** Nobody is emailed or texted about a call before 8 in the morning or from 7 in the evening, the company's time. */
export const STEP_HOURS = { from: 8, to: 19 };
/** A step is chased for this many days after the day it was due — then it is left to CRM → Today. */
export const STEP_CHASE_DAYS = 2;
/** Never sooner than this after the call: the team has only just been told of it. */
export const STEP_GRACE_MS = 2 * 3_600_000;

/**
 * Is a reminder owed right now for a step of the team's? Only a step that has a day and is not done.
 *   "due"   the day it is due, from 3 PM — two hours after the call at the earliest
 *   "late"  the next morning from 9 AM (and for a day after, should that run be missed) — once
 * One of each at most, never a third; nothing outside 8 AM – 7 PM on the company's clock; nothing once someone
 * marked it done (the state says so). A call that ends at 4:50 PM is due that day and has no "due" reminder — two
 * hours on is the evening — only the morning one.
 */
export function stepReminder(r: CallResult, state: StepState, log: StepLog, callEnded: Date, now: Date, tz: string): "due" | "late" | null {
  if (!r.owed || r.by?.kind !== "day") return null;
  if (state.state !== "open" && state.state !== "late") return null;
  const hour = hourOf(now, tz);
  if (hour < STEP_HOURS.from || hour >= STEP_HOURS.to) return null;
  const due = dayKey(new Date(r.by.at), tz);
  const today = dayKey(now, tz);
  if (today > due) {
    if (log.late || daysLate(due, today) > STEP_CHASE_DAYS) return null;
    return hour >= STEP_LATE_HOUR ? "late" : null;
  }
  if (today < due || log.due || log.late) return null;
  if (now.getTime() - callEnded.getTime() < STEP_GRACE_MS) return null;
  return hour >= STEP_DUE_HOUR ? "due" : null;
}

/** "Reminder sent to the team Nov 25, 3:00 PM" — the newest one, and that there were two. */
export function remindedWords(log: StepLog | null | undefined, tz: string): string | null {
  const at = log?.late ?? log?.due ?? null;
  if (!at) return null;
  let when = "";
  try {
    when = new Date(at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: tz });
  } catch {
    when = at.slice(0, 10);
  }
  return log?.late && log?.due ? `The team was reminded twice — last ${when}` : `Reminder sent to the team ${when}`;
}

/** What happened, said of the caller — the reminder's first words after their name. */
const STEP_WHAT: Partial<Record<CallResultKind, string>> = {
  message: "left a message with the AI desk",
  "no-time": "wanted a visit and none was booked",
  promised: "was told by the AI desk that someone would call back",
  failed: "called, and the AI desk could not take the call",
  missed: "was not reached by the AI desk",
  talked: "wanted a visit and none was booked",
};

/** The reminder's facts, for the email and the office text. `href` opens the call — its card has "Mark done". */
export type StepNotice = { kind: CallResultKind; caller: string; phone: string; why: string | null; next: string; late: boolean; lateWords: string; href: string };

export const stepWhat = (kind: CallResultKind): string => STEP_WHAT[kind] ?? "is waiting to hear from you";

/** The step in three words, for a chip and the text: "Call to set a time" for a caller who wanted a visit. */
export const stepShort = (kind: CallResultKind): string => (kind === "no-time" || kind === "talked" ? "Call to set a time" : "Call them back");

/** The office text, one line. */
export function stepNoticeLine(n: StepNotice): string {
  return `${n.late ? "Late" : "Still to do"}: ${n.caller} ${stepWhat(n.kind)}. ${stepShort(n.kind)}: ${n.phone}. Already done? Open the call and press "Mark done": ${n.href}`;
}
