"use client";

/* THE BLUEPRINT SHEET — the dialog the Financials page's own "Add an expense"
 * is drawn as, made into a component so the two sheets that share that page
 * (the invoice sheet, the change-order sheet) look like it instead of like
 * the older Tailwind side panel.
 *
 * Desktop: a centred box — ink border, offset shadow, the title in caps at a
 * heavy weight, a mono kicker above it, a footer band under a 1.5px rule.
 * Phone (≤768px): the same box as a bottom sheet with a grab handle, the way
 * the handheld Financials draws its own forms.
 *
 * ON THE SIDE (2026-11-18, the owner on the project page: "instead of popping
 * up on the middle of the screen and covering everything, let's just slide
 * the right side and get that working card on the right side. And you can
 * close or open"). While <SheetsOnTheSide> is on the screen (the project
 * page), every sheet — the page's own and the shell's — opens as a working
 * panel on the right on a desk-sized window: it slides in under the top bar, as
 * tall as the window, with no dimmed ground — the page beside it stays
 * readable, scrollable and usable, and where the window is wide enough the
 * page narrows to give it room (./side-panel-space). "Hide" tucks it into a
 * tab on the right edge with everything typed in it kept; the tab opens it
 * again; ✕ (or Escape) closes it. A sheet opened from inside another lies on
 * top of it, and the one under comes back when it closes. On a phone it is the
 * bottom sheet, as everywhere.
 *
 * It renders through a PORTAL to <body>, on purpose and for two reasons. The
 * blueprint pages reset margin, padding, borders and backgrounds on everything
 * under `.content` (financials.module.css: `.content *`, `.content button`),
 * which is what stripped the invoice sheet to bare <select>s and text buttons
 * when it rendered in place (owner, 2026-09-19). And its own stylesheet is
 * global and prefixed `bps-`, with the blueprint tokens restated on the root,
 * so it draws the same on the classic dashboard, the blueprint pages and the
 * handheld frame — none of which agree on which tokens are set.
 *
 * Chrome only. What goes inside (fields, buttons, logic) belongs to the caller.
 */

import * as React from "react";
import { createPortal } from "react-dom";
import { useSidePanelSpace } from "./side-panel-space";
import "./blueprint-sheet.css";

interface BlueprintSheetProps {
  open: boolean;
  onClose: () => void;
  /** Caps, heavy — "SEND AN INVOICE". */
  title?: string;
  /** The muted line under the title — the contract, the number, the one-line intent. */
  description?: string;
  children?: React.ReactNode;
  /** Sits in the footer band; a row of buttons, usually. */
  footer?: React.ReactNode;
  /** Desktop box width. The phone ignores it — the sheet is the screen's width. On the side the panel is drawn 10%
   *  bigger and this width × 1.1, held to 704px and 37% of the window, never under 640px (blueprint-sheet.css). */
  width?: string;
  /** Extra class on the box, for a caller that needs one more hook. */
  className?: string;
}

/* Where a sheet opens: in the middle (everywhere, as before) or as the working panel on the right — while a page that
 * asks for it is on the screen. Not a React context: the shell's own sheets (the repair sheet, the payments panel, a
 * sold proposal's sheet — blueprint-shell) sit outside the page's tree, and on that page they open on the side too. */
let sideScopes = 0;
const sideListeners = new Set<() => void>();
const subscribeSide = (fn: () => void) => {
  sideListeners.add(fn);
  return () => {
    sideListeners.delete(fn);
  };
};
const sideOn = () => sideScopes > 0;

/** While this is on the screen, every sheet opens as the working panel on the right, on a desk-sized window (the
 *  project page). */
export function SheetsOnTheSide({ children }: { children: React.ReactNode }) {
  React.useEffect(() => {
    sideScopes++;
    sideListeners.forEach((l) => l());
    return () => {
      sideScopes--;
      sideListeners.forEach((l) => l());
    };
  }, []);
  return <>{children}</>;
}

const DESK = "(min-width: 769px)";
const subscribeDesk = (fn: () => void) => {
  const mq = window.matchMedia(DESK);
  mq.addEventListener("change", fn);
  return () => mq.removeEventListener("change", fn);
};

export function BlueprintSheet(props: BlueprintSheetProps) {
  const side = React.useSyncExternalStore(subscribeSide, sideOn, () => false);
  // false on the server and during hydration, true once the client is up —
  // createPortal needs a document, and the sheet is closed until then anyway.
  const mounted = React.useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const desk = React.useSyncExternalStore(subscribeDesk, () => window.matchMedia(DESK).matches, () => false);
  if (!mounted || !props.open) return null;
  return side && desk ? <SidePanel {...props} /> : <CentredSheet {...props} />;
}

function CentredSheet({ onClose, title, description, children, footer, width = "min(520px, 100%)", className }: BlueprintSheetProps) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    // The page behind must not scroll under an open sheet — on a phone the
    // bottom sheet would otherwise drift with the page.
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return createPortal(
    <div className="bps" role="dialog" aria-modal="true" aria-label={title}>
      <div className="bps-bg" onClick={onClose} />
      <div className={["bps-box", className].filter(Boolean).join(" ")} style={{ ["--bps-w" as string]: width } as React.CSSProperties}>
        <div className="bps-grab" aria-hidden="true" />
        <div className="bps-head">
          <div className="bps-head-txt">
            {title ? <h2 className="bps-title">{title}</h2> : null}
            {description ? <div className="bps-sub">{description}</div> : null}
          </div>
          <button className="bps-x" type="button" onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className="bps-body">{children}</div>
        {footer ? <div className="bps-foot">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

/** The working panel on the right (see the note at the top). */
function SidePanel({ onClose, title, description, children, footer, width = "min(520px, 100%)", className }: BlueprintSheetProps) {
  const boxRef = React.useRef<HTMLDivElement>(null);
  const space = useSidePanelSpace(true, boxRef);
  const { isTop, tucked } = space;
  const shown = isTop && !tucked;

  // Escape closes the panel that is shown, and only that one: a panel under it, or one tucked away, stays.
  React.useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, onClose]);

  // Into the panel when it opens; back to what opened it when it closes (the page beside it stays usable, so
  // nothing is trapped).
  React.useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const box = boxRef.current;
    if (box && !box.contains(document.activeElement)) box.focus({ preventScroll: true });
    return () => {
      if (before && before.isConnected && typeof before.focus === "function") before.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div className={["bps", "bps--side", tucked ? "is-tucked" : "", isTop ? "" : "is-under"].filter(Boolean).join(" ")} style={{ ["--bps-w" as string]: width } as React.CSSProperties} role="dialog" aria-modal="false" aria-label={title} data-bps-side-panel>
      <div ref={boxRef} className={["bps-box", className].filter(Boolean).join(" ")} tabIndex={-1} hidden={!shown}>
        <div className="bps-head">
          <div className="bps-head-txt">
            {title ? <h2 className="bps-title">{title}</h2> : null}
            {description ? <div className="bps-sub">{description}</div> : null}
          </div>
          <div className="bps-head-acts">
            <button className="bps-tuck" type="button" onClick={space.tuck} title="Hide it — it stays open, on the right edge" data-bps-tuck>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6 6l6 6-6 6M13 6l6 6-6 6" />
              </svg>
              Hide
            </button>
            <button className="bps-x" type="button" onClick={onClose} aria-label="Close">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        </div>
        <div className="bps-body">{children}</div>
        {footer ? <div className="bps-foot">{footer}</div> : null}
      </div>
      {tucked && isTop ? (
        <button type="button" className="bps-tab" onClick={space.untuck} aria-label={`Open ${title ?? "the panel"} again`} data-bps-tab>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M18 6l-6 6 6 6M11 6l-6 6 6 6" />
          </svg>
          <span>{title ?? "Open"}</span>
        </button>
      ) : null}
    </div>,
    document.body,
  );
}
