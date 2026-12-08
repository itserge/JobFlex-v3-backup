// THE AD LIBRARY — the client-safe half (2026-11-17). Pure: no Prisma, no secrets, no fetch.
//
// Admin → Advertising → Ad library: every ad film JobFlex has (lib/adLibrary/catalog, plus the ones an admin uploads
// on the page), which of them run on Meta and how each does, and "Run this ad" — the film put into one of an
// account's EXISTING ad sets as a new ad. What this file decides, so it can be checked without Meta:
//   · which product a film sells, from its title (guessProduct), and which size a file is (sizeOf);
//   · the landing link an ad opens (landingFor) and the tracking words Meta fills in (withTrackingTags);
//   · which library film a Meta ad shows (matchLibraryAd) — by the video's own name in Meta, the ad's name, or a
//     launch JobFlex made;
//   · what to copy from the ad already running in the chosen ad set (templateOf: the Page, the Instagram account,
//     the link, the button, a lead form) — so a new ad runs exactly like the one there, with this film in it;
//   · the creative Meta is sent (buildCreative): both sizes in one ad when it can (9:16 in Reels and Stories, 4:5
//     everywhere else), one film when it cannot;
//   · what to run next (suggestionsFor).
// Nothing here changes a budget, a campaign or an ad set: the owner's brief (2026-11-16) keeps those in Ads Manager.

export type AdSize = "9x16" | "4x5" | "1x1" | "16x9";
export const AD_SIZES: readonly AdSize[] = ["9x16", "4x5", "1x1", "16x9"];
export const AD_SIZE_WORDS: Record<AdSize, string> = { "9x16": "9:16 · Reels & Stories", "4x5": "4:5 · Feed", "1x1": "1:1 · Square", "16x9": "16:9 · Wide" };
export const AD_SIZE_SHORT: Record<AdSize, string> = { "9x16": "9:16", "4x5": "4:5", "1x1": "1:1", "16x9": "16:9" };

export interface AdWords {
  /** The text above the video. */
  primary: string;
  /** The bold line under it. */
  headline: string;
  /** The smaller line under the headline (feeds only). */
  description?: string;
}

/** The buttons an ad can carry (Meta's own words). A template's own button is kept as it is, even if not listed. */
export const CTA_TYPES = ["SIGN_UP", "LEARN_MORE", "GET_QUOTE", "SUBSCRIBE", "CONTACT_US", "WATCH_MORE", "APPLY_NOW", "BOOK_TRAVEL", "DOWNLOAD", "SHOP_NOW"] as const;
export const CTA_WORDS: Record<string, string> = {
  SIGN_UP: "Sign up", LEARN_MORE: "Learn more", GET_QUOTE: "Get quote", SUBSCRIBE: "Subscribe", CONTACT_US: "Contact us", WATCH_MORE: "Watch more",
  APPLY_NOW: "Apply now", BOOK_TRAVEL: "Book now", DOWNLOAD: "Download", SHOP_NOW: "Shop now", NO_BUTTON: "No button",
};
export const isCtaType = (v: unknown): v is string => typeof v === "string" && /^[A-Z_]{3,40}$/.test(v);

export type Audience = "contractors" | "homeowners";

/** A film in the catalog (lib/adLibrary/catalog) or uploaded on the page. */
export interface CatalogAd {
  /** Stable: the folder its files live under in the private store (`ads/<id>/`). */
  id: string;
  title: string;
  /** AdProduct.key it sells, or null for the whole of JobFlex. */
  product: string | null;
  audience?: Audience;
  seconds: number;
  madeOn: string;
  sizes: readonly AdSize[];
  story: string;
  words: AdWords;
  /** Other names the same film went by (its project folder, its first file name), for finding it on Meta. */
  aliases: readonly string[];
  /** The id of the older cut this one replaces. */
  replaces?: string;
  voice?: "woman" | "man";
  /** Cuts of one film (two voices, two clips of a pair). */
  series?: string;
  /** Made with an AI presenter on camera: Meta's "AI info" label goes on in Ads Manager. */
  aiPresenter?: boolean;
  /** The page the ad opens instead of its product's landing ("/homeowner"). */
  page?: string;
  cta?: string;
}

// ─── the product a film sells ─────────────────────────────────────────────────────────────────────────────────────

export interface ProductLite { key: string; name: string; landingKeys: string[]; color?: string }

const PRODUCT_WORDS: Array<[RegExp, string]> = [
  [/\b(deck|decks|decking|gazebo|pergola)\b/i, "deck"],
  [/\b(fence|fences|fencing)\b/i, "fence"],
  [/\b(roof|roofs|roofing|roofer|shingle)\b/i, "roof"],
  [/\b(hvac|heat pump|furnace|heating|cooling|air condition)/i, "hvac"],
  [/\b(remodel|remodels|remodeler|remodelers|remodeling|kitchen|bath)\b/i, "remodeler"],
  [/\b(landscap\w*|lawn|lawns|yard care)\b/i, "landscaping"],
];

/** The product a title (or a file name) speaks of, among the products that exist; null for the whole of JobFlex. */
export function guessProduct(text: string, products: readonly ProductLite[]): string | null {
  const t = ` ${text.replace(/[-_]+/g, " ")} `;
  const have = new Set(products.map((p) => p.key));
  for (const [re, key] of PRODUCT_WORDS) if (re.test(t) && have.has(key)) return key;
  const low = t.toLowerCase();
  for (const p of products) {
    if (p.name && low.includes(` ${p.name.toLowerCase()} `)) return p.key;
    for (const w of p.landingKeys) if (w.length >= 4 && new RegExp(`\\b${w.replace(/[^a-z0-9]+/g, "[ -]?")}\\b`, "i").test(t)) return p.key;
  }
  return null;
}

/** A video's size from its pixels; null for a shape no placement takes. */
export function sizeOf(width: number, height: number): AdSize | null {
  if (!(width > 0) || !(height > 0)) return null;
  const r = width / height;
  if (r >= 0.5 && r < 0.66) return "9x16";
  if (r >= 0.74 && r < 0.86) return "4x5";
  if (r >= 0.92 && r < 1.08) return "1x1";
  if (r >= 1.6 && r < 1.95) return "16x9";
  return null;
}

/** A title from a file name: "jobflex-hvac-30-close-1-repair-or-replace-916.mp4" → "Jobflex hvac 30 close 1 repair or replace". */
export function titleFromFileName(name: string): string {
  const stem = name.replace(/\.[a-z0-9]+$/i, "").replace(/\((reels|feed)[^)]*\)/gi, " ").replace(/[-_]+/g, " ");
  const words = stem.split(/\s+/).filter((w) => w && !/^(916|45|9x16|4x5|1x1|16x9|2160|1080|voice|final|v\d+)$/i.test(w));
  const s = words.join(" ").trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "New ad";
}

// ─── the landing link and the tracking words ──────────────────────────────────────────────────────────────────────

export const SITE = "https://www.jobflex.app";

/** Each default product's landing — the links its ads already use (lib/ads/shared DEFAULT_PRODUCTS, the landing's
 *  trade heroes: /?industry=decking is the Deck Studio edition's page). */
const PRODUCT_LANDING: Record<string, string> = {
  deck: "/?industry=decking",
  hvac: "/?industry=hvac",
  fence: "/?industry=fencing",
  roof: "/?industry=roofing",
  landscaping: "/?industry=landscaping",
  remodeler: "/?industry=kitchen-bath&tool=remodeler",
};

/** The page an ad opens: its own page (the homeowner portal's), else its product's landing, else the home page. */
export function landingFor(ad: { product: string | null; page?: string }, products: readonly ProductLite[], origin = SITE): string {
  const base = origin.replace(/\/+$/, "");
  if (ad.page) return `${base}${ad.page.startsWith("/") ? ad.page : `/${ad.page}`}`;
  if (ad.product) {
    const known = PRODUCT_LANDING[ad.product];
    if (known) return `${base}${known}`;
    const p = products.find((x) => x.key === ad.product);
    if (p?.landingKeys[0]) return `${base}/?industry=${encodeURIComponent(p.landingKeys[0])}`;
  }
  return `${base}/`;
}

/** Meta's own placeholders (Admin → Traffic → Links for your ads, the Meta preset): the platform, campaign and ad
 *  names, and the campaign, ad set and ad ids that keep a sign-up's first ad (lib/ads/touch). */
export const META_URL_TAGS = "utm_source={{site_source_name}}&utm_medium=paid&utm_campaign={{campaign.name}}&utm_content={{ad.name}}&jf_c={{campaign.id}}&jf_as={{adset.id}}&jf_ad={{ad.id}}";
const TRACKING_KEYS = new Set(["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "jf_c", "jf_as", "jf_ad", "fbclid"]);

function pairs(tags: string): Array<[string, string]> {
  return tags
    .replace(/^[?&]+/, "")
    .split("&")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const i = p.indexOf("=");
      return (i < 0 ? [p, ""] : [p.slice(0, i), p.slice(i + 1)]) as [string, string];
    })
    .filter(([k]) => /^[A-Za-z0-9_.-]{1,40}$/.test(k));
}

/** The ad set's own tracking words kept, and every one JobFlex needs that is missing added (so every sign-up from
 *  this ad is tied to it, whatever the ad set's earlier ads carried). */
export function withTrackingTags(existing: string | null | undefined): string {
  const have = pairs(existing ?? "");
  const keys = new Set(have.map(([k]) => k));
  const add = pairs(META_URL_TAGS).filter(([k]) => !keys.has(k));
  return [...have, ...add].map(([k, v]) => (v ? `${k}=${v}` : k)).join("&");
}

/** A link with the tracking words taken out of it (they ride in the tags, so they are never there twice), anything
 *  else it carried (the trade, the tool, a hook) kept. Null when it is not a web address. */
export function cleanLink(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim();
  if (!v) return null;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  for (const k of [...u.searchParams.keys()]) if (TRACKING_KEYS.has(k.toLowerCase())) u.searchParams.delete(k);
  return u.toString();
}

/** The landing word a link carries (`?industry=`, else `?tool=`), for telling which product it sells. */
export function linkWord(link: string | null | undefined): string | null {
  try {
    const u = new URL(link ?? "");
    const w = u.searchParams.get("industry") || u.searchParams.get("tool");
    if (w) return w.toLowerCase();
    const path = u.pathname.replace(/\/+$/, "");
    return path === "/deck" ? "decking" : path === "/hvac" ? "hvac" : null;
  } catch {
    return null;
  }
}

// ─── which film a Meta ad shows ──────────────────────────────────────────────────────────────────────────────────

const DROP = new Set(["916", "45", "9x16", "4x5", "1x1", "16x9", "2160", "1080", "reels", "reel", "feed", "story", "stories", "mp4", "mov", "m4v", "voice", "with", "copy", "the", "a"]);

/** A name made comparable: lower case, words only, size and file words dropped. */
export function normName(s: string): string {
  return (s || "")
    .toLowerCase()
    .replace(/\.(mp4|mov|m4v)\b/g, " ")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !DROP.has(w))
    .join(" ");
}

/** The library film whose title or other names one of `names` carries (the longest such name wins, so "… v2" is
 *  never taken for the first cut). Null when none does. */
export function matchLibraryAd(names: ReadonlyArray<string | null | undefined>, ads: ReadonlyArray<{ id: string; title: string; aliases: readonly string[] }>): string | null {
  const cands = names.map((n) => normName(n ?? "")).filter((n) => n.length >= 6);
  if (!cands.length) return null;
  let best: { id: string; len: number } | null = null;
  for (const ad of ads) {
    for (const key of [ad.title, ...ad.aliases].map(normName)) {
      if (key.length < 6) continue;
      for (const c of cands) {
        const hit = c === key || ` ${c} `.includes(` ${key} `);
        if (hit && (!best || key.length > best.len)) best = { id: ad.id, len: key.length };
      }
    }
  }
  if (best) return best.id;
  // Close enough: most of the words of a title, in a name of a few words (an ad renamed by hand).
  let near: { id: string; score: number } | null = null;
  for (const ad of ads) {
    const t = new Set(normName(ad.title).split(" "));
    if (t.size < 3) continue;
    for (const c of cands) {
      const w = new Set(c.split(" "));
      let same = 0;
      for (const x of t) if (w.has(x)) same++;
      const score = same / Math.max(t.size, w.size);
      if (score >= 0.8 && (!near || score > near.score)) near = { id: ad.id, score };
    }
  }
  return near?.id ?? null;
}

// ─── what to copy from the ad already running in the ad set ───────────────────────────────────────────────────────

/** The parts of a Meta creative a new ad copies. */
export interface AdTemplate {
  pageId: string | null;
  igUserId: string | null;
  link: string | null;
  cta: string | null;
  leadFormId: string | null;
  urlTags: string | null;
  words: AdWords | null;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const digits = (v: unknown): string | null => {
  const s = typeof v === "number" ? String(v) : str(v);
  return s && /^\d{3,30}$/.test(s) ? s : null;
};
const firstText = (v: unknown): string | null => (Array.isArray(v) ? str(obj(v[0])?.text) : null);

/** What a creative (as Meta's ads list reads it) says about how its ad runs. */
export function templateOf(creative: unknown): AdTemplate {
  const c = obj(creative) ?? {};
  const oss = obj(c.object_story_spec) ?? {};
  const vd = obj(oss.video_data);
  const ld = obj(oss.link_data);
  const afs = obj(c.asset_feed_spec);
  const cta = obj(vd?.call_to_action) ?? obj(ld?.call_to_action);
  const ctaValue = obj(cta?.value);
  const story = str(c.effective_object_story_id) ?? str(c.object_story_id);
  const pageFromStory = story && /^\d+_\d+$/.test(story) ? story.split("_")[0] : null;
  const link =
    str(ctaValue?.link) ?? str(ld?.link) ?? str(obj(Array.isArray(afs?.link_urls) ? (afs!.link_urls as unknown[])[0] : null)?.website_url) ?? str(c.link_url) ?? null;
  const primary = str(vd?.message) ?? str(ld?.message) ?? firstText(afs?.bodies) ?? str(c.body);
  const headline = str(vd?.title) ?? str(ld?.name) ?? firstText(afs?.titles) ?? str(c.title);
  const description = str(vd?.link_description) ?? str(ld?.description) ?? firstText(afs?.descriptions) ?? undefined;
  return {
    pageId: digits(oss.page_id) ?? pageFromStory ?? digits(c.actor_id),
    igUserId: digits(oss.instagram_user_id) ?? digits(oss.instagram_actor_id) ?? digits(c.instagram_user_id) ?? digits(c.instagram_actor_id),
    link,
    cta: (isCtaType(cta?.type) ? (cta!.type as string) : null) ?? (Array.isArray(afs?.call_to_action_types) && isCtaType((afs!.call_to_action_types as unknown[])[0]) ? ((afs!.call_to_action_types as unknown[])[0] as string) : null) ?? (isCtaType(c.call_to_action_type) ? (c.call_to_action_type as string) : null),
    leadFormId: digits(ctaValue?.lead_gen_form_id),
    urlTags: str(c.url_tags),
    words: primary || headline ? { primary: primary ?? "", headline: headline ?? "", ...(description ? { description } : {}) } : null,
  };
}

/** The video ids a creative shows (a single video, or each size of a placements ad). */
export function videoIdsOf(creative: unknown): string[] {
  const c = obj(creative) ?? {};
  const ids = new Set<string>();
  const v1 = digits(c.video_id);
  if (v1) ids.add(v1);
  const vd = obj(obj(c.object_story_spec)?.video_data);
  const v2 = digits(vd?.video_id);
  if (v2) ids.add(v2);
  const afs = obj(c.asset_feed_spec);
  if (Array.isArray(afs?.videos)) for (const v of afs!.videos as unknown[]) { const id = digits(obj(v)?.video_id); if (id) ids.add(id); }
  return [...ids];
}

// ─── the creative Meta is sent ────────────────────────────────────────────────────────────────────────────────────

export interface CreativeInput {
  name: string;
  pageId: string;
  igUserId?: string | null;
  /** Each size uploaded to Meta: its video id and the picture shown before it plays. */
  videos: Partial<Record<AdSize, { videoId: string; thumbUrl: string | null }>>;
  words: AdWords;
  link: string;
  cta: string;
  urlTags: string;
  leadFormId?: string | null;
  /** False after Meta refused the two-size ad once: one film only. */
  allowPlacements: boolean;
}

/** The placements a 9:16 film fills (Meta's position names); every other placement gets the 4:5 one. */
export const VERTICAL_SPEC = { publisher_platforms: ["facebook", "instagram"], facebook_positions: ["story", "facebook_reels"], instagram_positions: ["story", "reels"] };

/** Which size runs when only one can (the feed size first: it fills a feed and sits well in Reels too). */
export function singleSizeOf(videos: CreativeInput["videos"]): AdSize | null {
  for (const s of ["4x5", "1x1", "9x16", "16x9"] as const) if (videos[s]) return s;
  return null;
}

/** The form fields of POST /act_<id>/adcreatives. `mode` says whether both sizes ride in it. */
export function buildCreative(i: CreativeInput): { mode: "placements" | "single"; size: AdSize | null; form: Record<string, string> } {
  const words = { primary: i.words.primary.trim(), headline: i.words.headline.trim(), description: i.words.description?.trim() || undefined };
  const identity: Obj = { page_id: i.pageId, ...(i.igUserId ? { instagram_user_id: i.igUserId } : {}) };
  const tall = i.videos["9x16"];
  const feed = i.videos["4x5"] ?? i.videos["1x1"];
  if (i.allowPlacements && tall && feed && !i.leadFormId) {
    const spec = {
      videos: [
        { video_id: feed.videoId, ...(feed.thumbUrl ? { thumbnail_url: feed.thumbUrl } : {}), adlabels: [{ name: "jf_feed" }] },
        { video_id: tall.videoId, ...(tall.thumbUrl ? { thumbnail_url: tall.thumbUrl } : {}), adlabels: [{ name: "jf_vertical" }] },
      ],
      bodies: [{ text: words.primary }],
      titles: [{ text: words.headline }],
      ...(words.description ? { descriptions: [{ text: words.description }] } : {}),
      link_urls: [{ website_url: i.link }],
      call_to_action_types: [i.cta],
      ad_formats: ["SINGLE_VIDEO"],
      optimization_type: "PLACEMENT",
      asset_customization_rules: [
        { customization_spec: VERTICAL_SPEC, video_label: { name: "jf_vertical" }, priority: 1 },
        { customization_spec: { publisher_platforms: ["facebook", "instagram", "audience_network", "messenger"] }, video_label: { name: "jf_feed" }, priority: 2 },
      ],
    };
    return { mode: "placements", size: null, form: { name: i.name, object_story_spec: JSON.stringify(identity), asset_feed_spec: JSON.stringify(spec), url_tags: i.urlTags } };
  }
  const size = singleSizeOf(i.videos);
  const v = size ? i.videos[size]! : null;
  if (!v) throw new Error("No video to put in the ad.");
  const value: Obj = { link: i.link, ...(i.leadFormId ? { lead_gen_form_id: i.leadFormId } : {}) };
  const videoData: Obj = {
    video_id: v.videoId,
    ...(v.thumbUrl ? { image_url: v.thumbUrl } : {}),
    message: words.primary,
    title: words.headline,
    ...(words.description ? { link_description: words.description } : {}),
    call_to_action: { type: i.cta, value },
  };
  return { mode: "single", size, form: { name: i.name, object_story_spec: JSON.stringify({ ...identity, video_data: videoData }), url_tags: i.urlTags } };
}

/** The name the new ad carries in Ads Manager (and in each sign-up's utm_content): the film's title and the run. */
export function adNameFor(title: string, runId: string): string {
  return `${title.slice(0, 180)} · JobFlex ${runId.slice(-5)}`;
}

/** Meta's word for a delivery state, in plain words. */
export function deliveryWords(effective: string): string {
  const e = (effective || "").toUpperCase();
  if (e === "ACTIVE") return "Running";
  if (e === "PENDING_REVIEW" || e === "IN_PROCESS" || e === "PREAPPROVED") return "In Meta's review";
  if (e === "DISAPPROVED") return "Rejected by Meta";
  if (e === "WITH_ISSUES") return "Has a problem in Meta";
  if (e === "PAUSED") return "Paused";
  if (e === "ADSET_PAUSED") return "Its ad set is paused";
  if (e === "CAMPAIGN_PAUSED") return "Its campaign is paused";
  if (e === "ARCHIVED") return "Archived";
  if (e === "DELETED") return "Deleted";
  return e ? e.charAt(0) + e.slice(1).toLowerCase().replace(/_/g, " ") : "—";
}
export const isLive = (effective: string) => /^(ACTIVE|PENDING_REVIEW|IN_PROCESS|PREAPPROVED)$/i.test(effective || "");

// ─── what the page shows ─────────────────────────────────────────────────────────────────────────────────────────

/** One Meta ad that shows a library film. */
export interface MetaAdRow {
  id: string;
  name: string;
  accountId: string;
  accountName: string;
  adsetId: string;
  adsetName: string;
  campaignName: string;
  status: string;
  effective: string;
  createdAt: string | null;
  spendCents: number;
  impressions: number;
  clicks: number;
  signups: number;
  paying: number;
  /** Launched from this page (its run), so it can be paused and started here. */
  runId: string | null;
}

export interface AdResults { spendCents: number; impressions: number; clicks: number; signups: number; paying: number }
export const zeroResults = (): AdResults => ({ spendCents: 0, impressions: 0, clicks: 0, signups: 0, paying: 0 });

export type AdState = "running" | "review" | "paused" | "never" | "sending" | "failed";

/** A launch from this page (kept in SyncState `adlib:run:<id>`). */
export interface AdRun {
  id: string;
  adId: string;
  accountId: string;
  accountExternalId: string;
  adsetId: string;
  adsetName: string;
  campaignName: string;
  step: "uploading" | "processing" | "making" | "done" | "failed";
  /** "placements" = both sizes in one ad; "single" = one film. */
  mode: "placements" | "single" | null;
  size: AdSize | null;
  sizes: AdSize[];
  videoIds: Partial<Record<AdSize, string>>;
  creativeId: string | null;
  metaAdId: string | null;
  adName: string;
  startNow: boolean;
  words: AdWords;
  link: string;
  urlTags: string;
  cta: string;
  pageId: string;
  igUserId: string | null;
  leadFormId: string | null;
  /** Two-size ad refused once: the next try sends one film. */
  placementsRefused: boolean;
  error: string | null;
  by: string;
  startedAt: string;
  uploadedAt: string | null;
  doneAt: string | null;
  updatedAt: string;
}

/** A library film as the page shows it. */
export interface LibraryAd extends CatalogAd {
  source: "made" | "uploaded";
  hidden: boolean;
  edited: boolean;
  /** Short read links (15 minutes) to each size's film and opening frame; null when the file is not in the store. */
  files: Partial<Record<AdSize, { video: string | null; poster: string | null }>>;
  /** The page it opens with its product's landing (before an ad set's own link is copied). */
  link: string;
  state: AdState;
  stateWords: string;
  metaAds: MetaAdRow[];
  results: AdResults;
  /** The newest launch from this page, when one is under way or failed. */
  run: AdRun | null;
  replacedBy: string | null;
  addedBy?: string;
  addedAt?: string;
}

export interface Suggestion {
  kind: "replace" | "fill" | "best" | "waste";
  text: string;
  adId: string | null;
  productKey: string | null;
  action: "run" | "pause" | "look";
  /** The Meta ad to pause (kind "replace" / "waste"), when this page launched it. */
  runId?: string | null;
}

const money = (cents: number) => {
  const whole = cents % 100 === 0 || cents >= 100_000;
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 })}`;
};

/** What to run next: a replaced cut still running, a product with an account and no library ad running, the ad that
 *  brings sign-ups cheapest, an ad that spends with none. Four at most, in that order. */
export function suggestionsFor(
  ads: readonly LibraryAd[],
  products: ReadonlyArray<{ key: string; name: string; hasAccount: boolean }>,
): Suggestion[] {
  const out: Suggestion[] = [];
  const byId = new Map(ads.map((a) => [a.id, a]));
  for (const a of ads) {
    if (!a.replacedBy || a.hidden) continue;
    const live = a.metaAds.filter((m) => isLive(m.effective));
    if (!live.length) continue;
    const newer = byId.get(a.replacedBy);
    out.push({
      kind: "replace", adId: a.replacedBy, productKey: a.product, action: newer && newer.state === "never" ? "run" : "pause", runId: live.find((m) => m.runId)?.runId ?? null,
      text: `"${a.title}" still runs${live.length > 1 ? ` in ${live.length} ad sets` : ""}. "${newer?.title ?? "A newer cut"}" replaces it — run the new one and pause the old.`,
    });
  }
  for (const p of products) {
    if (!p.hasAccount) continue;
    const mine = ads.filter((a) => a.product === p.key && !a.hidden);
    if (!mine.length || mine.some((a) => a.state === "running" || a.state === "review" || a.state === "sending")) continue;
    const pick = [...mine]
      .filter((a) => !a.replacedBy)
      .sort((x, y) => (x.state === "never" ? 0 : 1) - (y.state === "never" ? 0 : 1) || y.madeOn.localeCompare(x.madeOn))[0];
    if (pick) out.push({ kind: "fill", adId: pick.id, productKey: p.key, action: "run", text: `${p.name} has no ad from the library running. "${pick.title}" is its newest${pick.state === "never" ? " and has never run" : ""}.` });
  }
  const proven = ads.filter((a) => a.results.signups >= 2 && a.results.spendCents > 0 && a.metaAds.some((m) => isLive(m.effective)));
  proven.sort((x, y) => x.results.spendCents / x.results.signups - y.results.spendCents / y.results.signups);
  if (proven[0]) out.push({ kind: "best", adId: proven[0].id, productKey: proven[0].product, action: "look", text: `Your cheapest sign-ups: "${proven[0].title}" — ${money(Math.round(proven[0].results.spendCents / proven[0].results.signups))} each (${proven[0].results.signups} sign-ups).` });
  const named = new Set(out.flatMap((t) => (t.kind === "replace" ? [ads.find((a) => a.replacedBy === t.adId)?.id] : [])));
  const waste = ads.filter((a) => !named.has(a.id) && a.results.spendCents >= 10_000 && a.results.signups === 0 && a.metaAds.some((m) => isLive(m.effective))).sort((x, y) => y.results.spendCents - x.results.spendCents)[0];
  if (waste) out.push({ kind: "waste", adId: waste.id, productKey: waste.product, action: "pause", runId: waste.metaAds.find((m) => m.runId && isLive(m.effective))?.runId ?? null, text: `"${waste.title}" has spent ${money(waste.results.spendCents)} with no sign-ups yet.` });
  return out.slice(0, 4);
}

/** The words checked before they go to Meta. */
export function checkWords(w: AdWords): string | null {
  if (!w.primary.trim()) return "Write the text above the video.";
  if (w.primary.length > 2000) return "The text above the video is too long (2,000 characters at most).";
  if (!w.headline.trim()) return "Write the headline.";
  if (w.headline.length > 255) return "The headline is too long.";
  if ((w.description ?? "").length > 255) return "The description is too long.";
  return null;
}
