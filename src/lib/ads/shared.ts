// ADVERTISING ACCOUNTS — the client-safe half (2026-11-16, multi-account plan part 1; owner's brief: "Separate
// advertising. Unified platform. Permanent acquisition attribution. One consolidated analytics system.").
// Pure: no Prisma, no secrets. The server half is lib/ads/accounts (the rows) and lib/ads/sync (Meta's figures).
//
// A PRODUCT is a JobFlex tool an ad sells (Deck Studio, HVAC…). Its `landingKeys` are the words its EXISTING
// landing link carries — `?tool=hvac`, `?industry=roofing` — so a visit, a signup and a campaign can be tied to it
// without a new landing page (owner, 2026-11-16: "do not create or rebuild any existing landing pages"). The first
// six are made on first use; an admin adds more in Admin → Advertising → Meta accounts, with no code change.

export interface DefaultProduct {
  key: string;
  name: string;
  color: string;
  landingKeys: string[];
}

/** The six the owner asked for, in the Traffic 1–6 order (five in the brief, Remodeler added 2026-11-17). The landing words are the ones the landing
 *  already reads (lib/planSpotlight SPOTLIGHT aliases + trades); landscaping has no landing of its own yet. */
export const DEFAULT_PRODUCTS: readonly DefaultProduct[] = [
  { key: "deck", name: "Deck Studio", color: "#B5651D", landingKeys: ["deck", "decking", "deck-studio", "decks"] },
  { key: "hvac", name: "HVAC Estimator", color: "#2D6CDF", landingKeys: ["hvac", "hvac-estimator", "heating", "cooling"] },
  { key: "fence", name: "Fence Studio", color: "#2E8B57", landingKeys: ["fence", "fencing", "fence-estimator"] },
  { key: "roof", name: "Roofing Estimator", color: "#C0392B", landingKeys: ["roof", "roofing", "roof-estimator", "roofer"] },
  { key: "landscaping", name: "Landscaping Estimator", color: "#7A9A01", landingKeys: ["landscaping", "lawn"] },
  // Owner, 2026-11-17: "add one more — remodelers … we will create a Meta account for that one as well". The Remodeler
  // tool's ad link (`?tool=remodeler`, lib/planSpotlight TOOLS_AD) and the landing's remodel hero (`?industry=
  // kitchen-bath`, alias `remodel`).
  { key: "remodeler", name: "Remodeler", color: "#7B4FA0", landingKeys: ["remodeler", "remodel", "remodeling", "kitchen-bath", "kitchen", "bath"] },
];

/** The Pixel the live site has loaded on every page since 2026-10-17 (src/app/layout.tsx) — the Deck account's. */
export const EXISTING_PIXEL_ID = "1086396204114658";

export const ACCOUNT_STATUSES = ["NEW", "CONNECTED", "ERROR", "RECONNECT", "NO_ACCESS", "RATE_LIMITED"] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];
export const PIXEL_STATUSES = ["NONE", "CONFIGURED", "ACTIVE", "QUIET", "ERROR"] as const;
export type PixelStatus = (typeof PIXEL_STATUSES)[number];

/** What each connection status says on the page. */
export const ACCOUNT_STATUS_WORDS: Record<AccountStatus, string> = {
  NEW: "Not checked yet",
  CONNECTED: "Connected",
  ERROR: "Error",
  RECONNECT: "Key expired — reconnect",
  NO_ACCESS: "No access",
  RATE_LIMITED: "Meta asked us to wait",
};
export const PIXEL_STATUS_WORDS: Record<PixelStatus, string> = {
  NONE: "No Pixel set",
  CONFIGURED: "Set, no events seen yet",
  ACTIVE: "Receiving events",
  QUIET: "No events in 2 days",
  ERROR: "Can't be read",
};

/** "act_123", " 123 " → "123"; null unless it is an ad account id (digits). */
export function cleanAccountId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim().replace(/^act_/i, "");
  return /^\d{5,20}$/.test(v) ? v : null;
}

/** A Pixel / dataset id: digits only. Empty → null (no Pixel); anything else → undefined (invalid). */
export function cleanPixelId(raw: unknown): string | null | undefined {
  if (raw == null) return null;
  if (typeof raw !== "string") return undefined;
  const v = raw.trim();
  if (!v) return null;
  return /^\d{10,20}$/.test(v) ? v : undefined;
}

/** A product key: lower-case letters, digits and hyphens. */
export function cleanProductKey(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim().toLowerCase().replace(/\s+/g, "-");
  return /^[a-z0-9][a-z0-9-]{1,29}$/.test(v) ? v : null;
}

export function cleanColor(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  return /^#[0-9a-fA-F]{6}$/.test(v) ? v.toUpperCase() : null;
}

/** "hvac, Heating ,cooling" → ["hvac","heating","cooling"] (deduped, at most 20). */
export function parseLandingKeys(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",") : [];
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const v = item.trim().toLowerCase();
    if (/^[a-z0-9][a-z0-9-]{0,39}$/.test(v) && !out.includes(v)) out.push(v);
    if (out.length >= 20) break;
  }
  return out;
}

/** The product a landing word means (`?tool=` / `?industry=` value), or null. */
export function productForLandingKey<T extends { key: string; landingKeys: string[]; archived?: boolean }>(products: readonly T[], word: string | null | undefined): T | null {
  const v = (word ?? "").trim().toLowerCase();
  if (!v) return null;
  return products.find((p) => !p.archived && (p.key === v || p.landingKeys.includes(v))) ?? null;
}

/** What a Graph API error means for the account (Meta's error codes). */
export function classifyMetaError(code: number | null, subcode: number | null, httpStatus: number): AccountStatus {
  if (code === 190 || subcode === 463 || subcode === 467) return "RECONNECT";
  if (code === 4 || code === 17 || code === 32 || code === 613 || (code !== null && code >= 80000 && code <= 80014)) return "RATE_LIMITED";
  if (code === 10 || code === 200 || code === 270 || code === 272 || code === 278 || (code !== null && code >= 200 && code <= 299) || httpStatus === 403) return "NO_ACCESS";
  return "ERROR";
}

/** Meta's account_status numbers in words. */
export function accountStatusWord(n: number | null | undefined): string | null {
  switch (n) {
    case 1: return null; // active — nothing to say
    case 2: return "Meta says this ad account is disabled.";
    case 3: return "Meta says this ad account has an unpaid balance.";
    case 7: return "Meta is reviewing this ad account.";
    case 8: return "Meta is settling this ad account's balance.";
    case 9: return "This ad account is in a grace period.";
    case 100: return "This ad account is about to close.";
    case 101: return "This ad account is closed.";
    default: return n == null ? null : `Meta reports account status ${n}.`;
  }
}

/** The Pixel's state from the time it last received an event. */
export function pixelStateFrom(lastFiredAt: Date | null, now = new Date()): PixelStatus {
  if (!lastFiredAt || Number.isNaN(lastFiredAt.getTime())) return "CONFIGURED";
  return now.getTime() - lastFiredAt.getTime() <= 48 * 60 * 60 * 1000 ? "ACTIVE" : "QUIET";
}

/** How many days the next read asks for: the first read reaches back further. */
export function syncWindowDays(lastSyncAt: Date | null, requested?: number): number {
  if (requested && Number.isFinite(requested)) return Math.max(1, Math.min(400, Math.round(requested)));
  return lastSyncAt ? 14 : 90;
}

/** YYYY-MM-DD, `days` before `day` (UTC calendar arithmetic). */
export function dayMinus(day: string, days: number): string {
  const t = Date.parse(`${day}T00:00:00Z`) - days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** Rows shown on the page for one account. */
export interface AdAccountRow {
  id: string;
  platform: string;
  externalId: string;
  name: string;
  currency: string | null;
  timezone: string | null;
  pixelId: string | null;
  tokenSource: "env" | "own";
  ownKeySaved: boolean;
  isDeploymentAccount: boolean;
  syncEnabled: boolean;
  status: AccountStatus;
  statusDetail: string | null;
  pixelStatus: PixelStatus;
  pixelDetail: string | null;
  pixelLastFiredAt: string | null;
  pixelCheckedAt: string | null;
  lastSyncAt: string | null;
  lastAttemptAt: string | null;
  lastError: string | null;
  campaignCount: number;
  /** Meta's Conversions API: the server's own copy of the conversions to this Pixel (lib/ads/capi), per account. */
  capiEnabled: boolean;
  capiLastAt: string | null;
  capiLastEvent: string | null;
  capiLastError: string | null;
  /** ONE PIXEL PER LANDING (2026-11-18, lib/ads/pixelMap): its Pixel is loaded on its product's landings. */
  pixelEnabled: boolean;
  /** Marked as the default Pixel (every landing without its own). */
  pixelDefault: boolean;
  /** Its Pixel IS the default now (marked, or the Deck account when none is marked). */
  isDefaultPixel: boolean;
  /** Why its landings go to the default instead (off, no id, …); null when its Pixel is on. */
  pixelFallback: string | null;
  /** The landings its Pixel serves — each with the link that opens it as an ad would (the panel's "Open landing"). */
  landings: Array<{ word: string; industry: string | null; href: string }>;
  /** What the site sent to its Pixel in the last 7 days (api/pixel-beacon); null when that isn't kept here yet. */
  pixel7: { visits: number; leads: number; trials: number; lastAt: string | null; lastEvent: string | null } | null;
  products: Array<{ id: string; key: string; name: string; color: string; primary: boolean }>;
  spend30Cents: number;
  campaigns: Array<{ id: string; externalId: string; name: string; status: string; effectiveStatus: string; productKey: string | null; spend30Cents: number; clicks30: number; impressions30: number }>;
  log: Array<{ at: string; trigger: string; ok: boolean; campaigns: number; rows: number; days: number; error: string | null; ms: number | null }>;
}

export interface AdProductRow {
  id: string;
  key: string;
  name: string;
  color: string;
  landingKeys: string[];
  sortOrder: number;
  archived: boolean;
  accounts: number;
  /** Traffic N — its place among the products (1-based), the dashboards' numbering. */
  trafficNumber: number;
  /** Companies whose FIRST ad was this product's (lib/ads/acquisition) — each company once. */
  firstAdSignups: number;
}

export interface AdAccountsPage {
  products: AdProductRow[];
  /** The default Pixel now (lib/ads/pixelMap). */
  defaultPixel: string;
  /** The industries a landing has (`?industry=` keys) — the product form's picker. */
  industries: string[];
  accounts: AdAccountRow[];
  /** The deployment's META_AD_ACCOUNT_ID / token are set. */
  deploymentConnected: boolean;
  /** TOKEN_ENCRYPTION_KEY is set, so an account's own key can be kept. */
  canKeepOwnKeys: boolean;
  /** The tables are in this database (prisma/sql/prod-2026-11-16-ad-accounts.sql). */
  ready: boolean;
  /** First-ad records (part 2): signups whose first ad named no product, and since when they are kept; null when the
   *  Acquisition table is not in this database yet. */
  firstAds: { noProduct: number; total: number; since: string | null } | null;
}

/** A trade as the signup keeps it ("Kitchen & Bath", "HVAC") → a landing word ("kitchen-bath", "hvac"). */
export function landingWordOf(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim().toLowerCase().replace(/\s*&\s*/g, "-").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return v ? v.slice(0, 40) : null;
}

/** Meta's `region` names for the US states (and DC, Puerto Rico) → their codes, for the map (part 5). */
export const US_STATE_CODES: Record<string, string> = {
  Alabama: "AL", Alaska: "AK", Arizona: "AZ", Arkansas: "AR", California: "CA", Colorado: "CO", Connecticut: "CT", Delaware: "DE",
  "District of Columbia": "DC", "Washington, District of Columbia": "DC", "Washington D.C.": "DC", Florida: "FL", Georgia: "GA", Hawaii: "HI", Idaho: "ID", Illinois: "IL",
  Indiana: "IN", Iowa: "IA", Kansas: "KS", Kentucky: "KY", Louisiana: "LA", Maine: "ME", Maryland: "MD", Massachusetts: "MA",
  Michigan: "MI", Minnesota: "MN", Mississippi: "MS", Missouri: "MO", Montana: "MT", Nebraska: "NE", Nevada: "NV", "New Hampshire": "NH",
  "New Jersey": "NJ", "New Mexico": "NM", "New York": "NY", "North Carolina": "NC", "North Dakota": "ND", Ohio: "OH", Oklahoma: "OK",
  Oregon: "OR", Pennsylvania: "PA", "Rhode Island": "RI", "South Carolina": "SC", "South Dakota": "SD", Tennessee: "TN", Texas: "TX",
  Utah: "UT", Vermont: "VT", Virginia: "VA", Washington: "WA", "West Virginia": "WV", Wisconsin: "WI", Wyoming: "WY", "Puerto Rico": "PR",
};
export const STATE_NAMES: Record<string, string> = Object.fromEntries(
  Object.entries(US_STATE_CODES).filter(([n]) => !/Washington,|D\.C\./.test(n)).map(([n, c]) => [c, n]),
);
/** "California" → "CA"; anything else (another country's region, "Unknown") → null. */
export function stateCodeOf(region: string | null | undefined): string | null {
  return region ? US_STATE_CODES[region.trim()] ?? null : null;
}
