// One trade's inventory page — the server half, shared by the three routes
// under the estimators (/dashboard/<trade>-estimator/inventory, 2026-10-10).
// The trade comes from the address, never from a switch: a roofer's page
// shows the roof book and the roof stock and nothing else.

import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { isLimitedRole, NoOrgError, requireOrg, UnauthorizedError } from "@/lib/orgContext";
import { loadInventoryPage, parseTab } from "@/lib/inventoryPage";
import { canEditBook } from "@/lib/priceBook";
import { INVENTORY_PATH, type TradeId } from "@/lib/inventory";
import { deckStudioAccess } from "@/lib/deck/access";
import { DeckComingSoon } from "@/components/v3/deck-estimator-blueprint/deck-coming-soon";
import { InventoryContent } from "./inventory-content";
import type { StockExtra } from "./inventory-stock";

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** What a page can add to the Stock tab: one more section (the HVAC Trucks), and a panel under an item's form in its sheet (the HVAC suppliers of a part). */
export type StockExtras = { section?: StockExtra; item?: ReactNode };

/**
 * `stockExtras` — what the page that mounts this one adds to the Stock tab, worked out from the company and
 * whether its people may write the stock (the HVAC workspace). Left out, the page is as it was.
 */
export async function TradeInventoryPage({ trade, searchParams, stockExtras }: { trade: TradeId; searchParams: Promise<Search>; stockExtras?: (ctx: { organizationId: string; userId: string; canWriteStock: boolean }) => Promise<StockExtras | null> }) {
  const sp = await searchParams;
  let organizationId: string;
  let role: string;
  let user: { id: string; email?: string | null };
  try {
    const ctx = await requireOrg();
    organizationId = ctx.organizationId;
    role = ctx.role;
    user = ctx.user;
  } catch (err) {
    if (err instanceof UnauthorizedError) redirect(`/auth/login?next=${encodeURIComponent(INVENTORY_PATH[trade])}`);
    if (err instanceof NoOrgError) redirect("/dashboard?error=forbidden");
    throw err;
  }
  // The deck inventory is Deck Studio's (lib/deck/access): a preview account is offered the add-on here.
  if (trade === "deck") {
    const level = await deckStudioAccess(user, organizationId);
    if (level !== "full") return <DeckComingSoon />;
  }
  const tab = parseTab(one(sp.tab), trade);
  const data = await loadInventoryPage(organizationId, trade, tab);
  const extras = stockExtras && tab === "stock" ? await stockExtras({ organizationId, userId: user.id, canWriteStock: !isLimitedRole(role) }) : null;
  return <InventoryContent key={`${trade}-${tab}`} data={data} canEditBook={canEditBook(role)} canWriteStock={!isLimitedRole(role)} stockExtra={extras?.section} stockItemExtra={extras?.item} />;
}
