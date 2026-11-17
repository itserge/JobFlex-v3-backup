import "server-only";
// WHICH PIXEL EACH LANDING LOADS (2026-11-18, owner: "the source of truth is the record in Admin → Advertising → Meta
// accounts: ad account → Pixel → landing(s); nothing written into the code"). The browser picks ONE Pixel from this map
// (lib/ads/pixelPick) and sends every event to it alone.
//
// FROM THE PANEL: an account's Pixel serves the landings of its primary product(s) — each product's key and landing
// words, and every word the landing reads as the same industry (`roof` → roofing → roofer, roofs…). An account whose
// Pixel is switched off (pixelEnabled), emptied or deleted serves nothing: its landings go to the default and the log
// says `[metaPixel] fallback`. One landing, one Pixel: the first account connected wins a word another also claims.
// THE DEFAULT (every landing without its own — the main page, Deck…): the account marked pixelDefault, else the
// deployment's (Deck) account, else the Pixel the site has always loaded.
//
// Read from the database at most once a minute per server (api/pixel-map adds a minute at the edge); any failure →
// the default alone. A change in the panel forgets the copy at once (forgetPixelMap).
import { db } from "@/lib/db";
import { EXISTING_PIXEL_ID, parseLandingKeys } from "@/lib/ads/shared";
import { deploymentAccountId } from "@/lib/ads/accounts";
import { landingWordTable } from "@/components/v3/landing-e/landing-variants";

export interface PixelMap {
  /** The default Pixel. */
  d: string;
  /** Landing word (industry / trade / tool value, lower case) → Pixel. */
  w: Record<string, string>;
  /** Every Pixel that is on (the default included): a bound Pixel not in it is off → the default. */
  p: string[];
  /** Empty — read by the snippet pages served before 2026-11-18 still hold (they fall back to `w`). */
  c: Record<string, string>;
}

export interface PixelLanding {
  /** The landing word as the panel holds it. */
  word: string;
  /** The industry it opens on the landing (`?industry=`), or null (a `?tool=` word, a word with no hero). */
  industry: string | null;
}

const ID = /^\d{10,20}$/;
const TTL_MS = 60_000;
let cached: { at: number; map: PixelMap } | null = null;
let lastFallbacks = "";

export const DEFAULT_PIXEL_MAP: PixelMap = { d: EXISTING_PIXEL_ID, w: {}, p: [EXISTING_PIXEL_ID], c: {} };

/** A change in the panel: the next read builds the map again. */
export function forgetPixelMap(): void {
  cached = null;
}

/** The landing words of a product, with the industry each opens (lib: landing-variants' own table). */
export function landingsOfWords(words: readonly string[]): PixelLanding[] {
  const table = landingWordTable();
  return words.map((word) => ({ word, industry: table[word] ?? table[word.replace(/[\s_]+/g, "-")] ?? null }));
}

/** Every word that means the same landing as one of `words` (the words themselves first). */
function wordsServed(words: readonly string[]): string[] {
  const table = landingWordTable();
  const industries = new Set(landingsOfWords(words).map((l) => l.industry).filter((x): x is string => !!x));
  const out = [...words];
  for (const [w, key] of Object.entries(table)) if (industries.has(key) && !out.includes(w)) out.push(w);
  return out;
}

export interface PixelSetup {
  map: PixelMap;
  /** Why a landing or the default lost its Pixel (the `[metaPixel] fallback` lines). */
  fallbacks: string[];
  /** The account whose Pixel is the default (null: the built-in one). */
  defaultAccountId: string | null;
}

/** The map and why. Reads the database; never cached — pixelMap() is the cached read. */
export async function readPixelSetup(): Promise<PixelSetup> {
  const [products, accounts] = await Promise.all([
    db.adProduct.findMany({ where: { archivedAt: null }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, key: true, name: true, landingKeys: true } }),
    db.adAccount.findMany({
      orderBy: { createdAt: "asc" },
      select: { id: true, platform: true, externalId: true, name: true, pixelId: true, pixelEnabled: true, pixelDefault: true, products: { where: { primary: true }, select: { productId: true } } },
    }),
  ]);
  const fallbacks: string[] = [];
  const label = (a: { name: string; externalId: string }) => `${a.name || "ad account"} act_${a.externalId}`;
  const isOn = (a: { pixelId: string | null; pixelEnabled: boolean }) => !!a.pixelId && ID.test(a.pixelId) && a.pixelEnabled;

  // The default.
  const dep = deploymentAccountId();
  const marked = accounts.find((a) => a.pixelDefault);
  const deck = accounts.find((a) => a.platform === "meta" && a.externalId === dep);
  let d = EXISTING_PIXEL_ID;
  let defaultAccountId: string | null = null;
  if (marked && isOn(marked)) {
    d = marked.pixelId as string;
    defaultAccountId = marked.id;
  } else {
    if (marked) fallbacks.push(`default: ${label(marked)} is marked default but its Pixel is ${marked.pixelId ? "off" : "empty"}`);
    if (deck && isOn(deck)) {
      d = deck.pixelId as string;
      defaultAccountId = deck.id;
    } else if (deck) {
      fallbacks.push(`default: ${label(deck)}'s Pixel is ${deck.pixelId ? "off" : "empty"} — the built-in ${EXISTING_PIXEL_ID}`);
    }
  }

  // Each product's Pixel: its primary account's (the first connected that is on).
  const pixelOfProduct = new Map<string, string>();
  const offOfProduct = new Map<string, string>();
  for (const a of accounts) {
    for (const p of a.products) {
      if (pixelOfProduct.has(p.productId)) continue;
      if (isOn(a)) pixelOfProduct.set(p.productId, a.pixelId as string);
      else if (!offOfProduct.has(p.productId)) offOfProduct.set(p.productId, `${label(a)}'s Pixel is ${!a.pixelId ? "empty" : a.pixelEnabled ? "not a Pixel id" : "switched off"}`);
    }
  }
  const w: Record<string, string> = {};
  for (const p of products) {
    const px = pixelOfProduct.get(p.id);
    const words = Array.from(new Set([p.key, ...parseLandingKeys(p.landingKeys)]));
    if (!px) {
      const why = offOfProduct.get(p.id);
      if (why) fallbacks.push(`${p.key} (${words.join(", ")}) → default ${d}: ${why}`);
      continue;
    }
    for (const word of wordsServed(words)) if (!w[word]) w[word] = px;
  }
  const p = Array.from(new Set([d, ...Object.values(w)]));
  return { map: { d, w, p, c: {} }, fallbacks, defaultAccountId };
}

export async function pixelMap(): Promise<PixelMap> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.map;
  try {
    const { map, fallbacks } = await readPixelSetup();
    const sig = fallbacks.join(" | ");
    if (sig && sig !== lastFallbacks) for (const f of fallbacks) console.warn(`[metaPixel] fallback ${f}`);
    lastFallbacks = sig;
    cached = { at: Date.now(), map };
    return map;
  } catch (err) {
    console.warn(`[metaPixel] fallback: the Pixel map can't be read (${err instanceof Error ? err.message : String(err)}) — the default ${EXISTING_PIXEL_ID} alone`);
    return DEFAULT_PIXEL_MAP;
  }
}

/** A Pixel that is on now (`px` itself), else the default — with the `[metaPixel] fallback` line saying why. */
export async function livePixel(px: string | null | undefined, who: string): Promise<string> {
  const map = await pixelMap();
  if (px && ID.test(px) && map.p.includes(px)) return px;
  if (px) console.warn(`[metaPixel] fallback ${who}: Pixel ${px} is off or gone in the panel — the default ${map.d}`);
  return map.d;
}

/** The Pixel a landing word opens on (`?industry=` / `?tool=` value), or null (a landing without its own → default). */
export function pixelOfWord(map: PixelMap, word: string | null | undefined): string | null {
  if (!word) return null;
  const n = word.trim().toLowerCase().replace(/\s+/g, " ");
  return map.w[n] || map.w[n.replace(/[\s_]+/g, "-")] || null;
}
