"use client";

// THE PHONE SIGN-UP (2026-10-23, the trial's variant D, made the real /auth/register at ≤768px).
//
// WHAT IS OURS AND WHAT IS NOT. The form inside is the register page's own (RegisterContent): Google, the email, the
// code, the draft restore, the plan step, the attribution — every step, check and redirect is the page's. This file
// draws the frame around it on a phone: a bottom sheet holding the form over the live Overview (./phone-backdrop,
// loaded by the viewport switch in app/(auth)/auth/register/register-responsive.tsx), with an ink film between them.
//
// ONE TREE AT EVERY WIDTH. The frame's boxes are always in the page, so the form under them is never re-mounted when
// the switch flips: above 768px every box is `display: contents`, the handle is hidden, and the register page draws
// itself exactly as it does without the frame. Re-mounting would drop what was typed before the script arrived and
// send the form's once-per-load events twice.
//
// BEFORE THE SCRIPT (`live` false: the server's answer, and the moment before hydration). The sheet stands open with
// the whole form in it, the company name included, so step 1 posts to ./checkout without JavaScript (app/(auth)/auth/register/
// page.tsx STEP1_PRELUDE). Once live it settles to rest — unless something was typed or a field holds the focus.
//
// AT REST (owner, 2026-11-21) the handle, "7-day free trial" and the whole form — Company name, the Email | Phone
// switch, the email or the number, Start — measured to the bottom of Start; Start's lines, Google, the price plate
// and Sign in wait under it. A short phone gives up room and the heading's size so the app keeps a third of the
// screen (./register-sheet.module.css). It rests only while step 1's form is on screen with no refusal showing: the
// code screen, a restored draft, the plan step or an error open it, because what matters would be under the fold.
// It opens on a tap into a field, the keyboard's focus, a swipe up anywhere on it, or the handle; it closes with a
// swipe down on the handle, the handle, or Escape.
//
// THE KEYBOARD. Open, the field in hand and Start stay above the keyboard. Once the sheet and the keyboard have
// settled, the body scrolls by the least that shows the field and Start where it stands (keepInSight); where the
// whole form fits above the keyboard it is all shown at once, so going from one field to the next moves nothing.
// Where it cannot (a short phone in Instagram's or Facebook's browser), Start rides on the keyboard's top edge
// (sticky, --kb: the keyboard's height over the sheet) and the field in hand is kept clear of it. A box refused by
// the form's check is brought to the middle by components/auth/reveal-field, which keeps Start in sight with it
// (the body's data-reveal-keep).
//
// AN IPHONE'S KEYBOARD (2026-12-04; Instagram's and Facebook's browsers, Safari). It does not shrink the page: it
// covers its foot and, to show the field that was tapped, the phone slides the whole page up under the glass — the
// fixed layer with it. A field tapped in the resting sheet stands low on the screen, so the page was slid up by most
// of the keyboard's height, and the opened sheet's top — the heading and the fields — went off the screen's top while
// the body, already at its start, had nothing to scroll back: the person saw the foot of the sheet and no form. So
// while the keyboard is up the layer is not the page's box but the box that can be SEEN (visualViewport: its top and
// its height, written as --vv-top / --vv-h, the layer marked data-kb), and the sheet fills it. Wherever the phone
// slides the page, the sheet, the field and Start are in the glass above the keyboard. Nothing but the person closes
// the sheet: not a resize, a scroll or a field losing the focus. When the keyboard goes, the page is put back where
// it stood (the phone sometimes leaves it slid).
// And the phone is given no reason to slide the page in the first place: a finger lifted from a field of the RESTING
// sheet does not focus it where it stands, low on the screen (onTouchEndCapture) — the sheet is opened at once, and
// only then the field takes the caret, inside the same touch so the keyboard still comes, already above its line.
//
// MOTION. The sheet moves by transform only (300ms); `prefers-reduced-motion` snaps it.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import css from "./register-sheet.module.css";

/** Travel before a finger is taken from the page and given to the sheet. */
const SLOP = 8;
/** Pull that changes the sheet's state, as a share of the travel between its two heights (capped). */
const SWITCH_RATIO = 0.25;
const SWITCH_MAX = 110;
/** px/ms that switches regardless of distance — the flick. */
const FLICK = 0.5;
/** The stylesheet's travel is 0.3s; inline styles are handed back a frame after that. */
const SETTLE_MS = 340;

const STEP1_FORM = "#step1:not(.is-hidden) #step1Form";
/** Room kept between the field / Start and the edge of what can be seen (the keyboard's top, the sheet's top). */
const KEEP_ROOM = 6;
/** The keyboard and the sheet are let to settle this long (no new focus, resize or scroll) before the body moves. */
const KEEP_MS = 160;
const START = `${STEP1_FORM} [type="submit"]`;
const PEEK_TRANSFORM = "translateY(calc(100% - var(--peek-h) - var(--msheet-foot-pad-y) - var(--msheet-safe-b)))";

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Typed into step 1 before the script arrived (the page's prelude notes it), or a field of it holds the focus. */
function startedBeforeLive(): boolean {
  if (typeof window === "undefined") return false;
  const pre = (window as Window & { __jfStep1?: { typedAt: number } }).__jfStep1;
  const active = document.activeElement;
  return Boolean(pre?.typedAt) || Boolean(active instanceof HTMLElement && active.closest("#step1Form"));
}

/** Inputs a tap does not put a caret in. */
const NOT_TYPED = new Set(["checkbox", "radio", "hidden", "button", "submit", "reset", "file", "range", "color", "image"]);

/** A keyboard, not a browser's bar: the page's height less what can be seen of it, past this. */
const KB_MIN = 120;

/** The layer is the box that can be seen while a keyboard covers the page's foot (see AN IPHONE'S KEYBOARD above);
 *  the page's own box again once it has gone. Says whether a keyboard is up. */
function fitLayer(layer: HTMLElement | null): boolean {
  const vv = window.visualViewport;
  if (!layer || !vv) return false;
  const up = window.innerHeight - vv.height > KB_MIN;
  if (up) {
    layer.style.setProperty("--vv-top", `${Math.max(0, Math.round(vv.offsetTop))}px`);
    layer.style.setProperty("--vv-h", `${Math.round(vv.height)}px`);
    layer.dataset.kb = "";
  } else if (layer.dataset.kb !== undefined) {
    delete layer.dataset.kb;
    layer.style.removeProperty("--vv-top");
    layer.style.removeProperty("--vv-h");
  }
  return up;
}

/** How much of the sheet the keyboard still covers: the layer's bottom less the bottom of what can be seen. 0 once the
 *  layer is fitted to what can be seen, and where the browser shrinks the page for the keyboard instead (Android's
 *  in-app web views). */
function keyboardOver(layer: HTMLElement | null): number {
  const vv = window.visualViewport;
  if (!vv) return 0;
  const bottom = layer ? layer.getBoundingClientRect().bottom : window.innerHeight;
  return Math.max(0, Math.round(bottom - vv.offsetTop - vv.height));
}

/** Where Start stands in the form's flow, not where the sticky rule may be holding it (read with that rule off). */
function inFlow(el: HTMLElement): DOMRect {
  const held = el.style.position;
  el.style.position = "static";
  const r = el.getBoundingClientRect();
  el.style.position = held;
  return r;
}

/** The focused field of step 1 and Start in what can be seen above the keyboard, by the least scroll of the body.
 *  Start is read where it stands in the form (not where it rides): when it fits there, the whole form is put in
 *  sight at once; when it does not, it rides on the keyboard and the field is kept clear of it. */
function keepInSight(body: HTMLElement, smooth: boolean): void {
  const field = document.activeElement;
  if (!(field instanceof HTMLInputElement) || !body.contains(field) || !field.closest(STEP1_FORM)) return;
  const start = body.querySelector<HTMLElement>(START);
  const vv = window.visualViewport;
  const b = body.getBoundingClientRect();
  const top = Math.max(b.top, vv ? vv.offsetTop : 0) + KEEP_ROOM;
  const bottom = Math.min(b.bottom, vv ? vv.offsetTop + vv.height : window.innerHeight) - KEEP_ROOM;
  const f = (field.closest<HTMLElement>(".fld") ?? field).getBoundingClientRect();
  let s = { top: f.bottom, bottom: f.bottom };
  if (start) {
    const r = inFlow(start);
    s = { top: r.top, bottom: r.bottom };
  }
  let delta = f.top < top ? f.top - top : Math.min(Math.max(0, s.bottom - bottom, f.bottom - bottom), f.top - top);
  // Start still under the line rides on it: the field must clear it as well.
  if (s.bottom - delta > bottom) {
    const line = bottom - (s.bottom - s.top) - KEEP_ROOM;
    if (f.bottom - delta > line) delta = Math.min(f.bottom - line, f.top - top);
  }
  if (Math.abs(delta) < 2) return;
  body.scrollBy({ top: delta, behavior: smooth ? "smooth" : "auto" });
}

type Drag = { id: number; startY: number; lastY: number; lastT: number; velocity: number; from: "peek" | "open"; active: boolean; travel: number };

export function RegisterSheet({ live, backdrop, children }: { live: boolean; backdrop: ReactNode; children: ReactNode }) {
  const sheetRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const dragged = useRef(false);
  const settle = useRef<number | null>(null);
  /* Where the page stood when the sheet was last touched: put back when the keyboard goes. */
  const pageY = useRef(0);
  const [state, setState] = useState<"peek" | "open">(() => (startedBeforeLive() ? "open" : "peek"));
  /* Whether the sheet may rest: step 1's form on screen, no refusal showing, not the plan step. */
  const [canPeek, setCanPeek] = useState(true);
  const shown = live && canPeek ? state : "open";

  /* ── may it rest? and how tall is it at rest? ────────────────────────────────────────────────────────────── */
  const measure = useCallback(() => {
    const body = bodyRef.current;
    const sheet = sheetRef.current;
    if (!body || !sheet) return;
    const form = body.querySelector<HTMLElement>(STEP1_FORM);
    const refused = body.querySelector("#err1:not(.is-hidden)");
    const plan = body.querySelector(".auth.is-gone");
    setCanPeek(Boolean(form) && !refused && !plan);
    const submit = form?.querySelector<HTMLElement>('[type="submit"]');
    if (!submit || sheet.dataset.state !== "peek") return;
    const top = sheet.getBoundingClientRect().top - body.scrollTop;
    sheet.style.setProperty("--peek-h", `${Math.ceil(submit.getBoundingClientRect().bottom - top)}px`);
  }, []);

  useEffect(() => {
    const body = bodyRef.current;
    if (!live || !body) return;
    let raf = 0;
    const soon = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measure);
    };
    soon();
    const mo = new MutationObserver(soon);
    mo.observe(body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
    const ro = new ResizeObserver(soon);
    ro.observe(body);
    window.addEventListener("resize", soon);
    return () => {
      cancelAnimationFrame(raf);
      mo.disconnect();
      ro.disconnect();
      window.removeEventListener("resize", soon);
    };
  }, [live, measure]);

  // Entering rest: measured in the resting layout, from the top of the form, before the frame is painted.
  useLayoutEffect(() => {
    if (shown !== "peek") return;
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
    measure();
  }, [shown, measure]);

  useEffect(() => () => {
    if (settle.current !== null) window.clearTimeout(settle.current);
  }, []);

  /* ── the keyboard: the field in hand and Start above it, once things have settled ─────────────────────────── */
  useEffect(() => {
    const body = bodyRef.current;
    const sheet = sheetRef.current;
    if (!live || shown !== "open" || !body || !sheet) return;
    const vv = window.visualViewport;
    const layer = sheet.parentElement;
    let t: number | null = null;
    let wasUp = false;
    const run = () => {
      t = null;
      keepInSight(body, !reducedMotion());
    };
    // The keyboard's height for the sticky rule, and whether Start is riding on it now (the stylesheet backs it then).
    const ride = () => {
      const up = fitLayer(layer);
      // The keyboard has gone: the page back where it stood, if the phone left it slid.
      if (wasUp && !up && Math.abs(window.scrollY - pageY.current) > 1) window.scrollTo(window.scrollX, pageY.current);
      wasUp = up;
      sheet.style.setProperty("--kb", `${keyboardOver(layer)}px`);
      const start = body.querySelector<HTMLElement>(START);
      const riding = Boolean(start) && Math.abs(start!.getBoundingClientRect().top - inFlow(start!).top) > 1;
      if (riding) sheet.dataset.riding = "";
      else delete sheet.dataset.riding;
    };
    const soon = () => {
      ride();
      if (t !== null) window.clearTimeout(t);
      t = window.setTimeout(run, KEEP_MS);
    };
    // A scroll (the browser's own, a reveal's, ours) only puts off a pending look; one the person makes is theirs.
    const later = () => {
      ride();
      if (t !== null) soon();
    };
    const moved = (e: TransitionEvent) => {
      if (e.target === sheet && e.propertyName === "transform") soon();
    };
    body.addEventListener("focusin", soon);
    body.addEventListener("scroll", later, { passive: true });
    sheet.addEventListener("transitionend", moved);
    vv?.addEventListener("resize", soon);
    vv?.addEventListener("scroll", later);
    soon();
    return () => {
      if (t !== null) window.clearTimeout(t);
      body.removeEventListener("focusin", soon);
      body.removeEventListener("scroll", later);
      sheet.removeEventListener("transitionend", moved);
      vv?.removeEventListener("resize", soon);
      vv?.removeEventListener("scroll", later);
      sheet.style.removeProperty("--kb");
      delete sheet.dataset.riding;
      // Sent to rest with the keyboard up: it goes after this, and the page is put back then.
      if (wasUp) {
        const y = pageY.current;
        window.setTimeout(() => {
          if (Math.abs(window.scrollY - y) > 1) window.scrollTo(window.scrollX, y);
        }, 400);
      }
      if (layer) {
        delete layer.dataset.kb;
        layer.style.removeProperty("--vv-top");
        layer.style.removeProperty("--vv-h");
      }
    };
  }, [live, shown]);

  const open = useCallback(() => setState("open"), []);
  const rest = useCallback(() => {
    const active = document.activeElement;
    // The keyboard goes with it: a focused field would hold the keyboard up over a resting sheet.
    if (active instanceof HTMLElement && sheetRef.current?.contains(active)) active.blur();
    setState("peek");
  }, []);

  /* ── a tap into a field, the keyboard's focus, the handle, Escape ──────────────────────────────────────────── */
  const onFocusCapture = useCallback(
    (e: React.FocusEvent) => {
      if (!live || shown !== "peek") return;
      const t = e.target;
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) open();
    },
    [live, shown, open],
  );

  /* A finger lifted from a field of the resting sheet (see AN IPHONE'S KEYBOARD above): open first, the caret after. */
  const onTouchEndCapture = useCallback(
    (e: React.TouchEvent) => {
      if (!live || shown !== "peek" || drag.current?.active) return;
      const t = e.target;
      const sheet = sheetRef.current;
      if (!sheet || !(t instanceof HTMLInputElement) || t.disabled || NOT_TYPED.has(t.type)) return;
      e.preventDefault();
      sheet.style.transition = "none";
      sheet.style.transform = "translateY(0px)";
      void sheet.offsetHeight;
      t.focus({ preventScroll: true });
      setState("open");
      if (settle.current !== null) window.clearTimeout(settle.current);
      settle.current = window.setTimeout(() => {
        settle.current = null;
        sheet.style.transform = "";
        sheet.style.transition = "";
      }, 60);
    },
    [live, shown],
  );

  const onClickCapture = useCallback(
    (e: React.MouseEvent) => {
      if (dragged.current) {
        // A pull that ended over a button is not a press of it.
        dragged.current = false;
        e.preventDefault();
        e.stopPropagation();
      }
      /* Start at rest goes to the form as pressed: every box is in sight. A box left empty or wrong is the form's
         check's (passwordless-step checkFields): framed red, its line under it, the caret — the focus opens the sheet
         (above) and reveal-field brings the box to the middle above the keyboard, Start kept in sight. A form that is
         right goes on without the sheet moving. */
    },
    [],
  );

  useEffect(() => {
    if (!live || shown !== "open" || !canPeek) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") rest();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [live, shown, canPeek, rest]);

  /* ── the pull: up from rest anywhere on the sheet, down from open on the handle ──────────────────────────── */
  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      dragged.current = false;
      // No keyboard yet (a tap comes before the focus): where the page stands now is where it is put back.
      const vv = window.visualViewport;
      if (!vv || window.innerHeight - vv.height <= KB_MIN) pageY.current = window.scrollY;
      if (!live || !canPeek) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const fromHandle = e.target instanceof Element && Boolean(e.target.closest("[data-sheet-handle]"));
      if (shown === "open" && !fromHandle) return;
      const sheet = sheetRef.current;
      if (!sheet) return;
      const h = sheet.getBoundingClientRect().height;
      const peekShift = h - (parseFloat(sheet.style.getPropertyValue("--peek-h")) || h * 0.45);
      drag.current = { id: e.pointerId, startY: e.clientY, lastY: e.clientY, lastT: e.timeStamp, velocity: 0, from: shown, active: false, travel: Math.max(1, peekShift) };
    },
    [live, canPeek, shown],
  );

  const onPointerMove = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const g = drag.current;
    const sheet = sheetRef.current;
    if (!g || !sheet || g.id !== e.pointerId) return;
    const dy = e.clientY - g.startY;
    const dt = e.timeStamp - g.lastT;
    if (dt > 0) g.velocity = (e.clientY - g.lastY) / dt;
    g.lastY = e.clientY;
    g.lastT = e.timeStamp;
    if (!g.active) {
      // Resting: only up is the sheet's. Open: only down.
      if (g.from === "peek" ? dy > SLOP : dy < -SLOP) {
        drag.current = null;
        return;
      }
      if (Math.abs(dy) <= SLOP) return;
      g.active = true;
      try {
        sheet.setPointerCapture(e.pointerId);
      } catch {
        /* released already */
      }
      sheet.style.transition = "none";
    }
    const y = g.from === "peek" ? Math.min(g.travel, Math.max(0, g.travel + dy)) : Math.min(g.travel, Math.max(0, dy));
    sheet.style.transform = `translateY(${y}px)`;
  }, []);

  const finish = useCallback((e: React.PointerEvent<HTMLElement>, cancelled: boolean) => {
    const g = drag.current;
    const sheet = sheetRef.current;
    if (!g || g.id !== e.pointerId) return;
    drag.current = null;
    if (!sheet || !g.active) return;
    try {
      sheet.releasePointerCapture(e.pointerId);
    } catch {
      /* released already */
    }
    dragged.current = true;
    const dy = e.clientY - g.startY;
    const far = Math.abs(dy) > Math.min(SWITCH_MAX, g.travel * SWITCH_RATIO);
    const flicked = g.from === "peek" ? g.velocity < -FLICK : g.velocity > FLICK;
    const go = !cancelled && (far || flicked) ? (g.from === "peek" ? "open" : "peek") : g.from;
    if (go === "peek" && g.from === "open") {
      const active = document.activeElement;
      if (active instanceof HTMLElement && sheet.contains(active)) active.blur();
    }
    if (reducedMotion()) {
      sheet.style.transition = "";
      sheet.style.transform = "";
      setState(go);
      return;
    }
    // Travel runs from where the finger left it to where it is going; the class takes over once it has arrived.
    sheet.style.transition = "";
    sheet.style.transform = go === "open" ? "translateY(0px)" : PEEK_TRANSFORM;
    setState(go);
    if (settle.current !== null) window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      settle.current = null;
      sheet.style.transform = "";
    }, SETTLE_MS);
  }, []);

  return (
    <div className={css.root} data-sheet={shown} data-live={live ? "" : undefined}>
      {backdrop}
      <div className={css.film} />
      <div className={css.layer}>
        <section
          ref={sheetRef}
          className={css.sheet}
          data-state={shown}
          aria-label="Create your JobFlex account"
          onFocusCapture={onFocusCapture}
          onClickCapture={onClickCapture}
          onTouchEndCapture={onTouchEndCapture}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(e) => finish(e, false)}
          onPointerCancel={(e) => finish(e, true)}
        >
          <button
            type="button"
            className={css.grab}
            data-sheet-handle=""
            aria-expanded={shown === "open"}
            aria-label={shown === "open" ? "Show less of the form" : "Show the whole form"}
            disabled={!live || !canPeek}
            onClick={() => (shown === "open" ? rest() : open())}
          />
          <div ref={bodyRef} className={css.body} data-reveal-keep={START}>
            {children}
          </div>
        </section>
      </div>
    </div>
  );
}
