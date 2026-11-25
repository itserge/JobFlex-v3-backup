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
