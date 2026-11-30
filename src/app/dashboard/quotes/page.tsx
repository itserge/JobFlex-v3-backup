// QUOTES & PROPOSALS — /dashboard/quotes (2026-11-08, the subcontractors plan, part 1). Every subcontractor quote
// across the company's projects, finished ones included, with the versions and the documents. The blueprint shell
// mounts the chrome; this page renders the list. The handheld twin is /mobile-quotes-v1.

import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { isOwnerOrManager, requireOrg, NoOrgError, UnauthorizedError } from "@/lib/orgContext";
import { companyQuotes } from "@/lib/projectSubs/server";
import { inboundReview } from "@/lib/subInbound/server";
import { QuotesPage } from "@/components/v3/subs-company/quotes-page";
import { readQuotesPlace } from "@/lib/projectSubs/quotesPlace";
import { customPageGate } from "@/components/v3/upgrade-gate/custom-page-gate";
import { MarkNavSeen } from "@/components/layout/MarkNavSeen";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "JobFlex · Quotes & Proposals",
  description: "Every subcontractor quote across your projects, with its versions and documents.",
};

export default async function QuotesRoute({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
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
    if (err instanceof UnauthorizedError) redirect("/auth/login?next=%2Fdashboard%2Fquotes");
    if (err instanceof NoOrgError) redirect("/dashboard?error=forbidden");
    throw err;
  }
  const [read, inbox] = await Promise.all([companyQuotes(organizationId), inboundReview(organizationId)]);
  return (
    <>
      {/* The sidebar's count of prices that came in clears here (2026-11-18). */}
      <MarkNavSeen surface="quotes" />
      <QuotesPage rows={read.quotes} inbox={inbox} canManage={isOwnerOrManager(role)} projectHref="/dashboard/projects/{id}/subs?tab=quotes" place={readQuotesPlace(await searchParams)} />
    </>
  );
}
