"use client";

// THE BELL — the shell's notification surface.
//
// It used to have no feed at all: the button opened the command palette and the
// `.bell-dot` was a static CSS dot no code ever toggled, so it advertised unread
// notifications permanently. Meanwhile the only real feed in the codebase
// (`recentNotifications`) was mounted solely by the LEGACY (dashboard) topbar —
// which no promoted route renders — and was `requireManager()`-gated, so a
// worker could never have reached it even if it had been wired here.
//
// This panel calls `notificationFeed()`, which answers per role: the org
// activity stream for the office, and their OWN schedule for a field worker —
// the jobs and appointments they have been put on.
//
// Hand-rolled, per the house rule (no Radix). It reads ONCE on mount — the dot
// cannot be truthful otherwise — and again on each open, so a panel left shut
// still tells you something arrived without polling for it. The unread dot is
// "items newer than the last time this person opened the bell", kept in
// localStorage: honest without a read-state column, and it never advertises
// unread mail that does not exist, which is exactly what the old static dot did.
//
// ON A PHONE (owner, 2026-12-03) the panel is a modal: the page behind darkens
// and blurs, the head carries a 44px ×, the page under it is locked, and ×, a
// tap on the dim or Escape closes it and hands focus back to the bell. The desk
// keeps the anchored dropdown (no dim, no ×). The panel is therefore portalled,
// never drawn inside the host's header: every host bar is a z-index 30 stacking
// context, and a scrim painted there sat UNDER the support plate, the
// Operator's dial and the drawer (overlay-layer.tsx has the history).
//   · desk → <OverlayPortal>, the shell's layer, so it stays under FLUID SCALE
//     at the same coordinates it had in the header;
//   · phone → <body>. Zoom is 1 at that width (shell-behavior READABLE_SCALE),
//     and the handheld frames are their own z-index 20 stacking contexts, so a
//     layer inside one would still paint under what floats outside it (the
//     Advisor's button). On <body> the dim covers the whole screen.

import * as React from "react";
import { createPortal } from "react-dom";
import { notificationFeed, type NotificationItem } from "@/actions/notifications";
import { Who } from "@/components/v3/who/who";
import { OverlayPortal } from "./overlay-layer";
import "./notification-bell.css";

const SEEN_KEY = "jf.bell.seenAt";

/** The handheld width — the same ≤768px line as the viewport switch and the stylesheet. */
const PHONE = "(max-width: 768px)";
/** What Tab can reach inside the phone panel (the × and the rows). */
const BELL_FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Where the open panel renders: <body> on a phone, the shell's overlay layer on a desk. */
function BellPortal({ phone, children }: { phone: boolean; children: React.ReactNode }) {
  if (phone) return typeof document === "undefined" ? null : createPortal(children, document.body);
  return <OverlayPortal>{children}</OverlayPortal>;
}

function readSeenAt(): number {
  if (typeof localStorage === "undefined") return 0;
  const raw = Number(localStorage.getItem(SEEN_KEY));
  return Number.isFinite(raw) ? raw : 0;
}

/** "just now" / "4h ago" / "Aug 12" — the same voice the lists use. */
function ago(d: Date): string {
  const ms = Date.now() - d.getTime();
  if (ms < 0) return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function NotificationBell({
  buttonClassName = "icon-btn",

  iconClassName = "ic",
}: {
  /** The host shell's icon-button class. The desktop topbar's chrome is global
   *  (`icon-btn`); the handheld shells style theirs with CSS modules, so they
   *  pass their own hashed names. */
  buttonClassName?: string;

  /** Likewise for the icon. A module-scoped `.ic` is what sizes the glyph on
   *  the handheld surfaces; passing the global string there rendered the bell
   *  as a full-size black slab, because nothing matched and the SVG fell back
   *  to its intrinsic size and default fill. The inline attributes below are
   *  the belt to that braces. */
  iconClassName?: string;
} = {}) {
  const [open, setOpen] = React.useState(false);
  const [items, setItems] = React.useState<NotificationItem[] | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [newest, setNewest] = React.useState(0);
  const [seenAt, setSeenAt] = React.useState(0);
  const [popTop, setPopTop] = React.useState(72);
  const [popRight, setPopRight] = React.useState(16);
  // Read once at open: a phone gets the modal (dim, ×, scroll lock, <body>).
  const [phone, setPhone] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);
  // The portalled layer (dim + panel): outside the bell's wrapper in the DOM,
  // so a press inside it must not count as "outside".
  const layerRef = React.useRef<HTMLDivElement>(null);
  const popRef = React.useRef<HTMLDivElement>(null);
  const btnRef = React.useRef<HTMLButtonElement>(null);
  const titleId = React.useId();

  // ×, the dim and Escape: shut, and give the keyboard back to the bell.
  const close = React.useCallback(() => {
    setOpen(false);
    btnRef.current?.focus({ preventScroll: true });
  }, []);

  const load = React.useCallback(async (showSpinner: boolean) => {
    if (showSpinner) setLoading(true);
    try {
      const rows = await notificationFeed();
      setItems(rows);
      setNewest(rows.length ? Math.max(...rows.map((r) => new Date(r.createdAt).getTime())) : 0);
    } catch {
      // A role with no feed, or a dropped connection. An empty panel that says
      // so beats an error dialog over a bell.
      setItems([]);
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, []);

  // One quiet read on mount, so the dot can be truthful before the first open.
  // Everything is set from an async continuation rather than the effect body:
  // localStorage does not exist on the server, so the seen stamp cannot be a
  // lazy useState initializer without a hydration mismatch.
  React.useEffect(() => {
    let alive = true;
    void (async () => {
      const seen = readSeenAt();
      let rows: NotificationItem[] = [];
      try {
        rows = await notificationFeed();
      } catch {
        rows = [];
      }
      if (!alive) return;
      setSeenAt(seen);
      setItems(rows);
      setNewest(rows.length ? Math.max(...rows.map((r) => new Date(r.createdAt).getTime())) : 0);
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Outside click + Escape. "Outside" is outside BOTH the bell and the
  // portalled layer. The phone's dim is inside the layer, so a tap on it
  // closes through its own click — the tap's last event — and never on
  // mousedown, which would let the tap land on the link under the dim.
  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!rootRef.current?.contains(t) && !layerRef.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

  // While open: the keyboard and a screen reader land in the panel. On a phone
  // the page under the dim is held still, as under the house sheets
  // (BlueprintSheet's CentredSheet), and the panel keeps its aria-modal
  // promise in code (as the support composer does): Tab wraps between its
  // first and last control, and focus that lands under the dim is pulled back.
  React.useEffect(() => {
    if (!open) return;
    popRef.current?.focus({ preventScroll: true });
    if (!phone) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const controls = (): HTMLElement[] =>
      Array.from(popRef.current?.querySelectorAll<HTMLElement>(BELL_FOCUSABLE) ?? []).filter(
        (el) => el.getClientRects().length > 0,
      );
    const onFocusIn = (e: FocusEvent) => {
      const panel = popRef.current;
      if (!panel || panel.contains(e.target as Node | null)) return;
      (controls()[0] ?? panel).focus({ preventScroll: true });
    };
    const onTab = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const list = controls();
      if (!list.length) return;
      const first = list[0];
      const last = list[list.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === popRef.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("keydown", onTab);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("keydown", onTab);
    };
  }, [open, phone]);

  // How many rows arrived since this viewer last opened the panel. The badge
  // shows the number rather than a dot (owner call, 2026-09-03) — "something
  // happened" is less useful than "three things happened", and the same figure
  // is what the Hire & Work post counters are showing.
  const unreadCount = (items ?? []).reduce(
    (n, i) => (new Date(i.createdAt).getTime() > seenAt ? n + 1 : n),
    0,
  );
  const unread = unreadCount > 0 && newest > seenAt && newest > 0;

  function toggle() {
    const next = !open;
    setOpen(next);
    if (!next) return;
    setPhone(window.matchMedia(PHONE).matches);
    // Anchor the panel to the REAL bar edge, measured at open time. The old
    // stylesheet hardcoded the offsets (top: 62px on handhelds; the button's
    // bottom + 10 on desktop) and both landed 1–2px inside the bar — worse on
    // phones whose safe-area inset makes the bar taller — so the bar's bottom
    // border visibly overlapped the panel. The bar is the nearest <header> /
    // .topbar; falling back to the button keeps a detached bell working.
    const btn = rootRef.current;
    if (btn) {
      const bar = btn.closest("header, .topbar");
      const anchor = Math.max(
        btn.getBoundingClientRect().bottom,
        bar ? bar.getBoundingClientRect().bottom : 0,
      );
      setPopTop(Math.round(anchor) + 10);
      setPopRight(Math.max(12, Math.round(window.innerWidth - btn.getBoundingClientRect().right)));
    }
    void load(true);
    // Opening IS reading — stamp now so the dot clears and stays cleared.
    const stamp = Date.now();
    setSeenAt(stamp);
    try {
      localStorage.setItem(SEEN_KEY, String(stamp));
    } catch {
      /* private mode — the dot just stays until reload */
    }
  }

  return (
    <div className="bell-wrap" ref={rootRef}>
      <button
        className={buttonClassName}
        type="button"
        title="Notifications"
        aria-label={
          unread
            ? `Notifications — ${unreadCount} new`
            : "Notifications"
        }
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={toggle}
        ref={btnRef}
      >
        <svg
          className={iconClassName}
          width={18}
          height={18}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <use href="#i-bell" />
        </svg>
        {unread && (
          <span className="bell-n" aria-hidden="true">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <BellPortal phone={phone}>
          {/* `display: contents` — on a handheld frame the host is a grid, and
              a box here would become a grid item. `data-nest` steps the page
              roots' margin/padding reset around it (CLAUDE.md, prod build). */}
          <div className="bell-layer" data-nest="" ref={layerRef}>
            {/* The phone's dim (hidden on a desk). A tap on it is a close. */}
            <div className="bell-scrim" aria-hidden="true" onClick={close} />
            <div
              ref={popRef}
              className="bell-pop"
              role="dialog"
              aria-modal={phone ? true : undefined}
              aria-labelledby={titleId}
              tabIndex={-1}
              style={{ "--bell-top": `${popTop}px`, "--bell-right": `${popRight}px` } as React.CSSProperties}
            >
              <div className="bell-head">
                <h2 className="bell-title" id={titleId}>
                  Notifications
                </h2>
                {/* Phone only (the stylesheet hides it on a desk); the path is BlueprintSheet's. */}
                <button type="button" className="bell-x" aria-label="Close notifications" onClick={close}>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              </div>
              <div className="bell-body">
                {loading && items === null ? (
                  <div className="bell-empty">Loading…</div>
                ) : !items || items.length === 0 ? (
                  <div className="bell-empty">Nothing yet. New work lands here.</div>
                ) : (
                  items.map((n) => {
                    const at = new Date(n.createdAt);
                    const row = (
                      <>
                        <span className="bell-kind">{n.kind.replace(/_/g, " ").toLowerCase()}</span>
                        <span className="bell-sum">{n.summary}</span>
                        {n.actor ? <Who who={n.actor} compact className="bell-who" /> : null}
                        <span className="bell-when">{ago(at)}</span>
                      </>
                    );
                    return n.href ? (
                      <a className="bell-row" key={n.id} href={n.href}>
                        {row}
                      </a>
                    ) : (
                      <div className="bell-row" key={n.id}>
                        {row}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </BellPortal>
      )}
    </div>
  );
}
