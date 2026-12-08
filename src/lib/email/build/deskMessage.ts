// A CALLER THE SHOP ALREADY KNOWS LEFT A MESSAGE WITH THE DESK (2026-11-25).
// A new caller's message makes a lead, and the team hears of it as of any new lead. A caller who already HAS an open
// lead used to become a second lead every time they rang; now the message joins the lead on file — and this is how
// the team hears of it: "called again", with the number, on the lead they already have.
import type { BoxRow, EmailDoc, Lockup } from "../doc";

const PLATFORM_LOCKUP: Lockup = { kind: "platform" };
const PLATFORM_FOOTER = { name: "JobFlex" };

export interface DeskMessageAgainInput {
  /** The name on the lead, or the caller's number when there is none. */
  caller: string;
  /** The number to call, as a person reads it. */
  phone: string;
  /** What they said, in the desk's notes. */
  about: string;
  /** The lead on the shop's Leads page. */
  href: string;
  /** They left no message: they asked about a visit and none was booked (2026-11-25, lib/aiDesk/callResult) —
   *  `about` is then the line the lead gained, and the next step is to set a time. */
  wanted?: boolean;
}

export function buildDeskMessageAgain(i: DeskMessageAgainInput): EmailDoc {
  const box: BoxRow[] = [
    { type: "field", label: "Caller", value: i.caller },
    { type: "field", label: "Phone", value: i.phone },
    ...(i.about ? [{ type: "field" as const, label: i.wanted ? "What happened" : "Message", value: i.about.slice(0, 400) }] : []),
    { type: "cond", label: "Next", chip: i.wanted ? "Call to set a time" : "Call them back", tone: "warn" },
  ];
  return {
    subject: i.wanted ? `${i.caller} called again and wanted a visit — none was booked` : `${i.caller} called again and left a message`,
    lockup: PLATFORM_LOCKUP,
    kicker: { text: "AI desk", tone: "warn" },
    headline: i.wanted ? `${i.caller} wanted a visit` : `${i.caller} called again`,
    prose: i.wanted
      ? [`${i.caller} is already on your leads. They called again and asked your AI desk about a visit, and none was booked on the call — it is on the same lead, not a new one.`, "They were ready to book: call them to set a time."]
      : [`${i.caller} is already on your leads. They called again and left a message with your AI desk — it is on the same lead, not a new one.`, "The desk told them someone would call back."],
    box,
    cta: { label: "Open the lead", href: i.href },
    footer: PLATFORM_FOOTER,
  };
}

/** The office text, one line. */
export function deskMessageAgainLine(i: DeskMessageAgainInput): string {
  if (i.wanted) return `${i.caller} called again and asked the AI desk about a visit — none was booked. Call them to set a time: ${i.phone}. ${i.href}`;
  return `${i.caller} called again and left a message with the AI desk: ${i.about.replace(/\s+/g, " ").trim().slice(0, 140)} — call them back: ${i.phone}. ${i.href}`;
}
