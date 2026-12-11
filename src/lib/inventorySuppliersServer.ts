import "server-only";
// SEVERAL SUPPLIERS FOR ONE PART, READ FROM THE DATABASE (2026-12-11; HVAC parts, piece 5). The rules are
// lib/inventorySuppliers. Every read answers "no other supplier" when it cannot read — a part with none, or a
// database the table has not reached, orders exactly as it did. Nothing is written here (actions/inventorySuppliers).

import { db } from "@/lib/db";
import type { OtherSupplier } from "@/lib/inventorySuppliers";

/** The other suppliers of every part of one trade's stock list, by item. An item with none is absent. */
export async function otherSuppliersOf(organizationId: string, trade: string): Promise<Map<string, OtherSupplier[]>> {
  const out = new Map<string, OtherSupplier[]>();
  try {
    const rows = await db.inventoryItemSupplier.findMany({
      where: { item: { organizationId, trade }, supplier: { organizationId } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { itemId: true, supplierId: true, sku: true, cost: true, costAt: true },
    });
    for (const r of rows) out.set(r.itemId, [...(out.get(r.itemId) ?? []), { supplierId: r.supplierId, sku: r.sku, cost: r.cost, costAt: r.costAt ? r.costAt.toISOString() : null }]);
  } catch {
    // no other supplier that can be read
  }
  return out;
}

/** What the part-suppliers panel on the HVAC Stock page reads: each part's own supply and its other suppliers, and the company's suppliers. */
export type PartSuppliersData = {
  items: Record<string, { name: string; unit: string; supplierId: string | null; supplierSku: string | null; lastCost: number | null; others: OtherSupplier[] }>;
  suppliers: Array<{ id: string; name: string; hasEmail: boolean }>;
};

export async function loadPartSuppliers(organizationId: string, trade: string): Promise<PartSuppliersData> {
  try {
    const [items, suppliers, others] = await Promise.all([
      db.inventoryItem.findMany({ where: { organizationId, trade }, select: { id: true, name: true, unit: true, supplierId: true, supplierSku: true, lastCost: true } }),
      db.supplier.findMany({ where: { organizationId }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true } }),
      otherSuppliersOf(organizationId, trade),
    ]);
    return {
      items: Object.fromEntries(items.map((i) => [i.id, { name: i.name, unit: i.unit, supplierId: i.supplierId, supplierSku: i.supplierSku, lastCost: i.lastCost, others: others.get(i.id) ?? [] }])),
      suppliers: suppliers.map((s) => ({ id: s.id, name: s.name, hasEmail: !!s.email?.trim() })),
    };
  } catch {
    return { items: {}, suppliers: [] };
  }
}
