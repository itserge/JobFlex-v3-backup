// THE UNDELIVERABLE LIST — the pure half (2026-12-02; the database half is lib/mailBounce).
//
// An address a letter of ours came back from for good — "the email account that you tried to reach does not exist"
// (5.1.x, 5.2.1; lib/supportMail/bounce classifyBounce "dead") — is written as SyncState `mailBounce:<address>` =
// { code, why, at, first, count } by the support-mail cron, which reads the delivery reports in the platform mailbox.
// From then on NOTHING goes to it but a letter the person asked for this minute: a sign-in / sign-up code, a password
// reset (REQUESTED_KINDS) — they may have fixed the address, and only a code proves it. Every other letter — bills,
// receipts, notices, a company's letters to its client, marketing — is left out and logged as skipped
// ("mail-bounce:skipped"): the address does not exist, so the letter would only come back again.
//
// It is not the do-not-email list (lib/mailBlockShared): that one is a person's wish and stops marketing only. The
// rows that list wrote for bounces before this one existed (source "bounce", 2026-11-22 → 2026-12-02) count here too.
//
// It goes away when the address is proven: a code from that inbox typed back (actions/emailFix), or an admin's Remove.

import type { EmailKind } from "@/lib/emailLogShared";

export const MAIL_BOUNCE_PREFIX = "mailBounce:";
export const mailBounceKey = (email: string): string => `${MAIL_BOUNCE_PREFIX}${email.trim().toLowerCase()}`;
/** One row per UTC day: how many reports of each code the cron read (temporary ones are only counted, here). */
export const MAIL_BOUNCE_DAY_PREFIX = "mailBounceDay:";
export const mailBounceDayKey = (day: string): string => `${MAIL_BOUNCE_DAY_PREFIX}${day}`;

export interface MailBounce {
  email: string;
  /** The report's status code, "5.1.1". */
  code: string;
  /** The receiving server's words, short. */
  why: string;
  /** The last report (ISO). */
  at: string;
  /** The first report (ISO). */
  first: string;
  /** Reports read for it. */
  count: number;
  /** "dsn": written by the cron; "legacy": a do-not-email row of source "bounce" from before. */
  from: "dsn" | "legacy";
}

/** The letters that still go to an undeliverable or unconfirmed address (owner, 2026-12-02): the ones the person asked
 *  for themselves — a code, a password reset — and an invite, whose link is itself the proof of the inbox. */
export const REQUESTED_KINDS: readonly EmailKind[] = ["otp", "password-reset", "invite"];
export const isRequestedKind = (kind: EmailKind | null | undefined): boolean => !!kind && REQUESTED_KINDS.includes(kind);

const lower = (r: string): string => {
  const s = r.trim();
  return (s.match(/<([^>]+)>/)?.[1] ?? s).trim().toLowerCase();
};

/** The recipients a letter of this kind may still go to, given the undeliverable addresses (lower case). */
export function deliverableAmong(recipients: readonly string[], bounced: ReadonlySet<string>, kind: EmailKind | null | undefined): string[] {
  if (isRequestedKind(kind) || !bounced.size) return [...recipients];
  return recipients.filter((r) => !bounced.has(lower(r)));
}

export function parseMailBounce(email: string, cursor: string | null | undefined): MailBounce | null {
  try {
    const v = JSON.parse(cursor ?? "") as Partial<MailBounce>;
    const at = typeof v.at === "string" ? v.at : "";
    return { email, code: typeof v.code === "string" ? v.code : "", why: typeof v.why === "string" ? v.why : "", at, first: typeof v.first === "string" ? v.first : at, count: typeof v.count === "number" ? v.count : 1, from: "dsn" };
  } catch {
    return null;
  }
}

/** A do-not-email row of source "bounce" (lib/mailBlock, 2026-11-22): "Our letter came back: 5.1.1 — 550-5.1.1 The…". */
export function bounceFromLegacy(email: string, reason: string, at: string): MailBounce {
  const code = (/\b(\d\.\d{1,3}\.\d{1,3})\b/.exec(reason) ?? [])[1] ?? "";
  const why = reason.replace(/^Our letter came back:\s*\d\.\d{1,3}\.\d{1,3}\s*—?\s*/, "").slice(0, 200);
  return { email, code, why, at, first: at, count: 1, from: "legacy" };
}

/** "Address does not exist" — the admin's and the owner's words for a dead code. */
export function bounceWords(b: Pick<MailBounce, "code">): string {
  if (/^5\.1\.(2|10)$/.test(b.code)) return "Email domain does not exist";
  if (b.code === "5.2.1") return "Mailbox is closed";
  return "Address does not exist";
}
