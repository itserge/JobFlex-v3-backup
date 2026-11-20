// WHAT STANDS IN FRONT OF THE WALL (2026-11-13, owner, of a backyard photo with the old deck still on the house: "try
// to make it remove the deck, because instead of this deck we're going to build something new. But we need as accurate
// a takeoff as possible from the picture, the shape of the wall").
//
// The model was always told to look past an old deck, its stairs, a porch roof, a tree — and to say where each one is
// (houseRead `lookPast`). Nothing used the answer: the old deck's railing still stood in the rows the corner pass
// reads (every baluster an edge standing up), its boards and the shade under a porch roof were sampled as the wall's
// colour, the depth map measured the deck as a part of the wall that "comes out", and a door behind the railing was
// boxed down to the top rail and no further.
//
// Here, pure, is what the rest of the photo reader asks about those things:
//   · `inFrontAt` — is this point of the picture hidden by one of them? The corner pass, the eave pass, the colour
//     measure and the depth map read the wall only where it is not;
//   · `leftOut` / `leftOutWords` — what the review tells the contractor was left out of the house ("the old deck and
//     its stairs");
//   · `oldDeckOf` — the old deck, with the line of its floor: where the new deck's floor can go;
//   · `settleBehindDeck` — a door onto the old deck stands on its floor: one boxed only down to the railing is carried
//     down to that line, so it is a whole door again (its 80 in. is the picture's scale);
//   · `porchRoofOf` — a porch roof on posts, left out unless the contractor keeps it as an existing cover.
//
// EVERYTHING ELSE IN THE WAY (2026-11-20, owner, of a client's photo of a row of shops with a van, a car and a hedge
// along the wall: "removes everything, like cars, to open the wall and get the deck attached … bushes, trees, stones,
// railings, fences … and if something is hidden, logically continue it"). Those were already kept out of the pixel
// passes; now they are also SAID and shown, like the old deck:
//   · `inTheWay` / `clearedWords` — the vehicles, bushes, trees, fences, railings and rocks that cover part of the
//     wall ("2 vehicles, the bushes and a railing"), each marked on the picture, each taken back with its ×;
//   · `settleBehindThings` — what the model still cut off at a car's roof or a hedge's top is carried on behind it: a
//     garage door down to the wall's foot, a walk door boxed too squat to be a whole door down to the foot (or to a
//     door's own proportion when it stands higher), a window in a row down to its neighbours' sill.

import type { HouseLookPast, HouseRead, ReadDoorKind } from "./houseRead";
import { baseYAt } from "./photoFit";

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** The things the review names as left out of the house, in the order they are said. */
export const LEFT_OUT_KINDS = ["old-deck", "stairs", "porch-roof", "awning"] as const;
export type LeftOutKind = (typeof LEFT_OUT_KINDS)[number];
const LEFT_OUT_WORD: Record<LeftOutKind, string> = { "old-deck": "the old deck", stairs: "its stairs", "porch-roof": "the porch roof", awning: "the awning" };
/** What a tag on the picture calls each. */
export const LEFT_OUT_TAG: Record<LeftOutKind, string> = { "old-deck": "Old deck", stairs: "Old stairs", "porch-roof": "Porch roof", awning: "Awning" };

const isLeftOut = (b: HouseLookPast): b is HouseLookPast & { kind: LeftOutKind } => (LEFT_OUT_KINDS as readonly string[]).includes(b.kind);

/** The things named to the contractor as left out: each with its place in the read's list (to take one back). */
export function leftOut(read: Pick<HouseRead, "lookPast">): Array<{ i: number; box: HouseLookPast & { kind: LeftOutKind } }> {
  return (read.lookPast ?? []).flatMap((box, i) => (isLeftOut(box) ? [{ i, box }] : []));
}

/** "the old deck and its stairs", "the porch roof" — null when nothing stood in front of the wall. */
export function leftOutWords(read: Pick<HouseRead, "lookPast">): string | null {
  const kinds = LEFT_OUT_KINDS.filter((k) => (read.lookPast ?? []).some((b) => b.kind === k));
  if (!kinds.length) return null;
  // stairs with no deck to belong to are "the old stairs"
  const words = kinds.map((k) => (k === "stairs" && !kinds.includes("old-deck") ? "the old stairs" : LEFT_OUT_WORD[k]));
  return words.length === 1 ? words[0] : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** The read without one of the things in front of the wall (the contractor says it is not in the way). */
export function removeInFront(read: HouseRead, i: number): HouseRead {
  const rest = (read.lookPast ?? []).filter((_, k) => k !== i);
  const bare: HouseRead = { ...read };
  delete bare.lookPast;
  return rest.length ? { ...bare, lookPast: rest } : bare;
}

/**
 * Is the wall hidden at this point of the picture (fractions)? Inside the box of anything that stands in front of it.
 * `under`: the wall below a porch roof or an awning counts as hidden too, down to the picture's foot — its posts stand
 * there and the wall is in its shade (the corner pass and the colour measure ask this way; the depth map does not: the
 * wall under a porch roof is still the wall).
 */
export function inFrontAt(read: Pick<HouseRead, "lookPast">, opts: { under?: boolean } = {}): (fx: number, fy: number) => boolean {
  const boxes = (read.lookPast ?? [])
    // a slab lies on the ground at the wall's foot: nothing of the wall is behind it
    .filter((b) => b.kind !== "slab")
    .map((b) => ({ x0: b.x0, x1: b.x1, y0: b.y0, y1: opts.under && (b.kind === "porch-roof" || b.kind === "awning") ? 1 : b.y1 }));
  if (!boxes.length) return () => false;
  return (fx, fy) => boxes.some((b) => fx >= b.x0 && fx <= b.x1 && fy >= b.y0 && fy <= b.y1);
}

/** The old deck in the picture: the widest one the read holds, null when there is none. */
export function oldDeckOf(read: Pick<HouseRead, "lookPast">): HouseLookPast | null {
  const decks = (read.lookPast ?? []).filter((b) => b.kind === "old-deck");
  return decks.length ? decks.reduce((m, b) => (b.x1 - b.x0 > m.x1 - m.x0 ? b : m)) : null;
}

/** What stands on the ground between the camera and the wall, in the order it is said. */
export const IN_THE_WAY_KINDS = ["vehicle", "fence", "railing", "hedge", "tree", "rock", "other"] as const;
export type InTheWayKind = (typeof IN_THE_WAY_KINDS)[number];
/** What a tag on the picture calls each. */
export const IN_THE_WAY_TAG: Record<InTheWayKind, string> = { vehicle: "Vehicle", fence: "Fence", railing: "Railing", hedge: "Bushes", tree: "Tree", rock: "Rocks", other: "In the way" };
const isInTheWay = (b: HouseLookPast): b is HouseLookPast & { kind: InTheWayKind } => (IN_THE_WAY_KINDS as readonly string[]).includes(b.kind);

type Faced = Pick<HouseRead, "base" | "eave" | "lookPast">;
const lineY = (l: { left: { x: number; y: number }; right: { x: number; y: number } }, x: number) => l.left.y + ((l.right.y - l.left.y) * (x - l.left.x)) / Math.max(1e-6, l.right.x - l.left.x);

/**
 * Does this thing cover any part of the wall's face? Its box reaches across some of the wall's span, its top stands
 * above the wall's foot there and its bottom below the wall's top. A tree beside the house, a car parked wholly in
 * front of the wall's foot line (lower in the picture than the foot) cover nothing of it.
 */
export function hidesWall(read: Pick<HouseRead, "base" | "eave">, b: { x0: number; x1: number; y0: number; y1: number }): boolean {
  const left = Math.min(read.base.left.x, read.base.right.x), right = Math.max(read.base.left.x, read.base.right.x);
  const x0 = Math.max(b.x0, left), x1 = Math.min(b.x1, right);
  if (x1 - x0 <= 0.005) return false;
  const xm = (x0 + x1) / 2;
  const foot = lineY(read.base, xm);
  const top = read.eave ? lineY(read.eave, xm) : foot - 0.25;
  return b.y0 < foot - 0.005 && b.y1 > top + 0.005;
}

/** The things in the way of the wall: each with its place in the read's list (to take one back). */
export function inTheWay(read: Faced): Array<{ i: number; box: HouseLookPast & { kind: InTheWayKind } }> {
  return (read.lookPast ?? []).flatMap((box, i) => (isInTheWay(box) && hidesWall(read, box) ? [{ i, box }] : []));
}

const some = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);
const IN_THE_WAY_WORD: Record<InTheWayKind, (n: number) => string> = {
  vehicle: (n) => some(n, "a vehicle", "vehicles"),
  fence: (n) => some(n, "a fence", "fences"),
  railing: (n) => some(n, "a railing", "railings"),
  hedge: () => "the bushes",
  tree: (n) => some(n, "a tree", "trees"),
  rock: () => "the rocks",
  other: (n) => some(n, "one more thing", "more things"),
};
const listed = (words: string[]) => (words.length === 1 ? words[0] : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);

/** "2 vehicles, the bushes and a railing" — what was cleared from in front of the wall; null when nothing stood there. */
export function clearedWords(read: Faced): string | null {
  const things = inTheWay(read);
  const words = IN_THE_WAY_KINDS.flatMap((k) => {
    const n = things.filter((t) => t.box.kind === k).length;
    return n ? [IN_THE_WAY_WORD[k](n)] : [];
  });
  return words.length ? listed(words) : null;
}

/** Every mark the picture carries for a thing not built: the old deck's kind first, then what stood in the way. */
export function outMarks(read: Faced): Array<{ i: number; box: HouseLookPast; tag: string }> {
  return [...leftOut(read).map((t) => ({ ...t, tag: LEFT_OUT_TAG[t.box.kind] })), ...inTheWay(read).map((t) => ({ ...t, tag: IN_THE_WAY_TAG[t.box.kind] }))].sort((a, b) => a.i - b.i);
}

/** The porch roof in the picture: the widest, null when there is none. */
export function porchRoofOf(read: Pick<HouseRead, "lookPast">): HouseLookPast | null {
  const roofs = (read.lookPast ?? []).filter((b) => b.kind === "porch-roof");
  return roofs.length ? roofs.reduce((m, b) => (b.x1 - b.x0 > m.x1 - m.x0 ? b : m)) : null;
}

/**
 * THE DOORS BEHIND THE OLD DECK. A door that opens onto the old deck stands on its floor. Behind a railing the model
 * often boxes only what shows above the top rail — half a door, which then sets the picture's scale at double. Such a
 * door (not a garage door), its middle over the old deck, its foot above the deck's floor line by more than a twelfth
 * of its own height, is carried down to that line — but never to more than two and a quarter times its height (what a
 * railing can hide is about half a door; more than that and the box was something else). Back come the read and how
 * many doors moved.
 */
export function settleBehindDeck(read: HouseRead): { read: HouseRead; doors: number } {
  const decks = (read.lookPast ?? []).filter((b) => b.kind === "old-deck" && b.floor !== undefined);
  if (!decks.length || !read.doors.length) return { read, doors: 0 };
  let moved = 0;
  const settle = <T extends { x0: number; x1: number; bottom: number; top: number }>(d: T, garage: boolean): T => {
    if (garage) return d;
    const cx = (d.x0 + d.x1) / 2;
    const deck = decks.find((b) => cx >= b.x0 && cx <= b.x1);
    if (!deck) return d;
    const floor = deck.floor as number;
    const tall = d.bottom - d.top;
    if (!(tall > 0) || d.top >= floor) return d;
    const gap = floor - d.bottom;
    if (gap <= tall / 12 || (floor - d.top) / tall > 2.25) return d;
    moved++;
    return { ...d, bottom: r3(floor) };
  };
  const doors = read.doors.map((d) => settle(d, d.kind === "garage"));
  if (!moved) return { read, doors: 0 };
  // the back door is one of them: it moves with its own box
  const door = read.door ? (doors.find((d) => d.kind !== "garage" && Math.abs((d.x0 + d.x1) / 2 - (read.door!.x0 + read.door!.x1) / 2) < 0.02) ?? read.door) : null;
  return { read: { ...read, doors, door: door ? { x0: door.x0, x1: door.x1, bottom: door.bottom, top: door.top } : null }, doors: moved };
}

/** A whole door's width over its height: a single leaf 36 × 80 in., a pair or a slider 72 × 80. */
const DOOR_ASPECT: Record<Exclude<ReadDoorKind, "garage">, number> = { hinged: 0.45, french: 0.9, slider: 0.9 };
/** A box this much wider for its height than a whole door of its kind shows only part of one. */
const SQUAT = 1.3;
/** A garage or roll-up door carried to the ground is at least this wide for its height (a 10 × 14 ft dock door is 0.7). */
const GARAGE_NARROWEST = 0.6;

/**
 * WHAT A CAR OR A HEDGE HID IS CARRIED ON BEHIND IT (2026-11-20, owner: "if something is hidden, logically continue
 * it"). The model is told to box a hidden door or window whole; where it still stopped at the thing's edge:
 *   · a GARAGE (roll-up) door stands on the ground: its foot is carried down to the wall's foot — however little of
 *     it shows over a car's roof, as long as the whole is still a garage door's shape (no taller than 1⅔ its width);
 *   · a WALK door whose box is too squat to be a whole door (a single leaf is about 36 × 80 in., a pair or a slider
 *     72 × 80) is carried down — to the wall's foot when that makes about a door's height (within a fifth), else to
 *     a door's own proportion: a raised door, its threshold above the ground. A door the model boxed whole keeps the
 *     threshold it was given — a back door two feet up behind a hedge is not dragged to the ground;
 *   · a WINDOW whose sill stops in the thing, with windows of its row (heads level, about its width) standing clear,
 *     is carried down to their height.
 * Only behind a thing that stands in front of the wall down to its foot (a vehicle, a fence, a railing, bushes, a
 * tree, rocks, anything else listed), the opening's own middle inside its box. `photoW` × `photoH` is the picture the
 * read is in (a door's proportion is in pixels). Back come the read and how many doors and windows moved.
 */
export function settleBehindThings(read: HouseRead, photoW: number, photoH: number): { read: HouseRead; doors: number; windows: number } {
  const things = (read.lookPast ?? []).filter(isInTheWay);
  if (!things.length || !(photoW > 0) || !(photoH > 0)) return { read, doors: 0, windows: 0 };
  const foot = (x: number) => baseYAt(read, x);
  /** The thing this point is hidden in: inside its box (a little slack at its top edge), a thing that reaches the wall's foot. */
  const behind = (cx: number, y: number) => things.some((b) => cx >= b.x0 && cx <= b.x1 && y >= b.y0 - 0.02 && y <= b.y1 + 0.005 && b.y1 >= foot(cx) - 0.03);
  let movedDoors = 0;
  const doors = read.doors.map((d) => {
    const cx = (d.x0 + d.x1) / 2;
    const tall = d.bottom - d.top;
    const ground = foot(cx);
    if (!(tall > 0) || !behind(cx, d.bottom) || ground - d.bottom <= tall / 12) return d;
    const wide = (d.x1 - d.x0) * photoW;
    if (d.kind === "garage") {
      if (wide / ((ground - d.top) * photoH) < GARAGE_NARROWEST) return d;
      movedDoors++;
      return { ...d, bottom: r3(ground) };
    }
    const whole = DOOR_ASPECT[d.kind];
    if (wide / (tall * photoH) <= whole * SQUAT) return d;
    const full = wide / whole / photoH;
    movedDoors++;
    return { ...d, bottom: r3(ground - d.top <= full * 1.2 ? ground : d.top + full) };
  });
  let movedWindows = 0;
  const clear = (w: HouseRead["windows"][number]) => !behind((w.x0 + w.x1) / 2, w.sill);
  const windows = read.windows.map((w, i) => {
    const tall = w.sill - w.head;
    if (!(tall > 0) || clear(w)) return w;
    const mates = read.windows.filter((m, k) => k !== i && Math.abs(m.head - w.head) <= 0.012 && (m.x1 - m.x0) / (w.x1 - w.x0) > 0.6 && (m.x1 - m.x0) / (w.x1 - w.x0) < 1.67 && clear(m)).map((m) => m.sill - m.head).sort((a, b) => a - b);
    if (!mates.length) return w;
    const usual = mates[Math.floor(mates.length / 2)];
    if (usual <= tall * 1.12) return w;
    movedWindows++;
    return { ...w, sill: r3(w.head + usual) };
  });
  if (!movedDoors && !movedWindows) return { read, doors: 0, windows: 0 };
  // the back door is one of them: it moves with its own box
  const door = read.door ? (doors.find((d) => d.kind !== "garage" && Math.abs((d.x0 + d.x1) / 2 - (read.door!.x0 + read.door!.x1) / 2) < 0.02) ?? read.door) : null;
  return { read: { ...read, doors, windows, door: door ? { x0: door.x0, x1: door.x1, bottom: door.bottom, top: door.top } : null }, doors: movedDoors, windows: movedWindows };
}
