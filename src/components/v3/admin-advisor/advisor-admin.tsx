"use client";

// ADMIN → BUSINESS ADVISOR (owner, 2026-11-23; stage 2). The lock, in one page: the switch, the testers, the tests
// to walk by hand, the log. The rule itself is lib/advisor/gate `allowed`; the three buttons call actions/advisorAdmin.

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Chip, Empty, Meta, cx, useReveal } from "@/components/v3/admin-influencers/admin-ui";
import ui from "@/components/v3/admin-influencers/admin-ui.module.css";
import { addAdvisorTesterByEmail, addThisAccountAsAdvisorTester, lookUpAdvisorTester, removeAdvisorTesterAction, saveAdvisorOffer, setAdvisorCeiling, setAdvisorCompanyCeiling, setAdvisorEnabled, type TesterLookup } from "@/actions/advisorAdmin";
import { dollars, spentWords } from "@/lib/advisor/meter";
import type { MeterRead } from "@/lib/advisor/meterServer";
import { ADVISOR_HREF, INTERNAL_TEST, type AdvisorLogRow } from "@/lib/advisor/gate";
import type { TesterNamed } from "@/lib/advisor/access";
import s from "./admin-advisor.module.css";

type Here = { userId: string; organizationId: string; name: string; company: string } | null;

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) || d.getTime() === 0 ? "" : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};

type Price = { monthly: string; trialDays: string; included: string; cancel: string; words: string; setAt: string } | null;

export function AdvisorAdmin({ companyCeilingCents, price, consents, meter, on, testers, here, log, stage, today, notYet, checklist }: { companyCeilingCents: number; price: Price; consents: { at: string; by: string; price: string; trial: string | null }[]; meter: MeterRead; on: boolean; testers: TesterNamed[]; here: Here; log: AdvisorLogRow[]; stage: { now: number; of: number; name: string }; today: string[]; notYet: string[]; checklist: { id: string; what: string; how: string }[] }) {
  const rootRef = useRef<HTMLDivElement>(null);
  useReveal(rootRef);
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [askOff, setAskOff] = useState(false);
  const [limit, setLimit] = useState(String(meter.ceilingCents / 100));
  const [companyLimit, setCompanyLimit] = useState(String(companyCeilingCents / 100));
  const [email, setEmail] = useState("");
  const [found, setFound] = useState<Extract<TesterLookup, { ok: true }> | null>(null);
  const lookUp = () =>
    start(async () => {
      setError(null);
      setFound(null);
      try {
        const res = await lookUpAdvisorTester(email);
        if (!res.ok) return setError(res.error);
        setFound(res);
      } catch {
        setError("That did not go through. Check the connection and try again.");
      }
    });
  const [form, setForm] = useState({ monthly: price?.monthly ?? "", trialDays: price?.trialDays ?? "", included: price?.included ?? "", cancel: price?.cancel ?? "" });

  const run = (call: () => Promise<{ ok: true } | { ok: false; error: string }>) =>
    start(async () => {
      setError(null);
      try {
        const res = await call();
        if (!res.ok) setError(res.error);
        else router.refresh();
      } catch {
        setError("That did not go through. Check the connection and try again.");
      }
    });

  const hereIsTester = !!here && testers.some((t) => t.userId === here.userId && t.organizationId === here.organizationId);
  const canOpen = on && hereIsTester;

  return (
    <div ref={rootRef} className={s.root} data-admin-advisor data-advisor-on={on ? "yes" : "no"}>
      <div className="page-head rv">
        <div>
          <div className="kicker">Platform · Tools · {INTERNAL_TEST}</div>
          <h1 className="page-title">Business Advisor</h1>
        </div>
        {canOpen ? (
          <a className="btn btn-primary" href={ADVISOR_HREF} data-advisor-open>
            Open the Advisor
          </a>
        ) : null}
      </div>

      {error ? (
        <p className={s.error} role="alert" data-advisor-error>
          {error}
        </p>
      ) : null}

      <section className="card rv" data-advisor-switch>
        <div className={cx("card-head", ui.cardHead)}>
          <div className="card-titles">
            <div className="card-title">The switch</div>
            <div className="card-sub">Off means nobody sees the Advisor, testers included. It is off after every deploy until you turn it on, and turning it off works at once.</div>
          </div>
        </div>
        <div className={cx(ui.facts, ui.facts4, s.facts)}>
          <div className={ui.fact}>
            <div className={ui.factL}>Right now</div>
            <div className={ui.factV} data-advisor-state>
              <Chip tone={on ? "ok" : "mute"}>{on ? "On for testers" : "Off for everyone"}</Chip>
            </div>
          </div>
          <div className={ui.fact}>
            <div className={ui.factL}>Testers</div>
            <div className={ui.factV} data-advisor-count>
              {testers.length}
            </div>
          </div>
          <div className={ui.fact}>
            <div className={ui.factL}>Customers who see it</div>
            <div className={ui.factV}>
              <Chip tone="bp">None</Chip>
            </div>
          </div>
          <div className={ui.fact}>
            <div className={ui.factL}>Build</div>
            <div className={ui.factV} data-advisor-stage>
              Stage {stage.now} of {stage.of}
            </div>
          </div>
        </div>
        <div className={s.actions}>
          {on ? (
            askOff ? (
              <>
                <span className={s.ask}>Turn it off for every tester now?</span>
                <button className="btn btn-primary" type="button" disabled={busy} onClick={() => { setAskOff(false); run(() => setAdvisorEnabled(false)); }} data-advisor-off-yes>
                  Yes, turn it off
                </button>
                <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => setAskOff(false)}>
                  Keep it on
                </button>
              </>
            ) : (
              <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => setAskOff(true)} data-advisor-off>
                Turn it off
              </button>
            )
          ) : (
            <button className="btn btn-primary" type="button" disabled={busy} onClick={() => run(() => setAdvisorEnabled(true))} data-advisor-on-btn>
              Turn it on for the testers
            </button>
          )}
          {on && !testers.length ? <span className={s.hint}>It is on, but the list is empty, so still nobody sees it.</span> : null}
        </div>
      </section>

      <section className="card rv" data-advisor-testers>
        <div className={cx("card-head", ui.cardHead)}>
          <div className="card-titles">
            <div className="card-title">Testers</div>
            <div className="card-sub">Each tester is one person in one company. Being a platform admin does not put anyone on this list, and a tester who steps into another company does not take the Advisor along.</div>
          </div>
        </div>
        {testers.length === 0 ? (
          <div className={s.pad}>
            <Empty>Nobody is on the list yet.</Empty>
          </div>
        ) : (
          <div className={cx(ui.tbl, s.pad)} role="table" aria-label="Advisor testers">
            {testers.map((t) => (
              <div key={`${t.userId}:${t.organizationId}`} className={cx(ui.tr, s.cols)} role="row" data-advisor-tester={t.userId}>
                <span>
                  <span className={ui.tdName}>{t.name}</span>
                  <span className={ui.tdSub}>{t.email && t.email !== t.name ? `${t.email} · ` : ""}{t.company}</span>
                </span>
                <span className={s.cell}>{t.gone ? <Chip tone="bad">No longer in that company</Chip> : <span className={ui.tdSub}>Added {when(t.addedAt)}{t.addedBy ? ` by ${t.addedBy}` : ""}</span>}</span>
                <span>
                  <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => run(() => removeAdvisorTesterAction(t.userId, t.organizationId))} data-advisor-remove>
                    Remove
                  </button>
                </span>
              </div>
            ))}
          </div>
        )}
        <div className={s.actions}>
          {here ? (
            hereIsTester ? (
              <span className={s.hint} data-advisor-here="tester">
                The dashboard account on this browser, {here.name} at {here.company}, is on the list.
              </span>
            ) : (
              <>
                <button className="btn btn-primary" type="button" disabled={busy} onClick={() => run(() => addThisAccountAsAdvisorTester())} data-advisor-add>
                  Add this account
                </button>
                <span className={s.hint} data-advisor-here="not-yet">
                  The dashboard account on this browser: {here.name} at {here.company}.
                </span>
              </>
            )
          ) : (
            <span className={s.hint} data-advisor-here="none">
              To add a tester, sign in to the JobFlex dashboard on this browser with the account that should test, then come back to this page.
            </span>
          )}
        </div>
        <div className={s.actions} data-advisor-pilot-add>
          <label className={s.limit}>
            <span>Add a pilot contractor by their JobFlex email</span>
            <input className={s.input} type="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="The contractor's JobFlex email" data-pilot-email style={{ width: "min(320px, 100%)" }} />
          </label>
          <button className="btn btn-ghost" type="button" disabled={busy || !email.trim()} onClick={lookUp} data-pilot-lookup>
            Look up
          </button>
          <span className={s.hint}>You add each one yourself. They read the pilot terms before their first use, and can leave in one press.</span>
        </div>
        {found ? (
          <div className={s.actions} data-pilot-found={found.person.userId}>
            <span className={s.hint}>
              <b>{found.person.name}</b> · {found.person.email}
            </span>
            {found.companies.map((c) => (
              <span key={c.organizationId} className={s.hint} data-pilot-company={c.organizationId}>
                {c.company} ({c.role.toLowerCase()}){" "}
                {c.already ? (
                  <Chip tone="ok">On the list</Chip>
                ) : (
                  <button
                    className="btn btn-primary"
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const res = await addAdvisorTesterByEmail(found.person.userId, c.organizationId);
                        if (res.ok) setFound(null);
                        return res;
                      })
                    }
                    data-pilot-add={c.organizationId}
                  >
                    Add {found.person.name} at {c.company}
                  </button>
                )}
              </span>
            ))}
          </div>
        ) : null}
      </section>

      <section className="card rv" data-advisor-meter data-meter-open={meter.open ? "yes" : "no"}>
        <div className={cx("card-head", ui.cardHead)}>
          <div className="card-titles">
            <div className="card-title">AI spending</div>
            <div className="card-sub">What the Advisor&apos;s AI reading cost today, and the most it may cost in a day. At the limit it stops reading new text until the next day (UTC); nothing else in JobFlex is affected.</div>
          </div>
        </div>
        <div className={cx(ui.facts, ui.facts4, s.facts)}>
          <div className={ui.fact}>
            <div className={ui.factL}>Spent today</div>
            <div className={ui.factV} data-meter-spent>
              {spentWords(meter.spentCents)}
            </div>
          </div>
          <div className={ui.fact}>
            <div className={ui.factL}>Daily limit</div>
            <div className={ui.factV} data-meter-ceiling>
              {dollars(meter.ceilingCents)}
            </div>
          </div>
          <div className={ui.fact}>
            <div className={ui.factL}>Right now</div>
            <div className={ui.factV}>
              <Chip tone={meter.open ? "ok" : "wait"}>{meter.open ? "Under the limit" : meter.ceilingCents === 0 ? "AI reading is off" : "Limit reached"}</Chip>
            </div>
          </div>
          <div className={ui.fact}>
            <div className={ui.factL}>Day</div>
            <div className={ui.factV}>{meter.day} UTC</div>
          </div>
        </div>
        <div className={s.actions}>
          <label className={s.limit}>
            <span>Daily limit, in dollars</span>
            <input className={s.input} inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value.replace(/[^0-9.]/g, ""))} aria-label="Daily limit in dollars" data-meter-input />
          </label>
          <button className="btn btn-ghost" type="button" disabled={busy || limit.trim() === "" || Number(limit) * 100 === meter.ceilingCents} onClick={() => run(() => setAdvisorCeiling(Number(limit)))} data-meter-save>
            Save the limit
          </button>
          <span className={s.hint}>The limit is checked before each reading, and a reading&apos;s price is known only after it, so one reading can pass the line by its own cost. Never a second one.</span>
        </div>
        <div className={s.actions} data-company-limit>
          <label className={s.limit}>
            <span>Each company&apos;s daily limit, in dollars</span>
            <input className={s.input} inputMode="decimal" value={companyLimit} onChange={(e) => setCompanyLimit(e.target.value.replace(/[^0-9.]/g, ""))} aria-label="Each company's daily limit in dollars" data-company-limit-input />
          </label>
          <button className="btn btn-ghost" type="button" disabled={busy || companyLimit.trim() === "" || Number(companyLimit) * 100 === companyCeilingCents} onClick={() => run(() => setAdvisorCompanyCeiling(Number(companyLimit)))} data-company-limit-save>
            Save the company limit
          </button>
          <span className={s.hint}>For the pilot: no one company can use more than this in a day, inside the daily limit above ({dollars(companyCeilingCents)} now).</span>
        </div>
      </section>

      <section className="card rv" data-advisor-price data-price={price ? "set" : "none"}>
        <div className={cx("card-head", ui.cardHead)}>
          <div className="card-titles">
            <div className="card-title">Price &amp; trial — test screen only</div>
            <div className="card-sub">What the screen before the Advisor shows a new customer: the monthly price, the free days, what is included and how to cancel. It is shown only on the preview below, to platform admins. Nothing is charged or billed, and how it is sold (a tool, or an add-on) is decided at launch.</div>
          </div>
        </div>
        <div className={cx(ui.facts, ui.facts4, s.facts)}>
          <div className={ui.fact}>
            <div className={ui.factL}>Price now</div>
            <div className={ui.factV} data-price-now>
              {price ? price.words : "Not set"}
            </div>
          </div>
          <div className={ui.fact}>
            <div className={ui.factL}>Free days</div>
            <div className={ui.factV}>{price ? price.trialDays : "—"}</div>
          </div>
          <div className={ui.fact}>
            <div className={ui.factL}>Set</div>
            <div className={ui.factV}>{price ? when(price.setAt) : "—"}</div>
          </div>
          <div className={ui.fact}>
            <div className={ui.factL}>Test consents</div>
            <div className={ui.factV} data-price-consents>
              {consents.length}
            </div>
          </div>
        </div>
        <div className={s.actions}>
          <label className={s.limit}>
            <span>Monthly price, in dollars</span>
            <input className={s.input} inputMode="decimal" value={form.monthly} onChange={(e) => setForm({ ...form, monthly: e.target.value.replace(/[^0-9.]/g, "") })} aria-label="Monthly price in dollars" data-price-monthly />
          </label>
          <label className={s.limit}>
            <span>Free days</span>
            <input className={s.input} inputMode="numeric" value={form.trialDays} onChange={(e) => setForm({ ...form, trialDays: e.target.value.replace(/[^0-9]/g, "") })} aria-label="Free days" data-price-trial />
          </label>
        </div>
        <div className={s.actions}>
          <label className={s.limit}>
            <span>What is included — one line each</span>
            <textarea className={s.input} rows={4} value={form.included} onChange={(e) => setForm({ ...form, included: e.target.value })} aria-label="What is included, one line each" data-price-included style={{ width: "min(560px, 100%)" }} />
          </label>
          <label className={s.limit}>
            <span>How to cancel</span>
            <textarea className={s.input} rows={2} value={form.cancel} onChange={(e) => setForm({ ...form, cancel: e.target.value })} aria-label="How to cancel" data-price-cancel style={{ width: "min(560px, 100%)" }} />
          </label>
        </div>
        <div className={s.actions}>
          <button className="btn btn-ghost" type="button" disabled={busy || !form.monthly || !form.trialDays || !form.included.trim() || !form.cancel.trim()} onClick={() => run(() => saveAdvisorOffer(form))} data-price-save>
            Save the price
          </button>
          <a className="btn btn-ghost" href="/admin/advisor/offer" data-price-preview>
            Preview as a new customer
          </a>
          <span className={s.hint}>Every part is needed: until all four are set, the preview says no price is set and offers nothing to press.</span>
        </div>
        {consents.length ? (
          <ul className={s.hint} data-price-consent-list>
            {consents.map((c) => (
              <li key={c.at}>
                {when(c.at)} · {c.by} agreed to {c.price}
                {c.trial ? ` (${c.trial.toLowerCase()})` : ""} — a test: nothing charged.
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="card rv" data-advisor-pilot-link>
        <div className={cx("card-head", ui.cardHead)}>
          <div className="card-titles">
            <div className="card-title">Pilot</div>
            <div className="card-sub">Each tester&apos;s numbers: when they accepted the pilot terms, how long to a first advice, what they told and corrected, how often they used it, their ratings and notes, and what their company&apos;s AI cost.</div>
          </div>
        </div>
        <div className={s.actions}>
          <a className="btn btn-ghost" href="/admin/advisor/pilot" data-advisor-open-pilot>
            Open the pilot numbers
          </a>
        </div>
      </section>

      <section className="card rv" data-advisor-evidence-link>
        <div className={cx("card-head", ui.cardHead)}>
          <div className="card-titles">
            <div className="card-title">Evidence library</div>
            <div className="card-sub">The outside sources the Advisor may cite. Each is one exact quotation from a real page, checked against that page, and cited only after you approve it.</div>
          </div>
        </div>
        <div className={s.actions}>
          <a className="btn btn-ghost" href="/admin/advisor/evidence" data-advisor-open-evidence>
            Open the evidence library
          </a>
        </div>
      </section>

      <section className="card rv" data-advisor-bench-link>
        <div className={cx("card-head", ui.cardHead)}>
          <div className="card-titles">
            <div className="card-title">Test bench</div>
            <div className="card-sub">Thirty made-up contractors, the same every time — first advices and questions — put through the Advisor. Code checks that nothing was made up; you score the rest.</div>
          </div>
        </div>
        <div className={s.actions}>
          <a className="btn btn-ghost" href="/admin/advisor/bench" data-advisor-open-bench>
            Open the test bench
          </a>
        </div>
      </section>

      <section className="card rv" data-advisor-checklist>
        <div className={cx("card-head", ui.cardHead)}>
          <div className="card-titles">
            <div className="card-title">Tests to walk by hand</div>
            <div className="card-sub">The admin-only tests from your prompt. All six must hold before any wider release.</div>
          </div>
        </div>
        <div className={s.actions}>
          <a className="btn btn-accent" href="/admin/advisor/round" data-advisor-open-round>
            Open the test round &amp; QA report
          </a>
          <span className={s.hint}>Every blocking test, step by step, with Passed / Failed for each — and the QA report.</span>
        </div>
        <ol className={s.checks}>
          {checklist.map((c) => (
            <li key={c.id}>
              <span className={s.checkId}>{c.id}</span>
              <span>
                <b>{c.what}</b>
                <span className={s.how}>{c.how}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>

      <div className={s.two}>
        <section className="card rv" data-advisor-today>
          <div className={cx("card-head", ui.cardHead)}>
            <div className="card-titles">
              <div className="card-title">What works today</div>
            </div>
          </div>
          <ul className={s.list}>
            {today.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
        <section className="card rv" data-advisor-not-yet>
          <div className={cx("card-head", ui.cardHead)}>
            <div className="card-titles">
              <div className="card-title">What is not there yet</div>
            </div>
          </div>
          <ul className={cx(s.list, s.listNo)}>
            {notYet.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      </div>

      <section className="card rv" data-advisor-log>
        <div className={cx("card-head", ui.cardHead)}>
          <div className="card-titles">
            <div className="card-title">Log</div>
            <div className="card-sub">Every change to the switch and the list, newest first.</div>
          </div>
        </div>
        {log.length === 0 ? (
          <div className={s.pad}>
            <Empty>Nothing has been changed yet.</Empty>
          </div>
        ) : (
          <ul className={s.log}>
            {log.map((r, i) => (
              <li key={`${r.at}:${i}`}>
                <span className={s.logAt}>{when(r.at)}</span>
                <span>
                  {r.what}
                  {r.by ? <span className={s.how}> — {r.by}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        )}
        <Meta className={s.meta}>The Advisor&apos;s own errors are in the server error log under “advisor:”.</Meta>
      </section>
    </div>
  );
}
