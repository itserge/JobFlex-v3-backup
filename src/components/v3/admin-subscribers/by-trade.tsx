"use client";
// ADMIN → SUBSCRIBERS → BY TRADE (2026-11-25). One row per trade (lib/subscriberTrade decides a company's trade; the
// trades are lib/tradeTypes' list, so a new one shows up by itself), the money through the page's own computeMetrics
// — never a second MRR. Every column of a row is one part of its Total: Paying + Trial + Past due + Complimentary +
// Free = Total. A tap on a row narrows "All subscriptions" below to that trade (with the same filters); the filters,
// the sort and the pick live in the address.
import { useEffect, useMemo, useRef } from "react";
import { useSearchParams } from "next/navigation";
import s from "@/components/v3/admin-overview/admin-shared.module.css";
import so from "./subscriber-sort.module.css";
import { computeMetrics, type BillingFacts } from "./billing-metrics";
import { TRADE_NAMES, TRADE_RULE_LABEL, type TradeRule } from "@/lib/subscriberTradeShared";
import t from "./by-trade.module.css";

/** What the server adds to a subscription row for this block (app/(admin)/admin/subscribers/page). */
export type TradeFields = {
  /** null = not counted (test, QA, team, deleted). */
  trade: string | null;
  tradeRule: TradeRule | null;
  /** What the rules alone give — shown beside a hand-set trade. */
  tradeAuto: string | null;
  tradeSetBy: string | null;
  fromAd: boolean;
};
export type TradeRow = BillingFacts &
  TradeFields & { id: string; createdAt: string; orgName: string; ownerEmail: string | null; planName: string; organizationId: string | null };

// ── money: always with cents, one format for the whole page ─────────────────
export function mrrText(cents: number, currency: string): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase(), minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cents / 100);
}

// ── the address ──────────────────────────────────────────────────────────────
export type PlanKind = "new" | "classic" | "custom";
export type SourceKind = "ad" | "none";
export type RuleKind = Exclude<TradeRule, "unknown">;
type SortKey = "trade" | "total" | "share" | "paying" | "trial" | "pastDue" | "comp" | "free" | "mrr" | "fresh";
export type TradeQuery = {
  trade: string;
  days: 7 | 30 | 90;
  plan: PlanKind | "";
  source: SourceKind | "";
  rule: RuleKind | "";
  sort: SortKey;
  dir: "asc" | "desc";
  empty: boolean;
};
const SORT_KEYS: readonly SortKey[] = ["trade", "total", "share", "paying", "trial", "pastDue", "comp", "free", "mrr", "fresh"];
const PARAM = { trade: "trade", days: "tnew", plan: "tplan", source: "tsrc", rule: "trule", sort: "tsort", dir: "tdir", empty: "tempty" } as const;
const pick = <T extends string>(v: string | null, ok: readonly T[]): T | "" => (v && (ok as readonly string[]).includes(v) ? (v as T) : "");

export function readTradeQuery(sp: URLSearchParams | null): TradeQuery {
  const g = (k: string) => sp?.get(k) ?? null;
  const days = Number(g(PARAM.days));
  return {
    trade: TRADE_NAMES.includes(g(PARAM.trade) ?? "") ? g(PARAM.trade)! : "",
    days: days === 7 || days === 90 ? days : 30,
    plan: pick(g(PARAM.plan), ["new", "classic", "custom"] as const),
    source: pick(g(PARAM.source), ["ad", "none"] as const),
    rule: pick(g(PARAM.rule), ["manual", "tool", "landing", "profile", "usage"] as const),
    sort: (pick(g(PARAM.sort), SORT_KEYS) || "mrr") as SortKey,
    dir: g(PARAM.dir) === "asc" ? "asc" : "desc",
    empty: g(PARAM.empty) === "1",
  };
}

/** Writes the pick into the address without a navigation (null state: Next then syncs useSearchParams). */
export function writeTradeQuery(patch: Partial<TradeQuery>) {
  const url = new URL(window.location.href);
  const now = readTradeQuery(url.searchParams);
  const next = { ...now, ...patch };
  const set = (k: string, v: string | null) => (v ? url.searchParams.set(k, v) : url.searchParams.delete(k));
  set(PARAM.trade, next.trade || null);
  set(PARAM.days, next.days === 30 ? null : String(next.days));
  set(PARAM.plan, next.plan || null);
  set(PARAM.source, next.source || null);
  set(PARAM.rule, next.rule || null);
  set(PARAM.sort, next.sort === "mrr" ? null : next.sort);
  set(PARAM.dir, next.dir === "desc" ? null : next.dir);
  set(PARAM.empty, next.empty ? "1" : null);
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
}

export function useTradeQuery(): TradeQuery {
  const sp = useSearchParams();
  return useMemo(() => readTradeQuery(sp as unknown as URLSearchParams), [sp]);
}

export function planKindOf(plan: string): PlanKind {
  if (/^tools-/i.test(plan)) return "new";
  if (plan.toUpperCase() === "CUSTOM") return "custom";
  return "classic";
}

/** The block's own filters (not the New period): the list below applies the same ones with a trade picked. */
export function matchesTradeFilters(r: TradeRow, q: Pick<TradeQuery, "plan" | "source" | "rule">): boolean {
  if (q.plan && planKindOf(r.plan) !== q.plan) return false;
  if (q.source === "ad" && !r.fromAd) return false;
  if (q.source === "none" && r.fromAd) return false;
  if (q.rule && r.tradeRule !== q.rule) return false;
  return true;
}

// ── the columns ──────────────────────────────────────────────────────────────
const DAY = 86_400_000;
const isComp = (r: BillingFacts) => r.comped || r.plan.toUpperCase() === "COMPLIMENTARY";
type Bucket = "paying" | "trial" | "pastDue" | "comp" | "free";
/** Each subscription lands in exactly one column, so a row's columns add up to its Total. */
function bucketOf(r: BillingFacts): Bucket {
  if (isComp(r)) return "comp";
  if (r.status === "FREE") return "free";
  if (r.status === "TRIALING") return "trial";
  if (r.status === "ACTIVE" && r.paid) return "paying";
  return "pastDue";
}

type Line = { name: string; total: number; paying: number; trial: number; pastDue: number; comp: number; free: number; mrrCents: number; fresh: number; share: number | null };

const sortVal = (l: Line, k: Exclude<SortKey, "trade">): number => (k === "mrr" ? l.mrrCents : k === "share" ? (l.share ?? -1) : l[k]);

function lineOf(name: string, rows: readonly TradeRow[], currency: string, since: number): Omit<Line, "share"> {
  const n: Record<Bucket, number> = { paying: 0, trial: 0, pastDue: 0, comp: 0, free: 0 };
  for (const r of rows) n[bucketOf(r)]++;
  return { name, total: rows.length, ...n, mrrCents: computeMetrics(rows, currency).mrrCents, fresh: rows.filter((r) => Date.parse(r.createdAt) >= since).length };
}

const COLS: ReadonlyArray<{ key: SortKey; label: string; title?: string; num: boolean }> = [
  { key: "trade", label: "Trade", num: false },
  { key: "total", label: "Total", title: "Every subscription of the trade = the five columns after Share", num: true },
  { key: "share", label: "Share", title: "Share of all Paying in this table", num: true },
  { key: "paying", label: "Paying", title: "Active and billed", num: true },
  { key: "trial", label: "Trial", num: true },
  { key: "pastDue", label: "Past due", title: "Past due · unpaid · incomplete · paused", num: true },
  { key: "comp", label: "Comp.", title: "Complimentary plan and admin grants — never Paying or MRR", num: true },
  { key: "free", label: "Free", num: true },
  { key: "mrr", label: "MRR", num: true },
  { key: "fresh", label: "New", num: true },
];

const csvCell = (v: string | number) => {
  const x = String(v);
  return /[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x;
};
function download(name: string, lines: Array<Array<string | number>>) {
  const blob = new Blob(["﻿" + lines.map((l) => l.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function ByTrade({
  rows,
  currency,
  pagePaying,
  pageMrrCents,
}: {
  rows: readonly TradeRow[];
  currency: string;
  pagePaying: number;
  pageMrrCents: number;
}) {
  const q = useTradeQuery();
  // The head sticks under the shell's sticky top bar: its height is measured, never guessed.
  const cardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const card = cardRef.current;
    const bar = card?.closest(".main")?.querySelector<HTMLElement>(".topbar");
    if (!card || !bar) return;
    const put = () => card.style.setProperty("--by-trade-stick", `${bar.offsetHeight}px`);
    put();
    const ro = new ResizeObserver(put);
    ro.observe(bar);
    return () => ro.disconnect();
  }, []);
  const filtersOn = Boolean(q.plan || q.source || q.rule);

  const view = useMemo(() => {
    const since = Date.now() - q.days * DAY;
    const counted = rows.filter((r) => r.trade !== null);
    const shown = counted.filter((r) => matchesTradeFilters(r, q));
    const byName = new Map<string, TradeRow[]>();
    for (const r of shown) byName.set(r.trade!, [...(byName.get(r.trade!) ?? []), r]);
    const totalLine = lineOf("Total", shown, currency, since);
    const names = TRADE_NAMES.filter((n) => q.empty || byName.has(n) || n === q.trade);
    const lines: Line[] = names.map((name) => {
      const l = lineOf(name, byName.get(name) ?? [], currency, since);
      return { ...l, share: totalLine.paying ? l.paying / totalLine.paying : null };
    });
    const sign = q.dir === "asc" ? 1 : -1;
    lines.sort((a, b) => {
      if (a.name === "Unknown" || b.name === "Unknown") return a.name === "Unknown" ? 1 : -1;
      const d = q.sort === "trade" ? a.name.localeCompare(b.name) : sortVal(a, q.sort) - sortVal(b, q.sort);
      return d * sign || b.total - a.total || a.name.localeCompare(b.name);
    });
    const left = rows.filter((r) => r.trade === null);
    const leftM = computeMetrics(left, currency);
    const countedM = computeMetrics(counted, currency);
    return {
      lines,
      total: { ...totalLine, share: totalLine.paying ? 1 : null } as Line,
      shown,
      left: left.length,
      leftPaying: leftM.payingCount,
      leftMrr: leftM.mrrCents,
      reconciles: countedM.payingCount + leftM.payingCount === pagePaying && countedM.mrrCents + leftM.mrrCents === pageMrrCents,
    };
  }, [rows, currency, q, pagePaying, pageMrrCents]);

  const cell = (l: Line, key: SortKey): string => {
    if (key === "trade") return l.name;
    if (key === "mrr") return mrrText(l.mrrCents, currency);
    if (key === "share") return l.share === null ? "—" : `${Math.round(l.share * 1000) / 10}%`;
    return String(l[key]);
  };
  const isZero = (l: Line, key: SortKey) => key !== "trade" && (key === "mrr" ? l.mrrCents === 0 : key === "share" ? !l.share : l[key] === 0);
  const label = (key: SortKey) => (key === "fresh" ? `New · ${q.days}d` : COLS.find((c) => c.key === key)!.label);

  const exportTable = () =>
    download(`by-trade-${new Date().toISOString().slice(0, 10)}.csv`, [
      COLS.map((c) => label(c.key)),
      ...view.lines.map((l) => COLS.map((c) => cell(l, c.key))),
      COLS.map((c) => cell(view.total, c.key)),
    ]);
  const exportCompanies = () => {
    const list = view.shown.filter((r) => !q.trade || r.trade === q.trade);
    download(`by-trade-${(q.trade || "all").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-companies.csv`, [
      ["Company", "Owner email", "Trade", "How decided", "Plan", "Status", "Column", "Monthly", "Started"],
      ...list.map((r) => [
        r.orgName,
        r.ownerEmail ?? "",
        r.trade ?? "",
        r.tradeRule ? TRADE_RULE_LABEL[r.tradeRule] : "",
        r.planName,
        r.status,
        COLS.find((c) => c.key === bucketOf(r))!.label,
        mrrText(r.amountCents, currency),
        r.createdAt.slice(0, 10),
      ]),
    ]);
  };

  const onSort = (key: SortKey) =>
    writeTradeQuery(q.sort === key ? { dir: q.dir === "desc" ? "asc" : "desc" } : { sort: key, dir: key === "trade" ? "asc" : "desc" });
  const onPick = (name: string) => {
    const next = q.trade === name ? "" : name;
    writeTradeQuery({ trade: next });
    if (next) requestAnimationFrame(() => document.querySelector("[data-all-subs]")?.scrollIntoView({ block: "start", behavior: "smooth" }));
  };

  return (
    <div ref={cardRef} className={`card ${t.card}`} data-by-trade>
      <div className="card-head">
        <div className="card-titles">
          <div className="card-title">By trade</div>
        </div>
        <div className={t.headActs}>
          <span className={s.count}>
            {view.total.total} subscription{view.total.total === 1 ? "" : "s"}
          </span>
          <button type="button" className="btn btn-ghost" data-press data-export="table" onClick={exportTable}>
            Export CSV
          </button>
          <button type="button" className="btn btn-ghost" data-press data-export="companies" onClick={exportCompanies}>
            {q.trade ? `${q.trade} companies` : "All companies"} CSV
          </button>
        </div>
      </div>

      <div className={`${s.filters} ${t.filters}`}>
        <Sel label="New in" value={String(q.days)} onChange={(v) => writeTradeQuery({ days: Number(v) as TradeQuery["days"] })} options={[["7", "New · 7 days"], ["30", "New · 30 days"], ["90", "New · 90 days"]]} keepFull />
        <Sel label="Plan type" value={q.plan} onChange={(v) => writeTradeQuery({ plan: v as PlanKind | "" })} options={[["", "Any plan type"], ["new", "New plans (Base + Tools)"], ["classic", "Classic plans"], ["custom", "Custom"]]} />
        <Sel label="Source" value={q.source} onChange={(v) => writeTradeQuery({ source: v as SourceKind | "" })} options={[["", "Any source"], ["ad", "Came from an ad"], ["none", "Not from an ad"]]} />
        <Sel
          label="How the trade was decided"
          value={q.rule}
          onChange={(v) => writeTradeQuery({ rule: v as RuleKind | "" })}
          options={[["", "Any rule"], ["tool", "Plan's main tool"], ["landing", "Sign-up landing"], ["profile", "Profile trades"], ["usage", "Most-used estimator"], ["manual", "Set by admin"]]}
        />
        <button type="button" className={t.toggle} aria-pressed={q.empty} data-show-empty onClick={() => writeTradeQuery({ empty: !q.empty })}>
          <span className={t.box} aria-hidden="true" />
          Show empty
        </button>
        {(filtersOn || q.days !== 30 || q.empty || q.trade || q.sort !== "mrr" || q.dir !== "desc") && (
          <button
            type="button"
            className={s.reset}
            data-press
            data-trade-reset
            onClick={() => writeTradeQuery({ trade: "", days: 30, plan: "", source: "", rule: "", sort: "mrr", dir: "desc", empty: false })}
          >
            Reset
          </button>
        )}
      </div>

      <table className={`${s.tbl} ${t.tbl}`}>
        <thead>
          <tr>
            {COLS.map((c) => {
              const dir = q.sort === c.key ? q.dir : null;
              return (
                <th key={c.key} className={c.num ? s.num : undefined} data-col={c.key} aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined} title={c.title}>
                  <button type="button" className={so.sortBtn} data-active={dir ? "" : undefined} data-trade-sort={c.key} onClick={() => onSort(c.key)}>
                    {label(c.key)}
                    {dir && (
                      <svg className={so.sortIc} data-dir={dir} aria-hidden="true">
                        <use href="#i-chev" />
                      </svg>
                    )}
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {view.lines.map((l) => {
            const on = q.trade === l.name;
            return (
              <tr
                key={l.name}
                className={`${s.rowBtn} ${t.row} ${on ? `${s.open} ${t.picked}` : ""}`}
                data-trade-row={l.name}
                tabIndex={0}
                role="button"
                aria-pressed={on}
                onClick={() => onPick(l.name)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onPick(l.name);
                  }
                }}
              >
                {COLS.map((c) => (
                  <Cell key={c.key} line={l} col={c} text={cell(l, c.key)} zero={isZero(l, c.key)} />
                ))}
              </tr>
            );
          })}
          <tr className={t.total} data-trade-total>
            {COLS.map((c) => (
              <Cell key={c.key} line={view.total} col={c} text={cell(view.total, c.key)} zero={isZero(view.total, c.key)} />
            ))}
          </tr>
        </tbody>
      </table>

      <div className={`${s.note} ${t.note}`}>
        Trade: set by admin → plan&apos;s main tool → sign-up landing → profile → most-used estimator → Unknown.
        {view.left > 0 && ` Not counted: ${view.left} test, QA or team (${view.leftPaying} paying, ${mrrText(view.leftMrr, currency)}).`}
        {!filtersOn && (view.reconciles ? " Reconciles with the figures above (their Paying includes billed trials)." : " Does not reconcile with the figures above.")}
      </div>
    </div>
  );
}

function Cell({ line, col, text, zero }: { line: Line; col: (typeof COLS)[number]; text: string; zero: boolean }) {
  const lbl = col.key === "fresh" ? "New" : col.label;
  if (col.key === "trade") return <td className={s.lead} data-l={lbl}>{text}</td>;
  if (col.key === "share") {
    return (
      <td className={`${s.num} ${t.shareTd}`} data-l={lbl}>
        <span className={zero ? t.zero : undefined}>{text}</span>
        <span className={t.bar} aria-hidden="true">
          <span className={t.fill} style={{ width: `${Math.round((line.share ?? 0) * 100)}%` }} />
        </span>
      </td>
    );
  }
  return (
    <td className={s.num} data-l={lbl}>
      <span className={zero ? t.zero : undefined}>{text}</span>
    </td>
  );
}

function Sel({ label, value, onChange, options, keepFull }: { label: string; value: string; onChange: (v: string) => void; options: Array<[string, string]>; keepFull?: boolean }) {
  return (
    <span className={`bp-sel bp-sel--admin ${s.fSel}`}>
      <select className="bp-sel-in" value={value} data-empty={value || keepFull ? undefined : "1"} onChange={(e) => onChange(e.target.value)} aria-label={label} data-trade-filter={label}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </span>
  );
}
