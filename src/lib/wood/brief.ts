// WOOD STUDIO · READING WHAT THE WOODWORKER ASKED FOR (2026-11-20). "I want to build a premium walnut dining table for
// six people. Give me three designs using my existing materials and equipment. I want to sell it for $1,000. My
// labor costs $40 per hour." → a brief: a dining table, six seats, walnut, $1,000, $40 an hour, three concepts.
//
// This reader is plain rules — it runs without a model and every number it returns is one the person typed. The
// AI reader (actions/woodStudio readWoodBrief) may fill in what the rules miss (a style, an unusual word), and its
// numbers are kept only when they appear in the text too. Either way the brief is shown back as chips the person
// can change before anything is designed: the AI proposes, the engines design. Pure.

import type { BoardGrain, BoardPattern, BoardUse, CurveTo, EdgeProfile, ProjectKind, StretcherStyle, TableUse, BaseStyle, TopKind, TopShape, LegStyle } from "./design";
import { SPECIES } from "./species";

export type Brief = {
  kind: ProjectKind;
  use: TableUse | null;
  seats: number | null;
  lengthIn: number | null;
  widthIn: number | null;
  heightIn: number | null;
  species: string | null;
  accent: string | null;
  sellPrice: number | null;
  laborRate: number | null;
  qty: number | null;
  base: BaseStyle | null;
  top: TopKind | null;
  shape: TopShape | null;
  legs: LegStyle | null;
  breadboard: boolean;
  grain: BoardGrain | null;
  finish: string | null;
  concepts: number;
  /** Words that shaped the brief, for the read-back. */
  heard: string[];
  // ── 2026-11-24: what the studio can now also draw (the owner: "curved or radius legs or whatever")
  /** How much a curved leg sweeps, in words, and which way. */
  curve: "slight" | "medium" | "strong" | null;
  curveTo: CurveTo | null;
  /** Square legs with their corners rounded ("radius legs"). */
  legRound: boolean;
  /** How much the legs taper, in words. */
  taper: "none" | "slight" | "medium" | "strong" | null;
  shelf: boolean | null;
  aprons: boolean | null;
  stretcher: StretcherStyle | null;
  edge: EdgeProfile | null;
  /** The top's (or the board's) thickness, when it was said. */
  thickIn: number | null;
  /** A board: a cutting board, a butcher block, a countertop; its pattern, its strips, its extras. */
  boardUse: BoardUse | null;
  pattern: BoardPattern | null;
  /** The woods in order, when more than two were named (a board's strips). */
  woods: string[];
  stripIn: number | null;
  juiceGroove: boolean | null;
  handles: boolean | null;
  feet: boolean | null;
  sheen: "matte" | "satin" | "gloss" | null;
  steel: "black" | "raw" | "bronze" | null;
  riverColor: string | null;
  /** Read off a photo, never said: sizes the person is asked to confirm, and the legs' thickness against the height. */
  est: { lengthIn: number; widthIn: number; heightIn: number; thickIn: number; legShare: number } | null;
  /** What the person asked for (or the photo shows) that the studio cannot draw yet: said, never dropped quietly. */
  cannot: string[];
};

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fourteen: 14 };

const num = (s: string): number | null => {
  const t = s.toLowerCase();
  if (t in WORDS) return WORDS[t];
  const n = Number(t.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};

/** A wood named in words ("black walnut", "white oak", "Maple") as the library's id, or null. */
export function woodIdOf(name: string): string | null {
  const t = ` ${name.toLowerCase().replace(/[^a-z\s-]/g, " ")} `;
  const hit = woodsIn(t)[0];
  if (hit) return hit;
  const exact = SPECIES.find((s) => s.id === name.trim().toLowerCase());
  return exact?.id ?? null;
}

/** Common names for the library's woods, longest first so "white oak" wins over "oak". */
const ALIASES: Array<[RegExp, string]> = [
  [/\bblack walnut\b|\bwalnut\b/, "walnut"],
  [/\bwhite oak\b/, "white-oak"],
  [/\bred oak\b|\boak\b/, "red-oak"],
  [/\bhard maple\b|\bsugar maple\b|\brock maple\b|\bmaple\b/, "hard-maple"],
  [/\bsoft maple\b/, "soft-maple"],
  [/\bcherry\b/, "cherry"],
  [/\bash\b/, "white-ash"],
  [/\bbirch\b/, "yellow-birch"],
  [/\bhickory\b/, "hickory"],
  [/\bpecan\b/, "pecan"],
  [/\bpoplar\b/, "poplar"],
  [/\balder\b/, "alder"],
  [/\bbeech\b/, "beech"],
  [/\bsapele\b/, "sapele"],
  [/\bafrican mahogany\b/, "african-mahogany"],
  [/\bmahogany\b/, "mahogany"],
  [/\bteak\b/, "teak"],
  [/\bpurpleheart\b/, "purpleheart"],
  [/\bipe\b/, "ipe"],
  [/\bbubinga\b/, "bubinga"],
  [/\bjatoba\b/, "jatoba"],
  [/\bcedar\b/, "western-redcedar"],
  [/\bpine\b/, "eastern-white-pine"],
  [/\bdouglas[- ]fir\b|\bfir\b/, "douglas-fir"],
  [/\bsycamore\b/, "sycamore"],
  [/\belm\b/, "elm"],
];

function woodsIn(t: string): string[] {
  const found: Array<{ at: number; id: string }> = [];
  let rest = t;
  for (const [re, id] of ALIASES) {
    const m = rest.match(re);
    if (m && m.index !== undefined) {
      found.push({ at: m.index, id });
      rest = rest.slice(0, m.index) + " ".repeat(m[0].length) + rest.slice(m.index + m[0].length);
    }
  }
  for (const s of SPECIES) {
    const m = rest.indexOf(s.name.toLowerCase());
    if (m >= 0 && !found.some((f) => f.id === s.id)) found.push({ at: m, id: s.id });
  }
  return [...new Set(found.sort((a, b) => a.at - b.at).map((f) => f.id))];
}

/** Reads a request in plain words. Unknown parts stay null; nothing is guessed. */
export function readBrief(text: string): Brief {
  const t = ` ${text.toLowerCase().replace(/[“”]/g, '"').replace(/\s+/g, " ")} `;
  const heard: string[] = [];
  let kind: ProjectKind = "table";
  if (/cutting board|chopping board|chopping block|butcher ?block|serving board|charcuterie|cheese board|counter ?top|island top|worktop/.test(t)) kind = "board";
  else if (/\bbox(es)?\b|keepsake|jewel(le)?ry box|tea box|valet tray/.test(t)) kind = "box";
  let use: TableUse | null = null;
  if (kind === "table") {
    if (/coffee table|cocktail table/.test(t)) use = "coffee";
    else if (/\bdesk\b|writing table/.test(t)) use = "desk";
    else if (/console|sofa table|entry table|hall table/.test(t)) use = "console";
    else if (/side table|end table|nightstand|night stand|bedside/.test(t)) use = "side";
    else if (/\bbench\b/.test(t)) use = "bench";
    else if (/kitchen table|breakfast table/.test(t)) use = "kitchen";
    else if (/dining|dinner|conference|table/.test(t)) use = "dining";
    if (use) heard.push(use);
  }
  let seats: number | null = null;
  const sm = t.match(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fourteen)[- ](?:person|people|seat(?:s|er)?|guests?|chairs?)\b/) ?? t.match(/\bseats? (\d{1,2}|two|four|six|eight|ten|twelve)\b/) ?? t.match(/\bfor (\d{1,2}|two|three|four|five|six|seven|eight|ten|twelve) (?:people|persons|guests)\b/);
  if (sm) seats = num(sm[1]);
  if (seats) heard.push(`${seats} seats`);
  // sizes: "72 x 38", "72 by 38 inches", "6 ft", "6 foot", "30 in high"
  let lengthIn: number | null = null;
  let widthIn: number | null = null;
  let heightIn: number | null = null;
  const lw = t.match(/(\d{2,3}(?:\.\d+)?)\s*(?:"|in(?:ch(?:es)?)?\.?)?\s*(?:x|×|by)\s*(\d{1,3}(?:\.\d+)?)\s*(?:"|in(?:ch(?:es)?)?\.?)?/);
  if (lw) {
    lengthIn = Number(lw[1]);
    widthIn = Number(lw[2]);
  }
  const ft = t.match(/(\d{1,2}(?:\.\d+)?)[- ]?(?:ft|foot|feet|')(?: long)?\b/);
  if (!lengthIn && ft) lengthIn = Number(ft[1]) * 12;
  const longIn = t.match(/(\d{2,3})\s*(?:"|in(?:ches)?\.?)\s*long/);
  if (!lengthIn && longIn) lengthIn = Number(longIn[1]);
  const wide = t.match(/(\d{1,3})\s*(?:"|in(?:ches)?\.?)\s*wide/);
  if (!widthIn && wide) widthIn = Number(wide[1]);
  const high = t.match(/(\d{1,2}(?:\.\d+)?)\s*(?:"|in(?:ches)?\.?)\s*(?:high|tall)/);
  if (high) heightIn = Number(high[1]);
  if (lengthIn) heard.push(`${lengthIn} in. long`);
  if (widthIn) heard.push(`${widthIn} in. wide`);
  // money: the selling price is the dollar amount near "sell", "price", "charge", "for"; the labor rate is "/hour"
  let laborRate: number | null = null;
  const lr = t.match(/\$\s?(\d{1,3}(?:\.\d{1,2})?)\s*(?:\/\s*h(?:ou)?r|per hour|an hour|\/h\b|hourly)/) ?? t.match(/(\d{1,3}(?:\.\d{1,2})?)\s*(?:dollars?|\$)?\s*(?:per hour|an hour|\/\s*hr)/);
  if (lr) laborRate = Number(lr[1]);
  let sellPrice: number | null = null;
  const sp = t.match(/(?:sell(?: it)?(?: for)?|price(?:d)?(?: at| of)?|charge|asking|for)\s*(?:about|around|at)?\s*\$\s?(\d[\d,]*(?:\.\d{1,2})?)/) ?? t.match(/\$\s?(\d[\d,]*(?:\.\d{1,2})?)(?!\s*(?:\/\s*h|per hour|an hour))/);
  if (sp) {
    const v = Number(sp[1].replace(/,/g, ""));
    if (Number.isFinite(v) && v !== laborRate) sellPrice = v;
  }
  if (sellPrice !== null) heard.push(`sell $${sellPrice.toLocaleString("en-US")}`);
  if (laborRate !== null) heard.push(`labor $${laborRate}/h`);
  const woods = woodsIn(t);
  const species = woods[0] ?? null;
  const accent = woods[1] ?? null;
  if (species) heard.push(species);
  const base: BaseStyle | null = /waterfall/.test(t) ? "waterfall" : /hair ?pin/.test(t) ? "hairpin" : /trestle/.test(t) ? "trestle" : /hour ?glass|wire (?:base|pedestal)|rod (?:base|pedestal)/.test(t) ? "metal-hourglass" : /spider|cross(?:ed)? (?:steel |metal )?(?:legs?|bars?|base)|star base/.test(t) ? "metal-spider" : /pedestal/.test(t) ? "pedestal" : /x[- ]?(?:frame|base|leg)/.test(t) ? "metal-x" : /steel|metal|iron|industrial|u[- ]?frame/.test(t) ? "metal-u" : null;
  const top: TopKind | null = /river|epoxy/.test(t) ? "river" : /live[- ]edge|slab/.test(t) ? "slab" : null;
  const shape: TopShape | null = /\bround\b|circular/.test(t) ? "round" : /\boval\b/.test(t) ? "oval" : /rounded corners?/.test(t) ? "rounded" : null;
  const legs: LegStyle | null = /curv|sabre|saber|arched legs?|bent legs?|swoop|bow(?:ed)? legs?|flared legs?/.test(t) ? "curved" : /round legs?|turned|lathe|spindle legs?|cylind/.test(t) ? "round" : /tapered/.test(t) ? "tapered" : /splay|angled legs?|mid[- ]century/.test(t) ? "splayed" : /straight legs?|square legs?/.test(t) ? "straight" : null;
  const grain: BoardGrain | null = kind === "board" ? (/end[- ]grain|checker|brick/.test(t) ? "end" : /face[- ]grain|serving/.test(t) ? "face" : /edge[- ]grain|strips?|counter ?top|island top|worktop/.test(t) ? "edge" : null) : null;
  const finish = /rubio|hard ?wax|hardwax/.test(t) ? "rubio-2c" : /osmo/.test(t) ? "osmo-polyx" : /water[- ]based/.test(t) ? "gf-high-performance" : /poly|urethane|varnish/.test(t) ? "arm-r-seal" : /danish/.test(t) ? "watco-danish" : /mineral oil|butcher block (?:oil|conditioner)/.test(t) ? "howard-bbc" : null;
  const cm = t.match(/\b(\d|one|two|three|four|five)\s+(?:designs?|options?|concepts?|versions?|ideas?)/);
  const concepts = Math.min(4, Math.max(1, cm ? num(cm[1]) ?? 3 : 3));
  const qm = t.match(/\b(?:make|build|batch of|set of)\s+(\d{1,3}|two|three|four|five|six|ten|twelve)\b(?! (?:people|seats|person))/);
  const qty = qm ? num(qm[1]) : null;
  // ── the 2026-11-24 words
  const curve = legs !== "curved" ? null : /(?:slight|little|gentle|subtle|soft)(?:ly)?[- ]?(?:curv|bent|sweep|flar)|a (?:little|bit) (?:curv|flar)/.test(t) ? "slight" : /(?:strong|dramatic|big|deep|very|heav)(?:ly)?[- ]?(?:curv|bent|sweep|flar)|swoop/.test(t) ? "strong" : "medium";
  const curveTo: CurveTo | null = legs !== "curved" ? null : /(?:to|toward|towards|at) the corners|diagonal/.test(t) ? "corners" : /(?:to|toward|towards) the ends|at the ends/.test(t) ? "ends" : /(?:to|toward|towards) the sides|sideways/.test(t) ? "sides" : null;
  const legRound = /radius(?:ed)? (?:legs?|corners?|edges?)|rounded (?:legs?|leg corners|edges on the legs)|round(?:ed)? over legs?|soft(?:ened)? (?:leg )?corners/.test(t);
  const taper: Brief["taper"] = /no taper|not tapered|without (?:a )?taper/.test(t) ? "none" : /(?:slight|little|gentle)(?:ly)? taper/.test(t) ? "slight" : /(?:strong|heav|deep)(?:ly)? taper/.test(t) ? "strong" : null;
  const shelf = /no shelf|without (?:a )?shelf/.test(t) ? false : /shelf|shelves|lower deck|magazine rack/.test(t) ? true : null;
  const aprons = /no aprons?|without aprons?|apron[- ]?less/.test(t) ? false : /\baprons?\b|skirt/.test(t) ? true : null;
  const stretcher: StretcherStyle | null = /h[- ]stretcher|h[- ]shaped stretcher/.test(t) ? "h" : /box stretcher|stretchers? all round|stretchers? on all/.test(t) ? "box" : /no stretcher/.test(t) ? "none" : /stretcher/.test(t) ? "h" : null;
  const edge: EdgeProfile | null = /round ?over|rounded edges?|bullnose|soft edges?/.test(t) ? "roundover" : /chamfer|bevell?ed edge/.test(t) ? "chamfer" : /under ?bevel|knife edge|thin(?:ned)? edge/.test(t) ? "underbevel" : /square edges?|sharp edges?/.test(t) ? "square" : /eased edges?/.test(t) ? "eased" : null;
  const tm = t.match(/(\d(?:\.\d+)?|\d? ?\d\/\d)\s*(?:"|in(?:ch(?:es)?)?\.?)?\s*thick/);
  const thickIn = tm ? fraction(tm[1]) : null;
  const boardUse: BoardUse | null = kind !== "board" ? null : /counter ?top|island top|worktop|kitchen island|island/.test(t) ? "counter" : /butcher ?block|chopping block/.test(t) ? "block" : /cutting board|chopping board|serving board|charcuterie|cheese board/.test(t) ? "cutting" : null;
  const pattern: BoardPattern | null = kind !== "board" ? null : /random|chaos|chaotic|mixed (?:strips|widths|woods)|scrap/.test(t) ? "random" : /checker/.test(t) ? "checker" : /brick/.test(t) ? "brick" : /stripe|strips? of|alternat/.test(t) ? "stripes" : /one wood|solid (?:maple|walnut|cherry|oak|wood)|single (?:wood|species)/.test(t) ? "solid" : null;
  const sm2 = t.match(/(\d(?:\.\d+)?|\d\/\d)\s*(?:"|in(?:ch(?:es)?)?\.?)?\s*(?:wide )?(?:strips?|blocks?|staves?)/);
  const stripIn = sm2 ? fraction(sm2[1]) : null;
  const juiceGroove = /no (?:juice )?groove|without (?:a )?(?:juice )?groove/.test(t) ? false : /juice groove|groove|channel/.test(t) ? true : null;
  const handles = /no handles?/.test(t) ? false : /handles?|finger (?:grips?|holds?|recess)|hand ?holds?/.test(t) ? true : null;
  // "feet" as in rubber feet, never "6 feet long"
  const feet = /no feet/.test(t) ? false : kind === "board" && /rubber feet|(?<![\d.]\s*)\bfeet\b(?! long| wide| tall| by)|on legs/.test(t) ? true : null;
  const sheen = /matte|matt\b|flat finish/.test(t) ? "matte" : /satin/.test(t) ? "satin" : /gloss|shiny|glossy/.test(t) ? "gloss" : null;
  const steel = /bronze|brass/.test(t) ? "bronze" : /raw steel|bare steel/.test(t) ? "raw" : /black (?:steel|metal|base|legs)/.test(t) ? "black" : null;
  const riverColor = !/river|epoxy/.test(t) ? null : /black|smok/.test(t) ? "#20242a" : /green|emerald/.test(t) ? "#1f6b4f" : /clear/.test(t) ? "#c9d8dc" : /white|pearl/.test(t) ? "#dfe5e6" : /blue|ocean|sea/.test(t) ? "#1d6a86" : null;
  if (legs) heard.push(legs === "curved" ? `curved legs${curve && curve !== "medium" ? ` (${curve})` : ""}` : `${legs} legs`);
  if (legRound) heard.push("rounded leg corners");
  if (base) heard.push(base === "waterfall" ? "waterfall" : base === "hairpin" ? "hairpin legs" : base === "metal-spider" ? "steel spider base" : base === "metal-hourglass" ? "steel hourglass pedestal" : base);
  if (shelf) heard.push("lower shelf");
  if (boardUse) heard.push(boardUse === "counter" ? "countertop" : boardUse === "block" ? "butcher block" : "cutting board");
  if (grain) heard.push(`${grain} grain`);
  if (pattern) heard.push(`${pattern} pattern`);
  if (thickIn) heard.push(`${thickIn} in. thick`);
  const cannot: string[] = [];
  if (/drawers?/.test(t)) cannot.push("drawers");
  if (/carv/.test(t)) cannot.push("carving");
  if (/glass/.test(t)) cannot.push("a glass top");
  if (/extension|extendable|leaf|leaves/.test(t)) cannot.push("an extension leaf");
  if (/inlay|marquetry/.test(t)) cannot.push("inlay");
  if (/cabriole|claw/.test(t)) cannot.push("cabriole legs (drawn as curved legs)");
  return {
    kind, use, seats, lengthIn, widthIn, heightIn, species, accent, sellPrice, laborRate, qty: qty && qty > 1 && kind !== "table" ? qty : null,
    base, top, shape, legs, breadboard: /breadboard/.test(t), grain, finish, concepts, heard,
    curve, curveTo, legRound, taper, shelf, aprons, stretcher, edge, thickIn, boardUse, pattern, woods: woods.length > 2 ? woods : [], stripIn, juiceGroove, handles, feet, sheen, steel, riverColor, est: null, cannot,
  };
}

/** "1 1/2", "3/4", "1.5" as a number. */
function fraction(s: string): number | null {
  const t = s.trim();
  const m = t.match(/^(\d+)?\s*(\d+)\/(\d+)$/);
  if (m) return (m[1] ? Number(m[1]) : 0) + Number(m[2]) / Number(m[3]);
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** The table size for a number of seats: about 24 in. of edge a person (a rule of thumb). */
export function sizeForSeats(seats: number): { lengthIn: number; widthIn: number } {
  if (seats <= 2) return { lengthIn: 32, widthIn: 32 };
  if (seats <= 4) return { lengthIn: 54, widthIn: 36 };
  if (seats <= 6) return { lengthIn: 72, widthIn: 38 };
  if (seats <= 8) return { lengthIn: 90, widthIn: 40 };
  if (seats <= 10) return { lengthIn: 108, widthIn: 42 };
  return { lengthIn: 120, widthIn: 44 };
}

/** The numbers a model's reading may keep: only those that appear in the person's own words. */
export function numbersIn(text: string): Set<number> {
  const out = new Set<number>();
  for (const m of text.replace(/,/g, "").matchAll(/\d+(?:\.\d+)?/g)) out.add(Number(m[0]));
  for (const [w, n] of Object.entries(WORDS)) if (new RegExp(`\\b${w}\\b`, "i").test(text)) out.add(n);
  return out;
}
