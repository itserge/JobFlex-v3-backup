// ROOF TRACE · THE ROOF STOOD SQUARE (2026-11-17). The owner, on the first Claude drawing: "straight lines, no
// bowing … if needed make zoom with different angles to look". A house photographed from the air sits at whatever
// angle its street gives it; its edges are then slanted lines, and a drawing placed on them point by point bows. Turned
// so the house stands square to the picture — eaves and ridges level or upright, hips at 45° — the same roof is far
// easier to read and to draw straight: two corners of one eave simply share a y. So the picture Claude draws on is the
// photo turned by the house's own direction (read off the photo's edges), and the photo as taken goes along as a
// second angle. This file is the direction, the turned frame, and the way back to the photo's own pixels. Pure.

import type { Rgb } from "./autoImages";

/**
 * The direction the photo's strong straight edges run along, degrees in (-45, 45] from the picture's x axis (edges
 * square to it count the same): gutters, eaves and ridges are long straight lines in one of the house's two
 * directions, while trees and lawns point every way. Null when no direction stands out.
 *
 * Read to a fraction of a degree, because every line of the drawing is later held to it (1° off is 35 cm at the end
 * of a 20 m eave): the picture is softened a little, the brightness slope at each pixel is taken with Scharr's weights
 * (the plain 1-2-1 weights on a sharp picture read a slanted edge up to 2° wrong), and the answer is the weighted
 * middle of the exact directions near the strongest one — not of the 1° boxes they were first counted in.
 */
export function photoAxisDeg(photo: { width: number; height: number; rgb: Uint8Array }): number | null {
  const { width: w, height: h, rgb } = photo;
  if (w < 16 || h < 16) return null;
  const lum = new Float32Array(w * h), row = new Float32Array(w * h), g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) lum[i] = 0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2];
  // softened a little first (1-4-6-4-1 each way): on a knife-sharp edge a 3 × 3 slope reads the direction a degree off
  const K = [1, 4, 6, 4, 1];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let k = -2; k <= 2; k++) v += K[k + 2] * lum[y * w + Math.min(w - 1, Math.max(0, x + k))]; row[y * w + x] = v / 16; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let k = -2; k <= 2; k++) v += K[k + 2] * row[Math.min(h - 1, Math.max(0, y + k)) * w + x]; g[y * w + x] = v / 16; }
  // each strong pixel's edge direction folded onto a quarter turn, with its strength squared
  const x0 = Math.max(1, Math.round(w * 0.12)), x1 = Math.min(w - 1, Math.round(w * 0.88)), y0 = Math.max(1, Math.round(h * 0.12)), y1 = Math.min(h - 1, Math.round(h * 0.88));
  const degs: number[] = [], weights: number[] = [];
  const bins = new Float64Array(90);
  let total = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = y * w + x;
    const gx = 3 * (g[i - w + 1] - g[i - w - 1]) + 10 * (g[i + 1] - g[i - 1]) + 3 * (g[i + w + 1] - g[i + w - 1]);
    const gy = 3 * (g[i + w - 1] - g[i - w - 1]) + 10 * (g[i + w] - g[i - w]) + 3 * (g[i + w + 1] - g[i - w + 1]);
    const m2 = gx * gx + gy * gy;
    if (m2 < 120 * 120) continue; // a softened step of about 12 of 255
    // the edge runs square to its slope; a quarter turn either way is the same house direction
    const deg = (((Math.atan2(gy, gx) * 180) / Math.PI) % 90 + 90) % 90;
    degs.push(deg); weights.push(m2);
    bins[Math.min(89, Math.floor(deg))] += m2;
    total += m2;
  }
  if (total <= 0) return null;
  // the strongest 7° stretch (the circle comes round at 90°)
  let best = 0, bestSum = -1;
  for (let b = 0; b < 90; b++) { let s = 0; for (let k = -3; k <= 3; k++) s += bins[(b + k + 90) % 90]; if (s > bestSum) { bestSum = s; best = b; } }
  if (bestSum < total * 0.16) return null; // 7 of 90 boxes hold 8% when edges point every way
  // the weighted middle of the exact directions within 4° of it, then once more round that middle
  let axis = best + 0.5;
  for (const reach of [4, 3, 2.5]) {
    let c = 0, s = 0;
    for (let k = 0; k < degs.length; k++) {
      const d = Math.abs(degs[k] - axis) % 90;
      if (Math.min(d, 90 - d) > reach) continue;
      const t = (degs[k] * 4 * Math.PI) / 180;
      c += weights[k] * Math.cos(t); s += weights[k] * Math.sin(t);
    }
    if (c === 0 && s === 0) break;
    axis = ((((Math.atan2(s, c) * 180) / Math.PI / 4) % 90) + 90) % 90;
  }
  return axis > 45 ? axis - 90 : axis;
}

/** A picture cut from the photo turned by the house's direction: where its pixels are in the photo, and back. */
export interface UprightFrame {
  /** the turned picture, pixels */
  width: number;
  height: number;
  /** the turn, degrees (0 = the photo as taken) */
  turnDeg: number;
  /** a pixel of the turned picture → the photo's own pixel */
  toPhoto(x: number, y: number): { x: number; y: number };
  /** the photo's pixel → the turned picture's */
  toPicture(x: number, y: number): { x: number; y: number };
  /** a rectangle of the turned picture (its own pixels), drawn `outW × outH` */
  render(x0: number, y0: number, w: number, h: number, outW: number, outH: number): Rgb;
}

const FILL: [number, number, number] = [58, 62, 66];

/**
 * The photo turned by `turnDeg` (so a line at that angle lies level), in a picture whose long side is `longPx`; the
 * corners the turn leaves empty are a flat dark grey. With `keep` (places on the photo, its own pixels, and a margin
 * round them) the picture is cut to those places — the house and a few metres round it, shown as large as the
 * picture allows; without it, the whole photo.
 */
export function uprightFrame(photo: { width: number; height: number; rgb: Uint8Array }, turnDeg: number, longPx: number, keep?: { points: Array<{ x: number; y: number }>; marginPx: number; minPx?: number }): UprightFrame {
  const a = (turnDeg * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  // turned coordinates of a photo pixel: a line running at `turnDeg` comes out level
  const fx = (x: number, y: number) => ca * x + sa * y, fy = (x: number, y: number) => -sa * x + ca * y;
  const cs = [[0, 0], [photo.width, 0], [0, photo.height], [photo.width, photo.height]];
  let minX = Math.min(...cs.map(([x, y]) => fx(x, y))), maxX = Math.max(...cs.map(([x, y]) => fx(x, y)));
  let minY = Math.min(...cs.map(([x, y]) => fy(x, y))), maxY = Math.max(...cs.map(([x, y]) => fy(x, y)));
  if (keep && keep.points.length >= 3) {
    const xs = keep.points.map((q) => fx(q.x, q.y)), ys = keep.points.map((q) => fy(q.x, q.y));
    // the places and their margin, never smaller than `minPx` across, never beyond the photo
    const grow = (lo: number, hi: number) => { const short = Math.max(0, (keep.minPx ?? 0) - (hi - lo + 2 * keep.marginPx)) / 2; return [lo - keep.marginPx - short, hi + keep.marginPx + short]; };
    const [x0, x1] = grow(Math.min(...xs), Math.max(...xs)), [y0, y1] = grow(Math.min(...ys), Math.max(...ys));
    const kx0 = Math.max(minX, x0), kx1 = Math.min(maxX, x1), ky0 = Math.max(minY, y0), ky1 = Math.min(maxY, y1);
    if (kx1 - kx0 > 8 && ky1 - ky0 > 8) { minX = kx0; maxX = kx1; minY = ky0; maxY = ky1; }
  }
  const s = longPx / Math.max(maxX - minX, maxY - minY);
  const width = Math.max(8, Math.round((maxX - minX) * s)), height = Math.max(8, Math.round((maxY - minY) * s));
  const toPhoto = (x: number, y: number) => { const tx = x / s + minX, ty = y / s + minY; return { x: ca * tx - sa * ty, y: sa * tx + ca * ty }; };
  const toPicture = (x: number, y: number) => ({ x: (fx(x, y) - minX) * s, y: (fy(x, y) - minY) * s });
  const render = (x0: number, y0: number, w: number, h: number, outW: number, outH: number): Rgb => {
    const data = new Uint8Array(outW * outH * 3);
    const src = photo.rgb, pw = photo.width, ph = photo.height;
    for (let j = 0; j < outH; j++) for (let i = 0; i < outW; i++) {
      const p = toPhoto(x0 + ((i + 0.5) * w) / outW, y0 + ((j + 0.5) * h) / outH);
      const px = p.x - 0.5, py = p.y - 0.5, o = (j * outW + i) * 3;
      if (px < -0.5 || py < -0.5 || px > pw - 0.5 || py > ph - 0.5) { data[o] = FILL[0]; data[o + 1] = FILL[1]; data[o + 2] = FILL[2]; continue; }
      const xi = Math.min(pw - 2, Math.max(0, Math.floor(px))), yi = Math.min(ph - 2, Math.max(0, Math.floor(py)));
      const tx = Math.min(1, Math.max(0, px - xi)), ty = Math.min(1, Math.max(0, py - yi));
      for (let c = 0; c < 3; c++) {
        const p00 = src[(yi * pw + xi) * 3 + c], p10 = src[(yi * pw + xi + 1) * 3 + c], p01 = src[((yi + 1) * pw + xi) * 3 + c], p11 = src[((yi + 1) * pw + xi + 1) * 3 + c];
        data[o + c] = Math.round((p00 * (1 - tx) + p10 * tx) * (1 - ty) + (p01 * (1 - tx) + p11 * tx) * ty);
      }
    }
    return { width: outW, height: outH, data };
  };
  return { width, height, turnDeg, toPhoto, toPicture, render };
}
