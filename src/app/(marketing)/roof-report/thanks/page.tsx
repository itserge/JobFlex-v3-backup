// /roof-report/thanks — A PAID ROOF REPORT PACK, FOR META (2026-12-10). The buyer's own page (/roof-report/my/<token>)
// is a key page with no Pixel (lib/keyPages), so the browser's Purchase is sent here, on the way to it: the amount and
// the event id (a hash of the Checkout Session, the same as the server's — lib/ads/capi) come from the short cookie
// /roof-report/paid set; this page's address carries nothing. Then back to /roof-report/paid, which opens the buyer's page.
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ReportThanks } from "@/components/v3/roof-report-shop/report-wallet";
import { REPORT_PAID_COOKIE, REPORT_SHOP_PATH } from "@/lib/roofReportShop/shared";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Payment received — JobFlex", robots: { index: false, follow: false } };

export default async function Page() {
  type Kept = { e?: unknown; v?: unknown; c?: unknown; n?: unknown };
  let p: Kept | null = null;
  try {
    p = (JSON.parse((await cookies()).get(REPORT_PAID_COOKIE)?.value ?? "null") as { purchase?: Kept | null } | null)?.purchase ?? null;
  } catch {
    /* unreadable: back to the shop */
  }
  if (!p || typeof p.e !== "string" || !/^rr-[0-9a-f]{32}$/.test(p.e) || typeof p.v !== "number" || typeof p.c !== "string" || typeof p.n !== "number") redirect(REPORT_SHOP_PATH);
  return <ReportThanks purchase={{ eventId: p.e, value: p.v, currency: p.c, reports: p.n }} />;
}
