"use client";
// THE ONE BUTTON of the investor link's "Live platform" page (../page): it signs this browser in as the demo
// company's guest (lib/auth, provider "investor-guest" — the server checks the link and the reader again) and opens
// the app. A browser already signed in to JobFlex as somebody is told first: the demo replaces that sign-in.
import { useState } from "react";
import { signIn } from "next-auth/react";
import { DEMO_PROVIDER } from "@/lib/investorDemoShared";
import s from "../investors-public.module.css";

const APP = "/dashboard";

export function OpenPlatform({ token, here }: { token: string; here: "none" | "guest" | "account" }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sure, setSure] = useState(false);

  const open = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await signIn(DEMO_PROVIDER, { token, redirect: false });
      if (res?.error || res?.ok === false) {
        setError("The platform could not be opened. Refresh this page and try again.");
        setBusy(false);
        return;
      }
      window.location.assign(APP);
    } catch {
      setError("The platform could not be opened. Refresh this page and try again.");
      setBusy(false);
    }
  };

  if (here === "guest") {
    return (
      <div className={s.liveActs}>
        <a className={s.liveBtn} href={APP} data-open-platform="continue">Continue in the platform</a>
      </div>
    );
  }
  return (
    <>
      {here === "account" ? (
        <p className={s.liveNote} data-open-platform-warning>
          This browser is signed in to JobFlex with an account of its own. Opening the demo here replaces that sign-in, so you would have to sign in again afterwards. To keep it, open this link in a private window.
        </p>
      ) : null}
      <div className={s.liveActs}>
        {here === "account" && !sure ? (
          <button type="button" className={s.liveBtn} onClick={() => setSure(true)} data-open-platform="sure">Open it in this browser anyway</button>
        ) : (
          <button type="button" className={s.liveBtn} onClick={() => void open()} disabled={busy} data-open-platform="open">{busy ? "Opening JobFlex…" : "Open JobFlex"}</button>
        )}
        {error ? <p className={s.liveError} role="alert" data-open-platform-error>{error}</p> : null}
      </div>
    </>
  );
}
