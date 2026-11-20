// GET /api/admin/roof-report/pdf?id=<measurementId>&copy=contractor|homeowner
//
// The roof report as a PDF (2026-11-13, owner: "lets do … but show it only for admin for testing"): one saved roof
// measurement laid out as the report (lib/roofReport, lib/pdf/RoofReportPdf). Since 2026-11-19 it carries no drawing
// (owner: "forget about roof diagram … just good polished pic of the roof"): the cover's aerial photo, the
// measurements, and — in the contractor's copy — the material list priced for the state. Platform admins only while
// it is tested: 401 without a session, 403 for anyone else. Nothing is ordered: the report reads what the measurement
// left behind; the photo is EagleView's own when the measurement has one, else one Google lookup.

import { requirePlatformAdmin } from "@/lib/orgContext";
import { makeReportPdf } from "@/lib/roofReportShop/files";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

const NO_STORE = { "Cache-Control": "private, no-store" };

export async function GET(req: Request) {
  try {
    await requirePlatformAdmin();
  } catch (err) {
    const forbidden = err instanceof Error && err.message === "Platform admin only";
    return Response.json({ error: forbidden ? "Platform admins only." : "Sign in to the admin console." }, { status: forbidden ? 403 : 401, headers: NO_STORE });
  }
  const url = new URL(req.url);
  const id = url.searchParams.get("id") ?? "";
  const copy = url.searchParams.get("copy") === "homeowner" ? "homeowner" : "contractor";
  if (!id || id.length > 64) return Response.json({ error: "Which roof?" }, { status: 400, headers: NO_STORE });
  try {
    // made fresh every time (never kept here), EagleView's late details collected first like every report
    const made = await makeReportPdf(id, copy);
    if (!made.ok) return Response.json({ error: made.reason }, { status: 404, headers: NO_STORE });
    return new Response(new Uint8Array(made.pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${made.name}"`, "Content-Length": String(made.pdf.length), ...NO_STORE } });
  } catch (err) {
    console.error("[roof-report] pdf failed:", err);
    return Response.json({ error: "The report could not be made. The error is in the server log." }, { status: 500, headers: NO_STORE });
  }
}
