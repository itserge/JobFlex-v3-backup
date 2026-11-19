"use client";

// THE WORKING PANEL'S ROOM (2026-11-18). The owner, with a screenshot of "Ask subs for a price" open in the middle of
// the project page: "instead of popping up on the middle of the screen and covering everything, let's just slide the
// right side and get that working card on the right side. And you can close or open."
//
// A panel on the right (BlueprintSheet's side mode, and the project page's two house dialogs) registers here while it
// is open. The newest one is the one shown; the ones under it wait, hidden, with what was typed in them. For the one
// shown this says on <html>:
//   data-bps-side="push"  the window is wide enough: the app's layout gives the panel its own room (the page narrows,
//                         nothing is covered) — `--bps-side-pad` is the panel's width in the shell's own pixels (the
//                         shell is drawn under a zoom, blueprint-shell/shell-behavior FLUID SCALE);
//   data-bps-side="over"  too narrow for that: the panel lies over the right of the page, the rest of it still usable;
//   data-bps-side="tab"   the panel is tucked away: only its tab shows at the right edge, and the page has all its room;
// `--bps-side-room`, the panel's width in the shell's pixels while it is shown (the corner help button steps aside by
// it), and `--bps-side-top`, where the panel starts: right under the shell's top bar.
//
// Module state on purpose: the panels live in different React trees (a portal to <body>, the page's own dialogs).

import { useLayoutEffect, useState, useSyncExternalStore, type RefObject } from "react";

type Entry = { id: number; el: () => HTMLElement | null; tucked: boolean };

let entries: Entry[] = [];
let seq = 0;
let version = 0;
const listeners = new Set<() => void>();

/** The page keeps at least this much width (screen pixels) beside the panel, or the panel lies over it instead. */
const ROOM_MIN_PX = 700;

function measure() {
  if (typeof document === "undefined") return;
  const html = document.documentElement;
  const top = entries[entries.length - 1];
  if (!top) {
    delete html.dataset.bpsSide;
    html.style.removeProperty("--bps-side-pad");
    html.style.removeProperty("--bps-side-room");
    html.style.removeProperty("--bps-side-top");
    return;
  }
  const bar = document.querySelector<HTMLElement>(".jf-blueprint .topbar");
  html.style.setProperty("--bps-side-top", `${bar ? Math.max(0, Math.round(bar.getBoundingClientRect().bottom)) : 0}px`);
  if (top.tucked) {
    html.dataset.bpsSide = "tab";
    html.style.removeProperty("--bps-side-pad");
    html.style.removeProperty("--bps-side-room");
    return;
  }
  const el = top.el();
  const w = el ? el.getBoundingClientRect().width : 0;
  const sidebar = document.querySelector<HTMLElement>(".jf-blueprint .sb");
  const sb = sidebar && getComputedStyle(sidebar).position !== "fixed" ? sidebar.getBoundingClientRect().width : 0;
  const shell = document.querySelector<HTMLElement>(".jf-blueprint");
  const zoom = parseFloat(shell?.style.zoom || "1") || 1;
  // the panel's width in the shell's own pixels: what the layout gives up ("push"), and what the corner help button
  // steps aside by (either way)
  html.style.setProperty("--bps-side-room", `${(w / zoom).toFixed(1)}px`);
  if (w > 0 && window.innerWidth - sb - w >= ROOM_MIN_PX) {
    html.dataset.bpsSide = "push";
    html.style.setProperty("--bps-side-pad", `${(w / zoom).toFixed(1)}px`);
  } else {
    html.dataset.bpsSide = "over";
    html.style.removeProperty("--bps-side-pad");
  }
}

let raf = 0;
function changed() {
  version++;
  listeners.forEach((l) => l());
  if (typeof window === "undefined") return;
  cancelAnimationFrame(raf);
  // after React has drawn the change: the panel's width is known then
  raf = requestAnimationFrame(measure);
}

const onResize = () => measure();

function add(id: number, el: () => HTMLElement | null) {
  if (!entries.length) window.addEventListener("resize", onResize);
  entries = [...entries.filter((e) => e.id !== id), { id, el, tucked: false }];
  changed();
}
function remove(id: number) {
  entries = entries.filter((e) => e.id !== id);
  if (!entries.length) window.removeEventListener("resize", onResize);
  changed();
}
function setTucked(id: number, tucked: boolean) {
  entries = entries.map((e) => (e.id === id ? { ...e, tucked } : e));
  changed();
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const snapshot = () => version;

/** How many panels are open right now (the checks, and a page that wants to know). */
export const openSidePanels = () => entries.length;

/**
 * A panel on the right, while `open`: its room in the layout, and whether it is the one shown. `ref` is the panel (or,
 * with `pick`, the element inside it that is the panel's box); its width is the room it takes. A panel that has only
 * just opened counts as the one shown — it is about to be the newest.
 */
export function useSidePanelSpace(open: boolean, ref: RefObject<HTMLElement | null>, pick?: string) {
  const [id] = useState(() => ++seq);
  useSyncExternalStore(subscribe, snapshot, () => 0);
  useLayoutEffect(() => {
    if (!open) return;
    add(id, () => {
      const root = ref.current;
      return pick ? (root?.querySelector<HTMLElement>(pick) ?? null) : root;
    });
    return () => remove(id);
  }, [open, id, ref, pick]);
  const mine = entries.find((e) => e.id === id);
  const isTop = !mine || entries[entries.length - 1]?.id === id;
  return {
    isTop,
    tucked: mine?.tucked ?? false,
    tuck: () => setTucked(id, true),
    untuck: () => setTucked(id, false),
  };
}
