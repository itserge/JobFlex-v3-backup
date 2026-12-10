"use client";

// THE HVAC JOB FILE (2026-12-10; the HVAC workspace, part 1 — admins only for now).
//
// One job on one page, from its estimate to paid: who it is for, the six steps with the one in hand marked, what
// to do now, the lines and the price, the payments, and what has happened so far. From the owner's design (the
// job file with its steps on top). The page keeps nothing of its own (lib/hvac/jobFileServer reads the records),
// and its buttons are the actions the Proposals page already uses — "The customer said yes" and "The work is
// done" are updateProposalStatus, a recorded payment is recordRemainingPayment, the payment link is the payment
// reminder. Sending the proposal and putting the work on the calendar open the pages that own them.

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { toast } from "@/components/ui/Toast";
import { shortDate } from "@/lib/format";
import { taxRateLabel } from "@/lib/pricing/totals";
import { fileSteps, whatNow, type NextAct } from "@/lib/hvac/jobFile";
import type { JobFile } from "@/lib/hvac/jobFileServer";
import { updateProposalStatus } from "@/actions/proposals";
import { recordRemainingPayment } from "@/actions/installments";
import { notifyPaymentReminder } from "@/actions/notify";
import s from "./hvac-home.module.css";

function cx(...names: Array<string | false | null | undefined>): string {
  return names.filter(Boolean).map((n) => s[n as string] ?? "").join(" ");
}
const Icon = ({ id }: { id: string }) => (
  <svg className={cx("ic")} aria-hidden="true"><use href={`#${id}`} /></svg>
);
const money2 = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const METHODS = [["CASH", "Cash"], ["CHECK", "Check"], ["BANK_TRANSFER", "Bank transfer"], ["OTHER", "Other"]] as const;
const EMAIL_WHY: Record<string, string> = { "no-email": "there is no email on file", failed: "the email could not be sent", "opted-out": "the customer asked not to get emails" };
const SMS_WHY: Record<string, string> = { "no-phone": "there is no phone on file", failed: "the text could not be sent", disabled: "texting is not turned on" };
const STAGE_WORDS: Record<string, string> = { PAID: "Paid", UNPAID: "To pay", PENDING: "Customer is paying", WAIVED: "Closed" };

export function HvacJobFile({ file, timeZone }: { file: JobFile; /** The company's zone: a day reads the same on the server and in the browser. */ timeZone?: string }) {
  const router = useRouter();
  const { row, estimate, proposal } = file;
  const day = (iso: string | null | undefined) => (iso ? shortDate(iso, { timeZone: timeZone || "UTC" }) : null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [ask, setAsk] = React.useState<"accept" | "workDone" | "payment" | null>(null);
  const [amount, setAmount] = React.useState("");
  const [method, setMethod] = React.useState<(typeof METHODS)[number][0]>("CASH");
  const [note, setNote] = React.useState("");
  // What the last button did, in words that stay on the card until the next press — a toast alone is gone in a
  // few seconds, and "did the payment link go out?" is not a thing to guess.
  const [said, setSaid] = React.useState<{ ok: boolean; text: string } | null>(null);

  const estimateHref = `/dashboard/hvac-estimator?estimate=${encodeURIComponent(estimate.id)}`;
  const proposalHref = proposal ? `/dashboard/manual-blueprint?proposal=${encodeURIComponent(proposal.id)}` : estimateHref;
  const TO: Record<"estimate" | "proposal" | "calendar" | "plans", string> = { estimate: estimateHref, proposal: proposalHref, calendar: "/dashboard/calendar", plans: "/dashboard/hvac-estimator/service-desk?tab=plans" };

  const contract = proposal ? row.amount : estimate.subtotal;
  const now = whatNow(row, {
    sentOn: day(proposal?.sentAt),
    viewedOn: day(proposal?.viewedAt),
    acceptedOn: day(proposal?.acceptedAt),
    scheduledOn: day(row.scheduledFor),
    contract: money2(contract),
    collected: money2(proposal?.paid ?? 0),
    left: money2(row.left),
    canReach: !!(proposal?.client && (proposal.client.email || proposal.client.phone)),
    hasCustomer: !!proposal?.client,
  });
  const steps = fileSteps(row.step);
  const lines = proposal ? proposal.lines : estimate.lines;
  const showPay = !!proposal && (row.step === "sold" || row.step === "scheduled" || row.step === "done" || row.step === "paid" || proposal.paid > 0);

  const run = async (what: string, fn: () => Promise<string | null>) => {
    if (busy) return;
    setBusy(what);
    setSaid(null);
    try {
      const text = await fn();
      if (text) { toast.success(text); setSaid({ ok: true, text }); }
      setAsk(null);
      router.refresh();
    } catch (err) {
      const text = err instanceof Error && err.message && err.message.length < 200 ? err.message : "Nothing was changed. Try again.";
      toast.error("That did not go through", text);
      setSaid({ ok: false, text });
    } finally {
      setBusy(null);
    }
  };
  const setStatus = (status: "ACCEPTED" | "COMPLETED", said: string) =>
    run(status, async () => {
      if (!proposal) return null;
      const res = await updateProposalStatus(proposal.id, status);
      if (!res.ok) throw new Error(res.reason === "provider_paid" ? "A card payment is already on this proposal — it cannot be moved back." : "A stage of this proposal is already paid — it cannot be moved back.");
      return said;
    });
  const recordPayment = () =>
    run("payment", async () => {
      if (!proposal) return null;
      const typed = Number(amount.replace(/[^0-9.]/g, ""));
      if (amount.trim() && !(typed > 0)) throw new Error("Type the amount received, for example 100.");
      if (typed > row.left + 0.005) throw new Error(`That is more than the ${money2(row.left)} still owed.`);
      await recordRemainingPayment({ proposalId: proposal.id, method, amount: amount.trim() ? typed : undefined, note: note.trim() || undefined });
      setAmount("");
      setNote("");
      return amount.trim() && typed < row.left - 0.005 ? `${money2(typed)} recorded. ${money2(row.left - typed)} is still owed.` : "Payment recorded. Nothing is owed.";
    });
  const sendPayLink = () =>
    run("payLink", async () => {
      if (!proposal) return null;
      const res = await notifyPaymentReminder({ proposalId: proposal.id, installmentId: proposal.openStageId ?? "" });
      if (res.skipped) throw new Error(res.reason === "no-client-email" ? "This customer has no email or phone on file — add one on their page, then send again." : res.reason === "nothing-owed" ? "Nothing is owed on this proposal." : "This proposal could not be found.");
      // Said by what each channel reports, never by what was hoped: "sent" is the only word that counts.
      const byEmail = res.email === "sent", byText = res.sms === "sent";
      if (!byEmail && !byText) throw new Error(`Nothing went out: ${EMAIL_WHY[res.email] ?? "the email did not go"}, and ${SMS_WHY[res.sms] ?? "the text did not go"}.`);
      return `The payment link went out ${byEmail && byText ? "by email and by text" : byText ? "by text" : "by email"}.`;
    });

  const press = (a: Extract<NextAct, { kind: "do" }>) => {
    if (a.what === "payLink") void sendPayLink();
    else { setSaid(null); setAsk(a.what); if (a.what === "payment") setAmount(""); }
  };

  return (
    <div className={cx("home")} data-hvac-job-file={row.step}>
      <div className={cx("page-head")}>
        <div>
          <div className={cx("kicker")}>JobFlex · HVAC · Job file</div>
          <h1 className={cx("page-title", "file-title")}>{row.who}</h1>
          <p className={cx("page-sub")}>{[row.kind, row.place ?? estimate.address, `started ${day(estimate.createdAt)}`].filter(Boolean).join(" · ")}</p>
        </div>
        <div className={cx("page-actions")}>
          <Link href={"/dashboard/hvac-estimator" as Route} className={cx("btn", "btn-ghost")} data-hvac-to-home>← HVAC home</Link>
        </div>
      </div>

      <ol className={cx("steps")} aria-label="Where this job stands">
        {steps.map((st, i) => (
          <li key={st.label} className={cx("stp", `stp-${st.state}`)} aria-current={st.state === "now" ? "step" : undefined} data-hvac-file-step={st.state}>
            <span className={cx("stp-bar")} />
            <span className={cx("stp-l")}>{st.state === "done" ? <Icon id="i-check" /> : <span className={cx("stp-n")}>{i + 1}</span>}{st.label}</span>
          </li>
        ))}
      </ol>

      <div className={cx("file-grid")}>
        <div className={cx("file-main")}>
          <section className={cx("card", "now")} aria-label="What to do now" data-hvac-file-now>
            <div className={cx("now-k")}>What now</div>
            <h2 className={cx("now-t")}>{now.title}</h2>
            <p className={cx("now-w")}>{now.words}</p>
            <div className={cx("now-acts")}>
              {now.acts.map((a) =>
                a.kind === "link" ? (
                  <Link key={a.label} href={TO[a.to] as Route} className={cx("btn", a.primary ? "btn-primary" : "btn-ghost")} data-hvac-file-link={a.to}>{a.label}</Link>
                ) : (
                  <button key={a.label} type="button" className={cx("btn", a.primary ? "btn-primary" : "btn-ghost")} disabled={!!busy} onClick={() => press(a)} data-hvac-file-do={a.what}>
                    {busy === a.what ? "Working…" : a.label}
                  </button>
                ),
              )}
            </div>

            <p className={cx("said", said ? (said.ok ? "said-ok" : "said-bad") : "said-none")} role="status" aria-live="polite" data-hvac-file-said={said ? (said.ok ? "ok" : "bad") : undefined}>{said?.text ?? ""}</p>

            {ask === "accept" && (
              <div className={cx("ask")} role="group" aria-label="Mark the proposal accepted" data-hvac-file-ask="accept">
                <p><b>Mark it accepted?</b> The price and the terms are kept exactly as they are now, with today's date. Use this when the customer agreed in person or by phone.</p>
                <div className={cx("now-acts")}>
                  <button type="button" className={cx("btn", "btn-primary", "btn-sm")} disabled={!!busy} onClick={() => void setStatus("ACCEPTED", "Marked accepted.")} data-hvac-file-yes>{busy ? "Working…" : "Yes, the customer agreed"}</button>
                  <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={!!busy} onClick={() => setAsk(null)}>Not yet</button>
                </div>
              </div>
            )}
            {ask === "workDone" && (
              <div className={cx("ask")} role="group" aria-label="Mark the work done" data-hvac-file-ask="workDone">
                <p><b>Is the work finished?</b> The job moves to payment. If the customer has an email, they get your review link.{row.left > 0 ? ` ${money2(row.left)} stays open to collect.` : ""}</p>
                <div className={cx("now-acts")}>
                  <button type="button" className={cx("btn", "btn-primary", "btn-sm")} disabled={!!busy} onClick={() => void setStatus("COMPLETED", "The work is marked done.")} data-hvac-file-yes>{busy ? "Working…" : "Yes, it is done"}</button>
                  <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={!!busy} onClick={() => setAsk(null)}>Not yet</button>
                </div>
              </div>
            )}
            {ask === "payment" && (
              <form className={cx("ask")} aria-label="Record a payment" data-hvac-file-ask="payment" onSubmit={(e) => { e.preventDefault(); void recordPayment(); }}>
                <p><b>Record money you already have.</b> No card is charged. Leave the amount empty to record all {money2(row.left)}.</p>
                <div className={cx("pay-form")}>
                  <label className={cx("fld")}><span>Amount received</span>
                    <input id="hvac-file-amount" className={cx("cust-in")} inputMode="decimal" placeholder={money2(row.left)} value={amount} onChange={(e) => { setAmount(e.target.value); if (said && !said.ok) setSaid(null); }} />
                  </label>
                  <label className={cx("fld")}><span>How it was paid</span>
                    <select id="hvac-file-method" className={cx("cust-in")} value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
                      {METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                  <label className={cx("fld", "fld-wide")}><span>Note (optional)</span>
                    <input id="hvac-file-note" className={cx("cust-in")} maxLength={300} placeholder="Check number, who took it…" value={note} onChange={(e) => setNote(e.target.value)} />
                  </label>
                </div>
                <div className={cx("now-acts")}>
                  <button type="submit" className={cx("btn", "btn-primary", "btn-sm")} disabled={!!busy} data-hvac-file-yes>{busy ? "Working…" : "Record the payment"}</button>
                  <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={!!busy} onClick={() => setAsk(null)}>Cancel</button>
                </div>
              </form>
            )}
          </section>

          {/* Money to track starts with the customer's yes: before it the card would only say "nothing yet". Once it
              is there it sits above the lines, because by then it is what the page is opened for. */}
          {proposal && showPay && (
            <section className={cx("card")} aria-label="Payments" data-hvac-file-pay>
              <div className={cx("head")}>
                <div>
                  <div className={cx("card-title")}>Payments</div>
                  <div className={cx("card-sub")}>A payment counts only once it is confirmed. A link that was sent does not lower the balance.</div>
                </div>
              </div>
              <div className={cx("kpis")}>
                <div className={cx("kpi")}><span>Contract</span><b>{money2(contract)}</b></div>
                <div className={cx("kpi")}><span>Received</span><b data-hvac-file-paid>{money2(proposal.paid)}</b></div>
                <div className={cx("kpi")}><span>Balance due</span><b data-hvac-file-left>{money2(proposal.remaining)}</b></div>
              </div>
              <ul className={cx("lines")}>
                {proposal.stages.map((st) => (
                  <li key={st.id} className={cx("line")}>
                    <span className={cx("line-n")}>{st.label}<small> · {STAGE_WORDS[st.status] ?? st.status}</small></span>
                    <b>{money2(st.amount)}</b>
                  </li>
                ))}
              </ul>
              {proposal.payments.length > 0 && (
                <>
                  <div className={cx("cust-k", "hist-k")}>Received so far</div>
                  <ul className={cx("lines")} data-hvac-file-history>
                    {proposal.payments.map((x) => (
                      <li key={x.id} className={cx("line")}>
                        <span className={cx("line-n")}>{x.how}<small> · {day(x.at)}</small></span>
                        <b>{money2(x.amount)}</b>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}
          <section className={cx("card")} aria-label="The price" data-hvac-file-price>
            <div className={cx("head")}>
              <div>
                <div className={cx("card-title")}>{proposal ? "The proposal" : "The estimate"}</div>
                <div className={cx("card-sub")}>{proposal ? "The lines and the price the customer sees." : "The saved lines. Tax is worked out when the proposal is made."}</div>
              </div>
              <Link href={(proposal ? proposalHref : estimateHref) as Route} className={cx("btn", "btn-ghost", "btn-sm")}>{proposal ? "Open the proposal" : "Open the estimate"}</Link>
            </div>
            {lines.length === 0 ? (
              <div className={cx("empty")}><b>No lines saved yet</b><span>Open the estimate, finish its last step and save it.</span></div>
            ) : (
              <ul className={cx("lines")}>
                {lines.map((l, i) => (
                  <li key={`${l.name}-${i}`} className={cx("line")}>
                    <span className={cx("line-n")}>{l.name}{l.quantity !== 1 ? <small> · {l.quantity} × {money2(l.unitPrice)}</small> : null}</span>
                    <b>{money2(l.total)}</b>
                  </li>
                ))}
              </ul>
            )}
            <dl className={cx("sums")}>
              {proposal ? (
                <>
                  <div><dt>Subtotal</dt><dd>{money2(proposal.subtotal)}</dd></div>
                  {proposal.discountTotal > 0 && <div><dt>{proposal.discountLabel ?? "Discount"}</dt><dd>−{money2(proposal.discountTotal)}</dd></div>}
                  <div><dt>Tax · {taxRateLabel(proposal.taxRate)}</dt><dd>{money2(proposal.taxTotal)}</dd></div>
                  <div className={cx("sums-t")}><dt>Total</dt><dd data-hvac-file-total>{money2(proposal.total)}</dd></div>
                </>
              ) : (
                <div className={cx("sums-t")}><dt>Before tax</dt><dd data-hvac-file-total>{money2(estimate.subtotal)}</dd></div>
              )}
            </dl>
          </section>

        </div>

        <aside className={cx("file-side")}>
          <section className={cx("card")} aria-label="Job record" data-hvac-file-record>
            <div className={cx("card-title")}>Job record</div>
            <dl className={cx("rec")}>
              <div><dt>Customer</dt><dd>{proposal?.client ? <Link className={cx("link")} href={`/dashboard/clients/${proposal.client.id}` as Route}>{proposal.client.name}</Link> : "Not on the job yet"}</dd></div>
              {proposal?.client?.phone ? <div><dt>Phone</dt><dd>{proposal.client.phone}</dd></div> : null}
              {proposal?.client?.email ? <div><dt>Email</dt><dd>{proposal.client.email}</dd></div> : null}
              <div><dt>Address</dt><dd>{proposal?.client?.address || estimate.address || "—"}</dd></div>
              <div><dt>Kind of work</dt><dd>{row.kind}</dd></div>
              <div><dt>Unit there now</dt><dd>{estimate.unit ?? "Not recorded"}</dd></div>
            </dl>
          </section>
          <section className={cx("card")} aria-label="What has happened" data-hvac-file-activity>
            <div className={cx("card-title")}>What has happened</div>
            {file.activity.length === 0 ? (
              <p className={cx("card-sub")}>Nothing yet. Sending, the customer's yes and payments show up here.</p>
            ) : (
              <ul className={cx("acts-list")}>
                {file.activity.map((a, i) => (
                  <li key={`${a.at}-${i}`}><span>{day(a.at)}{a.who ? ` · ${a.who}` : ""}</span>{a.summary}</li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
