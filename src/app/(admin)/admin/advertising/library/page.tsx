// Admin · Advertising · Ad library (2026-11-17). The owner: "bring all my ads that I have created and put it somewhere
// right there, and that way we would select which one to run. And we can upload it from there. Make it smart."
// Every ad film, where each runs on Meta and what it brought, "Run this ad" into an existing ad set, new films
// uploaded. lib/adLibrary.

import type { Metadata } from "next";
import { after } from "next/server";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { adLibraryPage, refreshStaleMeta } from "@/lib/adLibrary/server";
import { AdLibraryContent } from "@/components/v3/admin-advertising/ad-library";

export const dynamic = "force-dynamic";
// A launch's steps run as this page's server actions: sending a film to Meta can take a while.
export const maxDuration = 60;

export const metadata: Metadata = {
  title: "JobFlex Admin · Ad library",
  description: "Every JobFlex ad film, where it runs on Meta and what it brought in — run any of them in an ad set, or add a new one.",
};

export default async function AdminAdLibraryPage() {
  await requirePlatformAdmin();
  const data = await adLibraryPage();
  // Meta's view of the accounts, read again after the page is sent when it is older than half an hour.
  if (data.ready && data.staleMeta) after(() => refreshStaleMeta().then(() => undefined).catch(() => undefined));
  return <AdLibraryContent data={data} />;
}
