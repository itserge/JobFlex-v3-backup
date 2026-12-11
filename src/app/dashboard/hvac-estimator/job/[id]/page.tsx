// THE HVAC JOB FILE (2026-12-10; the HVAC workspace, part 1). One HVAC job on one page, from its estimate to paid:
// the six steps, what to do now, the price, the payments and what has happened. `id` is the saved HVAC estimate's
// — a job is known by its estimate from the first save, before any proposal exists.
//
// For the people with the new look only (a platform admin with a seat, the rule the HVAC home uses); everyone else
// is sent to the estimate itself, which is what they had. The page reads; its buttons call the actions the
// Proposals page already uses (components/v3/hvac-home/hvac-job-file).

import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { hasFullAccess } from "@/lib/fullAccess";
import { customPageGate } from "@/components/v3/upgrade-gate/custom-page-gate";
import { loadHvacJobFile } from "@/lib/hvac/jobFileServer";
import { HvacJobFile } from "@/components/v3/hvac-home/hvac-job-file";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "JobFlex · HVAC job",
  description: "One HVAC job from its estimate to paid.",
};

export default async function HvacJobFilePage({ params }: { params: Promise<{ id: string }> }) {
  const gate = await customPageGate("hvac-estimator");
  if (gate) return gate;
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.id) redirect(`/auth/login?next=${encodeURIComponent(`/dashboard/hvac-estimator/job/${id}`)}`);
  if (!/^[a-z0-9]{10,40}$/i.test(id)) notFound();
  const orgId = (await db.user.findUnique({ where: { id: session.user.id }, select: { activeOrgId: true } }))?.activeOrgId;
  if (!orgId) notFound();
  if (!(await hasFullAccess(orgId, session.user.id).catch(() => false))) redirect(`/dashboard/hvac-estimator?estimate=${encodeURIComponent(id)}`);
  const org = await db.organization.findUnique({ where: { id: orgId }, select: { timezone: true } }).catch(() => null);
  const file = await loadHvacJobFile(orgId, id, org?.timezone?.trim() || "UTC");
  if (!file) notFound();
  return <HvacJobFile file={file} timeZone={org?.timezone ?? undefined} />;
}
