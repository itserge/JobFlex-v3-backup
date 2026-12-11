import "server-only";
// THE PARTS OF AN HVAC JOB, READ FROM THE DATABASE (2026-12-10; the HVAC workspace, part 3 — piece 1).
//
// One job's parts as the company's stock sees them: the proposal's material lines against the HVAC stock list
// (lib/inventory pickList, the stock policy applied), the purchase orders sent for this job, and what was taken
// from the shelf for it. Nothing is written here and nothing is kept twice: the stock list, the orders and the
// movements are the inventory's own rows — the Inventory page, the proposal's Warehouse card and the job's own page
// read the same ones. The job file's buttons call the inventory's own actions (actions/inventory).

import { db } from "@/lib/db";
import { pickList, type StockItem, type StockLine } from "@/lib/inventory";
import { stockItemsOf } from "@/lib/inventoryPolicy";
import { inventoryLinkOf } from "@/lib/inventoryPick";
import { presetItems } from "@/lib/inventoryPresets";
import { jobCostOf } from "@/lib/jobCost";
import { orderIsOpen, orderIsPartial, orderOnItsWay, parseOrder } from "@/lib/purchaseOrders";
import { partOffers } from "@/lib/inventorySuppliers";
import { otherSuppliersOf } from "@/lib/inventorySuppliersServer";
import { outByTruck } from "@/lib/inventoryTrucks";
import { trucksOf } from "@/lib/inventoryTrucksServer";
import { needByItem, partLines, partsSummary, waitWords, waitsForParts, type PartLine, type PartOrder } from "./jobParts";

export type JobParts = {
  /** How many HVAC parts the company's stock list holds; 0 = there is no stock list yet. */
  stockItems: number;
  /** How many parts "Add the standard parts" would put on the list — said in its question; only read when the list is empty. */
  standardParts: number | null;
  /** The job draws on the stock; false only when its proposal was made "estimate only". */
  linked: boolean;
  /** When the parts were taken from the shelf for this job — once per job. */
  takenAt: string | null;
  lines: PartLine[];
  /** Orders sent for this job with something still on its way. */
  orders: PartOrder[];
  suppliers: Array<{ id: string; name: string; hasEmail: boolean }>;
  /** What is out on the job now: taken, less what came back. `from` is what of it came off which truck
   *  (lib/inventoryTrucks); absent = all of it came off the shop's shelf. */
  out: Array<{ itemId: string; name: string; unit: string; quantity: number; from?: Array<{ name: string; quantity: number }> }>;
};

const unitOf = (measurementType: string | null | undefined) => (measurementType ?? "each").toLowerCase().replace("_", " ");

/** A proposal's material lines as the stock reads them. */
export const materialLines = (rows: ReadonlyArray<{ name: string; quantity: number; measurementType?: string | null }>): StockLine[] =>
  rows.map((l) => ({ name: l.name, quantity: l.quantity, unit: unitOf(l.measurementType) }));

function openOrders(events: ReadonlyArray<{ id: string; createdAt: Date; meta: string | null }>, supplierName: (id: string | undefined) => string, jobIds: ReadonlySet<string>): Map<string, PartOrder[]> {
  const out = new Map<string, PartOrder[]>();
  for (const e of events) {
    // What is still on its way: an order that arrived in part keeps only what is left of it (lib/purchaseOrders).
    const m = parseOrder(e.meta);
    if (!orderIsOpen(m) || !m.jobId || !jobIds.has(m.jobId)) continue;
    const order: PartOrder = {
      id: e.id,
      supplier: supplierName(m.supplierId),
      sentAt: e.createdAt.toISOString(),
      partial: orderIsPartial(m),
      lines: orderOnItsWay(m).map((l) => ({ itemId: l.id, name: l.name, quantity: l.quantity, ordered: l.ordered, received: l.received })),
    };
    out.set(m.jobId, [...(out.get(m.jobId) ?? []), order]);
  }
  return out;
}

/**
 * What the OTHER sold HVAC jobs still hold on the shelf — the Inventory page's own rule for "reserved" (accepted,
 * connected to the stock, parts not taken yet; lib/inventoryBoard) — so a job's card can say when the part it
 * counts on is wanted elsewhere too.
 */
async function otherClaims(organizationId: string, proposalId: string): Promise<Array<{ lines: StockLine[] }>> {
  const rows = await db.proposal.findMany({
    where: { organizationId, trade: "hvac", status: "ACCEPTED", canceledAt: null, id: { not: proposalId } },
    orderBy: { createdAt: "desc" },
    take: 300,
    select: { id: true, lineItems: { where: { materialCost: { gt: 0 } }, select: { name: true, quantity: true, measurementType: true } }, jobs: { where: { kind: { not: "REPAIR" } }, select: { materialsLoadedAt: true } } },
  });
  const open = rows.filter((p) => p.lineItems.length && !p.jobs.some((j) => j.materialsLoadedAt));
  if (!open.length) return [];
  const link = await inventoryLinkOf(organizationId, open.map((p) => p.id));
  return open.filter((p) => link.get(p.id) !== false).map((p) => ({ lines: materialLines(p.lineItems) }));
}

/**
 * What each truck still has out on a job, per part: taken from it, less what went back to it (lib/inventoryTrucks
 * outByTruck). A retired truck keeps its name here. Never throws.
 */
async function trucksThatGave(organizationId: string, jobId: string): Promise<Map<string, Array<{ name: string; quantity: number }>>> {
  const out = new Map<string, Array<{ name: string; quantity: number }>>();
  try {
    const moves = await db.inventoryMovement.findMany({ where: { jobId, kind: { in: ["PICKED", "USED", "RETURNED"] }, locationId: { not: null }, item: { organizationId } }, select: { itemId: true, quantity: true, locationId: true } });
    if (!moves.length) return out;
    const names = new Map((await db.inventoryLocation.findMany({ where: { organizationId, id: { in: [...new Set(moves.map((m) => m.locationId as string))] } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));
    for (const [itemId, rows] of outByTruck(moves)) {
      const named = rows.flatMap((r) => (names.has(r.locationId) ? [{ name: names.get(r.locationId) as string, quantity: r.quantity }] : []));
      if (named.length) out.set(itemId, named);
    }
  } catch {
    // no truck gave anything that can be read
  }
  return out;
}

/**
 * One sold job's parts; null when its proposal has no material line. `jobId` is the proposal's own job when it has
 * one — orders and what was taken hang on the job. Never throws: a missing table reads as "no stock list".
 */
export async function loadJobParts(organizationId: string, input: { proposalId: string; materials: readonly StockLine[]; jobId: string | null; takenAt: Date | null }): Promise<JobParts | null> {
  if (!input.materials.length) return null;
  try {
    const [items, link, suppliers, events, cost, claims, trucks, gave, alsoSoldBy, lastCosts] = await Promise.all([
      stockItemsOf(organizationId, "hvac"),
      inventoryLinkOf(organizationId, [input.proposalId]),
      db.supplier.findMany({ where: { organizationId }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true } }),
      input.jobId
        ? db.activityEvent.findMany({ where: { organizationId, kind: "PURCHASE_ORDER_SENT", meta: { contains: `"jobId":"${input.jobId}"` } }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, createdAt: true, meta: true } })
        : Promise.resolve([]),
      input.jobId ? jobCostOf(organizationId, input.jobId) : Promise.resolve(null),
      input.takenAt ? Promise.resolve([]) : otherClaims(organizationId, input.proposalId).catch(() => []),
      // What the company's trucks carry: a part on a truck is on hand for this job (never throws).
      input.takenAt ? Promise.resolve([]) : trucksOf(organizationId, "hvac"),
      // Once taken: which trucks gave to this job, per part.
      input.takenAt && input.jobId ? trucksThatGave(organizationId, input.jobId) : Promise.resolve(new Map<string, Array<{ name: string; quantity: number }>>()),
      // Every supplier a part can be bought from, and what it costs at its main one (lib/inventorySuppliers) —
      // only while there is still something to order. Neither read ever throws.
      input.takenAt ? Promise.resolve(new Map()) : otherSuppliersOf(organizationId, "hvac"),
      input.takenAt ? Promise.resolve([]) : db.inventoryItem.findMany({ where: { organizationId, trade: "hvac" }, select: { id: true, lastCost: true } }).catch(() => []),
    ]);
    const names = new Map(suppliers.map((s) => [s.id, s.name]));
    const orders = input.jobId ? (openOrders(events, (id) => (id && names.get(id)) || "the supplier", new Set([input.jobId])).get(input.jobId) ?? []) : [];
    const known = suppliers.map((s) => ({ id: s.id, name: s.name, hasEmail: !!s.email?.trim() }));
    const costOf = new Map(lastCosts.map((i) => [i.id, i.lastCost]));
    const supplyOf = new Map(items.map((i) => [i.id, { supplierId: i.supplierId, supplierSku: i.supplierSku ?? null, lastCost: costOf.get(i.id) ?? null }]));
    /** A line with the suppliers its part can be bought from; a part with no supplier at all is left as it is. */
    const withOffers = (l: PartLine): PartLine => {
      const supply = l.itemId ? supplyOf.get(l.itemId) : undefined;
      if (!l.itemId || !supply) return l;
      const offers = partOffers(supply, alsoSoldBy.get(l.itemId) ?? [], known);
      return offers.length ? { ...l, offers } : l;
    };
    return {
      stockItems: items.length,
      standardParts: items.length ? null : presetItems("hvac").length,
      linked: link.get(input.proposalId) !== false,
      takenAt: input.takenAt ? input.takenAt.toISOString() : null,
      lines: partLines(pickList(items, input.materials), items, orders, needByItem(items, claims), trucks).map(withOffers),
      orders,
      suppliers: known,
      out: (cost?.stockLines ?? []).map((l) => ({ itemId: l.itemId, name: l.name, unit: l.unit, quantity: Math.round((l.taken - l.returned) * 100) / 100, ...(gave.get(l.itemId)?.length ? { from: gave.get(l.itemId) } : {}) })).filter((l) => l.quantity > 0),
    };
  } catch {
    return { stockItems: 0, standardParts: null, linked: true, takenAt: input.takenAt ? input.takenAt.toISOString() : null, lines: partLines(pickList([] as StockItem[], input.materials), [], []), orders: [], suppliers: [], out: [] };
  }
}

/**
 * The HVAC home's "waiting for parts": the sold jobs, not taken from the shelf yet, that still have a part to get
 * or an order on its way. Read in one pass for all of them. A company with no stock list has nothing to wait for
 * here — JobFlex cannot know its shelf. Never throws.
 */
export async function loadPartsWaiting(organizationId: string, jobs: ReadonlyArray<{ estimateId: string; proposalId: string | null; who: string; step: string }>): Promise<Array<{ estimateId: string; who: string; words: string }>> {
  const sold = jobs.filter((j): j is typeof j & { proposalId: string } => !!j.proposalId && (j.step === "sold" || j.step === "scheduled"));
  if (!sold.length) return [];
  try {
    const items = await stockItemsOf(organizationId, "hvac");
    if (!items.length) return [];
    const ids = sold.map((j) => j.proposalId);
    const [trucks, lines, link, work, suppliers, events] = await Promise.all([
      trucksOf(organizationId, "hvac"),
      db.lineItem.findMany({ where: { proposalId: { in: ids }, materialCost: { gt: 0 } }, select: { proposalId: true, name: true, quantity: true, measurementType: true } }),
      inventoryLinkOf(organizationId, ids),
      db.job.findMany({ where: { organizationId, proposalId: { in: ids }, kind: { not: "REPAIR" } }, orderBy: { createdAt: "asc" }, select: { id: true, proposalId: true, materialsLoadedAt: true } }),
      db.supplier.findMany({ where: { organizationId }, select: { id: true, name: true } }),
      db.activityEvent.findMany({ where: { organizationId, kind: "PURCHASE_ORDER_SENT", meta: { contains: `"trade":"hvac"` } }, orderBy: { createdAt: "desc" }, take: 200, select: { id: true, createdAt: true, meta: true } }),
    ]);
    const jobOf = new Map<string, { id: string; materialsLoadedAt: Date | null }>();
    for (const j of work) if (j.proposalId && !jobOf.has(j.proposalId)) jobOf.set(j.proposalId, j);
    const names = new Map(suppliers.map((s) => [s.id, s.name]));
    const orders = openOrders(events, (id) => (id && names.get(id)) || "the supplier", new Set(work.map((j) => j.id)));
    const byProposal = new Map<string, StockLine[]>();
    for (const l of lines) byProposal.set(l.proposalId, [...(byProposal.get(l.proposalId) ?? []), { name: l.name, quantity: l.quantity, unit: unitOf(l.measurementType) }]);
    const out: Array<{ estimateId: string; who: string; words: string }> = [];
    for (const j of sold) {
      const job = jobOf.get(j.proposalId);
      if (link.get(j.proposalId) === false || job?.materialsLoadedAt) continue;
      const s = partsSummary(partLines(pickList(items, byProposal.get(j.proposalId) ?? []), items, job ? (orders.get(job.id) ?? []) : [], new Map(), trucks));
      if (waitsForParts(s)) out.push({ estimateId: j.estimateId, who: j.who, words: waitWords(s) });
    }
    return out;
  } catch {
    return [];
  }
}
