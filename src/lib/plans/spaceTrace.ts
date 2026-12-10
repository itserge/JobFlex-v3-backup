// A SPACE MEASURED OFF THE DRAWING ITSELF (owner, 2026-12-09: "extract the size and perimeter of closets from the
// plan and draw each separately with its sizes — make it smart"). A floor plan writes no dimension string for most
// closets (the strings run wall to wall across the house), so a size "read" for one is a neighbour's string picked
// up by mistake. What the sheet does carry is the drawing at a stated scale: this module finds the walls in a
// picture of a part of the sheet, closes the door and window openings between their ends, and hands back every
// enclosed space as a cell — the closet among them — with its outline in feet. Pure and browser-safe: numbers in,
// numbers out; the picture comes from lib/plans/pdfClient, the choice of which cell is the closet from the reader.
//
//   1. ink           the dark pixels
//   2. wall strokes  the heavy lines only (a plan's walls are drawn in its heaviest pen; dimension lines, door
//                    swings, stair treads, fixtures and lettering are lighter and drop out)
//   3. solid walls   the two faces of a wall joined into one bar; door leaves (thinner than any wall) taken out
//   4. openings      from every wall END, a line along the wall to the next wall it meets: a doorway, a cased
//                    opening or a window — closed with that line
//   5. cells         what the walls and those lines enclose
//   6. outline       a cell's edge as a polygon in feet: each wall's length, the openings, the area, the perimeter

export type Gray = { w: number; h: number; px: Uint8Array | Uint8ClampedArray };

export type Opening = {
  /** Its two ends, in the picture's pixels. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  lengthPx: number;
  /** Half the thickness of the wall it is in, px (the opening is plugged that thick). */
  halfPx: number;
};

export type Cell = {
  id: number;
  areaPx: number;
  /** x0, y0, x1, y1 — inclusive pixel box. */
  box: [number, number, number, number];
  /** The point deepest inside (where a number can be written). */
  at: [number, number];
  /** How far that point is from the nearest wall, px. */
  depthPx: number;
  /** Runs off the picture: not a whole space. */
  open: boolean;
};

export type Trace = {
  w: number;
  h: number;
  pxPerFt: number;
  /** 0 = wall or opening line; otherwise the cell's id. */
  labels: Int32Array;
  cells: Cell[];
  /** The heavy strokes that are walls (1) — the faces a space is measured to. */
  wall: Uint8Array;
  /** The wall pixels that are a pen's line, not a fill (1): a face line has a middle to measure to. */
  line: Uint8Array;
  /** The lines that close openings (1). */
  closed: Uint8Array;
  openings: Opening[];
  /** Half the width of a wall's face line, px: a space reaches to the middle of that line. */
  halfLinePx: number;
  /** Asked for with `debug`: the solid walls, their thinned lines and what became of every wall end. */
  debug?: { solid: Uint8Array; skel: Uint8Array; ends: Array<{ x: number; y: number; dx: number; dy: number; thick: number; note: string }> };
};

const INF = 1e20;

/** Distance from every pixel to the nearest pixel that is ON (0 on those). Exact (Felzenszwalb & Huttenlocher). */
export function distanceTo(on: Uint8Array, w: number, h: number): Float32Array {
  const n = Math.max(w, h);
  const f = new Float64Array(n);
  const d = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  const sq = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) sq[i] = on[i] ? 0 : INF;
  const pass = (len: number) => {
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
    }
  };
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = sq[y * w + x];
    pass(h);
    for (let y = 0; y < h; y++) sq[y * w + x] = d[y];
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = sq[y * w + x];
    pass(w);
    for (let x = 0; x < w; x++) out[y * w + x] = Math.sqrt(d[x]);
  }
  return out;
}

const invert = (m: Uint8Array) => {
  const o = new Uint8Array(m.length);
  for (let i = 0; i < m.length; i++) o[i] = m[i] ? 0 : 1;
  return o;
};

/** Every pixel within r of the mask. */
export function grow(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const d = distanceTo(m, w, h);
  const o = new Uint8Array(m.length);
  for (let i = 0; i < m.length; i++) o[i] = d[i] <= r ? 1 : 0;
  return o;
}

/** The mask without its outer r (the picture's edge counts as outside). */
export function shrink(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const inv = invert(m);
  // The frame is outside: a stroke that runs off the picture is eaten from there too.
  for (let x = 0; x < w; x++) inv[x] = inv[(h - 1) * w + x] = 1;
  for (let y = 0; y < h; y++) inv[y * w] = inv[y * w + w - 1] = 1;
  const d = distanceTo(inv, w, h);
  const o = new Uint8Array(m.length);
  for (let i = 0; i < m.length; i++) o[i] = m[i] && d[i] > r ? 1 : 0;
  return o;
}

/** The paper's own tone: the commonest bright value (white on a CAD export, a grey on a scan). */
function paperTone(g: Gray): number {
  const hist = new Uint32Array(256);
  const step = Math.max(1, Math.floor((g.w * g.h) / 200_000));
  for (let i = 0; i < g.w * g.h; i += step) hist[g.px[i]]++;
  let best = 255;
  for (let v = 160; v < 256; v++) if (hist[v] > hist[best]) best = v;
  return best;
}

/**
 * Which strokes are heavy enough to be walls. A plan's walls are cut lines, drawn in its heavy pens — and in more
 * than one (the outside walls heavier than the partitions), so "the heaviest pen" loses half the walls. What holds
 * from office to office is the paper: a cut line is 0.4 mm or heavier, and fixtures, door leaves, dimension lines
 * and lettering are lighter. With the sheet's size known (`pxPerInch`), strokes from that width up are walls; when
 * the drawing has next to nothing that heavy (walls drawn light), or the size is not known (a photo), the heaviest
 * pen that draws a real share of the lines is the wall pen and the next pen under it is not.
 * `eat`: how much to take off every stroke so only wall strokes are left standing; `wallPx`: the usual wall LINE's
 * width; `penMax`: wider than this is a fill, not a line.
 */
export function strokeWidths(ink: Uint8Array, w: number, h: number, pxPerInch?: number): { hist: number[]; wallPx: number; eat: number; penMax: number } {
  const inside = distanceTo(invert(ink), w, h);
  // A stroke's half-width shows on its ridge: the pixels no neighbour is deeper than.
  const hist = new Array<number>(24).fill(0);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = inside[i];
      if (v < 1) continue;
      if (v >= inside[i - 1] && v >= inside[i + 1] && v >= inside[i - w] && v >= inside[i + w]) hist[Math.min(23, Math.round(2 * v - 1))]++;
    }
  }
  const above = (k0: number) => {
    let n = 0;
    for (let k = k0; k < 24; k++) n += hist[k];
    return n;
  };
  // A pen is a pen: 1.2 mm at the very heaviest. A wall drawn SOLID is as "wide" as the wall is thick, and that is
  // not a line's width — the space beside it ends at the solid's own edge, with no half line to add.
  const penMax = Math.min(23, Math.max(4, Math.round(pxPerInch ? 0.048 * pxPerInch : 12)));
  const commonest = (k0: number) => {
    let best = k0;
    for (let k = k0; k <= penMax; k++) if (hist[k] > hist[best]) best = k;
    return best;
  };
  const cut = pxPerInch ? Math.max(3, 0.0165 * pxPerInch) : 0;
  if (cut && above(Math.round(cut)) >= Math.max(60, above(2) * 0.08)) {
    return { hist, wallPx: commonest(Math.min(penMax, Math.round(cut))), eat: (cut - 1) / 2 + 0.4, penMax };
  }
  let busiest = 0;
  for (let k = 2; k < 24; k++) busiest = Math.max(busiest, hist[k]);
  let wallPx = 3;
  for (let k = 23; k >= 2; k--) {
    if (hist[k] >= Math.max(40, busiest * 0.2)) {
      wallPx = k;
      break;
    }
  }
  let lower = 1;
  for (let k = wallPx - 2; k >= 2; k--) {
    if (hist[k] >= Math.max(40, busiest * 0.2)) {
      lower = k;
      break;
    }
  }
  return { hist, wallPx: Math.min(wallPx, penMax), eat: (Math.min(lower, penMax) + 1) / 2 + 0.3, penMax };
}

/** Zhang–Suen thinning: the mask down to lines one pixel wide. The frame is cleared first. */
export function thin(mask: Uint8Array, w: number, h: number): Uint8Array {
  const m = mask.slice();
  for (let x = 0; x < w; x++) m[x] = m[(h - 1) * w + x] = 0;
  for (let y = 0; y < h; y++) m[y * w] = m[y * w + w - 1] = 0;
  const kill: number[] = [];
  let changed = true;
  while (changed) {
    changed = false;
    for (let step = 0; step < 2; step++) {
      kill.length = 0;
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          if (!m[i]) continue;
          const p2 = m[i - w], p3 = m[i - w + 1], p4 = m[i + 1], p5 = m[i + w + 1], p6 = m[i + w], p7 = m[i + w - 1], p8 = m[i - 1], p9 = m[i - w - 1];
          const b = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (b < 2 || b > 6) continue;
          const a = (!p2 && p3 ? 1 : 0) + (!p3 && p4 ? 1 : 0) + (!p4 && p5 ? 1 : 0) + (!p5 && p6 ? 1 : 0) + (!p6 && p7 ? 1 : 0) + (!p7 && p8 ? 1 : 0) + (!p8 && p9 ? 1 : 0) + (!p9 && p2 ? 1 : 0);
          if (a !== 1) continue;
          if (step === 0 ? p2 * p4 * p6 === 0 && p4 * p6 * p8 === 0 : p2 * p4 * p8 === 0 && p2 * p6 * p8 === 0) kill.push(i);
        }
      }
      if (kill.length) changed = true;
      for (const i of kill) m[i] = 0;
    }
  }
  return m;
}

const N8 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const;

type WallEnd = {
  /** The middle of the wall just behind its end. */
  x: number;
  y: number;
  /** The way the wall runs out of its end, from the longest straight line inside it. */
  dx: number;
  dy: number;
  /** The very end of the thinned wall, and the way its last stretch points (it follows a short return a wall ends in). */
  tipX: number;
  tipY: number;
  tdx: number;
  tdy: number;
  thick: number;
  /**
   * The ways the opening at this end may run, likeliest first. Neither reading is always right: the last stretch of
   * the thinned wall is right for a short return and leans at a stub by a corner; the longest line inside the wall
   * is right for a wall of any length and wrong for a return shorter than its wall is thick.
   */
  ways: Array<[number, number]>;
};

/** Where the walls stop: the free ends of the thinned walls, each with the way its wall runs and how thick it is. */
/** How many separate runs of line leave a pixel of a thinned mask: 1 at a free end, 2 along a line, 3 or more at a fork. */
function crossing(m: Uint8Array, w: number, x: number, y: number): number {
  const i = y * w + x;
  const ring = [m[i - w], m[i - w + 1], m[i + 1], m[i + w + 1], m[i + w], m[i + w - 1], m[i - 1], m[i - w - 1]];
  let n = 0;
  for (let k = 0; k < 8; k++) if (!ring[k] && ring[(k + 1) % 8]) n++;
  return n;
}

/** Along a thinned line from its free end, to the first fork (or `max` steps). */
function walk(m: Uint8Array, w: number, h: number, x: number, y: number, max: number): { path: Array<[number, number]>; fork: boolean } {
  const path: Array<[number, number]> = [[x, y]];
  let cx = x;
  let cy = y;
  for (let step = 0; step < max; step++) {
    let nx = -1;
    let ny = -1;
    for (const [dx, dy] of N8) {
      const ax = cx + dx;
      const ay = cy + dy;
      if (ax < 1 || ay < 1 || ax >= w - 1 || ay >= h - 1 || !m[ay * w + ax]) continue;
      // Not back the way it came (the last few pixels: a line on the slant steps side to side).
      let back = false;
      for (let k = path.length - 1; k >= Math.max(0, path.length - 4); k--) if (path[k][0] === ax && path[k][1] === ay) back = true;
      if (back) continue;
      if (nx < 0 || Math.abs(dx) + Math.abs(dy) === 1) {
        nx = ax;
        ny = ay;
      }
    }
    if (nx < 0) return { path, fork: false };
    cx = nx;
    cy = ny;
    path.push([cx, cy]);
    if (crossing(m, w, cx, cy) >= 3) return { path, fork: true };
  }
  return { path, fork: false };
}

/**
 * A thinned wall's twigs taken off: at its end a thinned bar often forks to the two corners of the end, and at a
 * corner it throws a burr. A twig is a branch from a free end to a fork that is shorter than the wall is thick there.
 * With a fork's twigs gone, the fork itself is the wall's end.
 */
function prune(skel: Uint8Array, solidDepth: Float32Array, w: number, h: number): Uint8Array {
  const m = skel.slice();
  for (let pass = 0; pass < 2; pass++) {
    const gone: number[] = [];
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        if (!m[y * w + x] || crossing(m, w, x, y) !== 1) continue;
        const { path, fork } = walk(m, w, h, x, y, 140);
        if (!fork) continue;
        const at = path[path.length - 1];
        if (path.length - 1 < Math.max(3, 2 * solidDepth[at[1] * w + at[0]] * 0.9)) for (const q of path.slice(0, -1)) gone.push(q[1] * w + q[0]);
      }
    }
    if (!gone.length) break;
    for (const i of gone) m[i] = 0;
  }
  return m;
}

/** How far a straight line from a point stays inside the mask, px. */
function runInside(m: Uint8Array, w: number, h: number, x0: number, y0: number, dx: number, dy: number, max: number): number {
  let x = x0;
  let y = y0;
  let n = 0;
  while (n < max) {
    x += dx;
    y += dy;
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= w || iy >= h || !m[iy * w + ix]) break;
    n++;
  }
  return n;
}

function wallEnds(skel: Uint8Array, solid: Uint8Array, solidDepth: Float32Array, w: number, h: number, minThick: number, maxRun: number): WallEnd[] {
  const ends: WallEnd[] = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      if (!skel[y * w + x] || crossing(skel, w, x, y) !== 1) continue;
      // Back along the wall from its end.
      const { path } = walk(skel, w, h, x, y, 220);
      // How thick the wall is, a little way back from its end (the end itself tapers; farther back it may meet a
      // corner, where the walls are deeper than either is thick).
      const depths = path.slice(0, 48).map((q) => solidDepth[q[1] * w + q[0]]).sort((m, n) => m - n);
      const thick = 2 * depths[Math.floor(depths.length * 0.7)];
      if (thick < minThick) continue;
      // A wall the picture's own edge cuts off has not ended.
      const edge = thick + 6;
      if (x < edge || y < edge || x >= w - edge || y >= h - edge) continue;
      if (path.length < Math.max(4, thick * 0.6)) continue;
      // The middle of the wall just behind its end: the deepest point of the first stretch.
      let mid = path[0];
      for (const q of path.slice(0, Math.max(4, Math.round(thick * 1.2)))) if (solidDepth[q[1] * w + q[0]] > solidDepth[mid[1] * w + mid[0]]) mid = q;
      // The way the wall runs: walls are straight, so from that point the longest straight line that stays inside
      // the wall lies along it, away from the end. (The thinned line itself bends to a corner at an end, and at a
      // short stub it is no guide at all.) Square and 45° first: nearly every wall runs on one of them.
      // Measured only a few thicknesses far: beyond that a ray may have turned into another wall it met.
      const reach = Math.min(maxRun, thick * 3);
      const run = (deg: number) => runInside(solid, w, h, mid[0], mid[1], Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180), reach);
      let bestDeg = 0;
      let bestRun = -1;
      for (let deg = 0; deg < 360; deg += 3) {
        const r = run(deg);
        if (r > bestRun) {
          bestRun = r;
          bestDeg = deg;
        }
      }
      for (let deg = bestDeg - 2.5; deg <= bestDeg + 2.5; deg += 0.5) {
        const r = run(deg);
        if (r > bestRun) {
          bestRun = r;
          bestDeg = deg;
        }
      }
      // Runs that reach as far tie: take the middle of the tie (a bar's own line), and square or 45° when one of
      // those is as good.
      const tied: number[] = [];
      for (let deg = bestDeg - 30; deg <= bestDeg + 30; deg += 1) if (run(deg) >= bestRun * 0.97) tied.push(deg);
      if (tied.length) bestDeg = (tied[0] + tied[tied.length - 1]) / 2;
      let squareDeg = 0;
      let squareRun = -1;
      for (let deg = 0; deg < 360; deg += 45) {
        const r = run(deg);
        if (r > squareRun) {
          squareRun = r;
          squareDeg = deg;
        }
      }
      if (squareRun >= bestRun * 0.97) {
        bestRun = squareRun;
        bestDeg = squareDeg;
      } else if (bestRun < reach * 0.98) {
        // A piece too short to show its line (a post, a stub): square or on the 45 when it is within 20° of one.
        const near = Math.round(bestDeg / 45) * 45;
        if (Math.abs(bestDeg - near) <= 20) bestDeg = near;
      }
      // Not a bar at all (a column, a blot): no direction to speak of.
      if (bestRun < thick * 1.2) continue;
      // Out of the end: the other way.
      const dx = -Math.cos((bestDeg * Math.PI) / 180);
      const dy = -Math.sin((bestDeg * Math.PI) / 180);
      // The end must be an end: the wall stops within about its own thickness that way.
      if (runInside(solid, w, h, mid[0], mid[1], dx, dy, maxRun) > thick * 2.2 + 6) continue;
      const back = path[Math.min(path.length - 1, Math.max(6, Math.round(thick)))];
      const tl = Math.hypot(x - back[0], y - back[1]) || 1;
      const tdx = (x - back[0]) / tl;
      const tdy = (y - back[1]) / tl;
      // The wall's own line is the way, unless the tip points well off it (more than 60°): then the wall ends in a
      // short return, and the return's way comes first — squared up when it is within 20° of square or the 45. (A
      // tip that only leans off the wall's line is a thinned bar bending to a corner of its end.)
      const ways: Array<[number, number]> = [];
      if (tdx * dx + tdy * dy < 0.5) {
        const tipDeg = (Math.atan2(tdy, tdx) * 180) / Math.PI;
        const snapDeg = Math.round(tipDeg / 45) * 45;
        if (Math.abs(tipDeg - snapDeg) <= 20) ways.push([Math.cos((snapDeg * Math.PI) / 180), Math.sin((snapDeg * Math.PI) / 180)]);
        else ways.push([tdx, tdy]);
      }
      ways.push([dx, dy]);
      // …and the tip's own way last, as it is: a short wall off the square (a jamb wall on a slant) shows its line
      // only there. A ray that way counts only when it meets a wall square-on or lands on the end of one.
      if (!ways.some((q) => q[0] * tdx + q[1] * tdy > 0.9986)) ways.push([tdx, tdy]);
      ends.push({ x: mid[0], y: mid[1], dx, dy, tipX: x, tipY: y, tdx, tdy, thick, ways });
    }
  }
  return ends;
}

/** The small pieces of wall that stand alone: no longer than `maxSide` either way, no thinner than `minSide`. */
function postsOf(solid: Uint8Array, w: number, h: number, minSide: number, maxSide: number): Array<{ x: number; y: number; thick: number }> {
  const seen = new Uint8Array(w * h);
  const out: Array<{ x: number; y: number; thick: number }> = [];
  const stack: number[] = [];
  for (let s = 0; s < w * h; s++) {
    if (!solid[s] || seen[s]) continue;
    let x0 = w, y0 = h, x1 = 0, y1 = 0, sx = 0, sy = 0, n = 0;
    stack.push(s);
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w;
      const y = (i - x) / w;
      n++;
      sx += x;
      sy += y;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x > 0 && solid[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; stack.push(i - 1); }
      if (x < w - 1 && solid[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; stack.push(i + 1); }
      if (y > 0 && solid[i - w] && !seen[i - w]) { seen[i - w] = 1; stack.push(i - w); }
      if (y < h - 1 && solid[i + w] && !seen[i + w]) { seen[i + w] = 1; stack.push(i + w); }
    }
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;
    // Not at the picture's edge (a wall the picture cuts), and filled like a block (not a letter, not an arc).
    if (x0 < 3 || y0 < 3 || x1 > w - 4 || y1 > h - 4) continue;
    if (Math.max(bw, bh) > maxSide || Math.min(bw, bh) < minSide || n < bw * bh * 0.55) continue;
    out.push({ x: Math.round(sx / n), y: Math.round(sy / n), thick: Math.min(bw, bh) });
  }
  return out;
}

/** From a wall's end along its line: out of the wall, across the gap, to the next wall. Null when there is none in reach. */
function castGap(solid: Uint8Array, w: number, h: number, e: WallEnd, ox: number, oy: number, maxGap: number): { ax: number; ay: number; bx: number; by: number; gap: number } | null {
  let x = e.x + ox;
  let y = e.y + oy;
  const at = () => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    return ix < 0 || iy < 0 || ix >= w || iy >= h ? -1 : solid[iy * w + ix];
  };
  let steps = 0;
  // Out of the wall first: its end may be a wall's thickness or two away (a post is entered at its middle).
  const cap = e.thick * 2.6 + 10;
  while (at() === 1) {
    x += e.dx;
    y += e.dy;
    if (++steps > cap) return null;
  }
  if (at() < 0) return null;
  const ax = x;
  const ay = y;
  let gap = 0;
  for (;;) {
    const s = at();
    if (s < 0) return null;
    if (s === 1) break;
    x += e.dx;
    y += e.dy;
    if (++gap > maxGap) return null;
  }
  return { ax, ay, bx: x, by: y, gap };
}

function drawLine(m: Uint8Array, w: number, h: number, x0: number, y0: number, x1: number, y1: number, half: number) {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
  for (let k = 0; k <= n; k++) {
    const x = Math.round(x0 + ((x1 - x0) * k) / n);
    const y = Math.round(y0 + ((y1 - y0) * k) / n);
    for (let dy = -half; dy <= half; dy++) {
      for (let dx = -half; dx <= half; dx++) {
        const ax = x + dx;
        const ay = y + dy;
        if (ax >= 0 && ay >= 0 && ax < w && ay < h) m[ay * w + ax] = 1;
      }
    }
  }
}

export type TraceOptions = {
  /** The drawing's scale in this picture: pixels to a foot. */
  pxPerFt: number;
  /** The picture's sharpness against the paper, pixels to an inch of sheet — known for a PDF, not for a photo. */
  pxPerInch?: number;
  /** Darker than this is ink (0–255). */
  inkBelow?: number;
  /** Keep the working pictures (the checks draw them). */
  debug?: boolean;
  /**
   * Where the sheet's own lettering is, from its text layer, in the picture's pixels: a bold room name or a tag is
   * drawn as heavy as a wall and would be taken for one. Each: its middle, the way it reads, half its length and
   * half its height.
   */
  lettering?: Lettering[];
};

export type Lettering = { cx: number; cy: number; dx: number; dy: number; halfLong: number; halfHigh: number };

/**
 * The spaces of a picture of a floor plan: its walls, the openings between their ends, and every cell they enclose.
 * The picture should show a space whole with a little of what is around it, at 30 or more pixels to the foot.
 */
export function traceSpaces(g: Gray, opts: TraceOptions): Trace {
  const { w, h } = g;
  const ppf = opts.pxPerFt;
  const inkBelow = opts.inkBelow ?? 150;
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) ink[i] = g.px[i] < inkBelow ? 1 : 0;

  // 2 · the heavy strokes: the wall pen's, not the lighter pen's under it.
  const { wallPx, eat, penMax } = strokeWidths(ink, w, h, opts.pxPerInch);
  const core = shrink(ink, w, h, eat);
  const coreNear = distanceTo(core, w, h);
  const wall = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) wall[i] = ink[i] && coreNear[i] <= eat + 1.5 ? 1 : 0;
  // …and the walls drawn as a tone: a rated or a party wall is often a grey or hatched band between two lighter
  // lines. Anything toned (darker than the paper) and wider than a pen can draw is a filled wall.
  const paper = paperTone(g);
  const toned = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) toned[i] = g.px[i] < paper - 30 ? 1 : 0;
  const pen = Math.max(wallPx / 2 + 1.5, 0.07 * ppf);
  const filled = grow(shrink(toned, w, h, pen), w, h, pen);
  // A tone over much of the picture is a floor's finish or a scan's grey, not walls: left out.
  let tonedArea = 0;
  for (let i = 0; i < w * h; i++) if (filled[i] && toned[i]) tonedArea++;
  if (tonedArea <= w * h * 0.3) for (let i = 0; i < w * h; i++) if (filled[i] && toned[i]) wall[i] = 1;

  if (opts.lettering?.length) eraseLettering(wall, w, h, opts.lettering);
  // Which wall pixels are a LINE (a wall's face drawn with the pen) and which a FILL (a wall drawn solid, a toned
  // band): a space reaches to the middle of a face line, and to the very edge of a fill.
  const fat = grow(shrink(wall, w, h, penMax / 2 + 0.6), w, h, penMax / 2 + 1.6);
  const line = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) line[i] = wall[i] && !fat[i] ? 1 : 0;

  // 3 · solid walls: the two faces of a wall (up to about 8½" apart) joined, then anything thinner than a wall
  // (a door leaf, a heavy fixture line) taken out.
  const join = Math.max(4, 0.36 * ppf);
  const joined = shrinkPlain(grow(wall, w, h, join), w, h, join);
  // A small heavy mark that is not a block (a leader's arrowhead, a section mark's triangle) is not a post.
  dropMarks(joined, wall, w, h, 0.9 * ppf);
  const leaf = Math.max(2.5, 0.115 * ppf);
  const solid = grow(shrink(joined, w, h, leaf), w, h, leaf);
  for (let i = 0; i < w * h; i++) if (!joined[i]) solid[i] = 0;

  // 4 · the openings.
  const depth = distanceTo(invert(solid), w, h);
  const skel = prune(thin(solid, w, h), depth, w, h);
  const ends = wallEnds(skel, solid, depth, w, h, 0.24 * ppf, 6 * ppf);
  const closed = new Uint8Array(w * h);
  const openings: Opening[] = [];
  const minGap = 1.15 * ppf;
  const maxGap = 8.6 * ppf;
  const notes: Array<WallEnd & { note: string }> = [];
  const note = (e: WallEnd, text: string) => {
    if (opts.debug) notes.push({ ...e, note: text });
  };
  // An opening is plugged as thick as its wall: the room on either side then ends at its own wall face, straight
  // across the opening. Its width is read between the two end lines of the wall (the heavy strokes), not between
  // the joined walls, which a sill line running on past a window's jamb makes a little long.
  const seal = (x0: number, y0: number, x1: number, y1: number, thick: number): number => {
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    const ux = (x1 - x0) / len;
    const uy = (y1 - y0) / len;
    // The longest clear run along the opening's line, two ways: clear of wall strokes, and clear of the joined
    // walls. A sill line running on past a window's jamb shortens the second; something heavy drawn across the
    // opening (a bypass door's panels with the step between them) shortens the first. Neither runs long, so the
    // longer is the opening. Each end then goes to the middle of the wall's end line — or stays at the edge of
    // a wall drawn solid.
    const longest = (blocked: (i: number) => boolean): [number, number] => {
      let top = 0;
      let at = 0;
      let run = 0;
      for (let q = 0; q <= Math.ceil(len); q++) {
        const ix = Math.round(x0 + ux * q);
        const iy = Math.round(y0 + uy * q);
        run = ix < 0 || iy < 0 || ix >= w || iy >= h || blocked(iy * w + ix) ? 0 : run + 1;
        if (run > top) {
          top = run;
          at = q;
        }
      }
      return [top, at];
    };
    const byStroke = longest((i) => wall[i] === 1);
    const byWall = longest((i) => solid[i] === 1);
    const [best, bestAt] = byWall[0] > byStroke[0] ? byWall : byStroke;
    const toLine = (q: number) => {
      const ix = Math.round(x0 + ux * q);
      const iy = Math.round(y0 + uy * q);
      return ix >= 0 && iy >= 0 && ix < w && iy < h && line[iy * w + ix] ? wallPx / 2 : 0;
    };
    const before = toLine(bestAt - best);
    const gap = best + before + toLine(bestAt + 1);
    const from = bestAt - best + 1 - before;
    const ax = x0 + ux * from;
    const ay = y0 + uy * from;
    const bx = x0 + ux * (from + gap);
    const by = y0 + uy * (from + gap);
    // The same opening found a second way is one opening.
    if (openings.some((o) => Math.hypot((o.x0 + o.x1) / 2 - (ax + bx) / 2, (o.y0 + o.y1) / 2 - (ay + by) / 2) < Math.max(8, thick * 0.9) && Math.abs(o.lengthPx - gap) < Math.max(8, gap * 0.25))) return 0;
    const half = Math.max(1, Math.floor(thick / 2) - 1);
    drawLine(closed, w, h, x0, y0, x1, y1, half);
    // Plugged either way; counted as an opening only when it is one (a ray along a wall's hollow finds a short gap).
    if (gap < minGap * 0.8) return 0;
    openings.push({ x0: ax, y0: ay, x1: bx, y1: by, lengthPx: gap, halfPx: half });
    return gap;
  };
  /**
   * Where a ray lands, measured across the ray: "piece" — a piece of wall no wider than a wall is thick (the end of
   * a wall met head-on, a short return, a post); "near" — on the face of a wall within half a foot of where that
   * wall stops; "face" — on the long face of a wall.
   */
  const landing = (hx: number, hy: number, dx: number, dy: number): "piece" | "near" | "face" => {
    const ox = hx + dx * 3;
    const oy = hy + dy * 3;
    const limit = Math.round(0.85 * ppf);
    const one = runInside(solid, w, h, ox, oy, -dy, dx, limit);
    const other = runInside(solid, w, h, ox, oy, dy, -dx, limit);
    if (one + other + 1 <= 0.75 * ppf) return "piece";
    return Math.min(one, other) <= 0.5 * ppf ? "near" : "face";
  };
  /** A ray and its two companions a little to each side all land at the same distance: the wall is met square-on. */
  const squareOn = (from: WallEnd, reach: number, spread = 0.25): { bx: number; by: number; gap: number } | null => {
    const mid = castGap(solid, w, h, from, 0, 0, reach);
    if (!mid || mid.gap < minGap) return null;
    const off = Math.max(2, from.thick * spread);
    const a = castGap(solid, w, h, from, -from.dy * off, from.dx * off, reach + 8);
    const b = castGap(solid, w, h, from, from.dy * off, -from.dx * off, reach + 8);
    if (!a || !b || Math.abs(a.gap - mid.gap) > 5 || Math.abs(b.gap - mid.gap) > 5) return null;
    return mid;
  };

  // 0 · breaks. A wall that picks up again within less than an opening's width has not ended: text laid over a wall
  // (a dimension, a room's name) hides a little of it on many drawings. The break is filled as wall — for the cells
  // and for every ray after this, which would otherwise take the two sides of the break for the ends of walls.
  const broken = new Set<number>();
  for (let i = 0; i < ends.length; i++) {
    const e = ends[i];
    const first = castGap(solid, w, h, { ...e, dx: e.ways[0][0], dy: e.ways[0][1] }, 0, 0, maxGap);
    if (!first || first.gap >= minGap) continue;
    broken.add(i);
    const half = Math.max(1, Math.floor(e.thick / 2) - 1);
    drawLine(closed, w, h, e.x, e.y, first.bx + e.ways[0][0] * 4, first.by + e.ways[0][1] * 4, half);
    note(e, `gap ${first.gap} px is under an opening's width`);
  }
  for (let i = 0; i < w * h; i++) if (closed[i]) solid[i] = 1;

  // a · end to end. An opening in a wall has a wall end on each side of it, facing each other: a doorway, a cased
  // opening, a window. The two ends are joined where they are — no wall's direction has to be read exactly.
  type Pair = { i: number; j: number; cost: number };
  const pairs: Pair[] = [];
  for (let i = 0; i < ends.length; i++) {
    for (let j = i + 1; j < ends.length; j++) {
      if (broken.has(i) || broken.has(j)) continue;
      const a = ends[i];
      const b = ends[j];
      const len = Math.hypot(b.tipX - a.tipX, b.tipY - a.tipY);
      if (len < minGap * 0.8 || len > maxGap + a.thick + b.thick) continue;
      const ux = (b.tipX - a.tipX) / len;
      const uy = (b.tipY - a.tipY) / len;
      // Each end looks straight at the other (within 20°), by one of its readings: the two walls are one wall with
      // an opening in it. (Ends that merely see each other across a room are not an opening.)
      const fa = Math.max(...a.ways.map((q) => q[0] * ux + q[1] * uy));
      const fb = Math.max(...b.ways.map((q) => -(q[0] * ux + q[1] * uy)));
      if (fa < 0.94 || fb < 0.94) continue;
      // Nothing but air between them: out of the first wall, across, into the second.
      let k = 0;
      const n = Math.ceil(len);
      const on = (q: number) => solid[Math.round(a.tipY + uy * q) * w + Math.round(a.tipX + ux * q)] === 1;
      while (k <= n && on(k)) k++;
      const from = k;
      while (k <= n && !on(k)) k++;
      const to = k;
      // What is left must be the second wall, to its tip.
      let clear = to > from && from <= a.thick * 1.3 + 4 && n - to <= b.thick * 1.3 + 4;
      for (let q = to; clear && q <= n; q++) if (!on(q)) clear = false;
      const gap = to - from;
      if (!clear || gap < minGap || gap > maxGap) continue;
      pairs.push({ i, j, cost: gap * (2.2 - fa - fb) });
    }
  }
  pairs.sort((p, q) => p.cost - q.cost);
  const used = new Set<number>();
  for (const p of pairs) {
    if (used.has(p.i) || used.has(p.j)) continue;
    used.add(p.i);
    used.add(p.j);
    const a = ends[p.i];
    const b = ends[p.j];
    const gap = seal(a.x, a.y, b.x, b.y, Math.min(a.thick, b.thick));
    note(a, `opening ${gap} px, to the end at ${b.tipX},${b.tipY}`);
    note(b, `opening ${gap} px, to the end at ${a.tipX},${a.tipY}`);
  }
  // b · end to wall. A wall end with no end facing it: a jamb against the side of another wall, or against a post.
  // Along the wall's own line to the next wall it meets — met square-on, or on the end of a piece of wall.
  for (let i = 0; i < ends.length; i++) {
    const e = ends[i];
    if (broken.has(i)) continue;
    if (!used.has(i)) {
      let done = false;
      for (const [vx, vy] of e.ways) {
        const from: WallEnd = { ...e, dx: vx, dy: vy };
        const mid = castGap(solid, w, h, from, 0, 0, maxGap);
        if (!mid || mid.gap < minGap) continue;
        if (!squareOn(from, maxGap) && landing(mid.bx, mid.by, vx, vy) !== "piece") continue;
        const gap = seal(e.x, e.y, mid.bx + vx * 4, mid.by + vy * 4, e.thick);
        note(e, `opening ${gap} px, to a wall`);
        done = true;
        break;
      }
      if (!done) note(e, "no wall in reach");
    }
    const way = e.ways[0];
    // c · end to end, side by side. A closet's front is often no wall at all: its side wall simply stops, and the
    // opening runs from that end ACROSS to the end of the other side wall, a short return or a post. From just
    // behind the end, out through each face, square — taken only when it lands on the end of a piece of wall, or
    // by the end of one (a ray like this from any door jamb crosses its room to the far wall's long face, and that
    // is no opening).
    // The face of the end: where the wall's own line leaves the wall.
    const out = runInside(solid, w, h, e.x, e.y, way[0], way[1], e.thick * 2.6 + 10);
    const tipX = e.x + way[0] * out;
    const tipY = e.y + way[1] * out;
    for (const sign of [1, -1]) {
      const sx = -way[1] * sign;
      const sy = way[0] * sign;
      const from: WallEnd = { ...e, x: tipX - way[0] * e.thick * 0.5, y: tipY - way[1] * e.thick * 0.5, dx: sx, dy: sy };
      // (Companions close in: the piece it lands on may be no taller than a short return.)
      const hit = squareOn(from, 6.6 * ppf, 0.12);
      if (!hit || landing(hit.bx, hit.by, sx, sy) === "face") continue;
      const gap = seal(from.x, from.y, hit.bx + sx * 4, hit.by + sy * 4, e.thick);
      if (gap) note(e, `opening ${gap} px, across to the end of another wall`);
    }
  }
  // d · posts. A short piece of wall standing between two openings (the post between a closet's two doors) has no
  // end to speak of. From its middle, square to the sheet: an opening where the ray lands on a piece of wall no
  // wider than a wall is thick.
  for (const post of postsOf(solid, w, h, 0.24 * ppf, 1.3 * ppf)) {
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const from: WallEnd = { x: post.x, y: post.y, dx, dy, tipX: post.x, tipY: post.y, tdx: dx, tdy: dy, thick: post.thick, ways: [[dx, dy]] };
      const hit = squareOn(from, maxGap);
      if (!hit || landing(hit.bx, hit.by, dx, dy) !== "piece") continue;
      const gap = seal(post.x, post.y, hit.bx + dx * 4, hit.by + dy * 4, post.thick);
      if (gap) note(from, `opening ${gap} px, from a post`);
    }
  }

  // 5 · the cells.
  const labels = new Int32Array(w * h);
  const cells: Cell[] = [];
  const freeDepth = (() => {
    const barrier = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) barrier[i] = joined[i] || closed[i] ? 1 : 0;
    return { barrier, d: distanceTo(barrier, w, h) };
  })();
  const stack = new Int32Array(w * h);
  let next = 0;
  for (let start = 0; start < w * h; start++) {
    if (freeDepth.barrier[start] || labels[start]) continue;
    const id = ++next;
    let top = 0;
    stack[top++] = start;
    labels[start] = id;
    let area = 0;
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    let best = start;
    let open = false;
    while (top) {
      const i = stack[--top];
      area++;
      const x = i % w;
      const y = (i - x) / w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) open = true;
      if (freeDepth.d[i] > freeDepth.d[best]) best = i;
      if (x > 0 && !labels[i - 1] && !freeDepth.barrier[i - 1]) { labels[i - 1] = id; stack[top++] = i - 1; }
      if (x < w - 1 && !labels[i + 1] && !freeDepth.barrier[i + 1]) { labels[i + 1] = id; stack[top++] = i + 1; }
      if (y > 0 && !labels[i - w] && !freeDepth.barrier[i - w]) { labels[i - w] = id; stack[top++] = i - w; }
      if (y < h - 1 && !labels[i + w] && !freeDepth.barrier[i + w]) { labels[i + w] = id; stack[top++] = i + w; }
    }
    cells.push({ id, areaPx: area, box: [x0, y0, x1, y1], at: [best % w, Math.floor(best / w)], depthPx: freeDepth.d[best], open });
  }
  return { w, h, pxPerFt: ppf, labels, cells, wall, line, closed, openings, halfLinePx: wallPx / 2, ...(opts.debug ? { debug: { solid, skel, ends: notes } } : {}) };
}

/** The small pieces of the joined walls that do not fill their own box (a triangle, a ring, a tick) come off both masks. */
function dropMarks(joined: Uint8Array, wall: Uint8Array, w: number, h: number, maxSide: number): void {
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const piece: number[] = [];
  for (let s = 0; s < w * h; s++) {
    if (!joined[s] || seen[s]) continue;
    piece.length = 0;
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    stack.push(s);
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      piece.push(i);
      const x = i % w;
      const y = (i - x) / w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x > 0 && joined[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; stack.push(i - 1); }
      if (x < w - 1 && joined[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; stack.push(i + 1); }
      if (y > 0 && joined[i - w] && !seen[i - w]) { seen[i - w] = 1; stack.push(i - w); }
      if (y < h - 1 && joined[i + w] && !seen[i + w]) { seen[i + w] = 1; stack.push(i + w); }
    }
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;
    if (Math.max(bw, bh) > maxSide || x0 === 0 || y0 === 0 || x1 === w - 1 || y1 === h - 1) continue;
    if (piece.length >= bw * bh * 0.72) continue;
    for (const i of piece) joined[i] = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) wall[y * w + x] = 0;
  }
}

/** Heavy strokes that lie wholly inside a piece of lettering are letters, not walls: they come off the wall mask. */
function eraseLettering(wall: Uint8Array, w: number, h: number, boxes: Lettering[]): void {
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const piece: number[] = [];
  for (const b of boxes) {
    // A little room round the letters (descenders, an underline).
    const long = b.halfLong + 4;
    const high = b.halfHigh * 1.45 + 4;
    const inside = (x: number, y: number) => {
      const rx = (x - b.cx) * b.dx + (y - b.cy) * b.dy;
      const ry = -(x - b.cx) * b.dy + (y - b.cy) * b.dx;
      return Math.abs(rx) <= long && Math.abs(ry) <= high;
    };
    const r = Math.ceil(Math.hypot(long, high));
    for (let y = Math.max(0, Math.floor(b.cy - r)); y <= Math.min(h - 1, Math.ceil(b.cy + r)); y++) {
      for (let x = Math.max(0, Math.floor(b.cx - r)); x <= Math.min(w - 1, Math.ceil(b.cx + r)); x++) {
        const s = y * w + x;
        if (!wall[s] || seen[s] || !inside(x, y)) continue;
        // The whole stroke this pixel belongs to: a letter if none of it leaves the box.
        piece.length = 0;
        let within = true;
        stack.push(s);
        seen[s] = 1;
        while (stack.length) {
          const i = stack.pop()!;
          piece.push(i);
          const px = i % w;
          const py = (i - px) / w;
          // (All of it, once: a wall that runs through the lettering is walked to its end and marked seen, so no
          // later start inside the box finds a "piece" of it that seems to lie within.)
          if (within && !inside(px, py)) within = false;
          for (const j of [px > 0 ? i - 1 : -1, px < w - 1 ? i + 1 : -1, py > 0 ? i - w : -1, py < h - 1 ? i + w : -1, px > 0 && py > 0 ? i - w - 1 : -1, px < w - 1 && py > 0 ? i - w + 1 : -1, px > 0 && py < h - 1 ? i + w - 1 : -1, px < w - 1 && py < h - 1 ? i + w + 1 : -1]) {
            if (j >= 0 && wall[j] && !seen[j]) {
              seen[j] = 1;
              stack.push(j);
            }
          }
        }
        stack.length = 0;
        if (within) for (const i of piece) wall[i] = 0;
      }
    }
  }
}

/** shrink() without counting the picture's edge as outside (for a mask that was grown first). */
function shrinkPlain(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const d = distanceTo(invert(m), w, h);
  const o = new Uint8Array(m.length);
  for (let i = 0; i < m.length; i++) o[i] = m[i] && d[i] > r ? 1 : 0;
  return o;
}

// ── a cell's outline, in feet ───────────────────────────────────────────────

export type OutlineEdge = {
  /** Feet, from the outline's own corner (x right, y down, as on the sheet). */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  lengthFt: number;
};

export type OutlineOpening = {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  widthFt: number;
  /** Where it is in the picture (px), for matching a door tag or a letter to it. */
  atPx: [number, number];
};

export type SpaceOutline = {
  /** The corners in order, in feet. */
  points: Array<[number, number]>;
  edges: OutlineEdge[];
  openings: OutlineOpening[];
  areaSqFt: number;
  perimeterFt: number;
  /** The overall box: across and down the sheet. */
  widthFt: number;
  depthFt: number;
  /** The same outline in the picture's pixels (for drawing it over the sheet). */
  pointsPx: Array<[number, number]>;
  /** The outline is four square corners. */
  rectangular: boolean;
  /** Runs off the picture, or no bigger than a wall cavity: not to be trusted. */
  ok: boolean;
  why?: string;
};

/** The pixels of these cells, with the room's corners given back and the half line a face is drawn with. */
function cellMask(t: Trace, ids: number[]): Uint8Array {
  const { w, h } = t;
  const want = new Set(ids);
  const m = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) m[i] = want.has(t.labels[i]) ? 1 : 0;
  // Cells chosen together are one space: the opening lines between them are inside it.
  if (ids.length > 1) {
    const near = distanceTo(m, w, h);
    for (let i = 0; i < w * h; i++) if (!m[i] && t.closed[i] && near[i] <= 3) m[i] = 1;
    const again = distanceTo(m, w, h);
    const both = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) both[i] = m[i] || (t.closed[i] && again[i] <= 3) ? 1 : 0;
    m.set(both);
  }
  // Up to the wall's own face: the joined walls round a room's corners off a little. A few steps only, counted
  // along the way (not as the crow flies): where text laid over a wall hides a little of its face line, the way in
  // to the wall's hollow is open, and the space must not spread down it.
  const reach = Math.max(3, Math.round(0.16 * t.pxPerFt));
  const out = m.slice();
  let front: number[] = [];
  for (let i = 0; i < w * h; i++) if (m[i]) front.push(i);
  for (let step = 0; step < reach && front.length; step++) {
    const next: number[] = [];
    for (const i of front) {
      const x = i % w;
      const y = (i - x) / w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
        if (j < 0 || out[j] || t.wall[j] || t.closed[j]) continue;
        out[j] = 1;
        next.push(j);
      }
    }
    front = next;
  }
  // A tongue narrower than about seven inches is no part of a room (the way in to a wall's hollow, a sliver beside
  // an opening's plug), and a slit narrower than about five is not a wall (a door leaf drawn heavy, a leader's
  // arrowhead touching the wall, the step between a plug and the wall face it meets): the one comes off, the other is filled.
  const tongue = 0.3 * t.pxPerFt;
  const slit = 0.22 * t.pxPerFt;
  // (Taking a tongue off rounds every corner of the room; the corners are given back — what was there within a
  // little of what is left.)
  const trimmed = grow(grow(shrink(out, w, h, tongue), w, h, tongue), w, h, tongue * 0.45);
  for (let i = 0; i < w * h; i++) if (!out[i]) trimmed[i] = 0;
  const filled = shrinkPlain(grow(trimmed, w, h, slit), w, h, slit);
  // …and to the middle of the face line — where the wall there is a line. Against a wall drawn solid the space
  // already ends at the wall.
  const grown = grow(filled, w, h, Math.max(0.5, t.halfLinePx - 0.5));
  for (let i = 0; i < w * h; i++) if (grown[i] && !filled[i] && t.wall[i] && !t.line[i]) grown[i] = 0;
  return grown;
}

/** The outer edge of a mask, walked along the pixel corners (so the area is exact). The largest piece only. */
function contour(m: Uint8Array, w: number, h: number): Array<[number, number]> {
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x] === 1;
  // Start: the topmost-leftmost pixel of the largest piece.
  const seen = new Uint8Array(w * h);
  let bestStart = -1;
  let bestArea = 0;
  const stack: number[] = [];
  for (let s = 0; s < w * h; s++) {
    if (!m[s] || seen[s]) continue;
    let area = 0;
    stack.push(s);
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      area++;
      const x = i % w;
      const y = (i - x) / w;
      if (x > 0 && m[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; stack.push(i - 1); }
      if (x < w - 1 && m[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; stack.push(i + 1); }
      if (y > 0 && m[i - w] && !seen[i - w]) { seen[i - w] = 1; stack.push(i - w); }
      if (y < h - 1 && m[i + w] && !seen[i + w]) { seen[i + w] = 1; stack.push(i + w); }
    }
    if (area > bestArea) {
      bestArea = area;
      bestStart = s;
    }
  }
  if (bestStart < 0) return [];
  // Walk the corners clockwise with the mask on the right-hand side, starting along the top of the start pixel.
  const sx = bestStart % w;
  const sy = Math.floor(bestStart / w);
  const pts: Array<[number, number]> = [];
  let x = sx;
  let y = sy;
  let dir = 0; // 0 east, 1 south, 2 west, 3 north
  const DX = [1, 0, -1, 0];
  const DY = [0, 1, 0, -1];
  let guard = 0;
  do {
    pts.push([x, y]);
    // Pixels ahead-left and ahead-right of the corner, for the direction being walked.
    const ahead = (d: number): [boolean, boolean] => {
      // returns [left pixel on, right pixel on] looking along d from corner (x, y)
      if (d === 0) return [on(x, y - 1), on(x, y)];
      if (d === 1) return [on(x, y), on(x - 1, y)];
      if (d === 2) return [on(x - 1, y), on(x - 1, y - 1)];
      return [on(x - 1, y - 1), on(x, y - 1)];
    };
    const [l, r] = ahead(dir);
    if (l) dir = (dir + 3) % 4; // turn left
    else if (!r) dir = (dir + 1) % 4; // turn right
    x += DX[dir];
    y += DY[dir];
  } while ((x !== sx || y !== sy) && ++guard < 4 * w * h);
  return pts;
}

/** Douglas–Peucker on a closed ring. */
function simplify(ring: Array<[number, number]>, eps: number): Array<[number, number]> {
  if (ring.length < 4) return ring;
  // Split at the two points farthest apart, simplify each half.
  let a = 0;
  let b = 0;
  let far = -1;
  for (let i = 0; i < ring.length; i += Math.max(1, Math.floor(ring.length / 256))) {
    const d = (ring[i][0] - ring[0][0]) ** 2 + (ring[i][1] - ring[0][1]) ** 2;
    if (d > far) {
      far = d;
      b = i;
    }
  }
  far = -1;
  for (let i = 0; i < ring.length; i++) {
    const d = (ring[i][0] - ring[b][0]) ** 2 + (ring[i][1] - ring[b][1]) ** 2;
    if (d > far) {
      far = d;
      a = i;
    }
  }
  const rot = [...ring.slice(a), ...ring.slice(0, a)];
  const bi = (b - a + ring.length) % ring.length;
  const dp = (pts: Array<[number, number]>): Array<[number, number]> => {
    if (pts.length < 3) return pts;
    const [x0, y0] = pts[0];
    const [x1, y1] = pts[pts.length - 1];
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    let worst = 0;
    let at = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = Math.abs((x1 - x0) * (y0 - pts[i][1]) - (x0 - pts[i][0]) * (y1 - y0)) / len;
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (worst <= eps) return [pts[0], pts[pts.length - 1]];
    return [...dp(pts.slice(0, at + 1)).slice(0, -1), ...dp(pts.slice(at))];
  };
  const first = dp(rot.slice(0, bi + 1));
  const second = dp([...rot.slice(bi), rot[0]]);
  return [...first.slice(0, -1), ...second.slice(0, -1)];
}

type EdgeLine = { kind: "h" | "v" | "free"; /** h: its y; v: its x. */ c: number; a: [number, number]; b: [number, number]; len: number };

const lineOf = (a: [number, number], b: [number, number]): EdgeLine => {
  const ang = (((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI) % 180 + 180) % 180;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (Math.min(ang, 180 - ang) <= 4) return { kind: "h", c: (a[1] + b[1]) / 2, a, b, len };
  if (Math.abs(90 - ang) <= 4) return { kind: "v", c: (a[0] + b[0]) / 2, a, b, len };
  return { kind: "free", c: 0, a, b, len };
};

const sameRun = (p: EdgeLine, q: EdgeLine, jog: number): boolean => {
  if (p.kind !== q.kind) return false;
  if (p.kind !== "free") return Math.abs(p.c - q.c) <= jog;
  // Two slanted edges are one when they point the same way and the second starts on the first's line.
  const ux = (p.b[0] - p.a[0]) / (p.len || 1);
  const uy = (p.b[1] - p.a[1]) / (p.len || 1);
  const vx = (q.b[0] - q.a[0]) / (q.len || 1);
  const vy = (q.b[1] - q.a[1]) / (q.len || 1);
  if (ux * vx + uy * vy < 0.996) return false;
  return Math.abs((q.b[0] - p.a[0]) * uy - (q.b[1] - p.a[1]) * ux) <= jog;
};

const joinRun = (p: EdgeLine, q: EdgeLine): EdgeLine => {
  const len = p.len + q.len;
  if (p.kind !== "free") return { kind: p.kind, c: (p.c * p.len + q.c * q.len) / (len || 1), a: p.a, b: q.b, len };
  return { kind: "free", c: 0, a: p.a, b: q.b, len: Math.hypot(q.b[0] - p.a[0], q.b[1] - p.a[1]) };
};

const crossOf = (l1: EdgeLine, l2: EdgeLine): [number, number] | null => {
  const eq = (l: EdgeLine): [number, number, number] => {
    if (l.kind === "h") return [0, 1, l.c];
    if (l.kind === "v") return [1, 0, l.c];
    const a = l.b[1] - l.a[1];
    const b = l.a[0] - l.b[0];
    return [a, b, a * l.a[0] + b * l.a[1]];
  };
  const [a1, b1, c1] = eq(l1);
  const [a2, b2, c2] = eq(l2);
  const det = a1 * b2 - a2 * b1;
  if (Math.abs(det) < 1e-6 * (Math.hypot(a1, b1) * Math.hypot(a2, b2) || 1)) return null;
  return [(c1 * b2 - c2 * b1) / det, (a1 * c2 - a2 * c1) / det];
};

/**
 * Square the outline up. Every edge becomes a line: level, plumb (within 4°), or on its own slant. Edges shorter than
 * `minEdge` (a burr at a corner, the step where an opening's plug meets a wall face) are dropped, runs of the same
 * line are made one, and the corners are where the lines that are left cross.
 */
function squareUp(pts: Array<[number, number]>, minEdge: number): Array<[number, number]> {
  let lines = pts.map((a, i) => lineOf(a, pts[(i + 1) % pts.length]));
  for (let pass = 0; pass < 400; pass++) {
    const before = lines.length;
    // The shortest burr goes first, one at a time, so a real corner is never lost with it.
    let worst = -1;
    for (let i = 0; i < lines.length; i++) if (lines[i].len < minEdge && (worst < 0 || lines[i].len < lines[worst].len)) worst = i;
    if (worst >= 0 && lines.length > 3) lines.splice(worst, 1);
    // Runs of one line.
    for (let i = 0; lines.length > 3 && i < lines.length; ) {
      const j = (i + 1) % lines.length;
      if (sameRun(lines[i], lines[j], minEdge)) {
        lines[i] = joinRun(lines[i], lines[j]);
        lines.splice(j, 1);
        if (j < i) i--;
      } else i++;
    }
    // The corners again, and each line's length between them.
    const corners: Array<[number, number]> = lines.map((l, i) => {
      const prev = lines[(i + lines.length - 1) % lines.length];
      const x = crossOf(prev, l);
      // Two edges that do not cross near where they met (nearly parallel): the corner stays where it was.
      return x && Math.hypot(x[0] - l.a[0], x[1] - l.a[1]) <= Math.max(prev.len, l.len, minEdge * 4) ? x : l.a;
    });
    lines = lines.map((l, i) => {
      const a = corners[i];
      const b = corners[(i + 1) % corners.length];
      const fresh = lineOf(a, b);
      // A level or plumb line stays what it is, whatever a short neighbour did to its ends.
      return l.kind === "free" ? fresh : { ...l, a, b, len: fresh.len };
    });
    if (lines.length === before && worst < 0) break;
  }
  return lines.map((l) => l.a);
}

/**
 * The outline of a space made of these cells: its corners, each wall's length, the openings in its edge, its area
 * and its perimeter — in feet, at the drawing's scale.
 */
export function outlineOf(t: Trace, ids: number[]): SpaceOutline {
  const picked = t.cells.filter((c) => ids.includes(c.id));
  if (!picked.length || picked.some((c) => c.open)) return outlineWhole(t, ids);
  // Only the cells' own part of the picture is worked on (with a foot and a bit round it for the walls and the
  // openings): the masks and their distance maps are the slow part, and a closet is a small part of what was traced.
  const pad = Math.ceil(1.3 * t.pxPerFt);
  const x0 = Math.max(0, Math.min(...picked.map((c) => c.box[0])) - pad);
  const y0 = Math.max(0, Math.min(...picked.map((c) => c.box[1])) - pad);
  const x1 = Math.min(t.w - 1, Math.max(...picked.map((c) => c.box[2])) + pad);
  const y1 = Math.min(t.h - 1, Math.max(...picked.map((c) => c.box[3])) + pad);
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  if (w * h > t.w * t.h * 0.8) return outlineWhole(t, ids);
  const cut = <T extends Uint8Array | Int32Array>(a: T): T => {
    const o = new (a.constructor as new (n: number) => T)(w * h);
    for (let y = 0; y < h; y++) o.set(a.subarray((y0 + y) * t.w + x0, (y0 + y) * t.w + x0 + w) as never, y * w);
    return o;
  };
  const part: Trace = {
    w,
    h,
    pxPerFt: t.pxPerFt,
    labels: cut(t.labels),
    cells: picked.map((c) => ({ ...c, box: [c.box[0] - x0, c.box[1] - y0, c.box[2] - x0, c.box[3] - y0], at: [c.at[0] - x0, c.at[1] - y0] })),
    wall: cut(t.wall),
    line: cut(t.line),
    closed: cut(t.closed),
    openings: t.openings.map((o) => ({ ...o, x0: o.x0 - x0, y0: o.y0 - y0, x1: o.x1 - x0, y1: o.y1 - y0 })),
    halfLinePx: t.halfLinePx,
  };
  const o = outlineWhole(part, ids);
  return { ...o, pointsPx: o.pointsPx.map(([x, y]) => [x + x0, y + y0]), openings: o.openings.map((d) => ({ ...d, atPx: [d.atPx[0] + x0, d.atPx[1] + y0] })) };
}

function outlineWhole(t: Trace, ids: number[]): SpaceOutline {
  const { w, h, pxPerFt: ppf } = t;
  const picked = t.cells.filter((c) => ids.includes(c.id));
  const bad = (why: string): SpaceOutline => ({ points: [], edges: [], openings: [], areaSqFt: 0, perimeterFt: 0, widthFt: 0, depthFt: 0, pointsPx: [], rectangular: false, ok: false, why });
  if (!picked.length) return bad("no space there");
  if (picked.some((c) => c.open)) return bad("the space runs off the part of the sheet looked at");
  const mask = cellMask(t, ids);
  const ring = contour(mask, w, h);
  if (ring.length < 4) return bad("no outline");
  const eps = Math.max(1.2, 0.045 * ppf);
  const px = squareUp(simplify(ring, eps), Math.max(3, 0.3 * ppf));
  if (px.length < 3) return bad("no outline");
  const minX = Math.min(...px.map((q) => q[0]));
  const minY = Math.min(...px.map((q) => q[1]));
  const maxX = Math.max(...px.map((q) => q[0]));
  const maxY = Math.max(...px.map((q) => q[1]));
  const ft = (q: [number, number]): [number, number] => [(q[0] - minX) / ppf, (q[1] - minY) / ppf];
  const points = px.map(ft);
  const edges: OutlineEdge[] = points.map((a, i) => {
    const b = points[(i + 1) % points.length];
    return { x0: a[0], y0: a[1], x1: b[0], y1: b[1], lengthFt: Math.hypot(b[0] - a[0], b[1] - a[1]) };
  });
  let twice = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    twice += a[0] * b[1] - b[0] * a[1];
  }
  const areaSqFt = Math.abs(twice) / 2;
  const perimeterFt = edges.reduce((s, e) => s + e.lengthFt, 0);
  // The openings on this space's edge: a plug with the space against one side of it. (A plug with the space all
  // round it lies inside — two cells chosen together.)
  const openings: OutlineOpening[] = [];
  const nearMask = distanceTo(mask, w, h);
  for (const o of t.openings) {
    const mx = Math.round((o.x0 + o.x1) / 2);
    const my = Math.round((o.y0 + o.y1) / 2);
    if (mx < 0 || my < 0 || mx >= w || my >= h) continue;
    // (Against one side of it: the plug is as thick as the wall, and the space stops at its face, give or take the
    // trimming of the outline.)
    if (nearMask[my * w + mx] > o.halfPx + Math.max(6, 0.25 * ppf)) continue;
    const len = Math.hypot(o.x1 - o.x0, o.y1 - o.y0) || 1;
    const nx = -(o.y1 - o.y0) / len;
    const ny = (o.x1 - o.x0) / len;
    const side = (sign: number) => {
      const x = Math.round(mx + nx * sign * (o.halfPx + Math.max(8, 0.3 * ppf)));
      const y = Math.round(my + ny * sign * (o.halfPx + Math.max(8, 0.3 * ppf)));
      return x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
    };
    if (side(1) && side(-1)) continue;
    const a = ft([o.x0, o.y0]);
    const b = ft([o.x1, o.y1]);
    openings.push({ x0: a[0], y0: a[1], x1: b[0], y1: b[1], widthFt: o.lengthPx / ppf, atPx: [mx, my] });
  }
  const square = (i: number) => {
    const a = points[(i + points.length - 1) % points.length];
    const b = points[i];
    const c = points[(i + 1) % points.length];
    const dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
    return Math.abs(dot) < 0.02 * Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(c[0] - b[0], c[1] - b[1]) + 1e-9;
  };
  const rectangular = points.length === 4 && [0, 1, 2, 3].every(square);
  const widthFt = (maxX - minX) / ppf;
  const depthFt = (maxY - minY) / ppf;
  if (Math.min(widthFt, depthFt) < 0.9) return { ...bad("too narrow to be a room — a wall cavity or a chase"), points, edges, openings, areaSqFt, perimeterFt, widthFt, depthFt, pointsPx: px, rectangular };
  return { points, edges, openings, areaSqFt, perimeterFt, widthFt, depthFt, pointsPx: px, rectangular, ok: true };
}

/** The cell a point of the picture is in (0: on a wall). A point on a wall or a label's ink takes the nearest cell within `reach` px. */
export function cellAt(t: Trace, x: number, y: number, reach = 10): number {
  const ix = Math.round(x);
  const iy = Math.round(y);
  let best = 0;
  let bestD = Infinity;
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const ax = ix + dx;
      const ay = iy + dy;
      if (ax < 0 || ay < 0 || ax >= t.w || ay >= t.h) continue;
      const id = t.labels[ay * t.w + ax];
      if (!id) continue;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
  }
  return best;
}
