"use client";

// BUSINESS ADVISOR · THE PAGE (2026-11-23, stages 2–6 — an internal test). Three screens so far, as the owner
// approved them in the tap-through preview: the welcome; "What would you like help with first?"; and the company's
// card — its focus, what JobFlex already holds about it, and its numbers for a period, each with where it comes from
// and what it leaves out. The one thing a person can change here is the focus (actions/advisor saveAdvisorFocus);
// every record shown is read, never changed, and every figure is counted by code (lib/advisor/numbers).

import Link from "next/link";
import type { Route } from "next";
import { useState, useTransition } from "react";
import { answerAdvisor, discardAdvisorDraft, saveAdvisorFocus, saveAdvisorProfile, tellAdvisor, tickAdvisorRow } from "@/actions/advisor";
import { ADVISOR_HREF, INTERNAL_TEST } from "@/lib/advisor/gate";
import { ADVISOR_GOALS, ALSO_MAX, CHECKUP_GOAL, LATER_GOAL, goalName, type GoalId } from "@/lib/advisor/focus";
import type { KnownFact, KnownGroup } from "@/lib/advisor/known";
import { LABEL_WORD, WINDOWS, money, type AgeBucket, type Metric } from "@/lib/advisor/numbers";
import type { AdvisorView } from "@/lib/advisor/server";
import { FIELD_GROUPS, TEXT_MAX, type DraftRow } from "@/lib/advisor/understand";
import { MIC_WORDS, TAKE_MAX_SECONDS, clock, joinWords } from "@/lib/advisor/voice";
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

export function AdvisorPage({ initial, stage, today, notYet }: { initial: AdvisorView; stage: { now: number; of: number; name: string }; today: string[]; notYet: string[] }) {
  // Everything but the focus is the server's: a new period in the address re-reads it and hands it down again.
  const view = initial;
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
          <section className={s.biz} data-advisor-business>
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

          <section className={s.card} data-advisor-numbers data-window={view.numbers.windowDays}>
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

          <section className={s.card} data-advisor-tell data-advisor-draft={draft.rows.length ? "yes" : "no"}>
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
      </section>
    </div>
  );
}
