"use server";
// Admin → Subscribers: a platform admin sets a company's trade by hand (2026-11-25). Kept as SyncState
// `orgTrade:<orgId>` like the other marks — no schema change. `null` hands the company back to the rules.
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { isTradeType } from "@/lib/tradeTypes";
import { ORG_TRADE_PREFIX, type OrgTradeSet } from "@/lib/subscriberTradeShared";

export async function setOrgTrade(orgId: string, trade: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const admin = await requirePlatformAdmin();
  const id = String(orgId ?? "").trim();
  if (!id) return { ok: false, error: "No company." };
  const org = await db.organization.findUnique({ where: { id }, select: { id: true } });
  if (!org) return { ok: false, error: "No such company." };
  const key = `${ORG_TRADE_PREFIX}${id}`;
  if (trade === null || trade === "") {
    await db.syncState.deleteMany({ where: { key } });
  } else {
    if (!isTradeType(trade)) return { ok: false, error: "Not a trade." };
    const by = (admin as { email?: string | null }).email ?? null;
    const cursor = JSON.stringify({ trade, by, at: new Date().toISOString() } satisfies OrgTradeSet);
    await db.syncState.upsert({ where: { key }, create: { key, cursor }, update: { cursor } });
  }
  revalidatePath("/admin/subscribers");
  return { ok: true };
}
