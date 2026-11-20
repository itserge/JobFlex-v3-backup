// WHAT STANDS ON THE GROUND TO CLEAR (2026-11-17 — owner: "in the land estimator, when the clearing — try to make it
// understand how heavy is it forested, and what type of the trees, if it involves carrying, and approximately
// estimate how many trees up there … identify as much as you can what's on the land and evaluate what needs to be
// done. Make it super smart."). The property read already has, for every address, a tree-HEIGHT map (metres, about a
// metre a cell) and the aerial photo's near-infrared band. From them, inside the area the contractor drew:
//   how wooded it is — the share of the ground under crowns 10 ft and taller;
//   the trees — since 2026-11-20 every tree SEEN on the photo (lib/lawn/treetops) whose top stands inside the line;
//     on a property read before that, each crown's top found as a height that nothing taller stands near (the taller the tree, the wider
//     the look), counted by size: small (10–25 ft), medium (25–60 ft), large (over 60 ft); a flat stretch of equal
//     heights (the map is whole metres) is one top, or half the crowns that would fit on it when it is wider than
//     a crown; under one closed canopy, where tops run together, half the crowns that would fit under it;
//   needles or leaves — needles are darker in near-infrared than leaves in a summer photo;
//   brush — the ground 3–10 ft high — and the open ground under that;
//   trees within falling reach of a building (the house, the neighbour's shed);
// and from those the WORK: the crew's hours, the trailer loads, the stumps. A guide read from the air — the page says
// so, and the contractor's own count, typed over it, wins. Pure, browser-safe.
import type { Grid, LatLng } from "./geo";
import { fillRings, M_TO_FT, toPx } from "./geo";
import { CLS } from "./classify";

/** The tree-height map as kept with the property: a coarse grid over the photo's own (each cell `k` × `k` photo
 *  pixels), a byte a cell — the tallest height in it, whole metres (0–63), and bit 6 when its crowns read as
 *  needles. Run-length encoded like the labels. */
export type CanopyGrid = { k: number; w: number; h: number; data: string };

const H_MASK = 63;
const NEEDLE_BIT = 64;
/** Metres: under this is ground; brush up to TREE_M; a tree from there. */
export const BRUSH_M = 1;
export const TREE_M = 3;
export const MEDIUM_M = 7.6; // 25 ft
export const LARGE_M = 18.3; // 60 ft

/** The height map packed for keeping (the property read, on the server). `nir` and `labels` are on the photo's grid:
 *  a cell's crowns are needles when most of its tree pixels are dark in near-infrared against the lot's own leaves —
 *  its lawn when it has one, else the brightest tenth of its trees. */
export function packCanopy(chm: Float32Array, nir: Uint8Array, labels: Uint8Array, g: Pick<Grid, "w" | "h" | "gsdM">): { k: number; w: number; h: number; cells: Uint8Array } {
  const k = Math.max(1, Math.round(1.2 / g.gsdM));
  const w = Math.floor(g.w / k);
  const h = Math.floor(g.h / k);
  // What a leaf looks like here: the lawn's near-infrared, or the brightest trees'.
  const lawn: number[] = [];
  const tree: number[] = [];
  for (let i = 0; i < labels.length; i += 7) {
    if (labels[i] === CLS.LAWN) lawn.push(nir[i]);
    else if (labels[i] === CLS.TREE) tree.push(nir[i]);
  }
  const pick = (v: number[], q: number) => (v.length ? [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * q))] : 0);
  const leaf = lawn.length >= 60 ? pick(lawn, 0.5) : pick(tree, 0.9);
  const cells = new Uint8Array(w * h);
  for (let cy = 0; cy < h; cy++)
    for (let cx = 0; cx < w; cx++) {
      // The cell's height is the MEAN of its pixels: the tallest pixel would spread every crown a cell wider than it
      // is, and count ground at a crown's edge as under it.
      let sum = 0;
      let trees = 0;
      let dark = 0;
      for (let y = cy * k; y < cy * k + k; y++)
        for (let x = cx * k; x < cx * k + k; x++) {
          const i = y * g.w + x;
          const m = chm[i];
          if (Number.isFinite(m) && m > 0) sum += m;
          if (labels[i] === CLS.TREE) {
            trees++;
            if (leaf > 0 && nir[i] < leaf * 0.72) dark++;
          }
        }
      cells[cy * w + cx] = Math.min(H_MASK, Math.round(sum / (k * k))) | (trees > 0 && dark * 2 > trees ? NEEDLE_BIT : 0);
    }
  return { k, w, h, cells };
}

export type TreeCounts = { small: number; medium: number; large: number };
export type Density = "open" | "light" | "moderate" | "heavy";

/** What stands on the ground drawn to clear. */
export type ClearingRead = {
  /** The ground read, sq ft (the clearing areas as they fall on the height map). */
  sqft: number;
  /** The share of it under crowns 10 ft and taller, 0–1. */
  cover: number;
  density: Density;
  canopySqft: number;
  /** 3–10 ft high: brush, blackberries, saplings. */
  brushSqft: number;
  /** Under 3 ft: grass, weeds, bare ground. */
  openSqft: number;
  trees: TreeCounts;
  /** The tallest of the trees counted (0 with none: crowns with no top inside the line are trees standing outside). */
  tallestFt: number;
  /** The share of the canopy that reads as needles, 0–1; null with no canopy to read. */
  needles: number | null;
  /** Trees standing within their own height of a building. */
  nearBuilding: number;
};

/** How wide to look round a height for anything taller: a crown's radius, metres — about a metre and a tenth of the
 *  height (a 30 ft tree's crown is about 13 ft across, a 100 ft fir's about 25). */
const crownM = (heightM: number) => 1.1 + 0.09 * heightM;
const sizeOf = (heightM: number): keyof TreeCounts => (heightM >= LARGE_M ? "large" : heightM >= MEDIUM_M ? "medium" : "small");

/** The clearing areas read on the height map. `labels` is the photo's classes (for the buildings). Null when the
 *  areas don't touch the map. */
export function readClearing(input: {
  grid: Grid;
  canopy: { k: number; w: number; h: number; cells: Uint8Array };
  labels: Uint8Array;
  rings: LatLng[][];
  /** Every tree found on the photo (lib/lawn/treetops; photo pixels, metres) — when the property has them, the trees
   *  counted are the ones SEEN standing inside the line, not a share of the height map's mounds. */
  tops?: Array<{ x: number; y: number; m: number }> | null;
}): ClearingRead | null {
  const { grid: g, canopy: c } = input;
  const cellM = g.gsdM * c.k;
  const cellSqft = (cellM * M_TO_FT) ** 2;
  const rings = input.rings.filter((r) => r.length >= 3).map((r) => r.map((p) => {
    const q = toPx(g, p);
    return { x: q.x / c.k, y: q.y / c.k };
  }));
  if (!rings.length) return null;
  const mask = fillRings(c.w, c.h, rings);
  const H = (i: number) => c.cells[i] & H_MASK;
  let cells = 0;
  let canopy = 0;
  let brush = 0;
  let needle = 0;
  let tallest = 0;
  let heightSum = 0;
  let topMax = 0;
  const tops: TreeCounts = { small: 0, medium: 0, large: 0 };
  const topAt: Array<{ x: number; y: number; m: number }> = [];
  for (let y = 0; y < c.h; y++)
    for (let x = 0; x < c.w; x++) {
      const i = y * c.w + x;
      if (!mask[i]) continue;
      cells++;
      const m = H(i);
      if (m >= TREE_M) {
        canopy++;
        if (c.cells[i] & NEEDLE_BIT) needle++;
        if (m > tallest) tallest = m;
        heightSum += m;
        // Its top is looked for after this pass (below): a flat stretch of equal heights is counted as a whole.
      } else if (m >= BRUSH_M) {
        // Brush stands by itself: a low cell touching a crown is the crown's own edge (the height map slopes down
        // to the ground there), not brush.
        let edge = false;
        for (let dy = -1; dy <= 1 && !edge; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= c.w || yy >= c.h) continue;
            if (H(yy * c.w + xx) >= TREE_M) {
              edge = true;
              break;
            }
          }
        if (!edge) brush++;
      }
    }
  if (!cells) return null;
  // THE TOPS. A top is a height that nothing TALLER stands near — the reach is a crown's radius, round, corners in (at
  // one cell it is all eight neighbours). The height map is whole metres, so a crown's top, and a stand of trees of
  // one height, is a FLAT stretch of equal cells, not one cell. Until 2026-11-20 the first cell of a stretch (by its
  // place in the grid) took the top and the rest were passed over: a stretch whose first cell lay outside the line
  // counted nothing — a wooded acre read "no trees", and a bigger area round a counted one counted fewer (found on a
  // state park in Kirkland: 2 trees in 620 sq ft, none in the 4,900 sq ft round them). Now the stretch is taken
  // whole: the equal cells that reach one another are one stretch; it stands for one tree, or — when it is wider
  // than a crown — for half the crowns that would fit on it (trees under one canopy stand about that close); and
  // the area drawn is given its share of them, by how much of the stretch lies inside the line (one tree goes to the
  // side most of its top is on). A crown that only hangs over the line still has its top — something taller —
  // outside, and is not counted.
  // Since 2026-11-20 a property read carries every tree found on the PHOTO (sharper than the height map: it shows the
  // crowns themselves) — then those are the trees: each one whose top stands inside the line, at its own height.
  if (input.tops) {
    for (const t of input.tops) {
      const cx = Math.floor(t.x / c.k);
      const cy = Math.floor(t.y / c.k);
      if (cx < 0 || cy < 0 || cx >= c.w || cy >= c.h || !mask[cy * c.w + cx] || t.m < TREE_M) continue;
      tops[sizeOf(t.m)]++;
      topAt.push({ x: cx, y: cy, m: t.m });
      if (t.m > topMax) topMax = t.m;
    }
  } else {
    let x0 = c.w;
    let y0 = c.h;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < c.h; y++)
      for (let x = 0; x < c.w; x++)
        if (mask[y * c.w + x]) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
    // A margin past the line, to know how far a stretch runs outside it.
    const PAD = 14;
    x0 = Math.max(0, x0 - PAD);
    y0 = Math.max(0, y0 - PAD);
    x1 = Math.min(c.w - 1, x1 + PAD);
    y1 = Math.min(c.h - 1, y1 + PAD);
    const reach = (m: number) => Math.max(1, Math.min(6, Math.round(crownM(m) / cellM)));
    const within = (dx: number, dy: number, r: number) => dx * dx + dy * dy <= r * r + r;
    // 1 = nothing taller within its reach.
    const cand = new Uint8Array(c.w * c.h);
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = y * c.w + x;
        const m = H(i);
        if (m < TREE_M) continue;
        const r = reach(m);
        let top = true;
        for (let dy = -r; dy <= r && top; dy++)
          for (let dx = -r; dx <= r; dx++) {
            if ((!dx && !dy) || !within(dx, dy, r)) continue;
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= c.w || yy >= c.h) continue;
            if (H(yy * c.w + xx) > m) {
              top = false;
              break;
            }
          }
        if (top) cand[i] = 1;
      }
    // The stretches: equal tops within reach of one another.
    const seen = new Uint8Array(c.w * c.h);
    const queue: number[] = [];
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i0 = y * c.w + x;
        if (!cand[i0] || seen[i0]) continue;
        const m = H(i0);
        const r = reach(m);
        let all = 0;
        let inside = 0;
        let sx = 0;
        let sy = 0;
        queue.length = 0;
        queue.push(i0);
        seen[i0] = 1;
        while (queue.length) {
          const i = queue.pop()!;
          const cx = i % c.w;
          const cy = (i - cx) / c.w;
          all++;
          if (mask[i]) {
            inside++;
            sx += cx;
            sy += cy;
          }
          for (let dy = -r; dy <= r; dy++)
            for (let dx = -r; dx <= r; dx++) {
              if ((!dx && !dy) || !within(dx, dy, r)) continue;
              const xx = cx + dx;
              const yy = cy + dy;
              if (xx < x0 || yy < y0 || xx > x1 || yy > y1) continue;
              const j = yy * c.w + xx;
              if (cand[j] && !seen[j] && H(j) === m) {
                seen[j] = 1;
                queue.push(j);
              }
            }
        }
        if (!inside) continue;
        const crownCells = (Math.PI * crownM(m) ** 2) / (cellM * cellM);
        const whole = Math.max(1, Math.round((all * 0.5) / crownCells));
        const here = whole === 1 ? (inside * 2 >= all ? 1 : 0) : Math.round((whole * inside) / all);
        if (!here) continue;
        tops[sizeOf(m)] += here;
        const at = { x: Math.round(sx / inside), y: Math.round(sy / inside), m };
        for (let n = 0; n < here; n++) topAt.push(at);
        if (m > topMax) topMax = m;
      }
  }
  // Under one CLOSED canopy (six tenths of the ground and more) the tops run together and too few are found: when
  // the tops are under a third of the crowns that would fit under the canopy at its mean height, half of those
  // crowns are counted instead, in the sizes the tops came in (or all at the canopy's mean height when no top stood
  // out at all). On open ground it is left alone: crowns with no top inside the line belong to trees standing
  // outside it — they hang over, they are not felled.
  // With the trees SEEN on the photo (since 2026-11-20) the count is theirs and no more: each is marked on the map
  // where it stands, and a count that said nine beside four marks would be believed by nobody.
  const trees: TreeCounts = { ...tops };
  const found = tops.small + tops.medium + tops.large;
  if (!input.tops && canopy / cells >= 0.6) {
    const mean = heightSum / canopy;
    const fit = (canopy * cellM * cellM) / (Math.PI * crownM(mean) ** 2);
    if (found < 0.35 * fit) {
      const want = Math.round(0.5 * fit);
      if (!found) {
        trees[sizeOf(mean)] = want;
        topMax = tallest;
      }
      else for (const k of ["small", "medium", "large"] as const) trees[k] = Math.max(tops[k], Math.round((tops[k] * want) / found));
    }
  }
  // Buildings on the coarse grid, for the trees that could reach one.
  let near = 0;
  if (topAt.length) {
    const built = new Uint8Array(c.w * c.h);
    let any = false;
    for (let y = 0; y < c.h * c.k; y++)
      for (let x = 0; x < c.w * c.k; x++)
        if (input.labels[y * g.w + x] === CLS.BUILDING) {
          built[Math.floor(y / c.k) * c.w + Math.floor(x / c.k)] = 1;
          any = true;
        }
    if (any)
      for (const t of topAt) {
        const r = Math.ceil(t.m / cellM);
        let hit = false;
        for (let dy = -r; dy <= r && !hit; dy++)
          for (let dx = -r; dx <= r; dx++) {
            if (dx * dx + dy * dy > r * r) continue;
            const xx = t.x + dx;
            const yy = t.y + dy;
            if (xx < 0 || yy < 0 || xx >= c.w || yy >= c.h) continue;
            if (built[yy * c.w + xx]) {
              hit = true;
              break;
            }
          }
        if (hit) near++;
      }
  }
  const cover = canopy / cells;
  return {
    sqft: Math.round(cells * cellSqft),
    cover,
    density: cover >= 0.7 ? "heavy" : cover >= 0.4 ? "moderate" : cover >= 0.1 ? "light" : "open",
    canopySqft: Math.round(canopy * cellSqft),
    brushSqft: Math.round(brush * cellSqft),
    openSqft: Math.round((cells - canopy - brush) * cellSqft),
    trees,
    tallestFt: Math.round(topMax * M_TO_FT),
    needles: canopy ? needle / canopy : null,
    nearBuilding: near,
  };
}

/** THE WORK, from what stands there. Production, a person-hour: open ground with a brush mower 5,000 sq ft, brush cut
 *  and raked 1,500, the understory under trees 3,000; a small tree down, limbed and dragged in half an hour, a
 *  medium one in two and a half, a large one in eight. Debris, trailer loads: brush a load for every 6,000 sq ft,
 *  the understory one for 12,000, a small tree 0.15, a medium 0.6, a large 2 (its logs too); three quarters of a
 *  person-hour to load each. A chipper comes with any tree from medium up. */
export const TREE_HOURS: TreeCounts = { small: 0.5, medium: 2.5, large: 8 };
export const TREE_LOADS: TreeCounts = { small: 0.15, medium: 0.6, large: 2 };
/** Grinding a stump out, dollars each before the city's index (LawnLove 2026: $130–350 a stump). */
export const STUMP_PRICE: TreeCounts = { small: 75, medium: 150, large: 300 };

export type ClearingWork = { hours: number; loads: number; machines: number; stumps: number; stumpDollars: number; trees: TreeCounts };

export function clearingWork(ground: { openSqft: number; brushSqft: number; canopySqft: number }, trees: TreeCounts, o: { haul: boolean; stumps: boolean }): ClearingWork {
  const n = trees.small + trees.medium + trees.large;
  const debris = ground.brushSqft / 6000 + ground.canopySqft / 12000 + trees.small * TREE_LOADS.small + trees.medium * TREE_LOADS.medium + trees.large * TREE_LOADS.large;
  const loads = o.haul && debris > 0.05 ? Math.max(1, Math.ceil(debris)) : 0;
  const hours = ground.openSqft / 5000 + ground.brushSqft / 1500 + ground.canopySqft / 3000 + trees.small * TREE_HOURS.small + trees.medium * TREE_HOURS.medium + trees.large * TREE_HOURS.large + loads * 0.75;
  return {
    hours,
    loads,
    machines: (ground.brushSqft > 0 || n > 0 ? 1 : 0) + (trees.medium + trees.large > 0 ? 2 : 0),
    stumps: o.stumps ? n : 0,
    stumpDollars: o.stumps ? trees.small * STUMP_PRICE.small + trees.medium * STUMP_PRICE.medium + trees.large * STUMP_PRICE.large : 0,
    trees,
  };
}

/** The trees that grow where the job is, for the words beside "needles" and "leaves" — what a crew there usually
 *  meets, by region. Empty where the list would be a guess. */
const REGION: Array<{ states: string[]; needles: string; leaves: string }> = [
  { states: ["WA", "OR"], needles: "Douglas-fir, western red cedar, hemlock", leaves: "red alder, bigleaf maple, cottonwood" },
  { states: ["CA"], needles: "pine, redwood, cedar", leaves: "oak, eucalyptus, sycamore" },
  { states: ["ID", "MT", "WY", "CO", "UT", "NV"], needles: "ponderosa and lodgepole pine, spruce, fir", leaves: "aspen, cottonwood" },
  { states: ["AZ", "NM"], needles: "juniper, piñon and ponderosa pine", leaves: "mesquite, cottonwood" },
  { states: ["ND", "SD", "NE", "KS", "MN", "IA", "MO", "WI", "IL", "IN", "MI", "OH"], needles: "spruce, white pine, red cedar", leaves: "oak, maple, ash, elm" },
  { states: ["ME", "NH", "VT", "MA", "RI", "CT", "NY", "NJ", "PA", "DE", "MD", "DC"], needles: "white pine, hemlock, spruce", leaves: "maple, oak, birch, beech" },
  { states: ["VA", "WV", "KY", "TN", "NC", "SC", "GA", "AL", "MS", "AR", "LA", "OK", "TX"], needles: "loblolly and shortleaf pine, red cedar", leaves: "oak, sweetgum, hickory" },
  { states: ["FL"], needles: "slash and longleaf pine", leaves: "live oak, laurel oak, palm" },
  { states: ["AK"], needles: "spruce", leaves: "birch, cottonwood" },
];
export function usualTrees(state: string | null | undefined): { needles: string; leaves: string } | null {
  const s = (state ?? "").toUpperCase();
  const r = REGION.find((x) => x.states.includes(s));
  return r ? { needles: r.needles, leaves: r.leaves } : null;
}

/** Needles, leaves or both, from the share that reads as needles. */
export const treeKind = (needles: number | null): "needles" | "leaves" | "mixed" | null => (needles == null ? null : needles >= 0.65 ? "needles" : needles <= 0.35 ? "leaves" : "mixed");
