// ROOF TRACE · DRAWN AUTOMATICALLY — THE ROUNDS (2026-11-16). From what a roof gives (its photo, its heights, the
// facet engine's lines — lib/roofFacets/server roofDrawContext) and an AI (./ai), the automatic drawing: the engine's
// lines as the first draft, then up to three rounds of the AI looking at four pictures (the photo; the photo with the
// lines so far; the way each slope faces; the heights) and answering with the whole corrected drawing, each answer put
// through ./autoDraw — joined up, set on the photo's creases, tidied, its kinds checked against the heights (a lower
// roof against a higher one is a flashing line, never a hip or valley). Then the close-ups of each part (./closeUps),
// then every inside line on a picture of its own (./lineChecks — owner, 2026-11-17: "draw like with the pencil each
// valley, each hip … carefully zoom in and running each line"). Each step is told to `onStep`, for the page that
// waits ("Preparing the diagram…"). No database and no network of its own: the
// AI is handed in (./autoServer hands in OpenAI; a check hands in a stand-in), so the whole run can be tried on a
// made-up roof.

import type { FacetEdgeType } from "@/lib/roofFacets/model";
import { editFromTrace, traceFromEdit, type EditState } from "./edit";
import { ROOF_DRAW_SYSTEM, aiToEdit, editToAiLines, grayFrom, retype, roundPrompt, snapDrawing, tidy, type AiDrawing, type HeightMap, type RoundClues } from "./autoDraw";
import { drawClues, drawFocus, drawLines, heightPicture, pngDataUrl, resizeRgb, slopePicture } from "./autoImages";
import { chimneysOnRoof, cutEdgeGaps, dropChimneyLines, dropFlatCreases, dropPanelLines, eavesOverFlashing, findChimneys, findFlatAreas, findPanels, heightsVsPhoto, houseArea, keepToHouse, sharedEdges, steppedEaves, yearsApart, findGutters, findRecesses, fitToGutters, mainAxis, missingGutters, squareCorners, straightenTreeNotches, type Chimney, type Gutter, type Recess, type SteppedEave } from "./photoRules";
import { alignToPhoto, applyShift, compassWord, leanDrawing, leanHeights, measureLean, shadowDirection } from "./photoFit";
import { closeUpPrompt, closeUpTiles, mergeCloseUps, tilePhoto, tileWithLines } from "./closeUps";
import { applyLineChecks, checkDrawing, lineCheckPrompt, lineChecks, LINE_CHECK_DEFAULTS } from "./lineChecks";
import { traceFromEngine, type RoofTraceBody } from "./trace";

export interface RoofAiRound {
  system: string;
  prompt: string;
  /** PNG data URLs, in the order the prompt names them */
  images: string[];
  /** the answer must come within this, or the question is given up (the run's time is the page's to keep) */
  timeoutMs: number;
  /** how hard to think, when the question is a small one (one line); absent = the AI's own setting */
  effort?: "low" | "medium" | "high";
}
export interface RoofAiAnswer {
  drawing: AiDrawing | null;
  tokensIn: number;
  tokensOut: number;
}
export interface RoofAi {
  provider: "openai" | "anthropic" | "test";
  /** the model that will answer (after any fallback) */
  model(): Promise<string>;
  /** false when this AI has no key on the server */
  ready(): boolean;
  ask(round: RoofAiRound): Promise<RoofAiAnswer>;
  /** what `tokensIn` and `tokensOut` cost at list price, cents */
  cents(model: string, tokensIn: number, tokensOut: number): number;
}

/** What a roof gives the run (lib/roofFacets/server RoofDrawContext, without its loading). */
export interface AutoDrawInput {
  window: { e0: number; n0: number; widthM: number; heightM: number };
  model: { vertices: Array<{ e: number; n: number }>; edges: Array<{ a: number; b: number; type: FacetEdgeType }>; totals: { predominantPitch: string | null } };
  photo: { width: number; height: number; rgb: Uint8Array; mPerPx: number; from: "eagleview" | "google" };
  heights: HeightMap;
  /** when the photo was taken and when the heights were (unknown: null) */
  dates?: { photo: string | null; heights: string | null };
}

export interface AutoDrawReport {
  provider: RoofAi["provider"];
  model: string;
  rounds: number;
  seconds: number;
  tokensIn: number;
  tokensOut: number;
  /** what the AI's tokens cost at list price, cents */
  cents: number;
  /** lines set on the photo's creases, over all rounds */
  snapped: number;
  /** lines whose kind the heights changed */
  retyped: number;
  /** of those, lines that turned out to be where a lower roof meets a higher one */
  levels: number;
  /** loose ends joined */
  joined: number;
  lines: number;
  // the owner's rules of 2026-11-16 (lib/roofTrace/photoRules); absent on drafts made before them
  /** gutters found on the photo (where the heights show an edge) */
  gutters?: number;
  /** edge lines set on a gutter, in the last round */
  onGutters?: number;
  /** slanted corner cuts made square, over all rounds */
  squared?: number;
  /** notches a tree made, straightened, over all rounds */
  notches?: number;
  /** chimneys found in the heights, and lines drawn round them taken out */
  chimneys?: number;
  chimneyLines?: number;
  /** at the end: gutters still with no line, and dark low areas still inside the drawing */
  missingGutters?: number;
  recesses?: number;
  // the owner's rules of 2026-11-17
  /** dark low gaps at the drawing's edge cut out, over all rounds */
  gapsCut?: number;
  /** stepped eaves: hips and valleys added, and lines made hip or valley, in the last round; still missing at the end */
  steppedAdded?: number;
  steppedRetyped?: number;
  steppedMissing?: number;
  /** flashing lines with a higher roof's eave along them (both counted) */
  eavesOverFlashing?: number;
  // what spoils accuracy (owner, 2026-11-17: "all")
  /** the whole drawing shifted onto the photo, metres (x east, y south) */
  shiftM?: { dx: number; dy: number };
  /** the photo's lean: metres a point moves for each metre higher; null when the photo is straight down */
  lean?: { lx: number; ly: number } | null;
  /** which way shadows fall in the photo (compass), when the house's own shadow shows it */
  shadowsFall?: string | null;
  /** solar panel spreads found, and lines round them taken out */
  panels?: number;
  panelLines?: number;
  /** low-slope roof (under 2/12), square feet, and hips/valleys/ridges taken off it */
  lowSlopeSqFt?: number;
  flatLines?: number;
  /** lines drawn on another house, taken out; edges shared with the house next door (feet) */
  offHouse?: number;
  sharedFt?: number;
  /** places where the heights show roof but the photo lawn or leaves; years between the photo and the heights */
  mismatches?: number;
  /** close-ups asked (parts of the house shown sharp), and how many of their answers were used */
  closeUps?: number;
  closeUpsUsed?: number;
  /** inside lines looked at one by one (owner, 2026-11-17: "running each line"): asked, answers read, lines moved, taken out, renamed */
  lineChecks?: number;
  lineChecksUsed?: number;
  linesMoved?: number;
  linesDropped?: number;
  linesRetyped?: number;
  yearsApart?: number | null;
  /** drawn by Claude (./claudeDraw): the named points of its answer, and how many of them it placed by logic (hidden) */
  points?: number;
  hiddenPoints?: number;
  /** …the photo was turned this many degrees to stand the house square for it (./upright) */
  turnedDeg?: number;
  /** made straight and square by rule (./squareUp): lines held to the house's directions; hips that stopped a step
   *  short of a corner taken to it; second hips at an L's ridge corner taken out; needless points on a straight edge
   *  removed */
  heldStraight?: number;
  /** edge lines set on the pale gutter or fascia line the photo shows along them (./edgeSnap) */
  edgesOnPhoto?: number;
  sliversClosed?: number;
  extraHips?: number;
  /** a lower roof's hips ended on the higher roof's wall line where 45° takes them, instead of at its corner */
  hipsSlid?: number;
  piecesJoined?: number;
  /** what is still against a roof's logic at the end: lines ending in mid-air, outer-edge corners left open, crossings */
  looseEnds?: number;
  openEdges?: number;
  crossings?: number;
  /** roofs Claude named as lower (under, or against the wall of, a higher roof) */
  lowerRoofs?: number;
  /** the roof has no height map: it was drawn on an aerial photo alone (lib/roofFacets/server) */
  photoOnly?: boolean;
  /** what the AI said is not roof (a deck, a patio cover…) */
  notRoof: string[];
  notes: string[];
  photoFrom: "eagleview" | "google";
  at: string;
}
/** What is left for a person to look at, UTM metres (shown over the photo in the tracing tool). */
export interface AutoDraftClues {
  missingGutters: Array<{ a: { e: number; n: number }; b: { e: number; n: number }; inside: boolean }>;
  recesses: Array<{ e0: number; n0: number; e1: number; n1: number; areaM2: number }>;
  chimneys: Array<{ e0: number; n0: number; e1: number; n1: number }>;
  /** stepped eaves still lacking their hip or valley: from the corner, 3 m the way it should run (absent on older drafts) */
  stepped?: Array<{ a: { e: number; n: number }; b: { e: number; n: number }; kind: "HIP" | "VALLEY" }>;
  /** solar panels, low-slope areas, places the heights and photo disagree, edges shared with the next house */
  panels?: Array<{ e0: number; n0: number; e1: number; n1: number }>;
  flats?: Array<{ e0: number; n0: number; e1: number; n1: number }>;
  mismatches?: Array<{ e0: number; n0: number; e1: number; n1: number }>;
  shared?: Array<{ a: { e: number; n: number }; b: { e: number; n: number } }>;
}
export interface AutoDraft {
  v: 1;
  body: RoofTraceBody;
  report: AutoDrawReport;
  clues?: AutoDraftClues;
  /** each separate roof with its level and a point inside it, map coordinates (drawn by Claude; the diagram tags the lower ones) */
  roofs?: Array<{ name: string; level: "upper" | "main" | "lower"; e: number; n: number }>;
}

/** Where the run is, for the page that waits (lib/roofTrace/jobState says it in words). */
export type AutoStep =
  // Claude's one careful look at the whole photo and its four quarters (./claudeDraw)
  | { key: "study" }
  | { key: "round"; round: number; rounds: number }
  | { key: "closeups"; done: number; of: number }
  | { key: "lines"; done: number; of: number }
  | { key: "finishing" };

/** `fn` over `items`, at most `limit` at once, the answers in the items' order. */
async function pool<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return out;
}

/** The long side of the pictures the AI is shown, pixels. */
export const AI_LONG_PX = 1280;
/**
 * The whole run's time (the page's function stops at 300 s; the photo and heights are loaded before, the draft saved
 * after): a round is started only when one as long as the last still fits, and each question is given up at the end.
 */
const TIME_BUDGET_MS = 230_000;

export async function runAutoDraw(input: AutoDrawInput, ai: RoofAi, opts: { rounds: number; longPx?: number; timeBudgetMs?: number; closeUps?: number; /** inside lines looked at one by one, at most (0 = none) */ lineChecks?: number; onStep?: (step: AutoStep) => void } = { rounds: 2 }): Promise<{ ok: true; draft: AutoDraft } | { ok: false; reason: string }> {
  const t0 = Date.now();
  const tell = (step: AutoStep) => { try { opts.onStep?.(step); } catch { /* the page's own trouble */ } };
  const win = input.window, photo = input.photo;
  const budget = opts.timeBudgetMs ?? TIME_BUDGET_MS;
  const gray = grayFrom(photo.rgb, photo.width, photo.height, photo.mPerPx);
  // the heights onto the photo before anything (photoFit): the one shift that puts the engine's lines on the photo's
  // creases, then the photo's lean (higher parts shown further over) — from here on the drawing, the heights and the
  // photo share one frame
  const engine0: EditState = editFromTrace(traceFromEngine(input.model), win);
  const shift = alignToPhoto(engine0, gray);
  const shiftedIn = applyShift(engine0, input.heights, shift.dx, shift.dy);
  const lean = measureLean(shiftedIn.st, gray, shiftedIn.hm);
  const heights: HeightMap = lean ? leanHeights(shiftedIn.hm, lean) : shiftedIn.hm;
  const engine = lean ? leanDrawing(shiftedIn.st, shiftedIn.hm, lean) : shiftedIn.st;

  // the pictures' frame: the window, its long side `longPx` pixels
  const mPerAiPx = Math.max(win.widthM, win.heightM) / (opts.longPx ?? AI_LONG_PX);
  const W = Math.max(64, Math.round(win.widthM / mPerAiPx)), H = Math.max(64, Math.round(win.heightM / mPerAiPx));
  const frame = { mPerPx: mPerAiPx, widthM: win.widthM, heightM: win.heightM };
  const photoAi = resizeRgb({ width: photo.width, height: photo.height, data: photo.rgb }, W, H);
  const fixed = [pngDataUrl(slopePicture(heights, W, H, mPerAiPx)), pngDataUrl(heightPicture(heights, W, H, mPerAiPx))];
  const photoUrl = pngDataUrl(photoAi);

  const model = await ai.model();
  const rounds = Math.min(3, Math.max(1, opts.rounds));
  let st: EditState = engine;
  const pitch = input.model.totals.predominantPitch;
  const stats = { snapped: 0, retyped: 0, levels: 0, joined: 0, tokensIn: 0, tokensOut: 0, done: 0, onGutters: 0, squared: 0, notches: 0, chimneyLines: 0, gapsCut: 0, steppedAdded: 0, steppedRetyped: 0, eavesOverFlashing: 0, panelLines: 0, flatLines: 0, offHouse: 0 };
  // what the photo and the heights say (the owner's rules, photoRules): the house's direction from the engine's lines,
  // the gutters and chimneys once; what the drawing still lacks, each round
  const color = { width: photo.width, height: photo.height, rgb: photo.rgb, mPerPx: photo.mPerPx };
  const axis = mainAxis(st);
  const gutters: Gutter[] = findGutters(color, heights, axis);
  // chimneys stand on the roof: kept inside the engine's outline (a bush in the yard can stand up like one)
  const chimneys: Chimney[] = chimneysOnRoof(st, findChimneys(heights, win.widthM, win.heightM, color), win.widthM, win.heightM);
  // which way shadows fall; solar panels, low-slope areas and where the heights and photo disagree, inside the engine's
  // outline; this house's ground (lines wholly off it are another house's); the photo's and the heights' years
  const shadow = shadowDirection(st, gray, heights);
  const panels = findPanels(st, color, gray, heights, win.widthM, win.heightM, axis);
  const flats = findFlatAreas(st, heights, win.widthM, win.heightM);
  const mismatches = heightsVsPhoto(st, color, heights, win.widthM, win.heightM);
  const inHouse = houseArea(st, win.widthM, win.heightM);
  const apart = yearsApart(input.dates?.photo, input.dates?.heights);
  const situation = [
    shadow ? `Shadows fall toward the ${compassWord(shadow)} in this photo: a dark line running that way across the roof is more likely a shadow than a valley — check the heights picture.` : "",
    apart != null && apart >= 2 ? `The photo (${input.dates?.photo}) and the heights (${input.dates?.heights}) are ${Math.round(apart)} years apart: where they disagree, the house may have changed — follow the photo and say so in notes.` : "",
  ].filter(Boolean);
  const leftOver = (d: EditState) => ({ gutters: missingGutters(d, gutters), recesses: findRecesses(d, gray, heights, win.widthM, win.heightM), stepped: steppedEaves(d, heights, gray).missing, shared: sharedEdges(d, heights, color) });
  const toAi = (d: { gutters: Gutter[]; recesses: Recess[]; stepped: SteppedEave[]; shared: Array<{ a: { x: number; y: number }; b: { x: number; y: number } }> }): RoundClues => {
    const p = (v: number) => Math.round(v / mPerAiPx);
    return {
      gutters: d.gutters.slice(0, 20).map((g) => ({ x1: p(g.a.x), y1: p(g.a.y), x2: p(g.b.x), y2: p(g.b.y), inside: g.inside })),
      recesses: d.recesses.slice(0, 10).map((r) => ({ x1: p(r.x0), y1: p(r.y0), x2: p(r.x1), y2: p(r.y1) })),
      chimneys: chimneys.slice(0, 10).map((c) => ({ x1: p(c.x0), y1: p(c.y0), x2: p(c.x1), y2: p(c.y1) })),
      stepped: d.stepped.slice(0, 10).map((e) => ({ x1: p(e.at.x), y1: p(e.at.y), x2: p(e.at.x + e.dir.x * 3), y2: p(e.at.y + e.dir.y * 3), kind: e.kind })),
      panels: panels.slice(0, 10).map((r) => ({ x1: p(r.x0), y1: p(r.y0), x2: p(r.x1), y2: p(r.y1) })),
      flats: flats.slice(0, 10).map((r) => ({ x1: p(r.x0), y1: p(r.y0), x2: p(r.x1), y2: p(r.y1) })),
      mismatches: mismatches.slice(0, 10).map((r) => ({ x1: p(r.x0), y1: p(r.y0), x2: p(r.x1), y2: p(r.y1) })),
      shared: d.shared.slice(0, 10).map((e) => ({ x1: p(e.a.x), y1: p(e.a.y), x2: p(e.b.x), y2: p(e.b.y) })),
      situation,
    };
  };
  // every answer (a round's whole drawing, or the close-ups joined) goes through the same steps: joined up; lines on
  // another house out; a tree's notch straightened; slanted corner cuts squared; gaps at the edge cut out; edges set on
  // their gutters; the rest on the photo's creases; tidied; lines round chimneys and panels and across flat parts out;
  // kinds checked against the heights; a stepped eave's hip and valley; eaves over flashing
  const refine = (drawn: EditState): EditState => {
    const t1 = tidy(drawn);
    const kh = keepToHouse(t1.st, inHouse);
    const nt = straightenTreeNotches(kh.st, heights, color, gray);
    const sq = squareCorners(nt.st, axis, gutters, gray, heights);
    const gc = cutEdgeGaps(sq.st, gray, heights, win.widthM, win.heightM, axis);
    const gf = fitToGutters(gc.st, gutters);
    const sn = snapDrawing(gf.st, gray, undefined, undefined, gf.locked, shadow);
    const t2 = tidy(sn.st);
    const ch = dropChimneyLines(t2.st, chimneys);
    const pn = dropPanelLines(ch.st, panels);
    const fl = dropFlatCreases(pn.st, flats, heights, gray);
    const rt = retype(fl.st, heights, gutters, gray);
    // last word on kinds: a stepped eave's hip and valley (the heights blur them into a step), then the eave over flashing
    const se = steppedEaves(rt.st, heights, gray);
    const ef = eavesOverFlashing(tidy(se.st).st, gutters);
    stats.gapsCut += gc.cut;
    stats.offHouse += kh.dropped;
    stats.panelLines += pn.dropped;
    stats.flatLines += fl.dropped;
    stats.steppedAdded = se.added;
    stats.steppedRetyped = se.retyped;
    stats.eavesOverFlashing = ef.marked;
    stats.notches += nt.straightened;
    stats.squared += sq.squared;
    stats.onGutters = gf.onGutter;
    stats.chimneyLines += ch.dropped;
    stats.snapped += sn.moved + gf.moved;
    stats.retyped += rt.changed;
    stats.levels += rt.levels;
    stats.joined += t1.joined + t2.joined;
    return ef.st;
  };
  const notRoof = new Set<string>();
  const notes: string[] = [];
  let lastMs = 0;
  const maxTiles = opts.closeUps ?? 6;
  const maxLines = opts.lineChecks ?? LINE_CHECK_DEFAULTS.max;
  // the time kept for zooming in: a second whole-roof round never takes it (the owner asked for the zoom and the
  // line-by-line look by name)
  const LINES_MS = 30_000;
  const zoomReserve = (maxTiles > 0 ? 45_000 : 0) + (maxLines > 0 ? LINES_MS : 0);
  for (let round = 1; round <= rounds; round++) {
    const left = budget - (Date.now() - t0);
    if (round > 1 && left - lastMs * 1.15 < zoomReserve) { notes.push(`stopped after ${round - 1} round${round - 1 === 1 ? "" : "s"} to ${zoomReserve ? "keep time for the close-ups and the line-by-line look" : "stay inside the time limit"}`); break; }
    tell({ key: "round", round, rounds });
    const asked = Date.now();
    const lacking = leftOver(st);
    const prompt = roundPrompt({ width: W, height: H, round, rounds, lines: editToAiLines(st, mPerAiPx), pitch, photoFrom: photo.from, slopeMap: true, clues: toAi(lacking) });
    const withLines = drawClues(drawLines(photoAi, st, mPerAiPx), { gutters: lacking.gutters.slice(0, 20), recesses: lacking.recesses.slice(0, 10), chimneys, stepped: lacking.stepped.slice(0, 10).map((e) => ({ a: e.at, b: { x: e.at.x + e.dir.x * 3, y: e.at.y + e.dir.y * 3 } })), panels, flats, mismatches, shared: lacking.shared }, mPerAiPx);
    let answer: RoofAiAnswer;
    try {
      answer = await ai.ask({ system: ROOF_DRAW_SYSTEM, prompt, images: [photoUrl, pngDataUrl(withLines), ...fixed], timeoutMs: Math.max(5_000, left) });
    } catch (err) {
      if (round === 1) return { ok: false, reason: `The AI did not answer (${err instanceof Error ? err.message.slice(0, 160) : "unknown error"}). Try again in a minute.` };
      notes.push(`round ${round} failed, so the drawing is round ${round - 1}'s`);
      break;
    }
    lastMs = Date.now() - asked;
    stats.tokensIn += answer.tokensIn;
    stats.tokensOut += answer.tokensOut;
    if (!answer.drawing || !answer.drawing.lines.length) {
      if (round === 1) return { ok: false, reason: "The AI answered without a drawing. Try again, or draw this roof by hand." };
      notes.push(`round ${round} came back empty, so the drawing is round ${round - 1}'s`);
      break;
    }
    for (const s of answer.drawing.notRoof) if (s.trim()) notRoof.add(s.trim().slice(0, 120));
    if (answer.drawing.notes.trim()) notes.push(answer.drawing.notes.trim().slice(0, 300));
    st = refine(aiToEdit(answer.drawing, frame));
    stats.done = round;
  }
  // close-ups (owner, 2026-11-17: "zoom … per smaller parts … teach model in production to do the same"): the house in a
  // few overlapping parts, each shown sharp with its lines, asked all at once; the answers joined and refined like a round
  let closeUpsAsked = 0, closeUpsUsed = 0;
  const base = { width: photo.width, height: photo.height, data: photo.rgb };
  if (maxTiles > 0 && stats.done > 0) {
    const left = budget - (Date.now() - t0) - (maxLines > 0 ? LINES_MS : 0);
    // a part is a smaller question than the whole roof: it fits when 60% of a round's time is left
    if (left < Math.max(20_000, lastMs * 0.6)) notes.push("no close-ups: not enough time left");
    else {
      const tiles = closeUpTiles(st, win, photo.mPerPx, { maxTiles, tileM: 12, overlapM: 2, marginM: 1.5, longPx: 1024 });
      let got = 0;
      tell({ key: "closeups", done: 0, of: tiles.length });
      const answers = await Promise.all(tiles.map((t, i) => {
        const pic = tilePhoto(base, photo.mPerPx, t);
        return ai.ask({ system: ROOF_DRAW_SYSTEM, prompt: closeUpPrompt({ k: i + 1, n: tiles.length, t, st, pitch }), images: [pngDataUrl(pic), pngDataUrl(tileWithLines(pic, st, t))], timeoutMs: Math.max(5_000, left) }).catch(() => null).then((a) => { tell({ key: "closeups", done: ++got, of: tiles.length }); return a; });
      }));
      closeUpsAsked = tiles.length;
      for (const a of answers) {
        if (!a) continue;
        stats.tokensIn += a.tokensIn;
        stats.tokensOut += a.tokensOut;
        for (const n of a.drawing?.notRoof ?? []) if (n.trim()) notRoof.add(n.trim().slice(0, 120));
      }
      const merged = mergeCloseUps(st, tiles, answers.map((a) => a?.drawing ?? null));
      closeUpsUsed = merged.used;
      if (merged.used) st = refine(merged.st);
      if (merged.used < tiles.length) notes.push(`${tiles.length - merged.used} of ${tiles.length} close-ups not used (no answer, or too little in it)`);
    }
  }
  // line by line (owner, 2026-11-17: "draw like with the pencil each valley, each hip … carefully zoom in and running
  // each line"): every inside line on a picture of its own, a dozen asked at a time; the answers put back, then the
  // drawing through the same steps as a round
  const lineStats = { asked: 0, used: 0, moved: 0, dropped: 0, retyped: 0 };
  if (maxLines > 0 && stats.done > 0) {
    const left = budget - (Date.now() - t0);
    if (left < 20_000) notes.push("the lines were not looked at one by one: not enough time left");
    else {
      const checks = lineChecks(st, win, photo.mPerPx, { ...LINE_CHECK_DEFAULTS, max: maxLines });
      const deadline = Date.now() + left - 4_000;
      let got = 0;
      tell({ key: "lines", done: 0, of: checks.length });
      const answers = await pool(checks, 12, async (c, i) => {
        const ms = deadline - Date.now();
        let a: RoofAiAnswer | null = null;
        if (ms > 3_000) {
          const pic = tilePhoto(base, photo.mPerPx, c);
          const local = checkDrawing(st, c);
          a = await ai.ask({ system: ROOF_DRAW_SYSTEM, prompt: lineCheckPrompt({ k: i + 1, n: checks.length, c, st, pitch }), images: [pngDataUrl(pic), pngDataUrl(drawFocus(pic, local.st, c.mPerPx, local.focus))], timeoutMs: ms, effort: "low" }).catch(() => null);
        }
        tell({ key: "lines", done: ++got, of: checks.length });
        return a;
      });
      lineStats.asked = checks.length;
      for (const a of answers) {
        if (!a) continue;
        stats.tokensIn += a.tokensIn;
        stats.tokensOut += a.tokensOut;
      }
      const put = applyLineChecks(st, checks, answers.map((a) => a?.drawing ?? null));
      lineStats.used = put.used;
      lineStats.moved = put.moved;
      lineStats.dropped = put.dropped;
      lineStats.retyped = put.retyped;
      if (put.moved || put.dropped || put.retyped) st = refine(put.st);
      const unanswered = answers.filter((a) => !a).length;
      if (unanswered) notes.push(`${unanswered} of ${checks.length} lines had no answer in time`);
    }
  }
  tell({ key: "finishing" });
  const last = leftOver(st);
  const body = traceFromEdit(st, win, "auto");
  if (!body.lines.length) return { ok: false, reason: "The automatic drawing came out empty. Draw this roof by hand." };
  const report: AutoDrawReport = {
    provider: ai.provider,
    model,
    rounds: stats.done,
    seconds: Math.round((Date.now() - t0) / 1000),
    tokensIn: stats.tokensIn,
    tokensOut: stats.tokensOut,
    cents: Math.round(ai.cents(model, stats.tokensIn, stats.tokensOut) * 10) / 10,
    snapped: stats.snapped,
    retyped: stats.retyped,
    levels: stats.levels,
    joined: stats.joined,
    lines: body.lines.length,
    gutters: gutters.length,
    onGutters: stats.onGutters,
    squared: stats.squared,
    notches: stats.notches,
    chimneys: chimneys.length,
    chimneyLines: stats.chimneyLines,
    missingGutters: last.gutters.length,
    recesses: last.recesses.length,
    gapsCut: stats.gapsCut,
    steppedAdded: stats.steppedAdded,
    steppedRetyped: stats.steppedRetyped,
    steppedMissing: last.stepped.length,
    eavesOverFlashing: stats.eavesOverFlashing,
    shiftM: { dx: shift.dx, dy: shift.dy },
    lean: lean ? { lx: Math.round(lean.lx * 1000) / 1000, ly: Math.round(lean.ly * 1000) / 1000 } : null,
    shadowsFall: shadow ? compassWord(shadow) : null,
    panels: panels.length,
    panelLines: stats.panelLines,
    lowSlopeSqFt: Math.round(flats.reduce((t, f) => t + f.areaM2, 0) * 10.7639),
    flatLines: stats.flatLines,
    offHouse: stats.offHouse,
    sharedFt: Math.round(last.shared.reduce((t, e) => t + e.lengthM, 0) * 3.28084),
    mismatches: mismatches.length,
    closeUps: closeUpsAsked,
    closeUpsUsed,
    lineChecks: lineStats.asked,
    lineChecksUsed: lineStats.used,
    linesMoved: lineStats.moved,
    linesDropped: lineStats.dropped,
    linesRetyped: lineStats.retyped,
    yearsApart: apart == null ? null : Math.round(apart * 10) / 10,
    notRoof: [...notRoof].slice(0, 8),
    notes: notes.slice(-4),
    photoFrom: photo.from,
    at: new Date().toISOString(),
  };
  const utm = (p: { x: number; y: number }) => ({ e: win.e0 + p.x, n: win.n0 - p.y });
  const boxUtm = (b: { x0: number; y0: number; x1: number; y1: number }) => ({ e0: win.e0 + b.x0, n0: win.n0 - b.y1, e1: win.e0 + b.x1, n1: win.n0 - b.y0 });
  const clues = {
    missingGutters: last.gutters.slice(0, 40).map((g) => ({ a: utm(g.a), b: utm(g.b), inside: g.inside })),
    recesses: last.recesses.slice(0, 20).map((r) => ({ ...boxUtm(r), areaM2: r.areaM2 })),
    chimneys: chimneys.slice(0, 20).map(boxUtm),
    stepped: last.stepped.slice(0, 20).map((e) => ({ a: utm(e.at), b: utm({ x: e.at.x + e.dir.x * 3, y: e.at.y + e.dir.y * 3 }), kind: e.kind })),
    panels: panels.slice(0, 20).map(boxUtm),
    flats: flats.slice(0, 20).map(boxUtm),
    mismatches: mismatches.slice(0, 20).map(boxUtm),
    shared: last.shared.slice(0, 20).map((e) => ({ a: utm(e.a), b: utm(e.b) })),
  };
  return { ok: true, draft: { v: 1, body, report, clues } };
}
