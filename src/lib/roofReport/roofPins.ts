// THE ROOF'S PARTS, PINNED (2026-11-20). Owner, on the first bought report: "I don't like those lines where you show
// this is the facet, this is the eave. So I think we should not draw any lines, but just … put fancy nice pins with
// the names above it, what it is. So don't draw any lines" — and "check whole report and how it's been drawn".
//
// The page before this one drew a face's lines from the facet drawing, and on the owner's own house the face it drew
// was not there (a long sliver across the roof). Lines drawn from the air carry every error of the reading; a pin
// does not need a whole line to be right, only one spot — and one spot can be CHECKED. So every pin here is a spot
// the roof's own height map confirms, by the shape the roof must have there:
//   · EAVE   — on the building's edge, where the roof is level along the edge and rises going in;
//   · RAKE   — on the edge of a gable, where the roof climbs along the edge and is level going in;
//   · RIDGE  — on the top of the roof: a level crest, falling away on both sides, well inside the edge;
//   · HIP    — a crest that runs downhill (two faces meeting at an outside corner);
//   · VALLEY — a trough that runs downhill (two faces meeting at an inside corner);
//   · FACE   — the middle of the biggest roof face, where the height map sits on that face's own plane.
// Where the spots come from: the building's outline (its edges and its corners — a hip starts at an outside corner of
// eaves, a valley at an inside one) and the facet drawing's ridges, hips and valleys, each only as a CANDIDATE; the
// height map decides. One pin a kind at most — the clearest one. A kind with no confirmed spot gets no pin.
//
// Pure. Plan metres in the picture's own frame: x to the right (east), y down (south).

export type RoofPinKind = "EAVE" | "RAKE" | "RIDGE" | "HIP" | "VALLEY" | "FACE";

export interface RoofPin {
  kind: RoofPinKind;
  /** plan metres in the input's frame */
  x: number;
  y: number;
  /** how sure the height map is, 0..1 (the shape's strength against what it must be) */
  sure: number;
  /** the face's pitch, for a FACE pin ("7/12") */
  pitch?: string;
}

export interface PinPoint {
  x: number;
  y: number;
}

export interface RoofPinInput {
  /** the roof's outline, plan metres, in order (either way round) */
  outline: ReadonlyArray<PinPoint>;
  /** the height of the roof (or ground) at a spot, metres; null off the map */
  height: (x: number, y: number) => number | null;
  /** the facet drawing's lines — candidates only, each checked against the height map */
  lines?: ReadonlyArray<{ type: string; a: PinPoint; b: PinPoint }>;
  /** the roof's faces as Google reads them: the middle, the plane's height there, the pitch, the size */
  faces?: ReadonlyArray<{ x: number; y: number; planeHeight: number | null; pitchDegrees: number; areaM2: number }>;
}

type Edge = { a: PinPoint; b: PinPoint; len: number; u: PinPoint; n: PinPoint; kind: "EAVE" | "RAKE" | null; rise: number; spread: number };

const add = (p: PinPoint, v: PinPoint, k: number): PinPoint => ({ x: p.x + v.x * k, y: p.y + v.y * k });
const median = (xs: number[]): number => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const quantile = (xs: number[], q: number): number => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
};

export function pointInRing(p: PinPoint, ring: ReadonlyArray<PinPoint>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** How far a spot is from the ring's nearest edge, metres. */
export function distanceToRing(p: PinPoint, ring: ReadonlyArray<PinPoint>): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    best = Math.min(best, Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t)));
  }
  return best;
}

/** A spot well inside the roof, for the cover's "this house" pin: the middle when it is on the roof, else the deepest spot. */
export function insidePoint(ring: ReadonlyArray<PinPoint>): PinPoint | null {
  if (ring.length < 3) return null;
  let a2 = 0, cx = 0, cy = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length], c = p.x * q.y - q.x * p.y;
    a2 += c;
    cx += (p.x + q.x) * c;
    cy += (p.y + q.y) * c;
  }
  const xs = ring.map((p) => p.x), ys = ring.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY);
  const centroid = Math.abs(a2) > 1e-9 ? { x: cx / (3 * a2), y: cy / (3 * a2) } : { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  // the middle, when it is on the roof and not hard by an edge (an L's elbow, a courtyard)
  if (pointInRing(centroid, ring) && distanceToRing(centroid, ring) >= span * 0.12) return centroid;
  let best: PinPoint | null = null, depth = -1;
  const step = span / 40;
  for (let y = minY + step / 2; y < maxY; y += step) {
    for (let x = minX + step / 2; x < maxX; x += step) {
      const p = { x, y };
      if (!pointInRing(p, ring)) continue;
      // the deepest spot, leaning toward the middle so a long wing does not pull the pin to its far end
      const d = distanceToRing(p, ring) - 0.15 * Math.hypot(x - centroid.x, y - centroid.y);
      if (d > depth) { depth = d; best = p; }
    }
  }
  return best ?? (pointInRing(centroid, ring) ? centroid : null);
}

/**
 * Each edge of the outline, read: an EAVE is level along the edge and rises going in; a RAKE climbs along the edge
 * (to a peak, a gable) and is level going in. Anything else — a wall, a flat roof's edge, trees — is neither.
 */
function readEdges(ring: ReadonlyArray<PinPoint>, h: RoofPinInput["height"]): Edge[] {
  const out: Edge[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 0.5) continue;
    const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    let n = { x: -u.y, y: u.x };
    const mid = add(a, u, len / 2);
    if (!pointInRing(add(mid, n, 0.4), ring)) n = { x: u.y, y: -u.x };
    const edge: Edge = { a, b, len, u, n, kind: null, rise: 0, spread: 0 };
    out.push(edge);
    if (len < 2.5) continue;
    const near: number[] = [], rises: number[] = [];
    const steps = Math.max(5, Math.floor(len / 0.5));
    for (let k = 0; k <= steps; k++) {
      const t = 0.12 + (0.76 * k) / steps;
      const s = add(a, u, t * len);
      const p1 = add(s, n, 0.6), p2 = add(s, n, 1.9);
      if (!pointInRing(p1, ring) || !pointInRing(p2, ring)) continue;
      const h1 = h(p1.x, p1.y), h2 = h(p2.x, p2.y);
      if (h1 == null || h2 == null) continue;
      near.push(h1);
      rises.push((h2 - h1) / 1.3);
    }
    if (near.length < 4) continue;
    edge.rise = median(rises);
    edge.spread = quantile(near, 0.85) - quantile(near, 0.15);
    // the steady middle of an eave: level to a hand's width over most of its run, the roof rising at 1.5/12 or more
    if (edge.rise >= 0.12 && edge.spread <= 0.3) edge.kind = "EAVE";
    // a gable's edge: the roof climbs along it at least a metre, and going in it stays level
    else if (Math.abs(edge.rise) <= 0.08 && edge.spread >= 0.9) edge.kind = "RAKE";
  }
  return out;
}

/** The roof's shape across a line at `p` (its run `u`): + a crest (both sides fall away), − a trough. Null off the roof. */
function crease(p: PinPoint, u: PinPoint, ring: ReadonlyArray<PinPoint>, h: RoofPinInput["height"], off = 0.8): { across: number; low: number } | null {
  const n = { x: -u.y, y: u.x };
  const l = add(p, n, off), r = add(p, n, -off);
  if (!pointInRing(p, ring) || !pointInRing(l, ring) || !pointInRing(r, ring)) return null;
  const hp = h(p.x, p.y), hl = h(l.x, l.y), hr = h(r.x, r.y);
  if (hp == null || hl == null || hr == null) return null;
  // both sides must agree: a crest falls on BOTH sides, a trough rises on both
  const dl = hp - hl, dr = hp - hr;
  return { across: (dl + dr) / 2, low: Math.sign(dl) === Math.sign(dr) ? Math.min(Math.abs(dl), Math.abs(dr)) : 0 };
}

/**
 * The spot moved square across its line onto the crest (a ridge, a hip) or into the trough (a valley) the height map
 * shows within a metre — the line drawn may sit a little to one side of the roof's own.
 */
function snapAcross(p: PinPoint, u: PinPoint, ring: ReadonlyArray<PinPoint>, h: RoofPinInput["height"], top: boolean): PinPoint {
  const n = { x: -u.y, y: u.x };
  let best = p, bestScore = -Infinity;
  for (let s = -1; s <= 1.0001; s += 0.1) {
    const q = add(p, n, s);
    if (!pointInRing(q, ring)) continue;
    const z = h(q.x, q.y);
    if (z == null) continue;
    // a hair of preference for staying put, so a flat stretch does not move the pin
    const score = (top ? z : -z) - 0.02 * Math.abs(s);
    if (score > bestScore) { bestScore = score; best = q; }
  }
  return best;
}

/** How the roof runs along a line at `p`: the climb over ±1 m (signed along `u`). */
function climb(p: PinPoint, u: PinPoint, ring: ReadonlyArray<PinPoint>, h: RoofPinInput["height"], half = 1): number | null {
  const f = add(p, u, half), b = add(p, u, -half);
  if (!pointInRing(f, ring) || !pointInRing(b, ring)) return null;
  const hf = h(f.x, f.y), hb = h(b.x, b.y);
  return hf == null || hb == null ? null : (hf - hb) / (2 * half);
}

/** The top of the roof as the height map shows it: the longest level crest of the highest cells, well inside the edge. */
function topCrest(ring: ReadonlyArray<PinPoint>, h: RoofPinInput["height"]): { p: PinPoint; u: PinPoint; length: number } | null {
  const xs = ring.map((p) => p.x), ys = ring.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const step = 0.25;
  const W = Math.ceil((maxX - minX) / step), H = Math.ceil((maxY - minY) / step);
  if (W * H > 400_000 || W < 4 || H < 4) return null;
  const z = new Float64Array(W * H).fill(NaN);
  const all: number[] = [];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const p = { x: minX + (i + 0.5) * step, y: minY + (j + 0.5) * step };
    if (!pointInRing(p, ring) || distanceToRing(p, ring) < 0.6) continue;
    const v = h(p.x, p.y);
    if (v == null) continue;
    z[j * W + i] = v;
    all.push(v);
  }
  if (all.length < 40) return null;
  const top = quantile(all, 0.985);
  for (const drop of [0.3, 0.55, 0.8]) {
    const on = new Uint8Array(W * H);
    for (let k = 0; k < z.length; k++) if (z[k] >= top - drop) on[k] = 1;
    const seen = new Uint8Array(W * H);
    let best: { p: PinPoint; u: PinPoint; length: number } | null = null;
    for (let k = 0; k < on.length; k++) {
      if (!on[k] || seen[k]) continue;
      const cells: number[] = [];
      const stack = [k];
      seen[k] = 1;
      while (stack.length) {
        const c = stack.pop()!;
        cells.push(c);
        const ci = c % W, cj = (c - ci) / W;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          const ni = ci + di, nj = cj + dj;
          if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
          const q = nj * W + ni;
          if (on[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
        }
      }
      if (cells.length < 12) continue;
      // its run: the main axis of the cells
      let mx = 0, my = 0;
      for (const c of cells) { mx += c % W; my += Math.floor(c / W); }
      mx /= cells.length; my /= cells.length;
      let sxx = 0, syy = 0, sxy = 0;
      for (const c of cells) { const dx = (c % W) - mx, dy = Math.floor(c / W) - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
      const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
      const u = { x: Math.cos(ang), y: Math.sin(ang) };
      let lo = Infinity, hi = -Infinity, wlo = Infinity, whi = -Infinity;
      for (const c of cells) {
        const dx = (c % W) - mx, dy = Math.floor(c / W) - my;
        const t = dx * u.x + dy * u.y, w = -dx * u.y + dy * u.x;
        lo = Math.min(lo, t); hi = Math.max(hi, t); wlo = Math.min(wlo, w); whi = Math.max(whi, w);
      }
      const length = (hi - lo + 1) * step, width = (whi - wlo + 1) * step;
      // a crest, not a chimney or a flat top: long, and long for its width
      if (length < 2 || length < 2.5 * width) continue;
      // the cell nearest the middle, so the pin sits on the crest itself
      let near = cells[0], d = Infinity;
      for (const c of cells) { const dd = ((c % W) - mx) ** 2 + (Math.floor(c / W) - my) ** 2; if (dd < d) { d = dd; near = c; } }
      const p = { x: minX + ((near % W) + 0.5) * step, y: minY + (Math.floor(near / W) + 0.5) * step };
      if (!best || length > best.length) best = { p, u, length };
    }
    if (best) return best;
  }
  return null;
}

type Candidate = { kind: RoofPinKind; p: PinPoint; score: number; sure: number; pitch?: string };

/**
 * The pins: one a kind at most, each where the height map confirms it. Empty when the outline or the height map gives
 * nothing to go on — the report then prints the photo without pins.
 */
export function roofPins(input: RoofPinInput): RoofPin[] {
  const ring = input.outline.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (ring.length < 3) return [];
  const h = input.height;
  const edges = readEdges(ring, h);
  const found: Candidate[] = [];

  // EAVE: the longest steady eave, at its middle, a little in from the edge so the pin sits on the roof
  for (const e of edges) {
    if (e.kind !== "EAVE") continue;
    found.push({ kind: "EAVE", p: add(add(e.a, e.u, e.len / 2), e.n, 0.35), score: e.len, sure: Math.min(1, e.rise / 0.3) * Math.max(0, 1 - e.spread / 0.3) * 0.5 + 0.5 });
  }
  // RAKE: a third of the way up the gable's edge (its peak is the ridge's end)
  for (const e of edges) {
    if (e.kind !== "RAKE") continue;
    const ha = h(add(e.a, e.n, 0.6).x, add(e.a, e.n, 0.6).y), hb = h(add(e.b, e.n, 0.6).x, add(e.b, e.n, 0.6).y);
    const from = ha != null && hb != null && hb < ha ? e.b : e.a;
    const dir = from === e.a ? e.u : { x: -e.u.x, y: -e.u.y };
    found.push({ kind: "RAKE", p: add(add(from, dir, e.len * 0.3), e.n, 0.35), score: e.len, sure: Math.min(1, e.spread / 2) });
  }

  // Corners: a hip runs in from an outside corner of two eaves, a valley from an inside one.
  const byStart = new Map<PinPoint, Edge>(), byEnd = new Map<PinPoint, Edge>();
  for (const e of edges) { byStart.set(e.a, e); byEnd.set(e.b, e); }
  for (const c of ring) {
    const e1 = byEnd.get(c), e2 = byStart.get(c);
    if (!e1 || !e2 || e1.kind !== "EAVE" || e2.kind !== "EAVE") continue;
    const bis0 = { x: e1.n.x + e2.n.x, y: e1.n.y + e2.n.y };
    const bl = Math.hypot(bis0.x, bis0.y);
    if (bl < 0.6) continue; // the two edges nearly in line: no corner
    const bis = { x: bis0.x / bl, y: bis0.y / bl };
    const d = Math.max(1.2, Math.min(3, 0.3 * Math.min(e1.len, e2.len)));
    const p0 = add(c, bis, d);
    const c0 = crease(p0, bis, ring, h);
    if (!c0) continue;
    const p = snapAcross(p0, bis, ring, h, c0.across > 0);
    const cr = crease(p, bis, ring, h);
    const up = climb(p, bis, ring, h);
    if (!cr || up == null || up < 0.12) continue;
    if (cr.across >= 0.1 && cr.low >= 0.05) found.push({ kind: "HIP", p, score: cr.across, sure: Math.min(1, cr.across / 0.3) });
    else if (cr.across <= -0.1 && cr.low >= 0.05) found.push({ kind: "VALLEY", p, score: -cr.across, sure: Math.min(1, -cr.across / 0.3) });
  }

  // The facet drawing's ridges, hips and valleys: a candidate each, at its middle, kept only when the shape is there.
  for (const l of input.lines ?? []) {
    const kind = l.type === "RIDGE" || l.type === "HIP" || l.type === "VALLEY" ? l.type : null;
    if (!kind) continue;
    const len = Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y);
    if (len < 1.5) continue;
    const u = { x: (l.b.x - l.a.x) / len, y: (l.b.y - l.a.y) / len };
    const p = snapAcross(add(l.a, u, len / 2), u, ring, h, kind !== "VALLEY");
    if (distanceToRing(p, ring) < 0.8) continue;
    const cr = crease(p, u, ring, h);
    const run = climb(p, u, ring, h, Math.min(1.5, len / 3));
    if (!cr || run == null) continue;
    if (kind === "RIDGE" && cr.across >= 0.15 && cr.low >= 0.08 && Math.abs(run) <= 0.1) found.push({ kind, p, score: len * 0.5, sure: Math.min(1, cr.across / 0.4) });
    if (kind === "HIP" && cr.across >= 0.1 && cr.low >= 0.05 && Math.abs(run) >= 0.12) found.push({ kind, p, score: cr.across * 0.8, sure: Math.min(1, cr.across / 0.3) });
    if (kind === "VALLEY" && cr.across <= -0.1 && cr.low >= 0.05 && Math.abs(run) >= 0.12) found.push({ kind, p, score: -cr.across * 0.8, sure: Math.min(1, -cr.across / 0.3) });
  }

  // RIDGE: the top of the roof, when it is a level crest
  const top = topCrest(ring, h);
  if (top) {
    const p = snapAcross(top.p, top.u, ring, h, true);
    const cr = crease(p, top.u, ring, h, 1.1);
    const run = climb(p, top.u, ring, h, Math.min(1.5, top.length / 3));
    if (cr && cr.across >= 0.15 && cr.low >= 0.08 && run != null && Math.abs(run) <= 0.1) found.push({ kind: "RIDGE", p, score: top.length, sure: Math.min(1, cr.across / 0.4) });
  }

  // FACE: the biggest of Google's faces whose middle is on the roof and on the face's own plane (the next biggest when
  // that middle is taken by another pin)
  const faces = [...(input.faces ?? [])].sort((a, b) => b.areaM2 - a.areaM2);
  // Google's planes and its height map can stand on different datums (a metre apart): the faces' own median gap is
  // taken off before a face's middle is held to its plane.
  const gaps = faces.map((f) => (f.planeHeight != null && pointInRing(f, ring) ? (h(f.x, f.y) ?? NaN) - f.planeHeight : NaN)).filter(Number.isFinite);
  const datum = gaps.length >= 2 ? median(gaps) : 0;
  for (const f of faces) {
    const rise = Math.tan((f.pitchDegrees * Math.PI) / 180) * 12;
    if (rise < 2 || f.areaM2 < 12) continue;
    const p = { x: f.x, y: f.y };
    if (!pointInRing(p, ring) || distanceToRing(p, ring) < 1) continue;
    const z = h(p.x, p.y);
    if (z == null || (f.planeHeight != null && Math.abs(z - f.planeHeight - datum) > 0.35)) continue;
    // on a plain stretch of the face, not where faces meet: the roof runs straight a metre each way
    const bend = (dx: number, dy: number) => {
      const a = h(p.x + dx, p.y + dy), b = h(p.x - dx, p.y - dy);
      return a == null || b == null ? Infinity : Math.abs(a + b - 2 * z);
    };
    if (Math.max(bend(1, 0), bend(0, 1), bend(0.7, 0.7), bend(0.7, -0.7)) > 0.1) continue;
    found.push({ kind: "FACE", p, score: f.areaM2, sure: 1, pitch: `${Math.round(rise)}/12` });
  }

  // One a kind: the best-scored; a pin is not set on top of another (2 m apart at least).
  const order: RoofPinKind[] = ["RIDGE", "EAVE", "VALLEY", "HIP", "RAKE", "FACE"];
  const pins: RoofPin[] = [];
  for (const kind of order) {
    const ranked = found.filter((c) => c.kind === kind).sort((a, b) => b.score - a.score);
    const pick = ranked.find((c) => pins.every((q) => Math.hypot(q.x - c.p.x, q.y - c.p.y) >= 2));
    if (pick) pins.push({ kind, x: pick.p.x, y: pick.p.y, sure: Math.round(pick.sure * 100) / 100, ...(pick.pitch ? { pitch: pick.pitch } : {}) });
  }
  return pins;
}

/**
 * The roof's outline as the facet drawing has it — its outside lines chained round, the largest ring — in the
 * picture's plan metres (x east from `window.e0`, y south from `window.n0`). This is EagleView's outline after it was
 * moved onto the height map and set on the photo's edges, so it sits where the photo shows the roof.
 */
export function modelOutline(model: { vertices: ReadonlyArray<{ e: number; n: number }>; edges: ReadonlyArray<{ a: number; b: number; left: number; right: number }> }, window: { e0: number; n0: number }): PinPoint[] {
  const outside = model.edges.filter((e) => e.left === -1 || e.right === -1);
  const next = new Map<number, number[]>();
  for (const e of outside) {
    next.set(e.a, [...(next.get(e.a) ?? []), e.b]);
    next.set(e.b, [...(next.get(e.b) ?? []), e.a]);
  }
  const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  const used = new Set<string>();
  const rings: number[][] = [];
  for (const e of outside) {
    if (used.has(key(e.a, e.b))) continue;
    used.add(key(e.a, e.b));
    const ring = [e.a];
    let prev = e.a, cur = e.b;
    while (cur !== e.a && ring.length <= outside.length) {
      ring.push(cur);
      const nx = (next.get(cur) ?? []).find((v) => v !== prev && !used.has(key(cur, v)));
      if (nx == null) break;
      used.add(key(cur, nx));
      prev = cur;
      cur = nx;
    }
    if (ring.length >= 3) rings.push(ring);
  }
  const area = (r: number[]) => Math.abs(r.reduce((s, v, i) => { const a = model.vertices[v], b = model.vertices[r[(i + 1) % r.length]]; return s + a.e * b.n - b.e * a.n; }, 0) / 2);
  const best = rings.sort((a, b) => area(b) - area(a))[0] ?? [];
  return best.map((v) => ({ x: model.vertices[v].e - window.e0, y: window.n0 - model.vertices[v].n }));
}

/**
 * How high the eaves stand above the ground, metres, read off the height map just inside the outline's eaves — for a
 * roof whose measurement gave no eave height. Null when no edge reads as an eave.
 */
export function eaveHeightAboveGround(outline: ReadonlyArray<PinPoint>, height: RoofPinInput["height"], ground: number): number | null {
  const ring = outline.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (ring.length < 3 || !Number.isFinite(ground)) return null;
  const at: number[] = [];
  for (const e of readEdges(ring, height)) {
    if (e.kind !== "EAVE") continue;
    for (let t = 0.2; t <= 0.8001; t += 0.1) {
      const p = add(add(e.a, e.u, t * e.len), e.n, 0.5);
      const z = height(p.x, p.y);
      if (z != null) at.push(z);
    }
  }
  if (at.length < 6) return null;
  const m = median(at) - ground;
  return m > 1.5 && m < 40 ? m : null;
}
