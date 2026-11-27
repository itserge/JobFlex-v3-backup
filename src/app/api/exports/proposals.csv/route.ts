import { NextResponse } from "next/server";
import { requireManager, UnauthorizedError, NoOrgError } from "@/lib/orgContext";
import { db } from "@/lib/db";
import { requireFeatureOrThrow } from "@/lib/entitlements";
import { getOrgPlanById } from "@/lib/orgPlan";
import { toCsv } from "@/lib/csv";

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
  const plan = await getOrgPlanById(organizationId);
  try {
    requireFeatureOrThrow(plan, "csv_export");
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : undefined }, { status: 403 });
  }

  const proposals = await db.proposal.findMany({
    where: { organizationId },
    orderBy: { createdAt: "desc" },
    include: { client: { select: { name: true, email: true } } },
  });

  const rows = proposals.map((p) => ({
    id: p.id,
    publicId: p.publicId,
    title: p.title,
    status: p.status,
    total: p.total,
    currency: p.currency,
    clientName: p.client?.name ?? "",
    clientEmail: p.client?.email ?? "",
    createdAt: p.createdAt,
    sentAt: p.sentAt,
    acceptedAt: p.acceptedAt,
    paidAt: p.paidAt,
    viewCount: p.viewCount,
  }));
  const csv = toCsv(rows, [
    "id",
    "publicId",
    "title",
    "status",
    "total",
    "currency",
    "clientName",
    "clientEmail",
    "createdAt",
    "sentAt",
    "acceptedAt",
    "paidAt",
    "viewCount",
  ]);
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="proposals.csv"`,
    },
  });
}
