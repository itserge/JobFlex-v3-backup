// ADMIN → BUSINESS ADVISOR → TEST BENCH — /admin/advisor/bench (owner's prompt, 2026-11-23: "an admin-only
// evaluation harness"; stage 7 part 2, thirty since stage 13). Thirty made-up contractors, frozen, each put through the Advisor exactly as a
// tester's own facts would go; the automatic verdict, a careful answer and a generic answer beside what it wrote, and
// the founder's scores. Platform admins only.
//
// The (admin) layout guards the route group; this page guards itself too.

import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { readAdvisorGate } from "@/lib/advisor/access";
import { BENCH_CASES, DIMENSIONS, benchFacts } from "@/lib/advisor/bench";
import { readBench } from "@/lib/advisor/benchServer";
import { readMeter } from "@/lib/advisor/meterServer";
import { AREA_NAME, FACT_WORD } from "@/lib/advisor/snapshot";
import { AdvisorBench } from "@/components/v3/admin-advisor/advisor-bench";

export const dynamic = "force-dynamic";
// The page's server actions ask a model, sometimes twice (the one second try): the platform's default time limit is
// too short for that, and a call it kills leaves nothing behind (2026-11-24). Two calls of MODEL_CALL_MS fit inside.
export const maxDuration = 300;

export const metadata: Metadata = {
  title: "JobFlex Admin · Business Advisor · Test bench",
  description: "Thirty frozen cases for the Business Advisor: what it wrote, what its checks threw out, and the founder's scores. Platform admins only.",
};

export default async function AdminAdvisorBenchPage() {
  await requirePlatformAdmin();
  const [gate, runs, meter] = await Promise.all([readAdvisorGate(), readBench(), readMeter()]);
  const cases = BENCH_CASES.map((c) => ({ id: c.id, title: c.title, trade: c.trade, kind: c.kind, story: c.story, question: c.question?.text ?? null, gold: [...c.gold], weak: c.weak, facts: benchFacts(c).map((f) => ({ id: f.id, word: FACT_WORD[f.label], label: f.label, name: f.name, text: f.text })) }));
  return <AdvisorBench cases={cases} runs={runs} on={gate.on} meter={meter} dimensions={DIMENSIONS.map((d) => ({ ...d }))} areaName={{ ...AREA_NAME }} />;
}
