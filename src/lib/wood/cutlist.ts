// WOOD STUDIO · THE CUT LIST AND THE BOARDS (2026-11-20). Every part (./geometry), at its length as cut — tenons
// included (./joinery) — is first cut a little over size from the rough board (the shop's length and width
// allowances), and milled down from a thicker board (the milling allowance). Then the parts are laid out on real
// boards: the shop's own boards first (./inventory — only those not set aside for another project, around their
// defects, past the checked ends), then boards to buy, cheapest first.
//
// The layout is a guillotine one, the way a shop cuts: crosscut a section off the board, rip the section into
// strips, crosscut a strip again — never a rotation (the grain always runs along the board), the saw's kerf between
// every two cuts. Deterministic: the same parts and the same boards always give the same layout.
//
// "Verified" only when every board is the shop's own and was measured; a board to buy is a typical one (yards sell
// random widths), so that layout is approximate and says so. Pure.

import type { Model, Part } from "./geometry";
import { cutLengthsWithJoints, type Joint } from "./joinery";
import type { ShopProfile } from "./machines";
import { freeQty, itemCostEach, itemWords, usableThick, type Defect, type Inventory, type StockItem } from "./inventory";
import { boardFeet, fmtIn, quarterFor, quarterLabel, roundTo } from "./units";
import { refPricePerBf, speciesName } from "./species";

export type Piece = {
  id: string;
  label: string;
  partId: string;
  name: string;
  species: string;
  material: "wood" | "plywood";
  finalT: number;
  finalW: number;
  finalL: number;
  cutW: number;
  cutL: number;
  /** The rough stock it is planned from when it is bought ("8/4"); null when it cannot be milled from one board (laminate). */
  quarter: string | null;
  roughT: number;
  fromSlab: boolean;
  layer: string | null;
};

export type Placed = { pieceId: string; label: string; x: number; y: number; l: number; w: number };
export type Offcut = { t: number; w: number; l: number };

export type BoardPlan = {
  id: string;
  source: "stock" | "buy";
  stockId: string | null;
  species: string;
  kind: "lumber" | "slab" | "plywood";
  t: number;
  w: number;
  l: number;
  label: string;
  placed: Placed[];
  defects: Defect[];
  endTrim: number;
  usedBf: number;
  boardBf: number;
  /** Offcuts big enough to keep (they go back to the inventory) and what the job is charged for: the rest. */
  keptBf: number;
  chargedBf: number;
  wastePct: number;
  offcuts: Offcut[];
  /** What the job carries for this board (the part used or wasted); `fullCost` what the whole board costs at the yard. */
  cost: number | null;
  fullCost: number | null;
  costFrom: "inventory" | "reference" | "none";
  costNote: string;
  measured: boolean;
};

export type BuyLine = { species: string; what: string; quarter: string; boards: number; bf: number; cost: number | null; pay: number | null; costFrom: "reference" | "none"; note: string };

export type CutPlan = {
  pieces: Piece[];
  boards: BoardPlan[];
  unplaced: Array<{ piece: Piece; why: string }>;
  buy: BuyLine[];
  fromStockBf: number;
  buyBf: number;
  partsBf: number;
  /** Board feet the job carries: the boards it uses, less the offcuts kept. */
  chargedBf: number;
  wastePct: number;
  cost: number;
  /** Every board has a price (the shop's, or the reference list's). */
  costComplete: boolean;
  verified: boolean;
  assumptions: string[];
};

/** The lengths rough hardwood is commonly stocked in. */
export const STOCK_LENGTHS_IN = [72, 96, 120, 144, 168, 192];
/** A bought board's width when the parts are narrower: yards sell random widths, this is the planning width. */
export const BUY_WIDTH_IN = 7;

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** The pieces to cut, one per part instance (and per layer of a laminated part). */
export function piecesOf(model: Model, joints: readonly Joint[], shop: ShopProfile): Piece[] {
  const lens = cutLengthsWithJoints(model, joints);
  const s = shop.setup;
  const out: Piece[] = [];
  let letter = 0;
  for (const p of model.parts) {
    if (p.bought || p.drawOnly || (p.material !== "wood" && p.material !== "plywood")) continue;
    const L = lens.get(p.id) ?? p.l;
    const label = LETTERS[letter % 26] + (letter >= 26 ? String(Math.floor(letter / 26)) : "");
    letter++;
    const layers = p.lam?.layers ?? 1;
    const layerT = p.lam?.layerT ?? p.t;
    // a cutting board strip may be cut either way up: the thinner side is the board's thickness
    const swap = p.role === "strip" && p.w < p.t;
    const finalT = swap ? p.w : layerT;
    const finalW = swap ? p.t : p.w;
    let n = 0;
    for (let i = 0; i < p.qty; i++) {
      for (let k = 0; k < layers; k++) {
        n++;
        const ply = p.material === "plywood";
        const q = ply ? null : quarterFor(finalT, s.millingAllowanceIn);
        out.push({
          id: `${label}${n}`,
          label: `${label}${n}`,
          partId: p.id,
          name: p.name,
          species: p.species,
          material: ply ? "plywood" : "wood",
          finalT: roundTo(finalT, 4),
          finalW: roundTo(finalW, 4),
          finalL: roundTo(L, 4),
          cutW: roundTo(finalW + (ply || p.fromSlab ? 0 : s.widthAllowanceIn), 4),
          cutL: roundTo(L + (ply ? 0 : s.lengthAllowanceIn), 4),
          quarter: ply ? null : q?.label ?? null,
          roughT: ply ? finalT : q?.roughIn ?? finalT + s.millingAllowanceIn,
          fromSlab: !!p.fromSlab,
          layer: layers > 1 ? `layer ${k + 1} of ${layers}` : null,
        });
      }
    }
  }
  return out;
}

type Seg = { from: number; to: number };

function segments(l: number, endTrim: number, defects: readonly Defect[], kerf: number): Seg[] {
  let segs: Seg[] = [{ from: endTrim, to: l - endTrim }];
  for (const d of [...defects].sort((a, b) => a.fromIn - b.fromIn)) {
    const next: Seg[] = [];
    for (const s of segs) {
      if (d.toIn <= s.from || d.fromIn >= s.to) {
        next.push(s);
        continue;
      }
      if (d.fromIn - kerf > s.from) next.push({ from: s.from, to: d.fromIn - kerf });
      if (d.toIn + kerf < s.to) next.push({ from: d.toIn + kerf, to: s.to });
    }
    segs = next;
  }
  return segs.filter((s) => s.to - s.from > 1);
}

/** Lays as many pieces as fit on one board; returns what it placed and its offcuts. Mutates `left`. */
function packBoard(w: number, l: number, endTrim: number, defects: readonly Defect[], kerf: number, left: Piece[]): { placed: Placed[]; offcuts: Array<{ w: number; l: number }> } {
  const placed: Placed[] = [];
  const offcuts: Array<{ w: number; l: number }> = [];
  for (const seg of segments(l, endTrim, defects, kerf)) {
    let x = seg.from;
    for (;;) {
      const head = left.findIndex((p) => p.cutL <= seg.to - x + 1e-6 && p.cutW <= w + 1e-6);
      if (head < 0) break;
      const secL = left[head].cutL;
      let y = 0;
      for (;;) {
        const ci = left.findIndex((p) => p.cutL <= secL + 1e-6 && p.cutW <= w - y + 1e-6);
        if (ci < 0) break;
        const p = left.splice(ci, 1)[0];
        placed.push({ pieceId: p.id, label: p.label, x, y, l: p.cutL, w: p.cutW });
        let cx = x + p.cutL + kerf;
        for (;;) {
          const k = left.findIndex((q) => q.cutW <= p.cutW + 1e-6 && q.cutL <= x + secL - cx + 1e-6);
          if (k < 0) break;
          const q = left.splice(k, 1)[0];
          placed.push({ pieceId: q.id, label: q.label, x: cx, y, l: q.cutL, w: q.cutW });
          cx += q.cutL + kerf;
        }
        y += p.cutW + kerf;
      }
      if (w - y >= 1.5 && secL >= 12) offcuts.push({ w: roundTo(w - y, 3), l: roundTo(secL, 3) });
      x += secL + kerf;
    }
    if (seg.to - x >= 12) offcuts.push({ w, l: roundTo(seg.to - x, 3) });
  }
  return { placed, offcuts };
}

function stdLength(need: number): number {
  return STOCK_LENGTHS_IN.find((x) => x >= need - 1e-6) ?? Math.ceil(need / 12) * 12;
}

/** A piece may come from this board: same wood, thick enough, and not so thick that most of it is planed away. */
function suits(item: StockItem, p: Piece, milling: number): boolean {
  if (item.species !== p.species) return false;
  if (p.material === "plywood") return item.kind === "plywood" && Math.abs(item.t - p.finalT) < 0.04;
  if (item.kind === "plywood") return false;
  if (p.fromSlab !== (item.kind === "slab")) return false;
  const usable = usableThick(item, item.kind === "slab" ? Math.max(milling, 0.5) : milling);
  return usable + 1e-6 >= p.finalT && (usable - p.finalT <= 0.55 || item.kind === "slab");
}

export function planCuts(model: Model, joints: readonly Joint[], shop: ShopProfile, inv: Inventory | null, projectId: string | null): CutPlan {
  const s = shop.setup;
  const kerf = s.kerfIn;
  const pieces = piecesOf(model, joints, shop);
  const left = [...pieces].sort((a, b) => b.cutL - a.cutL || b.cutW - a.cutW);
  const boards: BoardPlan[] = [];
  const unplaced: CutPlan["unplaced"] = [];
  const used = new Map<string, number>();
  let n = 0;

  const open = (item: StockItem | null, buy: { species: string; t: number; w: number; l: number; kind: BoardPlan["kind"] } | null, group: Piece[]): BoardPlan | null => {
    const w = item ? item.w : buy!.w;
    const l = item ? item.l : buy!.l;
    const t = item ? item.t : buy!.t;
    const kind: BoardPlan["kind"] = item ? (item.kind === "offcut" ? "lumber" : item.kind) : buy!.kind;
    const trim = kind === "plywood" ? 0 : item?.kind === "offcut" ? 0 : s.endTrimIn;
    const pool = group;
    const { placed, offcuts } = packBoard(w, l, trim, item?.defects ?? [], kerf, pool);
    if (!placed.length) return null;
    const species = item ? item.species : buy!.species;
    const boardBf = kind === "plywood" ? (w * l) / 144 : boardFeet(t, w, l);
    const usedBf = placed.reduce((a, p) => a + (kind === "plywood" ? (p.w * p.l) / 144 : boardFeet(t, p.w, p.l)), 0);
    // offcuts worth keeping go back on the rack: the job carries only what it uses or wastes
    const keptBf = kind === "plywood" ? 0 : Math.min(boardBf - usedBf, offcuts.reduce((a, o) => a + boardFeet(t, o.w, o.l), 0));
    const chargedBf = kind === "plywood" ? usedBf : boardBf - keptBf;
    const share = boardBf > 0 ? chargedBf / boardBf : 1;
    let cost: number | null = null;
    let fullCost: number | null = null;
    let costFrom: BoardPlan["costFrom"] = "none";
    let costNote = "";
    if (item) {
      const each = itemCostEach(item);
      if (each !== null) {
        fullCost = each;
        cost = roundTo(each * share, 2);
        costFrom = "inventory";
        costNote = kind === "plywood" ? "Your price for the sheet, shared by the part of it used." : "What you paid for the board, less the offcuts that go back on the rack.";
      } else {
        const ref = refPricePerBf(species, t);
        if (ref && kind === "lumber") {
          fullCost = roundTo(ref.price * boardBf, 2);
          cost = roundTo(ref.price * chargedBf, 2);
          costFrom = "reference";
          costNote = `No price on your board: the reference list's ${ref.thickness} price, less the offcuts kept.`;
        }
      }
    } else if (kind === "lumber") {
      const ref = refPricePerBf(species, t);
      if (ref) {
        fullCost = roundTo(ref.price * boardBf, 2);
        cost = roundTo(ref.price * chargedBf, 2);
        costFrom = "reference";
        costNote = `Reference price ${ref.thickness}, $${ref.price.toFixed(2)} a board foot${ref.note ? ` (${ref.note})` : ""}; the offcuts kept are not charged to this job.`;
      }
    }
    const b: BoardPlan = {
      id: `B${++n}`,
      source: item ? "stock" : "buy",
      stockId: item?.id ?? null,
      species,
      kind,
      t, w, l,
      label: item ? `${itemWords(item)}${item.location ? ` · ${item.location}` : ""}` : kind === "plywood" ? `Sheet ${fmtIn(t)} × ${roundTo(w / 12, 2)} × ${roundTo(l / 12, 2)} ft` : `${quarterLabel(t)} × ${roundTo(w, 2)} in. × ${roundTo(l / 12, 1)} ft`,
      placed,
      defects: item?.defects ?? [],
      endTrim: trim,
      usedBf: roundTo(usedBf, 2),
      boardBf: roundTo(boardBf, 2),
      keptBf: roundTo(keptBf, 2),
      chargedBf: roundTo(chargedBf, 2),
      wastePct: chargedBf ? roundTo(1 - usedBf / chargedBf, 4) : 0,
      offcuts: offcuts.map((o) => ({ t, w: o.w, l: o.l })),
      cost, fullCost, costFrom, costNote,
      measured: item ? item.measured : false,
    };
    boards.push(b);
    return b;
  };

  // ── 1. The shop's own stock, longest piece first, the smallest board that takes it
  const stock = (inv?.items ?? []).filter((i) => freeQty(i, projectId) > 0);
  for (;;) {
    const p = left.find((x) => stock.some((i) => suits(i, x, s.millingAllowanceIn) && (used.get(i.id) ?? 0) < freeQty(i, projectId) && i.w + 1e-6 >= x.cutW && segments(i.l, i.kind === "offcut" ? 0 : s.endTrimIn, i.defects, kerf).some((g) => g.to - g.from + 1e-6 >= x.cutL)));
    if (!p) break;
    const cands = stock
      .filter((i) => suits(i, p, s.millingAllowanceIn) && (used.get(i.id) ?? 0) < freeQty(i, projectId) && i.w + 1e-6 >= p.cutW)
      .sort((a, b) => a.t * a.w * a.l - b.t * b.w * b.l);
    let opened = false;
    for (const item of cands) {
      const group = left.filter((x) => suits(item, x, s.millingAllowanceIn));
      const before = group.length;
      const b = open(item, null, group);
      if (b) {
        used.set(item.id, (used.get(item.id) ?? 0) + 1);
        const placedIds = new Set(b.placed.map((q) => q.pieceId));
        for (let i = left.length - 1; i >= 0; i--) if (placedIds.has(left[i].id)) left.splice(i, 1);
        opened = before > group.length;
        break;
      }
    }
    if (!opened) break;
  }

  // ── 2. What is left is bought: grouped by wood and rough thickness
  const slabsLeft = left.filter((p) => p.fromSlab);
  for (const p of slabsLeft) {
    unplaced.push({ piece: p, why: `No ${speciesName(p.species).toLowerCase()} slab in your inventory at least ${fmtIn(p.finalT + 0.5)} thick, ${fmtIn(p.cutW)} wide and ${fmtIn(p.cutL + 2 * s.endTrimIn)} long: buy one (slabs are priced by the piece — add it under Extras).` });
  }
  const toBuy = left.filter((p) => !p.fromSlab);
  const groups = new Map<string, Piece[]>();
  for (const p of toBuy) {
    if (p.material === "wood" && !p.quarter) {
      unplaced.push({ piece: p, why: `${fmtIn(p.finalT)} is thicker than one board can be milled to: glue it up from thinner boards.` });
      continue;
    }
    const k = `${p.species}|${p.material}|${p.quarter ?? p.finalT}`;
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  for (const [, group] of groups) {
    const g = [...group];
    while (g.length) {
      const p = g[0];
      const ply = p.material === "plywood";
      const w = ply ? 48 : Math.max(BUY_WIDTH_IN, Math.ceil(p.cutW));
      const l = ply ? 96 : stdLength(p.cutL + 2 * s.endTrimIn);
      const b = open(null, { species: p.species, t: ply ? p.finalT : p.roughT, w, l, kind: ply ? "plywood" : "lumber" }, g);
      if (!b) {
        unplaced.push({ piece: g.shift()!, why: "Does not fit on a stock board." });
      }
    }
  }

  // ── 3. The totals and the buy list
  const buy = new Map<string, BuyLine>();
  for (const b of boards.filter((x) => x.source === "buy")) {
    const k = `${b.species}|${b.kind}|${b.t}`;
    const q = b.kind === "plywood" ? `${fmtIn(b.t)} plywood` : quarterLabel(b.t);
    const now = buy.get(k) ?? { species: b.species, what: b.kind === "plywood" ? `${speciesName(b.species)} plywood, ${fmtIn(b.t)}` : `${speciesName(b.species)}, ${q}`, quarter: q, boards: 0, bf: 0, cost: 0, pay: 0, costFrom: "reference" as const, note: "" };
    now.boards += 1;
    now.bf = roundTo(now.bf + b.boardBf, 2);
    if (b.cost === null) now.costFrom = "none";
    now.cost = b.cost === null || now.cost === null ? null : roundTo(now.cost + b.cost, 2);
    now.pay = b.fullCost === null || now.pay === null ? null : roundTo(now.pay + b.fullCost, 2);
    now.note = b.kind === "plywood" ? "Sheet goods: priced for the share of the sheet used." : `Boards of about ${BUY_WIDTH_IN} in. wide, ${[...new Set(boards.filter((x) => x.source === "buy" && x.species === b.species && x.t === b.t).map((x) => `${roundTo(x.l / 12, 1)} ft`))].join(", ")} long.`;
    buy.set(k, now);
  }
  const fromStockBf = roundTo(boards.filter((b) => b.source === "stock" && b.kind !== "plywood").reduce((a, b) => a + b.boardBf, 0), 2);
  const buyBf = roundTo(boards.filter((b) => b.source === "buy" && b.kind !== "plywood").reduce((a, b) => a + b.boardBf, 0), 2);
  const partsBf = roundTo(pieces.filter((p) => p.material === "wood").reduce((a, p) => a + boardFeet(p.finalT, p.finalW, p.finalL), 0), 2);
  const usedBf = boards.reduce((a, b) => a + (b.kind === "plywood" ? 0 : b.usedBf), 0);
  const allBf = boards.reduce((a, b) => a + (b.kind === "plywood" ? 0 : b.chargedBf), 0);
  const cost = roundTo(boards.reduce((a, b) => a + (b.cost ?? 0), 0), 2);
  const costComplete = boards.every((b) => b.cost !== null) && !unplaced.length;
  const verified = boards.length > 0 && boards.every((b) => b.source === "stock" && b.measured) && !unplaced.length;
  const assumptions = [
    `Saw kerf ${fmtIn(kerf)}; parts first cut ${fmtIn(s.lengthAllowanceIn)} long and ${fmtIn(s.widthAllowanceIn)} wide over size; ${fmtIn(s.millingAllowanceIn)} of thickness taken off rough boards to flatten them; ${fmtIn(s.endTrimIn)} cut off each end of a rough board for checks.`,
    boards.some((b) => b.source === "buy") ? `Boards to buy are planned ${BUY_WIDTH_IN} in. wide in standard lengths: the real boards will differ, so their layout is a plan, not a cut map.` : "",
    boards.some((b) => b.keptBf > 0) ? "Offcuts at least 12 in. long and 1 1/2 in. wide go back on the rack: the job carries only the wood it uses or wastes." : "",
    boards.some((b) => b.source === "stock" && !b.measured) ? "Some of your boards' sizes are not marked as measured: their layout is approximate until they are." : "",
  ].filter(Boolean);
  return { pieces, boards, unplaced, buy: [...buy.values()], fromStockBf, buyBf, partsBf, chargedBf: roundTo(allBf, 2), wastePct: allBf ? roundTo(1 - usedBf / allBf, 4) : 0, cost, costComplete, verified, assumptions };
}

/** The cut list as rows: one per part, its pieces together. */
export function cutRows(plan: CutPlan, model: Model): Array<{ label: string; name: string; species: string; qty: number; t: number; w: number; l: number; cutW: number; cutL: number; quarter: string | null; note: string; part: Part | undefined }> {
  const by = new Map<string, Piece[]>();
  for (const p of plan.pieces) by.set(p.partId, [...(by.get(p.partId) ?? []), p]);
  return [...by.entries()].map(([partId, ps]) => {
    const p = ps[0];
    const part = model.parts.find((x) => x.id === partId);
    const lam = part?.lam ? `glued up from ${part.lam.layers} layers` : "";
    return { label: p.label.replace(/\d+$/, ""), name: p.name, species: p.species, qty: ps.length, t: p.finalT, w: p.finalW, l: p.finalL, cutW: p.cutW, cutL: p.cutL, quarter: p.quarter, note: [lam, part?.note ?? ""].filter(Boolean).join(" · "), part };
  });
}
