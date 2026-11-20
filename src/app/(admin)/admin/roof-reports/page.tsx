// ADMIN → INSTANT ROOF REPORTS (owner, 2026-11-19: "add to admin statistics as well. How many was bought?"; 2026-11-20:
// "where we can adjust the pricing at any time"). Platform admin only. The prices of the three packs, set here
// (lib/roofReportShop/prices), then the packs paid on /roof-report and the reports made from them
// (lib/roofReportShop/store) — those are read-only.
import type { Metadata } from "next";
import { AdminRoofReportsContent } from "@/components/v3/admin-roof-reports/admin-roof-reports-content";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { readReportPriceSetting } from "@/lib/roofReportShop/prices";
import { listShopRows } from "@/lib/roofReportShop/store";
import { getStripeMode } from "@/lib/stripeMode";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "JobFlex Admin · Instant roof reports", description: "The instant roof report's prices, how many packs were bought, and the reports made from them." };

export default async function AdminRoofReportsPage() {
  await requirePlatformAdmin();
  const rows = await listShopRows().catch((err) => {
    console.error("[admin/roof-reports]", err instanceof Error ? err.message : err);
    return null;
  });
  const mode = await getStripeMode().catch(() => "live" as const);
  // The form opens on what is stored now, not on a cached copy a moment old.
  const prices = await readReportPriceSetting({ fresh: true });
  return <AdminRoofReportsContent purchases={rows?.purchases ?? null} orders={rows?.orders ?? null} stripeMode={mode} prices={prices} />;
}
