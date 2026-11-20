// ADMIN → ROOF REPORTS (owner, 2026-11-19: "add to admin statistics as well. How many was bought?"). Platform admin
// only; read-only. The packs paid on /roof-report and the reports made from them (lib/roofReportShop/store).
import type { Metadata } from "next";
import { AdminRoofReportsContent } from "@/components/v3/admin-roof-reports/admin-roof-reports-content";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { listShopRows } from "@/lib/roofReportShop/store";
import { getStripeMode } from "@/lib/stripeMode";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "JobFlex Admin · Roof reports", description: "How many roof report packs were bought, and the reports made from them." };

export default async function AdminRoofReportsPage() {
  await requirePlatformAdmin();
  const rows = await listShopRows().catch((err) => {
    console.error("[admin/roof-reports]", err instanceof Error ? err.message : err);
    return null;
  });
  const mode = await getStripeMode().catch(() => "live" as const);
  return <AdminRoofReportsContent purchases={rows?.purchases ?? null} orders={rows?.orders ?? null} stripeMode={mode} />;
}
