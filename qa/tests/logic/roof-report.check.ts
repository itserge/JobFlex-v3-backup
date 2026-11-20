// THE ROOF REPORT — WITHOUT THE DIAGRAM (owner, 2026-11-19: "lets forget about roof diagram … lets make professional
// roof report without diagram, just good polished pic of the roof … add the material lists with pricing per local
// state … pre-calculated material total cost" — then, on the first sample: "better looking luxury report … showing
// better the materials recommended and something else that would replace that we don't have diagram", and "showing
// like one facet on the roof … where the edge, where the valley, where the hip, ridge").
//
// A measured roof turned into the report: the headline as the roof page shows it; the roof at a glance (size, pitch,
// how cut-up, condition, which way it faces); the lines as the estimator has them (estimated, and said so); the waste
// by its written rule; three ways to roof it with one recommended, and the recommended one's material list priced for
// the state (money in the contractor's copy only); ONE face picked to mark on the photo, or none; the pictures' cuts —
// and the whole laid out as a PDF. Pure, on a made-up T-shaped hip house in Texas.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/roof-report.check.ts
// ROOF_REPORT_OUT=<folder> also writes the PDFs there to look at.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import type { InstantStructure } from "../../../src/lib/eagleview";
import type { FacetModel } from "../../../src/lib/roofFacets/model";
import { fromUtm, toUtm } from "../../../src/lib/roofFacets/geo";
import { estimateEdges, estimateValleys, ringPerimeterFt, type RoofFacts } from "../../../src/lib/roofPackage/takeoff";
import { STATE_MATERIAL_INDEX, SYSTEM_FACTS, reportChoices, reportMaterials } from "../../../src/lib/roofReport/materials";
import { cutBboxPicture, cutFacePicture, cutUtmPicture, googleAsk } from "../../../src/lib/roofReport/pictureCut";
import { REPORT_CROP, WIDE_CROP, closeUpCrops, printSize, reportCrop, scaleBarFt } from "../../../src/lib/roofReport/pictureFrame";
import { buildingBox, facingShares, pitchWords, roofReportData, squaresToThird, squaresWords, steepnessShares, storiesFromEave, suggestedWaste, wasteTable, type RoofFaceReading, type RoofReportInput } from "../../../src/lib/roofReport/report";
import { faceOnPicture, showcaseFace } from "../../../src/lib/roofReport/showFace";
import { RoofReportPdfDocument, type ReportPdfPictures } from "../../../src/lib/pdf/RoofReportPdf";
import { STATE_SALES_TAX } from "../../../src/lib/pricing/salesTax";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

// ── A made-up roof: a 50 × 30 ft body with a 20-ft-wide wing 16 ft out of its middle (a T), hip roof, 6/12 ─────────
const LAT0 = 32.78, LNG0 = -96.8, R = 20925646.3;
const ring = (pts: Array<[number, number]>) => {
  const out = pts.map(([x, y]) => ({ lat: LAT0 + (y / R) * (180 / Math.PI), lng: LNG0 + (x / (R * Math.cos((LAT0 * Math.PI) / 180))) * (180 / Math.PI) }));
  out.push(out[0]);
  return out;
};
const outline = ring([[0, 0], [50, 0], [50, 30], [35, 30], [35, 46], [15, 46], [15, 30], [0, 30]]);
const main: InstantStructure = {
  areaSqft: 2140, squares: 21.4, pitch: "6/12", eaveHeightFt: { N: 10, E: 10, S: 11, W: 10 }, footprintSqft: 1820, outline, facetCount: 9, shape: "hip",
  material: "roof_material_shingle", conditionRating: "roof_condition_fair", roofAgeYears: 17.4, chimney: true, solarPanels: false, rooftopAcCount: 0,
  occlusion: "no_roof_occlusion", treeOverhang: "tree_overhang_minor", confidence: { facetCount: 0.31 }, materialRings: [],
};
const facts: RoofFacts = {
  squares: 21.4, squaresBasis: "measured", pitchFamilies: [{ pitch12: 6, share: 1 }], pitchBasis: "measured", perimeterFt: ringPerimeterFt(outline), footprintSqft: 1820,
  chimney: true, rooftopAcCount: 0, shape: "hip", facetCount: 9, measured: null, existingMaterial: "shingle", state: "TX", facetConfidence: 0.31, outlines: [outline], buildingUse: "residential", storeys: 1,
};
// Google's reading of the faces: most of the roof looks south and north at 6/12, a little west, a low porch roof.
const deg = (rise: number) => (Math.atan(rise / 12) * 180) / Math.PI;
const faces: RoofFaceReading[] = [
  { pitchDegrees: deg(6), azimuthDegrees: 180, areaMeters2: 80 },
  { pitchDegrees: deg(6), azimuthDegrees: 2, areaMeters2: 60 },
  { pitchDegrees: deg(6), azimuthDegrees: 268, areaMeters2: 20 },
  { pitchDegrees: deg(10), azimuthDegrees: 90, areaMeters2: 20 },
  { pitchDegrees: deg(1), azimuthDegrees: 0, areaMeters2: 20 },
];
const input = (over: Partial<RoofReportInput> = {}): RoofReportInput => ({
  copy: "contractor",
  measurement: { id: "cm0test0000report1", address: "418 Pecan Hollow Dr", city: "Dallas", state: "TX", zip: "75201", measuredAt: new Date("2026-11-19T18:00:00Z") },
  figures: { areaSqft: 2140, squares: 21.4, pitch: "6/12", facetCount: 9 },
  source: "eagleview",
  main,
  facts,
  state: "TX",
  photo: { from: "eagleview", date: "April 26, 2026", widthFt: 120 },
  imageryDate: "April 26, 2026",
  faces,
  others: { count: 1, sqft: 240 },
  company: { name: "Test Roofing", phone: "(214) 555-0100", website: null, address: null, logoSrc: null, accent: "#7a1f2b" },
  now: new Date("2026-11-19T12:00:00Z"),
  ...over,
});

// ── The rules ─────────────────────────────────────────────────────────────────────────────────────────────────────
console.log("── squares, waste, stories");
check("squares round UP to a third", squaresToThird(2140) === 21 + 2 / 3 && squaresToThird(2100) === 21 && squaresToThird(2101) === 21 + 1 / 3);
check("…and read as a roofer says them", squaresWords(21 + 2 / 3) === "21 2/3" && squaresWords(21) === "21" && squaresWords(1 / 3) === "1/3");
const valleys = estimateValleys(facts)!;
check("the made-up roof: the T's two valleys and the two the other faces stand for", valleys.count === 4, valleys);
check("suggested waste: 12% for a hip, three quarters of a point a valley", suggestedWaste(facts) === 12 + Math.round(valleys.count * 0.75), suggestedWaste(facts));
check("…10% for a plain gable, 5% for a flat roof, 20% at most, 12% when nothing is known",
  suggestedWaste({ ...facts, shape: "gable", facetCount: 2, outlines: null }) === 10 &&
  suggestedWaste({ ...facts, shape: "flat", pitchFamilies: [{ pitch12: 0.5, share: 1 }] }) === 5 &&
  suggestedWaste({ ...facts, facetCount: 40, shape: "complex" }) === 20 &&
  suggestedWaste(null) === 12);
const wt = wasteTable(2140, 15);
check("the waste table runs 0–20% with the suggested row marked once", wt[0].pct === 0 && wt[wt.length - 1].pct === 20 && wt.filter((w) => w.suggested).length === 1 && wt.find((w) => w.suggested)?.pct === 15, wt.map((w) => w.pct));
check("…a suggested waste off the usual steps gets its own row", wasteTable(2140, 13).some((w) => w.pct === 13 && w.suggested));
check("stories from the eave height", storiesFromEave(10) === 1 && storiesFromEave(19) === 2 && storiesFromEave(29) === 3 && storiesFromEave(null) === null);

// ── The report's content ──────────────────────────────────────────────────────────────────────────────────────────
console.log("── the report");
const data = roofReportData(input());
const edges = estimateEdges(facts)!;
check("the headline is the measurement's own: area, squares, pitch, faces, one storey, footprint", data.headline.areaSqft === 2140 && data.headline.squares === 21.4 && data.headline.pitch === "6/12" && data.headline.facets === 9 && data.headline.stories === 1 && data.headline.footprintSqft === 1820 && data.headline.areaFrom === "eagleview", data.headline);
check("its number and date", /^RR-26-[A-Z0-9]{6}$/.test(data.number) && data.dateWords === "November 19, 2026", [data.number, data.dateWords]);
check("the lines are the estimator's own figures", data.lines.find((l) => l.key === "eave")?.feet === Math.round(edges.eaveFt) && data.lines.find((l) => l.key === "ridge")?.feet === Math.round(edges.ridgeFt) && data.lines.find((l) => l.key === "hip")?.feet === Math.round(edges.hipFt) && data.lines.find((l) => l.key === "valley")?.feet === Math.round(valleys.totalFt), data.lines);
check("…the valleys with their count, a hip roof with no rake row", data.lines.find((l) => l.key === "valley")?.count === 4 && !data.lines.some((l) => l.key === "rake"));
check("…and marked as estimates", data.linesEstimated === true);
// The marked face is a floor (2026-11-19): a page shows one face with its own lines measured, and no total after it
// may be smaller than that face's.
{
  const ridge = Math.round(edges.ridgeFt), hip = Math.round(edges.hipFt);
  const floored = roofReportData(input({ markedFace: { feet: { EAVE: 18, RAKE: 13.4, RIDGE: ridge + 12, HIP: 4, VALLEY: 3 } } }));
  const of = (k: string) => floored.lines.find((l) => l.key === k)?.feet;
  check("a total is never printed smaller than the marked face's own line: the ridge rises to the face's", of("ridge") === ridge + 12, [of("ridge"), ridge]);
  check("…a face's rake counts twice (its twin runs down the other side of the gable), so a hip roof with a gabled wing gets its rake row", of("rake") === 27, of("rake"));
  check("…and a total already larger than the face's is left as the estimator has it", of("hip") === hip && of("valley") === data.lines.find((l) => l.key === "valley")?.feet && of("eave") === data.lines.find((l) => l.key === "eave")?.feet);
  check("…with no marked face the lines are exactly the estimator's", JSON.stringify(roofReportData(input({ markedFace: null })).lines) === JSON.stringify(data.lines));
}
const sample = roofReportData(input({ photo: { from: "sample", date: null, widthFt: 120 } }));
check("the public sample never says its drawn house was measured or photographed by anybody", !sample.howMeasured.some((t) => /EagleView's aerial measurement|Google's aerial picture|EagleView's aerial picture/.test(t)) && sample.howMeasured.some((t) => /drawn, not photographed/.test(t)) && sample.howMeasured.some((t) => /sample's figures are its drawn house's own/.test(t)));
check("no drawing of the whole roof is left in the report's data", !("plan" in data) && !("facetsTable" in data) && !("traced" in data) && !("outline" in (data.photo as object)));
check("the squares to order follow the suggested waste", data.suggestedWastePct === suggestedWaste(facts) && data.orderSquares === squaresToThird(2140 * (1 + data.suggestedWastePct / 100)));
const fact = (label: string) => data.facts.find((f) => f.label === label)?.value;
check("the facts read in plain words", fact("Roofing now") === "Shingle" && fact("Condition") === "Fair" && fact("Roof age") === "About 17 years" && fact("Chimney") === "Yes" && fact("Solar panels") === "None" && fact("Rooftop AC units") === "None" && fact("Roof hidden from above") === "None" && fact("Trees over the roof") === "Minor", data.facts);
check("eave heights by side", data.eaves.length === 4 && data.eaves.find((e) => e.side === "South")?.feet === 11);
check("check on site: the chimney, the estimated lines, the trees", data.checkOnSite.some((t) => /chimney/i.test(t)) && data.checkOnSite.some((t) => /estimated/i.test(t)) && data.checkOnSite.some((t) => /Trees hang/i.test(t)));
check("how it was measured says the lines were not traced, and that nothing is drawn on the photos", data.howMeasured.some((t) => /not traced line by line/i.test(t)) && data.howMeasured.some((t) => /Nothing is drawn on them/i.test(t)) && data.howMeasured.some((t) => /EagleView's aerial measurement/.test(t)) && data.howMeasured.some((t) => /Google's 3D reading/.test(t)));
const google = roofReportData(input({ source: "google", photo: { from: "google", date: null, widthFt: 110 } }));
check("a roof EagleView could not measure says so: an estimate from Google's data", google.headline.areaFrom === "google" && google.howMeasured.some((t) => /estimate from Google/i.test(t)));
const bare = roofReportData(input({ main: null, facts: null, faces: null, others: null, figures: { areaSqft: 1800, squares: 18, pitch: null, facetCount: null }, photo: { from: null, date: null, widthFt: null } }));
check("a roof with nothing but its size still makes a report: no lines, no materials, no choices, a dash for the pitch", bare.headline.areaSqft === 1800 && bare.headline.pitch === "—" && bare.lines.length === 0 && bare.materials === null && bare.choices.length === 0 && bare.waste.length > 0 && bare.glance.complexity === null && bare.glance.facing === null);

// ── The roof at a glance ──────────────────────────────────────────────────────────────────────────────────────────
console.log("── the roof at a glance");
const g = data.glance;
check("the building as a box along its own walls: 50 × 46 ft, and the way round it", g.dimensions?.lengthFt === 50 && g.dimensions.widthFt === 46 && near(g.dimensions.perimeterFt ?? 0, 192, 1.5), g.dimensions);
check("…the same box when the house stands askew on the map", (() => { const c = Math.cos(0.5), sn = Math.sin(0.5); const b = buildingBox(ring([[0, 0], [50, 0], [50, 30], [0, 30]].map(([x, y]) => [x * c - y * sn, x * sn + y * c] as [number, number]))); return b?.lengthFt === 50 && b.widthFt === 30; })());
check("the pitch in a roofer's words: 6/12 is walkable, 26.6°", g.pitch.label === "6/12" && g.pitch.rise === 6 && g.pitch.degrees === 26.6 && g.pitch.words === "Walkable", g.pitch);
check("…flat, low slope, steep and very steep each said", pitchWords(1)?.words === "Flat" && pitchWords(3)?.words === "Low slope" && pitchWords(8)?.words === "Steep" && pitchWords(12)?.words === "Very steep" && pitchWords(null) === null);
check("how cut-up: nine faces with valleys is the third step of four, and it says why", g.complexity?.level === 3 && g.complexity.words === "Cut-up" && /9 roof faces, about 4 valleys/.test(g.complexity.why), g.complexity);
check("…a four-face hip with no valley is simple; thirty faces very cut-up", roofReportData(input({ figures: { areaSqft: 2140, squares: 21.4, pitch: "6/12", facetCount: 4 }, facts: { ...facts, facetCount: 4, outlines: null } })).glance.complexity?.level === 1 && roofReportData(input({ figures: { areaSqft: 2140, squares: 21.4, pitch: "6/12", facetCount: 30 } })).glance.complexity?.level === 4);
check("the roof today: Fair is the second step of four", g.condition?.words === "Fair" && g.condition.level === 2, g.condition);
const facing = g.facing!;
check("which way the roof faces: eight directions that add to one, the flat porch roof left out", facing.length === 8 && near(facing.reduce((a, f) => a + f.share, 0), 1, 1e-9) && near(facing.find((f) => f.dir === "S")!.share, 80 / 180, 1e-6) && near(facing.find((f) => f.dir === "N")!.share, 60 / 180, 1e-6) && near(facing.find((f) => f.dir === "W")!.share, 20 / 180, 1e-6), facing);
check("…nothing to say of one face, or of none", facingShares([faces[0]]) === null && facingShares(null) === null);
const steep = g.steepness!;
check("steepness by area: flat, walkable and very steep bands, shares adding to one", steep.length === 3 && steep[0].words === "Flat" && steep[1].words === "Walkable" && steep[2].words === "Very steep" && near(steep.reduce((a, b) => a + b.share, 0), 1, 1e-9) && near(steep[1].share, 160 / 200, 1e-6), steep);
check("…a roof all of one steepness has no breakdown to show", steepnessShares(faces.slice(0, 3)) === null);
check("another building on the lot is named, not measured", g.others?.count === 1 && g.others.sqft === 240);

// ── Three ways to roof it, and the recommended one's list and cost ────────────────────────────────────────────────
console.log("── materials: the choices, the list, the cost");
const m = data.materials!;
check("the contractor's copy carries the material list; the homeowner's never does", !!m && roofReportData(input({ copy: "homeowner" })).materials === null);
check("three choices, cheapest first: Good, Better, Best", m.options.length === 3 && m.options.map((o) => o.tier).join() === "Good,Better,Best" && m.options[0].total < m.options[1].total && m.options[1].total < m.options[2].total, m.options.map((o) => [o.tier, o.label, o.total]));
// Owner, 2026-11-19: "let's not use 25 years rule because nobody uses. Most of it they start from 30 years. To
// presidential. So let's do 30 years and presidential and metal."
check("…the owner's three: the 30-year shingle, the Presidential shingle, standing-seam metal", m.options[0].id === "architectural" && m.options[1].id === "designer" && /Presidential/.test(m.options[1].label) && m.options[2].id === "standing_seam");
check("the 30-year shingle is the one recommended, in every state, and says why", m.options.filter((o) => o.recommended).length === 1 && m.options[0].recommended && /30-year/.test(m.options[0].why) && ["WA", "KS", "FL", null].every((st) => reportMaterials(facts, st)!.options.find((o) => o.recommended)?.id === "architectural"), m.options.map((o) => [o.id, o.recommended, o.why]));
check("each choice says what it is, the life the trade rates it at, and the line most used in the state", m.options.every((o) => !!o.life && o.traits.length === 3 && !!o.brand) && m.options[0].life === "30 years" && m.options[1].life === "50 years", m.options.map((o) => [o.life, o.brand]));
check("no shingle is rated under 30 years anywhere a card can show it, and nothing says 25", m.options.every((o) => !/\b(1\d|2\d) (to|years)/.test(o.life ?? "")) && Object.values(SYSTEM_FACTS).every((f) => !/25/.test(f.life) && !f.traits.some((t) => /25/.test(t))), Object.values(SYSTEM_FACTS).map((f) => f.life));
check("both copies get the choices; the homeowner's carries no price", (() => { const h = roofReportData(input({ copy: "homeowner" })); return h.choices.length === 3 && h.choices.every((c) => !("total" in c) && !("perSquare" in c)) && h.choices.map((c) => c.id).join() === m.options.map((o) => o.id).join() && JSON.stringify(reportChoices(facts, "TX", m.wastePct)) === JSON.stringify(h.choices); })());
check("the recommended roof is the one itemised, at the report's own waste", m.systemId === "architectural" && m.system === "Architectural shingle · 30-yr" && m.wastePct === data.suggestedWastePct && near(m.total, m.options[0].total, 0.01), [m.system, m.wastePct]);
const row = (re: RegExp) => m.rows.find((r) => re.test(r.item));
check("roofing material and its flashings: shingles, underlayment, ice and water, drip edge, starter, caps, pipe boots, chimney flashing, nails",
  !!row(/^Architectural shingle/) && !!row(/underlayment/i) && !!row(/^Ice & water/) && !!row(/^Drip edge/) && !!row(/^Starter/) && !!row(/^Hip & ridge cap/) && !!row(/^Pipe boot/) && !!row(/himney/) && !!row(/nails/i), m.rows.map((r) => r.item));
check("…and nothing that is not roofing material: no fascia boards, no soffit vents, no decking", !row(/^Fascia/) && !row(/Soffit/) && !row(/plywood|decking/i));
const shingles = row(/^Architectural shingle/)!;
check("the shingles: the roof's squares with the waste in, bought in bundles of three to a square", near(shingles.qty, 21.4 * (1 + m.wastePct / 100), 0.11) && shingles.pack === `${Math.ceil(shingles.qty * 3 - 1e-9)} bundles` && !shingles.estimated, shingles);
check("lengths that were estimated are marked", row(/^Hip & ridge cap/)!.estimated && row(/^Drip edge/)!.estimated && /pieces of 10 ft/.test(row(/^Drip edge/)!.pack ?? ""));
check("Texas: materials 2% under the US average, each price set by it", STATE_MATERIAL_INDEX.TX === 0.98 && m.index === 0.98 && m.state === "TX" && m.stateName === "Texas" && near(shingles.each, 125 * 0.98, 0.005), [m.index, shingles.each]);
const sub = Math.round(m.rows.reduce((a, r) => a + r.total, 0) * 100) / 100;
check("the total is the rows, and Texas's 6.25% on top", near(m.subtotal, sub, 0.01) && m.taxRate === STATE_SALES_TAX.TX && near(m.tax, m.subtotal * 0.0625, 0.01) && near(m.total, m.subtotal + m.tax, 0.01), [m.subtotal, m.tax, m.total]);
check("the list is grouped by where it goes, the roof covering first; the groups add up to the list", m.groups[0].name === "Roof covering" && m.groups[0].rows[0] === shingles && m.groups.some((x) => x.name === "Water protection") && m.groups.some((x) => x.name === "Edges") && m.groups.some((x) => x.name === "Ridges and hips") && m.groups.some((x) => x.name === "Flashings and openings") && m.groups.reduce((a, x) => a + x.rows.length, 0) === m.rows.length && near(m.groups.reduce((a, x) => a + x.subtotal, 0), m.subtotal, 0.05), m.groups.map((x) => [x.name, x.rows.length]));
check("…a believable figure for a 30-year shingle roof: $230–$420 of material a square", m.options[0].perSquare >= 230 && m.options[0].perSquare <= 420, m.options[0].perSquare);
check("the state's own note is carried under the cards: Texas insurers discount a Class 4 roof; Washington has none", /Class 4/.test(m.hint ?? "") && /Texas/.test(m.hint ?? "") && reportMaterials(facts, "WA")!.hint === null, m.hint);
check("the lines roofers there use most: three brands, each once, with a reason", m.brands.length === 3 && new Set(m.brands.map((b) => b.name.split(" ")[0])).size === 3 && m.brands.every((b) => !!b.why), m.brands);
check("the notes say what the prices are, the tax, the waste, and what is left out", m.notes.some((n) => /Texas/.test(n) && /2% under/.test(n)) && m.notes.some((n) => /6\.25%/.test(n)) && m.notes.some((n) => /Waste/.test(n)) && m.notes.some((n) => /Not in the list/.test(n)) && m.notes.some((n) => /closed-cut/i.test(n)));
const hi = reportMaterials(facts, "HI", m.wastePct)!;
const or = reportMaterials(facts, "OR", m.wastePct)!;
const none = reportMaterials(facts, null, m.wastePct)!;
check("Hawaii pays 17% more for the same goods; Oregon has no sales tax; an unknown state gets US prices and no tax line",
  near(hi.subtotal / none.subtotal, 1.17, 0.005) && or.taxRate === 0 && or.tax === 0 && or.total === or.subtotal && none.index === 1 && none.taxRate === null && none.total === none.subtotal, [hi.subtotal, none.subtotal, or.tax]);
const tile = reportMaterials({ ...facts, existingMaterial: "tile" }, "FL", m.wastePct)!;
check("a tile roof: tile takes the middle place, recommended like for like, and is itemised; the 30-year shingle is the lower-cost switch, metal the upgrade", tile.systemId === "concrete_tile" && tile.options.map((o) => o.id).join() === "architectural,concrete_tile,standing_seam" && tile.options[1].recommended && /like for like/.test(tile.options[1].why) && /switch/.test(tile.options[0].why), tile.options.map((o) => [o.tier, o.id, o.why]));
const metalNow = reportMaterials({ ...facts, existingMaterial: "metal" }, "WA", m.wastePct)!;
check("a metal roof: the owner's three, with metal recommended like for like", metalNow.options.map((o) => o.id).join() === "architectural,designer,standing_seam" && metalNow.options[2].recommended && metalNow.systemId === "standing_seam", metalNow.options.map((o) => [o.id, o.recommended]));
const flat = reportMaterials({ ...facts, shape: "flat", pitchFamilies: [{ pitch12: 0.5, share: 1 }], existingMaterial: "membrane" }, "TX")!;
check("a flat roof is offered membranes only, never shingles", flat.options.length >= 2 && flat.options.every((o) => o.family === "low-slope") && !/shingle/i.test(flat.system) && flat.total > 0, flat.options.map((o) => o.label));
check("every state has an index, the lower 48 within a few points of 1", Object.keys(STATE_MATERIAL_INDEX).length === 51 && Object.entries(STATE_MATERIAL_INDEX).every(([s, v]) => (s === "AK" || s === "HI" ? v > 1.1 : v >= 0.95 && v <= 1.05)) && Object.keys(STATE_MATERIAL_INDEX).every((s) => s in STATE_SALES_TAX));

// ── One face, marked ──────────────────────────────────────────────────────────────────────────────────────────────
console.log("── one face, marked");
// A hip house 17 × 10 m in UTM metres: two long faces (south, north) and two hip ends (west, east).
const E0 = 500000, N0 = 5280000, FT = 3.28084, SQ = 10.7639;
const V: Array<[number, number]> = [[0, 0], [17, 0], [17, 10], [0, 10], [5, 5], [12, 5]];
const vx = V.map(([e, n]) => ({ e: E0 + e, n: N0 + n, lat: 47.6, lng: -122.3 }));
const facet = (letter: string, outer: number[], planM2: number, facingWord: string, az: number, googleSeg = true) => ({ letter, part: "Main roof", outer, holes: [], pitch12: 6, pitchLabel: "6/12", azimuthDeg: az, facing: facingWord, planSqft: planM2 * SQ, areaSqft: planM2 * SQ * Math.sqrt(1.25), google: googleSeg });
const len = (a: number, b: number) => Math.hypot(V[a][0] - V[b][0], V[a][1] - V[b][1]) * FT;
const hipEdges = (over: Record<string, string> = {}) =>
  ([[0, 1, "EAVE", 0, -1], [1, 2, "EAVE", 3, -1], [2, 3, "EAVE", 1, -1], [3, 0, "EAVE", 2, -1], [4, 5, "RIDGE", 0, 1], [0, 4, "HIP", 0, 2], [1, 5, "HIP", 0, 3], [2, 5, "HIP", 1, 3], [3, 4, "HIP", 1, 2]] as Array<[number, number, string, number, number]>).map(([a, b, type, left, right]) => ({ a, b, type: (over[`${a}-${b}`] ?? type) as FacetModel["edges"][number]["type"], lengthFt: len(a, b), left, right }));
const hipModel = (over: { edges?: Record<string, string>; google?: boolean[]; level?: "high" | "low" } = {}): FacetModel => {
  const gg = over.google ?? [true, true, true, true];
  const fs = [facet("A", [0, 1, 5, 4], 60, "S", 180, gg[0]), facet("B", [2, 3, 4, 5], 60, "N", 0, gg[1]), facet("C", [3, 0, 4], 25, "W", 270, gg[2]), facet("D", [1, 2, 5], 25, "E", 90, gg[3])];
  return { vertices: vx, epsg: 32610, facets: fs, edges: hipEdges(over.edges), totals: { areaSqft: fs.reduce((a, f) => a + f.areaSqft, 0) }, confidence: { level: over.level ?? "high", score: 0.9, reasons: [] } } as unknown as FacetModel;
};
const shown = showcaseFace(hipModel())!;
check("the face shown is the largest clean one: a long side with its eave, its ridge and two hips", !!shown && shown.letter === "A" && shown.lines.length === 4 && near(shown.feet.EAVE ?? 0, 17 * FT, 0.1) && near(shown.feet.RIDGE ?? 0, 7 * FT, 0.1) && shown.lines.filter((l) => l.type === "HIP").length === 2 && shown.facing === "South" && shown.pitchLabel === "6/12", shown && [shown.letter, shown.feet]);
check("a face Google's own reading does not stand behind is not shown; the next clean one is", showcaseFace(hipModel({ google: [false, false, true, true] }))?.letter === "C" && showcaseFace(hipModel({ google: [false, false, false, false] })) === null);
const walled = showcaseFace(hipModel({ edges: { "4-5": "WALL" }, google: [true, false, false, false] }))!;
check("a face that runs up to a wall may be shown, but the wall line is never drawn", !!walled && walled.letter === "A" && walled.lines.every((l) => l.type !== ("WALL" as string)) && walled.lines.length === 3 && walled.feet.RIDGE === undefined);
check("…too much wall round it, or no eave, and it is not shown", showcaseFace(hipModel({ edges: { "4-5": "WALL", "0-4": "STEP", "1-5": "STEP" }, google: [true, false, false, false] })) === null && showcaseFace(hipModel({ edges: { "0-1": "STEP" }, google: [true, false, false, false] })) === null);
check("a face whose eave lies on the uphill side (a reading that cannot be) is not shown", showcaseFace({ ...hipModel({ google: [true, false, false, false] }), facets: hipModel().facets.map((f, i) => (i === 0 ? { ...f, azimuthDeg: 0 } : { ...f, google: false })) } as FacetModel) === null);
check("a small face (under 6% of the roof) is not the one to show", showcaseFace(hipModel(), 0.5) === null);
// on a photo of the window (0.1 m a pixel, the window's corner 5 m west and 15 m north of the house's)
const onPic = faceOnPicture(shown, { e0: E0 - 5, n0: N0 + 15 }, 0.1, { left: 20, top: 30, width: 240, height: 150 });
check("the face lands on the photo's cut: its south-west corner 5 m in and 15 m down, in shares of the cut", near(onPic.ring[0].x, (50 - 20) / 240, 1e-9) && near(onPic.ring[0].y, (150 - 30) / 150, 1e-9) && onPic.lines.length === 4 && onPic.areaSqft === shown.areaSqft, onPic.ring[0]);

// ── The pictures' cuts ────────────────────────────────────────────────────────────────────────────────────────────
console.log("── the pictures' cuts");
const src = { width: 1200, height: 1400, mPerPxX: 0.05, mPerPxY: 0.05 };
// a roof 20 × 12 m in the middle of a 60 × 70 m picture
const roof = [{ x: 400, y: 580 }, { x: 800, y: 580 }, { x: 800, y: 820 }, { x: 400, y: 820 }];
const crop = reportCrop(src, roof, null)!;
check("the roof sits in the middle of the cut, with a margin of yard, at the cover's shape", near(crop.focus.x, 0.5, 0.01) && near(crop.focus.y, 0.5, 0.01) && near(crop.width / crop.height, REPORT_CROP.aspect, 0.02) && crop.widthM >= 20 + 2 * 4 && crop.heightM >= 12 + 2 * 4, crop);
check("…and the whole cut is inside the picture", crop.left >= 0 && crop.top >= 0 && crop.left + crop.width <= src.width && crop.top + crop.height <= src.height);
const corner = reportCrop(src, [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 200 }, { x: 0, y: 200 }], null)!;
check("a roof at the picture's corner: the cut stays inside, the roof no longer centred", corner.left === 0 && corner.top === 0 && corner.focus.x < 0.5);
const small = reportCrop({ width: 300, height: 300, mPerPxX: 0.1, mPerPxY: 0.1 }, [{ x: 20, y: 20 }, { x: 280, y: 20 }, { x: 280, y: 280 }, { x: 20, y: 280 }], null)!;
check("a roof that fills the picture: the widest cut of the cover's shape the picture allows", small.width === 300 && near(small.width / small.height, REPORT_CROP.aspect, 0.03));
check("no outline: a house-sized patch round the pin; nothing to centre on: no cut", !!reportCrop(src, null, { x: 600, y: 700 }) && reportCrop(src, null, null) === null && reportCrop(src, null, { x: 5000, y: 700 }) === null);
check("a picture placed by a lat/lng box (pixels not square on the ground) keeps the cover's shape in METRES", (() => { const c = reportCrop({ width: 1000, height: 1000, mPerPxX: 0.05, mPerPxY: 0.06 }, [{ x: 400, y: 400 }, { x: 600, y: 400 }, { x: 600, y: 560 }, { x: 400, y: 560 }], null)!; return near(c.widthM / c.heightM, REPORT_CROP.aspect, 0.03); })());
const wideCrop = reportCrop(src, roof, null, WIDE_CROP)!;
check("the property view shows clearly more ground than the cover, in a wider shape", wideCrop.widthM > crop.widthM * 1.25 && wideCrop.width / wideCrop.height > 2);
const ups = closeUpCrops(src, roof);
check("the close-ups: the roof's four quarters, north-west first, each at the cover's shape and inside the picture", ups.length === 4 && ups.map((u) => u.label).join() === "North-west,North-east,South-west,South-east" && ups.every((u) => near(u.width / u.height, REPORT_CROP.aspect, 0.03) && u.left >= 0 && u.top >= 0 && u.left + u.width <= src.width && u.top + u.height <= src.height) && ups[0].left < ups[1].left && ups[0].top < ups[2].top, ups.map((u) => [u.label, u.left, u.top, u.width]));
check("…together they cover the whole roof, overlapping a little", Math.min(...ups.map((u) => u.left)) <= 400 && Math.max(...ups.map((u) => u.left + u.width)) >= 800 && Math.min(...ups.map((u) => u.top)) <= 580 && Math.max(...ups.map((u) => u.top + u.height)) >= 820 && ups[0].left + ups[0].width > ups[1].left);
check("…none from a photo too soft to enlarge (Google's 10 cm), none without an outline, none of a shed", closeUpCrops({ ...src, mPerPxX: 0.1, mPerPxY: 0.1 }, roof).length === 0 && closeUpCrops(src, null).length === 0 && closeUpCrops(src, [{ x: 500, y: 600 }, { x: 600, y: 600 }, { x: 600, y: 660 }, { x: 500, y: 660 }]).length === 0);
check("print size: about 1,650 px wide, never more than four times the photo's own pixels", printSize({ width: 929, widthM: 46, heightM: 29 }).width === 1650 && printSize({ width: 250, widthM: 25, heightM: 16 }).width === 1000 && printSize({ width: 3000, widthM: 150, heightM: 94 }).width === 1650 && printSize({ width: 300, widthM: 15, heightM: 9 }, 900).width === 900);
check("the scale bar is a round number of feet near a fifth of the picture", scaleBarFt(120) === 25 && scaleBarFt(60) === 10 && scaleBarFt(260) === 50);

// ── The PDF ───────────────────────────────────────────────────────────────────────────────────────────────────────
const pages = (pdf: Buffer) => (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
(async () => {
  const sharp = (await import("sharp")).default;

  // ── The pictures, cut from a picture in hand ────────────────────────────────────────────────────────────────────
  // A made-up aerial: green yard, a grey roof 20 × 12 m. The cuts must put the grey in the middle and keep green round it.
  const GREEN = { r: 60, g: 140, b: 60 }, GREY = { r: 120, g: 120, b: 124 };
  const midOf = async (jpeg: Buffer) => {
    const { data: px, info } = await sharp(jpeg).raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => { const i = (Math.round(y) * info.width + Math.round(x)) * info.channels; return { r: px[i], g: px[i + 1], b: px[i + 2] }; };
    return { info, centre: at(info.width / 2, info.height / 2), corner: at(info.width * 0.04, info.height * 0.06) };
  };
  const greyish = (c: { r: number; g: number; b: number }) => Math.abs(c.r - c.g) < 14 && Math.abs(c.g - c.b) < 14;
  const greenish = (c: { r: number; g: number; b: number }) => c.g > c.r + 20 && c.g > c.b + 20;
  // 1. placed by its lat/lng corners (EagleView's way): 1,200 × 1,400 px at 5 cm, the roof at x 400–800, y 580–820
  const W = 1200, H = 1400, M = 0.05, LATC = 47.61, LNGC = -122.2;
  const lonSpan = (W * M) / (111_320 * Math.cos((LATC * Math.PI) / 180)), latSpan = (H * M) / 110_574;
  const bbox: [number, number, number, number] = [LNGC - lonSpan / 2, LATC - latSpan / 2, LNGC + lonSpan / 2, LATC + latSpan / 2];
  const at = (x: number, y: number) => ({ lng: bbox[0] + (x / W) * lonSpan, lat: bbox[3] - (y / H) * latSpan });
  const aerial = await sharp({ create: { width: W, height: H, channels: 3, background: GREEN } }).composite([{ input: { create: { width: 400, height: 240, channels: 3, background: GREY } }, left: 400, top: 580 }]).png().toBuffer();
  const roofLL = [at(400, 580), at(800, 580), at(800, 820), at(400, 820), at(400, 580)];
  const byBox = await cutBboxPicture({ bytes: new Uint8Array(aerial), bbox, outline: roofLL, pin: null });
  const boxLook = byBox ? await midOf(byBox.hero.jpeg) : null;
  check("a picture placed by its corners: the roof lands in the middle of the cover's cut, yard round it", !!boxLook && greyish(boxLook.centre) && greenish(boxLook.corner), boxLook && { centre: boxLook.centre, corner: boxLook.corner });
  check("…at print size and the cover's shape, the ground it shows said in feet", !!byBox && byBox.hero.width === 1650 && near(byBox.hero.width / byBox.hero.height, REPORT_CROP.aspect, 0.02) && near(byBox.hero.widthFt, (12 + 2 * 4.8) * REPORT_CROP.aspect * 3.28084, 1.5), byBox && [byBox.hero.width, byBox.hero.height, byBox.hero.widthFt]);
  const wideLook = byBox?.wide ? await midOf(byBox.wide.jpeg) : null;
  check("…the property view with it: wider ground, the roof still in its middle", !!byBox?.wide && byBox.wide.widthFt > byBox.hero.widthFt * 1.25 && !!wideLook && greyish(wideLook.centre) && greenish(wideLook.corner), byBox?.wide && [byBox.wide.widthFt, byBox.hero.widthFt]);
  const quarter = byBox?.closeUps[0] ? await midOf(byBox.closeUps[0].jpeg) : null;
  check("…and four close-ups from a 5 cm photo, each a part of the roof", byBox?.closeUps.length === 4 && byBox.closeUps[0].label === "North-west" && byBox.closeUps[0].width === 900 && !!quarter && greyish(quarter.centre), byBox?.closeUps.map((c) => [c.label, c.width]));
  check("…with no outline, a house-sized patch round the pin and no close-ups; a pin off the picture gives nothing", (await cutBboxPicture({ bytes: new Uint8Array(aerial), bbox, outline: null, pin: at(600, 700) }))?.closeUps.length === 0 && (await cutBboxPicture({ bytes: new Uint8Array(aerial), bbox, outline: null, pin: { lat: LATC + 1, lng: LNGC } })) === null);
  // 2. on a UTM grid (Google's way): 600 × 600 px at 10 cm, the roof 20 × 12 m in its middle
  const EPSG = 32610, o = toUtm(LATC, LNGC, EPSG), PX = 0.1, N = 600;
  const raw = new Uint8Array(N * N * 3);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const c = x >= 200 && x < 400 && y >= 240 && y < 360 ? GREY : GREEN;
    raw.set([c.r, c.g, c.b], (y * N + x) * 3);
  }
  const raster = { width: N, height: N, data: raw, pixelSizeM: PX, originX: o.e - (N * PX) / 2, originY: o.n + (N * PX) / 2, epsg: EPSG };
  const ll = (x: number, y: number) => fromUtm(raster.originX + x * PX, raster.originY - y * PX, EPSG);
  const byGrid = await cutUtmPicture({ raster, outline: [ll(200, 240), ll(400, 240), ll(400, 360), ll(200, 360), ll(200, 240)], pin: null });
  const gridLook = byGrid ? await midOf(byGrid.hero.jpeg) : null;
  check("a photograph on a UTM grid: the same — the roof in the middle, yard round it", !!gridLook && greyish(gridLook.centre) && greenish(gridLook.corner) && near(byGrid!.hero.widthFt, (12 + 2 * 4.8) * REPORT_CROP.aspect * 3.28084, 1.5), gridLook && { centre: gridLook.centre, corner: gridLook.corner, ft: byGrid!.hero.widthFt });
  check("…a 10 cm photo is enlarged four times at most, and gives no close-ups", !!byGrid && byGrid.hero.width === Math.round(((12 + 2 * 4.8) * REPORT_CROP.aspect) / PX) * 4 && byGrid.closeUps.length === 0, byGrid?.hero.width);
  const ask = googleAsk(outline, null);
  check("Google is asked at the roof's middle, 35 m out at least; with only a pin, round the pin; with neither, not at all", !!ask && ask.radiusM === 35 && near(ask.centre.lat, LAT0 + ((23 / R) * 180) / Math.PI, 1e-5) && googleAsk(null, { lat: 1, lng: 2 })?.radiusM === 35 && googleAsk(null, null) === null, ask);
  const bigAsk = googleAsk(ring([[0, 0], [160, 0], [160, 120], [0, 120]]), null);
  check("…a big roof is asked for further out", !!bigAsk && bigAsk.radiusM > 60, bigAsk?.radiusM);
  // 3. the marked face's picture: the hip house grey on green, on its reading's own window (0.1 m a pixel)
  const FW = 270, FH = 250, fwin = { e0: E0 - 5, n0: N0 + 15 };
  const fraw = new Uint8Array(FW * FH * 3);
  for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) {
    const e = x * 0.1 - 5, n = 15 - y * 0.1;
    const c = e >= 0 && e <= 17 && n >= 0 && n <= 10 ? GREY : GREEN;
    fraw.set([c.r, c.g, c.b], (y * FW + x) * 3);
  }
  const facePic = await cutFacePicture({ rgb: fraw, width: FW, height: FH, mPerPx: 0.1, window: fwin, face: shown });
  check("the marked face's picture: the face whole inside the cut, its eave under its ridge on the picture", !!facePic && facePic.on.ring.every((p) => p.x > 0.02 && p.x < 0.98 && p.y > 0.02 && p.y < 0.98) && (() => { const eave = facePic!.on.lines.find((l) => l.type === "EAVE")!, ridge = facePic!.on.lines.find((l) => l.type === "RIDGE")!; return eave.a.y > ridge.a.y && near(eave.a.y, eave.b.y, 1e-6); })(), facePic?.on.ring);
  check("…a face that runs off the photo is not shown at all", (await cutFacePicture({ rgb: fraw.subarray(0, 100 * FH * 3), width: 100, height: FH, mPerPx: 0.1, window: fwin, face: shown })) === null);

  console.log("── the PDF");
  // a real little picture, made here (the PDF reads the file it is given)
  const tinyJpeg = `data:image/jpeg;base64,${(await sharp({ create: { width: 48, height: 30, channels: 3, background: { r: 120, g: 130, b: 110 } } }).jpeg().toBuffer()).toString("base64")}`;
  const cover: ReportPdfPictures = { hero: tinyJpeg, wide: null, closeUps: [], face: null };
  const all: ReportPdfPictures = { hero: tinyJpeg, wide: { src: tinyJpeg, widthFt: 240 }, closeUps: ["North-west", "North-east", "South-west", "South-east"].map((label) => ({ label, src: tinyJpeg })), face: { src: tinyJpeg, ...onPic } };
  const render = (d: ReturnType<typeof roofReportData>, pictures: ReportPdfPictures) => renderToBuffer(createElement(RoofReportPdfDocument, { data: d, pictures }) as Parameters<typeof renderToBuffer>[0]);
  const contractor = await render(data, all);
  check("the contractor's copy with every picture: seven pages (cover, at a glance, the marked face, close-ups, lines, choices, list)", contractor.subarray(0, 4).toString() === "%PDF" && pages(contractor) === 7, pages(contractor));
  const homeowner = await render(roofReportData(input({ copy: "homeowner" })), all);
  check("the homeowner's copy: six pages — no material list", pages(homeowner) === 6 && homeowner.length < contractor.length, pages(homeowner));
  const plain = await render(data, cover);
  check("a roof with only its cover photo (no height map, a soft photo): five pages, the picture pages left out", pages(plain) === 5, pages(plain));
  const noPhoto = await render(bare, { hero: null, wide: null, closeUps: [], face: null });
  check("a roof with no photo, no outline and no size but its area still prints: three pages", noPhoto.subarray(0, 4).toString() === "%PDF" && pages(noPhoto) === 3, pages(noPhoto));
  // the most cut-up roof the estimator prices, tile, with a long address: nothing spills onto an extra page
  const big = roofReportData(input({ figures: { areaSqft: 6200, squares: 62, pitch: "10/12", facetCount: 30 }, facts: { ...facts, squares: 62, footprintSqft: 4700, facetCount: 30, shape: "complex", pitchFamilies: [{ pitch12: 10, share: 1 }], existingMaterial: "tile", state: "NC" }, state: "NC", measurement: { id: "cm0test0000report2", address: "2200 Longleaf Plantation Parkway Northwest", city: "Winston-Salem", state: "NC", zip: "27106", measuredAt: new Date() } }));
  const bigPdf = await render(big, all);
  check("a large cut-up tile roof with a long address: still seven pages, tile recommended", pages(bigPdf) === 7 && big.materials?.systemId === "concrete_tile" && big.choices.length === 3, [pages(bigPdf), big.choices.map((c) => c.label)]);
  if (process.env.ROOF_REPORT_OUT) {
    writeFileSync(path.join(process.env.ROOF_REPORT_OUT, "roof-report-contractor.pdf"), contractor);
    writeFileSync(path.join(process.env.ROOF_REPORT_OUT, "roof-report-homeowner.pdf"), homeowner);
    writeFileSync(path.join(process.env.ROOF_REPORT_OUT, "roof-report-big.pdf"), bigPdf);
  }
  console.log(bad ? `\n${bad} FAILED` : "\nall ok");
  process.exit(bad ? 1 : 0);
})();
