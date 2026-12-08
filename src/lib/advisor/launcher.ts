// BUSINESS ADVISOR · THE FLOATING BUTTON (2026-11-24, stage 12 part 1 — the prompt's "two entry points, one
// advisor": a small `Advisor` control on JobFlex pages that opens Talk / Type / Open Full Advisor, the same
// conversation as the full page; FLOAT-02, 03, 04, 05, 06, 07; part 2 adds the pages it can read). Pure: the
// launcher (components/v3/advisor/advisor-launcher) measures the page and asks these rules.
//
//   · WHERE IT STANDS: in the bottom-right corner, stacked ABOVE whatever already stands there — Help's plate, the
//     AI Operator's dial on a phone — measured on the page, never guessed, so it never covers them or the bar under
//     them (a Save or Pay bar lifts Help, and the Advisor with it).
//   · WHEN IT STEPS ASIDE: on the Advisor's own page; while a phone's keyboard is up; while a pop-up, SmartHelp's
//     panel or the Operator's panel is open; when the person hid it for today.
//   · WHAT IT READS: no page yet. It says so, and answers general questions (FLOAT-08's honest half).

import { ADVISOR_HREF } from "./gate";

/** The gap between the Advisor's button and the control under it, and the rest height with nothing in the corner. */
export const LAUNCHER_GAP = 12;
export const LAUNCHER_REST_DESK = 22;
export const LAUNCHER_REST_PHONE = 84;

export type Box = { top: number; left: number; right: number; bottom: number; width: number; height: number };

/**
 * How far from the bottom of the screen the button stands: above the highest control in the corner strip (the right
 * `strip` px of the screen, lower half), or at rest when there is none. In CSS px from the bottom edge.
 */
export function cornerBottom(boxes: readonly Box[], vw: number, vh: number, rest: number, strip = 140): number {
  let lift = rest;
  for (const b of boxes) {
    if (b.width <= 0 || b.height <= 0) continue; // not drawn
    if (b.right < vw - strip || b.top < vh * 0.4 || b.top >= vh) continue; // not in the corner
    lift = Math.max(lift, Math.round(vh - b.top + LAUNCHER_GAP));
  }
  return lift;
}

/** A phone's keyboard is up when the visible part of the page is much shorter than the window. */
export const keyboardUp = (visualHeight: number | null, innerHeight: number): boolean => visualHeight !== null && innerHeight > 0 && visualHeight < innerHeight * 0.75;

export type Aside = { path: string; keyboard: boolean; modal: boolean; panel: boolean; hiddenToday: boolean };
/** Whether the button stands aside, and why — the why is for the walks and for anyone reading the page's state. */
export function standAside(a: Aside): "own-page" | "hidden" | "keyboard" | "modal" | "panel" | null {
  if (a.path === ADVISOR_HREF || a.path.startsWith(`${ADVISOR_HREF}/`)) return "own-page";
  if (a.hiddenToday) return "hidden";
  if (a.keyboard) return "keyboard";
  if (a.modal) return "modal";
  if (a.panel) return "panel";
  return null;
}

/** The person's own "hide it for today", kept in their browser only: it comes back the next day. */
export const hideKey = (day: string): string => `jf-advisor-hidden:${day}`;
/** The day on the person's own clock: "2026-11-24". */
export const dayOf = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** What was typed and not yet asked, per person and company, so closing and reopening keeps it (FLOAT-03). */
export const draftKey = (scope: string): string => `jf-advisor-draft:${scope}`;

/** The tabs of the full page; the floating button opens it on Talk, where the same answer is. "health" is the Business Health Report (stage 14). */
export const ADVISOR_TABS = ["today", "talk", "business", "plan", "health", "growth"] as const;
export type AdvisorTab = (typeof ADVISOR_TABS)[number];
export const cleanTab = (v: unknown): AdvisorTab | null => (typeof v === "string" && (ADVISOR_TABS as readonly string[]).includes(v) ? (v as AdvisorTab) : null);
export const FULL_ADVISOR_HREF = `${ADVISOR_HREF}?tab=talk#advisor-ask`;

export const NO_PAGE_CONTEXT = "I can't read this page yet, so ask me a general question. Pages I can read will say so.";
export const HIDDEN_TODAY = "Hidden for today. It comes back tomorrow, and the full Advisor stays in the menu.";
export const FULL_IN_NEW_TAB = "Opens in a new tab, so nothing on this page is lost.";
