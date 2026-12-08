import "server-only";
// BUSINESS ADVISOR · ASKING THE MODEL FOR THE FIRST ADVICE (2026-11-23, stage 7; the rules are ./snapshot). The
// third place the Advisor calls a model. It is given the instructions and the numbered facts (./snapshot assemble) —
// what the owner told the Advisor, what JobFlex holds as counts and sums, what code calculated, and what is not
// known — and, since stage 8, the approved entries of the evidence library, which are public quotations and say
// nothing about the company. No client, no name, no address, no record's text: this file reads no database. What comes back is a
// PROPOSAL: ./snapshot checkSnapshot throws out every line with a number, a source, a profit figure or a score the
// facts do not carry. The caller has already asked the lock (./access) and the meter (./meterServer).
import { getOpenAI, isOpenAIEnabled, resolveOpenAIModel, samplingOptions } from "@/lib/sdk/openai";
import { openAiChatCents } from "@/lib/paidApiCosts";
import type { GoalId } from "./focus";
import { ADVISOR_SEED, MODEL_CALL_MS, factsForModel, secondTry, shapeParts, snapshotSchema, snapshotSystem, sourcesForModel, type Problem, type RawSnapshot, type SnapFact, type SnapSource } from "./snapshot";
import { jsonOf } from "./understandServer";

/** A call that hangs is a failed call — given up after MODEL_CALL_MS, never retried by the SDK — not a function the platform kills with nothing recorded. */
const CALL_LIMITS = { timeout: MODEL_CALL_MS, maxRetries: 0 } as const;

export type WrittenSnapshot = { ok: true; raw: RawSnapshot; model: string; promptTokens: number; completionTokens: number; cents: number } | { ok: false; error: "off" | "failed" | "shape"; cents: number; parts?: string[] };

/**
 * `fix`: the kinds of thing the checks threw out of a first answer — set only for the one second try.
 * `sources`: the approved entries of the evidence library that fit this company (./snapshot fitSources); the model
 * may attach one by its id, nothing more.
 */
export async function writeSnapshot(facts: SnapFact[], goal: GoalId | null, fix: readonly Problem[] | null = null, sources: readonly SnapSource[] = [], parts: readonly string[] = [], previous: string | null = null): Promise<WrittenSnapshot> {
  if (!isOpenAIEnabled()) return { ok: false, error: "off", cents: 0 };
  let cents = 0;
  try {
    const ai = getOpenAI();
    const model = await resolveOpenAIModel();
    const completion = await ai.chat.completions.create({
      model,
      ...(await samplingOptions(0, ADVISOR_SEED)),
      messages: [
        { role: "system", content: snapshotSystem(goal, sources.length > 0) },
        { role: "user", content: `THE FACTS:\n${factsForModel(facts)}${sources.length ? `\n\nTHE SOURCES:\n${sourcesForModel(sources)}` : ""}` },
        // A first answer that could be shown is handed back, so the second try amends it and does not start from nothing.
        ...(fix && previous ? [{ role: "assistant" as const, content: previous }] : []),
        ...(fix ? [{ role: "user" as const, content: secondTry(fix, parts, previous !== null) }] : []),
      ],
      response_format: { type: "json_object" },
    }, CALL_LIMITS);
    const promptTokens = completion.usage?.prompt_tokens ?? 0;
    const completionTokens = completion.usage?.completion_tokens ?? 0;
    cents = openAiChatCents(model, promptTokens, completionTokens);
    const parsed = snapshotSchema.safeParse(jsonOf(completion.choices[0]?.message?.content ?? ""));
    // A reply in the wrong shape gets the one second try, like any other (./advise twoTries).
    if (!parsed.success) return { ok: false, error: "shape", cents, parts: shapeParts(parsed.error) };
    return { ok: true, raw: parsed.data, model, promptTokens, completionTokens, cents };
  } catch (err) {
    console.warn(`[advisor] first advice failed: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`);
    return { ok: false, error: "failed", cents };
  }
}
