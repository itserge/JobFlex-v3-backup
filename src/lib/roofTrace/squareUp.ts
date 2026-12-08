// ROOF TRACE · STRAIGHT AND SQUARE (2026-11-17). The owner, on the first Claude drawing of his roof: "straight lines,
// no bowing" — and "jogs" kept. A drawing placed corner by corner is a little off square everywhere: an edge drawn in
// three pieces leans a degree this way, then that, and reads as a bow. A house is built on two directions: its eaves,
// rakes, ridges and walls run along them, its hips and valleys at 45° to them. So, after the drawing is made:
//   1. the house's direction is read off the drawing's own long edge lines;
//   2. every line within a few degrees of one of the house's directions (or of a 45° diagonal) is held to exactly
//      that direction, and the corners are moved the least that makes it so — pieces of one edge come out as one
//      straight line, a jog comes out as a clean square step (its short side is square to the edge, so it stays);
//   3. a point where one straight edge was merely drawn in two pieces is taken out.
// A line that really runs off the house's directions (a bay at 30°, a slanted wing) is left alone. Pure.
//
// Window metres, x right, y down (lib/roofFacets/server PictureWindow).

import type { FacetEdgeType } from "@/lib/roofFacets/model";
import { compact, type EditPoint, type EditState } from "./edit";

export interface SquareOptions {
  /** a level or wall line this close to a house direction is held to it (degrees) */
  edgeTolDeg: number;
  /** a hip or valley this close to a diagonal (or a house direction) is held to it */
  diagTolDeg: number;
  /** no corner moves further than this (metres) */
  maxMoveM: number;
  /** a line shorter than this is not held (its direction is not to be trusted) but still follows its corners */
  minLenM: number;
}
export const SQUARE_DEFAULTS: SquareOptions = { edgeTolDeg: 7, diagTolDeg: 9, maxMoveM: 0.6, minLenM: 0.35 };

const LEVEL: ReadonlySet<FacetEdgeType> = new Set<FacetEdgeType>(["EAVE", "RAKE", "RIDGE", "WALL", "STEP"]);
const len = (a: EditPoint, b: EditPoint) => Math.hypot(b.x - a.x, b.y - a.y);
/** a direction as an angle in [0, 180) */
const angle180 = (a: EditPoint, b: EditPoint) => ((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + 360) % 180;
const apart = (a: number, b: number, period: number) => { const d = Math.abs(a - b) % period; return Math.min(d, period - d); };

/**
 * The house's direction, degrees in [0, 90): the one its eaves, rakes, ridges and wall lines run along or square to,
 * the longer lines counting more. Null when the drawing has too little to tell (under 6 m of such lines).
 */
export function houseAxisDeg(st: EditState): number | null {
  let c = 0, s = 0, total = 0;
  for (const l of st.lines) {
    if (!LEVEL.has(l.type)) continue;
    const a = st.pts[l.a], b = st.pts[l.b], L = len(a, b);
    if (L < 1) continue;
    // on a circle that comes round every 90°
    const t = (angle180(a, b) * 4 * Math.PI) / 180;
    c += L * Math.cos(t); s += L * Math.sin(t); total += L;
  }
  if (total < 6 || Math.hypot(c, s) < total * 0.25) return null;
  return (((Math.atan2(s, c) * 180) / Math.PI / 4) % 90 + 90) % 90;
}

/**
 * Which direction to square to: the one handed in (read off the photo's own edges — steadier than the average of
 * lines placed by eye) when the drawing agrees with it within 5° or has none of its own; else the drawing's own.
 */
export function pickAxis(own: number | null, given: number | null): number | null {
  if (given === null || !Number.isFinite(given)) return own;
  const g = ((given % 90) + 90) % 90;
  return own === null || apart(own, g, 90) <= 5 ? g : own;
}

/**
 * The direction (degrees in [0, 180)) a line is held to, or null: the house's directions and their diagonals. A short
 * edge piece — the side of a jog, the return at a corner — leans by many degrees when one end is a foot or two off
 * (on the roof this was tried on, a 2.4 m piece leaned 16° because the wall line it ran to had been placed 55 cm
 * low), so it is held when squaring it moves its ends no more than `SHORT_OFF_M` across and it leans under 25° (a
 * real 30° or 45° cut still is not).
 */
function heldDirection(type: FacetEdgeType, deg: number, axis: number, o: SquareOptions, lenM = Infinity): number | null {
  let best: number | null = null, bd = Infinity;
  for (let k = 0; k < 4; k++) {
    const d = (axis + k * 45) % 180, off = apart(deg, d, 180);
    if (off < bd) { bd = off; best = d; }
  }
  if (best === null) return null;
  if (!LEVEL.has(type)) return bd <= o.diagTolDeg ? best : null;
  if (bd <= o.edgeTolDeg) return best;
  // a short piece, against the house's own two directions only (not the diagonals)
  const square = [axis % 180, (axis + 90) % 180].map((d) => ({ d, off: apart(deg, d, 180) })).sort((p, q) => p.off - q.off)[0];
  return square.off <= 25 && lenM * Math.sin((square.off * Math.PI) / 180) <= SHORT_OFF_M ? square.d : null;
}
const SHORT_OFF_M = 0.7;

/**
 * A corner held on a line the photo shows (./edgeSnap): the line runs through (x, y) — its middle, where it was found —
 * square to (nx, ny); the window's metres. (A place, not a distance from the window's corner: the line is then set
 * through that place along the house's own direction, which may be a degree or two off the way it was drawn.)
 */
export interface EdgePin {
  point: number;
  nx: number;
  ny: number;
  x: number;
  y: number;
}
/** how hard a line holds its corners to the place it was drawn at… */
const PLACE = 3;
/** …and to a place measured on the photo: an edge measured outweighs every guess */
const PIN = 60;
/**
 * A hip or valley follows its corners (it is only where two faces happen to meet): its pull is this share of its
 * length (0.5–6 m), at most 0.72 against a line's 3 — a corner is where its edges cross, and the hip runs from there.
 */
const DIAGONAL_SHARE = 0.12;

export interface SquareResult {
  st: EditState;
  /** the house's direction used, or null (nothing was changed) */
  axisDeg: number | null;
  /** lines held to a direction */
  held: number;
  /** the furthest any corner moved, metres */
  movedM: number;
}

/**
 * Every line near a house direction held exactly to it, the corners moved the least that makes it so; no corner moves
 * further than `maxMoveM`. Points keep their numbers, so what named them still does.
 *   · An edge, ridge or wall line keeps its PLACE as well as getting its direction: it is set where it was drawn (the
 *     middle of its two ends, measured across the line), and the pieces of one straight edge — lines of one direction
 *     joined end to end — share one place, the longer pieces counting more: a bow of three pieces comes out one line.
 *     A place measured on the photo (`pins`, ./edgeSnap) is used instead, and holds much harder.
 *   · A corner is then where its lines cross.
 *   · A hip or valley only has a direction (45°), and pulls far less: it follows its corners, and settles what the
 *     edges leave open — where along its ridge a ridge's end is.
 */
export function squareUp(input: EditState, o: SquareOptions = SQUARE_DEFAULTS, axisDeg: number | null = null, pins: EdgePin[] = []): SquareResult {
  const axis = pickAxis(houseAxisDeg(input), axisDeg);
  if (axis === null) return { st: input, axisDeg: null, held: 0, movedM: 0 };
  const p0 = input.pts, pts = p0.map((p) => ({ x: p.x, y: p.y }));
  // the held lines: level ones (edges, ridges, walls) and diagonals (hips, valleys)
  type Line = { a: number; b: number; d: number; nx: number; ny: number; L: number };
  const level: Line[] = [], diagonal: Line[] = [];
  for (const l of input.lines) {
    const a = p0[l.a], b = p0[l.b], L = len(a, b);
    if (L < o.minLenM) continue;
    const d = heldDirection(l.type, angle180(a, b), axis, o, L);
    if (d === null) continue;
    const r = (d * Math.PI) / 180;
    (LEVEL.has(l.type) ? level : diagonal).push({ a: l.a, b: l.b, d, nx: -Math.sin(r), ny: Math.cos(r), L });
  }
  // the pieces of one straight edge: level lines of one direction sharing an end
  const group = level.map((_, k) => k);
  const find = (k: number): number => (group[k] === k ? k : (group[k] = find(group[k])));
  const ends = new Map<number, number[]>();
  level.forEach((l, k) => { for (const i of [l.a, l.b]) ends.set(i, [...(ends.get(i) ?? []), k]); });
  for (const ks of ends.values()) for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) if (apart(level[ks[i]].d, level[ks[j]].d, 180) < 1e-6) group[find(ks[i])] = find(ks[j]);
  // each group's place across its direction: where its pieces were drawn (the longer counting more), or where the photo put it
  const sums = new Map<number, { c: number; w: number; pin: number; pins: number }>();
  level.forEach((l, k) => {
    const g = find(k), s = sums.get(g) ?? { c: 0, w: 0, pin: 0, pins: 0 };
    s.c += l.L * (l.nx * (p0[l.a].x + p0[l.b].x) + l.ny * (p0[l.a].y + p0[l.b].y)) / 2; s.w += l.L;
    for (const pin of pins) {
      if (pin.point !== l.a && pin.point !== l.b) continue;
      // a pin of a line running this way: this line's place is through the pin's own
      if (Math.abs(pin.nx * l.nx + pin.ny * l.ny) > 0.97) { s.pin += l.nx * pin.x + l.ny * pin.y; s.pins++; }
    }
    sums.set(g, s);
  });
  type Place = { nx: number; ny: number; c: number; w: number };
  const places: Place[][] = p0.map(() => []);
  const seen = new Set<string>();
  level.forEach((l, k) => {
    const g = find(k), s = sums.get(g)!;
    const place = { nx: l.nx, ny: l.ny, c: s.pins ? s.pin / s.pins : s.c / s.w, w: s.pins ? PIN : PLACE };
    for (const i of [l.a, l.b]) { const key = `${i}:${g}`; if (!seen.has(key)) { seen.add(key); places[i].push(place); } }
  });
  type Lean = { other: number; nx: number; ny: number; w: number };
  const leans: Lean[][] = p0.map(() => []);
  for (const l of diagonal) {
    const w = Math.min(6, Math.max(0.5, l.L)) * DIAGONAL_SHARE;
    leans[l.a].push({ other: l.b, nx: l.nx, ny: l.ny, w });
    leans[l.b].push({ other: l.a, nx: l.nx, ny: l.ny, w });
  }
  // a corner stays near where it was drawn: this little pull settles only what its lines leave open
  const PULL = 0.12;
  for (let round = 0; round < 400; round++) {
    let shift = 0;
    for (let i = 0; i < pts.length; i++) {
      if (!places[i].length && !leans[i].length) continue;
      // least squares for this corner: on each of its lines' places, on each hip's 45° through its other end, near where it was drawn
      let a11 = PULL, a12 = 0, a22 = PULL, b1 = PULL * p0[i].x, b2 = PULL * p0[i].y;
      for (const h of places[i]) {
        a11 += h.w * h.nx * h.nx; a12 += h.w * h.nx * h.ny; a22 += h.w * h.ny * h.ny;
        b1 += h.w * h.nx * h.c; b2 += h.w * h.ny * h.c;
      }
      for (const h of leans[i]) {
        const q = pts[h.other], k = h.nx * q.x + h.ny * q.y;
        a11 += h.w * h.nx * h.nx; a12 += h.w * h.nx * h.ny; a22 += h.w * h.ny * h.ny;
        b1 += h.w * h.nx * k; b2 += h.w * h.ny * k;
      }
      const det = a11 * a22 - a12 * a12;
      if (Math.abs(det) < 1e-12) continue;
      const x = (b1 * a22 - b2 * a12) / det, y = (a11 * b2 - a12 * b1) / det;
      shift = Math.max(shift, Math.hypot(x - pts[i].x, y - pts[i].y));
      pts[i] = { x, y };
    }
    if (shift < 2e-5) break;
  }
  let movedM = 0;
  for (let i = 0; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - p0[i].x, pts[i].y - p0[i].y);
    if (d > o.maxMoveM) pts[i] = { x: p0[i].x + ((pts[i].x - p0[i].x) * o.maxMoveM) / d, y: p0[i].y + ((pts[i].y - p0[i].y) * o.maxMoveM) / d };
    movedM = Math.max(movedM, Math.min(d, o.maxMoveM));
  }
  return { st: { pts, lines: input.lines }, axisDeg: axis, held: level.length + diagonal.length, movedM };
}

/**
 * A point where one straight line was only drawn in two pieces — two lines of the same kind meeting there in one
 * straight line (within `tolDeg`), and nothing else — taken out, the two pieces made one line.
 */
export function mergeStraight(input: EditState, tolDeg = 1.5): { st: EditState; merged: number } {
  let st = input, merged = 0;
  for (let guard = 0; guard < 500; guard++) {
    const deg = new Map<number, number[]>();
    st.lines.forEach((l, k) => { for (const i of [l.a, l.b]) deg.set(i, [...(deg.get(i) ?? []), k]); });
    let done = true;
    for (const [i, ks] of deg) {
      if (ks.length !== 2) continue;
      const [l1, l2] = [st.lines[ks[0]], st.lines[ks[1]]];
      if (l1.type !== l2.type || !!l1.eave !== !!l2.eave) continue;
      const o1 = l1.a === i ? l1.b : l1.a, o2 = l2.a === i ? l2.b : l2.a;
      if (o1 === o2) continue;
      const p = st.pts[i], a = st.pts[o1], b = st.pts[o2];
      // straight on through the point: the two pieces point opposite ways from it
      const turn = apart(angle180(p, a), angle180(p, b), 180);
      const through = (a.x - p.x) * (b.x - p.x) + (a.y - p.y) * (b.y - p.y) < 0;
      if (!through || turn > tolDeg) continue;
      const lines = st.lines.filter((_, k) => k !== ks[0] && k !== ks[1]);
      if (!lines.some((l) => (l.a === o1 && l.b === o2) || (l.a === o2 && l.b === o1))) lines.push({ ...l1, a: o1, b: o2 });
      st = { pts: st.pts, lines };
      merged++;
      done = false;
      break;
    }
    if (done) break;
  }
  return { st: merged ? compact(st) : st, merged };
}

/**
 * Two lines leaving one corner almost on top of each other (under `tolDeg` apart, the shorter one's far end within
 * `nearM` of the longer): a thin scrap between them, and one stretch drawn twice. The longer line starts where the
 * shorter one ends — an eave's short return and the flashing line that carries on from it, as a person draws them.
 */
export function splitOverlaps(input: EditState, tolDeg = 12, nearM = 0.7): { st: EditState; split: number } {
  let st = input, split = 0;
  for (let guard = 0; guard < 200; guard++) {
    const touching = new Map<number, number[]>();
    st.lines.forEach((l, k) => { for (const i of [l.a, l.b]) touching.set(i, [...(touching.get(i) ?? []), k]); });
    let change: { long: number; p: number; s: number } | null = null;
    find: for (const [p, ks] of touching) {
      for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) {
        const far = (k: number) => (st.lines[k].a === p ? st.lines[k].b : st.lines[k].a);
        const o = st.pts[p], a = st.pts[far(ks[i])], b = st.pts[far(ks[j])];
        const la = len(o, a), lb = len(o, b);
        if (la < 1e-6 || lb < 1e-6 || far(ks[i]) === far(ks[j])) continue;
        const cos = ((a.x - o.x) * (b.x - o.x) + (a.y - o.y) * (b.y - o.y)) / (la * lb);
        if (cos < Math.cos((tolDeg * Math.PI) / 180)) continue;
        const [short, long] = la <= lb ? [ks[i], ks[j]] : [ks[j], ks[i]];
        const sp = st.pts[far(short)], lp = st.pts[far(long)], L = len(o, lp);
        // the shorter one's far end against the longer line
        const off = Math.abs((lp.x - o.x) * (sp.y - o.y) - (lp.y - o.y) * (sp.x - o.x)) / L;
        if (off > nearM || len(o, sp) > L - 0.3) continue;
        change = { long, p, s: far(short) };
        break find;
      }
    }
    if (!change) break;
    const { long, p, s: at } = change;
    const lines = st.lines
      .map((l, k) => (k !== long ? l : l.a === p ? { ...l, a: at } : { ...l, b: at }))
      .filter((l, k, all) => l.a !== l.b && all.findIndex((m) => (m.a === l.a && m.b === l.b) || (m.a === l.b && m.b === l.a)) === k);
    st = { pts: st.pts, lines };
    split++;
  }
  return { st: split ? compact(st) : st, split };
}

const DIAGONAL = (t: FacetEdgeType) => t === "HIP" || t === "VALLEY";

/**
 * No sliver triangles (owner, 2026-11-17: "triangles are bad"). A hip or valley drawn to end a short step away from a
 * corner — on the wall or edge line a little before its end — leaves a thin three-cornered scrap between itself, that
 * short piece and the corner. It ends AT the corner: the short piece goes, the line it was part of runs on whole.
 *   · the hip or valley's end has only that short piece besides it (shorter than `maxM`), or
 *   · it sits on a line running straight through, less than `maxM` from that line's end;
 *   · and the scrap is thin: seen from the hip or valley's other end, the corner is under `thinDeg` away from where
 *     the line was drawn to (a valley dying into an eave a few feet from the corner is a real face, and stays).
 * A jog of the edge is not touched: its corners carry edge lines, not a lone hip.
 */
export function collapseSlivers(input: EditState, maxM = 2.2, thinDeg = 15): { st: EditState; collapsed: number } {
  const thin = (st: EditState, from: number, p: number, c: number) => {
    const f = st.pts[from], a = st.pts[p], b = st.pts[c];
    const d = Math.abs(Math.atan2(a.y - f.y, a.x - f.x) - Math.atan2(b.y - f.y, b.x - f.x)) % (2 * Math.PI);
    return (Math.min(d, 2 * Math.PI - d) * 180) / Math.PI <= thinDeg;
  };
  let st = input, collapsed = 0;
  for (let guard = 0; guard < 200; guard++) {
    const touching = new Map<number, number[]>();
    st.lines.forEach((l, k) => { for (const i of [l.a, l.b]) touching.set(i, [...(touching.get(i) ?? []), k]); });
    let change: { p: number; c: number; drop: number; whole?: { keep: number; q: number } } | null = null;
    for (const [p, ks] of touching) {
      const diag = ks.filter((k) => DIAGONAL(st.lines[k].type)), rest = ks.filter((k) => !DIAGONAL(st.lines[k].type));
      if (diag.length !== 1) continue;
      const far = (k: number) => (st.lines[k].a === p ? st.lines[k].b : st.lines[k].a);
      const L = (k: number) => len(st.pts[p], st.pts[far(k)]);
      if (rest.length === 1 && L(rest[0]) < maxM && far(rest[0]) !== far(diag[0]) && thin(st, far(diag[0]), p, far(rest[0]))) { change = { p, c: far(rest[0]), drop: rest[0] }; break; }
      if (rest.length === 2) {
        const [k1, k2] = rest, a = st.pts[far(k1)], b = st.pts[far(k2)], o = st.pts[p];
        const through = (a.x - o.x) * (b.x - o.x) + (a.y - o.y) * (b.y - o.y) < 0 && apart(angle180(o, a), angle180(o, b), 180) <= 12;
        if (!through) continue;
        const short = L(k1) <= L(k2) ? k1 : k2, long = short === k1 ? k2 : k1;
        if (L(short) < maxM && far(short) !== far(diag[0]) && thin(st, far(diag[0]), p, far(short))) { change = { p, c: far(short), drop: short, whole: { keep: long, q: far(long) } }; break; }
      }
    }
    if (!change) break;
    const { p, c, drop, whole } = change;
    const lines = st.lines.flatMap((l, k) => {
      if (k === drop) return [];
      if (whole && k === whole.keep) return [{ ...l, a: whole.q, b: c }];
      // the hip or valley now ends at the corner
      return [l.a === p ? { ...l, a: c } : l.b === p ? { ...l, b: c } : l];
    }).filter((l, k, all) => l.a !== l.b && all.findIndex((m) => (m.a === l.a && m.b === l.b) || (m.a === l.b && m.b === l.a)) === k);
    st = { pts: st.pts, lines };
    collapsed++;
  }
  return { st: collapsed ? compact(st) : st, collapsed };
}

/**
 * A lower roof's hip dies into the higher roof's wall where its 45° takes it — not at the nearest corner (owner,
 * 2026-11-17: "logic corrections if don't see"). A hip drawn from a free outer corner (eaves or rakes, no flashing) to
 * a corner of flashing lines, but leaning off the house's diagonal by more than `offDeg`: it is run at exactly 45°
 * from its outer corner, and ends where that meets one of the flashing lines at the other corner (within `maxM` of
 * it) — the flashing line gets a point there. Nothing is changed when 45° meets none of them.
 */
export function slideHips(input: EditState, axisDeg: number | null, offDeg = 2.5, maxM = 3.2): { st: EditState; slid: number } {
  const axis = pickAxis(houseAxisDeg(input), axisDeg);
  if (axis === null) return { st: input, slid: 0 };
  let st = input, slid = 0;
  for (let guard = 0; guard < 40; guard++) {
    const touching = new Map<number, number[]>();
    st.lines.forEach((l, k) => { for (const i of [l.a, l.b]) touching.set(i, [...(touching.get(i) ?? []), k]); });
    const flashing = (k: number) => st.lines[k].type === "WALL" || st.lines[k].type === "STEP";
    const edge = (k: number) => st.lines[k].type === "EAVE" || st.lines[k].type === "RAKE";
    let change: { hip: number; from: number; old: number; line: number; at: EditPoint } | null = null;
    for (let h = 0; h < st.lines.length && !change; h++) {
      if (st.lines[h].type !== "HIP") continue;
      for (const [from, to] of [[st.lines[h].a, st.lines[h].b], [st.lines[h].b, st.lines[h].a]]) {
        const fk = (touching.get(from) ?? []).filter((k) => k !== h), tk = (touching.get(to) ?? []).filter((k) => k !== h);
        if (!fk.some(edge) || fk.some(flashing) || !tk.some(flashing)) continue;
        const p = st.pts[from], q = st.pts[to], deg = (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
        // the house's diagonal nearest the way the hip was drawn
        let best = 0, bd = Infinity;
        for (let k = 0; k < 4; k++) { const d = axis + 45 + k * 90, off = apart(deg, d, 360); if (off < bd) { bd = off; best = d; } }
        if (bd <= offDeg || bd > 16) continue;
        const r = (best * Math.PI) / 180, dx = Math.cos(r), dy = Math.sin(r);
        let hit: { line: number; at: EditPoint; d: number } | null = null;
        for (const k of tk.filter(flashing)) {
          const o = st.lines[k].a === to ? st.lines[k].b : st.lines[k].a, e = st.pts[o];
          const ex = e.x - q.x, ey = e.y - q.y, den = dx * ey - dy * ex;
          if (Math.abs(den) < 1e-9) continue;
          // p + u·(dx, dy) = q + v·(e − q)
          const u = ((q.x - p.x) * ey - (q.y - p.y) * ex) / den, v = ((q.x - p.x) * dy - (q.y - p.y) * dx) / den;
          const d = v * Math.hypot(ex, ey);
          if (u <= 0 || v <= 0.02 || v >= 0.98 || d > maxM || d < 0.3) continue;
          if (!hit || d < hit.d) hit = { line: k, at: { x: q.x + v * ex, y: q.y + v * ey }, d };
        }
        if (hit) { change = { hip: h, from, old: to, line: hit.line, at: hit.at }; break; }
      }
    }
    if (!change) break;
    // the flashing line cut at the place, the hip ended there
    const cut = st.lines[change.line], k = st.pts.length;
    const lines = st.lines.flatMap((l, i) => {
      if (i === change!.line) return [{ ...cut, b: k }, { ...cut, a: k }];
      if (i === change!.hip) return [l.a === change!.old ? { ...l, a: k } : { ...l, b: k }];
      return [l];
    });
    st = { pts: [...st.pts, change.at], lines };
    slid++;
  }
  return { st, slid };
}

/**
 * Where two ridges meet in an L, one valley goes in to the inside corner and ONE hip out to the outside corner,
 * opposite the valley. A second hip drawn from the same point is taken out (the one pointing least away from the
 * valley).
 */
export function dropExtraHips(input: EditState): { st: EditState; dropped: number } {
  const touching = new Map<number, number[]>();
  input.lines.forEach((l, k) => { for (const i of [l.a, l.b]) touching.set(i, [...(touching.get(i) ?? []), k]); });
  const gone = new Set<number>();
  for (const [p, ks] of touching) {
    const kind = (t: FacetEdgeType) => ks.filter((k) => input.lines[k].type === t);
    const hips = kind("HIP"), valleys = kind("VALLEY"), ridges = kind("RIDGE");
    if (hips.length < 2 || valleys.length !== 1 || ridges.length < 2) continue;
    const far = (k: number) => input.pts[input.lines[k].a === p ? input.lines[k].b : input.lines[k].a];
    const o = input.pts[p], v = far(valleys[0]);
    const va = Math.atan2(v.y - o.y, v.x - o.x);
    // how far each hip points away from the valley (180° = straight opposite)
    const away = (k: number) => { const q = far(k), d = Math.abs(Math.atan2(q.y - o.y, q.x - o.x) - va) % (2 * Math.PI); return Math.min(d, 2 * Math.PI - d); };
    const keep = hips.reduce((b, k) => (away(k) > away(b) ? k : b));
    for (const k of hips) if (k !== keep) gone.add(k);
  }
  if (!gone.size) return { st: input, dropped: 0 };
  return { st: compact({ pts: input.pts, lines: input.lines.filter((_, k) => !gone.has(k)) }), dropped: gone.size };
}

export interface LogicProblem {
  kind: "loose" | "open" | "cross";
  /** the point (loose, open), or the two lines that cross */
  point?: number;
  lines?: [number, number];
}

/**
 * What a roof drawing cannot have, found by rule: a line that ends in mid-air (its end touches no other line), an
 * outer edge that is not closed (a point with a single eave or rake and no wall line carrying the edge on), two lines
 * that cross without a shared point.
 */
export function logicProblems(st: EditState): LogicProblem[] {
  const out: LogicProblem[] = [];
  const touching = new Map<number, number[]>();
  st.lines.forEach((l, k) => { for (const i of [l.a, l.b]) touching.set(i, [...(touching.get(i) ?? []), k]); });
  for (const [i, ks] of touching) {
    if (ks.length === 1) { out.push({ kind: "loose", point: i }); continue; }
    const edges = ks.filter((k) => st.lines[k].type === "EAVE" || st.lines[k].type === "RAKE").length;
    const walls = ks.filter((k) => st.lines[k].type === "STEP" || st.lines[k].type === "WALL").length;
    if (edges === 1 && walls === 0) out.push({ kind: "open", point: i });
  }
  for (let i = 0; i < st.lines.length; i++) for (let j = i + 1; j < st.lines.length; j++) {
    const p = st.lines[i], q = st.lines[j];
    if (p.a === q.a || p.a === q.b || p.b === q.a || p.b === q.b) continue;
    const a = st.pts[p.a], b = st.pts[p.b], c = st.pts[q.a], d = st.pts[q.b];
    const den = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
    if (Math.abs(den) < 1e-9) continue;
    const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / den, u = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / den;
    // well inside both (a line touching another at its very end is a join, not a crossing)
    const ea = 0.15 / (len(a, b) || 1), ec = 0.15 / (len(c, d) || 1);
    if (t > ea && t < 1 - ea && u > ec && u < 1 - ec) out.push({ kind: "cross", lines: [i, j] });
  }
  return out;
}
