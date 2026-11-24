// WOOD STUDIO · THE APPROXIMATE TOOLS (2026-11-24). The owner: "you can show approximate tool that's needed for it."
// Each tool of the workshop scenes (lib/wood/shopCore ToolId) as a likeness built from plain solids — a table with a
// blade through it and a fence is a table saw; two beds, a cutterhead and a fence a jointer. Enough to tell at a
// glance which machine the step is done on and where the work goes; never a model of any maker's machine. The work
// surface of every tool is y = 0; what stands on the floor reaches down to FLOOR. Browser only.

import * as THREE from "three";
import type { ToolId } from "@/lib/wood/shopCore";

export const FLOOR = -34;

type Mats = Record<"body" | "iron" | "steel" | "dark" | "red" | "yellow" | "orange" | "ply" | "bench" | "handle" | "cloth" | "white" | "blue" | "amber" | "rubber" | "cork" | "green", THREE.MeshStandardMaterial>;

export function toolMaterials(): Mats {
  const m = (color: number, roughness = 0.6, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  return {
    body: m(0x5c6b7b, 0.55, 0.15), iron: m(0xb4b8bd, 0.42, 0.75), steel: m(0xd2d6da, 0.3, 0.9), dark: m(0x26282c, 0.6, 0.2), red: m(0xb3382e, 0.5), yellow: m(0xe3b23c, 0.55), orange: m(0xd9622b, 0.5),
    ply: m(0xcdb489, 0.75), bench: m(0xd8cbb0, 0.8), handle: m(0x7a4f2e, 0.6), cloth: m(0x8794a3, 0.95), white: m(0xf1eee6, 0.6), blue: m(0x2a5caa, 0.5), amber: m(0xb5803a, 0.35), rubber: m(0x1d1d1f, 0.9), cork: m(0xb58b5a, 0.9), green: m(0x2f5d50, 0.55, 0.1),
  };
}

export function makeTool(id: ToolId, n: readonly number[], m: Mats, owned: Array<{ dispose: () => void }>): THREE.Group {
  const g = new THREE.Group();
  const box = (w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0, rz = 0): THREE.Mesh => {
    const geo = new THREE.BoxGeometry(w, h, d);
    owned.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    if (rz) mesh.rotation.z = rz;
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };
  const cyl = (r: number, len: number, mat: THREE.Material, x = 0, y = 0, z = 0, axis: "x" | "y" | "z" = "y", r2 = r): THREE.Mesh => {
    const geo = new THREE.CylinderGeometry(r2, r, len, 28);
    if (axis === "x") geo.rotateZ(Math.PI / 2);
    if (axis === "z") geo.rotateX(Math.PI / 2);
    owned.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };
  /** A cabinet or legs under a machine, down to the floor. */
  const stand = (w: number, d: number, top: number, x = 0, z = 0) => box(w, top - FLOOR, d, m.body, x, (top + FLOOR) / 2, z);
  /** An open stand on four splayed-looking legs with a shelf: what a bench-top machine sits on. */
  const legs = (w: number, d: number, top: number, x = 0, z = 0) => {
    box(w + 2, 1.4, d + 2, m.dark, x, top - 0.7, z);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(1.8, top - 1.4 - FLOOR, 1.8, m.dark, x + sx * (w / 2 - 0.4), (top - 1.4 + FLOOR) / 2, z + sz * (d / 2 - 0.4));
    box(w, 0.8, d, m.ply, x, FLOOR + 9, z);
  };
  /** A handwheel on a machine's front (it faces z). */
  const wheel = (r: number, x: number, y: number, z: number) => {
    cyl(r, 0.5, m.dark, x, y, z, "z");
    cyl(r * 0.28, 1.6, m.steel, x, y, z - 0.6, "z");
    cyl(0.35, 1.5, m.dark, x + r * 0.78, y, z + 0.9, "z");
  };
  const N = (i: number, d: number) => (Number.isFinite(n[i]) && n[i] > 0 ? n[i] : d);

  switch (id) {
    case "bench": {
      const l = N(0, 72);
      const w = N(1, 30);
      box(l, 2.6, w, m.bench, 0, -1.3, 0);
      box(l - 8, 4, 1.4, m.bench, 0, -4.6, w / 2 - 3);
      box(l - 8, 4, 1.4, m.bench, 0, -4.6, -w / 2 + 3);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(3.4, -2.6 - FLOOR, 3.4, m.bench, sx * (l / 2 - 4), (-2.6 + FLOOR) / 2, sz * (w / 2 - 3));
      break;
    }
    case "table-saw": {
      const l = N(0, 44);
      box(l, 1.5, 34, m.iron, 0, -0.75, 0);
      // the mitre slots, the throat plate, the blade and the splitter behind it
      box(l, 0.03, 0.75, m.dark, 0, 0.012, 7);
      box(l, 0.03, 0.75, m.dark, 0, 0.012, -7);
      box(13, 0.05, 2.6, m.red, 0, 0.03, 0);
      cyl(5, 0.12, m.steel, 0, -1.5, 0, "z");
      cyl(1.1, 0.16, m.dark, 0, -1.5, 0, "z");
      box(1.6, 3.2, 0.1, m.dark, 5.6, 1.6, 0);
      // the cabinet on its plinth, the height wheel and the switch on its front, the fence's rail
      const cw = Math.min(l - 8, 26);
      box(cw, -1.5 - FLOOR - 3, 24, m.body, 0, (-1.5 + FLOOR + 3) / 2, 0);
      box(cw + 1.5, 3, 25.5, m.dark, 0, FLOOR + 1.5, 0);
      wheel(3.2, -cw / 4, -16, 12.3);
      box(3, 4, 0.8, m.dark, cw / 4, -9, 12.4);
      box(1.2, 1.2, 0.5, m.red, cw / 4, -8.2, 12.9);
      box(1.2, 1.2, 0.5, m.green, cw / 4, -9.9, 12.9);
      box(2, 2, 40, m.steel, -l / 2 - 1, -1.3, 2);
      break;
    }
    case "saw-fence": {
      const l = N(0, 40);
      box(l, 3, 2.5, m.yellow, 0, 1.5, 1.25);
      box(2.4, 2.2, 5, m.dark, -l / 2 - 0.6, 1.1, 1.25);
      break;
    }
    case "sled": {
      const w = N(0, 24);
      box(26, 0.3, w, m.ply, 0, 0.15, 0);
      box(2, 3, w, m.ply, -12, 1.8, 0);
      box(2, 3, w, m.ply, 12, 1.8, 0);
      box(26, 0.02, 0.16, m.dark, 0, 0.31, 0);
      break;
    }
    case "taper-jig": {
      const l = N(0, 30);
      box(l, 0.75, 2.4, m.ply, 0, 0.375, 0);
      box(l, 1.6, 0.8, m.ply, 0, 1.5, 0.8);
      box(1.2, 1.6, 1.6, m.red, -l / 4, 2.2, 0.2);
      box(1.2, 1.6, 1.6, m.red, l / 4, 2.2, 0.2);
      break;
    }
    case "miter-saw": {
      box(30, 2, 15, m.body, 0, -1, -1);
      cyl(7, 0.12, m.iron, 0, 0.02, 1, "y");
      box(11, 3.6, 0.8, m.iron, -8.5, 1.8, -3.8);
      box(11, 3.6, 0.8, m.iron, 8.5, 1.8, -3.8);
      box(3.4, 10, 3.4, m.body, 0, 4, -9.5);
      legs(30, 15, -2, 0, -1);
      break;
    }
    case "miter-head": {
      cyl(5, 0.12, m.steel, 0, 0, 0, "x");
      cyl(1, 0.2, m.dark, 0, 0, 0, "x");
      box(1.3, 3.6, 9.6, m.red, 0, 3.3, 0);
      cyl(2.3, 5, m.body, 3.2, 0.6, 0, "x");
      box(1.3, 1.3, 7, m.dark, 0, 6.4, 3.6);
      box(1.6, 1.6, 11, m.body, 0, 2, -8);
      break;
    }
    case "jointer": {
      const w = N(0, 8);
      const l = N(1, 60);
      box(l / 2 - 0.9, 1.6, w, m.iron, -(l / 4 + 0.45), -0.8, 0);
      box(l / 2 - 0.9, 1.6, w, m.iron, l / 4 + 0.45, -0.8, 0);
      cyl(1.2, w, m.dark, 0, -1.18, 0, "z");
      // the fence with its bracket, the red guard over the cutterhead, the cabinet on its plinth
      box(l * 0.62, 4.4, 0.7, m.iron, 0, 2.2, -w / 2);
      box(5, 3, 3.2, m.body, 0, 1.2, -w / 2 - 1.9);
      box(4.2, 0.4, w * 0.55, m.red, 0, 0.25, w / 2 - w * 0.275);
      cyl(0.9, 0.5, m.red, 2, 0.3, w / 2, "y");
      box(l * 0.42, 6, w + 4, m.iron, 0, -4.6, 0);
      box(l * 0.36, -7.6 - FLOOR - 3, w + 2, m.body, 0, (-7.6 + FLOOR + 3) / 2, 0);
      box(l * 0.36 + 1.5, 3, w + 3.5, m.dark, 0, FLOOR + 1.5, 0);
      wheel(2, -l * 0.3, -3.4, w / 2 + 0.4);
      break;
    }
    case "planer":
    case "drum-sander": {
      const t = N(0, 1);
      const w = N(1, 13);
      const skin = id === "planer" ? m.body : m.green;
      // the bed with its in and out tables; four posts carry the head, which the crank on top raises and lowers
      box(15, 1.5, w + 5, m.iron, 0, -0.75, 0);
      box(15.5, 0.9, w, m.steel, -15.2, -0.45, 0);
      box(15.5, 0.9, w, m.steel, 15.2, -0.45, 0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(0.7, 16, m.steel, sx * 5.6, 8, sz * (w / 2 + 1.7));
      box(14.5, 8, w + 5, skin, 0, t + 5.4, 0);
      box(14.8, 1, w + 5.3, m.dark, 0, t + 9.9, 0);
      box(0.3, 2.6, w * 0.7, m.yellow, 7.3, t + 4.4, 0);
      cyl(0.5, w + 1.8, m.dark, -5, t + 0.9, 0, "z");
      cyl(0.5, w + 1.8, m.dark, 5, t + 0.9, 0, "z");
      box(15.2, 1.2, w + 5.6, m.dark, 0, 16.4, 0);
      cyl(2, 0.5, m.dark, 3, 17.3, w / 2, "y");
      box(0.5, 0.5, 3, m.dark, 3, 17.8, w / 2 + 1.2);
      cyl(0.45, 1.6, m.handle, 3, 18.7, w / 2 + 2.5);
      if (id === "drum-sander") box(46, 0.06, w, m.rubber, 0, 0.03, 0);
      legs(18, w + 5, -1.5);
      break;
    }
    case "band-saw": {
      box(20, 1.2, 20, m.iron, 0, -0.6, 0);
      box(0.08, 13, 0.7, m.steel, 0, 6.5, 0);
      box(1.4, 1.4, 1.6, m.dark, 0, 7.4, -0.4);
      box(5, 46, 4.5, m.body, 0, 0, -12);
      box(4, 15, 17, m.body, 0, 20.5, -4.5);
      box(4, 15, 17, m.body, 0, -9.5, -4.5);
      cyl(0.9, 0.3, m.yellow, 2.05, 20.5, -4.5, "x");
      stand(16, 16, -17, 0, -4.5);
      break;
    }
    case "router": {
      cyl(3, 0.4, m.dark, 0, 0.2, 0);
      cyl(1.8, 5.8, m.body, 0, 3.4, 0);
      cyl(1.9, 0.6, m.dark, 0, 6.6, 0);
      cyl(0.8, 1.6, m.handle, -3.2, 2.6, 0);
      cyl(0.8, 1.6, m.handle, 3.2, 2.6, 0);
      cyl(0.28, 0.9, m.steel, 0, -0.35, 0);
      break;
    }
    case "router-table": {
      const l = N(0, 32);
      box(l, 1.5, 24, m.white, 0, -0.75, 0);
      box(l * 0.85, 3.6, 1.2, m.body, 0, 1.8, -1.6);
      cyl(0.45, 1, m.steel, 0, 0.5, 0);
      box(2.6, 0.04, 2.6, m.orange, 0, 0.02, 0);
      legs(l - 4, 20, -1.5);
      break;
    }
    case "router-sled": {
      const l = N(0, 60);
      const w = N(1, 30);
      const h = N(2, 3);
      box(l, h, 1.5, m.ply, 0, h / 2, w / 2 + 0.75);
      box(l, h, 1.5, m.ply, 0, h / 2, -w / 2 - 0.75);
      break;
    }
    case "track": {
      const l = N(0, 60);
      box(l, 0.25, 7, m.green, 0, 0.125, 3.3);
      box(l, 0.2, 0.7, m.dark, 0, 0.35, 2.2);
      break;
    }
    case "circular-saw": {
      box(9.5, 0.2, 6, m.steel, 0, 0.1, 2.6);
      cyl(3.6, 1.2, m.red, 0, 1.6, 0.4, "z");
      box(6, 4, 4.6, m.body, 0, 3, 3.6);
      box(1.3, 1.3, 5, m.dark, -2.5, 6, 3.4);
      cyl(3.3, 0.1, m.steel, 0, 0.4, 0, "z");
      break;
    }
    case "jigsaw": {
      box(4.2, 0.2, 3, m.steel, 0, 0.1, 0);
      box(3.2, 4.2, 2.6, m.body, 0.4, 2.4, 0);
      box(6, 1.3, 2, m.dark, 1.6, 5.2, 0);
      box(0.3, 2.4, 0.06, m.steel, -1.6, -1.1, 0);
      break;
    }
    case "hand-saw": {
      box(22, 5, 0.06, m.steel, 0, 2.5, 0);
      box(5, 5.6, 1, m.handle, -13, 3, 0);
      break;
    }
    case "hand-plane": {
      box(10, 2, 2.5, m.dark, 0, 1, 0);
      box(1.2, 3.6, 1.2, m.handle, -3.2, 3.6, 0);
      cyl(0.8, 2, m.handle, 3.4, 3, 0);
      box(0.2, 3.2, 2, m.steel, 0.2, 2.6, 0, 0.5);
      break;
    }
    case "spokeshave": {
      box(2.6, 0.8, 1, m.dark, 0, 0.4, 0);
      cyl(0.4, 9, m.handle, 0, 0.6, 0, "z");
      break;
    }
    case "chisel": {
      box(0.9, 5, 0.2, m.steel, 0, 2.5, 0);
      cyl(0.6, 4.5, m.handle, 0, 7.2, 0);
      break;
    }
    case "mallet": {
      box(5, 3, 3, m.handle, 0, 1.5, 0);
      cyl(0.55, 9, m.handle, 0, 7, 0);
      break;
    }
    case "drill": {
      cyl(0.16, 3, m.steel, 0, 1.5, 0);
      cyl(0.7, 1.4, m.dark, 0, 3.7, 0);
      cyl(1.35, 5, m.body, 0, 6.9, 0);
      box(1.7, 1.9, 5, m.dark, 0, 8, 3);
      box(2.6, 1.6, 3, m.yellow, 0, 8, 6.4);
      break;
    }
    case "domino":
    case "biscuit-joiner": {
      box(0.4, 4.2, id === "domino" ? 5 : 7, m.steel, 0.2, 0, 0);
      cyl(id === "domino" ? 1.5 : 1.2, 8, m.green, 4.4, 0, 0, "x");
      if (id === "biscuit-joiner") box(4.5, 2.2, 6, m.green, 2.6, 0, 0);
      box(4.2, 1.2, 1.2, m.dark, 4, 2.3, 0);
      break;
    }
    case "dowel-jig": {
      box(1.2, 2.6, 3.2, m.steel, 0.6, 0, 0);
      cyl(0.16, 2.2, m.steel, 2.2, 0, 0, "x");
      cyl(1.1, 5, m.body, 5.6, 0, 0, "x");
      break;
    }
    case "pocket-jig": {
      box(3.2, 2.4, 1.6, m.blue, 0, 1.2, 0);
      cyl(0.22, 2.6, m.dark, -0.7, 1.9, 0.2, "y");
      cyl(0.22, 2.6, m.dark, 0.7, 1.9, 0.2, "y");
      break;
    }
    case "mortiser": {
      box(0.5, 3, 0.5, m.steel, 0, 1.5, 0);
      box(3.2, 4.2, 3.2, m.body, 0, 5.1, 0);
      box(0.7, 0.7, 8, m.dark, 0, 6.6, -3.4);
      break;
    }
    case "clamp": {
      const o = N(0, 24);
      box(1.1, 0.36, o + 5, m.steel, 0, 0, 0.6);
      box(1.5, 2.8, 0.8, m.orange, 0, 1.3, -(o / 2 + 0.4));
      box(1.5, 2.8, 0.8, m.orange, 0, 1.3, o / 2 + 0.4);
      cyl(0.5, 3, m.dark, 0, 1.8, o / 2 + 2.4, "z");
      break;
    }
    case "caul": {
      box(N(0, 20), 1.5, 1.5, m.ply, 0, 0.75, 0);
      break;
    }
    case "sander": {
      cyl(2.5, 0.5, m.dark, 0, 0.25, 0);
      cyl(2.1, 2.6, m.yellow, 0, 1.9, 0);
      cyl(1.5, 0.8, m.dark, 0, 3.6, 0, "y", 1.1);
      box(1.3, 1.3, 3.4, m.dark, 0, 2, -3.6);
      break;
    }
    case "sanding-block": {
      box(4.6, 0.1, 2.7, m.red, 0, 0.05, 0);
      box(4.5, 1.2, 2.6, m.cork, 0, 0.7, 0);
      break;
    }
    case "brush": {
      box(2.6, 2, 0.6, m.white, 0, 1, 0);
      box(2.7, 0.9, 0.7, m.steel, 0, 2.4, 0);
      box(1, 5, 0.6, m.handle, 0, 5.3, 0);
      break;
    }
    case "rag": {
      box(4.6, 0.7, 3.4, m.cloth, 0, 0.35, 0);
      box(2.4, 0.6, 2, m.cloth, 0.4, 0.95, 0.2);
      break;
    }
    case "glue-bottle": {
      cyl(0.12, 1.2, m.orange, 0, 0.6, 0, "y", 0.35);
      cyl(1.1, 4.2, m.white, 0, 3.3, 0);
      cyl(1.12, 1.4, m.yellow, 0, 3.3, 0);
      break;
    }
    case "roller": {
      cyl(0.5, 4, m.yellow, 0, 0.5, 0, "z");
      box(0.4, 4, 0.4, m.dark, 0, 2.5, 2.2);
      break;
    }
    case "lathe": {
      const c = N(0, 30);
      box(c + 18, 2.4, 5, m.iron, 0, -6.2, 0);
      box(6, 9, 6, m.body, -(c / 2 + 3.2), -1.5, 0);
      cyl(0.9, 1.5, m.steel, -(c / 2 + 0.3), 0, 0, "x");
      box(4.5, 7.5, 5, m.body, c / 2 + 2.6, -2.2, 0);
      cyl(0.6, 1.5, m.steel, c / 2 + 0.3, 0, 0, "x");
      box(9, 0.5, 0.8, m.steel, 0, -0.7, 3.2);
      cyl(0.5, 4.4, m.dark, 0, -3, 3.2);
      box(4, 22, 16, m.body, -(c / 2 + 3), -18.4, 0);
      box(4, 22, 16, m.body, c / 2 + 3, -18.4, 0);
      break;
    }
    case "turning-tool": {
      cyl(0.25, 5, m.steel, 0, 0, 2.5, "z");
      cyl(0.6, 8, m.handle, 0, 0, 9, "z");
      break;
    }
    case "spindle-sander": {
      box(18, 1.2, 18, m.iron, 0, -0.6, 0);
      cyl(1, 4.6, m.handle, 0, 2.3, 0);
      stand(14, 14, -1.2);
      break;
    }
    case "square": {
      box(8, 0.06, 1.4, m.steel, 4, 0.04, 0);
      box(1.2, 0.5, 5, m.dark, 0, 0.25, 2.2);
      break;
    }
    case "tape": {
      box(2.6, 2.6, 1.2, m.yellow, -1.3, 1.3, 0);
      box(N(0, 24), 0.03, 0.9, m.yellow, N(0, 24) / 2, 0.02, 0);
      break;
    }
    case "pencil": {
      cyl(0.14, 6.5, m.yellow, 0, 0.14, 0, "x");
      cyl(0.02, 0.6, m.dark, -3.55, 0.14, 0, "x", 0.14);
      break;
    }
    case "meter": {
      box(2.4, 1, 4.4, m.dark, 0, 1, 0);
      box(1.7, 0.06, 1.6, m.white, 0, 1.53, -0.8);
      cyl(0.06, 0.6, m.steel, -0.5, 0.25, 1.9);
      cyl(0.06, 0.6, m.steel, 0.5, 0.25, 1.9);
      break;
    }
    case "blanket": {
      box(N(0, 60), 0.3, N(1, 40), m.cloth, 0, 0.15, 0);
      break;
    }
    case "clock": {
      const h = N(0, 1);
      cyl(3.4, 0.3, m.dark, 0, 0, -0.1, "z");
      cyl(3.1, 0.3, m.white, 0, 0, 0.05, "z");
      // the hands: a wait of `h` hours, shown as how far the hour hand has gone round
      const a = -((Math.min(h, 12) / 12) * Math.PI * 2);
      const hand = box(0.3, 1.9, 0.12, m.dark, Math.sin(-a) * 0.95, Math.cos(-a) * 0.95, 0.26);
      hand.rotation.z = a;
      box(0.2, 2.7, 0.12, m.red, 0, 1.35, 0.3);
      cyl(0.3, 0.2, m.dark, 0, 0, 0.3, "z");
      break;
    }
    case "straightedge": {
      box(N(0, 36), 1.6, 0.25, m.steel, 0, 0.8, 0);
      break;
    }
    case "calipers": {
      box(0.3, 0.3, 3.4, m.steel, 0, 3.2, 0);
      box(0.3, 3.2, 0.3, m.steel, 0, 1.6, -1.55);
      box(0.3, 3.2, 0.3, m.steel, 0, 1.6, 1.55);
      break;
    }
    case "oil-bottle": {
      cyl(1.1, 5, m.amber, 0, 2.5, 0);
      cyl(0.5, 1, m.dark, 0, 5.5, 0);
      break;
    }
    case "can": {
      cyl(2.1, 4.8, m.steel, 0, 2.4, 0);
      cyl(2.12, 2.6, m.blue, 0, 2.4, 0);
      break;
    }
    case "spray-gun": {
      cyl(0.5, 1.2, m.steel, 0, 0.6, 0);
      box(1.4, 1.6, 5, m.body, 0, 1.9, 1.6);
      cyl(1.4, 3, m.steel, 0, 4.2, 0.8);
      box(1, 4, 1.2, m.dark, 0, 3.4, 4);
      break;
    }
    case "stop-block": {
      box(2.5, 2.5, 3, m.ply, 0, 0, 0);
      box(1, 3.4, 1, m.orange, 0, 0.6, -1.9);
      break;
    }
    case "push-stick": {
      box(9, 0.8, 0.8, m.orange, -3.4, 2.5, 0, -0.6);
      box(1.4, 1, 0.8, m.orange, 0.2, 0.5, 0);
      break;
    }
    case "bucket": {
      cyl(3, 6, m.white, 0, 3, 0, "y", 3.6);
      break;
    }
    case "mould": {
      const l = N(0, 60);
      const w = N(1, 30);
      const h = N(2, 2.5);
      box(l + 2, 0.75, w + 2, m.white, 0, -0.375, 0);
      box(l + 2, h, 0.75, m.white, 0, h / 2, w / 2 + 0.6);
      box(l + 2, h, 0.75, m.white, 0, h / 2, -w / 2 - 0.6);
      box(0.75, h, w + 2, m.white, l / 2 + 0.6, h / 2, 0);
      box(0.75, h, w + 2, m.white, -l / 2 - 0.6, h / 2, 0);
      break;
    }
    default:
      box(2, 2, 2, m.body, 0, 1, 0);
  }
  return g;
}

/** A tool's plain name, for the chip beside the picture. */
export const TOOL_NAME: Partial<Record<ToolId, string>> = {
  "table-saw": "Table saw", "miter-saw": "Mitre saw", jointer: "Jointer", planer: "Thickness planer", "drum-sander": "Drum sander", "band-saw": "Band saw", router: "Router", "router-table": "Router table",
  "router-sled": "Router sled", track: "Track saw rail", "circular-saw": "Circular / track saw", jigsaw: "Jigsaw", "hand-saw": "Hand saw", "hand-plane": "Hand plane", spokeshave: "Spokeshave", drill: "Drill / driver",
  domino: "Domino joiner", "biscuit-joiner": "Biscuit joiner", "dowel-jig": "Dowelling jig", "pocket-jig": "Pocket-hole jig", mortiser: "Mortiser", clamp: "Clamps", sander: "Random-orbit sander", "sanding-block": "Sanding block",
  brush: "Brush", rag: "Cloth", "glue-bottle": "Glue", lathe: "Lathe", "turning-tool": "Turning tools", "spindle-sander": "Spindle sander", square: "Square", tape: "Tape measure", pencil: "Pencil", meter: "Moisture meter",
  straightedge: "Straightedge", calipers: "Calipers", "oil-bottle": "Oil", can: "Finish", "spray-gun": "Spray gun", sled: "Crosscut sled", "taper-jig": "Tapering jig", "push-stick": "Push stick", "stop-block": "Stop block", bench: "Workbench",
};

const TAG: Record<"ink" | "cut" | "glue" | "ok", { fg: string; bd: string }> = { ink: { fg: "#0a0a0a", bd: "#0a0a0a" }, cut: { fg: "#a82a23", bd: "#a82a23" }, glue: { fg: "#7a5a10", bd: "#b88420" }, ok: { fg: "#2a6534", bd: "#3a7d44" } };

/** A name tag: words on a small white plate that keeps its size on screen and is never hidden behind the work. */
export function labelSprite(text: string, tone: "ink" | "cut" | "glue" | "ok", owned: Array<{ dispose: () => void }>): THREE.Sprite {
  const pad = 14;
  const font = "600 30px ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif";
  const c = document.createElement("canvas");
  const g = c.getContext("2d")!;
  g.font = font;
  const w = Math.ceil(g.measureText(text).width) + pad * 2;
  c.width = w;
  c.height = 56;
  const g2 = c.getContext("2d")!;
  g2.font = font;
  g2.fillStyle = "rgba(255,255,255,0.96)";
  g2.strokeStyle = TAG[tone].bd;
  g2.lineWidth = 3;
  g2.fillRect(1.5, 1.5, w - 3, 53);
  g2.strokeRect(1.5, 1.5, w - 3, 53);
  g2.fillStyle = TAG[tone].fg;
  g2.textBaseline = "middle";
  g2.fillText(text, pad, 29);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, sizeAttenuation: false, transparent: true });
  owned.push(tex, mat);
  const sp = new THREE.Sprite(mat);
  const h = 0.03;
  sp.scale.set((h * w) / 56, h, 1);
  sp.renderOrder = 1000;
  return sp;
}
