// AFTER A PAID MONTH — WHO STAYS, WHO CANCELS, WHOSE CARD FAILS (owner, 2026-12-09: "show how many per month are
// canceling their subscriptions after they pay for the first month and on the second month they decide to cancel, and
// separately show how many paid the first month and on the next month their payment failed to charge — this does not
// mean they don't need it, it's about their card problem").
//
// WHY IT IS APART FROM lib/revenueRenewals. That one counts the BILLS Stripe made: of the renewals it tried to charge,
// how many went through. A customer who cancels before the renewal day never gets a bill, so the bills alone read
// "nearly every renewal is paid" while customers leave. This one follows the CUSTOMERS: each month a customer paid for
// is followed, a month on, by a renewal day — and on that day exactly one thing happened:
//   paid          the next month was paid (at once or after Stripe's retries) and the money kept;
//   canceled      the customer closed the plan before that day — no charge was ever tried;
//   refunded      the next month was charged and the customer got all of it back — their decision too, told apart;
//   cardLost      a charge was tried and failed, and Stripe stopped trying: a card problem, not a decision;
//   cardRetrying  a charge failed and Stripe is still trying — not settled yet;
//   open          the day has come, the plan is on and no bill is paid yet (the bill is on its way, or the month was
//                 free) — not settled yet.
// A renewal day still ahead is no outcome yet: it is counted as "ahead", with how many of those have closed the plan
// or booked its end already. The share that stayed is of the SETTLED ones only — paid, canceled, refunded, card lost.
//
// THE SECOND MONTH is the renewal after the first month a customer ever paid for; every renewal after it is "later".
//
// Pure: one pass over the bills and subscriptions the Revenue read already holds — no Stripe call. Rules:
//   · a month paid for = a plan bill paid with money that was not all refunded; two such bills under 25 days apart
//     are one month (a plan changed inside it), not a renewal;
//   · a customer whose every payment went back was never a paying customer: counted on its own (firstRefunded), by
//     the month of the charge, and in none of the outcomes;
//   · the next paid month more than two months later means the customer had left and came back: the earlier renewal
//     day counts as lost, the later months go on from there;
//   · a plan billed by the year has no renewal day a month on: counted (yearly), in no outcome;
//   · every date is the page's (Pacific), and an outcome is counted in the month of its renewal day.
import { revenueDate } from "@/lib/revenue-contract";
import { renewalOutcome, type RenewalBill, type RenewalSub } from "@/lib/revenueRenewals";

export type StayStep = "second" | "later";
export type StayOutcome = "paid" | "canceled" | "refunded" | "cardLost" | "cardRetrying" | "open";

export interface StayTally {
  /** Renewal days that have come: the sum of the six outcomes. */
  reached: number;
  paid: number;
  /** Closed by the customer before the renewal day (no charge tried)… */
  canceled: number;
  /** …of them, closed within a week of their last charge. */
  canceledSoon: number;
  /** Charged for the next month, then refunded in full. */
  refunded: number;
  /** A charge failed and Stripe stopped trying. */
  cardLost: number;
  /** A charge failed and Stripe is still trying. */
  cardRetrying: number;
  /** The day has come, the plan is on, nothing paid yet. */
  open: number;
  /** A month's worth of what the ones who canceled (or were refunded) paid; and the same for the cards. */
  canceledCents: number;
  cardLostCents: number;
  cardRetryingCents: number;
  /** Renewal days of this month still ahead; of them, the plans already closed or set to close. */
  ahead: number;
  aheadCanceled: number;
}

export interface StayMonth {
  /** YYYY-MM (Pacific): the month of the renewal day. */
  month: string;
  second: StayTally;
  later: StayTally;
  /** Paid their first charge this month and got all of it back: never a paying customer. */
  firstRefunded: number;
}

export interface StayReport {
  months: StayMonth[];
  /** The next 30 days: renewal days coming, and how many of those plans are already closed or set to close. */
  coming: { days: number; second: number; secondCanceled: number; later: number; laterCanceled: number };
  /** Customers on a plan paid by the year: no renewal day a month on, in no outcome. */
  yearly: number;
}

const DAY = 86_400;
/** A paid bill sooner than this after the month's first one is a plan change inside the month. */
const SAME_MONTH = 25 * DAY;
/** The next paid month later than this: the customer had left, and came back. */
const CAME_BACK = 62 * DAY;
/** "Within a week of the charge." */
const SOON = 7 * DAY;
/** A plan made up to this long after a renewal day still counts as the same stay (a switch on the day itself). */
const RETURN_SLACK = 3 * DAY;
/** A plan that is still on (Stripe's words). */
const ALIVE = new Set(["active", "trialing", "past_due", "paused", "incomplete"]);

export const emptyStay = (): StayTally => ({ reached: 0, paid: 0, canceled: 0, canceledSoon: 0, refunded: 0, cardLost: 0, cardRetrying: 0, open: 0, canceledCents: 0, cardLostCents: 0, cardRetryingCents: 0, ahead: 0, aheadCanceled: 0 });

/** The same day a calendar month on (Jan 31 → Feb 28), in seconds. */
export function monthLater(sec: number): number {
  const d = new Date(sec * 1000);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const lastDay = new Date(Date.UTC(y, m + 2, 0)).getUTCDate();
  return Math.floor(Date.UTC(y, m + 1, Math.min(d.getUTCDate(), lastDay), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()) / 1000);
}

export function computeStay(input: { bills: RenewalBill[]; subs: RenewalSub[]; currency: string; now: number; /** How many months to keep, newest last. */ months?: number }): StayReport {
  const { bills, subs, currency, now } = input;
  const keepMonths = input.months ?? 4;
  const monthOf = (sec: number) => revenueDate(sec).slice(0, 7);
  const nowMonth = monthOf(now);
  const byMonth = new Map<string, StayMonth>();
  const slot = (month: string) => {
    let m = byMonth.get(month);
    if (!m) byMonth.set(month, (m = { month, second: emptyStay(), later: emptyStay(), firstRefunded: 0 }));
    return m;
  };
  const coming = { days: 30, second: 0, secondCanceled: 0, later: 0, laterCanceled: 0 };
  let yearly = 0;

  const subById = new Map(subs.map((s) => [s.id, s]));
  const subsOf = new Map<string, RenewalSub[]>();
  for (const s of subs) subsOf.set(s.customer, [...(subsOf.get(s.customer) ?? []), s]);
  const billsOf = new Map<string, RenewalBill[]>();
  for (const b of bills) {
    if (!b.customer || !b.subscription || b.currency !== currency) continue;
    billsOf.set(b.customer, [...(billsOf.get(b.customer) ?? []), b]);
  }
  const took = (b: RenewalBill) => b.status === "paid" && b.amountPaid > 0;
  const kept = (b: RenewalBill) => took(b) && (b.refundedCents ?? 0) < b.amountPaid;

  /** A renewal day that has come, with its outcome. */
  const reached = (step: StayStep, at: number, what: StayOutcome, cents: number, soon = false) => {
    const t = slot(monthOf(at))[step];
    t.reached += 1;
    t[what] += 1;
    if (what === "canceled" || what === "refunded") t.canceledCents += cents;
    if (what === "canceled" && soon) t.canceledSoon += 1;
    if (what === "cardLost") t.cardLostCents += cents;
    if (what === "cardRetrying") t.cardRetryingCents += cents;
  };
  /** A renewal day still to come: in this month's row when it is this month's, and in the next 30 days' count. */
  const ahead = (step: StayStep, at: number, closing: boolean) => {
    if (monthOf(at) === nowMonth) {
      const t = slot(nowMonth)[step];
      t.ahead += 1;
      if (closing) t.aheadCanceled += 1;
    }
    if (at <= now + coming.days * DAY) {
      coming[step] += 1;
      if (closing) coming[step === "second" ? "secondCanceled" : "laterCanceled"] += 1;
    }
  };

  for (const [customer, list] of billsOf) {
    list.sort((a, b) => a.created - b.created || a.id.localeCompare(b.id));
    const paidMonths: RenewalBill[][] = [];
    for (const b of list.filter(kept)) {
      const cur = paidMonths[paidMonths.length - 1];
      if (cur && b.created - cur[0].created < SAME_MONTH) cur.push(b);
      else paidMonths.push([b]);
    }
    if (!paidMonths.length) {
      // Charged, and every cent went back: never a paying customer.
      const first = list.find(took);
      if (first) slot(monthOf(first.created)).firstRefunded += 1;
      continue;
    }
    const mine = subsOf.get(customer) ?? [];
    for (let i = 0; i < paidMonths.length; i++) {
      const month = paidMonths[i];
      const start = month[0].created;
      const lastBill = month[month.length - 1];
      const step: StayStep = i === 0 ? "second" : "later";
      const cents = Math.max(...month.map((b) => b.amountPaid));
      const next = paidMonths[i + 1];
      if (subById.get(lastBill.subscription)?.yearly) {
        if (!next) yearly += 1;
        continue;
      }
      if (next && next[0].created - start <= CAME_BACK) {
        reached(step, next[0].created, "paid", cents);
        continue;
      }
      // No paid month followed in time. Was a charge tried? The newest bill after the month says what became of it —
      // a bill made much later is a return's (a new trial's first charge), not this renewal's.
      const until = next ? next[0].created : Infinity;
      let tried: { what: "refunded" | "cardLost" | "cardRetrying"; at: number } | null = null;
      for (const b of list) {
        if (b.created - start < SAME_MONTH || b.created - start > CAME_BACK || b.created >= until || kept(b)) continue;
        if (took(b)) tried = { what: "refunded", at: b.created };
        else if (b.amountDue > 0 && b.status !== "draft") {
          const outcome = renewalOutcome(b);
          if (outcome === "retrying") tried = { what: "cardRetrying", at: b.created };
          if (outcome === "lost") tried = { what: "cardLost", at: b.created };
        }
      }
      if (tried) {
        // A customer who came back later is not being retried any more: that charge was lost.
        reached(step, tried.at, next && tried.what === "cardRetrying" ? "cardLost" : tried.what, cents);
        continue;
      }
      const due = monthLater(start);
      // The plan that month was paid on, still on — or another plan of the customer's that was already there on the
      // renewal day (a plan switched inside the month). A plan started after it is a return: they had left.
      const alive = next ? [] : mine.filter((s) => ALIVE.has(s.status) && (s.id === lastBill.subscription || (s.created ?? 0) <= due + RETURN_SLACK));
      if (alive.length) {
        if (due > now) ahead(step, due, alive.every((s) => s.cancelAtPeriodEnd || s.cancelAt !== null));
        else reached(step, due, "open", cents);
        continue;
      }
      // The plan is closed (or the customer came back much later): they left before the renewal day.
      const closed = subById.get(lastBill.subscription) ?? [...mine].sort((a, b) => (b.endedAt ?? b.canceledAt ?? 0) - (a.endedAt ?? a.canceledAt ?? 0))[0];
      if (due > now) {
        ahead(step, due, true);
        continue;
      }
      const card = closed?.status === "unpaid" || closed?.cancelReason === "payment_failed";
      const closedAt = closed?.canceledAt ?? closed?.endedAt ?? null;
      const paidAt = lastBill.paidAt ?? lastBill.created;
      reached(step, due, card ? "cardLost" : "canceled", cents, closedAt !== null && closedAt - paidAt <= SOON);
    }
  }

  // The months up to this one (a renewal day in a later month is in "coming" only), the newest ones.
  const months = [...byMonth.values()].filter((m) => m.month <= nowMonth).sort((a, b) => a.month.localeCompare(b.month)).slice(-keepMonths);
  return { months, coming, yearly };
}

/** The months' tallies of one step, added up. */
export function sumStay(months: readonly StayMonth[], step: StayStep): StayTally {
  const sum = emptyStay();
  for (const m of months) for (const k of Object.keys(sum) as Array<keyof StayTally>) sum[k] += m[step][k];
  return sum;
}

/** Of the settled renewal days — paid, canceled, refunded, card lost — the share that stayed, that chose to leave
 *  (canceled or refunded) and that lost it to a card, in whole percents that add up to 100. null = none settled. */
export function stayShares(t: StayTally): { settled: number; left: number; stayedPct: number; leftPct: number; cardPct: number } | null {
  const left = t.canceled + t.refunded;
  const settled = t.paid + left + t.cardLost;
  if (!settled) return null;
  // Whole percents that add up to 100: each rounded down, the points left over to the largest remainders.
  const raw = [t.paid, left, t.cardLost].map((n) => (n / settled) * 100);
  const pct = raw.map(Math.floor);
  let rest = 100 - pct.reduce((a, b) => a + b, 0);
  for (const i of raw.map((v, k) => k).sort((a, b) => raw[b] - Math.floor(raw[b]) - (raw[a] - Math.floor(raw[a])) || a - b)) {
    if (rest <= 0) break;
    pct[i] += 1;
    rest -= 1;
  }
  return { settled, left, stayedPct: pct[0], leftPct: pct[1], cardPct: pct[2] };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The second month in plain words, over the months given; null when none is settled yet. */
export function stayStory(months: readonly StayMonth[], span: string): string | null {
  const t = sumStay(months, "second");
  const sh = stayShares(t);
  if (!sh) return null;
  const parts = [`Of the ${plural(sh.settled, "customer")} whose second month came due${span ? ` (${span})` : ""}, ${t.paid} paid it (${sh.stayedPct}%).`];
  if (sh.left) {
    const soon = t.canceledSoon ? ` — ${t.canceledSoon === t.canceled ? (t.canceled === 1 ? "within" : "all within") : `${t.canceledSoon} of them within`} a week of being charged${t.refunded ? " —" : ""}` : "";
    const canceled = t.canceled ? `${t.canceled} canceled before the renewal day${soon}` : "";
    const back = t.refunded ? `${t.refunded} ${t.refunded === 1 ? "was" : "were"} charged and got the money back` : "";
    parts.push(`${sh.left} chose to leave (${sh.leftPct}%): ${[canceled, back].filter(Boolean).join(" and ")}.`);
  } else parts.push("Nobody canceled.");
  parts.push(t.cardLost ? `${t.cardLost} lost it to a card that failed (${sh.cardPct}%) — a card problem, not a choice.` : "No card failed for good.");
  if (t.cardRetrying) parts.push(`${plural(t.cardRetrying, "more card")} ${t.cardRetrying === 1 ? "is" : "are"} still being retried by Stripe.`);
  return parts.join(" ");
}
