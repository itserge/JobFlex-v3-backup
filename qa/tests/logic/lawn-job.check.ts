// Lawn estimator, the job (2026-11-17): ground to clear as its own area (two overlapping counted once, a patch inside
// a lawn off the lawn), land clearing priced by what stands on it and whether it's hauled, the market shown only from
// a quarter acre; a one-time job against a regular service — one mowing a third dearer, every service once, the plan's
// monthly without the land clearing; the contractor's own prices kept apart for each kind of job; the price steps;
// what a client's row reads (paying, late, waiting, not sent, stopped); the smart weekday for a yard that just joined
// (the day of the clients nearest it, when it has room; else the lightest); and the quick estimate's yard by numbers.
//   npx tsx qa/tests/logic/lawn-job.check.ts
import { CLS } from "../../../src/lib/lawn/classify";
import { slopeBands } from "../../../src/lib/lawn/measure";
import { encodeLabels, type LawnSite } from "../../../src/lib/lawn/site";
import { fromPx, type Grid } from "../../../src/lib/lawn/geo";
import { ringSqft, shapeAreas, measureShapes, cleanShapes, nameFor, type LawnShape } from "../../../src/lib/lawn/shapes";
import { priceYard, cleanOptions, DEFAULT_LAWN_SETTINGS, DEFAULT_OPTIONS, CLEARING, type ServiceOptions } from "../../../src/lib/lawn/pricing";
import { defaultPicked, jobLines, jobQuote, jobTotals, lawnClientState, onceQuote, ONCE_MOW_FACTOR, quickMeasures, stepPrice, typedPrice, withPrices } from "../../../src/lib/lawn/job";
import { bestWeekday, nearStart, type Placed } from "../../../src/lib/lawn/routes";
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
check("an estimate saved before the job cards is a regular service, brush hauled", old.jobType === "plan" && old.clearing.level === "brush" && old.clearing.haul === true && old.frequency === "biweekly");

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

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
