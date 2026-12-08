// WOOD STUDIO · THE BUILD GUIDE (2026-11-24). The owner: "in building plans, show kind of a more entertainment how it
// needs to be done, and in the procedure stages that would easy to understand even for the beginner how to make this
// product." The plan's own steps (./operations — the same ones the schedule and the price use), each told for a
// beginner: what to do, why it matters, a tip, the usual mistake, how hard it is, the tools, and a 3D scene of the piece
// at that moment — the parts being worked on lit up, the parts not made yet laid out or ghosted, the boards of a top
// sliding together at the glue-up, an end-grain block being sliced and turned, the top lowered onto its base. Pure.

import type { ProjectPlan } from "./plan";
import type { Step } from "./operations";
import { PHASES } from "./operations";
import type { Model } from "./geometry";
import { subStages, type SubStage } from "./shop";

// ── The 3D scene of a step ───────────────────────────────────────────────────────────────────────────────────────

export type ItemState = "hidden" | "ghost" | "solid" | "active";
/** One part (by its id — every leg is "leg") or panel (by its id — "top", "shelf", "board"): how it is shown, how far
 *  it is pulled out from its place (0 in place … 1 laid out), and how far lifted (inches). */
export type StageItem = { state: ItemState; apart?: number; lift?: number };
export type Stage = {
  items: Record<string, StageItem>;
  /** Every part not listed. */
  rest: StageItem;
  /** Panels drawn board by board (a top before it is cut to shape), and how far apart those boards are (0 glued, 1 apart). */
  split: string[];
  spread: number;
  /** An end-grain board being made: the strip blank, the blank sliced, the slices turned end grain up. */
  endGrain: null | "blank" | "sliced" | "turned";
  /** The epoxy river poured this far (0…1), or not shown as poured. */
  pour: number | null;
  /** Turn slowly: the finished piece. */
  spin: boolean;
  /** Name tags on single pieces (by part id and its number: "leg#0"), for the stages that put the piece together. */
  tags?: Array<{ uid: string; text: string }>;
};

export type GuideStep = {
  id: string;
  n: number;
  phase: Step["phase"];
  phaseLabel: string;
  title: string;
  what: string;
  why: string;
  tip: string;
  mistake: string;
  /** 1 easy · 2 takes care · 3 for the experienced. */
  level: 1 | 2 | 3;
  how: string;
  safety: string[];
  laborMin: number;
  waitMin: number;
  waitWhy: string;
  people: number;
  blocked: boolean;
  stage: Stage;
  /** The step in pictures: its numbered stages, each a workshop scene or the piece going together (./shop). */
  stages: SubStage[];
};

// ── What every step is for, in a beginner's words ────────────────────────────────────────────────────────────────

type Words = { why: string; tip: string; mistake?: string; level?: 1 | 2 | 3 };

const WORDS: Record<string, Words> = {
  check: { why: "Every board is different. Looking first puts the best wood where it shows and the knots and cracks in the waste.", tip: "Chalk an arrow on each part's best face, pointing along the grain — it keeps everything the right way round later.", mistake: "Using wet wood: it shrinks after you build, and the joints open or the top cracks.", level: 1 },
  "slab-flat": { why: "A slab is never flat when it arrives. Flattening both faces gives a top that sits level and does not rock.", tip: "Shim the slab where it rocks before the first pass, so the sled flattens it instead of copying its twist.", mistake: "Taking deep passes: the bit grabs. Many light passes are faster in the end.", level: 2 },
  "slab-cut": { why: "Square ends and straight outer edges make the slabs fit the mould — and the finished top look deliberate.", tip: "Brush the live edge with a stiff brush to find loose bark: anything loose comes off now.", level: 1 },
  "rough-cut": { why: "Wood moves a little as it is cut. Cutting every part a little too big leaves room to make it straight and exact later.", tip: "Crosscut long boards to rough length before ripping them: short pieces are easier and safer to handle.", mistake: "Cutting to the final size now — then there is nothing left to straighten.", level: 1 },
  joint: { why: "A planer copies whatever is under it. One truly flat face and one square edge are what every later cut measures from.", tip: "Scribble pencil across the face: when the jointer has cleaned off every mark, the face is flat.", mistake: "Pressing down on the outfeed end: the board rocks and comes out curved.", level: 1 },
  plane: { why: "Every part of one thickness comes out exactly the same, so the joints line up.", tip: "Flip the board end for end and face for face between passes so both faces are cut evenly.", mistake: "Deep passes tear the grain: take about 1/32 in. at a time.", level: 1 },
  ply: { why: "Plywood stays flat and does not move with the seasons: right for a bottom or a back.", tip: "Cut with the good face up on a table saw (down with a circular or track saw) so the veneer does not chip.", level: 1 },
  lam: { why: "Thick legs from two or three thinner boards are cheaper, easier to find and more stable than one thick plank.", tip: "Put the glue lines on the faces that will face inward — they almost disappear.", mistake: "Clamping too few times: the layers gap between clamps. A clamp every 6–8 in.", level: 1 },
  "lam-square": { why: "The glued blank is rough and a hair out of square; milling it makes four clean, square faces.", tip: "Mark which face you jointed first and keep it against the fence every time.", level: 1 },
  taper: { why: "A taper makes the legs look light without weakening them where it matters — at the joint.", tip: "Set up the tapering jig once and run all four legs on it: they come out identical.", mistake: "Tapering before the joints are cut: the mortise needs a square leg to sit on.", level: 2 },
  "curve-legs": { why: "A curved leg gives the table movement and lightness. One template makes all four legs exactly alike.", tip: "Saw just outside the line, then sand down to it — you can always take more off, never put it back.", mistake: "Cutting the curve before the joints: the mortises need a square leg to sit on.", level: 2 },
  "turn-legs": { why: "Turning makes round legs that taper smoothly — a classic, elegant look.", tip: "Make a story stick: a strip of wood with the leg's key marks (the shoulder, the thinnest point, the foot) to copy onto every leg.", mistake: "Too fast a speed on a square blank: start slow until it is round.", level: 3 },
  "round-corners": { why: "Rounded corners are kind to hands and knees and do not dent or splinter.", tip: "Stop the bit short of the apron joint so the joint stays square and tight.", level: 1 },
  dryfit: { why: "Putting it together without glue shows a problem while it can still be fixed — glue gives you only minutes.", tip: "Set out every clamp, opened to size, in the order you will need them.", mistake: "Skipping it. Glue starts to grab in about 5–10 minutes.", level: 1 },
  "glue-top": { why: "Narrow boards glued side by side make a wide top that stays flat; one wide board would cup.", tip: "Draw a big triangle across the boards in chalk before you glue: it puts them back in the right order in seconds.", mistake: "Over-tightening the clamps squeezes all the glue out. A thin bead of squeeze-out is perfect.", level: 1 },
  "glue-sections": { why: "Sections narrow enough for your planer can each be planed flat — then joined, no wide machine needed.", tip: "Plane all the sections at one last setting so they come out the same thickness.", level: 1 },
  "plane-sections": { why: "Each section planed flat means the last glue lines are the only ones to level.", tip: "Feed the sections in the same direction as the grain to stop tear-out.", level: 1 },
  "flatten-top": { why: "Even a careful glue-up leaves the boards a hair out of line. Flattening makes the top one smooth surface.", tip: "Scribble pencil all over the top — when every mark is gone, it is flat.", mistake: "Rushing it with coarse sandpaper only: it leaves dips. Flatten first, then sand.", level: 2 },
  "size-top": { why: "Cutting to size last means fresh, square, clean edges, after all the handling.", tip: "Clamp a straightedge as a guide and cut with the good face where the saw chips least.", level: 1 },
  "edge-top": { why: "A shaped edge feels good to touch and stops the corners from chipping.", tip: "Do the end grain first, then the long sides — the long pass cleans up any chip at the corners.", level: 1 },
  "fit-bb": { why: "The breadboard ends keep the top flat at its ends; the slotted pegs let the top grow and shrink.", tip: "Glue only the middle few inches — the pegs do the rest.", mistake: "Gluing the whole length: the top cannot move and it cracks.", level: 2 },
  "glue-shelf": { why: "The shelf is a small top: boards glued side by side so it stays flat.", tip: "Same trick as the top — a chalk triangle keeps the boards in order.", level: 1 },
  "size-shelf": { why: "A shelf cut to fit exactly makes the base look built, not added.", tip: "Measure the real opening on the base, not the drawing — then cut a hair over and trim.", level: 1 },
  "wf-cut": { why: "Cutting all three pieces from one long panel makes the grain flow over each corner unbroken, like water over a fall.", tip: "Draw one big V in chalk across the whole panel before cutting: the pieces can never get mixed up.", mistake: "Cutting the 45° with the long point on the wrong face — check it on a scrap first.", level: 2 },
  "glue-wf": { why: "Tape on the outside works as a hinge: the mitres fold up and close tight, the grain lined up.", tip: "Glue a block at 45° on each piece near the corner (with paper between) so the clamps pull straight across the joint.", mistake: "Clamping too hard: the mitre slides out of line. Just enough to close it.", level: 2 },
  "glue-base": { why: "The base is glued in two halves first, so each one can be checked square before the next.", tip: "Measure both diagonals: when they are the same, it is square.", mistake: "Gluing every joint at once — too many to close before the glue sets.", level: 1 },
  "glue-box": { why: "All four corners close together: a band clamp or tape pulls them in evenly.", tip: "Measure the two diagonals — equal means square.", level: 1 },
  splines: { why: "Splines across a mitred corner make it strong and show off the accent wood.", tip: "Glue the splines in a little proud and saw them flush once dry.", level: 2 },
  mould: { why: "The mould holds the epoxy until it sets; sealing the wood stops air bubbling up into the pour.", tip: "Run a bead of silicone along every seam inside the mould — epoxy finds any gap.", mistake: "Skipping the seal coat: bubbles come out of the wood for hours.", level: 2 },
  pour: { why: "Deep epoxy gets hot as it sets. Poured in layers, it stays clear and does not crack.", tip: "Mix slowly, scraping the sides and bottom, for the full time on the label.", mistake: "Pouring thicker than the maker allows: it overheats, cracks or yellows.", level: 2 },
  demould: { why: "Wood and epoxy are flattened together in one go so the river sits exactly level with the slabs.", tip: "A sharp surfacing bit and light passes — epoxy melts and gums under a dull bit.", level: 2 },
  "size-strips": { why: "Strips of exactly equal width make straight glue lines and a crisp pattern.", tip: "Rip every strip at one fence setting before moving the fence.", level: 1 },
  glue1: { why: "The strips become one solid board — or the blank an end-grain board is sliced from.", tip: "Roll the glue on with a small roller: every face covered, nothing pooled.", level: 1 },
  "blank-flat": { why: "Slices cut from a flat blank come out the same thickness and glue up flat.", tip: "Take the blank down evenly on both faces.", level: 1 },
  slice: { why: "Each slice becomes one row of end-grain blocks.", tip: "Set the stop block before the blade, never beside it, and push each slice clear.", mistake: "Trapping a slice between the blade and the fence: it is thrown back.", level: 2 },
  glue2: { why: "Turned end grain up, the slices show their growth rings; flipping every other one end for end makes the pattern.", tip: "Glue end grain twice: a thin first coat soaks in, the second makes the joint.", level: 2 },
  flatten: { why: "A cutting board must sit flat and not rock under a knife.", tip: "Light passes; check with a straightedge both ways and across the corners.", mistake: "Putting an end-grain board through a thickness planer — it can burst apart.", level: 1 },
  size: { why: "Clean, square ends and smooth corners make it look made, not cut.", tip: "Sand the corners round with the board flat on the table so the curve stays square to the face.", level: 1 },
  edge: { why: "A rounded edge is comfortable to lift and will not chip.", tip: "Two light passes on hard wood give a cleaner edge than one deep one.", level: 1 },
  groove: { why: "The groove catches juice before it runs off onto the counter.", tip: "Rout it in two passes against a template or an edge guide; keep the router moving.", level: 2 },
  handles: { why: "Finger grips make a heavy board easy to pick up.", tip: "Test the depth on a scrap of the same thickness first.", level: 1 },
  sand: { why: "Each finer grit removes the scratches of the one before; finish shows every scratch left behind.", tip: "Draw pencil lines over the surface before each grit — when they are gone, move to the next.", mistake: "Skipping a grit: the coarse scratches show through the finish.", level: 1 },
  coat: { why: "The finish protects the wood from water and wear and brings out its colour.", tip: "Thin coats dry harder than thick ones. Wipe the dust off with a damp cloth first.", mistake: "Putting the next coat on too soon: it stays soft and gummy.", level: 1 },
  "fit-shelf": { why: "Screws through slotted holes hold the shelf down and still let it move with the seasons.", tip: "Drill the middle holes round, the outer ones slotted across the grain.", level: 1 },
  attach: { why: "Fixing the top so it can still move stops it cracking as the seasons change.", tip: "Lay the top face down on a blanket and set the base upside down on it.", mistake: "Gluing the top on: it cannot move, so it cracks.", level: 1 },
  feet: { why: "Feet keep the board off a wet counter so it dries evenly and does not warp.", tip: "Stainless screws — they will not stain the wood.", level: 1 },
  install: { why: "A countertop is held so it can still move: tight in the middle, slotted at the ends.", tip: "Seal the underside and any cut-out (round a sink) before it goes in.", level: 1 },
  inspect: { why: "The last look is the client's first.", tip: "Look along every surface under a raking light, and rock the piece on a flat floor.", level: 1 },
};

/** The joints, for a beginner (the joinery steps carry the joint's id; the words go by the kind of joint). */
const JOINT_WORDS: Array<[RegExp, Words]> = [
  [/^Mortise and tenon/, { why: "The tenon fits into the mortise like a key in a lock: the strongest way to join a leg and an apron.", tip: "Cut the mortises first, then fit each tenon to its own mortise — snug by hand, no hammer.", mistake: "A tenon so tight you need a mallet: it splits the leg when glued.", level: 2 }],
  [/^Domino/, { why: "A Domino is a ready-made tenon: the machine cuts matching slots in both pieces, the Domino joins them.", tip: "Mark the centre of every slot on both pieces with one pencil line across the joint.", level: 1 }],
  [/^Dowels/, { why: "Dowels are round pegs glued into matching holes: simple and strong enough for most furniture.", tip: "Mark from one face on every piece so the holes line up.", level: 1 }],
  [/^Pocket screws/, { why: "Angled screws pull the joint tight from the hidden side — fast and good for a beginner.", tip: "A glue block in each corner makes the base much stiffer.", level: 1 }],
  [/buttons|Figure-8|Z-clips|slotted/i, { why: "A solid top grows and shrinks across its width with the seasons; these hold it down and let it move.", tip: "Put the fasteners nearest the middle tight, the outer ones just snug.", mistake: "Screwing the top down solid: it cracks the first dry winter.", level: 1 }],
  [/Mitre|Biscuit/i, { why: "A mitre hides the end grain; the spline, biscuit or Domino makes it strong.", tip: "Test the angle on two scraps: together they must make a perfect square.", level: 2 }],
  [/^Box joints/, { why: "Interlocking fingers give a strong, honest corner.", tip: "Cut a test pair on scrap and adjust the jig until it slides together by hand.", level: 2 }],
  [/^Dovetails/, { why: "The classic corner — the tails lock in one direction and show the maker's hand.", tip: "Saw on the waste side of every line.", level: 3 }],
  [/^Dado/, { why: "The shelf sits in a groove cut across each side: it cannot sag or slip, and it squares the sides.", tip: "Cut the dado a hair narrow and sand the shelf's ends to fit.", level: 1 }],
  [/Breadboard/, { why: "A long tenon across the end of the top, held with pegs: it keeps the top flat.", tip: "Slot the outer peg holes in the tenon so the top can still move.", level: 2 }],
  [/Half lap/, { why: "Each foot is cut halfway so they cross flush.", tip: "Sneak up on the depth until the two pieces are flush.", level: 2 }],
  [/through-tenon|Bed bolts/i, { why: "The trestle's stretcher locks the two ends together — the joint that holds the whole table square.", tip: "Fit it dry and tight before the key or bolts go in.", level: 2 }],
];

function wordsFor(s: Step): Words {
  const key = s.id.startsWith("coat-") ? "coat" : s.id.startsWith("pour-") ? "pour" : s.id;
  const w = WORDS[key];
  if (w) return w;
  if (s.phase === "joinery") return JOINT_WORDS.find(([re]) => re.test(s.title))?.[1] ?? { why: "The joint holds the pieces together for good.", tip: "Cut a test joint in scrap first.", level: 2 };
  return { why: "", tip: "", level: 1 };
}

// ── The scenes ───────────────────────────────────────────────────────────────────────────────────────────────────

/** The keys the 3D draws for this piece, sorted by what they are. */
export function guideKeys(model: Model): { top: string[]; base: string[]; shelf: string[]; board: string[]; box: string[]; bought: string[] } {
  const top: string[] = [];
  const base: string[] = [];
  const shelf: string[] = [];
  const board: string[] = [];
  const box: string[] = [];
  const bought: string[] = [];
  for (const p of model.panels) {
    if (p.id === "shelf") shelf.push(p.id);
    else if (p.id === "board") board.push(p.id);
    else top.push(p.id);
  }
  for (const p of model.parts) {
    if (p.panel || !p.placements.length) continue;
    if (p.id === "wf-top" || p.id === "wf-fall") top.push(p.id);
    else if (p.bought) bought.push(p.id);
    else if (p.role.startsWith("box") || p.role === "lid" || p.role === "divider") box.push(p.id);
    else if (p.role === "shelf-rail") base.push(p.id);
    else base.push(p.id);
  }
  return { top, base, shelf, board, box, bought };
}

const S = (state: StageItem["state"], apart = 0, lift = 0): StageItem => ({ state, apart, lift });

/** One scene per step, made by walking the steps in order (what is glued stays glued, what is cut to shape stays so). */
export function guideFor(plan: ProjectPlan): GuideStep[] {
  const { model, steps, design: d } = plan;
  const k = guideKeys(model);
  const isTable = d.kind === "table";
  const wf = isTable && d.table.base.style === "waterfall";
  const boardsTop = isTable && d.table.top.kind === "boards" && !wf;
  const endGrain = d.kind === "board" && d.board.grain === "end";
  const splitBoard = d.kind === "board" && !endGrain && model.panels.some((p) => p.id === "board" && p.strips.length > 1);
  const hasAttach = steps.some((s) => s.id === "attach" || s.id === "fit-shelf");
  const pours = steps.filter((s) => s.id.startsWith("pour-")).length;
  const lift = isTable ? Math.max(8, d.table.heightIn * 0.45) : 0;
  // the state of the work as it goes
  let topGlued = !boardsTop;
  let topShaped = !boardsTop;
  let shelfGlued = !model.glueUps.some((g) => g.id === "g-shelf");
  let baseGlued = false;
  let attached = false;
  let boardMade = !endGrain && !splitBoard;
  let boardGlued = !splitBoard;
  let poured = 0;
  const every = [...k.top, ...k.base, ...k.shelf, ...k.board, ...k.box];
  const map = (keys: string[], item: StageItem): Record<string, StageItem> => Object.fromEntries(keys.map((x) => [x, item]));
  const partKeys = (ids: string[]): string[] => {
    const out = new Set<string>();
    for (const id of ids) {
      if (id === "top" || id === "wf-panel" || id === "breadboard") k.top.forEach((x) => out.add(x));
      else if (id.startsWith("apron")) ["apron-long", "apron-short"].forEach((x) => out.add(x));
      else if (id.startsWith("box")) k.box.forEach((x) => out.add(x));
      else if (id === "shelf") k.shelf.forEach((x) => out.add(x));
      else if (id.startsWith("strip")) k.board.forEach((x) => out.add(x));
      else out.add(id);
    }
    return [...out].filter((x) => every.includes(x) || k.bought.includes(x));
  };
  const base = (over: Partial<Stage>): Stage => ({
    items: {}, rest: S("solid"),
    split: [...(boardsTop && !topShaped ? ["top"] : []), ...(!shelfGlued ? ["shelf"] : []), ...(splitBoard && !boardMade ? ["board"] : [])],
    spread: 0, endGrain: null, pour: k.top.includes("river") ? (poured ? poured / Math.max(1, pours) : 1) : null, spin: false, ...over,
  });
  /** Everything laid out like lumber on the bench, these lit. */
  const layout = (active: string[]): Stage => base({
    items: { ...map(every, S("solid", 1)), ...map(active, S("active", 1)), ...map(k.bought, S("ghost", 1)), ...(k.top.includes("river") ? { river: S("hidden") } : {}) },
    rest: S("solid", 1), spread: boardsTop || splitBoard ? 1 : 0,
    ...(endGrain ? { endGrain: "blank" as const, spread: 1 } : {}),
  });
  /** These lit, the rest ghosted and pulled apart a little so the work is seen. */
  const focus = (active: string[], apart = 0.55, extra: Partial<Stage> = {}): Stage => base({
    items: { ...map(every, S("ghost", apart)), ...map(k.bought, S("hidden")), ...map(active, S("active", apart)) },
    rest: S("ghost", apart), spread: boardsTop && !topGlued ? 0.4 : 0, ...extra,
  });
  const out: GuideStep[] = [];
  let n = 0;
  for (const s of steps) {
    n++;
    let stage: Stage;
    const id = s.id;
    const phase = s.phase;
    if (id === "check" || id === "rough-cut" || id === "joint" || id === "plane" || id === "ply" || id === "size-strips") {
      stage = layout(d.kind === "board" ? k.board : every.filter((x) => x !== "river"));
      if (endGrain) stage = { ...stage, endGrain: "blank", spread: 1 };
    } else if (id === "slab-flat" || id === "slab-cut") stage = focus(k.top.filter((x) => x.startsWith("slab")), 0.8, { items: { ...focus(k.top.filter((x) => x.startsWith("slab")), 0.8).items, river: S("hidden") } });
    else if (id === "lam" || id === "lam-square") {
      const thick = model.parts.filter((p) => p.lam).map((p) => p.id);
      stage = layout(thick);
      stage = { ...stage, items: { ...stage.items, ...map(every.filter((x) => !thick.includes(x)), S("ghost", 1)), ...map(thick, S("active", 1)) } };
    } else if (phase === "joinery") {
      const j = plan.joints.find((x) => x.id === id);
      const ids = j ? [j.connection.a, j.connection.b] : [];
      const keys = partKeys(ids);
      const edge = j?.connection.kind === "panel-edge";
      stage = focus(keys.length ? keys : every, wf ? 0.45 : 0.55, edge ? { spread: 0.45 } : {});
    } else if (id === "taper" || id === "curve-legs" || id === "turn-legs" || id === "round-corners") stage = focus(["leg"], 0.7);
    else if (id === "dryfit") {
      stage = wf
        ? base({ items: { ...map(k.top, S("active")), ...map(k.shelf, S("ghost", 0.3)) }, rest: S("ghost") })
        : base({ items: { ...map(k.base, S("active")), ...map(k.top, topShaped ? S("ghost", 0, lift) : S("hidden")), ...map(k.shelf, S("hidden")), ...map(k.bought, S("hidden")) }, rest: S("ghost") });
    } else if (id === "glue-top" || id === "glue-sections") {
      topGlued = true;
      stage = base({ items: { ...map(k.top, S("active")), ...map(k.base, S("ghost")), ...map(k.shelf, S("hidden")) }, rest: S("ghost"), spread: 0 });
    } else if (id === "plane-sections" || id === "flatten-top") stage = base({ items: { ...map(k.top, S("active")), ...map(k.base, S("ghost")), ...map(k.shelf, S("hidden")) }, rest: S("ghost"), spread: 0 });
    else if (id === "size-top") {
      topShaped = true;
      stage = base({ items: { ...map(k.top, S("active")), ...map(k.base, S("ghost")), ...map(k.shelf, S("hidden")) }, rest: S("ghost"), split: [] });
    } else if (id === "edge-top" || id === "demould") stage = base({ items: { ...map(k.top, S("active")), ...map(k.base, S("ghost")) }, rest: S("ghost") });
    else if (id === "fit-bb") stage = base({ items: { ...map(k.top.filter((x) => x.startsWith("bb")), S("active")), top: S("solid") }, rest: S("ghost") });
    else if (id === "glue-shelf" || id === "size-shelf") {
      if (id === "glue-shelf") shelfGlued = true;
      stage = base({ items: { ...map(k.shelf, S("active", 0, wf ? 0 : 0)) }, rest: S("ghost", 0.3), split: base({}).split.filter((x) => x !== "shelf" || !shelfGlued), spread: 0 });
    } else if (id === "wf-cut") stage = base({ items: { ...map(k.top, S("active", 0.7)) }, rest: S("ghost", 0.5) });
    else if (id === "glue-wf") stage = base({ items: { ...map(k.top, S("active")), ...map(k.shelf, S("active")) }, rest: S("solid") });
    else if (id === "glue-base") {
      baseGlued = true;
      stage = base({ items: { ...map(k.base, S("active")), ...map(k.top, S("solid", 0, lift)), ...map(k.shelf, S("hidden")), ...map(k.bought, S("hidden")) }, rest: S("solid") });
    } else if (id === "mould") stage = base({ items: { ...map(k.top.filter((x) => x.startsWith("slab")), S("active")), river: S("hidden") }, rest: S("ghost"), pour: 0 });
    else if (id.startsWith("pour-")) {
      poured++;
      stage = base({ items: { river: S("active"), ...map(k.top.filter((x) => x.startsWith("slab")), S("solid")) }, rest: S("ghost"), pour: poured / Math.max(1, pours) });
    } else if (id === "glue-box" || id === "splines") stage = base({ items: { ...map(k.box, S("active")) }, rest: S("solid") });
    else if (id === "glue1") {
      boardGlued = true;
      stage = endGrain ? base({ items: map(k.board, S("active")), endGrain: "blank", spread: 0 }) : base({ items: map(k.board, S("active")), spread: 0 });
      if (!endGrain) boardMade = true;
    } else if (id === "blank-flat") stage = base({ items: map(k.board, S("active")), endGrain: "blank", spread: 0 });
    else if (id === "slice") stage = base({ items: map(k.board, S("active")), endGrain: "sliced" });
    else if (id === "glue2") {
      boardMade = true;
      stage = base({ items: map(k.board, S("active")), endGrain: "turned" });
    } else if (id === "flatten" || id === "size" || id === "edge" || id === "groove" || id === "handles" || id === "install") stage = base({ items: { ...map(k.board, S("active")), feet: S("hidden") }, rest: S("solid"), split: [] });
    else if (id === "feet") stage = base({ items: { feet: S("active"), ...map(k.board, S("solid")) }, rest: S("solid") });
    else if (id === "sand" || id.startsWith("coat-")) {
      // everything made, the top still off its base when it goes on last
      const off = isTable && hasAttach && !attached && !wf;
      stage = base({ items: { ...map(every, S("active")), ...(off ? map(k.top, S("active", 0, lift)) : {}), ...(off && k.shelf.length && !wf ? map(k.shelf, S("active", 0, lift * 0.5)) : {}), ...map(k.bought, S(off ? "ghost" : "solid")), feet: S("hidden") }, rest: S("active"), split: [] });
    } else if (id === "fit-shelf") stage = base({ items: { ...map(k.shelf, S("active")), ...map(k.top, S("solid", 0, lift)), ...map(k.base, S("solid")) }, rest: S("solid"), split: [] });
    else if (id === "attach") {
      attached = true;
      stage = base({ items: { ...map(k.top, S("active")), ...map(k.bought, S("active")) }, rest: S("solid"), split: [] });
    } else if (id === "inspect") stage = base({ items: {}, rest: S("solid"), split: [], spin: true });
    else stage = focus(every, 0.3);
    void baseGlued;
    void boardGlued;
    const w = wordsFor(s);
    const level = (w.level ?? 1) as 1 | 2 | 3;
    const wayLevel = s.choice.way?.skill === "pro" ? 3 : s.choice.way?.skill === "intermediate" ? 2 : 1;
    out.push({
      id, n, phase, phaseLabel: PHASES.find((p) => p.id === phase)?.label ?? phase, title: s.title,
      what: s.detail, why: w.why, tip: w.tip, mistake: w.mistake ?? "", level: Math.max(level, wayLevel) as 1 | 2 | 3,
      how: s.choice.way ? s.choice.way.label : s.choice.words, safety: s.safety, laborMin: s.laborMin, waitMin: s.waitMin, waitWhy: s.waitWhy, people: s.people,
      blocked: s.choice.state === "blocked", stage, stages: subStages(plan, s, stage),
    });
  }
  return out;
}

// ── The words a beginner may not know ────────────────────────────────────────────────────────────────────────────

export const GLOSSARY: Record<string, string> = {
  jointer: "A machine that flattens one face of a board and squares one edge to it — the first step of milling.",
  planer: "A thickness planer: it shaves a board to an even thickness, parallel to the face that rides on its bed.",
  "thickness planer": "A machine that shaves a board to an even thickness, parallel to the face that rides on its bed.",
  tenon: "The tongue on the end of a rail that fits into a mortise.",
  mortise: "A rectangular hole a tenon fits into.",
  apron: "The rail under a table top, between the legs, that holds them square.",
  aprons: "The rails under a table top, between the legs, that hold them square.",
  stretcher: "A rail low between the legs that stiffens the base.",
  stretchers: "Rails low between the legs that stiffen the base.",
  kerf: "The slot a saw blade cuts — about 1/8 in. wide.",
  rip: "A cut along the grain (making a board narrower).",
  crosscut: "A cut across the grain (making a board shorter).",
  dado: "A flat-bottomed groove cut across the grain for a shelf or a divider to sit in.",
  mitre: "A corner where two pieces meet at an angle, usually 45° each, hiding the end grain.",
  mitres: "Corners where two pieces meet at an angle, usually 45° each, hiding the end grain.",
  spline: "A thin strip glued into slots across a joint to strengthen it.",
  splines: "Thin strips glued into slots across a joint to strengthen it.",
  domino: "Festool's floating tenon: a flat wooden key glued into matching slots cut by the Domino joiner.",
  biscuit: "A flat oval wafer glued into slots to line up and strengthen a joint.",
  dowel: "A round wooden peg glued into matching holes.",
  dowels: "Round wooden pegs glued into matching holes.",
  "pocket screws": "Screws driven at an angle from a hidden face, through holes drilled with a pocket-hole jig.",
  breadboard: "A board across the end of a top, joined with a long tenon and pegs, that keeps the top flat.",
  cauls: "Straight boards clamped across a glue-up to keep it flat.",
  caul: "A straight board clamped across a glue-up to keep it flat.",
  "end grain": "The cut end of a board, where the growth rings show — it soaks up glue and finish.",
  "edge grain": "The narrow edge of a board; in a cutting board, the strips stand on edge.",
  "face grain": "The wide face of a board.",
  "squeeze-out": "The thin bead of glue pushed out of a joint when it is clamped — a sign there was enough glue.",
  template: "A full-size pattern (hardboard or MDF) traced or followed to make identical parts.",
  "band saw": "A saw with a thin looping blade — the tool for curves and for resawing thick boards.",
  "spindle sander": "A sanding drum that spins and moves up and down — for smoothing curves to a line.",
  "flush-trim": "A router bit with a bearing that follows a template and cuts the part to match it.",
  "round-over": "A router bit (or an edge) with a rounded, quarter-circle profile.",
  chamfer: "A flat 45° bevel cut on an edge.",
  taper: "A part made gradually thinner toward one end.",
  lathe: "A machine that spins a piece of wood while a hand-held tool cuts it round.",
  calipers: "A measuring tool for diameters — set it to a size and check the turning against it.",
  "random-orbit sander": "A power sander whose pad spins and wobbles, so it leaves no swirl marks.",
  grit: "The coarseness of sandpaper: a lower number is coarser.",
  "moisture meter": "A meter that reads how wet a board is, in percent.",
  "figure-8": "A small steel fastener shaped like an 8 that holds a top and pivots as the top moves.",
  buttons: "Small wooden blocks screwed under the top whose tongues slide in a groove in the apron.",
  "router sled": "Rails and a carriage that carry a router flat across a slab or a top to flatten it.",
  "drum sander": "A machine with a sanding drum that sands a board to an even thickness.",
  "track saw": "A circular saw that runs on a straight rail — clean, straight cuts on big panels.",
  "riving knife": "The steel fin behind a table-saw blade that stops the wood pinching the blade.",
  "push stick": "A stick to push a board past a blade so your hand never comes near it.",
  offcut: "The waste piece left after a cut.",
  blank: "A piece cut or glued up oversize, to be shaped into a part.",
  "glue line": "The joint between two boards glued edge to edge.",
  sabre: "A curved leg whose foot sweeps out, like a sabre's blade.",
  "story stick": "A strip of wood marked with a part's key points, used to copy them onto every part exactly.",
  "dry-fit": "Putting it together without glue, to check every joint closes.",
  "tapering jig": "A sled that holds a leg at an angle to the table-saw fence so the blade cuts a taper.",
};

/** The glossary words a text holds, longest first (for marking them in the guide). */
export function termsIn(text: string): string[] {
  const t = text.toLowerCase();
  return Object.keys(GLOSSARY).sort((a, b) => b.length - a.length).filter((w) => new RegExp(`\\b${w.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")}\\b`).test(t));
}

/** How far the build is after the steps done: labor minutes done ÷ all. */
export function progressOf(guide: readonly GuideStep[], done: ReadonlySet<string>): number {
  const all = guide.reduce((a, s) => a + Math.max(1, s.laborMin), 0);
  const got = guide.filter((s) => done.has(s.id)).reduce((a, s) => a + Math.max(1, s.laborMin), 0);
  return all ? got / all : 0;
}
