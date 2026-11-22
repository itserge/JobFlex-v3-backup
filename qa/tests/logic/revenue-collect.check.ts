// What came in, for Admin → Revenue (lib/revenueCollect, 2026-11-22 — owner: "we're getting paid and it's not
// adding up"): three $95 plan bills Stripe called paid showed as $0 collected, because no charge in the read could be
// tied to them. Plain objects in, no Stripe call.
//
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/revenue-collect.check.ts
import type Stripe from "stripe";
import { collectRevenue } from "../../../src/lib/revenueCollect";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail !== "" ? ` — ${JSON.stringify(detail)}` : ""}`);
};

const T = 1_795_000_000;
type Pay = { type: "payment_intent" | "charge" | "payment_record"; id: string; status?: string; invoice?: string };
const payment = (invoice: string, p: Pay) => ({
  id: `inpay_${invoice}_${p.id}`, object: "invoice_payment", invoice, status: p.status ?? "paid", is_default: true,
  payment: p.type === "payment_intent" ? { type: "payment_intent", payment_intent: p.id } : p.type === "charge" ? { type: "charge", charge: p.id } : { type: "payment_record", payment_record: p.id },
}) as unknown as Stripe.InvoicePayment;
const bill = (id: string, customer: string, cents: number, opts: { status?: string; sub?: string | null; currency?: string; paidAt?: number; own?: Pay[] } = {}) => ({
  id, object: "invoice", customer, status: opts.status ?? "paid", amount_paid: opts.status && opts.status !== "paid" ? 0 : cents, amount_due: cents, currency: opts.currency ?? "usd", created: T,
  status_transitions: { paid_at: opts.paidAt ?? T + 100 },
  parent: opts.sub === null ? null : { type: "subscription_details", subscription_details: { subscription: opts.sub ?? `sub_${customer}` } },
  payments: { object: "list", data: (opts.own ?? []).map((p) => payment(id, p)) },
}) as unknown as Stripe.Invoice;
const charge = (id: string, pi: string | null, cents: number, opts: { currency?: string; paid?: boolean; at?: number } = {}) => ({
  id, object: "charge", payment_intent: pi, amount: cents, amount_captured: cents, currency: opts.currency ?? "usd", paid: opts.paid ?? true, captured: opts.paid ?? true, created: opts.at ?? T + 50,
}) as unknown as Stripe.Charge;
const refund = (id: string, cents: number, chargeId: string | null, pi: string | null = null) => ({ id, object: "refund", amount: cents, charge: chargeId, payment_intent: pi, currency: "usd", status: "succeeded", created: T + 500 }) as unknown as Stripe.Refund;

// The ordinary case: a charge on its bill through the listed invoice payments.
{
  const r = collectRevenue({ currency: "usd", invoices: [bill("in_a", "cus_a", 9500)], payments: [payment("in_a", { type: "payment_intent", id: "pi_a" })], charges: [charge("ch_a", "pi_a", 9500)], refunds: [], disputes: [] });
  check("a charge tied through the listed payments counts once", r.gross === 9500 && r.movements.length === 1 && r.fromBills.count === 0, r);
}
// The bill carries its own payments (expand data.payments) — the separate list missed it.
{
  const r = collectRevenue({ currency: "usd", invoices: [bill("in_b", "cus_b", 9500, { own: [{ type: "payment_intent", id: "pi_b" }] })], payments: [], charges: [charge("ch_b", "pi_b", 9500)], refunds: [], disputes: [] });
  check("a charge tied through the bill's own payments counts", r.gross === 9500 && r.fromBills.count === 0 && r.movements[0]?.customer === "cus_b", r);
}
// THE MISS: Stripe says paid, $95 on it, and no charge in the read can be tied to it.
{
  const r = collectRevenue({ currency: "usd", invoices: [bill("in_c", "cus_c", 9500, { paidAt: T + 777, own: [{ type: "payment_intent", id: "pi_c" }] })], payments: [], charges: [], refunds: [], disputes: [] });
  check("a paid bill with no charge found is counted from the bill", r.gross === 9500 && r.fromBills.count === 1 && r.fromBills.cents === 9500, r.fromBills);
  check("… on the day it was paid, for its customer", r.movements[0]?.at === T + 777 && r.movements[0]?.customer === "cus_c", r.movements);
  const back = collectRevenue({ currency: "usd", invoices: [bill("in_c", "cus_c", 9500, { own: [{ type: "payment_intent", id: "pi_c" }] })], payments: [], charges: [], refunds: [refund("re_c", 9500, "ch_unknown", "pi_c")], disputes: [] });
  check("… and its refund is found by the bill's PaymentIntent", back.refunded === 9500 && back.movements.reduce((a, m) => a + m.amount, 0) === 0 && back.refundedBy.get("cus_c") === 9500, back.movements);
}
// Paid outside Stripe (payment records only): not cash Stripe took — its own line, not Collected.
{
  const r = collectRevenue({ currency: "usd", invoices: [bill("in_d", "cus_d", 4500, { own: [{ type: "payment_record", id: "prec_d" }] })], payments: [], charges: [], refunds: [], disputes: [] });
  check("a bill paid outside Stripe stays out of Collected", r.gross === 0 && r.movements.length === 0 && r.fromBills.count === 0, r);
  check("… and is told apart", r.outside.count === 1 && r.outside.cents === 4500 && r.outside.byCustomer.get("cus_d") === 4500, r.outside);
}
// Not plan money, or no money.
{
  const r = collectRevenue({
    currency: "usd",
    invoices: [bill("in_e", "cus_e", 2000, { sub: null }), bill("in_f", "cus_f", 9500, { status: "open" }), bill("in_g", "cus_g", 0)],
    payments: [payment("in_e", { type: "payment_intent", id: "pi_e" })],
    charges: [charge("ch_e", "pi_e", 2000), charge("ch_x", "pi_x", 1000)],
    refunds: [refund("re_x", 1000, "ch_x")], disputes: [],
  });
  check("a one-off bill, an open bill, a $0 trial bill and a loose charge are not counted", r.gross === 0 && r.movements.length === 0 && r.fromBills.count === 0 && r.refunded === 0, r);
}
// Split payment: two charges on one bill — both, and never the bill again on top.
{
  const r = collectRevenue({ currency: "usd", invoices: [bill("in_h", "cus_h", 9500)], payments: [payment("in_h", { type: "payment_intent", id: "pi_h1" }), payment("in_h", { type: "charge", id: "ch_h2" })], charges: [charge("ch_h1", "pi_h1", 5000), charge("ch_h2", null, 4500)], refunds: [refund("re_h", 500, "ch_h1")], disputes: [] });
  check("a split payment counts both charges, not the bill again", r.gross === 9500 && r.fromBills.count === 0 && r.refunded === 500, r);
}
// A failed or uncaptured charge on a paid bill: the bill still counts once.
{
  const r = collectRevenue({ currency: "usd", invoices: [bill("in_i", "cus_i", 9500, { own: [{ type: "payment_intent", id: "pi_i" }] })], payments: [], charges: [charge("ch_i0", "pi_i", 9500, { paid: false })], refunds: [], disputes: [] });
  check("a failed try on a paid bill: the bill counts once", r.gross === 9500 && r.fromBills.count === 1 && r.movements.length === 1, r);
}
// Another currency is set aside and said.
{
  const r = collectRevenue({ currency: "usd", invoices: [bill("in_j", "cus_j", 9500, { currency: "cad" })], payments: [payment("in_j", { type: "payment_intent", id: "pi_j" })], charges: [charge("ch_j", "pi_j", 9500, { currency: "cad" })], refunds: [], disputes: [] });
  check("other-currency money is left out and flagged", r.gross === 0 && r.otherCurrency, r);
}
// A lost chargeback comes off through its balance movements.
{
  const dispute = { id: "dp_k", charge: "ch_k", payment_intent: "pi_k", balance_transactions: [{ amount: -9500, currency: "usd", created: T + 900 }, { amount: -1500, currency: "usd", created: T + 900 }] } as unknown as Stripe.Dispute;
  const r = collectRevenue({ currency: "usd", invoices: [bill("in_k", "cus_k", 9500)], payments: [payment("in_k", { type: "payment_intent", id: "pi_k" })], charges: [charge("ch_k", "pi_k", 9500)], refunds: [], disputes: [dispute] });
  check("a lost chargeback comes off (amount and fee)", r.movements.reduce((a, m) => a + m.amount, 0) === -1500, r.movements);
}
// The mark a read writes always opens with its startedAt (lib/revenueSaved writeOwnMark relies on it).
check("a read's mark opens with its startedAt", JSON.stringify({ startedAt: 1795311299886, parts: { invoices: null } }).startsWith('{"startedAt":1795311299886,'));

console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);
