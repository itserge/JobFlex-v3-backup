"use client";

// BUSINESS ADVISOR · THE PILOT TERMS, AND LEAVING (2026-11-27, stage 20 part 1 — an internal test). Before a first use
// each person reads the terms (lib/advisor/pilot) and ticks the box; "Start" keeps the acceptance (actions/advisor
// acceptAdvisorPilot) and the Advisor opens. "Leave the pilot", at the foot of the Advisor, takes the person off the
// testers list in one press after one question (leaveAdvisorPilot). Nothing else is written; nothing is sent.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acceptAdvisorPilot, leaveAdvisorPilot } from "@/actions/advisor";
import { PILOT_AGREE, PILOT_TERMS, PILOT_TITLE } from "@/lib/advisor/pilot";
import s from "./advisor.module.css";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export function AdvisorPilot() {
  const router = useRouter();
  const [agreed, setAgreed] = useState(false);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const go = () =>
    start(async () => {
      setError(null);
      try {
        const res = await acceptAdvisorPilot(agreed);
        if (!res.ok) return setError(res.error);
        router.refresh();
      } catch {
        setError("That did not go through. Check the connection and try again.");
      }
    });
  return (
    <div className={s.root} data-nest="" data-advisor-pilot>
      <section className={s.card} aria-busy={busy}>
        <div className={s.cardHead}>
          <h2>{PILOT_TITLE}</h2>
        </div>
        <ul className={s.list} data-pilot-terms>
          {PILOT_TERMS.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
        <label className={s.offerAgree} data-pilot-agree>
          <input type="checkbox" checked={agreed} disabled={busy} onChange={(e) => setAgreed(e.target.checked)} data-pilot-tick /> {PILOT_AGREE}
        </label>
        <button className={cx(s.btn, s.primary)} type="button" disabled={busy || !agreed} onClick={go} data-pilot-start>
          {busy ? "Starting…" : "Start"}
        </button>
        {error ? (
          <p className={s.error} role="alert" data-pilot-error>
            {error}
          </p>
        ) : null}
      </section>
    </div>
  );
}

export function AdvisorLeave() {
  const [asking, setAsking] = useState(false);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const leave = () =>
    start(async () => {
      setError(null);
      try {
        const res = await leaveAdvisorPilot();
        if (!res.ok) return setError(res.error);
        window.location.assign("/dashboard");
      } catch {
        setError("That did not go through. Check the connection and try again.");
      }
    });
  return (
    <div className={s.wKeep} data-advisor-leave>
      {asking ? (
        <>
          <p className={cx(s.note, s.noteWarn)}>Leave the pilot? The Business Advisor goes away for you in this company. What it kept stays until you ask JobFlex to delete it.</p>
          <div className={s.wBtns}>
            <button className={s.btn} type="button" disabled={busy} onClick={leave} data-leave-yes>
              {busy ? "Leaving…" : "Yes, leave the pilot"}
            </button>
            <button className={s.btn} type="button" disabled={busy} onClick={() => setAsking(false)} data-leave-no>
              Stay
            </button>
          </div>
        </>
      ) : (
        <button className={s.quiet} type="button" onClick={() => setAsking(true)} data-leave>
          Leave the pilot
        </button>
      )}
      {error ? (
        <p className={s.error} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
