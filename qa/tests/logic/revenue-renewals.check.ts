// RENEWALS — DO THEY KEEP PAYING? (2026-11-29) — pure. lib/revenueRenewals over a fixed set of Stripe bills and
// subscriptions: a renewal paid at once, one paid after failing, one Stripe is still retrying, one lost after the last
// try (open, no try left), one marked uncollectible, a first charge still failing, a bill voided before any try, a bill
// in another currency, plans that ended after paying (by the customer, for not paying), and what comes up in 30 days.
//
// Run: npx tsx --tsconfig tsconfig.json qa/tests/logic/revenue-renewals.check.ts
import { computeRenewals, renewalOutcome, type RenewalBill, type RenewalSub } from "../../../src/lib/revenueRenewals";

let bad = 0;
const check = (name: string, ok: boolean, extra = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? " — " + extra : ""}`);
};
const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const now = at("2026-11-29T20:00:00Z");
const DAY = 86_400;
let n = 0;
const bill = (sub: string, created: number, b: Partial<RenewalBill> = {}): RenewalBill => ({
  id: `in_${++n}`,
  customer: `cus_${sub}`,
  subscription: sub,
  created,
  currency: "usd",
  billingReason: "subscription_cycle",
  status: "paid",
  amountDue: 9500,
  amountPaid: 9500,
  attempts: 1,
  attempted: true,
  nextTry: null,
  paidAt: created + 3600,
  ...b,
});
const trialStart = (sub: string, created: number) => bill(sub, created, { billingReason: "subscription_create", amountDue: 0, amountPaid: 0, attempts: 0, attempted: false, paidAt: created });
const sub = (id: string, s: Partial<RenewalSub> = {}): RenewalSub => ({ id, customer: `cus_${id}`, status: "active", periodEnd: null, trialEnd: null, cancelAtPeriodEnd: false, cancelAt: null, endedAt: null, canceledAt: null, cancelReason: null, monthlyCents: 9500, ...s });

const oct = at("2026-10-20T18:00:00Z");
const nov = at("2026-11-20T18:00:00Z");
const bills: RenewalBill[] = [
  // S1: trial, first charge paid, renewal paid at once.
  trialStart("S1", oct - 7 * DAY), bill("S1", oct), bill("S1", nov),
  // S2: first charge paid, renewal failed twice then paid.
  bill("S2", oct), bill("S2", nov, { attempts: 3, paidAt: nov + 4 * DAY }),
  // S3: first charge paid, renewal still being retried.
  bill("S3", oct), bill("S3", nov, { status: "open", amountPaid: 0, attempts: 2, nextTry: now + 2 * DAY, paidAt: null }),
  // S4: first charge paid, renewal lost — open with no try left.
  bill("S4", oct), bill("S4", nov - 10 * DAY, { status: "open", amountPaid: 0, attempts: 8, nextTry: null, paidAt: null }),
  // S5: first charge after the trial still failing.
  trialStart("S5", nov - 7 * DAY), bill("S5", nov, { status: "open", amountPaid: 0, attempts: 2, nextTry: now + DAY, paidAt: null }),
  // S6: voided before any try (canceled first) — never owed.
  bill("S6", nov, { status: "void", amountPaid: 0, attempts: 0, attempted: false, paidAt: null }),
  // S7: first charge paid, renewal marked uncollectible.
  bill("S7", oct, { amountDue: 15400, amountPaid: 15400 }), bill("S7", nov, { status: "uncollectible", amountDue: 15400, amountPaid: 0, attempts: 4, paidAt: null }),
  // Another currency: left out.
  bill("S8", nov, { currency: "eur" }),
  // A first charge made on 2026-11-01 05:00 UTC is Oct 31 in Pacific time: October.
  bill("S10", at("2026-11-01T05:00:00Z")),
];
const subs: RenewalSub[] = [
  sub("S1", { periodEnd: now + 10 * DAY }),
  sub("S2", { periodEnd: now + 20 * DAY, cancelAtPeriodEnd: true }),
  sub("S3", { status: "past_due", periodEnd: now + 25 * DAY }),
  sub("S4", { status: "unpaid" }),
  sub("S5", { status: "past_due" }),
  sub("S6", { status: "canceled", endedAt: nov, cancelReason: "cancellation_requested" }),
  sub("S7", { status: "canceled", endedAt: nov + 5 * DAY, cancelReason: "payment_failed", monthlyCents: 15400 }),
  sub("S9", { status: "trialing", trialEnd: now + 5 * DAY, monthlyCents: 11899 }),
  sub("S10", { status: "canceled", endedAt: nov + 2 * DAY, cancelReason: "cancellation_requested" }),
];
const r = computeRenewals({ bills, subs, currency: "usd", now, nameOf: (c) => c.replace("cus_", "Co ") });
const month = (m: string) => r.months.find((x) => x.month === m)!;

check("outcomes: paid at once / after failing / retrying / lost / never owed", renewalOutcome({ status: "paid", attempts: 1, attempted: true, nextTry: null }) === "paid" && renewalOutcome({ status: "paid", attempts: 2, attempted: true, nextTry: null }) === "recovered" && renewalOutcome({ status: "open", attempts: 1, attempted: true, nextTry: now }) === "retrying" && renewalOutcome({ status: "open", attempts: 0, attempted: false, nextTry: null }) === "retrying" && renewalOutcome({ status: "open", attempts: 8, attempted: true, nextTry: null }) === "lost" && renewalOutcome({ status: "uncollectible", attempts: 4, attempted: true, nextTry: null }) === "lost" && renewalOutcome({ status: "void", attempts: 0, attempted: false, nextTry: null }) === null && renewalOutcome({ status: "void", attempts: 2, attempted: true, nextTry: null }) === "lost");
check("two months, oldest first", r.months.map((m) => m.month).join(",") === "2026-10,2026-11", r.months.map((m) => m.month).join(","));
const o = month("2026-10");
check("October: six first charges, all paid at once (S1 S2 S3 S4 S7, and S10 — dated Oct 31 in Pacific time)", o.first.due === 6 && o.first.paid === 6 && o.renewal.due === 0, JSON.stringify(o.first));
const nv = month("2026-11");
check("November renewals: 5 due — 1 paid at once, 1 after failing, 1 retrying, 2 lost", nv.renewal.due === 5 && nv.renewal.paid === 1 && nv.renewal.recovered === 1 && nv.renewal.retrying === 1 && nv.renewal.lost === 2, JSON.stringify(nv.renewal));
check("November renewals' money: lost = $95 + $154", nv.renewal.lostCents === 9500 + 15400 && nv.renewal.dueCents === 9500 * 4 + 15400, JSON.stringify(nv.renewal));
check("November first charges: S5 still retrying; S6 (voided untried) and the euro bill left out", nv.first.due === 1 && nv.first.retrying === 1, JSON.stringify(nv.first));
check("retrying now: 1 renewal ($95) and 1 first charge", r.retryingNow.renewal === 1 && r.retryingNow.renewalCents === 9500 && r.retryingNow.first === 1, JSON.stringify(r.retryingNow));
check("cases: renewals only, newest first — S2 recovered, S3 retrying, S7 lost, S4 lost", r.cases.length === 4 && r.cases.every((c) => c.kind === "renewal") && r.cases[r.cases.length - 1].customer === "cus_S4", r.cases.map((c) => `${c.customer}:${c.outcome}`).join(" "));
const s2 = r.cases.find((c) => c.customer === "cus_S2")!;
const s3 = r.cases.find((c) => c.customer === "cus_S3")!;
const s4 = r.cases.find((c) => c.customer === "cus_S4")!;
check("S2's case says when it was paid and after how many tries", s2.outcome === "recovered" && s2.attempts === 3 && s2.at === new Date((nov + 4 * DAY) * 1000).toISOString());
check("S3's case carries Stripe's next try", s3.outcome === "retrying" && s3.at === new Date((now + 2 * DAY) * 1000).toISOString());
check("S4's case: lost, its plan now unpaid, named", s4.outcome === "lost" && s4.subStatus === "unpaid" && s4.name === "Co S4");
check("ended after paying in November: S10 by the customer, S7 for not paying; S6 (never paid) not counted", nv.closed.byCustomer === 1 && nv.closed.notPaying === 1 && nv.closed.other === 0, JSON.stringify(nv.closed));
check("coming up in 30 days: S1 renews ($95), S3 is past due (not counted), S2 is set to cancel, S9's trial ends", r.upcoming.renewals === 1 && r.upcoming.renewalCents === 9500 && r.upcoming.cancelling === 1 && r.upcoming.trials === 1 && r.upcoming.trialCents === 11899, JSON.stringify(r.upcoming));
check("an empty read is empty, not an error", (() => { const e = computeRenewals({ bills: [], subs: [], currency: "usd", now, nameOf: () => "" }); return e.months.length === 0 && e.cases.length === 0 && e.upcoming.renewals === 0; })());
check("months are capped to the newest ones asked for", computeRenewals({ bills, subs, currency: "usd", now, nameOf: () => "", months: 1 }).months.map((m) => m.month).join(",") === "2026-11");

console.log(bad ? `\n${bad} FAILED` : "\nALL PASS");
process.exit(bad ? 1 : 0);
