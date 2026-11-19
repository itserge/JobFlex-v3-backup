"use server";
// ASK THE PLAN — the server half (2026-11-18; the rules are lib/projectPlans/ask, the model's calls and what is kept
// lib/projectPlans/askServer). The browser has the sheets (it draws the PDF itself — a 60 MB set never travels
// whole), so a question is several small calls, each checked on its own: the caller runs projects (an estimator or a
// manager) on a plan with the project tools, and the plan is one of the company's.
//
//   openPlanAsk        — what is kept for a plan: its index (when it was made) and its last answers.
//   skimPlanSheetFor   — one quick look at a sheet with no text layer, for the index.
//   keepPlanIndex      — the finished index, kept so the set is indexed once.
//   pickPlanSheets     — the question → the sheets to read. A question is counted here: 30 an hour for a company.
//   readPlanSheetFor   — one picked sheet → its rows.
//   finishPlanAsk      — the sheets' rows → one list, kept with the plan.
//   addPlanRowsToBuying — the ticked rows onto the project's to-buy list (source TAKEOFF).
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEstimatorOrManager } from "@/lib/orgContext";
import { withFeature } from "@/lib/customPageAccess";
import { db } from "@/lib/db";
import { rateLimitShared } from "@/lib/rateLimit";
import { friendlyAIError, isOpenAIEnabled } from "@/lib/sdk/openai";
import { planFile } from "@/lib/projectPlans/server";
import { ASK_MAX, ASK_MIN, MAX_READ_SHEETS, MAX_ROWS, unitOf, type PlanAnswer, type SavedAsk, type SheetNote, type SheetPick, type SheetRows } from "@/lib/projectPlans/ask";
import { loadIndex, loadSaved, makeAnswer, pickSheets, readSheet, saveAnswer, saveIndex, skimSheet } from "@/lib/projectPlans/askServer";
import { logActivity, TRAIL_KINDS } from "@/lib/activityLog";

type Fail = { ok: false; error: string };
const HOUR = 60 * 60 * 1000;
const NO_AI = "Reading a plan needs the AI service, which is not set up on this workspace.";
/** Vercel takes about 4.5 MB a request; a sheet's pictures stay under it (lib/plans/wire MAX_SHEET_IMAGE_CHARS). */
const MAX_IMAGE_CHARS = 4_200_000;
const IMAGE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const ID = z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/);
// Each picture inside its own object: React's server-action decoder refuses an array whose strings add up past a
// million characters (lib/plans/wire).
const pictures = (max: number) => z.array(z.object({ url: z.string().max(MAX_IMAGE_CHARS).regex(IMAGE) })).min(1).max(max);
const question = z.string().trim().min(ASK_MIN).max(ASK_MAX);
const note = z.object({ page: z.number().int().min(1).max(500), title: z.string().max(200), about: z.string().max(1200) });
const notes = z.array(note).min(1).max(120);

async function planOf(fileId: string): Promise<{ organizationId: string; userId: string; file: NonNullable<Awaited<ReturnType<typeof planFile>>> } | null> {
  const { organizationId, user } = await withFeature(requireEstimatorOrManager(), "project-tools");
  const id = ID.safeParse(fileId);
  const file = id.success ? await planFile(organizationId, id.data) : null;
  return file ? { organizationId, userId: user.id, file } : null;
}
const GONE: Fail = { ok: false, error: "That plan is not on the project any more — reload the page." };

/** How long until the hour's limit opens, in words. */
const waitWords = (ms: number) => (ms > 90_000 ? `about ${Math.ceil(ms / 60_000)} minutes` : "a minute");

export async function openPlanAsk(fileId: string): Promise<{ ok: true; ai: boolean; index: SheetNote[] | null; saved: SavedAsk[] } | Fail> {
  const ctx = await planOf(fileId);
  if (!ctx) return GONE;
  const [index, saved] = await Promise.all([loadIndex(ctx.file.id), loadSaved(ctx.file.id)]);
  return { ok: true, ai: isOpenAIEnabled(), index, saved };
}

const skimInput = z.object({ fileId: ID, page: z.number().int().min(1).max(500), pages: z.number().int().min(1).max(500), images: pictures(5) });

export async function skimPlanSheetFor(raw: unknown): Promise<{ ok: true; note: SheetNote } | Fail> {
  const parsed = skimInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "This sheet could not be sent." };
  if (parsed.data.images.reduce((n, i) => n + i.url.length, 0) > MAX_IMAGE_CHARS) return { ok: false, error: "This sheet's pictures are too large to send." };
  const ctx = await planOf(parsed.data.fileId);
  if (!ctx) return GONE;
  if (!isOpenAIEnabled()) return { ok: false, error: NO_AI };
  const limit = await rateLimitShared(`plan-look:${ctx.organizationId}`, 400, HOUR);
  if (!limit.ok) return { ok: false, error: `The reader has looked at a lot of sheets this hour — try again in ${waitWords(limit.retryAfterMs)}.` };
  try {
    return { ok: true, note: await skimSheet({ page: parsed.data.page, pages: parsed.data.pages, images: parsed.data.images.map((i) => i.url) }) };
  } catch (err) {
    return { ok: false, error: friendlyAIError(err, "looking at this sheet") };
  }
}

export async function keepPlanIndex(raw: unknown): Promise<{ ok: true } | Fail> {
  const parsed = z.object({ fileId: ID, notes }).safeParse(raw);
  if (!parsed.success) return { ok: false, error: "The index could not be kept." };
  const ctx = await planOf(parsed.data.fileId);
  if (!ctx) return GONE;
  await saveIndex(ctx.file.id, parsed.data.notes).catch(() => null);
  return { ok: true };
}

export async function pickPlanSheets(raw: unknown): Promise<{ ok: true; pick: SheetPick; byRules: boolean } | Fail> {
  const parsed = z.object({ fileId: ID, question, notes }).safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Say what you need from the plan in a few words." };
  const ctx = await planOf(parsed.data.fileId);
  if (!ctx) return GONE;
  if (!isOpenAIEnabled()) return { ok: false, error: NO_AI };
  const limit = await rateLimitShared(`plan-ask:${ctx.organizationId}`, 30, HOUR);
  if (!limit.ok) return { ok: false, error: `That is 30 questions this hour — the reader opens again in ${waitWords(limit.retryAfterMs)}. The lists you already have stay under "Asked before".` };
  const r = await pickSheets(parsed.data.question, parsed.data.notes, true);
  return { ok: true, ...r };
}

const readInput = z.object({
  fileId: ID,
  question,
  focus: z.string().max(600),
  page: z.number().int().min(1).max(500),
  pages: z.number().int().min(1).max(500),
  title: z.string().max(200),
  textLayer: z.string().max(16_000),
  images: pictures(17),
  grid: z.tuple([z.number().int().min(1).max(6), z.number().int().min(1).max(6)]).nullable(),
});

export async function readPlanSheetFor(raw: unknown): Promise<{ ok: true; sheet: SheetRows } | Fail> {
  const parsed = readInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "This sheet could not be sent." };
  const d = parsed.data;
  if (d.images.reduce((n, i) => n + i.url.length, 0) > MAX_IMAGE_CHARS) return { ok: false, error: "This sheet's pictures are too large to send." };
  const ctx = await planOf(d.fileId);
  if (!ctx) return GONE;
  if (!isOpenAIEnabled()) return { ok: false, error: NO_AI };
  const limit = await rateLimitShared(`plan-look:${ctx.organizationId}`, 400, HOUR);
  if (!limit.ok) return { ok: false, error: `The reader has looked at a lot of sheets this hour — try again in ${waitWords(limit.retryAfterMs)}.` };
  try {
    const sheet = await readSheet({ question: d.question, focus: d.focus, page: d.page, pages: d.pages, title: d.title, textLayer: d.textLayer, images: d.images.map((i) => i.url), grid: d.grid });
    console.info(`[plan-ask] p.${d.page}/${d.pages} "${d.title.slice(0, 40)}" · rows ${sheet.rows.length} · text=${d.textLayer.length}ch images=${d.images.length}`);
    return { ok: true, sheet };
  } catch (err) {
    return { ok: false, error: friendlyAIError(err, "reading this sheet") };
  }
}

const rowIn = z.object({
  item: z.string().max(200),
  size: z.string().max(200),
  qty: z.number().finite().nullable(),
  unit: z.string().max(40),
  where: z.string().max(200),
  note: z.string().max(400),
  sure: z.enum(["high", "medium", "low"]),
  pages: z.array(z.number().int().min(1).max(500)).max(20),
});
const sheetsIn = z.array(z.object({ page: z.number().int().min(1).max(500), title: z.string().max(200), seen: z.string().max(400), rows: z.array(rowIn).max(MAX_ROWS) })).min(1).max(MAX_READ_SHEETS);

export async function finishPlanAsk(raw: unknown): Promise<{ ok: true; saved: SavedAsk; all: SavedAsk[]; byRules: boolean } | Fail> {
  const parsed = z.object({ fileId: ID, question, sheets: sheetsIn }).safeParse(raw);
  if (!parsed.success) return { ok: false, error: "The sheets' rows could not be put together — ask again." };
  const ctx = await planOf(parsed.data.fileId);
  if (!ctx) return GONE;
  const limit = await rateLimitShared(`plan-look:${ctx.organizationId}`, 400, HOUR);
  if (!limit.ok) return { ok: false, error: `The reader has looked at a lot of sheets this hour — try again in ${waitWords(limit.retryAfterMs)}.` };
  let out: { result: PlanAnswer; byRules: boolean };
  try {
    out = await makeAnswer(parsed.data.question, parsed.data.sheets);
  } catch (err) {
    return { ok: false, error: friendlyAIError(err, "putting the list together") };
  }
  const kept = await saveAnswer(ctx.file.id, parsed.data.question, out.result);
  return { ok: true, ...kept, byRules: out.byRules };
}

const buyInput = z.object({
  fileId: ID,
  stageId: ID.nullable(),
  rows: z.array(z.object({ name: z.string().trim().min(1).max(200), quantity: z.number().positive().max(1_000_000), unit: z.string().max(40) })).min(1).max(MAX_ROWS),
});

/** The ticked rows onto the to-buy list. A line with the same name already on the list is left alone — pressing
 *  twice does not buy twice. */
export async function addPlanRowsToBuying(raw: unknown): Promise<{ ok: true; added: number; already: number } | Fail> {
  const parsed = buyInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Give each ticked line a quantity first." };
  const ctx = await planOf(parsed.data.fileId);
  if (!ctx) return GONE;
  const projectId = ctx.file.projectId;
  const d = parsed.data;
  if (d.stageId && !(await db.projectStage.findFirst({ where: { id: d.stageId, projectId }, select: { id: true } }))) return { ok: false, error: "That stage is not on this project." };
  const have = new Set((await db.projectMaterial.findMany({ where: { projectId, organizationId: ctx.organizationId }, select: { name: true } })).map((m) => m.name.trim().toLowerCase()));
  const fresh: typeof d.rows = [];
  for (const r of d.rows) {
    const k = r.name.trim().toLowerCase();
    if (have.has(k)) continue;
    have.add(k);
    fresh.push(r);
  }
  if (fresh.length) {
    await db.projectMaterial.createMany({ data: fresh.map((r) => ({ organizationId: ctx.organizationId, projectId, name: r.name.trim(), quantity: Math.round(r.quantity * 100) / 100, unit: unitOf(r.unit), stageId: d.stageId, source: "TAKEOFF" })) });
    const p = await db.project.findFirst({ where: { id: projectId }, select: { name: true, clientId: true } });
    await logActivity({ organizationId: ctx.organizationId, actorId: ctx.userId, kind: TRAIL_KINDS.PROJECT, summary: `Put ${fresh.length} line${fresh.length === 1 ? "" : "s"} from the plan "${ctx.file.name}" on the to-buy list of ${p?.name ?? "the project"}`, clientId: p?.clientId ?? null, meta: { projectId, fileId: ctx.file.id } }).catch(() => {});
    revalidatePath(`/dashboard/projects/${projectId}`);
    revalidatePath(`/mobile-project-detail-v2/${projectId}`);
  }
  return { ok: true, added: fresh.length, already: d.rows.length - fresh.length };
}
