// Yearly plans, paid up front (lib/yearlyPlans, 2026-12-02 — owner: "if somebody paid up front, divide it by 12 months
// and add it everywhere as recurring revenue each month, and show how many yearly subscriptions are prepaid"): the term
// arithmetic, and the figures Admin → Revenue and the investors link show — on rows with hand-checked answers.
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/yearly-plans.check.ts
import { isYearly, monthOfTerm, sharedTerm, termDays, termMonths, yearlyList, yearlySentence, yearlySummary, type YearlyFacts } from "../../../src/lib/yearlyPlans";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${JSON.stringify(detail)}`}`);
};

console.log("── the term");
check("a year is 12 months, a month 1, a quarter 3, two years 24", termMonths({ interval: "year", count: 1 }) === 12 && termMonths({ interval: "month", count: 1 }) === 1 && termMonths({ interval: "month", count: 3 }) === 3 && termMonths({ interval: "year", count: 2 }) === 24);
check("a week is 12/52 of a month, a day 12/365", Math.abs(termMonths({ interval: "week", count: 1 }) - 12 / 52) < 1e-12 && Math.abs(termMonths({ interval: "day", count: 1 }) - 12 / 365) < 1e-12);
check("a year runs 365 days, two years 730", termDays({ interval: "year", count: 1 }) === 365 && termDays({ interval: "year", count: 2 }) === 730);
check("$1,240 a year is $103.33 a month; $1,340 is $111.67", monthOfTerm(124_000, { interval: "year", count: 1 }) === 10_333 && monthOfTerm(134_000, { interval: "year", count: 1 }) === 11_167);
check("a month's bill is its own month", monthOfTerm(9_500, { interval: "month", count: 1 }) === 9_500);
check("yearly = twelve months or more: a year, 12 months, two years — not a month, a quarter, nothing", isYearly({ interval: "year", count: 1 }) && isYearly({ interval: "month", count: 12 }) && isYearly({ interval: "year", count: 2 }) && !isYearly({ interval: "month", count: 1 }) && !isYearly({ interval: "month", count: 3 }) && !isYearly(null) && !isYearly(undefined));
check("lines that share a term name it", JSON.stringify(sharedTerm([{ interval: "year", count: 1 }, { interval: "year" }, { interval: "year", count: null }])) === JSON.stringify({ interval: "year", count: 1 }));
check("lines on different terms name none", sharedTerm([{ interval: "year", count: 1 }, { interval: "month", count: 1 }]) === null && sharedTerm([{ interval: "month", count: 1 }, { interval: "month", count: 3 }]) === null);
check("no line, or a line with no known interval, names none", sharedTerm([]) === null && sharedTerm([{ interval: "fortnight", count: 1 }]) === null && sharedTerm([{ interval: null }]) === null);

console.log("── the figures");
const now = new Date("2026-12-02T20:00:00Z");
const DAY = 86_400_000;
const dayOf = (at: Date) => at.toISOString().slice(0, 10);
const year = { interval: "year", count: 1 } as const;
const month = { interval: "month", count: 1 } as const;
const row = (name: string, more: Partial<YearlyFacts>): YearlyFacts => ({ status: "ACTIVE", countsTowardMrr: true, amountCents: 0, term: month, termCents: 0, currentPeriodEnd: null, createdAt: new Date("2026-11-25T14:24:00Z"), changeKind: "created", organizationId: `org_${name}`, orgName: `${name} Co`, planName: "Professional", ...more });
const rows: YearlyFacts[] = [
  // B: $1,200 a year, exactly half the year still ahead.
  row("B", { term: year, termCents: 120_000, amountCents: 10_000, currentPeriodEnd: new Date(now.getTime() + 182.5 * DAY) }),
  // C: a monthly customer.
  row("C", { term: month, termCents: 9_500, amountCents: 9_500, currentPeriodEnd: new Date(now.getTime() + 20 * DAY) }),
  // D: on trial with a yearly plan — $1,340 due in 7 days.
  row("D", { status: "TRIALING", countsTowardMrr: false, term: year, termCents: 134_000, amountCents: 11_167, currentPeriodEnd: new Date(now.getTime() + 7 * DAY) }),
  // E: $600 a year, a fifth of the year ahead, a cancellation booked.
  row("E", { term: year, termCents: 60_000, amountCents: 5_000, currentPeriodEnd: new Date(now.getTime() + 73 * DAY), changeKind: "cancel-scheduled" }),
  // F: a yearly plan whose bill is failing — not in MRR, so not "paid up front".
  row("F", { status: "PAST_DUE", countsTowardMrr: false, term: year, termCents: 120_000, amountCents: 10_000, currentPeriodEnd: new Date(now.getTime() - 2 * DAY) }),
  // G: on trial with a yearly plan, cancel booked — it will not be billed.
  row("G", { status: "TRIALING", countsTowardMrr: false, term: year, termCents: 134_000, amountCents: 11_167, currentPeriodEnd: new Date(now.getTime() + 3 * DAY), changeKind: "cancel-scheduled" }),
  // H: an active row nothing names a term for.
  row("H", { term: null, termCents: 0, amountCents: 4_500 }),
];
const mrr = 10_000 + 9_500 + 5_000 + 4_500;
const y = yearlySummary(rows, now, mrr, dayOf);
check("two customers paid a year up front (the failing one and the trials are not paid)", y.count === 2, y.count);
check("they paid $1,800 together", y.upfrontCents === 180_000, y.upfrontCents);
check("they count as $150 a month in MRR — a twelfth each", y.mrrCents === 15_000, y.mrrCents);
check("that is 51.7% of the $290 MRR", y.sharePct === 51.7, y.sharePct);
check("$720 is already paid for the months ahead: half of $1,200 + a fifth of $600", y.aheadCents === 72_000, y.aheadCents);
check("each renewal, the earliest first — the booked cancellation marked", y.renewals.length === 2 && y.renewals[0].date === dayOf(new Date(now.getTime() + 73 * DAY)) && y.renewals[0].stops && y.renewals[0].monthlyCents === 5_000 && y.renewals[1].date === dayOf(new Date(now.getTime() + 182.5 * DAY)) && !y.renewals[1].stops && y.renewals[1].upfrontCents === 120_000, y.renewals);
check("the next renewal is the first one that does renew", y.nextRenewal === dayOf(new Date(now.getTime() + 182.5 * DAY)), y.nextRenewal);
check("one of them is set to cancel at the end of the year", y.stopping === 1);
check("one trial is on a yearly plan and staying: $1,340 up front, $111.67 a month, from its first bill day", y.trials.count === 1 && y.trials.upfrontCents === 134_000 && y.trials.mrrCents === 11_167 && y.trials.firstBill === dayOf(new Date(now.getTime() + 7 * DAY)), y.trials);
const none = yearlySummary(rows.filter((r) => r.orgName === "C Co" || r.orgName === "H Co"), now, 14_000, dayOf);
check("no yearly plan: every figure is nothing", none.count === 0 && none.mrrCents === 0 && none.upfrontCents === 0 && none.aheadCents === 0 && none.sharePct === 0 && none.renewals.length === 0 && none.nextRenewal === null && none.trials.count === 0, none);
check("no MRR: no share is claimed", yearlySummary([], now, 0, dayOf).sharePct === null);
const past = yearlySummary([row("P", { term: year, termCents: 120_000, amountCents: 10_000, currentPeriodEnd: new Date(now.getTime() - 1 * DAY) })], now, 10_000, dayOf);
check("a year that has run out has nothing ahead and no renewal to come", past.count === 1 && past.aheadCents === 0 && past.nextRenewal === null, past);
const noBill = yearlySummary([row("N", { term: year, termCents: 0, amountCents: 10_000, currentPeriodEnd: new Date(now.getTime() + 365 * DAY) })], now, 10_000, dayOf);
check("a term bill nobody named is twelve of the months", noBill.upfrontCents === 120_000 && noBill.aheadCents === 120_000, noBill);

console.log("── the list (Admin → Revenue only)");
const list = yearlyList(rows, dayOf);
check("the paid ones by renewal day, then the trial that stays", list.map((r) => `${r.name}:${r.state}`).join(",") === "E Co:paid,B Co:paid,D Co:trial", list.map((r) => `${r.name}:${r.state}`));
check("a row says what was paid up front, the month in MRR, since when, the renewal", list[1].upfrontCents === 120_000 && list[1].monthlyCents === 10_000 && list[1].since === "2026-11-25" && list[1].renews === dayOf(new Date(now.getTime() + 182.5 * DAY)) && !list[1].stops && list[0].stops, list);

console.log("── the sentence (no names: the investors link)");
const money = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
const words = yearlySentence(y, money, (d) => d) ?? "";
check("how many, what they paid, their part of the MRR, the money ahead", words.includes("2 customers have paid a full year up front — $1,800 together — and count as a twelfth of it each month: $150 of the MRR, with $720 already paid for the months ahead"), words);
check("the first renewal and the booked cancellation", words.includes(`the first of them renews on ${y.nextRenewal}`) && words.includes("1 of them has a cancellation booked for the end of the year"), words);
check("the trial on a yearly plan", words.includes(`1 trial is on a yearly plan: $1,340 up front from ${y.trials.firstBill} if it stays.`), words);
check("no company is named", !/ Co\b/.test(words) && !/org_/.test(words));
const one = yearlySentence(yearlySummary([rows[0]], now, 10_000, dayOf), money, (d) => d) ?? "";
check("one customer reads in the singular", one.startsWith("1 customer has paid a full year up front — $1,200 — and counts as a twelfth of it each month: $100 of the MRR") && /; it renews on \d{4}-\d{2}-\d{2}\.$/.test(one), one);
check("a slide's short form", yearlySentence(y, money, (d) => d, true) === "2 customers have paid a full year up front ($1,800 together), counted as a twelfth each month.", yearlySentence(y, money, (d) => d, true));
check("nothing to say without a yearly plan", yearlySentence(none, money, (d) => d) === null && yearlySentence(null, money, (d) => d) === null && yearlySentence(undefined, money, (d) => d, true) === null);
check("only a trial: said in full, not on a slide", (yearlySentence(yearlySummary([rows[2]], now, 0, dayOf), money, (d) => d) ?? "").startsWith("1 trial is on a yearly plan") && yearlySentence(yearlySummary([rows[2]], now, 0, dayOf), money, (d) => d, true) === null);

console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);
