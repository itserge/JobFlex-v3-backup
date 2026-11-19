"use client";

// FINISH SETTING UP YOUR COMPANY (owner, 2026-11-12; lib/phoneSetup). Two forms of the one screen:
//
//   "phone" — a shop that signed up by text owes it before the app is its own: the company email — required,
//             prefilled with the address Stripe's card page took — proven by a code before the screen saves ("Send
//             code" mails six digits to it, the sign-up's own letter and brakes; the code screen takes them; "Use a
//             different email" goes back to the form; "Resend code" after 30 s), the office phone (the proven number)
//             and the company name (step 1's, editable). Since 2026-11-18 also "Your name" (below).
//   "name"  — an email sign-up (owner, 2026-11-18): only "Your name", and the company name to correct. No code — the
//             address was proven at sign-up. "Save".
//
// "YOUR NAME" (owner, 2026-11-18, lib/ownerName): step 1 asks for the company name, not the person's, so the first
// dashboard open asks for the person's own — first and last, required — while the account still carries the company
// name in its place. A Google sign-up has Google's name and gets neither form for it.
//
// A box left empty or wrong is framed in red with one line under it, brought to the middle of the sheet (above a
// phone's keyboard) and given the caret (components/auth/reveal-field); the red goes as it is typed in.
//
// Mounted by the dashboard layout outside the shell, so the desk and the handheld trees both carry it, on every page
// until it is saved. Hand-rolled like the other in-house dialogs (company-name-gate): a bottom sheet at ≤768px (the
// --msheet-* geometry), a framed panel above it. Nothing closes it but the save: no scrim tap, no Escape, the focus kept
// inside.
import * as React from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { confirmPhoneSetup, resendPhoneSetupCode, saveOwnerName, sendPhoneSetupCode, type PhoneSetupField } from "@/actions/phoneSetup";
import { typingUsPhone } from "@/lib/phoneLoginShared";
import { OtpCodeField } from "@/components/auth/otp-code-field";
import { revealField } from "@/components/auth/reveal-field";
import s from "./phone-setup-sheet.module.css";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TROUBLE = "Couldn't save. Try again in a minute.";
const NAME_MISSING = "Enter your first and last name";
const COMPANY_MISSING = "Enter your company name";
/** The browser's clock, read in the handlers (the resend countdown). */
const clock = () => Date.now();

export interface SetupSheetView {
  companyName: string;
  email: string;
  officePhone: string;
  released?: boolean;
  /** "phone": the sign-up by text's whole screen; "name": an email sign-up's — "Your name" and the company name. */
  mode?: "phone" | "name";
  /** "Your name" is asked (required): the account still carries the company name in its place (lib/ownerName). */
  askName?: boolean;
}

export function PhoneSetupSheet({ view }: { view: SetupSheetView }) {
  const router = useRouter();
  const short = view.mode === "name";
  const askName = Boolean(view.askName) || short;
  const [personName, setPersonName] = React.useState("");
  const [companyName, setCompanyName] = React.useState(view.companyName);
  const [email, setEmail] = React.useState(view.email);
  const [officePhone, setOfficePhone] = React.useState(typingUsPhone(view.officePhone));
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<{ text: string; field?: PhoneSetupField } | null>(null);
  const [on, setOn] = React.useState(false);
  const [done, setDone] = React.useState(false);
  /* The code step: the draft the server keeps, where it went, and the resend clock. */
  const [sent, setSent] = React.useState<{ draft: string; email: string } | null>(null);
  const [code, setCode] = React.useState("");
  const [resendAt, setResendAt] = React.useState(0);
  const [now, setNow] = React.useState(0);
  const [note, setNote] = React.useState<string | null>(null);
  const boxRef = React.useRef<HTMLFormElement>(null);
  const layerRef = React.useRef<HTMLDivElement>(null);
  const firstRef = React.useRef<HTMLInputElement>(null);
  const codeRef = React.useRef<HTMLInputElement>(null);

  /* A phone's keyboard shrinks what can be seen, not the page: the layer ends where the keyboard begins, so the sheet
     stands on the keyboard and scrolls inside — the field with the caret and its line are never under it. */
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
    const id = requestAnimationFrame(() => {
      setOn(true);
      firstRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, []);
  React.useEffect(() => {
    if (!sent || resendAt <= clock()) return;
    const t = window.setInterval(() => setNow(clock()), 1000);
    return () => window.clearInterval(t);
  }, [sent, resendAt, now]);
  const resendIn = Math.max(0, Math.ceil((resendAt - now) / 1000));

  /* The focus stays in the sheet: Tab past the last control comes back to the first. */
  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      return;
    }
    if (e.key !== "Tab" || !boxRef.current) return;
    const items = Array.from(boxRef.current.querySelectorAll<HTMLElement>("input, button:not([disabled])"));
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  const form = () => ({ companyName, email: email.trim(), officePhone, ...(askName ? { personName: personName.trim() } : {}) });
  /** A refusal: the box it is about framed in red with the words under it, brought into view with the caret. */
  function refuse(res: { error: string; field?: PhoneSetupField }) {
    flushSync(() => setErr({ text: res.error, field: res.field }));
    if (res.field && res.field !== "code") revealField(document.getElementById(`pss-${res.field}`));
    if (res.field === "code") window.setTimeout(() => codeRef.current?.focus(), 30);
  }
  /** Typed into: that box's red goes. */
  const typed = (f: PhoneSetupField) => setErr((e) => (e?.field === f ? null : e));

  /* The boxes checked here before anything is sent (the server checks them again). */
  function checkHere(): boolean {
    if (askName && personName.trim().length < 2) {
      refuse({ error: NAME_MISSING, field: "personName" });
      return false;
    }
    if (companyName.trim().length < 2) {
      refuse({ error: COMPANY_MISSING, field: "companyName" });
      return false;
    }
    if (short) return true;
    const em = email.trim();
    if (!em) {
      refuse({ error: "Enter your company email", field: "email" });
      return false;
    }
    if (!EMAIL_RE.test(em)) {
      refuse({ error: "Enter a valid email address", field: "email" });
      return false;
    }
    return true;
  }

  /* The short form: "Your name" (and the company name), saved at once. */
  async function saveNameNow() {
    if (!checkHere()) return;
    setBusy(true);
    setErr(null);
    const res = await saveOwnerName({ personName: personName.trim(), companyName }).catch(() => ({ ok: false as const, error: TROUBLE, field: undefined }));
    setBusy(false);
    if (!res.ok) return refuse(res);
    finish();
  }

  /* Step one: the form checked here and on the server, then the code goes out. */
  async function sendCodeNow() {
    if (!checkHere()) return;
    setBusy(true);
    setErr(null);
    const res = await sendPhoneSetupCode(form()).catch(() => ({ ok: false as const, error: TROUBLE, field: undefined }));
    setBusy(false);
    if (!res.ok) return refuse(res);
    if ("done" in res) return finish();
    setSent({ draft: res.draft, email: res.email });
    setResendAt(res.resendAt);
    setNow(clock());
    setCode("");
    setNote(null);
    window.setTimeout(() => codeRef.current?.focus(), 60);
  }

  /* Step two: the six digits — sent by themselves on the sixth, or with the button. */
  async function confirm(value: string) {
    if (!sent || busy || value.length !== 6) return;
    setBusy(true);
    setErr(null);
    const res = await confirmPhoneSetup({ ...form(), draft: sent.draft, code: value }).catch(() => ({ ok: false as const, error: TROUBLE, field: undefined }));
    if (!res.ok) {
      setBusy(false);
      setCode("");
      if (res.field && res.field !== "code") setSent(null);
      return refuse(res);
    }
    finish();
  }

  function finish() {
    setOn(false);
    window.setTimeout(() => {
      setDone(true);
      router.refresh();
    }, 220);
  }

  async function resend() {
    if (!sent || busy || resendIn > 0) return;
    setBusy(true);
    setErr(null);
    const res = await resendPhoneSetupCode(sent.draft).catch(() => ({ ok: false as const, error: TROUBLE, field: undefined, resendAt: undefined }));
    setBusy(false);
    if (!res.ok) {
      if (res.resendAt) setResendAt(res.resendAt);
      return refuse({ error: res.error, field: "code" });
    }
    setResendAt(res.resendAt);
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
      const el = document.getElementById("pss-email") as HTMLInputElement | null;
      el?.focus();
      el?.select();
    }, 30);
  }

  if (done) return null;
  /** A box's red frame and its one line (the box's own refusal; a refusal about no box stays at the foot). */
  const bad = (f: PhoneSetupField) => (err?.field === f ? { "aria-invalid": true as const, "aria-describedby": `pss-${f}-err` } : {});
  const line = (f: PhoneSetupField) =>
    err?.field === f ? (
      <span className={s.fieldErr} id={`pss-${f}-err`}>
        {err.text}
      </span>
    ) : null;

  const nameField = askName ? (
    <label className={s.fld}>
      <span className={s.lbl}>
        Your name <span className={s.req}>Required</span>
      </span>
      <input
        ref={firstRef}
        className={s.in}
        id="pss-personName"
        autoComplete="name"
        autoCapitalize="words"
        placeholder="First and last"
        value={personName}
        maxLength={120}
        required
        {...bad("personName")}
        onChange={(e) => {
          setPersonName(e.target.value);
          typed("personName");
        }}
      />
      {line("personName")}
    </label>
  ) : null;
  const companyField = (
    <label className={s.fld}>
      <span className={s.lbl}>Company name</span>
      <input
        className={s.in}
        id="pss-companyName"
        autoComplete="organization"
        value={companyName}
        maxLength={120}
        {...bad("companyName")}
        onChange={(e) => {
          setCompanyName(e.target.value);
          typed("companyName");
        }}
      />
      {line("companyName")}
    </label>
  );
  const footErr = err && (!err.field || err.field === "code") ? err.text : null;

  return (
    <div ref={layerRef} className={`${s.layer}${on ? ` ${s.on}` : ""}`} data-phone-setup={short ? "name" : sent ? "code" : "form"} onKeyDown={onKeyDown}>
      <div className={s.scrim} aria-hidden="true" />
      <form
        ref={boxRef}
        className={s.box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pssTitle"
        aria-describedby="pssLede"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (short) void saveNameNow();
          else if (sent) void confirm(code);
          else void sendCodeNow();
        }}
      >
        <span className={s.grab} aria-hidden="true" />
        <p className={s.kick}>One last step</p>
        <h2 className={s.h} id="pssTitle">
          {sent ? "Confirm your company email" : "Finish setting up your company"}
        </h2>

        {short ? (
          <>
            <p className={s.p} id="pssLede">
              Your name goes on your account — your team sees it, and so do we when you write to us. Your company name is on every proposal and email to your clients.
            </p>
            {nameField}
            {companyField}
            <p className={footErr ? s.err : s.errHidden} role="alert" id="pssErr">
              {footErr}
            </p>
            <button type="submit" className={s.go} id="pssSaveName" disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </button>
          </>
        ) : sent ? (
          <>
            <p className={s.p} id="pssLede">
              We sent a 6-digit code to <b className={s.addr} id="pssSentTo">{sent.email}</b>.
            </p>
            <div className={s.codeWrap}>
              <OtpCodeField
                id="pssCode"
                ref={codeRef}
                labelClassName={s.lbl}
                messageId="pssCodeNote"
                value={code}
                onChange={(digits) => {
                  setCode(digits);
                  if (err && digits.length) setErr(null);
                  if (digits.length === 6) void confirm(digits);
                }}
                message={err?.text ?? note}
                invalid={Boolean(err)}
                disabled={busy && code.length === 6}
              />
            </div>
            <button type="submit" className={s.go} id="pssSave" disabled={busy || code.length !== 6}>
              {busy && code.length === 6 ? "Checking…" : "Confirm and save"}
            </button>
            <div className={s.links}>
              <button type="button" className={s.quiet} id="pssResend" onClick={() => void resend()} disabled={busy || resendIn > 0}>
                {resendIn > 0 ? `Resend code in ${resendIn} s` : "Resend code"}
              </button>
              <button type="button" className={s.quiet} id="pssOther" onClick={differentEmail} disabled={busy && code.length === 6}>
                Use a different email
              </button>
            </div>
            <p className={s.hint}>Didn&apos;t get it? Check spam, or use a different email.</p>
          </>
        ) : (
          <>
            <p className={s.p} id="pssLede">
              {view.released
                ? "The email you gave at checkout was confirmed by its owner on another account. Enter your own — we'll send it a code."
                : "Your company email gets receipts and client replies, and you'll sign in with it too. We'll send it a code to confirm it."}
            </p>
            {nameField}
            <label className={s.fld}>
              <span className={s.lbl}>
                Company email <span className={s.req}>Required</span>
              </span>
              <input
                ref={askName ? undefined : firstRef}
                className={s.in}
                id="pss-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="you@yourshop.com"
                value={email}
                maxLength={200}
                required
                {...bad("email")}
                onChange={(e) => {
                  setEmail(e.target.value);
                  typed("email");
                }}
              />
              {line("email")}
            </label>
            {companyField}
            <label className={s.fld}>
              <span className={s.lbl}>Office phone</span>
              <input
                className={s.in}
                id="pss-officePhone"
                type="tel"
                inputMode="tel"
                autoComplete="tel-national"
                placeholder="(555) 123-4567"
                value={officePhone}
                {...bad("officePhone")}
                onChange={(e) => {
                  setOfficePhone(typingUsPhone(e.target.value));
                  typed("officePhone");
                }}
              />
              {line("officePhone")}
            </label>
            <p className={footErr ? s.err : s.errHidden} role="alert" id="pssErr">
              {footErr}
            </p>
            <button type="submit" className={s.go} id="pssSend" disabled={busy}>
              {busy ? "Sending code…" : "Send code"}
            </button>
          </>
        )}
      </form>
    </div>
  );
}
