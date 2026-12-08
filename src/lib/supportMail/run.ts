import "server-only";
// SUPPORT MAIL · ONE RUN OF THE CRON (2026-10-18) — /api/cron/support-mail.
//
// Reads the platform mailbox (lib/supportMail/imap — or, for a local test, the
// folder box of lib/supportMail/mockPort), decides each letter
// (lib/supportMail/core) and adds the replies to their tickets through the one
// path every door takes (lib/support/acceptMessage). Production only
// (lib/supportMail/config); off it, or without a mailbox, it returns at once
// and says why. A failed login or a broken run is logged and kept, never
// thrown: the cron answers 200 either way, and /admin/health shows
// "Support inbox · last checked / last error" from SyncState
// `supportMail:status`. Two runs never overlap (a 2-minute lease).
import { db } from "@/lib/db";
import { supportMailConfig } from "./config";
import { processInbox, type InboxDeps, type InboxReport } from "./core";
import { withGmailInbox } from "./imap";
import { mockInboxDir, withMockInbox } from "./mockPort";
import { senderOnTicket } from "@/lib/supportThread";
import { isOurAddress } from "@/lib/email/senders";
import { acknowledgeNoReply, isTeamAddress, openTicketFromLetter, ticketOfLetter } from "@/lib/support/emailTicket";
import { acceptSupportMessage } from "@/lib/support/acceptMessage";
import { writeMailBlock } from "@/lib/mailBlock";
import { countBounceReport, readMailBounce, writeMailBounce } from "@/lib/mailBounce";
import { writeOptOut } from "@/lib/adminMail/optout";

export const SUPPORT_MAIL_STATUS_KEY = "supportMail:status";
const LEASE_KEY = "supportMail:lease";
/** The letters that are nobody's ticket and were already read for a "stop" (lib/supportMail/core stopLetter). */
const STOP_CHECKED_KEY = "supportMail:stopChecked";
const STOP_CHECKED_KEEP = 1000;
/** When letters to support@ began to become tickets (the first run with this code): older ones stay a person's. */
const DOOR_SINCE_KEY = "supportMail:doorSince";
const LEASE_MS = 2 * 60_000;

export interface SupportMailStatus {
  /** The last time the box was read to the end. */
  checkedAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
  /** The last run's counts. */
  last?: { checked: number; added: number; dropped: number; unmatched: number; unsubscribed?: number; opened?: number; bounces?: number; undeliverable?: number; temporary?: number };
}

export async function readSupportMailStatus(): Promise<SupportMailStatus | null> {
  const row = await db.syncState.findUnique({ where: { key: SUPPORT_MAIL_STATUS_KEY } }).catch(() => null);
  if (!row) return null;
  try {
    return JSON.parse(row.cursor) as SupportMailStatus;
  } catch {
    return null;
  }
}

async function writeStatus(patch: Partial<SupportMailStatus>): Promise<void> {
  const prev = (await readSupportMailStatus()) ?? { checkedAt: null, lastError: null, lastErrorAt: null };
  const cursor = JSON.stringify({ ...prev, ...patch });
  await db.syncState
    .upsert({ where: { key: SUPPORT_MAIL_STATUS_KEY }, create: { key: SUPPORT_MAIL_STATUS_KEY, cursor }, update: { cursor } })
    .catch(() => undefined);
}

/** A 2-minute lease in SyncState: a run that finds a live one steps aside. */
async function takeLease(): Promise<boolean> {
  const now = Date.now();
  const row = await db.syncState.findUnique({ where: { key: LEASE_KEY } }).catch(() => null);
  if (row && Number(row.cursor) > now) return false;
  const cursor = String(now + LEASE_MS);
  try {
    if (row) {
      const r = await db.syncState.updateMany({ where: { key: LEASE_KEY, cursor: row.cursor }, data: { cursor } });
      return r.count === 1;
    }
    await db.syncState.create({ data: { key: LEASE_KEY, cursor } });
    return true;
  } catch {
    return false;
  }
}
async function dropLease(): Promise<void> {
  await db.syncState.updateMany({ where: { key: LEASE_KEY }, data: { cursor: "0" } }).catch(() => undefined);
}

/** A login failure or a socket error, in words, with nothing secret in it. */
function errorWords(err: unknown, pass: string): string {
  const e = err as { responseText?: string; message?: string; code?: string };
  const text = (e?.responseText || e?.message || String(err)).replace(pass, "•••").slice(0, 300);
  return e?.code ? `${text} (${e.code})` : text;
}

async function readStopChecked(): Promise<string[]> {
  const row = await db.syncState.findUnique({ where: { key: STOP_CHECKED_KEY }, select: { cursor: true } }).catch(() => null);
  try {
    const v = JSON.parse(row?.cursor ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

async function doorSince(): Promise<Date> {
  const row = await db.syncState.findUnique({ where: { key: DOOR_SINCE_KEY }, select: { cursor: true } });
  const at = row ? new Date(row.cursor) : null;
  if (at && !Number.isNaN(at.getTime())) return at;
  // A few minutes back, so a letter that came while this deployment was going out is not missed.
  const now = new Date(Date.now() - 10 * 60_000);
  await db.syncState.upsert({ where: { key: DOOR_SINCE_KEY }, create: { key: DOOR_SINCE_KEY, cursor: now.toISOString() }, update: { cursor: now.toISOString() } });
  return now;
}

function depsFor(mailbox: string, secret: string, since: Date): InboxDeps {
  const variants = (id: string) => [id, `<${id}>`];
  return {
    mailbox,
    secret,
    async ticketByRef(ref) {
      const t = await db.supportTicket.findFirst({ where: { id: { endsWith: ref.toLowerCase() } }, orderBy: { createdAt: "desc" }, select: { id: true } });
      return t?.id ?? null;
    },
    async ticketByMessageIds(ids) {
      const m = await db.supportMessage.findFirst({ where: { emailMessageId: { in: ids.flatMap(variants) } }, select: { ticketId: true } });
      if (m) return m.ticketId;
      // The letter a ticket was made from: their next one in the same thread.
      return ticketOfLetter(ids);
    },
    async sender(ticketId, address) {
      if (address === mailbox || isOurAddress(address)) return { from: "team", authorUserId: null, authorName: "JobFlex support" };
      return senderOnTicket(ticketId, address);
    },
    async alreadyHave(messageId) {
      return Boolean(await db.supportMessage.findFirst({ where: { emailMessageId: { in: variants(messageId) } }, select: { id: true } })) || Boolean(await ticketOfLetter([messageId]));
    },
    async post(input) {
      const r = await acceptSupportMessage({ ...input, channel: "email" });
      return Boolean(r);
    },
    async checked(key) {
      return (await readStopChecked()).includes(key);
    },
    async markChecked(key) {
      const list = [key, ...(await readStopChecked()).filter((k) => k !== key)].slice(0, STOP_CHECKED_KEEP);
      const cursor = JSON.stringify(list);
      await db.syncState.upsert({ where: { key: STOP_CHECKED_KEY }, create: { key: STOP_CHECKED_KEY, cursor }, update: { cursor } });
    },
    since,
    isTeam: isTeamAddress,
    openTicket: openTicketFromLetter,
    acknowledge: acknowledgeNoReply,
    async bounced({ email, status, why }) {
      // Only an address a letter of ours went to: a made-up report lists nobody. THE UNDELIVERABLE LIST (lib/mailBounce,
      // 2026-12-02), not the do-not-email one: nothing but a code or a password reset goes to it from now on.
      const sent = await db.emailLog.findFirst({ where: { to: { contains: email }, createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } }, select: { id: true } });
      if (!sent || isOurAddress(email)) return false;
      const known = await readMailBounce(email);
      const listed = await writeMailBounce(email, { code: status, why });
      if (listed && !known) console.info(`[support-mail] the address does not exist: …@${email.split("@")[1]} (${status}) — on the undeliverable list`);
      return listed && !known;
    },
    async bounceSeen(r) {
      await countBounceReport(r.status, r.cls);
      // Our own box over its sending limit: nobody's address is wrong, our letters are not leaving.
      if (r.cls === "quota") console.error(`[support-mail] OUR SENDING LIMIT: a report says ${r.status} — ${r.why.slice(0, 160)}`);
    },
    async unsubscribe(address) {
      // The do-not-email list (lib/mailBlock), and JobFlex's own letters to every account this address owns.
      await writeMailBlock(address, { source: "reply", reason: "Replied “stop” to an email from JobFlex" });
      // Accounts keep their address in lower case (the sign-up and the sign-in lower it), as emailAddressOf does.
      const owned = await db.membership.findMany({ where: { role: "OWNER", user: { email: address.toLowerCase() } }, select: { organizationId: true } });
      for (const m of owned) await writeOptOut(m.organizationId, "reply");
      console.info(`[support-mail] a reply asked to stop: …@${address.split("@")[1] ?? ""} is on the do-not-email list${owned.length ? ` (owner of ${owned.length} account${owned.length === 1 ? "" : "s"})` : ""}`);
    },
  };
}

export type SupportMailRun =
  | { ok: true; skipped: string }
  | { ok: true; report: Omit<InboxReport, "letters">; letters: InboxReport["letters"] }
  | { ok: false; error: string };

export async function runSupportMail(): Promise<SupportMailRun> {
  const cfg = supportMailConfig();
  if (!cfg.ok) {
    console.info(`[support-mail] skipped: ${cfg.why}`);
    return { ok: true, skipped: cfg.why };
  }
  if (!(await takeLease())) return { ok: true, skipped: "another run holds the box" };
  const { config } = cfg;
  const mock = mockInboxDir();
  try {
    const deps = depsFor(config.user, config.secret, await doorSince());
    const log = (line: string) => console.warn(`[support-mail] ${line}`);
    const report = mock
      ? await withMockInbox(mock, (port) => processInbox(port, deps, { log }))
      : await withGmailInbox(config, (port) => processInbox(port, deps, { log }));
    const { letters, ...counts } = report;
    await writeStatus({ checkedAt: new Date().toISOString(), last: counts });
    if (counts.added || counts.unmatched || counts.dropped || counts.unsubscribed || counts.opened || counts.bounces) {
      console.info(`[support-mail] ${counts.checked} unread · ${counts.added} added · ${counts.dropped} dropped · ${counts.unmatched} unmatched · ${counts.unsubscribed} unsubscribed · ${counts.opened} new tickets · ${counts.bounces} bounced (${counts.undeliverable} undeliverable, ${counts.temporary} temporary)`);
    }
    return { ok: true, report: counts, letters };
  } catch (err) {
    const error = errorWords(err, config.pass);
    console.error(`[support-mail] the box could not be read: ${error}`);
    await writeStatus({ lastError: error, lastErrorAt: new Date().toISOString() });
    return { ok: false, error };
  } finally {
    await dropLease();
  }
}
