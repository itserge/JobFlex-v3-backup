// ADMIN → BUSINESS ADVISOR — /admin/advisor (owner, 2026-11-23; stage 2). The lock of the Business Advisor: the
// switch (off until turned on; off again is the kill switch), the testers — each one person in one company — the
// prompt's admin-only tests as a checklist to walk by hand, and the log of every change. Platform admins only.
//
// The (admin) layout guards the route group; this page guards itself too.

import type { Metadata } from "next";
import { db } from "@/lib/db";
import { requireOrg, requirePlatformAdmin } from "@/lib/orgContext";
import { ADVISOR_CHECKLIST, ADVISOR_NOT_YET, ADVISOR_STAGE, ADVISOR_TODAY } from "@/lib/advisor/gate";
import { advisorTestersNamed, readAdvisorGate, readAdvisorLog } from "@/lib/advisor/access";
import { readCompanyCeiling, readMeter } from "@/lib/advisor/meterServer";
import { AdvisorAdmin } from "@/components/v3/admin-advisor/advisor-admin";
import { offerLines } from "@/lib/advisor/offer";
import { readConsents, readOffer } from "@/lib/advisor/offerServer";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "JobFlex Admin · Business Advisor",
  description: "The Business Advisor's lock: the switch, the testers, the checklist and the log. Platform admins only.",
};

export default async function AdminAdvisorPage() {
  await requirePlatformAdmin();
  const [gate, log, meter, offer, consents, companyCeilingCents] = await Promise.all([readAdvisorGate(), readAdvisorLog(), readMeter(), readOffer(), readConsents(), readCompanyCeiling()]);
  const testers = await advisorTestersNamed(gate.testers);
  // The dashboard account signed in on this browser: the one "Add this account" would put on the list.
  let here: { userId: string; organizationId: string; name: string; company: string } | null = null;
  try {
    const ctx = await requireOrg();
    const [u, o] = await Promise.all([db.user.findUnique({ where: { id: ctx.user.id }, select: { name: true, email: true } }), db.organization.findUnique({ where: { id: ctx.organizationId }, select: { name: true } })]);
    if (u && o) here = { userId: ctx.user.id, organizationId: ctx.organizationId, name: u.name?.trim() || u.email || "This account", company: o.name };
  } catch {
    here = null;
  }
  // Stage 19: the price set for the test screen (the form's own values), and the test consents recorded on it.
  const price = offer ? { monthly: (offer.monthlyCents / 100).toFixed(2), trialDays: String(offer.trialDays), included: offer.included.join("\n"), cancel: offer.cancel, words: offerLines(offer).price, setAt: offer.setAt } : null;
  return <AdvisorAdmin companyCeilingCents={companyCeilingCents} price={price} consents={consents.slice(0, 10).map((c) => ({ at: c.at, by: c.by, price: c.shown.price, trial: c.shown.trial }))} meter={meter} on={gate.on} testers={testers} here={here} log={log.slice(0, 20)} stage={{ ...ADVISOR_STAGE }} today={[...ADVISOR_TODAY]} notYet={[...ADVISOR_NOT_YET]} checklist={ADVISOR_CHECKLIST.map((c) => ({ ...c }))} />;
}
