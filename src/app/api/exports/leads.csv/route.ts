import { NextResponse } from "next/server";
import { requireManager, UnauthorizedError, NoOrgError } from "@/lib/orgContext";
import { db } from "@/lib/db";
import { requireFeatureOrThrow } from "@/lib/entitlements";
import { getOrgPlanById } from "@/lib/orgPlan";
import { toCsv } from "@/lib/csv";
import { pageLockedResponse } from "@/lib/customPageAccess";

export const runtime = "nodejs";

export async function GET() {
  // Signed out (an expired session), or a role that may not export: a plain 401, not a 500 with an error in the log.
  let organizationId: string;
  try {
    ({ organizationId } = await requireManager());
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof NoOrgError) {
      return NextResponse.json({ error: "Sign in as an owner or manager to export." }, { status: 401 });
    }
    throw err;
  }
  const pageLocked = await pageLockedResponse(organizationId, "leads");
  if (pageLocked) return pageLocked;
  const plan = await getOrgPlanById(organizationId);
  try {
    requireFeatureOrThrow(plan, "csv_export");
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : undefined }, { status: 403 });
  }

  const leads = await db.lead.findMany({
    where: { organizationId },
    orderBy: { createdAt: "desc" },
  });

  const rows = leads.map((l) => ({
    id: l.id,
    name: l.name,
    email: l.email ?? "",
    phone: l.phone ?? "",
    projectType: l.projectType ?? "",
    status: l.status,
    source: l.source ?? "",
    aiCategory: l.aiCategory ?? "",
    aiConfidence: l.aiConfidence ?? "",
    createdAt: l.createdAt,
  }));
  const csv = toCsv(rows, [
    "id",
    "name",
    "email",
    "phone",
    "projectType",
    "status",
    "source",
    "aiCategory",
    "aiConfidence",
    "createdAt",
  ]);
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="leads.csv"`,
    },
  });
}
