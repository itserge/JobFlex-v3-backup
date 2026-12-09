// A tool a call's brief brought (voice/call.mjs: anything but the desk's own). JobFlex's outreach calls bring theirs
// (lib/outreach/server outreachTool); the desk's call to a lead brings do_not_call (lib/aiDesk/leadCalls
// leadCallTool); a call about a lead SmartBook is scheduling — the desk calling them, or them calling the desk — also
// brings request_time and not_interested (lib/smartbook/phone smartBookTool). An ordinary desk call brings the desk's
// own list (lib/aiDesk/liveCall deskCallTools, 2026-11-21); of those the voice server runs all but check_time — the
// day and hour a caller asks for — which is answered here (lib/aiDesk/liveCall checkTime). call_back (2026-11-23,
// lib/aiDesk/callBack scheduleCallBack): the caller asked the desk to call them back at a time — on a call the desk
// answers and on its own call to a lead; the promise is written down and the every-minute sweep keeps it.
import { appBaseUrl } from "@/lib/appUrl";
import { clientCallTool } from "@/lib/aiDesk/clientCalls";
import { leadCallTool } from "@/lib/aiDesk/leadCalls";
import { checkTime } from "@/lib/aiDesk/liveCall";
import { scheduleCallBack } from "@/lib/aiDesk/callBack";
import { CALL_BACK } from "@/lib/aiDesk/callBackShared";
import { outreachTool } from "@/lib/outreach/server";
import { smartBookTool } from "@/lib/smartbook/phone";
import { noteCallAsk } from "@/lib/aiDesk/callAsks";
import { afterResponse } from "@/lib/server-events";
import { deskRequest, json, str } from "../route-helpers";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const r = await deskRequest(req);
  if (!r.ok) return r.res;
  const args = r.body.args && typeof r.body.args === "object" ? (r.body.args as Record<string, unknown>) : {};
  const name = str(r.body.name, 60);
  if (r.token.kind === "outreach") {
    const out = await outreachTool(r.token, name, args, (await appBaseUrl()).replace(/\/$/, ""));
    return json(out, out.ok ? 200 : 400);
  }
  if (!r.token.kind && name === "check_time") {
    const arg = (k: string, max: number) => str(args[k], max) || null;
    const t = await checkTime(r.token.organizationId, { service: arg("service", 200), day: arg("day", 80), time: arg("time", 40), part: arg("part", 20) });
    // The day and hour they asked for, and whether it was open — for the call's result card (lib/aiDesk/callAsks).
    const callSid = r.token.callSid;
    if (t.ok) afterResponse(() => noteCallAsk(callSid, t.open ? { offered: 1 } : { offered: t.nearest.length, notOpen: t.asked }));
    else if (t.none) afterResponse(() => noteCallAsk(callSid, { none: t.none, notOpen: t.asked ?? null }));
    // A day that could not be read is the desk's next question, not a failure of the call: it goes back as words.
    return json({ ok: true, output: t.ok ? { asked: t.asked, open: t.open, ...(t.time ? { time: t.time } : {}), ...(t.nearest.length ? { nearest: t.nearest } : {}), note: t.note, say: t.say } : { error: t.error } });
  }
  // A call to a client the team asked for: its only tool here is "do not call me again" (no booking, no call back).
  if (r.token.kind === "client") {
    const out = await clientCallTool(r.token, name, args);
    return json(out, out.ok ? 200 : out.error.startsWith("no such tool") ? 404 : 400);
  }
  if (name === CALL_BACK) {
    const out = await scheduleCallBack(r.token, args);
    return json(out, out.ok ? 200 : 400);
  }
  const out = r.token.kind === "lead" && name === "do_not_call" ? await leadCallTool(r.token, name, args) : await smartBookTool(r.token, name, args);
  return json(out, out.ok ? 200 : out.error.startsWith("no such tool") ? 404 : 400);
}
