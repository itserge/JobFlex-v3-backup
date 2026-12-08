// AN ADMIN GAVE OR EXTENDED A TRIAL (owner, 2026-11-20; lib/adminTrial). Platform emails — JobFlex's own lockup —
// built the way build/trial.ts builds the card-less trial's: pure, no I/O, one box, one button.
//   · given     — "<Plan> is yours until <date>": what it is, that no card is on file, what happens after;
//   · extended  — the new end; a Stripe trial with a card says the first charge moves with it;
//   · soon / today — the trial's own reminders, two days out and on the last day (an admin trial has no card);
//   · ended     — the account moved back to the Free plan; everything stays; a plan brings it back.
// An admin trial has no Stripe subscription, so nothing here promises "nothing is charged until…" after a card goes
// in: subscribing starts billing that day (lib/trialEligibility — one trial per company).
import type { BoxRow, EmailDoc, Lockup } from "../doc";

const PLATFORM_LOCKUP: Lockup = { kind: "platform" };
const PLATFORM_FOOTER = { name: "JobFlex" };
const DATE_FMT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" });
const firstName = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || "there";

export interface AdminTrialGivenInput {
  name: string | null;
  planName: string;
  until: Date;
  days: number;
  /** The new plans' tools that come with it, by name (none on a Classic plan). */
  tools?: string[];
  /** Absolute link to /dashboard. */
  href: string;
}

export function buildAdminTrialGiven(i: AdminTrialGivenInput): EmailDoc {
  const until = DATE_FMT.format(i.until);
  const box: BoxRow[] = [
    { type: "field", label: "Plan", value: i.tools?.length ? `${i.planName} · ${i.tools.join(", ")}` : i.planName },
    { type: "cond", label: "Free until", chip: until, tone: "ok" },
    { type: "cond", label: "Card on file", chip: "Not needed", tone: "neutral" },
  ];
  return {
    subject: `${i.planName} is yours free until ${until}`,
    lockup: PLATFORM_LOCKUP,
    kicker: { text: "Free trial", tone: "ok" },
    headline: `${i.days} days of ${i.planName}, on us`,
    prose: [
      `Hi ${firstName(i.name)} — the JobFlex team opened ${i.planName} for your shop until ${until}, with everything on it. No card needed.`,
      `Nothing is charged, then or later. To keep ${i.planName} after ${until}, pick a plan and add a card before then; otherwise your account moves to the Free plan — everything you made stays where it is.`,
    ],
    box,
    cta: { label: "Open JobFlex", href: i.href },
    after: ["Questions, or something you'd like a hand with while you try it? Reply to this email."],
    footer: PLATFORM_FOOTER,
  };
}

export interface AdminTrialExtendedInput {
  name: string | null;
  planName: string;
  until: Date;
  days: number;
  /** A Stripe trial with a card on file: the first charge moves to the new end. False/absent: no card. */
  card: boolean;
  /** Absolute link to /dashboard. */
  href: string;
}

export function buildAdminTrialExtended(i: AdminTrialExtendedInput): EmailDoc {
  const until = DATE_FMT.format(i.until);
  const box: BoxRow[] = [
    { type: "field", label: "Plan", value: i.planName },
    { type: "cond", label: "Trial ends", chip: until, tone: "ok" },
    i.card ? { type: "field", label: "First charge", value: until } : { type: "cond", label: "Card on file", chip: "None", tone: "neutral" },
  ];
  return {
    subject: `Your trial is extended until ${until}`,
    lockup: PLATFORM_LOCKUP,
    kicker: { text: "Trial extended", tone: "ok" },
    headline: `Your trial is extended until ${until}`,
    prose: [
      `Hi ${firstName(i.name)} — the JobFlex team added ${i.days} ${i.days === 1 ? "day" : "days"} to your trial of ${i.planName}, with everything on it.`,
      i.card
        ? `Nothing is charged before ${until}: your first charge moves to that day. Your proposals, clients and settings are exactly where you left them.`
        : `Nothing is charged. To keep ${i.planName} after ${until}, pick a plan and add a card before then; otherwise your account moves to the Free plan — everything you made stays.`,
    ],
    box,
    cta: { label: "Open JobFlex", href: i.href },
    after: ["Questions, or something you'd like a hand with while you try it? Reply to this email."],
    footer: PLATFORM_FOOTER,
  };
}

export interface AdminTrialReminderInput {
  name: string | null;
  planName: string;
  endsAt: Date;
  /** "soon" — two days out; "today" — the last day. */
  when: "soon" | "today";
  /** Absolute link to /dashboard/upgrade (pick a plan, add a card). */
  href: string;
}

export function buildAdminTrialReminder(i: AdminTrialReminderInput): EmailDoc {
  const date = DATE_FMT.format(i.endsAt);
  const today = i.when === "today";
  const box: BoxRow[] = [
    { type: "field", label: "Plan", value: i.planName },
    { type: "field", label: "Trial ends", value: today ? `Today, ${date}` : date },
    { type: "cond", label: "Card on file", chip: "None yet", tone: "warn" },
  ];
  return {
    subject: today ? "Your JobFlex trial ends today" : "2 days left in your JobFlex trial",
    lockup: PLATFORM_LOCKUP,
    kicker: { text: "Free trial", tone: "warn" },
    headline: today ? "Your free trial ends today" : "Two days left in your free trial",
    prose: [
      today
        ? `Hi ${firstName(i.name)} — your free trial of ${i.planName} ends today, and there is no card on file.`
        : `Hi ${firstName(i.name)} — your free trial of ${i.planName} ends on ${date}, and there is no card on file.`,
      `To keep ${i.planName}, pick a plan and add a card — billing starts the day you subscribe. Without one your account moves to the Free plan — everything you made stays, and a plan brings ${i.planName} back.`,
    ],
    box,
    cta: { label: "Add a card", href: i.href },
    after: ["Nothing is charged unless you subscribe. Questions? Reply to this email and we'll help."],
    footer: PLATFORM_FOOTER,
  };
}

export interface AdminTrialEndedInput {
  name: string | null;
  planName: string;
  endedAt: Date;
  /** Absolute link to /dashboard/upgrade. */
  href: string;
}

export function buildAdminTrialEnded(i: AdminTrialEndedInput): EmailDoc {
  const date = DATE_FMT.format(i.endedAt);
  const box: BoxRow[] = [
    { type: "field", label: "Trial", value: `${i.planName} · ended ${date}` },
    { type: "cond", label: "Now on", chip: "Free plan", tone: "neutral" },
  ];
  return {
    subject: `Your ${i.planName} trial has ended`,
    lockup: PLATFORM_LOCKUP,
    kicker: { text: "Free trial · ended", tone: "neutral" },
    headline: "Your trial ended — you're on Free",
    prose: [
      `Hi ${firstName(i.name)} — your free trial of ${i.planName} ended on ${date}, and your account moved to the Free plan. Nothing was charged.`,
      `Everything you made is still here, and you keep working within the Free plan's limits. Pick a plan and add a card to get ${i.planName} back today.`,
    ],
    box,
    cta: { label: `Get ${i.planName} back`, href: i.href },
    after: ["Questions? Reply to this email and we'll help."],
    footer: PLATFORM_FOOTER,
  };
}
