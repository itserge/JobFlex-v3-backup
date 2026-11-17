// ROOF TRACE · PUTTING THE HEIGHTS ON THE PHOTO (2026-11-17). The owner asked what else spoils the drawing ("all"):
// three of the answers are about the photo and the height map not agreeing, all fixed here before the AI looks, pure:
//
//   1. The two are a little out of line (Google's height map and the photo are made separately): the engine's lines,
//      which come from the heights, sit 1–3 ft off the photo's creases. alignToPhoto finds the one shift of the whole
//      drawing that puts it best on the photo's edges and creases; from then on the heights are read shifted the same
//      way, so the photo, the heights and the drawing share one frame.
//   2. The photo is seldom straight down: higher parts lean away (walls show as bands; a ridge sits off its eaves; a
//      second storey off the first). measureLean finds how far the photo moves a point for each metre it stands
//      higher, from how far each line has to move to sit on its crease; leanDrawing / leanHeights apply it.
//   3. Shadows are long straight dark lines: shadowDirection reads which way they fall from the house's own shadow,
//      so a line running that way is not pulled onto one.
//
// Window metres, x right, y down (lib/roofFacets/server PictureWindow).

import type { EditPoint, EditState } from "./edit";
import type { GrayImage, HeightMap } from "./autoDraw";

const len = (p: EditPoint, q: EditPoint) => Math.hypot(q.x - p.x, q.y - p.y);
const unit = (p: EditPoint, q: EditPoint) => { const l = len(p, q) || 1; return { x: (q.x - p.x) / l, y: (q.y - p.y) / l }; };
const median = (v: number[]) => { if (!v.length) return NaN; const s = [...v].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

function grayAt(img: GrayImage, xm: number, ym: number): number {
  const x = xm / img.mPerPx - 0.5, y = ym / img.mPerPx - 0.5;
  const xi = Math.floor(x), yi = Math.floor(y);
  if (xi < 0 || yi < 0 || xi + 1 >= img.width || yi + 1 >= img.height) return NaN;
  const fx = x - xi, fy = y - yi, w = img.width, d = img.data;
  return (d[yi * w + xi] * (1 - fx) + d[yi * w + xi + 1] * fx) * (1 - fy) + (d[(yi + 1) * w + xi] * (1 - fx) + d[(yi + 1) * w + xi + 1] * fx) * fy;
}

/** How clearly the photo shows a line across direction n at p: a change from side to side, or a line unlike both. */
function lineAt(gray: GrayImage, p: EditPoint, n: EditPoint): number {
  const s = Math.max(gray.mPerPx * 2, 0.1);
  const c = grayAt(gray, p.x, p.y), l = grayAt(gray, p.x + n.x * s, p.y + n.y * s), r = grayAt(gray, p.x - n.x * s, p.y - n.y * s);
  if ([c, l, r].some(Number.isNaN)) return 0;
  return Math.max(Math.abs(l - r), Math.abs(c - (l + r) / 2));
}

/** Points along every line of 1 m or more (each 25 cm, the middle 80%), with the line's normal. */
function samples(st: EditState): Array<{ p: EditPoint; n: EditPoint; line: number }> {
  const out: Array<{ p: EditPoint; n: EditPoint; line: number }> = [];
  st.lines.forEach((l, i) => {
    const a = st.pts[l.a], b = st.pts[l.b], L = len(a, b);
    if (L < 1) return;
    const u = unit(a, b), n = { x: -u.y, y: u.x };
    for (let t = 0.1 * L; t <= 0.9 * L; t += 0.25) out.push({ p: { x: a.x + u.x * t, y: a.y + u.y * t }, n, line: i });
  });
  return out;
}

const shifted = (st: EditState, dx: number, dy: number): EditState => ({ pts: st.pts.map((p) => ({ x: p.x + dx, y: p.y + dy })), lines: st.lines });

// ── 1. One shift for the whole drawing ──────────────────────────────────────────────────────────────────────────────

/**
 * The shift (up to `maxM` each way) that puts the drawing's lines best on the photo's edges and creases: a coarse search
 * every 25 cm, then every 5 cm round the best. Taken only when it shows the lines clearly better (by `minGain`, 12%)
 * and moves them at least 10 cm; else no shift.
 */
export function alignToPhoto(st: EditState, gray: GrayImage, maxM = 1.5, minGain = 0.12): { dx: number; dy: number; gain: number } {
  const S = samples(st);
  if (S.length < 20) return { dx: 0, dy: 0, gain: 0 };
  const score = (dx: number, dy: number) => { let s = 0; for (const q of S) s += lineAt(gray, { x: q.p.x + dx, y: q.p.y + dy }, q.n); return s / S.length; };
  const base = score(0, 0);
  let best = { dx: 0, dy: 0, s: base };
  for (let dx = -maxM; dx <= maxM + 1e-9; dx += 0.25) for (let dy = -maxM; dy <= maxM + 1e-9; dy += 0.25) { const s = score(dx, dy); if (s > best.s) best = { dx, dy, s }; }
  const c = { ...best };
  for (let dx = c.dx - 0.25; dx <= c.dx + 0.25 + 1e-9; dx += 0.05) for (let dy = c.dy - 0.25; dy <= c.dy + 0.25 + 1e-9; dy += 0.05) { const s = score(dx, dy); if (s > best.s) best = { dx, dy, s }; }
  const gain = base > 0 ? best.s / base - 1 : 0;
  if (gain < minGain || Math.hypot(best.dx, best.dy) < 0.1) return { dx: 0, dy: 0, gain };
  return { dx: Math.round(best.dx * 100) / 100, dy: Math.round(best.dy * 100) / 100, gain };
}

/** The drawing moved by the shift, and the heights read in the photo's frame. */
export function applyShift(st: EditState, hm: HeightMap, dx: number, dy: number): { st: EditState; hm: HeightMap } {
  if (!dx && !dy) return { st, hm };
  return { st: shifted(st, dx, dy), hm: { at: (x, y) => hm.at(x - dx, y - dy), ground: hm.ground } };
}

// ── 2. The photo's lean ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * How far the photo moves a point for each metre it stands above the eaves (x, y metres per metre), from each line's
 * own best shift across itself onto its crease (up to 60 cm) against how high it stands: least squares over the lines
 * that show their crease clearly. Nothing when the lines do not stand at different heights or do not agree (a house
 * all at one height, or a photo straight down).
 */
export function measureLean(st: EditState, gray: GrayImage, hm: HeightMap): { lx: number; ly: number; href: number; lines: number } | null {
  const rows: Array<{ n: EditPoint; o: number; dh: number }> = [];
  const heights: number[] = [];
  const lineInfo = st.lines.map((l) => {
    const a = st.pts[l.a], b = st.pts[l.b], L = len(a, b);
    if (L < 2) return null;
    const u = unit(a, b), n = { x: -u.y, y: u.x };
    const hs: number[] = [];
    for (let t = 0.2; t <= 0.8; t += 0.1) { const h = hm.at(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t); if (h != null) hs.push(h); }
    if (hs.length < 4) return null;
    const h = median(hs);
    heights.push(h);
    return { a, b, L, u, n, h };
  });
  if (heights.length < 6) return null;
  const href = [...heights].sort((p, q) => p - q)[Math.floor(heights.length * 0.15)];
  for (const li of lineInfo) {
    if (!li) continue;
    const at = (o: number) => { let s = 0, k = 0; for (let t = 0.15; t <= 0.85; t += 0.05) { const p = { x: li.a.x + (li.b.x - li.a.x) * t + li.n.x * o, y: li.a.y + (li.b.y - li.a.y) * t + li.n.y * o }; s += lineAt(gray, p, li.n); k++; } return s / k; };
    const scores: Array<{ o: number; s: number }> = [];
    for (let o = -0.6; o <= 0.6001; o += 0.05) scores.push({ o, s: at(o) });
    const top = scores.reduce((p, q) => (q.s > p.s ? q : p));
    // clear only when nothing 20 cm or more away comes close (a neighbouring offset always nearly does)
    const elsewhere = Math.max(0, ...scores.filter((x) => Math.abs(x.o - top.o) >= 0.2).map((x) => x.s));
    if (top.s < 10 || top.s < elsewhere * 1.1) continue;
    const bestO = top.o;
    rows.push({ n: li.n, o: bestO, dh: li.h - href });
  }
  const tall = rows.filter((r) => Math.abs(r.dh) >= 1);
  if (tall.length < 4) return null;
  // least squares: o ≈ dh (n · L)
  let a11 = 0, a12 = 0, a22 = 0, b1 = 0, b2 = 0;
  for (const r of rows) { const x1 = r.dh * r.n.x, x2 = r.dh * r.n.y; a11 += x1 * x1; a12 += x1 * x2; a22 += x2 * x2; b1 += x1 * r.o; b2 += x2 * r.o; }
  const det = a11 * a22 - a12 * a12;
  if (det < 1e-3 * Math.max(a11, a22) ** 2 || det <= 0) return null;
  const lx = (a22 * b1 - a12 * b2) / det, ly = (a11 * b2 - a12 * b1) / det;
  // only a lean the lines agree on, and one worth moving for (3 cm a metre and more)
  let before = 0, after = 0;
  for (const r of rows) { before += r.o * r.o; const e = r.o - r.dh * (r.n.x * lx + r.n.y * ly); after += e * e; }
  if (Math.hypot(lx, ly) < 0.03 || Math.hypot(lx, ly) > 0.5 || after > 0.6 * before) return null;
  return { lx, ly, href, lines: rows.length };
}

/** Every point of the drawing moved to where the leaning photo shows it (by how high it stands). */
export function leanDrawing(st: EditState, hm: HeightMap, lean: { lx: number; ly: number; href: number }): EditState {
  return { pts: st.pts.map((p) => { const h = hm.at(p.x, p.y) ?? lean.href; const d = Math.max(-6, Math.min(12, h - lean.href)); return { x: p.x + lean.lx * d, y: p.y + lean.ly * d }; }), lines: st.lines };
}

/** The heights read where the leaning photo shows them: for a point of the photo, the point of the ground plan under it. */
export function leanHeights(hm: HeightMap, lean: { lx: number; ly: number; href: number }): HeightMap {
  return {
    ground: hm.ground,
    at: (x, y) => {
      let p = { x, y };
      for (let i = 0; i < 3; i++) {
        const h = hm.at(p.x, p.y);
        if (h == null) return null;
        const d = Math.max(-6, Math.min(12, h - lean.href));
        p = { x: x - lean.lx * d, y: y - lean.ly * d };
      }
      return hm.at(p.x, p.y);
    },
  };
}

// ── 3. Which way the shadows fall ───────────────────────────────────────────────────────────────────────────────────

/**
 * The way shadows fall in the photo (a unit vector, window metres), from the house's own shadow: the outer edges whose
 * outside (0.4–1.6 m out, on the ground) is much darker than the ground round the house's other edges face away from
 * the sun. Nothing when the edges do not agree (an overcast photo, or trees all round).
 */
export function shadowDirection(st: EditState, gray: GrayImage, hm: HeightMap): EditPoint | null {
  const edges: Array<{ n: EditPoint; tone: number; L: number }> = [];
  for (const l of st.lines) {
    if (l.type !== "EAVE" && l.type !== "RAKE") continue;
    const a = st.pts[l.a], b = st.pts[l.b], L = len(a, b);
    if (L < 2) continue;
    const u = unit(a, b), n0 = { x: -u.y, y: u.x };
    // which side is outside: the lower one
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const h1 = hm.at(m.x + n0.x * 1.2, m.y + n0.y * 1.2), h2 = hm.at(m.x - n0.x * 1.2, m.y - n0.y * 1.2);
    if (h1 == null || h2 == null || Math.abs(h1 - h2) < 1) continue;
    const n = h1 < h2 ? n0 : { x: -n0.x, y: -n0.y };
    const tones: number[] = [];
    for (let t = 0.2; t <= 0.8; t += 0.1) for (let o = 0.4; o <= 1.6; o += 0.4) { const g = grayAt(gray, a.x + (b.x - a.x) * t + n.x * o, a.y + (b.y - a.y) * t + n.y * o); if (!Number.isNaN(g)) tones.push(g); }
    if (tones.length >= 6) edges.push({ n, tone: median(tones), L });
  }
  if (edges.length < 3) return null;
  const lit = median(edges.map((e) => e.tone));
  let sx = 0, sy = 0, w = 0;
  for (const e of edges) if (e.tone < 0.6 * lit) { sx += e.n.x * e.L; sy += e.n.y * e.L; w += e.L; }
  if (!w) return null;
  const r = Math.hypot(sx, sy);
  if (r < 0.5 * w) return null;
  return { x: sx / r, y: sy / r };
}

/** A compass word for a direction in the photo (x east, y south). */
export function compassWord(d: EditPoint): string {
  const deg = ((Math.atan2(d.x, -d.y) * 180) / Math.PI + 360) % 360;
  return ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"][Math.round(deg / 45) % 8];
}
