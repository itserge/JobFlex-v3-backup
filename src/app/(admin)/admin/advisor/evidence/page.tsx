// ADMIN → BUSINESS ADVISOR → EVIDENCE LIBRARY — /admin/advisor/evidence (owner's prompt, 2026-11-23: the "evidence
// registry" with "curator tools to add, update, retire and correct entries"; stage 8). The outside sources the
// Advisor may be allowed to cite: each one short exact quotation from a real page, checked against that page, and
// approved by a person before it can be cited. Platform admins only.
//
// The (admin) layout guards the route group; this page guards itself too.

import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { listSources, missingCandidates } from "@/lib/advisor/evidenceServer";
import { AdvisorEvidence } from "@/components/v3/admin-advisor/advisor-evidence";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "JobFlex Admin · Business Advisor · Evidence library",
  description: "The outside sources the Business Advisor may cite: each checked against its page and approved by a person. Platform admins only.",
};

export default async function AdminAdvisorEvidencePage() {
  await requirePlatformAdmin();
  const [sources, missing] = await Promise.all([listSources(), missingCandidates()]);
  return <AdvisorEvidence sources={sources} missing={missing} />;
}
