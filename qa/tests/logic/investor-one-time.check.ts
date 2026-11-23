// One-time sales in the cost of a customer (lib/investorOneTime, owner 2026-11-23): what a roof-report payment LEAVES
// — after the card's fee and the measuring of every report in it — by the day it came in; live money only, and never
// a purchase by JobFlex's own people. lib/investorModel takes these days off the ad spend (investor-model.check.ts).
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/investor-one-time.check.ts
import { oneTimeFromReports } from "../../../src/lib/investorOneTime";
import { keptFromSale, keptPerReport, REPORT_PACKS, ROOF_COST_CENTS, type ReportPurchase } from "../../../src/lib/roofReportShop/shared";

let bad = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

console.log("── what a sale leaves");
check("one report at $9.99: less 2.9% + 30¢ (59¢) and the $2.50 roof = $6.90", keptFromSale(999, 1) === 690, `${keptFromSale(999, 1)}`);
check("five for $39: less $1.43 and five roofs ($12.50) = $25.07", keptFromSale(3900, 5) === 2507, `${keptFromSale(3900, 5)}`);
check("twenty for $129: less $4.04 and twenty roofs ($50) = $74.96", keptFromSale(12900, 20) === 7496, `${keptFromSale(12900, 20)}`);
check("every roof in the pack is counted as measured, used yet or not: the roof's cost is the one the price panel reads", ROOF_COST_CENTS === 250 && REPORT_PACKS.every((p) => Math.abs(keptFromSale(p.cents, p.reports) - keptPerReport(p) * p.reports) <= p.reports));
check("a sale that leaves nothing takes nothing off — never a negative amount", keptFromSale(250, 1) === 0 && keptFromSale(300, 1) === 11 && keptFromSale(0, 1) === 0 && keptFromSale(999, 0) === 0 && keptFromSale(Number.NaN, 1) === 0 && keptFromSale(-999, 1) === 0);

console.log("── the days");
// The page's clock is the ads': America/Los_Angeles (lib/traffic-visitor TRAFFIC_TZ).
const dayIn = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const buy = (session: string, cents: number, reports: number, at: string, email: string, mode: "live" | "test" = "live"): ReportPurchase => ({ session, wallet: "w", email, company: "Co", pack: reports === 1 ? "one" : reports === 5 ? "five" : "twenty", reports, cents, at, mode });
const rows: ReportPurchase[] = [
  buy("cs_1", 999, 1, "2026-11-20T23:30:00.000Z", "roofer@example.com"), // 3:30 PM that day in Seattle
  buy("cs_2", 3900, 5, "2026-11-21T07:10:00.000Z", "second@example.com"), // 11:10 PM on the 20th in Seattle — still the 20th
  buy("cs_3", 12900, 20, "2026-11-22T18:00:00.000Z", "third@example.com"),
  buy("cs_4", 999, 1, "2026-11-22T18:05:00.000Z", "tester@example.com", "test"), // Stripe's test mode: no money
  buy("cs_5", 999, 1, "2026-11-22T18:10:00.000Z", " Owner@JobFlex.example "), // our own card
  buy("cs_6", 999, 1, "not a date", "broken@example.com"),
  buy("cs_7", 250, 1, "2026-11-22T19:00:00.000Z", "cheap@example.com"), // leaves nothing
];
const got = oneTimeFromReports(rows, { dayIn, staffEmails: ["owner@jobflex.example"] });
check("a sale is its day on the page's clock: 11:10 PM in Seattle is that day's, not the next", got.days.length === 2 && got.days[0].date === "2026-11-20" && got.days[0].cents === 690 + 2507 && got.days[1].date === "2026-11-22" && got.days[1].cents === 7496, JSON.stringify(got.days));
check("three sales counted: test-mode money, our own people's purchase, a broken row and a sale that left nothing are out", got.sales.length === 3 && got.sales.reduce((a, x) => a + x.cents, 0) === 690 + 2507 + 7496);
check("our own people are known by email whatever its case or spaces — and with nobody named, that purchase counts", oneTimeFromReports(rows, { dayIn }).sales.length === 4 && oneTimeFromReports(rows, { dayIn, staffEmails: new Set([" OWNER@jobflex.example"]) }).sales.length === 3);
check("no purchase: nothing to take off", oneTimeFromReports([], { dayIn }).days.length === 0 && oneTimeFromReports([], { dayIn }).sales.length === 0);
check("days come in order, one row a day", got.days.map((d) => d.date).join() === [...got.days.map((d) => d.date)].sort().join() && new Set(got.days.map((d) => d.date)).size === got.days.length);

console.log(bad === 0 ? "\nAll one-time sales checks passed." : `\n${bad} one-time sales check(s) FAILED.`);
process.exit(bad === 0 ? 0 : 1);
