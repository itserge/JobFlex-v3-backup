// ADMIN → REVENUE: RENEWALS — DO THEY KEEP PAYING? (owner, 2026-11-29: "show in the revenue page … how many people on
// the next recurring period are failing and not getting back after all tries to charge them again"). The figures
// lib/revenueRenewals works out from the same Stripe read as the rest of the page: four tiles, each month's plan bills
// by outcome (renewals and the first charge after the trial apart), the plans that ended after paying, and the
// renewals that did not go through on the first try. Presentational only (no hooks).
//
// AFTER A PAID MONTH — CUSTOMERS, NOT BILLS (owner, 2026-12-09: "show how many per month are canceling their
// subscriptions after they pay for the first month … and separately show how many paid the first month and on the next
// month their payment failed to charge — it's about their card problem"). The bills below only know the renewals Stripe
// tried to charge; a customer who cancels first is never charged, so "97% of renewals paid" sat beside customers
// leaving. lib/revenueStay follows each customer through each month paid for, and this shows it first, in the open:
// four tiles for the second month, the same in one sentence, and each month's renewal days — the second month and
// the later ones apart — by what happened: paid, canceled by the customer, card failed for good, card being retried.

import type { RenewalCase, RenewalMonth, RenewalTally, RenewalsReport } from "@/lib/revenueRenewals";
import { stayShares, stayStory, sumStay, type StayMonth, type StayReport, type StayStep } from "@/lib/revenueStay";
import s from "./revenue.module.css";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthName = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1] ?? ym} ${ym.slice(0, 4)}`;
const day = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric" }).format(new Date(iso));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Kept = paid (at once or after failing) of the bills decided — a bill still being retried is not decided yet. */
const keptRate = (t: RenewalTally) => {
  const decided = t.paid + t.recovered + t.lost;
  return decided ? `${Math.round(((t.paid + t.recovered) / decided) * 100)}%` : "—";
};

function where(c: RenewalCase): string {
  const tries = plural(c.attempts, "try", "tries");
  if (c.outcome === "recovered") return c.at ? `Paid ${day(c.at)}, after ${tries}` : `Paid, after ${tries}`;
  if (c.outcome === "retrying") return c.at ? `Stripe tries again ${day(c.at)} · ${tries} so far` : "Not tried yet";
  const closed = c.subStatus === "canceled" ? "plan canceled" : c.subStatus === "unpaid" ? "plan closed (unpaid)" : c.subStatus ? `plan ${c.subStatus.replaceAll("_", " ")}` : "";
  return `Stripe stopped after ${tries}${closed ? ` — ${closed}` : ""}`;
}

export function RenewalsSection({ data, stay, currency, mobile = false }: { data: RenewalsReport | undefined; stay?: StayReport; currency: string; mobile?: boolean }) {
  const money = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(cents / 100);
  const head = (
    <div className={s.toolsHead}>
      <div>
        <p className={s.eyebrow}>Recurring revenue</p>
        <h2 id="renewals-title">Renewals — do they keep paying?</h2>
      </div>
    </div>
  );
  if (!data) {
    return (
      <section className={`${s.sheet} ${s.tools}`} aria-labelledby="renewals-title" data-renewals="pending">
        {head}
        <p className={s.toolsEmpty}>The renewals come with the next Stripe read. Press Refresh to read them now.</p>
      </section>
    );
  }
  const all = data.months.reduce(
    (a, m) => ({ paid: a.paid + m.renewal.paid, recovered: a.recovered + m.renewal.recovered, lost: a.lost + m.renewal.lost, lostCents: a.lostCents + m.renewal.lostCents, due: a.due + m.renewal.due }),
    { paid: 0, recovered: 0, lost: 0, lostCents: 0, due: 0 },
  );
  const span = data.months.length ? (data.months.length === 1 ? monthName(data.months[0].month) : `${monthName(data.months[0].month)} – ${monthName(data.months[data.months.length - 1].month)}`) : "";
  const tile = (label: string, value: string, note: string, key: string) => (
    <div className={s.toolsTile} data-renewals-tile={key}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </div>
  );
  const u = data.upcoming;
  const r = data.retryingNow;
  const row = (m: RenewalMonth, kind: "renewal" | "first") => {
    const t = m[kind];
    return (
      <tr key={`${m.month}-${kind}`} data-renewals-row={`${m.month}:${kind}`}>
        <td>{kind === "renewal" ? <b>{monthName(m.month)}</b> : null}</td>
        <td>{kind === "renewal" ? "Renewals (month 2 on)" : "First charge after the trial"}</td>
        <td>{t.due}{t.due ? <small>{money(t.dueCents)}</small> : null}</td>
        <td>{t.paid}</td>
        <td>{t.recovered}{t.recovered ? <small>{money(t.recoveredCents)}</small> : null}</td>
        <td>{t.retrying}{t.retrying ? <small>{money(t.retryingCents)}</small> : null}</td>
        <td className={t.lost ? s.danger : ""}>{t.lost}{t.lost ? <small>{money(t.lostCents)}</small> : null}</td>
        <td><b>{keptRate(t)}</b></td>
      </tr>
    );
  };
  // AFTER A PAID MONTH: the customers (lib/revenueStay). Absent on a read saved before it was counted.
  const stayMonths = stay?.months ?? [];
  const staySpan = stayMonths.length ? (stayMonths.length === 1 ? monthName(stayMonths[0].month) : `${monthName(stayMonths[0].month)} – ${monthName(stayMonths[stayMonths.length - 1].month)}`) : "";
  const second = sumStay(stayMonths, "second");
  const secondShares = stayShares(second);
  const stayedOf = (m: StayMonth, step: StayStep) => { const sh = stayShares(m[step]); return sh ? `${sh.stayedPct}%` : "—"; };
  const stayRow = (m: StayMonth, step: StayStep) => {
    const t = m[step];
    const left = t.canceled + t.refunded;
    return (
      <tr key={`${m.month}-${step}`} data-stay-row={`${m.month}:${step}`}>
        <td>{step === "second" ? <b>{monthName(m.month)}</b> : null}</td>
        <td>{step === "second" ? <>Second month<small>after the first one paid</small></> : "Third month and later"}</td>
        <td>{t.reached}{t.open ? <small>{t.open} not billed yet</small> : null}</td>
        <td>{t.paid}</td>
        <td data-stay-cell="canceled">{left}{left ? <small>{money(t.canceledCents)} a month</small> : null}{t.canceledSoon ? <small>{t.canceledSoon} within a week of the charge</small> : null}{t.refunded ? <small>{t.refunded} charged, then refunded</small> : null}</td>
        <td data-stay-cell="card" className={t.cardLost ? s.danger : ""}>{t.cardLost}{t.cardLost ? <small>{money(t.cardLostCents)} a month</small> : null}</td>
        <td data-stay-cell="retrying">{t.cardRetrying}{t.cardRetrying ? <small>{money(t.cardRetryingCents)}</small> : null}</td>
        <td><b>{stayedOf(m, step)}</b></td>
      </tr>
    );
  };
  const nowMonth = stayMonths[stayMonths.length - 1];
  const aheadLine = nowMonth && nowMonth.second.ahead + nowMonth.later.ahead > 0
    ? `Still to come in ${monthName(nowMonth.month)}: ${plural(nowMonth.second.ahead, "second-month renewal day")}${nowMonth.second.aheadCanceled ? ` (${nowMonth.second.aheadCanceled} of those plans already canceled or set to cancel)` : ""} and ${plural(nowMonth.later.ahead, "later one")}${nowMonth.later.aheadCanceled ? ` (${nowMonth.later.aheadCanceled} already canceled or set to cancel)` : ""}.`
    : "";
  const refundedFirst = stayMonths.filter((m) => m.firstRefunded > 0);
  const stayBlock = !stay ? (
    <div className={s.toolsBlock} data-stay="pending">
      <h3>After a paid month — who stays, who cancels, whose card fails</h3>
      <p className={s.toolsNote}>This count comes with the next Stripe read. Press Refresh to read it now.</p>
    </div>
  ) : (
    <>
      <div className={s.toolsTiles} data-stay="numbers">
        {tile("Stayed for month two", secondShares ? `${secondShares.stayedPct}%` : "—", secondShares ? `${second.paid} of ${secondShares.settled} settled paid it · ${staySpan}` : "No second month has come due yet", "stayed")}
        {tile("Canceled before month two", String(second.canceled + second.refunded), secondShares && second.canceled + second.refunded ? [`${secondShares.leftPct}% · the customer's own choice`, second.canceledSoon ? `${second.canceledSoon} within a week of being charged` : "", second.refunded ? `${second.refunded} charged, then refunded` : ""].filter(Boolean).join(" · ") : `Nobody canceled · ${staySpan || "so far"}`, "canceled")}
        {tile("Card failed at month two", String(second.cardLost), [secondShares && second.cardLost ? `${secondShares.cardPct}% · Stripe stopped trying — a card problem, not a choice` : "No card lost for good", second.cardRetrying ? `${second.cardRetrying} more being retried now` : ""].filter(Boolean).join(" · "), "card")}
        {tile("Month two coming · 30 days", String(stay.coming.second), [stay.coming.secondCanceled ? `${stay.coming.secondCanceled} already canceled or set to cancel` : "none canceled so far", `plus ${plural(stay.coming.later, "later renewal")}`].join(" · "), "coming")}
      </div>
      <div className={s.toolsBlock} data-stay-block>
        <h3>After each paid month — customer by customer</h3>
        {stayStory(stayMonths, staySpan) ? <p className={s.stayStory} data-stay-story>{stayStory(stayMonths, staySpan)}</p> : null}
        {!stayMonths.length ? (
          <p className={s.toolsNote}>No customer has reached a renewal day yet.</p>
        ) : mobile ? (
          <div className={s.toolsCards}>
            {stayMonths.map((m) => (
              <article key={m.month} data-stay-month={m.month}>
                <div><b>{monthName(m.month)}</b><strong>{stayedOf(m, "second") === "—" ? "no second month settled" : `${stayedOf(m, "second")} stayed for month two`}</strong></div>
                {(["second", "later"] as const).map((step) => {
                  const t = m[step];
                  return <p key={step}>{step === "second" ? "Second month" : "Third month and later"}: {t.reached} came due · {t.paid} paid · {t.canceled + t.refunded} canceled by the customer{t.canceledSoon ? ` (${t.canceledSoon} within a week of the charge)` : ""} · {t.cardLost} card failed for good · {t.cardRetrying} card being retried{t.ahead ? ` · ${t.ahead} still to come${t.aheadCanceled ? ` (${t.aheadCanceled} already canceled)` : ""}` : ""}</p>;
                })}
                {m.firstRefunded ? <p>Paid the first charge and got it all back: {m.firstRefunded}</p> : null}
              </article>
            ))}
          </div>
        ) : (
          <div className={s.tableWrap}>
            <table className={s.stayTable} data-stay-table>
              <thead><tr><th>Month</th><th>Which month</th><th>Renewal day came</th><th>Paid</th><th>Canceled by the customer</th><th>Card failed for good</th><th>Card being retried</th><th>Stayed</th></tr></thead>
              <tbody>{stayMonths.flatMap((m) => [stayRow(m, "second"), stayRow(m, "later")])}</tbody>
            </table>
          </div>
        )}
        {!mobile && aheadLine ? <p className={s.toolsNote} data-stay-ahead>{aheadLine}</p> : null}
        {!mobile && refundedFirst.length ? <p className={s.toolsNote} data-stay-refunded-first>Not counted above — paid the first charge and got all of it back: {refundedFirst.map((m) => `${monthName(m.month)}: ${m.firstRefunded}`).join(" · ")}.</p> : null}
        {stay.yearly ? <p className={s.toolsNote} data-stay-yearly>{plural(stay.yearly, "customer")} on a yearly plan {stay.yearly === 1 ? "has" : "have"} no monthly renewal day and {stay.yearly === 1 ? "is" : "are"} not in these counts.</p> : null}
      </div>
      <p className={s.toolsLine} data-renewals-charges><b>The charges Stripe tried</b> — bill by bill. A plan canceled before its renewal day is never charged, so it is not in these.</p>
    </>
  );
  return (
    <section className={`${s.sheet} ${s.tools}`} aria-labelledby="renewals-title" data-renewals="numbers">
      {head}
      {stayBlock}
      <div className={s.toolsTiles}>
        {tile("Renewal charges paid", keptRate({ ...all, dueCents: 0, paidCents: 0, recoveredCents: 0, retrying: 0, retryingCents: 0 }), all.due ? `${all.paid + all.recovered} of the ${all.paid + all.recovered + all.lost} charges settled · ${span}` : "No renewal was due yet", "kept")}
        {tile("Being retried now", String(r.renewal), [r.renewal ? `${money(r.renewalCents)} in renewals` : "No renewal", r.first ? `plus ${plural(r.first, "first charge")} after a trial (${money(r.firstCents)})` : ""].filter(Boolean).join(" · "), "retrying")}
        {tile("Lost after Stripe's last try", String(all.lost), all.lost ? `${money(all.lostCents)} in renewals · ${span}` : `No renewal lost · ${span || "so far"}`, "lost")}
        {tile("Coming up · 30 days", String(u.renewals), [`${u.renewals === 1 ? "renewal" : "renewals"} ≈ ${money(u.renewalCents)}`, u.trials ? `${plural(u.trials, "trial")} end (≈ ${money(u.trialCents)})` : "", u.cancelling ? `${u.cancelling} set to cancel` : ""].filter(Boolean).join(" · "), "upcoming")}
      </div>

      <div className={s.toolsBlock}>
        <h3>Each month&apos;s plan bills</h3>
        {!data.months.length ? (
          <p className={s.toolsNote}>No plan bill of a new period yet.</p>
        ) : mobile ? (
          <div className={s.toolsCards}>
            {data.months.map((m) => (
              <article key={m.month} data-renewals-month={m.month}>
                <div><b>{monthName(m.month)}</b><strong>{keptRate(m.renewal) === "—" ? "no renewal decided" : `${keptRate(m.renewal)} kept`}</strong></div>
                <p>Renewals: {m.renewal.due} due · {m.renewal.paid} paid at once · {m.renewal.recovered} after failing · {m.renewal.retrying} being retried · {m.renewal.lost} lost{m.renewal.lost ? ` (${money(m.renewal.lostCents)})` : ""}</p>
                <p>First charge after the trial: {m.first.due} due · {m.first.paid} paid at once · {m.first.recovered} after failing · {m.first.retrying} being retried · {m.first.lost} lost</p>
                <p>Ended after paying: {m.closed.byCustomer} canceled by the customer · {m.closed.notPaying} closed for not paying{m.closed.other ? ` · ${m.closed.other} other` : ""}</p>
              </article>
            ))}
          </div>
        ) : (
          <>
            <div className={s.tableWrap}>
              <table>
                <thead><tr><th>Month</th><th>Bill</th><th>Due</th><th>Paid at once</th><th>Paid after failing</th><th>Being retried</th><th>Lost after the last try</th><th>Kept</th></tr></thead>
                <tbody>{data.months.flatMap((m) => [row(m, "renewal"), row(m, "first")])}</tbody>
              </table>
            </div>
            <p className={s.toolsLine} data-renewals-closed>
              Plans that ended after paying at least once — {data.months.map((m) => `${monthName(m.month)}: ${m.closed.byCustomer} canceled by the customer, ${m.closed.notPaying} closed for not paying${m.closed.other ? `, ${m.closed.other} other` : ""}`).join(" · ")}
            </p>
          </>
        )}
      </div>

      <div className={s.toolsBlock}>
        <h3>Renewals that did not go through on the first try</h3>
        {!data.cases.length ? (
          <p className={s.toolsNote}>Every renewal so far went through on its first try.</p>
        ) : mobile ? (
          <div className={s.toolsCards}>
            {data.cases.map((c) => (
              <article key={c.invoiceId} data-renewals-case={c.outcome}>
                <div><b>{c.name}</b><strong>{money(c.cents)}</strong></div>
                <p>Due {day(c.dueAt)} · {where(c)}</p>
              </article>
            ))}
          </div>
        ) : (
          <div className={s.tableWrap}>
            <table>
              <thead><tr><th>Company</th><th>Due</th><th>Amount</th><th>Where it stands</th></tr></thead>
              <tbody>
                {data.cases.map((c) => (
                  <tr key={c.invoiceId} data-renewals-case={c.outcome}>
                    <td><b>{c.name}</b></td>
                    <td>{day(c.dueAt)}</td>
                    <td>{money(c.cents)}</td>
                    <td className={c.outcome === "lost" ? s.danger : ""}>{where(c)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className={s.toolsFoot}>
        <p data-stay-method>
          After each paid month follows customers, not bills. A month paid for is a plan bill paid and not refunded in full. A month later comes its renewal day, and one thing happened on it: the next month was paid; the customer canceled the plan before it, so no charge was tried (or was charged and got all of it back — counted with the cancellations and said beside them); a charge failed and Stripe stopped trying — a card problem, not a choice; or a charge failed and Stripe is still trying. The second month is the renewal after the first month a customer ever paid for; every later renewal is in &quot;Third month and later&quot;. Stayed = paid of the settled ones — paid, canceled, card failed for good; a card still being retried and a day still to come are not settled. Each is counted in the month of its renewal day (Pacific).
        </p>
        <p>
          Every plan bill for a new period, by the month it was made (Pacific). A renewal is month two and after — the plan had paid before; the first charge after the trial is apart. Paid after failing = a try failed, then Stripe&apos;s retry or a new card went through. Being retried = Stripe has another try booked; the plan keeps working under the &quot;Payment failed&quot; ribbon until its paid period is over. Lost = Stripe stopped trying and it was never paid; the plan closes. Kept = paid (at once or after failing) of the bills decided. Coming up uses each plan&apos;s monthly amount, before any one-off change.
        </p>
      </div>
    </section>
  );
}
