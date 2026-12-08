"use client";

// ALL TRAFFIC — THE UNIFIED ADVERTISING MAP (2026-11-17, multi-account plan part 5; owner's brief §7). Every connected
// Meta account's campaigns on one US map, filtered in the browser from one read (lib/ads/adsMap): pick accounts,
// products, campaigns (several at once), the dates, and which geography — Meta's ad delivery (where the ads were
// shown, Meta's aggregate), JobFlex's website visitors (GeoIP), or the customers (their company address). A state is
// shaded by the product that leads there, in that product's colour, darker for more; a click opens what is in it.
// What has no place on the map (another country, Meta's "Unknown", a company with no state) is listed under it —
// never dropped — and every campaign is listed, with or without delivery or geography.
// The state shapes are the live map's own (public/maps/us-states.json). Styles: ./ad-accounts.css +
// ./product-traffic.css + ./ads-map.css.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { Route } from "next";
import type { AdsMapData } from "@/lib/ads/adsMap";
import { STATE_NAMES } from "@/lib/ads/shared";
import "./ad-accounts.css";
import "./product-traffic.css";
import "./ads-map.css";

type Layer = "meta" | "visitors" | "customers";
type Metric = "spend" | "impressions" | "clicks" | "visitors" | "signups" | "paying";
const METRICS: Record<Layer, Array<[Metric, string]>> = {
  meta: [["spend", "Spend"], ["impressions", "Impressions"], ["clicks", "Clicks"]],
  visitors: [["visitors", "Visitors"]],
  customers: [["signups", "Sign-ups"], ["paying", "Paying"]],
};
const LAYER_WORDS: Record<Layer, { name: string; note: string }> = {
  meta: { name: "Meta ad delivery", note: "Where the ads were shown, as Meta reports it by region — its aggregate, not anyone's exact place." },
  visitors: { name: "Website visitors", note: "Where JobFlex's visitors were, from the location their browser's address gives (PostHog GeoIP) — approximate." },
  customers: { name: "Customers", note: "The companies that signed up, by the state in their company address, under the ad that first brought them." },
};
const RANGE_WORDS: Record<string, string> = { "1": "Today", "7": "7 days", "30": "30 days", "90": "90 days", all: "Since Sep 30" };
const NONE = "__none";
const usd = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: cents >= 100_000 ? 0 : 2 }).format(cents / 100);
const fmt = (m: Metric, v: number) => (m === "spend" ? usd(v) : v.toLocaleString("en-US"));

interface Shape { r: string; n: string; d: string }
interface Box { x0: number; y0: number; x1: number; y1: number }
function boxOf(d: string): Box {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const m of d.matchAll(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g)) {
    const x = Number(m[1]); const y = Number(m[2]);
    if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
  }
  return b;
}
const MAINLAND_SKIP = new Set(["AK", "HI", "PR", "VI", "GU", "AS", "MP"]);

export function AdsMap({ data }: { data: AdsMapData }) {
  const [layer, setLayer] = useState<Layer>("meta");
  const [metric, setMetric] = useState<Metric>("spend");
  const [products, setProducts] = useState<Set<string>>(() => new Set([...data.products.map((p) => p.key), NONE]));
  const [accounts, setAccounts] = useState<Set<string>>(() => new Set(data.accounts.map((a) => a.id)));
  const [picked, setPicked] = useState<Set<string> | null>(null); // null = every campaign that passes the filters
  const [find, setFind] = useState("");
  const [state, setState] = useState<string | null>(null);
  const [shapes, setShapes] = useState<Shape[] | null>(null);
  const [mapError, setMapError] = useState(false);

  useEffect(() => {
    let live = true;
    fetch("/maps/us-states.json").then((r) => r.json()).then((m: { states: Shape[] }) => { if (live) setShapes(m.states); }).catch(() => { if (live) setMapError(true); });
    return () => { live = false; };
  }, []);

  const colorOf = useMemo(() => new Map<string, string>([...data.products.map((p) => [p.key, p.color] as [string, string]), [NONE, "#8A8F98"]]), [data.products]);
  const nameOf = useMemo(() => new Map<string, string>([...data.products.map((p) => [p.key, p.name] as [string, string]), [NONE, "No product's ad"]]), [data.products]);
  const pk = (k: string | null) => k ?? NONE;

  // The campaigns the filters leave, and the ones picked among them.
  const inScope = useMemo(() => data.campaigns.filter((c) => accounts.has(c.accountId) && products.has(pk(c.productKey))), [data.campaigns, accounts, products]);
  const chosen = useMemo(() => new Set((picked ? inScope.filter((c) => picked.has(c.id)) : inScope).map((c) => c.id)), [inScope, picked]);
  const campaignsNarrowed = picked !== null;

  // Every state's value per product for the layer and metric, and what stays off the map.
  const { byState, off } = useMemo(() => {
    const byState = new Map<string, Map<string, number>>();
    const off = new Map<string, number>();
    const add = (st: string | null, place: string, product: string, v: number) => {
      if (!v) return;
      if (st && STATE_NAMES[st]) {
        const m = byState.get(st) ?? new Map<string, number>();
        m.set(product, (m.get(product) ?? 0) + v);
        byState.set(st, m);
      } else off.set(place, (off.get(place) ?? 0) + v);
    };
    if (layer === "meta") {
      const productOf = new Map(data.campaigns.map((c) => [c.id, pk(c.productKey)]));
      for (const g of data.geo) {
        if (!chosen.has(g.campaignId)) continue;
        const v = metric === "spend" ? g.spendCents : metric === "impressions" ? g.impressions : g.clicks;
        add(g.state, g.region, productOf.get(g.campaignId) ?? NONE, v);
      }
    } else if (layer === "visitors") {
      for (const v of data.visitors) {
        if (!products.has(pk(v.productKey))) continue;
        if (campaignsNarrowed && (!v.campaignId || !chosen.has(v.campaignId))) continue;
        add(v.state, v.country ? (v.country === "US" ? "United States, no state" : v.country) : "No location", pk(v.productKey), v.visitors);
      }
    } else {
      for (const c of data.customers) {
        if (!products.has(pk(c.productKey))) continue;
        if (campaignsNarrowed && (!c.campaignId || !chosen.has(c.campaignId))) continue;
        if (metric === "paying" && !c.paying) continue;
        add(c.state, "No state in the address", pk(c.productKey), 1);
      }
    }
    return { byState, off };
  }, [layer, metric, data, chosen, products, campaignsNarrowed]);

  const totals = useMemo(() => {
    const t = new Map<string, number>();
    for (const m of byState.values()) for (const [p, v] of m) t.set(p, (t.get(p) ?? 0) + v);
    return t;
  }, [byState]);
  const max = Math.max(1, ...[...byState.values()].map((m) => [...m.values()].reduce((s, v) => s + v, 0)));
  const sumOf = (st: string) => [...(byState.get(st)?.values() ?? [])].reduce((s, v) => s + v, 0);
  const leader = (st: string) => [...(byState.get(st)?.entries() ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  // The map's frame: the lower 48 + DC; Alaska and Hawaii as insets at the bottom left.
  const frame = useMemo(() => {
    if (!shapes) return null;
    const boxes = new Map(shapes.map((s) => [s.r, boxOf(s.d)]));
    const main = shapes.filter((s) => !MAINLAND_SKIP.has(s.r)).map((s) => boxes.get(s.r)!);
    const b = { x0: Math.min(...main.map((x) => x.x0)), y0: Math.min(...main.map((x) => x.y0)), x1: Math.max(...main.map((x) => x.x1)), y1: Math.max(...main.map((x) => x.y1)) };
    const w = b.x1 - b.x0; const h = b.y1 - b.y0;
    const inset = (r: string, size: number, x: number, y: number) => {
      const bb = boxes.get(r);
      if (!bb) return "";
      const k = size / Math.max(bb.x1 - bb.x0, bb.y1 - bb.y0);
      return `translate(${x} ${y}) scale(${k}) translate(${-bb.x0} ${-bb.y0})`;
    };
    return { viewBox: `${b.x0 - 4} ${b.y0 - 4} ${w + 8} ${h + 8}`, ak: inset("AK", w * 0.16, b.x0 + 2, b.y1 - h * 0.2), hi: inset("HI", w * 0.07, b.x0 + w * 0.2, b.y1 - h * 0.09) };
  }, [shapes]);

  const toggle = <T,>(set: Set<T>, v: T, put: (s: Set<T>) => void) => { const n = new Set(set); if (n.has(v)) n.delete(v); else n.add(v); put(n); };
  const shown = inScope.filter((c) => !find || `${c.name} ${c.externalId}`.toLowerCase().includes(find.toLowerCase()));
  const sel = state ? byState.get(state) : null;

  return (
    <div className="jf-ads" data-ads-map>
      <div className="page-head">
        <div>
          <div className="kicker">Advertising · All traffic</div>
          <h1 className="page-title">The ads map</h1>
        </div>
      </div>
      <p className="ads-lead">Every connected Meta account&apos;s campaigns on one map. A state takes the colour of the product that leads there — darker for more. Click a state to see what is in it.</p>

      <div className="pt-ranges" role="group" aria-label="Dates">
        {Object.keys(RANGE_WORDS).map((k) => (
          <Link key={k} href={`/admin/advertising/map?range=${k}` as Route} className="pt-range" aria-current={data.range.key === k ? "true" : undefined}>{RANGE_WORDS[k]}</Link>
        ))}
        <span className="ads-hint">{data.range.from} – {data.range.to}</span>
      </div>

      <div className="am-bar">
        <div className="am-group" role="group" aria-label="Geography">
          {(Object.keys(LAYER_WORDS) as Layer[]).map((l) => (
            <button key={l} type="button" className="pt-range" aria-pressed={layer === l} data-layer={l} onClick={() => { setLayer(l); setMetric(METRICS[l][0][0]); }}>{LAYER_WORDS[l].name}</button>
          ))}
        </div>
        <div className="am-group" role="group" aria-label="Measure">
          {METRICS[layer].map(([m, w]) => <button key={m} type="button" className="pt-range" aria-pressed={metric === m} data-metric={m} onClick={() => setMetric(m)}>{w}</button>)}
        </div>
      </div>
      <p className="ads-hint" data-layer-note>{LAYER_WORDS[layer].note}</p>

      <div className="am-bar">
        <div className="am-group" role="group" aria-label="Products">
          {[...data.products.map((p) => p.key), NONE].map((k) => (
            <button key={k} type="button" className="am-chip" aria-pressed={products.has(k)} data-product-chip={k} onClick={() => toggle(products, k, setProducts)}>
              <span className="ads-dot" style={{ background: colorOf.get(k) }} aria-hidden="true" /> {nameOf.get(k)}
            </button>
          ))}
        </div>
        <div className="am-group" role="group" aria-label="Accounts">
          {data.accounts.map((a) => (
            <button key={a.id} type="button" className="am-chip" aria-pressed={accounts.has(a.id)} data-account-chip={a.externalId} onClick={() => toggle(accounts, a.id, setAccounts)} title={a.geoError ? `Geography: ${a.geoError}` : a.geoReadAt ? `Geography read ${new Date(a.geoReadAt).toLocaleString("en-US")}` : "Geography not read yet"}>
              {a.name || `act_${a.externalId}`}{a.productKey ? ` · ${nameOf.get(a.productKey) ?? a.productKey}` : ""}
            </button>
          ))}
        </div>
      </div>

      <div className="am-main">
        <div className="am-map" data-map>
          {mapError ? <p className="ads-error">The map&apos;s shapes didn&apos;t load.</p> : !frame || !shapes ? <p className="ads-empty">Drawing the map…</p> : (
            <svg viewBox={frame.viewBox} role="img" aria-label={`${LAYER_WORDS[layer].name} by state`}>
              {shapes.filter((s) => STATE_NAMES[s.r] || s.r === "DC").map((s) => {
                const v = sumOf(s.r);
                const lead = leader(s.r);
                const fill = v && lead ? colorOf.get(lead) ?? "#8A8F98" : "var(--paper-deep)";
                const op = v ? 0.25 + 0.75 * Math.sqrt(v / max) : 1;
                const t = s.r === "AK" ? frame.ak : s.r === "HI" ? frame.hi : undefined;
                return (
                  <path key={s.r} d={s.d} transform={t} fill={fill} fillOpacity={op} stroke="var(--ink)" strokeOpacity={state === s.r ? 1 : 0.35} strokeWidth={state === s.r ? 1.6 : 0.5} vectorEffect="non-scaling-stroke"
                    data-state={s.r} data-value={v} className="am-state" onClick={() => setState(state === s.r ? null : s.r)}>
                    <title>{`${s.n}: ${fmt(metric, v)}${lead && v ? ` — most ${nameOf.get(lead)}` : ""}`}</title>
                  </path>
                );
              })}
            </svg>
          )}
          <div className="am-legend" data-legend>
            {[...totals.entries()].sort((a, b) => b[1] - a[1]).map(([p, v]) => (
              <span key={p}><span className="ads-dot" style={{ background: colorOf.get(p) }} aria-hidden="true" /> {nameOf.get(p)} {fmt(metric, v)}</span>
            ))}
            {!totals.size ? <span className="ads-hint">Nothing on the map for these choices.</span> : null}
          </div>
        </div>

        <aside className="am-side" data-state-panel>
          {state ? (
            <>
              <h2 className="ads-h">{STATE_NAMES[state] ?? state} · {fmt(metric, sumOf(state))}</h2>
              {sel && sel.size ? (
                <ul className="am-list">
                  {[...sel.entries()].sort((a, b) => b[1] - a[1]).map(([p, v]) => (
                    <li key={p}><span className="ads-dot" style={{ background: colorOf.get(p) }} aria-hidden="true" /> {nameOf.get(p)} <b>{fmt(metric, v)}</b></li>
                  ))}
                </ul>
              ) : <p className="ads-empty">Nothing here for these choices.</p>}
              {layer === "meta" && sel ? (
                <>
                  <h3 className="am-sub">Campaigns here</h3>
                  <ul className="am-list">
                    {data.geo.filter((g) => g.state === state && chosen.has(g.campaignId)).map((g) => ({ g, c: data.campaigns.find((c) => c.id === g.campaignId) }))
                      .map(({ g, c }) => ({ name: c?.name || c?.externalId || "?", v: metric === "spend" ? g.spendCents : metric === "impressions" ? g.impressions : g.clicks, p: pk(c?.productKey ?? null) }))
                      .sort((a, b) => b.v - a.v).slice(0, 12)
                      .map((x, i) => <li key={i}><span className="ads-dot" style={{ background: colorOf.get(x.p) }} aria-hidden="true" /> {x.name} <b>{fmt(metric, x.v)}</b></li>)}
                  </ul>
                </>
              ) : null}
              <button type="button" className="ads-link" onClick={() => setState(null)}>Close</button>
            </>
          ) : <p className="ads-empty">Click a state.</p>}

          <h2 className="ads-h" data-off-map>Not on the map · {off.size}</h2>
          {off.size ? (
            <ul className="am-list">
              {[...off.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([place, v]) => <li key={place}>{place} <b>{fmt(metric, v)}</b></li>)}
            </ul>
          ) : <p className="ads-empty">Everything has a US state.</p>}
        </aside>
      </div>

      <section className="ads-step" data-campaign-list>
        <h2 className="ads-h">Campaigns · {chosen.size} of {inScope.length} shown{campaignsNarrowed ? " (picked)" : ""}</h2>
        <div className="am-bar">
          <input className="am-find" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a campaign" aria-label="Find a campaign" />
          <button type="button" className="ads-link" onClick={() => setPicked(null)} disabled={!campaignsNarrowed}>Show every campaign</button>
          <button type="button" className="ads-link" onClick={() => setPicked(new Set())}>Clear</button>
        </div>
        <div className="ads-table-wrap">
          <table className="ads-table">
            <thead><tr><th aria-label="On the map" /><th>Campaign</th><th>Product</th><th>Status</th><th>Spent</th><th>Sign-ups</th><th>Geography</th></tr></thead>
            <tbody>
              {shown.map((c) => (
                <tr key={c.id} data-campaign-row={c.externalId}>
                  <td><input type="checkbox" aria-label={`Show ${c.name}`} checked={chosen.has(c.id)} onChange={() => setPicked(toggledPick(picked, inScope.map((x) => x.id), c.id))} /></td>
                  <td><b>{c.name || "(no name)"}</b><small className="ads-mono">{c.externalId} · act_{c.accountExternalId}</small></td>
                  <td><span className="ads-dot" style={{ background: colorOf.get(pk(c.productKey)) }} aria-hidden="true" /> {nameOf.get(pk(c.productKey))}</td>
                  <td>{c.status ? c.status.charAt(0) + c.status.slice(1).toLowerCase().replace(/_/g, " ") : "—"}</td>
                  <td>{usd(c.spendCents)}</td>
                  <td>{c.signups || ""}</td>
                  <td>{c.hasGeo ? "By state" : <span className="ads-hint" data-no-geo>None from Meta — not on the map</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="ads-hint">Every campaign of the chosen accounts and products is listed — running, paused, archived, with nothing spent, or with no geography from Meta. Untick one to take it off the map.</p>
      </section>
    </div>
  );
}

/** Picking from "every campaign": the first untick keeps all the others; later ticks and unticks change one. */
function toggledPick(picked: Set<string> | null, all: string[], id: string): Set<string> {
  const n = new Set(picked ?? all);
  if (n.has(id)) n.delete(id); else n.add(id);
  return n;
}
