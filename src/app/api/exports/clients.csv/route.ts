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

  const clients = await db.client.findMany({
    where: { organizationId, deletedAt: null },
    orderBy: { createdAt: "desc" },
  });

  const rows = clients.map((c) => ({
    id: c.id,
    name: c.name,
    email: c.email ?? "",
    phone: c.phone ?? "",
    address: c.address ?? "",
    city: c.city ?? "",
    state: c.state ?? "",
    zip: c.zip ?? "",
    createdAt: c.createdAt,
  }));
  const csv = toCsv(rows, [
    "id",
    "name",
    "email",
    "phone",
    "address",
    "city",
    "state",
    "zip",
    "createdAt",
  ]);
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="clients.csv"`,
    },
  });
}
