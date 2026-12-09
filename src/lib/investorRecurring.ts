// RECURRING REVENUE — MRR AND ARR (owner, 2026-11-02: "add to the investors link ARR and MRR — the numbers, statistics,
// and a projection if everything grows like it's growing today; make it smart"; chose today's pace with a likely
// range, and what Stripe bills). Pure, so the Figures page, the shared link, the deck and the PDF read the same, and
// the page's budget slider recomputes it in the browser.
//
// TODAY, counted. MRR is the MRR rule (components/v3/admin-subscribers/billing-metrics) over the very subscriptions
// Admin → Revenue adds up — every one Stripe bills: active paid plans, a standing coupon taken off, no trials, no
// grants. ARR = MRR × 12. Back to the start day, a day at a time: the customers paying that day, each at what it is
// billed. The last 30 days: the MRR that started and the MRR that left.
//
// ONE FIGURE WITH ADMIN → REVENUE (owner, 2026-12-08: "it doesn't match with the revenue page … if the revenue page
// is correct, fix it in the investors"). Until then the MRR here summed only the accounts on this page's sign-up
// list, so a subscription whose account an admin had left out of the statistics, or that no JobFlex account claims,
// was billed by Stripe, shown on Revenue and missing here. Being left out of the sign-up figures says nothing about
// the money: those subscriptions are in no sign-up, trial, conversion or cost figure — and they are in the MRR
// (billedOutside), each from its first payment. The customers are counted as customers (payingCustomers), not as
// subscriptions.
//
// AHEAD, at today's pace, a day at a time: the signups of the last full week a day — in proportion to the daily ad
// budget when the slider moves it — converting at the measured trial-to-paid share once their trial is over, each
// billed what a new customer is billed today (the running trials' bills after their trial, else the paying customers'
// average); the trials running now convert at the same share on the day each ends. Churn is measured: of the
// customers whose first month is over, the share who left — taken off every month once one is due, and none before
// (said so). The likely range: the share's and the churn's 90% ranges together — the low side converts at the low
// share and loses at the high churn, the high side the other way.
//
// YEARLY PLANS (owner, 2026-12-02; lib/yearlyPlans). A plan paid by the year counts in MRR as a twelfth of its year's
// bill. Whoever paid a year up front cannot leave month by month: their MRR is held until the day their year ends —
// then it is at the same monthly risk as everyone's, or it leaves that day if a cancellation is booked — and they are
// no part of the measured monthly churn before that day (lib/investors). How many, what they paid and what part of
// MRR they are is said beside the figures.
import { addDays, daysBetween, dollars, longDate, wilson } from "@/lib/investorModel";
import { yearlySentence, type YearlySummary } from "@/lib/yearlyPlans";

export interface RecurringDay {
  date: string;
  mrrCents: number;
  customers: number;
}

export interface RecurringInput {
  since: string;
  today: string;
  /** "stripe": the subscriptions as Stripe holds them; "record": Stripe not read — the platform's own record (list
   *  prices, no coupons), with why. */
  basis: "stripe" | "record";
  error: string | null;
  /** Today, the MRR rule over every subscription Stripe bills (Admin → Revenue's figure): what is billed a month, and
   *  how many customers are billed it (payingCustomers). */
  mrrCents: number;
  customers: number;
  /** From the start day to today. */
  history: RecurringDay[];
  /** The window back from today (the last 30 days, or from the start day): MRR at its start, what started, what left. */
  moved: { from: string; days: number; startCents: number; newCents: number; newCount: number; lostCents: number; lostCount: number };
  /** The trials running now, by the day each ends (one past its end counts from tomorrow): their bills after the
   *  trial, together. */
  trialsEnding: Array<{ date: string; cents: number; count: number }>;
  /** Today's pace (lib/investorModel): signups a day over the last full week, the ad spend a day, the trial's days. */
  signupsPerDay: number;
  spendPerDayCents: number;
  trialDays: number;
  /** What a new customer is billed a month. */
  newCustomerCents: number;
  /** The measured trial-to-paid share: converted of ended. */
  converted: number;
  ended: number;
  /** Of the customers whose first month is over (`due`), how many left; the first renewal still to come when none is.
   *  A customer who paid a year up front is in neither number until that year is over. */
  churn: { left: number; due: number; firstRenewal: string | null };
  /** The plans paid by the year, of the accounts counted here (lib/yearlyPlans): no name in it. Absent on a report
   *  read before 2026-12-02 — then nothing is held and nothing is said. */
  yearly?: YearlySummary | null;
}

export interface RecurringPoint {
  date: string;
  mrrCents: number;
  lowCents: number;
  highCents: number;
}

export interface RecurringMilestone {
  arrCents: number;
  /** null = not within the search (5 years) at that pace. */
  date: string | null;
  early: string | null;
  late: string | null;
}

export interface RecurringAhead {
  spendPerDayCents: number;
  signupsPerDay: number;
  /** Today (index 0) to `days` ahead. */
  points: RecurringPoint[];
  /** The measured share and monthly churn the middle line uses (0–1); share null = none measured. */
  share: number | null;
  churn: number;
  /** The MRR one day of today's pace adds once its trials are over; and the ARR each ad dollar adds that way. */
  addPerDayCents: number | null;
  arrPerAdDollar: number | null;
  /** Where MRR levels off at this pace, losing the measured churn; null = no churn measured. */
  plateauCents: number | null;
  milestones: RecurringMilestone[];
}

/** One subscription of the subscribers read, cut to what the MRR reads (lib/subscribersRead's row fits). */
export interface BilledSub {
  id: string;
  organizationId: string | null;
  stripeCustomerId: string | null;
  countsTowardMrr: boolean;
  amountCents: number;
  createdAt: Date;
}
/** Who is billed: the account, else Stripe's customer, else the subscription alone. */
const payerOf = (x: BilledSub) => x.organizationId ?? x.stripeCustomerId ?? x.id;

/** HOW MANY CUSTOMERS THE MRR IS THE SUM OF: each one billed more than nothing, once. Two subscriptions of one
 *  customer are one customer; a plan a coupon brings to $0 is under the MRR rule and adds nothing — it is no paying
 *  customer. (The count of subscriptions said "paying" of both.) */
export function payingCustomers(rows: readonly BilledSub[]): number {
  return new Set(rows.filter((x) => x.countsTowardMrr && x.amountCents > 0).map(payerOf)).size;
}

/** A customer billed today whose account is not on the page's sign-up list, with what it is billed a month. */
export interface OutsideBilled {
  key: string;
  /** Stripe's customer, to find its payments by; null when the row names none. */
  customer: string | null;
  cents: number;
  /** When its (earliest) subscription was made. */
  createdAt: Date;
}

/** THE SUBSCRIPTIONS STRIPE BILLS TODAY FROM OUTSIDE THE PAGE'S SIGN-UP LIST (`listed`: the accounts it counts) — an
 *  account an admin left out of the statistics, a subscription no JobFlex account claims — one entry a customer. With
 *  the listed accounts' own they add up to the MRR of every row, which is Admin → Revenue's. */
export function billedOutside(rows: readonly BilledSub[], listed: ReadonlySet<string>): OutsideBilled[] {
  const out = new Map<string, OutsideBilled>();
  for (const x of rows) {
    if (!x.countsTowardMrr || x.amountCents <= 0) continue;
    if (x.organizationId !== null && listed.has(x.organizationId)) continue;
    const key = payerOf(x);
    const e = out.get(key);
    out.set(key, e
      ? { ...e, customer: e.customer ?? x.stripeCustomerId, cents: e.cents + x.amountCents, createdAt: x.createdAt < e.createdAt ? x.createdAt : e.createdAt }
      : { key, customer: x.stripeCustomerId, cents: x.amountCents, createdAt: x.createdAt });
  }
  return [...out.values()];
}

/** The day one of them starts to count in the MRR's history: a subscription from before the start day counts from the
 *  first day; one made since counts from its first payment kept (a trial pays at its end) — a payment from before the
 *  subscription was made belongs to an earlier one, and with no payment read it is the day the subscription was made.
 *  Never past today. */
export function outsideStart(made: string, firstPaid: string | undefined, since: string, today: string): string {
  const start = made >= since && firstPaid && firstPaid >= made ? firstPaid : made;
  return start < today ? start : today;
}

export const RECURRING_AHEAD_DAYS = 365;
const SEARCH_DAYS = 5 * 365;
/** The ARR marks a milestone may be, in dollars. */
const MARKS = [10_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000, 2_500_000, 5_000_000, 10_000_000, 25_000_000, 50_000_000];

/** The next three ARR marks above today's, and $1M whenever it is still ahead — the one investors ask about. */
export function milestoneMarks(arrCents: number): number[] {
  const ahead = MARKS.map((d) => d * 100).filter((c) => c > arrCents);
  const next = ahead.slice(0, 3);
  if (ahead.includes(100_000_000) && !next.includes(100_000_000)) next.push(100_000_000);
  return next;
}

/** MRR a day at a time from today, at share `q` and monthly churn `c`, with `signups` a day. */
function run(r: RecurringInput, q: number, c: number, signups: number, n: number): number[] {
  const keep = Math.pow(1 - Math.min(0.99, Math.max(0, c)), 1 / 30);
  const ending = new Map<string, number>();
  for (const t of r.trialsEnding) {
    const d = t.date > r.today ? t.date : addDays(r.today, 1);
    ending.set(d, (ending.get(d) ?? 0) + t.cents);
  }
  const perDay = signups * q * r.newCustomerCents;
  // PAID A YEAR UP FRONT: held, not at monthly risk, until the day the year ends. On that day a plan with a
  // cancellation booked leaves; any other joins the MRR at risk, and loses the measured share from then on.
  const yearEnds = new Map<string, { joins: number; held: number }>();
  let held = 0;
  for (const y of r.yearly?.renewals ?? []) {
    if (y.date <= r.today || y.monthlyCents <= 0) continue;
    const e = yearEnds.get(y.date) ?? { joins: 0, held: 0 };
    yearEnds.set(y.date, { joins: e.joins + (y.stops ? 0 : y.monthlyCents), held: e.held + y.monthlyCents });
    held += y.monthlyCents;
  }
  held = Math.min(held, r.mrrCents);
  let risk = r.mrrCents - held;
  const out = [r.mrrCents];
  for (let k = 1; k <= n; k++) {
    const day = addDays(r.today, k);
    const ends = yearEnds.get(day);
    if (ends) held = Math.max(0, held - ends.held);
    risk = risk * keep + q * (ending.get(day) ?? 0) + (k > r.trialDays ? perDay : 0) + (ends ? ends.joins : 0);
    out.push(risk + held);
  }
  return out;
}

/** What today's pace brings — at today's daily ad budget, or `spendPerDayCents` with signups in proportion. */
export function recurringAhead(r: RecurringInput, spendPerDayCents: number = r.spendPerDayCents, days: number = RECURRING_AHEAD_DAYS): RecurringAhead {
  const signups = r.spendPerDayCents > 0 ? r.signupsPerDay * (spendPerDayCents / r.spendPerDayCents) : r.signupsPerDay;
  const share = r.ended > 0 ? r.converted / r.ended : null;
  const shareRange = wilson(r.converted, r.ended);
  const churn = r.churn.due > 0 ? r.churn.left / r.churn.due : 0;
  const churnRange = r.churn.due > 0 ? wilson(r.churn.left, r.churn.due) : null;
  const q = share ?? 0;
  const qLow = shareRange?.low ?? q;
  const qHigh = shareRange?.high ?? q;
  const cLow = churnRange?.low ?? churn;
  const cHigh = churnRange?.high ?? churn;
  const n = Math.max(days, SEARCH_DAYS);
  const mid = run(r, q, churn, signups, n);
  const low = run(r, qLow, cHigh, signups, n);
  const high = run(r, qHigh, cLow, signups, n);
  const r0 = Math.round;
  const points: RecurringPoint[] = [];
  for (let k = 0; k <= days; k++) points.push({ date: addDays(r.today, k), mrrCents: r0(mid[k]), lowCents: r0(Math.min(low[k], mid[k])), highCents: r0(Math.max(high[k], mid[k])) });
  const first = (line: number[], target: number) => {
    const k = line.findIndex((v) => v * 12 >= target);
    return k < 0 ? null : addDays(r.today, k);
  };
  const milestones = share === null ? [] : milestoneMarks(r.mrrCents * 12).map((arrCents) => ({ arrCents, date: first(mid, arrCents), early: first(high, arrCents), late: first(low, arrCents) }));
  const addPerDay = share === null ? null : signups * q * r.newCustomerCents;
  const keep = Math.pow(1 - Math.min(0.99, churn), 1 / 30);
  return {
    spendPerDayCents,
    signupsPerDay: Math.round(signups * 100) / 100,
    points,
    share,
    churn,
    addPerDayCents: addPerDay === null ? null : r0(addPerDay),
    arrPerAdDollar: addPerDay === null || spendPerDayCents <= 0 ? null : Math.round(((addPerDay * 12) / spendPerDayCents) * 10) / 10,
    plateauCents: addPerDay !== null && churn > 0 ? r0(addPerDay / (1 - keep)) : null,
    milestones,
  };
}

/** The point `days` ahead, or the last one drawn. */
export function aheadAt(a: RecurringAhead, days: number): RecurringPoint {
  return a.points[Math.min(days, a.points.length - 1)];
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const short = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const pct = (x: number) => `${Math.round(x * 100)}%`;
/** "$1,234", or "$1.2M" / "$48k" past ten thousand dollars — a milestone, a projection. */
export function bigDollars(cents: number): string {
  const d = cents / 100;
  if (Math.abs(d) >= 1_000_000) return `$${(d / 1_000_000).toFixed(d >= 10_000_000 ? 0 : 1).replace(/\.0$/, "")}M`;
  if (Math.abs(d) >= 10_000) return `$${Math.round(d / 1000).toLocaleString("en-US")}k`;
  return dollars(cents);
}

/** "Nov 20" in today's year, "Jan 15, 2030" in another. */
export function dayOfYear(date: string, today: string): string {
  return `${short(date)}${date.slice(0, 4) !== today.slice(0, 4) ? `, ${date.slice(0, 4)}` : ""}`;
}

/** When a milestone comes, beside its day: its likely range — "likely Feb 17 – Apr 27, 2027" — or that it does not
 *  within five years. */
export function milestoneWhen(m: RecurringMilestone, today: string): string {
  if (!m.date) return `not within five years at today's pace${m.early ? ` (on the high side, ${dayOfYear(m.early, today)})` : ""}`;
  return m.early && m.early !== m.date ? `likely ${dayOfYear(m.early, today)} – ${m.late ? dayOfYear(m.late, today) : "after five years"}` : "";
}

/** The plain words above the chart. */
export function recurringStory(r: RecurringInput, a: RecurringAhead): { now: string; yearly: string | null; yearlyBrief: string | null; moved: string | null; pace: string | null; ahead: string | null; churn: string } {
  // Who paid a year up front (lib/yearlyPlans): how many, what they paid, their part of the MRR, the first renewal —
  // and the same in one clause, for a slide.
  const yearly = yearlySentence(r.yearly, dollars, (d) => dayOfYear(d, r.today));
  const yearlyBrief = yearlySentence(r.yearly, dollars, (d) => dayOfYear(d, r.today), true);
  const arpa = r.customers > 0 ? Math.round(r.mrrCents / r.customers) : 0;
  const now = r.customers > 0
    ? `JobFlex bills ${dollars(r.mrrCents)} a month today — ${dollars(r.mrrCents * 12)} a year (ARR) — from ${plural(r.customers, "paying customer", "paying customers")}, ${dollars(arpa)} each on average${r.basis === "record" ? " (Stripe not read: the platform's own record, at list prices)" : ""}.`
    : `No customer is billed yet${r.basis === "record" ? " (Stripe not read: the platform's own record)" : ""}.`;
  const m = r.moved;
  const grew = m.startCents > 0 ? ` — ${r.mrrCents >= m.startCents ? "up" : "down"} ${Math.round((Math.abs(r.mrrCents - m.startCents) * 100) / m.startCents)}% from ${dollars(m.startCents)}` : "";
  const moved = m.newCount + m.lostCount > 0
    ? `${m.from === r.since ? `Since ${short(m.from)}` : `In the last ${m.days} days`}: +${dollars(m.newCents)} of MRR from ${plural(m.newCount, "new customer", "new customers")}${m.lostCount > 0 ? `, −${dollars(m.lostCents)} from ${plural(m.lostCount, "customer", "customers")} who left` : ", none lost"}${grew}.`
    : null;
  const pace = a.share === null || a.addPerDayCents === null
    ? null
    : `At today's pace — ${dollars(a.spendPerDayCents)} a day on ads, ${a.signupsPerDay} signups a day, ${pct(a.share)} of trials converting, each new customer billed ${dollars(r.newCustomerCents)} a month — each day of ads adds about ${dollars(a.addPerDayCents)} of MRR once its trials are over${a.arrPerAdDollar !== null ? `: every $1 of ads adds about $${a.arrPerAdDollar} of ARR` : ""}.`;
  const end = a.points[a.points.length - 1];
  const ahead = a.share === null
    ? `No trial has ended yet, so there is no measured rate to project with — the line ahead holds today's customers only.`
    : `In ${a.points.length - 1 >= 365 ? "12 months" : `${a.points.length - 1} days`} (${longDate(end.date)}): ${dollars(end.mrrCents)} a month, ${bigDollars(end.mrrCents * 12)} ARR — likely ${bigDollars(end.lowCents * 12)} to ${bigDollars(end.highCents * 12)}.`;
  const churn = r.churn.due > 0
    ? `Of the ${plural(r.churn.due, "customer", "customers")} whose first month is over, ${r.churn.left} left — ${pct(a.churn)} a month, taken off every month ahead${a.plateauCents !== null ? `; at this pace MRR levels off near ${bigDollars(a.plateauCents)} (${bigDollars(a.plateauCents * 12)} ARR) unless the budget grows` : ""}.`
    : `No customer has reached a renewal yet${r.churn.firstRenewal ? ` — the first comes ${daysBetween(r.today, r.churn.firstRenewal) <= 0 ? "today" : `on ${dayOfYear(r.churn.firstRenewal, r.today)}`}` : ""} — so no churn is taken off; from then on, the measured share who leave is.`;
  return { now, yearly, yearlyBrief, moved, pace, ahead, churn };
}
