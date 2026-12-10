// THE PAYMENTS BOOK (owner, 2026-12-03: "check the investors link … if cost per customer is calculating right").
// The investors page used to ask Stripe itself for every paid plan bill each time it was opened, and gave Stripe
// eight seconds. By December that list took about twenty: the page said "Stripe not read — Stripe took too long to
// answer" on every view, so nothing that needs a payment was known — who paid and has left since, who came back
// later, what was refunded, what was collected.
//
// Admin → Revenue already reads those same bills every hour and keeps its figures (lib/revenueSaved). So the bills are
// kept beside them, cut down to what the investors page needs — one row per paid plan bill: whose, when, how much,
// how much of it went back — and the investors page reads the rows, never Stripe, while they are fresh.
//
// Pure: Stripe's lists in, rows out; rows in, the investors page's payments out. One rule for the saved rows and for
// the direct read (lib/investorPayments), so the two can never count a bill differently.
import type Stripe from "stripe";
import { invoicePaymentKeys, invoiceSubscriptionId, refId } from "@/lib/stripeCompat";

/** The SyncState row the book is kept in. */
export const PAYMENTS_BOOK_KEY = "stripePaymentsBook";

/** One paid plan bill: whose (Stripe's customer id), when it was made and paid (seconds), what was taken and what of
 *  it went back since — refunded, or lost to a chargeback; never more than was taken. */
export interface BookRow {
  customer: string;
  created: number;
  paidAt: number | null;
  cents: number;
  refundedCents: number;
}
/** The rows as saved: when Stripe was read (ms), and whether that was the live account or the test one. */
export interface PaymentsBook {
  at: number;
  live: boolean;
  rows: BookRow[];
}
/** One payment as the investors page counts it: the day it was paid (the page's zone). */
export interface PaymentIn {
  date: string;
  cents: number;
  /** Refunded, or lost to a chargeback — at most `cents`. */
  refundedCents: number;
  customer: string;
}

type MoneyBack = { id: string; amount: number; status?: string | null; charge?: unknown; payment_intent?: unknown };

/** Every paid plan bill in dollars with money taken, each with what went back on the payment it names. A refund done
 *  or on the way and a chargeback lost count; a refund that failed and a chargeback won do not. A bill that is not a
 *  plan's (a lead, a minute pack, a roof report) is left out, as its refund is. */
export function paymentsBookRows(invoices: readonly Stripe.Invoice[], refunds: readonly MoneyBack[], disputes: readonly MoneyBack[]): BookRow[] {
  const back = moneyBack(refunds, disputes);
  const rows: BookRow[] = [];
  for (const inv of invoices) {
    if (inv.status !== "paid") continue;
    const customer = typeof inv.customer === "string" ? inv.customer : inv.customer?.id;
    if (!customer || !invoiceSubscriptionId(inv)) continue;
    if ((inv.currency ?? "usd").toLowerCase() !== "usd" || !(inv.amount_paid > 0)) continue;
    rows.push({ customer, created: inv.created, paidAt: inv.status_transitions?.paid_at ?? null, cents: inv.amount_paid, refundedCents: wentBackOn(inv, back) });
  }
  return rows;
}

/** What went back, under each payment it names (its charge, its PaymentIntent) — once per refund or dispute. A refund
 *  done or on the way and a chargeback lost count; a refund that failed and a chargeback won do not. */
function moneyBack(refunds: readonly MoneyBack[], disputes: readonly MoneyBack[]): Map<string, Map<string, number>> {
  const back = new Map<string, Map<string, number>>();
  const wentBack = (id: string, cents: number, ...on: unknown[]) => {
    for (const k of on.map((v) => refId(v))) if (k) back.set(k, (back.get(k) ?? new Map<string, number>()).set(id, cents));
  };
  for (const r of refunds) if (r.status === "succeeded" || r.status === "pending") wentBack(r.id, r.amount, r.charge, r.payment_intent);
  for (const d of disputes) if (d.status === "lost") wentBack(d.id, d.amount, d.charge, d.payment_intent);
  return back;
}

/** What of one paid bill went back — never more than was taken. */
function wentBackOn(inv: Stripe.Invoice, back: ReadonlyMap<string, Map<string, number>>): number {
  const mine = new Map<string, number>();
  for (const k of invoicePaymentKeys(inv)) for (const [id, cents] of back.get(k) ?? []) mine.set(id, cents);
  return Math.min(inv.amount_paid, [...mine.values()].reduce((a, c) => a + c, 0));
}

/** The same count bill by bill — a paid bill's id → the cents of it that went back — for a reader that follows the
 *  bills themselves (lib/revenueStay: a month whose payment was returned in full was not a month paid for). Only the
 *  bills something went back on are in it; one rule with the rows above. */
export function refundedByBill(invoices: readonly Stripe.Invoice[], refunds: readonly MoneyBack[], disputes: readonly MoneyBack[]): Map<string, number> {
  const back = moneyBack(refunds, disputes);
  const out = new Map<string, number>();
  for (const inv of invoices) {
    if (inv.status !== "paid" || !inv.id || !(inv.amount_paid > 0)) continue;
    const cents = wentBackOn(inv, back);
    if (cents > 0) out.set(inv.id, cents);
  }
  return out;
}

/** The rows the investors page counts: bills made since its start day, from the accounts it counts, each on the day it
 *  was paid. */
export function paymentsSince(rows: readonly BookRow[], sinceMs: number, customers: ReadonlySet<string>, dayOf: (ms: number) => string): PaymentIn[] {
  const from = Math.floor(sinceMs / 1000);
  return rows
    .filter((r) => r.created >= from && customers.has(r.customer))
    .map((r) => ({ date: dayOf((r.paidAt ?? r.created) * 1000), cents: r.cents, refundedCents: r.refundedCents, customer: r.customer }));
}

/** The rows a read came back with: when Stripe was read for them, and whether they are the saved ones. */
export type RowsRead = { ok: true; rows: BookRow[]; at: number; saved: boolean } | { ok: false; error: string };

/** WHERE THE ROWS COME FROM, in order: the saved bills while they are fresh — Stripe is then not asked at all; else
 *  Stripe itself, given `waitMs`; and when Stripe is slow or fails, older saved bills rather than nothing (their own
 *  date goes with them). Only with nothing saved and no answer is the read "not read". The readers are handed in, so
 *  the order is checked without a database or Stripe. */
export async function readPaymentRows(from: { book: () => Promise<PaymentsBook | null>; stripe: () => Promise<BookRow[]>; freshMs: number; waitMs: number; now?: () => number }): Promise<RowsRead> {
  const now = from.now ?? Date.now;
  const book = await from.book().catch(() => null);
  const saved = (b: PaymentsBook): RowsRead => ({ ok: true, rows: b.rows, at: b.at, saved: true });
  if (book && now() - book.at < from.freshMs) return saved(book);
  let direct: RowsRead;
  try {
    direct = await Promise.race([
      from.stripe().then((rows): RowsRead => ({ ok: true, rows, at: now(), saved: false })),
      new Promise<RowsRead>((resolve) => setTimeout(() => resolve({ ok: false, error: "Stripe took too long to answer." }), from.waitMs)),
    ]);
  } catch (err) {
    direct = { ok: false, error: err instanceof Error ? `Stripe: ${err.message.slice(0, 140)}` : "Stripe did not answer." };
  }
  return !direct.ok && book ? saved(book) : direct;
}

/** The saved row read back: null for anything that is not a book. */
export function parsePaymentsBook(cursor: string | null | undefined): PaymentsBook | null {
  if (!cursor) return null;
  try {
    const b = JSON.parse(cursor) as Partial<PaymentsBook> | null;
    if (!b || typeof b.at !== "number" || !Array.isArray(b.rows)) return null;
    const rows = b.rows.filter((r): r is BookRow => !!r && typeof r.customer === "string" && typeof r.created === "number" && typeof r.cents === "number" && typeof r.refundedCents === "number");
    return { at: b.at, live: b.live !== false, rows };
  } catch {
    return null;
  }
}
