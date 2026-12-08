import "server-only";
// BUSINESS ADVISOR · ASKING THE MODEL WHAT THE OWNER SAID (2026-11-23, stage 5). The one place the Advisor calls a
// model so far. It is given the owner's own words and nothing else — no client, no record, no company name — and
// asked for the facts those words state, each with the words it was read from. What comes back is a PROPOSAL:
// ./understand checkProposal throws out everything the words do not carry. The caller has already asked the lock
// (./access) and the meter (./meterServer); this function prices the call and reports the price back.
import { getOpenAI, isOpenAIEnabled, resolveOpenAIModel, samplingOptions } from "@/lib/sdk/openai";
import { openAiChatCents } from "@/lib/paidApiCosts";
import { TEXT_MAX, UNDERSTAND_SYSTEM, proposalSchema, readProposal, type Draft, type DraftField, type Dropped } from "./understand";

export type ReadResult =
  | { ok: true; fields: DraftField[]; offered: number; dropped: Dropped[]; model: string; promptTokens: number; completionTokens: number; cents: number }
  | { ok: false; error: string; cents: number };

export const AI_OFF = "The AI reader is not set up on this server, so the Advisor cannot read text yet.";
export const AI_FAILED = "The Advisor could not read that just now. What you typed is kept. Try again in a moment.";

/** The JSON object in a model's answer, or null. Shared with the other files that ask a model (./snapshotServer). */
export function jsonOf(text: string): unknown | null {
  try {
    return JSON.parse(text);
  } catch {
    const a = text.indexOf("{");
    const b = text.lastIndexOf("}");
    if (a < 0 || b <= a) return null;
    try {
      return JSON.parse(text.slice(a, b + 1));
    } catch {
      return null;
    }
  }
}

/** What the draft already says, so "three crews, not two" can be read as a correction. Values only: no quotes, no ids of anything. */
function draftLines(draft: Draft): string {
  if (!draft.fields.length) return "";
  return `Already understood from them (a new statement about one of these corrects it):\n${draft.fields.map((f) => `- ${f.id}: ${JSON.stringify(f.value)}`).join("\n")}`;
}

export async function readOwnerWords(text: string, draft: Draft, from: DraftField["from"] = "owner_text"): Promise<ReadResult> {
  if (!isOpenAIEnabled()) return { ok: false, error: AI_OFF, cents: 0 };
  const said = text.slice(0, TEXT_MAX);
  let cents = 0;
  try {
    const ai = getOpenAI();
    const model = await resolveOpenAIModel();
    const completion = await ai.chat.completions.create({
      model,
      ...(await samplingOptions(0)),
      messages: [
        { role: "system", content: UNDERSTAND_SYSTEM },
        { role: "user", content: [draftLines(draft), `THE CONTRACTOR'S TEXT:\n${said}`].filter(Boolean).join("\n\n") },
      ],
      response_format: { type: "json_object" },
    });
    const promptTokens = completion.usage?.prompt_tokens ?? 0;
    const completionTokens = completion.usage?.completion_tokens ?? 0;
    cents = openAiChatCents(model, promptTokens, completionTokens);
    const raw = jsonOf(completion.choices[0]?.message?.content ?? "");
    const parsed = proposalSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: AI_FAILED, cents };
    // How many fields the model offered, and why each one not kept was not kept — names and reasons only.
    const offered = Math.min(40, Array.isArray((raw as { fields?: unknown }).fields) ? (raw as { fields: unknown[] }).fields.length : 0);
    const read = readProposal(said, parsed.data, from);
    const shape: Dropped[] = Array.from({ length: Math.max(0, offered - parsed.data.fields.length) }, () => ({ id: null, why: "shape" }));
    return { ok: true, fields: read.fields, offered, dropped: [...shape, ...read.dropped].slice(0, 40), model, promptTokens, completionTokens, cents };
  } catch (err) {
    console.warn(`[advisor] model read failed: ${err instanceof Error ? err.message : String(err)}`);
    return { ok: false, error: AI_FAILED, cents };
  }
}
