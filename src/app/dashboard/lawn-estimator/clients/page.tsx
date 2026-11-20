// The lawn clients (2026-11-17 — owner: "fully adjustable client base, how many clients they have … make verbiage very
// understandable which client is active and paying"): everyone on a lawn plan, in plain states, and the one-time
// jobs. Admin preview, as the estimator.
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { isLimitedRole, NoOrgError, requireOrg, UnauthorizedError } from "@/lib/orgContext";
import { canUseLawnEstimator } from "@/lib/lawn/access";
import { LawnClients } from "@/components/v3/lawn-estimator/lawn-clients";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "JobFlex · Yard and Lawn Works · My clients", description: "Who is on a lawn plan, who pays, who owes." };

export default async function LawnClientsPage() {
  let open = false;
  try {
    const ctx = await requireOrg();
    if (isLimitedRole(ctx.role)) redirect("/dashboard?error=forbidden");
    open = await canUseLawnEstimator(ctx.user);
  } catch (err) {
    if (err instanceof UnauthorizedError) redirect("/auth/login?next=%2Fdashboard%2Flawn-estimator%2Fclients");
    if (err instanceof NoOrgError) redirect("/dashboard?error=forbidden");
    throw err;
  }
  if (!open) notFound();
  return <LawnClients />;
}
