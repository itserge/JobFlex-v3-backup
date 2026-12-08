// VIDEO ESTIMATOR — WHAT WAS SAID, AND WHAT WAS ONLY "HEARD" (2026-11-21). Pure: no network, no model.
//
// The rules the transcribe route (app/api/estimator/video/transcribe) holds a chunk of speech to, out of the route
// so they can be checked on their own:
//
//   · THE WORDS IT EXPECTS. The speech model is biased toward a vocabulary by a short prompt. It used to know a
//     fence and a deck ("cedar, pressure treated"); the walkthroughs are kitchens, paint, trim and reframing as
//     often (owner, 2026-11-21: "any job … remodeling, replacement, rebuilding, painting, millwork"), and a model
//     that has never been told "LVP" writes "LBP".
//   · WHAT IS NOT SPEECH. Whisper answers silence, music and room tone with confident nonsense — and, most often,
//     with the prompt said back. A segment it was not sure anyone spoke, decoded with very low confidence, looping,
//     or sharing five words in a row with the prompt, is dropped.
//   · WHICH MODEL. whisper-1 is the one that returns the time of every sentence, and the reader ties a sentence to
//     the still it was said over. OpenAI shuts it down on 2027-02-26; its replacement, gpt-transcribe, returns the
//     words only. So: OPENAI_TRANSCRIBE_MODEL first when one is set, then whisper-1, then gpt-transcribe — the
//     next is asked when a model answers "no such model", so the day whisper-1 goes the estimator keeps its ears
//     with no deploy. Words that came without times are spread over their chunk sentence by sentence, by length.

export const SPEECH_MODEL_TIMED = "whisper-1";
export const SPEECH_MODEL_NEXT = "gpt-transcribe";

/** Biases the decoder toward the vocabulary it will hear. It is NOT a transcript of anything — the model treats
 *  it as style, not content. Kept well under Whisper's 224-token limit. */
export const SPEECH_DECODER_PROMPT =
  "Contractor walking a jobsite and describing the work. Measurements in feet and inches: 128 feet, 6 foot, 12 by 14, 36 inch, 2 by 4, 5/4 deck board. " +
  "Kitchen and bath remodel, demo, drywall, primer and paint, baseboard, crown molding, casing, millwork, cabinets, countertop, backsplash, range hood, vanity, tile, LVP flooring, subfloor, joists, studs, framing, sheathing, shingles, siding, gutters, cedar, pressure treated.";

/** Whisper's own decoder treats this as a failed decode; the API hands us the ratio but applies no threshold of
 *  its own. A looped hallucination ("5 by 4, 5 by 4, 5 by 4, …") compresses far better than speech does. */
export const MAX_COMPRESSION_RATIO = 2.4;

/** Lower-case, punctuation-free word list — the shape both the echo guard and its n-grams are built from. */
function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function ngrams(list: string[], n: number): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i + n <= list.length; i++) out.add(list.slice(i, i + n).join(" "));
  return out;
}

/** The prompt's own 5-word runs. Built once. */
const PROMPT_GRAMS = ngrams(words(SPEECH_DECODER_PROMPT), 5);

/**
 * ON SILENCE, WHISPER SAYS THE PROMPT BACK.
 *
 * Given a clip with music or room tone and no speech, it returns the biasing prompt almost verbatim — an
 * eight-second ad came back as "Measurements in feet and inches, e.g. 112 feet, 6 foot, 2 by 4, 5 by 4, 5 by 4, …",
 * which then reached the reader as something the contractor had said. `no_speech_prob` did not catch it: the model
 * was confident, it was simply confidently wrong.
 *
 * The test is a shared FIVE-word run with the prompt. An echo reproduces the prompt's own phrasing; real speech
 * about a jobsite shares its vocabulary ("feet", "cedar", "crown molding") but not five consecutive words of it,
 * which is why this is a 5-gram test and not a word-overlap score — the latter throws away the genuine "128 feet,
 * 6 foot cedar, pressure treated posts" along with the fake.
 */
export function isPromptEcho(text: string): boolean {
  const grams = ngrams(words(text), 5);
  for (const g of grams) if (PROMPT_GRAMS.has(g)) return true;
  return false;
}

export type TimedSegment = { start: number; end: number; text: string; no_speech_prob?: number; avg_logprob?: number; compression_ratio?: number };

/** A segment somebody really said: the model was fairly sure of the speech and of the words, it does not loop,
 *  and it is not the prompt said back. */
export function isSpeech(s: TimedSegment): boolean {
  if (!s.text || !s.text.trim()) return false;
  if (typeof s.no_speech_prob === "number" && s.no_speech_prob >= 0.6) return false;
  if (typeof s.avg_logprob === "number" && s.avg_logprob <= -1.2) return false;
  if (typeof s.compression_ratio === "number" && s.compression_ratio >= MAX_COMPRESSION_RATIO) return false;
  return !isPromptEcho(s.text);
}

/** The models to ask, the first first: the one the environment names, the one with times, the one that stays. */
export function speechModels(configured: string | undefined | null): string[] {
  const out: string[] = [];
  for (const m of [configured?.trim(), SPEECH_MODEL_TIMED, SPEECH_MODEL_NEXT]) if (m && !out.includes(m)) out.push(m);
  return out;
}

/** Whisper is the family that returns each sentence with its time. */
export function returnsTimes(model: string): boolean {
  return /^whisper/i.test(model);
}

/** "No such model" — retired, renamed, or not on this key: the next model is asked. */
export function isModelGone(err: unknown): boolean {
  const e = err as { status?: number; code?: string | null; message?: string; error?: { code?: string | null } };
  const code = `${e?.code ?? ""} ${e?.error?.code ?? ""}`.toLowerCase();
  const message = (e?.message ?? "").toLowerCase();
  if (e?.status === 404) return true;
  if (/model_not_found|deprecat/.test(code)) return true;
  if ((e?.status === 400 || e?.status === 403 || e?.status === 410) && /model/.test(message) && /(not exist|not found|deprecat|retired|no longer|does not have access|unsupported)/.test(message)) return true;
  return false;
}

/** How long a 16 kHz, 16-bit, mono WAV of this many bytes plays. */
export function wavSeconds(bytes: number): number {
  return Math.max(0, (bytes - 44) / 32_000);
}

/**
 * WORDS THAT CAME WITHOUT TIMES, given times: cut into sentences and spread over the chunk by length — a sentence
 * a third of the way through the words is put a third of the way through the sound. Near enough for the reader to
 * tie a sentence to the stills around it; the page never shows these times as exact.
 */
export function spreadSentences(text: string, offset: number, seconds: number): Array<{ start: number; end: number; text: string }> {
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const parts = clean.split(/(?<=[.!?…。！？])\s+/u).map((p) => p.trim()).filter(Boolean);
  const total = parts.reduce((n, p) => n + p.length, 0) || 1;
  const span = Math.max(0, seconds);
  let before = 0;
  return parts.map((p) => {
    const start = offset + (span * before) / total;
    before += p.length;
    return { start, end: offset + (span * before) / total, text: p };
  });
}

/**
 * WHERE TO CUT THE SOUND FOR THE SPEECH MODEL: sample indexes, in order. The clip is cut into the fewest pieces of
 * at most `maxS` seconds, as even as they come, and each cut is moved (up to `searchS` either way) to the quietest
 * quarter-second near it — a pause between sentences — so no word is split in two. One piece needs no cut.
 */
export function speechCuts(mono: ArrayLike<number>, rate: number, maxS = 110, searchS = 8): number[] {
  const total = mono.length;
  const max = Math.floor(maxS * rate);
  if (!(rate > 0) || max <= 0 || total <= max) return [];
  const pieces = Math.ceil(total / max);
  const win = Math.max(1, Math.round(0.25 * rate));
  const hop = Math.max(1, Math.round(0.05 * rate));
  const cuts: number[] = [];
  let at = 0;
  for (let i = 1; i < pieces; i++) {
    const left = pieces - i + 1; // pieces still to make, this one included
    const target = at + (total - at) / left;
    const room = Math.min(searchS * rate, at + max - target);
    // Never so early that the pieces after this one could not fit, never past this piece's own limit.
    const lo = Math.max(at + rate, target - room, total - (left - 1) * max);
    const hi = Math.min(target + room, at + max);
    let best = Math.round(Math.min(Math.max(target, lo), hi));
    let quietest = Infinity;
    for (let s = Math.ceil(lo); s + win <= hi; s += hop) {
      let e = 0;
      for (let k = s; k < s + win; k += 4) e += mono[k] * mono[k];
      if (e < quietest) {
        quietest = e;
        best = s + (win >> 1);
      }
    }
    cuts.push(best);
    at = best;
  }
  return cuts;
}
