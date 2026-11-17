// GET /api/admin/roof-diagram/status?id=<measurementId>
//
// Where a roof's diagram is (2026-11-17): the job's step while it draws ("Zooming in, part by part — 3 of 6"), done
// or failed after, and whether a drawing is on file (lib/roofTrace/job diagramState). The card under a measured roof
// asks every few seconds while it waits. Platform admins only: 401 without a session, 403 for anyone else.

import { requirePlatformAdmin } from "@/lib/orgContext";
import { diagramState } from "@/lib/roofTrace/job";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

const NO_STORE = { "Cache-Control": "private, no-store" };

export async function GET(req: Request) {
  try {
    await requirePlatformAdmin();
  } catch (err) {
    const forbidden = err instanceof Error && err.message === "Platform admin only";
    return Response.json({ ok: false, error: forbidden ? "Platform admins only." : "Sign in to the admin console." }, { status: forbidden ? 403 : 401, headers: NO_STORE });
  }
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!id || id.length > 64) return Response.json({ ok: false, error: "Which roof?" }, { status: 400, headers: NO_STORE });
  try {
    return Response.json({ ok: true, ...(await diagramState(id)) }, { headers: NO_STORE });
  } catch (err) {
    console.error("[roof-diagram] status failed:", err);
    return Response.json({ ok: false, error: "The diagram's status could not be read just now." }, { status: 500, headers: NO_STORE });
  }
}
