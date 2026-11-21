// THE HOUSE'S OUTLINE, LAID ON THE PHOTO'S OWN ROOF (2026-11-20). The building outlines come from the county or from
// the national structures map; the photo is the USDA's. They are drawn from different flights, and on real lots
// (Naperville IL, Mill Creek and Snohomish WA) the outline sat two to four metres off the roof in the photo — so a
// strip of the roof lay outside "the house" and read as paving beside it, and a strip of lawn or driveway on the far
// side read as house. Before anything is read, the outlines are slid — all of them together, they are off by the
// same amount — to where their sides lie on the photo's own edges: a roof's edge is a sharp step in brightness, and a
// slide that lays every side of every outline on such a step is the right one. A shadow's far edge is a step too, but
// only on one side of a house; the sides facing the sun find nothing there. Two metres or so at most (the slides
// found on real lots were four to five feet); no slide at all unless it fits clearly better than leaving them where
// they are. Pure.
import type { Pt } from "./geo";

export type Shift = { dx: number; dy: number };

/** The slide (pixels) that lays the building outlines on the photo's edges; zero when none is clearly better. */
export function footprintShift(photo: { w: number; h: number; gsdM: number; rgb: Uint8Array; nir: Uint8Array }, rings: Pt[][]): Shift {
  const { w, h, gsdM, rgb, nir } = photo;
  const N = w * h;
  if (!rings.length || N < 400) return { dx: 0, dy: 0 };
  // Brightness, and near-infrared (a dark roof against a dark lawn still differs there), each smoothed a little.
  const smooth = (v: Float32Array) => {
    const o = new Float32Array(N);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let s = 0;
        let n = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
            s += v[yy * w + xx];
            n++;
          }
        o[y * w + x] = s / n;
      }
    return o;
  };
  const br = new Float32Array(N);
  const ni = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    br[i] = (rgb[i * 3] + rgb[i * 3 + 1] + rgb[i * 3 + 2]) / 3;
    ni[i] = nir[i];
  }
  const B = smooth(br);
  const I = smooth(ni);
  // The step across each pixel, east–west and north–south (the stronger of the two bands).
  const gx = new Float32Array(N);
  const gy = new Float32Array(N);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const bx = B[i + 1] - B[i - 1];
      const by = B[i + w] - B[i - w];
      const ix = (I[i + 1] - I[i - 1]) * 0.6;
      const iy = (I[i + w] - I[i - w]) * 0.6;
      const strongB = bx * bx + by * by >= ix * ix + iy * iy;
      gx[i] = strongB ? bx : ix;
      gy[i] = strongB ? by : iy;
    }
  // Points along every side (a pixel apart), each with the side's own normal: only a step ACROSS the side counts.
  const pts: Array<{ x: number; y: number; nx: number; ny: number }> = [];
  for (const ring of rings) {
    if (ring.length < 3) continue;
    let a = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j].x + ring[i].x) * (ring[j].y - ring[i].y);
    // Sheds and slivers say little; a building under 30 m² is left out.
    if ((Math.abs(a) / 2) * gsdM * gsdM < 30) continue;
    for (let i = 0; i < ring.length; i++) {
      const A = ring[i];
      const Bp = ring[(i + 1) % ring.length];
      const L = Math.hypot(Bp.x - A.x, Bp.y - A.y);
      if (L < 3) continue;
      const nx = -(Bp.y - A.y) / L;
      const ny = (Bp.x - A.x) / L;
      for (let t = 0.5; t < L; t += 1) pts.push({ x: A.x + ((Bp.x - A.x) * t) / L, y: A.y + ((Bp.y - A.y) * t) / L, nx, ny });
    }
  }
  if (pts.length < 40) return { dx: 0, dy: 0 };
  const R = Math.max(2, Math.round(2.4 / gsdM));
  const score = (dx: number, dy: number) => {
    let s = 0;
    let n = 0;
    for (const p of pts) {
      // An outline's corner lies BETWEEN pixels (their corners), a step is kept at a pixel's centre: half a pixel
      // off, and read between the four pixels round it.
      const fx = p.x + dx - 0.5;
      const fy = p.y + dy - 0.5;
      const x = Math.floor(fx);
      const y = Math.floor(fy);
      if (x < 1 || y < 1 || x >= w - 2 || y >= h - 2) continue;
      const tx = fx - x;
      const ty = fy - y;
      const i = y * w + x;
      const at = (k: number) => Math.abs(gx[k] * p.nx + gy[k] * p.ny);
      s += (at(i) * (1 - tx) + at(i + 1) * tx) * (1 - ty) + (at(i + w) * (1 - tx) + at(i + w + 1) * tx) * ty;
      n++;
    }
    // Most of the outline must still be on the picture for a slide to be judged.
    return n >= pts.length * 0.6 ? s / n : -1;
  };
  const here = score(0, 0);
  let best = { dx: 0, dy: 0, s: here };
  for (let dy = -R; dy <= R; dy++)
    for (let dx = -R; dx <= R; dx++) {
      if (dx * dx + dy * dy > R * R) continue;
      const s = score(dx, dy);
      // Of two slides that fit alike, the shorter.
      if (s > best.s * 1.001 || (s > best.s * 0.999 && dx * dx + dy * dy < best.dx * best.dx + best.dy * best.dy)) best = { dx, dy, s };
    }
  // No slide unless it fits clearly better (on real lots the right ones measured 1.3–1.6 times the fit of staying put,
  // at four to six feet). The wrong ones — a dark lot under firs, a row of townhouses whose ridges and shadows run
  // alongside one another — were still climbing at the edge of the search: a best fit found within two pixels of that
  // edge is not a place the outline belongs, only the nearest the search could get to something farther off.
  if ((!best.dx && !best.dy) || best.s < here * 1.25 || best.s < 4) return { dx: 0, dy: 0 };
  if (best.dx * best.dx + best.dy * best.dy > (R - 2) * (R - 2)) return { dx: 0, dy: 0 };
  return { dx: best.dx, dy: best.dy };
}
