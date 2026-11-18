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
// So: one careful look — the whole photo and its four quarters — answering with named points and lines. This file is
// the pictures, the words, and the answer turned into a drawing; pure, the AI is handed in (./claudeAi), so the whole
// run can be tried on a made-up roof.

import { encodePng } from "@/lib/roofFacets/png";
import type { FacetEdgeType } from "@/lib/roofFacets/model";
import { tidy } from "./autoDraw";
import { resizeRgb, type Rgb } from "./autoImages";
import { compact, connect, traceFromEdit, type EditState } from "./edit";
import type { AutoDraft, AutoDrawInput, AutoDrawReport, AutoStep } from "./autoRun";

/** What Claude may call a line (the same kinds the hand-tracing tool has, less the engine's pitch change). */
export const CLAUDE_LINE_TYPES = ["EAVE", "RAKE", "RIDGE", "HIP", "VALLEY", "STEP", "WALL"] as const;
export type ClaudeLineType = (typeof CLAUDE_LINE_TYPES)[number];

/** Claude's answer: the roof in words, its named points (the first picture's pixels), the lines between them. */
export interface ClaudePlan {
  reading: string;
  points: Array<{ id: string; what: string; x: number; y: number; seen: boolean }>;
  lines: Array<{ a: string; b: string; type: ClaudeLineType }>;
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
1. Find the house's main directions from the long edge lines. Almost every eave, rake, ridge and wall line of a block runs along one of that block's two directions; hips and valleys run at 45 degrees to them (they split a corner in half). A wing can be turned against the rest of the house; then it has its own two directions.
2. Start with the edges. An outer edge line is the roof's edge. A bright line INSIDE the roof with a dark shadow along one side is the eave of a higher roof standing over a lower roof: draw it as WALL where the lower roof meets it level, STEP where the lower roof climbs along it. The lower roof's own lines stop at that line.
3. A roof block with eaves on all sides is a hip roof: its ridge runs along the middle of the block, a hip goes from each outer corner to the end of the ridge, and at an end the two hips meet at a point half the block's width in from that end. A block with a plain end is a gable: its ridge runs to the end, and the end's two edges are RAKEs.
4. Where two blocks meet in an L or a T, their ridges meet; a VALLEY runs from each inside corner to the meeting point and a HIP from an outside corner to it. A smaller gable or dormer crossing a bigger slope has its own short ridge and two valleys down to the bigger roof's eave.
5. A block's ridge is on the midline between its two eaves. A row of small white dots (vents) usually runs just beside a ridge: when such a row runs along a block's midline, the ridge is the faint line next to it. One block is one block: do not split a gable or a hip block lengthwise into a narrower block plus a lean-to unless an inside eave line with its shadow shows that there really are two levels.
6. A lean-to or skirt roof against a higher wall has one eave, a WALL line at the top, and at each free end a RAKE (plain end) or a HIP (if it turns the corner).
7. Follow the outer edge round every jog: where the edge steps in or out, each step is two corners and a short edge between them. Trees and shadows hide roof: where an edge goes under a tree, carry it on straight to where the next visible edge or corner says it must end, and mark such a point as not seen. Never stop a line in mid-air.
8. Chimneys, skylights, vents, dark slots and solar panels are not roof lines. Decks, patios, pergolas, flat terraces, cars and things on the ground are not roof: list them in notRoof. Draw this house only, never the neighbour's.

A finished drawing: the outer edge is closed (every outer corner is the end of two edge lines); every inside line ends on a named corner or on another line's named end; no two lines cross except at a shared point; a long straight edge is one line from corner to corner unless something meets it part-way (then there is a named point there).`;

/** The words of the one look. */
export function planPrompt(width: number, height: number, pitch: string | null): string {
  return [
    `Picture 1: the aerial photo of one house, ${width} × ${height} pixels. Pictures 2 to 5: the same photo's four quarters enlarged (top-left, top-right, bottom-left, bottom-right; they overlap) — for looking closely only: every x,y you give is in picture 1's pixels.`,
    pitch ? `The roof's main pitch is ${pitch}.` : "",
    `Understand this roof and draw it. First get the roof RIGHT: its directions, its blocks, which roofs stand higher than which (inside bright lines with a shadow beside them), where it goes under trees, and so which corners and which lines there are.`,
    `In "reading", describe the roof in a few sentences: each block, hip or gable, higher or lower, and how they join. Then list every point the drawing needs — give each a short id, say in "what" exactly which place it is in words a person could find on the photo, its x,y as exactly as you can place it (on a bright edge line: the middle of the line's width), and whether it can be seen (false when it is under a tree and placed by logic). Then every line as two point ids and its kind.`,
  ].filter(Boolean).join("\n\n");
}

/** A piece of a picture. */
function cropRgb(src: Rgb, x0: number, y0: number, w: number, h: number): Rgb {
  const data = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) data.set(src.data.subarray(((y0 + y) * src.width + x0) * 3, ((y0 + y) * src.width + x0 + w) * 3), y * w * 3);
  return { width: w, height: h, data };
}

/** How big the first picture's long side is, and how much each quarter shows and is enlarged beyond it. */
export const PLAN_LONG_PX = 1500;
const QUARTER_SHARE = 0.58;
const QUARTER_ZOOM = 1.6;

/** The pictures of the one look: the whole photo, then its four overlapping quarters enlarged. */
export function planPictures(photo: { width: number; height: number; rgb: Uint8Array }, longPx = PLAN_LONG_PX): { whole: Rgb; quads: Rgb[]; width: number; height: number } {
  const src: Rgb = { width: photo.width, height: photo.height, data: photo.rgb };
  const s = longPx / Math.max(photo.width, photo.height);
  const W = Math.max(8, Math.round(photo.width * s)), H = Math.max(8, Math.round(photo.height * s));
  const qw = Math.max(2, Math.round(photo.width * QUARTER_SHARE)), qh = Math.max(2, Math.round(photo.height * QUARTER_SHARE));
  const quads = ([[0, 0], [1, 0], [0, 1], [1, 1]] as const).map(([qx, qy]) => resizeRgb(cropRgb(src, qx ? photo.width - qw : 0, qy ? photo.height - qh : 0, qw, qh), Math.round(qw * s * QUARTER_ZOOM), Math.round(qh * s * QUARTER_ZOOM)));
  return { whole: resizeRgb(src, W, H), quads, width: W, height: H };
}
const pngBase64 = (img: Rgb) => Buffer.from(encodePng(img.data, img.width, img.height)).toString("base64");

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
    return typeof q?.a === "string" && typeof q.b === "string" && typeof q.type === "string" && kinds.has(q.type) ? [{ a: q.a, b: q.b, type: q.type as ClaudeLineType }] : [];
  });
  return { reading: typeof r.reading === "string" ? r.reading : "", points, lines, notRoof: Array.isArray(r.notRoof) ? r.notRoof.filter((s): s is string => typeof s === "string") : [] };
}

/**
 * The plan as a drawing in the window's metres (x right, y down): each named point once (a name given twice keeps its
 * first place), each line between two known points; a point given outside the picture is kept within 2 m of it.
 */
export function planToEdit(plan: ClaudePlan, picture: { width: number; height: number }, win: { widthM: number; heightM: number }): EditState {
  const kx = win.widthM / picture.width, ky = win.heightM / picture.height;
  const hold = (v: number, max: number) => Math.min(max + 2, Math.max(-2, v));
  const idx = new Map<string, number>();
  let st: EditState = { pts: [], lines: [] };
  for (const p of plan.points) {
    if (idx.has(p.id)) continue;
    idx.set(p.id, st.pts.length);
    st = { pts: [...st.pts, { x: hold(p.x * kx, win.widthM), y: hold(p.y * ky, win.heightM) }], lines: st.lines };
  }
  for (const l of plan.lines) {
    const a = idx.get(l.a), b = idx.get(l.b);
    if (a === undefined || b === undefined) continue;
    st = connect(st, a, b, l.type as FacetEdgeType);
  }
  return compact(st);
}

/** Claude may take this long over the one look (the function that runs it has 800 s). */
export const CLAUDE_TIMEOUT_MS = 660_000;

/**
 * The run: the pictures, the one look, the answer as a drawing — points closer than 25 cm made one, a loose end
 * within 60 cm of a point or a line joined to it (./autoDraw tidy). Nothing else is done to Claude's lines: on the
 * roof this was tried on, sliding them onto the photo's edges by code made them worse, not better.
 */
export async function runClaudeDraw(input: AutoDrawInput, asker: ClaudeAsker, opts: { onStep?: (step: AutoStep) => void; timeoutMs?: number; longPx?: number } = {}): Promise<{ ok: true; draft: AutoDraft } | { ok: false; reason: string }> {
  const t0 = Date.now();
  const tell = (step: AutoStep) => { try { opts.onStep?.(step); } catch { /* the page's own trouble */ } };
  const pics = planPictures(input.photo, opts.longPx);
  tell({ key: "study" });
  let ans: ClaudeAnswer;
  try {
    ans = await asker.plan({ system: CLAUDE_SYSTEM, prompt: planPrompt(pics.width, pics.height, input.model.totals.predominantPitch), images: [pngBase64(pics.whole), ...pics.quads.map(pngBase64)], timeoutMs: opts.timeoutMs ?? CLAUDE_TIMEOUT_MS });
  } catch (err) {
    return { ok: false, reason: asker.explain(err) };
  }
  if (!ans.plan || !ans.plan.lines.length) {
    return { ok: false, reason: ans.stop === "refusal" ? "Claude declined to draw this picture. Draw this roof by hand." : ans.stop === "max_tokens" ? "Claude ran out of room before it finished the drawing. Start it again." : "Claude answered without a drawing. Start it again, or draw this roof by hand." };
  }
  tell({ key: "finishing" });
  const tidied = tidy(planToEdit(ans.plan, pics, input.window));
  const body = traceFromEdit(tidied.st, input.window, "auto");
  if (!body.lines.length) return { ok: false, reason: "The drawing came out empty. Start it again, or draw this roof by hand." };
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
    joined: tidied.joined,
    lines: body.lines.length,
    points: ans.plan.points.length,
    hiddenPoints: ans.plan.points.filter((p) => !p.seen).length,
    notRoof: ans.plan.notRoof.map((s) => s.trim().slice(0, 120)).filter(Boolean).slice(0, 8),
    notes: ans.plan.reading.trim() ? [ans.plan.reading.trim().slice(0, 700)] : [],
    photoFrom: input.photo.from,
    at: new Date().toISOString(),
  };
  return { ok: true, draft: { v: 1, body, report } };
}
