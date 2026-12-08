// GET /api/roof-report/bought?t=<token>&o=<orderId>&copy=contractor|homeowner
//
// A BOUGHT ROOF REPORT'S PDF (2026-11-19; lib/roofReportShop). Nobody is signed in: the buyer's link is the key, so
// the route asks for the page's token AND the report's id, and serves only a report that page made. The PDF is made
// the first time it is asked for, in the buyer's company name, and kept (lib/roofReportShop/files orderPdf); every
// later download is that file. Counted per connection, since anyone on the internet can call it.

import { HOUR, clientIp, rateLimitShared } from "@/lib/rateLimit";
import { orderPdf } from "@/lib/roofReportShop/files";
import { isWalletToken } from "@/lib/roofReportShop/shared";
import { isOrderId, readOrder, readWallet } from "@/lib/roofReportShop/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

const NO_STORE = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" };
const say = (error: string, status: number) => Response.json({ error }, { status, headers: NO_STORE });

export async function GET(req: Request) {
  const url = new URL(req.url);
  const token = url.searchParams.get("t") ?? "";
  const orderId = url.searchParams.get("o") ?? "";
  const copy = url.searchParams.get("copy") === "homeowner" ? "homeowner" : "contractor";
  if (!isWalletToken(token) || !isOrderId(orderId)) return say("This report's link is not complete. Open it from your reports page.", 400);
  if (!(await rateLimitShared(`roof-report-pdf:${await clientIp()}`, 90, HOUR)).ok) return say("Too many downloads from this connection. Please wait a few minutes.", 429);
  const wallet = await readWallet(token);
  const order = wallet ? await readOrder(orderId) : null;
  // One answer for a wrong link and for another page's report: nothing is said about what exists.
  if (!wallet || !order || order.wallet !== wallet.ref) return say("This report is not on file for this page.", 404);
  try {
    const made = await orderPdf(order, copy, wallet.company);
    if (!made.ok) return say(made.reason, 404);
    return new Response(new Uint8Array(made.pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${made.name}"`, "Content-Length": String(made.pdf.length), ...NO_STORE } });
  } catch (err) {
    console.error("[roof-report-shop] pdf failed:", err);
    return say("The report could not be made just now. Please try again in a minute.", 500);
  }
}
