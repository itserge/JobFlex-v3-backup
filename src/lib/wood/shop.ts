// WOOD STUDIO · EVERY STEP AS PICTURES (2026-11-24). The owner: "when you show the steps I need more visual, like every
// cut … show glue, sandpaper, and then stages 1, 2, 3, 4, 5. Show each part, how it gets together, where it cuts …
// show approximate tool" — and for boards and butcher blocks: "show the direction how to cut it right … where to cut it,
// and how to inverse to do the end grain."
//
// Each step of the plan (./operations) is told in a few numbered STAGES, each one a picture: a small workshop scene
// (./shopCore) with this design's own pieces at their own sizes on an approximate tool — the red line where the saw
// goes, the fence set at the real width, glue on the edges, clamps over and under, the sander's path, the finish
// wiped on — or the piece itself going together, part by part, with name tags (./guide Stage). The tool shown is the
// way the plan chose for THIS shop. Sizes on the tags are the plan's; the tools are likenesses. Pure.

import type { ProjectPlan } from "./plan";
import type { Step } from "./operations";
import type { Stage, StageItem } from "./guide";
import type { Piece } from "./cutlist";
import type { Panel, Part } from "./geometry";
import { sweepRings } from "./geometry";
import { finishOf, glueOf } from "./consumables";
import { speciesName } from "./species";
import { fmtIn, minutesWords, roundTo } from "./units";
import { appear, arc, at, move, path, vanish, WOOD_TONE, type Key, type Shot, type Thing, type ToolId, type V3 } from "./shopCore";
import { jointPicture, jointShot, type JointCtx } from "./shopJoints";

export type SubStage = {
  title: string;
  text: string;
  /** The workshop scene — or, when the picture is the piece itself going together, `piece`. */
  shot?: Shot;
  piece?: Stage;
  /** The tool in the picture, by its name in this shop's plan. */
  tool?: string;
};

const CAP = 54;
const tool = (id: string, t: ToolId, keys: Key[], n?: number[]): Thing => ({ kind: "tool", id, tool: t, keys, ...(n ? { n } : {}) });
const woodT = (id: string, size: V3, species: string, keys: Key[], extra: Partial<Extract<Thing, { kind: "wood" }>> = {}): Thing => ({ kind: "wood", id, size, species, keys, ...extra });
const line = (id: string, style: Extract<Thing, { kind: "line" }>["style"], pts: V3[], w: { from?: number; to?: number; on?: string } = {}): Thing => ({ kind: "line", id, style, pts, ...w });
const tag = (id: string, text: string, p: V3, tone: "ink" | "cut" | "glue" | "ok" = "ink", w: { from?: number; to?: number; on?: string } = {}): Thing => ({ kind: "label", id, text, at: p, tone, ...w });
const arrow = (id: string, a: V3, b: V3, tone: "feed" | "turn" | "note" = "feed", w: { from?: number; to?: number; via?: V3 } = {}): Thing => ({ kind: "arrow", id, a, b, tone, ...w });
const bench = (l = 72, w = 30): Thing => tool("bench", "bench", at([0, 0, 0]), [l, w]);
const shot = (things: Thing[], seconds = 5): Shot => ({ things, seconds });

/** A zigzag over a rectangle: a sander's path, a pencil scribble, a line of glue. */
function zigzag(l: number, w: number, y: number, rows: number, cx = 0, cz = 0): V3[] {
  const out: V3[] = [];
  for (let i = 0; i <= rows; i++) {
    const z = cz - w / 2 + (w * i) / rows;
    out.push(i % 2 ? [cx + l / 2, y, z] : [cx - l / 2, y, z], i % 2 ? [cx - l / 2, y, z] : [cx + l / 2, y, z]);
  }
  return out;
}
/** Keys that carry a tool along a path of points over [t0, t1]. */
function along(pts: V3[], t0: number, t1: number, r?: V3): Key[] {
  const keys: Key[] = [{ t: 0, p: pts[0], ...(r ? { r } : {}) }];
  pts.forEach((p, i) => keys.push({ t: t0 + ((t1 - t0) * i) / Math.max(1, pts.length - 1), p, ...(r ? { r } : {}) }));
  keys.push({ t: 1, p: pts[pts.length - 1], ...(r ? { r } : {}) });
  return keys;
}

type Ctx = { plan: ProjectPlan; step: Step; piece: Stage; wood: string };

/** The piece the pictures of a milling step are drawn with: the longest of the step's parts. */
function repPiece(plan: ProjectPlan): Piece | null {
  const ps = plan.cut.pieces.filter((p) => p.material === "wood" && !p.fromSlab);
  return ps.length ? ps.reduce((a, b) => (b.cutL * b.cutW > a.cutL * a.cutW ? b : a)) : null;
}

// ── Stock ────────────────────────────────────────────────────────────────────────────────────────────────────────

function checkStages(c: Ctx): SubStage[] | null {
  const boards = c.plan.cut.boards.filter((b) => b.kind !== "slab").slice(0, 4);
  if (!boards.length) return null;
  const total = boards.reduce((a, b) => a + b.w + 2.5, -2.5);
  const maxL = Math.max(...boards.map((b) => b.l));
  let z = -total / 2;
  const rows = boards.map((b) => {
    const zc = z + b.w / 2;
    z += b.w + 2.5;
    return { b, zc };
  });
  const lay = (): Thing[] => [bench(maxL + 14, total + 12), ...rows.map(({ b, zc }, i) => woodT(`b${i}`, [b.l, b.t, b.w], b.species, at([0, b.t / 2, zc]), { seed: 20 + i, raw: true }))];
  const names = rows.map(({ b, zc }, i) => tag(`n${i}`, `${b.id} · ${b.label}`, [-b.l / 2 + b.l * (0.12 + 0.2 * i), b.t + 1.2, zc]));
  const first = rows[0];
  const b0 = first.b;
  const marks: Thing[] = [];
  b0.placed.forEach((pl, i) => {
    const x0 = -b0.l / 2 + pl.x;
    const z0 = first.zc - b0.w / 2 + pl.y;
    const y = b0.t + 0.03;
    marks.push(line(`r${i}`, "chalk", [[x0, y, z0], [x0 + pl.l, y, z0], [x0 + pl.l, y, z0 + pl.w], [x0, y, z0 + pl.w], [x0, y, z0]], { from: 0.08 + i * 0.07 }));
    marks.push(tag(`l${i}`, pl.label, [x0 + pl.l / 2, y + 0.9, z0 + pl.w / 2], "cut", { from: 0.1 + i * 0.07 }));
  });
  const trim = b0.endTrim || 1;
  return [
    { title: "Lay every board out", text: `${c.plan.cut.boards.length} board${c.plan.cut.boards.length === 1 ? "" : "s"} of ${[...new Set(c.plan.cut.boards.map((x) => speciesName(x.species).toLowerCase()))].join(" and ")} for this piece. Put them where you can see both faces and both edges.`, shot: shot([...lay(), ...names], 3) },
    {
      title: "Look them over — check the moisture", text: "Cracks at the ends, knots, sapwood, twist. The cracked ends are cut off; a wet board waits.",
      shot: shot([
        ...lay(),
        ...rows.flatMap(({ b, zc }, i) => [line(`e${i}a`, "cut", [[-b.l / 2 + trim, b.t + 0.03, zc - b.w / 2], [-b.l / 2 + trim, b.t + 0.03, zc + b.w / 2]]), line(`e${i}b`, "cut", [[b.l / 2 - trim, b.t + 0.03, zc - b.w / 2], [b.l / 2 - trim, b.t + 0.03, zc + b.w / 2]])]),
        tag("t1", `Trim ${fmtIn(trim)} off each cracked end`, [-b0.l / 2 + trim, b0.t + 2.6, first.zc], "cut"),
        tool("meter", "meter", path([[0, [b0.l * 0.15, b0.t + 4, first.zc]], [0.3, [b0.l * 0.15, b0.t, first.zc]], [1, [b0.l * 0.15, b0.t, first.zc]]])),
        tag("t2", "Moisture meter: 6–9 % for a heated house", [b0.l * 0.15, b0.t + 3.4, first.zc], "ok", { from: 0.35 }),
      ], 4),
      tool: c.step.choice.way?.label,
    },
    { title: "Chalk the parts on the boards", text: `The cutting diagram, drawn on the wood: this is where every cut goes. Each part is marked ${fmtIn(1)} long and a little wide — it is trimmed to size after milling.`, shot: shot([bench(b0.l + 14, b0.w + 16), woodT("b0", [b0.l, b0.t, b0.w], b0.species, at([0, b0.t / 2, first.zc]), { seed: 20, raw: true }), ...marks, tag("grain", "Parts run along the grain", [0, b0.t + 0.4, first.zc + b0.w / 2 + 2.4]), arrow("g", [-b0.l * 0.25, b0.t + 0.2, first.zc + b0.w / 2 + 1.2], [b0.l * 0.25, b0.t + 0.2, first.zc + b0.w / 2 + 1.2], "note")], 5) },
  ];
}

// ── Sawing ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** A crosscut at a station: the board along x, the saw crossing it at x = 0; then the cut piece moves off. */
function crosscut(way: string, b: { l: number; t: number; w: number; species: string }, cutX: number, words: { label: string }): Thing[] {
  const L = Math.min(b.l, CAP);
  const a = Math.min(Math.max(6, cutX), L - 6);
  const zB = way === "miter" ? -3.4 + b.w / 2 : 0;
  const left = woodT("left", [a, b.t, b.w], b.species, path([[0, [-a / 2, b.t / 2, zB]], [0.62, [-a / 2, b.t / 2, zB]], [0.8, [-a / 2 - 2.5, b.t / 2, zB]], [1, [-a / 2 - 2.5, b.t / 2, zB]]]), { seed: 21, raw: true });
  const right = woodT("right", [L - a, b.t, b.w], b.species, at([(L - a) / 2, b.t / 2, zB]), { seed: 21, raw: true });
  const cut = line("cut", "cut", [[0, b.t + 0.03, zB - b.w / 2], [0, b.t + 0.03, zB + b.w / 2]], { to: 0.5 });
  const things: Thing[] = [left, right, cut, tag("t", words.label, [-a / 2, b.t + 1.6, zB + b.w / 2 + 1.5], "cut")];
  if (way === "miter") {
    things.unshift(tool("saw", "miter-saw", at([0, 0, 0]), [Math.max(10, b.w + 2)]));
    things.push(tool("head", "miter-head", path([[0, [0, 9.5, zB]], [0.22, [0, 9.5, zB]], [0.42, [0, 4.6, zB]], [0.52, [0, 4.6, zB]], [0.66, [0, 9.5, zB]], [1, [0, 9.5, zB]]])));
  } else {
    things.unshift(bench(L + 14, b.w + 16));
    const t: ToolId = way === "hand" ? "hand-saw" : "circular-saw";
    if (way === "track") things.push(tool("rail", "track", at([0.2, b.t, 0], [0, 90, 0]), [b.w + 10]));
    const y = b.t + (way === "track" ? 0.25 : 0);
    things.push(tool("saw", t, way === "hand" ? path([[0, [0, y + 0.8, -b.w / 2 - 1], [0, 90, 0]], [0.2, [0, y + 0.4, -b.w / 2 + 1], [0, 90, 0]], [0.3, [0, y + 0.4, -b.w / 2 - 1], [0, 90, 0]], [0.4, [0, y, 0], [0, 90, 0]], [0.5, [0, y, -2], [0, 90, 0]], [0.6, [0, y - 0.3, b.w / 2], [0, 90, 0]], [1, [0, y - 0.3, b.w / 2], [0, 90, 0]]]) : move([0, y, -b.w / 2 - 5], [0, y, b.w / 2 + 5], 0.15, 0.6, [0, 90, 0])));
  }
  return things;
}

/** A cut made by pushing the work along x past a blade standing at x = 0, z = 0: a rip, a taper, a band-saw cut. The
 *  kept piece is on the +z side (against the fence), the offcut on −z. */
function pushCut(machine: "table-saw" | "band-saw", kept: Thing, off: Thing | null, len: number, o: { fenceZ?: number; extras?: Thing[] } = {}): Thing[] {
  const ride = (th: Thing, drift: number): Thing => {
    if (!("keys" in th)) return th;
    const p = th.keys[0].p;
    const r = th.keys[0].r;
    const x0 = -len / 2 - 7;
    const x1 = len / 2 + 9;
    return { ...th, keys: path([[0, [x0, p[1], p[2]], r], [0.12, [x0, p[1], p[2]], r], [0.62, [x1 - 8, p[1], p[2]], r], [0.82, [x1, p[1], p[2] + drift], r], [1, [x1, p[1], p[2] + drift], r]]) } as Thing;
  };
  return [
    tool("m", machine, at([0, 0, 0]), [Math.max(44, len + 24)]),
    ...(o.fenceZ !== undefined ? [tool("fence", "saw-fence", at([0, 0, o.fenceZ]), [Math.max(40, len + 20)])] : []),
    ride(kept, 0), ...(off ? [ride(off, -1.8)] : []),
    arrow("feed", [-len / 2 - 6, 0.3, -9], [-len / 2 + 6, 0.3, -9], "feed"),
    ...(o.extras ?? []),
  ];
}

/** A cut on a crosscut sled: the work lies across (along z) on a sled that slides along x over the blade; what is
 *  beyond the blade (z < 0) comes off. Used for a crosscut on the table saw — and for slicing an end-grain blank. */
function sledCut(piecesKeep: Thing[], piecesOff: Thing[], sledW: number, extras: Thing[] = []): Thing[] {
  const ride = (th: Thing, drift: number): Thing => {
    if (!("keys" in th)) return th;
    const p = th.keys[0].p;
    const r = th.keys[0].r;
    return { ...th, keys: path([[0, [p[0] - 13, p[1], p[2]], r], [0.14, [p[0] - 13, p[1], p[2]], r], [0.58, [p[0] + 9, p[1], p[2]], r], [0.8, [p[0] + 9, p[1], p[2] + drift], r], [1, [p[0] + 9, p[1], p[2] + drift], r]]) } as Thing;
  };
  return [tool("m", "table-saw", at([0, 0, 0]), [48]), ride(tool("sled", "sled", at([0, 0, 0]), [sledW]), 0), ...piecesKeep.map((p) => ride(p, 0)), ...piecesOff.map((p) => ride(p, -2.2)), ...extras];
}

function roughCutStages(c: Ctx): SubStage[] | null {
  const b = c.plan.cut.boards.find((x) => x.kind === "lumber");
  if (!b) return null;
  const way = c.step.choice.way?.id ?? "miter+ts";
  const cross = way.startsWith("miter") ? "miter" : way === "track" ? "track" : way === "hand" || way === "band" ? "hand" : way.startsWith("sled") ? "sled" : "circ";
  const rip: "table-saw" | "band-saw" | "track" | "hand" = way.endsWith("ts") ? "table-saw" : way === "band" ? "band-saw" : way === "track" ? "track" : "hand";
  const p0 = b.placed[0];
  const cutX = p0 ? p0.x + p0.l + 0.06 : b.l / 2;
  const sec = { l: Math.min(p0?.l ?? b.l / 2, 40), t: b.t, w: b.w };
  const sw = Math.min(p0?.w ?? b.w / 2, b.w);
  const rest = b.w - sw - 0.125;
  const y = sec.t / 2;
  const kept = woodT("kept", [sec.l, sec.t, sw], b.species, at([0, y, sw / 2]), { seed: 21, raw: true });
  const offc = rest > 0.4 ? woodT("off", [sec.l, sec.t, rest], b.species, at([0, y, -rest / 2 - 0.06]), { seed: 22, raw: true }) : null;
  const cutLine = line("cut", "cut", [[-sec.l / 2, sec.t / 2 + 0.03, -sw / 2], [sec.l / 2, sec.t / 2 + 0.03, -sw / 2]], { on: "kept", to: 0.5 });
  let ripThings: Thing[];
  if (rip === "table-saw" || rip === "band-saw") {
    ripThings = pushCut(rip, kept, offc, sec.l, { ...(rip === "table-saw" ? { fenceZ: sw } : {}), extras: [cutLine, tag("f", rip === "table-saw" ? `Fence ${fmtIn(roundTo(sw, 3))} from the blade` : `Saw to the line: ${fmtIn(roundTo(sw, 3))} wide`, [0, 4.6, sw + 3], "cut"), tool("push", "push-stick", path([[0, [-sec.l - 5, sec.t, sw / 2]], [0.12, [-sec.l - 5, sec.t, sw / 2]], [0.62, [sec.l / 2 - 7, sec.t, sw / 2]], [0.8, [sec.l / 2 - 4, sec.t + 2.5, sw / 2 + 2]], [1, [sec.l / 2 - 4, sec.t + 2.5, sw / 2 + 2]]]))] });
  } else {
    ripThings = [bench(sec.l + 16, b.w + 16), kept, ...(offc ? [{ ...offc, keys: path([[0, [0, y, -rest / 2 - 0.06]], [0.7, [0, y, -rest / 2 - 0.06]], [0.9, [0, y, -rest / 2 - 2]], [1, [0, y, -rest / 2 - 2]]]) } as Thing] : []), cutLine,
      ...(rip === "track" ? [tool("rail", "track", at([0, sec.t, 0.2]), [sec.l + 8]), tool("saw", "circular-saw", move([-sec.l / 2 - 5, sec.t + 0.25, 0], [sec.l / 2 + 5, sec.t + 0.25, 0], 0.12, 0.65))] : [tool("saw", "hand-saw", move([-sec.l / 2 - 2, sec.t + 0.2, 0], [sec.l / 2, sec.t - 0.3, 0], 0.12, 0.65))]),
      tag("f", `Rip ${fmtIn(roundTo(sw, 3))} wide`, [0, sec.t + 2.4, sw + 2], "cut")];
  }
  const kinds = new Map<string, Piece[]>();
  for (const p of c.plan.cut.pieces) if (p.material === "wood" && !p.fromSlab) kinds.set(p.partId, [...(kinds.get(p.partId) ?? []), p]);
  const list = [...kinds.values()].sort((a, z) => z[0].cutL - a[0].cutL).slice(0, 7);
  let zz = -list.reduce((a, g) => a + g[0].cutW + 1.6, -1.6) / 2;
  const parts: Thing[] = [];
  const longest = Math.min(CAP, list[0]?.[0].cutL ?? 30);
  list.forEach((g, i) => {
    const p = g[0];
    const l = Math.min(p.cutL, CAP);
    parts.push(woodT(`p${i}`, [l, p.roughT, p.cutW], p.species, at([-longest / 2 + l / 2, p.roughT / 2, zz + p.cutW / 2]), { seed: 30 + i, raw: true }));
    parts.push(tag(`pl${i}`, `${g[0].label.replace(/\d+$/, "")} · ${g.length} × ${p.name}`, [i % 2 ? -longest / 2 + l - 3 : -longest / 2 + 4, p.roughT + 0.9, zz + p.cutW / 2], "ink"));
    zz += p.cutW + 1.6;
  });
  const label = { label: p0 ? `${p0.label}: its length + ${fmtIn(1)}` : "Cut to rough length" };
  const crossThings = cross === "sled"
    ? sledCut([{ ...woodT("keep", [Math.min(b.l, 40) - 14, b.t, b.w], b.species, at([0, b.t / 2, (Math.min(b.l, 40) - 14) / 2], [0, 90, 0]), { seed: 21, raw: true }) }], [woodT("offc", [14, b.t, b.w], b.species, at([0, b.t / 2, -7], [0, 90, 0]), { seed: 21, raw: true })], Math.min(b.l, 40) + 4, [tag("t", label.label, [3, b.t + 3, -8], "cut")])
    : crosscut(cross, b, cutX, label);
  return [
    { title: "Crosscut each board into sections", text: "Follow the chalk: cut across the grain first, so every piece is short enough to handle. The red line is the cut.", shot: shot(crossThings, 5), tool: c.step.choice.way?.label },
    { title: "Rip each section into strips", text: `Along the grain. The straight edge rides the fence; the part comes out between the fence and the blade, ${fmtIn(roundTo(sw, 3))} wide.`, shot: shot(ripThings, 5), tool: c.step.choice.way?.label },
    { title: "Every part cut out and labelled", text: "Write each part's letter on it in chalk as it comes off the saw. All still a little over size.", shot: shot([bench(longest + 40, Math.abs(zz) * 2 + 14), ...parts], 3) },
  ];
}

// ── Milling ──────────────────────────────────────────────────────────────────────────────────────────────────────

function jointStages(c: Ctx, sq = false): SubStage[] | null {
  const p = repPiece(c.plan);
  if (!p) return null;
  const blank = sq ? c.plan.model.parts.find((x) => x.lam) : null;
  const L = Math.min(blank ? blank.l : p.cutL, 46);
  const T = blank ? blank.t + 0.2 : p.roughT;
  const W = blank ? blank.w + 0.2 : p.cutW;
  const sp = blank?.species ?? p.species;
  const way = c.step.choice.way?.id ?? "jointer";
  const bedW = Math.max(8, W + 1.5);
  const fz = -bedW / 2 + 0.35;
  const hand = way === "hand";
  const face: Thing[] = hand
    ? [bench(L + 16, W + 16), woodT("w", [L, T, W], sp, at([0, T / 2, 0]), { seed: 41, raw: true }), tool("plane", "hand-plane", path([[0, [-L / 2 + 4, T, -W / 4]], [0.3, [L / 2 - 4, T, -W / 4]], [0.36, [-L / 2 + 4, T, W / 4]], [0.7, [L / 2 - 4, T, W / 4]], [1, [L / 2 - 4, T, W / 4]]])), tag("t", "Plane across the high spots first, then along the grain", [0, T + 3.4, 0])]
    : way === "sled"
      ? [tool("m", "planer", at([0, 0, 0]), [T + 0.8, Math.max(13, W + 2)]), woodT("sled", [L + 6, 0.75, W + 2], "yellow-birch", move([-L / 2 - 12, 0.375, 0], [L / 2 + 12, 0.375, 0]), { seed: 3 }), woodT("w", [L, T, W], sp, move([-L / 2 - 12, 0.75 + T / 2, 0], [L / 2 + 12, 0.75 + T / 2, 0]), { seed: 41, raw: true }), tag("t", "On a flat sled, shimmed so it cannot rock", [0, T + 16, 0], "ok")]
      : [tool("m", "jointer", at([0, 0, 0]), [bedW, L + 26]), woodT("w", [L, T, W], sp, move([-L / 2 - 3, T / 2, fz + W / 2], [L / 2 + 3, T / 2, fz + W / 2]), { seed: 41, raw: true }), arrow("feed", [-L / 2 - 2, T + 1.6, fz + W / 2], [-L / 2 + 10, T + 1.6, fz + W / 2]), tag("t", "Face down over the cutterhead, light passes", [0, T + 3.6, fz + W / 2], "cut"), tool("pb", "push-stick", move([-L - 1, T, fz + W / 2], [3, T, fz + W / 2]))];
  const edge: Thing[] = hand
    ? [bench(L + 16, W + 16), woodT("w", [L, T, W], sp, at([0, W / 2, 0], [90, 0, 0]), { seed: 41, raw: true }), tool("plane", "hand-plane", move([-L / 2 + 4, W, 0], [L / 2 - 4, W, 0], 0.1, 0.7)), tool("sq", "square", at([L / 2 - 3, W, 1.5], [0, 0, 0]))]
    : [tool("m", "jointer", at([0, 0, 0]), [bedW, L + 26]), woodT("w", [L, T, W], sp, move([-L / 2 - 3, W / 2, fz + T / 2], [L / 2 + 3, W / 2, fz + T / 2], 0.15, 0.85, [90, 0, 0]), { seed: 41, raw: true }), arrow("feed", [-L / 2 - 2, W + 1.4, fz + T / 2], [-L / 2 + 10, W + 1.4, fz + T / 2]), tag("t", "The flat face against the fence", [0, W + 3.4, fz], "cut")];
  const y = T + 0.03;
  const marks: Thing[] = [bench(L + 16, W + 16), woodT("w", [L, T, W], sp, at([0, T / 2, 0]), { seed: 41, raw: true }),
    line("sq1", "pencil", [[-L * 0.3, y, -W * 0.2], [-L * 0.2, y, W * 0.2], [-L * 0.1, y, -W * 0.2], [0, y, W * 0.2], [L * 0.1, y, -W * 0.2], [L * 0.2, y, W * 0.2]], { from: 0.1 }),
    line("v", "pencil", [[L * 0.3, y, W * 0.5 - 1.6], [L * 0.34, y, W * 0.5 - 0.05], [L * 0.38, y, W * 0.5 - 1.6]], { from: 0.4 }),
    tag("a", "This face is flat", [-L * 0.05, T + 1.6, 0], "ok", { from: 0.15 }), tag("b", "This edge is square to it", [L * 0.34, T + 1.2, W / 2 + 1.4], "ok", { from: 0.45 }), tool("pencil", "pencil", at([L * 0.42, T + 0.2, W * 0.1], [0, 30, 0]))];
  return [
    { title: sq ? "Flatten one face of each blank" : "Flatten one face", text: sq ? "The glued blank is a little rough: one face flat first." : "One face of every part, until it lies flat with no rock.", shot: shot(face, 5), tool: c.step.choice.way?.label },
    { title: "Square one edge to that face", text: "Stand the part on edge, its flat face tight to the fence.", shot: shot(edge, 5), tool: c.step.choice.way?.label },
    { title: "Mark the flat face and the square edge", text: "Every later cut measures from these two. The pencil marks say which they are.", shot: shot(marks, 4) },
  ];
}

function planeStages(c: Ctx, o: { blank?: boolean; panel?: Thing[]; size?: { l: number; t: number; w: number }; title?: string } = {}): SubStage[] | null {
  const p = repPiece(c.plan);
  if (!p && !o.size) return null;
  const L = Math.min(o.size?.l ?? p!.cutL, 46);
  const T = o.size?.t ?? p!.finalT;
  const W = o.size?.w ?? p!.cutW;
  const sp = p?.species ?? c.wood;
  const way = c.step.choice.way?.id ?? "planer";
  const machine: ToolId = way.startsWith("drum") ? "drum-sander" : "planer";
  const ride = (th: Thing): Thing => ("keys" in th ? ({ ...th, keys: move([th.keys[0].p[0] - L / 2 - 11, th.keys[0].p[1], th.keys[0].p[2]], [th.keys[0].p[0] + L / 2 + 11, th.keys[0].p[1], th.keys[0].p[2]]) } as Thing) : th);
  const work: Thing[] = o.panel ? o.panel.map(ride) : [woodT("w", [L, T, W], sp, move([-L / 2 - 11, T / 2, 0], [L / 2 + 11, T / 2, 0]), { seed: 41, raw: true })];
  const pass: Thing[] = way === "hand"
    ? [bench(L + 16, W + 16), ...(o.panel ?? [woodT("w", [L, T, W], sp, at([0, T / 2, 0]), { seed: 41, raw: true })]), tool("plane", "hand-plane", along(zigzag(L - 8, W * 0.6, T, 3), 0.08, 0.9)), tag("t", `Down to ${fmtIn(T)} — check with a gauge line all round`, [0, T + 3.2, 0], "cut")]
    : [tool("m", machine, at([0, 0, 0]), [T, Math.max(13, W + 2)]), ...work, arrow("feed", [-L / 2 - 9, T + 1, -W / 2 - 2], [-L / 2 + 3, T + 1, -W / 2 - 2]), tag("t", `${machine === "planer" ? "Flat face down" : "Light passes"} · out at ${fmtIn(T)}`, [0, 15.5, 0], "cut")];
  const flip: Thing[] = [bench(L + 16, W + 16), woodT("w", [L, T, W], sp, path([[0, [0, T / 2, 0], [0, 0, 0]], [0.2, [0, 4, 0], [0, 0, 0]], [0.5, [0, 4, 0], [180, 0, 0]], [0.62, [0, 4, 0], [180, 180, 0]], [0.85, [0, T / 2, 0], [180, 180, 0]], [1, [0, T / 2, 0], [180, 180, 0]]]), { seed: 41, raw: true }), line("turn", "pencil", arc([0, 4, 0], W / 2 + 1.5, "x", 200, 340), { from: 0.15, to: 0.7 }), tag("t", "Flip it over and end for end between passes", [0, T + 7.5, 0], "ok")];
  const kinds = [...new Set(c.plan.cut.pieces.filter((x) => x.material === "wood" && !x.fromSlab && Math.abs(x.finalT - T) < 0.01).map((x) => x.name))];
  const same: Thing[] = [bench(L + 16, 4 * (W + 1) + 12), ...[0, 1, 2, 3].map((i) => woodT(`s${i}`, [L, T, W], sp, at([0, T / 2, (i - 1.5) * (W + 1)]), { seed: 50 + i })), tool("cal", "calipers", at([L / 2 - 2, T / 2, 1.5 * (W + 1) + W / 2 + 0.6])), tag("t", `${fmtIn(T)} — every one of them`, [L / 2 - 6, T + 2.4, 1.5 * (W + 1) + W / 2 + 2.4], "cut"), tag("k", kinds.slice(0, 3).join(", "), [-L / 4, T + 1, -1.5 * (W + 1) - W / 2 - 2])];
  if (o.panel) return [{ title: o.title ?? "Plane it flat", text: "Both faces, the last pass on each at the same setting.", shot: shot(pass, 5), tool: c.step.choice.way?.label }];
  return [
    { title: o.blank ? "Plane the other faces to size" : "Through the planer, flat face down", text: `The planer makes the top face parallel to the one on its bed. A little each pass, down to ${fmtIn(T)}.`, shot: shot(pass, 5), tool: c.step.choice.way?.label },
    { title: "Flip between passes", text: "Take the same off both faces: the board stays flat when it comes to rest.", shot: shot(flip, 5) },
    { title: "All parts of one thickness, one setting", text: "Run every part of the same thickness through at the last setting, one after the other.", shot: shot(same, 3) },
  ];
}

// ── Gluing boards into a panel (a top, a shelf, a board, a blank, the rows of an end-grain board) ─────────────────

/** One piece of a glue-up. `cells`: a row of an end-grain board — the blocks along it, each of its own wood. */
type Strip = { w: number; species: string; seed: number; cells?: Array<{ w: number; species: string; seed: number }> };

function glueUpStages(c: Ctx, strips: Strip[], L0: number, T: number, o: { what: string; across?: boolean; up?: boolean; wait?: boolean }): SubStage[] {
  const L = Math.min(L0, 56);
  const W = strips.reduce((a, s) => a + s.w, 0);
  const y = 1.7 + T / 2;
  const gap = 1.3;
  const n = strips.length;
  // `across`: the pieces follow one another along x (the rows of an end-grain board), each `L` long across (z)
  const centres: number[] = [];
  let acc = -W / 2;
  for (const s of strips) {
    centres.push(acc + s.w / 2);
    acc += s.w;
  }
  const pos = (i: number, apart: boolean): V3 => {
    const k = centres[i] + (apart ? (i - (n - 1) / 2) * gap : 0);
    return o.across ? [k, y, 0] : [0, y, k];
  };
  const size = (s: Strip): V3 => (o.across ? [s.w, T, L] : [L, T, s.w]);
  const piece = (i: number, keys: Key[]): Thing[] => {
    const st = strips[i];
    if (!st.cells || !o.across) return [woodT(`s${i}`, size(st), st.species, keys, { seed: st.seed, ...(o.up ? { up: true } : {}) })];
    // a row of an end-grain board: its blocks, one after another across the board
    const total = st.cells.reduce((a, x) => a + x.w, 0);
    const k = L / (total || 1);
    let z = -L / 2;
    return st.cells.map((cell, j) => {
      const zc = z + (cell.w * k) / 2;
      z += cell.w * k;
      return woodT(`s${i}_${j}`, [st.w, T, cell.w * k], cell.species, keys.map((q) => ({ ...q, p: [q.p[0], q.p[1], q.p[2] + zc] as V3 })), { seed: cell.seed + i, ...(o.up ? { up: true } : {}) });
    });
  };
  const together = strips.flatMap((_, i) => piece(i, at(pos(i, false))));
  const apart = strips.flatMap((_, i) => piece(i, at(pos(i, true))));
  const closing = strips.flatMap((_, i) => piece(i, move(pos(i, true), pos(i, false), 0.08, 0.36)));
  const top = y + T / 2 + 0.03;
  const span = o.across ? W : L;
  const cross = o.across ? L : W;
  const tri: V3[] = o.across ? [[-W / 2 + 0.4, top, -L * 0.36], [W / 2 - 0.4, top, 0], [-W / 2 + 0.4, top, L * 0.36], [-W / 2 + 0.4, top, -L * 0.36]] : [[-L * 0.36, top, -W / 2 + 0.4], [L * 0.36, top, 0], [-L * 0.36, top, W / 2 - 0.4], [-L * 0.36, top, -W / 2 + 0.4]];
  const seamAt = (i: number, apartNow: boolean): number => centres[i] + strips[i].w / 2 + (apartNow ? (i - (n - 1) / 2) * gap : 0);
  const glueLines: Thing[] = [];
  const bottle: Array<[number, V3, V3?]> = [];
  const lim = Math.min(n - 1, 8);
  for (let i = 0; i < lim; i++) {
    const s = seamAt(i, true) + 0.03;
    const a: V3 = o.across ? [s, y + T * 0.2, -L / 2 + 0.6] : [-L / 2 + 0.6, y + T * 0.2, s];
    const b: V3 = o.across ? [s, y + T * 0.2, L / 2 - 0.6] : [L / 2 - 0.6, y + T * 0.2, s];
    const t0 = 0.08 + (0.8 * i) / lim;
    const t1 = 0.08 + (0.8 * (i + 0.8)) / lim;
    glueLines.push(line(`g${i}`, "glue", [a, b], { from: (t0 + t1) / 2 }));
    if (i < 4) bottle.push([t0, [a[0], y + T / 2 + 0.4, a[2]]], [t1, [b[0], y + T / 2 + 0.4, b[2]]]);
  }
  const nClamps = Math.max(3, Math.min(7, Math.ceil(span / 12) + 1));
  const clamps: Thing[] = [];
  for (let j = 0; j < nClamps; j++) {
    const k = -span / 2 + ((j + 0.5) * span) / nClamps;
    const over = j % 2 === 1;
    const p: V3 = o.across ? [0, over ? y + T / 2 + 0.55 : y - T / 2 - 0.55, k] : [k, over ? y + T / 2 + 0.55 : y - T / 2 - 0.55, 0];
    const r: V3 = o.across ? [0, 90, over ? 180 : 0] : [over ? 180 : 0, 0, 0];
    clamps.push(tool(`c${j}`, "clamp", at(p, r), [cross + 0.6]));
  }
  const clampsIn = clamps.map((cl, j) => (cl.kind === "tool" ? { ...cl, keys: appear(cl.keys, 0.42 + j * 0.06) } : cl));
  const squeeze: Thing[] = [];
  for (let i = 0; i < Math.min(n - 1, 10); i++) {
    const s = seamAt(i, false);
    squeeze.push(line(`q${i}`, "glue", o.across ? [[s, top, -L / 2 + 0.5], [s, top, L / 2 - 0.5]] : [[-L / 2 + 0.5, top, s], [L / 2 - 0.5, top, s]], { from: 0.86 }));
  }
  const glue = glueOf(c.plan.design.glue);
  const seam0 = seamAt(0, false);
  const out: SubStage[] = [
    { title: "Put the pieces in order", text: `${n} ${o.what}, the best faces up, the grain running the same way. A chalk triangle across them puts them back in order in a second.`, shot: shot([bench(L + 16, W + 16), ...together.map((t) => (t.kind === "wood" ? { ...t, keys: at([t.keys[0].p[0], T / 2, t.keys[0].p[2]]) } : t)), line("tri", "chalk", tri.map((p): V3 => [p[0], T + 0.03, p[2]]), { from: 0.15 }), tag("t", "Chalk triangle", [tri[1][0], T + 1.4, tri[1][2]], "ok", { from: 0.2 })], 3) },
    { title: "Glue on every edge that meets", text: `${glue.name}: a line down each edge, spread to cover it. ${glue.openMin ? `You have about ${glue.openMin[0]}–${glue.openMin[1]} minutes before it skins.` : ""}`, shot: shot([...clamps.filter((_, j) => j % 2 === 0), ...apart, ...glueLines, tool("glue", "glue-bottle", path(bottle.length ? bottle : [[0, [0, y + 2, 0]]]))], 6), tool: "Glue bottle or roller" },
    { title: "Clamp: one under, one over", text: "Close the joints, then clamp across — alternating under and over so the panel stays flat. Tighten until a thin bead squeezes out along every line.", shot: shot([...clamps.filter((_, j) => j % 2 === 0), ...clampsIn.filter((_, j) => j % 2 === 1), ...closing, ...squeeze, tag("t", "A thin bead of squeeze-out = enough glue", [0, top + 3.2, 0], "glue", { from: 0.86 })], 6), tool: c.step.choice.way?.label },
    { title: "Wipe the squeeze-out, check it is flat", text: "A damp rag along each glue line now saves an hour of scraping later. A straightedge across shows a board that has slipped.", shot: shot([...clamps, ...together, tool("rag", "rag", o.across ? move([seam0, top, -L / 2 + 2], [seam0, top, L / 2 - 2], 0.1, 0.6) : move([-L / 2 + 2, top, seam0], [L / 2 - 2, top, seam0], 0.1, 0.6)), tool("se", "straightedge", appear(at([0, top + 0.02, 0], o.across ? [0, 0, 0] : [0, 90, 0]), 0.62), [cross + 4])], 5) },
  ];
  if (o.wait !== false && c.step.waitMin) out.push({ title: `Leave it: ${minutesWords(c.step.waitMin)}`, text: `${c.step.waitWhy}.`, shot: shot([...clamps, ...together, tool("clock", "clock", at([span / 2 + 6, 6, 0]), [c.step.waitMin / 60]), tag("t", `Wait ${minutesWords(c.step.waitMin)}`, [span / 2 + 6, 12.5, 0], "glue")], 3) });
  return out;
}

const stripsOf = (p: Panel): Strip[] => p.strips.map((s) => ({ w: s.z1 - s.z0, species: s.species, seed: s.seed }));
const lengthOf = (p: Panel): number => Math.max(...p.outline.map((q) => q[0])) - Math.min(...p.outline.map((q) => q[0]));
const widthOf = (p: Panel): number => Math.max(...p.outline.map((q) => q[1])) - Math.min(...p.outline.map((q) => q[1]));

/** A panel as its glued strips, lying on the bench (before it is cut to its shape). */
function panelStrips(p: Panel, L: number, y: number): Thing[] {
  return p.strips.map((s, i) => woodT(`p${i}`, [L, p.thick, s.z1 - s.z0], s.species, at([0, y, (s.z0 + s.z1) / 2]), { seed: s.seed }));
}

// ── Flattening, sizing, edges ────────────────────────────────────────────────────────────────────────────────────

function flattenStages(c: Ctx, p: Panel, what: string): SubStage[] {
  const L = Math.min(lengthOf(p), 58);
  const W = widthOf(p);
  const T = p.thick;
  const way = c.step.choice.way?.id ?? "planer";
  const blocks = p.look === "end";
  const work = (): Thing[] => (blocks || !p.strips.length ? [{ kind: "panel", id: "panel", panel: p.id, keys: at([0, T / 2, 0]) }] : panelStrips(p, L, T / 2));
  const top = T + 0.03;
  const scribble = line("scr", "pencil", zigzag(L - 4, W - 2, top, 6), { from: 0.1 });
  const machine = way === "planer" || way.startsWith("drum") || way === "sections" || way === "jp";
  let pass: Thing[];
  let words: string;
  if (machine) {
    const m: ToolId = way.startsWith("drum") ? "drum-sander" : "planer";
    pass = [tool("m", m, at([0, 0, 0]), [T, Math.max(13, W + 2)]), ...work().map((th): Thing => ("keys" in th ? ({ ...th, keys: move([th.keys[0].p[0] - L / 2 - 11, th.keys[0].p[1], th.keys[0].p[2]], [th.keys[0].p[0] + L / 2 + 11, th.keys[0].p[1], th.keys[0].p[2]]) } as Thing) : th)), tag("t", m === "planer" ? "Light passes, both faces" : "Light passes — never force it", [0, 15.5, 0], "cut")];
    words = m === "planer" ? "Through the planer in light passes, turning it over between them." : "Through the drum sander in light passes; it flattens slowly but safely.";
  } else if (way === "sled" || way === "cnc") {
    pass = [bench(L + 20, W + 22), ...work(), tool("rails", "router-sled", at([0, 0, 0]), [L + 10, W + 6, T + 2.2]), tool("bridge", "caul", along(zigzag(L - 2, W - 1, T + 2.2, 5).map(([x, yy]): V3 => [x, yy - 0.76, 0]), 0.06, 0.92, [0, 90, 0]), [W + 9]), tool("r", "router", along(zigzag(L - 2, W - 1, T + 2.2, 5), 0.06, 0.92)), { ...scribble, from: 0, to: 0.8 } as Thing, tag("t", "Overlapping passes with a surfacing bit", [0, T + 9, 0], "cut")];
    words = "The router rides on rails above the work and shaves it flat in overlapping passes. Shim the work first so it cannot rock.";
  } else if (way === "hand") {
    pass = [bench(L + 16, W + 16), ...work(), tool("plane", "hand-plane", along([[-L / 2 + 5, T, -W / 2 + 2], [L / 4, T, W / 2 - 2], [-L / 4, T, -W / 2 + 2], [L / 2 - 5, T, W / 2 - 2], [-L / 2 + 5, T, 0], [L / 2 - 5, T, 0]], 0.06, 0.92, [0, -25, 0])), { ...scribble, from: 0, to: 0.8 } as Thing, tag("t", "Across the grain first, then along it", [0, T + 3.4, 0], "cut")];
    words = "Diagonally across the grain to take the high spots down, then long strokes along the grain.";
  } else {
    pass = [bench(L + 16, W + 16), ...work(), tool("s", "sander", along(zigzag(L - 6, W - 4, T, 5), 0.06, 0.92)), { ...scribble, from: 0, to: 0.8 } as Thing, tag("t", "Level the glue lines; keep the sander flat", [0, T + 4.4, 0], "cut")];
    words = "A random-orbit sander levels the joints. Keep it flat and moving — tipping it digs a hollow.";
  }
  return [
    { title: "Scribble pencil all over it", text: "When every pencil mark is gone, the surface is flat. No marks left in a low spot means keep going.", shot: shot([bench(L + 16, W + 16), ...work(), scribble, tool("pencil", "pencil", along(zigzag(L - 4, W - 2, top + 0.2, 6), 0.1, 0.9))], 4) },
    { title: `Flatten the ${what}`, text: words, shot: shot(pass, 6), tool: c.step.choice.way?.label },
    { title: "Check it both ways and corner to corner", text: "No light under a straightedge anywhere: along, across and on both diagonals.", shot: shot([bench(L + 16, W + 16), ...work(), tool("se", "straightedge", path([[0, [0, top, 0], [0, 0, 0]], [0.3, [0, top, 0], [0, 0, 0]], [0.5, [0, top, 0], [0, 90, 0]], [0.7, [0, top, 0], [0, 90, 0]], [0.9, [0, top, 0], [0, 35, 0]], [1, [0, top, 0], [0, 35, 0]]]), [Math.min(L, 40)]), tag("t", "No light under it", [0, top + 2.6, W / 2 + 2], "ok")], 5) },
  ];
}

/** Cutting a glued panel to its finished shape: the lines first, then the saw along them, then the shape. */
function sizeStages(c: Ctx, p: Panel, o: { what: string; over?: number; corner?: number }): SubStage[] {
  const L = lengthOf(p);
  const W = widthOf(p);
  const T = p.thick;
  const over = o.over ?? 1;
  const whole = p.look === "end" || !p.strips.length;
  const rough: Thing[] = whole ? [{ kind: "panel", id: "rough", panel: p.id, keys: at([0, T / 2, 0]) }] : panelStrips(p, L + over, T / 2);
  // a board small enough for the table saw's sled is trimmed there: it lies across the sled, its end past the blade
  const onSled = /sled/i.test(c.step.choice.way?.label ?? "") && L <= 30;
  const sledShot = (): Thing[] => sledCut([{ kind: "panel", id: "rough", panel: p.id, keys: at([0, 0.3 + T / 2, L / 2 - 0.25], [0, 90, 0]) }], [woodT("sliver", [W, T, 0.3], p.blocks?.[0]?.species ?? p.strips[0]?.species ?? c.wood, at([0, 0.3 + T / 2, -0.32]), { seed: 9 })], Math.max(24, W + 8), [tag("t", "Trim each end square, then the sides at the fence", [0, T + 6, 0], "cut")]);
  const y = T + 0.03;
  const outline: V3[] = [...p.outline, p.outline[0]].map(([x, z]): V3 => [x, y, z]);
  const curved = p.outline.length > 8;
  const round = p.outline.length > 40;
  const way = c.step.choice.way?.id ?? "track";
  const sawName: ToolId = round ? "jigsaw" : way === "hand" ? "hand-saw" : "circular-saw";
  const sawPath: V3[] = round ? outline.filter((_, i) => i % 3 === 0).map(([x, , z]): V3 => [x * 1.02, T, z * 1.02]) : [[-L / 2 - 5, T + 0.25, W / 2], [L / 2 + 5, T + 0.25, W / 2]];
  return [
    { title: "Mark the finished size", text: `${fmtIn(L)} × ${fmtIn(W)}${round ? " — set out with a trammel or a string and a pencil" : ""}. The red line is where the saw goes; the waste is outside it.`, shot: shot([bench(L + 18, W + 18), ...rough, line("o", "cut", outline, { from: 0.1 }), tag("l", fmtIn(L), [0, y + 1.2, W / 2 + 2.4], "cut", { from: 0.2 }), tag("w", fmtIn(W), [L / 2 + 3.4, y + 1.2, 0], "cut", { from: 0.3 }), line("dl", "dim", [[-L / 2, y, W / 2 + 1.6], [L / 2, y, W / 2 + 1.6]], { from: 0.2 }), line("dw", "dim", [[L / 2 + 1.8, y, -W / 2], [L / 2 + 1.8, y, W / 2]], { from: 0.3 }), tool("sq", "square", at([-L / 2 + 1, y, -W / 2 + 1])), tool("tape", "tape", at([-L / 2, y, W / 2 + 4.4]), [Math.min(L, 40)])], 4) },
    { title: round ? "Saw just outside the line" : "Saw to the line", text: round ? "A jigsaw 1/8 in. outside the line all the way round; a router on a trammel then trims it exactly to the line." : onSled ? "On the sled the end is cut square to the edge that rides its fence. Trim one end, turn the board, trim the other; then rip the two long sides at the saw's fence." : "A straight rail clamped on the line guides the saw. Cut the ends first, then the long sides.", shot: onSled ? shot(sledShot(), 6) : shot([bench(L + 18, W + 18), ...rough, line("o", "cut", outline), ...(round ? [] : [tool("rail", "track", at([0, T, W / 2 + 0.2]), [L + 8])]), tool("saw", sawName, along(sawPath, 0.1, 0.9))], 6), tool: c.step.choice.way?.label },
    { title: curved && !round ? "Round the corners" : `The ${o.what}, to size`, text: curved && !round ? `Saw each corner off close to its ${fmtIn(o.corner ?? 2)} curve, then sand to the line with the ${o.what} flat on the bench.` : "Ease the sawn edges with a block plane or sandpaper.", shot: shot([bench(L + 18, W + 18), { kind: "panel", id: "panel", panel: p.id, keys: at([0, T / 2, 0]) }, tag("l", `${fmtIn(L)} × ${fmtIn(W)}`, [0, y + 1.8, W / 2 + 2.4], "ok"), ...(curved && !round ? [tool("s", "sander", along([[L / 2 - 1, T, W / 2 - 1], [L / 2 - 1, T, -W / 2 + 1], [-L / 2 + 1, T, -W / 2 + 1], [-L / 2 + 1, T, W / 2 - 1]], 0.1, 0.9))] : [])], 4) },
  ];
}

function edgeStages(c: Ctx, p: Panel, words: string, o: { groove?: boolean } = {}): SubStage[] {
  const T = p.thick;
  const L = lengthOf(p);
  const W = widthOf(p);
  const ring: V3[] = [...p.outline, p.outline[0]].filter((_, i, a) => a.length < 20 || i % 2 === 0 || i === a.length - 1).map(([x, z]): V3 => [x, T, z]);
  const inset = 0.75 + 0.25;
  const groove: V3[] = [[-L / 2 + inset, T + 0.03, -W / 2 + inset], [L / 2 - inset, T + 0.03, -W / 2 + inset], [L / 2 - inset, T + 0.03, W / 2 - inset], [-L / 2 + inset, T + 0.03, W / 2 - inset], [-L / 2 + inset, T + 0.03, -W / 2 + inset]];
  const panel: Thing = { kind: "panel", id: "panel", panel: p.id, keys: at([0, T / 2, 0]) };
  if (o.groove) return [
    { title: "Mark the groove", text: "3/4 in. in from the edge all round. Clamp a template or set the router's edge guide to it.", shot: shot([bench(L + 16, W + 16), panel, line("g", "cut", groove, { from: 0.1 }), tag("t", "3/4 in. in", [L / 2 - inset, T + 1.4, 0], "cut", { from: 0.2 })], 3) },
    { title: "Rout it in two passes", text: "A round-nose bit, half the depth each pass, moving steadily — stopping in one place burns the wood.", shot: shot([bench(L + 16, W + 16), panel, line("g", "cut", groove, { to: 0.9 }), tool("r", "router", along(groove.map(([x, , z]): V3 => [x, T, z]), 0.08, 0.92)), arrow("dir", [-L / 4, T + 4.5, -W / 2 + inset], [L / 4, T + 4.5, -W / 2 + inset], "feed")], 6), tool: c.step.choice.way?.label },
  ];
  return [
    { title: "Rout the edge", text: `${words}. Move the router against the bit's rotation — anticlockwise round the outside — the end grain first, then the long sides.`, shot: shot([bench(L + 16, W + 16), panel, tool("r", "router", along(ring, 0.08, 0.92)), arrow("dir", [-L / 4, T + 4.5, W / 2 + 1], [L / 4, T + 4.5, W / 2 + 1], "feed"), tag("t", "Two light passes", [0, T + 6, W / 2 + 1], "cut")], 6), tool: c.step.choice.way?.label },
    { title: "Soften it by hand", text: "A few strokes of 180 grit on a block along every edge: no sharp corner left to chip.", shot: shot([bench(L + 16, W + 16), panel, tool("b", "sanding-block", along(ring.map(([x, yy, z]): V3 => [x * 0.99, yy, z * 0.99]), 0.08, 0.92))], 5) },
  ];
}

// ── Sanding and finishing ────────────────────────────────────────────────────────────────────────────────────────

function mainPanel(c: Ctx): Panel | null {
  return c.plan.model.panels.find((p) => p.id === "top" || p.id === "board" || p.id === "slab") ?? c.plan.model.panels.find((p) => p.material === "wood") ?? null;
}

function sandStages(c: Ctx): SubStage[] | null {
  const p = mainPanel(c);
  if (!p) return null;
  const L = lengthOf(p);
  const W = widthOf(p);
  const T = p.thick;
  const panel: Thing = { kind: "panel", id: "panel", panel: p.id, keys: at([0, T / 2, 0]) };
  const end = p.look === "end";
  const river = c.plan.model.river !== null;
  const grits = river ? ["80", "120", "150", "180", "220", "320"] : end ? ["80", "120", "150", "180", "220"] : ["120", "150", "180", "220"];
  const pass = (g: string, rows: number, first: boolean): SubStage => ({
    title: `${g} grit`, text: first ? "Pencil lines all over, then sand until they are gone — slowly, the sander flat, each pass half over the last." : `New pencil lines, then ${g} grit until they are gone. It takes out the scratches the last grit left.`,
    shot: shot([bench(L + 16, W + 16), panel, line("scr", "pencil", zigzag(L - 4, W - 2, T + 0.03, 6), { to: 0.82 }), tool("s", "sander", along(zigzag(L - 6, W - 5, T, rows), 0.06, 0.92)), tag("t", `${g} grit`, [0, T + 5, W / 2 + 2], "cut")], 5), tool: c.step.choice.way?.label,
  });
  const picks = grits.length > 4 ? [grits[0], grits[2], grits[grits.length - 1]] : [grits[0], grits[1], grits[grits.length - 1]];
  return [
    pass(picks[0], 5, true),
    { ...pass(picks[1], 6, false), title: `${grits.slice(1, -1).join(", ")} grit` },
    pass(picks[2], 7, false),
    { title: c.plan.design.kind === "board" ? "Raise the grain, sand once more" : "Wipe off every bit of dust", text: c.plan.design.kind === "board" ? "Wipe it with a damp cloth, let it dry, then one more light pass at the last grit: it will not go rough the first time it is washed." : "Vacuum, then a cloth barely damp. Look along the surface under a low light for any scratch left.", shot: shot([bench(L + 16, W + 16), panel, tool("rag", "rag", along(zigzag(L - 6, W - 4, T + 0.03, 4), 0.08, 0.9))], 4) },
  ];
}

function coatStages(c: Ctx, n: number): SubStage[] | null {
  const p = mainPanel(c);
  if (!p) return null;
  const f = finishOf(c.plan.design.finish);
  const L = lengthOf(p);
  const W = widthOf(p);
  const T = p.thick;
  const oil = f.kind !== "film";
  const spray = c.step.choice.way?.id === "spray";
  const t: ToolId = spray ? "spray-gun" : oil ? "rag" : "brush";
  // the first coat goes on bare wood; later coats on wood that already has its colour
  const raw: Thing = { kind: "panel", id: "panel", panel: p.id, ...(n === 1 ? { raw: true } : {}), keys: at([0, T / 2, 0]) };
  const wet: Thing = { kind: "panel", id: "wet", panel: p.id, wipe: { from: 0.08, to: 0.9 }, keys: at([0, T / 2 + 0.012, 0]) };
  const done: Thing = { kind: "panel", id: "wet", panel: p.id, keys: at([0, T / 2, 0]) };
  const rows = Math.max(3, Math.round(W / 5));
  const out: SubStage[] = [];
  if (n > 1 && f.sandBetween) out.push({ title: "Sand lightly before this coat", text: `${f.sandBetween}. Just enough to dull the shine and knock down the dust nibs; then wipe the dust off.`, shot: shot([bench(L + 16, W + 16), raw, tool("b", "sanding-block", along(zigzag(L - 6, W - 4, T, 4), 0.08, 0.9)), tag("t", "320 grit, a light hand", [0, T + 3.4, W / 2 + 2], "cut")], 4) });
  out.push({
    title: oil ? (f.kind === "board-oil" ? "Flood it with oil" : "Wipe the finish on") : spray ? "Spray a thin, wet coat" : "Brush on a thin coat", text: `${f.name}: ${f.application.toLowerCase()}. Work along the grain, one board's width at a time, keeping a wet edge.`,
    shot: shot([bench(L + 16, W + 16), raw, wet, tool("t", t, along(zigzag(L - 4, W - 3, T + (spray ? 5 : 0.05), rows), 0.08, 0.9)), tool("can", f.kind === "board-oil" || f.kind === "oil" ? "oil-bottle" : "can", at([L / 2 + 5, 0, -W / 4])), tag("tc", `Coat ${n} of ${f.coats}`, [0, T + 5.4, W / 2 + 2], "cut")], 6), tool: c.step.choice.way?.label,
  });
  if (oil) out.push({ title: f.kind === "board-oil" ? "Let it soak, then wipe it dry" : "Wipe off all the excess", text: f.kind === "board-oil" ? "Give the oil 20 minutes to soak in, add more where it disappears, then wipe the board dry and buff it." : "After a few minutes wipe it all off with clean cloths: what is left on the surface never hardens. Lay the oily rags flat outside to dry — in a heap they can catch fire.", shot: shot([bench(L + 16, W + 16), done, tool("t", "rag", along(zigzag(L - 4, W - 3, T + 0.05, rows), 0.08, 0.9))], 5) });
  if (c.step.waitMin) out.push({ title: `Let it dry: ${minutesWords(c.step.waitMin)}`, text: `${c.step.waitWhy}. Keep dust away from it while it is wet.`, shot: shot([bench(L + 16, W + 16), done, tool("clock", "clock", at([L / 2 + 6, 6, 0]), [c.step.waitMin / 60]), tag("t", `Wait ${minutesWords(c.step.waitMin)}`, [L / 2 + 6, 12.5, 0], "glue")], 3) });
  return out;
}

// ── Legs ─────────────────────────────────────────────────────────────────────────────────────────────────────────

function legOf(c: Ctx): Part | null {
  return c.plan.model.parts.find((p) => p.id === "leg") ?? null;
}

function taperStages(c: Ctx): SubStage[] | null {
  const leg = legOf(c);
  if (!leg) return null;
  const t = c.plan.design.table.legs;
  const s = t.sizeIn;
  const off = Math.max(0.1, s - t.taperToIn);
  const l = leg.l;
  const straight = leg.shape.type === "taper" || leg.shape.type === "sweep" ? leg.shape.straightIn : 0;
  const xk = l / 2 - straight;
  // the leg lies along x, its top at +x; the taper comes off the face turned to the blade (−z)
  const body: Array<[number, number]> = [[-l / 2, -s / 2], [l / 2, -s / 2], [l / 2, s / 2], [xk, s / 2], [-l / 2, s / 2 - off]];
  const wedge: Array<[number, number]> = [[-l / 2, s / 2 - off + 0.02], [xk, s / 2 + 0.02], [-l / 2, s / 2 + 0.02]];
  const zc = s / 2 - off / 2;
  const bodyT = woodT("leg", [l, s, s], leg.species, at([0, s / 2, zc], [-90, 0, 0]), { seed: 61, outline: body });
  const wedgeT = woodT("wedge", [l, off, s], leg.species, at([0, s / 2, zc], [-90, 0, 0]), { seed: 61, outline: wedge });
  const way = c.step.choice.way?.id ?? "jig";
  const band = way === "band";
  // by hand or with a track saw the leg lies still on the bench and the saw travels along the line
  const still = way === "hand" || way === "track";
  const zCut = zc - s / 2 + off / 2;
  const byHand: Thing[] = [bench(l + 16, 22), bodyT, { ...wedgeT, keys: path([[0, [0, s / 2, zc], [-90, 0, 0]], [0.7, [0, s / 2, zc], [-90, 0, 0]], [0.9, [0, s / 2, zc - 2], [-90, 0, 0]], [1, [0, s / 2, zc - 2], [-90, 0, 0]]]) } as Thing,
    line("cut", "cut", [[xk, s + 0.03, zc - s / 2], [-l / 2, s + 0.03, zc - s / 2 + off]], { to: 0.7 }),
    way === "track" ? tool("saw", "circular-saw", move([xk + 4, s + 0.2, zCut], [-l / 2 - 4, s + 0.2, zCut], 0.12, 0.68, [0, 180, 0])) : tool("saw", "hand-saw", path([[0, [xk - 6, s + 1.2, zCut]], [0.15, [xk - 9, s + 0.3, zCut]], [0.25, [xk - 6, s + 0.3, zCut]], [0.4, [-l / 8, s - 0.6, zCut]], [0.5, [-l / 8 + 3, s - 0.6, zCut]], [0.68, [-l / 2 + 9, s - 1, zCut]], [1, [-l / 2 + 9, s - 1, zCut]]])),
    tag("t", "Saw just outside the line, then plane to it", [0, s + 5, zc], "cut")];
  const blank = woodT("blank", [l, s, s], leg.species, at([0, s / 2, 0]), { seed: 61 });
  return [
    { title: "Mark the taper on the two inside faces", text: `It starts ${fmtIn(roundTo(straight, 2))} down from the top — just below the apron — and takes ${fmtIn(roundTo(off, 3))} off at the foot. The two outside faces stay straight.`, shot: shot([bench(l + 16, 22), blank, line("tl", "cut", [[xk, s + 0.03, -s / 2 + 0.02], [-l / 2, s + 0.03, -s / 2 + off]], { from: 0.15 }), tag("a", "Taper starts here", [xk, s + 1.4, -s / 2], "cut", { from: 0.2 }), tag("b", `${fmtIn(roundTo(t.taperToIn, 3))} at the foot`, [-l / 2 + 2, s + 1.4, -s / 2 + off], "cut", { from: 0.3 }), tool("sq", "pencil", at([xk + 1, s + 0.2, 0.6], [0, 40, 0]))], 4) },
    { title: still ? "Saw along the line" : band ? "Band saw just outside the line" : "Saw it on the tapering jig", text: still || band ? "Saw a hair outside the line, then plane down to it. The joints are already cut — the leg is still square where they are." : "The jig holds the leg at the taper's angle to the fence, so the blade cuts the line. Joints are already cut — the leg is still square where they are.", shot: still ? shot(byHand, 6) : shot(pushCut(band ? "band-saw" : "table-saw", bodyT, wedgeT, l, { ...(band ? {} : { fenceZ: zc + s / 2 + 2.6 }), extras: band ? [] : [{ ...tool("jig", "taper-jig", at([0, 0, zc + s / 2 + 1.3]), [l + 4]), keys: path([[0, [-l / 2 - 7, 0, zc + s / 2 + 1.3]], [0.12, [-l / 2 - 7, 0, zc + s / 2 + 1.3]], [0.62, [l / 2 + 1, 0, zc + s / 2 + 1.3]], [0.82, [l / 2 + 9, 0, zc + s / 2 + 1.3]], [1, [l / 2 + 9, 0, zc + s / 2 + 1.3]]]) } as Thing] }), 5), tool: c.step.choice.way?.label },
    { title: "Turn the leg, cut the second face", text: "A quarter turn, so the next inside face meets the blade. Four legs, two cuts each: eight identical cuts.", shot: shot([bench(l + 16, 22), { ...bodyT, keys: path([[0, [0, s / 2, 0], [-90, 0, 0]], [0.25, [0, s / 2 + 2.5, 0], [-90, 0, 0]], [0.6, [0, s / 2 + 2.5, 0], [0, 0, 0]], [0.85, [0, s / 2, 0], [0, 0, 0]], [1, [0, s / 2, 0], [0, 0, 0]]]) } as Thing, line("turn", "pencil", arc([l / 4, s / 2 + 2.5, 0], s / 2 + 1.2, "x", 200, 340), { from: 0.2, to: 0.7 }), tag("t", "A quarter turn", [l / 4, s + 5.5, 0], "ok")], 5) },
    { title: "A tapered leg", text: "Plane or sand the sawn faces smooth, just to the line.", shot: shot([bench(l + 16, 22), { kind: "part", id: "leg", part: "leg", keys: at([0, s / 2, 0]) }, tool("plane", "hand-plane", move([l / 4, s, 0], [-l / 2 + 4, s - off * 0.6, 0], 0.15, 0.8, [0, 180, 0]))], 4) },
  ];
}

function curveStages(c: Ctx): SubStage[] | null {
  const leg = legOf(c);
  if (!leg || leg.shape.type !== "sweep") return null;
  const sh = leg.shape;
  const l = leg.l;
  const s = sh.size;
  const bend = Math.max(sh.bendY, sh.bendZ);
  const rings = sweepRings({ ...sh, bendY: bend, bendZ: 0, roundBelow: false }, l, [1, 0], 14);
  const e1 = rings.map((r): [number, number] => [r.x, r.cy + r.size / 2]);
  const e2 = rings.map((r): [number, number] => [r.x, r.cy - r.size / 2]);
  const y1 = s / 2 + bend;
  const prof: Array<[number, number]> = [...e1, ...e2.slice().reverse()];
  const outer: Array<[number, number]> = [[l / 2, y1], ...e1.map(([x, y]): [number, number] => [x, y + 0.03]), [-l / 2, y1]];
  const inner: Array<[number, number]> = [...e2.map(([x, y]): [number, number] => [x, y - 0.03]), [-l / 2, -s / 2]];
  const cz = -(bend / 2);
  // lying on its side: the curve's plane flat on the table (the profile's y → the table's z)
  const lay = (id: string, outline: Array<[number, number]>, seed: number, extra: Partial<Extract<Thing, { kind: "wood" }>> = {}): Thing => woodT(id, [l, s + bend, s], leg.species, at([0, s / 2, cz], [90, 0, 0]), { seed, outline, ...extra });
  const onTop = (pts: Array<[number, number]>): V3[] => pts.map(([x, y]): V3 => [x, s + 0.03, cz - y]);
  const way = c.step.choice.way?.id ?? "band+spindle";
  const two = c.plan.design.table.legs.curveTo === "corners";
  const blankBox = woodT("blank", [l, s, s + bend], leg.species, at([0, s / 2, cz - bend / 2]), { seed: 61 });
  const template: Thing = { kind: "solid", id: "tpl", shape: "box", size: [l, 0.25, s + bend], color: "#8a6a48", keys: at([0, 0.125, cz - bend / 2]) };
  const smooth: ToolId = way === "band+spindle" ? "spindle-sander" : way === "band+flush" ? "router-table" : "spokeshave";
  const stages: SubStage[] = [
    { title: "Draw the curve full size: the template", text: `On 1/4 in. hardboard: ${fmtIn(roundTo(s, 3))} wide at the top, straight for ${fmtIn(roundTo(sh.straightIn, 2))} where the apron joins, then sweeping out ${fmtIn(roundTo(bend, 2))} to a ${fmtIn(roundTo(sh.endSize, 3))} foot. Cut it out and sand its edges fair: every leg is traced from it.`, shot: shot([bench(l + 16, 26), template, line("c1", "cut", onTop(e1).map(([x, , z]): V3 => [x, 0.28, z]), { from: 0.1 }), line("c2", "cut", onTop(e2).map(([x, , z]): V3 => [x, 0.28, z]), { from: 0.25 }), tag("a", "Straight here: the joint", [l / 2 - sh.straightIn / 2, 1.6, cz + s / 2 + 1.5], "ok", { from: 0.3 }), tag("b", `Sweeps out ${fmtIn(roundTo(bend, 2))}`, [-l / 2 + 3, 1.6, cz - bend - 1.6], "cut", { from: 0.4 }), tool("pencil", "pencil", at([0, 0.4, cz + 1], [0, 20, 0]))], 5) },
    { title: "Trace it on each blank", text: `The blank is ${fmtIn(roundTo(s + bend, 2))} wide — the leg plus its sweep. Lay the template so the grain follows the curve as far as it can. The joints are already cut, while the blank was square.`, shot: shot([bench(l + 16, 26), blankBox, line("c1", "pencil", onTop(e1), { from: 0.15 }), line("c2", "pencil", onTop(e2), { from: 0.3 }), arrow("grain", [l / 4, s + 0.4, cz - bend - 2], [-l / 4, s + 0.4, cz - bend - 2], "note"), tag("g", "Grain", [0, s + 1.2, cz - bend - 2.2])], 4) },
    { title: "Band saw just outside the line", text: "Feed slowly and let the blade cut. Stay a pencil line's width outside: the last bit comes off with the sander.", shot: shot(pushCutCurve(lay("leg", prof, 61), lay("o1", outer, 62), lay("o2", inner, 63), l), 6), tool: c.step.choice.way?.label },
    { title: "Smooth exactly to the line", text: smooth === "spindle-sander" ? "The spindle sander takes it down to the pencil line; keep the leg moving so it does not dig in." : smooth === "router-table" ? "Fix the template to the leg; the flush-trim bit's bearing follows it and cuts the leg to match." : "A spokeshave, always cutting downhill along the grain, then sandpaper on a curved block.", shot: shot(smooth === "spokeshave" ? [bench(l + 16, 26), lay("leg", prof, 61), tool("sh", "spokeshave", along(onTop(e1).filter((_, i) => i % 2 === 0).map(([x, y, z]): V3 => [x, y - s / 2, z - 0.4]), 0.08, 0.9, [90, 0, 0]))] : [tool("m", smooth, at([0, 0, 0]), [20]), { ...lay("leg", prof, 61), keys: move([-l / 4, s / 2, cz + s / 2 + 1.05 + bend * 0.3], [l / 4, s / 2, cz + s / 2 + 1.05 + bend * 0.3], 0.1, 0.9, [90, 0, 0]) } as Thing], 5), tool: c.step.choice.way?.label },
  ];
  if (two) stages.push({ title: "Tape the offcuts back, turn it, saw the second curve", text: "The leg sweeps toward the corner, so it has a curve on two faces. Tape the offcuts back on so the blank sits square, turn it a quarter turn and saw the same line again.", shot: shot([bench(l + 16, 26), { ...lay("leg", prof, 61), keys: path([[0, [0, s / 2, cz], [90, 0, 0]], [0.3, [0, s / 2 + 3, cz], [90, 0, 0]], [0.65, [0, s / 2 + 3, cz], [0, 0, 0]], [0.9, [0, (s + bend) / 2, cz], [0, 0, 0]], [1, [0, (s + bend) / 2, cz], [0, 0, 0]]]) } as Thing, line("turn", "pencil", arc([l / 4, s / 2 + 3, cz], s + 1, "x", 200, 340), { from: 0.2, to: 0.75 }), tag("t", "A quarter turn, the same template", [0, s + 7, cz], "ok")], 5) });
  return stages;
}

/** The curved leg and its two offcuts through the band saw: together, then the offcuts fall away. */
function pushCutCurve(leg: Thing, o1: Thing, o2: Thing, len: number): Thing[] {
  const ride = (th: Thing, dz: number): Thing => {
    if (!("keys" in th)) return th;
    const p = th.keys[0].p;
    const r = th.keys[0].r;
    return { ...th, keys: path([[0, [-len / 2 - 6, p[1], p[2]], r], [0.1, [-len / 2 - 6, p[1], p[2]], r], [0.6, [len / 2 + 2, p[1], p[2]], r], [0.82, [len / 2 + 6, p[1], p[2] + dz], r], [1, [len / 2 + 6, p[1], p[2] + dz], r]]) } as Thing;
  };
  return [tool("m", "band-saw", at([0, 0, 0]), [Math.max(40, len + 20)]), ride(leg, 0), ride(o1, -2.4), ride(o2, 2.4), arrow("feed", [-len / 2 - 5, 0.3, 9], [-len / 2 + 7, 0.3, 9], "feed"), tag("t", "Just outside the line", [0, 7, 6], "cut")];
}

function turnStages(c: Ctx): SubStage[] | null {
  const leg = legOf(c);
  if (!leg) return null;
  const l = leg.l;
  const s = c.plan.design.table.legs.sizeIn;
  const y = 9;
  const spin = (turns: number): Key[] => [{ t: 0, p: [0, y, 0], r: [0, 0, 0] }, { t: 1, p: [0, y, 0], r: [360 * turns, 0, 0] }];
  const lathe = tool("lathe", "lathe", at([0, y, 0]), [l + 3]);
  const blank = woodT("blank", [l, s, s], leg.species, spin(2), { seed: 61 });
  const part = (turns: number): Thing => ({ kind: "part", id: "leg", part: "leg", keys: spin(turns) });
  const gouge = (a: number, b: number): Thing => tool("g", "turning-tool", move([a, y - 0.2, s / 2 + 0.3], [b, y - 0.2, s / 2 + 0.2], 0.1, 0.9));
  const straight = leg.shape.type === "sweep" ? leg.shape.straightIn : 0;
  return [
    { title: "Mount the blank between centres", text: "Mark the centre of both ends with diagonals. The tool rest sits close to the wood, never touching: turn it by hand once to be sure.", shot: shot([lathe, blank, tag("a", "Headstock drives it", [-l / 2 - 3, y + 6.5, 0]), tag("b", "Tailstock holds the other end", [l / 2 + 3, y + 6.5, 0]), tag("c", "Tool rest: close, just below centre", [0, y - 4.6, 5], "ok")], 4) },
    { title: "Rough it round below the square block", text: `Leave the top ${fmtIn(roundTo(straight, 2))} square: it takes the apron joint. Cut a clean shoulder there first, then work from the shoulder toward the foot.`, shot: shot([lathe, { ...blank, keys: vanish(spin(4), 0.5) } as Thing, { ...part(4), keys: appear(spin(4), 0.5) } as Thing, gouge(l / 2 - straight - 1, -l / 2 + 2), tag("a", "Shoulder", [l / 2 - straight, y + s / 2 + 1.8, 0], "cut")], 6), tool: c.step.choice.way?.label },
    { title: "Taper it to the foot — check with calipers", text: `${fmtIn(roundTo(c.plan.design.table.legs.taperToIn, 3))} at the foot. Set the calipers to the size and stop when they slip over. A story stick with the same marks makes four legs alike.`, shot: shot([lathe, part(4), gouge(0, -l / 2 + 2), tool("cal", "calipers", at([-l / 2 + 2.5, y, 0], [90, 0, 0])), tag("a", fmtIn(roundTo(c.plan.design.table.legs.taperToIn, 3)), [-l / 2 + 2.5, y + 3.4, 0], "cut")], 5), tool: c.step.choice.way?.label },
    { title: "Sand it on the lathe", text: "Tool rest out of the way. Paper under the spinning leg, moving all the time, through the grits.", shot: shot([lathe, part(5), tool("b", "sanding-block", move([l / 4, y - s / 2 - 0.2, 0], [-l / 2 + 2, y - s / 3, 0], 0.1, 0.9))], 4) },
  ];
}

function roundCornerStages(c: Ctx): SubStage[] | null {
  const leg = legOf(c);
  if (!leg) return null;
  const l = leg.l;
  const s = c.plan.design.table.legs.sizeIn;
  const r = c.plan.design.table.legs.roundIn;
  const part = (keys: Key[]): Thing => ({ kind: "part", id: "leg", part: "leg", keys });
  return [
    { title: "Mark where the round-over stops", text: "Just below the apron joint, on all four corners, so the joint stays square and tight.", shot: shot([bench(l + 16, 22), part(at([0, s / 2, 0])), line("m", "pencil", [[l / 2 - (leg.shape.type === "sweep" ? leg.shape.straightIn : 5), s + 0.03, -s / 2], [l / 2 - (leg.shape.type === "sweep" ? leg.shape.straightIn : 5), s + 0.03, s / 2]], { from: 0.15 }), tag("t", "Stop here", [l / 2 - 5, s + 1.6, 0], "cut", { from: 0.2 })], 3) },
    { title: `Rout each corner: ${fmtIn(r)} round-over`, text: "Against the fence, moving right to left, in two light passes. Four corners on every leg.", shot: shot([tool("m", "router-table", at([0, 0, 0]), [Math.max(32, l)]), part(move([l / 2 + 2, s / 2, s / 2 + 0.1], [-l / 2 + 4, s / 2, s / 2 + 0.1])), arrow("feed", [l / 2, 0.3, s + 3], [l / 2 - 10, 0.3, s + 3], "feed"), tag("t", "Two light passes", [0, s + 3.6, s + 1], "cut")], 5), tool: c.step.choice.way?.label },
  ];
}

// ── The piece itself, going together (name tags on the parts) ─────────────────────────────────────────────────────

const S = (state: StageItem["state"], apart = 0, lift = 0): StageItem => ({ state, apart, lift });

/** The piece with these parts lit and named, these already in place, the rest laid out faintly. */
function asm(c: Ctx, done: string[], active: string[], o: { top?: "hidden" | "lifted" | "on"; tags?: boolean } = {}): Stage {
  const items: Record<string, StageItem> = {};
  const model = c.plan.model;
  for (const p of model.parts) if (!p.panel && p.placements.length) p.placements.forEach((_, i) => {
    const uid = `${p.id}#${i}`;
    items[uid] = active.includes(uid) || active.includes(p.id) ? S("active") : done.includes(uid) || done.includes(p.id) ? S("solid") : p.bought ? S("hidden") : S("ghost", 1);
  });
  const lift = Math.max(8, model.size.h * 0.45);
  for (const p of model.panels) items[p.id] = active.includes(p.id) ? S("active") : done.includes(p.id) ? S("solid") : o.top === "lifted" ? S("ghost", 0, lift) : o.top === "on" ? S("solid") : S("hidden");
  const tags: NonNullable<Stage["tags"]> = [];
  if (o.tags !== false) for (const p of model.parts) if (!p.panel) p.placements.forEach((_, i) => {
    const uid = `${p.id}#${i}`;
    if ((active.includes(uid) || (active.includes(p.id) && i === 0))) tags.push({ uid, text: p.name });
  });
  return { ...c.piece, items, rest: S("ghost", 1), split: [], spread: 0, endGrain: null, spin: false, tags };
}

function baseStages(c: Ctx, glue: boolean): SubStage[] | null {
  const t = c.plan.design.table;
  const has = (id: string) => c.plan.model.parts.some((p) => p.id === id && p.placements.length);
  const g = glue ? "Glue" : "Dry-fit";
  if (t.base.style === "legs" && has("leg")) {
    const end = (i: number): string[] => [`leg#${i * 2}`, `leg#${i * 2 + 1}`, ...(has("apron-short") ? [`apron-short#${i}`] : []), ...(has("stretcher-end") ? [`stretcher-end#${i}`] : [])];
    const long = [...(has("apron-long") ? ["apron-long"] : []), ...(has("stretcher-long") ? ["stretcher-long"] : []), ...(has("stretcher-mid") ? ["stretcher-mid"] : []), ...(has("shelf-rail") ? ["shelf-rail"] : [])];
    const all = [...end(0), ...end(1), ...long];
    const stages: SubStage[] = [
      { title: `${g} one end: two legs and their rail`, text: glue ? "Glue in the joints, the rail into both legs, one clamp across. Check it is square before the glue grabs." : "Two legs and the short rail between them, clamped as if glued. Every shoulder should close with no gap.", piece: asm(c, [], end(0)) },
      { title: "The other end, the same", text: "It is a mirror of the first. Lay the two ends side by side: they must match.", piece: asm(c, end(0), end(1)) },
    ];
    if (long.length) stages.push({ title: "Join the two ends with the long rails", text: glue ? "Once the ends are out of the clamps: stand them up, glue the long rails in, clamp along the length." : "Stand the two ends up and fit the long rails between them.", piece: asm(c, [...end(0), ...end(1)], long) });
    stages.push({ title: "Measure both diagonals", text: "Corner to corner, both ways. Equal diagonals mean the base is square; if they differ, a clamp across the long diagonal pulls it true.", piece: asm(c, all, [], { tags: false }) });
    return stages;
  }
  if (t.base.style === "trestle" && has("post")) return [
    { title: `${g} each post into its foot and top rail`, text: "Two identical ends. Stand each on a flat floor: it must not rock.", piece: asm(c, [], ["foot", "post", "arm"]) },
    { title: "The long stretcher joins the two ends", text: t.trestle.knockDown ? "It bolts in — no glue — so the table comes apart to move." : "Its tenons go through the posts and are locked with keys — no glue here.", piece: asm(c, ["foot", "post", "arm"], ["beam"]) },
  ];
  if (t.base.style === "pedestal" && has("column")) return [
    { title: `${g} the crossed feet`, text: "The two feet are halved where they cross and sit flush.", piece: asm(c, [], ["foot"]) },
    { title: "The column into the feet", text: "Dead upright: check it with a square from two sides.", piece: asm(c, ["foot"], ["column"]) },
    { title: "The cleats on top", text: "They carry the top and let it move.", piece: asm(c, ["foot", "column"], ["cleat"]) },
  ];
  return null;
}

// ── Joinery steps ────────────────────────────────────────────────────────────────────────────────────────────────

/** What a joint's picture needs to know of the connection it makes: the members' sizes and woods. */
export function connCtx(plan: ProjectPlan, conn: import("./geometry").Connection): JointCtx {
  const d = plan.design;
  const leg = plan.model.parts.find((p) => p.id === conn.a && (p.role === "leg" || p.role === "post" || p.role === "column"));
  const legSize = leg ? (leg.shape.type === "sweep" ? leg.shape.size : Math.min(leg.t, leg.w)) : d.kind === "table" ? d.table.legs.sizeIn : 2.5;
  const ofTop = conn.kind === "panel-edge" || conn.kind === "breadboard" || conn.kind === "waterfall-mitre" || conn.kind === "top-base" || conn.kind === "steel-top" || conn.kind === "shelf-dado";
  return { conn: conn.kind, species: d.kind === "table" && !ofTop ? (d.table.base.species ?? d.species) : d.species, accent: d.accent, memberT: conn.memberT, memberW: conn.memberW, legSize, topT: d.kind === "table" ? d.table.top.thickIn : 1, ...(conn.note ? { note: conn.note } : {}) };
}

export function jointCtx(plan: ProjectPlan, jointId: string): { ctx: JointCtx; kind: import("./joinery").JointKind } | null {
  const j = plan.joints.find((x) => x.id === jointId);
  return j ? { kind: j.kind, ctx: connCtx(plan, j.connection) } : null;
}

function joineryStages(c: Ctx, jointId = c.step.id, fitOnly = false): SubStage[] | null {
  const jc = jointCtx(c.plan, jointId);
  if (!jc) return null;
  const pic = jointPicture(jc.kind, jc.ctx);
  if (!pic) return null;
  const out: SubStage[] = [{ title: "Mark the joint", text: pic.layout, shot: jointShot(pic, "apart", [tool("pencil", "pencil", at([pic.tags[0]?.at[0] ?? 0, (pic.tags[0]?.at[1] ?? 4) - 0.6, (pic.tags[0]?.at[2] ?? 0) + 1.2], [0, 30, 0]))]) }];
  for (const cut of pic.cuts) {
    const p = cut.at;
    out.push({ title: cut.title, text: cut.text, tool: cut.toolName, shot: jointShot(pic, "apart", cut.tool === "table-saw" || cut.tool === "band-saw" || cut.tool === "jointer" || cut.tool === "router-table" || cut.tool === "miter-saw" ? [] : [tool("cutter", cut.tool, path([[0, [p[0] + 1.2, p[1] + 1.2, p[2] + 1.6], cut.r], [0.3, p, cut.r], [0.5, [p[0] + 0.25, p[1], p[2]], cut.r], [0.7, p, cut.r], [1, [p[0] + 1.2, p[1] + 1.2, p[2] + 1.6], cut.r]]))]) });
  }
  out.push({ title: "Fit it together", text: pic.fit, shot: jointShot(pic, "assemble") });
  if (fitOnly) return [{ title: "How it is held", text: pic.layout, shot: jointShot(pic, "apart") }, { title: c.step.title, text: pic.fit, shot: jointShot(pic, "assemble"), tool: c.step.choice.way?.label }];
  return out;
}

// ── Boards and butcher blocks ────────────────────────────────────────────────────────────────────────────────────

function boardPanel(c: Ctx): Panel | null {
  return c.plan.model.panels.find((p) => p.id === "board") ?? null;
}

/** The blank an end-grain board is sliced from: the strips of one row, each as long as the blank. */
function blankOf(p: Panel): { strips: Strip[]; rows: number; rowL: number; sliceT: number; blankL: number; W: number } {
  const blocks = p.blocks ?? [];
  const xs = [...new Set(blocks.map((b) => b.x0))].sort((a, b) => a - b);
  const row0 = blocks.filter((b) => b.x0 === xs[0]).sort((a, b) => a.z0 - b.z0);
  const rowL = blocks.length ? blocks[0].x1 - blocks[0].x0 : 1.5;
  const sliceT = p.thick + 0.125;
  return { strips: row0.map((b) => ({ w: b.z1 - b.z0, species: b.species, seed: b.seed })), rows: xs.length, rowL, sliceT, blankL: xs.length * (sliceT + 0.125) + 1, W: row0.reduce((a, b) => a + (b.z1 - b.z0), 0) };
}

function stripRipStages(c: Ctx): SubStage[] | null {
  const p = boardPanel(c);
  if (!p) return null;
  const end = p.look === "end";
  const bk = end ? blankOf(p) : null;
  const strips = bk ? bk.strips : stripsOf(p);
  if (!strips.length) return null;
  const L = Math.min(bk ? bk.blankL : lengthOf(p), 44);
  const T = bk ? bk.rowL + 0.1 : p.thick + 0.15;
  const s0 = strips[0];
  const src = Math.max(s0.w * 3.2, 5);
  const kept = woodT("kept", [L, T, s0.w], s0.species, at([0, T / 2, s0.w / 2]), { seed: 21, raw: true });
  const offc = woodT("off", [L, T, src - s0.w], s0.species, at([0, T / 2, -(src - s0.w) / 2 - 0.06]), { seed: 22, raw: true });
  const woods = [...new Set(strips.map((s) => s.species))];
  const widths = [...new Set(strips.map((s) => roundTo(s.w, 3)))];
  let z = -strips.reduce((a, s) => a + s.w + 0.5, -0.5) / 2;
  const row: Thing[] = [];
  strips.forEach((s, i) => {
    row.push(woodT(`s${i}`, [L, T, s.w], s.species, appear(at([0, T / 2, z + s.w / 2]), 0.05 + i * 0.06), { seed: s.seed, raw: true }));
    z += s.w + 0.5;
  });
  return [
    { title: "Rip along the grain, jointed edge on the fence", text: `Every strip ${widths.map((w) => fmtIn(w)).join(" / ")} wide. Set the fence once for each width and rip every strip of that width before moving it. The red line runs with the grain: that is the cut.`, shot: shot(pushCut("table-saw", kept, offc, L, { fenceZ: s0.w, extras: [line("cut", "cut", [[-L / 2, T / 2 + 0.03, -s0.w / 2], [L / 2, T / 2 + 0.03, -s0.w / 2]], { on: "kept", to: 0.5 }), line("grain", "grain", [[-L / 2 + 2, T / 2 + 0.03, 0], [L / 2 - 2, T / 2 + 0.03, 0]], { on: "kept" }), tag("f", `Fence ${fmtIn(roundTo(s0.w, 3))} from the blade`, [L / 4, 5.2, s0.w + 3], "cut"), tag("g", "Grain runs this way →", [-L / 2 + 3, T + 2.2, -src - 1], "ink")] }), 5), tool: c.step.choice.way?.label },
    { title: `${strips.length} strips: ${woods.map((w) => speciesName(w)).join(", ")}`, text: end ? `In the order they will be glued. Each strip is ${fmtIn(roundTo(T, 2))} high (it becomes the block's length across the board) and ${fmtIn(roundTo(L, 1))} long (it gives ${bk!.rows} slices).` : "Lay them out in the order of the pattern, each turned on edge so its edge grain is the board's face.", shot: shot([bench(L + 16, Math.abs(z) * 2 + 16), ...row, arrow("g", [-L / 4, T + 0.3, Math.abs(z) + 1.4], [L / 4, T + 0.3, Math.abs(z) + 1.4], "note"), tag("gt", "Grain", [0, T + 1.3, Math.abs(z) + 1.8])], 4) },
  ];
}

function sliceStages(c: Ctx): SubStage[] | null {
  const p = boardPanel(c);
  if (!p || p.look !== "end") return null;
  const bk = blankOf(p);
  const pattern = c.plan.design.board.pattern;
  const y = bk.rowL / 2;
  // the blank lies across the sled: its length (the strips' grain) along z, the strips side by side along x
  let acc = -bk.W / 2;
  const blankBits = (len: number, zc: number, id: string): Thing[] => bk.strips.map((s, i) => {
    const xc = acc + s.w / 2;
    acc += s.w;
    if (i === bk.strips.length - 1) acc = -bk.W / 2;
    return woodT(`${id}${i}`, [len, bk.rowL, s.w], s.species, at([xc, y, zc], [0, 90, 0]), { seed: s.seed });
  });
  const nShow = Math.min(bk.rows, 12);
  const full = nShow * (bk.sliceT + 0.125);
  const lines: Thing[] = [];
  for (let k = 1; k <= nShow; k++) {
    const z = full / 2 - k * (bk.sliceT + 0.125) + 0.06;
    lines.push(line(`c${k}`, "cut", [[-bk.W / 2, bk.rowL + 0.03, z], [bk.W / 2, bk.rowL + 0.03, z]], { from: 0.05 + k * 0.05 }));
    if (k === 1 || k === Math.ceil(nShow / 2) || k === nShow) lines.push(tag(`n${k}`, String(k), [bk.W / 2 + 1.2, bk.rowL + 0.5, z + bk.sliceT / 2], "cut", { from: 0.05 + k * 0.05 }));
  }
  const keepLen = full - bk.sliceT - 0.125;
  const cutThings = sledCut(blankBits(keepLen, keepLen / 2 + 0.06, "k"), blankBits(bk.sliceT, -bk.sliceT / 2 - 0.06, "o"), Math.max(24, full + 6), [tool("stop", "stop-block", at([-13, bk.rowL / 2, -bk.sliceT - 0.9])), tag("t", `Each slice ${fmtIn(roundTo(bk.sliceT, 3))} thick`, [4, bk.rowL + 3.5, -bk.sliceT - 3], "cut")]);
  const turned: Stage = { ...c.piece, items: { board: S("active") }, rest: S("solid"), split: [], spread: 0, endGrain: "sliced", spin: false };
  return [
    { title: "Where to cut: straight across the strips", text: `${bk.rows} cuts across the blank, every ${fmtIn(roundTo(bk.sliceT, 3))} — square to the glue lines. Each slice is one row of the board; its thickness becomes the board's thickness.`, shot: shot([bench(bk.W + 22, full + 18), ...blankBits(full, 0, "b"), ...lines, arrow("g", [-bk.W / 2 - 2.2, bk.rowL + 0.3, full / 4], [-bk.W / 2 - 2.2, bk.rowL + 0.3, -full / 4], "note"), tag("gt", "Grain runs along the strips", [-bk.W / 2 - 2.6, bk.rowL + 1.6, 0]), arrow("cdir", [-bk.W / 4, bk.rowL + 2.4, full / 2 + 1.6], [bk.W / 4, bk.rowL + 2.4, full / 2 + 1.6], "feed"), tag("ct", "Cut across the grain", [0, bk.rowL + 3.4, full / 2 + 2], "cut")], 5) },
    { title: "One slice at a time, against a stop block", text: "The blank rides the sled; a stop block clamped before the blade sets every slice the same. Push each slice clear of the blade before pulling the sled back.", shot: shot(cutThings, 5), tool: c.step.choice.way?.label },
    { title: `${bk.rows} slices, all alike`, text: `Lay them out in the order they were cut. Next they are stood up${pattern === "checker" ? ", and every other one is turned end for end to make the checkerboard" : pattern === "brick" ? ", and every other one slides half a block over to make the brick pattern" : pattern === "random" ? ", and every other one is turned end for end so no two rows match" : ""}.`, piece: turned },
  ];
}

function turnSliceStages(c: Ctx): SubStage[] | null {
  const p = boardPanel(c);
  if (!p || p.look !== "end") return null;
  const bk = blankOf(p);
  const pattern = c.plan.design.board.pattern;
  const sliced: Stage = { ...c.piece, items: { board: S("active") }, rest: S("solid"), split: [], spread: 0, endGrain: "sliced", spin: false };
  const turned: Stage = { ...sliced, endGrain: "turned" };
  // one slice turning: the cut face comes up, the growth rings show
  const one = (keys: Key[]): Thing[] => {
    let acc = -bk.W / 2;
    return bk.strips.map((s, i) => {
      const zc = acc + s.w / 2;
      acc += s.w;
      return woodT(`o${i}`, [bk.sliceT, bk.rowL, s.w], s.species, keys.map((k) => ({ ...k, p: [k.p[0], k.p[1], k.p[2] + zc] as V3 })), { seed: s.seed });
    });
  };
  const turnKeys: Key[] = path([[0, [0, bk.rowL / 2, 0], [0, 0, 0]], [0.2, [0, bk.rowL / 2 + 2.5, 0], [0, 0, 0]], [0.6, [0, bk.rowL / 2 + 2.5, 0], [0, 0, 90]], [0.85, [0, bk.sliceT / 2, 0], [0, 0, 90]], [1, [0, bk.sliceT / 2, 0], [0, 0, 90]]]);
  const flip = pattern === "checker" || pattern === "random";
  const rows: Strip[] = Array.from({ length: Math.min(bk.rows, 14) }, (_, r) => ({ w: bk.rowL, species: bk.strips[r % bk.strips.length].species, seed: 70 + r, cells: flip && r % 2 ? bk.strips.slice().reverse() : bk.strips }));
  const glue = glueUpStages(c, rows, bk.W, p.thick, { what: "rows", across: true, up: true }).slice(1);
  const how = pattern === "checker" ? "Every other slice is turned end for end: dark lands beside light, and the checkerboard appears." : pattern === "brick" ? "Every other slice slides half a block along: the joints are staggered like bricks, and the ends are trimmed flush afterwards." : pattern === "random" ? "Every other slice is turned end for end, so no two rows line up." : "The slices go back in the order they were cut.";
  return [
    { title: "Stand each slice up: end grain up", text: "A quarter turn, so the sawn face — the ends of the fibres, with the growth rings showing — becomes the top of the board.", shot: shot([bench(22, bk.W + 14), ...one(turnKeys), line("turn", "pencil", arc([0, bk.rowL / 2 + 2.5, bk.W / 2 + 0.6], Math.max(bk.rowL, bk.sliceT) / 2 + 1, "z", 20, 110), { from: 0.2, to: 0.75 }), tag("a", "Sawn face comes up", [0, bk.rowL + 6.5, 0], "cut"), tag("b", "End grain: the rings show", [0, bk.sliceT + 1.6, bk.W / 2 + 2.4], "ok", { from: 0.86 })], 5) },
    { title: pattern === "brick" ? "Every other row: half a block over" : pattern === "stripes" || pattern === "solid" ? "All the rows, in order" : "Every other row: end for end", text: how, piece: turned },
    ...glue.map((g, i) => (i === 0 ? { ...g, title: "Glue end grain twice", text: "End grain drinks glue: a thin first coat soaks in, a second coat a minute later makes the joint." } : i === 1 ? { ...g, title: "Clamp gently, both ways", text: "Clamps along the board close the rows; a light clamp across at each end keeps it flat. End grain crushes — snug is enough." } : g)),
  ];
}

function feetStages(c: Ctx): SubStage[] | null {
  const p = boardPanel(c);
  if (!p) return null;
  const L = lengthOf(p);
  const W = widthOf(p);
  const T = p.thick;
  const spots: V3[] = [[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1]].map(([sx, , sz]): V3 => [sx * (L / 2 - 1.5), T, sz * (W / 2 - 1.5)]);
  return [
    { title: "Turn it over, mark four spots", text: "1 1/2 in. in from each corner, on the underside.", shot: shot([bench(L + 16, W + 16), { kind: "panel", id: "panel", panel: p.id, keys: at([0, T / 2, 0], [180, 0, 0]) }, ...spots.map((s, i) => line(`x${i}`, "pencil", [[s[0] - 0.4, T + 0.03, s[2]], [s[0] + 0.4, T + 0.03, s[2]]], { from: 0.1 + i * 0.1 })), tool("sq", "square", at([-L / 2 + 0.5, T + 0.03, -W / 2 + 0.5]))], 3) },
    { title: "Pre-drill and screw the feet on", text: "A small pilot hole first, so the screw cannot split the wood. Stainless screws: they will not stain.", shot: shot([bench(L + 16, W + 16), { kind: "panel", id: "panel", panel: p.id, keys: at([0, T / 2, 0], [180, 0, 0]) }, ...spots.map((s, i): Thing => ({ kind: "solid", id: `f${i}`, shape: "cyl", size: [0.375, 1, 1], axis: "y", color: WOOD_TONE.rubber, keys: appear(at([s[0], T + 0.19, s[2]]), 0.15 + i * 0.18) })), tool("d", "drill", path([[0, [spots[0][0], T + 3, spots[0][2]]], [0.15, [spots[0][0], T + 0.4, spots[0][2]]], [0.3, [spots[1][0], T + 3, spots[1][2]]], [0.38, [spots[1][0], T + 0.4, spots[1][2]]], [0.5, [spots[2][0], T + 3, spots[2][2]]], [0.58, [spots[2][0], T + 0.4, spots[2][2]]], [0.72, [spots[3][0], T + 3, spots[3][2]]], [0.8, [spots[3][0], T + 0.4, spots[3][2]]], [1, [spots[3][0], T + 3, spots[3][2]]]]))], 6), tool: c.step.choice.way?.label },
  ];
}

// ── The waterfall ────────────────────────────────────────────────────────────────────────────────────────────────

function waterfallCutStages(c: Ctx): SubStage[] | null {
  const lp = c.plan.model.parts.find((p) => p.id === "wf-panel");
  if (!lp) return null;
  const t = c.plan.design.table;
  const n = lp.qty;
  const W = t.widthIn;
  const T = t.top.thickIn;
  const k = Math.min(1, 60 / lp.l);
  const L = lp.l * k;
  const H = t.heightIn * k;
  const TL = t.lengthIn * k;
  const strip = (id: string, len: number, xc: number, keys: (p: V3) => Key[]): Thing[] => Array.from({ length: n }, (_, i) => woodT(`${id}${i}`, [len, T, lp.w], lp.species, keys([xc, T / 2, -W / 2 + (i + 0.5) * lp.w]), { seed: 80 + i }));
  const y = T + 0.03;
  const c1 = -TL / 2;
  const c2 = TL / 2;
  const cuts = [line("k1", "cut", [[c1, y, -W / 2], [c1, y, W / 2]], { from: 0.2 }), line("k2", "cut", [[c2, y, -W / 2], [c2, y, W / 2]], { from: 0.3 })];
  const vee = line("v", "chalk", [[-L / 2 + 2, y, -W / 2 + 1], [0, y, W / 2 - 1], [L / 2 - 2, y, -W / 2 + 1]], { from: 0.05 });
  return [
    { title: "Chalk a big V, mark the two cuts", text: `The top is the middle ${fmtIn(t.lengthIn)}; each side is ${fmtIn(t.heightIn)} beyond it. The V keeps the three pieces in their order, so the grain flows over both corners.`, shot: shot([bench(L + 16, W + 16), ...strip("p", L, 0, (p) => at(p)), vee, ...cuts, tag("a", `Top ${fmtIn(t.lengthIn)}`, [0, y + 1.6, W / 2 + 2], "cut", { from: 0.35 }), tag("b", `Side ${fmtIn(t.heightIn)}`, [-(TL / 2 + H / 2), y + 1.6, W / 2 + 2], "cut", { from: 0.4 }), tag("d", `Side ${fmtIn(t.heightIn)}`, [TL / 2 + H / 2, y + 1.6, W / 2 + 2], "cut", { from: 0.45 })], 5) },
    { title: "Saw both cuts at 45°", text: "The saw tilted to 45°, the long point on the show face. Support both pieces so the thin edge cannot drop and splinter.", shot: shot([bench(L + 16, W + 16), ...strip("m", TL, 0, (p) => at(p)), ...strip("l", H, -(TL / 2 + H / 2), (p) => path([[0, p], [0.55, p], [0.8, [p[0] - 2.5, p[1], p[2]]], [1, [p[0] - 2.5, p[1], p[2]]]])), ...strip("r", H, TL / 2 + H / 2, (p) => at(p)), { ...cuts[0], from: 0, to: 0.5 } as Thing, tool("rail", "track", at([c1 + 0.2, T, 0], [0, 90, 0]), [W + 10]), tool("saw", "circular-saw", move([c1, T + 0.25, -W / 2 - 5], [c1, T + 0.25, W / 2 + 5], 0.12, 0.52, [0, 90, 30])), tag("t", "Blade at 45°", [c1, T + 6, 0], "cut")], 6), tool: c.step.choice.way?.label },
    { title: "Three pieces, in order", text: "Top in the middle, a side at each end, the V still across them. Cut the sides' feet square.", shot: shot([bench(L + 22, W + 16), ...strip("m", TL, 0, (p) => at(p)), ...strip("l", H, -(TL / 2 + H / 2 + 2.5), (p) => at(p)), ...strip("r", H, TL / 2 + H / 2 + 2.5, (p) => at(p)), tag("a", "Top", [0, y + 1.6, 0], "ok"), tag("b", "Side", [-(TL / 2 + H / 2 + 2.5), y + 1.6, 0], "ok"), tag("d", "Side", [TL / 2 + H / 2 + 2.5, y + 1.6, 0], "ok")], 3) },
  ];
}

function waterfallFoldStages(c: Ctx, glue: boolean): SubStage[] | null {
  const lp = c.plan.model.parts.find((p) => p.id === "wf-panel");
  if (!lp) return null;
  const shelf = c.plan.model.panels.some((p) => p.id === "shelf") ? ["shelf"] : [];
  const pieceStage = (apart: number): Stage => ({ ...c.piece, items: { "wf-top": S("active", apart), "wf-fall": S("active", apart), ...(shelf.length ? { shelf: S(glue ? "active" : "ghost", apart) } : {}) }, rest: S("solid"), split: [], spread: 0, endGrain: null, spin: false, tags: [{ uid: "wf-top#0", text: "Top" }, { uid: "wf-fall#0", text: "Side" }] });
  return [
    { title: "Tape across both joints on the show face", text: "The three pieces face down, in order, their mitred points touching. Stretch painter's tape across each joint: it becomes the hinge.", piece: pieceStage(0.5) },
    ...(glue ? [{ title: "Glue in both mitres", text: `Brush glue on both faces of each mitre${shelf.length ? " and in the shelf's dados" : ""}. Work quickly: two joints, one glue-up.`, piece: pieceStage(0.35) } as SubStage] : []),
    { title: "Fold the sides up", text: glue ? "The tape pulls each corner closed. Clamp across with angled cauls and check each corner with a square before the glue grabs." : "Each corner should close along its whole width and stand square. If it gaps at the inside, the cut is a hair over 45°.", piece: pieceStage(0) },
  ];
}

// ── Putting the top on ───────────────────────────────────────────────────────────────────────────────────────────

function attachStages(c: Ctx): SubStage[] | null {
  const j = c.plan.joints.find((x) => x.connection.kind === "top-base" || x.connection.kind === "steel-top");
  const top = c.plan.model.panels.find((p) => p.id === "top" || p.id === "slab" || p.id === "slab-a");
  if (!top) return null;
  const L = lengthOf(top);
  const W = widthOf(top);
  const T = top.thick;
  const jc = j ? jointCtx(c.plan, j.id) : null;
  const pic = jc ? jointPicture(jc.kind, jc.ctx) : null;
  const k = c.plan.model.panels.filter((p) => p.id !== "shelf").map((p) => p.id);
  const lift = Math.max(8, c.plan.model.size.h * 0.45);
  const lowered: Stage = { ...c.piece, items: Object.fromEntries(k.map((id) => [id, S("active")])), rest: S("solid"), split: [], spread: 0, endGrain: null, spin: false };
  const lifted: Stage = { ...lowered, items: Object.fromEntries(k.map((id) => [id, S("active", 0, lift)])) };
  const out: SubStage[] = [{ title: "The top face down on a blanket", text: "On a clean blanket on the bench, so the finished face is not marked. The base goes on it upside down, centred: measure the overhang at both ends and both sides.", shot: shot([bench(L + 18, W + 18), tool("bl", "blanket", at([0, 0, 0]), [L + 8, W + 8]), { kind: "panel", id: "panel", panel: top.id, keys: path([[0, [0, T / 2 + 5, 0], [0, 0, 0]], [0.3, [0, T / 2 + 5, 0], [180, 0, 0]], [0.6, [0, T / 2 + 0.3, 0], [180, 0, 0]], [1, [0, T / 2 + 0.3, 0], [180, 0, 0]]]) }, tag("t", "Finished face down", [0, T + 7.5, 0], "ok")], 5) }];
  if (pic && j) out.push({ title: `${j.label}`, text: pic.fit, shot: jointShot(pic, "assemble"), tool: c.step.choice.way?.label });
  out.push({ title: "Turn it over", text: "Two people. Set it on its feet and check the top is centred.", piece: lifted }, { title: "Done: the top is on", text: "The fasteners near the middle are tight; the outer ones let the top move with the seasons.", piece: lowered });
  return out;
}

// ── Every step ───────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A step's stages, in pictures. `piece` is the step's own view of the whole piece (./guide), used where the picture
 * is the piece itself — and alone, as one stage, for a step the studio has no workshop scene for yet.
 */
export function subStages(plan: ProjectPlan, step: Step, piece: Stage): SubStage[] {
  const d = plan.design;
  const c: Ctx = { plan, step, piece, wood: d.species };
  const id = step.id;
  const top = plan.model.panels.find((p) => p.id === "top");
  const board = boardPanel(c);
  const shelf = plan.model.panels.find((p) => p.id === "shelf");
  let out: SubStage[] | null = null;
  try {
    if (id === "check") out = checkStages(c);
    else if (id === "rough-cut") out = roughCutStages(c);
    else if (id === "joint") out = jointStages(c);
    else if (id === "plane") out = planeStages(c);
    else if (id === "lam-square") out = [...(jointStages(c, true) ?? []).slice(0, 2), ...(planeStages(c, { blank: true, size: (() => { const b = plan.model.parts.find((x) => x.lam); return b ? { l: b.l, t: b.t, w: b.w } : undefined; })() }) ?? []).slice(0, 1)];
    else if (id === "lam") {
      const b = plan.model.parts.find((x) => x.lam);
      if (b?.lam) out = glueUpStages(c, Array.from({ length: b.lam.layers }, (_, i) => ({ w: b.lam!.layerT, species: b.species, seed: 60 + i })), b.l, b.w, { what: "layers, face to face" }).slice(1);
    } else if (step.phase === "joinery") out = joineryStages(c);
    else if (id === "taper") out = taperStages(c);
    else if (id === "curve-legs") out = curveStages(c);
    else if (id === "turn-legs") out = turnStages(c);
    else if (id === "round-corners") out = roundCornerStages(c);
    else if (id === "dryfit") out = d.kind === "table" && d.table.base.style === "waterfall" ? waterfallFoldStages(c, false) : baseStages(c, false);
    else if (id === "glue-base") out = baseStages(c, true);
    else if (id === "glue-wf") out = waterfallFoldStages(c, true);
    else if (id === "wf-cut") out = waterfallCutStages(c);
    else if ((id === "glue-top" || id === "glue-sections") && (top || plan.model.parts.some((p) => p.id === "wf-panel"))) {
      const lp = plan.model.parts.find((p) => p.id === "wf-panel");
      out = top ? glueUpStages(c, stripsOf(top), lengthOf(top), top.thick, { what: "boards" }) : glueUpStages(c, Array.from({ length: lp!.qty }, (_, i) => ({ w: lp!.w, species: lp!.species, seed: 80 + i })), lp!.l, lp!.t, { what: "boards (the top and both sides in one panel)" });
    } else if (id === "glue-shelf" && shelf) out = glueUpStages(c, stripsOf(shelf), lengthOf(shelf), shelf.thick, { what: "shelf boards" });
    else if ((id === "flatten-top" || id === "plane-sections") && top) out = flattenStages(c, top, "top");
    else if (id === "size-top" && top) out = sizeStages(c, top, { what: "top", corner: d.table.top.cornerIn });
    else if (id === "size-shelf" && shelf) out = sizeStages(c, shelf, { what: "shelf", over: 0.5 }).slice(0, 2);
    else if (id === "edge-top" && top) out = edgeStages(c, top, step.detail.replace(/\.$/, ""));
    else if (id === "sand") out = sandStages(c);
    else if (id.startsWith("coat-")) out = coatStages(c, Number(id.slice(5)) || 1);
    else if (id === "attach") out = attachStages(c);
    else if (id === "size-strips") out = stripRipStages(c);
    else if (id === "glue1" && board) {
      const end = board.look === "end";
      const bk = end ? blankOf(board) : null;
      out = glueUpStages(c, bk ? bk.strips : stripsOf(board), bk ? bk.blankL : lengthOf(board), bk ? bk.rowL : board.thick, { what: end ? "strips for the blank" : "strips" });
    } else if (id === "blank-flat" && board) {
      const bk = blankOf(board);
      let acc = -bk.W / 2;
      const things = bk.strips.map((s, i) => {
        const zc = acc + s.w / 2;
        acc += s.w;
        return woodT(`k${i}`, [Math.min(bk.blankL, 44), bk.rowL, s.w], s.species, at([0, bk.rowL / 2, zc]), { seed: s.seed });
      });
      out = planeStages(c, { panel: things, size: { l: bk.blankL, t: bk.rowL, w: bk.W }, title: "Flatten both faces of the blank" });
    } else if (id === "slice") out = sliceStages(c);
    else if (id === "glue2") out = turnSliceStages(c);
    else if (id === "flatten" && board) out = flattenStages(c, board, d.board.use === "counter" ? "countertop" : "board");
    else if (id === "size" && board) out = sizeStages(c, board, { what: d.board.use === "counter" ? "countertop" : "board", over: 0.75, corner: d.board.cornerIn });
    else if (id === "edge" && board) out = edgeStages(c, board, step.detail.replace(/\.$/, ""));
    else if (id === "groove" && board) out = edgeStages(c, board, "", { groove: true });
    else if (id === "feet") out = feetStages(c);
    else if (id === "fit-bb") out = joineryStages(c, plan.joints.find((j) => j.connection.kind === "breadboard")?.id ?? "", true);
    else if (id === "fit-shelf") {
      const fit = joineryStages(c, plan.joints.find((j) => j.connection.kind === "shelf-rail")?.id ?? "", true);
      out = fit ? [...fit, { title: "The shelf, on its rails", text: "Centred between the legs, its screws snug.", piece: { ...piece, tags: [{ uid: "shelf-rail#0", text: "Shelf rail" }] } }] : null;
    }
  } catch (err) {
    // a scene that cannot be drawn never stops the guide: the step shows the piece itself instead
    console.warn(`[wood-studio] no workshop scene for "${id}": ${err instanceof Error ? err.message : String(err)}`);
    out = null;
  }
  if (out && out.length) return out;
  return [{ title: step.title, text: step.detail, piece, tool: step.choice.way?.label }];
}
