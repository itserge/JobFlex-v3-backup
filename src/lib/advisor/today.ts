// BUSINESS ADVISOR · TODAY AND THE CHECK-IN (2026-11-24, stage 11 — the prompt's Phase 1 items 8 and 9: "Advisor
// Today: one screen with primary goal, up to three priorities, a large Talk to Advisor action, and next follow-up.
// Preserve user context and plan history" and "basic progress check-in: user can mark steps done, correct
// assumptions, and ask 'What changed?' No aggressive notifications by default"; RETURN-01 "returning owner sees goal,
// next action and progress; no repeated onboarding"; UX-15). Pure: no model, no database.
//
//   · PROGRESS is the owner's own ticks on the priorities of their newest advice — one SyncState row per company,
//     `advisor:progress:<org>`. A tick belongs to the advice it was made on (its `madeAt`): a newer advice starts a
//     clean list and the old one is kept in the history, never deleted.
//   · WHAT CHANGED is plain code: the facts the newest advice was written from, held against the same facts today —
//     what the owner told it since, what they answered, JobFlex's own counts and totals. No model says what changed.
//   · THE NEXT FOLLOW-UP is one thing, picked by code in a fixed order.
// Nothing here sends anything to anyone: the Advisor waits for the owner to come back.

import { TOPICS, isTopic, type FactLabel, type SnapFact } from "./snapshot";

const HISTORY_MAX = 20;

export type Tick = { at: string; by: string };
export type PastPlan = { madeAt: string; done: number; of: number; closedAt: string };
export type Progress = { v: 1; madeAt: string | null; of: number; done: Record<string, Tick>; history: PastPlan[] };

export const EMPTY_PROGRESS: Progress = { v: 1, madeAt: null, of: 0, done: {}, history: [] };

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const isIso = (x: unknown): x is string => typeof x === "string" && x.length <= 40 && !Number.isNaN(Date.parse(x));

/** A stored row, or an empty one: anything that does not read cleanly is left out, never guessed. */
export function cleanProgress(raw: unknown): Progress {
  if (!isObj(raw) || raw.v !== 1) return { ...EMPTY_PROGRESS, done: {}, history: [] };
  const done: Record<string, Tick> = {};
  if (isObj(raw.done)) {
    for (const [k, t] of Object.entries(raw.done)) {
      if (/^[1-9]$/.test(k) && isObj(t) && isIso(t.at) && typeof t.by === "string") done[k] = { at: t.at, by: t.by.slice(0, 60) };
    }
  }
  const history = Array.isArray(raw.history)
    ? raw.history.flatMap((h): PastPlan[] => (isObj(h) && isIso(h.madeAt) && isIso(h.closedAt) && Number.isInteger(h.done) && Number.isInteger(h.of) ? [{ madeAt: h.madeAt, done: h.done as number, of: h.of as number, closedAt: h.closedAt }] : [])).slice(0, HISTORY_MAX)
    : [];
  const of = Number.isInteger(raw.of) && (raw.of as number) >= 0 && (raw.of as number) <= 9 ? (raw.of as number) : 0;
  return { v: 1, madeAt: isIso(raw.madeAt) ? raw.madeAt : null, of, done, history };
}

/** The priorities ticked for this advice; none when the ticks belong to an older one. */
export function doneFor(p: Progress, madeAt: string | null): number[] {
  if (!madeAt || p.madeAt !== madeAt) return [];
  return Object.keys(p.done).map(Number).sort((a, b) => a - b);
}

/** Earlier plans, newest first: the stored history, and an older advice's ticks not yet moved there. */
export function pastPlans(p: Progress, madeAt: string | null): PastPlan[] {
  const open = p.madeAt && p.madeAt !== madeAt && Object.keys(p.done).length ? [{ madeAt: p.madeAt, done: Object.keys(p.done).length, of: p.of, closedAt: madeAt ?? p.madeAt }] : [];
  return [...open, ...p.history].slice(0, HISTORY_MAX);
}

/**
 * A tick or an untick on priority `n` of the advice made at `madeAt` (which has `of` priorities). Ticks on an older
 * advice are moved to the history first. Null when `n` is not one of the advice's priorities.
 */
export function tick(p: Progress, madeAt: string, of: number, n: number, on: boolean, by: string, now: Date): Progress | null {
  if (!Number.isInteger(n) || n < 1 || n > of || of > 9) return null;
  let base = p;
  if (p.madeAt !== madeAt) {
    const moved = p.madeAt && Object.keys(p.done).length ? [{ madeAt: p.madeAt, done: Object.keys(p.done).length, of: p.of, closedAt: now.toISOString() }] : [];
    base = { v: 1, madeAt, of, done: {}, history: [...moved, ...p.history].slice(0, HISTORY_MAX) };
  }
  const done = { ...base.done };
  if (on) done[String(n)] = done[String(n)] ?? { at: now.toISOString(), by: by.slice(0, 60) };
  else delete done[String(n)];
  return { ...base, of, done };
}

// ── what changed since the newest advice ─────────────────────────────────────

export type Change = { name: string; was: string; now: string; label: FactLabel };

/** One thing a fact is about, whatever it is called today: "u.cash" and "t.q.cash" are both the cash question. */
function subjectOf(id: string): string | null {
  if (id === "u.profit" || id.startsWith("c.")) return null; // never known; worked out from the others
  if (id === "t.focus") return "focus";
  if (id.startsWith("t.q.")) return `q:${id.slice(4)}`;
  if (id.startsWith("u.") && isTopic(id.slice(2))) return `q:${id.slice(2)}`;
  if (id.startsWith("t.")) return `f:${id.slice(2)}`;
  if (id.startsWith("n.") || id.startsWith("u.")) return `m:${id.slice(2)}`;
  if (id.startsWith("r.")) return `r:${id.slice(2)}`;
  return null;
}
const NOT_KNOWN = "Not known";

/**
 * What is different today from the facts the advice was written from. Only real changes: a fact that was not known
 * then and is not known now is not one. At most `max`, in the order the facts are listed today.
 */
export function whatChanged(before: readonly SnapFact[], now: readonly SnapFact[], max = 8): Change[] {
  const was = new Map<string, SnapFact>();
  for (const f of before) {
    const k = subjectOf(f.id);
    if (k && !(was.has(k) && f.label === "unknown")) was.set(k, f);
  }
  const is = new Map<string, SnapFact>();
  for (const f of now) {
    const k = subjectOf(f.id);
    if (k && !(is.has(k) && f.label === "unknown")) is.set(k, f);
  }
  const out: Change[] = [];
  for (const k of [...new Set([...is.keys(), ...was.keys()])]) {
    const b = was.get(k);
    const a = is.get(k);
    const bKnown = b && b.label !== "unknown";
    const aKnown = a && a.label !== "unknown";
    if (!bKnown && !aKnown) continue;
    if (bKnown && aKnown && b!.text === a!.text) continue;
    const topic = k.startsWith("q:") ? k.slice(2) : "";
    const name = isTopic(topic) ? TOPICS[topic].unknown : (a ?? b)!.name;
    out.push({ name, was: bKnown ? b!.text : NOT_KNOWN, now: aKnown ? a!.text : a ? NOT_KNOWN : "No longer there", label: (aKnown ? a! : b!).label });
    if (out.length >= max) break;
  }
  return out;
}

// ── the one next thing ───────────────────────────────────────────────────────

export type NextKind = "tell" | "advice" | "answer" | "priority" | "update";
export type Next = { kind: NextKind; n: number | null };

/**
 * What the owner should do next, in a fixed order: tell the Advisor about the business; get a first advice; answer
 * the one question it asked; the first priority not done; with all done, update the advice.
 */
export function nextUp(input: { ready: boolean; advice: number[]; done: readonly number[]; question: boolean }): Next {
  if (!input.advice.length) return { kind: input.ready ? "advice" : "tell", n: null };
  if (input.question) return { kind: "answer", n: null };
  const open = input.advice.find((n) => !input.done.includes(n));
  return open ? { kind: "priority", n: open } : { kind: "update", n: null };
}
