import "server-only";

// THE ROOF REPORT'S PRICES, SET IN ADMIN (owner, 2026-11-20: "where we can adjust the pricing at any time"). Admin →
// Instant roof reports has the three prices and whether each pack is on sale; SyncState `roofReportPrices` keeps them
// = { cents, off, by, at }. The prices as shipped are the code's (./shared REPORT_PACKS) until somebody saves.
//
// EVERY PAGE AND STRIPE READ THE SAME PLACE. A page is handed its packs by the server (readReportPacks) and Stripe is
// asked for the price read here at the moment of the click (./checkout) — never a number that came from the browser.
// A new price is seen within CACHE_MS on every server; a pack already paid lands as it was paid.
//
// Saving refuses a list that breaks its own page (./shared priceProblems): a report under cost, a pack that costs
// more a report than a single one. A stored row that breaks the rules (edited by hand) is not used: the shipped
// prices are.

import { db } from "@/lib/db";
import { DEFAULT_PRICE_SETTING, cleanPriceSetting, packsFor, priceProblems, type ReportPack, type ReportPriceSetting } from "./shared";

export const REPORT_PRICES_KEY = "roofReportPrices";
const CACHE_MS = 10_000;
let cache: { at: number; value: ReportPriceSetting } | null = null;

/** The prices in force. Never throws: a hiccup reads as the shipped prices, uncached. */
export async function readReportPriceSetting({ fresh = false }: { fresh?: boolean } = {}): Promise<ReportPriceSetting> {
  const now = Date.now();
  if (!fresh && cache && now - cache.at < CACHE_MS) return cache.value;
  let value: ReportPriceSetting = DEFAULT_PRICE_SETTING;
  try {
    const row = await db.syncState.findUnique({ where: { key: REPORT_PRICES_KEY }, select: { cursor: true } });
    if (row?.cursor) {
      const r = JSON.parse(row.cursor) as Record<string, unknown>;
      const clean = cleanPriceSetting(r);
      if (!priceProblems(clean).length) value = { ...clean, source: "admin", by: typeof r.by === "string" ? r.by : null, at: typeof r.at === "string" ? r.at : null };
    }
  } catch (err) {
    console.warn("[roof-report-prices] read failed, using the shipped prices:", err instanceof Error ? err.message : err);
    return value;
  }
  cache = { at: now, value };
  return value;
}

/** The packs on sale now, at the prices in force. */
export async function readReportPacks(opts: { fresh?: boolean } = {}): Promise<ReportPack[]> {
  return packsFor(await readReportPriceSetting(opts));
}

/** Admin → Instant roof reports "Save prices": the list as posted, checked, kept. */
export async function saveReportPriceSetting(input: unknown, by: string | null): Promise<{ ok: true; setting: ReportPriceSetting } | { ok: false; problems: string[] }> {
  const clean = cleanPriceSetting(input);
  const problems = priceProblems(clean);
  if (problems.length) return { ok: false, problems };
  const at = new Date().toISOString();
  const cursor = JSON.stringify({ ...clean, by, at });
  await db.syncState.upsert({ where: { key: REPORT_PRICES_KEY }, create: { key: REPORT_PRICES_KEY, cursor }, update: { cursor } });
  cache = null;
  return { ok: true, setting: await readReportPriceSetting({ fresh: true }) };
}
