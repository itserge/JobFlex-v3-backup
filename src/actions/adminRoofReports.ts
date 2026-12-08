"use server";

// ADMIN → INSTANT ROOF REPORTS: THE PRICES (owner, 2026-11-20: "where we can adjust the pricing at any time").
// Platform admin only. The list is checked on the server by the same rules the form shows as it is typed
// (lib/roofReportShop/shared priceProblems): no report under cost, a pack always less a report than a single one.

import { requirePlatformAdmin } from "@/lib/orgContext";
import { saveReportPriceSetting } from "@/lib/roofReportShop/prices";
import type { ReportPriceSetting } from "@/lib/roofReportShop/shared";

export async function saveRoofReportPrices(input: unknown): Promise<{ ok: true; setting: ReportPriceSetting } | { ok: false; problems: string[] }> {
  const admin = await requirePlatformAdmin();
  try {
    return await saveReportPriceSetting(input, admin.name || admin.email || null);
  } catch (err) {
    console.error("[admin/roof-reports] prices not saved:", err instanceof Error ? err.message : err);
    return { ok: false, problems: ["The prices could not be saved. Try again."] };
  }
}
