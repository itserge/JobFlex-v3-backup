// How the desk's call to a client ended, by Twilio's word (no answer, busy, failed, completed) — told to whoever
// asked for the call (lib/aiDesk/clientCalls clientCallStatus).
import { NextResponse } from "next/server";
import { readTwilioForm } from "@/lib/sdk/twilioVoice";
import { clientCallStatus } from "@/lib/aiDesk/clientCalls";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const url = new URL(req.url);
  const params = await readTwilioForm(req, `/api/twilio/voice/client-call/status${url.search}`);
  if (!params) return NextResponse.json({ error: "Invalid signature" }, { status: 403 });
  await clientCallStatus(url.searchParams.get("o") ?? "", url.searchParams.get("c") ?? "", params);
  return new NextResponse(null, { status: 204 });
}
