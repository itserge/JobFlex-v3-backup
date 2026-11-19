import { NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { requireEstimatorOrManager } from "@/lib/orgContext";
import { db } from "@/lib/db";
import { PLAN_MAX_BYTES, PLAN_TYPES, planFolder } from "@/lib/projectPlans/shared";
import { privateToken } from "@/lib/media/privateStore";
import { pageLockedResponse } from "@/lib/customPageAccess";

export const runtime = "nodejs";

// STRAIGHT FROM THE OFFICE'S BROWSER TO THE PRIVATE STORE (2026-11-18): the upload token for a project's building
// plan, handed to an estimator or a manager, under that project's plans folder only — and the project must be the
// caller's company's — for a PDF or a picture up to 100 MB. The browser records the file after it lands
// (actions/projectPlans addProjectPlan, which checks the folder again).
export async function POST(req: Request) {
  const storeToken = privateToken();
  if (!storeToken) return NextResponse.json({ error: "File storage is not set up on this server." }, { status: 503 });
  let organizationId: string;
  try {
    organizationId = (await requireEstimatorOrManager()).organizationId;
  } catch {
    return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  }
  const planLock = await pageLockedResponse(organizationId, "project-tools");
  if (planLock) return planLock;
  let body: HandleUploadBody;
  try {
    body = (await req.json()) as HandleUploadBody;
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  try {
    const json = await handleUpload({
      body,
      request: req,
      token: storeToken,
      onBeforeGenerateToken: async (pathname) => {
        // projects/<project>/plans/<file> — the project named in the path must be this company's.
        const projectId = pathname.match(/^projects\/([A-Za-z0-9_-]+)\/plans\/[^/]+$/)?.[1] ?? "";
        if (!projectId || !pathname.startsWith(planFolder(projectId))) throw new Error("Wrong folder");
        const p = await db.project.findFirst({ where: { id: projectId, organizationId }, select: { id: true } });
        if (!p) throw new Error("Not authorized");
        return {
          allowedContentTypes: [...PLAN_TYPES],
          maximumSizeInBytes: PLAN_MAX_BYTES,
          addRandomSuffix: true,
          validUntil: Date.now() + 60 * 60_000,
          tokenPayload: JSON.stringify({ organizationId, projectId }),
        };
      },
      onUploadCompleted: async () => {},
    });
    return NextResponse.json(json);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Upload refused";
    return NextResponse.json({ error: message }, { status: message === "Not authorized" ? 403 : 400 });
  }
}
