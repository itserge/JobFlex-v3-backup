// AFTER A PAID MONTH — WHO STAYS, WHO CANCELS, WHOSE CARD FAILS (2026-12-09) — pure. lib/revenueStay over a fixed set
// of Stripe bills and subscriptions, customer by customer: a second month paid (at once, after failing, on a plan
// switched inside the month), canceled before it (the day after the charge, weeks later), charged then refunded, lost
// to a card (Stripe's last try, a plan Stripe closed for not paying), a card still being retried, a plan still on
// with nothing billed, a renewal day still ahead (the plan on, the plan already closed), a later month canceled, a
// customer who left and came back, one back on a trial, one who got the first charge back, a yearly plan, another
// currency — and the shares, the words, the calendar month, and the refunds bill by bill.
//
// Run: npx tsx --tsconfig tsconfig.json qa/tests/logic/revenue-stay.check.ts
import { computeStay, monthLater, stayShares, stayStory, sumStay, emptyStay, type StayTally } from "../../../src/lib/revenueStay";
import type { RenewalBill, RenewalSub } from "../../../src/lib/revenueRenewals";
import { paymentsBookRows, refundedByBill } from "../../../src/lib/stripePaymentsBook";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra !== "" ? " — " + (typeof extra === "string" ? extra : JSON.stringify(extra)) : ""}`);
};
const at = (day: string) => Math.floor(Date.parse(`${day}T18:00:00Z`) / 1000);
const now = Math.floor(Date.parse("2026-12-09T20:00:00Z") / 1000);
const DAY = 86_400;
let n = 0;
/** A plan bill of customer `c` on subscription `sub`, paid in full unless said otherwise. */
const bill = (c: string, sub: string, day: string, b: Partial<RenewalBill> = {}): RenewalBill => ({
  id: `in_${++n}`, customer: `cus_${c}`, subscription: sub, created: at(day), currency: "usd", billingReason: "subscription_cycle",
  status: "paid", amountDue: 9500, amountPaid: 9500, attempts: 1, attempted: true, nextTry: null, paidAt: at(day) + 3600, ...b,
});
const sub = (c: string, id: string, s: Partial<RenewalSub> = {}): RenewalSub => ({ id, customer: `cus_${c}`, status: "active", periodEnd: null, trialEnd: null, cancelAtPeriodEnd: false, cancelAt: null, endedAt: null, canceledAt: null, cancelReason: null, monthlyCents: 9500, ...s });
const closed = (day: string, ended = day, reason = "cancellation_requested") => ({ status: "canceled", canceledAt: at(day), endedAt: at(ended), cancelReason: reason });
const open = { status: "open", amountPaid: 0, paidAt: null };

const bills: RenewalBill[] = [
  // A: paid October, paid the second month in November; December's day is still ahead.
  bill("A", "sA", "2026-10-20"), bill("A", "sA", "2026-11-20"),
  // B: paid, canceled the next day.
  bill("B", "sB", "2026-10-20"),
  // C: paid, canceled three and a half weeks later.
  bill("C", "sC", "2026-10-22"),
  // D: paid, the renewal's card failed and Stripe has no try left.
  bill("D", "sD", "2026-10-25"), bill("D", "sD", "2026-11-25", { ...open, attempts: 8 }),
  // E: paid, the renewal's card failed and Stripe tries again in two days.
  bill("E", "sE", "2026-11-01"), bill("E", "sE", "2026-12-01", { ...open, attempts: 2, nextTry: now + 2 * DAY }),
  // F: paid, charged for the second month, got all of it back.
  bill("F", "sF", "2026-11-05"), bill("F", "sF", "2026-12-05", { refundedCents: 9500 }),
  // G: paid, canceled the next day — the month paid for runs to Dec 12, still ahead.
  bill("G", "sG", "2026-11-12"),
  // H: paid, the plan is on — the second month comes Dec 20.
  bill("H", "sH", "2026-11-20"),
  // I: the first charge went back in full: never a paying customer.
  bill("I", "sI", "2026-11-03", { refundedCents: 9500 }),
  // J: a year paid up front.
  bill("J", "sJ", "2026-10-10", { amountDue: 114_000, amountPaid: 114_000 }),
  // K: switched to a bigger plan ten days in (a new subscription), then paid the second month on it.
  bill("K", "sK1", "2026-10-15"), bill("K", "sK2", "2026-10-25", { amountDue: 15_400, amountPaid: 15_400, billingReason: "subscription_create" }), bill("K", "sK2", "2026-11-25", { amountDue: 15_400, amountPaid: 15_400 }),
  // L: paid in July, left, came back in November on a new plan.
  bill("L", "sL1", "2026-07-10"), bill("L", "sL2", "2026-11-10"),
  // M: the second month went through after two failed tries.
  bill("M", "sM", "2026-10-28"), bill("M", "sM", "2026-11-28", { attempts: 3, paidAt: at("2026-12-02") }),
  // N: three months paid, then canceled.
  bill("N", "sN", "2026-09-05"), bill("N", "sN", "2026-10-05"), bill("N", "sN", "2026-11-05"),
  // O: paid, the plan is on, the day has come and nothing is billed yet.
  bill("O", "sO", "2026-11-02"),
  // P: paid, canceled the next day, back on a new trial since Dec 1.
  bill("P", "sP1", "2026-10-08"), bill("P", "sP2", "2026-12-01", { billingReason: "subscription_create", amountDue: 0, amountPaid: 0, attempts: 0, attempted: false }),
  // Q: another currency — in no count.
  bill("Q", "sQ", "2026-10-20", { currency: "eur" }),
  // R: paid, then Stripe closed the plan for not paying (no bill left in the read to say so).
  bill("R", "sR", "2026-10-30"),
];
const subs: RenewalSub[] = [
  sub("A", "sA", { periodEnd: at("2026-12-20") }),
  sub("B", "sB", closed("2026-10-21")),
  sub("C", "sC", closed("2026-11-15", "2026-11-22")),
  sub("D", "sD", { status: "unpaid" }),
  sub("E", "sE", { status: "past_due" }),
  sub("F", "sF", closed("2026-12-06")),
  sub("G", "sG", closed("2026-11-13")),
  sub("H", "sH", { periodEnd: at("2026-12-20") }),
  sub("I", "sI", closed("2026-11-04")),
  sub("J", "sJ", { yearly: true, monthlyCents: 9500 }),
  sub("K", "sK1", { ...closed("2026-10-25"), created: at("2026-10-08") }), sub("K", "sK2", { created: at("2026-10-25"), monthlyCents: 15_400 }),
  sub("L", "sL1", { ...closed("2026-07-20"), created: at("2026-07-03") }), sub("L", "sL2", { created: at("2026-11-03") }),
  sub("M", "sM"),
  sub("N", "sN", closed("2026-11-20", "2026-12-05")),
  sub("O", "sO"),
  sub("P", "sP1", { ...closed("2026-10-09"), created: at("2026-10-01") }), sub("P", "sP2", { status: "trialing", created: at("2026-12-01"), trialEnd: at("2026-12-08") }),
  sub("Q", "sQ"),
  sub("R", "sR", closed("2026-12-02", "2026-12-02", "payment_failed")),
];

const r = computeStay({ bills, subs, currency: "usd", now });
const month = (m: string) => r.months.find((x) => x.month === m)!;
const is = (t: StayTally, want: Partial<StayTally>) => (Object.keys(want) as Array<keyof StayTally>).every((k) => t[k] === want[k]);

console.log("── the months");
check("four months, oldest first: August (the one who left then), October, November, December", r.months.map((m) => m.month).join(",") === "2026-08,2026-10,2026-11,2026-12", r.months.map((m) => m.month));
check("October: one second month paid (N's)", is(month("2026-10").second, { reached: 1, paid: 1 }) && month("2026-10").later.reached === 0, month("2026-10").second);

console.log("── the second month, November");
const nv = month("2026-11").second;
check("eight renewal days came: 3 paid (A, K on its new plan, M after two failed tries)", is(nv, { reached: 8, paid: 3 }), nv);
check("…3 canceled by the customer before it (B, C, P) — 2 of them within a week of the charge", is(nv, { canceled: 3, canceledSoon: 2, refunded: 0 }), nv);
check("…2 lost to a card: D after Stripe's last try, R closed by Stripe for not paying — neither is a cancellation", is(nv, { cardLost: 2, cardRetrying: 0, open: 0 }), nv);
check("…a month's worth of each: $285 canceled, $190 lost to cards", nv.canceledCents === 28_500 && nv.cardLostCents === 19_000, [nv.canceledCents, nv.cardLostCents]);
check("P, back on a trial since Dec 1, left in November — a plan made after the renewal day is a return", nv.canceled === 3 && month("2026-12").second.open === 1);
const nvShares = stayShares(nv);
check("of the 8 settled: 38% stayed, 37% chose to leave, 25% lost to a card — adding up to 100", !!nvShares && nvShares.settled === 8 && nvShares.left === 3 && nvShares.stayedPct === 38 && nvShares.leftPct === 37 && nvShares.cardPct === 25, nvShares);

console.log("── the second month, December (nine days in)");
const dc = month("2026-12").second;
check("three renewal days came: E's card is still being retried, F was charged and refunded, O is not billed yet", is(dc, { reached: 3, paid: 0, canceled: 0, refunded: 1, cardLost: 0, cardRetrying: 1, open: 1 }), dc);
check("…F's refund counts with the ones who chose to leave ($95), E's $95 is with the cards being retried", dc.canceledCents === 9_500 && dc.cardRetryingCents === 9_500 && dc.cardLostCents === 0, dc);
check("…and two are still ahead: G (already canceled) and H", is(dc, { ahead: 2, aheadCanceled: 1 }), dc);
const dcShares = stayShares(dc);
check("only F is settled: a card being retried, a plan not billed yet and a day ahead are not", !!dcShares && dcShares.settled === 1 && dcShares.stayedPct === 0 && dcShares.leftPct === 100, dcShares);

console.log("── the later months");
check("November: N paid its third month", is(month("2026-11").later, { reached: 1, paid: 1 }), month("2026-11").later);
check("December: N canceled before its fourth (15 days after the charge: not within a week)", is(month("2026-12").later, { reached: 1, canceled: 1, canceledSoon: 0 }), month("2026-12").later);
check("…four later renewal days still ahead (A, K, L, M), none canceled", is(month("2026-12").later, { ahead: 4, aheadCanceled: 0 }), month("2026-12").later);

console.log("── left and came back, the first charge refunded, a yearly plan, another currency");
check("L left in August (ten days after the charge: not within a week) and its return is a later month, not a second", is(month("2026-08").second, { reached: 1, canceled: 1, canceledSoon: 0 }) && month("2026-12").later.ahead === 4, month("2026-08").second);
check("I got the first charge back: counted on its own in November, in no outcome", month("2026-11").firstRefunded === 1 && r.months.reduce((a, m) => a + m.firstRefunded, 0) === 1);
check("J paid a year up front: counted as yearly, in no outcome", r.yearly === 1);
const every = (["second", "later"] as const).map((s) => sumStay(r.months, s));
check("every customer is counted once a renewal day: 13 second months and 2 later ones came, 6 are ahead", every[0].reached === 13 && every[1].reached === 2 && every[0].ahead + every[1].ahead === 6, [every[0].reached, every[1].reached]);
check("…and a tally's outcomes add up to the days that came", every.every((t) => t.reached === t.paid + t.canceled + t.refunded + t.cardLost + t.cardRetrying + t.open));

console.log("── the next 30 days");
check("second months coming: 2 (G, H), 1 of those plans already canceled; later ones: 4", r.coming.days === 30 && r.coming.second === 2 && r.coming.secondCanceled === 1 && r.coming.later === 4 && r.coming.laterCanceled === 0, r.coming);
const booked = computeStay({ bills: [bill("Z", "sZ", "2026-11-25")], subs: [sub("Z", "sZ", { cancelAtPeriodEnd: true, periodEnd: at("2026-12-25") })], currency: "usd", now });
check("a plan set to cancel at the end of its month is ahead, and already counted as canceling", booked.coming.second === 1 && booked.coming.secondCanceled === 1 && is(booked.months[0].second, { reached: 0, ahead: 1, aheadCanceled: 1 }), booked);
const january = computeStay({ bills: [bill("Y", "sY", "2026-12-05")], subs: [sub("Y", "sY")], currency: "usd", now });
check("a renewal day in January is coming, and is in no month's row yet", january.coming.second === 1 && january.months.every((m) => m.second.ahead === 0 && m.second.reached === 0), january);

console.log("── the words and the shares");
const last3 = computeStay({ bills, subs, currency: "usd", now, months: 3 }).months;
check("months are capped to the newest ones asked for", last3.map((m) => m.month).join(",") === "2026-10,2026-11,2026-12");
const story = stayStory(last3, "Oct 2026 – Dec 2026");
check("the second month in plain words", story === "Of the 10 customers whose second month came due (Oct 2026 – Dec 2026), 4 paid it (40%). 4 chose to leave (40%): 3 canceled before the renewal day — 2 of them within a week of being charged — and 1 was charged and got the money back. 2 lost it to a card that failed (20%) — a card problem, not a choice. 1 more card is still being retried by Stripe.", story ?? "null");
check("nothing settled yet: no words, no shares", stayStory([], "") === null && stayShares(emptyStay()) === null);
const t = (o: Partial<StayTally>): StayTally => ({ ...emptyStay(), ...o });
check("the shares always add up to 100", [t({ paid: 1, canceled: 1, cardLost: 1 }), t({ paid: 199, cardLost: 1 }), t({ paid: 2, refunded: 1 }), t({ paid: 5, canceled: 1, cardLost: 1 })].every((x) => { const sh = stayShares(x)!; return sh.stayedPct + sh.leftPct + sh.cardPct === 100; }));
const allStay = stayStory([{ month: "2026-11", second: t({ reached: 2, paid: 2 }), later: emptyStay(), firstRefunded: 0 }], "Nov 2026");
check("everybody stayed", allStay === "Of the 2 customers whose second month came due (Nov 2026), 2 paid it (100%). Nobody canceled. No card failed for good.", allStay ?? "null");

console.log("── a card that failed, then a return months later");
const back = computeStay({
  bills: [bill("S", "sS1", "2026-06-01"), bill("S", "sS1", "2026-07-01", { ...open, attempts: 2, nextTry: now + DAY }), bill("S", "sS2", "2026-11-01")],
  subs: [sub("S", "sS1", { ...closed("2026-07-25", "2026-07-25", "payment_failed"), created: at("2026-05-25") }), sub("S", "sS2", { ...closed("2026-11-02"), created: at("2026-10-25") })],
  currency: "usd", now, months: 12,
});
check("the July charge was lost, not still being retried — and the return left again in December, a day after its charge", is(back.months.find((m) => m.month === "2026-07")!.second, { reached: 1, cardLost: 1, cardRetrying: 0 }) && is(back.months.find((m) => m.month === "2026-12")!.later, { reached: 1, canceled: 1, canceledSoon: 1 }), back.months);

console.log("── the calendar month");
const iso = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 16);
check("a month on is the same day next month, over a year's end", iso(monthLater(at("2026-10-20"))) === "2026-11-20T18:00" && iso(monthLater(at("2026-12-15"))) === "2027-01-15T18:00");
check("…and the last day of a shorter month: Jan 31 → Feb 28, Oct 31 → Nov 30", iso(monthLater(at("2027-01-31"))) === "2027-02-28T18:00" && iso(monthLater(at("2026-10-31"))) === "2026-11-30T18:00");

console.log("── what went back, bill by bill");
type Inv = Parameters<typeof refundedByBill>[0][number];
const inv = (id: string, cents: number, charge: string, more: Record<string, unknown> = {}) => ({ id, customer: "cus_a", status: "paid", currency: "usd", amount_paid: cents, created: at("2026-11-01"), charge, parent: { subscription_details: { subscription: "sub_a" } }, status_transitions: { paid_at: at("2026-11-01") }, ...more }) as unknown as Inv;
const invoices = [inv("in_kept", 9500, "ch_1"), inv("in_back", 9500, "ch_2"), inv("in_part", 9500, "ch_3"), inv("in_lostcase", 9500, "ch_4"), inv("in_open", 9500, "ch_5", { status: "open", amount_paid: 0 })];
const refunds = [{ id: "re_1", amount: 9500, status: "succeeded", charge: "ch_2" }, { id: "re_2", amount: 2000, status: "pending", charge: "ch_3" }, { id: "re_3", amount: 9500, status: "failed", charge: "ch_1" }];
const disputes = [{ id: "dp_1", amount: 9500, status: "lost", charge: "ch_4" }, { id: "dp_2", amount: 9500, status: "won", charge: "ch_1" }];
const byBill = refundedByBill(invoices, refunds, disputes);
check("a refund done, a refund on its way and a chargeback lost count; a failed refund and a chargeback won do not", byBill.size === 3 && byBill.get("in_back") === 9500 && byBill.get("in_part") === 2000 && byBill.get("in_lostcase") === 9500 && !byBill.has("in_kept") && !byBill.has("in_open"), [...byBill]);
const rows = paymentsBookRows(invoices, refunds, disputes);
check("…one rule with the saved payments' rows", rows.length === 4 && rows.reduce((a, x) => a + x.refundedCents, 0) === [...byBill.values()].reduce((a, c) => a + c, 0), rows.map((x) => x.refundedCents));

console.log(bad ? `\n${bad} FAILED` : "\nALL PASS");
process.exit(bad ? 1 : 0);
