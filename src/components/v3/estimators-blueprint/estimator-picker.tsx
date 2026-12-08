"use client";

// Estimator picker — the "New Estimate" dialog.
//
// VERBATIM PORT of `jobflex-estimator-picker-blueprint (10).html`. The mockup's
// own sidebar, topbar, `.content` wrapper and the whole Overview page under the
// dialog were DROPPED, not forked: this component mounts inside blueprint-shell
// (and inside MobileNav on handheld), both of which already render that chrome.
// See estimators-global.css for the full drop list and the shell-vs-source
// token check. Only the `.estp*` block, and the four document-level rules that
// reach into it, were carried across.
//
// Mounted ONCE in each shell, beside the command palette, for the same
// reason: it is reachable from the topbar on every page, so it belongs to the
// chrome rather than to any one route. It opens on the `jf:estimator-picker`
// document event, which is the pattern the ⌘K palette already established —
// the topbar button stays a dumb dispatcher and does not have to own state or
// reach across the tree for it.
//
// It replaced a /dashboard/estimators PAGE and its sidebar item. Choosing an
// engine is a decision you make on the way to somewhere, not a destination you
// navigate to and look at, so it costs a click from wherever you already are
// instead of a page load and a trip back.
//
// Styling lives in estimators-global.css, NOT in estimators.module.css: this
// renders outside `.content`, and the module's `.bp` class is only applied
// while an /dashboard/estimators* route is on screen. A dialog reachable from
// every page cannot depend on one page's stylesheet being active.
//
// THE CARDS ARE THE SIDEBAR'S TOOLS (owner, 2026-12-03): every estimator the
// sidebar draws for this person is a card, by the sidebar's own rule; two to a
// row on a phone so the sheet stays short.
//
// A CARD WEARS A PICTURE, NOT AN ICON (owner, 2026-12-05 — "image specifically
// aren't supposed to be icons … more specific, realistic, so it wouldn't look
// like scribbles"). A plate is back on top of each card, as it was before
// 2026-12-03, but the drawing on it is new: a solid picture of the thing the
// estimator works on (estimator-art.tsx), not the thin annotated line-work that
// read as the same blue noise. The sidebar icon on a colour square, which stood
// there for two days, is gone. The tool's colour (`data-tone`) is the plate's
// colour; the offset a card lifts onto is ink (owner, 2026-12-05).

import { isEditionOpen } from "@/lib/editions";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { canOpen, flattenNavItems, navItemByHref, navSectionsFor } from "@/components/v3/blueprint-shell/nav-map";
import { useNavHidden, useNavLocked, useNavRole, useNavView } from "@/components/v3/blueprint-shell/nav-role";
import { clearFiling, writeFiling, type Filing } from "@/lib/filingCookie";
import { EstimatorArt } from "./estimator-art";
import { ENGINES, type Engine } from "./estimators-data";

// Split once at module scope — the roster is a constant, so there is nothing
// for the component to recompute on a render or memoise. "soon" engines (Deck
// Studio) sit in the catalogue order with the live ones; the picker decides per
// account what each of them is.
const catalogue = ENGINES.filter((e): e is Extract<Engine, { status: "active" | "soon" }> => e.status !== "queued");
const queued = ENGINES.filter((e) => e.status === "queued");
/* THE DECK STUDIO (2026-10-11, lib/editions; a card since 2026-10-15). Not sold yet: the way to add it once
   it is (EDITION_OPEN.deck), named and dimmed until then. */
const DECK_ADD_HREF = "/dashboard/upgrade?edition=deck";

/** How a card behaves for this account: open it; open it as an admin's preview; add the
 *  edition; or name it, dimmed, as coming soon. */
type CardMode = "open" | "preview" | "add" | "soon";
type Card = { engine: Extract<Engine, { status: "active" | "soon" }>; mode: CardMode };

/** COLUMNS (2026-10-15; 2026-12-03). Two columns of eight made a dialog taller
 *  than a laptop screen, so on a desk the catalogue goes three or four across —
 *  whichever leaves the shorter last row, four on a tie (the shorter dialog):
 *  9 → 3×3, 10 → 4+4+2, 11 → 4+4+3. Up to four cards stay two across (a lone
 *  three sits in one row). The cards are tiles of one size, so a short last row
 *  simply ends — no card is stretched to fill it any more. Narrower desks show
 *  three across at most (≤1100px) and the handheld sheet two (≤768px). */
function columnsFor(count: number): number {
  if (count === 3) return 3;
  if (count <= 4) return 2;
  const gap = (cols: number) => (cols - (count % cols)) % cols;
  return gap(3) < gap(4) ? 3 : 4;
}

/** The card's tool colour: its sidebar row's (nav-map), or the engine's own
 *  `mark` where it has no row (Manual). The icon beside it is no longer drawn on
 *  the card (2026-12-05). Read once — the roster and the map are both constants. */
function markOf(engine: Engine): { icon: string; tone: string } {
  if (engine.mark) return engine.mark;
  const row = engine.href ? navItemByHref(engine.href) : undefined;
  return { icon: row?.icon ?? "i-file", tone: row?.tool?.tone ?? "ink" };
}
const MARK = new Map(catalogue.map((e) => [e.id, markOf(e)]));

/** Exit duration — the source's `reduce ? 0 : 190`. */
const EXIT_MS = 190;

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function EstimatorPicker() {
  const router = useRouter();
  // The engines this role can actually open. Both topbars already hide their
  // New Estimate button when this comes back empty, so in practice the dialog
  // never opens on nothing — but the filter lives HERE as well, because the
  // dialog is also opened from a client record's own "New proposal" button, and
  // a card that routes somewhere the gate bounces is worse than an absent one.
  const role = useNavRole();
  const locked = useNavLocked();
  const hidden = useNavHidden();
  const view = useNavView();
  // Set when the dialog is opened FROM a client's record, cleared otherwise.
  // The topbar's New Estimate button opens the picker with no client, and a
  // client id left over from a previous open would silently attach the wrong
  // homeowner to the next estimate anybody started from anywhere in the app.
  // Since 2026-09-18 a project can ride along too ("New proposal" on a project
  // page): whichever engine is chosen files its proposal there.
  const [filing, setFiling] = useState<Filing | null>(null);
  // THE SIDEBAR'S RULE (owner, 2026-12-03): the addresses this person's sidebar
  // draws — the same navSectionsFor call, the same role, plan lock, hidden pages
  // and view. A `listed` tool (Design Studio, Wood Studio, Yard and Lawn Works)
  // is a card only when its row is among them; with no view.tools (a failed
  // read, no provider) none is — fail-closed, exactly as the sidebar.
  const sidebar = useMemo(
    () => new Set(navSectionsFor(role, locked, hidden, view).flatMap((s) => flattenNavItems(s.items)).map((i) => i.href)),
    [role, locked, hidden, view],
  );
  // One list in catalogue order. A live engine opens; a "soon" one (Deck Studio)
  // opens for the edition's buyers (view.unlocked), opens as a Preview for the
  // admins who test it (view.preview), is the way to add it once it is sold, and
  // otherwise is named and dimmed. A role that cannot reach the page gets no card.
  // Opened with a client or a project, a tool that makes no proposal (Wood
  // Studio) is left out — it would drop the filing the person chose.
  const cards = useMemo<Card[]>(
    () =>
      catalogue
        .filter((engine) => !engine.listed || sidebar.has(engine.href))
        .filter((engine) => !(engine.filesNothing && filing))
        .filter((engine) => canOpen(role, engine.href, locked))
        .map((engine): Card => {
          if (engine.status === "active" || view.unlocked.includes(engine.href)) return { engine, mode: "open" };
          if (view.preview?.includes(engine.href)) return { engine, mode: "preview" };
          return { engine, mode: engine.id === "deck" && isEditionOpen("deck") ? "add" : "soon" };
        }),
    [role, locked, view, sidebar, filing],
  );
  const ready = cards.filter((c) => c.mode === "open" || c.mode === "preview").length;
  const soon = cards.length - ready;
  const cols = columnsFor(cards.length);
  // Two flags because the source has two classes. `open` drives the `hidden`
  // attribute (`.estp[hidden] { display: none }`); `on` is added a frame later
  // so the enter transition has a start state to leave from — the source's
  // double-requestAnimationFrame, kept.
  const [open, setOpen] = useState(false);
  const [on, setOn] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  // Whatever had focus when the dialog opened — almost always the topbar's
  // New Estimate button. Focus goes back there on close, so dismissing does not
  // dump the user at the top of the document.
  const returnRef = useRef<HTMLElement | null>(null);
  const exitTimer = useRef<number | null>(null);

  const close = useCallback(() => {
    setLeaving(true);
    setOn(false);
    if (exitTimer.current) window.clearTimeout(exitTimer.current);
    exitTimer.current = window.setTimeout(
      () => {
        setOpen(false);
        setLeaving(false);
        returnRef.current?.focus();
        returnRef.current = null;
      },
      prefersReducedMotion() ? 0 : EXIT_MS,
    );
  }, []);

  useEffect(() => {
    function onOpen(e: Event) {
      returnRef.current = document.activeElement as HTMLElement | null;
      if (exitTimer.current) window.clearTimeout(exitTimer.current);
      // The detail is optional and read defensively: the topbar dispatches a
      // plain Event, a client record or a project a CustomEvent.
      const detail = (e as CustomEvent<Filing | undefined>).detail;
      setFiling(detail && (detail.clientId || detail.projectId) ? detail : null);
      setLeaving(false);
      setOpen(true);
    }
    document.addEventListener("jf:estimator-picker", onOpen);
    return () => document.removeEventListener("jf:estimator-picker", onOpen);
  }, []);

  // The source's rAF(rAF(add .on; focus first card)).
  useEffect(() => {
    if (!open || leaving) return;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        setOn(true);
        // The first card that can be pressed — a "Coming soon" card is not one.
        boxRef.current?.querySelector<HTMLElement>("button.estp-card, a.estp-card")?.focus();
      });
    });
    return () => {
      cancelAnimationFrame(outer);
      if (inner) cancelAnimationFrame(inner);
    };
  }, [open, leaving]);

  useEffect(() => {
    if (!open || leaving) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        // Not in the source, which has no competing handler. Kept because the
        // handheld shell binds its own Escape for the nav drawer, and one key
        // press should not dismiss two things.
        e.stopPropagation();
        close();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, leaving, close]);

  useEffect(
    () => () => {
      if (exitTimer.current) window.clearTimeout(exitTimer.current);
    },
    [],
  );

  function choose(href: string) {
    // The client and the project ride through to whichever engine was picked.
    // Which engine it is does not matter and is not this dialog's business —
    // the user chose an ENGINE, they had already chosen WHERE by starting from
    // a client's record or a project, and an estimate that forgot that is how a
    // finished proposal ends up saved against nobody.
    //
    // Two carriers, because the engines differ (2026-09-18): the manual builder
    // reads `?client=` / `?project=`; the estimators read neither (several are
    // mounted with no props on a phone), so the choice is also written to the
    // filing cookie, which their convert actions read on the server
    // (lib/filingContext) and a chip on their page shows. Opened with no
    // context — the topbar's New Estimate — any earlier filing is dropped, so
    // a fresh estimate never lands in a project nobody chose for it.
    if (filing) writeFiling(filing);
    else clearFiling();
    const q = new URLSearchParams();
    if (filing?.clientId) q.set("client", filing.clientId);
    if (filing?.projectId) q.set("project", filing.projectId);
    const to = q.size ? `${href}?${q.toString()}` : href;
    // Navigate first, then play the exit: the dialog is leaving either way, and
    // waiting 190ms before routing makes the click feel sticky.
    router.push(to as Route);
    close();
  }

  return (
    <div
      className={["estp", on ? "on" : "", leaving ? "leaving" : ""].filter(Boolean).join(" ")}
      data-nest=""
      hidden={!open}
      role="dialog"
      aria-modal="true"
      aria-labelledby="estpTitle"
    >
      <div className="estp-bg" onClick={close} />

      <div className="estp-box" ref={boxRef} data-cols={cols}>
        <div className="estp-head">
          <div className="estp-title" id="estpTitle">
            New estimate
          </div>
          <span className="estp-kick">
            {filing?.projectName || filing?.clientName ? (
              <>
                Files under <b>{filing.projectName ?? filing.clientName}</b>
                {filing.projectName && filing.clientName ? <> &middot; {filing.clientName}</> : null}
              </>
            ) : (
              <>
                {ready} active{soon > 0 ? <> &middot; {soon} soon</> : null} &middot; {queued.length} queued
              </>
            )}
          </span>
          <button className="estp-x" type="button" aria-label="Close" onClick={close}>
            <svg className="ic">
              <use href="#i-x" />
            </svg>
          </button>
        </div>

        {/* Two blocks, not one: the live engines sit in the catalogue at full
            card weight, and the queued trades run underneath as a thin strip of
            dashed stubs. A single grid would have stretched the stubs to card
            height and given unbuildable trades the same visual footprint as the
            ones you can actually start. */}
        <div className="estp-grid" data-cols={cols}>
          {cards.map(({ engine, mode }) => {
            const mark = MARK.get(engine.id) ?? { icon: "i-file", tone: "ink" };
            // The card (2026-12-05): its picture on a plate in the tool's
            // colour, the tag in the plate's corner, then the name and the
            // method line.
            const body = (
              <>
                <span className="estp-dia-cell">
                  <EstimatorArt id={engine.id} />
                  {mode === "preview" ? (
                    <span className="estp-tag" data-tag="preview">Preview · admins</span>
                  ) : mode === "soon" ? (
                    <span className="estp-tag" data-tag="soon">Coming soon</span>
                  ) : mode === "add" ? (
                    <span className="estp-tag" data-tag="add">Add it</span>
                  ) : null}
                </span>
                <span className="estp-name">{engine.title}</span>
                <span className="estp-method">{engine.method}</span>
              </>
            );
            if (mode === "soon") {
              // Named, not offered: no button, no focus stop — the queue stubs' rule, at card size.
              return (
                <div key={engine.id} className="estp-card estp-card--soon" aria-disabled="true" data-engine={engine.id} data-mode={mode} data-tone={mark.tone}>
                  {body}
                </div>
              );
            }
            if (mode === "add") {
              return (
                <a key={engine.id} className="estp-card" href={DECK_ADD_HREF} onClick={() => close()} data-engine={engine.id} data-mode={mode} data-tone={mark.tone}>
                  {body}
                </a>
              );
            }
            return (
              <button
                key={engine.id}
                type="button"
                className="estp-card"
                onClick={() => choose(engine.href)}
                data-engine={engine.id}
                data-mode={mode}
                data-tone={mark.tone}
              >
                {body}
              </button>
            );
          })}
        </div>

        {queued.length > 0 && (
          <div className="estp-queue">
            <span className="estp-queue-label">In the queue</span>
            {queued.map((engine) => (
              <span key={engine.id} className="estp-stub">
                <i>{engine.no}</i>
                {engine.title}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
