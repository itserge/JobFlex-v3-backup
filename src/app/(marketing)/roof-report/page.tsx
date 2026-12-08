// /roof-report — THE ROOF REPORT, SOLD ON ITS OWN (owner, 2026-11-19: "for people who need just a report without
// proposal … where the people going to order the report or buy it. We should show them a sample how they will see the
// report … With tariffs per bundle"). Public, in the sitemap. The body is components/v3/roof-report-shop; the tariff,
// the sample and the rules of a buyer's balance are lib/roofReportShop/shared.
//
// Dynamic: it reads the prices in force (Admin → Instant roof reports, lib/roofReportShop/prices), whether card
// payments are on (Admin → Integrations) and a return from Stripe without paying.
import type { Metadata } from "next";
import { RoofReportPage } from "@/components/v3/roof-report-shop/roof-report-page";
import { reportShopOpen } from "@/lib/roofReportShop/checkout";
import { readReportPacks } from "@/lib/roofReportShop/prices";
import { REPORT_SAMPLE, REPORT_SHOP_PATH, fromPrice } from "@/lib/roofReportShop/shared";
import { SITE_URL } from "@/lib/siteUrl";

export const dynamic = "force-dynamic";

const description = "Type an address and in about a minute get the roof's area, squares and pitch, its lines, aerial photos and a material list with its cost in your state. Pay per report. No subscription, no sign-up.";

/** The title carries the price in force (Admin → Instant roof reports), so a search result never shows an old one. */
export async function generateMetadata(): Promise<Metadata> {
  const title = `Instant roof report for any US address, from ${fromPrice(await readReportPacks())} — JobFlex`;
  return {
    title,
    description,
    alternates: { canonical: `${SITE_URL}${REPORT_SHOP_PATH}` },
    openGraph: { type: "website", url: `${SITE_URL}${REPORT_SHOP_PATH}`, siteName: "JobFlex", title, description, images: [{ url: `${SITE_URL}${REPORT_SAMPLE.page(1)}`, width: REPORT_SAMPLE.width, height: REPORT_SAMPLE.height, alt: "The cover of a JobFlex instant roof report" }] },
  };
}

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  return <RoofReportPage packs={await readReportPacks()} open={reportShopOpen()} cancelled={sp.checkout === "cancelled"} />;
}
