// POST /api/assistant/live — A KEY FOR ONE LIVE CONVERSATION WITH THE OPERATOR (2026-11-22). Owner, after his first
// real calls to the AI desk: "can you make ai operator speak like that as well?"
//
// The page opens a realtime voice line to OpenAI itself (WebRTC, as the desk's "Test it here" does —
// actions/aiDesk startDeskTest) with a key made here for this one conversation: the Operator's live instructions, the
// company's voice, and one tool that hands each request back to the page — which asks the same engine every other
// way of asking uses (/api/assistant/turn). The company key never reaches the browser; the key made here opens only
// a session with these instructions and lapses in ten minutes if it is not used.
//
// Who: whoever's live conversations run on the voice line (lib/assistant/speed operatorLiveVoice — platform admins
// on the new engine while it is tested, unless they switched it off). Anyone else is answered `fallback`, and the
// page talks the way it did before. {ended: seconds} is the page saying the conversation is over: its minutes are
// noted. It carries its own auth — the middleware does not match /api.
import { modelOnTheDay } from "@/lib/sdk/openaiModels";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { actorForSession, refusal } from "@/lib/assistant/actor";
import { readDeskSettings } from "@/lib/aiDesk/numbers";
import { VOICES } from "@/lib/aiDesk/shared";
import { DEFAULT_LIVE_MODEL, LIVE_IDLE_SECONDS, LIVE_MAX_SECONDS, liveCallsUrl, liveHello, liveInstructions, liveListen, liveSession, type LiveApi, type LiveStart } from "@/lib/assistant/liveCall";
import { readPrefs } from "@/lib/assistant/prefs";
import { operatorKeywords, operatorLiveVoice } from "@/lib/assistant/speed";
import { HOUR, rateLimitShared } from "@/lib/rateLimit";
import { isOpenAIEnabled } from "@/lib/sdk/openai";
import { notePaidCall } from "@/lib/trialMeter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const openAIBase = () => (process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1").replace(/\/+$/, "");
const liveApi = (): LiveApi => (process.env.REALTIME_API === "beta" ? "beta" : "ga");
/** Its own variable first, then the desk's (the same one the voice server reads on Fly). */
// (from 2027-01-20 the model OpenAI names in its place: gpt-realtime-mini → gpt-realtime-2.1-mini, lib/sdk/openaiModels)
const liveModel = () => modelOnTheDay(process.env.OPERATOR_VOICE_MODEL?.trim() || process.env.VOICE_MODEL?.trim() || DEFAULT_LIVE_MODEL, new Date());

/** A page of this site asked (as api/assistant/turn). */
function sameSite(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

const no = (error: string, status: number, fallback = true) => NextResponse.json({ ok: false, error, fallback } satisfies LiveStart, { status });

export async function POST(req: Request) {
  if (!sameSite(req)) return no("Not allowed from there.", 403, false);
  const raw = (await req.json().catch(() => null)) as { ended?: unknown } | null;
  let actor: Awaited<ReturnType<typeof actorForSession>>;
  try {
    actor = await actorForSession();
  } catch {
    return no("Not signed in.", 403, false);
  }
  const organizationId = actor.organizationId;

  // The conversation is over: its minutes, for the cost page and the log.
  if (raw && typeof raw.ended === "number" && Number.isFinite(raw.ended)) {
    const seconds = Math.max(0, Math.min(LIVE_MAX_SECONDS + 60, Math.round(raw.ended)));
    if (seconds > 0) {
      console.info(`[assistant] live voice · ${seconds} s`);
      void notePaidCall("openai", "realtime-minute", { units: Math.max(1, Math.ceil(seconds / 60)), orgId: organizationId }).catch(() => null);
    }
    return NextResponse.json({ ok: true });
  }

  if (!isOpenAIEnabled()) return no("The live voice needs the AI set up on this server.", 503);
  const [closed, live, limit, prefs, desk, words] = await Promise.all([
    refusal(actor, "today", false).catch(() => "Not signed in."),
    operatorLiveVoice(organizationId, actor.userId),
    rateLimitShared(`assistant-live:${organizationId}`, 40, HOUR),
    readPrefs(organizationId, actor.userId).catch(() => null),
    readDeskSettings(organizationId).catch(() => null),
    operatorKeywords(organizationId, actor.userId).catch(() => [] as string[]),
  ]);
  if (closed) return no(closed, 403, false);
  if (!live) return no("The live voice is not on for you.", 403);
  if (!limit.ok) return no("Too many live conversations for one hour.", 429);

  const lang = prefs?.lang ?? "en-US";
  const voice = desk?.voice && (VOICES as readonly string[]).includes(desk.voice) ? desk.voice : "marin";
  const api = liveApi();
  const model = liveModel();
  const instructions = liveInstructions({ userName: actor.userName, orgName: actor.orgName, lang, now: new Date(), timezone: actor.timezone, words });
  const sessionFor = (plain: boolean) => liveSession({ instructions, voice, model, api, lang, plain });
  let plainly = false;
  const mint = (plain: boolean) => {
    const session = sessionFor(plain);
    plainly = plain;
    return fetch(`${openAIBase()}/realtime/${api === "beta" ? "sessions" : "client_secrets"}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json", "OpenAI-Safety-Identifier": createHash("sha256").update(organizationId).digest("hex").slice(0, 40) },
      body: JSON.stringify(api === "beta" ? session : { expires_after: { anchor: "created_at", seconds: 600 }, session }),
    });
  };
  try {
    let res = await mint(false);
    if (!res.ok && res.status === 400) {
      // An API that will not take the way of listening or the language: asked again the plainest way — the
      // conversation still happens (as the desk's test call does).
      console.warn("[assistant] the live voice's session was refused, asking again plainly:", (await res.text()).slice(0, 300));
      res = await mint(true);
    }
    if (!res.ok) {
      console.error("[assistant] live voice key refused", res.status, (await res.text()).slice(0, 300));
      return no("The live voice could not be set up right now.", 502);
    }
    const j = (await res.json()) as { value?: string; client_secret?: { value?: string } };
    const key = j.value ?? j.client_secret?.value;
    if (!key) return no("The live voice could not be set up right now.", 502);
    return NextResponse.json({ ok: true, key, callsUrl: liveCallsUrl(api, model), model, hello: liveHello(actor.userName), maxSeconds: LIVE_MAX_SECONDS, idleSeconds: LIVE_IDLE_SECONDS, listen: plainly ? null : liveListen(sessionFor(false), api) } satisfies LiveStart, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error(`[assistant] live voice failed: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`);
    return no("The live voice could not be reached right now.", 502);
  }
}
