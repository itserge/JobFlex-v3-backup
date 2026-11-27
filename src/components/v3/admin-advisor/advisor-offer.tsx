"use client";

// ADMIN → BUSINESS ADVISOR → PREVIEW AS A NEW CUSTOMER (2026-11-27, stage 19 — an internal test). The screen a
// contractor would see before the Advisor is turned on for them, drawn with the Advisor's own look: what it does (the
// stages built), the price and its terms exactly as set in Admin, a box to agree, and "Get started". In the test, the
// press records a consent (actions/advisorAdmin recordAdvisorTestConsent) — nothing is charged, billed or turned on.
// lib/advisor/offer holds every line; no price is ever the page's own.

import { useState, useTransition } from "react";
import { recordAdvisorTestConsent } from "@/actions/advisorAdmin";
import { BENEFITS, OFFER_LEAD, OFFER_TITLE, TEST_BANNER, type OfferLines } from "@/lib/advisor/offer";
import s from "@/components/v3/advisor/advisor.module.css";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (iso: string) => `${MONTHS[new Date(iso).getUTCMonth()]} ${new Date(iso).getUTCDate()}, ${new Date(iso).getUTCFullYear()}`;

export function AdvisorOffer({ lines, offerSetAt }: { lines: OfferLines | null; offerSetAt: string | null }) {
  const [agreed, setAgreed] = useState(false);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [recorded, setRecorded] = useState<string | null>(null);

  const getStarted = () =>
    start(async () => {
      setError(null);
      try {
        const res = await recordAdvisorTestConsent({ agreed, offerSetAt: offerSetAt ?? "" });
        if (!res.ok) return setError(res.error);
        setRecorded(res.at);
      } catch {
        setError("That did not go through. Check the connection and try again.");
      }
    });

  return (
    <div className={s.root} data-nest="" data-advisor-offer={lines ? "set" : "none"}>
      <p className={cx(s.note, s.noteWarn)} role="note" data-offer-test>
        {TEST_BANNER}
      </p>
      <section className={s.card} aria-busy={busy}>
        <div className={s.cardHead}>
          <h2 data-offer-title>{OFFER_TITLE}</h2>
        </div>
        <p className={s.aHero} data-offer-lead>
          {OFFER_LEAD}
        </p>
        <span className={s.lab}>What it does for you</span>
        <ul className={s.list} data-offer-benefits>
          {BENEFITS.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>

        {!lines ? (
          <p className={s.note} data-offer-none>
            No price is set yet. Set the price, the free days, what is included and how to cancel under Price &amp; trial on Admin → Business Advisor — until then this screen offers nothing to press.
          </p>
        ) : (
          <div className={s.gPlan} data-offer-price>
            <span className={s.lab}>The price</span>
            <p className={s.aHero} data-offer-amount>
              {lines.price}
            </p>
            <ul className={s.list} data-offer-terms>
              {lines.trial ? <li data-offer-trial>{lines.trial}</li> : null}
              <li data-offer-today>{lines.today}</li>
              <li data-offer-renewal>{lines.renewal}</li>
              <li data-offer-cancel>How to cancel: {lines.cancel}</li>
            </ul>
            <span className={s.lab}>Included</span>
            <ul className={s.list} data-offer-included>
              {lines.included.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
            <label className={s.offerAgree} data-offer-consent>
              <input type="checkbox" checked={agreed} disabled={busy || !!recorded} onChange={(e) => setAgreed(e.target.checked)} data-offer-agree /> {lines.consent}
            </label>
            <button className={cx(s.btn, s.primary)} type="button" disabled={busy || !agreed || !!recorded} onClick={getStarted} data-offer-start>
              {busy ? "Recording…" : "Get started (test — nothing is charged)"}
            </button>
            {error ? (
              <p className={s.error} role="alert" data-offer-error>
                {error}
              </p>
            ) : null}
            {recorded ? (
              <p className={s.noteOk} role="status" data-offer-recorded>
                Test consent recorded on {day(recorded)}, with the exact price and terms above. Nothing was charged, billed or turned on.
              </p>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
