"use client";

// ADVERTISING — OVERVIEW, COMPARE, CHECKS (2026-11-17, multi-account plan part 6; owner's brief §8 unified company-wide
// statistics, §9 campaign comparison, §15 tracking diagnostics). Read from lib/ads/productTraffic and lib/ads/diagnostics;
// every figure says whether it is Meta's or JobFlex's. Styles: ./ad-accounts.css + ./product-traffic.css + ./ads-map.css.

import { useMemo, useState } from "react";
import Link from "next/link";
import type { Route } from "next";
import type { ProductTraffic } from "@/lib/ads/productTraffic";
import type { Diagnostics } from "@/lib/ads/diagnostics";
import "./ad-accounts.css";
import "./product-traffic.css";
import "./ads-map.css";

const usd = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: cents >= 100_000 ? 0 : 2 }).format(cents / 100);
const usd0 = (dollars: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(dollars);
const n = (v: number | null) => (v === null ? "—" : v.toLocaleString("en-US"));
const pct = (a: number, b: number) => (!b ? "—" : `${((a / b) * 100).toFixed(a / b < 0.1 ? 1 : 0)}%`);
const per = (cents: number, count: number) => (count ? usd(Math.round(cents / count)) : "—");
const RANGE_WORDS: Record<string, string> = { "7": "7 days", "30": "30 days", "90": "90 days", all: "Since Sep 30" };
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "never");

function Ranges({ range, base }: { range: ProductTraffic["range"]; base: string }) {
  return (
    <div className="pt-ranges" role="group" aria-label="Dates">
      {Object.keys(RANGE_WORDS).map((k) => (
        <Link key={k} href={`${base}?range=${k}` as Route} className="pt-range" aria-current={range.key === k ? "true" : undefined}>{RANGE_WORDS[k]}</Link>
      ))}
      <span className="ads-hint">{range.from} – {range.to} · the same dates for every row</span>
    </div>
  );
}
function Tile({ label, value, sub, from }: { label: string; value: string; sub?: string; from: "Meta" | "JobFlex" | "Stripe" }) {
  return (
    <div className="pt-tile" data-from={from}>
      <span className="pt-tile-l">{label}</span>
      <strong className="pt-tile-v">{value}</strong>
      <span className="pt-tile-s">{sub ? `${sub} · ` : ""}{from}</span>
    </div>
  );
}
const NAV: Array<[string, string]> = [
  ["/admin/advertising", "Overview"], ["/admin/advertising/accounts", "Meta accounts"], ["/admin/traffic/products", "Traffic by product"],
  ["/admin/advertising/map", "Ads map"], ["/admin/advertising/compare", "Compare campaigns"], ["/admin/advertising/checks", "Tracking checks"],
  ["/admin/advertising/library", "Ad library"],
];
export function AdsNav({ active }: { active: string }) {
  return (
    <nav className="pt-tabs" aria-label="Advertising">
      {NAV.map(([href, label]) => <Link key={href} href={href as Route} className="pt-tab" aria-current={active === href ? "page" : undefined}>{label}</Link>)}
    </nav>
  );
}

/* ── overview ──────────────────────────────────────────────────────────────── */

export function AdsOverview({ data, health }: { data: ProductTraffic; health: Diagnostics }) {
  const t = data.total;
  const problems = health.checks.filter((c) => c.level !== "ok");
  const existing = data.company ? Math.max(0, data.company.mrr - t.funnel.newMrr) : null;
  return (
    <div className="jf-ads" data-ads-overview>
      <div className="page-head"><div><div className="kicker">Advertising</div><h1 className="page-title">Overview</h1></div></div>
      <AdsNav active="/admin/advertising" />
      <p className="ads-lead">Every Meta account and every product together. Each company is counted once — under the ad that first brought it — whatever it uses later.</p>
      <Ranges range={data.range} base="/admin/advertising" />

      <section className="ads-step" data-company>
        <h2 className="ads-h">The company</h2>
        <div className="pt-tiles">
          <Tile label="Company MRR now" value={data.company ? usd0(data.company.mrr) : "—"} sub={data.company?.asOf ? `as of ${when(data.company.asOf)}` : "no saved Revenue read"} from="Stripe" />
          <Tile label="Paying customers now" value={data.company ? n(data.company.paying) : "—"} from="Stripe" />
          <Tile label="New MRR in these dates" value={usd0(t.funnel.newMrr)} sub="from sign-ups in the range, paying now" from="JobFlex" />
          <Tile label="MRR from earlier customers" value={existing === null ? "—" : usd0(existing)} sub="company MRR − new MRR" from="JobFlex" />
        </div>
      </section>

      <section className="ads-step" data-totals>
        <h2 className="ads-h">All ads together</h2>
        <div className="pt-tiles">
          <Tile label="Spent on ads" value={usd(t.money.spendCents)} sub="every connected account" from="Meta" />
          <Tile label="Clicks" value={n(t.money.clicks)} sub={`CTR ${pct(t.money.clicks, t.money.impressions)}`} from="Meta" />
          <Tile label="Website visitors" value={n(t.funnel.visitors)} sub="each person once" from="JobFlex" />
          <Tile label="Sign-ups" value={n(t.funnel.signups)} sub={t.funnel.visitors ? `${pct(t.funnel.signups, t.funnel.visitors)} of visitors` : undefined} from="JobFlex" />
          <Tile label="Trials started" value={n(t.funnel.trials)} sub={`${pct(t.funnel.trials, t.funnel.signups)} of sign-ups`} from="JobFlex" />
          <Tile label="New paying customers" value={n(t.funnel.paying)} sub={`${pct(t.funnel.paying, t.funnel.trials)} of trials`} from="JobFlex" />
          <Tile label="Cost per paying customer" value={per(t.money.spendCents, t.funnel.paying)} sub="spend ÷ new paying" from="JobFlex" />
        </div>
      </section>

      <section className="ads-step" data-by-product>
        <h2 className="ads-h">By product</h2>
        <div className="ads-table-wrap">
          <table className="ads-table">
            <thead><tr><th>Product</th><th>Spent</th><th>Sign-ups</th><th>Paying</th><th>Per paying</th><th>New MRR</th></tr></thead>
            <tbody>
              {data.products.map((p) => (
                <tr key={p.key ?? "none"}>
                  <td><span className="ads-dot" style={{ background: p.color }} aria-hidden="true" />{" "}{p.key ? <Link href={`/admin/traffic/products/${p.key}?range=${data.range.key}` as Route}><b>{p.key ? `Traffic ${p.trafficNumber} · ` : ""}{p.name}</b></Link> : <b>{p.name}</b>}</td>
                  <td>{usd(p.money.spendCents)}</td><td>{p.funnel.signups}</td><td>{p.funnel.paying}</td><td>{per(p.money.spendCents, p.funnel.paying)}</td><td>{usd0(p.funnel.newMrr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="ads-step" data-health>
        <h2 className="ads-h">Tracking · {problems.length ? `${problems.length} to look at` : "all fine"}</h2>
        <ul className="am-list">
          {(problems.length ? problems : health.checks).slice(0, 5).map((c, i) => <li key={i}><span className={`ads-state is-${c.level === "ok" ? "ok" : c.level === "bad" ? "bad" : "wait"}`} />{c.text}</li>)}
        </ul>
        <Link href={"/admin/advertising/checks" as Route} className="ads-link">All tracking checks</Link>
      </section>
    </div>
  );
}

/* ── compare ───────────────────────────────────────────────────────────────── */

type By = "product" | "account" | "campaign";
interface Row { id: string; label: string; sub: string; color: string; spend: number; impressions: number; reach: number; clicks: number; signups: number; trials: number; paying: number; newMrr: number }
type SortKey = "spend" | "impressions" | "reach" | "clicks" | "ctr" | "cpc" | "signups" | "cps" | "trials" | "t2p" | "paying" | "cac" | "newMrr";
const COLS: Array<[SortKey, string, "Meta" | "JobFlex"]> = [
  ["spend", "Spent", "Meta"], ["impressions", "Impressions", "Meta"], ["reach", "Reach", "Meta"], ["clicks", "Clicks", "Meta"], ["ctr", "CTR", "Meta"], ["cpc", "Cost per click", "Meta"],
  ["signups", "Sign-ups", "JobFlex"], ["cps", "Per sign-up", "JobFlex"], ["trials", "Trials", "JobFlex"], ["t2p", "Trial → paid", "JobFlex"], ["paying", "Paying", "JobFlex"], ["cac", "Per paying", "JobFlex"], ["newMrr", "New MRR", "JobFlex"],
];
const valueOf = (r: Row, k: SortKey): number => {
  switch (k) {
    case "ctr": return r.impressions ? r.clicks / r.impressions : -1;
    case "cpc": return r.clicks ? r.spend / r.clicks : Infinity;
    case "cps": return r.signups ? r.spend / r.signups : Infinity;
    case "t2p": return r.trials ? r.paying / r.trials : -1;
    case "cac": return r.paying ? r.spend / r.paying : Infinity;
    default: return r[k];
  }
};
const cheaperIsBetter = new Set<SortKey>(["cpc", "cps", "cac"]);

export function CampaignCompare({ data }: { data: ProductTraffic }) {
  const [by, setBy] = useState<By>("campaign");
  const [sort, setSort] = useState<SortKey>("spend");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [onlyPicked, setOnlyPicked] = useState(false);
  const rows = useMemo<Row[]>(() => {
    const out = new Map<string, Row>();
    const put = (id: string, label: string, sub: string, color: string, c: { money: { spendCents: number; impressions: number; reach: number; clicks: number }; signups: number; trials: number; paying: number; newMrr: number }) => {
      const r = out.get(id) ?? { id, label, sub, color, spend: 0, impressions: 0, reach: 0, clicks: 0, signups: 0, trials: 0, paying: 0, newMrr: 0 };
      r.spend += c.money.spendCents; r.impressions += c.money.impressions; r.reach += c.money.reach; r.clicks += c.money.clicks;
      r.signups += c.signups; r.trials += c.trials; r.paying += c.paying; r.newMrr += c.newMrr;
      out.set(id, r);
    };
    for (const p of data.products) {
      if (by === "product") {
        put(p.key ?? "none", p.key ? `Traffic ${p.trafficNumber} · ${p.name}` : p.name, `${p.campaigns.length} campaigns`, p.color, { money: p.money, signups: p.funnel.signups, trials: p.funnel.trials, paying: p.funnel.paying, newMrr: p.funnel.newMrr });
        continue;
      }
      for (const c of p.campaigns) {
        if (by === "account") put(c.accountExternalId, c.accountName || `act_${c.accountExternalId}`, `act_${c.accountExternalId}`, p.color, c);
        else put(c.id, c.name || c.externalId, `${p.name} · act_${c.accountExternalId} · ${c.status ? c.status.toLowerCase().replace(/_/g, " ") : "—"}`, p.color, c);
      }
    }
    return [...out.values()];
  }, [data, by]);
  const shown = rows.filter((r) => !onlyPicked || picked.has(r.id)).sort((a, b) => {
    const x = valueOf(a, sort); const y = valueOf(b, sort);
    return cheaperIsBetter.has(sort) ? x - y : y - x;
  });
  const cell = (r: Row, k: SortKey) => {
    switch (k) {
      case "spend": return usd(r.spend);
      case "ctr": return pct(r.clicks, r.impressions);
      case "cpc": return per(r.spend, r.clicks);
      case "cps": return per(r.spend, r.signups);
      case "t2p": return pct(r.paying, r.trials);
      case "cac": return per(r.spend, r.paying);
      case "newMrr": return usd0(r.newMrr);
      default: return n(r[k]);
    }
  };
  return (
    <div className="jf-ads" data-compare>
      <div className="page-head"><div><div className="kicker">Advertising</div><h1 className="page-title">Compare campaigns</h1></div></div>
      <AdsNav active="/admin/advertising/compare" />
      <p className="ads-lead">Which ads bring the most paying JobFlex customers for the least — campaigns, accounts or products side by side, the same dates for all. Meta&apos;s columns are its report; JobFlex&apos;s count each company once under its first ad (Meta&apos;s own conversion count can differ).</p>
      <Ranges range={data.range} base="/admin/advertising/compare" />
      <div className="am-bar">
        <div className="am-group" role="group" aria-label="Compare by">
          {(["campaign", "account", "product"] as By[]).map((b) => <button key={b} type="button" className="pt-range" aria-pressed={by === b} data-by={b} onClick={() => { setBy(b); setPicked(new Set()); setOnlyPicked(false); }}>By {b}</button>)}
        </div>
        <label className="ads-radio"><input type="checkbox" checked={onlyPicked} onChange={(e) => setOnlyPicked(e.target.checked)} disabled={!picked.size} data-only-picked /> Only the ticked ({picked.size})</label>
      </div>
      <div className="ads-table-wrap">
        <table className="ads-table" data-compare-table>
          <thead>
            <tr>
              <th aria-label="Tick" /><th>{by === "campaign" ? "Campaign" : by === "account" ? "Ad account" : "Product"}</th>
              {COLS.map(([k, label, from]) => (
                <th key={k}><button type="button" className="ads-link" aria-pressed={sort === k} onClick={() => setSort(k)} data-sort={k}>{label}</button><small>{from}</small></th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} data-compare-row={r.id}>
                <td><input type="checkbox" aria-label={`Tick ${r.label}`} checked={picked.has(r.id)} onChange={() => { const p = new Set(picked); if (p.has(r.id)) p.delete(r.id); else p.add(r.id); setPicked(p); }} /></td>
                <td><span className="ads-dot" style={{ background: r.color }} aria-hidden="true" /> <b>{r.label}</b><small>{r.sub}</small></td>
                {COLS.map(([k]) => <td key={k} data-col={k}>{cell(r, k)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="ads-hint">Sorted by {COLS.find(([k]) => k === sort)?.[1].toLowerCase()} — costs cheapest first, everything else biggest first. Reach is added by campaign and day, so it can count a person twice.</p>
    </div>
  );
}

/* ── checks ────────────────────────────────────────────────────────────────── */

export function TrackingChecks({ d }: { d: Diagnostics }) {
  return (
    <div className="jf-ads" data-checks>
      <div className="page-head"><div><div className="kicker">Advertising</div><h1 className="page-title">Tracking checks</h1></div></div>
      <AdsNav active="/admin/advertising/checks" />
      <section className="ads-step">
        <h2 className="ads-h">What needs a look</h2>
        <ul className="am-list pt-checks">
          {d.checks.map((c, i) => (
            <li key={i} data-check={c.level}>
              <span className={`ads-state is-${c.level === "ok" ? "ok" : c.level === "bad" ? "bad" : "wait"}`} />
              <span>{c.text}{c.fix ? <small> — {c.fix}</small> : null}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="ads-step" data-account-health>
        <h2 className="ads-h">Accounts · {d.accounts.length}</h2>
        <div className="ads-table-wrap">
          <table className="ads-table">
            <thead><tr><th>Account</th><th>Meta</th><th>Last read</th><th>Failed (24 h)</th><th>Pixel</th><th>Server events</th><th>Map geography</th></tr></thead>
            <tbody>
              {d.accounts.map((a) => (
                <tr key={a.id}>
                  <td><b>{a.name || `act_${a.externalId}`}</b><small>{a.product ?? "no product"} · act_{a.externalId}{a.syncEnabled ? "" : " · paused"}</small></td>
                  <td>{a.status.toLowerCase().replace(/_/g, " ")}{a.statusDetail ? <small>{a.statusDetail}</small> : null}</td>
                  <td>{when(a.lastSyncAt)}{a.lastError ? <small className="ads-bad">{a.lastError}</small> : null}</td>
                  <td>{a.failedLastDay || ""}</td>
                  <td>{a.pixelId ?? "—"}<small>{a.pixelStatus.toLowerCase()}{a.pixelLastFiredAt ? ` · last event ${when(a.pixelLastFiredAt)}` : ""}</small></td>
                  <td>{a.capiEnabled ? "on" : "off"}<small>{a.capiLastAt ? `${a.capiLastEvent} ${when(a.capiLastAt)}${a.capiLastError ? ` — ${a.capiLastError}` : ""}` : ""}</small></td>
                  <td>{a.geoReadAt ? when(a.geoReadAt) : "not yet"}{a.geoError ? <small className="ads-bad">{a.geoError}</small> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="ads-step" data-attribution>
        <h2 className="ads-h">How the last {d.attribution.days} days&apos; sign-ups are known · {d.attribution.signups}</h2>
        <div className="pt-tiles">
          <Tile label="By their first ad" value={n(d.attribution.bySource["first-touch"] ?? 0)} from="JobFlex" />
          <Tile label="By their signup's tags" value={n(d.attribution.bySource["signup-tags"] ?? 0)} sub="no first-ad cookie" from="JobFlex" />
          <Tile label="Unknown" value={n(d.attribution.bySource.unknown ?? 0)} sub="no ad JobFlex can name" from="JobFlex" />
          <Tile label="Before first-ad tracking" value={n(d.attribution.bySource["before-tracking"] ?? 0)} sub="before Nov 17" from="JobFlex" />
          <Tile label="Meta ads without Meta's ids" value={n(d.attribution.metaWithoutIds)} sub="matched by name only" from="JobFlex" />
        </div>
        {d.attribution.unmatched.length ? (
          <>
            <h3 className="am-sub">Campaign names no read campaign has</h3>
            <ul className="am-list">{d.attribution.unmatched.map((u) => <li key={u.name}>{u.name} <b>{u.signups}</b></li>)}</ul>
          </>
        ) : null}
      </section>

      <section className="ads-step" data-events>
        <h2 className="ads-h">Server events sent · last {d.events.days} days</h2>
        <div className="pt-tiles">
          {["CompleteRegistration", "StartTrial", "Purchase"].map((e) => <Tile key={e} label={e} value={n(d.events.sent[e] ?? 0)} from="JobFlex" />)}
          <Tile label="Sign-ups whose Pixel has them on" value={n(d.events.eligibleSignups)} sub="the most CompleteRegistration can be" from="JobFlex" />
        </div>
        <p className="ads-hint">Sent only with the visitor&apos;s marketing consent, once per company, with the browser&apos;s event id so Meta counts each once. Browser events (PageView, Lead) are Meta&apos;s to count — Events Manager shows them per Pixel.</p>
      </section>
    </div>
  );
}
