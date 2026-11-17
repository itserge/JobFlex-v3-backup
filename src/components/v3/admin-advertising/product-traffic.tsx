"use client";

// TRAFFIC BY PRODUCT (2026-11-17, multi-account plan part 4) — /admin/traffic/products (every product side by side)
// and /admin/traffic/products/<key> (one product: Traffic 1 Deck Studio, 2 HVAC…). One component for all of them —
// the products come from the database (lib/ads/productTraffic), so a product added in Meta accounts has its page with
// no code. Each figure says where it is from: Meta (its report) or JobFlex (our database, each company counted once
// under its FIRST ad). Styles: ./ad-accounts.css + ./product-traffic.css (`.jf-ads` root).

import { useState, useTransition } from "react";
import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { correctFirstAd } from "@/actions/adAccounts";
import type { CustomerRow, LiveRow, ProductBlock, ProductTraffic } from "@/lib/ads/productTraffic";
import "./ad-accounts.css";
import "./product-traffic.css";

const usd = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: cents >= 100_000 ? 0 : 2 }).format(cents / 100);
const usd0 = (dollars: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(dollars);
const n = (v: number | null) => (v === null ? "—" : v.toLocaleString("en-US"));
const pct = (a: number | null, b: number | null) => (a === null || b === null || !b ? "—" : `${((a / b) * 100).toFixed(a / b < 0.1 ? 1 : 0)}%`);
const per = (cents: number, count: number) => (count ? usd(Math.round(cents / count)) : "—");
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const RANGE_WORDS: Record<string, string> = { "7": "7 days", "30": "30 days", "90": "90 days", all: "Since Sep 30" };
const SOURCE_WORDS: Record<CustomerRow["source"], string> = { "first-touch": "First ad", "signup-tags": "Signup tags", unknown: "Unknown", "before-tracking": "Before first-ad tracking" };

export function ProductTabs({ data, active }: { data: ProductTraffic; active: string | null }) {
  const q = `?range=${data.range.key}`;
  return (
    <nav className="pt-tabs" aria-label="Traffic">
      <Link href={"/admin/traffic" as Route} className="pt-tab">All traffic</Link>
      <Link href={`/admin/traffic/products${q}` as Route} className="pt-tab" aria-current={active === null ? "page" : undefined}>By product</Link>
      {data.products.filter((p) => p.key).map((p) => (
        <Link key={p.key} href={`/admin/traffic/products/${p.key}${q}` as Route} className="pt-tab" aria-current={active === p.key ? "page" : undefined} data-tab={p.key}>
          <span className="ads-dot" style={{ background: p.color }} aria-hidden="true" /> Traffic {p.trafficNumber} · {p.name}
        </Link>
      ))}
    </nav>
  );
}

function Ranges({ data, base }: { data: ProductTraffic; base: string }) {
  return (
    <div className="pt-ranges" role="group" aria-label="Dates">
      {Object.keys(RANGE_WORDS).map((k) => (
        <Link key={k} href={`${base}?range=${k}` as Route} className="pt-range" aria-current={data.range.key === k ? "true" : undefined}>{RANGE_WORDS[k]}</Link>
      ))}
      <span className="ads-hint">{data.range.from} – {data.range.to} · Pacific time</span>
    </div>
  );
}

function Tile({ label, value, sub, from }: { label: string; value: string; sub?: string; from: "Meta" | "JobFlex" }) {
  return (
    <div className="pt-tile" data-from={from}>
      <span className="pt-tile-l">{label}</span>
      <strong className="pt-tile-v">{value}</strong>
      <span className="pt-tile-s">{sub ? `${sub} · ` : ""}{from}</span>
    </div>
  );
}

function Tiles({ b, visitorsError }: { b: Pick<ProductBlock, "money" | "funnel">; visitorsError: string | null }) {
  const m = b.money;
  const f = b.funnel;
  return (
    <>
      <div className="pt-tiles" data-meta-tiles>
        <Tile label="Spent on ads" value={usd(m.spendCents)} from="Meta" />
        <Tile label="Impressions" value={n(m.impressions)} from="Meta" />
        <Tile label="Reach" value={n(m.reach)} sub="added by campaign and day" from="Meta" />
        <Tile label="Clicks" value={n(m.clicks)} sub={`${n(m.linkClicks)} link clicks`} from="Meta" />
        <Tile label="Click-through" value={pct(m.clicks, m.impressions)} from="Meta" />
        <Tile label="Cost per click" value={per(m.spendCents, m.clicks)} from="Meta" />
      </div>
      <div className="pt-tiles" data-jobflex-tiles>
        <Tile label="Website visitors" value={n(f.visitors)} sub={f.visitorsFromAds === null ? (visitorsError ?? "PostHog") : `${n(f.visitorsFromAds)} from ads`} from="JobFlex" />
        <Tile label="Sign-ups" value={n(f.signups)} sub={`${pct(f.signups, f.visitors)} of visitors`} from="JobFlex" />
        <Tile label="Trials started" value={n(f.trials)} sub={`${pct(f.trials, f.signups)} of sign-ups`} from="JobFlex" />
        <Tile label="Paying now" value={n(f.paying)} sub={`${pct(f.paying, f.trials)} of trials`} from="JobFlex" />
        <Tile label="Cost per sign-up" value={per(m.spendCents, f.signups)} sub="Meta spend ÷ sign-ups" from="JobFlex" />
        <Tile label="Cost per paying customer" value={per(m.spendCents, f.paying)} sub="Meta spend ÷ paying" from="JobFlex" />
        <Tile label="New MRR" value={usd0(f.newMrr)} sub="of these sign-ups, paying now" from="JobFlex" />
      </div>
    </>
  );
}

/* ── every product ─────────────────────────────────────────────────────────── */

export function ProductsOverview({ data }: { data: ProductTraffic }) {
  return (
    <div className="jf-ads" data-products-overview>
      <div className="page-head">
        <div>
          <div className="kicker">Advertising</div>
          <h1 className="page-title">Traffic by product</h1>
        </div>
      </div>
      <ProductTabs data={data} active={null} />
      <p className="ads-lead">Each company counted once, under the product of the ad that first brought it — whatever it uses later. Spend and clicks are Meta&apos;s; visitors, sign-ups, trials and paying are JobFlex&apos;s own.</p>
      <Ranges data={data} base="/admin/traffic/products" />
      {!data.ready ? <p className="ads-error">The advertising tables aren&apos;t in this database yet.</p> : null}
      <section className="ads-step">
        <h2 className="ads-h">All products together</h2>
        <Tiles b={data.total} visitorsError={data.visitorsError} />
      </section>
      <section className="ads-step">
        <h2 className="ads-h">Side by side</h2>
        <div className="ads-table-wrap">
          <table className="ads-table" data-product-table>
            <thead>
              <tr><th>Traffic</th><th>Product</th><th>Spent</th><th>Clicks</th><th>Visitors</th><th>Sign-ups</th><th>Trials</th><th>Paying</th><th>Per sign-up</th><th>Per paying</th><th>New MRR</th></tr>
            </thead>
            <tbody>
              {data.products.map((p) => (
                <tr key={p.key ?? "none"} data-row={p.key ?? "none"}>
                  <td>{p.key ? `Traffic ${p.trafficNumber}` : "—"}</td>
                  <td>
                    <span className="ads-dot" style={{ background: p.color }} aria-hidden="true" />{" "}
                    {p.key ? <Link href={`/admin/traffic/products/${p.key}?range=${data.range.key}` as Route}><b>{p.name}</b></Link> : <b>{p.name}</b>}
                  </td>
                  <td>{usd(p.money.spendCents)}</td>
                  <td>{n(p.money.clicks)}</td>
                  <td>{n(p.funnel.visitors)}</td>
                  <td><b>{p.funnel.signups}</b></td>
                  <td>{p.funnel.trials}</td>
                  <td>{p.funnel.paying}</td>
                  <td>{per(p.money.spendCents, p.funnel.signups)}</td>
                  <td>{per(p.money.spendCents, p.funnel.paying)}</td>
                  <td>{usd0(p.funnel.newMrr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="ads-hint">&ldquo;No product&apos;s ad&rdquo; is everyone whose first ad named no product (organic, direct, another source) or who came before the first ad was kept with no tags. Companies made before Nov 17 are counted by the tags their sign-up kept — their last ad before signing up.</p>
      </section>
    </div>
  );
}

/* ── one product ───────────────────────────────────────────────────────────── */

export function ProductDashboard({ data, productKey, live = null }: { data: ProductTraffic; productKey: string; live?: LiveRow[] | null }) {
  const b = data.products.find((p) => p.key === productKey);
  if (!b) return <div className="jf-ads"><p className="ads-error">No such product.</p></div>;
  const maxSpend = Math.max(1, ...b.days.map((d) => d.spendCents));
  return (
    <div className="jf-ads" data-product-dashboard={b.key}>
      <div className="page-head">
        <div>
          <div className="kicker">Traffic {b.trafficNumber}</div>
          <h1 className="page-title">{b.name}</h1>
        </div>
      </div>
      <ProductTabs data={data} active={b.key} />
      <Ranges data={data} base={`/admin/traffic/products/${b.key}`} />

      <section className="ads-step" data-accounts-strip>
        <h2 className="ads-h">Meta accounts · {b.accounts.length}</h2>
        {b.accounts.length ? (
          <div className="pt-accounts">
            {b.accounts.map((a) => (
              <div key={a.id} className="pt-account">
                <b>{a.name || `act_${a.externalId}`}</b>
                <span className="ads-mono">act_{a.externalId} · Pixel {a.pixelId ?? "—"}</span>
                <span>{a.status === "CONNECTED" ? "Connected" : a.status.toLowerCase().replace(/_/g, " ")} · Pixel {a.pixelStatus.toLowerCase()} · server events {a.capiEnabled ? "on" : "off"} · last read {a.lastSyncAt ? day(a.lastSyncAt) : "never"}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="ads-empty">No Meta account advertises {b.name} yet — connect one in <Link href={"/admin/advertising/accounts" as Route}>Meta accounts</Link>. Its sign-ups below still count.</p>
        )}
      </section>

      <section className="ads-step">
        <h2 className="ads-h">The numbers</h2>
        <Tiles b={b} visitorsError={data.visitorsError} />
      </section>

      <section className="ads-step" data-live>
        <h2 className="ads-h">On the site now · {live === null ? "—" : live.filter((v) => v.active).length}</h2>
        {live === null ? (
          <p className="ads-empty">The live view isn&apos;t answering — see <Link href={"/admin/traffic" as Route}>All traffic</Link>.</p>
        ) : live.length ? (
          <div className="ads-table-wrap">
            <table className="ads-table">
              <thead><tr><th>Visitor</th><th>Where they are</th><th>From</th><th>Page</th><th>Last seen</th></tr></thead>
              <tbody>
                {live.slice(0, 30).map((v) => (
                  <tr key={v.id}>
                    <td><b>{v.stage.toLowerCase().replace(/_/g, " ")}</b>{v.active ? <small>on the site now</small> : <small>just left</small>}</td>
                    <td>{v.place || "—"}</td>
                    <td>{v.source}{v.campaign ? <small>{v.campaign}</small> : null}</td>
                    <td>{v.page}</td>
                    <td>{new Date(v.lastAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="ads-empty">Nobody from {b.name}&apos;s ads on the site in the last 30 minutes.</p>
        )}
        <p className="ads-hint">From the Traffic page&apos;s live view: visitors whose ad campaign or landing trade is {b.name}&apos;s. The full live map is on <Link href={"/admin/traffic" as Route}>All traffic</Link>.</p>
      </section>

      <section className="ads-step" data-days>
        <h2 className="ads-h">Day by day</h2>
        {b.days.length ? (
          <div className="ads-table-wrap">
            <table className="ads-table pt-days">
              <thead><tr><th>Day</th><th>Spent (Meta)</th><th aria-label="Spend bar" /><th>Clicks</th><th>Sign-ups</th></tr></thead>
              <tbody>
                {b.days.slice().reverse().map((d) => (
                  <tr key={d.date}>
                    <td>{d.date}</td><td>{usd(d.spendCents)}</td>
                    <td className="pt-bar-cell"><span className="pt-bar" style={{ width: `${Math.round((d.spendCents / maxSpend) * 100)}%`, background: b.color }} /></td>
                    <td>{n(d.clicks)}</td><td>{d.signups || ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="ads-empty">Nothing in these dates.</p>}
      </section>

      <section className="ads-step" data-campaigns-all>
        <h2 className="ads-h">Campaigns · {b.campaigns.length}</h2>
        {b.campaigns.length ? (
          <div className="ads-table-wrap">
            <table className="ads-table">
              <thead><tr><th>Campaign</th><th>Status</th><th>Spent</th><th>Impressions</th><th>Clicks</th><th>CTR</th><th>Sign-ups</th><th>Paying</th><th>Per sign-up</th></tr></thead>
              <tbody>
                {b.campaigns.map((c) => (
                  <tr key={c.id}>
                    <td><b>{c.name || "(no name)"}</b><small className="ads-mono">{c.externalId} · act_{c.accountExternalId}</small></td>
                    <td>{c.status ? c.status.charAt(0) + c.status.slice(1).toLowerCase().replace(/_/g, " ") : "—"}</td>
                    <td>{usd(c.money.spendCents)}</td><td>{n(c.money.impressions)}</td><td>{n(c.money.clicks)}</td><td>{pct(c.money.clicks, c.money.impressions)}</td>
                    <td>{c.signups}</td><td>{c.paying}</td><td>{per(c.money.spendCents, c.signups)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="ads-empty">No campaigns read for {b.name} yet.</p>}
        <p className="ads-hint">Every campaign is listed — running, paused, archived, or with nothing spent in these dates. Sign-ups and paying are JobFlex&apos;s first-ad count; Meta&apos;s own conversion count can differ (its attribution window).</p>
      </section>

      <section className="ads-step" data-states>
        <h2 className="ads-h">By state</h2>
        {b.states.length ? (
          <div className="ads-table-wrap">
            <table className="ads-table">
              <thead><tr><th>State</th><th>Visitors (PostHog location)</th><th>Sign-ups (company address)</th><th>Paying</th></tr></thead>
              <tbody>{b.states.slice(0, 25).map((s) => <tr key={s.state}><td><b>{s.state}</b></td><td>{s.visitors || ""}</td><td>{s.signups || ""}</td><td>{s.paying || ""}</td></tr>)}</tbody>
            </table>
          </div>
        ) : <p className="ads-empty">No US visitors or sign-ups with a state in these dates.</p>}
      </section>

      <Customers b={b} products={data.products} />
    </div>
  );
}

function Customers({ b, products }: { b: ProductBlock; products: ProductBlock[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="ads-step" data-customers>
      <h2 className="ads-h">Companies {b.name} brought · {b.customers.length}</h2>
      {b.customers.length ? (
        <div className="ads-table-wrap">
          <table className="ads-table">
            <thead><tr><th>Company</th><th>Signed up</th><th>How we know</th><th>Ad</th><th>Plan</th><th>MRR</th><th>Uses now (30 days)</th><th aria-label="Correct" /></tr></thead>
            <tbody>
              {b.customers.map((c) => (
                <tr key={c.orgId} data-customer={c.orgId}>
                  <td><b>{c.name}</b>{c.state ? <small>{c.state}</small> : null}</td>
                  <td>{day(c.signedUpAt)}</td>
                  <td>{SOURCE_WORDS[c.source]}{c.corrected ? <small>corrected by an admin</small> : null}</td>
                  <td>{c.campaign ?? "—"}{c.platform ? <small>{c.platform}</small> : null}</td>
                  <td>{c.plan.toLowerCase()}<small>{c.paying ? "paying" : c.status.toLowerCase()}</small></td>
                  <td>{c.mrr ? usd0(c.mrr) : ""}</td>
                  <td>{c.tools.length ? c.tools.join(", ") : <span className="ads-hint">{c.lastActiveAt ? "other pages" : "not seen"}</span>}</td>
                  <td>
                    {open === c.orgId ? <Correct c={c} b={b} products={products} onDone={() => setOpen(null)} /> : <button type="button" className="ads-link" onClick={() => setOpen(c.orgId)}>Correct source</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="ads-empty">No sign-ups whose first ad was {b.name}&apos;s in these dates.</p>}
      <p className="ads-hint">A company stays here for good once its first ad was {b.name}&apos;s — using Deck Studio, Roofing or any other tool later never moves it. &ldquo;Uses now&rdquo; is what it opens today.</p>
    </section>
  );
}

function Correct({ c, b, products, onDone }: { c: CustomerRow; b: ProductBlock; products: ProductBlock[]; onDone: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [to, setTo] = useState<string>(b.key ?? "");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <form
      className="pt-correct"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await correctFirstAd(c.orgId, to || null, reason).catch(() => ({ ok: false as const, error: "Something went wrong." }));
          if (r.ok) { onDone(); router.refresh(); } else setMsg(r.error);
        });
      }}
      data-correct-form
    >
      <select className="ads-select" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Counts for">
        {products.map((p) => <option key={p.key ?? "none"} value={p.key ?? ""}>{p.key ? p.name : "No product"}</option>)}
      </select>
      <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why (kept in the log)" aria-label="Why" maxLength={500} />
      <button type="submit" className="ads-btn" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
      <button type="button" className="ads-link" onClick={onDone}>Cancel</button>
      {msg ? <span className="ads-bad">{msg}</span> : null}
    </form>
  );
}
