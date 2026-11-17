import "server-only";
// WHICH PIXEL A BROWSER LOADS (2026-11-17, multi-account plan part 3 — owner's brief §3: "each product landing page
// must initialize the appropriate Pixel… avoid firing unrelated product Pixels"). The root layout embeds this map in
// the Pixel's own snippet; the browser picks ONE Pixel and loads only it, so every event the site already sends
// (PageView, Lead, CompleteRegistration, StartTrial) goes to that Pixel alone — no event is copied to another
// product's dataset because the visitor looked at another tool.
//
// The pick, in the browser (lib/ads/pixelPick): the first ad this browser came from (`jf_ft`) — its campaign's
// account's Pixel, else its landing word's product's Pixel; with no first ad yet, the same read off this page's own
// link; else the default — the first (Deck) account's Pixel, the one the site has always loaded. The same rule
// lib/ads/acquisition uses for the company's Pixel, so the server's copy (lib/ads/capi) goes where the browser's went.
//
// Read from the database at most once a minute per server; any failure → the default alone (today's behaviour).
import { db } from "@/lib/db";
import { EXISTING_PIXEL_ID, parseLandingKeys } from "@/lib/ads/shared";
import { deploymentAccountId } from "@/lib/ads/accounts";

export interface PixelMap {
  /** The default Pixel: the deployment's (Deck) account's, else the one the site has always loaded. */
  d: string;
  /** Landing word → Pixel. */
  w: Record<string, string>;
  /** Meta campaign id → Pixel (its account's). */
  c: Record<string, string>;
}

const TTL_MS = 60_000;
let cached: { at: number; map: PixelMap } | null = null;

export const DEFAULT_PIXEL_MAP: PixelMap = { d: EXISTING_PIXEL_ID, w: {}, c: {} };

export async function pixelMap(): Promise<PixelMap> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.map;
  try {
    const [products, accounts, campaigns] = await Promise.all([
      db.adProduct.findMany({ where: { archivedAt: null }, select: { id: true, key: true, landingKeys: true } }),
      db.adAccount.findMany({
        where: { pixelId: { not: null } },
        orderBy: { createdAt: "asc" },
        select: { id: true, platform: true, externalId: true, pixelId: true, products: { where: { primary: true }, select: { productId: true } } },
      }),
      db.adCampaign.findMany({
        where: { account: { pixelId: { not: null } } },
        orderBy: { updatedAt: "desc" },
        take: 1000,
        select: { externalId: true, productId: true, account: { select: { pixelId: true } } },
      }),
    ]);
    const dep = deploymentAccountId();
    const deckPixel = accounts.find((a) => a.platform === "meta" && a.externalId === dep)?.pixelId ?? EXISTING_PIXEL_ID;
    // A product's Pixel: its primary account's (the first connected, when there are several).
    const pixelOfProduct = new Map<string, string>();
    for (const a of accounts) for (const p of a.products) if (a.pixelId && !pixelOfProduct.has(p.productId)) pixelOfProduct.set(p.productId, a.pixelId);
    const w: Record<string, string> = {};
    for (const p of products) {
      const px = pixelOfProduct.get(p.id);
      if (!px) continue;
      for (const word of [p.key, ...parseLandingKeys(p.landingKeys)]) if (!w[word]) w[word] = px;
    }
    const c: Record<string, string> = {};
    for (const x of campaigns) {
      // A campaign moved to another product keeps its own account's Pixel — the ad ran there.
      if (x.account.pixelId && /^\d{3,30}$/.test(x.externalId)) c[x.externalId] = x.account.pixelId;
    }
    const map: PixelMap = { d: /^\d{10,20}$/.test(deckPixel) ? deckPixel : EXISTING_PIXEL_ID, w, c };
    cached = { at: Date.now(), map };
    return map;
  } catch {
    return DEFAULT_PIXEL_MAP;
  }
}
