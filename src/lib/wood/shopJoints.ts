// WOOD STUDIO · THE JOINTS IN PICTURES (2026-11-24). The owner: "for the tables … you need to show the connections, and
// I can choose which connections I want." Every joint the studio can plan (./joinery), drawn as two short pieces of the
// members it joins and what goes between them — a tenon and its mortise, Dominos in their slots, dowels, pocket
// screws, a button in its groove under the top, a figure-8, a Z-clip — each with how it goes together. The same
// drawing serves the picture on a choice's card (./shopSvg), the moving 3D beside the choices, and the joinery steps
// of the build guide (./shop). A likeness to choose and to build by, at the joint's rough proportions — the sizes to
// cut are the ones the plan prints. Pure.

import type { ConnectionKind } from "./geometry";
import type { JointKind } from "./joinery";
import { at, move, type Key, type Shot, type Thing, type ToolId, type V3, WOOD_TONE } from "./shopCore";
import { clamp } from "./units";

/** One piece of the joint's picture, where it ends up — and how it gets there: from `off` away, between t0 and t1. */
type Bit = { th: Thing; off?: V3; t0?: number; t1?: number };

export type JointPicture = {
  bits: Bit[];
  /** Name tags on the picture while it is apart. */
  tags: Array<{ text: string; at: V3; tone?: "ink" | "cut" | "glue" | "ok" }>;
  /** How each half is made: an approximate tool, where it works, and the words for that stage of the build. */
  cuts: Array<{ tool: ToolId; at: V3; r?: V3; title: string; text: string; toolName: string }>;
  /** The words for laying it out and for fitting it. */
  layout: string;
  fit: string;
};

export type JointCtx = { conn: ConnectionKind; species: string; accent?: string | null; memberT: number; memberW: number; legSize?: number; topT?: number; note?: string };

const wood = (id: string, size: V3, p: V3, species: string, extra: Partial<Extract<Thing, { kind: "wood" }>> = {}): Thing => ({ kind: "wood", id, size, species, keys: at(p), ...extra });
const solid = (id: string, shape: "box" | "cyl", size: V3, p: V3, color: string, axis?: "x" | "y" | "z", r?: V3): Thing => ({ kind: "solid", id, shape, size, color, ...(axis ? { axis } : {}), keys: at(p, r) });
const screw = (id: string, p: V3, len = 1.1, axis: "x" | "y" | "z" = "y"): Thing => solid(id, "cyl", [len, 0.17, 0.17], p, WOOD_TONE.steel, axis);
const posOf = (th: Thing): V3 => ("keys" in th ? th.keys[0].p : [0, 0, 0]);

/** Two members meeting at a leg: a post standing, a rail coming into its +x face. */
function legJoint(kind: JointKind, c: JointCtx): JointPicture | null {
  const s = clamp(c.legSize ?? 2.75, 1.5, 4);
  const H = 9;
  const h = clamp(c.memberW, 1.5, 6);
  const th = clamp(c.memberT, 0.6, 2);
  const RL = 8;
  const low = c.conn === "leg-stretcher" || c.conn === "stretcher-stretcher";
  const cy = low ? H / 2 : H - h / 2;
  const rail = wood("rail", [RL, h, th], [s / 2 + RL / 2, cy, 0], c.species, { seed: 4 });
  const post = wood("post", [s, H, s], [0, H / 2, 0], c.species, { up: true, seed: 2 });
  const pull: V3 = [5, 0, 0];
  const face = s / 2 + 0.03;
  const railName = low ? "Stretcher" : c.conn === "leg-apron" || c.conn === "splayed-leg" ? "Apron" : "Rail";
  const postName = c.conn.startsWith("post") || c.conn.startsWith("column") ? "Post" : "Leg";
  if (kind === "mortise-tenon") {
    const tl = Math.min(1.25, s * 0.45);
    const tt = Math.max(0.25, Math.round((th / 3) * 8) / 8);
    const thh = Math.max(1, h - 0.75);
    return {
      bits: [
        { th: post }, { th: solid("mortise", "box", [0.06, thh, tt], [face, cy, 0], WOOD_TONE.dark) },
        { th: rail, off: pull, t0: 0.3, t1: 0.78 }, { th: wood("tenon", [tl, thh, tt], [s / 2 - tl / 2 + 0.01, cy, 0], c.species, { seed: 4 }), off: pull, t0: 0.3, t1: 0.78 },
      ],
      tags: [{ text: "Tenon", at: [s / 2 + pull[0] - tl / 2, cy + thh / 2 + 0.9, 0], tone: "cut" }, { text: "Mortise", at: [face, cy - thh / 2 - 0.9, s / 2 + 0.6], tone: "cut" }, { text: railName, at: [s / 2 + pull[0] + RL / 2, cy + h / 2 + 0.9, 0] }, { text: postName, at: [0, H + 0.9, 0] }],
      cuts: [
        { tool: "mortiser", at: [face, cy, 0], r: [0, 0, -90], title: `Cut the mortises in the ${postName.toLowerCase()}s`, text: "Mortises first: bore or rout each one to its lines, the same distance in from the outside face on every leg.", toolName: "Mortiser, router or drill and chisels" },
        { tool: "table-saw", at: [s / 2 + pull[0], cy - h / 2, 0], title: `Cut the tenons on the ${railName.toLowerCase()}s`, text: "Cut each tenon a hair fat, then pare it to fit its own mortise.", toolName: "Table saw, router table or tenon saw" },
      ],
      layout: `Mark each mortise on the ${postName.toLowerCase()} and its tenon on the ${railName.toLowerCase()}'s end from one setting, so every joint matches.`,
      fit: "Push it home by hand: snug, no hammer. The shoulder closes tight all round.",
    };
  }
  if (kind === "domino" || kind === "dowel") {
    const n = h >= 3.5 ? 2 : 1;
    const ys = n === 2 ? [cy + h / 4, cy - h / 4] : [cy];
    const bits: Bit[] = [{ th: post }, { th: rail, off: pull, t0: 0.5, t1: 0.85 }];
    ys.forEach((y, i) => {
      if (kind === "domino") {
        bits.push({ th: solid(`slotA${i}`, "box", [0.06, 1, 0.34], [face, y, 0], WOOD_TONE.dark) });
        bits.push({ th: solid(`slotB${i}`, "box", [0.06, 1, 0.34], [face + 0.02, y, 0], WOOD_TONE.dark), off: pull, t0: 0.5, t1: 0.85 });
        bits.push({ th: solid(`dom${i}`, "box", [1.57, 0.9, 0.26], [s / 2, y, 0], WOOD_TONE.domino), off: [2.4, 0, 0], t0: 0.12, t1: 0.4 });
      } else {
        bits.push({ th: solid(`holeA${i}`, "cyl", [0.06, 0.42, 0.42], [face, y, 0], WOOD_TONE.dark, "x") });
        bits.push({ th: solid(`holeB${i}`, "cyl", [0.06, 0.42, 0.42], [face + 0.02, y, 0], WOOD_TONE.dark, "x"), off: pull, t0: 0.5, t1: 0.85 });
        bits.push({ th: solid(`dow${i}`, "cyl", [2, 0.375, 0.375], [s / 2, y, 0], WOOD_TONE.dowel, "x"), off: [2.6, 0, 0], t0: 0.12, t1: 0.4 });
      }
    });
    const dom = kind === "domino";
    return {
      bits,
      tags: [{ text: dom ? "Domino (loose tenon)" : "Dowels", at: [s / 2 + 2.4, ys[0] + 1.2, 0], tone: "cut" }, { text: dom ? "Matching slots" : "Matching holes", at: [face, ys[ys.length - 1] - 1.2, s / 2 + 0.6], tone: "cut" }, { text: railName, at: [s / 2 + pull[0] + RL / 2, cy + h / 2 + 0.9, 0] }, { text: postName, at: [0, H + 0.9, 0] }],
      cuts: [
        { tool: dom ? "domino" : "dowel-jig", at: [face + 0.2, ys[0], 0], title: dom ? `Cut the slots in the ${postName.toLowerCase()}s` : `Drill the ${postName.toLowerCase()}s`, text: dom ? "One pencil line across the joint is the centre of the slot on both pieces. Plunge on the line." : "Clamp the jig on the pencil line and drill to the depth stop.", toolName: dom ? "Domino joiner" : "Dowelling jig and drill" },
        { tool: dom ? "domino" : "dowel-jig", at: [s / 2 + pull[0] + 0.2, ys[0], 0], r: [0, 180, 0], title: dom ? `…and in the ends of the ${railName.toLowerCase()}s` : `…and the ends of the ${railName.toLowerCase()}s`, text: "Always register the tool from the same face (the outside face) so the faces come out flush.", toolName: dom ? "Domino joiner" : "Dowelling jig and drill" },
      ],
      layout: "Hold the two pieces together as they will go and draw one pencil line across the joint for each slot.",
      fit: dom ? "Glue the Dominos into one piece, then bring the other onto them." : "Glue the dowels into one piece, then tap the other onto them.",
    };
  }
  if (kind === "pocket-screw") {
    const ys = h >= 3.5 ? [cy + h / 4, cy - h / 4] : [cy];
    const bits: Bit[] = [{ th: post }, { th: rail, off: pull, t0: 0.12, t1: 0.45 }];
    ys.forEach((y, i) => {
      bits.push({ th: solid(`pocket${i}`, "box", [1.1, 0.4, 0.06], [s / 2 + 0.95, y, th / 2 + 0.03], WOOD_TONE.dark), off: pull, t0: 0.12, t1: 0.45 });
      bits.push({ th: screw(`screw${i}`, [s / 2 + 0.15, y, th / 4], 1.5, "x"), off: [1.7, 0, 0.5], t0: 0.58, t1: 0.86 });
    });
    return {
      bits,
      tags: [{ text: "Pocket holes (inside face)", at: [s / 2 + pull[0] + 1, cy + h / 2 + 0.9, th / 2 + 0.4], tone: "cut" }, { text: "Screws pull it tight", at: [s / 2 + 2.6, ys[ys.length - 1] - 1.3, 1.2], tone: "ok" }, { text: postName, at: [0, H + 0.9, 0] }],
      cuts: [
        { tool: "pocket-jig", at: [s / 2 + pull[0] + 1.4, cy, th / 2 + 0.05], r: [90, 0, 0], title: `Drill pocket holes in the ${railName.toLowerCase()}s`, text: "On the inside face, where they will not show. Set the jig and the drill's collar to the stock's thickness.", toolName: "Pocket-hole jig and drill" },
        { tool: "drill", at: [s / 2 + 1.6, cy, th / 2 + 1.4], r: [0, 0, -90], title: "Clamp the joint and drive the screws", text: "Glue the end, clamp the faces flush, drive each screw until it is snug — not more.", toolName: "Drill / driver" },
      ],
      layout: "Mark the inside face of every rail: that is where the pockets go.",
      fit: "Bring the rail to the leg, faces flush, and drive the screws.",
    };
  }
  return null;
}

/** The top on its base, drawn the way it is fitted: the top face down, the apron (or rail) standing on it. */
function topJoint(kind: JointKind, c: JointCtx): JointPicture | null {
  const T = clamp(c.topT ?? 1, 0.75, 2);
  const aH = clamp(c.memberW, 1.5, 5);
  const aT = clamp(c.memberT, 0.6, 2.75);
  const top = wood("top", [10, T, 8], [0, T / 2, 0.5], c.species, { seed: 9 });
  const apron = wood("apron", [10, aH, aT], [0, T + aH / 2, 0], c.species, { seed: 4 });
  const down: V3 = [0, 3.2, 0];
  const fz = aT / 2 + 0.03;
  const base: Bit[] = [{ th: top }, { th: apron, off: down, t0: 0.1, t1: 0.36 }];
  const tagsBase = [{ text: "Top, face down", at: [-3.5, T + 0.2, 4.6] as V3 }, { text: "Apron", at: [-4, T + aH + 4.2, 0] as V3 }];
  if (kind === "buttons") {
    return {
      bits: [
        ...base,
        { th: solid("groove", "box", [10, 0.26, 0.06], [0, T + 0.55, fz], WOOD_TONE.dark), off: down, t0: 0.1, t1: 0.36 },
        ...[-2.6, 2.6].flatMap((x, i): Bit[] => [
          { th: wood(`btn${i}`, [1.4, 0.72, 1.3], [x, T + 0.36, aT / 2 + 0.72], c.accent ?? c.species, { seed: 7 + i }), off: [0, 0, 2.2], t0: 0.46, t1: 0.7 },
          { th: wood(`tongue${i}`, [1.4, 0.22, 0.4], [x, T + 0.55, aT / 2 - 0.08], c.accent ?? c.species, { seed: 7 + i }), off: [0, 0, 2.2], t0: 0.46, t1: 0.7 },
          { th: screw(`scr${i}`, [x, T + 0.3, aT / 2 + 0.85], 1.2), off: [0, 1.8, 0], t0: 0.76, t1: 0.93 },
        ]),
      ],
      tags: [...tagsBase, { text: "Groove in the apron", at: [3.6, T + down[1] + 0.55, fz + 0.5], tone: "cut" }, { text: "Wood button: its tongue slides in the groove", at: [0, T + 1.8, 3.6], tone: "ok" }],
      cuts: [
        { tool: "table-saw", at: [0, T + down[1], 0], title: "Saw the groove inside the aprons", text: "A 1/4 in. groove, 1/2 in. down from the top edge, along the inside of every apron — before the base is glued up.", toolName: "Table saw or router table" },
        { tool: "band-saw", at: [0, T + 0.4, 3], title: "Make the buttons from offcuts", text: "Rabbet a strip of offcut so its tongue fits the groove, then cut it into buttons and drill each for a screw.", toolName: "Table saw / band saw, drill" },
      ],
      layout: "Mark the groove on the inside face of each apron, 1/2 in. below its top edge.",
      fit: "Slide each button's tongue into the groove and screw the button to the top. Leave a gap at the bottom of the groove on the long aprons: the top moves across its width.",
    };
  }
  if (kind === "figure8") {
    return {
      bits: [
        ...base.slice(0, 1),
        ...[-2.6, 2.6].flatMap((x, i): Bit[] => [
          { th: solid(`r1${i}`, "cyl", [0.09, 0.78, 0.78], [x, T + 0.05, 0], WOOD_TONE.steel, "y"), off: [0, 1.6, 0], t0: 0.08, t1: 0.26 },
          { th: solid(`r2${i}`, "cyl", [0.09, 0.78, 0.78], [x, T + 0.05, 0.72], WOOD_TONE.steel, "y"), off: [0, 1.6, 0], t0: 0.08, t1: 0.26 },
          { th: screw(`scr${i}`, [x, T + 0.2, 0.72], 1), off: [0, 1.8, 0], t0: 0.74, t1: 0.92 },
        ]),
        { th: apron, off: down, t0: 0.36, t1: 0.64 },
      ],
      tags: [...tagsBase, { text: "Figure-8: one loop in a recess on the apron's edge, one on the top", at: [0, T + 1.7, 3.6], tone: "ok" }, { text: "It pivots as the top moves", at: [3.2, T + 0.3, 2.4], tone: "glue" }],
      cuts: [
        { tool: "drill", at: [-2.6, T + down[1] - aH / 2 + 0.1, 0], title: "Drill a shallow recess for each figure-8", text: "A Forstner bit as wide as the fastener, as deep as it is thick, on the apron's top edge — so it sits flush and can swing.", toolName: "Drill press or drill with a Forstner bit" },
      ],
      layout: "Space the fasteners every 6–8 in. along the aprons and mark each recess on the apron's top edge.",
      fit: "Screw one loop into the apron's recess, set the base on the top, and screw the other loop to the top.",
    };
  }
  if (kind === "z-clips") {
    return {
      bits: [
        ...base,
        { th: solid("kerf", "box", [10, 0.13, 0.06], [0, T + 0.47, fz], WOOD_TONE.dark), off: down, t0: 0.1, t1: 0.36 },
        ...[-2.6, 2.6].flatMap((x, i): Bit[] => [
          { th: solid(`flat${i}`, "box", [0.8, 0.07, 1], [x, T + 0.04, aT / 2 + 0.56], WOOD_TONE.steel), off: [0, 0, 2], t0: 0.46, t1: 0.7 },
          { th: solid(`up${i}`, "box", [0.8, 0.44, 0.07], [x, T + 0.25, aT / 2 + 0.07], WOOD_TONE.steel), off: [0, 0, 2], t0: 0.46, t1: 0.7 },
          { th: solid(`tab${i}`, "box", [0.8, 0.07, 0.32], [x, T + 0.47, aT / 2 - 0.1], WOOD_TONE.steel), off: [0, 0, 2], t0: 0.46, t1: 0.7 },
          { th: screw(`scr${i}`, [x, T + 0.2, aT / 2 + 0.75], 0.9), off: [0, 1.8, 0], t0: 0.76, t1: 0.93 },
        ]),
      ],
      tags: [...tagsBase, { text: "Saw kerf in the apron", at: [3.6, T + down[1] + 0.47, fz + 0.5], tone: "cut" }, { text: "Z-clip: its tab rides in the kerf", at: [0, T + 1.6, 3.6], tone: "ok" }],
      cuts: [{ tool: "table-saw", at: [0, T + down[1], 0], title: "Saw a kerf inside the aprons", text: "One pass of the blade, about 1/2 in. down from the top edge, along the inside of every apron — before the base is glued up.", toolName: "Table saw or biscuit joiner" }],
      layout: "Mark the kerf on the inside face of each apron, a little further down than the clip's offset so it pulls tight.",
      fit: "Hook each clip's tab in the kerf and screw the clip to the top.",
    };
  }
  if (kind === "slotted-cleat" || kind === "slotted-steel") {
    const steel = kind === "slotted-steel";
    const rail: Thing = steel ? solid("rail", "box", [10, 1.5, 1.5], [0, T + 0.75, 0], "#2b2d31") : wood("rail", [10, 1.25, 2.6], [0, T + 0.625, 0], c.species, { seed: 4 });
    const y = T + (steel ? 1.5 : 1.25);
    return {
      bits: [
        { th: top }, { th: rail, off: down, t0: 0.1, t1: 0.38 },
        ...[-3.4, 0, 3.4].flatMap((x, i): Bit[] => [
          { th: solid(`hole${i}`, "box", [i === 1 ? 0.3 : 0.3, 0.05, i === 1 ? 0.3 : 0.95], [x, y + 0.03, 0], WOOD_TONE.dark), off: down, t0: 0.1, t1: 0.38 },
          { th: screw(`scr${i}`, [x, y - 0.35, 0], 1.3), off: [0, 2, 0], t0: 0.5 + i * 0.1, t1: 0.68 + i * 0.1 },
        ]),
      ],
      tags: [{ text: "Top, face down", at: [-3.5, T + 0.2, 4.6] }, { text: "Round hole in the middle", at: [0, y + 1.4, 1.6], tone: "ok" }, { text: "Slotted holes toward the edges: the top moves", at: [3.4, y + 0.6, 2.6], tone: "cut" }],
      cuts: steel ? [] : [{ tool: "drill", at: [3.4, T + down[1] + 1.3, 0], title: "Drill the holes; make the outer ones into slots", text: "Drill two holes side by side across the grain of the top and clean out between them with a round file: a slot the screw can slide in.", toolName: "Drill press or drill, round file" }],
      layout: "Mark a round hole at the middle and slots toward both edges of the top.",
      fit: "Drive the middle screws tight, the outer ones just snug — with a washer under each head.",
    };
  }
  return null;
}

/** Two boards edge to edge. */
function panelJoint(kind: JointKind, c: JointCtx): JointPicture {
  const T = clamp(c.memberT, 0.75, 2.5);
  const a = wood("a", [11, T, 4.5], [0, T / 2, -2.25], c.species, { seed: 3 });
  const b = wood("b", [11, T, 4.5], [0, T / 2, 2.25], c.species, { seed: 8 });
  const bits: Bit[] = [{ th: a }, { th: b, off: [0, 0, 3], t0: 0.5, t1: 0.85 }];
  const xs = [-3.6, 0, 3.6];
  if (kind === "domino") xs.forEach((x, i) => bits.push({ th: solid(`dom${i}`, "box", [0.9, 0.26, 1.57], [x, T / 2, 0], WOOD_TONE.domino), off: [0, 0, 1.3], t0: 0.14, t1: 0.36 }, { th: solid(`slot${i}`, "box", [1, 0.34, 0.06], [x, T / 2, 0.03], WOOD_TONE.dark) }));
  if (kind === "biscuit") xs.forEach((x, i) => bits.push({ th: solid(`bis${i}`, "cyl", [0.16, 2.2, 2.2], [x, T / 2, 0], WOOD_TONE.domino, "y"), off: [0, 0, 1.3], t0: 0.14, t1: 0.36 }, { th: solid(`slot${i}`, "box", [2.3, 0.18, 0.06], [x, T / 2, 0.03], WOOD_TONE.dark) }));
  bits.push({ th: { kind: "line", id: "glue", style: "glue", pts: [[-5.4, T * 0.72, 0.02], [5.4, T * 0.72, 0.02]], from: 0.38 } }, { th: { kind: "line", id: "glue2", style: "glue", pts: [[-5.4, T * 0.3, 0.02], [5.4, T * 0.3, 0.02]], from: 0.42 } });
  const helper = kind === "domino" ? "Dominos" : kind === "biscuit" ? "Biscuits" : null;
  return {
    bits,
    tags: [{ text: "Glue on the whole edge", at: [0, T + 1.1, -0.2], tone: "glue" }, ...(helper ? [{ text: `${helper} only line the boards up`, at: [3.6, T + 0.9, 1.9] as V3, tone: "cut" as const }] : [{ text: "A good glue line is stronger than the wood", at: [0, T + 0.5, 4.8] as V3, tone: "ok" as const }])],
    cuts: [
      { tool: "jointer", at: [0, 0, 0], title: "Joint the edges straight and square", text: "Each pair of edges must close with no gap along the whole length, with hand pressure only.", toolName: "Jointer, table saw or jointer plane" },
      ...(helper ? [{ tool: (kind === "domino" ? "domino" : "biscuit-joiner") as ToolId, at: [0, T / 2, 0.4] as V3, r: [0, 90, 0] as V3, title: `Cut the slots for the ${helper.toLowerCase()}`, text: "Reference from the top face of both boards so the faces come out level.", toolName: kind === "domino" ? "Domino joiner" : "Biscuit joiner" }] : []),
    ],
    layout: "Lay the boards in order and mark a pencil line across each joint where a slot goes.",
    fit: "Glue the edges, bring the boards together and clamp across.",
  };
}

function breadboard(c: JointCtx): JointPicture {
  const T = clamp(c.memberT, 0.75, 2);
  const W = 9;
  const bb = c.accent ?? c.species;
  const pull: V3 = [3.6, 0, 0];
  return {
    bits: [
      { th: wood("top", [7, T, W], [-3.5, T / 2, 0], c.species, { seed: 5 }) },
      { th: wood("tongue", [1.5, 0.375, W - 0.6], [0.75, T / 2, 0], c.species, { seed: 5 }) },
      { th: { kind: "wood", id: "bb", size: [W, T, 3], species: bb, seed: 12, keys: at([1.5, T / 2, 0], [0, 90, 0]) }, off: pull, t0: 0.2, t1: 0.55 },
      ...[-3.2, 0, 3.2].flatMap((z, i): Bit[] => [
        { th: solid(`peg${i}`, "cyl", [T + 0.1, 0.375, 0.375], [0.85, T / 2, z], WOOD_TONE.dowel, "y"), off: [0, 2.2, 0], t0: 0.66 + i * 0.07, t1: 0.82 + i * 0.07 },
      ]),
    ],
    tags: [{ text: "Long tenon across the end of the top", at: [0.75, T + 1, -3], tone: "cut" }, { text: "Breadboard end", at: [1.5 + pull[0], T + 1, 0] }, { text: "Glue only the middle; the outer pegs ride in slots", at: [0.8, T + 2.6, 3.2], tone: "glue" }],
    cuts: [
      { tool: "router", at: [0.75, T, 0], title: "Rout the long tenon on each end of the top", text: "A straight bit against a clamped straightedge, the same depth from both faces.", toolName: "Router with a straight bit" },
      { tool: "router-table", at: [1.5 + pull[0], T / 2, 0], title: "Groove and mortise the breadboard", text: "A groove the whole length for the tongue, deeper mortises where the pegs go.", toolName: "Router table or plunge router" },
    ],
    layout: "Mark three pegs: one in the middle, one near each edge. The outer two get slotted holes in the tenon.",
    fit: "Glue the middle few inches only, tap the breadboard on, drive the pegs and trim them flush.",
  };
}

function shelfDado(c: JointCtx): JointPicture {
  const sT = clamp(c.topT ?? 1.5, 1, 2);
  const t = clamp(c.memberT, 0.5, 1.5);
  return {
    bits: [
      { th: wood("side", [sT, 9, 8], [0, 4.5, 0], c.species, { up: true, seed: 6 }) },
      { th: solid("dado", "box", [0.06, t, 8], [sT / 2 + 0.03, 4, 0], WOOD_TONE.dark) },
      { th: wood("shelf", [8, t, 7.4], [sT / 2 - 0.5 + 4, 4, 0], c.species, { seed: 9 }), off: [4.2, 0, 0], t0: 0.3, t1: 0.72 },
      { th: { kind: "line", id: "glue", style: "glue", pts: [[sT / 2 + 0.05, 4, -3.6], [sT / 2 + 0.05, 4, 3.6]], from: 0.14, to: 0.6 } },
    ],
    tags: [{ text: "Dado: a groove across the side", at: [sT / 2, 4 - t - 1, 4.4], tone: "cut" }, { text: "Shelf", at: [sT / 2 + 7, 4 + 1.1, 0] }, { text: "Side", at: [0, 9.9, 0] }],
    cuts: [{ tool: "router", at: [sT / 2 + 0.5, 4, 0], r: [0, 0, -90], title: "Rout a dado across each side", text: "A straight bit against a clamped straightedge, in two passes, the same height on both sides.", toolName: "Router and straightedge, or a dado stack" }],
    layout: "Mark the shelf's height on both sides from the same end, so the shelf sits level.",
    fit: "Glue in the dado, slide the shelf home, clamp across the sides.",
  };
}

function shelfRail(c: JointCtx): JointPicture {
  const t = clamp(c.memberT, 0.5, 1.5);
  return {
    bits: [
      { th: wood("rail", [10, 2, 1], [0, 1, 0], c.species, { seed: 4 }) },
      { th: wood("shelf", [10, t, 7], [0, 2 + t / 2, 2.6], c.species, { seed: 9 }), off: [0, 3, 0], t0: 0.12, t1: 0.42 },
      ...[-3.4, 0, 3.4].map((x, i): Bit => ({ th: screw(`scr${i}`, [x, 1.4, 0], 2.2), off: [0, -3, 0], t0: 0.55 + i * 0.08, t1: 0.75 + i * 0.08 })),
    ],
    tags: [{ text: "Shelf", at: [0, 2 + t + 3.6, 2.6] }, { text: "Shelf rail between the legs", at: [-3.5, 0.6, 1.6] }, { text: "Screws up from below, the outer ones in slots", at: [3.4, -1.6, 0.6], tone: "cut" }],
    cuts: [{ tool: "drill", at: [3.4, 2.1, 0], title: "Drill the rails; slot the outer holes", text: "A round hole in the middle of each rail, slots toward its ends, so the shelf can move across its width.", toolName: "Drill press or drill, round file" }],
    layout: "Mark three holes along each rail.",
    fit: "Set the shelf on its rails, centre it, and drive the screws up from below.",
  };
}

function waterfall(kind: JointKind, c: JointCtx): JointPicture {
  const T = clamp(c.memberT, 1, 2);
  const H = 6;
  const W = 8;
  const h = H + T;
  const top = wood("top", [8, T, W], [-4, H + T / 2, 0], c.species, { seed: 5, outline: [[-4, -T / 2], [4 - T, -T / 2], [4, T / 2], [-4, T / 2]] });
  const fall = wood("fall", [T, h, W], [-T / 2, h / 2, 0], c.species, { seed: 5, up: true, outline: [[-T / 2, -h / 2], [T / 2, -h / 2], [T / 2, h / 2], [-T / 2, h / 2 - T]] });
  const pull: V3 = [-2.4, 2.4, 0];
  const mid: V3 = [-T / 2, H + T / 2, 0];
  const bits: Bit[] = [{ th: fall }, { th: top, off: pull, t0: 0.46, t1: 0.82 }];
  const zs = [-2.6, 0, 2.6];
  if (kind === "domino") zs.forEach((z, i) => bits.push({ th: solid(`dom${i}`, "box", [1.5, 0.26, 0.9], [mid[0], mid[1], z], WOOD_TONE.domino, undefined, [0, 0, -45]), off: [-1, 1, 0], t0: 0.12, t1: 0.36 }));
  if (kind === "biscuit") zs.forEach((z, i) => bits.push({ th: solid(`bis${i}`, "box", [1.2, 0.16, 2.1], [mid[0], mid[1], z], WOOD_TONE.domino, undefined, [0, 0, -45]), off: [-1, 1, 0], t0: 0.12, t1: 0.36 }));
  if (kind === "miter-spline") bits.push({ th: solid("spline", "box", [0.9, 0.13, W - 0.8], mid, WOOD_TONE.domino, undefined, [0, 0, -45]), off: [-1, 1, 0], t0: 0.12, t1: 0.36 });
  const helper = kind === "domino" ? "Dominos" : kind === "biscuit" ? "Biscuits" : kind === "miter-spline" ? "A hidden spline" : null;
  return {
    bits,
    tags: [{ text: "45° mitre: the grain runs over the corner", at: [mid[0] + pull[0], mid[1] + pull[1] + T + 0.6, 0], tone: "cut" }, { text: "Side", at: [-T / 2, 1.2, W / 2 + 1.2] }, ...(helper ? [{ text: `${helper} across the mitre`, at: [mid[0] - 1.6, mid[1] + 1.6, 3.4] as V3, tone: "ok" as const }] : [{ text: "Glue and tape only: the weakest corner", at: [mid[0] - 1.6, mid[1] + 1.6, 3.4] as V3, tone: "glue" as const }])],
    cuts: helper ? [{ tool: kind === "miter-spline" ? "router" : kind === "domino" ? "domino" : "biscuit-joiner", at: [mid[0] + pull[0] - 0.4, mid[1] + pull[1], 0], r: [0, 0, 45], title: `Cut the slots for ${helper.toLowerCase()} in both mitre faces`, text: "Square to the mitre's face, the same distance from its inside edge on both pieces, so the outside corner closes sharp.", toolName: kind === "domino" ? "Domino joiner" : kind === "biscuit" ? "Biscuit joiner at 45°" : "Router with a slot cutter, or the table saw" }] : [],
    layout: "Mark the slots across both mitre faces from the same edge.",
    fit: "Glue both faces, fold the corner closed on its tape hinge and clamp with angled cauls.",
  };
}

function trestle(kind: JointKind, c: JointCtx): JointPicture {
  const pt = 2.75;
  const bh = clamp(c.memberW, 3, 6);
  const bt = clamp(c.memberT, 1, 2.5);
  const post = wood("post", [pt, 10, 5], [0, 5, 0], c.species, { up: true, seed: 3 });
  const pull: V3 = [5, 0, 0];
  if (kind === "bed-bolt") {
    return {
      bits: [
        { th: post }, { th: solid("housing", "box", [0.06, bh, bt], [pt / 2 + 0.03, 4.5, 0], WOOD_TONE.dark) },
        { th: wood("beam", [9, bh, bt], [pt / 2 + 4.5 - 0.5, 4.5, 0], c.species, { seed: 6 }), off: pull, t0: 0.14, t1: 0.46 },
        ...[5.6, 3.4].map((y, i): Bit => ({ th: solid(`bolt${i}`, "cyl", [5.5, 0.34, 0.34], [0.9, y, 0], WOOD_TONE.steel, "x"), off: [-4.6, 0, 0], t0: 0.56 + i * 0.1, t1: 0.8 + i * 0.1 })),
        ...[5.6, 3.4].map((y, i): Bit => ({ th: solid(`nut${i}`, "cyl", [bt + 0.1, 0.7, 0.7], [3.4, y, 0], WOOD_TONE.steel, "z"), off: pull, t0: 0.14, t1: 0.46 })),
      ],
      tags: [{ text: "Bed bolts through the post", at: [-3.2, 6.6, 0], tone: "cut" }, { text: "Barrel nuts in the stretcher", at: [3.4 + pull[0], 7.6, 0], tone: "ok" }, { text: "Comes apart for moving", at: [4, 1.2, 2.4], tone: "glue" }],
      cuts: [{ tool: "drill", at: [-pt / 2 - 0.4, 5.6, 0], r: [0, 0, 90], title: "Bore the bolt holes and the nut recesses", text: "Bore through the post into the stretcher's end with the joint clamped, then a cross hole in the stretcher for each barrel nut.", toolName: "Drill press or drill with a guide block" }],
      layout: "Mark two bolts on the post's outside face and the cross holes on the stretcher.",
      fit: "Seat the stretcher in its housing and tighten the bolts.",
    };
  }
  const th = bh - 1.5;
  const tw = Math.min(1, bt);
  return {
    bits: [
      { th: post }, { th: solid("m1", "box", [0.06, th, tw], [pt / 2 + 0.03, 4.5, 0], WOOD_TONE.dark) }, { th: solid("m2", "box", [0.06, th, tw], [-pt / 2 - 0.03, 4.5, 0], WOOD_TONE.dark) },
      { th: wood("beam", [9, bh, bt], [pt / 2 + 4.5, 4.5, 0], c.species, { seed: 6 }), off: pull, t0: 0.14, t1: 0.5 },
      { th: wood("tenon", [pt + 2, th, tw], [-1, 4.5, 0], c.species, { seed: 6 }), off: pull, t0: 0.14, t1: 0.5 },
      { th: wood("key", [0.5, th + 1.6, tw * 0.6], [-pt / 2 - 0.9, 4.7, 0], c.accent ?? c.species, { up: true, seed: 11 }), off: [0, 4, 0], t0: 0.6, t1: 0.88 },
    ],
    tags: [{ text: "Through-tenon, 2 in. proud", at: [-pt / 2 - 1.4, 4.5 + th / 2 + 1.6, 1.6], tone: "cut" }, { text: "Tapered key locks it — knock it out to take it apart", at: [-pt / 2 - 1, 9.6, 0], tone: "ok" }, { text: "Stretcher", at: [pt / 2 + 4.5 + pull[0], 4.5 + bh / 2 + 0.9, 0] }],
    cuts: [
      { tool: "mortiser", at: [pt / 2 + 0.03, 4.5, 0], r: [0, 0, -90], title: "Cut the through-mortise in each post", text: "Work in from both faces to the middle so neither face splinters.", toolName: "Drill press and chisels, or a mortiser" },
      { tool: "table-saw", at: [pt / 2 + pull[0], 2, 0], title: "Cut the long tenons and the key's mortise", text: "The key's slot starts a little inside the post's face, so driving the key pulls the shoulder tight.", toolName: "Table saw, band saw, chisels" },
    ],
    layout: "Mark the mortise on both faces of the post, squared round from one face.",
    fit: "Slide the tenon through, drop the key in and tap it tight.",
  };
}

function halfLap(c: JointCtx): JointPicture {
  const h = clamp(c.memberW, 2, 4);
  const t = clamp(c.memberT, 1.5, 3);
  return {
    bits: [
      { th: wood("a", [11, h, t], [0, h / 2, 0], c.species, { seed: 4 }) },
      { th: solid("notch", "box", [t, 0.06, t], [0, h + 0.03, 0], WOOD_TONE.dark) },
      { th: { kind: "wood", id: "b", size: [11, h, t], species: c.species, seed: 8, keys: at([0, h / 2 + 0.01, 0], [0, 90, 0]) }, off: [0, 3.4, 0], t0: 0.3, t1: 0.74 },
    ],
    tags: [{ text: "Each foot is cut halfway where they cross", at: [0, h + 4.6, 0], tone: "cut" }],
    cuts: [{ tool: "table-saw", at: [0, 0, 0], title: "Cut a notch halfway through each foot", text: "Several passes between the shoulder lines, then clean the bottom flat with a chisel. Sneak up on the depth until the two sit flush.", toolName: "Table saw with a dado stack, or saw and chisels" }],
    layout: "Mark the crossing on both feet: its width is the other foot's thickness.",
    fit: "Glue the notches and press the feet together, tops flush.",
  };
}

/** A box's corner: two boards standing, one along −x, one along +z, meeting at the origin. */
function boxCorner(kind: JointKind, c: JointCtx): JointPicture {
  const t = clamp(c.memberT, 0.375, 0.75);
  const h = 4;
  const sp = c.species;
  const pull: V3 = [0, 0, 3];
  const tags = [{ text: "Side", at: [-4, h + 0.8, 0] as V3 }, { text: "End", at: [0, h + 0.8, 4 + pull[2]] as V3 }];
  const cut = (title: string, text: string, tool: ToolId, toolName: string) => ({ tool, at: [-0.6, h / 2, 0] as V3, title, text, toolName });
  if (kind === "box-joint" || kind === "dovetail") {
    const n = 5;
    const fh = h / n;
    const bits: Bit[] = [{ th: wood("a", [7, h, t], [-3.5 - t, h / 2, t / 2], sp, { seed: 3 }) }, { th: { kind: "wood", id: "b", size: [7, h, t], species: sp, seed: 8, keys: at([-t / 2, h / 2, t + 3.5 + t], [0, 90, 0]) }, off: pull, t0: 0.3, t1: 0.75 }];
    for (let i = 0; i < n; i++) {
      const y = fh * (i + 0.5);
      if (i % 2 === 0) {
        const flare = kind === "dovetail" ? 0.16 : 0;
        bits.push({ th: wood(`fa${i}`, [t, fh, t], [-t / 2, y, t / 2], sp, { seed: 3, ...(flare ? { outline: [[-t / 2, -fh / 2 + flare], [t / 2, -fh / 2], [t / 2, fh / 2], [-t / 2, fh / 2 - flare]] as Array<[number, number]> } : {}) }) });
      } else bits.push({ th: { kind: "wood", id: `fb${i}`, size: [t, fh, t], species: sp, seed: 8, keys: at([-t / 2, y, t / 2]) }, off: pull, t0: 0.3, t1: 0.75 });
    }
    // the end's own fingers reach back to its board
    for (let i = 1; i < n; i += 2) bits.push({ th: { kind: "wood", id: `fc${i}`, size: [t, fh, t], species: sp, seed: 8, keys: at([-t / 2, fh * (i + 0.5), t + t / 2]) }, off: pull, t0: 0.3, t1: 0.75 });
    for (let i = 0; i < n; i += 2) bits.push({ th: solid(`gap${i}`, "box", [t, fh * 0.96, 0.05], [-t / 2, fh * (i + 0.5), t + 0.03], WOOD_TONE.dark), off: pull, t0: 0.3, t1: 0.75 });
    const dt = kind === "dovetail";
    return {
      bits, tags: [...tags, { text: dt ? "Tails lock into pins" : "Fingers interlock", at: [-t / 2, h + 1.8, 1.6], tone: "cut" }],
      cuts: [cut(dt ? "Cut the tails, then the pins from them" : "Cut the fingers on a jig", dt ? "Saw on the waste side of every line; mark the pins from the finished tails." : "The jig's pin is exactly one finger wide: each cut steps over by one finger.", dt ? "router" : "table-saw", dt ? "Dovetail jig and router, or a dovetail saw" : "Table saw with a dado stack and a box-joint jig")],
      layout: dt ? "Mark the baseline all round both boards at the other board's thickness." : "Set the jig on scrap first until a test corner slides together by hand.",
      fit: "Glue the faces that meet and tap the corner together.",
    };
  }
  if (kind === "miter" || kind === "miter-spline") {
    const a: Thing = { kind: "wood", id: "a", size: [7, t, h], species: sp, seed: 3, outline: [[-3.5, -t / 2], [3.5, -t / 2], [3.5 - t, t / 2], [-3.5, t / 2]], keys: at([-3.5, h / 2, t / 2], [-90, 0, 0]) };
    const b: Thing = { kind: "wood", id: "b", size: [7, t, h], species: sp, seed: 8, outline: [[-3.5, -t / 2], [3.5, -t / 2], [3.5, t / 2], [-3.5 + t, t / 2]], keys: at([-t / 2, h / 2, 3.5], [-90, -90, 0]) };
    const bits: Bit[] = [{ th: a }, { th: b, off: pull, t0: 0.3, t1: 0.7 }];
    if (kind === "miter-spline") [1, 2, 3].forEach((i) => bits.push({ th: solid(`sp${i}`, "box", [1.5, 0.13, 1.5], [-t / 2 + 0.1, i, t / 2 - 0.1], c.accent ? "#5a3a26" : WOOD_TONE.domino, undefined, [0, 45, 0]), off: [1.6, 0, -1.6], t0: 0.78, t1: 0.94 }));
    return {
      bits, tags: [...tags, { text: kind === "miter-spline" ? "Splines across the corner" : "Mitre: no end grain shows", at: [0.4, h + 1.6, -0.4], tone: "cut" }],
      cuts: [cut("Cut the 45° mitres", "Test on two offcuts first: together they must make a perfect square corner.", "miter-saw", "Table saw tilted to 45°, or a mitre saw"), ...(kind === "miter-spline" ? [cut("Saw kerfs across each glued corner", "After the box is glued: a jig carries the box corner-down over the blade.", "table-saw", "Table saw with a spline jig")] : [])],
      layout: "Mark the inside length on each piece: the mitres slope outward from it.",
      fit: "Tape the outside of the corners, glue, fold the box closed.",
    };
  }
  const rabbet = kind === "rabbet";
  return {
    bits: [
      { th: wood("a", [7 + t, h, t], [-3.5 - t / 2 + t, h / 2, t / 2], sp, { seed: 3 }) },
      ...(rabbet ? [{ th: solid("rab", "box", [t, h, 0.05], [t / 2 - t + t / 2, h / 2, t + 0.03], WOOD_TONE.dark) } as Bit] : []),
      { th: { kind: "wood", id: "b", size: [7, h, t], species: sp, seed: 8, keys: at([t / 2, h / 2, t + 3.5], [0, 90, 0]) }, off: pull, t0: 0.3, t1: 0.7 },
      ...[1, 3].map((y, i): Bit => ({ th: screw(`brad${i}`, [t / 2, y, t * 0.6], 1.1, "z"), off: [0, 0, -2], t0: 0.78, t1: 0.92 })),
    ],
    tags: [...tags, { text: rabbet ? "Rabbet: a step for the end to sit in" : "Butt joint: glue and brads", at: [0.6, h + 1.6, 0.6], tone: "cut" }],
    cuts: rabbet ? [cut("Cut a rabbet on each end of the sides", "Half the thickness deep, as wide as the end is thick.", "table-saw", "Table saw or router with a rabbet bit")] : [],
    layout: "Mark which face is outside on every piece.",
    fit: "Glue, bring the corner together and pin it.",
  };
}

/** The joint's picture, or null when the studio has none for it (the build guide then shows the piece itself). */
export function jointPicture(kind: JointKind, c: JointCtx): JointPicture | null {
  switch (c.conn) {
    case "leg-apron": case "splayed-leg": case "leg-stretcher": case "stretcher-stretcher": case "post-foot": case "post-arm": case "column-foot": case "column-cleat":
      return legJoint(kind, c);
    case "top-base": case "steel-top":
      return topJoint(kind, c);
    case "panel-edge":
      return panelJoint(kind, c);
    case "breadboard":
      return breadboard(c);
    case "shelf-dado":
      return shelfDado(c);
    case "shelf-rail":
      return shelfRail(c);
    case "waterfall-mitre":
      return waterfall(kind, c);
    case "trestle-beam":
      return trestle(kind, c);
    case "feet-lap":
      return halfLap(c);
    case "box-corner":
      return boxCorner(kind, c);
    default:
      return null;
  }
}

const bitKeys = (b: Bit, mode: "apart" | "assemble" | "together"): Key[] => {
  const p = posOf(b.th);
  const r = "keys" in b.th ? b.th.keys[0].r : undefined;
  if (!b.off || mode === "together") return at(p, r);
  const from: V3 = [p[0] + b.off[0], p[1] + b.off[1], p[2] + b.off[2]];
  return mode === "apart" ? at(from, r) : move(from, p, b.t0 ?? 0.3, b.t1 ?? 0.75, r);
};

/** The picture as a shot: held apart (with its name tags), going together, or together. */
export function jointShot(pic: JointPicture, mode: "apart" | "assemble" | "together", extra: Thing[] = []): Shot {
  const things: Thing[] = pic.bits.map((b): Thing => {
    if (b.th.kind === "line") return mode === "assemble" ? b.th : { ...b.th, from: 0, to: mode === "apart" ? 1.01 : 0 };
    return { ...b.th, keys: bitKeys(b, mode) } as Thing;
  });
  if (mode !== "together") pic.tags.forEach((tg, i) => things.push({ kind: "label", id: `tag${i}`, text: tg.text, at: tg.at, tone: tg.tone ?? "ink", ...(mode === "assemble" ? { to: 0.3 } : {}) }));
  return { things: [...things, ...extra], seconds: mode === "assemble" ? 5 : 3 };
}
