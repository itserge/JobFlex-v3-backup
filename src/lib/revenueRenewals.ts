// RENEWALS — DO THEY KEEP PAYING? (owner, 2026-11-29: "check if you calculate that people on the next month renew are
// getting not paid and their account getting closed … show in the revenue page, while we go forward, how many people
// on the next recurring period are failing and not getting back after all tries to charge them again").
//
// Pure: one pass over the Stripe bills and subscriptions the Revenue read already holds (lib/revenue-server) — no
// extra Stripe call. Each plan bill of a new period ("subscription_cycle", money owed) is one of two kinds:
//   first    the first charge after the trial — no earlier bill on that subscription was paid;
//   renewal  month two and after — the subscription had paid before.
// and has one outcome:
//   paid       paid on its first try;
//   recovered  paid, after one or more failed tries (Stripe's retries, or a new card);
//   retrying   still open, Stripe has another try booked (or has not tried yet);
//   lost       Stripe stopped trying and it was never paid: still open with no try left, marked uncollectible, or
//              voided after a failed try. The plan closes (UNPAID / canceled — lib/planStatus);
//   skipped    voided before any try (a plan canceled first) — not a bill that was owed, left out.
// Bills are dated by the day they were made (Pacific, like the rest of the page) and counted by that month.
// Separately, from the subscriptions: who closed after paying at least once (canceled by the customer, or by Stripe
// for not paying), and what renews in the next 30 days.

import { revenueDate } from "@/lib/revenue-contract";

export type RenewalKind = "first" | "renewal";
export type RenewalOutcome = "paid" | "recovered" | "retrying" | "lost";

/** One Stripe bill, the fields this needs (lib/revenue-server maps Stripe.Invoice onto it). Times in epoch seconds. */
export interface RenewalBill {
  id: string;
  customer: string;
  subscription: string;
  created: number;
  currency: string;
  billingReason: string | null;
  status: string;
  amountDue: number;
  amountPaid: number;
  /** Stripe's attempt_count: every try, the successful one too. */
  attempts: number;
  attempted: boolean;
  nextTry: number | null;
  paidAt: number | null;
  /** What of the money taken went back since (refunded, or lost to a chargeback) — for lib/revenueStay, which does
   *  not count a month whose payment was returned in full. Absent = nothing went back. */
  refundedCents?: number;
}

/** One Stripe subscription, the fields this needs. */
export interface RenewalSub {
  id: string;
  customer: string;
  status: string;
  /** The end of the period now billed (the next renewal), when not on trial. */
  periodEnd: number | null;
  trialEnd: number | null;
  cancelAtPeriodEnd: boolean;
  cancelAt: number | null;
  endedAt: number | null;
  canceledAt: number | null;
  /** Stripe's cancellation_details.reason: cancellation_requested · payment_failed · payment_disputed. */
  cancelReason: string | null;
  /** What it bills a month (the subscriber row's amount), for "coming up". */
  monthlyCents: number;
  /** When the subscription was made, and whether it is billed by the year — for lib/revenueStay (a plan made after a
   *  renewal day is a return; a yearly plan has no renewal day a month on). Absent = not known. */
  created?: number;
  yearly?: boolean;
}

export interface RenewalTally {
  due: number;
  dueCents: number;
  paid: number;
  paidCents: number;
  recovered: number;
  recoveredCents: number;
  retrying: number;
  retryingCents: number;
  lost: number;
  lostCents: number;
}

export interface RenewalMonth {
  /** YYYY-MM (Pacific). */
  month: string;
  first: RenewalTally;
  renewal: RenewalTally;
  /** Plans that had paid at least once and ended this month, by who ended them. */
  closed: { byCustomer: number; notPaying: number; other: number };
}

/** One bill of month two and after that did not go through on its first try — who, how much, and where it stands. */
export interface RenewalCase {
  invoiceId: string;
  customer: string;
  name: string;
  kind: RenewalKind;
  outcome: Exclude<RenewalOutcome, "paid">;
  /** When the bill was made (ISO). */
  dueAt: string;
  cents: number;
  attempts: number;
  /** Paid at (recovered), or the next try (retrying), ISO. */
  at: string | null;
  /** The subscription's status now (Stripe's word). */
  subStatus: string;
}

export interface RenewalsReport {
  months: RenewalMonth[];
  /** Renewals (month two and after) not paid on their first try, newest first (capped). */
  cases: RenewalCase[];
  /** Right now: bills Stripe is still retrying. */
  retryingNow: { renewal: number; renewalCents: number; first: number; firstCents: number };
  /** The next 30 days: renewals due (active plans not set to cancel) and trials whose first charge comes. */
  upcoming: { days: number; renewals: number; renewalCents: number; trials: number; trialCents: number; cancelling: number };
}

const empty = (): RenewalTally => ({ due: 0, dueCents: 0, paid: 0, paidCents: 0, recovered: 0, recoveredCents: 0, retrying: 0, retryingCents: 0, lost: 0, lostCents: 0 });
const DAY = 86_400;
const CASES_MAX = 60;

/** A bill's outcome, or null when it was never owed (voided before a try) or is not final yet as a draft. */
export function renewalOutcome(b: Pick<RenewalBill, "status" | "attempts" | "attempted" | "nextTry">): RenewalOutcome | null {
  switch (b.status) {
    case "paid":
      return b.attempts > 1 ? "recovered" : "paid";
    case "open":
      // A booked try, or none made yet (just finalized): still being charged. No try left after a failure: lost.
      return b.nextTry || !b.attempted ? "retrying" : "lost";
    case "uncollectible":
      return "lost";
    case "void":
      return b.attempted || b.attempts > 0 ? "lost" : null;
    default:
      return null;
  }
}

export function computeRenewals(input: {
  bills: RenewalBill[];
  subs: RenewalSub[];
  currency: string;
  now: number;
  nameOf: (customer: string) => string;
  /** How many months to keep, newest last (the page shows them all). */
  months?: number;
}): RenewalsReport {
  const { bills, subs, currency, now, nameOf } = input;
  const keepMonths = input.months ?? 4;
  const byMonth = new Map<string, RenewalMonth>();
  const monthOf = (sec: number) => revenueDate(sec).slice(0, 7);
  const slot = (month: string) => {
    let m = byMonth.get(month);
    if (!m) byMonth.set(month, (m = { month, first: empty(), renewal: empty(), closed: { byCustomer: 0, notPaying: 0, other: 0 } }));
    return m;
  };
  const cases: RenewalCase[] = [];
  const retryingNow = { renewal: 0, renewalCents: 0, first: 0, firstCents: 0 };
  /** Subscriptions that have paid at least once (any plan bill with money). */
  const paidSubs = new Set<string>();

  const bySub = new Map<string, RenewalBill[]>();
  for (const b of bills) {
    if (!b.subscription || b.currency !== currency) continue;
    const list = bySub.get(b.subscription) ?? [];
    list.push(b);
    bySub.set(b.subscription, list);
  }
  const subStatus = new Map(subs.map((s) => [s.id, s.status]));

  for (const [subId, list] of bySub) {
    list.sort((a, b) => a.created - b.created || a.id.localeCompare(b.id));
    let paidBefore = false;
    for (const b of list) {
      const owed = b.billingReason === "subscription_cycle" && b.amountDue > 0 && b.status !== "draft";
      if (owed) {
        const outcome = renewalOutcome(b);
        if (outcome) {
          const kind: RenewalKind = paidBefore ? "renewal" : "first";
          const t = slot(monthOf(b.created))[kind];
          const cents = b.amountDue;
          t.due += 1;
          t.dueCents += cents;
          if (outcome === "paid") { t.paid += 1; t.paidCents += cents; }
          if (outcome === "recovered") { t.recovered += 1; t.recoveredCents += cents; }
          if (outcome === "retrying") {
            t.retrying += 1;
            t.retryingCents += cents;
            if (kind === "renewal") { retryingNow.renewal += 1; retryingNow.renewalCents += cents; }
            else { retryingNow.first += 1; retryingNow.firstCents += cents; }
          }
          if (outcome === "lost") { t.lost += 1; t.lostCents += cents; }
          // The list is the renewals' (the trial-end first charges have Admin → Revenue → Failed payments).
          if (outcome !== "paid" && kind === "renewal") {
            cases.push({
              invoiceId: b.id,
              customer: b.customer,
              name: nameOf(b.customer),
              kind,
              outcome,
              dueAt: new Date(b.created * 1000).toISOString(),
              cents,
              attempts: b.attempts,
              at: outcome === "recovered" && b.paidAt ? new Date(b.paidAt * 1000).toISOString() : outcome === "retrying" && b.nextTry ? new Date(b.nextTry * 1000).toISOString() : null,
              subStatus: subStatus.get(subId) ?? "",
            });
          }
        }
      }
      if (b.status === "paid" && b.amountPaid > 0) {
        paidBefore = true;
        paidSubs.add(subId);
      }
    }
  }

  // Who closed after paying at least once, by the month the plan ended.
  for (const s of subs) {
    if (!paidSubs.has(s.id)) continue;
    const ended = s.status === "canceled" ? s.endedAt ?? s.canceledAt : null;
    if (!ended) continue;
    const c = slot(monthOf(ended)).closed;
    if (s.cancelReason === "cancellation_requested") c.byCustomer += 1;
    else if (s.cancelReason === "payment_failed") c.notPaying += 1;
    else c.other += 1;
  }

  // The next 30 days.
  const until = now + 30 * DAY;
  const upcoming = { days: 30, renewals: 0, renewalCents: 0, trials: 0, trialCents: 0, cancelling: 0 };
  for (const s of subs) {
    const stops = s.cancelAtPeriodEnd || (s.cancelAt !== null && s.cancelAt <= until);
    if (s.status === "active" && s.periodEnd && s.periodEnd > now && s.periodEnd <= until) {
      if (stops) upcoming.cancelling += 1;
      else { upcoming.renewals += 1; upcoming.renewalCents += s.monthlyCents; }
    }
    if (s.status === "trialing" && s.trialEnd && s.trialEnd > now && s.trialEnd <= until) {
      if (stops) upcoming.cancelling += 1;
      else { upcoming.trials += 1; upcoming.trialCents += s.monthlyCents; }
    }
  }

  const months = [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month)).slice(-keepMonths);
  cases.sort((a, b) => b.dueAt.localeCompare(a.dueAt));
  return { months, cases: cases.slice(0, CASES_MAX), retryingNow, upcoming };
}
