// A LONG DECK OR PATH (2026-12-09 — a contractor: "I am trying to build a 5 ft wide, 65 ft long path. No matter which
// way I line up the joists I cannot get to the 65 in length." The deck's size stopped at 60 ft along the house and
// 40 ft out, and a bigger number was cut back without a word). design DECK_LIMITS is 120 ft each way now, and the
// frame's cap on middle beams grows with the joists' run (lib/deck/frame maxMiddleBeams). Checked here:
//   · the size holds as typed up to 120 ft each way and 4,800 sq ft in all; past that it is cut, and where it is
//     known which side was changed, that side is the one held;
//   · the 5 x 65 path is framed, boarded, checked, priced and drawn — joists either way, on the house or away from it,
//     raised or low — with no failing check;
//   · nothing is ordered longer than a yard stocks: no joist, beam, rim or board over 20 ft;
//   · a long run of joists gets the middle beams it needs (it stood on 6 at most before: 20-ft spans);
//   · a deck of the old sizes is framed as it always was: 4 middle beams at most on a run up to 40 ft.
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/deck-long-path.check.ts
import { DECK_LIMITS, deckSideMaxFt, defaultDeckDesign, normalizeDeckDesign, type DeckDesign } from "../../../src/lib/deck/design";
import { applyDeckPatch } from "../../../src/lib/deck/checks";
import { parseDeckScene, SCENE_MAX_BOXES } from "../../../src/lib/deck/scene";
import { buildStructure } from "../../../src/lib/deck/structure";
import { deckSurface } from "../../../src/lib/deck/surface";
import { deckChecks } from "../../../src/lib/deck/checks";
import { priceDeck } from "../../../src/lib/deck/pricing";
import { deckScene } from "../../../src/lib/deck/scene";
import { materialList } from "../../../src/lib/deck/materialList";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${JSON.stringify(detail)}`}`);
};
const base = defaultDeckDesign({ state: "WA" });
const make = (w: number, d: number, over: Record<string, unknown> = {}, framing: Record<string, unknown> = {}): DeckDesign =>
  normalizeDeckDesign({ ...base, shape: { kind: "rect", widthFt: w, depthFt: d }, ...over, framing: { ...base.framing, ...framing } });

/** What one deck comes to: its failing checks, its longest pieces (ft), its beams along the joists' run. */
function built(d: DeckDesign) {
  const s = buildStructure(d);
  const f = s.frame!;
  const sticks = f.sticks.filter((x) => x.role !== "brace");
  const longest = (role: string) => Math.max(0, ...sticks.filter((x) => x.role === role).map((x) => (x.yaw !== undefined ? x.sx : Math.max(x.sx, x.sy)))) / 12;
  const sf = deckSurface(f);
  const price = priceDeck(d);
  const scene = deckScene(s);
  return {
    fails: deckChecks(s).filter((c) => c.level === "fail").map((c) => c.id),
    joistFt: longest("joist"),
    beamFt: longest("beam"),
    rimFt: longest("rim"),
    boardFt: Math.max(0, ...sf.pieces.map((p) => Math.max(p.sx, p.sy))) / 12,
    beams: f.beams.length,
    turned: !!f.turned,
    subtotal: price.subtotal,
    boxes: scene.boxes.length,
    list: materialList(price).groups.length,
  };
}
const STOCK = 20.05;

console.log("── the size holds as typed");
check("the limit is 120 ft each way, 4 ft at the least, 4,800 sq ft in all", DECK_LIMITS.widthFt.max === 120 && DECK_LIMITS.depthFt.max === 120 && DECK_LIMITS.widthFt.min === 4 && DECK_LIMITS.depthFt.min === 4 && DECK_LIMITS.areaSqFt.max === 4800, DECK_LIMITS);
const path = make(65, 5);
check("65 ft along the house by 5 ft out is kept", path.shape.widthFt === 65 && path.shape.depthFt === 5, path.shape);
const out = make(5, 65);
check("5 ft along the house by 65 ft out is kept", out.shape.widthFt === 5 && out.shape.depthFt === 65, out.shape);
const over = make(130, 3);
check("past the limit a side is cut to 120, and under it brought up to 4", over.shape.widthFt === 120 && over.shape.depthFt === 4, over.shape);
check("a side may be 120 ft while the other is 40 or less; past that, what 4,800 sq ft leaves, to the half foot", deckSideMaxFt("width", 40) === 120 && deckSideMaxFt("depth", 5) === 120 && deckSideMaxFt("width", 60) === 80 && deckSideMaxFt("depth", 65) === 73.5 && deckSideMaxFt("depth", 120) === 40);
const big = make(120, 120);
check("120 x 120 is brought inside 4,800 sq ft: the depth gives way", big.shape.widthFt === 120 && big.shape.depthFt === 40, big.shape);
const deep = make(30, 100);
const widened = normalizeDeckDesign(applyDeckPatch(deep, { shape: { ...deep.shape, widthFt: 70 } }));
check("made wider past the area, the width is the side held — the depth stays as it was", deep.shape.depthFt === 100 && widened.shape.depthFt === 100 && widened.shape.widthFt === 48, widened.shape);
const old = make(60, 40);
check("the largest deck of before (60 x 40) is as it was", old.shape.widthFt === 60 && old.shape.depthFt === 40);

console.log("── the 5 x 65 path, every way it can be asked for");
const WAYS: Array<[string, number, number, Record<string, unknown>, Record<string, unknown>]> = [
  ["65 along the house, joists out, on the house", 65, 5, {}, {}],
  ["65 along the house, joists along, on the house", 65, 5, {}, { joistsRun: "along" }],
  ["65 along the house, joists out, away from the house", 65, 5, { placement: "detached" }, {}],
  ["65 along the house, joists along, away from the house", 65, 5, { placement: "detached" }, { joistsRun: "along" }],
  ["65 along the house, joists along, a foot off the ground", 65, 5, { placement: "detached", heightIn: 12 }, { joistsRun: "along" }],
  ["65 out from the house, joists out, on the house", 5, 65, {}, {}],
  ["65 out from the house, joists along, on the house", 5, 65, {}, { joistsRun: "along" }],
  ["65 out from the house, joists out, away from the house", 5, 65, { placement: "detached" }, {}],
  ["65 out from the house, joists out, a foot off the ground", 5, 65, { placement: "detached", heightIn: 12 }, {}],
];
for (const [name, w, d, o, fr] of WAYS) {
  const b = built(make(w, d, o, fr));
  check(`${name}: no failing check`, b.fails.length === 0, b.fails);
  check(`${name}: nothing longer than a 20-ft stick or board`, b.joistFt <= STOCK && b.beamFt <= STOCK && b.rimFt <= STOCK && b.boardFt <= STOCK, { joist: b.joistFt, beam: b.beamFt, rim: b.rimFt, board: b.boardFt });
  check(`${name}: priced, listed and drawn`, b.subtotal > 0 && b.list > 0 && b.boxes > 0, { subtotal: b.subtotal, list: b.list, boxes: b.boxes });
}
const longWay = built(make(65, 5, { placement: "detached" }, { joistsRun: "along" }));
check("joists the long way: they are turned, and stand on beams across the path", longWay.turned && longWay.beams >= 5 && longWay.beamFt <= 5.01, longWay);
const sameOtherWay = built(make(5, 65, { placement: "detached" }, {}));
check("the same path drawn out from the house, joists out, is the same frame: as many beams, as long", !sameOtherWay.turned && sameOtherWay.beams === longWay.beams && Math.abs(sameOtherWay.beamFt - longWay.beamFt) < 0.01, { a: longWay.beams, b: sameOtherWay.beams });

console.log("── a long run of joists gets the beams it needs");
for (const [w, d, fr] of [[100, 12, { joistsRun: "along" }], [12, 100, {}], [120, 4, { joistsRun: "along" }], [4, 120, {}], [40, 120, {}], [120, 40, { joistsRun: "along" }]] as Array<[number, number, Record<string, unknown>]>) {
  for (const placement of ["attached", "detached"] as const) {
    const b = built(make(w, d, { placement }, fr));
    check(`${w} x ${d}, joists ${fr.joistsRun === "along" ? "along" : "out"}, ${placement}: no failing check, nothing over 20 ft, more than 6 beams`, b.fails.length === 0 && b.joistFt <= STOCK && b.beamFt <= STOCK && b.boardFt <= STOCK && b.beams > 6, { fails: b.fails, beams: b.beams, joist: b.joistFt });
  }
}

console.log("── a deck of the old sizes is framed as before");
for (const [w, d, o, fr] of [[60, 40, {}, {}], [60, 40, { placement: "detached" }, {}], [40, 40, { placement: "detached" }, { joistsRun: "along" }], [16, 12, {}, {}], [30, 16, {}, {}]] as Array<[number, number, Record<string, unknown>, Record<string, unknown>]>) {
  const b = built(make(w, d, o, fr));
  check(`${w} x ${d}${fr.joistsRun ? ", joists along" : ""}${o.placement ? ", away from the house" : ""}: 6 beams at most (two ends and 4 between), no failing check`, b.beams <= 6 && b.fails.length === 0, { beams: b.beams, fails: b.fails });
}

console.log("── the 3D picture holds the heaviest deck whole");
{
  const b0 = base as unknown as { rail: object; lower: object };
  const heavy = make(120, 40, { heightIn: 120, lower: { ...b0.lower, on: true, place: "under", heightIn: 18 }, rail: { ...b0.rail, type: "treated", infill: "balusters" } }, { spacingIn: 12 });
  const scene = deckScene(buildStructure(heavy));
  const back = parseDeckScene(JSON.parse(JSON.stringify(scene)));
  check("120 x 40, two floors, joists at 12 in., a baluster rail: under the picture's cap, and it reads back whole", scene.boxes.length < SCENE_MAX_BOXES && !!back && back.boxes.length === scene.boxes.length && back.handles.length === scene.handles.length, { boxes: scene.boxes.length, cap: SCENE_MAX_BOXES });
}

console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);
