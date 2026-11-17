// AN AD VISIT, READ OFF THE LINK — the client-safe half of the first-ad record (2026-11-17, multi-account plan part 2;
// owner's brief §4: "the original advertising acquisition source must remain permanently associated with the
// JobFlex customer"). Pure: no Prisma, no secrets.
//
// THE FIRST AD COOKIE (`jf_ft`): the first visit that came from an ad or a tagged campaign link — utm_*, an ad
// platform's click id (fbclid, gclid…), or Meta's own ids (`jf_c` / `jf_as` / `jf_ad`, filled by the ad's URL
// parameters) — written ONCE, never replaced by a later ad, for ~13 months (the browsers' cap). components/
// first-touch-capture writes it; the signup copies it onto the company (lib/ads/acquisition). A visit with no ad
// signal writes nothing: a company whose browser never came from an ad has no first ad, and says so.
//
// What it keeps: when, the landing path with only the ad's own parameters, the referring site, utm_*, Meta's ids,
// the landing word (`?tool=` / `?industry=`) and which click ids were present. The fbclid itself only with marketing
// consent (the same rule as landing-variants FBCLID_COOKIE). No form values, no tokens.

export const FT_COOKIE = "jf_ft";
export const FT_MAX_AGE_S = 60 * 60 * 24 * 395;

export const UTM_FIELDS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;
/** Meta's ids, as the ad's URL parameters carry them (Links for your ads → Meta). */
export const META_ID_PARAMS = { campaign: "jf_c", adset: "jf_as", ad: "jf_ad" } as const;
const CLICK_IDS = ["fbclid", "gclid", "gbraid", "wbraid", "ttclid", "twclid", "msclkid", "li_fat_id"] as const;
const LANDING_WORD_PARAMS = ["tool", "industry", "trade"] as const;
const KEPT_PARAMS = new Set<string>([...UTM_FIELDS, ...Object.values(META_ID_PARAMS), ...LANDING_WORD_PARAMS]);

export interface Touch {
  v: 1;
  /** When (ms). */
  t: number;
  /** The landing path, with only the ad's own parameters. */
  path: string;
  /** The referring site's host, or null. */
  ref: string | null;
  utm: Partial<Record<(typeof UTM_FIELDS)[number], string>>;
  ids: { campaign?: string; adset?: string; ad?: string };
  /** The landing word: `?tool=` / `?industry=` / `?trade=`, lower case. */
  word: string | null;
  /** Click ids present (names only). */
  clicks: string[];
  /** Meta's click id — only with marketing consent. */
  fbclid: string | null;
}

const clip = (v: string | null | undefined, n: number) => {
  const s = (v ?? "").trim();
  return s ? s.slice(0, n) : "";
};
const DIGITS = /^\d{3,30}$/;
const WORD = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** The ad visit a URL is, or null when it carries no ad signal. */
export function touchFromUrl(href: string, referrer: string | null | undefined, opts: { marketing: boolean }, now = Date.now()): Touch | null {
  let u: URL;
  try {
    u = new URL(href);
  } catch {
    return null;
  }
  const q = u.searchParams;
  const utm: Touch["utm"] = {};
  for (const k of UTM_FIELDS) {
    const v = clip(q.get(k), 120);
    if (v) utm[k] = v;
  }
  const ids: Touch["ids"] = {};
  for (const [name, param] of Object.entries(META_ID_PARAMS) as Array<[keyof Touch["ids"], string]>) {
    const v = clip(q.get(param), 30);
    if (DIGITS.test(v)) ids[name] = v;
  }
  const clicks = CLICK_IDS.filter((k) => !!clip(q.get(k), 500));
  if (!Object.keys(utm).length && !Object.keys(ids).length && !clicks.length) return null;
  let word: string | null = null;
  for (const k of LANDING_WORD_PARAMS) {
    const v = clip(q.get(k), 40).toLowerCase();
    if (WORD.test(v)) { word = v; break; }
  }
  const kept = new URLSearchParams();
  for (const [k, v] of q) if (KEPT_PARAMS.has(k) && v) kept.append(k, v.slice(0, 120));
  const qs = kept.toString();
  let ref: string | null = null;
  try {
    if (referrer) {
      const r = new URL(referrer);
      ref = r.host && r.host !== u.host ? r.host.slice(0, 120) : null;
    }
  } catch {
    ref = null;
  }
  const fb = clip(q.get("fbclid"), 500);
  return {
    v: 1, t: now, path: `${u.pathname.slice(0, 200)}${qs ? `?${qs}` : ""}`.slice(0, 600), ref, utm, ids, word, clicks,
    fbclid: opts.marketing && /^[\w-]{1,500}$/.test(fb) ? fb : null,
  };
}

export function serializeTouch(t: Touch): string {
  return JSON.stringify(t);
}

/** A cookie value back to a Touch; null on anything malformed. Untrusted — every field is re-checked. */
export function parseTouch(raw: string | null | undefined): Touch | null {
  if (!raw) return null;
  for (const candidate of [raw, (() => { try { return decodeURIComponent(raw); } catch { return null; } })()]) {
    if (!candidate) continue;
    try {
      const o = JSON.parse(candidate) as Partial<Touch>;
      if (!o || o.v !== 1 || typeof o.t !== "number" || !Number.isFinite(o.t)) continue;
      const utm: Touch["utm"] = {};
      for (const k of UTM_FIELDS) {
        const v = typeof o.utm?.[k] === "string" ? clip(o.utm[k], 120) : "";
        if (v) utm[k] = v;
      }
      const ids: Touch["ids"] = {};
      for (const k of ["campaign", "adset", "ad"] as const) {
        const v = typeof o.ids?.[k] === "string" ? o.ids[k] : "";
        if (v && DIGITS.test(v)) ids[k] = v;
      }
      const word = typeof o.word === "string" && WORD.test(o.word) ? o.word : null;
      return {
        v: 1, t: o.t, path: typeof o.path === "string" ? o.path.slice(0, 600) : "/", ref: typeof o.ref === "string" ? o.ref.slice(0, 120) : null,
        utm, ids, word, clicks: Array.isArray(o.clicks) ? o.clicks.filter((c): c is string => typeof c === "string" && (CLICK_IDS as readonly string[]).includes(c)) : [],
        fbclid: typeof o.fbclid === "string" && /^[\w-]{1,500}$/.test(o.fbclid) ? o.fbclid : null,
      };
    } catch {
      /* the next candidate */
    }
  }
  return null;
}

/** Which platform a visit came from, in one word. */
export function platformOf(t: Pick<Touch, "utm" | "clicks" | "ref">): string {
  const s = (t.utm.utm_source ?? "").toLowerCase();
  const map: Array<[RegExp, string]> = [
    [/^(fb|facebook)$/, "facebook"], [/^(ig|instagram)$/, "instagram"], [/^(msg|messenger)$/, "messenger"], [/^an$/, "audience-network"],
    [/^(google|adwords|youtube)$/, "google"], [/^tiktok$/, "tiktok"], [/^(x|twitter)$/, "x"], [/^bing$/, "bing"], [/^linkedin$/, "linkedin"],
  ];
  for (const [re, name] of map) if (re.test(s)) return name;
  if (s) return s.replace(/[^a-z0-9-]/g, "").slice(0, 40) || "other";
  const byClick: Record<string, string> = { gclid: "google", gbraid: "google", wbraid: "google", ttclid: "tiktok", twclid: "x", msclkid: "bing", li_fat_id: "linkedin", fbclid: "facebook" };
  for (const c of t.clicks) if (byClick[c]) return byClick[c];
  return t.ref ? "referral" : "direct";
}

/** Two visits from the same ad (or the same tagged campaign link) — a repeat, not a new touch. */
export function sameAd(a: Pick<Touch, "utm" | "ids">, b: Pick<Touch, "utm" | "ids">): boolean {
  if (a.ids.ad && b.ids.ad) return a.ids.ad === b.ids.ad;
  if (a.ids.campaign && b.ids.campaign) return a.ids.campaign === b.ids.campaign && (a.utm.utm_content ?? "") === (b.utm.utm_content ?? "");
  return (a.utm.utm_source ?? "") === (b.utm.utm_source ?? "") && (a.utm.utm_campaign ?? "") === (b.utm.utm_campaign ?? "") && (a.utm.utm_content ?? "") === (b.utm.utm_content ?? "");
}
