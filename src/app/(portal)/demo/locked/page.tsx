// "CHANGES ARE OFF IN THE DEMO" — /demo/locked (2026-12-10, lib/demoLock). Where a guest of the demo company lands when
// a button would have saved, sent or bought something and nothing caught the refusal (most buttons say it in place).
// A page of its own, outside the app's shell and behind no sign-in, so it can never be the page that was refused.
import type { Metadata } from "next";
import { DEMO_MESSAGE } from "@/lib/demoLock";
import { BackButton } from "./back-button";
import s from "./locked.module.css";

export const metadata: Metadata = { title: "JobFlex · Demo", robots: { index: false, follow: false } };

export default function DemoLockedPage() {
  return (
    <main className={s.page} data-demo-locked>
      <div className={s.card}>
        <div className={s.kicker}>JobFlex · Demo company</div>
        <h1 className={s.h1}>Changes are off in the demo</h1>
        <p className={s.sub}>{DEMO_MESSAGE} That button would have changed something, so it did nothing.</p>
        <div className={s.acts}>
          <BackButton className={s.btn} />
          <a className={s.btnGhost} href="/dashboard">Open the dashboard</a>
        </div>
      </div>
    </main>
  );
}
