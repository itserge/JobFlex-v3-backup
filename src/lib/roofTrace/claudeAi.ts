import "server-only";

// ROOF TRACE · CLAUDE AS THE DRAWER (2026-11-17). The one careful look of ./claudeDraw, asked of Anthropic's API with
// the official SDK: the pictures and the words in, the plan out — held to its shape (structured output), streamed (a
// long think followed by a long answer would otherwise run into the non-streaming time limit), with the tokens it
// took. The model is ANTHROPIC_ROOF_MODEL (default claude-opus-5-5), how hard it thinks ANTHROPIC_ROOF_EFFORT (default
// high: on the roof this was tried on, a lighter think was three times faster and read the roof clearly worse).
// Thinking is the model's own (adaptive). Should the model decline a picture, Anthropic's own fallback answers in the
// same call (server-side fallbacks).

import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
// the SDK's helper reads zod 4 schemas; zod 3.25 ships them under this path
import { z } from "zod/v4";
import { CLAUDE_LINE_TYPES, ROOF_LEVELS, cleanPlan, type ClaudeAsker } from "./claudeDraw";

export const ROOF_CLAUDE_DEFAULT = "claude-opus-5-5";
type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/** List price, dollars a million tokens in and out (a model not listed here is drawn with, and its cost shown as 0). */
const PRICE: Record<string, [number, number]> = { "claude-opus-5-5": [4, 20], "claude-sonnet-5-5": [2, 10], "claude-fable-5-2": [8, 40] };

// in the order it is written: what the roof is (the reading, each roof and its level) before where its corners are
const planSchema = z.object({
  reading: z.string(),
  roofs: z.array(z.object({ name: z.string(), level: z.enum(ROOF_LEVELS), x: z.number(), y: z.number() })),
  points: z.array(z.object({ id: z.string(), what: z.string(), x: z.number(), y: z.number(), seen: z.boolean() })),
  lines: z.array(z.object({ a: z.string(), b: z.string(), type: z.enum(CLAUDE_LINE_TYPES), eaveAbove: z.boolean() })),
  notRoof: z.array(z.string()),
});

export const isClaudeRoofEnabled = () => !!process.env.ANTHROPIC_API_KEY?.trim();

export function claudeRoof(): ClaudeAsker {
  const model = process.env.ANTHROPIC_ROOF_MODEL?.trim() || ROOF_CLAUDE_DEFAULT;
  const asked = process.env.ANTHROPIC_ROOF_EFFORT?.trim();
  const effort: Effort = asked === "low" || asked === "medium" || asked === "high" || asked === "xhigh" || asked === "max" ? asked : "high";
  return {
    provider: "anthropic",
    model,
    ready: isClaudeRoofEnabled,
    cents: (tokensIn, tokensOut) => { const p = PRICE[model]; return p ? ((tokensIn * p[0] + tokensOut * p[1]) / 1e6) * 100 : 0; },
    async plan(req) {
      // one try at the long look (a second would not fit the function's time); the key comes from ANTHROPIC_API_KEY
      const client = new Anthropic({ maxRetries: 0, timeout: req.timeoutMs });
      const res = await client.beta.messages
        .stream({
          model,
          max_tokens: 48_000,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          thinking: { type: "adaptive" },
          output_config: { effort, format: zodOutputFormat(planSchema) },
          system: req.system,
          messages: [{ role: "user", content: [...req.images.map((data) => ({ type: "image" as const, source: { type: "base64" as const, media_type: "image/png" as const, data } })), { type: "text" as const, text: req.prompt }] }],
        })
        .finalMessage();
      const stop = res.stop_reason ?? "end_turn";
      const usage = { tokensIn: res.usage.input_tokens, tokensOut: res.usage.output_tokens };
      if (stop !== "end_turn") return { plan: null, stop, ...usage };
      const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        /* not the plan's shape: no drawing */
      }
      return { plan: cleanPlan(parsed), stop, ...usage };
    },
    explain(err) {
      if (err instanceof Anthropic.AuthenticationError) return "Anthropic did not accept the key on this server (ANTHROPIC_API_KEY). Check it in Vercel.";
      if (err instanceof Anthropic.PermissionDeniedError) return "This Anthropic key may not use the drawing model. Check the key's workspace in the Anthropic console.";
      if (err instanceof Anthropic.RateLimitError) return "Anthropic is limiting requests on this account just now. Start the drawing again in a minute.";
      if (err instanceof Anthropic.BadRequestError) return /credit|billing/i.test(err.message) ? "The Anthropic account is out of credit. Add credit in the Anthropic console (Billing), then start the drawing again." : `Anthropic did not take the request (${err.message.slice(0, 140)}).`;
      if (err instanceof Anthropic.APIConnectionTimeoutError) return "Claude did not finish the drawing in time. Start it again.";
      if (err instanceof Anthropic.APIConnectionError) return "The connection to Anthropic dropped. Start the drawing again.";
      if (err instanceof Anthropic.APIError) return `Anthropic answered with an error (${err.status ?? "no status"}). Start the drawing again in a minute.`;
      return `The drawing stopped (${err instanceof Error ? err.message.slice(0, 140) : "unknown error"}). Start it again.`;
    },
  };
}
