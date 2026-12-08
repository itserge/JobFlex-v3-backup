import "server-only";
// BUSINESS ADVISOR · THE TEST BENCH, RUN AND KEPT (2026-11-24, stage 7 part 2; the cases and the verdict are
// ./bench). A run puts one frozen case through ./advise adviseFrom — the same function a tester's own advice goes
// through — and keeps the newest run of each case in its own SyncState row, `advisor:bench:<case>`: what the Advisor
// wrote, what its checks threw out, the automatic verdict, what it cost, and the founder's scores. No company's
// record is read (the cases are made up) and nothing but those rows is written.
import { db } from "@/lib/db";
import { adviseFrom, decideFrom, reportFrom } from "./advise";
import { routeCase } from "./decision";
import { sourcesForAdvice } from "./evidenceServer";
import { BENCH_CASES, benchCase, benchFacts, cleanRun, cleanScores, judge, judgeAnswer, type BenchRun, type Scores } from "./bench";
import { REPORT_CASES, cleanReportRun, judgeReport, reportCase, reportCaseFacts, type ReportRun } from "./reportBench";

const key = (caseId: string) => `advisor:bench:${caseId}`;

/** The newest run of each case that has been run. */
export async function readBench(): Promise<BenchRun[]> {
  const rows = await db.syncState.findMany({ where: { key: { in: BENCH_CASES.map((c) => key(c.id)) } }, select: { cursor: true } });
  const out: BenchRun[] = [];
  for (const r of rows) {
    if (!r.cursor) continue;
    try {
      const run = cleanRun(JSON.parse(r.cursor));
      if (run) out.push(run);
    } catch {
      /* a row that cannot be read is a case not run */
    }
  }
  return out;
}

async function keep(run: BenchRun): Promise<void> {
  const cursor = JSON.stringify(run);
  await db.syncState.upsert({ where: { key: key(run.caseId) }, create: { key: key(run.caseId), cursor }, update: { cursor } });
}

/** Runs one case. A new answer starts with no scores: the old ones were for a different answer. */
export async function runBench(caseId: string, by: string | null): Promise<BenchRun | null> {
  const c = benchCase(caseId);
  if (!c) return null;
  // A question case goes through the same one path as "Ask me a question" (stage 13): the case code takes it for,
  // and the same facts that question would be given.
  if (c.question) {
    const decided = await decideFrom(c.question.text, benchFacts(c), c.goal, routeCase(c.question.text, c.goal), await sourcesForAdvice());
    const decision = decided.ok ? decided.decision : null;
    const asked: BenchRun = { caseId: c.id, at: new Date().toISOString(), by, model: decided.model, cents: decided.cents, tries: decided.tries, error: decided.ok ? null : decided.error, snapshot: null, decision, dropped: decided.dropped.slice(0, 60), verdict: judgeAnswer(c, { decision, dropped: decided.dropped, critical: decided.critical }), scores: {}, note: "" };
    if (asked.error === "limit") return asked;
    await keep(asked);
    return asked;
  }
  const advised = await adviseFrom(benchFacts(c), c.goal, await sourcesForAdvice());
  const snapshot = advised.ok ? advised.snapshot : null;
  const run: BenchRun = { caseId: c.id, at: new Date().toISOString(), by, model: advised.model, cents: advised.cents, tries: advised.tries, error: advised.ok ? null : advised.error, snapshot, dropped: advised.dropped.slice(0, 60), verdict: judge(c, { snapshot, dropped: advised.dropped, critical: advised.critical }), scores: {}, note: "" };
  // The day's limit stopped it before any call: nothing new to keep, the last run stays.
  if (run.error === "limit") return run;
  await keep(run);
  return run;
}

/** The founder's scores for the newest run of a case. Only that run's: a case not run cannot be scored. */
export async function scoreBench(caseId: string, scores: Scores, note: string): Promise<BenchRun | null> {
  const row = await db.syncState.findUnique({ where: { key: key(caseId) }, select: { cursor: true } });
  if (!row?.cursor) return null;
  let run: BenchRun | null = null;
  try {
    run = cleanRun(JSON.parse(row.cursor));
  } catch {
    run = null;
  }
  if (!run) return null;
  const next: BenchRun = { ...run, scores: { ...run.scores, ...cleanScores(scores) }, note: typeof note === "string" ? note.trim().slice(0, 1000) : run.note };
  await keep(next);
  return next;
}

// ── stage 14 part 2b: the health report's own cases, kept apart from the thirty ──────────────────────────────────────
const reportKey = (caseId: string) => `advisor:benchreport:${caseId}`;

/** The newest run of each report case that has been run. */
export async function readReportBench(): Promise<ReportRun[]> {
  const rows = await db.syncState.findMany({ where: { key: { in: REPORT_CASES.map((c) => reportKey(c.id)) } }, select: { cursor: true } });
  const out: ReportRun[] = [];
  for (const r of rows) {
    if (!r.cursor) continue;
    try {
      const run = cleanReportRun(JSON.parse(r.cursor));
      if (run) out.push(run);
    } catch {
      /* a row that cannot be read is a case not run */
    }
  }
  return out;
}

/** Runs one report case through ./advise reportFrom — the one path a tester's "Write my health report" takes. */
export async function runReportBench(caseId: string, by: string | null): Promise<ReportRun | null> {
  const c = reportCase(caseId);
  const base = c ? benchCase(c.from) : null;
  if (!c || !base) return null;
  const written = await reportFrom(reportCaseFacts(c), base.goal);
  const report = written.ok ? written.report : null;
  const run: ReportRun = { caseId: c.id, at: new Date().toISOString(), by, model: written.model, cents: written.cents, tries: written.tries, error: written.ok ? null : written.error, report, dropped: written.dropped.slice(0, 60), verdict: judgeReport(c, { report, dropped: written.dropped, critical: written.critical }) };
  // The day's limit stopped it before any call: nothing new to keep, the last run stays.
  if (run.error === "limit") return run;
  const cursor = JSON.stringify(run);
  await db.syncState.upsert({ where: { key: reportKey(c.id) }, create: { key: reportKey(c.id), cursor }, update: { cursor } });
  return run;
}
