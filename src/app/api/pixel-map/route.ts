import { NextResponse } from "next/server";
import { pixelMap } from "@/lib/ads/pixelMap";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// WHICH PIXEL FOR WHICH AD (2026-11-17, multi-account plan part 3): the map the layout's Pixel snippet picks from
// (lib/ads/pixelPick) — landing words and Meta campaign ids to Pixel ids, and the default. Public on purpose: Pixel
// ids are in every page's source anyway; no account, key or figure is in it. Cached a minute at the edge.
export async function GET() {
  const map = await pixelMap();
  return NextResponse.json(map, { headers: { "Cache-Control": "public, max-age=60, s-maxage=60, stale-while-revalidate=600" } });
}
