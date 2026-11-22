import "server-only";
// THE AD LIBRARY — the server half (2026-11-17). Platform admins only (actions/adLibrary and the upload routes check;
// this file trusts its callers). lib/adLibrary/shared holds every decision that can be checked without Meta.
//
// WHERE THINGS LIVE
//   · The films: JobFlex's PRIVATE file store (lib/media/privateStore), `ads/<id>/<size>.mp4` and its opening frame
//     `ads/<id>/<size>.jpg` — the catalog's under fixed names (uploaded once from the owner's Mac), an upload's the
//     same way. A page gets 15-minute read links (lib/media/signedLink); Meta gets a presigned link it fetches once.
//   · The rest in SyncState rows, no new table: `adlib:ad:<id>` an uploaded film, `adlib:edit:<id>` an admin's change
//     to any film (words, product, hidden), `adlib:run:<id>` a launch, `adlib:meta:<accountId>` the account's ads as
//     Meta last told them (refreshed when older than 30 minutes, or by "Read Meta now").
//
// A LAUNCH ("Run this ad") goes in steps, each its own short request, so nothing waits on Meta inside one call:
//   uploading  → each size sent to the account's video library by link (POST /act_<id>/advideos, file_url);
//   processing → Meta transcodes; the page asks every few seconds (GET ?ids=…&fields=status);
//   making     → the creative (both sizes in one ad, else one film), then the ad in the chosen EXISTING ad set,
//                started or paused as the admin chose (POST /act_<id>/adcreatives, /act_<id>/ads);
//   done | failed (in words, with what to do; "Try again" carries on from the step that failed — a video already in
//   Meta is never sent twice, and an ad is never made twice: its name carries the run, and the ad set is read first).
// Budgets, ad sets and campaigns are never created or changed here (the owner's brief, 2026-11-16).

import { randomUUID } from "node:crypto";
import { publicOrigin } from "@/lib/publicUrl";
import { promises as fs } from "node:fs";
import path from "node:path";
import { db } from "@/lib/db";
import { accessKeyFor, ensureAdDefaults } from "@/lib/ads/accounts";
import { graphGet, graphList, graphPost, MetaGraphError } from "@/lib/ads/metaGraph";
import { kindOfUrl, localRoot, presignedGet, privateToken, storageMode } from "@/lib/media/privateStore";
import { mediaHref } from "@/lib/media/signedLink";
import { AD_CATALOG } from "./catalog";
import {
  AD_SIZES, AD_SIZE_SHORT, adNameFor, buildCreative, checkWords, cleanLink, deliveryWords, isCtaType, isLive, landingFor, linkWord, matchLibraryAd, suggestionsFor, templateOf,
  videoIdsOf, withTrackingTags, zeroResults,
  type AdRun, type AdSize, type AdState, type AdTemplate, type AdWords, type CatalogAd, type LibraryAd, type MetaAdRow, type ProductLite, type Suggestion,
} from "./shared";

const KEY_AD = "adlib:ad:";
const KEY_EDIT = "adlib:edit:";
const KEY_RUN = "adlib:run:";
const KEY_META = "adlib:meta:";
const META_STALE_MS = 30 * 60_000;
const MAX_UPLOAD_BYTES = 250 * 1024 * 1024;
export const AD_UPLOAD_MAX_BYTES = MAX_UPLOAD_BYTES;

export type Result<T = null> = { ok: true; value: T; note?: string } | { ok: false; error: string };

// ─── SyncState rows ─────────────────────────────────────────────────────────────────────────────────────────────────

async function readJson<T>(key: string): Promise<T | null> {
  const row = await db.syncState.findUnique({ where: { key } }).catch(() => null);
  if (!row) return null;
  try {
    return JSON.parse(row.cursor) as T;
  } catch {
    return null;
  }
}
async function writeJson(key: string, value: unknown): Promise<void> {
  const cursor = JSON.stringify(value);
  await db.syncState.upsert({ where: { key }, create: { key, cursor }, update: { cursor } });
}
async function readPrefix<T>(prefix: string, take = 500): Promise<Array<{ key: string; value: T; updatedAt: Date }>> {
  const rows = await db.syncState.findMany({ where: { key: { startsWith: prefix } }, orderBy: { updatedAt: "desc" }, take }).catch(() => []);
  const out: Array<{ key: string; value: T; updatedAt: Date }> = [];
  for (const r of rows) {
    try {
      out.push({ key: r.key, value: JSON.parse(r.cursor) as T, updatedAt: r.updatedAt });
    } catch {
      /* a broken row is skipped */
    }
  }
  return out;
}

interface AdEdit { words?: AdWords; product?: string | null; hidden?: boolean; title?: string; page?: string | null; cta?: string | null; by?: string; at?: string }
interface UploadedAd extends CatalogAd { files: Partial<Record<AdSize, { video: string; poster: string | null }>>; addedBy: string; addedAt: string }

// ─── the files ──────────────────────────────────────────────────────────────────────────────────────────────────────

export const adFilePath = (id: string, size: AdSize, ext: "mp4" | "jpg") => `ads/${id}/${size}.${ext}`;
export const isUploadId = (id: string) => /^up-[a-z0-9]{6,16}$/.test(id);

let index: { at: number; files: Map<string, string> } | null = null;

/** Every file under `ads/` in the store: pathname → the URL a row keeps. Read once per 5 minutes per server. */
async function fileIndex(force = false): Promise<Map<string, string>> {
  if (!force && index && Date.now() - index.at < 5 * 60_000) return index.files;
  const files = new Map<string, string>();
  const mode = storageMode();
  if (mode === "blob") {
    const { list } = await import("@vercel/blob");
    let cursor: string | undefined;
    for (let page = 0; page < 10; page++) {
      const r = await list({ prefix: "ads/", cursor, limit: 1000, token: privateToken()! });
      for (const b of r.blobs) files.set(b.pathname, b.url);
      if (!r.hasMore || !r.cursor) break;
      cursor = r.cursor;
    }
  } else if (mode === "local") {
    const root = path.join(localRoot(), "ads");
    const walk = async (dir: string, rel: string) => {
      let names: string[] = [];
      try {
        names = await fs.readdir(dir);
      } catch {
        return;
      }
      for (const n of names) {
        if (n.endsWith(".meta.json")) continue;
        const full = path.join(dir, n);
        const st = await fs.stat(full).catch(() => null);
        if (!st) continue;
        if (st.isDirectory()) await walk(full, `${rel}/${n}`);
        else files.set(`ads${rel}/${n}`, `local:ads${rel}/${n}`);
      }
    };
    await walk(root, "");
  }
  index = { at: Date.now(), files };
  return files;
}
export function forgetFileIndex() {
  index = null;
}

/** The link Meta fetches a file from: a presigned store link (an hour), or on a test copy the page's own link. */
async function linkForMeta(storedUrl: string): Promise<string> {
  const kind = kindOfUrl(storedUrl);
  if (kind === "private-blob") return presignedGet(storedUrl, 60 * 60_000);
  if (kind === "local") {
    const origin = publicOrigin(process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_URL || process.env.NEXTAUTH_URL);
    return `${origin}${mediaHref(storedUrl)}`;
  }
  return storedUrl;
}

// ─── the films, merged ──────────────────────────────────────────────────────────────────────────────────────────────

interface Film { ad: CatalogAd; source: "made" | "uploaded"; hidden: boolean; edited: boolean; stored: Partial<Record<AdSize, { video: string | null; poster: string | null }>>; addedBy?: string; addedAt?: string }

async function films(): Promise<Film[]> {
  const [uploads, edits, idx] = await Promise.all([readPrefix<UploadedAd>(KEY_AD), readPrefix<AdEdit>(KEY_EDIT), fileIndex().catch(() => new Map<string, string>())]);
  const editOf = new Map(edits.map((e) => [e.key.slice(KEY_EDIT.length), e.value]));
  const out: Film[] = [];
  const apply = (ad: CatalogAd): { ad: CatalogAd; hidden: boolean; edited: boolean } => {
    const e = editOf.get(ad.id);
    if (!e) return { ad, hidden: false, edited: false };
    return {
      ad: {
        ...ad,
        ...(e.title ? { title: e.title } : {}),
        ...(e.words ? { words: e.words } : {}),
        ...(e.product !== undefined ? { product: e.product } : {}),
        ...(e.page !== undefined ? { page: e.page ?? undefined } : {}),
        ...(e.cta !== undefined ? { cta: e.cta ?? undefined } : {}),
      },
      hidden: !!e.hidden,
      edited: !!(e.words || e.title || e.product !== undefined),
    };
  };
  for (const c of AD_CATALOG) {
    const stored: Film["stored"] = {};
    for (const s of c.sizes) {
      const video = idx.get(adFilePath(c.id, s, "mp4")) ?? null;
      const poster = idx.get(adFilePath(c.id, s, "jpg")) ?? null;
      stored[s] = { video, poster };
    }
    out.push({ ...apply(c), source: "made", stored });
  }
  for (const u of uploads) {
    const { files: f, addedBy, addedAt, ...ad } = u.value;
    if (!ad?.id || !isUploadId(ad.id)) continue;
    const stored: Film["stored"] = {};
    for (const s of AD_SIZES) if (f?.[s]?.video) stored[s] = { video: f[s]!.video, poster: f[s]!.poster ?? null };
    out.push({ ...apply({ ...ad, sizes: (Object.keys(stored) as AdSize[]), aliases: ad.aliases ?? [] }), source: "uploaded", stored, addedBy, addedAt });
  }
  return out;
}

// ─── the accounts and Meta's view of their ads ─────────────────────────────────────────────────────────────────────

interface AccountLite { id: string; externalId: string; name: string; currency: string | null; status: string; token: string | null; productKey: string | null; productName: string | null }

async function accounts(): Promise<AccountLite[]> {
  const rows = await db.adAccount.findMany({
    orderBy: { createdAt: "asc" },
    select: { id: true, externalId: true, name: true, currency: true, status: true, tokenSource: true, tokenEnc: true, products: { select: { primary: true, product: { select: { key: true, name: true } } } } },
  });
  return rows.map((a) => {
    const p = a.products.find((x) => x.primary) ?? a.products[0];
    return { id: a.id, externalId: a.externalId, name: a.name, currency: a.currency, status: a.status, token: accessKeyFor(a), productKey: p?.product.key ?? null, productName: p?.product.name ?? null };
  });
}

interface SnapAd {
  id: string; name: string; status: string; effective: string; adsetId: string; adsetName: string; campaignId: string; campaignName: string; createdAt: string | null;
  videoIds: string[]; videoNames: string[]; spendCents: number; impressions: number; clicks: number;
}
interface Snapshot { at: string; error: string | null; ads: SnapAd[] }

type GraphAd = {
  id: string; name?: string; status?: string; effective_status?: string; adset_id?: string; campaign_id?: string; created_time?: string;
  adset?: { name?: string }; campaign?: { name?: string }; creative?: unknown;
};
type GraphInsight = { ad_id?: string; spend?: string; impressions?: string; clicks?: string };

/** Words for a Meta error, said for what the admin was doing. */
export function metaWords(e: unknown, doing: "read" | "send" | "make" | "status"): string {
  if (!(e instanceof MetaGraphError)) return e instanceof Error && e.message ? e.message.slice(0, 200) : "Meta did not answer — try again.";
  const code = e.code;
  if (e.kind === "RECONNECT" || code === 190) return "Meta's key for this account has expired or was changed — reconnect it in Meta accounts → Edit.";
  if (code === 200 || code === 10 || code === 294 || code === 283 || code === 270 || e.kind === "NO_ACCESS") {
    return doing === "read"
      ? "Meta's key for this account cannot read its ads — give it access to the ad account (Business settings → Ad accounts → Assign people/partners)."
      : "Meta's key for this account can read but not make ads. In Meta Business settings give it \"Manage campaigns\" on this ad account and a key with the ads_management permission, then paste the key in Meta accounts → Edit.";
  }
  if (e.kind === "RATE_LIMITED" || code === 4 || code === 17 || code === 613 || code === 80004) return "Meta asks JobFlex to slow down for this account — try again in a few minutes.";
  if (code === 389) return "Meta could not fetch the video from JobFlex's file store — try again; if it repeats, the file is missing from the store.";
  if (code === 352 || code === 382 || code === 351) return `Meta refused the video file (${e.message}).`;
  return `Meta said: ${e.message}`;
}

/** Read one account's ads, their lifetime results and their videos' names from Meta, and keep them. */
export async function readMetaAds(accountId: string): Promise<{ ok: boolean; error: string | null; ads: number }> {
  const acc = (await accounts()).find((a) => a.id === accountId);
  if (!acc) return { ok: false, error: "That account is gone.", ads: 0 };
  if (!acc.token) {
    const error = "This account has no Meta key to read with.";
    await writeJson(KEY_META + accountId, { at: new Date().toISOString(), error, ads: [] } satisfies Snapshot);
    return { ok: false, error, ads: 0 };
  }
  try {
    const list = await graphList<GraphAd>(
      `act_${acc.externalId}/ads`,
      {
        fields: "id,name,status,effective_status,adset_id,campaign_id,created_time,adset{name},campaign{name},creative{id,video_id,object_story_spec,asset_feed_spec}",
        effective_status: JSON.stringify(["ACTIVE", "PAUSED", "PENDING_REVIEW", "DISAPPROVED", "PREAPPROVED", "PENDING_BILLING_INFO", "CAMPAIGN_PAUSED", "ADSET_PAUSED", "IN_PROCESS", "WITH_ISSUES", "ARCHIVED"]),
        limit: "100",
      },
      acc.token,
      { maxPages: 6 },
    );
    let insights: GraphInsight[] = [];
    try {
      insights = await graphList<GraphInsight>(`act_${acc.externalId}/insights`, { level: "ad", fields: "ad_id,spend,impressions,clicks", date_preset: "maximum", limit: "500" }, acc.token, { maxPages: 4 });
    } catch {
      /* results are extra; the ads still show */
    }
    const byAd = new Map(insights.filter((r) => r.ad_id).map((r) => [r.ad_id!, r]));
    const vids = [...new Set(list.flatMap((a) => videoIdsOf(a.creative)))];
    const names = new Map<string, string[]>();
    for (let i = 0; i < vids.length; i += 50) {
      try {
        const got = await graphGet<Record<string, { title?: string; name?: string } | undefined>>("", { ids: vids.slice(i, i + 50).join(","), fields: "title" }, acc.token);
        for (const [id, v] of Object.entries(got ?? {})) names.set(id, [v?.title, v?.name].filter((x): x is string => !!x));
      } catch {
        /* a video's name is a help for matching, not needed */
      }
    }
    const ads: SnapAd[] = list.map((a) => {
      const r = byAd.get(a.id);
      const videoIds = videoIdsOf(a.creative);
      return {
        id: a.id, name: a.name ?? "", status: a.status ?? "", effective: a.effective_status ?? "", adsetId: a.adset_id ?? "", adsetName: a.adset?.name ?? "",
        campaignId: a.campaign_id ?? "", campaignName: a.campaign?.name ?? "", createdAt: a.created_time ?? null, videoIds,
        videoNames: videoIds.flatMap((v) => names.get(v) ?? []),
        spendCents: Math.round(Number(r?.spend ?? 0) * 100) || 0, impressions: Number(r?.impressions ?? 0) || 0, clicks: Number(r?.clicks ?? 0) || 0,
      };
    });
    await writeJson(KEY_META + accountId, { at: new Date().toISOString(), error: null, ads } satisfies Snapshot);
    return { ok: true, error: null, ads: ads.length };
  } catch (e) {
    const error = metaWords(e, "read");
    const kept = await readJson<Snapshot>(KEY_META + accountId);
    await writeJson(KEY_META + accountId, { at: new Date().toISOString(), error, ads: kept?.ads ?? [] } satisfies Snapshot);
    return { ok: false, error, ads: kept?.ads.length ?? 0 };
  }
}

/** Every account whose kept read is older than `staleMs` (or missing), one after another. */
export async function refreshStaleMeta(staleMs = META_STALE_MS): Promise<void> {
  const accs = await accounts().catch(() => []);
  for (const a of accs) {
    if (!a.token || a.status === "NO_ACCESS") continue;
    const s = await readJson<Snapshot>(KEY_META + a.id);
    if (s && Date.now() - Date.parse(s.at) < staleMs) continue;
    await readMetaAds(a.id).catch(() => undefined);
  }
}

// ─── the page ───────────────────────────────────────────────────────────────────────────────────────────────────────

export interface LibraryAccount { id: string; externalId: string; name: string; currency: string | null; status: string; canRun: boolean; productKey: string | null; productName: string | null; readAt: string | null; readError: string | null; ads: number }
export interface LibraryPage {
  ready: boolean;
  ads: LibraryAd[];
  products: Array<{ key: string; name: string; color: string; landingKeys: string[]; hasAccount: boolean }>;
  accounts: LibraryAccount[];
  suggestions: Suggestion[];
  storage: "blob" | "local" | "inline";
  /** Films of the catalog whose files are not in the store yet. */
  missingFiles: number;
  staleMeta: boolean;
}

export async function adLibraryPage(): Promise<LibraryPage> {
  const empty: LibraryPage = { ready: false, ads: [], products: [], accounts: [], suggestions: [], storage: storageMode(), missingFiles: 0, staleMeta: false };
  try {
    await ensureAdDefaults();
  } catch {
    return empty;
  }
  const [productRows, accs, list, runs] = await Promise.all([
    db.adProduct.findMany({ where: { archivedAt: null }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { key: true, name: true, color: true, landingKeys: true } }),
    accounts(),
    films(),
    readPrefix<AdRun>(KEY_RUN, 300),
  ]);
  const products: ProductLite[] = productRows.map((p) => ({ key: p.key, name: p.name, color: p.color, landingKeys: p.landingKeys.split(",").map((w) => w.trim()).filter(Boolean) }));
  const snaps = new Map<string, Snapshot>();
  for (const a of accs) {
    const s = await readJson<Snapshot>(KEY_META + a.id);
    if (s) snaps.set(a.id, s);
  }
  const runByMetaAd = new Map<string, AdRun>();
  const runsByAd = new Map<string, AdRun[]>();
  for (const { value: r } of runs) {
    if (r.metaAdId) runByMetaAd.set(r.metaAdId, r);
    const arr = runsByAd.get(r.adId) ?? [];
    arr.push(r);
    runsByAd.set(r.adId, arr);
  }

  // Every Meta ad tied to a film: by a run from this page, else by its videos' names or its own name.
  const keys = list.map((f) => ({ id: f.ad.id, title: f.ad.title, aliases: f.ad.aliases }));
  const tied = new Map<string, MetaAdRow[]>();
  const allIds: string[] = [];
  const allNames: string[] = [];
  for (const a of accs) {
    const s = snaps.get(a.id);
    for (const m of s?.ads ?? []) {
      const run = runByMetaAd.get(m.id) ?? null;
      const filmId = run?.adId ?? matchLibraryAd([...m.videoNames, m.name], keys);
      if (!filmId) continue;
      const row: MetaAdRow = {
        id: m.id, name: m.name, accountId: a.id, accountName: a.name || `act_${a.externalId}`, adsetId: m.adsetId, adsetName: m.adsetName, campaignName: m.campaignName,
        status: m.status, effective: m.effective, createdAt: m.createdAt, spendCents: m.spendCents, impressions: m.impressions, clicks: m.clicks, signups: 0, paying: 0, runId: run?.id ?? null,
      };
      const arr = tied.get(filmId) ?? [];
      arr.push(row);
      tied.set(filmId, arr);
      allIds.push(m.id);
      if (m.name) allNames.push(m.name);
    }
  }
  // Sign-ups whose first ad was one of them (lib/ads/acquisition keeps Meta's ad id, or the ad's name as utm_content).
  if (allIds.length || allNames.length) {
    const acq = await db.acquisition
      .findMany({
        where: { OR: [...(allIds.length ? [{ adExternalId: { in: allIds } }] : []), ...(allNames.length ? [{ utmContent: { in: allNames.slice(0, 900) } }] : [])] },
        select: { adExternalId: true, utmContent: true, organization: { select: { subscription: { select: { status: true, provider: true } } } } },
      })
      .catch(() => []);
    const rows = [...tied.values()].flat();
    const byId = new Map(rows.map((r) => [r.id, r]));
    const byName = new Map(rows.map((r) => [r.name, r]));
    for (const a of acq) {
      const r = (a.adExternalId ? byId.get(a.adExternalId) : undefined) ?? (a.utmContent ? byName.get(a.utmContent) : undefined);
      if (!r) continue;
      r.signups++;
      const sub = a.organization?.subscription;
      if (sub && sub.provider === "STRIPE" && sub.status === "ACTIVE") r.paying++;
    }
  }

  const replacedBy = new Map<string, string>();
  for (const f of list) if (f.ad.replaces) replacedBy.set(f.ad.replaces, f.ad.id);
  let missingFiles = 0;
  const ads: LibraryAd[] = list.map((f) => {
    const metaAds = (tied.get(f.ad.id) ?? []).sort((x, y) => Number(isLive(y.effective)) - Number(isLive(x.effective)) || (y.createdAt ?? "").localeCompare(x.createdAt ?? ""));
    const results = zeroResults();
    for (const m of metaAds) { results.spendCents += m.spendCents; results.impressions += m.impressions; results.clicks += m.clicks; results.signups += m.signups; results.paying += m.paying; }
    const pending = (runsByAd.get(f.ad.id) ?? []).find((r) => r.step !== "done") ?? null;
    let state: AdState = "never";
    if (metaAds.some((m) => /^ACTIVE$/i.test(m.effective))) state = "running";
    else if (metaAds.some((m) => isLive(m.effective))) state = "review";
    else if (pending && pending.step !== "failed") state = "sending";
    else if (metaAds.length) state = "paused";
    else if (pending?.step === "failed") state = "failed";
    const live = metaAds.filter((m) => isLive(m.effective));
    const stateWords =
      state === "running" ? `Running in ${live.length} ad set${live.length === 1 ? "" : "s"}`
      : state === "review" ? "In Meta's review"
      : state === "sending" ? "Being sent to Meta"
      : state === "failed" ? "The last try did not finish"
      : state === "paused" ? `Not running · ${deliveryWords(metaAds[0].effective).toLowerCase()}`
      : "Never run";
    const files: LibraryAd["files"] = {};
    let has = false;
    for (const s of f.ad.sizes) {
      const st = f.stored[s];
      const video = st?.video ? mediaHref(st.video) : null;
      if (video) has = true;
      files[s] = { video, poster: st?.poster ? mediaHref(st.poster) : null };
    }
    if (!has && f.source === "made") missingFiles++;
    return {
      ...f.ad, source: f.source, hidden: f.hidden, edited: f.edited, files, link: landingFor(f.ad, products), state, stateWords, metaAds, results,
      run: pending, replacedBy: replacedBy.get(f.ad.id) ?? null, addedBy: f.addedBy, addedAt: f.addedAt,
    };
  });
  const accountRows: LibraryAccount[] = accs.map((a) => {
    const s = snaps.get(a.id);
    return { id: a.id, externalId: a.externalId, name: a.name || `act_${a.externalId}`, currency: a.currency, status: a.status, canRun: !!a.token, productKey: a.productKey, productName: a.productName, readAt: s?.at ?? null, readError: s?.error ?? null, ads: s?.ads.length ?? 0 };
  });
  const withAccount = new Set(accs.filter((a) => a.productKey).map((a) => a.productKey!));
  const prodOut = products.map((p) => ({ key: p.key, name: p.name, color: p.color ?? "#2D6CDF", landingKeys: p.landingKeys, hasAccount: withAccount.has(p.key) }));
  const staleMeta = accs.some((a) => a.token && (!snaps.get(a.id) || Date.now() - Date.parse(snaps.get(a.id)!.at) > META_STALE_MS));
  return { ready: true, ads, products: prodOut, accounts: accountRows, suggestions: suggestionsFor(ads, prodOut), storage: storageMode(), missingFiles, staleMeta };
}

// ─── the run form: ad sets and what the ad there runs with ───────────────────────────────────────────────────────

export interface AdSetChoice {
  id: string; name: string; status: string; effective: string; campaignId: string; campaignName: string; objective: string | null;
  budget: string | null; optimization: string | null; dynamic: boolean; spend30Cents: number; suggested: boolean; note: string | null;
}

type GraphAdSet = {
  id: string; name?: string; status?: string; effective_status?: string; daily_budget?: string; lifetime_budget?: string; optimization_goal?: string; destination_type?: string;
  is_dynamic_creative?: boolean; campaign?: { id?: string; name?: string; objective?: string; status?: string; daily_budget?: string; lifetime_budget?: string };
};

const budgetWords = (cents: string | undefined, per: "day" | "total", currency: string | null) => {
  const n = Number(cents);
  if (!(n > 0)) return null;
  const v = n / 100;
  const sym = !currency || currency === "USD" ? "$" : `${currency} `;
  return `${sym}${v.toLocaleString("en-US", { maximumFractionDigits: v >= 100 ? 0 : 2 })}${per === "day" ? "/day" : " total"}`;
};

/** The account's ad sets that can take a new ad, the suggested one first. */
export async function adSetsFor(accountId: string, productKey: string | null): Promise<Result<{ adsets: AdSetChoice[] }>> {
  const acc = (await accounts()).find((a) => a.id === accountId);
  if (!acc) return { ok: false, error: "That account is gone." };
  if (!acc.token) return { ok: false, error: "This account has no Meta key — add one in Meta accounts → Edit." };
  let rows: GraphAdSet[];
  try {
    rows = await graphList<GraphAdSet>(
      `act_${acc.externalId}/adsets`,
      {
        fields: "id,name,status,effective_status,daily_budget,lifetime_budget,optimization_goal,destination_type,is_dynamic_creative,campaign{id,name,objective,status,daily_budget,lifetime_budget}",
        effective_status: JSON.stringify(["ACTIVE", "PAUSED", "CAMPAIGN_PAUSED", "IN_PROCESS", "WITH_ISSUES", "PENDING_REVIEW", "PENDING_BILLING_INFO"]),
        limit: "100",
      },
      acc.token,
      { maxPages: 3 },
    );
  } catch (e) {
    return { ok: false, error: metaWords(e, "read") };
  }
  // The last 30 days' spend of each campaign (kept by lib/ads/sync), and which product each campaign sells.
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const camps = await db.adCampaign
    .findMany({ where: { accountId }, select: { externalId: true, product: { select: { key: true } }, stats: { where: { date: { gte: since } }, select: { spendCents: true } } } })
    .catch(() => [] as Array<{ externalId: string; product: { key: string } | null; stats: Array<{ spendCents: number }> }>);
  const spend = new Map(camps.map((c) => [c.externalId, c.stats.reduce((s, x) => s + x.spendCents, 0)]));
  const campProduct = new Map(camps.map((c) => [c.externalId, c.product?.key ?? acc.productKey]));
  const adsets: AdSetChoice[] = rows.map((r) => {
    const cid = r.campaign?.id ?? "";
    const budget = budgetWords(r.daily_budget, "day", acc.currency) ?? budgetWords(r.lifetime_budget, "total", acc.currency) ?? (budgetWords(r.campaign?.daily_budget, "day", acc.currency) ?? budgetWords(r.campaign?.lifetime_budget, "total", acc.currency) ? `Campaign budget ${budgetWords(r.campaign?.daily_budget, "day", acc.currency) ?? budgetWords(r.campaign?.lifetime_budget, "total", acc.currency)}` : null);
    const live = /^ACTIVE$/i.test(r.effective_status ?? "");
    const note = !live ? `${deliveryWords(r.effective_status ?? "")} in Meta — a new ad waits until it is started there.` : r.is_dynamic_creative ? "A dynamic-creative ad set: the ad goes in with one size." : null;
    return {
      id: r.id, name: r.name ?? r.id, status: r.status ?? "", effective: r.effective_status ?? "", campaignId: cid, campaignName: r.campaign?.name ?? "", objective: r.campaign?.objective ?? null,
      budget, optimization: r.optimization_goal ?? null, dynamic: !!r.is_dynamic_creative, spend30Cents: spend.get(cid) ?? 0, suggested: false, note,
    };
  });
  const fits = (a: AdSetChoice) => !productKey || campProduct.get(a.campaignId) === productKey || (campProduct.get(a.campaignId) == null && acc.productKey === productKey);
  adsets.sort((x, y) => Number(/^ACTIVE$/i.test(y.effective)) - Number(/^ACTIVE$/i.test(x.effective)) || Number(fits(y)) - Number(fits(x)) || y.spend30Cents - x.spend30Cents || x.name.localeCompare(y.name));
  if (adsets[0] && /^ACTIVE$/i.test(adsets[0].effective)) adsets[0].suggested = true;
  return { ok: true, value: { adsets } };
}

type GraphCreativeAd = { id: string; name?: string; created_time?: string; effective_status?: string; creative?: unknown };
const CREATIVE_FIELDS = "creative{object_story_spec,asset_feed_spec,url_tags,call_to_action_type,effective_object_story_id,actor_id,instagram_user_id}";

/** What a new ad in this ad set copies: the newest running ad's Page, Instagram account, link, button, form and
 *  tracking words; else any ad of the account; else the first Page the account may promote. */
export async function templateFor(accountId: string, adsetId: string, productKey: string | null): Promise<Result<{ template: AdTemplate; from: "adset" | "account" | "page" | "none"; fromName: string | null }>> {
  const acc = (await accounts()).find((a) => a.id === accountId);
  if (!acc?.token) return { ok: false, error: "This account has no Meta key." };
  // The ad to copy: one that sells the same product as the film (by its link's landing word) first, then a running
  // one, then the newest — an ad set that runs a deck ad and a roof ad gives a deck film the deck ad's link.
  const words = await db.adProduct.findMany({ select: { key: true, landingKeys: true } }).catch(() => [] as Array<{ key: string; landingKeys: string }>);
  const productOfLink = (link: string | null) => {
    const w = linkWord(link);
    return w ? words.find((p) => p.landingKeys.split(",").map((x) => x.trim()).includes(w))?.key ?? null : null;
  };
  const same = (a: GraphCreativeAd) => Number(productOfLink(templateOf(a.creative).link) === productKey);
  const pick = (ads: GraphCreativeAd[]) =>
    [...ads]
      .sort((x, y) => same(y) - same(x) || Number(isLive(y.effective_status ?? "")) - Number(isLive(x.effective_status ?? "")) || (y.created_time ?? "").localeCompare(x.created_time ?? ""))
      .find((a) => templateOf(a.creative).pageId) ?? null;
  try {
    const inSet = await graphList<GraphCreativeAd>(`${adsetId}/ads`, { fields: `id,name,created_time,effective_status,${CREATIVE_FIELDS}`, limit: "25" }, acc.token, { maxPages: 1 });
    const a = pick(inSet);
    if (a) return { ok: true, value: { template: templateOf(a.creative), from: "adset", fromName: a.name ?? null } };
    const inAccount = await graphList<GraphCreativeAd>(`act_${acc.externalId}/ads`, { fields: `id,name,created_time,effective_status,${CREATIVE_FIELDS}`, limit: "25" }, acc.token, { maxPages: 1 });
    const b = pick(inAccount);
    if (b) return { ok: true, value: { template: { ...templateOf(b.creative), words: null }, from: "account", fromName: b.name ?? null } };
    const pages = await graphList<{ id: string; name?: string }>(`act_${acc.externalId}/promote_pages`, { fields: "id,name", limit: "10" }, acc.token, { maxPages: 1 }).catch(() => []);
    if (pages[0]) return { ok: true, value: { template: { pageId: pages[0].id, igUserId: null, link: null, cta: null, leadFormId: null, urlTags: null, words: null }, from: "page", fromName: pages[0].name ?? null } };
    return { ok: true, value: { template: { pageId: null, igUserId: null, link: null, cta: null, leadFormId: null, urlTags: null, words: null }, from: "none", fromName: null } };
  } catch (e) {
    return { ok: false, error: metaWords(e, "read") };
  }
}

// ─── a launch ───────────────────────────────────────────────────────────────────────────────────────────────────────

export interface RunInput {
  adId: string; accountId: string; adsetId: string; adsetName: string; campaignName: string; sizes: AdSize[]; words: AdWords; link: string; cta: string;
  urlTags: string | null; pageId: string; igUserId: string | null; leadFormId: string | null; startNow: boolean; dynamic: boolean;
}

const nowIso = () => new Date().toISOString();
async function saveRun(r: AdRun): Promise<AdRun> {
  r.updatedAt = nowIso();
  await writeJson(KEY_RUN + r.id, r);
  return r;
}

/** Start: check everything, keep the run, send each size to Meta's video library. */
export async function startRun(input: RunInput, by: string): Promise<Result<AdRun>> {
  const film = (await films()).find((f) => f.ad.id === input.adId);
  if (!film) return { ok: false, error: "That ad is not in the library." };
  const acc = (await accounts()).find((a) => a.id === input.accountId);
  if (!acc) return { ok: false, error: "That account is gone." };
  if (!acc.token) return { ok: false, error: "This account has no Meta key — add one in Meta accounts → Edit." };
  if (!/^\d{3,30}$/.test(input.adsetId)) return { ok: false, error: "Pick the ad set it goes in." };
  if (!/^\d{3,30}$/.test(input.pageId)) return { ok: false, error: "No Facebook Page to run it from — the ad set has no ad to copy one from. Type the Page's id." };
  const words = checkWords(input.words);
  if (words) return { ok: false, error: words };
  const link = cleanLink(input.link);
  if (!link) return { ok: false, error: "The link is not a web address." };
  if (!isCtaType(input.cta)) return { ok: false, error: "Pick the button." };
  const sizes = input.sizes.filter((s) => film.stored[s]?.video);
  if (!sizes.length) return { ok: false, error: "This ad's films are not in JobFlex's file store yet." };
  const id = randomUUID().replace(/-/g, "").slice(0, 16);
  const run: AdRun = {
    id, adId: film.ad.id, accountId: acc.id, accountExternalId: acc.externalId, adsetId: input.adsetId, adsetName: input.adsetName.slice(0, 200), campaignName: input.campaignName.slice(0, 200),
    step: "uploading", mode: null, size: null, sizes, videoIds: {}, creativeId: null, metaAdId: null, adName: adNameFor(film.ad.title, id), startNow: input.startNow,
    words: { primary: input.words.primary.trim(), headline: input.words.headline.trim(), ...(input.words.description?.trim() ? { description: input.words.description.trim() } : {}) },
    link, urlTags: withTrackingTags(input.urlTags), cta: input.cta, pageId: input.pageId, igUserId: input.igUserId && /^\d{3,30}$/.test(input.igUserId) ? input.igUserId : null,
    leadFormId: input.leadFormId && /^\d{3,30}$/.test(input.leadFormId) ? input.leadFormId : null, placementsRefused: input.dynamic, error: null, by,
    startedAt: nowIso(), uploadedAt: null, doneAt: null, updatedAt: nowIso(),
  };
  await saveRun(run);
  return uploadStep(run, film, acc);
}

/** One size sent per request (Meta fetches the file while it answers, which can take a while); the page asks again
 *  for the next. When every size is in Meta, on to processing. */
async function uploadStep(run: AdRun, film: Film, acc: AccountLite): Promise<Result<AdRun>> {
  try {
    const s = run.sizes.find((x) => !run.videoIds[x] && film.stored[x]?.video);
    if (s) {
      const fileUrl = await linkForMeta(film.stored[s]!.video!);
      const name = `${film.ad.title} (${AD_SIZE_SHORT[s]})`;
      const r = await graphPost<{ id?: string; video_id?: string }>(`act_${acc.externalId}/advideos`, { file_url: fileUrl, name, title: name }, acc.token!, { timeoutMs: 45_000 });
      const vid = r.video_id ?? r.id;
      if (!vid) throw new Error("Meta took the video but did not say its id.");
      run.videoIds[s] = String(vid);
      run.step = "uploading";
      run.error = null;
      await saveRun(run);
      if (run.sizes.some((x) => !run.videoIds[x] && film.stored[x]?.video)) return { ok: true, value: run };
    }
    run.sizes = run.sizes.filter((x) => run.videoIds[x]);
    if (!run.sizes.length) throw new Error("None of this ad's films is in JobFlex's file store.");
    run.step = "processing";
    run.uploadedAt = nowIso();
    run.error = null;
    return { ok: true, value: await saveRun(run) };
  } catch (e) {
    run.step = "failed";
    run.error = metaWords(e, "send");
    await saveRun(run);
    return { ok: true, value: run };
  }
}

type VideoStatus = { status?: { video_status?: string; processing_progress?: number } };

/** One step on: Meta still processing → say so; ready → make the creative and the ad. */
export async function advanceRun(runId: string): Promise<Result<AdRun>> {
  const run = await readJson<AdRun>(KEY_RUN + runId);
  if (!run) return { ok: false, error: "That launch is gone." };
  if (run.step === "done") return { ok: true, value: run };
  const acc = (await accounts()).find((a) => a.id === run.accountId);
  if (!acc?.token) return { ok: false, error: "This account has no Meta key." };
  const film = (await films()).find((f) => f.ad.id === run.adId);
  if (!film) return { ok: false, error: "That ad is not in the library." };

  // A failed run carries on from where it stopped.
  if (run.step === "failed" || run.step === "uploading") {
    if (run.sizes.some((s) => !run.videoIds[s]) || !run.uploadedAt) {
      run.step = "uploading";
      return uploadStep(run, film, acc);
    }
    run.step = run.creativeId || run.uploadedAt ? "making" : "processing";
    run.error = null;
  }

  if (run.step === "processing") {
    const ids = Object.values(run.videoIds).filter((v): v is string => !!v);
    let ready = false;
    try {
      const got = await graphGet<Record<string, VideoStatus | undefined>>("", { ids: ids.join(","), fields: "status" }, acc.token);
      const states = ids.map((v) => (got?.[v]?.status?.video_status ?? "").toLowerCase());
      if (states.some((s) => s === "error")) {
        run.step = "failed";
        run.error = "Meta could not process the video. Try again; if it repeats, upload the film again on this page.";
        return { ok: true, value: await saveRun(run) };
      }
      ready = states.every((s) => s === "ready");
      if (!ready && states.every((s) => !s)) ready = Date.now() - Date.parse(run.uploadedAt ?? run.startedAt) > 60_000; // Meta did not say: a minute is enough for these short films
    } catch {
      ready = Date.now() - Date.parse(run.uploadedAt ?? run.startedAt) > 60_000;
    }
    if (!ready) {
      if (Date.now() - Date.parse(run.uploadedAt ?? run.startedAt) > 20 * 60_000) {
        run.step = "failed";
        run.error = "Meta is still processing the video after 20 minutes. Press Try again in a while.";
        await saveRun(run);
      }
      return { ok: true, value: run };
    }
    run.step = "making";
    await saveRun(run);
  }

  if (run.step === "making") {
    try {
      // Never twice: an ad of this run already in the ad set (a try that timed out after Meta made it) is taken.
      if (!run.metaAdId) {
        const there = await graphList<{ id: string; name?: string }>(`${run.adsetId}/ads`, { fields: "id,name", limit: "200" }, acc.token, { maxPages: 2 }).catch(() => []);
        const same = there.find((a) => a.name === run.adName);
        if (same) run.metaAdId = same.id;
      }
      if (!run.metaAdId) {
        if (!run.creativeId) {
          const videos: Parameters<typeof buildCreative>[0]["videos"] = {};
          for (const s of run.sizes) {
            const v = run.videoIds[s];
            if (!v) continue;
            const poster = film.stored[s]?.poster;
            videos[s] = { videoId: v, thumbUrl: poster ? await linkForMeta(poster).catch(() => null) : null };
            if (!videos[s]!.thumbUrl) {
              const pic = await graphGet<{ picture?: string }>(v, { fields: "picture" }, acc.token).catch(() => null);
              videos[s]!.thumbUrl = pic?.picture ?? null;
            }
          }
          const base = { name: `${run.adName} · creative`, pageId: run.pageId, igUserId: run.igUserId, videos, words: run.words, link: run.link, cta: run.cta, urlTags: run.urlTags, leadFormId: run.leadFormId };
          let built = buildCreative({ ...base, allowPlacements: !run.placementsRefused });
          let created: { id?: string };
          try {
            created = await graphPost<{ id?: string }>(`act_${acc.externalId}/adcreatives`, built.form, acc.token);
          } catch (e) {
            if (built.mode !== "placements" || (e instanceof MetaGraphError && (e.code === 190 || e.code === 200 || e.code === 10 || e.code === 4 || e.code === 17 || e.code === 613))) throw e;
            // Meta would not take both sizes in one ad: one film.
            run.placementsRefused = true;
            built = buildCreative({ ...base, allowPlacements: false });
            created = await graphPost<{ id?: string }>(`act_${acc.externalId}/adcreatives`, built.form, acc.token);
          }
          if (!created.id) throw new Error("Meta made the creative but did not say its id.");
          run.creativeId = created.id;
          run.mode = built.mode;
          run.size = built.size;
          await saveRun(run);
        }
        const ad = await graphPost<{ id?: string }>(`act_${acc.externalId}/ads`, { name: run.adName, adset_id: run.adsetId, creative: JSON.stringify({ creative_id: run.creativeId }), status: run.startNow ? "ACTIVE" : "PAUSED" }, acc.token);
        if (!ad.id) throw new Error("Meta made the ad but did not say its id.");
        run.metaAdId = ad.id;
      }
      run.step = "done";
      run.doneAt = nowIso();
      run.error = null;
      await saveRun(run);
      // Meta's view of the account, read again so the page shows the new ad.
      await readMetaAds(acc.id).catch(() => undefined);
      return { ok: true, value: run };
    } catch (e) {
      const msg = e instanceof MetaGraphError ? e.message : "";
      if (/not (yet )?ready|still processing|being processed|upload.*(in progress|not complete)/i.test(msg) && Date.now() - Date.parse(run.uploadedAt ?? run.startedAt) < 20 * 60_000) {
        run.step = "processing";
        return { ok: true, value: await saveRun(run) };
      }
      run.step = "failed";
      run.error = metaWords(e, "make");
      return { ok: true, value: await saveRun(run) };
    }
  }
  return { ok: true, value: run };
}

/** Start or pause one Meta ad (one this page made, or one of the library's films made in Ads Manager). */
export async function setMetaAdStatus(accountId: string, metaAdId: string, status: "ACTIVE" | "PAUSED"): Promise<Result> {
  if (!/^\d{3,30}$/.test(metaAdId)) return { ok: false, error: "That is not a Meta ad." };
  const acc = (await accounts()).find((a) => a.id === accountId);
  if (!acc?.token) return { ok: false, error: "This account has no Meta key." };
  const snap = await readJson<Snapshot>(KEY_META + accountId);
  if (!snap?.ads.some((a) => a.id === metaAdId)) {
    const runs = await readPrefix<AdRun>(KEY_RUN, 300);
    if (!runs.some((r) => r.value.metaAdId === metaAdId && r.value.accountId === accountId)) return { ok: false, error: "That ad is not one of this account's library ads." };
  }
  try {
    await graphPost(metaAdId, { status }, acc.token);
  } catch (e) {
    return { ok: false, error: metaWords(e, "status") };
  }
  if (snap) {
    for (const a of snap.ads) if (a.id === metaAdId) { a.status = status; a.effective = status === "PAUSED" ? "PAUSED" : "ACTIVE"; }
    await writeJson(KEY_META + accountId, snap);
  }
  return { ok: true, value: null, note: status === "PAUSED" ? "Paused in Meta." : "Started in Meta — it runs while its ad set and campaign run." };
}

// ─── changes on the page ────────────────────────────────────────────────────────────────────────────────────────────

export async function editAd(id: string, change: AdEdit, by: string): Promise<Result> {
  const exists = AD_CATALOG.some((c) => c.id === id) || (isUploadId(id) && (await readJson(KEY_AD + id)));
  if (!exists) return { ok: false, error: "That ad is not in the library." };
  if (change.words) {
    const w = checkWords(change.words);
    if (w) return { ok: false, error: w };
  }
  const was = (await readJson<AdEdit>(KEY_EDIT + id)) ?? {};
  await writeJson(KEY_EDIT + id, { ...was, ...change, by, at: nowIso() });
  return { ok: true, value: null };
}

export interface UploadInput {
  id: string; title: string; product: string | null; audience: "contractors" | "homeowners"; story: string; words: AdWords; seconds: number;
  files: Partial<Record<AdSize, { video: string; poster: string | null }>>;
}

/** Keep an uploaded film: its files must be in this film's own folder of the store. */
export async function saveUpload(input: UploadInput, by: string): Promise<Result<{ id: string }>> {
  if (!isUploadId(input.id)) return { ok: false, error: "Bad ad id." };
  const title = input.title.trim().slice(0, 160);
  if (!title) return { ok: false, error: "Give the ad a name." };
  const w = checkWords(input.words);
  if (w) return { ok: false, error: w };
  const files: UploadedAd["files"] = {};
  for (const s of AD_SIZES) {
    const f = input.files[s];
    if (!f?.video) continue;
    const ok = (u: string | null) => !u || ((kindOfUrl(u) === "private-blob" || kindOfUrl(u) === "local") && decodeURIComponent(u).includes(`ads/${input.id}/`));
    if (!ok(f.video) || !ok(f.poster)) return { ok: false, error: "A file is not where this ad's files go." };
    files[s] = { video: f.video, poster: f.poster ?? null };
  }
  if (!Object.keys(files).length) return { ok: false, error: "Add at least one video." };
  const was = await readJson<UploadedAd>(KEY_AD + input.id);
  const ad: UploadedAd = {
    id: input.id, title, product: input.product, audience: input.audience, seconds: Math.max(0, Math.round(input.seconds * 10) / 10), madeOn: was?.madeOn ?? nowIso().slice(0, 10),
    sizes: Object.keys(files) as AdSize[], story: input.story.trim().slice(0, 600), words: input.words, aliases: [title], files: { ...(was?.files ?? {}), ...files },
    ...(input.audience === "homeowners" ? { page: "/homeowner", cta: "LEARN_MORE" } : {}), addedBy: was?.addedBy ?? by, addedAt: was?.addedAt ?? nowIso(),
  };
  await writeJson(KEY_AD + input.id, ad);
  return { ok: true, value: { id: input.id } };
}

export async function readRun(runId: string): Promise<AdRun | null> {
  return readJson<AdRun>(KEY_RUN + runId);
}
