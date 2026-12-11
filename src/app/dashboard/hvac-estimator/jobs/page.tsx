// MY HVAC JOBS (2026-12-10; the HVAC workspace). The page under the workspace's second button: every HVAC job at
// the step it is on, from the estimate to paid, read from the records the estimator, the proposals and the
// payments already keep (lib/hvac/jobBoard) — nothing new is stored.
//
// For the people with the new look only (a platform admin with a seat, the rule the HVAC home uses). Everyone else
// is sent to the HVAC estimator, which is what they had.

import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { hasFullAccess } from "@/lib/fullAccess";
import { customPageGate } from "@/components/v3/upgrade-gate/custom-page-gate";
import { loadHvacJobs } from "@/lib/hvac/jobBoardServer";
import { loadPartsWaiting } from "@/lib/hvac/jobPartsServer";
import { HvacJobs } from "@/components/v3/hvac-home/hvac-jobs";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "JobFlex · My HVAC jobs",
  description: "Every HVAC job at the step it is on, from the estimate to paid.",
};

export default async function HvacJobsPage() {
  const gate = await customPageGate("hvac-estimator");
  if (gate) return gate;
  const session = await auth();
  if (!session?.user?.id) redirect("/auth/login?next=%2Fdashboard%2Fhvac-estimator%2Fjobs");
  const orgId = (await db.user.findUnique({ where: { id: session.user.id }, select: { activeOrgId: true } }))?.activeOrgId;
  if (!orgId || !(await hasFullAccess(orgId, session.user.id).catch(() => false))) redirect("/dashboard/hvac-estimator");
  const [jobs, org] = await Promise.all([
    loadHvacJobs(orgId),
    db.organization.findUnique({ where: { id: orgId }, select: { timezone: true } }).catch(() => null),
  ]);
  // The sold jobs that still wait for a part (lib/hvac/jobPartsServer) — read after the list, from its rows.
  const waiting = await loadPartsWaiting(orgId, jobs);
  return <HvacJobs jobs={jobs} waiting={waiting} timeZone={org?.timezone ?? undefined} />;
}
