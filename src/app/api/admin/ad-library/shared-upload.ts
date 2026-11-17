// The ad library's upload rules, shared by its two routes (2026-11-17): only a platform admin, only into an uploaded
// ad's own folder (`ads/up-…/<size>.mp4` and its opening frame `.jpg`), only a video or a JPEG, 250 MB at most.
import { requirePlatformAdmin } from "@/lib/orgContext";
import { AD_UPLOAD_MAX_BYTES } from "@/lib/adLibrary/server";

export const UPLOAD_PATH = /^ads\/up-[a-z0-9]{6,16}\/(9x16|4x5|1x1|16x9)\.(mp4|jpg)$/;
export const VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/x-m4v"];
export const MAX_BYTES = AD_UPLOAD_MAX_BYTES;
export const NO_STORE = { "Cache-Control": "private, no-store" };

/** null when the caller is a platform admin; else the response to send. */
export async function adminOnly(): Promise<Response | null> {
  try {
    await requirePlatformAdmin();
    return null;
  } catch (err) {
    const forbidden = err instanceof Error && err.message === "Platform admin only";
    return Response.json({ error: forbidden ? "Platform admins only." : "Sign in to the admin console." }, { status: forbidden ? 403 : 401, headers: NO_STORE });
  }
}

export function typeFits(pathname: string, contentType: string): boolean {
  return pathname.endsWith(".jpg") ? contentType === "image/jpeg" : VIDEO_TYPES.includes(contentType);
}
