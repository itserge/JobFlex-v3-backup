// BUSINESS ADVISOR · THE DAILY SPENDING LIMIT (2026-11-23, stage 5; owner: "$10 a day" for the test). Pure.
//
// Every model call the Advisor makes is priced from the call's own token counts and added to a total for the day
// (UTC). Before a call, the total is compared with the ceiling: at or over it, the Advisor does not ask the model
// and says so. The check comes BEFORE the call and the price is known only AFTER it, so one call can carry the day
// a little over the line — never a second one. The ceiling is the owner's, set in Admin → Business Advisor.

/** The owner's word for the test: ten dollars a day. In cents. */
export const DEFAULT_CEILING_CENTS = 1000;
export const CEILING_MAX_CENTS = 50_000;
/** Stage 20 (the founder's choice for the pilot): each company's own daily limit, inside the overall one. In cents. */
export const DEFAULT_COMPANY_CEILING_CENTS = 200;

/** "2026-11-23" — the day a spend belongs to, in UTC. */
export const dayKey = (now: Date): string => now.toISOString().slice(0, 10);

/** A ceiling as kept: whole cents from 0 (the Advisor asks no model at all) to the maximum; anything odd is the default. */
export function cleanCeiling(v: unknown): number {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0) return DEFAULT_CEILING_CENTS;
  return Math.min(CEILING_MAX_CENTS, Math.round(n));
}

/** Cents as kept: never negative, to a hundredth of a cent (a call can cost less than a cent). */
export const cleanSpent = (v: unknown): number => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
};

export const mayAsk = (spentCents: number, ceilingCents: number): boolean => ceilingCents > 0 && spentCents < ceilingCents;

/** "$0.07", "$10.00" */
export const dollars = (cents: number): string => `$${(Math.round(cents) / 100).toFixed(2)}`;
/** Under a cent is said as that, not as $0.00. */
export const spentWords = (cents: number): string => (cents > 0 && cents < 1 ? "under 1¢" : dollars(cents));

export const LIMIT_REACHED = "The Advisor has reached today's AI limit, so it cannot read new text until tomorrow. What you typed is kept.";
/** The same, for advice. */
export const LIMIT_REACHED_ADVICE = "The Advisor has reached today's AI limit, so it cannot write advice until tomorrow. Nothing was changed.";
/** The same, for a recording: nothing was turned into text, and typing would meet the same limit. */
export const LIMIT_REACHED_VOICE = "The Advisor has reached today's AI limit, so it cannot turn a recording into text until tomorrow. Nothing was sent.";
