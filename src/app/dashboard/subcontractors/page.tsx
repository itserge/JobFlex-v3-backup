// SUBCONTRACTORS — /dashboard/subcontractors (2026-11-08, the subcontractors plan, part 1). The company's directory
// of subs across every project, with each one's history and paper. The blueprint shell mounts the chrome; this page
// renders the directory. The handheld twin is /mobile-subcontractors-v1.

import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { isOwnerOrManager, requireOrg, NoOrgError, UnauthorizedError } from "@/lib/orgContext";
import { directoryOf } from "@/lib/projectSubs/server";
import { db } from "@/lib/db";
import { networkSettings } from "@/lib/subFinder/server";
import { SubcontractorsPage } from "@/components/v3/subs-company/subcontractors-page";
import { customPageGate } from "@/components/v3/upgrade-gate/custom-page-gate";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "JobFlex · Subcontractors",
  description: "The company's subcontractors: who they are, their paper, what they have done with you.",
};

export default async function SubcontractorsRoute() {
  // A paid feature (owner, 2026-11-09): the Free plan sees the plan's card here, before anything is read.
  const planGate = await customPageGate("subcontractors");
  if (planGate) return planGate;
  let organizationId: string;
  let role: string;
  try {
    const ctx = await requireOrg();
    organizationId = ctx.organizationId;
    role = ctx.role;
  } catch (err) {
    if (err instanceof UnauthorizedError) redirect("/auth/login?next=%2Fdashboard%2Fsubcontractors");
    if (err instanceof NoOrgError) redirect("/dashboard?error=forbidden");
    throw err;
  }
  const [read, network, projects] = await Promise.all([
    directoryOf(organizationId),
    networkSettings(organizationId),
    // The open projects, newest first, for "Ask for a quote" (2026-11-18).
    db.project.findMany({ where: { organizationId, status: { in: ["ACTIVE", "ON_HOLD"] } }, orderBy: { updatedAt: "desc" }, take: 40, select: { id: true, name: true, number: true } }).catch(() => []),
  ]);
  return <SubcontractorsPage today={read.today} rows={read.contractors} canManage={isOwnerOrManager(role)} network={network} projects={projects} askHref="/dashboard/projects/{id}?askSub={sub}" />;
}
