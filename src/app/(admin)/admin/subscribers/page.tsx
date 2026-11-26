import { requirePlatformAdmin } from "@/lib/orgContext";
import { getSubscribersData } from "@/actions/subscribers";
import { AdminSubscribersContent } from "@/components/v3/admin-subscribers/admin-subscribers-content";
import { computeMetrics } from "@/components/v3/admin-subscribers/billing-metrics";
import { freeWasLabel } from "@/lib/freePlan";
import { namedPlanParts } from "@/lib/planParts";
import { readOrgTrades } from "@/lib/subscriberTrade";
import type { TradeFields } from "@/components/v3/admin-subscribers/by-trade";

export default async function AdminSubscribersPage() {
  await requirePlatformAdmin();
  const { rows, metrics, stripeEnabled, stripeLive, stripeError, truncated } =
    await getSubscribersData({ cards: true });

  // CANCELED SUBSCRIPTIONS ARE NOT SHOWN, for now (owner, 2026-09-05): the
  // record keeps them, this page lists neither the rows nor a count of them,
  // and the numerals above the table are counted over what is listed.
  // A company on the Free plan IS listed (owner, 2026-10-13; lib/freePlan):
  // its current subscription ended, so it reads "Free (was <plan>)" — never
  // in MRR or Paying (an ended row is neither).
  const visible = rows.filter((r) => r.status !== "CANCELED" || r.onFree);
  const shown = computeMetrics(visible, metrics.currency);
  // By trade (2026-11-25, lib/subscriberTrade): each row's company trade; null = not counted (test, QA, team, deleted).
  const { trades, excluded } = await readOrgTrades(visible.flatMap((r) => (r.organizationId ? [r.organizationId] : [])));
  const tradeOf = (orgId: string | null): TradeFields => {
    if (orgId && excluded.has(orgId)) return { trade: null, tradeRule: null, tradeAuto: null, tradeSetBy: null, fromAd: false };
    const t = orgId ? trades.get(orgId) : undefined;
    // A subscription no company here holds: nothing to decide a trade from.
    if (!t) return { trade: "Unknown", tradeRule: "unknown", tradeAuto: "Unknown", tradeSetBy: null, fromAd: false };
    return { trade: t.trade, tradeRule: t.rule, tradeAuto: t.auto, tradeSetBy: t.setBy, fromAd: t.fromAd };
  };

  return (
    <AdminSubscribersContent
      rows={visible.map((r) => ({
        ...r,
        ...tradeOf(r.organizationId),
        // On Free the tools are gone with the plan: the name says what it was, the title the whole line.
        ...(r.onFree ? { planName: freeWasLabel(r.planName), planParts: namedPlanParts(freeWasLabel(r.planParts.name)), status: "FREE" } : {}),
        currentPeriodEnd: r.currentPeriodEnd?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
        changedAt: r.changedAt.toISOString(),
      }))}
      metrics={shown}
      stripeEnabled={stripeEnabled}
      stripeLive={stripeLive}
      stripeError={stripeError}
      truncated={truncated}
    />
  );
}
