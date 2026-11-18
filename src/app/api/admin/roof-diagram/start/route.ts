// POST /api/admin/roof-diagram/start   { id: <measurementId>, again?: true }
//
// The roof diagram as its own job (2026-11-17, owner: "make it separately after the estimate ready and measured … you
// say waiting for the diagram, preparing the diagram … even if it's gonna take you 5 minutes, that's okay"). The card
// under a measured roof asks once; the answer comes back at once and the drawing goes on here after it (lib/roofTrace/
// job, autoServer): with an Anthropic key on the server, Claude's one careful look at the whole photo and its four
// quarters (claudeDraw — three to five minutes); without one, the earlier drawer (the whole roof, close-ups part by
// part, then every inside line on a picture of its own). This function is given 800 seconds for it (the project runs
// on Vercel's Pro plan with fluid compute). The card reads where it is from …/status.
//
// Nothing is started when a drawing is already on file (a person's saved one, or an automatic one) unless `again`
// asks for a new one; nor while one is running. Platform admins only: 401 without a session, 403 for anyone else.

import { after } from "next/server";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { claimDiagramJob, diagramState, runDiagramJob } from "@/lib/roofTrace/job";
import { jobStatus } from "@/lib/roofTrace/jobState";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 800;

const NO_STORE = { "Cache-Control": "private, no-store" };

export async function POST(req: Request) {
  try {
    await requirePlatformAdmin();
  } catch (err) {
    const forbidden = err instanceof Error && err.message === "Platform admin only";
    return Response.json({ ok: false, error: forbidden ? "Platform admins only." : "Sign in to the admin console." }, { status: forbidden ? 403 : 401, headers: NO_STORE });
  }
  const body = (await req.json().catch(() => null)) as { id?: unknown; again?: unknown } | null;
  const id = typeof body?.id === "string" ? body.id : "";
  if (!id || id.length > 64) return Response.json({ ok: false, error: "Which roof?" }, { status: 400, headers: NO_STORE });
  try {
    const before = await diagramState(id);
    if (body?.again !== true && (before.saved || before.hasDraft)) return Response.json({ ok: true, started: false, ...before }, { headers: NO_STORE });
    const claim = await claimDiagramJob(id);
    if (claim.started) after(() => runDiagramJob(id, claim.job));
    return Response.json({ ok: true, started: claim.started, status: jobStatus(claim.job, Date.now()), hasDraft: before.hasDraft, saved: before.saved }, { headers: NO_STORE });
  } catch (err) {
    console.error("[roof-diagram] start failed:", err);
    return Response.json({ ok: false, error: "The diagram could not be started just now. Try again." }, { status: 500, headers: NO_STORE });
  }
}
