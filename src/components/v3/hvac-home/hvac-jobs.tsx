"use client";

// MY HVAC JOBS (2026-12-10; the HVAC workspace — admins only for now). The page under the workspace's second
// button: every HVAC job at the step it is on, from the estimate to paid, with the jobs that wait for a part named
// first. It was the lower half of the HVAC home until the six buttons became the workspace's own pages
// (hvac-shell.tsx: "it just opens the pages under those buttons").
//
// Nothing is stored here: a row is read from the records the estimator, the proposals and the payments already
// keep (lib/hvac/jobBoard), and the step is worked out there, in one place.

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { ClipboardList, PackageSearch, Plus } from "lucide-react";
import { money, shortDate } from "@/lib/format";
import { boardTotals, type BoardRow, type JobStep } from "@/lib/hvac/jobBoard";
import { kindLook } from "./hvac-look";
import s from "./hvac-home.module.css";

const TONE: Record<JobStep, "idle" | "wait" | "go" | "done" | "off"> = { estimate: "idle", proposal: "idle", sent: "wait", sold: "go", scheduled: "go", done: "wait", paid: "done", lost: "off" };

function cx(...names: Array<string | false | null | undefined>): string {
  return names.filter(Boolean).map((n) => s[n as string] ?? "").join(" ");
}

export function HvacJobs({ jobs, waiting = [], timeZone }: { jobs: BoardRow[]; /** The sold jobs that still wait for a part (lib/hvac/jobPartsServer). */ waiting?: Array<{ estimateId: string; who: string; words: string }>; /** The company's zone: a job's day reads the same on the server and in the browser. */ timeZone?: string }) {
  const totals = React.useMemo(() => boardTotals(jobs), [jobs]);
  const day = (iso: string) => shortDate(iso, { timeZone: timeZone || "UTC" });

  return (
    <div className={cx("home")} data-hvac-jobs>
      {/* The band: the three figures of the work under way. */}
      <header className={cx("hero")}>
        <div className={cx("hero-main")}>
          <span className={cx("hero-k")}><ClipboardList />JobFlex HVAC</span>
          <h1 className={cx("page-title")}>My HVAC jobs</h1>
          <p className={cx("page-sub")}>Each job at the step it is on, from the estimate to paid. Open one to go on with it.</p>
          <div className={cx("hero-stats")}>
            <div className={cx("hero-stat")}><span>Open jobs</span><b data-hvac-home-open>{totals.open}</b></div>
            <div className={cx("hero-stat", totals.paid > 0 && "hero-stat-good")}><span>Paid jobs</span><b data-hvac-home-paid>{totals.paid}</b></div>
            <div className={cx("hero-stat", totals.left > 0 && "hero-stat-warm")}><span>Balance due</span><b data-hvac-home-left>{money(totals.left)}</b></div>
          </div>
        </div>
        <div className={cx("hero-side")}>
          <div className={cx("hero-acts")}>
            <Link href={"/dashboard/hvac-estimator" as Route} className={cx("btn", "btn-glass", "btn-sm")} data-hvac-jobs-new><Plus />New job</Link>
          </div>
        </div>
      </header>

      {waiting.length > 0 && (
        <div className={cx("wait")} data-hvac-home-waiting={waiting.length}>
          <div className={cx("wait-t")}><PackageSearch />Waiting for parts · {waiting.length}</div>
          <ul className={cx("wait-list")}>
            {waiting.map((w) => (
              <li key={w.estimateId}>
                <Link href={`/dashboard/hvac-estimator/job/${encodeURIComponent(w.estimateId)}` as Route} className={cx("wait-row")} data-hvac-home-wait-row>
                  <b>{w.who}</b>
                  <span>{w.words}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      <section className={cx("card")} aria-label="My HVAC jobs" data-hvac-home-jobs>
        {jobs.length === 0 ? (
          <div className={cx("empty")}>
            <span className={cx("empty-ic")} aria-hidden="true"><ClipboardList /></span>
            <b>No HVAC jobs yet</b>
            <span>Start one under “New job”. A saved estimate shows up here, and stays here until it is paid.</span>
          </div>
        ) : (
          <ul className={cx("rows")}>
            {jobs.map((j) => (
              <li key={j.estimateId} className={cx("row")} data-hvac-home-row={j.step}>
                <span className={cx("row-av", kindLook(j.kindId).tone)} aria-hidden="true">{kindLook(j.kindId).icon}</span>
                <Link href={`/dashboard/hvac-estimator/job/${encodeURIComponent(j.estimateId)}` as Route} className={cx("row-main")}>
                  <span className={cx("row-who")}>{j.who}</span>
                  <span className={cx("row-meta")}>{[j.kind, j.place, day(j.createdAt)].filter(Boolean).join(" · ")}</span>
                </Link>
                <span className={cx("chip", `chip-${TONE[j.step]}`)}>{j.step === "scheduled" && j.scheduledFor ? `Scheduled · ${day(j.scheduledFor)}` : j.stepWords}</span>
                {/* The money and the proposal: two columns of the row at a desk, one strip under the name on a phone. */}
                <div className={cx("row-foot")}>
                  <span className={cx("row-amt")}>
                    <b>{money(j.amount)}</b>
                    <span>{j.left > 0 ? `${money(j.left)} to collect` : j.amountNote}</span>
                  </span>
                  {j.proposalId ? (
                    <Link href={`/dashboard/manual-blueprint?proposal=${encodeURIComponent(j.proposalId)}` as Route} className={cx("link", "row-act")} data-hvac-home-proposal>Open the proposal</Link>
                  ) : (
                    <span className={cx("row-act")} />
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
