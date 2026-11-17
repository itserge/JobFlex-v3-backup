import "server-only";
// ADVERTISING ACCOUNTS — the rows (2026-11-16, multi-account plan part 1). Admin → Advertising → Meta accounts reads
// and changes them through actions/adAccounts (platform admins only); lib/ads/sync fills their figures.
//
// FIRST USE makes the five products (lib/ads/shared DEFAULT_PRODUCTS) and, when the deployment has its Meta account
// (META_AD_ACCOUNT_ID + META_ADS_ACCESS_TOKEN — the one lib/metaAdSpend reads for the investors), adds it as Deck
// Studio's account with the Pixel the site already loads. Nothing else about that account changes: lib/metaAdSpend
// keeps writing the investors' figures from it exactly as before.
//
// HISTORY STAYS: an account with figures can be paused (no more reads) but not deleted; only an account that never
// brought anything in (a mistyped id) can be removed.
import { db } from "@/lib/db";
import { decryptSecret, encryptSecret, isSecretBoxConfigured } from "@/lib/crypto/secretBox";
import {
  ACCOUNT_STATUSES, DEFAULT_PRODUCTS, EXISTING_PIXEL_ID, PIXEL_STATUSES, cleanAccountId, cleanColor, cleanPixelId, cleanProductKey, dayMinus, parseLandingKeys,
  type AccountStatus, type AdAccountRow, type AdAccountsPage, type AdProductRow, type PixelStatus,
} from "@/lib/ads/shared";
import { forgetPixelMap, landingsOfWords, readPixelSetup } from "@/lib/ads/pixelMap";
import { VARIANT_KEYS } from "@/components/v3/landing-e/landing-variants";

export const deploymentAccountId = (): string | null => cleanAccountId(process.env.META_AD_ACCOUNT_ID ?? "");
const deploymentToken = (): string | null => process.env.META_ADS_ACCESS_TOKEN?.trim() || null;

/** The five products, once; an admin's later changes (names, colours, archiving) are never undone. */
export async function ensureDefaultProducts(): Promise<void> {
  const have = new Set((await db.adProduct.findMany({ select: { key: true } })).map((p) => p.key));
  for (const [i, p] of DEFAULT_PRODUCTS.entries()) {
    if (have.has(p.key)) continue;
    await db.adProduct.create({ data: { key: p.key, name: p.name, color: p.color, landingKeys: p.landingKeys.join(","), sortOrder: (i + 1) * 10 } }).catch(() => undefined); // a racing first load made it
  }
}

/** The deployment's own account as Deck Studio's, once. */
export async function ensureDeploymentAccount(): Promise<void> {
  const ext = deploymentAccountId();
  if (!ext || !deploymentToken()) return;
  const found = await db.adAccount.findUnique({ where: { platform_externalId: { platform: "meta", externalId: ext } }, select: { id: true } });
  if (found) return;
  const deck = await db.adProduct.findUnique({ where: { key: "deck" }, select: { id: true } });
  await db.adAccount
    .create({
      data: {
        platform: "meta", externalId: ext, name: "", pixelId: EXISTING_PIXEL_ID, tokenSource: "env",
        pixelStatus: "CONFIGURED", products: deck ? { create: [{ productId: deck.id, primary: true }] } : undefined,
      },
    })
    .catch(() => undefined);
}

export async function ensureAdDefaults(): Promise<void> {
  await ensureDefaultProducts();
  await ensureDeploymentAccount();
}

/** The access key for one account, or null when it has none it can use. Server only — never returned to a page. */
export function accessKeyFor(a: { tokenSource: string; tokenEnc: string | null }): string | null {
  if (a.tokenSource === "own") {
    if (!a.tokenEnc) return null;
    try { return decryptSecret(a.tokenEnc); } catch { return null; }
  }
  return deploymentToken();
}

const asStatus = (s: string): AccountStatus => ((ACCOUNT_STATUSES as readonly string[]).includes(s) ? (s as AccountStatus) : "ERROR");
const asPixel = (s: string): PixelStatus => ((PIXEL_STATUSES as readonly string[]).includes(s) ? (s as PixelStatus) : "ERROR");
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** Everything Admin → Advertising → Meta accounts shows. `ready: false` when the tables are not in this database. */
export async function adAccountsPage(): Promise<AdAccountsPage> {
  const deploymentConnected = !!(deploymentAccountId() && deploymentToken());
  const canKeepOwnKeys = isSecretBoxConfigured();
  try {
    await ensureAdDefaults();
  } catch {
    return { products: [], accounts: [], deploymentConnected, canKeepOwnKeys, ready: false, firstAds: null, defaultPixel: EXISTING_PIXEL_ID, industries: [...VARIANT_KEYS] };
  }
  const since = dayMinus(new Date().toISOString().slice(0, 10), 29);
  const [products, accounts, spend, campaignSpend] = await Promise.all([
    db.adProduct.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include: { _count: { select: { accounts: true } } } }),
    db.adAccount.findMany({
      orderBy: { createdAt: "asc" },
      include: {
        products: { include: { product: { select: { id: true, key: true, name: true, color: true, sortOrder: true } } } },
        campaigns: { orderBy: [{ updatedAt: "desc" }], select: { id: true, externalId: true, name: true, status: true, effectiveStatus: true, product: { select: { key: true } } } },
        syncLogs: { orderBy: { startedAt: "desc" }, take: 8 },
      },
    }),
    db.adDailyStat.groupBy({ by: ["accountId"], where: { date: { gte: since } }, _sum: { spendCents: true } }),
    db.adDailyStat.groupBy({ by: ["campaignId"], where: { date: { gte: since } }, _sum: { spendCents: true, clicks: true, impressions: true } }),
  ]);
  // First ads (part 2) — a database without the Acquisition table yet reads as none kept.
  const firstAdRows = await db.acquisition.groupBy({ by: ["productKey"], _count: { _all: true }, _min: { registeredAt: true } }).catch(() => null);
  const firstAdBy = new Map((firstAdRows ?? []).map((r) => [r.productKey ?? "", r._count._all]));
  const firstSince = (firstAdRows ?? []).reduce<Date | null>((m, r) => (r._min.registeredAt && (!m || r._min.registeredAt < m) ? r._min.registeredAt : m), null);
  // One Pixel per landing (2026-11-18): which Pixel is the default, and what the site sent to each in 7 days.
  const setup = await readPixelSetup().catch(() => null);
  const defaultPixel = setup?.map.d ?? EXISTING_PIXEL_ID;
  const sinceDay = dayMinus(new Date().toISOString().slice(0, 10), 6);
  const sentRows = await db.metaPixelDay.findMany({ where: { day: { gte: sinceDay } } }).catch(() => null);
  const sentBy = new Map<string, { visits: number; leads: number; trials: number; lastAt: string | null; lastEvent: string | null }>();
  for (const r of sentRows ?? []) {
    const s = sentBy.get(r.pixelId) ?? { visits: 0, leads: 0, trials: 0, lastAt: null, lastEvent: null };
    s.visits += r.visits;
    s.leads += r.leads;
    s.trials += r.trials;
    if (!s.lastAt || r.lastAt.toISOString() > s.lastAt) Object.assign(s, { lastAt: r.lastAt.toISOString(), lastEvent: r.lastEvent || null });
    sentBy.set(r.pixelId, s);
  }
  const productById = new Map(products.map((p) => [p.id, p]));
  const check = (href: string) => `${href}${href.includes("?") ? "&" : "?"}utm_source=jobflex-admin&utm_medium=pixel-check`;
  const landingsOf = (a: (typeof accounts)[number], isDefault: boolean) => {
    const out: Array<{ word: string; industry: string | null; href: string }> = [];
    if (isDefault) out.push({ word: "main page", industry: null, href: check("/") });
    for (const ap of a.products) {
      const p = productById.get(ap.productId);
      if (!ap.primary || !p || p.archivedAt) continue;
      const words = [p.key, ...parseLandingKeys(p.landingKeys)];
      const seen = new Set(out.map((l) => l.industry).filter(Boolean));
      for (const l of landingsOfWords(words)) {
        if (!l.industry || seen.has(l.industry)) continue;
        seen.add(l.industry);
        out.push({ word: l.word, industry: l.industry, href: check(`/?industry=${l.industry}`) });
      }
      if (!landingsOfWords([p.key])[0]?.industry) out.push({ word: p.key, industry: null, href: check(`/?tool=${p.key}`) });
    }
    return out;
  };
  const spendBy = new Map(spend.map((s) => [s.accountId, s._sum.spendCents ?? 0]));
  const campBy = new Map(campaignSpend.map((s) => [s.campaignId, s._sum]));
  const live = products.filter((p) => !p.archivedAt);
  const productRows: AdProductRow[] = products.map((p) => ({
    id: p.id, key: p.key, name: p.name, color: p.color, landingKeys: parseLandingKeys(p.landingKeys), sortOrder: p.sortOrder,
    archived: !!p.archivedAt, accounts: p._count.accounts, trafficNumber: p.archivedAt ? 0 : live.findIndex((x) => x.id === p.id) + 1,
    firstAdSignups: firstAdBy.get(p.key) ?? 0,
  }));
  const dep = deploymentAccountId();
  const accountRows: AdAccountRow[] = accounts.map((a) => {
    const isDefaultPixel = setup?.defaultAccountId === a.id;
    const pixelFallback = !a.pixelId
      ? "No Pixel id — its landings use the default Pixel."
      : !a.pixelEnabled
        ? "Switched off — its landings use the default Pixel."
        : null;
    return {
    id: a.id, platform: a.platform, externalId: a.externalId, name: a.name, currency: a.currency, timezone: a.timezone, pixelId: a.pixelId,
    tokenSource: a.tokenSource === "own" ? "own" : "env", ownKeySaved: !!a.tokenEnc, isDeploymentAccount: a.platform === "meta" && a.externalId === dep,
    syncEnabled: a.syncEnabled, status: asStatus(a.status), statusDetail: a.statusDetail, pixelStatus: asPixel(a.pixelStatus), pixelDetail: a.pixelDetail,
    pixelLastFiredAt: iso(a.pixelLastFiredAt), pixelCheckedAt: iso(a.pixelCheckedAt), lastSyncAt: iso(a.lastSyncAt), lastAttemptAt: iso(a.lastAttemptAt),
    lastError: a.lastError, campaignCount: a.campaignCount,
    capiEnabled: a.capiEnabled, capiLastAt: iso(a.capiLastAt), capiLastEvent: a.capiLastEvent, capiLastError: a.capiLastError,
    pixelEnabled: a.pixelEnabled, pixelDefault: a.pixelDefault, isDefaultPixel, pixelFallback,
    landings: a.pixelId && a.pixelEnabled ? landingsOf(a, isDefaultPixel) : [],
    pixel7: sentRows ? (a.pixelId ? sentBy.get(a.pixelId) ?? { visits: 0, leads: 0, trials: 0, lastAt: null, lastEvent: null } : null) : null,
    products: a.products
      .sort((x, y) => Number(y.primary) - Number(x.primary) || x.product.sortOrder - y.product.sortOrder)
      .map((ap) => ({ id: ap.product.id, key: ap.product.key, name: ap.product.name, color: ap.product.color, primary: ap.primary })),
    spend30Cents: spendBy.get(a.id) ?? 0,
    campaigns: a.campaigns
      .map((c) => ({ id: c.id, externalId: c.externalId, name: c.name, status: c.status, effectiveStatus: c.effectiveStatus, productKey: c.product?.key ?? null, spend30Cents: campBy.get(c.id)?.spendCents ?? 0, clicks30: campBy.get(c.id)?.clicks ?? 0, impressions30: campBy.get(c.id)?.impressions ?? 0 }))
      .sort((x, y) => y.spend30Cents - x.spend30Cents || x.name.localeCompare(y.name)),
    log: a.syncLogs.map((l) => ({ at: l.startedAt.toISOString(), trigger: l.trigger, ok: l.ok, campaigns: l.campaigns, rows: l.rows, days: l.days, error: l.error, ms: l.finishedAt ? l.finishedAt.getTime() - l.startedAt.getTime() : null })),
    };
  });
  const firstAds = firstAdRows
    ? { noProduct: firstAdBy.get("") ?? 0, total: firstAdRows.reduce((n, r) => n + r._count._all, 0), since: firstSince ? firstSince.toISOString() : null }
    : null;
  return { products: productRows, accounts: accountRows, deploymentConnected, canKeepOwnKeys, ready: true, firstAds, defaultPixel, industries: [...VARIANT_KEYS] };
}

/* ── changes (actions/adAccounts calls these after requirePlatformAdmin) ─────────────────────────────── */

export type Result<T = null> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string): Result<never> => ({ ok: false, error });

export interface AccountInput {
  externalId?: string;
  productId?: string;
  /** More products the account also sells (not its primary). */
  alsoProductIds?: string[];
  pixelId?: string | null;
  /** "env" = JobFlex's Meta key; "own" = the key typed in `ownKey` (kept sealed). */
  tokenSource?: "env" | "own";
  ownKey?: string;
  syncEnabled?: boolean;
  /** The server's own copy of the conversions (Conversions API). New accounts: on unless said otherwise. */
  capiEnabled?: boolean;
  /** Its Pixel is loaded on its landings (off: they use the default Pixel). */
  pixelEnabled?: boolean;
}

async function productExists(id: string | undefined): Promise<boolean> {
  if (!id) return false;
  return !!(await db.adProduct.findFirst({ where: { id, archivedAt: null }, select: { id: true } }));
}

function sealKey(ownKey: string | undefined): Result<string | null> {
  const key = (ownKey ?? "").trim();
  if (!key) return { ok: true, value: null };
  if (key.length < 20 || key.length > 600 || /\s/.test(key)) return fail("That doesn't look like a Meta access key.");
  if (!isSecretBoxConfigured()) return fail("This deployment can't keep a key safely yet (TOKEN_ENCRYPTION_KEY is missing). Use JobFlex's Meta key instead.");
  return { ok: true, value: encryptSecret(key) };
}

export async function addAdAccount(input: AccountInput): Promise<Result<{ id: string }>> {
  const ext = cleanAccountId(input.externalId ?? "");
  if (!ext) return fail("Type the ad account's ID — the number in Ads Manager (with or without act_).");
  if (!(await productExists(input.productId))) return fail("Pick the product this account advertises.");
  const pixel = cleanPixelId(input.pixelId);
  if (pixel === undefined) return fail("A Pixel / dataset ID is a number of 10–20 digits.");
  const source = input.tokenSource === "own" ? "own" : "env";
  let tokenEnc: string | null = null;
  if (source === "own") {
    const sealed = sealKey(input.ownKey);
    if (!sealed.ok) return sealed;
    if (!sealed.value) return fail("Paste this account's access key, or use JobFlex's Meta key.");
    tokenEnc = sealed.value;
  } else if (!deploymentToken()) {
    return fail("JobFlex has no Meta key of its own yet (META_ADS_ACCESS_TOKEN). Paste this account's own access key.");
  }
  const exists = await db.adAccount.findUnique({ where: { platform_externalId: { platform: "meta", externalId: ext } }, select: { id: true } });
  if (exists) return fail("That ad account is already connected.");
  const also = (input.alsoProductIds ?? []).filter((id) => id && id !== input.productId);
  const alsoOk = also.length ? (await db.adProduct.findMany({ where: { id: { in: also }, archivedAt: null }, select: { id: true } })).map((p) => p.id) : [];
  const row = await db.adAccount.create({
    data: {
      platform: "meta", externalId: ext, pixelId: pixel, pixelStatus: pixel ? "CONFIGURED" : "NONE", tokenSource: source, tokenEnc, syncEnabled: input.syncEnabled !== false,
      // Part 3 (2026-11-17): a newly connected account sends the server's copy of its conversions from the start.
      capiEnabled: input.capiEnabled !== false,
      pixelEnabled: input.pixelEnabled !== false,
      products: { create: [{ productId: input.productId as string, primary: true }, ...alsoOk.map((productId) => ({ productId, primary: false }))] },
    },
    select: { id: true },
  });
  forgetPixelMap();
  return { ok: true, value: { id: row.id } };
}

export async function updateAdAccount(id: string, input: AccountInput): Promise<Result> {
  const a = await db.adAccount.findUnique({ where: { id }, select: { id: true, tokenSource: true, tokenEnc: true, pixelId: true } });
  if (!a) return fail("That account is gone.");
  const data: Record<string, unknown> = {};
  if (input.pixelId !== undefined) {
    const pixel = cleanPixelId(input.pixelId);
    if (pixel === undefined) return fail("A Pixel / dataset ID is a number of 10–20 digits.");
    if (pixel !== a.pixelId) Object.assign(data, { pixelId: pixel, pixelStatus: pixel ? "CONFIGURED" : "NONE", pixelDetail: null, pixelLastFiredAt: null, pixelCheckedAt: null });
  }
  if (input.syncEnabled !== undefined) data.syncEnabled = !!input.syncEnabled;
  if (input.capiEnabled !== undefined) data.capiEnabled = !!input.capiEnabled;
  if (input.pixelEnabled !== undefined) data.pixelEnabled = !!input.pixelEnabled;
  // The key changes only when the source does (or a new own key is pasted): saving the form for the Pixel or the
  // product must not reset an account's state — "Key expired" stays until a read says otherwise.
  if (input.tokenSource === "env" && a.tokenSource !== "env") {
    if (!deploymentToken()) return fail("JobFlex has no Meta key of its own (META_ADS_ACCESS_TOKEN).");
    Object.assign(data, { tokenSource: "env", tokenEnc: null, status: "NEW", statusDetail: null });
  } else if (input.tokenSource === "env") {
    /* already JobFlex's key — nothing about the key changes */
  } else if ((input.tokenSource === "own" && a.tokenSource !== "own") || (input.ownKey ?? "").trim()) {
    const sealed = sealKey(input.ownKey);
    if (!sealed.ok) return sealed;
    if (!sealed.value && !a.tokenEnc) return fail("Paste this account's access key.");
    Object.assign(data, { tokenSource: "own", ...(sealed.value ? { tokenEnc: sealed.value, status: "NEW", statusDetail: null } : {}) });
  }
  if (input.productId !== undefined) {
    if (!(await productExists(input.productId))) return fail("Pick the product this account advertises.");
    const also = (input.alsoProductIds ?? []).filter((p) => p && p !== input.productId);
    const alsoOk = also.length ? (await db.adProduct.findMany({ where: { id: { in: also }, archivedAt: null }, select: { id: true } })).map((p) => p.id) : [];
    await db.$transaction([
      db.adAccountProduct.deleteMany({ where: { accountId: id } }),
      db.adAccountProduct.createMany({ data: [{ accountId: id, productId: input.productId as string, primary: true }, ...alsoOk.map((productId) => ({ accountId: id, productId, primary: false }))] }),
    ]);
  }
  if (Object.keys(data).length) await db.adAccount.update({ where: { id }, data });
  forgetPixelMap();
  return { ok: true, value: null };
}

/** The default Pixel (every landing without its own): this account's, and no other's. */
export async function markDefaultPixel(id: string): Promise<Result> {
  const a = await db.adAccount.findUnique({ where: { id }, select: { pixelId: true, pixelEnabled: true } });
  if (!a) return fail("That account is gone.");
  if (!a.pixelId || !a.pixelEnabled) return fail("Give this account a Pixel id and switch it on first.");
  await db.$transaction([db.adAccount.updateMany({ where: { pixelDefault: true }, data: { pixelDefault: false } }), db.adAccount.update({ where: { id }, data: { pixelDefault: true } })]);
  forgetPixelMap();
  return { ok: true, value: null };
}

/** Only an account that never brought in a figure; the deployment's own account never. */
export async function removeAdAccount(id: string): Promise<Result> {
  const a = await db.adAccount.findUnique({ where: { id }, select: { externalId: true, platform: true, _count: { select: { stats: true, campaigns: true } } } });
  if (!a) return { ok: true, value: null };
  if (a.platform === "meta" && a.externalId === deploymentAccountId()) return fail("This is JobFlex's own Meta account (set on the deployment). Pause its reads instead.");
  if (a._count.stats || a._count.campaigns) return fail("This account has figures — they stay for the history. Pause its reads instead.");
  await db.adAccount.delete({ where: { id } });
  forgetPixelMap();
  return { ok: true, value: null };
}

/** A campaign that sells another product than its account's primary one (null = its account's). */
export async function setCampaignProduct(campaignId: string, productId: string | null): Promise<Result> {
  if (productId && !(await productExists(productId))) return fail("Pick a product.");
  await db.adCampaign.update({ where: { id: campaignId }, data: { productId } });
  return { ok: true, value: null };
}

export interface ProductInput { key?: string; name?: string; color?: string; landingKeys?: string; archived?: boolean; sortOrder?: number }

export async function addAdProduct(input: ProductInput): Promise<Result<{ id: string }>> {
  const key = cleanProductKey(input.key ?? input.name ?? "");
  const name = (input.name ?? "").trim().slice(0, 60);
  if (!name) return fail("Give the product a name.");
  if (!key) return fail("The short key is 2–30 letters, digits or hyphens.");
  if (await db.adProduct.findUnique({ where: { key }, select: { id: true } })) return fail("A product with that key is already here.");
  const clash = await landingClash(null, parseLandingKeys(input.landingKeys ?? key));
  if (clash) return fail(clash);
  const last = await db.adProduct.aggregate({ _max: { sortOrder: true } });
  const row = await db.adProduct.create({
    data: { key, name, color: cleanColor(input.color) ?? "#5B6170", landingKeys: parseLandingKeys(input.landingKeys ?? key).join(","), sortOrder: (last._max.sortOrder ?? 0) + 10 },
    select: { id: true },
  });
  return { ok: true, value: { id: row.id } };
}

export async function updateAdProduct(id: string, input: ProductInput): Promise<Result> {
  const data: Record<string, unknown> = {};
  if (input.name !== undefined) {
    const name = input.name.trim().slice(0, 60);
    if (!name) return fail("Give the product a name.");
    data.name = name;
  }
  if (input.color !== undefined) {
    const c = cleanColor(input.color);
    if (!c) return fail("A colour is #RRGGBB.");
    data.color = c;
  }
  if (input.landingKeys !== undefined) {
    const words = parseLandingKeys(input.landingKeys);
    const clash = await landingClash(id, words);
    if (clash) return fail(clash);
    data.landingKeys = words.join(",");
  }
  if (input.archived !== undefined) data.archivedAt = input.archived ? new Date() : null;
  if (input.sortOrder !== undefined && Number.isFinite(input.sortOrder)) data.sortOrder = Math.round(input.sortOrder);
  await db.adProduct.update({ where: { id }, data });
  forgetPixelMap();
  return { ok: true, value: null };
}

/** ONE LANDING, ONE PIXEL (owner, 2026-11-18): a landing (an industry, or a word) already another live product's →
 *  the sentence that says so; null when none is. */
async function landingClash(productId: string | null, words: string[]): Promise<string | null> {
  const others = await db.adProduct.findMany({ where: { archivedAt: null, ...(productId ? { id: { not: productId } } : {}) }, select: { name: true, key: true, landingKeys: true } });
  const mine = landingsOfWords(words);
  for (const o of others) {
    const theirs = landingsOfWords([o.key, ...parseLandingKeys(o.landingKeys)]);
    for (const m of mine) {
      const hit = theirs.find((t) => t.word === m.word || (m.industry && t.industry === m.industry));
      if (hit) return `"${m.word}" opens the ${m.industry ?? m.word} landing, which is ${o.name}'s already — one landing, one Pixel. Take it off ${o.name} first.`;
    }
  }
  return null;
}
