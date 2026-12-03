"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  CONSENT_OPEN_EVENT, effectiveConsent, pageConsentMode, pageGpc, readConsent, writeConsent,
  type Consent, type ConsentMode,
} from "@/lib/consent";
import { isOutsidePage } from "@/lib/outsidePages";
import { TRAFFIC_EVENTS } from "@/lib/traffic-contract";
import { trackTraffic } from "@/lib/traffic-client";
import { bannerOff, bottomFloor, coversKept, noteConsentMoment, onceInApp, SEEN_KEY } from "./cookie-banner-place";

/* THE COOKIE STRIP (2026-09-09; by country 2026-09-30; EU / EEA / UK / CH ONLY again — owner, 2026-12-02, after the
   Deck ads' sign-ups fell 3–5× while it was shown to every country, 30.11–02.12). Essential cookies are always on;
   Analytics (PostHog) and Marketing (the Meta Pixel) are the two choices. It opens by itself ONLY for a visitor in an
   opt-in country (jf_region=optin), until they choose — "Accept all" or "Essential only"; there is no way to close it
   without a choice, and the choice lasts 180 days (lib/consent). Everywhere else (notice model, the US included) it
   never opens by itself — not on a landing, not on the sign-up, not in the dashboard: analytics and ads run at once.
     notice  — everywhere but the opt-in countries: no strip; the footer's links are the choice;
     optin   — EU, EEA, UK, Switzerland: nothing optional runs until "Accept all".
   The footer's "Cookie settings" and "Do not sell or share" open the manage view for everyone — where a choice is made
   or changed.

   IT NEVER STANDS IN THE WAY (most visitors come by phone from Facebook's and Instagram's own browsers): a strip, not
   a dialog — no film over the page, no scroll lock, the page under it stays live. It sits at the bottom, ABOVE
   whatever already holds the bottom edge (a sticky bar, the sign-up sheet, the tab bar, a floating button), and goes
   to the top of the screen where the bottom would cover the page's main button or there is no room above a sheet
   (cookie-banner-place.ts). It steps aside while a phone's keyboard is up. It is `position: fixed`, so opening it
   moves nothing (no layout shift). Never shown to a robot, to an automated browser (the demo films' recorder), inside
   a frame, or on paper. Signed-in pages show it once (onceInApp).
   On a page for a contractor's client, a homeowner, a crew member or a partner (lib/outsidePages) there is no
   advertising Pixel at all, so the strip does not speak of ads, and it keeps clear of EVERY button and the signature
   box — Accept, Sign and Pay are what that person came for.
   Blueprint tokens only — white card, 1.5px ink frame, square corners. */

/** Where it stands: the edge, how far it is lifted over the bottom edge's own furniture, and — on a screen wide
 *  enough for a corner card (≥ 640px) — which corner. */
type Dock = { side: "bottom" | "top"; lift: number; wide: boolean; align: "left" | "right"; hush?: boolean };
const WIDE = 640;
const EDGE = 8;
/** The corner card's width, px (27rem): narrow enough to stand beside a centred trial button on a laptop. */
const CARD = 432;

export function CookieBanner() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [manage, setManage] = useState(false);
  const [mode, setMode] = useState<ConsentMode>("notice");
  const [gpc, setGpc] = useState(false);
  const [analytics, setAnalytics] = useState(true);
  const [marketing, setMarketing] = useState(true);
  const [dock, setDock] = useState<Dock>({ side: "bottom", lift: 0, wide: false, align: "left" });
  const [away, setAway] = useState(false);
  const [placed, setPlaced] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const country = useRef("");

  useEffect(() => {
    // After paint, not during the effect: the cookies are a client-only fact and the server rendered it closed.
    const id = requestAnimationFrame(() => {
      const c = effectiveConsent();
      setAnalytics(c.analytics);
      setMarketing(c.marketing);
      setMode(pageConsentMode());
      setGpc(pageGpc());
      // Opens by itself only in an opt-in country (owner, 2026-12-02); onceInApp last, so it marks only a real showing.
      if (pageConsentMode() !== "optin" || readConsent() || bannerOff() || !onceInApp(window.location.pathname)) return;
      setOpen(true);
      // Counted once per browser (lib/consentStats); the answer names the country for the analytics event.
      let first = false;
      try {
        first = !window.localStorage.getItem(SEEN_KEY);
        if (first) window.localStorage.setItem(SEEN_KEY, "1");
      } catch {
        /* storage blocked: not counted */
      }
      if (first) {
        void noteConsentMoment("shown").then((cc) => {
          country.current = cc;
          // Only where analytics is allowed now: in an opt-in country it would wait in the queue for a later yes.
          if (effectiveConsent().analytics) trackTraffic(TRAFFIC_EVENTS.cookieShown, { mode: pageConsentMode(), country: cc });
        });
      }
    });
    const reopen = () => {
      const c = effectiveConsent();
      setAnalytics(c.analytics);
      setMarketing(c.marketing);
      setMode(pageConsentMode());
      setGpc(pageGpc());
      setManage(true);
      setOpen(true);
    };
    window.addEventListener(CONSENT_OPEN_EVENT, reopen);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener(CONSENT_OPEN_EVENT, reopen);
    };
  }, []);

  /* WHERE IT STANDS. `settle` decides the edge and the corner: the bottom, unless it would cover the page's main
     button or a form's fields, or a sheet leaves no room above it — then the top. On a wide screen the bottom-right
     corner first (free on the landings and beside the sign-up form), then the bottom-left, then a top corner. Between settles only the
     lift over the bottom edge's own furniture follows. */
  const place = useCallback((settle: boolean) => {
    const el = ref.current;
    if (!el) return;
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const h = el.offsetHeight;
    const wide = vw >= WIDE;
    // The card's width as it will be once it has its corner (it is drawn edge to edge before the first settle).
    const w = wide ? Math.min(CARD, vw - 2 * EDGE) : vw - 2 * EDGE;
    const span = (align: "left" | "right"): [number, number] => (!wide ? [EDGE, vw - EDGE] : align === "right" ? [vw - EDGE - w, vw - EDGE] : [EDGE, EDGE + w]);
    const outside = isOutsidePage(window.location.pathname);
    const at = (align: "left" | "right") => {
      const [l, r] = span(align);
      const floor = bottomFloor(el, l, r, vh);
      return { align, lift: Math.max(0, Math.round(vh - floor)), room: floor - h - 2 * EDGE >= EDGE, clear: !coversKept(el, l, r, floor - EDGE - h, floor - EDGE, outside) };
    };
    setDock((d) => {
      let next: Dock;
      if (settle) {
        const tries = (wide ? (["right", "left"] as const) : (["left"] as const)).map(at);
        const best = tries.find((t) => t.room && t.clear && t.lift === 0) ?? tries.find((t) => t.room && t.clear);
        // No clear bottom corner: the top — on a wide screen the corner that covers no button (the logo's, as a rule).
        const topClear = (align: "left" | "right") => { const [l, r] = span(align); return !coversKept(el, l, r, EDGE, EDGE + h, outside); };
        next = best ? { side: "bottom", lift: best.lift, wide, align: best.align } : { side: "top", lift: 0, wide, align: !wide || topClear("left") || !topClear("right") ? "left" : "right" };
      } else {
        const t = at(d.align);
        next = { side: t.room ? d.side : "top", lift: t.lift, wide, align: d.align };
        // A client's page: a button scrolled under the strip (Accept, Sign, Pay, the signature box) sends it to the
        // other edge if that one is clear — it changes sides only then, so it does not wander — and where both edges
        // hold a button it steps aside until the button has passed.
        if (outside) {
          const [l, r] = span(d.align);
          const floor = vh - t.lift;
          const over = (side: "bottom" | "top") => (side === "bottom" ? coversKept(el, l, r, floor - EDGE - h, floor - EDGE, true) : coversKept(el, l, r, EDGE, EDGE + h, true));
          const other = next.side === "bottom" ? "top" : "bottom";
          if (over(next.side)) next = !over(other) && (other === "top" || t.room) ? { ...next, side: other } : { ...next, hush: true };
        }
      }
      return d.side === next.side && d.lift === next.lift && d.wide === next.wide && d.align === next.align && !!d.hush === !!next.hush ? d : next;
    });
    setPlaced(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    let frame = 0;
    const follow = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => place(false));
    };
    const settle = () => place(true);
    settle();
    const timers = [window.setTimeout(settle, 350), window.setTimeout(settle, 1300)];
    const tick = window.setInterval(follow, 300);
    // A bar that comes in without a scroll (a proposal's sticky Accept bar, a sheet opening): follow it as it is
    // shown and again when it has finished sliding. Only "is it shown" attributes and the body's own children are
    // watched — never every style change of an animated page.
    const seen = new MutationObserver(follow);
    seen.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["data-shown", "data-open", "data-state", "hidden", "inert", "open", "aria-hidden"] });
    seen.observe(document.body, { childList: true });
    document.addEventListener("transitionend", follow, true);
    // A phone's keyboard: step aside while a field has the caret, or the visible screen has shrunk.
    const vv = window.visualViewport;
    const keyboard = () => {
      const a = document.activeElement as HTMLElement | null;
      const typing = !!a && !ref.current?.contains(a) && (a.matches("input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, select") || a.isContentEditable);
      const coarse = window.matchMedia("(pointer: coarse)").matches;
      const shrunk = !!vv && vv.height < window.innerHeight - 140;
      setAway((typing && coarse) || shrunk);
    };
    keyboard();
    window.addEventListener("scroll", follow, { passive: true, capture: true });
    window.addEventListener("resize", settle);
    window.addEventListener("orientationchange", settle);
    document.addEventListener("focusin", keyboard);
    document.addEventListener("focusout", keyboard);
    vv?.addEventListener("resize", keyboard);
    return () => {
      cancelAnimationFrame(frame);
      timers.forEach((t) => window.clearTimeout(t));
      window.clearInterval(tick);
      seen.disconnect();
      document.removeEventListener("transitionend", follow, true);
      window.removeEventListener("scroll", follow, { capture: true });
      window.removeEventListener("resize", settle);
      window.removeEventListener("orientationchange", settle);
      document.removeEventListener("focusin", keyboard);
      document.removeEventListener("focusout", keyboard);
      vv?.removeEventListener("resize", keyboard);
    };
  }, [open, manage, pathname, place]);

  if (!open) return null;

  const decide = (choice: { analytics: boolean; marketing: boolean }): Consent => {
    const yes = choice.analytics || choice.marketing;
    const props = { mode, country: country.current };
    // "Essential only" is this browser's last analytics event, sent while analytics is still allowed — and never from
    // an opt-in country, where nothing was. "Accept all" is sent once the yes is written.
    if (!yes && effectiveConsent().analytics) trackTraffic(TRAFFIC_EVENTS.cookieEssential, props);
    const c = writeConsent({ ...choice, ack: true });
    if (yes && c.analytics) trackTraffic(TRAFFIC_EVENTS.cookieAccept, props);
    void noteConsentMoment(yes ? "accept" : "essential");
    setOpen(false);
    setManage(false);
    setPlaced(false);
    return c;
  };

  const toggle = (on: boolean) =>
    `relative inline-flex h-6 w-11 shrink-0 items-center rounded-[2px] border-[1.5px] transition-colors ${
      on ? "border-[color:var(--ink)] bg-[color:var(--ink)]" : "border-[color:var(--ink-line)] bg-transparent"
    }`;
  const knob = (on: boolean) =>
    `absolute top-[3px] h-[15px] w-[15px] rounded-[1px] transition-transform ${on ? "translate-x-[22px] bg-[color:var(--paper-deep)]" : "translate-x-[3px] bg-[color:var(--ink-muted)]"}`;
  const link = "font-semibold text-[color:var(--ink)] underline underline-offset-2";

  const edge = dock.side === "bottom"
    ? { bottom: `calc(max(8px, env(safe-area-inset-bottom, 0px)) + ${dock.lift}px)` }
    : { top: "max(8px, env(safe-area-inset-top, 0px))" };

  return (
    <div
      ref={ref}
      role="region"
      aria-label="Cookie notice"
      data-cookie-banner
      data-nest
      data-side={dock.side}
      data-mode={mode}
      data-away={away || dock.hush ? "" : undefined}
      data-align={dock.wide ? dock.align : undefined}
      style={{
        ...edge,
        ...(dock.wide
          ? { [dock.align]: `max(${EDGE}px, env(safe-area-inset-${dock.align}, 0px))`, width: `min(${CARD}px, calc(100vw - ${2 * EDGE}px))` }
          : { left: `max(${EDGE}px, env(safe-area-inset-left, 0px))`, right: `max(${EDGE}px, env(safe-area-inset-right, 0px))` }),
        opacity: placed && !away && !dock.hush ? 1 : 0,
        visibility: away || dock.hush ? "hidden" : "visible",
        pointerEvents: placed && !away && !dock.hush ? "auto" : "none",
      }}
      className="fixed z-[95] rounded-[var(--radius)] border-[1.5px] border-[color:var(--ink)] bg-[color:var(--paper-deep)] px-3 py-[7px] text-[color:var(--ink)] transition-opacity duration-200 motion-reduce:transition-none sm:px-4 sm:py-3 print:hidden"
    >
      <div className="flex flex-col gap-[6px] sm:gap-[10px]">
        <p className="m-0 min-w-0 flex-1 text-[13px] leading-[17px] text-[color:var(--ink-soft)] sm:text-[14px] sm:leading-[20px]" data-cookie-text>
          {pathname && isOutsidePage(pathname) ? (
            <>We use cookies to run this page and measure how it works. </>
          ) : mode === "optin" ? (
            <>We use cookies to run JobFlex. With your OK we also measure traffic and show relevant ads. </>
          ) : gpc && !readConsent() ? (
            <>We use cookies to run JobFlex and measure traffic. Ad cookies are off — your browser sends Global Privacy Control. </>
          ) : (
            <>
              We use cookies to run JobFlex, measure traffic and show relevant ads.{" "}
              <span className="hidden sm:inline">You can accept all or keep only the essential ones. </span>
            </>
          )}
          <a href="/privacy" className={link}>Privacy</a>
          {/* The switches: one tap away where the law asks for a choice by purpose (opt-in) and on a wide screen; a
              phone in a notice country keeps the strip to two lines — the footer's "Cookie settings" opens them. */}
          {!manage ? (
            <span className={mode === "optin" ? undefined : "hidden sm:inline"}>
              {" · "}
              <button type="button" className={link} onClick={() => setManage(true)} data-consent="manage">Manage</button>
            </span>
          ) : null}
        </p>

        {!manage ? (
          <div className="flex gap-2">
            <button
              type="button"
              className="relative h-10 flex-1 whitespace-nowrap rounded-[var(--radius)] border-[1.5px] border-[color:var(--ink)] bg-[color:var(--ink)] px-4 text-[14px] font-bold text-[color:var(--paper-deep)] after:absolute after:-inset-y-[3px] after:inset-x-0"
              onClick={() => decide({ analytics: true, marketing: true })}
              data-consent="accept-all"
            >
              Accept all
            </button>
            <button
              type="button"
              className="relative h-10 flex-1 whitespace-nowrap rounded-[var(--radius)] border-[1.5px] border-[color:var(--ink)] bg-transparent px-4 text-[14px] font-bold text-[color:var(--ink)] after:absolute after:-inset-y-[3px] after:inset-x-0"
              onClick={() => decide({ analytics: false, marketing: false })}
              data-consent="essential"
            >
              Essential only
            </button>
          </div>
        ) : null}
      </div>

      {manage ? (
        <div className="mt-2 grid gap-1 border-t border-[color:var(--ink-line)] pt-2">
          <div className="flex min-h-[44px] items-center justify-between gap-3 text-[14px]">
            <span>
              <span className="font-bold">Essential</span>
              <span className="text-[color:var(--ink-muted)]"> · sign-in, security, your cookie choice</span>
            </span>
            <span className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-[color:var(--ink-muted)]">Always on</span>
          </div>
          <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 text-[14px]">
            <span>
              <span className="font-bold">Analytics</span>
              <span className="text-[color:var(--ink-muted)]"> · page views and session replay on public pages</span>
            </span>
            <button type="button" role="switch" aria-checked={analytics} aria-label="Analytics cookies" className={toggle(analytics)} onClick={() => setAnalytics((v) => !v)} data-consent-toggle="analytics">
              <span className={knob(analytics)} />
            </button>
          </label>
          <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 text-[14px]">
            <span>
              <span className="font-bold">Marketing</span>
              <span className="text-[color:var(--ink-muted)]">{pathname && isOutsidePage(pathname) ? " · ad measurement on JobFlex's own pages; none on this page" : " · the Meta Pixel: ad measurement (_fbp, _fbc)"}</span>
            </span>
            <button type="button" role="switch" aria-checked={marketing} aria-label="Marketing cookies" className={toggle(marketing)} onClick={() => setMarketing((v) => !v)} data-consent-toggle="marketing">
              <span className={knob(marketing)} />
            </button>
          </label>
          <div className="mt-1 flex flex-wrap gap-2">
            <button
              type="button"
              className="h-11 flex-1 whitespace-nowrap rounded-[var(--radius)] border-[1.5px] border-[color:var(--ink)] bg-[color:var(--ink)] px-4 text-[14px] font-bold text-[color:var(--paper-deep)] sm:flex-none"
              onClick={() => decide({ analytics, marketing })}
              data-consent="save"
            >
              Save choices
            </button>
            <button
              type="button"
              className="h-11 flex-1 whitespace-nowrap rounded-[var(--radius)] border-[1.5px] border-[color:var(--ink)] px-4 text-[14px] font-bold sm:flex-none"
              onClick={() => decide({ analytics: true, marketing: true })}
              data-consent="accept-all"
            >
              Accept all
            </button>
            <button
              type="button"
              className="h-11 flex-1 whitespace-nowrap rounded-[var(--radius)] border-[1.5px] border-[color:var(--ink)] px-4 text-[14px] font-bold sm:flex-none"
              onClick={() => decide({ analytics: false, marketing: false })}
              data-consent="essential"
            >
              Essential only
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
