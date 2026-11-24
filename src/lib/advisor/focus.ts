// BUSINESS ADVISOR · WHAT THE OWNER WANTS HELP WITH FIRST (2026-11-23, stage 3; the prompt's goal selection). Pure.
//
// One primary focus, and up to two more. The five the prompt names for the first build; "Protect my projects" is
// shown as coming later and can never be picked. The choice steers what the Advisor looks at first — it is the
// company's (kept per company), it can be changed at any time, and every change is kept with its date.
//
//   · ADVISOR_GOALS / LATER_GOAL — the choices, in the owner's words from the approved preview.
//   · cleanFocus                 — what is kept, read back tolerantly.
//   · applyFocus                 — a new choice, checked; the one before it goes to the history.

export const ADVISOR_GOALS = [
  { id: "understand", name: "Understand my business", line: "Where you stand today and what to fix first" },
  { id: "profit", name: "Increase my profit", line: "Pricing, job costs and getting paid" },
  { id: "customers", name: "Get more customers", line: "Leads, follow-up and closing" },
  { id: "scale", name: "Scale my business", line: "Can your crews, cash and sales carry more work?" },
  { id: "operations", name: "Improve operations", line: "Scheduling, crews and your own workload" },
] as const;
export type GoalId = (typeof ADVISOR_GOALS)[number]["id"];

/** Shown, never pickable, until Project Watch is built (the prompt's Phase 3). */
export const LATER_GOAL = { id: "projects", name: "Protect my projects", line: "Watch a build or a remodel for budget and schedule risks" } as const;

/** "Not sure? Start with a business checkup." */
export const CHECKUP_GOAL: GoalId = "understand";
export const ALSO_MAX = 2;
export const HISTORY_MAX = 20;

export const isGoalId = (v: unknown): v is GoalId => typeof v === "string" && ADVISOR_GOALS.some((g) => g.id === v);
export const goalName = (id: GoalId | null | undefined): string => ADVISOR_GOALS.find((g) => g.id === id)?.name ?? "";

export type FocusChange = { at: string; by: string | null; primary: GoalId; also: GoalId[] };
export type FocusRecord = { v: 1; primary: GoalId | null; also: GoalId[]; setAt: string | null; by: string | null; history: FocusChange[] };

export const emptyFocus = (): FocusRecord => ({ v: 1, primary: null, also: [], setAt: null, by: null, history: [] });

const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const iso = (v: unknown): string | null => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);

/** Up to two, each a real goal, none twice, never the primary. */
function cleanAlso(raw: unknown, primary: GoalId | null): GoalId[] {
  if (!Array.isArray(raw)) return [];
  const out: GoalId[] = [];
  for (const g of raw) if (isGoalId(g) && g !== primary && !out.includes(g) && out.length < ALSO_MAX) out.push(g);
  return out;
}

export function cleanFocus(raw: unknown): FocusRecord {
  const out = emptyFocus();
  if (!raw || typeof raw !== "object") return out;
  const r = raw as Record<string, unknown>;
  out.primary = isGoalId(r.primary) ? r.primary : null;
  out.also = out.primary ? cleanAlso(r.also, out.primary) : [];
  out.setAt = out.primary ? iso(r.setAt) : null;
  out.by = out.primary ? text(r.by, 120) : null;
  if (Array.isArray(r.history)) {
    for (const h of r.history) {
      if (!h || typeof h !== "object") continue;
      const x = h as Record<string, unknown>;
      const at = iso(x.at);
      if (!isGoalId(x.primary) || !at) continue;
      out.history.push({ at, by: text(x.by, 120), primary: x.primary, also: cleanAlso(x.also, x.primary) });
      if (out.history.length >= HISTORY_MAX) break;
    }
  }
  return out;
}

export type FocusResult = { ok: true; record: FocusRecord; changed: boolean } | { ok: false; error: string };

/** A new choice. The same choice again changes nothing; a different one sends the old one to the history, newest first. */
export function applyFocus(rec: FocusRecord, input: { primary: unknown; also?: unknown }, who: string | null, now: string): FocusResult {
  if (input.primary === LATER_GOAL.id) return { ok: false, error: "“Protect my projects” comes later. Pick one of the five for now." };
  if (!isGoalId(input.primary)) return { ok: false, error: "Pick what you want help with first." };
  if (input.also !== undefined && !Array.isArray(input.also)) return { ok: false, error: "That choice could not be read." };
  const asked = Array.isArray(input.also) ? input.also : [];
  if (asked.some((g) => !isGoalId(g))) return { ok: false, error: asked.includes(LATER_GOAL.id) ? "“Protect my projects” comes later. Pick from the five for now." : "That choice could not be read." };
  if (asked.filter((g) => g !== input.primary).length > ALSO_MAX) return { ok: false, error: `One first, and up to ${ALSO_MAX} more.` };
  const also = cleanAlso(asked, input.primary);
  const same = rec.primary === input.primary && rec.also.length === also.length && rec.also.every((g, i) => g === also[i]);
  if (same) return { ok: true, record: rec, changed: false };
  const history = rec.primary ? [{ at: rec.setAt ?? now, by: rec.by, primary: rec.primary, also: rec.also }, ...rec.history].slice(0, HISTORY_MAX) : rec.history;
  return { ok: true, record: { v: 1, primary: input.primary, also, setAt: now, by: who, history }, changed: true };
}
