// ROOF TRACE · DRAWN AUTOMATICALLY — THE RULES (2026-11-16). Part 2 of the roof-diagram tool (owner: "do it … for now,
// let's just finish the drawing model"): the app does what was done by hand for the owner that day — an AI looks at
// the aerial photo (EagleView's when the measurement has one, Google's otherwise) with the lines drawn so far and the
// roof's slope directions read off Google's height map, and answers with the corrected lines; then this code does what
// the AI cannot do to the pixel:
//
//   1. its lines become a drawing: ends that meet are one point (aiToEdit);
//   2. each line is slid and turned a little onto the crease the photo shows — a dark line for a valley, a light cap
//      for a hip or a ridge, a change of brightness for an edge — and the corners are solved again where the moved
//      lines cross (snapDrawing), which is what fixed the 5–12 px offsets the owner pointed at;
//   3. points that are one are joined, a loose end next to a line is joined to it (tidy);
//   4. ridges, hips and valleys are checked against the heights: a line higher than both sides is a ridge (level) or a
//      hip (sloped), lower than both a valley; on the roof's edge, level is an eave and sloped a rake (retype).
//
// Coordinates: the photo's window in metres (x right, y down — lib/roofFacets/server PictureWindow); the AI works in
// the pixels of the picture it is shown, `mPerPx` metres each. Pure, no AI calls here (./autoServer makes them).

import { z } from "zod";
import type { FacetEdgeType } from "@/lib/roofFacets/model";
import { compact, connect, mergePoints, nearestLine, nearestPoint, splitLine, type EditPoint, type EditState } from "./edit";
import { gutterCover, solveCorners, type Gutter } from "./photoRules";

/** What the AI may call a line (the engine's BREAK — a pitch change — is left to a person). */
export const AI_LINE_TYPES = ["EAVE", "RAKE", "RIDGE", "HIP", "VALLEY", "STEP", "WALL"] as const;
export type AiLineType = (typeof AI_LINE_TYPES)[number];

/** The AI's answer, held to this shape (Structured Outputs): the whole drawing, in the picture's pixels. */
export const aiDrawingSchema = z.object({
  lines: z.array(z.object({ x1: z.number(), y1: z.number(), x2: z.number(), y2: z.number(), type: z.enum(AI_LINE_TYPES) })),
  notRoof: z.array(z.string()),
  notes: z.string(),
});
export type AiDrawing = z.infer<typeof aiDrawingSchema>;

/** At most this many lines are taken from one answer (a roof has dozens; a runaway answer is cut, not trusted). */
export const AI_MAX_LINES = 400;

// ── 1. The AI's lines as a drawing ──────────────────────────────────────────────────────────────────────────────────

/** The AI's lines, from its picture's pixels to the window's metres; ends within `mergeM` of each other become one point. */
export function aiToEdit(drawing: AiDrawing, frame: { mPerPx: number; widthM: number; heightM: number }, mergeM = 0.35): EditState {
  let st: EditState = { pts: [], lines: [] };
  const inside = (v: number, max: number) => Math.min(max + 2, Math.max(-2, v));
  const pointAt = (p: EditPoint): number => {
    const k = st.pts.findIndex((q) => Math.hypot(q.x - p.x, q.y - p.y) <= mergeM);
    if (k >= 0) return k;
    st = { pts: [...st.pts, p], lines: st.lines };
    return st.pts.length - 1;
  };
  for (const l of drawing.lines.slice(0, AI_MAX_LINES)) {
    if (![l.x1, l.y1, l.x2, l.y2].every(Number.isFinite)) continue;
    const a = pointAt({ x: inside(l.x1 * frame.mPerPx, frame.widthM), y: inside(l.y1 * frame.mPerPx, frame.heightM) });
    const b = pointAt({ x: inside(l.x2 * frame.mPerPx, frame.widthM), y: inside(l.y2 * frame.mPerPx, frame.heightM) });
    st = connect(st, a, b, l.type);
  }
  return compact(st);
}

/** A drawing as the AI is shown it: every line in the picture's pixels, whole numbers. */
export function editToAiLines(st: EditState, mPerPx: number): Array<{ x1: number; y1: number; x2: number; y2: number; type: FacetEdgeType }> {
  return st.lines.map((l) => {
    const a = st.pts[l.a], b = st.pts[l.b];
    return { x1: Math.round(a.x / mPerPx), y1: Math.round(a.y / mPerPx), x2: Math.round(b.x / mPerPx), y2: Math.round(b.y / mPerPx), type: l.type };
  });
}

// ── 2. Onto the crease the photo shows ──────────────────────────────────────────────────────────────────────────────

/** The photo in grey, in the window's frame: `mPerPx` metres a pixel. */
export interface GrayImage {
  width: number;
  height: number;
  data: Float32Array;
  mPerPx: number;
}

/** RGB to grey, softened once (a 3×3 box) so a crease two pixels wide reads as one. */
export function grayFrom(rgb: Uint8Array, width: number, height: number, mPerPx: number): GrayImage {
  const g = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) g[i] = 0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2];
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let s = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
      s += g[yy * width + xx]; n++;
    }
    out[y * width + x] = s / n;
  }
  return { width, height, data: out, mPerPx };
}

/** The grey at a point of the window (metres), between pixels. NaN off the picture. */
function grayAt(img: GrayImage, xm: number, ym: number): number {
  const x = xm / img.mPerPx - 0.5, y = ym / img.mPerPx - 0.5;
  const xi = Math.floor(x), yi = Math.floor(y);
  if (xi < 0 || yi < 0 || xi + 1 >= img.width || yi + 1 >= img.height) return NaN;
  const fx = x - xi, fy = y - yi, w = img.width, d = img.data;
  return (d[yi * w + xi] * (1 - fx) + d[yi * w + xi + 1] * fx) * (1 - fy) + (d[(yi + 1) * w + xi] * (1 - fx) + d[(yi + 1) * w + xi + 1] * fx) * fy;
}

/**
 * How strongly the photo shows the kind of crease a line of this kind sits on, along the middle of a straight line
 * from c in direction u, `len` metres long: a valley a dark line, a hip or a ridge a light cap, either one a change of
 * brightness from side to side; an edge (eave, rake, flashing) a change of brightness. Grey levels.
 */
export function creaseScore(img: GrayImage, c: EditPoint, u: EditPoint, len: number, type: FacetEdgeType): number {
  const n = { x: -u.y, y: u.x };
  const off = Math.max(img.mPerPx * 2.5, 0.06), step = Math.max(img.mPerPx * 1.6, 0.04);
  let line = 0, edge = 0, k = 0;
  for (let i = 0; i <= 20; i++) {
    const t = -0.35 + (0.7 * i) / 20;
    const px = c.x + u.x * t * len, py = c.y + u.y * t * len;
    const c0 = grayAt(img, px, py), cp = grayAt(img, px + n.x * off, py + n.y * off), cm = grayAt(img, px - n.x * off, py - n.y * off);
    const sp = grayAt(img, px + n.x * step, py + n.y * step), sm = grayAt(img, px - n.x * step, py - n.y * step);
    if ([c0, cp, cm, sp, sm].some(Number.isNaN)) continue;
    line += c0 - (cp + cm) / 2;
    edge += sp - sm;
    k++;
  }
  if (k < 8) return 0;
  line /= k;
  edge = Math.abs(edge / k);
  if (type === "VALLEY") return Math.max(-line, edge * 0.6);
  if (type === "HIP" || type === "RIDGE") return Math.max(line, edge * 0.6);
  return edge;
}

export interface SnapOptions {
  /** how far a line may slide sideways, metres */
  maxShiftM: number;
  /** how far it may turn, degrees */
  maxTurnDeg: number;
  /** a new place must show the crease at least this much (grey levels) … */
  minScore: number;
  /** … and this much more clearly than where the line was */
  minGain: number;
}
export const SNAP_DEFAULTS: SnapOptions = { maxShiftM: 0.45, maxTurnDeg: 6, minScore: 4, minGain: 2 };

/** One line slid and turned onto the clearest crease near it, or null when none is clearly better. */
export function snapLine(img: GrayImage, a: EditPoint, b: EditPoint, type: FacetEdgeType, o: SnapOptions = SNAP_DEFAULTS): { c: EditPoint; u: EditPoint; shift: number; gain: number } | null {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < 0.6) return null;
  const c0 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const ang0 = Math.atan2(b.y - a.y, b.x - a.x);
  const at = (d: number, turn: number) => {
    const ang = ang0 + (turn * Math.PI) / 180;
    const u = { x: Math.cos(ang), y: Math.sin(ang) };
    const n = { x: -Math.sin(ang0), y: Math.cos(ang0) };
    const c = { x: c0.x + n.x * d, y: c0.y + n.y * d };
    return { c, u, score: creaseScore(img, c, u, len, type) };
  };
  const base = at(0, 0).score;
  const stepM = Math.max(img.mPerPx / 2, 0.02);
  let best: { c: EditPoint; u: EditPoint; score: number; d: number } | null = null;
  for (let turn = -o.maxTurnDeg; turn <= o.maxTurnDeg + 1e-9; turn += 1) {
    for (let d = -o.maxShiftM; d <= o.maxShiftM + 1e-9; d += stepM) {
      const r = at(d, turn);
      if (!best || r.score > best.score) best = { ...r, d };
    }
  }
  if (!best || best.score < o.minScore || best.score < base + o.minGain) return null;
  return { c: best.c, u: best.u, shift: Math.abs(best.d), gain: best.score - base };
}

/**
 * Every line onto its crease, then every corner solved again (photoRules solveCorners): a point where two or more
 * moved lines meet goes to the place nearest all of them; the end of one line slides onto it. A corner that would move
 * more than `maxMoveM` stays (a crossing of two near-parallel lines is no corner). Lines in `locked` stay where they
 * are (set on a gutter already); lines running the way the shadows fall (`shadow`) move 15 cm at most.
 */
export function snapDrawing(st: EditState, img: GrayImage, o: SnapOptions = SNAP_DEFAULTS, maxMoveM = 0.7, locked: Set<number> = new Set(), shadow: EditPoint | null = null): { st: EditState; moved: number; meanShiftM: number } {
  const fitted = st.lines.map((l, i) => {
    const a = st.pts[l.a], b = st.pts[l.b];
    // a line running the way shadows fall moves only a little: a shadow beside it is a long straight dark line too
    const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const alongShadow = !!shadow && Math.abs(((b.x - a.x) * shadow.x + (b.y - a.y) * shadow.y) / L) >= Math.cos((12 * Math.PI) / 180);
    const s = locked.has(i) ? null : snapLine(img, a, b, l.type, alongShadow ? { ...o, maxShiftM: Math.min(o.maxShiftM, 0.15) } : o);
    if (s) return { ...s, moved: true };
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { c: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, u: { x: (b.x - a.x) / len, y: (b.y - a.y) / len }, shift: 0, gain: 0, moved: false };
  });
  const moved = fitted.filter((f) => f.moved);
  return { st: solveCorners(st, fitted, maxMoveM), moved: moved.length, meanShiftM: moved.length ? moved.reduce((s, f) => s + f.shift, 0) / moved.length : 0 };
}

// ── 3. Tidy ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Points closer than `mergeM` joined into one (at their middle); then each loose end within `joinM` of another point
 * joined to it, or else to the nearest line it nearly meets (the line split there). Lines drawn twice or of no length
 * go along the way.
 */
export function tidy(input: EditState, mergeM = 0.25, joinM = 0.6): { st: EditState; joined: number } {
  let st = compact(input);
  // join close points, middle first
  for (let i = 0; i < st.pts.length; i++) {
    for (let j = i + 1; j < st.pts.length; j++) {
      const p = st.pts[i], q = st.pts[j];
      if (!p || !q || Math.hypot(p.x - q.x, p.y - q.y) > mergeM) continue;
      const pts = [...st.pts];
      pts[i] = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      st = mergePoints({ pts, lines: st.lines }, j, i);
    }
  }
  st = compact(st);
  let joined = 0;
  for (let pass = 0; pass < 2; pass++) {
    const deg = new Map<number, number>();
    for (const l of st.lines) for (const k of [l.a, l.b]) deg.set(k, (deg.get(k) ?? 0) + 1);
    const loose = [...deg.entries()].filter(([, d]) => d === 1).map(([k]) => k);
    for (const k of loose) {
      const p = st.pts[k];
      if (!p) continue;
      const near = nearestPoint(st, p.x, p.y, joinM, k);
      if (near >= 0 && !st.lines.some((l) => (l.a === k && l.b === near) || (l.b === k && l.a === near))) {
        st = mergePoints(st, k, near);
        joined++;
        continue;
      }
      // the nearest line it nearly meets, not one of its own
      const others: EditState = { pts: st.pts, lines: st.lines.filter((l) => l.a !== k && l.b !== k) };
      const hit = nearestLine(others, p.x, p.y, joinM);
      if (hit && hit.t > 0.02 && hit.t < 0.98) {
        const line = others.lines[hit.i];
        const idx = st.lines.findIndex((l) => l === line);
        if (idx < 0) continue;
        const [s2, m] = splitLine(st, idx, hit.at);
        st = mergePoints(s2, k, m);
        joined++;
      }
    }
    st = compact(st);
  }
  return { st, joined };
}

// ── 4. Kinds checked against the heights ────────────────────────────────────────────────────────────────────────────

/** Heights of the roof over the window (metres above sea level, from Google's height map), and the ground's. */
export interface HeightMap {
  at(x: number, y: number): number | null;
  ground: number;
}

/**
 * Each line's kind against the heights, where they speak clearly. Both sides of the line are read 45 cm and 1.1 m
 * out, so each side's surface is known with its slope and can be carried back to the line: two faces that meet there
 * (a hip, a ridge, a valley) arrive at the same height, however steep; a lower roof (a porch, the first floor, a
 * garage) against the wall under a higher one arrives a wall's height apart (owner, 2026-11-16: "sometimes you connect
 * lower roof and higher roof as the same elevation roof … double check").
 *  · roof on both sides, the surfaces `LEVEL` (about 3 ft) or more apart all along: the lower roof meets the wall —
 *    flashing, whatever it was called: step flashing where the lower roof runs up along the wall, wall flashing where
 *    it meets the wall level;
 *  · roof on both sides, meeting: both falling away is a top line — a ridge when level, a hip when it climbs — and
 *    both rising away a valley (a flashing line with no step under it is one of these);
 *  · roof on one side only (the roof's edge): an eave where the roof beside it rises away from the edge and the edge
 *    stays level, a rake where it climbs along the edge (and where the climb does not say, a gutter along it makes
 *    it an eave) — and with the ground on the other side, a line called flashing or a valley is this edge too
 *    (flashing needs the wall of something higher beside it).
 * A change between near kinds (eave and rake, ridge and hip, step and wall flashing) is made only on a line long
 * enough to read the climb (1.5 m) and only when the climb is clearly one or the other, so a line read again — the
 * next round, a few centimetres moved — keeps its kind. Anything the heights leave unclear keeps its kind.
 */
export function retype(st: EditState, hm: HeightMap, gutters: Gutter[] = [], gray: GrayImage | null = null): { st: EditState; changed: number; levels: number } {
  let changed = 0, levels = 0;
  const ROOF = 2.2, NEAR = 0.45, FAR = 1.1, LEVEL = 0.9, CREASE = 0.12, FAMILY_LEN = 1.5;
  const GROUND = 1.0;
  type Side = { roof: boolean; low: boolean; g: number; edge: number; near: number };
  const lines = st.lines.map((l) => {
    if (l.type === "BREAK") return l;
    const a = st.pts[l.a], b = st.pts[l.b];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1) return l;
    const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len }, n = { x: -u.y, y: u.x };
    const m = Math.min(15, Math.max(5, Math.round((len * 0.7) / 0.5) + 1));
    const S: Array<{ s: number; L: Side; R: Side }> = [];
    for (let i = 0; i < m; i++) {
      const s = (0.15 + (0.7 * i) / (m - 1)) * len;
      const p = { x: a.x + u.x * s, y: a.y + u.y * s };
      // one side's surface: g its climb away from the line (m per m), edge its height carried back to the line
      const side = (dir: 1 | -1): Side | null => {
        const h1 = hm.at(p.x + dir * n.x * NEAR, p.y + dir * n.y * NEAR), h2 = hm.at(p.x + dir * n.x * FAR, p.y + dir * n.y * FAR);
        if (h1 == null || h2 == null) return null;
        const g = (h2 - h1) / (FAR - NEAR);
        return { roof: h1 - hm.ground > ROOF && h2 - hm.ground > ROOF, low: h2 - hm.ground < GROUND, g, edge: h1 - g * NEAR, near: h1 };
      };
      const L = side(1), R = side(-1);
      if (L && R) S.push({ s, L, R });
    }
    const k = S.length;
    if (k < 4) return l;
    const most = Math.ceil(0.8 * k);
    const nL = S.filter((q) => q.L.roof).length, nR = S.filter((q) => q.R.roof).length;
    // each reading counts only where it lands on the roof (by a corner the far one can fall off the roof's edge)
    const climb = (Q: typeof S, f: (q: (typeof S)[number]) => number) => Math.abs(slopeOf(Q.map((q) => q.s), Q.map(f)));
    const family = len >= FAMILY_LEN;
    const flashing = l.type === "STEP" || l.type === "WALL";
    let type: FacetEdgeType = l.type;
    if (nL >= most && nR >= most) {
      const B = S.filter((q) => q.L.roof && q.R.roof);
      const gap = B.map((q) => q.L.edge - q.R.edge);
      const gapMid = median(gap);
      // a step under a clear storey (1.5 m) needs the photo to back it: Google's height map blurs a narrow roof face (a
      // stepped eave's, a dormer's side) into what looks like a step up (owner's Redmond roof, 2026-11-17) — a wall or
      // its shadow shows as a band beside the line, and a higher roof's eave as an inside gutter along it
      const stepped = gap.filter((d) => Math.abs(d) > LEVEL && Math.sign(d) === Math.sign(gapMid)).length >= Math.ceil(0.8 * B.length)
        && (Math.abs(gapMid) >= 1.5 || !gray || gutterCover(a, b, gutters.filter((g) => g.inside), 0.45, 8) >= 0.4 || wallBand(gray, a, b));
      if (stepped) {
        // a lower roof against the wall of a higher one: never a hip, valley or ridge joining the two
        const lower = gapMid > 0 ? "R" : "L";
        const along = climb(B, (q) => q[lower].near), across = Math.abs(median(B.map((q) => q[lower].g)));
        const clear: FacetEdgeType | null = along < 0.12 ? "WALL" : along > 0.2 && along > across * 0.8 ? "STEP" : null;
        if (flashing) type = clear && family ? clear : l.type;
        else {
          type = clear ?? (along < 0.16 ? "WALL" : "STEP");
          levels++;
        }
      } else if (!flashing || Math.abs(gapMid) < 0.4) {
        const gL = median(B.map((q) => q.L.g)), gR = median(B.map((q) => q.R.g));
        if (gL < -CREASE && gR < -CREASE) {
          const along = climb(B, (q) => (q.L.edge + q.R.edge) / 2);
          const clear: FacetEdgeType | null = along < 0.08 ? "RIDGE" : along > 0.18 ? "HIP" : null;
          if (l.type === "RIDGE" || l.type === "HIP") type = clear && family ? clear : l.type;
          else type = clear ?? (along < 0.12 ? "RIDGE" : "HIP");
        } else if (gL > CREASE && gR > CREASE) type = "VALLEY";
      }
    } else if ((nL >= most && nR <= k - most) || (nR >= most && nL <= k - most)) {
      const roof = nL >= most ? "L" : "R", off = roof === "L" ? "R" : "L";
      // flashing or a valley needs roof (or the wall up to a higher one) on both sides; ground beside it (read at the
      // far mark: the near one can fall in the blur of the roof's edge) is the edge
      const onGround = S.filter((q) => q[off].low).length >= most;
      if (l.type === "EAVE" || l.type === "RAKE" || l.type === "RIDGE" || l.type === "HIP" || onGround) {
        const E = S.filter((q) => q[roof].roof);
        const along = climb(E, (q) => q[roof].near), across = Math.abs(median(E.map((q) => q[roof].g)));
        // where the climb does not say, a gutter does: gutters hang on eaves (owner, 2026-11-16)
        const clear: FacetEdgeType | null = along < 0.1 ? "EAVE" : along > 0.2 && along > across ? "RAKE" : gutterCover(a, b, gutters) >= 0.6 ? "EAVE" : null;
        if (l.type === "EAVE" || l.type === "RAKE") type = clear && family ? clear : l.type;
        else type = clear ?? (along < 0.15 ? "EAVE" : "RAKE");
      }
    }
    if (type !== l.type) changed++;
    return type === l.type ? l : { a: l.a, b: l.b, type };
  });
  return { st: { pts: st.pts, lines }, changed, levels };
}

/** Whether the photo shows a band beside a-b (a wall seen a little from the side, or the shadow it casts): the tone
 * just beside the line (10–45 cm) unlike the tone a metre out, on either side, along most of it. */
function wallBand(gray: GrayImage, a: EditPoint, b: EditPoint): boolean {
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  if (L < 0.5) return false;
  const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L }, n = { x: -u.y, y: u.x };
  for (const side of [1, -1]) {
    const diffs: number[] = [];
    for (let t = 0.2; t <= 0.8; t += 0.1) {
      const p = { x: a.x + u.x * t * L, y: a.y + u.y * t * L };
      const near: number[] = [], far: number[] = [];
      for (let o = 0.1; o <= 0.45; o += 0.07) near.push(grayAt(gray, p.x + n.x * o * side, p.y + n.y * o * side));
      for (let o = 0.8; o <= 1.4; o += 0.1) far.push(grayAt(gray, p.x + n.x * o * side, p.y + n.y * o * side));
      const nn = near.filter((x) => !Number.isNaN(x)), ff = far.filter((x) => !Number.isNaN(x));
      if (nn.length && ff.length) diffs.push(Math.abs(median(nn) - median(ff)));
    }
    if (diffs.length >= 4 && median(diffs) >= 12) return true;
  }
  return false;
}

function median(v: number[]): number {
  const s = [...v].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** The slope of ys over xs, the median of every pair's (one odd reading does not tip it); 0 with under two. */
function slopeOf(xs: number[], ys: number[]): number {
  const s: number[] = [];
  for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) if (Math.abs(xs[j] - xs[i]) > 1e-6) s.push((ys[j] - ys[i]) / (xs[j] - xs[i]));
  return s.length ? median(s) : 0;
}

// ── How close a drawing is to another (the automatic one against a person's) ────────────────────────────────────────

const group = (t: FacetEdgeType) => (t === "EAVE" || t === "RAKE" ? "EDGE" : t === "HIP" || t === "RIDGE" ? "TOP" : t);

/**
 * How much of `ref`'s line length an `auto` line lies on (within `tolM`), how much of `auto`'s lies on a `ref` line,
 * and of what is matched, how much is of the same kind (eaves and rakes count as one kind of edge, hips and ridges as
 * one kind of top line — a person and the heights can differ on where one becomes the other). Shares 0–1.
 */
export function matchScore(auto: EditState, ref: EditState, tolM = 0.5): { refCovered: number; autoOnRef: number; sameKind: number } {
  const side = (from: EditState, to: EditState) => {
    let total = 0, hit = 0, same = 0;
    for (const l of from.lines) {
      const a = from.pts[l.a], b = from.pts[l.b];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const n = Math.max(1, Math.ceil(len / 0.25));
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        total += len / n;
        const near = nearestLine(to, p.x, p.y, tolM);
        if (near) {
          hit += len / n;
          if (group(to.lines[near.i].type) === group(l.type)) same += len / n;
        }
      }
    }
    return { share: total ? hit / total : 0, same: hit ? same / hit : 0 };
  };
  const r = side(ref, auto), a = side(auto, ref);
  return { refCovered: r.share, autoOnRef: a.share, sameKind: r.same };
}

// ── What the AI is told ─────────────────────────────────────────────────────────────────────────────────────────────

export const ROOF_DRAW_SYSTEM = `You trace a roof's lines on an aerial photo, the way a roof-report artist does: every line sits exactly on a line the photo shows.

Kinds of line:
- EAVE: a level outer edge of the roof (the gutter side).
- RAKE: a sloped outer edge (the side of a gable).
- RIDGE: a level top line where two slopes meet.
- HIP: a sloped line going up from an outer corner where two slopes meet and the roof is higher along the line (a light cap line in the photo, or one slope lit and one dark).
- VALLEY: a sloped line going up from an inside corner where two slopes meet and the roof is lower along the line (a dark crease).
- STEP: where a lower roof runs along the side of a wall that rises above it.
- WALL: where a lower roof meets a wall above it along a level line.

Rules:
1. Trace the photo. A line goes on the edge or crease you can see. Never draw on shadows cast on the ground, on decks, patios, pergolas, driveways, cars or trees: list such things in notRoof instead.
2. Lines connect. Ridges end where hips or valleys start, or at a gable edge. A hip starts at an outer corner of the eaves; a valley at an inside corner. Every outer corner of the roof is the end of two edge lines. Use the very same x,y for an end that several lines share.
3. Where trees or shade hide part of the roof, continue it the way roofs normally continue (symmetric hip ends, straight eaves), using the slope picture to tell which way each slope faces.
4. Lower and higher roofs are not one surface. A house often has a lower roof (a porch, the first floor, a garage) beside a higher one. Where a lower roof runs into the wall under a higher roof, that line is STEP (running up the slope) or WALL (level) — never a hip, valley or ridge — and the lower roof's lines stop there: never join a lower roof's hip, valley or ridge to the higher roof's. The heights picture shows it: brighter is higher, and a sharp change of brightness inside the roof is such a meeting.
5. The edge of the roof can jog in and out — follow it. A round roof's edge is drawn as several short straight lines along the curve.
6. Keep lines from the draft that are right with the same coordinates; move, retype or delete the wrong ones; add the missing ones.
7. Coordinates are the picture's pixels: x from the left, y from the top. Return the complete drawing, every line, not only the changes.
8. Gutters are eaves. A gutter is a thin line along the roof — white, grey, or any colour the shingles are not. Every gutter hangs on an EAVE. The roof's edge runs along the gutter, never out into the shadow beyond it. A gutter inside the house outline is a higher roof's eave above a lower roof: draw that line, and draw the lower roof as its own roof (rule 4). An outer edge with no gutter is usually a RAKE.
9. Corners are square. Walls meet at right angles (a bay can be at 45°). Never cut across a corner with a slanted line where the photo shows the edge stepping in and out: follow the gutters around the step.
10. A dark area inside the house outline that is low (an entry, a courtyard, the shade beside a wall) is not roof: draw the edge around it, along its gutters.
11. Trees and their shadows never make a notch: where a tree hangs over the roof, the eave runs straight under it.
12. Chimneys, skylights and vents are not roof faces: draw no lines around them; the roof face goes on around them.
13. A stepped eave has a hip and a valley. Where an eave steps out (a short jog in the edge), a HIP runs up from the outer corner of the step and a VALLEY from its inside corner, side by side, with a narrow roof face between them — on the photo an even band. Draw both lines, as HIP and VALLEY, never as STEP or WALL.
14. A gap between two wings is not roof: never draw an edge straight across a dark gap between parts of the house — the edge steps in along the gutters on both sides of it.
15. A low-slope (flat) roof has no hips, valleys or ridges unless the photo clearly shows them; its outer edges are EAVEs.
16. Solar panels, skylights and roof units sit on the roof: the roof goes on under them — draw no lines round them, and do not move a line onto a panel's edge.
17. Draw this house only. Where it joins the house next door (a townhouse, a duplex), the drawing stops at the shared wall; never draw the neighbour's roof.`;

/** The words of one round: the size of the pictures, what each one is, and the drawing so far. */
/** What the photo and the heights show that the drawing has not got right yet, in the AI's picture pixels. */
export interface RoundClues {
  gutters: Array<{ x1: number; y1: number; x2: number; y2: number; inside: boolean }>;
  recesses: Array<{ x1: number; y1: number; x2: number; y2: number }>;
  chimneys: Array<{ x1: number; y1: number; x2: number; y2: number }>;
  /** stepped eaves still lacking their hip or valley: from the corner, the way it should run */
  stepped?: Array<{ x1: number; y1: number; x2: number; y2: number; kind: "HIP" | "VALLEY" }>;
  /** solar panels, low-slope areas, places the heights show roof but the photo does not (boxes); edges shared with the next house */
  panels?: Array<{ x1: number; y1: number; x2: number; y2: number }>;
  flats?: Array<{ x1: number; y1: number; x2: number; y2: number }>;
  mismatches?: Array<{ x1: number; y1: number; x2: number; y2: number }>;
  shared?: Array<{ x1: number; y1: number; x2: number; y2: number }>;
  /** sentences about the photo itself: which way shadows fall, how old it is against the heights */
  situation?: string[];
}

export function roundPrompt(input: { width: number; height: number; round: number; rounds: number; lines: ReturnType<typeof editToAiLines>; pitch: string | null; photoFrom: "eagleview" | "google"; slopeMap: boolean; clues?: RoundClues }): string {
  const c = input.clues;
  const marked = c && (c.gutters.length || c.recesses.length || c.chimneys.length || c.stepped?.length || c.panels?.length || c.flats?.length || c.mismatches?.length || c.shared?.length);
  const pics = [
    `Picture 1: the aerial photo (${input.photoFrom === "eagleview" ? "EagleView" : "Google"}), ${input.width} × ${input.height} pixels.`,
    `Picture 2: the same photo with the ${input.round === 1 ? "draft" : "current"} lines drawn on it — blue eaves, green rakes, red ridges, gold hips, purple valleys, black dashes step flashing, grey dots wall flashing.${marked ? " Marked over it: cyan dashes = gutters no line runs along yet, red crossed boxes = dark low areas inside the drawing (not roof), orange boxes = chimneys, gold arrows = a stepped eave's missing hip or valley (from the corner, the way it runs), blue boxes = solar panels, teal boxes = low-slope roof, magenta boxes = the heights show roof where the photo does not, magenta dashes = an edge shared with the house next door." : ""}`,
    input.slopeMap ? "Picture 3: the direction each slope faces, read off the roof's height map (same frame): red faces north, yellow east, cyan south, purple west, blends in between; grey is not roof. Two areas of different colour meet at a ridge, hip or valley." : null,
    input.slopeMap ? "Picture 4: the roof's heights (same frame): the brighter, the higher; dark grey is the ground. A lower roof (first floor, porch, garage) is darker than the roof above it, with a sharp step where the two meet." : null,
  ].filter(Boolean);
  const draft = input.lines.map((l) => `${l.type} ${l.x1},${l.y1} ${l.x2},${l.y2}`).join("\n");
  return [
    `Round ${input.round} of ${input.rounds}. ${input.round === 1 ? "The draft below was made from the roof's height map: right in places, off or missing in others." : "Below is the drawing after your last round, with each line moved onto the crease it sits on in the photo. Check it part by part against the photo and fix what is still wrong."}`,
    ...pics,
    input.pitch ? `The roof's main pitch is ${input.pitch}.` : "",
    `The ${input.round === 1 ? "draft" : "current"} lines (kind x1,y1 x2,y2), ${input.lines.length} of them:`,
    draft || "(none)",
    c?.gutters.length ? `Gutters on the photo that no line runs along yet (x1,y1 x2,y2) — each is an eave (rule 8); an inside one is a higher roof's eave above a lower roof:\n${c.gutters.map((g) => `${g.x1},${g.y1} ${g.x2},${g.y2}${g.inside ? " (inside: above a lower roof)" : ""}`).join("\n")}` : "",
    c?.recesses.length ? `Dark low areas inside the drawing (box x1,y1 x2,y2) — not roof, draw the edge around them (rule 10):\n${c.recesses.map((r) => `${r.x1},${r.y1} ${r.x2},${r.y2}`).join("\n")}` : "",
    c?.stepped?.length ? `Stepped eaves still lacking a line (corner x1,y1, running toward x2,y2) — rule 13:\n${c.stepped.map((e) => `${e.kind} from ${e.x1},${e.y1} toward ${e.x2},${e.y2}`).join("\n")}` : "",
    c?.panels?.length ? `Solar panels (box x1,y1 x2,y2) — the roof goes on under them; no lines round them (rule 16):\n${c.panels.map((r) => `${r.x1},${r.y1} ${r.x2},${r.y2}`).join("\n")}` : "",
    c?.flats?.length ? `Low-slope roof, under 2/12 (box x1,y1 x2,y2) — no hips, valleys or ridges there unless the photo shows them (rule 15):\n${c.flats.map((r) => `${r.x1},${r.y1} ${r.x2},${r.y2}`).join("\n")}` : "",
    c?.mismatches?.length ? `The heights show roof where the photo shows lawn or leaves (box x1,y1 x2,y2) — a tree over the roof, or the house changed between the two; follow the photo:\n${c.mismatches.map((r) => `${r.x1},${r.y1} ${r.x2},${r.y2}`).join("\n")}` : "",
    c?.shared?.length ? `Edges shared with the house next door (x1,y1 x2,y2) — the drawing stops there; no gutter or drip edge (rule 17):\n${c.shared.map((r) => `${r.x1},${r.y1} ${r.x2},${r.y2}`).join("\n")}` : "",
    ...(c?.situation ?? []),
    c?.chimneys.length ? `Chimneys found in the heights (box x1,y1 x2,y2) — no lines around them (rule 12):\n${c.chimneys.map((r) => `${r.x1},${r.y1} ${r.x2},${r.y2}`).join("\n")}` : "",
    "Answer with the complete drawing in the schema.",
  ].filter(Boolean).join("\n");
}
