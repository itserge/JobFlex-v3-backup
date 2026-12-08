// THE HOUSE COMES UP WITH A DECK RAISED OVER ITS DOOR (2026-11-21). Pure. Owner (a house built from a photo of a row of
// shops, its doors at the car park's level; the deck then raised to 5 ft 6 in.): "after upload pic and raising deck up
// it covers door windows — should raise foundation, fix it smart".
//
// A house read off a photo keeps its doors and windows where the photo showed them above the ground. A deck raised
// past the door's threshold then ran its boards across the door and the windows beside it. Now the HOUSE comes up with
// the deck: when the deck's floor would cover a door or a window it stands in front of, the house's ground floor is
// raised to it — every door and window of the photo, the wall's top and a kept porch roof moved up by as much, the
// difference drawn as foundation (lib/deck/house houseScene `raisedFt`) — so the door stands an inch over the boards
// again. Brought back down, the house comes down with it, to the ground the photo showed it on.
//   · A deck raised clear OVER the ground floor's doors and windows — a second-storey deck: they are "on the floor
//     below" (lib/deck/openingChecks) — leaves the house where it is.
//   · A door or a window that stands on a floor (house.openings[].floor) follows that floor by itself: not moved.
//   · Only a deck on the house, and only a wall that carries its own doors and windows; a wall drawn by rule already
//     puts its door on the deck's boards.
// The raise is KEPT with the house (`raisedFt`) and the openings themselves are moved, so everything that reads them —
// the checks, the 3D's handles, the plan set — sees one wall. It is worked out again, from where the photo showed the
// wall, whenever the DECK moves (lib/deck/checks applyDeckPatch: its height, on the house or off it, a house just read
// off its photo) — not when a door or a window is moved by hand: the house does not jump under a window being dragged,
// and a window the deck then runs across is said by the checks, as it always was.

import { hasDeck, type DeckDesign } from "./design";
import { COVER_LIMITS, OPENING_LIMITS, isUpperWindow, toInchFt, type HouseDesign, type HouseOpening } from "./house";

/** The house is raised this far at most, ft. */
export const RAISE_LIMIT_FT = 12;
/** A deck stands clear over an opening when its boards are this far above the opening's head: the frame under them —
 *  the boards' inch and the deepest joist (a 2x12, 11¼ in.), so the checks call that opening "on the floor below"
 *  whatever the joists are (lib/deck/openingChecks frameBottomIn). */
const FRAME_FT = 13 / 12;
/** The boards an inch under a door's threshold; four inches under a window's sill at the least (lib/deck/openingChecks, houseFromPhoto). */
const UNDER_DOOR_FT = 1 / 12;
const UNDER_SILL_FT = 4 / 12;
/** A ground-floor sill stands about this far above its floor; a door whose threshold is higher than this is no ground-floor door. */
const SILL_OVER_FLOOR_FT = 2;
const GROUND_DOOR_FT = 4;

const inches = (ft: number) => Math.round(ft * 12);
const isDoor = (o: Pick<HouseOpening, "kind">) => o.kind === "door" || o.kind === "slider";

/** The openings the photo placed (not the ones standing on a floor), each where it stood BEFORE any raise. */
function asRead(house: Pick<HouseDesign, "openings" | "raisedFt">): HouseOpening[] {
  const raised = house.raisedFt ?? 0;
  return (house.openings ?? []).filter((o) => !o.floor).map((o) => ({ ...o, sillFt: Math.max(0, o.sillFt - raised) }));
}

/**
 * The house's ground floor as the photo showed it, ft above the ground: an inch under its lowest ground-floor door's
 * threshold; with no such door, two feet under its lowest ground-floor window's sill; else under a garage door's
 * foot; else the ground. (May be an inch under the ground: a door standing right on it.)
 */
export function houseFloorFt(house: Pick<HouseDesign, "openings" | "raisedFt" | "eaveHeightFt">): number {
  const list = asRead(house);
  const eave = house.eaveHeightFt !== undefined ? house.eaveHeightFt - (house.raisedFt ?? 0) : null;
  const doors = list.filter((o) => isDoor(o) && o.sillFt < GROUND_DOOR_FT);
  if (doors.length) return Math.min(...doors.map((o) => o.sillFt)) - UNDER_DOOR_FT;
  const windows = list.filter((o) => o.kind === "window" && !isUpperWindow(o, eave));
  if (windows.length) return Math.max(0, Math.min(...windows.map((o) => o.sillFt)) - SILL_OVER_FLOOR_FT);
  const garages = list.filter((o) => o.kind === "garage");
  return garages.length ? Math.min(...garages.map((o) => o.sillFt)) - UNDER_DOOR_FT : 0;
}

/** Is this opening one the deck stands in front of: across some of the deck's width along the wall? */
const behindDeck = (o: Pick<HouseOpening, "xFt" | "widthFt">, widthFt: number) => o.xFt + o.widthFt / 2 > 0.25 && o.xFt - o.widthFt / 2 < widthFt - 0.25;

/**
 * The highest the deck can stand, ft, and cover no door or window of the ground floor behind it as the photo showed
 * them: an inch under the lowest door's threshold there, four inches under the lowest window's sill. Null when
 * nothing of the ground floor stands behind the deck. (May be under the ground: a door standing right on it.)
 */
export function clearDeckFt(house: Pick<HouseDesign, "openings" | "raisedFt" | "eaveHeightFt">, widthFt: number): number | null {
  const eave = house.eaveHeightFt !== undefined ? house.eaveHeightFt - (house.raisedFt ?? 0) : null;
  const there = asRead(house).filter((o) => behindDeck(o, widthFt) && (o.kind === "window" ? !isUpperWindow(o, eave) : o.sillFt < GROUND_DOOR_FT));
  // (A garage door is no door a deck is set by: it counts only where nothing else stands behind the deck.)
  const walked = there.filter((o) => o.kind !== "garage");
  const marks = (walked.length ? walked : there).map((o) => o.sillFt - (o.kind === "window" ? UNDER_SILL_FT : UNDER_DOOR_FT));
  return marks.length ? Math.min(...marks) : null;
}

/**
 * The lowest the deck can stand, ft, clear OVER the ground floor behind it — a second-storey deck: a frame's depth
 * above the highest head there. Null when nothing of the ground floor stands behind the deck.
 */
export function overDeckFt(house: Pick<HouseDesign, "openings" | "raisedFt" | "eaveHeightFt">, widthFt: number): number | null {
  const eave = house.eaveHeightFt !== undefined ? house.eaveHeightFt - (house.raisedFt ?? 0) : null;
  const heads = asRead(house)
    .filter((o) => behindDeck(o, widthFt) && (o.kind === "window" ? !isUpperWindow(o, eave) : o.sillFt < GROUND_DOOR_FT))
    .map((o) => o.sillFt + o.heightFt);
  return heads.length ? Math.max(...heads) + FRAME_FT : null;
}

/**
 * How far the house should stand above where the photo showed it, for a deck `deckFt` high and `widthFt` wide along
 * the wall: the deck's height over the house's floor when the deck would cover a door or a window it stands in front
 * of — its boards higher than an inch under a door's threshold (or a garage door's foot), or nearer than four inches
 * under a window's sill — and nothing when it covers none: at or under the door, or clear over everything (the
 * opening's head a frame's depth under the boards), or under a door of the floor above (more than four feet up).
 * Whole inches, never more than the limit or than the wall and its windows can go.
 */
export function wantedRaiseFt(house: Pick<HouseDesign, "openings" | "raisedFt" | "eaveHeightFt">, widthFt: number, deckFt: number): number {
  const list = asRead(house);
  if (!list.length) return 0;
  const covered = list.some((o) => {
    if (!behindDeck(o, widthFt)) return false;
    if (o.sillFt + o.heightFt <= deckFt - FRAME_FT + 1e-6) return false;
    if (isDoor(o) && o.sillFt - deckFt > GROUND_DOOR_FT) return false;
    return o.kind === "window" ? o.sillFt < deckFt + UNDER_SILL_FT - 1e-6 : o.sillFt < deckFt + UNDER_DOOR_FT - 1e-6;
  });
  if (!covered) return 0;
  const raised = house.raisedFt ?? 0;
  const room = Math.min(RAISE_LIMIT_FT, OPENING_LIMITS.sillFt.max - Math.max(...list.map((o) => o.sillFt)), house.eaveHeightFt !== undefined ? 60 - (house.eaveHeightFt - raised) : RAISE_LIMIT_FT);
  return Math.max(0, Math.min(inches(deckFt - houseFloorFt(house)), Math.floor(room * 12))) / 12;
}

/**
 * The design with its house where this deck needs it: raised to the deck's floor, or back on the ground the photo
 * showed. The same design comes back when nothing is to move.
 */
export function settleHouseRaise(design: DeckDesign): DeckDesign {
  const house = design.house;
  const was = house.raisedFt ?? 0;
  const onHouse = hasDeck(design) && design.placement !== "detached";
  const want = onHouse && house.openings ? wantedRaiseFt(house, design.shape.widthFt, design.heightIn / 12) : 0;
  const by = inches(want) - inches(was);
  if (!by) return design;
  // (to the thousandth of an inch: a sill the photo gave between two inches comes back the same when the house does)
  const up = (ft: number) => Math.round((ft * 12 + by) * 1000) / 12000;
  const next: HouseDesign = { ...house };
  if (house.openings) next.openings = house.openings.map((o) => (o.floor ? o : { ...o, sillFt: Math.min(OPENING_LIMITS.sillFt.max, Math.max(OPENING_LIMITS.sillFt.min, up(o.sillFt))) }));
  if (house.eaveHeightFt !== undefined) next.eaveHeightFt = Math.min(60, Math.max(4, up(house.eaveHeightFt)));
  if (house.covers) next.covers = house.covers.map((c) => ({ ...c, heightFt: Math.min(COVER_LIMITS.heightFt.max, Math.max(COVER_LIMITS.heightFt.min, up(c.heightFt))) }));
  if (want > 0) next.raisedFt = toInchFt(want);
  else delete next.raisedFt;
  return { ...design, house: next };
}
