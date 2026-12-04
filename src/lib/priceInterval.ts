// MONTHLY OR YEARLY, for a Stripe price this app knows — moved out of
// lib/trialPlan (2026-10-12) so the plan pages, lib/planChange and
// lib/customBilling read the term the same way without importing each other.
import { db } from "@/lib/db";

/**
 * The live catalog's PlanPrice ledger, else the reusable prices the app minted
 * itself (lib/stripePriceCache — sandbox catalog prices and the custom plan's
 * base/page prices, keyed `stripePrice:<mode>:<kind>:<interval>:<cents>`).
 * Null for anything else.
 */
export async function priceInterval(stripePriceId: string): Promise<"MONTH" | "YEAR" | null> {
  const ledger = await db.planPrice.findUnique({ where: { stripePriceId }, select: { interval: true } }).catch(() => null);
  if (ledger) return ledger.interval.toUpperCase() === "YEAR" ? "YEAR" : "MONTH";
  const minted = await db.syncState
    .findFirst({ where: { key: { startsWith: "stripePrice:" }, cursor: stripePriceId }, select: { key: true } })
    .catch(() => null);
  const interval = minted?.key.split(":").at(-2);
  return interval === "YEAR" || interval === "MONTH" ? interval : null;
}

/**
 * The same rule for many prices in two queries: of these price ids, the ones billed by the year (2026-12-02,
 * lib/yearlyPlans). Read where Stripe itself is not — the list-price figures, the subscribers' record fallback — so
 * a yearly plan is never priced at its monthly rate. Never throws: an unreadable record names none.
 */
export async function yearlyPriceIds(priceIds: ReadonlyArray<string | null | undefined>): Promise<Set<string>> {
  const ids = [...new Set(priceIds.filter((id): id is string => !!id))];
  const out = new Set<string>();
  if (!ids.length) return out;
  try {
    const [ledger, minted] = await Promise.all([
      db.planPrice.findMany({ where: { stripePriceId: { in: ids } }, select: { stripePriceId: true, interval: true } }),
      db.syncState.findMany({ where: { key: { startsWith: "stripePrice:" }, cursor: { in: ids } }, select: { key: true, cursor: true } }),
    ]);
    const inLedger = new Set(ledger.map((p) => p.stripePriceId));
    for (const p of ledger) if (p.interval.toUpperCase() === "YEAR") out.add(p.stripePriceId);
    // The ledger wins for a price it holds, as in priceInterval above.
    for (const r of minted) if (!inLedger.has(r.cursor) && r.key.split(":").at(-2) === "YEAR") out.add(r.cursor);
  } catch (err) {
    console.warn("[priceInterval] yearly prices not read:", err instanceof Error ? err.message.slice(0, 160) : err);
  }
  return out;
}
