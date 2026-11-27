// BUSINESS ADVISOR · THE PILOT TERMS (2026-11-27, stage 20 part 1 — the prompt's "Test with real contractors";
// "Only the founder decides when to release … request a separate explicit authorization for any wider pilot"; consent,
// retention and the AI provider said plainly). Pure: no database.
//
// The founder's choices (2026-11-27): the pilot tools are built, and nobody new gets the Advisor until he adds them
// himself, one by one, by email in Admin; before a first use each person reads these terms and accepts them — what
// is kept, that it is a test, how to leave; each company has its own daily AI limit.
//
// The rules:
//   · EVERY LINE IS TRUE OF WHAT IS BUILT: what is kept is what the Advisor keeps; a recording is turned into text and
//     never kept as sound (lib/advisor/hearServer stores nothing); nothing is sent to customers; nothing in JobFlex's
//     records is changed.
//   · ACCEPTED ONCE PER PERSON PER COMPANY, with the terms' version; a new version asks again.
//   · LEAVING IS ONE PRESS by the person themselves.

export const PILOT_VERSION = "2026-11-27";

export const PILOT_TITLE = "Before you start: the Business Advisor is a test";
export const PILOT_TERMS: readonly string[] = [
  "This is a test of JobFlex's Business Advisor, free while it lasts. It may change, and it can be wrong — check its advice against what you know about your business.",
  "What is kept: what you tell it and confirm, your answers to its questions, the advice, health reports and weekly reviews it writes for you, your marks on them, and any monthly sums you keep from a file. A recording is turned into text and never kept as sound.",
  "An AI (OpenAI) reads what you tell it and the JobFlex numbers the Advisor shows you, to write its advice. It sends nothing to your customers and changes nothing in your JobFlex records.",
  "How to leave: press “Leave the pilot” at the bottom of the Advisor, or tell JobFlex. What it kept for your company can be deleted when you ask.",
];
export const PILOT_AGREE = "I have read this and want to try the Business Advisor.";
export const PILOT_FIRST = "Read and accept the pilot terms on the Business Advisor page first.";

export type PilotAccept = { at: string; version: string };

const isIso = (x: unknown): x is string => typeof x === "string" && x.length <= 40 && !Number.isNaN(Date.parse(x));

/** An acceptance as kept — of these terms; an older version is no acceptance. */
export function cleanPilot(raw: unknown): PilotAccept | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  return isIso(r.at) && r.version === PILOT_VERSION ? { at: r.at, version: PILOT_VERSION } : null;
}
