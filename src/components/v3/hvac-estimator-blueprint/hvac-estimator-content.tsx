"use client";

// HVAC estimator — page CONTENT (the `.content` children; the shell owns the
// chrome). No donor exists for this page; the vocabulary is the roof and
// fence estimators', restated in ./hvac-estimator.module.css under the
// newer hashed-class convention, so nothing is registered in blueprint-shell.

import Link from "next/link";
import type { Route } from "next";
import { HvacEstimatorForm } from "./hvac-estimator-form";
import type { JobKind } from "@/lib/hvac/jobs";
import type { WaitingLead } from "@/lib/leadRules";
import type { WebHvacSeed } from "@/lib/webHandoff";
import s from "./hvac-estimator.module.css";

export function HvacEstimatorContent({ aiEnabled, initialAddress, leads, webHvac = null, initialJob, initialEstimateId, clientId, homeHref }: { aiEnabled: boolean; initialAddress?: string; leads?: WaitingLead[]; webHvac?: WebHvacSeed | null; initialJob?: JobKind; initialEstimateId?: string; clientId?: string; /** The HVAC home, for the people who have it (admins, 2026-12-10): the way back from the estimator. */ homeHref?: string }) {
  return (
    <>
      <div className={s["page-head"]}>
        <div>
          <div className={s.kicker}>Estimators · HVAC</div>
          <h1 className={s["page-title"]}>HVAC estimator</h1>
        </div>
        {homeHref ? (
          <div className={s["page-actions"]}>
            {/* Opened from a job's row or file: the way back to that job's file (2026-12-10). */}
            {initialEstimateId ? <Link href={`${homeHref}/job/${encodeURIComponent(initialEstimateId)}` as Route} className={`${s.btn} ${s["btn-ghost"]}`} data-hvac-to-file>Job file</Link> : null}
            <Link href={homeHref as Route} className={`${s.btn} ${s["btn-ghost"]}`} data-hvac-to-home>← HVAC home</Link>
          </div>
        ) : null}
      </div>
      <HvacEstimatorForm aiEnabled={aiEnabled} initialAddress={initialAddress} leads={leads} webHvac={webHvac} initialJob={initialJob} initialEstimateId={initialEstimateId} clientId={clientId} />
    </>
  );
}
