import "server-only";
// THE ALL-ACCOUNTS MAP — its data (2026-11-17, multi-account plan part 5; owner's brief §7: "ALL TRAFFIC — UNIFIED
// ADVERTISING MAP … all advertising campaigns from all connected Meta accounts simultaneously … maintain a clear
// distinction between Meta-reported advertising geography, JobFlex website visitor geography, and registered customer
// geography … do not fabricate precise geographic data").
//
// One read for a date range, handed whole to the page, which filters it in the browser (accounts, products,
// campaigns) without asking again:
//   · META — AdGeoStat (lib/ads/sync readGeo): each campaign's spend / impressions / clicks per region, summed over
//     the range. Where the ads were SHOWN, as Meta aggregates it; "Unknown" and other countries' regions are kept as
//     rows that are not on the map, never dropped;
//   · VISITORS — the product traffic read's PostHog cells (GeoIP of each person's first page, country / state);
//   · CUSTOMERS — the companies signed up in the range, by their address's state, under their first ad.
// Every campaign of every connected account is listed — running, paused, archived, with or without delivery or
// geography.
import { db } from "@/lib/db";
import { productTraffic, type RangeKey } from "@/lib/ads/productTraffic";

export interface MapCampaign {
  id: string; externalId: string; name: string; status: string; accountId: string; accountExternalId: string;
  productKey: string | null; spendCents: number; hasGeo: boolean; signups: number;
}
export interface AdsMapData {
  range: { key: RangeKey; from: string; to: string };
  products: Array<{ key: string; name: string; color: string; trafficNumber: number }>;
  accounts: Array<{ id: string; externalId: string; name: string; productKey: string | null; geoReadAt: string | null; geoError: string | null }>;
  campaigns: MapCampaign[];
  /** Meta: per campaign and region over the range. */
  geo: Array<{ campaignId: string; region: string; state: string | null; spendCents: number; impressions: number; clicks: number }>;
  visitors: Array<{ productKey: string | null; campaignId: string | null; country: string; state: string | null; visitors: number }>;
  customers: Array<{ productKey: string | null; campaignId: string | null; state: string | null; paying: boolean }>;
  visitorsError: string | null;
  ready: boolean;
}

export async function adsMapData(rangeKey: string | null | undefined): Promise<AdsMapData> {
  const pt = await productTraffic(rangeKey);
  const base: AdsMapData = { range: pt.range, products: [], accounts: [], campaigns: [], geo: [], visitors: [], customers: [], visitorsError: pt.visitorsError, ready: false };
  if (!pt.ready) return base;
  const [accounts, campaigns, geoRows, geoEver, marks] = await Promise.all([
    db.adAccount.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, externalId: true, name: true, products: { where: { primary: true }, select: { product: { select: { key: true } } } } } }),
    db.adCampaign.findMany({ select: { id: true, externalId: true, name: true, status: true, effectiveStatus: true, accountId: true } }),
    db.adGeoStat.groupBy({ by: ["campaignId", "region", "state"], where: { date: { gte: pt.range.from, lte: pt.range.to } }, _sum: { spendCents: true, impressions: true, clicks: true } }).catch(() => []),
    db.adGeoStat.groupBy({ by: ["campaignId"], _count: { _all: true } }).catch(() => []),
    db.syncState.findMany({ where: { key: { startsWith: "adgeo:" } } }).catch(() => []),
  ]);
  const hasGeo = new Set(geoEver.map((g) => g.campaignId));
  const markOf = new Map(marks.map((m) => {
    try { return [m.key.slice(6), JSON.parse(m.cursor) as { at?: string; error?: string }] as const; } catch { return [m.key.slice(6), {}] as const; }
  }));
  // The product traffic read already decided each campaign's product and its spend and sign-ups in the range.
  const fromBlocks = new Map<string, { productKey: string | null; spendCents: number; signups: number }>();
  for (const b of pt.products) for (const c of b.campaigns) fromBlocks.set(c.id, { productKey: b.key, spendCents: c.money.spendCents, signups: c.signups });
  const accById = new Map(accounts.map((a) => [a.id, a]));
  return {
    range: pt.range,
    products: pt.products.filter((p) => p.key).map((p) => ({ key: p.key as string, name: p.name, color: p.color, trafficNumber: p.trafficNumber })),
    accounts: accounts.map((a) => ({ id: a.id, externalId: a.externalId, name: a.name, productKey: a.products[0]?.product.key ?? null, geoReadAt: markOf.get(a.id)?.at ?? null, geoError: markOf.get(a.id)?.error ?? null })),
    campaigns: campaigns
      .map((c) => ({
        id: c.id, externalId: c.externalId, name: c.name, status: c.effectiveStatus || c.status, accountId: c.accountId, accountExternalId: accById.get(c.accountId)?.externalId ?? "",
        productKey: fromBlocks.get(c.id)?.productKey ?? null, spendCents: fromBlocks.get(c.id)?.spendCents ?? 0, hasGeo: hasGeo.has(c.id), signups: fromBlocks.get(c.id)?.signups ?? 0,
      }))
      .sort((x, y) => y.spendCents - x.spendCents || x.name.localeCompare(y.name)),
    geo: geoRows.map((g) => ({ campaignId: g.campaignId, region: g.region, state: g.state, spendCents: g._sum.spendCents ?? 0, impressions: g._sum.impressions ?? 0, clicks: g._sum.clicks ?? 0 })),
    visitors: pt.visitorCells.map((v) => ({ productKey: v.productKey, campaignId: v.campaignId, country: v.country, state: v.state, visitors: v.visitors })),
    customers: pt.products.flatMap((b) => b.customers.map((c) => ({ productKey: b.key, campaignId: c.campaignId, state: c.state, paying: c.paying }))),
    visitorsError: pt.visitorsError,
    ready: true,
  };
}
