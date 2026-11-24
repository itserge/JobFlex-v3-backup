// THE DESK COULD NOT CALL BACK (owner, 2026-11-23: a caller was promised a call in five minutes and nobody called).
// The desk now places that call itself (lib/aiDesk/callBack); when it cannot — no minutes left, the desk paused, the
// call refused — the team is told at once, with the number to call, instead of the caller waiting on nobody.
import type { BoxRow, EmailDoc, Lockup } from "../doc";

const PLATFORM_LOCKUP: Lockup = { kind: "platform" };
const PLATFORM_FOOTER = { name: "JobFlex" };

export interface CallBackMissedInput {
  /** The caller's name, or their number when they gave none. */
  caller: string;
  /** The number to call, as a person reads it. */
  phone: string;
  /** When the call back was promised for, in the company's time ("today at 12:21 PM"). */
  when: string;
  /** What the call was about, in the desk's notes. */
  about: string;
  /** Why the desk could not place it, in plain words. */
  reason: string;
  /** The lead on the shop's Leads page. */
  href: string;
}

export function buildCallBackMissed(i: CallBackMissedInput): EmailDoc {
  const box: BoxRow[] = [
    { type: "field", label: "Caller", value: i.caller },
    { type: "field", label: "Phone", value: i.phone },
    { type: "anchor", label: "Promised", value: i.when },
    ...(i.about ? [{ type: "field" as const, label: "About", value: i.about.slice(0, 300) }] : []),
    { type: "cond", label: "Next", chip: "Call them", tone: "warn" },
  ];
  return {
    subject: `Please call ${i.caller} — the AI desk could not call back`,
    lockup: PLATFORM_LOCKUP,
    kicker: { text: "AI desk", tone: "warn" },
    headline: `${i.caller} is waiting for a call`,
    prose: [`Your AI desk promised ${i.caller} a call back ${i.when}, and could not place it: ${i.reason}`, "They are expecting a call. Please call them yourself."],
    box,
    cta: { label: "Open the lead", href: i.href },
    footer: PLATFORM_FOOTER,
  };
}

/** The office text, one line. */
export function callBackMissedLine(i: CallBackMissedInput): string {
  return `The AI desk promised ${i.caller} a call back ${i.when} and could not place it (${i.reason.replace(/\.$/, "")}). Please call them: ${i.phone}. ${i.href}`;
}
