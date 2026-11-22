import { z } from "zod";
import { clarifyQuestionSchema, type ClarifyQuestion } from "@/lib/estimatorSchema";

// VIDEO ESTIMATOR — the contract between the walkthrough analysis action
// (actions/videoEstimator.ts) and whatever renders it (the desktop blueprint
// page and the handheld build, through use-video-estimator.ts).
//
// Kept OUT of the "use server" file for the same reason estimatorSchema.ts is:
// a "use server" module may only export async functions, and both surfaces
// need the types and the brief composer on the client.
//
// WHAT THE ANALYSIS IS, AND IS NOT
// It is the READING of the video — what was built, what was said, what was
// measured, what is still unknown. It is deliberately not an estimate: pricing
// is the Smart Proposal pipeline's job (generateAdvancedEstimate and friends),
// and this module's `briefFromAnalysis` is the seam between the two. One
// pricing engine for every intake, so a fence walked on video and a fence typed
// into the brief price the same way.
//
// THE READING GOT DEEPER ON 2026-10-14 (owner: "everything you say and what it
// sees — material, labor, all procedures, what's behind: replace a sink, then
// logically under the sink"). Beside the scope it now carries `work` (every
// task said or shown), `behind` (the look-ahead: what each task brings with it,
// with how sure the reader is), `steps` (the procedure in build order, with
// materials and labor) and `permits`. All four are additive with defaults, so
// a reading in the old shape still parses; briefFromAnalysis writes them into
// the brief as lines for the planner to price. Free text in the new fields is
// CLIPPED rather than refused — one over-long sentence from the model must not
// fail the whole reading.
//
// AND NOTHING THE MODEL WRITES REFUSES A READING ANY MORE (2026-11-21; owner: "make it very professional and high
// accuracy … working professionally"). The older fields still had hard caps — a 17th measurement, a 241-character
// site note, a ninth captioned frame — and one of them over the line threw the WHOLE reading away after the
// contractor had waited for it. Every list is now cut to its cap and every text clipped; an item that makes no
// sense is dropped alone. Each measurement also says what it was MEASURED AGAINST (`basis`: "entry door, 80 in",
// "said at 00:42", "tape in frame") and which still shows it (`frame`), and the reading names the KIND OF JOB in
// its own words (`jobKind`: "interior repaint", "kitchen remodel", "crown and baseboard") beside the six types the
// pricing engine has procedures for — so a paint job is priced as a paint job, not as "other".

/** The project types the pricing pipeline already knows (advanced-ai-data
 *  PROJECT_TYPES). The analysis picks one so the planner prompt sees a
 *  vocabulary it was tuned on. */
export const VIDEO_PROJECT_TYPES = ["roof", "fence", "deck", "siding", "gutters", "other"] as const;
export type VideoProjectType = (typeof VIDEO_PROJECT_TYPES)[number];

/** Free text the model may overrun: trimmed and cut at `max`, never refused. */
const clipped = (max: number) => z.string().transform((s) => s.trim().slice(0, max));
const clippedOpt = (max: number) =>
  z
    .string()
    .nullish()
    .transform((v) => {
      const t = v?.trim().slice(0, max);
      return t ? t : undefined;
    });
/** A number the model may write as text ("128"), cut to a size. */
const textOrNumber = (max: number) =>
  z.union([z.string(), z.number()]).transform((v) => String(v).trim().slice(0, max));

export const MEASUREMENTS_MAX = 24;
export const OBSERVATIONS_MAX = 16;
export const READ_FRAMES_MAX = 8;
export const QUESTIONS_MAX = 8;
export const HIGHLIGHTS_MAX = 10;

export const measurementSchema = z.object({
  /** "Fence run", "Wall height", "Gates". */
  label: clipped(80),
  /** Free text so feet-and-inches survive: "128", "6'0\"", "2". */
  value: textOrNumber(40),
  unit: clippedOpt(24),
  /** How well the video supports the number. */
  confidence: z.enum(["high", "medium", "low"]).catch("medium").default("medium"),
  /** spoken = said on the audio track (ground truth); visual = read off a frame
   *  against a reference object; inferred = deduced from context. */
  source: z.enum(["spoken", "visual", "inferred"]).catch("visual").default("visual"),
  /** What it was measured against or where it came from: "entry door, 80 in tall",
   *  "said at 00:42", "tape in frame", "12 ft × 14 ft". */
  basis: clippedOpt(160),
  /** The still that shows it — an index into the frames the reader was sent. */
  frame: z
    .union([z.number(), z.string()])
    .nullish()
    .transform((v) => {
      const n = typeof v === "string" ? Number(v) : v;
      return typeof n === "number" && Number.isInteger(n) && n >= 0 ? n : undefined;
    }),
});
export type WalkthroughMeasurement = z.infer<typeof measurementSchema>;

/** One task the walkthrough named or showed — the explicit job list. */
export const workItemSchema = z.object({
  /** As a contractor writes it: "Replace the kitchen sink and faucet". */
  what: clipped(200),
  /** Room or spot: "kitchen", "north wall", "upstairs bath". */
  where: clippedOpt(80),
  /** Size, material, grade, finish, quantity — the specifics. */
  detail: clippedOpt(300),
  source: z.enum(["spoken", "visual", "inferred"]).default("visual"),
});
export type WalkthroughWork = z.infer<typeof workItemSchema>;

/** How sure the reader is that a look-ahead item belongs on the estimate. */
export const BEHIND_HANDLING = ["include", "allowance", "verify"] as const;
export type BehindHandling = (typeof BEHIND_HANDLING)[number];
export const BEHIND_LABEL: Record<BehindHandling, string> = {
  include: "Included",
  allowance: "Allowance",
  verify: "To confirm",
};

/** What a task brings with it that nobody said: behind, under, around it. */
export const behindItemSchema = z.object({
  item: clipped(200),
  /** The task it belongs to, and why it comes along. */
  because: z
    .string()
    .nullish()
    .transform((v) => (v ?? "").trim().slice(0, 240)),
  handling: z.enum(BEHIND_HANDLING).default("include"),
});
export type WalkthroughBehind = z.infer<typeof behindItemSchema>;

/** One step of the procedure, in build order. */
export const stepSchema = z.object({
  step: clipped(200),
  /** Type, size, grade — never a store or a brand price. */
  materials: clippedOpt(300),
  /** The trade and roughly how long: "plumber, 3 h". */
  labor: clippedOpt(200),
});
export type WalkthroughStep = z.infer<typeof stepSchema>;

export const WORK_MAX = 24;
export const BEHIND_MAX = 24;
export const STEPS_MAX = 30;
export const PERMITS_MAX = 8;

/** One captioned still: the index into the frames sent, and 2–6 words. */
const readFrameSchema = z.object({
  index: z.union([z.number(), z.string()]).transform((v) => (typeof v === "string" ? Number(v) : v)),
  label: z
    .string()
    .nullish()
    .transform((v) => (v ?? "").trim().slice(0, 80)),
});

export const walkthroughAnalysisSchema = z.object({
  projectType: z.enum(VIDEO_PROJECT_TYPES).catch("other").default("other"),
  /** The kind of job in the reader's own words, 2–5 of them: "interior repaint",
   *  "kitchen remodel", "crown and baseboard", "water heater replacement". */
  jobKind: clippedOpt(60),
  /** The job's main trade, as an id of the pricing engine's catalog ("painting", "trim-molding"). The action
   *  keeps it only when the catalog has it; pricing is then pinned to that trade instead of guessing one from
   *  the brief's words. */
  trade: z
    .string()
    .nullish()
    .transform((v) => {
      const t = (v ?? "").trim().toLowerCase();
      return /^[a-z0-9-]{2,60}$/.test(t) ? t : undefined;
    }),
  /** A job title a contractor would write: "Cedar privacy fence — backyard". */
  title: z
    .string()
    .nullish()
    .transform((v) => (v ?? "").trim().slice(0, 160) || "Walkthrough estimate"),
  /** "City, ST" when spoken, visible or given on the ticket; otherwise null. */
  location: z
    .string()
    .nullish()
    .transform((v) => (v ?? "").trim().slice(0, 120) || null),
  /** The brief the material planner prices — what, how much, what with, what
   *  condition, what access. 4–12 sentences; clipped, never refused. */
  scope: z
    .string()
    .nullish()
    .transform((s) => (s ?? "").trim().slice(0, 6000)),
  /** Every task said or shown. Items with no text are dropped, not refused. */
  work: z
    .array(workItemSchema)
    .default([])
    .transform((a) => a.filter((w) => w.what).slice(0, WORK_MAX)),
  /** The look-ahead — what the work brings with it. */
  behind: z
    .array(behindItemSchema)
    .default([])
    .transform((a) => a.filter((b) => b.item).slice(0, BEHIND_MAX)),
  /** The procedure, in build order. */
  steps: z
    .array(stepSchema)
    .default([])
    .transform((a) => a.filter((st) => st.step).slice(0, STEPS_MAX)),
  /** Permits and inspections the work triggers. */
  permits: z
    .array(clipped(160))
    .default([])
    .transform((a) => a.filter(Boolean).slice(0, PERMITS_MAX)),
  /** Every size, count and area. One with no label or no value is dropped, not refused. */
  measurements: z
    .array(z.unknown())
    .default([])
    .transform((a) =>
      a
        .map((m) => measurementSchema.safeParse(m))
        .flatMap((r) => (r.success && r.data.label && r.data.value ? [r.data] : []))
        .slice(0, MEASUREMENTS_MAX),
    ),
  /** Site conditions, existing materials, damage, obstacles, access. */
  observations: z
    .array(clipped(240))
    .default([])
    .transform((a) => a.filter(Boolean).slice(0, OBSERVATIONS_MAX)),
  /** The frames that carry the evidence, captioned. `index` is into the frame
   *  list the client sent, so the UI can show the actual picture. */
  frames: z
    .array(z.unknown())
    .default([])
    .transform((a) =>
      a
        .map((f) => readFrameSchema.safeParse(f))
        .flatMap((r) => (r.success && Number.isInteger(r.data.index) && r.data.index >= 0 ? [r.data] : []))
        .slice(0, READ_FRAMES_MAX),
    ),
  /** The intake gate, same shape as the Smart Proposal's. */
  enoughDetail: z.boolean().catch(true).default(true),
  /** A question that is not a question (no text) is dropped, not refused. */
  questions: z
    .array(z.unknown())
    .default([])
    .transform((a) =>
      a
        .map((q) => clarifyQuestionSchema.safeParse(q))
        .flatMap((r) => (r.success && r.data.question.trim() ? [r.data] : []))
        .slice(0, QUESTIONS_MAX),
    ),
  /** 0–100: how well the video supports a priced estimate. */
  confidence: z
    .union([z.number(), z.string()])
    .default(50)
    .transform((v) => {
      const n = typeof v === "string" ? Number(v) : v;
      return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 50;
    }),
  /** Short quotes from the transcript that change the estimate. */
  transcriptHighlights: z
    .array(clipped(240))
    .default([])
    .transform((a) => a.filter(Boolean).slice(0, HIGHLIGHTS_MAX)),
});
export type WalkthroughAnalysis = z.infer<typeof walkthroughAnalysisSchema>;

// ── What the action accepts ─────────────────────────────────────────────────
// Frames are JPEG data URLs pulled in the BROWSER (video-ingest.ts), so the
// video itself never uploads: 16 frames at 960px is 2–3MB, a 5-minute clip is
// 200MB. Which stills go is decided by lib/estimate/video-stills (the sharpest
// of each stretch of the clip, and the ones a size was being said over), inside
// one request's weight. The transcript is the browser's chunked speech pass,
// re-joined.

/** Per-frame cap: a 960px JPEG at q0.72 is ~100–200KB, i.e. ~270K base64 chars. */
export const FRAME_MAX_CHARS = 1_500_000;
export const FRAME_MAX_COUNT = 16;

export const walkthroughInputSchema = z.object({
  frames: z
    .array(
      z.object({
        /** Seconds into the clip. */
        t: z.number().min(0),
        dataUrl: z.string().max(FRAME_MAX_CHARS),
      }),
    )
    .min(1)
    .max(FRAME_MAX_COUNT),
  /** The joined transcript, `[mm:ss] text` per line. Empty when there is no audio. */
  transcript: z.string().max(24_000).default(""),
  audioState: z.enum(["ok", "none", "failed"]).default("none"),
  /** Clip length in seconds. */
  duration: z.number().min(0).max(3600),
  /** The three ticket fields, as typed. All optional — the video is the brief. */
  project: z.string().max(200).default(""),
  address: z.string().max(300).default(""),
  notes: z.string().max(4000).default(""),
});
export type WalkthroughInput = z.infer<typeof walkthroughInputSchema>;

// ── The seam into the pricing pipeline ──────────────────────────────────────

/** The transcript line prefix. Whisper segments are re-joined with these so the
 *  model can tie a sentence to the frame it was said over. */
export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function measurementLine(m: WalkthroughMeasurement): string {
  const unit = m.unit ? ` ${m.unit}` : "";
  return `- ${m.label}: ${m.value}${unit} (${m.source}, ${m.confidence} confidence${m.basis ? ` — ${m.basis}` : ""})`;
}

function workLine(w: WalkthroughWork): string {
  return `- ${w.what}${w.where ? ` — ${w.where}` : ""}${w.detail ? ` · ${w.detail}` : ""} (${w.source})`;
}

function behindLine(b: WalkthroughBehind): string {
  return `- ${b.item}${b.because ? ` — ${b.because}` : ""} [${BEHIND_LABEL[b.handling].toUpperCase()}]`;
}

function stepLine(s: WalkthroughStep, i: number): string {
  return `${i + 1}. ${s.step}${s.materials ? ` — materials: ${s.materials}` : ""}${s.labor ? ` — labor: ${s.labor}` : ""}`;
}

/**
 * Compose the brief `generateAdvancedEstimate` reads from the analysis.
 *
 * This is the ONE place the two pipelines meet, so both surfaces must build it
 * here — the same walkthrough has to price the same on a phone as on a desk.
 * The work list, the look-ahead and the procedure go in first, as LINES — the
 * planner's rule is that every piece of work the brief names is its own line,
 * so the shutoffs under the sink reach the estimate because the brief says
 * them, with an ALLOWANCE or a TO CONFIRM tag where the reader was not sure.
 * Measurements go in as a labelled block with their confidence, so the planner
 * can treat a spoken "128 ft" as fact and a visual "about 6 ft" as a figure to
 * confirm; observations carry the site conditions the description alone would
 * lose; the contractor's typed notes ride last, as instructions.
 */
export function briefFromAnalysis(a: WalkthroughAnalysis, notes: string): string {
  const parts: string[] = [a.scope.trim()];
  if (a.work.length) {
    parts.push(`The work, as said or shown — every item is priced:\n${a.work.map(workLine).join("\n")}`);
  }
  if (a.behind.length) {
    parts.push(
      "What the work brings with it — behind, under and around it. Price each as its own line: an ALLOWANCE item as an allowance line with a note, a TO CONFIRM item as a line marked to confirm on site:\n" +
        a.behind.map(behindLine).join("\n"),
    );
  }
  if (a.steps.length) {
    parts.push(`Procedure, in build order — every step is a line or part of one:\n${a.steps.map(stepLine).join("\n")}`);
  }
  if (a.measurements.length) {
    parts.push(`Measured from the walkthrough:\n${a.measurements.map(measurementLine).join("\n")}`);
  }
  if (a.observations.length) {
    parts.push(`Site observations:\n${a.observations.map((o) => `- ${o}`).join("\n")}`);
  }
  if (a.permits.length) {
    parts.push(`Permits and inspections:\n${a.permits.map((p) => `- ${p}`).join("\n")}`);
  }
  if (a.transcriptHighlights.length) {
    parts.push(
      `Said on the walkthrough:\n${a.transcriptHighlights.map((q) => `- "${q}"`).join("\n")}`,
    );
  }
  const n = notes.trim();
  if (n) parts.push(`Contractor notes: ${n}`);
  return parts.join("\n\n");
}

/** The open questions the contractor left unanswered, as assumption text. */
export function openQuestionsAsAssumptions(qs: ClarifyQuestion[]): string[] {
  return qs.map((q) => `Not confirmed: ${q.question}`);
}
