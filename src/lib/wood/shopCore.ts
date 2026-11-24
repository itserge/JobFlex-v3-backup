// WOOD STUDIO · THE WORKSHOP IN PICTURES — THE SCENE'S LANGUAGE (2026-11-24). The owner: "when you show the steps I need
// more visual, like every cut, how it's gonna look like, show glue, sandpaper, and then stages 1, 2, 3, 4, 5. Show each
// part, how it gets together, where it cuts … show approximate tool that's needed for it."
//
// A SHOT is a few seconds of one small workshop scene, described as plain data: the things in it (a piece of wood, one
// of the design's own parts, an approximate tool, a screw or a Domino, a cut line, a line of glue, an arrow, a name
// tag) and where each is at each moment. The browser draws a shot in 3D (components/…/wood-shop-3d) and as a still
// drawing (./shopSvg); the scenes themselves are written in ./shop (the steps) and ./shopJoints (the joints).
//
// Frame: inches; the work surface (bench or machine table) is y = 0; x is the way the work is fed or its length; z is
// across. Pure.

export type V3 = [number, number, number];

/** Where a thing is at a moment of the shot. t: 0…1. r: turned by these degrees about x, y, z. o: 0 unseen … 1 solid. */
export type Key = { t: number; p: V3; r?: V3; o?: number };

/** The approximate tools the scenes are furnished with (drawn from simple solids — a likeness, never a model). */
export type ToolId =
  | "bench" | "table-saw" | "saw-fence" | "sled" | "taper-jig" | "miter-saw" | "miter-head" | "jointer" | "planer" | "drum-sander"
  | "band-saw" | "router" | "router-table" | "router-sled" | "track" | "circular-saw" | "jigsaw" | "hand-saw" | "hand-plane" | "spokeshave"
  | "chisel" | "mallet" | "drill" | "domino" | "pocket-jig" | "dowel-jig" | "biscuit-joiner" | "mortiser" | "clamp" | "caul" | "sander" | "sanding-block"
  | "brush" | "rag" | "glue-bottle" | "roller" | "lathe" | "turning-tool" | "spindle-sander" | "square" | "tape" | "pencil" | "meter"
  | "blanket" | "bucket" | "mould" | "clock" | "straightedge" | "calipers" | "oil-bottle" | "can" | "spray-gun" | "stop-block" | "push-stick";

export type LineStyle = "cut" | "glue" | "chalk" | "pencil" | "tape" | "grain" | "dim";

export type Thing =
  /** A piece of wood: `size` is its extent along x (its grain, unless `up`), y and z. `outline`: instead of a box, this
   *  shape in x-y pushed through z (a mitred end, a wedge, a template). `up`: its grain stands (end grain on top). */
  | { kind: "wood"; id: string; size: V3; species: string; seed?: number; up?: boolean; outline?: Array<[number, number]>; raw?: boolean; keys: Key[] }
  /** One of the design's own parts, drawn as the design draws it (a curved leg, a mitred side), its length along x. */
  | { kind: "part"; id: string; part: string; keys: Key[] }
  /** One of the design's own glued panels (a top, a board), flat, centred. `raw`: bare wood, before any finish.
   *  `wipe`: it comes into sight from one side to the other between these moments — the finish going on. */
  | { kind: "panel"; id: string; panel: string; raw?: boolean; wipe?: { from: number; to: number }; keys: Key[] }
  | { kind: "tool"; id: string; tool: ToolId; n?: number[]; keys: Key[] }
  /** A plain solid: a screw, a dowel, a Domino, the dark of a mortise, a steel clip. A cylinder's axis is `axis`. */
  | { kind: "solid"; id: string; shape: "box" | "cyl"; size: V3; axis?: "x" | "y" | "z"; color: string; keys: Key[] }
  /** A line drawn on the work: where the saw cuts, a line of glue, chalk, pencil, tape, the way the grain runs. `on`:
   *  it rides on that thing. Seen from `from` to `to`. */
  | { kind: "line"; id: string; style: LineStyle; pts: V3[]; on?: string; from?: number; to?: number }
  /** An arrow: which way to feed, to turn, to push. `via`: a point it bends through (a turn). */
  | { kind: "arrow"; id: string; a: V3; b: V3; via?: V3; tone?: "feed" | "turn" | "note"; on?: string; from?: number; to?: number }
  | { kind: "label"; id: string; text: string; at: V3; tone?: "ink" | "cut" | "glue" | "ok"; on?: string; from?: number; to?: number };

export type Shot = { things: Thing[]; seconds: number };

// ── Writing keys ─────────────────────────────────────────────────────────────────────────────────────────────────

export const at = (p: V3, r?: V3): Key[] => [{ t: 0, p, ...(r ? { r } : {}) }];

/** Still at `a` until t0, moves to `b` by t1, stays. */
export const move = (a: V3, b: V3, t0 = 0.15, t1 = 0.85, r?: V3): Key[] => [
  { t: 0, p: a, ...(r ? { r } : {}) }, { t: t0, p: a, ...(r ? { r } : {}) }, { t: t1, p: b, ...(r ? { r } : {}) }, { t: 1, p: b, ...(r ? { r } : {}) },
];

/** A path of stops: [t, position, turn?]. */
export const path = (stops: Array<[number, V3, V3?]>): Key[] => stops.map(([t, p, r]) => ({ t, p, ...(r ? { r } : {}) }));

/** The same keys, unseen before `t0` (fading in over a moment). */
export function appear(keys: Key[], t0: number, fade = 0.06): Key[] {
  if (t0 <= 0) return keys;
  const sample = (t: number): Key => {
    const k = poseAt(keys, t);
    return { t, p: k.p, ...(k.r ? { r: k.r } : {}) };
  };
  const out: Key[] = [{ ...sample(0), o: 0 }, { ...sample(Math.max(0, t0 - 0.001)), o: 0 }, { ...sample(Math.min(1, t0 + fade)), o: 1 }];
  for (const k of keys) if (k.t > t0 + fade) out.push({ ...k, o: 1 });
  if (out[out.length - 1].t < 1) out.push({ ...sample(1), o: 1 });
  return out;
}

/** The same keys, gone after `t1`. */
export function vanish(keys: Key[], t1: number, fade = 0.06): Key[] {
  const out: Key[] = [];
  for (const k of keys) if (k.t < t1) out.push({ ...k, o: k.o ?? 1 });
  const k1 = poseAt(keys, t1);
  out.push({ t: t1, p: k1.p, ...(k1.r ? { r: k1.r } : {}), o: 1 }, { t: Math.min(1, t1 + fade), p: k1.p, ...(k1.r ? { r: k1.r } : {}), o: 0 }, { t: 1, p: k1.p, ...(k1.r ? { r: k1.r } : {}), o: 0 });
  return out;
}

/** Every key moved by `d`. */
export const shifted = (keys: Key[], d: V3): Key[] => keys.map((k) => ({ ...k, p: [k.p[0] + d[0], k.p[1] + d[1], k.p[2] + d[2]] as V3 }));

const ease = (x: number) => x * x * (3 - 2 * x);

/** A thing's pose at time t: between its keys, eased. */
export function poseAt(keys: readonly Key[], t: number): { p: V3; r: V3 | null; o: number } {
  if (!keys.length) return { p: [0, 0, 0], r: null, o: 1 };
  if (t <= keys[0].t) return { p: keys[0].p, r: keys[0].r ?? null, o: keys[0].o ?? 1 };
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1];
    const b = keys[i];
    if (t <= b.t) {
      const k = b.t > a.t ? ease((t - a.t) / (b.t - a.t)) : 1;
      const mix = (x: number, y: number) => x + (y - x) * k;
      const ra = a.r ?? b.r ?? null;
      const rb = b.r ?? a.r ?? null;
      return {
        p: [mix(a.p[0], b.p[0]), mix(a.p[1], b.p[1]), mix(a.p[2], b.p[2])],
        r: ra && rb ? [mix(ra[0], rb[0]), mix(ra[1], rb[1]), mix(ra[2], rb[2])] : null,
        o: mix(a.o ?? 1, b.o ?? 1),
      };
    }
  }
  const z = keys[keys.length - 1];
  return { p: z.p, r: z.r ?? null, o: z.o ?? 1 };
}

/** Is a line, an arrow or a tag seen at t (with a short fade at each end)? 0…1. */
export function seenAt(from: number | undefined, to: number | undefined, t: number): number {
  const a = from ?? 0;
  const b = to ?? 1.01;
  if (t < a || t > b) return 0;
  const f = 0.04;
  return Math.min(1, (t - a) / f + (a <= 0 ? 1 : 0), b >= 1 ? 1 : (b - t) / f);
}

/** Points along a quarter or half turn about an axis through `c` — for an arrow that shows a turn. */
export function arc(c: V3, radius: number, axis: "x" | "y" | "z", fromDeg: number, toDeg: number, steps = 10): V3[] {
  const out: V3[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = ((fromDeg + ((toDeg - fromDeg) * i) / steps) * Math.PI) / 180;
    const u = radius * Math.cos(a);
    const v = radius * Math.sin(a);
    out.push(axis === "x" ? [c[0], c[1] + u, c[2] + v] : axis === "y" ? [c[0] + u, c[1], c[2] + v] : [c[0] + u, c[1] + v, c[2]]);
  }
  return out;
}

/** The size of what a shot holds, over its whole time: what the camera frames. */
/** The real sizes of the design's own parts and panels, for framing a shot that shows them. */
export type Sizes = { parts: ReadonlyArray<{ id: string; l: number; t: number; w: number }>; panels: ReadonlyArray<{ id: string; thick: number; outline: ReadonlyArray<readonly [number, number]> }> };

export function shotBounds(shot: Shot, sizes?: Sizes): { min: V3; max: V3 } {
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  const grow = (p: V3, half: V3) => {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], p[i] - half[i]);
      max[i] = Math.max(max[i], p[i] + half[i]);
    }
  };
  for (const th of shot.things) {
    if (th.kind === "wood" || th.kind === "solid") {
      const r = Math.max(th.size[0], th.size[1], th.size[2]) / 2;
      const sec = Math.max(th.size[1], th.size[2]) / 2;
      for (const k of th.keys) if ((k.o ?? 1) > 0) grow(k.p, k.r && (k.r[1] || k.r[2]) ? [r, r, r] : k.r ? [th.size[0] / 2, sec, sec] : [th.size[0] / 2, th.size[1] / 2, th.size[2] / 2]);
    } else if (th.kind === "tool") {
      // a machine is framed with the work on it (its part above the work surface); a bench is only the surface under it
      const e = toolExtent(th.tool, th.n ?? []);
      for (const k of th.keys) if ((k.o ?? 1) > 0) grow([k.p[0], k.p[1] + e[1], k.p[2]], k.r ? [Math.max(e[0], e[2]), e[1], Math.max(e[0], e[2])] : e);
    } else if (th.kind === "part" || th.kind === "panel") {
      let half: V3 = [2, 2, 2];
      if (th.kind === "part") {
        const pt = sizes?.parts.find((x) => x.id === th.part);
        if (pt) half = [pt.l / 2, pt.t / 2, pt.w / 2];
      } else {
        const pn = sizes?.panels.find((x) => x.id === th.panel);
        if (pn) half = [Math.max(...pn.outline.map((q) => Math.abs(q[0]))), pn.thick / 2, Math.max(...pn.outline.map((q) => Math.abs(q[1])))];
      }
      const r = Math.max(half[0], half[1], half[2]);
      for (const k of th.keys) if ((k.o ?? 1) > 0) grow(k.p, k.r && (k.r[1] || k.r[2]) ? [r, r, r] : half);
    } else if (th.kind === "line") {
      if (!th.on) for (const p of th.pts) grow(p, [0, 0, 0]);
    } else if (th.kind === "label") {
      if (!th.on) grow(th.at, [0, 0, 0]);
    }
  }
  if (!Number.isFinite(min[0])) return { min: [-10, 0, -10], max: [10, 10, 10] };
  return { min, max };
}

/** About how far a tool reaches from its own origin along x, above the work surface (half of it), and along z. */
export function toolExtent(tool: ToolId, n: readonly number[]): V3 {
  const N = (i: number, d: number) => (Number.isFinite(n[i]) && n[i] > 0 ? n[i] : d);
  switch (tool) {
    case "table-saw": return [Math.min(N(0, 44) / 2, 24), 2.5, 16];
    case "miter-saw": return [13, 5, 8];
    case "jointer": return [Math.min(N(1, 60) / 2, 26), 2.5, N(0, 8) / 2 + 1];
    case "planer": case "drum-sander": return [8, 8, N(1, 13) / 2 + 3];
    case "band-saw": return [9, 13, 11];
    case "router-table": return [N(0, 32) / 2, 2.5, 11];
    case "spindle-sander": return [9, 3, 9];
    case "lathe": return [N(0, 30) / 2 + 7, 4, 5];
    case "router-sled": return [N(0, 60) / 2, N(2, 3) / 2 + 1, N(1, 30) / 2 + 2];
    case "clock": return [3.6, 3.6, 1];
    case "bench": case "blanket": return [1, 0.1, 1];
    default: return [2, 2, 2];
  }
}

export const WOOD_TONE = { domino: "#dcc08a", dowel: "#d9b97c", steel: "#8d9197", dark: "#2a1d14", brass: "#b89a4a", rubber: "#222222", tape: "#3f7fd0", glue: "#f0c94a", epoxy: "#1d6a86", cloth: "#7d8a99" } as const;
