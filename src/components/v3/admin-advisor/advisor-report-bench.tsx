"use client";

// ADMIN → BUSINESS ADVISOR → TEST BENCH · THE HEALTH REPORT'S CASES (2026-11-26, stage 14 part 2b). Seven made-up
// companies put through "Write my health report" as a tester's would go. The cases and the verdict are
// lib/advisor/reportBench; the button calls actions/advisorBench runAdvisorReportCase. Kept apart from the thirty
// cases above: running these never clears a score there, and they are not part of that bar.

import { useState } from "react";
import { Chip, cx } from "@/components/v3/admin-influencers/admin-ui";
import ui from "@/components/v3/admin-influencers/admin-ui.module.css";
import { runAdvisorReportCase } from "@/actions/advisorBench";
import { BENCH_NOT_RUN } from "@/lib/advisor/bench";
import type { MeterRead } from "@/lib/advisor/meterServer";
import { spentWords } from "@/lib/advisor/meter";
import { URGENCY_WORD } from "@/lib/advisor/report";
import { summarizeReports, type ReportRun } from "@/lib/advisor/reportBench";
import { PROBLEM_WORD } from "@/lib/advisor/snapshot";
import s from "./admin-advisor.module.css";

type Case = { id: string; title: string; why: string; story: string; trade: string; compares: boolean; gold: string[]; facts: number };

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};

export function AdvisorReportBench({ cases, runs: first, on, meter, areaName }: { cases: Case[]; runs: ReportRun[]; on: boolean; meter: MeterRead; areaName: Record<string, string> }) {
  const [runs, setRuns] = useState<ReportRun[]>(first);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const summary = summarizeReports(runs);
  const runOf = (id: string) => runs.find((r) => r.caseId === id) ?? null;

  const runOne = async (id: string, quiet = false): Promise<"ok" | "skip" | "stop"> => {
    setBusy(id);
    if (!quiet) setError(null);
    try {
      const res = await runAdvisorReportCase(id);
      if (!res.ok) {
        const skip = res.error === BENCH_NOT_RUN;
        if (!quiet || !skip) setError(res.error);
        return skip ? "skip" : "stop";
      }
      setRuns((list) => [...list.filter((r) => r.caseId !== res.run.caseId), res.run]);
      return "ok";
    } catch {
      if (!quiet) setError("That did not go through. Check the connection and try again.");
      return "skip";
    } finally {
      setBusy(null);
    }
  };
  const runAll = async () => {
    setError(null);
    const missed: string[] = [];
    let inRow = 0;
    for (const c of cases) {
      const r = await runOne(c.id, true);
      if (r === "stop") return;
      inRow = r === "skip" ? inRow + 1 : 0;
      if (r === "skip") missed.push(c.title);
      if (inRow >= 3) return setError(`Three cases in a row did not go through, so the run stopped at “${c.title}”. Check the connection, then press Run all again.`);
    }
    if (missed.length) setError(`${missed.length} of ${cases.length} report cases did not go through: ${missed.join("; ")}. Press Run on ${missed.length === 1 ? "it" : "each of them"} to try again — the others were run and kept.`);
  };

  return (
    <div className={s.root} data-report-bench>
      <section className="card" data-rb-summary>
        <div className={cx("card-head", ui.cardHead)}>
          <div className="card-titles">
            <div className="card-title">The health report&apos;s cases</div>
            <div className="card-sub">Seven of the made-up companies above, put through “Write my health report” exactly as a tester&apos;s would go. Code checks that nothing was made up, that there are three priorities, the first one where the case needs it, and what must and must not be said. These are kept apart from the thirty cases: running them never clears a score above, and they are not part of that bar.</div>
          </div>
          <div className={s.actions}>
            <button className="btn btn-accent" type="button" disabled={busy !== null || !on || !meter.open} onClick={() => void runAll()} data-rb-run-all>
              {busy ? "Running…" : `Run all ${cases.length} report cases`}
            </button>
          </div>
        </div>
        <div className={cx(ui.facts, ui.facts4, s.facts)}>
          <div className={ui.fact}>
            <div className={ui.factL}>Cases run</div>
            <div className={ui.factV} data-rb-run>
              {summary.run} of {summary.cases}
            </div>
          </div>
          <div className={ui.fact}>
            <div className={ui.factL}>Passed the automatic checks</div>
            <div className={ui.factV} data-rb-passed>
              {summary.passed}
            </div>
          </div>
          <div className={ui.fact}>
            <div className={ui.factL}>Made-up things caught</div>
            <div className={ui.factV} data-rb-critical>
              {summary.critical}
            </div>
          </div>
          <div className={ui.fact}>
            <div className={ui.factL}>A case costs</div>
            <div className={ui.factV}>A few cents</div>
          </div>
        </div>
        {error ? (
          <p className={s.error} role="alert" data-rb-error>
            {error}
          </p>
        ) : null}
      </section>

      {cases.map((c, i) => {
        const run = runOf(c.id);
        const r = run?.report ?? null;
        return (
          <section className="card" key={c.id} data-rb-case={c.id} data-rb-state={run ? (run.verdict.pass ? "pass" : "fail") : "new"}>
            <div className={cx("card-head", ui.cardHead)}>
              <div className="card-titles">
                <div className="card-title">
                  R{i + 1}. {c.title}
                </div>
                <div className="card-sub">{c.why}</div>
                <div className="card-sub">{c.story}</div>
              </div>
              <div className={s.chips}>
                <Chip tone="bp">{c.trade}</Chip>
                <Chip tone="mute">Health report</Chip>
                {c.compares ? <Chip tone="bp">Two periods</Chip> : null}
                {run ? <Chip tone={run.verdict.pass ? "ok" : "bad"}>{run.verdict.pass ? "Passed the automatic checks" : "Failed an automatic check"}</Chip> : <Chip tone="wait">Not run</Chip>}
              </div>
            </div>
            <div className={s.actions}>
              <button className="btn btn-ghost" type="button" disabled={busy !== null || !on || !meter.open} onClick={() => void runOne(c.id)} data-rb-run-case>
                {busy === c.id ? "Running…" : run ? "Run it again" : "Run this case"}
              </button>
              <span className={s.hint}>{c.facts} facts</span>
              {run ? (
                <span className={s.hint} data-rb-meta>
                  Run {when(run.at)}
                  {run.by ? ` by ${run.by}` : ""} · {run.model ?? "no model"} · {spentWords(run.cents)} · {run.tries === 2 ? "needed a second try" : "one try"}
                </span>
              ) : null}
            </div>
            {run ? (
              <>
                <ul className={s.verdict} data-rb-checks>
                  {run.verdict.checks.map((k) => (
                    <li key={k.what} data-ok={k.ok ? "yes" : "no"}>
                      <span aria-hidden="true">{k.ok ? "✓" : "✗"}</span>
                      {k.what}
                    </li>
                  ))}
                </ul>
                {run.dropped.length ? (
                  <div className={s.pad} data-rb-dropped>
                    <div className={s.colHead}>Thrown out by its own checks ({run.dropped.length})</div>
                    <ul className={s.factList}>
                      {run.dropped.map((x, k) => (
                        <li key={`${k}:${x.what}`}>
                          <b>{PROBLEM_WORD[x.why]}</b> “{x.what}”
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <div className={s.two}>
                  <div className={s.answer} data-rb-answer>
                    <div className={s.colHead}>What the Advisor wrote</div>
                    {r ? (
                      <>
                        {r.summary ? <p className={s.headline}>{r.summary}</p> : null}
                        {r.priorities.map((p, k) => (
                          <div key={p.title} className={s.adv} data-rb-priority={k + 1}>
                            <b>
                              {k + 1}. {p.title}
                            </b>
                            <small>{areaName[p.area] ?? p.area}</small>
                            <p>{p.why}</p>
                            {p.firstStep ? (
                              <p>
                                <i>First step:</i> {p.firstStep}
                              </p>
                            ) : null}
                          </div>
                        ))}
                        {r.areas.map((a) => (
                          <div key={a.id} className={s.adv} data-rb-area={a.id}>
                            <b>{areaName[a.id] ?? a.id}</b>
                            <small>{a.urgency ? URGENCY_WORD[a.urgency] : "No urgency given"}</small>
                            {a.strengths.length ? (
                              <p>
                                <i>Working:</i> {a.strengths.join(" ")}
                              </p>
                            ) : null}
                            {a.weaknesses.length ? (
                              <p>
                                <i>Risk:</i> {a.weaknesses.join(" ")}
                              </p>
                            ) : null}
                            {a.next ? (
                              <p>
                                <i>Next:</i> {a.next}
                              </p>
                            ) : null}
                          </div>
                        ))}
                        {r.plan7.length ? (
                          <div className={s.adv}>
                            <b>The next 7 days</b>
                            <ul>
                              {r.plan7.map((t) => (
                                <li key={t}>{t}</li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                      </>
                    ) : (
                      <p>{run.error === "refused" ? "Nothing: its own checks threw out both tries, so a tester would have been shown no report." : "Nothing: the AI could not be reached or did not answer in the agreed shape."}</p>
                    )}
                  </div>
                  <div className={s.answer} data-rb-gold>
                    <div className={s.colHead}>A careful report&apos;s top three</div>
                    <ol>
                      {c.gold.map((g) => (
                        <li key={g}>{g}</li>
                      ))}
                    </ol>
                  </div>
                </div>
              </>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}
