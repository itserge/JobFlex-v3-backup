// WOOD STUDIO · MY WOOD INVENTORY (2026-11-20). The boards, slabs, sheets and offcuts the shop has on its racks: their
// wood, size, how many, what they cost, where they are, their defects, and whether their size was really measured.
// A size that was only estimated (from a photo, by eye) is kept but marked: the cut list will lay parts out on it and
// call the layout approximate until the board is measured. Boards are set aside for a project (reserved) and taken
// out when it is built; what is left over comes back as offcuts. Pure.

import { cleanSpeciesId } from "./design";
import type { Sawn } from "./movement";
import { boardFeet, quarterLabel, roundTo } from "./units";

export type StockKind = "lumber" | "slab" | "plywood" | "offcut";
export type Defect = { fromIn: number; toIn: number; note: string };
export type Cost = { amount: number; per: "bf" | "piece" | "sheet" };

export type StockItem = {
  id: string;
  kind: StockKind;
  species: string;
  /** Thickness as it is now: rough (4/4 = 1 in.) or surfaced. */
  t: number;
  surfaced: boolean;
  w: number;
  l: number;
  qty: number;
  sawn: Sawn | null;
  mcPct: number | null;
  cost: Cost | null;
  supplier: string;
  location: string;
  defects: Defect[];
  measured: boolean;
  note: string;
  /** Set aside for projects (how many of `qty`). */
  reserved: Array<{ projectId: string; title: string; qty: number }>;
  fromProject: string | null;
  addedAt: string;
};

export type Inventory = { v: 1; items: StockItem[]; updatedAt: string | null };

export function emptyInventory(): Inventory {
  return { v: 1, items: [], updatedAt: null };
}

const num = (v: unknown, lo: number, hi: number): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) && n >= lo && n <= hi ? n : null;
};
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export function cleanItem(raw: unknown): StockItem | null {
  const o = raw as Partial<StockItem> | null;
  if (!o || typeof o !== "object") return null;
  const species = cleanSpeciesId(o.species, "");
  const t = num(o.t, 0.1, 12);
  const w = num(o.w, 0.25, 96);
  const l = num(o.l, 1, 600);
  if (!species || t === null || w === null || l === null) return null;
  const kind = (["lumber", "slab", "plywood", "offcut"] as const).includes(o.kind as StockKind) ? (o.kind as StockKind) : "lumber";
  const c = o.cost as Partial<Cost> | null | undefined;
  const amount = c ? num(c.amount, 0, 100000) : null;
  const defects = (Array.isArray(o.defects) ? o.defects : [])
    .map((d): Defect | null => {
      const x = d as Partial<Defect> | null;
      const a = num(x?.fromIn, 0, l);
      const b = num(x?.toIn, 0, l);
      return a !== null && b !== null && b > a ? { fromIn: a, toIn: b, note: str(x?.note, 80) } : null;
    })
    .filter((d): d is Defect => d !== null)
    .slice(0, 12);
  const qty = Math.round(num(o.qty, 0, 999) ?? 1);
  const reserved = (Array.isArray(o.reserved) ? o.reserved : [])
    .map((r) => {
      const x = r as Partial<StockItem["reserved"][number]> | null;
      const q = Math.round(num(x?.qty, 0, 999) ?? 0);
      const pid = str(x?.projectId, 60);
      return pid && q > 0 ? { projectId: pid, title: str(x?.title, 80), qty: q } : null;
    })
    .filter((r): r is StockItem["reserved"][number] => r !== null);
  return {
    id: str(o.id, 40) || `s${Math.random().toString(36).slice(2, 10)}`,
    kind,
    species,
    t,
    surfaced: o.surfaced === true,
    w,
    l,
    qty,
    sawn: (["flat", "quarter", "rift", "mixed"] as const).includes(o.sawn as Sawn) ? (o.sawn as Sawn) : null,
    mcPct: num(o.mcPct, 0, 60),
    cost: amount !== null && c && (c.per === "bf" || c.per === "piece" || c.per === "sheet") ? { amount, per: c.per } : null,
    supplier: str(o.supplier, 80),
    location: str(o.location, 80),
    defects,
    measured: o.measured !== false,
    note: str(o.note, 300),
    reserved,
    fromProject: str(o.fromProject, 60) || null,
    addedAt: typeof o.addedAt === "string" ? o.addedAt : new Date(0).toISOString(),
  };
}

export function cleanInventory(raw: unknown): Inventory {
  const o = raw as Partial<Inventory> | null;
  const items = (Array.isArray(o?.items) ? o!.items : []).map(cleanItem).filter((x): x is StockItem => x !== null).slice(0, 600);
  return { v: 1, items, updatedAt: typeof o?.updatedAt === "string" ? o.updatedAt : null };
}

/** How many of an item are free for this project (not set aside for another). */
export function freeQty(item: StockItem, projectId: string | null): number {
  const held = item.reserved.filter((r) => r.projectId !== projectId).reduce((a, r) => a + r.qty, 0);
  return Math.max(0, item.qty - held);
}

/** Board feet of one piece of the item, at its present thickness. */
export function itemBf(item: StockItem): number {
  return boardFeet(item.t, item.w, item.l);
}

/** What one piece of it cost, when known. */
export function itemCostEach(item: StockItem): number | null {
  if (!item.cost) return null;
  if (item.cost.per === "bf") return roundTo(item.cost.amount * itemBf(item), 2);
  return item.cost.amount;
}

export function itemWords(item: StockItem): string {
  const th = item.surfaced ? `${roundTo(item.t, 3)} in. surfaced` : quarterLabel(item.t);
  return `${th} × ${roundTo(item.w, 2)} in. × ${roundTo(item.l, 1)} in.`;
}

/** The thickness a part can be milled to from this item. */
export function usableThick(item: StockItem, millingIn: number): number {
  if (item.kind === "plywood") return item.t;
  return item.surfaced ? item.t - 0.0625 : item.t - millingIn;
}
