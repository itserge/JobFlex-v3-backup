// THE ROOF REPORT'S MATERIAL LIST AND ITS COST (2026-11-19). Owner: "add the material lists with pricing per local
// state, most popular, in the roof reports … and a bonus: pre-calculated material total cost that includes roofing
// material and all the flashings — 30 years or any basic new material with flashing and underlayment — so who orders
// the report sees approximately the material cost. Make it smart."
//
// Nothing here is a second price book. The list is THE ROOF ESTIMATOR'S OWN PACKAGE (lib/roofPackage/takeoff: the
// same quantities, the same rules, the same built-in 2026 prices) for a 30-year architectural shingle — or the
// membrane a flat roof calls for — with what is not roofing material left out (fascia boards, soffit vents, deck
// boards). Then it is put in the job's state:
//   · the STATE MATERIAL INDEX — how building-material prices in the state stand against the US average. It is the
//     Craftsman "Area Modification Factors" material column, averaged over the state's cities in the app's own city
//     table (docs/pricing-sources-cities.md, researched 2026-09-18). Materials move far less than labor: the lower 48
//     run 0.97–1.02, Alaska and Hawaii 1.17 (freight);
//   · the STATE'S SALES TAX (lib/pricing/salesTax — the state's base rate; a city or county may add its own), as its
//     own line, so the reader sees the price of the goods and the tax apart.
// The same roof in other materials (a Class 4 shingle, standing-seam metal, and what is on the roof now when that is
// neither) is priced the same way, as totals. The lines roofers in the state use most come from the brand ranking
// (lib/roofPackage/brands), with its reasons.
//
// THE CONTRACTOR'S COPY ONLY: a homeowner's copy never carries material cost. Pure — no database, no fetch.

import { BUILTIN_LISTS, VENT_TYPES, type RoofSystem } from "@/lib/roofPackage/catalog";
import { CLASS4_CREDIT_STATES, HAIL_STATES, STATE_NAME, rankBrandsFor, topPicks } from "@/lib/roofPackage/brands";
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

/** The month the built-in prices and the index were last read — printed beside every price. */
export const MATERIAL_PRICES_AS_OF = "2026";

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

export interface ReportMaterialOption {
  label: string;
  /** materials with the state's sales tax */
  total: number;
  why: string | null;
}

export interface ReportMaterials {
  /** "Architectural shingle · 30-yr" */
  system: string;
  wastePct: number;
  state: string | null;
  stateName: string | null;
  /** the state material index used (1 when the state is not known) */
  index: number;
  rows: ReportMaterialRow[];
  subtotal: number;
  /** the state's base sales-tax rate; null when the state is not known */
  taxRate: number | null;
  tax: number;
  total: number;
  /** the total over the roof's own squares (no waste) */
  perSquare: number;
  options: ReportMaterialOption[];
  brands: Array<{ name: string; why: string | null }>;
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
function packWords(l: PkgLine, family: RoofSystem["family"]): string | null {
  const n = l.name;
  if (l.unit === "square" && family === "asphalt" && /shingle/i.test(n) && !/underlayment/i.test(n)) return `${up(l.quantity * 3)} bundles`;
  if (/underlayment/i.test(n) && l.unit === "square") return `${up(l.quantity / 10)} ${up(l.quantity / 10) === 1 ? "roll" : "rolls"} of 10 sq`;
  if (/^Ice & water/i.test(n) && l.unit === "sq ft") return `${up(l.quantity / 200)} ${up(l.quantity / 200) === 1 ? "roll" : "rolls"} of 200 sq ft`;
  if (/^Drip edge/i.test(n)) return `${up(l.quantity / 10)} pieces of 10 ft`;
  if (/^Starter/i.test(n)) return `${up(l.quantity / 120)} ${up(l.quantity / 120) === 1 ? "bundle" : "bundles"} of 120 ft`;
  if (/^Hip & ridge cap/i.test(n)) return `${up(l.quantity / 25)} ${up(l.quantity / 25) === 1 ? "bundle" : "bundles"} of 25 ft`;
  if (/^Ridge vent/i.test(n)) return `${up(l.quantity / 4)} pieces of 4 ft`;
  if (/^Valley metal/i.test(n)) return `${up(l.quantity / 10)} pieces of 10 ft`;
  return null;
}

const sum = (rows: Array<{ total: number }>) => cents(rows.reduce((a, r) => a + r.total, 0));

/**
 * The material list for one measured roof, priced for its state, with the total — and the same roof in the other
 * materials worth a look there. Null when the roof's size is not known.
 */
export function reportMaterials(facts: RoofFacts, stateRaw: string | null | undefined, wastePct: number | null = null): ReportMaterials | null {
  if (!(facts.squares > 0)) return null;
  const st = (stateRaw ?? "").trim().toUpperCase();
  const state = st in STATE_MATERIAL_INDEX ? st : null;
  const index = state ? STATE_MATERIAL_INDEX[state] : 1;
  const taxRate = state && state in STATE_SALES_TAX ? STATE_SALES_TAX[state] : null;
  const priced = (lines: PkgLine[], family: RoofSystem["family"]): ReportMaterialRow[] =>
    lines
      .filter((l) => l.quantity > 0 && l.unitPrice > 0)
      .map((l) => {
        const each = cents(l.unitPrice * index);
        return { item: l.name, qty: r1(l.quantity), unit: l.unit, pack: packWords(l, family), each, total: cents(l.quantity * each), estimated: l.basis !== "measured" };
      });
  const withTax = (subtotal: number) => cents(subtotal * (1 + (taxRate ?? 0)));

  // The basic new roof: a 30-year architectural shingle; on a flat roof, the membrane the estimator opens on.
  const flat = isFlatRoof(facts);
  const basic = flat ? openingSystem(facts) : BUILTIN_LISTS.systems.find((s) => s.id === "architectural") ?? openingSystem(facts);
  const built = roofingMaterials(facts, basic, wastePct);
  const rows = priced(built.lines, basic.family);
  const subtotal = sum(rows);
  const tax = cents(subtotal * (taxRate ?? 0));
  const total = cents(subtotal + tax);

  // The same roof in other materials: what is on it now (when that is something else), a Class 4 shingle, metal.
  const options: ReportMaterialOption[] = [];
  const add = (sys: RoofSystem | undefined, why: string | null) => {
    if (!sys || sys.id === basic.id || options.some((o) => o.label === sys.label)) return;
    options.push({ label: sys.label, total: withTax(sum(priced(roofingMaterials(facts, sys, wastePct).lines, sys.family))), why });
  };
  const byId = (id: string) => BUILTIN_LISTS.systems.find((s) => s.id === id);
  if (!flat) {
    const now = openingSystem(facts);
    if (now.family !== "asphalt" && now.family !== "low-slope") add(now, `Like for like: ${(facts.existingMaterial ?? "this").toString().toLowerCase()} is on the roof now`);
    add(
      byId("impact_resistant"),
      state && CLASS4_CREDIT_STATES.has(state) ? `Class 4: insurers in ${STATE_NAME[state] ?? state} discount a hail-rated roof` : state && HAIL_STATES.has(state) ? "Class 4: made for hail country" : "Class 4 impact rated",
    );
    add(byId("standing_seam"), "The long-life upgrade");
  }

  const brands = topPicks(rankBrandsFor(basic.id, basic.family, state), 3).map((r) => ({ name: r.name, why: r.reasons[0] ?? null }));

  const stateName = state ? STATE_NAME[state] ?? state : null;
  const notes: string[] = [];
  notes.push(
    state
      ? `Prices: typical ${MATERIAL_PRICES_AS_OF} supplier prices${index !== 1 ? `, set for ${stateName} (materials there run ${index > 1 ? `${Math.round((index - 1) * 100)}% over` : `${Math.round((1 - index) * 100)}% under`} the US average)` : ` — ${stateName} runs at the US average for materials`}. Your supplier's price today will differ.`
      : `Prices: typical ${MATERIAL_PRICES_AS_OF} US supplier prices (the state is not known for this address). Your supplier's price today will differ.`,
  );
  if (taxRate != null) notes.push(taxRate > 0 ? `Sales tax: ${stateName}'s state rate, ${(taxRate * 100).toFixed(taxRate * 100 === Math.round(taxRate * 100) ? 0 : 2).replace(/0+$/, "").replace(/\.$/, "")}%. A city or county tax may add to it.` : `${stateName} has no state sales tax.`);
  notes.push(`Waste: ${built.wastePct}% is in the ${flat ? "membrane" : "shingle"} and underlayment quantities.`);
  if (!flat && !rows.some((r) => /^Valley metal/i.test(r.item)) && (estimateValleys(facts)?.count ?? 0) > 0) notes.push("Valleys: closed-cut, lined with the ice and water in the list. Open metal valleys would add valley metal.");
  if (!flat) notes.push("Not in the list: step and wall flashing where a roof meets a wall, skylight kits, replacement decking, and labor.");
  if (rows.some((r) => r.estimated)) notes.push("Quantities marked ~ rest on estimated lengths or assumed counts (ridges, hips, valleys, pipe boots): tape and count them before you order.");

  return { system: basic.label, wastePct: built.wastePct, state, stateName, index, rows, subtotal, taxRate, tax, total, perSquare: cents(total / facts.squares), options, brands, notes };
}
