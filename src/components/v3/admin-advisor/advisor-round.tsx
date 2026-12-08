"use client";

// ADMIN → BUSINESS ADVISOR → TEST ROUND & QA REPORT (2026-11-24, stage 13 part 2). The tests, the report and the
// known limits are lib/advisor/round; the one button calls actions/advisorRound. Nothing here asks the AI.

import Link from "next/link";
import type { Route } from "next";
import { useRef, useState, useTransition } from "react";
import { Chip, cx, useReveal } from "@/components/v3/admin-influencers/admin-ui";
import ui from "@/components/v3/admin-influencers/admin-ui.module.css";
import { markAdvisorRoundTest } from "@/actions/advisorRound";
import type { BenchSummary } from "@/lib/advisor/bench";
import { ADVISOR_ADMIN_HREF, INTERNAL_TEST } from "@/lib/advisor/gate";
import { KNOWN_LIMITS, NOTE_MAX, QA_REPORT, REPORT_WORD, ROUND_GROUP_NAME, ROUND_STATUS_WORD, ROUND_TESTS, reportStatus, roundSummary, statusOf, type Round, type RoundGroup, type RoundStatus } from "@/lib/advisor/round";
import s from "./admin-advisor.module.css";

const GROUPS: RoundGroup[] = ["lock", "first", "advice", "float", "safety", "later"];
const TONE: Record<RoundStatus, "ok" | "bad" | "wait" | "mute"> = { pass: "ok", fail: "bad", open: "wait", na: "mute" };
const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};

export function AdvisorRound({ round: first, bench, on, testers }: { round: Round; bench: BenchSummary; on: boolean; testers: number }) {
  const rootRef = useRef<HTMLDivElement>(null);
  useReveal(rootRef);
  const [round, setRound] = useState(first);
  const [notes, setNotes] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(first.results).map(([id, r]) => [id, r.note])));
  const [busy, start] = useTransition();
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sum = roundSummary(round);
  const mark = (id: string, status: RoundStatus) =>
    start(async () => {
      setError(null);
      setSaving(id);
      try {
        const res = await markAdvisorRoundTest(id, status, notes[id] ?? "");
        if (!res.ok) setError(res.error);
        else setRound(res.round);
      } catch {
        setError("That did not save. Check the connection and try again.");
      } finally {
        setSaving(null);
      }
    });

  return (
    <div className={s.root} ref={rootRef} data-advisor-round>
      <div className="page-head rv">
        <div>
          <div className="page-kicker">Business Advisor</div>
          <h1 className="page-title">Test round &amp; QA report</h1>
          <p className={s.hint}>
            Every blocking test from your prompt, in steps to follow on jobflex.app. Each says what the automated checks already proved — on a local copy, with a stand-in for the AI — and you mark what you saw. Only you mark a test passed, and the release stays your decision. <Link href={ADVISOR_ADMIN_HREF as Route}>Back to the switch and the testers</Link>
          </p>
        </div>
        <Chip tone="bad">{INTERNAL_TEST}</Chip>
      </div>

      {error ? (
        <p className={s.error} role="alert" data-round-error>
          {error}
        </p>
      ) : null}

      <section className="card rv" data-round-report data-round-ready={sum.ready ? "yes" : "no"}>
        <div className={cx("card-head", ui.cardHead)}>
          <div className="card-titles">
            <div className="card-title">QA report</div>
            <div className="card-sub">What the prompt asks to be shown before any release, and where each stands.</div>
          </div>
          <Chip tone={sum.ready ? "ok" : sum.failed ? "bad" : "wait"}>{sum.ready ? "Every test passed" : sum.failed ? "A test failed" : "Round not finished"}</Chip>
        </div>
        <div className={cx(s.medians, s.roundCounts)} data-round-counts>
          <div className={s.median}>
            <span>Your round</span>
            <b data-round-passed>
              {sum.passed} of {sum.due}
            </b>
            <small>passed · {sum.failed} failed · {sum.open} not tried</small>
          </div>
          <div className={s.median}>
            <span>Test bench</span>
            <b data-round-bench>
              {bench.run} of {bench.cases}
            </b>
            <small>
              run · {bench.critical} made up · {bench.scored} scored
            </small>
          </div>
          <div className={s.median}>
            <span>The switch</span>
            <b data-round-switch>{on ? "On" : "Off"}</b>
            <small>
              {testers} {testers === 1 ? "tester" : "testers"} on the list
            </small>
          </div>
        </div>
        <p className={s.pad} data-round-why>
          <b>{sum.why}</b> {bench.why}
        </p>
        <ul className={s.verdict} data-round-items>
          {QA_REPORT.map((item) => {
            const st = reportStatus(round, item);
            return (
              <li key={item.id} data-ok={st === "shown" ? "yes" : st === "failed" ? "no" : "wait"} data-report={item.id} data-report-status={st}>
                <span aria-hidden="true">{st === "shown" ? "✓" : st === "failed" ? "✗" : "…"}</span>
                <span>
                  <b>{item.what}</b> — {REPORT_WORD[st]} ({item.tests.join(", ")}). <i>Already proved:</i> {item.proved}
                </span>
              </li>
            );
          })}
        </ul>
        <div className={s.pad} data-round-limits>
          <div className={s.colHead}>Known limits and open issues</div>
          <ul className={cx(s.list, s.listNo)}>
            {KNOWN_LIMITS.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </div>
      </section>

      {GROUPS.map((g) => (
        <section className="card rv" key={g} data-round-group={g}>
          <div className={cx("card-head", ui.cardHead)}>
            <div className="card-titles">
              <div className="card-title">{ROUND_GROUP_NAME[g]}</div>
            </div>
          </div>
          {ROUND_TESTS.filter((t) => t.group === g).map((t) => {
            const st = statusOf(round, t.id);
            const r = round.results[t.id];
            return (
              <div className={cx(s.pad, s.roundTest)} key={t.id} data-round-test={t.id} data-round-status={st}>
                <div className={cx(s.chips, s.roundHead)}>
                  <span className={s.checkId}>{t.id}</span>
                  <Chip tone={TONE[st]}>{ROUND_STATUS_WORD[st]}</Chip>
                  {t.realAi ? <Chip tone="bp">Uses the real AI</Chip> : null}
                </div>
                <p>
                  <b>{t.what}</b>
                </p>
                {t.later ? (
                  <p className={s.how} data-round-later>
                    {t.later}
                  </p>
                ) : (
                  <>
                    <ol className={s.list}>
                      {t.steps.map((x) => (
                        <li key={x}>{x}</li>
                      ))}
                    </ol>
                    <p>
                      <i>You should see:</i> {t.expect}
                    </p>
                  </>
                )}
                <p className={s.how}>
                  <i>Already proved:</i> {t.proved}
                </p>
                {t.later ? null : (
                  <>
                    <label className={s.noteField}>
                      <span>Your note</span>
                      <textarea value={notes[t.id] ?? ""} maxLength={NOTE_MAX} rows={2} onChange={(e) => setNotes((n) => ({ ...n, [t.id]: e.target.value }))} data-round-note />
                    </label>
                    <div className={s.actions}>
                      <button className="btn btn-accent" type="button" disabled={busy} onClick={() => mark(t.id, "pass")} data-round-mark="pass">
                        Passed
                      </button>
                      <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => mark(t.id, "fail")} data-round-mark="fail">
                        Failed
                      </button>
                      <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => mark(t.id, "open")} data-round-mark="open">
                        Not tried yet
                      </button>
                      {saving === t.id ? <span className={s.hint}>Saving…</span> : r ? <span className={s.hint} data-round-when>Marked {when(r.at)}{r.by ? ` by ${r.by}` : ""}</span> : null}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}
