// /roof-report/my/<token> — A BUYER'S OWN PAGE (2026-11-19; lib/roofReportShop). Opened by its link alone: the token
// is the key, there is no account behind it. Never indexed, and the browser sends no referrer from it — the link must
// not travel to another site in a Referer header.
//
// Back from Stripe (`?paid=1&session_id=…`) the pack is landed here (lib/roofReportShop/checkout finishReportCheckout;
// Stripe's webhook lands it too, whichever is first — once). "Make the report" measures a roof inside this page's
// server action, which can take a minute or more: hence maxDuration.
import type { Metadata } from "next";
import { ReportWalletPage, WalletLost, type WalletNotice } from "@/components/v3/roof-report-shop/report-wallet";
import { appBaseUrl } from "@/lib/appUrl";
import { finishReportCheckout, reportShopOpen } from "@/lib/roofReportShop/checkout";
import { readReportPacks } from "@/lib/roofReportShop/prices";
import { isWalletToken, walletPath, walletView } from "@/lib/roofReportShop/shared";
import { readWallet } from "@/lib/roofReportShop/store";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export const metadata: Metadata = {
  title: "Your instant roof reports — JobFlex",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const one = (v: string | string[] | undefined): string | null => (typeof v === "string" ? v : null);

export default async function Page({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { token } = await params;
  if (!isWalletToken(token)) return <WalletLost />;
  const sp = await searchParams;

  let notice: WalletNotice = sp.checkout === "cancelled" ? { kind: "cancelled" } : null;
  const sessionId = one(sp.session_id);
  if (sp.paid === "1" && sessionId) {
    const done = await finishReportCheckout(token, sessionId, await appBaseUrl()).catch((err) => {
      console.error("[roof-report-shop] the pack was not landed on return:", err instanceof Error ? err.message : err);
      return { status: "pending" as const };
    });
    if (done.status === "pending") notice = { kind: "pending" };
    else if (done.status === "invalid") notice = { kind: "unmatched" };
    // A refresh of the return address lands nothing twice, and says nothing twice.
    else if (!("already" in done && done.already)) notice = { kind: "paid", reports: ("reports" in done ? done.reports : 0) ?? 0 };
  }

  const wallet = await readWallet(token);
  if (!wallet) return <WalletLost />;
  return <ReportWalletPage token={token} link={`${await appBaseUrl()}${walletPath(token)}`} initial={walletView(wallet)} notice={notice} open={reportShopOpen()} packs={await readReportPacks()} />;
}
