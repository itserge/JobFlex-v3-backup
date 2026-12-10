// ADMIN → AI MODELS: what the page shows, and the one-cent check (2026-11-25). Server only — it asks the API and
// reads the environment. The rules and the dates are ./openaiModels; the switch's reader is ./openai.
//
// Three things:
//   · buildAiModelsView — the four groups, what each runs on today, the day it stops, and whether THIS server's key
//     may call the replacement (models.retrieve: free, no tokens);
//   · the same check for one model, fresh, before a switch is saved;
//   · checkNewModel — three tiny real requests to the new model, in exactly the shapes JobFlex sends (an answer held
//     to a schema, a tool call, a picture). The only thing here that costs money: under a cent, and only when a
//     platform admin presses the button that says so.
import { getOpenAI, getOpenAIModel, getVisionModel, isOpenAIEnabled, readModelSwitch, samplingOptions } from "./openai";
import { GROUP_DATE, GROUP_TARGETS, MODEL_GROUPS, NAMED_USES, daysLeft, pictureModelFor, retirementFor, type ModelGroupId, type ModelSwitch, type NewMainModel } from "./openaiModels";
import { openAiChatCents } from "@/lib/paidApiCosts";
import { DEFAULT_VOICE_MODEL } from "@/lib/aiDesk/testCall";
import { DEFAULT_LIVE_MODEL } from "@/lib/assistant/liveCall";
import { NEW_BRAIN_MODEL, NEW_EARS_MODEL } from "@/lib/assistant/words";
import { readVoiceSwitch } from "./speech";
import { readVoiceServerModels } from "@/lib/aiDesk/readiness";
import { CHAT_SPEECH_MODEL, OLD_SPEECH_MODEL, REALTIME_SPEECH_MODEL, type VoiceSwitch } from "./speechShared";

export type Access = "yes" | "no" | "unknown";

export type UseRow = {
  what: string;
  model: string;
  /** The day this model stops, when it is on OpenAI's list. */
  ends: string | null;
  to: string | null;
};

export type GroupView = {
  id: ModelGroupId;
  name: string;
  uses: string;
  ifNothing: string;
  date: string;
  days: number;
  rows: UseRow[];
  targets: Array<{ model: string; access: Access }>;
  /** Where the move stands, in words, and its colour. */
  state: { tone: "ok" | "wait" | "bp"; text: string };
  note: string | null;
};

export type AiModelsView = {
  at: string;
  /** False when this server has no OpenAI key: nothing can be asked. */
  key: boolean;
  switch: ModelSwitch;
  /** Who hears the new speaking voice (lib/sdk/speech). */
  voice: VoiceSwitch;
  /** What the server runs on with the switch off, and what reads its pictures. */
  base: string;
  basePictures: string;
  /** What the switch's model would hand pictures to. */
  newPictures: string;
  groups: GroupView[];
};

const ASK = { timeout: 8_000, maxRetries: 0 } as const;

/** Whether this key may call `model` — asked now, never remembered. "unknown" when the API did not say. */
export async function accessTo(model: string): Promise<Access> {
  if (!isOpenAIEnabled()) return "unknown";
  try {
    await getOpenAI().models.retrieve(model, ASK);
    return "yes";
  } catch (err) {
    const status = (err as { status?: number })?.status;
    const code = (err as { code?: string })?.code;
    return code === "model_not_found" || status === 404 || status === 403 ? "no" : "unknown";
  }
}

const row = (what: string, model: string): UseRow => {
  const r = retirementFor(model);
  return { what, model, ends: r?.date ?? null, to: r?.to ?? null };
};

const pictureRow = (what: string, model: string): UseRow => {
  const r = row(what, model);
  return r.to ? { ...r, to: pictureModelFor(r.to) } : r;
};

export async function buildAiModelsView(now = new Date()): Promise<AiModelsView> {
  const [sw, voice, phone] = await Promise.all([readModelSwitch(true), readVoiceSwitch(true), readVoiceServerModels()]);
  const oldVoiceGone = daysLeft(GROUP_DATE.voice, now) < 0;
  const base = getOpenAIModel();
  const basePictures = getVisionModel();
  const wanted = [...new Set(Object.values(GROUP_TARGETS).flat())];
  const answers = await Promise.all(wanted.map((m) => accessTo(m)));
  const access = new Map(wanted.map((m, i) => [m, answers[i]] as const));

  const deskTest = process.env.VOICE_MODEL?.trim() || DEFAULT_VOICE_MODEL;
  const operatorLive = process.env.OPERATOR_VOICE_MODEL?.trim() || process.env.VOICE_MODEL?.trim() || DEFAULT_LIVE_MODEL;
  const computed: Record<ModelGroupId, UseRow[]> = {
    // The Operator, Deck Studio and the desk's greeting preview all speak through lib/sdk/speech: the new voice first,
    // gpt-audio-1.5 when it fails, the old voice behind both until its last day.
    voice: [
      row(`The voice for platform admins (if it fails: ${CHAT_SPEECH_MODEL})`, REALTIME_SPEECH_MODEL),
      row("The voice for everyone else", voice.mode === "everyone" || oldVoiceGone ? REALTIME_SPEECH_MODEL : OLD_SPEECH_MODEL),
    ],
    main: [
      row("Everything that writes or reads words", base),
      // Pictures do not follow the words to a small tier: they go to the family's larger model.
      pictureRow("Photos, plans and video frames", basePictures),
      row("The AI Operator's new engine (platform admins)", process.env.ASSISTANT_MODEL?.trim() || NEW_BRAIN_MODEL),
    ],
    calls: [
      // The phone server is its own machine with its own settings; this page cannot read them.
      // (build 6 says which model answers and whether its own key may call the replacement; an older build cannot)
      row(phone ? "The AI desk on the phone (said by the voice server now)" : "The AI desk on the phone (the voice server did not say — its default)", phone?.model ?? "gpt-realtime-mini"),
      row("The AI desk's test call in the browser", deskTest),
      row("The AI Operator's live voice", operatorLive),
    ],
    ears: [row("Talking to the AI Operator (the new engine, platform admins)", NEW_EARS_MODEL)],
  };

  const mainState: GroupView["state"] =
    sw.mode === "everyone"
      ? { tone: "ok", text: `Moved — everyone runs on ${sw.model}` }
      : sw.mode === "admins"
        ? { tone: "bp", text: `Being tried — platform admins run on ${sw.model}, everyone else on ${base}` }
        : retirementFor(base)
          ? { tone: "wait", text: "Ready to try — use the switch" }
          : { tone: "ok", text: `Runs on ${base}, which is staying` };
  const states: Record<ModelGroupId, GroupView["state"]> = {
    voice:
      voice.mode === "everyone" || oldVoiceGone
        ? { tone: "ok", text: `Moved — everyone hears ${REALTIME_SPEECH_MODEL}` }
        : { tone: "bp", text: `Being tried — platform admins hear ${REALTIME_SPEECH_MODEL}, everyone else the old voice` },
    main: mainState,
    calls:
      phone && !retirementFor(phone.model)
        ? { tone: "ok", text: `Moved — the phone is answered by ${phone.model}` }
        : phone?.access === "yes"
          ? { tone: "bp", text: "Ready to try — the phone server's key may call the new model" }
          : { tone: "wait", text: phone?.access === "no" ? "Waiting for access — the phone server's key may not call the new model yet" : "Not moved yet" },
    ears: { tone: "wait", text: "Partly moved — the Operator's new engine only" },
  };
  const notes: Record<ModelGroupId, string | null> = {
    voice: "OpenAI gives no replacement at the same address. Both new ways are AI models told to read the words — what they said comes back written and is compared with what was asked (the server log says \"[speech] off-script\" when it differs). On Jan 6 everyone moves by itself.",
    main: `With the new model, pictures are read by ${pictureModelFor(sw.model)}.`,
    calls: phone
      ? `The phone server has its own OpenAI key. It asks OpenAI every 10 minutes whether that key may call ${phone.next || "gpt-realtime-2.1-mini"}: ${phone.access === "yes" ? "yes" : phone.access === "no" ? "not yet — give its project access to the model in OpenAI's dashboard (Limits → model usage)" : "no answer yet"}${phone.askedAt ? ` (asked ${new Date(phone.askedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" })} Pacific)` : ""}. The move is made after practice calls on it; on Jan 20 it moves by itself.`
      : "The phone server has its own OpenAI key, checked apart from this page. On Nov 22 and Dec 9, 2026 that key could not use gpt-realtime-2.1-mini — it needs access before the move.",
    ears: "The new model returns the words without their times; the video estimator already spreads them over the clip when that happens.",
  };

  const groups: GroupView[] = MODEL_GROUPS.map((g) => ({
    ...g,
    date: GROUP_DATE[g.id],
    days: daysLeft(GROUP_DATE[g.id], now),
    rows: [...computed[g.id], ...NAMED_USES.filter((u) => u.group === g.id).map((u) => row(u.what, u.model))],
    targets: GROUP_TARGETS[g.id].map((model) => ({ model, access: access.get(model) ?? "unknown" })),
    state: states[g.id],
    note: notes[g.id],
  }));
  return { at: now.toISOString(), key: isOpenAIEnabled(), switch: sw, voice, base, basePictures, newPictures: pictureModelFor(sw.model), groups };
}

/* ── The one-cent check ──────────────────────────────────────────────────────────────────────────────────────── */

export type ProbeResult = { id: "shape" | "tool" | "picture"; name: string; model: string; ok: boolean; ms: number; cents: number; detail: string };

/** A 64 × 64 picture made for this check: the top half red, the bottom half blue. Nobody's photo. */
const TWO_COLOURS =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAVElEQVR42u3PQQkAAAgEMJNcEvtnMI4ZfAqDFVhN8loJCAgICAgICAgICAgICAgICAgICAgICJwD6XlNQEBAQEBAQEBAQEBAQEBAQEBAQEBAQOBsAT2wMQ+ci0/WAAAAAElFTkSuQmCC";

/** The API's own words for a refusal, short enough to read — an admin is the only reader. */
const refusalWords = (err: unknown): string => {
  const status = (err as { status?: number })?.status;
  const text = err instanceof Error ? err.message : String(err);
  return `${status ? `${status} · ` : ""}${text.replace(/\s+/g, " ").slice(0, 260)}`;
};

type Usage = { prompt_tokens?: number; completion_tokens?: number } | null | undefined;

async function probe(id: ProbeResult["id"], name: string, model: string, run: () => Promise<{ ok: boolean; detail: string; usage: Usage }>): Promise<ProbeResult> {
  const t0 = Date.now();
  try {
    const got = await run();
    const cents = got.usage ? openAiChatCents(model, got.usage.prompt_tokens ?? 0, got.usage.completion_tokens ?? 0) : 0;
    return { id, name, model, ok: got.ok, ms: Date.now() - t0, cents, detail: got.detail };
  } catch (err) {
    return { id, name, model, ok: false, ms: Date.now() - t0, cents: 0, detail: refusalWords(err) };
  }
}

/**
 * THREE REAL REQUESTS TO THE NEW MODEL, in the shapes JobFlex sends: an answer held to a schema (every estimator),
 * a tool call (the AI Operator), a picture (plans, photos, video frames — on the model the pictures would go to).
 * Made-up words and a made-up picture; nothing of any customer's. Each answer is checked for being RIGHT, not only
 * for arriving. Costs well under a cent.
 */
export async function checkNewModel(model: NewMainModel): Promise<ProbeResult[]> {
  const client = getOpenAI();
  const opts = { timeout: 45_000, maxRetries: 0 } as const;
  const pictures = pictureModelFor(model);
  return Promise.all([
    probe("shape", "Answers in the shape asked for", model, async () => {
      const res = await client.chat.completions.create(
        {
          model,
          ...(await samplingOptions(0, 42, { model })),
          max_completion_tokens: 2_000,
          response_format: {
            type: "json_schema",
            json_schema: { name: "fence", strict: true, schema: { type: "object", properties: { city: { type: "string" }, feet: { type: "number" } }, required: ["city", "feet"], additionalProperties: false } },
          },
          messages: [
            { role: "system", content: "Read the job and answer in the JSON shape given." },
            { role: "user", content: "A cedar fence, 128 feet long, at a house in Kent. Give the city and the length in feet." },
          ],
        },
        opts,
      );
      const text = res.choices[0]?.message?.content ?? "";
      let ok = false;
      try {
        const a = JSON.parse(text) as { city?: unknown; feet?: unknown };
        ok = a.feet === 128 && typeof a.city === "string" && /kent/i.test(a.city);
      } catch {
        ok = false;
      }
      return { ok, detail: ok ? "Kent, 128 feet — right." : `Not the answer expected: ${text.slice(0, 160) || "nothing came back"}`, usage: res.usage };
    }),
    probe("tool", "Calls a tool", model, async () => {
      const res = await client.chat.completions.create(
        {
          model,
          ...(await samplingOptions(0.2, undefined, { model, tools: true })),
          max_completion_tokens: 2_000,
          tools: [{ type: "function", function: { name: "find_client", description: "Look a client up by name.", parameters: { type: "object", properties: { name: { type: "string" } }, required: ["name"], additionalProperties: false } } }],
          tool_choice: "auto",
          messages: [
            { role: "system", content: "You are an office assistant. Look people up with the tool; never answer from memory." },
            { role: "user", content: "Find the client Maria Lopez." },
          ],
        },
        opts,
      );
      const call = res.choices[0]?.message?.tool_calls?.[0];
      const fn = call && call.type === "function" ? call.function : null;
      let ok = false;
      try {
        ok = fn?.name === "find_client" && /maria lopez/i.test(String((JSON.parse(fn.arguments) as { name?: unknown }).name ?? ""));
      } catch {
        ok = false;
      }
      return { ok, detail: ok ? "Asked for find_client with the right name." : `No tool call as expected: ${(res.choices[0]?.message?.content ?? "").slice(0, 160) || "nothing came back"}`, usage: res.usage };
    }),
    probe("picture", "Reads a picture", pictures, async () => {
      const res = await client.chat.completions.create(
        {
          model: pictures,
          ...(await samplingOptions(0, undefined, { model: pictures })),
          max_completion_tokens: 2_000,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: 'Look at the picture and answer in JSON: {"top": "<colour>", "bottom": "<colour>"}, each one of red, green, blue.' },
            { role: "user", content: [{ type: "text", text: "Which colour is the top half, and which the bottom half?" }, { type: "image_url", image_url: { url: TWO_COLOURS, detail: "low" } }] },
          ],
        },
        opts,
      );
      const text = res.choices[0]?.message?.content ?? "";
      let ok = false;
      try {
        const a = JSON.parse(text) as { top?: unknown; bottom?: unknown };
        ok = /red/i.test(String(a.top)) && /blue/i.test(String(a.bottom));
      } catch {
        ok = false;
      }
      return { ok, detail: ok ? "Red on top, blue below — right." : `Not the answer expected: ${text.slice(0, 160) || "nothing came back"}`, usage: res.usage };
    }),
  ]);
}
