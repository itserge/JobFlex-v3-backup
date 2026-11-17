// POST /api/admin/ad-library/ticket — where an ad's file goes (2026-11-17, the ad library). The browser says which ad,
// which size and what it is sending; the answer is the store's path (it then sends the file straight to the private
// store with a token from ./token) or, on a test copy without the store, a signed link to write it to this machine's
// disk (the crew's local fallback route, which checks only that signature). Never a file through this function.
import { NextResponse } from "next/server";
import { storageMode } from "@/lib/media/privateStore";
import { uploadTicket } from "@/lib/media/signedLink";
import { MAX_BYTES, NO_STORE, UPLOAD_PATH, adminOnly, typeFits } from "../shared-upload";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const denied = await adminOnly();
  if (denied) return denied;
  let body: { pathname?: string; contentType?: string; bytes?: number };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400, headers: NO_STORE });
  }
  const pathname = String(body.pathname ?? "");
  const contentType = String(body.contentType ?? "").toLowerCase();
  if (!UPLOAD_PATH.test(pathname)) return NextResponse.json({ error: "That is not where an ad's file goes." }, { status: 400, headers: NO_STORE });
  if (!typeFits(pathname, contentType)) return NextResponse.json({ error: "Send an MP4 or MOV video (and a JPEG picture)." }, { status: 415, headers: NO_STORE });
  if (!(Number(body.bytes) > 0) || Number(body.bytes) > MAX_BYTES) return NextResponse.json({ error: "A video can be 250 MB at most." }, { status: 413, headers: NO_STORE });
  const mode = storageMode();
  if (mode === "blob") return NextResponse.json({ mode, pathname }, { headers: NO_STORE });
  if (mode === "local") return NextResponse.json({ mode, pathname, uploadUrl: `/api/crew/upload-local?ticket=${encodeURIComponent(uploadTicket(pathname, contentType, MAX_BYTES))}` }, { headers: NO_STORE });
  return NextResponse.json({ error: "JobFlex's file store is not set up on this server, so videos cannot be added here." }, { status: 503, headers: NO_STORE });
}
