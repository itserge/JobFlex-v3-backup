import OpenAI from "openai";
import { IntegrationDisabledError } from "./base";
import { refuseInDemo } from "@/lib/demoLock";
import { effortFor, isGone, isReasoningModelName as reasoningName, pickModel, pictureModelFor, retirementFor, switchAsksWho, SWITCH_BEFORE, type Effort, type ModelSwitch } from "./openaiModels";

/** What every call runs on when OPENAI_MODEL says nothing — and what an
 *  unavailable OPENAI_MODEL falls back to.
 *
 *  It was gpt-4o-mini until 2026-09-18, which no longer matched the account:
 *  the project this deployment's key belongs to is not entitled to that model
 *  and answers every request with 403 model_not_found. A default the account
 *  cannot use is not a default, it is an outage waiting for someone to unset
 *  one environment variable.
 *
 *  It was gpt-4o until 2026-11-25. OpenAI shuts gpt-4o down on 2027-01-14 (and
 *  gpt-4.1, which production's OPENAI_MODEL names, the same day); gpt-6-luna is
 *  the replacement OpenAI gives for both, and this key has been answered by it
 *  on production since 2026-11-14 (the AI Operator). */
const DEFAULT_MODEL = "gpt-6-luna";

let client: OpenAI | null = null;
/** Set only when the availability check below has ruled the env model out. */
let modelOverride: string | null = null;
let modelCheck: Promise<string> | null = null;

export function isOpenAIEnabled() {
  return Boolean(process.env.OPENAI_API_KEY);
}

export function getOpenAI() {
  if (!process.env.OPENAI_API_KEY) {
    throw new IntegrationDisabledError("OpenAI", "OPENAI_API_KEY");
  }
  if (!client) {
    client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, fetch: meteredFetch });
  }
  return client;
}

/* THE SPEND (2026-10-02). Every request the client makes passes here: a chat
   completion is priced from its own usage block, a transcription by the
   audio's length (whisper-1 bills by the minute; the upload's size stands in
   — 16-bit mono WAV at 16 kHz is 32,000 bytes a second), and the trial meter
   records it against the request's organization (lib/trialMeter). The model
   list (`models.retrieve`) is free and is not recorded. */
const meteredFetch: typeof fetch = async (input, init) => {
  // A guest of the demo company (lib/demoLock) spends nothing: no paid request leaves. The model list (a GET, free)
  // still answers, so a guest's request can never be what decides which model this server runs on.
  if ((init?.method ?? "GET").toUpperCase() !== "GET") await refuseInDemo();
  const res = await fetch(input, init);
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!res.ok) {
    if (res.status === 404 || res.status === 403) void noteRefusedModel(url, init, res.clone());
    return res;
  }
  try {
    if (/\/chat\/completions(\?|$)/.test(url)) {
      void res
        .clone()
        .json()
        .then(async (body: { model?: string; usage?: { prompt_tokens?: number; completion_tokens?: number } }) => {
          const { notePaidCall } = await import("@/lib/trialMeter");
          const { openAiChatCents } = await import("@/lib/paidApiCosts");
          const u = body.usage;
          await notePaidCall("openai", "chat", u ? { cents: openAiChatCents(body.model ?? getOpenAIModel(), u.prompt_tokens ?? 0, u.completion_tokens ?? 0) } : {});
        })
        .catch(() => {});
    } else if (/\/responses(\?|$)/.test(url) && (init?.method ?? "GET").toUpperCase() === "POST") {
      // The Responses API (the house photo's structured read, 2026-10-26): its usage block names input and output
      // tokens — the reasoning tokens are counted in the output. A GET of /responses/{id} is free and is not matched.
      void res
        .clone()
        .json()
        .then(async (body: { model?: string; usage?: { input_tokens?: number; output_tokens?: number } }) => {
          const { notePaidCall } = await import("@/lib/trialMeter");
          const { openAiChatCents } = await import("@/lib/paidApiCosts");
          const u = body.usage;
          await notePaidCall("openai", "chat", u ? { cents: openAiChatCents(body.model ?? getOpenAIModel(), u.input_tokens ?? 0, u.output_tokens ?? 0) } : {});
        })
        .catch(() => {});
    } else if (/\/audio\/transcriptions(\?|$)/.test(url)) {
      let bytes = 0;
      if (init?.body instanceof FormData) {
        for (const [, v] of init.body.entries()) if (typeof v !== "string") bytes += v.size;
      }
      const minutes = bytes > 0 ? bytes / 32_000 / 60 : 1;
      void import("@/lib/trialMeter").then((t) => t.notePaidCall("openai", "transcribe-minute", { units: minutes })).catch(() => {});
    }
  } catch {
    /* recording never breaks the call */
  }
  return res;
};

/** Model name read at CALL time. Module-level consts are captured when the
 *  module first evaluates — under a tsx harness whose .env loader runs after
 *  imports hoist, that silently pins the default model even though
 *  OPENAI_MODEL is set. Vision paths (chimneyVision, outlineVision) must use
 *  this getter so harness and server agree on the model.
 *
 *  Once resolveOpenAIModel() has found the env model unusable, this returns
 *  what the calls are actually running on instead.
 *
 *  This is the SERVER'S model — what runs with the switch off. The model one
 *  request runs on is resolveOpenAIModel()'s answer (the switch, below). */
export function getOpenAIModel(): string {
  return modelOverride ?? gone(process.env.OPENAI_MODEL) ?? DEFAULT_MODEL;
}

/** A model whose last day has passed is not asked for again: null, so the default answers. The API's own refusal
 *  would say the same a request later (noteRefusedModel) — the calendar says it without losing that request. */
function gone(model: string | undefined): string | undefined | null {
  const name = model?.trim();
  if (!name) return undefined;
  return isGone(name, new Date()) ? null : name;
}

/**
 * THE API REFUSED A MODEL BY NAME (2026-11-25). When the model a chat call asked for answers "no such model" and it
 * is the server's own, the server stops asking for it: every later call runs on the default. One request is lost,
 * not every request until somebody edits an environment variable — which is what the day a model is shut down
 * would otherwise be. Never throws; reads a clone of the response.
 */
async function noteRefusedModel(url: string, init: RequestInit | undefined, res: Response): Promise<void> {
  try {
    if (!/\/(chat\/completions|responses)(\?|$)/.test(url) || typeof init?.body !== "string") return;
    const asked = (JSON.parse(init.body) as { model?: unknown }).model;
    if (typeof asked !== "string" || asked === DEFAULT_MODEL || asked !== getOpenAIModel()) return;
    const body = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
    const code = body?.error?.code ?? "";
    if (code !== "model_not_found" && !/does not exist|no longer available|deprecated|shut ?down/i.test(body?.error?.message ?? "")) return;
    console.error(`[openai] the API refused "${asked}" (${res.status} ${code || "model"}) — every later call runs on "${DEFAULT_MODEL}".`);
    modelOverride = DEFAULT_MODEL;
  } catch {
    /* noticing never breaks the call */
  }
}

/**
 * THE MODEL THIS PROCESS CAN ACTUALLY USE — checked once, then remembered.
 *
 * An entitlement is not something the environment can promise. OPENAI_MODEL is
 * a string somebody typed; whether the key's project may call it is the API's
 * answer, and until 2026-09-18 nobody asked: a model the project had no access
 * to failed every estimate with a raw 403 and the contractor read it as "the
 * AI is broken". One `models.retrieve` at startup costs no tokens and turns
 * that into one log line and a working default.
 *
 * Only model_not_found demotes the model. An auth failure, a network blip or a
 * rate limit says nothing about entitlement, and pretending otherwise would
 * swap a diagnosable outage for a silent model change.
 */
async function resolveBaseModel(): Promise<string> {
  if (modelCheck) return modelCheck.then(() => getOpenAIModel());
  modelCheck = (async () => {
    const named = process.env.OPENAI_MODEL?.trim();
    const wanted = gone(named) ?? DEFAULT_MODEL;
    if (named && wanted !== named) console.error(`[openai] "${named}" was shut down by OpenAI — running on "${DEFAULT_MODEL}". Set OPENAI_MODEL to a current model, or remove it.`);
    if (!isOpenAIEnabled() || wanted === DEFAULT_MODEL) return wanted;
    try {
      await getOpenAI().models.retrieve(wanted);
      console.info(`[openai] model "${wanted}" is available to this project`);
      return wanted;
    } catch (err) {
      const status = (err as { status?: number })?.status;
      const code = (err as { code?: string })?.code;
      const isMissingModel = code === "model_not_found" || status === 404 || status === 403;
      if (!isMissingModel) {
        console.warn(
          `[openai] could not verify model "${wanted}" (${status ?? "no status"}): ${
            err instanceof Error ? err.message : String(err)
          } — keeping it`,
        );
        return wanted;
      }
      console.error(
        `[openai] model "${wanted}" is not available to this project (${status ?? "?"} ${code ?? "model_not_found"}) — ` +
          `falling back to "${DEFAULT_MODEL}". Set OPENAI_MODEL to a model the key's project is entitled to.`,
      );
      modelOverride = DEFAULT_MODEL;
      return DEFAULT_MODEL;
    }
  })();
  return modelCheck.then(() => getOpenAIModel());
}

/* ── THE SWITCH (2026-11-25) ──────────────────────────────────────────────────────────────────────────────────
   OpenAI shuts gpt-4.1 down on 2027-01-14 and names gpt-6-luna in its place. A different model prices a kitchen
   differently, so nobody's estimate moves to it on a guess: Admin → AI models holds a switch — the model before /
   the new model for platform admins only / the new model for everyone — kept in one SyncState row, read here at
   most every thirty seconds, and flipped back in one click. With "admins only" the founders use JobFlex on the new
   model (and run the Advisor's bench on it) while every contractor stays where they were.

   Rules it keeps: a switch that cannot be read is the last one that could (a database blip never moves a model);
   the session is read only while the switch says "admins only"; a request with no session (a cron, a webhook, a
   homeowner's page) is nobody's admin; and a model this key may not call never replaces one that works. */
const SWITCH_TTL_MS = 30_000;
let switchSeen: { value: ModelSwitch; at: number } | null = null;
let switchRead: Promise<ModelSwitch> | null = null;

/** The stored switch. `fresh` skips the thirty-second memory (the admin page, right after a save). Never throws. */
export async function readModelSwitch(fresh = false): Promise<ModelSwitch> {
  if (!fresh && switchSeen && Date.now() - switchSeen.at < SWITCH_TTL_MS) return switchSeen.value;
  // No database (a logic check, a script): there is no switch to read. Production's database is named by
  // POSTGRES_URL (prisma/schema.production.prisma), a stand's by DATABASE_URL — asking for one alone would leave
  // the switch dead on the other without a word.
  if (!process.env.DATABASE_URL && !process.env.POSTGRES_URL) return SWITCH_BEFORE;
  if (switchRead) return switchRead;
  switchRead = (async () => {
    let value = switchSeen?.value ?? SWITCH_BEFORE;
    try {
      const { loadModelSwitch } = await import("./modelSwitch");
      value = await loadModelSwitch();
    } catch (err) {
      console.warn(`[openai] could not read the model switch — keeping "${value.mode}": ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`);
    }
    switchSeen = { value, at: Date.now() };
    switchRead = null;
    return value;
  })();
  return switchRead;
}

/** The admin page saved a new switch: this server follows at once, the others within thirty seconds. */
export function rememberModelSwitch(value: ModelSwitch): void {
  switchSeen = { value, at: Date.now() };
}

/**
 * THE MODEL THIS REQUEST RUNS ON: the server's own (resolveBaseModel), or the switch's when it applies to whoever
 * is asking. Every text call in JobFlex asks here first — which is what makes one switch enough.
 */
export async function resolveOpenAIModel(): Promise<string> {
  const base = await resolveBaseModel();
  if (!isOpenAIEnabled()) return base;
  const sw = await readModelSwitch();
  if (sw.mode === "before" || sw.model === base) return base;
  let admin = false;
  if (switchAsksWho(sw, base)) {
    try {
      const { requestIsPlatformAdmin } = await import("./modelSwitch");
      admin = await requestIsPlatformAdmin();
    } catch {
      admin = false;
    }
    if (!admin) return base;
  }
  return pickModel(base, sw, { admin, available: await ensureModel(sw.model) });
}

/** A reasoning model (gpt-5, gpt-6, the o-series) thinks before it answers and rejects a temperature. */
export const isReasoningModelName = reasoningName;

const modelChecks = new Map<string, Promise<boolean>>();

/**
 * WHETHER THIS KEY'S PROJECT MAY CALL `model` — asked once per model, then remembered (the same question
 * resolveOpenAIModel asks of OPENAI_MODEL, for a feature that names a model of its own: the house photo's read,
 * 2026-10-26). One free `models.retrieve`. Only model_not_found says no; an auth failure, a network blip or a rate
 * limit says nothing about entitlement and the model is kept.
 */
export function ensureModel(model: string): Promise<boolean> {
  const cached = modelChecks.get(model);
  if (cached) return cached;
  const check = (async () => {
    if (!isOpenAIEnabled()) return false;
    try {
      await getOpenAI().models.retrieve(model);
      return true;
    } catch (err) {
      const status = (err as { status?: number })?.status;
      const code = (err as { code?: string })?.code;
      if (code === "model_not_found" || status === 404 || status === 403) {
        console.error(`[openai] model "${model}" is not available to this project (${status ?? "?"} ${code ?? "model_not_found"})`);
        return false;
      }
      console.warn(`[openai] could not verify model "${model}" (${status ?? "no status"}): ${err instanceof Error ? err.message : String(err)} — keeping it`);
      return true;
    }
  })();
  modelChecks.set(model, check);
  return check;
}

/**
 * The sampling options a call may send: none to a reasoning model (gpt-5,
 * the o-series), which rejects a temperature and a seed and sets its own.
 * Every chat call passes its temperature through here, so moving
 * OPENAI_MODEL to gpt-5 never breaks a feature (2026-09-19).
 *
 * The gpt-6 family is also told how hard to think (2026-11-25): left alone it
 * thinks at "medium", which the model before it never did. `model` is the one
 * the call is about to name when that is not the text model (a picture read);
 * `tools` when the call hands the model a tool — over Chat Completions gpt-6
 * calls one only with its thinking off.
 */
export async function samplingOptions(
  temperature: number,
  seed?: number,
  opts: { model?: string; tools?: boolean } = {},
): Promise<{ temperature?: number; seed?: number; reasoning_effort?: Effort }> {
  const model = opts.model ?? (await resolveOpenAIModel());
  if (isReasoningModelName(model)) {
    const effort = effortFor(model, { tools: opts.tools });
    return effort ? { reasoning_effort: effort } : {};
  }
  return seed === undefined ? { temperature } : { temperature, seed };
}

/**
 * The model that reads photos and video frames: its own setting when one is
 * given (OPENAI_VISION_MODEL), else the model the estimators run on — the
 * owner moved them to gpt-4.1 and wanted pictures read by it too
 * (2026-09-19). A small tier reads a frame poorly (scale off a door, a
 * nameplate's small print), so pictures then go to the family's larger model
 * (openaiModels.pictureModelFor).
 *
 * The SERVER'S answer, with the switch off. A call that reads a picture asks
 * resolveVisionModel() instead, which follows the switch for whoever is asking.
 */
export function getVisionModel(override?: string | null): string {
  const own = override?.trim() || gone(process.env.OPENAI_VISION_MODEL) || null;
  if (own) return own;
  return pictureModelFor(getOpenAIModel());
}

/**
 * THE MODEL THAT READS THIS REQUEST'S PICTURES (2026-11-25). A caller's own model wins, as before. Otherwise the
 * pictures follow the text model this request runs on — so the switch moves both — and OPENAI_VISION_MODEL is kept
 * only while it names a model that is staying, or while the text model is one that is going too: a setting left
 * on gpt-4.1 must not hold the pictures on a model the rest of the request has already left, or has lost.
 */
export async function resolveVisionModel(override?: string | null): Promise<string> {
  const own = override?.trim();
  if (own) return own;
  const main = await resolveOpenAIModel();
  const named = gone(process.env.OPENAI_VISION_MODEL) || null;
  if (named && (!retirementFor(named) || retirementFor(main)) && (await ensureModel(named))) return named;
  const pictures = pictureModelFor(main);
  // The larger model is asked for only when this key may call it; the text model reads the picture otherwise.
  return pictures === main || (await ensureModel(pictures)) ? pictures : main;
}

/** Import-time snapshot, kept for existing call sites that run only on the
 *  server (where the env is loaded before any import). New code — and anything
 *  a tsx harness can reach — should call getOpenAIModel() instead, which also
 *  reflects the availability check above. */
export const OPENAI_MODEL = getOpenAIModel();

/**
 * WHAT THE CONTRACTOR IS TOLD WHEN A MODEL CALL FAILS.
 *
 * One helper for every user-facing AI path, because the provider's own text is
 * not a message to a customer: a rate-limit error names the model, the billing
 * organization and the per-minute limit, and it used to reach the estimate
 * screen verbatim. Those details belong in the server log, next to the request
 * id that lets somebody look the call up — and nowhere else.
 *
 * The status is the whole classification: anything the shop can fix by waiting
 * reads as busy, anything only an owner can fix reads as not configured.
 */
export function friendlyAIError(err: unknown, scope: string): string {
  const status = (err as { status?: number })?.status;
  const requestId = (err as { requestID?: string | null })?.requestID;
  const raw = err instanceof Error ? err.message : String(err);
  console.error(
    `[openai] ${scope} failed${status ? ` (${status})` : ""}${requestId ? ` request=${requestId}` : ""}: ${raw}`,
  );
  if (status === 429 || (typeof status === "number" && status >= 500)) {
    return "The AI service is busy. Try again in a moment.";
  }
  if (status === 401 || status === 403) {
    return "AI is not configured for this workspace.";
  }
  return "Couldn't finish that. Try again.";
}

/** True for the statuses worth one more attempt: the service is busy or it
 *  broke on its own side. Everything else is an answer, not a hiccup. */
export function isTransientAIError(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  return status === 429 || (typeof status === "number" && status >= 500);
}
