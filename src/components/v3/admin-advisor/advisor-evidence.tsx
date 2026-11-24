"use client";

// ADMIN → BUSINESS ADVISOR → EVIDENCE LIBRARY (2026-11-24; stage 8). The rules are lib/advisor/evidence; the buttons
// call actions/advisorEvidence. A source is cited by the Advisor only while it is Approved here.

import Link from "next/link";
import type { Route } from "next";
import { useRef, useState } from "react";
import { Chip, cx, useReveal } from "@/components/v3/admin-influencers/admin-ui";
import ui from "@/components/v3/admin-influencers/admin-ui.module.css";
import { approveAdvisorSource, checkAdvisorSource, confirmAdvisorSourceByHand, loadAdvisorCandidates, retireAdvisorSource, saveAdvisorSource, type SourceResult } from "@/actions/advisorEvidence";
import { DOC_TYPES, EVIDENCE_TOPICS, EVIDENCE_TOPIC_NAME, GRADES, GRADE_WORD, QUOTE_MAX_WORDS, STATUS_WORD, summarizeLibrary, whyNotApprove, type Source } from "@/lib/advisor/evidence";
import { ADVISOR_ADMIN_HREF, INTERNAL_TEST } from "@/lib/advisor/gate";
import s from "./admin-advisor.module.css";

const day = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};
const TONE = { PROPOSED: "wait", APPROVED: "ok", RETIRED: "mute" } as const;
const BLANK = { key: "", topic: "cash", publisher: "", title: "", docType: DOC_TYPES[0], url: "", publishedText: "", quote: "", claim: "", appliesTo: "", limits: "", license: "", grade: "B", note: "" };
type Draft = typeof BLANK;
const draftOf = (x: Source): Draft => ({ key: x.key, topic: x.topic, publisher: x.publisher, title: x.title, docType: x.docType as Draft["docType"], url: x.url, publishedText: x.publishedText, quote: x.quote, claim: x.claim, appliesTo: x.appliesTo, limits: x.limits, license: x.license, grade: x.grade, note: x.note ?? "" });

function SourceForm({ start, busy, onSave, label }: { start: Draft; busy: boolean; onSave: (d: Draft) => void; label: string }) {
  const [d, setD] = useState<Draft>(start);
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setD((x) => ({ ...x, [k]: e.target.value }));
  const text = (k: keyof Draft, name: string, hint?: string) => (
    <label className={s.fField}>
      <span>{name}</span>
      <input value={d[k]} onChange={set(k)} data-field={k} />
      {hint ? <small>{hint}</small> : null}
    </label>
  );
  const area = (k: keyof Draft, name: string, hint?: string) => (
    <label className={cx(s.fField, s.fWide)}>
      <span>{name}</span>
      <textarea value={d[k]} onChange={set(k)} data-field={k} />
      {hint ? <small>{hint}</small> : null}
    </label>
  );
  return (
    <div className={s.form} data-source-form>
      {text("publisher", "Publisher")}
      {text("title", "Title, as shown on the page")}
      {text("url", "Link", "A public https page")}
      {text("publishedText", "Date shown on the page", "Write “Not shown” if there is none")}
      <label className={s.fField}>
        <span>Topic</span>
        <select value={d.topic} onChange={set("topic")} data-field="topic">
          {EVIDENCE_TOPICS.map((t) => (
            <option key={t} value={t}>
              {EVIDENCE_TOPIC_NAME[t]}
            </option>
          ))}
        </select>
      </label>
      <label className={s.fField}>
        <span>Kind of document</span>
        <select value={d.docType} onChange={set("docType")} data-field="docType">
          {DOC_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </label>
      <label className={s.fField}>
        <span>Grade</span>
        <select value={d.grade} onChange={set("grade")} data-field="grade">
          {GRADES.map((g) => (
            <option key={g} value={g}>
              {g} · {GRADE_WORD[g]}
            </option>
          ))}
        </select>
      </label>
      {text("key", "Short name", "Letters, numbers and dashes: irs-p334-net-profit")}
      {area("quote", "The exact quotation", `Copied from the page, word for word. ${QUOTE_MAX_WORDS} words at most.`)}
      {area("claim", "What it supports", "One plain sentence, saying no more than the quotation does")}
      {area("appliesTo", "Applies to")}
      {area("limits", "Limits", "Where it does not apply. Required.")}
      {area("license", "Licence", "What the page or site says about reuse")}
      {area("note", "Note for the curator (optional)")}
      <div className={cx(s.fWide, s.formActions)}>
        <button className="btn btn-accent" type="button" disabled={busy} onClick={() => onSave(d)} data-source-save>
          {label}
        </button>
        <span className={s.hint}>Changing the link or the quotation sends a source back to Proposed, unchecked.</span>
      </div>
    </div>
  );
}

export function AdvisorEvidence({ sources: first, missing: firstMissing }: { sources: Source[]; missing: number }) {
  const rootRef = useRef<HTMLDivElement>(null);
  useReveal(rootRef);
  const [sources, setSources] = useState<Source[]>(first);
  const [missing, setMissing] = useState(firstMissing);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(0);
  const summary = summarizeLibrary(sources);
  const put = (x: Source) => setSources((list) => (list.some((y) => y.id === x.id) ? list.map((y) => (y.id === x.id ? x : y)) : [...list, x]));

  const act = async (id: string, call: () => Promise<SourceResult>, after?: () => void) => {
    setBusy(id);
    setError(null);
    try {
      const res = await call();
      if (!res.ok) return setError(res.error);
      put(res.source);
      after?.();
    } catch {
      setError("That did not go through. Check the connection and try again.");
    } finally {
      setBusy(null);
    }
  };
  // Every live source, one after another: 18 presses would be a chore, and the sites are asked one at a time.
  const [checking, setChecking] = useState<string | null>(null);
  const checkAll = async () => {
    setError(null);
    const live = sources.filter((x) => x.status !== "RETIRED");
    for (let i = 0; i < live.length; i++) {
      setChecking(`${i + 1} of ${live.length}`);
      setBusy(live[i].id);
      try {
        const res = await checkAdvisorSource(live[i].id);
        if (res.ok) put(res.source);
        else {
          setError(res.error);
          break;
        }
      } catch {
        setError("That did not go through. Check the connection and try again.");
        break;
      }
    }
    setBusy(null);
    setChecking(null);
  };
  const load = async () => {
    setBusy("load");
    setError(null);
    try {
      const res = await loadAdvisorCandidates();
      if (!res.ok) return setError(res.error);
      // The new rows carry ids made on the server: read the page again.
      window.location.reload();
    } catch {
      setError("That did not go through. Check the connection and try again.");
    } finally {
      setBusy(null);
      setMissing(0);
    }
  };

  return (
    <div className={s.root} ref={rootRef} data-advisor-evidence>
      <div className="page-head rv">
        <div>
          <div className="page-kicker">Business Advisor</div>
          <h1 className="page-title">Evidence library</h1>
          <p className={s.hint}>
            The outside sources the Advisor may cite. Each is one short exact quotation from a real page. A source can be cited only after its quotation was found on that page and you approved it. <Link href={ADVISOR_ADMIN_HREF as Route}>Back to the switch and the testers</Link>
          </p>
        </div>
        <Chip tone="bad">{INTERNAL_TEST}</Chip>
      </div>

      {error ? (
        <p className={s.error} role="alert" data-evidence-error>
          {error}
        </p>
      ) : null}

      <section className="card rv" data-evidence-summary>
        <div className={cx("card-head", ui.cardHead)}>
          <div className="card-titles">
            <div className="card-title">Where the library stands</div>
            <div className="card-sub">Only approved sources can appear under a piece of advice. Where a topic has none, the advice there stays a reasoned view.</div>
          </div>
        </div>
        <div className={cx(ui.facts, ui.facts4, s.facts)}>
          <div className={ui.fact}>
            <div className={ui.factL}>In the library</div>
            <div className={ui.factV} data-evidence-total>
              {summary.total}
            </div>
          </div>
          <div className={ui.fact}>
            <div className={ui.factL}>Approved by you</div>
            <div className={ui.factV} data-evidence-approved>
              {summary.approved}
            </div>
          </div>
          <div className={ui.fact}>
            <div className={ui.factL}>Proposed, waiting for you</div>
            <div className={ui.factV} data-evidence-proposed>
              {summary.proposed}
            </div>
          </div>
          <div className={ui.fact}>
            <div className={ui.factL}>Quotation not yet found on its page</div>
            <div className={ui.factV} data-evidence-unchecked>
              {summary.unchecked}
            </div>
          </div>
        </div>
        <div className={s.topicRow} data-evidence-topics>
          {summary.byTopic.map((t) => (
            <span key={t.topic} data-topic={t.topic}>
              <b>{t.name}</b> {t.approved} of {t.total} approved
            </span>
          ))}
        </div>
        {summary.total && summary.thin.length ? (
          <p className={s.pad} data-evidence-thin>
            <Chip tone="wait">No approved source yet</Chip> {summary.thin.join(" · ")}
          </p>
        ) : null}
        {summary.total - summary.retired > 0 ? (
          <div className={s.actions}>
            <button className="btn btn-ghost" type="button" disabled={busy !== null} onClick={() => void checkAll()} data-evidence-check-all>
              {checking ? `Checking ${checking}…` : "Check every link"}
            </button>
            <span className={s.hint}>Opens each source&apos;s page and looks for its quotation there. It approves nothing.</span>
          </div>
        ) : null}
        {missing > 0 ? (
          <div className={s.actions}>
            <button className="btn btn-accent" type="button" disabled={busy !== null} onClick={load} data-evidence-load>
              {busy === "load" ? "Adding…" : `Add the ${missing} researched ${missing === 1 ? "candidate" : "candidates"}`}
            </button>
            <span className={s.hint}>They were found on November 23, 2026 by opening each page. They come in as proposals: nothing is cited until you approve it.</span>
          </div>
        ) : null}
      </section>

      {EVIDENCE_TOPICS.map((topic) => {
        const list = sources.filter((x) => x.topic === topic);
        if (!list.length) return null;
        return (
          <section className="card rv" key={topic} data-evidence-topic={topic}>
            <div className={cx("card-head", ui.cardHead)}>
              <div className="card-titles">
                <div className="card-title">{EVIDENCE_TOPIC_NAME[topic]}</div>
              </div>
            </div>
            {list.map((x) => {
              const blocked = whyNotApprove(x);
              return (
                <article className={s.source} key={x.id} data-source={x.key} data-status={x.status} data-check={x.checkOk === true ? "ok" : x.checkOk === false ? "no" : "none"}>
                  <div className={s.sourceHead}>
                    <div>
                      <b>{x.publisher}</b>
                      <a href={x.url} target="_blank" rel="noopener noreferrer" data-source-link>
                        {x.title}
                      </a>
                    </div>
                    <div className={s.chips}>
                      <Chip tone={TONE[x.status]}>{STATUS_WORD[x.status]}</Chip>
                      <Chip tone="bp">Grade {x.grade}</Chip>
                      <Chip tone="mute">{x.docType}</Chip>
                    </div>
                  </div>
                  <blockquote className={s.quote} data-source-quote>
                    “{x.quote}”
                  </blockquote>
                  <dl className={s.sourceRows}>
                    <div>
                      <dt>What it supports</dt>
                      <dd>{x.claim}</dd>
                    </div>
                    <div>
                      <dt>Applies to</dt>
                      <dd>{x.appliesTo}</dd>
                    </div>
                    <div>
                      <dt>Limits</dt>
                      <dd>{x.limits}</dd>
                    </div>
                    <div>
                      <dt>Date on the page</dt>
                      <dd>{x.publishedText}</dd>
                    </div>
                    <div>
                      <dt>Licence</dt>
                      <dd>{x.license}</dd>
                    </div>
                    <div>
                      <dt>Grade {x.grade}</dt>
                      <dd>{GRADE_WORD[x.grade]}</dd>
                    </div>
                  </dl>
                  {x.note ? (
                    <p className={s.sourceNote} data-source-note>
                      {x.note}
                    </p>
                  ) : null}
                  <p className={s.checkLine} data-source-checkline data-ok={x.checkOk === true ? "yes" : x.checkOk === false ? "no" : "none"}>
                    {x.checkOk === null ? "Not checked yet: nobody has looked for the quotation on the page." : `${x.checkOk ? "✓" : "✗"} ${x.checkNote ?? ""} ${x.checkedBy ? `${x.checkHow === "hand" ? "By" : "Run by"} ${x.checkedBy}, ${day(x.checkedAt)}.` : ""}`}
                    {x.status === "APPROVED" ? ` Approved by ${x.approvedBy ?? "an admin"} on ${day(x.approvedAt)}; look again by ${day(x.nextReviewAt)}.` : ""}
                    {x.status === "RETIRED" ? ` Retired on ${day(x.retiredAt)}.` : ""}
                  </p>
                  <div className={s.actions}>
                    <button className="btn btn-ghost" type="button" disabled={busy !== null} onClick={() => void act(x.id, () => checkAdvisorSource(x.id))} data-source-check>
                      {busy === x.id ? "Working…" : "Check the link"}
                    </button>
                    {x.checkOk !== true && x.checkedAt ? (
                      <button className="btn btn-ghost" type="button" disabled={busy !== null} onClick={() => void act(x.id, () => confirmAdvisorSourceByHand(x.id))} data-source-hand>
                        I opened it, and the quotation is there
                      </button>
                    ) : null}
                    {x.status !== "APPROVED" ? (
                      <button className="btn btn-accent" type="button" disabled={busy !== null || blocked !== null} title={blocked ?? undefined} onClick={() => void act(x.id, () => approveAdvisorSource(x.id))} data-source-approve>
                        Approve
                      </button>
                    ) : null}
                    {x.status !== "RETIRED" ? (
                      <button className="btn btn-ghost" type="button" disabled={busy !== null} onClick={() => void act(x.id, () => retireAdvisorSource(x.id))} data-source-retire>
                        Retire
                      </button>
                    ) : null}
                    <button className="btn btn-ghost" type="button" disabled={busy !== null} onClick={() => setEditing(editing === x.id ? null : x.id)} data-source-edit>
                      {editing === x.id ? "Close" : "Correct it"}
                    </button>
                  </div>
                  {editing === x.id ? <SourceForm start={draftOf(x)} busy={busy !== null} label="Save the correction" onSave={(d) => void act(x.id, () => saveAdvisorSource(d, x.id), () => setEditing(null))} /> : null}
                </article>
              );
            })}
          </section>
        );
      })}

      <section className="card rv" data-evidence-add>
        <div className={cx("card-head", ui.cardHead)}>
          <div className="card-titles">
            <div className="card-title">Add a source</div>
            <div className="card-sub">Open the page yourself and copy the quotation word for word. A summary written by an AI is not a source.</div>
          </div>
        </div>
        <SourceForm key={adding} start={BLANK} busy={busy !== null} label="Add it as a proposal" onSave={(d) => void act("new", () => saveAdvisorSource(d, null), () => setAdding((n) => n + 1))} />
      </section>
    </div>
  );
}
