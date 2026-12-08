import "server-only";

// ROOF TRACE · THE AI THAT LOOKS AT THE ROOF (2026-11-16). One round = one question: the pictures and the drawing so
// far in, the whole corrected drawing out (lib/roofTrace/autoDraw aiDrawingSchema), with the tokens it took. OpenAI
// is the one wired now (owner, 2026-11-16: "later on, we will connect Anthropic to test. For now, let's just finish
// the drawing model") — a second AI is another RoofAi beside it, and lib/roofTrace/autoServer takes either.
//
// OpenAI: the Responses API held to the schema (Structured Outputs), the pictures at their own pixels ("original",
// what OpenAI advises when the answer is coordinates; "high" where a model does not know it). The model is
// OPENAI_ROOF_MODEL (default gpt-6.1-sol), its thinking OPENAI_ROOF_EFFORT (default medium); a model the key's project
// lacks falls back to the estimators' vision model, said once in the log.

import { zodTextFormat } from "openai/helpers/zod";
import { openAiChatCents } from "@/lib/paidApiCosts";
import { ensureModel, getOpenAI, resolveVisionModel, isOpenAIEnabled, isReasoningModelName } from "@/lib/sdk/openai";
import { aiDrawingSchema } from "./autoDraw";
import type { RoofAi } from "./autoRun";

export type { RoofAi, RoofAiAnswer, RoofAiRound } from "./autoRun";

export const ROOF_OPENAI_DEFAULT = "gpt-6.1-sol";

export function openAiRoof(): RoofAi {
  let chosen: Promise<string> | null = null;
  const model = () => {
    if (!chosen) {
      chosen = (async () => {
        const wanted = process.env.OPENAI_ROOF_MODEL?.trim() || ROOF_OPENAI_DEFAULT;
        if (await ensureModel(wanted)) return wanted;
        const fallback = await resolveVisionModel();
        console.warn(`[roof-trace-auto] "${wanted}" is not available to this key's project — drawing with "${fallback}". Set OPENAI_ROOF_MODEL to a model the project has.`);
        return fallback;
      })();
    }
    return chosen;
  };
  return {
    provider: "openai",
    model,
    ready: () => isOpenAIEnabled(),
    cents: (m, i, o) => openAiChatCents(m, i, o),
    async ask(round) {
      // one deadline for the question, the "high" retry included; no quiet retries past it
      const deadline = Date.now() + round.timeoutMs;
      const m = await model();
      // a small question (one line, lib/roofTrace/lineChecks) says how hard to think; the rest use the server's setting
      const effort = round.effort ?? ((process.env.OPENAI_ROOF_EFFORT?.trim() as "low" | "medium" | "high" | undefined) || "medium");
      const run = (detail: "original" | "high") =>
        getOpenAI().responses.parse({
          model: m,
          ...(isReasoningModelName(m) ? { reasoning: { effort } } : {}),
          max_output_tokens: 32_000,
          input: [
            { role: "system", content: round.system },
            {
              role: "user",
              content: [
                { type: "input_text", text: round.prompt },
                // "original" is newer than this SDK's type for the field; the API takes it (lib/sdk/openaiVision).
                ...round.images.map((url) => ({ type: "input_image" as const, image_url: url, detail: detail as "high" })),
              ],
            },
          ],
          text: { format: zodTextFormat(aiDrawingSchema, "roof_lines") },
        }, { timeout: Math.max(1_000, deadline - Date.now()), maxRetries: 0 });
      let res;
      try {
        res = await run("original");
      } catch (err) {
        const status = (err as { status?: number })?.status;
        if (status === 400 && /detail/i.test(err instanceof Error ? err.message : String(err))) res = await run("high");
        else throw err;
      }
      return { drawing: res.output_parsed ?? null, tokensIn: res.usage?.input_tokens ?? 0, tokensOut: res.usage?.output_tokens ?? 0 };
    },
  };
}
