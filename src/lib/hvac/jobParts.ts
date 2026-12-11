// THE PARTS OF ONE HVAC JOB, AGAINST THE COMPANY'S STOCK (2026-12-10; the HVAC workspace, part 3 — piece 1).
//
// Nothing here is new machinery. The stock list, the pick list, the purchase order and "loaded" are the
// inventory's own (lib/inventory, actions/inventory). This module only says, for ONE job, what its lines mean and
// what is left to do — the words the job file's Parts card shows and the HVAC home's "waiting for parts" list
// repeats, so the two cannot disagree. Pure: no database, no clock.

import { stockKey, type PickRow, type StockLine } from "@/lib/inventory";
import type { PartOffer } from "@/lib/inventorySuppliers";
import { takeSplit } from "@/lib/inventoryTrucks";
import type { PartsFact } from "./jobFile";

/**
 * A purchase order sent for this job with something still on its way. A line's `quantity` is what is STILL ON ITS
 * WAY — an order can arrive in pieces (lib/purchaseOrders); `ordered` and `received` say the whole of it. They are
 * optional so an order read the old way (nothing in yet) needs neither.
 */
export type PartOrder = { id: string; supplier: string; sentAt: string; /** Some of it has arrived already. */ partial?: boolean; lines: Array<{ itemId: string | null; name: string; quantity: number; ordered?: number; received?: number }> };

/** An order's line as the card says it: "2 × Dual run capacitor", and "1 of 2 in" once some of it has arrived. */
export function orderLineWords(l: PartOrder["lines"][number]): string {
  const got = l.received ?? 0;
  return `${l.quantity} × ${l.name}${got > 0 && l.ordered ? ` (${got} of ${l.ordered} in)` : ""}`;
}

export type PartLine = {
  name: string;
  unit: string;
  /** Whole units the job needs. */
  quantity: number;
  /** The stock item it is; null = the stock list does not have this part. */
  itemId: string | null;
  /** Kept on the shelf, bought for each job, or not on the stock list at all. */
  kind: "stock" | "perJob" | "untracked";
  /** On the shop's shelf now; null when the part is not on the stock list. */
  onHand: number | null;
  /** What the company's trucks carry of it, truck by truck — only the trucks that carry some (lib/inventoryTrucks).
   *  Empty for a company with no truck. */
  trucks: Array<{ locationId: string; name: string; onHand: number }>;
  /** How many of the needed ones the shelf and the trucks can give this job now. */
  have: number;
  /** On an order sent for this job that has not arrived. */
  ordered: number;
  /** What the OTHER sold jobs that have not taken their parts need of this one. The shelf is not shared out between
   *  jobs — whoever takes first has it — so the card says the claim instead of hiding it. */
  others: number;
  /** Still to get: needed, less what the shelf has, less what is on its way. 0 for a part the stock list does not
   *  have — JobFlex cannot know where it stands. */
  toGet: number;
  supplierId: string | null;
  supplierName: string | null;
  /** Every supplier the part can be bought from, the main one first (lib/inventorySuppliers partOffers). Left out
   *  when only the main supplier is known — the line then orders as it always did. */
  offers?: PartOffer[];
};

const r2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;

/** What a set of other jobs needs, per stock item: their material lines matched the way the shelf matches them. */
export function needByItem(items: ReadonlyArray<{ id: string; key: string }>, jobs: ReadonlyArray<{ lines: readonly StockLine[] }>): Map<string, number> {
  const idOf = new Map(items.map((i) => [i.key, i.id]));
  const out = new Map<string, number>();
  for (const j of jobs) {
    for (const l of j.lines) {
      const id = idOf.get(stockKey(l.name));
      if (id && l.quantity > 0) out.set(id, r2((out.get(id) ?? 0) + l.quantity));
    }
  }
  return out;
}

/** Everything the company holds of a line's part: the shop's shelf and what its trucks carry. */
export const heldOf = (l: Pick<PartLine, "onHand" | "trucks">): number => r2(Math.max(0, l.onHand ?? 0) + l.trucks.reduce((n, t) => n + t.onHand, 0));

/** A part the company covers for this job, and that other sold jobs need more of than is left. */
export const isContended = (l: PartLine): boolean => l.kind !== "untracked" && l.have >= l.quantity && l.others > 0 && heldOf(l) < l.quantity + l.others;

/** A company's truck as a job's parts read it: its name and what it carries. */
export type TruckStock = { id: string; name: string; stock: ReadonlyArray<{ itemId: string; onHand: number }> };

/**
 * The job's pick list read as the card shows it: what the shelf and the trucks give, what is on its way, what is
 * still to get. With no truck (the last argument left out) a line reads exactly as it did before trucks.
 */
export function partLines(rows: readonly PickRow[], items: ReadonlyArray<{ id: string; supplierId: string | null; supplierName?: string | null }>, orders: readonly PartOrder[], others: ReadonlyMap<string, number> = new Map(), trucks: readonly TruckStock[] = []): PartLine[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const onOrder = new Map<string, number>();
  for (const o of orders) for (const l of o.lines) if (l.itemId && l.quantity > 0) onOrder.set(l.itemId, (onOrder.get(l.itemId) ?? 0) + l.quantity);
  return rows.map((r) => {
    if (!r.itemId) return { name: r.name, unit: r.unit, quantity: r.quantity, itemId: null, kind: "untracked" as const, onHand: null, trucks: [], have: 0, ordered: 0, others: 0, toGet: 0, supplierId: null, supplierName: null };
    const it = byId.get(r.itemId);
    const riding = trucks.map((t) => ({ locationId: t.id, name: t.name, onHand: r2(t.stock.find((x) => x.itemId === r.itemId)?.onHand ?? 0) })).filter((t) => t.onHand > 0);
    const have = r2(Math.min(r.quantity, heldOf({ onHand: r.onHand, trucks: riding })));
    const ordered = r2(onOrder.get(r.itemId) ?? 0);
    return {
      name: r.name, unit: r.unit, quantity: r.quantity, itemId: r.itemId, kind: r.perJob ? ("perJob" as const) : ("stock" as const),
      onHand: r.onHand, trucks: riding, have, ordered, others: r2(others.get(r.itemId) ?? 0), toGet: r2(Math.max(0, r.quantity - have - ordered)),
      supplierId: it?.supplierId ?? null, supplierName: it?.supplierName ?? null,
    };
  });
}

/**
 * Where a covered line's part is, as its pill says it: the shelf when the shelf covers the line by itself, else the
 * one truck that does, else the places together.
 */
export function coveredWords(l: PartLine): string {
  const shop = Math.max(0, l.onHand ?? 0);
  if (shop >= l.quantity) return `On the shelf · ${shop} there`;
  const one = l.trucks.find((t) => t.onHand >= l.quantity);
  if (one) return `On ${one.name} · ${one.onHand} there`;
  return [shop > 0 ? `${shop} on the shelf` : null, ...l.trucks.map((t) => `${t.onHand} on ${t.name}`)].filter(Boolean).join(" · ");
}

/** A line the company covers only in part: "1 of 2 on the shelf", "1 of 2 on Truck 1", or "Not on the shelf". */
export function partlyWords(l: PartLine): string {
  if (!(l.have > 0)) return "Not on the shelf";
  const shop = Math.max(0, l.onHand ?? 0);
  if (!l.trucks.length) return `${l.have} of ${l.quantity} on the shelf`;
  if (shop <= 0 && l.trucks.length === 1) return `${l.have} of ${l.quantity} on ${l.trucks[0].name}`;
  return `${l.have} of ${l.quantity} · ${[shop > 0 ? `${shop} on the shelf` : null, ...l.trucks.map((t) => `${t.onHand} on ${t.name}`)].filter(Boolean).join(" · ")}`;
}

export type PartsSummary = {
  /** Every part line of the job. */
  lines: number;
  /** Lines the shelf and the trucks cover whole. */
  ready: number;
  /** Of those, the lines the shelf alone does not cover: a truck carries the part. 0 for a company with no truck. */
  onTruck: number;
  /** Lines with something still to get that is not on its way. */
  toGet: number;
  /** Lines that wait for an order sent for this job. */
  onOrder: number;
  /** Lines the stock list does not have. */
  untracked: number;
  /** Lines the shelf covers for this job while other sold jobs need more of that part than is left. */
  contended: number;
};

export function partsSummary(lines: readonly PartLine[]): PartsSummary {
  const tracked = lines.filter((l) => l.kind !== "untracked");
  return {
    lines: lines.length,
    ready: tracked.filter((l) => l.have >= l.quantity).length,
    onTruck: tracked.filter((l) => l.have >= l.quantity && Math.max(0, l.onHand ?? 0) < l.quantity).length,
    toGet: tracked.filter((l) => l.toGet > 0).length,
    onOrder: tracked.filter((l) => l.have < l.quantity && l.ordered > 0).length,
    untracked: lines.length - tracked.length,
    contended: tracked.filter(isContended).length,
  };
}

/** A job waits for parts while something is still to get or on its way. A part the stock list does not have never
 *  makes a job "wait": there is nothing to tell. */
export const waitsForParts = (s: PartsSummary): boolean => s.toGet > 0 || s.onOrder > 0;

const parts = (n: number) => `${n} part${n === 1 ? "" : "s"}`;

/** The card's one line, before the parts are taken for the job. */
export function partsWords(s: PartsSummary): string {
  if (!s.lines) return "This job's proposal has no parts on it.";
  const tracked = s.lines - s.untracked;
  if (!tracked) return `${s.lines === 1 ? "This part is" : `These ${parts(s.lines)} are`} not on your stock list, so JobFlex cannot check the shelf.`;
  // A part a truck carries is "on hand", not "on the shelf": the card says which, and stays as it was with no truck.
  const held = s.onTruck ? "on hand" : "on the shelf";
  const off = `${s.contended ? ` ${s.contended === 1 ? `One part ${held} is` : `${s.contended} parts ${held} are`} also needed by other sold jobs.` : ""}${s.untracked ? ` ${parts(s.untracked)} ${s.untracked === 1 ? "is" : "are"} not on your stock list.` : ""}`;
  const where = !s.onTruck ? "on the shelf" : s.onTruck === s.ready ? (s.ready === 1 ? "on a truck" : "on your trucks") : `on hand (${s.ready - s.onTruck} on the shelf, ${s.onTruck} on a truck)`;
  if (s.ready === tracked) return `${tracked === 1 ? "The part is" : `All ${parts(tracked)} are`} ${where}.${off}`;
  const said = [`${s.ready} of ${parts(tracked)} ${s.onTruck ? "on hand" : "on the shelf"}`, s.toGet ? `${s.toGet} to get` : null, s.onOrder ? `${s.onOrder} on order` : null].filter(Boolean).join(" · ");
  return `${said}.${off}`;
}

/** The short words the HVAC home shows beside a job that waits: "2 to get · 1 on order". */
export function waitWords(s: PartsSummary): string {
  return [s.toGet ? `${s.toGet} to get` : null, s.onOrder ? `${s.onOrder} on order` : null].filter(Boolean).join(" · ");
}

/**
 * Where a job's parts stand, for the job file's strip and its "what now" card (lib/hvac/jobFile). Nothing to say —
 * null — when the company keeps no stock list, the job does not draw on it, or the list knows none of the job's
 * parts: JobFlex cannot tell where such a part is, so it does not pretend to wait for it.
 */
export function partsFact(p: { stockItems: number; linked: boolean; takenAt: string | null; lines: readonly PartLine[] } | null | undefined): PartsFact {
  if (!p || !p.stockItems || !p.linked) return null;
  if (p.takenAt) return { state: "taken", toGet: 0, onOrder: 0, words: "" };
  const s = partsSummary(p.lines);
  if (s.lines - s.untracked <= 0) return null;
  return waitsForParts(s) ? { state: "waiting", toGet: s.toGet, onOrder: s.onOrder, words: waitWords(s) } : { state: "ready", toGet: 0, onOrder: 0, words: "", ...(s.onTruck ? { onTruck: true } : {}) };
}

export type OrderGroup = {
  supplierId: string;
  supplierName: string;
  canEmail: boolean;
  /** The main supplier of at least one of its parts. False = it sells these parts as another supplier only. */
  main: boolean;
  /** `sku` and `cost` are THIS supplier's own for the part (lib/inventorySuppliers); null = not known. */
  lines: Array<{ itemId: string; name: string; unit: string; quantity: number; sku: string | null; cost: number | null }>;
  /** What the order comes to at this supplier's prices; null when one of them is not known. */
  total: number | null;
};

/**
 * What can be ordered by email now: the lines still to get, by supplier — whole units, never less than one. A part
 * with several suppliers is offered by each of them: its main supplier's group, and the group of every other
 * supplier that sells it (the main suppliers' groups first). Ordering a part from one of them puts it on order, and
 * it is then offered by no one. A line whose part has no supplier at all cannot be ordered here; its name comes
 * back in `noSupplier`.
 */
export function orderGroups(lines: readonly PartLine[], suppliers: ReadonlyArray<{ id: string; name: string; hasEmail: boolean }>): { groups: OrderGroup[]; noSupplier: string[] } {
  const known = new Map(suppliers.map((s) => [s.id, s]));
  const groups = new Map<string, OrderGroup>();
  const noSupplier: string[] = [];
  for (const l of lines) {
    if (!l.itemId || !(l.toGet > 0)) continue;
    // A line read without its offers has its main supplier alone, as before several suppliers.
    const main = l.supplierId ? known.get(l.supplierId) : undefined;
    const offers: Array<Pick<PartOffer, "supplierId" | "supplierName" | "canEmail" | "main" | "sku" | "cost">> = l.offers?.length
      ? l.offers
      : main ? [{ supplierId: main.id, supplierName: main.name, canEmail: main.hasEmail, main: true, sku: null, cost: null }] : [];
    if (!offers.length) { noSupplier.push(l.name); continue; }
    const quantity = Math.max(1, Math.ceil(l.toGet - 1e-9));
    for (const o of offers) {
      const g = groups.get(o.supplierId) ?? { supplierId: o.supplierId, supplierName: o.supplierName, canEmail: o.canEmail, main: false, lines: [], total: 0 };
      g.main = g.main || o.main;
      g.lines.push({ itemId: l.itemId, name: l.name, unit: l.unit, quantity, sku: o.sku, cost: o.cost });
      g.total = g.total == null || o.cost == null ? null : r2(g.total + o.cost * quantity);
      groups.set(o.supplierId, g);
    }
  }
  return { groups: [...groups.values()].sort((a, b) => Number(b.main) - Number(a.main) || a.supplierName.localeCompare(b.supplierName)), noSupplier };
}

/**
 * What "Take from stock" will do, for the question asked before it: how many lines leave for the job and how many
 * stay open. With a truck named, each line is the truck's first and the shelf's for the rest (lib/inventoryTrucks
 * takeSplit — the rule the action applies); with none it is the shelf alone, as before trucks.
 */
export function takePreview(lines: readonly PartLine[], locationId: string | null = null): { take: number; left: number; /** Lines the truck gives something of. */ fromTruck: number; /** Lines the shelf gives something of. */ fromShop: number } {
  let take = 0, left = 0, fromTruck = 0, fromShop = 0;
  for (const l of lines) {
    if (l.kind === "untracked") continue;
    const s = takeSplit(l.quantity, locationId ? (l.trucks.find((t) => t.locationId === locationId)?.onHand ?? 0) : 0, l.onHand ?? 0);
    if (s.fromTruck + s.fromShop > 0) take++;
    if (s.fromTruck > 0) fromTruck++;
    if (s.fromShop > 0) fromShop++;
    if (s.short > 0) left++;
  }
  return { take, left, fromTruck, fromShop };
}

export type TakeSource = { /** The truck; null = the shop's shelf alone. */ id: string | null; name: string; take: number; left: number; fromTruck: number; fromShop: number };

/**
 * Where this job's parts can be taken from: the shop's shelf, and each truck that carries one of them. One entry —
 * the shelf — for a company with no truck, so its card asks nothing new.
 */
export function takeSources(lines: readonly PartLine[]): TakeSource[] {
  const trucks = new Map<string, string>();
  for (const l of lines) for (const t of l.trucks) trucks.set(t.locationId, t.name);
  return [{ id: null, name: "The shop", ...takePreview(lines) }, ...[...trucks].map(([id, name]) => ({ id, name, ...takePreview(lines, id) }))];
}

/** The place that leaves the fewest lines open — the shop's shelf on a tie, so nothing changes without a reason. */
export function bestSource(sources: readonly TakeSource[]): TakeSource | null {
  return sources.reduce<TakeSource | null>((best, s) => (!best || s.left < best.left ? s : best), null);
}
