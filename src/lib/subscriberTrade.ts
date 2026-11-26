import "server-only";
// A COMPANY'S TRADE FOR ADMIN → SUBSCRIBERS → BY TRADE (2026-11-25): the reads. The rules themselves are plain
// functions (./subscriberTradeRules) — set by admin (SyncState orgTrade:<org>) → the new plans' main tool (SyncState
// orgTools:<org>) → the sign-up landing (Organization.landingIndustry) → the profile's trades (tradeTypesJson, then
// Specialty names) → the most-used estimator (Proposal.trade, RoofMeasurement, HvacEstimate: three grouped reads for
// the whole page, never one per company, and only for companies the rules before it left open) → Unknown.
// Nothing new is stored. Left out like every other statistic: deleted companies, the ones hidden from statistics and
// the QA Lab's own (lib/statsHidden), and our own (isInternal).
import { db } from "@/lib/db";
import { statsHiddenIds } from "@/lib/statsHidden";
import { signupSource } from "@/lib/traffic-live";
import { TOOLS_RECORD_PREFIX } from "@/lib/toolPlans/billing";
import { parseToolsRecord } from "@/lib/toolPlans/shared";
import type { TradeType } from "@/lib/tradeTypes";
import { ORG_TRADE_PREFIX, parseOrgTradeSet, type OrgTrade, type TradeRule } from "@/lib/subscriberTradeShared";
import { decideTrade, tradeBeforeUsage, usageFromCounts, type TradeFacts } from "@/lib/subscriberTradeRules";

/** What each company makes most, by trade — three grouped reads over all the ids at once. */
export async function usageTrades(ids: readonly string[]): Promise<Map<string, TradeType>> {
  if (!ids.length) return new Map();
  const where = { organizationId: { in: [...ids] } };
  const [proposals, roofs, hvacs] = await Promise.all([
    db.proposal.groupBy({ by: ["organizationId", "trade"], where: { ...where, trade: { not: null } }, _count: { _all: true } }).catch(() => []),
    db.roofMeasurement.groupBy({ by: ["organizationId"], where, _count: { _all: true } }).catch(() => []),
    db.hvacEstimate.groupBy({ by: ["organizationId"], where, _count: { _all: true } }).catch(() => []),
  ]);
  return usageFromCounts({
    proposals: proposals.map((p) => ({ organizationId: p.organizationId, trade: p.trade, n: p._count._all })),
    roofReports: roofs.map((r) => ({ organizationId: r.organizationId, n: r._count._all })),
    hvacEstimates: hvacs.map((h) => ({ organizationId: h.organizationId, n: h._count._all })),
  });
}

export type OrgTradeFacts = OrgTrade & {
  /** What the rules alone give (shown beside a hand-set trade). */
  auto: TradeType | "Unknown";
  autoRule: Exclude<TradeRule, "manual">;
  /** The sign-up carried an ad's tags (lib/traffic-live signupSource, the same rule as Traffic). */
  fromAd: boolean;
};

export async function readOrgTrades(orgIds: readonly string[]): Promise<{ trades: Map<string, OrgTradeFacts>; excluded: Set<string> }> {
  const ids = [...new Set(orgIds)];
  const [hidden, orgs, records, manual] = await Promise.all([
    statsHiddenIds().catch(() => [] as string[]),
    db.organization.findMany({
      where: { id: { in: ids } },
      select: {
        id: true, deletedAt: true, isInternal: true, landingIndustry: true, tradeTypesJson: true, utmSource: true, utmMedium: true,
        specialties: { select: { name: true } },
      },
    }),
    db.syncState.findMany({ where: { key: { in: ids.map((id) => `${TOOLS_RECORD_PREFIX}${id}`) } }, select: { key: true, cursor: true } }),
    db.syncState.findMany({ where: { key: { in: ids.map((id) => `${ORG_TRADE_PREFIX}${id}`) } }, select: { key: true, cursor: true } }),
  ]);
  const hiddenSet = new Set(hidden);
  const mainOf = new Map(records.map((r) => [r.key.slice(TOOLS_RECORD_PREFIX.length), parseToolsRecord(r.cursor)?.main ?? null]));
  const setOf = new Map(manual.map((r) => [r.key.slice(ORG_TRADE_PREFIX.length), parseOrgTradeSet(r.cursor)]));

  const excluded = new Set<string>();
  const counted: Array<{ id: string; facts: TradeFacts; fromAd: boolean }> = [];
  for (const o of orgs) {
    if (o.deletedAt || o.isInternal || hiddenSet.has(o.id)) {
      excluded.add(o.id);
      continue;
    }
    counted.push({
      id: o.id,
      facts: { mainTool: mainOf.get(o.id) ?? null, landingIndustry: o.landingIndustry, tradeTypesJson: o.tradeTypesJson, specialties: o.specialties.map((s) => s.name) },
      fromAd: signupSource({ utmSource: o.utmSource ?? "", utmMedium: o.utmMedium ?? "" }).fromAd,
    });
  }
  const used = await usageTrades(counted.filter((c) => !tradeBeforeUsage(c.facts)).map((c) => c.id));
  const trades = new Map<string, OrgTradeFacts>();
  for (const c of counted) {
    const set = setOf.get(c.id) ?? null;
    const d = decideTrade(c.facts, used.get(c.id), set);
    trades.set(c.id, { ...d, fromAd: c.fromAd, setBy: set?.by ?? null });
  }
  return { trades, excluded };
}
