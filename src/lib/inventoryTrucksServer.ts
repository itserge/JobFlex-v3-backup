import "server-only";
// TRUCK STOCK, READ FROM THE DATABASE (2026-12-11; HVAC parts, piece 3). The rules are lib/inventoryTrucks.
//
// Every read here answers "no trucks" when it cannot read — a company with no truck, or a database the tables
// have not reached, sees its stock exactly as it was. Nothing is written here (actions/inventoryTrucks).

import { db } from "@/lib/db";
import { q2, type Truck, type TruckBoard } from "@/lib/inventoryTrucks";

export type TruckRow = { id: string; name: string; stock: Array<{ itemId: string; onHand: number; /** What the truck should carry of it; null = none set. */ target: number | null }> };

/**
 * The company's trucks of one trade, oldest first, with what each carries — and what it should carry: a part with
 * a target stays on its truck's list at zero, so the refill can see it. Whoever counts stock reads `onHand` only.
 */
export async function trucksOf(organizationId: string, trade: string): Promise<TruckRow[]> {
  try {
    const rows = await db.inventoryLocation.findMany({
      where: { organizationId, trade, archivedAt: null },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, name: true, stock: { where: { OR: [{ onHand: { gt: 0 } }, { target: { gt: 0 } }] }, select: { itemId: true, onHand: true, target: true } } },
    });
    return rows.map((t) => ({ id: t.id, name: t.name, stock: t.stock.map((s) => ({ itemId: s.itemId, onHand: q2(Math.max(0, s.onHand)), target: s.target != null && s.target > 0 ? q2(s.target) : null })) }));
  } catch {
    return [];
  }
}

/** What the trucks carry of each item, summed — the arithmetic's `elsewhere` (lib/inventory stockRows). */
export async function elsewhereOf(organizationId: string, trade: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const t of await trucksOf(organizationId, trade)) for (const s of t.stock) if (s.onHand > 0) out.set(s.itemId, q2((out.get(s.itemId) ?? 0) + s.onHand));
  return out;
}

/** The Trucks tab: every truck with its parts, and the stock list the forms choose from. */
export async function loadTruckBoard(organizationId: string, trade: string): Promise<TruckBoard> {
  try {
    const [trucks, items] = await Promise.all([
      trucksOf(organizationId, trade),
      db.inventoryItem.findMany({ where: { organizationId, trade }, orderBy: { name: "asc" }, select: { id: true, name: true, unit: true, onHand: true, lastCost: true } }),
    ]);
    const byId = new Map(items.map((i) => [i.id, i]));
    const list: Truck[] = trucks.map((t) => ({
      id: t.id,
      name: t.name,
      parts: t.stock
        .flatMap((s) => {
          const it = byId.get(s.itemId);
          return it ? [{ itemId: it.id, name: it.name, unit: it.unit, onTruck: s.onHand, inShop: q2(it.onHand), lastCost: it.lastCost, target: s.target }] : [];
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    }));
    return { trucks: list, items: items.map((i) => ({ id: i.id, name: i.name, unit: i.unit, inShop: q2(i.onHand), lastCost: i.lastCost })) };
  } catch {
    return { trucks: [], items: [] };
  }
}
