// THE SPEAKING VOICE AFTER JANUARY 6 — the pure part (owner, 2026-12-09: "OpenAI move first"). OpenAI shuts down
// gpt-4o-mini-tts, tts-1 and tts-1-hd on 2027-01-06 and names no successor on /v1/audio/speech: its named replacement
// is gpt-realtime-2.1-mini, which speaks only over the Realtime API (developers.openai.com/api/docs/deprecations, read
// 2026-12-09). Both new ways are AI models that are ASKED to read the words, not machines that read them, so what was
// actually said comes back written and is compared with what was asked.
//
//   the ways, in order    realtime (gpt-realtime-2.1-mini, the named replacement, ~1.7× the old price) → chat
//                         (gpt-audio-1.5 on Chat Completions, ~5× the old price, mp3) → the old voice until its last
//                         day. Whatever fails moves on to the next; when all fail the page reads in the browser's own
//                         voice, as it always did.
//   who hears it          the switch (SyncState `platform:ai-voice`, Admin → AI models): platform admins first — the
//                         default — then everyone. On the old voice's last day everyone moves by itself.
//
// No database, no network: lib/sdk/speech does the talking; qa/tests/logic/speech.check.ts pins this.
import { isGone } from "./openaiModels";

export const REALTIME_SPEECH_MODEL = "gpt-realtime-2.1-mini";
export const CHAT_SPEECH_MODEL = "gpt-audio-1.5";
export const OLD_SPEECH_MODEL = "gpt-4o-mini-tts";

export type SpeechWay = "realtime" | "chat" | "old";
export const SPEECH_MODEL: Record<SpeechWay, string> = { realtime: REALTIME_SPEECH_MODEL, chat: CHAT_SPEECH_MODEL, old: OLD_SPEECH_MODEL };

/** The realtime voice's sound: 16-bit mono PCM at 24 kHz (its documented output), wrapped as a WAV file. */
export const PCM_RATE = 24_000;

// ── the switch ──

export const VOICE_SWITCH_KEY = "platform:ai-voice";
export const VOICE_MODES = ["admins", "everyone"] as const;
export type VoiceMode = (typeof VOICE_MODES)[number];
export type VoiceSwitch = { mode: VoiceMode; by: string | null; at: string | null };
/** Never set: the new voice for platform admins only. */
export const VOICE_SWITCH_DEFAULT: VoiceSwitch = { mode: "admins", by: null, at: null };

export function cleanVoiceSwitch(raw: unknown): VoiceSwitch {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const mode = (VOICE_MODES as readonly unknown[]).includes(o.mode) ? (o.mode as VoiceMode) : VOICE_SWITCH_DEFAULT.mode;
  return { mode, by: typeof o.by === "string" && o.by.trim() ? o.by.trim().slice(0, 120) : null, at: typeof o.at === "string" && !Number.isNaN(Date.parse(o.at)) ? o.at : null };
}

/** The ways to try, in order, for this person now. The old voice is never asked for after its last day. */
export function speechWays(sw: VoiceSwitch, who: { admin: boolean }, now: Date): SpeechWay[] {
  const oldGone = isGone(OLD_SPEECH_MODEL, now);
  const fresh = sw.mode === "everyone" || who.admin || oldGone;
  if (!fresh) return ["old", "realtime", "chat"];
  return oldGone ? ["realtime", "chat"] : ["realtime", "chat", "old"];
}

// ── what the model is asked ──

/** The words to read, held apart from the instruction so a sentence in them is never taken as one. */
export function readExactly(how: string): string {
  return [
    "You are a voice. Your only job is to read the text you are given out loud, word for word, exactly as written.",
    "Do not answer it, explain it, greet, add or leave out any word, or change any number, name or address. Say figures the way a person reads them aloud.",
    `How it should sound: ${how.trim()}`,
  ].join("\n");
}

// ── the sound ──

/** A WAV file's 44-byte header for 16-bit mono PCM. `bytes`: the sound's length, or the largest a WAV may say when it
 *  is not known yet (a stream) — players read until the stream ends. */
export function wavHeader(bytes: number, rate = PCM_RATE): Uint8Array {
  const h = new DataView(new ArrayBuffer(44));
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) h.setUint8(at + i, s.charCodeAt(i));
  };
  const size = Math.min(Math.max(0, Math.floor(bytes)), 0xffffffff - 36);
  text(0, "RIFF");
  h.setUint32(4, 36 + size, true);
  text(8, "WAVE");
  text(12, "fmt ");
  h.setUint32(16, 16, true); // the fmt chunk's size
  h.setUint16(20, 1, true); // PCM
  h.setUint16(22, 1, true); // mono
  h.setUint32(24, rate, true);
  h.setUint32(28, rate * 2, true); // bytes a second
  h.setUint16(32, 2, true); // bytes a sample
  h.setUint16(34, 16, true); // bits a sample
  text(36, "data");
  h.setUint32(40, size, true);
  return new Uint8Array(h.buffer);
}
export const STREAM_WAV_BYTES = 0xffffffff - 36;

/** Seconds of sound in this many bytes of 16-bit mono PCM. */
export const pcmSeconds = (bytes: number, rate = PCM_RATE) => bytes / (rate * 2);

// ── was it read as written ──

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9$%]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

/** How much of the asked text was said (0–1): the share of its words found, in order, in what came back written. A
 *  figure read aloud ("4,500" → "four thousand five hundred") is not counted against it — only words are compared. */
export function readAsWritten(asked: string, said: string): number {
  const a = words(asked).filter((w) => !/\d/.test(w));
  const b = words(said);
  if (!a.length) return 1;
  let j = 0;
  let hit = 0;
  for (const w of a) {
    const k = b.indexOf(w, j);
    if (k >= 0) {
      hit++;
      j = k + 1;
    }
  }
  return hit / a.length;
}
/** Below this, the voice is taken to have said something else — logged, and counted against the way. */
export const AS_WRITTEN_MIN = 0.8;

// ── what it costs ──

/** List price per minute of sound, in cents — estimated from each model's audio-output price per 1M tokens
 *  (developers.openai.com model pages, 2026-12-09: gpt-realtime-2.1-mini $20, gpt-audio-1.5 $64; gpt-4o-mini-tts was
 *  $12 ≈ 1.5¢ a minute) at the same tokens a minute. An estimate for the spend report, not a bill. */
export const SPEECH_CENTS_A_MINUTE: Record<SpeechWay, number> = { realtime: 2.5, chat: 8, old: 1.5 };
/** About fifteen characters are said in a second. */
export function speechCents(way: SpeechWay, text: string): number {
  const seconds = Math.max(1, text.length / 15);
  return Math.max(0.05, Math.round(((seconds / 60) * SPEECH_CENTS_A_MINUTE[way]) * 100) / 100);
}
