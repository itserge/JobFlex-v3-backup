"use client";
// CONFIRM YOUR EMAIL (owner, 2026-12-02; lib/emailFix, lib/emailConfirm).
//
// The sign-up goes to Stripe with no code; the address is confirmed after, here. Three ways in, one window:
//
//   · EmailConfirmSheet mandatory — the dashboard layout mounts it while the signed-in person's address is unconfirmed:
//     "Finish setting up your company" (an owner whose name is due also gets "Your name" and the company name, as the
//     short form did), the address already in its box, "Send code". The code goes to it; a typo is fixed right in the
//     box and the code goes to the corrected one. Nothing closes it but the code — no cross, no Escape, no scrim — and
//     "Sign out" at its foot works;
//   · EmailRibbon — a confirmed address that letters now come back from (lib/mailBounce): "We can't deliver email to your
//     address — check your email", a ribbon on the desk, a dock on a phone; its button opens the window, closable;
//   · ChangeEmailButton — Settings → Account: a new address, only through a code to it.
// The owner's mobile phone (owner, 2026-12-10; lib/phoneConfirm): when it is owed, the mandatory window goes on to the
// step "Your mobile phone" (phone-step.tsx) right after the email's code, in the same window ("Step 1 of 2" / "Step 2 of
// 2"), or is that step alone once the address is confirmed.
//
// The code is checked on the server only (actions/emailFix → lib/signupOtp checkConfirmCode). The code field is the
// sign-up's own (one-time-code autofill, a whole code pasted at once); "Resend code" after 30 s. PostHog hears
// email_confirm_shown / _code_sent / _verified / _changed / _failed — never the address. The frame and the code step are
// the setup sheet's (phone-setup-sheet.module.css); the ribbon is the billing ribbons' (trial-card.module.css). Rendered
// in a portal, so no transformed ancestor in the shell can catch its fixed layer.
import * as React from "react";
import { createPortal, flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { confirmEmailFix, resendEmailFixCode, sendEmailFixCode } from "@/actions/emailFix";
import { OtpCodeField } from "@/components/auth/otp-code-field";
import { revealField } from "@/components/auth/reveal-field";
import { logOutEverywhere } from "@/components/v3/blueprint-shell/sign-out";
import { toast } from "@/components/ui/Toast";
import { trackTraffic } from "@/lib/traffic-client";
import { TRAFFIC_EVENTS } from "@/lib/traffic-contract";
import type { EmailFixView } from "@/lib/emailFix";
import t from "../trial-card/trial-card.module.css";
import s from "@/components/company-setup/phone-setup-sheet.module.css";
import e from "./email-ribbon.module.css";
import { PhoneStepSheet } from "./phone-step";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TROUBLE = "Couldn't send it. Try again in a minute.";
const NAME_MISSING = "Enter your first and last name";
const clock = () => Date.now();
const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
type Field = "email" | "code" | "personName" | "companyName";
const noSubscribe = () => () => {};

/** A refusal's kind for analytics, never its words with an address in them. */
function failReason(err: string): string {
  if (/isn't right|tries left/i.test(err)) return "wrong_code";
  if (/expired/i.test(err)) return "expired";
  if (/used up/i.test(err)) return "used_up";
  if (/timed out/i.test(err)) return "gone";
  if (/another JobFlex account/i.test(err)) return "taken";
  if (/Too many|Wait/i.test(err)) return "braked";
  if (/temporary|throwaway|disposable/i.test(err)) return "disposable";
  if (/valid email|Enter your email/i.test(err)) return "invalid";
  return "other";
}

/** The bounced address's window opens by itself once per page load — whichever ribbon (desk or dock) mounts first. */
let autoOpened = false;

export function EmailRibbon({ view, only }: { view: EmailFixView; only?: "dock" }) {
  const [open, setOpen] = React.useState(() => {
    if (!view.autoOpen || autoOpened || typeof window === "undefined") return false;
    autoOpened = true;
    return true;
  });
  const button = (
    <button type="button" className={t.button} onClick={() => setOpen(true)} data-email-ribbon-fix>
      Fix email
    </button>
  );
  const dock = (
    <div className={`${t.dock} ${t.isEnded}`} role="alert" data-email-ribbon="dock" data-email-state={view.state}>
      {/* The stamp over the line on a narrow phone, beside it on a wider one (trial-card's dockLead). */}
      <div className={t.dockLead}>
        <span className={t.stamp}>Email bounced</span>
        <p className={t.dockText}>Emails can&apos;t reach you</p>
      </div>
      {button}
    </div>
  );
  const sheet = open ? <EmailConfirmSheet view={{ ...view, mandatory: false }} onClose={() => setOpen(false)} /> : null;
  if (only === "dock") {
    return (
      <>
        {dock}
        {sheet}
      </>
    );
  }
  return (
    <>
      {dock}
      <div className={`${t.ribbon} ${t.isEnded}`} role="alert" data-email-ribbon="ribbon" data-email-state={view.state}>
        <span className={t.stamp}>Email bounced</span>
        <p className={t.ribbonText}>
          <b>We can&apos;t deliver email to your address — check your email.</b>{" "}
          <span>
            Our emails to <span className={e.addr}>{view.email}</span> come back: {(view.label ?? "address does not exist").toLowerCase()}
            {view.code ? ` (${view.code}${view.at ? `, ${DAY.format(new Date(view.at))}` : ""})` : ""}. Receipts, billing notices and client replies can&apos;t reach you.
          </span>
        </p>
        {button}
      </div>
      {sheet}
    </>
  );
}

/** Settings → Account: "Change email" beside the read-only Email field — a new address only through a code to it. */
export function ChangeEmailButton({ email, className }: { email: string; className?: string }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} data-change-email>
        Change email
      </button>
      {open ? <EmailConfirmSheet view={{ state: "change", email, code: null, at: null, label: null, mandatory: false }} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** The mandatory window, mounted by the dashboard layout while the address is unconfirmed or the owner's phone is owed.
 *  The email's code first, then the phone — in the same window, the second step shown at once (no second slide in). */
export function EmailConfirmWindow({ view }: { view: EmailFixView }) {
  const [phoneNow, setPhoneNow] = React.useState(false);
  if (view.state === "phone" || phoneNow) return <PhoneStepSheet key="phone" mandatory step={phoneNow ? "Step 2 of 2" : null} instant={phoneNow} />;
  return <EmailConfirmSheet view={{ ...view, mandatory: true }} onConfirmed={view.askPhone ? () => setPhoneNow(true) : undefined} />;
}

function EmailConfirmSheet({ view, onClose, onConfirmed }: { view: EmailFixView; onClose?: () => void; onConfirmed?: () => void }) {
  const router = useRouter();
  const mandatory = view.mandatory;
  const bounced = view.state === "bounced";
  const changing = view.state === "change";
  const askName = Boolean(view.askName);
  const showCompany = view.companyName !== null && view.companyName !== undefined;
  // A bounced address is left empty for the right one (it is shown as the hint); otherwise it is there to confirm.
  const [email, setEmail] = React.useState(bounced || changing ? "" : view.email);
  const [personName, setPersonName] = React.useState("");
  const [companyName, setCompanyName] = React.useState(view.companyName ?? "");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<{ text: string; field?: Field } | null>(null);
  const [on, setOn] = React.useState(false);
  const [sent, setSent] = React.useState<{ draft: string; email: string } | null>(null);
  const [code, setCode] = React.useState("");
  const [resendAt, setResendAt] = React.useState(0);
  const [now, setNow] = React.useState(0);
  const [note, setNote] = React.useState<string | null>(null);
  const [leaving, setLeaving] = React.useState(false);
  const boxRef = React.useRef<HTMLFormElement>(null);
  const layerRef = React.useRef<HTMLDivElement>(null);
  const firstRef = React.useRef<HTMLInputElement>(null);
  const codeRef = React.useRef<HTMLInputElement>(null);
  const opener = React.useRef<Element | null>(null);
  const props = React.useMemo(() => ({ mandatory, state: view.state }), [mandatory, view.state]);
  // The mandatory window is rendered by the server layout too: its portal waits for the browser (no document there).
  const inBrowser = React.useSyncExternalStore(noSubscribe, () => true, () => false);

  React.useEffect(() => {
    if (!inBrowser) return;
    opener.current = document.activeElement;
    trackTraffic(TRAFFIC_EVENTS.emailConfirmShown, props);
    const id = requestAnimationFrame(() => {
      setOn(true);
      firstRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, [props, inBrowser]);
  /* A phone's keyboard: the layer ends where it begins (the setup sheet's own rule, --pss-vh). */
  React.useEffect(() => {
    const vv = window.visualViewport;
    const layer = layerRef.current;
    if (!vv || !layer) return;
    const fit = () => {
      const covered = window.innerHeight - (vv.offsetTop + vv.height);
      if (covered > 40) layer.style.setProperty("--pss-vh", `${Math.round(vv.offsetTop + vv.height)}px`);
      else layer.style.removeProperty("--pss-vh");
    };
    fit();
    vv.addEventListener("resize", fit);
    vv.addEventListener("scroll", fit);
    return () => {
      vv.removeEventListener("resize", fit);
      vv.removeEventListener("scroll", fit);
    };
  }, [inBrowser]);
  React.useEffect(() => {
    if (!sent || resendAt <= clock()) return;
    const id = window.setInterval(() => setNow(clock()), 1000);
    return () => window.clearInterval(id);
  }, [sent, resendAt, now]);
  const resendIn = Math.max(0, Math.ceil((resendAt - now) / 1000));

  function close() {
    if (busy || mandatory) return;
    setOn(false);
    window.setTimeout(() => {
      onClose?.();
      (opener.current as HTMLElement | null)?.focus?.({ preventScroll: true });
    }, 200);
  }
  function onKeyDown(ev: React.KeyboardEvent) {
    if (ev.key === "Escape") {
      ev.preventDefault();
      close();
      return;
    }
    if (ev.key !== "Tab" || !boxRef.current) return;
    const items = Array.from(boxRef.current.querySelectorAll<HTMLElement>("input, button:not([disabled])"));
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (ev.shiftKey && document.activeElement === first) {
      ev.preventDefault();
      last.focus();
    } else if (!ev.shiftKey && document.activeElement === last) {
      ev.preventDefault();
      first.focus();
    }
  }
  function refuse(r: { error: string; field?: Field }) {
    flushSync(() => setErr({ text: r.error, field: r.field }));
    if (r.field && r.field !== "code") revealField(document.getElementById(`efx-${r.field}`));
    if (r.field === "code") window.setTimeout(() => codeRef.current?.focus(), 30);
  }
  const names = () => (askName ? { personName: personName.trim(), ...(showCompany ? { companyName: companyName.trim() } : {}) } : {});

  async function sendNow() {
    if (askName && personName.trim().length < 2) return refuse({ error: NAME_MISSING, field: "personName" });
    if (showCompany && companyName.trim().length < 2) return refuse({ error: "Enter your company name", field: "companyName" });
    const em = email.trim();
    if (!em) return refuse({ error: "Enter your email", field: "email" });
    if (!EMAIL_RE.test(em)) return refuse({ error: "Enter a valid email address", field: "email" });
    setBusy(true);
    setErr(null);
    const r = await sendEmailFixCode({ email: em, ...names() }).catch(() => ({ ok: false as const, error: TROUBLE, field: undefined }));
    setBusy(false);
    if (!r.ok) {
      trackTraffic(TRAFFIC_EVENTS.emailConfirmFailed, { ...props, step: "send", reason: failReason(r.error) });
      return refuse(r);
    }
    trackTraffic(TRAFFIC_EVENTS.emailConfirmCodeSent, { ...props, corrected: r.email !== view.email.trim().toLowerCase() });
    setSent({ draft: r.draft, email: r.email });
    setResendAt(r.resendAt);
    setNow(clock());
    setCode("");
    setNote(null);
    window.setTimeout(() => codeRef.current?.focus(), 60);
  }
  async function confirm(value: string) {
    if (!sent || busy || value.length !== 6) return;
    setBusy(true);
    setErr(null);
    const r = await confirmEmailFix({ draft: sent.draft, code: value, ...names() }).catch(() => ({ ok: false as const, error: "Couldn't save. Try again in a minute.", field: undefined }));
    if (!r.ok) {
      setBusy(false);
      setCode("");
      trackTraffic(TRAFFIC_EVENTS.emailConfirmFailed, { ...props, step: "code", reason: failReason(r.error) });
      if (r.field && r.field !== "code") setSent(null);
      return refuse(r);
    }
    trackTraffic(TRAFFIC_EVENTS.emailConfirmVerified, props);
    if (r.changed) trackTraffic(TRAFFIC_EVENTS.emailConfirmChanged, props);
    toast.success("Email confirmed", r.changed ? `Sign in with ${r.email} from now on.` : `We'll write to ${r.email}.`);
    if (onConfirmed) {
      // The phone is owed too: the same window turns to its step.
      onConfirmed();
      router.refresh();
      return;
    }
    setOn(false);
    window.setTimeout(() => {
      onClose?.();
      router.refresh();
    }, 200);
  }
  async function resend() {
    if (!sent || busy || resendIn > 0) return;
    setBusy(true);
    setErr(null);
    const r = await resendEmailFixCode(sent.draft).catch(() => ({ ok: false as const, error: TROUBLE, field: undefined, resendAt: undefined }));
    setBusy(false);
    if (!r.ok) {
      if (r.resendAt) setResendAt(r.resendAt);
      trackTraffic(TRAFFIC_EVENTS.emailConfirmFailed, { ...props, step: "resend", reason: failReason(r.error) });
      return refuse({ error: r.error, field: "code" });
    }
    trackTraffic(TRAFFIC_EVENTS.emailConfirmCodeSent, { ...props, resend: true });
    setResendAt(r.resendAt);
    setNow(clock());
    setCode("");
    setNote(`A new code is on its way to ${sent.email}. The one before it no longer works.`);
    window.setTimeout(() => codeRef.current?.focus(), 30);
  }
  function differentEmail() {
    setSent(null);
    setCode("");
    setErr(null);
    setNote(null);
    window.setTimeout(() => {
      const el = document.getElementById("efx-email") as HTMLInputElement | null;
      el?.focus();
      el?.select();
    }, 30);
  }
  async function signOut() {
    setLeaving(true);
    await logOutEverywhere("/auth/login");
  }

  const bad = (f: Field) => (err?.field === f ? { "aria-invalid": true as const, "aria-describedby": `efx-${f}-err` } : {});
  const line = (f: Field) =>
    err?.field === f ? (
      <span className={s.fieldErr} id={`efx-${f}-err`}>
        {err.text}
      </span>
    ) : null;
  const footErr = err && !err.field ? err.text : null;
  const title = sent ? "Enter the code" : changing ? "Change your email" : bounced ? "Fix your email" : askName || showCompany ? "Finish setting up your company" : "Confirm your email";
  const signOutLink = mandatory ? (
    <button type="button" className={s.quiet} onClick={() => void signOut()} disabled={leaving} data-email-confirm-signout>
      {leaving ? "Signing out…" : "Sign out"}
    </button>
  ) : null;

  if (!inBrowser) return null;
  return createPortal(
    <div ref={layerRef} className={`${s.layer}${on ? ` ${s.on}` : ""}`} data-email-confirm={sent ? "code" : "form"} data-email-confirm-mandatory={mandatory ? "1" : "0"} onKeyDown={onKeyDown}>
      <div className={s.scrim} aria-hidden="true" onClick={close} />
      <form
        ref={boxRef}
        className={s.box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="efxTitle"
        aria-describedby="efxLede"
        noValidate
        onSubmit={(ev) => {
          ev.preventDefault();
          if (sent) void confirm(code);
          else void sendNow();
        }}
      >
        <span className={s.grab} aria-hidden="true" />
        {!mandatory ? (
          <button type="button" className={e.close} onClick={close} aria-label="Close" data-email-fix-close>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="square" fill="none" />
            </svg>
          </button>
        ) : null}
        <p className={s.kick}>{bounced ? "Email bounced" : changing ? "Your email" : view.askPhone ? "Step 1 of 2" : "One last step"}</p>
        <h2 className={s.h} id="efxTitle">
          {title}
        </h2>
        {sent ? (
          <>
            <p className={s.p} id="efxLede">
              We sent a 6-digit code to <b className={s.addr} id="efxSentTo">{sent.email}</b>. It works for 10 minutes.
            </p>
            <div className={s.codeWrap}>
              <OtpCodeField
                id="efxCode"
                ref={codeRef}
                labelClassName={s.lbl}
                messageId="efxCodeNote"
                value={code}
                onChange={(digits) => {
                  setCode(digits);
                  if (err && digits.length) setErr(null);
                  if (digits.length === 6) void confirm(digits);
                }}
                message={err?.field === "code" ? err.text : note}
                invalid={err?.field === "code"}
                disabled={busy && code.length === 6}
              />
            </div>
            <button type="submit" className={s.go} id="efxSave" disabled={busy || code.length !== 6}>
              {busy && code.length === 6 ? "Checking…" : "Confirm email"}
            </button>
            <div className={s.links}>
              <button type="button" className={s.quiet} id="efxResend" onClick={() => void resend()} disabled={busy || resendIn > 0}>
                {resendIn > 0 ? `Resend code in ${resendIn} s` : "Resend code"}
              </button>
              <button type="button" className={s.quiet} id="efxOther" onClick={differentEmail} disabled={busy && code.length === 6}>
                Wrong address? Fix it
              </button>
            </div>
            <p className={s.hint}>Didn&apos;t get it? Check your Promotions and Spam folders, or fix the address.</p>
            {signOutLink ? <div className={s.links}>{signOutLink}</div> : null}
          </>
        ) : (
          <>
            <p className={s.p} id="efxLede">
              {bounced ? (
                <>
                  Our emails to <b className={s.addr}>{view.email}</b> come back — {(view.label ?? "the address does not exist").toLowerCase()}. Enter the address you use; we&apos;ll send it a code.
                </>
              ) : changing ? (
                <>You sign in with your email and get receipts and notices there. Enter the new address; we&apos;ll send it a code, and it becomes your email once you type the code here.</>
              ) : (
                <>Receipts, billing notices and sign-in codes go to your email. Check it — fix a typo if there is one — and we&apos;ll send it a code.</>
              )}
            </p>
            {askName ? (
              <label className={s.fld}>
                <span className={s.lbl}>
                  Your name <span className={s.req}>Required</span>
                </span>
                <input
                  ref={firstRef}
                  className={s.in}
                  id="efx-personName"
                  autoComplete="name"
                  autoCapitalize="words"
                  placeholder="First and last"
                  value={personName}
                  maxLength={120}
                  {...bad("personName")}
                  onChange={(ev) => {
                    setPersonName(ev.target.value);
                    if (err?.field === "personName") setErr(null);
                  }}
                />
                {line("personName")}
              </label>
            ) : null}
            <label className={s.fld}>
              <span className={s.lbl}>
                {changing ? "New email" : "Your email"} <span className={s.req}>Required</span>
              </span>
              <input
                ref={askName ? undefined : firstRef}
                className={s.in}
                id="efx-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                placeholder={bounced || changing ? view.email : "you@yourshop.com"}
                value={email}
                maxLength={200}
                {...bad("email")}
                onChange={(ev) => {
                  setEmail(ev.target.value);
                  if (err?.field === "email") setErr(null);
                }}
              />
              {line("email")}
            </label>
            {showCompany ? (
              <label className={s.fld}>
                <span className={s.lbl}>Company name</span>
                <input
                  className={s.in}
                  id="efx-companyName"
                  autoComplete="organization"
                  value={companyName}
                  maxLength={120}
                  {...bad("companyName")}
                  onChange={(ev) => {
                    setCompanyName(ev.target.value);
                    if (err?.field === "companyName") setErr(null);
                  }}
                />
                {line("companyName")}
              </label>
            ) : null}
            <p className={footErr ? s.err : s.errHidden} role="alert">
              {footErr}
            </p>
            <button type="submit" className={s.go} id="efxSend" disabled={busy}>
              {busy ? "Sending code…" : "Send code"}
            </button>
            <div className={s.links}>
              {mandatory ? (
                signOutLink
              ) : (
                <button type="button" className={s.quiet} onClick={close} disabled={busy} data-email-fix-later>
                  Not now
                </button>
              )}
            </div>
          </>
        )}
      </form>
    </div>,
    document.body,
  );
}
