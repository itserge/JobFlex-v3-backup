// WOOD STUDIO · THE SHAPE THE AI'S READING IS HELD TO (2026-11-24). One schema for both models (lib/wood/aiServer):
// OpenAI's structured output takes it whole; Claude gets it as a tool's input schema and its answer is checked here
// (the same way AI Photo to Deck does it — lib/deck/photoDeckSchema explains why). Every field is required and none is
// nullable: "could not tell" is the list's own "unknown", a 0 or an empty string. Server only in practice.

import { z } from "zod/v4";
import {
  WR_AMOUNT, WR_BASES, WR_CURVE_TO, WR_EDGES, WR_FINISHES, WR_GRAINS, WR_LEGS, WR_PATTERNS, WR_SHAPES, WR_SHEENS, WR_STEELS, WR_STRETCHERS, WR_SUBJECTS, WR_TOPS, WR_USES, WR_YES_NO,
} from "./describe";

const yn = z.enum(WR_YES_NO);

export const woodReadingSchema = z.object({
  subject: z.object({ kind: z.enum(WR_SUBJECTS), confidence: z.number(), reason: z.string() }),
  summary: z.string(),
  use: z.enum(WR_USES),
  seats: z.number(),
  size: z.object({ statedLengthIn: z.number(), statedWidthIn: z.number(), statedHeightIn: z.number(), statedThickIn: z.number(), estLengthIn: z.number(), estWidthIn: z.number(), estHeightIn: z.number(), estThickIn: z.number() }),
  top: z.object({ kind: z.enum(WR_TOPS), shape: z.enum(WR_SHAPES), edge: z.enum(WR_EDGES), breadboard: yn }),
  base: z.object({ style: z.enum(WR_BASES), legs: z.enum(WR_LEGS), legsRounded: yn, curve: z.enum(WR_AMOUNT), curveTo: z.enum(WR_CURVE_TO), taper: z.enum(WR_AMOUNT), aprons: yn, stretcher: z.enum(WR_STRETCHERS), shelf: yn, legThickShare: z.number() }),
  woods: z.object({ main: z.string(), accent: z.string(), base: z.string(), look: z.string() }),
  board: z.object({ grain: z.enum(WR_GRAINS), pattern: z.enum(WR_PATTERNS), woods: z.array(z.string()), stripIn: z.number(), juiceGroove: yn, handles: yn, feet: yn }),
  finish: z.object({ kind: z.enum(WR_FINISHES), sheen: z.enum(WR_SHEENS) }),
  steel: z.enum(WR_STEELS),
  riverHex: z.string(),
  money: z.object({ sellPrice: z.number(), laborRate: z.number() }),
  cannot: z.array(z.string()),
  assumed: z.array(z.string()),
});
export type WoodReadingStructured = z.infer<typeof woodReadingSchema>;

export const woodReadingJsonSchema = (): Record<string, unknown> => z.toJSONSchema(woodReadingSchema) as Record<string, unknown>;

/** What was wrong with an answer, in lines the model can act on. */
export function woodReadingIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 12)
    .map((i) => `${i.path.join(".") || "(the whole reading)"}: ${i.message}`)
    .join("; ")
    .slice(0, 1500);
}
