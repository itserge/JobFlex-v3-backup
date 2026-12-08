// THE PENCIL (2026-11-16 — owner, on the corner-clicking tool: "make it very simple and smart: you just draw it like a
// pencil where you see the grass needs to be cut, then double-click it and lock it … circle around any area … lock one
// area and go to a different area, and the same for the bark: circle around and jog around the flower beds — and it
// calculates"). The geometry under the drawing, in screen pixels (the precision a hand has at the zoom it draws at):
// the hand's wobble taken out of a stroke, the overshoot where a loop comes back past its start cut off, a line drawn
// along another area's edge or the lot line laid onto it, and an edge redrawn by one stroke across it. Pure.
import { simplify, type Pt } from "./geo";

export const PENCIL = {
  /** A new point once the pointer has moved this far. */
  stepPx: 2.5,
  /** A point this close to another area's edge, or the lot line, goes onto it. */
  snapEdgePx: 9,
  /** … and this close to a corner, onto the corner. */
  snapCornerPx: 12,
  /** Lifting the pencil this close to where the area started closes it. */
  closePx: 22,
  /** Less movement than this between press and lift is a click: a straight side to there. */
  clickPx: 4,
  /** The wobble taken out of a drawn line. */
  tolPx: 1.2,
  /** … and out of a line drawn round something built — a driveway, a walk, a roof: their sides are straight, so more of
   *  the hand's wander goes (2026-11-20). */
  tolBuiltPx: 3.5,
  /** A stroke's ends this close to an edge redraw that edge. */
  attachPx: 16,
};

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** A polygon's signed area (y down on a screen: clockwise is positive). */
export function signedAreaPx(r: Pt[]): number {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j].x + r[i].x) * (r[j].y - r[i].y);
  return a / 2;
}
export const areaPx = (r: Pt[]) => Math.abs(signedAreaPx(r));

/** A path's length. */
export function lengthPx(p: Pt[], closed = false): number {
  let s = 0;
  for (let i = 1; i < p.length; i++) s += dist(p[i], p[i - 1]);
  if (closed && p.length > 2) s += dist(p[0], p[p.length - 1]);
  return s;
}

/** The nearest point on a closed ring: which side (`seg`, from corner `seg` to the next), how far along it (`t`). */
export function nearestOnRing(p: Pt, ring: Pt[]): { d: number; x: number; y: number; seg: number; t: number } | null {
  let best: { d: number; x: number; y: number; seg: number; t: number } | null = null;
  for (let i = 0; i < ring.length; i++) {
    const A = ring[i];
    const B = ring[(i + 1) % ring.length];
    const dx = B.x - A.x;
    const dy = B.y - A.y;
    const L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((p.x - A.x) * dx + (p.y - A.y) * dy) / L)) : 0;
    const x = A.x + t * dx;
    const y = A.y + t * dy;
    const d = Math.hypot(p.x - x, p.y - y);
    if (!best || d < best.d) best = { d, x, y, seg: i, t };
  }
  return best;
}

/** A point onto a corner of the other areas or the lot line within `cornerPx`, else onto an edge within `edgePx`. */
export function snapPoint(p: Pt, rings: Pt[][], edgePx = PENCIL.snapEdgePx, cornerPx = PENCIL.snapCornerPx): { p: Pt; snapped: boolean } {
  let corner: { d: number; p: Pt } | null = null;
  for (const r of rings)
    for (const v of r) {
      const d = dist(v, p);
      if (d <= cornerPx && (!corner || d < corner.d)) corner = { d, p: v };
    }
  if (corner) return { p: { x: corner.p.x, y: corner.p.y }, snapped: true };
  let edge: { d: number; p: Pt } | null = null;
  for (const r of rings) {
    if (r.length < 2) continue;
    const n = nearestOnRing(p, r);
    if (n && n.d <= edgePx && (!edge || n.d < edge.d)) edge = { d: n.d, p: { x: n.x, y: n.y } };
  }
  return edge ? { p: edge.p, snapped: true } : { p, snapped: false };
}

/** Where two sides cross each other (not at a shared end). */
function crossing(a1: Pt, a2: Pt, b1: Pt, b2: Pt): Pt | null {
  const rx = a2.x - a1.x;
  const ry = a2.y - a1.y;
  const sx = b2.x - b1.x;
  const sy = b2.y - b1.y;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const qx = b1.x - a1.x;
  const qy = b1.y - a1.y;
  const t = (qx * sy - qy * sx) / den;
  const u = (qx * ry - qy * rx) / den;
  if (t <= 1e-9 || t >= 1 - 1e-9 || u <= 1e-9 || u >= 1 - 1e-9) return null;
  return { x: a1.x + t * rx, y: a1.y + t * ry };
}

/** A ring that crosses itself — the loop that came back past its start, a figure eight — cut at each crossing, the
 *  biggest loop kept. */
export function untangle(ring: Pt[]): Pt[] {
  let r = ring;
  for (let pass = 0; pass < 60 && r.length > 3; pass++) {
    const n = r.length;
    let cut: { i: number; j: number; x: Pt } | null = null;
    outer: for (let i = 0; i < n; i++)
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;
        const x = crossing(r[i], r[(i + 1) % n], r[j], r[(j + 1) % n]);
        if (x) {
          cut = { i, j, x };
          break outer;
        }
      }
    if (!cut) break;
    const a = [cut.x, ...r.slice(cut.i + 1, cut.j + 1)];
    const b = [cut.x, ...r.slice(cut.j + 1), ...r.slice(0, cut.i + 1)];
    r = areaPx(a) >= areaPx(b) ? a : b;
  }
  return r;
}

/** Douglas–Peucker round a closed ring: split at the corner farthest from the first, each half simplified. */
function simplifyRing(ring: Pt[], tol: number): Pt[] {
  if (ring.length < 5) return ring;
  let far = 1;
  for (let i = 1; i < ring.length; i++) if (dist(ring[i], ring[0]) > dist(ring[far], ring[0])) far = i;
  const a = simplify(ring.slice(0, far + 1), tol);
  const b = simplify([...ring.slice(far), ring[0]], tol);
  return [...a, ...b.slice(1, -1)];
}

/** Points closer than a pixel to the one before them dropped (a click on the spot, a pause in a stroke). */
function dedupe(p: Pt[], minPx = 1): Pt[] {
  const out: Pt[] = [];
  for (const q of p) if (!out.length || dist(q, out[out.length - 1]) >= minPx) out.push(q);
  while (out.length > 2 && dist(out[0], out[out.length - 1]) < minPx) out.pop();
  return out;
}

/** A drawn loop made into a clean area: the wobble out, the overshoot cut, one ring that doesn't cross itself. Fewer
 *  than three corners (or no area) → []. */
export function tidyRing(drawn: Pt[], tolPx = PENCIL.tolPx): Pt[] {
  let r = dedupe(drawn);
  if (r.length < 3) return [];
  r = simplifyRing(r, tolPx);
  r = untangle(r);
  r = dedupe(simplifyRing(r, tolPx));
  return r.length >= 3 && areaPx(r) > 1 ? r : [];
}

/** Lifting the pencil here closes the area: near where it started, after it has gone round (not a pause at the start). */
export function closesAt(draft: Pt[], at: Pt, closePx = PENCIL.closePx): boolean {
  if (draft.length < 3) return false;
  if (dist(at, draft[0]) > closePx) return false;
  let far = 0;
  for (const p of draft) far = Math.max(far, dist(p, draft[0]));
  return far >= closePx * 3;
}

/** The distance from a point to a path (open). */
function toPath(p: Pt, path: Pt[]): number {
  let best = Infinity;
  for (let i = 1; i < path.length; i++) {
    const A = path[i - 1];
    const B = path[i];
    const dx = B.x - A.x;
    const dy = B.y - A.y;
    const L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((p.x - A.x) * dx + (p.y - A.y) * dy) / L)) : 0;
    best = Math.min(best, Math.hypot(p.x - A.x - t * dx, p.y - A.y - t * dy));
  }
  return path.length === 1 ? dist(p, path[0]) : best;
}

/** One stroke across a locked area's edge redraws that stretch of it: the stroke starts and ends on the outline, and
 *  takes the place of the part of the outline it runs beside — pushed out to take more in, pulled in to leave some out.
 *  Null when the stroke doesn't start and end on the outline. */
export function reshapeRing(ring: Pt[], stroke: Pt[], attachPx = PENCIL.attachPx): Pt[] | null {
  if (ring.length < 3 || stroke.length < 2) return null;
  const a = nearestOnRing(stroke[0], ring);
  const b = nearestOnRing(stroke[stroke.length - 1], ring);
  if (!a || !b || a.d > attachPx || b.d > attachPx) return null;
  const PA = { x: a.x, y: a.y };
  const PB = { x: b.x, y: b.y };
  if (dist(PA, PB) < attachPx || lengthPx(stroke) < attachPx * 2) return null;
  // Where each end lies along the outline, measured from its first corner.
  const n = ring.length;
  const cum: number[] = [0];
  for (let i = 1; i <= n; i++) cum.push(cum[i - 1] + dist(ring[i - 1], ring[i % n]));
  const L = cum[n];
  const at = (h: { seg: number; t: number }) => cum[h.seg] + h.t * (cum[h.seg + 1] - cum[h.seg]);
  const sA = at(a);
  const sB = at(b);
  const fwd = (s: number) => ((s - sB) % L + L) % L; // how far past PB, going forward
  const span = fwd(sA); // PB → PA forward
  // The outline's corners from PB forward to PA, and from PB back to PA.
  const ahead: Pt[] = [];
  const behind: Pt[] = [];
  const order = Array.from({ length: n }, (_, i) => i).sort((x, y) => fwd(cum[x]) - fwd(cum[y]));
  for (const i of order) {
    const f = fwd(cum[i]);
    if (f > 1e-6 && f < span - 1e-6) ahead.push(ring[i]);
    else if (f > span + 1e-6 && f < L - 1e-6) behind.push(ring[i]);
  }
  const arcAhead = [PB, ...ahead, PA];
  const arcBehind = [PB, ...behind.reverse(), PA];
  const mid = stroke.slice(1, -1);
  // The stroke replaces the stretch it runs beside; the other stretch stays.
  const sample = stroke.filter((_, i) => i % Math.max(1, Math.floor(stroke.length / 24)) === 0);
  const near = (arc: Pt[]) => sample.reduce((t, p) => t + toPath(p, arc), 0) / sample.length;
  const keepAhead = near(arcBehind) <= near(arcAhead);
  const kept = keepAhead ? arcAhead : arcBehind;
  const out = tidyRing([PA, ...mid, ...kept.slice(0, -1)]);
  return out.length >= 3 ? out : null;
}
