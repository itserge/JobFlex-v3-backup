// WOOD STUDIO · A SCENE AS A STILL DRAWING (2026-11-24). The same things a workshop scene is made of (./shopCore),
// drawn once from above and to one side as a small line picture: the picture on each joint's card ("show the
// connections, and I can choose"), and a board's pattern seen from the top ("to get this and this"). Solids only —
// boxes, shapes pushed through, cylinders — with flat shading; lines and name tags are left to the moving 3D. Pure
// (it returns the SVG's text).

import { lookOf } from "./species";
import type { Panel } from "./geometry";
import { poseAt, type Shot, type Thing, type V3 } from "./shopCore";

type Face = { pts: V3[]; color: string; depth: number; shade: number };

const hexRgb = (hex: string): [number, number, number] => {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};
const rgbHex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`;

/** A wood's colour for a drawing: between its early and late wood. */
export function woodColor(species: string): string {
  const l = lookOf(species);
  const a = hexRgb(l.early);
  const b = hexRgb(l.late);
  const k = 0.25 + 0.3 * l.contrast;
  return rgbHex(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k);
}

function rotate(v: V3, r: V3 | null): V3 {
  if (!r) return v;
  const [ax, ay, az] = r.map((d) => (d * Math.PI) / 180);
  let [x, y, z] = v;
  // the same order the 3D turns things in: about z, then y, then x
  [x, y] = [x * Math.cos(az) - y * Math.sin(az), x * Math.sin(az) + y * Math.cos(az)];
  [x, z] = [x * Math.cos(ay) + z * Math.sin(ay), -x * Math.sin(ay) + z * Math.cos(ay)];
  [y, z] = [y * Math.cos(ax) - z * Math.sin(ax), y * Math.sin(ax) + z * Math.cos(ax)];
  return [x, y, z];
}

const VIEW: V3 = [0.5, 0.62, 0.6];

function facesOf(th: Thing, t: number): Face[] {
  if (th.kind !== "wood" && th.kind !== "solid") return [];
  const pose = poseAt(th.keys, t);
  if (pose.o < 0.5) return [];
  const color = th.kind === "wood" ? woodColor(th.species) : th.color;
  const place = (v: V3): V3 => {
    const q = rotate(v, pose.r);
    return [q[0] + pose.p[0], q[1] + pose.p[1], q[2] + pose.p[2]];
  };
  // every solid as a shape pushed through: its outline in two of its axes, its length along the third
  let outline: Array<[number, number]>;
  let depth: number;
  let lift: (u: number, v: number, w: number) => V3;
  if (th.kind === "solid" && th.shape === "cyl") {
    const r = th.size[1] / 2;
    outline = Array.from({ length: 12 }, (_, i): [number, number] => [r * Math.cos((i / 12) * Math.PI * 2), r * Math.sin((i / 12) * Math.PI * 2)]);
    depth = th.size[0];
    const axis = th.axis ?? "y";
    lift = axis === "x" ? (u, v, w) => [w, u, v] : axis === "z" ? (u, v, w) => [u, v, w] : (u, v, w) => [u, w, v];
  } else if (th.kind === "wood" && th.outline) {
    outline = th.outline;
    depth = th.size[2];
    lift = (u, v, w) => [u, v, w];
  } else {
    const [sx, sy, sz] = th.size;
    outline = [[-sx / 2, -sy / 2], [sx / 2, -sy / 2], [sx / 2, sy / 2], [-sx / 2, sy / 2]];
    depth = sz;
    lift = (u, v, w) => [u, v, w];
  }
  const front = outline.map(([u, v]) => place(lift(u, v, depth / 2)));
  const back = outline.map(([u, v]) => place(lift(u, v, -depth / 2)));
  const polys: V3[][] = [front, back.slice().reverse()];
  for (let i = 0; i < outline.length; i++) {
    const j = (i + 1) % outline.length;
    polys.push([front[i], back[i], back[j], front[j]]);
  }
  const out: Face[] = [];
  for (const pts of polys) {
    const a = pts[0];
    const b = pts[1];
    const c = pts[2];
    const n: V3 = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])];
    const len = Math.hypot(n[0], n[1], n[2]) || 1;
    const facing = (n[0] * VIEW[0] + n[1] * VIEW[1] + n[2] * VIEW[2]) / len;
    const cen = pts.reduce((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]] as V3, [0, 0, 0] as V3).map((v) => v / pts.length) as V3;
    // a shape may be wound either way: a face is kept when it looks at the viewer from outside the solid
    const outward = (cen[0] - pose.p[0]) * n[0] + (cen[1] - pose.p[1]) * n[1] + (cen[2] - pose.p[2]) * n[2] >= 0 ? 1 : -1;
    if (facing * outward <= 0.02) continue;
    const ny = (n[1] / len) * outward;
    const nx = (n[0] / len) * outward;
    out.push({ pts, color, depth: cen[0] * VIEW[0] + cen[1] * VIEW[1] + cen[2] * VIEW[2], shade: 0.72 + 0.28 * Math.max(0, ny) + 0.1 * Math.max(0, nx) });
  }
  return out;
}

/** A shot at one moment as an SVG picture, `px` wide. */
export function isoSvg(shot: Shot, t = 0, px = 220, ratio = 0.72): string {
  const faces = shot.things.flatMap((th) => facesOf(th, t)).sort((a, b) => a.depth - b.depth);
  const proj = (p: V3): [number, number] => [(p[0] - p[2]) * 0.866, (p[0] + p[2]) * 0.42 - p[1] * 0.9];
  const all = faces.flatMap((f) => f.pts.map(proj));
  if (!all.length) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" width="${px}"></svg>`;
  const x0 = Math.min(...all.map((p) => p[0]));
  const x1 = Math.max(...all.map((p) => p[0]));
  const y0 = Math.min(...all.map((p) => p[1]));
  const y1 = Math.max(...all.map((p) => p[1]));
  const pad = Math.max(x1 - x0, y1 - y0) * 0.06 + 0.2;
  const w = x1 - x0 + 2 * pad;
  const h = Math.max(y1 - y0 + 2 * pad, w * ratio);
  const oy = y0 - pad - (h - (y1 - y0 + 2 * pad)) / 2;
  const sw = (w / px) * 1.1;
  const body = faces.map((f) => {
    const [r, g, b] = hexRgb(f.color);
    const fill = rgbHex(r * f.shade, g * f.shade, b * f.shade);
    return `<polygon points="${f.pts.map((p) => { const q = proj(p); return `${(q[0] - x0 + pad).toFixed(2)},${(q[1] - oy).toFixed(2)}`; }).join(" ")}" fill="${fill}" stroke="#1a120c" stroke-width="${sw.toFixed(3)}" stroke-linejoin="round"/>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w.toFixed(2)} ${h.toFixed(2)}" width="${px}" height="${Math.round((px * h) / w)}" role="img">${body}</svg>`;
}

/** A glued panel seen from the top: its strips or its end-grain blocks in their woods' colours — the pattern. */
export function patternSvg(p: Panel, px = 260): string {
  const xs = p.outline.map((q) => q[0]);
  const zs = p.outline.map((q) => q[1]);
  const x0 = Math.min(...xs);
  const z0 = Math.min(...zs);
  const L = Math.max(...xs) - x0;
  const W = Math.max(...zs) - z0;
  const cells: string[] = [];
  if (p.look === "end" && p.blocks) for (const b of p.blocks) cells.push(`<rect x="${(b.x0 - x0).toFixed(2)}" y="${(b.z0 - z0).toFixed(2)}" width="${(b.x1 - b.x0).toFixed(2)}" height="${(b.z1 - b.z0).toFixed(2)}" fill="${woodColor(b.species)}" stroke="#2a1d14" stroke-width="${(L / px).toFixed(3)}"/>`);
  else for (const s of p.strips) cells.push(`<rect x="0" y="${(s.z0 - z0).toFixed(2)}" width="${L.toFixed(2)}" height="${(s.z1 - s.z0).toFixed(2)}" fill="${woodColor(s.species)}" stroke="#2a1d14" stroke-width="${(L / px).toFixed(3)}"/>`);
  const clip = p.outline.map(([x, z]) => `${(x - x0).toFixed(2)},${(z - z0).toFixed(2)}`).join(" ");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${(-L * 0.02).toFixed(2)} ${(-W * 0.04).toFixed(2)} ${(L * 1.04).toFixed(2)} ${(W * 1.08).toFixed(2)}" width="${px}" height="${Math.round((px * W * 1.08) / (L * 1.04))}" role="img"><defs><clipPath id="o"><polygon points="${clip}"/></clipPath></defs><g clip-path="url(#o)">${cells.join("")}</g><polygon points="${clip}" fill="none" stroke="#0a0a0a" stroke-width="${((L / px) * 2).toFixed(3)}"/></svg>`;
}
