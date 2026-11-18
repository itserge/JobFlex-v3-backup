// ROOF TRACE · THE PICTURES THE AI IS SHOWN (2026-11-16) — all four in one frame, the photo's window at the size
// the AI reads it: the photo; the photo with the lines so far (the report's colours on a white edge); the way each
// slope faces, read off Google's height map; and the heights themselves, brighter higher (owner, 2026-11-16: lower
// and higher roofs must not be taken for one). RGB buffers in, PNG data URLs out. Pure (./png has the encoder).

import type { FacetEdgeType } from "@/lib/roofFacets/model";
import { encodePng } from "@/lib/roofFacets/png";
import type { EditState } from "./edit";
import type { HeightMap } from "./autoDraw";

export interface Rgb {
  width: number;
  height: number;
  data: Uint8Array;
}

/** The report's colours (components/v3/admin-roof-lab/edge-style), as RGB. */
const COLOR: Record<FacetEdgeType, [number, number, number]> = {
  EAVE: [47, 85, 164],
  RAKE: [63, 125, 68],
  RIDGE: [178, 58, 58],
  HIP: [184, 135, 43],
  VALLEY: [91, 58, 140],
  STEP: [17, 17, 17],
  WALL: [85, 85, 85],
  BREAK: [15, 127, 134],
};

/** A picture resized to W × H, smoothly (bilinear). */
export function resizeRgb(src: Rgb, W: number, H: number): Rgb {
  const out = new Uint8Array(W * H * 3);
  const sx = src.width / W, sy = src.height / H;
  for (let y = 0; y < H; y++) {
    const fy = Math.min(src.height - 1, Math.max(0, (y + 0.5) * sy - 0.5));
    const y0 = Math.floor(fy), y1 = Math.min(src.height - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < W; x++) {
      const fx = Math.min(src.width - 1, Math.max(0, (x + 0.5) * sx - 0.5));
      const x0 = Math.floor(fx), x1 = Math.min(src.width - 1, x0 + 1), tx = fx - x0;
      for (let c = 0; c < 3; c++) {
        const a = src.data[(y0 * src.width + x0) * 3 + c], b = src.data[(y0 * src.width + x1) * 3 + c];
        const d = src.data[(y1 * src.width + x0) * 3 + c], e = src.data[(y1 * src.width + x1) * 3 + c];
        out[(y * W + x) * 3 + c] = Math.round((a * (1 - tx) + b * tx) * (1 - ty) + (d * (1 - tx) + e * tx) * ty);
      }
    }
  }
  return { width: W, height: H, data: out };
}

/** A round brush stroke from (x1,y1) to (x2,y2), `w` pixels wide, every `dash` pixels on and off when given. */
function stroke(img: Rgb, x1: number, y1: number, x2: number, y2: number, w: number, rgb: [number, number, number], dash?: [number, number]) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  const steps = Math.max(1, Math.ceil(len * 2));
  const r = w / 2, r2 = r * r;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (dash) {
      const along = t * len;
      if (along % (dash[0] + dash[1]) > dash[0]) continue;
    }
    const cx = x1 + (x2 - x1) * t, cy = y1 + (y2 - y1) * t;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      if (y < 0 || y >= img.height) continue;
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        if (x < 0 || x >= img.width) continue;
        if ((x - cx) ** 2 + (y - cy) ** 2 > r2) continue;
        const o = (y * img.width + x) * 3;
        img.data[o] = rgb[0]; img.data[o + 1] = rgb[1]; img.data[o + 2] = rgb[2];
      }
    }
  }
}

/**
 * What the photo and the heights show that the drawing has not got right yet (photoRules), marked over Picture 2:
 * gutters no line runs along — cyan dashes on black; dark low areas inside the drawing (not roof) — red boxes, crossed;
 * chimneys — orange boxes; a stepped eave's missing hip or valley — a gold arrow from the corner; solar panels — blue
 * boxes; low-slope roof — teal boxes; heights-but-not-photo — magenta boxes, crossed; edges shared with the next house
 * — magenta dashes.
 */
export function drawClues(base: Rgb, clues: { gutters: Array<{ a: { x: number; y: number }; b: { x: number; y: number } }>; recesses: Array<{ x0: number; y0: number; x1: number; y1: number }>; chimneys: Array<{ x0: number; y0: number; x1: number; y1: number }>; stepped?: Array<{ a: { x: number; y: number }; b: { x: number; y: number } }>; panels?: Array<{ x0: number; y0: number; x1: number; y1: number }>; flats?: Array<{ x0: number; y0: number; x1: number; y1: number }>; mismatches?: Array<{ x0: number; y0: number; x1: number; y1: number }>; shared?: Array<{ a: { x: number; y: number }; b: { x: number; y: number } }> }, mPerPx: number): Rgb {
  const img: Rgb = { width: base.width, height: base.height, data: Uint8Array.from(base.data) };
  const px = (v: number) => v / mPerPx;
  const box = (b: { x0: number; y0: number; x1: number; y1: number }, rgb: [number, number, number], crossed: boolean) => {
    const [x0, y0, x1, y1] = [px(b.x0), px(b.y0), px(b.x1), px(b.y1)];
    for (const [a1, b1, a2, b2] of [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]]) stroke(img, a1, b1, a2, b2, 3, rgb);
    if (crossed) { stroke(img, x0, y0, x1, y1, 2, rgb); stroke(img, x1, y0, x0, y1, 2, rgb); }
  };
  for (const g of clues.gutters) {
    stroke(img, px(g.a.x), px(g.a.y), px(g.b.x), px(g.b.y), 6, [0, 0, 0]);
    stroke(img, px(g.a.x), px(g.a.y), px(g.b.x), px(g.b.y), 3, [0, 229, 255], [8, 5]);
  }
  for (const r of clues.recesses) box(r, [255, 23, 68], true);
  for (const c of clues.chimneys) box(c, [255, 145, 0], false);
  for (const c of clues.panels ?? []) box(c, [41, 121, 255], false);
  for (const c of clues.flats ?? []) box(c, [0, 191, 165], false);
  for (const c of clues.mismatches ?? []) box(c, [213, 0, 249], true);
  for (const e of clues.shared ?? []) {
    stroke(img, px(e.a.x), px(e.a.y), px(e.b.x), px(e.b.y), 6, [0, 0, 0]);
    stroke(img, px(e.a.x), px(e.a.y), px(e.b.x), px(e.b.y), 3, [213, 0, 249], [8, 5]);
  }
  for (const e of clues.stepped ?? []) {
    const [x1, y1, x2, y2] = [px(e.a.x), px(e.a.y), px(e.b.x), px(e.b.y)];
    stroke(img, x1, y1, x2, y2, 6, [0, 0, 0]);
    stroke(img, x1, y1, x2, y2, 3, [255, 196, 0]);
    // the arrow's head
    const L = Math.hypot(x2 - x1, y2 - y1) || 1, ux = (x2 - x1) / L, uy = (y2 - y1) / L;
    for (const s of [1, -1]) stroke(img, x2, y2, x2 - ux * 8 + s * uy * 5, y2 - uy * 8 - s * ux * 5, 3, [255, 196, 0]);
  }
  return img;
}

/** The picture with the drawing's lines on it (each on a white edge), `mPerPx` metres a pixel. */
export function drawLines(base: Rgb, st: EditState, mPerPx: number): Rgb {
  const img: Rgb = { width: base.width, height: base.height, data: new Uint8Array(base.data) };
  const seg = st.lines.map((l) => ({ a: st.pts[l.a], b: st.pts[l.b], t: l.type }));
  for (const s of seg) stroke(img, s.a.x / mPerPx, s.a.y / mPerPx, s.b.x / mPerPx, s.b.y / mPerPx, 5, [255, 255, 255]);
  for (const s of seg) stroke(img, s.a.x / mPerPx, s.a.y / mPerPx, s.b.x / mPerPx, s.b.y / mPerPx, 2.6, COLOR[s.t], s.t === "STEP" ? [7, 5] : s.t === "WALL" ? [2, 5] : undefined);
  return img;
}

/**
 * One line's own picture (lib/roofTrace/lineChecks): the line `focus` drawn bright in its colour on a white edge with
 * a ring at each end, the other lines thin and grey — there to show what it meets, not to be looked at.
 */
export function drawFocus(base: Rgb, st: EditState, mPerPx: number, focus: number): Rgb {
  const img: Rgb = { width: base.width, height: base.height, data: new Uint8Array(base.data) };
  const at = (i: number) => ({ x: st.pts[i].x / mPerPx, y: st.pts[i].y / mPerPx });
  st.lines.forEach((l, i) => {
    if (i === focus) return;
    const a = at(l.a), b = at(l.b);
    stroke(img, a.x, a.y, b.x, b.y, 1.8, [205, 205, 205]);
  });
  const f = st.lines[focus];
  if (!f) return img;
  const a = at(f.a), b = at(f.b);
  stroke(img, a.x, a.y, b.x, b.y, 6, [255, 255, 255]);
  stroke(img, a.x, a.y, b.x, b.y, 3, COLOR[f.type], f.type === "STEP" ? [7, 5] : f.type === "WALL" ? [2, 5] : undefined);
  for (const p of [a, b]) {
    // a ring: white, with the photo left showing in its middle
    for (let k = 0; k < 40; k++) {
      const t = (k / 40) * 2 * Math.PI, u = ((k + 1) / 40) * 2 * Math.PI;
      stroke(img, p.x + 7 * Math.cos(t), p.y + 7 * Math.sin(t), p.x + 7 * Math.cos(u), p.y + 7 * Math.sin(u), 2, [255, 255, 255]);
    }
  }
  return img;
}

function hsv(h: number, s: number, v: number): [number, number, number] {
  const f = (n: number) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [Math.round(f(5) * 255), Math.round(f(3) * 255), Math.round(f(1) * 255)];
}

/**
 * The way each slope faces, W × H over the window (`mPerPx` metres a pixel): the hue is the facing — red north,
 * yellow east, cyan south, purple west — the shade its steepness; flat roof white, the ground grey.
 */
export function slopePicture(hm: HeightMap, W: number, H: number, mPerPx: number): Rgb {
  const out = new Uint8Array(W * H * 3);
  const e = 0.25;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const xm = (x + 0.5) * mPerPx, ym = (y + 0.5) * mPerPx;
    const h = hm.at(xm, ym), hx1 = hm.at(xm + e, ym), hx0 = hm.at(xm - e, ym), hy1 = hm.at(xm, ym + e), hy0 = hm.at(xm, ym - e);
    const o = (y * W + x) * 3;
    if (h == null || hx1 == null || hx0 == null || hy1 == null || hy0 == null || h - hm.ground < 2) {
      out[o] = out[o + 1] = out[o + 2] = 110;
      continue;
    }
    const dzdx = (hx1 - hx0) / (2 * e), dzdy = (hy1 - hy0) / (2 * e);
    const slope = Math.hypot(dzdx, dzdy);
    if (slope < 0.1) { out[o] = out[o + 1] = out[o + 2] = 245; continue; }
    // the way water runs: east is +x, south is +y; compass bearing from north, clockwise
    let bearing = (Math.atan2(-dzdx, dzdy) * 180) / Math.PI;
    if (bearing < 0) bearing += 360;
    // red north (0), yellow east (90), cyan south (180), purple west (270)
    const hue = bearing <= 90 ? (bearing / 90) * 60 : bearing <= 180 ? 60 + ((bearing - 90) / 90) * 120 : bearing <= 270 ? 180 + ((bearing - 180) / 90) * 100 : 280 + ((bearing - 270) / 90) * 80;
    const [r, g, b] = hsv(hue % 360, 0.85, Math.min(1, 0.6 + slope * 0.35));
    out[o] = r; out[o + 1] = g; out[o + 2] = b;
  }
  return { width: W, height: H, data: out };
}

/** The heights over the window: the ground dark grey, the roof from dim (low) to white (the highest roof). */
export function heightPicture(hm: HeightMap, W: number, H: number, mPerPx: number): Rgb {
  const out = new Uint8Array(W * H * 3);
  const hs = new Float32Array(W * H);
  let top = hm.ground + 3;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const h = hm.at((x + 0.5) * mPerPx, (y + 0.5) * mPerPx);
    const v = h == null ? hm.ground : h;
    hs[y * W + x] = v;
    if (v > top) top = v;
  }
  for (let i = 0; i < W * H; i++) {
    const above = hs[i] - hm.ground;
    const o = i * 3;
    if (above < 2) { out[o] = out[o + 1] = out[o + 2] = 40; continue; }
    const v = Math.round(70 + 185 * Math.min(1, Math.max(0, (hs[i] - hm.ground - 2) / Math.max(1, top - hm.ground - 2))));
    out[o] = v; out[o + 1] = v; out[o + 2] = Math.min(255, v + 10);
  }
  return { width: W, height: H, data: out };
}

export const pngDataUrl = (img: Rgb) => `data:image/png;base64,${encodePng(img.data, img.width, img.height).toString("base64")}`;
