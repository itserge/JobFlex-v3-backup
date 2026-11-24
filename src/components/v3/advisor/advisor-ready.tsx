"use client";

// BUSINESS ADVISOR · READY TO GROW? (2026-11-24, stage 10 part 2). Shown when growing is one of the company's focus
// goals. The verdict is lib/advisor/readiness, run right here on the owner's tapped answers — plain code, no AI, no
// score — so a tap shows at once. One action is called: the one that keeps a tapped answer (answerAdvisorQuestion).

import Link from "next/link";
import type { Route } from "next";
import { useState, useTransition } from "react";
import { answerAdvisorQuestion } from "@/actions/advisor";
import { readiness, type Answers, type AreaState, type Pace } from "@/lib/advisor/readiness";
import { TOPICS, isTopic, topicOptions } from "@/lib/advisor/snapshot";
import s from "./advisor.module.css";

const STATE_WORD: Record<AreaState, string> = { ok: "Ready", gap: "A gap", unknown: "Not known yet" };

export function AdvisorReady({ answers, pace, onAnswered }: { answers: { topic: string; text: string }[]; pace: Pace; onAnswered: (a: { topic: string; ask: string; text: string }) => void }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const given: Answers = {};
  for (const a of answers) if (isTopic(a.topic)) given[a.topic] = a.text;
  const r = readiness(given, pace);
  const next = r.missing[0] ?? null;
  const answer = (topic: string, option: string) =>
    start(async () => {
      setError(null);
      try {
        const res = await answerAdvisorQuestion(topic, option);
        if (!res.ok) return setError(res.error);
        onAnswered({ topic: res.topic, ask: res.ask, text: res.text });
      } catch {
        setError("That did not go through. Check the connection and try again.");
      }
    });

  return (
    <section className={s.card} id="advisor-ready" data-advisor-ready data-verdict={r.verdict} aria-busy={busy}>
      <div className={s.cardHead}>
        <h2>Ready to grow?</h2>
        <span className={s.sub}>From your answers, worked out by plain code — not by AI</span>
      </div>
      <div className={s.verdict} data-tone={r.verdict} data-ready-verdict>
        <b>{r.head}</b>
        <span>{r.line}</span>
      </div>
      <ul className={s.readyRows} data-ready-areas>
        {r.areas.map((x) => (
          <li key={x.id} data-ready-area={x.id} data-state={x.state}>
            <span className={s.readyName}>{x.name}</span>
            <span className={s.readyState}>{STATE_WORD[x.state]}</span>
            <span className={s.readyWhy}>{x.why}</span>
          </li>
        ))}
      </ul>
      {next ? (
        <div className={s.ask} data-ready-question={next}>
          <span className={s.lab}>{r.missing.length === 1 ? "One question and I can tell you" : `Question 1 of ${r.missing.length} I still need`}</span>
          <b>{TOPICS[next].ask}</b>
          <div className={s.chips}>
            {topicOptions(next).map((o) => (
              <button key={o} className={s.chip} type="button" disabled={busy} onClick={() => answer(next, o)} data-ready-answer={o}>
                {o}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {error ? (
        <p className={s.error} role="alert" data-ready-error>
          {error}
        </p>
      ) : null}
      {r.breaksFirst ? (
        <div data-ready-breaks>
          <span className={s.lab}>What would break first if the work doubled</span>
          <p>{r.breaksFirst}</p>
        </div>
      ) : null}
      {r.fixFirst ? (
        <div className={s.readyFix} data-ready-fix>
          <span className={s.lab}>Fix this before spending on more leads or people</span>
          <p>{r.fixFirst.text}</p>
          {r.fixFirst.where ? (
            <Link className={s.chip} href={r.fixFirst.where.href as Route} data-ready-where>
              {r.fixFirst.where.name}
            </Link>
          ) : null}
        </div>
      ) : null}
      {r.pace ? (
        <p className={s.readyPace} data-ready-pace>
          <b>Calculated</b> {r.pace}
        </p>
      ) : null}
      <p className={s.fine} data-ready-note>
        It looks at five things you told me, not at your JobFlex records yet, and it gives no score. To talk it through, ask me “Am I ready to grow the business?” below.
      </p>
    </section>
  );
}
