"use client";

// A BUYER'S OWN PAGE — /roof-report/my/<token> (2026-11-19). Opened by its link alone: no account, no password
// (lib/roofReportShop/shared says why). What a buyer does here, top to bottom:
//   · sees how many reports are left;
//   · types an address — ONE field in one row with the button, finding the address as it is typed (owner, 2026-11-20:
//     "make it in one row and with auto finder the address") — and gets its report; the minute the roof takes is
//     said, and so is what happens when the roof
//     cannot be measured (owner: "give a chance to remeasure one more time with no charge. And if it's still a
//     problem with this address, then don't charge him, and he can go to the next address");
//   · opens each report made, as the contractor's copy or the homeowner's;
//   · adds a pack; copies the link to keep.
// The same design as the page that sold it (roof-report-page.tsx, its stylesheet).

import * as React from "react";
import { sendPixelEvent } from "@/lib/ads/pixelClient";
import { addReportPack, findRoofAddress, orderRoofReport, pickRoofAddress } from "@/actions/roofReportShop";
import { Logo } from "@/components/v3/landing-e/logo";
import { REPORT_PAID_PATH, REPORT_SHOP_PATH, cleanAddress, packById, parseAddressLine, walletView, type ReportAddress, type ReportPack, type ReportWallet, type WalletView } from "@/lib/roofReportShop/shared";
import "@/components/v3/landing-e/landing-e.css";
import { PackPicker, firstPick } from "./pack-picker";
import { Price } from "@/components/price/price";
import { LinkForm, PLANS_FOR_ROOFERS, ShopFooter } from "./roof-report-page";
import s from "./roof-report-shop.module.css";

const TROUBLE = "Something went wrong on our side. Nothing was taken from your reports. Try again in a minute.";

export type WalletNotice = { kind: "paid"; reports: number } | { kind: "pending" } | { kind: "unmatched" } | { kind: "cancelled" } | null;

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;

function Bar() {
  return (
    <header className="lp-nav relative z-50">
      <div className="mx-auto flex h-[64px] max-w-[86rem] items-center justify-between px-5 sm:px-6 lg:h-[80px]">
        <a href={REPORT_SHOP_PATH} aria-label="JobFlex instant roof report" className={s.brand}>
          <Logo className="lp-brand--lg" />
        </a>
        <span className="lp-eyebrow text-lp-blue">Your instant roof reports</span>
      </div>
    </header>
  );
}

/** The link opens nothing: mistyped, cut short by an email program, or never made. */
export function WalletLost() {
  return (
    <div className="jf-lp min-h-full bg-white" data-report-wallet-lost="">
      <Bar />
      <main>
        <section className="px-5 sm:px-6">
          <div className={`mx-auto lp-wrap ${s.lost}`}>
            <p className="lp-eyebrow text-lp-blue">Instant roof reports</p>
            <h1 className={s.myH}>This link does not open a reports page</h1>
            <p className={s.myLead}>It may have been cut short when it was copied. Open it again from the email we sent, or have the link sent once more.</p>
            <div style={{ marginTop: 24 }}>
              <LinkForm />
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

/** /roof-report/thanks: Meta's Purchase for a paid pack, once per payment in this browser, then on to the buyer's page
 *  (through /roof-report/paid — this page never holds the buyer's link). Without marketing consent nothing is sent. */
export function ReportThanks({ purchase }: { purchase: { eventId: string; value: number; currency: string; reports: number } }) {
  React.useEffect(() => {
    const key = `jf_meta_Purchase:${purchase.eventId}`;
    const on = () => window.location.replace(REPORT_PAID_PATH);
    try {
      if (window.localStorage.getItem(key)) return on();
    } catch {
      /* storage blocked: once per page load */
    }
    void sendPixelEvent("Purchase", { value: purchase.value, currency: purchase.currency, content_name: "roof-report", content_type: "product", num_items: purchase.reports }, { eventId: purchase.eventId, waitMs: 4000 }).then((sent) => {
      if (!sent) return on();
      try {
        window.localStorage.setItem(key, "1");
      } catch {
        /* storage blocked */
      }
      window.setTimeout(on, 700); // the Pixel's request leaves before the page does
    });
  }, [purchase]);
  return (
    <div className="jf-lp min-h-full bg-white" data-report-thanks="">
      <Bar />
      <main>
        <section className="px-5 sm:px-6">
          <div className={`mx-auto lp-wrap ${s.lost}`}>
            <p className="lp-eyebrow text-lp-blue">Instant roof reports</p>
            <h1 className={s.myH}>Payment received</h1>
            <p className={s.myLead}>Opening your reports page…</p>
            <p style={{ marginTop: 16 }}>
              <a href={REPORT_PAID_PATH}>Open my reports</a>
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}

export function ReportWalletPage({ token, link, initial, notice, open, packs }: { token: string; /** this page's full address, to keep */ link: string; initial: WalletView; notice: WalletNotice; open: boolean; /** the packs on sale now, at the prices in force */ packs: ReportPack[] }) {
  const [wallet, setWallet] = React.useState(initial);
  const [fresh, setFresh] = React.useState<string | null>(null);
  // Back from Stripe: the payment's own words leave the address bar, so a refresh does not ask Stripe again.
  React.useEffect(() => {
    if (notice && window.location.search) window.history.replaceState(null, "", window.location.pathname);
  }, [notice]);
  const pdf = (id: string, copy: "contractor" | "homeowner") => `/api/roof-report/bought?t=${encodeURIComponent(token)}&o=${encodeURIComponent(id)}&copy=${copy}`;

  return (
    <div className="jf-lp min-h-full bg-white" data-report-wallet="" data-report-credits={wallet.credits}>
      <Bar />
      <main>
        <section className="lp-hero px-5 sm:px-6">
          <div className={`relative z-[1] mx-auto lp-wrap ${s.myHead}`}>
            <div style={{ minWidth: 0 }}>
              <p className="lp-eyebrow text-lp-sky">Instant roof reports · prepared by</p>
              <h1 className={s.myName}>{wallet.company.name}</h1>
              <p className={s.myMail}>{wallet.email}</p>
            </div>
            <div className={s.balance} data-report-balance="">
              <span className={s.balanceN}>{wallet.credits}</span>
              <span className={s.balanceW}>{wallet.credits === 1 ? "report left" : "reports left"}</span>
              <span className={s.balanceS}>{wallet.used === 0 ? "none made yet" : `${wallet.used} made`}</span>
            </div>
          </div>
        </section>

        <section className="px-5 sm:px-6">
          <div className={`mx-auto lp-wrap ${s.myBand}`}>
            <Notice notice={notice} />
            <div className={s.myGrid}>
              <div style={{ minWidth: 0 }}>
                <p className="lp-eyebrow text-lp-blue">New instant report</p>
                <h2 className={s.myH}>Type the roof&rsquo;s address</h2>
                <p className={s.myLead}>One address uses one report, and only when the report comes out. A roof that can&rsquo;t be measured costs nothing.</p>
                <AddressForm
                  token={token}
                  credits={wallet.credits}
                  onWallet={(w) => setWallet(walletView(w))}
                  onMade={(id) => {
                    setFresh(id);
                    window.setTimeout(() => document.querySelector(`[data-report-row="${id}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 120);
                  }}
                />
              </div>
              <div style={{ minWidth: 0 }}>
                <p className="lp-eyebrow text-lp-blue">Your reports</p>
                <h2 className={s.myH}>{wallet.reports.length ? many(wallet.reports.length, "report", "reports") : "No reports yet"}</h2>
                {wallet.reports.length ? (
                  <>
                    <ul className={s.reports} data-report-list="">
                      {wallet.reports.map((r) => (
                        <li key={r.id} className={`${s.report} ${r.id === fresh ? s.reportNew : ""}`} data-report-row={r.id}>
                          <p className={s.reportAddr}>{r.address}</p>
                          <p className={s.reportMeta}>
                            {day(r.at)}
                            {r.areaSqft ? ` · ${r.areaSqft.toLocaleString("en-US")} sq ft of roof` : ""}
                          </p>
                          <div className={s.reportActs}>
                            <a className={s.copyMine} href={pdf(r.id, "contractor")} target="_blank" rel="noopener" data-report-pdf="contractor">
                              Your copy (PDF)
                            </a>
                            <a className={s.copyTheirs} href={pdf(r.id, "homeowner")} target="_blank" rel="noopener" data-report-pdf="homeowner">
                              Homeowner&rsquo;s copy
                            </a>
                          </div>
                        </li>
                      ))}
                    </ul>
                    <p className={s.small}>Your copy carries the material list and its cost. The homeowner&rsquo;s copy does not. The first time a copy is opened it takes a few seconds to make.</p>
                  </>
                ) : (
                  <p className={s.none}>Each report you make is kept here: your copy with the material cost, and the homeowner&rsquo;s copy without it.</p>
                )}
                <KeepLink link={link} />
              </div>
            </div>
          </div>
        </section>

        <section className={`px-5 sm:px-6 ${s.tint}`} id="add">
          <div className={`mx-auto lp-wrap ${s.myBand}`}>
            <p className="lp-eyebrow text-lp-blue">More reports</p>
            <h2 className={s.myH}>Add a pack to this page</h2>
            <p className={s.myLead}>They are added to the reports you have left, and they don&rsquo;t expire.</p>
            <AddPack token={token} open={open} packs={packs} />
          </div>
        </section>

        <section className="px-5 sm:px-6">
          <div className={`mx-auto lp-wrap ${s.myBand}`}>
            <p className="lp-eyebrow text-lp-blue">The same roof, taken further</p>
            <h2 className={s.myH}>Need the estimate and the signed proposal too?</h2>
            <p className={s.myLead}>The Roof estimator in JobFlex turns a measured roof into a priced proposal your client accepts online, with your logo and colours on the report.</p>
            <a href={PLANS_FOR_ROOFERS} className={s.moreLink} data-report-upsell="">
              See JobFlex plans
              <span aria-hidden>→</span>
            </a>
          </div>
        </section>

        <section className="relative overflow-hidden bg-lp-base px-5 text-white sm:px-6">
          <ShopFooter />
        </section>
      </main>
    </div>
  );
}

function Notice({ notice }: { notice: WalletNotice }) {
  if (!notice) return null;
  if (notice.kind === "paid") {
    return (
      <p className={s.said} role="status" style={{ marginTop: 0, marginBottom: 26 }} data-report-notice="paid">
        Payment received{notice.reports > 0 ? `: ${many(notice.reports, "report was", "reports were")} added to this page` : ""}. We sent the link to this page to your email. Keep it.
      </p>
    );
  }
  const text =
    notice.kind === "pending"
      ? "Your payment is still being confirmed. The reports appear here as soon as it is: refresh this page in a minute."
      : notice.kind === "cancelled"
        ? "The payment page was closed and nothing was charged."
        : "We could not match that payment to this page. If your card was charged, write to support@jobflex.app and we will put it right.";
  return (
    <p className={notice.kind === "unmatched" ? s.err : s.notice} role="status" style={{ marginTop: 0, marginBottom: 26 }} data-report-notice={notice.kind}>
      {text}
    </p>
  );
}

/** What the address field holds: the text, and the address in its four parts once one was picked from the list. */
type Typed = { text: string; picked: ReportAddress | null };
type Suggestion = { placeId: string; main: string; more: string };

/** One typing session (Google's session token rides on it): a new one after every pick. */
const newSession = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`);

/**
 * The address the field means: the suggestion picked (its parts from Google), else the line as typed, read into its
 * parts (lib/roofReportShop/shared parseAddressLine). Null: not yet an address the order can take.
 */
function addressOf(t: Typed): ReportAddress | null {
  return (t.picked && cleanAddress(t.picked)) ?? parseAddressLine(t.text);
}

function AddressForm({ token, credits, onWallet, onMade }: { token: string; credits: number; onWallet: (w: ReportWallet) => void; onMade: (id: string) => void }) {
  const [typed, setTyped] = React.useState<Typed>({ text: "", picked: null });
  const [list, setList] = React.useState<Suggestion[]>([]);
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(-1);
  const [finding, setFinding] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [seconds, setSeconds] = React.useState(0);
  const [said, setSaid] = React.useState<{ ok: boolean; text: string } | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const session = React.useRef<string>("");
  const asked = React.useRef(0);
  const timer = React.useRef<number | null>(null);

  // The minute a roof takes, counted while it is measured (the count starts over in submit).
  React.useEffect(() => {
    if (!busy) return;
    const t = window.setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, [busy]);
  React.useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current);
  }, []);

  // THE AUTO FINDER: what is typed is sent to the server (actions/roofReportShop findRoofAddress), which asks Google;
  // the newest answer wins. Nothing comes back (no key on a stand, Google down): the field takes the line typed in full.
  const type = (text: string) => {
    setTyped({ text, picked: null });
    setActive(-1);
    if (timer.current) window.clearTimeout(timer.current);
    const q = text.trim();
    if (q.length < 3) {
      asked.current++;
      setList([]);
      setOpen(false);
      return;
    }
    if (!session.current) session.current = newSession();
    timer.current = window.setTimeout(async () => {
      const mine = ++asked.current;
      const r = await findRoofAddress({ token, q, session: session.current }).catch(() => null);
      if (mine !== asked.current) return;
      const found = r && r.ok ? r.suggestions : [];
      setList(found);
      setOpen(found.length > 0);
    }, 220);
  };

  const choose = async (sug: Suggestion) => {
    asked.current++;
    setOpen(false);
    setList([]);
    setFinding(true);
    setSaid(null);
    setTyped({ text: [sug.main, sug.more].filter(Boolean).join(", "), picked: null });
    const r = await pickRoofAddress({ token, placeId: sug.placeId, session: session.current || newSession() }).catch(() => null);
    session.current = "";
    setFinding(false);
    if (r && r.ok) setTyped({ text: r.line, picked: r.address });
    else setSaid({ ok: false, text: r && !r.ok ? r.error : "The address could not be looked up just now. Type it in full: street, city, state and ZIP." });
    inputRef.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open || !list.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, list.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      void choose(list[active >= 0 ? active : 0]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || finding) return;
    const a = addressOf(typed);
    if (!a) {
      setSaid({ ok: false, text: typed.text.trim() ? "Pick the address from the list, or type it in full: street, city, state and ZIP (1742 Harlow Pine Ct, Spokane, WA 99208)." : "Type the roof's address, then pick it from the list." });
      inputRef.current?.focus();
      return;
    }
    setOpen(false);
    setSeconds(0);
    setBusy(true);
    setSaid(null);
    try {
      const r = await orderRoofReport({ token, ...a });
      if (r.wallet) onWallet(r.wallet);
      if (r.ok) {
        setSaid({ ok: true, text: r.already ? `You already have the report for ${r.report.address}. It is in your list, and no report was used.` : `The report for ${r.report.address} is ready. It is first in your list.` });
        onMade(r.report.id);
        setTyped({ text: "", picked: null });
      } else setSaid({ ok: false, text: r.error });
    } catch {
      setSaid({ ok: false, text: TROUBLE });
    }
    setBusy(false);
  };

  const none = credits < 1;
  return (
    <form className={`${s.form} ${s.addr}`} onSubmit={submit} noValidate data-report-address-form="">
      <label className={s.field} htmlFor="report-address">
        <span className={s.label}>The roof&rsquo;s address</span>
      </label>
      <div className={s.addrRow}>
        <div className={s.addrBox}>
          <input
            ref={inputRef}
            id="report-address"
            className={s.addrInput}
            type="text"
            name="report-address"
            autoComplete="off"
            spellCheck={false}
            required
            maxLength={200}
            disabled={busy}
            value={typed.text}
            onChange={(e) => type(e.target.value)}
            onKeyDown={onKeyDown}
            onFocus={() => setOpen(list.length > 0)}
            onBlur={() => window.setTimeout(() => setOpen(false), 120)}
            placeholder="Start typing the address…"
            role="combobox"
            aria-expanded={open}
            aria-controls="report-address-list"
            aria-autocomplete="list"
            aria-activedescendant={open && active >= 0 ? `report-address-${active}` : undefined}
            aria-busy={finding || undefined}
            aria-describedby="report-address-help"
            data-report-address=""
          />
          {open ? (
            <ul className={s.sug} id="report-address-list" role="listbox" data-report-suggestions="">
              {list.map((sug, n) => (
                <li key={sug.placeId} id={`report-address-${n}`} role="option" aria-selected={n === active}>
                  <button
                    type="button"
                    className={n === active ? s.sugOn : undefined}
                    tabIndex={-1}
                    // mousedown, not click: a click lands after the field has lost focus and the list has closed
                    onMouseDown={(e) => {
                      e.preventDefault();
                      void choose(sug);
                    }}
                    data-report-suggestion=""
                  >
                    <b>{sug.main}</b>
                    {sug.more ? <span>{sug.more}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        {none ? (
          <a className={`${s.go} ${s.addrGo}`} href="#add" data-report-need-pack="">
            No reports left: add a pack
            <span aria-hidden>↓</span>
          </a>
        ) : (
          <button type="submit" className={`${s.go} ${s.addrGo}`} disabled={busy || finding} data-report-make="">
            {busy ? "Measuring…" : finding ? "Finding…" : "Make the report"}
            {busy || finding ? null : <span aria-hidden>→</span>}
          </button>
        )}
      </div>
      <p className={s.small} id="report-address-help" data-report-picked={typed.picked ? "" : undefined}>
        {typed.picked ? (
          <>
            <b>{`${typed.picked.address}, ${typed.picked.city}, ${typed.picked.state} ${typed.picked.zip}`}</b>
            {none ? "" : ` · uses 1 of your ${many(credits, "report", "reports")} when it comes out.`}
          </>
        ) : none ? (
          "The reports you made stay on this page."
        ) : (
          `Pick the house from the list as you type. Uses 1 of your ${many(credits, "report", "reports")} when it comes out.`
        )}
      </p>
      {busy ? (
        <div className={s.working} role="status" data-report-working="">
          <i className={s.spin} aria-hidden />
          <span>
            <b>Measuring the roof from the air…</b>
            This usually takes about a minute ({seconds}s so far). Keep this page open.
          </span>
        </div>
      ) : null}
      {said ? (
        <p className={said.ok ? s.said : s.err} role={said.ok ? "status" : "alert"} data-report-result={said.ok ? "ok" : "failed"}>
          {said.text}
        </p>
      ) : null}
    </form>
  );
}

function AddPack({ token, open, packs }: { token: string; open: boolean; packs: ReportPack[] }) {
  const [pack, setPack] = React.useState<ReportPack["id"]>(() => firstPick(packs));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const chosen = packById(pack, packs) ?? packs[0];
  const pay = async () => {
    if (busy || !open) return;
    setBusy(true);
    setError(null);
    try {
      const r = await addReportPack({ token, packId: pack });
      if (r.ok) {
        window.location.assign(r.url);
        return; // stay busy: the browser is leaving for Stripe's page
      }
      setError(r.error);
    } catch {
      setError("Something went wrong on our side. Try again in a minute.");
    }
    setBusy(false);
  };
  return (
    <div className={s.buy} data-report-add-pack="">
      <PackPicker packs={packs} value={pack} onChange={setPack} disabled={busy} label="Pick a pack to add" />
      <div>
        {error ? (
          <p className={s.err} role="alert" style={{ marginTop: 0 }}>
            {error}
          </p>
        ) : null}
        {open ? (
          <button type="button" className={s.go} style={{ maxWidth: 420, marginTop: error ? 14 : 0 }} disabled={busy} onClick={pay} data-report-add-pay="">
            {busy ? "Opening the payment page…" : <span>{`Add ${chosen.reports === 1 ? "1 report" : `${chosen.reports} reports`} · `}<Price cents={chosen.cents} /></span>}
            {busy ? null : <span aria-hidden>→</span>}
          </button>
        ) : (
          <p className={s.err} role="status" style={{ marginTop: 0 }}>
            Card payments are being switched on. Please check back shortly.
          </p>
        )}
        <p className={s.small}>Paid once by card on Stripe&rsquo;s page. You come back to this page with the reports added.</p>
      </div>
    </div>
  );
}

/** The link is the key: said once, with a button that copies it. `link`: the page's own address, from the server. */
function KeepLink({ link }: { link: string }) {
  const [copied, setCopied] = React.useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      /* no clipboard here: the link is selectable in its box */
    }
  };
  return (
    <div className={s.keep}>
      <p>
        <b>Keep this page&rsquo;s link.</b> It is the key to your reports: there is no password, and anyone who has the link can open them. It is in the email we sent you.
      </p>
      <div className={s.keepRow}>
        <code data-report-link="">{link}</code>
        <button type="button" onClick={copy}>
          {copied ? "Copied" : "Copy the link"}
        </button>
      </div>
    </div>
  );
}
