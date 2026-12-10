// CLOSETS FROM THE PLANS (owner, 2026-12-09: "extract the size and perimeter of closets per plan and draw each
// separately with its sizes — make it smart"). A floor plan almost never writes a closet's size: its dimension strings
// run across the house from wall to wall, and a model asked for "the closet's size" picks up the nearest strings —
// the bathroom's, next door — and passes them off as the closet's.
// So a closet here is FOUND by reading (its name where the sheet letters one — CLO, W.I.C., PANTRY, LINEN — the
// reader's eye for the ones it does not, and the door-size tags a drafter puts at every door) and MEASURED off the
// drawing itself at the scale written under it (lib/plans/spaceTrace): the walls, each wall's length, every door
// opening, the floor area and the perimeter. Pure and browser-safe; the browser half is lib/plans/closetsClient.
import type { SpaceOutline } from "./spaceTrace";

export type ClosetKind = "walk-in" | "reach-in" | "linen" | "pantry" | "coat" | "laundry" | "mechanical" | "storage" | "closet";

export const CLOSET_KIND_WORD: Record<ClosetKind, string> = {
  "walk-in": "Walk-in closet",
  "reach-in": "Reach-in closet",
  linen: "Linen closet",
  pantry: "Pantry",
  coat: "Coat closet",
  laundry: "Laundry closet",
  mechanical: "Mechanical closet",
  storage: "Storage",
  closet: "Closet",
};

/**
 * The words that ask for closets ("all closet sizes", "the master W.I.C."). A walk-in shower, a pantry's cabinets and
 * a reach-in cooler are not closets: only the word itself counts.
 */
export const CLOSET_ASK = /\bclosets?\b|\bwardrobes?\b|\bw\.?\s?i\.?\s?c\b\.?/i;

/**
 * Is the request for the closets and nothing else? "need all spaces sizes for all closets" is; "the master bedroom
 * and its closet, the baseboard in linear feet" is not — the rest of that request is still measured the old way.
 */
export function closetsOnly(request: string): boolean {
  if (!CLOSET_ASK.test(request)) return false;
  const rest = request
    .toLowerCase()
    .replace(/\bclosets?\b|\bwardrobes?\b|\bw\.?\s?i\.?\s?c\b\.?|\bwalk[- ]?ins?\b|\breach[- ]?ins?\b/g, " ")
    .replace(/[^a-z]+/g, " ")
    .split(" ")
    .filter((word) => word && !CLOSET_FILLER.has(word));
  return rest.length === 0;
}
const CLOSET_FILLER = new Set(
  "a an all and any are area areas as at by dimension dimensions draw drawing drawn each every extract find floor foot footage for from get give have house i in inside is it its length lengths list me measure measured measurement measurements my need needs of on one out perimeter perimeters per plan plans please separate separately show size sized sizes space spaces sq square the their them these this to wall walls want with you your feet ft sf linear smart make".split(" "),
);

/** A row the old measuring made for a closet's own size: with the closets measured off the drawing, it is not shown beside them. */
export function closetSizeRow(label: string): boolean {
  return /\b(closets?|wardrobes?|w\.?i\.?c\.?)\b/i.test(label) && /\b(floor|area|areas|size|sizes|perimeter|dimensions?|sq)\b/i.test(label);
}

/**
 * A room label that names a closet, as a drafter letters one: the whole label, not a word in a note ("water heaters
 * installed in closets shall…" is a keynote). Null for anything else.
 */
export function closetLabel(text: string): { kind: ClosetKind; name: string } | null {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t || t.length > 28) return null;
  const s = t.toUpperCase().replace(/[.#]/g, "").replace(/\s+/g, " ").trim();
  const kindOf = (base: string): ClosetKind | null => {
    if (/^(WALK ?-? ?IN( CLOSET| CLO| CLOS)?|WIC|W I C|MASTER CLOSET|PRIMARY CLOSET|OWNERS CLOSET|HER CLOSET|HIS CLOSET)$/.test(base)) return "walk-in";
    if (/^LINEN( CLOSET| CLO)?$/.test(base)) return "linen";
    if (/^(PANTRY|WALK ?-? ?IN PANTRY|PTRY)$/.test(base)) return "pantry";
    if (/^(COATS?( CLOSET| CLO)?|ENTRY CLOSET|HALL CLOSET)$/.test(base)) return "coat";
    if (/^(STOR|STORAGE|STG)$/.test(base)) return "storage";
    // (Not CL — a centre line; not LIN — linoleum; not PAN — the pan under a water heater.)
    if (/^(CLOSET|CLOSETS|CLO|CLOS|CLST|WARDROBE|WDRB|REACH ?-? ?IN)$/.test(base)) return "closet";
    return null;
  };
  // The whole label first ("W I C" ends in a letter that is not a closet's number)…
  const whole = kindOf(s);
  if (whole) return { kind: whole, name: CLOSET_KIND_WORD[whole] };
  // …then a label with its number or letter: CLO 2, CLOSET B.
  const n = s.match(/\s(\d{1,2}|[A-Z])$/)?.[1];
  const numbered = n ? kindOf(s.slice(0, -n.length).trim()) : null;
  return numbered ? { kind: numbered, name: `${CLOSET_KIND_WORD[numbered]} ${n}` } : null;
}

/** What is lettered INSIDE a closet says what it holds: W/D a laundry closet, WH or FURN a mechanical one. */
export function closetContents(text: string): ClosetKind | null {
  const s = text.replace(/\s+/g, " ").trim().toUpperCase().replace(/\./g, "");
  if (/^(W\/D|W \/ D|WASHER|DRYER|WASHER \/ DRYER|WASHER\/DRYER|LAUNDRY|LDY|LAUND)$/.test(s)) return "laundry";
  if (/^(WH|W H|WATER HEATER|HWT|FURN|FURNACE|MECH|MECHANICAL|AHU|FAU)$/.test(s)) return "mechanical";
  return null;
}

/**
 * A room's name as lettered on a plan ("BEDROOM 2", "ENTRY", "BATH") — not a size, a tag, a scale, a unit's
 * name or a note. For saying which room a closet opens off.
 */
export function roomName(text: string): string | null {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length < 3 || t.length > 26 || !/^[A-Za-z][A-Za-z0-9 .#&-]*$/.test(t)) return null;
  // A word of three letters at least (S/CO, EF, WH and a keynote's number are tags, not rooms).
  if (!/[A-Za-z]{3,}/.test(t) || /\d'|"/.test(t)) return null;
  if (closetLabel(t) || closetContents(t) || parseScale(t) || doorTagWidth(t)) return null;
  if (/^(UNIT|SHEET|SCALE|NORTH|CLR|UP|DN|DOWN|EGRESS|TYP|SIM|NTS|OPEN|ABOVE|BELOW|LINE|OVERHANG|MIN|MAX|REF|DW|EF|SD|CO)\b/i.test(t)) return null;
  // A drawing's own title ("SECOND FLOOR PLAN", "LEVEL 2") is not a room.
  if (/\b(FLOOR|PLAN|LEVEL|STORY|ROOF|FOUNDATION|ELEVATION|SECTION)\b/i.test(t)) return null;
  return t;
}

/**
 * Lettering that names a room which is NOT a closet (BATH, BEDROOM 2, KITCHEN, HALL…). A space that carries one is
 * that room, whatever a reader's point or a door tag suggested — and a closet's own letters that stand in such a
 * space mean the drawing did not close the closet off from it.
 */
export function otherRoom(text: string): string | null {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length < 2 || t.length > 28 || closetLabel(t) || /\bCLOSET\b|\bCLO\b/i.test(t)) return null;
  return /^(M(ASTER|STR)?\.? ?|PRIMARY |GUEST |POWDER |HALF |FULL |MAIN |UPPER |LOWER )?(BATH(ROOM)?|BA|PDR|POWDER( ROOM)?|W\.?C\.?|TOILET|SHOWER|BED(ROOM)?|BDRM|BR|KITCHEN|KIT|LIVING( ROOM)?|DINING( ROOM)?|FAMILY( ROOM)?|GREAT ROOM|DEN|OFFICE|STUDY|ENTRY|FOYER|HALL(WAY)?|CORRIDOR|GARAGE|MUD ?ROOM|NOOK|LOFT|BONUS( ROOM)?|REC( ROOM)?|LAUNDRY ROOM|UTILITY( ROOM)?|MECH(ANICAL)? ROOM|PORCH|DECK|PATIO|STAIRS?)( ?#? ?[0-9A-Z]{1,2})?( ?- ?[A-Z0-9]{1,8})?$/i.test(t.replace(/\./g, ""))
    ? t
    : null;
}

/** `1/4" = 1'-0"` → 0.25 (inches of sheet to a foot of house). Null when it is not a scale (or says NTS). */
export function parseScale(text: string): number | null {
  const t = text.replace(/[”“″]/g, '"').replace(/[’‘′]/g, "'").replace(/\s+/g, " ").trim();
  const m = t.match(/(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?)\s*"\s*=\s*(\d+)\s*'\s*-?\s*(\d+)?\s*"?/);
  if (!m) return null;
  const frac = (v: string) => {
    const parts = v.trim().split(/\s+/);
    let n = 0;
    for (const p of parts) {
      const [a, b] = p.split("/");
      n += b ? Number(a) / Number(b) : Number(a);
    }
    return n;
  };
  const inches = frac(m[1]);
  const feet = Number(m[2]) + (m[3] ? Number(m[3]) / 12 : 0);
  if (!(inches > 0) || !(feet > 0)) return null;
  const perFoot = inches / feet;
  // 1" = 20' is a site plan's scale, 3" = 1'-0" a detail's: a floor plan is drawn between 1/16" and 1" to the foot.
  return perFoot >= 1 / 16 - 1e-6 && perFoot <= 1 + 1e-6 ? perFoot : null;
}

/** A door's size as tagged beside it: `2'-6"X6'-8"`, `PR 2'-0" x 6'-8"` → its width in feet. */
export function doorTagWidth(text: string): number | null {
  const t = text.replace(/[”“″]/g, '"').replace(/[’‘′]/g, "'").replace(/\s+/g, "");
  const m = t.match(/(\d+)'-?(\d+)?"?[xX×](\d+)'-?(\d+)?"?/);
  if (!m) return null;
  const width = Number(m[1]) + (m[2] ? Number(m[2]) / 12 : 0);
  const height = Number(m[3]) + (m[4] ? Number(m[4]) / 12 : 0);
  // A door: 1'-0" to 16' wide and 6'-6" to 8'-0" tall — the heights doors are made in (a room's 12'-0" x 10'-6" is
  // not one).
  if (!(width >= 1 && width <= 16 && height >= 6.5 && height <= 8.01)) return null;
  return /^PR/i.test(t) ? width * 2 : width;
}

// ── the reader's find ───────────────────────────────────────────────────────

export const CLOSET_SYSTEM =
  "You find the closets on one sheet of a house's floor plans. You list every closet and storage space the sheet draws — the lettered ones and the ones a drafter leaves unlettered — and say where each is on the sheet. You never give a size: the sizes are measured off the drawing afterwards. You answer with JSON only.";

/** What the reader is asked on one floor-plan sheet. */
export function closetPrompt(input: { page: number; pages: number; sheetTitle: string | null; tiles: number; textLayer: string }): string {
  return [
    `This is sheet ${input.page} of ${input.pages}${input.sheetTitle ? ` ("${input.sheetTitle}")` : ""}. The first picture is the whole sheet${input.tiles ? `; the next ${input.tiles} are close-ups of it, left to right, top to bottom` : ""}.`,
    "",
    "LIST EVERY CLOSET on every floor plan drawn on this sheet:",
    "- lettered ones: CLO, CLOSET, W.I.C., WALK-IN, LINEN, PANTRY, COATS, STOR.",
    "- unlettered ones: a shallow space (about 2 ft deep) along a bedroom, hall or entry wall behind bifold, sliding or a pair of doors; a small room off a bedroom or a bath with shelf-and-rod lines (a dashed line a foot off the wall); a closet under a stair; a laundry closet (W/D behind doors).",
    "- NOT a closet: a bathroom, a shower, a stair, a hall, a mechanical shaft, a kitchen's cabinets.",
    "",
    "FOR EACH:",
    '- "name": as lettered on the sheet, else what it is ("Bedroom 2 closet", "Hall linen", "Laundry closet").',
    '- "kind": walk-in | reach-in | linen | pantry | coat | laundry | mechanical | storage | closet.',
    '- "level": the floor plan it is on, as the drawing is titled ("SECOND FLOOR", "LEVEL 2"); "unit": the dwelling unit when the sheet has more than one ("UNIT B"), else null; "room": the room it opens off ("BEDROOM 2"), else null.',
    '- "x", "y": where the MIDDLE OF ITS FLOOR is on the WHOLE SHEET (the first picture), each from 0 to 1 — x from the left edge, y from the top edge. Point inside the closet itself, not at the room beside it.',
    '- "label": the exact letters written inside it on the sheet ("CLO"), or null when it is unlettered.',
    '- "doors": the door sizes tagged at its doors, exactly as written ("4\'-0\\"X6\'-8\\""), or [].',
    "",
    'Answer: {"closets": [{"name": "", "kind": "", "level": "", "unit": null, "room": null, "x": 0.5, "y": 0.5, "label": null, "doors": []}], "scale": "the floor plans\' scale as written under them, e.g. 1/4\\" = 1\'-0\\", or null"}',
    "A sheet with no floor plan, or no closets: {\"closets\": [], \"scale\": null}.",
    ...(input.textLayer.trim() ? ["", "TEXT LAYER (the sheet's own words and numbers, where its CAD export kept them):", input.textLayer.slice(0, 12_000)] : []),
  ].join("\n");
}

/** A closet as the reader found it: where to look, and what to call it. */
export type ClosetHint = {
  name: string;
  kind: ClosetKind;
  level: string | null;
  unit: string | null;
  room: string | null;
  /** The middle of its floor on the whole sheet, 0–1 from the left and the top. */
  x: number;
  y: number;
  label: string | null;
  doors: string[];
};

const KINDS: ClosetKind[] = ["walk-in", "reach-in", "linen", "pantry", "coat", "laundry", "mechanical", "storage", "closet"];
const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** The reader's answer, cleaned: never throws, drops what is not a closet somewhere on the sheet. */
export function cleanClosetHints(raw: unknown): { closets: ClosetHint[]; scale: string | null } {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const closets: ClosetHint[] = [];
  for (const c of Array.isArray(o.closets) ? o.closets.slice(0, 40) : []) {
    if (!c || typeof c !== "object") continue;
    const x = c as Record<string, unknown>;
    // A place given as a number: null, "" and [] all "are" 0 to Number(), and the sheet's corner is no closet.
    const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN);
    const px = num(x.x);
    const py = num(x.y);
    if (!Number.isFinite(px) || !Number.isFinite(py) || px <= 0 || px >= 1 || py <= 0 || py >= 1) continue;
    const kindWord = str(x.kind, 20).toLowerCase();
    const kind = (KINDS as string[]).includes(kindWord) ? (kindWord as ClosetKind) : "closet";
    closets.push({
      name: str(x.name, 60) || CLOSET_KIND_WORD[kind],
      kind,
      level: str(x.level, 40) || null,
      unit: str(x.unit, 30) || null,
      room: str(x.room, 50) || null,
      x: px,
      y: py,
      label: str(x.label, 28) || null,
      doors: (Array.isArray(x.doors) ? x.doors : []).map((d) => str(d, 30)).filter(Boolean).slice(0, 6),
    });
  }
  return { closets, scale: str(o.scale, 40) || null };
}

// ── a closet, measured ──────────────────────────────────────────────────────

export type ClosetDoor = {
  widthFt: number;
  /** The door's size as tagged at this opening, when the sheet tags it. */
  tag: string | null;
  /** Its two ends on the outline, feet. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
};

export type Closet = {
  id: string;
  page: number;
  name: string;
  kind: ClosetKind;
  level: string | null;
  unit: string | null;
  room: string | null;
  /** How it was found: lettered on the sheet, by the reader's eye, or by the size tag at its door. */
  foundBy: "label" | "reader" | "doors";
  /**
   * The scale, checked: how many of the sheet's tagged doors measured the width their tag says ("tags"), or nothing
   * to check it against ("none"). A sheet whose doors do NOT measure their tags is not measured at all.
   */
  scaleChecked: number;
  /** The scale was read off the sheet by the reader (a scan), not lettered in the file. */
  scaleRead: boolean;
  /** The drawing's scale as written under it. */
  scale: string | null;
  /** Its outline off the drawing — null when it could not be measured, and `why` says so. */
  outline: SpaceOutline | null;
  doors: ClosetDoor[];
  why: string | null;
  /** The part of the sheet it is on (a JPEG data URL), and the outline over it in that picture's pixels. */
  picture: string | null;
  pictureSize: [number, number] | null;
  pictureOutline: Array<[number, number]>;
};

/** 6.25 → 6'-3". To the inch: a line on a 1/4" drawing is a third of an inch wide at best. */
export function feetInches(ft: number): string {
  const total = Math.round(ft * 12);
  return `${Math.floor(total / 12)}'-${total % 12}"`;
}

/** "Second Floor · Unit B · off Bedroom 2" */
export function closetWhere(c: Pick<Closet, "level" | "unit" | "room">): string {
  const cap = (s: string) => s.toLowerCase().replace(/(^|[\s-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());
  return [c.level ? cap(c.level) : null, c.unit ? cap(c.unit) : null, c.room ? `off ${cap(c.room)}` : null].filter(Boolean).join(" · ");
}

/** Wall to hang on: the perimeter less the door openings. */
export function closetWallFt(c: Pick<Closet, "outline" | "doors">): number {
  if (!c.outline) return 0;
  return Math.max(0, c.outline.perimeterFt - c.doors.reduce((a, d) => a + d.widthFt, 0));
}

/** A closet's walls, longest first, as a contractor reads them off: 10'-4", 2'-0", 2'-0". */
export function closetWalls(o: SpaceOutline): string[] {
  return o.edges
    .map((e) => e.lengthFt)
    .filter((l) => l >= 0.25)
    .map(feetInches);
}

/** Is this the shape of a closet? Bigger than a chase, smaller than a bedroom. */
export function closetSized(o: SpaceOutline): boolean {
  return o.ok && o.areaSqFt >= 3 && o.areaSqFt <= 220 && Math.min(o.widthFt, o.depthFt) >= 1.2;
}

/**
 * Does a space fit what the reader called it? The reader's point is only near the closet, and the room beside a
 * reach-in is often small enough to be "closet-sized": a reach-in, a linen, a coat or a laundry closet is shallow
 * (under about 4½ ft one way) or small (60 sq ft); a walk-in, a pantry or storage may be a room.
 */
export function fitsKind(o: SpaceOutline, kind: ClosetKind): boolean {
  if (!closetSized(o)) return false;
  if (kind === "walk-in" || kind === "pantry" || kind === "storage") return true;
  return Math.min(o.widthFt, o.depthFt) <= 4.6 || o.areaSqFt <= 60;
}

/**
 * A closet nobody lettered, known by its doors alone: shallow (a reach-in is about two feet deep, a laundry closet
 * under three and a half), small, and opening one way only — every opening on one side, along its length. A hall is
 * as narrow and has doors on both sides and at its ends; a bathroom is deeper.
 */
export function reachInShaped(o: SpaceOutline): boolean {
  if (!closetSized(o) || o.areaSqFt > 48 || !o.openings.length) return false;
  const across = o.widthFt >= o.depthFt;
  if (Math.min(o.widthFt, o.depthFt) > 3.5) return false;
  let side: number | null = null;
  for (const d of o.openings) {
    const along = across ? Math.abs(d.x1 - d.x0) : Math.abs(d.y1 - d.y0);
    const off = across ? Math.abs(d.y1 - d.y0) : Math.abs(d.x1 - d.x0);
    // Along the closet's length (a near-square laundry closet may open on any one side)…
    if (Math.abs(o.widthFt - o.depthFt) > 0.75 && off > along) return false;
    // …and all on the one side.
    const at = across ? (d.y0 + d.y1) / 2 : (d.x0 + d.x1) / 2;
    if (side != null && Math.abs(at - side) > 0.9) return false;
    side = side ?? at;
  }
  return true;
}

/** A reach-in is shallow; anything a person steps into is a walk-in. Only when the sheet does not say. */
export function kindFromShape(kind: ClosetKind, o: SpaceOutline): ClosetKind {
  if (kind !== "closet") return kind;
  return Math.min(o.widthFt, o.depthFt) <= 3.1 ? "reach-in" : "walk-in";
}

/** Two finds of one closet (the label's and the reader's): the same middle within a foot and a half. */
export function sameCloset(a: { cxIn: number; cyIn: number }, b: { cxIn: number; cyIn: number }, inPerFt: number): boolean {
  return Math.hypot(a.cxIn - b.cxIn, a.cyIn - b.cyIn) <= 1.5 * inPerFt;
}
