// ADMIN → REVENUE: YEARLY PLANS, PAID UP FRONT (owner, 2026-12-02: "if somebody paid up front, divide it by 12 months
// and add it everywhere as recurring revenue each month, and show how many yearly subscriptions are prepaid"). The
// figures lib/yearlyPlans works out from the same subscriber rows as the MRR: how many pay by the year, what they paid
// up front, the part of MRR they are (a twelfth of each year's bill), the money already paid for months still ahead,
// and each one with the day it renews. Nothing here adds to MRR or Collected: it says what is already in them.
// Presentational only (no hooks), like ./renewals-section.

import type { YearlyReport, YearlyRow } from "@/lib/yearlyPlans";
import s from "./revenue.module.css";

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
/** A day of the read's own calendar (YYYY-MM-DD) as the page writes a date. */
const day = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export function YearlySection({ data, currency, mobile = false }: { data: YearlyReport | undefined; currency: string; mobile?: boolean }) {
  const money = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 2 }).format(cents / 100);
  const head = (
    <div className={s.toolsHead}>
      <div>
        <p className={s.eyebrow}>Recurring revenue</p>
        <h2 id="yearly-title">Yearly plans — paid up front</h2>
      </div>
      <span className={s.toolsSwitch} data-yearly-rule>In MRR as a twelfth each month · the whole payment is in Collected</span>
    </div>
  );
  if (!data) {
    return (
      <section className={`${s.sheet} ${s.tools}`} aria-labelledby="yearly-title" data-yearly="pending">
        {head}
        <p className={s.toolsEmpty}>The yearly plans come with the next Stripe read. Press Refresh to read them now.</p>
      </section>
    );
  }
  const tile = (label: string, value: string, note: string, key: string) => (
    <div className={s.toolsTile} data-yearly-tile={key}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </div>
  );
  const t = data.trials;
  const empty = data.count === 0 && t.count === 0;
  const where = (r: YearlyRow) => (r.state === "trial" ? (r.renews ? `On trial · first bill ${day(r.renews)}` : "On trial") : r.stops ? (r.renews ? `Ends ${day(r.renews)} · cancellation booked` : "Cancellation booked") : r.renews ? `Renews ${day(r.renews)}` : "—");
  return (
    <section className={`${s.sheet} ${s.tools}`} aria-labelledby="yearly-title" data-yearly={empty ? "empty" : "numbers"}>
      {head}
      {empty ? (
        <p className={s.toolsEmpty}>No customer pays by the year yet. When one does, the payment shows here, and a twelfth of it counts in MRR each month.</p>
      ) : (
        <>
          <div className={s.toolsTiles}>
            {tile("Paid a year up front", data.count.toLocaleString("en-US"), data.count ? `${plural(data.count, "customer")}${data.stopping ? ` · ${data.stopping} set to cancel at the end of the year` : ""}` : "None paid yet", "count")}
            {tile("What they paid", money(data.upfrontCents), data.count ? `For the year running now · ${money(data.aheadCents)} of it is for months still ahead` : "—", "upfront")}
            {tile("Counted in MRR", money(data.mrrCents), data.count ? `A twelfth of each payment, every month${data.sharePct !== null ? ` · ${data.sharePct}% of MRR` : ""}` : "—", "mrr")}
            {tile("Next yearly renewal", data.nextRenewal ? day(data.nextRenewal) : "—", t.count ? `${plural(t.count, "trial")} on a yearly plan · ${money(t.upfrontCents)} up front${t.firstBill ? ` from ${day(t.firstBill)}` : ""} if ${t.count === 1 ? "it stays" : "they stay"}` : "No trial is on a yearly plan", "next")}
          </div>
          <div className={s.toolsBlock}>
            <h3>Each yearly plan</h3>
            {mobile ? (
              <div className={s.toolsCards}>
                {data.list.map((r, i) => (
                  <article key={`${r.organizationId ?? r.name}-${i}`} data-yearly-row={r.state}>
                    <div><b>{r.name}</b><strong>{money(r.upfrontCents)} a year</strong></div>
                    <p>{r.plan} · since {day(r.since)} · {where(r)}</p>
                    <p>{r.state === "trial" ? `Will count as ${money(r.monthlyCents)} a month in MRR once it pays` : `${money(r.monthlyCents)} a month in MRR`}</p>
                  </article>
                ))}
              </div>
            ) : (
              <div className={s.tableWrap}>
                <table>
                  <thead><tr><th>Company</th><th>Plan</th><th>Since</th><th>Paid up front</th><th>In MRR, a month</th><th>Where it stands</th></tr></thead>
                  <tbody>
                    {data.list.map((r, i) => (
                      <tr key={`${r.organizationId ?? r.name}-${i}`} data-yearly-row={r.state}>
                        <td><b>{r.name}</b></td>
                        <td>{r.plan}</td>
                        <td>{day(r.since)}</td>
                        <td>{r.state === "trial" ? <>{money(r.upfrontCents)}<small>not paid yet</small></> : money(r.upfrontCents)}</td>
                        <td>{r.state === "trial" ? <>—<small>{money(r.monthlyCents)} once it pays</small></> : money(r.monthlyCents)}</td>
                        <td className={r.stops ? s.danger : ""}>{where(r)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
      <div className={s.toolsFoot}>
        <p>
          A yearly plan is billed once for the whole year. That payment is cash on the day it comes in, so it is in Collected in full. In MRR and ARR it counts as a twelfth each month for the year it paid for — never the whole payment in one month. &ldquo;What they paid&rdquo; is each plan&apos;s yearly bill at today&apos;s price, after a standing discount; a one-time coupon on the first bill is not taken off it. A plan on trial is not paid yet and is in none of the figures above the list.
        </p>
      </div>
    </section>
  );
}
