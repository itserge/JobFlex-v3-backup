// WOOD STUDIO · READING WHAT THE WOODWORKER ASKED FOR (2026-11-20). "I want to build a premium walnut dining table for
// six people. Give me three designs using my existing materials and equipment. I want to sell it for $1,000. My
// labor costs $40 per hour." → a brief: a dining table, six seats, walnut, $1,000, $40 an hour, three concepts.
//
// This reader is plain rules — it runs without a model and every number it returns is one the person typed. The
// AI reader (actions/woodStudio readWoodBrief) may fill in what the rules miss (a style, an unusual word), and its
// numbers are kept only when they appear in the text too. Either way the brief is shown back as chips the person
// can change before anything is designed: the AI proposes, the engines design. Pure.

import type { BoardGrain, ProjectKind, TableUse, BaseStyle, TopKind, TopShape, LegStyle } from "./design";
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
};

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fourteen: 14 };

const num = (s: string): number | null => {
  const t = s.toLowerCase();
  if (t in WORDS) return WORDS[t];
  const n = Number(t.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};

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
  if (/cutting board|chopping board|butcher ?block|serving board|charcuterie|cheese board/.test(t)) kind = "board";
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
  const base: BaseStyle | null = /trestle/.test(t) ? "trestle" : /pedestal/.test(t) ? "pedestal" : /x[- ]?(?:frame|base|leg)/.test(t) ? "metal-x" : /steel|metal|iron|industrial|u[- ]?frame/.test(t) ? "metal-u" : null;
  const top: TopKind | null = /river|epoxy/.test(t) ? "river" : /live[- ]edge|slab/.test(t) ? "slab" : null;
  const shape: TopShape | null = /\bround\b|circular/.test(t) ? "round" : /\boval\b/.test(t) ? "oval" : /rounded corners?/.test(t) ? "rounded" : null;
  const legs: LegStyle | null = /tapered/.test(t) ? "tapered" : /splay|angled legs?|mid[- ]century/.test(t) ? "splayed" : /straight legs?|square legs?/.test(t) ? "straight" : null;
  const grain: BoardGrain | null = kind === "board" ? (/end[- ]grain|checker/.test(t) ? "end" : /face[- ]grain|serving/.test(t) ? "face" : /edge[- ]grain|strips?/.test(t) ? "edge" : null) : null;
  const finish = /rubio|hard ?wax|hardwax/.test(t) ? "rubio-2c" : /osmo/.test(t) ? "osmo-polyx" : /water[- ]based/.test(t) ? "gf-high-performance" : /poly|urethane|varnish/.test(t) ? "arm-r-seal" : /danish/.test(t) ? "watco-danish" : /mineral oil|butcher block (?:oil|conditioner)/.test(t) ? "howard-bbc" : null;
  const cm = t.match(/\b(\d|one|two|three|four|five)\s+(?:designs?|options?|concepts?|versions?|ideas?)/);
  const concepts = Math.min(4, Math.max(1, cm ? num(cm[1]) ?? 3 : 3));
  const qm = t.match(/\b(?:make|build|batch of|set of)\s+(\d{1,3}|two|three|four|five|six|ten|twelve)\b(?! (?:people|seats|person))/);
  const qty = qm ? num(qm[1]) : null;
  return {
    kind, use, seats, lengthIn, widthIn, heightIn, species, accent, sellPrice, laborRate, qty: qty && qty > 1 && kind !== "table" ? qty : null,
    base, top, shape, legs, breadboard: /breadboard/.test(t), grain, finish, concepts, heard,
  };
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
