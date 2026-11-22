"use server";
import { enforceRateLimit, HOUR } from "@/lib/rateLimit";

// VIDEO ESTIMATOR — the walkthrough READER.
//
// One action: take the frames the browser pulled from the clip plus the
// transcript of its audio track, and return a structured reading of the job
// (lib/estimate/video-schema WalkthroughAnalysis). Pricing is NOT done here:
// the reading becomes a brief (briefFromAnalysis) and goes through the same
// generateAdvancedEstimate / refineAdvancedEstimate / saveEstimate /
// convertEstimateToProposal pipeline the Smart Proposal uses, so there is one
// pricing engine and one set of plan limits for every intake.
//
// WHY FRAMES + TRANSCRIPT, NOT THE VIDEO
// OpenAI is the one model vendor configured for this app (OPENAI_API_KEY), and
// its chat models take images and text, not video. The browser already has a
// decoder for the clip it just picked, so it pulls up to 30 stills (the best 16
// of which are sent — lib/estimate/video-stills) and renders the
// audio track to 16kHz PCM itself (components/v3/video-estimator-blueprint/
// video-ingest.ts); Whisper transcribes the audio in chunks through
// app/api/estimator/video/transcribe. Net effect: a 200MB walkthrough never
// uploads — 2–3MB of JPEG and a few MB of speech do — and there is no
// storage bucket, no ffmpeg and no background worker to run. Swapping in a
// native-video model later (Gemini) is a change to THIS file's model call and
// the ingest module; nothing downstream would notice.
//
// Same gates as the Smart Proposal actions, in the same order: role, plan
// feature, monthly run quota. Same result union too, so the page's failure
// funnel is shared.
//
// THE CALL ITSELF, SINCE 2026-11-21 (owner: "very professional and high
// accuracy … fast responding, working professionally"):
//   · every still goes at HIGH detail — a door frame or a tape's numbers are
//     what a size is read off, and "auto" let the service shrink them;
//   · a busy service is asked once more after a breath, and an answer that is
//     not a reading (cut-off JSON, no scope and no task) is asked for once
//     more — the contractor waited for the clip, not for a retry button;
//   · nothing the model writes can refuse a reading any more (video-schema
//     clips and drops instead), and the reading is then HELD TO WHAT BACKS IT
//     in code (lib/estimate/video-settle): a "spoken" size that was never
//     said, a picture size with nothing to measure it against, and what this
//     kind of job includes before the finish;
//   · a failure reaches the page in words for a contractor, never as the
//     provider's or the parser's own text, and gives the trial's run back.

import { z } from "zod";
import { requireEstimatorOrManager } from "@/lib/orgContext";
import { friendlyAIError, getOpenAI, getVisionModel, isOpenAIEnabled, isReasoningModelName, isTransientAIError, resolveOpenAIModel } from "@/lib/sdk/openai";
import { HVAC_READING_ADDENDUM, isHvacBrief } from "@/lib/estimate/hvac-prompt";
import { WALKTHROUGH_READER_PROMPT } from "@/lib/estimate/video-prompt";
import { checkPlanLimit } from "@/lib/limitsEngine";
import { PLAN_LIMIT_MESSAGE, type LimitKey } from "@/lib/planLimits";
import {
  clock,
  walkthroughAnalysisSchema,
  walkthroughInputSchema,
  type WalkthroughAnalysis,
} from "@/lib/estimate/video-schema";
import { readerJson, settleReading } from "@/lib/estimate/video-settle";
import { getAiSpecialtyByIdSync } from "@/lib/estimate/legacy/specialties";
import { trackActivation } from "@/lib/activation-events";
import { logServerError } from "@/lib/server-events";
import { takeTrialCap } from "@/lib/trialMeter";
import { requirePage } from "@/lib/customPageAccess";

/** The reader reads with the model the rest of JobFlex runs on (gpt-4.1 on
 *  jobflex.app since 2026-09-19), through the pictures' rule in lib/sdk/openai
 *  getVisionModel: OPENAI_VISION_MODEL when one is set, else OPENAI_MODEL, never
 *  a mini or nano tier — reading a fence run off a frame against a door for
 *  scale is spatial reasoning, exactly where those fall over.
 *  The reader's own knob, OPENAI_VIDEO_MODEL, is gone (owner, 2026-10-15:
 *  "JobFlex already uses 4.1 — add it to video as well"): a value left in an
 *  environment (the example file set it to gpt-4o) could hold the video a model
 *  behind everything else. The availability check runs first, so a main model
 *  the key's project cannot use falls back to gpt-4o here exactly as it does
 *  for the planner. Read at call time. */
async function videoModel(): Promise<string> {
  await resolveOpenAIModel();
  return getVisionModel();
}

type Fail = { ok: false; error: string; code?: "PLAN_LIMIT_REACHED"; resource?: LimitKey };

/** Mirrors advancedEstimator's private `estimatorRunBlocked` — the run quota is
 *  the same "estimatorUses" budget saveEstimate consumes. */
async function runBlocked(organizationId: string): Promise<Fail | null> {
  const quota = await checkPlanLimit(organizationId, "estimatorUses");
  if (quota.allowed) return null;
  return {
    ok: false,
    error: PLAN_LIMIT_MESSAGE,
    code: "PLAN_LIMIT_REACHED",
    resource: quota.cappedBy ?? "estimatorUses",
  };
}

const INLINE_JPEG = /^data:image\/(jpe?g|png|webp);base64,[A-Za-z0-9+/=]+$/i;

/** The reader is asked at most twice: once, and once more when the service was busy or its answer was no reading. */
const READ_TRIES = 2;
/** A second ask starts only while this much of the page's five minutes is left. */
const SECOND_TRY_BEFORE_MS = 150_000;
/** The breath before asking a busy service again. */
const BUSY_WAIT_MS = 2_500;
const UNREADABLE = "The walkthrough could not be read this time. Tap Analyze video again.";

export async function analyzeWalkthrough(
  raw: unknown,
): Promise<{ ok: true; data: WalkthroughAnalysis } | Fail> {
  let input: z.infer<typeof walkthroughInputSchema>;
  try {
    input = walkthroughInputSchema.parse(raw);
  } catch {
    return { ok: false, error: "Invalid walkthrough payload" };
  }

  let organizationId: string;
  try {
    ({ organizationId } = await requireEstimatorOrManager());
    await requirePage(organizationId, ["video-estimator", "hvac-estimator"]);
    await enforceRateLimit(`ai-video:${organizationId}`, 20, HOUR, "video analyses");
    const { requireFeatureOrThrow } = await import("@/lib/entitlements");
    const { getOrgPlanById } = await import("@/lib/orgPlan");
    const plan = await getOrgPlanById(organizationId);
    requireFeatureOrThrow(plan, "advanced_estimator");
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Upgrade required" };
  }
  const blocked = await runBlocked(organizationId);
  if (blocked) return blocked;

  // No demo reading. The Smart Proposal actions fall back to a fixture without
  // a key; this surface exists to read a REAL clip, and a made-up reading of it
  // would be worse than none.
  if (!isOpenAIEnabled()) {
    return { ok: false, error: "Video analysis needs OPENAI_API_KEY — add it to enable this estimator." };
  }

  // Only inline JPEG/PNG/WebP the browser rendered reaches the model.
  const frames = input.frames.filter((f) => INLINE_JPEG.test(f.dataUrl));
  if (frames.length === 0) return { ok: false, error: "No readable frames in the walkthrough." };
  // The card-less trial's AI ceiling (lib/trialMeter): one reading, one use.
  const trial = await takeTrialCap(organizationId, "aiCalls");
  if (!trial.ok) return trial.failure;

  const ticket = [
    input.project.trim() ? `Project (as typed on the ticket): ${input.project.trim()}` : "",
    input.address.trim() ? `Address (as typed on the ticket): ${input.address.trim()}` : "",
    input.notes.trim() ? `Contractor notes: ${input.notes.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const audioLine =
    input.audioState === "ok" && input.transcript.trim()
      ? `Transcript of the audio track (timestamps are mm:ss into the clip):\n${input.transcript.trim()}`
      : input.audioState === "failed"
        ? "The audio track could not be transcribed — read the frames only, and ask for anything you cannot see."
        : "The clip has no usable audio — read the frames only, and ask for anything you cannot see.";

  const frameIntro = `${frames.length} frames follow, in chronological order, each labelled with its index and timestamp.`;
  // The HVAC reader's checklist rides along when the ticket or the audio
  // says HVAC — the pricing call downstream picks up the HVAC prompt on the
  // same signal (lib/estimate/hvac-prompt).
  const hvac = isHvacBrief([input.project, input.notes, input.transcript].join(" "));

  const content: Array<
    { type: "text"; text: string } | { type: "image_url"; image_url: { url: string; detail: "high" } }
  > = [
    {
      type: "text",
      text: `Clip length: ${clock(input.duration)}.\n${ticket ? ticket + "\n" : ""}\n${audioLine}\n\n${frameIntro}`,
    },
  ];
  frames.forEach((f, i) => {
    content.push({ type: "text", text: `Frame ${i} · ${clock(f.t)}` });
    content.push({ type: "image_url", image_url: { url: f.dataUrl, detail: "high" } });
  });

  const started = Date.now();
  let lastProviderError: unknown = null;
  try {
    const client = getOpenAI();
    const model = await videoModel();
    console.info(
      `[videoEstimator] reading walkthrough · model=${model} · ${frames.length} frames · audio=${input.audioState} · hvac=${hvac} · ${clock(input.duration)}`,
    );
    const ask = async (): Promise<string> => {
      const completion = await client.chat.completions.create({
        model,
        // A reasoning model rejects a temperature.
        ...(isReasoningModelName(model) ? {} : { temperature: 0.2 }),
        messages: [
          {
            role: "system",
            // The reader's instructions live in lib/estimate/video-prompt.ts, next
            // to the schema they must match.
            content: WALKTHROUGH_READER_PROMPT + (hvac ? `\n\n${HVAC_READING_ADDENDUM}` : ""),
          },
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          { role: "user", content: content as any },
        ],
        response_format: { type: "json_object" },
      });
      return completion.choices[0]?.message?.content ?? "";
    };

    let settled: ReturnType<typeof settleReading> = null;
    for (let attempt = 0; attempt < READ_TRIES && !settled; attempt++) {
      if (attempt > 0 && Date.now() - started > SECOND_TRY_BEFORE_MS) break;
      let text: string;
      try {
        text = await ask();
        lastProviderError = null;
      } catch (err) {
        lastProviderError = err;
        // Busy, or broken on the service's own side: one more ask after a breath. Anything else is its answer.
        if (!isTransientAIError(err) || attempt === READ_TRIES - 1) throw err;
        console.warn(`[videoEstimator] the service was busy (try ${attempt + 1}) — asking again`);
        await new Promise((r) => setTimeout(r, BUSY_WAIT_MS));
        continue;
      }
      const parsed = walkthroughAnalysisSchema.safeParse(readerJson(text));
      settled = parsed.success
        ? settleReading(parsed.data, {
            frameCount: frames.length,
            transcript: input.audioState === "ok" ? input.transcript : "",
            typed: [input.project, input.address, input.notes].join("\n"),
          })
        : null;
      if (!settled) {
        console.warn(
          `[videoEstimator] the answer was not a reading (try ${attempt + 1}, ${text.length} chars)${parsed.success ? "" : `: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`}`,
        );
      }
    }
    if (!settled) {
      await trial.refund();
      return { ok: false, error: UNREADABLE };
    }
    // The trade the reader named is kept only when the pricing engine's catalog has it: pricing is pinned to it.
    const named = settled.reading.trade;
    const data: WalkthroughAnalysis = { ...settled.reading, trade: named && getAiSpecialtyByIdSync(named) ? named : undefined };
    if (named && !data.trade) console.warn(`[videoEstimator] the reader named a trade the catalog does not have: ${named}`);
    console.info(
      `[videoEstimator] read "${data.title}" · type=${data.projectType}${data.jobKind ? ` (${data.jobKind})` : ""} · trade=${data.trade ?? "none"} · ${data.work.length} work · ${data.behind.length} behind · ${data.steps.length} steps · ${data.measurements.length} measurements · ${data.questions.length} questions · confidence ${data.confidence} · ${Date.now() - started} ms${settled.notes.length ? ` · ${settled.notes.join("; ")}` : ""}`,
    );
    trackActivation("estimator_used", organizationId, { estimator: "video" });
    return { ok: true, data };
  } catch (err) {
    logServerError("videoEstimator.analyzeWalkthrough", err, { kind: "action", organizationId });
    await trial.refund();
    // The provider's refusal in a contractor's words (and its own text in the server log only).
    if (lastProviderError && typeof (lastProviderError as { status?: unknown })?.status === "number") {
      const status = (lastProviderError as { status: number }).status;
      if (status === 413 || (status === 400 && /too large|maximum context|image/i.test(err instanceof Error ? err.message : ""))) {
        console.error(`[videoEstimator] reading refused for its size: ${err instanceof Error ? err.message : err}`);
        return { ok: false, error: "This clip's pictures were too heavy to read in one go. Tap Analyze video again, or use a shorter clip." };
      }
      return { ok: false, error: friendlyAIError(lastProviderError, "videoEstimator.read") };
    }
    console.error(`[videoEstimator] reading failed: ${err instanceof Error ? err.message : err}`);
    return { ok: false, error: UNREADABLE };
  }
}
