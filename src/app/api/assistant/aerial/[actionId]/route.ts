// GET /api/assistant/aerial/<actionId> (2026-12-07, the owner after his first roof estimates on the Operator's board:
// "for roof estimate need to show roof when found at AI Operator") — the house from the air WHILE its roof is being
// measured: the satellite picture over the address the roof build was asked for, by the change's own id, because no
// proposal exists yet (once it is saved the card shows the measurement's own frame, api/assistant/photo).
// One person's own roof builds only, with the session's auth — the middleware does not match /api. 404 for anything
// that is not a roof build of theirs or has no address Google can place, 502 when no picture can be had (no key
// here): the card then shows its steps and no picture.
import { db } from "@/lib/db";
import { actorForSession } from "@/lib/assistant/actor";
import { pageLockedResponse } from "@/lib/customPageAccess";
import { geocode } from "@/lib/maps";
import { HOUR, rateLimitShared } from "@/lib/rateLimit";
import { satellitePhotoPng } from "@/lib/staticMapPhoto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ actionId: string }> }) {
  const { actionId } = await ctx.params;
  let actor;
  try {
    actor = await actorForSession();
  } catch {
    return new Response("Not signed in.", { status: 403 });
  }
  // The AI Operator's own route: closed on the Free plan, as its photo and drawing are.
  const locked = await pageLockedResponse(actor.organizationId, "operator", { as: actor.userId });
  if (locked) return locked;
  const a = await db.assistantAction.findFirst({ where: { id: actionId.slice(0, 64), organizationId: actor.organizationId, userId: actor.userId, tool: "build_roof" }, select: { argsJson: true } });
  if (!a) return new Response("Not found", { status: 404 });
  let address = "";
  try {
    const v = (JSON.parse(a.argsJson) as { address?: unknown }).address;
    address = typeof v === "string" ? v.trim().slice(0, 300) : "";
  } catch {
    address = "";
  }
  if (!address) return new Response("Not found", { status: 404 });
  // A picture a build, and the page keeps it for the hour: far under this, which only stops a loop.
  const limit = await rateLimitShared(`assistant-aerial:${actor.organizationId}`, 120, HOUR);
  if (!limit.ok) return new Response("Too many pictures for one hour.", { status: 429 });
  const pin = await geocode(address).catch(() => null);
  if (!pin) return new Response("Not found", { status: 404 });
  const photo = await satellitePhotoPng({ address, city: null, state: null, zip: null, lat: pin.lat, lng: pin.lng, instantJson: null });
  if (!photo.ok) return new Response(photo.error, { status: 502 });
  return new Response(new Uint8Array(photo.bytes), { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=3600" } });
}
