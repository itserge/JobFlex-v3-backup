"use client";

// THE PROVIDER AT A GLANCE (audit brief 10, SET-003, 2026-12-01) — one small card above each provider's own setup card
// in Settings → Integrations / Payments: what it does, which way data moves, where the result shows up in JobFlex, the
// state (connected · needs attention · not connected · coming soon) and the next step. Desk and phone draw this one
// component. The words are lib/integrationSummary's; this file only gathers each provider's facts from what the page
// already loaded — it reads nothing new and connects nothing.

import { integrationSummary, processorProblem, type IntegrationFacts, type IntegrationKey } from "@/lib/integrationSummary";
import type { IntegrationsData, SubTabKey } from "../settings-data";
import s from "./integration-summary.module.css";

const KEYS = new Set<string>(["gmail", "meta", "ramp", "quickbooks", "stripe", "square", "stax"]);

const day = (iso: string | null) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
};

/** Each provider's facts, from the Settings data the page already holds. */
export function integrationFacts(key: IntegrationKey, d: IntegrationsData): IntegrationFacts {
  const c = d.connections;
  switch (key) {
    case "gmail":
      return { comingSoon: d.gmail.comingSoon, connected: d.gmail.connected, problem: d.gmail.revokedAt ? d.gmail.revokedReason || "Google withdrew the access — reconnect Gmail." : null, lastMoved: null };
    case "meta":
      return { comingSoon: d.meta.comingSoon, connected: d.meta.connected, problem: null, lastMoved: day(d.meta.lastImportAt), auto: d.meta.autoImport };
    case "ramp":
      return { comingSoon: !d.ramp.enabled, connected: d.ramp.connected, problem: d.ramp.lastError, lastMoved: day(d.ramp.lastSyncAt) };
    case "quickbooks":
      return { comingSoon: !d.quickbooks.enabled, connected: d.quickbooks.connected, problem: d.quickbooks.lastError, lastMoved: null };
    case "stripe":
      return { comingSoon: d.stripe.comingSoon || c.stripe.state === "not_configured", connected: c.stripe.state === "connected", problem: processorProblem("Stripe", c.stripe.state, c.stripe.lastError), lastMoved: d.stripe.lastEventAt };
    case "square":
      return { comingSoon: d.square.comingSoon || c.square.state === "not_configured", connected: c.square.state === "connected", problem: processorProblem("Square", c.square.state, c.square.lastError), lastMoved: d.square.lastEventAt };
    case "stax":
      return { comingSoon: c.stax.state === "not_configured", connected: c.stax.state === "connected", problem: processorProblem("Stax", c.stax.state, c.stax.lastError), lastMoved: null };
  }
}

export function IntegrationSummaryCard({ sub, data }: { sub: SubTabKey; data: IntegrationsData }) {
  if (!KEYS.has(sub)) return null;
  const key = sub as IntegrationKey;
  const sum = integrationSummary(key, integrationFacts(key, data));
  return (
    <section className={s.sum} aria-label={`${sum.name} at a glance`} data-int-summary={key} data-int-state={sum.state}>
      <div className={s.head}>
        <h3 className={s.name}>{sum.name} at a glance</h3>
        <span className={s.state} data-state={sum.state} data-int-state-word>
          {sum.stateWord}
        </span>
      </div>
      <dl className={s.rows}>
        <div className={s.row}>
          <dt className={s.k}>What it does</dt>
          <dd className={s.v} data-int-does>{sum.does}</dd>
        </div>
        <div className={s.row}>
          <dt className={s.k}>Which way</dt>
          <dd className={s.v} data-int-moves>{sum.moves}</dd>
        </div>
        <div className={s.row}>
          <dt className={s.k}>Where it shows up</dt>
          <dd className={s.v} data-int-lands>
            {sum.lands.words}
            {sum.lands.link && sum.lands.href ? (
              <>
                {" "}
                <a href={sum.lands.href}>{sum.lands.link}</a>.
              </>
            ) : null}
          </dd>
        </div>
        <div className={s.row}>
          <dt className={s.k}>Next step</dt>
          <dd className={s.v} data-int-next>
            {sum.next}
            {sum.proof ? (
              <span className={s.proof} data-state={sum.state} data-int-proof>
                {sum.proof}
              </span>
            ) : null}
          </dd>
        </div>
      </dl>
    </section>
  );
}
