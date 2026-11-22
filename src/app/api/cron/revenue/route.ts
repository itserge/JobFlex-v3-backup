import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cronAuth";
import { isStripeEnabled } from "@/lib/sdk/stripe";
import { readRevenueOnTimer } from "@/lib/revenueSaved";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// The whole Stripe read (lib/revenue-server) — every subscription, bill, payment, charge, refund and dispute, then a
// preview of each upcoming bill. Five minutes was not enough after Nov 16, 2026; this is the longest a function runs.
export const maxDuration = 800;

// Every hour (vercel.json): Admin → Revenue's saved copy read again (lib/revenueSaved, 2026-11-22 — owner: "we're
// getting paid and it's not adding up"; the page had shown the Nov 16 read for five days because each read started
// from the page was cut off at its time limit). Skipped while the copy is under 45 minutes old or a read runs.
export async function GET(req: Request) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isStripeEnabled()) return NextResponse.json({ ok: true, revenue: "no stripe" });
  const started = Date.now();
  const revenue = await readRevenueOnTimer();
  return NextResponse.json({ ok: true, revenue, ms: Date.now() - started });
}
