"use client";
// THE DEMO MARK (2026-12-10, lib/investorDemo): on every page of the app while somebody is looking at the demo company
// as its guest — what this is, that nothing is saved or sent, and the way back. It floats over the page (bottom
// centre, clear of the bars at the top) so no shell has to make room for it; the shells mount it only for a guest's
// session. A reader of the investor link goes back to the link, or leaves; an admin who came from Admin → Investors
// goes back there, with the admin's own sign-in put back (actions/investorDemo leaveDemoAction).
import { useState } from "react";
import { signOut } from "next-auth/react";
import { leaveDemoAction } from "@/actions/investorDemo";
import { DEMO_ADMIN_BACK } from "@/lib/investorDemoShared";
import s from "./demo-pill.module.css";

export function DemoPill({ back }: { back: string | null }) {
  const [small, setSmall] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const home = back ?? "/";
  const admin = back === DEMO_ADMIN_BACK;
  const leave = () => {
    setLeaving(true);
    void signOut({ callbackUrl: home }).catch(() => window.location.assign(home));
  };
  if (small) {
    return (
      <button type="button" className={`${s.pill} ${s.small}`} onClick={() => setSmall(false)} data-demo-pill="small" aria-label="Demo company — show the note">
        Demo
      </button>
    );
  }
  return (
    <div className={s.pill} role="status" data-demo-pill="open">
      <span className={s.words}>
        <b>Demo company</b> · look only<span className={s.more}> — nothing is saved, sent or charged</span>
      </span>
      {admin ? (
        <form action={leaveDemoAction} className={s.form} onSubmit={() => setLeaving(true)}>
          <button type="submit" className={s.link} disabled={leaving} data-demo-admin-back>{leaving ? "Going back…" : "Back to admin"}</button>
        </form>
      ) : (
        <>
          <a className={s.link} href={home} data-demo-back-link>Investor page</a>
          <button type="button" className={s.link} onClick={leave} disabled={leaving} data-demo-leave>{leaving ? "Leaving…" : "Leave"}</button>
        </>
      )}
      <button type="button" className={s.hide} onClick={() => setSmall(true)} aria-label="Make this note smaller" data-demo-hide>×</button>
    </div>
  );
}
