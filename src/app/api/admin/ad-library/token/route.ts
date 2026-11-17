// POST /api/admin/ad-library/token — the private store's short upload token for one ad file (2026-11-17, the ad
// library; the same handshake as the crew's files, /api/jobs/media/token). A platform admin only, only an uploaded
// ad's own path (a fixed name, replaced when sent again), only a video or a JPEG, 250 MB at most, good for 30 minutes.
import { NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { privateToken } from "@/lib/media/privateStore";
import { MAX_BYTES, NO_STORE, UPLOAD_PATH, VIDEO_TYPES, adminOnly } from "../shared-upload";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const token = privateToken();
  if (!token) return NextResponse.json({ error: "File storage is not set up on this server." }, { status: 503, headers: NO_STORE });
  let body: HandleUploadBody;
  try {
    body = (await req.json()) as HandleUploadBody;
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400, headers: NO_STORE });
  }
  if (body.type === "blob.generate-client-token") {
    const denied = await adminOnly();
    if (denied) return denied;
  }
  try {
    const json = await handleUpload({
      body,
      request: req,
      token,
      onBeforeGenerateToken: async (pathname) => {
        if (!UPLOAD_PATH.test(pathname)) throw new Error("That is not where an ad's file goes.");
        return {
          allowedContentTypes: pathname.endsWith(".jpg") ? ["image/jpeg"] : VIDEO_TYPES,
          maximumSizeInBytes: MAX_BYTES,
          addRandomSuffix: false,
          allowOverwrite: true,
          validUntil: Date.now() + 30 * 60_000,
        };
      },
      // The page records the file the moment its upload completes; this callback (a webhook from the store) is not
      // relied on.
      onUploadCompleted: async () => {},
    });
    return NextResponse.json(json, { headers: NO_STORE });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Upload refused" }, { status: 400, headers: NO_STORE });
  }
}
