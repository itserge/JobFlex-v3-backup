import "server-only";
// WHAT CUSTOMERS HAVE PAID (owner, 2026-10-17; back 2026-10-24: "show the current paying stats against what was
// spent") — the money Stripe took for JobFlex subscriptions since the investors' start day: paid subscription
// invoices on the platform's own account, for the customers the caller names, by the day each was paid: the accounts
// the page counts (hidden and test accounts out), whose payments are shown beside the list-price revenue as what
// actually came in — and, since 2026-12-08, the customers Stripe bills from outside that list, read only for the day
// each began to pay (lib/investors sums "what came in" over the counted ones alone). Read at most every ten minutes
// per instance; a failure or a slow answer is "not read", said so on the page — never a guess.
//
// WHAT WENT BACK (owner, 2026-11-02: "they got paid, and after a week they got refunded — do you track those from
// Stripe?"): Stripe keeps a refunded invoice "paid" with its amount_paid untouched, so the refunds (done or on the
// way) and the chargebacks lost since the start day are read beside the invoices, matched on the payment they went
// back on, and each invoice carries what of it went back. A lead or a minute pack refunded names no invoice and
// is left out, as its charge is.
//
// READ FROM THE SAVED BILLS FIRST (owner, 2026-12-03: "check the investors link … if cost per customer is calculating
// right"): the page gave Stripe eight seconds for this list, and by December the list took about twenty — every view
// said "Stripe not read — Stripe took too long to answer", so who paid and left, who came back and what was refunded
// were all unknown to it. Admin → Revenue reads the same bills every hour and now keeps them (lib/stripePaymentsBook,
// lib/revenueSaved); while those rows are fresh this page reads them and asks Stripe nothing. Stripe itself is asked
// only when no fresh rows are saved — and when that fails too, older rows are still better than none, and the page
// says when they are from.
import type Stripe from "stripe";
import { db } from "@/lib/db";
import { getStripeClient, isStripeEnabled } from "@/lib/sdk/stripe";
import { PAYMENTS_BOOK_KEY, parsePaymentsBook, paymentsBookRows, paymentsSince, readPaymentRows, type PaymentIn, type PaymentsBook } from "@/lib/stripePaymentsBook";

export type { PaymentIn };

/** `at`: when Stripe was read for these payments (ms). `saved`: read from the bills Admin → Revenue keeps, not from
 *  Stripe just now. */
export type PaymentRead = { ok: true; payments: PaymentIn[]; at?: number; saved?: boolean } | { ok: false; error: string };

const FRESH_MS = 10 * 60_000;
/** A failed read is retried after a minute, not on every page view. */
const RETRY_MS = 60_000;
const WAIT_MS = 8_000;
const MAX_PAGES = 30;
/** Saved bills younger than this are read as they are (the hourly timer keeps them under an hour old). */
export const BOOK_FRESH_MS = 3 * 60 * 60_000;
let kept: { key: string; at: number; value: PaymentRead } | null = null;

/** Every page of one of Stripe's lists, up to MAX_PAGES. */
async function everyPage<T extends { id: string }>(page: (after: string | undefined) => Promise<Stripe.ApiList<T>>): Promise<T[]> {
  const out: T[] = [];
  let after: string | undefined;
  for (let n = 0; n < MAX_PAGES; n++) {
    const res = await page(after);
    out.push(...res.data);
    if (!res.has_more || res.data.length === 0) break;
    after = res.data.at(-1)?.id;
  }
  return out;
}

/** The bills Admin → Revenue saved on its last read, for the Stripe account in use now; null = none (or not readable). */
async function savedBook(live: boolean): Promise<PaymentsBook | null> {
  try {
    const row = await db.syncState.findUnique({ where: { key: PAYMENTS_BOOK_KEY }, select: { cursor: true } });
    const book = parsePaymentsBook(row?.cursor);
    return book && book.live === live ? book : null;
  } catch {
    return null;
  }
}

export async function readSubscriptionPayments(sinceMs: number, customers: ReadonlySet<string>, dayOf: (ms: number) => string): Promise<PaymentRead> {
  if (!isStripeEnabled()) return { ok: false, error: "Stripe is not connected on this deployment." };
  if (customers.size === 0) return { ok: true, payments: [] };
  const key = `${sinceMs}|${[...customers].sort().join(",")}`;
  if (kept && kept.key === key && Date.now() - kept.at < (kept.value.ok ? FRESH_MS : RETRY_MS)) return kept.value;
  let value: PaymentRead;
  try {
    const { stripe, mode } = await getStripeClient();
    const rows = await readPaymentRows({
      // The saved bills first: fresh ones answer at once, and Stripe is not asked.
      book: () => savedBook(mode === "live"),
      stripe: async () => {
        const created = { gte: Math.floor(sinceMs / 1000) };
        const from = (after: string | undefined) => (after ? { starting_after: after } : {});
        const [invoices, refunds, disputes] = await Promise.all([
          everyPage((after) => stripe.invoices.list({ status: "paid", created, limit: 100, expand: ["data.payments"], ...from(after) })),
          everyPage((after) => stripe.refunds.list({ created, limit: 100, ...from(after) })),
          everyPage((after) => stripe.disputes.list({ created, limit: 100, ...from(after) })),
        ]);
        return paymentsBookRows(invoices, refunds, disputes);
      },
      freshMs: BOOK_FRESH_MS,
      waitMs: WAIT_MS,
    });
    value = rows.ok ? { ok: true, payments: paymentsSince(rows.rows, sinceMs, customers, dayOf), at: rows.at, saved: rows.saved } : rows;
  } catch (err) {
    value = { ok: false, error: err instanceof Error ? `Stripe: ${err.message.slice(0, 140)}` : "Stripe did not answer." };
  }
  kept = { key, at: Date.now(), value };
  return value;
}
