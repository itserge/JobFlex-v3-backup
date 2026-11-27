// BUSINESS ADVISOR · A RECORDING, TURNED INTO TEXT (2026-11-23, stage 6). The page records the owner talking
// (components/v3/advisor/use-advisor-mic) and posts the sound here; what comes back is its words, for the owner to
// read and fix in the same box they type in. A route handler, not a server action, because the sound is a file
// upload. It carries its own gate — the middleware does not match /api.
//
// In order: the lock (lib/advisor/access canUseAdvisor — the same rule as the page, the menu and every action; the
// AI Operator's own switch opens nothing here), the role, the day's spending limit, the size. Then one recording
// goes to the speech model, its price is added to the day, and the words go back. NOTHING IS WRITTEN: not the sound,
// not the words. The words become the owner's message only when they press Send (actions/advisor tellAdvisor).
import { NextResponse } from "next/server";
import { isLimitedRole, requireOrg } from "@/lib/orgContext";
import { HOUR, rateLimitShared } from "@/lib/rateLimit";
import { canUseAdvisor } from "@/lib/advisor/access";
import { hearOwner } from "@/lib/advisor/hearServer";
import { LIMIT_REACHED_VOICE } from "@/lib/advisor/meter";
import { addSpend, readMeter } from "@/lib/advisor/meterServer";
import { PILOT_FIRST } from "@/lib/advisor/pilot";
import { readPilot } from "@/lib/advisor/pilotServer";
import { AI_OFF } from "@/lib/advisor/understandServer";
import { MIC_WORDS, TAKE_MAX_BYTES, billedSeconds } from "@/lib/advisor/voice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const no = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function POST(req: Request) {
  let org: string;
  try {
    const ctx = await requireOrg();
    // The same answer for "off", "not a tester", "not this company" and "not signed in": nobody learns it exists.
    if (!(await canUseAdvisor(ctx.user, ctx.organizationId))) return no("Not found.", 404);
    if (isLimitedRole(ctx.role)) return no("The Business Advisor is for the owner and managers.", 403);
    // Stage 20: nothing is heard before the pilot terms are accepted.
    if (!(await readPilot(ctx.organizationId, ctx.user.id))) return no(PILOT_FIRST, 403);
    org = ctx.organizationId;
  } catch {
    return no("Not found.", 404);
  }
  const meter = await readMeter(new Date(), org);
  if (!meter.open) return no(LIMIT_REACHED_VOICE, 429);
  const limit = await rateLimitShared(`advisor-hear:${org}`, 60, HOUR);
  if (!limit.ok) return no("That is a lot of recordings for one hour. Type it instead, or try again later.", 429);
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return no(MIC_WORDS.empty, 400);
  }
  const audio = form.get("audio");
  if (!(audio instanceof Blob) || audio.size === 0) return no(MIC_WORDS.empty, 400);
  if (audio.size > TAKE_MAX_BYTES) return no(MIC_WORDS.tooLong, 413);
  const heard = await hearOwner(audio, billedSeconds(audio.size, form.get("seconds")));
  if (heard.cents > 0) await addSpend(heard.cents, new Date(), org).catch(() => {});
  if (!heard.ok) return heard.error === "off" ? no(AI_OFF, 503) : no(MIC_WORDS.failed, 502);
  console.info(`[advisor] heard ${audio.size} bytes · ${heard.model} · ${heard.text ? `${heard.text.length} chars` : "nothing"}`);
  return NextResponse.json({ text: heard.text });
}
