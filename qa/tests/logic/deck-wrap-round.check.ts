// Round the house's corner (2026-11-21, lib/deck/house wrapRound — owner, of a 25½-ft deck on a 24-ft locked house:
// "when the wall is locked and the deck can go over the wall's end, make me the option if I can go on the side of the
// wall, kind of walk around the house — make it smart"). The deck's end at a corner of the house turns it and runs back
// along the house's side: a walkway's width past the corner the first time, never past the house's depth; a knob in
// the 3D and a handle and buttons on the map, wherever the deck reaches a corner. Pure.
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/deck-wrap-round.check.ts
import { DECK_LIMITS, defaultDeckDesign, normalizeDeckDesign, shapeOutline, type DeckDesign } from "@/lib/deck/design";
import { applyDeckPatch } from "@/lib/deck/checks";
import { HOUSE_BODY_FT, WRAP_WALK_FT, deckPast, setDeckPast, wallParts, wrapMaxFt, wrapRound } from "@/lib/deck/house";
import { buildStructure } from "@/lib/deck/structure";
import { deckScene } from "@/lib/deck/scene";

let bad = 0;
const check = (name: string, ok: boolean, info: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || info === "" ? "" : `  — ${typeof info === "string" ? info : JSON.stringify(info)}`}`);
};
const L = { minWidthFt: DECK_LIMITS.widthFt.min, maxWidthFt: DECK_LIMITS.widthFt.max };
const d0 = defaultDeckDesign({ state: "WA" });
const lay = (d: DeckDesign, r: { house: DeckDesign["house"]; shape: DeckDesign["shape"] } | null) => (r ? applyDeckPatch(d, { house: r.house, shape: r.shape }) : d);
const houseEnds = (d: DeckDesign) => { const p = wallParts(d.house, d.shape); return [Math.min(...p.map((q) => q.x0)), Math.max(...p.map((q) => q.x1))]; };

// The owner's: a 24-ft locked house, the deck run past its right corner by the least the studio runs it (2 ft), a
// treated-wood guard on it.
let owner = normalizeDeckDesign({ ...d0, heightIn: 36, rail: { ...d0.rail, type: "treated" }, shape: { kind: "rect", widthFt: 24, depthFt: 12 }, house: { ...d0.house, leftFt: 0, rightFt: 0, locked: true } });
owner = lay(owner, setDeckPast(owner.house, owner.shape, "right", 2, 0, L));
const ends0 = houseEnds(owner);

console.log("— turning the corner —");
check("the owner's deck: 26 ft, 2 ft past the house's right corner, not round it", owner.shape.widthFt === 26 && deckPast(owner.house).rightFt === 2 && deckPast(owner.house).wrapRightFt === 0, deckPast(owner.house));
const first = wrapRound(owner.house, owner.shape, "right", 8, L)!;
const turned = lay(owner, first);
check("turned 8 ft round the right corner: the strip past the corner is widened to a walkway (4 ft), 8 ft back along the side", deckPast(turned.house).rightFt === WRAP_WALK_FT && deckPast(turned.house).wrapRightFt === 8 && turned.shape.widthFt === 28, { past: deckPast(turned.house), W: turned.shape.widthFt });
check("…and says so", !!first.words && /4 ft past the house's right corner — a walkway's width \(it was 2 ft\) — and 8 ft back along its side/.test(first.words), first.words);
check("the house stays where it stands", JSON.stringify(houseEnds(turned)) === JSON.stringify(ends0) && turned.house.locked === true, { before: ends0, after: houseEnds(turned) });
const ring = shapeOutline(turned.shape).map((p) => [p.x / 12, p.y / 12]);
check("the deck's outline runs back along the house's side: a 4-ft strip, 8 ft behind the house line", JSON.stringify(ring) === JSON.stringify([[0, 0], [24, 0], [24, -8], [28, -8], [28, 12], [0, 12]]), ring);
const farther = lay(turned, wrapRound(turned.house, turned.shape, "right", 14, L));
check("farther round: the walkway keeps its width, the wrap grows", deckPast(farther.house).rightFt === 4 && deckPast(farther.house).wrapRightFt === 14);
const all = lay(turned, wrapRound(turned.house, turned.shape, "right", 99, L));
check("never past the house's side (24 ft deep)", deckPast(all.house).wrapRightFt === HOUSE_BODY_FT && wrapMaxFt({ depthFt: 12 }) === 24);
check("…nor past what a deck can be deep, its own depth and the wrap together", wrapMaxFt({ depthFt: 110 }) === DECK_LIMITS.depthFt.max - 110);
const back = lay(farther, wrapRound(farther.house, farther.shape, "right", 0, L));
check("back to 0: the deck stops at the corner's line again, the walkway stays past it", deckPast(back.house).wrapRightFt === 0 && deckPast(back.house).rightFt === 4);
check("nothing to do: nothing comes back", wrapRound(farther.house, farther.shape, "right", 14, L) === null);
// a narrow strip set by hand (the number boxes) is the builder's own: kept
const narrow = lay(owner, setDeckPast(owner.house, owner.shape, "right", 2, 6, L));
const narrowMore = wrapRound(narrow.house, narrow.shape, "right", 10, L)!;
check("a strip set narrower by hand, already round the corner, keeps its width", deckPast(lay(narrow, narrowMore).house).rightFt === 2 && narrowMore.words === null);
// the left side, from a deck that stops 3 ft short of the house's left corner
let short = normalizeDeckDesign({ ...d0, shape: { kind: "rect", widthFt: 16, depthFt: 12 }, house: { ...d0.house, leftFt: 3, rightFt: 3, locked: true } });
const shortEnds = houseEnds(short);
short = lay(short, wrapRound(short.house, short.shape, "left", 6, L));
const se = houseEnds(short);
check("a deck short of the left corner is run to it, a walkway past it and 6 ft back — the house unmoved", deckPast(short.house).leftFt === 4 && deckPast(short.house).wrapLeftFt === 6 && short.shape.widthFt === 23 && Math.abs((se[1] - se[0]) - (shortEnds[1] - shortEnds[0])) < 1e-9, { past: deckPast(short.house), W: short.shape.widthFt, ends: [shortEnds, se] });

console.log("— built and drawn —");
const s = buildStructure(farther);
check("the wrapped deck frames: the strip round the corner stands on its own beam and posts", !!s.frame && s.frame.zones.length >= 2 && s.frame.posts.some((p) => p.y < -12), s.frame?.zones.map((z) => [z.zone.x0, z.zone.y0, z.zone.x1, z.zone.y1]));
const rails = s.rails.segments.map((g) => [g.x0 / 12, g.y0 / 12, g.x1 / 12, g.y1 / 12].map((v) => Math.round(v * 2) / 2));
check("a guard runs down the strip's outer side and across its back end — none against the house's side wall", rails.some(([x0, y0, x1, y1]) => x0 === 28 && x1 === 28 && Math.min(y0, y1) <= -13.5) && rails.some(([x0, y0, x1, y1]) => y0 === -14 && y1 === -14 && Math.min(x0, x1) === 24 && Math.max(x0, x1) === 28) && !rails.some(([x0, , x1]) => x0 === 24 && x1 === 24), rails);
const knobs = deckScene(s).handles.filter((h) => h.kind === "wrap");
const widthKnob = deckScene(s).handles.find((h) => h.kind === "width")!;
check("a 'Round the house' knob on each end that reaches a corner, on the strip's back end, pulled toward the house's back", knobs.length === 2 && knobs.some((k) => k.id === "right" && Math.abs(k.x - (widthKnob.x - 2)) < 0.01 && k.y < -13 && k.value === 14 && k.follow === -1) && knobs.some((k) => k.id === "left" && k.value === 0), { knobs: knobs.map((k) => ({ id: k.id, x: k.x, y: k.y, v: k.value })), widthX: widthKnob.x });
const plain = deckScene(buildStructure(normalizeDeckDesign({ ...d0, shape: { kind: "rect", widthFt: 16, depthFt: 12 }, house: { ...d0.house, leftFt: 4, rightFt: 4 } })));
check("a deck the house runs past at both ends has no such knob", !plain.handles.some((h) => h.kind === "wrap"));
const yard = deckScene(buildStructure(applyDeckPatch(farther, { placement: "detached" })));
check("…nor a deck out in the yard", !yard.handles.some((h) => h.kind === "wrap"));

console.log(bad ? `\n${bad} FAILED` : "\nALL PASS");
if (bad) process.exit(1);
