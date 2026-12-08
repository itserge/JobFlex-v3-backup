"use client";

// BUSINESS ADVISOR · THE PAGE (2026-11-23, stages 2–6 — an internal test). Three screens so far, as the owner
// approved them in the tap-through preview: the welcome; "What would you like help with first?"; and the company's
// card — its focus, what JobFlex already holds about it, and its numbers for a period, each with where it comes from
// and what it leaves out. The one thing a person can change here is the focus (actions/advisor saveAdvisorFocus);
// every record shown is read, never changed, and every figure is counted by code (lib/advisor/numbers).

import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { answerAdvisor, answerAdvisorQuestion, discardAdvisorDraft, makeAdvisorReport, makeAdvisorSnapshot, markAdvisorDone, saveAdvisorFocus, saveAdvisorProfile, tellAdvisor, tickAdvisorRow } from "@/actions/advisor";
import { ADVISOR_HREF, INTERNAL_TEST } from "@/lib/advisor/gate";
import { ADVISOR_GOALS, ALSO_MAX, CHECKUP_GOAL, LATER_GOAL, goalName, type GoalId } from "@/lib/advisor/focus";
import type { KnownFact, KnownGroup } from "@/lib/advisor/known";
import { LABEL_WORD, WINDOWS, money, type AgeBucket, type Metric } from "@/lib/advisor/numbers";
import type { AdvisorView } from "@/lib/advisor/server";
import { BACKED, FACT_WORD, NOT_READY, REASONED, REASONED_VIEW, SOURCE_STALE, type AdviceView } from "@/lib/advisor/snapshot";
import { FIELD_GROUPS, FIELD_IDS, TEXT_MAX, type DraftRow } from "@/lib/advisor/understand";
import { nextUp } from "@/lib/advisor/today";
import { MIC_WORDS, TAKE_MAX_SECONDS, clock, joinWords } from "@/lib/advisor/voice";
import { AdvisorAsk } from "./advisor-ask";
import { AdvisorHealth } from "./advisor-health";
import { AdvisorGrowth } from "./advisor-growth";
import { AdvisorWeekly } from "./advisor-weekly";
import { AdvisorLeave } from "./advisor-pilot";
import { AdvisorRate } from "./advisor-rate";
import { AdvisorHistory } from "./advisor-history";
import s from "./advisor.module.css";
import { useAdvisorMic } from "./use-advisor-mic";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

const ICONS: Record<string, React.ReactNode> = {
  understand: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l5 5" />
    </>
  ),
  profit: <path d="M12 3v18M16.5 7.5C16 5.9 14.2 5 12 5 9.5 5 7.5 6.2 7.5 8.2c0 4.6 9 2.4 9 7.3 0 2.1-2 3.5-4.5 3.5-2.4 0-4.3-1-4.8-2.8" />,
  customers: (
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 20c0-3.4 2.7-5.2 6-5.2s6 1.8 6 5.2" />
      <circle cx="17.5" cy="9" r="2.4" />
      <path d="M16.8 14.9c2.6.3 4.2 1.9 4.2 4.6" />
    </>
  ),
  scale: (
    <>
      <path d="M3 17l6-6 4 4 8-8" />
      <path d="M15 7h6v6" />
    </>
  ),
  operations: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),
  projects: <path d="M12 3l8 3v6c0 4.6-3.2 7.8-8 9-4.8-1.2-8-4.4-8-9V6z" />,
  goal: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.2" />
    </>
  ),
  company: (
    <>
      <path d="M3.5 21V9L12 3.5 20.5 9v12" />
      <path d="M9.5 21v-7h5v7" />
    </>
  ),
  records: (
    <>
      <rect x="5" y="4" width="14" height="17" />
      <path d="M9 4V2.5h6V4M8.5 10h7M8.5 14h7M8.5 18h4" />
    </>
  ),
  mic: (
    <>
      <path d="M9 3.5h6v10H9z" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M8.5 21h7" />
    </>
  ),
};
ICONS.team = ICONS.customers;

function Icon({ name }: { name: string }) {
  return (
    <svg className={s.ic} viewBox="0 0 24 24" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

const GROUP_ICON: Record<KnownGroup, string> = { Company: "company", Team: "team", "Records in JobFlex": "records" };
const GROUPS: KnownGroup[] = ["Company", "Team", "Records in JobFlex"];

type Step = "welcome" | "focus" | "home";
/** The parts of the home screen: the four of the approved preview, and the Business Health Report (stage 14). A returning owner lands on Today. */
type Tab = "today" | "talk" | "business" | "plan" | "health" | "growth";
const TABS: { id: Tab; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "talk", label: "Talk" },
  { id: "business", label: "My business" },
  { id: "plan", label: "My plan" },
  { id: "health", label: "Health report" },
  { id: "growth", label: "Growth" },
];

export function AdvisorPage({ initial, stage, today, notYet, tab: openOn = null }: { initial: AdvisorView; stage: { now: number; of: number; name: string }; today: string[]; notYet: string[]; tab?: Tab | null }) {
  // Everything but the focus is the server's: a new period in the address re-reads it and hands it down again.
  const view = initial;
  const router = useRouter();
  const [focus, setFocus] = useState(initial.focus);
  const [step, setStep] = useState<Step>(initial.focus.primary ? "home" : "welcome");
  const [first, setFirst] = useState<GoalId | null>(initial.focus.primary);
  const [also, setAlso] = useState<GoalId[]>(initial.focus.also);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // What the owner told the Advisor: the draft it understood (not saved) and the facts already confirmed.
  const [draft, setDraft] = useState(initial.draft);
  const [told, setTold] = useState(initial.told);
  const [words, setWords] = useState("");
  const [tellError, setTellError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // The first advice (stage 7): the newest one, which cards are open, and the answers given to its questions.
  const [snapshot, setSnapshot] = useState(initial.snapshot);
  const [answers, setAnswers] = useState(initial.answers);
  const [openAdvice, setOpenAdvice] = useState<number[]>([1]);
  // Today (stage 11): which part of the home screen is open, and the priorities ticked on the newest advice.
  // Everything stays mounted — a tab only hides the others — so nothing typed or shown is lost on switching.
  const returning = Boolean(initial.snapshot || initial.told.length || initial.answers.length || initial.decision);
  const [tab, setTab] = useState<Tab>(openOn ?? (returning ? "today" : "talk"));
  const [done, setDone] = useState<number[]>(initial.today.done);
  const [ticking, startTicking] = useTransition();
  const [todayError, setTodayError] = useState<string | null>(null);
  const go = (to: Tab, anchor?: string) => {
    setTab(to);
    if (typeof window !== "undefined") window.requestAnimationFrame(() => document.getElementById(anchor ?? "advisor-tabs")?.scrollIntoView({ block: "start", behavior: "smooth" }));
  };
  const mark = (n: number, on: boolean) =>
    startTicking(async () => {
      setTodayError(null);
      try {
        const res = await markAdvisorDone(n, on);
        if (!res.ok) return setTodayError(res.error);
        setDone(res.done);
      } catch {
        setTodayError("That did not save. Check the connection and try again.");
      }
    });
  const [making, startMaking] = useTransition();
  const [adviceError, setAdviceError] = useState<string | null>(null);
  const [adviceNote, setAdviceNote] = useState<string | null>(null);
  const makeAdvice = () =>
    startMaking(async () => {
      setAdviceError(null);
      setAdviceNote(null);
      try {
        const res = await makeAdvisorSnapshot();
        if (!res.ok) return setAdviceError(res.error);
        setSnapshot(res.snapshot);
        setOpenAdvice([1]);
        // A new advice is a new plan: the ticks on the old one are kept in its history by the server.
        setDone([]);
      } catch {
        setAdviceError("That did not go through. Check the connection and try again.");
      }
    });
  // The Business Health Report's reading (stage 14 part 2): written on a press, kept by the server beside any earlier one.
  const [report, setReport] = useState(initial.report);
  const [writing, startWriting] = useTransition();
  const [reportError, setReportError] = useState<string | null>(null);
  const writeReport = () =>
    startWriting(async () => {
      setReportError(null);
      try {
        const res = await makeAdvisorReport();
        if (!res.ok) return setReportError(res.error);
        setReport(res.report);
      } catch {
        setReportError("That did not go through. Check the connection and try again.");
      }
    });
  const answerQuestion = (topic: string, answer: string) =>
    startMaking(async () => {
      setAdviceError(null);
      try {
        const res = await answerAdvisorQuestion(topic, answer);
        if (!res.ok) return setAdviceError(res.error);
        setAnswers((list) => [...list.filter((a) => a.topic !== res.topic), { topic: res.topic, ask: res.ask, text: res.text }]);
        setSnapshot((snap) => (snap ? { ...snap, question: null } : snap));
        setAdviceNote("Saved. Press “Update my advice” and I will use it.");
      } catch {
        setAdviceError("That did not go through. Check the connection and try again.");
      }
    });
  const toggleAdvice = (n: number) => setOpenAdvice((open) => (open.includes(n) ? open.filter((x) => x !== n) : [...open, n]));
  // Enough to go on: three saved facts, or a company JobFlex already knows well. Saving here counts at once.
  const adviceReady = view.snapshotReady || told.length >= 3;
  // Were the words in the box spoken (at least in part)? Kept with the message, and with each fact read from it.
  const [spoken, setSpoken] = useState(false);
  // What was heard goes into the same box, after anything already typed there: read it, fix it, then Send.
  const mic = useAdvisorMic((heard) => {
    setWords((typed) => joinWords(typed, heard));
    setSpoken(true);
    setTellError(null);
    setNote(null);
  });
  const typing = (text: string) => {
    setWords(text);
    if (!text.trim()) {
      setSpoken(false);
      mic.rest();
    }
  };

  const tell = () =>
    start(async () => {
      setTellError(null);
      setNote(null);
      try {
        const res = await tellAdvisor(words, spoken ? "voice" : "text");
        if (!res.ok) return setTellError(res.error);
        setDraft(res.draft);
        setNote(res.note);
        mic.rest();
        if (res.understood) {
          setWords("");
          setSpoken(false);
        }
      } catch {
        setTellError("That did not go through. Check the connection and try again.");
      }
    });
  const change = (call: () => Promise<{ ok: true; draft: typeof draft } | { ok: false; error: string }>) =>
    start(async () => {
      setTellError(null);
      try {
        const res = await call();
        if (!res.ok) return setTellError(res.error);
        setDraft(res.draft);
      } catch {
        setTellError("That did not go through. Check the connection and try again.");
      }
    });
  const saveProfile = () =>
    start(async () => {
      setTellError(null);
      try {
        const res = await saveAdvisorProfile();
        if (!res.ok) return setTellError(res.error);
        setDraft(res.draft);
        setTold(res.told);
        // Re-read what the server works out from the saved facts (Ready to grow?'s "at today's pace").
        router.refresh();
        setNote(`Saved ${res.saved} ${res.saved === 1 ? "fact" : "facts"}. They are in the Advisor's own notes, not in your JobFlex records.`);
      } catch {
        setTellError("That did not save. Check the connection and try again.");
      }
    });

  const pick = (id: GoalId) => {
    setError(null);
    if (first === id) {
      // Tapping the first choice again lets go of it; the next one in line moves up.
      setFirst(also[0] ?? null);
      setAlso(also.slice(1));
    } else if (!first) setFirst(id);
    else if (also.includes(id)) setAlso(also.filter((g) => g !== id));
    else if (also.length < ALSO_MAX) setAlso([...also, id]);
    else setError(`One first, and up to ${ALSO_MAX} more. Tap one you picked to let go of it.`);
  };

  const save = (primary: GoalId, more: GoalId[]) =>
    start(async () => {
      setError(null);
      try {
        const res = await saveAdvisorFocus({ primary, also: more });
        if (!res.ok) return setError(res.error);
        setFocus(res.focus);
        setFirst(res.focus.primary);
        setAlso(res.focus.also);
        setStep("home");
      } catch {
        setError("That did not save. Check the connection and try again.");
      }
    });

  const changeFocus = () => {
    setFirst(focus.primary);
    setAlso(focus.also);
    setError(null);
    setStep("focus");
  };

  return (
    <div className={s.root} data-nest="" data-advisor="" data-advisor-step={step}>
      <header className={s.head}>
        <div>
          <span className={s.kicker}>Only testers see this</span>
          <h1 className={s.title}>Business Advisor</h1>
        </div>
        <span className={s.stamp} data-advisor-internal>
          {INTERNAL_TEST}
        </span>
      </header>

      {step === "welcome" ? (
        <section className={s.hero} data-advisor-welcome>
          <h2 className={s.heroTitle}>Meet your Business Advisor.</h2>
          <p className={s.lead}>Tell me how your business works, and I&apos;ll help you find your next best move.</p>
          <ul className={s.benefits}>
            <li>
              <span className={s.bIc}>
                <Icon name="understand" />
              </span>
              <div>
                <b>Know where you stand</b>
                <span>A plain picture of your business today.</span>
              </div>
            </li>
            <li>
              <span className={s.bIc}>
                <Icon name="goal" />
              </span>
              <div>
                <b>See what to fix first</b>
                <span>The one thing that matters most, and why.</span>
              </div>
            </li>
            <li>
              <span className={s.bIc}>
                <Icon name="operations" />
              </span>
              <div>
                <b>Get a plan for this week</b>
                <span>Three steps you can start now.</span>
              </div>
            </li>
          </ul>
          <p className={s.note}>It never changes your jobs, sends messages or spends money on its own. It explains and recommends; you decide.</p>
          <p className={cx(s.note, s.noteWarn)} data-advisor-nocharge>
            <b>Internal test — no charge.</b> The price and terms will be shown here before anyone pays. No price is set yet.
          </p>
          <button className={cx(s.btn, s.primary, s.wide)} type="button" onClick={() => setStep("focus")} data-advisor-start>
            Get started
          </button>
        </section>
      ) : null}

      {step === "focus" ? (
        <section className={s.hero} data-advisor-focus>
          <h2 className={s.heroTitle}>What would you like help with first?</h2>
          <p className={s.sub}>Pick one. You can add up to two more, and change them any time.</p>
          <div className={s.goals}>
            {ADVISOR_GOALS.map((g) => {
              const state = first === g.id ? "first" : also.includes(g.id) ? "also" : "";
              return (
                <button key={g.id} className={s.goal} type="button" data-pick={state} aria-pressed={state !== ""} disabled={busy} onClick={() => pick(g.id)} data-advisor-goal={g.id}>
                  <span className={s.gIc}>
                    <Icon name={g.id} />
                  </span>
                  <b>{g.name}</b>
                  <small>{g.line}</small>
                  {state === "first" ? <span className={cx(s.tag, s.tFirst)}>First</span> : state === "also" ? <span className={cx(s.tag, s.tAlso)}>Also</span> : null}
                </button>
              );
            })}
            <button className={s.goal} type="button" disabled data-advisor-goal={LATER_GOAL.id}>
              <span className={s.gIc}>
                <Icon name="projects" />
              </span>
              <b>{LATER_GOAL.name}</b>
              <small>{LATER_GOAL.line}</small>
              <span className={cx(s.tag, s.tAlso)}>Later</span>
            </button>
          </div>
          {error ? (
            <p className={s.error} role="alert" data-advisor-error>
              {error}
            </p>
          ) : null}
          <button className={cx(s.btn, s.primary, s.wide)} type="button" disabled={busy || !first} onClick={() => first && save(first, also)} data-advisor-continue>
            {busy ? "Saving…" : "Continue"}
          </button>
          <div className={s.row}>
            <button className={s.quiet} type="button" disabled={busy} onClick={() => save(CHECKUP_GOAL, [])} data-advisor-checkup>
              Not sure? Start with a business checkup
            </button>
            {focus.primary ? (
              <button className={s.quiet} type="button" disabled={busy} onClick={() => setStep("home")} data-advisor-cancel>
                Keep my focus as it is
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      {step === "home" ? (
        <>
          <nav className={s.tabs} id="advisor-tabs" aria-label="Advisor sections" data-advisor-tabs>
            {TABS.map((t) => (
              <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => setTab(t.id)} data-advisor-tab={t.id}>
                {t.label}
              </button>
            ))}
          </nav>

          {(() => {
            const advice = snapshot?.advice ?? [];
            const next = nextUp({ ready: adviceReady, advice: advice.map((a) => a.n), done, question: Boolean(snapshot?.question) });
            const nextAdvice = next.n ? advice.find((a) => a.n === next.n) ?? null : null;
            return (
              <section className={s.card} data-today-screen data-next={next.kind} hidden={tab !== "today"} aria-busy={ticking}>
                <div className={s.cardHead}>
                  <h2>Here&apos;s what matters for your business</h2>
                  <span className={s.sub}>Coming back · no setup again</span>
                </div>
                <p className={s.todayFocus} data-today-focus>
                  Your focus: <b>{goalName(focus.primary)}</b>
                  {focus.also.length ? <span> · also {focus.also.map((g) => goalName(g)).join(", ")}</span> : null}
                </p>
                <div className={s.sum} data-today-sum>
                  <div>
                    <b data-today-count="priorities">{advice.length}</b>
                    <span>Priorities</span>
                  </div>
                  <div>
                    <b data-today-count="done">{done.length}</b>
                    <span>Done</span>
                  </div>
                  <div>
                    <b data-today-count="known">
                      {told.length}/{FIELD_IDS.length}
                    </b>
                    <span>Details known</span>
                  </div>
                </div>
                <p className={s.fine}>Counts of what is on this screen. Not a score for your company.</p>

                <div className={s.todayNext} data-today-next={next.kind}>
                  <span className={s.lab}>Next</span>
                  {next.kind === "tell" ? (
                    <>
                      <b>Tell me about your business.</b>
                      <button className={cx(s.btn, s.primary)} type="button" onClick={() => go("talk", "advisor-tell")} data-today-go="tell">
                        Tell me about it
                      </button>
                    </>
                  ) : next.kind === "advice" ? (
                    <>
                      <b>Get your first advice: up to three things, the most important first.</b>
                      <button className={cx(s.btn, s.primary)} type="button" onClick={() => go("plan")} data-today-go="advice">
                        Go to My plan
                      </button>
                    </>
                  ) : next.kind === "answer" && snapshot?.question ? (
                    <>
                      <b>{snapshot.question.ask}</b>
                      <div className={s.chips}>
                        {snapshot.question.options.map((o) => (
                          <button key={o} className={s.chip} type="button" disabled={making} onClick={() => answerQuestion(snapshot.question!.topic, o)} data-today-answer={o}>
                            {o}
                          </button>
                        ))}
                      </div>
                    </>
                  ) : next.kind === "priority" && nextAdvice ? (
                    <>
                      <b>
                        Priority {nextAdvice.n}: {nextAdvice.title}
                      </b>
                      {nextAdvice.thisWeek[0] ? <span>Start with: {nextAdvice.thisWeek[0]}</span> : null}
                    </>
                  ) : (
                    <>
                      <b>All {advice.length} priorities are done. Update your advice to see what comes next.</b>
                      <button className={cx(s.btn, s.primary)} type="button" onClick={() => go("plan")} data-today-go="update">
                        Go to My plan
                      </button>
                    </>
                  )}
                </div>

                {advice.length ? (
                  <div className={s.todayList} data-today-priorities>
                    <span className={s.lab}>Top priorities</span>
                    {advice.map((a) => {
                      const isDone = done.includes(a.n);
                      return (
                        <article key={a.n} className={s.todayItem} data-today-item={a.n} data-tone={a.tone} data-done={isDone ? "yes" : "no"}>
                          <span className={s.todayNo} aria-hidden="true">
                            {isDone ? "✓" : a.n}
                          </span>
                          <div className={s.todayBody}>
                            <span className={s.todayArea}>{isDone ? `${a.areaName} · done` : a.areaName}</span>
                            <p>{a.title}</p>
                            {a.where ? (
                              <Link className={s.todayWhere} href={a.where.href as Route} data-today-where>
                                {a.where.name}
                              </Link>
                            ) : null}
                          </div>
                          <div className={s.todayBtns}>
                            <button className={s.btn} type="button" disabled={ticking} onClick={() => mark(a.n, !isDone)} data-today-done={a.n}>
                              {isDone ? "Undo" : "Mark done"}
                            </button>
                            <button
                              className={s.btn}
                              type="button"
                              onClick={() => {
                                setOpenAdvice([a.n]);
                                go("plan", `advice-${a.n}`);
                              }}
                              data-today-open={a.n}
                            >
                              Why, and the steps
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : null}
                {todayError ? (
                  <p className={s.error} role="alert" data-today-error>
                    {todayError}
                  </p>
                ) : null}

                <button className={s.talkBig} type="button" onClick={() => go("talk", "advisor-ask")} data-today-talk>
                  <Icon name="mic" />
                  Talk to Advisor
                </button>
                <button className={s.quiet} type="button" onClick={() => go("talk", "advisor-tell")} data-today-correct>
                  Something I have wrong about your business? Correct it
                </button>

                {view.today.changes ? (
                  <div className={s.changed} data-today-changed={view.today.changes.length}>
                    <span className={s.lab}>What changed since your advice of {snapshot?.madeLabel ?? "before"}</span>
                    {view.today.changes.length ? (
                      <ul>
                        {view.today.changes.map((c) => (
                          <li key={c.name} data-today-change>
                            <b>{c.name}</b>
                            <span>
                              {c.was} → <em>{c.now}</em>
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>Nothing I can see has changed since then.</p>
                    )}
                    <p className={s.fine}>Compared by plain code: what you told me and JobFlex&apos;s own counts, then and now. Reload to see a change you just made.</p>
                  </div>
                ) : null}
                <p className={s.fine} data-today-quiet>
                  No reminders or messages are sent. The Advisor waits for you to come back.
                </p>
              </section>
            );
          })()}
          {/* Stage 17: the weekly review, under what matters today. */}
          <AdvisorWeekly ratings={view.ratings} initial={view.weekly} done={done} hidden={tab !== "today"} onDone={setDone} />

          <section className={s.biz} data-advisor-business hidden={tab !== "business"}>
            <div className={s.bizTop}>
              <div>
                <span className={s.bizKick}>My business</span>
                <p className={s.bizName} data-advisor-company>
                  {view.company}
                </p>
                <p className={s.bizWhere}>{view.place ?? "No address in JobFlex yet"}</p>
              </div>
              <span className={cx(s.tag, s.tChip)}>From JobFlex</span>
            </div>
            <div className={s.bizFocus}>
              <Icon name="goal" />
              <div>
                <span className={s.lab}>Your focus</span>
                <b data-advisor-primary>{goalName(focus.primary)}</b>
                {focus.also.length ? <small data-advisor-also>Also: {focus.also.map((g) => goalName(g)).join(", ")}</small> : null}
              </div>
              <button className={cx(s.btn, s.small)} type="button" onClick={changeFocus} data-advisor-change>
                Change
              </button>
            </div>
            <div className={s.bizTiles}>
              {view.tiles.map((t) => (
                <div className={s.tile} key={t.label}>
                  <span className={s.lab}>{t.label}</span>
                  <b>{t.value}</b>
                  <small>{t.note}</small>
                </div>
              ))}
            </div>
            <p className={cx(s.state, view.state.kind === "established" ? s.stateOk : view.state.kind === "new" ? s.stateNew : s.stateSome)} data-advisor-state={view.state.kind}>
              <b>{view.state.headline}.</b> {view.state.line}
            </p>
            {GROUPS.map((group) => {
              const rows = view.facts.filter((f: KnownFact) => f.group === group);
              return (
                <div key={group} data-advisor-group={group}>
                  <div className={s.bizGroup}>
                    <Icon name={GROUP_ICON[group]} />
                    <span>{group}</span>
                  </div>
                  <dl className={s.bizRows}>
                    {rows.map((f) => (
                      <div className={s.bizRow} key={f.id} data-advisor-fact={f.id} data-recorded={f.recorded ? "yes" : "no"}>
                        <dt>
                          {f.label}
                          <small>{f.where}</small>
                        </dt>
                        <dd>
                          <i className={cx(s.dot, !f.recorded && s.dotMissing)} />
                          {f.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              );
            })}
            {told.length ? (
              <div data-advisor-told>
                <div className={s.bizGroup}>
                  <Icon name="goal" />
                  <span>You told me</span>
                </div>
                <dl className={s.bizRows}>
                  {told.map((f) => (
                    <div className={s.bizRow} key={f.key} data-advisor-told-fact={f.key}>
                      <dt>
                        {f.label}
                        <small>{f.source === "owner_voice" ? "You said it, and confirmed it" : "Your words, confirmed by you"}</small>
                      </dt>
                      <dd>
                        <i className={cx(s.dot, s.dotTold)} />
                        {f.text}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            ) : null}
            {answers.length ? (
              <div data-advisor-answers>
                <div className={s.bizGroup}>
                  <Icon name="goal" />
                  <span>Your answers to my questions</span>
                </div>
                <dl className={s.bizRows}>
                  {answers.map((a) => (
                    <div className={s.bizRow} key={a.topic} data-advisor-answer={a.topic}>
                      <dt>
                        {a.ask}
                        <small>You picked this answer</small>
                      </dt>
                      <dd>
                        <i className={cx(s.dot, s.dotTold)} />
                        {a.text}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            ) : null}
            <div className={s.bizFoot}>
              <p className={s.asOf} data-advisor-asof>
                Read from JobFlex on {view.asOfLabel}. Nothing was changed.
              </p>
              <div className={s.legend}>
                <span>
                  <i className={s.dot} />
                  JobFlex-recorded
                </span>
                <span>
                  <i className={cx(s.dot, s.dotTold)} />
                  You told me
                </span>
                <span>
                  <i className={cx(s.dot, s.dotMissing)} />
                  Not set in JobFlex
                </span>
              </div>
              <p className={s.fine}>“Recorded” means this is what JobFlex holds. It is not checked accounting, and no money is shown yet.</p>
            </div>
          </section>

          <section className={s.card} data-advisor-advice data-advice={snapshot ? "yes" : "no"} aria-busy={making} hidden={tab !== "plan"}>
            <div className={s.cardHead}>
              <h2>My first advice</h2>
              <span className={s.sub} data-advice-made>
                {snapshot ? `Made ${snapshot.madeLabel}` : "From what you told me and what JobFlex holds"}
              </span>
            </div>
            {snapshot ? (
              <p className={s.progress} data-plan-progress>
                <b>
                  {done.length} of {snapshot.advice.length}
                </b>{" "}
                priorities done. Mark them done on Today.
              </p>
            ) : null}
            {view.today.past.length ? (
              <div data-plan-history>
                <span className={s.lab}>Earlier plans</span>
                <ul className={s.list}>
                  {view.today.past.map((p, i) => (
                    <li key={`${p.label}-${i}`}>
                      Advice of {p.label}: {p.done} of {p.of} done
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {snapshot ? (
              <>
                <div className={s.aHero} data-advice-headline>
                  <p>{snapshot.headline}</p>
                </div>
                <p className={s.cover} data-advice-coverage>
                  This stands on <b>{snapshot.coverage.told}</b> {snapshot.coverage.told === 1 ? "thing" : "things"} you told me, <b>{snapshot.coverage.recorded}</b> JobFlex {snapshot.coverage.recorded === 1 ? "record" : "records"} and <b>{snapshot.coverage.calculated}</b> calculated from those. <b>{snapshot.coverage.unknown}</b> {snapshot.coverage.unknown === 1 ? "thing is" : "things are"} not known yet.
                </p>
                <div className={s.map} data-advice-map>
                  <h3>Where in your business I am advising</h3>
                  <div className={s.mapRow}>
                    {snapshot.stops.map((stop) =>
                      stop.n ? (
                        <a key={stop.area} href={`#advice-${stop.n}`} className={s.stop} data-tone={stop.tone} data-stop={stop.area} data-stop-n={stop.n} onClick={() => setOpenAdvice((open) => (open.includes(stop.n!) ? open : [...open, stop.n!]))}>
                          <span className={s.pin}>{stop.n}</span>
                          {stop.name}
                        </a>
                      ) : (
                        <span key={stop.area} className={cx(s.stop, s.stopNone)} data-stop={stop.area} data-stop-n="">
                          <span className={s.pin}>–</span>
                          {stop.name}
                        </span>
                      ),
                    )}
                  </div>
                  <p className={s.fine}>The numbers are the order I would act in. A dash means I have nothing to say there yet.</p>
                </div>
                {snapshot.advice.map((a: AdviceView) => {
                  const open = openAdvice.includes(a.n);
                  return (
                    <article className={s.adv} key={a.n} id={`advice-${a.n}`} data-advice-card={a.n} data-tone={a.tone} data-open={open ? "yes" : "no"}>
                      <div className={s.advTop}>
                        <span className={s.advNo}>{a.n}</span>
                        <span className={s.advArea}>{a.areaName}</span>
                        <span className={s.advWhen}>{a.n === 1 ? "Do this first" : a.n === 2 ? "Then this" : "After that"}</span>
                      </div>
                      <div className={s.advBody}>
                        <p className={s.advTitle} data-advice-title>
                          {a.title}
                        </p>
                        <span className={cx(s.kind, a.sources.length ? s.kindSource : undefined)} data-advice-kind={a.sources.length ? "source" : "reasoned"}>
                          {a.sources.length ? BACKED : REASONED}
                        </span>
                        {open ? (
                          <>
                            <div data-advice-why>
                              <span className={s.lab}>Why it matters for you</span>
                              <p>{a.why}</p>
                            </div>
                            <div data-advice-based>
                              <span className={s.lab}>Based on</span>
                              <div className={s.based}>
                                {a.based.map((b) => (
                                  <span className={s.src} key={`${b.label}:${b.name}`} data-src={b.label}>
                                    <b>{FACT_WORD[b.label]}</b>
                                    {b.name}
                                    {b.label === "unknown" ? "" : `: ${b.text}`}
                                  </span>
                                ))}
                              </div>
                            </div>
                            <div data-advice-causes>
                              <span className={s.lab}>What could be behind it</span>
                              <ul className={s.list}>
                                {a.causes.map((c) => (
                                  <li key={c}>{c}</li>
                                ))}
                              </ul>
                            </div>
                            <div data-advice-steps>
                              <span className={s.lab}>Do this week</span>
                              <ul className={s.todo}>
                                {a.thisWeek.map((t) => (
                                  <li key={t}>{t}</li>
                                ))}
                              </ul>
                            </div>
                            {a.sources.length ? (
                              <div data-advice-sources>
                                <span className={s.lab}>{a.sources.length === 1 ? "Source for this" : "Sources for this"}</span>
                                {a.sources.map((x) => (
                                  <div className={s.srcBox} key={x.key} data-advice-source={x.key} data-stale={x.stale ? "yes" : "no"}>
                                    <a href={x.url} target="_blank" rel="noopener noreferrer" data-advice-source-link>
                                      {x.publisher} · {x.title}
                                    </a>
                                    <blockquote data-advice-source-quote>“{x.quote}”</blockquote>
                                    <p>
                                      <b>Applies to:</b> {x.appliesTo} <b>Limits:</b> {x.limits}
                                    </p>
                                    <small>
                                      Grade {x.grade}
                                      {x.checkedLabel ? ` · quotation found on its page ${x.checkedLabel}` : ""}
                                    </small>
                                    {x.stale ? (
                                      <p className={s.error} data-advice-source-stale>
                                        {SOURCE_STALE}
                                      </p>
                                    ) : null}
                                  </div>
                                ))}
                              </div>
                            ) : null}
                            {a.where ? (
                              <div className={s.where}>
                                <span className={s.lab}>Where in JobFlex</span>
                                <Link href={a.where.href as Route} className={s.pill} data-advice-where>
                                  {a.where.name}
                                </Link>
                              </div>
                            ) : null}
                            <div className={s.more}>
                              <div data-advice-alternative>
                                <span className={s.lab}>Another way to go at it</span>
                                <p>{a.alternative}</p>
                              </div>
                              <div data-advice-change>
                                <span className={s.lab}>What would change my advice</span>
                                <p>{a.wouldChange}</p>
                              </div>
                              {a.measure ? (
                                <div data-advice-measure>
                                  <span className={s.lab}>How you will know it worked</span>
                                  <p>{a.measure}</p>
                                </div>
                              ) : null}
                            </div>
                          </>
                        ) : null}
                        <button className={s.quiet} type="button" onClick={() => toggleAdvice(a.n)} aria-expanded={open} data-advice-toggle>
                          {open ? "Hide the reasoning" : "Show why, the steps and another way"}
                        </button>
                      </div>
                    </article>
                  );
                })}
                {snapshot.question ? (
                  <div className={s.ask} data-advice-question={snapshot.question.topic}>
                    <span className={s.lab}>One question that makes my advice better</span>
                    <b>{snapshot.question.ask}</b>
                    {snapshot.question.why ? <span>{snapshot.question.why}</span> : null}
                    <div className={s.chips}>
                      {snapshot.question.options.map((o) => (
                        <button key={o} className={s.chip} type="button" disabled={making} onClick={() => answerQuestion(snapshot.question!.topic, o)} data-advice-answer={o}>
                          {o}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
                {snapshot.plan7.length || snapshot.plan30.length ? (
                  <div className={s.two} data-advice-plan>
                    {snapshot.plan7.length ? (
                      <div className={s.col}>
                        <h3>The next 7 days</h3>
                        <ul className={s.todo}>
                          {snapshot.plan7.map((t) => (
                            <li key={t}>{t}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {snapshot.plan30.length ? (
                      <div className={s.col}>
                        <h3>The 30 days after</h3>
                        <ul className={s.list}>
                          {snapshot.plan30.map((t) => (
                            <li key={t}>{t}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {snapshot.track.length ? (
                  <div className={s.col} data-advice-track>
                    <h3>Start keeping in JobFlex, so my next read stands on more than estimates</h3>
                    <ul className={s.list}>
                      {snapshot.track.map((t) => (
                        <li key={t}>{t}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <p className={s.fine} data-advice-view>
                  {REASONED_VIEW}
                </p>
                {/* Stage 20 part 2: was it useful? One rating per person per advice. */}
                <AdvisorRate key={`advice:${snapshot.madeAt}`} kind="advice" itemKey={snapshot.madeAt} initial={view.ratings[`advice:${snapshot.madeAt}`] ?? null} />
              </>
            ) : (
              <p className={s.lead}>I look at what you told me and what JobFlex holds, say where I would start and why, and give you a short plan for the week. Up to three things, the most important first.</p>
            )}
            {making ? (
              <div className={s.thinking} role="status" data-advice-making>
                <span className={s.spin} aria-hidden="true" />
                <span>Thinking it through. This can take up to a minute.</span>
              </div>
            ) : null}
            {adviceError ? (
              <p className={s.error} role="alert" data-advice-error>
                {adviceError}
              </p>
            ) : adviceNote ? (
              <p className={s.noteOk} role="status" data-advice-note>
                {adviceNote}
              </p>
            ) : null}
            <div className={s.actions}>
              {adviceReady ? (
                <button className={cx(s.btn, snapshot ? undefined : s.primary)} type="button" disabled={making || busy} onClick={makeAdvice} data-advice-make>
                  {making ? "Working…" : snapshot ? "Update my advice" : "Get my first advice"}
                </button>
              ) : (
                <>
                  <button className={cx(s.btn, s.primary)} type="button" onClick={() => go("talk", "advisor-tell")} data-advice-tell>
                    Tell me about your business first
                  </button>
                  <span className={s.fine} data-advice-not-ready>
                    {NOT_READY}
                  </span>
                </>
              )}
              {adviceReady ? (
                <span className={s.fine} data-advice-sent>
                  To write it, the AI is sent what you told me and JobFlex&apos;s counts and totals — never your company&apos;s name, a client or a record. It runs inside the daily limit set in Admin, and nothing in JobFlex is changed.
                </span>
              ) : null}
            </div>
          </section>

          {/* Stage 16: past records from a file, on My business — only the confirmed monthly sums are kept. */}
          <AdvisorHistory view={view.history} hidden={tab !== "business"} />

          {/* Stage 15: Ready to grow? lives on the Growth tab, under the target and its three paces — for every owner. */}
          <AdvisorGrowth input={view.growth} history={view.history?.record ?? null} answers={answers} pace={view.pace} hidden={tab !== "growth"} onAnswered={(a) => setAnswers((list) => [...list.filter((x) => x.topic !== a.topic), a])} />

          <section className={s.card} data-advisor-numbers data-window={view.numbers.windowDays} hidden={tab !== "business"}>
            <div className={s.cardHead}>
              <h2>Your numbers</h2>
              <div className={s.seg} role="group" aria-label="Period">
                {WINDOWS.map((d) => (
                  <Link key={d} href={`${ADVISOR_HREF}?w=${d}` as Route} scroll={false} className={s.segBtn} aria-current={d === view.numbers.windowDays ? "true" : undefined} data-advisor-window={d}>
                    {d === 365 ? "12 months" : `${d} days`}
                  </Link>
                ))}
              </div>
            </div>
            <p className={s.rule}>Sold, invoiced and collected are three different numbers. I never add them together, and none of them is profit.</p>
            <div className={s.metrics}>
              {view.numbers.metrics.map((m: Metric) => (
                <article className={s.metric} key={m.id} data-metric={m.id} data-label={m.label}>
                  <div className={s.mTop}>
                    <h3>{m.title}</h3>
                    <span className={cx(s.tag, m.label === "unknown" ? s.tUnknown : m.label === "calculated" ? s.tCalc : s.tRec)}>{LABEL_WORD[m.label]}</span>
                  </div>
                  <p className={cx(s.mValue, m.value === null && s.mUnknown)} data-metric-value>
                    {m.value ?? "Unknown"}
                  </p>
                  {m.count ? <p className={s.mCount}>{m.count}</p> : null}
                  <p className={s.mWhat}>{m.what}</p>
                  <p className={s.mFrom}>
                    <span>From</span> {m.from}
                  </p>
                  {m.caveats.length ? (
                    <ul className={s.mCaveats}>
                      {m.caveats.map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                  ) : null}
                </article>
              ))}
            </div>
            <div className={s.aging} data-advisor-aging data-known={view.numbers.aging.known ? "yes" : "no"}>
              <div className={s.mTop}>
                <h3>Who owes you: unpaid invoices by age</h3>
                <span className={cx(s.tag, view.numbers.aging.known ? s.tRec : s.tUnknown)}>{view.numbers.aging.known ? LABEL_WORD.recorded : LABEL_WORD.unknown}</span>
              </div>
              {view.numbers.aging.known ? (
                <>
                  <p className={s.agingTotal} data-aging-total>
                    <b>{money(view.numbers.aging.total)}</b> on {view.numbers.aging.n} unpaid {view.numbers.aging.n === 1 ? "invoice" : "invoices"}
                    {view.numbers.aging.late > 0 ? (
                      <>
                        {" "}
                        · <b className={s.late}>{money(view.numbers.aging.late)}</b> is late
                      </>
                    ) : null}
                  </p>
                  <div className={s.ageRows}>
                    {view.numbers.aging.buckets.map((b: AgeBucket) => (
                      <div className={s.ageRow} key={b.key} data-age={b.key} data-late={b.key === "notDue" || b.key === "noDate" ? "no" : "yes"}>
                        <span className={s.ageLabel}>{b.label}</span>
                        <span className={s.ageBar}>
                          <i style={{ width: `${view.numbers.aging.total > 0 ? Math.round((b.amount / view.numbers.aging.total) * 100) : 0}%` }} />
                        </span>
                        <span className={s.ageN}>{b.n}</span>
                        <span className={s.ageAmt}>{money(b.amount)}</span>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <p className={cx(s.mValue, s.mUnknown)}>Unknown</p>
              )}
              <p className={s.fine}>{view.numbers.aging.note}</p>
            </div>
            <p className={s.asOf}>
              {view.numbers.windowLabel}, read from JobFlex on {view.asOfLabel}. Counted by plain code, not by AI. Nothing was changed.
            </p>
          </section>

          <AdvisorHealth ratings={view.ratings} health={view.health} report={report} ready={view.snapshotReady} writing={writing} reportError={reportError} onWrite={writeReport} answered={Object.fromEntries(answers.map((a) => [a.topic, a.text]))} busy={making} error={tab === "health" ? adviceError : null} hidden={tab !== "health"} onAnswer={answerQuestion} onTell={() => go("talk", "advisor-tell")} onAsk={() => go("talk", "advisor-ask")} />

          <section className={s.card} id="advisor-tell" data-advisor-tell data-advisor-draft={draft.rows.length ? "yes" : "no"} hidden={tab !== "talk"}>
            <div className={s.cardHead}>
              <h2>{draft.rows.length ? "Here's what I understood" : "Tell me about your business"}</h2>
              <span className={s.sub}>{draft.rows.length ? "Nothing is saved until you press Save" : "In your own words"}</span>
            </div>
            {draft.rows.length ? (
              <>
                <p className={s.fine}>Ticked rows are what I propose to keep. Untick anything you do not want kept. Each row comes from your own words.</p>
                {FIELD_GROUPS.map((group) => {
                  const rows = draft.rows.filter((r: DraftRow) => r.group === group);
                  if (!rows.length) return null;
                  return (
                    <div className={s.dGroup} key={group} data-draft-group={group}>
                      <h3>{group}</h3>
                      {rows.map((r) => (
                        <div className={s.dRow} key={r.id} data-draft-row={r.id} data-on={r.on ? "yes" : "no"} data-tag={r.tag}>
                          <button className={s.check} type="button" role="checkbox" aria-checked={r.on} aria-label={`Keep ${r.label}`} disabled={busy} onClick={() => change(() => tickAdvisorRow(r.id, !r.on))} data-draft-tick />
                          <div className={s.dMain}>
                            <div className={s.dLine}>
                              <span className={s.lab}>{r.label}</span>
                              <span className={cx(s.tag, r.tag === "unsure" ? s.tUnknown : r.tag === "fixed" ? s.tCalc : s.tRec)}>{r.tag === "unsure" ? "Not sure" : r.tag === "fixed" ? "Corrected" : "You said"}</span>
                            </div>
                            <p className={s.dVal} data-draft-value>
                              {r.was ? (
                                <>
                                  <span className={s.was}>{r.was}</span>
                                  <span className={s.arrow}>→</span>
                                </>
                              ) : null}
                              {r.text}
                            </p>
                            {r.ask && r.on ? (
                              <div className={s.ask} data-draft-ask={r.ask.key}>
                                <span>{r.ask.question}</span>
                                <div className={s.chips}>
                                  {r.ask.options.map((o) => (
                                    <button key={o.value} className={s.chip} type="button" disabled={busy} onClick={() => change(() => answerAdvisor(r.ask!.key, o.value))} data-draft-answer={o.value}>
                                      {o.label}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                })}
              </>
            ) : (
              <p className={s.quote}>For example: “We do roofing, have two crews, sell around $100K a month, and I want to grow but cash is tight.”</p>
            )}
            <div className={s.mic} data-advisor-mic data-mic-state={mic.state}>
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
                  <span className={s.micWait} aria-hidden="true">
                    <Icon name="mic" />
                  </span>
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
                  <button className={s.micBtn} type="button" disabled={busy} onClick={mic.start} aria-label={draft.rows.length ? "Record a correction or more about your business" : "Record yourself telling about your business"} data-mic-start>
                    <Icon name="mic" />
                  </button>
                  <div className={s.micText}>
                    <b>{mic.state === "heard" ? "Tap to add more" : draft.rows.length ? "Tap to say a correction, or more" : "Tap and tell me about your business"}</b>
                    <span>Up to 2 minutes at a time. Or type it below — both work the same.</span>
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
              <span>{mic.state === "heard" ? "What I heard — fix anything" : draft.rows.length ? "Add or correct something" : "Your words"}</span>
              <textarea
                className={s.textarea}
                value={words}
                maxLength={TEXT_MAX}
                disabled={busy}
                onChange={(e) => typing(e.target.value)}
                placeholder={draft.rows.length ? "For example: No, we have three crews, not two." : "What kind of work you do, how many crews, about how much you sell in a month, where your leads come from, what holds you back…"}
                data-advisor-words
                data-spoken={spoken ? "yes" : "no"}
              />
            </label>
            <p className={s.fine}>
              Only what you type or say here is sent to the AI reader. Your JobFlex records, clients and company name are not sent. {MIC_WORDS.kept}
            </p>
            {tellError ? (
              <p className={s.error} role="alert" data-advisor-tell-error>
                {tellError}
              </p>
            ) : note ? (
              <p className={s.noteOk} role="status" data-advisor-tell-note>
                {note}
              </p>
            ) : null}
            <div className={s.actions}>
              {draft.rows.length ? (
                <>
                  <button className={cx(s.btn, s.primary)} type="button" disabled={busy || draft.ticked === 0} onClick={saveProfile} data-advisor-save>
                    {busy ? "Working…" : "Looks right — save my business profile"}
                  </button>
                  <button className={s.btn} type="button" disabled={busy || words.trim().length < 3} onClick={tell} data-advisor-send>
                    Add this
                  </button>
                  <button className={s.quiet} type="button" disabled={busy} onClick={() => change(() => discardAdvisorDraft())} data-advisor-discard>
                    Start over
                  </button>
                </>
              ) : (
                <button className={cx(s.btn, s.primary)} type="button" disabled={busy || words.trim().length < 3} onClick={tell} data-advisor-send>
                  {busy ? "Reading…" : "Send"}
                </button>
              )}
            </div>
          </section>

          <div className={s.tabPart} hidden={tab !== "talk"}>
            <AdvisorAsk initial={view.decision} onAnswered={(a) => setAnswers((list) => [...list.filter((x) => x.topic !== a.topic), a])} />
          </div>
        </>
      ) : null}

      <section className={s.card} data-advisor-stands>
        <div className={s.cardHead}>
          <h2>Where the build stands</h2>
          <span className={s.sub} data-advisor-stage>
            Stage {stage.now} of {stage.of} · {stage.name}
          </span>
        </div>
        <div className={s.two}>
          <div className={s.col}>
            <h3>What works today</h3>
            <ul className={s.list} data-advisor-today>
              {today.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
          <div className={s.col}>
            <h3>What is not there yet</h3>
            <ul className={cx(s.list, s.listNo)} data-advisor-not-yet>
              {notYet.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        </div>
        {/* Stage 20: leaving the pilot is one press, the person's own. */}
        <AdvisorLeave />
      </section>
    </div>
  );
}
