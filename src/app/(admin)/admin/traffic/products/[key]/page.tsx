// Admin · Traffic N — one product (2026-11-17, multi-account plan part 4; owner's brief §6: "Traffic 1 — Deck Studio,
// Traffic 2 — HVAC …"): its Meta accounts, Meta's figures, JobFlex's visitors, sign-ups, trials, paying and new MRR,
// every campaign whatever its state, the states, and the companies it first brought — each for good, whatever it uses
// later. One page for every product, read from the database (lib/ads/productTraffic): a product added in Meta accounts
// has its page with no code. ?range=7|30|90|all.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { liveScopeFor, productTraffic } from "@/lib/ads/productTraffic";
import { getLiveTraffic } from "@/actions/trafficDashboard";
import { ProductDashboard } from "@/components/v3/admin-advertising/product-traffic";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "JobFlex Admin · Product traffic",
  description: "One JobFlex product's ads, visitors and the customers they first brought.",
};

export default async function AdminProductTrafficPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{ range?: string | string[] }> }) {
  await requirePlatformAdmin();
  const { key } = await params;
  if (!/^[a-z0-9][a-z0-9-]{1,29}$/.test(key)) notFound();
  const sp = await searchParams;
  const [data, live, scope] = await Promise.all([
    productTraffic(typeof sp.range === "string" ? sp.range : null),
    // The Traffic page's live read (cached a minute, lib/posthog-cache) — not a new PostHog question. The product's
    // page shows the same live panel and map, narrowed to its visitors (owner, 2026-11-17: "a map like in the picture").
    // Read FOR the product (2026-11-23): its own sign-ups and its own spend today; the visitors are narrowed on the page.
    getLiveTraffic({ product: key }).catch(() => null),
    liveScopeFor(key),
  ]);
  if (data.ready && !data.products.some((p) => p.key === key)) notFound();
  return <ProductDashboard data={data} productKey={key} live={live} scope={scope} />;
}
