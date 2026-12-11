"use client";
// CLOSETS, IN THE BROWSER — where the sheets are. For every floor-plan sheet: the closets it letters (from the PDF's
// text layer) and the ones the reader found (lib/plans/closets), each looked up on the sheet, drawn sharp
// (lib/plans/pdfClient crop) and measured off the drawing at the scale written under it (lib/plans/spaceTrace).
// Nothing here guesses a size: a closet whose walls the drawing does not close, or a sheet with no scale, is listed
// as found and not measured, and says why.
import type { PlanPage } from "./pdfClient";
import type { TextItem } from "./readPrompt";
import type { SheetRead } from "./sheet";
import { cellAt, outlineOf, traceSpaces, type Lettering, type SpaceOutline, type Trace } from "./spaceTrace";
import { CLOSET_KIND_WORD, closetContents, closetLabel, closetSized, doorTagWidth, feetInches, fitsKind, kindFromShape, otherRoom, parseScale, reachInShaped, roomName, sameCloset, type Closet, type ClosetDoor, type ClosetHint, type ClosetKind } from "./closets";

/** A piece of the sheet's lettering, in inches from the sheet's top-left corner. */
type Placed = { str: string; cx: number; cy: number; dx: number; dy: number; halfLong: number; halfHigh: number };

function placedText(items: TextItem[]): Placed[] {
  const out: Placed[] = [];
  for (const t of items) {
    if (!t.at || !t.dir || !t.len || !t.high) continue;
    const [dx, dy] = t.dir;
    // The letters stand "up" from the baseline: to the left of the reading direction on a sheet whose y runs down.
    const cx = (t.at[0] + (dx * t.len) / 2 + (dy * t.high) / 2) / 72;
    const cy = (t.at[1] + (dy * t.len) / 2 - (dx * t.high) / 2) / 72;
    out.push({ str: t.str.replace(/\s+/g, " ").trim(), cx, cy, dx, dy, halfLong: t.len / 144, halfHigh: t.high / 144 });
  }
  return out;
}

/**
 * Lettering as it reads. A CAD export often writes one tag as several runs — `4'-0"`, `X`, `6'-8"` side by side for
 * the door tag 4'-0"X6'-8" — and a tag is only a door's size when it is read whole. Runs on one line, one after
 * another with no more than a letter's height between them, are one piece of lettering.
 */
function joinRuns(items: Placed[]): Placed[] {
  const used = new Set<number>();
  const out: Placed[] = [];
  // Along a run's own line: where it starts and ends.
  const span = (t: Placed) => {
    const mid = t.cx * t.dx + t.cy * t.dy;
    return [mid - t.halfLong, mid + t.halfLong] as const;
  };
  for (let i = 0; i < items.length; i++) {
    if (used.has(i)) continue;
    used.add(i);
    const line = [items[i]];
    const head = items[i];
    let grown = true;
    while (grown && line.length < 8) {
      grown = false;
      let lo = Infinity;
      let hi = -Infinity;
      for (const t of line) {
        const mid = t.cx * head.dx + t.cy * head.dy;
        lo = Math.min(lo, mid - t.halfLong);
        hi = Math.max(hi, mid + t.halfLong);
      }
      for (let j = 0; j < items.length; j++) {
        if (used.has(j)) continue;
        const t = items[j];
        if (t.dx * head.dx + t.dy * head.dy < 0.98) continue;
        const high = Math.max(head.halfHigh, t.halfHigh) * 2;
        // Lettering of one size: a drawing's number stands beside its scale ("3" then 1/4" = 1'-0") a size bigger,
        // and read as one they are three and a quarter inches to the foot.
        if (Math.max(head.halfHigh, t.halfHigh) > Math.min(head.halfHigh, t.halfHigh) * 1.3) continue;
        // On the same line (across it), and touching the line so far (along it).
        if (Math.abs(-(t.cx - head.cx) * head.dy + (t.cy - head.cy) * head.dx) > high * 0.45) continue;
        const [a, b] = span({ ...t, dx: head.dx, dy: head.dy });
        if (a > hi + high * 1.1 || b < lo - high * 1.1) continue;
        used.add(j);
        line.push(t);
        grown = true;
      }
    }
    if (line.length === 1) {
      out.push(head);
      continue;
    }
    line.sort((p, q) => p.cx * head.dx + p.cy * head.dy - (q.cx * head.dx + q.cy * head.dy));
    let lo = Infinity;
    let hi = -Infinity;
    let str = "";
    let last = -Infinity;
    for (const t of line) {
      const [a, b] = span({ ...t, dx: head.dx, dy: head.dy });
      // A word space where the drafter left one.
      str += last > -Infinity && a - last > head.halfHigh * 0.7 ? ` ${t.str}` : t.str;
      last = b;
      lo = Math.min(lo, a);
      hi = Math.max(hi, b);
    }
    const mid = (lo + hi) / 2;
    const off = mid - (head.cx * head.dx + head.cy * head.dy);
    out.push({ str: str.replace(/\s+/g, " ").trim(), cx: head.cx + head.dx * off, cy: head.cy + head.dy * off, dx: head.dx, dy: head.dy, halfLong: (hi - lo) / 2, halfHigh: Math.max(...line.map((t) => t.halfHigh)) });
  }
  return out;
}

/** A drawing on the sheet: its scale, where the scale is written, and the title beside it ("SECOND FLOOR"). */
type Drawing = { title: string | null; scale: string; inPerFt: number; x: number; y: number; /** Read off the sheet by the reader, not lettered in the file. */ read: boolean };

function drawingsOf(text: Placed[], sheetScale: string | null): Drawing[] {
  const out: Drawing[] = [];
  for (const t of text) {
    const inPerFt = t.str.length <= 40 ? parseScale(t.str) : null;
    if (!inPerFt) continue;
    // Its title: the nearest short lettering with a word in it, beside or above (a title sits over its scale).
    let title: string | null = null;
    let best = 1.6;
    for (const o of text) {
      if (o === t || o.str.length > 40 || !/[A-Za-z]{3,}/.test(o.str) || parseScale(o.str) || o.cy > t.cy + 0.15) continue;
      const d = Math.hypot(o.cx - t.cx, (o.cy - t.cy) * 1.5);
      if (d < best) {
        best = d;
        title = o.str;
      }
    }
    out.push({ title, scale: t.str, inPerFt, x: t.cx, y: t.cy, read: false });
  }
  // A scan has no text layer: the scale the sheet's reader wrote down stands for the whole sheet.
  if (!out.length && sheetScale) {
    const inPerFt = parseScale(sheetScale);
    if (inPerFt) out.push({ title: null, scale: sheetScale, inPerFt, x: 0, y: 0, read: true });
  }
  return out;
}

/** The drawing a spot belongs to: the nearest scale — one written BELOW the spot before one above it. */
function drawingFor(drawings: Drawing[], x: number, y: number): Drawing | null {
  let best: Drawing | null = null;
  let bestD = Infinity;
  for (const d of drawings) {
    const dist = Math.hypot(d.x - x, d.y - y) * (d.y >= y ? 1 : 2.2);
    if (dist < bestD) {
      bestD = dist;
      best = d;
    }
  }
  return best;
}

/** The dwelling unit lettered nearest ("UNIT B"), within about 25 ft on the drawing. */
function unitNear(text: Placed[], x: number, y: number, inPerFt: number): string | null {
  let best: string | null = null;
  let bestD = 25 * inPerFt;
  for (const t of text) {
    if (!/^UNIT\s*#?\s*[0-9A-Z]{1,3}$/i.test(t.str)) continue;
    const d = Math.hypot(t.cx - x, t.cy - y);
    if (d < bestD) {
      bestD = d;
      best = t.str;
    }
  }
  return best;
}

type Spot = {
  x: number;
  y: number;
  name: string;
  kind: ClosetKind;
  level: string | null;
  unit: string | null;
  room: string | null;
  foundBy: Closet["foundBy"];
  /** Found by a door's size tag alone (no letters, no reader): the closet is whichever side of that door is one. */
  doorFt?: number;
};

/** Sharp enough to tell a wall's pen from a fixture's, and about 72 pixels to the foot where the scale allows. */
function sharpness(inPerFt: number): number {
  return Math.max(216, Math.min(600, Math.round(72 / inPerFt)));
}
/** No picture wider than this is traced (a phone's canvas, and the seconds it takes): a big scale gets a shorter reach. */
const MAX_SIDE_PX = 2600;

/** A part of a sheet, drawn sharp and traced: looked at once, used for every spot that falls well inside it. */
type Look = { crop: NonNullable<Awaited<ReturnType<PlanPage["crop"]>>>; trace: Trace; ppi: number; ppf: number; reachFt: number; cxIn: number; cyIn: number };

/** A tagged door on the sheet that measured: its tag's width and what the drawing gives, for checking the scale. */
type ScalePair = { tag: string; tagFt: number; measuredFt: number; x: number; y: number };

type Measured = {
  outline: SpaceOutline;
  doors: ClosetDoor[];
  picture: string;
  pictureSize: [number, number];
  pictureOutline: Array<[number, number]>;
  /** Its middle on the sheet, inches. */
  cxIn: number;
  cyIn: number;
  /** The room on the far side of its door, by that room's own lettering; what is lettered inside the closet. */
  room: string | null;
  holds: ClosetKind | null;
};
type Missed = { why: string; /** There are walls round the spot: it is on a drawing, not in a legend or a schedule. */ onDrawing: boolean };

/**
 * The looks taken at one sheet. A new one is drawn and traced only when the spot is not well inside the last
 * (seven feet clear of its edges): door tags stand in clusters, and each look costs a second or two.
 */
function looksOf(page: PlanPage, text: Placed[], runs: Placed[], pairs: ScalePair[]) {
  let last: Look | null = null;
  const free = () => {
    last?.crop.free();
    last = null;
  };
  const at = async (drawing: Drawing, x: number, y: number, wantFt: number): Promise<Look | null> => {
    const ppi = sharpness(drawing.inPerFt);
    const ppf = ppi * drawing.inPerFt;
    const reachFt = Math.min(wantFt, MAX_SIDE_PX / 2 / ppf);
    if (last && last.ppi === ppi && last.reachFt >= reachFt) {
      const inside = last.reachFt - Math.max(Math.abs(x - last.cxIn), Math.abs(y - last.cyIn)) / drawing.inPerFt;
      if (inside >= Math.min(7, last.reachFt * 0.6)) return last;
    }
    free();
    const crop = await page.crop({ cxIn: x, cyIn: y, sizeIn: 2 * reachFt * drawing.inPerFt, ppi });
    if (!crop) return null;
    const { w, h } = crop.gray;
    const lettering: Lettering[] = runs
      .filter((t) => Math.abs(t.cx - crop.x0In - w / ppi / 2) < w / ppi / 2 + t.halfLong && Math.abs(t.cy - crop.y0In - h / ppi / 2) < h / ppi / 2 + t.halfLong)
      .map((t) => ({ cx: (t.cx - crop.x0In) * ppi, cy: (t.cy - crop.y0In) * ppi, dx: t.dx, dy: t.dy, halfLong: t.halfLong * ppi, halfHigh: t.halfHigh * ppi }));
    let trace: Trace;
    try {
      trace = traceSpaces(crop.gray, { pxPerFt: ppf, pxPerInch: ppi, lettering });
    } catch (e) {
      crop.free();
      throw e;
    }
    last = { crop, trace, ppi, ppf, reachFt, cxIn: x, cyIn: y };
    // Every tagged door in this look that measured, for the scale check: the opening nearest a tag (within a foot
    // and a half), whatever its width came to.
    for (const t of text) {
      const tagFt = doorTagWidth(t.str);
      if (tagFt == null || pairs.some((p) => Math.hypot(p.x - t.cx, p.y - t.cy) < 0.02)) continue;
      const tx = (t.cx - crop.x0In) * ppi;
      const ty = (t.cy - crop.y0In) * ppi;
      if (tx < ppf || ty < ppf || tx > w - ppf || ty > h - ppf) continue;
      let best: number | null = null;
      let bestD = 1.6 * ppf;
      for (const o of trace.openings) {
        const d = Math.hypot((o.x0 + o.x1) / 2 - tx, (o.y0 + o.y1) / 2 - ty);
        if (d < bestD) {
          bestD = d;
          best = o.lengthPx / ppf;
        }
      }
      if (best != null) pairs.push({ tag: t.str, tagFt, measuredFt: best, x: t.cx, y: t.cy });
    }
    return last;
  };
  return { at, free };
}

async function measureSpot(looks: ReturnType<typeof looksOf>, spot: Spot, drawing: Drawing, text: Placed[]): Promise<Measured | Missed> {
  let miss: Missed = { why: "its walls could not be made out on the drawing", onDrawing: false };
  // Twelve feet either way shows most closets whole; a long one, or one found off-centre, gets twenty.
  for (const wantFt of [12, 20]) {
    const look = await looks.at(drawing, spot.x, spot.y, wantFt);
    if (!look) return { why: "this sheet is a picture with no size — its scale cannot be trusted", onDrawing: true };
    const { crop, trace, ppi, ppf } = look;
    const { w, h } = crop.gray;
    const sx = (spot.x - crop.x0In) * ppi;
    const sy = (spot.y - crop.y0In) * ppi;
    const inPx = text.map((t) => ({ t, x: Math.round((t.cx - crop.x0In) * ppi), y: Math.round((t.cy - crop.y0In) * ppi) })).filter((q) => q.x >= 0 && q.y >= 0 && q.x < w && q.y < h);
    const idAt = (x: number, y: number) => cellAt(trace, x, y, Math.round(0.25 * ppf));
    // A space that carries another room's name is that room: the bath the reader's point fell in, the bedroom a
    // closet's letters stand in when the drawing does not close the closet off from it.
    const named = (id: number): string | null => {
      for (const q of inPx) {
        const room = otherRoom(q.t.str);
        if (room && idAt(q.x, q.y) === id) return room;
      }
      return null;
    };
    const picked = spot.doorFt ? pickByDoor(trace, sx, sy, spot.doorFt, named) : pick(trace, sx, sy, spot.foundBy, spot.kind, named);
    if (!picked) {
      const here = cellAt(trace, sx, sy, Math.round(0.6 * ppf));
      const room = here ? named(here) : null;
      // Walls within about six feet: the spot is on a drawing (a label in a legend or a schedule has none round it).
      let walls = 0;
      const r = Math.round(6 * ppf);
      for (let y = Math.max(0, Math.round(sy) - r); y < Math.min(h, Math.round(sy) + r); y += 3) for (let x = Math.max(0, Math.round(sx) - r); x < Math.min(w, Math.round(sx) + r); x += 3) if (trace.wall[y * w + x]) walls++;
      miss = {
        why: room
          ? `the drawing does not close it off from the room lettered ${room}`
          : spot.foundBy === "label"
            ? "its walls are not closed off on the drawing (its door's opening could not be found)"
            : "no closed-off space was found at that spot",
        onDrawing: walls * 9 >= 0.012 * (2 * r) * (2 * r),
      };
      // A bigger look will not close a wall the drawing leaves open — unless the space ran off the picture.
      if (spot.doorFt || look.reachFt < wantFt || !openAt(trace, sx, sy)) break;
      continue;
    }
    const outline = picked.outline;
    const tags = text
      .map((t) => ({ t, width: doorTagWidth(t.str) }))
      .filter((q): q is { t: Placed; width: number } => q.width != null)
      .map((q) => ({ str: q.t.str, width: q.width, x: (q.t.cx - crop.x0In) * ppi, y: (q.t.cy - crop.y0In) * ppi }));
    const doors: ClosetDoor[] = outline.openings.map((o) => {
      // The tag lettered nearest this opening, within a foot and a half, whose size fits it (a pair of doors is
      // tagged with one leaf's size as often as with the opening's).
      let tag: string | null = null;
      let best = 1.6 * ppf;
      for (const g of tags) {
        const d = Math.hypot(g.x - o.atPx[0], g.y - o.atPx[1]);
        const fits = Math.abs(g.width - o.widthFt) <= 0.45 || Math.abs(g.width * 2 - o.widthFt) <= 0.6;
        if (d < best && fits) {
          best = d;
          tag = g.str;
        }
      }
      return { widthFt: o.widthFt, tag, x0: o.x0, y0: o.y0, x1: o.x1, y1: o.y1 };
    });
    // What the sheet letters inside it (W/D, WH)…
    let holds: ClosetKind | null = null;
    for (const q of inPx) {
      const kind = closetContents(q.t.str);
      if (kind && idAt(q.x, q.y) === picked.id && (kind === "laundry" || !holds)) holds = kind;
    }
    // …and the room its door opens to: the lettering standing in the space on the far side of an opening. Only
    // when that space carries one room's name: where the drawing leaves two rooms open to each other (a hall running
    // into a bath), the nearer name is as likely the wrong one, and none is given.
    const across = new Set<string>();
    for (const o of outline.openings) {
      const far = trace.openings
        .map((p) => ({ p, d: Math.hypot((p.x0 + p.x1) / 2 - o.atPx[0], (p.y0 + p.y1) / 2 - o.atPx[1]) }))
        .sort((a, b) => a.d - b.d)[0]?.p;
      if (!far) continue;
      const len = Math.hypot(far.x1 - far.x0, far.y1 - far.y0) || 1;
      const nx = -(far.y1 - far.y0) / len;
      const ny = (far.x1 - far.x0) / len;
      for (const sign of [1, -1]) {
        const other = cellAt(trace, o.atPx[0] + nx * sign * (far.halfPx + 0.5 * ppf), o.atPx[1] + ny * sign * (far.halfPx + 0.5 * ppf), 4);
        if (!other || other === picked.id) continue;
        for (const q of inPx) {
          const name = roomName(q.t.str);
          if (name && idAt(q.x, q.y) === other) across.add(name.toUpperCase());
        }
      }
    }
    const room = across.size === 1 ? Array.from(across)[0] : null;
    // The picture: the closet with two feet of the sheet round it.
    const [bx0, by0, bx1, by1] = boxOf(outline);
    const pad = 2 * ppf;
    const px0 = Math.max(0, bx0 - pad);
    const py0 = Math.max(0, by0 - pad);
    const pw = Math.min(w, bx1 + pad) - px0;
    const ph = Math.min(h, by1 + pad) - py0;
    const k = Math.min(1, 900 / Math.max(pw, ph));
    return {
      outline,
      doors,
      picture: crop.picture(px0, py0, pw, ph, 900),
      pictureSize: [Math.round(pw * k), Math.round(ph * k)],
      pictureOutline: outline.pointsPx.map(([x, y]) => [(x - px0) * k, (y - py0) * k]),
      cxIn: crop.x0In + (bx0 + bx1) / 2 / ppi,
      cyIn: crop.y0In + (by0 + by1) / 2 / ppi,
      room,
      holds,
    };
  }
  return miss;
}

const boxOf = (o: SpaceOutline): [number, number, number, number] => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of o.pointsPx) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
};

/** The space at the spot runs off the picture (a bigger picture may show it whole). */
function openAt(t: Trace, x: number, y: number): boolean {
  const id = cellAt(t, x, y, Math.round(0.6 * t.pxPerFt));
  return !!id && !!t.cells.find((c) => c.id === id)?.open;
}

type Picked = { id: number; outline: SpaceOutline } | null;

/**
 * The closet at a spot. A lettered one is the space its letters stand in. The reader's point is only near: the space
 * it is in when that fits what the reader called it (a "reach-in" 14 ft by 11 is the bedroom the point fell in), else
 * the nearest space within about six feet that does. Never a space that carries another room's name.
 */
function pick(t: Trace, x: number, y: number, foundBy: Spot["foundBy"], kind: ClosetKind, named: (id: number) => string | null): Picked {
  const here = cellAt(t, x, y, Math.round(0.6 * t.pxPerFt));
  if (here && !named(here)) {
    const o = outlineOf(t, [here]);
    if (foundBy === "label" ? closetSized(o) : fitsKind(o, kind)) return { id: here, outline: o };
  }
  if (foundBy === "label") return null;
  const near = t.cells
    .filter((c) => !c.open && c.id !== here && c.areaPx >= 3 * t.pxPerFt * t.pxPerFt && c.areaPx <= 230 * t.pxPerFt * t.pxPerFt)
    .map((c) => {
      const dx = Math.max(c.box[0] - x, 0, x - c.box[2]);
      const dy = Math.max(c.box[1] - y, 0, y - c.box[3]);
      return { c, d: Math.hypot(dx, dy) };
    })
    .filter((q) => q.d <= 6 * t.pxPerFt)
    .sort((a, b) => a.d - b.d);
  for (const q of near.slice(0, 5)) {
    if (named(q.c.id)) continue;
    const o = outlineOf(t, [q.c.id]);
    if (fitsKind(o, kind)) return { id: q.c.id, outline: o };
  }
  return null;
}

/**
 * The closet behind a tagged door, when one side of that door is a closet by its shape (closets.reachInShaped) and
 * carries no other room's name: the opening the tag stands at, and the space on either side of it.
 */
function pickByDoor(t: Trace, x: number, y: number, doorFt: number, named: (id: number) => string | null): Picked {
  for (const o of t.openings) {
    const mx = (o.x0 + o.x1) / 2;
    const my = (o.y0 + o.y1) / 2;
    if (Math.hypot(mx - x, my - y) > 1.7 * t.pxPerFt) continue;
    const width = o.lengthPx / t.pxPerFt;
    if (Math.abs(width - doorFt) > 0.5 && Math.abs(width - doorFt * 2) > 0.65) continue;
    const len = Math.hypot(o.x1 - o.x0, o.y1 - o.y0) || 1;
    const nx = -(o.y1 - o.y0) / len;
    const ny = (o.x1 - o.x0) / len;
    const step = o.halfPx + 0.4 * t.pxPerFt;
    for (const sign of [1, -1]) {
      const id = cellAt(t, mx + nx * sign * step, my + ny * sign * step, 3);
      const cell = t.cells.find((c) => c.id === id);
      // A room is ruled out by its size before its outline is worked out.
      if (!cell || cell.open || cell.areaPx > 60 * t.pxPerFt * t.pxPerFt || named(id)) continue;
      const outline = outlineOf(t, [id]);
      if (reachInShaped(outline)) return { id, outline };
    }
  }
  return null;
}

export type ClosetRun = {
  pages: PlanPage[];
  sheets: SheetRead[];
  /**
   * The reader's look at one floor-plan sheet (the server's vision call). `failed`: why it could not look — said on
   * the report, never passed off as "no closets".
   */
  locate: (page: PlanPage, sheet: SheetRead) => Promise<{ closets: ClosetHint[]; scale: string | null; failed?: string }>;
  onProgress?: (words: string) => void;
  alive?: () => boolean;
};

/** No more door tags than this are followed up on one sheet (each may cost a look). */
const MAX_DOOR_SPOTS = 60;
/** Let the page breathe between looks: the tracing is a second or two of solid work each. */
const breathe = () => new Promise<void>((r) => setTimeout(r, 0));

/** Every closet on the floor plans, found and measured — and what could not be done, in words for the report. */
export async function measureClosets(run: ClosetRun): Promise<{ closets: Closet[]; problems: string[] }> {
  const out: Closet[] = [];
  const problems: string[] = [];
  const alive = run.alive ?? (() => true);
  for (const sheet of [...run.sheets].sort((a, b) => a.page - b.page)) {
    // Floor plans only: a cover sheet's list of abbreviations says "CLO" and "STOR" too, and a section letters the
    // rooms it cuts through.
    if (sheet.kind !== "floor") continue;
    const page = run.pages.find((p) => p.page === sheet.page);
    if (!page) continue;
    // Each run by itself (the letters to take off the walls), and the runs read together (labels, scales, tags).
    const runs = placedText(page.textItems);
    const text = joinRuns(runs);
    const lettered = text.map((t) => ({ t, as: closetLabel(t.str) })).filter((q): q is { t: Placed; as: NonNullable<ReturnType<typeof closetLabel>> } => !!q.as);
    run.onProgress?.(`Sheet ${sheet.page}: finding its closets`);
    const found = await run.locate(page, sheet).catch((e) => ({ closets: [] as ClosetHint[], scale: null as string | null, failed: e instanceof Error ? e.message : "the look did not finish" }));
    if (!alive()) return { closets: out, problems };
    if (found.failed) problems.push(`Sheet ${sheet.page}: the plan reader could not look for closets nobody lettered (${found.failed.replace(/\.$/, "")}). The ones listed from this sheet were found by their letters and their door tags; press Closets again to have it look.`);
    const drawings = drawingsOf(text, found.scale ?? sheet.scale);
    const wIn = page.widthIn ?? 0;
    const hIn = page.heightIn ?? 0;

    const spots: Spot[] = lettered.map(({ t, as }) => ({ x: t.cx, y: t.cy, name: as.name, kind: as.kind, level: null, unit: null, room: null, foundBy: "label" }));
    const told = new Set<Spot>();
    for (const hint of wIn && hIn ? found.closets : []) {
      const x = hint.x * wIn;
      const y = hint.y * hIn;
      // The reader's find of a lettered closet: the letters say where it is exactly; the reader says what it is.
      // The nearest such letters within about a sixteenth of the sheet, and each lettered closet told once.
      const same = hint.label
        ? spots
            .filter((s) => s.foundBy === "label" && !told.has(s))
            .map((s) => ({ s, d: Math.hypot(s.x - x, s.y - y) }))
            .filter((q) => q.d <= Math.max(wIn, hIn) * 0.06 && closetLabel(hint.label ?? "")?.kind === q.s.kind)
            .sort((a, b) => a.d - b.d)[0]?.s
        : undefined;
      if (same) {
        told.add(same);
        if (hint.name && hint.name.toUpperCase() !== (hint.label ?? "").toUpperCase()) same.name = hint.name;
        same.level = hint.level;
        same.unit = hint.unit;
        same.room = hint.room;
        continue;
      }
      spots.push({ x, y, name: hint.name, kind: hint.kind, level: hint.level, unit: hint.unit, room: hint.room, foundBy: "reader" });
    }

    // …and the ones nobody lettered and the reader may have missed: every door-size tag on the sheet is a door, and a
    // closet's doors are tagged like any other (up to eight feet wide: wider is a garage's). Looked at last, only
    // where no closet has been found yet, and in order across the sheet so neighbours share a look.
    const doorSpots: Spot[] = text
      .map((t) => ({ t, ft: doorTagWidth(t.str) }))
      .filter((q): q is { t: Placed; ft: number } => q.ft != null && q.ft <= 8)
      .sort((a, b) => Math.floor(a.t.cx / 2) - Math.floor(b.t.cx / 2) || a.t.cy - b.t.cy)
      .slice(0, MAX_DOOR_SPOTS)
      .map(({ t, ft }) => ({ x: t.cx, y: t.cy, name: CLOSET_KIND_WORD.closet, kind: "closet" as ClosetKind, level: null, unit: null, room: null, foundBy: "doors" as const, doorFt: ft }));

    const pairs: ScalePair[] = [];
    const looks = looksOf(page, text, runs, pairs);
    type Done = { closet: Closet; drawing: Drawing; cxIn: number; cyIn: number; x0: number; y0: number; x1: number; y1: number };
    const done: Done[] = [];
    /** Lettered closets that could not be measured, with where their letters stand. */
    const lost: Array<{ closet: Closet; x: number; y: number }> = [];
    try {
      for (const spot of [...spots, ...doorSpots]) {
        if (!alive()) return { closets: out, problems };
        const drawing = drawingFor(drawings, spot.x, spot.y);
        // A door tag at a closet already found (within two feet of its outline) is that closet's own door.
        if (spot.doorFt && drawing && done.some((d) => spot.x > d.x0 - 2 * drawing.inPerFt && spot.x < d.x1 + 2 * drawing.inPerFt && spot.y > d.y0 - 2 * drawing.inPerFt && spot.y < d.y1 + 2 * drawing.inPerFt)) continue;
        // A floor-plan sheet may carry a section or an elevation beside its plans: a room lettered there is not a plan of it.
        if (drawing?.title && /\b(section|elevation|detail|schedule|legend|diagram)s?\b/i.test(drawing.title)) continue;
        const base = {
          id: `p${sheet.page}-${Math.round(spot.x * 20)}-${Math.round(spot.y * 20)}`,
          page: sheet.page,
          name: spot.name,
          kind: spot.kind,
          level: spot.level ?? drawing?.title ?? sheet.level ?? null,
          unit: spot.unit ?? (drawing ? unitNear(text, spot.x, spot.y, drawing.inPerFt) : null),
          room: spot.room,
          foundBy: spot.foundBy,
          scale: drawing?.scale ?? null,
          scaleChecked: 0,
          scaleRead: !!drawing?.read,
        };
        const blank = { outline: null, doors: [] as ClosetDoor[], picture: null, pictureSize: null, pictureOutline: [] as Array<[number, number]> };
        if (!drawing) {
          // No scale to measure by. A lettered closet is still listed (it is there); a door tag proves nothing.
          if (spot.foundBy === "label") lost.push({ closet: { ...base, ...blank, why: "no scale is written on this sheet to measure by" }, x: spot.x, y: spot.y });
          continue;
        }
        run.onProgress?.(spot.doorFt ? `Sheet ${sheet.page}: checking the doors for closets nobody lettered` : `Sheet ${sheet.page}: measuring ${spot.name}`);
        await breathe();
        const m = await measureSpot(looks, spot, drawing, text).catch((e): Missed => {
          console.warn("[closets] a spot could not be measured:", e);
          return { why: "the drawing there could not be measured", onDrawing: true };
        });
        if ("why" in m) {
          // The reader's and the door tags' finds that came to nothing are dropped: a point in a hallway is no
          // closet. Letters with no walls round them are a legend's or a schedule's, not a room's.
          if (spot.foundBy === "label" && m.onDrawing) lost.push({ closet: { ...base, ...blank, why: m.why }, x: spot.x, y: spot.y });
          continue;
        }
        // The same closet found twice (its letters, and the reader's point beside them) is one closet.
        const twin = done.find((d) => sameCloset({ cxIn: d.cxIn, cyIn: d.cyIn }, { cxIn: m.cxIn, cyIn: m.cyIn }, drawing.inPerFt));
        if (twin) {
          if (spot.foundBy === "reader") {
            twin.closet.level = twin.closet.level ?? base.level;
            twin.closet.unit = twin.closet.unit ?? base.unit;
            twin.closet.room = twin.closet.room ?? base.room;
          }
          continue;
        }
        // What it is: the reader's word or the label's; for a plain "closet", what is lettered inside it, else its
        // shape. (W/D makes it a laundry closet. A water heater standing in a bedroom's closet leaves it a closet —
        // and is said, for whoever fits the shelving.)
        const kind = spot.kind === "closet" && m.holds === "laundry" ? "laundry" : kindFromShape(spot.kind, m.outline);
        const closet: Closet = {
          ...base,
          room: base.room ?? m.room,
          kind,
          name: `${spot.name === CLOSET_KIND_WORD.closet ? CLOSET_KIND_WORD[kind] : spot.name}${m.holds === "mechanical" && kind !== "mechanical" ? " (water heater or furnace inside)" : ""}`,
          outline: m.outline,
          doors: m.doors,
          why: null,
          picture: m.picture,
          pictureSize: m.pictureSize,
          pictureOutline: m.pictureOutline,
        };
        const halfW = (m.outline.widthFt * drawing.inPerFt) / 2;
        const halfH = (m.outline.depthFt * drawing.inPerFt) / 2;
        done.push({ closet, drawing, cxIn: m.cxIn, cyIn: m.cyIn, x0: m.cxIn - halfW, y0: m.cyIn - halfH, x1: m.cxIn + halfW, y1: m.cyIn + halfH });
      }
    } finally {
      looks.free();
    }

    // THE SCALE, CHECKED. A sheet printed small still says 1/4" = 1'-0", and every size off it would come out small
    // with it. The sheet's own door tags are the ruler: a door tagged 2'-6" must measure about 2'-6" (or twice that,
    // where a pair is tagged by its leaf). When the tagged doors of a drawing do not, nothing from it is given.
    for (const drawing of drawings) {
      const mine = done.filter((d) => d.drawing === drawing);
      if (!mine.length) continue;
      const here = pairs.filter((p) => drawingFor(drawings, p.x, p.y) === drawing);
      const true1 = (p: ScalePair) => Math.abs(p.measuredFt / p.tagFt - 1) <= 0.13 || Math.abs(p.measuredFt / (p.tagFt * 2) - 1) <= 0.1;
      const good = here.filter(true1).length;
      if (here.length >= 3 && good * 3 < here.length) {
        const worst = here.filter((p) => !true1(p))[0];
        for (const d of mine) {
          lost.push({
            closet: { ...d.closet, outline: null, doors: [], picture: null, pictureSize: null, pictureOutline: [], why: `this drawing does not measure true to the scale written under it (the door tagged ${worst.tag} measures ${feetInches(worst.measuredFt)} at ${drawing.scale}) — a reduced print, or another drawing's scale` },
            x: d.cxIn,
            y: d.cyIn,
          });
        }
        for (const d of mine) done.splice(done.indexOf(d), 1);
        continue;
      }
      for (const d of mine) d.closet.scaleChecked = good;
    }

    // A lettered closet that could not be measured by its letters and was then found by its door is one closet.
    for (const d of done) {
      const mine = lost.findIndex((l) => l.x > d.x0 - 3 * d.drawing.inPerFt && l.x < d.x1 + 3 * d.drawing.inPerFt && l.y > d.y0 - 3 * d.drawing.inPerFt && l.y < d.y1 + 3 * d.drawing.inPerFt && !l.closet.why?.startsWith("this drawing"));
      if (mine >= 0) {
        if (d.closet.foundBy === "doors" && d.closet.kind !== "laundry") d.closet.name = lost[mine].closet.name;
        lost.splice(mine, 1);
      }
      out.push(d.closet);
    }
    for (const l of lost) out.push(l.closet);
  }
  return { closets: out, problems };
}
