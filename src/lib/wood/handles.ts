// WOOD STUDIO · PLAYING WITH THE PIECE IN 3D (2026-11-24). The owner: "on a 3D that I can play around with the design
// with the table, like move parts, and I can bend, I can stretch, add."
//
// Every handle on the 3D is a NUMBER OF THE DESIGN: dragging the top's end handle changes its length, dragging a leg's
// foot outward bends it (it becomes a curved leg), dragging a shelf up moves the shelf — so the cut list, the joints,
// the plan and the price follow the hand, and nothing can be dragged into a shape the plan cannot build. Also the
// "+ Add" menu (a shelf, stretchers, breadboard ends, a juice groove…) and what removing a picked part means. Pure.

import type { Model, Vec3 } from "./geometry";
import { cleanDesign, defaultBoard, type WoodDesign } from "./design";
import { snap } from "./units";

export type HandleKind = "stretch" | "move" | "bend" | "round" | "thick";

export type Handle = {
  id: string;
  /** What dragging it does, in a few words: "Length", "Bend the legs". */
  label: string;
  kind: HandleKind;
  /** Where it is drawn (inches, the model's frame) and the direction it is dragged in (a unit vector). */
  at: Vec3;
  axis: Vec3;
  /** The number now, and how much it changes for each inch the hand moves along the axis. */
  value: number;
  per: number;
  min: number;
  max: number;
  step: number;
  /** Writes the new number into the design. */
  apply: (d: WoodDesign, v: number) => void;
};

const X: Vec3 = [1, 0, 0];
const Y: Vec3 = [0, 1, 0];
const Z: Vec3 = [0, 0, 1];
const norm = (v: Vec3): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** The new value for a drag of `inches` along a handle's axis, from `start`: clamped and snapped. */
export function dragValue(h: Pick<Handle, "per" | "min" | "max" | "step">, start: number, inches: number): number {
  return snap(Math.min(h.max, Math.max(h.min, start + inches * h.per)), h.step);
}

/** The pieces a picked part edits together: every leg is one leg, every apron one apron. */
export function pickGroup(id: string | null): string | null {
  if (!id) return null;
  if (id.startsWith("bb")) return "top";
  if (id.startsWith("strip-") || id === "board") return "board";
  if (id.startsWith("steel-") || id === "hairpin" || id === "hairpin-plate") return "steel";
  if (id === "slab-a" || id === "slab-b" || id === "river" || id === "slab" || id === "wf-top") return "top";
  if (id === "apron-long" || id === "apron-short") return "apron";
  if (id.startsWith("stretcher")) return "stretcher";
  if (id === "shelf" || id === "shelf-rail") return "shelf";
  if (id === "box-side" || id === "box-end" || id === "box-bottom") return "box";
  return id;
}

/** The handles for the picked part — or, with nothing picked, the piece's own size. */
export function handlesFor(d: WoodDesign, model: Model, picked: string | null): Handle[] {
  const g = pickGroup(picked);
  const out: Handle[] = [];
  if (d.kind === "board") {
    const b = d.board;
    const top = model.size.h + 0.05;
    const big = b.use === "counter";
    out.push({ id: "b-len", label: "Length", kind: "stretch", at: [b.lengthIn / 2 + 0.4, top - b.thickIn / 2, 0], axis: X, value: b.lengthIn, per: 2, min: 6, max: big ? 144 : 48, step: 0.25, apply: (x, v) => { x.board.lengthIn = v; } });
    out.push({ id: "b-wid", label: "Width", kind: "stretch", at: [0, top - b.thickIn / 2, b.widthIn / 2 + 0.4], axis: Z, value: b.widthIn, per: 2, min: 4, max: big ? 48 : 30, step: 0.25, apply: (x, v) => { x.board.widthIn = v; } });
    out.push({ id: "b-thick", label: "Thickness", kind: "thick", at: [-b.lengthIn / 2 + 1.5, top + 0.3, -b.widthIn / 2 + 1.5], axis: Y, value: b.thickIn, per: 1, min: 0.5, max: 6, step: 0.125, apply: (x, v) => { x.board.thickIn = v; } });
    if (g === "board") {
      out.push({ id: "b-corner", label: "Round the corners", kind: "round", at: [b.lengthIn / 2 - b.cornerIn * 0.3, top + 0.1, b.widthIn / 2 - b.cornerIn * 0.3], axis: norm([-1, 0, -1]), value: b.cornerIn, per: 1.4, min: 0, max: Math.min(4, Math.min(b.lengthIn, b.widthIn) / 2 - 0.25), step: 0.125, apply: (x, v) => { x.board.cornerIn = v; } });
      if (b.grain !== "face") out.push({ id: "b-strip", label: b.grain === "end" ? "Block size" : "Strip width", kind: "stretch", at: [-b.lengthIn / 2 + 2, top + 0.1, -b.widthIn / 2 + b.stripIn], axis: Z, value: b.stripIn, per: 1, min: 0.5, max: 4, step: 0.125, apply: (x, v) => { x.board.stripIn = v; } });
    }
    return out;
  }
  if (d.kind === "box") {
    const x = d.box;
    out.push({ id: "x-len", label: "Length", kind: "stretch", at: [x.lengthIn / 2 + 0.3, x.heightIn / 2, 0], axis: X, value: x.lengthIn, per: 2, min: 3, max: 48, step: 0.125, apply: (k, v) => { k.box.lengthIn = v; } });
    out.push({ id: "x-wid", label: "Width", kind: "stretch", at: [0, x.heightIn / 2, x.widthIn / 2 + 0.3], axis: Z, value: x.widthIn, per: 2, min: 2, max: 36, step: 0.125, apply: (k, v) => { k.box.widthIn = v; } });
    out.push({ id: "x-hgt", label: "Height", kind: "stretch", at: [0, model.size.h + 0.3, 0], axis: Y, value: x.heightIn, per: 1, min: 1, max: 24, step: 0.125, apply: (k, v) => { k.box.heightIn = v; } });
    return out;
  }
  const t = d.table;
  const L = t.lengthIn;
  const W = t.widthIn;
  const H = t.heightIn;
  const T = t.top.thickIn;
  const round = t.top.shape === "round";
  const size = (): Handle[] => [
    { id: "t-len", label: round ? "Diameter" : "Length", kind: "stretch", at: [L / 2 + 0.6, H - T / 2, 0], axis: X, value: L, per: 2, min: 12, max: 144, step: 0.5, apply: (x, v) => { x.table.lengthIn = v; if (x.table.top.shape === "round") x.table.widthIn = v; } },
    ...(round ? [] : [{ id: "t-wid", label: "Width", kind: "stretch" as const, at: [0, H - T / 2, W / 2 + 0.6] as Vec3, axis: Z, value: W, per: 2, min: 10, max: 60, step: 0.5, apply: (x: WoodDesign, v: number) => { x.table.widthIn = v; } }]),
    { id: "t-hgt", label: "Height", kind: "stretch", at: [0, H + 0.6, 0], axis: Y, value: H, per: 1, min: 12, max: 44, step: 0.25, apply: (x, v) => { x.table.heightIn = v; } },
  ];
  if (!g) return size();
  if (g === "top" || g === "wf-fall") {
    out.push(...size());
    out.push({ id: "t-thick", label: "Top thickness", kind: "thick", at: [-L / 2 + 3, H + 0.3, -W / 2 + 3], axis: Y, value: T, per: 1, min: 0.5, max: 4, step: 0.125, apply: (x, v) => { x.table.top.thickIn = v; } });
    if (t.top.kind === "boards" && (t.top.shape === "rect" || t.top.shape === "rounded") && t.base.style !== "waterfall") {
      const r = t.top.shape === "rounded" ? t.top.cornerIn : 0;
      out.push({ id: "t-corner", label: "Round the corners", kind: "round", at: [L / 2 - r * 0.3, H + 0.15, W / 2 - r * 0.3], axis: norm([-1, 0, -1]), value: r, per: 1.4, min: 0, max: Math.min(12, Math.min(L, W) / 2 - 1), step: 0.25, apply: (x, v) => { x.table.top.cornerIn = v; x.table.top.shape = v > 0.1 ? "rounded" : "rect"; } });
    }
    return out;
  }
  if (g === "leg" && t.base.style === "legs") {
    const l = t.legs;
    const xC = L / 2 - l.insetIn - l.sizeIn / 2;
    const zC = W / 2 - l.insetIn - l.sizeIn / 2;
    const legTop = H - T;
    const dir: Vec3 = l.curveTo === "ends" ? X : l.curveTo === "sides" ? Z : norm([1, 0, 1]);
    const bend = l.style === "curved" ? l.curveIn : 0;
    const foot: Vec3 = [xC + dir[0] * bend, 0.6, zC + dir[2] * bend];
    out.push({
      id: "l-bend", label: "Bend the legs", kind: "bend", at: [foot[0] + dir[0] * 0.8, foot[1], foot[2] + dir[2] * 0.8], axis: dir, value: bend, per: 1, min: 0, max: 8, step: 0.125,
      apply: (x, v) => {
        const legs = x.table.legs;
        if (v >= 0.5) {
          if (legs.style !== "curved") {
            legs.style = "curved";
            legs.taperToIn = Math.min(legs.taperToIn, legs.sizeIn);
          }
          legs.curveIn = v;
        } else if (legs.style === "curved") legs.style = "tapered";
      },
    });
    out.push({ id: "l-move", label: "Move the legs in or out", kind: "move", at: [xC + 0.2, legTop * 0.46, zC + l.sizeIn / 2 + 0.6], axis: X, value: l.insetIn, per: -1, min: 0, max: 18, step: 0.25, apply: (x, v) => { x.table.legs.insetIn = v; } });
    out.push({ id: "l-size", label: "Leg thickness", kind: "thick", at: [xC + l.sizeIn / 2 + 0.9, legTop - 0.6, zC], axis: X, value: l.sizeIn, per: 2, min: 1, max: 6, step: 0.125, apply: (x, v) => { x.table.legs.sizeIn = v; if (x.table.legs.taperToIn > v) x.table.legs.taperToIn = v; } });
    if (l.style === "tapered" || l.style === "curved" || l.style === "round") out.push({ id: "l-taper", label: "Thinner at the foot", kind: "thick", at: [xC + (foot[0] - xC) * 0.7 + 0.6, Math.max(3.4, legTop * 0.22), zC + (foot[2] - zC) * 0.7], axis: X, value: l.taperToIn, per: 2, min: 0.5, max: l.sizeIn, step: 0.125, apply: (x, v) => { x.table.legs.taperToIn = v; } });
    if (l.style !== "round" && l.style !== "splayed") out.push({ id: "l-round", label: "Round the leg corners", kind: "round", at: [xC + l.sizeIn / 2 + 0.25, legTop * 0.72, zC + l.sizeIn / 2 + 0.25], axis: norm([-1, 0, -1]), value: l.roundIn, per: 0.5, min: 0, max: Math.min(1.5, l.sizeIn / 2), step: 0.0625, apply: (x, v) => { x.table.legs.roundIn = v; } });
    return out;
  }
  if (g === "apron") {
    const a = t.aprons;
    const zOff = W / 2 - t.legs.insetIn - a.setbackIn;
    out.push({ id: "a-hgt", label: "Apron height", kind: "stretch", at: [0, H - T - a.heightIn - 0.5, zOff + 0.4], axis: norm([0, -1, 0]), value: a.heightIn, per: 1, min: 1.5, max: 10, step: 0.125, apply: (x, v) => { x.table.aprons.heightIn = v; } });
    return out;
  }
  if (g === "stretcher") {
    const s = t.stretcher;
    out.push({ id: "s-hgt", label: "Move the stretchers up or down", kind: "move", at: [0, s.heightIn + s.widthIn / 2 + 0.6, 0], axis: Y, value: s.heightIn, per: 1, min: 2, max: Math.max(3, H - T - t.aprons.heightIn - 2), step: 0.25, apply: (x, v) => { x.table.stretcher.heightIn = v; } });
    return out;
  }
  if (g === "shelf") {
    const s = t.shelf;
    out.push({ id: "sh-hgt", label: "Move the shelf up or down", kind: "move", at: [0, s.heightIn + 0.6, 0], axis: Y, value: s.heightIn, per: 1, min: 2, max: Math.max(3, H - T - (t.aprons.on ? t.aprons.heightIn : 0) - 3), step: 0.25, apply: (x, v) => { x.table.shelf.heightIn = v; } });
    out.push({ id: "sh-thick", label: "Shelf thickness", kind: "thick", at: [-L / 4, s.heightIn + 0.4, 0], axis: Y, value: s.thickIn, per: 1, min: 0.5, max: 1.5, step: 0.125, apply: (x, v) => { x.table.shelf.thickIn = v; } });
    return out;
  }
  if (g === "foot" || g === "post" || g === "arm" || g === "beam") {
    if (t.base.style === "trestle") {
      const xE = L / 2 - t.trestle.insetIn;
      out.push({ id: "tr-move", label: "Move the trestles in or out", kind: "move", at: [xE, H * 0.5, 0], axis: X, value: t.trestle.insetIn, per: -1, min: 2, max: 40, step: 0.5, apply: (x, v) => { x.table.trestle.insetIn = v; } });
      out.push({ id: "tr-post", label: "Post width", kind: "thick", at: [xE, H * 0.35, t.trestle.postWIn / 2 + 0.5], axis: Z, value: t.trestle.postWIn, per: 2, min: 2, max: 10, step: 0.25, apply: (x, v) => { x.table.trestle.postWIn = v; } });
    } else if (t.base.style === "pedestal") out.push({ id: "pd-col", label: "Column size", kind: "thick", at: [t.pedestal.columnIn / 2 + 0.5, H * 0.45, 0], axis: X, value: t.pedestal.columnIn, per: 2, min: 2.5, max: 12, step: 0.25, apply: (x, v) => { x.table.pedestal.columnIn = v; } });
    return out.length ? out : size();
  }
  if (g === "column" || g === "cleat") {
    out.push({ id: "pd-col", label: "Column size", kind: "thick", at: [t.pedestal.columnIn / 2 + 0.5, H * 0.45, 0], axis: X, value: t.pedestal.columnIn, per: 2, min: 2.5, max: 12, step: 0.25, apply: (x, v) => { x.table.pedestal.columnIn = v; } });
    return out;
  }
  if (g === "steel") {
    if (t.base.style === "metal-hourglass") return out;
    out.push({ id: "m-move", label: "Move the base in or out", kind: "move", at: [L / 2 - t.metal.insetIn, H * 0.45, W / 2 - Math.max(3, t.metal.insetIn) + 0.6], axis: X, value: t.metal.insetIn, per: -1, min: 0, max: 24, step: 0.25, apply: (x, v) => { x.table.metal.insetIn = v; } });
    return out;
  }
  return size();
}

// ── + Add ────────────────────────────────────────────────────────────────────────────────────────────────────────

export type AddOption = { id: string; label: string; group: string; on: boolean; toggle: (d: WoodDesign) => void };

/** What can be added to (or taken off) this piece, each with whether it is on now. */
export function addOptions(d: WoodDesign): AddOption[] {
  const out: AddOption[] = [];
  if (d.kind === "board") {
    const b = d.board;
    out.push({ id: "groove", label: "Juice groove", group: "Board", on: b.juiceGroove, toggle: (x) => { x.board.juiceGroove = !x.board.juiceGroove; } });
    out.push({ id: "grips", label: "Finger grips", group: "Board", on: b.handles === "finger", toggle: (x) => { x.board.handles = x.board.handles === "finger" ? "none" : "finger"; } });
    out.push({ id: "feet", label: "Rubber feet", group: "Board", on: b.feet, toggle: (x) => { x.board.feet = !x.board.feet; } });
    out.push({ id: "strip", label: "Another wood in the strips", group: "Woods", on: false, toggle: (x) => { const next = ["walnut", "hard-maple", "cherry", "white-oak", "purpleheart", "sapele", "jatoba"].find((w) => !x.board.woods.includes(w)) ?? "cherry"; x.board.woods.push(next); if (x.board.pattern === "solid") x.board.pattern = x.board.grain === "end" ? "checker" : "stripes"; } });
    if (b.grain !== "face") out.push({ id: "random", label: "Random strips (mixed widths)", group: "Pattern", on: b.pattern === "random", toggle: (x) => { if (x.board.pattern === "random") x.board.pattern = x.board.grain === "end" ? "checker" : "stripes"; else { x.board.pattern = "random"; if (x.board.woods.length < 3) x.board.woods = [...x.board.woods, "cherry", "white-oak"].slice(0, 4); } } });
    if (b.pattern === "random") out.push({ id: "reshuffle", label: "Shuffle the strips", group: "Pattern", on: false, toggle: (x) => { x.board.seed = (x.board.seed * 7 + 13) % 9973; } });
    out.push({ id: "end", label: "End grain (kinder to knives)", group: "Grain", on: b.grain === "end", toggle: (x) => { const end = x.board.grain !== "end"; const keep = { lengthIn: x.board.lengthIn, widthIn: x.board.widthIn, woods: x.board.woods, use: x.board.use }; x.board = { ...defaultBoard(end ? "end" : "edge", keep.use), lengthIn: keep.lengthIn, widthIn: keep.widthIn, woods: keep.woods }; } });
    return out;
  }
  if (d.kind === "box") {
    out.push({ id: "divider", label: "A divider", group: "Box", on: d.box.dividers > 0, toggle: (x) => { x.box.dividers = x.box.dividers >= 3 ? 0 : x.box.dividers + 1; } });
    out.push({ id: "lid", label: "Hinged lid", group: "Box", on: d.box.lid === "hinged", toggle: (x) => { x.box.lid = x.box.lid === "hinged" ? "lift-off" : "hinged"; } });
    return out;
  }
  const t = d.table;
  const legs = t.base.style === "legs";
  if (legs || t.base.style === "waterfall") out.push({ id: "shelf", label: "Lower shelf", group: "Add", on: t.shelf.on, toggle: (x) => { x.table.shelf.on = !x.table.shelf.on; if (x.table.shelf.on) x.table.shelf.heightIn = Math.max(4, Math.round(x.table.heightIn * 0.3 * 2) / 2); } });
  if (legs) {
    out.push({ id: "aprons", label: "Aprons", group: "Add", on: t.aprons.on, toggle: (x) => { x.table.aprons.on = !x.table.aprons.on; } });
    out.push({ id: "h", label: "H stretcher", group: "Add", on: t.stretcher.style === "h", toggle: (x) => { x.table.stretcher.style = x.table.stretcher.style === "h" ? "none" : "h"; } });
    out.push({ id: "box", label: "Stretchers all round", group: "Add", on: t.stretcher.style === "box", toggle: (x) => { x.table.stretcher.style = x.table.stretcher.style === "box" ? "none" : "box"; } });
  }
  if (t.top.kind === "boards" && t.top.shape !== "round" && t.top.shape !== "oval" && t.base.style !== "waterfall") out.push({ id: "bb", label: "Breadboard ends", group: "Add", on: t.top.breadboard, toggle: (x) => { x.table.top.breadboard = !x.table.top.breadboard; } });
  if (legs) {
    out.push({ id: "curved", label: "Curved legs", group: "Legs", on: t.legs.style === "curved", toggle: (x) => { x.table.legs.style = x.table.legs.style === "curved" ? "tapered" : "curved"; } });
    out.push({ id: "round", label: "Round turned legs", group: "Legs", on: t.legs.style === "round", toggle: (x) => { x.table.legs.style = x.table.legs.style === "round" ? "tapered" : "round"; } });
    out.push({ id: "tapered", label: "Tapered legs", group: "Legs", on: t.legs.style === "tapered", toggle: (x) => { x.table.legs.style = x.table.legs.style === "tapered" ? "straight" : "tapered"; } });
    out.push({ id: "leground", label: "Rounded leg corners", group: "Legs", on: t.legs.roundIn > 0, toggle: (x) => { x.table.legs.roundIn = x.table.legs.roundIn > 0 ? 0 : Math.min(0.375, x.table.legs.sizeIn / 6); } });
  }
  out.push({ id: "corners", label: "Rounded top corners", group: "Top", on: t.top.shape === "rounded", toggle: (x) => { x.table.top.shape = x.table.top.shape === "rounded" ? "rect" : "rounded"; x.table.top.cornerIn = Math.max(2, x.table.top.cornerIn); } });
  out.push({ id: "roundover", label: "Round-over edge", group: "Top", on: t.top.edge === "roundover", toggle: (x) => { x.table.top.edge = x.table.top.edge === "roundover" ? "eased" : "roundover"; } });
  const base = (id: typeof t.base.style, label: string) => out.push({ id: `base-${id}`, label, group: "Base", on: t.base.style === id, toggle: (x) => { x.table.base.style = id; x.table.aprons.on = id === "legs"; if (id === "waterfall") x.table.top.kind = "boards"; } });
  base("legs", "Four wooden legs");
  base("waterfall", "Waterfall sides");
  base("hairpin", "Hairpin legs (steel)");
  base("trestle", "Trestle");
  base("pedestal", "Pedestal");
  base("metal-u", "Steel U base");
  base("metal-spider", "Steel spider base (crossed legs)");
  base("metal-hourglass", "Steel hourglass pedestal");
  return out;
}

/** What taking the picked part off means, or null when it cannot be taken off (a leg, the top). */
export function removeFor(d: WoodDesign, picked: string | null): { label: string; apply: (x: WoodDesign) => void } | null {
  const g = pickGroup(picked);
  if (d.kind !== "table") {
    if (picked === "feet") return { label: "Take off the feet", apply: (x) => { x.board.feet = false; } };
    if (picked === "divider") return { label: "Take out the dividers", apply: (x) => { x.box.dividers = 0; } };
    if (picked === "lid") return { label: "No lid", apply: (x) => { x.box.lid = "none"; } };
    return null;
  }
  if (g === "shelf") return { label: "Take off the shelf", apply: (x) => { x.table.shelf.on = false; } };
  if (g === "stretcher") return { label: "Take off the stretchers", apply: (x) => { x.table.stretcher.style = "none"; } };
  if (g === "apron") return { label: "Take off the aprons", apply: (x) => { x.table.aprons.on = false; } };
  if (picked?.startsWith("bb") || picked === "breadboard") return { label: "Take off the breadboard ends", apply: (x) => { x.table.top.breadboard = false; } };
  return null;
}

/** A change applied and the design read back through the same cleaning everything else goes through. */
export function applied(d: WoodDesign, fn: (x: WoodDesign) => void): WoodDesign {
  const x = structuredClone(d);
  fn(x);
  return cleanDesign(x);
}
