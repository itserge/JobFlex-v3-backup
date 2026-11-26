// A COMPANY'S TRADE — the rules as plain functions over facts already read (no database here), so the page's read
// (lib/subscriberTrade) and a read-only run over production decide it the same way. The order:
//   set by admin → the new plans' main tool → the sign-up landing → the profile's trades → the most-used estimator → Unknown.
import type { ToolId } from "@/lib/toolPlans/shared";
import { isTradeType, parseTradeTypes, type TradeType } from "@/lib/tradeTypes";
import { VARIANT_TRADE, resolveLandingVariant } from "@/components/v3/landing-e/landing-variants";
import type { OrgTradeSet, TradeRule } from "@/lib/subscriberTradeShared";

/** A trade tool → its trade. Office tools (AI desk, texting, CRM, video, blueprint) name no trade. */
export const TOOL_TRADE: Partial<Record<ToolId, TradeType>> = {
  roof: "Roofing",
  fence: "Fencing",
  hvac: "HVAC",
  deck: "Decking",
  lawn: "Landscaping",
  remodeler: "Kitchen & Bath",
  builder: "General Contractor",
};

/** Proposal.trade (the estimator that made it) → a trade; else the landing words (`roofing`, `tile`…); a word neither
 *  knows ("general", "estimate", "smart") names no trade. */
const ESTIMATOR_TRADE: Record<string, TradeType> = {
  roof: "Roofing",
  fence: "Fencing",
  hvac: "HVAC",
  deck: "Decking",
  lawn: "Landscaping",
  kitchen: "Kitchen & Bath",
  cabinets: "Kitchen & Bath",
  remodel: "Kitchen & Bath",
  remodeler: "Kitchen & Bath",
  bath: "Kitchen & Bath",
  builder: "General Contractor",
};
export function estimatorTrade(word: string | null | undefined): TradeType | null {
  if (!word) return null;
  const w = word.trim().toLowerCase();
  if (ESTIMATOR_TRADE[w]) return ESTIMATOR_TRADE[w];
  const v = resolveLandingVariant(w);
  return v ? VARIANT_TRADE[v] : null;
}

/** The grouped counts of what companies made → each company's most-made trade. A tie goes to the name first in
 *  alphabetical order, so the answer never flips between loads. */
export function usageFromCounts(counts: {
  proposals: ReadonlyArray<{ organizationId: string; trade: string | null; n: number }>;
  roofReports: ReadonlyArray<{ organizationId: string; n: number }>;
  hvacEstimates: ReadonlyArray<{ organizationId: string; n: number }>;
}): Map<string, TradeType> {
  const tally = new Map<string, Map<TradeType, number>>();
  const add = (org: string, t: TradeType | null, n: number) => {
    if (!t || n <= 0) return;
    const m = tally.get(org) ?? new Map<TradeType, number>();
    m.set(t, (m.get(t) ?? 0) + n);
    tally.set(org, m);
  };
  for (const p of counts.proposals) add(p.organizationId, estimatorTrade(p.trade), p.n);
  for (const r of counts.roofReports) add(r.organizationId, "Roofing", r.n);
  for (const h of counts.hvacEstimates) add(h.organizationId, "HVAC", h.n);
  const out = new Map<string, TradeType>();
  for (const [org, m] of tally) {
    const best = [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    if (best) out.set(org, best[0]);
  }
  return out;
}

export type TradeFacts = {
  mainTool: ToolId | null;
  landingIndustry: string | null;
  tradeTypesJson: string | null;
  specialties: readonly string[];
};

/** The rules before usage: null = none of them names a trade (usage is asked next, for all such companies at once). */
export function tradeBeforeUsage(f: TradeFacts): { trade: TradeType; rule: "tool" | "landing" | "profile" } | null {
  const fromTool = f.mainTool ? TOOL_TRADE[f.mainTool] : undefined;
  if (fromTool) return { trade: fromTool, rule: "tool" };
  const landing = resolveLandingVariant(f.landingIndustry);
  if (landing) return { trade: VARIANT_TRADE[landing], rule: "landing" };
  const picked = [...parseTradeTypes(f.tradeTypesJson), ...f.specialties.filter(isTradeType)];
  const profile = picked.find((t) => t !== "Other") ?? picked[0];
  return profile ? { trade: profile, rule: "profile" } : null;
}

/** The whole decision for one company, once usage is known. */
export function decideTrade(
  f: TradeFacts,
  used: TradeType | null | undefined,
  set: OrgTradeSet | null,
): { trade: TradeType | "Unknown"; rule: TradeRule; auto: TradeType | "Unknown"; autoRule: Exclude<TradeRule, "manual"> } {
  const before = tradeBeforeUsage(f);
  const auto = before ? before.trade : (used ?? "Unknown");
  const autoRule = before ? before.rule : used ? "usage" : "unknown";
  return set ? { trade: set.trade, rule: "manual", auto, autoRule } : { trade: auto, rule: autoRule, auto, autoRule };
}
