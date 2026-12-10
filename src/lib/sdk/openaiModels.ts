// WHICH OPENAI MODELS ARE BEING SHUT DOWN, AND WHERE EACH USE MOVES (2026-11-25). Pure: no network, no database.
//
// OpenAI retires the models JobFlex was built on between 2027-01-06 and 2027-02-26. The dates and the replacements
// below were read on developers.openai.com/api/docs/deprecations on 2026-11-13 and again on 2026-11-24; a model's
// own page gave the price and what it accepts. Nothing here is a guess about a model's behaviour — what is not
// documented is written as not known, and the admin page (Admin → AI models) asks the API itself.
//
// Three things live here, so each can be checked without a server:
//   · the retirement table and "how many days are left";
//   · the rules a newer model needs (it takes no temperature; over Chat Completions it calls a tool only with its
//     thinking off) — lib/sdk/openai sends what these say;
//   · THE SWITCH: whose requests the new model answers — nobody's yet, the platform admins' only, or everyone's.

/** The four groups of use, in the order they stop. */
export type ModelGroupId = "voice" | "main" | "calls" | "ears";

export type Retirement = {
  /** The day OpenAI stops answering for the model (their calendar date). */
  date: string;
  /** What OpenAI names as the replacement. */
  to: string;
  group: ModelGroupId;
};

/** Each row: the model names it covers, the day they stop and what replaces them. A dated snapshot counts with its
 *  alias — the alias points at a snapshot on this list (gpt-4o → gpt-4o-2024-08-06), so it stops the same day. */
const TABLE: Array<{ match: RegExp } & Retirement> = [
  { match: /^(tts-1(-hd)?|gpt-4o-mini-tts)(-\d{4}-\d\d-\d\d)?$/, date: "2027-01-06", to: "gpt-realtime-2.1-mini", group: "voice" },
  { match: /^gpt-4o(-mini)?(-\d{4}-\d\d-\d\d)?$/, date: "2027-01-14", to: "gpt-6-luna", group: "main" },
  { match: /^gpt-4\.1(-mini)?(-\d{4}-\d\d-\d\d)?$/, date: "2027-01-14", to: "gpt-6-luna", group: "main" },
  { match: /^(gpt-realtime|gpt-4o-realtime)(-\d{4}-\d\d-\d\d)?$/, date: "2027-01-20", to: "gpt-realtime-2.1", group: "calls" },
  { match: /^(gpt-realtime-mini|gpt-4o-mini-realtime)(-\d{4}-\d\d-\d\d)?$/, date: "2027-01-20", to: "gpt-realtime-2.1-mini", group: "calls" },
  { match: /^(gpt-audio|gpt-audio-mini|gpt-4o-audio|gpt-4o-mini-audio)(-preview)?(-\d{4}-\d\d-\d\d)?$/, date: "2027-01-20", to: "gpt-audio-1.5", group: "voice" },
  { match: /^(whisper-1|gpt-4o-transcribe|gpt-4o-mini-transcribe|gpt-4o-transcribe-diarize)(-\d{4}-\d\d-\d\d)?$/, date: "2027-02-26", to: "gpt-transcribe", group: "ears" },
];

/** The day `model` stops and what replaces it, or null when it is not on OpenAI's list. */
export function retirementFor(model: string | null | undefined): Retirement | null {
  const name = (model ?? "").trim();
  if (!name) return null;
  const row = TABLE.find((r) => r.match.test(name));
  return row ? { date: row.date, to: row.to, group: row.group } : null;
}

/** Whole days from `now` to the end of the model's last day. 0 on the day itself, negative once it is gone. */
export function daysLeft(date: string, now: Date): number {
  const end = Date.parse(`${date}T00:00:00Z`);
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((end - today) / 86_400_000);
}

/** A model whose last day has passed: it is not asked for again. */
export function isGone(model: string | null | undefined, now: Date): boolean {
  const r = retirementFor(model);
  return !!r && daysLeft(r.date, now) < 0;
}

/** The model to ask for: `model` itself, or — from its shut-down day on — the replacement OpenAI names (2026-12-09: the
 *  AI desk's test call and the Operator's live voice move by themselves on 2027-01-20, as the phone server does). */
export function modelOnTheDay(model: string, now: Date): string {
  const r = retirementFor(model);
  return r && daysLeft(r.date, now) <= 0 ? r.to : model;
}

/** "Jan 14, 2027" — the date as a person reads it. */
export function readableDate(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/* ── What a newer model is sent ──────────────────────────────────────────────────────────────────────────────── */

/** A model that thinks before it answers (gpt-5, gpt-6, the o-series): it rejects a temperature and a seed. */
export const isReasoningModelName = (model: string) => /^(gpt-5|gpt-6|o[1-9])/.test(model);

/** The gpt-5 class (gpt-5, the o-series). The Smart estimate sends these the old prompt alone; every other model —
 *  gpt-4.1, and the gpt-6 family that replaces it — also gets the trade rules (lib/estimate/smartRun). Which prompt
 *  a model gets is a different question from what it is sent: gpt-6 takes no temperature either. */
export const isGpt5Class = (model: string) => /^(gpt-5|o[1-9])/.test(model);

/** The gpt-6 family. Its page: "Chat Completions supports function calling only with reasoning_effort set to none";
 *  left alone it thinks at "medium", which gpt-4.1 never did — slower, and every thought is billed as output. */
export const isGpt6 = (model: string) => /^gpt-6/.test(model);

export type Effort = "none" | "low";

/**
 * How hard a model is asked to think on a call. Only the gpt-6 family is told: with a tool to call, not at all (the
 * API refuses the tool otherwise); without one, briefly — a person is waiting on the answer. Every other model keeps
 * what it was sent before (null: say nothing).
 */
export function effortFor(model: string, opts: { tools?: boolean } = {}): Effort | null {
  if (!isGpt6(model)) return null;
  return opts.tools ? "none" : "low";
}

/** The model that reads pictures when nothing names one. */
export const PICTURE_MODEL = "gpt-6.1-sol";

/**
 * Pictures and video frames follow the model the estimators run on — unless that is a small tier, which reads a
 * frame poorly (scale off a door, a nameplate's small print). Until 2026-11-25 a small tier meant "-mini" or
 * "-nano" and pictures kept gpt-4o; gpt-4o is shut down on 2027-01-14 and gpt-6-luna is the small tier of its
 * family (it misread deck photos on production, 2026-11-20), so both now hand pictures to gpt-6.1-sol.
 */
export const pictureModelFor = (main: string): string => (/-(mini|nano|luna)\b/.test(main) ? PICTURE_MODEL : main);

/* ── The switch ──────────────────────────────────────────────────────────────────────────────────────────────── */

/** The SyncState row the switch is kept in. */
export const MODEL_SWITCH_KEY = "platform:ai-models";

/** The models the switch may name: the replacement OpenAI gives for gpt-4o and gpt-4.1, and the family's larger one. */
export const NEW_MAIN_MODELS = ["gpt-6-luna", "gpt-6.1-sol"] as const;
export type NewMainModel = (typeof NEW_MAIN_MODELS)[number];

/** Whose requests the new model answers. */
export const SWITCH_MODES = ["before", "admins", "everyone"] as const;
export type SwitchMode = (typeof SWITCH_MODES)[number];

export type ModelSwitch = {
  mode: SwitchMode;
  model: NewMainModel;
  /** Who set it and when — for the admin page only. */
  by: string | null;
  at: string | null;
};

export const SWITCH_BEFORE: ModelSwitch = { mode: "before", model: "gpt-6-luna", by: null, at: null };

/** Whatever was stored, made safe: an unknown mode is "before", an unknown model is the named replacement. */
export function cleanSwitch(raw: unknown): ModelSwitch {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const mode = (SWITCH_MODES as readonly string[]).includes(r.mode as string) ? (r.mode as SwitchMode) : "before";
  const model = (NEW_MAIN_MODELS as readonly string[]).includes(r.model as string) ? (r.model as NewMainModel) : "gpt-6-luna";
  const by = typeof r.by === "string" && r.by.trim() ? r.by.trim().slice(0, 120) : null;
  const at = typeof r.at === "string" && !Number.isNaN(Date.parse(r.at)) ? r.at : null;
  return { mode, model, by, at };
}

/**
 * THE MODEL ONE REQUEST RUNS ON.
 *
 * `base` is what the server runs on with the switch off (OPENAI_MODEL, or the default). The new model answers when
 * the switch says everyone, or says admins and this request is a platform admin's — and only when this key may call
 * it: a model the account cannot use never replaces one that works.
 */
export function pickModel(base: string, sw: ModelSwitch, ctx: { admin: boolean; available: boolean }): string {
  if (sw.mode === "before" || sw.model === base) return base;
  if (sw.mode === "admins" && !ctx.admin) return base;
  return ctx.available ? sw.model : base;
}

/** Whether the switch needs to know who is asking — only then is the session read at all. */
export const switchAsksWho = (sw: ModelSwitch, base: string) => sw.mode === "admins" && sw.model !== base;

/* ── The groups, for the admin page ──────────────────────────────────────────────────────────────────────────── */

export type ModelGroup = {
  id: ModelGroupId;
  /** Plain name. */
  name: string;
  /** What a person would notice stopping. */
  uses: string;
  /** What happens on the day if nothing is done. */
  ifNothing: string;
};

export const MODEL_GROUPS: ModelGroup[] = [
  {
    id: "voice",
    name: "The speaking voice",
    uses: "The AI Operator talking back, Deck Studio's voice, the AI desk's greeting preview.",
    ifNothing: "The pages fall back to the browser's own voice — it still talks, it sounds worse. The greeting preview stops.",
  },
  {
    id: "main",
    name: "The main AI",
    uses: "Every estimator, Smart Proposal, SmartHelp, the inbox, follow-ups, imports, and reading photos and plans.",
    ifNothing: "JobFlex moves itself to the new model the first time the old one is refused — untried, but working.",
  },
  {
    id: "calls",
    name: "Live voice calls",
    uses: "The AI desk answering the phone, its test call, and the AI Operator's live voice.",
    ifNothing: "The AI desk stops answering calls and the live voice stops.",
  },
  {
    id: "ears",
    name: "Listening (voice to text)",
    uses: "Talking to the Operator and Deck Studio, the video estimator's walkthrough, and what a caller said on the phone.",
    ifNothing: "The video estimator moves itself to the new model. The others stop writing down what was said.",
  },
];

/**
 * WHERE EACH RETIRING MODEL IS STILL NAMED IN THE CODE — the uses the switch does not move, listed for the admin
 * page. `file` and `model` are checked against the source by qa/tests/logic/ai-models.check.ts, so a use that moves
 * must be taken off this list (or the check fails), and the page never says "still on the old model" about code
 * that has left it.
 */
// (2026-12-09: the speaking voice left this list — the Operator, Deck Studio and the desk's greeting preview all speak
//  through lib/sdk/speech, and the admin page reads where it stands from the voice switch)
export const NAMED_USES: Array<{ group: ModelGroupId; what: string; file: string; model: string }> = [
  { group: "ears", what: "Talking to the AI Operator (the engine before)", file: "src/app/api/assistant/transcribe/route.ts", model: "gpt-4o-mini-transcribe" },
  { group: "ears", what: "Talking to Deck Studio", file: "src/app/api/deck/voice/transcribe/route.ts", model: "whisper-1" },
  { group: "ears", what: "Talking to a feature still in test (admins only)", file: "src/lib/advisor/hearServer.ts", model: "gpt-4o-mini-transcribe" },
  { group: "ears", what: "The video estimator's walkthrough (moves itself the day it is refused)", file: "src/lib/estimate/video-speech.ts", model: "whisper-1" },
  { group: "ears", what: "What was said on a live voice call", file: "src/lib/aiDesk/testCall.ts", model: "gpt-4o-mini-transcribe" },
];

/** The new models each group moves to — the admin page asks the API whether this key may call each one. */
export const GROUP_TARGETS: Record<ModelGroupId, string[]> = {
  voice: ["gpt-audio-1.5", "gpt-realtime-2.1-mini"],
  main: [...NEW_MAIN_MODELS],
  calls: ["gpt-realtime-2.1-mini", "gpt-realtime-2.1"],
  ears: ["gpt-transcribe", "gpt-live-transcribe"],
};

/** The day a group's first model stops. */
export const GROUP_DATE: Record<ModelGroupId, string> = { voice: "2027-01-06", main: "2027-01-14", calls: "2027-01-20", ears: "2027-02-26" };
