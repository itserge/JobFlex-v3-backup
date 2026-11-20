// EVERY TREE, FOUND ON THE PHOTO (2026-11-20 — owner, after trying land clearing on real ground: "not reading good on
// trees"). Until now the trees were counted from the tree-HEIGHT map alone. That map is a metre a cell and smooth: a
// stand of firs is one mound on it, three maples in a row are one ridge — so the count was a guess at how many crowns
// would fit under the mound. The aerial photo is two to three times sharper and shows the crowns themselves: each
// one's sunlit top is bright in near-infrared, the gaps between crowns are dark. So:
//   where — a tree's top is the brightest spot of the (smoothed) near-infrared with nothing brighter within a crown's
//     reach, on ground the reading calls trees; the reach is the crown's own radius for a tree that tall — narrower
//     for needles (a 100 ft fir is about 25 ft across), wider for leaves (a 60 ft maple is about 40);
//   how tall — the height map's tallest cell under that crown.
// The count is still a guide from the air — crowns that have grown into one another read as one, a big leafy crown
// with two bright limbs can read as two — but it is each tree SEEN, where it stands, not a share of a mound. Pure.
import { CLS, type Raster } from "./classify";

/** A tree's top: where on the photo's grid (pixels) and how tall (metres). */
export type TreeTop = { x: number; y: number; m: number };

/** A crown's radius, metres, for a tree `m` tall: needles, or leaves. */
export const crownRadiusM = (m: number, needles: boolean) => (needles ? 1.1 + 0.09 * m : 1.4 + 0.15 * m);

/** Never more than this many (a quarter section of woods): the list travels with the estimate. */
export const MAX_TOPS = 3000;

/** A box blur, `r` pixels each way, twice — near enough a Gaussian. */
function blur(v: Float32Array, w: number, h: number, r: number): Float32Array {
  if (r < 1) return v;
  let src = v;
  for (let pass = 0; pass < 2; pass++) {
    const tmp = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      let s = 0;
      let n = 0;
      for (let x = -r; x < w; x++) {
        const a = x + r;
        if (a < w) {
          s += src[y * w + a];
          n++;
        }
        const b = x - r - 1;
        if (b >= 0) {
          s -= src[y * w + b];
          n--;
        }
        if (x >= 0) tmp[y * w + x] = s / n;
      }
    }
    const out = new Float32Array(w * h);
    for (let x = 0; x < w; x++) {
      let s = 0;
      let n = 0;
      for (let y = -r; y < h; y++) {
        const a = y + r;
        if (a < h) {
          s += tmp[a * w + x];
          n++;
        }
        const b = y - r - 1;
        if (b >= 0) {
          s -= tmp[b * w + x];
          n--;
        }
        if (y >= 0) out[y * w + x] = s / n;
      }
    }
    src = out;
  }
  return src;
}

/** The trees on the photo. `labels` are the photo's classes as read; the height map is the raster's `chm` (none: no
 *  trees are found — a height is what makes a crown a tree). */
export function findTreeTops(inp: { raster: Raster; labels: Uint8Array }): TreeTop[] {
  const { w, h, gsdM, nir, chm } = inp.raster;
  const { labels } = inp;
  if (!chm) return [];
  const N = w * h;
  const TREE_M = 3;
  // What a leaf looks like on this photo: the lawn's near-infrared, or the brightest trees' (as the height map's
  // "needles" flag does).
  const lawn: number[] = [];
  const tree: number[] = [];
  for (let i = 0; i < N; i += 5) {
    if (labels[i] === CLS.LAWN) lawn.push(nir[i]);
    else if (labels[i] === CLS.TREE) tree.push(nir[i]);
  }
  if (tree.length < 4) return [];
  const pick = (v: number[], q: number) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * q))];
  const leaf = lawn.length >= 60 ? pick(lawn, 0.5) : pick(tree, 0.9);
  // The crowns' light, smoothed over about a metre so a crown is one bump, not its twigs.
  const raw = new Float32Array(N);
  for (let i = 0; i < N; i++) raw[i] = nir[i];
  const S = blur(raw, w, h, Math.max(1, Math.round(0.5 / gsdM)));
  const isTree = (i: number) => labels[i] === CLS.TREE && chm[i] >= TREE_M;
  // Candidates: brighter than the eight around them. Then each against everything within its crown's reach.
  const cand: number[] = [];
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!isTree(i)) continue;
      const v = S[i];
      if (v >= S[i - 1] && v >= S[i + 1] && v >= S[i - w] && v >= S[i + w] && v >= S[i - w - 1] && v >= S[i - w + 1] && v >= S[i + w - 1] && v >= S[i + w + 1]) cand.push(i);
    }
  // Brightest first, so a top keeps its place against the lesser bumps on its own crown.
  cand.sort((a, b) => S[b] - S[a] || a - b);
  const taken = new Uint8Array(N);
  const tops: TreeTop[] = [];
  for (const i of cand) {
    if (taken[i]) continue;
    const x = i % w;
    const y = (i - x) / w;
    // How tall: the tallest cell within a metre and a half (the height map is smooth; its peak is the tree's).
    const rh = Math.max(1, Math.round(1.5 / gsdM));
    let m = 0;
    for (let dy = -rh; dy <= rh; dy++)
      for (let dx = -rh; dx <= rh; dx++) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const v = chm[yy * w + xx];
        if (Number.isFinite(v) && v > m) m = v;
      }
    if (m < TREE_M) continue;
    const needles = leaf > 0 && nir[i] < leaf * 0.72;
    // Trees stand about a crown's width apart: nothing else is a top within four fifths of this one's radius… twice.
    const r = Math.max(2, Math.round((crownRadiusM(m, needles) * 1.6) / gsdM));
    tops.push({ x, y, m: Math.round(m * 10) / 10 });
    if (tops.length >= MAX_TOPS) break;
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        taken[yy * w + xx] = 1;
      }
  }
  return tops;
}
