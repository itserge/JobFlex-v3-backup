// BUSINESS ADVISOR — /dashboard/advisor (owner, 2026-11-23: the prompt "JobFlex AI Business Advisor"; stages 2–3 of
// the staged plan). The Advisor's own page. Until the founder releases it, it exists only for the testers named in
// Admin → Business Advisor while the switch there is on (lib/advisor/access): for everyone else — any plan, any
// role, a platform admin who is not on the list, a tester who stepped into another company — it is "not found",
// and the menu shows no row. One responsive page; the shell frames it for a phone.
//
// So far: the welcome, the choice of what to get help with first, what JobFlex already holds about the company, and
// its numbers for a period (?w=30|90|365) — all read, never changed. Nothing here asks a model anything.

import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { isLimitedRole, requireOrg, NoOrgError, UnauthorizedError } from "@/lib/orgContext";
import { canUseAdvisor } from "@/lib/advisor/access";
import { ADVISOR_HREF, ADVISOR_NOT_YET, ADVISOR_STAGE, ADVISOR_TODAY } from "@/lib/advisor/gate";
import { cleanWindow } from "@/lib/advisor/numbers";
import { loadAdvisor } from "@/lib/advisor/server";
import { cleanTab } from "@/lib/advisor/launcher";
import { AdvisorPage } from "@/components/v3/advisor/advisor-page";
import { AdvisorPilot } from "@/components/v3/advisor/advisor-pilot";
import { readPilot } from "@/lib/advisor/pilotServer";

export const dynamic = "force-dynamic";
// The page's server actions ask a model, sometimes twice (the one second try): the platform's default time limit is
// too short for that, and a call it kills leaves nothing behind (2026-11-24). Two calls of MODEL_CALL_MS fit inside.
export const maxDuration = 300;

export const metadata: Metadata = {
  title: "JobFlex · Business Advisor",
  description: "Business Advisor — internal test, not released.",
  robots: { index: false, follow: false },
};

export default async function BusinessAdvisorPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  let open = false;
  let org = "";
  let userId = "";
  let limited = false;
  try {
    const ctx = await requireOrg();
    open = await canUseAdvisor(ctx.user, ctx.organizationId);
    org = ctx.organizationId;
    userId = ctx.user.id;
    limited = isLimitedRole(ctx.role);
  } catch (err) {
    if (err instanceof UnauthorizedError) redirect(`/auth/login?next=${encodeURIComponent(ADVISOR_HREF)}`);
    if (err instanceof NoOrgError) redirect("/dashboard?error=forbidden");
    throw err;
  }
  if (!open) notFound();
  // A tester in a limited seat (crew, sales, estimator): the Advisor is the owner's and the managers'.
  if (limited) redirect("/dashboard?error=forbidden");
  // Stage 20: before a first use, the pilot terms — nothing of the company is read until they are accepted.
  if (!(await readPilot(org, userId))) return <AdvisorPilot />;
  const { w, tab } = await searchParams;
  const view = await loadAdvisor(org, userId, cleanWindow(Array.isArray(w) ? w[0] : w));
  if (!view) notFound();
  // ?tab=talk: the floating button's "Open full Advisor" lands where the same conversation is.
  return <AdvisorPage initial={view} stage={{ ...ADVISOR_STAGE }} today={[...ADVISOR_TODAY]} notYet={[...ADVISOR_NOT_YET]} tab={cleanTab(Array.isArray(tab) ? tab[0] : tab)} />;
}
