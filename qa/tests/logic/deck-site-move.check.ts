// The deck moved by hand on the site plan (lib/deck/sitePlan — 2026-11-18, a contractor: "is there a way to be able
// to move the deck location on the site map"): a shift and a turn kept with the plan; the distances, the side it faces
// and the checks follow it; an attached deck let go near a wall lies flush against it, a turned county footprint
// included; nothing changes for a deck nobody moved.
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/deck-site-move.check.ts
import { defaultDeckDesign, normalizeDeckDesign, type DeckDesign } from "../../../src/lib/deck/design";
import { buildStructure } from "../../../src/lib/deck/structure";
import { defaultSitePlan, deckMoveWords, normalizeDeckMove, normalizeSitePlan, deckOffWall, siteLayout, snapDeck, turnLot, type SitePlan, type XY } from "../../../src/lib/deck/sitePlan";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && detail !== "" ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
};
const near = (a: number, b: number, tol = 0.11) => Math.abs(a - b) <= tol;
const design = (over: Record<string, unknown>): DeckDesign => normalizeDeckDesign({ ...defaultDeckDesign({ state: "TX", frostIn: 12 }), ...over });

// The same deck as the permit set's own check: 16 × 12 ft on a 32-ft back wall, 6 ft in from the right corner.
const s = buildStructure(design({ shape: { kind: "rect", widthFt: 16, depthFt: 12 }, placement: "attached", house: { storeys: 1, roof: "hip", leftFt: 6, rightFt: 10, jogs: [], siding: "cream", roofColour: "charcoal" } }));
const plan: SitePlan = { ...defaultSitePlan(s, "1840 Meadow Glen Dr, Allen, TX"), lot: { kind: "typed", widthFt: 70, depthFt: 120 }, house: { widthFt: "auto", depthFt: 30, frontFt: 25, leftFt: 19, footprint: null } };

console.log("── nobody moved it");
const L = siteLayout(plan, s);
check("a new plan has no move", plan.deckMove === null && defaultSitePlan(s, null).deckMove === null);
check("the deck where the wall puts it, as before: x 29–45, y 55–67", near(L.deckBox.x0, 29) && near(L.deckBox.x1, 45) && near(L.deckBox.y0, 55) && near(L.deckBox.y1, 67), L.deckBox);
check("…facing the back, not moved, its ledger on the back wall", L.deckSide === "rear" && !L.moved && !!L.ledger && near(L.ledger[0][1], 55) && near(L.ledger[1][1], 55));
check("…and no new warning", !L.checks.some((c) => c.id === "site-off-wall" || c.id === "site-on-house"), L.checks);

console.log("── moved along the wall");
const along = siteLayout({ ...plan, deckMove: { xFt: -10, yFt: 0, turnDeg: 0 } }, s);
check("10 ft to the left: x 19–35", near(along.deckBox.x0, 19) && near(along.deckBox.x1, 35) && near(along.deckBox.y0, 55), along.deckBox);
const dist = (lay: ReturnType<typeof siteLayout>, side: string) => lay.distances.find((d) => d.side === side)?.ft ?? NaN;
check("the distances follow: 19 ft to the left line (was 29), 35 to the right (was 25), 53 to the back", near(dist(along, "left"), 19) && near(dist(along, "right"), 35) && near(dist(along, "rear"), 53), [dist(along, "left"), dist(along, "right"), dist(along, "rear")]);
check("…still against the house: no warning", !along.checks.some((c) => c.id === "site-off-wall"));
const tight = siteLayout({ ...plan, setbackSideFt: 20, deckMove: { xFt: -10, yFt: 0, turnDeg: 0 } }, s);
check("a 20-ft side setback is now missed on the left", tight.checks.some((c) => c.id === "site-left" && c.level === "warn"));

console.log("── moved off the wall, and onto the house");
const off = siteLayout({ ...plan, deckMove: { xFt: 0, yFt: 8, turnDeg: 0 } }, s);
check("8 ft out into the yard: an attached deck is warned it no longer touches the wall", off.checks.some((c) => c.id === "site-off-wall" && /8 ft from the wall/.test(c.text)), off.checks);
const onHouse = siteLayout({ ...plan, deckMove: { xFt: 0, yFt: -20, turnDeg: 0 } }, s);
check("dragged onto the house: said so", onHouse.checks.some((c) => c.id === "site-on-house"), onHouse.checks);
const freeS = buildStructure(design({ shape: { kind: "rect", widthFt: 16, depthFt: 12 }, placement: "detached" }));
const freePlan = { ...defaultSitePlan(freeS, null), deckMove: { xFt: 0, yFt: 25, turnDeg: 0 } };
check("a deck that stands on its own may stand anywhere: no wall warning", !siteLayout(freePlan, freeS).checks.some((c) => c.id === "site-off-wall"));
check("…and is never laid against a wall", snapDeck(freePlan, freeS, freePlan.deckMove, "nearest") === null && snapDeck(freePlan, freeS, freePlan.deckMove, "drop") === null);

console.log("── let go near the wall");
const back = snapDeck(plan, s, { xFt: 4, yFt: 3, turnDeg: 0 }, "drop");
check("let go 3 ft out: laid back against the wall, kept 4 ft along", !!back && near(back.xFt, 4) && near(back.yFt, 0) && back.turnDeg === 0, back);
const tilted = snapDeck(plan, s, { xFt: 0, yFt: 2, turnDeg: 12 }, "drop");
check("let go turned 12°, 2 ft out: straightened and flush", !!tilted && tilted.turnDeg === 0 && near(siteLayout({ ...plan, deckMove: normalizeDeckMove(tilted) }, s).deckBox.y0, 55), tilted);
check("let go 30 ft out: left where it was put", snapDeck(plan, s, { xFt: 0, yFt: 30, turnDeg: 0 }, "drop") === null);
check("let go turned 80°: left as it was put", snapDeck(plan, s, { xFt: 0, yFt: 2, turnDeg: 80 }, "drop") === null);
const home = snapDeck(plan, s, { xFt: 0, yFt: 1, turnDeg: 0 }, "drop");
check("let go just where it started: back where the wall puts it (no move kept)", !!home && normalizeDeckMove(home) === null, home);

console.log("── round to the right wall");
const right = snapDeck(plan, s, { xFt: 22, yFt: -18, turnDeg: 90 }, "nearest");
const R = siteLayout({ ...plan, deckMove: normalizeDeckMove(right) }, s);
check("turned 90° near the right wall: laid on it", !!right && right.turnDeg === 90 && R.deckSide === "right" && !!R.ledger && near(R.ledger[0][0], 51) && near(R.ledger[1][0], 51), [right, R.ledger]);
check("…facing right: the right, back and front lines measured, the left line not", R.distances.some((d) => d.side === "right") && !R.distances.some((d) => d.side === "left"), R.distances.map((d) => d.side));
check("…12 ft deep off the wall: 7 ft to the right line", near(dist(R, "right"), 7), dist(R, "right"));
check("…against the house: no warning", !R.checks.some((c) => c.id === "site-off-wall"));

console.log("── a county footprint turned 15° off the street");
// The same 32 × 30 house, turned 15° counter-clockwise about its middle (35, 40).
const turn15 = (p: XY): XY => {
  const a = (15 * Math.PI) / 180;
  const x = p[0] - 35;
  const y = p[1] - 40;
  return [Math.round((35 + x * Math.cos(a) - y * Math.sin(a)) * 10) / 10, Math.round((40 + x * Math.sin(a) + y * Math.cos(a)) * 10) / 10];
};
const fp: XY[] = ([[19, 25], [51, 25], [51, 55], [19, 55]] as XY[]).map(turn15);
const turned: SitePlan = { ...plan, house: { ...plan.house, footprint: fp } };
const T0 = siteLayout(turned, s);
check("unmoved, the deck lands on the box round the house, not on its wall — and is warned", T0.checks.some((c) => c.id === "site-off-wall"), [T0.ledger, T0.checks.map((c) => c.id)]);
const snapped = snapDeck(turned, s, null, "nearest");
const T1 = siteLayout({ ...turned, deckMove: normalizeDeckMove(snapped) }, s);
// The back wall runs from the turned (51, 55) to the turned (19, 55).
const A = turn15([51, 55]);
const B = turn15([19, 55]);
const onBack = (p: XY) => Math.abs((B[0] - A[0]) * (p[1] - A[1]) - (B[1] - A[1]) * (p[0] - A[0])) / Math.hypot(B[0] - A[0], B[1] - A[1]);
check("“Against the nearest wall”: turned 15° counter-clockwise with the house", !!snapped && near(snapped.turnDeg, -15, 0.2), snapped);
check("…its ledger on the house's back wall, end to end", !!T1.ledger && onBack(T1.ledger[0]) < 0.2 && onBack(T1.ledger[1]) < 0.2, T1.ledger);
check("…and the warning gone", !T1.checks.some((c) => c.id === "site-off-wall"), T1.checks);
check("…the deck still 16 × 12 ft, whatever the turn", T1.deckWords === "16 × 12 ft" && T0.deckWords === "16 × 12 ft", T1.deckWords);
check("…still facing the back", T1.deckSide === "rear");
const BOX: XY[] = [[19, 25], [51, 25], [51, 55], [19, 55]];
check("the ledger's own test: flush on the wall; 8 ft out is not, and says 8", deckOffWall([[29, 55], [45, 55]], BOX).flush && !deckOffWall([[29, 63], [45, 63]], BOX).flush && deckOffWall([[29, 63], [45, 63]], BOX).ft === 8);
check("…a deck running 6 ft past the house's corner is still flush", deckOffWall([[41, 55], [57, 55]], BOX).flush);
check("…one touching the house only at a corner, at an angle, is not", !deckOffWall([[51, 55], [62, 61]], BOX).flush);

console.log("── kept with the plan");
const kept = normalizeSitePlan(JSON.parse(JSON.stringify({ ...plan, deckMove: { xFt: -10.04, yFt: 3.27, turnDeg: 375 } })), plan);
check("a move reads back to a tenth of a foot; 375° reads as 15°", !!kept.deckMove && kept.deckMove.xFt === -10 && kept.deckMove.yFt === 3.3 && kept.deckMove.turnDeg === 15, kept.deckMove);
check("junk, or no move at all, reads as none", normalizeDeckMove({ xFt: "x", yFt: 2 }) === null && normalizeDeckMove(null) === null && normalizeDeckMove({ xFt: 0, yFt: 0, turnDeg: 360 }) === null);
check("a plan stored before moving existed reads as not moved", normalizeSitePlan({ ...plan, deckMove: undefined }, plan).deckMove === null);
check("held to the lot's own limits", normalizeDeckMove({ xFt: 99999, yFt: -99999, turnDeg: 190 })?.xFt === 2000 && normalizeDeckMove({ xFt: 99999, yFt: -99999, turnDeg: 190 })?.turnDeg === -170);
const parcel: SitePlan = { ...plan, lot: { kind: "parcel", ring: [[0, 0], [70, 0], [70, 120], [0, 120]], source: "test", apn: null, areaSqFt: 8400 }, deckMove: { xFt: 5, yFt: 0, turnDeg: 0 } };
check("turning the lot starts the deck over on its wall", turnLot(parcel).deckMove === null);

console.log("── in words");
check("a move said plainly", deckMoveWords({ xFt: 12.4, yFt: -4, turnDeg: -15 }) === "moved 12 ft right and 4 ft toward the street, turned 15° counter-clockwise", deckMoveWords({ xFt: 12.4, yFt: -4, turnDeg: -15 }));
check("…and no move", deckMoveWords(null) === "where the wall puts it" && deckMoveWords({ xFt: 0.2, yFt: 0, turnDeg: 0 }) === "moved less than a foot");

console.log(bad ? `\n${bad} FAILED` : "\nall green");
process.exit(bad ? 1 : 0);
