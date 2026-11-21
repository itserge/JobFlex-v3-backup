// WOOD STUDIO (2026-11-20, admin test — owner: "Here is one more tool to build … Research it. Go deep and let's build
// it for admin only to test"). The engines, without a browser: the wood library against the USDA Wood Handbook's own
// formulas and its worked example; lengths as a shop types them; the parts a design makes; the joints a shop can
// cut; what a shop can and cannot do (never assumed); the cut list's rules (kerf, allowances, grain, defects, the
// shop's own boards first); labor hours apart from elapsed days; the money formulas; and the brief's acceptance
// scenario end to end.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/wood-studio.check.ts
import { SPECIES, speciesOf, refPricePerBf } from "../../../src/lib/wood/species";
import { changeIn, coefficientsOf, dccFromShrinkage, emcPct, seasonalMove, climateOf } from "../../../src/lib/wood/movement";
import { boardFeet, fmtFrac, parseLen, quarterFor } from "../../../src/lib/wood/units";
import { cleanDesign, newDesign, templateOf, type WoodDesign } from "../../../src/lib/wood/design";
import { buildModel, polygonArea } from "../../../src/lib/wood/geometry";
import { chooseJoints, kregScrew, cutLengthsWithJoints } from "../../../src/lib/wood/joinery";
import { emptyShop, type Machine, type ShopProfile } from "../../../src/lib/wood/machines";
import { cleanInventory } from "../../../src/lib/wood/inventory";
import { planCuts } from "../../../src/lib/wood/cutlist";
import { planProject, conceptsFor, suggestions } from "../../../src/lib/wood/plan";
import { readBrief } from "../../../src/lib/wood/brief";
import { marginOf, priceForMargin, learnedPace } from "../../../src/lib/wood/money";
import { MACHINE_CATALOG, machineFromCatalog, sampleShop } from "../../../src/lib/wood/machineCatalog";
import { chooseWay } from "../../../src/lib/wood/ways";
import { piecesDxf, cutListCsv, views } from "../../../src/lib/wood/drawings";
import { epoxyOf, pourLayers } from "../../../src/lib/wood/consumables";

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

console.log(`\n${bad ? `${bad} FAILED` : "all passed"}`);
process.exit(bad ? 1 : 0);
