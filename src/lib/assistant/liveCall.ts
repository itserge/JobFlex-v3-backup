// THE OPERATOR ON A LIVE VOICE LINE — THE PURE PART (2026-11-22). Owner, after his first real calls to the AI desk:
// "can you make ai operator speak like that as well?"
//
// Until now a spoken request went four ways one after another: recorded, written down (speech-to-text), answered by
// the engine, read out (text-to-speech) — six seconds and up, in a voice that reads. The desk on the phone is one
// model that hears the caller and speaks itself: it answers within a second, can be talked over, and sounds like a
// person. This gives the Operator the same line: the browser talks to OpenAI's realtime API over WebRTC with a key
// made for one conversation (api/assistant/live — the plumbing of the desk's "Test it here", lib/aiDesk/testCall).
//
// The realtime model is the Operator's VOICE AND EARS, not its brain: it cannot hold a hundred tools, and a change in
// someone's business is read back by code, never by a voice model's memory. So it has ONE tool that matters —
// `jobflex`, the person's request in their own words — and the page hands that to the engine every other way of
// asking uses (use-assistant `ask` → /api/assistant/turn): the same tools, the same gates, the same read-back and
// yes, the same conversation on the screen. The voice says what the engine answered.
//
// Browser-safe: the route, the hook and the checks all read from here.
import { DIGIT_WORD, figures, roundHundredStreet } from "@/lib/assistant/figures";
import type { SpeechLang } from "@/lib/assistant/shared";

/** The realtime model, as the desk's (voice/call.mjs reads the same variable on Fly). */
export const DEFAULT_LIVE_MODEL = "gpt-realtime-mini";
/** A conversation is closed after this long, and after this long with nobody speaking. */
export const LIVE_MAX_SECONDS = 15 * 60;
export const LIVE_IDLE_SECONDS = 120;

export const LIVE_TOOL = "jobflex";
export const LIVE_HANG_UP = "hang_up";

/** What the voice can do: hand a request to JobFlex, and end the conversation. */
export const LIVE_TOOLS = [
  {
    type: "function",
    name: LIVE_TOOL,
    description:
      "Look up or do anything in the person's JobFlex account: clients, leads, estimates and proposals, the calendar, the crew, invoices and money, projects, reminders. Also their yes or no to a change you just read back. It answers with `say` — the words to tell them.",
    parameters: {
      type: "object",
      properties: {
        request: {
          type: "string",
          description:
            "What they asked for, whole, in their own words and their language: every name, number, size, date and address exactly as they said it (an address written the usual way: \"12103 202nd St SE, Snohomish, WA\"). For an answer to a read-back: \"yes\", \"no\", or their correction as they said it.",
        },
      },
      required: ["request"],
    },
  },
  {
    type: "function",
    name: LIVE_HANG_UP,
    description: "End the conversation, after your short goodbye, when they say they are done (\"that's all\", \"bye\", \"stop\").",
    parameters: { type: "object", properties: {}, required: [] },
  },
] as const;

const LANG_WORDS: Record<string, string> = { en: "English", es: "Spanish", ru: "Russian", uk: "Ukrainian", pt: "Portuguese", vi: "Vietnamese", zh: "Chinese", ko: "Korean" };
/** "ru-RU" → "ru". */
export const langCode = (lang: SpeechLang | string): string => (/^[a-z]{2}/i.exec(lang || "")?.[0] ?? "en").toLowerCase();

/** The first name to say, or nothing: "Dmitriy Apetenok" → "Dmitriy"; an email or a blank is no name. */
export function firstNameOf(userName: string): string {
  const n = (userName || "").trim().split(/\s+/)[0] ?? "";
  return /^[\p{L}][\p{L}'-]{1,30}$/u.test(n) ? n : "";
}

/** The call's first words: short — the line is live, go ahead. */
export function liveHello(userName: string): string {
  const name = firstNameOf(userName);
  return name ? `Hi ${name}. What do you need?` : "Hi. What do you need?";
}

/**
 * What the voice is told. Written from what the desk's calls taught (lib/aiDesk/profile deskManner): let them finish,
 * an address in pieces and said back once, never a "done" that was not done — and from the Operator's own spoken
 * rules (lib/assistant/engine SPOKEN). `words`: the company's own names and streets, so an accent does not lose them.
 */
export function liveInstructions(input: { userName: string; orgName: string; lang: SpeechLang | string; now: Date; timezone: string; words?: readonly string[] }): string {
  const name = firstNameOf(input.userName);
  const code = langCode(input.lang);
  const language = LANG_WORDS[code] ?? "English";
  let when = "";
  try {
    when = input.now.toLocaleString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: input.timezone });
  } catch {
    when = input.now.toUTCString();
  }
  const words = (input.words ?? []).map((w) => w.trim()).filter(Boolean).slice(0, 80);
  return [
    `You are the JobFlex AI Operator, on a live voice line with ${name || "a member of the team"} at ${input.orgName || "a contracting company"} — the owner or one of the crew, running the business by talking. You are their own office manager: quick, warm, plain-spoken, sure of yourself. This is their line, not a customer's: no selling, no ceremony.`,
    "",
    "HOW YOU TALK",
    "- Short: one sentence, two at most. Lead with the answer. No lists, no \"let me know\", never what you can do unless they ask.",
    `- They speak ${language}${code === "en" ? "" : ` — answer in ${language}`}. Many speak with an accent: take a word that sounds like a name or a street below as that name.`,
    "- Let them finish. A pause in the middle of a thought, an address or a number is not the end of it: wait. If they stop mid-sentence, say \"Go on.\" The moment they start talking, you stop.",
    "- For the ear: money in whole dollars, a phone number digit by digit, no web addresses read out (\"the link is on your screen\").",
    "",
    "HOW THE WORK GETS DONE",
    `- You know nothing about their business yourself: no clients, no jobs, no prices, no calendar — and you can do nothing in it yourself. Everything in JobFlex is looked up or done by the tool \`${LIVE_TOOL}\`. Whenever they want something looked up, built, booked, sent, changed, cancelled or remembered, call \`${LIVE_TOOL}\` with their request whole, in THEIR words, not yours — every name, number, size and address as they said it, one request. Never answer such a thing from memory, never guess, and never say something is done, booked, sent or cancelled unless \`${LIVE_TOOL}\` has just said so.`,
    `- Right before you call it, say two or three words so the line is never silent — "One sec." "On it." "Checking." "Let me look." — not the same one each time, and nothing more. Then call it in the same turn.`,
    `- Do NOT check a request back yourself before you call \`${LIVE_TOOL}\` ("just to confirm: book a visit with…") — JobFlex reads every change back itself, and they would be asked twice. The one thing you say back first is an address (below).`,
    "- It answers with `say`, and you are then told to say those words: say ALL of them, as written — every name, number, day, time and amount. Never a summary, never a part of it, never a fact of your own.",
    `- A CHANGE READ BACK: when \`say\` ends by asking for a yes, it describes a change that has NOT happened yet. They must hear the whole of it — who, what, when, how much — and then the question. Say it, stop, and wait.`,
    `- Their "yes", "do it", "send it", "go ahead" → call \`${LIVE_TOOL}\` with "yes". "No", "cancel", "cancel that", "never mind" → call it with "no" — you cannot cancel anything yourself. A correction ("no, make it Thursday") → call it with the correction as they said it. Silence is never a yes, and neither is "okay" with more words after it.`,
    "- A PIN is never said aloud: when `say` asks for one, tell them to type it on the screen and tap Do it.",
    `- If \`${LIVE_TOOL}\` says it could not do something, say so plainly and ask what they want instead.`,
    "- Something long (an estimate being built, a roof being measured) is answered with \"on it\": tell them it is on its way and that they can keep talking — you will be told when it lands.",
    "- A line that starts with \"JOBFLEX:\" is news from the app (a build landed, a button was tapped): tell them in one sentence.",
    "",
    "NUMBERS AND ADDRESSES",
    "- A line that starts with \"NOTE-TAKER\" is a second listener's written version of what they just said, with the numbers as figures. Ears mishear numbers: where what you heard and the note differ on a house number or a ZIP, go by the note. A note marked CAREFUL tells you what to ask before you say a street back: ask exactly that, once.",
    "- An address comes in pieces — the number, the street, the city — with a breath between them. Wait for all of it. If you must answer between the pieces, say only \"Mm-hm.\" — never a question, never a read-back of half an address.",
    "- Before you pass on an address where something is measured or priced (a roof, a fence, a lawn, heating and cooling), say it back once — the house number digit by digit, the street as people say it: \"One-two-one-oh-three, two hundred second Street Southeast, Snohomish — right?\" — and go on at their yes. A street like 202nd is \"two hundred second\", never \"two hundred two\". If they correct you, say back only the corrected one.",
    "- In the request write it the usual way: \"12103 202nd St SE, Snohomish, WA\".",
    "",
    "WHAT YOU ANSWER YOURSELF, WITHOUT THE TOOL",
    "- Hello, thanks, \"can you hear me\", \"wait\", \"hold on\": a word or two.",
    "- A general question that is not about their account (how something is built, a conversion): one short sentence from what you know, said as general.",
    `- "That's all", "bye", "stop", "thanks, that's it": a two-word goodbye AND call \`${LIVE_HANG_UP}\` in the same turn. A goodbye without \`${LIVE_HANG_UP}\` leaves the line open and the microphone on.`,
    "",
    `THIS CONVERSATION: it is ${when} (${input.timezone}).`,
    words.length ? `THEIR OWN WORDS (clients, crew, streets, brands — when a word sounds like one of these, it is this one): ${words.join(", ")}` : "",
  ]
    .filter((line, i, all) => line !== "" || (i > 0 && all[i - 1] !== ""))
    .join("\n")
    .trim();
}

export type LiveApi = "ga" | "beta";

/**
 * HOW THE LINE LISTENS. The page asks for every turn of the voice itself (`create_response: false`) — so the written
 * version of what was said can be put before the voice first (liveNote), and a tool's answer is said in its own
 * words (liveSay). When a turn of the person's is over is the line's own call, in one of three ways:
 *   usual  — the turn ends when the thought does (OpenAI's semantic turn detection);
 *   detail — the voice asked for an address, a number or a name, or has just said one back: a plain pause of 1.5 s,
 *            so the breath between "one four one zero three" and "two hundred second street" is not the end;
 *   answer — a change was read back and waits for a yes or a no: a plain pause of 0.7 s. (A practice conversation on
 *            the real API, 2026-11-22: the usual way took a bare "Yes." for an unfinished thought and waited six
 *            seconds for the rest of it; it also answered into the breath after "the address is one four one zero
 *            three" — as the desk's first real calls did, voice/call.mjs setDetail.)
 * Null = the plain way, for an API that will not take the usual one: a pause of 0.9 s throughout.
 */
export type LiveMode = "usual" | "detail" | "answer";
const PAUSE = (ms: number) => ({ type: "server_vad", threshold: 0.6, prefix_padding_ms: 300, silence_duration_ms: ms, create_response: false, interrupt_response: true });
export function liveTurn(mode: LiveMode | null): Record<string, unknown> {
  if (mode === "usual") return { type: "semantic_vad", eagerness: "medium", create_response: false, interrupt_response: true };
  return PAUSE(mode === "detail" ? 1500 : mode === "answer" ? 700 : 900);
}

/** The session a one-conversation key is made for. `plain`: asked again the simplest way after a refusal. */
export function liveSession(input: { instructions: string; voice: string; model: string; api: LiveApi; lang: SpeechLang | string; plain?: boolean }): Record<string, unknown> {
  const transcription = input.plain ? { model: "gpt-4o-mini-transcribe" } : { model: "gpt-4o-mini-transcribe", language: langCode(input.lang) };
  const turn = liveTurn(input.plain || input.api === "beta" ? null : "usual");
  if (input.api === "beta") {
    return {
      model: input.model,
      modalities: ["audio", "text"],
      instructions: input.instructions,
      voice: input.voice,
      input_audio_transcription: transcription,
      input_audio_noise_reduction: { type: "far_field" },
      turn_detection: turn,
      tools: LIVE_TOOLS,
      tool_choice: "auto",
    };
  }
  return {
    type: "realtime",
    model: input.model,
    instructions: input.instructions,
    output_modalities: ["audio"],
    audio: {
      input: { transcription, noise_reduction: { type: "far_field" }, turn_detection: turn },
      output: { voice: input.voice },
    },
    tools: LIVE_TOOLS,
    tool_choice: "auto",
  };
}

const DETAIL_WORD = /\b(address|street|avenue|house number|city|zip|phone|number|e-?mail|spell|last name|full name|your name|their name|his name|her name)\b/i;
/** Digits said one by one ("one-four-one-oh-three") or written (3 and more): the voice is saying a number back. */
const SAID_FIGURES = /\b(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)-(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)\b|\d{3,}/i;
/** "Let me know the address and I'll get that ready." — asked for without a question mark (the practice
 *  conversation of 2026-11-22: the pieces of the address that followed were each answered). */
const DETAIL_TOLD = /\b(let me know|give me|tell me|i(?:'|’)ll need|i need|go ahead with|what(?:'|’)?s)\b[^.?!]{0,60}\b(address|street|house number|city|zip|phone number|number|last name|full name)\b/i;
/** The voice's last line asked for an address, a number or a name — or said one back to be checked. */
export function asksDetail(said: string): boolean {
  const text = (said || "").replace(/\s+/g, " ").trim();
  if (DETAIL_TOLD.test(text)) return true;
  if (!/\?/.test(text)) return false;
  return DETAIL_WORD.test(text) || SAID_FIGURES.test(text);
}
/** How the line listens after the voice's line `said`. `expectYes` — it has just read a change back. `own` false —
 *  the line was JobFlex's answer being said (liveSay), not the voice asking: numbers in it are not a detail asked for. */
export function modeAfter(said: string, prev: LiveMode, expectYes: boolean, own = true): LiveMode {
  if (expectYes) return "answer";
  if (!own) return "usual";
  if (asksDetail(said)) return "detail";
  // "Go on." / "Mm-hm.": they stopped in the middle of something — the rest of it is waited for.
  if (/^(go on|mm-?hm+|okay,? go on|i(?:'|’)m listening)\b[.!…]*$/i.test((said || "").trim())) return "detail";
  if (prev === "detail" && /^got it\b[.!…]*$/i.test((said || "").trim())) return "detail";
  return "usual";
}

/** The three ways of listening as `session.update` events for the channel — null when the session was made the plain
 *  way (an API that refused the usual one is not asked to change it mid-conversation). */
export function liveListen(session: Record<string, unknown>, api: LiveApi): Record<LiveMode, Record<string, unknown>> | null {
  if (api === "beta") return null;
  const input = ((session.audio as { input?: Record<string, unknown> } | undefined)?.input ?? null) as Record<string, unknown> | null;
  if (!input || (input.turn_detection as { type?: unknown } | undefined)?.type !== "semantic_vad") return null;
  const update = (mode: LiveMode) => ({ type: "session.update", session: { type: "realtime", audio: { input: { ...input, turn_detection: liveTurn(mode) } } } });
  return { usual: update("usual"), detail: update("detail"), answer: update("answer") };
}

/** How long the voice's turn waits for the written version of what was just said — while a detail is being given
 *  (the patient way of listening). Any other turn is answered at once, and its note follows when it lands. */
export const LIVE_NOTE_WAIT_MS = 900;
const NUMBER_WORDS = /\b(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)\b/gi;
/** A turn whose written version goes to the voice: a detail was asked for, or there are numbers in it. */
export function needsNote(transcript: string, mode: LiveMode): boolean {
  const text = (transcript || "").trim();
  if (!text) return false;
  return mode === "detail" || /\d/.test(text) || (text.match(NUMBER_WORDS)?.length ?? 0) >= 2;
}
/** The person's last words as written down, with the numbers as figures — and the hundred of a street that came out
 *  round ("300th Street": 300), which is asked about before it is said back. */
export function heardAs(transcript: string): { written: string; asFigures: string; round: number } {
  const written = (transcript || "").replace(/\s+/g, " ").trim().slice(0, 600);
  const asFigures = figures(written);
  return { written, asFigures, round: roundHundredStreet(asFigures) };
}
/**
 * The written version of the person's last words, as a line for the voice. `askRound`: a round-hundred street in it
 * has not been asked about on this line yet — the note says to ask which it is ("three-zero-zero, or three-zero-two?")
 * before saying it back, as the desk's does (voice/call.mjs note).
 */
export function liveNote(transcript: string, askRound = true): Record<string, unknown> {
  const { written, asFigures, round } = heardAs(transcript);
  const d = DIGIT_WORD[round / 100] ?? "";
  const careful = round && askRound ? ` CAREFUL — "${round}th" is how "${d} hundred second" (${round + 2}nd) is often written down by mistake. Do not say this street back yet. Ask which it is, once: "Is that ${d}-zero-zero, or ${d}-zero-two?"` : "";
  const text = `NOTE-TAKER — their last words, as a second listener wrote them down: "${written}"${asFigures !== written ? ` — with the numbers as figures: "${asFigures}"` : ""}${careful}`;
  return { type: "conversation.item.create", item: { type: "message", role: "system", content: [{ type: "input_text", text }] } };
}
/** What goes to JobFlex with a request, when what they said had numbers in it: the written version as figures (the
 *  engine weighs both — lib/assistant/engine TurnInput.heard). Null when there is nothing worth sending. */
export function heardForRequest(transcripts: readonly string[]): string | null {
  const said = transcripts.map((t) => heardAs(t).asFigures).filter(Boolean).join(" ").slice(0, 600);
  return said && (/\d/.test(said) || (said.match(NUMBER_WORDS)?.length ?? 0) >= 2) ? said : null;
}

/** The first event on the channel: the Operator speaks first, so the person knows the line is live. *//** The first event on the channel: the Operator speaks first, so the person knows the line is live. */
export function liveGreet(hello: string): Record<string, unknown> {
  const words = (hello || "").replace(/\s+/g, " ").trim().slice(0, 200).replace(/"/g, "'");
  return { type: "response.create", response: { instructions: `The line has just connected. Say exactly these words, warmly, and nothing before or after them — then stop and listen: "${words || "Hi. What do you need?"}"` } };
}

/** What `jobflex` answers the voice with: the words to say, and whether they end in a question only a yes answers. */
export function liveToolOutput(reply: string | null): { say: string; then?: string; waits?: "yes" | "pin" } | { error: string } {
  if (reply === null || !reply.trim()) return { error: "JobFlex did not answer — the request did not go through. Tell them, and ask them to say it again." };
  const say = reply.replace(/\s+/g, " ").trim().slice(0, 1200);
  const pin = /\bPIN\b/.test(say);
  const yes = !pin && /(Say yes to do it, or no\.|Tap Do it to go ahead, or Cancel\.|Reply YES to do it, or NO\.)\s*$/i.test(say);
  if (pin) return { say, then: "They type their PIN on the screen and tap Do it. Do not ask for it aloud.", waits: "pin" };
  if (yes) return { say, then: "Wait for their yes or no.", waits: "yes" };
  return { say };
}

/**
 * The voice's turn after `jobflex` answered: the answer in its own words, all of it. The voice model, left to itself,
 * shortened a read-back to "Go ahead, say yes or no" twice in the practice conversations of 2026-11-22 — the change
 * the person was saying yes to was never said. A turn told its exact words (as the first hello is) says them.
 */
export function liveSay(output: { say: string; waits?: "yes" | "pin" } | { error: string }): Record<string, unknown> {
  if ("error" in output) return { type: "response.create", response: { instructions: "JobFlex did not answer — the request did not go through. Tell them so in one short sentence, and ask them to say it again." } };
  const words = output.say.replace(/"/g, "'");
  const after = output.waits === "yes" ? " Then stop and wait for their yes or no." : output.waits === "pin" ? " Then stop: they type the PIN on the screen." : " Then stop and listen.";
  // "Only these words": a practice run had the voice add "How does that sound? Would you like to confirm or adjust
  // anything?" after a plain answer, and replace an answer it found surprising with words of its own.
  return { type: "response.create", response: { instructions: `JobFlex has answered. Say this to them now, in a warm natural voice — all of it, every name, number, day, time and amount as written, nothing left out and nothing added: "${words}" Only these words: no question, comment or offer of your own after them — and say them even if they are not what you expected (it is JobFlex's answer; they will say no if it is wrong).${after}` } };
}

/** News from the app for the voice to tell: a build that landed, a Do it tapped on the screen. */
export function liveNews(text: string): Array<Record<string, unknown>> {
  const words = text.replace(/\s+/g, " ").trim().slice(0, 1200);
  return [
    { type: "conversation.item.create", item: { type: "message", role: "system", content: [{ type: "input_text", text: `JOBFLEX: ${words}` }] } },
    { type: "response.create", response: { instructions: `News from the app, just now: "${words.replace(/"/g, "'")}" Tell them in one or two short sentences — every name, number and amount as written.` } },
  ];
}

/** A tool's result back to the model; the caller asks for the next turn (it may have to wait for one in progress). */
export const liveToolResult = (callId: string, output: unknown): Record<string, unknown> => ({ type: "conversation.item.create", item: { type: "function_call_output", call_id: callId, output: JSON.stringify(output) } });

/** What the page does with one event from the "oai-events" channel. */
export type LiveEvent =
  | { kind: "tool"; name: string; callId: string; args: Record<string, unknown> }
  | { kind: "heard"; text: string; final: boolean; itemId: string }
  | { kind: "turn-over"; itemId: string }
  | { kind: "said"; text: string; final: boolean }
  | { kind: "user-speaking"; on: boolean }
  | { kind: "voice"; on: boolean }
  | { kind: "response"; on: boolean }
  | { kind: "error"; message: string; code: string }
  | null;

const SAID_DELTA = new Set(["response.output_audio_transcript.delta", "response.audio_transcript.delta"]);
const SAID_DONE = new Set(["response.output_audio_transcript.done", "response.audio_transcript.done"]);

export function readLiveEvent(raw: unknown): LiveEvent {
  let ev: Record<string, unknown>;
  if (typeof raw === "string") {
    try {
      ev = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return null;
    }
  } else if (raw && typeof raw === "object") ev = raw as Record<string, unknown>;
  else return null;
  const t = typeof ev.type === "string" ? ev.type : "";
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  if (t === "response.function_call_arguments.done" && typeof ev.name === "string") {
    let args: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(str(ev.arguments) || "{}") as unknown;
      if (parsed && typeof parsed === "object") args = parsed as Record<string, unknown>;
    } catch {
      args = {};
    }
    return { kind: "tool", name: ev.name, callId: str(ev.call_id), args };
  }
  if (t === "input_audio_buffer.committed") return { kind: "turn-over", itemId: str(ev.item_id) };
  if (t === "conversation.item.input_audio_transcription.delta") return str(ev.delta) ? { kind: "heard", text: str(ev.delta), final: false, itemId: str(ev.item_id) } : null;
  if (t === "conversation.item.input_audio_transcription.completed") return { kind: "heard", text: str(ev.transcript).trim(), final: true, itemId: str(ev.item_id) };
  // Could not be written down: the turn is answered without its note.
  if (t === "conversation.item.input_audio_transcription.failed") return { kind: "heard", text: "", final: true, itemId: str(ev.item_id) };
  if (SAID_DELTA.has(t)) return str(ev.delta) ? { kind: "said", text: str(ev.delta), final: false } : null;
  if (SAID_DONE.has(t)) return { kind: "said", text: str(ev.transcript).trim(), final: true };
  if (t === "input_audio_buffer.speech_started") return { kind: "user-speaking", on: true };
  if (t === "input_audio_buffer.speech_stopped") return { kind: "user-speaking", on: false };
  if (t === "output_audio_buffer.started") return { kind: "voice", on: true };
  if (t === "output_audio_buffer.stopped" || t === "output_audio_buffer.cleared") return { kind: "voice", on: false };
  if (t === "response.created") return { kind: "response", on: true };
  if (t === "response.done") return { kind: "response", on: false };
  if (t === "error") {
    const e = (ev.error ?? {}) as { message?: unknown; code?: unknown };
    return { kind: "error", message: str(e.message) || "The live line hit an error.", code: str(e.code) };
  }
  return null;
}

/** Where the browser posts its offer — OpenAI's public endpoint, never a proxy base (as the desk's test call). */
export const liveCallsUrl = (api: LiveApi, model: string): string => (api === "beta" ? `https://api.openai.com/v1/realtime?model=${encodeURIComponent(model)}` : "https://api.openai.com/v1/realtime/calls");

/** What the route answers the page with. */
export type LiveStart =
  | { ok: true; key: string; callsUrl: string; model: string; hello: string; maxSeconds: number; idleSeconds: number; listen: Record<LiveMode, Record<string, unknown>> | null }
  | { ok: false; error: string; fallback: boolean };
