// ONE ROOF FACE, MARKED (2026-11-19). Owner, on the report without a diagram: "let's get more confidence to the
// contractor who orders the report with showing like one facet on the roof … where the edge, where the valley, where
// the hip, ridge … we don't show the diagram … at least we show, hey, we know where the facets is. This is the facet.
// But we don't have to show all of them … so make it smart."
//
// The report draws no diagram — a whole roof drawn from the air has mistakes in it, and one wrong line costs the
// reader's trust. But ONE face, chosen because it is the plainest and best-read on the roof, can be shown on the photo
// with its eave, ridge, hips and valleys named: proof that the figures are read off THIS roof.
//
// This picks that face from the height map's reading of the roof (lib/roofFacets — the facet model), or picks NONE.
// A face is shown only when everything about it holds together:
//   · it is a real, sizeable part of the roof (6% of it and 150 sq ft at least), pitched, with no hole in it;
//   · its lines are eaves, rakes, ridges, hips and valleys. Where a face runs up to a wall or a change of pitch (the
//     lines the reading is least sure of) those may be 30% of the way round it at most — and they are NOT drawn:
//     only the lines the reading is sure of are named;
//   · it has an eave and something above it (a ridge or a hip), three to six corners, and no notch in it;
//   · Google's own roof segment stands behind the plane (two readings agree it is one face);
//   · its lines sit where such lines must: the eave square to the way the water runs and on the downhill side, a
//     ridge level with the eave above it, hips and valleys running up at a slant, rakes along the fall.
// Among the faces that pass, the one that shows the most (the largest, with the most kinds of line) is taken.
// No face passes → no picture; the report is the same without it. Tried on the 14 real test roofs: 13 give a face,
// and on the one hand-checked photo (Lake Stevens) its eave and hips sit on the roof's own. Pure.

import type { FacetEdgeType, FacetModel } from "@/lib/roofFacets/model";

export interface ShownFaceLine {
  type: "EAVE" | "RAKE" | "RIDGE" | "HIP" | "VALLEY";
  /** UTM metres */
  a: { e: number; n: number };
  b: { e: number; n: number };
  lengthFt: number;
}

export interface ShownFace {
  letter: string;
  /** the face's outline, UTM metres, in order */
  ring: Array<{ e: number; n: number }>;
  lines: ShownFaceLine[];
  areaSqft: number;
  pitchLabel: string;
  /** which way the water runs off it: "South-west"; null when not known */
  facing: string | null;
  /** feet of each kind of line round this face */
  feet: Partial<Record<ShownFaceLine["type"], number>>;
}

const SHOWN: ReadonlySet<FacetEdgeType> = new Set<FacetEdgeType>(["EAVE", "RAKE", "RIDGE", "HIP", "VALLEY"]);
const FACING_WORDS: Record<string, string> = { N: "North", NE: "North-east", E: "East", SE: "South-east", S: "South", SW: "South-west", W: "West", NW: "North-west" };

const deg = (rad: number) => (rad * 180) / Math.PI;
/** the angle between two directions taken as LINES (0–90°) */
const lineAngle = (ax: number, ay: number, bx: number, by: number) => {
  const d = Math.abs(deg(Math.atan2(ax * by - ay * bx, ax * bx + ay * by)));
  return d > 90 ? 180 - d : d;
};

/** How many real corners a ring has: a bend under 12° is a point on a straight line, not a corner. */
function corners(ring: Array<{ e: number; n: number }>): number {
  const n = ring.length;
  let c = 0;
  for (let i = 0; i < n; i++) {
    const a = ring[(i - 1 + n) % n], b = ring[i], d = ring[(i + 1) % n];
    const turn = Math.abs(deg(Math.atan2((b.e - a.e) * (d.n - b.n) - (b.n - a.n) * (d.e - b.e), (b.e - a.e) * (d.e - b.e) + (b.n - a.n) * (d.n - b.n))));
    if (turn >= 12) c++;
  }
  return c;
}

/** True when the ring never turns back on itself by more than a hair (a notch of a foot is let pass). */
function convex(ring: Array<{ e: number; n: number }>): boolean {
  const n = ring.length;
  let sign = 0;
  for (let i = 0; i < n; i++) {
    const a = ring[(i - 1 + n) % n], b = ring[i], d = ring[(i + 1) % n];
    const cross = (b.e - a.e) * (d.n - b.n) - (b.n - a.n) * (d.e - b.e);
    if (Math.abs(cross) < 0.35) continue; // a bend too slight to count, in square metres
    const s = Math.sign(cross);
    if (sign && s !== sign) return false;
    sign = s;
  }
  return true;
}

/**
 * The one face worth showing, or null. `minShare` is the least part of the roof it must be; `maxWallShare` how much
 * of the way round it may be wall, step or pitch-change lines (which are left undrawn).
 */
export function showcaseFace(model: FacetModel, minShare = 0.06, maxWallShare = 0.3): ShownFace | null {
  if (!model.facets.length || !model.edges.length) return null;
  const total = model.totals.areaSqft;
  let best: { score: number; face: ShownFace } | null = null;
  model.facets.forEach((f, i) => {
    if (f.round || f.holes.length || f.outer.length < 3 || f.pitch12 < 2 || !f.google) return;
    if (f.areaSqft < 150 || !(total > 0) || f.areaSqft / total < minShare) return;
    const mine = model.edges.filter((e) => e.left === i || e.right === i);
    const round = mine.reduce((a, e) => a + e.lengthFt, 0);
    const walls = mine.filter((e) => !SHOWN.has(e.type)).reduce((a, e) => a + e.lengthFt, 0);
    if (!mine.length || walls > maxWallShare * round) return;
    const kinds = new Set(mine.map((e) => e.type));
    if (!kinds.has("EAVE") || !(kinds.has("RIDGE") || kinds.has("HIP"))) return;
    const ring = f.outer.map((v) => ({ e: model.vertices[v].e, n: model.vertices[v].n }));
    const c = corners(ring);
    if (c < 3 || c > 6 || !convex(ring)) return;
    // Where the lines must sit. The water runs along `az` (a compass bearing): east = sin, north = cos.
    if (f.azimuthDeg == null) return;
    const wx = Math.sin((f.azimuthDeg * Math.PI) / 180), wy = Math.cos((f.azimuthDeg * Math.PI) / 180);
    const cx = ring.reduce((s, p) => s + p.e, 0) / ring.length, cy = ring.reduce((s, p) => s + p.n, 0) / ring.length;
    let ok = true;
    for (const e of mine) {
      const a = model.vertices[e.a], b = model.vertices[e.b];
      const dx = b.e - a.e, dy = b.n - a.n;
      const across = lineAngle(dx, dy, wx, wy); // 90° = square to the fall, 0° = along it
      // which side of the face the line is on: + downhill, − uphill
      const side = ((a.e + b.e) / 2 - cx) * wx + ((a.n + b.n) / 2 - cy) * wy;
      if (e.lengthFt < 2) continue;
      if (e.type === "EAVE" && (across < 65 || side <= 0)) ok = false;
      if (e.type === "RIDGE" && (across < 65 || side >= 0)) ok = false;
      if (e.type === "RAKE" && across > 25) ok = false;
      if ((e.type === "HIP" || e.type === "VALLEY") && (across < 20 || across > 75)) ok = false;
    }
    if (!ok) return;
    const lines: ShownFaceLine[] = mine.filter((e) => SHOWN.has(e.type)).map((e) => ({ type: e.type as ShownFaceLine["type"], a: { e: model.vertices[e.a].e, n: model.vertices[e.a].n }, b: { e: model.vertices[e.b].e, n: model.vertices[e.b].n }, lengthFt: e.lengthFt }));
    const feet: ShownFace["feet"] = {};
    for (const l of lines) feet[l.type] = Math.round(((feet[l.type] ?? 0) + l.lengthFt) * 10) / 10;
    // The face that shows the most: its share of the roof, and a tenth for every kind of line on it — a valley counts
    // twice (owner: "where the edge, where the valley, where the hip, ridge"), so a smaller face with an eave, a
    // rake, a ridge and a valley is shown before a bigger one with an eave and two hips.
    const drawn = new Set(mine.filter((e) => SHOWN.has(e.type)).map((e) => e.type));
    const score = f.areaSqft / total + 0.1 * drawn.size + (drawn.has("VALLEY") ? 0.1 : 0);
    if (!best || score > best.score) best = { score, face: { letter: f.letter, ring, lines, areaSqft: Math.round(f.areaSqft), pitchLabel: f.pitchLabel, facing: f.facing ? FACING_WORDS[f.facing] ?? f.facing : null, feet } };
  });
  return best ? (best as { score: number; face: ShownFace }).face : null;
}

/** The shown face in a picture's own frame: every point 0..1 across and down the cut it is printed on. */
export interface FaceOnPicture {
  ring: Array<{ x: number; y: number }>;
  lines: Array<{ type: ShownFaceLine["type"]; a: { x: number; y: number }; b: { x: number; y: number }; lengthFt: number }>;
  areaSqft: number;
  pitchLabel: string;
  facing: string | null;
  feet: ShownFace["feet"];
}

/**
 * Where the face falls on a cut of the roof's photo. `window` is the photo's patch of ground (UTM metres, its
 * top-left corner), `mPerPx` the photo's pixel, `crop` the cut in the photo's pixels.
 */
export function faceOnPicture(face: ShownFace, window: { e0: number; n0: number }, mPerPx: number, crop: { left: number; top: number; width: number; height: number }): FaceOnPicture {
  const at = (p: { e: number; n: number }) => ({ x: ((p.e - window.e0) / mPerPx - crop.left) / crop.width, y: ((window.n0 - p.n) / mPerPx - crop.top) / crop.height });
  return { ring: face.ring.map(at), lines: face.lines.map((l) => ({ type: l.type, a: at(l.a), b: at(l.b), lengthFt: l.lengthFt })), areaSqft: face.areaSqft, pitchLabel: face.pitchLabel, facing: face.facing, feet: face.feet };
}
