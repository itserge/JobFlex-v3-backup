"use client";

// WOOD STUDIO · THE 3D (2026-11-20). Draws exactly the parts the plan cuts (lib/wood/geometry): every top, slab and
// board as one solid with its real boards painted in (./wood-textures), its edge profile cut as a bevel, end grain on
// its ends and edge grain on its long edges; every leg, apron and rail as its own piece at its own place, tapers and
// splays included; a steel base as steel, an epoxy river as clear cast resin. Physically based materials under a
// studio's light (an HDR-like room for reflections, a soft key light, contact shadows), the finish's sheen as a clear
// coat. Two modes: the working view (orbit, hover to read a part, pull it apart to see how it goes together) and the
// photo (a higher-resolution render of the same geometry for the client). Renders on demand only.

import * as React from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Model, Panel, Placement, Pt } from "@/lib/wood/geometry";
import type { WoodDesign } from "@/lib/wood/design";
import { speciesName } from "@/lib/wood/species";
import { fmtIn } from "@/lib/wood/units";
import { finishOf } from "@/lib/wood/consumables";
import { panelFace, panelSides, partMaps, disposeMaps, type WoodMaps } from "./wood-textures";
import s from "./wood-studio.module.css";

export type Backdrop = "studio" | "warm" | "dark";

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
};

const BACK: Record<Backdrop, number> = { studio: 0xe9e7e2, warm: 0xefe5d6, dark: 0x2a2928 };

function sheenOf(d: WoodDesign): { roughness: number; clearcoat: number; clearcoatRoughness: number } {
  const f = finishOf(d.finish);
  if (f.kind === "none") return { roughness: 0.82, clearcoat: 0, clearcoatRoughness: 0.5 };
  if (f.kind === "board-oil" || f.kind === "oil") return { roughness: 0.6, clearcoat: 0.12, clearcoatRoughness: 0.45 };
  if (f.kind === "hardwax") return { roughness: 0.55, clearcoat: 0.18, clearcoatRoughness: 0.38 };
  const by = { matte: [0.62, 0.15, 0.45], satin: [0.48, 0.4, 0.24], "semi-gloss": [0.36, 0.7, 0.12], gloss: [0.24, 1, 0.04] }[d.sheen];
  return { roughness: by[0], clearcoat: by[1], clearcoatRoughness: by[2] };
}

function woodMat(m: WoodMaps, sh: ReturnType<typeof sheenOf>): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({ map: m.map, bumpMap: m.bump, bumpScale: 0.35, roughness: sh.roughness, metalness: 0, clearcoat: sh.clearcoat, clearcoatRoughness: sh.clearcoatRoughness, specularIntensity: 0.5 });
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
function panelMesh(p: Panel, coarse: boolean, sh: ReturnType<typeof sheenOf>, owned: Array<{ dispose: () => void }>): THREE.Mesh {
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
function taperGeometry(l: number, t: number, w: number, straight: number, endT: number, endW: number, align: [number, number]): THREE.BufferGeometry {
  const yr = (full: number, end: number, a: number): [number, number] => (a > 0 ? [full / 2 - end, full / 2] : a < 0 ? [-full / 2, -full / 2 + end] : [-end / 2, end / 2]);
  const [yb0, yb1] = yr(t, endT, align[0]);
  const [zb0, zb1] = yr(w, endW, align[1]);
  const xTop = l / 2;
  const xMid = l / 2 - straight;
  const xBot = -l / 2;
  // rings of four corners: top, start of taper, bottom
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
  // +x and −x ends
  let start = pos.length / 3;
  quad(rTop[0], rTop[3], rTop[2], rTop[1], [0, 0], [1, 0], [1, 1], [0, 1]);
  groups.push({ start, count: 6, mat: 0 });
  start = pos.length / 3;
  quad(rBot[0], rBot[1], rBot[2], rBot[3], [0, 0], [0, 1], [1, 1], [1, 0]);
  groups.push({ start, count: 6, mat: 1 });
  face(2, (r) => [r[1], r[2]], vz); // +y
  face(3, (r) => [r[3], r[0]], vz); // −y
  face(4, (r) => [r[2], r[3]], vy); // +z
  face(5, (r) => [r[0], r[1]], vy); // −z
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  for (const gr of groups) g.addGroup(gr.start, gr.count, gr.mat);
  g.computeVertexNormals();
  return g;
}

function steelMat(color: string): THREE.MeshPhysicalMaterial {
  if (color === "raw") return new THREE.MeshPhysicalMaterial({ color: 0x8c8f93, metalness: 1, roughness: 0.38 });
  if (color === "bronze") return new THREE.MeshPhysicalMaterial({ color: 0x6e5236, metalness: 0.85, roughness: 0.42 });
  return new THREE.MeshPhysicalMaterial({ color: 0x1c1d1f, metalness: 0.15, roughness: 0.55, clearcoat: 0.35, clearcoatRoughness: 0.3 });
}

type Built = { group: THREE.Group; owned: Array<{ dispose: () => void }>; items: Array<{ obj: THREE.Object3D; base: THREE.Vector3; dir: THREE.Vector3 }>; box: THREE.Box3 };

function build(model: Model, design: WoodDesign, labels: Map<string, string>, coarse: boolean): Built {
  const group = new THREE.Group();
  const owned: Built["owned"] = [];
  const sh = sheenOf(design);
  const items: Built["items"] = [];
  const tag = (obj: THREE.Object3D, id: string, name: string, words: string) => {
    obj.userData = { id, name, words };
    obj.traverse((o) => {
      o.userData = { id, name, words };
    });
  };
  for (const p of model.panels) {
    const mesh = panelMesh(p, coarse, sh, owned);
    const part = model.parts.find((x) => x.panel === p.id || (p.id.startsWith("bb") && x.id === "breadboard"));
    tag(mesh, p.id, p.name, part ? `${labels.get(part.id) ? `${labels.get(part.id)} · ` : ""}${speciesName(part.species)}, ${fmtIn(p.thick)} thick` : p.material === "epoxy" ? "Epoxy river" : p.name);
    group.add(mesh);
    items.push({ obj: mesh, base: mesh.position.clone(), dir: new THREE.Vector3(0, 1, 0) });
  }
  let seed = 11;
  const steel = new Map<string, THREE.Material>();
  for (const part of model.parts) {
    if (part.panel || !part.placements.length) continue;
    const words = `${labels.get(part.id) ? `${labels.get(part.id)} · ` : ""}${part.material === "steel" ? "Steel" : speciesName(part.species)} · ${fmtIn(part.t)} × ${fmtIn(part.w)} × ${fmtIn(part.l)}`;
    const L = part.drawL ?? part.l;
    let mats: THREE.Material[] | THREE.Material;
    if (part.material === "steel") {
      const key = part.species;
      if (!steel.has(key)) {
        const m = steelMat(key);
        steel.set(key, m);
        owned.push(m);
      }
      mats = steel.get(key)!;
    } else if (part.material === "rubber") {
      mats = new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.9 });
      owned.push(mats);
    } else {
      const maps = partMaps(part.species, L, part.w, part.t, seed++, part.sawn === "quarter" || part.sawn === "rift" ? "quarter" : "flat", coarse);
      const end = woodMat(maps.end, sh);
      const face = woodMat(maps.face, sh);
      const edge = woodMat(maps.edge, sh);
      owned.push(end, face, edge, { dispose: () => { disposeMaps(maps.face); disposeMaps(maps.edge); disposeMaps(maps.end); } });
      mats = [end, end, face, face, edge, edge];
    }
    part.placements.forEach((pl, i) => {
      let geo: THREE.BufferGeometry;
      let use: THREE.Material[] | THREE.Material = mats;
      if (part.shape.type === "taper") geo = taperGeometry(L, part.t, part.w, part.shape.straightIn, part.shape.endT, part.shape.endW, pl.align ?? [0, 0]);
      else if (part.shape.type === "cylinder") geo = new THREE.CylinderGeometry(part.w / 2, part.w / 2, part.t, 24);
      else if (part.shape.type === "outline" && part.shape.plane === "xy") {
        const shape = new THREE.Shape(part.shape.pts.map(([x, y]) => new THREE.Vector2(x, y)));
        const eg = new THREE.ExtrudeGeometry(shape, { depth: part.w, bevelEnabled: false });
        eg.translate(0, 0, -part.w / 2);
        // caps are the side's top and bottom edges; the walls its faces: the face picture on the walls
        geo = eg;
        if (Array.isArray(mats)) use = [mats[4], mats[2]];
      } else if (part.material === "steel") geo = new RoundedBoxGeometry(L, part.t, part.w, 2, Math.min(part.t, part.w) * 0.12);
      else geo = new THREE.BoxGeometry(L, part.t, part.w);
      owned.push(geo);
      const mesh = new THREE.Mesh(geo, use);
      mesh.applyMatrix4(basis(pl));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      tag(mesh, part.id, part.name, words);
      group.add(mesh);
      const c = mesh.position.clone();
      const dir = new THREE.Vector3(c.x, 0, c.z);
      if (dir.lengthSq() < 0.01) dir.set(0, -1, 0);
      dir.normalize().multiplyScalar(0.9);
      dir.y = part.role === "leg" || part.role === "post" || part.role === "foot" ? -0.35 : part.role === "apron" || part.role === "arm" || part.role === "cleat" ? -0.1 : 0;
      items.push({ obj: mesh, base: c, dir });
      void i;
    });
  }
  const box = new THREE.Box3().setFromObject(group);
  return { group, owned, items, box };
}

export const Wood3D = React.forwardRef<Wood3DHandle, Props>(function Wood3D({ model, design, labels, explode, backdrop, quality, onPick, ariaLabel }, ref) {
  const mount = React.useRef<HTMLDivElement>(null);
  const api = React.useRef<{ renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; controls: OrbitControls; key: THREE.DirectionalLight; floor: THREE.Mesh; contact: THREE.Mesh; built: Built | null; render: () => void; fit: (keep?: boolean) => void; coarse: boolean } | null>(null);
  const [hover, setHover] = React.useState<{ name: string; words: string } | null>(null);
  const [failed, setFailed] = React.useState(false);
  const pickRef = React.useRef(onPick);
  pickRef.current = onPick;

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
    scene.add(floor);
    // a soft contact shadow under the piece: a blurred dark disc, the darkness where the piece meets the floor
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
    let raf = 0;
    const render = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const moving = controls.update();
        renderer.render(scene, camera);
        if (moving) render();
      });
    };
    const fit = (keep = false) => {
      const b = api.current?.built?.box;
      if (!b || b.isEmpty()) return;
      const size = b.getSize(new THREE.Vector3());
      const centre = b.getCenter(new THREE.Vector3());
      const radius = b.getBoundingSphere(new THREE.Sphere()).radius * 1.04 + 1;
      // fit the bounding sphere in the narrower of the two fields of view: a tall viewer is narrow
      const vfov = (camera.fov * Math.PI) / 180;
      const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
      const dist = radius / Math.sin(Math.min(vfov, hfov) / 2);
      controls.target.set(centre.x, Math.max(centre.y * 0.8, size.y * 0.35), centre.z);
      if (!keep) camera.position.set(centre.x + dist * 0.62, centre.y + dist * 0.46, centre.z + dist * 0.64);
      controls.minDistance = radius * 0.6;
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
      contact.position.set(centre.x, 0.02, centre.z);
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
    // hover and pick
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let last = 0;
    const hit = (e: PointerEvent): THREE.Object3D | null => {
      const r = renderer.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const g = api.current?.built?.group;
      if (!g) return null;
      return ray.intersectObjects(g.children, true)[0]?.object ?? null;
    };
    const onMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - last < 60 || e.buttons) return;
      last = now;
      const o = hit(e);
      setHover(o?.userData?.name ? { name: o.userData.name, words: o.userData.words } : null);
    };
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
      const o = hit(e);
      pickRef.current?.(o?.userData?.id ?? null);
    };
    const onLeave = () => setHover(null);
    renderer.domElement.addEventListener("pointermove", onMove);
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);
    renderer.domElement.addEventListener("pointerleave", onLeave);
    api.current = { renderer, scene, camera, controls, key, floor, contact, built: null, render, fit, coarse };
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointermove", onMove);
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      renderer.domElement.removeEventListener("pointerleave", onLeave);
      controls.dispose();
      const b = api.current?.built;
      if (b) for (const o of b.owned) o.dispose();
      env.dispose();
      pmrem.dispose();
      contactTex.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      api.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- built once; the model is drawn by the effect below
  }, []);

  // the model: rebuilt a frame after a change, so typing in a field never waits for the painting of the grain
  const first = React.useRef(true);
  const lastRadius = React.useRef(0);
  React.useEffect(() => {
    const a = api.current;
    if (!a) return;
    const id = requestAnimationFrame(() => {
      const old = a.built;
      const next = build(model, design, labels, a.coarse);
      if (old) {
        a.scene.remove(old.group);
        for (const o of old.owned) o.dispose();
      }
      a.scene.add(next.group);
      a.built = next;
      // keep the view while the piece is edited; frame it again when it is a different piece (a board after a table)
      const r = next.box.isEmpty() ? 0 : next.box.getBoundingSphere(new THREE.Sphere()).radius;
      const same = lastRadius.current > 0 && r / lastRadius.current > 0.7 && r / lastRadius.current < 1.4;
      a.fit(!first.current && same);
      lastRadius.current = r;
      first.current = false;
    });
    return () => cancelAnimationFrame(id);
  }, [model, design, labels]);

  React.useEffect(() => {
    const a = api.current;
    if (!a?.built) return;
    const top = a.built.box.max.y;
    for (const it of a.built.items) {
      const lift = it.dir.y === 1 ? top * 0.35 * explode : 0;
      it.obj.position.set(it.base.x + it.dir.x * explode * 14, it.base.y + lift + (it.dir.y < 1 ? it.dir.y * explode * 6 : 0), it.base.z + it.dir.z * explode * 14);
    }
    a.renderer.shadowMap.needsUpdate = true;
    a.render();
  }, [explode, model]);

  React.useEffect(() => {
    const a = api.current;
    if (!a) return;
    const c = BACK[backdrop];
    a.scene.background = new THREE.Color(c);
    (a.floor.material as THREE.MeshStandardMaterial).color.set(c);
    a.scene.environmentIntensity = backdrop === "dark" ? 0.45 : 0.75;
    a.renderer.toneMappingExposure = backdrop === "dark" ? 1.15 : 1.05;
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
      a.renderer.setPixelRatio(Math.min(4, (window.devicePixelRatio || 1) * scale));
      a.renderer.setSize(mount.current?.clientWidth || 800, mount.current?.clientHeight || 500, false);
      a.renderer.shadowMap.needsUpdate = true;
      a.renderer.render(a.scene, a.camera);
      const url = a.renderer.domElement.toDataURL("image/png");
      a.renderer.setPixelRatio(pr);
      a.renderer.setSize(mount.current?.clientWidth || 800, mount.current?.clientHeight || 500, false);
      a.render();
      return url;
    },
    reset: () => api.current?.fit(false),
  }));

  if (failed) return <div className={s.stage}><p className={s.hint} style={{ padding: 16 }}>This browser cannot draw 3D (WebGL is off). The cut list, the plan and the price still work.</p></div>;
  return (
    <div ref={mount} className={s.stage} data-wood-3d="">
      {hover ? (
        <div className={s.hover} data-wood-hover="">
          <b>{hover.name}</b> · {hover.words}
        </div>
      ) : null}
    </div>
  );
});
