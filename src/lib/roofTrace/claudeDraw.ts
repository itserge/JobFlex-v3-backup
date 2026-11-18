// ROOF TRACE · DRAWN BY CLAUDE (2026-11-17). The owner, after the first live run of the automatic diagram on OpenAI
// ("was made like this, no good — is it because OpenAI did?") picked the switch: the drawing made the way the roof was
// traced by hand. Tried on his own roof (35676 Oak View Dr) with the real model before this was written:
//   · asked for coordinates, Claude answers in the picture's OWN pixels — not in numbers printed on a grid; so every
//     x,y here is the first picture's pixels, and no grid is drawn;
//   · asked for a list of loose lines, the drawing came apart; asked for NAMED POINTS and lines between them, shared
//     ends are exact and the roof stays one drawing;
//   · the whole photo alone leaves the hidden parts to chance (the wing under the trees was read three ways in three
//     runs); with the four quarters enlarged beside it, one careful look matched the hand trace on 88% of its lines
//     within 0.4 m and 96% within 0.8 m, kinds 94% — and measuring each point again on a close-up added nothing;
//   · a lighter think is three times faster and reads the roof clearly worse (74%).
// So: one careful look — the whole photo and its four quarters — answering with named points and lines.
//
// The owner, on that first Claude drawing, the same evening: "make sure lower roof identified … and jogs … straight
// lines, no bowing … logic corrections if don't see, and triangles are bad … if needed make zoom with different
// angles to look." So:
//   · the picture Claude draws on is the photo TURNED so the house stands square (./upright) — eaves and ridges level
//     or upright, hips at 45°, a straight edge simply one y — and cut to the house (the measured roof's corners and a
//     few metres round them), so the roof fills it; the photo as taken goes along as a second angle;
//   · every roof is listed with its level, and a flashing line under a higher roof's eave says so (the diagram tags
//     the lower roofs and draws that line as eave over flashing);
//   · after the answer the drawing is made straight and square by rule (./squareUp): lines held to the house's
//     directions, each keeping its place; a hip that stopped a step short of a corner taken to the corner (no sliver
//     triangles), a second hip at an L's ridge corner taken out, a lower roof's hip ended on the higher roof's wall
//     where its 45° takes it, a point that only cut one straight edge in two removed — jogs stay, square;
//   · and each edge is set on the pale gutter or fascia line the photo shows along it (./edgeSnap). On the first run
//     of the squared drawing two eaves had been placed on the dark band of the house's own shadow beside the roof,
//     two feet out; read across the line, the photo puts them back on the roof's edge to a few centimetres. (This is
//     not the sliding of lines onto creases that made the first drawings worse: only an outer edge is moved, only
//     square to itself, only onto a thin pale line found the same distance off along most of its length.)
// One thing code cannot tell from a photo alone: a pale strip of concrete beside the house. In five runs on the
// owner's roof Claude drew it as a flat lower roof three times and left it out as a path twice; asked, the owner said
// it is "a path or patio". So the standing rules now say paving is never roof, and that when in doubt it is ground.
// This file is the pictures, the words, and the answer turned into a drawing; pure, the AI is handed in (./claudeAi),
// so the whole run can be tried on a made-up roof.

import { encodePng } from "@/lib/roofFacets/png";
import type { FacetEdgeType } from "@/lib/roofFacets/model";
import { tidy } from "./autoDraw";
import type { Rgb } from "./autoImages";
import { compact, connect, traceFromEdit, type EditState } from "./edit";
import type { AutoDraft, AutoDrawInput, AutoDrawReport, AutoStep } from "./autoRun";
import { snapEdges } from "./edgeSnap";
import { SQUARE_DEFAULTS, collapseSlivers, dropExtraHips, logicProblems, mergeStraight, slideHips, splitOverlaps, squareUp, type EdgePin } from "./squareUp";
import { photoAxisDeg, uprightFrame, type UprightFrame } from "./upright";

/** What Claude may call a line (the same kinds the hand-tracing tool has, less the engine's pitch change). */
export const CLAUDE_LINE_TYPES = ["EAVE", "RAKE", "RIDGE", "HIP", "VALLEY", "STEP", "WALL"] as const;
export type ClaudeLineType = (typeof CLAUDE_LINE_TYPES)[number];

export const ROOF_LEVELS = ["upper", "main", "lower"] as const;
export type RoofLevel = (typeof ROOF_LEVELS)[number];

/**
 * Claude's answer: the roof in words, its named points (the first picture's pixels), the lines between them (a
 * flashing line a higher roof's eave runs along says so), and each separate roof with its level and a point inside.
 */
export interface ClaudePlan {
  reading: string;
  roofs: Array<{ name: string; level: RoofLevel; x: number; y: number }>;
  points: Array<{ id: string; what: string; x: number; y: number; seen: boolean }>;
  lines: Array<{ a: string; b: string; type: ClaudeLineType; eaveAbove: boolean }>;
  notRoof: string[];
}

export interface ClaudeAnswer {
  plan: ClaudePlan | null;
  /** why the answer ended (end_turn, max_tokens, refusal…) */
  stop: string;
  tokensIn: number;
  tokensOut: number;
}
/** The AI, handed in: the real one is ./claudeAi; a check hands in a stand-in. */
export interface ClaudeAsker {
  provider: "anthropic" | "test";
  model: string;
  /** false when there is no key on the server */
  ready(): boolean;
  plan(req: { system: string; prompt: string; /** PNG, base64, in the order the prompt names them */ images: string[]; timeoutMs: number }): Promise<ClaudeAnswer>;
  /** what the tokens cost at list price, cents */
  cents(tokensIn: number, tokensOut: number): number;
  /** an error from `plan`, in words for the card */
  explain(err: unknown): string;
}

export const CLAUDE_SYSTEM = `You trace the lines of a house roof on an aerial photo, the way a careful roof-report artist does: first understanding the roof, then placing every corner exactly, so that every line sits on a line the photo shows and the whole drawing makes sense as a real roof.

Coordinates. Always answer in the pixels of the FIRST picture: x from its left edge to the right, y from its top edge down. The question says its size.

A house is built on two directions, square to each other: its eaves, ridges and wall lines run along one or the other, and its hips and valleys split the corner between them (45 degrees on the photo, when both slopes have the same pitch). A straight edge is ONE straight line — never a bow, never a zigzag of nearly straight pieces. (A wing built at an angle to the rest of the house keeps its own slant.)

The drawing is made of NAMED POINTS (corners and line ends) and LINES between two named points. A point that several lines share is one point with one name.

Kinds of line:
- EAVE: a level outer edge of a roof (where the gutter hangs). In these photos a gutter or fascia often shows as a thin white or bright line along the edge.
- RAKE: a sloped outer edge (the end of a gable or of a lean-to roof).
- RIDGE: a level top line where two slopes meet.
- HIP: a sloped line going up from an outer corner where two slopes meet; on the photo a faint light cap line, or one slope lighter and one darker.
- VALLEY: a sloped line going in from an inside corner where two slopes meet; the tone changes across it.
- STEP: where a lower roof runs up along a wall (or along the edge of a higher roof) on a slope.
- WALL: where a lower roof meets a wall (or the edge of a higher roof) along a level line.

How to read the photo:
1. Edges first. An outer edge line is the roof's edge. Almost every eave, rake, ridge and wall line of the house runs along one of its two directions; hips and valleys split a corner in half.
2. Levels. Many houses have a higher roof and lower roofs (a porch, a skirt round the ground floor, a garage, a lean-to, a wing). A bright line INSIDE the roof with a dark shadow along one side is the eave of the higher roof standing over a lower roof. Draw it as WALL where the lower roof meets it level, STEP where the lower roof climbs along it, with eaveAbove = true. The lower roof's own lines stop at that line. Look for lower roofs on every side of the house — they are the ones most often missed. List every separate roof in "roofs" with a point inside it and its level: "upper" (it stands above others), "lower" (it runs under, or against the wall of, a higher roof), "main" (a house with one level only).
3. A roof block with eaves on all sides is a hip roof: its ridge runs along the middle of the block, a hip goes from each outer corner to the end of the ridge, and at an end the two hips meet at a point half the block's width in from that end. A block with a plain end is a gable: its ridge runs to the end, and the end's two edges are RAKEs.
4. Where two blocks meet in an L or a T, their ridges meet; a VALLEY runs from each inside corner to the meeting point and a HIP from an outside corner to it — at an L, exactly one valley and one hip. A smaller gable or dormer crossing a bigger slope has its own short ridge and two valleys down to the bigger roof's eave.
5. A block's ridge is on the midline between its two eaves. A row of small white dots (vents) usually runs just beside a ridge: when such a row runs along a block's midline, the ridge is the faint line next to it. One block is one block: do not split a gable or a hip block lengthwise into a narrower block plus a lean-to unless an inside eave line with its shadow shows that there really are two levels.
6. A lower roof built against a higher block — a skirt round the ground floor, a wraparound, a porch, a lean-to — is made of flat planes that run from the block's wall DOWN to the lower roof's own eave: one plane along each side of the block. It has NO ridge of its own: never draw a ridge on it, and never a line just beside the higher roof's eave (a dark line there is that eave's shadow on the lower roof). Its top edge is the WALL line at the higher block, with eaveAbove = true where the higher eave hangs over it. Where it turns round the block's corner, a HIP runs up at 45 degrees from its outer corner and ends ON the block's wall line, where its 45 degrees meets it — usually a little way along from the block's corner: make a named point there. A free end is a RAKE. Only a lower roof that stands clear of the higher block (a garage, a wing with eaves on both of its long sides) has a ridge.
7. Jogs. Follow the outer edge round every jog: where the edge steps in or out, each step is two corners and a short edge between them, square to the edge. Never cut across a jog with a slanted line and never smooth it away. Where an eave steps out by a few feet, a HIP runs up from the outer corner of the step and a VALLEY from its inside corner, side by side.
8. What you cannot see. Trees and shadows hide roof. Do not leave it out and do not invent shapes: finish it by the roof's logic. An edge that goes under a tree carries on straight to where the next visible edge or corner says it must end; a hip end is symmetric; a ridge carries on along its midline to its hips or its gable end. Mark such points as not seen. Never stop a line in mid-air.
9. No scraps. A roof face is a rectangle, a trapezoid or a broad triangle — never a thin sliver. A hip or valley that would end a short step away from a corner ends AT that corner.
10. Shadows. The sun throws the house's own shadow on the ground along one or two of its sides: a dark band just outside the roof's edge. It is not roof. The edge is where the roof's own surface ends — its pale fascia or gutter line when it has one — never the far side of that band.
11. Paving is not roof. A pale, white, grey, pink or red strip or patch lying beside the house — a concrete path, a side yard, a patio, a driveway, a pool deck — is ground, however straight its edges and however closely it follows the wall. It has no fascia line of its own, and it often runs on past the end of the house or changes colour along the way. Never draw it and never list it as a roof: name it in notRoof. Call something a flat roof only when it plainly stands above the ground — it carries roof things (vents, units, a parapet's double line), or a pitched roof's own lines run onto it. When in doubt, it is ground.
12. Chimneys, skylights, vents, dark slots, downspouts and solar panels are not roof lines. Decks, pergolas, flat terraces, cars and things on the ground are not roof: list them in notRoof. Draw this house only, never the neighbour's.

A finished drawing: the outer edge is closed (every outer corner is the end of two edge lines); every inside line ends on a named corner or on another line's named end; no two lines cross except at a shared point; a long straight edge is one line from corner to corner unless something meets it part-way (then there is a named point there).`;

/** The words of the one look. */
export function planPrompt(p: { width: number; height: number; /** the turn that stood the house square, or null when the photo's direction could not be read */ turnDeg: number | null; asTaken: boolean; /** the pictures are cut to the house */ cut?: boolean; pitch: string | null }): string {
  const turned = p.turnDeg !== null && Math.abs(p.turnDeg) >= 0.5;
  const last = p.asTaken ? 6 : 5;
  return [
    `Picture 1: the aerial photo of one house${turned ? `, turned ${Math.abs(Math.round(p.turnDeg!))} degrees so that the house stands square to the picture (any flat grey corner is outside the photo)` : ""}${p.cut ? `${turned ? " and" : ","} cut to the house with a few metres round it` : ""}, ${p.width} × ${p.height} pixels. Pictures 2 to 5: picture 1's four quarters enlarged (top-left, top-right, bottom-left, bottom-right; they overlap).${p.asTaken ? " Picture 6: the photo as it was taken, north up — the same roof from a second angle, to check what is hard to read in the first." : ""} Pictures 2 to ${last} are for looking only: every x,y you give is in picture 1's pixels.`,
    p.turnDeg !== null ? `In picture 1 the house stands square: its eaves, ridges and wall lines run level or upright, its hips and valleys at 45 degrees. Use that — two corners of one level edge have the same y, two corners of one upright edge the same x, and a jog is a clean square step.` : "",
    p.pitch ? `The roof's main pitch is ${p.pitch}.` : "",
    `Understand this roof and draw it. First get the roof RIGHT: its blocks, which roofs stand higher and which are lower (inside bright lines with a shadow beside them), every jog of its edge, where it goes under trees, and so which corners and which lines there are.`,
    `In "reading", describe the roof in a few sentences: each block, hip or gable, higher or lower, and how they join. In "roofs", list every separate roof with a short name (main house, garage, front porch…), its level and a point inside it. Then list every point the drawing needs — give each a short id, say in "what" exactly which place it is in words a person could find on the photo, its x,y as exactly as you can place it (on a bright edge line: the middle of the line's width), and whether it can be seen (false when it is hidden and placed by logic). Then every line as two point ids and its kind, with eaveAbove true only on a STEP or WALL line that a higher roof's eave runs along.`,
  ].filter(Boolean).join("\n\n");
}

/** How big the first picture's long side is, and how much each quarter shows and is enlarged beyond it. */
export const PLAN_LONG_PX = 1500;
const QUARTER_SHARE = 0.58;
const QUARTER_ZOOM = 1.6;
/** The pictures are cut to the measured roof's corners and this much round them (a porch or a skirt the measurement missed is inside it), never less than HOUSE_MIN_M across. */
const HOUSE_MARGIN_M = 4.5;
const HOUSE_MIN_M = 14;
/** The photo as taken (the second angle) is shown this big: enough to check a reading, well under an image's size limit. */
const AS_TAKEN_LONG_PX = 1100;
/** Anthropic takes at most 5 MB an image; a picture over this is made again a little smaller. */
const MAX_PNG_BYTES = 4_600_000;

const png = (img: Rgb) => Buffer.from(encodePng(img.data, img.width, img.height));

/** The first picture's four quarters (its own pixels): top-left, top-right, bottom-left, bottom-right; each a little more than half, so they overlap. */
export function quarterBoxes(width: number, height: number): Array<{ x: number; y: number; w: number; h: number }> {
  const w = width * QUARTER_SHARE, h = height * QUARTER_SHARE;
  return ([[0, 0], [1, 0], [0, 1], [1, 1]] as const).map(([qx, qy]) => ({ x: qx ? width - w : 0, y: qy ? height - h : 0, w, h }));
}

export interface PlanPictures {
  /** the turned picture the answer's x,y are in */
  frame: UprightFrame;
  /** the direction the photo's own edges run along (./upright photoAxisDeg), or null when none stands out */
  axisDeg: number | null;
  /** PNG, base64: the turned whole, its four quarters, then (when the photo was turned) the photo as taken */
  images: string[];
  /** whether the last picture is the photo as taken */
  asTaken: boolean;
  /** whether the pictures are cut to the house (the measured roof's corners were handed in) */
  cut: boolean;
}

/**
 * The pictures of the one look: the photo turned so the house stands square (by the direction its own edges show —
 * not turned when none stands out), its four overlapping quarters enlarged, and the photo as taken as a second angle.
 */
export function planPictures(photo: { width: number; height: number; rgb: Uint8Array; mPerPx?: number }, longPx = PLAN_LONG_PX, house: Array<{ x: number; y: number }> = []): PlanPictures {
  const axisDeg = photoAxisDeg(photo), turnDeg = axisDeg ?? 0;
  // cut to the house (the measured roof's corners, the photo's pixels) and HOUSE_MARGIN_M round it, when it is known
  const perM = photo.mPerPx ? 1 / photo.mPerPx : 0;
  const keep = house.length >= 3 && perM ? { points: house, marginPx: HOUSE_MARGIN_M * perM, minPx: HOUSE_MIN_M * perM } : undefined;
  // the whole picture, made smaller until it fits the size an image may have
  let frame = uprightFrame(photo, turnDeg, longPx, keep);
  let whole = png(frame.render(0, 0, frame.width, frame.height, frame.width, frame.height));
  for (const k of [0.9, 0.8, 0.7]) {
    if (whole.length <= MAX_PNG_BYTES) break;
    frame = uprightFrame(photo, turnDeg, Math.round(longPx * k), keep);
    whole = png(frame.render(0, 0, frame.width, frame.height, frame.width, frame.height));
  }
  const quads = quarterBoxes(frame.width, frame.height).map((q) => {
    let out = png(frame.render(q.x, q.y, q.w, q.h, Math.round(q.w * QUARTER_ZOOM), Math.round(q.h * QUARTER_ZOOM)));
    for (const z of [1.4, 1.2, 1]) {
      if (out.length <= MAX_PNG_BYTES) break;
      out = png(frame.render(q.x, q.y, q.w, q.h, Math.round(q.w * z), Math.round(q.h * z)));
    }
    return out;
  });
  const asTaken = Math.abs(turnDeg) >= 0.5;
  const images = [whole, ...quads].map((b) => b.toString("base64"));
  if (asTaken) {
    // the second angle: the photo as taken (north up), cut to the same house
    const north = uprightFrame(photo, 0, AS_TAKEN_LONG_PX, keep);
    images.push(png(north.render(0, 0, north.width, north.height, north.width, north.height)).toString("base64"));
  }
  return { frame, axisDeg, images, asTaken, cut: !!keep };
}

/** What an AI sent back, held to the plan's shape (anything else: null). Junk points and lines are left out. */
export function cleanPlan(raw: unknown): ClaudePlan | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { reading?: unknown; points?: unknown; lines?: unknown; notRoof?: unknown };
  if (!Array.isArray(r.points) || !Array.isArray(r.lines)) return null;
  const kinds = new Set<string>(CLAUDE_LINE_TYPES);
  const points = r.points.flatMap((p) => {
    const q = p as { id?: unknown; what?: unknown; x?: unknown; y?: unknown; seen?: unknown };
    return typeof q?.id === "string" && q.id && typeof q.x === "number" && typeof q.y === "number" && Number.isFinite(q.x) && Number.isFinite(q.y) ? [{ id: q.id, what: typeof q.what === "string" ? q.what : "", x: q.x, y: q.y, seen: q.seen !== false }] : [];
  });
  const lines = r.lines.flatMap((l) => {
    const q = l as { a?: unknown; b?: unknown; type?: unknown };
    return typeof q?.a === "string" && typeof q.b === "string" && typeof q.type === "string" && kinds.has(q.type) ? [{ a: q.a, b: q.b, type: q.type as ClaudeLineType, eaveAbove: (q as { eaveAbove?: unknown }).eaveAbove === true && (q.type === "STEP" || q.type === "WALL") }] : [];
  });
  const levels = new Set<string>(ROOF_LEVELS);
  const roofs = (Array.isArray((r as { roofs?: unknown }).roofs) ? ((r as { roofs: unknown[] }).roofs) : []).flatMap((v) => {
    const q = v as { name?: unknown; level?: unknown; x?: unknown; y?: unknown };
    return typeof q?.level === "string" && levels.has(q.level) && typeof q.x === "number" && typeof q.y === "number" && Number.isFinite(q.x) && Number.isFinite(q.y) ? [{ name: typeof q.name === "string" ? q.name.trim().slice(0, 60) : "", level: q.level as RoofLevel, x: q.x, y: q.y }] : [];
  });
  return { reading: typeof r.reading === "string" ? r.reading : "", roofs, points, lines, notRoof: Array.isArray(r.notRoof) ? r.notRoof.filter((s): s is string => typeof s === "string") : [] };
}

/**
 * The plan as a drawing in the window's metres (x right, y down): the first picture's pixels taken back to the photo's
 * own (the picture may be the photo turned) and on to metres; each named point once (a name given twice keeps its
 * first place), each line between two known points — a flashing line under a higher roof's eave carries the eave; a
 * point given outside the photo is kept within 2 m of it.
 */
export function planToEdit(plan: ClaudePlan, frame: Pick<UprightFrame, "toPhoto">, photo: { width: number; height: number; mPerPx: number }): EditState {
  const W = photo.width * photo.mPerPx, H = photo.height * photo.mPerPx;
  const hold = (v: number, max: number) => Math.min(max + 2, Math.max(-2, v));
  const idx = new Map<string, number>();
  let st: EditState = { pts: [], lines: [] };
  for (const p of plan.points) {
    if (idx.has(p.id)) continue;
    idx.set(p.id, st.pts.length);
    const q = frame.toPhoto(p.x, p.y);
    st = { pts: [...st.pts, { x: hold(q.x * photo.mPerPx, W), y: hold(q.y * photo.mPerPx, H) }], lines: st.lines };
  }
  for (const l of plan.lines) {
    const a = idx.get(l.a), b = idx.get(l.b);
    if (a === undefined || b === undefined) continue;
    const before = st.lines.length;
    st = connect(st, a, b, l.type as FacetEdgeType);
    if (l.eaveAbove && st.lines.length > before) st = { pts: st.pts, lines: st.lines.map((x, k) => (k === before ? { ...x, eave: true as const } : x)) };
  }
  return compact(st);
}

/**
 * A drawing made straight and square by rule, in this order: close points made one and loose ends joined; lines held
 * to the house's directions (the photo's own, when the drawing agrees with it); a line drawn over the start of
 * another started where that one ends; a hip that stopped a step short of a corner taken to it; a second hip at an
 * L's ridge corner taken out; each edge set on the pale gutter or fascia line the photo shows along it (when a photo
 * is handed in); held square once more, the edges found staying where they were found — so hips and ridges follow
 * their corners at 45°; a point that only cut one straight edge in two removed.
 */
export function straighten(drawn: EditState, photoAxisDeg: number | null, photo?: { width: number; height: number; rgb: Uint8Array; mPerPx: number }): { st: EditState; joined: number; held: number; slivers: number; extraHips: number; merged: number; onPhoto: number; hipsSlid: number } {
  const tidied = tidy(drawn);
  const sq1 = squareUp(tidied.st, SQUARE_DEFAULTS, photoAxisDeg);
  const over = splitOverlaps(sq1.st);
  const slivers = collapseSlivers(over.st);
  const hips = dropExtraHips(slivers.st);
  // each edge on the pale line the photo shows along it (./edgeSnap), then square again — the lines found held there
  const snap: { st: EditState; pins: EdgePin[]; snapped: number } = photo ? snapEdges(hips.st, photo) : { st: hips.st, pins: [], snapped: 0 };
  const sq2 = squareUp(snap.st, SQUARE_DEFAULTS, photoAxisDeg, snap.pins);
  // a lower roof's hip that cannot reach its corner at 45° ends on the wall line where 45° takes it; square once more
  const slide = slideHips(sq2.st, photoAxisDeg);
  const sq3 = slide.slid ? squareUp(slide.st, SQUARE_DEFAULTS, photoAxisDeg, snap.pins) : sq2;
  const merged = mergeStraight(sq3.st);
  return { st: merged.st, joined: tidied.joined, held: sq3.held, slivers: slivers.collapsed + over.split, extraHips: hips.dropped, merged: merged.merged, onPhoto: snap.snapped, hipsSlid: slide.slid };
}

/** Claude may take this long over the one look (the function that runs it has 800 s). */
export const CLAUDE_TIMEOUT_MS = 660_000;

/**
 * The run: the pictures (cut to the measured roof's corners), the one look, the answer as a drawing, then the drawing
 * made straight and square by rule and its edges set on the photo's own edge lines (`straighten` above); the roofs
 * Claude named kept with their level, and what is still against a roof's logic counted for the report.
 */
export async function runClaudeDraw(input: AutoDrawInput, asker: ClaudeAsker, opts: { onStep?: (step: AutoStep) => void; timeoutMs?: number; longPx?: number } = {}): Promise<{ ok: true; draft: AutoDraft } | { ok: false; reason: string }> {
  const t0 = Date.now();
  const tell = (step: AutoStep) => { try { opts.onStep?.(step); } catch { /* the page's own trouble */ } };
  const win = input.window;
  // the measured roof's corners in the photo's pixels: the pictures are cut to them
  const house = input.model.vertices.map((v) => ({ x: (v.e - win.e0) / input.photo.mPerPx, y: (win.n0 - v.n) / input.photo.mPerPx })).filter((q) => Number.isFinite(q.x) && Number.isFinite(q.y));
  const pics = planPictures(input.photo, opts.longPx, house);
  tell({ key: "study" });
  let ans: ClaudeAnswer;
  try {
    ans = await asker.plan({ system: CLAUDE_SYSTEM, prompt: planPrompt({ width: pics.frame.width, height: pics.frame.height, turnDeg: pics.axisDeg, asTaken: pics.asTaken, cut: pics.cut, pitch: input.model.totals.predominantPitch }), images: pics.images, timeoutMs: opts.timeoutMs ?? CLAUDE_TIMEOUT_MS });
  } catch (err) {
    return { ok: false, reason: asker.explain(err) };
  }
  if (!ans.plan || !ans.plan.lines.length) {
    return { ok: false, reason: ans.stop === "refusal" ? "Claude declined to draw this picture. Draw this roof by hand." : ans.stop === "max_tokens" ? "Claude ran out of room before it finished the drawing. Start it again." : "Claude answered without a drawing. Start it again, or draw this roof by hand." };
  }
  tell({ key: "finishing" });
  const made = straighten(planToEdit(ans.plan, pics.frame, input.photo), pics.axisDeg, input.photo);
  const st = made.st;
  const body = traceFromEdit(st, win, "auto");
  if (!body.lines.length) return { ok: false, reason: "The drawing came out empty. Start it again, or draw this roof by hand." };
  const problems = logicProblems(st);
  // each roof's tag: the first picture's pixels → the photo's → map coordinates
  const roofs = ans.plan.roofs.slice(0, 24).map((r) => { const q = pics.frame.toPhoto(r.x, r.y); return { name: r.name, level: r.level, e: win.e0 + q.x * input.photo.mPerPx, n: win.n0 - q.y * input.photo.mPerPx }; });
  const report: AutoDrawReport = {
    provider: asker.provider,
    model: asker.model,
    rounds: 1,
    seconds: Math.round((Date.now() - t0) / 1000),
    tokensIn: ans.tokensIn,
    tokensOut: ans.tokensOut,
    cents: Math.round(asker.cents(ans.tokensIn, ans.tokensOut) * 10) / 10,
    snapped: 0,
    retyped: 0,
    levels: 0,
    joined: made.joined,
    lines: body.lines.length,
    points: ans.plan.points.length,
    hiddenPoints: ans.plan.points.filter((p) => !p.seen).length,
    turnedDeg: Math.round(pics.frame.turnDeg * 10) / 10,
    heldStraight: made.held,
    edgesOnPhoto: made.onPhoto,
    sliversClosed: made.slivers,
    extraHips: made.extraHips,
    hipsSlid: made.hipsSlid,
    piecesJoined: made.merged,
    looseEnds: problems.filter((p) => p.kind === "loose").length,
    openEdges: problems.filter((p) => p.kind === "open").length,
    crossings: problems.filter((p) => p.kind === "cross").length,
    lowerRoofs: roofs.filter((r) => r.level === "lower").length,
    notRoof: ans.plan.notRoof.map((s) => s.trim().slice(0, 120)).filter(Boolean).slice(0, 8),
    notes: ans.plan.reading.trim() ? [ans.plan.reading.trim().slice(0, 700)] : [],
    photoFrom: input.photo.from,
    at: new Date().toISOString(),
  };
  return { ok: true, draft: { v: 1, body, report, roofs } };
}
