"use client";

// THE WAY BACK TO THE COMPLIMENTARY PLAN, ON THE ORDINARY SIGN-UP PAGE (owner, 2026-11-19: he opened the offer's page,
// signed up, and found himself on the plan step "like a regular sign up"). A visitor whose browser carries the
// offer's mark (lib/compPlan COMP_OFFER_COOKIE — left by the offer's page for half an hour) sees this bar over the
// sign-up page, and nobody else does:
//   · before the address is proven — a link back to the offer's page;
//   · on the plan step, the address proven here — ONE BUTTON that finishes this same sign-up as a complimentary
//     account (actions/signupCheckout claimComplimentaryFromSignup): no plan, no card, straight into the app.
// A green stamp says which plan it is, as on the offer's page. Fixed to the foot of the screen so it never moves the
// sign-up's own layout; it can be put away.

import * as React from "react";
import { signIn } from "next-auth/react";
import { claimComplimentaryFromSignup } from "@/actions/signupCheckout";
import { COMP_LANDING_PATH, COMP_PLAN_NAME } from "@/lib/compPlan/shared";
import s from "./comp-offer-bar.module.css";

export function CompOfferBar({ signupToken, freeUntil }: { signupToken: string | null; freeUntil: string }) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [gone, setGone] = React.useState(false);
  if (gone) return null;

  async function take() {
    if (!signupToken || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await claimComplimentaryFromSignup(signupToken);
      if (res.ok) {
        const auth = res.ticket ? await signIn("signup-ticket", { ticket: res.ticket, redirect: false }).catch(() => null) : null;
        window.location.assign(auth && !auth.error ? "/dashboard" : `/auth/login?next=%2Fdashboard&email=${encodeURIComponent(res.email)}`);
        return;
      }
      setError(res.error);
    } catch {
      setError("Something went wrong on our side. Try again in a minute.");
    }
    setBusy(false);
  }

  return (
    <aside className={s.bar} role="complementary" aria-label={`${COMP_PLAN_NAME} plan`} data-comp-bar={signupToken ? "claim" : "link"}>
      <div className={s.in}>
        <span className={s.stamp} aria-hidden="true">
          {COMP_PLAN_NAME} · $0
        </span>
        <p className={s.words}>
          <b>Here for the {COMP_PLAN_NAME} plan?</b>{" "}
          {signupToken ? `Skip the plan and the card: free until ${freeUntil}.` : `It has its own sign-up — no card, no plan to pick. Free until ${freeUntil}.`}
          {error ? (
            <span className={s.err} role="alert" data-comp-bar-error="">
              {" "}
              {error}
            </span>
          ) : null}
        </p>
        {signupToken ? (
          <button type="button" className={s.go} onClick={() => void take()} disabled={busy} aria-busy={busy} data-comp-bar-go="">
            {busy ? "Setting up your shop…" : `Create my ${COMP_PLAN_NAME} account`}
          </button>
        ) : (
          <a className={s.go} href={`${COMP_LANDING_PATH}#claim`} data-comp-bar-go="">
            {COMP_PLAN_NAME} sign-up
          </a>
        )}
        <button type="button" className={s.x} onClick={() => setGone(true)} aria-label="Hide" data-comp-bar-hide="">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
    </aside>
  );
}
