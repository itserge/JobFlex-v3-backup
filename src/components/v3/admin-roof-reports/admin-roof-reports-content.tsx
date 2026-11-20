"use client";

// ADMIN → INSTANT ROOF REPORTS (owner, 2026-11-19: "add to admin statistics as well. How many was bought?"). First the
// prices, which are set here (report-prices-panel, owner 2026-11-20: "adjust the pricing at any time"). Then the
// totals — packs sold, money in, reports sold, made and still to make, tries that failed; then the three tariffs side
// by side; then every pack paid and every report made or tried, newest first. Live money and Stripe's test mode are
// kept apart by the switch (it opens on the mode Stripe is in). Read-only; counted from lib/roofReportShop's rows.
//
// What a report costs JobFlex to make is said here too (about $2.50 a measured roof), so the page shows what is left
// of the money after the roofs — an estimate, not the books: Admin → Revenue reads Stripe's subscription invoices and
// does not count these one-time payments.

import { useMemo, useRef, useState } from "react";
import { Chip, Empty, KpiStrip, Meta, Seg, cx, useReveal } from "@/components/v3/admin-influencers/admin-ui";
import ui from "@/components/v3/admin-influencers/admin-ui.module.css";
import { REPORT_SHOP_PATH, ROOF_COST_CENTS, dollars, packById, shopNumbers, type ReportOrder, type ReportPriceSetting, type ReportPurchase } from "@/lib/roofReportShop/shared";
import { ReportPricesPanel } from "./report-prices-panel";
import s from "./admin-roof-reports.module.css";

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const money = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function AdminRoofReportsContent({ purchases, orders, stripeMode, prices }: { purchases: ReportPurchase[] | null; orders: ReportOrder[] | null; stripeMode: "live" | "test"; prices: ReportPriceSetting }) {
  const rootRef = useRef<HTMLDivElement>(null);
  useReveal(rootRef);
  const [mode, setMode] = useState<"live" | "test">(stripeMode);
  const n = useMemo(() => shopNumbers(purchases ?? [], orders ?? [], mode), [purchases, orders, mode]);
  const buys = useMemo(() => (purchases ?? []).filter((p) => p.mode === mode), [purchases, mode]);
  const made = useMemo(() => (orders ?? []).filter((o) => o.mode === mode), [orders, mode]);
  const otherMode = mode === "live" ? "test" : "live";
  const inOther = (purchases ?? []).filter((p) => p.mode === otherMode).length;
  const roofsCost = n.reportsMade * ROOF_COST_CENTS;

  return (
    <div ref={rootRef} className={s.root}>
      <div className="page-head rv">
        <div>
          <div className="kicker">Platform · Sales</div>
          <h1 className="page-title">Instant roof reports</h1>
        </div>
        <Seg
          label="Which payments"
          value={mode}
          onChange={setMode}
          options={[
            { value: "live", label: "Live money" },
            { value: "test", label: "Test mode" },
          ]}
        />
      </div>

      <ReportPricesPanel initial={prices} />

      {purchases === null || orders === null ? (
        <section className="card rv">
          <Empty>The roof report sales couldn&apos;t be read. Refresh in a minute.</Empty>
        </section>
      ) : (
        <>
          <KpiStrip
            cols={6}
            cells={[
              { label: "Packs bought", value: String(n.packs), accent: n.packs > 0 },
              { label: "Money in", value: money(n.cents), tone: n.cents > 0 ? "ok" : undefined },
              { label: "Buyers", value: String(n.buyers) },
              { label: "Reports sold", value: String(n.reportsSold) },
              { label: "Reports made", value: String(n.reportsMade) },
              { label: "Still to make", value: String(n.reportsLeft) },
            ]}
          />
          <p className={cx(s.note, "rv")} data-roof-reports-sum="">
            {mode === "test" ? "Stripe's test mode: no real money. " : ""}
            {n.packs === 0
              ? `Nothing bought yet in ${mode === "live" ? "live money" : "test mode"}${inOther ? ` (${inOther} in ${otherMode === "live" ? "live money" : "test mode"})` : ""}. The page that sells them: ${REPORT_SHOP_PATH}.`
              : `The ${n.reportsMade} ${n.reportsMade === 1 ? "roof" : "roofs"} measured cost about ${money(roofsCost)} (about ${dollars(ROOF_COST_CENTS)} each), so about ${money(Math.max(0, n.cents - roofsCost))} is left before card fees. ${n.failedTries} ${n.failedTries === 1 ? "try" : "tries"} failed and took no report from the buyer. These one-time payments are not in Admin → Revenue.`}
          </p>

          <section className="card rv" data-roof-reports-packs>
            <div className={cx("card-head", ui.cardHead)}>
              <div className="card-titles">
                <div className="card-title">By pack</div>
                <div className="card-sub">The three packs on {REPORT_SHOP_PATH}: how many of each were bought, whatever its price was that day.</div>
              </div>
            </div>
            <div className={ui.tbl} role="table" aria-label="By pack">
              <div className={cx(ui.tr, ui.th, s.packCols)} role="row">
                <span>Pack</span>
                <span>Price now</span>
                <span>Bought</span>
                <span>Reports</span>
                <span>Money in</span>
              </div>
              {n.byPack.map((p) => (
                <div key={p.pack} className={cx(ui.tr, s.packCols)} role="row" data-roof-reports-pack={p.pack}>
                  <span className={ui.tdWide}>
                    <span className={ui.tdName}>{p.name}</span>
                  </span>
                  <span className={s.num}>
                    <span className={ui.tdLbl}>Price now</span>
                    {dollars(prices.cents[p.pack])}
                    {prices.off.includes(p.pack) ? <Meta>off sale</Meta> : null}
                  </span>
                  <span className={s.num}>
                    <span className={ui.tdLbl}>Bought</span>
                    {p.count}
                  </span>
                  <span className={s.num}>
                    <span className={ui.tdLbl}>Reports</span>
                    {p.reports}
                  </span>
                  <span className={s.num}>
                    <span className={ui.tdLbl}>Money in</span>
                    {money(p.cents)}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="card rv" data-roof-reports-buys>
            <div className={cx("card-head", ui.cardHead)}>
              <div className="card-titles">
                <div className="card-title">Packs bought</div>
                <div className="card-sub">Newest first. One line per payment.</div>
              </div>
            </div>
            {buys.length === 0 ? (
              <Empty>No pack has been bought yet.</Empty>
            ) : (
              <div className={ui.tbl} role="table" aria-label="Packs bought">
                <div className={cx(ui.tr, ui.th, s.buyCols)} role="row">
                  <span>Buyer</span>
                  <span>Pack</span>
                  <span>Paid</span>
                  <span>When</span>
                </div>
                {buys.map((p) => (
                  <div key={p.session} className={cx(ui.tr, s.buyCols)} role="row" data-roof-reports-buy={p.session}>
                    <span className={ui.tdWide}>
                      <span className={ui.tdName} title={p.company}>{p.company}</span>
                      <span className={ui.tdSub} title={p.email}>{p.email}</span>
                    </span>
                    <span>
                      <span className={ui.tdLbl}>Pack</span>
                      {packById(p.pack)?.name ?? p.pack} <Meta>{p.reports === 1 ? "1 report" : `${p.reports} reports`}</Meta>
                    </span>
                    <span className={s.num}>
                      <span className={ui.tdLbl}>Paid</span>
                      {money(p.cents)}
                    </span>
                    <span>
                      <span className={ui.tdLbl}>When</span>
                      {when(p.at)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="card rv" data-roof-reports-made>
            <div className={cx("card-head", ui.cardHead)}>
              <div className="card-titles">
                <div className="card-title">Reports made and tries that failed</div>
                <div className="card-sub">Newest first. A failed try takes no report from the buyer: the same address may be tried once more, then it is closed for the day.</div>
              </div>
            </div>
            {made.length === 0 ? (
              <Empty>No address has been sent yet.</Empty>
            ) : (
              <div className={ui.tbl} role="table" aria-label="Reports made">
                <div className={cx(ui.tr, ui.th, s.madeCols)} role="row">
                  <span>Address</span>
                  <span>Buyer</span>
                  <span>Result</span>
                  <span>Roof</span>
                  <span>When</span>
                </div>
                {made.map((o) => (
                  <div key={o.id} className={cx(ui.tr, s.madeCols)} role="row" data-roof-reports-order={o.id}>
                    <span className={ui.tdWide}>
                      <span className={ui.tdName} title={o.address}>{o.address}</span>
                      {o.ok ? null : <span className={ui.tdSub} title={o.error ?? ""}>{o.error ?? "Not measured"}</span>}
                    </span>
                    <span>
                      <span className={ui.tdLbl}>Buyer</span>
                      <span className={s.clip} title={o.email}>{o.email}</span>
                    </span>
                    <span>
                      <span className={ui.tdLbl}>Result</span>
                      {o.ok ? <Chip tone="ok">Made</Chip> : <Chip tone="mute">Not measured</Chip>}
                    </span>
                    <span>
                      <span className={ui.tdLbl}>Roof</span>
                      {o.ok && o.measurementId ? (
                        <a className={s.open} href={`/api/admin/roof-report/pdf?id=${encodeURIComponent(o.measurementId)}&copy=contractor`} target="_blank" rel="noopener">
                          {o.areaSqft ? `${o.areaSqft.toLocaleString("en-US")} sq ft` : "Open"} ↗
                        </a>
                      ) : (
                        <Meta>—</Meta>
                      )}
                    </span>
                    <span>
                      <span className={ui.tdLbl}>When</span>
                      {when(o.at)}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <p className={s.note}>Open a made report to see what the buyer got (it opens with the shop&apos;s name on it, not the buyer&apos;s).</p>
          </section>
        </>
      )}
    </div>
  );
}
