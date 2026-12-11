"use client";
// "YOUR MOBILE PHONE" — the step of "Finish setting up your company" that confirms the owner's mobile by a code (owner,
// 2026-12-10; lib/phoneConfirm, actions/phoneConfirm). Two ways in:
//   · the mandatory window (email-ribbon EmailConfirmWindow): after the email's code ("Step 2 of 2"), or alone once the
//     address is confirmed. Nothing closes it but the code — no cross, no Escape, no scrim — and "Sign out" works;
//   · Settings → Account, "Change phone" (ChangePhoneButton): a new number, only through a code to it; closable.
// A country (the United States first) and the number; "Text me a code", or "Call me with the code" for a number that
// takes no texts (offered first when Twilio says it is a landline); the six squares are the sign-up's own field; "Send
// again" after 30 s. The code is checked on the server only. The frame is the setup sheet's (phone-setup-sheet.module.css).
import * as React from "react";
import { createPortal, flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { checkPhoneCode, sendPhoneCode } from "@/actions/phoneConfirm";
import { OtpCodeField } from "@/components/auth/otp-code-field";
import { revealField } from "@/components/auth/reveal-field";
import { logOutEverywhere } from "@/components/v3/blueprint-shell/sign-out";
import { toast } from "@/components/ui/Toast";
import { DEFAULT_PHONE_COUNTRY, PHONE_COUNTRIES, phoneCountry, showPhone } from "@/lib/phoneConfirmShared";
import s from "@/components/company-setup/phone-setup-sheet.module.css";
import e from "./email-ribbon.module.css";
import p from "./phone-step.module.css";

const TROUBLE = "Couldn't send the code. Try again in a minute.";
const clock = () => Date.now();
const noSubscribe = () => () => {};
type Field = "number" | "code";
type Channel = "sms" | "call";

export interface PhoneStepProps {
  /** The window that cannot be closed (the dashboard's), or Settings' closable sheet. */
  mandatory: boolean;
  /** "Step 2 of 2" after the email's code; absent: the step alone. */
  step?: string | null;
  /** Shown at once, with no slide in: the email's step is turning into this one inside the same window. */
  instant?: boolean;
  /** Settings: the confirmed number being changed. */
  current?: string | null;
  onClose?: () => void;
}

export function PhoneStepSheet({ mandatory, step, instant, current, onClose }: PhoneStepProps) {
  const router = useRouter();
  const changing = Boolean(current);
  const [country, setCountry] = React.useState(DEFAULT_PHONE_COUNTRY);
  const [number, setNumber] = React.useState("");
  const [busy, setBusy] = React.useState<false | Channel | "check">(false);
  const [err, setErr] = React.useState<{ text: string; field?: Field } | null>(null);
  const [noTexts, setNoTexts] = React.useState(false);
  const [on, setOn] = React.useState(Boolean(instant));
  const [sent, setSent] = React.useState<{ phone: string; shown: string; channel: Channel } | null>(null);
  const [code, setCode] = React.useState("");
  const [resendAt, setResendAt] = React.useState(0);
  const [now, setNow] = React.useState(0);
  const [note, setNote] = React.useState<string | null>(null);
  const [leaving, setLeaving] = React.useState(false);
  const boxRef = React.useRef<HTMLFormElement>(null);
  const layerRef = React.useRef<HTMLDivElement>(null);
  const numRef = React.useRef<HTMLInputElement>(null);
  const codeRef = React.useRef<HTMLInputElement>(null);
  const opener = React.useRef<Element | null>(null);
  const inBrowser = React.useSyncExternalStore(noSubscribe, () => true, () => false);
  const c = phoneCountry(country);

  React.useEffect(() => {
    if (!inBrowser) return;
    opener.current = document.activeElement;
    const id = requestAnimationFrame(() => {
      setOn(true);
      numRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, [inBrowser]);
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
  const waitS = Math.max(0, Math.ceil((resendAt - now) / 1000));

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
    const items = Array.from(boxRef.current.querySelectorAll<HTMLElement>("input, select, button:not([disabled])"));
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
    if (r.field === "number") revealField(document.getElementById("phx-number"));
    if (r.field === "code") window.setTimeout(() => codeRef.current?.focus(), 30);
  }

  async function send(channel: Channel, again = false) {
    if (busy) return;
    const typed = again && sent ? sent.phone : number.trim();
    if (!typed) return refuse({ error: "Enter your mobile number", field: "number" });
    setBusy(channel);
    setErr(null);
    const r = await sendPhoneCode({ country: again ? "US" : country, number: typed, channel }).catch(() => ({ ok: false as const, error: TROUBLE, field: undefined, noTexts: false, resendAt: undefined }));
    setBusy(false);
    if (!r.ok) {
      if (r.noTexts) setNoTexts(true);
      if (r.resendAt) {
        setResendAt(r.resendAt);
        setNow(clock());
      }
      if (sent && r.field === "number") {
        // Refused for a resend: say it under the code, the number stays.
        return refuse({ error: r.error, field: "code" });
      }
      return refuse(r);
    }
    setSent({ phone: r.phone, shown: r.shown, channel: r.channel });
    setResendAt(r.resendAt);
    setNow(clock());
    setCode("");
    setNote(again ? (r.channel === "call" ? "We're calling you now with a new code." : "A new code is on its way.") : null);
    window.setTimeout(() => codeRef.current?.focus(), 60);
  }
  async function confirm(value: string) {
    if (!sent || busy || value.length !== 6) return;
    setBusy("check");
    setErr(null);
    const r = await checkPhoneCode({ code: value }).catch(() => ({ ok: false as const, error: "Couldn't save. Try again in a minute.", field: "code" as const, burned: false }));
    if (!r.ok) {
      setBusy(false);
      setCode("");
      if (r.burned) {
        setResendAt(0);
        setNow(clock());
      }
      return refuse({ error: r.error, field: "code" });
    }
    toast.success("Phone confirmed", `${r.shown} is your confirmed mobile.`);
    setOn(false);
    window.setTimeout(() => {
      onClose?.();
      router.refresh();
    }, 200);
  }
  function otherNumber() {
    setSent(null);
    setCode("");
    setErr(null);
    setNote(null);
    setNoTexts(false);
    window.setTimeout(() => {
      numRef.current?.focus();
      numRef.current?.select();
    }, 30);
  }
  async function signOut() {
    setLeaving(true);
    await logOutEverywhere("/auth/login");
  }

  const bad = err?.field === "number" ? { "aria-invalid": true as const, "aria-describedby": "phx-number-err" } : {};
  const footErr = err && !err.field ? err.text : null;
  const title = sent ? "Enter the code" : changing ? "Change your phone" : "Your mobile phone";
  const kick = changing ? "Your phone" : step ? step : "One last step";
  const signOutLink = mandatory ? (
    <button type="button" className={s.quiet} onClick={() => void signOut()} disabled={leaving} data-phone-signout>
      {leaving ? "Signing out…" : "Sign out"}
    </button>
  ) : null;
  const callLabel = (busy === "call" ? "Calling…" : "Call me with the code");

  if (!inBrowser) return null;
  return createPortal(
    <div ref={layerRef} data-kb-self="" className={`${s.layer}${on ? ` ${s.on}` : ""}`} data-phone-step={sent ? "code" : "form"} data-phone-mandatory={mandatory ? "1" : "0"} onKeyDown={onKeyDown}>
      <div className={s.scrim} aria-hidden="true" onClick={close} />
      <form
        ref={boxRef}
        className={s.box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="phxTitle"
        aria-describedby="phxLede"
        noValidate
        onSubmit={(ev) => {
          ev.preventDefault();
          if (sent) void confirm(code);
          else void send(noTexts ? "call" : "sms");
        }}
      >
        <span className={s.grab} aria-hidden="true" />
        {!mandatory ? (
          <button type="button" className={e.close} onClick={close} aria-label="Close" data-phone-close>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="square" fill="none" />
            </svg>
          </button>
        ) : null}
        <p className={s.kick}>{kick}</p>
        <h2 className={s.h} id="phxTitle">
          {title}
        </h2>
        {sent ? (
          <>
            <p className={s.p} id="phxLede">
              {sent.channel === "call" ? "We're calling " : "We texted a 6-digit code to "}
              <b className={s.addr} id="phxSentTo">
                {sent.shown}
              </b>
              {sent.channel === "call" ? " to read you a 6-digit code." : "."} It works for 10 minutes.
            </p>
            <div className={s.codeWrap}>
              <OtpCodeField
                id="phxCode"
                ref={codeRef}
                labelClassName={s.lbl}
                messageId="phxCodeNote"
                value={code}
                onChange={(digits) => {
                  setCode(digits);
                  if (err && digits.length) setErr(null);
                  if (digits.length === 6) void confirm(digits);
                }}
                message={err?.field === "code" ? err.text : note}
                invalid={err?.field === "code"}
                disabled={busy === "check"}
              />
            </div>
            <button type="submit" className={s.go} id="phxConfirm" disabled={Boolean(busy) || code.length !== 6}>
              {busy === "check" ? "Checking…" : "Confirm phone"}
            </button>
            <div className={p.stack}>
              <button type="button" className={s.quiet} id="phxResend" onClick={() => void send("sms", true)} disabled={Boolean(busy) || waitS > 0}>
                {busy === "sms" ? "Sending…" : waitS > 0 ? `Send again in ${waitS} s` : "Send again"}
              </button>
              <button type="button" className={s.quiet} id="phxCall" onClick={() => void send("call", true)} disabled={Boolean(busy) || waitS > 0}>
                {waitS > 0 && busy !== "call" ? `Call me with the code in ${waitS} s` : callLabel}
              </button>
              <button type="button" className={s.quiet} id="phxOther" onClick={otherNumber} disabled={busy === "check"}>
                Wrong number? Change it
              </button>
              {signOutLink}
            </div>
          </>
        ) : (
          <>
            <p className={s.p} id="phxLede">
              {changing ? (
                <>
                  Your confirmed mobile is <b className={s.addr}>{showPhone(current)}</b>. Enter the new one; it replaces it once you type the code we send it.
                </>
              ) : (
                <>We&apos;ll text a code to confirm it&apos;s yours. We use it to reach you about your account — never for ads.</>
              )}
            </p>
            <div className={s.fld}>
              <label className={s.lbl} htmlFor="phx-number">
                {changing ? "New mobile number" : "Mobile number"} <span className={s.req}>Required</span>
              </label>
              <div className={p.row}>
                <span className={p.cc}>
                  <span aria-hidden="true">
                    {c.iso} +{c.dial}
                  </span>
                  <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
                    <path d="M2 4l4 4 4-4" stroke="currentColor" strokeWidth="1.8" fill="none" />
                  </svg>
                  <select
                    className={p.pick}
                    id="phx-country"
                    aria-label="Country"
                    value={country}
                    onChange={(ev) => {
                      setCountry(ev.target.value);
                      if (err?.field === "number") setErr(null);
                      setNoTexts(false);
                      numRef.current?.focus();
                    }}
                  >
                    {PHONE_COUNTRIES.map((x) => (
                      <option key={x.iso} value={x.iso}>
                        {x.name} (+{x.dial})
                      </option>
                    ))}
                  </select>
                </span>
                <input
                  ref={numRef}
                  className={`${s.in} ${p.num}`}
                  id="phx-number"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel-national"
                  placeholder={c.example}
                  value={number}
                  maxLength={24}
                  {...bad}
                  onChange={(ev) => {
                    setNumber(ev.target.value);
                    if (err?.field === "number") setErr(null);
                    if (noTexts) setNoTexts(false);
                  }}
                />
              </div>
              {err?.field === "number" ? (
                <span className={s.fieldErr} id="phx-number-err">
                  {err.text}
                </span>
              ) : null}
            </div>
            <p className={footErr ? s.err : s.errHidden} role="alert">
              {footErr}
            </p>
            {noTexts ? (
              <>
                <button type="submit" className={s.go} id="phxCallFirst" disabled={Boolean(busy)}>
                  {callLabel}
                </button>
                <button type="button" className={p.alt} id="phxSend" onClick={() => void send("sms")} disabled={Boolean(busy)}>
                  {busy === "sms" ? "Sending code…" : "Text me a code"}
                </button>
              </>
            ) : (
              <>
                <button type="submit" className={s.go} id="phxSend" disabled={Boolean(busy)}>
                  {busy === "sms" ? "Sending code…" : "Text me a code"}
                </button>
                <div className={s.links}>
                  <button type="button" className={s.quiet} id="phxCallFirst" onClick={() => void send("call")} disabled={Boolean(busy)}>
                    {busy === "call" ? "Calling…" : "No texts on this number? Call me with the code"}
                  </button>
                </div>
              </>
            )}
            <div className={s.links}>
              {mandatory ? (
                signOutLink
              ) : (
                <button type="button" className={s.quiet} onClick={close} disabled={Boolean(busy)} data-phone-later>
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

/** Settings → Account: "Change phone" beside the confirmed number — a new number only through a code to it. */
export function ChangePhoneButton({ phone, className }: { phone: string; className?: string }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} data-change-phone>
        Change phone
      </button>
      {open ? <PhoneStepSheet mandatory={false} current={phone} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
