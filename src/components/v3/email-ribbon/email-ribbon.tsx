"use client";
// "WE CAN'T DELIVER EMAIL TO YOUR ADDRESS — CHECK YOUR EMAIL" (2026-12-02; lib/emailFix).
//
// Over every dashboard page while the signed-in person's address is on the undeliverable list (a letter to it came
// back: it does not exist — lib/mailBounce) or was never confirmed (User.emailVerified empty — the short sign-up with a
// card sends no code). The look is the billing ribbons' (trial-card.module.css): a ribbon on the desk, a dock above
// the handheld tab bar; rose when letters come back, the accent's tone while the address is only unconfirmed.
//
// "Fix email" / "Confirm email" opens the sheet (the "Finish setting up your company" sheet's frame and its code step,
// phone-setup-sheet.module.css): the address — the account's own, editable — a six-digit code to it, and the code
// typed back makes it the account's, confirmed (actions/emailFix). Unlike that screen this one can be put off ("Not
// now", Escape, the scrim): the ribbon stays until the address is proven. Rendered in a portal, so no transformed
// ancestor in the shell can catch its fixed layer.
import * as React from "react";
import { createPortal, flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { confirmEmailFix, resendEmailFixCode, sendEmailFixCode } from "@/actions/emailFix";
import { OtpCodeField } from "@/components/auth/otp-code-field";
import { revealField } from "@/components/auth/reveal-field";
import { toast } from "@/components/ui/Toast";
import type { EmailFixView } from "@/lib/emailFix";
import t from "../trial-card/trial-card.module.css";
import s from "@/components/company-setup/phone-setup-sheet.module.css";
import e from "./email-ribbon.module.css";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TROUBLE = "Couldn't send it. Try again in a minute.";
const clock = () => Date.now();
const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

export function EmailRibbon({ view, only }: { view: EmailFixView; only?: "dock" }) {
  const [open, setOpen] = React.useState(false);
  const bounced = view.state === "bounced";
  const tone = bounced ? t.isEnded : "";
  const label = bounced ? "Fix email" : "Confirm email";
  const button = (
    <button type="button" className={t.button} onClick={() => setOpen(true)} data-email-ribbon-fix>
      {label}
    </button>
  );
  const dock = (
    <div className={`${t.dock} ${tone}`} role={bounced ? "alert" : "status"} data-email-ribbon="dock" data-email-state={view.state}>
      {/* The stamp over the line on a narrow phone, beside it on a wider one (trial-card's dockLead). */}
      <div className={t.dockLead}>
        <span className={t.stamp}>{bounced ? "Email bounced" : "Unconfirmed"}</span>
        <p className={t.dockText}>{bounced ? "Emails can't reach you" : "Confirm your email"}</p>
      </div>
      {button}
    </div>
  );
  const sheet = open ? <EmailFixSheet view={view} onClose={() => setOpen(false)} /> : null;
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
      <div className={`${t.ribbon} ${tone}`} role={bounced ? "alert" : "status"} data-email-ribbon="ribbon" data-email-state={view.state}>
        <span className={t.stamp}>{bounced ? "Email bounced" : "Unconfirmed"}</span>
        <p className={t.ribbonText}>
          {bounced ? (
            <>
              <b>We can&apos;t deliver email to your address — check your email.</b>{" "}
              <span>
                Our emails to <span className={e.addr}>{view.email}</span> come back: {(view.label ?? "address does not exist").toLowerCase()}
                {view.code ? ` (${view.code}${view.at ? `, ${DAY.format(new Date(view.at))}` : ""})` : ""}. Receipts, billing notices and client replies can&apos;t reach you.
              </span>
            </>
          ) : (
            <>
              <b>Confirm your email.</b>{" "}
              <span>
                Receipts, billing notices and sign-in codes go to <span className={e.addr}>{view.email}</span> — we haven&apos;t confirmed it reaches you.
              </span>
            </>
          )}
        </p>
        {button}
      </div>
      {sheet}
    </>
  );
}

function EmailFixSheet({ view, onClose }: { view: EmailFixView; onClose: () => void }) {
  const router = useRouter();
  const bounced = view.state === "bounced";
  const [email, setEmail] = React.useState(bounced ? "" : view.email);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<{ text: string; field?: "email" | "code" } | null>(null);
  const [on, setOn] = React.useState(false);
  const [sent, setSent] = React.useState<{ draft: string; email: string } | null>(null);
  const [code, setCode] = React.useState("");
  const [resendAt, setResendAt] = React.useState(0);
  const [now, setNow] = React.useState(0);
  const [note, setNote] = React.useState<string | null>(null);
  const boxRef = React.useRef<HTMLFormElement>(null);
  const layerRef = React.useRef<HTMLDivElement>(null);
  const emailRef = React.useRef<HTMLInputElement>(null);
  const codeRef = React.useRef<HTMLInputElement>(null);
  const opener = React.useRef<Element | null>(null);

  React.useEffect(() => {
    opener.current = document.activeElement;
    const id = requestAnimationFrame(() => {
      setOn(true);
      emailRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, []);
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
  }, []);
  React.useEffect(() => {
    if (!sent || resendAt <= clock()) return;
    const id = window.setInterval(() => setNow(clock()), 1000);
    return () => window.clearInterval(id);
  }, [sent, resendAt, now]);
  const resendIn = Math.max(0, Math.ceil((resendAt - now) / 1000));

  function close() {
    if (busy) return;
    setOn(false);
    window.setTimeout(() => {
      onClose();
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
  function refuse(r: { error: string; field?: "email" | "code" }) {
    flushSync(() => setErr({ text: r.error, field: r.field }));
    if (r.field === "email") revealField(document.getElementById("efx-email"));
    if (r.field === "code") window.setTimeout(() => codeRef.current?.focus(), 30);
  }

  async function sendNow() {
    const em = email.trim();
    if (!em) return refuse({ error: "Enter your email", field: "email" });
    if (!EMAIL_RE.test(em)) return refuse({ error: "Enter a valid email address", field: "email" });
    setBusy(true);
    setErr(null);
    const r = await sendEmailFixCode({ email: em }).catch(() => ({ ok: false as const, error: TROUBLE, field: undefined }));
    setBusy(false);
    if (!r.ok) return refuse(r);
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
    const r = await confirmEmailFix({ draft: sent.draft, code: value }).catch(() => ({ ok: false as const, error: "Couldn't save. Try again in a minute.", field: undefined }));
    if (!r.ok) {
      setBusy(false);
      setCode("");
      if (r.field === "email") setSent(null);
      return refuse(r);
    }
    toast.success("Email confirmed", `We'll write to ${r.email} from now on.`);
    setOn(false);
    window.setTimeout(() => {
      onClose();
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
      return refuse({ error: r.error, field: "code" });
    }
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
      emailRef.current?.focus();
      emailRef.current?.select();
    }, 30);
  }

  // Opened by a tap, so always in the browser: the portal has a body to go to.
  const emailBad = err?.field === "email" ? { "aria-invalid": true as const, "aria-describedby": "efx-email-err" } : {};
  const footErr = err && err.field !== "email" && err.field !== "code" ? err.text : null;
  return createPortal(
    <div ref={layerRef} className={`${s.layer}${on ? ` ${s.on}` : ""}`} data-email-fix={sent ? "code" : "form"} onKeyDown={onKeyDown}>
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
        <button type="button" className={e.close} onClick={close} aria-label="Close" data-email-fix-close>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="square" fill="none" />
          </svg>
        </button>
        <p className={s.kick}>{bounced ? "Email bounced" : "Your email"}</p>
        <h2 className={s.h} id="efxTitle">
          {sent ? "Enter the code" : bounced ? "Fix your email" : "Confirm your email"}
        </h2>
        {sent ? (
          <>
            <p className={s.p} id="efxLede">
              We sent a 6-digit code to <b className={s.addr} id="efxSentTo">{sent.email}</b>.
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
                Use a different email
              </button>
            </div>
            <p className={s.hint}>Didn&apos;t get it? Check spam, or check the address for a typo.</p>
          </>
        ) : (
          <>
            <p className={s.p} id="efxLede">
              {bounced ? (
                <>
                  Our emails to <b className={s.addr}>{view.email}</b> come back — {(view.label ?? "the address does not exist").toLowerCase()}. Enter the address you use; we&apos;ll send it a code.
                </>
              ) : (
                <>Your account&apos;s email gets receipts, billing notices and sign-in codes. Check it — or fix a typo — and we&apos;ll send it a code.</>
              )}
            </p>
            <label className={s.fld}>
              <span className={s.lbl}>
                Your email <span className={s.req}>Required</span>
              </span>
              <input
                ref={emailRef}
                className={s.in}
                id="efx-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                placeholder={bounced ? view.email : "you@yourshop.com"}
                value={email}
                maxLength={200}
                required
                {...emailBad}
                onChange={(ev) => {
                  setEmail(ev.target.value);
                  if (err?.field === "email") setErr(null);
                }}
              />
              {err?.field === "email" ? (
                <span className={s.fieldErr} id="efx-email-err">
                  {err.text}
                </span>
              ) : null}
            </label>
            <p className={footErr ? s.err : s.errHidden} role="alert">
              {footErr}
            </p>
            <button type="submit" className={s.go} id="efxSend" disabled={busy}>
              {busy ? "Sending code…" : "Send code"}
            </button>
            <div className={s.links}>
              <button type="button" className={s.quiet} onClick={close} disabled={busy} data-email-fix-later>
                Not now
              </button>
            </div>
          </>
        )}
      </form>
    </div>,
    document.body,
  );
}
