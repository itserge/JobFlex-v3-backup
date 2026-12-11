"use server";
// TRUCK STOCK — the writes (2026-12-11; HVAC parts, piece 3). The rules are lib/inventoryTrucks.
//
//   saveTruck        — add a truck, or rename one.
//   removeTruck      — retire an empty truck. One that still carries parts is refused: move them back first, so
//                      nothing is ever lost with a truck.
//   moveTruckStock   — parts between the shop's shelf and a truck. The place they leave is lowered only if it
//                      still holds that many, in the same transaction as the other side, so two presses at once
//                      cannot move the same part twice.
//   countTruckStock  — set what a truck carries of one part: what it had before JobFlex, or a recount. The shop's
//                      shelf is not touched.
//
// Taking a job's parts from a truck, and bringing leftovers back to it, are in actions/inventory
// (loadJobMaterials, returnJobMaterials), beside the shop's own.

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { INVENTORY_PATHS, isTradeId } from "@/lib/inventory";
import { countCheck, moveCheck, q2, truckNameCheck } from "@/lib/inventoryTrucks";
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
const MOST_TRUCKS = 30;

/** Add a truck (no `id`) or rename one. Two trucks of a company never share a name. */
export async function saveTruck(input: { trade: string; id?: string | null; name: string }): Promise<{ ok: true; id: string; name: string } | Fail> {
  try {
    const { organizationId, user } = await requireManager();
    if (!isTradeId(input.trade)) return { ok: false, error: "Unknown trade" };
    const all = await db.inventoryLocation.findMany({ where: { organizationId, trade: input.trade, archivedAt: null }, select: { id: true, name: true } });
    const mine = input.id ? all.find((t) => t.id === input.id) : null;
    if (input.id && !mine) return { ok: false, error: "That truck is not on this company." };
    const named = truckNameCheck(input.name, all.filter((t) => t.id !== mine?.id).map((t) => t.name));
    if (!named.ok) return named;
    if (!mine && all.length >= MOST_TRUCKS) return { ok: false, error: `${MOST_TRUCKS} trucks is the most a company can keep here.` };
    const row = mine
      ? await db.inventoryLocation.update({ where: { id: mine.id }, data: { name: named.name }, select: { id: true } })
      : await db.inventoryLocation.create({ data: { organizationId, trade: input.trade, name: named.name }, select: { id: true } });
    refresh();
    if (!mine || mine.name !== named.name) {
      await logActivity({
        organizationId,
        actorId: user.id,
        kind: TRAIL_KINDS.STOCK,
        summary: mine ? `Renamed the truck “${mine.name}” to “${named.name}”` : `Added the truck “${named.name}”`,
        meta: { locationId: row.id, trade: input.trade },
      });
    }
    return { ok: true, id: row.id, name: named.name };
  } catch (err) {
    return fail(err);
  }
}

/** Retire a truck. Only an empty one: the check and the retiring are one statement, so a part loaded at the same moment keeps the truck. */
export async function removeTruck(locationId: string): Promise<{ ok: true } | Fail> {
  try {
    const { organizationId, user } = await requireManager();
    const truck = await db.inventoryLocation.findFirst({ where: { id: locationId, organizationId, archivedAt: null }, select: { id: true, name: true, trade: true, stock: { where: { onHand: { gt: 0 } }, select: { id: true } } } });
    if (!truck) return { ok: false, error: "That truck is not on this company." };
    const kinds = truck.stock.length;
    if (kinds) return { ok: false, error: `“${truck.name}” still carries ${kinds} ${kinds === 1 ? "kind" : "kinds"} of parts. Move them back to the shop first.` };
    const gone = await db.inventoryLocation.updateMany({ where: { id: truck.id, organizationId, archivedAt: null, stock: { none: { onHand: { gt: 0 } } } }, data: { archivedAt: new Date() } });
    if (gone.count !== 1) return { ok: false, error: `“${truck.name}” was loaded a moment ago. Look at it again.` };
    refresh();
    await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.STOCK, summary: `Removed the truck “${truck.name}”`, meta: { locationId: truck.id, trade: truck.trade } });
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** The truck and the part of one press, both of this company and of the same stock list. */
async function truckAndItem(organizationId: string, locationId: string, itemId: string) {
  const truck = await db.inventoryLocation.findFirst({ where: { id: locationId, organizationId, archivedAt: null }, select: { id: true, name: true, trade: true } });
  if (!truck) return { ok: false as const, error: "That truck is not on this company." };
  const item = await db.inventoryItem.findFirst({ where: { id: itemId, organizationId, trade: truck.trade }, select: { id: true, name: true, unit: true, onHand: true } });
  if (!item) return { ok: false as const, error: "That part is not on your stock list." };
  const held = await db.inventoryLocationStock.findUnique({ where: { locationId_itemId: { locationId: truck.id, itemId: item.id } }, select: { onHand: true } });
  return { ok: true as const, truck, item, onTruck: q2(held?.onHand ?? 0) };
}

/**
 * Move parts between the shop and a truck: `to: "truck"` loads it from the shop's shelf, `to: "shop"` brings them
 * back. Never more than the place they leave holds.
 */
export async function moveTruckStock(input: { locationId: string; itemId: string; quantity: number; to: "truck" | "shop" }): Promise<{ ok: true; moved: number; onTruck: number; inShop: number } | Fail> {
  try {
    const { organizationId, user } = await requireManager();
    const got = await truckAndItem(organizationId, input.locationId, input.itemId);
    if (!got.ok) return got;
    const { truck, item } = got;
    const to = input.to === "shop" ? "shop" : "truck";
    const check = moveCheck({ quantity: input.quantity, to, inShop: item.onHand, onTruck: got.onTruck, name: item.name, unit: item.unit, truck: truck.name });
    if (!check.ok) return check;
    const q = check.quantity;
    const key = { locationId_itemId: { locationId: truck.id, itemId: item.id } };
    const after = await db.$transaction(async (tx) => {
      // The truck's own row is touched first: a truck retired at the same moment refuses the move, and the row
      // stays held until this is done.
      const live = await tx.inventoryLocation.updateMany({ where: { id: truck.id, archivedAt: null }, data: { updatedAt: new Date() } });
      if (live.count !== 1) throw new Plain(`“${truck.name}” was removed a moment ago.`);
      if (to === "truck") {
        const left = await tx.inventoryItem.updateMany({ where: { id: item.id, organizationId, onHand: { gte: q } }, data: { onHand: { decrement: q } } });
        if (left.count !== 1) throw new Plain(`The shop no longer has ${q} ${item.unit} of “${item.name}”. Look at the count again.`);
        await tx.inventoryLocationStock.upsert({ where: key, create: { locationId: truck.id, itemId: item.id, onHand: q }, update: { onHand: { increment: q } } });
      } else {
        const left = await tx.inventoryLocationStock.updateMany({ where: { locationId: truck.id, itemId: item.id, onHand: { gte: q } }, data: { onHand: { decrement: q } } });
        if (left.count !== 1) throw new Plain(`${truck.name} no longer has ${q} ${item.unit} of “${item.name}”. Look at the count again.`);
        await tx.inventoryItem.update({ where: { id: item.id }, data: { onHand: { increment: q } } });
      }
      // Signed from the shop's shelf, like every movement: what left it for the truck is negative.
      await tx.inventoryMovement.create({ data: { itemId: item.id, kind: "MOVED", quantity: to === "truck" ? -q : q, locationId: truck.id, note: to === "truck" ? `To ${truck.name}` : `From ${truck.name}`, actorId: user.id } });
      const shop = await tx.inventoryItem.findUnique({ where: { id: item.id }, select: { onHand: true } });
      const held = await tx.inventoryLocationStock.findUnique({ where: key, select: { onHand: true } });
      return { inShop: q2(shop?.onHand ?? 0), onTruck: q2(held?.onHand ?? 0) };
    });
    refresh();
    await logActivity({
      organizationId,
      actorId: user.id,
      kind: TRAIL_KINDS.STOCK,
      summary: to === "truck" ? `Loaded ${q} ${item.unit} of ${item.name} on ${truck.name}` : `Brought ${q} ${item.unit} of ${item.name} back from ${truck.name} to the shop`,
      meta: { itemId: item.id, locationId: truck.id, trade: truck.trade, quantity: to === "truck" ? q : -q, onTruck: after.onTruck, inShop: after.inShop },
    });
    return { ok: true, moved: q, ...after };
  } catch (err) {
    return fail(err);
  }
}

/** Set what a truck carries of one part. The difference is booked on the truck; the shop's shelf is not touched. */
export async function countTruckStock(input: { locationId: string; itemId: string; onTruck: number }): Promise<{ ok: true; onTruck: number; was: number } | Fail> {
  try {
    const { organizationId, user } = await requireManager();
    const got = await truckAndItem(organizationId, input.locationId, input.itemId);
    if (!got.ok) return got;
    const { truck, item } = got;
    const counted = countCheck(input.onTruck);
    if (!counted.ok) return counted;
    const key = { locationId_itemId: { locationId: truck.id, itemId: item.id } };
    const was = await db.$transaction(async (tx) => {
      const live = await tx.inventoryLocation.updateMany({ where: { id: truck.id, archivedAt: null }, data: { updatedAt: new Date() } });
      if (live.count !== 1) throw new Plain(`“${truck.name}” was removed a moment ago.`);
      // Read inside, after the truck's row is held: the difference is against what is there now.
      const before = q2((await tx.inventoryLocationStock.findUnique({ where: key, select: { onHand: true } }))?.onHand ?? 0);
      const diff = q2(counted.onTruck - before);
      if (diff !== 0) {
        await tx.inventoryLocationStock.upsert({ where: key, create: { locationId: truck.id, itemId: item.id, onHand: counted.onTruck }, update: { onHand: counted.onTruck } });
        await tx.inventoryMovement.create({ data: { itemId: item.id, kind: "ADJUST", quantity: diff, locationId: truck.id, note: `Counted on ${truck.name}`, actorId: user.id } });
      }
      return before;
    });
    refresh();
    if (was !== counted.onTruck) {
      const diff = q2(counted.onTruck - was);
      await logActivity({
        organizationId,
        actorId: user.id,
        kind: TRAIL_KINDS.STOCK,
        summary: `Counted ${counted.onTruck} ${item.unit} of ${item.name} on ${truck.name} (was ${was}, ${diff > 0 ? "+" : ""}${diff})`,
        meta: { itemId: item.id, locationId: truck.id, trade: truck.trade, onTruck: counted.onTruck, previous: was, diff },
      });
    }
    return { ok: true, onTruck: counted.onTruck, was };
  } catch (err) {
    return fail(err);
  }
}
