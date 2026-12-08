import "server-only";
// TRAFFIC BY PRODUCT (2026-11-17, multi-account plan part 4 — owner's brief §6: "Traffic 1 — Deck Studio … each
// Traffic dashboard must display the customers originally acquired through its product … users must not disappear
// from the original acquisition dashboard because they later use other JobFlex tools"; §8: "no double counting").
//
// ONE READ FOR EVERY PRODUCT AT ONCE, for a date range (the product pages and the All Traffic strip read it alike):
//   · Meta's figures (AdDailyStat, lib/ads/sync): spend, impressions, clicks, link clicks, reach per campaign and day;
//     a campaign counts for its own product (AdCampaign.productId) else its account's primary one;
//   · visitors (PostHog, ONE grouped query for all products — the team's 120-an-hour budget, lib/posthog-cache): each
//     person's first page in the range, its landing word / Meta campaign id / utm_campaign and GeoIP state;
//   · the companies (JobFlex's database): signed up in the range, each ONCE, under the product of its FIRST ad
//     (Acquisition, lib/ads/acquisition) — or, for a company made before that existed, the tags its signup kept
//     (Organization.utm*, landingIndustry: the last ad before signup), marked so; then its trial, whether it pays, and
//     its MRR (the saved Revenue read, SyncState revenueReport — never a Stripe call from here). Test, hidden, deleted
//     and our own companies are left out, as everywhere else.
// Every figure says where it is from: Meta (their report, their attribution) or JobFlex (our own first-ad rule).
//
// 2026-11-23 (owner: "All traffic … every sign-up all together and the total spend … per traffic … the exact budget
// spent and the exact count of sign-ups per campaign"; of Promotions: "only accounts that signed up for the
// complimentary, and the money spent only for the complimentary"): which product a company, a campaign or a visitor
// counts for is lib/ads/attribution's one rule. The giveaway's product (all its campaigns named for the Complimentary
// giveaway) holds the giveaway's ads, the visitors of its page and the companies that claimed the plan — each once, in
// the totals like every product. A campaign's sign-ups are the companies its product counts whose first ad it was.
import { db } from "@/lib/db";
import { isCompCampaignName } from "@/lib/compPlan/shared";
import { statsHiddenIds } from "@/lib/statsHidden";
import { readAttribution, spanSignups } from "@/lib/ads/attribution";
import { cachedRows, POSTHOG_TTL } from "@/lib/posthog-cache";
import { runTrafficQuery } from "@/lib/traffic-server";
import { HOST_SQL, UA_SQL, BROWSER_TYPE_SQL, visitorRuleSql } from "@/lib/traffic-visitor";
import { parseLandingKeys, productForLandingKey } from "@/lib/ads/shared";
import { COMP_LANDING_PATH } from "@/lib/compPlan/shared";
import type { LiveScope } from "@/lib/ads/liveScope";

/** "1" = today (Pacific): what each campaign spent and brought so far today. */
export const RANGES = { "1": 1, "7": 7, "30": 30, "90": 90, all: 0 } as const;
export type RangeKey = keyof typeof RANGES;
export const TRAFFIC_TZ_LABEL = "America/Los_Angeles";
const SINCE_ALL = "2026-09-30"; // the first day of the paid ads (lib/traffic-visitor TRAFFIC_SINCE)

export function rangeOf(key: string | undefined | null, now = new Date()): { key: RangeKey; from: string; to: string } {
  const k: RangeKey = key && key in RANGES ? (key as RangeKey) : "30";
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: TRAFFIC_TZ_LABEL, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const days = RANGES[k];
  const from = days ? new Date(Date.parse(`${today}T00:00:00Z`) - (days - 1) * 86_400_000).toISOString().slice(0, 10) : SINCE_ALL;
  return { key: k, from: from < SINCE_ALL ? SINCE_ALL : from, to: today };
}

/** Midnight of a calendar day in the report's time zone, as an instant (summer and winter time alike). */
export function zonedMidnight(day: string, tz = TRAFFIC_TZ_LABEL): Date {
  const guess = Date.parse(`${day}T00:00:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(guess));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asLocal = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return new Date(guess - (asLocal - guess));
}

export interface Money { spendCents: number; impressions: number; clicks: number; linkClicks: number; reach: number }
export interface Funnel { visitors: number | null; visitorsFromAds: number | null; signups: number; trials: number; paying: number; newMrr: number }
/** `apart`: a giveaway campaign with no giveaway product to count for (lib/ads/attribution) — its figures are its row's alone, in no product's totals. */
export interface CampaignRow { apart?: true; id: string; externalId: string; name: string; status: string; accountExternalId: string; accountName: string; productKey: string | null; money: Money; signups: number; trials: number; paying: number; newMrr: number }
export interface CustomerRow {
  orgId: string; name: string; signedUpAt: string; source: "first-touch" | "signup-tags" | "unknown" | "before-tracking";
  platform: string | null; campaign: string | null; state: string | null; plan: string; status: string; paying: boolean; mrr: number;
  tools: string[]; lastActiveAt: string | null; corrected: boolean;
  /** The read campaign (AdCampaign.id) its first ad was, when known — the map's campaign filter. */
  campaignId: string | null;
}
export interface ProductBlock {
  key: string | null; // null = no product's ad (unknown, organic, other)
  name: string; color: string; trafficNumber: number;
  /** The Complimentary giveaway's product: its sign-ups are the plan's claims, its "trials" the claims that started a
   *  paid plan since (lib/ads/attribution). */
  comp?: true;
  money: Money; funnel: Funnel;
  accounts: Array<{ id: string; externalId: string; name: string; pixelId: string | null; status: string; pixelStatus: string; lastSyncAt: string | null; capiEnabled: boolean; currency: string | null }>;
  days: Array<{ date: string; spendCents: number; clicks: number; signups: number }>;
  campaigns: CampaignRow[];
  states: Array<{ state: string; visitors: number; signups: number; paying: number }>;
  customers: CustomerRow[];
}
export interface ProductTraffic {
  range: { key: RangeKey; from: string; to: string };
  products: ProductBlock[];
  /** Every product together — each company and each visitor once. */
  total: { money: Money; funnel: Funnel };
  visitorsError: string | null;
  ready: boolean;
  /** The whole company's MRR and paying customers today (the saved Revenue read), null without one (part 6). */
  company: { mrr: number; paying: number; asOf: string | null } | null;
  /** The visitor rows as the map wants them (part 5): product, campaign when known, country / state, how many. */
  visitorCells: Array<{ productKey: string | null; campaignId: string | null; country: string; state: string | null; visitors: number; fromAd: boolean }>;
}

const zeroMoney = (): Money => ({ spendCents: 0, impressions: 0, clicks: 0, linkClicks: 0, reach: 0 });
const addMoney = (m: Money, x: { spendCents: number; impressions: number; clicks: number; linkClicks: number; reach: number }) => {
  m.spendCents += x.spendCents; m.impressions += x.impressions; m.clicks += x.clicks; m.linkClicks += x.linkClicks; m.reach += x.reach;
};

// ── visitors: one PostHog question for every product ─────────────────────────────────────────────────────────────
const sqlDate = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? d : SINCE_ALL);
export function buildProductVisitorsQuery(from: string, to: string): string {
  const prop = (name: string) => `ifNull(toString(properties.${name}), '')`;
  const production = visitorRuleSql({ host: "hostname", ua: "ua", browserType: "browser_type", event: "'$pageview'" }, "production");
  const param = (name: string) => `extractURLParameter(first_url, '${name}')`;
  // `offer`: the visit opened the Complimentary giveaway's page (the giveaway's product counts it, 2026-11-23). Last
  // column, so an answer cached before it reads as "no".
  return `SELECT word, cid, camp, country, region, from_ad, count() AS visitors, offer FROM (
  SELECT person,
    lower(coalesce(nullIf(${param("tool")}, ''), nullIf(${param("industry")}, ''), ${param("trade")})) AS word,
    ${param("jf_c")} AS cid, camp, country, region, from_ad, offer
  FROM (
    SELECT person, argMin(url, ts) AS first_url, argMin(campaign, ts) AS camp, argMin(cc, ts) AS country, argMin(rc, ts) AS region, max(ad) AS from_ad,
      max(pathname = '${COMP_LANDING_PATH}' OR startsWith(pathname, '${COMP_LANDING_PATH}/')) AS offer
    FROM (
      SELECT toString(person_id) AS person, timestamp AS ts, ${prop("$current_url")} AS url, ${prop("utm_campaign")} AS campaign,
        ${prop("$geoip_country_code")} AS cc, ${prop("$geoip_subdivision_1_code")} AS rc,
        (${prop("utm_source")} != '' OR ${prop("fbclid")} != '' OR ${prop("gclid")} != '') AS ad,
        ifNull(nullIf(${prop("$pathname")}, ''), path(${prop("$current_url")})) AS pathname,
        ${HOST_SQL} AS hostname, ${UA_SQL} AS ua, ${BROWSER_TYPE_SQL} AS browser_type
      FROM events
      WHERE event = '$pageview' AND timestamp >= toDateTime('${sqlDate(from)} 00:00:00', '${TRAFFIC_TZ_LABEL}')
        AND timestamp < toDateTime('${sqlDate(to)} 00:00:00', '${TRAFFIC_TZ_LABEL}') + INTERVAL 1 DAY
    )
    WHERE ${production} AND pathname != '/admin' AND NOT startsWith(pathname, '/admin/') AND NOT startsWith(pathname, '/dashboard')
    GROUP BY person
  )
)
GROUP BY word, cid, camp, country, region, from_ad, offer
ORDER BY visitors DESC
LIMIT 5000`;
}

interface VisitorRow { word: string; cid: string; camp: string; country: string; region: string; fromAd: boolean; visitors: number; offer: boolean }
async function visitorRows(from: string, to: string): Promise<{ rows: VisitorRow[]; error: string | null }> {
  try {
    const read = await cachedRows(`product visitors|${from}|${to}`, POSTHOG_TTL.history, () => runTrafficQuery(buildProductVisitorsQuery(from, to), "product visitors"));
    const rows = read.rows.map((r) => {
      const a = Array.isArray(r) ? r : [];
      return { word: String(a[0] ?? ""), cid: String(a[1] ?? ""), camp: String(a[2] ?? ""), country: String(a[3] ?? ""), region: String(a[4] ?? ""), fromAd: a[5] === true || a[5] === 1 || a[5] === "1", visitors: Math.max(0, Math.round(Number(a[6]) || 0)), offer: a[7] === true || a[7] === 1 || a[7] === "1" };
    });
    return { rows, error: read.stale ? `PostHog unavailable — showing data from ${new Date(read.at).toLocaleTimeString("en-US")}` : null };
  } catch (err) {
    return { rows: [], error: err instanceof Error ? err.message.slice(0, 160) : "PostHog did not answer." };
  }
}

// ── the tools a company uses now (B: product activity — never moves its first ad) ────────────────────────────────
const TOOL_ROUTES: Array<[RegExp, string]> = [
  [/^\/dashboard\/(design-studio|deck-)/, "Deck Studio"], [/^\/dashboard\/hvac/, "HVAC"], [/^\/dashboard\/fence/, "Fence"],
  [/^\/dashboard\/roof/, "Roofing"], [/^\/dashboard\/lawn/, "Landscaping"], [/^\/dashboard\/projects/, "Projects"],
  [/^\/dashboard\/(blueprint|manual-)/, "Blueprint"], [/^\/dashboard\/video-estimator/, "Video"], [/^\/dashboard\/(crm|clients|client-detail|leads|pipeline|inbox)/, "CRM"],
  [/^\/dashboard\/(proposals|quotes)/, "Proposals"], [/^\/dashboard\/(jobs|calendar)/, "Jobs & calendar"],
];
const toolOf = (route: string) => TOOL_ROUTES.find(([re]) => re.test(route))?.[1] ?? null;

/** "…, Bellevue, WA 98004" → "WA". */
function stateOf(address: string | null | undefined): string | null {
  const m = (address ?? "").match(/,\s*([A-Z]{2})\s*(\d{5}(-\d{4})?)?\s*(,\s*(USA|US|United States))?\s*$/i);
  return m ? m[1].toUpperCase() : null;
}

/** What makes a visitor this product's, for its live panel (lib/ads/liveScope): its campaigns' Meta ids and names
 *  (lib/ads/attribution's rule — a giveaway campaign is the giveaway product's), its landing words, and whether it is
 *  the giveaway's product. Null when there is no such product. */
export async function liveScopeFor(productKey: string): Promise<LiveScope | null> {
  try {
    const at = await readAttribution();
    const p = at.products.find((x) => x.key === productKey);
    if (!p) return null;
    const campaigns = at.campaigns.filter((c) => at.campaignKey.get(c.id) === p.key);
    return {
      key: p.key, name: p.name,
      campaignIds: campaigns.map((c) => c.externalId).filter((x) => /^\d{3,30}$/.test(x)),
      campaignNames: [...new Set(campaigns.map((c) => c.name).filter(Boolean))],
      words: [...new Set([p.key, ...parseLandingKeys(p.landingKeys)])],
      ...(at.compKeys.has(p.key) ? { comp: true } : {}),
    };
  } catch {
    return null;
  }
}

export async function productTraffic(rangeKey: string | null | undefined): Promise<ProductTraffic> {
  const range = rangeOf(rangeKey);
  const empty: ProductTraffic = { range, products: [], total: { money: zeroMoney(), funnel: { visitors: null, visitorsFromAds: null, signups: 0, trials: 0, paying: 0, newMrr: 0 } }, visitorsError: null, ready: false, visitorCells: [], company: null };
  let at;
  try {
    at = await readAttribution();
  } catch {
    return empty;
  }
  const { products, accounts, campaigns, campaignKey, findCampaign, words } = at;
  const fromDate = zonedMidnight(range.from);
  const toDate = zonedMidnight(new Date(Date.parse(`${range.to}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10));

  const [stats, hidden, visitors] = await Promise.all([
    db.adDailyStat.findMany({ where: { date: { gte: range.from, lte: range.to } }, select: { campaignId: true, date: true, spendCents: true, impressions: true, clicks: true, linkClicks: true, reach: true } }),
    statsHiddenIds(),
    visitorRows(range.from, range.to),
  ]);

  // ── blocks ──
  const blocks = new Map<string | null, ProductBlock>();
  products.forEach((p, i) =>
    blocks.set(p.key, {
      key: p.key, name: p.name, color: p.color, trafficNumber: i + 1, money: zeroMoney(),
      ...(at.compKeys.has(p.key) ? { comp: true as const } : {}),
      funnel: { visitors: visitors.error && !visitors.rows.length ? null : 0, visitorsFromAds: visitors.error && !visitors.rows.length ? null : 0, signups: 0, trials: 0, paying: 0, newMrr: 0 },
      accounts: accounts.filter((a) => a.products.some((x) => x.primary && x.productId === p.id)).map((a) => ({ id: a.id, externalId: a.externalId, name: a.name, pixelId: a.pixelId, status: a.status, pixelStatus: a.pixelStatus, lastSyncAt: a.lastSyncAt?.toISOString() ?? null, capiEnabled: a.capiEnabled, currency: a.currency })),
      days: [], campaigns: [], states: [], customers: [],
    }),
  );
  blocks.set(null, { key: null, name: "No product's ad", color: "#8A8F98", trafficNumber: 0, money: zeroMoney(), funnel: { visitors: visitors.error && !visitors.rows.length ? null : 0, visitorsFromAds: visitors.error && !visitors.rows.length ? null : 0, signups: 0, trials: 0, paying: 0, newMrr: 0 }, accounts: [], days: [], campaigns: [], states: [], customers: [] });
  const block = (k: string | null) => blocks.get(k && blocks.has(k) ? k : null) as ProductBlock;
  const dayOf = (b: ProductBlock, date: string) => {
    let d = b.days.find((x) => x.date === date);
    if (!d) { d = { date, spendCents: 0, clicks: 0, signups: 0 }; b.days.push(d); }
    return d;
  };
  const stateRow = (b: ProductBlock, state: string) => {
    let s = b.states.find((x) => x.state === state);
    if (!s) { s = { state, visitors: 0, signups: 0, paying: 0 }; b.states.push(s); }
    return s;
  };

  // Meta's figures. A giveaway campaign counts for the giveaway's product (lib/ads/attribution); with none it is kept
  // apart — its own row's figures, in no product's spend, clicks or visitors.
  const perCampaign = new Map<string, Money>();
  for (const s of stats) {
    const m = perCampaign.get(s.campaignId) ?? zeroMoney();
    addMoney(m, s);
    perCampaign.set(s.campaignId, m);
    if (at.apart.has(s.campaignId)) continue;
    const b = block(campaignKey.get(s.campaignId) ?? null);
    addMoney(b.money, s);
    const d = dayOf(b, s.date);
    d.spendCents += s.spendCents; d.clicks += s.clicks;
  }

  // Visitors: by the campaign their link named (Meta's id, or the id sent as its name), else their landing word; the
  // giveaway's — its campaigns, a campaign named for it, or its page — for the giveaway's product.
  const visitorCells: ProductTraffic["visitorCells"] = [];
  for (const v of visitors.rows) {
    const vc = findCampaign(v.cid || null, v.camp || null);
    let k = (vc ? campaignKey.get(vc.id) ?? null : null) ?? productForLandingKey(words, v.word)?.key ?? null;
    if ((vc && at.apart.has(vc.id)) || (!at.compHome && isCompCampaignName(v.camp))) continue;   // kept apart: in no product's count
    if (at.compHome && !k && (v.offer || isCompCampaignName(v.camp))) k = at.compHome;
    visitorCells.push({ productKey: k, campaignId: vc?.id ?? null, country: v.country, state: v.country === "US" && /^[A-Z]{2}$/.test(v.region) ? v.region : null, visitors: v.visitors, fromAd: v.fromAd });
    const b = block(k);
    if (b.funnel.visitors !== null) b.funnel.visitors += v.visitors;
    if (b.funnel.visitorsFromAds !== null && v.fromAd) b.funnel.visitorsFromAds += v.visitors;
    if (v.country === "US" && /^[A-Z]{2}$/.test(v.region)) stateRow(b, v.region).visitors += v.visitors;
  }

  // Companies: every sign-up of the range once, under the product that brought it (lib/ads/attribution) — a
  // complimentary claim on the day it claimed, for the giveaway's product.
  const signups = await spanSignups(at, fromDate, toDate, hidden, { skipInternal: true });
  const detail = signups.length
    ? await db.organization.findMany({ where: { id: { in: signups.map((x) => x.id) } }, select: { id: true, name: true, address: true, acquisition: { select: { correctedAt: true } }, subscription: { select: { plan: true, status: true, provider: true, trialEndsAt: true, externalCustomerId: true } } } })
    : [];
  const detailById = new Map(detail.map((o) => [o.id, o]));
  const revenue = await db.syncState.findUnique({ where: { key: "revenueReport" } }).catch(() => null);
  const mrrByCustomer = new Map<string, { monthly: number; status: string }>();
  let company: ProductTraffic["company"] = null;
  try {
    const parsed = revenue ? (JSON.parse(revenue.cursor) as { asOf?: string; mrr?: number; customers?: Array<{ id?: string; monthly?: number; status?: string }> }) : null;
    if (parsed && typeof parsed.mrr === "number") company = { mrr: parsed.mrr, paying: (parsed.customers ?? []).filter((c) => /^(active|past_due)$/i.test(String(c.status ?? "")) && Number(c.monthly) > 0).length, asOf: typeof parsed.asOf === "string" ? parsed.asOf : null };
    for (const c of parsed?.customers ?? []) if (typeof c.id === "string") mrrByCustomer.set(c.id, { monthly: Number(c.monthly) || 0, status: String(c.status ?? "") });
  } catch {
    /* no saved read: MRR reads 0, paying reads from the subscription row */
  }
  const usage = signups.length
    ? await db.pageView.findMany({ where: { organizationId: { in: signups.map((o) => o.id) }, at: { gte: new Date(Date.now() - 30 * 86_400_000) } }, select: { organizationId: true, route: true, at: true } })
    : [];
  const toolsByOrg = new Map<string, Map<string, number>>();
  const lastByOrg = new Map<string, Date>();
  for (const u of usage) {
    const t = toolOf(u.route);
    if (t) {
      const m = toolsByOrg.get(u.organizationId) ?? new Map<string, number>();
      m.set(t, (m.get(t) ?? 0) + 1);
      toolsByOrg.set(u.organizationId, m);
    }
    const last = lastByOrg.get(u.organizationId);
    if (!last || u.at > last) lastByOrg.set(u.organizationId, u.at);
  }
  const campaignSignups = new Map<string, { signups: number; trials: number; paying: number; newMrr: number }>();
  for (const o of signups) {
    const d = detailById.get(o.id);
    if (!d) continue;
    const sub = d.subscription;
    const rev = sub?.externalCustomerId ? mrrByCustomer.get(sub.externalCustomerId) : undefined;
    const paying = rev ? /^(active|past_due)$/i.test(rev.status) && rev.monthly > 0 : !!sub && sub.provider === "STRIPE" && sub.status === "ACTIVE";
    const trial = !!sub && (!!sub.trialEndsAt || sub.status === "TRIALING");
    const mrr = paying ? rev?.monthly ?? 0 : 0;
    const b = block(o.key);
    b.funnel.signups++;
    if (trial) b.funnel.trials++;
    if (paying) { b.funnel.paying++; b.funnel.newMrr += mrr; }
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: TRAFFIC_TZ_LABEL, year: "numeric", month: "2-digit", day: "2-digit" }).format(o.at);
    dayOf(b, day).signups++;
    const st = stateOf(d.address);
    if (st) { const s = stateRow(b, st); s.signups++; if (paying) s.paying++; }
    if (o.campaignId) { const cs = campaignSignups.get(o.campaignId) ?? { signups: 0, trials: 0, paying: 0, newMrr: 0 }; cs.signups++; if (trial) cs.trials++; if (paying) { cs.paying++; cs.newMrr += mrr; } campaignSignups.set(o.campaignId, cs); }
    const tools = [...(toolsByOrg.get(o.id)?.entries() ?? [])].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([t]) => t);
    b.customers.push({
      orgId: o.id, name: d.name, signedUpAt: o.at.toISOString(), source: o.source, platform: o.platform, campaign: o.campaign, state: st,
      plan: sub?.plan ?? "FREE", status: sub?.status ?? "NONE", paying, mrr, tools, lastActiveAt: lastByOrg.get(o.id)?.toISOString() ?? null, corrected: !!d.acquisition?.correctedAt,
      campaignId: o.campaignId,
    });
  }

  // Campaigns: every one of the product's accounts' (and those moved to it), whatever their state or delivery.
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  for (const c of campaigns) {
    const b = block(campaignKey.get(c.id) ?? null);
    const acc = accountById.get(c.accountId);
    const cs = campaignSignups.get(c.id) ?? { signups: 0, trials: 0, paying: 0, newMrr: 0 };
    b.campaigns.push({
      id: c.id, externalId: c.externalId, name: c.name, status: c.effectiveStatus || c.status, accountExternalId: acc?.externalId ?? "",
      accountName: acc?.name ?? "", productKey: campaignKey.get(c.id) ?? null, money: perCampaign.get(c.id) ?? zeroMoney(), signups: cs.signups, trials: cs.trials, paying: cs.paying, newMrr: cs.newMrr,
      ...(at.apart.has(c.id) ? { apart: true as const } : {}),
    });
  }

  const out = [...blocks.values()];
  for (const b of out) {
    b.days.sort((x, y) => (x.date < y.date ? -1 : 1));
    b.campaigns.sort((x, y) => y.money.spendCents - x.money.spendCents || y.signups - x.signups || x.name.localeCompare(y.name));
    b.states.sort((x, y) => y.signups - x.signups || y.visitors - x.visitors);
    b.customers.sort((x, y) => (x.signedUpAt < y.signedUpAt ? 1 : -1));
  }
  // Every product together — the giveaway's too (owner, 2026-11-23: "all together and the total spend").
  const total = { money: zeroMoney(), funnel: { visitors: visitors.error && !visitors.rows.length ? null : 0, visitorsFromAds: visitors.error && !visitors.rows.length ? null : 0, signups: 0, trials: 0, paying: 0, newMrr: 0 } as Funnel };
  for (const b of out) {
    addMoney(total.money, b.money);
    if (total.funnel.visitors !== null && b.funnel.visitors !== null) total.funnel.visitors += b.funnel.visitors;
    if (total.funnel.visitorsFromAds !== null && b.funnel.visitorsFromAds !== null) total.funnel.visitorsFromAds += b.funnel.visitorsFromAds;
    total.funnel.signups += b.funnel.signups; total.funnel.trials += b.funnel.trials; total.funnel.paying += b.funnel.paying; total.funnel.newMrr += b.funnel.newMrr;
  }
  return { range, products: out, total, visitorsError: visitors.error, ready: true, visitorCells, company };
}
