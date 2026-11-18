import { requireEstimatorOrManager } from "@/lib/orgContext";
import { planFile } from "@/lib/projectPlans/server";
import { streamStored } from "@/lib/subDocs/server";
import { pageLockedResponse } from "@/lib/customPageAccess";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// A 100 MB set streamed to a slow connection takes a while.
export const maxDuration = 300;

// ONE BUILDING PLAN FOR THE OFFICE (2026-11-18): the bytes of a project's plan, for the in-app viewer, for
// "Ask the plan" (the browser draws the sheets itself) and for Download. The reader's session is checked every
// time — an estimator or a manager, on a plan with the project tools — and the file must be the company's, so there
// is no link here that runs out while a set is open. `?download=1` gets it as an attachment; otherwise it streams
// inline, with byte ranges.
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return text("Not found", 404);
  let organizationId: string;
  try {
    organizationId = (await requireEstimatorOrManager()).organizationId;
  } catch {
    return text("Not found", 404);
  }
  const planLock = await pageLockedResponse(organizationId, "project-tools");
  if (planLock) return planLock;
  const f = await planFile(organizationId, id);
  if (!f) return text("Not found", 404);
  const download = new URL(req.url).searchParams.get("download") ? f.fileName : null;
  try {
    return await streamStored(f.url, { range: req.headers.get("range"), download, contentType: f.contentType });
  } catch (err) {
    console.warn("[projects/plans/file] could not read the file:", err instanceof Error ? err.message : err);
    return text("File storage is not reachable right now.", 503);
  }
}

function text(body: string, status: number): Response {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
