"use server";

// ADMIN → AI MODELS (2026-11-25). Platform admins only, like every admin action. Three calls: the page's figures,
// the switch, and the one-cent check of the new model. The switch decides which OpenAI model answers whose
// requests (lib/sdk/openai resolveOpenAIModel); nothing a contractor can see or do opens or closes with it.

import { revalidatePath } from "next/cache";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { enforceRateLimit, HOUR } from "@/lib/rateLimit";
import { readModelSwitch, rememberModelSwitch } from "@/lib/sdk/openai";
import { saveModelSwitch } from "@/lib/sdk/modelSwitch";
import { NEW_MAIN_MODELS, SWITCH_MODES, cleanSwitch, type NewMainModel, type SwitchMode } from "@/lib/sdk/openaiModels";
import { accessTo, buildAiModelsView, checkNewModel, type AiModelsView, type ProbeResult } from "@/lib/sdk/modelReport";
import { makeSpeech, saveVoiceSwitch } from "@/lib/sdk/speech";
import { REALTIME_SPEECH_MODEL, VOICE_MODES, cleanVoiceSwitch, speechCents } from "@/lib/sdk/speechShared";
import { VOICES } from "@/lib/aiDesk/shared";

type Fail = { ok: false; error: string };

const isMode = (v: unknown): v is SwitchMode => (SWITCH_MODES as readonly unknown[]).includes(v);
const isModel = (v: unknown): v is NewMainModel => (NEW_MAIN_MODELS as readonly unknown[]).includes(v);

export async function loadAiModels(): Promise<{ ok: true; view: AiModelsView } | Fail> {
  try {
    await requirePlatformAdmin();
  } catch {
    return { ok: false, error: "Platform admin access required" };
  }
  try {
    return { ok: true, view: await buildAiModelsView() };
  } catch (err) {
    console.error("[aiModels] could not build the page:", err);
    return { ok: false, error: "The figures could not be read. Try again in a moment." };
  }
}

/**
 * SET THE SWITCH. Turning the new model on — for admins or for everyone — first asks the API, now, whether this key
 * may call it: a switch that names a model the account cannot use would be saved, would do nothing, and would read
 * as done. Turning it off never asks anything.
 */
export async function setAiModelSwitch(raw: { mode?: unknown; model?: unknown }): Promise<{ ok: true; view: AiModelsView } | Fail> {
  let admin: Awaited<ReturnType<typeof requirePlatformAdmin>>;
  try {
    admin = await requirePlatformAdmin();
  } catch {
    return { ok: false, error: "Platform admin access required" };
  }
  if (!isMode(raw?.mode) || !isModel(raw?.model)) return { ok: false, error: "Pick one of the choices shown." };
  try {
    if (raw.mode !== "before") {
      const access = await accessTo(raw.model);
      if (access === "no") return { ok: false, error: `This OpenAI account cannot use ${raw.model} yet, so nothing was changed. Access is given in the OpenAI dashboard (the project's model limits).` };
      if (access === "unknown") return { ok: false, error: `OpenAI did not answer whether this account can use ${raw.model}, so nothing was changed. Try again in a moment.` };
    }
    const before = await readModelSwitch(true);
    const saved = await saveModelSwitch(cleanSwitch({ mode: raw.mode, model: raw.model, by: admin.name?.trim() || admin.email || "an admin", at: new Date().toISOString() }));
    rememberModelSwitch(saved);
    console.info(`[aiModels] switch ${before.mode}/${before.model} → ${saved.mode}/${saved.model} by ${admin.id}`);
    revalidatePath("/admin/ai-models");
    revalidatePath("/admin");
    return { ok: true, view: await buildAiModelsView() };
  } catch (err) {
    console.error("[aiModels] could not save the switch:", err);
    return { ok: false, error: "The switch could not be saved. Nothing was changed." };
  }
}

/** The one-cent check: three real requests to the new model. Costs money — only this button spends it. */
export async function runAiModelCheck(raw: { model?: unknown }): Promise<{ ok: true; results: ProbeResult[] } | Fail> {
  let admin: Awaited<ReturnType<typeof requirePlatformAdmin>>;
  try {
    admin = await requirePlatformAdmin();
  } catch {
    return { ok: false, error: "Platform admin access required" };
  }
  if (!isModel(raw?.model)) return { ok: false, error: "Pick one of the models shown." };
  try {
    await enforceRateLimit(`ai-model-check:${admin.id}`, 12, HOUR, "checks");
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Too many checks. Try again later." };
  }
  try {
    return { ok: true, results: await checkNewModel(raw.model) };
  } catch (err) {
    console.error("[aiModels] the check could not run:", err);
    return { ok: false, error: "The check could not run. AI may not be set up on this server." };
  }
}

/**
 * WHO HEARS THE NEW SPEAKING VOICE (2026-12-09, lib/sdk/speech): platform admins first, then everyone. gpt-4o-mini-tts
 * stops on 2027-01-06; on that day everyone moves by itself whatever this says. Turning it on for everyone first asks
 * the API whether this key may call the new voice — free.
 */
export async function setAiVoiceSwitch(raw: { mode?: unknown }): Promise<{ ok: true; view: AiModelsView } | Fail> {
  let admin: Awaited<ReturnType<typeof requirePlatformAdmin>>;
  try {
    admin = await requirePlatformAdmin();
  } catch {
    return { ok: false, error: "Platform admin access required" };
  }
  if (!(VOICE_MODES as readonly unknown[]).includes(raw?.mode)) return { ok: false, error: "Pick one of the choices shown." };
  try {
    if (raw.mode === "everyone") {
      const access = await accessTo(REALTIME_SPEECH_MODEL);
      if (access === "no") return { ok: false, error: `This OpenAI account cannot use ${REALTIME_SPEECH_MODEL} yet, so nothing was changed. Access is given in the OpenAI dashboard (the project's model limits).` };
      if (access === "unknown") return { ok: false, error: `OpenAI did not answer whether this account can use ${REALTIME_SPEECH_MODEL}, so nothing was changed. Try again in a moment.` };
    }
    const saved = await saveVoiceSwitch(cleanVoiceSwitch({ mode: raw.mode, by: admin.name?.trim() || admin.email || "an admin", at: new Date().toISOString() }));
    console.info(`[aiModels] voice switch → ${saved.mode} by ${admin.id}`);
    revalidatePath("/admin/ai-models");
    return { ok: true, view: await buildAiModelsView() };
  } catch (err) {
    console.error("[aiModels] could not save the voice switch:", err);
    return { ok: false, error: "The voice switch could not be saved. Nothing was changed." };
  }
}

export type HeardVoice = { ok: true; audio: string; type: string; model: string; ms: number; said: string | null; asWritten: number | null; cents: number } | Fail;

/** HEAR THE NEW VOICE: one real sentence from the new voice only (gpt-realtime-2.1-mini, else gpt-audio-1.5) — never
 *  the old one, so a pass means the new way works. Costs a fraction of a cent; only this button spends it. */
export async function hearNewVoice(raw: { voice?: unknown }): Promise<HeardVoice> {
  let admin: Awaited<ReturnType<typeof requirePlatformAdmin>>;
  try {
    admin = await requirePlatformAdmin();
  } catch {
    return { ok: false, error: "Platform admin access required" };
  }
  try {
    await enforceRateLimit(`ai-voice-hear:${admin.id}`, 20, HOUR, "voice checks");
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Too many checks. Try again later." };
  }
  const voice = typeof raw?.voice === "string" && (VOICES as readonly string[]).includes(raw.voice) ? raw.voice : "marin";
  const text = "Hi, it's your AI Operator. The Smith deck is ready: 4,500 dollars, and I sent it to 1420 Maple Street.";
  try {
    const out = await makeSpeech({ text, voice, how: "A warm, upbeat office assistant. Natural and clear.", admin: true }, { ways: ["realtime", "chat"] });
    return { ok: true, audio: Buffer.from(out.audio).toString("base64"), type: out.type, model: out.model, ms: out.ms, said: out.said, asWritten: out.asWritten, cents: speechCents(out.way, text) };
  } catch (err) {
    return { ok: false, error: `Neither new voice answered: ${err instanceof Error ? err.message.slice(0, 200) : "no answer"}` };
  }
}
