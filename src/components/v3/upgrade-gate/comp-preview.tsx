"use client";

// THE PREVIEW A COMPLIMENTARY COMPANY SEES AT A CLOSED PAGE (owner, 2026-11-19: "the rest keep locked with preview";
// lib/compPlan). The menu draws the closed rows with a padlock; each opens here — the tool named, what it does in one
// sentence and three lines, its tutorial when one is filmed, what it comes with and costs, and one button to the
// plans. Nothing of the page behind it is loaded.
//
// The prices are the code's until the server answers with the ones in force (actions/compPlan compGateInfo); the
// trial line is drawn only when this company's first paid plan carries one (lib/trialEligibility).

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Route } from "next";
import { compGateInfo, type CompGateInfo } from "@/actions/compPlan";
import { COMP_PLAN_NAME, compPreviewFor } from "@/lib/compPlan/shared";
import { minutes, tutorialBySlug } from "@/lib/tutorials/catalog";
import { DEFAULT_CATALOG, isToolId, money, toolById, toolPlanById } from "@/lib/toolPlans/shared";
import { PricedText } from "@/components/price/price";

/** The paid plans, on the Subscription page (the builder, or the Classic cards). */
export const COMP_UPGRADE_HREF = "/dashboard/subscription#plans";

export function CompPreviewCard({ href, label, isOwner }: { href: string | null; label: string; isOwner: boolean }) {
  const [info, setInfo] = useState<CompGateInfo | null>(null);
  useEffect(() => {
    let live = true;
    compGateInfo()
      .then((r) => {
        if (live && r) setInfo(r);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const preview = compPreviewFor(href, label);
  const film = preview.tutorial ? tutorialBySlug(preview.tutorial) : null;
  const classic = info?.model === "classic";
  const basicCents = info?.plans.basic ?? toolPlanById("basic").cents;
  const proCents = info?.plans.professional ?? toolPlanById("professional").cents;
  const tool = preview.comes === "tool" && preview.tool && isToolId(preview.tool) ? toolById(preview.tool) : null;
  const toolCents = tool ? (info?.tools[tool.id] ?? DEFAULT_CATALOG.tools.find((t) => t.id === tool.id)?.cents ?? tool.cents) : 0;
  const price = classic
    ? info?.classicFromCents
      ? `Comes with every paid plan — from ${money(info.classicFromCents)}/mo`
      : "Comes with every paid plan"
    : tool
      ? `${tool.label} is ${money(toolCents)}/mo, added to any paid plan (from ${money(basicCents)}/mo)`
      : preview.comes === "professional"
        ? `Comes with Professional — ${money(proCents)}/mo`
        : `Comes with Basic — ${money(basicCents)}/mo`;
  const trialDays = info?.trialDays ?? 0;

  return (
    <div className="jf-upgate" data-nest="" data-comp-preview={href ?? ""}>
      <div className="jf-upgate-card jf-upgate-preview">
        <div className="jf-upgate-kick">{COMP_PLAN_NAME} plan · preview</div>
        <h1 className="jf-upgate-h jf-upgate-h-gap">
          <svg className="jf-upgate-lock-sm" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="4" y="11" width="16" height="10" rx="1.5" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
          {preview.label}
        </h1>
        <p className="jf-upgate-p">{preview.line}</p>
        <ul className="jf-upgate-points">
          {preview.points.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
        {film ? (
          <Link className="jf-upgate-film" href={`/dashboard/tutorials?v=${film.slug}` as Route} data-comp-preview-film={film.slug}>
            <span className="jf-upgate-film-play" aria-hidden="true" />
            <span>
              <b>Watch it work</b>
              <i>
                {film.title} · {minutes(film.duration)}
              </i>
            </span>
          </Link>
        ) : null}
        <p className="jf-upgate-price" data-comp-preview-price>
          <PricedText text={price} />
        </p>
        <p className="jf-upgate-note">
          {trialDays > 0
            ? `Try a paid plan free for ${trialDays} days. If you don't keep it, you are back on your ${COMP_PLAN_NAME} plan — nothing is lost.`
            : `Cancel a paid plan any time and you are back on your ${COMP_PLAN_NAME} plan — nothing is lost.`}
        </p>
        {!isOwner ? <p className="jf-upgate-note">Ask the account owner to change the plan.</p> : null}
        <div className="jf-upgate-row">
          {isOwner ? (
            <Link className="jf-upgate-go" href={COMP_UPGRADE_HREF as Route} data-comp-preview-go>
              See plans
            </Link>
          ) : null}
          <Link className="jf-upgate-back" href={"/dashboard" as Route}>
            Back to overview
          </Link>
        </div>
      </div>
    </div>
  );
}
