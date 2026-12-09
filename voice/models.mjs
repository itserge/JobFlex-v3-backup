// WHICH OPENAI MODEL ANSWERS THE PHONE (owner, 2026-12-09: "OpenAI move first"). OpenAI shuts gpt-realtime-mini down on
// 2027-01-20 and names gpt-realtime-2.1-mini as its replacement (developers.openai.com/api/docs/deprecations). This
// server's own OpenAI key could not call the replacement on 2026-11-22 nor on 2026-12-09 ("not found" for the model):
// access is given in the OpenAI dashboard, by the owner.
//
// The move is NOT made the moment the key may call it: other developers report gpt-realtime-2.1-mini dropping its tool
// calls in phone flows that worked on gpt-realtime-mini (community.openai.com, Dec 2026 — anecdotes, not OpenAI's word),
// and this desk books visits and takes messages through its tools. So:
//
//   every ten minutes the server asks OpenAI — free, GET /v1/models/<id> — whether its key may call the new model, and
//   /health says so ("ready to try") — nothing else changes;
//   the move is made by setting VOICE_MODEL to the new model on Fly, after practice calls on it (voice/test/drill.mjs);
//   on the old model's last day the new one answers whatever was set — the old one is gone.
//
// VOICE_MODEL (set on Fly to gpt-realtime-mini) is the model in use; VOICE_MODEL_NEXT overrides the replacement.

export const OLD_VOICE_MODEL = process.env.VOICE_MODEL || "gpt-realtime-mini";
export const NEXT_VOICE_MODEL = process.env.VOICE_MODEL_NEXT || "gpt-realtime-2.1-mini";
/** The day OpenAI stops the model before (its deprecations page, read 2026-12-09). */
export const OLD_LAST_DAY = "2027-01-20";
export const ASK_EVERY_MS = 10 * 60_000;

/** Past the model before's last day (from its first moment, UTC). */
export const pastLastDay = (now, day = OLD_LAST_DAY) => now.getTime() >= Date.parse(`${day}T00:00:00Z`);

/**
 * The model for the next call: the one set (VOICE_MODEL), until its last day — then the replacement. `access`: what
 * OpenAI last said about the replacement ("yes", "no", "unknown") — reported, never acted on by itself (see above).
 */
export function pickVoiceModel({ access, now, oldModel = OLD_VOICE_MODEL, nextModel = NEXT_VOICE_MODEL, lastDay = OLD_LAST_DAY }) {
  if (oldModel === nextModel) return { model: nextModel, why: "set" };
  if (pastLastDay(now, lastDay)) return { model: nextModel, why: "old-gone" };
  return { model: oldModel, why: access === "yes" ? "ready-to-try" : access === "no" ? "no-access" : "not-asked" };
}

/** Ask OpenAI whether this key may call `model`: "yes", "no" (404 / 403), or "unknown". Free — no tokens. */
export async function askAccess(model, { key = process.env.OPENAI_API_KEY || "", fetchImpl = globalThis.fetch, base = "https://api.openai.com/v1", timeoutMs = 8000 } = {}) {
  if (!key) return "unknown";
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(`${base}/models/${encodeURIComponent(model)}`, { headers: { Authorization: `Bearer ${key}` }, signal: ctl.signal });
    if (r.ok) return "yes";
    return r.status === 404 || r.status === 403 ? "no" : "unknown";
  } catch {
    return "unknown";
  } finally {
    clearTimeout(t);
  }
}

/** The watch: asks now, then every ten minutes; `current()` is the model for the next call, `state()` for /health. */
export function createModelWatch({ ask = askAccess, now = () => new Date(), log = () => {}, every = ASK_EVERY_MS, oldModel = OLD_VOICE_MODEL, nextModel = NEXT_VOICE_MODEL } = {}) {
  let access = "unknown";
  let askedAt = null;
  let timer = null;
  let picked = pickVoiceModel({ access, now: now(), oldModel, nextModel });
  const refresh = async () => {
    const got = await ask(nextModel);
    // (an unknown answer keeps the last one it had: a blip at OpenAI never changes what is said)
    if (got !== "unknown" && got !== access) {
      log(`voice model: this key ${got === "yes" ? "may now call" : "may not call"} ${nextModel}${got === "yes" ? " — ready to try" : ""}`);
      access = got;
    }
    askedAt = now().toISOString();
    const next = pickVoiceModel({ access, now: now(), oldModel, nextModel });
    if (next.model !== picked.model) log(`voice model: ${picked.model} → ${next.model} (${next.why})`);
    picked = next;
    return picked;
  };
  return {
    refresh,
    start() {
      void refresh();
      timer = setInterval(() => void refresh(), every);
      timer.unref?.();
    },
    stop() {
      if (timer) clearInterval(timer);
    },
    current() {
      // (the day can pass between two asks)
      picked = pickVoiceModel({ access, now: now(), oldModel, nextModel });
      return picked.model;
    },
    state() {
      const p = pickVoiceModel({ access, now: now(), oldModel, nextModel });
      return { model: p.model, why: p.why, next: nextModel, before: oldModel, access, askedAt, beforeEnds: OLD_LAST_DAY };
    },
  };
}
