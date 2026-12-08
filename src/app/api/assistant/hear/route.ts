// POST /api/assistant/hear — A KEY FOR THE OPERATOR'S LIVE EARS (2026-12-08; lib/assistant/liveEars says what they are
// and why). The page of the Operator's phone board asks here when its microphone comes on; it is handed a short-lived
// key for a session that can only transcribe, and where to connect. Who is asking is checked as the other ears are
// (api/assistant/transcribe, api/assistant/ears): signed in, the Operator open to them, the hour's talking, the
// trial's allowance — and, while the screen is tested, that the Operator's own screen is theirs (lib/assistant/open).
// Anything else answers 404 / 403 and the page listens the way it did. `{ended: seconds}` is the page saying how
// long it streamed: noted for the cost page. It carries its own auth — the middleware does not match /api.
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { actorForSession, refusal } from "@/lib/assistant/actor";
import { HEAR_KEY_SECONDS, HEAR_SAMPLE_RATE, hearConfig, hearKeywords, hearSession, mintHear } from "@/lib/assistant/liveEars";
import { operatorAppFor } from "@/lib/assistant/open";
import { operatorKeywords } from "@/lib/assistant/speed";
import { HOUR, rateLimitShared } from "@/lib/rateLimit";
import { notePaidCall, takeTrialCap } from "@/lib/trialMeter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

const OFF = { error: "Live listening is off." };
/** One microphone opening is never noted as longer than this (a tab left open cannot run the cost page up). */
const NOTE_MAX_SECONDS = 600;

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

export async function POST(req: Request) {
  if (!sameSite(req)) return NextResponse.json({ error: "Not allowed from there." }, { status: 403 });
  if (!hearConfig()) return NextResponse.json(OFF, { status: 404 });
  const raw = (await req.json().catch(() => null)) as { lang?: unknown; ended?: unknown; said?: unknown; rung?: unknown } | null;
  // The second model, asked for by a page the service refused the first on (lib/assistant/liveEars). Where there is
  // none the page is told so (409): it listens the way before, and does not ask again this visit.
  const rung = raw?.rung === 1 ? 1 : 0;
  const cfg = hearConfig(process.env, rung);
  if (!cfg) return NextResponse.json({ error: "No other model to listen with." }, { status: 409 });
  let organizationId: string;
  let userId: string;
  try {
    const actor = await actorForSession();
    const closed = await refusal(actor, "today", false);
    if (closed) return NextResponse.json({ error: closed }, { status: 403 });
    organizationId = actor.organizationId;
    userId = actor.userId;
  } catch {
    return NextResponse.json({ error: "Not signed in." }, { status: 403 });
  }
  // The Operator's own screen only (a platform admin's until the owner opens it).
  if (!(await operatorAppFor(userId))) return NextResponse.json(OFF, { status: 404 });

  // The microphone closed: how long it streamed, for the cost page.
  if (raw && typeof raw.ended === "number" && Number.isFinite(raw.ended)) {
    const seconds = Math.max(0, Math.min(NOTE_MAX_SECONDS, Math.round(raw.ended)));
    if (seconds > 0) void notePaidCall("openai", "live-transcribe-minute", { units: Math.ceil(seconds / 6) / 10, orgId: organizationId }).catch(() => null);
    return NextResponse.json({ ok: true });
  }

  // What the service said about itself on the page (an error's code, the message it was about, its sentence): for
  // the log, so a refusal on somebody's phone can be read. Nothing they said is in it.
  if (raw && raw.said && typeof raw.said === "object") {
    const told = await rateLimitShared(`assistant-live-ears-said:${organizationId}`, 30, HOUR);
    if (told.ok) {
      const s = raw.said as Record<string, unknown>;
      const str = (x: unknown, n: number) => (typeof x === "string" ? x.replace(/\s+/g, " ").slice(0, n) : null);
      const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? Math.round(x) : null);
      console.warn(`[assistant] live ears on a page: ${JSON.stringify({ err: str(s.err, 160), cfg: str(s.cfg, 160), seen: num(s.seen), auto: num(s.auto), early: s.early === true, msg: str(s.msg, 300) })}`);
    }
    return NextResponse.json({ ok: true });
  }

  // (its own count, beside the write-downs' — a key for each microphone opening at the most)
  const limit = await rateLimitShared(`assistant-live-ears:${organizationId}`, 240, HOUR);
  if (!limit.ok) return NextResponse.json({ error: "Too much talking for one hour — type it instead." }, { status: 429 });
  const trial = await takeTrialCap(organizationId, "aiCalls");
  if (!trial.ok) return NextResponse.json({ error: "The trial's AI allowance is used up — type it instead." }, { status: 402 });
  // The language they speak to it in (the page sends the setting's first two letters), as the other ears are told.
  const language = typeof raw?.lang === "string" && /^[a-z]{2}$/.test(raw.lang) ? raw.lang : "en";
  const words = await operatorKeywords(organizationId, userId).catch(() => [] as string[]);
  const keywords = hearKeywords(words);
  const made = await mintHear(cfg, language, keywords, createHash("sha256").update(organizationId).digest("hex").slice(0, 40));
  if ("refused" in made) {
    await trial.refund();
    return NextResponse.json({ error: "Live listening couldn't start." }, { status: 502 });
  }
  // (the key is good for more than one microphone opening: the page keeps it a little less long than it lives.
  //  `session` is the one the key was made for — the page says it when it connects, as OpenAI's guide asks; `plain`
  //  is the least it can be asked for, for when the service will not take the session as said.)
  if (made.plain) console.warn("[assistant] the live ears' key was made the plain way: the session as asked was refused");
  if (rung) console.warn(`[assistant] the live ears' key was made for the second model (${cfg.model}): the page was refused the first`);
  return NextResponse.json(
    { key: made.key, url: cfg.socket, rate: HEAR_SAMPLE_RATE, seconds: HEAR_KEY_SECONDS, rung, session: hearSession(cfg, language, keywords, made.plain), plain: made.plain ? null : hearSession(cfg, language, [], true) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
