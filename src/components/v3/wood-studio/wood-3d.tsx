"use client";

// WOOD STUDIO · THE 3D (2026-11-20; hands-on and the build guide 2026-11-24). Draws exactly the parts the plan cuts
// (lib/wood/geometry): every top, slab and board as one solid with its real boards painted in (./wood-textures), its
// edge profile cut as a bevel, end grain on its ends and edge grain on its long edges; every leg, apron and rail as its
// own piece at its own place — tapers, splays, curved (sabre) legs, turned legs and rounded corners included; a steel
// base or hairpin legs as steel, an epoxy river as clear cast resin. Physically based materials under a studio's light.
//
// Three ways it is used:
//   · THE WORKING VIEW: orbit, hover to read a part, click to pick it — the picked part glows and grows HANDLES
//     (lib/wood/handles): drag one and the design's number follows the hand (stretch the top, move the legs, bend them).
//   · THE PHOTO: a higher-resolution render of the same geometry for the client.
//   · THE BUILD GUIDE: a STAGE per step (lib/wood/guide) — parts lit, ghosted, laid out, lifted; a top's boards drawn one
//     by one so they slide together at the glue-up; an end-grain blank sliced and turned; the river poured — each change
//     eased over a second, so the build plays like an animation.

import * as React from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Model, Panel, Placement, Pt, SweepShape } from "@/lib/wood/geometry";
import { sweepRings } from "@/lib/wood/geometry";
import type { WoodDesign } from "@/lib/wood/design";
import type { Handle, HandleKind } from "@/lib/wood/handles";
import { pickGroup } from "@/lib/wood/handles";
import type { Stage, StageItem } from "@/lib/wood/guide";
import { speciesName } from "@/lib/wood/species";
import { fmtIn } from "@/lib/wood/units";
import { finishOf } from "@/lib/wood/consumables";
import { finishTint } from "@/lib/wood/finishing";
import { panelFace, panelSides, partMaps, disposeMaps, setTextureDraft, type WoodMaps } from "./wood-textures";
import { labelSprite } from "./wood-tools-3d";
import s from "./wood-studio.module.css";

/** "white": a shop's product picture — a pure white ground that shows only the piece's soft shadow (2026-11-24). */
export type Backdrop = "white" | "studio" | "warm" | "dark";

export type Wood3DHandle = { photo: (scale?: number) => string | null; reset: () => void };

type Props = {
  model: Model;
  design: WoodDesign;
  labels: Map<string, string>;
  explode: number;
  backdrop: Backdrop;
  quality: "work" | "photo";
  onPick?: (id: string | null) => void;
  ariaLabel?: string;
  /** The picked part: it glows (with every part of its kind). */
  selected?: string | null;
  /** Handles to drag, and what a drag reports: the inches moved along the handle's axis since it was grabbed. */
  handles?: readonly Handle[];
  onHandle?: (id: string, inches: number, phase: "start" | "move" | "end") => void;
  /** Coarse grain while a handle is dragged, so the piece follows the hand. */
  draft?: boolean;
  /** The build guide's scene (null: the working view). */
  stage?: Stage | null;
  /** Taller or shorter than the studio's viewer. */
  height?: number;
};

const BACK: Record<Backdrop, number> = { white: 0xffffff, studio: 0xe9e7e2, warm: 0xefe5d6, dark: 0x2a2928 };
const PICK_GLOW = new THREE.Color(0xff8a3d);
const ACTIVE_GLOW = new THREE.Color(0xffa24a);
/** The handles wear the sheet's own colours (globals.css tokens, read off the page when the 3D is made); these are
 *  only what is drawn before they are read. */
const HANDLE_TOKEN: Record<HandleKind, string> = { stretch: "--accent-bright", move: "--tool-smart", bend: "--tool-deck", round: "--emerald", thick: "--rose" };
const HANDLE_COLOR: Record<HandleKind, string> = { stretch: "#2d6ed7", move: "#6a4bd1", bend: "#a0582a", round: "#3a7d44", thick: "#a83232" };

export type Sheen3D = { roughness: number; clearcoat: number; clearcoatRoughness: number; tint?: number };

export function sheenOf(d: WoodDesign): Sheen3D {
  const f = finishOf(d.finish);
  // the finish changes the wood's colour as well as its shine: an oil deepens it, a water-based film leaves it pale
  const tint = finishTint(d.finish);
  if (f.kind === "none") return { roughness: 0.82, clearcoat: 0, clearcoatRoughness: 0.5, tint };
  if (f.kind === "board-oil" || f.kind === "oil") return { roughness: 0.6, clearcoat: 0.12, clearcoatRoughness: 0.45, tint };
  if (f.kind === "hardwax") return { roughness: 0.55, clearcoat: 0.18, clearcoatRoughness: 0.38, tint };
  const by = { matte: [0.62, 0.15, 0.45], satin: [0.48, 0.4, 0.24], "semi-gloss": [0.36, 0.7, 0.12], gloss: [0.24, 1, 0.04] }[d.sheen];
  return { roughness: by[0], clearcoat: by[1], clearcoatRoughness: by[2], tint };
}

export function woodMat(m: WoodMaps, sh: Sheen3D): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({ map: m.map, bumpMap: m.bump, bumpScale: 0.35, roughness: sh.roughness, metalness: 0, clearcoat: sh.clearcoat, clearcoatRoughness: sh.clearcoatRoughness, specularIntensity: 0.5 });
  // an oil or an oil-based finish deepens and warms the wood; bare wood is a little paler (lib/wood/finishing)
  if (sh.tint !== undefined) mat.color.setRGB(1 - 0.1 * Math.max(0, sh.tint), 1 - 0.17 * Math.max(0, sh.tint), 1 - 0.3 * Math.max(0, sh.tint));
  return mat;
}

function bboxOf(pts: readonly Pt[]) {
  const xs = pts.map((p) => p[0]);
  const zs = pts.map((p) => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
}

/** A convex outline pulled in by `d` (so a bevel grows it back to its true size). */
function inset(pts: readonly Pt[], d: number): Pt[] {
  if (d <= 0) return [...pts];
  const n = pts.length;
  let area = 0;
  for (let i = 0; i < n; i++) area += pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1];
  const sgn = area > 0 ? 1 : -1;
  return pts.map((p, i) => {
    const a = pts[(i - 1 + n) % n];
    const b = pts[(i + 1) % n];
    const n1 = norm2([p[1] - a[1], a[0] - p[0]]);
    const n2 = norm2([b[1] - p[1], p[0] - b[0]]);
    const m = norm2([n1[0] + n2[0], n1[1] + n2[1]]);
    const cos = Math.max(0.3, m[0] * n1[0] + m[1] * n1[1]);
    return [p[0] - (sgn * m[0] * d) / cos, p[1] - (sgn * m[1] * d) / cos] as Pt;
  });
}
function norm2(v: [number, number]): [number, number] {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
}
function convex(pts: readonly Pt[]): boolean {
  let sign = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const c = pts[(i + 2) % pts.length];
    const z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(z) < 1e-9) continue;
    if (!sign) sign = Math.sign(z);
    else if (Math.sign(z) !== sign) return false;
  }
  return true;
}

/** A panel as one solid: outline extruded, the edge profile as a bevel, the face picture on top and bottom, the edge
 *  picture round the sides (long grain where the side runs along the grain, end grain where it crosses it). */
export function panelMesh(p: Panel, coarse: boolean, sh: Sheen3D, owned: Array<{ dispose: () => void }>): THREE.Mesh {
  const bb = bboxOf(p.outline);
  const L = bb.x1 - bb.x0;
  const W = bb.z1 - bb.z0;
  const bevel = convex(p.outline) ? Math.min(p.edgeIn, p.thick / 3) : 0;
  const pts = bevel > 0 ? inset(p.outline, bevel) : p.outline;
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
  const depth = Math.max(0.05, p.thick - 2 * bevel);
  const full = depth + 2 * bevel;
  const along = p.grainAlong === "x";
  const uv = {
    generateTopUV(_g: THREE.ExtrudeGeometry, v: number[], a: number, b: number, c: number) {
      return [a, b, c].map((i) => new THREE.Vector2((v[i * 3] - bb.x0) / L, 1 - (v[i * 3 + 1] - bb.z0) / W));
    },
    generateSideWallUV(_g: THREE.ExtrudeGeometry, v: number[], a: number, b: number, c: number, d: number) {
      const dx = v[b * 3] - v[a * 3];
      const dy = v[b * 3 + 1] - v[a * 3 + 1];
      const longSide = along ? Math.abs(dx) >= Math.abs(dy) : Math.abs(dy) > Math.abs(dx);
      return [a, b, c, d].map((i) => {
        const x = v[i * 3];
        const y = v[i * 3 + 1];
        const z = (v[i * 3 + 2] + bevel) / full;
        return longSide ? new THREE.Vector2((along ? (x - bb.x0) / L : (y - bb.z0) / W), 0.5 + z * 0.5) : new THREE.Vector2((along ? (y - bb.z0) / W : (x - bb.x0) / L), z * 0.5);
      });
    },
  };
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: 0, bevelSegments: p.edge === "chamfer" || p.edge === "underbevel" ? 1 : 3, curveSegments: 4, UVGenerator: uv });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, depth / 2, 0);
  geo.computeVertexNormals();
  owned.push(geo);
  let mats: THREE.Material[];
  if (p.material === "epoxy") {
    const col = new THREE.Color(p.epoxy?.color ?? "#1d6a86");
    const op = p.epoxy?.opacity ?? 0.3;
    // cast resin: clear and glossy, its pigment deepening with the depth the light travels through it
    const m = new THREE.MeshPhysicalMaterial({ color: col.clone().lerp(new THREE.Color(0xffffff), 0.25 * (1 - op)), transmission: 1 - op * 0.6, thickness: p.thick, ior: 1.54, roughness: 0.03, metalness: 0, attenuationColor: col, attenuationDistance: 0.8 + (1 - op) * 6, clearcoat: 1, clearcoatRoughness: 0.02, specularIntensity: 1 });
    owned.push(m);
    mats = [m, m];
  } else {
    const face = panelFace(p, coarse);
    const sides = panelSides(p, coarse);
    const fm = face ? woodMat(face, sh) : new THREE.MeshPhysicalMaterial({ color: 0x9a7a55 });
    const sm = woodMat(sides, sh);
    owned.push(fm, sm, { dispose: () => { disposeMaps(face); disposeMaps(sides); } });
    mats = [fm, sm];
  }
  const mesh = new THREE.Mesh(geo, mats);
  mesh.position.set(p.c[0], p.c[1], p.c[2]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function basis(pl: Placement): THREE.Matrix4 {
  const u = new THREE.Vector3(...pl.u);
  const v = new THREE.Vector3(...pl.v);
  const w = new THREE.Vector3().crossVectors(u, v);
  return new THREE.Matrix4().makeBasis(u, v, w).setPosition(pl.c[0], pl.c[1], pl.c[2]);
}

/** A tapered leg: square from its top end down `straight`, then tapering to `endT × endW`; `align` says which faces
 *  stay plumb (+1 the + face, −1 the − face, 0 both move). Faces grouped as a BoxGeometry's: ±x ends, ±y, ±z sides. */
export function taperGeometry(l: number, t: number, w: number, straight: number, endT: number, endW: number, align: [number, number]): THREE.BufferGeometry {
  const yr = (full: number, end: number, a: number): [number, number] => (a > 0 ? [full / 2 - end, full / 2] : a < 0 ? [-full / 2, -full / 2 + end] : [-end / 2, end / 2]);
  const [yb0, yb1] = yr(t, endT, align[0]);
  const [zb0, zb1] = yr(w, endW, align[1]);
  const xTop = l / 2;
  const xMid = l / 2 - straight;
  const xBot = -l / 2;
  const ring = (x: number, y0: number, y1: number, z0: number, z1: number) => [new THREE.Vector3(x, y0, z0), new THREE.Vector3(x, y1, z0), new THREE.Vector3(x, y1, z1), new THREE.Vector3(x, y0, z1)];
  const rTop = ring(xTop, -t / 2, t / 2, -w / 2, w / 2);
  const rMid = ring(xMid, -t / 2, t / 2, -w / 2, w / 2);
  const rBot = ring(xBot, yb0, yb1, zb0, zb1);
  const pos: number[] = [];
  const uvs: number[] = [];
  const groups: Array<{ start: number; count: number; mat: number }> = [];
  const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, ua: [number, number], ub: [number, number], uc: [number, number], ud: [number, number]) => {
    for (const [p, q] of [[a, ua], [b, ub], [c, uc], [a, ua], [c, uc], [d, ud]] as Array<[THREE.Vector3, [number, number]]>) {
      pos.push(p.x, p.y, p.z);
      uvs.push(q[0], q[1]);
    }
  };
  const U = (x: number) => (x + l / 2) / l;
  const face = (mat: number, pick: (r: THREE.Vector3[]) => [THREE.Vector3, THREE.Vector3], vAcross: (p: THREE.Vector3) => number) => {
    const start = pos.length / 3;
    for (const [hi, lo] of [[rTop, rMid], [rMid, rBot]]) {
      const [a1, b1] = pick(hi);
      const [a2, b2] = pick(lo);
      quad(a2, b2, b1, a1, [U(a2.x), vAcross(a2)], [U(b2.x), vAcross(b2)], [U(b1.x), vAcross(b1)], [U(a1.x), vAcross(a1)]);
    }
    groups.push({ start, count: pos.length / 3 - start, mat });
  };
  const vz = (p: THREE.Vector3) => (p.z + w / 2) / w;
  const vy = (p: THREE.Vector3) => (p.y + t / 2) / t;
  let start = pos.length / 3;
  quad(rTop[0], rTop[3], rTop[2], rTop[1], [0, 0], [1, 0], [1, 1], [0, 1]);
  groups.push({ start, count: 6, mat: 0 });
  start = pos.length / 3;
  quad(rBot[0], rBot[1], rBot[2], rBot[3], [0, 0], [0, 1], [1, 1], [1, 0]);
  groups.push({ start, count: 6, mat: 1 });
  face(2, (r) => [r[1], r[2]], vz);
  face(3, (r) => [r[3], r[0]], vz);
  face(4, (r) => [r[2], r[3]], vy);
  face(5, (r) => [r[0], r[1]], vy);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  for (const gr of groups) g.addGroup(gr.start, gr.count, gr.mat);
  g.computeVertexNormals();
  return g;
}

/** A swept leg (curved, turned, or square with rounded corners): ring by ring down its length, each ring a rounded
 *  square (a circle when its radius is half its size). Group 0: the sides (long grain wrapped round); group 1: the two
 *  ends (end grain). */
export function sweepGeometry(sh: SweepShape, l: number, align: [number, number]): THREE.BufferGeometry {
  const rings = sweepRings(sh, l, align, 26);
  const PER = 7; // points per corner arc
  const N = PER * 4;
  const ringPts = (r: (typeof rings)[number]): Array<[number, number]> => {
    const h = r.size / 2;
    const rad = Math.max(0.0001, Math.min(r.r, h));
    const out: Array<[number, number]> = [];
    const corners: Array<[number, number, number]> = [[h - rad, h - rad, 0], [-h + rad, h - rad, Math.PI / 2], [-h + rad, -h + rad, Math.PI], [h - rad, -h + rad, (3 * Math.PI) / 2]];
    for (const [cy, cz, a0] of corners) for (let i = 0; i < PER; i++) {
      const a = a0 + (i / (PER - 1)) * (Math.PI / 2);
      out.push([r.cy + cy + rad * Math.cos(a), r.cz + cz + rad * Math.sin(a)]);
    }
    return out;
  };
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  rings.forEach((r) => {
    const pts = ringPts(r);
    for (let i = 0; i <= N; i++) {
      const [y, z] = pts[i % N];
      pos.push(r.x, y, z);
      uvs.push((r.x + l / 2) / l, (i / N) * 4);
    }
  });
  const row = N + 1;
  for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < N; i++) {
    const a = k * row + i;
    const b = a + 1;
    const c = a + row;
    const d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const sideCount = idx.length;
  // the two ends: a fan from each end ring's centre
  for (const [k, flip] of [[0, false], [rings.length - 1, true]] as Array<[number, boolean]>) {
    const r = rings[k];
    const centre = pos.length / 3;
    pos.push(r.x, r.cy, r.cz);
    uvs.push(0.5, 0.5);
    const first = pos.length / 3;
    ringPts(r).forEach(([y, z]) => {
      pos.push(r.x, y, z);
      uvs.push(0.5 + (y - r.cy) / (r.size * 1.2), 0.5 + (z - r.cz) / (r.size * 1.2));
    });
    for (let i = 0; i < N; i++) {
      const a = first + i;
      const b = first + ((i + 1) % N);
      if (flip) idx.push(centre, b, a);
      else idx.push(centre, a, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.addGroup(0, sideCount, 0);
  g.addGroup(sideCount, idx.length - sideCount, 1);
  g.computeVertexNormals();
  return g;
}

function steelMat(color: string): THREE.MeshPhysicalMaterial {
  if (color === "raw") return new THREE.MeshPhysicalMaterial({ color: 0x8c8f93, metalness: 1, roughness: 0.38 });
  if (color === "bronze") return new THREE.MeshPhysicalMaterial({ color: 0x6e5236, metalness: 0.85, roughness: 0.42 });
  return new THREE.MeshPhysicalMaterial({ color: 0x1c1d1f, metalness: 0.15, roughness: 0.55, clearcoat: 0.35, clearcoatRoughness: 0.3 });
}

// ── What is drawn, item by item ──────────────────────────────────────────────────────────────────────────────────

type Pose = { pos: THREE.Vector3; quat: THREE.Quaternion };
type Item = {
  /** Stable across rebuilds (the tween carries on): part id + placement, panel id, strip, slice. */
  uid: string;
  /** What the stage and the pick go by: the part's or panel's id. */
  key: string;
  obj: THREE.Object3D;
  base: THREE.Vector3;
  baseQuat: THREE.Quaternion;
  dir: THREE.Vector3;
  strip?: { i: number; n: number };
  /** The epoxy river: poured by scaling it up from the bottom. */
  river?: { thick: number };
  /** An end-grain slice: where it sits as part of the blank, sliced off, turned end grain up. */
  slice?: Record<"blank" | "sliced" | "turned", Pose>;
  /** Shown only in these phases of the end-grain making (the blank's own slices; the rows as they end up). */
  only?: ReadonlyArray<"blank" | "sliced" | "turned">;
};
type Built = { group: THREE.Group; owned: Array<{ dispose: () => void }>; items: Item[]; box: THREE.Box3; mats: Map<string, Set<THREE.Material>>; scale: number };
type BuildOpts = { split: ReadonlySet<string>; endGrain: boolean };

function build(model: Model, design: WoodDesign, labels: Map<string, string>, coarse: boolean, opts: BuildOpts): Built {
  const group = new THREE.Group();
  const owned: Built["owned"] = [];
  const sh = sheenOf(design);
  const items: Item[] = [];
  const mats = new Map<string, Set<THREE.Material>>();
  const own = (key: string, m: THREE.Material | THREE.Material[]) => {
    const set = mats.get(key) ?? new Set<THREE.Material>();
    for (const x of Array.isArray(m) ? m : [m]) set.add(x);
    mats.set(key, set);
  };
  const tag = (obj: THREE.Object3D, id: string, name: string, words: string) => {
    obj.traverse((o) => {
      o.userData = { id, name, words };
    });
  };
  const push = (uid: string, key: string, obj: THREE.Object3D, extra: Partial<Item> = {}) => {
    const c = obj.position.clone();
    const dir = new THREE.Vector3(c.x, 0, c.z);
    if (dir.lengthSq() < 0.01) dir.set(0, -1, 0);
    items.push({ uid, key, obj, base: c, baseQuat: obj.quaternion.clone(), dir, ...extra });
  };
  const size = model.size;
  const scale = Math.max(3, Math.min(16, Math.max(size.l, size.w) * 0.2));
  let room: THREE.Box3 | null = null;
  // ── panels
  for (const p of model.panels) {
    const part = model.parts.find((x) => x.panel === p.id || (p.id.startsWith("bb") && x.id === "breadboard"));
    const words = part ? `${labels.get(part.id) ? `${labels.get(part.id)} · ` : ""}${speciesName(part.species)}, ${fmtIn(p.thick)} thick` : p.material === "epoxy" ? "Epoxy river" : p.name;
    if (p.id === "board" && opts.endGrain && p.blocks?.length) {
      room = buildEndGrain(p, sh, group, owned, items, own);
      continue;
    }
    if (opts.split.has(p.id) && p.material === "wood" && p.look !== "end" && p.strips.length > 1) {
      // the boards one by one (before the top is cut to shape): a rectangle as long as the panel, each its own grain
      const bb = bboxOf(p.outline);
      const L = bb.x1 - bb.x0;
      const cx = (bb.x0 + bb.x1) / 2;
      p.strips.forEach((st, i) => {
        const w = st.z1 - st.z0;
        const maps = partMaps(st.species, L, w, p.thick, st.seed, p.look === "edge" || p.sawn === "quarter" ? "quarter" : "flat", coarse);
        const face = woodMat(maps.face, sh);
        const edge = woodMat(maps.edge, sh);
        const end = woodMat(maps.end, sh);
        owned.push(face, edge, end, { dispose: () => { disposeMaps(maps.face); disposeMaps(maps.edge); disposeMaps(maps.end); } });
        const geo = new THREE.BoxGeometry(L, p.thick, w);
        owned.push(geo);
        const m = [end, end, face, face, edge, edge];
        own(p.id, m);
        const mesh = new THREE.Mesh(geo, m);
        mesh.position.set(p.c[0] + cx, p.c[1], p.c[2] + (st.z0 + st.z1) / 2);
        mesh.castShadow = mesh.receiveShadow = true;
        tag(mesh, p.id, p.name, words);
        group.add(mesh);
        push(`${p.id}~${i}`, p.id, mesh, { strip: { i, n: p.strips.length } });
        items[items.length - 1].dir = new THREE.Vector3(0, 1, 0);
      });
      continue;
    }
    const mesh = panelMesh(p, coarse, sh, owned);
    own(p.id, mesh.material as THREE.Material[]);
    tag(mesh, p.id, p.name, words);
    group.add(mesh);
    push(p.id, p.id, mesh, p.material === "epoxy" ? { river: { thick: p.thick } } : {});
    items[items.length - 1].dir = new THREE.Vector3(0, 1, 0);
  }
  // ── parts
  let seed = 11;
  const steel = new Map<string, THREE.Material>();
  for (const part of model.parts) {
    if (part.panel || !part.placements.length) continue;
    const sw = part.shape.type === "sweep" ? part.shape : null;
    const words = `${labels.get(part.id) ? `${labels.get(part.id)} · ` : ""}${part.material === "steel" ? "Steel" : speciesName(part.species)} · ${sw ? `${fmtIn(sw.size)} square at the top, ${fmtIn(sw.endSize)} at the foot, ${fmtIn(part.l)} long${sw.bendY || sw.bendZ ? ` · sawn from a ${fmtIn(part.t)} × ${fmtIn(part.w)} blank` : ""}` : `${fmtIn(part.t)} × ${fmtIn(part.w)} × ${fmtIn(part.l)}`}`;
    const L = part.drawL ?? part.l;
    const matsFor = (sd: number): THREE.Material[] | THREE.Material => {
      if (part.material === "steel") {
        if (!steel.has(part.species)) {
          const m = steelMat(part.species);
          steel.set(part.species, m);
          owned.push(m);
        }
        return steel.get(part.species)!;
      }
      if (part.material === "rubber") {
        const m = new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.9 });
        owned.push(m);
        return m;
      }
      // a curved leg's picture is the size of its section, not of its blank
      const pw = part.shape.type === "sweep" ? part.shape.size : part.w;
      const pt = part.shape.type === "sweep" ? part.shape.size : part.t;
      const maps = partMaps(part.species, L, pw, pt, sd, part.sawn === "quarter" || part.sawn === "rift" ? "quarter" : "flat", coarse);
      if (part.shape.type === "sweep") {
        for (const t of [maps.face.map, maps.face.bump]) {
          t.wrapT = THREE.RepeatWrapping;
          t.needsUpdate = true;
        }
      }
      const end = woodMat(maps.end, sh);
      const face = woodMat(maps.face, sh);
      const edge = woodMat(maps.edge, sh);
      owned.push(end, face, edge, { dispose: () => { disposeMaps(maps.face); disposeMaps(maps.edge); disposeMaps(maps.end); } });
      return [end, end, face, face, edge, edge];
    };
    const shared = part.seeds ? null : matsFor(seed++);
    const bySeed = new Map<number, THREE.Material[] | THREE.Material>();
    part.placements.forEach((pl, i) => {
      let mats0: THREE.Material[] | THREE.Material = shared ?? (() => {
        const sd = part.seeds![i] ?? seed + i;
        if (!bySeed.has(sd)) bySeed.set(sd, matsFor(sd));
        return bySeed.get(sd)!;
      })();
      let geo: THREE.BufferGeometry;
      if (part.shape.type === "taper") geo = taperGeometry(L, part.t, part.w, part.shape.straightIn, part.shape.endT, part.shape.endW, pl.align ?? [0, 0]);
      else if (part.shape.type === "sweep") {
        geo = sweepGeometry(part.shape, L, pl.align ?? [0, 0]);
        if (Array.isArray(mats0)) mats0 = [mats0[2], mats0[0]];
      } else if (part.shape.type === "rod") {
        geo = new THREE.CylinderGeometry(part.t / 2, part.t / 2, L, 14);
        geo.rotateZ(Math.PI / 2);
      } else if (part.shape.type === "ring") {
        geo = new THREE.TorusGeometry(L / 2, part.t / 2, 12, 72);
        geo.rotateX(Math.PI / 2);
      } else if (part.shape.type === "cylinder") geo = new THREE.CylinderGeometry(part.w / 2, part.w / 2, part.t, part.material === "steel" ? 64 : 24);
      else if (part.shape.type === "outline" && part.shape.plane === "xy") {
        const shape = new THREE.Shape(part.shape.pts.map(([x, y]) => new THREE.Vector2(x, y)));
        const eg = new THREE.ExtrudeGeometry(shape, { depth: part.w, bevelEnabled: false });
        eg.translate(0, 0, -part.w / 2);
        geo = eg;
        if (Array.isArray(mats0)) mats0 = [mats0[4], mats0[2]];
      } else if (part.material === "steel") geo = new RoundedBoxGeometry(L, part.t, part.w, 2, Math.min(part.t, part.w) * 0.12);
      else if (part.radiusIn && part.radiusIn > 0.02) geo = new RoundedBoxGeometry(L, part.t, part.w, 3, Math.min(part.radiusIn, Math.min(part.t, part.w) / 2 - 0.01));
      else geo = new THREE.BoxGeometry(L, part.t, part.w);
      owned.push(geo);
      own(part.id, mats0);
      const mesh = new THREE.Mesh(geo, mats0);
      mesh.applyMatrix4(basis(pl));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      tag(mesh, part.id, part.name, words);
      group.add(mesh);
      push(`${part.id}#${i}`, part.id, mesh);
      const it = items[items.length - 1];
      it.dir.normalize().multiplyScalar(0.9);
      it.dir.y = part.role === "leg" || part.role === "post" || part.role === "foot" || part.role === "fall" ? -0.35 : part.role === "apron" || part.role === "arm" || part.role === "cleat" ? -0.1 : 0;
    });
  }
  const box = new THREE.Box3().setFromObject(group);
  if (room) box.union(room);
  return { group, owned, items, box, mats, scale };
}

/** AN END-GRAIN BOARD BEING MADE: one slice of the blank per row of the board, each with its three poses — part of the
 *  blank, sliced off, turned end grain up in its row. Two sets of slices: the blank's own (every slice alike, as one
 *  blank gives them) shown while it is a blank and while it is sliced; and the rows exactly as the board has them (its
 *  brick, its checkerboard), which take over as the slices turn — so the turned board is the real one. */
function buildEndGrain(p: Panel, sh: ReturnType<typeof sheenOf>, group: THREE.Group, owned: Array<{ dispose: () => void }>, items: Item[], own: (k: string, m: THREE.Material | THREE.Material[]) => void): THREE.Box3 {
  const blocks = p.blocks ?? [];
  const xs = [...new Set(blocks.map((b) => b.x0))].sort((a, b) => a - b);
  const rows = xs.length;
  const rowOf = (r: number) => blocks.filter((b) => b.x0 === xs[r]).sort((a, b) => a.z0 - b.z0);
  const rowL = rows ? blocks[0].x1 - blocks[0].x0 : 1;
  const T = p.thick;
  const sliceT = T + 0.125;
  const feet = p.c[1] - T / 2;
  const L = rows * rowL;
  const gap = 1.1;
  const blankL = rows * sliceT;
  const zs = blocks.map((b) => [b.z0, b.z1]).flat();
  const W = Math.max(...zs) - Math.min(...zs);
  const matCache = new Map<string, THREE.Material[]>();
  const matFor = (sp: string, sd: number) => {
    if (!matCache.has(sp)) {
      const maps = partMaps(sp, 6, 3, 3, sd, "quarter", false);
      const end = woodMat(maps.end, sh);
      const long = woodMat(maps.face, sh);
      owned.push(end, long, { dispose: () => { disposeMaps(maps.face); disposeMaps(maps.edge); disposeMaps(maps.end); } });
      matCache.set(sp, [end, end, long, long, long, long]);
    }
    return matCache.get(sp)!;
  };
  const qFlat = new THREE.Quaternion();
  const qUp = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
  for (let r = 0; r < rows; r++) {
    // every other slice is turned end for end as well as up
    const flip = r % 2 === 1;
    const qFlip = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), flip ? Math.PI : 0);
    const poses = {
      blank: { pos: new THREE.Vector3(-blankL / 2 + (r + 0.5) * sliceT, feet + rowL / 2, 0), quat: qFlat },
      sliced: { pos: new THREE.Vector3(-(blankL + (rows - 1) * gap) / 2 + r * (sliceT + gap) + sliceT / 2, feet + rowL / 2, 0), quat: qFlat },
      turned: { pos: new THREE.Vector3(-L / 2 + (r + 0.5) * rowL, feet + T / 2, 0), quat: qFlip.clone().multiply(qUp) },
    };
    const make = (row: typeof blocks, mirror: boolean): THREE.Group => {
      const g = new THREE.Group();
      for (const b of row) {
        const w = b.z1 - b.z0;
        const geo = new THREE.BoxGeometry(sliceT, rowL, w);
        owned.push(geo);
        const m = matFor(b.species, b.seed);
        own("board", m);
        const mesh = new THREE.Mesh(geo, m);
        // a slice that will be turned end for end holds its blocks mirrored, so that it lands as the board has them
        mesh.position.set(0, 0, (mirror ? -1 : 1) * ((b.z0 + b.z1) / 2));
        mesh.castShadow = mesh.receiveShadow = true;
        g.add(mesh);
      }
      g.traverse((o) => { o.userData = { id: "board", name: "Board", words: "End-grain blocks" }; });
      g.position.copy(poses.blank.pos);
      group.add(g);
      return g;
    };
    items.push({ uid: `eg~${r}`, key: "board", obj: make(rowOf(0), false), base: poses.blank.pos.clone(), baseQuat: new THREE.Quaternion(), dir: new THREE.Vector3(0, 0, 0), slice: poses, only: ["blank", "sliced"] });
    items.push({ uid: `egr~${r}`, key: "board", obj: make(rowOf(r), flip), base: poses.blank.pos.clone(), baseQuat: new THREE.Quaternion(), dir: new THREE.Vector3(0, 0, 0), slice: poses, only: ["turned"] });
  }
  // the room the making needs: the blank sliced apart is the longest it gets
  const half = (blankL + (rows - 1) * gap) / 2;
  return new THREE.Box3(new THREE.Vector3(-half, 0, -W / 2), new THREE.Vector3(half, feet + Math.max(rowL, T), W / 2));
}

// ── The stage: where each item goes, and how it looks ────────────────────────────────────────────────────────────

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function targetOf(it: Item, b: Built, stage: Stage | null, explode: number): { pose: Pose; state: StageItem["state"]; scaleY: number } {
  const st: StageItem = stage ? stage.items[it.uid] ?? stage.items[it.key] ?? stage.rest : { state: "solid", apart: explode };
  const apart = st.apart ?? 0;
  if (it.slice) {
    const ph = stage?.endGrain ?? "turned";
    return { pose: it.slice[ph], state: st.state, scaleY: 1 };
  }
  const pos = it.base.clone();
  const top = b.box.max.y;
  if (it.dir.y === 1) pos.y += top * 0.35 * apart;
  else {
    pos.x += it.dir.x * apart * b.scale;
    pos.y += it.dir.y * apart * 6;
    pos.z += it.dir.z * apart * b.scale;
  }
  pos.y += st.lift ?? 0;
  if (it.strip && stage) pos.z += (it.strip.i - (it.strip.n - 1) / 2) * stage.spread * Math.max(0.6, Math.min(2, b.scale * 0.12));
  let scaleY = 1;
  if (it.river && stage && stage.pour !== null) scaleY = Math.max(0.001, stage.pour);
  if (it.river && scaleY < 1) pos.y -= (it.river.thick / 2) * (1 - scaleY);
  return { pose: { pos, quat: it.baseQuat }, state: st.state, scaleY };
}

/** A material's own look, kept before the stage ghosts or lights it. */
type Orig = { transparent: boolean; opacity: number; depthWrite: boolean; emissive: THREE.Color | null; emissiveIntensity: number };
function origOf(m: THREE.Material): Orig {
  const u = m.userData as { orig?: Orig };
  if (!u.orig) {
    const e = (m as THREE.MeshStandardMaterial).emissive;
    u.orig = { transparent: m.transparent, opacity: m.opacity, depthWrite: m.depthWrite, emissive: e ? e.clone() : null, emissiveIntensity: (m as THREE.MeshStandardMaterial).emissiveIntensity ?? 1 };
  }
  return u.orig;
}
function paint(m: THREE.Material, look: "solid" | "ghost" | "active" | "picked", glow = 0) {
  const o = origOf(m);
  const std = m as THREE.MeshStandardMaterial;
  const u = m.userData as { look?: string };
  if (u.look === look && look !== "active") return;
  u.look = look;
  const wasTransparent = m.transparent;
  if (look === "ghost") {
    m.transparent = true;
    m.opacity = 0.13;
    m.depthWrite = false;
  } else {
    m.transparent = o.transparent;
    m.opacity = o.opacity;
    m.depthWrite = o.depthWrite;
  }
  if (std.emissive) {
    if (look === "active") {
      std.emissive.copy(ACTIVE_GLOW);
      std.emissiveIntensity = glow;
    } else if (look === "picked") {
      std.emissive.copy(PICK_GLOW);
      std.emissiveIntensity = 0.22;
    } else if (o.emissive) {
      std.emissive.copy(o.emissive);
      std.emissiveIntensity = o.emissiveIntensity;
    }
  }
  // only a change of blending needs the material recompiled; the glow is a uniform
  if (wasTransparent !== m.transparent) m.needsUpdate = true;
}

/** A handle's picture: a coloured disc with a white sign for what it does. */
function handleTexture(kind: HandleKind): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 96;
  const g = c.getContext("2d")!;
  g.beginPath();
  g.arc(48, 48, 40, 0, Math.PI * 2);
  g.fillStyle = HANDLE_COLOR[kind];
  g.fill();
  g.lineWidth = 6;
  g.strokeStyle = "#fff";
  g.stroke();
  g.strokeStyle = "#fff";
  g.fillStyle = "#fff";
  g.lineWidth = 6;
  g.lineCap = "round";
  g.lineJoin = "round";
  const arrow = (x1: number, y1: number, x2: number, y2: number) => {
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.stroke();
    const a = Math.atan2(y2 - y1, x2 - x1);
    g.beginPath();
    g.moveTo(x2, y2);
    g.lineTo(x2 - 12 * Math.cos(a - 0.6), y2 - 12 * Math.sin(a - 0.6));
    g.lineTo(x2 - 12 * Math.cos(a + 0.6), y2 - 12 * Math.sin(a + 0.6));
    g.closePath();
    g.fill();
  };
  if (kind === "stretch") {
    arrow(48, 48, 22, 48);
    arrow(48, 48, 74, 48);
  } else if (kind === "move") {
    arrow(48, 48, 48, 22);
    arrow(48, 48, 48, 74);
    arrow(48, 48, 22, 48);
    arrow(48, 48, 74, 48);
  } else if (kind === "bend") {
    g.beginPath();
    g.arc(30, 70, 38, -Math.PI / 2, -0.15);
    g.stroke();
    arrow(64, 60, 68, 68);
  } else if (kind === "round") {
    g.beginPath();
    g.moveTo(26, 70);
    g.lineTo(26, 46);
    g.arcTo(26, 26, 46, 26, 20);
    g.lineTo(70, 26);
    g.stroke();
  } else {
    arrow(48, 48, 48, 22);
    arrow(48, 48, 48, 74);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export const Wood3D = React.forwardRef<Wood3DHandle, Props>(function Wood3D({ model, design, labels, explode, backdrop, quality, onPick, ariaLabel, selected = null, handles, onHandle, draft = false, stage = null, height }, ref) {
  const mount = React.useRef<HTMLDivElement>(null);
  type Api = {
    renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; controls: OrbitControls; key: THREE.DirectionalLight; floor: THREE.Mesh; contact: THREE.Mesh;
    built: Built | null; render: () => void; fit: (keep?: boolean) => void; coarse: boolean;
    handleGroup: THREE.Group; handleTex: Map<HandleKind, THREE.CanvasTexture>; loop: () => void;
    /** Name tags on single pieces (a stage's `tags`), kept over their pieces as they move. */
    tagGroup: THREE.Group; tags: Array<{ uid: string; sprite: THREE.Sprite }>; tagOwned: Array<{ dispose: () => void }>;
  };
  const api = React.useRef<Api | null>(null);
  const [hover, setHover] = React.useState<{ name: string; words: string } | null>(null);
  const [failed, setFailed] = React.useState(false);
  const pickRef = React.useRef(onPick);
  pickRef.current = onPick;
  const handleRef = React.useRef(onHandle);
  handleRef.current = onHandle;
  const handlesRef = React.useRef(handles);
  handlesRef.current = handles;
  // the stage's tween: where each item was when the scene changed, and when it changed
  const tween = React.useRef<{ from: Map<string, { pos: THREE.Vector3; quat: THREE.Quaternion; scaleY: number }>; at: number } | null>(null);
  const stageRef = React.useRef(stage);
  stageRef.current = stage;
  const explodeRef = React.useRef(explode);
  explodeRef.current = explode;
  const selectedRef = React.useRef(selected);
  selectedRef.current = selected;

  React.useEffect(() => {
    const el = mount.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false, alpha: false });
    } catch {
      setFailed(true);
      return;
    }
    const coarse = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.6 : 2));
    renderer.setSize(el.clientWidth || 800, el.clientHeight || 500, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(renderer.domElement);
    renderer.domElement.setAttribute("role", "img");
    renderer.domElement.setAttribute("aria-label", ariaLabel ?? "The piece in 3D");
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(BACK.studio);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.75;
    const camera = new THREE.PerspectiveCamera(32, (el.clientWidth || 800) / (el.clientHeight || 500), 0.5, 4000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.autoRotateSpeed = 1.1;
    const hemi = new THREE.HemisphereLight(0xffffff, 0xb6a88f, 0.55);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff4e6, 2.4);
    key.castShadow = true;
    key.shadow.mapSize.set(coarse ? 1024 : 2048, coarse ? 1024 : 2048);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    scene.add(key, key.target);
    const rim = new THREE.DirectionalLight(0xe6efff, 0.7);
    scene.add(rim);
    const floorMat = new THREE.MeshStandardMaterial({ color: BACK.studio, roughness: 0.95, metalness: 0 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    // on the white ground the floor is unseen: only the shadow that falls on it is drawn
    const shadowMat = new THREE.ShadowMaterial({ opacity: 0.09 });
    floor.userData.lit = floorMat;
    floor.userData.shadow = shadowMat;
    scene.add(floor);
    const cc = document.createElement("canvas");
    cc.width = cc.height = 128;
    const cg = cc.getContext("2d")!;
    const grad = cg.createRadialGradient(64, 64, 4, 64, 64, 64);
    grad.addColorStop(0, "rgba(0,0,0,0.42)");
    grad.addColorStop(0.55, "rgba(0,0,0,0.16)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    cg.fillStyle = grad;
    cg.fillRect(0, 0, 128, 128);
    const contactTex = new THREE.CanvasTexture(cc);
    const contact = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: contactTex, transparent: true, depthWrite: false }));
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = 0.02;
    scene.add(contact);
    const handleGroup = new THREE.Group();
    handleGroup.renderOrder = 999;
    scene.add(handleGroup);
    const handleTex = new Map<HandleKind, THREE.CanvasTexture>();
    const tagGroup = new THREE.Group();
    scene.add(tagGroup);
    const box3 = new THREE.Box3();
    const css = getComputedStyle(el);
    for (const k of Object.keys(HANDLE_TOKEN) as HandleKind[]) {
      const v = css.getPropertyValue(HANDLE_TOKEN[k]).trim();
      if (/^#[0-9a-f]{6}$/i.test(v)) HANDLE_COLOR[k] = v;
    }
    let raf = 0;
    /** One frame: the stage's tween and glow, the orbit's damping, the turn — and another frame while any of it moves. */
    const frame = () => {
      raf = 0;
      const a = api.current;
      let more = controls.update();
      const b = a?.built;
      const st = stageRef.current;
      if (b) {
        const now = performance.now();
        const tw = tween.current;
        const k = tw ? Math.min(1, (now - tw.at) / 950) : 1;
        const e = ease(k);
        const glow = 0.1 + 0.16 * (0.5 + 0.5 * Math.sin(now / 260));
        const looks = new Map<THREE.Material, "solid" | "ghost" | "active" | "picked">();
        const pickedGroup = pickGroup(selectedRef.current);
        for (const it of b.items) {
          const tg = targetOf(it, b, st, explodeRef.current);
          const from = tw?.from.get(it.uid);
          if (from && k < 1) {
            it.obj.position.lerpVectors(from.pos, tg.pose.pos, e);
            it.obj.quaternion.slerpQuaternions(from.quat, tg.pose.quat, e);
            it.obj.scale.y = from.scaleY + (tg.scaleY - from.scaleY) * e;
          } else {
            it.obj.position.copy(tg.pose.pos);
            it.obj.quaternion.copy(tg.pose.quat);
            it.obj.scale.y = tg.scaleY;
          }
          it.obj.visible = tg.state !== "hidden" && (!it.only || it.only.includes(st?.endGrain ?? "turned"));
          const look = tg.state === "ghost" ? "ghost" : tg.state === "active" ? "active" : pickedGroup && pickGroup(it.key) === pickedGroup ? "picked" : "solid";
          for (const m of b.mats.get(it.key) ?? []) if (!looks.has(m) || look === "active") looks.set(m, look);
        }
        for (const [m, look] of looks) paint(m, look, glow);
        if (tw && k < 1) more = true;
        if (st && st.items && [...looks.values()].includes("active")) more = true;
        if (tw && k >= 1) tween.current = null;
        if (a) for (const tg of a.tags) {
          const it = b.items.find((x) => x.uid === tg.uid) ?? b.items.find((x) => x.key === tg.uid);
          tg.sprite.visible = !!it && it.obj.visible;
          if (it) {
            box3.setFromObject(it.obj);
            tg.sprite.position.set((box3.min.x + box3.max.x) / 2, box3.max.y + 1.6, (box3.min.z + box3.max.z) / 2);
          }
        }
        renderer.shadowMap.needsUpdate = true;
      }
      renderer.render(scene, camera);
      // one frame at a time: the orbit control's own "change" (fired from update() above) may already have asked for
      // the next one — asking again would double the frames every tick
      if ((more || controls.autoRotate) && !raf) raf = requestAnimationFrame(frame);
    };
    const render = () => {
      if (raf) return;
      raf = requestAnimationFrame(frame);
    };
    const fit = (keep = false) => {
      const b = api.current?.built?.box;
      if (!b || b.isEmpty()) return;
      const size = b.getSize(new THREE.Vector3());
      const centre = b.getCenter(new THREE.Vector3());
      const radius = b.getBoundingSphere(new THREE.Sphere()).radius * 1.04 + 1;
      const vfov = (camera.fov * Math.PI) / 180;
      const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
      // the sphere round a table is mostly air above and below it: stand a little nearer than the sphere asks
      const dist = (radius / Math.sin(Math.min(vfov, hfov) / 2)) * 0.88;
      controls.target.set(centre.x, Math.max(centre.y * 0.8, size.y * 0.35), centre.z);
      const flat = size.y < Math.max(size.x, size.z) * 0.22;
      if (!keep) camera.position.set(centre.x + dist * (flat ? 0.3 : 0.62), centre.y + dist * (flat ? 0.6 : 0.46), centre.z + dist * (flat ? 0.74 : 0.64));
      controls.minDistance = radius * 0.4;
      controls.maxDistance = dist * 3;
      camera.near = Math.max(0.2, dist / 200);
      camera.far = dist * 20;
      camera.updateProjectionMatrix();
      const span = Math.max(size.x, size.z) * 1.4 + 20;
      key.position.set(centre.x - span * 0.55, span * 1.15, centre.z + span * 0.4);
      key.target.position.copy(centre);
      const sc = key.shadow.camera;
      sc.left = sc.bottom = -span;
      sc.right = sc.top = span;
      sc.near = 1;
      sc.far = span * 4;
      sc.updateProjectionMatrix();
      rim.position.set(centre.x + span * 0.6, span * 0.6, centre.z - span * 0.9);
      contact.scale.set(size.x * 1.35 + 6, size.z * 1.35 + 6, 1);
      // the light comes from the front left: the soft shadow lies a little to the back right
      contact.position.set(centre.x + size.x * 0.05, 0.02, centre.z - size.z * 0.08);
      renderer.shadowMap.needsUpdate = true;
      render();
    };
    controls.addEventListener("change", render);
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      render();
    });
    ro.observe(el);
    // hover, pick, and dragging a handle
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let last = 0;
    const toNdc = (e: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
    };
    const hit = (e: PointerEvent): THREE.Object3D | null => {
      toNdc(e);
      const g = api.current?.built?.group;
      if (!g) return null;
      return ray.intersectObjects(g.children, true).find((x) => x.object.visible && (x.object as THREE.Mesh).material && !((x.object as THREE.Mesh).material as THREE.Material).transparent)?.object ?? null;
    };
    const hitHandle = (e: PointerEvent): string | null => {
      toNdc(e);
      return (ray.intersectObjects(handleGroup.children, false)[0]?.object.userData.handle as string | undefined) ?? null;
    };
    /** Pixels on screen for one inch along the axis at the handle, and the screen direction of the axis. */
    const screenAxis = (h: Handle): { dir: THREE.Vector2; px: number } => {
      const r = renderer.domElement.getBoundingClientRect();
      const a = new THREE.Vector3(...h.at).project(camera);
      const b = new THREE.Vector3(h.at[0] + h.axis[0], h.at[1] + h.axis[1], h.at[2] + h.axis[2]).project(camera);
      const v = new THREE.Vector2(((b.x - a.x) * r.width) / 2, (-(b.y - a.y) * r.height) / 2);
      const px = v.length();
      return { dir: px > 0.5 ? v.divideScalar(px) : new THREE.Vector2(0, -1), px: Math.max(1.5, px) };
    };
    let drag: { id: string; x: number; y: number; dir: THREE.Vector2; px: number; inches: number; pending: boolean } | null = null;
    const onMove = (e: PointerEvent) => {
      if (drag) {
        const d = new THREE.Vector2(e.clientX - drag.x, e.clientY - drag.y);
        drag.inches = d.dot(drag.dir) / drag.px;
        if (!drag.pending) {
          drag.pending = true;
          requestAnimationFrame(() => {
            if (!drag) return;
            drag.pending = false;
            handleRef.current?.(drag.id, drag.inches, "move");
          });
        }
        return;
      }
      const now = performance.now();
      if (now - last < 60 || e.buttons) return;
      last = now;
      const hid = hitHandle(e);
      if (hid) {
        const h = handlesRef.current?.find((x) => x.id === hid);
        renderer.domElement.style.cursor = "grab";
        setHover(h ? { name: h.label, words: "drag it" } : null);
        return;
      }
      renderer.domElement.style.cursor = "";
      const o = hit(e);
      setHover(o?.userData?.name ? { name: o.userData.name, words: o.userData.words } : null);
    };
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => {
      const hid = handlesRef.current?.length ? hitHandle(e) : null;
      const h = hid ? handlesRef.current?.find((x) => x.id === hid) : null;
      if (h) {
        e.preventDefault();
        e.stopPropagation();
        controls.enabled = false;
        const sa = screenAxis(h);
        drag = { id: h.id, x: e.clientX, y: e.clientY, dir: sa.dir, px: sa.px, inches: 0, pending: false };
        renderer.domElement.setPointerCapture?.(e.pointerId);
        renderer.domElement.style.cursor = "grabbing";
        handleRef.current?.(h.id, 0, "start");
        down = null;
        return;
      }
      down = { x: e.clientX, y: e.clientY };
    };
    const onUp = (e: PointerEvent) => {
      if (drag) {
        const d = drag;
        drag = null;
        controls.enabled = true;
        renderer.domElement.releasePointerCapture?.(e.pointerId);
        renderer.domElement.style.cursor = "";
        handleRef.current?.(d.id, d.inches, "end");
        return;
      }
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
      const o = hit(e);
      pickRef.current?.(o?.userData?.id ?? null);
    };
    const onLeave = () => setHover(null);
    // the capture phase: a handle is grabbed before the orbit control sees the press
    renderer.domElement.addEventListener("pointerdown", onDown, { capture: true });
    renderer.domElement.addEventListener("pointermove", onMove);
    renderer.domElement.addEventListener("pointerup", onUp);
    renderer.domElement.addEventListener("pointercancel", onUp);
    renderer.domElement.addEventListener("pointerleave", onLeave);
    api.current = { renderer, scene, camera, controls, key, floor, contact, built: null, render, fit, coarse, handleGroup, handleTex, loop: render, tagGroup, tags: [], tagOwned: [] };
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onDown, { capture: true });
      renderer.domElement.removeEventListener("pointermove", onMove);
      renderer.domElement.removeEventListener("pointerup", onUp);
      renderer.domElement.removeEventListener("pointercancel", onUp);
      renderer.domElement.removeEventListener("pointerleave", onLeave);
      controls.dispose();
      const b = api.current?.built;
      if (b) for (const o of b.owned) o.dispose();
      for (const t of handleTex.values()) t.dispose();
      for (const o of api.current?.tagOwned ?? []) o.dispose();
      for (const c of handleGroup.children) {
        const m = c as THREE.Sprite | THREE.Line;
        (m.material as THREE.Material).dispose();
        if ("geometry" in m && m.geometry) m.geometry.dispose();
      }
      env.dispose();
      pmrem.dispose();
      contactTex.dispose();
      floorMat.dispose();
      shadowMat.dispose();
      floor.geometry.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
      api.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- built once; the model is drawn by the effects below
  }, []);

  // the model: rebuilt a frame after a change, so typing in a field never waits for the painting of the grain
  const first = React.useRef(true);
  const lastRadius = React.useRef(0);
  const splitKey = stage ? stage.split.join(",") : "";
  const egOn = !!stage?.endGrain;
  React.useEffect(() => {
    const a = api.current;
    if (!a) return;
    const id = requestAnimationFrame(() => {
      const old = a.built;
      setTextureDraft(draft);
      const next = build(model, design, labels, a.coarse, { split: new Set(splitKey ? splitKey.split(",") : []), endGrain: egOn });
      setTextureDraft(false);
      // carry each item on from where it was, so a rebuilt scene keeps easing instead of jumping
      if (old && stageRef.current) {
        const from = new Map<string, { pos: THREE.Vector3; quat: THREE.Quaternion; scaleY: number }>();
        for (const it of old.items) from.set(it.uid, { pos: it.obj.position.clone(), quat: it.obj.quaternion.clone(), scaleY: it.obj.scale.y });
        for (const it of next.items) {
          const f = from.get(it.uid);
          if (f) {
            it.obj.position.copy(f.pos);
            it.obj.quaternion.copy(f.quat);
          }
        }
        tween.current = { from, at: tween.current?.at ?? performance.now() };
      }
      if (old) {
        a.scene.remove(old.group);
        for (const o of old.owned) o.dispose();
      }
      a.scene.add(next.group);
      a.built = next;
      const r = next.box.isEmpty() ? 0 : next.box.getBoundingSphere(new THREE.Sphere()).radius;
      const same = lastRadius.current > 0 && r / lastRadius.current > 0.7 && r / lastRadius.current < 1.4;
      a.fit(!first.current && (same || !!stageRef.current));
      lastRadius.current = r;
      first.current = false;
      a.render();
    });
    return () => cancelAnimationFrame(id);
  }, [model, design, labels, draft, splitKey, egOn]);

  // a new stage eases every item from where it is to where the stage puts it
  React.useEffect(() => {
    const a = api.current;
    if (!a?.built) return;
    const from = new Map<string, { pos: THREE.Vector3; quat: THREE.Quaternion; scaleY: number }>();
    for (const it of a.built.items) from.set(it.uid, { pos: it.obj.position.clone(), quat: it.obj.quaternion.clone(), scaleY: it.obj.scale.y });
    tween.current = { from, at: performance.now() };
    a.controls.autoRotate = !!stage?.spin;
    // the stage's name tags
    for (const tg of a.tags) a.tagGroup.remove(tg.sprite);
    for (const o of a.tagOwned) o.dispose();
    a.tagOwned = [];
    a.tags = (stage?.tags ?? []).map((tg) => {
      const sprite = labelSprite(tg.text, "ink", a.tagOwned);
      a.tagGroup.add(sprite);
      return { uid: tg.uid, sprite };
    });
    a.render();
  }, [stage]);

  React.useEffect(() => {
    api.current?.render();
  }, [explode, selected]);

  // the handles: a disc per handle, always on top, and a faint line along the way it moves
  React.useEffect(() => {
    const a = api.current;
    if (!a) return;
    for (const c of [...a.handleGroup.children]) {
      a.handleGroup.remove(c);
      const m = c as THREE.Sprite | THREE.Line;
      (m.material as THREE.Material).dispose();
      if (m instanceof THREE.Line) m.geometry.dispose();
    }
    for (const h of handles ?? []) {
      if (!a.handleTex.has(h.kind)) a.handleTex.set(h.kind, handleTexture(h.kind));
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: a.handleTex.get(h.kind)!, depthTest: false, depthWrite: false, sizeAttenuation: false, transparent: true }));
      sp.scale.set(0.044, 0.044, 1);
      sp.position.set(...h.at);
      sp.renderOrder = 1000;
      sp.userData = { handle: h.id };
      a.handleGroup.add(sp);
      const reach = 3;
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(h.at[0] - h.axis[0] * reach, h.at[1] - h.axis[1] * reach, h.at[2] - h.axis[2] * reach), new THREE.Vector3(h.at[0] + h.axis[0] * reach, h.at[1] + h.axis[1] * reach, h.at[2] + h.axis[2] * reach)]);
      const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: HANDLE_COLOR[h.kind], depthTest: false, transparent: true, opacity: 0.55 }));
      line.renderOrder = 999;
      a.handleGroup.add(line);
    }
    a.render();
  }, [handles]);

  React.useEffect(() => {
    const a = api.current;
    if (!a) return;
    const c = BACK[backdrop];
    a.scene.background = new THREE.Color(c);
    (a.floor.userData.lit as THREE.MeshStandardMaterial).color.set(c);
    a.floor.material = backdrop === "white" ? (a.floor.userData.shadow as THREE.Material) : (a.floor.userData.lit as THREE.Material);
    a.scene.environmentIntensity = backdrop === "dark" ? 0.45 : backdrop === "white" ? 0.95 : 0.75;
    a.renderer.toneMappingExposure = backdrop === "dark" ? 1.15 : backdrop === "white" ? 1.12 : 1.05;
    (a.contact.material as THREE.MeshBasicMaterial).opacity = backdrop === "white" ? 0.7 : 1;
    a.renderer.shadowMap.needsUpdate = true;
    a.render();
  }, [backdrop]);

  React.useEffect(() => {
    const a = api.current;
    if (!a) return;
    const size = quality === "photo" ? (a.coarse ? 2048 : 4096) : a.coarse ? 1024 : 2048;
    a.key.shadow.mapSize.set(size, size);
    a.key.shadow.map?.dispose();
    a.key.shadow.map = null;
    a.renderer.shadowMap.needsUpdate = true;
    a.render();
  }, [quality]);

  React.useImperativeHandle(ref, () => ({
    photo: (scale = 2) => {
      const a = api.current;
      if (!a) return null;
      const pr = a.renderer.getPixelRatio();
      a.handleGroup.visible = false;
      a.renderer.setPixelRatio(Math.min(4, (window.devicePixelRatio || 1) * scale));
      a.renderer.setSize(mount.current?.clientWidth || 800, mount.current?.clientHeight || 500, false);
      a.renderer.shadowMap.needsUpdate = true;
      a.renderer.render(a.scene, a.camera);
      const url = a.renderer.domElement.toDataURL("image/png");
      a.renderer.setPixelRatio(pr);
      a.renderer.setSize(mount.current?.clientWidth || 800, mount.current?.clientHeight || 500, false);
      a.handleGroup.visible = true;
      a.render();
      return url;
    },
    reset: () => api.current?.fit(false),
  }));

  if (failed) return <div className={s.stage}><p className={s.hint} style={{ padding: 16 }}>This browser cannot draw 3D (WebGL is off). The cut list, the plan and the price still work.</p></div>;
  return (
    <div ref={mount} className={s.stage} data-wood-3d="" style={height ? { height } : undefined}>
      {hover ? (
        <div className={s.hover} data-wood-hover="">
          <b>{hover.name}</b> · {hover.words}
        </div>
      ) : null}
    </div>
  );
});

