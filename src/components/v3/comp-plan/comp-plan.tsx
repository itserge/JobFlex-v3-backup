"use client";

// THE COMPLIMENTARY PLAN ON THE SUBSCRIPTION PAGE (owner, 2026-11-19 — lib/compPlan): what the company has and until
// when, what a paid plan adds, and — with the new plans on sale — the plan builder whose button opens Stripe's card
// page for the plan as built (actions/compPlan startCompUpgrade). With the Classic plans on sale the page's own plan
// cards follow instead, unchanged. The same two pieces on the desk page and the phone's.

import * as React from "react";
import { startCompUpgrade } from "@/actions/compPlan";
import { ToolsBuilder } from "@/components/v3/tools-plan/tools-builder";
import builder from "@/components/v3/tools-plan/tools-builder.module.css";
import type { BillingTerm } from "@/lib/planDeal";
import { COMP_INCLUDES, COMP_PAID_ADDS, COMP_PLAN_NAME, compDay } from "@/lib/compPlan/shared";
import { pickWire, type ToolsBuild } from "@/lib/toolPlans/cards";
import type { Catalog, ToolId, ToolPlanId } from "@/lib/toolPlans/shared";
import { comeBackWords, type BuilderWords } from "@/lib/comeBackWords";
import s from "./comp-plan.module.css";

export interface CompPlanView {
  /** ISO: the day the plan started and the day it ends. */
  since: string;
  endsAt: string;
  /** The plans on sale: the new plans' builder, or the Classic cards (the page draws those itself). */
  model: "tools" | "classic";
  /** The free days this company's first paid plan carries (0: it has had a plan). */
  trialDays: number;
  /** The prices in force, for the builder (model "tools"). */
  catalog: Catalog | null;
  /** The company had a paid plan and is back on the complimentary one: the plan it had ("Basic"). */
  wasName: string | null;
  /** The return from Stripe's page: "done" with the plan started, "cancelled" from its back arrow. */
  notice?: { kind: "done"; plan: string; trialEndsAt: string | null } | { kind: "cancelled" } | null;
}

/** What the plan holds, what a paid plan adds, and the promise that a paid plan can always be left. */
export function CompPlanCard({ view }: { view: CompPlanView }) {
  return (
    <section className={s.c} data-comp-plan="" aria-label={`${COMP_PLAN_NAME} plan`}>
      <div className={s.head}>
        <span className={s.kick}>{COMP_PLAN_NAME} plan</span>
        <span className={s.until} data-comp-plan-until="">
          Free until <b>{compDay(view.endsAt)}</b>
          {view.wasName ? null : " · no card on file"}
        </span>
      </div>
      {view.wasName ? (
        <p className={s.back} data-comp-plan-back="">
          Your {view.wasName} plan ended, so you are back on the {COMP_PLAN_NAME} plan. Everything you made is still here.
        </p>
      ) : null}
      <div className={s.cols}>
        <div>
          <h3 className={s.h}>What you have</h3>
          <ul className={s.have}>
            {COMP_INCLUDES.map((row) => (
              <li key={row.title}>
                <b>{row.title}</b>
                <span>{row.note}</span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className={s.h}>What a paid plan adds</h3>
          <ul className={s.adds}>
            {COMP_PAID_ADDS.map((row) => (
              <li key={row}>{row}</li>
            ))}
          </ul>
          <p className={s.net} data-comp-plan-net="">
            {view.trialDays > 0 ? (
              <>
                <b>Try any paid plan free for {view.trialDays} days.</b> If you don&apos;t keep it, you are back on the {COMP_PLAN_NAME} plan until {compDay(view.endsAt)} — nothing is lost.
              </>
            ) : (
              <>
                <b>Cancel a paid plan any time.</b> You are back on the {COMP_PLAN_NAME} plan until {compDay(view.endsAt)} — nothing is lost.
              </>
            )}
          </p>
        </div>
      </div>
    </section>
  );
}

/** The return from Stripe's page, said once at the top. */
export function CompUpgradeNotice({ notice }: { notice: NonNullable<CompPlanView["notice"]> }) {
  return (
    <p className={`${s.notice} ${notice.kind === "done" ? s.noticeOk : ""}`} role="status" data-comp-upgrade-notice={notice.kind}>
      {notice.kind === "done" ? (
        <>
          <b>{notice.plan} is on.</b> {notice.trialEndsAt ? `Your free days run until ${compDay(notice.trialEndsAt)} — nothing is charged before then.` : "Thank you — every tool on it is open now."}
        </>
      ) : (
        <>Nothing was charged. Your {COMP_PLAN_NAME} plan is as it was.</>
      )}
    </p>
  );
}

/** A COMPANY WHOSE PLAN ENDED, COMING BACK (owner, 2026-11-20 — lib/comeBack): the same builder, with the words of
 *  a return — the plan it had, that everything is still there, that the plans have changed since. */
export interface ComeBackView {
  /** The prices in force, for the builder. */
  catalog: Catalog | null;
  /** The free days a first plan carries (0 for a company that has had a plan: it pays from today). */
  trialDays: number;
  /** The plan it had ("Professional"), "" when none is known. */
  wasName: string;
  /** It was a Classic plan (the plans have changed since); false: one of the new plans. */
  classic: boolean;
}

export { comeBackWords };

/** The builder: the size, the tools, the month — and one button to Stripe's card page. */
export function CompUpgradeBuilder({ catalog, trialDays, words }: { catalog: Catalog; trialDays: number; words?: BuilderWords }) {
  const [plan, setPlan] = React.useState<ToolPlanId>("basic");
  const [picks, setPicks] = React.useState<ToolId[]>([]);
  const [term, setTerm] = React.useState<BillingTerm>("MONTH");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function go(build: ToolsBuild) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await startCompUpgrade({ plan: build.slug, tools: pickWire(build.picks), term });
      if (res.ok) {
        window.location.assign(res.url);
        return;
      }
      setError(res.error);
    } catch {
      setError("Couldn't open checkout. Try again in a minute.");
    }
    setBusy(false);
  }

  return (
    <section className={s.up} id="plans" data-comp-upgrade="" data-come-back={words ? "" : undefined}>
      <div className={s.upHead}>
        <h2 className={s.upTitle}>{words ? words.title : "Choose a paid plan"}</h2>
        <p className={s.upSub}>{words ? words.sub : <>Pick a size, tick the tools you want. {trialDays > 0 ? `The first ${trialDays} days are free.` : "Billed from today."}</>}</p>
      </div>
      <ToolsBuilder
        catalog={catalog}
        plan={plan}
        picks={picks}
        onPlan={setPlan}
        onPicks={setPicks}
        term={term}
        onTerm={setTerm}
        trialDays={trialDays}
        busy={busy}
        action={(build) => (
          <button type="button" className={builder.go} disabled={busy} aria-busy={busy} onClick={() => void go(build)} data-comp-upgrade-start={build.slug}>
            {busy ? "Opening checkout…" : trialDays > 0 ? `Start ${trialDays}-day free trial` : `Start ${build.name}`}
          </button>
        )}
        below={() => (
          <>
            {error ? (
              <p className={s.err} role="alert" data-comp-upgrade-error="">
                {error}
              </p>
            ) : null}
            <p className={s.fine}>{words ? words.fine : <>Your card is taken on Stripe&apos;s secure page. Cancel any time and you are back on the {COMP_PLAN_NAME} plan.</>}</p>
          </>
        )}
      />
    </section>
  );
}
