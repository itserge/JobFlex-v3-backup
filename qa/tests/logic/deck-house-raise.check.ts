// The house comes up with a deck raised over its door (2026-11-21, lib/deck/houseRaise — owner, of a house built from a
// photo of a row of shops, its doors at the car park's level, the deck then raised to 5 ft 6 in.: "after upload pic and
// raising deck up it covers door windows — should raise foundation, fix it smart"). When the deck's floor would cover
// a door or a window it stands in front of, the house's ground floor is raised to it: every door and window of the
// photo, the wall's top and the foundation under it; brought back down, the house comes down with it; raised clear
// over the ground floor, the deck is a second-storey deck and the house stays where it is. Pure.
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/deck-house-raise.check.ts
import { RAISE_LIMIT_FT, clearDeckFt, houseFloorFt, overDeckFt, settleHouseRaise, wantedRaiseFt } from "@/lib/deck/houseRaise";
import { defaultDeckDesign, normalizeDeckDesign, type DeckDesign } from "@/lib/deck/design";
import { houseScene, type HouseOpening } from "@/lib/deck/house";
import { applyDeckPatch, deckChecks } from "@/lib/deck/checks";
import { buildStructure } from "@/lib/deck/structure";
import { deckScene, parseDeckScene } from "@/lib/deck/scene";
import { houseFromPhoto } from "@/lib/deck/houseFromPhoto";
import { blankHouseRead } from "@/lib/deck/houseRead";

let bad = 0;
const check = (name: string, ok: boolean, info = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !info ? "" : `  — ${info}`}`);
};
const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) <= tol;
const inch = (n: number) => n / 12;

// A two-storey wall as a photo gave it, the deck 16 ft wide along it: a door on the ground at 8 ft, a ground-floor
// window at 2 ft and another at 13 ft, a roll-up door past the deck's end, three upper windows, the eave 22 ft up.
const openings: HouseOpening[] = [
  { id: "w1", kind: "window", xFt: 2, widthFt: 3, heightFt: 4, sillFt: 3 },
  { id: "d1", kind: "door", xFt: 8, widthFt: 3, heightFt: 6 + inch(8), sillFt: 0 },
  { id: "w2", kind: "window", xFt: 13, widthFt: 3, heightFt: 4, sillFt: 3 },
  { id: "g1", kind: "garage", xFt: 24, widthFt: 9, heightFt: 7, sillFt: 0 },
  { id: "w3", kind: "window", xFt: 3, widthFt: 3, heightFt: 5, sillFt: 13 },
  { id: "w4", kind: "window", xFt: 9, widthFt: 3, heightFt: 5, sillFt: 13 },
  { id: "w5", kind: "window", xFt: 22, widthFt: 3, heightFt: 5, sillFt: 13 },
];
const d0 = defaultDeckDesign({ state: "WA" });
const base: DeckDesign = normalizeDeckDesign({ ...d0, shape: { kind: "rect", widthFt: 16, depthFt: 12 }, heightIn: 24, house: { ...d0.house, storeys: 2, roof: "flat", leftFt: 6, rightFt: 30, eaveHeightFt: 22, openings, locked: true } });
const sillOf = (d: DeckDesign, id: string) => d.house.openings!.find((o) => o.id === id)!.sillFt;
const h = base.house;

console.log("— how far the house should come up —");
check("the house's floor as the photo showed it: an inch under the ground door's threshold", near(houseFloorFt(h), -inch(1)));
check("a deck an inch under the door covers nothing: the house stays", wantedRaiseFt({ ...h, openings: openings.map((o) => (o.id === "d1" ? { ...o, sillFt: 2 } : o)) }, 16, inch(23)) === 0);
check("the deck 5 ft 6 in. up, the door on the ground: the house comes up 5 ft 7 in. — the door an inch over the boards", near(wantedRaiseFt(h, 16, 5.5), inch(67)));
check("the lowest deck (4 in.) over a door on the ground: up 5 in.", near(wantedRaiseFt(h, 16, inch(4)), inch(5)));
check("a deck clear over the ground floor (8 ft 1 in.: the door's head and the windows' a frame's depth under the boards) is a second-storey deck: the house stays", wantedRaiseFt(h, 16, 8 + inch(1)) === 0 && wantedRaiseFt(h, 16, 10) === 0 && wantedRaiseFt(h, 16, 8) > 0);
check("…but while it still cuts across the door's head it comes up", wantedRaiseFt(h, 16, 7.5) > 7);
check("only what stands behind the deck counts: a deck in front of the roll-up door alone is raised by it, one beside every opening by nothing", wantedRaiseFt(h, 4, 3) > 0 && wantedRaiseFt({ ...h, openings: openings.filter((o) => o.xFt > 20) }, 16, 3) === 0);
const windowsOnly = { ...h, openings: openings.filter((o) => o.kind === "window") };
check("no door at all: the floor is two feet under the lowest sill, and the deck may come within four inches of it", near(houseFloorFt(windowsOnly), 1) && wantedRaiseFt(windowsOnly, 16, inch(31)) === 0 && near(wantedRaiseFt(windowsOnly, 16, 3), 2), `${houseFloorFt(windowsOnly)} ${wantedRaiseFt(windowsOnly, 16, 3)}`);
const upperDoor = { ...h, openings: [...openings, { id: "d2", kind: "slider" as const, xFt: 6, widthFt: 6, heightFt: 6 + inch(8), sillFt: 10 }] };
check("a deck at the upper floor's door serves that door: nothing is raised; a foot and a half under it, clear over the ground floor, neither", wantedRaiseFt(upperDoor, 16, 10 - inch(1)) === 0 && wantedRaiseFt(upperDoor, 16, 8.5) === 0);
check("a door that stands on the deck's own floor follows it by itself and raises nothing", wantedRaiseFt({ ...h, openings: [{ id: "d1", kind: "door", xFt: 8, widthFt: 3, heightFt: 6.67, sillFt: 2, floor: "deck", upFt: inch(1) }] }, 16, 5) === 0);
check("never past the limit, nor past what the wall can go", wantedRaiseFt({ ...h, eaveHeightFt: 59 }, 16, 5.5) <= 1 && RAISE_LIMIT_FT === 12 && wantedRaiseFt({ ...h, openings: openings.map((o) => (o.id === "d1" ? { ...o, heightFt: 12 } : o)), eaveHeightFt: 22 }, 16, 12.9) <= 12);

console.log("— the design after a change of the deck's height —");
const up = applyDeckPatch(base, { heightIn: 66 });
check("raised to 5 ft 6 in.: the house is raised 5 ft 7 in.", near(up.house.raisedFt ?? 0, inch(67)), String(up.house.raisedFt));
check("…its door an inch over the boards, every window up by as much, the wall's top too", near(sillOf(up, "d1"), inch(67)) && near(sillOf(up, "w1"), 3 + inch(67)) && near(sillOf(up, "w4"), 13 + inch(67)) && near(sillOf(up, "g1"), inch(67)) && near(up.house.eaveHeightFt ?? 0, 22 + inch(67)));
check("the same design twice gives the same house (nothing drifts)", JSON.stringify(settleHouseRaise(up).house) === JSON.stringify(up.house) && JSON.stringify(applyDeckPatch(up, { heightIn: 66 }).house) === JSON.stringify(up.house));
const higher = applyDeckPatch(up, { heightIn: 72 });
check("half a foot higher: half a foot more", near(higher.house.raisedFt ?? 0, inch(73)) && near(sillOf(higher, "d1"), inch(73)) && near(sillOf(higher, "w4"), 13 + inch(73)));
const down = applyDeckPatch(higher, { heightIn: 4 });
check("brought down to 4 in.: the house comes down with it, 5 in. left under the door", near(down.house.raisedFt ?? 0, inch(5)) && near(sillOf(down, "d1"), inch(5)) && near(sillOf(down, "w1"), 3 + inch(5)) && near(down.house.eaveHeightFt ?? 0, 22 + inch(5)));
const second = applyDeckPatch(higher, { heightIn: 120 });
check("raised clear over the ground floor (10 ft): the house is back where the photo showed it, to the inch", second.house.raisedFt === undefined && JSON.stringify(second.house.openings) === JSON.stringify(base.house.openings) && second.house.eaveHeightFt === 22);
check("a deck beside the house raises nothing; set against it again, it does", applyDeckPatch(up, { placement: "detached" }).house.raisedFt === undefined && near(applyDeckPatch(applyDeckPatch(up, { placement: "detached" }), { placement: "attached" }).house.raisedFt ?? 0, inch(67)));
const ruled = applyDeckPatch(up, { house: { openings: null } });
check("the wall drawn by rule again: the raise goes with the photo's doors and windows, the eave comes back down", ruled.house.raisedFt === undefined && !ruled.house.openings && near(ruled.house.eaveHeightFt ?? 0, 22), String(ruled.house.eaveHeightFt));
// a window dragged down by hand to where the deck would cover it: the house does not jump — the checks say it
const doorUp = applyDeckPatch(applyDeckPatch(base, { house: { openings: openings.map((o) => (o.id === "d1" ? { ...o, sillFt: 2 } : o.kind === "garage" ? { ...o, sillFt: 2 } : o)) } }), { heightIn: 23 });
const dragged = applyDeckPatch(doorUp, { house: { openings: doorUp.house.openings!.map((o) => (o.id === "w1" ? { ...o, sillFt: 1.5 } : o)) } });
check("a window moved by hand under the boards does not raise the house: only the deck's own moves do", doorUp.house.raisedFt === undefined && dragged.house.raisedFt === undefined && near(sillOf(dragged, "w1"), 1.5) && near(sillOf(dragged, "w4"), 13), `${doorUp.house.raisedFt} ${dragged.house.raisedFt}`);
check("…and the checks say the deck runs across that window, as they always did", deckChecks(buildStructure(dragged)).some((c) => /^window-ledger/.test(c.id) && c.level === "fail"), deckChecks(buildStructure(dragged)).filter((c) => /^window/.test(c.id)).map((c) => `${c.id}:${c.level}`).join(" "));
check("the lowest the deck can stand clear over the ground floor behind it: a frame's depth over the highest head", near(overDeckFt(h, 16) ?? 0, 7 + inch(13)) && overDeckFt({ ...h, openings: openings.filter((o) => o.xFt > 20) }, 16) === null);
check("the highest the deck can stand and cover nothing: an inch under the door; with windows alone behind it, four inches under their sills", near(clearDeckFt(h, 16) ?? 9, -inch(1)) && near(clearDeckFt({ ...h, openings: openings.filter((o) => o.kind === "window") }, 16) ?? 0, 3 - inch(4)) && clearDeckFt({ ...h, openings: openings.filter((o) => o.xFt > 20) }, 16) === null);
check("a house with no openings of its own is never touched", settleHouseRaise(applyDeckPatch(normalizeDeckDesign({ ...d0, heightIn: 24 }), { heightIn: 96 })).house.raisedFt === undefined);
check("the raise is kept through a save", near(normalizeDeckDesign(JSON.parse(JSON.stringify(up))).house.raisedFt ?? 0, inch(67)) && JSON.stringify(normalizeDeckDesign(JSON.parse(JSON.stringify(up))).house.openings) === JSON.stringify(up.house.openings));
check("…and a window moved by hand on the raised wall stays where it was put when the deck moves again", (() => {
  const moved = applyDeckPatch(up, { house: { openings: up.house.openings!.map((o) => (o.id === "w4" ? { ...o, sillFt: o.sillFt + 1 } : o)) } });
  const back = applyDeckPatch(moved, { heightIn: 120 });
  return near(sillOf(back, "w4"), 14) && near(sillOf(back, "w3"), 13);
})());

console.log("— drawn, said, read again —");
const scene = houseScene(up.shape, up.house, { deckHeightFt: 5.5, peakFt: 5.5, mainEdge: { x0: 0, x1: 16 } });
check("the house's scene says how much of the wall's foot is foundation, and its door stands on the raised floor", near(scene.raisedFt ?? 0, inch(67)) && !!scene.doors?.some((d) => near(d[3] ?? -1, inch(67), 0.01) || d.some((v) => near(v, inch(67), 0.01))), JSON.stringify(scene.doors));
check("…a house standing where it was read says nothing", houseScene(base.shape, base.house, { deckHeightFt: 2, peakFt: 2, mainEdge: { x0: 0, x1: 16 } }).raisedFt === undefined);
const sc = deckScene(buildStructure(up));
const parsed = parseDeckScene(JSON.parse(JSON.stringify(sc)));
check("it comes through the 3D's scene and its parser", near(sc.house?.raisedFt ?? 0, inch(67)) && near(parsed?.house?.raisedFt ?? 0, inch(67)));
const checks = deckChecks(buildStructure(up));
const said = checks.find((c) => c.id === "house-raised");
check("the checks say it — a note, the door being on the ground — with the way back: the deck as low as it goes", !!said && said.level === "info" && /drawn raised 5'-7" on its foundation/.test(said.text) && said.fix?.patch.heightIn === 4 && /^Set the deck at the door: 4 in\.$/.test(said.fix?.label ?? ""), JSON.stringify(said));
check("on the permit set it is an assumption to verify, in a building department's words — nothing of the 3D, no button", !!said?.printed && /taken at the deck's level, 5'-6" above the grade/.test(said.printed) && /verify the threshold height on site before the ledger is set/.test(said.printed) && !/drawn|bring the deck|3D|foundation/i.test(said.printed), said?.printed);
check("…and every other check prints its own words, as before", deckChecks(buildStructure(up)).filter((c) => c.id !== "house-raised").every((c) => c.printed === undefined));
check("…and the other way: the deck raised clear over the ground floor, 8 ft 1 in.", said?.alts?.[0].patch.heightIn === 97 && /clear over the ground floor: 8'-1"/.test(said.alts[0].label), JSON.stringify(said?.alts));
// a real door 30 in. up; the deck set 6 in. over its threshold: the house comes up 7 in. — and that is a WARNING, with the deck an inch under the door as the photo showed it
const real = applyDeckPatch(applyDeckPatch(base, { house: { openings: openings.map((o) => (o.id === "d1" ? { ...o, sillFt: 2.5 } : o.kind === "garage" ? { ...o, sillFt: 2.5 } : { ...o, sillFt: o.sillFt + 2.5 })) } }), { heightIn: 36 });
const warned = deckChecks(buildStructure(real)).find((c) => c.id === "house-raised");
check("a deck set 6 in. over a door the photo shows 30 in. up: the house is raised 7 in., and the checks WARN, offering the deck at 29 in.", near(real.house.raisedFt ?? 0, inch(7)) && warned?.level === "warn" && warned.fix?.patch.heightIn === 29 && /bring the deck back down to 2'-5"/.test(warned.text), JSON.stringify(warned));
check("…taken, the house is back where the photo showed it and the door's step is the code's inch", (() => {
  const fixed = applyDeckPatch(real, warned!.fix!.patch);
  const cs = deckChecks(buildStructure(fixed));
  return fixed.house.raisedFt === undefined && cs.find((c) => c.id === "door-threshold")?.level === "pass" && !cs.some((c) => c.id === "house-raised");
})());
check("no door is said to be under the deck's surface any more", !checks.some((c) => /^door-(low|under-surface|threshold)/.test(c.id) && c.level === "fail"), checks.filter((c) => c.part === "Doors and windows").map((c) => `${c.id}:${c.level}`).join(" "));
check("a few inches of raise under a door on the ground (the deck cannot go lower) are not worth a line", !deckChecks(buildStructure(down)).some((c) => c.id === "house-raised"));
const again = houseFromPhoto({ read: { ...blankHouseRead(), eave: { left: { x: 0.1, y: 0.3 }, right: { x: 0.9, y: 0.3 } }, storeys: 2 }, photoW: 1200, photoH: 900, deckWidthFt: 16, house: up.house, wallWidthFt: 40 });
check("the house read again off its photo starts where the photo shows it: no raise carried over", !!again && again.house.raisedFt === undefined);

console.log(bad ? `\n${bad} FAILED` : "\nALL PASS");
if (bad) process.exit(1);
