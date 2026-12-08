// WOOD STUDIO · FROM WHAT WAS SAID OR SHOWN TO A DESIGN (2026-11-24). The owner: "when you start the project, describe
// what kind of a coffee table or a dining table you want … say or write the design … and it would listen to it, like
// curved or radius legs … also I can upload any picture, dining table or butcher block, and you would copy it and
// show how to build it."
//
// Two things live here, both pure (the browser and the server load them):
//   · THE READING: what the AI returns for words or a photo (lib/wood/aiServer, schema in ./readingSchema) — every
//     field filled, "unknown" or 0 where it could not tell — and how it becomes a brief (./brief), merged with the
//     plain-words reader so the person's own numbers always win and a number the person never said is never kept
//     (a photo's sizes are kept as ESTIMATES, shown to confirm, never as said).
//   · THE DESIGN AS DESCRIBED: one brief → one design, every feature that was asked for put in (the curved legs, the
//     shelf, the end grain…). The studio's engines then work out everything else from it, as for any design.

import { BOARD_USE_LABEL, cleanDesign, defaultBoard, newDesign, USE_SIZES, type BoardUse, type TableUse, type WoodDesign } from "./design";
import { numbersIn, readBrief, sizeForSeats, woodIdOf, type Brief } from "./brief";
import { FINISHES } from "./consumables";
import { snap } from "./units";

// ── The reading's words ──────────────────────────────────────────────────────────────────────────────────────────

export const WR_SUBJECTS = ["table", "cutting-board", "butcher-block", "countertop", "box", "not-furniture"] as const;
export const WR_USES = ["dining", "kitchen", "coffee", "desk", "console", "side", "bench", "unknown"] as const;
export const WR_TOPS = ["boards", "slab", "river", "unknown"] as const;
export const WR_SHAPES = ["rect", "rounded", "oval", "round", "unknown"] as const;
export const WR_EDGES = ["square", "eased", "roundover", "chamfer", "underbevel", "unknown"] as const;
export const WR_BASES = ["legs", "trestle", "pedestal", "metal-u", "metal-x", "metal-spider", "metal-hourglass", "hairpin", "waterfall", "unknown"] as const;
export const WR_LEGS = ["straight", "tapered", "splayed", "curved", "round", "unknown"] as const;
export const WR_AMOUNT = ["none", "slight", "medium", "strong", "unknown"] as const;
export const WR_CURVE_TO = ["ends", "sides", "corners", "unknown"] as const;
export const WR_YES_NO = ["yes", "no", "unknown"] as const;
export const WR_STRETCHERS = ["none", "h", "box", "unknown"] as const;
export const WR_GRAINS = ["edge", "end", "face", "unknown"] as const;
export const WR_PATTERNS = ["stripes", "checker", "brick", "solid", "random", "unknown"] as const;
export const WR_FINISHES = ["oil", "poly", "hardwax", "food-safe-oil", "unknown"] as const;
export const WR_SHEENS = ["matte", "satin", "gloss", "unknown"] as const;
export const WR_STEELS = ["black", "raw", "bronze", "unknown"] as const;

type One<T extends readonly string[]> = T[number];

/** What the AI read off the words or the photo. Every field is there; "unknown", 0 or "" where it could not tell. */
export type WoodReading = {
  subject: { kind: One<typeof WR_SUBJECTS>; confidence: number; reason: string };
  summary: string;
  use: One<typeof WR_USES>;
  seats: number;
  /** stated*: written in the words; est*: judged from the photo's proportions. Inches; 0 = not known. */
  size: { statedLengthIn: number; statedWidthIn: number; statedHeightIn: number; statedThickIn: number; estLengthIn: number; estWidthIn: number; estHeightIn: number; estThickIn: number };
  top: { kind: One<typeof WR_TOPS>; shape: One<typeof WR_SHAPES>; edge: One<typeof WR_EDGES>; breadboard: One<typeof WR_YES_NO> };
  base: {
    style: One<typeof WR_BASES>; legs: One<typeof WR_LEGS>; legsRounded: One<typeof WR_YES_NO>; curve: One<typeof WR_AMOUNT>; curveTo: One<typeof WR_CURVE_TO>;
    taper: One<typeof WR_AMOUNT>; aprons: One<typeof WR_YES_NO>; stretcher: One<typeof WR_STRETCHERS>; shelf: One<typeof WR_YES_NO>;
    /** The legs' thickness at the top as a share of the table's height (a photo's proportion), 0 = not known. */
    legThickShare: number;
  };
  woods: { main: string; accent: string; base: string; look: string };
  board: { grain: One<typeof WR_GRAINS>; pattern: One<typeof WR_PATTERNS>; woods: string[]; stripIn: number; juiceGroove: One<typeof WR_YES_NO>; handles: One<typeof WR_YES_NO>; feet: One<typeof WR_YES_NO> };
  finish: { kind: One<typeof WR_FINISHES>; sheen: One<typeof WR_SHEENS> };
  steel: One<typeof WR_STEELS>;
  riverHex: string;
  money: { sellPrice: number; laborRate: number };
  /** Asked for or seen, but not something the studio draws yet (a drawer, carving, a glass top). */
  cannot: string[];
  /** What it had to guess. */
  assumed: string[];
};

const inList = <T extends readonly string[]>(list: T, v: unknown, d: T[number]): T[number] => (typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T[number]) : d);
const n0 = (v: unknown, hi = 1000): number => (typeof v === "number" && Number.isFinite(v) && v > 0 && v <= hi ? v : 0);
const str = (v: unknown, max = 300): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const strs = (v: unknown, n = 12, max = 120): string[] => (Array.isArray(v) ? v.map((x) => str(x, max)).filter(Boolean).slice(0, n) : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** A reading as it came back, read field by field: anything off the lists becomes "unknown", never an error. */
export function parseReading(raw: unknown): WoodReading | null {
  if (!raw || typeof raw !== "object") return null;
  const o = obj(raw);
  const sub = obj(o.subject);
  const size = obj(o.size);
  const top = obj(o.top);
  const base = obj(o.base);
  const woods = obj(o.woods);
  const board = obj(o.board);
  const fin = obj(o.finish);
  const money = obj(o.money);
  const kind = inList(WR_SUBJECTS, sub.kind, "table");
  return {
    subject: { kind, confidence: Math.max(0, Math.min(1, typeof sub.confidence === "number" ? sub.confidence : 0.5)), reason: str(sub.reason) },
    summary: str(o.summary, 400),
    use: inList(WR_USES, o.use, "unknown"),
    seats: Math.round(n0(o.seats, 20)),
    size: {
      statedLengthIn: n0(size.statedLengthIn, 200), statedWidthIn: n0(size.statedWidthIn, 80), statedHeightIn: n0(size.statedHeightIn, 50), statedThickIn: n0(size.statedThickIn, 8),
      estLengthIn: n0(size.estLengthIn, 200), estWidthIn: n0(size.estWidthIn, 80), estHeightIn: n0(size.estHeightIn, 50), estThickIn: n0(size.estThickIn, 8),
    },
    top: { kind: inList(WR_TOPS, top.kind, "unknown"), shape: inList(WR_SHAPES, top.shape, "unknown"), edge: inList(WR_EDGES, top.edge, "unknown"), breadboard: inList(WR_YES_NO, top.breadboard, "unknown") },
    base: {
      style: inList(WR_BASES, base.style, "unknown"), legs: inList(WR_LEGS, base.legs, "unknown"), legsRounded: inList(WR_YES_NO, base.legsRounded, "unknown"),
      curve: inList(WR_AMOUNT, base.curve, "unknown"), curveTo: inList(WR_CURVE_TO, base.curveTo, "unknown"), taper: inList(WR_AMOUNT, base.taper, "unknown"),
      aprons: inList(WR_YES_NO, base.aprons, "unknown"), stretcher: inList(WR_STRETCHERS, base.stretcher, "unknown"), shelf: inList(WR_YES_NO, base.shelf, "unknown"),
      legThickShare: n0(base.legThickShare, 0.5),
    },
    woods: { main: str(woods.main, 60), accent: str(woods.accent, 60), base: str(woods.base, 60), look: str(woods.look, 160) },
    board: { grain: inList(WR_GRAINS, board.grain, "unknown"), pattern: inList(WR_PATTERNS, board.pattern, "unknown"), woods: strs(board.woods, 8, 60), stripIn: n0(board.stripIn, 8), juiceGroove: inList(WR_YES_NO, board.juiceGroove, "unknown"), handles: inList(WR_YES_NO, board.handles, "unknown"), feet: inList(WR_YES_NO, board.feet, "unknown") },
    finish: { kind: inList(WR_FINISHES, fin.kind, "unknown"), sheen: inList(WR_SHEENS, fin.sheen, "unknown") },
    steel: inList(WR_STEELS, o.steel, "unknown"),
    riverHex: /^#[0-9a-f]{6}$/i.test(str(o.riverHex, 7)) ? str(o.riverHex, 7).toLowerCase() : "",
    money: { sellPrice: n0(money.sellPrice, 1_000_000), laborRate: n0(money.laborRate, 1000) },
    cannot: strs(o.cannot, 8),
    assumed: strs(o.assumed, 8),
  };
}

/** No furniture, board or box in the photo (or the words): what to tell the person, or null. */
export function refusedReading(r: WoodReading): string | null {
  if (r.subject.kind === "not-furniture") return `That doesn't look like a table, a butcher block, a cutting board or a box${r.subject.reason ? ` (${r.subject.reason.replace(/\.$/, "")})` : ""}. Try a photo of the piece itself, from a little above and to one side.`;
  return null;
}

const yn = (v: One<typeof WR_YES_NO>): boolean | null => (v === "yes" ? true : v === "no" ? false : null);
const amount = (v: One<typeof WR_AMOUNT>): "none" | "slight" | "medium" | "strong" | null => (v === "unknown" ? null : v);

/**
 * The AI's reading as a brief, laid under the plain-words reader's: what the words themselves say wins, and a number
 * the AI gives is kept only when the person wrote it (or, for a photo, kept apart as an estimate to confirm).
 */
export function briefFromReading(r: WoodReading, words: string, from: "words" | "photo"): Brief {
  const rules = readBrief(words);
  const said = numbersIn(words);
  const keep = (v: number, scale = 1): number | null => (v > 0 && (said.has(v) || said.has(v / scale) || said.has(Math.round((v / scale) * 100) / 100)) ? v : null);
  const wood = (name: string): string | null => (name ? woodIdOf(name) ?? (/^[a-z][a-z -]{1,38}$/i.test(name) ? `custom:${name.trim()}` : null) : null);
  const kind: Brief["kind"] = r.subject.kind === "box" ? "box" : r.subject.kind === "table" ? "table" : r.subject.kind === "not-furniture" ? rules.kind : "board";
  const boardUse: BoardUse | null = r.subject.kind === "countertop" ? "counter" : r.subject.kind === "butcher-block" ? "block" : r.subject.kind === "cutting-board" ? "cutting" : null;
  const boardWoods = r.board.woods.map((w) => wood(w)).filter((w): w is string => !!w);
  const finish = r.finish.kind === "poly" ? "arm-r-seal" : r.finish.kind === "hardwax" ? "osmo-polyx" : r.finish.kind === "oil" ? "watco-danish" : r.finish.kind === "food-safe-oil" ? "howard-bbc" : null;
  const est = from === "photo" && (r.size.estLengthIn || r.size.estHeightIn || r.base.legThickShare)
    ? { lengthIn: r.size.estLengthIn, widthIn: r.size.estWidthIn, heightIn: r.size.estHeightIn, thickIn: r.size.estThickIn, legShare: r.base.legThickShare }
    : null;
  const heard = [...rules.heard];
  const add = (h: string | null | undefined) => {
    if (h && !heard.includes(h)) heard.push(h);
  };
  const out: Brief = {
    ...rules,
    // the words decide first; the reading fills in what they leave open
    kind: rules.kind !== "table" ? rules.kind : kind,
    use: rules.use ?? (r.use !== "unknown" ? r.use : null),
    seats: rules.seats ?? (from === "words" ? keep(r.seats) : null),
    lengthIn: rules.lengthIn ?? keep(r.size.statedLengthIn, 12),
    widthIn: rules.widthIn ?? keep(r.size.statedWidthIn, 12),
    heightIn: rules.heightIn ?? keep(r.size.statedHeightIn),
    thickIn: rules.thickIn ?? keep(r.size.statedThickIn),
    species: rules.species ?? wood(r.woods.main) ?? (kind === "board" ? boardWoods[0] ?? null : null),
    accent: rules.accent ?? wood(r.woods.accent) ?? (kind === "board" ? boardWoods[1] ?? null : null),
    sellPrice: rules.sellPrice ?? keep(r.money.sellPrice),
    laborRate: rules.laborRate ?? keep(r.money.laborRate),
    base: rules.base ?? (r.base.style !== "unknown" ? r.base.style : null),
    top: rules.top ?? (r.top.kind !== "unknown" ? r.top.kind : null),
    shape: rules.shape ?? (r.top.shape !== "unknown" ? r.top.shape : null),
    legs: rules.legs ?? (r.base.legs !== "unknown" ? r.base.legs : null),
    breadboard: rules.breadboard || r.top.breadboard === "yes",
    grain: rules.grain ?? (r.board.grain !== "unknown" ? r.board.grain : null),
    finish: rules.finish ?? finish,
    curve: rules.legs === "curved" && rules.curve !== "medium" ? rules.curve : (() => { const a = amount(r.base.curve); return a && a !== "none" ? a : rules.curve; })(),
    curveTo: rules.curveTo ?? (r.base.curveTo !== "unknown" ? r.base.curveTo : null),
    legRound: rules.legRound || r.base.legsRounded === "yes",
    taper: rules.taper ?? amount(r.base.taper),
    shelf: rules.shelf ?? yn(r.base.shelf),
    aprons: rules.aprons ?? yn(r.base.aprons),
    stretcher: rules.stretcher ?? (r.base.stretcher !== "unknown" ? r.base.stretcher : null),
    edge: rules.edge ?? (r.top.edge !== "unknown" ? r.top.edge : null),
    boardUse: rules.boardUse ?? boardUse,
    pattern: rules.pattern ?? (r.board.pattern !== "unknown" ? r.board.pattern : null),
    woods: rules.woods.length ? rules.woods : boardWoods.length > 1 ? boardWoods : [],
    stripIn: rules.stripIn ?? keep(r.board.stripIn),
    juiceGroove: rules.juiceGroove ?? yn(r.board.juiceGroove),
    handles: rules.handles ?? yn(r.board.handles),
    feet: rules.feet ?? yn(r.board.feet),
    sheen: rules.sheen ?? (r.finish.sheen !== "unknown" ? r.finish.sheen : null),
    steel: rules.steel ?? (r.steel !== "unknown" ? r.steel : null),
    riverColor: rules.riverColor ?? (r.riverHex || null),
    est,
    cannot: [...new Set([...rules.cannot, ...r.cannot])].slice(0, 8),
    heard,
  };
  // the read-back chips: what the reading added
  if (!rules.use && out.use) add(out.use);
  if (!rules.legs && out.legs) add(out.legs === "curved" ? "curved legs" : `${out.legs} legs`);
  if (!rules.base && out.base && out.base !== "legs") add(out.base === "hairpin" ? "hairpin legs" : out.base === "metal-spider" ? "a steel spider base (crossed legs)" : out.base === "metal-hourglass" ? "a steel hourglass pedestal" : out.base);
  if (rules.shelf === null && out.shelf) add("lower shelf");
  if (!rules.species && out.species) add(out.species);
  if (!rules.boardUse && out.boardUse) add(out.boardUse === "counter" ? "countertop" : out.boardUse === "block" ? "butcher block" : "cutting board");
  if (!rules.pattern && out.pattern) add(`${out.pattern} pattern`);
  if (out.legRound && !rules.legRound) add("rounded leg corners");
  return out;
}

// ── The design as described ──────────────────────────────────────────────────────────────────────────────────────

const CURVE_SHARE = { slight: 0.06, medium: 0.11, strong: 0.16 } as const;
const TAPER_SHARE = { none: 1, slight: 0.8, medium: 0.62, strong: 0.48 } as const;

/** A short name for the design: "Curved-leg coffee table", "End-grain butcher block". */
export function titleFor(d: WoodDesign): string {
  if (d.kind === "board") {
    const b = d.board;
    const lead = b.pattern === "random" ? "random-strip" : b.grain === "end" && b.pattern === "checker" ? "checkerboard" : b.grain === "end" ? "end-grain" : "";
    const what = b.use === "cutting" && b.grain === "face" ? "serving board" : BOARD_USE_LABEL[b.use].toLowerCase();
    const words = lead ? `${lead} ${what}` : what;
    return words.charAt(0).toUpperCase() + words.slice(1);
  }
  if (d.kind === "box") return "Keepsake box";
  const t = d.table;
  const what = USE_SIZES[t.use].label.toLowerCase();
  const lead = t.base.style === "waterfall" ? "Waterfall" : t.base.style === "hairpin" ? "Hairpin" : t.base.style === "trestle" ? "Trestle" : t.base.style === "pedestal" ? (t.top.shape === "round" ? "Round pedestal" : "Pedestal") : t.top.kind === "river" ? "River" : t.top.kind === "slab" ? "Live-edge" : t.base.style === "legs" && t.legs.style === "curved" ? "Curved-leg" : t.base.style === "legs" && t.legs.style === "round" ? "Round-leg" : t.base.style === "legs" && t.legs.style === "splayed" ? "Splayed-leg" : "";
  return lead ? `${lead} ${what}` : USE_SIZES[t.use].label;
}

/** One design with everything the brief asked for. The sizes: said > from the seats > the photo's estimate > usual. */
export function designFromBrief(b: Brief): WoodDesign {
  if (b.kind === "board") {
    const use: BoardUse = b.boardUse ?? "cutting";
    const grain = b.grain ?? (use === "block" ? "end" : "edge");
    const d = newDesign("board");
    d.board = defaultBoard(grain, use);
    const bw = d.board;
    if (b.lengthIn) bw.lengthIn = b.lengthIn;
    else if (b.est?.lengthIn) bw.lengthIn = snap(b.est.lengthIn, 0.5);
    if (b.widthIn) bw.widthIn = b.widthIn;
    else if (b.est?.widthIn) bw.widthIn = snap(b.est.widthIn, 0.5);
    if (b.thickIn) bw.thickIn = b.thickIn;
    else if (b.est?.thickIn) bw.thickIn = snap(b.est.thickIn, 0.125);
    if (b.pattern) bw.pattern = b.pattern;
    const woods = b.woods.length ? b.woods : [b.species, b.accent].filter((w): w is string => !!w);
    if (woods.length) {
      // one wood named with a pattern that needs two (stripes, a checkerboard): a contrasting second wood
      bw.woods = woods.length === 1 && (b.pattern === "checker" || b.pattern === "stripes") ? [woods[0], woods[0] === "walnut" ? "hard-maple" : "walnut"] : woods;
      d.species = bw.woods[0];
      d.accent = bw.woods[1] ?? null;
    }
    // one wood, edge or face grain: one-wood strips (an end-grain block keeps its pattern of blocks)
    if (bw.woods.length === 1 && bw.grain !== "end" && bw.pattern !== "random") bw.pattern = "solid";
    if (b.stripIn) bw.stripIn = b.stripIn;
    if (b.juiceGroove !== null) bw.juiceGroove = b.juiceGroove;
    if (b.handles !== null) bw.handles = b.handles ? "finger" : "none";
    if (b.feet !== null) bw.feet = b.feet;
    if (b.edge) bw.edge = b.edge;
    d.finish = b.finish && FINISHES.find((f) => f.id === b.finish)?.food ? b.finish : "howard-bbc";
    if (b.sellPrice !== null) d.sell.price = b.sellPrice;
    if (b.qty) d.sell.qty = b.qty;
    d.title = titleFor(cleanDesign(d));
    return cleanDesign(d);
  }
  if (b.kind === "box") {
    const d = newDesign("box");
    if (b.species) d.species = b.species;
    if (b.accent) d.accent = b.accent;
    if (b.lengthIn) d.box.lengthIn = b.lengthIn;
    if (b.widthIn) d.box.widthIn = b.widthIn;
    if (b.heightIn) d.box.heightIn = b.heightIn;
    if (b.sellPrice !== null) d.sell.price = b.sellPrice;
    return cleanDesign(d);
  }
  const use: TableUse = b.use ?? (b.est && b.est.heightIn && b.est.heightIn < 22 ? "coffee" : "dining");
  const d = newDesign("table", use);
  const t = d.table;
  if (b.species) d.species = b.species;
  if (b.accent) d.accent = b.accent;
  // sizes
  const seat = b.seats ? sizeForSeats(b.seats) : null;
  t.lengthIn = b.lengthIn ?? seat?.lengthIn ?? (b.est?.lengthIn ? snap(b.est.lengthIn, 1) : t.lengthIn);
  t.widthIn = b.widthIn ?? seat?.widthIn ?? (b.est?.widthIn ? snap(b.est.widthIn, 1) : t.widthIn);
  t.heightIn = b.heightIn ?? (b.est?.heightIn ? snap(b.est.heightIn, 0.5) : t.heightIn);
  if (b.thickIn) t.top.thickIn = b.thickIn;
  else if (b.est?.thickIn) t.top.thickIn = snap(b.est.thickIn, 0.125);
  // the top
  if (b.top) t.top.kind = b.top;
  if (b.shape) t.top.shape = b.shape;
  if (b.shape === "round") t.widthIn = t.lengthIn;
  if (b.shape === "rounded") t.top.cornerIn = Math.max(t.top.cornerIn, use === "coffee" || use === "side" ? 3 : 2);
  if (b.edge) t.top.edge = b.edge;
  if (b.breadboard) t.top.breadboard = true;
  if (b.top === "river") t.top.thickIn = Math.max(t.top.thickIn, 1.5);
  if (b.riverColor) t.top.river.color = b.riverColor;
  // the base
  if (b.base) t.base.style = b.base;
  if (b.base === "pedestal" || b.base === "waterfall" || b.base === "hairpin" || b.base?.startsWith("metal")) t.aprons.on = false;
  if (b.base === "waterfall") t.top.thickIn = Math.max(t.top.thickIn, 1.25);
  if (b.base === "hairpin" || b.base?.startsWith("metal")) t.top.thickIn = Math.max(t.top.thickIn, b.thickIn ?? 1.5);
  if (b.legs) {
    t.legs.style = b.legs;
    if (!b.base) t.base.style = "legs";
  }
  if (b.steel) t.metal.color = b.steel;
  const H = t.heightIn;
  if (b.est?.legShare && t.base.style === "legs") t.legs.sizeIn = snap(Math.min(5, Math.max(1.25, b.est.legShare * H)), 0.125);
  if (t.legs.style === "curved") {
    const c = CURVE_SHARE[b.curve ?? "medium"];
    t.legs.curveIn = snap(Math.max(0.75, c * H), 0.25);
    if (b.curveTo) t.legs.curveTo = b.curveTo;
    t.legs.taperToIn = snap(Math.max(1, t.legs.sizeIn * TAPER_SHARE[b.taper && b.taper !== "none" ? b.taper : "medium"]), 0.125);
    // a curved leg wants a little more set-in so its foot stays under the top
    t.legs.insetIn = Math.max(t.legs.insetIn, snap(t.legs.curveIn * 0.6 + 0.5, 0.25));
  } else if (t.legs.style === "round") {
    t.legs.sizeIn = Math.max(t.legs.sizeIn, use === "coffee" || use === "side" ? 2.25 : 2.75);
    t.legs.taperToIn = snap(Math.max(1, t.legs.sizeIn * TAPER_SHARE[b.taper ?? "medium"]), 0.125);
  } else if (b.taper) {
    if (b.taper === "none") t.legs.style = t.legs.style === "tapered" ? "straight" : t.legs.style;
    else {
      if (t.legs.style === "straight") t.legs.style = "tapered";
      t.legs.taperToIn = snap(Math.max(0.75, t.legs.sizeIn * TAPER_SHARE[b.taper]), 0.125);
    }
  }
  if (b.legRound) t.legs.roundIn = snap(Math.min(0.375, t.legs.sizeIn / 6), 0.0625);
  if (b.aprons !== null && t.base.style === "legs") t.aprons.on = b.aprons;
  if (b.stretcher) t.stretcher.style = b.stretcher;
  if (b.shelf) {
    t.shelf.on = true;
    t.shelf.heightIn = snap(Math.max(4, H * 0.3), 0.5);
  }
  // the finish
  if (b.finish) d.finish = b.finish;
  if (b.sheen) {
    const f = FINISHES.find((x) => x.id === d.finish);
    if (f?.sheens.includes(b.sheen)) d.sheen = b.sheen;
  }
  if (b.sellPrice !== null) d.sell.price = b.sellPrice;
  d.title = titleFor(cleanDesign(d));
  return cleanDesign(d);
}

/** What the design as described still lacks, in words, for the person to fix: sizes from a photo, things not drawn. */
export function describeNotes(b: Brief): string[] {
  const out: string[] = [];
  if (b.est && !b.lengthIn) out.push("The sizes are judged from the photo's proportions — measure the real piece (or decide yours) and type them in.");
  if (b.cannot.length) out.push(`Not drawn yet: ${b.cannot.join(", ")} — the rest of the design is.`);
  return out;
}

/** The design's features in a line: "curved legs swept to the corners · a lower shelf · round-over edge". */
export function featureWords(d: WoodDesign): string {
  const out: string[] = [];
  if (d.kind === "board") {
    const b = d.board;
    out.push(`${b.grain} grain`, b.pattern === "solid" ? "one wood" : `${b.pattern} pattern`, `${b.thickIn} in. thick`);
    if (b.juiceGroove) out.push("juice groove");
    if (b.handles === "finger") out.push("finger grips");
    if (b.feet) out.push("rubber feet");
    return out.join(" · ");
  }
  if (d.kind === "box") return `${d.box.corner === "auto" ? "corners for your shop" : d.box.corner} · ${d.box.lid} lid`;
  const t = d.table;
  if (t.base.style === "legs") {
    const l = t.legs;
    out.push(l.style === "curved" ? `curved legs swept ${l.curveIn} in. to the ${l.curveTo}` : l.style === "round" ? "round turned legs" : `${l.style} legs`);
    if (l.roundIn > 0 && l.style !== "round") out.push(`leg corners rounded ${l.roundIn} in.`);
    if (!t.aprons.on) out.push("no aprons");
  } else out.push(t.base.style === "waterfall" ? "waterfall sides" : t.base.style === "hairpin" ? "hairpin legs" : t.base.style === "metal-spider" ? "a bought steel spider base" : t.base.style === "metal-hourglass" ? "a bought steel hourglass pedestal" : `${t.base.style} base`);
  if (t.shelf.on) out.push("a lower shelf");
  if (t.top.kind !== "boards") out.push(t.top.kind === "river" ? "epoxy river" : "live-edge slab");
  if (t.top.shape !== "rect") out.push(`${t.top.shape} top`);
  if (t.top.breadboard) out.push("breadboard ends");
  if (t.top.edge !== "eased" && t.top.edge !== "square") out.push(`${t.top.edge} edge`);
  return out.join(" · ");
}
