"use client";

// /roof-report — THE ROOF REPORT, SOLD ON ITS OWN (owner, 2026-11-19: "where the people going to order the report or
// buy it. We should show them a sample how they will see the report. And make it smart presentable wow. With tariffs
// per bundle"). One page, one job: a roofer sees the report they would get, picks a pack, pays by card and lands on
// their own page (/roof-report/my/<token>) — no account, no plan, no trial (lib/roofReportShop/shared says why).
//
// IN THE LANDING'S OWN DESIGN (owner, 2026-11-19, of the page before this one: "use our original landing page JobFlex
// design"): the `jf-lp` root and its tokens, the landing's bar and mark, the black hero on the ridge photograph with
// the turn in sky, white sections with blue eyebrows, plates in a 2px ink frame on a hard offset, the blue primary.
//
// THE SAMPLE IS THE PRODUCT. The seven pages shown are pictures of a real PDF made by the report's own code for a
// house we drew (lib/roofReportShop/shared REPORT_SAMPLE) — nobody's home, nobody's aerial photo. The page says so.
//
// Every price is the server's: the packs on sale at the prices set in Admin → Instant roof reports (`packs`,
// lib/roofReportShop/prices) — the same place Stripe's amount is read from (lib/roofReportShop/checkout).
//
// "INSTANT" (owner, 2026-11-20: "say it everywhere, instant"): the product is named the instant roof report wherever
// it is offered. The page still says how long it takes — about a minute — so the word is not a promise it breaks.

import * as React from "react";
import Link from "next/link";
import { buyReportPack, sendMyReportLink } from "@/actions/roofReportShop";
import { Logo } from "@/components/v3/landing-e/logo";
import { CookieSettingsLink, DoNotSellLink } from "@/components/consent/cookie-settings-link";
import { REPORT_SAMPLE, REPORT_SHOP_PATH, fromCents, packById, type ReportPack } from "@/lib/roofReportShop/shared";
import "@/components/v3/landing-e/landing-e.css";
import { PackPicker, firstPick } from "./pack-picker";
import { Price } from "@/components/price/price";
import s from "./roof-report-shop.module.css";

const TROUBLE = "Something went wrong on our side. Try again in a minute.";
/** The plans, opened for a roofer (the Roof estimator ticked or marked). A plain link: it carries a query. */
export const PLANS_FOR_ROOFERS = "/pricing?tool=roof";

const INSIDE: ReadonlyArray<{ title: string; note: string }> = [
  { title: "Aerial photos", note: "The whole roof, the property round it, and four close-ups to look for wear before you drive out." },
  { title: "Every measurement, page one", note: "Area, squares, pitch, facets and storeys from EagleView, and the feet of eave, rake, ridge, hip and valley, all on the cover." },
  { title: "The roof's parts, pinned", note: "A pin on the ridge, an eave, a hip, a valley and a face, each where the roof's 3D data shows it. No lines drawn." },
  { title: "The roof's lines", note: "Feet of eave, rake, ridge, hip and valley, and what each is used for. Estimated on the generous side." },
  { title: "Three ways to roof it", note: "30-year shingle, Presidential and standing-seam metal, each with its material cost for this roof." },
  { title: "Material list with cost", note: "Shingles, underlayment, flashing, vents and nails: every line at a typical price in the job's state." },
];

const FAQ: ReadonlyArray<{ q: string; a: string }> = [
  { q: "How instant is it?", a: "You type the address and wait about a minute while the roof is measured from the air. Then both PDFs are ready to open. Nothing is ordered by hand and nobody calls you back." },
  { q: "Do I need a JobFlex account?", a: "No. You pay by card and get a private page with its own link, sent to your email too. That link is the key to your reports, so keep the email. There is no password and no subscription." },
  { q: "What if the roof can't be measured?", a: "Then the report is not used. You can try the same address once more for free. If it still can't be measured, nothing is taken and you go on to the next address." },
  { q: "Which addresses work?", a: "Houses and small buildings in the United States. Most roofs come back in about a minute. A new build that is not on the aerial imagery yet may not be found." },
  { q: "How exact are the numbers?", a: "The area and the pitch are an aerial measurement of the roof. The lengths of ridges, hips and valleys are estimated from the roof's outline, shape and number of faces, a little on the generous side, and are marked so in the report. Confirm on site before you order." },
  { q: "Where do the material prices come from?", a: "They are typical supplier prices for the job's state, before sales tax. They show what the materials will cost roughly. Your supplier's quote is what you buy at." },
  { q: "Can I put my company on the report?", a: "Yes. The company name and phone you give are printed on every report as “Prepared by”. Each report comes in two copies: yours with the material cost, and one for the homeowner without it." },
  { q: "Do the reports expire?", a: "No. A pack stays on your page until you use it, one address at a time." },
  { q: "Is this the sample of a real house?", a: "The sample's house is drawn by us so that nobody's home is published. The pages are made by the same code as every report. Yours shows the aerial photo of the roof you typed." },
];

export interface RoofReportPageProps {
  /** The packs on sale now, at the prices in force (lib/roofReportShop/prices). */
  packs: ReportPack[];
  /** Card payments are on (lib/roofReportShop/checkout reportShopOpen). */
  open: boolean;
  /** Back from Stripe's page without paying. */
  cancelled: boolean;
}

export function RoofReportPage({ packs, open, cancelled }: RoofReportPageProps) {
  const [pack, setPack] = React.useState<ReportPack["id"]>(() => firstPick(packs));
  const from = <Price cents={fromCents(packs)} />;
  const bundles = packs.length > 1;
  const toBuy = (e: React.MouseEvent, pick?: ReportPack["id"]) => {
    e.preventDefault();
    if (pick) setPack(pick);
    document.getElementById("buy")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="jf-lp min-h-full bg-white" data-roof-report-shop="">
      <header className="lp-nav relative z-50 lg:sticky lg:top-0">
        <div className="mx-auto flex h-[64px] max-w-[86rem] items-center justify-between px-5 sm:px-6 lg:h-[80px]">
          <Link href="/" aria-label="JobFlex home" className={s.brand}>
            <Logo className="lp-brand--lg" />
          </Link>
          <div className="flex shrink-0 items-center gap-1 lg:gap-6">
            <a href="#sample" className={`inline-flex min-h-[44px] items-center whitespace-nowrap px-2 text-[14.5px] font-medium lg:text-[15px] ${s.navSample}`}>
              See the sample
            </a>
            <a href="#buy" onClick={(e) => toBuy(e)} className={`lp-btn-dark ${s.navCta}`} data-report-nav-cta="">
              Get a report
            </a>
          </div>
        </div>
      </header>

      <main>
        <section id="hero" className="lp-hero px-5 sm:px-6">
          <div className="lp-bg lp-bg--ridge" aria-hidden />
          <div className={`relative z-[1] mx-auto lp-wrap ${s.heroIn}`}>
            <div className={s.pitch}>
              <p className="lp-eyebrow text-lp-sky">Instant roof report · no subscription</p>
              <h1 className={s.h1}>
                An instant roof report for any address. <span className="text-lp-sky">From {from}</span>
              </h1>
              <p className={s.sub}>
                Type an address. In about a minute you have the roof&rsquo;s area, squares and pitch, its lines, aerial photos, and a material list with its cost in your state. <b>Pay per report.</b> No sign-up.
              </p>
              <ul className={s.facts}>
                <li>
                  <b>{from}</b>
                  <span>{bundles ? "one report, less in a pack" : "one report, paid once"}</span>
                </li>
                <li>
                  <b>About 1 min</b>
                  <span>from the address to the PDF</span>
                </li>
                <li>
                  <b>$0</b>
                  <span>if the roof can&rsquo;t be measured</span>
                </li>
              </ul>
              <div className={s.heroActs}>
                <a href="#buy" onClick={(e) => toBuy(e)} className={`lp-btn-lime ${s.heroBtn}`} data-report-hero-cta="">
                  Get an instant report
                  <span aria-hidden>→</span>
                </a>
                <a href="#sample" className={s.heroLink}>
                  See the sample report
                </a>
              </div>
            </div>
            <a href="#sample" className={s.cover} aria-label="See the sample report">
              <span className={s.coverStamp} aria-hidden>
                Sample
              </span>
              {/* eslint-disable-next-line @next/next/no-img-element -- a fixed picture of the sample report's cover, sized by its own attributes */}
              <img src={REPORT_SAMPLE.thumb(1)} alt="The cover of a JobFlex instant roof report: the roof's aerial photo, its area, squares and main pitch" width={560} height={725} decoding="async" fetchPriority="high" />
            </a>
          </div>
        </section>

        <section id="sample" className={`px-5 sm:px-6 ${s.anchor}`}>
          <div className={`mx-auto lp-wrap ${s.band}`}>
            <p className="lp-eyebrow text-lp-blue">The sample</p>
            <h2 className={s.h2}>See the report before you buy it</h2>
            <p className={s.lead}>Seven pages, made by the report&rsquo;s own code for a sample house we drew. Yours shows the aerial photo of the roof you type.</p>
            <SampleViewer />
          </div>
        </section>

        <section className={`px-5 sm:px-6 ${s.tint}`}>
          <div className={`mx-auto lp-wrap ${s.band}`}>
            <p className="lp-eyebrow text-lp-blue">In every report</p>
            <h2 className={s.h2}>What a roofer needs before the first visit</h2>
            <ul className={s.cards}>
              {INSIDE.map((row, i) => (
                <li key={row.title} className={s.card}>
                  <span className={s.num}>{String(i + 1).padStart(2, "0")}</span>
                  <h3>{row.title}</h3>
                  <p>{row.note}</p>
                </li>
              ))}
            </ul>
            <p className={s.net}>
              <b>Two copies of every report.</b> Yours carries the material cost. The homeowner&rsquo;s copy shows the roof and the three ways to roof it, without your costs. Your company name is on both.
            </p>
          </div>
        </section>

        <section id="buy" className={`px-5 sm:px-6 ${s.anchor}`}>
          <div className={`mx-auto lp-wrap ${s.band}`}>
            <p className="lp-eyebrow text-lp-blue">Prices</p>
            <h2 className={s.h2}>{bundles ? "Pay per report. A pack costs less." : "Pay per report."}</h2>
            <p className={s.lead}>Reports don&rsquo;t expire. Use them one address at a time, whenever a roof comes up.</p>
            {cancelled ? (
              <p className={s.notice} role="status" data-report-cancelled="">
                The payment page was closed and nothing was charged. Your pack is still here when you are ready.
              </p>
            ) : null}
            <BuyForm packs={packs} open={open} pack={pack} onPack={setPack} />
            <p className={s.net}>
              <b>A report is used only when it comes out.</b> If a roof can&rsquo;t be measured, try the address once more for free. If it still can&rsquo;t, nothing is taken and you go on to the next address.
            </p>
          </div>
        </section>

        <section className={`px-5 sm:px-6 ${s.tint}`}>
          <div className={`mx-auto lp-wrap ${s.band}`}>
            <p className="lp-eyebrow text-lp-blue">How it works</p>
            <h2 className={s.h2}>From the address to the PDF</h2>
            <div className={s.how}>
              <ol className={s.steps}>
                <li>
                  <b>Pick a pack and pay by card</b>
                  <span>No account. Your private page opens right after, and its link is sent to your email.</span>
                </li>
                <li>
                  <b>Type the address</b>
                  <span>Street, city, state and ZIP. The roof is measured from the air while you wait, in about a minute.</span>
                </li>
                <li>
                  <b>Download the report</b>
                  <span>Two PDFs: your copy with the material cost, and the homeowner&rsquo;s copy without it.</span>
                </li>
              </ol>
              <LinkForm />
            </div>
          </div>
        </section>

        <section className="px-5 sm:px-6">
          <div className={`mx-auto lp-wrap ${s.band}`}>
            <div className={s.more}>
              <div className={s.moreText}>
                <p className="lp-eyebrow text-lp-blue">The same roof, taken further</p>
                <h2 className={s.h2}>Need the estimate and the signed proposal too?</h2>
                <p className={s.lead}>
                  The Roof estimator in JobFlex turns the measured roof into a priced proposal your client accepts online. The report is part of it, with your logo and your colours on every page.
                </p>
                <a href={PLANS_FOR_ROOFERS} className={s.moreLink} data-report-upsell="">
                  See JobFlex plans
                  <span aria-hidden>→</span>
                </a>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element -- a fixed picture of the sample report's material page */}
              <img className={s.morePic} src={REPORT_SAMPLE.thumb(7)} alt="The material list page of a roof report, every line with its cost" width={560} height={725} loading="lazy" decoding="async" />
            </div>
          </div>
        </section>

        <section className={`px-5 sm:px-6 ${s.tint}`}>
          <div className={`mx-auto lp-wrap ${s.band}`}>
            <p className="lp-eyebrow text-lp-blue">Questions</p>
            <h2 className={s.h2}>Asked before buying</h2>
            <div className={s.faq}>
              {FAQ.map((row) => (
                <details key={row.q} className={s.qa}>
                  <summary>{row.q}</summary>
                  <p>{row.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="relative overflow-hidden bg-lp-base px-5 text-white sm:px-6">
          <div className={`relative z-[1] mx-auto flex max-w-[86rem] flex-col items-center text-center ${s.final}`}>
            <p className="lp-eyebrow text-lp-sky">Instant roof report</p>
            <p className={s.finalLine}>Any roof you are asked to bid.</p>
            <p className={`${s.finalLine} text-lp-sky`}>Measured before you leave the office.</p>
            <a href="#buy" onClick={(e) => toBuy(e)} className={`lp-btn-lime ${s.finalBtn}`} data-report-final-cta="">
              Get an instant report · from {from}
              <span aria-hidden>→</span>
            </a>
          </div>
          <ShopFooter />
        </section>
      </main>
    </div>
  );
}

/** The landing's last strip: the mark, the pages that exist, and what the report is and is not. */
export function ShopFooter() {
  return (
    <footer className="relative z-[1] border-t border-white/[0.07]">
      <div className={`mx-auto lp-wrap ${s.foot}`}>
        <div className={s.footRow}>
          <Logo dark />
          <nav aria-label="Footer" className={s.footNav}>
            <a href={REPORT_SHOP_PATH}>Instant roof report</a>
            <Link href="/pricing">JobFlex plans</Link>
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
            <CookieSettingsLink />
            <DoNotSellLink />
          </nav>
        </div>
        <p className={s.fine}>
          An instant roof report is made from aerial imagery. Its figures are estimates: confirm on site before ordering materials. Material prices are typical supplier prices before sales tax, not a quote. The sample report shows a house we drew.
        </p>
      </div>
    </footer>
  );
}

/** The seven pages of the sample, one at a time: the list picks a page, the arrows turn it. */
function SampleViewer() {
  const pages = REPORT_SAMPLE.pages;
  const [at, setAt] = React.useState(0);
  const page = pages[at];
  const turn = (by: number) => setAt((i) => (i + by + pages.length) % pages.length);
  return (
    <div className={s.viewer} data-report-sample="">
      <div className={s.tabs} role="tablist" aria-label="Pages of the sample report">
        {pages.map((p, i) => (
          <button key={p.n} type="button" role="tab" aria-selected={i === at} className={`${s.tab} ${i === at ? s.tabOn : ""}`} onClick={() => setAt(i)} data-report-sample-tab={p.n}>
            <i aria-hidden>{p.n}</i>
            <span>
              <b>{p.name}</b>
              <small>{p.note}</small>
            </span>
          </button>
        ))}
        <a className={s.pdf} href={REPORT_SAMPLE.pdf} target="_blank" rel="noopener" data-report-sample-pdf="">
          Open the sample as a PDF
          <span aria-hidden>↗</span>
        </a>
      </div>
      <div className={s.stage} role="tabpanel" aria-label={`Page ${page.n}: ${page.name}`}>
        <div className={s.stageBar}>
          <span>
            Sample report · page {page.n} of {pages.length}
          </span>
          <span className={s.turns}>
            <button type="button" onClick={() => turn(-1)} aria-label="Previous page">
              ←
            </button>
            <button type="button" onClick={() => turn(1)} aria-label="Next page" data-report-sample-next="">
              →
            </button>
          </span>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element -- a fixed picture of one page of the sample PDF, sized by its own attributes */}
        <img key={page.n} src={REPORT_SAMPLE.page(page.n)} alt={`Sample roof report, page ${page.n}: ${page.name}. ${page.note}.`} width={REPORT_SAMPLE.width} height={REPORT_SAMPLE.height} loading="lazy" decoding="async" />
        <p className={s.stageNote}>{page.note}</p>
      </div>
    </div>
  );
}

/** The packs and the three things asked of a buyer: where the reports go, and whose name they carry. */
function BuyForm({ packs, open, pack, onPack }: { packs: ReportPack[]; open: boolean; pack: ReportPack["id"]; onPack: (id: ReportPack["id"]) => void }) {
  const [email, setEmail] = React.useState("");
  const [company, setCompany] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const chosen = packById(pack, packs) ?? packs[0];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !open) return;
    setBusy(true);
    setError(null);
    try {
      const r = await buyReportPack({ packId: pack, email, company, phone });
      if (r.ok) {
        window.location.assign(r.url);
        return; // stay busy: the browser is leaving for Stripe's page
      }
      setError(r.error);
    } catch {
      setError(TROUBLE);
    }
    setBusy(false);
  };

  return (
    <form className={s.buy} onSubmit={submit} noValidate data-report-buy="">
      <PackPicker packs={packs} value={pack} onChange={onPack} disabled={busy} />
      <div className={s.form}>
        <h3 className={s.formTitle}>Where do the reports go?</h3>
        <p className={s.formSub}>The link to your page is sent to this email. The company is printed on each report as “Prepared by”.</p>
        <div className={s.fields}>
          <label className={s.field}>
            <span className={s.label}>Email</span>
            <input className={s.input} type="email" name="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@yourcompany.com" data-report-email="" />
          </label>
          <label className={s.field}>
            <span className={s.label}>Company name</span>
            <input className={s.input} type="text" name="organization" autoComplete="organization" required maxLength={80} value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Summit Ridge Roofing" data-report-company="" />
          </label>
          <label className={s.field}>
            <span className={s.label}>
              Phone <i>optional</i>
            </span>
            <input className={s.input} type="tel" name="tel" autoComplete="tel" inputMode="tel" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(509) 555-0142" data-report-phone="" />
          </label>
        </div>
        {error ? (
          <p className={s.err} role="alert" data-report-error="">
            {error}
          </p>
        ) : null}
        {open ? (
          <button type="submit" className={s.go} disabled={busy} data-report-pay="">
            {busy ? "Opening the payment page…" : <span>Pay <Price cents={chosen.cents} /> by card</span>}
            {busy ? null : <span aria-hidden>→</span>}
          </button>
        ) : (
          <p className={s.err} role="status" data-report-closed="">
            Card payments are being switched on. Please check back shortly.
          </p>
        )}
        <p className={s.small}>
          {chosen.reports === 1 ? "One report" : `${chosen.reports} reports`} for <Price cents={chosen.cents} />, paid once. Card payment by Stripe. Your page opens right after, ready for the first address.
        </p>
      </div>
    </form>
  );
}

/** "Lost your link?" — the same answer whether or not the email holds any reports. */
export function LinkForm() {
  const [email, setEmail] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [said, setSaid] = React.useState<{ ok: boolean; text: string } | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setSaid(null);
    try {
      const r = await sendMyReportLink({ email });
      setSaid(r.ok ? { ok: true, text: "If that email holds reports, the link is on its way. Check your inbox in a minute." } : { ok: false, text: r.error });
    } catch {
      setSaid({ ok: false, text: TROUBLE });
    }
    setBusy(false);
  };
  return (
    <form className={s.link} onSubmit={submit} noValidate data-report-link-form="">
      <h3 className={s.formTitle}>Already bought reports?</h3>
      <p className={s.formSub}>Type the email you paid with and we send the link to your page again.</p>
      <label className={s.field}>
        <span className={s.label}>Email</span>
        <input className={s.input} type="email" name="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@yourcompany.com" />
      </label>
      <button type="submit" className={s.ghost} disabled={busy}>
        {busy ? "Sending…" : "Send me my link"}
      </button>
      {said ? (
        <p className={said.ok ? s.said : s.err} role="status">
          {said.text}
        </p>
      ) : null}
    </form>
  );
}
