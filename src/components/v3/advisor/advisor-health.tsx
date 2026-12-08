"use client";

// BUSINESS ADVISOR · THE BUSINESS HEALTH REPORT, ITS FRAME (2026-11-26, stage 14 part 1 — an internal test). One
// screen first: how many areas stand on records, on the owner's words, or on too little — then each area, closed
// until opened, with what JobFlex recorded, what the owner told it, what is not known, and this period against the
// one before where the records carry a comparison. Everything shown was sorted and counted by plain code
// (lib/advisor/health); this file draws it. An unknown the owner can answer with a tap is answered here ("Add
// missing information"); the two buttons at the foot lead to the same conversation as the rest of the page.

import { CONFIDENCE_RULE, HEALTH_INTRO, HEALTH_NEXT, TREND_RULE, type Confidence, type HealthAreaView, type HealthFact, type HealthView } from "@/lib/advisor/health";
import { PAST_RULE } from "@/lib/advisor/pastFile";
import { REPORT_VIEW, type Based, type ReportView } from "@/lib/advisor/report";
import { HISTORY_NOTE } from "@/lib/advisor/reportHistory";
import type { ShownReport } from "@/lib/advisor/server";
import { FACT_WORD, NOT_READY } from "@/lib/advisor/snapshot";
import { AdvisorRate } from "./advisor-rate";
import s from "./advisor.module.css";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const STANDING: { id: Confidence; line: string }[] = [
  { id: "records", line: "stand on JobFlex records" },
  { id: "words", line: "stand on what you told me" },
  { id: "little", line: "have too little to say yet" },
];

function Fact({ f }: { f: HealthFact }) {
  return (
    <li className={s.hFact} data-health-fact={f.id} data-src={f.label}>
      <b>{FACT_WORD[f.label]}</b>
      <span>
        {f.name}: {f.text}
        {f.note ? <small>{f.note}</small> : null}
      </span>
    </li>
  );
}

function BasedOn({ based }: { based: Based[] }) {
  if (!based.length) return null;
  return (
    <div className={s.based} data-report-based>
      {based.map((b) => (
        <span className={s.src} key={`${b.label}:${b.name}`} data-src={b.label}>
          <b>{b.word}</b>
          {b.name}
          {b.label === "unknown" ? "" : `: ${b.text}`}
        </span>
      ))}
    </div>
  );
}

function Area({ a, reading, answered, busy, onAnswer, onTell }: { a: HealthAreaView; reading: ReportView["areas"][HealthAreaView["id"]] | null; answered: Record<string, string>; busy: boolean; onAnswer: (topic: string, answer: string) => void; onTell: () => void }) {
  const open = a.unknown.filter((u) => !(u.ask && answered[u.ask.topic]));
  return (
    <details className={s.hArea} data-health-area={a.id} data-confidence={a.confidence} data-reading={reading ? "yes" : "no"}>
      <summary>
        <b>{a.name}</b>
        <span className={cx(s.tag, a.confidence === "records" ? s.tRec : a.confidence === "words" ? s.tCalc : s.tUnknown)} data-health-confidence>
          {a.confidenceWord}
        </span>
        {reading?.urgencyWord ? (
          <span className={cx(s.tag, s.hUrgency)} data-report-urgency={reading.urgency}>
            {reading.urgencyWord}
          </span>
        ) : null}
        <small>
          {a.observed.length} recorded · {a.told.length} told · {plural(open.length + a.untold.length, "thing")} not known
          {a.past.length ? ` · ${a.past.length} from your file` : ""}
        </small>
      </summary>
      <div className={s.hBody}>
        <p className={s.sub}>{a.covers}</p>
        {reading ? (
          <div className={s.hReading} data-report-area={a.id}>
            <span className={s.lab}>The Advisor&apos;s reading</span>
            {reading.strengths.length ? (
              <ul className={s.hPoints} data-report-strengths>
                {reading.strengths.map((x) => (
                  <li key={x} data-kind="strength">
                    <b>Working</b>
                    <span>{x}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {reading.weaknesses.length ? (
              <ul className={s.hPoints} data-report-weaknesses>
                {reading.weaknesses.map((x) => (
                  <li key={x} data-kind="weakness">
                    <b>Risk</b>
                    <span>{x}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {reading.next ? (
              <p className={s.hNext} data-report-next>
                <b>Next:</b> {reading.next}
              </p>
            ) : null}
            <BasedOn based={reading.based} />
          </div>
        ) : null}
        {a.trends.length ? (
          <div data-health-trends>
            <span className={s.lab}>This period against the one before</span>
            <ul className={s.hTrends}>
              {a.trends.map((t) => (
                <li key={t.id} data-health-trend={t.id} data-direction={t.direction}>
                  <b>{t.name}</b>
                  <span>
                    {t.now}
                    <small>now</small>
                  </span>
                  <span>
                    {t.before}
                    <small>before</small>
                  </span>
                  <i>{t.word}</i>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {a.observed.length ? (
          <div>
            <span className={s.lab}>What JobFlex recorded</span>
            <ul className={s.hFacts}>
              {a.observed.map((f) => (
                <Fact key={f.id} f={f} />
              ))}
            </ul>
          </div>
        ) : null}
        {a.told.length || a.unknown.some((u) => u.ask && answered[u.ask.topic]) ? (
          <div>
            <span className={s.lab}>What you told me</span>
            <ul className={s.hFacts}>
              {a.told.map((f) => (
                <Fact key={f.id} f={f} />
              ))}
              {a.unknown.map((u) =>
                u.ask && answered[u.ask.topic] ? (
                  <li className={s.hFact} key={u.id} data-health-answered={u.ask.topic} data-src="told">
                    <b>{FACT_WORD.told}</b>
                    <span>
                      {u.ask.ask} {answered[u.ask.topic]}
                    </span>
                  </li>
                ) : null,
              )}
            </ul>
          </div>
        ) : null}
        {a.past.length ? (
          <div data-health-past={a.id}>
            <span className={s.lab}>From your past file — the months it names, not today</span>
            <ul className={s.hFacts}>
              {a.past.map((f) => (
                <Fact key={f.id} f={f} />
              ))}
            </ul>
          </div>
        ) : null}
        {open.length || a.untold.length ? (
          <div data-health-unknown>
            <span className={s.lab}>Not known yet</span>
            <ul className={s.hAsks}>
              {open.map((u) => (
                <li key={u.id} data-health-ask={u.ask?.topic ?? u.id}>
                  {u.ask ? (
                    <>
                      <span>{u.ask.ask}</span>
                      <div className={s.chips}>
                        {u.ask.options.map((o) => (
                          <button key={o} className={s.chip} type="button" disabled={busy} onClick={() => onAnswer(u.ask!.topic, o)} data-health-answer={o}>
                            {o}
                          </button>
                        ))}
                      </div>
                    </>
                  ) : (
                    <span>
                      <b>{u.name}.</b> {u.why}
                    </span>
                  )}
                </li>
              ))}
              {a.untold.length ? (
                <li data-health-untold>
                  <span>You have not told me: {a.untold.join(", ")}.</span>
                  <button className={s.quiet} type="button" onClick={onTell}>
                    Tell me in your own words
                  </button>
                </li>
              ) : null}
            </ul>
          </div>
        ) : null}
        {a.limit ? (
          <p className={s.note} data-health-limit>
            {a.limit}
          </p>
        ) : null}
      </div>
    </details>
  );
}

export function AdvisorHealth({ ratings, health, report, ready, writing, reportError, answered, busy, error, hidden, onWrite, onAnswer, onTell, onAsk }: { ratings: Record<string, { verdict: "up" | "down"; note: string }>; health: HealthView | null; report: ShownReport | null; ready: boolean; writing: boolean; reportError: string | null; answered: Record<string, string>; busy: boolean; error: string | null; hidden: boolean; onWrite: () => void; onAnswer: (topic: string, answer: string) => void; onTell: () => void; onAsk: () => void }) {
  const questions = report ? report.questions.filter((q) => !answered[q.topic]) : [];
  return (
    <section className={s.card} data-advisor-health data-health={health ? "yes" : "no"} data-report={report ? "yes" : "no"} hidden={hidden} aria-busy={busy || writing}>
      <div className={s.cardHead}>
        <h2>Business health report</h2>
        {health ? (
          <span className={s.sub} data-health-asof>
            Records as of {health.recordsAsOf}
            {health.toldAsOf ? ` · you last told me something on ${health.toldAsOf}` : ""}
          </span>
        ) : null}
      </div>
      {!health ? (
        <p className={s.note} data-health-none>
          I could not read your records for the report just now. Nothing was changed; open this tab again in a moment.
        </p>
      ) : (
        <>
          {report ? (
            <div data-report>
              <div className={s.aHero} data-report-summary>
                <span className={s.lab}>Where your business stands today</span>
                <p>{report.summary}</p>
              </div>
              <p className={s.sub} data-report-made>
                Written {report.madeLabel}. Look again on {report.reviewLabel}.
              </p>
              {report.compare ? (
                <div className={s.hSince} data-report-since>
                  <span className={s.lab}>Since your report of {report.compare.sinceLabel}</span>
                  {report.compare.facts.length ? (
                    <ul className={s.hChanges} data-report-since-facts>
                      {report.compare.facts.map((c) => (
                        <li key={c.name}>
                          <b>{c.name}</b>
                          <span>
                            {c.was} <i aria-hidden="true">→</i> <span className={s.srOnly}>now </span>
                            {c.now}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className={s.sub} data-report-since-same>
                      None of the facts it stands on changed since then.
                    </p>
                  )}
                  <ul className={s.hChanges} data-report-since-ranks>
                    {report.compare.ranks.map((r) => (
                      <li key={r.area} data-rank-area={r.area}>
                        <b>{r.areaName}</b>
                        <span>{r.word}</span>
                      </li>
                    ))}
                  </ul>
                  {report.compare.urgency.length ? (
                    <ul className={s.hChanges} data-report-since-urgency>
                      {report.compare.urgency.map((u) => (
                        <li key={u.area}>
                          <b>{u.areaName}</b>
                          <span>
                            {u.was} <i aria-hidden="true">→</i> <span className={s.srOnly}>now </span>
                            {u.now}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
              <div data-report-priorities>
                <span className={s.lab}>The top three, most important first</span>
                <ol className={s.hTop}>
                  {report.priorities.map((p) => (
                    <li key={p.n} data-report-priority={p.n} data-area={p.area}>
                      <div className={s.hTopHead}>
                        <i>{p.n}</i>
                        <b>{p.title}</b>
                        <span className={cx(s.tag, s.tRec)}>{p.areaName}</span>
                      </div>
                      <p>{p.why}</p>
                      {p.firstStep ? (
                        <p className={s.hNext}>
                          <b>First step:</b> {p.firstStep}
                        </p>
                      ) : null}
                      <BasedOn based={p.based} />
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          ) : null}
          <p className={s.sub} data-health-intro>
            {HEALTH_INTRO}
          </p>
          <div className={s.sum} data-health-standing>
            {STANDING.map((x) => (
              <div key={x.id} data-health-stand={x.id}>
                <b>{health.standing[x.id]}</b>
                <span>
                  of {health.areas.length} areas {x.line}
                </span>
              </div>
            ))}
          </div>
          {health.aims.length ? (
            <div data-health-aims>
              <span className={s.lab}>What you want, and what worries you</span>
              <div className={s.based}>
                {health.aims.map((f) => (
                  <span className={s.src} key={f.id} data-src="told">
                    <b>{FACT_WORD.told}</b>
                    {f.name}: {f.text}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
          <div className={s.hAreas} data-health-areas>
            {health.areas.map((a) => (
              <Area key={a.id} a={a} reading={report?.areas[a.id] ?? null} answered={answered} busy={busy} onAnswer={onAnswer} onTell={onTell} />
            ))}
          </div>
          {error ? (
            <p className={s.error} role="alert" data-health-error>
              {error}
            </p>
          ) : null}
          {health.past ? (
            <details className={s.hRules} data-health-past-rules>
              <summary>
                What your past files show ({health.past.shown}){health.past.notes.length ? `, and what they cannot (${health.past.notes.length})` : ""}
              </summary>
              <div className={s.hBody}>
                <p>{PAST_RULE}</p>
                {health.past.notes.length ? (
                  <ul className={s.list}>
                    {health.past.notes.map((n) => (
                      <li key={n} data-health-past-note>
                        {n}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p className={s.sub} data-health-past-files>
                  From {health.past.files.map((f) => f.file).join(", ")}. Bring in or take away a file on My business.
                </p>
              </div>
            </details>
          ) : null}
          <details className={s.hRules} data-health-compare>
            <summary>{health.trends.none ? "Why nothing is compared with an earlier period" : `What I compare with the period before (${health.trends.shown}), and what I do not (${health.trends.not.length})`}</summary>
            <div className={s.hBody}>
              {health.trends.none ? (
                <p data-health-no-trends>{health.trends.none}</p>
              ) : (
                <>
                  <p>
                    I compare {health.trends.periodNow} with {health.trends.periodBefore}. {TREND_RULE}
                  </p>
                  {health.trends.not.length ? (
                    <ul className={s.list}>
                      {health.trends.not.map((n) => (
                        <li key={n.id} data-health-not-compared={n.id}>
                          <b>{n.name}.</b> {n.why}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </>
              )}
              <p data-health-rule>{CONFIDENCE_RULE}</p>
            </div>
          </details>
          {report ? (
            <div className={s.hPlan} data-report-plan>
              {report.consequences.length ? (
                <div data-report-consequences>
                  <span className={s.lab}>If the top three are left as they are</span>
                  <ul className={s.list}>
                    {report.consequences.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {(
                [
                  ["plan7", "The next 7 days", report.plan7],
                  ["plan30", "The 30 days after", report.plan30],
                  ["plan90", "By 90 days", report.plan90],
                ] as const
              ).map(([id, name, rows]) =>
                rows.length ? (
                  <div key={id} data-report-steps={id}>
                    <span className={s.lab}>{name}</span>
                    <ul className={s.list}>
                      {rows.map((x) => (
                        <li key={x}>{x}</li>
                      ))}
                    </ul>
                  </div>
                ) : null,
              )}
              {questions.length ? (
                <div data-report-questions>
                  <span className={s.lab}>Answers that would sharpen this report</span>
                  <ul className={s.hAsks}>
                    {questions.map((q) => (
                      <li key={q.topic} data-report-question={q.topic}>
                        <span>{q.ask}</span>
                        <div className={s.chips}>
                          {q.options.map((o) => (
                            <button key={o} className={s.chip} type="button" disabled={busy} onClick={() => onAnswer(q.topic, o)} data-report-answer={o}>
                              {o}
                            </button>
                          ))}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {report.past.length ? (
                <details className={s.hRules} data-report-past>
                  <summary>Earlier reports ({report.past.length})</summary>
                  <div className={s.hBody}>
                    <p className={s.sub}>{HISTORY_NOTE}</p>
                    <ul className={s.list}>
                      {report.past.map((p) => (
                        <li key={p.madeAt} data-report-past-item>
                          <b>{p.label}.</b> {p.top.map((t, i) => `${i + 1}. ${t.title} (${t.areaName})`).join(" ")}
                        </li>
                      ))}
                    </ul>
                  </div>
                </details>
              ) : null}
              <p className={s.note} data-report-what>
                {REPORT_VIEW}
              </p>
              {/* Stage 20 part 2: was this report useful? One rating per person per report. */}
              <AdvisorRate key={`report:${report.madeAt}`} kind="report" itemKey={report.madeAt} initial={ratings[`report:${report.madeAt}`] ?? null} />
            </div>
          ) : null}
          {reportError ? (
            <p className={s.error} role="alert" data-report-error>
              {reportError}
            </p>
          ) : null}
          <div className={s.hActions}>
            {ready ? (
              <button className={cx(s.btn, s.primary)} type="button" disabled={writing} onClick={onWrite} data-report-write>
                {writing ? "Reading your facts…" : report ? "Update my health report" : "Write my health report"}
              </button>
            ) : null}
            <button className={cx(s.btn, !ready && s.primary)} type="button" onClick={onAsk} data-health-discuss>
              Discuss this with the Advisor
            </button>
            <button className={s.btn} type="button" onClick={onTell} data-health-add>
              Add missing information
            </button>
          </div>
          <p className={s.sub} data-health-next>
            {ready ? HEALTH_NEXT : NOT_READY}
          </p>
        </>
      )}
    </section>
  );
}
