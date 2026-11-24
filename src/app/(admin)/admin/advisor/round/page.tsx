// ADMIN → BUSINESS ADVISOR → TEST ROUND & QA REPORT — /admin/advisor/round (owner's prompt, 2026-11-23: the blocking
// acceptance tests, and "before requesting public launch, deliver a demo and QA report"; stage 13 part 2). Every
// blocking test in steps to follow on production, with what the automated checks already proved and the founder's
// own verdict; on top, the QA report: the prompt's list, the test bench's summary, and the known limits. Platform
// admins only. The (admin) layout guards the route group; this page guards itself too.

import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { readAdvisorGate } from "@/lib/advisor/access";
import { summarize } from "@/lib/advisor/bench";
import { readBench } from "@/lib/advisor/benchServer";
import { readRound } from "@/lib/advisor/roundServer";
import { AdvisorRound } from "@/components/v3/admin-advisor/advisor-round";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "JobFlex Admin · Business Advisor · Test round",
  description: "The Business Advisor's blocking tests, your verdicts, and the QA report. Platform admins only.",
};

export default async function AdminAdvisorRoundPage() {
  await requirePlatformAdmin();
  const [gate, round, runs] = await Promise.all([readAdvisorGate(), readRound(), readBench()]);
  return <AdvisorRound round={round} bench={summarize(runs)} on={gate.on} testers={gate.testers.length} />;
}
