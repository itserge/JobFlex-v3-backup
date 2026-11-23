// BUSINESS ADVISOR — /dashboard/advisor (owner, 2026-11-23: the prompt "JobFlex AI Business Advisor"; stage 2 of the
// staged plan). The Advisor's own page. Until the founder releases it, it exists only for the testers named in
// Admin → Business Advisor while the switch there is on (lib/advisor/access): for everyone else — any plan, any
// role, a platform admin who is not on the list, a tester who stepped into another company — it is "not found",
// and the menu shows no row. One responsive page; the shell frames it for a phone.
//
// This stage is the lock and an empty room: nothing here reads a company's records or asks a model anything.

import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { requireOrg, NoOrgError, UnauthorizedError } from "@/lib/orgContext";
import { canUseAdvisor } from "@/lib/advisor/access";
import { ADVISOR_HREF, ADVISOR_NOT_YET, ADVISOR_STAGE, ADVISOR_TODAY } from "@/lib/advisor/gate";
import { AdvisorPage } from "@/components/v3/advisor/advisor-page";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "JobFlex · Business Advisor",
  description: "Business Advisor — internal test, not released.",
  robots: { index: false, follow: false },
};

export default async function BusinessAdvisorPage() {
  let open = false;
  try {
    const ctx = await requireOrg();
    open = await canUseAdvisor(ctx.user, ctx.organizationId);
  } catch (err) {
    if (err instanceof UnauthorizedError) redirect(`/auth/login?next=${encodeURIComponent(ADVISOR_HREF)}`);
    if (err instanceof NoOrgError) redirect("/dashboard?error=forbidden");
    throw err;
  }
  if (!open) notFound();
  return <AdvisorPage stage={{ ...ADVISOR_STAGE }} today={[...ADVISOR_TODAY]} notYet={[...ADVISOR_NOT_YET]} />;
}
