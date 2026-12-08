import "server-only";

// AI PHOTO TO DECK · THE PICTURE READ BY THE MODEL (2026-11-20) — server only, behind the studio's door
// (actions/deckEstimator readDeckFromPhoto, an admin's for now).
//
// One picture and the builder's note in, the READING out (lib/deck/photoDeckRead) — nothing is built here and no
// design is touched: the studio builds the deck in the browser from the reading and the sizes its user confirms.
//
//   · THE PICTURE IS CHECKED BEFORE IT GOES ANYWHERE: a JPEG, PNG or WebP by its own first bytes (not its name, not
//     the type the browser claims), no bigger than the studio's other photos, its pixel size sane. It is sent to the
//     model as bytes in the request — never as a link, never saved by this file.
//   · WHICH MODEL: Claude when the server holds an Anthropic key (ANTHROPIC_API_KEY — the path that was tried on real
//     deck photos when this was built), else the OpenAI vision model the house photo already reads with. DECK_PHOTO_AI
//     (claude | openai) puts one first. Whichever is first, the OTHER answers when the first fails on its own account
//     (a key, a quota, an outage) — so one provider's bad day is not the feature's.
//   · THE ANSWER IS HELD TO THE SHAPE (lib/deck/photoDeckSchema): OpenAI by its structured output; Claude by a tool whose
//     input is that schema, its answer checked against it here and, when it does not match, sent back once with exactly
//     what was wrong. Then it is read back field by field (parsePhotoDeckRead): a model that answered something else
//     gives "could not be read", never a half-built deck.
//   · A PICTURE WITH NO DECK IN IT is refused with words for the user (refusedPhotoDeck).
//   · WHAT IT COST is noted on the company's API spend like every other paid call.

import Anthropic from "@anthropic-ai/sdk";
import type { ZodType } from "zod";
import { logServerError } from "@/lib/server-events";
import { anthropicCents } from "@/lib/paidApiCosts";
import { notePaidCall } from "@/lib/trialMeter";
import { runVisionStructured, type VisionEffort } from "@/lib/sdk/openaiVision";
import { ensureModel, resolveVisionModel, isOpenAIEnabled } from "@/lib/sdk/openai";
import { HOUSE_MODEL_DEFAULT, PHOTO_MAX_BYTES } from "@/lib/deck/housePhotoServer";
import { PD_PHOTO_TYPES, PHOTO_DECK_PROMPT, cleanAsk, parsePhotoDeckRead, photoDeckUserPrompt, refusedPhotoDeck, sniffImage, type PdPhotoType, type PhotoDeckRead } from "@/lib/deck/photoDeckRead";
import { photoDeckIssues, photoDeckJsonSchema, photoDeckSchema, unquote, type PhotoDeckStructured } from "@/lib/deck/photoDeckSchema";

/** OpenAI's models for the read, the strongest first, when OPENAI_DECK_PHOTO_MODEL says nothing — each asked of the
 *  key's project before it is used (ensureModel). */
export const DECK_PHOTO_OPENAI_MODELS = ["gpt-6.1-sol", "gpt-6-astra"] as const;

/** Claude's model for the read when ANTHROPIC_DECK_PHOTO_MODEL says nothing. */
export const DECK_PHOTO_CLAUDE_DEFAULT = "claude-opus-5-5";
type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export type PhotoDeckResult =
  | {
      ok: true;
      read: PhotoDeckRead;
      /** The model that answered. */
      by: string;
      /**
       * NOT READ BY CLAUDE, AND WHY (2026-11-22). The owner's decks kept coming back wrong on production while every test
       * read them right: production had no Anthropic key, so OpenAI's cheapest model was reading — and nothing said so.
       * Null when Claude read it. Otherwise the words to show (the studio's size step and review): the key is not set
       * on the server, or Claude failed and why.
       */
      fallback: null | { why: "no-claude-key" | "claude-failed"; words: string };
    }
  | {
      ok: false;
      error: string;
      /** False when the server has no AI key at all: there is nothing to try again. */
      configured: boolean;
      /** "picture": the file itself was refused; "not-a-deck": no deck in it; "busy": try again in a moment; "unreadable": the model's answer could not be used. */
      reason: "picture" | "not-a-deck" | "busy" | "unreadable" | "no-key";
    };

type Provider = "claude" | "openai";
type Asked = { raw: unknown; by: string };

/** The models that can read the picture on this server, the first to be asked first. */
export function photoDeckProviders(): Provider[] {
  const order: Provider[] = process.env.DECK_PHOTO_AI?.trim().toLowerCase() === "openai" ? ["openai", "claude"] : ["claude", "openai"];
  return order.filter((p) => (p === "claude" ? !!process.env.ANTHROPIC_API_KEY?.trim() : isOpenAIEnabled()));
}

/** The picture in a form, checked: its real kind, its weight, its pixels. */
export async function photoDeckPicture(form: FormData): Promise<{ ok: true; type: PdPhotoType; bytes: Buffer; w: number; h: number } | { ok: false; error: string }> {
  const file = form.get("file");
  if (!(file instanceof File)) return { ok: false, error: "No picture was sent." };
  if (file.size <= 0) return { ok: false, error: "That picture is empty. Pick it again." };
  if (file.size > PHOTO_MAX_BYTES) return { ok: false, error: "That picture is too big — it should have been shrunk first. Try again." };
  const bytes = Buffer.from(await file.arrayBuffer());
  const type = sniffImage(bytes);
  if (!type || !(PD_PHOTO_TYPES as readonly string[]).includes(type)) return { ok: false, error: "That file is not a JPG, PNG or WEBP picture." };
  const w = Math.round(Number(form.get("w")));
  const h = Math.round(Number(form.get("h")));
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < 64 || h < 64 || w > 20000 || h > 20000) return { ok: false, error: "The picture's size could not be read. Use a larger, clearer photo." };
  return { ok: true, type, bytes, w, h };
}

/** The tool Claude records the reading with (a plain tool: see lib/deck/photoDeckSchema for why not structured output). */
const CLAUDE_TOOL = "record_deck_reading";
/** Two answers at most: the first, and one more told exactly what did not match the shape. */
const CLAUDE_TRIES = 2;
/** A second answer starts only while this much of the studio's five minutes is left. */
const SECOND_TRY_BEFORE_MS = 150_000;

async function askClaude(pic: { type: PdPhotoType; bytes: Buffer }, ask: string, organizationId: string): Promise<Asked | { stop: string }> {
  const model = process.env.ANTHROPIC_DECK_PHOTO_MODEL?.trim() || DECK_PHOTO_CLAUDE_DEFAULT;
  const said = process.env.ANTHROPIC_DECK_PHOTO_EFFORT?.trim();
  const effort: Effort = said === "low" || said === "medium" || said === "high" || said === "xhigh" || said === "max" ? said : "medium";
  // One retry of a dropped connection or a busy answer inside each request; 100 s each keeps the whole inside five minutes.
  const client = new Anthropic({ maxRetries: 1, timeout: 100_000 });
  const started = Date.now();
  const tools: Anthropic.Beta.BetaTool[] = [
    {
      name: CLAUDE_TOOL,
      description: "Record the reading of the deck in the photo — every field, as the instructions describe. Call it once, with the whole reading.",
      input_schema: photoDeckJsonSchema() as Anthropic.Beta.BetaTool.InputSchema,
      // (Not streamed field by field: with that on, the service hands the input over untidied, and the first real runs
      // came back with a word wrapped in a second pair of quotes — "\"unknown\"" — a second call every time.)
    },
  ];
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    { role: "user", content: [{ type: "image", source: { type: "base64", media_type: pic.type, data: pic.bytes.toString("base64") } }, { type: "text", text: `${photoDeckUserPrompt(ask)} Record it with the ${CLAUDE_TOOL} tool.` }] },
  ];
  let stop = "no-answer";
  for (let attempt = 0; attempt < CLAUDE_TRIES; attempt++) {
    if (attempt > 0 && Date.now() - started > SECOND_TRY_BEFORE_MS) break;
    const res = await client.beta.messages
      .stream({
        model,
        max_tokens: 24_000,
        // Should the model decline a picture, Anthropic's own fallback answers in the same call.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        thinking: { type: "adaptive" },
        output_config: { effort },
        system: PHOTO_DECK_PROMPT,
        tools,
        tool_choice: { type: "auto" },
        messages,
      })
      .finalMessage();
    void notePaidCall("anthropic", "message", { cents: anthropicCents(res.model || model, res.usage.input_tokens, res.usage.output_tokens), orgId: organizationId });
    stop = res.stop_reason ?? "end_turn";
    // Declined, or cut off: no reading in it (a cut-off tool input is half a reading, never used).
    if (stop === "refusal" || stop === "max_tokens") return { stop };
    const call = res.content.find((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use" && b.name === CLAUDE_TOOL);
    // The answer goes back as it came (its thinking with it) before anything is said after it.
    messages.push({ role: "assistant", content: res.content as Anthropic.Beta.BetaContentBlockParam[] });
    if (!call) {
      stop = "no-tool";
      messages.push({ role: "user", content: `Record the reading with the ${CLAUDE_TOOL} tool now — the whole reading, every field.` });
      continue;
    }
    const checked = photoDeckSchema.safeParse(unquote(call.input), { reportInput: true });
    if (checked.success) return { raw: checked.data, by: res.model || model };
    stop = "invalid";
    const issues = photoDeckIssues(checked.error);
    console.warn(`[deck-photo-deck] claude's reading did not match the shape (try ${attempt + 1}): ${issues.slice(0, 300)}`);
    messages.push({ role: "user", content: [{ type: "tool_result", tool_use_id: call.id, is_error: true, content: `The reading does not match the tool's schema: ${issues}. Call ${CLAUDE_TOOL} again with the whole reading, corrected.` }] });
  }
  return { stop };
}

async function askOpenAI(pic: { type: PdPhotoType; bytes: Buffer }, ask: string): Promise<Asked | { stop: string }> {
  // The strongest the key's project has, asked in order (2026-11-22: the house photo's own model, the cheapest one,
  // read the owner's deck with its cut corner on the wrong side): OPENAI_DECK_PHOTO_MODEL, then the larger GPT-6
  // models, then the house photo's, then the estimators' vision model, which every project has.
  const wanted = [process.env.OPENAI_DECK_PHOTO_MODEL?.trim(), ...DECK_PHOTO_OPENAI_MODELS, process.env.OPENAI_HOUSE_MODEL?.trim() || HOUSE_MODEL_DEFAULT].filter((m): m is string => !!m);
  let model = await resolveVisionModel();
  for (const m of wanted) {
    if (await ensureModel(m)) {
      model = m;
      break;
    }
  }
  const e = process.env.OPENAI_DECK_PHOTO_EFFORT?.trim();
  const effort: VisionEffort = e === "low" || e === "medium" ? e : "high";
  const raw = await runVisionStructured<PhotoDeckStructured>({
    // (One schema for both models, written in zod 4, which this helper reads at run time; its type still names zod 3's.)
    schema: photoDeckSchema as unknown as ZodType<PhotoDeckStructured>,
    name: "deck_from_photo",
    model,
    effort,
    detail: "high",
    systemPrompt: PHOTO_DECK_PROMPT,
    userPrompt: photoDeckUserPrompt(ask),
    imageUrl: `data:${pic.type};base64,${pic.bytes.toString("base64")}`,
  });
  return raw ? { raw, by: model } : { stop: "no-answer" };
}

/** A provider's failure in the user's words, and whether trying again can help. */
function failureWords(err: unknown): { error: string; reason: "busy" | "unreadable" | "no-key" } {
  const status = (err as { status?: number })?.status;
  if (err instanceof Anthropic.APIConnectionTimeoutError) return { error: "Reading the photo took too long. Try again — a smaller or clearer photo reads faster.", reason: "busy" };
  if (status === 429 || (typeof status === "number" && status >= 500) || err instanceof Anthropic.APIConnectionError) return { error: "The AI service is busy. Try again in a moment.", reason: "busy" };
  if (status === 401 || status === 403) return { error: "The AI key on the server was not accepted. Tell JobFlex support.", reason: "no-key" };
  if (status === 400 && /credit|billing|quota/i.test(err instanceof Error ? err.message : "")) return { error: "The AI account is out of credit. Tell JobFlex support.", reason: "no-key" };
  return { error: "The photo could not be read. Try again.", reason: "unreadable" };
}

/** Why Claude's call failed, in a few words for the person who can fix it (the feature is an admin's). */
function claudeFailure(err: unknown): string {
  const status = (err as { status?: number })?.status;
  if (status === 401 || status === 403) return "the Anthropic key on the server was not accepted";
  if (status === 400 && /credit|billing|quota/i.test(err instanceof Error ? err.message : "")) return "the Anthropic account is out of credit";
  if (err instanceof Anthropic.APIConnectionTimeoutError) return "it took too long";
  if (status === 429 || (typeof status === "number" && status >= 500)) return "Anthropic was busy";
  return "its call failed";
}

/** What is said when a model other than Claude read the photo: which one, and why Claude did not. */
function notClaudeWords(by: string, claudeSaid: string | null): { why: "no-claude-key" | "claude-failed"; words: string } {
  return claudeSaid
    ? { why: "claude-failed", words: `Claude could not read this photo (${claudeSaid}), so OpenAI's ${by} read it instead. It reads a deck's shape less accurately — check the outline against the photo, or Regenerate in a minute.` }
    : { why: "no-claude-key", words: `Read by OpenAI's ${by}: the Claude key is not set on this server (ANTHROPIC_API_KEY in Vercel). Claude reads a deck's shape, its angles and its stairs much more accurately — add the key, redeploy, then Regenerate.` };
}

/**
 * THE DECK READ OFF ITS PHOTO. The form carries the picture (`file`, shrunk by the browser), its pixels (`w`, `h`) and
 * the builder's note (`ask`). Back comes the reading, or why there is none — always returned, never thrown.
 */
export async function readDeckFromPhotoImage(form: FormData, logAs: { organizationId: string }): Promise<PhotoDeckResult> {
  const pic = await photoDeckPicture(form);
  if (!pic.ok) return { ok: false, error: pic.error, configured: true, reason: "picture" };
  const ask = cleanAsk(form.get("ask"));
  const providers = photoDeckProviders();
  if (!providers.length) return { ok: false, error: "Reading a photo needs the AI key on the server.", configured: false, reason: "no-key" };
  let last: { error: string; reason: "busy" | "unreadable" | "no-key" } = { error: "The photo could not be read. Try again.", reason: "unreadable" };
  /** Why Claude did not answer, once it is known: for the words shown when OpenAI read it instead. */
  let claudeSaid: string | null = null;
  for (const provider of providers) {
    try {
      const answer = provider === "claude" ? await askClaude(pic, ask, logAs.organizationId) : await askOpenAI(pic, ask);
      if ("stop" in answer) {
        // The model answered, but not with a reading: it declined the picture, or ran out of room. The other model may still read it.
        console.warn(`[deck-photo-deck] ${provider} gave no reading (${answer.stop})`);
        last = answer.stop === "refusal" ? { error: "The AI would not read that picture. Try another photo of the deck.", reason: "unreadable" } : { error: "The photo could not be read. Try again, or use a clearer photo.", reason: "unreadable" };
        if (provider === "claude") claudeSaid = answer.stop === "refusal" ? "it declined the picture" : "its answer could not be used";
        continue;
      }
      const read = parsePhotoDeckRead(answer.raw);
      if (!read) {
        console.warn(`[deck-photo-deck] ${provider} answered outside the reading's shape`);
        last = { error: "The photo could not be read. Try again, or use a clearer photo.", reason: "unreadable" };
        if (provider === "claude") claudeSaid = "its answer could not be used";
        continue;
      }
      const refused = refusedPhotoDeck(read);
      if (refused) return { ok: false, error: refused, configured: true, reason: "not-a-deck" };
      return { ok: true, read, by: answer.by, fallback: provider === "claude" ? null : notClaudeWords(answer.by, claudeSaid) };
    } catch (err) {
      logServerError(`deck-photo-deck-${provider}`, err, { kind: "action", organizationId: logAs.organizationId });
      last = failureWords(err);
      if (provider === "claude") claudeSaid = claudeFailure(err);
    }
  }
  return { ok: false, error: last.error, configured: true, reason: last.reason };
}
