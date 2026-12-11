// THE LIVE PLATFORM — /investors/<token>/platform (owner, 2026-12-10: "add to the investors link … the option to go
// and look at the platform with no password — it just opens the platform with all the tools that we have … just to
// navigate and see what the platform is about"; chose "Look only"). Behind the same door as the figures (../reader).
// One button signs this browser in as the guest of the demo company (lib/investorDemo) and opens the app; the visit is
// look-only (lib/demoLock). ?visit= carries the word back from a visit that is over (its hours up, or the door shut).
import type { Metadata } from "next";
import { auth } from "@/lib/auth";
import { investorDemoOpen } from "@/lib/investorDemo";
import { DEMO_VISIT_MS } from "@/lib/investorDemoShared";
import { InvestorTop, investorReader } from "../reader";
import { OpenPlatform } from "./open-platform";
import s from "../investors-public.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "JobFlex · Live platform", robots: { index: false, follow: false } };

export default async function InvestorPlatformPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ visit?: string }> }) {
  const { token } = await params;
  const { visit } = await searchParams;
  const door = await investorReader(token);
  if ("door" in door) return door.door;
  const [open, session] = await Promise.all([investorDemoOpen(), auth().catch(() => null)]);
  // What this browser is signed in to JobFlex as, if anything: a guest already (go on), or somebody's own account —
  // opening the demo here would replace that sign-in, so it is said first.
  const here = session?.user?.id ? (session.user.demo ? "guest" : "account") : "none";
  const hours = Math.round(DEMO_VISIT_MS / 3_600_000);
  return (
    <main className={s.page}>
      <div className={s.frame}>
        <InvestorTop token={token} visitor={door.visitor} page="platform" />
        <section className={s.liveCard} data-live-platform-page={open ? "open" : "closed"} aria-label="The live platform">
          <div className={s.kicker}>JobFlex · the app itself</div>
          <h1 className={s.h1}>Live platform</h1>
          {visit === "ended" ? <p className={s.liveNote} data-visit-note="ended">Your visit ended after {hours} hours. Open it again whenever you like.</p> : null}
          {visit === "closed" && open ? <p className={s.liveNote} data-visit-note="closed">That visit was closed. You can open the platform again here.</p> : null}
          {open ? (
            <>
              <ul className={s.livePoints}>
                <li>One press opens JobFlex in this browser — no password, no sign-up.</li>
                <li>You are inside a demo company: its clients, proposals, jobs and crew are made up.</li>
                <li>Open every page and tool — the estimators, proposals, the calendar, jobs, the CRM, the money pages.</li>
                <li>It is look-only: nothing can be saved, sent or charged, so you cannot break anything. A visit lasts {hours} hours.</li>
              </ul>
              <OpenPlatform token={token} here={here} />
            </>
          ) : (
            <p className={s.sub} data-live-platform-closed>The live platform is not open right now. The figures, the pitch deck and the platform tour are on the tabs above.</p>
          )}
        </section>
      </div>
    </main>
  );
}
