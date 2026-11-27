"use client";

// BUSINESS ADVISOR · THE GROWTH TAB (2026-11-26, stage 15 part 1 — an internal test). The Scaling Readiness Report's
// first part: the owner's target, where the business is in the same measure, what reaching it takes at three paces,
// and — below — Ready to grow?, moved here from My business. Every figure is lib/advisor/growth, run right here on
// the server's inputs and the owner's tapped answers: plain code, no AI, no score. One action is called to keep the
// target (saveAdvisorGrowth); Ready to grow keeps its own. Stage 16 part 2b: the monthly sums kept from a past file
// are offered as where the business is now — used only when the owner picks them (saveAdvisorStart), or when nothing
// else gives a figure — and the file's quiet months join the roadmap's risks (lib/advisor/pastFile). Stage 17 part 2:
// once a pace is picked, each step is marked like a piece of advice and JobFlex's records check it (lib/advisor/track);
// a step behind, or a check that did not pass, says hold — the dates never move on their own.

import { useState, useTransition } from "react";
import { markAdvisorStep, saveAdvisorGrowth, saveAdvisorPace, saveAdvisorStart } from "@/actions/advisor";
import { GROWTH_INTRO, MEASURES, PACE_RULE, TARGET_MAX, TARGET_MIN, growthView, type MeasureId } from "@/lib/advisor/growth";
import type { HistoryRecord } from "@/lib/advisor/history";
import { money } from "@/lib/advisor/numbers";
import { fileFigures, quietRisk } from "@/lib/advisor/pastFile";
import { readiness, type Answers, type Pace } from "@/lib/advisor/readiness";
import type { GrowthInput } from "@/lib/advisor/server";
import { ROADMAP_NOTE, roadmapOf, type Milestone } from "@/lib/advisor/roadmap";
import { trackOf, type StepTrack } from "@/lib/advisor/track";
import { EMPTY_FOLLOW, LATER_DAYS, type FollowRecord } from "@/lib/advisor/weekly";
import { FACT_WORD, isTopic, type ToldFact } from "@/lib/advisor/snapshot";
import { AdvisorReady } from "./advisor-ready";
import s from "./advisor.module.css";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
/** "Dec 26, 2026" on the company's clock (UTC when its zone is not known). */
const dayOf = (iso: string, tz: string | null) => {
  const d = new Date(iso);
  try {
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: tz || "UTC" });
  } catch {
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  }
};
const WHEN: { id: Milestone["when"]; name: string }[] = [
  { id: "30", name: "The first 30 days" },
  { id: "60", name: "Days 31 to 60" },
  { id: "90", name: "Days 61 to 90" },
  { id: "target", name: "The target" },
];
const KIND_WORD: Record<Milestone["kind"], string> = { fix: "Fix first", answer: "Answer", step: "Growth step", check: "Check", target: "Target" };

export function AdvisorGrowth({ input, history, answers, pace, hidden, onAnswered }: { input: GrowthInput | null; history: HistoryRecord | null; answers: { topic: string; text: string }[]; pace: Pace; hidden: boolean; onAnswered: (a: { topic: string; ask: string; text: string }) => void }) {
  const [record, setRecord] = useState(input?.record ?? null);
  const [measure, setMeasure] = useState<MeasureId | null>(input?.record.measure ?? null);
  const [amount, setAmount] = useState(input?.record.amount ? input.record.amount.toLocaleString("en-US") : "");
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // The owner's answers as the page holds them now: a tap on Ready to grow changes the paces at once.
  const given: Answers = {};
  for (const a of answers) if (isTopic(a.topic)) given[a.topic] = a.text;
  const told: ToldFact[] = input ? [...input.told.filter((t) => !t.key.startsWith("q.")), ...answers.filter((a) => isTopic(a.topic)).map((a) => ({ key: `q.${a.topic}`, text: a.text, value: null }))] : [];
  const ready = readiness(given, pace);
  // Ages are counted from when the server read the records, so the server's render and the browser's agree.
  const files = input ? fileFigures(history, input.nums.asOf) : {};
  const view = input && record ? growthView(record, input.nums, told, ready, input.disagree, files) : null;
  // Worked out on the page, on the answers it holds now. "Today" is when the server read the records, so the server's
  // render and the browser's agree on every date.
  const plan = view && input ? roadmapOf(view, ready, input.nums.asOf, quietRisk(history, record?.measure ?? null)) : null;
  const [follow, setFollow] = useState<FollowRecord>(input?.follow ?? EMPTY_FOLLOW);
  const [laterFor, setLaterFor] = useState<string | null>(null);
  const track = input ? trackOf(plan, view, input.spans ?? {}, follow, ready, input.nums.asOf) : null;
  const stepOf = (id: string): StepTrack | null => track?.steps.find((x) => x.id === id) ?? null;
  const markStep = (key: string, state: string, days?: number) =>
    start(async () => {
      setError(null);
      setSaved(false);
      try {
        const res = await markAdvisorStep(key, state, days ?? null);
        if (!res.ok) return setError(res.error);
        setFollow(res.follow);
      } catch {
        setError("That did not go through. Check the connection and try again.");
      }
    });
  const startFrom = (from: "file" | "records") =>
    start(async () => {
      setError(null);
      setSaved(false);
      try {
        const res = await saveAdvisorStart(from);
        if (!res.ok) return setError(res.error);
        setRecord(res.record);
      } catch {
        setError("That did not go through. Check the connection and try again.");
      }
    });
  const choose = (id: string) =>
    start(async () => {
      setError(null);
      setSaved(false);
      try {
        const res = await saveAdvisorPace(id);
        if (!res.ok) return setError(res.error);
        setRecord(res.record);
      } catch {
        setError("That did not go through. Check the connection and try again.");
      }
    });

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
              <div className={s.gRow} data-growth-baseline data-src={view.baseline.source}>
                <b>{FACT_WORD[view.baseline.source]}</b>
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
            {view?.fileOption ? (
              <div className={s.gRow} data-growth-file-option data-src="file">
                <b>{FACT_WORD.file}</b>
                <span>
                  {view.fileOption.value} a month <small>({view.fileOption.how})</small>
                  <button className={cx(s.btn, s.small)} type="button" disabled={busy} onClick={() => startFrom("file")} data-growth-start="file">
                    Start from my file instead
                  </button>
                </span>
              </div>
            ) : null}
            {view?.fromFile ? (
              <button className={cx(s.btn, s.small)} type="button" disabled={busy} onClick={() => startFrom("records")} data-growth-start="records">
                Use JobFlex&apos;s records and my words instead
              </button>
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
                        <button className={cx(s.btn, s.small, plan?.pace === p.id && plan.chosen && s.primary)} type="button" disabled={busy} aria-pressed={plan?.pace === p.id && plan.chosen} onClick={() => choose(p.id)} data-growth-choose={p.id}>
                          {plan?.pace === p.id && plan.chosen ? "Your pace" : "Plan at this pace"}
                        </button>
                      </div>
                    ))}
                  </div>
                  <p className={s.sub} data-growth-rule>
                    {PACE_RULE}
                  </p>
                </div>
                {plan ? (
                  <div className={s.gPlan} data-growth-roadmap data-pace={plan.pace}>
                    <span className={s.lab}>Your 30, 60 and 90 days{plan.chosen ? `, at the ${plan.paceName.toLowerCase()} pace` : ` — at the careful pace until you pick one`}</span>
                    <p className={s.sub} data-growth-roadmap-start>
                      From {dayOf(plan.start, input.timezone)}. {ROADMAP_NOTE}
                    </p>
                    {plan.note ? <p className={s.note}>{plan.note}</p> : null}
                    {track?.hold ? (
                      <div className={cx(s.note, s.noteWarn)} role="status" data-growth-hold>
                        <p>{track.hold.text}</p>
                        {track.hold.slower ? (
                          <button className={cx(s.btn, s.small)} type="button" disabled={busy} onClick={() => choose(track.hold!.slower!.id)} data-growth-slower={track.hold.slower.id}>
                            Plan at the {track.hold.slower.name.toLowerCase()} pace instead ({track.hold.slower.months} months)
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                    {plan.chosen ? null : (
                      <p className={s.fine} data-growth-follow-hint>
                        Pick a pace above to follow this plan week by week: mark each step, and JobFlex&apos;s records check the growth steps and the target.
                      </p>
                    )}
                    {WHEN.map((w) => {
                      const rows = plan.milestones.filter((m) => m.when === w.id);
                      return rows.length ? (
                        <div key={w.id} data-growth-when={w.id}>
                          <span className={s.lab}>{w.name}</span>
                          <ol className={s.gSteps}>
                            {rows.map((m) => (
                              <li key={m.id} data-milestone={m.id} data-kind={m.kind}>
                                <div className={s.gStepHead}>
                                  <span className={cx(s.tag, m.kind === "fix" || m.kind === "answer" ? s.tUnknown : m.kind === "check" ? s.tRec : s.tCalc)}>{KIND_WORD[m.kind]}</span>
                                  <b>{m.title}</b>
                                  <small>by {dayOf(m.due, input.timezone)}</small>
                                </div>
                                <dl className={s.gStepFacts}>
                                  <div>
                                    <dt>Who</dt>
                                    <dd>{m.owner}</dd>
                                  </div>
                                  <div>
                                    <dt>Done when</dt>
                                    <dd>{m.metric}</dd>
                                  </div>
                                  {m.prerequisite ? (
                                    <div>
                                      <dt>After</dt>
                                      <dd>{m.prerequisite}</dd>
                                    </div>
                                  ) : null}
                                  {m.impact ? (
                                    <div>
                                      <dt>What it does</dt>
                                      <dd>{m.impact}</dd>
                                    </div>
                                  ) : null}
                                  <div>
                                    <dt>How sure</dt>
                                    <dd>{m.confidence}</dd>
                                  </div>
                                </dl>
                                {m.link ? (
                                  <a className={s.quiet} href={m.link.href} data-milestone-link>
                                    Open {m.link.name}
                                  </a>
                                ) : null}
                                {(() => {
                                  const t = stepOf(m.id);
                                  if (!t) return null;
                                  return (
                                    <div className={s.gTrack} data-step={t.key} data-state={t.state} data-check={t.check.kind}>
                                      <span className={cx(s.tag, t.check.kind === "behind" ? s.tUnknown : t.state === "done" ? (t.check.kind === "verified" ? s.tRec : s.tCalc) : t.state === "no" || t.state === "later" ? s.tUnknown : null)} data-step-state>
                                        {t.stateWord}
                                        {t.until ? ` until ${dayOf(t.until, input.timezone)}` : ""}
                                      </span>
                                      <p className={cx(s.wCheck, t.check.kind === "verified" && s.wVerified)} data-step-check={t.check.kind}>
                                        {t.check.kind === "verified" ? "Verified in JobFlex: " : t.check.kind === "behind" ? "Behind in JobFlex: " : t.check.kind === "onTheWay" ? "So far in JobFlex: " : ""}
                                        {t.check.text}
                                      </p>
                                      <div className={s.wBtns}>
                                        {t.state !== "doing" && t.state !== "done" ? (
                                          <button className={cx(s.btn, s.small)} type="button" disabled={busy} onClick={() => markStep(t.key, "doing")} data-step-mark="doing">
                                            Doing
                                          </button>
                                        ) : null}
                                        {t.state !== "done" ? (
                                          <button className={cx(s.btn, s.small)} type="button" disabled={busy} onClick={() => markStep(t.key, "done")} data-step-mark="done">
                                            {t.kind === "check" ? "Passed" : "Done"}
                                          </button>
                                        ) : null}
                                        {t.state !== "later" && t.state !== "done" ? (
                                          <button className={cx(s.btn, s.small)} type="button" disabled={busy} aria-expanded={laterFor === t.key} onClick={() => setLaterFor(laterFor === t.key ? null : t.key)} data-step-mark="later">
                                            Put off…
                                          </button>
                                        ) : null}
                                        {t.state !== "no" && t.state !== "done" ? (
                                          <button className={cx(s.btn, s.small)} type="button" disabled={busy} onClick={() => markStep(t.key, "no")} data-step-mark="no">
                                            {t.kind === "check" ? "Did not pass" : "Not for me"}
                                          </button>
                                        ) : null}
                                        {t.state !== "open" ? (
                                          <button className={cx(s.btn, s.small)} type="button" disabled={busy} onClick={() => markStep(t.key, "open")} data-step-mark="open">
                                            Take the mark off
                                          </button>
                                        ) : null}
                                      </div>
                                      {laterFor === t.key ? (
                                        <div className={s.chips} role="group" aria-label="Put it off for">
                                          {LATER_DAYS.map((d) => (
                                            <button
                                              key={d}
                                              className={s.chip}
                                              type="button"
                                              disabled={busy}
                                              onClick={() => {
                                                setLaterFor(null);
                                                markStep(t.key, "later", d);
                                              }}
                                              data-step-later={d}
                                            >
                                              {d === 7 ? "A week" : d === 14 ? "Two weeks" : "A month"}
                                            </button>
                                          ))}
                                        </div>
                                      ) : null}
                                    </div>
                                  );
                                })()}
                              </li>
                            ))}
                          </ol>
                        </div>
                      ) : null;
                    })}
                    {plan.checkpoints.length ? (
                      <div data-growth-checkpoints>
                        <span className={s.lab}>Decision checkpoints</span>
                        <ul className={s.list}>
                          {plan.checkpoints.map((c) => (
                            <li key={c}>{c}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {plan.risks.length ? (
                      <div data-growth-risks>
                        <span className={s.lab}>Risks, and what to do about each</span>
                        <ul className={s.gNeeds}>
                          {plan.risks.map((x) => (
                            <li key={`${x.area}:${x.risk}`} data-risk={x.area}>
                              <b>{x.area}</b>
                              <span>
                                {x.risk}
                                <small>{x.mitigation}</small>
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : null}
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
