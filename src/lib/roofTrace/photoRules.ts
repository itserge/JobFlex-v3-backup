// ROOF TRACE · WHAT THE PHOTO AND THE HEIGHTS SAY ABOUT THE EDGES (2026-11-16). The owner checked a roof from the
// estimator line by line and found six things wrong; the rules he approved ("Yes, do it"), each a step of every round
// of the automatic drawing (./autoRun), pure:
//
//   A. Gutters are eaves (owner: "Usually it's a gutters on the edges. And sometimes you can see it in different
//      colors."): a thin line of its own colour along the roof — white, grey, any colour the shingles are not — where
//      the heights show an edge (roof on one side only, or a higher roof's eave over a lower roof). Edge lines are set
//      on the gutter, not out in the shadow beyond it (findGutters, fitToGutters); a gutter no line covers is shown to
//      the AI and listed in the report (missingGutters).
//   B. Corners are square: a short slanted edge cut across a corner becomes the square jog the photo shows along its
//      gutters and edges, where that jog is the clearer one (squareCorners).
//   C. A dark area inside the drawing that is low in the heights (an entry, a courtyard) is not roof: shown to the AI
//      and listed (findRecesses).
//   D. Trees never make a notch: a step in an edge whose cut-out part is high in the heights (the roof — or a tree over
//      it) and green or dark in the photo is straightened out to the outer line (straightenTreeNotches).
//   E. Chimneys are not roof faces: a small box standing up from the roof, higher than all the roof round it
//      (findChimneys), on the roof as drawn (chimneysOnRoof); lines drawn round it go (dropChimneyLines).
//
// Window metres, x right, y down (lib/roofFacets/server PictureWindow), as in ./autoDraw.

import type { FacetEdgeType } from "@/lib/roofFacets/model";
import { compact, connect, deleteLine, movePoint, type EditPoint, type EditState } from "./edit";
import type { GrayImage, HeightMap } from "./autoDraw";

/** The photo in colour, in the window's frame. */
export interface ColorImage {
  width: number;
  height: number;
  rgb: Uint8Array;
  mPerPx: number;
}

/** A gutter seen on the photo, window metres. `inside`: roof on both sides, one higher — a higher roof's eave over a lower roof. */
export interface Gutter {
  a: EditPoint;
  b: EditPoint;
  len: number;
  /** how much its colour stands out from both sides (RGB distance) */
  strength: number;
  inside: boolean;
}

/** A box standing up from the roof (a chimney), window metres. */
export interface Chimney {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A dark, low area inside the drawing (not roof), window metres. */
export interface Recess {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  areaM2: number;
}

const ROOF = 2.2;
const EDGE = new Set<FacetEdgeType>(["EAVE", "RAKE", "STEP", "WALL"]);
const OUTER = new Set<FacetEdgeType>(["EAVE", "RAKE"]);

const len = (p: EditPoint, q: EditPoint) => Math.hypot(q.x - p.x, q.y - p.y);
const unit = (p: EditPoint, q: EditPoint) => { const l = len(p, q) || 1; return { x: (q.x - p.x) / l, y: (q.y - p.y) / l }; };
const dot = (p: EditPoint, q: EditPoint) => p.x * q.x + p.y * q.y;
const median = (v: number[]) => { if (!v.length) return NaN; const s = [...v].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const quantile = (v: number[], q: number) => { if (!v.length) return NaN; const s = [...v].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))]; };

function rgbAt(img: ColorImage, xm: number, ym: number): [number, number, number] | null {
  const x = xm / img.mPerPx - 0.5, y = ym / img.mPerPx - 0.5;
  const xi = Math.floor(x), yi = Math.floor(y);
  if (xi < 0 || yi < 0 || xi + 1 >= img.width || yi + 1 >= img.height) return null;
  const fx = x - xi, fy = y - yi, w = img.width, d = img.rgb;
  const out: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const i00 = (yi * w + xi) * 3 + c, i01 = i00 + 3, i10 = i00 + w * 3, i11 = i10 + 3;
    out[c] = (d[i00] * (1 - fx) + d[i01] * fx) * (1 - fy) + (d[i10] * (1 - fx) + d[i11] * fx) * fy;
  }
  return out;
}

function grayAt(img: GrayImage, xm: number, ym: number): number {
  const x = xm / img.mPerPx - 0.5, y = ym / img.mPerPx - 0.5;
  const xi = Math.floor(x), yi = Math.floor(y);
  if (xi < 0 || yi < 0 || xi + 1 >= img.width || yi + 1 >= img.height) return NaN;
  const fx = x - xi, fy = y - yi, w = img.width, d = img.data;
  return (d[yi * w + xi] * (1 - fx) + d[yi * w + xi + 1] * fx) * (1 - fy) + (d[(yi + 1) * w + xi] * (1 - fx) + d[(yi + 1) * w + xi + 1] * fx) * fy;
}

const colorDist = (p: [number, number, number], q: [number, number, number]) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
const roofAt = (hm: HeightMap, x: number, y: number) => { const h = hm.at(x, y); return h != null && h - hm.ground > ROOF; };

// ── The house's main direction ──────────────────────────────────────────────────────────────────────────────────────

/** The direction most of the drawing's length runs (walls meet square, so it and the square to it), radians in [0, π/2). */
export function mainAxis(st: EditState): number {
  const bins = new Float64Array(90);
  for (const l of st.lines) {
    const a = st.pts[l.a], b = st.pts[l.b];
    const L = len(a, b);
    if (L < 1.5) continue;
    const deg = ((((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI) % 90) + 90) % 90;
    bins[Math.floor(deg) % 90] += L;
  }
  let best = -1, bv = 0;
  for (let i = 0; i < 90; i++) {
    let s = 0;
    for (let k = -3; k <= 3; k++) s += bins[(i + k + 90) % 90];
    if (s > bv) { bv = s; best = i; }
  }
  if (best < 0) return 0;
  // the mean of the bins near the top, on the 90° circle
  let sx = 0, sy = 0;
  for (let k = -4; k <= 4; k++) {
    const i = (best + k + 90) % 90, th = ((best + k + 0.5) * 4 * Math.PI) / 180;
    sx += bins[i] * Math.cos(th); sy += bins[i] * Math.sin(th);
  }
  const deg = ((((Math.atan2(sy, sx) * 180) / Math.PI / 4) % 90) + 90) % 90;
  return (deg * Math.PI) / 180;
}

// ── A. Gutters ──────────────────────────────────────────────────────────────────────────────────────────────────────

export const GUTTER_DEFAULTS = {
  /** a gutter is at least this long, metres */
  minLenM: 1.2,
  /** a gap this long or less (a downspout, a branch) does not break it */
  gapM: 0.3,
  /** its colour stands out from both sides by at least this (RGB distance) */
  minContrast: 26,
  /** the sides are read this far out, metres (a gutter is 10–20 cm wide) */
  sideM: 0.22,
  /** along its length its colour, and the roof's beside it, varies by no more than this (RGB) */
  maxSpread: 60,
};

/**
 * The gutters on the photo: thin lines whose colour differs from both sides, along the house's directions (and at 45°
 * to them, for bays), where the heights show an edge — roof on one side only, or a higher roof beside a lower one —
 * so a hip's light cap or a valley's dark crease (roof on both sides, one level) is no gutter. Without heights, every
 * thin line counts.
 */
export function findGutters(img: ColorImage, hm: HeightMap | null, axis: number, o = GUTTER_DEFAULTS): Gutter[] {
  const W = img.width * img.mPerPx, H = img.height * img.mPerPx;
  const side = Math.max(o.sideM, img.mPerPx * 2.2);
  const dt = Math.max(img.mPerPx * 0.7, 0.03), ds = Math.max(img.mPerPx, 0.05);
  const near = nearRoof(hm, W, H, 2);
  const out: Gutter[] = [];
  for (const ang of [axis, axis + Math.PI / 2, axis + Math.PI / 4, axis + (3 * Math.PI) / 4]) {
    const d = { x: Math.cos(ang), y: Math.sin(ang) }, n = { x: -d.y, y: d.x };
    const corners = [[0, 0], [W, 0], [0, H], [W, H]].map(([x, y]) => ({ s: x * d.x + y * d.y, t: x * n.x + y * n.y }));
    const s0 = Math.min(...corners.map((c) => c.s)), s1 = Math.max(...corners.map((c) => c.s));
    const t0 = Math.min(...corners.map((c) => c.t)), t1 = Math.max(...corners.map((c) => c.t));
    const runs: Array<{ t: number; sa: number; sb: number; r: number }> = [];
    // a gutter keeps its colour along its length, and the roof beside it is smooth (leaves and their shade are not)
    const acc = { c: new Float64Array(4), l: new Float64Array(4), r: new Float64Array(4) };
    const add = (m: Float64Array, v: [number, number, number]) => { m[0] += v[0]; m[1] += v[1]; m[2] += v[2]; m[3] += v[0] * v[0] + v[1] * v[1] + v[2] * v[2]; };
    const spread = (m: Float64Array, k: number) => Math.sqrt(Math.max(0, m[3] / k - ((m[0] / k) ** 2 + (m[1] / k) ** 2 + (m[2] / k) ** 2)));
    for (let t = t0; t <= t1; t += dt) {
      let start = NaN, last = NaN, sum = 0, k = 0;
      const flush = () => {
        if (!Number.isNaN(start) && last - start >= o.minLenM) {
          const mc = [acc.c[0] / k, acc.c[1] / k, acc.c[2] / k];
          const leafy = mc[1] > mc[0] + 8 && mc[1] > mc[2] + 3;
          if (!leafy && spread(acc.c, k) <= o.maxSpread && Math.min(spread(acc.l, k), spread(acc.r, k)) <= o.maxSpread) runs.push({ t, sa: start, sb: last, r: sum / k });
        }
        start = NaN; sum = 0; k = 0;
        for (const m of [acc.c, acc.l, acc.r]) m.fill(0);
      };
      for (let s = s0; s <= s1; s += ds) {
        const x = s * d.x + t * n.x, y = s * d.y + t * n.y;
        type Px = [number, number, number] | null;
        let r = 0, c: Px = null, L: Px = null, R: Px = null;
        if (x >= 0 && y >= 0 && x <= W && y <= H && near(x, y)) {
          c = rgbAt(img, x, y); L = rgbAt(img, x + n.x * side, y + n.y * side); R = rgbAt(img, x - n.x * side, y - n.y * side);
          // apart from both sides — and not merely between them, as the blurred middle of any change of colour is
          if (c && L && R) { const dl = colorDist(c, L), dr = colorDist(c, R); r = Math.min(dl, dr, (dl + dr - colorDist(L, R)) / 2); }
        }
        if (r >= o.minContrast && c && L && R) {
          if (Number.isNaN(start)) start = s;
          last = s; sum += r; k++;
          add(acc.c, c); add(acc.l, L); add(acc.r, R);
        } else if (!Number.isNaN(start) && s - last > o.gapM) flush();
      }
      flush();
    }
    // the clearest first; one gutter to a stripe 25 cm wide
    runs.sort((p, q) => q.r * (q.sb - q.sa) - p.r * (p.sb - p.sa));
    const kept: typeof runs = [];
    for (const r of runs) {
      if (kept.some((k) => Math.abs(k.t - r.t) < 0.25 && Math.min(k.sb, r.sb) - Math.max(k.sa, r.sa) > 0.5 * Math.min(k.sb - k.sa, r.sb - r.sa))) continue;
      kept.push(r);
    }
    for (const r of kept) {
      const a = { x: r.sa * d.x + r.t * n.x, y: r.sa * d.y + r.t * n.y }, b = { x: r.sb * d.x + r.t * n.x, y: r.sb * d.y + r.t * n.y };
      if (!hm) { out.push({ a, b, len: r.sb - r.sa, strength: r.r, inside: false }); continue; }
      // cut where what is beside it changes: a gutter running on past a lower roof is an outer one, then an inside one
      for (const piece of edgePieces(hm, a, b, n, o.minLenM)) out.push({ ...piece, strength: r.r });
    }
  }
  return out;
}

/** Near the roof (within `padM` of a cell the heights call roof); everywhere without heights. */
function nearRoof(hm: HeightMap | null, W: number, H: number, padM: number): (x: number, y: number) => boolean {
  if (!hm) return () => true;
  const g = 0.5, nx = Math.ceil(W / g) + 1, ny = Math.ceil(H / g) + 1;
  const roof = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (roofAt(hm, i * g, j * g)) roof[j * nx + i] = 1;
  const r = Math.ceil(padM / g), near = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (!roof[j * nx + i]) continue;
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      const ii = i + di, jj = j + dj;
      if (ii >= 0 && jj >= 0 && ii < nx && jj < ny) near[jj * nx + ii] = 1;
    }
  }
  return (x, y) => { const i = Math.round(x / g), j = Math.round(y / g); return i >= 0 && j >= 0 && i < nx && j < ny && near[j * nx + i] === 1; };
}

/** What the heights show beside a point of a line (normal n): an outer edge (roof on one side only), an inside one
 * (roof on both sides a storey apart: a higher roof's eave over a lower roof), no edge, or nothing to tell by. */
function edgeClassAt(hm: HeightMap, p: EditPoint, n: EditPoint): "outer" | "inside" | "none" | null {
  const sideH = (dir: 1 | -1) => {
    const hs = [0.6, 1.1].map((o) => hm.at(p.x + dir * n.x * o, p.y + dir * n.y * o));
    if (hs.some((h) => h == null)) return null;
    return { roof: hs.every((h) => (h as number) - hm.ground > ROOF), h: ((hs[0] as number) + (hs[1] as number)) / 2 };
  };
  const P = sideH(1), M = sideH(-1);
  if (!P || !M) return null;
  if (P.roof !== M.roof) return "outer";
  if (P.roof && M.roof && Math.abs(P.h - M.h) >= 0.9) return "inside";
  return "none";
}

/** The stretches of a-b where the heights show an edge, each outer or inside, `minLenM` or longer. */
function edgePieces(hm: HeightMap, a: EditPoint, b: EditPoint, n: EditPoint, minLenM: number): Array<{ a: EditPoint; b: EditPoint; len: number; inside: boolean }> {
  const L = len(a, b), u = unit(a, b), step = 0.5, k = Math.max(1, Math.round(L / step));
  const cls = Array.from({ length: k }, (_, i) => edgeClassAt(hm, { x: a.x + u.x * (i + 0.5) * (L / k), y: a.y + u.y * (i + 0.5) * (L / k) }, n));
  // a lone odd reading between two alike is taken as theirs
  for (let i = 1; i < k - 1; i++) if (cls[i - 1] === cls[i + 1] && cls[i] !== cls[i - 1]) cls[i] = cls[i - 1];
  const out: Array<{ a: EditPoint; b: EditPoint; len: number; inside: boolean }> = [];
  let i = 0;
  while (i < k) {
    let j = i;
    while (j + 1 < k && cls[j + 1] === cls[i]) j++;
    const c = cls[i];
    const s0 = (i * L) / k, s1 = ((j + 1) * L) / k;
    if ((c === "outer" || c === "inside") && s1 - s0 >= minLenM) out.push({ a: { x: a.x + u.x * s0, y: a.y + u.y * s0 }, b: { x: a.x + u.x * s1, y: a.y + u.y * s1 }, len: s1 - s0, inside: c === "inside" });
    i = j + 1;
  }
  return out;
}

/** How much of a-b (0–1) lies within `tolM` of a gutter running the same way (within `angDeg`). */
export function gutterCover(a: EditPoint, b: EditPoint, gutters: Gutter[], tolM = 0.35, angDeg = 6): number {
  const L = len(a, b);
  if (L < 0.2 || !gutters.length) return 0;
  const u = unit(a, b), n = { x: -u.y, y: u.x }, cosTol = Math.cos((angDeg * Math.PI) / 180);
  const spans: Array<[number, number]> = [];
  for (const g of gutters) {
    if (Math.abs(dot(u, unit(g.a, g.b))) < cosTol) continue;
    const oa = dot({ x: g.a.x - a.x, y: g.a.y - a.y }, n), ob = dot({ x: g.b.x - a.x, y: g.b.y - a.y }, n);
    if (Math.abs(oa) > tolM + 0.1 || Math.abs(ob) > tolM + 0.1 || Math.abs((oa + ob) / 2) > tolM) continue;
    const sa = dot({ x: g.a.x - a.x, y: g.a.y - a.y }, u), sb = dot({ x: g.b.x - a.x, y: g.b.y - a.y }, u);
    const lo = Math.max(0, Math.min(sa, sb)), hi = Math.min(L, Math.max(sa, sb));
    if (hi > lo) spans.push([lo, hi]);
  }
  spans.sort((p, q) => p[0] - q[0]);
  let covered = 0, end = -Infinity;
  for (const [lo, hi] of spans) {
    if (hi <= end) continue;
    covered += hi - Math.max(lo, end);
    end = hi;
  }
  return Math.min(1, covered / L);
}

/**
 * Every point where moved lines meet, solved again: the place nearest all its lines (least squares); a point on one
 * line (or on lines running the same way) slides square onto it. A corner that would move more than `maxMoveM` stays.
 * `fitted[i]` is line i as it should run (through c, along u) and whether it moved.
 */
export function solveCorners(st: EditState, fitted: Array<{ c: EditPoint; u: EditPoint; moved: boolean }>, maxMoveM: number): EditState {
  const at = new Map<number, number[]>();
  st.lines.forEach((l, i) => { for (const k of [l.a, l.b]) at.set(k, [...(at.get(k) ?? []), i]); });
  const pts = st.pts.map((p, k) => {
    const ids = at.get(k) ?? [];
    if (!ids.length || !ids.some((i) => fitted[i].moved)) return p;
    // minimise the squared distances to the lines through this point: Σ(I − uuᵀ) x = Σ(I − uuᵀ) c
    let a11 = 0, a12 = 0, a22 = 0, b1 = 0, b2 = 0;
    for (const i of ids) {
      const { c, u } = fitted[i];
      const m11 = 1 - u.x * u.x, m12 = -u.x * u.y, m22 = 1 - u.y * u.y;
      a11 += m11; a12 += m12; a22 += m22;
      b1 += m11 * c.x + m12 * c.y; b2 += m12 * c.x + m22 * c.y;
    }
    const det = a11 * a22 - a12 * a12;
    let q: EditPoint;
    if (ids.length >= 2 && det > 0.05 * ids.length) q = { x: (a22 * b1 - a12 * b2) / det, y: (a11 * b2 - a12 * b1) / det };
    else {
      let sx = 0, sy = 0;
      for (const i of ids) {
        const { c, u } = fitted[i];
        const t = (p.x - c.x) * u.x + (p.y - c.y) * u.y;
        sx += c.x + u.x * t; sy += c.y + u.y * t;
      }
      q = { x: sx / ids.length, y: sy / ids.length };
    }
    return Math.hypot(q.x - p.x, q.y - p.y) <= maxMoveM ? q : p;
  });
  return { pts, lines: st.lines };
}

/**
 * Edge lines (eaves, rakes, flashing) set on the gutter running beside them — up to `maxShiftM` across, a few degrees
 * turned, along at least half the line (or most of the gutter) — and the corners solved again. The lines set on a
 * gutter are returned as `locked`, so the crease snap that follows leaves them there (the strongest change of
 * brightness is often the shadow beyond the gutter, the owner's sixth point).
 */
export function fitToGutters(st: EditState, gutters: Gutter[], o = { maxShiftM: 0.8, maxTurnDeg: 4 }): { st: EditState; onGutter: number; moved: number; locked: Set<number> } {
  const locked = new Set<number>();
  let moved = 0;
  const cosTol = Math.cos((o.maxTurnDeg * Math.PI) / 180);
  const fitted = st.lines.map((l, i) => {
    const a = st.pts[l.a], b = st.pts[l.b], L = len(a, b);
    const u = unit(a, b), mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const keep = { c: mid, u, moved: false };
    if (!EDGE.has(l.type) || L < 1) return keep;
    const n = { x: -u.y, y: u.x };
    let best: { g: Gutter; score: number; off: number } | null = null;
    for (const g of gutters) {
      const gu = unit(g.a, g.b);
      if (Math.abs(dot(u, gu)) < cosTol) continue;
      const sa = dot({ x: g.a.x - a.x, y: g.a.y - a.y }, u), sb = dot({ x: g.b.x - a.x, y: g.b.y - a.y }, u);
      const over = Math.min(L, Math.max(sa, sb)) - Math.max(0, Math.min(sa, sb));
      if (over < 1 || over < Math.min(0.5 * L, 0.8 * g.len)) continue;
      const sMid = (Math.max(0, Math.min(sa, sb)) + Math.min(L, Math.max(sa, sb))) / 2;
      const pOn = { x: a.x + u.x * sMid, y: a.y + u.y * sMid };
      const gt = dot({ x: pOn.x - g.a.x, y: pOn.y - g.a.y }, gu);
      const off = dot({ x: g.a.x + gu.x * gt - pOn.x, y: g.a.y + gu.y * gt - pOn.y }, n);
      if (Math.abs(off) > o.maxShiftM) continue;
      const score = (over * g.strength) / (1 + 2 * Math.abs(off));
      if (!best || score > best.score) best = { g, score, off };
    }
    if (!best) return keep;
    locked.add(i);
    const gu0 = unit(best.g.a, best.g.b), gu = dot(gu0, u) < 0 ? { x: -gu0.x, y: -gu0.y } : gu0;
    const t = dot({ x: mid.x - best.g.a.x, y: mid.y - best.g.a.y }, gu);
    const c = { x: best.g.a.x + gu.x * t, y: best.g.a.y + gu.y * t };
    const turned = 1 - Math.abs(dot(u, gu)) > 1e-5;
    if (Math.abs(best.off) < 0.02 && !turned) return { c, u: gu, moved: false };
    moved++;
    return { c, u: gu, moved: true };
  });
  return { st: solveCorners(st, fitted, 1.0), onGutter: locked.size, moved, locked };
}

/**
 * Gutters (1.5 m or longer) on this house — within a metre of the drawing's outer bounds (a neighbour's gutters are
 * not ours) — along which no line runs (less than half covered): a line the drawing is missing.
 */
export function missingGutters(st: EditState, gutters: Gutter[]): Gutter[] {
  const hull = convexHull(st.lines.flatMap((l) => [st.pts[l.a], st.pts[l.b]]));
  return gutters.filter((g) => {
    if (g.len < 1.5 || hull.length < 3) return false;
    if (hullDistance(hull, { x: (g.a.x + g.b.x) / 2, y: (g.a.y + g.b.y) / 2 }) > 1.0) return false;
    const asGutters: Gutter[] = st.lines.map((l) => ({ a: st.pts[l.a], b: st.pts[l.b], len: len(st.pts[l.a], st.pts[l.b]), strength: 1, inside: false }));
    return gutterCover(g.a, g.b, asGutters, 0.4, 8) < 0.5;
  });
}

// ── B. Square corners ───────────────────────────────────────────────────────────────────────────────────────────────

/**
 * How clearly a-b is the roof's edge (0–1): the share of it where the heights show an edge (roof on one side only, or
 * a storey between) times how clearly the photo shows one (a gutter on it, or a change of brightness across it). The
 * heights keep the edge of a dark patch on the ground, which the photo shows just as sharply, from passing for it.
 */
function edgeSupport(a: EditPoint, b: EditPoint, gutters: Gutter[], gray: GrayImage, hm: HeightMap): number {
  const L = len(a, b);
  if (L < 0.2) return 0;
  const u = unit(a, b), n = { x: -u.y, y: u.x }, s = Math.max(gray.mPerPx * 2, 0.1);
  let edges = 0, told = 0;
  for (let i = 0; i <= 6; i++) {
    const t = 0.15 + (0.7 * i) / 6, c = edgeClassAt(hm, { x: a.x + u.x * t * L, y: a.y + u.y * t * L }, n);
    if (c == null) continue;
    told++;
    if (c !== "none") edges++;
  }
  const heights = told ? edges / told : 0;
  let step = 0, k = 0;
  for (let i = 0; i <= 12; i++) {
    const t = 0.15 + (0.7 * i) / 12, p = { x: a.x + u.x * t * L, y: a.y + u.y * t * L };
    const g1 = grayAt(gray, p.x + n.x * s, p.y + n.y * s), g2 = grayAt(gray, p.x - n.x * s, p.y - n.y * s);
    if (Number.isNaN(g1) || Number.isNaN(g2)) continue;
    step += Math.abs(g1 - g2); k++;
  }
  return heights * Math.max(gutterCover(a, b, gutters, 0.3, 6), k ? Math.min(1, step / k / 25) : 0);
}

/**
 * A short eave or rake running slanted to the house (8°–82° off its directions) replaced by the two square legs that
 * join its ends — the jog the roof makes — when those legs are the roof's edge clearly (heights and photo, edgeSupport)
 * and clearly more than the slanted line is. A slanted edge the roof itself has (a bay at 45°) stays.
 */
export function squareCorners(st: EditState, axis: number, gutters: Gutter[], gray: GrayImage, hm: HeightMap, o = { maxLenM: 5, minOffDeg: 8 }): { st: EditState; squared: number } {
  const e1 = { x: Math.cos(axis), y: Math.sin(axis) }, e2 = { x: -e1.y, y: e1.x };
  const axisDeg = (axis * 180) / Math.PI;
  const pts = [...st.pts];
  const lines: EditState["lines"] = [];
  let squared = 0;
  for (const l of st.lines) {
    const a = st.pts[l.a], b = st.pts[l.b], L = len(a, b);
    const deg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    const off = ((((deg - axisDeg) % 90) + 90) % 90);
    if (!OUTER.has(l.type) || L < 0.6 || L > o.maxLenM || Math.min(off, 90 - off) < o.minOffDeg) { lines.push(l); continue; }
    const v = { x: b.x - a.x, y: b.y - a.y }, t1 = dot(v, e1), t2 = dot(v, e2);
    if (Math.min(Math.abs(t1), Math.abs(t2)) < 0.3) { lines.push(l); continue; }
    const slant = edgeSupport(a, b, gutters, gray, hm);
    let best: { c: EditPoint; s: number } | null = null;
    for (const c of [{ x: a.x + e1.x * t1, y: a.y + e1.y * t1 }, { x: a.x + e2.x * t2, y: a.y + e2.y * t2 }]) {
      const la = len(a, c), lb = len(c, b);
      const s = (la * edgeSupport(a, c, gutters, gray, hm) + lb * edgeSupport(c, b, gutters, gray, hm)) / (la + lb);
      if (!best || s > best.s) best = { c, s };
    }
    if (!best || best.s < 0.45 || best.s < slant + 0.2) { lines.push(l); continue; }
    const k = pts.length;
    pts.push(best.c);
    lines.push({ a: l.a, b: k, type: l.type }, { a: k, b: l.b, type: l.type });
    squared++;
  }
  return { st: squared ? compact({ pts, lines }) : st, squared };
}

// ── D. Trees never make a notch ─────────────────────────────────────────────────────────────────────────────────────

/**
 * A step in an edge — an eave or rake, a short jog (≤ 1.5 m) across, then the edge going on the same way — where the
 * part the step cuts out of the roof is high in the heights (roof, or a tree over it) and green or dark in the photo:
 * a tree, so the outer line runs on straight and the step goes. A step whose cut-out part is low (the ground) is a
 * real jog of the house and stays.
 */
export function straightenTreeNotches(input: EditState, hm: HeightMap, img: ColorImage, gray: GrayImage): { st: EditState; straightened: number } {
  let st = input, straightened = 0;
  for (let pass = 0; pass < 12; pass++) {
    const at = new Map<number, number[]>();
    st.lines.forEach((l, i) => { for (const k of [l.a, l.b]) at.set(k, [...(at.get(k) ?? []), i]); });
    const other = (k: number, not: number) => { const ids = (at.get(k) ?? []).filter((i) => i !== not); return ids.length === 1 ? ids[0] : -1; };
    const end = (i: number, k: number) => (st.lines[i].a === k ? st.lines[i].b : st.lines[i].a);
    let done = false;
    for (let j = 0; j < st.lines.length && !done; j++) {
      const J = st.lines[j], p1 = J.a, p2 = J.b;
      const LJ = len(st.pts[p1], st.pts[p2]);
      if (LJ < 0.15 || LJ > 1.5) continue;
      const iA = other(p1, j), iB = other(p2, j);
      if (iA < 0 || iB < 0 || !OUTER.has(st.lines[iA].type) || !OUTER.has(st.lines[iB].type)) continue;
      const p0 = end(iA, p1), p3 = end(iB, p2);
      const P0 = st.pts[p0], P1 = st.pts[p1], P2 = st.pts[p2], P3 = st.pts[p3];
      if (len(P0, P1) < 1 || len(P2, P3) < 1) continue;
      const uA = unit(P0, P1), uB = unit(P2, P3), uJ = unit(P1, P2);
      if (dot(uA, uB) < Math.cos((8 * Math.PI) / 180) || Math.abs(dot(uJ, uA)) > Math.cos((50 * Math.PI) / 180)) continue;
      // outward from A: the lower side
      const nA0 = { x: -uA.y, y: uA.x }, mA = { x: (P0.x + P1.x) / 2, y: (P0.y + P1.y) / 2 };
      const hp = hm.at(mA.x + nA0.x * 1.2, mA.y + nA0.y * 1.2), hn = hm.at(mA.x - nA0.x * 1.2, mA.y - nA0.y * 1.2);
      if (hp == null || hn == null || Math.abs(hp - hn) < 0.8) continue;
      const nA = hp < hn ? nA0 : { x: -nA0.x, y: -nA0.y };
      const off = dot({ x: P2.x - P1.x, y: P2.y - P1.y }, nA);
      if (Math.abs(off) < 0.15 || Math.abs(off) > 1.5) continue;
      // the inner segment (the step cut into the roof): A when B lies further out, else B. Either way the part it cut
      // out lies outward of it (towards nA), `depth` deep, and the roof is inward of it.
      const innerIsB = off < 0;
      const inner = innerIsB ? { from: P2, dir: uB, L: len(P2, P3) } : { from: P1, dir: { x: -uA.x, y: -uA.y }, L: len(P0, P1) };
      const out = nA;
      const depth = Math.abs(off);
      let n = 0, high = 0, notRoofLook = 0;
      const tones: number[] = [];
      for (let s = 0.2; s <= Math.min(2.5, inner.L); s += 0.25) {
        const base = { x: inner.from.x + inner.dir.x * s, y: inner.from.y + inner.dir.y * s };
        for (let k = 1.0; k <= 2.5; k += 0.5) { const g = grayAt(gray, base.x - out.x * k, base.y - out.y * k); if (!Number.isNaN(g)) tones.push(g); }
        for (let q = 0.15; q <= depth - 0.08; q += 0.15) {
          const p = { x: base.x + out.x * q, y: base.y + out.y * q };
          const h = hm.at(p.x, p.y), g = grayAt(gray, p.x, p.y);
          if (h == null || Number.isNaN(g)) continue;
          n++;
          if (h - hm.ground > ROOF) high++;
        }
      }
      if (n < 4) continue;
      const roofTone = median(tones);
      // second pass for the look, now that the roof's tone is known
      for (let s = 0.2; s <= Math.min(2.5, inner.L); s += 0.25) {
        const base = { x: inner.from.x + inner.dir.x * s, y: inner.from.y + inner.dir.y * s };
        for (let q = 0.15; q <= depth - 0.08; q += 0.15) {
          const p = { x: base.x + out.x * q, y: base.y + out.y * q };
          const c = rgbAt(img, p.x, p.y), g = grayAt(gray, p.x, p.y);
          if (!c || Number.isNaN(g)) continue;
          const green = c[1] > c[0] + 6 && c[1] > c[2] + 2;
          if (green || g < 0.65 * roofTone) notRoofLook++;
        }
      }
      if (high < 0.6 * n || notRoofLook < 0.35 * n) continue;
      // straighten: the outer line runs on to where the edge beyond the inner segment turns
      if (!innerIsB) {
        // A is inner (p0→p1), B outer (p2→p3): B runs back to the edge before p0
        const iC = other(p0, iA);
        if (iC < 0 || !EDGE.has(st.lines[iC].type)) continue;
        const X = cross(P3, { x: -uB.x, y: -uB.y }, P0, unit(P0, st.pts[end(iC, p0)]));
        if (!X || len(X, P0) > 2.0) continue;
        st = movePoint(st, p0, X);
        st = connect(st, p0, p2, st.lines[iB].type);
        st = deleteLine(deleteLine(st, Math.max(j, iA)), Math.min(j, iA));
      } else {
        const iC = other(p3, iB);
        if (iC < 0 || !EDGE.has(st.lines[iC].type)) continue;
        const X = cross(P0, uA, P3, unit(P3, st.pts[end(iC, p3)]));
        if (!X || len(X, P3) > 2.0) continue;
        st = movePoint(st, p3, X);
        st = connect(st, p1, p3, st.lines[iA].type);
        st = deleteLine(deleteLine(st, Math.max(j, iB)), Math.min(j, iB));
      }
      st = compact(st);
      straightened++;
      done = true;
    }
    if (!done) break;
  }
  return { st, straightened };
}

/** Where the line through p along u meets the line through q along v (null when they run nearly the same way). */
function cross(p: EditPoint, u: EditPoint, q: EditPoint, v: EditPoint): EditPoint | null {
  const det = u.x * v.y - u.y * v.x;
  if (Math.abs(det) < 0.2) return null;
  const t = ((q.x - p.x) * v.y - (q.y - p.y) * v.x) / det;
  return { x: p.x + u.x * t, y: p.y + u.y * t };
}

// ── E. Chimneys ─────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Boxes standing up from the roof: a top (the cells within 0.4 m of a high point, joined to it) 0.3–2.6 m across —
 * a ridge's top runs on much longer — with a sharp drop just outside it to the roof (at least 0.35 m lower within
 * 0.3–0.7 m of its edge: walls, where the top of a small pyramid roof only slopes away), and not leafy in the photo.
 * It may stand at the roof's edge (a chimney up an outside wall): roof on part of the ring round it is enough. Window
 * metres; chimneysOnRoof then keeps the ones on the roof as drawn.
 */
export function findChimneys(hm: HeightMap, widthM: number, heightM: number, img?: ColorImage): Chimney[] {
  const g = 0.2, nx = Math.ceil(widthM / g), ny = Math.ceil(heightM / g);
  const h = new Float32Array(nx * ny).fill(NaN);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const v = hm.at((i + 0.5) * g, (j + 0.5) * g); if (v != null) h[j * nx + i] = v; }
  const H = (i: number, j: number) => (i < 0 || j < 0 || i >= nx || j >= ny ? NaN : h[j * nx + i]);
  const out: Chimney[] = [];
  const taken = new Uint8Array(nx * ny);
  for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const top = H(i, j);
    if (Number.isNaN(top) || top - hm.ground < ROOF || taken[j * nx + i]) continue;
    let peak = true;
    for (let dj = -1; dj <= 1 && peak; dj++) for (let di = -1; di <= 1; di++) if ((di || dj) && H(i + di, j + dj) > top) { peak = false; break; }
    if (!peak) continue;
    // its top: the cells within 0.4 m of the high point, joined to it
    const stack = [j * nx + i], cells: number[] = [], seen = new Set<number>([j * nx + i]);
    while (stack.length && cells.length <= 200) {
      const c = stack.pop()!, ci = c % nx, cj = (c / nx) | 0;
      cells.push(c);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = ci + di, jj = cj + dj, k = jj * nx + ii;
        if (ii >= 0 && jj >= 0 && ii < nx && jj < ny && !seen.has(k) && H(ii, jj) >= top - 0.4) { seen.add(k); stack.push(k); }
      }
    }
    for (const c of cells) taken[c] = 1;
    if (cells.length > 200) continue;
    const is = cells.map((c) => c % nx), js = cells.map((c) => (c / nx) | 0);
    const i0 = Math.min(...is), i1 = Math.max(...is), j0 = Math.min(...js), j1 = Math.max(...js);
    const w = (i1 - i0 + 1) * g, d = (j1 - j0 + 1) * g;
    if (Math.max(w, d) > 2.6 || Math.max(w, d) < 0.3) continue;
    // just outside it, roof (on part of the ring at least) and well lower
    const r0 = Math.round(0.3 / g), r1 = Math.round(0.7 / g);
    let ringN = 0, roofN = 0, nearMax = -Infinity;
    for (let jj = j0 - r1; jj <= j1 + r1; jj++) for (let ii = i0 - r1; ii <= i1 + r1; ii++) {
      const dx = ii < i0 ? i0 - ii : ii > i1 ? ii - i1 : 0, dy = jj < j0 ? j0 - jj : jj > j1 ? jj - j1 : 0;
      const dd = Math.max(dx, dy);
      if (dd < r0 || dd > r1) continue;
      ringN++;
      const v = H(ii, jj);
      if (!Number.isNaN(v) && v - hm.ground > ROOF) { roofN++; if (v > nearMax) nearMax = v; }
    }
    if (roofN < 0.3 * ringN || top - nearMax < 0.35) continue;
    if (img) {
      let r = 0, gg = 0, b = 0, n = 0;
      for (const c of cells) { const px = rgbAt(img, ((c % nx) + 0.5) * g, (((c / nx) | 0) + 0.5) * g); if (px) { r += px[0]; gg += px[1]; b += px[2]; n++; } }
      if (n && gg / n > r / n + 8 && gg / n > b / n + 3) continue; // a tree's crown, not a chimney
    }
    out.push({ x0: i0 * g, y0: j0 * g, x1: (i1 + 1) * g, y1: (j1 + 1) * g });
  }
  return out;
}

/** Lines drawn round a chimney (both ends within half a metre of its box) taken out: a chimney is not a roof face. */
export function dropChimneyLines(st: EditState, chimneys: Chimney[], padM = 0.5): { st: EditState; dropped: number } {
  if (!chimneys.length) return { st, dropped: 0 };
  const inBox = (p: EditPoint) => chimneys.some((c) => p.x >= c.x0 - padM && p.x <= c.x1 + padM && p.y >= c.y0 - padM && p.y <= c.y1 + padM);
  const lines = st.lines.filter((l) => !(inBox(st.pts[l.a]) && inBox(st.pts[l.b])));
  const dropped = st.lines.length - lines.length;
  return { st: dropped ? compact({ pts: st.pts, lines }) : st, dropped };
}

// ── C. Dark, low areas inside the drawing ───────────────────────────────────────────────────────────────────────────

/**
 * Areas inside the drawing (what its lines enclose) that are both dark in the photo — well darker than the roof — and
 * low in the heights (under 1.8 m: the ground, a step, a patio), 1 m² or more: an entry, a courtyard, the shade beside
 * a wall — not roof. Nothing when the drawing does not close (its inside cannot be told).
 */
export function findRecesses(st: EditState, gray: GrayImage, hm: HeightMap, widthM: number, heightM: number): Recess[] {
  const g = 0.2, nx = Math.ceil(widthM / g), ny = Math.ceil(heightM / g);
  const { blocked, outside } = enclosed(st, widthM, heightM, g);
  const inside = (k: number) => !outside[k] && !blocked[k];
  const roofTones: number[] = [];
  let roofCells = 0, insideRoof = 0;
  for (let k = 0; k < nx * ny; k++) {
    const x = ((k % nx) + 0.5) * g, y = (((k / nx) | 0) + 0.5) * g;
    if (!roofAt(hm, x, y)) continue;
    roofCells++;
    if (!inside(k)) continue;
    insideRoof++;
    const t = grayAt(gray, x, y);
    if (!Number.isNaN(t)) roofTones.push(t);
  }
  if (!roofCells || insideRoof < 0.2 * roofCells || roofTones.length < 50) return [];
  const dark = 0.55 * quantile(roofTones, 0.5);
  const hit = new Uint8Array(nx * ny);
  for (let k = 0; k < nx * ny; k++) {
    if (!inside(k)) continue;
    const x = ((k % nx) + 0.5) * g, y = (((k / nx) | 0) + 0.5) * g;
    const t = grayAt(gray, x, y), h = hm.at(x, y);
    if (!Number.isNaN(t) && t < dark && (h == null || h - hm.ground < 1.8)) hit[k] = 1;
  }
  const out: Recess[] = [], seen = new Uint8Array(nx * ny);
  for (let s = 0; s < nx * ny; s++) {
    if (!hit[s] || seen[s]) continue;
    const comp = [s], cells: number[] = [];
    seen[s] = 1;
    while (comp.length) {
      const c = comp.pop()!, ci = c % nx, cj = (c / nx) | 0;
      cells.push(c);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = ci + di, jj = cj + dj, k = jj * nx + ii;
        if (ii >= 0 && jj >= 0 && ii < nx && jj < ny && hit[k] && !seen[k]) { seen[k] = 1; comp.push(k); }
      }
    }
    const area = cells.length * g * g;
    if (area < 1) continue;
    const is = cells.map((c) => c % nx), js = cells.map((c) => (c / nx) | 0);
    out.push({ x0: Math.min(...is) * g, y0: Math.min(...js) * g, x1: (Math.max(...is) + 1) * g, y1: (Math.max(...js) + 1) * g, areaM2: Math.round(area * 10) / 10 });
  }
  return out.sort((p, q) => q.areaM2 - p.areaM2);
}

/** The drawing's lines on a grid of `g` metres, and the cells reached from the window's border without crossing one. */
function enclosed(st: EditState, widthM: number, heightM: number, g: number): { blocked: Uint8Array; outside: Uint8Array } {
  const nx = Math.ceil(widthM / g), ny = Math.ceil(heightM / g);
  const blocked = new Uint8Array(nx * ny);
  for (const l of st.lines) {
    const a = st.pts[l.a], b = st.pts[l.b], L = len(a, b), steps = Math.max(1, Math.ceil(L / (g / 2)));
    for (let k = 0; k <= steps; k++) {
      const x = a.x + ((b.x - a.x) * k) / steps, y = a.y + ((b.y - a.y) * k) / steps;
      const i = Math.floor(x / g), j = Math.floor(y / g);
      if (i >= 0 && j >= 0 && i < nx && j < ny) blocked[j * nx + i] = 1;
    }
  }
  const outside = new Uint8Array(nx * ny), stack: number[] = [];
  for (let i = 0; i < nx; i++) for (const j of [0, ny - 1]) { const k = j * nx + i; if (!blocked[k] && !outside[k]) { outside[k] = 1; stack.push(k); } }
  for (let j = 0; j < ny; j++) for (const i of [0, nx - 1]) { const k = j * nx + i; if (!blocked[k] && !outside[k]) { outside[k] = 1; stack.push(k); } }
  while (stack.length) {
    const c = stack.pop()!, ci = c % nx, cj = (c / nx) | 0;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ii = ci + di, jj = cj + dj, k = jj * nx + ii;
      if (ii >= 0 && jj >= 0 && ii < nx && jj < ny && !blocked[k] && !outside[k]) { outside[k] = 1; stack.push(k); }
    }
  }
  return { blocked, outside };
}

/** The chimneys on the roof as drawn: inside what its lines enclose (a bush in the yard can stand up like one). */
export function chimneysOnRoof(st: EditState, chimneys: Chimney[], widthM: number, heightM: number): Chimney[] {
  if (!chimneys.length || !st.lines.length) return [];
  const g = 0.2, nx = Math.ceil(widthM / g);
  const { outside } = enclosed(st, widthM, heightM, g);
  const ny = Math.ceil(heightM / g);
  const inDrawing = (x: number, y: number) => { const i = Math.floor(x / g), j = Math.floor(y / g); return i >= 0 && j >= 0 && i < nx && j < ny && !outside[j * nx + i]; };
  // its middle or a corner within the drawing (one up an outside wall straddles the eave)
  return chimneys.filter((c) => [[(c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2], [c.x0, c.y0], [c.x1, c.y0], [c.x0, c.y1], [c.x1, c.y1]].some(([x, y]) => inDrawing(x, y)));
}

/** The convex hull of points (counter-clockwise in x right, y down terms: monotone chain). */
function convexHull(points: EditPoint[]): EditPoint[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: EditPoint, a: EditPoint, b: EditPoint) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: EditPoint[] = [], upper: EditPoint[] = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** How far a point lies outside a convex hull (0 inside), metres. */
function hullDistance(hull: EditPoint[], q: EditPoint): number {
  let inside = true, best = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    if ((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x) < 0) inside = false;
    const L2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1;
    const t = Math.max(0, Math.min(1, ((q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y)) / L2));
    best = Math.min(best, Math.hypot(q.x - (a.x + t * (b.x - a.x)), q.y - (a.y + t * (b.y - a.y))));
  }
  return inside ? 0 : best;
}

// ── F. A stepped eave: a hip and a valley side by side (owner, 2026-11-17: "there is like missing some valleys") ────
//
// Where an eave steps out, a hip runs up from the outer corner of the step and a valley from its inside corner, in the
// same direction, a narrow roof face between them (on the photo an even band). Google's height map blurs that narrow
// face into what looks like a step up, so the engine drew one line, as flashing.

/** How clearly the photo shows a crease or an edge across direction u at p (grey levels): a change from one side to
 * the other, or a line darker or lighter than both. */
function creaseAt(gray: GrayImage, p: EditPoint, u: EditPoint): number {
  const n = { x: -u.y, y: u.x }, s = Math.max(gray.mPerPx * 2, 0.1);
  const c = grayAt(gray, p.x, p.y), l = grayAt(gray, p.x + n.x * s, p.y + n.y * s), r = grayAt(gray, p.x - n.x * s, p.y - n.y * s);
  if ([c, l, r].some(Number.isNaN)) return 0;
  return Math.max(Math.abs(l - r), Math.abs(c - (l + r) / 2));
}

export interface SteppedEave {
  /** the corner, and which way the missing line runs into the roof */
  at: EditPoint;
  dir: EditPoint;
  kind: "HIP" | "VALLEY";
}

/**
 * Every step in the drawing's eaves (a short jog, 0.3–2.5 m, between two eaves running the same way): at its outer
 * corner a hip, at its inside corner a valley, each along the corner's bisector into the roof. A line already there
 * that runs that way (within 15°) is made that kind (flashing, a ridge, the other one of the two); a missing one is
 * followed along the crease the photo shows — steered onto it step by step, ended where either side of it changes —
 * and joined to what it reaches. A corner whose line the photo does not show is returned (`missing`) for the AI and
 * the report.
 */
export function steppedEaves(input: EditState, hm: HeightMap, gray: GrayImage): { st: EditState; retyped: number; added: number; missing: SteppedEave[] } {
  let st = input;
  let retyped = 0, added = 0;
  const missing: SteppedEave[] = [];
  // each corner by its point and the far ends of its two edges (points are only added, so these stay right)
  const corners: Array<{ k: number; far: [number, number] }> = [];
  // the steps: a short line between two parallel eaves, square to them
  st.lines.forEach((J, j) => {
    const LJ = len(st.pts[J.a], st.pts[J.b]);
    if (LJ < 0.3 || LJ > 2.5) return;
    const uJ = unit(st.pts[J.a], st.pts[J.b]);
    const edgeAt = (k: number) => st.lines.findIndex((l, i) => i !== j && (l.a === k || l.b === k) && OUTER.has(l.type) && len(st.pts[l.a], st.pts[l.b]) >= 1 && Math.abs(dot(unit(st.pts[l.a], st.pts[l.b]), uJ)) <= Math.cos((60 * Math.PI) / 180));
    const iA = edgeAt(J.a), iB = edgeAt(J.b);
    if (iA < 0 || iB < 0 || st.lines[iA].type !== "EAVE" || st.lines[iB].type !== "EAVE") return;
    if (Math.abs(dot(unit(st.pts[st.lines[iA].a], st.pts[st.lines[iA].b]), unit(st.pts[st.lines[iB].a], st.pts[st.lines[iB].b]))) < Math.cos((10 * Math.PI) / 180)) return;
    const farOf = (i: number, k: number) => (st.lines[i].a === k ? st.lines[i].b : st.lines[i].a);
    corners.push({ k: J.a, far: [farOf(iA, J.a), J.b] }, { k: J.b, far: [J.a, farOf(iB, J.b)] });
  });
  for (const { k, far } of corners) {
    const c = st.pts[k];
    const isEdge = (l: EditState["lines"][number]) => (l.a === k && far.includes(l.b)) || (l.b === k && far.includes(l.a));
    const d1 = unit(c, st.pts[far[0]]), d2 = unit(c, st.pts[far[1]]);
    const bl = Math.hypot(d1.x + d2.x, d1.y + d2.y);
    if (bl < 0.2) continue;
    const b = { x: (d1.x + d2.x) / bl, y: (d1.y + d2.y) / bl };
    // outer corner: the roof lies between its two edges (a hip goes in there); inside corner: round the other way
    const probe = hm.at(c.x + b.x * 0.7, c.y + b.y * 0.7), probe2 = hm.at(c.x - b.x * 0.7, c.y - b.y * 0.7);
    if (probe == null || probe2 == null) continue;
    const outer = probe - hm.ground > ROOF && !(probe2 - hm.ground > ROOF);
    const inner = probe2 - hm.ground > ROOF && !(probe - hm.ground > ROOF);
    if (!outer && !inner) continue;
    const kind: "HIP" | "VALLEY" = outer ? "HIP" : "VALLEY";
    const dir = outer ? { x: b.x, y: b.y } : { x: -b.x, y: -b.y };
    // a line already there, running that way
    const there = st.lines.findIndex((l) => !isEdge(l) && (l.a === k || l.b === k) && dot(unit(c, st.pts[l.a === k ? l.b : l.a]), dir) >= Math.cos((15 * Math.PI) / 180));
    if (there >= 0) {
      const l = st.lines[there];
      if (l.type !== kind && l.type !== "EAVE" && l.type !== "RAKE") {
        const lines = [...st.lines];
        lines[there] = { a: l.a, b: l.b, type: kind };
        st = { pts: st.pts, lines };
        retyped++;
      }
      continue;
    }
    // follow the photo's crease from the corner, while it lasts
    // real corners are seldom quite square: the way the photo's crease runs, within 10° of the bisector, over its
    // first 3 m (measured from half a metre in: at the corner the gutter outshines any crease)
    const along = (d: EditPoint) => { let sum = 0, n = 0; for (let t = 0.5; t <= 3; t += 0.2) { sum += creaseAt(gray, { x: c.x + d.x * t, y: c.y + d.y * t }, d); n++; } return sum / n; };
    const ang0 = Math.atan2(dir.y, dir.x);
    let bestDir = dir, bestScore = along(dir);
    for (let dd = -10; dd <= 10; dd += 1) {
      if (!dd) continue;
      const a = ang0 + (dd * Math.PI) / 180, d = { x: Math.cos(a), y: Math.sin(a) }, sc = along(d);
      if (sc > bestScore * 1.08) { bestScore = sc; bestDir = d; }
    }
    dir.x = bestDir.x; dir.y = bestDir.y;
    // follow it: each step looks up to 25 cm to either side, moves onto the crease and aims again from the corner, so a
    // line a degree or two off does not wander off a narrow crease; it ends where the crease does
    const step = 0.2, maxLen = 15, t0 = 0.5;
    const base = median(Array.from({ length: 6 }, (_, i) => creaseAt(gray, { x: c.x + dir.x * (t0 + i * step), y: c.y + dir.y * (t0 + i * step) }, dir)));
    if (!(base >= 8)) { missing.push({ at: c, dir, kind }); continue; }
    // the crease's two sides as it starts (the narrow face's tone on one, the next face's on the other): where either
    // side turns into something else — past the point where two such lines meet — the crease has ended
    const sides = (at: EditPoint, d: EditPoint) => { const nn = { x: -d.y, y: d.x }, o = 0.18; return [grayAt(gray, at.x + nn.x * o, at.y + nn.y * o), grayAt(gray, at.x - nn.x * o, at.y - nn.y * o)]; };
    const start = Array.from({ length: 6 }, (_, i) => sides({ x: c.x + dir.x * (t0 + i * step), y: c.y + dir.y * (t0 + i * step) }, dir));
    const side0 = [median(start.map((x) => x[0])), median(start.map((x) => x[1]))];
    let p = { x: c.x + dir.x * t0, y: c.y + dir.y * t0 }, lastP = p, weak = 0;
    for (let walked = t0; walked < maxLen; walked += step) {
      const nn = { x: -dir.y, y: dir.x }, q = { x: p.x + dir.x * step, y: p.y + dir.y * step };
      let bestO = 0, bestS = -1;
      for (let o = -0.25; o <= 0.2501; o += 0.05) { const sc = creaseAt(gray, { x: q.x + nn.x * o, y: q.y + nn.y * o }, dir); if (sc > bestS) { bestS = sc; bestO = o; } }
      const sd = sides({ x: q.x + nn.x * bestO, y: q.y + nn.y * bestO }, dir);
      // a side counts as the same while it stays within half the crease's own contrast (12 grey levels at least)
      const tol = Math.max(12, 0.5 * Math.abs(side0[0] - side0[1]));
      const same = Math.abs(sd[0] - side0[0]) < tol && Math.abs(sd[1] - side0[1]) < tol;
      if (bestS >= Math.max(6, 0.4 * base) && same) {
        p = { x: q.x + nn.x * bestO * 0.5, y: q.y + nn.y * bestO * 0.5 };
        lastP = p;
        weak = 0;
        const dl = len(c, p);
        if (dl > 1) { dir.x = (p.x - c.x) / dl; dir.y = (p.y - c.y) / dl; }
      } else {
        p = q;
        if (++weak >= 3) break;
      }
    }
    const L = len(c, lastP);
    const end = { x: c.x + dir.x * L, y: c.y + dir.y * L };
    // where it ends: on the first line it crosses (up to 0.6 m past the crease's end), else on a point within half a
    // metre that keeps its direction (5°), else loose — the AI is told of it
    let target = -1;
    let cross: { i: number; t: number; at: EditPoint } | null = null;
    st.lines.forEach((l, i) => {
      if (l.a === k || l.b === k) return;
      const a = st.pts[l.a], q = st.pts[l.b], e = { x: q.x - a.x, y: q.y - a.y };
      const det = dir.x * e.y - dir.y * e.x;
      if (Math.abs(det) < 1e-6) return;
      const t = ((a.x - c.x) * e.y - (a.y - c.y) * e.x) / det, w = ((a.x - c.x) * dir.y - (a.y - c.y) * dir.x) / det;
      if (t < 1 || t > L + 0.6 || w < -0.02 || w > 1.02) return;
      if (!cross || t < cross.t) cross = { i, t, at: { x: c.x + dir.x * t, y: c.y + dir.y * t } };
    });
    const hit = cross as { i: number; t: number; at: EditPoint } | null;
    if (hit) {
      const l = st.lines[hit.i], a = st.pts[l.a], q = st.pts[l.b];
      if (len(hit.at, a) < 0.1) target = l.a;
      else if (len(hit.at, q) < 0.1) target = l.b;
      else {
        const pts = [...st.pts, hit.at], nk = pts.length - 1;
        const lines = [...st.lines];
        lines.splice(hit.i, 1, { ...l, b: nk }, { ...l, a: nk });
        st = { pts, lines };
        target = nk;
      }
    } else {
      let bd = 0.5;
      st.pts.forEach((p, i) => {
        if (i === k || !st.lines.some((l) => l.a === i || l.b === i)) return;
        const d = len(p, end);
        if (d < bd && dot(unit(c, p), dir) >= Math.cos((5 * Math.PI) / 180)) { bd = d; target = i; }
      });
      // nothing there: the line ends loose where the crease does (the AI sees the drawing; tidy joins a near end)
      if (target < 0) {
        st = { pts: [...st.pts, end], lines: st.lines };
        target = st.pts.length - 1;
      }
    }
    st = connect(st, k, target, kind);
    added++;
  }
  return { st: added || retyped ? compact(st) : st, retyped, added, missing };
}

// ── G. A dark, low gap at the drawing's edge is cut out ─────────────────────────────────────────────────────────────

/**
 * An outer edge (an eave or rake on the drawing's border, running the house's way) with a strip along its inside that is dark in the photo and
 * low in the heights — the gap between two wings the edge was drawn straight across (owner, 2026-11-17) — is moved in
 * to the strip's far side for that stretch (1 m or longer, 0.4–3.5 m deep): the edge steps in and out round it. Lines
 * wholly inside the strip go; a line ending in it now ends on the new edge.
 */
export function cutEdgeGaps(input: EditState, gray: GrayImage, hm: HeightMap, widthM: number, heightM: number, axis: number | null = null): { st: EditState; cut: number } {
  let st = input, cut = 0;
  for (let pass = 0; pass < 6; pass++) {
    const g = 0.2, nx = Math.ceil(widthM / g), ny = Math.ceil(heightM / g);
    const { blocked, outside } = enclosed(st, widthM, heightM, g);
    const cell = (x: number, y: number) => { const i = Math.floor(x / g), j = Math.floor(y / g); return i >= 0 && j >= 0 && i < nx && j < ny ? j * nx + i : -1; };
    // the roof's usual tone, inside the drawing where the heights say roof
    const tones: number[] = [];
    for (let k = 0; k < nx * ny; k += 3) {
      if (outside[k] || blocked[k]) continue;
      const x = ((k % nx) + 0.5) * g, y = (((k / nx) | 0) + 0.5) * g;
      if (roofAt(hm, x, y)) { const t = grayAt(gray, x, y); if (!Number.isNaN(t)) tones.push(t); }
    }
    if (tones.length < 50) break;
    const dark = 0.55 * quantile(tones, 0.5);
    const gapAt = (p: EditPoint) => { const k = cell(p.x, p.y); if (k < 0 || outside[k]) return false; const t = grayAt(gray, p.x, p.y), h = hm.at(p.x, p.y); return !Number.isNaN(t) && t < dark && (h == null || h - hm.ground < 1.8); };
    let changed = false;
    for (let li = 0; li < st.lines.length && !changed; li++) {
      const l = st.lines[li];
      if (!OUTER.has(l.type)) continue;
      const A = st.pts[l.a], B = st.pts[l.b], L = len(A, B);
      if (L < 1.5) continue;
      const u = unit(A, B), n0 = { x: -u.y, y: u.x };
      // only an edge running the house's way (a slanted one over a recess is squareCorners' to fix)
      if (axis != null) {
        const off = ((((Math.atan2(u.y, u.x) - axis) * 180) / Math.PI) % 90 + 90) % 90;
        if (Math.min(off, 90 - off) > 10) continue;
      }
      const mid = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
      const kin = cell(mid.x + n0.x * 0.4, mid.y + n0.y * 0.4), kout = cell(mid.x - n0.x * 0.4, mid.y - n0.y * 0.4);
      const inSide = kin >= 0 && !outside[kin] ? 1 : kout >= 0 && !outside[kout] ? -1 : 0;
      if (!inSide) continue;
      const nIn = { x: n0.x * inSide, y: n0.y * inSide };
      // how deep the gap reaches in, every 20 cm along the edge
      const depth: number[] = [];
      for (let s = 0; s <= L; s += 0.2) {
        const p = { x: A.x + u.x * s, y: A.y + u.y * s };
        let d = 0;
        if (gapAt({ x: p.x + nIn.x * 0.25, y: p.y + nIn.y * 0.25 })) { d = 0.25; while (d < 4 && gapAt({ x: p.x + nIn.x * (d + 0.1), y: p.y + nIn.y * (d + 0.1) })) d += 0.1; }
        depth.push(d);
      }
      let best: [number, number] | null = null;
      for (let i = 0; i < depth.length; i++) {
        if (depth[i] < 0.4) continue;
        let j = i;
        while (j + 1 < depth.length && depth[j + 1] >= 0.4) j++;
        if (!best || j - i > best[1] - best[0]) best = [i, j];
        i = j;
      }
      if (!best || (best[1] - best[0]) * 0.2 < 1) continue;
      const D = quantile(depth.slice(best[0], best[1] + 1), 0.5);
      if (D < 0.4 || D > 3.5) continue;
      const s0 = best[0] * 0.2 < 0.3 ? 0 : best[0] * 0.2, s1 = best[1] * 0.2 > L - 0.3 ? L : best[1] * 0.2;
      const P0 = { x: A.x + u.x * s0, y: A.y + u.y * s0 }, P3 = { x: A.x + u.x * s1, y: A.y + u.y * s1 };
      const P1 = { x: P0.x + nIn.x * D, y: P0.y + nIn.y * D }, P2 = { x: P3.x + nIn.x * D, y: P3.y + nIn.y * D };
      // the strip cut out: lines wholly in it go; an end in it moves onto the new edge
      const inStrip = (p: EditPoint) => { const v = { x: p.x - A.x, y: p.y - A.y }, s = dot(v, u), d = dot(v, nIn); return s > s0 - 0.05 && s < s1 + 0.05 && d > 0.05 && d < D - 0.05; };
      const onEdge = (p: EditPoint) => { const s = Math.max(s0, Math.min(s1, dot({ x: p.x - A.x, y: p.y - A.y }, u))); return { x: A.x + u.x * s + nIn.x * D, y: A.y + u.y * s + nIn.y * D }; };
      let pts = [...st.pts];
      let lines = st.lines.filter((m, i) => i !== li && !(inStrip(pts[m.a]) && inStrip(pts[m.b])));
      pts = pts.map((p, i) => (i !== l.a && i !== l.b && inStrip(p) ? onEdge(p) : p));
      const add = (p: EditPoint) => { pts.push(p); return pts.length - 1; };
      const k0 = s0 === 0 ? l.a : add(P0), k3 = s1 === L ? l.b : add(P3), k1 = add(P1), k2 = add(P2);
      if (k0 !== l.a) lines.push({ a: l.a, b: k0, type: l.type });
      lines.push({ a: k0, b: k1, type: l.type }, { a: k1, b: k2, type: l.type }, { a: k2, b: k3, type: l.type });
      if (k3 !== l.b) lines.push({ a: k3, b: l.b, type: l.type });
      lines = lines.filter((m) => len(pts[m.a], pts[m.b]) > 0.05);
      st = compact({ pts, lines });
      cut++;
      changed = true;
    }
    if (!changed) break;
  }
  return { st, cut };
}

// ── H. A gutter between two levels: the higher roof's eave over the lower roof's flashing ─────────────────────────

/**
 * Flashing lines (step or wall) with an inside gutter along them — roof on both sides, one higher: the higher roof's
 * eave runs there over the wall the lower roof meets — marked `eave`, so the eave (drip edge, gutter) is counted with
 * the flashing (owner, 2026-11-17). A mark no gutter supports any more goes.
 */
export function eavesOverFlashing(st: EditState, gutters: Gutter[]): { st: EditState; marked: number } {
  const inside = gutters.filter((g) => g.inside);
  let marked = 0;
  const lines = st.lines.map((l) => {
    if (l.type !== "STEP" && l.type !== "WALL") return l.eave ? { a: l.a, b: l.b, type: l.type } : l;
    const on = gutterCover(st.pts[l.a], st.pts[l.b], inside, 0.45, 8) >= 0.5;
    if (on) marked++;
    if (on && !l.eave) return { ...l, eave: true as const };
    if (!on && l.eave) return { a: l.a, b: l.b, type: l.type };
    return l;
  });
  return { st: { pts: st.pts, lines }, marked };
}

// ── I. Solar panels (owner, 2026-11-17: "all" — things on the roof) ────────────────────────────────────────────────

/** A spread of solar panels on the roof, window metres: the roof goes on under it. */
export interface PanelArray {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  areaM2: number;
}

/**
 * Solar panels: on the roof (high in the heights, inside the drawing), much darker than the roof, blue-black rather
 * than the shingles' own colour, in a block (2 m² or more, filling most of its box) crossed by the light seams between
 * panels at a panel's spacing (0.9–2 m) along one of the house's directions. A shadow on the roof is dark too, but
 * keeps the shingles' colour and has no seams.
 */
export function findPanels(st: EditState, img: ColorImage, gray: GrayImage, hm: HeightMap, widthM: number, heightM: number, axis: number): PanelArray[] {
  const g = 0.2, nx = Math.ceil(widthM / g), ny = Math.ceil(heightM / g);
  const { blocked, outside } = enclosed(st, widthM, heightM, g);
  const tones: number[] = [];
  for (let k = 0; k < nx * ny; k += 2) {
    if (outside[k] || blocked[k]) continue;
    const x = ((k % nx) + 0.5) * g, y = (((k / nx) | 0) + 0.5) * g;
    if (roofAt(hm, x, y)) { const t = grayAt(gray, x, y); if (!Number.isNaN(t)) tones.push(t); }
  }
  if (tones.length < 50) return [];
  const roofTone = quantile(tones, 0.5);
  const hit = new Uint8Array(nx * ny);
  for (let k = 0; k < nx * ny; k++) {
    if (outside[k]) continue;
    const x = ((k % nx) + 0.5) * g, y = (((k / nx) | 0) + 0.5) * g;
    if (!roofAt(hm, x, y)) continue;
    const c = rgbAt(img, x, y), t = grayAt(gray, x, y);
    if (!c || Number.isNaN(t)) continue;
    if (t < 0.6 * roofTone && c[2] >= c[0] + 4) hit[k] = 1;
  }
  const out: PanelArray[] = [], seen = new Uint8Array(nx * ny);
  const e1 = { x: Math.cos(axis), y: Math.sin(axis) }, e2 = { x: -e1.y, y: e1.x };
  for (let s = 0; s < nx * ny; s++) {
    if (!hit[s] || seen[s]) continue;
    const stack = [s], cells: number[] = [];
    seen[s] = 1;
    while (stack.length) {
      const c = stack.pop()!, ci = c % nx, cj = (c / nx) | 0;
      cells.push(c);
      // seams between panels are lighter: let the block reach over a cell or two of them
      for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
        const ii = ci + di, jj = cj + dj, k = jj * nx + ii;
        if (ii >= 0 && jj >= 0 && ii < nx && jj < ny && hit[k] && !seen[k]) { seen[k] = 1; stack.push(k); }
      }
    }
    const area = cells.length * g * g;
    if (area < 2) continue;
    // its extent along the house's directions, and how much of that box it fills
    const us = cells.map((c) => dot({ x: ((c % nx) + 0.5) * g, y: (((c / nx) | 0) + 0.5) * g }, e1)), vs = cells.map((c) => dot({ x: ((c % nx) + 0.5) * g, y: (((c / nx) | 0) + 0.5) * g }, e2));
    const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs);
    if (area < 0.45 * (u1 - u0 + g) * (v1 - v0 + g)) continue;
    // the seams: brightness across the block, along each direction, repeating at a panel's spacing
    const seams = (along: EditPoint, across: EditPoint, a0: number, a1: number, b0: number, b1: number) => {
      const prof: number[] = [];
      for (let a = a0; a <= a1; a += 0.1) {
        let sum = 0, k = 0;
        for (let b = b0 + 0.2; b <= b1 - 0.2; b += 0.2) { const p = { x: along.x * a + across.x * b, y: along.y * a + across.y * b }; const t = grayAt(gray, p.x, p.y); if (!Number.isNaN(t)) { sum += t; k++; } }
        prof.push(k ? sum / k : NaN);
      }
      const v = prof.filter((x) => !Number.isNaN(x));
      if (v.length < 20) return 0;
      const m = v.reduce((p, q) => p + q, 0) / v.length;
      const d = v.map((x) => x - m), d0 = d.reduce((p, q) => p + q * q, 0);
      if (d0 < 1e-6) return 0;
      let best = 0;
      for (let lag = 9; lag <= 20 && lag < d.length - 5; lag++) { let s2 = 0; for (let i = 0; i + lag < d.length; i++) s2 += d[i] * d[i + lag]; best = Math.max(best, s2 / d0); }
      return best;
    };
    if (Math.max(seams(e1, e2, u0, u1, v0, v1), seams(e2, e1, v0, v1, u0, u1)) < 0.25) continue;
    const corners = [[u0, v0], [u1, v0], [u0, v1], [u1, v1]].map(([a, b]) => ({ x: e1.x * a + e2.x * b, y: e1.y * a + e2.y * b }));
    out.push({ x0: Math.min(...corners.map((p) => p.x)), y0: Math.min(...corners.map((p) => p.y)), x1: Math.max(...corners.map((p) => p.x)), y1: Math.max(...corners.map((p) => p.y)), areaM2: Math.round(area * 10) / 10 });
  }
  return out;
}

/** Lines drawn round solar panels (both ends within 0.3 m of the panels' box) taken out: the roof goes on under them. */
export function dropPanelLines(st: EditState, panels: PanelArray[]): { st: EditState; dropped: number } {
  return dropChimneyLines(st, panels, 0.3);
}

// ── J. Low-slope (flat) roofs ───────────────────────────────────────────────────────────────────────────────────────

/** A low-slope area of the roof (under 2/12), window metres. */
export interface FlatArea {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  areaM2: number;
}

/** Where the roof, inside the drawing, is under 2/12 for 6 m² or more: another material (membrane, roll roofing). */
export function findFlatAreas(st: EditState, hm: HeightMap, widthM: number, heightM: number): FlatArea[] {
  const g = 0.25, nx = Math.ceil(widthM / g), ny = Math.ceil(heightM / g);
  const { blocked, outside } = enclosed(st, widthM, heightM, g);
  const flat = new Uint8Array(nx * ny);
  for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const k = j * nx + i;
    if (outside[k]) continue;
    const x = (i + 0.5) * g, y = (j + 0.5) * g;
    const h = hm.at(x, y), hx1 = hm.at(x + 0.5, y), hx0 = hm.at(x - 0.5, y), hy1 = hm.at(x, y + 0.5), hy0 = hm.at(x, y - 0.5);
    if (h == null || hx1 == null || hx0 == null || hy1 == null || hy0 == null || h - hm.ground <= ROOF) continue;
    // only where all four neighbours are roof too (an eave's drop is no slope)
    if ([hx1, hx0, hy1, hy0].some((v) => v - hm.ground <= ROOF)) continue;
    if (Math.hypot((hx1 - hx0) / 1, (hy1 - hy0) / 1) < 2 / 12) flat[k] = 1;
  }
  void blocked;
  const out: FlatArea[] = [], seen = new Uint8Array(nx * ny);
  for (let s = 0; s < nx * ny; s++) {
    if (!flat[s] || seen[s]) continue;
    const stack = [s], cells: number[] = [];
    seen[s] = 1;
    while (stack.length) {
      const c = stack.pop()!, ci = c % nx, cj = (c / nx) | 0;
      cells.push(c);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ii = ci + di, jj = cj + dj, k = jj * nx + ii;
        if (ii >= 0 && jj >= 0 && ii < nx && jj < ny && flat[k] && !seen[k]) { seen[k] = 1; stack.push(k); }
      }
    }
    const area = cells.length * g * g;
    if (area < 6) continue;
    const is = cells.map((c) => c % nx), js = cells.map((c) => (c / nx) | 0);
    out.push({ x0: Math.min(...is) * g, y0: Math.min(...js) * g, x1: (Math.max(...is) + 1) * g, y1: (Math.max(...js) + 1) * g, areaM2: Math.round(area * 10) / 10 });
  }
  return out;
}

/**
 * Hips, valleys and ridges drawn across a low-slope area (80% of the line in it) that the photo does not show (no
 * crease along them): taken out — a flat roof has none of them.
 */
export function dropFlatCreases(st: EditState, flats: FlatArea[], hm: HeightMap, gray: GrayImage): { st: EditState; dropped: number } {
  if (!flats.length) return { st, dropped: 0 };
  const inFlat = (p: EditPoint) => flats.some((f) => p.x >= f.x0 && p.x <= f.x1 && p.y >= f.y0 && p.y <= f.y1) && (() => {
    const h = hm.at(p.x, p.y), a = hm.at(p.x + 0.5, p.y), b = hm.at(p.x - 0.5, p.y), c = hm.at(p.x, p.y + 0.5), d = hm.at(p.x, p.y - 0.5);
    return h != null && a != null && b != null && c != null && d != null && Math.hypot(a - b, c - d) < 2 / 12;
  })();
  const lines = st.lines.filter((l) => {
    if (l.type !== "HIP" && l.type !== "VALLEY" && l.type !== "RIDGE") return true;
    const a = st.pts[l.a], b = st.pts[l.b], L = len(a, b);
    if (L < 0.5) return true;
    const u = unit(a, b);
    let inside = 0, k = 0, crease = 0;
    for (let t = 0.1; t <= 0.9; t += 0.1) {
      const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      k++;
      if (inFlat(p)) inside++;
      crease += creaseAt(gray, p, u);
    }
    return !(inside >= 0.8 * k && crease / k < 10);
  });
  const dropped = st.lines.length - lines.length;
  return { st: dropped ? compact({ pts: st.pts, lines }) : st, dropped };
}

// ── K. This house only ──────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The house as measured (the engine's outline, from the heights inside EagleView's outline), grown by `padM`: lines
 * the AI draws wholly outside it are another house's (a neighbour, the other half of a duplex) and go.
 */
export function houseArea(engine: EditState, widthM: number, heightM: number, padM = 1): (p: EditPoint) => boolean {
  const g = 0.2, nx = Math.ceil(widthM / g), ny = Math.ceil(heightM / g);
  const { outside } = enclosed(engine, widthM, heightM, g);
  const r = Math.ceil(padM / g), near = new Uint8Array(nx * ny);
  let any = false;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (outside[j * nx + i]) continue;
    any = true;
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { const ii = i + di, jj = j + dj; if (ii >= 0 && jj >= 0 && ii < nx && jj < ny) near[jj * nx + ii] = 1; }
  }
  if (!any) return () => true;
  return (p) => { const i = Math.floor(p.x / g), j = Math.floor(p.y / g); return i >= 0 && j >= 0 && i < nx && j < ny && near[j * nx + i] === 1; };
}

export function keepToHouse(st: EditState, inHouse: (p: EditPoint) => boolean): { st: EditState; dropped: number } {
  const lines = st.lines.filter((l) => { const a = st.pts[l.a], b = st.pts[l.b]; return inHouse(a) || inHouse(b) || inHouse({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }); });
  const dropped = st.lines.length - lines.length;
  return { st: dropped ? compact({ pts: st.pts, lines }) : st, dropped };
}

/**
 * Edges of the drawing shared with the house next door (a townhouse, a duplex): roof on the far side too, at about the
 * same height, going on for metres and looking like roof (a tree's crown beside an eave does neither), along most of
 * the edge — no drip edge or gutter there. Window metres, with their length.
 */
export function sharedEdges(st: EditState, hm: HeightMap, img: ColorImage | null = null): Array<{ a: EditPoint; b: EditPoint; lengthM: number }> {
  const out: Array<{ a: EditPoint; b: EditPoint; lengthM: number }> = [];
  for (const l of st.lines) {
    if (!OUTER.has(l.type)) continue;
    const a = st.pts[l.a], b = st.pts[l.b], L = len(a, b);
    if (L < 2) continue;
    const u = unit(a, b), n = { x: -u.y, y: u.x };
    let k = 0, shared = 0;
    for (let t = 0.15; t <= 0.85; t += 0.1) {
      const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      const hs = [0.6, 1.1, -0.6, -1.1].map((o) => hm.at(p.x + n.x * o, p.y + n.y * o));
      if (hs.some((h) => h == null)) continue;
      k++;
      const [p1, p2, m1, m2] = hs as number[];
      if (!([p1, p2, m1, m2].every((h) => h - hm.ground > ROOF) && Math.abs((p1 + p2) / 2 - (m1 + m2) / 2) < 0.6)) continue;
      // the house next door's roof goes on for metres (a tree's crown beside an eave stands as high, but not far)
      const far = [2, 3].flatMap((o) => [hm.at(p.x + n.x * o, p.y + n.y * o), hm.at(p.x - n.x * o, p.y - n.y * o)]);
      if (far.some((h) => h == null || h - hm.ground <= ROOF)) continue;
      // and looks like roof on both sides, not leaves
      if (img) {
        const leafy = (o: number) => { const c = rgbAt(img, p.x + n.x * o, p.y + n.y * o); return !!c && c[1] > c[0] + 8 && c[1] > c[2] + 3; };
        if ([0.8, 1.5, -0.8, -1.5].some(leafy)) continue;
      }
      shared++;
    }
    if (k >= 4 && shared >= 0.7 * k) out.push({ a, b, lengthM: L });
  }
  return out;
}

// ── L. Old pictures ─────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Where the heights show roof (inside the engine's outline) but the photo shows lawn or leaves (green) for 3 m² or more
 * at a time: the photo and the heights disagree there — a part built or taken down between them, or a tree. Window
 * metres.
 */
export function heightsVsPhoto(engine: EditState, img: ColorImage, hm: HeightMap, widthM: number, heightM: number): Recess[] {
  const g = 0.25, nx = Math.ceil(widthM / g), ny = Math.ceil(heightM / g);
  const { outside } = enclosed(engine, widthM, heightM, g);
  const hit = new Uint8Array(nx * ny);
  for (let k = 0; k < nx * ny; k++) {
    if (outside[k]) continue;
    const x = ((k % nx) + 0.5) * g, y = (((k / nx) | 0) + 0.5) * g;
    if (!roofAt(hm, x, y)) continue;
    const c = rgbAt(img, x, y);
    if (c && c[1] > c[0] + 10 && c[1] > c[2] + 6) hit[k] = 1;
  }
  const out: Recess[] = [], seen = new Uint8Array(nx * ny);
  for (let s = 0; s < nx * ny; s++) {
    if (!hit[s] || seen[s]) continue;
    const stack = [s], cells: number[] = [];
    seen[s] = 1;
    while (stack.length) {
      const c = stack.pop()!, ci = c % nx, cj = (c / nx) | 0;
      cells.push(c);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = ci + di, jj = cj + dj, k = jj * nx + ii; if (ii >= 0 && jj >= 0 && ii < nx && jj < ny && hit[k] && !seen[k]) { seen[k] = 1; stack.push(k); } }
    }
    const area = cells.length * g * g;
    if (area < 3) continue;
    const is = cells.map((c) => c % nx), js = cells.map((c) => (c / nx) | 0);
    out.push({ x0: Math.min(...is) * g, y0: Math.min(...js) * g, x1: (Math.max(...is) + 1) * g, y1: (Math.max(...js) + 1) * g, areaM2: Math.round(area * 10) / 10 });
  }
  return out;
}

/** Years between two dates ("2024-07-07", "2023"), or null when either is unknown. */
export function yearsApart(a: string | null | undefined, b: string | null | undefined): number | null {
  const y = (s: string | null | undefined) => { const m = /^(\d{4})(?:-(\d{2}))?/.exec(s ?? ""); return m ? Number(m[1]) + (m[2] ? (Number(m[2]) - 1) / 12 : 0.5) : null; };
  const ya = y(a), yb = y(b);
  return ya == null || yb == null ? null : Math.abs(ya - yb);
}
