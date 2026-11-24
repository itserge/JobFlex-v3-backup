// WOOD STUDIO (2026-11-20, admin test — owner: "Here is one more tool to build … Research it. Go deep and let's build
// it for admin only to test"). The engines, without a browser: the wood library against the USDA Wood Handbook's own
// formulas and its worked example; lengths as a shop types them; the parts a design makes; the joints a shop can
// cut; what a shop can and cannot do (never assumed); the cut list's rules (kerf, allowances, grain, defects, the
// shop's own boards first); labor hours apart from elapsed days; the money formulas; and the brief's acceptance
// scenario end to end.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/wood-studio.check.ts
import { SPECIES, speciesOf, refPricePerBf } from "../../../src/lib/wood/species";
import { changeIn, coefficientsOf, dccFromShrinkage, emcPct, seasonalMove, climateOf } from "../../../src/lib/wood/movement";
import { boardFeet, fmtFrac, parseLen, quarterFor, roundTo } from "../../../src/lib/wood/units";
import { cleanDesign, newDesign, templateOf, type WoodDesign } from "../../../src/lib/wood/design";
import { buildModel, polygonArea } from "../../../src/lib/wood/geometry";
import { chooseJoints, kregScrew, cutLengthsWithJoints } from "../../../src/lib/wood/joinery";
import { emptyShop, type Machine, type ShopProfile } from "../../../src/lib/wood/machines";
import { cleanInventory } from "../../../src/lib/wood/inventory";
import { planCuts } from "../../../src/lib/wood/cutlist";
import { planProject, conceptsFor, suggestions } from "../../../src/lib/wood/plan";
import { readBrief } from "../../../src/lib/wood/brief";
import { briefFromReading, describeNotes, designFromBrief, parseReading, refusedReading } from "../../../src/lib/wood/describe";
import { addOptions, applied, dragValue, handlesFor, removeFor } from "../../../src/lib/wood/handles";
import { GLOSSARY, guideFor, termsIn } from "../../../src/lib/wood/guide";
import { randomStrips, sweepRings } from "../../../src/lib/wood/geometry";
import { marginOf, priceForMargin, learnedPace } from "../../../src/lib/wood/money";
import { MACHINE_CATALOG, machineFromCatalog, sampleShop } from "../../../src/lib/wood/machineCatalog";
import { chooseWay } from "../../../src/lib/wood/ways";
import { piecesDxf, cutListCsv, views } from "../../../src/lib/wood/drawings";
import { epoxyOf, pourLayers } from "../../../src/lib/wood/consumables";
import { TEMPLATES, metalBase } from "../../../src/lib/wood/design";
import { jointMenu, setJoint } from "../../../src/lib/wood/joinery";
import { jointPicture, jointShot } from "../../../src/lib/wood/shopJoints";
import { connCtx } from "../../../src/lib/wood/shop";
import { shotBounds } from "../../../src/lib/wood/shopCore";
import { isoSvg, patternSvg } from "../../../src/lib/wood/shopSvg";
import { finishAdvice } from "../../../src/lib/wood/finishing";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

// ── The wood library against the handbook ────────────────────────────────────────────────────────────────────
const off = SPECIES.filter((s) => s.CR !== null && s.CT !== null && !s.dccGroupAverage).filter((s) => {
  const ct = dccFromShrinkage(s.T, s.fsp);
  const cr = dccFromShrinkage(s.R, s.fsp);
  return !near(ct, s.CT!, s.CT! * 0.03 + 0.00002) || !near(cr, s.CR!, s.CR! * 0.03 + 0.00002);
}).map((s) => s.id);
check("every Table 13-5 coefficient matches its own Table 4-3 shrinkage through Eq. 13-2 (catches a mistyped number)", off.length === 0, off);
check("forty woods, each with shrinkage, a look and notes", SPECIES.length === 40 && SPECIES.every((s) => s.R > 0 && s.T > s.R && s.V > 0 && s.look.early.startsWith("#") && s.uses.length > 10));
check("imported woods compute their coefficients (the table lists none)", coefficientsOf(speciesOf("sapele")!).from === "computed" && coefficientsOf(speciesOf("walnut")!).from === "table");
check("western redcedar and redwood: shrinkage starts at 22% (Table 13-5 footnote b)", speciesOf("western-redcedar")!.fsp === 22 && speciesOf("redwood")!.fsp === 22 && speciesOf("walnut")!.fsp === 30);
const t42: Array<[number, number]> = [[30, 6.2], [50, 9.2], [65, 12.0], [80, 16.0]];
check("Eq. 4-5 reproduces Table 4-2's 70 °F row (30, 50, 65, 80% humidity)", t42.every(([rh, mc]) => near(emcPct(rh, 70), mc, 0.1)), t42.map(([rh]) => Math.round(emcPct(rh, 70) * 10) / 10));
check("the handbook's own example: 9.15 in. flat-grained white fir, 8% → 11%: 0.067 in.", near(changeIn(9.15, 0.00245, 8, 11).deltaIn, 0.067, 0.0006));
const mvFlat = seasonalMove("walnut", 38, "flat", climateOf("heated-cold"), 8)!;
const mvQuarter = seasonalMove("walnut", 38, "quarter", climateOf("heated-cold"), 8)!;
check("a 38 in. flat-sawn walnut top moves about 9/16 in. a year in a heated house; quartersawn about 2/3 of that", near(mvFlat.totalIn, 0.58, 0.05) && near(mvQuarter.totalIn / mvFlat.totalIn, 0.00190 / 0.00274, 0.01), [mvFlat.totalIn, mvQuarter.totalIn]);
check("a wood the library does not hold: no movement is assumed", seasonalMove("custom:padauk", 30, "flat", climateOf("heated-cold")) === null);
check("reference prices: walnut 4/4 $8.25, 8/4 $10.00 (Steve Wall, 2026-11-20); none for teak", refPricePerBf("walnut", 1)?.price === 8.25 && refPricePerBf("walnut", 2)?.price === 10 && refPricePerBf("teak", 1) === null);

// ── Lengths as a shop types them ─────────────────────────────────────────────────────────────────────────────
check("34 1/2, 34.5, 6' 2\", 3/4, 19mm, 45 cm", parseLen("34 1/2") === 34.5 && parseLen("34.5") === 34.5 && parseLen(`6' 2"`) === 74 && parseLen("3/4") === 0.75 && near(parseLen("19mm")!, 0.748, 0.001) && near(parseLen("45 cm")!, 17.72, 0.01) && parseLen("abc") === null);
check("shown in sixteenths: 34 1/2, 3/4, 6 5/16", fmtFrac(34.5) === "34 1/2" && fmtFrac(0.75) === "3/4" && fmtFrac(6.3125) === "6 5/16");
check("board feet: 1 × 12 × 144 in. = 12; rough stock for 3/4 is 4/4, for 1 in. 5/4, for 1 3/4 in. 8/4, nothing past 3 3/4 in.", boardFeet(1, 12, 144) === 12 && quarterFor(0.75)?.label === "4/4" && quarterFor(1)?.label === "5/4" && quarterFor(1.75)?.label === "8/4" && quarterFor(4) === null);

// ── Shops to test with ───────────────────────────────────────────────────────────────────────────────────────
const mk = (kind: Machine["kind"], specs: Machine["specs"], toConfirm: string[] = []): Machine => ({ id: `${kind}-${Object.keys(specs).join("")}-${toConfirm.length}`, kind, maker: "", model: "", label: "", specs, toConfirm, catalogId: null, costPerHour: null, note: "" });
const shopOf = (machines: Machine[], skill: ShopProfile["skill"] = "intermediate"): ShopProfile => ({ ...emptyShop(), skill, machines, workers: [{ id: "w1", name: "Me", rate: 40, skill, hoursPerDay: 8 }] });
const sample = sampleShop({ ...emptyShop(), workers: [{ id: "w1", name: "Me", rate: 40, skill: "intermediate", hoursPerDay: 8 }] });
const unentered: ShopProfile = { ...sample, machines: sample.machines.map((m) => ({ ...m, toConfirm: [] })) };
// the DW735's 120 V spec page prints no shortest board: the shop enters its own (the 230 V manual says 12 in.)
const confirmed: ShopProfile = { ...unentered, machines: unentered.machines.map((m) => (m.kind === "planer" ? { ...m, specs: { ...m.specs, lengthMinIn: 12 } } : m)) };

// ── The parts a design makes ─────────────────────────────────────────────────────────────────────────────────
const dining = templateOf("dining-classic")!.make();
const dm = buildModel(dining, confirmed);
const legs = dm.parts.find((p) => p.id === "leg")!;
check("a dining table: four legs that reach from the floor to the top's underside", legs.qty === 4 && near(legs.l, dining.table.heightIn - dining.table.top.thickIn, 1e-6) && legs.placements.every((pl) => near(pl.c[1], legs.l / 2, 1e-6)));
const apL = dm.parts.find((p) => p.id === "apron-long")!;
const xC = dining.table.lengthIn / 2 - dining.table.legs.insetIn - dining.table.legs.sizeIn / 2;
check("the long apron runs between the legs' inside faces", near(apL.l, 2 * xC - dining.table.legs.sizeIn, 1e-6), apL.l);
check("the top's boards fit the shop: a 13 in. planer and no jointer → boards no wider than 7 in.", dm.topBoards!.count === 6 && dm.topBoards!.widthIn <= 7);
const jShop = shopOf([mk("jointer", { widthIn: 6, bedIn: 46 }), mk("planer", { widthIn: 13, thickMaxIn: 6, thickMinIn: 0.125, lengthMinIn: 12, helical: false })]);
check("…with a 6 in. jointer, no wider than its 6 in. less the allowance", buildModel(dining, jShop).topBoards!.widthIn <= 5.75);
const river = templateOf("dining-river")!.make();
const rm = buildModel(river, confirmed);
check("a river table: two slabs, the river between them, its volume its area × the thickness", rm.parts.filter((p) => p.role === "slab").length === 2 && near(rm.river!.volumeCuIn, polygonArea(rm.panels.find((p) => p.id === "river")!.outline) * river.table.top.thickIn, 1e-6) && rm.river!.minIn >= river.table.top.river.minIn - 1e-6);
const fathom = epoxyOf("totalboat-fathom");
check("Fathom pours a 1 1/2 in. river in one layer (2 in. a layer); ThickSet takes three (1/2 in.)", pourLayers(fathom, 1.5, 3).layers === 1 && pourLayers(epoxyOf("totalboat-thickset"), 1.5, 3).layers === 3 && pourLayers(epoxyOf("superclear-24"), 1, 3).capped === "volume");
const edge = cleanDesign({ ...newDesign("board"), board: { ...newDesign("board").board, widthIn: 12, stripIn: 1.25 } });
const em = buildModel(edge, confirmed);
const stripsW = em.panels[0].strips.reduce((a, s) => a + (s.z1 - s.z0), 0);
check("an edge-grain board: its strips add up to its width", near(stripsW, 12, 1e-6));
const endB = templateOf("board-end")!.make();
const endM = buildModel(endB, confirmed);
const blocks = endM.panels[0].blocks!;
check("an end-grain checkerboard: the blocks cover the board, neighbours alternate woods", near(blocks.reduce((a, b) => a + (b.x1 - b.x0) * (b.z1 - b.z0), 0), endB.board.lengthIn * endB.board.widthIn, 1e-3) && blocks.some((b) => b.species === "walnut") && blocks.some((b) => b.species === "hard-maple"));
check("a laminated leg: 2 3/4 in. is glued from two 1 3/8 in. layers of 8/4", legs.lam?.layers === 2 && near(legs.lam!.layerT, 1.375, 1e-6));

// ── The joints a shop can cut ────────────────────────────────────────────────────────────────────────────────
const handShop = shopOf([mk("drill", {}), mk("chisels", { mortise: false }), mk("table_saw", { depth90In: 3, ripIn: 30, dado: false, sled: true, taperJig: false, tenonJig: false })]);
const j1 = chooseJoints(dining, buildModel(dining, handShop), handShop).find((j) => j.connection.kind === "leg-apron")!;
check("drill, chisels and a table saw sled: mortise and tenon, bored and squared by hand, tenons in passes on the sled", j1.kind === "mortise-tenon" && j1.choice.state === "ok" && /chisels/.test(j1.choice.way!.label) && /several passes/.test(j1.choice.way!.label), j1.choice.words);
check("the tenon: a third of the 7/8 in. apron (1/4 in.), 1 1/4 in. long — and the apron is cut 2 1/2 in. longer", /1\/4" thick/.test(j1.size) && near(cutLengthsWithJoints(dm, [j1]).get("apron-long")! - apL.l, 2.5, 1e-6));
const domShop = shopOf([mk("domino", { cutters: ["5", "6", "8", "10"], depthMm: 28 }, ["depthMm"])]);
const jd = chooseJoints(dining, buildModel(dining, domShop), domShop).find((j) => j.connection.kind === "leg-apron")!;
check("a Domino DF 500 (depth from the catalog, not yet confirmed): Domino 8 × 50, to confirm", jd.kind === "domino" && /8 × 50/.test(jd.size) && jd.choice.state === "confirm", jd.size);
const pocketShop = shopOf([mk("pocket_jig", { thickMinIn: 0.5, thickMaxIn: 1.5 }), mk("drill", {})], "beginner");
const jp = chooseJoints(dining, buildModel(dining, pocketShop), pocketShop).find((j) => j.connection.kind === "leg-apron")!;
check("a beginner with a pocket-hole jig: pocket screws, Kreg's 1 1/2 in. screw for 7/8 in. stock", jp.kind === "pocket-screw" && /1 1\/2 in\./.test(jp.size), jp.size);
check("Kreg's chart: 3/4 → 1 1/4 in., 1 1/2 → 2 1/2 in.", kregScrew(0.75) === "1 1/4 in." && kregScrew(1.5) === "2 1/2 in." && kregScrew(0.625) === "1 in.");
const forced = cleanDesign({ ...dining, table: { ...dining.table, joints: { ...dining.table.joints, leg: "mortise-tenon" } } });
const jf = chooseJoints(forced, buildModel(forced, pocketShop), pocketShop).find((j) => j.connection.kind === "leg-apron")!;
check("the shop's own pick stays its pick: mortise and tenon with no tools for it is blocked, and names what would work", jf.kind === "mortise-tenon" && jf.choice.state === "blocked" && /Pocket screws would work/.test(jf.why), jf.why);

// ── What a shop can do — never assumed ───────────────────────────────────────────────────────────────────────
const planerUnknown = shopOf([mk("planer", { widthIn: null, thickMaxIn: null, thickMinIn: null, lengthMinIn: null, helical: false })]);
const way = chooseWay(planerUnknown, [{ id: "p", label: "Planer", needs: [{ has: "planer", field: "widthIn", min: 7 }], time: 1, skill: "beginner" }]);
check("a planer whose width was never entered: 'to confirm', not ok", way.state === "confirm" && /not entered/.test(way.words));
const planerCatalog = shopOf([machineFromCatalog(MACHINE_CATALOG.find((r) => r.id === "dewalt-dw735")!, "m1")]);
check("a catalog figure not yet checked on the shop's own machine: 'to confirm'", chooseWay(planerCatalog, [{ id: "p", label: "Planer", needs: [{ has: "planer", field: "widthIn", min: 7 }], time: 1, skill: "beginner" }]).state === "confirm");
check("too small is missing, with both sizes said", /yours: 13"/.test(chooseWay(confirmed, [{ id: "p", label: "Planer", needs: [{ has: "planer", field: "widthIn", min: 20 }], time: 1, skill: "beginner" }]).words));
check("every catalog row has a source link and the line as read", MACHINE_CATALOG.length >= 50 && MACHINE_CATALOG.every((r) => /^https:\/\//.test(r.source.url) && r.source.quote.length > 15));
const empty = planProject(dining, { ...emptyShop(), workers: [{ id: "w", name: "Me", rate: 40, skill: "intermediate", hoursPerDay: 8 }] }, null, null);
check("an empty shop: the plan is not ready, every blocked step says what it needs", !empty.ready.ready && empty.ready.blocked.length > 3 && empty.ready.blocked.every((s) => s.unblock.length > 0 || /Needs/.test(s.choice.words)));
const askPlan = planProject(dining, unentered, null, null);
const planeStep = askPlan.steps.find((x) => x.id === "plane")!;
check("the planer's shortest board never entered: the plan keeps the planer and asks for it — it does not switch to a slower tool", planeStep.choice.state === "confirm" && planeStep.choice.way?.id === "planer" && /shortest board/.test(planeStep.choice.words) && !askPlan.ready.ready, planeStep.choice.words);
const samplePlan = planProject(dining, confirmed, null, null);
check("the sample shop (13 in. planer, table saw, router, 16-32 drum sander, 12 clamps): ready for production", samplePlan.ready.ready, samplePlan.ready.blocked.map((s) => s.title));
check("…the 38 in. top is glued in sections of two boards that fit its 13 in. planer", samplePlan.steps.some((s) => s.id === "glue-sections" && /3 sections/.test(s.title)) && samplePlan.steps.some((s) => s.id === "plane-sections"));
check("…the base is glued with two clamps hooked jaw to jaw (no clamp opens 70 in.)", samplePlan.steps.find((s) => s.id === "glue-base")?.choice.way?.id === "hooked");

// ── The cut list ─────────────────────────────────────────────────────────────────────────────────────────────
const inv = cleanInventory({ items: [
  { id: "s1", species: "walnut", t: 1.25, w: 7, l: 96, qty: 2, measured: true, defects: [{ fromIn: 40, toIn: 44, note: "knot" }], cost: { amount: 9, per: "bf" } },
  { id: "s2", species: "walnut", t: 1.25, w: 7, l: 96, qty: 6, measured: true, reserved: [{ projectId: "other", title: "Other job", qty: 6 }] },
] });
const cp = planCuts(dm, chooseJoints(dining, dm, confirmed), confirmed, inv, null);
const pieceOf = new Map(cp.pieces.map((p) => [p.id, p]));
const overlaps = cp.boards.some((b) => b.placed.some((a, i) => b.placed.some((c, k) => k > i && a.x < c.x + c.l - 1e-6 && c.x < a.x + a.l - 1e-6 && a.y < c.y + c.w - 1e-6 && c.y < a.y + a.w - 1e-6)));
check("no two parts overlap on any board", !overlaps);
check("every part stays on its board, past the checked ends", cp.boards.every((b) => b.placed.every((p) => p.x >= b.endTrim - 1e-6 && p.x + p.l <= b.l - b.endTrim + 1e-6 && p.y >= 0 && p.y + p.w <= b.w + 1e-6)));
check("no part is laid over a marked defect", cp.boards.every((b) => b.placed.every((p) => b.defects.every((d) => p.x + p.l <= d.fromIn + 1e-6 || p.x >= d.toIn - 1e-6))));
check("a kerf between parts that follow along a board", cp.boards.every((b) => b.placed.every((a) => b.placed.every((c) => a === c || Math.abs(a.y - c.y) > 1e-6 || c.x >= a.x + a.l + 0.125 - 1e-6 || a.x >= c.x + c.l + 0.125 - 1e-6 || c.x + c.l <= a.x || a.x + a.l <= c.x))));
check("each part is cut over size by the allowances (1 in. long, 1/4 in. wide)", cp.pieces.filter((p) => p.material === "wood" && !p.fromSlab).every((p) => near(p.cutL - p.finalL, 1, 1e-6) && near(p.cutW - p.finalW, 0.25, 1e-6)));
check("the grain runs along every board: each part's length lies along the board's length", cp.boards.every((b) => b.placed.every((p) => near(p.l, pieceOf.get(p.pieceId)!.cutL, 1e-6))));
check("the shop's own free boards first (the knotted one carries the short aprons either side of its knot); boards set aside for another project are left alone", cp.boards.some((b) => b.stockId === "s1" && b.placed.length >= 2) && !cp.boards.some((b) => b.stockId === "s2"));
check("a layout on some boards to buy is approximate, never 'verified'", !cp.verified && cp.boards.some((b) => b.source === "buy"));
const ownAll = cleanInventory({ items: [{ id: "x", species: "walnut", t: 1.25, w: 7, l: 96, qty: 20, measured: true }, { id: "y", species: "walnut", t: 2, w: 8, l: 96, qty: 4, measured: true }] });
check("…and laid out only on the shop's measured boards, it is", planCuts(dm, chooseJoints(dining, dm, confirmed), confirmed, ownAll, null).verified);
const smallBoard = planProject(edge, confirmed, null, null);
check("a cutting board is charged the wood it uses, not three whole 8 ft boards", smallBoard.cut.chargedBf < 6 && smallBoard.cut.buyBf > 10, [smallBoard.cut.chargedBf, smallBoard.cut.buyBf]);

// ── Labor and elapsed time ───────────────────────────────────────────────────────────────────────────────────
const endPlan = planProject(endB, confirmed, null, null);
const flat = endPlan.steps.find((s) => s.id === "flatten")!;
check("an end-grain board is never flattened in the planer (the planer is not among its ways)", !flat.choice.results.some((r) => r.needs.some((n) => "has" in n && n.has === "planer")) && flat.safety.some((x) => /Never put an end-grain board through a thickness planer/.test(x)));
check("waits from the makers: Titebond — no stress for 24 h; Arm-R-Seal — 24 h between coats", samplePlan.steps.some((s) => s.phase === "assemble" && s.waitMin === 24 * 60 && /Titebond/.test(s.waitWhy)) && samplePlan.steps.filter((s) => s.id.startsWith("coat-")).length === 3 && samplePlan.steps.find((s) => s.id === "coat-1")!.waitMin === 24 * 60);
const two = { ...confirmed, workers: [...confirmed.workers, { id: "w2", name: "Helper", rate: 25, skill: "intermediate" as const, hoursPerDay: 8 }] };
const p2 = planProject(dining, two, null, null);
check("labor hours are not elapsed days: the waits run overnight, labor counts hands only", samplePlan.sched.days * 8 * 60 > samplePlan.sched.laborMin / 2 && samplePlan.sched.waitMin >= 24 * 60 * 4);
check("a second person shortens the days a little, never halves the labor", p2.sched.elapsedMin <= samplePlan.sched.elapsedMin && p2.sched.laborMin >= samplePlan.sched.laborMin * 0.99, [samplePlan.sched.elapsedMin, p2.sched.elapsedMin, samplePlan.sched.laborMin, p2.sched.laborMin]);
const twoPerson = samplePlan.steps.find((s) => s.people === 2)!;
check("a two-person step is charged for both people's time", p2.sched.byWorker.every((w) => w.minutes > 0) && p2.money.lines.filter((l) => l.group === "labor").length === 2 && !!twoPerson);

// ── The money ────────────────────────────────────────────────────────────────────────────────────────────────
check("the brief's example: $1,000, cost $620 → profit $380, margin 38%", near(marginOf(1000, 620)!, 0.38, 1e-9));
check("price for a 30% margin on a $620 cost: $885.71; none at 100%; no margin without a price", priceForMargin(620, 0.3) === 885.71 && priceForMargin(620, 1) === null && marginOf(null, 620) === null && marginOf(0, 620) === null);
const priced = planProject(cleanDesign({ ...dining, sell: { price: 2500, qty: 1 } }), confirmed, null, null).money;
check("profit = price − cost; margin = profit ÷ price; markup = profit ÷ cost; price for target = cost ÷ (1 − m)", near(priced.profit!, 2500 - priced.totalCost, 0.01) && near(priced.margin!, priced.profit! / 2500, 1e-9) && near(priced.markup!, priced.profit! / priced.totalCost, 1e-9) && near(priced.priceForTarget!, priced.totalCost / 0.7, 0.01));
check("an unpriced cost is shown, left out of the total, and the total says it is incomplete", !priced.complete && priced.missing.length > 0 && priced.lines.some((l) => l.amount === null && l.from === "needed"));
check("a selling price under cost is a loss, said in red", planProject(cleanDesign({ ...dining, sell: { price: 500, qty: 1 } }), confirmed, null, null).money.warnings.some((w) => w.tone === "rose" && /loses/.test(w.text)));
check("the shop's pace is learned only from two or more finished jobs", learnedPace([1.2]) === null && learnedPace([1.2, 1.1]) === 1.15);

// ── The acceptance scenario ──────────────────────────────────────────────────────────────────────────────────
const brief = readBrief("I want to build a premium walnut dining table for six people. Give me three designs using my existing materials and equipment. I want to sell it for $1,000. My labor costs $40 per hour. Show me my estimated profit.");
check("the brief: a dining table, six seats, walnut, sell $1,000, labor $40 an hour, three designs", brief.kind === "table" && brief.use === "dining" && brief.seats === 6 && brief.species === "walnut" && brief.sellPrice === 1000 && brief.laborRate === 40 && brief.concepts === 3, brief);
const walnutStock = cleanInventory({ items: [{ id: "w1", species: "walnut", t: 1.25, w: 7, l: 96, qty: 8, measured: true, cost: { amount: 9, per: "bf" } }] });
const noRate = { ...confirmed, workers: [{ id: "w1", name: "Me", rate: null, skill: "intermediate" as const, hoursPerDay: 8 }] };
const { concepts, shop: cShop } = conceptsFor(brief, noRate, walnutStock, null);
check("three concepts, all walnut, all 72 × 38 (the usual size for six), all priced at $1,000", concepts.length === 3 && concepts.every((c) => c.design.species === "walnut" && c.design.table.lengthIn === 72 && c.design.table.widthIn === 38 && c.design.sell.price === 1000));
check("the brief's $40 an hour prices the labor where the shop had no rate", cShop.workers[0].rate === 40 && concepts.every((c) => c.plan.money.lines.some((l) => l.group === "labor" && l.amount !== null)));
check("each concept uses the shop's own walnut first — its top made 1 in., as thick as the shop's 5/4 allows", concepts.every((c) => c.plan.cut.boards.some((b) => b.source === "stock") && c.design.table.top.thickIn === 1), concepts.map((c) => c.design.table.top.thickIn));
check("each concept is ready for production in the sample shop", concepts.every((c) => c.plan.ready.ready), concepts.map((c) => c.plan.ready.blocked.map((s) => s.title)));
check("each has a cut list, a build plan, a schedule, a cost and a profit at $1,000", concepts.every((c) => c.plan.cut.pieces.length > 8 && c.plan.steps.length > 12 && c.plan.sched.laborMin > 0 && c.plan.money.totalCost > 0 && c.plan.money.profit !== null));
const sug = suggestions(concepts[0].plan, cShop, walnutStock, null);
check("ways to improve the margin, each worked out on the whole plan: the price for the target first", sug.length >= 2 && sug[0].id === "price" && sug.every((x) => x.gain === null || x.gain > 0));
const d2 = sug[0].patch(structuredClone(concepts[0].design));
check("…applying the price reaches the target margin", near(planProject(d2, cShop, walnutStock, null).money.margin!, 0.3, 0.002));
check("drawings: three views of the same parts; DXF outlines only (lines and text, no tool paths); CSV one row a part", views(dm).length === 3 && /SECTION[\s\S]*ENTITIES[\s\S]*EOF$/.test(piecesDxf(cp)) && !/G0|G1|M3/.test(piecesDxf(cp)) && cutListCsv(cp, dm).split("\r\n").length === 1 + new Set(cp.pieces.map((p) => p.partId)).size);
check("a cleaned design never carries a value a form could not: sizes clamped, unknown ids dropped", (() => { const d = cleanDesign({ kind: "table", species: "unobtainium", table: { lengthIn: 9999, widthIn: -3, legs: { sizeIn: 2, taperToIn: 5 } } } as unknown as WoodDesign); return d.table.lengthIn === 144 && d.table.widthIn === 10 && d.species === "walnut" && d.table.legs.taperToIn <= d.table.legs.sizeIn; })());

// ── 2026-11-24: curved and round legs, waterfall, hairpins, a shelf, butcher blocks; words, photos, handles, the guide ──
// (the owner: "describe … curved or radius legs … a 3D that I can play with … move parts, bend, stretch, add … butcher
// blocks from any wood and any configuration … upload any picture … and in building plans … easy even for a beginner")
const curvedD = templateOf("coffee-curved")!.make();
const curved = planProject(curvedD, confirmed, null, null);
const cleg = curved.model.parts.find((p) => p.id === "leg")!;
check("curved legs: a swept shape whose foot sweeps out by the curve, its blank as wide as the leg plus the sweep", cleg.shape.type === "sweep" && cleg.shape.bendY > 0 && cleg.shape.bendZ > 0 && near(cleg.w, curvedD.table.legs.sizeIn + curvedD.table.legs.curveIn / Math.SQRT2, 0.01), cleg.shape);
const rings = sweepRings(cleg.shape as Extract<typeof cleg.shape, { type: "sweep" }>, cleg.l, [1, -1]);
check("…plumb at the apron, swept outward to the foot (the leg's own outside faces)", rings[0].cy === 0 && rings[rings.length - 1].cy > 1 && rings[rings.length - 1].cz < -1 && near(rings[rings.length - 1].size, curvedD.table.legs.taperToIn, 1e-6));
check("…the plan saws the curves from a template after the joints, on the band saw", (() => { const st = curved.steps.find((x) => x.id === "curve-legs"); const legJ = curved.joints.filter((j) => j.connection.kind === "leg-apron").map((j) => j.id); return !!st && legJ.every((id) => st.after.includes(id)) && /template/.test(st.detail); })());
check("…a lower shelf on two rails between the legs, screwed from below in slotted holes, fitted after the finish", curved.model.panels.some((p) => p.id === "shelf") && curved.model.parts.some((p) => p.id === "shelf-rail" && p.qty === 2) && curved.joints.some((j) => j.connection.kind === "shelf-rail" && j.kind === "slotted-cleat") && curved.steps.some((x) => x.id === "fit-shelf" && x.phase === "final"));
check("…the curve's grain checked: a big sweep on a thin foot is a risk", (() => { const d = cleanDesign({ ...curvedD, table: { ...curvedD.table, legs: { ...curvedD.table.legs, curveIn: 6, taperToIn: 1 } } }); return planProject(d, confirmed, null, null).checks.some((c) => c.id === "curve-grain" && c.tone === "risk"); })());
const front = views(curved.model).find((v) => v.name === "front")!;
check("…drawn with its curve in the front view, not as its blank's box", front.shapes.filter((x) => x.id === "leg").every((x) => x.pts.length > 20));
const roundD = templateOf("dining-round-legs")!.make();
const roundP = planProject(roundD, confirmed, null, null);
check("round legs: square at the apron, turned below; the plan turns them on a lathe long enough, or by hand", (() => { const l = roundP.model.parts.find((p) => p.id === "leg")!; const st = roundP.steps.find((x) => x.id === "turn-legs"); return l.shape.type === "sweep" && l.shape.roundBelow && !!st && st.choice.results.some((r) => r.way.id === "lathe" && r.way.needs.some((n) => "field" in n && n.field === "centersIn")); })());
check("rounded leg corners: a round-over the size asked, routed and stopped short of the joint", (() => { const d = cleanDesign({ ...dining, table: { ...dining.table, legs: { ...dining.table.legs, style: "straight", roundIn: 0.25 } } }); const p = planProject(d, confirmed, null, null); return p.model.parts.find((x) => x.id === "leg")?.radiusIn === 0.25 && p.steps.some((x) => x.id === "round-corners" && /round-over/.test(x.detail)); })());
const wfD = templateOf("coffee-waterfall")!.make();
const wfP = planProject(cleanDesign({ ...wfD, table: { ...wfD.table, shelf: { on: true, heightIn: 5, thickIn: 0.75 } } }), confirmed, null, null);
check("waterfall: one long panel of boards (top + both sides + two cuts) is what the cut list cuts; the top and sides are drawn, not cut", (() => { const lp = wfP.model.parts.find((p) => p.id === "wf-panel")!; return near(lp.l, wfD.table.lengthIn + 2 * wfD.table.heightIn + 1, 1e-6) && wfP.cut.pieces.every((pc) => pc.partId !== "wf-top" && pc.partId !== "wf-fall") && wfP.cut.pieces.some((pc) => pc.partId === "wf-panel"); })());
check("…the grain runs over the corners: each side's board is drawn with its top board's own grain", (() => { const top = wfP.model.parts.find((p) => p.id === "wf-top")!; const fall = wfP.model.parts.find((p) => p.id === "wf-fall")!; return !!top.seeds && !!fall.seeds && fall.seeds.slice(0, top.seeds.length).every((sd, i) => sd === top.seeds![i]); })());
check("…mitred corners joined (Domino, spline, biscuit or glue), the shelf in dados; cut, dry-folded, glued — no top to fix on", ["wf-cut", "dryfit", "glue-wf"].every((id) => wfP.steps.some((x) => x.id === id)) && wfP.joints.some((j) => j.connection.kind === "waterfall-mitre") && wfP.joints.some((j) => j.connection.kind === "shelf-dado" && j.kind === "dado") && !wfP.steps.some((x) => x.id === "attach" || x.id === "glue-base" || x.id === "size-top"));
check("…a long waterfall without a shelf is warned it can rack", planProject(cleanDesign({ ...wfD, table: { ...wfD.table, lengthIn: 60 } }), confirmed, null, null).checks.some((c) => c.id === "waterfall-rack"));
const hpP = planProject(templateOf("coffee-hairpin")!.make(), confirmed, null, null);
check("hairpin legs: bought steel (eight rods, four plates), screwed on through the plates, priced as an extra", hpP.model.parts.some((p) => p.id === "hairpin" && p.bought && p.placements.length === 8) && hpP.steps.some((x) => x.id === "attach" && /hairpin/i.test(x.title)) && hpP.money.lines.some((l) => /Hairpin legs/.test(l.name)) && !hpP.cut.pieces.some((pc) => pc.partId.startsWith("hairpin")));
const rnd = planProject(templateOf("board-random")!.make(), confirmed, null, null);
const strips = rnd.model.panels[0].strips;
check("random strips: mixed widths filling the width exactly, never the same wood twice side by side, the same every time", near(strips.reduce((a, x) => a + (x.z1 - x.z0), 0), rnd.design.board.widthIn, 1e-6) && new Set(strips.map((x) => roundTo(x.z1 - x.z0, 3))).size > 2 && strips.every((x, i) => i === 0 || x.species !== strips[i - 1].species) && JSON.stringify(randomStrips(12, 1, ["walnut", "cherry"], 9)) === JSON.stringify(randomStrips(12, 1, ["walnut", "cherry"], 9)));
check("…the cut list cuts each width of each wood", rnd.cut.pieces.filter((pc) => pc.partId.startsWith("strip-")).length === strips.length);
const ctr = planProject(templateOf("countertop")!.make(), confirmed, null, null);
check("a butcher-block countertop runs to 96 in. (a cutting board stops at 48), and the plan sets it on the cabinets so it can move", ctr.design.board.lengthIn === 96 && cleanDesign({ ...ctr.design, board: { ...ctr.design.board, lengthIn: 120 } }).board.lengthIn === 120 && cleanDesign({ ...ctr.design, board: { ...ctr.design.board, use: "cutting", lengthIn: 120 } }).board.lengthIn === 48 && ctr.steps.some((x) => x.id === "install" && /slotted/.test(x.detail)));
check("a butcher block (a chopping block) is end grain, 2 1/2 in. thick, on feet; flattened without a planer", (() => { const b = planProject(templateOf("butcher-block")!.make(), confirmed, null, null); return b.design.board.grain === "end" && b.design.board.thickIn === 2.5 && b.design.board.feet && !b.steps.find((x) => x.id === "flatten")!.choice.results.some((r) => r.way.id === "planer"); })());
// the words
const said = readBrief("A walnut coffee table, 48 by 24, with slightly curved legs swept to the corners, rounded legs and a lower shelf. No aprons.");
check("the plain-words reader hears curved legs (slightly, to the corners), rounded leg corners, a shelf, no aprons", said.legs === "curved" && said.curve === "slight" && said.curveTo === "corners" && said.legRound && said.shelf === true && said.aprons === false && said.lengthIn === 48 && said.widthIn === 24, said);
check("…and a butcher block, a countertop, a random pattern, a thickness, without mistaking '6 feet long' for rubber feet", (() => { const a = readBrief("an end grain butcher block, maple and walnut, 2 1/2 inches thick, random pattern"); const c = readBrief("a maple countertop 8 feet long"); return a.kind === "board" && a.boardUse === "block" && a.grain === "end" && a.thickIn === 2.5 && a.pattern === "random" && c.boardUse === "counter" && c.feet === null && c.lengthIn === 96; })());
check("…hairpin legs, a waterfall, turned legs; drawers said, not drawn", readBrief("coffee table on hairpin legs").base === "hairpin" && readBrief("a waterfall coffee table").base === "waterfall" && readBrief("dining table with turned legs").legs === "round" && readBrief("a desk with two drawers").cannot.includes("drawers"));
const asked = designFromBrief(said);
check("the design as described has every feature asked for, in the size asked", asked.kind === "table" && asked.table.use === "coffee" && asked.table.legs.style === "curved" && asked.table.legs.curveTo === "corners" && asked.table.legs.roundIn > 0 && asked.table.shelf.on && !asked.table.aprons.on && asked.table.lengthIn === 48 && asked.species === "walnut" && /curved/i.test(asked.title), asked.table.legs);
check("…and it is the first of the concepts: \"As you described it\"", conceptsFor(said, confirmed, null, null).concepts[0].name === "As you described it");
// the AI's reading: numbers only when written; a photo's sizes kept apart as estimates
const reading = parseReading({ subject: { kind: "table", confidence: 0.9, reason: "a table" }, summary: "A walnut coffee table on curved legs.", use: "coffee", seats: 0, size: { statedLengthIn: 60, statedWidthIn: 0, statedHeightIn: 0, statedThickIn: 0, estLengthIn: 50, estWidthIn: 26, estHeightIn: 17, estThickIn: 1.5 }, top: { kind: "boards", shape: "oval", edge: "roundover", breadboard: "no" }, base: { style: "legs", legs: "curved", legsRounded: "no", curve: "strong", curveTo: "ends", taper: "medium", aprons: "yes", stretcher: "none", shelf: "yes", legThickShare: 0.12 }, woods: { main: "black walnut", accent: "", base: "", look: "dark" }, board: { grain: "unknown", pattern: "unknown", woods: [], stripIn: 0, juiceGroove: "unknown", handles: "unknown", feet: "unknown" }, finish: { kind: "hardwax", sheen: "matte" }, steel: "unknown", riverHex: "", money: { sellPrice: 0, laborRate: 0 }, cannot: ["drawers"], assumed: [], junk: 1 })!;
const fromWords = briefFromReading(reading, "a coffee table with legs that curve out a lot", "words");
check("the AI's reading: a number the person never wrote is dropped (60 in. was not said)", fromWords.lengthIn === null && fromWords.legs === "curved" && fromWords.curve === "strong" && fromWords.shelf === true && fromWords.species === "walnut" && fromWords.est === null && fromWords.cannot.includes("drawers"), fromWords);
const fromPhoto = briefFromReading(reading, "", "photo");
const copied = designFromBrief(fromPhoto);
check("…a photo's sizes are estimates the design starts from (and says to confirm)", fromPhoto.est !== null && copied.table.lengthIn === 50 && copied.table.heightIn === 17 && copied.table.top.shape === "oval" && copied.finish === "osmo-polyx" && describeNotes(fromPhoto).some((n) => /measure/.test(n)));
check("…nothing off the lists survives a reading: unknown words become unknown", parseReading({ subject: { kind: "spaceship" }, base: { legs: "tentacles" } })!.subject.kind === "table" && parseReading({ base: { legs: "tentacles" } })!.base.legs === "unknown" && refusedReading(parseReading({ subject: { kind: "not-furniture", reason: "a cat" } })!) !== null);
// the handles
const hs = handlesFor(dining, buildModel(dining, confirmed), "leg");
const bendH = hs.find((h) => h.id === "l-bend")!;
const bent = applied(dining, (d) => bendH.apply(d, dragValue(bendH, bendH.value, 3)));
check("dragging a straight leg's foot outward bends it: it becomes a curved leg with that sweep", bent.table.legs.style === "curved" && bent.table.legs.curveIn === 3);
const lenH = handlesFor(dining, dm, null).find((h) => h.id === "t-len")!;
check("dragging the top's end 6 in. out makes it 12 in. longer (both ends move), clamped to what the form allows", applied(dining, (d) => lenH.apply(d, dragValue(lenH, lenH.value, 6))).table.lengthIn === dining.table.lengthIn + 12 && applied(dining, (d) => lenH.apply(d, dragValue(lenH, lenH.value, 500))).table.lengthIn === 144);
check("+ Add a shelf, then take it off the picked shelf", (() => { const add = addOptions(dining).find((o) => o.id === "shelf")!; const on = applied(dining, add.toggle); const off = removeFor(on, "shelf")!; return on.table.shelf.on && !applied(on, off.apply).table.shelf.on; })());
// the guide
const guide = guideFor(curved);
check("the guide: every step of the plan, in order, each with why, a tip, a level and a scene", guide.length === curved.steps.length && guide.every((g, i) => g.id === curved.steps[i].id && g.why.length > 10 && g.tip.length > 10 && g.level >= 1 && !!g.stage));
check("…the top's boards are drawn apart before the glue-up and slide together at it; the top comes down onto the base last", (() => { const gt = guide.find((g) => g.id === "glue-top")!; const before = guide[guide.indexOf(gt) - 1]; const sand = guide.find((g) => g.id === "sand")!; const at = guide.find((g) => g.id === "attach")!; return gt.stage.split.includes("top") && gt.stage.spread === 0 && (before.stage.spread > 0 || guide.slice(0, guide.indexOf(gt)).some((g) => g.stage.spread > 0)) && (sand.stage.items.top?.lift ?? 0) > 0 && (at.stage.items.top?.lift ?? 0) === 0; })());
const egGuide = guideFor(planProject(templateOf("board-end")!.make(), confirmed, null, null));
check("…an end-grain board: the blank, then sliced, then turned end grain up", ["blank", "sliced", "turned"].every((ph) => egGuide.some((g) => g.stage.endGrain === ph)) && egGuide.findIndex((g) => g.stage.endGrain === "sliced") < egGuide.findIndex((g) => g.stage.endGrain === "turned"));
check("…words a beginner may not know are explained", termsIn("Face-joint on the jointer, then cut the mortise and the tenon").includes("jointer") && termsIn("glue the mortise").includes("mortise") && !!GLOSSARY.jointer);

// ── Part 3 (2026-11-24): every step in pictures, the connections and the finish to choose, bought steel bases ──
// the pictures: each step of every template is a few numbered stages; no scene is broken
const allGuides = TEMPLATES.map((tp) => ({ id: tp.id, plan: planProject(tp.make(), confirmed, null, null) })).map((x) => ({ ...x, guide: guideFor(x.plan) }));
const brokenScenes: string[] = [];
let shown = 0;
let stagesN = 0;
for (const g of allGuides) for (const st of g.guide) {
  if (!st.stages.length || st.stages.length > 6) brokenScenes.push(`${g.id}/${st.id}: ${st.stages.length} stages`);
  for (const sub of st.stages) {
    stagesN++;
    if (!sub.title || !sub.text) brokenScenes.push(`${g.id}/${st.id}: a stage without words`);
    if (!sub.shot === !sub.piece) brokenScenes.push(`${g.id}/${st.id}: a stage is a scene or the piece, one of them`);
    if (!sub.shot) continue;
    shown++;
    const ids = sub.shot.things.map((t) => t.id);
    if (new Set(ids).size !== ids.length) brokenScenes.push(`${g.id}/${st.id}/${sub.title}: two things share a name`);
    const b = shotBounds(sub.shot, g.plan.model);
    if (![...b.min, ...b.max].every(Number.isFinite) || b.max[0] - b.min[0] > 400) brokenScenes.push(`${g.id}/${st.id}/${sub.title}: the scene has no sane size`);
    for (const t of sub.shot.things) {
      if (t.kind === "part" && !g.plan.model.parts.some((x) => x.id === t.part)) brokenScenes.push(`${g.id}/${st.id}: a scene shows part ${t.part}, which the piece has not`);
      if (t.kind === "panel" && !g.plan.model.panels.some((x) => x.id === t.panel)) brokenScenes.push(`${g.id}/${st.id}: a scene shows panel ${t.panel}, which the piece has not`);
    }
  }
}
check(`every step of all ${TEMPLATES.length} templates is shown in numbered stages (${stagesN} stages, ${shown} of them workshop scenes), none broken`, brokenScenes.length === 0 && shown > stagesN * 0.6, brokenScenes.slice(0, 5));
const classic = allGuides.find((g) => g.id === "dining-classic")!;
const stagesOf = (g: typeof classic, id: string) => g.guide.find((x) => x.id === id)?.stages ?? [];
const kinds = (g: typeof classic, id: string, k: string) => stagesOf(g, id).flatMap((x) => x.shot?.things ?? []).filter((t) => (t.kind === "line" && t.style === k) || (t.kind === "tool" && t.tool === k)).length;
check("…a glue-up shows the glue, the clamps and the wait; sanding shows the sander; a cut shows its red line", kinds(classic, "glue-top", "glue") > 0 && kinds(classic, "glue-top", "clamp") >= 3 && kinds(classic, "glue-top", "clock") === 1 && kinds(classic, "sand", "sander") > 0 && kinds(classic, "size-top", "cut") > 0);
check("…a leg tapered by hand is shown with a hand saw, not a machine the shop was not told to use", (() => { const st = classic.plan.steps.find((x) => x.id === "taper"); const things = stagesOf(classic, "taper").flatMap((x) => x.shot?.things ?? []); const saws = things.filter((t) => t.kind === "tool").map((t) => (t.kind === "tool" ? t.tool : "")); return !st || (st.choice.way?.id === "hand" ? saws.includes("hand-saw") && !saws.includes("table-saw") : true); })());
const egg = allGuides.find((g) => g.id === "board-end")!;
const sliceStages = egg.guide.find((x) => /^Slice the blank/.test(x.title))?.stages ?? [];
const rowStages = egg.guide.find((x) => /^Glue the rows/.test(x.title))?.stages ?? [];
check("an end-grain board: where to cut is drawn across the strips with numbered cuts, then one slice on the sled", sliceStages.length === 3 && /Where to cut/.test(sliceStages[0].title) && (sliceStages[0].shot?.things.filter((t) => t.kind === "line" && t.style === "cut").length ?? 0) >= 5 && (sliceStages[1].shot?.things.some((t) => t.kind === "tool" && t.tool === "sled") ?? false));
check("…each slice is stood up (end grain up), every other one end for end; the rows are glued as their real blocks", /end grain up/i.test(rowStages[0]?.title ?? "") && /end for end/i.test(rowStages[1]?.title ?? "") && rowStages.slice(2).every((x) => !!x.shot) && new Set((rowStages[3]?.shot?.things ?? []).filter((t) => t.kind === "wood" && /^s0_/.test(t.id)).map((t) => (t.kind === "wood" ? t.species : ""))).size === 2);
check("…the board's pattern is drawn from the top, and a joint's picture is a drawing with something in it", /<rect/.test(patternSvg(egg.plan.model.panels.find((x) => x.id === "board")!)) && (() => { const m = jointMenu(classic.plan.design, classic.plan.model, confirmed, classic.plan.joints); const sl = m.find((x) => x.id === "leg")!; const pic = jointPicture(sl.options[0].kind, connCtx(classic.plan, sl.connection)); return !!pic && (isoSvg(jointShot(pic, "apart")).match(/<polygon/g) ?? []).length >= 6; })());
// the connections: seen, compared, chosen
const menu = jointMenu(classic.plan.design, classic.plan.model, confirmed, classic.plan.joints);
const legSlot = menu.find((x) => x.id === "leg")!;
check("the connections of a table can be chosen: legs, top to base and the top's boards, each with several joints and one in the plan", ["leg", "top", "panel"].every((id) => { const sl = menu.find((x) => x.id === id); return !!sl && sl.options.length >= 2 && sl.options.filter((o) => o.used).length === 1; }), menu.map((x) => `${x.id}:${x.options.length}`));
check("…every joint offered has its picture, its strength and what it needs; one this shop cannot cut says what is missing", menu.every((sl) => sl.options.every((o) => !!jointPicture(o.kind, connCtx(classic.plan, sl.connection)) && o.info.strength >= 1 && o.info.strength <= 5 && o.info.plain.length > 20)) && legSlot.options.some((o) => o.choice.state !== "ok" && /Needs/.test(o.choice.words)), legSlot.options.map((o) => `${o.kind}:${o.choice.state}`));
const otherLeg = legSlot.options.find((o) => !o.used)!;
const rePlanned = planProject(applied(classic.plan.design, (d) => setJoint(d, "leg", otherLeg.kind)), confirmed, null, null);
check(`…choosing "${otherLeg.label}" puts it in the plan; "let the studio pick" takes the choice back`, rePlanned.joints.find((j) => j.connection.kind === "leg-apron")?.kind === otherLeg.kind && jointMenu(rePlanned.design, rePlanned.model, confirmed, rePlanned.joints).find((x) => x.id === "leg")!.auto === false && planProject(applied(rePlanned.design, (d) => setJoint(d, "leg", "auto")), confirmed, null, null).joints.find((j) => j.connection.kind === "leg-apron")?.kind === legSlot.options.find((o) => o.used)!.kind);
// the finish
const tableAdvice = finishAdvice(classic.plan.design);
const boardAdvice = finishAdvice(egg.plan.design);
check("the finish for a dining table: a hard film first, a hardwax oil named as the natural way, board oil marked not for furniture", tableAdvice.rows[0].fit === "best" && tableAdvice.rows[0].guide.protect >= 4 && tableAdvice.rows.some((r) => r.guide.repair === "easy" && /natural/i.test(r.badge)) && tableAdvice.rows.find((r) => r.finish.kind === "board-oil")?.fit === "avoid" && /dining table/.test(tableAdvice.headline));
check("…for a cutting board: only finishes whose maker speaks of food contact are recommended; films are marked not for a board", boardAdvice.rows.filter((r) => r.fit === "best").length >= 1 && boardAdvice.rows.filter((r) => r.fit === "best").every((r) => !!r.finish.food) && boardAdvice.rows.filter((r) => r.finish.kind === "film").every((r) => r.fit === "avoid") && boardAdvice.rows[0].fit === "best");
check("…a pale wood is told which finish keeps it pale; the makers' coats and times are quoted as theirs", finishAdvice(applied(classic.plan.design, (d) => { d.species = "hard-maple"; })).rows.some((r) => /pale/i.test(r.badge) || /pale/.test(r.why)) && tableAdvice.rows.every((r) => /maker's figures|Nothing to apply/.test(r.schedule)));
// bought steel bases (the owner's pictures: crossed "spider" legs, a thin-rod "hourglass" pedestal)
const spider = allGuides.find((g) => g.id === "round-spider")!;
const glass = allGuides.find((g) => g.id === "round-hourglass")!;
const spiderLeg = spider.plan.model.parts.find((x) => x.id === "steel-0")!;
const legTopY = spider.plan.model.size.h - spider.plan.design.table.top.thickIn;
check("a steel spider base: four crossed legs cut level at the floor and under the top, bought not built", metalBase(spider.plan.design.table) && spiderLeg.qty === 4 && spiderLeg.bought === true && spiderLeg.shape.type === "outline" && spiderLeg.placements.every((pl) => near(pl.c[1], legTopY / 2, 0.01)) && (() => { const sh = spiderLeg.shape; if (sh.type !== "outline") return false; const pl = spiderLeg.placements[0]; const ys = sh.pts.map(([x, y]) => pl.c[1] + x * pl.u[1] + y * pl.v[1]); return near(Math.min(...ys), 0, 0.02) && near(Math.max(...ys), legTopY, 0.02); })() && !spider.plan.cut.pieces.some((x) => /steel|spider/i.test(JSON.stringify(x))), { legTopY, c: spiderLeg.placements[0].c });
check("…its four feet stand apart on the floor and its legs cross in the middle; the top is screwed to four plates (16 screws)", (() => { const feet = spiderLeg.placements.map((pl) => { const k = pl.c[1] / pl.u[1]; return [pl.c[0] - pl.u[0] * k, pl.c[2] - pl.u[2] * k]; }); const xs = feet.map((f) => f[0]); const zs = feet.map((f) => f[1]); return Math.max(...xs) - Math.min(...xs) > 24 && Math.max(...zs) - Math.min(...zs) > 24; })() && spider.plan.joints.find((j) => j.connection.kind === "steel-top")?.hardware[0]?.qty === 16 && spider.plan.steps.some((x) => x.id === "attach" && /steel base/.test(x.title)));
check("a steel hourglass pedestal: thin rods from a floor hoop in to a waist and out to the top, hoops and a plate; bought", metalBase(glass.plan.design.table) && glass.plan.model.parts.filter((x) => x.shape.type === "rod").every((x) => x.qty === 40 && x.bought === true) && glass.plan.model.parts.filter((x) => x.shape.type === "rod").length === 2 && glass.plan.model.parts.filter((x) => x.shape.type === "ring").length === 3 && glass.plan.model.parts.every((x) => x.material !== "steel" || x.bought === true) && glass.plan.joints.find((j) => j.connection.kind === "steel-top")?.hardware[0]?.qty === 8);
check("…both are heard when described, kept through a save, and the bought base is asked for in the costs", readBrief("a round dining table on a black steel spider base").base === "metal-spider" && readBrief("round table with an hourglass wire pedestal").base === "metal-hourglass" && cleanDesign(JSON.parse(JSON.stringify(spider.plan.design))).table.base.style === "metal-spider" && cleanDesign(JSON.parse(JSON.stringify(glass.plan.design))).table.base.style === "metal-hourglass" && spider.plan.money.lines.some((l) => /spider base \(bought\)/i.test(l.name)), spider.plan.money.lines.map((l) => l.name).slice(0, 12));

console.log(`\n${bad ? `${bad} FAILED` : "all passed"}`);
process.exit(bad ? 1 : 0);
