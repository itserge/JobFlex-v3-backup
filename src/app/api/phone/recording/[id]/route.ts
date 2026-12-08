import { requireOrg, roleMayOpen } from "@/lib/orgContext";
import { pageLockedResponse } from "@/lib/customPageAccess";
import { db } from "@/lib/db";
import { twilioSettings } from "@/lib/sdk/twilio";
import { byteRange, RECORDING_MAX_BYTES, twilioRecording } from "@/lib/aiDesk/recording";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ONE CALL'S RECORDING, FOR THE CALLS PAGE (owner, 2026-11-22: opening a call put up Twilio's own "Sign in" box —
// lib/aiDesk/recording). The reader's session is checked every time and the call must be their company's; JobFlex
// then fetches the recording from Twilio with the account's access and answers with the audio (whole, or the byte
// range a player asks for). Twilio's address and credentials never reach the browser.
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return text("Not found", 404);
  let organizationId: string;
  try {
    const me = await requireOrg();
    if (!roleMayOpen(me.role, "/dashboard/phone")) return text("Not found", 404);
    organizationId = me.organizationId;
  } catch {
    return text("Not found", 404);
  }
  const planLock = await pageLockedResponse(organizationId, "phone");
  if (planLock) return planLock;
  const call = await db.aiPhoneCall.findFirst({ where: { id, organizationId }, select: { recordingUrl: true } });
  if (!call?.recordingUrl) return text("Not found", 404);
  const twilio = await twilioSettings();
  if (!twilio) return text("Recordings can't be reached right now.", 503);
  const rec = twilioRecording(call.recordingUrl, twilio.accountSid);
  if (!rec) return text("Not found", 404);
  // A stand's stand-in for Twilio (never on the live site): the same path on another host.
  const origin = (process.env.NODE_ENV !== "production" && process.env.TWILIO_API_BASE?.trim().replace(/\/$/, "")) || rec.origin;
  let bytes: Uint8Array;
  try {
    const res = await fetch(`${origin}${rec.path}`, {
      headers: { Authorization: `Basic ${Buffer.from(`${twilio.accountSid}:${twilio.authToken}`).toString("base64")}` },
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
    if (res.status === 404) return text("Not found", 404);
    if (!res.ok) {
      console.warn(`[phone/recording] Twilio answered ${res.status} for ${rec.sid}`);
      return text("Recordings can't be reached right now.", 502);
    }
    if (Number(res.headers.get("content-length") ?? 0) > RECORDING_MAX_BYTES) return text("That recording is too long to play here.", 502);
    bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength > RECORDING_MAX_BYTES) return text("That recording is too long to play here.", 502);
  } catch (err) {
    console.warn("[phone/recording] could not fetch the recording:", err instanceof Error ? err.message : err);
    return text("Recordings can't be reached right now.", 502);
  }
  const base = {
    "Content-Type": "audio/mpeg",
    "Accept-Ranges": "bytes",
    "Content-Disposition": 'inline; filename="call-recording.mp3"',
    // A recording never changes; kept in this reader's own browser only.
    "Cache-Control": "private, max-age=3600",
    "X-Content-Type-Options": "nosniff",
  };
  const range = byteRange(req.headers.get("range"), bytes.byteLength);
  if (range === "unsatisfiable") return new Response(null, { status: 416, headers: { ...base, "Content-Range": `bytes */${bytes.byteLength}` } });
  if (range) {
    const part = bytes.slice(range.start, range.end + 1);
    return new Response(part, { status: 206, headers: { ...base, "Content-Length": String(part.byteLength), "Content-Range": `bytes ${range.start}-${range.end}/${bytes.byteLength}` } });
  }
  return new Response(bytes, { status: 200, headers: { ...base, "Content-Length": String(bytes.byteLength) } });
}

function text(body: string, status: number): Response {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
