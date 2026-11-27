import "server-only";
// BUSINESS ADVISOR · ASKING THE MODEL WHAT A FILE'S COLUMNS ARE (2026-11-26, stage 16 part 2 — the founder's choice:
// "rules, then AI, then you"). The sixth place the Advisor calls a model. It is given, for each column the rules left
// unused, the column's header and — only where they cannot name a customer — a few of its sums or the few values it
// repeats (./history askAbout): never the whole file, never a row, never the company's name. It is asked what each
// column holds. What comes back is a SUGGESTION: ./history
// applyAiGuesses keeps it only where the cells agree, and the owner checks every column before anything is used.
// The caller has already asked the lock (./access) and the meter (./meterServer).
import { getOpenAI, isOpenAIEnabled, resolveOpenAIModel, samplingOptions } from "@/lib/sdk/openai";
import { openAiChatCents } from "@/lib/paidApiCosts";
import { COLUMNS_SYSTEM, askedLine, columnsSchema, type AskedColumn } from "./history";
import { ADVISOR_SEED, MODEL_CALL_MS } from "./snapshot";
import { jsonOf } from "./understandServer";

const CALL_LIMITS = { timeout: MODEL_CALL_MS, maxRetries: 0 } as const;

export type ColumnsRead = { ok: true; raw: ReturnType<typeof columnsSchema.parse>; cents: number } | { ok: false; cents: number };

export async function readColumns(asked: AskedColumn[]): Promise<ColumnsRead> {
  if (!asked.length || !isOpenAIEnabled()) return { ok: false, cents: 0 };
  let cents = 0;
  try {
    const ai = getOpenAI();
    const model = await resolveOpenAIModel();
    const completion = await ai.chat.completions.create(
      {
        model,
        ...(await samplingOptions(0, ADVISOR_SEED)),
        messages: [
          { role: "system", content: COLUMNS_SYSTEM },
          { role: "user", content: `THE COLUMNS:\n${asked.map(askedLine).join("\n")}` },
        ],
        response_format: { type: "json_object" },
      },
      CALL_LIMITS,
    );
    cents = openAiChatCents(model, completion.usage?.prompt_tokens ?? 0, completion.usage?.completion_tokens ?? 0);
    const parsed = columnsSchema.safeParse(jsonOf(completion.choices[0]?.message?.content ?? ""));
    return parsed.success ? { ok: true, raw: parsed.data, cents } : { ok: false, cents };
  } catch (err) {
    console.warn(`[advisor] columns read failed: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`);
    return { ok: false, cents };
  }
}
