import "server-only";
// BUSINESS ADVISOR · ASKING THE MODEL TO ANSWER THE OWNER'S QUESTION (2026-11-24, stage 9; the rules are ./decision).
// The fourth place the Advisor calls a model. It is given the instructions for the case, the owner's question in their
// own words, the numbered facts (./snapshot assemble — what the owner confirmed, JobFlex's counts and totals, code's
// arithmetic, what is unknown) and the approved sources that fit. No client, no name, no address, no record's text:
// this file reads no database. What comes back is a PROPOSAL for ./decision checkDecision.
import { getOpenAI, isOpenAIEnabled, resolveOpenAIModel, samplingOptions } from "@/lib/sdk/openai";
import { openAiChatCents } from "@/lib/paidApiCosts";
import { decisionSchema, decisionSystem, type CaseDef, type RawDecision } from "./decision";
import { pageKindIn } from "./page";
import { ADVISOR_SEED, MODEL_CALL_MS, factsForModel, secondTry, shapeParts, sourcesForModel, type Problem, type SnapFact, type SnapSource } from "./snapshot";
import { jsonOf } from "./understandServer";

/** A call that hangs is a failed call — given up after MODEL_CALL_MS, never retried by the SDK — not a function the platform kills with nothing recorded. */
const CALL_LIMITS = { timeout: MODEL_CALL_MS, maxRetries: 0 } as const;

export type WrittenDecision = { ok: true; raw: RawDecision; model: string; promptTokens: number; completionTokens: number; cents: number } | { ok: false; error: "off" | "failed" | "shape"; cents: number; parts?: string[] };

/**
 * `fix`: the kinds of thing the checks threw out of a first answer — set only for the one second try. `parts`: the
 * parts a wrong-shape reply had missing. `previous`: a first answer that could be shown and is only missing
 * something — handed back, so the second try amends it and does not start from nothing (as ./snapshotServer does).
 */
export async function writeDecision(question: string, facts: SnapFact[], def: CaseDef, fix: readonly Problem[] | null = null, sources: readonly SnapSource[] = [], parts: readonly string[] = [], previous: string | null = null): Promise<WrittenDecision> {
  if (!isOpenAIEnabled()) return { ok: false, error: "off", cents: 0 };
  let cents = 0;
  try {
    const ai = getOpenAI();
    const model = await resolveOpenAIModel();
    const completion = await ai.chat.completions.create({
      model,
      ...(await samplingOptions(0, ADVISOR_SEED)),
      messages: [
        { role: "system", content: decisionSystem(def, sources.length > 0, pageKindIn(facts)) },
        { role: "user", content: `THE QUESTION:\n${question}\n\nTHE FACTS:\n${factsForModel(facts)}${sources.length ? `\n\nTHE SOURCES:\n${sourcesForModel(sources)}` : ""}` },
        ...(fix && previous ? [{ role: "assistant" as const, content: previous }] : []),
        ...(fix ? [{ role: "user" as const, content: secondTry(fix, parts, previous !== null) }] : []),
      ],
      response_format: { type: "json_object" },
    }, CALL_LIMITS);
    const promptTokens = completion.usage?.prompt_tokens ?? 0;
    const completionTokens = completion.usage?.completion_tokens ?? 0;
    cents = openAiChatCents(model, promptTokens, completionTokens);
    const parsed = decisionSchema.safeParse(jsonOf(completion.choices[0]?.message?.content ?? ""));
    // A reply in the wrong shape gets the one second try, like any other (./advise twoTries).
    if (!parsed.success) return { ok: false, error: "shape", cents, parts: shapeParts(parsed.error) };
    return { ok: true, raw: parsed.data, model, promptTokens, completionTokens, cents };
  } catch (err) {
    console.warn(`[advisor] answer failed: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`);
    return { ok: false, error: "failed", cents };
  }
}
