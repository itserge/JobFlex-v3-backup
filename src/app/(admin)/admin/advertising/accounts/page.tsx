// Admin · Advertising · Meta accounts (2026-11-16, multi-account plan part 1 — owner's brief: "independent Meta
// advertising accounts for different JobFlex products"). Each connected ad account, the product it advertises
// (Traffic 1 Deck Studio, 2 HVAC, 3 Fence Studio, 4 Roofing, 5 Landscaping, and any added later), its Pixel, whether
// Meta answers, its last read, its campaigns and errors. Connecting one is setup only — no code, no new landing page:
// a product's landing words (`?tool=` / `?industry=`) tie it to the landing it already has. lib/ads.

import type { Metadata } from "next";
import { after } from "next/server";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { adAccountsPage } from "@/lib/ads/accounts";
import { syncAllAdAccounts } from "@/lib/ads/sync";
import { AdminAdAccountsContent } from "@/components/v3/admin-advertising/ad-accounts";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "JobFlex Admin · Meta accounts",
  description: "Every connected Meta ad account, the JobFlex product it advertises, its Pixel and its campaigns.",
};

export default async function AdminAdAccountsPage() {
  await requirePlatformAdmin();
  const data = await adAccountsPage();
  // Accounts not read in the last hour are read after the page is sent (the hourly job may not have run yet).
  if (data.ready && data.accounts.some((a) => a.syncEnabled)) after(() => syncAllAdAccounts("page", 60).then(() => undefined).catch(() => undefined));
  return <AdminAdAccountsContent data={data} />;
}
