import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cronAuth";
import { syncAllAdAccounts } from "@/lib/ads/sync";

export const runtime = "nodejs";
export const maxDuration = 300;

// Every hour: each connected ad account's campaigns and daily figures (lib/ads/sync — multi-account plan part 1,
// 2026-11-16), one account after another; one failing never stops the rest. Accounts read in the last 45 minutes
// ("Read now" on the admin page) are skipped. Separate from api/cron/meta-ad-spend (the investors' figures).
export async function GET(req: Request) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const results = await syncAllAdAccounts("cron", 45);
  return NextResponse.json({ accounts: results.length, ok: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).map((r) => ({ id: r.accountId, status: r.status })) });
}
