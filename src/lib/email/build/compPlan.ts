// THE COMPLIMENTARY PLAN'S WELCOME (owner, 2026-11-19 — lib/compPlan): the letter a company gets the moment it signs
// up on the offer's page. A platform email, built the way build/platform.ts builds the others — pure, no I/O, one
// box, one button. It says what the plan is (free, no card, until a named day), what to do first, and — once — that a
// paid plan can be tried and left.
import type { BoxRow, EmailDoc, Lockup } from "../doc";

const PLATFORM_LOCKUP: Lockup = { kind: "platform" };
const PLATFORM_FOOTER = { name: "JobFlex" };
const DATE_FMT = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

export interface CompWelcomeInput {
  name: string;
  /** `name` is the company standing in for the person's (lib/ownerName): greeted whole. */
  nameIsCompany?: boolean;
  /** The day the plan ends. */
  endsAt: Date;
  /** New proposals a month. */
  proposals: number;
  /** The manual proposal builder. */
  href: string;
  /** The free days a first paid plan carries. */
  trialDays: number;
}

export function buildCompWelcome(i: CompWelcomeInput): EmailDoc {
  const first = (i.nameIsCompany ? i.name.trim() : i.name.trim().split(/\s+/)[0]) || "there";
  const until = DATE_FMT.format(i.endsAt);
  const box: BoxRow[] = [
    { type: "field", label: "Plan", value: "Complimentary · $0" },
    { type: "field", label: "Free until", value: until },
    { type: "cond", label: "Card", chip: "None needed", tone: "ok" },
  ];
  return {
    subject: `Your JobFlex Complimentary plan is on — free until ${until}`,
    lockup: PLATFORM_LOCKUP,
    kicker: { text: "Welcome" },
    headline: "Your shop is set up. No card, no bill.",
    prose: [
      `Hi ${first} — your Complimentary plan is on, free until ${until}. You can run your business on it: proposals (${i.proposals} new ones a month), your clients, your calendar, your logo on everything you send, and your numbers.`,
      "Three things to do first: add your logo and address under Company, send your first proposal, and put your next visit on the calendar.",
    ],
    box,
    cta: { label: "Make my first proposal", href: i.href },
    after: [
      `When you want more — proposals written by AI, the roof, fence and deck estimators, follow-ups that send themselves — ${
        i.trialDays > 0 ? `every paid plan starts with ${i.trialDays} days free` : "the paid plans are on your Subscription page"
      }. If you don't keep one, you are back on this plan. Nothing is lost.`,
    ],
    footer: PLATFORM_FOOTER,
  };
}
