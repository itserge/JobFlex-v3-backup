// THE WALL'S WINDOWS AND DOORS, SET BY HAND IN THE 3D (2026-11-15) — pure.
//
// The owner: "if I'm building the wall on the map drawing and it shows up on the 3D, give me an option to double click
// on the window and move it anywhere I want it. If it's a sliding door, I can double click and change the sliding door
// for a triple sliding door, 4 doors, or a single regular door. Same thing for the windows. When I click it, it gets
// live, and I can move it right on the 3D wall where I want it, and also make the size… If the handrail ends up right
// in the middle of the window, I'll just click on the window and move it a little bit to the right or to the left.
// If I'm just showing the client on an example how their deck is going to look and I'm trying to make the back wall
// look nice, I can play around with this. Or if it's the exact wall, I can set it up the way that wall is in real,
// with the doors and windows — when I don't have a back wall picture. Make it super smart."
//
// A house without a photo draws its windows and doors by rule (lib/deck/house houseScene). The first move by hand
// turns that wall into a list — the very openings the rule drew, each with its name — and marks it a SKETCH
// (house.openingsSketch): drawn as set, but the deck is not checked against it until the contractor says these are the
// real doors and windows. A wall built from a photo is a list already, and stays real.
//
// What moves how:
//   · ALONG THE WALL, anywhere on the part of the wall it stands in; put onto another it lands beside it (their casings
//     keep their room). A door gives way only to another door: a window in a door's way is cut back in the picture.
//   · UP AND DOWN: a window, between the ground and the wall's top. A door stands on a floor — the deck's, or the lower
//     floor of a double deck (the ground where there is none): pulled up or down it goes to the nearer one. Either
//     FOLLOWS its floor afterwards: change the deck's height and the door stays on its boards (HouseOpening.floor).
//   · ITS SIZE: wider, narrower, taller, shorter — to the inch, within what its kind allows.
//   · WHAT IT IS: a door is swapped for a single door, a double door, or a sliding door of 2, 3 or 4 panels; a window
//     for a single, double or triple one. It keeps its middle and takes that kind's usual width, and the larger wins:
//     what it grows over is cut back or left out of the picture (still on the list — it comes back when this shrinks).
// Each returns the patch to the design, or null where nothing can be done.
import { DOOR_CHOICES, OPENING_LIMITS, WINDOW_CHOICES, houseScene, resolveOpenings, ruleOpenings, toInchFt, wallParts, type DrawnOpening, type HouseOpening, type HouseSceneCtx, type OpeningChoice, type OpeningFloors, type OpeningKind } from "./house";
import type { DeckDesign, DeckShape } from "./design";
import type { DeckPatch } from "./checks";
import type { DeckStructure } from "./structure";

/** A door's usual height, ft (6 ft 8 in.); the narrowest each kind goes, ft; the wall left between two openings side by side and one over the other, ft. */
export const DOOR_HEIGHT_FT = 80 / 12;
const MIN_WIDTH_FT: Record<OpeningKind, number> = { window: 1, door: 2, slider: 4, garage: 6 };
const GAP_FT = { side: 0.5, over: 0.25 } as const;
/** A new window's sill above the floor it looks onto, and its height, ft. */
const WINDOW_UP_FT = 3;
const WINDOW_HEIGHT_FT = 4;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** The floors an opening can stand on: the deck's, and a double deck's lower floor. */
export function openingFloors(design: Pick<DeckDesign, "heightIn" | "lower">): OpeningFloors {
  return { deckFt: design.heightIn / 12, lowerFt: design.lower.on && design.lower.place === "under" ? design.lower.heightIn / 12 : null };
}

/** The house's windows and doors the deck is CHECKED against: the real ones, each where it stands now — none for a wall drawn by rule or arranged by hand as a picture. */
export function realOpenings(design: Pick<DeckDesign, "house" | "heightIn" | "lower">): HouseOpening[] | null {
  const h = design.house;
  return h.openings && !h.openingsSketch ? resolveOpenings(h.openings, openingFloors(design)) : null;
}

/** The longest stretch of a frame's back edge that lies on the house line, in. */
const mainBack = (frame: NonNullable<DeckStructure["frame"]>) => frame.edges.filter((e) => e.house && e.side === "back" && Math.abs(e.y0) < 0.01).sort((a, b) => b.lengthIn - a.lengthIn)[0] ?? null;

/** What a deck's house is drawn from and against (the 3D's own): null for a deck off the house, or a roof with no deck under it. */
export function houseDrawn(s: DeckStructure): { shape: DeckShape; ctx: HouseSceneCtx } | null {
  const { design, frame, roof } = s;
  if (!frame || design.placement === "detached") return null;
  const heightIn = frame.surfaceIn;
  const peakIn = Math.max(heightIn, roof?.peakIn ?? 0);
  const main = mainBack(frame);
  const low = s.lower && s.lower.place === "under" ? s.lower : null;
  const lowMain = low ? mainBack(low.frame) : null;
  return {
    shape: design.shape,
    ctx: {
      deckHeightFt: heightIn / 12,
      peakFt: peakIn / 12,
      mainEdge: main ? { x0: main.x0 / 12, x1: main.x1 / 12 } : null,
      // The guard's height over the boards, where the deck has one: the windows drawn by rule keep clear of where its
      // side rails meet the wall (lib/deck/house houseScene, 2026-11-21).
      ...(s.rails.on ? { railFt: s.rails.heightIn / 12 } : {}),
      // The lower floor of a double deck: its boards, and its own back edge along the house.
      lower: low ? { floorFt: low.frame.surfaceIn / 12, x0: (low.offsetXIn + (lowMain ? lowMain.x0 : 0)) / 12, x1: (low.offsetXIn + (lowMain ? lowMain.x1 : low.design.shape.widthFt * 12)) / 12 } : null,
    },
  };
}

/** The wall's windows and doors as they stand now: the list they are edited as, and each as it is drawn (cut back or left out where two meet). */
export function wallOpenings(s: DeckStructure): { list: HouseOpening[]; drawn: DrawnOpening[]; byRule: boolean; sketch: boolean } | null {
  const d = houseDrawn(s);
  if (!d) return null;
  const house = s.design.house;
  const list = house.openings ? resolveOpenings(house.openings, openingFloors(s.design)) : ruleOpenings(d.shape, house, d.ctx);
  return { list, drawn: houseScene(d.shape, house, d.ctx).openingsAt ?? [], byRule: !house.openings, sketch: !house.openings || house.openingsSketch === true };
}

/** Which family an opening is swapped within, and what it can become. */
export function openingChoices(kind: OpeningKind): readonly OpeningChoice[] {
  return kind === "window" ? WINDOW_CHOICES : kind === "garage" ? [] : DOOR_CHOICES;
}

/** The patch that writes the list back: a wall drawn by rule becomes a sketch; a photo's wall stays real. */
function write(s: DeckStructure, list: HouseOpening[], sketch: boolean): DeckPatch {
  void s;
  return { house: { openings: list.slice(0, OPENING_LIMITS.count), ...(sketch ? { openingsSketch: true } : {}) } };
}

/** The rectangle an opening takes on the wall, ft. */
const rect = (o: HouseOpening) => ({ x0: o.xFt - o.widthFt / 2, x1: o.xFt + o.widthFt / 2, y0: o.sillFt, y1: o.sillFt + o.heightFt });
/** Clear of every other opening: a casing's room between two side by side, a band's between one over the other. */
function clear(list: readonly HouseOpening[], o: HouseOpening, only?: (k: HouseOpening) => boolean): boolean {
  const r = rect(o);
  return list.every((k) => {
    if (k.id === o.id || (only && !only(k))) return true;
    const q = rect(k);
    return Math.min(r.x1, q.x1) - Math.max(r.x0, q.x0) <= -(GAP_FT.side - 0.05) || Math.min(r.y1, q.y1) - Math.max(r.y0, q.y0) <= -(GAP_FT.over - 0.05);
  });
}

/** Held inside the part of the wall its middle stands over (a hand's width off each end), and under the wall's top. */
function onWall(s: DeckStructure, d: { shape: DeckShape; ctx: HouseSceneCtx }, o: HouseOpening, wallTopFt: number): HouseOpening {
  const parts = wallParts(s.design.house, d.shape);
  const all = { x0: Math.min(...parts.map((p) => p.x0)), x1: Math.max(...parts.map((p) => p.x1)) };
  const mid = clamp(o.xFt, all.x0 + 0.5, all.x1 - 0.5);
  const p = parts.find((q) => mid >= q.x0 - 1e-6 && mid <= q.x1 + 1e-6) ?? parts[0];
  const room = Math.max(MIN_WIDTH_FT[o.kind], p.x1 - p.x0 - 0.5);
  const widthFt = toInchFt(clamp(o.widthFt, MIN_WIDTH_FT[o.kind], Math.min(OPENING_LIMITS.widthFt.max, room)));
  const xFt = toInchFt(clamp(mid, p.x0 + 0.25 + widthFt / 2, Math.max(p.x0 + 0.25 + widthFt / 2, p.x1 - 0.25 - widthFt / 2)));
  const heightFt = toInchFt(clamp(o.heightFt, OPENING_LIMITS.heightFt.min, Math.min(OPENING_LIMITS.heightFt.max, Math.max(1, wallTopFt - 0.6 - (o.kind === "window" ? 0.5 : o.sillFt)))));
  const sillFt = toInchFt(clamp(o.sillFt, 0, Math.max(0, wallTopFt - 0.6 - heightFt)));
  return { ...o, xFt, widthFt, heightFt, sillFt };
}

/** Its sill kept as "so far above its floor" where it stands on one (so it follows that floor). */
function anchored(o: HouseOpening, floors: OpeningFloors): HouseOpening {
  if (!o.floor) return o;
  const at = o.floor === "deck" ? floors.deckFt : (floors.lowerFt ?? 0);
  const up = o.sillFt - at;
  if (up < -0.02) {
    // Below the floor it stood on: it is on the wall by its own height now.
    const { floor: _f, upFt: _u, ...rest } = o;
    void _f;
    void _u;
    return rest;
  }
  return { ...o, upFt: toInchFt(Math.max(0, up)) };
}

/** A door goes to the nearer floor: the deck's, or the lower floor of a double deck (the ground where there is none). */
function doorFloor(o: HouseOpening, sillFt: number, floors: OpeningFloors): HouseOpening {
  const low = floors.lowerFt ?? 0;
  const floor: "deck" | "lower" = Math.abs(sillFt - floors.deckFt) <= Math.abs(sillFt - low) ? "deck" : "lower";
  return { ...o, floor, upFt: 0, sillFt: toInchFt(floor === "deck" ? floors.deckFt : low) };
}

/**
 * WHERE IT LANDS: where it was put when that is clear — else the nearest clear place along the wall, an inch at a time
 * up to 12 ft either way, looked for first on the `from` side. A door gives way only to another door (a window in a
 * door's way is the one cut back in the picture), a window to everything. `keep` holds it to a stretch of the wall.
 */
function beside(s: DeckStructure, d: { shape: DeckShape; ctx: HouseSceneCtx }, list: readonly HouseOpening[], o: HouseOpening, top: number, floors: OpeningFloors, from: 1 | -1, keep?: (c: HouseOpening) => boolean, reachIn = 144): HouseOpening | null {
  const inWay = o.kind === "window" ? undefined : (k: HouseOpening) => k.kind !== "window";
  if (clear(list, o, inWay) && (!keep || keep(o))) return o;
  for (let i = 1; i <= reachIn; i++) {
    for (const side of [from, -from]) {
      const x = o.xFt + (side * i) / 12;
      const cand = anchored(onWall(s, d, { ...o, xFt: x }, top), floors);
      // (Held back by the wall's end: no place there.)
      if (Math.abs(cand.xFt - x) > 0.011 || (keep && !keep(cand))) continue;
      if (clear(list, cand, inWay)) return cand;
    }
  }
  return null;
}

export interface OpeningChange {
  /** Its middle along the house, ft from the deck's left end. */
  xFt?: number;
  /** Its sill (a door: where it was pulled to — it goes to the nearer floor), ft above the ground. */
  sillFt?: number;
  widthFt?: number;
  heightFt?: number;
  /** What it becomes: an OpeningChoice's key ("slider3", "door2", "window2"…). */
  choice?: string;
}

/** MOVED, SIZED OR SWAPPED by hand. */
export function editOpening(s: DeckStructure, id: string, change: OpeningChange): DeckPatch | null {
  const d = houseDrawn(s);
  const now = wallOpenings(s);
  if (!d || !now) return null;
  const o = now.list.find((q) => q.id === id);
  if (!o) return null;
  const floors = openingFloors(s.design);
  const top = houseScene(d.shape, s.design.house, d.ctx).heightFt;
  const num = (v: number | undefined) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  let next: HouseOpening = { ...o };
  const pick = change.choice ? openingChoices(o.kind).find((c) => c.key === change.choice) : undefined;
  if (change.choice && !pick) return null;
  if (pick) {
    next = { ...next, kind: pick.kind, panels: pick.panels, widthFt: pick.widthFt, ...(pick.kind !== "window" && o.kind === "garage" ? { heightFt: DOOR_HEIGHT_FT } : {}) };
  }
  if (num(change.widthFt) !== undefined) next.widthFt = num(change.widthFt)!;
  if (num(change.heightFt) !== undefined) next.heightFt = num(change.heightFt)!;
  if (num(change.xFt) !== undefined) next.xFt = num(change.xFt)!;
  if (num(change.sillFt) !== undefined) {
    if (next.kind === "window") next.sillFt = Math.max(0.25, num(change.sillFt)!);
    else next = doorFloor(next, num(change.sillFt)!, floors);
  }
  // (As asked, before the wall holds it in: a size that stops at its neighbour is looked for between what it was and this.)
  const asked = { ...next };
  next = anchored(onWall(s, d, next, top), floors);
  // WHO GIVES WAY. A swap takes its kind's width as asked: the larger opening wins, and what it covers is cut back or
  // left out of the picture (still on the list: it comes back when this one shrinks). A size pulled by hand stops at
  // the next opening. A MOVE lands beside what is in its way — the nearest clear place along the wall to where it was
  // put, looked for first on the side it came from; a door gives way only to another door (a window in a door's way
  // is the one cut back), a window to everything.
  const moved = num(change.xFt) !== undefined || num(change.sillFt) !== undefined;
  const sized = num(change.widthFt) !== undefined || num(change.heightFt) !== undefined;
  if (!pick && sized && !clear(now.list, next)) {
    let lo = 0;
    let hi = 1;
    const mix = (from: number, to: number, t: number) => from + (to - from) * t;
    const at = (t: number) => anchored(onWall(s, d, { ...asked, xFt: mix(o.xFt, asked.xFt, t), sillFt: mix(o.sillFt, asked.sillFt, t), widthFt: mix(o.widthFt, asked.widthFt, t), heightFt: mix(o.heightFt, asked.heightFt, t) }, top), floors);
    for (let k = 0; k < 10; k++) {
      const t = (lo + hi) / 2;
      if (clear(now.list, at(t))) lo = t;
      else hi = t;
    }
    next = at(lo);
  } else if (!pick && moved && !sized) {
    const found = beside(s, d, now.list, next, top, floors, o.xFt >= next.xFt ? 1 : -1);
    if (!found) return null;
    next = found;
  }
  if (next.xFt === o.xFt && next.sillFt === o.sillFt && next.widthFt === o.widthFt && next.heightFt === o.heightFt && next.kind === o.kind && next.panels === o.panels && next.floor === o.floor && !now.byRule) return null;
  return write(s, now.list.map((q) => (q.id === id ? next : q)), now.sketch);
}

/** TAKEN OFF the wall. */
export function removeOpening(s: DeckStructure, id: string): DeckPatch | null {
  const now = wallOpenings(s);
  if (!now || !now.list.some((q) => q.id === id)) return null;
  return write(s, now.list.filter((q) => q.id !== id), now.sketch);
}

/**
 * ONE MORE on the wall: a door stands on the deck's floor, a window with its sill 3 ft above it — at `xFt`, or the first
 * clear place from the deck's middle outward.
 */
export function addOpening(s: DeckStructure, choiceKey: string, xFt?: number): { patch: DeckPatch; id: string } | null {
  const d = houseDrawn(s);
  const now = wallOpenings(s);
  const pick = [...DOOR_CHOICES, ...WINDOW_CHOICES].find((c) => c.key === choiceKey);
  if (!d || !now || !pick || now.list.length >= OPENING_LIMITS.count) return null;
  const floors = openingFloors(s.design);
  const top = houseScene(d.shape, s.design.house, d.ctx).heightFt;
  let n = now.list.length + 1;
  while (now.list.some((q) => q.id === `h${n}`)) n++;
  const base: HouseOpening = pick.kind === "window" ? { id: `h${n}`, kind: "window", xFt: 0, widthFt: pick.widthFt, heightFt: WINDOW_HEIGHT_FT, sillFt: floors.deckFt + WINDOW_UP_FT, panels: pick.panels, floor: "deck", upFt: WINDOW_UP_FT } : { id: `h${n}`, kind: pick.kind, xFt: 0, widthFt: pick.widthFt, heightFt: DOOR_HEIGHT_FT, sillFt: floors.deckFt, panels: pick.panels, floor: "deck", upFt: 0 };
  const mid = s.design.shape.widthFt / 2;
  const tries = typeof xFt === "number" && Number.isFinite(xFt) ? [xFt] : Array.from({ length: 121 }, (_, i) => mid + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.5);
  for (const x of tries) {
    const made = anchored(onWall(s, d, { ...base, xFt: x }, top), floors);
    if (Math.abs(made.xFt - x) > 0.26 && tries.length > 1) continue;
    if (clear(now.list, made)) return { patch: write(s, [...now.list, made], now.sketch), id: made.id };
  }
  return null;
}

/** How near a middle or a column must be for a new one to go to it, ft (9 in.). */
const MAGNET_FT = 0.75;
/** How far above or below a row of windows a click still means that row, ft. */
const ROW_REACH_FT = 2.5;
/** How far from the click a new one may land when its place is taken, in. */
const CLICK_REACH_IN = 60;

/**
 * PUT WHERE THE WALL WAS CLICKED (2026-11-15 — the owner: "when I want to add a door or a window, I just select door or
 * window and click on the wall where it's supposed to be, and you find the right spot — in line with the deck if it's
 * a door, or in line with the window — and then I can move it or adjust the size. Make it smart."). `xFt` along the
 * house, `zFt` up the wall: where the click landed.
 *   · A DOOR stands on a floor: the deck's where the click is over the deck's stretch of the wall, a double deck's
 *     lower floor where it is over that one's — over both, the floor whose doorway the click's height is in — and the
 *     ground beside them. It is kept wholly on that floor's stretch (a door by the deck's end opens onto the deck, not
 *     past it) and goes to the stretch's middle when put within 9 in. of it.
 *   · A WINDOW lines up with the row it was clicked in: the sill and the height of the nearest window whose height the
 *     click is at — or, clicked between rows, of the nearer row within 2½ ft. With no row near, its middle goes under
 *     the pointer — its sill 3 ft above a floor when that is within a foot. Within 9 in. of the middle of a window of another row, it goes over or under that one.
 *   · Put onto another opening, it lands beside it, as a move does — within 5 ft of the click; with no room there,
 *     nothing is added (null).
 */
export function addOpeningAt(s: DeckStructure, choiceKey: string, xFt: number, zFt: number): { patch: DeckPatch; id: string } | null {
  const d = houseDrawn(s);
  const now = wallOpenings(s);
  const pick = [...DOOR_CHOICES, ...WINDOW_CHOICES].find((c) => c.key === choiceKey);
  if (!d || !now || !pick || now.list.length >= OPENING_LIMITS.count || !Number.isFinite(xFt) || !Number.isFinite(zFt)) return null;
  const floors = openingFloors(s.design);
  const top = houseScene(d.shape, s.design.house, d.ctx).heightFt;
  let n = now.list.length + 1;
  while (now.list.some((q) => q.id === `h${n}`)) n++;
  const id = `h${n}`;
  let base: HouseOpening;
  let keep: ((c: HouseOpening) => boolean) | undefined;
  if (pick.kind === "window") {
    // The row it was clicked in — or, clicked between two rows (within 2½ ft of one), the nearer row: a window between
    // the rows of a wall would line up with nothing.
    const off = (o: DrawnOpening) => (zFt < o.sill - 0.5 ? o.sill - 0.5 - zFt : zFt > o.sill + o.h + 0.5 ? zFt - (o.sill + o.h + 0.5) : 0);
    const row = now.drawn.filter((o) => o.kind === "window" && off(o) <= ROW_REACH_FT).sort((a, b) => off(a) - off(b) || Math.abs(a.x - xFt) - Math.abs(b.x - xFt))[0];
    if (row) {
      const of = now.list.find((q) => q.id === row.id);
      base = { id, kind: "window", xFt, widthFt: pick.widthFt, heightFt: row.h, sillFt: row.sill, panels: pick.panels, ...(of?.floor ? { floor: of.floor, upFt: of.upFt ?? 0 } : {}) };
    } else {
      let sillFt = Math.max(0.5, zFt - WINDOW_HEIGHT_FT / 2);
      let stands: { floor: "deck" | "lower"; upFt: number } | null = null;
      for (const [floor, at] of [["deck", floors.deckFt], ["lower", floors.lowerFt ?? 0]] as const) {
        if (Math.abs(sillFt - (at + WINDOW_UP_FT)) <= 1) {
          sillFt = at + WINDOW_UP_FT;
          stands = { floor, upFt: WINDOW_UP_FT };
          break;
        }
      }
      base = { id, kind: "window", xFt, widthFt: pick.widthFt, heightFt: WINDOW_HEIGHT_FT, sillFt, panels: pick.panels, ...(stands ?? {}) };
    }
    const column = now.drawn.filter((o) => o.kind === "window" && Math.abs(o.x - xFt) <= MAGNET_FT && (o.sill + o.h <= base.sillFt + 0.01 || o.sill >= base.sillFt + base.heightFt - 0.01)).sort((a, b) => Math.abs(a.x - xFt) - Math.abs(b.x - xFt))[0];
    if (column) base.xFt = column.x;
  } else {
    const half = pick.widthFt / 2;
    const stretches: Array<{ floor: "deck" | "lower"; at: number; x0: number; x1: number }> = [
      ...(d.ctx.mainEdge ? [{ floor: "deck" as const, at: floors.deckFt, x0: d.ctx.mainEdge.x0, x1: d.ctx.mainEdge.x1 }] : []),
      ...(d.ctx.lower ? [{ floor: "lower" as const, at: d.ctx.lower.floorFt, x0: d.ctx.lower.x0, x1: d.ctx.lower.x1 }] : []),
    ].filter((f) => f.x1 - f.x0 >= pick.widthFt + 0.5 && xFt >= f.x0 - half && xFt <= f.x1 + half);
    const on = stretches.find((f) => zFt >= f.at - 0.5 && zFt <= f.at + DOOR_HEIGHT_FT + 0.5) ?? stretches.filter((f) => f.at <= zFt + 0.5).sort((a, b) => b.at - a.at)[0] ?? stretches.sort((a, b) => Math.abs(a.at - zFt) - Math.abs(b.at - zFt))[0];
    if (on) {
      const mid = (on.x0 + on.x1) / 2;
      const x = Math.abs(xFt - mid) <= MAGNET_FT ? mid : clamp(xFt, on.x0 + 0.25 + half, on.x1 - 0.25 - half);
      base = { id, kind: pick.kind, xFt: x, widthFt: pick.widthFt, heightFt: DOOR_HEIGHT_FT, sillFt: on.at, panels: pick.panels, floor: on.floor, upFt: 0 };
      keep = (c) => c.xFt - c.widthFt / 2 >= on.x0 + 0.2 && c.xFt + c.widthFt / 2 <= on.x1 - 0.2;
    } else {
      // Beside the deck: a door at the ground (on the wall by its own height: no floor of the deck's to follow).
      base = { id, kind: pick.kind, xFt, widthFt: pick.widthFt, heightFt: DOOR_HEIGHT_FT, sillFt: 0, panels: pick.panels };
    }
  }
  const put = anchored(onWall(s, d, base, top), floors);
  // (Within 5 ft of the click: a place farther off is not where it was put — nothing is added, and the studio says so.)
  const made = beside(s, d, now.list, put, top, floors, -1, keep, CLICK_REACH_IN) ?? (keep ? beside(s, d, now.list, put, top, floors, -1, undefined, CLICK_REACH_IN) : null);
  if (!made) return null;
  return { patch: write(s, [...now.list, made], now.sketch), id };
}

/** "These are the real doors and windows" (the deck is checked against them) — or a picture again. */
export function openingsReal(s: DeckStructure, real: boolean): DeckPatch | null {
  const now = wallOpenings(s);
  if (!now) return null;
  return { house: { openings: now.list, openingsSketch: real ? undefined : true } };
}
