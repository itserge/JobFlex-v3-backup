import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { recordAdVisit } from "@/lib/ads/acquisition";
import { parseTouch } from "@/lib/ads/touch";
import { rateLimitShared } from "@/lib/rateLimit";

export const runtime = "nodejs";

// A LATER AD (2026-11-17, multi-account plan part 2): components/first-touch-capture offers an ad visit here when the
// browser already has its first ad. Kept (AdInteraction) only for a signed-in member, on their active company, the
// same ad once a day; the company's first ad never changes. Anyone else: 204, nothing kept.
export async function POST(req: Request) {
  const session = await auth().catch(() => null);
  const userId = session?.user?.id;
  if (!userId) return new NextResponse(null, { status: 204 });
  const gate = await rateLimitShared(`ad-touch:${userId}`, 30, 60 * 60 * 1000).catch(() => ({ ok: true }));
  if (!gate.ok) return new NextResponse(null, { status: 429 });
  const raw = await req.text().catch(() => "");
  const touch = raw.length <= 4000 ? parseTouch(raw) : null;
  if (!touch) return NextResponse.json({ error: "Not an ad visit." }, { status: 400 });
  // Not the browser's clock: the server's.
  const result = await recordAdVisit(userId, { ...touch, t: Date.now() }).catch(() => "no-company" as const);
  return NextResponse.json({ result });
}
