"use client";

// WHAT'S INCLUDED IN MY PLAN — the Complimentary plan's welcome film (owner, 2026-11-24: "a video welcome to
// complementary plan when people sign up … pop up and start playing when they get first time to their dashboard …
// optimized for mobile browsers … a button on top where we have button for tutorials … only in this complementary plan
// … call this button what's included in my plan").
//
// The film (advertisement/comp-welcome, 29 s, the narrator's voice, its captions in the picture) is two cuts in public/
// like the landing films: 16:9 for the desk, 4:5 at ≤768px — picked by a media query when it opens, never the user agent.
//
// CompWelcome is mounted by the dashboard layout outside the shell (the desk and the handheld trees both carry it) for a
// company on the Complimentary plan. `auto`: the layout found it never opened by itself for this person — it opens at
// once, and the server remembers it (actions/compWelcome — once per person, on any device). The first-estimate tour waits
// for it: closing a film that opened by itself refreshes the layout, which then offers the tour.
//
// Sound: a browser plays a film with sound only after a tap. It tries with sound; refused, it plays muted (the captions
// carry it) with a "Tap for sound" button over the picture. Reduce Motion: nothing plays until the play button is pressed.
//
// Hand-rolled like the other in-house dialogs (components/company-setup/phone-setup-sheet): a bottom sheet on the
// --msheet-* geometry at ≤768px, a framed panel above it. The close button, Escape and a tap on the scrim close it; the
// focus stays inside while it is open and goes back where it was.
//
// CompPlanButton is the top bars' "What's included in my plan" — the desk top bar's labelled button beside Watch
// tutorials, and an icon in the two handheld bars. Drawn only on the Complimentary plan (COMP_MARK in the nav's locked
// list, lib/compPlan/shared); it asks the film to open by an event, as the bars' New Estimate asks the picker.
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { noteCompWelcomeSeen } from "@/actions/compWelcome";
import { useNavLocked } from "@/components/v3/blueprint-shell/nav-role";
import { COMP_MARK } from "@/lib/compPlan/shared";
import s from "./comp-welcome.module.css";

export const COMP_WELCOME_EVENT = "jf:comp-welcome";
const LABEL = "What's included in my plan";
const HANDHELD = "(max-width: 768px)";
const FILM = {
  desk: { src: "/welcome/comp-plan-16x9.mp4", poster: "/welcome/comp-plan-16x9.jpg" },
  phone: { src: "/welcome/comp-plan-4x5.mp4", poster: "/welcome/comp-plan-4x5.jpg" },
} as const;
type Cut = (typeof FILM)[keyof typeof FILM];

function PlanIcon({ className }: { className?: string }) {
  // A gift box: the plan is on us.
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="8" width="18" height="4" />
      <path d="M5 12v9h14v-9M12 8v13" />
      <path d="M12 8c-1.5-3.5-6-4-6-1.5S10 8 12 8zM12 8c1.5-3.5 6-4 6-1.5S14 8 12 8z" />
    </svg>
  );
}

/** The top bars' "What's included in my plan": `desk` labelled (shorter as the bar narrows), `phone` an icon wearing the
 *  handheld bar's own button classes. Nothing on any other plan. */
export function CompPlanButton({ variant, className, iconClassName }: { variant: "desk" | "phone"; className?: string; iconClassName?: string }) {
  const locked = useNavLocked();
  if (!locked.includes(COMP_MARK)) return null;
  const open = () => document.dispatchEvent(new CustomEvent(COMP_WELCOME_EVENT));
  if (variant === "phone") {
    return (
      <button type="button" className={className} aria-label={LABEL} onClick={open} data-comp-plan-cta="">
        <PlanIcon className={iconClassName} />
      </button>
    );
  }
  return (
    <button type="button" className={`${s.cta} ${s.ctaDesk}`} aria-label={LABEL} onClick={open} data-nest="" data-comp-plan-cta="">
      <span className={`${s.cta} ${s.ctaIc}`}>
        <PlanIcon />
      </span>
      <span className={`${s.cta} ${s.ctaLong}`}>{LABEL}</span>
      <span className={`${s.cta} ${s.ctaShort}`}>My plan</span>
    </button>
  );
}

export function CompWelcome({ auto }: { auto: boolean }) {
  const router = useRouter();
  const [film, setFilm] = React.useState<Cut | null>(null);
  const [on, setOn] = React.useState(false);
  const [muted, setMuted] = React.useState(false);
  const how = React.useRef<"auto" | "button" | null>(null);
  const back = React.useRef<HTMLElement | null>(null);
  const boxRef = React.useRef<HTMLDivElement>(null);
  const closeRef = React.useRef<HTMLButtonElement>(null);
  const videoRef = React.useRef<HTMLVideoElement>(null);

  const show = React.useCallback((by: "auto" | "button") => {
    back.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    how.current = by;
    setFilm(window.matchMedia(HANDHELD).matches ? FILM.phone : FILM.desk);
  }, []);

  // The first dashboard open on the plan: by itself, once — remembered on the server as it opens.
  React.useEffect(() => {
    if (!auto) return;
    // The cut is the screen's (a media query), so it is picked in the browser, on the next frame.
    const id = requestAnimationFrame(() => show("auto"));
    void noteCompWelcomeSeen();
    return () => cancelAnimationFrame(id);
  }, [auto, show]);

  // The top bars' button.
  React.useEffect(() => {
    const open = () => show("button");
    document.addEventListener(COMP_WELCOME_EVENT, open);
    return () => document.removeEventListener(COMP_WELCOME_EVENT, open);
  }, [show]);

  // Open: slide in, the focus on Close, and play — with sound if the browser lets it, else muted with "Tap for sound".
  React.useEffect(() => {
    if (!film) return;
    const id = requestAnimationFrame(() => {
      setOn(true);
      closeRef.current?.focus({ preventScroll: true });
    });
    const v = videoRef.current;
    if (v && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      v.muted = false;
      v.play().catch(() => {
        v.muted = true;
        setMuted(true);
        v.play().catch(() => undefined);
      });
    }
    return () => cancelAnimationFrame(id);
  }, [film]);

  const close = React.useCallback(
    (refresh = true) => {
      videoRef.current?.pause();
      setOn(false);
      setMuted(false);
      setFilm(null);
      const by = how.current;
      how.current = null;
      back.current?.focus({ preventScroll: true });
      // Opened by itself, the film held the first-estimate tour back (the layout): ask the layout again.
      if (by === "auto" && refresh) router.refresh();
    },
    [router],
  );

  const unmute = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = false;
    setMuted(false);
    if (v.paused) v.play().catch(() => undefined);
  };

  // Escape closes; Tab past the last control comes back to the first.
  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      return;
    }
    if (e.key !== "Tab" || !boxRef.current) return;
    const items = Array.from(boxRef.current.querySelectorAll<HTMLElement>("button, a[href], video[controls]"));
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  if (!film) return null;
  const phone = film === FILM.phone;
  return (
    <div className={`${s.layer} ${on ? s.on : ""}`} onKeyDown={onKeyDown} data-nest="" data-comp-welcome="">
      <div className={s.scrim} onClick={() => close()} aria-hidden="true" />
      <div className={s.box} ref={boxRef} role="dialog" aria-modal="true" aria-labelledby="cwTitle">
        <span className={s.grab} aria-hidden="true" />
        <div className={s.head}>
          <div className={s.titles}>
            <p className={s.kick}>Complimentary plan · free for 2 years</p>
            <h2 className={s.h} id="cwTitle">
              What&apos;s included in your plan
            </h2>
          </div>
          <button ref={closeRef} type="button" className={s.x} onClick={() => close()} aria-label="Close">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth={2.4} aria-hidden="true">
              <path d="M5 5l14 14M19 5L5 19" />
            </svg>
          </button>
        </div>
        <div className={s.body}>
          <div className={`${s.frame} ${phone ? s.framePhone : s.frameDesk}`}>
            <video
              ref={videoRef}
              className={s.video}
              src={film.src}
              poster={film.poster}
              controls
              playsInline
              preload="auto"
              aria-label="What's included in your Complimentary plan: proposals with your logo that clients accept online, your clients, your calendar and Financials, free for two years with no card; other tools free for seven days or as paid add-ons. 29 seconds, captions in the picture."
              onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
            />
            {muted ? (
              <button type="button" className={s.sound} onClick={unmute}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 9h4l5-4v14l-5-4H4z" />
                  <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />
                </svg>
                {phone ? "Tap for sound" : "Turn on sound"}
              </button>
            ) : null}
          </div>
        </div>
        <div className={s.foot}>
          <button type="button" className={s.quiet} onClick={() => close()}>
            Close
          </button>
          {/* The plan's first step, as the Overview's own button on this plan (dashboard-content: Manual proposal). */}
          <Link href="/dashboard/proposals/new" className={s.go} onClick={() => close(false)}>
            Create my first proposal
          </Link>
        </div>
      </div>
    </div>
  );
}
