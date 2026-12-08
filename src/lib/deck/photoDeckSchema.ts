// AI PHOTO TO DECK · THE SHAPE THE MODEL IS HELD TO (2026-11-20). The reading of ./photoDeckRead as a schema for
// structured output — the same one for both models that can read the picture (lib/deck/photoDeckServer): Anthropic's
// helper reads zod 4 schemas, and OpenAI's reads them too, so there is one shape and nothing to keep in step.
//
// Every field is required and none is nullable: "could not tell" is a word of the field's own list ("unknown") or a
// zero, as the prompt says — the model never has a hole to fall into. What the model writes is checked against this
// schema (photoDeckSchema.safeParse) and then read back field by field (parsePhotoDeckRead): two nets.
//
// HOW EACH MODEL IS HELD TO IT (2026-11-20, the first real runs): OpenAI's structured output takes it whole. Anthropic's
// structured output does not — "the compiled grammar is too large": its limit sits right at this many fields (a
// version trimmed to the edge passed, two more fields failed it, whether nested or flat), too near to build on. So
// Claude is given it as a TOOL's input schema, which guides without compiling, and the server checks the answer
// against it, telling the model exactly what was wrong for one more try (lib/deck/photoDeckServer).
//
// Server only in practice (the studio's browser never needs it): keep it out of ./photoDeckRead, which the studio loads.

// (zod 3.25 ships zod 4 under this path; the SDK helpers want it — see lib/roofTrace/claudeAi.)
import { z } from "zod/v4";
import {
  PD_ALIGN, PD_BALUSTERS, PD_BOARDS, PD_CERTAINTY, PD_CORNERS, PD_DIRECTIONS, PD_FEATURES, PD_FEATURE_SIDES, PD_HEIGHTS, PD_LOWER, PD_PLACEMENTS, PD_RAIL_INFILLS,
  PD_EDGE_KINDS, PD_EDGE_SEEN, PD_HOUSE_ROOFS, PD_RAIL_SYSTEMS, PD_RAIL_WHERE, PD_ROOFS, PD_SHAPES, PD_SKIRTS, PD_STAIR_SHAPES, PD_STAIR_SIDES, PD_SUBJECTS, PD_YES_NO,
} from "./photoDeckRead";

const certainty = z.enum(PD_CERTAINTY);

// In the order it is written: what the picture is and the deck in a sentence, before its parts.
export const photoDeckSchema = z.object({
  subject: z.object({ kind: z.enum(PD_SUBJECTS), confidence: z.number(), reason: z.string() }),
  summary: z.string(),
  placement: z.enum(PD_PLACEMENTS),
  shape: z.object({
    kind: z.enum(PD_SHAPES), widthToDepth: z.number(), notchCorner: z.enum(PD_CORNERS), notchWidthShare: z.number(), notchDepthShare: z.number(), other: z.string(), certainty,
    sections: z.array(z.object({ from: z.number(), to: z.number(), depthShare: z.number(), clipLeft: z.boolean(), clipRight: z.boolean() })),
    outline: z.array(z.object({ heading: z.number(), length: z.number(), kind: z.enum(PD_EDGE_KINDS), seen: z.enum(PD_EDGE_SEEN) })),
  }),
  size: z.object({ statedWidthFt: z.number(), statedDepthFt: z.number(), statedHeightIn: z.number(), estWidthFt: z.number(), estDepthFt: z.number(), estHeightIn: z.number(), basis: z.string(), heightClass: z.enum(PD_HEIGHTS) }),
  levels: z.object({ count: z.number(), lower: z.enum(PD_LOWER), widthShare: z.number(), depthShare: z.number(), align: z.enum(PD_ALIGN), stepsDown: z.number(), certainty }),
  decking: z.object({ material: z.enum(PD_BOARDS), colorName: z.string(), hex: z.string(), direction: z.enum(PD_DIRECTIONS), border: z.number(), borderHex: z.string(), breakers: z.number(), certainty }),
  railing: z.object({ present: z.enum(PD_YES_NO), system: z.enum(PD_RAIL_SYSTEMS), infill: z.enum(PD_RAIL_INFILLS), balusters: z.enum(PD_BALUSTERS), colorName: z.string(), hex: z.string(), drinkCap: z.boolean(), lights: z.boolean(), where: z.enum(PD_RAIL_WHERE), certainty }),
  stairs: z.array(z.object({ side: z.enum(PD_STAIR_SIDES), along: z.number(), widthFt: z.number(), steps: z.number(), shape: z.enum(PD_STAIR_SHAPES), from: z.enum(["upper", "lower"]), certainty })),
  roof: z.object({ kind: z.enum(PD_ROOFS), other: z.string(), from: z.number(), to: z.number(), depthShare: z.number(), certainty }),
  house: z.object({ seen: z.enum(PD_YES_NO), storeys: z.number(), roof: z.enum(PD_HOUSE_ROOFS), sidingHex: z.string(), roofHex: z.string() }),
  skirt: z.enum(PD_SKIRTS),
  features: z.array(z.object({ kind: z.enum(PD_FEATURES), side: z.enum(PD_FEATURE_SIDES), along: z.number(), lengthFt: z.number(), name: z.string() })),
  seen: z.array(z.string()),
  assumed: z.array(z.string()),
  missing: z.array(z.string()),
  notable: z.array(z.string()),
  confidence: z.number(),
});
export type PhotoDeckStructured = z.infer<typeof photoDeckSchema>;

/** The schema as JSON Schema, for a tool's input (Anthropic). */
export const photoDeckJsonSchema = (): Record<string, unknown> => z.toJSONSchema(photoDeckSchema) as Record<string, unknown>;

/** What was wrong with an answer, in a few lines the model can act on: "railing.system: expected one of …". */
export function photoDeckIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 12)
    .map((i) => `${i.path.join(".") || "(the whole reading)"}: ${i.message}${"input" in i && i.input !== undefined ? ` (got ${JSON.stringify(i.input).slice(0, 60)})` : ""}`)
    .join("; ")
    .slice(0, 1500);
}

/** A word written twice-quoted ("\"unknown\"") read as the word: the answer's own slip, not a different answer. */
export function unquote(v: unknown): unknown {
  if (typeof v === "string") {
    if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
      try {
        const inner: unknown = JSON.parse(v);
        if (typeof inner === "string") return inner;
      } catch {
        /* not a quoted string after all */
      }
    }
    return v;
  }
  if (Array.isArray(v)) return v.map(unquote);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unquote(x)]));
  return v;
}
