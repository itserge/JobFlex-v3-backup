// Admin · Advertising · Compare campaigns (2026-11-17, multi-account plan part 6 — owner's brief §9): campaigns,
// accounts or products side by side for the same dates — Meta's spend / impressions / reach / clicks / CTR / CPC and
// JobFlex's sign-ups / trials / paying / cost per paying / new MRR (lib/ads/productTraffic).

import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { productTraffic } from "@/lib/ads/productTraffic";
import { CampaignCompare } from "@/components/v3/admin-advertising/ads-overview";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "JobFlex Admin · Compare campaigns", description: "Campaigns, accounts and products side by side." };

export default async function AdminCompareCampaignsPage({ searchParams }: { searchParams: Promise<{ range?: string | string[] }> }) {
  await requirePlatformAdmin();
  const sp = await searchParams;
  const data = await productTraffic(typeof sp.range === "string" ? sp.range : null);
  if (!data.ready) return <div className="jf-ads"><p className="ads-error">The advertising tables aren&apos;t in this database yet.</p></div>;
  return <CampaignCompare data={data} />;
}
