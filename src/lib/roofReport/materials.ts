// THE ROOF REPORT'S MATERIALS: THREE CHOICES, AND THE LIST AND COST OF THE ONE RECOMMENDED (2026-11-19).
// Owner: "add the material lists with pricing per local state, most popular, in the roof reports … a bonus:
// pre-calculated material total cost that includes roofing material and all the flashings … so who orders the report
// sees approximately the material cost" — then, on the first sample: "showing better the materials recommended".
//
// Nothing here is a second price book. Every figure is THE ROOF ESTIMATOR'S OWN PACKAGE (lib/roofPackage/takeoff: the
// same quantities, the same rules, the same built-in 2026 prices), with what is not roofing material left out (fascia
// boards, soffit vents, deck boards). Then it is put in the job's state:
//   · the STATE MATERIAL INDEX — how building-material prices in the state stand against the US average. It is the
//     Craftsman "Area Modification Factors" material column, averaged over the state's cities in the app's own city
//     table (docs/pricing-sources-cities.md, researched 2026-09-18). Materials move far less than labor: the lower 48
//     run 0.97–1.02, Alaska and Hawaii 1.17 (freight);
//   · the STATE'S SALES TAX (lib/pricing/salesTax — the state's base rate; a city or county may add its own), as its
//     own line, so the reader sees the price of the goods and the tax apart.
//
// THE THREE CHOICES (Good / Better / Best, by what the material costs on THIS roof) — owner, 2026-11-19, on the first
// cards: "let's not use 25 years rule because nobody uses. Most of it they start from 30 years. To presidential. So
// let's do 30 years and presidential and metal." So: the 30-YEAR architectural shingle, the PRESIDENTIAL (designer)
// shingle, and standing-seam METAL. When the roof is tile, slate or shake now, that material takes the middle place
// (like for like — owner, 2026-09-14: a tile roof is priced as tile), down to the very material: a clay roof stays
// clay (2026-11-27). Then, owner 2026-11-27 ("check if roof reports are offering roof type materials based on what
// uses per state most popular … make it smart"), the state moves the middle place:
//   · where insurers discount a Class 4 roof or hail is heavy (lib/roofPackage/brands CLASS4_CREDIT_STATES,
//     HAIL_STATES — 18 states), the CLASS 4 shingle takes it;
//   · where tile is common (TILE_COMMON_STATES — California, Arizona, Nevada, Florida, from the sources there),
//     CONCRETE TILE takes it on a roof that is not tile.
// One is RECOMMENDED, and the report says why:
//   · like for like, when the roof is tile, metal, slate or shake now;
//   · else the Class 4 shingle in those 18 states;
//   · else the 30-year shingle — the roof most US houses get.
// When the aerial data does not say what the roof is, the roof's own photo is read for it (./photoMaterial) and the
// report says the material was read off the photo. The state's own note goes under the cards (brandHint).
// The recommended one is the one itemised. Each choice carries what it is, the life the trade rates it at and the
// line roofers in the state use most (the brand ranking, with its reasons). The life is how the TRADE speaks of each
// roof ("a 30-year shingle") — never a maker's warranty, and the report says so. No figure under 30 years is printed
// for a shingle (the owner's rule above).
//
// The choices (without a price) go in both copies; the list and every dollar figure are THE CONTRACTOR'S COPY ONLY.
// Pure — no database, no fetch.

import { BUILTIN_LISTS, VENT_TYPES, type RoofFamily, type RoofSystem } from "@/lib/roofPackage/catalog";
import { CLASS4_CREDIT_STATES, HAIL_STATES, STATE_NAME, TILE_COMMON_STATES, brandHint, rankBrandsFor, topPicks } from "@/lib/roofPackage/brands";
import { isFlatRoof } from "@/lib/roofPackage/flatRule";
import { buildRoofPackage, defaultSpecWith, estimateValleys, openingSystem, type PkgLine, type RoofFacts } from "@/lib/roofPackage/takeoff";
import { STATE_SALES_TAX } from "@/lib/pricing/salesTax";

/**
 * Building-material prices by state against the US average (1.00). The mean of the Craftsman material factor over
 * each state's cities in docs/pricing-sources-cities.md (306 cities, every state and DC; read 2026-09-18). Treat each
 * as about ±3%.
 */
export const STATE_MATERIAL_INDEX: Readonly<Record<string, number>> = {
  AK: 1.17, AL: 0.99, AR: 1.0, AZ: 1.01, CA: 1.02, CO: 1.02, CT: 1.02, DC: 1.02, DE: 1.0, FL: 1.01, GA: 1.0, HI: 1.17, IA: 0.99,
  ID: 1.0, IL: 1.0, IN: 0.98, KS: 0.99, KY: 1.0, LA: 1.0, MA: 1.02, MD: 1.02, ME: 1.0, MI: 0.99, MN: 1.0, MO: 0.99, MS: 0.97,
  MT: 1.0, NC: 1.01, ND: 1.0, NE: 1.0, NH: 1.0, NJ: 1.01, NM: 1.01, NV: 1.02, NY: 1.01, OH: 0.98, OK: 0.98, OR: 1.02, PA: 0.98,
  RI: 1.0, SC: 1.0, SD: 0.99, TN: 1.0, TX: 0.98, UT: 1.02, VA: 1.02, VT: 1.01, WA: 1.02, WI: 1.0, WV: 0.98, WY: 1.0,
};

/** The year the built-in prices and the index were last read — printed beside every price. */
export const MATERIAL_PRICES_AS_OF = "2026";

/**
 * What each roof system is, in a line a homeowner can read, and how long such a roof typically serves. The lives are
 * the ranges the trade quotes for a roof kept in normal condition; a maker's warranty is its own document.
 */
export const SYSTEM_FACTS: Readonly<Record<string, { life: string; traits: string[] }>> = {
  architectural: { life: "30 years", traits: ["The 30-year architectural shingle: layered, with a shadowed look", "The roof most US houses get: every supplier stocks it", "The widest choice of colours"] },
  three_tab: { life: "20 years", traits: ["Flat single-layer asphalt shingle", "The lowest first cost", "Thinner and lighter than an architectural shingle"] },
  impact_resistant: { life: "30 years and more", traits: ["Class 4: the top rating in the UL 2218 impact test", "A rubberised shingle that flexes under hail instead of cracking", "Looks like an architectural shingle"] },
  designer: { life: "50 years", traits: ["The premium shingle: thick, layered, cut to look like wood shake", "Heavier and longer-rated than a 30-year shingle", "Goes on like any shingle roof"] },
  standing_seam: { life: "50 years and more", traits: ["Steel panels locked together, no exposed fasteners", "Sheds rain and snow fast; no granules to lose", "Needs a crew that installs metal"] },
  metal_panel: { life: "30 to 40 years", traits: ["Ribbed steel panels screwed through the face", "The lowest-cost metal roof", "The screws and their washers are checked over the years"] },
  stone_coated_steel: { life: "40 to 70 years", traits: ["Steel pressed to look like tile or shake, coated in stone", "Light enough for most roof frames", "Walks and looks more like a shingle roof than bare metal"] },
  metal_shingle: { life: "40 to 60 years", traits: ["Small interlocking steel or aluminium shingles", "Light on the frame", "Reads as shingle or shake from the street"] },
  concrete_tile: { life: "50 years and more", traits: ["Heavy: the roof frame has to be built for it", "Does not burn or rot", "The underlayment below it is the part that ages"] },
  clay_tile: { life: "50 to 100 years", traits: ["Fired clay: the colour is in the tile, not on it", "Heavy: the roof frame has to be built for it", "Brittle underfoot: repairs take care"] },
  cedar_shake: { life: "20 to 40 years", traits: ["Split cedar: a natural, textured roof", "Wants air under it and regular care", "Check the fire rules where the house stands"] },
  cedar_shingle: { life: "20 to 35 years", traits: ["Sawn cedar: smoother and thinner than shake", "Wants air under it and regular care", "Check the fire rules where the house stands"] },
  synthetic_slate: { life: "40 to 50 years", traits: ["Moulded polymer that looks like slate", "A fraction of the weight of stone", "Many lines carry a Class 4 impact rating"] },
  synthetic_shake: { life: "40 to 50 years", traits: ["Moulded polymer that looks like cedar shake", "Does not rot or split", "Many lines carry a Class A fire rating"] },
  slate: { life: "75 years and more", traits: ["Natural stone: the longest-lived roof there is", "Very heavy: the roof frame has to be built for it", "Laid by slaters, not by every roofing crew"] },
  tpo: { life: "20 to 30 years", traits: ["White single-ply membrane with heat-welded seams", "Reflects the sun: a cooler roof", "The most installed flat roof today"] },
  epdm: { life: "20 to 30 years", traits: ["Black rubber membrane in wide sheets", "Few seams; takes cold well", "Seams and edges are glued or taped"] },
  pvc: { life: "20 to 30 years", traits: ["White single-ply membrane with heat-welded seams", "Stands up to grease and chemicals", "Dearer than TPO"] },
  mod_bit: { life: "15 to 20 years", traits: ["Asphalt sheets reinforced and laid in plies", "Tough underfoot", "A good match for a small flat section"] },
};

export interface ReportMaterialRow {
  item: string;
  qty: number;
  unit: string;
  /** how it is bought: "86 bundles", "20 pieces of 10 ft"; null when the unit is already that */
  pack: string | null;
  /** the unit price in this state */
  each: number;
  total: number;
  /** the quantity rests on an estimated length (ridge, hip, valley, eave) or an assumed count */
  estimated: boolean;
}

/** The list by where on the roof it goes. */
export interface ReportMaterialGroup {
  name: string;
  rows: ReportMaterialRow[];
  subtotal: number;
}

export type MaterialTier = "Good" | "Better" | "Best";

/** One way to roof this house — what both copies say of it. No money in it. */
export interface ReportMaterialChoice {
  id: string;
  label: string;
  family: RoofFamily;
  tier: MaterialTier;
  recommended: boolean;
  /** why it is on the page: "Recommended: …", "Like for like …", "The long-life upgrade" */
  why: string;
  /** typical service life, in words; null when not on file */
  life: string | null;
  traits: string[];
  /** the line roofers in the state use most for it, when the brand ranking has one */
  brand: string | null;
}

/** …and what it costs in material on this roof (the contractor's copy). */
export interface ReportMaterialOption extends ReportMaterialChoice {
  /** materials with the state's sales tax */
  total: number;
  perSquare: number;
}

export interface ReportMaterials {
  /** the system itemised below — the recommended choice */
  system: string;
  systemId: string;
  wastePct: number;
  state: string | null;
  stateName: string | null;
  /** the state material index used (1 when the state is not known) */
  index: number;
  rows: ReportMaterialRow[];
  groups: ReportMaterialGroup[];
  subtotal: number;
  /** the state's base sales-tax rate; null when the state is not known */
  taxRate: number | null;
  tax: number;
  total: number;
  /** the total over the roof's own squares (no waste) */
  perSquare: number;
  /** the three choices, cheapest first, the itemised one among them */
  options: ReportMaterialOption[];
  brands: Array<{ name: string; why: string | null }>;
  /** what the state asks of this roof that the choices alone do not say (lib/roofPackage/brands brandHint) */
  hint: string | null;
  notes: string[];
}

const cents = (n: number) => Math.round(n * 100) / 100;
const up = (n: number) => Math.ceil(n - 1e-9);
const r1 = (n: number) => Math.round(n * 10) / 10;

const INTAKE_VENTS: ReadonlySet<string> = new Set(VENT_TYPES.filter((v) => v.role === "intake").map((v) => v.id));

/** The estimator's material lines for this roof on a given system, at a given waste — roofing material only. */
function roofingMaterials(facts: RoofFacts, sys: RoofSystem, wastePct: number | null): { lines: PkgLine[]; wastePct: number } {
  const base = defaultSpecWith(facts, BUILTIN_LISTS, sys);
  const waste = wastePct != null && sys.family !== "low-slope" ? wastePct : base.wastePct;
  const spec = {
    ...base,
    wastePct: waste,
    // not roofing material: the fascia boards behind the drip edge, soffit vents, replacement deck boards
    fasciaOn: false,
    vents: base.vents.filter((v) => !INTAKE_VENTS.has(v.id)),
    plywoodSheets: 0,
    plywoodSqft: 0,
    custom: [],
  };
  return { lines: buildRoofPackage(spec, facts).materials, wastePct: waste };
}

/** How a line is bought, in words, when its unit is not already that. */
function packWords(l: PkgLine, family: RoofFamily): string | null {
  const n = l.name;
  const count = (q: number, one: string, many: string) => `${up(q)} ${up(q) === 1 ? one : many}`;
  if (l.unit === "square" && family === "asphalt" && /shingle/i.test(n) && !/underlayment/i.test(n)) return `${up(l.quantity * 3)} bundles`;
  if (/underlayment/i.test(n) && l.unit === "square") return `${count(l.quantity / 10, "roll", "rolls")} of 10 sq`;
  if (/^Ice & water/i.test(n) && l.unit === "sq ft") return `${count(l.quantity / 200, "roll", "rolls")} of 200 sq ft`;
  if (/^Drip edge/i.test(n)) return `${up(l.quantity / 10)} pieces of 10 ft`;
  if (/^Starter/i.test(n)) return `${count(l.quantity / 120, "bundle", "bundles")} of 120 ft`;
  if (/^Hip & ridge cap/i.test(n)) return `${count(l.quantity / 25, "bundle", "bundles")} of 25 ft`;
  if (/^Ridge vent/i.test(n)) return `${up(l.quantity / 4)} pieces of 4 ft`;
  if (/^Valley metal/i.test(n)) return `${up(l.quantity / 10)} pieces of 10 ft`;
  return null;
}

/** Where on the roof a line goes — the list is read in that order. */
const GROUPS: Array<{ name: string; test: (item: string) => boolean }> = [
  { name: "Water protection", test: (n) => /underlayment|^Ice & water|^Valley/i.test(n) },
  { name: "Edges", test: (n) => /^Drip edge|^Starter|coping|edge metal|gravel stop/i.test(n) },
  { name: "Ridges and hips", test: (n) => /^Hip & ridge cap|^Ridge vent|ridge/i.test(n) },
  { name: "Flashings and openings", test: (n) => /pipe boot|chimney|step flashing|apron|counter|curb|drain|scupper|vent|skylight/i.test(n) },
  { name: "Fasteners and sealant", test: (n) => /nail|fastener|sealant|caulk|adhesive|screw|plate/i.test(n) },
];

function grouped(rows: ReportMaterialRow[], systemLabel: string): ReportMaterialGroup[] {
  const by = new Map<string, ReportMaterialRow[]>();
  const put = (name: string, r: ReportMaterialRow) => by.set(name, [...(by.get(name) ?? []), r]);
  for (const r of rows) {
    // the roof covering itself leads, whatever its name
    if (r.item === systemLabel || r.item.startsWith(systemLabel)) put("Roof covering", r);
    else put(GROUPS.find((g) => g.test(r.item))?.name ?? "Roof covering", r);
  }
  const order = ["Roof covering", ...GROUPS.map((g) => g.name)];
  return order.filter((n) => by.has(n)).map((name) => ({ name, rows: by.get(name)!, subtotal: cents(by.get(name)!.reduce((a, r) => a + r.total, 0)) }));
}

const sum = (rows: Array<{ total: number }>) => cents(rows.reduce((a, r) => a + r.total, 0));
const stateOf = (raw: string | null | undefined) => {
  const st = (raw ?? "").trim().toUpperCase();
  return st in STATE_MATERIAL_INDEX ? st : null;
};

/**
 * The ways to roof this house worth putting before its owner: up to three, each with why it is there, and which one
 * is recommended. No prices — reportMaterials adds them and puts the three in order of cost.
 */
function pickSystems(facts: RoofFacts, state: string | null): Array<{ sys: RoofSystem; why: string; recommended: boolean }> {
  const byId = (id: string) => BUILTIN_LISTS.systems.find((s) => s.id === id);
  const now = openingSystem(facts);
  if (isFlatRoof(facts)) {
    // a flat roof: the membrane it opens on, and the two other common ones
    const ids = [now.id, "tpo", "mod_bit", "epdm"].filter((id, i, a) => a.indexOf(id) === i);
    return ids
      .map((id) => byId(id))
      .filter((s): s is RoofSystem => !!s && (s.family === "low-slope" || s.id === now.id))
      .slice(0, 3)
      .map((sys) => ({ sys, recommended: sys.id === now.id, why: sys.id === now.id ? "Recommended: the membrane this flat roof calls for" : "Another membrane for a flat roof" }));
  }
  // The owner's three: the 30-year shingle, the Presidential shingle, metal.
  const arch = byId("architectural"), presidential = byId("designer"), seam = byId("standing_seam");
  const likeForLike = now.family !== "asphalt" && now.family !== "low-slope";
  const stateName = state ? STATE_NAME[state] ?? state : null;
  // Where insurers discount a Class 4 roof or hail is heavy, the Class 4 shingle takes the Presidential's place — and on
  // a shingle roof it is the one recommended (owner, 2026-11-27: "make it smart").
  const credit = !!state && CLASS4_CREDIT_STATES.has(state);
  const class4 = state && (credit || HAIL_STATES.has(state)) ? byId("impact_resistant") : undefined;
  // Where tile is common (TILE_COMMON_STATES, sourced), concrete tile takes the middle place on a roof that is not tile.
  const tileHere = state && TILE_COMMON_STATES.has(state) && now.family !== "tile" ? byId("concrete_tile") : undefined;
  // what is on the roof now, in words: EagleView's "roof_material_tile" reads "tile"
  const word = (facts.existingMaterial ?? "").replace(/^(roof_)?material_?/i, "").replace(/_/g, " ").trim().toLowerCase();
  const is = (sys: RoofSystem) => (facts.existingMaterialFrom === "photo" ? `the roof photo shows ${word || sys.label.toLowerCase()}` : `the roof is ${word || sys.label.toLowerCase()} now`);
  const out: Array<{ sys: RoofSystem; why: string; recommended: boolean }> = [];
  const class4Leads = !!class4 && !likeForLike;
  if (arch)
    out.push({
      sys: arch,
      recommended: !likeForLike && !class4Leads,
      why: likeForLike ? "The lower-cost switch to a 30-year shingle" : class4Leads ? "The lower-cost 30-year shingle" : "Recommended: the 30-year shingle most US houses get, and the best value",
    });
  // the middle place: what is on the roof now when that is tile, slate or shake; else the Class 4 shingle in hail
  // country, concrete tile where tile is common, the Presidential shingle everywhere else
  if (likeForLike && now.id !== seam?.id) out.push({ sys: now, recommended: true, why: `Recommended: like for like — ${is(now)}` });
  else if (class4)
    out.push({
      sys: class4,
      recommended: class4Leads,
      why: class4Leads
        ? credit
          ? `Recommended: ${stateName} offers insurance discounts or grants for it`
          : `Recommended: ${stateName} is hail country — a Class 4 shingle stands up to hail`
        : "The hail-rated shingle (Class 4)",
    });
  else if (tileHere) out.push({ sys: tileHere, recommended: false, why: `A common roof in ${stateName}: concrete tile` });
  else if (presidential) out.push({ sys: presidential, recommended: false, why: "The premium shingle, for the look of shake" });
  if (seam) out.push({ sys: seam, recommended: likeForLike && now.id === seam.id, why: likeForLike && now.id === seam.id ? `Recommended: like for like — ${is(seam)}` : "The long-life upgrade" });
  return out.slice(0, 3);
}

/** The line roofers in the state use most for a system — its name, when the brand ranking has one. */
const topBrand = (sys: RoofSystem, state: string | null): string | null => topPicks(rankBrandsFor(sys.id, sys.family, state), 1)[0]?.name ?? null;

/**
 * The ways to roof this house, without a price — what the homeowner's copy shows. Cheapest material first, so the
 * order is the contractor's copy's.
 */
export function reportChoices(facts: RoofFacts, stateRaw: string | null | undefined, wastePct: number | null = null): ReportMaterialChoice[] {
  return (reportMaterials(facts, stateRaw, wastePct)?.options ?? []).map((o) => ({ id: o.id, label: o.label, family: o.family, tier: o.tier, recommended: o.recommended, why: o.why, life: o.life, traits: o.traits, brand: o.brand }));
}

/**
 * The three choices priced for the roof's state, and the material list with its total for the recommended one. Null
 * when the roof's size is not known.
 */
export function reportMaterials(facts: RoofFacts, stateRaw: string | null | undefined, wastePct: number | null = null): ReportMaterials | null {
  if (!(facts.squares > 0)) return null;
  const state = stateOf(stateRaw);
  const index = state ? STATE_MATERIAL_INDEX[state] : 1;
  const taxRate = state && state in STATE_SALES_TAX ? STATE_SALES_TAX[state] : null;
  const priced = (lines: PkgLine[], family: RoofFamily): ReportMaterialRow[] =>
    lines
      .filter((l) => l.quantity > 0 && l.unitPrice > 0)
      .map((l) => {
        const each = cents(l.unitPrice * index);
        return { item: l.name, qty: r1(l.quantity), unit: l.unit, pack: packWords(l, family), each, total: cents(l.quantity * each), estimated: l.basis !== "measured" };
      });
  const withTax = (subtotal: number) => cents(subtotal * (1 + (taxRate ?? 0)));

  const picks = pickSystems(facts, state);
  if (!picks.length) return null;
  const built = picks.map((p) => {
    const b = roofingMaterials(facts, p.sys, wastePct);
    const rows = priced(b.lines, p.sys.family);
    return { ...p, rows, wastePct: b.wastePct, subtotal: sum(rows) };
  });
  // Good / Better / Best by what the material costs on this roof.
  const tiers: MaterialTier[] = built.length === 1 ? ["Good"] : built.length === 2 ? ["Good", "Best"] : ["Good", "Better", "Best"];
  const ordered = [...built].sort((a, b) => a.subtotal - b.subtotal);
  const options: ReportMaterialOption[] = ordered.map((b, i) => ({
    id: b.sys.id,
    label: b.sys.label,
    family: b.sys.family,
    tier: tiers[i],
    recommended: b.recommended,
    why: b.why,
    life: SYSTEM_FACTS[b.sys.id]?.life ?? null,
    traits: SYSTEM_FACTS[b.sys.id]?.traits ?? [],
    brand: topBrand(b.sys, state),
    total: withTax(b.subtotal),
    perSquare: cents(withTax(b.subtotal) / facts.squares),
  }));

  // The recommended one is the one itemised.
  const main = built.find((b) => b.recommended) ?? built[0];
  const flat = main.sys.family === "low-slope";
  const rows = main.rows;
  const subtotal = main.subtotal;
  const tax = cents(subtotal * (taxRate ?? 0));
  const total = cents(subtotal + tax);
  const brands = topPicks(rankBrandsFor(main.sys.id, main.sys.family, state), 3).map((r) => ({ name: r.name, why: r.reasons[0] ?? null }));

  const stateName = state ? STATE_NAME[state] ?? state : null;
  const pct = (rate: number) => `${(rate * 100).toFixed(3).replace(/0+$/, "").replace(/\.$/, "")}%`;
  const notes: string[] = [];
  notes.push(
    state
      ? `Prices: typical ${MATERIAL_PRICES_AS_OF} supplier prices${index !== 1 ? `, set for ${stateName} (materials there run ${index > 1 ? `${Math.round((index - 1) * 100)}% over` : `${Math.round((1 - index) * 100)}% under`} the US average)` : ` — ${stateName} runs at the US average for materials`}. Your supplier's price today will differ.`
      : `Prices: typical ${MATERIAL_PRICES_AS_OF} US supplier prices (the state is not known for this address). Your supplier's price today will differ.`,
  );
  if (taxRate != null) notes.push(taxRate > 0 ? `Sales tax: ${stateName}'s state rate, ${pct(taxRate)}. A city or county tax may add to it.` : `${stateName} has no state sales tax.`);
  notes.push(`Waste: ${main.wastePct}% is in the ${flat ? "membrane" : "roof covering"} and underlayment quantities.`);
  if (!flat && !rows.some((r) => /^Valley metal/i.test(r.item)) && (estimateValleys(facts)?.count ?? 0) > 0) notes.push("Valleys: closed-cut, lined with the ice and water in the list. Open metal valleys would add valley metal.");
  if (!flat) notes.push("Not in the list: step and wall flashing where a roof meets a wall, skylight kits, replacement decking, and labor.");
  if (rows.some((r) => r.estimated)) notes.push("Quantities marked ~ rest on estimated lengths or assumed counts (ridges, hips, valleys, pipe boots): tape and count them before you order.");

  return {
    system: main.sys.label,
    systemId: main.sys.id,
    wastePct: main.wastePct,
    state,
    stateName,
    index,
    rows,
    groups: grouped(rows, main.sys.label),
    subtotal,
    taxRate,
    tax,
    total,
    perSquare: cents(total / facts.squares),
    options,
    brands,
    // the Class 4 shingle recommended where insurers discount it: the note says what to ask (brandHint's "worth
    // offering" is said already by the card)
    hint:
      main.sys.id === "impact_resistant" && state && CLASS4_CREDIT_STATES.has(state)
        ? `${stateName} has insurance discounts or grants for a Class 4 roof — the homeowner's insurer can say what it takes off.`
        : brandHint(main.sys.id, state)?.text ?? null,
    notes,
  };
}
