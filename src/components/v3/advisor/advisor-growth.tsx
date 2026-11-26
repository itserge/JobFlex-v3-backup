"use client";

// BUSINESS ADVISOR · THE GROWTH TAB (2026-11-26, stage 15 part 1 — an internal test). The Scaling Readiness Report's
// first part: the owner's target, where the business is in the same measure, what reaching it takes at three paces,
// and — below — Ready to grow?, moved here from My business. Every figure is lib/advisor/growth, run right here on
// the server's inputs and the owner's tapped answers: plain code, no AI, no score. One action is called to keep the
// target (saveAdvisorGrowth); Ready to grow keeps its own.

import { useState, useTransition } from "react";
import { saveAdvisorGrowth } from "@/actions/advisor";
import { GROWTH_INTRO, MEASURES, PACE_RULE, TARGET_MAX, TARGET_MIN, growthView, type MeasureId } from "@/lib/advisor/growth";
import { money } from "@/lib/advisor/numbers";
import { readiness, type Answers, type Pace } from "@/lib/advisor/readiness";
import type { GrowthInput } from "@/lib/advisor/server";
import { FACT_WORD, isTopic, type ToldFact } from "@/lib/advisor/snapshot";
import { AdvisorReady } from "./advisor-ready";
import s from "./advisor.module.css";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export function AdvisorGrowth({ input, answers, pace, hidden, onAnswered }: { input: GrowthInput | null; answers: { topic: string; text: string }[]; pace: Pace; hidden: boolean; onAnswered: (a: { topic: string; ask: string; text: string }) => void }) {
  const [record, setRecord] = useState(input?.record ?? null);
  const [measure, setMeasure] = useState<MeasureId | null>(input?.record.measure ?? null);
  const [amount, setAmount] = useState(input?.record.amount ? String(input.record.amount) : "");
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // The owner's answers as the page holds them now: a tap on Ready to grow changes the paces at once.
  const given: Answers = {};
  for (const a of answers) if (isTopic(a.topic)) given[a.topic] = a.text;
  const told: ToldFact[] = input ? [...input.told.filter((t) => !t.key.startsWith("q.")), ...answers.filter((a) => isTopic(a.topic)).map((a) => ({ key: `q.${a.topic}`, text: a.text, value: null }))] : [];
  const view = input && record ? growthView(record, input.nums, told, readiness(given, pace), input.disagree) : null;

  const save = () =>
    start(async () => {
      setError(null);
      setSaved(false);
      try {
        const res = await saveAdvisorGrowth({ measure: measure ?? "", amount });
        if (!res.ok) return setError(res.error);
        setRecord(res.record);
        setSaved(true);
      } catch {
        setError("That did not go through. Check the connection and try again.");
      }
    });

  return (
    <div className={s.tabPart} hidden={hidden} data-advisor-growth>
      <section className={s.card} data-growth aria-busy={busy}>
        <div className={s.cardHead}>
          <h2>Growth</h2>
          <span className={s.sub}>Worked out by plain code — not by AI</span>
        </div>
        <p className={s.sub} data-growth-intro>
          {GROWTH_INTRO}
        </p>
        {!input ? (
          <p className={s.note} data-growth-none>
            I could not read your figures just now. Nothing was changed; open this tab again in a moment.
          </p>
        ) : (
          <>
            <div className={s.gForm} data-growth-form>
              <span className={s.lab}>Your target counts</span>
              <div className={s.chips} role="radiogroup" aria-label="What your target counts">
                {MEASURES.map((m) => (
                  <button key={m.id} type="button" role="radio" aria-checked={measure === m.id} className={cx(s.chip, measure === m.id && s.chipOn)} onClick={() => setMeasure(m.id)} title={m.line} data-growth-measure={m.id}>
                    {m.name}
                  </button>
                ))}
              </div>
              <label className={s.gAmount}>
                <span className={s.lab}>How much a month</span>
                <span className={s.gMoney}>
                  <b aria-hidden="true">$</b>
                  <input type="text" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d,]/g, "").slice(0, 12))} placeholder="300,000" aria-label={`Target a month, in dollars, between ${money(TARGET_MIN)} and ${money(TARGET_MAX)}`} data-growth-amount />
                  <small>a month</small>
                </span>
              </label>
              <button className={cx(s.btn, s.primary)} type="button" disabled={busy || !measure || !amount} onClick={save} data-growth-save>
                {busy ? "Saving…" : record?.measure ? "Change my target" : "Set my target"}
              </button>
              {error ? (
                <p className={s.error} role="alert" data-growth-error>
                  {error}
                </p>
              ) : null}
              {saved && !error ? (
                <p className={s.noteOk} role="status" data-growth-saved>
                  Saved. {record?.history.length ? "The target before it is kept in its history." : ""}
                </p>
              ) : null}
            </div>

            {view?.target ? (
              <p className={s.aHero} data-growth-target>
                <span className={s.lab}>Your target</span>
                {view.target.amount} a month, counted as {view.target.measureName.toLowerCase()}.
              </p>
            ) : null}
            {view?.baseline ? (
              <div className={s.gRow} data-growth-baseline data-src={view.baseline.source === "recorded" ? "recorded" : "told"}>
                <b>{view.baseline.source === "recorded" ? FACT_WORD.recorded : FACT_WORD.told}</b>
                <span>
                  Now: {view.baseline.value} a month <small>({view.baseline.how})</small>
                </span>
              </div>
            ) : null}
            {view?.baselineNote ? (
              <p className={s.note} data-growth-baseline-note>
                {view.baselineNote}
              </p>
            ) : null}
            {view?.stop && view.target ? (
              <p className={cx(s.note, s.noteWarn)} data-growth-stop>
                {view.stop}
              </p>
            ) : null}

            {view && !view.stop ? (
              <>
                <div data-growth-needs>
                  <span className={s.lab}>What reaching it takes, at today&apos;s pace of work</span>
                  <ul className={s.gNeeds}>
                    {[view.gap!, ...view.needs].map((n) => (
                      <li key={n.what} data-growth-need={n.what}>
                        <b>{n.what}</b>
                        <span>
                          {n.value}
                          <small>{n.how}</small>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
                {view.cash ? (
                  <p className={cx(s.note, s.noteWarn)} data-growth-cash>
                    {view.cash}
                  </p>
                ) : null}
                <div data-growth-paces>
                  <span className={s.lab}>Three paces to the same target</span>
                  <div className={s.gPaces}>
                    {view.paces.map((p) => (
                      <div key={p.id} className={s.gPace} data-growth-pace={p.id} data-advised={p.advised ? "yes" : "no"}>
                        <div className={s.gPaceHead}>
                          <b>{p.name}</b>
                          <small>{p.months} months</small>
                          <span className={cx(s.tag, p.advised ? s.tCalc : s.tUnknown)}>{p.advised ? "Advised" : "Not advised"}</span>
                        </div>
                        <p className={s.sub}>{p.why}</p>
                        <ul className={s.gNeeds}>
                          {p.perMonth.map((n) => (
                            <li key={n.what}>
                              <b>{n.what}</b>
                              <span>{n.value}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                  <p className={s.sub} data-growth-rule>
                    {PACE_RULE}
                  </p>
                </div>
                {view.unknown.length ? (
                  <div data-growth-unknown>
                    <span className={s.lab}>What I cannot work out yet</span>
                    <ul className={s.list}>
                      {view.unknown.map((u) => (
                        <li key={u}>{u}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </>
            ) : null}
          </>
        )}
      </section>
      <AdvisorReady answers={answers} pace={pace} onAnswered={onAnswered} />
    </div>
  );
}
