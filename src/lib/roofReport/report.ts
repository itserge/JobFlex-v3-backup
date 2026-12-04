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
//   · the roof's area, squares, main pitch, facet count and eave heights (so its stories): EagleView's measurement —
//     its own pitch first (owner, 2026-11-20, on his own house: "make sure it gives EagleView accurate data"); the
//     height map's pitch, when EagleView gave none, and said so; Google's estimate where EagleView had no measurement.
//     A report is made only once EagleView's details are in (lib/roofInstantFinish) — when one is still missing the
//     report says which, and is not kept;
//   · eaves and rakes: the building's outline and the roof's shape; ridges, hips and valleys: ESTIMATED from the
//     outline, the shape and the number of faces (lib/roofPackage/takeoff — the very figures the estimator prices
//     with). Nothing was traced line by line, and the report says so beside them;
//   · the waste, the squares to order and the material list: arithmetic on those, with the rule beside each.

import type { InstantStructure } from "@/lib/eagleview";
import { isFlatRoof } from "@/lib/roofPackage/flatRule";
import { estimateEdges, estimateValleys, outlineFeet, simplifyOutline, type RoofFacts } from "@/lib/roofPackage/takeoff";
import { reportChoices, reportMaterials, type ReportMaterialChoice, type ReportMaterials } from "./materials";

export type RoofReportCopy = "contractor" | "homeowner";

export interface RoofReportCompany {
  name: string;
  phone: string | null;
  website: string | null;
  address: string | null;
  /** PNG/JPEG data URL, or null (no logo printed) */
  logoSrc: string | null;
  /** the shop's own brand colour, already made readable (lib/brandColor); null: the report's own accent */
  accent?: string | null;
}

/** One roof face as Google's 3D data reads it: how steep, which way it looks, how big — and where, when known. */
export interface RoofFaceReading {
  pitchDegrees: number;
  azimuthDegrees: number;
  areaMeters2: number;
  centerLat?: number;
  centerLng?: number;
  planeHeightAtCenterMeters?: number | null;
}

/** Whose the main pitch is: EagleView's, the roof's height map's, or Google's estimate. */
export type PitchFrom = "eagleview" | "measured" | "google";

export interface RoofReportInput {
  copy: RoofReportCopy;
  measurement: { id: string; address: string | null; city: string | null; state: string | null; zip: string | null; measuredAt: Date };
  /** the measurement's figures (lib/roofDiagram/instantTotals rowFigures), the pitch EagleView's own when it gave one */
  figures: { areaSqft: number | null; squares: number | null; pitch: string | null; facetCount: number | null };
  /** whose the pitch is; and the other reading when the two differ by a whole step (said beside it, never hidden) */
  pitchFrom?: PitchFrom | null;
  pitchOther?: { label: string; from: PitchFrom } | null;
  /** the eaves' height above the ground as the roof's height map reads it, feet — for a roof EagleView gave none for */
  eaveFromHeightsFt?: number | null;
  /** EagleView's packs still not delivered when the report was made (lib/eagleview PD_PACK ids); empty when all in */
  waiting?: string[];
  /** true: those packs were ordered over an hour ago and are not coming — said so, not "open it again later" */
  waitingGone?: boolean;
  /** whose measurement the area is */
  source: "eagleview" | "google";
  /** the building the measurement counts — its classifiers and eave heights; null when the answer carried none */
  main: InstantStructure | null;
  /** the estimator's facts for this roof; null when its size is not known */
  facts: RoofFacts | null;
  /** the job's state, two letters, for the material prices; null when not known */
  state: string | null;
  /**
   * the aerial photo on the cover: whose it is, when it was flown, how much ground it shows across. "sample": the
   * public sample report's house, which is drawn — its pictures are never called anybody's aerial photo.
   */
  photo: { from: PhotoFrom | null; date: string | null; widthFt: number | null };
  /** when the imagery behind the measurement was flown, when the answer said */
  imageryDate: string | null;
  /** the roof's faces as Google's 3D data reads them, when a reading is on file — for "which way the roof faces" */
  faces?: RoofFaceReading[] | null;
  /** other buildings on the lot that the measurement saw and this report does not cover */
  others?: { count: number; sqft: number | null } | null;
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
export type PhotoFrom = "eagleview" | "google" | "sample";
/** Whose picture it is, as a caption says it. */
export const photoCredit = (from: PhotoFrom | null, date: string | null): string =>
  from === "sample" ? "A sample house, drawn for this sample report" : `${from === "eagleview" ? "EagleView" : "Google"} aerial photo${date ? `, flown ${date}` : ""}`;

/**
 * THE ROOF AT A GLANCE (2026-11-19, owner on the first sample: "something else that would replace that we don't have
 * diagram … make it smart and better"). What a drawing would have told the reader, said in figures that cannot be
 * drawn wrong: how big the building is, how steep and how tall the roof, how cut-up, what shape it is in, which way
 * its faces look.
 */
export interface RoofGlance {
  /** the building's footprint as a box along its own walls, and the way round it */
  dimensions: { lengthFt: number; widthFt: number; perimeterFt: number | null } | null;
  pitch: { label: string; rise: number | null; degrees: number | null; words: string | null; note: string | null };
  /** 1 simple … 4 very cut-up */
  complexity: { level: 1 | 2 | 3 | 4; words: string; why: string; means: string } | null;
  /** 1 poor … 4 excellent; null when the answer's word is not one of the four */
  condition: { words: string; level: 1 | 2 | 3 | 4 | null } | null;
  /** the pitched roof by the way its faces look: eight directions, north first, clockwise; shares add to 1 */
  facing: Array<{ dir: string; words: string; share: number }> | null;
  /** the roof by steepness, flattest first; shares add to 1 */
  steepness: Array<{ words: string; range: string; share: number }> | null;
  others: { count: number; sqft: number | null } | null;
}

/** How a roofer speaks of a pitch, and what it means for the job (the estimator's own steps — pitchLaborFactor). */
export function pitchWords(rise: number | null): { words: string; note: string } | null {
  if (rise == null || !Number.isFinite(rise)) return null;
  if (rise < 2) return { words: "Flat", note: "Takes a membrane, not shingles" };
  if (rise < 4) return { words: "Low slope", note: "Shingles need a full ice-and-water or double underlayment here" };
  if (rise <= 7) return { words: "Walkable", note: "A crew works on it without roof jacks" };
  if (rise <= 9) return { words: "Steep", note: "Roof jacks and harnesses; slower to lay" };
  return { words: "Very steep", note: "Staging and harnesses throughout; the slowest to lay" };
}

/** The building as a box along its own walls: the smallest rectangle that holds the outline. Feet, longer side first. */
export function buildingBox(outline: ReadonlyArray<{ lat: number; lng: number }> | null | undefined): { lengthFt: number; widthFt: number } | null {
  if (!outline || outline.length < 4) return null;
  const pts = simplifyOutline(outlineFeet(outline));
  if (pts.length < 3) return null;
  let best: { a: number; l: number; w: number } | null = null;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 3) continue;
    const ux = (q[0] - p[0]) / len, uy = (q[1] - p[1]) / len;
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const [x, y] of pts) {
      const u = x * ux + y * uy, v = -x * uy + y * ux;
      minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v);
    }
    const l = maxU - minU, w = maxV - minV;
    if (!best || l * w < best.a) best = { a: l * w, l, w };
  }
  if (!best) return null;
  return { lengthFt: Math.round(Math.max(best.l, best.w)), widthFt: Math.round(Math.min(best.l, best.w)) };
}

const COMPASS: Array<[string, string]> = [["N", "North"], ["NE", "North-east"], ["E", "East"], ["SE", "South-east"], ["S", "South"], ["SW", "South-west"], ["W", "West"], ["NW", "North-west"]];
const riseOfDegrees = (deg: number) => Math.tan((deg * Math.PI) / 180) * 12;

/** The pitched roof by the way its faces look (a face under 2/12 looks nowhere). Null with too little to go on. */
export function facingShares(faces: ReadonlyArray<RoofFaceReading> | null | undefined): RoofGlance["facing"] {
  const pitched = (faces ?? []).filter((f) => f.areaMeters2 > 0 && Number.isFinite(f.azimuthDegrees) && riseOfDegrees(f.pitchDegrees) >= 2);
  const total = pitched.reduce((a, f) => a + f.areaMeters2, 0);
  if (pitched.length < 2 || !(total > 0)) return null;
  const sums = COMPASS.map(() => 0);
  for (const f of pitched) sums[Math.round((((f.azimuthDegrees % 360) + 360) % 360) / 45) % 8] += f.areaMeters2;
  return COMPASS.map(([dir, words], i) => ({ dir, words, share: sums[i] / total }));
}

const STEEPNESS: Array<{ words: string; range: string; to: number }> = [
  { words: "Flat", range: "under 2/12", to: 2 },
  { words: "Low slope", range: "2 to 4/12", to: 4 },
  { words: "Walkable", range: "4 to 7/12", to: 7.0001 },
  { words: "Steep", range: "7 to 9/12", to: 9.0001 },
  { words: "Very steep", range: "over 9/12", to: Infinity },
];

/** The roof by steepness, from the same reading. Null when it would say nothing (one band holds it all, or no faces). */
export function steepnessShares(faces: ReadonlyArray<RoofFaceReading> | null | undefined): RoofGlance["steepness"] {
  const all = (faces ?? []).filter((f) => f.areaMeters2 > 0 && Number.isFinite(f.pitchDegrees));
  const total = all.reduce((a, f) => a + f.areaMeters2, 0);
  if (all.length < 2 || !(total > 0)) return null;
  const sums = STEEPNESS.map(() => 0);
  for (const f of all) sums[STEEPNESS.findIndex((b) => riseOfDegrees(f.pitchDegrees) < b.to)] += f.areaMeters2;
  const bands = STEEPNESS.map((b, i) => ({ words: b.words, range: b.range, share: sums[i] / total })).filter((b) => b.share >= 0.02);
  if (bands.length < 2) return null;
  const kept = bands.reduce((a, b) => a + b.share, 0);
  return bands.map((b) => ({ ...b, share: b.share / kept }));
}

export interface RoofReportData {
  copy: RoofReportCopy;
  number: string;
  dateWords: string;
  company: RoofReportCompany;
  address: { line1: string; line2: string };
  /** the headline: total roof area, squares, main pitch, faces, stories, footprint — and whose each one is */
  headline: {
    areaSqft: number;
    squares: number;
    pitch: string;
    pitchFrom: PitchFrom | null;
    /** the other reading of the pitch, when it differs by a whole step */
    pitchOther: { label: string; from: PitchFrom } | null;
    facets: number | null;
    stories: number | null;
    /** EagleView's eave height, or the height map's; null with neither */
    storiesFrom: "eagleview" | "heights" | null;
    /** the highest eave, feet */
    eaveFt: number | null;
    footprintSqft: number | null;
    areaFrom: "eagleview" | "google";
  };
  /** what EagleView had not delivered when the report was made, in words ("the pitch and eave heights"); empty: all in */
  waiting: string[];
  /** true: those were ordered long ago and are not coming */
  waitingGone: boolean;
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
  /** the job's state, two letters, when known */
  state: string | null;
  /** the ways to roof this house, without a price — both copies */
  choices: ReportMaterialChoice[];
  glance: RoofGlance;
  facts: Array<{ label: string; value: string }>;
  eaves: Array<{ side: string; feet: number }>;
  checkOnSite: string[];
  howMeasured: string[];
  photo: { from: PhotoFrom | null; date: string | null; widthFt: number | null };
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

/** EagleView's packs, in the words the report uses for what is still missing. */
const PACK_WORDS: Record<string, string> = {
  property_data_id_002: "the pitch and eave heights",
  property_data_id_003: "the roof's material and condition",
  property_data_id_004: "the roof's age",
  property_data_id_005: "the facet count and the roof's shape",
  property_data_id_007: "the building's outline",
  property_data_id_008: "EagleView's aerial photo",
};
export const waitingWords = (packs: ReadonlyArray<string>): string[] => [...new Set(packs.map((p) => PACK_WORDS[p]).filter((w): w is string => !!w))];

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
  // EagleView's word; else what the AI read off the cover photo, said as such (./photoMaterialRead)
  const readOffPhoto = facts?.existingMaterialFrom === "photo" && facts.existingMaterial ? `${facts.existingMaterial} — read from the photo, check on site` : null;
  add("Roofing now", readOffPhoto ?? CLASS_WORDS(main?.material ?? null));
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
  // Stories from a measured eave only — EagleView's, else the height map's. Never assumed: the first bought report
  // printed "1 story" for a two-storey house whose eave height had not come in yet (owner, 2026-11-20).
  const fromHeights = input.eaveFromHeightsFt != null && input.eaveFromHeightsFt > 0 ? input.eaveFromHeightsFt : null;
  const stories = storiesFromEave(eaveMax) ?? storiesFromEave(fromHeights);
  const storiesFrom: RoofReportData["headline"]["storiesFrom"] = storiesFromEave(eaveMax) != null ? "eagleview" : stories != null ? "heights" : null;

  // The roof at a glance.
  const rise = Number(String(pitch).split("/")[0]);
  const pw = pitchWords(Number.isFinite(rise) ? rise : null);
  const faceCount = figures.facetCount ?? null;
  const valleyCount = valleys?.count ?? 0;
  const level = faceCount == null ? null : faceCount <= 4 && valleyCount === 0 ? 1 : faceCount <= 8 ? 2 : faceCount <= 16 ? 3 : 4;
  const COMPLEX: Record<number, [string, string]> = {
    1: ["Simple", "Few cuts: quick to lay, little waste"],
    2: ["Moderate", "Some hips or valleys to cut and flash"],
    3: ["Cut-up", "Many cuts and flashings: more waste, more time"],
    4: ["Very cut-up", "Cuts and flashings everywhere: plan the most waste and time"],
  };
  const condWords = CLASS_WORDS(main?.conditionRating ?? null);
  const condLevel = !condWords ? null : /excellent|new/i.test(condWords) ? 4 : /good/i.test(condWords) ? 3 : /fair|average|moderate/i.test(condWords) ? 2 : /poor|bad|severe/i.test(condWords) ? 1 : null;
  const box = buildingBox(main?.outline ?? null);
  const glance: RoofGlance = {
    dimensions: box ? { ...box, perimeterFt: facts?.perimeterFt != null ? Math.round(facts.perimeterFt) : null } : null,
    pitch: { label: pitch, rise: Number.isFinite(rise) ? rise : null, degrees: Number.isFinite(rise) ? Math.round(Math.atan(rise / 12) * (180 / Math.PI) * 10) / 10 : null, words: pw?.words ?? null, note: pw?.note ?? null },
    complexity: level ? { level: level as 1 | 2 | 3 | 4, words: COMPLEX[level][0], means: COMPLEX[level][1], why: `${faceCount} roof faces${flat ? "" : valleyCount ? `, about ${valleyCount} valleys` : ", no valleys"}` } : null,
    condition: condWords ? { words: condWords, level: condLevel as 1 | 2 | 3 | 4 | null } : null,
    facing: flat ? null : facingShares(input.faces),
    steepness: steepnessShares(input.faces),
    others: input.others && input.others.count > 0 ? input.others : null,
  };

  const checkOnSite: string[] = [];
  checkOnSite.push("How many layers come off, and the decking under them (soft spots, delamination).");
  if (lines.length && !flat) checkOnSite.push("The ridge, hip and valley lengths: they are estimated from the roof's outline, shape and number of faces. Tape the ones your order rests on.");
  if (main?.chimney) checkOnSite.push("The chimney: its cricket, counter-flashing and cap.");
  checkOnSite.push("Pipe boots, vents and skylights: count them. A photo from above does not show them all.");
  if (!flat && ((stories ?? 1) >= 2 || (figures.facetCount ?? 0) >= 8)) checkOnSite.push("Where a roof meets a wall: step and wall flashing are not measured here, and whether the siding comes off to flash it.");
  if (main?.treeOverhang && /major|minor/i.test(main.treeOverhang)) checkOnSite.push("Trees hang over part of the roof: the edges under them were not seen from above.");
  checkOnSite.push("Gutters, and whether they come off for the drip edge.");

  const howMeasured: string[] = [];
  const pitchFrom = input.pitchFrom ?? (figures.pitch ? (input.source === "google" ? "google" : "eagleview") : null);
  const evParts = ["Total area", ...(pitchFrom === "eagleview" ? ["main pitch"] : []), ...(figures.facetCount != null ? ["facet count"] : []), ...(storiesFrom === "eagleview" ? ["eave heights"] : [])];
  const listWords = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
  howMeasured.push(
    input.photo.from === "sample"
      ? "Total area and main pitch: in a real report, the aerial measurement of the roof. This sample's figures are its drawn house's own."
      : input.source === "eagleview"
      ? `${listWords(evParts)}: EagleView's aerial measurement of the roof${input.imageryDate ? ` (imagery of ${input.imageryDate})` : ""}.`
      : "Total area and main pitch: an estimate from Google's aerial 3D data. EagleView had no measurement for this address, so treat the area as approximate.",
  );
  if (input.source === "eagleview" && pitchFrom === "measured") howMeasured.push("Main pitch: EagleView gave none for this roof; it is read off the roof's 3D height data.");
  if (input.pitchOther && pitchFrom) howMeasured.push(`${pitchFrom === "eagleview" ? "Google's 3D height data" : "EagleView"} reads the main pitch as ${input.pitchOther.label}: check it on site.`);
  if (storiesFrom === "heights") howMeasured.push("Stories: from the eaves' height above the ground in the roof's 3D height data (EagleView gave no eave height).");
  if (lines.length) {
    howMeasured.push(
      flat
        ? "The roof's edge: the building's outline."
        : `Eaves and rakes: the building's outline and the roof's shape. Ridges, hips and valleys: estimated from the outline, the shape${figures.facetCount ? ` and the roof's ${figures.facetCount} faces` : ""}, on the generous side. They were not traced line by line.`,
    );
  }
  howMeasured.push(`Waste and squares: arithmetic on the area. ${suggested}% is suggested for this roof's shape and cuts.`);
  if (input.photo.from === "sample") howMeasured.push("The pictures: this is a sample report, and its house is drawn, not photographed. A real report shows the aerial photo of the roof itself.");
  else if (input.photo.from) howMeasured.push(`The photos: ${input.photo.from === "eagleview" ? "EagleView's" : "Google's"} aerial picture${input.photo.date ? `, flown ${input.photo.date}` : ""}, cropped to the house and sharpened. No lines are drawn on them; the pins mark the house, and each part of the roof where its 3D height data shows that part.`);
  if (glance.facing || glance.steepness) howMeasured.push("Which way the roof faces, and its steepness by area: Google's 3D reading of the roof's faces, as shares of the roof.");
  howMeasured.push("Measured from above: confirm on site before ordering.");

  const placeLine = [m.city, [m.state, m.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return {
    copy,
    number: `RR-${String(input.now.getFullYear()).slice(2)}-${m.id.slice(-6).toUpperCase()}`,
    dateWords: input.now.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
    company,
    address: { line1: m.address?.trim() || "Address not given", line2: placeLine },
    headline: {
      areaSqft: Math.round(areaSqft),
      squares: Math.round((areaSqft / 100) * 10) / 10,
      pitch,
      pitchFrom: figures.pitch ? pitchFrom : null,
      pitchOther: figures.pitch ? (input.pitchOther ?? null) : null,
      facets: figures.facetCount ?? null,
      stories,
      storiesFrom,
      eaveFt: eaveMax != null ? Math.round(eaveMax) : fromHeights != null ? Math.round(fromHeights) : null,
      footprintSqft: main?.footprintSqft ? Math.round(main.footprintSqft) : null,
      areaFrom: input.source,
    },
    waiting: waitingWords(input.waiting ?? []),
    waitingGone: input.waitingGone === true && (input.waiting ?? []).length > 0,
    orderSquares,
    suggestedWastePct: suggested,
    roofAgeYears: main?.roofAgeYears ?? null,
    lines,
    linesEstimated: true,
    waste,
    materials: copy === "contractor" && facts ? reportMaterials(facts, input.state, suggested) : null,
    state: input.state && /^[A-Za-z]{2}$/.test(input.state.trim()) ? input.state.trim().toUpperCase() : null,
    choices: facts ? reportChoices(facts, input.state, suggested) : [],
    glance,
    facts: facts2,
    eaves,
    checkOnSite,
    howMeasured,
    photo: input.photo,
  };
}
