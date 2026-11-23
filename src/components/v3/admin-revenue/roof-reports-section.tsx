// ADMIN → REVENUE: INSTANT ROOF REPORTS, ON THEIR OWN (owner, 2026-11-23: "check if revenue page in admin counts roof
// reports sales" — it did not — "then show separately in revenue"). A pack of reports is a one-time card payment with
// no subscription behind it, so it is in none of MRR, ARR or Collected above; it gets this block, and stays out of
// those three. The money is what buyers paid at checkout (lib/roofReportShop reportSales) — the same sales Admin →
// Instant roof reports lists, read from the platform's own record on every open, not from the saved Stripe read.
// Presentational only (no hooks), like ./tool-plans-section.

import type { ReportSales } from "@/lib/roofReportShop/shared";
import s from "./revenue.module.css";

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric", year: "numeric" });

/** `data`: null = the sales could not be read (said so, never a guessed $0). */
export function RoofReportsSection({ data, currency }: { data: ReportSales | null; currency: string }) {
  const money = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 2 }).format(cents / 100);
  const tile = (label: string, value: string, note: string, key: string) => (
    <div className={s.toolsTile} data-roof-sales-tile={key}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </div>
  );
  return (
    <section className={`${s.sheet} ${s.tools}`} aria-labelledby="roof-sales-title" data-roof-sales={data === null ? "unread" : data.sales ? "numbers" : "empty"}>
      <div className={s.toolsHead}>
        <div>
          <p className={s.eyebrow}>One-time sales</p>
          <h2 id="roof-sales-title">Instant roof reports</h2>
        </div>
        <span className={s.toolsSwitch} data-roof-sales-apart>Not in MRR, ARR or Collected</span>
      </div>
      {data === null ? (
        <p className={s.toolsEmpty}>The roof report sales could not be read just now. Open the page again in a minute.</p>
      ) : !data.sales ? (
        <p className={s.toolsEmpty}>No roof report has been sold yet.</p>
      ) : (
        <div className={s.toolsTiles}>
          {tile("Sold, all time", money(data.cents), `${plural(data.sales, "sale")} · ${plural(data.reports, "report")}`, "all")}
          {tile("Last 30 days", money(data.last30.cents), plural(data.last30.sales, "sale"), "30")}
          {tile("Last 7 days", money(data.last7.cents), plural(data.last7.sales, "sale"), "7")}
          {tile("Buyers", data.buyers.toLocaleString("en-US"), data.lastAt ? `newest sale ${day(data.lastAt)}` : "—", "buyers")}
        </div>
      )}
      <div className={s.toolsBlock}>
        <p className={s.toolsNote}>What buyers paid at checkout, before Stripe&apos;s fee.</p>
        <a className={s.roofLink} href="/admin/roof-reports" data-roof-sales-link>Each sale, the reports made and the prices: Instant roof reports →</a>
      </div>
    </section>
  );
}
