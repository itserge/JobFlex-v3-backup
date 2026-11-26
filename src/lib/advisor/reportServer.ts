import "server-only";
// BUSINESS ADVISOR · ASKING THE MODEL FOR THE HEALTH REPORT'S READING (2026-11-26, stage 14 part 2; the rules are
// ./report). The fifth place the Advisor calls a model. It is given the instructions and the numbered facts — the same
// facts as the first advice, with the period comparisons code made — and nothing else: no client, no name, no address,
// no record's text; this file reads no database. What comes back is a PROPOSAL for ./report checkReport. The caller
// has already asked the lock (./access) and the meter (./meterServer).
import { getOpenAI, isOpenAIEnabled, resolveOpenAIModel, samplingOptions } from "@/lib/sdk/openai";
import { openAiChatCents } from "@/lib/paidApiCosts";
import type { GoalId } from "./focus";
import { reportSchema, reportSystem, type RawReport } from "./report";
import { ADVISOR_SEED, MODEL_CALL_MS, factsForModel, secondTry, shapeParts, type Problem, type SnapFact } from "./snapshot";
import { jsonOf } from "./understandServer";

/** A call that hangs is a failed call — given up after MODEL_CALL_MS, never retried by the SDK. */
const CALL_LIMITS = { timeout: MODEL_CALL_MS, maxRetries: 0 } as const;

export type WrittenReport = { ok: true; raw: RawReport; model: string; promptTokens: number; completionTokens: number; cents: number } | { ok: false; error: "off" | "failed" | "shape"; cents: number; parts?: string[] };

/** `fix`, `parts`, `previous`: as for the first advice (./snapshotServer) — set only for the one second try. */
export async function writeReport(facts: SnapFact[], goal: GoalId | null, fix: readonly Problem[] | null = null, parts: readonly string[] = [], previous: string | null = null): Promise<WrittenReport> {
  if (!isOpenAIEnabled()) return { ok: false, error: "off", cents: 0 };
  let cents = 0;
  try {
    const ai = getOpenAI();
    const model = await resolveOpenAIModel();
    const completion = await ai.chat.completions.create({
      model,
      ...(await samplingOptions(0, ADVISOR_SEED)),
      messages: [
        { role: "system", content: reportSystem(goal) },
        { role: "user", content: `THE FACTS FOR THE HEALTH REPORT:\n${factsForModel(facts)}` },
        ...(fix && previous ? [{ role: "assistant" as const, content: previous }] : []),
        ...(fix ? [{ role: "user" as const, content: secondTry(fix, parts, previous !== null) }] : []),
      ],
      response_format: { type: "json_object" },
    }, CALL_LIMITS);
    const promptTokens = completion.usage?.prompt_tokens ?? 0;
    const completionTokens = completion.usage?.completion_tokens ?? 0;
    cents = openAiChatCents(model, promptTokens, completionTokens);
    const parsed = reportSchema.safeParse(jsonOf(completion.choices[0]?.message?.content ?? ""));
    if (!parsed.success) return { ok: false, error: "shape", cents, parts: shapeParts(parsed.error) };
    return { ok: true, raw: parsed.data, model, promptTokens, completionTokens, cents };
  } catch (err) {
    console.warn(`[advisor] health report failed: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`);
    return { ok: false, error: "failed", cents };
  }
}
