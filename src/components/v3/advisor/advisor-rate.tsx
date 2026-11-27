"use client";

// BUSINESS ADVISOR · "WAS THIS USEFUL?" (2026-11-27, stage 20 part 2 — an internal test). Under an advice, a health
// report and a weekly review: 👍 or 👎, then one optional line. actions/advisor rateAdvisor keeps it (one per person per
// thing; rated again, replaced). Nothing is sent; the line is never read by a model.

import { useState, useTransition } from "react";
import { rateAdvisor } from "@/actions/advisor";
import { NOTE_MAX, RATE_ASK, RATE_NOTE_ASK, type RateKind } from "@/lib/advisor/ratings";
import s from "./advisor.module.css";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export function AdvisorRate({ kind, itemKey, initial }: { kind: RateKind; itemKey: string; initial: { verdict: "up" | "down"; note: string } | null }) {
  const [verdict, setVerdict] = useState<"up" | "down" | null>(initial?.verdict ?? null);
  const [note, setNote] = useState(initial?.note ?? "");
  const [saved, setSaved] = useState<string | null>(initial ? "Thanks — kept." : null);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // A different verdict starts a new line: words written for 👍 never stand under a 👎.
  const pick = (v: "up" | "down") => {
    const line = v === verdict ? note : "";
    if (v !== verdict) setNote("");
    send(v, line);
  };
  const send = (v: "up" | "down", line: string) =>
    start(async () => {
      setError(null);
      try {
        const res = await rateAdvisor(kind, itemKey, v, line);
        if (!res.ok) return setError(res.error);
        setVerdict(v);
        setSaved("Thanks — kept.");
      } catch {
        setError("That did not save. Check the connection and try again.");
      }
    });
  return (
    <div className={s.rate} data-advisor-rate={kind} data-rated={verdict ?? "no"} aria-busy={busy}>
      <span className={s.lab}>{RATE_ASK}</span>
      <div className={s.wBtns}>
        <button className={cx(s.btn, s.small, verdict === "up" && s.primary)} type="button" disabled={busy} aria-pressed={verdict === "up"} aria-label="Useful" onClick={() => pick("up")} data-rate="up">
          👍 Useful
        </button>
        <button className={cx(s.btn, s.small, verdict === "down" && s.primary)} type="button" disabled={busy} aria-pressed={verdict === "down"} aria-label="Not useful" onClick={() => pick("down")} data-rate="down">
          👎 Not useful
        </button>
      </div>
      {verdict ? (
        <div className={s.rateNote}>
          <input className={s.rateInput} type="text" maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} placeholder={RATE_NOTE_ASK} aria-label={RATE_NOTE_ASK} data-rate-note />
          <button className={cx(s.btn, s.small)} type="button" disabled={busy || !note.trim()} onClick={() => send(verdict, note)} data-rate-save>
            Save the line
          </button>
        </div>
      ) : null}
      {saved && !error ? (
        <small className={s.fine} role="status" data-rate-saved>
          {saved}
        </small>
      ) : null}
      {error ? (
        <small className={s.error} role="alert">
          {error}
        </small>
      ) : null}
    </div>
  );
}
