import { NextResponse } from "next/server";
import { requireManager } from "@/lib/orgContext";
import { companyDocUpload } from "@/lib/companyDocs/server";
import { pageLockedResponse } from "@/lib/customPageAccess";

export const runtime = "nodejs";

// WHERE A COMPANY PAPER GOES (2026-12-08): the store's mode and the path for the terms, a warranty or a policy about
// to leave the browser. The caller runs the company (an owner or a manager — the same people who may change its
// branding); the file is a PDF, a Word file or a picture up to 25 MB (lib/companyDocs/shared).
export async function POST(req: Request) {
  let organizationId: string;
  try {
    organizationId = (await requireManager()).organizationId;
  } catch {
    return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  }
  const lock = await pageLockedResponse(organizationId, "company");
  if (lock) return lock;
  let body: { name?: string; contentType?: string; bytes?: number };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const plan = companyDocUpload(organizationId, body.name, body.contentType, Number(body.bytes));
  if (!plan.ok) return NextResponse.json({ error: plan.error }, { status: plan.status });
  return NextResponse.json({ mode: plan.mode, pathname: plan.pathname, uploadUrl: plan.uploadUrl });
}
