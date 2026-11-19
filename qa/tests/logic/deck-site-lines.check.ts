// The house and the property lines moved by hand on the site plan (lib/deck/sitePlan — owner, 2026-11-19: "make the
// existing house on the site map movable as well … and boundary lines, if somebody knows exact boundary lines, so they
// can adjust it"): the house shifted with its deck, the lot's corners dragged, added and taken away, a line's length
// typed from the survey, what the sheet then says, and what is kept.
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/deck-site-lines.check.ts
import { defaultDeckDesign, normalizeDeckDesign, type DeckDesign } from "../../../src/lib/deck/design";
import { buildStructure } from "../../../src/lib/deck/structure";
import {
  addLotCorner, defaultSitePlan, lotRingOf, lotWords, moveHouse, moveLotCorner, normalizeSitePlan, polygonArea, removeLotCorner, setLotLineFt, siteLayout, withLotRing,
  type SitePlan, type XY,
} from "../../../src/lib/deck/sitePlan";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && detail !== "" ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
};
const near = (a: number, b: number, tol = 0.11) => Math.abs(a - b) <= tol;
const design = (over: Record<string, unknown>): DeckDesign => normalizeDeckDesign({ ...defaultDeckDesign({ state: "TX", frostIn: 12 }), ...over });

// The permit set's own example: a 60 × 130 lot, a 32-ft house 19 ft from the left line and 25 from the street, the
// 16 × 12 deck on its back (the owner's picture is the same lot).
const s = buildStructure(design({ shape: { kind: "rect", widthFt: 16, depthFt: 12 }, placement: "attached", house: { storeys: 1, roof: "hip", leftFt: 6, rightFt: 10, jogs: [], siding: "cream", roofColour: "charcoal" } }));
const plan: SitePlan = { ...defaultSitePlan(s, "1840 Meadow Glen Dr, Allen, TX"), lot: { kind: "typed", widthFt: 60, depthFt: 130 }, house: { widthFt: "auto", depthFt: 30, frontFt: 25, leftFt: 14, footprint: null } };
const L = siteLayout(plan, s);
const dist = (lay: ReturnType<typeof siteLayout>, side: string) => lay.distances.find((d) => d.side === side)?.ft ?? NaN;

console.log("── the house moved");
const moved = moveHouse(plan, 6, 10);
const M = siteLayout(moved, s);
check("a typed house moves by its setbacks: 20 ft from the left line, 35 from the street", moved.house.leftFt === 20 && moved.house.frontFt === 35 && moved.house.footprint === null, moved.house);
check("…the deck goes with it: 6 ft right, 10 ft back", near(M.deckBox.x0 - L.deckBox.x0, 6) && near(M.deckBox.y0 - L.deckBox.y0, 10), [L.deckBox, M.deckBox]);
check("…and the distances follow: 6 ft more to the left line, 6 less to the right, 10 less to the back", near(dist(M, "left") - dist(L, "left"), 6) && near(dist(L, "right") - dist(M, "right"), 6) && near(dist(L, "rear") - dist(M, "rear"), 10), [dist(L, "left"), dist(M, "left")]);
check("…and the house to the street line", near(M.houseFrontFt, 35));
check("the street line is as far as a typed house can go: never past it", moveHouse(plan, -50, -50).house.leftFt === 0 && moveHouse(plan, -50, -50).house.frontFt === 0);
const out = siteLayout(moveHouse(plan, 30, 0), s);
check("dragged across the right line: said so", out.checks.some((c) => c.id === "site-house-outside"), out.checks.map((c) => c.id));
check("…not while it stands inside", !L.checks.some((c) => c.id === "site-house-outside") && !M.checks.some((c) => c.id === "site-house-outside"));
const fp: XY[] = [[14, 25], [46, 25], [46, 55], [14, 55]];
const withFp: SitePlan = { ...plan, house: { ...plan.house, footprint: fp } };
const fpMoved = moveHouse(withFp, -4, 2.5);
check("a county footprint moves whole, every corner by the same", JSON.stringify(fpMoved.house.footprint) === JSON.stringify([[10, 27.5], [42, 27.5], [42, 57.5], [10, 57.5]]), fpMoved.house.footprint);
check("…its setbacks read again from where it now stands", fpMoved.house.leftFt === 10 && fpMoved.house.frontFt === 27.5);
check("…the deck with it", near(siteLayout(fpMoved, s).deckBox.x0 - siteLayout(withFp, s).deckBox.x0, -4));

console.log("── the property lines");
const rect = lotRingOf(plan);
check("a typed lot is its rectangle, counter-clockwise from the street corner", JSON.stringify(rect) === JSON.stringify([[0, 0], [60, 0], [60, 130], [0, 130]]));
check("a stored outline drawn clockwise is read counter-clockwise", polygonArea(lotRingOf({ ...plan, lot: { kind: "parcel", ring: [[0, 0], [0, 130], [60, 130], [60, 0]], source: "test", apn: null, areaSqFt: 7800 } })) > 0);
const wider = withLotRing(plan, moveLotCorner(rect, 2, 10, 0));
check("the back-right corner dragged 10 ft right: a lot of its own, 8,450 sq ft", wider.lot.kind === "parcel" && wider.lot.areaSqFt === 8450 && wider.lot.byHand === true && wider.lot.source === "measured", wider.lot);
const W = siteLayout(wider, s);
check("…the right line slants and the deck's distance to it grows", W.lotEdges.length === 4 && dist(W, "right") > dist(L, "right"), [dist(L, "right"), dist(W, "right")]);
check("…the house and the deck stay where they are", near(W.deckBox.x0, L.deckBox.x0) && near(W.houseBox.x0, L.houseBox.x0));
const exact = setLotLineFt(rect, 0, 62.5)!;
check("the street line typed 62.5 ft: its far corner moves along it", JSON.stringify(exact) === JSON.stringify([[0, 0], [62.5, 0], [60, 130], [0, 130]]), exact);
check("…the right line follows (from 62.5 to 60 at the back)", near(Math.hypot(exact[2][0] - exact[1][0], exact[2][1] - exact[1][1]), Math.hypot(2.5, 130), 0.01));
const back = setLotLineFt(rect, 3, 125)!;
check("the closing line (left, back to the street corner) typed 125 ft: the street corner moves up the line", JSON.stringify(back[0]) === JSON.stringify([0, 5]), back);
check("a length under a foot, or a line with no length, is refused", setLotLineFt(rect, 0, 0.5) === null && setLotLineFt([[0, 0], [0, 0], [5, 5]], 0, 10) === null);
const five = addLotCorner(rect, 2, [30, 140]);
check("a corner added on the back line: five corners, in order", five.length === 5 && JSON.stringify(five[3]) === JSON.stringify([30, 140]) && JSON.stringify(five[4]) === JSON.stringify([0, 130]), five);
check("…taken away again: the rectangle", JSON.stringify(removeLotCorner(five, 3)) === JSON.stringify(rect));
check("a lot keeps at least three corners", removeLotCorner([[0, 0], [10, 0], [0, 10]], 1) === null);
check("a corner stays inside what the plan can keep (±4,900 ft)", JSON.stringify(moveLotCorner(rect, 1, 99999, -99999)[1]) === JSON.stringify([4900, -4900]));

console.log("── what the sheet says");
const county: SitePlan = { ...plan, lot: { kind: "parcel", ring: rect, source: "reportall", apn: "R-12345", areaSqFt: 7800 } };
check("the county's lines, untouched", lotWords(county.lot).note === "Property lines from the county's parcel map (parcel R-12345) — not a boundary survey; distances are approximate.", lotWords(county.lot).note);
const adjusted = withLotRing(county, moveLotCorner(rect, 2, 2, 0));
check("adjusted by hand: the record kept, and said so", adjusted.lot.kind === "parcel" && adjusted.lot.source === "reportall" && adjusted.lot.apn === "R-12345" && /adjusted by the contractor/.test(lotWords(adjusted.lot).note) && /adjusted by you/.test(lotWords(adjusted.lot).panel), lotWords(adjusted.lot));
check("drawn from the typed lot: the contractor's", /^Lot as drawn by the contractor/.test(lotWords(wider.lot).note) && /as drawn by the contractor/.test(lotWords(wider.lot).sheet));
check("a typed lot as before", lotWords(plan.lot).sheet === "60 ft × 130 ft, as measured");

console.log("── kept with the plan");
const kept = normalizeSitePlan(JSON.parse(JSON.stringify(adjusted)), plan);
const adjustedArea = adjusted.lot.kind === "parcel" ? adjusted.lot.areaSqFt : -1;
check("an adjusted lot reads back adjusted, its area from its own corners", kept.lot.kind === "parcel" && kept.lot.byHand === true && kept.lot.areaSqFt === adjustedArea, kept.lot);
check("a record read from the county reads back untouched", (() => { const k = normalizeSitePlan(JSON.parse(JSON.stringify(county)), plan).lot; return k.kind === "parcel" && !k.byHand; })());
check("the moved house reads back", normalizeSitePlan(JSON.parse(JSON.stringify(fpMoved)), plan).house.footprint?.[0][0] === 10);

console.log(bad ? `\n${bad} FAILED` : "\nall green");
process.exit(bad ? 1 : 0);
