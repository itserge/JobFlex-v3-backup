// A CALL'S NEXT STEP IS STILL NOT DONE (owner, 2026-11-25: "Email + text" — to the owner and the person who has the
// lead, once at 3 PM the day it is due and once more at 9 AM the next morning). The AI desk took a message, or the
// caller wanted a visit and none was booked, or was told someone would call — and nothing JobFlex can see has
// happened since (lib/aiDesk/callSteps sweepCallSteps; the rules are lib/aiDesk/callResult stepReminder). The button
// opens the call: its card has the number, the lead and "Mark done" — a call made from a phone of one's own leaves
// no trace, and that button is how the reminders stop.
import type { BoxRow, EmailDoc, Lockup } from "../doc";
import { stepShort, stepWhat, type StepNotice } from "../../aiDesk/callResult";

const PLATFORM_LOCKUP: Lockup = { kind: "platform" };
const PLATFORM_FOOTER = { name: "JobFlex" };

export function buildCallStep(n: StepNotice): EmailDoc {
  const todo = stepShort(n.kind) === "Call to set a time" ? `call ${n.caller} to set a time` : `call ${n.caller} back`;
  const box: BoxRow[] = [
    { type: "field", label: "Caller", value: n.caller },
    { type: "field", label: "Phone", value: n.phone },
    ...(n.why ? [{ type: "field" as const, label: "What happened", value: n.why.slice(0, 400) }] : []),
    { type: "field", label: "Next step", value: n.next },
    { type: "cond", label: n.late ? "Was due" : "Due", chip: n.late ? n.lateWords : "Today", tone: n.late ? "bad" : "warn" },
  ];
  return {
    subject: n.late ? `Late: ${n.caller} is still waiting for a call` : `Still to do today: ${todo}`,
    lockup: PLATFORM_LOCKUP,
    kicker: { text: "AI desk", tone: n.late ? "bad" : "warn" },
    headline: n.late ? `${n.caller} is still waiting` : `${n.caller} is waiting for a call`,
    prose: [
      `${n.caller} ${stepWhat(n.kind)}. ${n.late ? "Nothing has happened since that JobFlex can see." : "It is still to do today."}`,
      `Already called them? Open the call and press "Mark done", and the reminders stop. A call made from your own phone is not something JobFlex can see.`,
    ],
    box,
    cta: { label: "Open the call", href: n.href },
    footer: PLATFORM_FOOTER,
  };
}
