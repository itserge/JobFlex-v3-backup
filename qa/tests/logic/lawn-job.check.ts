// Lawn estimator, the job (2026-11-17): ground to clear as its own area (two overlapping counted once, a patch inside
// a lawn off the lawn), land clearing priced by what stands on it and whether it's hauled, the market shown only from
// a quarter acre; a one-time job against a regular service — one mowing a third dearer, every service once, the plan's
// monthly without the land clearing; the contractor's own prices kept apart for each kind of job; the price steps;
// what a client's row reads (paying, late, waiting, not sent, stopped); the smart weekday for a yard that just joined
// (the day of the clients nearest it, when it has room; else the lightest); the quick estimate's yard by numbers; and
// WHAT STANDS ON THE GROUND TO CLEAR, read from a made-up tree-height map — seven trees of three sizes counted, how
// wooded, needles told from leaves, the brush, the tree within reach of a building — and the price that follows it.
// GRAVEL, PRESSURE WASHING AND THE ROOF (2026-11-20): each its own area (off the grass it lies in, an overlap of two
// of a kind counted once); gravel by the cubic yards its depth takes, inside the market's range, an install for the
// tax; a pressure wash by the square foot, easing on a big area; a roof bigger than its outline by its slope, dearer
// steep, tall or mossy, its wash a one-time job and its treatment one that can sit on a plan; what the photo reads
// offered as areas (the drive, the house); the quick estimate's three more numbers; old estimates read as before.
//   npx tsx qa/tests/logic/lawn-job.check.ts
import { CLS } from "../../../src/lib/lawn/classify";
import { slopeBands } from "../../../src/lib/lawn/measure";
import { encodeLabels, type LawnSite } from "../../../src/lib/lawn/site";
import { fromPx, type Grid } from "../../../src/lib/lawn/geo";
import { ringSqft, shapeAreas, measureShapes, cleanShapes, nameFor, outlineAt, piecesSqft, readPieces, type LawnShape } from "../../../src/lib/lawn/shapes";
import { priceYard, cleanLawnSettings, cleanOptions, DEFAULT_LAWN_SETTINGS, DEFAULT_OPTIONS, CLEARING, gravelTons, gravelYards, roofSurface, type ServiceOptions } from "../../../src/lib/lawn/pricing";
import { defaultPicked, jobLines, jobQuote, jobTotals, lawnClientState, onceQuote, ONCE_MOW_FACTOR, ONE_TIME_ONLY, quickMeasures, stepPrice, typedPrice, withPrices } from "../../../src/lib/lawn/job";
import { bestWeekday, nearStart, type Placed } from "../../../src/lib/lawn/routes";
import { clearingWork, packCanopy, readClearing, treeKind, usualTrees, TREE_HOURS } from "../../../src/lib/lawn/clearing";
import { seasonCalendar } from "../../../src/lib/lawn/calendar";
import { rulesAt } from "../../../src/lib/lawn/rules";
import { lawnTaxed } from "../../../src/lib/lawn/tax";

let bad = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

/* A bare lot, 0.3 m a pixel, 400 × 400 px (≈ 394 × 394 ft, about 3.5 acres): nothing read on it. */
const W = 400;
const grid: Grid = { box: [0, 0, 120, 120], w: W, h: W, gsdM: 0.3, lat: 0 };
const L = new Uint8Array(W * W).fill(CLS.NATURAL);
const ringOf = (pts: Array<[number, number]>) => pts.map(([x, y]) => fromPx(grid, { x, y }));
const site = { v: 1, address: "", lat: 0, lng: 0, state: "WA", place: "", locationFactor: 1, photo: null, grid, lot: { ring: ringOf([[0, 0], [W, 0], [W, W], [0, W]]), source: "parcel", parcelId: null, acreage: null, stories: null }, labels: encodeLabels(L), readLabels: encodeLabels(L), slope: slopeBands(null, 0, 0, 1), sources: { parcel: true, footprints: true, canopyMap: true, lidar: false }, readAt: "" } as unknown as LawnSite;
const rect = (x0: number, y0: number, x1: number, y1: number) => ringOf([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);

console.log("── ground to clear, as an area");
const lawn: LawnShape = { id: "l", kind: "lawn", name: "Back lawn", ring: rect(10, 10, 110, 110) };
const clearA: LawnShape = { id: "a", kind: "clear", name: "Clearing", ring: rect(150, 10, 250, 110) };
const clearB: LawnShape = { id: "b", kind: "clear", name: "Clearing 2", ring: rect(200, 40, 300, 140) };
const a1 = shapeAreas(site, [lawn, clearA]);
check("a patch to clear is its own area", near(a1.clearSqft, ringSqft(clearA.ring), 2) && near(a1.lawnSqft, ringSqft(lawn.ring), 2), `${a1.clearSqft} vs ${Math.round(ringSqft(clearA.ring))}`);
const a2 = shapeAreas(site, [clearA, clearB]);
const both2 = ringSqft(clearA.ring) + ringSqft(clearB.ring) - ringSqft(rect(200, 40, 250, 110));
check("two patches that overlap count the overlap once", near(a2.clearSqft, both2, 60), `${a2.clearSqft} vs ${Math.round(both2)}`);
const inside: LawnShape = { id: "i", kind: "clear", name: "Clearing 3", ring: rect(40, 40, 60, 60) };
const a3 = shapeAreas(site, [lawn, inside]);
check("a patch to clear inside a lawn comes off the lawn", near(a3.lawnSqft, ringSqft(lawn.ring) - ringSqft(inside.ring), 2) && near(a3.clearSqft, ringSqft(inside.ring), 2));
check("the measures carry the ground to clear", measureShapes(site, L, [lawn, clearA]).measures.clearSqft === a1.clearSqft);
check("no patch: nothing to clear", (measureShapes(site, L, [lawn]).measures.clearSqft ?? 0) === 0);
check("a clearing patch is named Clearing, numbered when taken", nameFor("clear", "back", []) === "Clearing" && nameFor("clear", "front", ["Clearing"]) === "Clearing 2");
const kept = cleanShapes([{ id: "x", kind: "clear", name: "", ring: clearA.ring }, { kind: "pond", ring: clearA.ring }]);
check("a clearing patch is kept off the wire, an unknown kind is not", kept?.length === 1 && kept[0].kind === "clear" && kept[0].name === "Clearing");

console.log("── land clearing, priced");
const ctx = (shapes: LawnShape[], options: ServiceOptions = DEFAULT_OPTIONS) => ({ measures: measureShapes(site, L, shapes).measures, settings: DEFAULT_LAWN_SETTINGS, options, locationFactor: 1, state: "WA", ownRate: true });
const clearOf = (shapes: LawnShape[], o: Partial<ServiceOptions["clearing"]> = {}) => priceYard(ctx(shapes, { ...DEFAULT_OPTIONS, clearing: { ...DEFAULT_OPTIONS.clearing, ...o } })).services.find((x) => x.id === "clearing");
check("no patch drawn: no land clearing on the job", !clearOf([lawn]));
const small = [clearA]; // ≈ 9,700 sq ft
const cg = clearOf(small, { level: "grass" })!;
const cb = clearOf(small, { level: "brush" })!;
const ct = clearOf(small, { level: "trees" })!;
check("tall grass is cheaper than brush, brush than small trees", cg.unitPrice < cb.unitPrice && cb.unitPrice < ct.unitPrice, `${cg.unitPrice} < ${cb.unitPrice} < ${ct.unitPrice}`);
check("the crew's time follows the production rate", near(cb.hours, ringSqft(clearA.ring) / CLEARING.brush.sqftPerHr + 2 * 0.75 + (8 / 60) * 2, 0.05), `${cb.hours} h`);
const noHaul = clearOf(small, { level: "brush", haul: false })!;
check("hauled away costs more than left on site, and the words say which", cb.unitPrice > noHaul.unitPrice && /hauled away \(2 trailer loads\)/.test(cb.desc) && /piled on site/.test(noHaul.desc), `${cb.unitPrice} vs ${noHaul.unitPrice}`);
check("tall grass is mulched where it falls: nothing to haul", /mulched where it falls/.test(cg.desc) && clearOf(small, { level: "grass", haul: false })!.unitPrice === cg.unitPrice);
check("it is one job, not a visit", cb.unit === "lot" && cb.qty === 1);
check("a small patch shows no market range (a crew's half day, not a slice of an acre)", !cb.market);
const acre = [{ ...clearA, ring: rect(10, 10, 240, 240) }]; // ≈ 1.18 acres
const big = clearOf(acre, { level: "brush", haul: false })!;
const acres = ringSqft(acre[0].ring) / 43560;
check("from a quarter acre the market range shows, by the acre", !!big.market && near(big.market!.low, acres * 580, 2) && near(big.market!.high, acres * 2100, 3), JSON.stringify(big.market));
check("brush by the acre lands inside the market's range", big.unitPrice >= big.market!.low && big.unitPrice <= big.market!.high, `${big.unitPrice} in ${big.market!.low}–${big.market!.high}`);
check("a tiny patch is never under two minimum stops", clearOf([{ ...clearA, ring: rect(10, 10, 14, 14) }], { level: "grass" })!.unitPrice === DEFAULT_LAWN_SETTINGS.minimumStop * 2);

console.log("── options off the wire");
const co = cleanOptions({ jobType: "once", prices: { once: { mow: 80, pond: 5, fert: -3 }, plan: "x" }, clearing: { level: "trees", haul: false } });
check("the job, the prices and the clearing come through clean", co.jobType === "once" && co.prices.once.mow === 80 && !("pond" in co.prices.once) && !("fert" in co.prices.once) && Object.keys(co.prices.plan).length === 0 && co.clearing.level === "trees" && co.clearing.haul === false);
const old = cleanOptions({ frequency: "biweekly", fertRounds: 4 });
check("an estimate saved before the job cards is a regular service, the ground read by the photo, hauled", old.jobType === "plan" && old.clearing.level === "auto" && old.clearing.haul === true && old.clearing.stumps === false && old.clearing.trees === null && old.frequency === "biweekly");
const ct2 = cleanOptions({ clearing: { level: "auto", stumps: true, trees: { small: 3.4, medium: -2, large: "x" } } });
check("the contractor's own tree count comes through whole and never negative", ct2.clearing.stumps === true && ct2.clearing.trees?.small === 3 && ct2.clearing.trees?.medium === 0 && ct2.clearing.trees?.large === 0);

console.log("── a one-time job against a regular service");
const bed: LawnShape = { id: "bd", kind: "bed", name: "Back bed", ring: rect(120, 150, 160, 190) };
const season = priceYard(ctx([lawn, bed, clearA]));
const once = onceQuote(season);
const mowS = season.services.find((x) => x.id === "mow")!;
const mowO = once.services.find((x) => x.id === "mow")!;
check("a one-time mowing is a third dearer than a weekly visit, once", mowO.qty === 1 && mowO.unitPrice === Math.round((mowS.unitPrice * ONCE_MOW_FACTOR) / 5) * 5 && mowO.name === "One-time mowing" && /one visit/.test(mowO.desc), `${mowS.unitPrice} → ${mowO.unitPrice}`);
check("the season keeps its visits", mowS.qty > 10 && !/one visit/.test(mowS.desc));
check("one application of fertilizer, one bed weeding", once.services.find((x) => x.id === "fert")!.qty === 1 && once.services.find((x) => x.id === "bedWeeding")!.qty === 1 && /^One application/.test(once.services.find((x) => x.id === "fert")!.desc));
check("the mulch keeps its cubic yards", once.services.find((x) => x.id === "mulch")!.qty === season.services.find((x) => x.id === "mulch")!.qty);
const dOnce = defaultPicked(once.services, "once");
const dPlan = defaultPicked(season.services, "plan");
check("a one-time job starts with what was drawn: mowing, mulch, clearing", [...dOnce].sort().join() === "clearing,mow,mulch");
check("a regular service starts with the season's core", dPlan.has("mow") && dPlan.has("fert") && dPlan.has("springCleanup") && dPlan.has("clearing") && !dPlan.has("overseed"));
const taxed = (cls: "service" | "install") => lawnTaxed("WA", cls);
const linesOnce = jobLines(once, dOnce, "once", []);
const tOnce = jobTotals(linesOnce, "once", taxed);
check("a one-time job is one total", tOnce.total === linesOnce.reduce((t, l) => t + l.unitPrice * l.qty, 0) && tOnce.oneTime === tOnce.total && tOnce.monthly === 0 && tOnce.season === 0);
const rules = rulesAt("WA", null, "");
const cal = seasonCalendar({ start: new Date(Date.UTC(2026, 2, 1)), quote: season, picked: dPlan, fertRounds: 5, frequency: "weekly", rules, crewSize: 2 });
const linesPlan = jobLines(season, dPlan, "plan", cal);
const tPlan = jobTotals(linesPlan, "plan", taxed);
const clearing = season.services.find((x) => x.id === "clearing")!;
check("the plan's mowing is counted from its calendar", linesPlan.find((l) => l.id === "mow")!.qty === cal.filter((v) => v.service === "mow").length);
check("land clearing is never on the monthly bill", tPlan.oneTime === clearing.unitPrice && near(tPlan.season, tPlan.total - clearing.unitPrice, 0.01) && near(tPlan.monthly, tPlan.season / 12, 0.01), `${tPlan.monthly} a month, ${tPlan.oneTime} apart`);
check("the calendar books no land clearing", !cal.some((v) => v.service === "clearing"));
check("the visit's price is the mowing's", tPlan.perVisit === mowS.unitPrice && tOnce.perVisit === mowO.unitPrice);
check("WA taxes lawn care: the taxed lines are counted", tOnce.taxable === tOnce.total);

console.log("── the contractor's own prices");
const mine = withPrices(season, { mow: 99 });
check("a typed price wins, the estimator's is kept beside it", mine.services.find((x) => x.id === "mow")!.unitPrice === 99 && mine.services.find((x) => x.id === "mow")!.suggested === mowS.unitPrice);
check("typing the estimator's own price is no change", withPrices(season, { mow: mowS.unitPrice }).services.find((x) => x.id === "mow")!.suggested == null);
const prices = { once: { mow: 150 }, plan: { mow: 60 } };
check("each kind of job keeps its own prices", jobQuote(season, "once", prices).services.find((x) => x.id === "mow")!.unitPrice === 150 && jobQuote(season, "plan", prices).services.find((x) => x.id === "mow")!.unitPrice === 60);
check("the plan's own mowing price reaches its calendar", seasonCalendar({ start: new Date(Date.UTC(2026, 2, 1)), quote: jobQuote(season, "plan", prices), picked: dPlan, fertRounds: 5, frequency: "weekly", rules, crewSize: 2 }).filter((v) => v.service === "mow").every((v) => v.price === 60));
check("a typed price: dollars and cents, empty goes back", typedPrice("$1,250.50") === 1250.5 && typedPrice("45") === 45 && typedPrice("") === null && typedPrice("   ") === null);
check("the steps: $5 under $200, $25 under $1,000, $50 beyond", stepPrice(45, 1) === 50 && stepPrice(45, -1) === 40 && stepPrice(47, 1) === 50 && stepPrice(47, -1) === 45 && stepPrice(250, 1) === 275 && stepPrice(1200, -1) === 1150 && stepPrice(0, -1) === 0);

console.log("── what a client's row reads");
const now = new Date("2026-11-17T12:00:00Z");
check("running, nothing unpaid: paying", lawnClientState("ACTIVE", [], now) === "paying");
check("running, a bill not due yet: still paying", lawnClientState("ACTIVE", [new Date("2026-11-25T00:00:00Z")], now) === "paying");
check("running, a bill past due: late", lawnClientState("ACTIVE", [new Date("2026-11-25T00:00:00Z"), new Date("2026-11-01T00:00:00Z")], now) === "late");
check("sent: waiting; made: not sent; canceled or run out: stopped", lawnClientState("SENT", [], now) === "waiting" && lawnClientState("DRAFT", [], now) === "unsent" && lawnClientState("CANCELED", [], now) === "stopped" && lawnClientState("EXPIRED", [], now) === "stopped");

console.log("── the smart weekday for a yard that just joined");
const at = (lat: number, lng: number) => ({ lat, lng });
const west: Placed[] = [at(47.6, -122.4), at(47.601, -122.401), at(47.602, -122.399)].map((x) => ({ at: x, minutes: 45, weekday: 1 }));
const east: Placed[] = [at(47.6, -122.1), at(47.601, -122.101)].map((x) => ({ at: x, minutes: 45, weekday: 3 }));
const town = [...west, ...east];
const d0 = bestWeekday({ at: at(47.6, -122.3), minutes: 45 }, []);
check("the first yard of all takes Monday", d0.weekday === 1 && d0.why === "first");
const d1 = bestWeekday({ at: at(47.6005, -122.4005), minutes: 45 }, town);
check("a yard beside the Monday clients goes on Monday, and says how many are close", d1.weekday === 1 && d1.why === "near" && d1.near === 3, JSON.stringify(d1));
const d2 = bestWeekday({ at: at(47.6005, -122.1005), minutes: 45 }, town);
check("a yard beside the Wednesday clients goes on Wednesday", d2.weekday === 3 && d2.why === "near" && d2.near === 2, JSON.stringify(d2));
const d3 = bestWeekday({ at: at(48.5, -121), minutes: 45 }, town);
check("far from everyone: the lightest day, an empty one first", d3.weekday === 2 && d3.why === "light", JSON.stringify(d3));
const full = west.map((x) => ({ ...x, minutes: 150 }));
const d4 = bestWeekday({ at: at(47.6005, -122.4005), minutes: 45 }, [...full, ...east]);
check("a day with no room is passed over, however near", d4.weekday !== 1 && d4.why === "light", JSON.stringify(d4));
const d5 = bestWeekday({ at: null, minutes: 45 }, town);
check("no place known: the lightest day", d5.why === "light" && d5.weekday === 2);
const d6 = bestWeekday({ at: at(47.6005, -122.4005), minutes: 45 }, west.map((x) => ({ ...x, weekday: 6 })), { days: 5 });
check("a Saturday route stays a day to join", d6.weekday === 6 && d6.why === "near");

const shopNear = at(47.61, -122.33);
check("a shop near the day's stops is the day's start", nearStart(shopNear, west) === shopNear);
check("a shop in another state is no start at all", nearStart(at(41.77, -88.15), west) === null);
check("no shop, or no stops: as given", nearStart(null, west) === null && nearStart(shopNear, []) === shopNear);

console.log("── the quick estimate: the yard by its numbers");
const qm = quickMeasures({ lawn: 5000, bed: 500, clear: 1000 });
check("the numbers as typed, no house, flat", qm.lawnSqft === 5000 && qm.bedSqft === 500 && qm.clearSqft === 1000 && qm.houseSqft === 0 && qm.slope.flat === 1 && qm.treesInLawn === 0);
const qq = priceYard({ measures: qm, settings: DEFAULT_LAWN_SETTINGS, options: DEFAULT_OPTIONS, locationFactor: 1, state: "WA", ownRate: true });
const ids = qq.services.map((x) => x.id);
const qmow = qq.services.find((x) => x.id === "mow")!;
check("it prices like a yard that size: mowing, mulch, clearing — and no gutters", ids.includes("mow") && ids.includes("mulch") && ids.includes("clearing") && !ids.includes("gutters"), ids.join());
check("a medium yard's mowing lands in the market's range", qmow.unitPrice >= qmow.market!.low * 0.85 && qmow.unitPrice <= qmow.market!.high * 1.15, `${qmow.unitPrice} in ${qmow.market!.low}–${qmow.market!.high}`);
check("nothing typed: nothing to price", priceYard({ measures: quickMeasures({ lawn: 0, bed: 0, clear: 0 }), settings: DEFAULT_LAWN_SETTINGS, options: DEFAULT_OPTIONS, locationFactor: 1, state: "WA", ownRate: true }).services.length === 0);
const junk = quickMeasures({ lawn: -5, bed: Number.NaN, clear: 1e9 });
check("junk is held to sense", junk.lawnSqft === 0 && junk.bedSqft === 0 && junk.clearSqft === 2_000_000);
check("only ground to clear: a one-time job with no grass", priceYard({ measures: quickMeasures({ lawn: 0, bed: 0, clear: 2000 }), settings: DEFAULT_LAWN_SETTINGS, options: DEFAULT_OPTIONS, locationFactor: 1, state: "WA", ownRate: true }).services.map((x) => x.id).join() === "clearing");

console.log("── what stands on the ground to clear");
// A made-up patch of woods on the same 0.3 m grid: cones for crowns (the top at the trunk, 40% of it at the crown's
// edge), needles dark in near-infrared and leaves bright, a lawn for the photo to know a leaf by, a strip of brush,
// and a building just outside the clearing.
const chm = new Float32Array(W * W);
const nirW = new Uint8Array(W * W).fill(90);
const Lw = new Uint8Array(L);
const plant = (cx: number, cy: number, heightM: number, crownM: number, needles: boolean) => {
  const r = crownM / 0.3;
  for (let y = Math.floor(cy - r); y <= cy + r; y++)
    for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d > r) continue;
      const i = y * W + x;
      chm[i] = Math.max(chm[i], heightM * (1 - (0.6 * d) / r));
      Lw[i] = CLS.TREE;
      nirW[i] = needles ? 70 : 185;
    }
};
for (const [x, y] of [[165, 25], [165, 60], [165, 95]] as const) plant(x, y, 6, 2, true);
plant(200, 25, 6, 2, false);
plant(200, 70, 12, 3.2, true);
plant(235, 40, 12, 3.2, true);
plant(230, 90, 24, 4.5, true);
for (let y = 40; y < 80; y++) for (let x = 176; x < 186; x++) chm[y * W + x] = 2; // brush, 2 m high
for (let y = 300; y < 340; y++)
  for (let x = 300; x < 340; x++) {
    Lw[y * W + x] = CLS.LAWN;
    nirW[y * W + x] = 200;
  }
for (let y = 112; y < 125; y++) for (let x = 236; x < 250; x++) Lw[y * W + x] = CLS.BUILDING;
const packed = packCanopy(chm, nirW, Lw, grid);
check("the height map is kept coarse: about 1.2 m a cell", packed.k === 4 && packed.w === 100 && packed.h === 100);
const woods = readClearing({ grid, canopy: packed, labels: Lw, rings: [clearA.ring] })!;
check("seven trees found, by size: 4 small, 2 medium, 1 large", woods.trees.small === 4 && woods.trees.medium === 2 && woods.trees.large === 1, JSON.stringify(woods.trees));
check("the tallest is about 75 ft (the 79 ft tip, averaged over its cell)", woods.tallestFt >= 68 && woods.tallestFt <= 80, `${woods.tallestFt}`);
check("how wooded: about a fifth under trees — lightly wooded", woods.density === "light" && woods.cover > 0.12 && woods.cover < 0.26, `${Math.round(woods.cover * 100)}%`);
check("needles told from leaves: mostly evergreen", treeKind(woods.needles) === "needles" && woods.needles! > 0.8 && woods.needles! < 1, `${woods.needles}`);
check("the brush strip is measured (about 390 sq ft)", near(woods.brushSqft, 390, 170), `${woods.brushSqft}`);
check("the three shares make the ground read", near(woods.canopySqft + woods.brushSqft + woods.openSqft, woods.sqft, 2) && near(woods.sqft, ringSqft(clearA.ring), 450), `${woods.sqft}`);
check("one tree stands within falling reach of the building: the large one", woods.nearBuilding === 1, `${woods.nearBuilding}`);
check("ground with nothing on it reads open, no trees", (() => {
  const bare = readClearing({ grid, canopy: packed, labels: Lw, rings: [rect(20, 200, 120, 300)] })!;
  return bare.density === "open" && bare.trees.small + bare.trees.medium + bare.trees.large === 0 && bare.needles === null && bare.openSqft === bare.sqft;
})());
check("a crown with its top outside the line is a tree standing outside: it hangs over, it is not counted", (() => {
  // The line cuts the large tree's crown: its top (px 230, 90) is left outside, a slice of its crown inside.
  const slice = readClearing({ grid, canopy: packed, labels: Lw, rings: [rect(236, 80, 260, 100)] })!;
  return slice.canopySqft > 0 && slice.trees.small + slice.trees.medium + slice.trees.large === 0 && slice.tallestFt === 0;
})());
check("an area off the map reads nothing", readClearing({ grid, canopy: packed, labels: Lw, rings: [] }) === null);
// FLAT TOPS (2026-11-20). The height map is whole metres: a real crown's top, and a stand of trees of one height, is a
// flat stretch of equal cells. The first cell of a stretch used to take the top alone — a stretch that began outside
// the line counted nothing (a state park read "no trees"; a bigger area round a counted one counted fewer).
{
  const chmF = new Float32Array(W * W);
  const LwF = new Uint8Array(L);
  const nirF = new Uint8Array(W * W).fill(90);
  const flat = (x0: number, y0: number, x1: number, y1: number, heightM: number) => {
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        chmF[y * W + x] = heightM;
        LwF[y * W + x] = CLS.TREE;
        nirF[y * W + x] = 70;
      }
  };
  flat(40, 40, 56, 56, 9); // one flat-topped tree: 4 × 4 cells at 9 m (its crown is about 11 cells' worth)
  flat(160, 160, 240, 240, 13); // a stand under one flat canopy: 24 m × 24 m at 13 m
  const packedF = packCanopy(chmF, nirF, LwF, grid);
  const treesIn = (x0: number, y0: number, x1: number, y1: number) => {
    const r = readClearing({ grid, canopy: packedF, labels: LwF, rings: [rect(x0, y0, x1, y1)] })!;
    return { n: r.trees.small + r.trees.medium + r.trees.large, r };
  };
  const one = treesIn(20, 20, 80, 80);
  check("a flat-topped tree inside the line is one tree, by its height", one.n === 1 && one.r.trees.medium === 1 && one.r.tallestFt === 30, JSON.stringify(one.r.trees));
  check("… whichever corner of its top the line leaves out (most of the top is inside)", treesIn(45, 45, 80, 80).n === 1 && treesIn(20, 20, 52, 80).n === 1, `${treesIn(45, 45, 80, 80).n} ${treesIn(20, 20, 52, 80).n}`);
  check("… and none when most of its top is outside the line", treesIn(20, 20, 45, 80).n === 0 && treesIn(53, 20, 80, 80).n === 0);
  const stand = treesIn(150, 150, 250, 250);
  // 576 sq m under a 13 m canopy: crowns of about 2.3 m radius — 35 would fit, half of them stand there.
  check("a stand under one flat canopy is counted by the crowns that fit under it — about 18 medium trees", stand.n >= 15 && stand.n <= 21 && stand.r.trees.medium === stand.n, `${stand.n}`);
  const half = treesIn(200, 150, 250, 250);
  check("half of the stand drawn is about half of its trees — not none because the stand begins outside the line", half.n >= 7 && half.n <= 11, `${half.n}`);
  const corner = treesIn(200, 200, 250, 250);
  check("a quarter of it, about a quarter", corner.n >= 3 && corner.n <= 6, `${corner.n}`);
  check("a bigger area round a smaller one never counts fewer trees", stand.n >= half.n && half.n >= corner.n && treesIn(190, 190, 250, 250).n >= corner.n && treesIn(20, 20, 250, 250).n >= stand.n + 1, `${corner.n} ≤ ${half.n} ≤ ${stand.n} ≤ ${treesIn(20, 20, 250, 250).n}`);
  check("the tallest read is the stand's height", stand.r.tallestFt === 43, `${stand.r.tallestFt}`);
}
check("needles, leaves or both", treeKind(0.9) === "needles" && treeKind(0.1) === "leaves" && treeKind(0.5) === "mixed" && treeKind(null) === null);
check("what usually grows there, by region", /Douglas-fir/.test(usualTrees("WA")!.needles) && /oak/.test(usualTrees("tx")!.leaves) && usualTrees("HI") === null && usualTrees(null) === null);
const wk = clearingWork({ openSqft: 5000, brushSqft: 3000, canopySqft: 6000 }, { small: 4, medium: 2, large: 1 }, { haul: true, stumps: true });
check("the work: hours from the ground and the trees, loads from the debris, a chipper for the bigger trees", wk.loads === 5 && near(wk.hours, 1 + 2 + 2 + 4 * TREE_HOURS.small + 2 * TREE_HOURS.medium + TREE_HOURS.large + 5 * 0.75, 0.01) && wk.machines === 3 && wk.stumps === 7 && wk.stumpDollars === 4 * 75 + 2 * 150 + 300, JSON.stringify(wk));
check("not hauled: no loads, fewer hours; stumps left: no stump money", clearingWork({ openSqft: 5000, brushSqft: 3000, canopySqft: 6000 }, { small: 4, medium: 2, large: 1 }, { haul: false, stumps: false }).loads === 0 && clearingWork({ openSqft: 5000, brushSqft: 3000, canopySqft: 6000 }, { small: 4, medium: 2, large: 1 }, { haul: false, stumps: false }).stumpDollars === 0);

console.log("── the land clearing priced from what stands there");
const siteW = { ...site, labels: encodeLabels(Lw), readLabels: encodeLabels(Lw), canopy: { k: packed.k, w: packed.w, h: packed.h, data: encodeLabels(packed.cells) } } as LawnSite;
const mW = measureShapes(siteW, Lw, [clearA]).measures;
check("the measures carry the read with the area", !!mW.clearing && mW.clearing.trees.large === 1 && mW.clearSqft! > 0);
check("no clearing drawn: no read", !measureShapes(siteW, Lw, [lawn]).measures.clearing);
const priceW = (o: Partial<ServiceOptions["clearing"]> = {}) => priceYard({ measures: mW, settings: DEFAULT_LAWN_SETTINGS, options: { ...DEFAULT_OPTIONS, clearing: { ...DEFAULT_OPTIONS.clearing, ...o } }, locationFactor: 1, state: "WA", ownRate: true }).services.find((x) => x.id === "clearing")!;
const auto = priceW();
check("as the photo reads it: the words say how wooded, the trees by size, the building", /lightly wooded, \d+% under trees/.test(auto.desc) && /about 7 trees \(4 small under 25 ft, 2 medium 25–60 ft, 1 large over 60 ft; mostly evergreen\)/.test(auto.desc) && /1 tree within reach of a building taken down in sections/.test(auto.desc) && /the large tree felled by a tree crew/.test(auto.desc), auto.desc);
check("seven trees cost more than the same ground as plain brush", auto.unitPrice > priceW({ level: "brush" }).unitPrice, `${auto.unitPrice} vs ${priceW({ level: "brush" }).unitPrice}`);
check("the stumps ground out cost more, and the words count them", priceW({ stumps: true }).unitPrice > auto.unitPrice && /7 stumps ground out/.test(priceW({ stumps: true }).desc) && /stumps cut low/.test(auto.desc));
check("not hauled costs less", priceW({ haul: false }).unitPrice < auto.unitPrice && /chipped or piled on site/.test(priceW({ haul: false }).desc));
const mine2 = priceW({ trees: { small: 1, medium: 0, large: 0 } });
check("the contractor's own count wins over the photo's", mine2.unitPrice < auto.unitPrice && /about 1 tree \(1 small under 25 ft/.test(mine2.desc) && !/tree crew/.test(mine2.desc), mine2.desc);
check("more trees typed in cost more", priceW({ trees: { small: 4, medium: 2, large: 3 } }).unitPrice > auto.unitPrice);
const typed = priceYard({ measures: quickMeasures({ lawn: 0, bed: 0, clear: 9000 }), settings: DEFAULT_LAWN_SETTINGS, options: { ...DEFAULT_OPTIONS, clearing: { ...DEFAULT_OPTIONS.clearing, trees: { small: 2, medium: 1, large: 0 } } }, locationFactor: 1, state: "WA", ownRate: true }).services.find((x) => x.id === "clearing")!;
const plain = priceYard({ measures: quickMeasures({ lawn: 0, bed: 0, clear: 9000 }), settings: DEFAULT_LAWN_SETTINGS, options: DEFAULT_OPTIONS, locationFactor: 1, state: "WA", ownRate: true }).services.find((x) => x.id === "clearing")!;
check("a quick estimate has no map: plain brush — and trees typed in are priced on top", /thick brush/.test(plain.desc) && typed.unitPrice > plain.unitPrice && /about 3 trees/.test(typed.desc), `${plain.unitPrice} → ${typed.unitPrice}`);

console.log("── gravel, a pressure wash and a roof, as areas");
const drive: LawnShape = { id: "gv", kind: "gravel", name: "Gravel", ring: rect(150, 200, 250, 240) }; // ≈ 3,875 sq ft
const pad: LawnShape = { id: "gv2", kind: "gravel", name: "Gravel 2", ring: rect(230, 220, 270, 260) };
const walk: LawnShape = { id: "ws", kind: "wash", name: "Pressure wash", ring: rect(300, 200, 330, 270) };
const roofA: LawnShape = { id: "rf", kind: "roof", name: "Roof", ring: rect(300, 20, 350, 70) }; // ≈ 2,422 sq ft from above
const g1 = shapeAreas(site, [lawn, drive, walk, roofA]);
check("each kind is its own area, the grass untouched beside them", near(g1.gravelSqft, ringSqft(drive.ring), 2) && near(g1.washSqft, ringSqft(walk.ring), 2) && near(g1.roofSqft, ringSqft(roofA.ring), 2) && near(g1.lawnSqft, ringSqft(lawn.ring), 2) && g1.clearSqft === 0, JSON.stringify({ g: g1.gravelSqft, w: g1.washSqft, r: g1.roofSqft }));
const g2 = shapeAreas(site, [drive, pad]);
check("two gravel areas that overlap count the overlap once", near(g2.gravelSqft, ringSqft(drive.ring) + ringSqft(pad.ring) - ringSqft(rect(230, 220, 250, 240)), 40), `${g2.gravelSqft}`);
const pathIn: LawnShape = { id: "gp", kind: "gravel", name: "Gravel 3", ring: rect(30, 30, 50, 90) };
const g3 = shapeAreas(site, [lawn, pathIn]);
check("a gravel path drawn inside a lawn comes off the grass", near(g3.lawnSqft, ringSqft(lawn.ring) - ringSqft(pathIn.ring), 2) && near(g3.gravelSqft, ringSqft(pathIn.ring), 2));
check("a wash area over a gravel area counts for both (they are different work)", near(shapeAreas(site, [drive, { ...walk, ring: drive.ring }]).washSqft, ringSqft(drive.ring), 2));
const gm = measureShapes(site, L, [lawn, drive, walk, roofA]).measures;
check("the measures carry all three", gm.gravelSqft === g1.gravelSqft && gm.washSqft === g1.washSqft && gm.roofSqft === g1.roofSqft && gm.lawnSqft === g1.lawnSqft);
check("a yard with none of them carries zeros", (measureShapes(site, L, [lawn]).measures.gravelSqft ?? 0) === 0 && (measureShapes(site, L, [lawn]).measures.roofSqft ?? 0) === 0);
check("they are named for what they are, numbered when taken", nameFor("gravel", "front", []) === "Gravel" && nameFor("wash", "back", ["Pressure wash"]) === "Pressure wash 2" && nameFor("roof", "side", []) === "Roof");
const keptNew = cleanShapes([{ kind: "gravel", ring: drive.ring }, { kind: "wash", name: "Patio", ring: walk.ring }, { kind: "roof", ring: roofA.ring }, { kind: "pond", ring: roofA.ring }]);
check("all three are kept off the wire, an unknown kind still is not", keptNew?.length === 3 && keptNew.map((x) => x.kind).join() === "gravel,wash,roof" && keptNew[0].name === "Gravel" && keptNew[1].name === "Patio");

console.log("── gravel, priced");
const svc = (shapes: LawnShape[], id: string, o: Partial<ServiceOptions> = {}, own = true, lf = 1) => priceYard({ ...ctx(shapes, { ...DEFAULT_OPTIONS, ...o }), ownRate: own, locationFactor: lf }).services.find((x) => x.id === id);
check("cubic yards: area × depth ÷ 324, a tenth over, to the half yard", gravelYards(1000, 2) === 7 && gravelYards(1000, 3) === 10.5 && gravelYards(1000, 4) === 14 && gravelYards(0, 4) === 0, `${gravelYards(1000, 2)} ${gravelYards(1000, 3)} ${gravelYards(1000, 4)}`);
check("crushed rock at 1.4 tons a yard", gravelTons(7) === 9.8 && gravelTons(10.5) === 14.7);
check("no gravel drawn: no gravel on the job", !svc([lawn], "gravel"));
const gr2 = svc([drive], "gravel")!;
const gr3 = svc([drive], "gravel", { gravelDepthIn: 3 })!;
const gr4 = svc([drive], "gravel", { gravelDepthIn: 4 })!;
check("deeper gravel costs more", gr2.unitPrice < gr3.unitPrice && gr3.unitPrice < gr4.unitPrice, `${gr2.unitPrice} < ${gr3.unitPrice} < ${gr4.unitPrice}`);
check("a top-up says so; a new layer is compacted", /top-up/.test(gr2.name) && /top-up over the gravel that is there/.test(gr2.desc) && !/compacted/.test(gr2.desc) && /then compacted/.test(gr4.desc) && /4 in deep/.test(gr4.name));
check("the words carry the yards and the tons", new RegExp(`${gravelYards(ringSqft(drive.ring), 2)} cu yd \\(about ${gravelTons(gravelYards(ringSqft(drive.ring), 2))} tons\\)`).test(gr2.desc), gr2.desc);
check("it is one job, an install for the tax", gr2.unit === "lot" && gr2.qty === 1 && gr2.taxClass === "install");
for (const [g, d] of [[gr2, 2], [gr3, 3], [gr4, 4]] as const) check(`${d} in of gravel lands inside the market's range`, g.unitPrice >= g.market!.low && g.unitPrice <= g.market!.high, `${g.unitPrice} in ${g.market!.low}–${g.market!.high}`);
check("the market's range is the 4-inch drive's, a thinner layer in proportion", near(gr2.market!.high, gr4.market!.high / 2, 2) && near(gr4.market!.low, ringSqft(drive.ring) * 1, 2));
const dearRock = priceYard({ ...ctx([drive]), settings: { ...DEFAULT_LAWN_SETTINGS, gravelCostPerYd: 90 } }).services.find((x) => x.id === "gravel")!;
check("the company's own cost a yard moves the price", dearRock.unitPrice > gr2.unitPrice);
check("the labour's share is a share", gr2.labor > 0.1 && gr2.labor < 0.9);

console.log("── a pressure wash, priced");
const ws = svc([walk], "pressureWash")!; // ≈ 2,034 sq ft
const wsSqft = ringSqft(walk.ring);
check("by the square foot, at the company's figure, easing on a big area", ws.unitPrice <= Math.round(wsSqft * 0.4) && ws.unitPrice >= Math.round(wsSqft * 0.4 * 0.8) - 5, `${ws.unitPrice} for ${Math.round(wsSqft)} sq ft`);
check("it lands inside the market's range", ws.unitPrice >= ws.market!.low && ws.unitPrice <= ws.market!.high, `${ws.unitPrice} in ${ws.market!.low}–${ws.market!.high}`);
const tiny = svc([{ ...walk, ring: rect(300, 200, 306, 206) }], "pressureWash")!;
check("a small job is never under two and a half minimum stops, to the $5", tiny.unitPrice === Math.round((DEFAULT_LAWN_SETTINGS.minimumStop * 2.5) / 5) * 5, `${tiny.unitPrice}`);
check("a service for the tax, one job", ws.taxClass === "service" && ws.unit === "lot" && ws.qty === 1);
check("not yet the company's own figure: scaled to the city", svc([walk], "pressureWash", {}, false, 1.2)!.unitPrice > ws.unitPrice && svc([walk], "pressureWash", {}, true, 1.2)!.unitPrice === ws.unitPrice);

console.log("── the roof, washed and treated");
const plan0 = ringSqft(roofA.ring);
check("a roof is bigger than its outline by its slope", roofSurface(2000, "low") === 2100 && roofSurface(2000, "medium") === 2240 && roofSurface(2000, "steep") === 2500);
const rw = svc([roofA], "roofWash")!;
const rt = svc([roofA], "roofTreat")!;
check("a roof drawn brings both: the wash and the moss treatment", !!rw && !!rt && !svc([lawn], "roofWash") && !svc([lawn], "roofTreat"));
check("the words carry the roof's real size, its slope and its stories", new RegExp(`${roofSurface(plan0, "medium").toLocaleString("en-US")} sq ft of roof \\(1-story, 6/12 slope\\)`).test(rw.desc) && /soft wash on shingles/.test(rw.desc), rw.desc);
check("the wash lands inside the market's range, the treatment in its own", rw.unitPrice >= rw.market!.low && rw.unitPrice <= rw.market!.high && rt.unitPrice >= rt.market!.low && rt.unitPrice <= rt.market!.high, `${rw.unitPrice} in ${rw.market!.low}–${rw.market!.high}; ${rt.unitPrice} in ${rt.market!.low}–${rt.market!.high}`);
check("a treatment is the cheaper of the two", rt.unitPrice < rw.unitPrice);
const steep = svc([roofA], "roofWash", { roof: { pitch: "steep", moss: "light" } })!;
const mossy = svc([roofA], "roofWash", { roof: { pitch: "medium", moss: "heavy" } })!;
const tall = svc([roofA], "roofWash", { stories: 3 })!;
check("a steep roof, a mossy one and a tall house each cost more", steep.unitPrice > rw.unitPrice && mossy.unitPrice > rw.unitPrice && tall.unitPrice > rw.unitPrice && /9\/12 and up/.test(steep.desc) && /heavy moss brushed/.test(mossy.desc) && /3-story/.test(tall.desc), `${rw.unitPrice} → ${steep.unitPrice} / ${mossy.unitPrice} / ${tall.unitPrice}`);
check("moss does not change the treatment, the slope does", svc([roofA], "roofTreat", { roof: { pitch: "medium", moss: "heavy" } })!.unitPrice === rt.unitPrice && svc([roofA], "roofTreat", { roof: { pitch: "steep", moss: "light" } })!.unitPrice > rt.unitPrice);
check("a shed's roof is never under the minimums", svc([{ ...roofA, ring: rect(300, 20, 306, 26) }], "roofWash")!.unitPrice === DEFAULT_LAWN_SETTINGS.minimumStop * 5 && svc([{ ...roofA, ring: rect(300, 20, 306, 26) }], "roofTreat")!.unitPrice === DEFAULT_LAWN_SETTINGS.minimumStop * 3);

console.log("── the new work on a one-time job and on a plan");
const allNew = priceYard(ctx([lawn, bed, drive, walk, roofA]));
const dOnce2 = defaultPicked(onceQuote(allNew).services, "once");
const dPlan2 = defaultPicked(allNew.services, "plan");
check("a one-time job starts with what was drawn — the roof's treatment offered, not ticked", ["gravel", "pressureWash", "roofWash", "mow", "mulch"].every((x) => dOnce2.has(x as never)) && !dOnce2.has("roofTreat"));
check("a plan starts with them too, the treatment left to tick", dPlan2.has("gravel") && dPlan2.has("pressureWash") && dPlan2.has("roofWash") && !dPlan2.has("roofTreat"));
check("gravel and a roof wash are one-time work; a pressure wash and a treatment can be yearly", ONE_TIME_ONLY.has("gravel") && ONE_TIME_ONLY.has("roofWash") && !ONE_TIME_ONLY.has("pressureWash") && !ONE_TIME_ONLY.has("roofTreat"));
const pickedAll = new Set([...dPlan2, "roofTreat" as const]);
const cal2 = seasonCalendar({ start: new Date(Date.UTC(2026, 2, 1)), quote: allNew, picked: pickedAll, fertRounds: 5, frequency: "weekly", rules, crewSize: 2 });
const tPlan2 = jobTotals(jobLines(allNew, pickedAll, "plan", cal2), "plan", taxed);
const gNew = allNew.services.find((x) => x.id === "gravel")!;
const rwNew = allNew.services.find((x) => x.id === "roofWash")!;
check("on a plan, gravel and the roof wash are billed apart, never monthly", tPlan2.oneTime === gNew.unitPrice + rwNew.unitPrice && near(tPlan2.season, tPlan2.total - tPlan2.oneTime, 0.01), `${tPlan2.oneTime}`);
check("the plan's calendar books one pressure wash and one roof treatment a year — and no gravel, no roof wash", cal2.filter((v) => v.service === "pressureWash").length === 1 && cal2.filter((v) => v.service === "roofTreat").length === 1 && !cal2.some((v) => v.service === "gravel" || v.service === "roofWash"), cal2.filter((v) => v.service === "pressureWash" || v.service === "roofTreat").map((v) => `${v.service} ${v.date}`).join(", "));
check("the wash is booked in spring, the treatment in the dry end of summer", cal2.find((v) => v.service === "pressureWash")!.date.slice(5, 7) === "05" && cal2.find((v) => v.service === "roofTreat")!.date.slice(5, 7) === "09");
const onlyNew = priceYard(ctx([drive, roofA]));
check("only gravel and a roof drawn: nothing of the lawn's season is priced", onlyNew.services.map((x) => x.id).sort().join() === "gravel,roofTreat,roofWash");
check("WA taxes both classes: gravel (an install) and the washes (services) are counted", jobTotals(jobLines(onceQuote(onlyNew), new Set(["gravel", "roofWash"] as const), "once", []), "once", taxed).taxable === onlyNew.services.filter((x) => x.id !== "roofTreat").reduce((t, x) => t + x.unitPrice, 0));

console.log("── what the photo already sees, offered as areas");
const Lr = new Uint8Array(W * W).fill(CLS.NATURAL);
for (let y = 0; y < W; y++)
  for (let x = 0; x < W; x++) {
    if (x >= 100 && x < 160 && y >= 100 && y < 150) Lr[y * W + x] = CLS.BUILDING; // a house, ≈ 2,900 sq ft
    else if (x >= 160 && x < 185 && y >= 110 && y < 230) Lr[y * W + x] = CLS.HARD; // its driveway, ≈ 2,900 sq ft
    else if (x >= 300 && x < 304 && y >= 300 && y < 304) Lr[y * W + x] = CLS.HARD; // a stepping stone: too small to offer
    else if (x >= 20 && x < 26 && y >= 20 && y < 26) Lr[y * W + x] = CLS.BUILDING; // a doghouse: too small
  }
const siteR = { ...site, readLabels: encodeLabels(Lr) } as LawnSite;
const seenRoof = readPieces(siteR, "roof");
const seenWash = readPieces(siteR, "wash");
const seenGravel = readPieces(siteR, "gravel", ["Driveway gravel"]);
check("the house is offered as its roof, the doghouse is not", seenRoof.length === 1 && seenRoof[0].kind === "roof" && seenRoof[0].name === "House roof" && near(piecesSqft(seenRoof), 60 * 50 * (0.3 * 3.28084) ** 2, 120), `${seenRoof.length} · ${piecesSqft(seenRoof)}`);
check("the driveway is offered to wash, the stepping stone is not", seenWash.length === 1 && seenWash[0].kind === "wash" && seenWash[0].name === "Driveway & paving" && near(piecesSqft(seenWash), 25 * 120 * (0.3 * 3.28084) ** 2, 120), `${seenWash.length} · ${piecesSqft(seenWash)}`);
check("the same driveway is offered for gravel, its name numbered when taken", seenGravel.length === 1 && seenGravel[0].kind === "gravel" && seenGravel[0].name === "Driveway gravel 2");
check("nothing read: nothing offered", readPieces(site, "roof").length === 0 && readPieces(site, "wash").length === 0);
const tapHouse = outlineAt(siteR, Lr, fromPx(grid, { x: 130, y: 125 }));
const tapDrive = outlineAt(siteR, Lr, fromPx(grid, { x: 170, y: 200 }));
check("one tap on the house outlines its roof, on the drive an area to wash", tapHouse?.kind === "roof" && tapDrive?.kind === "wash" && near(ringSqft(tapHouse!.ring), piecesSqft(seenRoof), 60), `${tapHouse?.kind} ${tapDrive?.kind}`);
check("one tap on bare ground still outlines nothing", outlineAt(siteR, Lr, fromPx(grid, { x: 350, y: 60 })) === null);

console.log("── the quick estimate, old estimates and the company's rates");
const qn = quickMeasures({ lawn: 0, bed: 0, clear: 0, gravel: 800, wash: 640, roof: 1800 });
const qIds = priceYard({ measures: qn, settings: DEFAULT_LAWN_SETTINGS, options: DEFAULT_OPTIONS, locationFactor: 1, state: "WA", ownRate: true }).services.map((x) => x.id).sort().join();
check("typed in: gravel, a wash and a roof price with no lawn at all", qn.gravelSqft === 800 && qn.washSqft === 640 && qn.roofSqft === 1800 && qIds === "gravel,pressureWash,roofTreat,roofWash", qIds);
const qOld = quickMeasures({ lawn: 5000, bed: 0, clear: 0 });
check("a quick estimate kept before today reads as before", qOld.gravelSqft === 0 && qOld.washSqft === 0 && qOld.roofSqft === 0 && qOld.lawnSqft === 5000);
const oOld = cleanOptions({ jobType: "once" });
check("options kept before today: a 2-inch top-up, a medium roof with a little moss", oOld.gravelDepthIn === 2 && oOld.roof.pitch === "medium" && oOld.roof.moss === "light");
const oNew = cleanOptions({ gravelDepthIn: 4, roof: { pitch: "steep", moss: "heavy" }, prices: { once: { gravel: 900, roofWash: 650, pond: 5 } } });
check("the depth, the roof and the new prices come through clean", oNew.gravelDepthIn === 4 && oNew.roof.pitch === "steep" && oNew.roof.moss === "heavy" && oNew.prices.once.gravel === 900 && oNew.prices.once.roofWash === 650 && !("pond" in oNew.prices.once));
check("a depth or a slope that is no choice falls back", cleanOptions({ gravelDepthIn: 9, roof: { pitch: "cliff", moss: 3 } }).gravelDepthIn === 2 && cleanOptions({ roof: { pitch: "cliff" } }).roof.pitch === "medium");
const rOld = cleanLawnSettings({ ratePerPersonHour: 70 });
check("rates saved before today get the new figures' defaults, their own kept", rOld.ratePerPersonHour === 70 && rOld.gravelCostPerYd === DEFAULT_LAWN_SETTINGS.gravelCostPerYd && rOld.washPerSqft === 0.4 && rOld.roofWashPerSqft === DEFAULT_LAWN_SETTINGS.roofWashPerSqft && rOld.roofTreatPerSqft === 0.1);
check("a rate of nothing is held to sense", cleanLawnSettings({ washPerSqft: 0, roofWashPerSqft: -4, gravelCostPerYd: 99999 }).washPerSqft === 0.01 && cleanLawnSettings({ roofWashPerSqft: -4 }).roofWashPerSqft === 0.01 && cleanLawnSettings({ gravelCostPerYd: 99999 }).gravelCostPerYd === 500);

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
