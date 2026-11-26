import "server-only";
// THE OPERATOR'S STREAMING EARS — THE PASS (2026-11-16, the owner: "i want it to be instant"; the route OK'd with the
// AssemblyAI key). On the new engine, with ASSISTANT_EARS=assemblyai and an ASSEMBLYAI_API_KEY, the phone streams the
// microphone straight to AssemblyAI (Universal-3 Pro streaming) and gets the words back while they are said, so a
// request goes the moment they finish — not after a quiet spell, an upload and a write-down (api/assistant/transcribe).
// JobFlex never touches the audio: api/assistant/ears checks who is asking and hands the page a one-minute pass minted
// with the company's key (the key never reaches the page) and where to connect: 16 kHz PCM, the model, how long a
// pause ends a sentence (mode), the language, and the company's own words as keyterms (100 at most). Billing is by the
// time the connection is open, so the page closes it when the conversation ends. Off (no key, the switch unset) the
// route answers 404 and the page listens the way it did. ASSISTANT_EARS_TOKEN_URL / ASSISTANT_EARS_STREAM_URL point at
// the local stand's fake only.

/** What the page sends: 16-bit PCM, little-endian, mono, 16 kHz (the page resamples its microphone to it). */
export const EARS_SAMPLE_RATE = 16000;
/** AssemblyAI takes 100 keyterms at most on a streaming connection; a term is a short name, a street, a brand. */
const KEYTERMS_MAX = 100;
const KEYTERM_CHARS = 50;

export type EarsConfig = { key: string; model: string; mode: string; tokenBase: string; streamBase: string };

/** On when ASSISTANT_EARS=assemblyai and a key is set; null otherwise (the page listens the way it did). The model is
 *  Universal-3 Pro streaming unless ASSISTANT_EARS_MODEL names another; `balanced` waits up to 1.28 s of silence for a
 *  sentence that might go on (`min_latency` 0.64 s), less when the model hears it finished. */
export function earsConfig(env: Record<string, string | undefined> = process.env): EarsConfig | null {
  const key = env.ASSEMBLYAI_API_KEY?.trim();
  if (env.ASSISTANT_EARS?.trim() !== "assemblyai" || !key) return null;
  return {
    key,
    model: env.ASSISTANT_EARS_MODEL?.trim() || "universal-3-6-pro",
    mode: env.ASSISTANT_EARS_MODE?.trim() || "balanced",
    tokenBase: (env.ASSISTANT_EARS_TOKEN_URL?.trim() || "https://token.assemblyai.com").replace(/\/+$/, ""),
    streamBase: (env.ASSISTANT_EARS_STREAM_URL?.trim() || "wss://streaming.assemblyai.com").replace(/\/+$/, ""),
  };
}

/** The company's words as AssemblyAI takes them: each once (case aside), 2–50 characters, 100 at most, in order. */
export function keyterms(words: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const w of words) {
    const t = w.replace(/\s+/g, " ").trim();
    if (t.length < 2 || t.length > KEYTERM_CHARS || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
    if (out.length >= KEYTERMS_MAX) break;
  }
  return out;
}

/** Where the page connects: the pass, the audio's shape, the model, the mode, the language and the words. */
export function streamUrl(cfg: EarsConfig, pass: string, language: string, terms: readonly string[]): string {
  const q = new URLSearchParams({
    token: pass,
    sample_rate: String(EARS_SAMPLE_RATE),
    encoding: "pcm_s16le",
    speech_model: cfg.model,
    mode: cfg.mode,
    language_codes: JSON.stringify([language]),
  });
  if (terms.length) q.set("keyterms_prompt", JSON.stringify(terms));
  return `${cfg.streamBase}/v3/ws?${q.toString()}`;
}

/** A pass the page can open a connection with in the next minute (sessions up to 15 minutes), minted with the
 *  company's key; null when AssemblyAI says no or doesn't answer in five seconds (the page listens the way it did). */
export async function mintPass(cfg: EarsConfig): Promise<string | null> {
  try {
    const res = await fetch(`${cfg.tokenBase}/v1/token`, {
      method: "POST",
      headers: { authorization: cfg.key, "content-type": "application/json" },
      body: JSON.stringify({ product: "streaming", expires_in_seconds: 60, max_session_duration_seconds: 900 }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      console.warn(`[assistant] the streaming ears' pass was refused (${res.status})`);
      return null;
    }
    const body = (await res.json()) as { token?: unknown };
    return typeof body.token === "string" && body.token ? body.token : null;
  } catch (err) {
    console.warn(`[assistant] the streaming ears' pass could not be had: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}
