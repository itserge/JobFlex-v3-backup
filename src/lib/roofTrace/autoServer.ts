import "server-only";

// ROOF TRACE · DRAWN AUTOMATICALLY — ON A SAVED MEASUREMENT (2026-11-16). The roof's photo and heights
// (lib/roofFacets/server roofDrawContext) through the rounds (./autoRun) with OpenAI (./ai); the result kept as the
// roof's automatic draft (SyncState `roofTraceAuto:<id>`) — never over the drawing a person saved — for the tracing
// tool to load, correct and save. Callers check who asks.

import { db } from "@/lib/db";
import { roofDrawContext } from "@/lib/roofFacets/server";
import { openAiRoof } from "./ai";
import { runAutoDraw, type AutoDraft, type AutoStep, type RoofAi } from "./autoRun";
import { claudeRoof, isClaudeRoofEnabled } from "./claudeAi";
import { runClaudeDraw, type ClaudeAsker } from "./claudeDraw";

export type { AutoDraft, AutoDrawReport } from "./autoRun";

export const ROOF_AUTO_PREFIX = "roofTraceAuto:";
const keyOf = (id: string) => `${ROOF_AUTO_PREFIX}${id}`;

export async function loadAutoDraft(measurementId: string): Promise<AutoDraft | null> {
  const row = await db.syncState.findUnique({ where: { key: keyOf(measurementId) }, select: { cursor: true } });
  if (!row) return null;
  try {
    const d = JSON.parse(row.cursor) as AutoDraft;
    return d?.v === 1 && Array.isArray(d.body?.lines) ? d : null;
  } catch {
    return null;
  }
}

const roundsWanted = () => Math.min(3, Math.max(1, Number(process.env.ROOF_AUTO_ROUNDS) || 2));
/** close-up parts after the rounds (ROOF_AUTO_TILES, 0 turns them off), at most 9 */
const tilesWanted = () => { const v = process.env.ROOF_AUTO_TILES; return v == null || v === "" ? 6 : Math.min(9, Math.max(0, Math.round(Number(v)) || 0)); };

/** inside lines looked at one by one after the close-ups (ROOF_AUTO_LINES, 0 turns it off), at most 60 */
const linesWanted = () => { const v = process.env.ROOF_AUTO_LINES; return v == null || v === "" ? 40 : Math.min(60, Math.max(0, Math.round(Number(v)) || 0)); };

/**
 * Who draws (owner, 2026-11-17, after the first live run on OpenAI: "no good — is it because OpenAI did?" → "Switch to
 * Claude"): Claude when the server has an Anthropic key, else the earlier OpenAI drawer. ROOF_DRAWER=openai|claude
 * says so outright (to compare the two on one roof).
 */
export function roofDrawer(): "claude" | "openai" {
  const v = process.env.ROOF_DRAWER?.trim().toLowerCase();
  if (v === "openai" || v === "claude") return v;
  return isClaudeRoofEnabled() ? "claude" : "openai";
}

/** The roof drawn by Claude's one careful look (./claudeDraw), kept as the roof's automatic draft like the other drawer's. */
export async function claudeDrawRoof(measurementId: string, asker: ClaudeAsker = claudeRoof(), onStep?: (step: AutoStep) => void): Promise<{ ok: true; draft: AutoDraft } | { ok: false; reason: string }> {
  if (!asker.ready()) return { ok: false, reason: "The Anthropic key (ANTHROPIC_API_KEY) is not set on this server." };
  const ctx = await roofDrawContext(measurementId);
  if (!ctx.ok) return { ok: false, reason: ctx.reason };
  if (!ctx.photo) return { ok: false, reason: "There is no aerial photo of this roof to draw on (no EagleView picture lined up, and Google's could not be fetched)." };
  const r = await runClaudeDraw({ window: ctx.window, model: ctx.model, photo: ctx.photo, heights: ctx.heights, dates: { photo: ctx.photoDate, heights: ctx.imageryDate } }, asker, { onStep });
  if (!r.ok) return r;
  // a roof with no height map (lib/roofFacets/server, on a photo alone): the card says so
  if (ctx.photoOnly) r.draft.report.photoOnly = true;
  const cursor = JSON.stringify(r.draft);
  await db.syncState.upsert({ where: { key: keyOf(measurementId) }, create: { key: keyOf(measurementId), cursor }, update: { cursor } });
  const rep = r.draft.report;
  console.log(`[roof-trace-auto] ${measurementId}: drawn by ${rep.model} · ${rep.lines} lines from ${rep.points ?? 0} points (${rep.hiddenPoints ?? 0} hidden) · ${rep.seconds}s · ${rep.tokensIn}/${rep.tokensOut} tokens · ${rep.cents}¢`);
  return r;
}

export async function autoDrawRoof(measurementId: string, ai?: RoofAi, onStep?: (step: AutoStep) => void): Promise<{ ok: true; draft: AutoDraft } | { ok: false; reason: string }> {
  // an AI handed in (a check's stand-in) is the earlier drawer's; else whoever draws on this server
  if (!ai && roofDrawer() === "claude") return claudeDrawRoof(measurementId, undefined, onStep);
  ai = ai ?? openAiRoof();
  const started = Date.now();
  if (!ai.ready()) return { ok: false, reason: ai.provider === "anthropic" ? "The Anthropic key is not set on this server." : "The AI key (OPENAI_API_KEY) is not set on this server." };
  const ctx = await roofDrawContext(measurementId);
  if (!ctx.ok) return { ok: false, reason: ctx.reason };
  // this drawer starts from the height-map engine's lines and checks every line against the heights
  if (ctx.photoOnly) return { ok: false, reason: `${ctx.photoOnly} Such a roof can only be drawn from its photo alone, which the Claude drawer does — it needs the Anthropic key (ANTHROPIC_API_KEY) on this server.` };
  if (!ctx.photo) return { ok: false, reason: "There is no aerial photo of this roof to draw on (no EagleView picture lined up, and Google's could not be fetched)." };
  // the page stops at 300 s: what loading the photo and heights took comes off the rounds' time
  const timeBudgetMs = Math.max(30_000, 255_000 - (Date.now() - started));
  const r = await runAutoDraw({ window: ctx.window, model: ctx.model, photo: ctx.photo, heights: ctx.heights, dates: { photo: ctx.photoDate, heights: ctx.imageryDate } }, ai, { rounds: roundsWanted(), timeBudgetMs, closeUps: tilesWanted(), lineChecks: linesWanted(), onStep });
  if (!r.ok) return r;
  const cursor = JSON.stringify(r.draft);
  await db.syncState.upsert({ where: { key: keyOf(measurementId) }, create: { key: keyOf(measurementId), cursor }, update: { cursor } });
  const rep = r.draft.report;
  console.log(`[roof-trace-auto] ${measurementId}: ${rep.lines} lines · ${rep.rounds} round(s) · ${rep.seconds}s · ${rep.model} · ${rep.tokensIn}/${rep.tokensOut} tokens · ${rep.cents}¢ · snapped ${rep.snapped} · retyped ${rep.retyped} (levels ${rep.levels}) · close-ups ${rep.closeUpsUsed ?? 0}/${rep.closeUps ?? 0} · lines one by one ${rep.lineChecksUsed ?? 0}/${rep.lineChecks ?? 0} (moved ${rep.linesMoved ?? 0}, out ${rep.linesDropped ?? 0})`);
  return r;
}
