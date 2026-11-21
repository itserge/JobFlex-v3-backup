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
import { clamp, roundTo } from "./units";
import type { Sawn } from "./movement";

export type Vec3 = [number, number, number];
export type Pt = [number, number];

export type Shape =
  | { type: "box" }
  /** Square along `straightIn` from the +X end, then tapering to endT × endW at the −X end; `align` per placement says which faces stay plumb. */
  | { type: "taper"; straightIn: number; endT: number; endW: number }
  /** A plan outline extruded: `plane` "xz" = outline in local (x, z), extruded along local y (a slab lying flat); "xy" = outline in local (x, y), extruded along local z (a mitred box side). */
  | { type: "outline"; plane: "xz" | "xy"; pts: Pt[] }
  | { type: "cylinder" };

export type Placement = { c: Vec3; u: Vec3; v: Vec3; align?: [number, number] };

export type PartRole =
  | "top-board" | "breadboard" | "slab" | "leg" | "apron" | "stretcher" | "foot" | "post" | "arm" | "beam" | "column" | "cleat"
  | "strip" | "box-side" | "box-end" | "box-bottom" | "lid" | "divider" | "spline" | "steel" | "foot-pad";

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
  | "box-corner" | "box-bottom" | "box-lid" | "box-divider" | "splayed-leg" | "steel-top";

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

function tableModel(d: WoodDesign, shop: ShopProfile | null): Model {
  const t = d.table;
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
    const inset = t.legs.insetIn;
    const splay = t.legs.style === "splayed" ? (t.legs.splayDeg * Math.PI) / 180 : 0;
    const legL = roundTo(legTop / Math.cos(splay), 4);
    const xC = L / 2 - inset - s / 2;
    const zC = W / 2 - inset - s / 2;
    const apronOn = t.aprons.on;
    const aH = t.aprons.heightIn;
    const aT = t.aprons.thickIn;
    const straightIn = t.legs.style === "tapered" && apronOn ? Math.min(legL - 1, aH + 1) : 0;
    const shape: Shape = t.legs.style === "tapered" ? { type: "taper", straightIn, endT: t.legs.taperToIn, endW: t.legs.taperToIn } : { type: "box" };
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
    parts.push({ id: "leg", name: "Leg", role: "leg", species: baseWood, material: "wood", t: s, w: s, l: legL, qty: 4, shape, placements: legPl, grain: "long", sawn: "rift", lam: lamOf(s) });
    if (lamOf(s)) glueUps.push({ id: "g-leg", name: "Leg blanks", kind: "lamination", partIds: ["leg"], lines: (lamOf(s)!.layers - 1) * 4, lineIn: legL, depthIn: s, acrossIn: s, alongIn: legL });
    if (splay > 0) notes.push("Splayed legs meet the aprons at a compound angle: the most exacting joint in this design.");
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
    if (t.stretcher.style !== "none") {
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
  for (const p of parts) {
    if (p.panel || p.material !== "wood") continue;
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

  if (b.grain === "end") {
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
    const n = b.grain === "face" ? Math.max(1, Math.ceil(W / Math.max(b.stripIn, 3) - 1e-9)) : cols;
    const sw = W / n;
    for (let i = 0; i < n; i++) {
      const sp = b.pattern === "solid" ? woods[0] : woodAt(i);
      strips.push({ species: sp, z0: -W / 2 + i * sw, z1: -W / 2 + (i + 1) * sw, seed: i * 13 + 5 });
      counts.set(sp, (counts.get(sp) ?? 0) + 1);
    }
    for (const [sp, qty] of counts) {
      const edge = b.grain === "edge";
      parts.push({ id: `strip-${sp}`, name: edge ? "Strip" : "Board", role: "strip", species: sp, material: "wood", t: edge ? roundTo(sw, 4) : T, w: edge ? T : roundTo(sw, 4), l: L, qty, shape: { type: "box" }, placements: [], grain: "long", sawn: edge ? "quarter" : "flat", panel: "board" });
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
