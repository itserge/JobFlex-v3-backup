// The AI desk's call to a CLIENT is answered (lib/aiDesk/clientCalls callClient → this Url): a person gets the live
// desk with the reason the team gave it; a machine, after its beep, a short voicemail; a fax, a hang-up.
import { NextResponse } from "next/server";
import { readTwilioForm } from "@/lib/sdk/twilioVoice";
import { clientCallAnswered } from "@/lib/aiDesk/clientCalls";
import { callbackBase } from "@/lib/aiDesk/leadCalls";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const url = new URL(req.url);
  // Twilio signs the URL it was given, query and all.
  const params = await readTwilioForm(req, `/api/twilio/voice/client-call${url.search}`);
  if (!params) return NextResponse.json({ error: "Invalid signature" }, { status: 403 });
  const xml = await clientCallAnswered(url.searchParams.get("o") ?? "", url.searchParams.get("c") ?? "", params, await callbackBase());
  return new NextResponse(xml, { headers: { "Content-Type": "text/xml" } });
}
