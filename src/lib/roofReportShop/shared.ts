// THE ROOF REPORT, SOLD (2026-11-19) — what is sold, to whom, and the rules of a buyer's balance. Pure, browser-safe.
//
// Owner, 2026-11-19: "where the people going to order the report or buy it. We should show them a sample how they will
// see the report. And make it smart presentable wow. With tariffs per bundle … add to admin statistics as well. How
// many was bought? And make sure the Stripe connected." And the rule for a roof that will not measure: "give a chance
// to remeasure one more time with no charge. And if it's still a problem with this address, then don't charge him, and
// he can go to the next address."
//
// HOW IT IS SOLD. Anyone, with no JobFlex account: pick a pack on /roof-report, pay by card on Stripe's page, and land
// on a PRIVATE LINK (/roof-report/my/<token>, also sent by email) — the buyer's page: how many reports are left, the
// address form, every report made, more packs. Whoever holds the link holds the reports; there is no password and no
// sign-up, because every JobFlex sign-up starts a plan's trial and a person who wants one $9.99 report should not have
// to start one. The page offers JobFlex itself to whoever wants estimates and proposals from the same roof.
//
// A REPORT IS TAKEN FROM THE BALANCE ONLY WHEN IT COMES OUT. The report is set aside when the address is sent, and
// given back the moment the roof cannot be measured. The same address may be tried again at once, for nothing; after a
// second failure in a day that address is closed ("try another address") and the report stays on the balance.
//
// Everything is kept in SyncState rows (./store) — no table of its own:
//   roofWallet:<token>          the buyer's page: who, the balance, the reports made, the tries;
//   roofWalletMail:<hash>       the links an email holds, for "send me my link";
//   roofBuy:<checkout session>  one paid pack — written once, so a pack lands once whoever reports it first;
//   roofOrder:<id>              one report made, or one try that failed — what the admin's numbers count.

export const REPORT_PURPOSE = "roof-report-pack";
/** Where the report is sold, and a buyer's own page under it. */
export const REPORT_SHOP_PATH = "/roof-report";
/** The way back from Stripe, and the page that sends Meta's Purchase on it (the buyer's own page has no Pixel). */
export const REPORT_PAID_PATH = `${REPORT_SHOP_PATH}/paid`;
export const REPORT_THANKS_PATH = `${REPORT_SHOP_PATH}/thanks`;
export const REPORT_PAID_COOKIE = "jf_rr_paid";
export const walletPath = (token: string): string => `${REPORT_SHOP_PATH}/my/${token}`;

/**
 * THE SAMPLE (owner: "find or build any sample house roof and make a report … show them a sample how they will see
 * the report"). A house that does not exist, drawn by code, run through the report's own code — nobody's home and
 * nobody's aerial photo is published. The pages are pictures of that PDF (public/roof-report/sample).
 */
export const REPORT_SAMPLE = {
  pdf: `${REPORT_SHOP_PATH}/sample/jobflex-roof-report-sample.pdf`,
  page: (n: number): string => `${REPORT_SHOP_PATH}/sample/page-${n}.jpg`,
  thumb: (n: 1 | 3 | 7): string => `${REPORT_SHOP_PATH}/sample/thumb-${n}.jpg`,
  /** each page's picture is this size */
  width: 1082,
  height: 1400,
  pages: [
    { n: 1, name: "Cover", note: "The house pinned on its photo, and every measurement in one place" },
    { n: 2, name: "At a glance", note: "Shape, steepness, which way it faces, what to expect on it" },
    { n: 3, name: "The roof's parts, pinned", note: "Ridge, eave, hip, valley and a face pinned on the photo" },
    { n: 4, name: "Close up", note: "The roof in four quarters, to look for wear" },
    { n: 5, name: "The roof's lines", note: "Eaves, rakes, ridges, hips, valleys, waste and squares" },
    { n: 6, name: "Three ways to roof it", note: "30-year shingle, Presidential, metal" },
    { n: 7, name: "Material list and cost", note: "Every line priced for the job's state" },
  ],
} as const;

export interface ReportPack {
  id: "one" | "five" | "twenty";
  reports: number;
  cents: number;
  /** on the pack's card */
  name: string;
  blurb: string;
}

/**
 * The tariffs AS SHIPPED (owner: "tariffs per bundle"): one report $9.99, a pack lowers the price of each. Since
 * 2026-11-20 these are only the starting prices — THE PRICES IN FORCE ARE SET IN ADMIN → INSTANT ROOF REPORTS (owner:
 * "where we can adjust the pricing at any time"; ./prices readReportPacks) and every page is handed its packs by the
 * server. The pack ids and how many reports each holds never change, so a pack paid at an old price lands the same.
 */
export const REPORT_PACKS: readonly ReportPack[] = [
  { id: "one", reports: 1, cents: 999, name: "One report", blurb: "For the roof in front of you" },
  { id: "five", reports: 5, cents: 3900, name: "Pack of 5", blurb: "For a week of bids" },
  { id: "twenty", reports: 20, cents: 12900, name: "Pack of 20", blurb: "For a busy month" },
];
const PACK_IDS: ReadonlyArray<ReportPack["id"]> = ["one", "five", "twenty"];
/** The packs that may be taken off sale; a single report is always sold. */
export const BUNDLE_IDS: ReadonlyArray<ReportPack["id"]> = ["five", "twenty"];

/** `packs`: the packs on sale now (the server's); left out, the packs as shipped — a paid pack is found by its id whatever is on sale. */
export const packById = (id: string | null | undefined, packs: readonly ReportPack[] = REPORT_PACKS): ReportPack | null => packs.find((p) => p.id === id) ?? null;
export const dollars = (cents: number): string => (cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`);
/** What one report costs in a pack, cents — rounded to the cent. */
export const centsEach = (p: ReportPack): number => Math.round(p.cents / p.reports);
/** How much a pack saves against buying its reports one at a time at `packs`' single price, whole percent (0 for the single report). */
export function packSaves(p: ReportPack, packs: readonly ReportPack[] = REPORT_PACKS): number {
  const one = packs.find((x) => x.id === "one") ?? REPORT_PACKS[0];
  return p.reports <= 1 ? 0 : Math.max(0, Math.round((1 - p.cents / (one.cents * p.reports)) * 100));
}
/** "5 for $39 · 20 for $129" — the packs beside the single report; "" when none is on sale. */
export const packsLine = (packs: readonly ReportPack[]): string => packs.filter((p) => p.reports > 1).map((p) => `${p.reports} for ${dollars(p.cents)}`).join(" · ");
/** The single report's price, cents: what "from …" says everywhere. */
export const fromCents = (packs: readonly ReportPack[]): number => (packs.find((p) => p.id === "one") ?? REPORT_PACKS[0]).cents;
/** The single report's price in words of a title or a letter ("$9.99"); on a page it is drawn by <Price>. */
export const fromPrice = (packs: readonly ReportPack[]): string => dollars(fromCents(packs));

/* ── The prices, set in Admin ─────────────────────────────────────────────────────────────────────────────────── */

/** What a measured roof costs JobFlex (the aerial measurement and the map lookups), cents. */
export const ROOF_COST_CENTS = 250;
/** No report is sold for less than this: under it a roof would be sold at a loss once the card's fee is paid. */
export const MIN_CENTS_A_REPORT = 300;
export const MAX_PACK_CENTS = 200_000;
/** What is left of one report's price after the roof and the card's fee (2.9% + 30¢ a payment), cents. */
export const keptPerReport = (p: ReportPack): number => Math.round((p.cents - (p.cents * 0.029 + 30)) / p.reports - ROOF_COST_CENTS);
/** What one payment leaves once the card's fee is paid and every report in it is measured, cents — never under $0.
 *  The investor figures take this off the ad spend in the cost of a customer (lib/investorOneTime). */
export const keptFromSale = (cents: number, reports: number): number => (Number.isFinite(cents) && Number.isFinite(reports) && cents > 0 && reports > 0 ? Math.max(0, Math.round(cents - (cents * 0.029 + 30) - reports * ROOF_COST_CENTS)) : 0);

export interface ReportPriceSetting {
  /** the price of each pack, cents */
  cents: Record<ReportPack["id"], number>;
  /** packs taken off sale (never the single report) */
  off: Array<ReportPack["id"]>;
  source: "admin" | "default";
  by: string | null;
  at: string | null;
}
export const DEFAULT_PRICE_SETTING: ReportPriceSetting = { cents: { one: REPORT_PACKS[0].cents, five: REPORT_PACKS[1].cents, twenty: REPORT_PACKS[2].cents }, off: [], source: "default", by: null, at: null };

/** Every pack at the setting's price, each marked on sale or not — the admin's form. */
export const allPacksFor = (setting: Pick<ReportPriceSetting, "cents" | "off">): Array<ReportPack & { on: boolean }> => REPORT_PACKS.map((p) => ({ ...p, cents: setting.cents[p.id], on: !setting.off.includes(p.id) }));
/** The packs on sale at the setting's prices — what a page shows and what Stripe is asked for. */
export const packsFor = (setting: Pick<ReportPriceSetting, "cents" | "off">): ReportPack[] => REPORT_PACKS.filter((p) => !setting.off.includes(p.id)).map((p) => ({ ...p, cents: setting.cents[p.id] }));

/**
 * What is wrong with a set of prices, in words; empty when it may be saved. The rules a price list has to keep to be
 * true to its own page ("A pack costs less") and never sell a roof at a loss:
 *   · every price is whole cents, and no report goes for less than $3 (a roof costs about $2.50, then the card's fee);
 *   · a pack on sale costs less a report than a single report, and the bigger pack less a report than the smaller;
 *   · the single report is always on sale.
 */
export function priceProblems(setting: Pick<ReportPriceSetting, "cents" | "off">): string[] {
  const out: string[] = [];
  const all = allPacksFor(setting);
  for (const p of all) {
    if (!Number.isInteger(p.cents) || p.cents <= 0) out.push(`${p.name}: type a price like 9.99.`);
    else if (p.cents > MAX_PACK_CENTS) out.push(`${p.name}: ${dollars(p.cents)} is more than a pack may cost (${dollars(MAX_PACK_CENTS)}).`);
    else if (centsEach(p) < MIN_CENTS_A_REPORT) out.push(`${p.name}: ${dollars(centsEach(p))} a report is under ${dollars(MIN_CENTS_A_REPORT)}. A roof costs us about ${dollars(ROOF_COST_CENTS)} to measure, then the card's fee, so this would sell at a loss.`);
  }
  if (out.length) return out;
  if (setting.off.includes("one")) out.push("A single report is always on sale.");
  const [one, five, twenty] = all;
  if (five.on && centsEach(five) >= one.cents) out.push(`Pack of 5 is ${dollars(centsEach(five))} a report, not less than a single report (${dollars(one.cents)}). A pack must cost less a report.`);
  if (twenty.on && centsEach(twenty) >= one.cents) out.push(`Pack of 20 is ${dollars(centsEach(twenty))} a report, not less than a single report (${dollars(one.cents)}). A pack must cost less a report.`);
  if (five.on && twenty.on && centsEach(twenty) >= centsEach(five)) out.push(`Pack of 20 is ${dollars(centsEach(twenty))} a report, not less than Pack of 5 (${dollars(centsEach(five))}). The bigger pack must be the cheaper a report.`);
  return out;
}

/** A stored or posted setting, tidied: known packs only, whole cents, known flags. Says nothing about whether it may be saved (priceProblems). */
export function cleanPriceSetting(raw: unknown): Pick<ReportPriceSetting, "cents" | "off"> {
  const r = (raw && typeof raw === "object" ? raw : {}) as { cents?: unknown; off?: unknown };
  const c = (r.cents && typeof r.cents === "object" ? r.cents : {}) as Record<string, unknown>;
  const cents = { ...DEFAULT_PRICE_SETTING.cents };
  for (const id of PACK_IDS) if (typeof c[id] === "number" && Number.isFinite(c[id])) cents[id] = Math.round(c[id] as number);
  const off = Array.isArray(r.off) ? PACK_IDS.filter((id) => (r.off as unknown[]).includes(id)) : [];
  return { cents, off };
}

/** "9.99", "$39", "1,290.00" → cents; null when it is not a price. */
export function centsFromText(text: string): number | null {
  const t = text.replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

/** Reports never expire; a balance is whole reports. */
export interface WalletReport {
  /** the order's id (./store roofOrder:<id>) */
  id: string;
  at: string;
  /** "1742 Harlow Pine Ct, Spokane, WA 99208" */
  address: string;
  areaSqft: number | null;
}

export interface ReportWallet {
  /** the private link's secret, and the row's key */
  token: string;
  /** a short public name for it in the admin's lists — never the token */
  ref: string;
  email: string;
  /** who the reports are prepared by — printed on each */
  company: { name: string; phone: string | null };
  /** reports left to make */
  credits: number;
  bought: number;
  used: number;
  /** newest first */
  reports: WalletReport[];
  /** tries that failed, by address key: how many, and when the last one was */
  tries: Record<string, { n: number; at: string }>;
  mode: "live" | "test";
  createdAt: string;
}

/** What a buyer's page is drawn from — the row without its secret (the token stays in the address bar) and its tries. */
export interface WalletView {
  company: { name: string; phone: string | null };
  email: string;
  credits: number;
  used: number;
  reports: WalletReport[];
}
export const walletView = (w: ReportWallet): WalletView => ({ company: w.company, email: w.email, credits: w.credits, used: w.used, reports: w.reports });

/** A buyer's page keeps this many reports listed; older ones stay on file under the admin's numbers. */
export const WALLET_REPORTS_KEPT = 200;
/** An address that fails this many times in a day is closed for the day. */
export const TRIES_A_DAY = 2;
/**
 * A page whose addresses fail this many times in a day rests until tomorrow. A failed try takes no report from the
 * buyer, but a lookup that finds no roof can still cost JobFlex its price — so one paid report cannot be turned into
 * an endless run of free lookups. Six is three addresses tried twice: more than a roofer's honest bad day.
 */
export const FAILS_A_DAY = 6;
const DAY_MS = 24 * 3_600_000;

const TOKEN_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export const TOKEN_LENGTH = 28;
export const isWalletToken = (v: unknown): v is string => typeof v === "string" && v.length === TOKEN_LENGTH && [...v].every((c) => TOKEN_ALPHABET.includes(c));
/** A token from random bytes (the caller brings them: crypto on the server, a fixed list in a check). */
export function tokenFrom(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < TOKEN_LENGTH; i++) out += TOKEN_ALPHABET[bytes[i % bytes.length] % TOKEN_ALPHABET.length];
  return out;
}

export const cleanEmail = (v: unknown): string | null => {
  const t = typeof v === "string" ? v.trim().toLowerCase() : "";
  return t.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(t) ? t : null;
};
export const cleanCompany = (name: unknown, phone: unknown): { name: string; phone: string | null } | null => {
  const n = typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, 80) : "";
  const p = typeof phone === "string" ? phone.replace(/[^\d+().\- x]/g, "").trim().slice(0, 30) : "";
  return n.length >= 2 ? { name: n, phone: p.replace(/\D/g, "").length >= 7 ? p : null } : null;
};

export interface ReportAddress {
  address: string;
  city: string;
  state: string;
  zip: string;
}
/** A US street address in four parts, tidied; null when a part is missing or plainly not one. */
export function cleanAddress(v: { address?: unknown; city?: unknown; state?: unknown; zip?: unknown }): ReportAddress | null {
  const s = (x: unknown, max: number) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, max) : "");
  const address = s(v.address, 120), city = s(v.city, 60), state = s(v.state, 2).toUpperCase(), zip = s(v.zip, 10);
  if (!/\d/.test(address) || address.length < 5 || city.length < 2 || !/^[A-Z]{2}$/.test(state) || !/^\d{5}(-\d{4})?$/.test(zip)) return null;
  return { address, city, state, zip };
}
export const addressLine = (a: ReportAddress): string => `${a.address}, ${a.city}, ${a.state} ${a.zip}`;

const STATE_CODES: Record<string, string> = {
  ALABAMA: "AL", ALASKA: "AK", ARIZONA: "AZ", ARKANSAS: "AR", CALIFORNIA: "CA", COLORADO: "CO", CONNECTICUT: "CT", DELAWARE: "DE",
  "DISTRICT OF COLUMBIA": "DC", FLORIDA: "FL", GEORGIA: "GA", HAWAII: "HI", IDAHO: "ID", ILLINOIS: "IL", INDIANA: "IN", IOWA: "IA",
  KANSAS: "KS", KENTUCKY: "KY", LOUISIANA: "LA", MAINE: "ME", MARYLAND: "MD", MASSACHUSETTS: "MA", MICHIGAN: "MI", MINNESOTA: "MN",
  MISSISSIPPI: "MS", MISSOURI: "MO", MONTANA: "MT", NEBRASKA: "NE", NEVADA: "NV", "NEW HAMPSHIRE": "NH", "NEW JERSEY": "NJ",
  "NEW MEXICO": "NM", "NEW YORK": "NY", "NORTH CAROLINA": "NC", "NORTH DAKOTA": "ND", OHIO: "OH", OKLAHOMA: "OK", OREGON: "OR",
  PENNSYLVANIA: "PA", "RHODE ISLAND": "RI", "SOUTH CAROLINA": "SC", "SOUTH DAKOTA": "SD", TENNESSEE: "TN", TEXAS: "TX", UTAH: "UT",
  VERMONT: "VT", VIRGINIA: "VA", WASHINGTON: "WA", "WEST VIRGINIA": "WV", WISCONSIN: "WI", WYOMING: "WY",
};

const STATE_SET = new Set(Object.values(STATE_CODES));

/**
 * One address however it was written down: "…, WA 98033-5292" and "…, wa 98033" are the same house. An address the
 * page already holds a report for is shown again, never measured (and paid for) twice — whether it was picked from
 * the suggestions (5-digit ZIP) or typed with the ZIP+4.
 */
export const sameAddressLine = (a: string, b: string): boolean => {
  const norm = (x: string) => x.toUpperCase().replace(/(\d{5})-\d{4}\b/g, "$1").replace(/[^A-Z0-9]+/g, " ").trim();
  return norm(a) === norm(b);
};

/**
 * ONE LINE, AS TYPED (owner, 2026-11-20: "where the buyer … types in the address, make it in one row and with auto
 * finder the address"). The buyer's page has one address field; a suggestion picked from the list comes with its
 * parts, and an address typed out in full is read here: "1742 Harlow Pine Ct, Spokane, WA 99208" — the street, the
 * city, then the state (two letters or its name) and the ZIP, with or without a comma between them and with or
 * without ", USA" after. Null when it cannot be read into the four parts (the page then says how to type it).
 */
export function parseAddressLine(text: unknown): ReportAddress | null {
  if (typeof text !== "string") return null;
  const parts = text.replace(/\s+/g, " ").replace(/,?\s*(USA|U\.S\.A\.|United States( of America)?|US)\s*$/i, "").split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  // the end: "WA 99208" (one part) or "WA, 99208" (two parts)
  let tail = parts.pop()!;
  if (/^\d{5}(-\d{4})?$/.test(tail) && parts.length >= 2) tail = `${parts.pop()} ${tail}`;
  const m = /^(.+?)\s+(\d{5}(?:-\d{4})?)$/.exec(tail);
  if (!m || parts.length < 1) return null;
  const st = m[1].toUpperCase().replace(/\./g, "").trim();
  const state = STATE_SET.has(st) ? st : STATE_CODES[st] ?? null;
  if (!state) return null;
  // "street, city" — or a street with its unit ("12 Main St, Apt 4, Springfield"): the last part is the city
  const city = parts.length >= 2 ? parts.pop()! : null;
  if (!city) return null;
  return cleanAddress({ address: parts.join(", "), city, state, zip: m[2] });
}
/** One address, however it was typed: the key its tries are counted under. */
export const addressKey = (a: ReportAddress): string => [a.address, a.city, a.state, a.zip.slice(0, 5)].map((p) => p.toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim()).join("|");

/* ── The balance's rules: each takes a wallet and gives the next one, or says why not ─────────────────────────── */

export type Refusal = { ok: false; error: string; code: "no-reports" | "closed-address" | "too-many-failures" };

/** A pack paid: its reports go on the balance. */
export function addPack(w: ReportWallet, pack: ReportPack): ReportWallet {
  return { ...w, credits: w.credits + pack.reports, bought: w.bought + pack.reports };
}

/** Whether this address may be tried now, and the words when it may not. */
export function mayTry(w: ReportWallet, a: ReportAddress, now: Date): { ok: true } | Refusal {
  const t = w.tries[addressKey(a)];
  if (t && t.n >= TRIES_A_DAY && now.getTime() - new Date(t.at).getTime() < DAY_MS) {
    return { ok: false, code: "closed-address", error: "We could not measure this address, twice. Nothing was taken from your reports. Please try another address — this one can be tried again tomorrow." };
  }
  if (w.credits < 1) return { ok: false, code: "no-reports", error: "There are no reports left on this page. Add a pack to make more." };
  const failsToday = Object.values(w.tries).reduce((a, x) => a + (now.getTime() - new Date(x.at).getTime() < DAY_MS ? x.n : 0), 0);
  if (failsToday >= FAILS_A_DAY) {
    return { ok: false, code: "too-many-failures", error: "Several addresses could not be measured today, so this page is resting until tomorrow. Nothing was taken from your reports. If the addresses are right, write to support@jobflex.app and we will look at them." };
  }
  return { ok: true };
}

/** The address is sent: one report is set aside. Call only after mayTry. */
export function setAside(w: ReportWallet): ReportWallet {
  return { ...w, credits: w.credits - 1 };
}

/** The roof was measured: the report set aside is used, and listed. The address's failed tries are forgotten. */
export function reportMade(w: ReportWallet, a: ReportAddress, report: Omit<WalletReport, "address">): ReportWallet {
  const tries = { ...w.tries };
  delete tries[addressKey(a)];
  return { ...w, used: w.used + 1, reports: [{ ...report, address: addressLine(a) }, ...w.reports].slice(0, WALLET_REPORTS_KEPT), tries };
}

/**
 * The roof was not measured: the report set aside goes back, and the try is counted against the address (a count
 * older than a day starts again). `counts` false: the failure was ours or the measuring service's (not the address's)
 * — the report goes back and no try is counted.
 */
export function reportFailed(w: ReportWallet, a: ReportAddress, now: Date, counts = true): ReportWallet {
  const key = addressKey(a);
  const was = w.tries[key];
  const fresh = was && now.getTime() - new Date(was.at).getTime() < DAY_MS ? was.n : 0;
  const tries = counts ? { ...w.tries, [key]: { n: fresh + 1, at: now.toISOString() } } : w.tries;
  // keep the map small: the newest forty addresses
  const kept = Object.fromEntries(Object.entries(tries).sort((x, y) => (x[1].at < y[1].at ? 1 : -1)).slice(0, 40));
  return { ...w, credits: w.credits + 1, tries: kept };
}

/** What the buyer reads after a failed try: the first time, try again; the second, another address. */
export function failureWords(w: ReportWallet, a: ReportAddress, why: string | null): string {
  const n = w.tries[addressKey(a)]?.n ?? 0;
  const lead = why ? `${why.replace(/\.$/, "")}.` : "We could not measure this roof.";
  return n >= TRIES_A_DAY
    ? `${lead} That is twice for this address, so it is closed for today. Nothing was taken from your reports: please go on to another address.`
    : `${lead} Nothing was taken from your reports. Check the address and try once more — the second try is free too.`;
}

/* ── What the admin's page counts ──────────────────────────────────────────────────────────────────────────────── */

export interface ReportPurchase {
  session: string;
  wallet: string; // the wallet's ref
  email: string;
  company: string;
  pack: ReportPack["id"];
  reports: number;
  cents: number;
  at: string;
  mode: "live" | "test";
}

export interface ReportOrder {
  id: string;
  wallet: string; // the wallet's ref
  email: string;
  address: string;
  state: string;
  at: string;
  ok: boolean;
  /** the roof measurement the report is made from, when it came out */
  measurementId: string | null;
  areaSqft: number | null;
  /** the stored PDFs, when they could be stored */
  /** the kept PDFs, and the report design they were made in (lib/roofReportShop/files REPORT_DESIGN; absent: before 4) */
  files: { contractor: string | null; homeowner: string | null; v?: number } | null;
  /** why it failed, in words */
  error: string | null;
  mode: "live" | "test";
}

export interface ShopNumbers {
  packs: number;
  reportsSold: number;
  cents: number;
  reportsMade: number;
  reportsLeft: number;
  failedTries: number;
  buyers: number;
  byPack: Array<{ pack: ReportPack["id"]; name: string; count: number; reports: number; cents: number }>;
}

/** ROOF REPORT SALES ON ADMIN → REVENUE (owner, 2026-11-23: "then show separately in revenue"). A pack is a one-time
 *  card payment with no subscription behind it, so it is in none of MRR, ARR or Collected there; the page shows it on
 *  its own. What buyers paid at checkout, before Stripe's fee — the same money Admin → Instant roof reports counts. */
export interface ReportSales {
  cents: number;
  sales: number;
  reports: number;
  buyers: number;
  last30: { cents: number; sales: number };
  last7: { cents: number; sales: number };
  /** When the newest sale was paid; null with none. */
  lastAt: string | null;
}
export function reportSales(purchases: readonly ReportPurchase[], mode: "live" | "test", now: number = Date.now()): ReportSales {
  const buys = purchases.filter((p) => p.mode === mode && Number.isFinite(p.cents) && p.cents > 0 && !Number.isNaN(Date.parse(p.at)));
  const within = (days: number) => {
    const of = buys.filter((p) => { const at = Date.parse(p.at); return at <= now && now - at < days * 86_400_000; });
    return { cents: of.reduce((a, p) => a + p.cents, 0), sales: of.length };
  };
  return {
    cents: buys.reduce((a, p) => a + p.cents, 0),
    sales: buys.length,
    reports: buys.reduce((a, p) => a + (p.reports > 0 ? p.reports : 0), 0),
    buyers: new Set(buys.map((p) => (p.email ?? "").trim().toLowerCase())).size,
    last30: within(30),
    last7: within(7),
    lastAt: buys.length ? buys.map((p) => p.at).sort().at(-1) ?? null : null,
  };
}

/** The admin page's figures from the rows. `mode`: count only live money, or only the test mode's. */
export function shopNumbers(purchases: readonly ReportPurchase[], orders: readonly ReportOrder[], mode: "live" | "test"): ShopNumbers {
  const buys = purchases.filter((p) => p.mode === mode);
  const made = orders.filter((o) => o.mode === mode);
  const reportsSold = buys.reduce((a, p) => a + p.reports, 0);
  const reportsMade = made.filter((o) => o.ok).length;
  return {
    packs: buys.length,
    reportsSold,
    cents: buys.reduce((a, p) => a + p.cents, 0),
    reportsMade,
    reportsLeft: Math.max(0, reportsSold - reportsMade),
    failedTries: made.filter((o) => !o.ok).length,
    buyers: new Set(buys.map((p) => p.email)).size,
    byPack: REPORT_PACKS.map((pk) => {
      const of = buys.filter((p) => p.pack === pk.id);
      return { pack: pk.id, name: pk.name, count: of.length, reports: of.reduce((a, p) => a + p.reports, 0), cents: of.reduce((a, p) => a + p.cents, 0) };
    }),
  };
}
