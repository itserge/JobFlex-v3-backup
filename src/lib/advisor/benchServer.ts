import "server-only";
// BUSINESS ADVISOR · THE TEST BENCH, RUN AND KEPT (2026-11-24, stage 7 part 2; the cases and the verdict are
// ./bench). A run puts one frozen case through ./advise adviseFrom — the same function a tester's own advice goes
// through — and keeps the newest run of each case in its own SyncState row, `advisor:bench:<case>`: what the Advisor
// wrote, what its checks threw out, the automatic verdict, what it cost, and the founder's scores. No company's
// record is read (the cases are made up) and nothing but those rows is written.
import { db } from "@/lib/db";
import { adviseFrom } from "./advise";
import { sourcesForAdvice } from "./evidenceServer";
import { BENCH_CASES, benchCase, benchFacts, cleanRun, cleanScores, judge, type BenchRun, type Scores } from "./bench";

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
