"use client";

// ADMIN → ADVERTISING → AD LIBRARY (2026-11-17). The owner: "bring all my ads that I have created and put it somewhere
// right there, and that way we would select which one to run. And we can upload it from there. Make it smart."
//
// Every ad film (lib/adLibrary/catalog + the ones uploaded here) as a card: the film itself in both sizes, the product
// it sells, where it runs on Meta and what it brought (Meta's spend and clicks, JobFlex's sign-ups). "What to run next"
// says what to do first. "Run this ad" puts the film into an EXISTING ad set of a connected account as a new ad,
// copying the Page, link and button of the ad already there, and shows each step until Meta has it. "Add an ad"
// uploads a new film (sizes told apart by the file's own shape, its opening frame taken in the browser).
// actions/adLibrary. Styles: ./ad-library.css with ./ad-accounts.css and ./product-traffic.css (the tabs).

import { useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { upload } from "@vercel/blob/client";
import {
  advanceLibraryRun, editLibraryAd, libraryAdSets, libraryTemplate, readLibraryMetaNow, runLibraryAd, saveLibraryUpload, setLibraryAdStatus, writeLibraryWords,
} from "@/actions/adLibrary";
import {
  AD_SIZE_SHORT, AD_SIZE_WORDS, CTA_TYPES, CTA_WORDS, cleanLink, deliveryWords, guessProduct, isLive, linkWord, sizeOf, titleFromFileName,
  type AdRun, type AdSize, type AdTemplate, type AdWords, type LibraryAd, type MetaAdRow,
} from "@/lib/adLibrary/shared";
import type { AdSetChoice, LibraryPage } from "@/lib/adLibrary/server";
import { AdsNav } from "./ads-overview";
import "./ad-accounts.css";
import "./product-traffic.css";
import "./ad-library.css";

type Done = { ok: true; note?: string } | { ok: false; error: string };
type Msg = { ok: boolean; text: string } | null;

const usd = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: cents >= 100_000 ? 0 : 2 }).format(cents / 100);
const day = (iso: string | null | undefined) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "—");
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "never");
const secs = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : `${Math.round(s)} s`);

function Note({ m }: { m: Msg }) {
  if (!m) return null;
  return <p className={m.ok ? "ads-note" : "ads-error"} role={m.ok ? "status" : "alert"}>{m.text}</p>;
}

function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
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

type Filter = "all" | "running" | "never" | "stopped";
const STATE_CLASS: Record<LibraryAd["state"], string> = { running: "is-on", review: "is-review", sending: "is-review", paused: "is-off", never: "is-never", failed: "is-bad" };

export function AdLibraryContent({ data }: { data: LibraryPage }) {
  const top = useAct();
  const [product, setProduct] = useState<string>("all");
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const [runFor, setRunFor] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const byId = useMemo(() => new Map(data.ads.map((a) => [a.id, a])), [data.ads]);
  const productOf = useMemo(() => new Map(data.products.map((p) => [p.key, p])), [data.products]);

  const shown = data.ads.filter((a) => {
    if (a.hidden && !showHidden) return false;
    if (product === "platform" && (a.product || a.audience === "homeowners")) return false;
    if (product === "homeowners" && a.audience !== "homeowners") return false;
    if (product !== "all" && product !== "platform" && product !== "homeowners" && a.product !== product) return false;
    if (filter === "running" && !(a.state === "running" || a.state === "review" || a.state === "sending")) return false;
    if (filter === "never" && a.state !== "never") return false;
    if (filter === "stopped" && a.state !== "paused") return false;
    if (q.trim() && !`${a.title} ${a.story}`.toLowerCase().includes(q.trim().toLowerCase())) return false;
    return true;
  });
  const counts = {
    running: data.ads.filter((a) => !a.hidden && (a.state === "running" || a.state === "review")).length,
    never: data.ads.filter((a) => !a.hidden && a.state === "never").length,
    stopped: data.ads.filter((a) => !a.hidden && a.state === "paused").length,
  };
  const hiddenCount = data.ads.filter((a) => a.hidden).length;
  const readAt = data.accounts.map((a) => a.readAt).filter(Boolean).sort()[0] ?? null;
  const runAd = runFor ? byId.get(runFor) ?? null : null;

  return (
    <div className="jf-ads jf-adlib" data-ad-library>
      <div className="page-head">
        <div>
          <div className="kicker">Advertising</div>
          <h1 className="page-title">Ad library</h1>
        </div>
        <div className="ads-acts">
          {data.ready && data.accounts.length ? (
            <button type="button" className="ads-btn ads-quiet" disabled={top.pending} onClick={() => top.run(() => readLibraryMetaNow())} data-read-meta>
              {top.pending ? "Reading Meta…" : "Read Meta now"}
            </button>
          ) : null}
          <button type="button" className="ads-btn" onClick={() => setAdding(true)} disabled={data.storage === "inline"} data-add-ad>Add an ad</button>
        </div>
      </div>
      <AdsNav active="/admin/advertising/library" />
      <p className="ads-lead">
        Every ad you have made, in both sizes. Each card shows where it runs on Meta and what it brought in. <b>Run this ad</b> puts it into one of your ad sets as a new ad, with the same Page, link and button as the ad already running there. It never changes a budget. Meta&apos;s figures read {when(readAt)}.
      </p>
      <Note m={top.msg} />

      {!data.ready ? (
        <p className="ads-error" role="alert">The advertising tables aren&apos;t in this database yet — run prisma/sql/prod-2026-11-16-ad-accounts.sql.</p>
      ) : (
        <>
          {data.missingFiles ? (
            <p className="ads-warn" data-missing-files>
              {data.missingFiles} of {data.ads.filter((a) => a.source === "made").length} films are not in JobFlex&apos;s file store yet, so they can&apos;t be played or run. Their cards still show where they run on Meta.
            </p>
          ) : null}
          {data.storage === "inline" ? <p className="ads-warn">JobFlex&apos;s file store isn&apos;t set up on this server, so films can&apos;t be added or played here.</p> : null}
          {!data.accounts.length ? <p className="ads-warn">No Meta ad account is connected yet. Connect one in Advertising → Meta accounts to run these ads.</p> : null}
          {data.accounts.filter((a) => a.readError).map((a) => (
            <p key={a.id} className="ads-error" role="alert">{a.name}: {a.readError}</p>
          ))}

          {data.suggestions.length ? (
            <section className="ads-step" aria-label="What to run next" data-suggestions>
              <h2 className="ads-h">What to run next</h2>
              <div className="adlib-tips">
                {data.suggestions.map((s, i) => {
                  const ad = s.adId ? byId.get(s.adId) : null;
                  return (
                    <div key={i} className={`adlib-tip adlib-tip-${s.kind}`} data-suggestion={s.kind}>
                      <p>{s.text}</p>
                      {s.action === "run" && ad ? (
                        <button type="button" className="ads-btn" onClick={() => setRunFor(ad.id)} disabled={!hasFiles(ad)}>Run &ldquo;{shortTitle(ad.title)}&rdquo;</button>
                      ) : s.adId ? (
                        <button type="button" className="ads-link" onClick={() => document.getElementById(`ad-${s.adId}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}>Show it</button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          <section className="ads-step" aria-label="The films">
            <div className="adlib-bar">
              <div className="adlib-filters" role="group" aria-label="Which product">
                <button type="button" className="adlib-pill" aria-pressed={product === "all"} onClick={() => setProduct("all")}>All <span>{data.ads.filter((a) => !a.hidden).length}</span></button>
                {data.products.filter((p) => data.ads.some((a) => a.product === p.key)).map((p) => (
                  <button key={p.key} type="button" className="adlib-pill" aria-pressed={product === p.key} onClick={() => setProduct(p.key)}>
                    <i className="ads-dot" style={{ background: p.color }} aria-hidden /> {p.name} <span>{data.ads.filter((a) => !a.hidden && a.product === p.key).length}</span>
                  </button>
                ))}
                <button type="button" className="adlib-pill" aria-pressed={product === "platform"} onClick={() => setProduct("platform")}>Whole JobFlex</button>
                {data.ads.some((a) => a.audience === "homeowners") ? <button type="button" className="adlib-pill" aria-pressed={product === "homeowners"} onClick={() => setProduct("homeowners")}>For homeowners</button> : null}
              </div>
              <div className="adlib-filters" role="group" aria-label="Which ads">
                {([["all", "Any"], ["running", `Running ${counts.running}`], ["never", `Never run ${counts.never}`], ["stopped", `Stopped ${counts.stopped}`]] as Array<[Filter, string]>).map(([k, label]) => (
                  <button key={k} type="button" className="adlib-pill" aria-pressed={filter === k} onClick={() => setFilter(k)} data-filter={k}>{label}</button>
                ))}
                <input className="adlib-search" type="search" placeholder="Find an ad" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find an ad" id="adlib-search" />
                {hiddenCount ? <label className="adlib-check"><input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} /> Hidden ({hiddenCount})</label> : null}
              </div>
            </div>
            {shown.length ? (
              <div className="adlib-grid">
                {shown.map((a) => <AdCard key={a.id} ad={a} color={a.product ? productOf.get(a.product)?.color ?? "#8A8F98" : "#8A8F98"} productName={a.product ? productOf.get(a.product)?.name ?? a.product : a.audience === "homeowners" ? "For homeowners" : "Whole JobFlex"} onRun={() => setRunFor(a.id)} products={data.products} replacedTitle={a.replacedBy ? byId.get(a.replacedBy)?.title ?? null : null} replacesTitle={a.replaces ? byId.get(a.replaces)?.title ?? null : null} />)}
              </div>
            ) : (
              <p className="ads-empty">No ad fits these filters.</p>
            )}
          </section>
        </>
      )}

      {runAd ? <RunPanel ad={runAd} data={data} onClose={() => setRunFor(null)} /> : null}
      {adding ? <AddPanel data={data} onClose={() => setAdding(false)} /> : null}
    </div>
  );
}

const shortTitle = (t: string) => t.replace(/^[^-]+ - /, "");
const hasFiles = (a: LibraryAd) => Object.values(a.files).some((f) => f?.video);

/* ── one film ──────────────────────────────────────────────────────────────── */

function AdCard({ ad, color, productName, onRun, products, replacedTitle, replacesTitle }: {
  ad: LibraryAd; color: string; productName: string; onRun: () => void; products: LibraryPage["products"]; replacedTitle: string | null; replacesTitle: string | null;
}) {
  const act = useAct();
  const sizes = (Object.keys(ad.files) as AdSize[]).filter((s) => ad.files[s]?.video || ad.files[s]?.poster);
  const [size, setSize] = useState<AdSize>(sizes.includes("4x5") ? "4x5" : sizes[0] ?? "4x5");
  const [playing, setPlaying] = useState(false);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const f = ad.files[size];
  const live = ad.metaAds.filter((m) => isLive(m.effective));
  const r = ad.results;
  return (
    <article className={`adlib-card ${ad.hidden ? "is-hidden" : ""}`} id={`ad-${ad.id}`} data-ad={ad.id} data-state={ad.state} style={{ borderTopColor: color }}>
      <div className={`adlib-film adlib-film-${size}`}>
        {playing && f?.video ? (
          <video src={f.video} poster={f.poster ?? undefined} controls autoPlay playsInline onEnded={() => setPlaying(false)} data-ad-video />
        ) : f?.poster ? (
          <button type="button" className="adlib-poster" onClick={() => f.video && setPlaying(true)} disabled={!f.video} aria-label={`Play ${ad.title}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a short signed link to a private file, not an optimisable asset */}
            <img src={f.poster} alt="" loading="lazy" />
            {f.video ? <span className="adlib-play" aria-hidden>▶</span> : null}
          </button>
        ) : (
          <div className="adlib-nofilm">{f?.video ? <button type="button" className="ads-btn ads-quiet" onClick={() => setPlaying(true)}>Play</button> : "Not in the file store yet"}</div>
        )}
        {sizes.length > 1 ? (
          <div className="adlib-sizes" role="group" aria-label="Size">
            {sizes.map((s) => <button key={s} type="button" aria-pressed={size === s} onClick={() => { setSize(s); setPlaying(false); }} title={AD_SIZE_WORDS[s]}>{AD_SIZE_SHORT[s]}</button>)}
          </div>
        ) : null}
      </div>
      <div className="adlib-body">
        <h3 className="adlib-title">{ad.title}</h3>
        <div className="ads-chips">
          <span className="ads-chip"><i className="ads-dot" style={{ background: color }} aria-hidden />{productName}</span>
          <span className="ads-chip ads-chip-quiet">{secs(ad.seconds)}</span>
          <span className="ads-chip ads-chip-quiet">{day(ad.madeOn)}</span>
          {ad.voice ? <span className="ads-chip ads-chip-quiet">{ad.voice === "man" ? "Man's voice" : "Woman's voice"}</span> : null}
          {ad.aiPresenter ? <span className="ads-chip">AI presenter</span> : null}
          {ad.source === "uploaded" ? <span className="ads-chip ads-chip-quiet">Uploaded</span> : null}
        </div>
        <p className={`adlib-state ${STATE_CLASS[ad.state]}`} data-ad-state>{ad.stateWords}</p>
        {ad.metaAds.length ? (
          <p className="adlib-results" data-ad-results>
            <span><b>{usd(r.spendCents)}</b> spent</span>
            <span><b>{r.clicks.toLocaleString("en-US")}</b> clicks{r.impressions ? ` · ${((r.clicks / r.impressions) * 100).toFixed(1)}%` : ""}</span>
            <span><b>{r.signups}</b> sign-up{r.signups === 1 ? "" : "s"}{r.signups ? ` · ${usd(Math.round(r.spendCents / r.signups))} each` : ""}</span>
            {r.paying ? <span><b>{r.paying}</b> paying</span> : null}
          </p>
        ) : null}
        <p className="adlib-story">{ad.story}</p>
        {replacedTitle ? <p className="adlib-flag">Replaced by &ldquo;{replacedTitle}&rdquo;{live.length ? ". It still runs: run the new one, then pause this." : "."}</p> : null}
        {replacesTitle ? <p className="adlib-flag adlib-flag-new">Replaces &ldquo;{replacesTitle}&rdquo;.</p> : null}
        {ad.aiPresenter ? <p className="adlib-flag">Made with an AI presenter: after it&apos;s made, turn on Meta&apos;s &ldquo;AI info&rdquo; label for this ad in Ads Manager.</p> : null}
        {ad.run?.step === "failed" ? <RunError run={ad.run} /> : null}
        {ad.run && ad.run.step !== "failed" && ad.run.step !== "done" ? <RunProgress initial={ad.run} /> : null}

        {open && ad.metaAds.length ? (
          <ul className="adlib-where" data-where>
            {ad.metaAds.map((m) => <WhereRow key={m.id} m={m} />)}
          </ul>
        ) : null}
        {editing ? <EditWords ad={ad} products={products} onDone={() => setEditing(false)} /> : null}
        <Note m={act.msg} />
        <div className="ads-acts adlib-acts">
          <button type="button" className="ads-btn" onClick={onRun} disabled={!hasFiles(ad)} data-run>Run this ad</button>
          {ad.metaAds.length ? <button type="button" className="ads-link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide where it runs" : `Where it runs (${ad.metaAds.length})`}</button> : null}
          <button type="button" className="ads-link" onClick={() => setEditing(!editing)} aria-expanded={editing}>Words</button>
          <button type="button" className="ads-link" disabled={act.pending} onClick={() => act.run(() => editLibraryAd(ad.id, { hidden: !ad.hidden }))}>{ad.hidden ? "Show" : "Hide"}</button>
        </div>
      </div>
    </article>
  );
}

function WhereRow({ m }: { m: MetaAdRow }) {
  const act = useAct();
  const on = /^ACTIVE$/i.test(m.status);
  return (
    <li data-meta-ad={m.id}>
      <div>
        <b>{m.campaignName || "Campaign"}</b> › {m.adsetName || "Ad set"} <small>· {m.accountName}{m.runId ? " · run from here" : ""}</small>
        <small className="adlib-where-line">{deliveryWords(m.effective)} · {usd(m.spendCents)} · {m.clicks.toLocaleString("en-US")} clicks · {m.signups} sign-up{m.signups === 1 ? "" : "s"}{m.createdAt ? ` · since ${day(m.createdAt)}` : ""}</small>
      </div>
      <button type="button" className="ads-btn ads-quiet" disabled={act.pending} onClick={() => act.run(() => setLibraryAdStatus(m.accountId, m.id, on ? "PAUSED" : "ACTIVE"))} data-toggle-ad>
        {act.pending ? "…" : on ? "Pause" : "Start"}
      </button>
      <Note m={act.msg} />
    </li>
  );
}

function EditWords({ ad, products, onDone }: { ad: LibraryAd; products: LibraryPage["products"]; onDone: () => void }) {
  const act = useAct();
  const [w, setW] = useState<AdWords>(ad.words);
  const [product, setProduct] = useState<string>(ad.product ?? "");
  return (
    <form className="ads-form adlib-edit" onSubmit={(e) => { e.preventDefault(); act.run(() => editLibraryAd(ad.id, { words: w, product: product || null }), onDone); }}>
      <WordsFields w={w} setW={setW} idPrefix={`edit-${ad.id}`} />
      <label>Product
        <select className="ads-select" value={product} onChange={(e) => setProduct(e.target.value)} id={`edit-${ad.id}-product`}>
          <option value="">Whole JobFlex</option>
          {products.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
        </select>
      </label>
      <div className="ads-acts">
        <button type="submit" className="ads-btn" disabled={act.pending}>{act.pending ? "Saving…" : "Save"}</button>
        <button type="button" className="ads-link" onClick={onDone}>Cancel</button>
      </div>
      <Note m={act.msg} />
    </form>
  );
}

function WordsFields({ w, setW, idPrefix }: { w: AdWords; setW: (w: AdWords) => void; idPrefix: string }) {
  return (
    <>
      <label className="ads-wide">Text above the video <small className="adlib-count">{w.primary.length} / 125 shown before &ldquo;more&rdquo;</small>
        <textarea id={`${idPrefix}-primary`} rows={3} value={w.primary} maxLength={2000} onChange={(e) => setW({ ...w, primary: e.target.value })} />
      </label>
      <label>Headline <small className="adlib-count">{w.headline.length} / 40</small>
        <input id={`${idPrefix}-headline`} value={w.headline} maxLength={255} onChange={(e) => setW({ ...w, headline: e.target.value })} />
      </label>
      <label>Description (optional)
        <input id={`${idPrefix}-description`} value={w.description ?? ""} maxLength={255} onChange={(e) => setW({ ...w, description: e.target.value || undefined })} />
      </label>
    </>
  );
}

/* ── a launch under way ─────────────────────────────────────────────────── */

const STEPS: Array<[AdRun["step"], string]> = [["uploading", "Sending the video to Meta"], ["processing", "Meta is processing the video"], ["making", "Making the ad"], ["done", "Done"]];

function RunSteps({ run }: { run: AdRun }) {
  const at = STEPS.findIndex(([s]) => s === run.step);
  return (
    <ol className="adlib-steps" data-run-step={run.step}>
      {STEPS.map(([s, label], i) => (
        <li key={s} className={run.step === "failed" ? "" : i < at || run.step === "done" ? "is-done" : i === at ? "is-now" : ""}>{label}</li>
      ))}
    </ol>
  );
}

/** Asks for the next step every few seconds until Meta has the ad (or says why not). */
function useRunPoll(initial: AdRun | null) {
  const router = useRouter();
  const [run, setRun] = useState<AdRun | null>(initial);
  const [err, setErr] = useState<string | null>(null);
  const busy = useRef(false);
  useEffect(() => {
    if (!run || run.step === "done" || run.step === "failed") return;
    const t = setTimeout(async () => {
      if (busy.current) return;
      busy.current = true;
      const r = await advanceLibraryRun(run.id).catch(() => ({ ok: false as const, error: "The connection dropped — it carries on when you reload." }));
      busy.current = false;
      if (r.ok) {
        setRun(r.run);
        if (r.run.step === "done" || r.run.step === "failed") router.refresh();
      } else setErr(r.error);
    }, run.step === "processing" ? 5000 : 1500);
    return () => clearTimeout(t);
  }, [run, router]);
  return { run, setRun, err };
}

function RunProgress({ initial }: { initial: AdRun }) {
  const { run, err } = useRunPoll(initial);
  if (!run) return null;
  return (
    <div className="adlib-progress" role="status">
      <RunSteps run={run} />
      {err ? <p className="ads-error">{err}</p> : null}
    </div>
  );
}

function RunError({ run }: { run: AdRun }) {
  const act = useAct();
  return (
    <div className="adlib-progress">
      <p className="ads-error" role="alert">{run.error ?? "The last try did not finish."}</p>
      <div className="ads-acts">
        <button type="button" className="ads-btn ads-quiet" disabled={act.pending} onClick={() => act.run(async () => { const r = await advanceLibraryRun(run.id); return r.ok ? { ok: true, note: r.run.step === "done" ? "The ad is in Meta." : "Carrying on…" } : r; })} data-retry>
          {act.pending ? "Trying…" : "Try again"}
        </button>
      </div>
      <Note m={act.msg} />
    </div>
  );
}

/* ── Run this ad ─────────────────────────────────────────────────────────── */

/** A side sheet over the whole admin (the top bar and the sidebar are their own layers, so a sheet drawn inside the
 *  page would sit under them): put on <body>, inside the page's own root classes so its styles still apply. */
function Sheet({ children, label, data }: { children: ReactNode; label: string; data: string }) {
  return createPortal(
    <div className="jf-ads jf-adlib adlib-portal">
      <div className="adlib-sheet" role="dialog" aria-modal="true" aria-labelledby={label} {...{ [data]: "" }}>
        <div className="adlib-sheet-in">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

function useEsc(onClose: () => void) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
}

function RunPanel({ ad, data, onClose }: { ad: LibraryAd; data: LibraryPage; onClose: () => void }) {
  useEsc(onClose);
  const runnable = data.accounts.filter((a) => a.canRun);
  const firstAccount = runnable.find((a) => a.productKey && a.productKey === ad.product) ?? runnable.find((a) => a.status === "CONNECTED") ?? runnable[0] ?? null;
  const [accountId, setAccountId] = useState<string>(firstAccount?.id ?? "");
  const [adsets, setAdsets] = useState<AdSetChoice[] | null>(null);
  const [adsetsErr, setAdsetsErr] = useState<string | null>(null);
  const [adsetId, setAdsetId] = useState<string>("");
  const [tpl, setTpl] = useState<{ template: AdTemplate; from: string; fromName: string | null } | null>(null);
  const [tplErr, setTplErr] = useState<string | null>(null);
  const [words, setWords] = useState<AdWords>(ad.words);
  const [link, setLink] = useState(ad.link);
  const [linkFrom, setLinkFrom] = useState<string>("this ad's own landing");
  const [cta, setCta] = useState(ad.cta ?? (ad.audience === "homeowners" ? "LEARN_MORE" : "SIGN_UP"));
  const [pageId, setPageId] = useState("");
  const withFiles = (Object.keys(ad.files) as AdSize[]).filter((s) => ad.files[s]?.video);
  const [sizes, setSizes] = useState<AdSize[]>(withFiles);
  const [startNow, setStartNow] = useState(true);
  const [sure, setSure] = useState(false);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const { run, setRun } = useRunPoll(null);
  const acc = data.accounts.find((a) => a.id === accountId) ?? null;
  const set = adsets?.find((s) => s.id === adsetId) ?? null;
  const productByWord = (w: string | null) => (w ? data.products.find((p) => p.landingKeys.includes(w))?.key ?? null : null);

  useEffect(() => {
    if (!accountId) return;
    let gone = false;
    libraryAdSets(accountId, ad.product).then((r) => {
      if (gone) return;
      if (r.ok) { setAdsets(r.adsets); setAdsetId(r.adsets.find((s) => s.suggested)?.id ?? r.adsets[0]?.id ?? ""); } else setAdsetsErr(r.error);
    }).catch(() => !gone && setAdsetsErr("Meta did not answer — try again."));
    return () => { gone = true; };
  }, [accountId, ad.product]);

  useEffect(() => {
    if (!accountId || !adsetId) return;
    let gone = false;
    libraryTemplate(accountId, adsetId, ad.product).then((r) => {
      if (gone) return;
      if (!r.ok) { setTplErr(r.error); return; }
      setTpl(r);
      const t = r.template;
      setPageId(t.pageId ?? "");
      if (t.cta && !ad.cta) setCta(t.cta);
      // The ad set's own link when it sells the same thing (it already works there); else this ad's own landing.
      const same = t.link && (productByWord(linkWord(t.link)) ?? null) === (ad.product ?? null) && ad.audience !== "homeowners";
      if (t.link && same) { setLink(cleanLink(t.link) ?? t.link); setLinkFrom("the ad running there now"); } else { setLink(ad.link); setLinkFrom("this ad's own landing"); }
    }).catch(() => !gone && setTplErr("Meta did not answer — try again."));
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per ad set
  }, [accountId, adsetId]);

  const lead = !!tpl?.template.leadFormId;
  const twoSizes = sizes.includes("9x16") && (sizes.includes("4x5") || sizes.includes("1x1"));
  const placementsWord = lead ? "The ad set's ads use an instant form, so it goes in with one size (4:5)." : set?.dynamic ? "This ad set uses dynamic creative, so it goes in with one size (4:5)." : twoSizes ? "Both sizes in one ad: 9:16 in Reels and Stories, 4:5 everywhere else." : `One size: ${sizes.map((s) => AD_SIZE_WORDS[s]).join(", ")}.`;
  const ready = !!acc && !!set && /^\d{3,30}$/.test(pageId) && !!words.primary.trim() && !!words.headline.trim() && sizes.length > 0 && !!link.trim();

  const go = () => start(async () => {
    setErr(null);
    const r = await runLibraryAd({
      adId: ad.id, accountId, adsetId, adsetName: set?.name ?? "", campaignName: set?.campaignName ?? "", sizes, words, link, cta, urlTags: tpl?.template.urlTags ?? null,
      pageId, igUserId: tpl?.template.igUserId ?? null, leadFormId: tpl?.template.leadFormId ?? null, startNow, dynamic: !!set?.dynamic,
    }).catch(() => ({ ok: false as const, error: "The connection dropped — try again." }));
    if (r.ok) setRun(r.run); else setErr(r.error);
  });

  return (
    <Sheet label="adlib-run-title" data="data-run-panel">
        <div className="adlib-sheet-head">
          <div>
            <div className="kicker">Run this ad</div>
            <h2 id="adlib-run-title">{ad.title}</h2>
          </div>
          <button type="button" className="ads-link" onClick={onClose}>Close</button>
        </div>

        {run ? (
          <div className="adlib-progress" data-run-result={run.step}>
            <RunSteps run={run} />
            {run.step === "done" ? (
              <p className="ads-note" role="status">
                {run.startNow ? "The ad is in Meta and starts as soon as Meta approves it, usually within a day." : "The ad is in Meta, paused. Start it here or in Ads Manager when you're ready."}{" "}
                {run.mode === "placements" ? "Both sizes are in it." : run.size ? `It runs the ${AD_SIZE_SHORT[run.size]} film.` : ""}
                {set && !/^ACTIVE$/i.test(set.effective) ? ` Its ad set is ${deliveryWords(set.effective).toLowerCase()}, so nothing shows until you start that in Ads Manager.` : ""}
              </p>
            ) : run.step === "failed" ? (
              <p className="ads-error" role="alert">{run.error}</p>
            ) : (
              <p className="ads-hint">You can close this. It carries on, and the card shows each step.</p>
            )}
            {run.step === "failed" ? <button type="button" className="ads-btn" onClick={() => advanceLibraryRun(run.id).then((r) => r.ok && setRun(r.run))}>Try again</button> : null}
            {run.step === "done" ? <button type="button" className="ads-btn" onClick={onClose}>Close</button> : null}
          </div>
        ) : !runnable.length ? (
          <p className="ads-warn">No connected Meta account has a key to run ads with. Connect one in Advertising → Meta accounts.</p>
        ) : (
          <form className="ads-form adlib-run" onSubmit={(e) => { e.preventDefault(); if (sure) go(); else setSure(true); }}>
            <label className="ads-wide">Meta account
              <select className="ads-select" value={accountId} onChange={(e) => { setAccountId(e.target.value); setSure(false); setAdsets(null); setAdsetsErr(null); setAdsetId(""); setTpl(null); setTplErr(null); }} id="run-account">
                {runnable.map((a) => <option key={a.id} value={a.id}>{a.name}{a.productName ? ` · ${a.productName}` : ""}{a.productKey && a.productKey === ad.product ? " (this ad's product)" : ""}</option>)}
              </select>
            </label>
            <fieldset className="ads-wide" data-adsets>
              <legend>Ad set it goes in</legend>
              {adsetsErr ? <p className="ads-error">{adsetsErr}</p> : !adsets ? <p className="ads-hint">Reading the ad sets from Meta…</p> : !adsets.length ? (
                <p className="ads-warn">This account has no ad set yet. Make a campaign with one ad set and its budget in Ads Manager, and it shows here.</p>
              ) : (
                <div className="adlib-adsets">
                  {adsets.map((s) => (
                    <label key={s.id} className={`adlib-adset ${adsetId === s.id ? "is-on" : ""}`} data-adset={s.id}>
                      <input type="radio" name="adset" value={s.id} checked={adsetId === s.id} onChange={() => { setAdsetId(s.id); setSure(false); setTpl(null); setTplErr(null); }} />
                      <span>
                        <span className="adlib-adset-top"><b>{s.name}</b>{s.suggested ? <em className="adlib-badge">Suggested</em> : null}</span>
                        <small>{s.campaignName} · {deliveryWords(s.effective)}{s.budget ? ` · ${s.budget}` : ""}{s.spend30Cents ? ` · ${usd(s.spend30Cents)} in 30 days` : ""}</small>
                        {s.note ? <small className="adlib-adset-note">{s.note}</small> : null}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
            {tplErr ? <p className="ads-error">{tplErr}</p> : null}
            {tpl ? (
              <p className="ads-hint ads-wide" data-template={tpl.from}>
                {tpl.from === "adset" ? `Copies the Page${tpl.template.igUserId ? ", the Instagram account" : ""}, the button and the tracking from “${tpl.fromName ?? "the ad there"}”.` : tpl.from === "account" ? `This ad set has no ad yet; the Page comes from “${tpl.fromName ?? "another ad"}” in this account.` : tpl.from === "page" ? `Runs from the Page “${tpl.fromName ?? pageId}”.` : "No ad in this account to copy a Page from. Type the Facebook Page id below."}
                {lead ? " The ads there use an instant form, and this one will too." : ""}
              </p>
            ) : null}

            <WordsFields w={words} setW={(w) => { setWords(w); setSure(false); }} idPrefix="run" />
            {tpl?.template.words && (tpl.template.words.primary !== words.primary || tpl.template.words.headline !== words.headline) ? (
              <div className="ads-acts ads-wide"><button type="button" className="ads-link" onClick={() => setWords({ primary: tpl.template.words!.primary || words.primary, headline: tpl.template.words!.headline || words.headline, description: tpl.template.words!.description })}>Use the words of the ad running there now</button></div>
            ) : null}
            <label className="ads-wide">Link <small className="adlib-count">from {linkFrom}</small>
              <input id="run-link" value={link} onChange={(e) => { setLink(e.target.value); setSure(false); }} />
            </label>
            <label>Button
              <select className="ads-select" value={cta} onChange={(e) => setCta(e.target.value)} id="run-cta">
                {[...new Set([cta, ...CTA_TYPES])].map((c) => <option key={c} value={c}>{CTA_WORDS[c] ?? c}</option>)}
              </select>
            </label>
            <label>Facebook Page id
              <input id="run-page" value={pageId} onChange={(e) => setPageId(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder="from the ad there" />
            </label>
            <fieldset className="ads-wide">
              <legend>Sizes</legend>
              <div className="adlib-row">
                {withFiles.map((s) => (
                  <label key={s} className="adlib-check"><input type="checkbox" checked={sizes.includes(s)} onChange={(e) => setSizes(e.target.checked ? [...sizes, s] : sizes.filter((x) => x !== s))} /> {AD_SIZE_WORDS[s]}</label>
                ))}
              </div>
              <small className="ads-hint">{placementsWord}</small>
            </fieldset>
            <fieldset className="ads-wide">
              <legend>When</legend>
              <div className="adlib-row">
                <label className="adlib-check"><input type="radio" name="when" checked={startNow} onChange={() => setStartNow(true)} /> Start it now (after Meta&apos;s review)</label>
                <label className="adlib-check"><input type="radio" name="when" checked={!startNow} onChange={() => setStartNow(false)} /> Add it paused</label>
              </div>
            </fieldset>
            {ad.aiPresenter ? <p className="ads-warn ads-wide">This film has an AI presenter. After it&apos;s made, turn on &ldquo;AI info&rdquo; for it in Ads Manager. Meta&apos;s API can&apos;t set that label.</p> : null}
            {ad.replacedBy ? <p className="ads-warn ads-wide">A newer cut replaces this film. Run that one unless you mean to test the old one.</p> : null}
            {sure && set ? (
              <p className="ads-note ads-wide" data-confirm>
                Adds one new ad to <b>{set.name}</b> in <b>{set.campaignName}</b>{set.budget ? ` (${set.budget})` : ""}{startNow ? ", started" : ", paused"}. The budget stays as it is. Meta shares it among the ads in that ad set.
              </p>
            ) : null}
            {err ? <p className="ads-error" role="alert">{err}</p> : null}
            <div className="ads-acts">
              <button type="submit" className="ads-btn" disabled={!ready || pending} data-run-go>{pending ? "Sending…" : sure ? (startNow ? "Yes, run it" : "Yes, add it paused") : "Run this ad"}</button>
              <button type="button" className="ads-link" onClick={onClose}>Cancel</button>
            </div>
          </form>
        )}
    </Sheet>
  );
}

/* ── Add an ad ───────────────────────────────────────────────────────────── */

interface Picked { file: File; size: AdSize | null; width: number; height: number; seconds: number; poster: Blob | null; posterUrl: string | null }

/** The file's own shape, length and a picture from its first second. */
async function readVideo(file: File): Promise<Picked> {
  const url = URL.createObjectURL(file);
  try {
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    v.src = url;
    await new Promise<void>((res, rej) => { v.onloadedmetadata = () => res(); v.onerror = () => rej(new Error("unreadable")); setTimeout(() => rej(new Error("timeout")), 15000); });
    const width = v.videoWidth;
    const height = v.videoHeight;
    const seconds = Number.isFinite(v.duration) ? v.duration : 0;
    let poster: Blob | null = null;
    try {
      v.currentTime = Math.min(1, seconds / 3 || 0);
      await new Promise<void>((res) => { v.onseeked = () => res(); setTimeout(res, 4000); });
      const c = document.createElement("canvas");
      const scale = Math.min(1, 1080 / Math.max(width, height));
      c.width = Math.round(width * scale);
      c.height = Math.round(height * scale);
      c.getContext("2d")?.drawImage(v, 0, 0, c.width, c.height);
      poster = await new Promise<Blob | null>((res) => c.toBlob(res, "image/jpeg", 0.86));
    } catch {
      poster = null;
    }
    return { file, size: sizeOf(width, height), width, height, seconds, poster, posterUrl: poster ? URL.createObjectURL(poster) : null };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function sendFile(pathname: string, body: Blob, contentType: string, onPct: (n: number) => void): Promise<string> {
  const t = await fetch("/api/admin/ad-library/ticket", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pathname, contentType, bytes: body.size }) });
  const j = (await t.json().catch(() => ({}))) as { mode?: string; uploadUrl?: string; error?: string };
  if (!t.ok) throw new Error(j.error || "The upload was refused.");
  if (j.mode === "blob") {
    const put = await upload(pathname, body, { access: "private", handleUploadUrl: "/api/admin/ad-library/token", contentType, multipart: body.size > 8 * 1024 * 1024, onUploadProgress: (p) => onPct(Math.round(p.percentage)) });
    return put.url;
  }
  if (j.mode === "local" && j.uploadUrl) {
    return new Promise((res, rej) => {
      const x = new XMLHttpRequest();
      x.open("PUT", j.uploadUrl!);
      x.setRequestHeader("Content-Type", contentType);
      x.upload.onprogress = (e) => e.lengthComputable && onPct(Math.round((e.loaded / e.total) * 100));
      x.onload = () => { try { const r = JSON.parse(x.responseText) as { url?: string; error?: string }; if (x.status < 300 && r.url) res(r.url); else rej(new Error(r.error || "The upload failed.")); } catch { rej(new Error("The upload failed.")); } };
      x.onerror = () => rej(new Error("The connection dropped — try again."));
      x.send(body);
    });
  }
  throw new Error(j.error || "JobFlex's file store isn't set up on this server.");
}

function AddPanel({ data, onClose }: { data: LibraryPage; onClose: () => void }) {
  useEsc(onClose);
  const router = useRouter();
  const [picked, setPicked] = useState<Picked[]>([]);
  const [reading, setReading] = useState(false);
  const [title, setTitle] = useState("");
  const [product, setProduct] = useState<string>("");
  const [productTouched, setProductTouched] = useState(false);
  const [audience, setAudience] = useState<"contractors" | "homeowners">("contractors");
  const [story, setStory] = useState("");
  const [words, setWords] = useState<AdWords>({ primary: "", headline: "" });
  const [pct, setPct] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [writing, setWriting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const products = data.products.map((p) => ({ key: p.key, name: p.name, landingKeys: p.landingKeys }));

  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    setErr(null);
    setReading(true);
    const got: Picked[] = [];
    for (const f of [...files].slice(0, 4)) {
      if (!/^video\//.test(f.type) && !/\.(mp4|mov|m4v)$/i.test(f.name)) { setErr(`${f.name} is not a video.`); continue; }
      try { got.push(await readVideo(f)); } catch { setErr(`${f.name} could not be read — is it an MP4 or MOV?`); }
    }
    setReading(false);
    const all = [...picked, ...got];
    setPicked(all);
    if (got[0] && !title) {
      const t = titleFromFileName(got[0].file.name);
      setTitle(t);
      if (!productTouched) setProduct(guessProduct(`${t} ${got.map((g) => g.file.name).join(" ")}`, products) ?? "");
    }
  };
  const sizes = picked.map((p) => p.size);
  const dupe = sizes.find((s, i) => s && sizes.indexOf(s) !== i);
  const odd = picked.find((p) => !p.size);
  const ok = picked.length > 0 && !dupe && !odd && title.trim() && words.primary.trim() && words.headline.trim() && !busy;

  const write = async () => {
    setWriting(true);
    setErr(null);
    const r = await writeLibraryWords({ title, story, productName: data.products.find((p) => p.key === product)?.name ?? null, audience }).catch(() => ({ ok: false as const, error: "The AI did not answer — try again." }));
    setWriting(false);
    if (r.ok) setWords(r.words); else setErr(r.error);
  };

  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const id = `up-${Math.random().toString(36).slice(2, 10).replace(/[^a-z0-9]/g, "x")}`;
      const files: Record<string, { video: string; poster: string | null }> = {};
      for (const p of picked) {
        const s = p.size!;
        const type = p.file.type === "video/quicktime" ? "video/quicktime" : "video/mp4";
        const video = await sendFile(`ads/${id}/${s}.mp4`, p.file, type, (n) => setPct((x) => ({ ...x, [s]: n })));
        const poster = p.poster ? await sendFile(`ads/${id}/${s}.jpg`, p.poster, "image/jpeg", () => undefined).catch(() => null) : null;
        files[s] = { video, poster };
      }
      const r = await saveLibraryUpload({ id, title, product: product || null, audience, story, words, seconds: Math.max(...picked.map((p) => p.seconds)), files });
      if (!r.ok) throw new Error(r.error);
      setDone(true);
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "The upload failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet label="adlib-add-title" data="data-add-panel">
        <div className="adlib-sheet-head">
          <div>
            <div className="kicker">Ad library</div>
            <h2 id="adlib-add-title">Add an ad</h2>
          </div>
          <button type="button" className="ads-link" onClick={onClose}>Close</button>
        </div>
        {done ? (
          <>
            <p className="ads-note" role="status">&ldquo;{title}&rdquo; is in the library. Press <b>Run this ad</b> on its card to put it in an ad set.</p>
            <button type="button" className="ads-btn" onClick={onClose}>Close</button>
          </>
        ) : (
          <form className="ads-form adlib-run" onSubmit={(e) => { e.preventDefault(); if (ok) void save(); }}>
            <label className="ads-wide adlib-drop">
              <input type="file" accept="video/mp4,video/quicktime,.mp4,.mov,.m4v" multiple onChange={(e) => { void pick(e.target.files); e.target.value = ""; }} id="add-files" disabled={busy} />
              <span>{reading ? "Reading the video…" : "Choose the video: one file, or one of each size (9:16 for Reels and Stories, 4:5 for feeds)."}</span>
            </label>
            {picked.length ? (
              <ul className="adlib-picked ads-wide">
                {picked.map((p, i) => (
                  <li key={i}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- the browser's own picture of the file */}
                    {p.posterUrl ? <img src={p.posterUrl} alt="" /> : null}
                    <span><b>{p.file.name}</b><small>{p.size ? AD_SIZE_WORDS[p.size] : `${p.width}×${p.height}: a shape Meta's placements don't take`} · {secs(p.seconds)} · {(p.file.size / 1048576).toFixed(1)} MB{p.size && pct[p.size] !== undefined ? ` · ${pct[p.size]}% sent` : ""}</small></span>
                    <button type="button" className="ads-link" onClick={() => setPicked(picked.filter((_, j) => j !== i))} disabled={busy}>Remove</button>
                  </li>
                ))}
              </ul>
            ) : null}
            {dupe ? <p className="ads-error">Two files are {AD_SIZE_SHORT[dupe]} — keep one of each size.</p> : null}
            <label className="ads-wide">Name <input id="add-title" value={title} onChange={(e) => { setTitle(e.target.value); if (!productTouched) setProduct(guessProduct(e.target.value, products) ?? ""); }} placeholder="Deck Studio - What it shows" /></label>
            <label>Product
              <select className="ads-select" value={product} onChange={(e) => { setProduct(e.target.value); setProductTouched(true); }} id="add-product">
                <option value="">Whole JobFlex</option>
                {data.products.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
              </select>
            </label>
            <label>Who it speaks to
              <select className="ads-select" value={audience} onChange={(e) => setAudience(e.target.value as "contractors" | "homeowners")} id="add-audience">
                <option value="contractors">Contractors</option>
                <option value="homeowners">Homeowners</option>
              </select>
            </label>
            <label className="ads-wide">What it shows (optional) <textarea id="add-story" rows={2} value={story} maxLength={600} onChange={(e) => setStory(e.target.value)} /></label>
            <WordsFields w={words} setW={setWords} idPrefix="add" />
            <div className="ads-acts ads-wide">
              <button type="button" className="ads-btn ads-quiet" onClick={() => void write()} disabled={writing || !title.trim()} data-write-words>{writing ? "Writing…" : "Write the words for me"}</button>
            </div>
            {err ? <p className="ads-error" role="alert">{err}</p> : null}
            <div className="ads-acts">
              <button type="submit" className="ads-btn" disabled={!ok} data-add-save>{busy ? "Uploading…" : "Add to the library"}</button>
              <button type="button" className="ads-link" onClick={onClose} disabled={busy}>Cancel</button>
            </div>
          </form>
        )}
    </Sheet>
  );
}
