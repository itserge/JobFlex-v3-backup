// A MESSAGE TO A SUBCONTRACTOR, FROM JOBFLEX (2026-11-18 — owner: "if I want to text a subcontractor or call from the
// project it redirects me to the phone … it should be running through the Twilio phone number … so we don't have to
// switch to any different devices for emailing, texting. It should be working all from one place."). The words both
// sides share. Pure.
//
// Email leaves through the company's own email. A text leaves from the company's own texting number — and the
// company's number may text someone outside the team only after they agreed (lib/sms/consent): the sub ticks it on
// their quote page, or the office records that the sub told them it is OK. Until then the window says so in plain
// words and offers the two ways on: record the yes, or text from the person's own phone.

export type MessageChannel = "email" | "sms";

/** Whether a text can go from the company's number right now, and if not, the one thing in the way. */
export type TextState =
  | "ok"
  /** No mobile on file. */
  | "no-phone"
  /** They replied STOP, or the office turned their texts off. */
  | "opted-out"
  /** The company has no texting number of its own yet. */
  | "no-number"
  /** The plan has no Text messaging tool. */
  | "not-on-plan"
  /** They have not agreed to texts yet. */
  | "no-consent"
  /** Texting is not switched on on this server (a test copy). */
  | "off";

export type Consent = { at: string; source: string; by: string | null };

export type PersonChannels = {
  name: string;
  email: string | null;
  phone: string | null;
  /** The company's texting number, as it shows on the sub's phone. */
  from: string | null;
  text: TextState;
  consent: Consent | null;
};

const dayOf = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) || d.getTime() === 0 ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

/** "(866) 321-6753" from +18663216753; anything else as it is. */
export function phoneWords(e164: string | null | undefined): string {
  const d = (e164 ?? "").replace(/[^\d]/g, "");
  const ten = d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
  return ten.length === 10 ? `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}` : (e164 ?? "");
}

/** How the yes was given, for the line under the box. */
export function consentWords(c: Consent | null, name: string): string {
  if (!c) return "";
  const day = dayOf(c.at);
  const on = day ? ` on ${day}` : "";
  if (c.source === "sub-page") return `${name} agreed to texts on their quote page${on}.`;
  if (c.source === "office") return `${c.by || "The office"} recorded that ${name} agreed to texts${on}.`;
  return `${name} agreed to texts${on}.`;
}

/** What stands in a text's way, said to the person who pressed Text — and which fix the window offers:
 *  "consent" = record the sub's yes; "settings" = the Texting page; "plan" = the plan page; null = nothing here. */
export function textBlock(state: TextState, name: string): { words: string; fix: "consent" | "settings" | "plan" | null } | null {
  switch (state) {
    case "ok":
      return null;
    case "no-phone":
      return { words: `${name} has no mobile number on file — add one on their card, or email them.`, fix: null };
    case "opted-out":
      return { words: `${name} asked not to get texts (they replied STOP, or texts were turned off for them). Email them, or call.`, fix: null };
    case "no-number":
      return { words: "Your company has no texting number of its own yet. Get one on the Texting page — the carriers take about two weeks to approve it.", fix: "settings" };
    case "not-on-plan":
      return { words: "Texts to people outside your team come with Text messaging — add it to your plan.", fix: "plan" };
    case "no-consent":
      return { words: `${name} hasn't agreed to texts yet. Your company's number may text someone outside your team only after they say yes — the carriers approved the number on that promise.`, fix: "consent" };
    case "off":
      return { words: "Texting is not switched on on this server, so nothing will reach a phone from here.", fix: null };
  }
}

/** What the window says after a send, by what happened to it. */
export function sentWords(channel: MessageChannel, name: string, delivered: boolean): string {
  if (channel === "email") return `Emailed ${name}. Their answer comes to your company's email.`;
  return delivered ? `Texted ${name} from your company's number. Their answer shows in the Inbox, and you get it by text too.` : `Not sent — texting is not switched on on this server.`;
}

export const MESSAGE_MAX = { sms: 600, email: 6000, subject: 160 } as const;

/** The first line, for the trail. */
export function firstLine(s: string): string {
  const line = s.split("\n")[0].trim();
  return line.length > 90 ? `${line.slice(0, 89)}…` : line;
}
