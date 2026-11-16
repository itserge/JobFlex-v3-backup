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
import { ROOF_DRAW_SYSTEM, aiToEdit, editToAiLines, grayFrom, retype, roundPrompt, snapDrawing, tidy, type AiDrawing, type HeightMap } from "./autoDraw";
import { drawLines, heightPicture, pngDataUrl, resizeRgb, slopePicture } from "./autoImages";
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
  /** what the AI said is not roof (a deck, a patio cover…) */
  notRoof: string[];
  notes: string[];
  photoFrom: "eagleview" | "google";
  at: string;
}
export interface AutoDraft {
  v: 1;
  body: RoofTraceBody;
  report: AutoDrawReport;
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
  const stats = { snapped: 0, retyped: 0, levels: 0, joined: 0, tokensIn: 0, tokensOut: 0, done: 0 };
  const notRoof = new Set<string>();
  const notes: string[] = [];
  let lastMs = 0;
  for (let round = 1; round <= rounds; round++) {
    const left = budget - (Date.now() - t0);
    if (round > 1 && left < lastMs * 1.15) { notes.push(`stopped after ${round - 1} round${round - 1 === 1 ? "" : "s"} to stay inside the time limit`); break; }
    const asked = Date.now();
    const prompt = roundPrompt({ width: W, height: H, round, rounds, lines: editToAiLines(st, mPerAiPx), pitch, photoFrom: photo.from, slopeMap: true });
    let answer: RoofAiAnswer;
    try {
      answer = await ai.ask({ system: ROOF_DRAW_SYSTEM, prompt, images: [photoUrl, pngDataUrl(drawLines(photoAi, st, mPerAiPx)), ...fixed], timeoutMs: Math.max(5_000, left) });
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
    const t1 = tidy(aiToEdit(answer.drawing, frame));
    const sn = snapDrawing(t1.st, gray);
    const t2 = tidy(sn.st);
    const rt = retype(t2.st, heights);
    st = rt.st;
    stats.snapped += sn.moved;
    stats.retyped += rt.changed;
    stats.levels += rt.levels;
    stats.joined += t1.joined + t2.joined;
    stats.done = round;
  }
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
    notRoof: [...notRoof].slice(0, 8),
    notes: notes.slice(-3),
    photoFrom: photo.from,
    at: new Date().toISOString(),
  };
  return { ok: true, draft: { v: 1, body, report } };
}
