// THE PARTS OF ONE HVAC JOB, AGAINST THE COMPANY'S STOCK (2026-12-10; the HVAC workspace, part 3 — piece 1).
//
// Nothing here is new machinery. The stock list, the pick list, the purchase order and "loaded" are the
// inventory's own (lib/inventory, actions/inventory). This module only says, for ONE job, what its lines mean and
// what is left to do — the words the job file's Parts card shows and the HVAC home's "waiting for parts" list
// repeats, so the two cannot disagree. Pure: no database, no clock.

import { stockKey, type PickRow, type StockLine } from "@/lib/inventory";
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
  /** On the shelf now; null when the part is not on the stock list. */
  onHand: number | null;
  /** How many of the needed ones the shelf can give this job now. */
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

/** A part the shelf covers for this job, and that other sold jobs need more of than is left. */
export const isContended = (l: PartLine): boolean => l.kind !== "untracked" && l.have >= l.quantity && l.others > 0 && (l.onHand ?? 0) < l.quantity + l.others;

/** The job's pick list read as the card shows it: what the shelf gives, what is on its way, what is still to get. */
export function partLines(rows: readonly PickRow[], items: ReadonlyArray<{ id: string; supplierId: string | null; supplierName?: string | null }>, orders: readonly PartOrder[], others: ReadonlyMap<string, number> = new Map()): PartLine[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const onOrder = new Map<string, number>();
  for (const o of orders) for (const l of o.lines) if (l.itemId && l.quantity > 0) onOrder.set(l.itemId, (onOrder.get(l.itemId) ?? 0) + l.quantity);
  return rows.map((r) => {
    if (!r.itemId) return { name: r.name, unit: r.unit, quantity: r.quantity, itemId: null, kind: "untracked" as const, onHand: null, have: 0, ordered: 0, others: 0, toGet: 0, supplierId: null, supplierName: null };
    const it = byId.get(r.itemId);
    const have = r2(Math.min(r.quantity, Math.max(0, r.onHand ?? 0)));
    const ordered = r2(onOrder.get(r.itemId) ?? 0);
    return {
      name: r.name, unit: r.unit, quantity: r.quantity, itemId: r.itemId, kind: r.perJob ? ("perJob" as const) : ("stock" as const),
      onHand: r.onHand, have, ordered, others: r2(others.get(r.itemId) ?? 0), toGet: r2(Math.max(0, r.quantity - have - ordered)),
      supplierId: it?.supplierId ?? null, supplierName: it?.supplierName ?? null,
    };
  });
}

export type PartsSummary = {
  /** Every part line of the job. */
  lines: number;
  /** Lines the shelf covers whole. */
  ready: number;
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
  const off = `${s.contended ? ` ${s.contended === 1 ? "One part on the shelf is" : `${s.contended} parts on the shelf are`} also needed by other sold jobs.` : ""}${s.untracked ? ` ${parts(s.untracked)} ${s.untracked === 1 ? "is" : "are"} not on your stock list.` : ""}`;
  if (s.ready === tracked) return `${tracked === 1 ? "The part is" : `All ${parts(tracked)} are`} on the shelf.${off}`;
  const said = [`${s.ready} of ${parts(tracked)} on the shelf`, s.toGet ? `${s.toGet} to get` : null, s.onOrder ? `${s.onOrder} on order` : null].filter(Boolean).join(" · ");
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
  return waitsForParts(s) ? { state: "waiting", toGet: s.toGet, onOrder: s.onOrder, words: waitWords(s) } : { state: "ready", toGet: 0, onOrder: 0, words: "" };
}

export type OrderGroup = { supplierId: string; supplierName: string; canEmail: boolean; lines: Array<{ itemId: string; name: string; unit: string; quantity: number }> };

/**
 * What can be ordered by email now: the lines still to get, by their supplier — whole units, never less than one.
 * A line whose part has no supplier set cannot be ordered here; its name comes back in `noSupplier`.
 */
export function orderGroups(lines: readonly PartLine[], suppliers: ReadonlyArray<{ id: string; name: string; hasEmail: boolean }>): { groups: OrderGroup[]; noSupplier: string[] } {
  const known = new Map(suppliers.map((s) => [s.id, s]));
  const groups = new Map<string, OrderGroup>();
  const noSupplier: string[] = [];
  for (const l of lines) {
    if (!l.itemId || !(l.toGet > 0)) continue;
    const sup = l.supplierId ? known.get(l.supplierId) : undefined;
    if (!sup) { noSupplier.push(l.name); continue; }
    const g = groups.get(sup.id) ?? { supplierId: sup.id, supplierName: sup.name, canEmail: sup.hasEmail, lines: [] };
    g.lines.push({ itemId: l.itemId, name: l.name, unit: l.unit, quantity: Math.max(1, Math.ceil(l.toGet - 1e-9)) });
    groups.set(sup.id, g);
  }
  return { groups: [...groups.values()].sort((a, b) => a.supplierName.localeCompare(b.supplierName)), noSupplier };
}

/** What "Take from stock" will do, for the question asked before it: how many lines leave the shelf, how many stay open. */
export function takePreview(lines: readonly PartLine[]): { take: number; left: number } {
  return { take: lines.filter((l) => l.have > 0).length, left: lines.filter((l) => l.kind !== "untracked" && l.have < l.quantity).length };
}
