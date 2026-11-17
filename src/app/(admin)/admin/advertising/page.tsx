// Admin · Advertising · Overview (2026-11-17, multi-account plan part 6 — owner's brief §8 "Unified company-wide
// statistics"): the company's MRR and paying customers (the saved Revenue read), every ad account and product together
// for a date range — each company once, under its first ad — by product, and the tracking checks' headline.

import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { productTraffic } from "@/lib/ads/productTraffic";
import { diagnostics } from "@/lib/ads/diagnostics";
import { AdsOverview } from "@/components/v3/admin-advertising/ads-overview";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "JobFlex Admin · Advertising", description: "Every Meta account and product together: spend, sign-ups, paying, MRR." };

export default async function AdminAdvertisingPage({ searchParams }: { searchParams: Promise<{ range?: string | string[] }> }) {
  await requirePlatformAdmin();
  const sp = await searchParams;
  const [data, health] = await Promise.all([productTraffic(typeof sp.range === "string" ? sp.range : null), diagnostics()]);
  if (!data.ready) return <div className="jf-ads"><p className="ads-error">The advertising tables aren&apos;t in this database yet.</p></div>;
  return <AdsOverview data={data} health={health} />;
}
