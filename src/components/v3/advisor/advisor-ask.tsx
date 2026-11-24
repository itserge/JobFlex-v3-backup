"use client";

// BUSINESS ADVISOR · "ASK ME A QUESTION" (2026-11-24, stage 9). The owner types or says a decision they are weighing;
// what comes back is laid out as a decision: the answer, what it turns on, what is still missing, the choices (one of
// them undoable), what to do first, and a rule for deciding. The rules are lib/advisor/decision; the card only shows
// what the server hands it. One action is called here, askAdvisor, and the one that keeps a tapped answer.

import Link from "next/link";
import type { Route } from "next";
import { useState, useTransition } from "react";
import { answerAdvisorQuestion, askAdvisor } from "@/actions/advisor";
import { CASES, CASE_IDS, GENERAL_ANSWER, QUESTION_MAX, type DecisionView } from "@/lib/advisor/decision";
import { BACKED, FACT_WORD, REASONED, REASONED_VIEW, SOURCE_STALE } from "@/lib/advisor/snapshot";
import { MIC_WORDS, TAKE_MAX_SECONDS, clock, joinWords } from "@/lib/advisor/voice";
import s from "./advisor.module.css";
import { useAdvisorMic } from "./use-advisor-mic";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
type Shown = DecisionView & { madeLabel: string };

export function AdvisorAsk({ initial, onAnswered }: { initial: Shown | null; onAnswered: (a: { topic: string; ask: string; text: string }) => void }) {
  const [decision, setDecision] = useState<Shown | null>(initial);
  const [words, setWords] = useState("");
  const [spoken, setSpoken] = useState(false);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const mic = useAdvisorMic((heard) => {
    setWords((typed) => joinWords(typed, heard).slice(0, QUESTION_MAX));
    setSpoken(true);
    setError(null);
  }, "The Business Advisor (your question)");
  const typing = (text: string) => {
    setWords(text);
    if (!text.trim()) {
      setSpoken(false);
      mic.rest();
    }
  };
  const ask = () =>
    start(async () => {
      setError(null);
      setNote(null);
      try {
        const res = await askAdvisor(words, spoken ? "voice" : "text");
        if (!res.ok) return setError(res.error);
        setDecision(res.decision);
        setWords("");
        setSpoken(false);
        mic.rest();
      } catch {
        setError("That did not go through. Check the connection and try again.");
      }
    });
  const answer = (topic: string, option: string) =>
    start(async () => {
      setError(null);
      try {
        const res = await answerAdvisorQuestion(topic, option);
        if (!res.ok) return setError(res.error);
        onAnswered({ topic: res.topic, ask: res.ask, text: res.text });
        setDecision((d) => (d ? { ...d, ask: null, missing: d.missing.filter((m) => m.topic !== res.topic) } : d));
        setNote("Saved. Ask your question again and I will use it.");
      } catch {
        setError("That did not go through. Check the connection and try again.");
      }
    });

  return (
    <section className={s.card} id="advisor-ask" data-advisor-ask data-asked={decision ? "yes" : "no"} aria-busy={busy}>
      <div className={s.cardHead}>
        <h2>Ask me a question</h2>
        <span className={s.sub}>A decision you are weighing</span>
      </div>
      <div className={s.chips} data-ask-examples>
        {CASE_IDS.map((id) => (
          <button key={id} className={s.chip} type="button" disabled={busy} onClick={() => typing(CASES[id].example)} data-ask-example={id}>
            {CASES[id].example}
          </button>
        ))}
      </div>
      <div className={s.mic} data-ask-mic data-mic-state={mic.state}>
        {mic.state === "recording" ? (
          <>
            <span className={s.recDot} aria-hidden="true" />
            <div className={s.micText}>
              <b>Recording</b>
              <span data-mic-clock>
                {clock(mic.seconds)} of {clock(TAKE_MAX_SECONDS)}
              </span>
            </div>
            <button className={cx(s.btn, s.primary)} type="button" onClick={mic.stop} data-mic-stop>
              Stop — I&apos;m done
            </button>
            <button className={s.quiet} type="button" onClick={mic.cancel} data-mic-cancel>
              Cancel
            </button>
          </>
        ) : mic.state === "processing" ? (
          <>
            <span className={s.spin} aria-hidden="true" />
            <div className={s.micText}>
              <b>{MIC_WORDS.processing}</b>
              <span>This takes a few seconds.</span>
            </div>
          </>
        ) : mic.state === "asking" ? (
          <>
            <div className={s.micText}>
              <b>Allow the microphone</b>
              <span>{MIC_WORDS.asking}</span>
            </div>
            <button className={s.quiet} type="button" onClick={mic.cancel} data-mic-cancel>
              Cancel
            </button>
          </>
        ) : mic.state === "failed" ? (
          <>
            <div className={s.micText}>
              <b>Your recording is still here</b>
              <span>It was not turned into text yet.</span>
            </div>
            <button className={cx(s.btn, s.primary)} type="button" onClick={mic.retry} data-mic-retry>
              Try again
            </button>
            <button className={s.quiet} type="button" onClick={mic.discard} data-mic-discard>
              Discard it
            </button>
          </>
        ) : mic.state === "unsupported" ? (
          <div className={s.micText}>
            <b>Type it below</b>
            <span>{MIC_WORDS.unsupported}</span>
          </div>
        ) : (
          <>
            <button className={cx(s.micBtn, s.micSmall)} type="button" disabled={busy} onClick={mic.start} aria-label="Record your question" data-mic-start>
              <svg className={s.ic} viewBox="0 0 24 24" aria-hidden="true">
                <path d="M9 3.5h6v10H9z" />
                <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M8.5 21h7" />
              </svg>
            </button>
            <div className={s.micText}>
              <b>Tap and ask it out loud</b>
              <span>Or type it below — both work the same.</span>
            </div>
          </>
        )}
      </div>
      {mic.message && mic.state !== "processing" && mic.state !== "asking" && mic.state !== "unsupported" ? (
        <p className={mic.trouble ? s.error : s.noteOk} role={mic.trouble ? "alert" : "status"} data-mic-message>
          {mic.message}
        </p>
      ) : null}
      <label className={s.field}>
        <span>{mic.state === "heard" ? "What I heard — fix anything" : "Your question"}</span>
        <textarea className={s.textarea} value={words} maxLength={QUESTION_MAX} disabled={busy} onChange={(e) => typing(e.target.value)} placeholder="For example: Should I hire a third crew? We are booked a month out." data-ask-words />
      </label>
      {busy ? (
        <div className={s.thinking} role="status" data-ask-thinking>
          <span className={s.spin} aria-hidden="true" />
          <span>Thinking it through. This can take up to a minute.</span>
        </div>
      ) : null}
      {error ? (
        <p className={s.error} role="alert" data-ask-error>
          {error}
        </p>
      ) : note ? (
        <p className={s.noteOk} role="status" data-ask-note>
          {note}
        </p>
      ) : null}
      <div className={s.actions}>
        <button className={cx(s.btn, s.primary)} type="button" disabled={busy || words.trim().length < 8} onClick={ask} data-ask-send>
          {busy ? "Working…" : "Ask"}
        </button>
        <span className={s.fine}>The AI is sent your question, what you told me and JobFlex&apos;s counts and totals — never your company&apos;s name, a client or a record. Nothing in JobFlex is changed.</span>
      </div>

      {decision ? (
        <div className={s.decision} data-ask-decision data-case={decision.caseId}>
          <div className={s.asked}>
            <span className={s.lab}>You asked · {decision.madeLabel}</span>
            <p data-ask-question>“{decision.question}”</p>
            {decision.page ? (
              <span className={s.kind} data-ask-page={decision.page}>
                Asked about a {decision.page} — read from JobFlex
              </span>
            ) : null}
            <span className={cx(s.kind, decision.deep ? s.kindSource : undefined)} data-ask-case>
              {decision.deep ? decision.caseTitle : GENERAL_ANSWER}
            </span>
          </div>
          <div className={s.aHero} data-ask-answer>
            <span className={s.lab}>My answer</span>
            <p>{decision.answer}</p>
          </div>
          {decision.assumes ? (
            <div className={cx(s.note, s.noteWarn)} data-ask-assumes>
              <span className={s.lab}>What your question takes for granted</span>
              {decision.assumes}
            </div>
          ) : null}
          <div data-ask-matters>
            <span className={s.lab}>What this turns on</span>
            <div className={s.based}>
              {decision.matters.map((b) => (
                <span className={s.src} key={`${b.label}:${b.name}`} data-src={b.label}>
                  <b>{FACT_WORD[b.label]}</b>
                  {b.name}
                  {b.label === "unknown" ? "" : `: ${b.text}`}
                </span>
              ))}
            </div>
          </div>
          {decision.missing.length ? (
            <div data-ask-missing>
              <span className={s.lab}>What I still need to know to be surer</span>
              <ul className={s.list}>
                {decision.missing.map((m) => (
                  <li key={m.topic} data-missing={m.topic}>
                    {m.name}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {decision.ask ? (
            <div className={s.ask} data-ask-question-card={decision.ask.topic}>
              <span className={s.lab}>Answer this one and ask again</span>
              <b>{decision.ask.ask}</b>
              {decision.ask.why ? <span>{decision.ask.why}</span> : null}
              <div className={s.chips}>
                {decision.ask.options.map((o) => (
                  <button key={o} className={s.chip} type="button" disabled={busy} onClick={() => answer(decision.ask!.topic, o)} data-ask-answer-option={o}>
                    {o}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          <div data-ask-causes>
            <span className={s.lab}>What could be behind it</span>
            <ul className={s.list}>
              {decision.causes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
          <div data-ask-options>
            <span className={s.lab}>Your choices</span>
            <div className={s.opts}>
              {decision.options.map((o) => (
                <article className={s.opt} key={o.name} data-ask-option data-undo={o.undo ? "yes" : "no"}>
                  <div className={s.optHead}>
                    <b>{o.name}</b>
                    <span className={cx(s.kind, o.undo ? s.kindSource : undefined)}>{o.undo ? "Can be undone" : "Hard to undo"}</span>
                  </div>
                  <p>{o.what}</p>
                  {o.cost ? (
                    <p>
                      <i>Needs:</i> {o.cost}
                    </p>
                  ) : null}
                  <p>
                    <i>Can go wrong:</i> {o.risk}
                  </p>
                  <p>
                    <i>Better when:</i> {o.bestWhen}
                  </p>
                </article>
              ))}
            </div>
          </div>
          <div className={s.adv} data-ask-first data-tone="growth">
            <div className={s.advTop}>
              <span className={s.advArea}>What I would do first</span>
            </div>
            <div className={s.advBody}>
              <p className={s.advTitle} data-ask-first-title>
                {decision.first.title}
              </p>
              <p>{decision.first.why}</p>
              <ul className={s.todo}>
                {decision.first.thisWeek.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
              {decision.first.where ? (
                <div className={s.where}>
                  <span className={s.lab}>Where in JobFlex</span>
                  <Link href={decision.first.where.href as Route} className={s.pill} data-ask-where>
                    {decision.first.where.name}
                  </Link>
                </div>
              ) : null}
            </div>
          </div>
          <div data-ask-rules>
            <span className={s.lab}>How to decide</span>
            <ul className={s.rules}>
              {decision.rules.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </div>
          {decision.wouldChange ? (
            <div className={s.more} data-ask-change>
              <div>
                <span className={s.lab}>What would change my answer</span>
                <p>{decision.wouldChange}</p>
              </div>
            </div>
          ) : null}
          <div data-ask-kind={decision.sources.length ? "source" : "reasoned"}>
            <span className={cx(s.kind, decision.sources.length ? s.kindSource : undefined)}>{decision.sources.length ? BACKED : REASONED}</span>
            {decision.sources.map((x) => (
              <div className={s.srcBox} key={x.key} data-ask-source={x.key} data-stale={x.stale ? "yes" : "no"}>
                <a href={x.url} target="_blank" rel="noopener noreferrer">
                  {x.publisher} · {x.title}
                </a>
                <blockquote>“{x.quote}”</blockquote>
                <p>
                  <b>Applies to:</b> {x.appliesTo} <b>Limits:</b> {x.limits}
                </p>
                <small>
                  Grade {x.grade}
                  {x.checkedLabel ? ` · quotation found on its page ${x.checkedLabel}` : ""}
                </small>
                {x.stale ? <p className={s.error}>{SOURCE_STALE}</p> : null}
              </div>
            ))}
          </div>
          <p className={s.fine}>{REASONED_VIEW}</p>
        </div>
      ) : null}
    </section>
  );
}
