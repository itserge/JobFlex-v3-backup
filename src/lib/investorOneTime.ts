// ONE-TIME SALES IN THE COST OF A CUSTOMER (owner, 2026-11-23: "check if the sales and earnings from roof reports are
// connected to our total cost per customer. So make sure it counts just cost per customer and don't show it anywhere,
// just show the cost — we just want to reduce the cost per customer as much as possible with any sources of earnings
// in JobFlex").
//
// THE RULE. What JobFlex KEEPS from a one-time sale — the price less the card's fee and what the thing sold costs to
// make — comes off the ad spend before a customer's cost is figured (lib/investorModel ModelInput.oneTime), on the day
// the money came in. It is counted in the cost of a customer and nowhere else: not as revenue, not in the MRR, not as
// a customer. The page gets no line of its own for it; the method note says the rule in one sentence, and the amount
// is on the admin's own page only (lib/investors InvestorReport.oneTime).
//
// WHAT COUNTS TODAY: the instant roof reports sold with no account (lib/roofReportShop). Only real money: a payment in
// Stripe's test mode is not a sale, and neither is one made by JobFlex's own people (a platform admin, or a member of
// an account the statistics leave out) — our own card paying our own Stripe earns nothing.
//
// Pure: rows in, days out. lib/investors reads the rows.
import type { SpendDay } from "@/lib/investorModel";
import { keptFromSale, type ReportPurchase } from "@/lib/roofReportShop/shared";

export interface OneTimeSales {
  /** What was kept, summed by the day it came in (the page's clock). */
  days: SpendDay[];
  /** Each sale counted: its day and what it left. */
  sales: Array<{ date: string; cents: number }>;
}

const mail = (v: string) => v.trim().toLowerCase();

/** The roof-report packs paid, as one-time sales: live money only, our own people's purchases out. */
export function oneTimeFromReports(purchases: readonly ReportPurchase[], opts: { dayIn: (at: Date) => string; staffEmails?: ReadonlySet<string> | readonly string[] }): OneTimeSales {
  const staff = new Set([...(opts.staffEmails ?? [])].map(mail));
  const sales: OneTimeSales["sales"] = [];
  for (const p of purchases) {
    if (p.mode !== "live" || staff.has(mail(p.email ?? ""))) continue;
    const at = new Date(p.at);
    if (Number.isNaN(at.getTime())) continue;
    const cents = keptFromSale(p.cents, p.reports);
    if (cents > 0) sales.push({ date: opts.dayIn(at), cents });
  }
  const byDay = new Map<string, number>();
  for (const x of sales) byDay.set(x.date, (byDay.get(x.date) ?? 0) + x.cents);
  return { days: [...byDay].map(([date, cents]) => ({ date, cents })).sort((a, b) => a.date.localeCompare(b.date)), sales: sales.sort((a, b) => a.date.localeCompare(b.date)) };
}
