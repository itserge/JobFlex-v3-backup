"use server";

// BUSINESS ADVISOR · THE TEST BENCH'S TWO BUTTONS (2026-11-24, stage 7 part 2; Admin → Business Advisor → Test
// bench). Run a frozen case, and keep the founder's scores for it. Each asks requirePlatformAdmin first. Running
// also asks the Advisor's switch — off stops every AI call of the Advisor, the bench's included — and goes through
// the same daily limit as a tester's own advice (lib/advisor/advise). Nothing here reads a company's records, bills,
// or sends anything: the cases are made up.

import { revalidatePath } from "next/cache";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { logServerError } from "@/lib/server-events";
import { readAdvisorGate } from "@/lib/advisor/access";
import { BENCH_NOT_RUN, benchCase, cleanScores, type BenchRun } from "@/lib/advisor/bench";
import { runBench, runReportBench, scoreBench } from "@/lib/advisor/benchServer";
import { reportCase, type ReportRun } from "@/lib/advisor/reportBench";
import { ADVISOR_ADMIN_HREF } from "@/lib/advisor/gate";
import { LIMIT_REACHED_ADVICE } from "@/lib/advisor/meter";

export type BenchResult = { ok: true; run: BenchRun } | { ok: false; error: string };

const BENCH_HREF = `${ADVISOR_ADMIN_HREF}/bench`;

async function admin(): Promise<{ ok: true; by: string } | { ok: false; error: string }> {
  try {
    const a = await requirePlatformAdmin();
    return { ok: true, by: a.name?.trim() || a.email || "A platform admin" };
  } catch {
    return { ok: false, error: "Platform admins only. Sign in to the admin console again." };
  }
}

const refresh = () => {
  try {
    revalidatePath(BENCH_HREF);
  } catch {
    /* outside a request: nothing to refresh */
  }
};

/** Puts one frozen case through the Advisor, exactly as a tester's own facts would go. Uses the AI. */
export async function runAdvisorBenchCase(caseId: string): Promise<BenchResult> {
  const a = await admin();
  if (!a.ok) return a;
  if (!benchCase(caseId)) return { ok: false, error: "That is not one of the cases." };
  try {
    if (!(await readAdvisorGate()).on) return { ok: false, error: "The Advisor's switch is off, and off stops every AI call of the Advisor. Turn it on in Admin → Business Advisor to run the bench." };
    const run = await runBench(caseId, a.by);
    if (!run) return { ok: false, error: "That is not one of the cases." };
    if (run.error === "limit") return { ok: false, error: LIMIT_REACHED_ADVICE };
    refresh();
    return { ok: true, run };
  } catch (err) {
    logServerError("advisor-bench:run", err, { kind: "action" });
    return { ok: false, error: BENCH_NOT_RUN };
  }
}

export type ReportBenchResult = { ok: true; run: ReportRun } | { ok: false; error: string };

/** Puts one health-report case through the Advisor (stage 14 part 2b), exactly as a tester's own report would go. Uses the AI. */
export async function runAdvisorReportCase(caseId: string): Promise<ReportBenchResult> {
  const a = await admin();
  if (!a.ok) return a;
  if (!reportCase(caseId)) return { ok: false, error: "That is not one of the cases." };
  try {
    if (!(await readAdvisorGate()).on) return { ok: false, error: "The Advisor's switch is off, and off stops every AI call of the Advisor. Turn it on in Admin → Business Advisor to run the bench." };
    const run = await runReportBench(caseId, a.by);
    if (!run) return { ok: false, error: "That is not one of the cases." };
    if (run.error === "limit") return { ok: false, error: LIMIT_REACHED_ADVICE };
    refresh();
    return { ok: true, run };
  } catch (err) {
    logServerError("advisor-bench:report", err, { kind: "action" });
    return { ok: false, error: BENCH_NOT_RUN };
  }
}

/** The founder's scores, 1 to 5 on each of the ten dimensions, for the newest run of a case. No model. */
export async function scoreAdvisorBenchCase(caseId: string, scores: Record<string, number>, note: string): Promise<BenchResult> {
  const a = await admin();
  if (!a.ok) return a;
  if (!benchCase(caseId)) return { ok: false, error: "That is not one of the cases." };
  try {
    const run = await scoreBench(caseId, cleanScores(scores), note);
    if (!run) return { ok: false, error: "Run the case first: scores are for an answer." };
    refresh();
    return { ok: true, run };
  } catch (err) {
    logServerError("advisor-bench:score", err, { kind: "action" });
    return { ok: false, error: "Could not keep the scores. Try again." };
  }
}
