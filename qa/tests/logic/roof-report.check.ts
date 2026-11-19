// THE ROOF REPORT — WITHOUT THE DIAGRAM (owner, 2026-11-19: "lets forget about roof diagram … lets make professional
// roof report without diagram, just good polished pic of the roof … add the material lists with pricing per local
// state … pre-calculated material total cost"). A measured roof turned into the report: the headline as the roof page
// shows it, the lines as the estimator has them (estimated, and said so), the waste by its written rule, the material
// list priced for the state with its total (the contractor's copy only), the cover picture's cut — and the whole laid
// out as a PDF of three pages for the contractor, two for the homeowner, with no drawing in it. Pure, on a made-up
// T-shaped hip house in Texas.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/roof-report.check.ts
// ROOF_REPORT_OUT=<folder> also writes the two PDFs there to look at.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import type { InstantStructure } from "../../../src/lib/eagleview";
import { estimateEdges, estimateValleys, ringPerimeterFt, type RoofFacts } from "../../../src/lib/roofPackage/takeoff";
import { STATE_MATERIAL_INDEX, reportMaterials } from "../../../src/lib/roofReport/materials";
import { fromUtm, toUtm } from "../../../src/lib/roofFacets/geo";
import { cutBboxPicture, cutUtmPicture, googleAsk } from "../../../src/lib/roofReport/pictureCut";
import { REPORT_CROP, printSize, reportCrop, scaleBarFt } from "../../../src/lib/roofReport/pictureFrame";
import { roofReportData, squaresToThird, squaresWords, storiesFromEave, suggestedWaste, wasteTable, type RoofReportInput } from "../../../src/lib/roofReport/report";
import { RoofReportPdfDocument } from "../../../src/lib/pdf/RoofReportPdf";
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
  company: { name: "Test Roofing", phone: "(214) 555-0100", website: null, address: null, logoSrc: null },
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
check("no drawing of the roof is left in the report's data", !("plan" in data) && !("facetsTable" in data) && !("traced" in data) && !("outline" in (data.photo as object)));
check("the squares to order follow the suggested waste", data.suggestedWastePct === suggestedWaste(facts) && data.orderSquares === squaresToThird(2140 * (1 + data.suggestedWastePct / 100)));
const fact = (label: string) => data.facts.find((f) => f.label === label)?.value;
check("the facts read in plain words", fact("Roofing now") === "Shingle" && fact("Condition") === "Fair" && fact("Roof age") === "About 17 years" && fact("Chimney") === "Yes" && fact("Solar panels") === "None" && fact("Rooftop AC units") === "None" && fact("Roof hidden from above") === "None" && fact("Trees over the roof") === "Minor", data.facts);
check("eave heights by side", data.eaves.length === 4 && data.eaves.find((e) => e.side === "South")?.feet === 11);
check("check on site: the chimney, the estimated lines, the trees", data.checkOnSite.some((t) => /chimney/i.test(t)) && data.checkOnSite.some((t) => /estimated/i.test(t)) && data.checkOnSite.some((t) => /Trees hang/i.test(t)));
check("how it was measured says the lines were not traced, and that nothing is drawn on the photo", data.howMeasured.some((t) => /not traced line by line/i.test(t)) && data.howMeasured.some((t) => /Nothing is drawn on it/i.test(t)) && data.howMeasured.some((t) => /EagleView's aerial measurement/.test(t)));
const google = roofReportData(input({ source: "google", photo: { from: "google", date: null, widthFt: 110 } }));
check("a roof EagleView could not measure says so: an estimate from Google's data", google.headline.areaFrom === "google" && google.howMeasured.some((t) => /estimate from Google/i.test(t)));
const bare = roofReportData(input({ main: null, facts: null, figures: { areaSqft: 1800, squares: 18, pitch: null, facetCount: null }, photo: { from: null, date: null, widthFt: null } }));
check("a roof with nothing but its size still makes a report: no lines, no materials, a dash for the pitch", bare.headline.areaSqft === 1800 && bare.headline.pitch === "—" && bare.lines.length === 0 && bare.materials === null && bare.waste.length > 0);

// ── The material list and its cost ────────────────────────────────────────────────────────────────────────────────
console.log("── materials and cost");
const m = data.materials!;
check("the contractor's copy carries the material list; the homeowner's never does", !!m && roofReportData(input({ copy: "homeowner" })).materials === null);
check("a 30-year architectural shingle, at the report's own waste", m.system === "Architectural shingle · 30-yr" && m.wastePct === data.suggestedWastePct, [m.system, m.wastePct]);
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
check("…a believable figure: $230–$420 of material a square", m.perSquare >= 230 && m.perSquare <= 420, m.perSquare);
check("the same roof in other materials: a Class 4 shingle (Texas insurers discount it) and metal, each dearer", m.options.length === 2 && /Class 4/.test(m.options[0].label) && /insurers in Texas/.test(m.options[0].why ?? "") && m.options[0].total > m.total && /metal/i.test(m.options[1].label) && m.options[1].total > m.options[0].total, m.options);
check("the lines roofers there use most: three brands, each once, with a reason", m.brands.length === 3 && new Set(m.brands.map((b) => b.name.split(" ")[0])).size === 3 && m.brands.every((b) => !!b.why), m.brands);
check("the notes say what the prices are, the tax, the waste, and what is left out", m.notes.some((n) => /Texas/.test(n) && /2% under/.test(n)) && m.notes.some((n) => /6\.25%/.test(n)) && m.notes.some((n) => /Waste/.test(n)) && m.notes.some((n) => /Not in the list/.test(n)) && m.notes.some((n) => /closed-cut/i.test(n)));
const hi = reportMaterials(facts, "HI", m.wastePct)!;
const or = reportMaterials(facts, "OR", m.wastePct)!;
const none = reportMaterials(facts, null, m.wastePct)!;
check("Hawaii pays 17% more for the same goods; Oregon has no sales tax; an unknown state gets US prices and no tax line",
  near(hi.subtotal / none.subtotal, 1.17, 0.005) && or.taxRate === 0 && or.tax === 0 && or.total === or.subtotal && none.index === 1 && none.taxRate === null && none.total === none.subtotal, [hi.subtotal, none.subtotal, or.tax]);
const tile = reportMaterials({ ...facts, existingMaterial: "tile" }, "FL", m.wastePct)!;
check("a tile roof: the basic list is still shingles, and like-for-like tile leads the other materials", tile.system === "Architectural shingle · 30-yr" && /tile/i.test(tile.options[0].label) && /Like for like/.test(tile.options[0].why ?? ""), tile.options);
const flat = reportMaterials({ ...facts, shape: "flat", pitchFamilies: [{ pitch12: 0.5, share: 1 }], existingMaterial: "membrane" }, "TX")!;
check("a flat roof is priced as a membrane, not shingles, with no other materials offered", !/shingle/i.test(flat.system) && flat.options.length === 0 && flat.total > 0, flat.system);
check("every state has an index, the lower 48 within a few points of 1", Object.keys(STATE_MATERIAL_INDEX).length === 51 && Object.entries(STATE_MATERIAL_INDEX).every(([s, v]) => (s === "AK" || s === "HI" ? v > 1.1 : v >= 0.95 && v <= 1.05)) && Object.keys(STATE_MATERIAL_INDEX).every((s) => s in STATE_SALES_TAX));

// ── The cover picture's cut ───────────────────────────────────────────────────────────────────────────────────────
console.log("── the cover picture's cut");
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
check("print size: about 1,650 px wide, never more than four times the photo's own pixels", printSize({ width: 929, widthM: 46, heightM: 29 }).width === 1650 && printSize({ width: 250, widthM: 25, heightM: 16 }).width === 1000 && printSize({ width: 3000, widthM: 150, heightM: 94 }).width === 1650);
check("the scale bar is a round number of feet near a fifth of the picture", scaleBarFt(120) === 25 && scaleBarFt(60) === 10 && scaleBarFt(260) === 50);

// ── The PDF ───────────────────────────────────────────────────────────────────────────────────────────────────────
const pages = (pdf: Buffer) => (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
(async () => {
  const sharp = (await import("sharp")).default;

  // ── The cover picture, cut from a picture in hand ───────────────────────────────────────────────────────────────
  // A made-up aerial: green yard, a grey roof 20 × 12 m. The cut must put the grey in the middle and keep green round it.
  const GREEN = { r: 60, g: 140, b: 60 }, GREY = { r: 120, g: 120, b: 124 };
  const midOf = async (jpeg: Buffer) => {
    const { data, info } = await sharp(jpeg).raw().toBuffer({ resolveWithObject: true });
    const px = (x: number, y: number) => { const i = (Math.round(y) * info.width + Math.round(x)) * info.channels; return { r: data[i], g: data[i + 1], b: data[i + 2] }; };
    return { info, centre: px(info.width / 2, info.height / 2), corner: px(info.width * 0.04, info.height * 0.06) };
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
  const boxLook = byBox ? await midOf(byBox.jpeg) : null;
  check("a picture placed by its corners: the roof lands in the middle of the cut, yard round it", !!boxLook && greyish(boxLook.centre) && greenish(boxLook.corner), boxLook && { centre: boxLook.centre, corner: boxLook.corner });
  check("…at print size and the cover's shape, the ground it shows said in feet", !!byBox && byBox.width === 1650 && near(byBox.width / byBox.height, REPORT_CROP.aspect, 0.02) && near(byBox.widthFt, (12 + 2 * 4.8) * REPORT_CROP.aspect * 3.28084, 1.5), byBox && [byBox.width, byBox.height, byBox.widthFt]);
  check("…with no outline, a house-sized patch round the pin; a pin off the picture gives no cut", !!(await cutBboxPicture({ bytes: new Uint8Array(aerial), bbox, outline: null, pin: at(600, 700) })) && (await cutBboxPicture({ bytes: new Uint8Array(aerial), bbox, outline: null, pin: { lat: LATC + 1, lng: LNGC } })) === null);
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
  const gridLook = byGrid ? await midOf(byGrid.jpeg) : null;
  check("a photograph on a UTM grid: the same — the roof in the middle, yard round it", !!gridLook && greyish(gridLook.centre) && greenish(gridLook.corner) && near(byGrid!.widthFt, (12 + 2 * 4.8) * REPORT_CROP.aspect * 3.28084, 1.5), gridLook && { centre: gridLook.centre, corner: gridLook.corner, ft: byGrid!.widthFt });
  check("…a 10 cm photo is enlarged four times at most", !!byGrid && byGrid.width === Math.round(((12 + 2 * 4.8) * REPORT_CROP.aspect) / PX) * 4, byGrid?.width);
  const ask = googleAsk(outline, null);
  check("Google is asked at the roof's middle, 25 m out at least; with only a pin, round the pin; with neither, not at all", !!ask && ask.radiusM === 25 && near(ask.centre.lat, LAT0 + ((23 / R) * 180) / Math.PI, 1e-5) && googleAsk(null, { lat: 1, lng: 2 })?.radiusM === 30 && googleAsk(null, null) === null, ask);
  const bigAsk = googleAsk(ring([[0, 0], [120, 0], [120, 90], [0, 90]]), null);
  check("…a big roof is asked for further out", !!bigAsk && bigAsk.radiusM > 40, bigAsk?.radiusM);

  console.log("── the PDF");
  // a real little picture, made here (the PDF reads the file it is given)
  const tinyJpeg = `data:image/jpeg;base64,${(await sharp({ create: { width: 48, height: 30, channels: 3, background: { r: 120, g: 130, b: 110 } } }).jpeg().toBuffer()).toString("base64")}`;
  const contractor = await renderToBuffer(createElement(RoofReportPdfDocument, { data, pictureSrc: tinyJpeg }) as Parameters<typeof renderToBuffer>[0]);
  check("the contractor's copy: a PDF of three pages (cover, measurements, materials and cost)", contractor.subarray(0, 4).toString() === "%PDF" && pages(contractor) === 3, pages(contractor));
  const homeowner = await renderToBuffer(createElement(RoofReportPdfDocument, { data: roofReportData(input({ copy: "homeowner" })), pictureSrc: tinyJpeg }) as Parameters<typeof renderToBuffer>[0]);
  check("the homeowner's copy: two pages, no material cost", pages(homeowner) === 2 && homeowner.length < contractor.length, pages(homeowner));
  const noPhoto = await renderToBuffer(createElement(RoofReportPdfDocument, { data: bare, pictureSrc: null }) as Parameters<typeof renderToBuffer>[0]);
  check("a roof with no photo and no outline still prints: two pages", noPhoto.subarray(0, 4).toString() === "%PDF" && pages(noPhoto) === 2, pages(noPhoto));
  // the most cut-up roof the estimator prices, in the longest-named state: still three pages
  const big = roofReportData(input({ figures: { areaSqft: 6200, squares: 62, pitch: "10/12", facetCount: 30 }, facts: { ...facts, squares: 62, footprintSqft: 4700, facetCount: 30, shape: "complex", pitchFamilies: [{ pitch12: 10, share: 1 }], existingMaterial: "tile", state: "NC" }, state: "NC", measurement: { id: "cm0test0000report2", address: "2200 Longleaf Plantation Parkway Northwest", city: "Winston-Salem", state: "NC", zip: "27106", measuredAt: new Date() } }));
  const bigPdf = await renderToBuffer(createElement(RoofReportPdfDocument, { data: big, pictureSrc: tinyJpeg }) as Parameters<typeof renderToBuffer>[0]);
  check("a large cut-up tile roof with a long address: still three pages", pages(bigPdf) === 3 && (big.materials?.options.length ?? 0) === 3, [pages(bigPdf), big.materials?.options.map((o) => o.label)]);
  if (process.env.ROOF_REPORT_OUT) {
    writeFileSync(path.join(process.env.ROOF_REPORT_OUT, "roof-report-contractor.pdf"), contractor);
    writeFileSync(path.join(process.env.ROOF_REPORT_OUT, "roof-report-homeowner.pdf"), homeowner);
    writeFileSync(path.join(process.env.ROOF_REPORT_OUT, "roof-report-big.pdf"), bigPdf);
  }
  console.log(bad ? `\n${bad} FAILED` : "\nall ok");
  process.exit(bad ? 1 : 0);
})();
