// Admin · Advertising · The ads map (2026-11-17, multi-account plan part 5 — owner's brief §7 "ALL TRAFFIC — UNIFIED
// ADVERTISING MAP"): every connected Meta account's campaigns on one US map — Meta's delivery, JobFlex's visitors or
// the customers — filtered by accounts, products, campaigns and dates (lib/ads/adsMap). ?range=7|30|90|all.

import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { adsMapData } from "@/lib/ads/adsMap";
import { AdsMap } from "@/components/v3/admin-advertising/ads-map";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "JobFlex Admin · Ads map",
  description: "Every Meta account's campaigns on one map: ad delivery, website visitors and customers by state.",
};

export default async function AdminAdsMapPage({ searchParams }: { searchParams: Promise<{ range?: string | string[] }> }) {
  await requirePlatformAdmin();
  const sp = await searchParams;
  const data = await adsMapData(typeof sp.range === "string" ? sp.range : null);
  if (!data.ready) return <div className="jf-ads"><p className="ads-error">The advertising tables aren&apos;t in this database yet.</p></div>;
  return <AdsMap data={data} />;
}
