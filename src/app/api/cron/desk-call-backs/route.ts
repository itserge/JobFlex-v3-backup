import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cronAuth";
import { sweepCallBacks } from "@/lib/aiDesk/callBack";

export const runtime = "nodejs";
export const maxDuration = 60;

// Every minute: the AI desk places the call backs that are due — a caller asked it "call me back in five minutes" and
// it said yes (lib/aiDesk/callBack sweepCallBacks; owner, 2026-11-23, after one such promise went unkept). On the
// minute, so a promise of five minutes is kept within half a minute of it. Fail-closed cron auth like the others.
export async function GET(req: Request) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ ok: true, ...(await sweepCallBacks()) });
}
