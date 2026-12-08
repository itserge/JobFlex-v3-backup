"use client";

// ADMIN → ADVERTISING → META ACCOUNTS (2026-11-16, multi-account plan part 1). The products (Traffic 1–5 and any
// added later) with their landing words, every connected ad account as a card — product, ad account ID, Pixel /
// dataset ID, connection, Pixel state, last read, campaigns, spend, error — with Read now / Check Pixel / Edit /
// Pause reads, its campaigns and its read log, and the form to connect one more. actions/adAccounts.
// Styles: ./ad-accounts.css (`.jf-ads` root, plain CSS like the other admin pages, light only like the shell).

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  assignCampaignProduct, connectAdAccount, createAdProduct, deleteAdAccount, editAdAccount, editAdProduct, makeDefaultPixel, readAdAccountNow, readAllAdAccountsNow, recheckAdPixel,
} from "@/actions/adAccounts";
import { ACCOUNT_STATUS_WORDS, PIXEL_STATUS_WORDS, type AdAccountRow, type AdAccountsPage, type AdProductRow } from "@/lib/ads/shared";
import "./ad-accounts.css";

type Done = { ok: true; note?: string } | { ok: false; error: string };

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "Never");
const money = (cents: number, currency: string | null) => {
  const v = cents / 100;
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: currency || "USD", maximumFractionDigits: v >= 1000 ? 0 : 2 }).format(v);
  } catch {
    return `${v.toFixed(2)} ${currency ?? ""}`.trim();
  }
};
const statusWord = (s: string) => (s ? s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ") : "—");

/** One action with its own pending state and message. */
function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (fn: () => Promise<Done>, after?: () => void) =>
    start(async () => {
      setMsg(null);
      const r = await fn().catch(() => ({ ok: false as const, error: "Something went wrong — try again." }));
      if (r.ok) {
        if (r.note) setMsg({ ok: true, text: r.note });
        after?.();
        router.refresh();
      } else setMsg({ ok: false, text: r.error });
    });
  return { pending, msg, run, setMsg };
}

function Msg({ m }: { m: { ok: boolean; text: string } | null }) {
  if (!m) return null;
  return <p className={m.ok ? "ads-note" : "ads-error"} role={m.ok ? "status" : "alert"}>{m.text}</p>;
}

export function AdminAdAccountsContent({ data }: { data: AdAccountsPage }) {
  const all = useAct();
  const live = useMemo(() => data.products.filter((p) => !p.archived), [data.products]);
  return (
    <div className="jf-ads" data-admin-ad-accounts>
      <div className="page-head">
        <div>
          <div className="kicker">Advertising</div>
          <h1 className="page-title">Meta accounts</h1>
        </div>
        {data.ready && data.accounts.length ? (
          <button type="button" className="ads-btn" disabled={all.pending} onClick={() => all.run(() => readAllAdAccountsNow())} data-read-all>
            {all.pending ? "Reading…" : "Read all now"}
          </button>
        ) : null}
      </div>
      <p className="ads-lead">
        Each Meta ad account and the JobFlex product it advertises. Connect a new account here and its campaigns, spend and clicks start coming in on their own — read every hour. The product&apos;s landing words tie its ads to the landing page it already has.
      </p>
      <p className="ads-lead" data-pixel-rule>
        <b>One Pixel per landing.</b> A visitor&apos;s browser loads only the Pixel of the landing they came from — its account&apos;s, from this page — and every event (PageView, Lead, StartTrial) goes to that Pixel alone, by id. The person stays with it for 30 days, through sign-up and into the dashboard; only an ad link to another landing moves them. Landings without their own Pixel use the default{data.ready ? <> (<span className="ads-mono">{data.defaultPixel}</span>)</> : null}. Server events (Conversions API: CompleteRegistration, StartTrial with the browser&apos;s event id, and the first payment&apos;s Purchase) go to the company&apos;s Pixel with its account&apos;s key, where that account has them on. A change here is live within a few minutes, no deploy.
      </p>
      <Msg m={all.msg} />

      {!data.ready ? (
        <p className="ads-error" role="alert">The advertising tables aren&apos;t in this database yet — run prisma/sql/prod-2026-11-16-ad-accounts.sql.</p>
      ) : (
        <>
          {!data.deploymentConnected ? (
            <p className="ads-warn">JobFlex&apos;s own Meta key isn&apos;t set on this deployment (META_ADS_ACCESS_TOKEN / META_AD_ACCOUNT_ID). Accounts can still be connected with their own access key.</p>
          ) : null}
          <Products products={data.products} firstAds={data.firstAds} industries={data.industries} />
          <section className="ads-step" data-accounts>
            <h2 className="ads-h">Accounts · {data.accounts.length}</h2>
            {data.accounts.length ? (
              <div className="ads-cards">
                {data.accounts.map((a) => (
                  <AccountCard key={a.id} a={a} products={live} canKeepOwnKeys={data.canKeepOwnKeys} />
                ))}
              </div>
            ) : (
              <p className="ads-empty">No account connected yet.</p>
            )}
          </section>
          <Connect products={live} canKeepOwnKeys={data.canKeepOwnKeys} deploymentConnected={data.deploymentConnected} />
        </>
      )}
    </div>
  );
}

/* ── products ─────────────────────────────────────────────────────────────── */

function Products({ products, firstAds, industries }: { products: AdProductRow[]; firstAds: AdAccountsPage["firstAds"]; industries: string[] }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <section className="ads-step" data-products>
      <h2 className="ads-h">Products</h2>
      <div className="ads-table-wrap">
        <table className="ads-table">
          <thead>
            <tr><th>Traffic</th><th>Product</th><th>Landing words</th><th>Accounts</th><th title="Companies whose first ad was this product's — each counted once, whatever they use later">Signups · first ad</th><th aria-label="Change" /></tr>
          </thead>
          <tbody>
            {products.map((p) =>
              editing === p.id ? (
                <tr key={p.id}><td colSpan={6}><ProductForm product={p} industries={industries} onDone={() => setEditing(null)} /></td></tr>
              ) : (
                <tr key={p.id} data-product={p.key} className={p.archived ? "is-archived" : undefined}>
                  <td>{p.archived ? "Archived" : `Traffic ${p.trafficNumber}`}</td>
                  <td><span className="ads-dot" style={{ background: p.color }} aria-hidden="true" /> <b>{p.name}</b> <span className="ads-mono">{p.key}</span></td>
                  <td className="ads-mono">{p.landingKeys.length ? p.landingKeys.join(", ") : "—"}</td>
                  <td>{p.accounts}</td>
                  <td data-first-ad-signups>{firstAds ? p.firstAdSignups : "—"}</td>
                  <td><button type="button" className="ads-link" onClick={() => setEditing(p.id)}>Edit</button></td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
      {firstAds ? (
        <p className="ads-hint" data-first-ads-note>
          Signups · first ad counts each company once, by the ad that first brought it — never moved by the tools it uses later.
          {firstAds.since ? ` Kept since ${new Date(firstAds.since).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}.` : " None kept yet — the first one arrives with the next signup."}
          {firstAds.noProduct ? ` ${firstAds.noProduct} signup${firstAds.noProduct === 1 ? "" : "s"} came with no product's ad (unknown or another source).` : ""}
        </p>
      ) : null}
      <p className="ads-hint">A visitor whose landing link carries <span className="ads-mono">?tool=</span> or <span className="ads-mono">?industry=</span> with one of a product&apos;s landing words counts for that product — and loads its account&apos;s Pixel. One landing belongs to one product only.</p>
      {adding ? <ProductForm industries={industries} onDone={() => setAdding(false)} /> : <div><button type="button" className="ads-btn ads-quiet" onClick={() => setAdding(true)} data-add-product>Add a product</button></div>}
    </section>
  );
}

function ProductForm({ product, industries, onDone }: { product?: AdProductRow; industries: string[]; onDone: () => void }) {
  const act = useAct();
  const [name, setName] = useState(product?.name ?? "");
  const [key, setKey] = useState(product?.key ?? "");
  const [color, setColor] = useState(product?.color ?? "#5B6170");
  const [words, setWords] = useState(product?.landingKeys.join(", ") ?? "");
  const list = words.split(",").map((w) => w.trim().toLowerCase()).filter(Boolean);
  const toggle = (k: string) => setWords((list.includes(k) ? list.filter((w) => w !== k) : [...list, k]).join(", "));
  return (
    <form
      className="ads-form"
      onSubmit={(e) => {
        e.preventDefault();
        act.run(() => (product ? editAdProduct(product.id, { name, color, landingKeys: words }) : createAdProduct({ name, key: key || name, color, landingKeys: words || key || name })), onDone);
      }}
      data-product-form
    >
      <label>Name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required placeholder="Siding Estimator" /></label>
      {product ? null : <label>Short key<input value={key} onChange={(e) => setKey(e.target.value)} maxLength={30} placeholder="siding" /></label>}
      <label>Colour<input type="color" value={color} onChange={(e) => setColor(e.target.value)} /></label>
      <fieldset className="ads-wide ads-also" data-industry-picker>
        <legend>Landings (<span className="ads-mono">?industry=</span>) — its account&apos;s Pixel loads on these</legend>
        {industries.map((k) => (
          <label key={k} className="ads-radio"><input type="checkbox" checked={list.includes(k)} onChange={() => toggle(k)} /> {k}</label>
        ))}
      </fieldset>
      <label className="ads-wide">Landing words — the landings above, plus ?tool= words and aliases<input value={words} onChange={(e) => setWords(e.target.value)} maxLength={500} placeholder="siding, siding-estimator" /></label>
      <div className="ads-acts">
        <button type="submit" className="ads-btn" disabled={act.pending}>{act.pending ? "Saving…" : product ? "Save" : "Add product"}</button>
        {product ? (
          <button type="button" className="ads-btn ads-quiet" disabled={act.pending} onClick={() => act.run(() => editAdProduct(product.id, { archived: !product.archived }), onDone)}>
            {product.archived ? "Bring back" : "Archive"}
          </button>
        ) : null}
        <button type="button" className="ads-btn ads-quiet" onClick={onDone}>Cancel</button>
      </div>
      <Msg m={act.msg} />
    </form>
  );
}

/* ── one account ──────────────────────────────────────────────────────────── */

function AccountCard({ a, products, canKeepOwnKeys }: { a: AdAccountRow; products: AdProductRow[]; canKeepOwnKeys: boolean }) {
  const act = useAct();
  const [open, setOpen] = useState<"campaigns" | "log" | "edit" | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const primary = a.products.find((p) => p.primary) ?? a.products[0];
  const tone = a.status === "CONNECTED" ? "ok" : a.status === "NEW" || a.status === "RATE_LIMITED" ? "wait" : "bad";
  const pixelTone = a.pixelStatus === "ACTIVE" ? "ok" : a.pixelStatus === "ERROR" ? "bad" : "wait";
  const canRemove = !a.isDeploymentAccount && a.campaignCount === 0;
  return (
    <article className="ads-card" data-account={a.externalId} style={{ borderLeftColor: primary?.color }}>
      <header className="ads-card-head">
        <div>
          <div className="ads-chips">
            {a.products.map((p) => (
              <span key={p.id} className="ads-chip" style={{ borderColor: p.color }}>
                <span className="ads-dot" style={{ background: p.color }} aria-hidden="true" />
                {p.name}{p.primary ? "" : " (also)"}
              </span>
            ))}
            {a.isDeploymentAccount ? <span className="ads-chip ads-chip-quiet">JobFlex&apos;s first account</span> : null}
            {!a.syncEnabled ? <span className="ads-chip ads-chip-quiet">Reads paused</span> : null}
            {a.isDefaultPixel ? <span className="ads-chip" data-default-pixel>Default Pixel</span> : null}
            {a.pixelId && !a.pixelEnabled ? <span className="ads-chip ads-chip-quiet" data-pixel-off>Pixel off on the site</span> : null}
          </div>
          <h3 className="ads-card-title">{a.name || `Ad account ${a.externalId}`}</h3>
        </div>
        <div className="ads-acts">
          <button type="button" className="ads-btn" disabled={act.pending || !a.syncEnabled} onClick={() => act.run(() => readAdAccountNow(a.id))} data-read-now>{act.pending ? "Working…" : "Read now"}</button>
          <button type="button" className="ads-btn ads-quiet" disabled={act.pending} onClick={() => act.run(() => recheckAdPixel(a.id))}>Check Pixel</button>
          <button type="button" className="ads-btn ads-quiet" aria-pressed={open === "edit"} onClick={() => setOpen(open === "edit" ? null : "edit")}>Edit</button>
        </div>
      </header>
      <Msg m={act.msg} />
      <dl className="ads-facts">
        <div><dt>Ad account ID</dt><dd className="ads-mono">act_{a.externalId}</dd></div>
        <div><dt>Pixel / dataset ID</dt><dd className="ads-mono">{a.pixelId ?? "—"}</dd></div>
        <div><dt>Connection</dt><dd><span className={`ads-state is-${tone}`}>{ACCOUNT_STATUS_WORDS[a.status]}</span>{a.statusDetail ? <small>{a.statusDetail}</small> : null}</dd></div>
        <div><dt>Pixel</dt><dd><span className={`ads-state is-${pixelTone}`}>{PIXEL_STATUS_WORDS[a.pixelStatus]}</span>{a.pixelLastFiredAt ? <small>Last event {when(a.pixelLastFiredAt)}</small> : a.pixelDetail ? <small>{a.pixelDetail}</small> : null}</dd></div>
        <div><dt>Last read</dt><dd>{when(a.lastSyncAt)}{a.lastAttemptAt && (!a.lastSyncAt || a.lastAttemptAt > a.lastSyncAt) ? <small>Last try {when(a.lastAttemptAt)}</small> : null}</dd></div>
        <div><dt>Campaigns</dt><dd>{a.campaignCount}</dd></div>
        <div><dt>Spend · 30 days</dt><dd>{money(a.spend30Cents, a.currency)}</dd></div>
        <div><dt>Access key</dt><dd>{a.tokenSource === "env" ? "JobFlex's Meta key" : a.ownKeySaved ? "Its own key (kept sealed)" : "Its own key — missing"}</dd></div>
        <div data-capi>
          <dt>Server events</dt>
          <dd>
            <span className={`ads-state is-${!a.capiEnabled ? "wait" : a.capiLastError ? "bad" : "ok"}`}>{a.capiEnabled ? "On" : "Off"}</span>
            {a.capiLastAt ? <small>{a.capiLastError ? `Last try ${when(a.capiLastAt)}: ${a.capiLastEvent} failed` : `Last sent ${when(a.capiLastAt)}: ${a.capiLastEvent}`}</small> : a.capiEnabled ? <small>Nothing sent yet</small> : null}
          </dd>
        </div>
        <div data-pixel-on-site>
          <dt>Pixel on the site</dt>
          <dd>
            <span className={`ads-state is-${a.pixelFallback ? "wait" : "ok"}`}>{a.pixelFallback ? "Off" : a.isDefaultPixel ? "On · the default" : "On"}</span>
            {a.pixelFallback ? <small>{a.pixelFallback}</small> : null}
          </dd>
        </div>
        <div data-pixel-7>
          <dt>Sent · 7 days (our data)</dt>
          <dd>
            {a.pixel7 ? (
              <>
                <span>{a.pixel7.visits.toLocaleString("en-US")} landing visits · {a.pixel7.leads} Lead · {a.pixel7.trials} StartTrial</span>
                <small>{a.pixel7.lastAt ? `Last event ${when(a.pixel7.lastAt)}${a.pixel7.lastEvent ? ` (${a.pixel7.lastEvent})` : ""}` : "Nothing sent yet"}</small>
              </>
            ) : "—"}
          </dd>
        </div>
      </dl>
      {a.landings.length ? (
        <div className="ads-chips" data-landings>
          <span className="ads-hint">Landings on this Pixel:</span>
          {a.landings.map((l) => (
            <a key={l.href} className="ads-chip" href={l.href} target="_blank" rel="noopener" data-open-landing title="Open landing with this pixel — in a private window (the landing sends a signed-in member to the dashboard)">
              Open landing with this pixel · {l.industry ?? l.word} ↗
            </a>
          ))}
        </div>
      ) : null}
      {a.lastError ? <p className="ads-error" data-sync-error>{a.lastError}</p> : null}
      {a.pixelStatus === "ERROR" && a.pixelDetail ? <p className="ads-error">{a.pixelDetail}</p> : null}
      {a.capiEnabled && a.capiLastError ? <p className="ads-error" data-capi-error>Server event not sent: {a.capiLastError}</p> : null}

      <div className="ads-tabs" role="group" aria-label="Show">
        <button type="button" className="ads-link" aria-pressed={open === "campaigns"} onClick={() => setOpen(open === "campaigns" ? null : "campaigns")}>Campaigns ({a.campaigns.length})</button>
        <button type="button" className="ads-link" aria-pressed={open === "log"} onClick={() => setOpen(open === "log" ? null : "log")}>Read log</button>
      </div>

      {open === "edit" ? <EditAccount a={a} products={products} canKeepOwnKeys={canKeepOwnKeys} onDone={() => setOpen(null)} /> : null}
      {open === "campaigns" ? <Campaigns a={a} products={products} /> : null}
      {open === "log" ? (
        a.log.length ? (
          <div className="ads-table-wrap">
            <table className="ads-table">
              <thead><tr><th>When</th><th>Why</th><th>Result</th><th>Campaigns</th><th>Days</th><th>Rows</th></tr></thead>
              <tbody>
                {a.log.map((l, i) => (
                  <tr key={i}>
                    <td>{when(l.at)}</td>
                    <td>{l.trigger === "cron" ? "Hourly" : l.trigger === "admin" ? "Read now" : "Page opened"}</td>
                    <td className={l.ok ? undefined : "ads-bad"}>{l.ok ? "OK" : l.error ?? (l.ms === null ? "Still running" : "Failed")}</td>
                    <td>{l.campaigns}</td><td>{l.days}</td><td>{l.rows}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="ads-empty">No reads yet.</p>
      ) : null}

      <footer className="ads-card-foot">
        <button type="button" className="ads-link" disabled={act.pending} onClick={() => act.run(() => editAdAccount(a.id, { syncEnabled: !a.syncEnabled }))}>{a.syncEnabled ? "Pause reads" : "Resume reads"}</button>
        {a.pixelId ? (
          <button type="button" className="ads-link" disabled={act.pending} onClick={() => act.run(() => editAdAccount(a.id, { pixelEnabled: !a.pixelEnabled }))} data-pixel-toggle>
            {a.pixelEnabled ? "Switch the Pixel off on the site" : "Switch the Pixel on on the site"}
          </button>
        ) : null}
        {a.pixelId && a.pixelEnabled && !a.isDefaultPixel ? (
          <button type="button" className="ads-link" disabled={act.pending} onClick={() => act.run(() => makeDefaultPixel(a.id))} data-make-default>Make it the default Pixel</button>
        ) : null}
        {canRemove ? (
          confirmRemove ? (
            <span className="ads-confirm">
              Remove this account? It has no figures yet.
              <button type="button" className="ads-link ads-bad" disabled={act.pending} onClick={() => act.run(() => deleteAdAccount(a.id))}>Yes, remove</button>
              <button type="button" className="ads-link" onClick={() => setConfirmRemove(false)}>Keep it</button>
            </span>
          ) : <button type="button" className="ads-link" onClick={() => setConfirmRemove(true)}>Remove</button>
        ) : null}
      </footer>
    </article>
  );
}

function Campaigns({ a, products }: { a: AdAccountRow; products: AdProductRow[] }) {
  const act = useAct();
  if (!a.campaigns.length) return <p className="ads-empty">No campaigns read yet — press Read now.</p>;
  const primary = a.products.find((p) => p.primary);
  return (
    <div className="ads-table-wrap">
      <Msg m={act.msg} />
      <table className="ads-table" data-campaigns>
        <thead><tr><th>Campaign</th><th>Status</th><th>Counts for</th><th>Spend · 30 d</th><th>Clicks</th><th>Impressions</th></tr></thead>
        <tbody>
          {a.campaigns.map((c) => (
            <tr key={c.id}>
              <td><b>{c.name || "(no name)"}</b><small className="ads-mono">{c.externalId}</small></td>
              <td>{statusWord(c.effectiveStatus || c.status)}</td>
              <td>
                <select
                  className="ads-select"
                  aria-label={`Product for ${c.name}`}
                  value={c.productKey ? products.find((p) => p.key === c.productKey)?.id ?? "" : ""}
                  disabled={act.pending}
                  onChange={(e) => act.run(() => assignCampaignProduct(c.id, e.target.value || null))}
                >
                  <option value="">{primary ? `${primary.name} (the account's)` : "The account's product"}</option>
                  {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </td>
              <td>{money(c.spend30Cents, a.currency)}</td>
              <td>{c.clicks30.toLocaleString("en-US")}</td>
              <td>{c.impressions30.toLocaleString("en-US")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function KeyChoice({ source, setSource, ownKey, setOwnKey, canKeepOwnKeys, deploymentConnected, saved }: { source: "env" | "own"; setSource: (s: "env" | "own") => void; ownKey: string; setOwnKey: (s: string) => void; canKeepOwnKeys: boolean; deploymentConnected: boolean; saved?: boolean }) {
  return (
    <fieldset className="ads-wide ads-keys">
      <legend>Access key</legend>
      <label className="ads-radio"><input type="radio" name="key" checked={source === "env"} disabled={!deploymentConnected} onChange={() => setSource("env")} /> JobFlex&apos;s Meta key — when the system user already has this account in Business settings</label>
      <label className="ads-radio"><input type="radio" name="key" checked={source === "own"} disabled={!canKeepOwnKeys} onChange={() => setSource("own")} /> This account&apos;s own key{canKeepOwnKeys ? "" : " (needs TOKEN_ENCRYPTION_KEY on the deployment)"}</label>
      {source === "own" ? (
        <input type="password" autoComplete="off" spellCheck={false} value={ownKey} onChange={(e) => setOwnKey(e.target.value)} placeholder={saved ? "Kept sealed — paste a new key to replace it" : "Paste the access key"} aria-label="Access key" />
      ) : null}
    </fieldset>
  );
}

function EditAccount({ a, products, canKeepOwnKeys, onDone }: { a: AdAccountRow; products: AdProductRow[]; canKeepOwnKeys: boolean; onDone: () => void }) {
  const act = useAct();
  const primary = a.products.find((p) => p.primary);
  const [productId, setProductId] = useState(primary?.id ?? products[0]?.id ?? "");
  const [also, setAlso] = useState<string[]>(a.products.filter((p) => !p.primary).map((p) => p.id));
  const [pixelId, setPixelId] = useState(a.pixelId ?? "");
  const [source, setSource] = useState<"env" | "own">(a.tokenSource);
  const [ownKey, setOwnKey] = useState("");
  const [capi, setCapi] = useState(a.capiEnabled);
  const [pixelOn, setPixelOn] = useState(a.pixelEnabled);
  return (
    <form
      className="ads-form"
      onSubmit={(e) => {
        e.preventDefault();
        act.run(() => editAdAccount(a.id, { productId, alsoProductIds: also, pixelId, capiEnabled: capi, pixelEnabled: pixelOn, ...(a.isDeploymentAccount ? {} : { tokenSource: source, ownKey }) }), onDone);
      }}
      data-edit-account
    >
      <label>Advertises<select className="ads-select" value={productId} onChange={(e) => setProductId(e.target.value)}>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label>Pixel / dataset ID<input value={pixelId} onChange={(e) => setPixelId(e.target.value)} inputMode="numeric" placeholder="e.g. 1086396204114658" /></label>
      <fieldset className="ads-wide ads-also">
        <legend>Also advertises</legend>
        {products.filter((p) => p.id !== productId).map((p) => (
          <label key={p.id} className="ads-radio"><input type="checkbox" checked={also.includes(p.id)} onChange={(e) => setAlso(e.target.checked ? [...also, p.id] : also.filter((x) => x !== p.id))} /> {p.name}</label>
        ))}
      </fieldset>
      <label className="ads-radio ads-wide" data-capi-toggle>
        <input type="checkbox" checked={capi} onChange={(e) => setCapi(e.target.checked)} /> Send server events to this Pixel (Conversions API) — sign-ups, trials and first payments of the companies bound to it, matched to the browser&apos;s by event id so Meta counts each once
      </label>
      <label className="ads-radio ads-wide" data-pixel-enabled>
        <input type="checkbox" checked={pixelOn} onChange={(e) => setPixelOn(e.target.checked)} /> Load this Pixel on its product&apos;s landings — off: they use the default Pixel (the log says <span className="ads-mono">[metaPixel] fallback</span>)
      </label>
      {a.isDeploymentAccount ? <p className="ads-hint ads-wide">This account reads with JobFlex&apos;s Meta key from the deployment.</p> : <KeyChoice source={source} setSource={setSource} ownKey={ownKey} setOwnKey={setOwnKey} canKeepOwnKeys={canKeepOwnKeys} deploymentConnected saved={a.ownKeySaved} />}
      <div className="ads-acts">
        <button type="submit" className="ads-btn" disabled={act.pending}>{act.pending ? "Saving…" : "Save"}</button>
        <button type="button" className="ads-btn ads-quiet" onClick={onDone}>Cancel</button>
      </div>
      <Msg m={act.msg} />
    </form>
  );
}

/* ── connect one more ─────────────────────────────────────────────────────── */

function Connect({ products, canKeepOwnKeys, deploymentConnected }: { products: AdProductRow[]; canKeepOwnKeys: boolean; deploymentConnected: boolean }) {
  const act = useAct();
  const [externalId, setExternalId] = useState("");
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [pixelId, setPixelId] = useState("");
  const [source, setSource] = useState<"env" | "own">(deploymentConnected ? "env" : "own");
  const [ownKey, setOwnKey] = useState("");
  return (
    <section className="ads-step" data-connect>
      <h2 className="ads-h">Connect an account</h2>
      <form
        className="ads-form"
        onSubmit={(e) => {
          e.preventDefault();
          act.run(() => connectAdAccount({ externalId, productId, pixelId, tokenSource: source, ownKey }), () => { setExternalId(""); setPixelId(""); setOwnKey(""); });
        }}
      >
        <label>Ad account ID<input value={externalId} onChange={(e) => setExternalId(e.target.value)} required placeholder="act_1234567890" spellCheck={false} data-new-account-id /></label>
        <label>Advertises<select className="ads-select" value={productId} onChange={(e) => setProductId(e.target.value)} data-new-account-product>{products.map((p) => <option key={p.id} value={p.id}>Traffic {p.trafficNumber} · {p.name}</option>)}</select></label>
        <label>Pixel / dataset ID<input value={pixelId} onChange={(e) => setPixelId(e.target.value)} inputMode="numeric" placeholder="From Events Manager" data-new-account-pixel /></label>
        <KeyChoice source={source} setSource={setSource} ownKey={ownKey} setOwnKey={setOwnKey} canKeepOwnKeys={canKeepOwnKeys} deploymentConnected={deploymentConnected} />
        <div className="ads-acts">
          <button type="submit" className="ads-btn" disabled={act.pending} data-connect-submit>{act.pending ? "Connecting and reading…" : "Connect and read"}</button>
        </div>
        <Msg m={act.msg} />
      </form>
    </section>
  );
}
