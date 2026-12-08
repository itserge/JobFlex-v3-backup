// YEARLY PLANS, PAID UP FRONT (owner, 2026-12-02: "someone bought an annual subscription … if somebody paid up front,
// divide it by 12 months and add it everywhere as recurring revenue each month, and show in the statistics and the
// investors link how many yearly subscriptions are prepaid — make it smart").
//
// The rule, written once: a plan billed by the year counts in MRR as a TWELFTH of its year's bill, every month of the
// year it paid for; the whole payment is cash on the day it was paid (Collected), never a month's revenue. This file
// holds the term arithmetic that rule needs and the figures both Admin → Revenue and the investors link show about
// those plans — how many, what they paid up front, what part of MRR they are, how much of the money is for months
// still ahead, and when each comes up for renewal. Pure: no clock, no database, no Stripe.

export type TermInterval = "day" | "week" | "month" | "year";

/** What a subscription is billed by: every `count` `interval`s. */
export interface BillingTerm {
  interval: TermInterval;
  count: number;
}

const INTERVALS: readonly TermInterval[] = ["day", "week", "month", "year"];
const DAY_MS = 86_400_000;

/** How many months one term covers (a year is 12, a week 12/52, a day 12/365 — the MRR rule's own normalising). */
export function termMonths(t: BillingTerm): number {
  const c = Math.max(1, t.count);
  return t.interval === "year" ? 12 * c : t.interval === "week" ? (12 * c) / 52 : t.interval === "day" ? (12 * c) / 365 : c;
}

/** How many days one term runs. */
export function termDays(t: BillingTerm): number {
  const c = Math.max(1, t.count);
  return t.interval === "year" ? 365 * c : t.interval === "week" ? 7 * c : t.interval === "day" ? c : (365 / 12) * c;
}

/** A term's bill as one month's worth, in whole cents. */
export function monthOfTerm(termCents: number, t: BillingTerm): number {
  return Math.round(termCents / termMonths(t));
}

/** Paid by the year (or longer): the term covers twelve months or more. */
export function isYearly(t: BillingTerm | null | undefined): t is BillingTerm {
  return !!t && termMonths(t) >= 12;
}

/**
 * The one term a subscription's recurring lines share. Null when there is no line, when a line names no interval this
 * rule knows, or when the lines do not all share one — then nothing here calls the subscription yearly.
 */
export function sharedTerm(lines: ReadonlyArray<{ interval?: string | null; count?: number | null }>): BillingTerm | null {
  let term: BillingTerm | null = null;
  for (const l of lines) {
    const interval = INTERVALS.find((i) => i === l.interval);
    if (!interval) return null;
    const count = Math.max(1, Math.round(l.count ?? 1));
    if (!term) term = { interval, count };
    else if (term.interval !== interval || term.count !== count) return null;
  }
  return term;
}

/** What the figures read of one subscription — a subscriber row (lib/subscribersRead) satisfies it. */
export interface YearlyFacts {
  status: string;
  countsTowardMrr: boolean;
  /** A month's worth, after the standing discount. */
  amountCents: number;
  term?: BillingTerm | null;
  /** One whole term's bill, after the standing discount. */
  termCents?: number;
  /** The end of the period paid for — the renewal day; for a trial, the day of its first bill. */
  currentPeriodEnd: Date | null;
  createdAt: Date;
  /** A cancellation is booked: it runs to the end of what was paid and does not renew. */
  changeKind?: string;
  organizationId: string | null;
  orgName: string;
  planName: string;
}

export interface YearlyRenewal {
  /** The day the year paid for ends (the caller's calendar). */
  date: string;
  /** What it counts for in MRR until then. */
  monthlyCents: number;
  /** What its term billed up front. */
  upfrontCents: number;
  /** A cancellation is booked: it leaves on that day instead of renewing. */
  stops: boolean;
}

/** The figures, with no name in them — safe for the investors link. */
export interface YearlySummary {
  /** Paid yearly plans counted in MRR. */
  count: number;
  /** Their part of MRR: a twelfth of each year's bill. */
  mrrCents: number;
  /** What their running terms billed up front, together. */
  upfrontCents: number;
  /** Of that, the part that pays for days still ahead. */
  aheadCents: number;
  /** Their part of MRR in percent, one decimal; null when MRR is nothing. */
  sharePct: number | null;
  /** Each one's renewal, the earliest first. */
  renewals: YearlyRenewal[];
  /** The first renewal still to come. */
  nextRenewal: string | null;
  /** Of `count`, how many have a cancellation booked. */
  stopping: number;
  /** Trials running on a yearly plan, no cancellation booked: what they will be billed up front, and from when. */
  trials: { count: number; upfrontCents: number; mrrCents: number; firstBill: string | null };
}

/** One yearly plan, named — Admin → Revenue's own list, never the investors link. */
export interface YearlyRow {
  organizationId: string | null;
  name: string;
  plan: string;
  state: "paid" | "trial";
  /** The day the subscription began. */
  since: string;
  /** The renewal day; for a trial, the day of its first bill. */
  renews: string | null;
  upfrontCents: number;
  monthlyCents: number;
  stops: boolean;
}

export type YearlyReport = YearlySummary & { list: YearlyRow[] };

const stopsOf = (r: YearlyFacts) => r.changeKind === "cancel-scheduled";
const upfrontOf = (r: YearlyFacts) => (r.termCents && r.termCents > 0 ? r.termCents : r.term ? Math.round(r.amountCents * termMonths(r.term)) : 0);
/** Paid, and counted in MRR, by the year. */
const isPaidYearly = (r: YearlyFacts) => r.countsTowardMrr && isYearly(r.term);
/** On trial with a yearly plan, and staying: the first bill is a year's. */
const isTrialYearly = (r: YearlyFacts) => r.status === "TRIALING" && isYearly(r.term) && !stopsOf(r);

/**
 * How many plans are paid by the year and what that means for the figures.
 * `mrrCents`: the MRR the rows add up to (the caller's own figure — the share is of it).
 * `dayOf`: a moment as a day of the caller's calendar (YYYY-MM-DD).
 */
export function yearlySummary(rows: readonly YearlyFacts[], now: Date, mrrCents: number, dayOf: (at: Date) => string): YearlySummary {
  const paid = rows.filter(isPaidYearly);
  const today = dayOf(now);
  const renewals: YearlyRenewal[] = [];
  let ahead = 0;
  for (const r of paid) {
    const upfront = upfrontOf(r);
    if (r.currentPeriodEnd) {
      const left = (r.currentPeriodEnd.getTime() - now.getTime()) / DAY_MS;
      ahead += upfront * Math.min(1, Math.max(0, left / termDays(r.term as BillingTerm)));
      renewals.push({ date: dayOf(r.currentPeriodEnd), monthlyCents: r.amountCents, upfrontCents: upfront, stops: stopsOf(r) });
    }
  }
  renewals.sort((a, b) => a.date.localeCompare(b.date));
  const mine = paid.reduce((a, r) => a + r.amountCents, 0);
  const trials = rows.filter(isTrialYearly);
  const firstBills = trials.map((r) => (r.currentPeriodEnd ? dayOf(r.currentPeriodEnd) : null)).filter((d): d is string => !!d).sort();
  return {
    count: paid.length,
    mrrCents: mine,
    upfrontCents: paid.reduce((a, r) => a + upfrontOf(r), 0),
    aheadCents: Math.round(ahead),
    sharePct: mrrCents > 0 ? Math.round((mine * 1000) / mrrCents) / 10 : null,
    renewals,
    nextRenewal: renewals.find((x) => x.date > today && !x.stops)?.date ?? null,
    stopping: paid.filter(stopsOf).length,
    trials: { count: trials.length, upfrontCents: trials.reduce((a, r) => a + upfrontOf(r), 0), mrrCents: trials.reduce((a, r) => a + r.amountCents, 0), firstBill: firstBills[0] ?? null },
  };
}

/** The same plans one by one, named: the paid ones by renewal day, then the trials by their first bill. */
export function yearlyList(rows: readonly YearlyFacts[], dayOf: (at: Date) => string): YearlyRow[] {
  const row = (r: YearlyFacts, state: YearlyRow["state"]): YearlyRow => ({
    organizationId: r.organizationId, name: r.orgName, plan: r.planName, state,
    since: dayOf(r.createdAt), renews: r.currentPeriodEnd ? dayOf(r.currentPeriodEnd) : null,
    upfrontCents: upfrontOf(r), monthlyCents: r.amountCents, stops: stopsOf(r),
  });
  const byDay = (a: YearlyRow, b: YearlyRow) => (a.renews ?? "9999").localeCompare(b.renews ?? "9999") || a.name.localeCompare(b.name);
  return [...rows.filter(isPaidYearly).map((r) => row(r, "paid")).sort(byDay), ...rows.filter(isTrialYearly).map((r) => row(r, "trial")).sort(byDay)];
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/**
 * The one sentence about yearly plans for a reader who sees no names (the investors link, its PDF, the decks). Null
 * when no plan is paid by the year and no trial is on one. `money`: cents as the page writes money; `day`: a day as
 * the page writes a date. `brief`: the paid ones only, in one short clause — a slide's note.
 */
export function yearlySentence(y: YearlySummary | null | undefined, money: (cents: number) => string, day: (date: string) => string, brief = false): string | null {
  if (!y || (y.count === 0 && (brief || y.trials.count === 0))) return null;
  if (brief) return `${plural(y.count, "customer has", "customers have")} paid a full year up front (${money(y.upfrontCents)}${y.count === 1 ? "" : " together"}), counted as a twelfth each month.`;
  const parts: string[] = [];
  if (y.count > 0) {
    const renew = y.nextRenewal ? `; ${y.count === 1 ? "it renews" : "the first of them renews"} on ${day(y.nextRenewal)}` : "";
    const stop = y.stopping > 0 ? `; ${y.stopping === y.count ? (y.count === 1 ? "it has" : "all have") : `${y.stopping} of them ${y.stopping === 1 ? "has" : "have"}`} a cancellation booked for the end of the year` : "";
    parts.push(`${plural(y.count, "customer has", "customers have")} paid a full year up front — ${money(y.upfrontCents)}${y.count === 1 ? "" : " together"} — and ${y.count === 1 ? "counts" : "count"} as a twelfth of it each month: ${money(y.mrrCents)} of the MRR${y.aheadCents > 0 ? `, with ${money(y.aheadCents)} already paid for the months ahead` : ""}${renew}${stop}.`);
  }
  if (y.trials.count > 0) {
    parts.push(`${plural(y.trials.count, "trial is", "trials are")} on a yearly plan: ${money(y.trials.upfrontCents)} up front${y.trials.firstBill ? ` from ${day(y.trials.firstBill)}` : ""} if ${y.trials.count === 1 ? "it stays" : "they stay"}.`);
  }
  return parts.join(" ");
}
