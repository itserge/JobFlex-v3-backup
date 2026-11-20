// PAYING A SUB BY CARD THROUGH JOBFLEX (2026-11-20 — owner: "keep Ramp and let the user just pay subs with a regular
// card"; the company pays the card fee). The pure half (lib/subPay/shared): the card fee that covers Stripe's own two
// fees exactly (the sub gets the whole amount, JobFlex keeps nothing and loses nothing), the words in the pay box, the
// sub's deposit account read from Stripe, Stripe's requirements in a sub's words, why cards cannot be offered; and the
// payment method it records (lib/subInvoices/shared: JFCARD, never picked or voided by hand).
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/sub-card-pay.check.ts
import { CARD_FIXED_CENTS, CARD_PCT, PAYOUT_FIXED_CENTS, PAYOUT_PCT, accountStatusOf, cardChargeWords, cardOffOperatorWords, cardOffWords, cardTotals, cents, depositsWords, dueWordsOf, linkSentKey, money, payoutToKey, payoutToOf, subPayPrefix } from "../../../src/lib/subPay/shared";
import { MANUAL_METHODS, METHOD_LABEL, PAY_CHOICES, SELF_RECORDED, paymentWords } from "../../../src/lib/subInvoices/shared";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};

// What Stripe keeps of a charge of `total` that sends `amount` to the sub: its card fee and its payout fee.
const kept = (total: number, amount: number) => total - (Math.ceil(total * CARD_PCT) + CARD_FIXED_CENTS) - (Math.ceil(amount * PAYOUT_PCT) + PAYOUT_FIXED_CENTS);

// ── The card fee ─────────────────────────────────────────────────────────────────────────────────────────────────
const t = cardTotals(724683);
check("SmartSpace's $7,246.83: the card is charged $7,482.50, a $235.67 card fee", t.amountCents === 724683 && t.feeCents === 23567 && t.totalCents === 748250, t);
check("…what is left after Stripe's two fees is the whole $7,246.83 — and a cent less charged would not be", kept(t.totalCents, 724683) >= 724683 && kept(t.totalCents - 1, 724683) < 724683);
const all = [50, 999, 10000, 100000, 724683, 1234567, 5000000].map((a) => ({ a, ...cardTotals(a) }));
check("…for every amount: the sub gets it all, JobFlex keeps at most a cent or two", all.every((x) => kept(x.totalCents, x.a) >= x.a && kept(x.totalCents, x.a) - x.a <= 2), all);
check("…about 3.25% on a large amount (2.9% + 30¢ and 0.25% + 25¢, on the total)", Math.abs(cardTotals(1234567).feeCents / 1234567 - 0.0325) < 0.0003, cardTotals(1234567));
check("cents and money: $7,246.83 ↔ 724683; '$7,482.50' always with cents", cents(7246.83) === 724683 && money(748250) === "$7,482.50" && money(100000) === "$1,000.00");
check("the pay box's line: charged, to the sub, the fee and whose it is, the sub gets the full amount", cardChargeWords("SmartSpace Closet", t) === "Your card is charged $7,482.50: $7,246.83 to SmartSpace Closet plus a $235.67 card fee (Stripe's own fees). They get the full $7,246.83 in their bank, usually within 2 business days.", cardChargeWords("SmartSpace Closet", t));
check("…with the bank Stripe shows for them, so the office sees where it goes: '(CHASE ••••6789)'", cardChargeWords("SmartSpace Closet", t, "CHASE ••••6789").includes("They get the full $7,246.83 in their bank (CHASE ••••6789), usually within 2 business days."));
check("where an account pays out: the bank and its last four; a card's brand when it is one; nothing when Stripe shows none", payoutToOf({ external_accounts: { data: [{ bank_name: "JPMORGAN  CHASE BANK", last4: "6789" }] } }) === "JPMORGAN CHASE BANK\u00a0••••6789" && payoutToOf({ external_accounts: { data: [{ brand: "Visa", last4: "4242" }] } }) === "Visa\u00a0••••4242" && payoutToOf({ external_accounts: { data: [] } }) === null && payoutToOf({}) === null);

// ── The sub's deposits ───────────────────────────────────────────────────────────────────────────────────────────
check("a Stripe account with payouts on and transfers active is ready", accountStatusOf({ details_submitted: true, payouts_enabled: true, capabilities: { transfers: "active" } }) === "READY");
check("…details in but transfers not active (or payouts off): restricted; nothing in: onboarding", accountStatusOf({ details_submitted: true, payouts_enabled: true, capabilities: { transfers: "pending" } }) === "RESTRICTED" && accountStatusOf({ details_submitted: true, payouts_enabled: false, capabilities: { transfers: "active" } }) === "RESTRICTED" && accountStatusOf({}) === "ONBOARDING");
check("Stripe's requirements in a sub's words, each once", dueWordsOf(["external_account", "tos_acceptance.date", "tos_acceptance.ip", "individual.verification.document"]) === "their bank account, accepting Stripe's terms and a photo ID", dueWordsOf(["external_account", "tos_acceptance.date", "tos_acceptance.ip", "individual.verification.document"]));
check("…an unknown key is 'a few more details'; at most five; none is nothing", dueWordsOf(["something.new"]) === "a few more details" && (dueWordsOf(["external_account", "tos_acceptance.date", "business_type", "company.tax_id", "representative.dob.day", "business_profile.url", "something.new"]) ?? "").split(/, | and /).length === 5 && dueWordsOf([]) === null && dueWordsOf(null) === null);
check("the pay box when they have not started: once, on Stripe's page, about 5 minutes", depositsWords("SmartSpace Closet", null).startsWith("SmartSpace Closet hasn't set up card deposits yet. They do it once, on Stripe's secure page — about 5 minutes"));
check("…started, not finished — what Stripe still needs", depositsWords("SmartSpace Closet", { status: "ONBOARDING", dueWords: "their bank account", linkSentAt: null, readyAt: null, to: null }) === "SmartSpace Closet started setting up card deposits but hasn't finished — Stripe still needs their bank account.");
check("…the link emailed, not opened yet: said with the day", depositsWords("SmartSpace Closet", { status: "NONE", dueWords: null, linkSentAt: "2026-11-20T03:05:00Z", readyAt: null, to: null }, "Nov 20") === "SmartSpace Closet hasn't set up card deposits yet. The setup link was emailed Nov 20. They do it once, on Stripe's secure page — about 5 minutes.");
check("…restricted, and ready", depositsWords("SmartSpace Closet", { status: "RESTRICTED", dueWords: "a photo ID", linkSentAt: null, readyAt: null, to: null }) === "Stripe needs more from SmartSpace Closet before they can be paid by card: a photo ID." && depositsWords("SmartSpace Closet", { status: "READY", dueWords: null, linkSentAt: null, readyAt: "2026-11-20T03:00:00Z", to: "CHASE ••••6789" }) === "SmartSpace Closet is set up to be paid by card.");

// ── When cards cannot be offered ─────────────────────────────────────────────────────────────────────────────────
check("no Stripe on the server: said plainly", cardOffWords({ stripe: false, liveWritesAllowed: true, mode: "live" }) === "Paying subs by card is not set up here yet.");
check("live mode with live payments off: 'not switched on yet' — no setting's name in front of a customer", cardOffWords({ stripe: true, liveWritesAllowed: false, mode: "live" }) === "Paying subs by card is not switched on yet." && !/[A-Z]{3,}_[A-Z_]{3,}/.test(cardOffWords({ stripe: true, liveWritesAllowed: false, mode: "live" }) ?? ""));
check("…the setting is named to JobFlex's own operator only (a platform admin), with where to set it", (cardOffOperatorWords({ stripe: true, liveWritesAllowed: false, mode: "live" }) ?? "").includes("STRIPE_ALLOW_LIVE_WRITES = true") && (cardOffOperatorWords({ stripe: true, liveWritesAllowed: false, mode: "live" }) ?? "").includes("Vercel") && cardOffOperatorWords({ stripe: true, liveWritesAllowed: true, mode: "live" }) === null && cardOffOperatorWords({ stripe: true, liveWritesAllowed: false, mode: "test" }) === null);
check("…test mode, or live with writes allowed: cards are offered", cardOffWords({ stripe: true, liveWritesAllowed: false, mode: "test" }) === null && cardOffWords({ stripe: true, liveWritesAllowed: true, mode: "live" }) === null);

check("the notes kept beside the tables all start with the company's prefix (a deleted company's go with it)", linkSentKey("org1", "ct1") === "subpay:org1:link:ct1" && payoutToKey("org1", "acct_1") === "subpay:org1:to:acct_1" && linkSentKey("org1", "ct1").startsWith(subPayPrefix("org1")) && payoutToKey("org1", "acct_1").startsWith(subPayPrefix("org1")));

// ── The payment it records ───────────────────────────────────────────────────────────────────────────────────────
check("the method: 'Card through JobFlex' — never picked by hand, never voided by hand (like Ramp)", METHOD_LABEL.JFCARD === "Card through JobFlex" && !MANUAL_METHODS.includes("JFCARD") && !PAY_CHOICES.includes("JFCARD") && SELF_RECORDED.includes("JFCARD") && SELF_RECORDED.includes("RAMP"));
check("…in the payment's words: 'Paid $7,246.83 by card through JobFlex on Nov 20'", paymentWords({ amount: 7246.83, retainageHeld: 0, retainageRelease: false, method: "JFCARD", reference: null, paidAt: "2026-11-20T12:00:00.000Z", status: "RECORDED" }) === "Paid $7,246.83 by card through JobFlex on Nov 20");

console.log(`\n${bad ? `${bad} FAILED` : "all passed"}`);
process.exit(bad ? 1 : 0);
