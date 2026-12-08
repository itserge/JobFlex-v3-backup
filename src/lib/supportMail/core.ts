// SUPPORT MAIL · READING THE BOX (owner, 2026-10-18: we stay on Gmail) — pure.
//
// What the cron does with each unread letter in the platform mailbox, with the
// mailbox and the database behind two small interfaces so the decisions can be
// run against a fake box (qa/tests/logic/support-mail.check.ts) and the real
// one (lib/supportMail/imap.ts) alike. lib/supportMail/run.ts wires them.
//
// A LETTER IS OURS when it was sent to one of our plus-addresses
// (app+t-<ticket>-<signature>@…, lib/supportInbound), or — the fallback for a
// mail app that ignored Reply-To — when it answers one of our letters
// (In-Reply-To / References = a Message-ID we sent) or carries
// "[JobFlex <REF>]" in its subject. A letter to support@ or no-reply@ that is
// not a ticket's becomes one (below); anything else in the box is a person's
// mail and is never touched.
//
// For a letter that is ours:
//   · a broken or forged plus-address, no ticket behind it, a sender who is
//     neither the ticket's customer nor our box / an admin (lib/supportThread
//     senderOnTicket), nothing left to say → label JobFlex/Unmatched and leave
//     it UNREAD, for a person;
//   · an out-of-office / machine reply, or a letter already in the
//     conversation (its Message-ID) → dropped: read, JobFlex/Processed;
//   · otherwise its new words (the quoted letter and the signature cut,
//     HTML read as text; attachments are not carried — a note says so) are
//     added to the conversation, from the customer or from the team, by the
//     same code as a reply in the app → read, JobFlex/Processed.
// A letter FROM our own box is only ever taken through a plus-address: the
// app's own notices to the support inbox carry the ticket's ref too, and must
// not come back as "the team said". The box's other addresses (no-reply@,
// support@) are "us" the same way (lib/email/senders isOurAddress).
//
// A LETTER THAT SAYS STOP (2026-11-11). A letter that is not a ticket's, from someone outside the box and not a
// machine, is read once for its first line (lib/mailBlockShared isStopReply: "stop", "unsubscribe", "remove me",
// "opt out" and their close forms — the whole line, so "Thanks, stop by tomorrow at 3" is not). Such a letter puts
// its sender on the do-not-email list (deps.unsubscribe) and is filed read under JobFlex/Unsubscribed; any other is
// remembered as looked at (deps.checked) and left exactly as it was — unread, unlabelled, a person's.
//
// A LETTER TO SUPPORT@ OR NO-REPLY@ (2026-11-22). Every automatic letter of JobFlex's leaves from no-reply@ with
// Reply-To support@; whoever writes to either address — by Reply, by hand, or with a mail app that ignored Reply-To —
// has written to support. What is not a ticket's reply, a stop, a machine's or the team's own becomes a new ticket
// (deps.openTicket), filed read under JobFlex/Processed; a writer to no-reply@ is told so, once a day at most
// (deps.acknowledge). The support@ door opens only for letters that came after it was first switched on (deps.since):
// what lay in the box before is a person's. A MACHINE'S LETTER (out-of-office, a list, a DMARC report, another
// no-reply) opens nothing and is answered by nobody: at no-reply@ it is filed read under JobFlex/Auto, at support@ it is
// left for a person. A LETTER THAT FAILED Google's own check of its sender (dmarc=fail) is parked, never believed.
//
// A BOUNCE (lib/supportMail/bounce) — any letter from mailer-daemon / postmaster — is never a ticket, never a reply on
// one and never read for a "stop": it is read before anything else. Since 2026-12-02 every recipient it names is
// classed by its code: an address that does not exist (5.1.x, 5.2.1) goes on the undeliverable list (deps.bounced →
// lib/mailBounce: nothing but a code or a password reset goes to it after that), every one is counted by code
// (deps.bounceSeen — a 4.x.x is only counted), and the report is filed read under JobFlex/Bounced. One that cannot be
// read as a report is left for a person, unread.

import PostalMime from "postal-mime";
import { REPLY_LIMITS, checkReply } from "@/lib/supportReply";
import { emailAddressOf, htmlToText, isAutoReply, isPlusTicketAddress, refFromSubject, ticketFromPlusAddress, trimQuoted } from "@/lib/supportInbound";
import { isStopReply } from "@/lib/mailBlockShared";
import { doorOf, isOurAddress, isTeamDomain } from "@/lib/email/senders";
import { isBounceSender, readBounce, type BounceRecipient } from "./bounce";

/** What the box says about a letter before its body is read. */
export interface InboxLetter {
  uid: number;
  from: string | null;
  to: string[];
  cc: string[];
  /** Delivered-To / X-Original-To — Gmail keeps the plus-address there. */
  deliveredTo: string[];
  subject: string;
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  /** The few headers that say "a machine wrote this", lower-case names. */
  headers: Record<string, string>;
  /** Already filed under JobFlex/Unmatched by an earlier run: a person's now. */
  unmatchedBefore?: boolean;
  /** When the box took it. */
  receivedAt?: Date | null;
}

export type Door = "support" | "no-reply";

export interface InboxPort {
  /** Unread letters, oldest first, at most `limit`. */
  unseen(limit: number): Promise<InboxLetter[]>;
  /** The whole letter (RFC 822). */
  source(uid: number): Promise<Uint8Array | string>;
  /** Read + JobFlex/Processed. */
  done(uid: number): Promise<void>;
  /** JobFlex/Unmatched; stays unread. */
  unmatched(uid: number): Promise<void>;
  /** Read + JobFlex/Unsubscribed: a letter that asked us to stop, already acted on. */
  stopped(uid: number): Promise<void>;
  /** Read + JobFlex/Auto: a machine's answer to no-reply@. */
  machine(uid: number): Promise<void>;
  /** Read + JobFlex/Bounced: a delivery report. */
  bounced(uid: number): Promise<void>;
}

export type Sender = { from: "customer" | "team"; authorUserId: string | null; authorName: string };

export interface InboxDeps {
  /** The box itself (lower case) and the key its plus-addresses are signed with. */
  mailbox: string;
  secret: string;
  ticketByRef(ref: string): Promise<string | null>;
  ticketByMessageIds(ids: string[]): Promise<string | null>;
  sender(ticketId: string, address: string): Promise<Sender | null>;
  alreadyHave(messageId: string): Promise<boolean>;
  post(input: { ticketId: string; from: "customer" | "team"; body: string; authorUserId: string | null; authorName: string; emailMessageId: string | null }): Promise<boolean>;
  /** A letter that is not a ticket's: already read for a stop by an earlier run? (`key` = its Message-ID, else uid.) */
  checked?(key: string): Promise<boolean>;
  /** …and remember it as read for one. */
  markChecked?(key: string): Promise<void>;
  /** Put the sender on the do-not-email list (and stop JobFlex's letters to an account they own). */
  unsubscribe?(address: string): Promise<void>;
  /** Letters to support@ become tickets from here on (the first run with the door open). */
  since?: Date | null;
  /** One of ours: a platform admin, an address the team's notices go to. */
  isTeam?(address: string): Promise<boolean>;
  /** File the letter as a new ticket of its writer's (the same letter twice is one ticket). */
  openTicket?(input: { door: Door; address: string; name: string | null; subject: string; body: string; messageId: string | null }): Promise<{ ticketId: string }>;
  /** "We've passed your message to JobFlex support" — once a day to one address. */
  acknowledge?(input: { address: string; ticketId: string; subject: string; messageId: string | null }): Promise<boolean>;
  /** The address does not exist (lib/supportMail/bounce "dead"): on the undeliverable list (lib/mailBounce) when a
   *  letter of ours really went to it. */
  bounced?(input: { email: string; status: string; why: string }): Promise<boolean>;
  /** Every recipient a report names, whatever its class — counted by code (a 4.x.x is only counted). */
  bounceSeen?(input: BounceRecipient): Promise<void>;
}

export type LetterOutcome =
  | { uid: number; outcome: "added"; ticketId: string; from: "customer" | "team" }
  | { uid: number; outcome: "dropped"; why: "auto-reply" | "duplicate" }
  | { uid: number; outcome: "unmatched"; why: "bad-token" | "no-ticket" | "stranger" | "empty" | "ticket-gone" | "forged" }
  | { uid: number; outcome: "unsubscribed"; address: string }
  | { uid: number; outcome: "opened"; ticketId: string; door: Door; told: boolean }
  | { uid: number; outcome: "bounce"; listed: number; classes?: BounceRecipient["cls"][] }
  | { uid: number; outcome: "machine" }
  | { uid: number; outcome: "not-ours" };

export interface InboxReport {
  checked: number;
  added: number;
  dropped: number;
  unmatched: number;
  /** Letters that asked to stop: their senders are on the do-not-email list now. */
  unsubscribed: number;
  /** Letters to support@ / no-reply@ that became new tickets. */
  opened: number;
  /** Delivery reports filed. */
  bounces: number;
  /** Addresses put on the undeliverable list (they do not exist). */
  undeliverable: number;
  /** Recipients of delay / 4.x.x reports: only counted. */
  temporary: number;
  letters: LetterOutcome[];
}

/** The note that stands in for anything attached — the conversation carries words only. */
export const ATTACHMENT_NOTE = "(Attachment not carried over — see the email.)";

const bare = (id: string) => id.trim().replace(/^<|>$/g, "");

/** The ticket a letter is about, and how we know: a valid plus-address wins; a forged one is "bad-token". */
export async function ticketOf(letter: InboxLetter, deps: Pick<InboxDeps, "mailbox" | "secret" | "ticketByRef" | "ticketByMessageIds">): Promise<
  { via: "plus"; ticketId: string } | { via: "thread" | "ref"; ticketId: string } | { via: "bad-token" } | { via: "candidate-no-ticket" } | { via: "none" }
> {
  const addresses = [...letter.to, ...letter.cc, ...letter.deliveredTo];
  for (const a of addresses) {
    const id = ticketFromPlusAddress(a, { mailbox: deps.mailbox, secret: deps.secret });
    if (id) return { via: "plus", ticketId: id };
  }
  if (addresses.some((a) => isPlusTicketAddress(a, deps.mailbox))) return { via: "bad-token" };
  const ids = [letter.inReplyTo, ...letter.references].filter((x): x is string => Boolean(x)).map(bare);
  const ref = refFromSubject(letter.subject);
  if (!ids.length && !ref) return { via: "none" };
  if (ids.length) {
    const t = await deps.ticketByMessageIds(ids);
    if (t) return { via: "thread", ticketId: t };
  }
  if (ref) {
    const t = await deps.ticketByRef(ref);
    if (t) return { via: "ref", ticketId: t };
  }
  // Answers something, but nothing of ours: only a [JobFlex REF] subject makes it a candidate.
  return ref ? { via: "candidate-no-ticket" } : { via: "none" };
}

/** The letter's new words: text part (else the HTML read as text), quote and signature cut, the attachment note. */
export async function wordsOf(raw: Uint8Array | string): Promise<{ body: string; attachments: number }> {
  const parsed = await PostalMime.parse(raw);
  const text = parsed.text?.trim() ? parsed.text : parsed.html ? htmlToText(parsed.html) : "";
  const attachments = (parsed.attachments ?? []).filter((a) => a.disposition !== "inline" || Boolean(a.filename)).length;
  let body = trimQuoted(text);
  if (attachments) body = body ? `${body}\n\n${ATTACHMENT_NOTE}` : ATTACHMENT_NOTE;
  if (body.length > REPLY_LIMITS.body) body = `${body.slice(0, REPLY_LIMITS.body - 1).trimEnd()}…`;
  return { body, attachments };
}

/** A machine wrote it: never a ticket, never answered. A Google Group of our own (support@ as a group) is not one. */
export function isMachineLetter(letter: Pick<InboxLetter, "subject" | "headers" | "from">): boolean {
  const h = letter.headers;
  const ownList = /\bjobflex\.app\b/i.test(h["list-id"] ?? "");
  if (isAutoReply(letter.subject, ownList ? { ...h, precedence: "" } : h)) return true;
  if (!ownList && (h["list-id"] || h["list-unsubscribe"])) return true;
  if (/\b(bulk|junk|list|auto_reply)\b/i.test(ownList ? "" : (h["precedence"] ?? ""))) return true;
  if (/^<>$/.test((h["return-path"] ?? "").trim()) || h["x-failed-recipients"]) return true;
  if (/^report domain:/i.test(letter.subject.trim())) return true; // a DMARC report (rua=support@)
  const a = emailAddressOf(letter.from) ?? "";
  return /^(mailer-daemon|postmaster|mail-daemon|bounces?|no-?reply|do-?not-?reply|notifications?|dmarc[\w.-]*|noreply[\w.-]*|no-reply[\w.-]*)([+][^@]*)?@/i.test(a);
}

/** Google's own verdict on the sender: the address in From is somebody else's. */
export const failedDmarc = (headers: Record<string, string>): boolean => /\bdmarc=fail\b/i.test(headers["authentication-results"] ?? "");

/** "Dana Ray <dana@x.test>" → "Dana Ray". */
export function nameIn(from: string | null): string | null {
  const m = /^\s*"?([^"<]*?)"?\s*<[^>]+>\s*$/.exec(from ?? "");
  const v = m?.[1].trim() ?? "";
  return v && !v.includes("@") ? v.slice(0, 80) : null;
}

/** A delivery report: what it says, and the report filed. False when it is not one that can be read. */
async function bounceLetter(port: InboxPort, deps: InboxDeps, letter: InboxLetter): Promise<{ listed: number; classes: BounceRecipient["cls"][] } | null> {
  const raw = await port.source(letter.uid);
  const parsed = await PostalMime.parse(raw);
  const part = (parsed.attachments ?? []).find((a) => /message\/delivery-status/i.test(a.mimeType));
  const asText = (v: unknown): string => (typeof v === "string" ? v : v instanceof Uint8Array ? new TextDecoder().decode(v) : v instanceof ArrayBuffer ? new TextDecoder().decode(new Uint8Array(v)) : "");
  let status = part ? asText(part.content) : "";
  if (!/final-recipient/i.test(status)) {
    const all = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
    const at = all.search(/^(reporting-mta|final-recipient):/im);
    if (at >= 0) status = all.slice(at).split(/\r?\n--/)[0];
  }
  const report = readBounce({ status: status || null, text: parsed.text ?? "", failedHeader: letter.headers["x-failed-recipients"] });
  if (!report.isReport) return null;
  let listed = 0;
  for (const r of report.all) await deps.bounceSeen?.(r)?.catch(() => undefined);
  for (const d of report.dead) if (deps.bounced && (await deps.bounced(d))) listed += 1;
  await port.bounced(letter.uid);
  return { listed, classes: report.all.map((r) => r.cls) };
}

/** A letter that is nobody's ticket: does it ask to stop? Acted on when it does (true); remembered as looked at when
 *  it doesn't, and otherwise not touched. Machines (out-of-office, bounces) are never read for one. */
async function stopLetter(port: InboxPort, deps: InboxDeps, letter: InboxLetter, sender: string): Promise<boolean> {
  if (!deps.unsubscribe || !deps.checked || !deps.markChecked) return false;
  if (isAutoReply(letter.subject, letter.headers) || /^(mailer-daemon|postmaster|no-?reply)@/i.test(sender)) return false;
  const key = letter.messageId ? bare(letter.messageId) : `uid:${letter.uid}`;
  if (await deps.checked(key)) return false;
  const parsed = await PostalMime.parse(await port.source(letter.uid));
  const text = parsed.text?.trim() ? parsed.text : parsed.html ? htmlToText(parsed.html) : "";
  const words = trimQuoted(text);
  await deps.markChecked(key);
  if (!isStopReply(words)) return false;
  await deps.unsubscribe(sender);
  await port.stopped(letter.uid);
  return true;
}

/** One pass over the box. Never throws for one letter: a failure is logged and the letter left as it was. */
export async function processInbox(port: InboxPort, deps: InboxDeps, opts: { limit?: number; log?: (line: string) => void } = {}): Promise<InboxReport> {
  const log = opts.log ?? (() => {});
  const letters = await port.unseen(opts.limit ?? 25);
  const report: InboxReport = { checked: letters.length, added: 0, dropped: 0, unmatched: 0, unsubscribed: 0, opened: 0, bounces: 0, undeliverable: 0, temporary: 0, letters: [] };
  const record = (o: LetterOutcome) => {
    report.letters.push(o);
    if (o.outcome === "added") report.added += 1;
    else if (o.outcome === "dropped") report.dropped += 1;
    else if (o.outcome === "unmatched") report.unmatched += 1;
    else if (o.outcome === "unsubscribed") report.unsubscribed += 1;
    else if (o.outcome === "opened") report.opened += 1;
    else if (o.outcome === "bounce") {
      report.bounces += 1;
      report.undeliverable += o.listed;
      report.temporary += (o.classes ?? []).filter((c) => c === "temporary").length;
    }
  };
  const park = async (uid: number, why: Extract<LetterOutcome, { outcome: "unmatched" }>["why"]) => {
    await port.unmatched(uid);
    record({ uid, outcome: "unmatched", why });
  };

  /** A letter to support@ / no-reply@ that is nobody's ticket yet: a stop, a machine's, or a new ticket. False: not for
   *  this door, decided as before. */
  const atTheDoor = async (letter: InboxLetter, sender: string): Promise<boolean> => {
    if (!deps.openTicket) return false;
    const door = doorOf([...letter.to, ...letter.cc, ...letter.deliveredTo]);
    if (!door || isTeamDomain(sender)) return false;
    if (door === "support" && deps.since && (!letter.receivedAt || letter.receivedAt < deps.since)) return false;
    if (isMachineLetter(letter)) {
      if (door !== "no-reply") return false;
      await port.machine(letter.uid);
      record({ uid: letter.uid, outcome: "machine" });
      return true;
    }
    if (deps.isTeam && (await deps.isTeam(sender))) return false;
    if (failedDmarc(letter.headers)) {
      await park(letter.uid, "forged");
      return true;
    }
    const raw = await port.source(letter.uid);
    const parsed = await PostalMime.parse(raw);
    const { body } = await wordsOf(raw);
    if (deps.unsubscribe && isStopReply(trimQuoted(parsed.text?.trim() ? parsed.text : parsed.html ? htmlToText(parsed.html) : ""))) {
      await deps.unsubscribe(sender);
      await port.stopped(letter.uid);
      record({ uid: letter.uid, outcome: "unsubscribed", address: sender });
      return true;
    }
    const check = checkReply(body);
    if (!check.ok) {
      await park(letter.uid, "empty");
      return true;
    }
    const messageId = letter.messageId ? bare(letter.messageId) : null;
    const t = await deps.openTicket({ door, address: sender, name: nameIn(letter.from), subject: letter.subject, body: check.body, messageId });
    // Filed read before the note goes: a note that fails never makes a second ticket.
    await port.done(letter.uid);
    const told = door === "no-reply" && deps.acknowledge ? await deps.acknowledge({ address: sender, ticketId: t.ticketId, subject: letter.subject, messageId }).catch(() => false) : false;
    record({ uid: letter.uid, outcome: "opened", ticketId: t.ticketId, door, told });
    return true;
  };

  for (const letter of letters) {
    try {
      if (letter.unmatchedBefore) {
        record({ uid: letter.uid, outcome: "not-ours" }); // a person's to deal with now
        continue;
      }
      const sender = emailAddressOf(letter.from);
      const fromUs = sender === deps.mailbox || isOurAddress(sender);
      // A delivery report, before anything else: it answers our letters and carries their refs.
      if (!fromUs && isBounceSender(sender)) {
        const b = await bounceLetter(port, deps, letter);
        record(b ? { uid: letter.uid, outcome: "bounce", listed: b.listed, classes: b.classes } : { uid: letter.uid, outcome: "not-ours" });
        continue;
      }
      const t = await ticketOf(letter, deps);
      if (!fromUs && sender && (t.via === "none" || t.via === "candidate-no-ticket") && (await atTheDoor(letter, sender))) continue;
      if (t.via === "none" || (fromUs && t.via !== "plus" && t.via !== "bad-token")) {
        if (t.via === "none" && !fromUs && sender && (await stopLetter(port, deps, letter, sender))) {
          record({ uid: letter.uid, outcome: "unsubscribed", address: sender });
          continue;
        }
        record({ uid: letter.uid, outcome: "not-ours" });
        continue;
      }
      if (t.via === "bad-token") {
        await park(letter.uid, "bad-token");
        continue;
      }
      if (t.via === "candidate-no-ticket") {
        await park(letter.uid, "no-ticket");
        continue;
      }
      if (isAutoReply(letter.subject, letter.headers)) {
        await port.done(letter.uid);
        record({ uid: letter.uid, outcome: "dropped", why: "auto-reply" });
        continue;
      }
      if (letter.messageId && (await deps.alreadyHave(bare(letter.messageId)))) {
        await port.done(letter.uid);
        record({ uid: letter.uid, outcome: "dropped", why: "duplicate" });
        continue;
      }
      // Google says the From is not theirs: nobody's word, whoever it names.
      if (failedDmarc(letter.headers)) {
        await park(letter.uid, "forged");
        continue;
      }
      const who = sender ? await deps.sender(t.ticketId, sender) : null;
      // Found by its thread or its ref, not the ticket's own address, and not the ticket's person: a letter of its own.
      if (!who && sender && t.via !== "plus" && (await atTheDoor(letter, sender))) continue;
      if (!who) {
        await park(letter.uid, "stranger");
        continue;
      }
      const { body } = await wordsOf(await port.source(letter.uid));
      const check = checkReply(body);
      if (!check.ok) {
        await park(letter.uid, "empty");
        continue;
      }
      const kept = await deps.post({
        ticketId: t.ticketId,
        from: who.from,
        body: check.body,
        authorUserId: who.authorUserId,
        authorName: who.authorName,
        emailMessageId: letter.messageId ? bare(letter.messageId) : null,
      });
      if (!kept) {
        await park(letter.uid, "ticket-gone");
        continue;
      }
      await port.done(letter.uid);
      record({ uid: letter.uid, outcome: "added", ticketId: t.ticketId, from: who.from });
    } catch (err) {
      log(`letter ${letter.uid}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return report;
}
