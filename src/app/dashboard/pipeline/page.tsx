// THE PIPELINE (Smart CRM part 3, 2026-11-08; route /dashboard/pipeline). Every deal from new lead to won or lost,
// moved by what actually happens and by hand; each card with its risk, reason and next step. `?view=sources` is the
// lead-source report. Top-level under /dashboard for the blueprint shell's page key (see client-detail).

import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { NoOrgError, UnauthorizedError, requireOrg } from "@/lib/orgContext";
import { viewerKindOf } from "@/lib/crm/briefServer";
import { loadPipeline } from "@/components/v3/pipeline-blueprint/pipeline-load";
import { PipelineViewportSwitch } from "@/components/v3/pipeline-blueprint/pipeline-viewport-switch";
import { customPageGate } from "@/components/v3/upgrade-gate/custom-page-gate";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "JobFlex · Pipeline",
  description: "Every deal from new lead to won — its risk, its reason and the next step.",
};

export default async function PipelinePage({ searchParams }: { searchParams: Promise<{ view?: string; mine?: string; days?: string }> }) {
  // A paid feature (owner, 2026-11-09): the Free plan sees the plan's card here, before anything is read.
  const planGate = await customPageGate("smart-crm");
  if (planGate) return planGate;
  const q = await searchParams;
  let organizationId: string;
  let userId: string;
  let role: string;
  try {
    const ctx = await requireOrg();
    organizationId = ctx.organizationId;
    userId = ctx.user.id;
    role = ctx.role;
  } catch (err) {
    if (err instanceof UnauthorizedError) redirect("/auth/login?next=%2Fdashboard%2Fpipeline");
    if (err instanceof NoOrgError) redirect("/dashboard?error=forbidden");
    throw err;
  }
  const view = await loadPipeline(organizationId, userId, role, q);
  // Office and Win back are the office's tabs (the CRM sheet's own rule), so the shared tab bar shows them to it alone.
  return <PipelineViewportSwitch view={view} office={viewerKindOf(role) === "office"} />;
}
