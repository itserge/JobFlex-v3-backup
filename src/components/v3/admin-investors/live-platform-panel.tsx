"use client";
// ADMIN → INVESTORS: THE LIVE PLATFORM FOR READERS (owner, 2026-12-10: "add to the investors link … the option to go
// and look at the platform with no password … just to navigate and see what the platform is about"; chose "Look
// only"). One switch: while it is open, every investor link has a "Live platform" page whose one button opens JobFlex
// — no password — inside the demo company, look-only (lib/investorDemo, lib/demoLock). Off until an admin opens it.
import { useState } from "react";
import { investorDemoAction } from "@/actions/investors";
import type { InvestorDemoView } from "@/lib/investorDemo";
import s from "./admin-investors.module.css";

const when = (iso: string) => {
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  } catch {
    return "";
  }
};

export function LivePlatformPanel({ initial, tryUrl }: { initial: InvestorDemoView; /** A live investor link, to try it through. */ tryUrl: string | null }) {
  const [demo, setDemo] = useState(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const c = demo.company;

  const set = async (on: boolean) => {
    setPending(true);
    setError("");
    try {
      const res = await investorDemoAction({ on });
      if (res.ok) setDemo(res.demo);
      else setError(res.error);
    } catch {
      setError("The live platform could not be switched. Try again.");
    } finally {
      setPending(false);
    }
  };

  return (
    <section className={s.panel} aria-label="Live platform for readers" data-live-platform-panel={demo.on ? "open" : "closed"}>
      <h2 className={s.panelTitle}>Live platform for readers</h2>
      <p className={s.hint}>
        Adds a <b>Live platform</b> page to every investor link. A reader you approved presses one button and JobFlex opens with no password, inside the demo company. They can open every page and tool; <b>nothing can be saved, sent or charged</b> — no email or text leaves, no AI runs, nothing is ordered or paid.
      </p>
      {c ? (
        <p className={s.hint} data-live-platform-company>
          The demo company: <b>{c.name}</b> — {c.clients.toLocaleString("en-US")} clients, {c.proposals.toLocaleString("en-US")} proposals, {c.jobs.toLocaleString("en-US")} jobs, all made up. It is out of the statistics.
        </p>
      ) : null}
      {demo.problem ? <p className={s.hint} role="alert" data-live-platform-problem><b>{demo.problem}</b></p> : null}
      <p className={s.hint} data-live-platform-state>
        {demo.on ? <><b>Open for readers</b>{demo.at ? ` since ${when(demo.at)}` : ""}{demo.by ? ` · opened by ${demo.by}` : ""}.</> : <><b>Closed.</b> Readers do not see the page.</>}
      </p>
      <div className={s.linkActs}>
        {demo.on ? (
          <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => void set(false)} data-live-platform-close>{pending ? "Closing…" : "Close it"}</button>
        ) : (
          <button type="button" className="btn btn-primary" disabled={pending || !c} onClick={() => void set(true)} data-live-platform-open>{pending ? "Opening…" : "Open it for readers"}</button>
        )}
      </div>
      {error ? <p className={s.hint} role="alert" data-live-platform-error><b>{error}</b></p> : null}
      <p className={s.hint}>
        To try it yourself, open an investor link in a <b>private window</b>{tryUrl ? <> (<code>{tryUrl}/platform</code>)</> : null}. In this window it would replace your own sign-in. Closing it here ends every reader&apos;s visit at their next click.
      </p>
    </section>
  );
}
