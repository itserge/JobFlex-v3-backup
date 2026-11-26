"use client";
// ADMIN → SUBSCRIBERS → BY TRADE (2026-11-25). One row per trade (lib/subscriberTrade decides a company's trade; the
// trades are lib/tradeTypes' list, so a new one shows up by itself), the money through the page's own computeMetrics
// — never a second MRR. A tap on a row narrows "All subscriptions" below to that trade.
import { useMemo } from "react";
import { money } from "@/lib/format";
import { TRADE_TYPES } from "@/lib/tradeTypes";
import s from "@/components/v3/admin-overview/admin-shared.module.css";
import { computeMetrics, type BillingFacts } from "./billing-metrics";
import t from "./by-trade.module.css";

export type TradeRow = BillingFacts & { trade: string | null; createdAt: string };

const DAY = 86_400_000;
const isComp = (r: TradeRow) => r.comped || r.plan === "COMPLIMENTARY";

function tally(rows: readonly TradeRow[], currency: string, since: number) {
  return {
    paying: rows.filter((r) => !isComp(r) && r.paid && r.status === "ACTIVE").length,
    trial: rows.filter((r) => !isComp(r) && r.status === "TRIALING").length,
    comp: rows.filter(isComp).length,
    free: rows.filter((r) => r.status === "FREE").length,
    mrrCents: computeMetrics(rows, currency).mrrCents,
    fresh: rows.filter((r) => Date.parse(r.createdAt) >= since).length,
    all: rows.length,
  };
}

export function ByTrade({
  rows,
  currency,
  pagePaying,
  pageMrrCents,
  picked,
  onPick,
}: {
  rows: readonly TradeRow[];
  currency: string;
  pagePaying: number;
  pageMrrCents: number;
  picked: string;
  onPick: (trade: string) => void;
}) {
  const cur = currency.toUpperCase();
  const view = useMemo(() => {
    const since = Date.now() - 30 * DAY;
    const counted = rows.filter((r) => r.trade !== null);
    const left = rows.filter((r) => r.trade === null);
    const names = [...TRADE_TYPES, "Unknown"].filter((n) => counted.some((r) => r.trade === n));
    const lines = names
      .map((name) => ({ name, ...tally(counted.filter((r) => r.trade === name), currency, since) }))
      .sort((a, b) => (a.name === "Unknown" ? 1 : b.name === "Unknown" ? -1 : b.all - a.all || a.name.localeCompare(b.name)));
    const total = tally(counted, currency, since);
    const leftM = computeMetrics(left, currency);
    // The page's Paying counts billed trials too; ours splits them out — the reconciliation uses the same rule.
    const countedM = computeMetrics(counted, currency);
    return { lines, total, left: left.length, leftPaying: leftM.payingCount, leftMrr: leftM.mrrCents, countedPaying: countedM.payingCount };
  }, [rows, currency]);

  const matches = view.countedPaying + view.leftPaying === pagePaying && view.total.mrrCents + view.leftMrr === pageMrrCents;

  return (
    <div className="card" data-by-trade>
      <div className="card-head">
        <div className="card-titles">
          <div className="card-title">By trade</div>
        </div>
        <span className={s.count}>{view.total.all} subscriptions</span>
      </div>
      <div className={t.box}>
        <table className={`${s.tbl} ${t.tbl}`}>
          <thead>
            <tr>
              <th>Trade</th>
              <th className={s.num}>Paying</th>
              <th className={s.num}>Trial</th>
              <th className={s.num}>Complimentary</th>
              <th className={s.num}>Free</th>
              <th className={s.num}>MRR</th>
              <th className={s.num}>New · 30 days</th>
            </tr>
          </thead>
          <tbody>
            {view.lines.map((l) => {
              const on = picked === l.name;
              return (
                <tr
                  key={l.name}
                  className={`${s.rowBtn} ${on ? s.open : ""}`}
                  data-trade-row={l.name}
                  tabIndex={0}
                  role="button"
                  aria-pressed={on}
                  onClick={() => onPick(on ? "" : l.name)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onPick(on ? "" : l.name);
                    }
                  }}
                >
                  <td className={s.lead}>{l.name}</td>
                  <td className={s.num}>{l.paying}</td>
                  <td className={s.num}>{l.trial}</td>
                  <td className={s.num}>{l.comp}</td>
                  <td className={s.num}>{l.free}</td>
                  <td className={s.num}>{money(l.mrrCents / 100, cur)}</td>
                  <td className={s.num}>{l.fresh}</td>
                </tr>
              );
            })}
            <tr className={t.total}>
              <td className={s.lead}>Total</td>
              <td className={s.num}>{view.total.paying}</td>
              <td className={s.num}>{view.total.trial}</td>
              <td className={s.num}>{view.total.comp}</td>
              <td className={s.num}>{view.total.free}</td>
              <td className={s.num}>{money(view.total.mrrCents / 100, cur)}</td>
              <td className={s.num}>{view.total.fresh}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className={s.note}>
        Trade: the plan&apos;s main tool, else the landing it signed up from, else the trades in its profile, else
        Unknown. Complimentary and admin grants are never Paying or MRR.
        {view.left > 0 && (
          <>
            {" "}
            Not counted: {view.left} test, QA or team subscription{view.left === 1 ? "" : "s"} ({view.leftPaying} paying,{" "}
            {money(view.leftMrr / 100, cur)} MRR).
          </>
        )}{" "}
        {matches ? "Reconciles with the figures above" : "Does not reconcile with the figures above"} (Paying there
        = Paying + billed trials).
      </div>
    </div>
  );
}
