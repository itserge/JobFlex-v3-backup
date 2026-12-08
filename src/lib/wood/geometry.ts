// WOOD STUDIO · FROM THE DESIGN TO PARTS (2026-11-20). The design (./design) becomes the real pieces of wood: each
// with its finished thickness × width × length (length always along the grain), how many, which wood, and where
// each one sits in the finished piece — the 3D draws exactly these, and the cut list cuts exactly these, so the
// picture can never show a piece the plan does not make. Also: the glue-ups (which pieces are glued into what), and
// the connections the joinery engine must turn into joints (./joinery).
//
// Frame: inches; X along the table's length, Z across its width, Y up, the floor at Y = 0. A part's own frame: its
// length on local X, its thickness on local Y, its width on local Z. A placement puts it in the world by its centre
// and the world directions of its local X (`u`) and local Y (`v`); local Z is u × v. Pure.

import type { WoodDesign, TableDesign, BoardDesign, BoxDesign, EdgeProfile } from "./design";
import { baseSpecies, metalBase } from "./design";
import { capacity, type ShopProfile } from "./machines";
import { clamp, fmtIn, roundTo, snap } from "./units";
import type { Sawn } from "./movement";

export type Vec3 = [number, number, number];
export type Pt = [number, number];

export type Shape =
  | { type: "box" }
  /** Square along `straightIn` from the +X end, then tapering to endT × endW at the −X end; `align` per placement says which faces stay plumb. */
  | { type: "taper"; straightIn: number; endT: number; endW: number }
  /** A plan outline extruded: `plane` "xz" = outline in local (x, z), extruded along local y (a slab lying flat); "xy" = outline in local (x, y), extruded along local z (a mitred box side). */
  | { type: "outline"; plane: "xz" | "xy"; pts: Pt[] }
  | { type: "cylinder" }
  /**
   * A leg drawn ring by ring down its length (2026-11-24): square (its corners rounded by `radiusIn`) for `straightIn`
   * from the top, then tapering to `endSize` at the foot; its foot swept sideways by `bendY` / `bendZ` along a curve
   * (a sabre leg — the sweep grows with the square of the distance down the curve, plumb where it leaves the apron);
   * `roundBelow`: round in section below the square top block (a turned leg). The sweep's direction per placement is
   * its `align` (the leg's outside faces), so one shape serves all four legs.
   */
  | { type: "sweep"; straightIn: number; size: number; endSize: number; bendY: number; bendZ: number; radiusIn: number; roundBelow: boolean }
  /** A round steel rod along local X (a hairpin leg's rods). */
  | { type: "rod" }
  /** A steel ring lying flat: `l` (= `w`) across, its rod `t` thick (a rod pedestal's hoops). */
  | { type: "ring" };

export type SweepShape = Extract<Shape, { type: "sweep" }>;
export type Ring = { x: number; size: number; cy: number; cz: number; r: number };

/** A swept leg's rings, top (+X) to foot (−X): where each section sits, its size and its corner radius. */
export function sweepRings(sh: SweepShape, l: number, align: [number, number] = [0, 0], steps = 22): Ring[] {
  const top = l / 2;
  const knee = top - clamp(sh.straightIn, 0, l - 0.5);
  const crisp = Math.max(0.0625, Math.min(sh.radiusIn, sh.size / 2));
  const rings: Ring[] = [{ x: top, size: sh.size, cy: 0, cz: 0, r: crisp }];
  if (knee < top - 1e-6) rings.push({ x: knee, size: sh.size, cy: 0, cz: 0, r: crisp });
  const bends = Math.abs(sh.bendY) + Math.abs(sh.bendZ) > 1e-6;
  const n = bends || sh.roundBelow ? steps : 1;
  for (let i = 0; i <= n; i++) {
    const s = i / n;
    // a turned leg's top block meets its round part in a shoulder (a "pommel"): two rings a hair apart
    if (i === 0 && !sh.roundBelow) continue;
    const x = knee - s * (knee + l / 2) - (i === 0 ? 0.02 : 0);
    const size = sh.size + (sh.endSize - sh.size) * s;
    // a taper keeps the outside faces plumb (as the plain taper does); a turned leg tapers about its axis
    const taper = sh.roundBelow ? 0 : (sh.size - size) / 2;
    const f = s * s;
    rings.push({ x, size, cy: align[0] * (taper + sh.bendY * f), cz: align[1] * (taper + sh.bendZ * f), r: sh.roundBelow ? size / 2 : Math.min(crisp, size / 2) });
  }
  return rings;
}

/** The points a part's outline is drawn from, in its own frame: its box corners, or each ring's corners for a swept leg. */
export function partCorners(part: Pick<Part, "shape" | "t" | "w" | "l" | "drawL">, align?: [number, number]): Vec3[] {
  const out: Vec3[] = [];
  if (part.shape.type === "sweep") {
    for (const r of sweepRings(part.shape, part.l, align ?? [0, 0], 10)) for (const y of [-1, 1]) for (const z of [-1, 1]) out.push([r.x, r.cy + (y * r.size) / 2, r.cz + (z * r.size) / 2]);
    return out;
  }
  if (part.shape.type === "outline" && part.shape.plane === "xy") {
    for (const [x, y] of part.shape.pts) for (const z of [-part.w / 2, part.w / 2]) out.push([x, y, z]);
    return out;
  }
  const L = (part.drawL ?? part.l) / 2;
  for (const x of [-L, L]) for (const y of [-part.t / 2, part.t / 2]) for (const z of [-part.w / 2, part.w / 2]) out.push([x, y, z]);
  return out;
}

export type Placement = { c: Vec3; u: Vec3; v: Vec3; align?: [number, number] };

export type PartRole =
  | "top-board" | "breadboard" | "slab" | "leg" | "apron" | "stretcher" | "foot" | "post" | "arm" | "beam" | "column" | "cleat"
  | "strip" | "box-side" | "box-end" | "box-bottom" | "lid" | "divider" | "spline" | "steel" | "foot-pad"
  | "fall" | "shelf" | "shelf-rail" | "plate";

export type Material = "wood" | "plywood" | "steel" | "rubber";

export type Part = {
  id: string;
  name: string;
  role: PartRole;
  /** Wood id (./species), or a plywood face's wood for "plywood". */
  species: string;
  material: Material;
  /** Finished size: thickness, width, length (length along the grain). */
  t: number;
  w: number;
  l: number;
  qty: number;
  shape: Shape;
  placements: Placement[];
  /** Grain on local X (the usual) or on local Y (an end-grain block standing up). */
  grain: "long" | "up";
  sawn: Sawn;
  /** The panel it is drawn as part of (a top, a cutting board) — drawn by the panel, not on its own. */
  panel?: string;
  /** Glued up from thinner layers: how many, each this thick. */
  lam?: { layers: number; layerT: number };
  /** Cut from a slab rather than from boards. */
  fromSlab?: boolean;
  bought?: boolean;
  /** Drawn longer than its shoulder-to-shoulder length: a through-tenon that shows past the post. */
  drawL?: number;
  note?: string;
  /** Drawn, not cut: a piece the cut list makes from another part (a waterfall's top and sides, cut from one long
   *  panel). The 3D and the drawings show it; the cut list, the finish area and the weight count its source. */
  drawOnly?: boolean;
  /** A square part's long corners rounded to this radius (a straight leg with radiused corners). */
  radiusIn?: number;
  /** Each placement's own grain (one board of a glued panel drawn as its own piece): the seed of its picture. */
  seeds?: number[];
};

/** A glued surface drawn as one mesh: a table top, a cutting board, a slab, a river. Its strips (across local Z)
 *  or blocks are what the texture is made of, at their real places — the picture matches the cut list. */
export type Panel = {
  id: string;
  name: string;
  c: Vec3;
  /** Outline in the panel's own plan (x along the table's length, z across), centred on c. */
  outline: Pt[];
  /** Holes (a juice groove is drawn, not cut — none yet). */
  thick: number;
  material: "wood" | "epoxy";
  edge: EdgeProfile;
  edgeIn: number;
  /** "long": strips across z, grain along x. "end": a grid of end-grain blocks. "edge": strips standing on edge (an edge-grain board). */
  look: "long" | "edge" | "end";
  strips: Array<{ species: string; z0: number; z1: number; seed: number }>;
  blocks?: Array<{ species: string; x0: number; x1: number; z0: number; z1: number; seed: number }>;
  /** End-grain crosspieces at the ends (breadboards) are their own panels. */
  grainAlong: "x" | "z";
  sawn: Sawn;
  epoxy?: { color: string; opacity: number };
  groove?: { insetIn: number; widthIn: number };
};

export type GlueUp = {
  id: string;
  name: string;
  kind: "panel" | "lamination" | "frame" | "blocks" | "box" | "blank";
  partIds: string[];
  /** Glue lines and how long and deep each is (for glue, clamps and the time to spread it). */
  lines: number;
  lineIn: number;
  depthIn: number;
  /** The assembly's size across the clamps (a panel's width) and along. */
  acrossIn: number;
  alongIn: number;
};

export type ConnectionKind =
  | "leg-apron" | "leg-stretcher" | "stretcher-stretcher" | "top-base" | "panel-edge" | "breadboard"
  | "post-foot" | "post-arm" | "trestle-beam" | "column-foot" | "column-cleat" | "feet-lap"
  | "box-corner" | "box-bottom" | "box-lid" | "box-divider" | "splayed-leg" | "steel-top"
  | "shelf-rail" | "shelf-dado" | "waterfall-mitre";

export type Connection = {
  id: string;
  kind: ConnectionKind;
  a: string;
  b: string;
  /** How many of this joint the piece has. */
  count: number;
  /** The thinner member's thickness and the joint's height — what joints are sized from. */
  memberT: number;
  memberW: number;
  /** For the top: the length the fasteners run along, and the top's width they must let move. */
  runIn?: number;
  note?: string;
};

export type Model = {
  parts: Part[];
  panels: Panel[];
  glueUps: GlueUp[];
  connections: Connection[];
  size: { l: number; w: number; h: number };
  /** Every surface that is sanded and finished, square feet (both faces of a top, the exposed faces of the base). */
  finishSqFt: number;
  /** The top's plan area, square feet. */
  topSqFt: number;
  /** A table top: its width, the boards across it and why that many. */
  topBoards: { count: number; widthIn: number; why: string } | null;
  river: { areaSqIn: number; volumeCuIn: number; avgIn: number; minIn: number; maxIn: number } | null;
  notes: string[];
};

// ── Small helpers ────────────────────────────────────────────────────────────────────────────────────────────────

/** A small deterministic random sequence: the same seed draws the same river and the same grain every time. */
export function rng(seed: number): () => number {
  let a = (Math.floor(seed) * 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const X: Vec3 = [1, 0, 0];
const Y: Vec3 = [0, 1, 0];
const Z: Vec3 = [0, 0, 1];
const NX: Vec3 = [-1, 0, 0];

export function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function norm(a: Vec3): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

/** Lying flat, length along X. */
const flatX = (c: Vec3): Placement => ({ c, u: X, v: Y });
/** Lying flat, length along Z (a breadboard, a cleat across the table). */
const flatZ = (c: Vec3): Placement => ({ c, u: Z, v: Y });
/** Standing up, length along Y. Its thickness on X, its width on Z. */
const upright = (c: Vec3, align?: [number, number]): Placement => ({ c, u: Y, v: X, ...(align ? { align } : {}) });
/** On edge along X: thickness across Z, width up. */
const edgeX = (c: Vec3): Placement => ({ c, u: X, v: Z });
/** On edge along Z: thickness across X, width up. */
const edgeZ = (c: Vec3): Placement => ({ c, u: Z, v: NX });

export function rectOutline(l: number, w: number): Pt[] {
  return [[-l / 2, -w / 2], [l / 2, -w / 2], [l / 2, w / 2], [-l / 2, w / 2]];
}

export function roundedOutline(l: number, w: number, r: number, seg = 8): Pt[] {
  const rr = clamp(r, 0, Math.min(l, w) / 2 - 0.01);
  if (rr < 0.05) return rectOutline(l, w);
  const out: Pt[] = [];
  const corners: Array<[number, number, number]> = [[l / 2 - rr, -w / 2 + rr, -Math.PI / 2], [l / 2 - rr, w / 2 - rr, 0], [-l / 2 + rr, w / 2 - rr, Math.PI / 2], [-l / 2 + rr, -w / 2 + rr, Math.PI]];
  for (const [cx, cz, a0] of corners) for (let i = 0; i <= seg; i++) {
    const a = a0 + (i / seg) * (Math.PI / 2);
    out.push([cx + rr * Math.cos(a), cz + rr * Math.sin(a)]);
  }
  return out;
}

export function ellipseOutline(l: number, w: number, seg = 72): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    out.push([(l / 2) * Math.cos(a), (w / 2) * Math.sin(a)]);
  }
  return out;
}

export function polygonArea(pts: readonly Pt[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[(i + 1) % pts.length];
    s += x1 * z2 - x2 * z1;
  }
  return Math.abs(s) / 2;
}

function perimeter(pts: readonly Pt[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[(i + 1) % pts.length];
    s += Math.hypot(x2 - x1, z2 - z1);
  }
  return s;
}

function topOutline(t: TableDesign): Pt[] {
  const { lengthIn: L, widthIn: W } = t;
  if (t.top.shape === "round") return ellipseOutline(L, L);
  if (t.top.shape === "oval") return ellipseOutline(L, W);
  if (t.top.shape === "rounded") return roundedOutline(L, W, t.top.cornerIn);
  return rectOutline(L, W);
}

/** How big the edge profile is drawn and cut. */
export function edgeSize(e: EdgeProfile, thick: number): number {
  if (e === "square") return 0;
  if (e === "eased") return 0.0625;
  if (e === "roundover") return Math.min(0.25, thick / 3);
  if (e === "chamfer") return Math.min(0.1875, thick / 4);
  return Math.min(0.5, thick / 2.5);
}

// ── The top's boards: as many as the shop's jointer and planer can take ──────────────────────────────────────────

/** The widest board a top should be glued from: the jointer's width and the planer's (less what is taken off the
 *  board's edges), and never past 7 in. — wide flat-sawn boards cup, which is why tops are glued from narrower ones. */
export function topBoardsFor(widthIn: number, shop: ShopProfile | null, wanted: number): { count: number; widthIn: number; why: string } {
  if (wanted > 0) return { count: wanted, widthIn: widthIn / wanted, why: "Your choice." };
  const allow = shop?.setup.widthAllowanceIn ?? 0.25;
  const limits: Array<{ v: number; why: string }> = [{ v: 7, why: "boards over about 7 in. wide cup more as the seasons change" }];
  if (shop) {
    const j = capacity(shop, "jointer", "widthIn");
    if (j.state === "known") limits.push({ v: j.value - allow, why: `your ${j.value} in. jointer face-joints a board that wide` });
    const p = capacity(shop, "planer", "widthIn");
    if (p.state === "known") limits.push({ v: p.value - allow, why: `your ${p.value} in. planer` });
  }
  const best = limits.reduce((a, b) => (b.v < a.v ? b : a));
  const count = Math.max(widthIn > best.v ? 2 : 1, Math.ceil(widthIn / best.v - 1e-9));
  return { count, widthIn: widthIn / count, why: `${count} boards of about ${roundTo(widthIn / count, 2)} in.: ${best.why}.` };
}

// ── The river and the slabs ──────────────────────────────────────────────────────────────────────────────────────

/** The river's centre line and half-widths along the length, and the slabs' live edges. */
export function riverShape(t: TableDesign, samples = 160): { xs: number[]; lo: number[]; hi: number[]; outerLo: number[]; outerHi: number[] } {
  const L = t.lengthIn;
  const W = t.widthIn;
  const r = t.top.river;
  const rand = rng(r.seed);
  const ph1 = rand() * Math.PI * 2;
  const ph2 = rand() * Math.PI * 2;
  const ph3 = rand() * Math.PI * 2;
  const k1 = 1 + Math.floor(rand() * 2);
  const xs: number[] = [];
  const lo: number[] = [];
  const hi: number[] = [];
  const outerLo: number[] = [];
  const outerHi: number[] = [];
  // the river may wander, but leaves each slab at least a quarter of the width
  const roomEach = Math.max(0, W / 2 - W / 4 - r.maxIn / 2);
  const amp = Math.min(roomEach, W * 0.12);
  // a live bank wanders in long curves with a little fine wiggle — never sharp steps
  const bank = (x: number, ph: number) => 0.42 * Math.sin((x / L) * Math.PI * 9 + ph) + 0.16 * Math.sin((x / L) * Math.PI * 23 + ph * 1.7) + 0.06 * Math.sin((x / L) * Math.PI * 61 + ph * 2.3);
  for (let i = 0; i <= samples; i++) {
    const x = -L / 2 + (i / samples) * L;
    const s = i / samples;
    const centre = amp * Math.sin(s * Math.PI * k1 + ph1) * Math.sin(s * Math.PI);
    const width = r.minIn + (r.maxIn - r.minIn) * (0.5 + 0.5 * Math.sin(s * Math.PI * 2 + ph2));
    // live banks: in and out a little, never narrower than the minimum
    let a = centre - width / 2 - clamp(bank(x, ph3), -0.6, 0.6);
    let b = centre + width / 2 + clamp(bank(x, ph3 + 2.1), -0.6, 0.6);
    if (b - a < r.minIn) {
      const mid = (a + b) / 2;
      a = mid - r.minIn / 2;
      b = mid + r.minIn / 2;
    }
    lo.push(a);
    hi.push(b);
    xs.push(x);
    const live = (ph: number) => (r.liveOuter ? clamp(0.9 + 0.7 * Math.sin((x / L) * Math.PI * 6 + ph) + 0.3 * Math.sin((x / L) * Math.PI * 19 + ph), 0, 1.8) : 0);
    outerLo.push(-W / 2 + live(ph1 + 0.5));
    outerHi.push(W / 2 - live(ph2 + 0.9));
  }
  return { xs, lo, hi, outerLo, outerHi };
}

/** One live-edge slab across the whole width: its two edges wander in up to 1 3/4 in. */
export function slabShape(t: TableDesign, samples = 120): Pt[] {
  const L = t.lengthIn;
  const W = t.widthIn;
  const rand = rng(t.top.slabSeed);
  const p1 = rand() * 6.28;
  const p2 = rand() * 6.28;
  const edge = (s: number, p: number) => clamp(0.85 + 0.6 * Math.sin(s * Math.PI * 3 + p) + 0.35 * Math.sin(s * Math.PI * 11 + p * 2), 0, 1.75);
  const front: Pt[] = [];
  const back: Pt[] = [];
  for (let i = 0; i <= samples; i++) {
    const s = i / samples;
    const x = -L / 2 + s * L;
    front.push([x, -W / 2 + edge(s, p1)]);
    back.push([x, W / 2 - edge(s, p2)]);
  }
  return [...front, ...back.reverse()];
}

// ── The table ────────────────────────────────────────────────────────────────────────────────────────────────────

/** Parts thicker than this are glued up from 8/4 boards (finished 1 3/4 in.), the thickness lumber yards stock most. */
export const LAMINATE_OVER_IN = 1.75;

function lamOf(t: number): Part["lam"] | undefined {
  if (t <= LAMINATE_OVER_IN + 1e-6) return undefined;
  const layers = Math.ceil(t / LAMINATE_OVER_IN - 1e-9);
  return { layers, layerT: roundTo(t / layers, 4) };
}

/** A lower shelf: boards glued into a panel, drawn as one (like the top), resting on (or let into) what `on` names. */
function shelfPanel(parts: Part[], panels: Panel[], glueUps: GlueUp[], connections: Connection[], shop: ShopProfile | null, o: { wood: string; l: number; w: number; t: number; y: number; on: string; seed: number; dado?: boolean }) {
  const tb = topBoardsFor(o.w, shop, 0);
  const strips: Panel["strips"] = [];
  for (let i = 0; i < tb.count; i++) strips.push({ species: o.wood, z0: -o.w / 2 + i * tb.widthIn, z1: -o.w / 2 + (i + 1) * tb.widthIn, seed: o.seed * 17 + i * 5 + 3 });
  parts.push({ id: "shelf", name: "Shelf board", role: "shelf", species: o.wood, material: "wood", t: o.t, w: roundTo(tb.widthIn, 4), l: o.l, qty: tb.count, shape: { type: "box" }, placements: strips.map((s) => flatX([0, o.y, (s.z0 + s.z1) / 2])), grain: "long", sawn: "flat", panel: "shelf" });
  panels.push({ id: "shelf", name: "Shelf", c: [0, o.y, 0], outline: rectOutline(o.l, o.w), thick: o.t, material: "wood", edge: "eased", edgeIn: 0.0625, look: "long", strips, grainAlong: "x", sawn: "flat" });
  if (tb.count > 1) glueUps.push({ id: "g-shelf", name: "Shelf", kind: "panel", partIds: ["shelf"], lines: tb.count - 1, lineIn: o.l, depthIn: o.t, acrossIn: o.w, alongIn: o.l });
  connections.push({ id: "c-shelf", kind: o.dado ? "shelf-dado" : "shelf-rail", a: "shelf", b: o.on, count: 2, memberT: o.t, memberW: o.w, runIn: o.l });
}

/**
 * THE WATERFALL (2026-11-24). The top folds down both ends: the boards are glued into ONE long panel (the top's length
 * and both sides' heights), flattened, then cut into three at 45° and folded up — so each board's grain runs on over
 * both corners. Drawn as each board's three pieces (the top and the two sides, mitred), the cut list cuts the long
 * boards they come from.
 */
function waterfallModel(d: WoodDesign, shop: ShopProfile | null): Model {
  const t = d.table;
  const L = t.lengthIn;
  const W = t.widthIn;
  const H = t.heightIn;
  const T = t.top.thickIn;
  const wood = d.species;
  const tb = topBoardsFor(W, shop, t.top.boards);
  const parts: Part[] = [];
  const panels: Panel[] = [];
  const glueUps: GlueUp[] = [];
  const connections: Connection[] = [];
  const notes: string[] = [];
  const zs: number[] = [];
  for (let i = 0; i < tb.count; i++) zs.push(-W / 2 + (i + 0.5) * tb.widthIn);
  const seeds = zs.map((_, i) => d.table.top.slabSeed * 31 + i * 7);
  // the long panel: the top, both sides, and 1/2 in. for each of the two 45° cuts
  const longL = roundTo(L + 2 * H + 1, 4);
  parts.push({ id: "wf-panel", name: "Waterfall board", role: "top-board", species: wood, material: "wood", t: T, w: roundTo(tb.widthIn, 4), l: longL, qty: tb.count, shape: { type: "box" }, placements: [], grain: "long", sawn: t.top.sawn, note: "Glued into one long panel; the top and both sides are cut from it, so the grain runs on round both corners." });
  parts.push({ id: "wf-top", name: "Top", role: "top-board", species: wood, material: "wood", t: T, w: roundTo(tb.widthIn, 4), l: L, qty: tb.count, shape: { type: "outline", plane: "xy", pts: [[-L / 2 + T, -T / 2], [L / 2 - T, -T / 2], [L / 2, T / 2], [-L / 2, T / 2]] }, placements: zs.map((z) => flatX([0, H - T / 2, z])), grain: "long", sawn: t.top.sawn, drawOnly: true, seeds });
  const falls: Placement[] = [];
  const fallSeeds: number[] = [];
  for (const sx of [-1, 1]) zs.forEach((z, i) => {
    falls.push({ c: [sx * (L / 2 - T / 2), H / 2, z], u: Y, v: [sx, 0, 0] });
    fallSeeds.push(seeds[i]);
  });
  parts.push({ id: "wf-fall", name: "Waterfall side", role: "fall", species: wood, material: "wood", t: T, w: roundTo(tb.widthIn, 4), l: H, qty: 2 * tb.count, shape: { type: "outline", plane: "xy", pts: [[-H / 2, -T / 2], [H / 2 - T, -T / 2], [H / 2, T / 2], [-H / 2, T / 2]] }, placements: falls, grain: "long", sawn: t.top.sawn, drawOnly: true, seeds: fallSeeds });
  if (tb.count > 1) {
    glueUps.push({ id: "g-top", name: "Long panel (top and both sides)", kind: "panel", partIds: ["wf-panel"], lines: tb.count - 1, lineIn: longL, depthIn: T, acrossIn: W, alongIn: longL });
    connections.push({ id: "c-panel", kind: "panel-edge", a: "wf-panel", b: "wf-panel", count: tb.count - 1, memberT: T, memberW: T, runIn: longL });
  }
  connections.push({ id: "c-wf", kind: "waterfall-mitre", a: "wf-top", b: "wf-fall", count: 2, memberT: T, memberW: W, runIn: W });
  glueUps.push({ id: "g-wf", name: "The mitred corners", kind: "frame", partIds: ["wf-top", "wf-fall"], lines: 2, lineIn: W, depthIn: roundTo(T * Math.SQRT2, 4), acrossIn: L + 2, alongIn: H });
  if (t.shelf.on) {
    // let into a dado in each side, a third of the side's thickness deep
    const dado = roundTo(T / 3, 4);
    shelfPanel(parts, panels, glueUps, connections, shop, { wood, l: roundTo(L - 2 * T + 2 * dado, 4), w: roundTo(W - 1, 4), t: t.shelf.thickIn, y: t.shelf.heightIn - t.shelf.thickIn / 2, on: "wf-fall", seed: d.table.top.slabSeed, dado: true });
  } else if (L > 40) notes.push("A waterfall stands on its two sides only: past about 40 in. long it can rack sideways — a shelf let into the sides, or a recessed rail under the top, stiffens it (a rule of thumb).");
  notes.push("The top and both sides are cut from one long glued panel and folded at 45°: the grain runs on unbroken over the corners.");
  const area = L * W + 2 * H * W;
  const finish = (2 * area + 2 * (L + 2 * H) * T) / 144 + (t.shelf.on ? (2 * (L - 2 * T) * (W - 1)) / 144 : 0);
  return {
    parts, panels, glueUps, connections,
    size: { l: L, w: W, h: H },
    finishSqFt: roundTo(finish, 2),
    topSqFt: roundTo((L * W) / 144, 2),
    topBoards: { ...tb, why: `${tb.why} Glued as one long panel, ${fmtIn(longL)}, then cut into the top and both sides.` },
    river: null, notes,
  };
}

function tableModel(d: WoodDesign, shop: ShopProfile | null): Model {
  const t = d.table;
  if (t.base.style === "waterfall") return waterfallModel(d, shop);
  const L = t.lengthIn;
  const W = t.widthIn;
  const H = t.heightIn;
  const T = t.top.thickIn;
  const topY = H - T / 2;
  const underY = H - T;
  const wood = d.species;
  const baseWood = baseSpecies(d);
  const parts: Part[] = [];
  const panels: Panel[] = [];
  const glueUps: GlueUp[] = [];
  const connections: Connection[] = [];
  const notes: string[] = [];
  const edgeIn = edgeSize(t.top.edge, T);
  let topBoards: Model["topBoards"] = null;
  let river: Model["river"] = null;
  const outline = t.top.kind === "boards" ? topOutline(t) : t.top.kind === "slab" ? slabShape(t) : rectOutline(L, W);

  // ── The top
  if (t.top.kind === "boards") {
    const bb = t.top.breadboard && t.top.shape !== "round" && t.top.shape !== "oval";
    const fieldL = bb ? L - 2 * t.top.breadboardIn : L;
    const tb = topBoardsFor(W, shop, t.top.boards);
    topBoards = tb;
    const ids: string[] = [];
    const strips: Panel["strips"] = [];
    for (let i = 0; i < tb.count; i++) {
      const z0 = -W / 2 + i * tb.widthIn;
      strips.push({ species: wood, z0, z1: z0 + tb.widthIn, seed: d.table.top.slabSeed * 31 + i * 7 });
    }
    parts.push({ id: "top", name: "Top board", role: "top-board", species: wood, material: "wood", t: T, w: roundTo(tb.widthIn, 4), l: fieldL, qty: tb.count, shape: { type: "box" }, placements: strips.map((s) => flatX([0, topY, (s.z0 + s.z1) / 2])), grain: "long", sawn: t.top.sawn, panel: "top" });
    ids.push("top");
    panels.push({ id: "top", name: "Top", c: [0, topY, 0], outline: bb ? rectOutline(fieldL, W) : outline, thick: T, material: "wood", edge: bb ? "square" : t.top.edge, edgeIn: bb ? 0 : edgeIn, look: "long", strips, grainAlong: "x", sawn: t.top.sawn });
    if (tb.count > 1) {
      glueUps.push({ id: "g-top", name: "Top", kind: "panel", partIds: ["top"], lines: tb.count - 1, lineIn: fieldL, depthIn: T, acrossIn: W, alongIn: fieldL });
      connections.push({ id: "c-panel", kind: "panel-edge", a: "top", b: "top", count: tb.count - 1, memberT: T, memberW: T, runIn: fieldL });
    }
    if (bb) {
      const bbW = t.top.breadboardIn;
      const bbWood = d.accent ?? wood;
      parts.push({ id: "breadboard", name: "Breadboard end", role: "breadboard", species: bbWood, material: "wood", t: T, w: bbW, l: W, qty: 2, shape: { type: "box" }, placements: [flatZ([-(L / 2 - bbW / 2), topY, 0]), flatZ([L / 2 - bbW / 2, topY, 0])], grain: "long", sawn: t.top.sawn, panel: "bb" });
      for (const side of [-1, 1]) panels.push({ id: `bb${side}`, name: "Breadboard end", c: [side * (L / 2 - bbW / 2), topY, 0], outline: rectOutline(bbW, W), thick: T, material: "wood", edge: t.top.edge, edgeIn, look: "long", strips: [{ species: bbWood, z0: -W / 2, z1: W / 2, seed: 900 + side }], grainAlong: "z", sawn: t.top.sawn });
      connections.push({ id: "c-bb", kind: "breadboard", a: "top", b: "breadboard", count: 2, memberT: T, memberW: W, runIn: W });
      notes.push("Breadboard ends hold the top flat across its ends; only their middle is glued — the outer pegs ride in slots so the top can still move.");
    }
  } else if (t.top.kind === "slab") {
    parts.push({ id: "slab", name: "Live-edge slab", role: "slab", species: wood, material: "wood", t: T, w: W, l: L, qty: 1, shape: { type: "outline", plane: "xz", pts: outline }, placements: [flatX([0, topY, 0])], grain: "long", sawn: "flat", panel: "top", fromSlab: true });
    panels.push({ id: "top", name: "Slab", c: [0, topY, 0], outline, thick: T, material: "wood", edge: t.top.edge, edgeIn, look: "long", strips: [{ species: wood, z0: -W / 2, z1: W / 2, seed: t.top.slabSeed }], grainAlong: "x", sawn: "flat" });
  } else {
    const rs = riverShape(t);
    const a: Pt[] = [];
    const b: Pt[] = [];
    const e1: Pt[] = [];
    const e2: Pt[] = [];
    rs.xs.forEach((x, i) => {
      a.push([x, rs.outerLo[i]]);
      e1.push([x, rs.lo[i]]);
      e2.push([x, rs.hi[i]]);
      b.push([x, rs.outerHi[i]]);
    });
    const slabA: Pt[] = [...a, ...e1.slice().reverse()];
    const slabB: Pt[] = [...e2, ...b.slice().reverse()];
    const epoxy: Pt[] = [...e1, ...e2.slice().reverse()];
    const widthsA = rs.xs.map((_, i) => rs.lo[i] - rs.outerLo[i]);
    const widthsB = rs.xs.map((_, i) => rs.outerHi[i] - rs.hi[i]);
    const riverW = rs.xs.map((_, i) => rs.hi[i] - rs.lo[i]);
    const area = polygonArea(epoxy);
    river = { areaSqIn: area, volumeCuIn: area * T, avgIn: area / L, minIn: Math.min(...riverW), maxIn: Math.max(...riverW) };
    parts.push({ id: "slab-a", name: "Slab, front", role: "slab", species: wood, material: "wood", t: T, w: roundTo(Math.max(...widthsA), 2), l: L, qty: 1, shape: { type: "outline", plane: "xz", pts: slabA }, placements: [flatX([0, topY, 0])], grain: "long", sawn: "flat", panel: "slab-a", fromSlab: true });
    parts.push({ id: "slab-b", name: "Slab, back", role: "slab", species: wood, material: "wood", t: T, w: roundTo(Math.max(...widthsB), 2), l: L, qty: 1, shape: { type: "outline", plane: "xz", pts: slabB }, placements: [flatX([0, topY, 0])], grain: "long", sawn: "flat", panel: "slab-b", fromSlab: true });
    panels.push({ id: "slab-a", name: "Slab, front", c: [0, topY, 0], outline: slabA, thick: T, material: "wood", edge: t.top.edge, edgeIn, look: "long", strips: [{ species: wood, z0: -W / 2, z1: Math.max(...rs.lo), seed: t.top.river.seed * 13 }], grainAlong: "x", sawn: "flat" });
    panels.push({ id: "slab-b", name: "Slab, back", c: [0, topY, 0], outline: slabB, thick: T, material: "wood", edge: t.top.edge, edgeIn, look: "long", strips: [{ species: wood, z0: Math.min(...rs.hi), z1: W / 2, seed: t.top.river.seed * 17 }], grainAlong: "x", sawn: "flat" });
    panels.push({ id: "river", name: "River", c: [0, topY, 0], outline: epoxy, thick: T, material: "epoxy", edge: t.top.edge, edgeIn, look: "long", strips: [], grainAlong: "x", sawn: "flat", epoxy: { color: t.top.river.color, opacity: t.top.river.opacity } });
    notes.push("The slabs are set in a mould with their live edges facing each other; the river is poured between them.");
  }

  // ── The base
  const style = t.base.style;
  const legTop = underY;
  if (style === "legs") {
    const s = t.legs.sizeIn;
    // under an oval or a round top the legs are set in until their outside corners stand under it (2026-11-24): at
    // the form's own set-in they would stand out past the curve
    let inset = t.legs.insetIn;
    if (t.top.kind === "boards" && (t.top.shape === "oval" || t.top.shape === "round")) {
      const a = L / 2;
      const b = W / 2;
      const under = (i: number) => ((a - i) / a) ** 2 + ((b - i) / b) ** 2 <= 1;
      let need = 0;
      while (!under(need) && need < Math.min(a, b) - s) need += 0.25;
      if (need + 0.75 > inset) {
        inset = roundTo(need + 0.75, 2);
        notes.push(`Under the ${t.top.shape} top the legs are set in ${fmtIn(inset)} so they stand under it.`);
      }
    }
    const splay = t.legs.style === "splayed" ? (t.legs.splayDeg * Math.PI) / 180 : 0;
    const legL = roundTo(legTop / Math.cos(splay), 4);
    const xC = L / 2 - inset - s / 2;
    const zC = W / 2 - inset - s / 2;
    const apronOn = t.aprons.on;
    const aH = t.aprons.heightIn;
    const aT = t.aprons.thickIn;
    const ls = t.legs.style;
    const shapedBelow = ls === "tapered" || ls === "curved" || ls === "round";
    // the leg stays square where the apron meets it (the joint wants flat faces); a curve or a turning starts below
    const straightIn = shapedBelow && apronOn ? Math.min(legL - 1, aH + 1) : ls === "curved" ? Math.min(legL * 0.2, 3) : 0;
    const r = t.legs.roundIn;
    const curve = t.legs.curveIn;
    const bendY = ls === "curved" ? (t.legs.curveTo === "sides" ? 0 : t.legs.curveTo === "corners" ? curve / Math.SQRT2 : curve) : 0;
    const bendZ = ls === "curved" ? (t.legs.curveTo === "ends" ? 0 : t.legs.curveTo === "corners" ? curve / Math.SQRT2 : curve) : 0;
    const swept = ls === "curved" || ls === "round" || (ls === "tapered" && r > 0);
    const shape: Shape = swept
      ? { type: "sweep", straightIn, size: s, endSize: t.legs.taperToIn, bendY, bendZ, radiusIn: r, roundBelow: ls === "round" }
      : ls === "tapered" ? { type: "taper", straightIn, endT: t.legs.taperToIn, endW: t.legs.taperToIn } : { type: "box" };
    // a curved leg is sawn from a blank as wide as the leg plus its sweep (in each direction it sweeps)
    const blankT = roundTo(s + bendY, 4);
    const blankW = roundTo(s + bendZ, 4);
    const legPl: Placement[] = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      if (splay > 0) {
        const k = Math.sin(splay) / Math.SQRT2;
        const u = norm([-sx * k, Math.cos(splay), -sz * k]);
        const top: Vec3 = [sx * xC, legTop, sz * zC];
        // local y: world X made square to the leg's axis
        const v = norm([1 - u[0] * u[0], -u[0] * u[1], -u[0] * u[2]]);
        legPl.push({ c: [top[0] - (u[0] * legL) / 2, top[1] - (u[1] * legL) / 2, top[2] - (u[2] * legL) / 2], u, v });
      } else {
        // local y is world X, local z is world −Z: the outer faces stay plumb, the inside ones taper
        legPl.push(upright([sx * xC, legL / 2, sz * zC], [sx, -sz]));
      }
    }
    const legT = Math.min(blankT, blankW);
    const legW = Math.max(blankT, blankW);
    parts.push({
      id: "leg", name: "Leg", role: "leg", species: baseWood, material: "wood", t: legT, w: legW, l: legL, qty: 4, shape, placements: legPl, grain: "long", sawn: "rift", lam: lamOf(legT),
      ...(r > 0 && ls !== "round" && !swept ? { radiusIn: r } : {}),
      ...(ls === "curved" ? { note: `Sawn from a ${fmtIn(legT)} × ${fmtIn(legW)} blank: the curve sweeps the foot ${fmtIn(curve)} out${t.legs.curveTo === "corners" ? " toward the corner (two curves, one on each outside face)" : t.legs.curveTo === "ends" ? " toward the ends" : " toward the sides"}.` } : ls === "round" ? { note: `Turned round below a ${fmtIn(straightIn)} square block, tapering to ${fmtIn(t.legs.taperToIn)} at the foot.` } : {}),
    });
    if (lamOf(legT)) glueUps.push({ id: "g-leg", name: "Leg blanks", kind: "lamination", partIds: ["leg"], lines: (lamOf(legT)!.layers - 1) * 4, lineIn: legL, depthIn: legW, acrossIn: legT, alongIn: legL });
    if (splay > 0) notes.push("Splayed legs meet the aprons at a compound angle: the most exacting joint in this design.");
    if (ls === "curved") notes.push("Curved legs are sawn on the band saw from a template, the joints cut first while the blank is still square.");
    if (ls === "round") notes.push("Round legs are turned on a lathe below a square top block that takes the apron joint.");
    if (apronOn) {
      const longL = roundTo(2 * xC - s, 4);
      const shortL = roundTo(2 * zC - s, 4);
      const y = legTop - aH / 2;
      const zOff = W / 2 - inset - t.aprons.setbackIn - aT / 2;
      const xOff = L / 2 - inset - t.aprons.setbackIn - aT / 2;
      parts.push({ id: "apron-long", name: "Apron, long", role: "apron", species: baseWood, material: "wood", t: aT, w: aH, l: longL, qty: 2, shape: { type: "box" }, placements: [edgeX([0, y, -zOff]), edgeX([0, y, zOff])], grain: "long", sawn: "flat" });
      parts.push({ id: "apron-short", name: "Apron, end", role: "apron", species: baseWood, material: "wood", t: aT, w: aH, l: shortL, qty: 2, shape: { type: "box" }, placements: [edgeZ([-xOff, y, 0]), edgeZ([xOff, y, 0])], grain: "long", sawn: "flat" });
      connections.push({ id: "c-leg-apron", kind: splay > 0 ? "splayed-leg" : "leg-apron", a: "leg", b: "apron-long", count: 8, memberT: aT, memberW: aH });
      connections.push({ id: "c-top", kind: "top-base", a: "top", b: "apron-long", count: 0, memberT: aT, memberW: aH, runIn: longL, note: `${shortL}` });
      glueUps.push({ id: "g-base", name: "Base (legs and aprons)", kind: "frame", partIds: ["leg", "apron-long", "apron-short"], lines: 8, lineIn: aH, depthIn: aT, acrossIn: Math.max(longL, shortL) + 2 * s, alongIn: legTop });
      const knee = legTop - aH;
      if ((t.use === "dining" || t.use === "kitchen" || t.use === "desk") && knee < 24) notes.push(`Knee room under the apron is ${roundTo(knee, 2)} in.: under about 24 in. feels tight at a ${t.use === "desk" ? "desk" : "table"} (a rule of thumb).`);
    } else {
      connections.push({ id: "c-top", kind: "top-base", a: "top", b: "leg", count: 4, memberT: s, memberW: s, runIn: 0 });
      notes.push("Without aprons the legs hold only by their joint into the top: keep them short or add a stretcher.");
    }
    if (t.shelf.on) {
      // the shelf rides on two rails between the legs, its top face at the shelf height; the rails are the stretchers
      const rT = Math.max(0.875, t.stretcher.thickIn);
      const rW = Math.max(1.75, t.stretcher.widthIn);
      const shT = t.shelf.thickIn;
      const railY = t.shelf.heightIn - shT - rW / 2;
      const railL = roundTo(2 * xC - s, 4);
      parts.push({ id: "shelf-rail", name: "Shelf rail", role: "shelf-rail", species: baseWood, material: "wood", t: rT, w: rW, l: railL, qty: 2, shape: { type: "box" }, placements: [edgeX([0, railY, -zC]), edgeX([0, railY, zC])], grain: "long", sawn: "flat" });
      connections.push({ id: "c-leg-rail", kind: "leg-stretcher", a: "leg", b: "shelf-rail", count: 4, memberT: rT, memberW: rW });
      shelfPanel(parts, panels, glueUps, connections, shop, { wood: baseWood, l: roundTo(2 * xC - s - 0.125, 4), w: roundTo(2 * zC + rT, 4), t: shT, y: t.shelf.heightIn - shT / 2, on: "shelf-rail", seed: d.table.top.slabSeed });
    } else if (t.stretcher.style !== "none") {
      const sT = t.stretcher.thickIn;
      const sW = t.stretcher.widthIn;
      const y = t.stretcher.heightIn;
      const shortL = roundTo(2 * zC - s, 4);
      const longL = roundTo(2 * xC - s, 4);
      parts.push({ id: "stretcher-end", name: "Stretcher, end", role: "stretcher", species: baseWood, material: "wood", t: sT, w: sW, l: shortL, qty: 2, shape: { type: "box" }, placements: [edgeZ([-xC, y, 0]), edgeZ([xC, y, 0])], grain: "long", sawn: "flat" });
      connections.push({ id: "c-leg-str", kind: "leg-stretcher", a: "leg", b: "stretcher-end", count: 4, memberT: sT, memberW: sW });
      if (t.stretcher.style === "h") {
        const midL = roundTo(2 * xC - sT, 4);
        parts.push({ id: "stretcher-mid", name: "Stretcher, centre", role: "stretcher", species: baseWood, material: "wood", t: sT, w: sW, l: midL, qty: 1, shape: { type: "box" }, placements: [edgeX([0, y, 0])], grain: "long", sawn: "flat" });
        connections.push({ id: "c-str-str", kind: "stretcher-stretcher", a: "stretcher-mid", b: "stretcher-end", count: 2, memberT: sT, memberW: sW });
      } else {
        parts.push({ id: "stretcher-long", name: "Stretcher, long", role: "stretcher", species: baseWood, material: "wood", t: sT, w: sW, l: longL, qty: 2, shape: { type: "box" }, placements: [edgeX([0, y, -zC]), edgeX([0, y, zC])], grain: "long", sawn: "flat" });
        connections.push({ id: "c-leg-str2", kind: "leg-stretcher", a: "leg", b: "stretcher-long", count: 4, memberT: sT, memberW: sW });
      }
    }
  } else if (style === "trestle") {
    const tr = t.trestle;
    const xE = L / 2 - tr.insetIn;
    const footL = roundTo(W - 6, 4);
    const armL = roundTo(W - 8, 4);
    const postH = roundTo(legTop - 2 * tr.footHIn, 4);
    const pl = (y: number) => [-xE, xE].map((x): Placement => ({ c: [x, y, 0], u: Z, v: X }));
    parts.push({ id: "foot", name: "Trestle foot", role: "foot", species: baseWood, material: "wood", t: tr.thickIn, w: tr.footHIn, l: footL, qty: 2, shape: { type: "box" }, placements: pl(tr.footHIn / 2), grain: "long", sawn: "flat", lam: lamOf(tr.thickIn) });
    parts.push({ id: "arm", name: "Trestle top rail", role: "arm", species: baseWood, material: "wood", t: tr.thickIn, w: tr.footHIn, l: armL, qty: 2, shape: { type: "box" }, placements: pl(legTop - tr.footHIn / 2), grain: "long", sawn: "flat", lam: lamOf(tr.thickIn) });
    parts.push({ id: "post", name: "Trestle post", role: "post", species: baseWood, material: "wood", t: tr.thickIn, w: tr.postWIn, l: postH, qty: 2, shape: { type: "box" }, placements: [-xE, xE].map((x) => upright([x, tr.footHIn + postH / 2, 0])), grain: "long", sawn: "flat", lam: lamOf(tr.thickIn) });
    const beamY = tr.footHIn + postH * 0.4;
    const through = tr.knockDown ? 0 : 2;
    const beamL = roundTo(2 * xE - tr.thickIn, 4);
    parts.push({ id: "beam", name: "Trestle stretcher", role: "beam", species: baseWood, material: "wood", t: tr.stretcherThickIn, w: tr.stretcherHIn, l: beamL, qty: 1, shape: { type: "box" }, placements: [edgeX([0, beamY, 0])], grain: "long", sawn: "flat", lam: lamOf(tr.stretcherThickIn), ...(through ? { drawL: roundTo(beamL + 2 * (tr.thickIn + through), 4) } : {}), note: through ? "Through-tenons stand 2 in. proud of each post, wedged with a key." : "Bolted to the posts with bed bolts: it comes apart for moving." });
    connections.push({ id: "c-post-foot", kind: "post-foot", a: "post", b: "foot", count: 2, memberT: tr.thickIn, memberW: tr.postWIn });
    connections.push({ id: "c-post-arm", kind: "post-arm", a: "post", b: "arm", count: 2, memberT: tr.thickIn, memberW: tr.postWIn });
    connections.push({ id: "c-beam", kind: "trestle-beam", a: "beam", b: "post", count: 2, memberT: tr.stretcherThickIn, memberW: tr.stretcherHIn, note: tr.knockDown ? "bolted" : "through" });
    connections.push({ id: "c-top", kind: "top-base", a: "top", b: "arm", count: 0, memberT: tr.thickIn, memberW: tr.footHIn, runIn: armL });
    glueUps.push({ id: "g-trestle", name: "Trestle ends", kind: "frame", partIds: ["foot", "post", "arm"], lines: 4, lineIn: tr.postWIn, depthIn: tr.thickIn, acrossIn: footL, alongIn: legTop });
  } else if (style === "pedestal") {
    const p = t.pedestal;
    const span = Math.min(L, W);
    const footL = roundTo(span * 0.72, 4);
    const cleatL = roundTo(span * 0.6, 4);
    const colH = roundTo(legTop - p.footHIn - 2, 4);
    parts.push({ id: "column", name: "Pedestal column", role: "column", species: baseWood, material: "wood", t: p.columnIn, w: p.columnIn, l: colH, qty: 1, shape: { type: "box" }, placements: [upright([0, p.footHIn + colH / 2, 0])], grain: "long", sawn: "flat", lam: lamOf(p.columnIn) });
    parts.push({ id: "foot", name: "Pedestal foot", role: "foot", species: baseWood, material: "wood", t: p.thickIn, w: p.footHIn, l: footL, qty: 2, shape: { type: "box" }, placements: [{ c: [0, p.footHIn / 2, 0], u: X, v: Z }, { c: [0, p.footHIn / 2, 0], u: Z, v: NX }], grain: "long", sawn: "flat", lam: lamOf(p.thickIn) });
    parts.push({ id: "cleat", name: "Top cleat", role: "cleat", species: baseWood, material: "wood", t: 1.75, w: 2, l: cleatL, qty: 2, shape: { type: "box" }, placements: [{ c: [0, legTop - 1, 0], u: X, v: Z }, { c: [0, legTop - 1, 0], u: Z, v: NX }], grain: "long", sawn: "flat" });
    connections.push({ id: "c-feet", kind: "feet-lap", a: "foot", b: "foot", count: 1, memberT: p.thickIn, memberW: p.footHIn });
    connections.push({ id: "c-col-foot", kind: "column-foot", a: "column", b: "foot", count: 1, memberT: p.columnIn, memberW: p.columnIn });
    connections.push({ id: "c-col-cleat", kind: "column-cleat", a: "column", b: "cleat", count: 1, memberT: p.columnIn, memberW: p.columnIn });
    connections.push({ id: "c-top", kind: "top-base", a: "top", b: "cleat", count: 0, memberT: 1.75, memberW: 2, runIn: cleatL });
    if (span > 54) notes.push("A single pedestal under a top this big tips easily: past about 54 in. use two pedestals or a trestle (a rule of thumb).");
  } else if (style === "hairpin") {
    // four bought hairpin legs: two 1/2 in. steel rods each, from a plate under the top to a bend at the floor
    const m = t.metal;
    const rod = 0.5;
    const plate = 4;
    const xP = L / 2 - m.insetIn - plate / 2;
    const zP = W / 2 - m.insetIn - plate / 2;
    const rods: Placement[] = [];
    const plates: Placement[] = [];
    let rodL = 0;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      plates.push(flatX([sx * xP, legTop - 0.125, sz * zP]));
      // the foot leans out a little past the plate: hairpin legs splay
      const foot: Vec3 = [sx * (xP + 1.25), rod / 2, sz * (zP + 1.25)];
      for (const k of [-1, 1]) {
        const top: Vec3 = [sx * xP + k * 1.5, legTop - 0.25, sz * zP];
        const dir: Vec3 = [top[0] - foot[0], top[1] - foot[1], top[2] - foot[2]];
        rodL = Math.hypot(dir[0], dir[1], dir[2]);
        const u = norm(dir);
        rods.push({ c: [(top[0] + foot[0]) / 2, (top[1] + foot[1]) / 2, (top[2] + foot[2]) / 2], u, v: norm(cross(u, Z)) });
      }
    }
    parts.push({ id: "hairpin", name: "Hairpin leg", role: "steel", species: m.color, material: "steel", t: rod, w: rod, l: roundTo(rodL, 2), qty: 4, shape: { type: "rod" }, placements: rods, grain: "long", sawn: "flat", bought: true, note: `Bought: two-rod hairpin legs ${fmtIn(roundTo(legTop, 0))} tall, 1/2 in. rod.` });
    parts.push({ id: "hairpin-plate", name: "Hairpin leg plate", role: "plate", species: m.color, material: "steel", t: 0.25, w: plate, l: plate, qty: 4, shape: { type: "box" }, placements: plates, grain: "long", sawn: "flat", bought: true });
    connections.push({ id: "c-top", kind: "steel-top", a: "top", b: "hairpin-plate", count: 16, memberT: 0.25, memberW: plate, runIn: W - 2 * m.insetIn, note: "hairpin" });
    notes.push("The hairpin legs are bought ready-made (add their price under Extras): four screws through each leg's plate.");
    if (L > 60) notes.push("Hairpin legs flex: past about 60 in. long, use three-rod legs or a frame under the top (a rule of thumb).");
  } else if (style === "metal-spider") {
    // a bought "spider" base: four box-section legs, each from the floor at one corner up through the middle to under
    // the top at the corner opposite — they cross above the middle of their height. Cut level at the floor and the top.
    const m = t.metal;
    const tube = m.tubeIn;
    const curvedTop = t.top.shape === "round" || t.top.shape === "oval";
    const fx = Math.max(8, curvedTop ? L * 0.3 : Math.min(L / 2 - m.insetIn, L * 0.36));
    const fz = Math.max(6, curvedTop ? W * 0.3 : W / 2 - Math.max(3, m.insetIn));
    const upK = 0.8;
    const run = Math.hypot(fx * (1 + upK), fz * (1 + upK));
    const ang = Math.atan2(legTop, run);
    const sn = Math.sin(ang);
    const cs = Math.cos(ang);
    const lo = (y: number) => (-legTop / 2 - y * cs) / sn;
    const hi = (y: number) => (legTop / 2 - y * cs) / sn;
    const pts: Pt[] = [[lo(-tube / 2), -tube / 2], [hi(-tube / 2), -tube / 2], [hi(tube / 2), tube / 2], [lo(tube / 2), tube / 2]];
    const legs: Placement[] = [];
    const plates: Placement[] = [];
    const plate = Math.max(5, tube + 2.5);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const foot: Vec3 = [sx * fx, 0, sz * fz];
      const head: Vec3 = [-sx * fx * upK, legTop, -sz * fz * upK];
      const u = norm([head[0] - foot[0], head[1] - foot[1], head[2] - foot[2]]);
      // the leg's own "up": plumb, less what of it runs along the leg
      const v = norm([-u[0] * u[1], 1 - u[1] * u[1], -u[2] * u[1]]);
      legs.push({ c: [(foot[0] + head[0]) / 2, legTop / 2, (foot[2] + head[2]) / 2], u, v });
      plates.push(flatX([head[0], legTop - 0.125, head[2]]));
    }
    const legL = roundTo(hi(-tube / 2) - lo(tube / 2), 2);
    parts.push({ id: "steel-0", name: "Steel spider leg", role: "steel", species: m.color, material: "steel", t: tube, w: tube, l: legL, qty: 4, shape: { type: "outline", plane: "xy", pts }, placements: legs, grain: "long", sawn: "flat", bought: true, note: `Bought: a steel "spider" base ${fmtIn(roundTo(legTop, 0))} tall, about ${fmtIn(roundTo(2 * fx, 0))} × ${fmtIn(roundTo(2 * fz, 0))} on the floor, ${fmtIn(tube)} box section.` });
    parts.push({ id: "steel-plate", name: "Mounting plate", role: "plate", species: m.color, material: "steel", t: 0.25, w: plate, l: plate, qty: 4, shape: { type: "box" }, placements: plates, grain: "long", sawn: "flat", bought: true });
    connections.push({ id: "c-top", kind: "steel-top", a: "top", b: "steel-plate", count: 16, memberT: 0.25, memberW: plate, runIn: 2 * fz * upK, note: "plates" });
    notes.push("The steel spider base is bought ready-made (add its price under Extras): the shop builds the top and screws it to the base's four plates.");
    if (Math.max(L / 2 - fx, W / 2 - fz) > 16) notes.push("The top overhangs this base by more than 16 in.: a heavy lean on the edge can tip it. Choose a wider base, or move it out (a rule of thumb).");
  } else if (style === "metal-hourglass") {
    // a bought pedestal of thin steel rods: a hoop on the floor, the rods drawn in to a waist band, then out again to
    // a hoop and a plate under the top
    const m = t.metal;
    const rod = 0.3125;
    const span = Math.min(L, W);
    const rB = roundTo(Math.max(7, span * 0.25), 2);
    const rW = roundTo(rB * 0.42, 2);
    const rT = roundTo(rB * 0.66, 2);
    const yW = legTop * 0.7;
    const yT = legTop - 0.25;
    const n = 40;
    const lower: Placement[] = [];
    const upper: Placement[] = [];
    let lowL = 0;
    let upL = 0;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const tang: Vec3 = [-sa, 0, ca];
      const seg = (r0: number, y0: number, r1: number, y1: number): { pl: Placement; len: number } => {
        const d: Vec3 = [(r1 - r0) * ca, y1 - y0, (r1 - r0) * sa];
        return { pl: { c: [((r0 + r1) / 2) * ca, (y0 + y1) / 2, ((r0 + r1) / 2) * sa], u: norm(d), v: tang }, len: Math.hypot(d[0], d[1], d[2]) };
      };
      const lowSeg = seg(rB, rod, rW, yW);
      const upSeg = seg(rW, yW, rT, yT);
      lower.push(lowSeg.pl);
      upper.push(upSeg.pl);
      lowL = lowSeg.len;
      upL = upSeg.len;
    }
    const hoop = (id: string, name: string, r: number, y: number, thick: number) => parts.push({ id, name, role: "steel", species: m.color, material: "steel", t: thick, w: 2 * r, l: 2 * r, qty: 1, shape: { type: "ring" }, placements: [flatX([0, y, 0])], grain: "long", sawn: "flat", bought: true });
    parts.push({ id: "steel-0", name: "Pedestal rod, lower", role: "steel", species: m.color, material: "steel", t: rod, w: rod, l: roundTo(lowL, 2), qty: n, shape: { type: "rod" }, placements: lower, grain: "long", sawn: "flat", bought: true, note: `Bought: a steel rod "hourglass" pedestal ${fmtIn(roundTo(legTop, 0))} tall, ${fmtIn(roundTo(2 * rB, 0))} across at the floor.` });
    parts.push({ id: "steel-1", name: "Pedestal rod, upper", role: "steel", species: m.color, material: "steel", t: rod, w: rod, l: roundTo(upL, 2), qty: n, shape: { type: "rod" }, placements: upper, grain: "long", sawn: "flat", bought: true });
    hoop("steel-hoop-floor", "Floor hoop", rB, 0.3, 0.6);
    hoop("steel-hoop-waist", "Waist band", rW, yW, 0.9);
    hoop("steel-hoop-top", "Top hoop", rT, yT - 0.2, 0.5);
    parts.push({ id: "steel-plate", name: "Mounting plate", role: "plate", species: m.color, material: "steel", t: 0.25, w: 2 * rT, l: 2 * rT, qty: 1, shape: { type: "cylinder" }, placements: [flatX([0, legTop - 0.125, 0])], grain: "long", sawn: "flat", bought: true });
    connections.push({ id: "c-top", kind: "steel-top", a: "top", b: "steel-plate", count: 8, memberT: 0.25, memberW: 2 * rT, runIn: 2 * rT });
    notes.push("The steel pedestal is bought ready-made (add its price under Extras): the shop builds the top and screws it to the pedestal's plate.");
    if (span > 60 || Math.max(L, W) / 2 - rB > 22) notes.push("One pedestal under a top this big tips easily: past about 60 in. choose a wider base or two pedestals (a rule of thumb).");
  } else {
    const m = t.metal;
    const xE = L / 2 - m.insetIn - m.tubeIn / 2;
    const zW = W - 2 * Math.max(3, m.insetIn);
    const tube = m.tubeIn;
    const tubes: Placement[] = [];
    const lens: number[] = [];
    for (const x of [-xE, xE]) {
      if (style === "metal-u") {
        tubes.push(upright([x, legTop / 2, -zW / 2 + tube / 2]), upright([x, legTop / 2, zW / 2 - tube / 2]));
        lens.push(legTop, legTop);
        tubes.push({ c: [x, legTop - tube / 2, 0], u: Z, v: X }, { c: [x, tube / 2, 0], u: Z, v: X });
        lens.push(zW, zW);
      } else {
        const ang = Math.atan2(legTop - tube, zW - tube);
        const len = Math.hypot(legTop - tube, zW - tube);
        for (const s of [-1, 1]) {
          const u = norm([0, Math.sin(ang), s * Math.cos(ang)]);
          tubes.push({ c: [x, (legTop - tube) / 2, 0], u, v: X });
          lens.push(len);
        }
        tubes.push({ c: [x, legTop - tube / 2, 0], u: Z, v: X }, { c: [x, tube / 2, 0], u: Z, v: X });
        lens.push(zW, zW);
      }
    }
    // one bought part per tube length, so each draws at its own length
    const byLen = new Map<number, Placement[]>();
    tubes.forEach((pl, i) => {
      const k = roundTo(lens[i], 2);
      byLen.set(k, [...(byLen.get(k) ?? []), pl]);
    });
    let n = 0;
    for (const [len, pls] of byLen) parts.push({ id: `steel-${n++}`, name: "Steel base tube", role: "steel", species: m.color, material: "steel", t: tube, w: tube, l: len, qty: pls.length, shape: { type: "box" }, placements: pls, grain: "long", sawn: "flat", bought: true });
    connections.push({ id: "c-top", kind: "steel-top", a: "top", b: "steel-0", count: 8, memberT: tube, memberW: tube, runIn: zW });
    notes.push("The steel base is bought ready-made (add its price under Extras): the shop builds the top.");
  }

  // ── What is finished
  const topArea = polygonArea(outline.length > 2 && t.top.kind !== "river" ? outline : rectOutline(L, W));
  let finish = (2 * topArea + perimeter(outline) * T) / 144;
  const shelf = panels.find((p) => p.id === "shelf");
  if (shelf) finish += (2 * polygonArea(shelf.outline) + perimeter(shelf.outline) * shelf.thick) / 144;
  for (const p of parts) {
    if (p.panel || p.material !== "wood" || p.drawOnly) continue;
    finish += (p.qty * (2 * (p.t + p.w) * p.l)) / 144;
  }
  return {
    parts, panels, glueUps, connections,
    size: { l: L, w: W, h: H },
    finishSqFt: roundTo(finish, 2),
    topSqFt: roundTo(topArea / 144, 2),
    topBoards, river, notes,
  };
}

// ── The cutting board ────────────────────────────────────────────────────────────────────────────────────────────

/** A random pattern's strips across the width: mixed widths (about half to one and a half times the strip width, to
 *  the 1/8 in.) and woods, never the same wood twice side by side. The same seed draws the same board every time. */
export function randomStrips(W: number, stripIn: number, woods: readonly string[], seed: number): Array<{ species: string; w: number }> {
  const r = rng(seed);
  const out: Array<{ species: string; w: number }> = [];
  const min = Math.max(0.375, stripIn * 0.45);
  const list = woods.length ? woods : ["hard-maple"];
  let acc = 0;
  let prev = "";
  while (W - acc > 1e-6 && out.length < 200) {
    let w = Math.max(min, snap(stripIn * (0.5 + r() * 1.1), 1 / 8));
    if (W - acc - w < min) w = W - acc;
    const choices = list.length > 1 ? list.filter((x) => x !== prev) : list;
    const sp = choices[Math.floor(r() * choices.length) % choices.length];
    out.push({ species: sp, w: roundTo(w, 4) });
    prev = sp;
    acc += w;
  }
  return out;
}

function boardModel(d: WoodDesign): Model {
  const b: BoardDesign = d.board;
  const L = b.lengthIn;
  const W = b.widthIn;
  const T = b.thickIn;
  const woods = b.woods.length ? b.woods : [d.species];
  const parts: Part[] = [];
  const panels: Panel[] = [];
  const glueUps: GlueUp[] = [];
  const connections: Connection[] = [];
  const notes: string[] = [];
  const y = (b.feet ? 0.375 : 0) + T / 2;
  const outline = roundedOutline(L, W, b.cornerIn);
  const edgeIn = edgeSize(b.edge, T);
  const cols = Math.max(1, Math.round(W / b.stripIn));
  const colW = W / cols;
  const woodAt = (i: number) => woods[i % woods.length];
  const random = b.pattern === "random" && b.grain !== "face";
  const mix = random ? randomStrips(W, b.stripIn, woods, b.seed) : null;

  if (b.grain === "end" && mix) {
    // random end grain: a blank of mixed strips, sliced, every other slice turned end for end — no two rows alike
    const rows = Math.max(2, Math.round(L / b.stripIn));
    const rowL = L / rows;
    const blocks: NonNullable<Panel["blocks"]> = [];
    for (let r = 0; r < rows; r++) {
      let z = -W / 2;
      const order = r % 2 ? [...mix].reverse() : mix;
      order.forEach((s, c) => {
        blocks.push({ species: s.species, x0: -L / 2 + r * rowL, x1: -L / 2 + (r + 1) * rowL, z0: z, z1: z + s.w, seed: r * 101 + c * 7 + 3 });
        z += s.w;
      });
    }
    const sliceT = T + 0.125;
    const blankL = roundTo(rows * (sliceT + 0.125) + 1, 4);
    const by = new Map<string, { species: string; w: number; qty: number }>();
    for (const s of mix) {
      const k = `${s.species}|${roundTo(s.w, 4)}`;
      by.set(k, { species: s.species, w: roundTo(s.w, 4), qty: (by.get(k)?.qty ?? 0) + 1 });
    }
    let n = 0;
    for (const v of by.values()) parts.push({ id: `strip-${v.species}-${n++}`, name: "Strip for the blank", role: "strip", species: v.species, material: "wood", t: v.w, w: roundTo(rowL, 4), l: blankL, qty: v.qty, shape: { type: "box" }, placements: [], grain: "long", sawn: "flat", panel: "board", note: `Glued into one blank, then sliced into ${rows} rows ${roundTo(sliceT, 3)} in. thick; every other row turned end for end.` });
    glueUps.push({ id: "g-blank", name: "Strip blank", kind: "blank", partIds: parts.map((p) => p.id), lines: mix.length - 1, lineIn: blankL, depthIn: rowL, acrossIn: W, alongIn: blankL });
    glueUps.push({ id: "g-blocks", name: "End-grain rows", kind: "blocks", partIds: parts.map((p) => p.id), lines: rows - 1, lineIn: W, depthIn: T, acrossIn: L, alongIn: W });
    connections.push({ id: "c-panel", kind: "panel-edge", a: parts[0]?.id ?? "strip", b: parts[0]?.id ?? "strip", count: mix.length - 1 + rows - 1, memberT: b.stripIn, memberW: T, runIn: W });
    panels.push({ id: "board", name: "Board", c: [0, y, 0], outline, thick: T, material: "wood", edge: b.edge, edgeIn, look: "end", strips: [], blocks, grainAlong: "x", sawn: "flat", ...(b.juiceGroove ? { groove: { insetIn: 0.75, widthIn: 0.5 } } : {}) });
    notes.push("End grain is kind to knives and hides cuts, but it soaks up water: oil it often.");
  } else if (b.grain === "end") {
    const rows = Math.max(2, Math.round(L / b.stripIn));
    const rowL = L / rows;
    const brick = b.pattern === "brick";
    const blocks: NonNullable<Panel["blocks"]> = [];
    for (let r = 0; r < rows; r++) {
      const shift = brick && r % 2 ? colW / 2 : 0;
      for (let c = -1; c <= cols; c++) {
        const z0 = -W / 2 + c * colW + shift;
        const z1 = z0 + colW;
        if (z1 <= -W / 2 + 1e-6 || z0 >= W / 2 - 1e-6) continue;
        const sp = b.pattern === "checker" ? woodAt((c + r + 64) % 2) : b.pattern === "solid" ? woods[0] : woodAt(c + 64);
        blocks.push({ species: sp, x0: -L / 2 + r * rowL, x1: -L / 2 + (r + 1) * rowL, z0: Math.max(-W / 2, z0), z1: Math.min(W / 2, z1), seed: r * 101 + c * 7 + 3 });
      }
    }
    // The blank: strips glued side by side, then sliced across. The strips' cross-section is a block's width × length.
    const blankCols = brick ? cols + 1 : cols;
    const twoBlanks = b.pattern === "checker" && cols % 2 === 1;
    const sliceT = T + 0.125;
    const counts = new Map<string, number>();
    for (let c = 0; c < blankCols; c++) {
      const sp = b.pattern === "checker" ? woodAt(c % 2) : b.pattern === "solid" ? woods[0] : woodAt(c);
      counts.set(sp, (counts.get(sp) ?? 0) + 1);
      if (twoBlanks) {
        const other = woodAt((c + 1) % 2);
        counts.set(other, (counts.get(other) ?? 0) + 1);
      }
    }
    const slices = twoBlanks ? Math.ceil(rows / 2) : rows;
    const blankL = roundTo(slices * (sliceT + 0.125) + 1, 4);
    for (const [sp, qty] of counts) parts.push({ id: `strip-${sp}`, name: `Strip for the blank`, role: "strip", species: sp, material: "wood", t: roundTo(colW, 4), w: roundTo(rowL, 4), l: blankL, qty, shape: { type: "box" }, placements: [], grain: "long", sawn: "flat", panel: "board", note: `Glued into ${twoBlanks ? "two blanks" : "one blank"}, then sliced into ${rows} rows ${roundTo(sliceT, 3)} in. thick.` });
    glueUps.push({ id: "g-blank", name: twoBlanks ? "Two strip blanks" : "Strip blank", kind: "blank", partIds: parts.map((p) => p.id), lines: (blankCols - 1) * (twoBlanks ? 2 : 1), lineIn: blankL, depthIn: rowL, acrossIn: blankCols * colW, alongIn: blankL });
    glueUps.push({ id: "g-blocks", name: "End-grain rows", kind: "blocks", partIds: parts.map((p) => p.id), lines: rows - 1, lineIn: W, depthIn: T, acrossIn: L, alongIn: W });
    connections.push({ id: "c-panel", kind: "panel-edge", a: parts[0]?.id ?? "strip", b: parts[0]?.id ?? "strip", count: blankCols - 1 + rows - 1, memberT: colW, memberW: T, runIn: W });
    panels.push({ id: "board", name: "Board", c: [0, y, 0], outline, thick: T, material: "wood", edge: b.edge, edgeIn, look: "end", strips: [], blocks, grainAlong: "x", sawn: "flat", ...(b.juiceGroove ? { groove: { insetIn: 0.75, widthIn: 0.5 } } : {}) });
    notes.push("End grain is kind to knives and hides cuts, but it soaks up water: oil it often.");
  } else {
    const strips: Panel["strips"] = [];
    const counts = new Map<string, number>();
    const n = mix ? mix.length : b.grain === "face" ? Math.max(1, Math.ceil(W / Math.max(b.stripIn, 3) - 1e-9)) : cols;
    const sw = W / n;
    if (mix) {
      let z = -W / 2;
      const by = new Map<string, { species: string; w: number; qty: number }>();
      mix.forEach((s, i) => {
        strips.push({ species: s.species, z0: z, z1: z + s.w, seed: i * 13 + 5 + b.seed });
        z += s.w;
        const k = `${s.species}|${roundTo(s.w, 4)}`;
        by.set(k, { species: s.species, w: roundTo(s.w, 4), qty: (by.get(k)?.qty ?? 0) + 1 });
      });
      let k = 0;
      for (const v of by.values()) parts.push({ id: `strip-${v.species}-${k++}`, name: "Strip", role: "strip", species: v.species, material: "wood", t: v.w, w: T, l: L, qty: v.qty, shape: { type: "box" }, placements: [], grain: "long", sawn: "quarter", panel: "board" });
    } else {
      for (let i = 0; i < n; i++) {
        const sp = b.pattern === "solid" ? woods[0] : woodAt(i);
        strips.push({ species: sp, z0: -W / 2 + i * sw, z1: -W / 2 + (i + 1) * sw, seed: i * 13 + 5 });
        counts.set(sp, (counts.get(sp) ?? 0) + 1);
      }
      for (const [sp, qty] of counts) {
        const edge = b.grain === "edge";
        parts.push({ id: `strip-${sp}`, name: edge ? "Strip" : "Board", role: "strip", species: sp, material: "wood", t: edge ? roundTo(sw, 4) : T, w: edge ? T : roundTo(sw, 4), l: L, qty, shape: { type: "box" }, placements: [], grain: "long", sawn: edge ? "quarter" : "flat", panel: "board" });
      }
    }
    if (n > 1) {
      glueUps.push({ id: "g-board", name: "Board", kind: "panel", partIds: parts.map((p) => p.id), lines: n - 1, lineIn: L, depthIn: T, acrossIn: W, alongIn: L });
      connections.push({ id: "c-panel", kind: "panel-edge", a: parts[0].id, b: parts[0].id, count: n - 1, memberT: T, memberW: T, runIn: L });
    }
    panels.push({ id: "board", name: "Board", c: [0, y, 0], outline, thick: T, material: "wood", edge: b.edge, edgeIn, look: b.grain === "edge" ? "edge" : "long", strips, grainAlong: "x", sawn: b.grain === "edge" ? "quarter" : "flat", ...(b.juiceGroove ? { groove: { insetIn: 0.75, widthIn: 0.5 } } : {}) });
  }
  if (b.feet) parts.push({ id: "feet", name: "Rubber foot", role: "foot-pad", species: "rubber", material: "rubber", t: 0.375, w: 1, l: 1, qty: 4, shape: { type: "cylinder" }, placements: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => flatX([sx * (L / 2 - 1.5), 0.1875, sz * (W / 2 - 1.5)])), grain: "long", sawn: "flat", bought: true });
  if (b.handles === "finger") notes.push("Finger recesses are cut in both ends with a cove bit on the router table, or a spindle sander.");
  const area = polygonArea(outline);
  return {
    parts, panels, glueUps, connections,
    size: { l: L, w: W, h: T + (b.feet ? 0.375 : 0) },
    finishSqFt: roundTo((2 * area + perimeter(outline) * T) / 144, 2),
    topSqFt: roundTo(area / 144, 2),
    topBoards: null, river: null, notes,
  };
}

// ── The box ──────────────────────────────────────────────────────────────────────────────────────────────────────

function boxModel(d: WoodDesign): Model {
  const x: BoxDesign = d.box;
  const L = x.lengthIn;
  const W = x.widthIn;
  const H = x.heightIn;
  const t = x.wallIn;
  const wood = d.species;
  const lidWood = d.accent ?? wood;
  const groove = roundTo(t / 2, 4);
  const parts: Part[] = [];
  const connections: Connection[] = [];
  const glueUps: GlueUp[] = [];
  const notes: string[] = [];
  const mitred = x.corner === "auto" || x.corner === "miter" || x.corner === "miter-spline";
  const trap = (len: number): Pt[] => [[-len / 2, -t / 2], [len / 2, -t / 2], [len / 2 - t, t / 2], [-len / 2 + t, t / 2]];
  // the side's outer face is local y = −t/2 on edge, facing out
  const sideShape: Shape = mitred ? { type: "outline", plane: "xy", pts: trap(L) } : { type: "box" };
  const endShape: Shape = mitred ? { type: "outline", plane: "xy", pts: trap(W) } : { type: "box" };
  parts.push({
    id: "box-side", name: "Box side", role: "box-side", species: wood, material: "wood", t, w: H, l: L, qty: 2, shape: sideShape,
    placements: [{ c: [0, H / 2, -(W / 2 - t / 2)], u: X, v: [0, 0, 1] }, { c: [0, H / 2, W / 2 - t / 2], u: [-1, 0, 0], v: [0, 0, -1] }], grain: "long", sawn: "flat",
  });
  parts.push({
    id: "box-end", name: "Box end", role: "box-end", species: wood, material: "wood", t, w: H, l: W, qty: 2, shape: endShape,
    placements: [{ c: [-(L / 2 - t / 2), H / 2, 0], u: [0, 0, -1], v: X }, { c: [L / 2 - t / 2, H / 2, 0], u: Z, v: NX }], grain: "long", sawn: "flat",
  });
  const bL = roundTo(L - 2 * t + 2 * groove - 1 / 16, 4);
  const bW = roundTo(W - 2 * t + 2 * groove - (x.bottom === "solid" ? 1 / 8 : 1 / 16), 4);
  parts.push({ id: "box-bottom", name: "Bottom", role: "box-bottom", species: wood, material: x.bottom === "plywood" ? "plywood" : "wood", t: x.bottomIn, w: bW, l: bL, qty: 1, shape: { type: "box" }, placements: [flatX([0, 0.25 + x.bottomIn / 2, 0])], grain: "long", sawn: "flat", note: x.bottom === "solid" ? "Left loose in its groove so it can move; not glued." : "Plywood, set in a groove." });
  connections.push({ id: "c-corner", kind: "box-corner", a: "box-side", b: "box-end", count: 4, memberT: t, memberW: H });
  connections.push({ id: "c-bottom", kind: "box-bottom", a: "box-bottom", b: "box-side", count: 1, memberT: t, memberW: x.bottomIn });
  glueUps.push({ id: "g-box", name: "Box", kind: "box", partIds: ["box-side", "box-end"], lines: 4, lineIn: H, depthIn: t, acrossIn: Math.max(L, W), alongIn: H });
  let h = H;
  if (x.lid === "lift-off" || x.lid === "hinged") {
    parts.push({ id: "lid", name: "Lid", role: "lid", species: lidWood, material: "wood", t: x.lidIn, w: W, l: L, qty: 1, shape: { type: "box" }, placements: [flatX([0, H + x.lidIn / 2, 0])], grain: "long", sawn: "flat" });
    connections.push({ id: "c-lid", kind: "box-lid", a: "lid", b: "box-side", count: x.lid === "hinged" ? 2 : 1, memberT: x.lidIn, memberW: L, note: x.lid });
    h += x.lidIn;
  } else if (x.lid === "sliding") {
    parts.push({ id: "lid", name: "Sliding lid", role: "lid", species: lidWood, material: "wood", t: Math.min(x.lidIn, t / 2), w: roundTo(W - 2 * t + 2 * groove - 1 / 16, 4), l: roundTo(L - t + groove, 4), qty: 1, shape: { type: "box" }, placements: [flatX([t / 2, H - 0.375, 0])], grain: "long", sawn: "flat" });
    connections.push({ id: "c-lid", kind: "box-lid", a: "lid", b: "box-side", count: 1, memberT: t, memberW: x.lidIn, note: "sliding" });
  }
  if (x.dividers > 0) {
    const dl = roundTo(W - 2 * t + 2 * groove, 4);
    const pl: Placement[] = [];
    for (let i = 1; i <= x.dividers; i++) pl.push(edgeZ([-L / 2 + (i * L) / (x.dividers + 1), (H - 0.5) / 2 + 0.25, 0]));
    parts.push({ id: "divider", name: "Divider", role: "divider", species: wood, material: "wood", t: 0.25, w: roundTo(H - 0.75, 4), l: dl, qty: x.dividers, shape: { type: "box" }, placements: pl, grain: "long", sawn: "flat" });
    connections.push({ id: "c-div", kind: "box-divider", a: "divider", b: "box-side", count: x.dividers * 2, memberT: 0.25, memberW: H });
  }
  if (x.corner === "miter-spline" || x.corner === "auto") {
    const per = Math.max(2, Math.round(H / 1.5));
    parts.push({ id: "spline", name: "Corner spline", role: "spline", species: d.accent ?? "walnut", material: "wood", t: 0.125, w: 0.75, l: 1.5, qty: per * 4, shape: { type: "box" }, placements: [], grain: "long", sawn: "flat", note: "Cut from one strip; glued into kerfs sawn across each corner." });
  }
  let finish = 0;
  for (const p of parts) finish += p.material === "wood" ? (p.qty * 2 * (p.t + p.w) * p.l) / 144 : 0;
  return {
    parts, panels: [], glueUps, connections,
    size: { l: L, w: W, h },
    finishSqFt: roundTo(finish, 2),
    topSqFt: roundTo((L * W) / 144, 2),
    topBoards: null, river: null, notes,
  };
}

/** Everything the design makes. `shop` decides a top's board count when it is left on auto. */
export function buildModel(d: WoodDesign, shop: ShopProfile | null): Model {
  if (d.kind === "board") return boardModel(d);
  if (d.kind === "box") return boxModel(d);
  return tableModel(d, shop);
}

export function isMetal(d: WoodDesign): boolean {
  return d.kind === "table" && metalBase(d.table);
}
