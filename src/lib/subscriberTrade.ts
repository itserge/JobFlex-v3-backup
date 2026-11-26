import "server-only";
// A COMPANY'S TRADE FOR ADMIN → SUBSCRIBERS → BY TRADE (2026-11-25). One trade per company, worked out on the fly
// from what the record already holds — no table, no column:
//   (a) the new plans' main tool (SyncState orgTools:<org>, `main`) when it is a trade tool;
//   (b) else the landing the company signed up from (Organization.landingIndustry → VARIANT_TRADE);
//   (c) else the trades picked in its profile (tradeTypesJson, then its Specialty names that are trades);
//   (d) else "Unknown".
// The trades are the canonical list (lib/tradeTypes TRADE_TYPES), so a trade added there appears here by itself.
// Left out like every other statistic: deleted companies, the ones hidden from statistics and the QA Lab's own
// (lib/statsHidden), and our own (isInternal).
import { db } from "@/lib/db";
import { statsHiddenIds } from "@/lib/statsHidden";
import { TOOLS_RECORD_PREFIX } from "@/lib/toolPlans/billing";
import { parseToolsRecord, type ToolId } from "@/lib/toolPlans/shared";
import { isTradeType, parseTradeTypes, type TradeType } from "@/lib/tradeTypes";
import { VARIANT_TRADE, resolveLandingVariant } from "@/components/v3/landing-e/landing-variants";

export type TradeRule = "tool" | "landing" | "profile" | "unknown";
export type OrgTrade = { trade: TradeType | "Unknown"; rule: TradeRule };

/** A trade tool → its trade. Office tools (AI desk, texting, CRM, video, blueprint) name no trade. */
const TOOL_TRADE: Partial<Record<ToolId, TradeType>> = {
  roof: "Roofing",
  fence: "Fencing",
  hvac: "HVAC",
  deck: "Decking",
  lawn: "Landscaping",
  remodeler: "Kitchen & Bath",
  builder: "General Contractor",
};

export async function readOrgTrades(orgIds: readonly string[]): Promise<{ trades: Map<string, OrgTrade>; excluded: Set<string> }> {
  const ids = [...new Set(orgIds)];
  const [hidden, orgs, records] = await Promise.all([
    statsHiddenIds().catch(() => [] as string[]),
    db.organization.findMany({
      where: { id: { in: ids } },
      select: { id: true, deletedAt: true, isInternal: true, landingIndustry: true, tradeTypesJson: true, specialties: { select: { name: true } } },
    }),
    db.syncState.findMany({ where: { key: { in: ids.map((id) => `${TOOLS_RECORD_PREFIX}${id}`) } }, select: { key: true, cursor: true } }),
  ]);
  const hiddenSet = new Set(hidden);
  const mainOf = new Map(records.map((r) => [r.key.slice(TOOLS_RECORD_PREFIX.length), parseToolsRecord(r.cursor)?.main ?? null]));
  const trades = new Map<string, OrgTrade>();
  const excluded = new Set<string>();
  for (const o of orgs) {
    if (o.deletedAt || o.isInternal || hiddenSet.has(o.id)) {
      excluded.add(o.id);
      continue;
    }
    const main = mainOf.get(o.id);
    const fromTool = main ? TOOL_TRADE[main] : undefined;
    if (fromTool) { trades.set(o.id, { trade: fromTool, rule: "tool" }); continue; }
    const landing = resolveLandingVariant(o.landingIndustry);
    if (landing) { trades.set(o.id, { trade: VARIANT_TRADE[landing], rule: "landing" }); continue; }
    const picked = [...parseTradeTypes(o.tradeTypesJson), ...o.specialties.map((s) => s.name).filter(isTradeType)];
    const profile = picked.find((t) => t !== "Other") ?? picked[0];
    if (profile) { trades.set(o.id, { trade: profile, rule: "profile" }); continue; }
    trades.set(o.id, { trade: "Unknown", rule: "unknown" });
  }
  return { trades, excluded };
}
