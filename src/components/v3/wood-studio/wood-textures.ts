// WOOD STUDIO · THE WOOD ON SCREEN (2026-11-20). Grain is painted, not photographed: every board is a slice of a log
// with its own pith, so its growth rings are computed where that board would cut them — cathedral arches on a
// flat-sawn face (the log tapers, so the rings cross the face), straight lines on a quartersawn one with the ray
// fleck of oak and sycamore, rings of an end-grain block around a pith outside it, pores in the earlywood of oak and
// ash, dark streaks in rosewood. Colours, ring width, pores and fleck come from the wood library (lib/wood/species
// `look`). Each board gets its own seed and tone, so no two repeat; a top's texture is painted board by board at the
// real widths the cut list cuts, so the picture shows the glue lines where they really are. Browser only.

import * as THREE from "three";
import type { WoodLook } from "@/lib/wood/species";
import { lookOf } from "@/lib/wood/species";
import type { Panel } from "@/lib/wood/geometry";

type RGB = [number, number, number];

function hexRgb(hex: string): RGB {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function mulberry(seed: number): () => number {
  let a = (Math.floor(seed * 9973) >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A small tileable grid of random values, read with smooth interpolation: cheap value noise. */
class Grid {
  private v: Float32Array;
  constructor(seed: number, private n = 64) {
    const r = mulberry(seed);
    this.v = new Float32Array(n * n);
    for (let i = 0; i < n * n; i++) this.v[i] = r();
  }
  at(x: number, y: number): number {
    const n = this.n;
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const x0 = ((xi % n) + n) % n;
    const y0 = ((yi % n) + n) % n;
    const x1 = (x0 + 1) % n;
    const y1 = (y0 + 1) % n;
    const a = this.v[y0 * n + x0];
    const b = this.v[y0 * n + x1];
    const c = this.v[y1 * n + x0];
    const d = this.v[y1 * n + x1];
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }
}

export type Paint = "flat" | "quarter" | "end";

type Region = { x0: number; y0: number; w: number; h: number };

/**
 * Paints one board into `img`: `u` runs along the grain (pixels across), `v` across it (pixels down) — or the other
 * way when `vertical`. `wIn`/`hIn`: the region's size in inches. `tone`: this board's own lightness (−1…1).
 */
function paintBoard(img: ImageData, r: Region, ppi: number, look: WoodLook, paint: Paint, seed: number, tone: number, vertical = false) {
  const rand = mulberry(seed);
  const g1 = new Grid(seed * 7 + 1);
  const g2 = new Grid(seed * 13 + 5);
  const early = hexRgb(look.early);
  const late = hexRgb(look.late);
  const k = 1 + tone * look.vary * 0.3;
  // each board leans a little warmer or cooler, as real boards from different logs do
  const hue = (rand() - 0.5) * look.vary * 0.12;
  const kr = 1 + hue;
  const kb = 1 - hue;
  const ring = Math.max(0.03, look.ringIn * (0.8 + rand() * 0.5));
  const alongIn = (vertical ? r.h : r.w) / ppi;
  const acrossIn = (vertical ? r.w : r.h) / ppi;
  // the board's place in its log: flat-sawn boards come from well off the pith; the log tapers along the board
  const pithAcross = acrossIn * (0.5 + (rand() - 0.5) * 0.9);
  const pithDepth = paint === "flat" ? 2 + rand() * 7 : 0;
  const taper = (0.004 + rand() * 0.008) * (rand() < 0.5 ? -1 : 1);
  const phase = rand() * 10;
  const endCx = (rand() - 0.5) * acrossIn * 3;
  const endCy = -(3 + rand() * 8);
  const data = img.data;
  const W = img.width;
  for (let py = 0; py < r.h; py++) {
    for (let px = 0; px < r.w; px++) {
      const a = (vertical ? py : px) / ppi; // along the grain, inches
      const c = (vertical ? px : py) / ppi; // across it
      let p: number;
      let fleck = 0;
      if (paint === "end") {
        const dx = c - acrossIn / 2 - endCx;
        const dy = a - endCy;
        const rr = Math.sqrt(dx * dx + dy * dy);
        p = rr / ring + (g1.at(dx * 1.5, dy * 1.5) - 0.5) * 0.6 + phase;
        // rays: faint lines running out from the pith
        const ang = Math.atan2(dy, dx);
        fleck = look.fleck > 0 ? Math.max(0, g2.at(ang * 60, rr * 0.5) - 0.72) * 2.2 * look.fleck : 0;
      } else if (paint === "quarter") {
        const wob = (g1.at(a * 0.06, c * 0.4) - 0.5) * 0.25 + Math.sin(a * 0.05 + phase) * 0.05;
        p = (c + wob) / (ring * 0.55) + phase;
        if (look.fleck > 0) fleck = Math.max(0, g2.at(a * 0.7, c * 3.2) * 1.15 - 0.78) * 3 * look.fleck;
      } else {
        // flat-sawn: the face is a plane at `pithDepth` from the pith; the log tapers slowly along the board, so a few
        // rings cross the face lengthwise and close into the cathedral arches
        const dv = c - pithAcross;
        const wob = (g1.at(a * 0.03, c * 0.18) - 0.5) * 0.22 + (g2.at(a * 0.12, c * 0.6) - 0.5) * 0.05;
        const r = Math.sqrt(dv * dv + pithDepth * pithDepth) + taper * (a - alongIn / 2) + wob;
        // growth years are not all alike: the ring width wanders with the radius
        p = r / ring + (g2.at(r * 0.35, 3.3) - 0.5) * 1.6 + phase;
      }
      const f = p - Math.floor(p);
      // latewood: the dark band at the end of each year's ring
      const lw = f < 0.55 ? 0 : f < 0.85 ? (f - 0.55) / 0.3 : 1 - (f - 0.85) / 0.15 * 0.35;
      const yearTone = (g2.at(Math.floor(p) * 3.7, 0.5) - 0.5) * 0.08;
      let m = lw * look.contrast;
      // pores: open tubes in the earlywood of ring-porous woods, fine dots in diffuse-porous ones
      let pore = 0;
      if (look.pore > 0) {
        const s = paint === "end" ? g2.at(a * 38, c * 38) : g2.at(a * 2.2, c * 46);
        const inEarly = f < 0.3 ? 1 : 0.25;
        pore = s > 1 - look.pore * 0.32 * inEarly ? 0.22 * look.pore : 0;
      }
      // the fibres: long fine streaks along the grain; and a mineral or figure streak for some woods
      const streak = paint === "end" ? (g1.at(a * 9, c * 9) - 0.5) * 0.06 : (g1.at(a * 0.12, c * 22) - 0.5) * 0.11 + (g2.at(a * 0.4, c * 70) - 0.5) * 0.07;
      const dark = look.streak > 0 ? Math.max(0, g1.at(a * 0.03, c * 0.9) - (1 - look.streak * 0.55)) * 1.6 * look.streak : 0;
      m = Math.min(1, Math.max(0, m + dark));
      const shade = (1 + yearTone + streak - pore) * k;
      let R = (early[0] + (late[0] - early[0]) * m) * shade * kr;
      let G = (early[1] + (late[1] - early[1]) * m) * shade;
      let B = (early[2] + (late[2] - early[2]) * m) * shade * kb;
      if (fleck > 0) {
        R += (255 - R) * fleck * 0.35;
        G += (255 - G) * fleck * 0.32;
        B += (255 - B) * fleck * 0.25;
      }
      const i = ((r.y0 + py) * W + (r.x0 + px)) * 4;
      data[i] = R < 0 ? 0 : R > 255 ? 255 : R;
      data[i + 1] = G < 0 ? 0 : G > 255 ? 255 : G;
      data[i + 2] = B < 0 ? 0 : B > 255 ? 255 : B;
      data[i + 3] = 255;
    }
  }
}

function canvas(w: number, h: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D; img: ImageData } {
  const c = document.createElement("canvas");
  c.width = Math.max(2, Math.round(w));
  c.height = Math.max(2, Math.round(h));
  const g = c.getContext("2d")!;
  return { c, g, img: g.createImageData(c.width, c.height) };
}

function toTexture(c: HTMLCanvasElement, color = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 16;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}

/** A grey copy for the bump map: pores and latewood sit a little lower. */
function bumpOf(src: HTMLCanvasElement): THREE.CanvasTexture {
  const { c, g } = canvas(src.width, src.height);
  g.filter = "grayscale(1) contrast(1.6)";
  g.drawImage(src, 0, 0);
  return toTexture(c, false);
}

export type WoodMaps = { map: THREE.CanvasTexture; bump: THREE.CanvasTexture };

/** While a part is dragged in the 3D (2026-11-24), the grain is painted coarse so the piece follows the hand; the
 *  full picture is painted again when the hand lets go. */
let draft = false;
export function setTextureDraft(on: boolean) {
  draft = on;
}

/** Pixels an inch for a surface this big: sharp on a desk, lighter on a phone, never past the texture limit. */
export function ppiFor(lengthIn: number, widthIn: number, coarse: boolean): number {
  const cap = draft ? 256 : coarse ? 1024 : 2048;
  const want = draft ? 3 : coarse ? 10 : 22;
  return Math.max(3, Math.min(want, cap / Math.max(1, lengthIn), cap / Math.max(1, widthIn)));
}

function toneOf(seed: number): number {
  return mulberry(seed * 31 + 7)() * 2 - 1;
}

/** A panel's top and bottom face: its boards at their real places across it (z down the picture, x along). */
export function panelFace(p: Panel, coarse: boolean): WoodMaps | null {
  const xs = p.outline.map((q) => q[0]);
  const zs = p.outline.map((q) => q[1]);
  const L = Math.max(...xs) - Math.min(...xs);
  const W = Math.max(...zs) - Math.min(...zs);
  const x0 = Math.min(...xs);
  const z0 = Math.min(...zs);
  const ppi = ppiFor(L, W, coarse);
  const { c, g, img } = canvas(L * ppi, W * ppi);
  if (p.look === "end" && p.blocks) {
    for (const b of p.blocks) {
      const r: Region = { x0: Math.max(0, Math.round((b.x0 - x0) * ppi)), y0: Math.max(0, Math.round((b.z0 - z0) * ppi)), w: 0, h: 0 };
      r.w = Math.min(img.width - r.x0, Math.round((b.x1 - x0) * ppi) - r.x0);
      r.h = Math.min(img.height - r.y0, Math.round((b.z1 - z0) * ppi) - r.y0);
      if (r.w > 0 && r.h > 0) paintBoard(img, r, ppi, lookOf(b.species), "end", b.seed, toneOf(b.seed));
    }
  } else {
    const strips = p.strips.length ? p.strips : [{ species: "walnut", z0, z1: z0 + W, seed: 1 }];
    for (const s of strips) {
      const r: Region = { x0: 0, y0: Math.max(0, Math.round((s.z0 - z0) * ppi)), w: img.width, h: 0 };
      r.h = Math.min(img.height - r.y0, Math.round((s.z1 - z0) * ppi) - r.y0);
      if (r.h <= 0) continue;
      const paint: Paint = p.look === "edge" || p.sawn === "quarter" || p.sawn === "rift" ? "quarter" : "flat";
      paintBoard(img, r, ppi, lookOf(s.species), paint, s.seed, toneOf(s.seed), p.grainAlong === "z");
    }
  }
  g.putImageData(img, 0, 0);
  // the glue lines: a hairline where two boards meet
  g.fillStyle = "rgba(40, 24, 12, 0.35)";
  if (p.look === "end" && p.blocks) {
    for (const b of p.blocks) {
      g.fillRect((b.x0 - x0) * ppi, (b.z0 - z0) * ppi, 1, (b.z1 - b.z0) * ppi);
      g.fillRect((b.x0 - x0) * ppi, (b.z0 - z0) * ppi, (b.x1 - b.x0) * ppi, 1);
    }
  } else for (const s of p.strips.slice(1)) g.fillRect(0, (s.z0 - z0) * ppi, img.width, 1);
  if (p.groove) {
    const inset = p.groove.insetIn * ppi;
    const gw = p.groove.widthIn * ppi;
    g.lineWidth = gw;
    const grad = g.createLinearGradient(0, 0, 0, gw);
    grad.addColorStop(0, "rgba(30, 18, 8, 0.45)");
    grad.addColorStop(1, "rgba(30, 18, 8, 0.25)");
    g.strokeStyle = "rgba(35, 20, 10, 0.4)";
    const rr = Math.min(inset * 1.4, 2.5 * ppi);
    const x = inset + gw / 2;
    const y = inset + gw / 2;
    const w = img.width - 2 * x;
    const h = img.height - 2 * y;
    g.beginPath();
    g.roundRect(x, y, w, h, rr);
    g.stroke();
  }
  return { map: toTexture(c), bump: bumpOf(c) };
}

/** A panel's edges: the top half of the picture is long grain (the long edges), the bottom half end grain (the ends). */
export function panelSides(p: Panel, coarse: boolean): WoodMaps {
  const xs = p.outline.map((q) => q[0]);
  const zs = p.outline.map((q) => q[1]);
  const L = Math.max(...xs) - Math.min(...xs);
  const W = Math.max(...zs) - Math.min(...zs);
  const ppi = Math.max(4, ppiFor(Math.max(L, W), p.thick * 4, coarse));
  const h = Math.max(8, Math.round(p.thick * ppi));
  const { c, g, img } = canvas(Math.max(L, W) * ppi, h * 2);
  const sp = p.strips[0]?.species ?? p.blocks?.[0]?.species ?? "walnut";
  const seed = (p.strips[0]?.seed ?? 3) + 101;
  if (p.look === "end" && p.blocks?.length) {
    // an end-grain board's sides show each block's long grain standing up, at the block's real place: the long sides
    // (top half of the picture, spread over the length) the blocks of the first column, the ends (bottom half, spread
    // over the width) the blocks of the first row
    const x0 = Math.min(...xs);
    const z0 = Math.min(...zs);
    const zMin = Math.min(...p.blocks.map((b) => b.z0));
    const xMin = Math.min(...p.blocks.map((b) => b.x0));
    const edgeCol = p.blocks.filter((b) => Math.abs(b.z0 - zMin) < 1e-6);
    const edgeRow = p.blocks.filter((b) => Math.abs(b.x0 - xMin) < 1e-6);
    const W2 = img.width;
    for (const b of edgeCol) {
      const a0 = Math.round(((b.x0 - x0) / L) * W2);
      const a1 = Math.round(((b.x1 - x0) / L) * W2);
      if (a1 > a0) paintBoard(img, { x0: a0, y0: 0, w: Math.min(a1, W2) - a0, h }, ppi, lookOf(b.species), "quarter", b.seed + 11, toneOf(b.seed), true);
    }
    for (const b of edgeRow) {
      const a0 = Math.round(((b.z0 - z0) / W) * W2);
      const a1 = Math.round(((b.z1 - z0) / W) * W2);
      if (a1 > a0) paintBoard(img, { x0: a0, y0: h, w: Math.min(a1, W2) - a0, h }, ppi, lookOf(b.species), "quarter", b.seed + 17, toneOf(b.seed), true);
    }
  } else {
    paintBoard(img, { x0: 0, y0: 0, w: img.width, h }, ppi, lookOf(sp), p.look === "edge" ? "flat" : "quarter", seed, toneOf(seed));
    paintBoard(img, { x0: 0, y0: h, w: img.width, h }, ppi, lookOf(sp), "end", seed + 7, toneOf(seed + 7));
  }
  g.putImageData(img, 0, 0);
  return { map: toTexture(c), bump: bumpOf(c) };
}

/** A part's three kinds of surface: its wide face (length × width), its edge (length × thickness), its end. */
export function partMaps(species: string, l: number, w: number, t: number, seed: number, sawn: Paint, coarse: boolean): { face: WoodMaps; edge: WoodMaps; end: WoodMaps } {
  const look = lookOf(species);
  const ppi = ppiFor(l, Math.max(w, 4), coarse);
  const make = (L: number, H: number, paint: Paint, s: number): WoodMaps => {
    const { c, g, img } = canvas(L * ppi, Math.max(4, H * ppi));
    paintBoard(img, { x0: 0, y0: 0, w: img.width, h: img.height }, ppi, look, paint, s, toneOf(seed));
    g.putImageData(img, 0, 0);
    return { map: toTexture(c), bump: bumpOf(c) };
  };
  // a narrow part (a leg, a rail) shows straight grain all round; a wide one shows its sawing on the face
  const narrow = w <= 4.5 && t <= 4.5 && sawn !== "flat";
  const facePaint: Paint = w <= 3.5 ? "quarter" : sawn;
  const edgePaint: Paint = narrow || t <= 2 ? "quarter" : sawn === "flat" ? "quarter" : "flat";
  return { face: make(l, w, facePaint, seed), edge: make(l, t, edgePaint, seed + 3), end: make(w, t, "end", seed + 5) };
}

export function disposeMaps(m: WoodMaps | null | undefined) {
  m?.map.dispose();
  m?.bump.dispose();
}
