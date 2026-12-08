// ROOF TRACE · EACH EDGE SET ON ITS OWN LINE (2026-11-17). The owner asked that the drawing "carefully zoom in and
// run each line", and that its lines be straight. A corner placed by eye on a blurry aerial photo is right to a foot
// or two — and on the first run of the squared drawing one long eave was placed on the dark band of the house's
// shadow beside the roof instead of on the roof's own edge, 60 cm out. But the edge itself is there to be measured:
// a gutter or fascia shows as a thin pale line, paler than the roof on one side and than the wall, shadow or ground
// on the other. So, for every outer edge line (and every flashing line a higher roof's eave runs along), the photo
// is read ACROSS the line, stretch by stretch along it: where a thin pale line runs within reach, the same distance
// off in most stretches, the line is moved onto it — as a whole, staying straight. Edges with no such line (a dark
// gutter, a roof under trees, a flat roof's pale deck) stay where they were drawn. Pure.
//
// Window metres, x right, y down.

import type { EditState } from "./edit";
import type { EdgePin } from "./squareUp";

export interface SnapOptions {
  /** how far across a line the photo is searched, each way (metres) */
  reachM: number;
  /** a pale line is compared with the photo this far to either side of it (metres) */
  halfWidthM: number;
  /** …and must be this much paler than both (of 255) */
  contrast: number;
  /** a line shorter than this is left alone */
  minLenM: number;
  /** stretches whose pale line is within this of the middle one agree (metres) */
  agreeM: number;
}
export const SNAP_DEFAULTS: SnapOptions = { reachM: 0.85, halfWidthM: 0.32, contrast: 9, minLenM: 1.6, agreeM: 0.14 };

export interface SnapResult {
  st: EditState;
  /** each moved line's two ends held on the line found, for ./squareUp */
  pins: EdgePin[];
  /** lines found on the photo and set there */
  snapped: number;
  /** the furthest a line was moved, metres */
  movedM: number;
}

/** Where a line's own pale edge line runs, metres off the line along its normal — or null when the photo shows none. */
export function paleLineOffset(photo: { width: number; height: number; rgb: Uint8Array; mPerPx: number }, a: { x: number; y: number }, b: { x: number; y: number }, o: SnapOptions = SNAP_DEFAULTS): number | null {
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  if (L < o.minLenM) return null;
  const dx = (b.x - a.x) / L, dy = (b.y - a.y) / L, nx = -dy, ny = dx, k = 1 / photo.mPerPx;
  const lum = (xm: number, ym: number) => {
    const px = xm * k - 0.5, py = ym * k - 0.5;
    if (px < 0 || py < 0 || px > photo.width - 1 || py > photo.height - 1) return null;
    const xi = Math.min(photo.width - 2, Math.floor(px)), yi = Math.min(photo.height - 2, Math.floor(py)), tx = px - xi, ty = py - yi;
    const at = (x: number, y: number) => { const i = (y * photo.width + x) * 3; return 0.299 * photo.rgb[i] + 0.587 * photo.rgb[i + 1] + 0.114 * photo.rgb[i + 2]; };
    return (at(xi, yi) * (1 - tx) + at(xi + 1, yi) * tx) * (1 - ty) + (at(xi, yi + 1) * (1 - tx) + at(xi + 1, yi + 1) * tx) * ty;
  };
  // the line's ends are corners, where other edges' lines come in: leave them out
  const inset = Math.min(0.6, L * 0.15), from = inset, to = L - inset;
  const stretches = Math.max(3, Math.min(10, Math.round((to - from) / 1.4)));
  const dt = Math.max(0.02, photo.mPerPx / 2), ds = Math.max(0.05, photo.mPerPx);
  const n = Math.round(o.reachM / dt), w = Math.max(1, Math.round(o.halfWidthM / dt));
  const found: number[] = [];
  for (let s = 0; s < stretches; s++) {
    const s0 = from + ((to - from) * s) / stretches, s1 = from + ((to - from) * (s + 1)) / stretches;
    // this stretch's brightness across the line, from -reach-halfWidth to +reach+halfWidth
    const prof: number[] = [];
    let whole = true;
    for (let i = -n - w; i <= n + w && whole; i++) {
      let sum = 0, cnt = 0;
      for (let u = s0; u <= s1; u += ds) { const v = lum(a.x + dx * u + nx * i * dt, a.y + dy * u + ny * i * dt); if (v === null) { whole = false; break; } sum += v; cnt++; }
      prof.push(cnt ? sum / cnt : 0);
    }
    if (!whole) continue;
    // the palest thin line: paler than the photo a half-width to either side; a nearer one is preferred a little
    let best = -1, bestScore = 0;
    for (let i = -n; i <= n; i++) {
      const j = i + n + w, here = prof[j], rise = Math.min(here - prof[j - w], here - prof[j + w]);
      if (rise < o.contrast || here < prof[j - 1] || here < prof[j + 1]) continue;
      const score = rise * (1 - 0.35 * (Math.abs(i) / n));
      if (score > bestScore) { bestScore = score; best = i; }
    }
    if (best > -1 || bestScore > 0) {
      // the middle of the pale line's width, not its brightest pixel: where it falls to half its rise, each side
      const j = best + n + w, half = prof[j] - Math.min(prof[j] - prof[j - w], prof[j] - prof[j + w]) / 2;
      let lo = j, hi = j;
      while (lo > 0 && prof[lo - 1] >= half) lo--;
      while (hi < prof.length - 1 && prof[hi + 1] >= half) hi++;
      found.push(((lo + hi) / 2 - n - w) * dt);
    }
  }
  if (found.length < Math.max(2, Math.ceil(stretches * 0.5))) return null;
  const sorted = [...found].sort((p, q) => p - q), mid = sorted[Math.floor(sorted.length / 2)];
  const agree = found.filter((v) => Math.abs(v - mid) <= o.agreeM);
  if (agree.length < Math.max(2, Math.ceil(stretches * 0.5))) return null;
  return agree.reduce((p, q) => p + q, 0) / agree.length;
}

/**
 * Every outer edge line (eave, rake) and every flashing line under a higher roof's eave, set on the thin pale line
 * the photo shows along it: both its ends move the same way, square to the line, so it stays straight and keeps its
 * direction; a corner two such lines share takes both moves. What was found is handed on as pins, so squaring the
 * drawing afterwards (./squareUp) keeps the line there.
 */
export function snapEdges(input: EditState, photo: { width: number; height: number; rgb: Uint8Array; mPerPx: number }, o: SnapOptions = SNAP_DEFAULTS): SnapResult {
  const moves: Array<Array<{ nx: number; ny: number; t: number }>> = input.pts.map(() => []);
  const lines: Array<{ a: number; b: number; nx: number; ny: number; t: number }> = [];
  let movedM = 0;
  for (const l of input.lines) {
    if (!(l.type === "EAVE" || l.type === "RAKE" || l.eave)) continue;
    const a = input.pts[l.a], b = input.pts[l.b], L = Math.hypot(b.x - a.x, b.y - a.y);
    const t = paleLineOffset(photo, a, b, o);
    if (t === null) continue;
    const nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L;
    lines.push({ a: l.a, b: l.b, nx, ny, t });
    moves[l.a].push({ nx, ny, t }); moves[l.b].push({ nx, ny, t });
    movedM = Math.max(movedM, Math.abs(t));
  }
  if (!lines.length) return { st: input, pins: [], snapped: 0, movedM: 0 };
  // a corner's move: each direction once (two pieces of one straight edge agree on the middle of their two)
  const pts = input.pts.map((p, i) => {
    const groups: Array<{ nx: number; ny: number; ts: number[] }> = [];
    for (const m of moves[i]) {
      const g = groups.find((q) => Math.abs(q.nx * m.nx + q.ny * m.ny) > 0.97);
      if (g) g.ts.push(g.nx * m.nx + g.ny * m.ny > 0 ? m.t : -m.t); else groups.push({ nx: m.nx, ny: m.ny, ts: [m.t] });
    }
    let x = p.x, y = p.y;
    for (const g of groups) { const t = g.ts.reduce((u, v) => u + v, 0) / g.ts.length; x += g.nx * t; y += g.ny * t; }
    return { x, y };
  });
  const pins: EdgePin[] = [];
  for (const l of lines) {
    // the line found: through its own middle, moved across
    const a = input.pts[l.a], b = input.pts[l.b], x = (a.x + b.x) / 2 + l.nx * l.t, y = (a.y + b.y) / 2 + l.ny * l.t;
    pins.push({ point: l.a, nx: l.nx, ny: l.ny, x, y }, { point: l.b, nx: l.nx, ny: l.ny, x, y });
  }
  return { st: { pts, lines: input.lines }, pins, snapped: lines.length, movedM };
}
