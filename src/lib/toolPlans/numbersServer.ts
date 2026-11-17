import "server-only";
// THE NEW PLANS' NUMBERS, READ (Base + Tools, part 5). The pure figures (lib/toolPlans/numbers) over the subscriber
// rows a caller already has — Admin → Revenue's own read (lib/revenue-server), so no second Stripe read — and every
// shop's record (SyncState `orgTools:<orgId>`, one query). Callers check the platform admin first: nothing here does.

import { db } from "@/lib/db";
import { readPricingModel } from "./server";
import { TOOLS_RECORD_PREFIX } from "./billing";
import { isToolsSlug, parseToolsRecord, type ToolsRecord } from "./shared";
import { catalogToolsLines, lineMonthlyCents, toolPlansNumbers, type NumbersRow, type ToolPlansReport } from "./numbers";
import { readToolCatalog } from "./prices";

export async function readToolPlansNumbers(rows: readonly NumbersRow[], source: "stripe" | "record"): Promise<ToolPlansReport> {
  const [recordRows, model] = await Promise.all([
    db.syncState.findMany({ where: { key: { startsWith: TOOLS_RECORD_PREFIX } }, select: { key: true, cursor: true } }),
    readPricingModel(),
  ]);
  const records = recordRows
    .map((row) => ({ organizationId: row.key.slice(TOOLS_RECORD_PREFIX.length), record: parseToolsRecord(row.cursor) }))
    .filter((r): r is { organizationId: string; record: ToolsRecord } => !!r.record);
  return { ...toolPlansNumbers({ rows, records }), switchOn: model.mode === "tools", source };
}

/**
 * WHAT A NEW-PLANS SHOP IS BILLED A MONTH (2026-11-17 — owner: "they sign up for Basic and add the tools … make sure
 * it recalculates all the statistics, especially the investors link"). For every company on a new plan ("tools-…"):
 * its plan, its main tool, every tool on its bill and its extra people, at the prices in force
 * (lib/toolPlans/numbers catalogToolsLines over its `orgTools:<org>` record — the same lines Admin → Subscribers
 * prices a new-plans row by). Monthly list prices, so a yearly shop reads at its monthly rate. Companies on another
 * plan are not in the map. Never throws: an unreadable catalog or record leaves the company out (the caller's own
 * rule then prices it, as before).
 */
export async function toolsMonthlyCentsByOrg(subs: ReadonlyArray<{ organizationId: string; plan: string }>): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const tools = subs.filter((s) => isToolsSlug(s.plan));
  if (!tools.length) return out;
  try {
    const [catalog, records] = await Promise.all([
      readToolCatalog(),
      db.syncState.findMany({ where: { key: { in: tools.map((s) => `${TOOLS_RECORD_PREFIX}${s.organizationId}`) } }, select: { key: true, cursor: true } }),
    ]);
    const byOrg = new Map(records.map((r) => [r.key.slice(TOOLS_RECORD_PREFIX.length), parseToolsRecord(r.cursor)]));
    for (const s of tools) {
      const lines = catalogToolsLines(byOrg.get(s.organizationId) ?? null, s.plan, catalog);
      if (lines.length) out.set(s.organizationId, lines.reduce((n, l) => n + lineMonthlyCents(l), 0));
    }
  } catch (err) {
    console.warn("[toolPlans] monthly bills not read:", err instanceof Error ? err.message.slice(0, 160) : err);
  }
  return out;
}
