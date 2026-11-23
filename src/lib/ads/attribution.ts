import "server-only";
// WHICH PRODUCT BROUGHT EACH COMPANY — one reader for every traffic page (2026-11-23; the rules: ./attributionRules).
// lib/ads/productTraffic (the product pages and By product), and actions/trafficDashboard (the live panel's sign-ups
// and the sign-up rail, on All traffic and on each product's page) ask here, so a company is the same product's
// everywhere, and counted once.
//
// A COMPANY counts for the product of its FIRST ad (Acquisition, lib/ads/acquisition) — an admin's correction kept as
// given; with no product on the record, the campaign its first ad was (by Meta's id, or the id sent as the campaign's
// name); for a company made before first ads were kept, the tags its sign-up kept (its last ad), else its trade.
// A COMPANY THAT CLAIMED THE COMPLIMENTARY PLAN counts for the giveaway's product (./attributionRules compProductKeys)
// whatever ad it came by, on the day it claimed it — the claim is its sign-up; buying a plan later never moves it.
// With no giveaway product it counts by its own first ad, like any company.
import { cache } from "react";
import { db } from "@/lib/db";
import { COMP_ONLY_ORG, isCompCampaignName } from "@/lib/compPlan/shared";
import { compCountedFrom } from "@/lib/compPlan/stats";
import { readCompRecords } from "@/lib/compPlan/server";
import { landingWordOf, parseLandingKeys, productForLandingKey } from "@/lib/ads/shared";
import { campaignFinder, compHomeOf, compProductKeys } from "@/lib/ads/attributionRules";

export type PlaceSource = "first-touch" | "signup-tags" | "unknown" | "before-tracking";

export interface OrgForPlace {
  id: string;
  utmSource: string | null;
  utmCampaign: string | null;
  landingIndustry: string | null;
  acquisition: { productKey: string | null; source: string; platform: string | null; utmCampaign: string | null; campaignExternalId: string | null; correctedAt: Date | null } | null;
}

export interface Place {
  /** The product it counts for (null = no product's ad). */
  key: string | null;
  source: PlaceSource;
  campaign: string | null;
  platform: string | null;
  /** The read campaign (AdCampaign.id) its first ad was — set only when that campaign is the same product's, so a
   *  campaign's sign-ups are the companies its product counts (each once). */
  campaignId: string | null;
  /** It claimed the Complimentary plan. */
  comp: boolean;
}

/** The fields placeOf needs (Prisma select for Organization). */
export const PLACE_SELECT = {
  id: true, utmSource: true, utmCampaign: true, landingIndustry: true,
  acquisition: { select: { productKey: true, source: true, platform: true, utmCampaign: true, campaignExternalId: true, correctedAt: true } },
} as const;

async function load() {
  const [products, accounts, campaigns, marks] = await Promise.all([
    db.adProduct.findMany({ where: { archivedAt: null }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
    db.adAccount.findMany({ orderBy: { createdAt: "asc" }, include: { products: { select: { productId: true, primary: true } } } }),
    db.adCampaign.findMany({ select: { id: true, externalId: true, name: true, status: true, effectiveStatus: true, productId: true, accountId: true } }),
    readCompRecords().catch(() => new Map() as Awaited<ReturnType<typeof readCompRecords>>),
  ]);
  const keyById = new Map(products.map((p) => [p.id, p.key]));
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const primaryKeyOfAccount = (accountId: string) => {
    const a = accountById.get(accountId);
    const p = a?.products.find((x) => x.primary) ?? a?.products[0];
    return p ? keyById.get(p.productId) ?? null : null;
  };
  // A campaign counts for its own product, else its account's primary one…
  const ownKey = new Map(campaigns.map((c) => [c.id, c.productId ? keyById.get(c.productId) ?? null : primaryKeyOfAccount(c.accountId)]));
  const giveaway = new Set(campaigns.filter((c) => isCompCampaignName(c.name)).map((c) => c.id));
  const compKeys = compProductKeys(campaigns.map((c) => ({ key: ownKey.get(c.id) ?? null, name: c.name })));
  const compHome = compHomeOf(products.map((p) => p.key), compKeys);
  // …and a giveaway campaign for the giveaway's product, whichever account runs it. With no giveaway product it is kept
  // apart (owner, 2026-11-19): its figures are its own row's, in no product's and no total.
  const campaignKey = new Map(campaigns.map((c) => [c.id, giveaway.has(c.id) && compHome ? compHome : ownKey.get(c.id) ?? null]));
  const apart = new Set(compHome ? [] : giveaway);
  const findCampaign = campaignFinder(campaigns);
  const keyOfRef = (ext: string | null | undefined, name: string | null | undefined): string | null => {
    const c = findCampaign(ext, name);
    return c ? campaignKey.get(c.id) ?? null : null;
  };
  const words = products.map((p) => ({ id: p.id, key: p.key, landingKeys: parseLandingKeys(p.landingKeys), archived: false }));

  const placeOf = (o: OrgForPlace): Place => {
    const a = o.acquisition;
    const comp = marks.has(o.id);
    let key: string | null;
    let source: PlaceSource;
    let campaign: string | null;
    let platform: string | null;
    let ref;
    if (a) {
      ref = findCampaign(a.campaignExternalId, a.utmCampaign);
      key = a.productKey ?? (!a.correctedAt && ref ? campaignKey.get(ref.id) ?? null : null);
      source = (["first-touch", "signup-tags", "unknown", "before-tracking"].includes(a.source) ? a.source : "unknown") as PlaceSource;
      campaign = a.utmCampaign; platform = a.platform;
    } else {
      // Made before the first ad was kept: the tags its sign-up kept (its last ad before signing up), named so.
      ref = findCampaign(null, o.utmCampaign);
      key = (ref ? campaignKey.get(ref.id) ?? null : null) ?? productForLandingKey(words, landingWordOf(o.landingIndustry))?.key ?? null;
      source = "before-tracking"; campaign = o.utmCampaign; platform = o.utmSource;
    }
    if (comp && compHome && !(a?.correctedAt) && !(key && compKeys.has(key))) key = compHome;
    const campaignId = ref && (campaignKey.get(ref.id) ?? null) === key ? ref.id : null;
    return { key, source, campaign, platform, campaignId, comp };
  };
  return { products, accounts, campaigns, campaignKey, findCampaign, keyOfRef, words, giveaway, apart, compKeys, compHome, marks, placeOf };
}

/** The products, their accounts and campaigns, and the rule — read once a request. */
export const readAttribution = cache(load);
export type Attribution = Awaited<ReturnType<typeof load>>;

export interface SpanSignup extends Place { id: string; at: Date }

/**
 * EVERY SIGN-UP OF A SPAN, as the traffic pages count them — each company once, with the product it counts for:
 * a company that claimed the Complimentary plan on the day it claimed it; any other company on the day it was made.
 * Hidden and deleted companies out; our own (isInternal) out when `skipInternal`. Newest first.
 */
export async function spanSignups(at: Attribution, from: Date, to: Date | null, hidden: readonly string[], opts: { skipInternal?: boolean } = {}): Promise<SpanSignup[]> {
  const skip = new Set(hidden);
  const inSpan = (t: number) => t >= from.getTime() && (!to || t < to.getTime());
  const claimed = [...at.marks].filter(([id, rec]) => !skip.has(id) && inSpan(Date.parse(rec.since))).map(([id]) => id);
  // A complimentary company that bought a plan since is no longer complimentary-only: kept out by id (few) here and
  // counted on the day it claimed, above.
  const paidLater = [...(await compCountedFrom()).keys()];
  const internal = opts.skipInternal ? { isInternal: false } : {};
  const [made, comp] = await Promise.all([
    db.organization.findMany({
      where: { deletedAt: null, ...internal, createdAt: { gte: from, ...(to ? { lt: to } : {}) }, NOT: COMP_ONLY_ORG, ...(skip.size || paidLater.length ? { id: { notIn: [...skip, ...paidLater] } } : {}) },
      select: { ...PLACE_SELECT, createdAt: true },
    }),
    claimed.length ? db.organization.findMany({ where: { id: { in: claimed }, deletedAt: null, ...internal }, select: { ...PLACE_SELECT, createdAt: true } }) : Promise.resolve([]),
  ]);
  const out: SpanSignup[] = [];
  for (const o of made) if (!at.marks.has(o.id)) out.push({ ...at.placeOf(o), id: o.id, at: o.createdAt });
  for (const o of comp) out.push({ ...at.placeOf(o), id: o.id, at: new Date(at.marks.get(o.id)?.since ?? o.createdAt) });
  return out.sort((x, y) => y.at.getTime() - x.at.getTime());
}
