import "server-only";
// ASK THE PLAN — the model's calls and what is kept (2026-11-18; the rules and the prompts are ./ask).
//
//   · skimSheet   — one quick look at a sheet with no text layer, for the index.
//   · pickSheets  — the index and the question → the sheets to read (by the model; by the sheets' words when it fails).
//   · readSheet   — one sheet, big, with close-ups and its text layer → rows.
//   · makeAnswer  — the sheets' rows → one list (by the model; by rules when it fails).
//   · the index and the last answers of a plan are kept in SyncState ("planIndex:<file>", "planAsks:<file>") — a
//     set is indexed once, and a list asked for last week opens without a read. Dropped with the plan.
import { zodResponseFormat } from "openai/helpers/zod";
import type { z } from "zod";
import { db } from "@/lib/db";
import { getOpenAI, resolveVisionModel, isReasoningModelName, isTransientAIError, resolveOpenAIModel, samplingOptions } from "@/lib/sdk/openai";
import {
  ANSWER_NAME,
  ANSWER_SYSTEM,
  AnswerReply,
  answerByRules,
  answerPrompt,
  cleanAnswer,
  cleanIndex,
  cleanNote,
  cleanPick,
  cleanSaved,
  cleanSheet,
  MAX_SAVED,
  PICK_NAME,
  PICK_SYSTEM,
  PickReply,
  pickByWords,
  pickPrompt,
  SHEET_NAME,
  SHEET_SYSTEM,
  SheetReply,
  sheetPrompt,
  SKIM_NAME,
  SKIM_SYSTEM,
  SkimReply,
  skimPrompt,
  type PlanAnswer,
  type SavedAsk,
  type SheetNote,
  type SheetPick,
  type SheetRows,
} from "./ask";

type Part = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string; detail: "high" | "low" } };

/** One structured answer, with one patient retry on a rate limit or a 5xx. Pictures go to the vision model. */
async function ask<T extends z.ZodType>(schema: T, name: string, system: string, content: string | Part[], maxTokens: number): Promise<unknown> {
  const client = getOpenAI();
  const model = typeof content === "string" ? await resolveOpenAIModel() : await resolveVisionModel();
  const opts = isReasoningModelName(model) ? { reasoning_effort: "low" as const } : await samplingOptions(0, undefined, { model });
  const call = () =>
    client.chat.completions.create(
      { model, ...opts, max_completion_tokens: maxTokens, response_format: zodResponseFormat(schema, name), messages: [{ role: "system", content: system }, { role: "user", content }] },
      { maxRetries: 0 },
    );
  let res: Awaited<ReturnType<typeof call>>;
  try {
    res = await call();
  } catch (err) {
    if (!isTransientAIError(err)) throw err;
    await new Promise((r) => setTimeout(r, 3_000));
    res = await call();
  }
  const text = res.choices[0]?.message?.content;
  if (!text) throw new Error("The reader gave no answer.");
  return JSON.parse(text) as unknown;
}

/** A sheet with no words of its own, looked at once: its title and what is on it. */
export async function skimSheet(input: { page: number; pages: number; images: string[] }): Promise<SheetNote> {
  const raw = await ask(
    SkimReply,
    SKIM_NAME,
    SKIM_SYSTEM,
    [{ type: "text", text: skimPrompt(input.page, input.pages, input.images.length) }, ...input.images.map((url, i) => ({ type: "image_url" as const, image_url: { url, detail: i === 0 ? ("low" as const) : ("high" as const) } }))],
    700,
  );
  return cleanNote(input.page, raw);
}

/** The sheets a question is answered from. `byRules`: the model could not be asked, the sheets' own words chose. */
export async function pickSheets(question: string, notes: SheetNote[], useModel: boolean): Promise<{ pick: SheetPick; byRules: boolean }> {
  if (useModel) {
    try {
      const pick = cleanPick(await ask(PickReply, PICK_NAME, PICK_SYSTEM, pickPrompt(question, notes), 1200), notes.length);
      if (pick.pages.length || pick.cannot) return { pick, byRules: false };
    } catch (err) {
      console.warn("[plan-ask] pick failed, by the sheets' words:", err instanceof Error ? err.message : err);
    }
  }
  return { pick: pickByWords(question, notes), byRules: true };
}

/** One sheet read for the question. Throws when the model cannot be reached — the caller says which sheet. */
export async function readSheet(input: { question: string; focus: string; page: number; pages: number; title: string; textLayer: string; images: string[]; grid: [number, number] | null }): Promise<SheetRows> {
  const raw = await ask(
    SheetReply,
    SHEET_NAME,
    SHEET_SYSTEM,
    [{ type: "text", text: sheetPrompt({ ...input, images: input.images.length }) }, ...input.images.map((url) => ({ type: "image_url" as const, image_url: { url, detail: "high" as const } }))],
    // Room for a sixty-row schedule and a reasoning model's own thinking.
    12_000,
  );
  return cleanSheet(input.page, input.title, raw);
}

/** The sheets' rows as one list. */
export async function makeAnswer(question: string, sheets: SheetRows[]): Promise<{ result: PlanAnswer; byRules: boolean }> {
  const withRows = sheets.filter((s) => s.rows.length);
  // One sheet's rows are the list already: nothing to merge, nothing to pay for.
  if (withRows.length <= 1) {
    const r = answerByRules(sheets);
    return { result: { ...r, answer: withRows[0]?.seen || r.answer }, byRules: true };
  }
  try {
    const result = cleanAnswer(await ask(AnswerReply, ANSWER_NAME, ANSWER_SYSTEM, answerPrompt(question, sheets), 12_000), sheets);
    if (result.rows.length) return { result, byRules: false };
  } catch (err) {
    console.warn("[plan-ask] the list failed, by rules:", err instanceof Error ? err.message : err);
  }
  return { result: answerByRules(sheets), byRules: true };
}

// ── what is kept ─────────────────────────────────────────────────────────────

const indexKey = (fileId: string) => `planIndex:${fileId}`;
const asksKey = (fileId: string) => `planAsks:${fileId}`;

async function readKey(key: string): Promise<unknown> {
  const row = await db.syncState.findUnique({ where: { key }, select: { cursor: true } }).catch(() => null);
  if (!row) return null;
  try {
    return JSON.parse(row.cursor) as unknown;
  } catch {
    return null;
  }
}
const writeKey = (key: string, value: unknown) => db.syncState.upsert({ where: { key }, create: { key, cursor: JSON.stringify(value) }, update: { cursor: JSON.stringify(value) } });

/** The kept index of a plan, when it is for a set of this many sheets. */
export async function loadIndex(fileId: string): Promise<SheetNote[] | null> {
  const raw = (await readKey(indexKey(fileId))) as { pages?: number; notes?: unknown } | null;
  return raw && typeof raw.pages === "number" ? cleanIndex(raw.notes, raw.pages) : null;
}
export async function saveIndex(fileId: string, notes: SheetNote[]): Promise<void> {
  const clean = cleanIndex(notes, notes.length);
  if (clean) await writeKey(indexKey(fileId), { pages: clean.length, notes: clean });
}

export async function loadSaved(fileId: string): Promise<SavedAsk[]> {
  return cleanSaved(await readKey(asksKey(fileId)));
}
/** The newest answer first; the same question asked again replaces its old answer. */
export async function saveAnswer(fileId: string, question: string, result: PlanAnswer): Promise<{ saved: SavedAsk; all: SavedAsk[] }> {
  const saved: SavedAsk = { id: `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: new Date().toISOString(), question, result };
  const before = (await loadSaved(fileId)).filter((s) => s.question.toLowerCase() !== question.toLowerCase());
  const all = [saved, ...before].slice(0, MAX_SAVED);
  await writeKey(asksKey(fileId), all);
  return { saved, all };
}
/** A plan taken off the project takes its index and its answers with it. */
export async function forgetPlan(fileId: string): Promise<void> {
  await db.syncState.deleteMany({ where: { key: { in: [indexKey(fileId), asksKey(fileId)] } } }).catch(() => null);
}
