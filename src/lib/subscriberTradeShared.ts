// By trade (Admin → Subscribers) — the words and the hand-set record both sides read. No server code here.
import { TRADE_TYPES, isTradeType, type TradeType } from "@/lib/tradeTypes";

/** How a company's trade was decided (lib/subscriberTrade, in this order). */
export type TradeRule = "manual" | "tool" | "landing" | "profile" | "usage" | "unknown";
export type OrgTrade = { trade: TradeType | "Unknown"; rule: TradeRule; setBy: string | null };

export const TRADE_RULE_LABEL: Record<TradeRule, string> = {
  manual: "Set by admin",
  tool: "Plan's main tool",
  landing: "Sign-up landing",
  profile: "Profile trades",
  usage: "Most-used estimator",
  unknown: "Unknown",
};

/** A trade set by hand: SyncState `orgTrade:<orgId>` = { trade, by, at }. No row = the rules decide. */
export const ORG_TRADE_PREFIX = "orgTrade:";
export type OrgTradeSet = { trade: TradeType; by: string | null; at: string };

export function parseOrgTradeSet(raw: string | null | undefined): OrgTradeSet | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<OrgTradeSet>;
    return typeof v.trade === "string" && isTradeType(v.trade) ? { trade: v.trade, by: typeof v.by === "string" ? v.by : null, at: String(v.at ?? "") } : null;
  } catch {
    return null;
  }
}

export const TRADE_NAMES: readonly string[] = [...TRADE_TYPES, "Unknown"];
