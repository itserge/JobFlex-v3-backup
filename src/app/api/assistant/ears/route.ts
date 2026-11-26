// THE OPERATOR'S STREAMING EARS — THE PAGE ASKS FOR A PASS HERE (2026-11-16; lib/assistant/streamEars says what they
// are and why). Who is asking is checked as the other ears are (api/assistant/transcribe): signed in, the Operator
// open to them, the new engine (platform admins while it is tested), the hour's talking and the trial's allowance.
// Then a one-minute pass and where to connect; 404 when the streaming ears are off, and the page listens the way it
// did. It carries its own auth — the middleware does not match /api.
import { NextResponse } from "next/server";
import { actorForSession, refusal } from "@/lib/assistant/actor";
import { rateLimitShared, HOUR } from "@/lib/rateLimit";
import { takeTrialCap } from "@/lib/trialMeter";
import { operatorEngine, operatorKeywords } from "@/lib/assistant/speed";
import { earsConfig, keyterms, mintPass, streamUrl } from "@/lib/assistant/streamEars";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

const OFF = { error: "Streaming ears are off." };

export async function GET(req: Request) {
  const cfg = earsConfig();
  if (!cfg) return NextResponse.json(OFF, { status: 404 });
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
  // The new engine's ears; the engine before keeps the ones it has.
  if ((await operatorEngine(organizationId, userId)) !== "new") return NextResponse.json(OFF, { status: 404 });
  const limit = await rateLimitShared(`assistant-ears:${organizationId}`, 120, HOUR);
  if (!limit.ok) return NextResponse.json({ error: "Too much talking for one hour — type it instead." }, { status: 429 });
  const trial = await takeTrialCap(organizationId, "aiCalls");
  if (!trial.ok) return NextResponse.json({ error: "The trial's AI allowance is used up — type it instead." }, { status: 402 });
  // The language they speak to it in (the page sends the setting's first two letters), as the other ears are told.
  const said = new URL(req.url).searchParams.get("lang");
  const language = said && /^[a-z]{2}$/.test(said) ? said : "en";
  const [pass, words] = await Promise.all([mintPass(cfg), operatorKeywords(organizationId, userId)]);
  if (!pass) return NextResponse.json({ error: "The streaming ears couldn't start." }, { status: 502 });
  return NextResponse.json({ url: streamUrl(cfg, pass, language, keyterms(words)) }, { headers: { "Cache-Control": "no-store" } });
}
