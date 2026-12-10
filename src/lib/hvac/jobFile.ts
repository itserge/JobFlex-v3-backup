// THE HVAC JOB FILE — one job, from its estimate to paid, on one page (2026-12-10; the HVAC workspace, part 1).
//
// The page stores nothing of its own. It reads the saved estimate, the proposal made from it, the job on the
// calendar and the payments, and says two things: where the job stands (six steps) and what to do now (one next
// action). Where the job stands is lib/hvac/jobBoard's step — the same one the home's list shows — so the file and
// the list cannot disagree. Pure: no database, no clock.

import type { BoardRow, JobStep } from "./jobBoard";

export const FILE_STEPS = ["Estimate", "Proposal", "Customer's yes", "Work", "Payment", "Paid"] as const;

/** Which of the six steps is the one in hand (0–5); 6 = all done. A closed job stops where it was lost. */
export function stepIndex(step: JobStep): number {
  switch (step) {
    case "estimate": return 0;
    case "proposal": return 1;
    case "sent": return 2;
    case "sold":
    case "scheduled": return 3;
    case "done": return 4;
    case "paid": return 6;
    case "lost": return 2;
  }
}

export type StepState = "done" | "now" | "next" | "off";

/** The six steps as the strip draws them. */
export function fileSteps(step: JobStep): Array<{ label: string; state: StepState }> {
  const at = stepIndex(step);
  return FILE_STEPS.map((label, i) => ({ label, state: step === "lost" ? (i < at ? "done" : "off") : i < at ? "done" : i === at ? "now" : "next" }));
}

/** The things the "what now" card can offer. A link goes to the page that owns the action; a button does it here. */
export type NextAct =
  | { kind: "link"; to: "estimate" | "proposal" | "calendar" | "plans"; label: string; primary?: boolean }
  | { kind: "do"; what: "accept" | "workDone" | "payment" | "payLink" | "day" | "closeout"; label: string; primary?: boolean };

export type FileFacts = {
  /** Day words, already in the company's zone: "Dec 9". */
  sentOn: string | null;
  viewedOn: string | null;
  acceptedOn: string | null;
  scheduledOn: string | null;
  contract: string;
  collected: string;
  left: string;
  /** The customer can be reached for a payment link (an email or a phone on file). */
  canReach: boolean;
  hasCustomer: boolean;
  /** A job that puts equipment in and is not closed out yet (lib/hvac/closeout): it finishes with the closeout —
   *  the serial, the warranty, the checks — where a repair finishes with "The work is done". */
  install: boolean;
};

export type WhatNow = { title: string; words: string; acts: NextAct[] };

/** The one thing to do now, in plain words, and the buttons for it. */
export function whatNow(row: Pick<BoardRow, "step" | "left">, f: FileFacts): WhatNow {
  const owed = row.left > 0;
  // Money can come in at any point after the yes (a deposit): the payment buttons show whenever something is owed.
  const pay: NextAct[] = owed
    ? [{ kind: "do", what: "payment", label: "Record cash or a check" }, ...(f.canReach ? [{ kind: "do", what: "payLink", label: "Send the payment link" } as NextAct] : [])]
    : [];
  const close: NextAct = { kind: "do", what: "closeout", label: "Close out the installation" };
  switch (row.step) {
    case "estimate":
      return { title: "Finish the estimate", words: "The estimate is saved. When the price is right, make its proposal — the button is on the estimate's last step.", acts: [{ kind: "link", to: "estimate", label: "Open the estimate", primary: true }] };
    case "proposal":
      return {
        title: "Show it to the customer",
        words: f.hasCustomer ? "The proposal is made and not sent yet. Send it, or mark the yes here if the customer agreed in front of you." : "The proposal is made and not sent yet. It has no customer on it — add one in the proposal before sending.",
        acts: [{ kind: "link", to: "proposal", label: "Open the proposal to send it", primary: true }, { kind: "do", what: "accept", label: "The customer said yes" }],
      };
    case "sent":
      return {
        title: "Waiting for the customer",
        words: `Sent${f.sentOn ? ` ${f.sentOn}` : ""}${f.viewedOn ? `, opened ${f.viewedOn}` : ", not opened yet"}. If they said yes by phone or in person, mark it here.`,
        acts: [{ kind: "do", what: "accept", label: "The customer said yes", primary: true }, { kind: "link", to: "proposal", label: "Open the proposal" }],
      };
    case "sold":
      // The day is set here, in one press (actions/hvacJob setHvacInstallDay — the calendar's own tray booking).
      return f.install
        ? {
            title: "Set the install day",
            words: `Accepted${f.acceptedOn ? ` ${f.acceptedOn}` : ""}. It has no install day yet. Set it here: the job goes on the calendar at 9:00 AM that day. If the equipment is already in, close out the installation.`,
            acts: [{ kind: "do", what: "day", label: "Set the install day", primary: true }, close, ...pay],
          }
        : {
            title: "Do the work",
            words: `Accepted${f.acceptedOn ? ` ${f.acceptedOn}` : ""}. It is not on the calendar yet. Set the day here — or, if the work is already finished, say so.`,
            acts: [{ kind: "do", what: "day", label: "Set the day", primary: true }, { kind: "do", what: "workDone", label: "The work is done" }, ...pay],
          };
    case "scheduled":
      return f.install
        ? {
            title: "The install is on the calendar",
            words: `${f.scheduledOn ? `Set for ${f.scheduledOn}.` : "It has a day."} When the new equipment is in and running, close out the installation: the serial number, the warranty and the checks.`,
            acts: [{ ...close, primary: true }, { kind: "do", what: "day", label: "Change the day" }, { kind: "link", to: "calendar", label: "Open the calendar" }, ...pay],
          }
        : {
            title: "The work is on the calendar",
            words: `${f.scheduledOn ? `Set for ${f.scheduledOn}.` : "It has a day."} When it is finished, say so here.`,
            acts: [{ kind: "do", what: "workDone", label: "The work is done", primary: true }, { kind: "do", what: "day", label: "Change the day" }, { kind: "link", to: "calendar", label: "Open the calendar" }, ...pay],
          };
    case "done":
      return {
        title: "Take the payment",
        // Work marked done from another page leaves an installation without its unit record: the closeout stays on offer.
        words: `The work is done. ${f.left} of ${f.contract} is still to collect.${f.install ? " The installation is not closed out yet: the new unit is not on the customer's file." : ""}`,
        acts: [...(pay.length ? pay.map((a, i) => (i === 0 ? { ...a, primary: true } : a)) : [{ kind: "link", to: "proposal", label: "Open the proposal" } as NextAct]), ...(f.install ? [close] : [])],
      };
    case "paid":
      return {
        title: "Paid in full",
        words: `${f.collected} collected. Nothing is owed.${f.install ? " The installation is not closed out yet: the new unit is not on the customer's file." : ""}`,
        acts: [...(f.install ? [{ ...close, primary: true }] : []), { kind: "link", to: "plans", label: "Offer a service plan" }, { kind: "link", to: "proposal", label: "Open the proposal" }],
      };
    case "lost":
      return { title: "Closed, not sold", words: "This proposal was declined, expired or cancelled. Open it to send a new one.", acts: [{ kind: "link", to: "proposal", label: "Open the proposal", primary: true }] };
  }
}

/** The unit on the estimate, on one line: "AC + gas furnace · Trane 4TTR6036 · serial 1234 · 3 ton · 2011". */
export function unitLine(u: { kind?: string | null; brand?: string | null; model?: string | null; serial?: string | null; tons?: number | null; yearMade?: number | null } | null | undefined, kindLabel: (k: string) => string): string | null {
  if (!u) return null;
  const parts = [
    u.kind && u.kind !== "none" ? kindLabel(u.kind) : null,
    [u.brand, u.model].filter((x) => !!x && String(x).trim()).join(" ").trim() || null,
    u.serial?.trim() ? `serial ${u.serial.trim()}` : null,
    u.tons && u.tons > 0 ? `${u.tons} ton` : null,
    u.yearMade && u.yearMade > 1950 ? String(u.yearMade) : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}
