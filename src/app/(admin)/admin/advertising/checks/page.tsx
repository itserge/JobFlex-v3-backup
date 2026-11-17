// Admin · Advertising · Tracking checks (2026-11-17, multi-account plan part 6 — owner's brief §15 "Tracking
// Diagnostics"): what needs a look, each account's reads / Pixel / server events / geography, how recent sign-ups'
// first ads are known, and the server events sent (lib/ads/diagnostics).

import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { diagnostics } from "@/lib/ads/diagnostics";
import { TrackingChecks } from "@/components/v3/admin-advertising/ads-overview";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "JobFlex Admin · Tracking checks", description: "Meta accounts, Pixels, server events and attribution — what needs a look." };

export default async function AdminTrackingChecksPage() {
  await requirePlatformAdmin();
  const d = await diagnostics();
  if (!d.ready) return <div className="jf-ads"><p className="ads-error">The advertising tables aren&apos;t in this database yet.</p></div>;
  return <TrackingChecks d={d} />;
}
