"use client";

// THE COMPLIMENTARY PLAN'S PANEL (owner, 2026-11-19 — lib/compPlan), on Admin → Trial watch under the sign-up
// switches: whether the offer's landing page takes sign-ups, the day it closes by itself (optional), the page's
// address to put in an ad, and the plan's own numbers — who claimed it, who uses it, who went on to a paid plan.
// Same clothes as the other switches. Closing the offer never touches a plan already claimed: it runs its two years.
import { useState } from "react";
import { setCompOfferAction } from "@/actions/compPlan";
import type { CompOfferState } from "@/lib/compPlan/server";
import type { CompNumbers } from "@/lib/compPlan/numbers";
import { COMP_LANDING_PATH, COMP_OFFER_TITLE, COMP_PROPOSALS_MONTH, COMP_YEARS } from "@/lib/compPlan/shared";
import t from "./trial-policy.module.css";

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });
const pct = (part: number, whole: number) => (whole > 0 ? ` · ${Math.round((part / whole) * 100)}%` : "");

const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

export function CompOfferPanel({ initial, numbers, origin }: { initial: CompOfferState; numbers: CompNumbers; origin: string }) {
  const [v, setV] = useState(initial);
  const [closes, setCloses] = useState(initial.closesAt ? initial.closesAt.slice(0, 10) : "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const url = `${origin}${COMP_LANDING_PATH}`;
  // "Now" as the panel opened: a render never reads the clock.
  const [now] = useState(() => Date.now());
  const over = !!v.closesAt && now >= Date.parse(v.closesAt) + 24 * 3_600_000;
  const taking = v.open && !over;

  const save = async (open: boolean, closesAt: string) => {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const res = await setCompOfferAction({ open, closesAt });
      if (res.ok) {
        setV(res.offer);
        setCloses(res.offer.closesAt ? res.offer.closesAt.slice(0, 10) : "");
      } else setError(res.error);
    } catch {
      setError("The switch could not be saved. Try again.");
    } finally {
      setPending(false);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* the address is on the screen to copy by hand */
    }
  };

  return (
    <section className={t.panel} aria-label="Complimentary plan" data-comp-offer={taking ? "open" : "closed"} data-mode={taking ? "card" : undefined}>
      <div className={t.main}>
        <div className={t.kicker}>Complimentary plan · {COMP_OFFER_TITLE}</div>
        <p className={t.now} aria-live="polite">
          {taking
            ? `Open: a new company that signs up on the offer's page gets the Complimentary plan — free for ${COMP_YEARS} years, no card.${v.closesAt ? ` It closes by itself at the end of ${day(v.closesAt)}.` : ""}`
            : over
              ? `Closed since the end of ${day(v.closesAt as string)}: the page says the offer has ended and offers the ordinary free trial.`
              : "Closed: the page says the offer has ended and offers the ordinary free trial."}
        </p>
        <dl className={t.facts}>
          <div>
            <dt>Claimed</dt>
            <dd data-comp-n="claimed">
              {numbers.claimed} · {numbers.today} today · {numbers.week} in 7 days
            </dd>
          </div>
          <div>
            <dt>Made a proposal</dt>
            <dd data-comp-n="made">
              {numbers.madeProposal}
              {pct(numbers.madeProposal, numbers.claimed)} · sent one: {numbers.sentProposal}
            </dd>
          </div>
          <div>
            <dt>Started a paid plan</dt>
            <dd data-comp-n="paid">
              {numbers.startedPaid}
              {pct(numbers.startedPaid, numbers.claimed)} · on one now: {numbers.onPaidNow}
            </dd>
          </div>
          <div>
            <dt>Paying now</dt>
            <dd data-comp-n="paying">
              {numbers.payingNow}
              {pct(numbers.payingNow, numbers.claimed)}
            </dd>
          </div>
          <div>
            <dt>Its own ads</dt>
            <dd data-comp-n="ads">
              {numbers.adSpendCents > 0
                ? `${usd(numbers.adSpendCents)} · ${numbers.adClicks} clicks${numbers.claimed > 0 ? ` · ${usd(Math.round(numbers.adSpendCents / numbers.claimed))} a claimed plan` : ""}`
                : "none read yet"}
            </dd>
          </div>
        </dl>
        <p className={t.why}>
          The page to advertise: <code data-comp-url="">{url}</code>{" "}
          <button type="button" onClick={() => void copy()} style={{ font: "inherit", fontWeight: 700, textDecoration: "underline", background: "none", border: 0, padding: 0, cursor: "pointer", color: "inherit" }}>
            {copied ? "Copied" : "Copy"}
          </button>
          . It is the only way into the plan and is on no price list. The plan: manual proposals ({COMP_PROPOSALS_MONTH} new a month), clients, calendar, company setup, financials and tutorials, one user; every other tool is shown locked with a
          preview. <b>Kept apart:</b> these companies are in no statistic — the admin&apos;s counts and lists, the trial pages, the investor page and its cost per customer — until one starts a paid plan; from that day it is counted as a sign-up of that day. The same for the offer&apos;s ads: name the campaign in Meta with the word <b>Complimentary</b>, <b>Thanksgiving</b> or <b>Giveaway</b> and its spend and clicks stay out of the cost per sign-up and per customer, and are counted here{numbers.adCampaigns.length ? ` (now: ${numbers.adCampaigns.join(", ")})` : ""}. Closing the offer never ends a plan already claimed.{" "}
          {v.updatedAt ? `Last changed ${when(v.updatedAt)}${v.by ? ` by ${v.by}` : ""}.` : "Nothing set here yet: open, with no closing day."}
        </p>
        {error && (
          <p className={t.err} role="alert">
            {error}
          </p>
        )}
      </div>
      <div className={t.actions}>
        <div className={t.seg} role="radiogroup" aria-label="Complimentary plan offer">
          <button type="button" role="radio" aria-checked={v.open} className={t.segBtn} disabled={pending} onClick={() => void save(true, closes)} data-comp-offer-open="">
            {pending ? "Saving…" : "Open"}
          </button>
          <button type="button" role="radio" aria-checked={!v.open} className={t.segBtn} disabled={pending} onClick={() => void save(false, closes)} data-comp-offer-close="">
            {pending ? "Saving…" : "Closed"}
          </button>
        </div>
        <label style={{ display: "grid", gap: 6, marginTop: 12, fontSize: 12, fontWeight: 700 }}>
          Closes by itself after (optional)
          <input
            type="date"
            value={closes}
            onChange={(e) => setCloses(e.target.value)}
            onBlur={() => {
              if (closes !== (v.closesAt ? v.closesAt.slice(0, 10) : "")) void save(v.open, closes);
            }}
            disabled={pending}
            style={{ minHeight: 40, padding: "0 10px", border: "1.5px solid currentColor", borderRadius: 2, font: "inherit", background: "#fff", color: "#101010" }}
            data-comp-offer-closes=""
          />
        </label>
      </div>
    </section>
  );
}
