// Admin · Traffic by product (2026-11-17, multi-account plan part 4): every product side by side — Meta's spend and
// clicks, JobFlex's visitors, sign-ups, trials, paying and new MRR, each company once under its first ad
// (lib/ads/productTraffic). ?range=7|30|90|all.

import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { productTraffic } from "@/lib/ads/productTraffic";
import { ProductsOverview } from "@/components/v3/admin-advertising/product-traffic";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "JobFlex Admin · Traffic by product",
  description: "Each JobFlex product's ads and the customers they first brought, side by side.",
};

export default async function AdminProductsTrafficPage({ searchParams }: { searchParams: Promise<{ range?: string | string[] }> }) {
  await requirePlatformAdmin();
  const sp = await searchParams;
  const data = await productTraffic(typeof sp.range === "string" ? sp.range : null);
  return <ProductsOverview data={data} />;
}
