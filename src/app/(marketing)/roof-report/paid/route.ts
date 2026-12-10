// GET /roof-report/paid — THE WAY BACK FROM STRIPE for a roof report pack (2026-12-10). No page, no Pixel: two hops.
//   ?w=<token>&session_id=cs_…  paid → kept in a short httpOnly cookie (the buyer's page and the Purchase), on to
//                     /roof-report/thanks, which sends Meta's Purchase (the buyer's own page is a key page with no
//                     Pixel, lib/keyPages) and comes back here; not paid yet → straight to the buyer's page, which says so.
//   (no query)        the cookie → the buyer's page (`?paid=1&session_id=…`, which lands the pack and says so).
// The buyer's link and the session never reach /thanks's address, so Meta is never told either.
import { NextResponse } from "next/server";
import { appBaseUrl } from "@/lib/appUrl";
import { paidReturn } from "@/lib/roofReportShop/checkout";
import { REPORT_PAID_COOKIE, REPORT_SHOP_PATH, REPORT_THANKS_PATH, isWalletToken, walletPath } from "@/lib/roofReportShop/shared";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const go = async (path: string) => NextResponse.redirect(`${await appBaseUrl()}${path}`, 303);
const COOKIE = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: REPORT_SHOP_PATH };

export async function GET(req: Request) {
  const url = new URL(req.url);
  const sessionId = url.searchParams.get("session_id");
  const token = url.searchParams.get("w") ?? "";
  if (sessionId && isWalletToken(token)) {
    const r = await paidReturn(token, sessionId).catch((err) => {
      console.error("[roof-report-shop] return from Stripe not read:", err instanceof Error ? err.message : err);
      return null;
    });
    // Not read (or not this page's): the buyer's page as before — it asks Stripe itself and says what it found.
    if (!r) return go(`${walletPath(token)}?paid=1&session_id=${encodeURIComponent(sessionId)}`);
    if (!r.purchase) return go(r.back);
    const res = await go(REPORT_THANKS_PATH);
    res.cookies.set(REPORT_PAID_COOKIE, JSON.stringify(r), { ...COOKIE, maxAge: 900 });
    return res;
  }
  const kept = (() => {
    try {
      const raw = req.headers.get("cookie")?.split(/;\s*/).find((c) => c.startsWith(`${REPORT_PAID_COOKIE}=`))?.slice(REPORT_PAID_COOKIE.length + 1);
      const v = raw ? (JSON.parse(decodeURIComponent(raw)) as { back?: unknown }) : null;
      return typeof v?.back === "string" && v.back.startsWith(`${REPORT_SHOP_PATH}/my/`) ? v.back : null;
    } catch {
      return null;
    }
  })();
  const res = await go(kept ?? REPORT_SHOP_PATH);
  res.cookies.set(REPORT_PAID_COOKIE, "", { ...COOKIE, maxAge: 0 });
  return res;
}
