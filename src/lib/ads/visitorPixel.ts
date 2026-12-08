import "server-only";
// THE PERSON'S PIXEL, KEPT ON THE SERVER (2026-11-18, owner: "the person's Pixel is saved with the pending sign-up and
// then on the company, as the referral and promo codes are — so StartTrial goes to the right Pixel even when the
// sign-up is finished on another device or after the cookies were cleared").
//
//   · the browser's binding is the `jf_px` cookie (lib/ads/pixelPick), read off the REQUEST — never from a form;
//   · the code draft (`otp:<draft>`) and the pending sign-up (`signup:<token>`) carry it (`metaPixel`), so a code link
//     opened in another browser keeps the first browser's Pixel;
//   · the company keeps it for good: SyncState `metaPixel:<orgId>` (first write wins) — the dashboard tells every page
//     of the company that Pixel (components/meta-pixel-hint), and StartTrial goes to it alone.
// A kept Pixel that is off in the panel by the time it is used → the default, with the `[metaPixel] fallback` line
// (lib/ads/pixelMap livePixel). The binding itself is never rewritten, so switching the Pixel back on brings it back.
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { PIXEL_COOKIE, isPixelId } from "@/lib/ads/pixelPick";
import { livePixel, pixelMap, pixelOfWord } from "@/lib/ads/pixelMap";

const ORG_KEY = (orgId: string) => `metaPixel:${orgId}`;

/** The `jf_px` cookie of this request, when it is a Pixel id. Never throws. */
export async function requestPixel(): Promise<string | null> {
  try {
    const v = (await cookies()).get(PIXEL_COOKIE)?.value ?? null;
    return isPixelId(v) ? v : null;
  } catch {
    return null;
  }
}

/** The Pixel a sign-up started on this request is bound to: the browser's binding, else the Pixel of the landing it
 *  came from (the same first-visit rule as the browser), else the default. Never throws. */
export async function signupPixel(from: { industry?: string | null; tool?: string | null }): Promise<string | null> {
  const bound = await requestPixel();
  if (bound) return bound;
  try {
    const map = await pixelMap();
    return pixelOfWord(map, from.tool) || pixelOfWord(map, from.industry) || map.d;
  } catch {
    return null;
  }
}

/** The company keeps its person's Pixel (first write wins). Never throws. */
export async function bindOrgPixel(orgId: string, px: string | null | undefined): Promise<void> {
  if (!isPixelId(px)) return;
  const key = ORG_KEY(orgId);
  const cursor = JSON.stringify({ px, at: new Date().toISOString() });
  await db.syncState.upsert({ where: { key }, create: { key, cursor }, update: {} }).catch((err) => console.warn("[metaPixel] company binding not kept:", err instanceof Error ? err.message : err));
}

/** The Pixel the company's pages initialise and its StartTrial goes to — its kept Pixel while it is on, else the
 *  default (logged); null for a company with none kept (one from before 2026-11-18: the browser's own rule then). */
export async function orgPixel(orgId: string): Promise<string | null> {
  try {
    const row = await db.syncState.findUnique({ where: { key: ORG_KEY(orgId) }, select: { cursor: true } });
    if (!row) return null;
    const px = (JSON.parse(row.cursor) as { px?: unknown }).px;
    return isPixelId(px) ? await livePixel(px, `company ${orgId}`) : null;
  } catch {
    return null;
  }
}

/** A pending sign-up's or a draft's kept Pixel as the page should load it (on → itself, off → the default), or null. */
export async function keptPixel(px: string | null | undefined, who: string): Promise<string | null> {
  if (!isPixelId(px)) return null;
  try {
    return await livePixel(px, who);
  } catch {
    return null;
  }
}

/* ONCE PER COMPANY, WHATEVER THE BROWSER (2026-11-18): the browser remembers a sent StartTrial / CompleteRegistration in
   localStorage; it also tells the server (actions/metaPixel markMetaSent), so a sign-in from another browser within
   the hour does not send the company's event a second time. */
const SENT_KEY = (event: MetaOnceEvent, orgId: string) => `metaSent:${event}:${orgId}`;
export type MetaOnceEvent = "StartTrial" | "CompleteRegistration";

export async function metaSentBefore(event: MetaOnceEvent, orgId: string): Promise<boolean> {
  try {
    return !!(await db.syncState.findUnique({ where: { key: SENT_KEY(event, orgId) }, select: { key: true } }));
  } catch {
    return false;
  }
}

export async function noteMetaSent(event: MetaOnceEvent, orgId: string, px: string | null): Promise<void> {
  const key = SENT_KEY(event, orgId);
  const cursor = JSON.stringify({ px, at: new Date().toISOString() });
  await db.syncState.upsert({ where: { key }, create: { key, cursor }, update: {} }).catch(() => undefined);
}
