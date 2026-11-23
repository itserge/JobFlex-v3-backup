import "server-only";
// SPENT ON ADS TODAY, FROM EVERY CONNECTED AD ACCOUNT (2026-11-23 — owner: "All traffic … the total spend … per
// traffic like Deck Studio, HVAC, Promotions … the exact budget spent"). The traffic page's tile used to read the one
// account the investors' figures come from (META_AD_ACCOUNT_ID); the products run seven. This sums each account's own
// day from the per-account reads (lib/ads/sync, AdDailyStat) — all of them on All traffic, the product's campaigns on
// its page (lib/ads/attribution: a giveaway campaign is the giveaway product's) — the rule is lib/adSpendTodayShared
// spendFromAccounts.
//
// FRESH ENOUGH TO WATCH: the hourly job reads every account; while a traffic page is open, an account last read more
// than 15 minutes ago is read again after the response (never while the page waits), one run at a time per server.
import { db } from "@/lib/db";
import { afterResponse } from "@/lib/server-events";
import { readAdSpend } from "@/lib/investors";
import { syncAllAdAccounts } from "@/lib/ads/sync";
import { readAttribution } from "@/lib/ads/attribution";
import { TRAFFIC_TZ } from "@/lib/traffic-visitor";
import { spendFromAccounts, type AccountToday, type AdSpendToday } from "@/lib/adSpendTodayShared";

const STALE_MINUTES = 15;
const RETRY_MS = 5 * 60_000;
let reading: Promise<unknown> | null = null;
let triedAt = 0;

function dayIn(tz: string | null | undefined, at: Date): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz || "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  } catch {
    return at.toISOString().slice(0, 10);
  }
}

function keepFresh(): void {
  if (reading || Date.now() - triedAt < RETRY_MS) return;
  triedAt = Date.now();
  afterResponse(async () => {
    if (reading) return;
    reading = syncAllAdAccounts("page", STALE_MINUTES).finally(() => { reading = null; });
    await reading;
  });
}

/**
 * Today's spend for one product (`productKey`), or across every account (null). Null when no ad account is connected
 * (the caller keeps the old reading then). Never throws.
 */
export async function accountsSpendToday(productKey: string | null, now: Date = new Date()): Promise<AdSpendToday | null> {
  try {
    const at = await readAttribution();
    const live = at.accounts.filter((a) => a.syncEnabled);
    if (!live.length) return productKey ? { cents: null, source: "none", asOf: null, error: null } : null;
    keepFresh();
    const mine = productKey ? at.campaigns.filter((c) => at.campaignKey.get(c.id) === productKey) : null;
    const accountIds = new Set(mine ? mine.map((c) => c.accountId) : live.map((a) => a.id));
    const accounts = live.filter((a) => accountIds.has(a.id));
    if (!accounts.length) return { cents: null, source: "none", asOf: null, error: null };
    const todayOf = new Map(accounts.map((a) => [a.id, dayIn(a.timezone, now)]));
    const rows = await db.adDailyStat.findMany({
      where: { accountId: { in: accounts.map((a) => a.id) }, date: { in: [...new Set(todayOf.values())] }, ...(mine ? { campaignId: { in: mine.map((c) => c.id) } } : {}) },
      select: { accountId: true, date: true, spendCents: true },
    });
    const today: AccountToday[] = accounts.map((a) => ({
      name: a.name || `act_${a.externalId}`,
      today: todayOf.get(a.id) as string,
      readAt: a.lastSyncAt?.toISOString() ?? null,
      readDay: a.lastSyncAt ? dayIn(a.timezone, a.lastSyncAt) : null,
      error: a.lastError ?? null,
      cents: rows.filter((r) => r.accountId === a.id && r.date === todayOf.get(a.id)).reduce((n, r) => n + r.spendCents, 0),
    }));
    // Spend booked by hand for the other platforms today counts on All traffic (Meta's is read, never typed in).
    let extra = 0;
    if (!productKey) {
      const day = dayIn(TRAFFIC_TZ, now);
      extra = (await readAdSpend().catch(() => [])).filter((e) => e.date === day && e.source === "manual" && e.platform !== "meta").reduce((n, e) => n + Math.max(0, e.cents), 0);
    }
    return spendFromAccounts(today, extra);
  } catch {
    return productKey ? { cents: null, source: "none", asOf: null, error: null } : null;
  }
}
