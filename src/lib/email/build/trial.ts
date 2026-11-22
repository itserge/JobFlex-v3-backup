// The card-less trial's two reminders (owner, 2026-10-01; lib/cardlessTrial):
// two days before the trial ends, and on the day. Platform emails — JobFlex's
// own lockup — built the way build/planGrant.ts builds its one: pure, no I/O,
// one box, one button (to /dashboard/trial, where the card is added).
import type { BoxRow, EmailDoc, Lockup } from "../doc";
import { listWords, shopRows, type ShopOnJobflex } from "./billing";

const PLATFORM_LOCKUP: Lockup = { kind: "platform" };
const PLATFORM_FOOTER = { name: "JobFlex" };
const DATE_FMT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" });

export interface TrialReminderInput {
  name: string | null;
  /** The plan the trial runs on, by its catalog name. */
  planName: string;
  trialDays?: number;
  /** "$79/mo" */
  price: string;
  endsAt: Date;
  /** Absolute link to /dashboard/trial. */
  href: string;
  /** "soon" — two days out; "today" — the last day. */
  when: "soon" | "today";
}

export function buildTrialReminder(i: TrialReminderInput): EmailDoc {
  const first = i.name?.trim().split(/\s+/)[0] || "there";
  const date = DATE_FMT.format(i.endsAt);
  const today = i.when === "today";
  const box: BoxRow[] = [
    { type: "field", label: "Plan", value: `${i.planName} · ${i.price}` },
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
        ? `Hi ${first} — your ${i.trialDays ?? 7}-day trial of ${i.planName} ends today, and there is no card on file yet.`
        : `Hi ${first} — your ${i.trialDays ?? 7}-day trial of ${i.planName} ends on ${date}, and there is no card on file yet.`,
      `Add a card to keep your workspace open: ${i.planName} carries on at ${i.price}, charged when the trial ends. Without one your account moves to the Free plan — everything you made stays, and a card brings ${i.planName} back.`,
    ],
    box,
    cta: { label: "Add a card", href: i.href },
    after: ["Nothing is charged until you add a card. Questions? Reply to this email and we'll help."],
    footer: PLATFORM_FOOTER,
  };
}

export interface TrialConfirmInput {
  name: string | null;
  /** The plan picked on the plan step, by its catalog name. */
  planName: string;
  trialDays?: number;
  /** Absolute link to /auth/register/confirm?t=… */
  href: string;
}

/** The address check the card-less trial starts from (stage 3, 2026-10-01):
 *  the account and the trial are created when this link is opened. */
export function buildTrialConfirm(i: TrialConfirmInput): EmailDoc {
  const first = i.name?.trim().split(/\s+/)[0] || "there";
  const box: BoxRow[] = [
    { type: "field", label: "Plan", value: `${i.planName} · ${i.trialDays ?? 7} days free` },
    { type: "cond", label: "Card", chip: "Not needed", tone: "ok" },
    { type: "field", label: "Link expires", value: "In 24 hours" },
  ];
  return {
    subject: "Confirm your email to start your JobFlex trial",
    lockup: PLATFORM_LOCKUP,
    kicker: { text: "One step left" },
    headline: "Confirm your email to start your trial",
    prose: [
      `Hi ${first} — open the link below and your shop is created with a ${i.trialDays ?? 7}-day free trial of ${i.planName}. No card needed.`,
    ],
    box,
    cta: { label: "Confirm and start my trial", href: i.href },
    after: ["Didn't sign up for JobFlex? Ignore this email — nothing is created without the link."],
    footer: PLATFORM_FOOTER,
  };
}

/* THE CARD TRIAL'S "TWO DAYS LEFT" (owner, 2026-10-16: "yes — two days before"). A trial that took a card turns
   into a paid plan by itself; this says so before it happens, in the payment letters' voice: the shop's own first
   week first, then the plain facts — the day, the price, that nothing needs doing, and the two ways out (another plan,
   or cancel before the day and nothing is charged). Sent once, ~48 hours before the trial ends (lib/trialEndingMail). */
export interface TrialEndingSoonInput {
  name: string | null;
  planName: string;
  /** "$95/month". */
  price: string;
  endsAt: Date;
  /** Absolute link to /dashboard/subscription (change plan). */
  href: string;
  shop?: ShopOnJobflex | null;
  tools?: string[];
  /** The new plans (Base + Tools, part 5 — lib/toolPlans/numbers toolsFirstBill): what the first bill is made of,
   *  "Professional $75", "Deck Studio $79", "2 more people $19.98". A Classic plan's letter has none. */
  bill?: string[];
  /** The new plans (owner, 2026-11-21): the tools on a free try of the trial — they close on the day, never billed. */
  trying?: string[];
  /** The new plans (owner, 2026-11-22): the tools waiting for the company's texting number — not on this bill. */
  waiting?: string[];
}

const SHORT_DATE = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "America/Los_Angeles" });

export function buildTrialEndingSoon(i: TrialEndingSoonInput): EmailDoc {
  const first = i.name?.trim().split(/\s+/)[0] || "there";
  const day = SHORT_DATE.format(i.endsAt);
  const rows = shopRows(i.shop);
  const tools = (i.tools ?? []).slice(0, 4);
  const hasNumbers = rows.length > 0;
  const trying = i.trying ?? [];
  const box: BoxRow[] = [
    ...(hasNumbers ? rows : tools.length ? [{ type: "field" as const, label: `In ${i.planName}`, value: listWords(tools) }] : []),
    ...(i.bill && i.bill.length > 1 ? [{ type: "field" as const, label: "Your first bill", value: i.bill.join(" + ") }] : []),
    // The tools only tried in the free days: they close on the day and are never on the bill (owner, 2026-11-21).
    ...(trying.length ? [{ type: "field" as const, label: "Tried, not billed", value: `${listWords(trying)} ${trying.length === 1 ? "closes" : "close"} on ${day}` }] : []),
    { type: "cond", label: `From ${day}`, chip: `${i.planName} · ${i.price}`, tone: "neutral" },
  ];
  return {
    subject: `Your first week on JobFlex — ${i.planName} continues ${day}`,
    lockup: PLATFORM_LOCKUP,
    kicker: { text: "Free trial · 2 days left", tone: "neutral" },
    headline: hasNumbers ? "Here's your first week" : `${i.planName} continues on ${day}`,
    prose: [
      hasNumbers
        ? `Hi ${first} — your free week of ${i.planName} ends on ${day}. Here's what your shop has set up so far:`
        : `Hi ${first} — your free week of ${i.planName} ends on ${day}.${tools.length ? ` ${listWords(tools)} ${tools.length === 1 ? "is" : "are"} ready whenever you are.` : ""}`,
    ],
    box,
    cta: { label: "Review my plan", href: i.href },
    after: [
      `Nothing to do if ${i.planName} fits — it carries on by itself on ${day}.`,
      ...(trying.length
        ? [
            `The ${trying.length === 1 ? "tool" : "tools"} you tried ${trying.length === 1 ? "closes" : "close"} on ${day} and ${trying.length === 1 ? "is" : "are"} never billed. Want to keep one? Make it your main tool before ${day}, or add it on the Subscription page after: 7 days free, then its own price.`,
          ]
        : []),
      ...((i.waiting ?? []).length
        ? [`${listWords(i.waiting ?? [])} isn't on this bill. Its 7 free days start the day your texting number is approved, and it's billed only after them.`]
        : []),
      `Want a smaller or bigger plan? Change it any time on the same page. Not for you? Cancel on the Subscription page before ${day} and nothing is charged.`,
      "Questions? Reply to this email and we'll help.",
    ],
    footer: PLATFORM_FOOTER,
  };
}

/* A FREE TRY ENDS TOMORROW (Base + Tools, part 3b — owner, 2026-11-10: "a reminder a day before"). A paying shop's
   tool tries go on the bill by themselves when they end, unless removed; this says so the day before: the tool, the
   day, the price, nothing to do to keep it, and the one place to remove it. One letter per shop, naming every try
   that ends (lib/toolPlans/billing sendTryReminders, which also rings the owner's bell with the same line). A try of
   the free days is never billed and gets no letter (owner, 2026-11-21). */
export interface ToolTryEndingInput {
  name: string | null;
  /** lib/toolPlans/shared tryReminderWords: "Your Roof estimator is free until tomorrow". */
  subject: string;
  /** The same function's sentence: the tools, the day, the price, "Nothing to do to keep it…". */
  line: string;
  items: ReadonlyArray<{ label: string; cents: number; day: string }>;
  /** Absolute link to /dashboard/subscription#tools. */
  href: string;
}

const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

export function buildToolTryEnding(i: ToolTryEndingInput): EmailDoc {
  const first = i.name?.trim().split(/\s+/)[0] || "there";
  const box: BoxRow[] = i.items.map((t) => ({ type: "field" as const, label: t.label, value: `Free until ${t.day}, then ${usd(t.cents)}/mo` }));
  return {
    subject: i.subject,
    lockup: PLATFORM_LOCKUP,
    kicker: { text: i.items.length === 1 ? "Free try" : "Free tries", tone: "neutral" },
    headline: i.subject,
    prose: [`Hi ${first}. ${i.line}`],
    box,
    cta: { label: "Open Subscription", href: i.href },
    after: ["Questions? Reply to this email and we'll help."],
    footer: PLATFORM_FOOTER,
  };
}

/* THE TEXTING NUMBER IS APPROVED (owner, 2026-11-22: "the trial will start after the Twilio will get approved … and we
   should give him a note for that"). The carriers approved the company's own number: texts go out from it now. For a
   try of Text messaging that waited for it, the letter says its 7 free days start today, the last free day, the price
   after, and where to remove it (lib/sms/approvalNotice; the words are lib/toolPlans/shared numberApprovedWords). */
export interface NumberApprovedInput {
  name: string | null;
  subject: string;
  line: string;
  /** "(866) 555-0142" — the company's number, when known. */
  number: string | null;
  /** The tries whose free days start today: the tool, its price, its last free day. Empty: only the number's news. */
  items: ReadonlyArray<{ label: string; cents: number; day: string }>;
  /** Absolute link: Subscription when free days started, else the Texting page. */
  href: string;
}

export function buildNumberApproved(i: NumberApprovedInput): EmailDoc {
  const first = i.name?.trim().split(/\s+/)[0] || "there";
  const box: BoxRow[] = [
    ...(i.number ? [{ type: "field" as const, label: "Your number", value: `${i.number} · approved for texts` }] : []),
    ...i.items.map((t) => ({ type: "field" as const, label: t.label, value: `Free until ${t.day}, then ${usd(t.cents)}/mo` })),
  ];
  return {
    subject: i.subject,
    lockup: PLATFORM_LOCKUP,
    kicker: { text: "Texting number", tone: "neutral" },
    headline: i.items.length ? "Your number is approved. Your free days start today" : "Your texting number is approved",
    prose: [`Hi ${first}. ${i.line}`],
    box,
    cta: { label: i.items.length ? "Open Subscription" : "Open Texting", href: i.href },
    after: ["Clients get texts only after they tick the texting box when they book online.", "Questions? Reply to this email and we'll help."],
    footer: PLATFORM_FOOTER,
  };
}
