"use client";

// THE COMPLIMENTARY PLAN'S LANDING PAGE (owner, 2026-11-19 — app/(marketing)/thanksgiving; lib/compPlan). One page,
// one job: a contractor reads what the plan is and claims it without leaving — company name and email, the six-digit
// code we email (or Google), and the account opens on the complimentary plan. No card, no plan step.
//
// What it says is the product's own: the list of what the plan holds and what a paid plan adds (lib/compPlan/shared
// COMP_INCLUDES / COMP_PAID_ADDS), the day the two years would end for a sign-up today, the trial a first paid plan
// carries. Nothing here is a promise the app does not keep.
//
// The form: the email-code sign-up's own actions (actions/signupOtp) carrying the offer, then
// actions/signupCheckout finishComplimentarySignup. An address that already has an account is signed in instead.

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import type { Route } from "next";
import { signIn } from "next-auth/react";
import { resendOtpCode, startOtpGoogleSignup, startOtpSignup, verifyOtpCode } from "@/actions/signupOtp";
import { finishComplimentarySignup } from "@/actions/signupCheckout";
import { useInAppBrowser } from "@/components/auth/use-in-app-browser";
import { rememberFbclidForGoogle, writeLandingCookies } from "@/components/v3/landing-e/landing-variant-effects";
import type { UtmParams } from "@/components/v3/landing-e/landing-variants";
import { COMP_INCLUDES, COMP_OFFER, COMP_OFFER_CLOSED, COMP_OFFER_COOKIE, COMP_PAID_ADDS, COMP_PLAN_NAME, COMP_PROPOSALS_MONTH, COMP_YEARS } from "@/lib/compPlan/shared";
import type { InAppBrowser } from "@/lib/inAppBrowser";
import { trackMetaLeadOnce } from "@/lib/metaLead";
import { trackTraffic, trafficIdentity } from "@/lib/traffic-client";
import { TRAFFIC_EVENTS } from "@/lib/traffic-contract";
import s from "./comp-landing.module.css";

export interface CompLandingProps {
  title: string;
  /** The offer takes sign-ups now (Admin → Trials). */
  open: boolean;
  /** "December 1, 2026" when the offer has a closing day. */
  closesOn: string | null;
  /** The day the plan would end for a sign-up today. */
  freeUntil: string;
  /** The free days a first paid plan carries. */
  trialDays: number;
  utm: UtmParams | null;
  fbclid: string | null;
  /** Back from Google with a new address: the company-name step. */
  google: { handle: string; email: string; name: string } | null;
  /** Back from the emailed button: the pending sign-up to finish. */
  signupToken: string | null;
  /** Signed in with a company already: the address shown. */
  account: string | null;
  initialError: string | null;
  inApp: InAppBrowser | null;
}

const TROUBLE = "Something went wrong on our side. Try again in a minute.";
const FAQ: ReadonlyArray<{ q: string; a: (p: CompLandingProps) => string }> = [
  { q: "Is it really free?", a: (p) => `Yes. $0 for ${COMP_YEARS} years from the day you sign up — sign up today and it runs until ${p.freeUntil}. We don't ask for a card, so there is nothing to charge.` },
  { q: "What can I do on it?", a: () => `Build and send proposals your clients accept online (${COMP_PROPOSALS_MONTH} new ones a month), keep every client and their history, run your calendar, put your logo and address on everything you send, and see what you quoted, won and were paid.` },
  { q: "What is not included?", a: () => "The tools that cost us money to run or are built for bigger shops: proposals written by AI, the roof, fence, deck, HVAC and blueprint estimators, leads and CRM follow-ups, jobs and projects, your crew, texting and the AI desk. You see each one in the menu with a preview of what it does." },
  { q: "Can my team use it?", a: () => `The ${COMP_PLAN_NAME} plan is for one person — the owner. Teams start on the Professional plan.` },
  { q: "What if I try a paid plan and don't like it?", a: (p) => `You go back to your ${COMP_PLAN_NAME} plan with everything you made. ${p.trialDays > 0 ? `A first paid plan starts with ${p.trialDays} days free, so trying one costs nothing.` : ""}`.trim() },
  { q: `What happens after ${COMP_YEARS} years?`, a: () => "Your account and everything in it stays. You pick a paid plan to keep working the same way, or stay on the smaller Free plan. Nothing is ever charged to a card you did not give us." },
];

export function CompLanding(props: CompLandingProps) {
  const { open, utm } = props;
  React.useEffect(() => {
    writeLandingCookies(undefined, utm ?? undefined);
    trackTraffic(TRAFFIC_EVENTS.landingView, { industry: "default", variant: "thanksgiving", ...(utm ?? {}) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per page load
  }, []);
  const toForm = () => {
    document.getElementById("claim")?.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => (document.querySelector("[data-comp-first-field]") as HTMLInputElement | null)?.focus({ preventScroll: true }), 350);
  };

  return (
    <div className={s.page} data-comp-landing="">
      <header className={s.bar}>
        <div className={s.barIn}>
          <Link href="/" className={s.brand} aria-label="JobFlex home">
            <Image src="/jobflex-mark.png" alt="" width={36} height={36} className={s.mark} priority />
            <span>JobFlex</span>
          </Link>
          <nav className={s.nav} aria-label="JobFlex">
            <Link href={"/auth/login" as Route}>Sign in</Link>
          </nav>
        </div>
      </header>

      <main>
        <section className={s.hero}>
          <div className={s.heroIn}>
            <div className={s.pitch}>
              <p className={s.kick}>
                <span className={s.leaf} aria-hidden="true" />
                Thanksgiving offer · for contractors
              </p>
              <h1 className={s.h1}>
                Run your business on JobFlex. <em>Free for {COMP_YEARS} years.</em>
              </h1>
              <p className={s.sub}>
                The <b>{props.title}</b> is our thank-you to the trades: proposals, clients, calendar, your logo on everything you send, and your numbers. No card. No bill.
              </p>
              <ul className={s.facts}>
                <li>
                  <b>$0</b>
                  <span>until {props.freeUntil}</span>
                </li>
                <li>
                  <b>No card</b>
                  <span>nothing to cancel</span>
                </li>
                <li>
                  <b>2 minutes</b>
                  <span>to your first proposal</span>
                </li>
              </ul>
              {props.closesOn ? <p className={s.ends}>Offer ends {props.closesOn}.</p> : null}
            </div>
            <div className={s.formCol} id="claim">
              {open ? <ClaimForm {...props} /> : <Closed />}
            </div>
          </div>
        </section>

        <section className={s.band}>
          <div className={s.in}>
            <h2 className={s.h2}>Even on this plan, you can run your business</h2>
            <p className={s.lead}>Everything a working contractor touches every day — and none of it expires for {COMP_YEARS} years.</p>
            <ul className={s.cards}>
              {COMP_INCLUDES.map((row, i) => (
                <li key={row.title} className={s.card}>
                  <span className={s.num}>{String(i + 1).padStart(2, "0")}</span>
                  <h3>{row.title}</h3>
                  <p>{row.note}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className={s.bandPaper}>
          <div className={s.in}>
            <h2 className={s.h2}>From sign-up to a sent proposal</h2>
            <ol className={s.steps}>
              <li>
                <b>Claim your plan</b>
                <span>Company name and email. We send a six-digit code — that is the whole sign-up.</span>
              </li>
              <li>
                <b>Add your logo and address</b>
                <span>They go on every proposal your clients see.</span>
              </li>
              <li>
                <b>Send your first proposal</b>
                <span>Line by line, with your prices. Your client reads it and accepts online.</span>
              </li>
            </ol>
            <div className={s.sample} aria-label="A sample proposal">
              <div className={s.sampleHead}>
                <span>Proposal · sample</span>
                <i>Accepted</i>
              </div>
              <div className={s.sampleBody}>
                <b>Kitchen remodel — cabinets, counters, tile</b>
                <dl>
                  <div>
                    <dt>Demolition and haul-away</dt>
                    <dd>$1,850</dd>
                  </div>
                  <div>
                    <dt>Cabinets, installed</dt>
                    <dd>$9,400</dd>
                  </div>
                  <div>
                    <dt>Quartz counters, 42 sq ft</dt>
                    <dd>$4,620</dd>
                  </div>
                  <div className={s.sampleTotal}>
                    <dt>Total</dt>
                    <dd>$15,870</dd>
                  </div>
                </dl>
              </div>
            </div>
          </div>
        </section>

        <section className={s.band}>
          <div className={s.in}>
            <h2 className={s.h2}>The rest of JobFlex is there when you want it</h2>
            <p className={s.lead}>
              You see every other tool in your menu with a padlock. Open one and it shows you what it does and a short film of it working.
            </p>
            <ul className={s.adds}>
              {COMP_PAID_ADDS.map((row) => (
                <li key={row}>{row}</li>
              ))}
            </ul>
            <p className={s.net}>
              {props.trialDays > 0 ? (
                <>
                  <b>Try any paid plan free for {props.trialDays} days.</b> If you don&apos;t keep it, you are back on your {COMP_PLAN_NAME} plan with everything you made. Nothing is lost.
                </>
              ) : (
                <>
                  <b>Leave a paid plan any time.</b> You are back on your {COMP_PLAN_NAME} plan with everything you made. Nothing is lost.
                </>
              )}
            </p>
          </div>
        </section>

        <section className={s.bandPaper}>
          <div className={s.in}>
            <h2 className={s.h2}>Questions</h2>
            <div className={s.faq}>
              {FAQ.map((row) => (
                <details key={row.q} className={s.qa}>
                  <summary>{row.q}</summary>
                  <p>{row.a(props)}</p>
                </details>
              ))}
            </div>
            {open ? (
              <div className={s.again}>
                <button type="button" className={s.go} onClick={toForm} data-comp-landing-again="">
                  Claim my {COMP_PLAN_NAME} plan
                </button>
                <span>No card. Free until {props.freeUntil}.</span>
              </div>
            ) : null}
          </div>
        </section>
      </main>

      <footer className={s.foot}>
        <div className={s.footIn}>
          <nav className={s.footNav} aria-label="More">
            <Link href={"/security" as Route}>Security</Link>
            <Link href={"/privacy" as Route}>Privacy</Link>
            <Link href={"/terms" as Route}>Terms</Link>
          </nav>
          <p className={s.fine}>
            The {COMP_PLAN_NAME} plan is free for {COMP_YEARS} years from the day a new company signs up on this page, one plan a company, one user. JobFlex may close the offer to new sign-ups at any time; a plan already claimed runs its full {COMP_YEARS} years.
          </p>
        </div>
      </footer>
    </div>
  );
}

function Closed() {
  return (
    <div className={s.form} data-comp-closed="">
      <h2 className={s.formTitle}>This offer has ended</h2>
      <p className={s.formSub}>{COMP_OFFER_CLOSED}</p>
      <Link className={s.go} href={"/auth/register" as Route}>
        Start a free trial
      </Link>
    </div>
  );
}

type Screen = "form" | "code" | "working" | "done";

function ClaimForm(props: CompLandingProps) {
  const { utm, fbclid, google } = props;
  const inApp = useInAppBrowser(props.inApp);
  const [screen, setScreen] = React.useState<Screen>(props.signupToken ? "working" : "form");
  const [company, setCompany] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [draft, setDraft] = React.useState<string | null>(null);
  const [code, setCode] = React.useState("");
  const [resendAt, setResendAt] = React.useState(0);
  const [now, setNow] = React.useState(() => Date.now());
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(props.initialError);
  const [said, setSaid] = React.useState<string | null>(null);
  const [signInFor, setSignInFor] = React.useState<string | null>(null);
  const codeRef = React.useRef<HTMLInputElement>(null);
  const verifying = React.useRef(false);
  const finished = React.useRef(false);

  React.useEffect(() => {
    if (screen !== "code") return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [screen]);
  const resendIn = Math.max(0, Math.ceil((resendAt - now) / 1000));

  const carried = () => ({ utm: utm ?? undefined, fbclid: fbclid ?? undefined, analytics: trafficIdentity(), offer: COMP_OFFER });

  async function openApp(ticket: string | null, next: string, forEmail: string) {
    const res = ticket ? await signIn("signup-ticket", { ticket, redirect: false }).catch(() => null) : null;
    window.location.assign(res && !res.error ? next : `/auth/login?next=${encodeURIComponent(next)}&email=${encodeURIComponent(forEmail)}`);
  }

  /** The account, on the plan — then the app. */
  const finish = React.useCallback(async (token: string) => {
    if (finished.current) return;
    finished.current = true;
    setScreen("working");
    setError(null);
    try {
      const res = await finishComplimentarySignup(token);
      if (res.ok) {
        setScreen("done");
        await openApp(res.ticket, "/dashboard", res.email);
        return;
      }
      finished.current = false;
      if (res.done) setSignInFor(res.email ?? "");
      setError(res.error);
      setScreen("form");
    } catch {
      finished.current = false;
      setError(TROUBLE);
      setScreen("form");
    }
  }, []);

  // The emailed button's return (/auth/register/code sends a complimentary sign-up back here).
  const { signupToken } = props;
  React.useEffect(() => {
    if (!signupToken) return;
    // After the paint: the form already opened on "Setting up your shop…" (the first state above).
    const t = window.setTimeout(() => void finish(signupToken), 0);
    return () => window.clearTimeout(t);
  }, [signupToken, finish]);

  async function onStart(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const c = company.trim();
    const em = email.trim().toLowerCase();
    if (c.length < 2) return setError("Enter your company name.");
    if (!/^\S+@\S+\.\S+$/.test(em)) return setError("Enter a valid email address.");
    setBusy(true);
    setError(null);
    setSignInFor(null);
    try {
      const res = await startOtpSignup({ company: c, email: em, ...carried() });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      trackMetaLeadOnce(); // Meta Lead: the email step passed (lib/metaLead)
      setDraft(res.draft);
      setEmail(res.email);
      setResendAt(res.resendAt);
      setNow(Date.now());
      setCode("");
      setSaid(null);
      setScreen("code");
      window.setTimeout(() => codeRef.current?.focus(), 60);
    } catch {
      setError(TROUBLE);
    } finally {
      setBusy(false);
    }
  }

  async function submitCode(value: string) {
    if (!draft || verifying.current || value.length !== 6) return;
    verifying.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await verifyOtpCode(draft, value);
      if (!res.ok) {
        setError(res.error);
        setCode("");
        if (res.gone) {
          setDraft(null);
          setScreen("form");
        } else window.setTimeout(() => codeRef.current?.focus(), 30);
        return;
      }
      // The address already has an account: the code signs it in — the offer is a new company's.
      if (res.kind === "signin") {
        setScreen("done");
        await openApp(res.ticket, res.next, res.email);
        return;
      }
      await finish(res.signupToken);
    } catch {
      setError(TROUBLE);
    } finally {
      verifying.current = false;
      setBusy(false);
    }
  }

  async function onResend() {
    if (!draft || busy || resendIn > 0) return;
    setBusy(true);
    setError(null);
    setSaid(null);
    try {
      const res = await resendOtpCode(draft);
      if (!res.ok) {
        if (res.resendAt) setResendAt(res.resendAt);
        setError(res.error);
        return;
      }
      setResendAt(res.resendAt);
      setNow(Date.now());
      setCode("");
      setSaid(`A new code is on its way to ${email}. The one before it no longer works.`);
      window.setTimeout(() => codeRef.current?.focus(), 30);
    } catch {
      setError(TROUBLE);
    } finally {
      setBusy(false);
    }
  }

  function onGoogle() {
    if (busy) return;
    setBusy(true);
    try {
      // Half an hour: a new Google address comes back to this page (lib/googleSignup googleSignupReturnUrl).
      document.cookie = `${COMP_OFFER_COOKIE}=${COMP_OFFER}; path=/; max-age=1800; samesite=lax`;
    } catch {
      /* cookies blocked: Google returns to the ordinary sign-up */
    }
    writeLandingCookies(undefined, utm ?? undefined);
    rememberFbclidForGoogle(fbclid);
    void signIn("google", { callbackUrl: "/dashboard" });
  }

  async function onGoogleCompany(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !google) return;
    const c = company.trim();
    if (c.length < 2) return setError("Enter your company name.");
    setBusy(true);
    setError(null);
    try {
      const res = await startOtpGoogleSignup({ handle: google.handle, company: c, ...carried() });
      if (!res.ok) {
        if (res.taken) setSignInFor(google.email);
        setError(res.error);
        return;
      }
      trackMetaLeadOnce();
      await finish(res.signupToken);
    } catch {
      setError(TROUBLE);
    } finally {
      setBusy(false);
    }
  }

  if (props.account) {
    return (
      <div className={s.form} data-comp-signed-in="">
        <h2 className={s.formTitle}>You already have a JobFlex account</h2>
        <p className={s.formSub}>
          You are signed in as <b>{props.account}</b>. This offer starts a new company on the {COMP_PLAN_NAME} plan — your account keeps the plan it has.
        </p>
        <Link className={s.go} href={"/dashboard" as Route}>
          Open my dashboard
        </Link>
      </div>
    );
  }

  const errorLine = error ? (
    <p className={s.err} role="alert" data-comp-error="">
      {error}{" "}
      {signInFor !== null ? (
        <Link href={`/auth/login?next=%2Fdashboard${signInFor ? `&email=${encodeURIComponent(signInFor)}` : ""}` as Route}>Sign in</Link>
      ) : null}
    </p>
  ) : null;

  if (screen === "working" || screen === "done") {
    return (
      <div className={s.form} role="status" aria-live="polite" data-comp-working="">
        <h2 className={s.formTitle}>{screen === "done" ? "You're in." : "Setting up your shop…"}</h2>
        <p className={s.formSub}>{screen === "done" ? "Opening your dashboard." : `Your ${COMP_PLAN_NAME} plan is being turned on. One moment.`}</p>
        <span className={s.spin} aria-hidden="true" />
      </div>
    );
  }

  if (screen === "code") {
    return (
      <div className={s.form} data-comp-code="">
        <h2 className={s.formTitle}>Check your email</h2>
        <p className={s.formSub}>
          We sent a six-digit code to <b>{email}</b>. Type it here to open your account.
        </p>
        <label className={s.label} htmlFor="comp-code">
          Six-digit code
        </label>
        <input
          id="comp-code"
          ref={codeRef}
          className={`${s.input} ${s.code}`}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={6}
          value={code}
          disabled={busy}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, "").slice(0, 6);
            setCode(digits);
            if (error && digits.length) setError(null);
            if (digits.length === 6) void submitCode(digits);
          }}
          data-comp-code-input=""
        />
        {errorLine}
        {said ? (
          <p className={s.said} role="status">
            {said}
          </p>
        ) : null}
        <div className={s.codeRow}>
          <button type="button" className={s.link} onClick={() => void onResend()} disabled={busy || resendIn > 0} data-comp-resend="">
            {resendIn > 0 ? `Send a new code in ${resendIn}s` : "Send a new code"}
          </button>
          <button
            type="button"
            className={s.link}
            onClick={() => {
              setScreen("form");
              setDraft(null);
              setCode("");
              setError(null);
              setSaid(null);
            }}
          >
            Use a different email
          </button>
        </div>
      </div>
    );
  }

  if (google) {
    return (
      <form className={s.form} onSubmit={(e) => void onGoogleCompany(e)} noValidate data-comp-google="">
        <h2 className={s.formTitle}>One last thing</h2>
        <p className={s.formSub}>
          Signed in with Google as <b>{google.email}</b>. What is your company called?
        </p>
        <label className={s.label} htmlFor="comp-company-g">
          Company name
        </label>
        <input id="comp-company-g" className={s.input} value={company} onChange={(e) => setCompany(e.target.value)} autoComplete="organization" maxLength={120} placeholder="Ridgeline Remodeling" data-comp-first-field="" />
        {errorLine}
        <button type="submit" className={s.go} disabled={busy} aria-busy={busy} data-comp-google-go="">
          {busy ? "One moment…" : `Start my ${COMP_PLAN_NAME} plan`}
        </button>
        <p className={s.small}>No card. Free until {props.freeUntil}.</p>
      </form>
    );
  }

  return (
    <form className={s.form} onSubmit={(e) => void onStart(e)} noValidate data-comp-form="">
      <h2 className={s.formTitle}>Claim your {COMP_PLAN_NAME} plan</h2>
      <p className={s.formSub}>Free until {props.freeUntil}. No card.</p>
      <label className={s.label} htmlFor="comp-company">
        Company name
      </label>
      <input id="comp-company" className={s.input} value={company} onChange={(e) => setCompany(e.target.value)} autoComplete="organization" maxLength={120} placeholder="Ridgeline Remodeling" data-comp-first-field="" data-comp-company="" />
      <label className={s.label} htmlFor="comp-email">
        Work email
      </label>
      <input id="comp-email" className={s.input} type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" maxLength={200} placeholder="you@yourcompany.com" data-comp-email="" />
      {errorLine}
      <button type="submit" className={s.go} disabled={busy} aria-busy={busy} data-comp-go="">
        {busy ? "Sending your code…" : "Get my free plan"}
      </button>
      <p className={s.small}>We email you a six-digit code to confirm it&apos;s you. That&apos;s the whole sign-up.</p>
      {inApp ? null : (
        <>
          <div className={s.or}>
            <span>or</span>
          </div>
          <button type="button" className={s.google} onClick={onGoogle} disabled={busy} data-comp-google-button="">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z" />
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z" />
              <path fill="#FBBC05" d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.66-2.84z" />
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.3 9.14 5.38 12 5.38z" />
            </svg>
            Continue with Google
          </button>
        </>
      )}
    </form>
  );
}
