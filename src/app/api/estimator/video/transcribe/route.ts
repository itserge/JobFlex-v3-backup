// VIDEO ESTIMATOR — one chunk of the audio track, transcribed.
//
// The browser renders the clip's audio to 16kHz mono PCM and posts it here in
// ≤105-second WAV chunks, cut where the talking pauses (components/v3/
// video-estimator-blueprint/video-ingest.ts); each chunk comes back as
// timestamped segments, offset to its place in the clip, and the client
// re-joins them. Chunked because a Vercel function accepts at most 4.5MB per
// request and 105s of 16-bit 16kHz mono is 3.4MB — a 5-minute walkthrough is
// three of these, run in parallel.
//
// A route handler, not a server action, because server actions serialise a
// Blob through the RSC payload; a multipart body is what a file upload is for.
// It carries its own auth — the middleware matches /dashboard and /admin only.
//
// What counts as speech, which model is asked and what happens the day
// whisper-1 is retired live in lib/estimate/video-speech (2026-11-21), where
// they are checked on their own. Here: a busy service is asked once more, a
// model that is gone hands over to the next, and a failure goes back in words
// for a contractor with the trial's run returned.

import { NextResponse } from "next/server";
import { toFile } from "openai";
import { requireEstimatorOrManager } from "@/lib/orgContext";
import { trialEndedResponse } from "@/lib/trialState";
import { friendlyAIError, getOpenAI, isOpenAIEnabled, isTransientAIError } from "@/lib/sdk/openai";
import { SPEECH_DECODER_PROMPT, isModelGone, isPromptEcho, isSpeech, returnsTimes, speechModels, spreadSentences, wavSeconds, type TimedSegment } from "@/lib/estimate/video-speech";
import { checkPlanLimit } from "@/lib/limitsEngine";
import { PLAN_LIMIT_MESSAGE } from "@/lib/planLimits";
import { rateLimitShared, HOUR } from "@/lib/rateLimit";
import { takeTrialCap } from "@/lib/trialMeter";
import { pageLockedResponse } from "@/lib/customPageAccess";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Below Vercel's 4.5MB request cap, with room for the multipart envelope. */
const MAX_BYTES = 4 * 1024 * 1024;

/** A busy service is asked once more, after this long. */
const BUSY_WAIT_MS = 1_500;

export async function POST(req: Request) {
  let organizationId: string;
  try {
    ({ organizationId } = await requireEstimatorOrManager());
    const { requireFeatureOrThrow } = await import("@/lib/entitlements");
    const { getOrgPlanById } = await import("@/lib/orgPlan");
    requireFeatureOrThrow(await getOrgPlanById(organizationId), "advanced_estimator");
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Unauthorized" }, { status: 403 });
  }
  const pageLocked = await pageLockedResponse(organizationId, ["video-estimator", "hvac-estimator"]);
  if (pageLocked) return pageLocked;
  const locked = await trialEndedResponse(organizationId);
  if (locked) return locked;
  const quota = await checkPlanLimit(organizationId, "estimatorUses");
  // Whisper is billed per second of audio: hard per-org ceiling independent of
  // the plan meter (which only counts SAVED estimates).
  const gate = await rateLimitShared(`transcribe:${organizationId}`, 40, HOUR);
  if (!gate.ok) return NextResponse.json({ error: "Too many requests — try again later." }, { status: 429 });
  if (!quota.allowed) {
    return NextResponse.json(
      { error: PLAN_LIMIT_MESSAGE, code: "PLAN_LIMIT_REACHED", resource: quota.cappedBy ?? "estimatorUses" },
      { status: 402 },
    );
  }
  if (!isOpenAIEnabled()) {
    return NextResponse.json({ error: "Transcription needs OPENAI_API_KEY." }, { status: 503 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart form data" }, { status: 400 });
  }
  const audio = form.get("audio");
  if (!(audio instanceof Blob) || audio.size === 0) {
    return NextResponse.json({ error: "Missing audio chunk" }, { status: 400 });
  }
  if (audio.size > MAX_BYTES) {
    return NextResponse.json({ error: "Audio chunk too large" }, { status: 413 });
  }
  const offset = Math.max(0, Number(form.get("offset") ?? 0) || 0);
  // The card-less trial's AI ceiling (lib/trialMeter): every chunk is a
  // billed Whisper run, so every chunk is one use.
  const trial = await takeTrialCap(organizationId, "aiCalls");
  if (!trial.ok) return NextResponse.json(trial.failure, { status: 402 });

  const bytes = Buffer.from(await audio.arrayBuffer());
  const client = getOpenAI();
  const models = speechModels(process.env.OPENAI_TRANSCRIBE_MODEL);
  let lastErr: unknown = null;
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        // A fresh file each ask: the upload reads it to the end.
        const file = await toFile(bytes, "walkthrough.wav", { type: "audio/wav" });
        let segments: Array<{ start: number; end: number; text: string }>;
        let language: string | null = null;
        if (returnsTimes(model)) {
          const res = await client.audio.transcriptions.create({ file, model, response_format: "verbose_json", prompt: SPEECH_DECODER_PROMPT });
          language = res.language ?? null;
          // Whisper HALLUCINATES on non-speech: a 440Hz test tone came back as "For more information visit
          // www.FEMA.gov". It also reports, per segment, how sure it was that anyone was speaking — so a segment
          // it flags as probably not speech, or decoded with very low confidence, is dropped here rather than fed
          // to the reader as something the contractor said (lib/estimate/video-speech isSpeech).
          segments = ((res.segments ?? []) as TimedSegment[])
            .filter(isSpeech)
            .map((s) => ({ start: s.start + offset, end: s.end + offset, text: s.text.trim() }));
        } else {
          // The words alone (gpt-transcribe and its kin return no times): spread over the chunk by sentence.
          const res = await client.audio.transcriptions.create({ file, model, response_format: "json", prompt: SPEECH_DECODER_PROMPT });
          const text = typeof res.text === "string" ? res.text.trim() : "";
          segments = text && !isPromptEcho(text) ? spreadSentences(text, offset, wavSeconds(bytes.length)) : [];
        }
        segments = segments.filter((s) => s.text);
        return NextResponse.json({ text: segments.map((s) => s.text).join(" "), segments, language, model });
      } catch (err) {
        lastErr = err;
        if (isModelGone(err)) {
          console.warn(`[videoEstimator] speech model ${model} is not available — asking the next`);
          break;
        }
        if (isTransientAIError(err) && attempt === 0) {
          await new Promise((r) => setTimeout(r, BUSY_WAIT_MS));
          continue;
        }
        // Its own answer (a bad key, a refused file): no other model will say otherwise.
        console.error(`[videoEstimator] transcription failed: ${err instanceof Error ? err.message : err}`);
        await trial.refund();
        return NextResponse.json({ error: friendlyAIError(err, "videoEstimator.transcribe") }, { status: 502 });
      }
    }
  }
  console.error(`[videoEstimator] transcription failed on every model: ${lastErr instanceof Error ? lastErr.message : lastErr}`);
  await trial.refund();
  return NextResponse.json({ error: "The speech could not be transcribed. The video is read without it." }, { status: 502 });
}
