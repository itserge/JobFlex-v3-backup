"use server";
// SEVERAL SUPPLIERS FOR ONE PART — the writes (2026-12-11; HVAC parts, piece 5). The rules are lib/inventorySuppliers.
//
//   saveOtherSupplier   — one more supplier for a part, or its part number and price changed. The price gets
//                         today's date when it is typed or changed.
//   removeOtherSupplier — take one of the other suppliers off a part. The main supplier is not one of them.
//   makeMainSupplier    — another supplier becomes the part's main one, and the main one becomes another: one
//                         transaction, and only if the part's main supplier is still the one the screen showed.
//                         The stock record — its count, its history, its jobs — is not touched.
//
// Ordering from a chosen supplier is the inventory's own sendPurchaseOrder (actions/inventory): it writes that
// supplier's own part number in the email.

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { INVENTORY_PATHS } from "@/lib/inventory";
import { mainSwap, otherSupplierCheck, perUnitWords } from "@/lib/inventorySuppliers";
import { NoOrgError, requireManager, UnauthorizedError } from "@/lib/orgContext";
import { logActivity, TRAIL_KINDS } from "@/lib/activityLog";

type Fail = { ok: false; error: string };
/** Words of ours, said as they are. Anything else that goes wrong is said plainly, not as a stack. */
class Plain extends Error {}
const fail = (err: unknown): Fail =>
  err instanceof UnauthorizedError
    ? { ok: false, error: "Manager access required" }
    : err instanceof NoOrgError
      ? { ok: false, error: "No organization" }
      : { ok: false, error: err instanceof Plain ? err.message : "Nothing was changed. Try again." };
const refresh = () => {
  for (const p of INVENTORY_PATHS) revalidatePath(p);
};
const MOST_OTHERS = 12;

/** The part and the company's suppliers of one press. */
async function partAndSuppliers(organizationId: string, itemId: string) {
  const [item, suppliers] = await Promise.all([
    db.inventoryItem.findFirst({ where: { id: itemId, organizationId }, select: { id: true, name: true, unit: true, trade: true, supplierId: true, supplierSku: true, lastCost: true } }),
    db.supplier.findMany({ where: { organizationId }, select: { id: true, name: true, email: true } }),
  ]);
  if (!item) return { ok: false as const, error: "That part is not on your stock list." };
  return { ok: true as const, item, suppliers: suppliers.map((s) => ({ id: s.id, name: s.name, hasEmail: !!s.email?.trim() })) };
}

/** One more supplier for a part — or, for a supplier the part already has, its part number and price changed. */
export async function saveOtherSupplier(input: { itemId: string; supplierId: string; sku?: string | null; cost?: number | null }): Promise<{ ok: true; supplierName: string; sku: string | null; cost: number | null; added: boolean } | Fail> {
  try {
    const { organizationId, user } = await requireManager();
    const got = await partAndSuppliers(organizationId, input.itemId);
    if (!got.ok) return got;
    const { item, suppliers } = got;
    const checked = otherSupplierCheck(input, item, suppliers);
    if (!checked.ok) return checked;
    const name = suppliers.find((s) => s.id === checked.supplierId)?.name ?? "the supplier";
    const key = { itemId_supplierId: { itemId: item.id, supplierId: checked.supplierId } };
    const before = await db.inventoryItemSupplier.findUnique({ where: key, select: { cost: true, costAt: true } });
    if (!before && (await db.inventoryItemSupplier.count({ where: { itemId: item.id } })) >= MOST_OTHERS) return { ok: false, error: `${MOST_OTHERS} other suppliers is the most one part can keep.` };
    // The date belongs to the price: it moves only when the price does.
    const costAt = checked.cost == null ? null : before && before.cost === checked.cost ? before.costAt : new Date();
    await db.inventoryItemSupplier.upsert({ where: key, create: { itemId: item.id, supplierId: checked.supplierId, sku: checked.sku, cost: checked.cost, costAt }, update: { sku: checked.sku, cost: checked.cost, costAt } });
    refresh();
    await logActivity({
      organizationId,
      actorId: user.id,
      kind: TRAIL_KINDS.STOCK,
      summary: `${before ? "Changed" : "Added"} ${name} as another supplier of ${item.name}${checked.cost != null ? ` — ${perUnitWords(checked.cost, item.unit)}` : ""}`,
      meta: { itemId: item.id, supplierId: checked.supplierId, trade: item.trade, sku: checked.sku, cost: checked.cost },
    });
    return { ok: true, supplierName: name, sku: checked.sku, cost: checked.cost, added: !before };
  } catch (err) {
    return fail(err);
  }
}

/** Take one of the other suppliers off a part. */
export async function removeOtherSupplier(input: { itemId: string; supplierId: string }): Promise<{ ok: true; supplierName: string } | Fail> {
  try {
    const { organizationId, user } = await requireManager();
    const got = await partAndSuppliers(organizationId, input.itemId);
    if (!got.ok) return got;
    const { item, suppliers } = got;
    const name = suppliers.find((s) => s.id === input.supplierId)?.name ?? "That supplier";
    const gone = await db.inventoryItemSupplier.deleteMany({ where: { itemId: item.id, supplierId: input.supplierId } });
    if (gone.count !== 1) return { ok: false, error: `${name} is not one of this part’s other suppliers.` };
    refresh();
    await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.STOCK, summary: `Took ${name} off the suppliers of ${item.name}`, meta: { itemId: item.id, supplierId: input.supplierId, trade: item.trade } });
    return { ok: true, supplierName: name };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Another supplier becomes the part's main one (lib/inventorySuppliers mainSwap): the item takes its part number
 * and, when it is known, its price; the supplier that was the main one becomes another supplier with what the item
 * had. Written only if the part's main supplier is still the one this was worked out from.
 */
export async function makeMainSupplier(input: { itemId: string; supplierId: string }): Promise<{ ok: true; supplierName: string; was: string | null; lastCost: number | null } | Fail> {
  try {
    const { organizationId, user } = await requireManager();
    const got = await partAndSuppliers(organizationId, input.itemId);
    if (!got.ok) return got;
    const { item, suppliers } = got;
    const to = suppliers.find((s) => s.id === input.supplierId);
    if (!to) return { ok: false, error: "That supplier is not on this company." };
    if (item.supplierId === to.id) return { ok: false, error: `${to.name} is already this part’s main supplier.` };
    const other = await db.inventoryItemSupplier.findUnique({ where: { itemId_supplierId: { itemId: item.id, supplierId: to.id } }, select: { supplierId: true, sku: true, cost: true, costAt: true } });
    if (!other) return { ok: false, error: `${to.name} is not one of this part’s other suppliers.` };
    const swap = mainSwap(item, { supplierId: other.supplierId, sku: other.sku, cost: other.cost, costAt: other.costAt ? other.costAt.toISOString() : null });
    const was = item.supplierId ? (suppliers.find((s) => s.id === item.supplierId)?.name ?? null) : null;
    await db.$transaction(async (tx) => {
      // Only if nobody changed the part's main supplier meanwhile: the swap was worked out from this one.
      const moved = await tx.inventoryItem.updateMany({ where: { id: item.id, organizationId, supplierId: item.supplierId }, data: swap.item });
      if (moved.count !== 1) throw new Plain("This part’s supplier was changed a moment ago. Look at it again.");
      await tx.inventoryItemSupplier.deleteMany({ where: { itemId: item.id, supplierId: to.id } });
      if (swap.demoted) {
        await tx.inventoryItemSupplier.upsert({
          where: { itemId_supplierId: { itemId: item.id, supplierId: swap.demoted.supplierId } },
          create: { itemId: item.id, supplierId: swap.demoted.supplierId, sku: swap.demoted.sku, cost: swap.demoted.cost, costAt: null },
          update: { sku: swap.demoted.sku, cost: swap.demoted.cost, costAt: null },
        });
      }
    });
    refresh();
    await logActivity({
      organizationId,
      actorId: user.id,
      kind: TRAIL_KINDS.STOCK,
      summary: `${to.name} is now the main supplier of ${item.name}${was ? ` (was ${was})` : ""}${swap.item.lastCost != null ? ` — ${perUnitWords(swap.item.lastCost, item.unit)}` : ""}`,
      meta: { itemId: item.id, supplierId: to.id, previous: item.supplierId, trade: item.trade, lastCost: swap.item.lastCost },
    });
    return { ok: true, supplierName: to.name, was, lastCost: swap.item.lastCost };
  } catch (err) {
    return fail(err);
  }
}
