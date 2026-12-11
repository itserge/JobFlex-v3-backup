// THE WAY OUT OF THE DEMO, AS AN ADDRESS — GET /api/demo/leave (2026-12-10, lib/demoReturn). Where an admin's own look
// at the live platform is sent when its hours are up (lib/investorDemoShared demoOverPath): the guest's visit ends, the
// admin's own sign-in is put back, and the browser lands on Admin → Investors. The demo mark's button does the same
// through its action. It only ever ends a guest's visit: for any other browser it is a redirect and nothing more.
import { NextResponse, type NextRequest } from "next/server";
import { leaveDemo } from "@/lib/demoReturn";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const to = await leaveDemo().catch(() => "/");
  const res = NextResponse.redirect(new URL(to, req.nextUrl.origin), 303);
  res.headers.set("cache-control", "no-store");
  return res;
}
