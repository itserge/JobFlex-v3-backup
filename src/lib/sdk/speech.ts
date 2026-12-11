import "server-only";
// THE SPEAKING VOICE, ON THE SERVER (owner, 2026-12-09: "OpenAI move first" — gpt-4o-mini-tts stops on 2027-01-06).
// One way in for everything that talks: the AI Operator (api/assistant/speak), Deck Studio (api/deck/voice/speak)
// and the AI desk's greeting preview (actions/aiDesk). The rules — which ways, in what order, for whom; the WAV header;
// whether it was read as written — are ./speechShared (pure). Here:
//
//   makeSpeech     the whole sound of one text: each way in turn until one gives sound. The realtime model's sound
//                  is WAV (24 kHz PCM — its documented output), the chat model's and the old voice's mp3.
//   streamSpeech   the same, as it is made (the Operator's GET): the realtime model's sound is sent as it comes, under
//                  a WAV header; a way that fails before its first sound falls through to makeSpeech's whole file.
//   the switch     SyncState `platform:ai-voice` (Admin → AI models), read once in 30 s.
//
// What came back written is compared with what was asked (readAsWritten); a voice that said something else is logged
// — "[speech] off-script" — so its first real days show whether the new way can be trusted with figures and names.
import WebSocket from "ws";
import { refuseInDemo } from "@/lib/demoLock";
import { db } from "@/lib/db";
import { getOpenAI } from "@/lib/sdk/openai";
import {
  AS_WRITTEN_MIN,
  CHAT_SPEECH_MODEL,
  OLD_SPEECH_MODEL,
  PCM_RATE,
  REALTIME_SPEECH_MODEL,
  SPEECH_MODEL,
  STREAM_WAV_BYTES,
  VOICE_SWITCH_DEFAULT,
  VOICE_SWITCH_KEY,
  cleanVoiceSwitch,
  pcmSeconds,
  readAsWritten,
  readExactly,
  speechWays,
  wavHeader,
  type SpeechWay,
  type VoiceSwitch,
} from "@/lib/sdk/speechShared";

export type SpeechAsk = { text: string; voice: string; how: string; admin: boolean };
export type Speech = { audio: Uint8Array; type: "audio/wav" | "audio/mpeg"; way: SpeechWay; model: string; ms: number; said: string | null; asWritten: number | null };

/** The first sound must come this soon; the whole of a few sentences this soon. */
const FIRST_SOUND_MS = 6_000;
const WHOLE_MS = 20_000;

// ── the switch ──

let seen: { value: VoiceSwitch; at: number } | null = null;
const SWITCH_TTL_MS = 30_000;

export async function readVoiceSwitch(fresh = false): Promise<VoiceSwitch> {
  if (!fresh && seen && Date.now() - seen.at < SWITCH_TTL_MS) return seen.value;
  if (!process.env.DATABASE_URL && !process.env.POSTGRES_URL) return VOICE_SWITCH_DEFAULT;
  try {
    const row = await db.syncState.findUnique({ where: { key: VOICE_SWITCH_KEY }, select: { cursor: true } });
    const value = row ? cleanVoiceSwitch(JSON.parse(row.cursor)) : VOICE_SWITCH_DEFAULT;
    seen = { value, at: Date.now() };
    return value;
  } catch (err) {
    console.warn(`[speech] could not read the voice switch: ${err instanceof Error ? err.message.slice(0, 160) : String(err)}`);
    return seen?.value ?? VOICE_SWITCH_DEFAULT;
  }
}

export async function saveVoiceSwitch(next: VoiceSwitch): Promise<VoiceSwitch> {
  const value = cleanVoiceSwitch(next);
  const cursor = JSON.stringify(value);
  await db.syncState.upsert({ where: { key: VOICE_SWITCH_KEY }, create: { key: VOICE_SWITCH_KEY, cursor }, update: { cursor } });
  seen = { value, at: Date.now() };
  return value;
}

/** The ways for this person now, in order. */
export async function waysFor(admin: boolean, now = new Date()): Promise<SpeechWay[]> {
  return speechWays(await readVoiceSwitch(), { admin }, now);
}

// ── the realtime model (the named replacement) ──

/** OpenAI's realtime address for this server — the stand's stand-in when OPENAI_BASE_URL points at one. */
function realtimeUrl(): string {
  const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  return `${base.replace(/^http/, "ws")}/realtime?model=${encodeURIComponent(REALTIME_SPEECH_MODEL)}`;
}

const AUDIO_DELTA = new Set(["response.output_audio.delta", "response.audio.delta"]);
const SAID_DELTA = new Set(["response.output_audio_transcript.delta", "response.audio_transcript.delta"]);

type Live = { onSound: (pcm: Buffer) => void; done: Promise<{ said: string; bytes: number }>; stop: () => void };

/** One text spoken by the realtime model: its sound handed on as it comes (`onSound`), what it said written down. */
function realtimeSpeak(ask: SpeechAsk, onSound: (pcm: Buffer) => void): Live {
  let ws: WebSocket | null = null;
  let stop = () => {};
  const done = new Promise<{ said: string; bytes: number }>((resolve, reject) => {
    const key = process.env.OPENAI_API_KEY;
    if (!key) return reject(new Error("no OpenAI key"));
    let said = "";
    let bytes = 0;
    let settled = false;
    const finish = (err: Error | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(firstTimer);
      clearTimeout(wholeTimer);
      try {
        ws?.close(1000);
      } catch {
        /* already closed */
      }
      if (err) reject(err);
      else resolve({ said, bytes });
    };
    stop = () => finish(new Error("stopped"));
    const firstTimer = setTimeout(() => (bytes ? null : finish(new Error("no sound in time"))), FIRST_SOUND_MS);
    const wholeTimer = setTimeout(() => finish(new Error("took too long")), WHOLE_MS);
    ws = new WebSocket(realtimeUrl(), { headers: { Authorization: `Bearer ${key}` } });
    const send = (o: unknown) => ws?.send(JSON.stringify(o));
    let started = false;
    const start = () => {
      if (started) return;
      started = true;
      send({
        type: "session.update",
        session: { type: "realtime", output_modalities: ["audio"], instructions: readExactly(ask.how), audio: { output: { format: { type: "audio/pcm", rate: PCM_RATE }, voice: ask.voice } } },
      });
      send({ type: "conversation.item.create", item: { type: "message", role: "user", content: [{ type: "input_text", text: ask.text }] } });
      send({ type: "response.create", response: { output_modalities: ["audio"] } });
    };
    ws.on("message", (raw) => {
      let ev: { type?: string; delta?: string; error?: { message?: string; code?: string }; response?: { status?: string; status_details?: { error?: { message?: string } } } };
      try {
        ev = JSON.parse(String(raw));
      } catch {
        return;
      }
      const t = ev.type ?? "";
      if (t === "session.created") start();
      else if (AUDIO_DELTA.has(t) && ev.delta) {
        const pcm = Buffer.from(ev.delta, "base64");
        bytes += pcm.length;
        onSound(pcm);
      } else if (SAID_DELTA.has(t) && ev.delta) said += ev.delta;
      else if (t === "error") finish(new Error(`refused: ${ev.error?.code ?? ""} ${ev.error?.message ?? ""}`.trim().slice(0, 200)));
      else if (t === "response.done") {
        const st = ev.response?.status;
        if (st && st !== "completed") finish(new Error(`response ${st}: ${ev.response?.status_details?.error?.message ?? ""}`.slice(0, 200)));
        else finish(bytes ? null : new Error("no sound came back"));
      }
    });
    // (a server that does not announce its session first: begin once the line is open)
    ws.on("open", () => setTimeout(start, 400));
    ws.on("error", (e) => finish(new Error(`connection: ${e.message.slice(0, 160)}`)));
    ws.on("close", (code) => finish(bytes ? null : new Error(`closed ${code} before any sound`)));
  });
  return { onSound, done, stop: () => stop() };
}

// ── the chat model, and the old voice ──

async function chatSpeak(ask: SpeechAsk): Promise<{ audio: Uint8Array; said: string | null }> {
  // (the SDK's types name the older voices only; the API takes marin and cedar too — its reference, 2026-12-09)
  const res = (await getOpenAI().chat.completions.create({
    model: CHAT_SPEECH_MODEL,
    modalities: ["text", "audio"],
    audio: { voice: ask.voice, format: "mp3" },
    messages: [
      { role: "system", content: readExactly(ask.how) },
      { role: "user", content: ask.text },
    ],
  } as unknown as Parameters<ReturnType<typeof getOpenAI>["chat"]["completions"]["create"]>[0])) as unknown as { choices?: Array<{ message?: { audio?: { data?: string; transcript?: string } } }> };
  const a = res.choices?.[0]?.message?.audio;
  if (!a?.data) throw new Error("no sound came back");
  return { audio: new Uint8Array(Buffer.from(a.data, "base64")), said: a.transcript ?? null };
}

async function oldSpeak(ask: SpeechAsk): Promise<Uint8Array> {
  const res = await getOpenAI().audio.speech.create({ model: OLD_SPEECH_MODEL, voice: ask.voice, input: ask.text, response_format: "mp3", instructions: ask.how });
  const audio = new Uint8Array(await res.arrayBuffer());
  if (!audio.length) throw new Error("no sound came back");
  return audio;
}

// ── one text, whole ──

function report(way: SpeechWay, ask: SpeechAsk, ms: number, said: string | null): number | null {
  const score = said === null ? null : readAsWritten(ask.text, said);
  console.info(`[speech] ${way} ${SPEECH_MODEL[way]} ${ms} ms${score === null ? "" : ` · as written ${score.toFixed(2)}`}`);
  if (score !== null && score < AS_WRITTEN_MIN) console.warn(`[speech] off-script on ${SPEECH_MODEL[way]}: ${Math.round(score * 100)}% of the words said (${ask.text.length} chars asked)`);
  return score;
}

async function oneWay(way: SpeechWay, ask: SpeechAsk): Promise<Speech> {
  const t0 = Date.now();
  if (way === "realtime") {
    const parts: Buffer[] = [];
    const live = realtimeSpeak(ask, (pcm) => parts.push(pcm));
    const { said, bytes } = await live.done;
    const pcm = Buffer.concat(parts);
    const audio = new Uint8Array(Buffer.concat([Buffer.from(wavHeader(bytes)), pcm]));
    const ms = Date.now() - t0;
    return { audio, type: "audio/wav", way, model: REALTIME_SPEECH_MODEL, ms, said, asWritten: report(way, ask, ms, said) };
  }
  if (way === "chat") {
    const r = await chatSpeak(ask);
    const ms = Date.now() - t0;
    return { audio: r.audio, type: "audio/mpeg", way, model: CHAT_SPEECH_MODEL, ms, said: r.said, asWritten: report(way, ask, ms, r.said) };
  }
  const audio = await oldSpeak(ask);
  const ms = Date.now() - t0;
  report(way, ask, ms, null);
  return { audio, type: "audio/mpeg", way, model: OLD_SPEECH_MODEL, ms, said: null, asWritten: null };
}

/** The whole sound of one text: each way in turn until one gives it. Throws when none does (the page then reads it
 *  in the browser's own voice). `ways`: only these, in this order (the admin page's "hear the new voice"). */
export async function makeSpeech(ask: SpeechAsk, opts: { ways?: SpeechWay[]; now?: Date } = {}): Promise<Speech> {
  // A guest of the demo company (lib/demoLock) spends nothing: no voice is made.
  await refuseInDemo();
  const ways = opts.ways ?? (await waysFor(ask.admin, opts.now));
  let last: unknown = null;
  for (const way of ways) {
    try {
      return await oneWay(way, ask);
    } catch (err) {
      last = err;
      console.warn(`[speech] ${way} ${SPEECH_MODEL[way]} failed: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`);
    }
  }
  throw last instanceof Error ? last : new Error("no voice could be made");
}

// ── one text, as it is made ──

/** The sound as it comes (the Operator's GET — the page's one audio element starts after the first moments). The
 *  realtime model streams under a WAV header; the old voice streams its mp3 as before; anything else, or a way that
 *  fails before its first sound, is the next way's whole file. */
export async function streamSpeech(ask: SpeechAsk, now = new Date()): Promise<{ body: ReadableStream<Uint8Array> | Uint8Array; type: "audio/wav" | "audio/mpeg"; way: SpeechWay }> {
  await refuseInDemo();
  const ways = await waysFor(ask.admin, now);
  const first = ways[0];
  if (first === "realtime") {
    const t0 = Date.now();
    let push: ((pcm: Buffer) => void) | null = null;
    const early: Buffer[] = [];
    let firstSound: () => void = () => {};
    const heard = new Promise<void>((r) => (firstSound = r));
    const live = realtimeSpeak(ask, (pcm) => {
      if (push) push(pcm);
      else {
        early.push(pcm);
        firstSound();
      }
    });
    const outcome = await Promise.race([heard.then(() => "sound" as const), live.done.then(() => "sound" as const, () => "failed" as const)]);
    if (outcome === "sound" && early.length) {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(wavHeader(STREAM_WAV_BYTES));
          for (const pcm of early) controller.enqueue(new Uint8Array(pcm));
          push = (pcm) => {
            try {
              controller.enqueue(new Uint8Array(pcm));
            } catch {
              /* the page went away */
            }
          };
          live.done.then(
            ({ said, bytes }) => {
              report("realtime", ask, Date.now() - t0, said);
              console.info(`[speech] streamed ${pcmSeconds(bytes).toFixed(1)} s`);
              controller.close();
            },
            (err) => {
              console.warn(`[speech] realtime stream broke: ${err instanceof Error ? err.message.slice(0, 160) : String(err)}`);
              controller.close();
            },
          );
        },
        cancel() {
          live.stop();
        },
      });
      return { body, type: "audio/wav", way: "realtime" };
    }
    live.stop();
    await live.done.catch((err) => console.warn(`[speech] realtime failed: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`));
    const rest = await makeSpeech(ask, { ways: ways.slice(1) });
    return { body: rest.audio, type: rest.type, way: rest.way };
  }
  if (first === "old") {
    try {
      const res = await getOpenAI().audio.speech.create({ model: OLD_SPEECH_MODEL, voice: ask.voice, input: ask.text, response_format: "mp3", instructions: ask.how });
      if (res.body) return { body: res.body as ReadableStream<Uint8Array>, type: "audio/mpeg", way: "old" };
    } catch (err) {
      console.warn(`[speech] old voice failed: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`);
    }
    const rest = await makeSpeech(ask, { ways: ways.slice(1) });
    return { body: rest.audio, type: rest.type, way: rest.way };
  }
  const whole = await makeSpeech(ask, { ways });
  return { body: whole.audio, type: whole.type, way: whole.way };
}
