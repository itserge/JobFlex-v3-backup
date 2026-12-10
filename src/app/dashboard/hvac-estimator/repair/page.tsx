// THE QUICK REPAIR (2026-12-10; the HVAC workspace, part 1). A service call priced on one screen: who and where,
// the unit, the tasks, the price — then "Make the job" saves the estimate, makes the proposal and opens the job
// file. `?client=` is the customer picked on the HVAC home.
//
// For the people with the new look only (a platform admin with a seat, the rule the HVAC home uses). Everyone
// else is sent to the estimator's own "Service / repair" job, which prices the same work in its five steps.

import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { hasFullAccess } from "@/lib/fullAccess";
import { customPageGate } from "@/components/v3/upgrade-gate/custom-page-gate";
import { loadRepairStart } from "@/lib/hvac/quickRepairServer";
import { HvacQuickRepair } from "@/components/v3/hvac-home/hvac-quick-repair";

export const dynamic = "force-dynamic";
// "Make the job" saves the estimate and writes the proposal under this page's segment config.
export const maxDuration = 120;

export const metadata: Metadata = {
  title: "JobFlex · HVAC repair",
  description: "A service call priced on one screen: the unit, the tasks, the price.",
};

export default async function HvacQuickRepairPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const gate = await customPageGate("hvac-estimator");
  if (gate) return gate;
  const params = await searchParams;
  const raw = Array.isArray(params.client) ? params.client[0] : params.client;
  const clientId = raw && /^[a-z0-9]{10,40}$/i.test(raw) ? raw : undefined;
  const session = await auth();
  if (!session?.user?.id) redirect(`/auth/login?next=${encodeURIComponent(`/dashboard/hvac-estimator/repair${clientId ? `?client=${clientId}` : ""}`)}`);
  const orgId = (await db.user.findUnique({ where: { id: session.user.id }, select: { activeOrgId: true } }))?.activeOrgId;
  const estimator = `/dashboard/hvac-estimator?job=service${clientId ? `&client=${encodeURIComponent(clientId)}` : ""}`;
  if (!orgId || !(await hasFullAccess(orgId, session.user.id).catch(() => false))) redirect(estimator);
  const start = await loadRepairStart(orgId, clientId);
  // A new customer each time is a new screen: the unit and the picks of the last one are not carried over.
  return <HvacQuickRepair key={start.client?.id ?? "walk-in"} start={start} />;
}
