// A CALLER ALREADY ON FILE — the words (2026-11-25; lib/aiDesk/onFile does the writing). Pure.

/** What a lead says when its caller was told they would be called and nothing was written down. */
export const PROMISED_NOTE = "The AI desk told them they would be called back, and no message was written down. Please call them.";

const NOBODY = /^(caller|unknown|n\/?a|none|no name)$/i;
const said = (name: string | null | undefined): string => (name ?? "").replace(/\s+/g, " ").trim();

/** A name worth saying: not blank, not the desk's stand-in, not a phone number. */
export const realName = (name: string | null | undefined): boolean => {
  const n = said(name);
  return n.length > 1 && !NOBODY.test(n) && !/^[+()\d\s.-]{7,}$/.test(n);
};

const same = (a: string, b: string): boolean => {
  const x = said(a).toLowerCase();
  const y = said(b).toLowerCase();
  if (!x || !y) return false;
  // "Dana" and "Dana Lee" are one person; "Dana Lee" and "Sam Lee" are two.
  return x === y || x.split(" ")[0] === y.split(" ")[0];
};

/** The name the lead goes by: its own, else the one given on this call, else "Caller". */
export function callerSaid(onFile: string | null | undefined, given: string | null | undefined): string {
  if (realName(onFile)) return said(onFile);
  return realName(given) ? said(given) : "Caller";
}

/**
 * The lines a lead gains when its caller rings again: the day on the company's clock, who spoke when it was not the
 * name on the lead (a spouse, a tenant), and what was said.
 *   "Called again Nov 25 — message taken by the AI desk: The crew left the gate open."
 */
export function againNote(input: { at: Date; tz: string; onFile: string | null | undefined; given: string | null | undefined; words: string }): string {
  let day = "";
  try {
    day = input.at.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: input.tz });
  } catch {
    day = input.at.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }
  const other = realName(input.given) && realName(input.onFile) && !same(input.given ?? "", input.onFile ?? "") ? ` (${said(input.given)} called)` : "";
  const words = said(input.words);
  if (words === PROMISED_NOTE) return `Called again ${day}${other}. ${PROMISED_NOTE}`;
  return `Called again ${day}${other} — message taken by the AI desk: ${words}`;
}
