import "server-only";
// THE OPERATOR'S LIVE EARS — THE PASS (2026-12-08). The owner, after his phone's own numbers ("it is very slow not
// instant": a request left 2.4–3.6 s after his last word, 1.0–1.9 s of that the write-down), picked "Live listening,
// OpenAI" on a one-click question — not the live voice line back on this screen, not a new vendor.
//
// On the Operator's phone board the microphone is streamed to OpenAI's live transcription model WHILE the person
// speaks (components/v3/deck-voice/live-ears): the words come back as they are said, and when the page's own meter
// hears the pause it only has to say "that was the turn" (a commit) to have them final — no upload and no write-down
// after the last word. JobFlex never carries that audio: api/assistant/hear checks who is asking and hands the page
// a short-lived key made with the company's key (which never reaches the page) for a session that can ONLY
// transcribe. Every piece is still recorded as before, so when the live words are late or cannot be had the piece is
// written down the way it always was (api/assistant/transcribe) — a turn is never lost to the new ears.
//
// As OpenAI's pages stood on 2026-12-07 (re-read them before changing this): POST /v1/realtime/client_secrets with
// session.type "transcription"; the model `gpt-live-transcribe` takes NO turn detection (the page ends the turn),
// `languages` (a list) instead of `language`, `keywords` (one line each, no angle brackets); the audio is mono
// 16-bit PCM at 24 kHz. A session OpenAI will not take as asked is asked for again the plainest way.
// ASSISTANT_HEAR=off switches the live ears off (the route answers 404 and the page listens the way it did);
// ASSISTANT_HEAR_MODEL names another model; ASSISTANT_HEAR_URL another place to connect (it follows OPENAI_BASE_URL
// by itself, as the key does).

/** What the page sends: 16-bit PCM, little-endian, mono, 24 kHz — the only rate the Realtime API takes. */
export const HEAR_SAMPLE_RATE = 24000;
export const DEFAULT_HEAR_MODEL = "gpt-live-transcribe";
/** A key the page can open sessions with for ten minutes (one tap after another reuses it). */
export const HEAR_KEY_SECONDS = 600;
const KEYWORDS_MAX = 100;
const KEYWORD_CHARS = 50;

export type HearConfig = { key: string; model: string; base: string; socket: string };

/** On wherever the AI is set up, unless ASSISTANT_HEAR=off; null otherwise (the page listens the way it did). */
export function hearConfig(env: Record<string, string | undefined> = process.env): HearConfig | null {
  const key = env.OPENAI_API_KEY?.trim();
  if (env.ASSISTANT_HEAR?.trim() === "off" || !key) return null;
  const base = (env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1").replace(/\/+$/, "");
  return {
    key,
    model: env.ASSISTANT_HEAR_MODEL?.trim() || DEFAULT_HEAR_MODEL,
    base,
    // (where the key was made is where the page connects — wss://api.openai.com/v1/realtime?intent=transcription —
    //  so a local stand's pretend service is never left for the real one)
    socket: env.ASSISTANT_HEAR_URL?.trim() || `${base.replace(/^http/, "ws")}/realtime?intent=transcription`,
  };
}

/** The company's own words as the live model takes them: each once (case aside), one line, no angle brackets,
 *  2–50 characters, a hundred at most, in order. */
export function hearKeywords(words: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const w of words) {
    const t = w.replace(/[<>\r\n]+/g, " ").replace(/\s+/g, " ").trim();
    if (t.length < 2 || t.length > KEYWORD_CHARS || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
    if (out.length >= KEYWORDS_MAX) break;
  }
  return out;
}

/** The session the key is good for: transcription only, the turn ended by the page. `plain` is the least OpenAI can
 *  be asked for — the model alone — for when it will not take the rest. */
export function hearSession(cfg: Pick<HearConfig, "model">, language: string, keywords: readonly string[], plain: boolean): Record<string, unknown> {
  if (plain) return { type: "transcription", audio: { input: { transcription: { model: cfg.model } } } };
  return {
    type: "transcription",
    audio: {
      input: {
        format: { type: "audio/pcm", rate: HEAR_SAMPLE_RATE },
        transcription: { model: cfg.model, languages: [language], ...(keywords.length ? { keywords: [...keywords] } : {}) },
      },
    },
  };
}

/** A key for the page, made with the company's key: `{ key }`, or how OpenAI refused. Asked the plain way once when
 *  the session as asked is not taken (400). */
export async function mintHear(cfg: HearConfig, language: string, keywords: readonly string[], safetyId: string): Promise<{ key: string; plain: boolean } | { refused: number }> {
  const ask = (plain: boolean) =>
    fetch(`${cfg.base}/realtime/client_secrets`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.key}`, "Content-Type": "application/json", "OpenAI-Safety-Identifier": safetyId },
      body: JSON.stringify({ expires_after: { anchor: "created_at", seconds: HEAR_KEY_SECONDS }, session: hearSession(cfg, language, keywords, plain) }),
      signal: AbortSignal.timeout(6000),
    });
  try {
    let plain = false;
    let res = await ask(false);
    if (!res.ok && res.status === 400) {
      console.warn("[assistant] the live ears' session was refused, asking again plainly:", (await res.text()).slice(0, 300));
      plain = true;
      res = await ask(true);
    }
    if (!res.ok) {
      console.error("[assistant] live ears key refused", res.status, (await res.text()).slice(0, 300));
      return { refused: res.status };
    }
    const j = (await res.json()) as { value?: unknown; client_secret?: { value?: unknown } };
    const key = typeof j.value === "string" ? j.value : typeof j.client_secret?.value === "string" ? j.client_secret.value : "";
    return key ? { key, plain } : { refused: 502 };
  } catch (err) {
    console.error(`[assistant] live ears key could not be had: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`);
    return { refused: 504 };
  }
}
