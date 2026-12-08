// THE ASSISTANT · THE DOOR (2026-11-04). The sidebar rows and the desk panel talk
// by event, as SmartHelp's do (components/v3/smarthelp/events): a row sits in a
// sidebar three components away from the panel it opens. On a phone there is no
// panel — the rows go to the Assistant's own page.

export const OPEN_EVENT = "jf:assistant";

/** The handheld page (app/(mobile)/mobile-assistant-v1). */
export const MOBILE_HREF = "/mobile-assistant-v1";

/** The Operator's own screen (app/(mobile)/operator, components/v3/operator-app). */
export const APP_HREF = "/operator";

/** The handheld page asked for by name: the way back to it for those whose Operator is the new screen. */
export const CLASSIC_HREF = `${MOBILE_HREF}?classic=1`;

/** Where a phone's AI Operator row and dial button go (owner, 2026-12-03: "mobile still same interface on ai
 *  operator"): the new screen for those who have it (`app` — actions/assistant assistantDoor), the handheld page
 *  for everyone else. `talk` opens it listening. */
export function operatorHref(app: boolean, talk = false): string {
  return `${app ? APP_HREF : MOBILE_HREF}${talk ? "?talk=1" : ""}`;
}

export type OpenDetail = { opener: HTMLElement | null; text?: string };

/** Open the desk panel from anywhere. `text` pre-fills the box. */
export function openAssistant(opener?: HTMLElement | null, text?: string): void {
  const detail: OpenDetail = { opener: opener ?? null, ...(text ? { text } : {}) };
  document.dispatchEvent(new CustomEvent<OpenDetail>(OPEN_EVENT, { detail }));
}
