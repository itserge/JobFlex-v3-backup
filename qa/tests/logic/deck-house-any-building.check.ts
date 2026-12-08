// Any building, and whatever stands in front of it (2026-11-20, lib/deck/houseRead + houseInFront — owner, of a
// client's photo of a two-storey row of shops with a van, a car and a hedge along the wall, refused as "a building,
// but not a house's wall a deck could meet": "make sure it accepts all kinds … even if it's a commercial or any other
// buildings … removes everything, like cars, to open the wall and get the deck attached … bushes, trees, stones,
// railings, fences … and if something is hidden, logically continue it"). A shop is read like a house; only a room or
// no building at all is refused; what stands in the way of the wall is named and marked; a door or a window the model
// cut off at a car's roof is carried on behind it; a building of three storeys keeps its count. Pure — the model's
// call itself is not made here.
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/deck-house-any-building.check.ts
import { HOUSE_READ_PROMPT_PX, HOUSE_ZOOM_NOTE_PX, LOOK_PAST_KINDS, NO_BUILDING, SUBJECT_KINDS, fromStructured, houseReadSchema, mapHouseRead, mergeLooks, normalizeHouseRead, parseHouseRead, readFromCrop, refusedSubject, storeysSeen, type HouseRead, type HouseReadStructured } from "@/lib/deck/houseRead";
import { IN_THE_WAY_TAG, clearedWords, hidesWall, inFrontAt, inTheWay, leftOutWords, outMarks, removeInFront, settleBehindThings } from "@/lib/deck/houseInFront";
import { houseFromPhoto, houseScale } from "@/lib/deck/houseFromPhoto";
import { defaultHouse } from "@/lib/deck/house";

let bad = 0;
const check = (name: string, ok: boolean, info = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !info ? "" : `  — ${info}`}`);
};
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

console.log("— any building is read; only a room or no building is refused —");
check("a shop, an office, a barn is not refused, however sure the model is", refusedSubject({ kind: "other-building", confidence: 0.99 }) === null && refusedSubject({ kind: "house-exterior", confidence: 0.99 }) === null);
check("a picture the model could not name is read for whatever wall it shows", refusedSubject({ kind: "unclear", confidence: 0.9 }) === null);
check("a room and a picture with no building are refused, in words about a building", /inside of a building/.test(refusedSubject({ kind: "house-interior", confidence: 0.8 }) ?? "") && /no building in that picture/.test(refusedSubject({ kind: "not-a-building", confidence: 0.8 }) ?? ""));
check("…but not on a guess under even confidence", refusedSubject({ kind: "not-a-building", confidence: 0.4 }) === null && refusedSubject({ kind: "house-interior", confidence: 0.49 }) === null);
check("no refusal speaks of a house any more", Object.values(NO_BUILDING).every((t) => !/house/i.test(t ?? "")) && Object.keys(NO_BUILDING).sort().join() === "house-interior,not-a-building");
check("the subjects and the kinds of thing in front: a railing and rocks are new", SUBJECT_KINDS.includes("other-building") && LOOK_PAST_KINDS.includes("railing") && LOOK_PAST_KINDS.includes("rock") && LOOK_PAST_KINDS.includes("vehicle"));
const P = HOUSE_READ_PROMPT_PX;
check("the model is told to read ANY building as fully as a house", /outside of ANY building/.test(P) && /a shop or an office is read as fully and as carefully as a house/.test(P) && /it is READ exactly like a house, never refused/.test(P));
check("…that cars and bushes in front do not change what the picture is", /do not change the subject/.test(P) && /a car by itself/.test(P));
check("…what a shop has that a house has not: storefront door and glass, a roll-up door, a parapet, three storeys, a row", /glass storefront or office door is a door/.test(P) && /roll-up, overhead, sectional or loading-dock door is kind "garage"/.test(P) && /parapet's top edge/.test(P) && /3 or more is answered as counted/.test(P) && /A ROW — townhouses, a strip of shops/.test(P) && /does not bend that line/.test(P));
check("…that what is hidden is continued: the wall's foot, a door, a window — never cut at the thing's edge", /WHAT IS HIDDEN IS CONTINUED, NEVER CUT OFF/.test(P) && /between a car's wheels/.test(P) && /boxed WHOLE/.test(P) && /Never end a box at the edge of the thing in front of it/.test(P) && /hidden ENTIRELY is not invented/.test(P));
check("…and to list every thing in front, each vehicle in a box of its own, by kind", /every vehicle a box of its own/.test(P) && /"railing" \(a handrail or a guard/.test(P) && /"rock" \(boulders/.test(P) && /"hedge" \(bushes/.test(P));
check("the close look is of a building, not only of a house", /outside of a building/.test(HOUSE_ZOOM_NOTE_PX) && /other-building for any other/.test(HOUSE_ZOOM_NOTE_PX));

console.log("— a row of shops, as the model answers it —");
// The owner's photo, 2200 × 1650 after the studio shrinks it: two storeys under a flat roof, three joined units across
// the whole picture; a van, a railing, a hedge, a car and a food truck along the wall. The model boxed what shows: the
// pair of glass doors only down to the hedge's top, the yellow roll-up door only down to the car's roof.
const W = 2200, H = 1650;
const X = (f: number) => Math.round(f * W), Y = (f: number) => Math.round(f * H);
const shop: HouseReadStructured = {
  subject: { kind: "other-building", confidence: 0.97, reason: "a two-storey row of shops seen from its car park" },
  image: { w: W, h: H },
  outline: null,
  base: { left: { x: X(0), y: Y(0.705) }, right: { x: X(1), y: Y(0.71) } },
  eave: { left: { x: X(0), y: Y(0.29) }, right: { x: X(1), y: Y(0.295) } },
  storeys: 2,
  sections: [{ x0: X(0), x1: X(1), outFt: 0, storeys: 2, roof: "main", wing: false, why: "the ground floor's block wall runs in one plane" }],
  doors: [
    { x0: X(0.362), x1: X(0.447), top: Y(0.58), bottom: Y(0.648), kind: "french", ontoYard: true },
    { x0: X(0.507), x1: X(0.632), top: Y(0.578), bottom: Y(0.61), kind: "garage", ontoYard: false },
    { x0: X(0.683), x1: X(0.81), top: Y(0.578), bottom: Y(0.706), kind: "garage", ontoYard: false },
  ],
  windows: [
    { x0: X(0.033), x1: X(0.097), head: Y(0.293), sill: Y(0.411) },
    { x0: X(0.127), x1: X(0.189), head: Y(0.293), sill: Y(0.411) },
    { x0: X(0.218), x1: X(0.281), head: Y(0.293), sill: Y(0.411) },
    { x0: X(0.327), x1: X(0.389), head: Y(0.348), sill: Y(0.471) },
    { x0: X(0.416), x1: X(0.479), head: Y(0.348), sill: Y(0.471) },
    { x0: X(0.503), x1: X(0.566), head: Y(0.348), sill: Y(0.471) },
    { x0: X(0.589), x1: X(0.651), head: Y(0.348), sill: Y(0.471) },
    { x0: X(0.712), x1: X(0.769), head: Y(0.371), sill: Y(0.474) },
    { x0: X(0.826), x1: X(0.886), head: Y(0.371), sill: Y(0.436) },
  ],
  patio: null,
  roof: { kind: "flat", pitch: null },
  material: "shingle",
  colours: { siding: "#b5503c", roof: null, trim: "#6e5f57" },
  lookPast: [
    { kind: "vehicle", x0: X(0.005), y0: Y(0.535), x1: X(0.245), y1: Y(0.74), floorY: null },
    { kind: "railing", x0: X(0.232), y0: Y(0.597), x1: X(0.32), y1: Y(0.725), floorY: null },
    { kind: "hedge", x0: X(0.272), y0: Y(0.642), x1: X(0.432), y1: Y(0.74), floorY: null },
    { kind: "vehicle", x0: X(0.535), y0: Y(0.603), x1: X(0.705), y1: Y(0.775), floorY: null },
    { kind: "vehicle", x0: X(0.862), y0: Y(0.495), x1: X(1), y1: Y(0.765), floorY: null },
    { kind: "awning", x0: X(0.828), y0: Y(0.455), x1: X(1), y1: Y(0.535), floorY: null },
    // a stone lying out in the car park, lower in the picture than the wall's foot: it covers nothing of the wall
    { kind: "rock", x0: X(0.4), y0: Y(0.8), x1: X(0.46), y1: Y(0.84), floorY: null },
  ],
  bars: { top: 0, bottom: 0 },
  confidence: 0.8,
  note: "The middle unit's upper storey overhangs its ground floor by about 2 ft.",
};
check("the schema takes a shop, a railing and a rock", houseReadSchema.safeParse(shop).success && houseReadSchema.safeParse({ ...shop, lookPast: [{ kind: "rock", x0: 1, y0: 1, x1: 9, y1: 9, floorY: null }] }).success);
const read0 = parseHouseRead(fromStructured(shop, W, H))!;
check("the shop's wall is read: its whole run, two storeys, a flat roof, nine windows, three doors (two roll-up)", !!read0 && near(read0.base.right.x - read0.base.left.x, 1, 0.001) && read0.storeys === 2 && read0.roof.kind === "flat" && read0.windows.length === 9 && read0.doors.length === 3 && read0.doors.filter((d) => d.kind === "garage").length === 2, JSON.stringify(read0?.doors));
check("everything in front of it is kept with the read, by kind", read0.lookPast?.length === 7 && read0.lookPast.filter((b) => b.kind === "vehicle").length === 3 && read0.lookPast.some((b) => b.kind === "railing") && read0.lookPast.some((b) => b.kind === "rock"));

console.log("— what stands in the way is named and marked —");
check("three vehicles, a railing and the bushes — the stone out in the car park covers nothing of the wall", clearedWords(read0) === "3 vehicles, a railing and the bushes", String(clearedWords(read0)));
check("the awning is said with what is left out, as before", leftOutWords(read0) === "the awning");
const marks = outMarks(read0);
check("six marks on the picture, each with its name and its place in the list", marks.length === 6 && marks.map((m) => m.tag).join() === "Vehicle,Railing,Bushes,Vehicle,Vehicle,Awning" && marks.every((m) => read0.lookPast![m.i] === m.box), marks.map((m) => m.tag).join());
check("a thing covers the wall only across its span, above its foot and below its top", hidesWall(read0, { x0: 0.4, x1: 0.5, y0: 0.6, y1: 0.75 }) && !hidesWall(read0, { x0: 0.4, x1: 0.5, y0: 0.72, y1: 0.9 }) && !hidesWall(read0, { x0: 0.4, x1: 0.5, y0: 0.05, y1: 0.28 }) && !hidesWall({ ...read0, base: { left: { x: 0.2, y: 0.7 }, right: { x: 0.8, y: 0.7 } } }, { x0: 0, x1: 0.19, y0: 0.3, y1: 0.8 }));
check("a tree beside the house is not in the way; one across the wall is", clearedWords({ ...read0, base: { left: { x: 0.2, y: 0.7 }, right: { x: 0.8, y: 0.7 } }, lookPast: [{ kind: "tree", x0: 0, x1: 0.15, y0: 0.1, y1: 0.8 }] }) === null && clearedWords({ ...read0, lookPast: [{ kind: "tree", x0: 0.3, x1: 0.45, y0: 0.1, y1: 0.8 }] }) === "a tree");
check("one of each is said plainly; several are counted", clearedWords({ ...read0, lookPast: [{ kind: "vehicle", x0: 0.3, x1: 0.5, y0: 0.5, y1: 0.75 }] }) === "a vehicle" && clearedWords({ ...read0, lookPast: [{ kind: "fence", x0: 0.1, x1: 0.9, y0: 0.6, y1: 0.75 }, { kind: "rock", x0: 0.3, x1: 0.4, y0: 0.66, y1: 0.72 }, { kind: "other", x0: 0.5, x1: 0.55, y0: 0.6, y1: 0.72 }, { kind: "other", x0: 0.6, x1: 0.65, y0: 0.6, y1: 0.72 }] }) === "a fence, the rocks and 2 more things");
check("every kind has a tag", IN_THE_WAY_TAG.vehicle === "Vehicle" && IN_THE_WAY_TAG.hedge === "Bushes" && IN_THE_WAY_TAG.rock === "Rocks" && IN_THE_WAY_TAG.other === "In the way");
check("the things in the way are five of them, in the picture's own order", inTheWay(read0).length === 5 && inTheWay(read0).map((t) => t.box.kind).join() === "vehicle,railing,hedge,vehicle,vehicle");
const bare = removeInFront(read0, marks.find((m) => m.tag === "Railing")!.i);
check("a mark taken off: the words follow", clearedWords(bare) === "3 vehicles and the bushes" && outMarks(bare).length === 5);
const hidden = inFrontAt(read0);
check("all of it is kept out of the passes that read the wall off the pixels — the railing and the stone too", hidden(0.1, 0.6) && hidden(0.28, 0.65) && hidden(0.6, 0.7) && hidden(0.43, 0.82) && !hidden(0.48, 0.65) && !hidden(0.5, 0.4));

console.log("— what a car or a hedge hid is carried on behind it —");
const set = settleBehindThings(read0, W, H);
const ground = (x: number) => 0.705 + 0.005 * x;
const pair = set.read.doors.find((d) => d.kind === "french")!;
const rollUps = set.read.doors.filter((d) => d.kind === "garage");
check("two doors moved, no window", set.doors === 2 && set.windows === 0, JSON.stringify(set));
check("the pair of glass doors cut off at the hedge's top stands on the wall's foot: a whole door", near(pair.bottom, ground(0.4045), 0.002) && near(pair.top, 0.58, 0.001), JSON.stringify(pair));
check("the roll-up door cut off at the car's roof goes down to the wall's foot", near(rollUps[0].bottom, ground(0.5695), 0.002), JSON.stringify(rollUps[0]));
check("the roll-up door that showed whole is left as it was", near(rollUps[1].bottom, 0.706, 0.001));
check("the door onto the deck moves with its own box", !!set.read.door && near(set.read.door.bottom, pair.bottom, 1e-9) && near(set.read.door.x0, pair.x0, 1e-9));
check("nothing in front: nothing moves", settleBehindThings({ ...read0, lookPast: [] }, W, H).doors === 0 && settleBehindThings({ ...read0, lookPast: [] }, W, H).read.doors[1].bottom === read0.doors[1].bottom);
// a single door on a plain wall, a hedge across its foot
const wall = (doors: HouseRead["doors"], windows: HouseRead["windows"], lookPast: NonNullable<HouseRead["lookPast"]>): HouseRead => ({ ...read0, base: { left: { x: 0.1, y: 0.8 }, right: { x: 0.9, y: 0.8 } }, eave: { left: { x: 0.1, y: 0.3 }, right: { x: 0.9, y: 0.3 } }, doors, windows, door: null, lookPast });
const hedge = { kind: "hedge" as const, x0: 0.3, x1: 0.7, y0: 0.66, y1: 0.82 };
// 36 in. wide at 100 px a foot is 0.1364 of the width; a whole door is then 0.4040 of the height
const whole = wall([{ x0: 0.45, x1: 0.5864, top: 0.276, bottom: 0.68, kind: "hinged" }], [], [hedge]);
check("a door the model boxed whole keeps its threshold: a back door two feet up is not dragged to the ground", settleBehindThings(whole, W, H).doors === 0 && settleBehindThings(whole, W, H).read === whole);
const squat = settleBehindThings(wall([{ x0: 0.45, x1: 0.5864, top: 0.4, bottom: 0.665, kind: "hinged" }], [], [hedge]), W, H);
check("a door boxed too squat to be whole is carried to the wall's foot when that is about a door's height", squat.doors === 1 && near(squat.read.doors[0].bottom, 0.8, 0.001), JSON.stringify(squat.read.doors));
const raised = settleBehindThings(wall([{ x0: 0.45, x1: 0.5864, top: 0.2, bottom: 0.665, kind: "hinged" }], [], [hedge]), W, H);
check("…and never past a whole door: one that already is whole stays, however far up it stands", raised.doors === 0);
const high = settleBehindThings(wall([{ x0: 0.45, x1: 0.5864, top: 0.26, bottom: 0.56, kind: "hinged" }], [], [{ ...hedge, y0: 0.55 }]), W, H);
check("a squat door standing well above the ground is made whole by a door's own proportion, not dragged down", high.doors === 1 && near(high.read.doors[0].bottom, 0.26 + (0.1364 * W) / 0.45 / H, 0.002) && high.read.doors[0].bottom < 0.7, JSON.stringify(high.read.doors));
const clearOf = settleBehindThings(wall([{ x0: 0.72, x1: 0.8564, top: 0.4, bottom: 0.6, kind: "hinged" }], [], [hedge]), W, H);
check("a door that stands clear of the thing is not touched", clearOf.doors === 0);
const sign = settleBehindThings(wall([{ x0: 0.45, x1: 0.5864, top: 0.4, bottom: 0.6, kind: "hinged" }], [], [{ kind: "other", x0: 0.3, x1: 0.7, y0: 0.58, y1: 0.66 }]), W, H);
check("…nor one behind a thing that does not reach the wall's foot (a sign hung on the wall)", sign.doors === 0);
const slot = settleBehindThings(wall([{ x0: 0.48, x1: 0.53, top: 0.3, bottom: 0.4, kind: "garage" }], [], [{ ...hedge, y0: 0.39 }]), W, H);
check("a 'garage door' that would come out a tall slot is not a garage door: left alone", slot.doors === 0);
const van = { kind: "vehicle" as const, x0: 0.1, x1: 0.4, y0: 0.6, y1: 0.86 };
const row = [
  { x0: 0.15, x1: 0.25, head: 0.5, sill: 0.61 },
  { x0: 0.45, x1: 0.55, head: 0.5, sill: 0.7 },
  { x0: 0.65, x1: 0.75, head: 0.503, sill: 0.7 },
];
const rowSet = settleBehindThings(wall([], row, [van]), W, H);
check("a window cut off at a van's roof takes the height of the windows of its row", rowSet.windows === 1 && near(rowSet.read.windows[0].sill, 0.7, 0.004) && rowSet.read.windows[1].sill === 0.7, JSON.stringify(rowSet.read.windows));
check("…a window with no row to match is left as it was read", settleBehindThings(wall([], [row[0]], [van]), W, H).windows === 0 && settleBehindThings(wall([], [row[0], { x0: 0.45, x1: 0.55, head: 0.35, sill: 0.45 }], [van]), W, H).windows === 0);
check("…and a short window in a row of short ones is not stretched", settleBehindThings(wall([], [row[0], { ...row[1], sill: 0.61 }], [van]), W, H).windows === 0);

console.log("— the house that is built —");
const input = { photoW: W, photoH: H, deckWidthFt: 16, house: defaultHouse(), deckHeightIn: 24 };
const before = houseFromPhoto({ ...input, read: read0 })!;
const built = houseFromPhoto({ ...input, read: set.read })!;
check("cut off at the hedge, the door could not size the wall: it fell back to the storeys", before.scale.by === "eave" && before.checks.some((c) => /roughest way/.test(c)));
check("carried on behind it, the door sizes the wall: about 70 ft of shops", built.scale.by === "door" && built.wallFt > 62 && built.wallFt < 78, `${built.scale.by} ${built.wallFt}`);
check("two storeys under a flat roof, the wall drawn to its own height (about 22 ft)", built.house.storeys === 2 && built.house.roof === "flat" && near(built.house.eaveHeightFt ?? 0, 21.8, 1.5), String(built.house.eaveHeightFt));
const garages = (built.house.openings ?? []).filter((o) => o.kind === "garage");
check("both roll-up doors stand on the ground, each about 8 ft wide and 6 to 8 ft tall", garages.length === 2 && garages.every((g) => g.sillFt < 0.3 && g.widthFt > 7 && g.widthFt < 10 && g.heightFt > 6 && g.heightFt < 8.5), JSON.stringify(garages));
check("nine windows, the upper row some 12 ft up", (built.house.openings ?? []).filter((o) => o.kind === "window").length === 9 && (built.house.openings ?? []).filter((o) => o.kind === "window").every((o) => o.sillFt > 10 && o.sillFt < 16));
check("the deck is centred on the shop's own door — which stands at ground level: the deck, 24 in. up, is brought down as low as a deck goes", built.centredOn === "door" && built.heightBy === "ground-door" && built.heightIn === 4 && built.facts.some((f) => f.id === "deck" && /set low, 4 in\. off the ground — the door stands at ground level/.test(f.value) && f.guess), `${built.heightBy} ${built.heightIn}`);
check("…only ever down: a deck already that low is left alone, and one whose height is not known too", houseFromPhoto({ ...input, deckHeightIn: 4, read: set.read })!.heightIn === null && houseFromPhoto({ ...input, deckHeightIn: undefined, read: set.read })!.heightIn === null);
check("…and a door a step up still sets the deck an inch under its threshold", (() => {
  // the pair of doors boxed whole, its threshold 9 in. above the wall's foot (the door is 80 in. over 0.127 of the picture)
  const up = { ...set.read, doors: set.read.doors.map((d) => (d.kind === "french" ? { ...d, top: d.top - 0.0143, bottom: d.bottom - 0.0143 } : d)), door: { ...set.read.door!, top: set.read.door!.top - 0.0143, bottom: set.read.door!.bottom - 0.0143 } };
  const h = houseFromPhoto({ ...input, read: up })!;
  return h.heightBy === "door" && h.heightIn !== null && h.heightIn >= 7 && h.heightIn <= 9;
})());
check("the review says what was cleared from the wall, and what was left out", built.cleared === "3 vehicles, a railing and the bushes" && built.leftOut === "the awning" && built.facts.some((f) => f.id === "cleared" && /^3 vehicles, a railing and the bushes — cleared from in front of the wall, not built$/.test(f.value)) && built.facts.some((f) => f.id === "left-out" && /^The awning — not built/.test(f.value)));
check("a plain house with nothing in front says nothing of it", houseFromPhoto({ ...input, read: { ...set.read, lookPast: [] } })!.cleared === null && !houseFromPhoto({ ...input, read: { ...set.read, lookPast: [] } })!.facts.some((f) => f.id === "cleared"));
check("the model's note reaches the contractor", built.checks.some((c) => /overhangs its ground floor/.test(c)));

console.log("— three storeys and more —");
const tall: HouseReadStructured = { ...shop, storeys: 3, doors: [], lookPast: [], eave: { left: { x: X(0), y: Y(0.2) }, right: { x: X(1), y: Y(0.2) } }, base: { left: { x: X(0), y: Y(0.8) }, right: { x: X(1), y: Y(0.8) } } };
const tallRead = parseHouseRead(fromStructured(tall, W, H))!;
check("a three-storey wall keeps its count; the wall itself is read as two storeys up to its eave", tallRead.floors === 3 && tallRead.storeys === 2 && storeysSeen(tallRead) === 3 && storeysSeen(read0) === 2 && read0.floors === undefined);
check("a count is held to twelve, and a two-storey wall has none", parseHouseRead(fromStructured({ ...tall, storeys: 40 }, W, H))!.floors === 12 && parseHouseRead(fromStructured({ ...tall, storeys: 2 }, W, H))!.floors === undefined);
const s3 = houseScale(tallRead, W, H), s2 = houseScale({ ...tallRead, floors: undefined }, W, H);
check("with no door, the wall is sized by three storeys, not two", s3.by === "eave" && near(s3.pxPerFt, (0.6 * H) / 27, 0.01) && near(s2.pxPerFt / s3.pxPerFt, 1.5, 0.001), `${s3.pxPerFt} ${s2.pxPerFt}`);
const tallHouse = houseFromPhoto({ ...input, read: tallRead })!;
check("the review says three storeys, and how tall the wall is drawn", tallHouse.facts.some((f) => f.id === "storeys" && /^Three storeys \(the wall drawn to its eave, 27 ft up\) · flat roof/.test(f.value)) && tallHouse.house.storeys === 2 && near(tallHouse.house.eaveHeightFt ?? 0, 27, 0.2) && /sized by three storeys of wall to the eave/.test(tallHouse.facts[0].value), JSON.stringify(tallHouse.facts.slice(0, 2)));
const crop = { x: 0.05, y: 0.1, w: 0.9, h: 0.8 };
const through = [readFromCrop(tallRead, crop), mergeLooks(tallRead, { ...tallRead, floors: undefined }), mergeLooks({ ...tallRead, floors: undefined }, tallRead), mapHouseRead(tallRead, (r) => r, (p) => p), normalizeHouseRead(JSON.parse(JSON.stringify(tallRead)))!];
check("the count comes through the cut, the two looks, the straightening and a save", through.every((r) => r.floors === 3 && r.storeys === 2), through.map((r) => `${r.floors}/${r.storeys}`).join(" "));
check("a door, when one is seen, still sizes a tall wall — its storeys cross-checked by the true count", (() => {
  // an 80 in. door 0.133 of the picture tall on a wall 0.6 tall: 30 ft of wall, 10 ft a storey over three
  const r = parseHouseRead(fromStructured({ ...tall, doors: [{ x0: X(0.45), x1: X(0.5), top: Y(0.667), bottom: Y(0.8), kind: "hinged", ontoYard: true }] }, W, H))!;
  return houseScale(r, W, H).by === "door";
})());

console.log(bad ? `\n${bad} FAILED` : "\nALL PASS");
if (bad) process.exit(1);
