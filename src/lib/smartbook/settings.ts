// SMARTBOOK · THE SETTINGS (owner, 2026-10-31: "the calendar from JobFlex would offer availability by text or email
// or calling from AI desk … super smart … easy for clients and easy for contractors").
//
// One blob per company in SyncState `smartbook:settings:<orgId>` (no schema change), healed on every read. Off until
// the owner turns it on; `onSince` is when — a lead that came in before it is never contacted on its own.
//
// Pure, no imports beyond the source vocabulary: the settings pane, the engine and the QA read it.
import { leadSourceOf, type LeadSourceKey } from "@/lib/leads/sources";

/** Which leads SmartBook answers by itself. "other" is everything a person added or imported. */
export interface SmartBookSources {
  facebook: boolean;
  website: boolean;
  /** The Lead Center (JobFlex sent it). */
  jobflex: boolean;
  /** A message left with the AI desk. */
  desk: boolean;
  other: boolean;
}

export interface SmartBookSettings {
  on: boolean;
  /** ISO — when it was last turned on. */
  onSince: string | null;
  sources: SmartBookSources;
  text: boolean;
  email: boolean;
  /** One AI call when a lead hasn't answered in 2 business hours (owner, 2026-10-31: off until switched on). */
  call: boolean;
  /** The booking visit type offered; null = the first estimate visit. */
  serviceKey: string | null;
  /** How many times the first message offers (2–4). */
  offers: number;
  /** A time the customer suggests: ask the contractor (the owner's flow), or book it when the calendar is free. */
  ownTime: "ask" | "auto";
  /** The first text in the owner's words, or null for SmartBook's own. */
  firstMessage: string | null;
}

export const smartBookSettingsKey = (organizationId: string) => `smartbook:settings:${organizationId}`;

export const DEFAULT_SMARTBOOK: SmartBookSettings = {
  on: false,
  onSince: null,
  sources: { facebook: true, website: true, jobflex: true, desk: true, other: false },
  text: true,
  email: true,
  call: false,
  serviceKey: null,
  offers: 3,
  ownTime: "ask",
  firstMessage: null,
};

/** The longest first message the owner may write — it still has to fit the times and the STOP line in a text. */
export const FIRST_MESSAGE_MAX = 400;

export function parseSmartBookSettings(cursor: string | null | undefined): SmartBookSettings {
  const d = DEFAULT_SMARTBOOK;
  if (!cursor) return { ...d, sources: { ...d.sources } };
  try {
    const v = JSON.parse(cursor) as Partial<SmartBookSettings> & { sources?: Partial<SmartBookSources> };
    const s: Partial<SmartBookSources> = v.sources ?? {};
    const bool = (x: unknown, dflt: boolean) => (typeof x === "boolean" ? x : dflt);
    const offers = typeof v.offers === "number" && Number.isFinite(v.offers) ? Math.min(4, Math.max(2, Math.round(v.offers))) : d.offers;
    const onSince = typeof v.onSince === "string" && Number.isFinite(Date.parse(v.onSince)) ? v.onSince : null;
    const firstMessage = typeof v.firstMessage === "string" && v.firstMessage.trim() ? v.firstMessage.trim().slice(0, FIRST_MESSAGE_MAX) : null;
    return {
      on: bool(v.on, d.on),
      onSince,
      sources: {
        facebook: bool(s.facebook, d.sources.facebook),
        website: bool(s.website, d.sources.website),
        jobflex: bool(s.jobflex, d.sources.jobflex),
        desk: bool(s.desk, d.sources.desk),
        other: bool(s.other, d.sources.other),
      },
      text: bool(v.text, d.text),
      email: bool(v.email, d.email),
      call: bool(v.call, d.call),
      serviceKey: typeof v.serviceKey === "string" && v.serviceKey.trim() ? v.serviceKey.trim().slice(0, 80) : null,
      offers,
      ownTime: v.ownTime === "auto" ? "auto" : "ask",
      firstMessage,
    };
  } catch {
    return { ...d, sources: { ...d.sources } };
  }
}

/** Which switch a lead's stored source falls under. Booked visits never reach SmartBook (they already have a time). */
export function sourceGroup(source: string | null | undefined): keyof SmartBookSources | null {
  const key: LeadSourceKey = leadSourceOf(source).key;
  if (key === "booking") return null;
  if (key === "facebook" || key === "instagram") return "facebook";
  if (key === "website") return "website";
  if (key === "jobflex") return "jobflex";
  if (key === "ai-desk" || key === "phone") return "desk";
  return "other";
}

/**
 * Does SmartBook answer a lead from this source on its own? The path that made the lead names its group (a lead typed
 * in by hand with "Phone" as its source is not a desk message); `sourceGroup` reads a stored lead's source.
 */
export function sourceAllowed(settings: SmartBookSettings, group: keyof SmartBookSources | null): boolean {
  return group ? settings.sources[group] : false;
}

/**
 * WHERE "SEND ME A TEST" REALLY GOES, AND WHY NOT THE OTHER WAY (audit brief 09, 2026-11-30). The line under the button
 * promised "a text to … and an email to …" whenever the person had a verified mobile and an email — even with SmartBook's
 * texts off, or no texting number, when the test (lib/smartbook/engine startSmartBookTest) sends the email only. It now
 * names the channel the test will use and the reason a text won't go: the same three conditions the engine checks.
 */
export function smartBookTestWords(a: { text: boolean; email: boolean; textingNumber: boolean; phone: string | null; myEmail: string | null }): string {
  const byText = a.text && a.textingNumber && !!a.phone;
  const byMail = a.email && !!a.myEmail;
  const noText = !a.text ? "texts are off above" : !a.textingNumber ? "your company has no texting number yet (Texting page)" : !a.phone ? "verify your mobile in Notifications to get the text" : null;
  if (byText && byMail) return `The test plays you as a new lead: a text to ${a.phone} and an email to ${a.myEmail}. Nothing is booked.`;
  if (byText) return `The test plays you as a new lead: a text to ${a.phone}${a.email ? "" : " (email is off above)"}. Nothing is booked.`;
  if (byMail) return `The test plays you as a new lead: an email to ${a.myEmail} only — no text, because ${noText}. Nothing is booked.`;
  return `The test can't go yet: ${noText ?? "no way to reach you"}${a.email ? (a.myEmail ? "" : ", and your account has no email") : ", and email is off above"}.`;
}

/**
 * WHERE THIS ACCOUNT SETS THE HOURS SMARTBOOK OFFERS (audit brief 10, SET-004, 2026-12-01). The pane's two warnings —
 * "booking is off" and "nothing is open in the next N days" — linked to Online booking, a page still in early access:
 * every other account was sent on to Overview, twice, with nothing said. The same hours are set on the AI desk's
 * Booking step, open to customers since 2026-11-11 (actions/aiDesk saveDeskBooking). So: Online booking for the
 * accounts that have it, the desk's Booking step for the rest, and — when the plan has no AI desk — the reason and
 * where plans are, instead of a link that goes nowhere. Following the link only opens a page: nothing is saved by it.
 */
export function smartBookHoursPlace(a: { onlineBooking: boolean; deskOpen: boolean }): { href: string | null; label: string; why: string | null } {
  if (a.onlineBooking) return { href: "/dashboard/booking", label: "Online booking", why: null };
  if (a.deskOpen) return { href: "/dashboard/phone?tab=settings&step=booking", label: "AI desk → Booking", why: null };
  return { href: null, label: "AI desk → Booking", why: "The hours are set on the AI desk page, and the AI desk isn't on your plan." };
}

/**
 * HOW SMARTBOOK CAN REACH A LEAD RIGHT NOW (audit brief 10, SET-002) — said beside "How it reaches them". The two
 * notes there promised "SmartBook emails until…" even with Email unticked, and said nothing when neither way was
 * ticked. Each case now says what really happens and the one next step; an email-only setup is told it needs no
 * texting number at all. `fix: "texting"` = the note ends with the link to the Texting page.
 */
export function smartBookReach(a: { text: boolean; email: boolean; textingNumber: boolean; textsUsed: boolean }): Array<{ tone: "warn" | "note"; words: string; fix: "texting" | null }> {
  if (!a.text && !a.email) return [{ tone: "warn", words: "Neither Text nor Email is ticked, so SmartBook can't reach a lead. Tick at least one.", fix: null }];
  const out: Array<{ tone: "warn" | "note"; words: string; fix: "texting" | null }> = [];
  if (a.text && !a.textingNumber) {
    out.push(
      a.email
        ? { tone: "warn", words: "No texting number yet — until you get one, SmartBook reaches leads by email only. Nothing else is needed for email. Get a number in", fix: "texting" }
        : { tone: "warn", words: "No texting number yet, and Email is unticked — SmartBook can't reach a lead. Tick Email, or get a number in", fix: "texting" },
    );
  } else if (a.text && a.textsUsed) {
    out.push(
      a.email
        ? { tone: "warn", words: "This month's texts are used — SmartBook goes on by email until next month.", fix: null }
        : { tone: "warn", words: "This month's texts are used, and Email is unticked — SmartBook can't reach a lead until next month. Tick Email to keep going.", fix: null },
    );
  }
  if (!a.text && a.email) out.push({ tone: "note", words: "Email only: no texting number is needed. A lead who left only a phone number is not reached.", fix: null });
  return out;
}
