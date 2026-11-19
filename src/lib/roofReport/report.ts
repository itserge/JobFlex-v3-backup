// THE ROOF REPORT — WHAT IT SAYS. First built 2026-11-13 around the facet drawing; REBUILT 2026-11-19 without it.
// Owner: "lets forget about roof diagram because its not good in roofing estimator. lets make professional roof report
// without diagram, just good polished pic of the roof" — then: "add the material lists with pricing per local state …
// pre-calculated material total cost … so who orders the report sees approximately the material cost."
//
// One measured roof turned into the report's content: the cover's figures (beside the aerial photo, which the server
// makes — ./picture), the roof's lines by length, the waste table, the material list priced for the state (the
// contractor's copy only — ./materials), the facts about the roof and how it was measured. No drawing of the roof:
// no faces, no lines over the photo, no outline. Pure — the PDF (lib/pdf/RoofReportPdf) lays it out; the server
// (./server) loads what it reads.
//
// Where each number comes from, so the report never claims more than it knows:
//   · the roof's area, squares and main pitch: the measurement itself (EagleView's, or Google's estimate where
//     EagleView had none) — the same figures the roof page shows;
//   · eaves and rakes: the building's outline and the roof's shape; ridges, hips and valleys: ESTIMATED from the
//     outline, the shape and the number of faces (lib/roofPackage/takeoff — the very figures the estimator prices
//     with). Nothing was traced line by line, and the report says so beside them;
//   · the waste, the squares to order and the material list: arithmetic on those, with the rule beside each.

import type { InstantStructure } from "@/lib/eagleview";
import { isFlatRoof } from "@/lib/roofPackage/flatRule";
import { estimateEdges, estimateValleys, type RoofFacts } from "@/lib/roofPackage/takeoff";
import { reportMaterials, type ReportMaterials } from "./materials";

export type RoofReportCopy = "contractor" | "homeowner";

export interface RoofReportCompany {
  name: string;
  phone: string | null;
  website: string | null;
  address: string | null;
  /** PNG/JPEG data URL, or null (no logo printed) */
  logoSrc: string | null;
}

export interface RoofReportInput {
  copy: RoofReportCopy;
  measurement: { id: string; address: string | null; city: string | null; state: string | null; zip: string | null; measuredAt: Date };
  /** the figures the roof page shows for this measurement (lib/roofDiagram/instantTotals rowFigures) */
  figures: { areaSqft: number | null; squares: number | null; pitch: string | null; facetCount: number | null };
  /** whose measurement the area is */
  source: "eagleview" | "google";
  /** the building the measurement counts — its classifiers and eave heights; null when the answer carried none */
  main: InstantStructure | null;
  /** the estimator's facts for this roof; null when its size is not known */
  facts: RoofFacts | null;
  /** the job's state, two letters, for the material prices; null when not known */
  state: string | null;
  /** the aerial photo on the cover: whose it is, when it was flown, how much ground it shows across */
  photo: { from: "eagleview" | "google" | null; date: string | null; widthFt: number | null };
  /** when the imagery behind the measurement was flown, when the answer said */
  imageryDate: string | null;
  company: RoofReportCompany;
  /** when the report is made */
  now: Date;
}

export interface WasteRow {
  pct: number;
  areaSqft: number;
  squares: number;
  suggested: boolean;
}

export type RoofLineKey = "eave" | "rake" | "ridge" | "hip" | "valley";

export interface RoofReportData {
  copy: RoofReportCopy;
  number: string;
  dateWords: string;
  company: RoofReportCompany;
  address: { line1: string; line2: string };
  /** the headline: total roof area, squares, main pitch, faces, stories, footprint */
  headline: { areaSqft: number; squares: number; pitch: string; facets: number | null; stories: number | null; footprintSqft: number | null; areaFrom: "eagleview" | "google" };
  /** squares to order at the suggested waste, rounded up to a third */
  orderSquares: number;
  suggestedWastePct: number;
  roofAgeYears: number | null;
  /** the roof's lines by kind; empty when the roof's outline and size leave nothing to estimate from */
  lines: Array<{ key: RoofLineKey; words: string; feet: number; count: number | null; use: string }>;
  /** true: the lines are estimates (always, until a delivered full report gives measured ones) */
  linesEstimated: boolean;
  waste: WasteRow[];
  /** the material list priced for the state — the contractor's copy only */
  materials: ReportMaterials | null;
  facts: Array<{ label: string; value: string }>;
  eaves: Array<{ side: string; feet: number }>;
  checkOnSite: string[];
  howMeasured: string[];
  photo: { from: "eagleview" | "google" | null; date: string | null; widthFt: number | null };
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const whole = (n: number) => Math.round(n).toLocaleString("en-US");
/** squares rounded UP to the nearest third — the way shingles are bought (three bundles a square) */
export const squaresToThird = (sqft: number): number => Math.ceil((sqft / 100) * 3 - 1e-9) / 3;
export const squaresWords = (sq: number): string => {
  const w = Math.floor(sq + 1e-9);
  const thirds = Math.round((sq - w) * 3);
  return thirds === 0 ? String(w) : `${w ? `${w} ` : ""}${thirds}/3`;
};

/**
 * The waste a roof's cuts ask for: 5% on a flat roof; on a pitched one 10% for a gable, 12% for a hip (11% when the
 * shape is neither or not known), and three quarters of a point more for every valley — 20% at most.
 */
export function suggestedWaste(facts: RoofFacts | null): number {
  if (!facts) return 12;
  if (isFlatRoof(facts)) return 5;
  const shape = (facts.shape ?? "").toLowerCase();
  const base = shape.includes("hip") ? 12 : shape.includes("gable") ? 10 : 11;
  const valleys = estimateValleys(facts)?.count ?? 0;
  return Math.min(20, base + Math.round(valleys * 0.75));
}

/** The waste table: the area and the squares (to a third) at 0–20%, the suggested waste among them. */
export function wasteTable(areaSqft: number, suggested: number): WasteRow[] {
  const pcts = [...new Set([0, 5, 10, suggested, 15, 20])].sort((a, b) => a - b);
  return pcts.map((pct) => {
    const area = areaSqft * (1 + pct / 100);
    return { pct, areaSqft: Math.round(area), squares: squaresToThird(area), suggested: pct === suggested };
  });
}

const CLASS_WORDS = (v: string | null): string | null => {
  if (!v) return null;
  const t = v.replace(/^(roof_)?(occlusion|tree_overhang|roof_material|material|roof_condition|condition|roof_shape|shape)_?/i, "").replace(/_/g, " ").trim();
  // EagleView's "no_roof_occlusion" / "no_tree_overhang" read as a plain "None".
  if (/^no (roof )?(occlusion|tree overhang)$/i.test(t) || /^none$/i.test(t)) return "None";
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : null;
};

/** Stories from the eave height: a storey is about 10 ft; a single-storey eave sits near 9–12 ft. */
export function storiesFromEave(eaveFt: number | null): number | null {
  if (eaveFt == null || !(eaveFt > 0)) return null;
  return eaveFt <= 14 ? 1 : eaveFt <= 24 ? 2 : 3;
}

const SIDE_WORDS: Record<string, string> = { N: "North", E: "East", S: "South", W: "West" };

const LINE_WORDS: Record<RoofLineKey, { words: string; use: string }> = {
  eave: { words: "Eaves", use: "Drip edge, starter strip, ice and water, gutters" },
  rake: { words: "Rakes", use: "Drip edge, starter strip" },
  ridge: { words: "Ridges", use: "Ridge cap, ridge vent" },
  hip: { words: "Hips", use: "Hip cap" },
  valley: { words: "Valleys", use: "Valley lining, ice and water" },
};

export function roofReportData(input: RoofReportInput): RoofReportData {
  const { measurement: m, company, copy, main, facts, figures } = input;
  const areaSqft = figures.areaSqft && figures.areaSqft > 0 ? figures.areaSqft : figures.squares && figures.squares > 0 ? figures.squares * 100 : facts ? facts.squares * 100 : 0;
  const pitch = figures.pitch ?? "—";
  const suggested = suggestedWaste(facts);
  const waste = wasteTable(areaSqft, suggested);
  const orderSquares = waste.find((w) => w.suggested)!.squares;
  const eaveHeights = main?.eaveHeightFt ? Object.values(main.eaveHeightFt).filter((n) => typeof n === "number" && n > 0) : [];
  const eaveMax = eaveHeights.length ? Math.max(...eaveHeights) : null;
  const flat = facts ? isFlatRoof(facts) : false;

  // The lines, as the estimator has them.
  const edges = facts ? estimateEdges(facts) : null;
  const valleys = facts ? estimateValleys(facts) : null;
  const lines: RoofReportData["lines"] = [];
  const line = (key: RoofLineKey, feet: number | null | undefined, count: number | null = null) => {
    if (feet != null && feet >= 0.5) lines.push({ key, ...LINE_WORDS[key], feet: Math.round(feet), count });
  };
  if (edges) {
    line("eave", edges.eaveFt);
    line("rake", edges.rakeFt);
    line("ridge", edges.ridgeFt);
    line("hip", edges.hipFt);
    line("valley", valleys?.totalFt ?? edges.valleyFt, valleys && valleys.count > 0 ? valleys.count : null);
  }

  const facts2: Array<{ label: string; value: string }> = [];
  const add = (label: string, value: string | null | undefined) => {
    if (value) facts2.push({ label, value });
  };
  add("Roofing now", CLASS_WORDS(main?.material ?? null));
  add("Condition", CLASS_WORDS(main?.conditionRating ?? null));
  add("Roof age", main?.roofAgeYears != null ? `About ${Math.round(main.roofAgeYears)} years` : null);
  add("Roof shape", CLASS_WORDS(main?.shape ?? null));
  add("Chimney", main?.chimney == null ? null : main.chimney ? "Yes" : "None seen");
  add("Solar panels", main?.solarPanels == null ? null : main.solarPanels ? "Yes" : "None");
  add("Rooftop AC units", main?.rooftopAcCount == null ? null : main.rooftopAcCount === 0 ? "None" : String(main.rooftopAcCount));
  add("Trees over the roof", CLASS_WORDS(main?.treeOverhang ?? null));
  add("Roof hidden from above", CLASS_WORDS(main?.occlusion ?? null));
  add("Footprint", main?.footprintSqft ? `${whole(main.footprintSqft)} sq ft on the ground` : null);
  const eaves = main?.eaveHeightFt ? Object.entries(main.eaveHeightFt).filter(([, v]) => typeof v === "number" && v > 0).map(([k, v]) => ({ side: SIDE_WORDS[k.toUpperCase()] ?? k, feet: r1(v) })) : [];
  const stories = storiesFromEave(eaveMax) ?? facts?.storeys ?? null;

  const checkOnSite: string[] = [];
  checkOnSite.push("How many layers come off, and the decking under them (soft spots, delamination).");
  if (lines.length && !flat) checkOnSite.push("The ridge, hip and valley lengths: they are estimated from the roof's outline, shape and number of faces. Tape the ones your order rests on.");
  if (main?.chimney) checkOnSite.push("The chimney: its cricket, counter-flashing and cap.");
  checkOnSite.push("Pipe boots, vents and skylights: count them. A photo from above does not show them all.");
  if (!flat && ((stories ?? 1) >= 2 || (figures.facetCount ?? 0) >= 8)) checkOnSite.push("Where a roof meets a wall: step and wall flashing are not measured here, and whether the siding comes off to flash it.");
  if (main?.treeOverhang && /major|minor/i.test(main.treeOverhang)) checkOnSite.push("Trees hang over part of the roof: the edges under them were not seen from above.");
  checkOnSite.push("Gutters, and whether they come off for the drip edge.");

  const howMeasured: string[] = [];
  howMeasured.push(
    input.source === "eagleview"
      ? `Total area and main pitch: EagleView's aerial measurement of the roof${input.imageryDate ? ` (imagery of ${input.imageryDate})` : ""}.`
      : "Total area and main pitch: an estimate from Google's aerial 3D data. EagleView had no measurement for this address, so treat the area as approximate.",
  );
  if (lines.length) {
    howMeasured.push(
      flat
        ? "The roof's edge: the building's outline."
        : `Eaves and rakes: the building's outline and the roof's shape. Ridges, hips and valleys: estimated from the outline, the shape${figures.facetCount ? ` and the roof's ${figures.facetCount} faces` : ""}, on the generous side. They were not traced line by line.`,
    );
  }
  howMeasured.push(`Waste and squares: arithmetic on the area. ${suggested}% is suggested for this roof's shape and cuts.`);
  if (input.photo.from) howMeasured.push(`The photo: ${input.photo.from === "eagleview" ? "EagleView's" : "Google's"} aerial picture${input.photo.date ? `, flown ${input.photo.date}` : ""}, cropped to the house and sharpened. Nothing is drawn on it.`);
  howMeasured.push("Measured from above: confirm on site before ordering.");

  const placeLine = [m.city, [m.state, m.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return {
    copy,
    number: `RR-${String(input.now.getFullYear()).slice(2)}-${m.id.slice(-6).toUpperCase()}`,
    dateWords: input.now.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
    company,
    address: { line1: m.address?.trim() || "Address not given", line2: placeLine },
    headline: { areaSqft: Math.round(areaSqft), squares: Math.round((areaSqft / 100) * 10) / 10, pitch, facets: figures.facetCount ?? null, stories, footprintSqft: main?.footprintSqft ? Math.round(main.footprintSqft) : null, areaFrom: input.source },
    orderSquares,
    suggestedWastePct: suggested,
    roofAgeYears: main?.roofAgeYears ?? null,
    lines,
    linesEstimated: true,
    waste,
    materials: copy === "contractor" && facts ? reportMaterials(facts, input.state, suggested) : null,
    facts: facts2,
    eaves,
    checkOnSite,
    howMeasured,
    photo: input.photo,
  };
}
