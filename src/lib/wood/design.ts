// WOOD STUDIO · THE DESIGN (2026-11-20). One editable, parametric description of a piece — a table (on legs, a
// trestle, a pedestal or a bought steel base; its top boards, one slab, or two slabs and an epoxy river), a cutting
// board (edge, face or end grain) or a box. Everything the studio shows — the 3D, the cut list, the drawings, the
// build plan, the price — is computed from it (./geometry, ./cutlist, ./operations, ./money), so changing a number
// here changes all of them together. All lengths are inches. Pure.
//
// The starting sizes below are the trade's ordinary proportions (a dining table 30 in. high, a top 1 in. thick, legs
// set 2 in. in from the edge…) — starting points the shop changes, not rules. A design's own numbers always win.

import { clamp, snap } from "./units";
import { DEFAULT_SPECIES, isCustomSpecies, speciesOf } from "./species";
import type { Sawn } from "./movement";
import { EPOXIES, FINISHES, GLUES, type Sheen } from "./consumables";

export type ProjectKind = "table" | "board" | "box";
export type TableUse = "dining" | "kitchen" | "coffee" | "desk" | "console" | "side" | "bench";
export type TopKind = "boards" | "slab" | "river";
export type TopShape = "rect" | "rounded" | "oval" | "round";
export type EdgeProfile = "square" | "eased" | "roundover" | "chamfer" | "underbevel";
/** "waterfall": the top folds down both ends in one run of grain (mitred corners); "hairpin": bought steel hairpin legs. */
/** "metal-spider": bought box-section legs crossing in the middle; "metal-hourglass": a bought pedestal of thin rods
 *  pinched at a waist (2026-11-24, from the owner's pictures of shop tables on ready-made steel bases). */
export type BaseStyle = "legs" | "trestle" | "pedestal" | "metal-u" | "metal-x" | "metal-spider" | "metal-hourglass" | "hairpin" | "waterfall";
/** "curved": a sabre leg, its foot swept outward along a curve sawn from a wider blank; "round": turned round below
 *  a square top block (the apron joint), tapering to the foot. (2026-11-24, the owner: "curved or radius legs".) */
export type LegStyle = "straight" | "tapered" | "splayed" | "curved" | "round";
/** Which way a curved leg's foot sweeps: toward the table's ends, its sides, or out to the corners (two curves). */
export type CurveTo = "ends" | "sides" | "corners";
export type StretcherStyle = "none" | "h" | "box";

/** How a leg meets its apron. "auto" = the studio picks the best joint the shop can make (./joinery). */
export type LegJoint = "auto" | "mortise-tenon" | "domino" | "dowel" | "pocket-screw";
/** How a solid top is held to its base so it can still move across its width. */
export type TopAttach = "auto" | "buttons" | "figure8" | "z-clips" | "slotted-cleat";
/** How the boards of a top or panel are joined edge to edge. Glue alone is the strongest; the others only align. */
export type PanelJoint = "auto" | "glue" | "domino" | "biscuit" | "dowel";
/** How a waterfall's mitred corners are reinforced. */
export type MitreJoint = "auto" | "domino" | "miter-spline" | "biscuit" | "miter";
export type BoxCorner = "auto" | "miter-spline" | "miter" | "box-joint" | "dovetail" | "rabbet" | "butt";

export type RiverTop = {
  /** The river's narrowest and widest, inches across. */
  minIn: number;
  maxIn: number;
  epoxy: string;
  /** Pigment colour of the resin and how cloudy it is: 0 clear, 1 opaque. */
  color: string;
  opacity: number;
  /** Shapes the river and the slabs' live edges, so a design looks the same every time it is opened. */
  seed: number;
  /** The slabs' outer edges: sawn straight (most river tables) or left live. */
  liveOuter: boolean;
};

export type TableDesign = {
  use: TableUse;
  lengthIn: number;
  widthIn: number;
  heightIn: number;
  top: {
    kind: TopKind;
    thickIn: number;
    shape: TopShape;
    cornerIn: number;
    edge: EdgeProfile;
    /** Boards across the width; 0 = chosen to fit the shop's jointer and planer (./geometry topBoardsFor). */
    boards: number;
    sawn: Sawn;
    breadboard: boolean;
    breadboardIn: number;
    river: RiverTop;
    slabSeed: number;
  };
  base: { style: BaseStyle; species: string | null };
  legs: {
    style: LegStyle; sizeIn: number; taperToIn: number; splayDeg: number; insetIn: number;
    /** A curved leg: how far its foot sweeps out from straight, and which way. */
    curveIn: number; curveTo: CurveTo;
    /** The radius rounded on a square leg's four long corners (0 = crisp). */
    roundIn: number;
  };
  aprons: { on: boolean; heightIn: number; thickIn: number; setbackIn: number };
  stretcher: { style: StretcherStyle; heightIn: number; thickIn: number; widthIn: number };
  /** A lower shelf: on rails between the legs, or let into a waterfall's sides. Its height is to its top face. */
  shelf: { on: boolean; heightIn: number; thickIn: number };
  trestle: { insetIn: number; footHIn: number; postWIn: number; thickIn: number; stretcherHIn: number; stretcherThickIn: number; knockDown: boolean };
  pedestal: { columnIn: number; footHIn: number; thickIn: number };
  metal: { color: "black" | "raw" | "bronze"; tubeIn: number; insetIn: number };
  joints: { leg: LegJoint; top: TopAttach; panel: PanelJoint; mitre: MitreJoint };
};

export type BoardGrain = "edge" | "face" | "end";
/** "random": strips of mixed widths and woods (the "chaos" board); seeded so it looks the same every time. */
export type BoardPattern = "stripes" | "checker" | "brick" | "solid" | "random";
/** A cutting board, a thick butcher block (a chopping block), or a butcher-block countertop or island top. */
export type BoardUse = "cutting" | "block" | "counter";

export type BoardDesign = {
  use: BoardUse;
  grain: BoardGrain;
  lengthIn: number;
  widthIn: number;
  thickIn: number;
  pattern: BoardPattern;
  /** The woods across the width, in order, repeated until the width is filled. */
  woods: string[];
  /** Each strip's width across the board (edge and end grain), inches; and for end grain each block's length too. */
  stripIn: number;
  cornerIn: number;
  edge: EdgeProfile;
  juiceGroove: boolean;
  handles: "none" | "finger";
  feet: boolean;
  /** Shapes a random pattern. */
  seed: number;
};

export type BoxDesign = {
  lengthIn: number;
  widthIn: number;
  heightIn: number;
  wallIn: number;
  corner: BoxCorner;
  bottom: "plywood" | "solid";
  bottomIn: number;
  lid: "none" | "lift-off" | "hinged" | "sliding";
  lidIn: number;
  dividers: number;
};

/** A line the shop adds by hand: a bought steel base, hardware, a part made outside, a delivery. */
export type ExtraKind = "hardware" | "outsourced" | "consumable" | "delivery" | "other";
export type Extra = { id: string; name: string; kind: ExtraKind; cost: number | null; note: string };

export type WoodDesign = {
  v: 1;
  kind: ProjectKind;
  title: string;
  /** The main wood. */
  species: string;
  /** A second wood: a cutting board's other strips, breadboard ends, a box's lid. null = none. */
  accent: string | null;
  finish: string;
  sheen: Sheen;
  glue: string;
  table: TableDesign;
  board: BoardDesign;
  box: BoxDesign;
  /** What the shop sells it for (each) and how many it makes at once. */
  sell: { price: number | null; qty: number };
  extras: Extra[];
  notes: string;
};

// ── Starting points ──────────────────────────────────────────────────────────────────────────────────────────────

type UseSize = { lengthIn: number; widthIn: number; heightIn: number; thickIn: number; legIn: number; taperIn: number; apronIn: number; insetIn: number };

/** The ordinary size of each kind of table — where a new design starts. */
export const USE_SIZES: Record<TableUse, UseSize & { label: string; seats?: string }> = {
  dining: { label: "Dining table", seats: "6", lengthIn: 72, widthIn: 38, heightIn: 30, thickIn: 1, legIn: 2.75, taperIn: 1.75, apronIn: 4.5, insetIn: 2 },
  kitchen: { label: "Kitchen table", seats: "4", lengthIn: 54, widthIn: 36, heightIn: 30, thickIn: 1, legIn: 2.5, taperIn: 1.5, apronIn: 4, insetIn: 2 },
  coffee: { label: "Coffee table", lengthIn: 48, widthIn: 24, heightIn: 18, thickIn: 1, legIn: 2, taperIn: 1.25, apronIn: 3, insetIn: 1.5 },
  desk: { label: "Desk", lengthIn: 60, widthIn: 30, heightIn: 29.5, thickIn: 1, legIn: 2.25, taperIn: 1.5, apronIn: 3.5, insetIn: 1.5 },
  console: { label: "Console table", lengthIn: 54, widthIn: 16, heightIn: 32, thickIn: 1, legIn: 1.75, taperIn: 1.125, apronIn: 4, insetIn: 1 },
  side: { label: "Side table", lengthIn: 22, widthIn: 22, heightIn: 24, thickIn: 0.875, legIn: 1.5, taperIn: 1, apronIn: 3, insetIn: 1 },
  bench: { label: "Bench", lengthIn: 60, widthIn: 14, heightIn: 18, thickIn: 1.5, legIn: 2.25, taperIn: 2.25, apronIn: 3, insetIn: 2 },
};

export function defaultTable(use: TableUse = "dining"): TableDesign {
  const s = USE_SIZES[use];
  return {
    use,
    lengthIn: s.lengthIn,
    widthIn: s.widthIn,
    heightIn: s.heightIn,
    top: {
      kind: "boards", thickIn: s.thickIn, shape: "rect", cornerIn: 2, edge: "eased", boards: 0, sawn: "flat", breadboard: false, breadboardIn: 3,
      river: { minIn: 3, maxIn: 8, epoxy: "totalboat-fathom", color: "#1d6a86", opacity: 0.35, seed: 7, liveOuter: false },
      slabSeed: 11,
    },
    base: { style: "legs", species: null },
    legs: { style: "tapered", sizeIn: s.legIn, taperToIn: s.taperIn, splayDeg: 8, insetIn: s.insetIn, curveIn: use === "coffee" || use === "side" || use === "bench" ? 2 : 3, curveTo: "corners", roundIn: 0 },
    aprons: { on: true, heightIn: s.apronIn, thickIn: 0.875, setbackIn: 0.25 },
    stretcher: { style: "none", heightIn: 6, thickIn: 1, widthIn: 2 },
    shelf: { on: false, heightIn: Math.round(s.heightIn * 0.3 * 4) / 4, thickIn: 0.75 },
    trestle: { insetIn: 12, footHIn: 3, postWIn: 5, thickIn: 2.75, stretcherHIn: 5, stretcherThickIn: 1.75, knockDown: false },
    pedestal: { columnIn: 5, footHIn: 3, thickIn: 2.75 },
    metal: { color: "black", tubeIn: 2, insetIn: 4 },
    joints: { leg: "auto", top: "auto", panel: "auto", mitre: "auto" },
  };
}

export function defaultBoard(grain: BoardGrain = "edge", use: BoardUse = "cutting"): BoardDesign {
  // A butcher block (a chopping block): thick, end grain, on feet. A countertop or island top: long edge-grain staves.
  if (use === "block") return { use, grain, lengthIn: 20, widthIn: 16, thickIn: grain === "end" ? 2.5 : 2.25, pattern: grain === "end" ? "brick" : "stripes", woods: ["hard-maple", "walnut"], stripIn: grain === "end" ? 1.75 : 1.5, cornerIn: 0.5, edge: "roundover", juiceGroove: grain !== "end", handles: "finger", feet: true, seed: 7 };
  if (use === "counter") return { use, grain: grain === "end" ? "end" : "edge", lengthIn: 96, widthIn: 25.5, thickIn: 1.5, pattern: grain === "end" ? "brick" : "solid", woods: ["hard-maple"], stripIn: 1.75, cornerIn: 0.25, edge: "eased", juiceGroove: false, handles: "none", feet: false, seed: 7 };
  if (grain === "end") return { use, grain, lengthIn: 16, widthIn: 12, thickIn: 1.75, pattern: "checker", woods: ["hard-maple", "walnut"], stripIn: 1.5, cornerIn: 0.5, edge: "roundover", juiceGroove: false, handles: "finger", feet: true, seed: 7 };
  if (grain === "face") return { use, grain, lengthIn: 18, widthIn: 10, thickIn: 1, pattern: "solid", woods: ["walnut"], stripIn: 5, cornerIn: 1, edge: "roundover", juiceGroove: false, handles: "none", feet: false, seed: 7 };
  return { use, grain, lengthIn: 18, widthIn: 12, thickIn: 1.5, pattern: "stripes", woods: ["hard-maple", "walnut", "hard-maple", "cherry"], stripIn: 1.25, cornerIn: 0.5, edge: "roundover", juiceGroove: true, handles: "none", feet: false, seed: 7 };
}

/** The usual name of each kind of board. */
export const BOARD_USE_LABEL: Record<BoardUse, string> = { cutting: "Cutting board", block: "Butcher block", counter: "Butcher-block countertop" };

export function defaultBox(): BoxDesign {
  return { lengthIn: 10, widthIn: 6, heightIn: 4, wallIn: 0.5, corner: "auto", bottom: "plywood", bottomIn: 0.25, lid: "lift-off", lidIn: 0.5, dividers: 0 };
}

export function newDesign(kind: ProjectKind = "table", use: TableUse = "dining"): WoodDesign {
  const t = defaultTable(use);
  return {
    v: 1,
    kind,
    title: kind === "board" ? "Cutting board" : kind === "box" ? "Keepsake box" : USE_SIZES[use].label,
    species: kind === "board" ? "hard-maple" : DEFAULT_SPECIES,
    accent: kind === "board" ? "walnut" : null,
    finish: kind === "board" ? "howard-bbc" : "arm-r-seal",
    sheen: "satin",
    glue: kind === "board" ? "titebond-3" : "titebond-2",
    table: t,
    board: defaultBoard(),
    box: defaultBox(),
    sell: { price: null, qty: 1 },
    extras: [],
    notes: "",
  };
}

export type Template = { id: string; label: string; note: string; make: () => WoodDesign };

const withTable = (use: TableUse, title: string, patch: (t: TableDesign, d: WoodDesign) => void): (() => WoodDesign) => () => {
  const d = newDesign("table", use);
  d.title = title;
  patch(d.table, d);
  return d;
};

export const TEMPLATES: readonly Template[] = [
  { id: "dining-classic", label: "Dining table — tapered legs", note: "Four legs tapered on the inside faces, aprons, a glued-up top.", make: withTable("dining", "Dining table", () => {}) },
  { id: "dining-farmhouse", label: "Farmhouse table — breadboard ends", note: "Straight legs, an H stretcher, breadboard ends.", make: withTable("dining", "Farmhouse table", (t) => { t.legs.style = "straight"; t.legs.sizeIn = 3.5; t.stretcher.style = "h"; t.top.breadboard = true; t.top.thickIn = 1.25; t.lengthIn = 78; t.top.edge = "chamfer"; }) },
  { id: "dining-trestle", label: "Trestle table", note: "Two trestle ends joined by a long stretcher.", make: withTable("dining", "Trestle table", (t) => { t.base.style = "trestle"; t.lengthIn = 78; t.top.thickIn = 1.25; }) },
  { id: "dining-river", label: "River dining table", note: "Two slabs and an epoxy river on a steel base.", make: withTable("dining", "River dining table", (t) => { t.top.kind = "river"; t.top.thickIn = 1.5; t.base.style = "metal-u"; t.lengthIn = 84; t.widthIn = 40; t.top.edge = "eased"; }) },
  { id: "round-pedestal", label: "Round pedestal table", note: "A round top on one column and crossed feet.", make: withTable("kitchen", "Round pedestal table", (t) => { t.top.shape = "round"; t.lengthIn = 48; t.widthIn = 48; t.base.style = "pedestal"; t.aprons.on = false; }) },
  { id: "coffee-slab", label: "Slab coffee table", note: "One live-edge slab on a steel X base.", make: withTable("coffee", "Slab coffee table", (t) => { t.top.kind = "slab"; t.top.thickIn = 1.75; t.base.style = "metal-x"; t.widthIn = 26; }) },
  { id: "coffee-classic", label: "Coffee table", note: "Tapered legs and aprons.", make: withTable("coffee", "Coffee table", () => {}) },
  { id: "desk", label: "Desk", note: "Tapered legs, a shallow apron for knee room.", make: withTable("desk", "Desk", () => {}) },
  { id: "console", label: "Console table", note: "Long and shallow, splayed legs.", make: withTable("console", "Console table", (t) => { t.legs.style = "splayed"; }) },
  { id: "coffee-curved", label: "Coffee table — curved legs and a shelf", note: "Sabre legs swept out to the corners, a lower shelf.", make: withTable("coffee", "Curved-leg coffee table", (t) => { t.legs.style = "curved"; t.legs.sizeIn = 2.25; t.legs.taperToIn = 1.25; t.legs.curveIn = 2.5; t.legs.insetIn = 3; t.top.shape = "rounded"; t.top.cornerIn = 3; t.top.edge = "roundover"; t.shelf.on = true; t.shelf.heightIn = 6; }) },
  { id: "coffee-waterfall", label: "Waterfall coffee table", note: "The top folds down both ends; the grain runs over the corners.", make: withTable("coffee", "Waterfall coffee table", (t) => { t.base.style = "waterfall"; t.aprons.on = false; t.top.thickIn = 1.5; t.top.edge = "eased"; t.lengthIn = 48; t.widthIn = 24; t.heightIn = 16; }) },
  { id: "dining-spider", label: "Dining table — steel spider base", note: "A solid top, bevelled under its edge, on a bought base of crossed steel legs.", make: withTable("dining", "Dining table on a spider base", (t) => { t.base.style = "metal-spider"; t.aprons.on = false; t.top.thickIn = 1.5; t.top.edge = "underbevel"; t.metal.tubeIn = 3.5; }) },
  { id: "round-spider", label: "Round dining table — steel spider base", note: "A round top on a bought base of crossed steel legs.", make: withTable("dining", "Round table on a spider base", (t) => { t.top.shape = "round"; t.lengthIn = 54; t.widthIn = 54; t.base.style = "metal-spider"; t.aprons.on = false; t.top.thickIn = 1.5; t.top.edge = "underbevel"; t.metal.tubeIn = 3; }) },
  { id: "round-hourglass", label: "Round dining table — steel hourglass base", note: "A round top on a bought pedestal of thin steel rods, pinched at the waist.", make: withTable("dining", "Round table on an hourglass base", (t) => { t.top.shape = "round"; t.lengthIn = 54; t.widthIn = 54; t.base.style = "metal-hourglass"; t.aprons.on = false; t.top.thickIn = 1.5; t.top.edge = "underbevel"; }) },
  { id: "coffee-hairpin", label: "Coffee table — hairpin legs", note: "A solid top on bought steel hairpin legs.", make: withTable("coffee", "Hairpin coffee table", (t) => { t.base.style = "hairpin"; t.aprons.on = false; t.top.thickIn = 1.5; t.top.shape = "rounded"; t.top.cornerIn = 2; t.metal.insetIn = 3; }) },
  { id: "dining-round-legs", label: "Dining table — round turned legs", note: "Legs square at the top, turned round and tapered below.", make: withTable("dining", "Dining table, round legs", (t) => { t.legs.style = "round"; t.legs.sizeIn = 3; t.legs.taperToIn = 1.75; t.top.shape = "rounded"; t.top.cornerIn = 3; t.top.edge = "roundover"; }) },
  { id: "board-edge", label: "Edge-grain cutting board", note: "Strips of maple, walnut and cherry, with a juice groove.", make: () => newDesign("board") },
  { id: "board-end", label: "End-grain checkerboard", note: "Maple and walnut blocks, end grain up.", make: () => { const d = newDesign("board"); d.title = "End-grain cutting board"; d.board = defaultBoard("end"); return d; } },
  { id: "board-random", label: "Random-strip board", note: "Strips of mixed widths and woods.", make: () => { const d = newDesign("board"); d.title = "Random-strip cutting board"; d.board = { ...defaultBoard("edge"), pattern: "random", woods: ["walnut", "hard-maple", "cherry", "white-oak", "purpleheart"], stripIn: 1 }; return d; } },
  { id: "butcher-block", label: "Butcher block — end grain", note: "A thick chopping block, 2 1/2 in., on feet.", make: () => { const d = newDesign("board"); d.title = "Butcher block"; d.board = defaultBoard("end", "block"); return d; } },
  { id: "countertop", label: "Butcher-block countertop", note: "96 × 25 1/2 in. edge-grain maple staves.", make: () => { const d = newDesign("board"); d.title = "Butcher-block countertop"; d.species = "hard-maple"; d.accent = null; d.board = defaultBoard("edge", "counter"); return d; } },
  { id: "board-face", label: "Serving board", note: "One wide board, face grain.", make: () => { const d = newDesign("board"); d.title = "Serving board"; d.species = "walnut"; d.accent = null; d.board = defaultBoard("face"); return d; } },
  { id: "box-keepsake", label: "Keepsake box", note: "Mitred corners with splines, a lift-off lid.", make: () => { const d = newDesign("box"); d.accent = "hard-maple"; return d; } },
];

export function templateOf(id: string): Template | null {
  return TEMPLATES.find((t) => t.id === id) ?? null;
}

// ── Reading a design that came from storage, a form or the AI: nothing trusted ────────────────────────────────────

const num = (v: unknown, lo: number, hi: number, d: number, step = 1 / 16): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? snap(clamp(n, lo, hi), step) : d;
};
const pick = <T extends string>(v: unknown, allowed: readonly T[], d: T): T => (allowed.includes(v as T) ? (v as T) : d);
const bool = (v: unknown, d: boolean): boolean => (typeof v === "boolean" ? v : d);
const text = (v: unknown, max: number, d = ""): string => (typeof v === "string" ? v.trim().slice(0, max) : d);

/** A wood id the studio can use: a library id, or `custom:<name>` for one it does not hold. */
export function cleanSpeciesId(v: unknown, d: string): string {
  if (typeof v !== "string") return d;
  const t = v.trim();
  if (speciesOf(t)) return t;
  if (isCustomSpecies(t)) {
    const name = t.slice(7).trim().slice(0, 40);
    return name ? `custom:${name}` : d;
  }
  return d;
}

const HEX = /^#[0-9a-f]{6}$/i;

function cleanTable(raw: unknown): TableDesign {
  const o = (raw && typeof raw === "object" ? raw : {}) as Partial<TableDesign> & Record<string, unknown>;
  const use = pick(o.use, ["dining", "kitchen", "coffee", "desk", "console", "side", "bench"] as const, "dining");
  const d = defaultTable(use);
  const top = (o.top ?? {}) as Partial<TableDesign["top"]>;
  const river = (top.river ?? {}) as Partial<RiverTop>;
  const legs = (o.legs ?? {}) as Partial<TableDesign["legs"]>;
  const ap = (o.aprons ?? {}) as Partial<TableDesign["aprons"]>;
  const st = (o.stretcher ?? {}) as Partial<TableDesign["stretcher"]>;
  const tr = (o.trestle ?? {}) as Partial<TableDesign["trestle"]>;
  const pe = (o.pedestal ?? {}) as Partial<TableDesign["pedestal"]>;
  const me = (o.metal ?? {}) as Partial<TableDesign["metal"]>;
  const jo = (o.joints ?? {}) as Partial<TableDesign["joints"]>;
  const base = (o.base ?? {}) as Partial<TableDesign["base"]>;
  const lengthIn = num(o.lengthIn, 12, 144, d.lengthIn);
  const widthIn = num(o.widthIn, 10, 60, d.widthIn);
  const heightIn = num(o.heightIn, 12, 44, d.heightIn);
  const shape = pick(top.shape, ["rect", "rounded", "oval", "round"] as const, d.top.shape);
  const thickIn = num(top.thickIn, 0.5, 4, d.top.thickIn);
  const minIn = num(river.minIn, 0.5, 30, d.top.river.minIn);
  const legSize = num(legs.sizeIn, 1, 6, d.legs.sizeIn);
  const sh = (o.shelf ?? {}) as Partial<TableDesign["shelf"]>;
  const baseStyle = pick(base.style, ["legs", "trestle", "pedestal", "metal-u", "metal-x", "metal-spider", "metal-hourglass", "hairpin", "waterfall"] as const, d.base.style);
  return {
    use,
    lengthIn,
    widthIn: shape === "round" ? lengthIn : widthIn,
    heightIn,
    top: {
      // a waterfall is glued from boards: its grain has to run on over the corners
      kind: baseStyle === "waterfall" ? "boards" : pick(top.kind, ["boards", "slab", "river"] as const, d.top.kind),
      thickIn,
      shape,
      cornerIn: num(top.cornerIn, 0, 12, d.top.cornerIn),
      edge: pick(top.edge, ["square", "eased", "roundover", "chamfer", "underbevel"] as const, d.top.edge),
      boards: Math.round(num(top.boards, 0, 24, 0, 1)),
      sawn: pick(top.sawn, ["flat", "quarter", "rift", "mixed"] as const, d.top.sawn),
      breadboard: bool(top.breadboard, false),
      breadboardIn: num(top.breadboardIn, 2, 8, d.top.breadboardIn),
      river: {
        minIn,
        maxIn: Math.max(minIn, num(river.maxIn, 0.5, 36, d.top.river.maxIn)),
        epoxy: pick(river.epoxy, EPOXIES.filter((e) => e.use === "deep").map((e) => e.id), d.top.river.epoxy),
        color: typeof river.color === "string" && HEX.test(river.color) ? river.color.toLowerCase() : d.top.river.color,
        opacity: num(river.opacity, 0, 1, d.top.river.opacity, 0.05),
        seed: Math.round(num(river.seed, 1, 9999, d.top.river.seed, 1)),
        liveOuter: bool(river.liveOuter, false),
      },
      slabSeed: Math.round(num(top.slabSeed, 1, 9999, d.top.slabSeed, 1)),
    },
    base: { style: baseStyle, species: base.species == null ? null : cleanSpeciesId(base.species, DEFAULT_SPECIES) },
    legs: {
      style: pick(legs.style, ["straight", "tapered", "splayed", "curved", "round"] as const, d.legs.style),
      sizeIn: legSize,
      taperToIn: Math.min(legSize, num(legs.taperToIn, 0.5, 6, d.legs.taperToIn)),
      splayDeg: num(legs.splayDeg, 0, 20, d.legs.splayDeg, 0.5),
      insetIn: num(legs.insetIn, 0, 18, d.legs.insetIn),
      // a sweep past about two and a half leg widths leaves short grain at the foot that snaps (the check says so)
      curveIn: num(legs.curveIn, 0.5, 8, d.legs.curveIn),
      curveTo: pick(legs.curveTo, ["ends", "sides", "corners"] as const, d.legs.curveTo),
      roundIn: Math.min(legSize / 2, num(legs.roundIn, 0, 1.5, 0)),
    },
    aprons: { on: baseStyle === "waterfall" || baseStyle === "hairpin" ? false : bool(ap.on, d.aprons.on), heightIn: num(ap.heightIn, 1.5, 10, d.aprons.heightIn), thickIn: num(ap.thickIn, 0.5, 2, d.aprons.thickIn), setbackIn: num(ap.setbackIn, 0, 1, d.aprons.setbackIn) },
    stretcher: { style: pick(st.style, ["none", "h", "box"] as const, d.stretcher.style), heightIn: num(st.heightIn, 2, 20, d.stretcher.heightIn), thickIn: num(st.thickIn, 0.5, 3, d.stretcher.thickIn), widthIn: num(st.widthIn, 1, 6, d.stretcher.widthIn) },
    // a shelf needs something to stand on: legs (on rails) or a waterfall's two sides
    shelf: { on: (baseStyle === "legs" || baseStyle === "waterfall") && bool(sh.on, false), heightIn: Math.min(heightIn - thickIn - 4, num(sh.heightIn, 2, 30, d.shelf.heightIn)), thickIn: num(sh.thickIn, 0.5, 1.5, d.shelf.thickIn) },
    trestle: {
      insetIn: num(tr.insetIn, 2, 40, d.trestle.insetIn),
      footHIn: num(tr.footHIn, 1.5, 6, d.trestle.footHIn),
      postWIn: num(tr.postWIn, 2, 10, d.trestle.postWIn),
      thickIn: num(tr.thickIn, 1, 5, d.trestle.thickIn),
      stretcherHIn: num(tr.stretcherHIn, 2, 10, d.trestle.stretcherHIn),
      stretcherThickIn: num(tr.stretcherThickIn, 0.75, 4, d.trestle.stretcherThickIn),
      knockDown: bool(tr.knockDown, false),
    },
    pedestal: { columnIn: num(pe.columnIn, 2.5, 12, d.pedestal.columnIn), footHIn: num(pe.footHIn, 1.5, 6, d.pedestal.footHIn), thickIn: num(pe.thickIn, 1, 5, d.pedestal.thickIn) },
    metal: { color: pick(me.color, ["black", "raw", "bronze"] as const, d.metal.color), tubeIn: num(me.tubeIn, 1, 4, d.metal.tubeIn), insetIn: num(me.insetIn, 0, 24, d.metal.insetIn) },
    joints: {
      leg: pick(jo.leg, ["auto", "mortise-tenon", "domino", "dowel", "pocket-screw"] as const, "auto"),
      top: pick(jo.top, ["auto", "buttons", "figure8", "z-clips", "slotted-cleat"] as const, "auto"),
      panel: pick(jo.panel, ["auto", "glue", "domino", "biscuit", "dowel"] as const, "auto"),
      mitre: pick(jo.mitre, ["auto", "domino", "miter-spline", "biscuit", "miter"] as const, "auto"),
    },
  };
}

function cleanBoard(raw: unknown): BoardDesign {
  const o = (raw && typeof raw === "object" ? raw : {}) as Partial<BoardDesign>;
  const grain = pick(o.grain, ["edge", "face", "end"] as const, "edge");
  const use = pick(o.use, ["cutting", "block", "counter"] as const, "cutting");
  const d = defaultBoard(grain, use);
  const woods = (Array.isArray(o.woods) ? o.woods : d.woods).map((w) => cleanSpeciesId(w, "")).filter(Boolean).slice(0, 12);
  // a countertop or island top runs to 12 ft; a cutting board or a chopping block stays a size one person lifts
  const big = use === "counter";
  const pattern = pick(o.pattern, ["stripes", "checker", "brick", "solid", "random"] as const, d.pattern);
  return {
    use,
    grain,
    lengthIn: num(o.lengthIn, 6, big ? 144 : 48, d.lengthIn),
    widthIn: num(o.widthIn, 4, big ? 48 : 30, d.widthIn),
    thickIn: num(o.thickIn, 0.5, 6, d.thickIn),
    // checker and brick are end-grain patterns: on edge or face grain they read as stripes
    pattern: grain !== "end" && (pattern === "checker" || pattern === "brick") ? "stripes" : pattern,
    woods: woods.length ? woods : d.woods,
    stripIn: num(o.stripIn, 0.25, 8, d.stripIn),
    cornerIn: num(o.cornerIn, 0, 4, d.cornerIn),
    edge: pick(o.edge, ["square", "eased", "roundover", "chamfer", "underbevel"] as const, d.edge),
    juiceGroove: bool(o.juiceGroove, d.juiceGroove),
    handles: pick(o.handles, ["none", "finger"] as const, d.handles),
    feet: bool(o.feet, d.feet),
    seed: Math.round(num(o.seed, 1, 9999, d.seed, 1)),
  };
}

function cleanBox(raw: unknown): BoxDesign {
  const o = (raw && typeof raw === "object" ? raw : {}) as Partial<BoxDesign>;
  const d = defaultBox();
  const wall = num(o.wallIn, 0.25, 1.5, d.wallIn);
  return {
    lengthIn: num(o.lengthIn, 3, 48, d.lengthIn),
    widthIn: num(o.widthIn, 2, 36, d.widthIn),
    heightIn: num(o.heightIn, 1, 24, d.heightIn),
    wallIn: wall,
    corner: pick(o.corner, ["auto", "miter-spline", "miter", "box-joint", "dovetail", "rabbet", "butt"] as const, d.corner),
    bottom: pick(o.bottom, ["plywood", "solid"] as const, d.bottom),
    bottomIn: num(o.bottomIn, 0.125, 0.75, d.bottomIn),
    lid: pick(o.lid, ["none", "lift-off", "hinged", "sliding"] as const, d.lid),
    lidIn: num(o.lidIn, 0.25, 1.5, d.lidIn),
    dividers: Math.round(num(o.dividers, 0, 6, 0, 1)),
  };
}

export function cleanDesign(raw: unknown): WoodDesign {
  const o = (raw && typeof raw === "object" ? raw : {}) as Partial<WoodDesign>;
  const kind = pick(o.kind, ["table", "board", "box"] as const, "table");
  const base = newDesign(kind);
  const sell = (o.sell ?? {}) as Partial<WoodDesign["sell"]>;
  const price = typeof sell.price === "number" && Number.isFinite(sell.price) && sell.price >= 0 ? Math.round(sell.price * 100) / 100 : null;
  const extras = (Array.isArray(o.extras) ? o.extras : [])
    .map((x): Extra | null => {
      const e = x as Partial<Extra> | null;
      if (!e || typeof e !== "object") return null;
      const name = text(e.name, 80);
      if (!name) return null;
      const cost = typeof e.cost === "number" && Number.isFinite(e.cost) && e.cost >= 0 ? Math.round(e.cost * 100) / 100 : null;
      return { id: text(e.id, 40) || `x${Math.random().toString(36).slice(2, 9)}`, name, kind: pick(e.kind, ["hardware", "outsourced", "consumable", "delivery", "other"] as const, "other"), cost, note: text(e.note, 200) };
    })
    .filter((e): e is Extra => e !== null)
    .slice(0, 30);
  const finishIds = FINISHES.map((f) => f.id);
  return {
    v: 1,
    kind,
    title: text(o.title, 80, base.title) || base.title,
    species: cleanSpeciesId(o.species, base.species),
    accent: o.accent == null ? null : cleanSpeciesId(o.accent, "") || null,
    finish: pick(o.finish, finishIds, base.finish),
    sheen: pick(o.sheen, ["matte", "satin", "semi-gloss", "gloss"] as const, "satin"),
    glue: pick(o.glue, GLUES.map((g) => g.id), base.glue),
    table: cleanTable(o.table),
    board: cleanBoard(o.board),
    box: cleanBox(o.box),
    sell: { price, qty: Math.round(num(sell.qty, 1, 500, 1, 1)) },
    extras,
    notes: text(o.notes, 2000),
  };
}

/** The wood of the base: its own, else the top's. */
export function baseSpecies(d: WoodDesign): string {
  return d.table.base.species ?? d.species;
}

/** A metal base is bought, not built (a steel frame, or hairpin legs). */
export function metalBase(t: TableDesign): boolean {
  return t.base.style === "metal-u" || t.base.style === "metal-x" || t.base.style === "metal-spider" || t.base.style === "metal-hourglass" || t.base.style === "hairpin";
}

/** A table on its own four wooden legs (straight, tapered, splayed, curved or round). */
export function onLegs(t: TableDesign): boolean {
  return t.base.style === "legs";
}

export const LEG_LABEL: Record<LegStyle, string> = { straight: "Straight", tapered: "Tapered", splayed: "Angled (splayed)", curved: "Curved (sabre)", round: "Round (turned)" };
export const BASE_LABEL: Record<BaseStyle, string> = { legs: "Legs", trestle: "Trestle", pedestal: "Pedestal", "metal-u": "Steel U", "metal-x": "Steel X", "metal-spider": "Steel spider", "metal-hourglass": "Steel hourglass", hairpin: "Hairpin legs", waterfall: "Waterfall" };

/** In words, for lists and the AI's read-back: "Dining table · 72 × 38 × 30 in. · Black walnut". */
export function designSummary(d: WoodDesign): string {
  const wood = speciesOf(d.species)?.name ?? d.species.replace(/^custom:/, "");
  if (d.kind === "board") return `${d.title} · ${d.board.lengthIn} × ${d.board.widthIn} × ${d.board.thickIn} in. · ${d.board.grain} grain${d.board.pattern === "random" ? ", random strips" : ""}`;
  if (d.kind === "box") return `${d.title} · ${d.box.lengthIn} × ${d.box.widthIn} × ${d.box.heightIn} in. · ${wood}`;
  const t = d.table;
  return `${d.title} · ${t.top.shape === "round" ? `${t.lengthIn} in. round` : `${t.lengthIn} × ${t.widthIn}`} × ${t.heightIn} in. · ${wood}`;
}
