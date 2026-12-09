// A LEAD GIVEN TO SOMEONE (owner, 2026-12-08, the AI Operator's voice control part 2: "give a lead to a
// salesperson"). The person it was given to hears it at once — by email and by text, through their own notification
// settings ("Lead assigned") — with the lead's page one tap away.
import type { BoxRow, EmailDoc, Lockup } from "../doc";

const PLATFORM_LOCKUP: Lockup = { kind: "platform" };
const PLATFORM_FOOTER = { name: "JobFlex" };

export interface LeadGivenInput {
  /** Who gave it ("Dmitriy"). */
  by: string;
  /** The lead's name. */
  lead: string;
  /** What they asked for ("Deck"), when known. */
  project: string | null;
  /** Their phone as a person reads it, when there is one. */
  phone: string | null;
  /** The lead's page. */
  href: string;
}

export function buildLeadGiven(i: LeadGivenInput): EmailDoc {
  const box: BoxRow[] = [
    { type: "field", label: "Lead", value: i.lead },
    ...(i.project ? [{ type: "field" as const, label: "Project", value: i.project }] : []),
    ...(i.phone ? [{ type: "field" as const, label: "Phone", value: i.phone }] : []),
    { type: "cond", label: "Next", chip: "Reach out", tone: "warn" },
  ];
  return {
    subject: `${i.by} gave you a lead: ${i.lead}`,
    lockup: PLATFORM_LOCKUP,
    kicker: { text: "Lead", tone: "warn" },
    headline: `${i.lead} is yours now`,
    prose: [`${i.by} gave you the lead ${i.lead}${i.project ? ` (${i.project})` : ""}.`, "Reach out to them soon — a lead answered first is the one most often won."],
    box,
    cta: { label: "Open the lead", href: i.href },
    footer: PLATFORM_FOOTER,
  };
}

/** The text, one line. */
export function leadGivenLine(i: LeadGivenInput): string {
  return `${i.by} gave you a lead: ${i.lead}${i.project ? ` (${i.project})` : ""}${i.phone ? `, ${i.phone}` : ""}. ${i.href}`;
}
