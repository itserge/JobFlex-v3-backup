"use client";

// WOOD STUDIO · A WORKSHOP SCENE, DRAWN AND MOVING (2026-11-24). Plays one shot (lib/wood/shopCore): this design's own
// pieces of wood with their painted grain, an approximate tool (./wood-tools-3d), the red line where the saw cuts, the
// yellow line of glue, chalk and pencil, arrows for which way to feed or turn, name tags — each thing moved through its
// keys, over and over, so the stage of the build can be read by looking. Orbit and zoom to look closer. One WebGL
// canvas; everything it makes is disposed when the shot changes.

import * as THREE from "three";
import * as React from "react";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { Model } from "@/lib/wood/geometry";
import type { WoodDesign } from "@/lib/wood/design";
import { poseAt, seenAt, shotBounds, type Key, type LineStyle, type Shot, type V3 } from "@/lib/wood/shopCore";
import { disposeMaps, partMaps, type WoodMaps } from "./wood-textures";
import { panelMesh, sheenOf, sweepGeometry, taperGeometry, woodMat, type Sheen3D } from "./wood-3d";
import { FLOOR, labelSprite, makeTool, toolMaterials } from "./wood-tools-3d";
import s from "./wood-studio.module.css";

const RAW: Sheen3D = { roughness: 0.86, clearcoat: 0, clearcoatRoughness: 0.5, tint: -0.25 };
const LINE: Record<LineStyle, { color: number; width: number; dash?: [number, number]; round?: boolean }> = {
  cut: { color: 0xd0342c, width: 0.16, dash: [0.55, 0.3] },
  glue: { color: 0xf0c94a, width: 0.2, round: true },
  chalk: { color: 0xffffff, width: 0.12 },
  pencil: { color: 0x3a3a3a, width: 0.07 },
  tape: { color: 0x3f7fd0, width: 0.9 },
  grain: { color: 0x5a3a26, width: 0.06, dash: [1.2, 0.5] },
  dim: { color: 0x1a1a1a, width: 0.05 },
};
const ARROW = { feed: 0x1854a0, turn: 0x6a4bd1, note: 0x0a0a0a };

type Live = { obj: THREE.Object3D; keys?: readonly Key[]; from?: number; to?: number; mats: THREE.Material[]; base?: number[]; wipe?: { from: number; to: number; z0: number; z1: number; plane: THREE.Plane } };

/** A line drawn as thin solids along its points (WebGL's own lines are a pixel wide whatever the zoom). */
function ribbon(pts: readonly V3[], style: LineStyle, owned: Array<{ dispose: () => void }>, k = 1): { group: THREE.Group; mat: THREE.Material } {
  const st0 = LINE[style];
  const st = { ...st0, width: st0.width * k, ...(st0.dash ? { dash: [st0.dash[0] * k, st0.dash[1] * k] as [number, number] } : {}) };
  const mat = new THREE.MeshBasicMaterial({ color: st.color, transparent: true });
  owned.push(mat);
  const group = new THREE.Group();
  const up = new THREE.Vector3(1, 0, 0);
  const seg = (a: THREE.Vector3, b: THREE.Vector3) => {
    const len = a.distanceTo(b);
    if (len < 1e-4) return;
    const geo = st.round ? new THREE.CylinderGeometry(st.width / 2, st.width / 2, len, 8).rotateZ(Math.PI / 2) : new THREE.BoxGeometry(len, 0.03, st.width);
    owned.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize());
    group.add(mesh);
  };
  for (let i = 1; i < pts.length; i++) {
    const a = new THREE.Vector3(...pts[i - 1]);
    const b = new THREE.Vector3(...pts[i]);
    if (!st.dash) {
      seg(a, b);
      continue;
    }
    const len = a.distanceTo(b);
    const dir = b.clone().sub(a).normalize();
    for (let d = 0; d < len; d += st.dash[0] + st.dash[1]) seg(a.clone().addScaledVector(dir, d), a.clone().addScaledVector(dir, Math.min(len, d + st.dash[0])));
  }
  return { group, mat };
}

function arrowMesh(a: V3, b: V3, via: V3 | undefined, color: number, owned: Array<{ dispose: () => void }>, k = 1): { group: THREE.Group; mat: THREE.Material } {
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true });
  owned.push(mat);
  const group = new THREE.Group();
  const pts: THREE.Vector3[] = [];
  const A = new THREE.Vector3(...a);
  const B = new THREE.Vector3(...b);
  if (via) {
    const curve = new THREE.QuadraticBezierCurve3(A, new THREE.Vector3(...via), B);
    pts.push(...curve.getPoints(12));
  } else pts.push(A, B);
  const x = new THREE.Vector3(1, 0, 0);
  for (let i = 1; i < pts.length; i++) {
    const len = pts[i - 1].distanceTo(pts[i]);
    const geo = new THREE.CylinderGeometry(0.11 * k, 0.11 * k, len, 8).rotateZ(Math.PI / 2);
    owned.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(pts[i - 1]).add(pts[i]).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(x, pts[i].clone().sub(pts[i - 1]).normalize());
    group.add(m);
  }
  const last = pts[pts.length - 1];
  const dir = last.clone().sub(pts[pts.length - 2]).normalize();
  const head = new THREE.ConeGeometry(0.42 * k, 1.2 * k, 12).rotateZ(-Math.PI / 2);
  owned.push(head);
  const hm = new THREE.Mesh(head, mat);
  hm.position.copy(last).addScaledVector(dir, 0.5 * k);
  hm.quaternion.setFromUnitVectors(x, dir);
  group.add(hm);
  return { group, mat };
}

export function WoodShop3D({ shot, model, design, height, onLoop, ariaLabel }: { shot: Shot; model: Model; design: WoodDesign; height?: number; onLoop?: () => void; ariaLabel?: string }) {
  const mount = React.useRef<HTMLDivElement>(null);
  type Api = { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; controls: OrbitControls; key: THREE.DirectionalLight; group: THREE.Group | null; owned: Array<{ dispose: () => void }>; live: Live[]; t0: number; seconds: number; aim: { target: THREE.Vector3; dist: number } | null; touched: boolean; looped: boolean; cache: Map<string, { face: WoodMaps; edge: WoodMaps; end: WoodMaps }> };
  const api = React.useRef<Api | null>(null);
  const [failed, setFailed] = React.useState(false);
  const loopRef = React.useRef(onLoop);
  React.useEffect(() => {
    loopRef.current = onLoop;
  }, [onLoop]);

  React.useEffect(() => {
    const el = mount.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    } catch {
      // no WebGL in this browser: said on the next frame, in place of the picture
      const id = requestAnimationFrame(() => setFailed(true));
      return () => cancelAnimationFrame(id);
    }
    const coarse = window.matchMedia?.("(pointer: coarse)").matches;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2));
    renderer.setSize(el.clientWidth || 800, el.clientHeight || 500, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.localClippingEnabled = true;
    el.appendChild(renderer.domElement);
    renderer.domElement.setAttribute("role", "img");
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xeeece7);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.7;
    const camera = new THREE.PerspectiveCamera(30, (el.clientWidth || 800) / (el.clientHeight || 500), 0.5, 4000);
    camera.position.set(40, 40, 60);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.1;
    controls.maxPolarAngle = Math.PI * 0.52;
    scene.add(new THREE.HemisphereLight(0xffffff, 0xb6a88f, 0.6));
    const key = new THREE.DirectionalLight(0xfff4e6, 2.2);
    key.castShadow = true;
    key.shadow.mapSize.set(coarse ? 1024 : 2048, coarse ? 1024 : 2048);
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.03;
    scene.add(key, key.target);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshStandardMaterial({ color: 0xe4e1da, roughness: 0.96 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = FLOOR;
    floor.receiveShadow = true;
    scene.add(floor);
    const a: Api = { renderer, scene, camera, controls, key, group: null, owned: [], live: [], t0: performance.now(), seconds: 4, aim: null, touched: false, looped: false, cache: new Map() };
    api.current = a;
    controls.addEventListener("start", () => {
      a.touched = true;
    });
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const now = performance.now();
      const cycle = (now - a.t0) / 1000 / a.seconds;
      // the shot plays, rests a moment on its last frame, and starts again
      const lap = cycle % 1.3;
      const t = still ? 0.92 : Math.min(1, lap);
      if (!still && cycle >= 1.25 && !a.looped) {
        a.looped = true;
        loopRef.current?.();
      }
      for (const lv of a.live) {
        let o = 1;
        if (lv.keys) {
          const p = poseAt(lv.keys, t);
          lv.obj.position.set(p.p[0], p.p[1], p.p[2]);
          if (p.r) lv.obj.rotation.set((p.r[0] * Math.PI) / 180, (p.r[1] * Math.PI) / 180, (p.r[2] * Math.PI) / 180);
          o = p.o;
        }
        if (lv.from !== undefined || lv.to !== undefined) o *= seenAt(lv.from, lv.to, t);
        lv.obj.visible = o > 0.01;
        if (lv.mats.length && lv.base) lv.mats.forEach((m, i) => {
          const target = lv.base![i] * o;
          if (Math.abs(m.opacity - target) > 0.004) {
            const was = m.transparent;
            m.opacity = target;
            m.transparent = target < 0.995 || lv.base![i] < 0.995;
            if (was !== m.transparent) m.needsUpdate = true;
          }
        });
        if (lv.wipe) {
          const k = Math.max(0, Math.min(1, (t - lv.wipe.from) / Math.max(0.001, lv.wipe.to - lv.wipe.from)));
          lv.wipe.plane.constant = lv.wipe.z0 + (lv.wipe.z1 - lv.wipe.z0) * k;
        }
      }
      if (a.aim && !a.touched) {
        controls.target.lerp(a.aim.target, 0.12);
        const dir = camera.position.clone().sub(controls.target).normalize();
        const want = controls.target.clone().addScaledVector(dir, a.aim.dist);
        camera.position.lerp(want, 0.12);
      }
      controls.update();
      renderer.shadowMap.needsUpdate = true;
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(frame);
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      for (const o of a.owned) o.dispose();
      for (const m of a.cache.values()) {
        disposeMaps(m.face);
        disposeMaps(m.edge);
        disposeMaps(m.end);
      }
      env.dispose();
      pmrem.dispose();
      (floor.material as THREE.Material).dispose();
      floor.geometry.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
      api.current = null;
    };
  }, []);

  React.useEffect(() => {
    const a = api.current;
    if (!a) return;
    if (a.group) a.scene.remove(a.group);
    for (const o of a.owned) o.dispose();
    const owned: Array<{ dispose: () => void }> = [];
    const live: Live[] = [];
    const group = new THREE.Group();
    const tools = toolMaterials();
    owned.push(...Object.values(tools));
    const sh = sheenOf(design);
    const byId = new Map<string, THREE.Object3D>();
    const maps = (species: string, l: number, w: number, t: number, seed: number) => {
      const k = `${species}|${Math.round(l)}|${Math.round(w * 4)}|${Math.round(t * 4)}|${seed}`;
      if (!a.cache.has(k)) {
        if (a.cache.size > 60) {
          for (const m of a.cache.values()) {
            disposeMaps(m.face);
            disposeMaps(m.edge);
            disposeMaps(m.end);
          }
          a.cache.clear();
        }
        a.cache.set(k, partMaps(species, Math.max(2, l), Math.max(0.5, w), Math.max(0.5, t), seed, "flat", true));
      }
      return a.cache.get(k)!;
    };
    const turned = (m: WoodMaps): WoodMaps => {
      const turn = (t: THREE.CanvasTexture) => {
        const c = t.clone();
        c.center.set(0.5, 0.5);
        c.rotation = Math.PI / 2;
        c.needsUpdate = true;
        owned.push(c);
        return c;
      };
      return { map: turn(m.map), bump: turn(m.bump) };
    };
    const track = (obj: THREE.Object3D, th: { keys: Key[] }, extra: Partial<Live> = {}) => {
      const mats: THREE.Material[] = [];
      obj.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (!m) return;
        for (const x of Array.isArray(m) ? m : [m]) if (!mats.includes(x)) mats.push(x);
      });
      const fades = th.keys.some((k) => k.o !== undefined && k.o < 1);
      live.push({ obj, keys: th.keys, mats: fades ? mats : [], ...(fades ? { base: mats.map((m) => m.opacity) } : {}), ...extra });
    };
    for (const th of shot.things) {
      if (th.kind === "wood") {
        const [sx, sy, sz] = th.size;
        const look = th.raw ? RAW : sh;
        let mesh: THREE.Mesh;
        if (th.up) {
          const m = maps(th.species, sy, sz, sx, th.seed ?? 1);
          const end = woodMat(m.end, look);
          const side = woodMat(turned(m.face), look);
          const side2 = woodMat(turned(m.edge), look);
          owned.push(end, side, side2);
          if (th.outline) {
            const geo = new THREE.ExtrudeGeometry(new THREE.Shape(th.outline.map(([x, y]) => new THREE.Vector2(x, y))), { depth: sz, bevelEnabled: false });
            geo.translate(0, 0, -sz / 2);
            owned.push(geo);
            mesh = new THREE.Mesh(geo, [side, side2]);
          } else {
            const geo = new THREE.BoxGeometry(sx, sy, sz);
            owned.push(geo);
            mesh = new THREE.Mesh(geo, [side2, side2, end, end, side, side]);
          }
        } else {
          const m = maps(th.species, sx, sz, sy, th.seed ?? 1);
          const end = woodMat(m.end, look);
          const face = woodMat(m.face, look);
          const edge = woodMat(m.edge, look);
          owned.push(end, face, edge);
          if (th.outline) {
            const geo = new THREE.ExtrudeGeometry(new THREE.Shape(th.outline.map(([x, y]) => new THREE.Vector2(x, y))), { depth: sz, bevelEnabled: false });
            geo.translate(0, 0, -sz / 2);
            owned.push(geo);
            mesh = new THREE.Mesh(geo, [edge, face]);
          } else {
            const geo = new THREE.BoxGeometry(sx, sy, sz);
            owned.push(geo);
            mesh = new THREE.Mesh(geo, [end, end, face, face, edge, edge]);
          }
        }
        mesh.castShadow = mesh.receiveShadow = true;
        group.add(mesh);
        byId.set(th.id, mesh);
        track(mesh, th);
      } else if (th.kind === "panel") {
        const p = model.panels.find((x) => x.id === th.panel);
        if (!p) continue;
        const mesh = panelMesh(p, true, th.raw ? RAW : sh, owned);
        group.add(mesh);
        byId.set(th.id, mesh);
        let wipe: Live["wipe"];
        if (th.wipe) {
          const zs = p.outline.map((q) => q[1]);
          const plane = new THREE.Plane(new THREE.Vector3(0, 0, -1), Math.min(...zs));
          for (const m of mesh.material as THREE.Material[]) m.clippingPlanes = [plane];
          wipe = { from: th.wipe.from, to: th.wipe.to, z0: Math.min(...zs) - 0.05, z1: Math.max(...zs) + 0.05, plane };
        }
        track(mesh, th, wipe ? { wipe } : {});
      } else if (th.kind === "part") {
        const part = model.parts.find((x) => x.id === th.part);
        if (!part) continue;
        const pw = part.shape.type === "sweep" ? part.shape.size : part.w;
        const pt = part.shape.type === "sweep" ? part.shape.size : part.t;
        const m = maps(part.species, part.l, pw, pt, 61);
        const end = woodMat(m.end, sh);
        const face = woodMat(m.face, sh);
        const edge = woodMat(m.edge, sh);
        owned.push(end, face, edge);
        let geo: THREE.BufferGeometry;
        let use: THREE.Material[] = [end, end, face, face, edge, edge];
        if (part.shape.type === "taper") geo = taperGeometry(part.l, part.t, part.w, part.shape.straightIn, part.shape.endT, part.shape.endW, [1, -1]);
        else if (part.shape.type === "sweep") {
          for (const t of [m.face.map, m.face.bump]) {
            t.wrapT = THREE.RepeatWrapping;
            t.needsUpdate = true;
          }
          geo = sweepGeometry(part.shape, part.l, [1, -1]);
          use = [face, end];
        } else if (part.shape.type === "outline" && part.shape.plane === "xy") {
          const eg = new THREE.ExtrudeGeometry(new THREE.Shape(part.shape.pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth: part.w, bevelEnabled: false });
          eg.translate(0, 0, -part.w / 2);
          geo = eg;
          use = [edge, face];
        } else geo = new THREE.BoxGeometry(part.l, part.t, part.w);
        owned.push(geo);
        const mesh = new THREE.Mesh(geo, use);
        mesh.castShadow = mesh.receiveShadow = true;
        group.add(mesh);
        byId.set(th.id, mesh);
        track(mesh, th);
      } else if (th.kind === "tool") {
        const g = makeTool(th.tool, th.n ?? [], tools, owned);
        if (th.keys.some((k) => k.o !== undefined && k.o < 1)) {
          // a tool that fades in wears its own copies of the shared materials, so only it fades
          g.traverse((o) => {
            const mesh = o as THREE.Mesh;
            if (mesh.material && !Array.isArray(mesh.material)) {
              mesh.material = mesh.material.clone();
              owned.push(mesh.material);
            }
          });
        }
        group.add(g);
        byId.set(th.id, g);
        track(g, th);
      } else if (th.kind === "solid") {
        const metal = /^#8d9197$|^#2b2d31$/i.test(th.color);
        const mat = new THREE.MeshStandardMaterial({ color: th.color, roughness: metal ? 0.35 : 0.7, metalness: metal ? 0.85 : 0 });
        let geo: THREE.BufferGeometry;
        if (th.shape === "cyl") {
          geo = new THREE.CylinderGeometry(th.size[1] / 2, th.size[1] / 2, th.size[0], 20);
          if ((th.axis ?? "y") === "x") geo.rotateZ(Math.PI / 2);
          if (th.axis === "z") geo.rotateX(Math.PI / 2);
        } else geo = new THREE.BoxGeometry(th.size[0], th.size[1], th.size[2]);
        owned.push(mat, geo);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = true;
        group.add(mesh);
        byId.set(th.id, mesh);
        track(mesh, th);
      }
    }
    // what is drawn ON things comes after them — as bold as the scene is big, so a line reads at any zoom
    const b0 = shotBounds(shot, model);
    const reach = Math.hypot(b0.max[0] - b0.min[0], b0.max[1] - b0.min[1], b0.max[2] - b0.min[2]) / 2;
    const bold = Math.max(1, Math.min(3.4, reach / 16));
    for (const th of shot.things) {
      if (th.kind === "line") {
        const r = ribbon(th.pts, th.style, owned, bold);
        (th.on ? byId.get(th.on) ?? group : group).add(r.group);
        live.push({ obj: r.group, from: th.from, to: th.to, mats: [r.mat], base: [1] });
      } else if (th.kind === "arrow") {
        const r = arrowMesh(th.a, th.b, th.via, ARROW[th.tone ?? "feed"], owned, bold);
        (th.on ? byId.get(th.on) ?? group : group).add(r.group);
        live.push({ obj: r.group, from: th.from, to: th.to, mats: [r.mat], base: [1] });
      } else if (th.kind === "label") {
        const sp = labelSprite(th.text, th.tone ?? "ink", owned);
        sp.position.set(th.at[0], th.at[1], th.at[2]);
        (th.on ? byId.get(th.on) ?? group : group).add(sp);
        live.push({ obj: sp, from: th.from, to: th.to, mats: [sp.material], base: [1] });
      }
    }
    a.scene.add(group);
    a.group = group;
    a.owned = owned;
    a.live = live;
    a.seconds = Math.max(2, shot.seconds);
    a.t0 = performance.now();
    a.looped = false;
    a.touched = false;
    // frame the shot: everything it holds, over its whole time
    const b = shotBounds(shot, model);
    const min = new THREE.Vector3(b.min[0], Math.max(b.min[1], -1), b.min[2]);
    const max = new THREE.Vector3(b.max[0], b.max[1], b.max[2]);
    const radius = Math.max(8, min.distanceTo(max) / 2);
    // the caption lies over the bottom of the picture: the work is looked at a little above the middle
    const centre = min.clone().add(max).multiplyScalar(0.5).add(new THREE.Vector3(0, -radius * 0.16, 0));
    const vfov = (a.camera.fov * Math.PI) / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * a.camera.aspect);
    // far enough for the whole scene, seen from the front-right and a little above: its width and its height as they
    // fall on the screen from there (with room for the caption under it)
    const ex = max.x - min.x;
    const ey = max.y - min.y;
    const ez = max.z - min.z;
    const wide = 0.86 * ex + 0.51 * ez;
    const tall = 0.9 * ey + 0.44 * (0.51 * ex + 0.86 * ez);
    const dist = Math.max((wide * 1.2) / 2 / Math.tan(hfov / 2), (tall * 1.3) / 2 / Math.tan(vfov / 2), 26) * 1.08;
    if (!a.aim) {
      a.controls.target.copy(centre);
      a.camera.position.copy(centre).add(new THREE.Vector3(0.46, 0.44, 0.77).normalize().multiplyScalar(dist));
    }
    a.aim = { target: centre, dist };
    a.controls.minDistance = radius * 0.35;
    a.controls.maxDistance = dist * 3;
    a.camera.near = Math.max(0.2, dist / 300);
    a.camera.far = dist * 30;
    a.camera.updateProjectionMatrix();
    const span = radius * 1.6 + 20;
    a.key.position.set(centre.x - span * 0.5, centre.y + span * 1.2, centre.z + span * 0.45);
    a.key.target.position.copy(centre);
    const sc = a.key.shadow.camera;
    sc.left = sc.bottom = -span;
    sc.right = sc.top = span;
    sc.near = 1;
    sc.far = span * 5;
    sc.updateProjectionMatrix();
  }, [shot, model, design]);

  if (failed) return <div className={s.stage}><p className={s.hint} style={{ padding: 16 }}>This browser cannot draw 3D (WebGL is off). The steps and their words still work.</p></div>;
  return <div ref={mount} className={s.stage} data-wood-shop-3d="" aria-label={ariaLabel} style={height ? { height } : undefined} />;
}
