// A QUALITY CHECK ON EVERY CALL (2026-11-26; the AI desk audit of 2026-11-24 — "visible quality checks" — and the
// owner: "do it"). Until now the only checks of how the desk talked were JobFlex's own practice calls; a shop owner
// had a transcript to read and nothing else.
//
// Here, with no I/O and no model: a short list of things a good front desk does on a call, each checked against what
// the call itself wrote down — the hello, the caller's name, what the job is, the address, a next step nobody is left
// waiting on, and whether the caller had to keep cutting in. Each is passed, missed (with what to do about it), or
// left out when it does not apply to this call (a question about hours needs no address). Worked out once, when the
// call ends (lib/aiDesk/liveCall finishCall), and kept beside the call: it is what the desk got ON THE CALL — the team
// filling a name in later does not change it.
//
// Free: no AI reads the call for this. Pure and browser-safe (relative imports only).
// Proved by qa/tests/logic/desk-call-quality.check.ts.
import type { CallResultKind } from "./callResult";
import { realName } from "./onFileShared";

export type QualityKey = "answered" | "recorded" | "name" | "job" | "address" | "next" | "listened";
export type QualityCheck = { key: QualityKey; label: string; ok: boolean; words: string };
export type CallQuality = { checks: QualityCheck[]; passed: number; total: number };

export type QualityFacts = {
  direction: "INBOUND" | "OUTBOUND";
  kind: CallResultKind;
  /** The desk's first line on the call, as written down — the hello. Null: the desk said nothing. */
  firstDeskLine: string | null;
  /** The lead the call is on, as it stands when the call ends. */
  lead: { name: string | null; job: string | null; address: string | null } | null;
  /** The address the visit was booked for. */
  visitAddress: string | null;
  /** How many times the caller talked over the desk and it stopped (the voice server's count). Null: not counted. */
  interruptions: number | null;
  /** Why the desk could not take the call, when it could not. */
  error: string | null;
};

/** A call where the desk took the caller's details down: they left something the team acts on. */
const TOOK_DETAILS = new Set<CallResultKind>(["booked", "message", "no-time", "call-back", "promised"]);
/** A call about a visit: the address is part of it. */
const ABOUT_A_VISIT = new Set<CallResultKind>(["booked", "no-time"]);
/** Calls with nobody to talk to: nothing about the conversation can be checked. */
const NO_CONVERSATION = new Set<CallResultKind>(["silent", "missed"]);

/** The caller cut in this many times or more: the desk's answers are likely too long. */
export const TOO_MANY_CUT_INS = 3;
const RECORDED = /\brecord(?:ed|ing)?\b/i;
const has = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, " ").trim().length > 1;

/** The checks that apply to this call, each passed or missed. Empty for a call with nobody to talk to. */
export function callQuality(f: QualityFacts): CallQuality {
  const checks: QualityCheck[] = [];
  const add = (key: QualityKey, label: string, ok: boolean, missWords: string, okWords = "") => checks.push({ key, label, ok, words: ok ? okWords : missWords });
  if (f.kind === "failed") {
    add("answered", "The desk took the call", false, `It could not start${f.error ? ` (${f.error})` : ""} — the caller was asked to leave a message. Call them back.`);
    return done(checks);
  }
  if (NO_CONVERSATION.has(f.kind)) return done(checks);

  if (f.firstDeskLine !== null) {
    add(
      "recorded",
      "Said the line is recorded",
      RECORDED.test(f.firstDeskLine),
      "The hello did not say the call is recorded. Some states require callers to be told — pick a hello that says so in AI desk setup → Your business.",
    );
  }
  if (TOOK_DETAILS.has(f.kind)) {
    add("name", "Got the caller's name", realName(f.lead?.name), "No name was taken. Ask for it when you call them back.");
    add("job", "Found out what the job is", has(f.lead?.job), "What the job is was not written down. Ask when you call them back.");
  }
  if (ABOUT_A_VISIT.has(f.kind)) {
    add("address", "Got the job's address", has(f.visitAddress) || has(f.lead?.address), f.kind === "booked" ? "The visit was booked with no address. Confirm it before anyone drives out." : "No address was taken. Ask for it when you set the time.");
  }
  if (f.direction === "INBOUND") {
    add(
      "next",
      "Wrote down what it promised",
      f.kind !== "promised",
      "It told the caller someone would call back and wrote nothing down. JobFlex made the lead and told your team — call them.",
    );
  }
  if (f.interruptions !== null) {
    add(
      "listened",
      "Kept its answers short",
      f.interruptions < TOO_MANY_CUT_INS,
      `The caller had to cut in ${f.interruptions} times — its answers may be running long. Read the transcript; shorten what it says about your business in AI desk setup.`,
    );
  }
  return done(checks);
}

function done(checks: QualityCheck[]): CallQuality {
  return { checks, passed: checks.filter((c) => c.ok).length, total: checks.length };
}

/** What is kept beside the call (CallOutcome.quality): read back clean, or null. */
export function cleanQuality(raw: unknown): CallQuality | null {
  if (!raw || typeof raw !== "object") return null;
  const list = Array.isArray((raw as { checks?: unknown }).checks) ? ((raw as { checks: unknown[] }).checks as unknown[]) : null;
  if (!list) return null;
  const keys = new Set<QualityKey>(["answered", "recorded", "name", "job", "address", "next", "listened"]);
  const checks: QualityCheck[] = [];
  for (const c of list) {
    if (!c || typeof c !== "object") continue;
    const o = c as Record<string, unknown>;
    if (typeof o.key !== "string" || !keys.has(o.key as QualityKey) || typeof o.ok !== "boolean") continue;
    checks.push({ key: o.key as QualityKey, label: typeof o.label === "string" ? o.label.slice(0, 80) : String(o.key), ok: o.ok, words: typeof o.words === "string" ? o.words.slice(0, 300) : "" });
  }
  return done(checks);
}

/** The voice server's counts for a call, read back clean (they come over the wire). */
export type HeardStats = { interruptions: number; nudges: number; late: number; ignored: number };
export function cleanHeard(raw: unknown): HeardStats | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(999, Math.round(v)) : 0);
  if (typeof o.interruptions !== "number") return null;
  return { interruptions: n(o.interruptions), nudges: n(o.nudges), late: n(o.late), ignored: n(o.ignored) };
}

/** "5 of 6 checks passed" · "All 4 checks passed". */
export function qualityWords(q: CallQuality): string {
  if (!q.total) return "";
  return q.passed === q.total ? `All ${q.total} check${q.total === 1 ? "" : "s"} passed` : `${q.passed} of ${q.total} checks passed`;
}
