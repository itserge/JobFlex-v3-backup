import "server-only";
// BUSINESS ADVISOR · WRITING DOWN WHAT WAS SAID (2026-11-23, stage 6; the rules are ./voice). The second and last
// place the Advisor calls a model: a speech model is given one recording and asked for its words. The recording is
// held in memory for the length of the call and then gone — this file writes nothing anywhere, and neither does its
// caller. It is given no record, no name and no text: only the sound. The caller (api/advisor/transcribe) has
// already asked the lock (./access) and the meter (./meterServer); this function reports what the calls cost.
//
// The models are the ones the AI Operator's route settled on in production (api/assistant/transcribe):
// gpt-4o-mini-transcribe, and Whisper when that one is refused for this key or writes English in another alphabet.
// Stage 21 (the founder's choice): the Advisor understands Spanish as well as English, so the first try is told no
// language and writes what was said as it was said; only a reply in another alphabet is tried again, told English.
import { toFile } from "openai";
import { getOpenAI, isOpenAIEnabled } from "@/lib/sdk/openai";
import { unitCents } from "@/lib/paidApiCosts";
import { OTHER_SCRIPT, cleanHeard } from "./voice";

const MODEL = "gpt-4o-mini-transcribe";
const FALLBACK_MODEL = "whisper-1";

export type HeardResult = { ok: true; text: string; model: string; cents: number } | { ok: false; error: "off" | "failed"; cents: number };

/** What one transcription of this many seconds costs, in cents (the list price JobFlex's own meter uses). */
export const hearCents = (seconds: number): number => Math.round(unitCents("openai", "transcribe-minute", seconds / 60) * 100) / 100;

export async function hearOwner(audio: Blob, seconds: number): Promise<HeardResult> {
  if (!isOpenAIEnabled()) return { ok: false, error: "off", cents: 0 };
  let cents = 0;
  try {
    const type = audio.type || "audio/webm";
    const ext = /ogg/.test(type) ? "ogg" : /mp4|m4a|aac/.test(type) ? "m4a" : /wav/.test(type) ? "wav" : "webm";
    const file = await toFile(Buffer.from(await audio.arrayBuffer()), `advisor.${ext}`, { type });
    const ask = async (model: string, language?: "en") => {
      const res = await getOpenAI().audio.transcriptions.create({ file, model, ...(language ? { language } : {}) });
      cents += hearCents(seconds);
      return (res.text ?? "").trim();
    };
    const refused = (err: unknown) => {
      const status = (err as { status?: unknown })?.status;
      return status === 400 || status === 403 || status === 404;
    };
    let model = MODEL;
    let text: string;
    try {
      text = await ask(model);
    } catch (err) {
      if (!refused(err)) throw err;
      model = FALLBACK_MODEL;
      text = await ask(model);
    }
    // Written in another alphabet (English or Spanish heard through an accent can do that): Whisper, told English, keeps to it.
    if (OTHER_SCRIPT.test(text)) {
      const again = await ask(FALLBACK_MODEL, "en").catch(() => "");
      if (again && !OTHER_SCRIPT.test(again)) {
        text = again;
        model = FALLBACK_MODEL;
      }
    }
    return { ok: true, text: cleanHeard(text), model, cents };
  } catch (err) {
    console.warn(`[advisor] transcription failed: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`);
    return { ok: false, error: "failed", cents };
  }
}
