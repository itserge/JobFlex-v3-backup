import { NextResponse } from "next/server";
import { pixelMap } from "@/lib/ads/pixelMap";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// WHICH PIXEL FOR WHICH LANDING (2026-11-18, lib/ads/pixelPick): the map the layout's Pixel snippet picks from —
// landing words to Pixel ids, the Pixels that are on, and the default — built from Admin → Advertising → Meta accounts.
// Public on purpose: Pixel ids are in every page's source anyway; no account, key or figure is in it. Cached a minute
// in the browser and at the edge (plus a minute's revalidation), so a change in the panel is live within ~3 minutes,
// no deploy.
export async function GET() {
  const map = await pixelMap();
  return NextResponse.json(map, { headers: { "Cache-Control": "public, max-age=60, s-maxage=60, stale-while-revalidate=60" } });
}
