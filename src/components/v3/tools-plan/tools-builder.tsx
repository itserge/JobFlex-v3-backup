"use client";

// BUILD YOUR PLAN (owner, 2026-11-12) — the new plans' one plan picker: the landing's pricing section, /pricing and
// the sign-up's plan step. "The user will come and see the basic cost, professional, and then they can add what they
// want to test … during the trial they can remove and leave what they needed — and it should clearly say it."
//
//   1. the size: Basic, Professional, Advanced, Complete — each at its own price with its own lines;
//   2. the tools to try: every tool with its price; the ad's tool comes ticked and marked "The tool you came for";
//      a tool the size includes says so (Advanced: the office tools and the 2 dearest trade tools ticked);
//   3. the plan as built: each line, the month (or the year), what the free days allow, a bigger size when it costs
//      less for the same tools — and the start button the page hands in.
// ONLY WHAT THEY CAME FOR IS BILLED (owner, 2026-11-21): the first tool ticked is the main tool, the one billed with
// the size; every other ticked tool is a free try — in the free days it closes with them and is never billed (with
// none, 7 days and then on the bill unless removed). The total is the size and the main tool; "Make main" moves a try
// to the front.
//
// Every number is lib/toolPlans/cards toolsBuild over the prices in force (Admin → Plans) the server sent; the
// checkout prices the same pick again itself (lib/signupPricing). An ad visit that narrows the trades (a roofer off
// the roofing ad, lib/planSpotlight spotlightNarrows) folds the other trade tools under one button.
import * as React from "react";
import { PlanPrice, PlanTermSwitch } from "@/components/billing/PlanTermSwitch";
import type { BillingTerm } from "@/lib/planDeal";
import { SPOTLIGHT_TAG } from "@/lib/planSpotlight";
import { useTrialOffer } from "@/components/providers/trial-offer";
import { withBillingTerm } from "@/lib/planDeal";
import { TOOLS_DEFAULT_PLAN, toolsBuild, withPlanQuery, type ToolsBuild, type ToolsBuildTool } from "@/lib/toolPlans/cards";
import { YEAR_MONTHS, type Catalog, type ToolId, type ToolPlanId } from "@/lib/toolPlans/shared";
import { REPORT_SHOP_PATH } from "@/lib/roofReportShop/shared";
import { Price, PricedText } from "@/components/price/price";
import s from "./tools-builder.module.css";

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(" ");

function Tick() {
  return (
    <svg className={s.tick} viewBox="0 0 24 24" aria-hidden>
      <path d="M4 12.5l5 5L20 6.5" />
    </svg>
  );
}

/** "Just you" · "Up to 5 people" · "Up to 10 people · AI desk, texting, CRM + 2 trade tools" · "… · every tool". */
function sizeWho(p: Catalog["plans"][number]): string {
  const people = p.seats === 1 ? "Just you" : `Up to ${p.seats} people`;
  if (p.includedTrade === "all") return `${people} · every tool`;
  if (p.officeIncluded) return `${people} · office tools + ${p.includedTrade} trade tools`;
  return people;
}

export interface ToolsBuilderProps {
  catalog: Catalog;
  plan: ToolPlanId;
  picks: ToolId[];
  onPlan: (plan: ToolPlanId) => void;
  onPicks: (picks: ToolId[]) => void;
  term: BillingTerm;
  /** Draw the Monthly | Annual switch over the sizes (the landing and /pricing); absent: the page has its own. */
  onTerm?: (term: BillingTerm) => void;
  trialDays: number;
  /** The ad's tool: marked "The tool you came for". */
  adTool?: ToolId | null;
  /** An ad visit that narrows the trades: the other trade tools wait behind "Show every tool". */
  narrow?: boolean;
  /** "ink" on the landing's dark band: the words between the white panels turn light. */
  tone?: "paper" | "ink";
  /** The start button (a link on the landing, a button on the sign-up), drawn under the plan as built. */
  action: (build: ToolsBuild) => React.ReactNode;
  /** Lines under the total (the sign-up's "free until" and a promo code's price). */
  below?: (build: ToolsBuild) => React.ReactNode;
  /**
   * "Only need an instant roof report?" under the trade tools (owner, 2026-11-19: "in the build my plan as well, show it that
   * they can buy only report"): where the report is sold on its own, and its price. Shown while the Roof estimator's
   * tile is in view. `newTab` in the sign-up, so the half-built plan is not lost.
   */
  roofReportOnly?: { href: string; /** 999 — the single report's price in force, cents; left out where the page does not have it */ priceCents?: number; newTab?: boolean };
  busy?: boolean;
}

export function ToolsBuilder({ catalog, plan, picks, onPlan, onPicks, term, onTerm, trialDays, adTool = null, narrow = false, tone = "paper", action, below, roofReportOnly, busy = false }: ToolsBuilderProps) {
  const build = toolsBuild(plan, picks, catalog);
  const [allTrades, setAllTrades] = React.useState(false);
  const year = term === "YEAR";
  const groupId = React.useId();
  const size = catalog.plans.find((p) => p.id === plan)!;
  const everything = size.includedTrade === "all";
  // No free days: a company that has had a plan before (one trial per company) is billed from the day it starts.
  const noTrial = trialDays <= 0;

  const toggle = (id: ToolId) => {
    if (busy) return;
    onPicks(build.picks.includes(id) ? build.picks.filter((x) => x !== id) : [...build.picks, id]);
  };
  // What ticking a tool would cost on this size: free when the size would hold it (Advanced's second trade tool).
  const wouldCost = (t: ToolsBuildTool) => (t.picked ? !t.included : !toolsBuild(plan, [...build.picks, t.id], catalog).tools.find((x) => x.id === t.id)!.included);

  const trades = build.tools.filter((t) => t.kind === "trade");
  const office = build.tools.filter((t) => t.kind === "office");
  const folded = narrow && !!adTool && !allTrades && !everything;
  const shownTrades = folded ? trades.filter((t) => t.id === adTool || t.picked) : trades;
  const hidden = trades.length - shownTrades.length;

  const tile = (t: ToolsBuildTool) => {
    // The size holds it whether ticked or not (the office set on Advanced, everything on Complete): drawn ticked, fixed.
    const fixed = t.included && !build.chosenTrade.includes(t.id);
    const on = t.picked || fixed;
    const free = on ? t.included : !wouldCost(t);
    return (
      <button
        key={t.id}
        type="button"
        role="checkbox"
        aria-checked={on}
        aria-disabled={fixed || busy || undefined}
        className={cx(s.tile, on && s.tileOn, fixed && s.tileFixed)}
        onClick={() => (fixed ? undefined : toggle(t.id))}
        data-tools-tile={t.id}
        data-tools-tile-state={fixed ? "included" : t.picked ? (t.included ? "picked-included" : "picked") : "off"}
      >
        <span className={s.box} aria-hidden>
          {on ? <Tick /> : null}
        </span>
        <span className={s.tileText}>
          <span className={s.tileName}>
            {t.label}
            {t.id === adTool ? <span className={s.came}>{SPOTLIGHT_TAG}</span> : null}
          </span>
          <span className={s.tileNote}>{t.note}</span>
        </span>
        <span className={cx(s.tilePrice, free && s.tileFree)}>{free ? (on ? "Included" : `Free on ${size.name}`) : <><Price cents={t.cents} />/mo</>}</span>
      </button>
    );
  };

  const totalYear = build.cents * YEAR_MONTHS;
  return (
    <div className={cx(s.b, tone === "ink" && s.ink)} data-tools-builder="" data-plan={build.slug} data-picks={build.picks.join(",")} data-monthly-cents={build.cents}>
      {onTerm ? (
        <div className={s.termRow}>
          <PlanTermSwitch value={term} onChange={onTerm} tag="2 months free" tone={tone} />
        </div>
      ) : null}

      <p className={s.step} id={`${groupId}-sizes`}>
        <b>1</b> Pick your plan
      </p>
      <div className={s.sizes} role="radiogroup" aria-labelledby={`${groupId}-sizes`}>
        {catalog.plans.map((p) => {
          const on = p.id === plan;
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={on}
              className={cx(s.size, on && s.sizeOn)}
              onClick={() => !busy && onPlan(p.id)}
              data-tools-size={p.id}
            >
              {p.id === "professional" ? <span className={s.sizeTag}>Most picked</span> : null}
              <span className={s.sizeHead}>
                <span className={s.radio} aria-hidden />
                <span className={s.sizeName}>{p.name}</span>
              </span>
              <PlanPrice term={term} monthlyCents={p.cents} yearlyCents={p.cents * YEAR_MONTHS} figureClassName={s.sizePrice} />
              <span className={s.sizeWho}>{sizeWho(p)}</span>
              <span className={s.sizeLines}>
                {catalogLines(catalog, p.id).map((l) => (
                  <span key={l} className={s.line}>
                    <Tick />
                    <PricedText text={l} />
                  </span>
                ))}
              </span>
            </button>
          );
        })}
      </div>
      {/* On a phone the four sizes are small buttons: the chosen one's lines are said once, under them. */}
      <div className={s.pickedLines} data-tools-size-lines="">
        <span className={s.pickedLinesH}>{`In ${size.name}`}</span>
        {build.lines.map((l) => (
          <span key={l} className={s.line}>
            <Tick />
            {l}
          </span>
        ))}
      </div>

      <div className={s.body}>
        <div className={s.toolsCol}>
          <p className={s.step}>
            <b>2</b> {everything ? "Every tool is included" : noTrial ? "Add the tools you want" : "Add the tools you want to try"}
          </p>
          <p className={s.stepSub}>
            {everything
              ? `${size.name} opens all of them. Nothing to tick.`
              : noTrial
                ? "The first tool you tick is your main tool, billed with the plan from today. Every other tool you tick is free for 7 days, then on your bill unless you remove it."
                : `The first tool you tick is your main tool, billed with the plan after your ${trialDays} free days. Every other tool you tick is free to test until then and is never billed.`}
          </p>
          <div className={s.panel}>
            <p className={s.groupH}>Estimators and project tools</p>
            <div className={s.tiles}>{shownTrades.map(tile)}</div>
            {hidden > 0 ? (
              <button type="button" className={s.more} onClick={() => setAllTrades(true)} data-tools-more="">
                {`Show the other ${hidden} tools`}
              </button>
            ) : null}
            {roofReportOnly && shownTrades.some((t) => t.id === "roof") ? (
              <a className={s.reportOnly} href={roofReportOnly.href} target={roofReportOnly.newTab ? "_blank" : undefined} rel={roofReportOnly.newTab ? "noopener" : undefined} data-tools-report-only="">
                <span>
                  <b>Only need an instant roof report?</b> Buy one without a plan{roofReportOnly.priceCents ? <>, from <Price cents={roofReportOnly.priceCents} /></> : ""}.
                </span>
                <i>See the sample →</i>
              </a>
            ) : null}
            <p className={s.groupH}>Office tools</p>
            <div className={s.tiles}>{office.map(tile)}</div>
          </div>
        </div>

        <div className={s.sumCol}>
          <p className={s.step}>
            <b>3</b> Your plan
          </p>
          <div className={cx(s.panel, s.sum)} data-tools-summary="">
            <ul className={s.rows}>
              <li className={s.row}>
                <span>{size.name}</span>
                <span>
                  <Price cents={size.cents} />/mo
                </span>
              </li>
              {build.picks.map((id) => {
                const t = build.tools.find((x) => x.id === id)!;
                const isMain = id === build.main;
                // A ticked tool the size doesn't hold, other than the main tool: a free try, never on this bill.
                const isTry = !isMain && build.tries.some((x) => x.id === id);
                // The main tool that needs the company's number first (Text messaging): billed later, not on this bill.
                const isLater = build.later.some((x) => x.id === id);
                return (
                  <li key={id} className={s.row} data-tools-sum-row={id} data-tools-sum-kind={isLater ? "later" : isMain ? "main" : isTry ? "try" : "included"}>
                    <span className={s.rowLabel}>
                      {`+ ${t.label}`}
                      {isMain && build.picks.length > 1 ? <span className={s.mainTag}>Main tool</span> : null}
                      {isTry ? (
                        <button type="button" className={s.makeMain} onClick={() => !busy && onPicks([id, ...build.picks.filter((x) => x !== id)])} aria-label={`Make ${t.label} your main tool`} data-tools-make-main={id}>
                          Make main
                        </button>
                      ) : null}
                    </span>
                    <span className={t.included || isTry || isLater ? s.rowFree : undefined}>{t.included ? "Included" : isTry ? (noTrial ? "7 days free" : "Free to try") : isLater ? "Billed later" : <><Price cents={t.cents} />/mo</>}</span>
                  </li>
                );
              })}
              {!build.picks.length && !everything ? <li className={cx(s.row, s.rowNone)}>No tools ticked. You can try any of them later.</li> : null}
            </ul>
            <div className={s.total} data-tools-total={year ? totalYear : build.cents}>
              <span>{noTrial ? (year ? "Each year" : "Each month") : `After your ${trialDays} free days`}</span>
              <b>{year ? <><Price cents={totalYear} />/yr</> : <><Price cents={build.cents} />/mo</>}</b>
            </div>
            {year ? <p className={s.fine}>A year is 10 months: 2 months free.</p> : null}
            {/* Text messaging as the main tool (owner, 2026-11-22): never billed before it can send. */}
            {build.later.map((t) => (
              <p key={t.id} className={s.later} data-tools-later={t.id}>
                <b>{t.label} isn’t on your first bill.</b> Texts need your number approved by the carriers (3–5 days). Its 7 free days start that day; then <Price cents={t.cents} />/mo.
              </p>
            ))}
            {below ? below(build) : null}
            {noTrial ? (
              /* No free days (a company that has had a plan — it comes back, or leaves the complimentary plan again):
                 the bill starts today, and the box says so instead of "Free for 0 days". */
              <ul className={s.trial} data-tools-trial="none">
                <li>
                  <Tick />
                  <span>
                    <b>Billed from today.</b> {year ? <><Price cents={totalYear} /> now for the year.</> : <><Price cents={build.cents} /> now, then each month.</>}
                  </span>
                </li>
                <li>
                  <Tick />
                  <span>
                    {build.tries.length
                      ? `${build.tries.length === 1 ? "The other tool you ticked is" : "The other tools you ticked are"} free for 7 days, then on your bill unless you remove ${build.tries.length === 1 ? "it" : "them"}.`
                      : "Add a tool, remove one or change your plan any time, from Subscription in the app."}
                  </span>
                </li>
                <li>
                  <Tick />
                  <span>Cancel any time.</span>
                </li>
              </ul>
            ) : (
            <ul className={s.trial} data-tools-trial="">
              <li>
                <Tick />
                <span>
                  <b>{`Free for ${trialDays} days.`}</b> Nothing to pay today.
                </span>
              </li>
              <li>
                <Tick />
                <span>{`When the trial ends you pay only for your plan${build.billed.length ? " and your main tool" : ""}.${everything ? "" : " Every other tool you try is free and closes by itself then. It’s never billed."}`}</span>
              </li>
              <li>
                <Tick />
                <span>Want another tool after your trial? Add it from Subscription: 7 days free, then its price. Cancel any time.</span>
              </li>
            </ul>
            )}
            {build.better ? (
              <div className={s.better} data-tools-better={build.better.plan}>
                <p>
                  <b>{build.better.words.lead}</b> {build.better.words.rest}
                </p>
                <button type="button" className={s.betterBtn} onClick={() => !busy && onPlan(build.better!.plan)} data-tools-better-go="">
                  {`Switch to ${build.better.name}`}
                </button>
              </div>
            ) : null}
            <div className={s.act}>{action(build)}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * THE BUILDER FOR A VISITOR — the landing's pricing section and /pricing. It opens on Professional with the ad's tool
 * ticked (a Deck Studio ad: Professional + Deck Studio; no ad: nothing ticked), and its start button is the register
 * link carrying the size, the tools ticked and the term: the sign-up's own builder opens on exactly that.
 */
export function VisitorToolsBuilder({
  catalog,
  adTool = null,
  registerHref,
  narrow = false,
  tone = "paper",
  reportFromCents = null,
}: {
  catalog: Catalog;
  /** 999: the instant roof report's single price in force, cents (the server's, Admin → Instant roof reports). */
  reportFromCents?: number | null;
  adTool?: ToolId | null;
  /** The register link with the visit's trade, campaign and ad key already on it. */
  registerHref: string;
  narrow?: boolean;
  tone?: "paper" | "ink";
}) {
  const { days } = useTrialOffer();
  const [plan, setPlan] = React.useState<ToolPlanId>(TOOLS_DEFAULT_PLAN);
  const [picks, setPicks] = React.useState<ToolId[]>(adTool ? [adTool] : []);
  const [term, setTerm] = React.useState<BillingTerm>("MONTH");
  const adLabel = adTool ? (catalog.tools.find((t) => t.id === adTool)?.label ?? null) : null;
  return (
    <>
      {adLabel ? (
        <p className={cx(s.adLine, tone === "ink" && s.adLineInk)} data-tools-banner="" data-plan-spotlight={adTool ?? undefined}>
          <b>{adLabel}</b>
          {`You came for ${adLabel}, so it's ticked for you as your main tool. Tick anything else to try it free in your trial. It's never billed.`}
        </p>
      ) : null}
      <ToolsBuilder
        catalog={catalog}
        plan={plan}
        picks={picks}
        onPlan={setPlan}
        onPicks={setPicks}
        term={term}
        onTerm={setTerm}
        trialDays={days}
        adTool={adTool}
        narrow={narrow}
        tone={tone}
        roofReportOnly={{ href: REPORT_SHOP_PATH, priceCents: reportFromCents ?? undefined }}
        action={(build) => (
          <a
            href={withBillingTerm(withPlanQuery(registerHref, build.slug, build.picks), term)}
            className={s.go}
            data-cta="pricing"
            data-cta-button={`plan-${build.slug}`}
            data-tools-start=""
            onClick={() => rememberToolsPick(build.plan, build.picks, adTool)}
          >
            {`Start ${days}-day free trial`}
          </a>
        )}
      />
    </>
  );
}

/** A size's own lines (the extra-person price last), as its card lists them. */
function catalogLines(catalog: Catalog, plan: ToolPlanId): string[] {
  return toolsBuild(plan, [], catalog).lines;
}

/** THE PICK A VISITOR STARTED WITH, kept for the sign-up (owner, 2026-11-12): written when the builder's start button
 *  is pressed (and as the sign-up's own builder changes), read once by the sign-up when its link carries no `?tools=`
 *  (a Google round trip, the emailed code's button in a new tab). Two hours, this browser only, and only for a visit
 *  under the same ad it was built under — a later visit from another ad opens on that ad's tool, not on an old pick.
 *  Storage that throws is simply no memory. */
const PICK_KEY = "jf.toolsPick";
const PICK_MS = 2 * 60 * 60 * 1000;

export function rememberToolsPick(plan: ToolPlanId, picks: readonly ToolId[], adTool: ToolId | null = null): void {
  try {
    window.localStorage.setItem(PICK_KEY, JSON.stringify({ plan, picks, ad: adTool, at: Date.now() }));
  } catch {
    /* no storage: no memory */
  }
}

export function recalledToolsPick(adTool: ToolId | null = null): { plan: string; picks: string[] } | null {
  try {
    const raw = window.localStorage.getItem(PICK_KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as { plan?: unknown; picks?: unknown; ad?: unknown; at?: unknown };
    if (typeof r.at !== "number" || Date.now() - r.at > PICK_MS || typeof r.plan !== "string" || !Array.isArray(r.picks)) return null;
    if ((r.ad ?? null) !== adTool) return null;
    return { plan: r.plan, picks: r.picks.filter((x): x is string => typeof x === "string") };
  } catch {
    return null;
  }
}
