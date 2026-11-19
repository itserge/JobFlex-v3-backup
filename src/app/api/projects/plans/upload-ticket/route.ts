import { NextResponse } from "next/server";
import { requireEstimatorOrManager } from "@/lib/orgContext";
import { db } from "@/lib/db";
import { planUpload } from "@/lib/projectPlans/server";
import { pageLockedResponse } from "@/lib/customPageAccess";

export const runtime = "nodejs";

// WHERE A PROJECT'S BUILDING PLAN GOES (2026-11-18): the store's mode and the path for a plan about to leave the
// browser. The caller must run projects (an estimator or a manager) on a plan that has the project tools; the
// project must be the company's; the file a PDF or a picture up to 100 MB (lib/projectPlans/shared).
export async function POST(req: Request) {
  let ctx: { organizationId: string };
  try {
    ctx = await requireEstimatorOrManager();
  } catch {
    return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  }
  const planLock = await pageLockedResponse(ctx.organizationId, "project-tools");
  if (planLock) return planLock;
  let body: { name?: string; contentType?: string; bytes?: number; projectId?: string | null };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  if (!body.projectId || typeof body.projectId !== "string") return NextResponse.json({ error: "Project not found" }, { status: 404 });
  const p = await db.project.findFirst({ where: { id: body.projectId, organizationId: ctx.organizationId }, select: { id: true } });
  if (!p) return NextResponse.json({ error: "Project not found" }, { status: 404 });
  const plan = planUpload(p.id, body.name, body.contentType, Number(body.bytes));
  if (!plan.ok) return NextResponse.json({ error: plan.error }, { status: plan.status });
  return NextResponse.json({ mode: plan.mode, pathname: plan.pathname, uploadUrl: plan.uploadUrl });
}
