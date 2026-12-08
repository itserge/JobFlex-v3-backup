// WHAT CAME IN, FOR ADMIN → REVENUE (2026-11-22 — owner: "we're getting paid and it's not adding up"). Pure: the
// Stripe lists go in, the money movements come out — no Stripe call, so a check can feed it plain objects.
//
// A plan payment is first matched the way it always was: each captured charge to its subscription invoice, through
// the invoice's payments (a PaymentIntent or a bare charge). That left real money out: Veteran Group Corp, Daniel
// Jimenez and Gary Wurtz each paid a $95 plan bill (Stripe said "paid", the team's "payment received" text went out)
// and the page showed $0 collected for all three — no charge in the read could be tied to the bill. So now:
//   - a PAID subscription bill with money on it and no charge tied to it is counted from the bill itself
//     (amount_paid on the day it was paid), and its refunds are found by the bill's own payment keys;
//   - a bill whose only payments are Stripe "payment records" (paid outside Stripe — marked paid by hand) is not cash
//     Stripe took: it stays out of Collected and is told apart on its own line, so nothing is hidden either way.

import type Stripe from "stripe";
import { invoiceSubscriptionId } from "@/lib/stripeCompat";

export type Movement = { at: number; amount: number; customer: string };

export type CollectResult = {
  movements: Movement[];
  /** Captured plan payments, before refunds and disputes. */
  gross: number;
  refunded: number;
  /** Refunds per customer (for the customer rows). */
  refundedBy: Map<string, number>;
  /** Paid bills counted from the bill because no charge in the read could be tied to them. */
  fromBills: { count: number; cents: number };
  /** Paid bills recorded as paid outside Stripe (payment records only) — kept out of Collected. */
  outside: { count: number; cents: number; byCustomer: Map<string, number> };
  otherCurrency: boolean;
};

const idOf = (v: string | { id: string } | null | undefined) => (typeof v === "string" ? v : v?.id ?? null);

/** The bill's own payments: the separately listed ones and any the bill carries (expand data.payments). */
function paymentsOf(inv: Stripe.Invoice, listed: Map<string, Stripe.InvoicePayment[]>): Stripe.InvoicePayment[] {
  const seen = new Map<string, Stripe.InvoicePayment>();
  for (const p of [...(listed.get(inv.id) ?? []), ...(inv.payments?.data ?? [])]) seen.set(p.id, p);
  return [...seen.values()];
}

export function collectRevenue(input: {
  currency: string;
  /** Every invoice that belongs to a subscription (other invoices are not plan money). */
  invoices: Stripe.Invoice[];
  payments: Stripe.InvoicePayment[];
  charges: Stripe.Charge[];
  refunds: Stripe.Refund[];
  disputes: Stripe.Dispute[];
}): CollectResult {
  const { currency } = input;
  const invoiceById = new Map(input.invoices.filter((i) => invoiceSubscriptionId(i)).map((i) => [i.id, i]));
  const listed = new Map<string, Stripe.InvoicePayment[]>();
  for (const p of input.payments) {
    const inv = idOf(p.invoice);
    if (inv) listed.set(inv, [...(listed.get(inv) ?? []), p]);
  }

  // Charge → bill, through every paid payment either list knows of.
  const byIntent = new Map<string, string>(), byCharge = new Map<string, string>();
  for (const inv of invoiceById.values()) {
    for (const p of paymentsOf(inv, listed)) {
      if (p.status !== "paid") continue;
      if (p.payment.type === "payment_intent") { const pi = idOf(p.payment.payment_intent); if (pi) byIntent.set(pi, inv.id); }
      if (p.payment.type === "charge") { const ch = idOf(p.payment.charge); if (ch) byCharge.set(ch, inv.id); }
    }
  }

  const movements: Movement[] = [];
  const matchedCharges = new Map<string, string>(); // charge → customer
  const billsWithCharge = new Set<string>();
  let gross = 0, refunded = 0, otherCurrency = false;
  for (const ch of input.charges) {
    const legacy = (ch as Stripe.Charge & { invoice?: string | null }).invoice;
    const invoiceId = byCharge.get(ch.id) || byIntent.get(idOf(ch.payment_intent) || "") || legacy;
    if (!invoiceId || !invoiceById.has(invoiceId) || !ch.paid || !ch.captured) continue;
    if (ch.currency !== currency) { otherCurrency = true; continue; }
    const customer = idOf(invoiceById.get(invoiceId)!.customer)!;
    matchedCharges.set(ch.id, customer); billsWithCharge.add(invoiceId); gross += ch.amount_captured;
    movements.push({ at: ch.created, amount: ch.amount_captured, customer });
  }

  // Paid bills no charge was tied to: counted from the bill, unless they were paid outside Stripe.
  const fromBills = { count: 0, cents: 0 };
  const outside = { count: 0, cents: 0, byCustomer: new Map<string, number>() };
  const billKeys = new Map<string, string>(); // a bill-counted bill's charge / PaymentIntent → customer (its refunds)
  for (const inv of invoiceById.values()) {
    if (inv.status !== "paid" || !(inv.amount_paid > 0) || billsWithCharge.has(inv.id)) continue;
    if (inv.currency !== currency) { otherCurrency = true; continue; }
    const customer = idOf(inv.customer)!;
    const paid = paymentsOf(inv, listed).filter((p) => p.status === "paid");
    if (paid.length && paid.every((p) => p.payment.type === "payment_record")) {
      outside.count++; outside.cents += inv.amount_paid;
      outside.byCustomer.set(customer, (outside.byCustomer.get(customer) ?? 0) + inv.amount_paid);
      continue;
    }
    for (const p of paid) {
      const k = idOf(p.payment.payment_intent) || idOf(p.payment.charge);
      if (k) billKeys.set(k, customer);
    }
    fromBills.count++; fromBills.cents += inv.amount_paid; gross += inv.amount_paid;
    movements.push({ at: inv.status_transitions?.paid_at || inv.created, amount: inv.amount_paid, customer });
  }

  const refundedBy = new Map<string, number>();
  for (const r of input.refunds) {
    const customer = matchedCharges.get(idOf(r.charge) || "") ?? billKeys.get(idOf(r.payment_intent) || "") ?? billKeys.get(idOf(r.charge) || "");
    if (!customer || r.status !== "succeeded" || r.currency !== currency) continue;
    refunded += r.amount; movements.push({ at: r.created, amount: -r.amount, customer });
    refundedBy.set(customer, (refundedBy.get(customer) ?? 0) + r.amount);
  }
  for (const d of input.disputes) {
    const customer = matchedCharges.get(idOf(d.charge) || "") ?? billKeys.get(idOf(d.payment_intent) || "") ?? billKeys.get(idOf(d.charge) || "");
    if (!customer) continue;
    for (const tx of d.balance_transactions) if (tx.currency === currency) movements.push({ at: tx.created, amount: tx.amount, customer });
  }
  return { movements, gross, refunded, refundedBy, fromBills, outside, otherCurrency };
}

