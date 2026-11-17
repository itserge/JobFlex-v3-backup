import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { pixelMap } from "@/lib/ads/pixelMap";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// WHAT THE SITE SENT TO EACH PIXEL (2026-11-18, owner: "show per account for 7 days: landing visits, Lead, StartTrial
// by our data, and the time of the last event — to see the Pixel is alive"). The browser posts here right after it
// sent the event to the Pixel (lib/ads/pixelPick for the landing's PageView on /, lib/ads/pixelClient for Lead and
// StartTrial): one counter per Pixel per day (MetaPixelDay). Only a Pixel that is on in the panel is counted; nothing
// about the person is kept. A sign of life, not a report — Meta's own counts are in Events Manager.
const FIELD = { PageView: "visits", Lead: "leads", StartTrial: "trials" } as const;
type Ev = keyof typeof FIELD;

export async function POST(req: Request) {
  try {
    const raw = await req.text();
    if (raw.length > 200) return new NextResponse(null, { status: 204 });
    const body = JSON.parse(raw) as { px?: unknown; ev?: unknown };
    const px = typeof body.px === "string" && /^\d{10,20}$/.test(body.px) ? body.px : null;
    const ev = typeof body.ev === "string" && body.ev in FIELD ? (body.ev as Ev) : null;
    if (!px || !ev) return new NextResponse(null, { status: 204 });
    if (!(await pixelMap()).p.includes(px)) return new NextResponse(null, { status: 204 });
    const day = new Date().toISOString().slice(0, 10);
    const field = FIELD[ev];
    const now = new Date();
    await db.metaPixelDay.upsert({
      where: { pixelId_day: { pixelId: px, day } },
      create: { pixelId: px, day, [field]: 1, lastAt: now, lastEvent: ev },
      update: { [field]: { increment: 1 }, lastAt: now, lastEvent: ev },
    });
  } catch {
    /* a count lost is a count lost — never an error to the page */
  }
  return new NextResponse(null, { status: 204 });
}
