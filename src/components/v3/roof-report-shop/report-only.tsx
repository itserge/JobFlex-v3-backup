// "BUY ONLY A REPORT", SAID WHERE THE PLANS ARE SOLD (owner, 2026-11-19: "make it live on a landing page and in the
// pricing on a landing page and in the build my plan as well, show it that they can buy only report"; 2026-11-20:
// "at the main landing page … show somewhere on top instant roof report … so when people go to JobFlex on the main
// landing page, they can see that they can do the instant roof report. And also say it everywhere, instant"). A roofer
// who wants one roof measured should not have to read a price list to find out a report is a few dollars with no plan:
//   · RoofReportTopBar — one line across the very top of the MAIN landing, above the bar: the first thing on the page;
//   · RoofReportBand — a strip on the landing, under the estimators;
//   · RoofReportPlate — a plate under the plans, in the landing's pricing section and on /pricing (the Deck Studio
//     add-on's plate, pricing-d/deck-addon-plate, is its model);
//   · the line inside "Build your plan" is the builder's own (tools-plan/tools-builder roofReportOnly).
// All lead to /roof-report, where the sample and the packs are. Every price is the server's — the packs on sale at
// the prices set in Admin → Instant roof reports (lib/roofReportShop/prices), handed in as `packs`. No hooks: these
// render on the server.

import { Price } from "@/components/price/price";
import { REPORT_SAMPLE, REPORT_SHOP_PATH, fromCents, packsLine, type ReportPack } from "@/lib/roofReportShop/shared";
import s from "./report-only.module.css";

const WHAT = [
  ["Measured from the air", "the roof's area, squares, pitch and lines"],
  ["Aerial photos", "the house pinned, close-ups, and the roof's ridge, eave, hip and valley pinned where they are"],
  ["Material list with its cost", "30-year, Presidential or metal, priced for the job's state"],
] as const;

/**
 * THE TOP OF THE MAIN LANDING: one line, the whole of it a link. Above the bar, so it is read before anything else and
 * the bar and the first screen below it are exactly as they were (the hero sizes its picture from where it starts —
 * hero.tsx FIT_SCRIPT — so the first screen still ends on its button). The general landing only: a trade's ad landing
 * keeps its first screen for what the ad promised.
 */
export function RoofReportTopBar({ packs }: { packs: readonly ReportPack[] }) {
  return (
    <a href={REPORT_SHOP_PATH} className={s.top} data-roof-report-top="" data-cta="roof-report" data-cta-button="roof-report-top">
      <span className={s.topNew}>New</span>
      <span className={s.topWords}>
        <b>Instant roof report</b>
        <span className={s.topMore}> for any address: measured from the air in about a minute, no subscription.</span>
        <span className={s.topFrom}> From <Price cents={fromCents(packs)} /></span>
      </span>
      <span className={s.topGo}>
        <span className={s.topMore}>See a sample </span>→
      </span>
    </a>
  );
}

/** The landing's strip: the report's cover, one sentence, the price, and the way to the sample. */
export function RoofReportBand({ packs }: { packs: readonly ReportPack[] }) {
  const more = packsLine(packs);
  return (
    <section className={`px-5 sm:px-6 ${s.band}`} aria-label="Instant roof report without a plan" data-roof-report-band="">
      <div className={`mx-auto lp-wrap ${s.bandIn}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a fixed picture of the sample report's cover, sized by its own attributes */}
        <img className={s.bandPic} src={REPORT_SAMPLE.thumb(1)} alt="" width={560} height={725} loading="lazy" decoding="async" />
        <div className={s.bandHead}>
          <p className="lp-eyebrow text-lp-blue">Instant roof report · no plan needed</p>
          <h2 className={s.bandH}>Only need an instant roof report?</h2>
        </div>
        <p className={s.bandP}>
          Type an address and in about a minute you have the roof&rsquo;s area, squares, pitch and lines, aerial photos, and the material list with its cost. <b><Price cents={fromCents(packs)} /> a report</b>
          {more ? `, ${more}` : ""}. No subscription, no sign-up.
        </p>
        <a href={REPORT_SHOP_PATH} className={s.bandGo} data-cta="roof-report" data-cta-button="roof-report-band">
          See a sample report
          <span aria-hidden>→</span>
        </a>
      </div>
    </section>
  );
}

/** Under the plans: the report as a thing to buy on its own, beside what a plan costs. */
export function RoofReportPlate({ packs, cta = "pricing-roof-report" }: { packs: readonly ReportPack[]; cta?: string }) {
  const more = packsLine(packs);
  return (
    <div className={`pr-deck p-6 sm:p-8 ${s.plate}`} data-roof-report-plate="">
      <div className="grid grid-cols-1 gap-7 lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-10">
        <div>
          <p className="lp-eyebrow text-lp-blue">No plan needed · Instant roof report</p>
          <h3 className="mt-4 text-[clamp(22px,2.4vw,32px)] font-bold leading-[1.15] tracking-[-0.02em] text-[#0a0a0a]">Only need an instant roof report? Buy one without a subscription.</h3>
          <ul className="pr-deck-list">
            {WHAT.map(([k, v]) => (
              <li key={k}>
                <svg className="pr-deck-ic" viewBox="0 0 24 24" aria-hidden>
                  <path d="M4 12.5l5 5L20 6.5" />
                </svg>
                <span>
                  <b>{k}</b> — {v}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-col justify-between gap-6 border-slate-900/10 lg:border-l lg:pl-10">
          <div>
            <p className="lp-pw-price text-[#0a0a0a]">
              <Price cents={fromCents(packs)} />
              <i>/report</i>
            </p>
            <p className="pr-desc mt-3">
              {more ? `${more}. ` : ""}Ready in about a minute. Paid once by card, no sign-up. A roof that can&rsquo;t be measured costs nothing. On a JobFlex plan with the Roof estimator, the report is included.
            </p>
          </div>
          <a href={REPORT_SHOP_PATH} className="lp-pw-go" data-cta={cta} data-cta-button="roof-report-plate">
            See a sample report
          </a>
        </div>
      </div>
    </div>
  );
}
