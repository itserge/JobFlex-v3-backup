// BUSINESS ADVISOR · TALKING INSTEAD OF TYPING (2026-11-23, stage 6; the prompt's "voice as a capability, not a
// blocker", section 69.2 "audio interaction states", 69.6 "voice error handling", VOICE-03). Pure: no browser, no
// model, no database.
//
// The rules a recording follows:
//   · ONE TAP STARTS IT, AND IT SAYS SO. Recording is never silent or in the background: it shows a clock, a Stop and
//     a Cancel, it ends by itself at two minutes, when the page goes to the background, when the person leaves the
//     page, and when another JobFlex voice tool takes the microphone (lib/micOwner).
//   · THE RECORDING IS NOT KEPT. It goes to the transcription and is thrown away; nothing here stores sound.
//   · WHAT WAS HEARD IS SHOWN FIRST. The words land in the same box a person types in, to be read and fixed, and go
//     nowhere until they press Send — so a mis-heard word costs nothing and a retry can never write anything twice.
//   · TYPING ALWAYS WORKS. A blocked microphone, a browser that cannot record, a lost connection, the day's limit:
//     each says what happened in plain words and leaves the box to type in.

import { TEXT_MAX } from "./understand";

/** The longest one recording runs. Longer stories are told in parts. */
export const TAKE_MAX_SECONDS = 120;
/** Two minutes of speech is well under this in every format a browser records; more is not a recording of that. */
export const TAKE_MAX_BYTES = 4 * 1024 * 1024;
/** Shorter than this is a slip of the thumb, not speech. */
export const TAKE_MIN_MS = 700;
/** Speech needs little: this keeps two minutes small enough to send from a phone on a jobsite. */
export const TAKE_BITS_PER_SECOND = 32_000;
/** The formats to record in, best first; a browser takes the first it knows (Safari: mp4). */
export const MIME_ORDER = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"] as const;

/**
 * Where the microphone is:
 *   idle        nothing is happening; the mic can be tapped
 *   asking      the browser is asking the person to allow the microphone
 *   recording   sound is being recorded, and the screen says so
 *   processing  the recording is being turned into text
 *   heard       the text is in the box, waiting to be read and sent
 *   failed      the recording could not be turned into text; it is still held, to try again or discard
 *   blocked     the person or the browser refused the microphone
 *   unsupported this browser cannot record at all
 */
export type MicState = "idle" | "asking" | "recording" | "processing" | "heard" | "failed" | "blocked" | "unsupported";

/** Why a recording ended. */
export type StopWhy = "tap" | "limit" | "hidden" | "taken";

export const MIC_WORDS = {
  idle: "Tap the microphone and tell me about your business. Or type it below — both work the same.",
  asking: "Your browser is asking to use the microphone. Choose Allow.",
  recording: "Recording. Speak normally; press Stop when you are done.",
  processing: "Turning your words into text…",
  heard: "Here is what I heard. Fix anything that is wrong, then press Send.",
  heardAtLimit: "I stopped at 2 minutes. Here is what I heard — fix anything, press Send, then tell me the rest.",
  heardHidden: "I stopped recording when the page went to the background. Here is what I heard — fix anything, then press Send.",
  heardTaken: "I stopped recording because another JobFlex voice tool took the microphone. Here is what I heard so far.",
  nothing: "I could not hear any words in that. Try again a little closer to the phone, or type it below.",
  tooShort: "That was too short to hear. Tap the microphone, speak, then press Stop — or type it below.",
  failed: "I could not turn that into text just now. Your recording is still here: try again, or discard it and type.",
  blocked: "The microphone is blocked for this page, so type it below — that works the same. To allow it: tap the lock (or “aA”) beside the address, set Microphone to Allow, and reload the page.",
  noMic: "No microphone was found on this device. Type it below — that works the same.",
  startFailed: "The microphone could not be started. Check that no other app is using it and tap again — or type it below, that works the same.",
  unsupported: "This browser cannot record sound here. Type it below — that works the same.",
  kept: "Your recording is turned into text and then thrown away. It is never kept.",
  tooLong: "That recording is too long. Tell it in parts of up to 2 minutes.",
  empty: "Nothing was recorded.",
} as const;

/** "Another JobFlex voice tool is using the microphone…" */
export const micTaken = (who: string): string => `${who} is using the microphone. Stop it there, then tap the microphone here again.`;

/** What a browser's refusal means: `blocked` (the person or a policy said no), `noMic` (no device), or `failed`. */
export function micRefusal(errorName: unknown): "blocked" | "noMic" | "failed" {
  const name = typeof errorName === "string" ? errorName : "";
  if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") return "blocked";
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") return "noMic";
  return "failed";
}

/** "0:07", "1:59", "2:00" */
export function clock(seconds: number): string {
  const s = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** What a speech model writes for a room with nobody talking in it. Never something the owner said. */
const MADE_UP = /^(thank you( (so much|very much))?( for watching)?|thanks( for watching)?|you|bye|okay|hmm+|uh+|um+|please subscribe|subtitles by .*|\.+|♪+)[.!?\s]*$/i;

/** The words as they go into the box: one line of spaces, nothing a quiet room produces, no longer than a message. */
export function cleanHeard(text: unknown): string {
  if (typeof text !== "string") return "";
  const t = text.replace(/\s+/g, " ").trim();
  if (!t || MADE_UP.test(t)) return "";
  return t.slice(0, TEXT_MAX);
}

/** What is already in the box, and then what was heard. Nothing typed is lost to a recording. */
export function joinWords(typed: string, heard: string): string {
  const a = typed.trim();
  const b = heard.trim();
  if (!a) return b.slice(0, TEXT_MAX);
  if (!b) return a.slice(0, TEXT_MAX);
  return `${a} ${b}`.slice(0, TEXT_MAX);
}

/**
 * The seconds a recording is priced at. The page says how long it ran, but a page can say anything: the size of the
 * file gives the least it can have been (no browser records speech above 128 kbit/s), and the limit gives the most.
 * With nothing usable from the page, it is priced as a full recording — the limit may stop a little early, never late.
 */
export function billedSeconds(bytes: number, reported: unknown): number {
  const fromSize = Number.isFinite(bytes) && bytes > 0 ? bytes / 16_000 : 0;
  const said = typeof reported === "number" && Number.isFinite(reported) && reported > 0 ? reported : typeof reported === "string" && /^\d+(\.\d+)?$/.test(reported.trim()) ? Number(reported) : 0;
  if (!said) return TAKE_MAX_SECONDS;
  return Math.min(TAKE_MAX_SECONDS, Math.max(1, Math.ceil(Math.max(said, fromSize))));
}

/** Letters that are not the Latin alphabet: English heard through an accent and written in another script. */
export const OTHER_SCRIPT = /[Ѐ-ӿ֐-ۿऀ-෿぀-ヿ一-鿿가-힯]/;
