// WOOD STUDIO · THE JOINTS (2026-11-20). Every connection the design makes (./geometry — a leg meets an apron, a top
// sits on its base, two boards meet edge to edge, a box's corner) becomes a joint the shop can really cut. The
// joint is picked from the best for the job down, keeping only those this shop's tools can make (./ways) and that
// suit its skill — and the plan says why each one was picked and why the better ones were not.
//
// Sizes follow the trade's rules of thumb, and the studio calls them that: a tenon about a third of its rail's
// thickness, as long as the leg allows up to 1 1/4 in.; a dowel about half the stock's thickness; a Domino the
// cutter nearest a third of the stock. The Kreg pocket-screw lengths are Kreg's own chart (read 2026-11-20). Pure.

import type { WoodDesign } from "./design";
import type { Connection, Model, Part } from "./geometry";
import { chooseWay, type Choice, type Way } from "./ways";
import type { ShopProfile, Skill } from "./machines";
import { listHas, machinesOf } from "./machines";
import { fmtIn, roundTo, snap } from "./units";
import { seasonalMove, slotEachWayIn, climateOf } from "./movement";

export type JointKind =
  | "mortise-tenon" | "domino" | "dowel" | "pocket-screw" | "biscuit"
  | "edge-glue" | "half-lap" | "through-tenon" | "bed-bolt" | "breadboard-tenon"
  | "buttons" | "figure8" | "z-clips" | "slotted-cleat" | "slotted-steel"
  | "miter-spline" | "miter" | "box-joint" | "dovetail" | "rabbet" | "butt"
  | "groove" | "hinges" | "lift-off" | "slide" | "dado";

export const JOINT_LABEL: Record<JointKind, string> = {
  "mortise-tenon": "Mortise and tenon", domino: "Domino (floating tenon)", dowel: "Dowels", "pocket-screw": "Pocket screws", biscuit: "Biscuits",
  "edge-glue": "Edge glue", "half-lap": "Half lap", "through-tenon": "Wedged through-tenon", "bed-bolt": "Bed bolts (knock-down)", "breadboard-tenon": "Breadboard tenon with pegs",
  buttons: "Wood buttons in a groove", figure8: "Figure-8 fasteners", "z-clips": "Z-clips", "slotted-cleat": "Screws in slotted holes", "slotted-steel": "Screws through the steel's slotted holes",
  "miter-spline": "Mitre with splines", miter: "Mitre", "box-joint": "Box joints", dovetail: "Dovetails", rabbet: "Rabbet", butt: "Butt joint, glued and pinned",
  groove: "Groove", hinges: "Hinges", "lift-off": "Lift-off lid", slide: "Sliding lid in grooves", dado: "Dado (housing)",
};

export type Hardware = { name: string; qty: number; note?: string };

export type Joint = {
  id: string;
  connection: Connection;
  kind: JointKind;
  label: string;
  count: number;
  /** In words: "Tenon 1/4 × 3 3/4 in., 1 1/4 in. long". */
  size: string;
  /** Added to each end of the tenoned part's length (a tenon), inches. */
  addEach: number;
  addTo: string | null;
  hardware: Hardware[];
  choice: Choice;
  why: string;
  /** The better joints that were passed over, and why. */
  passed: Array<{ kind: JointKind; why: string }>;
  rule: string | null;
  /** Hours of machining per joint at the intermediate pace (./operations scales it). */
  minutesEach: number;
};

// ── Ways to cut each joint ───────────────────────────────────────────────────────────────────────────────────────

const STRAIGHT: Record<string, string> = { "0.25": "straight-1/4", "0.375": "straight-3/8", "0.5": "straight-1/2" };

function mortiseWays(w: number, deg = 0): Way[] {
  const bit = STRAIGHT[String(w)] ?? "straight-1/4";
  const k = deg ? 1.6 : 1;
  return [
    { id: "mortiser", label: `Hollow-chisel mortiser, ${fmtIn(w)} chisel`, needs: [{ has: "mortiser" }], time: 1 * k, skill: deg ? "pro" : "intermediate" },
    { id: "router-mortise", label: `Plunge router with a ${fmtIn(w)} straight bit and a mortising jig`, needs: [{ has: "router", flag: "plunge" }, { has: "router", item: bit, list: "bits" }, { has: "router", flag: "mortiseJig" }], time: 1.2 * k, skill: deg ? "pro" : "intermediate" },
    { id: "drill-chisel", label: "Drill press to bore it out, chisels to square it", needs: [{ has: "drill_press" }, { has: "chisels" }], time: 2 * k, skill: deg ? "pro" : "intermediate" },
    { id: "hand-drill-chisel", label: `Drill, a guide block and a ${fmtIn(w)} bit to bore it out, chisels to square it`, needs: [{ has: "drill" }, { has: "chisels" }], time: 2.6 * k, skill: deg ? "pro" : "intermediate" },
    { id: "hand-mortise", label: "Mortise chisel by hand", needs: [{ has: "chisels", flag: "mortise" }], time: 3.2 * k, skill: "pro" },
  ];
}

function tenonWays(): Way[] {
  return [
    { id: "ts-dado", label: "Table saw with a dado stack and a crosscut sled", needs: [{ has: "table_saw", flag: "dado" }, { has: "table_saw", flag: "sled" }], time: 1, skill: "intermediate" },
    { id: "ts-jig", label: "Table saw with a tenoning jig", needs: [{ has: "table_saw", flag: "tenonJig" }], time: 1.2, skill: "intermediate" },
    { id: "ts-passes", label: "Table saw, several passes of the blade on a sled", needs: [{ has: "table_saw", flag: "sled" }], time: 1.5, skill: "intermediate" },
    { id: "router-table", label: "Router table with a straight bit", needs: [{ has: "router_table" }, { has: "router", item: "straight-1/2", list: "bits" }], time: 1.3, skill: "intermediate" },
    { id: "bandsaw", label: "Band saw for the cheeks, then a shoulder plane or chisel", needs: [{ has: "band_saw" }, { has: "chisels" }], time: 1.6, skill: "intermediate" },
    { id: "hand-tenon", label: "Tenon saw and chisels", needs: [{ has: "hand_saw", item: "tenon", list: "types" }, { has: "chisels" }], time: 2.6, skill: "pro" },
    { id: "pull-tenon", label: "Japanese pull saw and chisels", needs: [{ has: "hand_saw", item: "pull", list: "types" }, { has: "chisels" }], time: 2.6, skill: "intermediate" },
  ];
}

function joinAll(a: Way[], b: Way[]): Way[] {
  // the joint needs one way for each half: pair them best-first (the mortise way decides the order)
  const out: Way[] = [];
  for (const x of a) for (const y of b) out.push({ id: `${x.id}+${y.id}`, label: `${x.label}; tenons: ${y.label.charAt(0).toLowerCase()}${y.label.slice(1)}`, needs: [...x.needs, ...y.needs], time: (x.time + y.time) / 2, skill: x.skill === "pro" || y.skill === "pro" ? "pro" : x.skill === "intermediate" || y.skill === "intermediate" ? "intermediate" : "beginner" });
  return out;
}

const DOMINO_LEN: Record<string, number> = { "4": 20, "5": 30, "6": 40, "8": 50, "10": 50, "12": 100, "14": 140 };

/** The Domino a joint takes in this stock: the cutter the shop owns nearest a third of the thickness. */
function dominoFor(shop: ShopProfile, memberT: number): { cutter: string; len: number } | null {
  const owned = new Set<string>();
  for (const m of machinesOf(shop, "domino")) for (const c of (Array.isArray(m.specs.cutters) ? m.specs.cutters : []) as string[]) owned.add(c);
  const ideal = (memberT * 25.4) / 3;
  const sizes = ["4", "5", "6", "8", "10", "12", "14"].filter((c) => Number(c) <= ideal + 1.5 && Number(c) <= (memberT * 25.4) / 2.2);
  const pick = sizes.filter((c) => owned.has(c)).pop() ?? sizes.pop() ?? null;
  return pick ? { cutter: pick, len: DOMINO_LEN[pick] } : null;
}

function dominoWays(cutter: string, depthMm: number): Way[] {
  return [{ id: "domino", label: `Domino joiner with the ${cutter} mm cutter`, needs: [{ has: "domino", item: cutter, list: "cutters" }, { has: "domino", field: "depthMm", min: depthMm }], time: 0.45, skill: "beginner" }];
}

const DOWELS = [0.25, 0.3125, 0.375, 0.5];
function dowelFor(memberT: number): number {
  return DOWELS.filter((d) => d <= memberT / 2 + 1e-6).pop() ?? 0.25;
}
const DOWEL_ID: Record<string, string> = { "0.25": "1/4", "0.3125": "5/16", "0.375": "3/8", "0.5": "1/2" };

function dowelWays(size: number): Way[] {
  const id = DOWEL_ID[String(size)] ?? "3/8";
  return [
    { id: "dowel-jig", label: `Dowelling jig, ${id} in. dowels`, needs: [{ has: "dowel_jig", item: id, list: "sizes" }, { has: "drill" }], time: 0.7, skill: "beginner" },
    { id: "dowel-press", label: `Drill press and dowel centres, ${id} in. dowels`, needs: [{ has: "drill_press" }], time: 1.1, skill: "intermediate" },
  ];
}

function pocketWays(t: number): Way[] {
  return [{ id: "pocket", label: "Pocket-hole jig and a drill", needs: [{ has: "pocket_jig", field: "thickMinIn", max: t }, { has: "pocket_jig", field: "thickMaxIn", min: t }, { has: "drill" }], time: 0.35, skill: "beginner" }];
}

/** Kreg's screw chart, by the thickness of the piece the pocket is drilled in (learn.kregtool.com, read 2026-11-20;
 *  the 1 1/8 in. row from the Kreg K4 manual). */
export const KREG_SCREW: ReadonlyArray<[number, string]> = [[0.5, "1"], [0.625, "1"], [0.75, "1 1/4"], [0.875, "1 1/2"], [1, "1 1/2"], [1.125, "1 1/2"], [1.25, "2"], [1.375, "2"], [1.5, "2 1/2"]];

export function kregScrew(t: number): string | null {
  const row = KREG_SCREW.find(([th]) => Math.abs(th - t) < 0.03) ?? KREG_SCREW.filter(([th]) => th <= t + 1e-6).pop();
  return row ? `${row[1]} in.` : null;
}

const edgeWays: Way[] = [
  { id: "jointer", label: "Jointer for the edges", needs: [{ has: "jointer" }], time: 1, skill: "beginner" },
  { id: "ts-rip", label: "A glue-line rip on the table saw", needs: [{ has: "table_saw" }], time: 1, skill: "beginner", note: "Needs a sharp rip blade and a straight first edge." },
  { id: "track", label: "Track saw along a straight rail", needs: [{ has: "track_saw" }], time: 1.3, skill: "beginner" },
  { id: "hand-jointer", label: "Jointer plane", needs: [{ has: "hand_plane", item: "jointer", list: "types" }], time: 2.5, skill: "intermediate" },
  { id: "router-edge", label: "Router and a flush-trim bit along a straightedge", needs: [{ has: "router", item: "flush-trim", list: "bits" }], time: 1.6, skill: "intermediate" },
];

const halfLapWays: Way[] = [
  { id: "ts-dado", label: "Table saw with a dado stack", needs: [{ has: "table_saw", flag: "dado" }], time: 1, skill: "intermediate" },
  { id: "router", label: "Router with a 1/2 in. straight bit and a guide", needs: [{ has: "router", item: "straight-1/2", list: "bits" }], time: 1.3, skill: "intermediate" },
  { id: "hand", label: "Hand saw and chisels", needs: [{ has: "hand_saw" }, { has: "chisels" }], time: 2.4, skill: "intermediate" },
];

const grooveWays: Way[] = [
  { id: "ts", label: "Table saw, two passes of the blade", needs: [{ has: "table_saw" }], time: 1, skill: "beginner" },
  { id: "router-table", label: "Router table with a 1/4 in. straight bit", needs: [{ has: "router_table" }, { has: "router", item: "straight-1/4", list: "bits" }], time: 1.1, skill: "beginner" },
  { id: "slot", label: "Router with a 1/4 in. slot cutter", needs: [{ has: "router", item: "slot-1/4", list: "bits" }], time: 1.2, skill: "beginner" },
];

// ── Choosing ─────────────────────────────────────────────────────────────────────────────────────────────────────

type Candidate = { kind: JointKind; ways: Way[]; size: string; addEach: number; hardware: Hardware[]; rule: string | null; minutesEach: number; minSkill: Skill; why?: string };

const RANK: Record<Skill, number> = { beginner: 0, intermediate: 1, pro: 2 };

function pickBest(shop: ShopProfile, skill: Skill, wanted: JointKind | null, cands: Candidate[]): { cand: Candidate; choice: Choice; passed: Joint["passed"]; why: string } {
  // The shop's own pick stays its pick — when its tools cannot cut it yet the plan says so and names what can.
  const mine = wanted ? cands.find((c) => c.kind === wanted) : undefined;
  if (mine) {
    const choice = chooseWay(shop, mine.ways, "pro");
    if (choice.state !== "blocked") return { cand: mine, choice, passed: [], why: "Your choice." };
    const alt = cands.find((c) => c !== mine && chooseWay(shop, c.ways, skill).state !== "blocked");
    return { cand: mine, choice, passed: [], why: `Your choice — not yet possible with this shop's tools.${alt ? ` ${JOINT_LABEL[alt.kind]} would work.` : ""}` };
  }
  const passed: Joint["passed"] = [];
  for (const c of cands) {
    const choice = chooseWay(shop, c.ways, skill);
    const tooHard = RANK[c.minSkill] > RANK[skill];
    if (choice.state !== "blocked" && !tooHard) {
      const why = passed.length ? `The best joint this shop can cut here.` : c.why ?? "The strongest joint for this connection, and your shop can cut it.";
      return { cand: c, choice, passed, why };
    }
    passed.push({ kind: c.kind, why: tooHard && choice.state !== "blocked" ? `asks for ${c.minSkill === "pro" ? "a professional's" : "more"} experience — switch the skill level to use it` : choice.words });
  }
  // nothing fits: keep the first, blocked, so the plan shows what would unblock it
  const c = cands[0];
  return { cand: c, choice: chooseWay(shop, c.ways, skill), passed: passed.slice(1), why: "No joint for this connection can be cut with this shop's tools yet." };
}

function legApronCands(shop: ShopProfile, c: Connection, legSize: number, angled: boolean): Candidate[] {
  const aT = c.memberT;
  const aH = c.memberW;
  const tenonT = [0.25, 0.375, 0.5].reduce((best, v) => (Math.abs(v - aT / 3) < Math.abs(best - aT / 3) ? v : best), 0.25);
  const tenonL = snap(Math.min(1.25, Math.max(0.625, legSize * 0.45)), 1 / 16);
  const tenonH = roundTo(Math.max(1, aH - 0.75), 4);
  const dom = dominoFor(shop, aT);
  const perEnd = aH >= 3.5 ? 2 : 1;
  const dowel = dowelFor(aT);
  const screw = kregScrew(aT);
  const out: Candidate[] = [
    { kind: "mortise-tenon", ways: joinAll(mortiseWays(tenonT, angled ? 8 : 0), tenonWays()), size: `Tenon ${fmtIn(tenonT)} thick × ${fmtIn(tenonH)} high × ${fmtIn(tenonL)} long, mitred where two meet in the leg`, addEach: tenonL, hardware: [], rule: "Tenon about a third of the apron's thickness, as long as the leg allows up to 1 1/4 in. (a rule of thumb).", minutesEach: angled ? 40 : 25, minSkill: angled ? "pro" : "intermediate", why: "The strongest joint for a leg and apron: long-grain glue faces and a shoulder that resists racking." },
  ];
  if (dom) out.push({ kind: "domino", ways: dominoWays(dom.cutter, dom.len / 2), size: `${perEnd} × Domino ${dom.cutter} × ${dom.len} mm per joint`, addEach: 0, hardware: [{ name: `Domino ${dom.cutter} × ${dom.len} mm`, qty: perEnd * c.count }], rule: "Domino nearest a third of the apron's thickness (a rule of thumb).", minutesEach: angled ? 9 : 6, minSkill: angled ? "intermediate" : "beginner" });
  out.push({ kind: "dowel", ways: dowelWays(dowel), size: `${perEnd} × ${DOWEL_ID[String(dowel)]} in. dowels, 2 in. long, per joint`, addEach: 0, hardware: [{ name: `Dowel ${DOWEL_ID[String(dowel)]} × 2 in.`, qty: perEnd * c.count }], rule: "Dowels about half the apron's thickness (a rule of thumb).", minutesEach: 9, minSkill: "beginner" });
  if (!angled && screw) out.push({ kind: "pocket-screw", ways: pocketWays(aT), size: `${perEnd} pocket screws per joint, ${screw} (Kreg's chart for ${fmtIn(aT)} stock), with a glue block in each corner`, addEach: 0, hardware: [{ name: `Pocket screw ${screw}`, qty: perEnd * c.count, note: "Kreg makes fine-thread screws for hardwood." }], rule: null, minutesEach: 4, minSkill: "beginner" });
  return out;
}

function topAttachCands(d: WoodDesign, shop: ShopProfile, model: Model, c: Connection): Candidate[] {
  const t = d.table;
  const climate = climateOf(shop.setup.climateId);
  const move = d.kind === "table" && t.top.kind !== "river" ? seasonalMove(d.species, t.widthIn, t.top.sawn, climate, shop.setup.shopMcPct) : seasonalMove(d.species, t.widthIn / 2, "flat", climate, shop.setup.shopMcPct);
  const zEdge = t.widthIn / 2 - t.legs.insetIn;
  const slot = move ? slotEachWayIn(move, t.widthIn, zEdge) : null;
  const slotWords = slot !== null ? `leave ${fmtIn(slot)} each way for the top to move` : "leave room for the top to move (its wood is not in the library: allow at least 1/4 in. each way)";
  const longL = c.runIn ?? 0;
  const shortL = Number(c.note ?? "0") || 0;
  const count = c.kind === "steel-top" ? (c.note === "hairpin" || c.note === "plates" ? 16 : 8) : longL ? 2 * Math.max(3, Math.ceil(longL / 8)) + (shortL ? 2 * Math.max(2, Math.ceil(shortL / 8)) : 0) : 6;
  if (c.kind === "steel-top") return [{ kind: "slotted-steel", ways: [{ id: "drill", label: "Drill and driver", needs: [{ has: "drill" }], time: 1, skill: "beginner" }], size: c.note === "hairpin" || c.note === "plates" ? `${count} screws, four through each leg's plate; on the outer holes across the grain, file the plate's holes long or use washers so the top can ${slotWords.replace(/^leave /, "still move: ")}` : `${count} screws with washers through the base's slotted holes; ${slotWords}`, addEach: 0, hardware: [{ name: "Wood screw with washer", qty: count }], rule: null, minutesEach: 2, minSkill: "beginner" }];
  if (c.b === "arm" || c.b === "cleat") return [{ kind: "slotted-cleat", ways: [{ id: "press", label: "Drill press to bore and elongate the holes", needs: [{ has: "drill_press" }], time: 1, skill: "beginner" }, { id: "drill", label: "Drill, then elongate the holes with a round file", needs: [{ has: "drill" }], time: 1.5, skill: "beginner" }], size: `${count} screws: the middle ones in round holes, the outer ones in slotted holes; ${slotWords}`, addEach: 0, hardware: [{ name: "Wood screw with washer", qty: count }], rule: null, minutesEach: 3, minSkill: "beginner" }];
  return [
    { kind: "buttons", ways: grooveWays, size: `${count} wood buttons (from offcuts) in a 1/4 in. groove 1/2 in. below the aprons' top edge; on the long aprons ${slotWords} at the bottom of the groove`, addEach: 0, hardware: [{ name: "Wood screw for the buttons", qty: count }], rule: "A button every 6–8 in. (a rule of thumb).", minutesEach: 4, minSkill: "beginner", why: "Buttons hold the top tight and let it slide in the groove as it moves." },
    { kind: "figure8", ways: [{ id: "press", label: "Drill press with a Forstner bit for the recesses", needs: [{ has: "drill_press" }], time: 1, skill: "beginner" }, { id: "drill", label: "Drill with a Forstner bit", needs: [{ has: "drill" }], time: 1.3, skill: "beginner" }], size: `${count} figure-8 fasteners set in shallow recesses on the aprons' top edge — they pivot as the top moves`, addEach: 0, hardware: [{ name: "Figure-8 fastener", qty: count }, { name: "Wood screw", qty: count * 2 }], rule: null, minutesEach: 3, minSkill: "beginner" },
    { kind: "z-clips", ways: [{ id: "biscuit", label: "Biscuit joiner for the clip slots", needs: [{ has: "biscuit_joiner" }], time: 1, skill: "beginner" }, { id: "ts", label: "Table saw kerf along the apron", needs: [{ has: "table_saw" }], time: 1, skill: "beginner" }], size: `${count} Z-clips in slots near the aprons' top edge`, addEach: 0, hardware: [{ name: "Z-clip", qty: count }, { name: "Wood screw", qty: count }], rule: null, minutesEach: 2, minSkill: "beginner" },
  ];
}

function cornerCands(d: WoodDesign, c: Connection): Candidate[] {
  const t = c.memberT;
  const h = c.memberW;
  const sawMitre: Way[] = [
    { id: "ts-sled", label: "Table saw, blade tilted to 45°, with a sled", needs: [{ has: "table_saw", flag: "sled" }], time: 1, skill: "intermediate" },
    { id: "miter", label: "Mitre saw tilted to 45°", needs: [{ has: "miter_saw", field: "crosscutIn", min: h }], time: 1.2, skill: "beginner" },
  ];
  return [
    { kind: "miter-spline", ways: sawMitre.map((w) => ({ ...w, label: `${w.label}; spline kerfs on the table saw`, needs: [...w.needs, { has: "table_saw" }] })), size: `45° mitres, ${Math.max(2, Math.round(h / 1.5))} splines across each corner`, addEach: 0, hardware: [], rule: "A spline every 1 1/2 in. of height (a rule of thumb).", minutesEach: 14, minSkill: "intermediate", why: "Mitres hide the end grain all round; the splines make them strong and show the accent wood." },
    { kind: "box-joint", ways: [{ id: "ts", label: "Table saw with a dado stack and a box-joint jig", needs: [{ has: "table_saw", flag: "dado" }], time: 1, skill: "intermediate" }, { id: "rt", label: "Router table with a straight bit and a box-joint jig", needs: [{ has: "router_table" }, { has: "router", item: "straight-1/4", list: "bits" }], time: 1.3, skill: "intermediate" }], size: `Fingers ${fmtIn(Math.max(0.25, roundTo(t, 4)))} wide`, addEach: 0, hardware: [], rule: "Fingers about as wide as the stock is thick (a rule of thumb).", minutesEach: 18, minSkill: "intermediate" },
    { kind: "dovetail", ways: [{ id: "jig", label: "Dovetail jig and a router with a 14° bit", needs: [{ has: "dovetail_jig", field: "widthIn", min: h }, { has: "router", item: "dovetail-14", list: "bits" }], time: 1, skill: "intermediate" }, { id: "hand", label: "Dovetail saw and chisels", needs: [{ has: "hand_saw", item: "dovetail", list: "types" }, { has: "chisels" }], time: 3, skill: "pro" }], size: "Through dovetails, tails on the sides", addEach: 0, hardware: [], rule: null, minutesEach: 30, minSkill: "intermediate" },
    { kind: "rabbet", ways: [{ id: "ts", label: "Table saw with a dado stack", needs: [{ has: "table_saw", flag: "dado" }], time: 1, skill: "beginner" }, { id: "router", label: "Router with a rabbet bit", needs: [{ has: "router", item: "rabbet", list: "bits" }], time: 1.1, skill: "beginner" }], size: `Rabbets ${fmtIn(roundTo(t / 2, 4))} deep on the ends of the sides`, addEach: 0, hardware: [{ name: "Brad nail", qty: 16 }], rule: null, minutesEach: 7, minSkill: "beginner" },
    { kind: "butt", ways: [{ id: "drill", label: "Glue, and brads or screws", needs: [{ has: "drill" }], time: 1, skill: "beginner" }], size: "Glued, pinned with brads", addEach: 0, hardware: [{ name: "Brad nail", qty: 16 }], rule: null, minutesEach: 4, minSkill: "beginner", why: d.box.corner === "butt" ? undefined : "The simplest corner — the weakest; the end grain shows." },
  ];
}

function partOf(model: Model, id: string): Part | undefined {
  return model.parts.find((p) => p.id === id);
}

/** Every joint the piece needs, chosen for this shop. */
/** The joints that could make a connection, best first, and the one the design asks for (null = the studio picks). */
function candidatesFor(d: WoodDesign, model: Model, shop: ShopProfile, c: Connection): { cands: Candidate[]; wanted: JointKind | null } {
  let cands: Candidate[] = [];
  let wanted: JointKind | null = null;
  switch (c.kind) {
    case "leg-apron":
    case "splayed-leg":
    case "leg-stretcher":
    case "stretcher-stretcher":
    case "post-foot":
    case "post-arm":
    case "column-foot":
    case "column-cleat": {
      const leg = partOf(model, c.a);
      const into = c.kind === "post-foot" || c.kind === "post-arm" || c.kind === "column-foot" || c.kind === "column-cleat" ? Math.max(c.memberT, 2.5) : leg?.t ?? 2;
      cands = legApronCands(shop, c, into, c.kind === "splayed-leg");
      if (c.kind === "leg-apron" || c.kind === "splayed-leg") wanted = d.table.joints.leg === "auto" ? null : (d.table.joints.leg as JointKind);
      if (c.kind === "column-cleat" || c.kind === "column-foot") cands = cands.filter((x) => x.kind !== "pocket-screw");
      break;
    }
    case "trestle-beam": {
      const bolt: Candidate = { kind: "bed-bolt", ways: [{ id: "press", label: "Drill press for the bolt holes, a Forstner bit for the nut recesses", needs: [{ has: "drill_press" }], time: 1, skill: "beginner" }, { id: "drill", label: "Drill with a guide block", needs: [{ has: "drill" }], time: 1.4, skill: "beginner" }], size: "2 bed bolts and barrel nuts at each end, the stretcher housed 1/2 in. into the posts", addEach: 0.5, hardware: [{ name: "Bed bolt with barrel nut", qty: 4 }], rule: null, minutesEach: 25, minSkill: "beginner" };
      const post = d.table.trestle.thickIn;
      const through: Candidate = { kind: "through-tenon", ways: joinAll([{ id: "press-chisel", label: "Through-mortise bored on the drill press and squared with chisels", needs: [{ has: "drill_press" }, { has: "chisels" }], time: 1, skill: "intermediate" }, { id: "mortiser", label: "Mortiser from both faces", needs: [{ has: "mortiser" }], time: 0.8, skill: "intermediate" }], tenonWays()), size: `Tenon through the ${fmtIn(post)} post, 2 in. proud, with a tapered key`, addEach: post + 2, hardware: [], rule: null, minutesEach: 70, minSkill: "intermediate", why: "The classic trestle joint: tight, and it comes apart by knocking the key out." };
      cands = c.note === "bolted" ? [bolt, through] : [through, bolt];
      break;
    }
    case "feet-lap":
      cands = [{ kind: "half-lap", ways: halfLapWays, size: "The two feet halved where they cross", addEach: 0, hardware: [], rule: null, minutesEach: 30, minSkill: "intermediate" }];
      break;
    case "panel-edge": {
      const p = d.table.joints.panel;
      const align = p === "domino" || p === "biscuit" || p === "dowel" ? p : null;
      const base: Candidate = { kind: "edge-glue", ways: edgeWays, size: `${c.count} glue line${c.count === 1 ? "" : "s"}, ${fmtIn(c.runIn ?? 0)} long`, addEach: 0, hardware: [], rule: "A good edge joint is stronger than the wood itself; Dominos or biscuits only help line the boards up.", minutesEach: 6, minSkill: "beginner" };
      cands = [base];
      if (align === "domino") {
        const dom = dominoFor(shop, c.memberT);
        if (dom) cands = [{ ...base, kind: "domino", ways: dominoWays(dom.cutter, dom.len / 2).map((w) => ({ ...w, needs: [...w.needs], label: `${w.label}, to line up the boards` })), size: `${base.size}, with a Domino every 12 in. to line them up`, hardware: [{ name: `Domino ${dom.cutter} × ${dom.len} mm`, qty: c.count * Math.max(2, Math.floor((c.runIn ?? 24) / 12)) }], minutesEach: 9 }, base];
      } else if (align === "biscuit") {
        cands = [{ ...base, kind: "biscuit", ways: [{ id: "biscuit", label: "Biscuit joiner, #20 biscuits", needs: [{ has: "biscuit_joiner" }], time: 1, skill: "beginner" }], size: `${base.size}, a #20 biscuit every 10 in.`, hardware: [{ name: "Biscuit #20", qty: c.count * Math.max(2, Math.floor((c.runIn ?? 24) / 10)) }], minutesEach: 9 }, base];
      }
      wanted = align ?? null;
      break;
    }
    case "breadboard":
      cands = [{ kind: "breadboard-tenon", ways: [{ id: "router", label: "Router with a 1/2 in. straight bit for the long tenon; mortises with a plunge router", needs: [{ has: "router", item: "straight-1/2", list: "bits" }, { has: "router", flag: "plunge" }], time: 1, skill: "intermediate" }, { id: "ts", label: "Table saw dado stack for the tenon; mortises on the drill press and chisels", needs: [{ has: "table_saw", flag: "dado" }, { has: "drill_press" }, { has: "chisels" }], time: 1.3, skill: "intermediate" }], size: `A tenon 3/8 in. thick and 1 1/2 in. long across each end, three pegs; the outer peg holes slotted`, addEach: 1.5, hardware: [{ name: "Peg (3/8 in. dowel)", qty: 6 }], rule: null, minutesEach: 120, minSkill: "intermediate" }];
      break;
    case "top-base":
    case "steel-top":
      cands = topAttachCands(d, shop, model, c);
      wanted = d.table.joints.top === "auto" ? null : (d.table.joints.top as JointKind);
      break;
    case "box-corner":
      cands = cornerCands(d, c);
      wanted = d.box.corner === "auto" ? null : (d.box.corner as JointKind);
      break;
    case "box-bottom":
      cands = [{ kind: "groove", ways: grooveWays, size: `A groove ${fmtIn(d.box.bottomIn)} wide, ${fmtIn(roundTo(c.memberT / 2, 4))} deep, 1/4 in. up from the bottom edge`, addEach: 0, hardware: [], rule: null, minutesEach: 8, minSkill: "beginner" }];
      break;
    case "box-lid":
      if (c.note === "hinged") cands = [{ kind: "hinges", ways: [{ id: "router", label: "Router for the hinge mortises", needs: [{ has: "router" }], time: 1, skill: "intermediate" }, { id: "chisel", label: "Chisels for the hinge mortises", needs: [{ has: "chisels" }], time: 1.6, skill: "intermediate" }], size: "2 butt hinges let in flush", addEach: 0, hardware: [{ name: "Butt hinge (pair)", qty: 1 }], rule: null, minutesEach: 25, minSkill: "intermediate" }];
      else if (c.note === "sliding") cands = [{ kind: "slide", ways: grooveWays, size: "Grooves near the top of the sides; the lid's edges rabbeted to slide in them", addEach: 0, hardware: [], rule: null, minutesEach: 15, minSkill: "beginner" }];
      else cands = [{ kind: "lift-off", ways: [{ id: "any", label: "Lid with a glued-on lip that keeps it in place", needs: [{ has: "table_saw" }], time: 1, skill: "beginner" }, { id: "hand", label: "Lid with a lip, cut with a hand saw", needs: [{ has: "hand_saw" }], time: 1.5, skill: "beginner" }], size: "A lip under the lid sits inside the box", addEach: 0, hardware: [], rule: null, minutesEach: 12, minSkill: "beginner" }];
      break;
    case "box-divider":
      cands = [{ kind: "groove", ways: grooveWays, size: "Dividers in shallow dados across the sides", addEach: 0, hardware: [], rule: null, minutesEach: 6, minSkill: "beginner" }];
      break;
    case "shelf-rail": {
      // the shelf moves across its width like the top: screws from below, the outer ones in slotted holes
      const n = 2 * Math.max(3, Math.ceil((c.runIn ?? 24) / 10));
      cands = [{ kind: "slotted-cleat", ways: [{ id: "press", label: "Drill press to bore and elongate the holes in the rails", needs: [{ has: "drill_press" }], time: 1, skill: "beginner" }, { id: "drill", label: "Drill, then elongate the holes with a round file", needs: [{ has: "drill" }], time: 1.4, skill: "beginner" }], size: `${n} screws up through the rails into the shelf: the middle ones in round holes, the outer ones in slotted holes so the shelf can move`, addEach: 0, hardware: [{ name: "Wood screw with washer", qty: n }], rule: null, minutesEach: 3, minSkill: "beginner" }];
      break;
    }
    case "shelf-dado": {
      const depth = roundTo(c.memberT / 2, 4);
      cands = [{ kind: "dado", ways: [
        { id: "router", label: "Router with a straight bit against a clamped straightedge, two passes", needs: [{ has: "router", item: "straight-1/2", list: "bits" }], time: 1, skill: "beginner" },
        { id: "ts-dado", label: "Table saw with a dado stack and a sled", needs: [{ has: "table_saw", flag: "dado" }, { has: "table_saw", flag: "sled" }], time: 1, skill: "intermediate" },
        { id: "hand", label: "Saw the walls with a guide block, clear between with chisels", needs: [{ has: "hand_saw" }, { has: "chisels" }], time: 2.6, skill: "intermediate" },
      ], size: `A dado across each side, ${fmtIn(c.memberT)} wide and ${fmtIn(depth)} deep, the shelf glued in (its width moves with the sides', so glue holds)`, addEach: 0, hardware: [], rule: "A dado about a third to a half of the side's thickness deep (a rule of thumb).", minutesEach: 20, minSkill: "beginner" }];
      break;
    }
    case "waterfall-mitre": {
      const dom = dominoFor(shop, c.memberT);
      const per = Math.max(3, Math.round(c.memberW / 6));
      const mitre: Way[] = [
        { id: "track", label: "Track saw tilted to 45°", needs: [{ has: "track_saw" }], time: 1, skill: "intermediate" },
        { id: "circ", label: "Circular saw tilted to 45° along a clamped straightedge", needs: [{ has: "circular_saw" }], time: 1.4, skill: "intermediate" },
      ];
      cands = [];
      if (dom) cands.push({ kind: "domino", ways: dominoWays(dom.cutter, dom.len / 2), size: `45° mitres; ${per} Dominos ${dom.cutter} × ${dom.len} mm across each corner to line it up and hold it`, addEach: 0, hardware: [{ name: `Domino ${dom.cutter} × ${dom.len} mm`, qty: per * 2 }], rule: "A Domino every 6 in. across the mitre (a rule of thumb).", minutesEach: 25, minSkill: "intermediate", why: "Dominos line the mitre up and add the strength glue alone does not give a mitre." });
      cands.push({ kind: "miter-spline", ways: [{ id: "ts", label: "Table saw, a kerf along each mitre face", needs: [{ has: "table_saw" }], time: 1, skill: "intermediate" }, { id: "router", label: "Router with a slot cutter along each mitre face", needs: [{ has: "router", item: "slot-1/4", list: "bits" }], time: 1.2, skill: "intermediate" }], size: "45° mitres with a hidden spline: a groove along each mitre face, a plywood spline glued in", addEach: 0, hardware: [], rule: null, minutesEach: 30, minSkill: "intermediate" });
      cands.push({ kind: "biscuit", ways: [{ id: "biscuit", label: "Biscuit joiner set to 45°", needs: [{ has: "biscuit_joiner" }], time: 1, skill: "beginner" }], size: `45° mitres; ${per} #20 biscuits across each corner`, addEach: 0, hardware: [{ name: "Biscuit #20", qty: per * 2 }], rule: null, minutesEach: 18, minSkill: "beginner" });
      cands.push({ kind: "miter", ways: mitre, size: "45° mitres glued, taped on the outside, clamped with angled cauls", addEach: 0, hardware: [], rule: null, minutesEach: 15, minSkill: "intermediate", why: "Glue alone on a mitre is the weakest corner: keep it for small, light tables." });
      wanted = d.table.joints.mitre === "auto" ? null : (d.table.joints.mitre as JointKind);
      break;
    }
  }
  return { cands, wanted };
}

export function chooseJoints(d: WoodDesign, model: Model, shop: ShopProfile): Joint[] {
  const out: Joint[] = [];
  const skill = shop.skill;
  for (const c of model.connections) {
    const { cands, wanted } = candidatesFor(d, model, shop, c);
    if (!cands.length) continue;
    const { cand, choice, passed, why } = pickBest(shop, skill, wanted, cands);
    out.push({
      id: `j-${c.id}`,
      connection: c,
      kind: cand.kind,
      label: JOINT_LABEL[cand.kind],
      count: c.kind === "top-base" || c.kind === "steel-top" ? cand.hardware[0]?.qty ?? c.count : c.count,
      size: cand.size,
      addEach: cand.addEach,
      addTo: cand.addEach ? (c.kind === "breadboard" ? "top" : c.kind === "trestle-beam" ? "beam" : c.b) : null,
      hardware: cand.hardware,
      choice,
      why,
      passed,
      rule: cand.rule,
      minutesEach: cand.minutesEach,
    });
  }
  // the long aprons carry the tenons: so do the short ones (the connection names the long one; both get the joint)
  for (const j of out) if ((j.connection.kind === "leg-apron" || j.connection.kind === "splayed-leg") && j.addEach) j.addTo = "apron-long,apron-short";
  for (const j of out) if (j.connection.kind === "leg-stretcher" && j.addEach) j.addTo = j.connection.b;
  for (const j of out) if ((j.connection.kind === "post-foot" || j.connection.kind === "post-arm") && j.addEach) j.addTo = "post";
  for (const j of out) if (j.connection.kind === "column-foot" || j.connection.kind === "column-cleat") j.addTo = j.addEach ? "column" : null;
  for (const j of out) if (j.connection.kind === "stretcher-stretcher" && j.addEach) j.addTo = j.connection.a;
  return out;
}

/** Each part's length as cut: its finished length plus the tenons it carries. */
export function cutLengthsWithJoints(model: Model, joints: readonly Joint[]): Map<string, number> {
  const add = new Map<string, number>();
  for (const j of joints) {
    if (!j.addTo || !j.addEach) continue;
    for (const id of j.addTo.split(",")) {
      // a post or column carries one tenon at each of its two joints (one joint each end); the rest at both ends
      const per = id === "post" || id === "column" ? j.addEach : 2 * j.addEach;
      add.set(id, (add.get(id) ?? 0) + per);
    }
  }
  const out = new Map<string, number>();
  for (const p of model.parts) out.set(p.id, roundTo(p.l + (add.get(p.id) ?? 0), 4));
  return out;
}

/** The hardware the joints need, added up. */
export function jointHardware(joints: readonly Joint[]): Hardware[] {
  const by = new Map<string, Hardware>();
  for (const j of joints) for (const h of j.hardware) {
    const k = h.name;
    const now = by.get(k);
    by.set(k, now ? { ...now, qty: now.qty + h.qty } : { ...h });
  }
  return [...by.values()];
}

/** The router bit an edge profile needs, or null when none (square, or an eased edge sanded). */
export function edgeBit(edge: string, thick: number): { bit: string | null; words: string } {
  if (edge === "roundover") {
    const r = thick >= 1.25 ? "roundover-3/8" : "roundover-1/4";
    return { bit: r, words: r === "roundover-3/8" ? "a 3/8 in. round-over bit" : "a 1/4 in. round-over bit" };
  }
  if (edge === "chamfer") return { bit: "chamfer-45", words: "a 45° chamfer bit" };
  if (edge === "eased") return { bit: null, words: "sandpaper or a block plane" };
  if (edge === "underbevel") return { bit: "chamfer-45", words: "a chamfer bit, or a block plane, under the edge" };
  return { bit: null, words: "" };
}

/** Does the shop list this bit? (for words outside the plan) */
export function hasBit(shop: ShopProfile, bit: string): boolean {
  return !!listHas(shop, "router", "bits", bit);
}

// ── Choosing a connection by eye (2026-11-24) ────────────────────────────────────────────────────────────────────
// The owner: "you need to show the connections, and I can choose which connections I want to go. Go deep into that."

/** What a woodworker weighs when choosing a joint — the trade's common judgement, in a few words; not a test result. */
export type JointInfo = { strength: 1 | 2 | 3 | 4 | 5; shows: "hidden" | "shows" | "hardware"; plain: string };

export const JOINT_INFO: Record<JointKind, JointInfo> = {
  "mortise-tenon": { strength: 5, shows: "hidden", plain: "A tongue on the rail glued into a slot in the leg. The strongest and the longest to cut." },
  domino: { strength: 4, shows: "hidden", plain: "A loose tenon in matching slots. Nearly as strong, many times faster — with the machine." },
  dowel: { strength: 3, shows: "hidden", plain: "Round pegs in drilled holes. Strong enough for most furniture; the drilling has to be accurate." },
  "pocket-screw": { strength: 2, shows: "hidden", plain: "Angled screws from the inside face. The quickest and the easiest; the weakest against racking." },
  biscuit: { strength: 2, shows: "hidden", plain: "Thin wafers in slots: they line the pieces up more than they hold them." },
  "edge-glue": { strength: 5, shows: "hidden", plain: "Glue alone on two jointed edges: stronger than the wood beside it." },
  "half-lap": { strength: 4, shows: "shows", plain: "Each piece cut halfway so they cross flush." },
  "through-tenon": { strength: 5, shows: "shows", plain: "The tenon goes right through and is locked with a key: strong, handsome, and it comes apart." },
  "bed-bolt": { strength: 4, shows: "hardware", plain: "Long bolts and barrel nuts: quick to make, and the table comes apart to move." },
  "breadboard-tenon": { strength: 4, shows: "shows", plain: "A long tenon across the end of the top, pegged: keeps the top flat and lets it move." },
  buttons: { strength: 4, shows: "hidden", plain: "Wood buttons in a groove. Made from offcuts; the top moves freely." },
  figure8: { strength: 3, shows: "hardware", plain: "Steel figure-8s in shallow recesses. Quick; they pivot as the top moves." },
  "z-clips": { strength: 3, shows: "hardware", plain: "Steel clips hooked in a saw kerf. The fastest to fit." },
  "slotted-cleat": { strength: 4, shows: "hidden", plain: "Screws through slotted holes: tight in the middle, free at the edges." },
  "slotted-steel": { strength: 4, shows: "hardware", plain: "Screws through the steel base's own slotted holes." },
  "miter-spline": { strength: 3, shows: "shows", plain: "A mitre strengthened with a spline. No end grain shows." },
  miter: { strength: 1, shows: "hidden", plain: "A glued mitre alone: the cleanest look, the weakest corner." },
  "box-joint": { strength: 4, shows: "shows", plain: "Interlocking square fingers: strong, honest, cut on a jig." },
  dovetail: { strength: 5, shows: "shows", plain: "Interlocking tails and pins: the strongest corner, and the showpiece." },
  rabbet: { strength: 2, shows: "shows", plain: "A step cut in one piece for the other to sit in, glued and pinned." },
  butt: { strength: 1, shows: "shows", plain: "One piece glued and pinned to the other's end. The simplest and the weakest." },
  groove: { strength: 3, shows: "hidden", plain: "A groove the other piece sits in." },
  hinges: { strength: 3, shows: "hardware", plain: "Butt hinges let in flush." },
  "lift-off": { strength: 3, shows: "hidden", plain: "A lip under the lid keeps it in place." },
  slide: { strength: 3, shows: "hidden", plain: "The lid slides in grooves." },
  dado: { strength: 4, shows: "hidden", plain: "A groove across the side that the shelf is glued into: it cannot sag or slip." },
};

export type JointOption = {
  kind: JointKind;
  label: string;
  size: string;
  info: JointInfo;
  /** Can this shop cut it: the way it would, or what it lacks. */
  choice: Choice;
  minutesEach: number;
  minSkill: Skill;
  hardware: Hardware[];
  rule: string | null;
  why: string;
  /** The joint the plan uses now. */
  used: boolean;
};

export type JointSlot = {
  /** Which choice of the design this is. */
  id: "leg" | "top" | "panel" | "mitre" | "beam" | "corner";
  title: string;
  connection: Connection;
  count: number;
  /** The design leaves it to the studio ("best for my shop"). */
  auto: boolean;
  options: JointOption[];
};

const SLOT_OF: Partial<Record<Connection["kind"], JointSlot["id"]>> = { "leg-apron": "leg", "splayed-leg": "leg", "top-base": "top", "panel-edge": "panel", "waterfall-mitre": "mitre", "trestle-beam": "beam", "box-corner": "corner" };
const SLOT_TITLE: Record<JointSlot["id"], string> = { leg: "Legs to aprons", top: "Top to base", panel: "Boards edge to edge", mitre: "The waterfall's corners", beam: "Stretcher to the trestle posts", corner: "The box's corners" };

/** Every connection of the piece whose joint can be chosen, with every joint that could make it. */
export function jointMenu(d: WoodDesign, model: Model, shop: ShopProfile, joints: readonly Joint[]): JointSlot[] {
  const out: JointSlot[] = [];
  for (const c of model.connections) {
    const id = SLOT_OF[c.kind];
    if (!id || out.some((x) => x.id === id)) continue;
    if (id === "panel" && d.kind !== "table") continue;
    let { cands } = candidatesFor(d, model, shop, c);
    if (id === "panel") {
      // the helpers are offered beside glue alone, whatever the design holds now
      const withHelper = (h: "domino" | "biscuit") => candidatesFor({ ...d, table: { ...d.table, joints: { ...d.table.joints, panel: h } } }, model, shop, c).cands.find((x) => x.kind === h);
      const glue = candidatesFor({ ...d, table: { ...d.table, joints: { ...d.table.joints, panel: "auto" } } }, model, shop, c).cands;
      cands = [...glue, ...(["domino", "biscuit"] as const).map(withHelper).filter((x): x is Candidate => !!x)];
    }
    if (!cands.length) continue;
    const used = joints.find((j) => j.connection.id === c.id);
    const auto = id === "leg" ? d.table.joints.leg === "auto" : id === "top" ? d.table.joints.top === "auto" : id === "panel" ? d.table.joints.panel === "auto" || d.table.joints.panel === "glue" : id === "mitre" ? d.table.joints.mitre === "auto" : id === "corner" ? d.box.corner === "auto" : false;
    out.push({
      id, title: SLOT_TITLE[id], connection: c, count: used?.count ?? c.count, auto,
      options: cands.map((x) => ({ kind: x.kind, label: JOINT_LABEL[x.kind], size: x.size, info: JOINT_INFO[x.kind], choice: chooseWay(shop, x.ways, "pro"), minutesEach: x.minutesEach, minSkill: x.minSkill, hardware: x.hardware, rule: x.rule, why: x.why ?? "", used: used?.kind === x.kind })),
    });
  }
  return out;
}

/** Writes a chosen joint into the design ("auto" hands the choice back to the studio). */
export function setJoint(d: WoodDesign, slot: JointSlot["id"], kind: JointKind | "auto"): void {
  if (slot === "leg") d.table.joints.leg = kind === "auto" || kind === "mortise-tenon" || kind === "domino" || kind === "dowel" || kind === "pocket-screw" ? kind : "auto";
  else if (slot === "top") d.table.joints.top = kind === "auto" || kind === "buttons" || kind === "figure8" || kind === "z-clips" || kind === "slotted-cleat" ? kind : "auto";
  else if (slot === "panel") d.table.joints.panel = kind === "domino" || kind === "biscuit" ? kind : "auto";
  else if (slot === "mitre") d.table.joints.mitre = kind === "auto" || kind === "domino" || kind === "miter-spline" || kind === "biscuit" || kind === "miter" ? kind : "auto";
  else if (slot === "beam") d.table.trestle.knockDown = kind === "bed-bolt";
  else if (slot === "corner") d.box.corner = kind === "auto" || kind === "miter-spline" || kind === "miter" || kind === "box-joint" || kind === "dovetail" || kind === "rabbet" || kind === "butt" ? kind : "auto";
}
