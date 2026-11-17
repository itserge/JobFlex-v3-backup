// ROOF TRACE · DRAWN AUTOMATICALLY — THE ROUNDS (2026-11-16). From what a roof gives (its photo, its heights, the
// facet engine's lines — lib/roofFacets/server roofDrawContext) and an AI (./ai), the automatic drawing: the engine's
// lines as the first draft, then up to three rounds of the AI looking at four pictures (the photo; the photo with the
// lines so far; the way each slope faces; the heights) and answering with the whole corrected drawing, each answer put
// through ./autoDraw — joined up, set on the photo's creases, tidied, its kinds checked against the heights (a lower
// roof against a higher one is a flashing line, never a hip or valley). No database and no network of its own: the
// AI is handed in (./autoServer hands in OpenAI; a check hands in a stand-in), so the whole run can be tried on a
// made-up roof.

import type { FacetEdgeType } from "@/lib/roofFacets/model";
import { editFromTrace, traceFromEdit, type EditState } from "./edit";
import { ROOF_DRAW_SYSTEM, aiToEdit, editToAiLines, grayFrom, retype, roundPrompt, snapDrawing, tidy, type AiDrawing, type HeightMap, type RoundClues } from "./autoDraw";
import { drawClues, drawLines, heightPicture, pngDataUrl, resizeRgb, slopePicture } from "./autoImages";
import { chimneysOnRoof, dropChimneyLines, findChimneys, findGutters, findRecesses, fitToGutters, mainAxis, missingGutters, squareCorners, straightenTreeNotches, type Chimney, type Gutter, type Recess } from "./photoRules";
import { traceFromEngine, type RoofTraceBody } from "./trace";

export interface RoofAiRound {
  system: string;
  prompt: string;
  /** PNG data URLs, in the order the prompt names them */
  images: string[];
  /** the answer must come within this, or the question is given up (the run's time is the page's to keep) */
  timeoutMs: number;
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
}
export interface AutoDraft {
  v: 1;
  body: RoofTraceBody;
  report: AutoDrawReport;
  clues?: AutoDraftClues;
}

/** The long side of the pictures the AI is shown, pixels. */
export const AI_LONG_PX = 1280;
/**
 * The whole run's time (the page's function stops at 300 s; the photo and heights are loaded before, the draft saved
 * after): a round is started only when one as long as the last still fits, and each question is given up at the end.
 */
const TIME_BUDGET_MS = 230_000;

export async function runAutoDraw(input: AutoDrawInput, ai: RoofAi, opts: { rounds: number; longPx?: number; timeBudgetMs?: number } = { rounds: 2 }): Promise<{ ok: true; draft: AutoDraft } | { ok: false; reason: string }> {
  const t0 = Date.now();
  const win = input.window, photo = input.photo, heights = input.heights;
  const budget = opts.timeBudgetMs ?? TIME_BUDGET_MS;

  // the pictures' frame: the window, its long side `longPx` pixels
  const mPerAiPx = Math.max(win.widthM, win.heightM) / (opts.longPx ?? AI_LONG_PX);
  const W = Math.max(64, Math.round(win.widthM / mPerAiPx)), H = Math.max(64, Math.round(win.heightM / mPerAiPx));
  const frame = { mPerPx: mPerAiPx, widthM: win.widthM, heightM: win.heightM };
  const photoAi = resizeRgb({ width: photo.width, height: photo.height, data: photo.rgb }, W, H);
  const fixed = [pngDataUrl(slopePicture(heights, W, H, mPerAiPx)), pngDataUrl(heightPicture(heights, W, H, mPerAiPx))];
  const photoUrl = pngDataUrl(photoAi);
  const gray = grayFrom(photo.rgb, photo.width, photo.height, photo.mPerPx);

  const model = await ai.model();
  const rounds = Math.min(3, Math.max(1, opts.rounds));
  let st: EditState = editFromTrace(traceFromEngine(input.model), win);
  const pitch = input.model.totals.predominantPitch;
  const stats = { snapped: 0, retyped: 0, levels: 0, joined: 0, tokensIn: 0, tokensOut: 0, done: 0, onGutters: 0, squared: 0, notches: 0, chimneyLines: 0 };
  // what the photo and the heights say (the owner's rules, photoRules): the house's direction from the engine's lines,
  // the gutters and chimneys once; what the drawing still lacks, each round
  const color = { width: photo.width, height: photo.height, rgb: photo.rgb, mPerPx: photo.mPerPx };
  const axis = mainAxis(st);
  const gutters: Gutter[] = findGutters(color, heights, axis);
  // chimneys stand on the roof: kept inside the engine's outline (a bush in the yard can stand up like one)
  const chimneys: Chimney[] = chimneysOnRoof(st, findChimneys(heights, win.widthM, win.heightM, color), win.widthM, win.heightM);
  const leftOver = (d: EditState) => ({ gutters: missingGutters(d, gutters), recesses: findRecesses(d, gray, heights, win.widthM, win.heightM) });
  const toAi = (d: { gutters: Gutter[]; recesses: Recess[] }): RoundClues => {
    const p = (v: number) => Math.round(v / mPerAiPx);
    return {
      gutters: d.gutters.slice(0, 20).map((g) => ({ x1: p(g.a.x), y1: p(g.a.y), x2: p(g.b.x), y2: p(g.b.y), inside: g.inside })),
      recesses: d.recesses.slice(0, 10).map((r) => ({ x1: p(r.x0), y1: p(r.y0), x2: p(r.x1), y2: p(r.y1) })),
      chimneys: chimneys.slice(0, 10).map((c) => ({ x1: p(c.x0), y1: p(c.y0), x2: p(c.x1), y2: p(c.y1) })),
    };
  };
  const notRoof = new Set<string>();
  const notes: string[] = [];
  let lastMs = 0;
  for (let round = 1; round <= rounds; round++) {
    const left = budget - (Date.now() - t0);
    if (round > 1 && left < lastMs * 1.15) { notes.push(`stopped after ${round - 1} round${round - 1 === 1 ? "" : "s"} to stay inside the time limit`); break; }
    const asked = Date.now();
    const lacking = leftOver(st);
    const prompt = roundPrompt({ width: W, height: H, round, rounds, lines: editToAiLines(st, mPerAiPx), pitch, photoFrom: photo.from, slopeMap: true, clues: toAi(lacking) });
    const withLines = drawClues(drawLines(photoAi, st, mPerAiPx), { gutters: lacking.gutters.slice(0, 20), recesses: lacking.recesses.slice(0, 10), chimneys }, mPerAiPx);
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
    // joined up; a tree's notch straightened; slanted corner cuts squared; edges set on their gutters; the rest on the
    // photo's creases; tidied; lines round a chimney out; kinds checked against the heights (and gutters)
    const t1 = tidy(aiToEdit(answer.drawing, frame));
    const nt = straightenTreeNotches(t1.st, heights, color, gray);
    const sq = squareCorners(nt.st, axis, gutters, gray, heights);
    const gf = fitToGutters(sq.st, gutters);
    const sn = snapDrawing(gf.st, gray, undefined, undefined, gf.locked);
    const t2 = tidy(sn.st);
    const ch = dropChimneyLines(t2.st, chimneys);
    const rt = retype(ch.st, heights, gutters);
    st = rt.st;
    stats.notches += nt.straightened;
    stats.squared += sq.squared;
    stats.onGutters = gf.onGutter;
    stats.chimneyLines += ch.dropped;
    stats.snapped += sn.moved + gf.moved;
    stats.retyped += rt.changed;
    stats.levels += rt.levels;
    stats.joined += t1.joined + t2.joined;
    stats.done = round;
  }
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
    notRoof: [...notRoof].slice(0, 8),
    notes: notes.slice(-3),
    photoFrom: photo.from,
    at: new Date().toISOString(),
  };
  const utm = (p: { x: number; y: number }) => ({ e: win.e0 + p.x, n: win.n0 - p.y });
  const boxUtm = (b: { x0: number; y0: number; x1: number; y1: number }) => ({ e0: win.e0 + b.x0, n0: win.n0 - b.y1, e1: win.e0 + b.x1, n1: win.n0 - b.y0 });
  const clues = {
    missingGutters: last.gutters.slice(0, 40).map((g) => ({ a: utm(g.a), b: utm(g.b), inside: g.inside })),
    recesses: last.recesses.slice(0, 20).map((r) => ({ ...boxUtm(r), areaM2: r.areaM2 })),
    chimneys: chimneys.slice(0, 20).map(boxUtm),
  };
  return { ok: true, draft: { v: 1, body, report, clues } };
}
