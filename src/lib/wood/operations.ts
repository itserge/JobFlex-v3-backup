// WOOD STUDIO · THE BUILD PLAN (2026-11-20). The steps that turn the boards into the piece, in order: check the stock,
// rough-cut, joint and plane, cut to size, cut the joints, dry-fit, glue and clamp, flatten, shape, sand, finish,
// assemble, inspect. Each step names the way it is done in THIS shop (./ways — the machine that is big enough, or
// the hand-tool way, or what is missing), its hands-on minutes, how many people, and the wait after it (glue
// clamping and curing, a coat drying, an epoxy layer setting — the makers' figures, ./consumables).
//
// Minutes come from the shop's time book: the minutes a step takes at an intermediate pace, set-up apart from each
// piece, scaled by the way (a hand plane is slower than a planer) and by the skill level. They are estimates, said to
// be estimates, and the shop's own times replace them. A plan is "ready for production" only when every step has a
// way that is `ok`. Pure.

import type { WoodDesign } from "./design";
import { metalBase } from "./design";
import type { Model } from "./geometry";
import type { Joint } from "./joinery";
import { edgeBit } from "./joinery";
import type { CutPlan, Piece } from "./cutlist";
import { capacity, type ShopProfile, type Skill } from "./machines";
import { chooseWay, unblockOptions, type Choice, type Way } from "./ways";
import { epoxyOf, finishOf, glueOf, pourLayers, CU_IN_PER_GAL, type Source } from "./consumables";
import { fmtIn, roundTo } from "./units";

export type Phase = "prepare" | "mill" | "joinery" | "assemble" | "shape" | "sand" | "finish" | "final";

export const PHASES: ReadonlyArray<{ id: Phase; label: string }> = [
  { id: "prepare", label: "Stock" },
  { id: "mill", label: "Milling" },
  { id: "joinery", label: "Joinery" },
  { id: "assemble", label: "Glue-up" },
  { id: "shape", label: "Shaping" },
  { id: "sand", label: "Sanding" },
  { id: "finish", label: "Finish" },
  { id: "final", label: "Final assembly" },
];

export type Step = {
  id: string;
  phase: Phase;
  title: string;
  detail: string;
  /** Piece labels or part names it works on. */
  parts: string;
  choice: Choice;
  setupMin: number;
  eachMin: number;
  count: number;
  /** Hands-on minutes, after the way's and the skill's factors. */
  laborMin: number;
  people: number;
  /** Wall-clock minutes after the step before the next step that depends on it. */
  waitMin: number;
  waitWhy: string;
  waitSource: Source | null;
  after: string[];
  safety: string[];
  settings: string[];
  /** What would unblock it, when blocked. */
  unblock: string[];
};

/** The shop's pace against the intermediate pace the time book is written at. */
export const SKILL_PACE: Record<Skill, number> = { beginner: 1.5, intermediate: 1, pro: 0.8 };

const any = (label: string): Way => ({ id: "any", label, needs: [], time: 1, skill: "beginner" });

const SAFETY = {
  tableSaw: "Use the riving knife and a push stick; never stand behind the blade.",
  router: "Climb cuts grab: feed against the bit's rotation, light passes.",
  planerEnd: "Never put an end-grain board through a thickness planer: the knives can break it apart and throw the pieces.",
  sliceStop: "Set the stop block before the blade, not beside it: an offcut trapped between blade and fence is thrown back.",
  epoxy: "Epoxy: nitrile gloves, eye protection and good ventilation; a large mixed batch left in the bucket gets dangerously hot.",
  dust: "Collect the dust and wear a respirator — fine wood dust harms the lungs, and some woods' dust is a sensitizer.",
  finish: "Oil-soaked rags can catch fire by themselves: lay them flat outside to dry, or soak them in water.",
};

function maxOf(ps: readonly Piece[], k: "cutW" | "cutL" | "finalW" | "finalL" | "finalT"): number {
  return ps.reduce((a, p) => Math.max(a, p[k]), 0);
}
function minOf(ps: readonly Piece[], k: "cutL" | "finalL"): number {
  return ps.length ? ps.reduce((a, p) => Math.min(a, p[k]), Infinity) : 0;
}

type Draft = Omit<Step, "laborMin" | "choice" | "unblock"> & { ways: Way[] };

export type PlanInput = { d: WoodDesign; model: Model; joints: readonly Joint[]; cut: CutPlan; shop: ShopProfile };

/** The steps, in order. */
export function planSteps({ d, model, joints, cut, shop }: PlanInput): Step[] {
  const drafts: Draft[] = [];
  const skill = shop.skill;
  const beginner = skill === "beginner";
  const pro = skill === "pro";
  const glue = glueOf(d.glue);
  const clampMin = (glue.clampMin?.[1] ?? 60);
  const noStressMin = (glue.noStressH ?? 24) * 60;
  const glueSource = glue.clampSource ?? glue.source;
  const wood = cut.pieces.filter((p) => p.material === "wood" && !p.fromSlab);
  const ply = cut.pieces.filter((p) => p.material === "plywood");
  const slabs = cut.pieces.filter((p) => p.fromSlab);
  const isBoard = d.kind === "board";
  const endGrain = isBoard && d.board.grain === "end";
  const isBox = d.kind === "box";
  const t = d.table;
  const river = d.kind === "table" && t.top.kind === "river";
  const boardsTop = d.kind === "table" && t.top.kind === "boards";
  const wf = d.kind === "table" && t.base.style === "waterfall";
  const legsBase = d.kind === "table" && t.base.style === "legs";
  const qty = Math.max(1, d.sell.qty);
  let last = "";
  const add = (s: Omit<Draft, "after"> & { after?: string[] }) => {
    const after = s.after ?? (last ? [last] : []);
    drafts.push({ ...s, after });
    last = s.id;
    return s.id;
  };

  // ── Stock
  const stockBoards = cut.boards.length;
  add({
    id: "check", phase: "prepare", title: "Choose and check the boards", parts: `${stockBoards} board${stockBoards === 1 ? "" : "s"}`,
    detail: beginner ? "Lay out every board. Look for cracks, knots, sapwood and twist, and mark the parts on the boards with chalk (the cut diagrams show where). If you have a moisture meter, check each board: wood worked much wetter than the room it will live in will shrink and crack later." : "Sort the boards, chalk the layout from the cut diagrams, meter the moisture content.",
    ways: [{ id: "meter", label: "Moisture meter and a tape", needs: [{ has: "measuring", flag: "meter" }], time: 1, skill: "beginner" }, any("Tape measure and chalk (no moisture meter)")],
    setupMin: 10, eachMin: 3, count: stockBoards + slabs.length, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [], settings: [],
  });

  // ── Slabs (slab and river tops)
  if (slabs.length) {
    const sw = maxOf(slabs, "cutW");
    add({
      id: "slab-flat", phase: "mill", title: "Flatten the slabs", parts: slabs.map((p) => p.label).join(", "),
      detail: "Shim the slab so it does not rock, then surface the top face and the bottom face with a router on rails or a sled, in overlapping passes. Slabs are too wide for a planer.",
      ways: [
        { id: "sled", label: "Router on a slab-flattening sled with a surfacing bit", needs: [{ has: "router", flag: "flatSled" }, { has: "router", item: "surfacing", list: "bits" }, { has: "router", flag: "half" }], time: 1, skill: "beginner" },
        { id: "cnc", label: "CNC router surfacing", needs: [{ has: "cnc", field: "xIn", min: maxOf(slabs, "cutL") }, { has: "cnc", field: "yIn", min: sw }], time: 0.6, skill: "intermediate" },
        { id: "planer", label: "Thickness planer", needs: [{ has: "planer", field: "widthIn", min: sw }], time: 0.5, skill: "beginner" },
        { id: "hand", label: "Jack and smoothing planes, winding sticks", needs: [{ has: "hand_plane", item: "jack", list: "types" }], time: 4, skill: "pro" },
      ],
      setupMin: 45, eachMin: Math.max(30, maxOf(slabs, "cutL") * sw * 0.025), count: slabs.length, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [SAFETY.router, SAFETY.dust], settings: [],
    });
    add({
      id: "slab-cut", phase: "mill", title: river ? "Cut the slabs to length and their outer edges straight" : "Cut the slab to length", parts: slabs.map((p) => p.label).join(", "),
      detail: river ? "Crosscut both ends square and saw each slab's outer edge straight; the live edges face each other across the river. Take the bark off the live edges and clean out loose wood — loose bark lets go inside the epoxy." : "Crosscut both ends square. Take loose bark off the live edges.",
      ways: [
        { id: "track", label: "Track saw", needs: [{ has: "track_saw", field: "depth90In", min: t.top.thickIn }], time: 1, skill: "beginner" },
        { id: "circ", label: "Circular saw along a straightedge", needs: [{ has: "circular_saw", field: "depth90In", min: t.top.thickIn }], time: 1.3, skill: "beginner" },
        { id: "hand", label: "Hand saw", needs: [{ has: "hand_saw" }], time: 2.5, skill: "intermediate" },
      ],
      setupMin: 20, eachMin: 25, count: slabs.length, people: 2, waitMin: 0, waitWhy: "", waitSource: null, safety: [SAFETY.dust], settings: [],
    });
  }

  // ── Milling the boards
  const milled = wood.filter((p) => p.cutL > 0);
  if (milled.length) {
    const xcutW = maxOf(milled, "cutW") + (d.kind === "table" ? 3 : 2);
    add({
      id: "rough-cut", phase: "mill", title: "Cut the parts out of the boards, a little over size", parts: milled.map((p) => p.label).join(", "),
      detail: beginner ? `Crosscut each board into the sections the cut diagrams show, then rip each section into strips. Every part is cut ${fmtIn(shop.setup.lengthAllowanceIn)} long and ${fmtIn(shop.setup.widthAllowanceIn)} wide over its final size: it is trimmed to size after milling.` : "Break the boards down by the cut diagrams: crosscut, then rip.",
      ways: [
        { id: "miter+ts", label: "Mitre saw to crosscut, table saw to rip", needs: [{ has: "miter_saw", field: "crosscutIn", min: Math.min(xcutW, 8) }, { has: "table_saw" }], time: 1, skill: "beginner" },
        { id: "circ+ts", label: "Circular saw to crosscut, table saw to rip", needs: [{ has: "circular_saw" }, { has: "table_saw" }], time: 1.2, skill: "beginner" },
        { id: "sled+ts", label: "Table saw: a crosscut sled for the crosscuts, the fence for the rips", needs: [{ has: "table_saw", flag: "sled" }], time: 1.3, skill: "beginner", note: "Long boards are crosscut to rough length by hand saw first if they will not ride the sled." },
        { id: "track", label: "Track saw for both", needs: [{ has: "track_saw" }], time: 1.4, skill: "beginner" },
        { id: "band", label: "Band saw to rip, hand saw to crosscut", needs: [{ has: "band_saw" }, { has: "hand_saw" }], time: 1.6, skill: "intermediate" },
        { id: "hand", label: "Hand saws", needs: [{ has: "hand_saw" }], time: 3.2, skill: "intermediate" },
      ],
      setupMin: 15, eachMin: 3, count: milled.length, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [SAFETY.tableSaw], settings: [],
    });
    const faceW = maxOf(milled, "cutW");
    add({
      id: "joint", phase: "mill", title: "Flatten one face and square one edge", parts: milled.map((p) => p.label).join(", "),
      detail: beginner ? "On the jointer, flatten one face of each part, then square one edge to that face. Mark the flat face: it rides on the planer's bed next." : "Face-joint, then edge-joint square to the face.",
      ways: [
        { id: "jointer", label: "Jointer", needs: [{ has: "jointer", field: "widthIn", min: faceW }], time: 1, skill: "beginner" },
        { id: "sled", label: "Planer sled for the faces, table saw for the edges", needs: [{ has: "planer", field: "widthIn", min: faceW }, { has: "table_saw" }], time: 1.6, skill: "intermediate", note: "Shim the board on a flat sled so the planer flattens it instead of copying its twist." },
        { id: "hand", label: "Jack and jointer planes", needs: [{ has: "hand_plane", item: "jack", list: "types" }], time: 4, skill: "intermediate" },
      ],
      setupMin: 15, eachMin: 3.5, count: milled.length, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: ["Use push blocks on the jointer; never pass a hand over the cutterhead."], settings: [],
    });
    const short = minOf(milled, "cutL");
    const thicknesses = [...new Set(milled.map((p) => p.finalT))].sort((a, b) => b - a);
    add({
      id: "plane", phase: "mill", title: "Plane to thickness", parts: milled.map((p) => p.label).join(", "),
      detail: beginner ? `Flat face down, plane the other face parallel, taking a little each pass, flipping the board between passes. Plane every part of one thickness at one setting: ${thicknesses.map((x) => fmtIn(x)).join(", ")}.` : `To ${thicknesses.map((x) => fmtIn(x)).join(", ")}.`,
      ways: [
        { id: "planer", label: "Thickness planer", needs: [{ has: "planer", field: "widthIn", min: faceW }, { has: "planer", field: "lengthMinIn", max: short }], time: 1, skill: "beginner" },
        { id: "drum", label: "Drum sander (slow, for thin stock)", needs: [{ has: "drum_sander", field: "drumIn", min: faceW }], time: 2.4, skill: "beginner" },
        { id: "hand", label: "Jack and smoothing planes", needs: [{ has: "hand_plane", item: "smoother", list: "types" }], time: 4.5, skill: "intermediate" },
      ],
      setupMin: 15, eachMin: 3, count: milled.length, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [SAFETY.dust, "Feed with the grain; stand to the side of the outfeed."], settings: pro ? thicknesses.map((x) => `Planer at ${fmtIn(x)}`) : [],
    });
  }
  if (ply.length) {
    add({
      id: "ply", phase: "mill", title: "Cut the plywood parts", parts: ply.map((p) => p.label).join(", "),
      detail: "Cut the plywood parts to size; a fine-tooth blade keeps the face veneer from chipping.",
      ways: [{ id: "ts", label: "Table saw", needs: [{ has: "table_saw" }], time: 1, skill: "beginner" }, { id: "track", label: "Track saw", needs: [{ has: "track_saw" }], time: 1.2, skill: "beginner" }, { id: "circ", label: "Circular saw along a straightedge", needs: [{ has: "circular_saw" }], time: 1.5, skill: "beginner" }, { id: "jig", label: "Jigsaw", needs: [{ has: "jigsaw" }], time: 2, skill: "beginner" }],
      setupMin: 10, eachMin: 4, count: ply.length, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [SAFETY.tableSaw], settings: [],
    });
  }

  // ── Thick parts (legs, trestle parts, a column) are glued up from planed layers, then milled square
  let milledDone = drafts.some((x) => x.id === "plane") ? "plane" : last;
  const lamParts = model.parts.filter((p) => p.lam);
  if (lamParts.length) {
    const longest = lamParts.reduce((a, p) => Math.max(a, p.l), 0);
    const thickest = lamParts.reduce((a, p) => Math.max(a, p.t, p.w), 0);
    const lines = lamParts.reduce((a, p) => a + p.qty * ((p.lam?.layers ?? 1) - 1), 0) * qty;
    add({
      id: "lam", phase: "assemble", title: "Glue up the thick blanks", parts: lamParts.map((p) => p.name).join(", "),
      detail: "Glue the planed layers face to face, edges flush, clamping every 6–8 in. Put the glue lines where they show least — on a leg, the inside faces.",
      ways: [{ id: "clamps", label: "Clamps every 6–8 in.", needs: [{ clamps: Math.ceil(longest / 8) + 1, openingIn: thickest + 1 }], time: 1, skill: "beginner" }],
      setupMin: 15, eachMin: 6, count: lines, people: 1, waitMin: noStressMin, waitWhy: `${glue.name}: do not machine the joint for ${glue.noStressH ?? 24} h`, waitSource: glueSource, safety: [], settings: [],
      after: [milledDone],
    });
    add({
      id: "lam-square", phase: "mill", title: "Mill the glued blanks square", parts: lamParts.map((p) => p.name).join(", "),
      detail: "Joint two adjacent faces square to each other, then plane the other two to size.",
      ways: [
        { id: "jp", label: "Jointer and planer", needs: [{ has: "jointer", field: "widthIn", min: thickest }, { has: "planer", field: "widthIn", min: thickest }], time: 1, skill: "beginner" },
        { id: "sled", label: "Planer sled for the first face, then the planer for the other three", needs: [{ has: "planer", field: "widthIn", min: thickest }], time: 1.6, skill: "intermediate" },
        { id: "ts", label: "Table saw for the last two faces, planes to clean up", needs: [{ has: "table_saw", field: "depth90In", min: thickest }], time: 1.5, skill: "intermediate" },
        { id: "hand", label: "Hand planes and a square", needs: [{ has: "hand_plane", item: "jack", list: "types" }], time: 4, skill: "intermediate" },
      ],
      setupMin: 10, eachMin: 6, count: lamParts.reduce((a, p) => a + p.qty, 0) * qty, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [SAFETY.tableSaw], settings: [],
    });
    milledDone = "lam-square";
  }

  // ── Cutting boards: their own sequence
  if (isBoard) {
    const b = d.board;
    const strips = milled;
    const widths = [...new Set(strips.map((p) => p.finalW))];
    add({
      id: "size-strips", phase: "mill", title: endGrain ? "Rip the strips for the blank" : "Rip the strips to width", parts: strips.map((p) => p.label).join(", "),
      detail: `Rip every strip to ${widths.map((w) => fmtIn(w)).join(" / ")}, jointed edge on the fence.`,
      ways: [{ id: "ts", label: "Table saw", needs: [{ has: "table_saw" }], time: 1, skill: "beginner" }, { id: "band", label: "Band saw, then a light jointer or plane pass", needs: [{ has: "band_saw" }], time: 1.5, skill: "beginner" }, { id: "track", label: "Track saw", needs: [{ has: "track_saw" }], time: 1.8, skill: "beginner" }],
      setupMin: 10, eachMin: 2, count: strips.length, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [SAFETY.tableSaw], settings: pro ? widths.map((w) => `Fence at ${fmtIn(w)}`) : [],
    });
    const g1 = model.glueUps[0];
    const clamps1 = Math.max(3, Math.ceil((g1?.alongIn ?? b.lengthIn) / (b.use === "counter" ? 10 : 6)) + 1);
    add({
      id: "glue1", phase: "assemble", title: endGrain ? "Glue the strips into the blank" : "Glue the strips into the board", parts: strips.map((p) => p.label).join(", "),
      detail: `Lay the strips in order, roll glue on every face that meets, and clamp across, alternating clamps over and under, until a thin bead squeezes out along each line. ${glue.name}: open time ${glue.openMin ? `${glue.openMin[0]}–${glue.openMin[1]} min` : "not printed"}.`,
      ways: [{ id: "clamps", label: `${clamps1} clamps`, needs: [{ clamps: clamps1, openingIn: (g1?.acrossIn ?? b.widthIn) + 2 }], time: 1, skill: "beginner" }],
      setupMin: 10, eachMin: 2.5, count: (g1?.lines ?? 1) * qty, people: 1, waitMin: noStressMin, waitWhy: `${glue.name}: clamp ${glue.clampMin ? `${glue.clampMin[0]}–${glue.clampMin[1]} min` : "as printed"}; do not machine the joint for ${glue.noStressH ?? 24} h`, waitSource: glueSource, safety: [], settings: [],
    });
    if (endGrain) {
      add({
        id: "blank-flat", phase: "mill", title: "Flatten the blank", parts: "Blank",
        detail: "The blank is still long grain: plane or scrape both faces flat so each slice cuts square.",
        ways: [{ id: "planer", label: "Thickness planer", needs: [{ has: "planer", field: "widthIn", min: g1?.acrossIn ?? b.widthIn }], time: 1, skill: "beginner" }, { id: "drum", label: "Drum sander", needs: [{ has: "drum_sander", field: "drumIn", min: g1?.acrossIn ?? b.widthIn }], time: 1.6, skill: "beginner" }, { id: "hand", label: "Hand plane", needs: [{ has: "hand_plane", item: "jack", list: "types" }], time: 3, skill: "intermediate" }],
        setupMin: 10, eachMin: 10, count: 1, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [], settings: [],
      });
      const rows = Math.max(2, Math.round(b.lengthIn / b.stripIn));
      add({
        id: "slice", phase: "mill", title: `Slice the blank into ${rows} rows`, parts: "Blank",
        detail: `Crosscut slices ${fmtIn(b.thickIn + 0.125)} thick, using a stop block. Turn each slice so its end grain faces up${b.pattern === "checker" ? ", flip every other one end for end to make the checkerboard" : b.pattern === "brick" ? ", slide every other one half a block over" : ""}.`,
        ways: [{ id: "sled", label: "Table saw with a crosscut sled", needs: [{ has: "table_saw", flag: "sled" }], time: 1, skill: "intermediate" }, { id: "miter", label: "Mitre saw", needs: [{ has: "miter_saw", field: "crosscutIn", min: (g1?.acrossIn ?? b.widthIn) + 0.5 }], time: 1.1, skill: "beginner" }, { id: "band", label: "Band saw with a fence", needs: [{ has: "band_saw" }], time: 1.4, skill: "intermediate" }],
        setupMin: 15, eachMin: 1.5, count: rows, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [SAFETY.sliceStop, SAFETY.tableSaw], settings: pro ? [`Stop at ${fmtIn(b.thickIn + 0.125)}`] : [],
      });
      const clamps2 = Math.max(4, Math.ceil(b.lengthIn / 5) + 1);
      add({
        id: "glue2", phase: "assemble", title: "Glue the rows into the board", parts: `${rows} rows`,
        detail: "Glue end grain twice: a thin first coat that soaks in, then a second just before clamping. Clamp gently across the rows, with light clamps the other way to keep it flat.",
        ways: [{ id: "clamps", label: `${clamps2} clamps`, needs: [{ clamps: clamps2, openingIn: b.lengthIn + 2 }], time: 1, skill: "beginner" }],
        setupMin: 15, eachMin: 3, count: (rows - 1) * qty, people: 1, waitMin: noStressMin, waitWhy: `${glue.name}: do not machine the joint for ${glue.noStressH ?? 24} h`, waitSource: glueSource, safety: [], settings: [],
      });
    }
    const bw = b.widthIn;
    add({
      id: "flatten", phase: "shape", title: endGrain ? "Flatten the end-grain board" : "Flatten the board", parts: "Board",
      detail: endGrain ? "Flatten both faces on the drum sander in light passes, or with a router sled; finish with a random-orbit sander." : "Plane both faces flat, then sand.",
      ways: endGrain
        ? [
            { id: "drum", label: "Drum sander", needs: [{ has: "drum_sander", field: "drumIn", min: bw }], time: 1, skill: "beginner" },
            { id: "drum2", label: "Open-ended drum sander, two passes per face", needs: [{ has: "drum_sander", flag: "openEnd" }, { has: "drum_sander", field: "drumIn", min: bw / 2 + 0.5 }], time: 1.4, skill: "beginner" },
            { id: "sled", label: "Router sled with a surfacing bit", needs: [{ has: "router", flag: "flatSled" }, { has: "router", item: "surfacing", list: "bits" }], time: 1.6, skill: "intermediate" },
            { id: "belt", label: "Belt sander, then a random-orbit sander (slow)", needs: [{ has: "belt_sander" }], time: 3, skill: "intermediate" },
          ]
        : [
            { id: "planer", label: "Thickness planer", needs: [{ has: "planer", field: "widthIn", min: bw }], time: 1, skill: "beginner" },
            { id: "drum", label: "Drum sander", needs: [{ has: "drum_sander", field: "drumIn", min: bw }], time: 1.4, skill: "beginner" },
            { id: "sled", label: "Router sled", needs: [{ has: "router", flag: "flatSled" }], time: 2, skill: "intermediate" },
            { id: "hand", label: "Hand planes", needs: [{ has: "hand_plane", item: "smoother", list: "types" }], time: 3, skill: "intermediate" },
          ],
      setupMin: 10, eachMin: endGrain ? 35 : 15, count: qty, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: endGrain ? [SAFETY.planerEnd, SAFETY.dust] : [SAFETY.dust], settings: [],
    });
    add({
      id: "size", phase: "shape", title: "Cut to final size and round the corners", parts: "Board",
      detail: `Square the ends to ${fmtIn(b.lengthIn)} and the width to ${fmtIn(b.widthIn)}${b.cornerIn ? `; round the corners to a ${fmtIn(b.cornerIn)} radius` : ""}.`,
      ways: [{ id: "sled", label: "Table saw with a crosscut sled; sander for the corners", needs: [{ has: "table_saw", flag: "sled" }], time: 1, skill: "beginner" }, { id: "miter", label: "Mitre saw; sander for the corners", needs: [{ has: "miter_saw", field: "crosscutIn", min: b.widthIn }], time: 1.2, skill: "beginner" }, { id: "track", label: "Track saw; sander for the corners", needs: [{ has: "track_saw" }], time: 1.4, skill: "beginner" }],
      setupMin: 10, eachMin: 12, count: qty, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [SAFETY.tableSaw], settings: [],
    });
    const eb = edgeBit(b.edge, b.thickIn);
    if (eb.words) add({
      id: "edge", phase: "shape", title: "Shape the edges", parts: "Board", detail: `Run the edges with ${eb.words}.`,
      ways: eb.bit ? [{ id: "router", label: `Router with ${eb.words}`, needs: [{ has: "router", item: eb.bit, list: "bits" }], time: 1, skill: "beginner" }, { id: "hand", label: "Block plane and sandpaper", needs: [{ has: "hand_plane", item: "block", list: "types" }], time: 2.5, skill: "intermediate" }] : [any("Sandpaper on a block")],
      setupMin: 10, eachMin: 8, count: qty, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [SAFETY.router], settings: [],
    });
    if (b.juiceGroove) add({
      id: "groove", phase: "shape", title: "Rout the juice groove", parts: "Board", detail: "Rout a groove 3/4 in. in from the edge with a round-nose bit, against a template or an edge guide, in two passes.",
      ways: [{ id: "router", label: "Router with a 1/2 in. core-box bit", needs: [{ has: "router", item: "core-box-1/2", list: "bits" }], time: 1, skill: "intermediate" }, { id: "cnc", label: "CNC router", needs: [{ has: "cnc", field: "xIn", min: b.lengthIn }, { has: "cnc", field: "yIn", min: b.widthIn }], time: 0.6, skill: "intermediate" }],
      setupMin: 20, eachMin: 10, count: qty, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [SAFETY.router], settings: [],
    });
    if (b.handles === "finger") add({
      id: "handles", phase: "shape", title: "Cut the finger recesses", parts: "Board", detail: "Cut a recess under each end for the fingers.",
      ways: [{ id: "rt", label: "Router table with a cove bit", needs: [{ has: "router_table" }, { has: "router", item: "cove-1/2", list: "bits" }], time: 1, skill: "intermediate" }, { id: "spindle", label: "Spindle sander", needs: [{ has: "spindle_sander" }], time: 1.4, skill: "beginner" }],
      setupMin: 15, eachMin: 8, count: qty, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [SAFETY.router], settings: [],
    });
  }

  // ── Joinery (tables, boxes)
  if (!isBoard) {
    for (const j of joints) {
      if (j.kind === "edge-glue" || j.kind === "lift-off" || j.kind === "slotted-steel") continue;
      // a waterfall's corners and its shelf's dados are cut after the long panel is cut in three; a shelf is screwed on at the end
      if (j.connection.kind === "waterfall-mitre" || j.connection.kind === "shelf-dado" || j.connection.kind === "shelf-rail") continue;
      add({
        id: j.id, phase: "joinery", title: `${j.label}${j.count > 1 ? ` — ${j.count}` : ""}`, parts: j.connection.kind,
        detail: `${j.size}.${j.rule ? ` ${j.rule}` : ""}${beginner && j.kind === "mortise-tenon" ? " Cut the mortises first, then fit each tenon to its mortise: snug by hand, no hammer." : ""}`,
        ways: j.choice.results.map((r) => r.way),
        setupMin: 20, eachMin: j.minutesEach, count: j.count * qty, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: j.kind === "mortise-tenon" || j.kind === "box-joint" ? [SAFETY.tableSaw] : j.kind === "dovetail" ? [SAFETY.router] : [], settings: [],
        after: [milledDone].filter((id) => drafts.some((x) => x.id === id)),
      });
    }
  }

  // ── Leg tapers and the top's final size
  if (d.kind === "table" && t.base.style === "legs" && t.legs.style === "tapered") {
    const off = roundTo(t.legs.sizeIn - t.legs.taperToIn, 4);
    const leg = model.parts.find((p) => p.id === "leg");
    const taperLen = leg ? roundTo(leg.l - (leg.shape.type === "taper" ? leg.shape.straightIn : 0), 2) : 0;
    add({
      id: "taper", phase: "shape", title: "Taper the legs", parts: "Legs",
      detail: `Take ${fmtIn(off)} off each of the two inside faces, over the bottom ${fmtIn(taperLen)}; the outside faces stay straight. Cut the joints first, while the legs are still square.`,
      ways: [{ id: "jig", label: "Table saw with a tapering jig", needs: [{ has: "table_saw", flag: "taperJig" }], time: 1, skill: "intermediate" }, { id: "band", label: "Band saw, then a hand plane to the line", needs: [{ has: "band_saw" }, { has: "hand_plane" }], time: 1.6, skill: "intermediate" }, { id: "track", label: "Track saw on a sled", needs: [{ has: "track_saw" }], time: 1.5, skill: "intermediate" }, { id: "hand", label: "Rip saw and planes", needs: [{ has: "hand_saw" }, { has: "hand_plane" }], time: 3, skill: "pro" }],
      setupMin: 20, eachMin: 8, count: 4 * qty, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [SAFETY.tableSaw], settings: pro ? [`${fmtIn(off)} off each inside face over ${fmtIn(taperLen)}`] : [],
      after: joints.filter((j) => j.connection.kind === "leg-apron").map((j) => j.id),
    });
  }

  if (legsBase) {
    const leg = model.parts.find((p) => p.id === "leg");
    const legJoints = joints.filter((j) => j.connection.kind === "leg-apron" || j.connection.kind === "leg-stretcher").map((j) => j.id);
    const legL = leg?.l ?? t.heightIn;
    if (t.legs.style === "curved" && leg) {
      const two = t.legs.curveTo === "corners";
      add({
        id: "curve-legs", phase: "shape", title: "Saw the curves on the legs", parts: "Legs",
        detail: `Draw the leg's curve full size on 1/4 in. hardboard and cut it out: that is the template every leg is traced from, so all four match. Trace it on ${two ? "two neighbouring outside faces" : "the blank's face"}, saw just outside the line, then smooth exactly to the line.${two ? " After the first face, tape the offcuts back on so the blank sits flat for the second cut." : ""} The joints are cut first, while the blank is still square.`,
        ways: [
          { id: "band+spindle", label: "Band saw, then a spindle sander to the line", needs: [{ has: "band_saw", field: "resawIn", min: leg.t }, { has: "spindle_sander" }], time: 1, skill: "intermediate" },
          { id: "band+flush", label: "Band saw, then the template and a flush-trim bit on the router table", needs: [{ has: "band_saw", field: "resawIn", min: leg.t }, { has: "router_table" }, { has: "router", item: "flush-trim", list: "bits" }], time: 1.1, skill: "intermediate" },
          { id: "band+hand", label: "Band saw, then a spokeshave and sandpaper", needs: [{ has: "band_saw", field: "resawIn", min: leg.t }, { has: "hand_plane", item: "spokeshave", list: "types" }], time: 1.5, skill: "intermediate" },
          { id: "jig", label: "Jigsaw with a long blade, then a spokeshave and sandpaper (slow in thick stock)", needs: [{ has: "jigsaw" }], time: 2.4, skill: "intermediate" },
        ],
        setupMin: 40, eachMin: two ? 22 : 14, count: 4 * qty, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: ["On the band saw keep your fingers out of the blade's line and let the blade cut — never back out of a curve with it running."], settings: pro ? [`Sweep ${fmtIn(t.legs.curveIn)} at the foot`] : [],
        after: legJoints.length ? legJoints : undefined,
      });
    }
    if (t.legs.style === "round" && leg) {
      const block = leg.shape.type === "sweep" ? leg.shape.straightIn : 0;
      add({
        id: "turn-legs", phase: "shape", title: "Turn the legs round", parts: "Legs",
        detail: `Mount each leg between centres. Leave the top ${fmtIn(block)} square (it takes the apron joint); below it, rough the leg to a cylinder, mark the shoulder, then taper it to ${fmtIn(t.legs.taperToIn)} at the foot, checking with calipers. Sand on the lathe, the tool rest out of the way. Cut the joints first, while the leg is still square.`,
        ways: [
          { id: "lathe", label: "Lathe", needs: [{ has: "lathe", field: "centersIn", min: legL + 1 }, { has: "lathe", field: "swingIn", min: roundTo(t.legs.sizeIn * Math.SQRT2 + 0.5, 2) }], time: 1, skill: "intermediate" },
          { id: "hand", label: "By hand: plane to eight sides, then sixteen, then round with a spokeshave and sandpaper", needs: [{ has: "hand_plane" }, { has: "hand_plane", item: "spokeshave", list: "types" }], time: 3.5, skill: "intermediate" },
        ],
        setupMin: 30, eachMin: 35, count: 4 * qty, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: ["At the lathe: no gloves, no loose sleeves, a face shield; start at a slow speed and check the blank spins clear of the rest."], settings: pro ? [`Foot ${fmtIn(t.legs.taperToIn)}`] : [],
        after: legJoints.length ? legJoints : undefined,
      });
    }
    if (t.legs.roundIn > 0 && t.legs.style !== "round") {
      const r = t.legs.roundIn;
      const bit = r <= 0.15 ? "roundover-1/8" : r <= 0.3 ? "roundover-1/4" : r <= 0.42 ? "roundover-3/8" : "roundover-1/2";
      const bitWords = bit.replace("roundover-", "") + " in.";
      add({
        id: "round-corners", phase: "shape", title: `Round the legs' corners to ${fmtIn(r)}`, parts: "Legs",
        detail: `Run each of the four long corners of every leg past a ${bitWords} round-over bit, stopping where the apron meets the leg so the joint stays square. Take two light passes on hard woods.`,
        ways: [
          { id: "rt", label: `Router table with a ${bitWords} round-over bit`, needs: [{ has: "router_table" }, { has: "router", item: bit, list: "bits" }], time: 1, skill: "beginner" },
          { id: "router", label: `Router with a ${bitWords} round-over bit, the leg clamped down`, needs: [{ has: "router", item: bit, list: "bits" }], time: 1.3, skill: "beginner" },
          { id: "hand", label: "Block plane, then sandpaper on a block", needs: [{ has: "hand_plane", item: "block", list: "types" }], time: 2.5, skill: "intermediate" },
        ],
        setupMin: 10, eachMin: 6, count: 4 * qty, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [SAFETY.router], settings: [],
        after: legJoints.length ? legJoints : undefined,
      });
    }
  }

  if (!isBoard && drafts.some((x) => x.phase === "joinery")) add({
    id: "dryfit", phase: "assemble", title: "Dry-fit everything", parts: "All parts",
    detail: "Assemble without glue, clamps in place, to check the joints close and the piece is square (equal diagonals). Practise the order the glue-up will take.",
    ways: [any("Clamps and a square")], setupMin: 15, eachMin: 10, count: Math.max(1, Math.ceil(model.parts.length / 3)), people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [], settings: [],
    after: drafts.filter((x) => x.phase === "joinery" || x.id === "taper" || x.id === "curve-legs" || x.id === "turn-legs" || x.id === "round-corners" || x.id === "plane" || x.id === "ply").map((x) => x.id),
  });

  // ── The top: glue-up, flatten, size, shape — glued the way the shop can flatten it
  if (boardsTop) {
    const g = model.glueUps.find((x) => x.id === "g-top");
    const W = t.widthIn;
    const n = model.topBoards?.count ?? 1;
    const bw = model.topBoards?.widthIn ?? W;
    const planerW = capacity(shop, "planer", "widthIn");
    // boards a section can hold and still go through the planer
    const perSection = planerW.state === "known" ? Math.max(1, Math.floor((planerW.value - 0.125) / bw)) : 0;
    const sections = perSection >= 2 ? Math.ceil(n / perSection) : 0;
    const flatWays: Way[] = [
      { id: "planer", label: "Thickness planer", needs: [{ has: "planer", field: "widthIn", min: W + 0.125 }], time: 1, skill: "beginner" },
      { id: "drum", label: "Drum sander", needs: [{ has: "drum_sander", field: "drumIn", min: W }], time: 1.2, skill: "beginner" },
      { id: "drum2", label: "Open-ended drum sander, two passes per face", needs: [{ has: "drum_sander", flag: "openEnd" }, { has: "drum_sander", field: "drumIn", min: W / 2 + 1 }], time: 1.6, skill: "beginner" },
      ...(sections >= 2 ? [{ id: "sections", label: `Glue it in ${sections} sections of ${perSection} boards, plane each section, then glue the sections together`, needs: [{ has: "planer" as const, field: "widthIn", min: perSection * bw + 0.125 }], time: 1.1, skill: "intermediate" as const }] : []),
      { id: "sled", label: "Router sled with a surfacing bit", needs: [{ has: "router", flag: "flatSled" }, { has: "router", item: "surfacing", list: "bits" }], time: 2, skill: "intermediate" },
      { id: "hand", label: "Jack and smoothing planes", needs: [{ has: "hand_plane", item: "jack", list: "types" }, { has: "hand_plane", item: "smoother", list: "types" }], time: 3, skill: "intermediate" },
      { id: "cauls", label: "Glue the planed boards up flat with cauls, then level the joints with a random-orbit sander", needs: [{ has: "orbital_sander" }], time: 1.5, skill: "intermediate", note: "Nothing flattens it afterwards: the top is as flat as the glue-up." },
    ];
    const flat = chooseWay(shop, flatWays, skill);
    const clampsFor = (len: number) => ({ ideal: Math.ceil(len / 12) + 1, min: Math.ceil(len / 15) + 1 });
    const glueWait = { waitMin: noStressMin, waitWhy: `${glue.name}: clamp ${glue.clampMin ? `${glue.clampMin[0]}–${glue.clampMin[1]} min` : ""}; do not stress the joint for ${glue.noStressH ?? 24} h`, waitSource: glueSource };
    if (g && flat.way?.id === "sections") {
      const secW = perSection * bw;
      const c1 = clampsFor(g.alongIn);
      add({
        id: "glue-sections", phase: "assemble", title: `Glue the boards into ${sections} sections`, parts: `${n} boards`,
        detail: `${perSection} boards to a section, each about ${fmtIn(secW)} wide — narrow enough for your ${planerW.state === "known" ? `${planerW.value} in.` : ""} planer. Clamp across every 12 in., alternating over and under.`,
        ways: [{ id: "clamps", label: `${c1.ideal} clamps a section (at least ${c1.min})`, needs: [{ clamps: c1.min, openingIn: secW + 2 }], time: 1, skill: "beginner" }],
        setupMin: 15, eachMin: 4, count: (n - sections) * qty, people: 1, ...glueWait, safety: [], settings: [],
        after: ["plane"].filter((id) => drafts.some((x) => x.id === id)),
      });
      add({
        id: "plane-sections", phase: "mill", title: "Plane each section flat", parts: `${sections} sections`,
        detail: "Plane both faces of every section to the top's thickness; take the last pass from all of them at the same setting.",
        ways: [{ id: "planer", label: "Thickness planer", needs: [{ has: "planer", field: "widthIn", min: secW + 0.125 }], time: 1, skill: "beginner" }],
        setupMin: 10, eachMin: 12, count: sections * qty, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [SAFETY.dust], settings: pro ? [`Planer at ${fmtIn(t.top.thickIn)}`] : [],
      });
      const c2 = clampsFor(g.alongIn);
      add({
        id: "glue-top", phase: "assemble", title: "Glue the sections into the top", parts: `${sections} sections`,
        detail: "Glue the planed sections edge to edge with cauls across the joints to keep their faces level.",
        ways: [{ id: "clamps", label: `${c2.ideal} clamps across (at least ${c2.min}), cauls`, needs: [{ clamps: c2.min, openingIn: W + 2 }], time: 1, skill: "beginner" }],
        setupMin: 15, eachMin: 5, count: (sections - 1) * qty, people: 2, ...glueWait, safety: [], settings: [],
      });
      add({
        id: "flatten-top", phase: "shape", title: "Level the last glue lines", parts: "Top",
        detail: "Only the joints between the sections are left to level: a random-orbit sander, or a plane across them.",
        ways: [{ id: "ros", label: "Random-orbit sander", needs: [{ has: "orbital_sander" }], time: 1, skill: "beginner" }, { id: "plane", label: "Smoothing plane", needs: [{ has: "hand_plane", item: "smoother", list: "types" }], time: 1.3, skill: "intermediate" }],
        setupMin: 10, eachMin: 10 * (sections - 1), count: qty, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [SAFETY.dust], settings: [],
      });
    } else {
      if (g) {
        const c = clampsFor(g.alongIn);
        const spread = 5 + g.lines * 3 + (g.lines * g.lineIn) / 60;
        const tooSlow = glue.assemblyMin ? spread > glue.assemblyMin[1] : false;
        add({
          id: "glue-top", phase: "assemble", title: wf ? "Glue up the long panel" : "Glue up the top", parts: `${n} boards`,
          detail: `${wf ? "The top and both sides come out of this one panel, so lay the boards out with the side you like best up and the best grain in the middle of the length. " : ""}Lay out the boards for the best grain match, alternating the growth rings where you can. Glue the edges and clamp across every 12 in., alternating over and under, with cauls at the ends to keep it flat.${tooSlow ? ` Spreading ${g.lines} glue lines takes about ${Math.round(spread)} minutes — longer than ${glue.name}'s ${glue.assemblyMin![1]} minutes of assembly time: glue it in two stages, or use Titebond Extend.` : ""}`,
          ways: [{ id: "clamps", label: `${c.ideal} clamps across (at least ${c.min}), cauls at the ends`, needs: [{ clamps: c.min, openingIn: W + 2 }], time: 1, skill: "beginner" }],
          setupMin: 15, eachMin: 4, count: g.lines * qty, people: W >= 30 || g.alongIn >= 60 ? 2 : 1, ...glueWait, safety: [], settings: [],
          after: ["plane"].filter((id) => drafts.some((x) => x.id === id)),
        });
      }
      add({
        id: "flatten-top", phase: "shape", title: wf ? "Flatten the long panel" : "Flatten the top", parts: "Top",
        detail: `Flatten both faces of the ${fmtIn(W)} ${wf ? "panel" : "top"}.`,
        ways: flatWays.filter((w) => w.id !== "sections"),
        setupMin: 15, eachMin: Math.max(20, model.topSqFt * 3), count: qty, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [SAFETY.dust], settings: [],
      });
    }
  }
  if (river) {
    const r = t.top.river;
    const e = epoxyOf(r.epoxy);
    const vol = (model.river?.volumeCuIn ?? 0) * 1.1;
    const gal = vol / CU_IN_PER_GAL;
    const lay = pourLayers(e, t.top.thickIn, gal);
    add({
      id: "mould", phase: "assemble", title: "Build the mould and seal the slabs", parts: "Mould",
      detail: `Build a box of melamine a little bigger than the top, seal its seams and cover it with release tape. Clamp the slabs down in it so they cannot float. Brush a thin seal coat on the live edges and any cracks, so air does not bubble out of the wood into the pour.`,
      ways: [{ id: "ts", label: "Table saw for the melamine", needs: [{ has: "table_saw" }], time: 1, skill: "beginner" }, { id: "track", label: "Track saw for the melamine", needs: [{ has: "track_saw" }], time: 1.1, skill: "beginner" }, { id: "circ", label: "Circular saw for the melamine", needs: [{ has: "circular_saw" }], time: 1.3, skill: "beginner" }],
      setupMin: 30, eachMin: 90, count: 1, people: 1, waitMin: (e.layerWaitH ?? 24) * 60, waitWhy: `The seal coat sets before the pour (${e.name}'s time between layers)`, waitSource: e.source, safety: [SAFETY.epoxy], settings: [],
      after: ["slab-cut"],
    });
    for (let i = 1; i <= lay.layers; i++) {
      const lastPour = i === lay.layers;
      add({
        id: `pour-${i}`, phase: "assemble", title: lay.layers > 1 ? `Pour layer ${i} of ${lay.layers}` : "Pour the river", parts: "River",
        detail: `Mix ${roundTo(gal / lay.layers, 2)} gal of ${e.name} (${e.mix}) and pour ${fmtIn(lay.layerIn)}. Work at ${e.tempF ? `${e.tempF[0]}–${e.tempF[1]}°F` : "the maker's temperature"}. ${e.heat ?? ""}`,
        ways: [any("Mixing buckets, a drill paddle and a heat gun for bubbles")],
        setupMin: 20, eachMin: 40 + 10 * (gal / lay.layers), count: 1, people: gal > 2 ? 2 : 1,
        waitMin: (lastPour ? e.demoldH ?? 72 : e.layerWaitH ?? 24) * 60, waitWhy: lastPour ? `Before demoulding: ${e.demoldH ?? 72} h (${e.name})` : `Before the next layer: ${e.layerWaitH ?? 24} h (${e.name})`, waitSource: e.source, safety: [SAFETY.epoxy], settings: [],
      });
    }
    add({
      id: "demould", phase: "shape", title: "Demould and flatten the top", parts: "Top",
      detail: "Take the top out of the mould and flatten both faces, wood and epoxy together, in light passes: epoxy melts and gums under a dull or slow bit.",
      ways: [{ id: "sled", label: "Router sled with a surfacing bit", needs: [{ has: "router", flag: "flatSled" }, { has: "router", item: "surfacing", list: "bits" }], time: 1, skill: "beginner" }, { id: "cnc", label: "CNC router surfacing", needs: [{ has: "cnc", field: "xIn", min: t.lengthIn }, { has: "cnc", field: "yIn", min: t.widthIn }], time: 0.6, skill: "intermediate" }, { id: "drum2", label: "Open-ended drum sander", needs: [{ has: "drum_sander", flag: "openEnd" }, { has: "drum_sander", field: "drumIn", min: t.widthIn / 2 + 1 }], time: 2.4, skill: "beginner" }],
      setupMin: 30, eachMin: Math.max(45, model.topSqFt * 4), count: 1, people: 2, waitMin: 0, waitWhy: "", waitSource: null, safety: [SAFETY.router, SAFETY.dust], settings: [],
    });
  }
  // ── A shelf: glued and flattened like a small top
  const gShelf = model.glueUps.find((x) => x.id === "g-shelf");
  const shelfPart = model.parts.find((p) => p.id === "shelf");
  if (d.kind === "table" && shelfPart) {
    if (gShelf) add({
      id: "glue-shelf", phase: "assemble", title: "Glue up the shelf", parts: `${shelfPart.qty} boards`,
      detail: "Glue the shelf boards edge to edge like the top, clamps every 12 in., alternating over and under.",
      ways: [{ id: "clamps", label: `${Math.ceil(gShelf.alongIn / 12) + 1} clamps`, needs: [{ clamps: Math.ceil(gShelf.alongIn / 15) + 1, openingIn: gShelf.acrossIn + 2 }], time: 1, skill: "beginner" }],
      setupMin: 10, eachMin: 4, count: gShelf.lines * qty, people: 1, waitMin: noStressMin, waitWhy: `${glue.name}: do not stress the joint for ${glue.noStressH ?? 24} h`, waitSource: glueSource, safety: [], settings: [],
      after: ["plane"].filter((id) => drafts.some((x) => x.id === id)),
    });
    add({
      id: "size-shelf", phase: "shape", title: "Flatten the shelf and cut it to size", parts: "Shelf",
      detail: `Level the glue lines, then cut the shelf to ${fmtIn(shelfPart.l)} × ${fmtIn(model.panels.find((p) => p.id === "shelf") ? roundTo(Math.max(...model.panels.find((p) => p.id === "shelf")!.outline.map((q) => q[1])) * 2, 3) : shelfPart.w)}${wf ? " — measure it between the dados of the folded-up sides first and cut it to that" : ""}.`,
      ways: [{ id: "ts", label: "Table saw with a crosscut sled; random-orbit sander for the glue lines", needs: [{ has: "table_saw" }, { has: "orbital_sander" }], time: 1, skill: "beginner" }, { id: "track", label: "Track saw; random-orbit sander", needs: [{ has: "track_saw" }, { has: "orbital_sander" }], time: 1.2, skill: "beginner" }, { id: "circ", label: "Circular saw along a straightedge; sander", needs: [{ has: "circular_saw" }], time: 1.5, skill: "beginner" }],
      setupMin: 10, eachMin: 20, count: qty, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [SAFETY.dust], settings: [],
    });
  }

  // ── The waterfall: the long panel cut in three at 45°, the corners joined, folded up and glued
  if (wf) {
    add({
      id: "wf-cut", phase: "shape", title: "Cut the long panel into the top and two sides", parts: "Long panel",
      detail: `Draw a big V across the whole panel in chalk first, so the three pieces never lose their order. Mark the top's ${fmtIn(t.lengthIn)} in the middle, then cut both ends off at 45°, the long point on the show face, leaving each side ${fmtIn(t.heightIn)} long on the outside. Cut the sides' foot ends square. The grain now runs over each corner unbroken.`,
      ways: [
        { id: "track", label: "Track saw tilted to 45°", needs: [{ has: "track_saw" }], time: 1, skill: "intermediate" },
        { id: "circ", label: "Circular saw tilted to 45°, along a clamped straightedge", needs: [{ has: "circular_saw" }], time: 1.4, skill: "intermediate" },
        { id: "ts", label: "Table saw, blade at 45°, with a sled", needs: [{ has: "table_saw", flag: "sled" }], time: 1.2, skill: "intermediate", note: "Only when the panel is small enough to ride the sled safely." },
      ],
      setupMin: 25, eachMin: 20, count: 2 * qty, people: t.widthIn >= 24 ? 2 : 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [SAFETY.dust, "A bevel cut leaves a sharp, thin edge: support both pieces so the offcut cannot drop and splinter the point."], settings: pro ? ["Blade 45°, long point up"] : [],
    });
    const corner = "wf-cut";
    const jAfter: string[] = [];
    for (const j of joints.filter((x) => x.connection.kind === "waterfall-mitre" || x.connection.kind === "shelf-dado")) {
      add({
        id: j.id, phase: "joinery", title: `${j.label}${j.connection.kind === "shelf-dado" ? " for the shelf" : " at the corners"}`, parts: j.connection.kind,
        detail: `${j.size}.${j.rule ? ` ${j.rule}` : ""}`,
        ways: j.choice.results.map((r) => r.way),
        setupMin: 20, eachMin: j.minutesEach, count: j.count * qty, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: j.kind === "dado" || j.kind === "miter-spline" ? [SAFETY.router] : [], settings: [],
        after: [corner],
      });
      jAfter.push(j.id);
    }
    add({
      id: "dryfit", phase: "assemble", title: "Fold it up dry", parts: "Top and sides",
      detail: "Lay the three pieces face down in order, ends touching at the mitres, and run painter's tape across both joints on the show face. Fold the sides up to check both corners close and stand square; unfold for the glue.",
      ways: [any("Painter's tape and a square")], setupMin: 15, eachMin: 10, count: qty, people: 2, waitMin: 0, waitWhy: "", waitSource: null, safety: [], settings: [],
      after: jAfter.length ? jAfter : [corner],
    });
    const g = model.glueUps.find((x) => x.id === "g-wf");
    add({
      id: "glue-wf", phase: "assemble", title: "Glue the mitred corners", parts: "Top and sides",
      detail: `Brush glue on both faces of each mitre${shelfPart ? " and in the shelf's dados, slide the shelf in" : ""}, fold the sides up on the tape hinge and clamp across with angled cauls (blocks glued on at 45° so the clamps pull straight across the joint). Check each corner is square and the sides are parallel before the glue grabs.`,
      ways: [
        { id: "cauls", label: "Clamps and angled cauls", needs: [{ clamps: 4, openingIn: (g?.acrossIn ?? t.lengthIn) + 2 }], time: 1, skill: "intermediate" },
        { id: "band", label: "Band clamps round the whole piece, with corner blocks", needs: [{ has: "clamps", item: "strap", list: "style" }], time: 1.2, skill: "intermediate" },
      ],
      setupMin: 25, eachMin: 15, count: 2 * qty, people: 2, waitMin: noStressMin, waitWhy: `${glue.name}: clamp ${glue.clampMin ? `${glue.clampMin[1]} min` : ""}; do not stress for ${glue.noStressH ?? 24} h`, waitSource: glueSource, safety: [], settings: [],
      after: ["dryfit", ...(drafts.some((x) => x.id === "size-shelf") ? ["size-shelf"] : [])],
    });
  }

  if (d.kind === "table" && !wf) {
    const shaped = t.top.shape !== "rect" || t.top.kind !== "boards";
    add({
      id: "size-top", phase: "shape", title: t.top.shape === "round" ? "Cut the top round" : t.top.shape === "oval" ? "Cut the oval" : "Cut the top to size", parts: "Top",
      detail: t.top.shape === "round" || t.top.shape === "oval" ? `Lay out the ${t.top.shape === "round" ? `${fmtIn(t.lengthIn)} circle` : "oval"}, saw just outside the line, then trim to it with a router.` : t.top.shape === "rounded" ? `Square the top to ${fmtIn(t.lengthIn)} × ${fmtIn(t.widthIn)}, then round the corners to a ${fmtIn(t.top.cornerIn)} radius.` : `Square the top to ${fmtIn(t.lengthIn)} × ${fmtIn(t.widthIn)}${t.top.kind === "slab" ? " (the live edges stay)" : ""}.`,
      ways: shaped && (t.top.shape === "round" || t.top.shape === "oval")
        ? [{ id: "jig+router", label: "Jigsaw outside the line, router on a trammel to the line", needs: [{ has: "jigsaw" }, { has: "router" }], time: 1, skill: "intermediate" }, { id: "band", label: "Band saw and a spokeshave or sander", needs: [{ has: "band_saw" }], time: 1.6, skill: "intermediate" }]
        : [{ id: "track", label: "Track saw", needs: [{ has: "track_saw", field: "depth90In", min: t.top.thickIn }], time: 1, skill: "beginner" }, { id: "circ", label: "Circular saw along a straightedge", needs: [{ has: "circular_saw", field: "depth90In", min: t.top.thickIn }], time: 1.3, skill: "beginner" }, { id: "hand", label: "Panel saw and a plane", needs: [{ has: "hand_saw" }], time: 2.5, skill: "intermediate" }],
      setupMin: 15, eachMin: 25 + (t.top.shape === "rounded" ? 15 : 0), count: qty, people: t.widthIn >= 30 ? 2 : 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [SAFETY.dust], settings: [],
    });
  }
  if (d.kind === "table") {
    const eb = edgeBit(t.top.edge, t.top.thickIn);
    if (eb.words) add({
      id: "edge-top", phase: "shape", title: wf ? "Shape the front and back edges" : "Shape the top's edge", parts: "Top", detail: `Profile the edge${wf ? "s along the front and back of the top and down the sides (not the mitred corners)" : ""} with ${eb.words}, in two passes.`,
      ways: eb.bit ? [{ id: "router", label: `Router with ${eb.words}`, needs: [{ has: "router", item: eb.bit, list: "bits" }], time: 1, skill: "beginner" }, { id: "hand", label: "Block plane and sandpaper", needs: [{ has: "hand_plane", item: "block", list: "types" }], time: 2.2, skill: "intermediate" }] : [any("Sandpaper on a block")],
      setupMin: 10, eachMin: 15, count: qty, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [SAFETY.router], settings: [],
    });
    if (t.top.breadboard && boardsTop) add({
      id: "fit-bb", phase: "assemble", title: "Fit the breadboard ends", parts: "Breadboard ends",
      detail: "Glue only the middle few inches of each breadboard; drill the peg holes, and elongate the outer holes in the tenon so the top can move. Drive the pegs; trim them flush.",
      ways: [{ id: "drill", label: "Drill and chisels", needs: [{ has: "drill" }, { has: "chisels" }], time: 1, skill: "intermediate" }],
      setupMin: 15, eachMin: 30, count: 2 * qty, people: 1, waitMin: clampMin, waitWhy: `${glue.name}: clamp time`, waitSource: glueSource, safety: [], settings: [],
    });
  }

  // ── Base glue-ups (tables), the box's glue-up
  if (d.kind === "table" && !metalBase(t) && !wf) {
    const frame = model.glueUps.find((x) => x.kind === "frame");
    if (frame && drafts.some((x) => x.id === "dryfit")) {
      const across = frame.acrossIn + 2;
      add({
        id: "glue-base", phase: "assemble", title: t.base.style === "trestle" ? "Glue up the trestle ends" : t.base.style === "pedestal" ? "Glue up the pedestal" : "Glue up the base", parts: frame.name,
        detail: t.base.style === "legs" ? `Glue the two end assemblies first (two legs and the short apron), clamp, check square. Once out of the clamps, join them with the long aprons${shelfPart ? " and the shelf rails" : ""}.` : t.base.style === "trestle" ? "Glue each post into its foot and top rail; check it stands square. The stretcher goes in dry, held by its keys or bolts." : "Glue the crossed feet, then the column into them, then the cleats on top.",
        ways: [
          { id: "clamps", label: `4 clamps opening ${fmtIn(across)}`, needs: [{ clamps: 4, openingIn: across }], time: 1, skill: "beginner" },
          { id: "hooked", label: "Two clamps hooked jaw to jaw for each long joint", needs: [{ clamps: 4, openingIn: across / 2 + 2 }, { clamps: 8, openingIn: 12 }], time: 1.2, skill: "beginner", note: "The classic way to span a long assembly with shorter clamps." },
          { id: "strap", label: "Band clamps around the base", needs: [{ has: "clamps", item: "strap", list: "style" }], time: 1.2, skill: "beginner" },
        ],
        setupMin: 20, eachMin: 6, count: frame.lines * qty, people: t.base.style === "legs" && t.lengthIn > 60 ? 2 : 1,
        waitMin: noStressMin, waitWhy: `${glue.name}: clamp ${glue.clampMin ? `${glue.clampMin[1]} min` : ""} each stage; do not stress for ${glue.noStressH ?? 24} h`, waitSource: glueSource, safety: [], settings: [],
        after: ["dryfit"],
      });
    }
  }
  if (isBox) {
    add({
      id: "glue-box", phase: "assemble", title: "Glue up the box", parts: "Sides, ends, bottom",
      detail: `Glue the corners with the bottom in its groove${d.box.bottom === "solid" ? " (no glue on a solid bottom: it must move)" : ""}; a band clamp or tape pulls mitred corners closed. Check the diagonals.`,
      ways: [{ id: "band", label: "Band clamp", needs: [{ has: "clamps" }], time: 1, skill: "beginner" }, any("Painter's tape around the corners")],
      setupMin: 15, eachMin: 6, count: 4 * qty, people: 1, waitMin: noStressMin, waitWhy: `${glue.name}: do not stress for ${glue.noStressH ?? 24} h`, waitSource: glueSource, safety: [], settings: [],
      after: ["dryfit"],
    });
    if (d.box.corner === "miter-spline" || d.box.corner === "auto") add({
      id: "splines", phase: "shape", title: "Kerf the corners and glue in the splines", parts: "Corners",
      detail: "Saw kerfs across each corner on a spline jig, glue the splines in, trim them flush once dry.",
      ways: [{ id: "ts", label: "Table saw with a spline jig", needs: [{ has: "table_saw" }], time: 1, skill: "intermediate" }, { id: "hand", label: "Hand saw (a fine kerf) and a flush-cut saw", needs: [{ has: "hand_saw" }], time: 2.2, skill: "intermediate" }],
      setupMin: 20, eachMin: 6, count: 4 * qty, people: 1, waitMin: clampMin, waitWhy: `${glue.name}: clamp time before trimming`, waitSource: glueSource, safety: [SAFETY.tableSaw], settings: [],
    });
  }

  // ── Sanding and finishing
  const sq = model.finishSqFt * qty;
  const grits = endGrain ? 5 : river ? 6 : 4;
  add({
    id: "sand", phase: "sand", title: "Sand", parts: "Every surface",
    detail: `${river ? "80, 120, 150, 180, 220 and 320 grit — epoxy needs the finer grits to come out clear" : endGrain ? "80, 120, 150, 180 and 220 grit — end grain sands slowly" : "120, 150, 180 and 220 grit"}; wipe the dust between grits. ${isBoard ? "Wipe with a damp cloth to raise the grain, let it dry, and sand once more at the last grit." : "Check under a raking light for scratches before the finish."}`,
    ways: [{ id: "ros", label: "Random-orbit sander", needs: [{ has: "orbital_sander" }], time: 1, skill: "beginner" }, { ...any("Sanding by hand on a block (slow)"), time: 3 }] satisfies Way[],
    setupMin: 10, eachMin: 1.4 * grits, count: Math.max(1, Math.round(sq)), people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [SAFETY.dust], settings: [],
    // after every line of work that nothing else follows: the top's and the base's both
    after: drafts.filter((x) => !drafts.some((y) => y.after.includes(x.id))).map((x) => x.id),
  });
  const f = finishOf(d.finish);
  if (f.coats > 0) {
    for (let i = 1; i <= f.coats; i++) {
      const lastCoat = i === f.coats;
      const recoat = f.recoatH !== null ? f.recoatH * 60 : null;
      const wait = lastCoat ? (f.lightUseH !== null ? f.lightUseH * 60 : recoat ?? 0) : recoat ?? 60;
      add({
        id: `coat-${i}`, phase: "finish", title: f.coats > 1 ? `Finish — coat ${i} of ${f.coats}` : "Finish", parts: "Every surface",
        detail: `${f.name}: ${f.application.toLowerCase()}.${i > 1 && f.sandBetween ? ` Before this coat: ${f.sandBetween.charAt(0).toLowerCase()}${f.sandBetween.slice(1)}.` : ""}${lastCoat && f.cureDays ? ` Full cure in about ${f.cureDays} days (the maker's figure) — tell the client to treat it gently until then.` : ""}`,
        ways: ([{ id: "spray", label: "Spray gun", needs: [{ has: "spray_gun" }], time: f.kind === "film" ? 0.6 : 1, skill: "intermediate" }, any(f.kind === "film" ? "Brush or wiping cloth" : "Cloth or pad")] satisfies Way[]).filter((w) => f.kind === "film" || w.id !== "spray"),
        setupMin: 10, eachMin: f.kind === "film" ? 0.8 : 0.6, count: Math.max(1, Math.round(sq)), people: 1,
        waitMin: wait, waitWhy: recoat === null && !lastCoat ? "The maker prints no time between coats: wait until it is dry to the touch (1 h is planned — your own time replaces it)" : lastCoat ? (f.lightUseH !== null ? `Light use after ${f.lightUseH} h (the maker)` : recoat !== null ? `${f.recoatH} h before handling (the maker's recoat time)` : "") : `${f.recoatH} h between coats (the maker)`,
        waitSource: f.source.url ? f.source : null, safety: f.kind === "film" || f.kind === "oil" || f.kind === "hardwax" ? [SAFETY.finish] : [], settings: [],
      });
    }
  }

  // ── Final assembly
  const shelfJ = joints.find((j) => j.connection.kind === "shelf-rail");
  if (d.kind === "table" && shelfJ) add({
    id: "fit-shelf", phase: "final", title: "Screw the shelf onto its rails", parts: "Shelf",
    detail: `${shelfJ.size}. Set the shelf on its rails, centre it, and drive the screws up from below — the middle ones tight, the outer ones snug in their slots.`,
    ways: [{ id: "drill", label: "Drill and driver", needs: [{ has: "drill" }], time: 1, skill: "beginner" }],
    setupMin: 10, eachMin: 2, count: shelfJ.count, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [], settings: [],
    after: [drafts.filter((x) => x.phase === "finish").pop()?.id ?? last].filter(Boolean) as string[],
  });
  if (d.kind === "table" && !wf) {
    const attach = joints.find((j) => j.connection.kind === "top-base" || j.connection.kind === "steel-top");
    add({
      id: "attach", phase: "final", title: t.base.style === "hairpin" ? "Screw on the hairpin legs" : metalBase(t) ? "Fix the top to the steel base" : "Fix the top to the base", parts: "Top, base",
      detail: `${attach ? `${attach.size}.` : ""} Lay the top face down on a blanket, centre the base on it, and drive the fasteners — the ones nearest the middle tight, the outer ones so the top can still move.`,
      ways: [{ id: "drill", label: "Drill and driver", needs: [{ has: "drill" }], time: 1, skill: "beginner" }],
      setupMin: 15, eachMin: 2, count: attach?.count ?? 8, people: 2, waitMin: 0, waitWhy: "", waitSource: null, safety: [], settings: [],
      after: [drafts.filter((x) => x.phase === "finish").pop()?.id ?? last].filter(Boolean) as string[],
    });
  }
  if (isBoard && d.board.use === "counter") add({
    id: "install", phase: "final", title: "Set the countertop on the cabinets", parts: "Countertop",
    detail: "Screw it down from below through the cabinets' corner blocks, the screw holes in the blocks slotted front to back so the top can move with the seasons. Leave 1/8 in. at a wall for that movement; seal the cut-out edges round a sink before it goes in.",
    ways: [{ id: "drill", label: "Drill and driver", needs: [{ has: "drill" }], time: 1, skill: "beginner" }],
    setupMin: 20, eachMin: 4, count: Math.max(6, Math.ceil(d.board.lengthIn / 12)), people: 2, waitMin: 0, waitWhy: "", waitSource: null, safety: [], settings: [],
  });
  if (isBoard && d.board.feet) add({
    id: "feet", phase: "final", title: "Fit the rubber feet", parts: "Feet", detail: "Pre-drill and screw a rubber foot near each corner (stainless screws).",
    ways: [{ id: "drill", label: "Drill and driver", needs: [{ has: "drill" }], time: 1, skill: "beginner" }], setupMin: 5, eachMin: 2, count: 4 * qty, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [], settings: [],
  });
  add({
    id: "inspect", phase: "final", title: "Final check", parts: "The piece",
    detail: "Check it stands without rocking, the finish is even, every edge is eased, and nothing rattles. Photograph it for the client.",
    ways: [any("Your eyes and hands")], setupMin: 10, eachMin: 10, count: qty, people: 1, waitMin: 0, waitWhy: "", waitSource: null, safety: [], settings: [],
  });

  // ── Ways, minutes (the skill's pace, and the shop's own factor learned from its finished jobs)
  const pace = SKILL_PACE[skill] * (shop.timeFactor || 1);
  return drafts.map((s) => {
    const choice = chooseWay(shop, s.ways, skill);
    const factor = choice.way?.time ?? s.ways[0]?.time ?? 1;
    const laborMin = Math.round((s.setupMin + s.eachMin * s.count) * factor * pace);
    return { ...s, choice, laborMin, unblock: unblockOptions(choice), after: s.after.filter((id) => id !== s.id && drafts.some((x) => x.id === id)) };
  });
}

/** Ready for production: every step has an `ok` way. */
export function planReady(steps: readonly Step[]): { ready: boolean; blocked: Step[]; confirm: Step[] } {
  const blocked = steps.filter((s) => s.choice.state === "blocked");
  const confirm = steps.filter((s) => s.choice.state === "confirm");
  return { ready: !blocked.length && !confirm.length, blocked, confirm };
}
