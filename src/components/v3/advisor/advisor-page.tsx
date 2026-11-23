"use client";

// BUSINESS ADVISOR · THE PAGE (2026-11-23, stages 2–3 — an internal test). Three screens so far, as the owner
// approved them in the tap-through preview: the welcome; "What would you like help with first?"; and the company's
// card — its focus and what JobFlex already holds about it, each fact with where it comes from. The one thing a
// person can change here is the focus (actions/advisor saveAdvisorFocus); every record shown is read, never changed.

import { useState, useTransition } from "react";
import { saveAdvisorFocus } from "@/actions/advisor";
import { INTERNAL_TEST } from "@/lib/advisor/gate";
import { ADVISOR_GOALS, ALSO_MAX, CHECKUP_GOAL, LATER_GOAL, goalName, type GoalId } from "@/lib/advisor/focus";
import type { KnownFact, KnownGroup } from "@/lib/advisor/known";
import type { AdvisorView } from "@/lib/advisor/server";
import s from "./advisor.module.css";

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
  const [view, setView] = useState(initial);
  const [step, setStep] = useState<Step>(initial.focus.primary ? "home" : "welcome");
  const [first, setFirst] = useState<GoalId | null>(initial.focus.primary);
  const [also, setAlso] = useState<GoalId[]>(initial.focus.also);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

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
        setView(res.view);
        setFirst(res.view.focus.primary);
        setAlso(res.view.focus.also);
        setStep("home");
      } catch {
        setError("That did not save. Check the connection and try again.");
      }
    });

  const changeFocus = () => {
    setFirst(view.focus.primary);
    setAlso(view.focus.also);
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
            {view.focus.primary ? (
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
                <b data-advisor-primary>{goalName(view.focus.primary)}</b>
                {view.focus.also.length ? <small data-advisor-also>Also: {view.focus.also.map((g) => goalName(g)).join(", ")}</small> : null}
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
                  <i className={cx(s.dot, s.dotMissing)} />
                  Not set in JobFlex
                </span>
              </div>
              <p className={s.fine}>“Recorded” means this is what JobFlex holds. It is not checked accounting, and no money is shown yet.</p>
            </div>
          </section>

          <section className={s.card} data-advisor-ask>
            <div className={s.cardHead}>
              <h2>What I will ask you</h2>
              <span className={s.sub}>JobFlex has no place for these</span>
            </div>
            <ul className={s.asks}>
              {view.askYou.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <p className={s.next}>Next: tell me about your business in your own words, by typing or talking (stages 5 and 6).</p>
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
