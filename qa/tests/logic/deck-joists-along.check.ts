// JOISTS ALONG THE HOUSE (2026-12-03 — the owner: "add an option to change the joists' direction if the user needs
// it — make it smart"; design.framing.joistsRun, design joistTurn, lib/deck/frame turnedFrame, lib/deck/surface,
// lib/deck/joistsRun). A deck whose joists run along the house is the same rectangle framed from its side: the same
// tables, every piece laid back on the plan with x and y changed over. Checked here:
//   · every deck can be turned (2026-12-07; the shapes in depth: deck-joists-any-shape.check.ts) — but a gazebo on a slab;
//   · the turned frame IS the side view's frame, piece for piece (nothing about framing is written twice);
//   · every stick, post, footing and board lies inside the deck as the plan has it; joists along, beams and boards out;
//   · nothing hangs on the house, the footings go to frost on a deck set on the house, the edges stay the plan's;
//   · the checks, the price, the material list and the 3D scene are built for it, in the right words;
//   · the studio's line about the other way (lib/deck/joistsRun) says what the engine really builds.
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/deck-joists-along.check.ts
import { defaultDeckDesign, joistTurn, normalizeDeckDesign, type DeckDesign } from "../../../src/lib/deck/design";
import { beamOnPlan, beamPlaceWords, buildDeckFrame, framePoint, zoneOnFrame, type DeckFrame } from "../../../src/lib/deck/frame";
import { deckSurface } from "../../../src/lib/deck/surface";
import { buildStructure } from "../../../src/lib/deck/structure";
import { deckChecks } from "../../../src/lib/deck/checks";
import { priceDeck, deckScope } from "../../../src/lib/deck/pricing";
import { deckScene } from "../../../src/lib/deck/scene";
import { materialList } from "../../../src/lib/deck/materialList";
import { deckGrips, addBeam } from "../../../src/lib/deck/byHand";
import { compareJoistsRun, joistsRunWords } from "../../../src/lib/deck/joistsRun";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${JSON.stringify(detail)}`}`);
};
const base = defaultDeckDesign({ state: "WA" });
const make = (over: Record<string, unknown> = {}, framing: Record<string, unknown> = {}): DeckDesign => normalizeDeckDesign({ ...base, ...over, framing: { ...base.framing, joistsRun: "along", ...framing } });
const near = (a: number, b: number, eps = 0.01) => Math.abs(a - b) <= eps;

console.log("── which decks can be turned");
const plain = make();
check("a plain rectangle on one level can, and is", joistTurn(plain).can && joistTurn(plain).on && joistTurn(plain).why === null);
check("the design keeps the choice through its own normaliser; anything else reads as out from the house", plain.framing.joistsRun === "along" && normalizeDeckDesign({ ...base, framing: { ...base.framing, joistsRun: "sideways" } }).framing.joistsRun === "out" && base.framing.joistsRun === "out");
// (2026-12-07: these four could NOT be turned — one plain rectangle on one level only. Every deck turns now; the
// shapes are checked in depth in deck-joists-any-shape.check.ts. Here: each is turned, and nothing says it is not.)
const once: Array<[string, DeckDesign]> = [
  ["an L", make({ shape: { kind: "L", widthFt: 20, depthFt: 14, notch: { corner: "front-right", widthFt: 8, depthFt: 6 } } })],
  ["cut corners", make({ shape: { kind: "rect", widthFt: 16, depthFt: 12, front: { kind: "clipped", clipFt: 3 } } })],
  ["a bowed front", make({ shape: { kind: "rect", widthFt: 16, depthFt: 12, front: { kind: "curve", bulgeFt: 2 } } })],
  ["a deck with a lower level", make({ lower: { ...base.lower, on: true } })],
];
for (const [name, d] of once) {
  const t = joistTurn(d);
  const f = buildDeckFrame(d);
  check(`${name} turns too: asked for, turned, nothing hangs on the house`, t.asked && t.can && t.on && t.why === null && f.turned === true && f.ledgers.length === 0, { t, turned: f.turned, shape: d.shape.kind });
  check(`…and no check says it is not`, !deckChecks(buildStructure(d)).some((c) => c.id === "joists-along-not"));
}
const slab = normalizeDeckDesign({ ...base, structure: "gazebo", floor: "slab", framing: { ...base.framing, joistsRun: "along" } });
check("only where there is no deck frame is there nothing to turn — and the reason is said", !joistTurn(slab).can && !joistTurn(slab).on && /no deck frame/.test(joistTurn(slab).why ?? ""), joistTurn(slab));
check("a deck that is not turned is told nothing about it", !deckChecks(buildStructure(base)).some((c) => /^joists-along/.test(c.id)));

console.log("── the turned frame is the side view's frame");
// A 16 × 12 ft deck on the house, joists along it = a 12 × 16 ft deck standing free, built by the same engine.
const turned = buildDeckFrame(plain);
const side = buildDeckFrame(normalizeDeckDesign({ ...base, shape: { kind: "rect", widthFt: 12, depthFt: 16 }, placement: "detached", footing: { ...base.footing, frostAlways: true } }));
check("it is turned, and carries the side view it was built as", turned.turned === true && !!turned.sideView && !turned.sideView.turned);
check("the same joists, spacing and beams as that free-standing deck", turned.joistSize === side.joistSize && turned.spacingIn === side.spacingIn && turned.beamStyle === side.beamStyle && JSON.stringify(turned.beams.map((b) => [b.role, b.spec.size, b.y, b.x0, b.x1, b.postXs])) === JSON.stringify(side.beams.map((b) => [b.role, b.spec.size, b.y, b.x0, b.x1, b.postXs])), [turned.joistSize, side.joistSize]);
check("the same sticks, each with x and y changed over", turned.sticks.length === side.sticks.length && turned.sticks.every((st, i) => { const o = side.sticks[i]; return st.role === o.role && st.nominal === o.nominal && near(st.lengthIn, o.lengthIn) && near(st.cx, o.cy) && near(st.cy, o.cx) && near(st.sx, o.sy) && near(st.sy, o.sx) && near(st.cz, o.cz) && near(st.sz, o.sz) && (st.lean?.axis ?? "") === (o.lean ? (o.lean.axis === "x" ? "y" : "x") : ""); }));
check("the same posts and footings, each where the plan has it", turned.posts.length === side.posts.length && turned.posts.every((p, i) => { const o = side.posts[i]; return p.id === o.id && near(p.x, o.y) && near(p.y, o.x) && near(p.footing.x, o.footing.y) && near(p.footing.y, o.footing.x) && p.size === o.size && near(p.heightIn, o.heightIn) && p.footing.padIn === o.footing.padIn && p.footing.depthIn === o.footing.depthIn; }));
check("the same hardware, counted once", JSON.stringify(turned.hardware) === JSON.stringify(side.hardware) && turned.tieAt.length === side.tieAt.length && turned.tieAt.every((t, i) => near(t.x, side.tieAt[i].y) && near(t.y, side.tieAt[i].x)));
check("the same spans, overhangs and blocking rows on the frame's own lines", JSON.stringify(turned.zones.map((z) => [z.beamYs, z.spansIn, z.backCantIn, z.frontCantIn, z.back])) === JSON.stringify(side.zones.map((z) => [z.beamYs, z.spansIn, z.backCantIn, z.frontCantIn, z.back])) && JSON.stringify(turned.blockingRows) === JSON.stringify(side.blockingRows));

console.log("── on the plan");
const W = 16 * 12, D = 12 * 12;
const joists = turned.sticks.filter((st) => st.role === "joist");
const beams = turned.sticks.filter((st) => st.role === "beam");
const inside = (f: DeckFrame, w: number, d: number) => f.sticks.filter((st) => st.role !== "brace").every((st) => st.cx - st.sx / 2 > -1 && st.cx + st.sx / 2 < w + 1 && st.cy - st.sy / 2 > -1 && st.cy + st.sy / 2 < d + 1) && f.posts.every((p) => p.x > 0 && p.x < w && p.y > 0 && p.y < d);
check("every stick and post lies inside the 16 × 12 ft deck", inside(turned, W, D));
check("the joists run along the house: each longer along x than it is across", joists.length > 0 && joists.every((j) => j.sx > 100 && j.sy < 4), joists.slice(0, 2).map((j) => [j.sx, j.sy]));
check("the beams run out from the house, wall to front, one by each end of the deck", beams.length === 2 && beams.every((b) => b.sy > 100 && b.sx < 8) && beams[0].cx < W / 2 && beams[1].cx > W / 2, beams.map((b) => [b.cx, b.sx, b.sy]));
check("a beam's own line is put on the plan: out from the house, at its place along it", (() => { const b = turned.beams[0]; const q = beamOnPlan(turned, b); return near(q.x0, b.y) && near(q.x1, b.y) && near(q.y0, b.x0) && near(q.y1, b.x1) && near(q.x0, beams[0].cx, 0.6); })(), beamOnPlan(turned, turned.beams[0]));
check("…and stays as it is on a frame that is not turned", (() => { const f = buildDeckFrame(base); const b = f.beams[0]; const q = beamOnPlan(f, b); return near(q.y0, b.y) && near(q.y1, b.y) && near(q.x0, b.x0) && near(q.x1, b.x1) && framePoint(f, 3, 7).x === 3; })());
check("the frame's rectangle is the plan's; beside a joist's own line it is given in the frame's axes", turned.zones[0].zone.x1 === W && turned.zones[0].zone.y1 === D && zoneOnFrame(turned, turned.zones[0].zone).x1 === D && zoneOnFrame(turned, turned.zones[0].zone).y1 === W && Math.max(...turned.joists.map((j) => j.x)) <= D + 0.01);
check("the posts stand under the beams' lines", turned.posts.every((p) => turned.beams.some((b) => b.id === p.beamId && near(p.x, b.y, 0.6) && b.postXs.some((x) => near(x, p.y, 0.6)))));
check("a beam is named by the end of the deck it stands by", beamPlaceWords(turned, "back") === "beam by the deck's left end" && beamPlaceWords(turned, "front") === "beam by the deck's right end" && beamPlaceWords(buildDeckFrame(base), "back") === "beam by the house" && beamPlaceWords(buildDeckFrame(base), "front") === "front beam");

console.log("── the house");
check("nothing hangs on the house: no ledger, no lateral ties, every support a beam", turned.ledgers.length === 0 && turned.hardware.lateralTies === 0 && !turned.sticks.some((st) => st.role === "ledger") && turned.zones.every((z) => z.back === "beam"));
check("the edges are the plan's: the back against the house, three sides open", JSON.stringify(turned.edges.map((e) => [e.side, e.house, e.lengthIn]).sort()) === JSON.stringify(buildDeckFrame(base).edges.map((e) => [e.side, e.house, e.lengthIn]).sort()) && turned.houseEdgeFt === 16 && turned.openEdgeFt === 40);
check("set on the house, its footings go to frost (24 in. here) — as the code asks of a deck on the house", turned.posts.every((p) => p.footing.depthIn === 24) && buildDeckFrame(make({ placement: "detached" })).posts.every((p) => p.footing.depthIn === 12), [turned.posts[0]?.footing.depthIn, buildDeckFrame(make({ placement: "detached" })).posts[0]?.footing.depthIn]);
check("beside the house and in the yard it turns the same way", buildDeckFrame(make({ placement: "beside" })).turned === true && buildDeckFrame(make({ placement: "detached" })).turned === true);
const handed = buildDeckFrame(make({}, { pins: [{ id: "p1", beam: "front", atFt: 6 }], beamLines: [{ id: "m1", atFt: 6, zones: ["a"] }] }));
check("beams and posts set by hand are not applied, and each is named so", handed.turned === true && handed.posts.every((p) => !p.by) && handed.beams.every((b) => !b.by) && handed.pinsNotSet.length === 1 && handed.beamLinesNotSet.length === 1 && /out from the house/.test(handed.pinsNotSet[0].why));
const s = buildStructure(plain);
check("nothing of the deck's own can be taken hold of by hand, and no beam is added by hand", deckGrips(s).filter((g) => g.kind !== "roof-post").length === 0 && addBeam(s) === null);

console.log("── the boards");
const sf = deckSurface(turned);
const sfSide = deckSurface(turned.sideView!);
const field = sf.pieces.filter((p) => !p.border);
check("the boards run out from the house: each longer out than it is wide", field.length > 0 && field.every((p) => p.sy > p.sx && p.sx < 7), field.slice(0, 2).map((p) => [p.sx, p.sy]));
check("they cover the deck and stay on it", sf.pieces.every((p) => p.cx - p.sx / 2 > -0.5 && p.cx + p.sx / 2 < W + 0.5 && p.cy - p.sy / 2 > -0.5 && p.cy + p.sy / 2 < D + 0.5) && Math.min(...sf.pieces.map((p) => p.cx - p.sx / 2)) < 1 && Math.max(...sf.pieces.map((p) => p.cx + p.sx / 2)) > W - 6.5);
check("what is bought is the side view's own: the same boards, joints and fasteners", JSON.stringify(sf.stock) === JSON.stringify(sfSide.stock) && sf.crossings === sfSide.crossings && sf.rows === sfSide.rows && sf.netLf === sfSide.netLf && sf.pieces.length === sfSide.pieces.length);
check("more rows of shorter boards than the same deck with its boards along the house", sf.rows > deckSurface(buildDeckFrame(base)).rows && Math.max(...sf.stock.map((q) => q.lengthFt)) <= Math.max(...deckSurface(buildDeckFrame(base)).stock.map((q) => q.lengthFt)));
const bordered = deckSurface(buildDeckFrame(make({ decking: { ...base.decking, border: 1 } })));
// (On a rectangle the border's boards are mitred at the corners: they come as cut rings, [x, y, x, y, …].)
const rings = bordered.shaped.slice(bordered.shapedBorderFrom).map((r) => ({ xs: r.filter((_, i) => i % 2 === 0), ys: r.filter((_, i) => i % 2 === 1) })).map((r) => ({ x0: Math.min(...r.xs), x1: Math.max(...r.xs), y0: Math.min(...r.ys), y1: Math.max(...r.ys) }));
const edgeOf = (e: { x0: number; y0: number; x1: number; y1: number }) => (Math.abs(e.x0) < 0.5 && Math.abs(e.x1) < 0.5 ? "left" : Math.abs(e.x0 - W) < 0.5 && Math.abs(e.x1 - W) < 0.5 ? "right" : Math.abs(e.y0 - D) < 0.5 && Math.abs(e.y1 - D) < 0.5 ? "front" : Math.abs(e.y0) < 0.5 && Math.abs(e.y1) < 0.5 ? "house" : "?");
check("a picture-frame border runs the three open sides and keeps off the house", bordered.border === 1 && bordered.borderLf === 40 && JSON.stringify(bordered.borderEdges.map(edgeOf).sort()) === JSON.stringify(["front", "left", "right"]) && rings.length === 3 && rings.every((r) => r.x0 > -0.5 && r.x1 < W + 0.5 && r.y0 > -0.5 && r.y1 < D + 0.5) && rings.filter((r) => r.x1 < 8).length === 1 && rings.filter((r) => r.x0 > W - 8).length === 1 && rings.filter((r) => r.y0 > D - 8).length === 1, { edges: bordered.borderEdges.map(edgeOf), rings });
check("…the same feet of border as the deck with its boards along the house", bordered.borderLf === deckSurface(buildDeckFrame(normalizeDeckDesign({ ...base, decking: { ...base.decking, border: 1 } }))).borderLf);
const broken = deckSurface(buildDeckFrame(make({ decking: { ...base.decking, breakers: 1 } })));
const bk = broken.pieces.filter((p) => p.breaker);
check("a breaker board crosses the rows: along the house on a turned deck, square to the plan", bk.length > 0 && bk.every((p) => p.sx > p.sy && p.yaw === undefined), bk.slice(0, 2));
const diag = deckSurface(buildDeckFrame(make({ decking: { ...base.decking, pattern: "diagonal", diagonal: true } })));
check("boards on the diagonal are cut to the deck's own rectangle", diag.diagonal && diag.field.length === 1 && near(diag.field[0].x1 - diag.field[0].x0, W, 1) && near(diag.field[0].y1 - diag.field[0].y0, D, 1), diag.field);

console.log("── the checks, the price, the list, the 3D");
const pkg = priceDeck(plain);
const checks = deckChecks(pkg.structure);
const text = (id: string) => checks.find((c) => c.id === id)?.text ?? "";
check("no check fails on the turned default deck", checks.every((c) => c.level !== "fail"), checks.filter((c) => c.level === "fail").map((c) => c.id));
check("the checks say the joists run along the house, with the way back", /run along the house, by choice/.test(text("joists-along")) && checks.find((c) => c.id === "joists-along")?.fix?.patch.framing?.joistsRun === "out");
check("the joists' overhangs are named by the deck's ends", /past the right-end beam/.test(text("joist-overhang-a")) && /past the left-end beam/.test(text("joist-overhang-back-a")), [text("joist-overhang-a"), text("joist-overhang-back-a")]);
check("the beams are named by the deck's ends", /left-end beam/.test(text("beam-b1")) && /right-end beam/.test(text("beam-b2")), [text("beam-b1"), text("beam-b2")]);
check("no ledger is checked or claimed; the deck is said to stand on its own posts", !checks.some((c) => /^ledger/.test(c.id)) && /nothing hangs on the wall/.test(text("free-wall")) && checks.some((c) => c.id === "free-lateral"));
check("the footings' depth is said as a deck on the house's", /below the 24-in\. frost line, as a deck on the house must be/.test(text("footing-depth")), text("footing-depth"));
check("a deck set on the house is not told it needs no permit", !checks.some((c) => c.id === "free-permit"));
const scope = deckScope(pkg).join(" ");
check("the proposal's scope: on its own posts, joists along the house, boards out from it — no ledger", /standing on its own posts/.test(scope) && /the joists run along the house and the beams out from it, so nothing hangs on the house/.test(scope) && /the boards running out from the house/.test(scope) && !/carried on a ledger|Ledger fastened/.test(scope), scope.slice(0, 400));
check("the price is worked out, and is not the ledger deck's", pkg.subtotal > 0 && Math.abs(pkg.subtotal - priceDeck(base).subtotal) > 1 && !pkg.lines.some((l) => l.id === "deck-ledger"), [pkg.subtotal, priceDeck(base).subtotal]);
const list = materialList(pkg);
const all = list.groups.flatMap((g) => g.lines.map((l) => `${l.label}`)).join(" | ");
check("the material list has the joists, the beams and the boards, and no ledger fasteners", /joist/i.test(all) && /beam/i.test(all) && !/ledger/i.test(all), all.slice(0, 300));
const scene = deckScene(pkg.structure);
const sceneOut = deckScene(buildStructure(base));
check("the 3D scene is built: the same footprint, boxes for the frame, the boards and the hardware", scene.boxes.length > 100 && scene.widthFt === sceneOut.widthFt && scene.depthFt === sceneOut.depthFt && scene.widthFt === 16 && scene.depthFt === 12, [scene.boxes.length, scene.widthFt, scene.depthFt]);
const framed = scene.boxes.filter((_, i) => { const tag = scene.legend[scene.tags[i]]; return !!tag && /^(joist|beam|rim|blocking|decking|joist hanger|hurricane tie|post|post base|post cap)$/.test(tag.role); });
check("…every frame, board and connector box of it inside the deck's own footprint (feet)", framed.length > 60 && framed.every((b) => b[1] - b[4] / 2 > -0.2 && b[1] + b[4] / 2 < scene.widthFt + 0.2 && b[2] - b[5] / 2 > -0.2 && b[2] + b[5] / 2 < scene.depthFt + 0.2), framed.filter((b) => !(b[1] - b[4] / 2 > -0.2 && b[1] + b[4] / 2 < scene.widthFt + 0.2 && b[2] - b[5] / 2 > -0.2 && b[2] + b[5] / 2 < scene.depthFt + 0.2)).slice(0, 4));
const ties = scene.boxes.filter((_, i) => scene.legend[scene.tags[i]]?.role === "hurricane tie");
check("…a tie where each joist crosses a beam: under the beams' two lines, out from the house", ties.length === turned.tieAt.length && ties.length > 0 && new Set(ties.map((b) => Math.round(b[1] * 2) / 2)).size === 2, [ties.length, turned.tieAt.length]);

console.log("── with more on it");
const tall = buildDeckFrame(make({ heightIn: 96 }));
check("a tall deck: knee braces at the corner posts, leaning along the beams and across them", tall.sticks.filter((st) => st.role === "brace").length >= 4 && tall.sticks.filter((st) => st.role === "brace").some((st) => st.lean?.axis === "x") && tall.sticks.filter((st) => st.role === "brace").some((st) => st.lean?.axis === "y"));
const wide = buildDeckFrame(make({ shape: { kind: "rect", widthFt: 40, depthFt: 12 } }));
check("a 40-ft deck: middle beams carry the joists, every one out from the house", wide.beams.filter((b) => b.role === "middle").length >= 1 && wide.sticks.filter((st) => st.role === "beam").every((b) => b.sy > b.sx) && inside(wide, 40 * 12, D) && !wide.flags.joistBeyondTable, wide.beams.map((b) => [b.role, b.y]));
const low = buildDeckFrame(make({ heightIn: 12 }));
check("a deck too low for a beam under its joists: flush beams, the joists hung on them", low.turned === true && low.beamStyle === "flush" && low.hardware.hangers > 0 && inside(low, W, D));
const tub = buildDeckFrame(make({ spa: { ...base.spa, on: true, widthFt: 7, depthFt: 7, align: "right" } }));
// (The two outside joists are doubled on every deck: the tub's own sisters are the ones between them. The tub stands
// by the front edge, 6 in. in: 4 ft 6 in. to 11 ft 6 in. out from the house — a joist's own line here.)
const sisters = tub.joists.filter((j) => j.sister && j.x > 12 && j.x < D - 12);
const plainSisters = turned.joists.filter((j) => j.sister && j.x > 12 && j.x < D - 12);
check("a hot tub's joists are doubled where the tub stands on the plan (its place out from the house)", plainSisters.length === 0 && sisters.length >= 4 && sisters.every((j) => j.x > 54 - 2 && j.x < 138 + 4), sisters.map((j) => j.x));
const roofed = buildStructure(make({ structure: "covered-deck" }));
check("under a roof: the roof's posts get their footings where they stand", !!roofed.frame?.turned && !!roofed.roof && roofed.roof.posts.length > 0 && roofed.roof.posts.every((rp) => roofed.frame!.posts.some((p) => p.roof && near(p.x, rp.x, 1) && near(p.y, rp.y, 1))), roofed.roof?.posts.map((p) => [p.x, p.y]));
const stairs = buildStructure(make({ rail: { ...base.rail, type: "treated" }, stairs: [{ ...base.stairs[0], id: "s1", side: "front", atFt: 8, widthFt: 4, level: "upper", wrap: false, wrapSides: 1, landing: "pad", handrail: "auto", landings: [] }] }));
const failsOf = (st: ReturnType<typeof buildStructure>) => deckChecks(st).filter((c) => c.level === "fail").map((c) => c.id).sort();
const stairsOut = buildStructure(normalizeDeckDesign({ ...stairs.design, framing: { ...stairs.design.framing, joistsRun: "out" } }));
check("stairs and rails stand on the plan's own edges: the same as with the joists out from the house", stairs.frame?.turned === true && stairs.stairs.length === 1 && stairsOut.stairs.length === 1 && stairs.rails.totalLf > 20 && stairs.rails.totalLf === stairsOut.rails.totalLf && stairs.rails.posts === stairsOut.rails.posts && JSON.stringify(failsOf(stairs)) === JSON.stringify(failsOf(stairsOut)), { lf: [stairs.rails.totalLf, stairsOut.rails.totalLf], fails: [failsOf(stairs), failsOf(stairsOut)] });

console.log("── the studio's line about the other way");
const outPkg = priceDeck(base);
const say = compareJoistsRun(base, outPkg);
check("on the default deck it offers joists along the house, with what the engine builds that way", say.can && say.now?.run === "out" && say.other?.run === "along" && say.other.joistSize === turned.joistSize && say.other.beams === 2 && say.other.posts === 6 && near(say.other.subtotal, pkg.subtotal, 0.5), say);
check("…in words: the joists, their length, the beams, the posts, the price", /^Along the house instead: 2x10 joists up to 15'-6" long on 2 beams \(4x8\) and 6 posts — about \$[\d,]+ more\.$/.test(say.hint), say.hint);
const back = compareJoistsRun(plain, pkg);
check("on the turned deck it offers the way back, for less", back.now?.run === "along" && back.other?.run === "out" && /^Out from the house instead: 2x8 joists up to [\d'"-]+ long on 1 beam \(4x10\) and 3 posts — about \$[\d,]+ less\.$/.test(back.hint), back.hint);
check("the two lines are the same two decks", near(say.other!.subtotal, back.now!.subtotal, 0.5) && near(back.other!.subtotal, say.now!.subtotal, 0.5) && joistsRunWords(back.now!) === joistsRunWords(say.other!));
const el = compareJoistsRun(once[0][1], priceDeck(once[0][1]));
check("on an L it offers the way back as on any deck", el.can && el.now?.run === "along" && el.other?.run === "out" && /^Out from the house instead: /.test(el.hint), el.hint);
const no = compareJoistsRun(slab, priceDeck(slab));
check("where there is no deck frame it offers nothing and says why", !no.can && no.other === null && /no deck frame/.test(no.hint), no.hint);

console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);
