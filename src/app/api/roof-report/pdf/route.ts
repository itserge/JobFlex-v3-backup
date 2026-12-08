// GET /api/roof-report/pdf?id=<measurementId>&copy=contractor|homeowner
//
// A SUBSCRIBER'S ROOF REPORT (owner, 2026-11-19: "make roof report live for everybody … roof report to the old
// subscribers you can add"). The report of a roof the company measured in the Roof estimator, as a PDF: the
// contractor's copy with the material list and its cost, the homeowner's without. Who may open it is who may open
// the Roof estimator — a member of the company whose plan holds it (an estimator or a manager), and only for a roof
// of their own company. The PDF is made the first time it is asked for and kept (lib/roofReportShop/files
// subscriberPdf), so opening it again fetches no photo and costs nothing.
//
// /api/admin/roof-report/pdf stays the platform admin's door to any roof.

import { isCustomPageLockedError, pageLockedResponse } from "@/lib/customPageAccess";
import { db } from "@/lib/db";
import { requireEstimatorOrManager } from "@/lib/orgContext";
import { subscriberPdf } from "@/lib/roofReportShop/files";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

const NO_STORE = { "Cache-Control": "private, no-store" };
const say = (error: string, status: number) => Response.json({ error }, { status, headers: NO_STORE });

export async function GET(req: Request) {
  let organizationId: string;
  try {
    ({ organizationId } = await requireEstimatorOrManager());
  } catch (err) {
    if (isCustomPageLockedError(err)) return say(err.message, 403);
    return say("Sign in to open this roof report.", 401);
  }
  const locked = await pageLockedResponse(organizationId, "roof-estimator");
  if (locked) return locked;
  const url = new URL(req.url);
  const id = url.searchParams.get("id") ?? "";
  const copy = url.searchParams.get("copy") === "homeowner" ? "homeowner" : "contractor";
  if (!id || id.length > 64) return say("Which roof?", 400);
  // Only a roof this company measured: another company's id reads as not on file.
  const own = await db.roofMeasurement.findFirst({ where: { id, organizationId }, select: { id: true } });
  if (!own) return say("That roof measurement is not on file.", 404);
  try {
    const made = await subscriberPdf(id, copy);
    if (!made.ok) return say(made.reason, 404);
    return new Response(new Uint8Array(made.pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${made.name}"`, "Content-Length": String(made.pdf.length), ...NO_STORE } });
  } catch (err) {
    console.error("[roof-report] subscriber pdf failed:", err);
    return say("The report could not be made just now. Please try again in a minute.", 500);
  }
}
