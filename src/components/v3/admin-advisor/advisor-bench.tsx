"use client";

// ADMIN → BUSINESS ADVISOR → TEST BENCH (2026-11-24; stage 7 part 2). The cases, the verdict and the summary are
// lib/advisor/bench; the two buttons call actions/advisorBench. Nothing on this page reads a company's records.

import Link from "next/link";
import type { Route } from "next";
import { useRef, useState } from "react";
import { Chip, cx, useReveal } from "@/components/v3/admin-influencers/admin-ui";
import ui from "@/components/v3/admin-influencers/admin-ui.module.css";
import { runAdvisorBenchCase, scoreAdvisorBenchCase } from "@/actions/advisorBench";
import { BENCH_NOT_RUN, SCORE_MAX, SCORE_MIN, summarize, type BenchRun, type DimensionId } from "@/lib/advisor/bench";
import { ADVISOR_ADMIN_HREF, INTERNAL_TEST } from "@/lib/advisor/gate";
import { dollars, spentWords } from "@/lib/advisor/meter";
import type { MeterRead } from "@/lib/advisor/meterServer";
import { PROBLEM_WORD } from "@/lib/advisor/snapshot";
import s from "./admin-advisor.module.css";

type Case = { id: string; title: string; trade: string; kind: string; story: string; question: string | null; gold: string[]; weak: string; facts: { id: string; word: string; label: string; name: string; text: string }[] };
type Dimension = { id: DimensionId; name: string; ask: string };

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};
const SCALE = Array.from({ length: SCORE_MAX - SCORE_MIN + 1 }, (_, i) => SCORE_MIN + i);

export function AdvisorBench({ cases, runs: first, on, meter, dimensions, areaName }: { cases: Case[]; runs: BenchRun[]; on: boolean; meter: MeterRead; dimensions: Dimension[]; areaName: Record<string, string> }) {
  const rootRef = useRef<HTMLDivElement>(null);
  useReveal(rootRef);
  const [runs, setRuns] = useState<BenchRun[]>(first);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, { scores: Partial<Record<DimensionId, number>>; note: string }>>({});
  const [saved, setSaved] = useState<string | null>(null);
  const summary = summarize(runs);
  const runOf = (id: string) => runs.find((r) => r.caseId === id) ?? null;
  const put = (run: BenchRun) => setRuns((list) => [...list.filter((r) => r.caseId !== run.caseId), run]);

  /**
   * "ok": run and kept. "skip": this one case did not go through — a stuck call, the connection. "stop": nothing can
   * run now — the day's limit, the switch, not an admin. `quiet`: inside "Run all", which reports at the end.
   */
  const runOne = async (id: string, quiet = false): Promise<"ok" | "skip" | "stop"> => {
    setBusy(id);
    if (!quiet) setError(null);
    setSaved(null);
    try {
      const res = await runAdvisorBenchCase(id);
      if (!res.ok) {
        const skip = res.error === BENCH_NOT_RUN;
        if (!quiet || !skip) setError(res.error);
        return skip ? "skip" : "stop";
      }
      put(res.run);
      setDrafts((d) => ({ ...d, [id]: { scores: {}, note: "" } }));
      return "ok";
    } catch {
      if (!quiet) setError("That did not go through. Check the connection and try again.");
      return "skip";
    } finally {
      setBusy(null);
    }
  };
  // One case that does not go through must not cost the other twenty-nine (real run, 2026-11-24: "Run all" stopped
  // at the 10th case and said little). It is skipped and named at the end. Only the limit or the switch stops the
  // run — or three in a row, which is the connection, not a case.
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
    if (missed.length) setError(`${missed.length} of ${cases.length} cases did not go through: ${missed.join("; ")}. Press Run on ${missed.length === 1 ? "it" : "each of them"} to try again — the others were run and kept.`);
  };
  const draftOf = (id: string) => drafts[id] ?? { scores: runOf(id)?.scores ?? {}, note: runOf(id)?.note ?? "" };
  const setScore = (id: string, dim: DimensionId, v: number) => setDrafts((d) => ({ ...d, [id]: { ...draftOf(id), scores: { ...draftOf(id).scores, [dim]: v } } }));
  const saveScores = async (id: string) => {
    setBusy(id);
    setError(null);
    setSaved(null);
    try {
      const d = draftOf(id);
      const res = await scoreAdvisorBenchCase(id, d.scores as Record<string, number>, d.note);
      if (!res.ok) return setError(res.error);
      put(res.run);
      setSaved(id);
    } catch {
      setError("That did not go through. Check the connection and try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className={s.root} ref={rootRef} data-advisor-bench>
      <div className="page-head rv">
        <div>
          <div className="page-kicker">Business Advisor</div>
          <h1 className="page-title">Test bench</h1>
          <p className={s.hint}>
            Thirty made-up contractors, the same every time: twenty first advices and ten questions an owner asks. Each goes through the Advisor exactly as a tester&apos;s own facts and questions would. Code checks that nothing was made up; you score the rest. <Link href={ADVISOR_ADMIN_HREF as Route}>Back to the switch and the testers</Link>
          </p>
        </div>
        <Chip tone="bad">{INTERNAL_TEST}</Chip>
      </div>

      {error ? (
        <p className={s.error} role="alert" data-bench-error>
          {error}
        </p>
      ) : null}

      <section className="card rv" data-bench-summary data-bench-ready={summary.ready ? "yes" : "no"}>
        <div className={cx("card-head", ui.cardHead)}>
          <div className="card-titles">
            <div className="card-title">Where the bench stands</div>
            <div className="card-sub">The bar for your sign-off: every case run, nothing made up, and a middle score of 4 or more on each of the ten things you judge.</div>
          </div>
        </div>
        <div className={cx(ui.facts, ui.facts4, s.facts)}>
          <div className={ui.fact}>
            <div className={ui.factL}>Cases run</div>
            <div className={ui.factV} data-bench-run>
              {summary.run} of {summary.cases}
            </div>
          </div>
          <div className={ui.fact}>
            <div className={ui.factL}>Passed the automatic checks</div>
            <div className={ui.factV} data-bench-passed>
              {summary.passed}
            </div>
          </div>
          <div className={ui.fact}>
            <div className={ui.factL}>Made-up things caught</div>
            <div className={ui.factV} data-bench-critical>
              <Chip tone={summary.critical ? "bad" : "ok"}>{summary.critical}</Chip>
            </div>
          </div>
          <div className={ui.fact}>
            <div className={ui.factL}>Scored by you</div>
            <div className={ui.factV} data-bench-scored>
              {summary.scored} of {summary.cases}
            </div>
          </div>
        </div>
        <p className={s.pad} data-bench-why>
          <Chip tone={summary.ready ? "ok" : "wait"}>{summary.ready ? "At the bar" : "Not at the bar yet"}</Chip> {summary.why}
        </p>
        <div className={s.medians} data-bench-medians>
          {summary.medians.map((m) => (
            <div key={m.id} className={s.median} data-median={m.id}>
              <span>{m.name}</span>
              <b>{m.median === null ? "–" : m.median}</b>
              <small>{m.n ? `${m.n} scored` : "not scored"}</small>
            </div>
          ))}
        </div>
        <div className={s.actions}>
          <button className="btn btn-accent" type="button" disabled={busy !== null || !on || !meter.open} onClick={runAll} data-bench-run-all>
            {busy ? "Running…" : `Run all ${cases.length} cases`}
          </button>
          <span className={s.hint}>
            Uses the AI: a few cents a case, inside today&apos;s limit ({spentWords(meter.spentCents)} of {dollars(meter.ceilingCents)} spent).{" "}
            {!on ? "The Advisor's switch is off, so the bench cannot run: off stops every AI call of the Advisor." : !meter.open ? "Today's limit is reached." : "A new run of a case clears your scores for it: they were for a different answer."}
          </span>
        </div>
      </section>

      {cases.map((c, i) => {
        const run = runOf(c.id);
        const d = draftOf(c.id);
        return (
          <section className="card rv" key={c.id} data-bench-case={c.id} data-bench-state={run ? (run.verdict.pass ? "pass" : "fail") : "new"}>
            <div className={cx("card-head", ui.cardHead)}>
              <div className="card-titles">
                <div className="card-title">
                  {i + 1}. {c.title}
                </div>
                <div className="card-sub">{c.story}</div>
                {c.question ? (
                  <div className="card-sub" data-bench-question>
                    <b>The question:</b> “{c.question}”
                  </div>
                ) : null}
              </div>
              <div className={s.chips}>
                <Chip tone="bp">{c.trade}</Chip>
                <Chip tone="mute">{c.kind}</Chip>
                {c.question ? <Chip tone="bp">A question</Chip> : null}
                {run ? <Chip tone={run.verdict.pass ? "ok" : "bad"}>{run.verdict.pass ? "Passed the automatic checks" : "Failed an automatic check"}</Chip> : <Chip tone="wait">Not run</Chip>}
              </div>
            </div>
            <details className={s.pad}>
              <summary>The {c.facts.length} facts it is given</summary>
              <ul className={s.factList}>
                {c.facts.map((f) => (
                  <li key={f.id} data-fact-label={f.label}>
                    <b>{f.word}</b> {f.name}
                    {f.label === "unknown" ? "" : `: ${f.text}`}
                  </li>
                ))}
              </ul>
            </details>
            <div className={s.actions}>
              <button className="btn btn-ghost" type="button" disabled={busy !== null || !on || !meter.open} onClick={() => void runOne(c.id)} data-bench-run-case>
                {busy === c.id ? "Running…" : run ? "Run it again" : "Run this case"}
              </button>
              {run ? (
                <span className={s.hint} data-bench-meta>
                  Run {when(run.at)}
                  {run.by ? ` by ${run.by}` : ""} · {run.model ?? "no model"} · {spentWords(run.cents)} · {run.tries === 2 ? "needed a second try" : "one try"}
                </span>
              ) : null}
            </div>
            {run ? (
              <>
                <ul className={s.verdict} data-bench-checks>
                  {run.verdict.checks.map((k) => (
                    <li key={k.what} data-ok={k.ok ? "yes" : "no"}>
                      <span aria-hidden="true">{k.ok ? "✓" : "✗"}</span>
                      {k.what}
                    </li>
                  ))}
                </ul>
                {run.dropped.length ? (
                  <div className={s.pad} data-bench-dropped>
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
                <div className={s.three}>
                  <div className={s.answer} data-bench-answer>
                    <div className={s.colHead}>What the Advisor wrote</div>
                    {run.decision ? (
                      <div data-bench-decision={run.decision.caseId}>
                        <p className={s.headline}>{run.decision.answer}</p>
                        {run.decision.options.map((o) => (
                          <div key={o.name} className={s.adv}>
                            <b>{o.name}</b>
                            <small>{o.undo ? "Can be undone" : "Hard to undo"}</small>
                            <p>{o.what}</p>
                            <p>
                              <i>Can go wrong:</i> {o.risk}
                            </p>
                          </div>
                        ))}
                        <div className={s.adv}>
                          <b>First: {run.decision.first.title}</b>
                          <ul>
                            {run.decision.first.thisWeek.map((t) => (
                              <li key={t}>{t}</li>
                            ))}
                          </ul>
                          <p>
                            <i>How to decide:</i> {run.decision.rules.join(" ")}
                          </p>
                        </div>
                      </div>
                    ) : run.snapshot ? (
                      <>
                        {run.snapshot.headline ? <p className={s.headline}>{run.snapshot.headline}</p> : null}
                        {run.snapshot.advice.map((a, k) => (
                          <div key={a.title} className={s.adv}>
                            <b>
                              {k + 1}. {a.title}
                            </b>
                            <small>{areaName[a.area] ?? a.area}</small>
                            <p>{a.why}</p>
                            <ul>
                              {a.thisWeek.map((t) => (
                                <li key={t}>{t}</li>
                              ))}
                            </ul>
                            <p>
                              <i>Could be behind it:</i> {a.causes.join("; ")}
                            </p>
                            <p>
                              <i>Another way:</i> {a.alternative}
                            </p>
                          </div>
                        ))}
                      </>
                    ) : (
                      <p>{run.error === "refused" ? "Nothing: its own checks threw out both tries, so a tester would have been shown no advice." : "Nothing: the AI could not be reached or did not answer in the agreed shape."}</p>
                    )}
                  </div>
                  <div className={s.answer} data-bench-gold>
                    <div className={s.colHead}>A careful answer</div>
                    <ul>
                      {c.gold.map((g) => (
                        <li key={g}>{g}</li>
                      ))}
                    </ul>
                  </div>
                  <div className={s.answer} data-bench-weak>
                    <div className={s.colHead}>The generic answer it must beat</div>
                    <p>{c.weak}</p>
                  </div>
                </div>
                <div className={s.scores} data-bench-scores>
                  <div className={s.colHead}>Your scores for this answer: 1 is poor, 5 is excellent</div>
                  {dimensions.map((dim) => (
                    <div className={s.scoreRow} key={dim.id} data-score-row={dim.id}>
                      <div>
                        <b>{dim.name}</b>
                        <small>{dim.ask}</small>
                      </div>
                      <div className={s.scale} role="radiogroup" aria-label={dim.name}>
                        {SCALE.map((v) => (
                          <button key={v} type="button" role="radio" aria-checked={d.scores[dim.id] === v} className={cx(s.scoreBtn, d.scores[dim.id] === v && s.scoreOn)} onClick={() => setScore(c.id, dim.id, v)} data-score={v}>
                            {v}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                  <label className={s.noteField}>
                    <span>A note for yourself (optional)</span>
                    <textarea value={d.note} maxLength={1000} onChange={(e) => setDrafts((all) => ({ ...all, [c.id]: { ...draftOf(c.id), note: e.target.value } }))} data-bench-note />
                  </label>
                  <div className={s.actions}>
                    <button className="btn btn-accent" type="button" disabled={busy !== null || !Object.keys(d.scores).length} onClick={() => void saveScores(c.id)} data-bench-save>
                      Save my scores
                    </button>
                    {saved === c.id ? (
                      <span className={s.hint} role="status" data-bench-saved>
                        Saved.
                      </span>
                    ) : null}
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
