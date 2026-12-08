"use client";

// BUSINESS ADVISOR · THE WEEKLY REVIEW (2026-11-27, stage 17 part 1 — an internal test). On Today, under what matters:
// what changed since last time, up to three things that need a decision, money at risk, the goal, what happened to the
// advice already given, what can wait, and what the Advisor learned. Every line is lib/advisor/weekly, worked out on
// the server by plain code — no AI. The owner marks each piece of advice (Doing, Done, Put off, Not for me, Do this
// first) and keeps the week ("Done with this week"); nothing is sent to anyone. Stage 18: where one of the AI
// Operator's look-ups fits a piece of advice (lib/advisor/handoff), "Hand to AI Operator" opens the Operator with that
// question in its box — the Operator's own door (components/v3/assistant/events) — and notes when; nothing more.

import { useEffect, useRef, useState, useTransition } from "react";
import { firstAdvisorFollow, handAdvisorItem, keepAdvisorWeek, markAdvisorFollow, readAdvisorWeekly, type WeeklyResult } from "@/actions/advisor";
import { openAssistant } from "@/components/v3/assistant/events";
import { HANDOFF_NOTE } from "@/lib/advisor/handoff";
import { AdvisorRate } from "./advisor-rate";
import { LATER_DAYS, WEEKLY_INTRO, type WeekItem, type WeeklyView } from "@/lib/advisor/weekly";
import s from "./advisor.module.css";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Dec 4" — the same on the server and in the browser. */
const day = (iso: string) => `${MONTHS[new Date(iso).getUTCMonth()]} ${new Date(iso).getUTCDate()}`;
const LATER_WORD: Record<number, string> = { 7: "A week", 14: "Two weeks", 30: "A month" };
const CHECK_LEAD = { verified: "Verified in JobFlex: ", notYet: "Not in JobFlex's records yet: ", cannot: "" } as const;

function Item({ x, busy, first, onMark, onFirst, onHand }: { x: WeekItem; busy: boolean; first: boolean; onMark: (key: string, state: string, days?: number) => void; onFirst: (key: string, on: boolean) => void; onHand: (key: string, request: string, opener: HTMLElement) => void }) {
  const [later, setLater] = useState(false);
  const tone = x.state === "done" ? (x.check.kind === "verified" ? s.tRec : s.tCalc) : x.state === "no" || x.state === "later" ? s.tUnknown : null;
  return (
    <li className={s.wItem} data-week-item={x.key} data-state={x.state} data-check={x.check.kind}>
      <div className={s.wHead}>
        <span className={s.lab}>
          {x.sourceName} · {x.areaName}
        </span>
        <span className={cx(s.tag, tone)} data-week-state>
          {x.stateWord}
          {x.until ? ` until ${day(x.until)}` : ""}
        </span>
      </div>
      <b className={s.wTitle}>{x.title}</b>
      {x.back ? <small className={s.fine}>Back from being put off.</small> : null}
      {x.firstStep && x.state !== "done" && x.state !== "no" ? <small className={s.fine}>First step: {x.firstStep}</small> : null}
      {x.state !== "no" && x.check.text ? (
        <p className={cx(s.wCheck, x.check.kind === "verified" && s.wVerified)} data-week-check={x.check.kind}>
          {CHECK_LEAD[x.check.kind]}
          {x.check.text}
        </p>
      ) : null}
      <div className={s.wBtns}>
        {x.state !== "doing" && x.state !== "done" ? (
          <button className={cx(s.btn, s.small)} type="button" disabled={busy} onClick={() => onMark(x.key, "doing")} data-week-mark="doing">
            Doing
          </button>
        ) : null}
        {x.state !== "done" ? (
          <button className={cx(s.btn, s.small)} type="button" disabled={busy} onClick={() => onMark(x.key, "done")} data-week-mark="done">
            Done
          </button>
        ) : null}
        {x.state !== "later" && x.state !== "done" ? (
          <button className={cx(s.btn, s.small)} type="button" disabled={busy} aria-expanded={later} onClick={() => setLater((v) => !v)} data-week-mark="later">
            Put off…
          </button>
        ) : null}
        {x.state !== "no" && x.state !== "done" ? (
          <button className={cx(s.btn, s.small)} type="button" disabled={busy} onClick={() => onMark(x.key, "no")} data-week-mark="no">
            Not for me
          </button>
        ) : null}
        {x.state !== "open" ? (
          <button className={cx(s.btn, s.small)} type="button" disabled={busy} onClick={() => onMark(x.key, "open")} data-week-mark="open">
            {x.state === "done" ? "Not done after all" : "Back to suggested"}
          </button>
        ) : null}
        {first ? (
          <button className={cx(s.btn, s.small, x.first && s.primary)} type="button" disabled={busy} aria-pressed={x.first} onClick={() => onFirst(x.key, !x.first)} data-week-first>
            {x.first ? "First — undo" : "Do this first"}
          </button>
        ) : null}
      </div>
      {x.handoff && x.state !== "done" && x.state !== "no" ? (
        <div className={s.wHand} data-week-handoff={x.key}>
          <span>
            Asks the AI Operator: <b>“{x.handoff.request}”</b>
          </span>
          <button className={cx(s.btn, s.small)} type="button" disabled={busy} onClick={(e) => onHand(x.key, x.handoff!.request, e.currentTarget)} data-week-hand>
            Hand to AI Operator
          </button>
          {x.handoff.handedAt ? (
            <small className={s.fine} data-week-handed>
              Handed to the AI Operator on {day(x.handoff.handedAt)}.
            </small>
          ) : null}
          <small className={s.fine}>{HANDOFF_NOTE}</small>
        </div>
      ) : null}
      {later ? (
        <div className={s.chips} role="group" aria-label="Put it off for">
          {LATER_DAYS.map((d) => (
            <button
              key={d}
              className={s.chip}
              type="button"
              disabled={busy}
              onClick={() => {
                setLater(false);
                onMark(x.key, "later", d);
              }}
              data-week-later={d}
            >
              {LATER_WORD[d]}
            </button>
          ))}
        </div>
      ) : null}
    </li>
  );
}

export function AdvisorWeekly({ ratings, initial, done, hidden, onDone }: { ratings: Record<string, { verdict: "up" | "down"; note: string }>; initial: WeeklyView | null; done: number[]; hidden: boolean; onDone: (done: number[]) => void }) {
  const [view, setView] = useState<WeeklyView | null>(initial);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // A tick on Today changes a piece of advice here too: read the review again — but not after a mark made here.
  const ours = useRef<string>(done.join());
  const doneKey = done.join();
  useEffect(() => {
    if (doneKey === ours.current) return;
    ours.current = doneKey;
    let live = true;
    readAdvisorWeekly()
      .then((res) => {
        if (live && res.ok) setView(res.weekly);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [doneKey]);

  const run = (call: () => Promise<WeeklyResult>) =>
    start(async () => {
      setError(null);
      try {
        const res = await call();
        if (!res.ok) return setError(res.error);
        setView(res.weekly);
        ours.current = res.done.join();
        onDone(res.done);
      } catch {
        setError("That did not save. Check the connection and try again.");
      }
    });
  const mark = (key: string, state: string, days?: number) => run(() => markAdvisorFollow(key, state, days ?? null));
  const first = (key: string, on: boolean) => run(() => firstAdvisorFollow(key, on));
  // The Operator opens on the press itself, with the look-up in its box; then the hand-off is noted.
  const hand = (key: string, request: string, opener: HTMLElement) => {
    openAssistant(opener, request);
    run(() => handAdvisorItem(key));
  };

  if (!view) {
    return (
      <section className={s.card} data-advisor-weekly data-weekly="none" hidden={hidden}>
        <div className={s.cardHead}>
          <h2>This week</h2>
        </div>
        <p className={s.note}>I could not work out this week&apos;s review just now. Nothing was changed; open this tab again in a moment.</p>
      </section>
    );
  }
  const list = (items: WeekItem[], withFirst: boolean) => (
    <ul className={s.wList}>
      {items.map((x) => (
        <Item key={x.key} x={x} busy={busy} first={withFirst} onMark={mark} onFirst={first} onHand={hand} />
      ))}
    </ul>
  );
  return (
    <section className={s.card} data-advisor-weekly data-week={view.week} data-kept={view.keptAt ? "yes" : "no"} hidden={hidden} aria-busy={busy}>
      <div className={s.cardHead}>
        <h2>This week</h2>
        <span className={s.sub} data-week-label>
          {view.weekLabel}
          {view.since ? ` · since ${view.since.label}` : ""}
        </span>
      </div>
      <p className={s.sub} data-weekly-intro>
        {WEEKLY_INTRO}
      </p>

      <div className={s.wSection} data-week-decide={view.decide.length}>
        <span className={s.lab}>What needs a decision</span>
        {view.decide.length ? list(view.decide, true) : <p className={s.fine}>Nothing is waiting for a decision. A new advice (My plan) or a health report brings the next things to decide.</p>}
      </div>

      <div className={s.wSection} data-week-money>
        <span className={s.lab}>Money at risk, and money waiting</span>
        <ul className={s.list}>
          {[view.money.late, view.money.owed, view.money.open, view.money.none].filter(Boolean).map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
        <p className={s.fine}>From JobFlex&apos;s invoices and proposals.</p>
      </div>

      <div className={cx(s.changed, s.wSection)} data-week-changed={view.changed.length}>
        <span className={s.lab}>What changed{view.since ? ` since ${view.since.label}` : ""}</span>
        {view.changed.length ? (
          <ul>
            {view.changed.map((c) => (
              <li key={c.name} data-week-change>
                <b>{c.name}</b>
                <span>
                  {c.was} → <em>{c.now}</em>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p>{view.since ? "Nothing I can see has changed since then." : "This is your first week: next week I set it beside this one."}</p>
        )}
      </div>

      <div className={s.wSection} data-week-goals>
        <span className={s.lab}>Your goal</span>
        <ul className={s.list}>
          {view.goals.focus ? <li>Your focus: {view.goals.focus}.</li> : null}
          {view.goals.target ? (
            <li data-week-target>
              Your target: {view.goals.target}
              {view.goals.now ? `. Now: ${view.goals.now} (${view.goals.nowFrom?.toLowerCase()}).` : ". Where you are now is not known yet — see the Growth tab."}
            </li>
          ) : (
            <li>No growth target set. Set one on the Growth tab to follow it here.</li>
          )}
          {view.goals.target && !view.goals.followed ? <li data-week-follow-hint>Pick a pace on the Growth tab to follow your plan week by week.</li> : null}
          {view.goals.due.map((m) => (
            <li key={m.key} data-week-due={m.key} data-check={m.checkKind}>
              <b>
                {m.late ? "Past due" : "Due"} {m.due}: {m.title}
              </b>{" "}
              — {m.stateWord}. <small className={s.fine}>{m.check}</small>
            </li>
          ))}
        </ul>
        {view.goals.hold ? (
          <p className={cx(s.note, s.noteWarn)} data-week-hold>
            {view.goals.hold.text}
            {view.goals.hold.slower ? ` Or plan at ${view.goals.hold.slower} on the Growth tab.` : ""}
          </p>
        ) : null}
        {view.goals.followed ? <p className={s.fine}>Mark the plan&apos;s steps on the Growth tab.</p> : null}
      </div>

      <div className={s.wSection} data-week-followed={view.followed.length}>
        <span className={s.lab}>What happened to your advice{view.since ? ` since ${view.since.label}` : ""}</span>
        {view.followed.length ? list(view.followed, false) : <p className={s.fine}>Nothing marked yet. Mark a piece of advice Doing or Done above, and I follow it here.</p>}
      </div>

      {view.wait.length ? (
        <div className={s.wSection} data-week-wait={view.wait.length}>
          <span className={s.lab}>What can wait</span>
          {list(view.wait, false)}
        </div>
      ) : null}

      <div className={s.wSection} data-week-learned>
        <span className={s.lab}>What I learned, and what is still uncertain</span>
        <ul className={s.list}>
          <li>{view.learned.length ? `You told me: ${view.learned.join(", ")}.` : "Nothing new told since last time."}</li>
          <li>{view.uncertain ? `${view.uncertain} ${view.uncertain === 1 ? "question" : "questions"} about your business ${view.uncertain === 1 ? "is" : "are"} still open — answer them on the Health report.` : "No open questions about your business."}</li>
        </ul>
      </div>

      {error ? (
        <p className={s.error} role="alert" data-week-error>
          {error}
        </p>
      ) : null}
      {/* Stage 20 part 2: was this week's review useful? */}
      <AdvisorRate key={`weekly:${view.week}`} kind="weekly" itemKey={view.week} initial={ratings[`weekly:${view.week}`] ?? null} />
      <div className={s.wKeep}>
        {view.keptAt ? (
          <p className={s.noteOk} role="status" data-week-kept>
            You went through this week on {day(view.keptAt)}. Next week I set it beside this one.
          </p>
        ) : null}
        <button className={cx(s.btn, !view.keptAt && s.primary)} type="button" disabled={busy} onClick={() => run(() => keepAdvisorWeek())} data-week-keep>
          {view.keptAt ? "Keep it again as it is now" : "Done with this week"}
        </button>
      </div>
    </section>
  );
}
