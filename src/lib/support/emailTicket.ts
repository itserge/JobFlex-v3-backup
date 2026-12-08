import "server-only";
// SUPPORT · A LETTER BECOMES A TICKET (owner, 2026-11-22) — whoever writes to support@ or no-reply@ has written to
// support: the letter is filed as a ticket of its writer's, the way one filed in the app is (the team's email, the
// "Support" text, the support AI), and the answers go to them from support@ (lib/supportThread).
//
//   · an address with an account: the ticket is that person's, in their company — it is in their /dashboard/support;
//   · an address with no account (a homeowner, a prospect, a customer writing from another address): the ticket sits in
//     the organization made for these (slug below; no members, no plan, out of the statistics), and the AI only drafts
//     for it — a person sends.
// Who wrote, to which address and under which subject is SyncState `supportSender:<ticketId>` (no schema change); the
// letter itself is `supportLetter:<hash of its Message-ID>` → the ticket, so the same letter is one ticket and their
// next one in the thread joins it.
import { createHash } from "node:crypto";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { alertSupportTicket } from "@/lib/adminAlerts";
import { unprovenAmong } from "@/lib/emailProof";
import { ACK_WORDS, HELP_LINE, isTeamDomain } from "@/lib/email/senders";
import { notifySupportTicket, supportRecipients, supportTicketRef } from "@/lib/notify";
import { sendEmail } from "@/lib/sdk/resend";
import { setStatsHidden } from "@/lib/statsHidden";
import { answerTicketWithAi } from "@/lib/support/aiSupport";
import { replySubject } from "@/lib/supportReply";
import { emailSenderKey, ticketReplyTo, type EmailSender } from "@/lib/supportThread";
import type { Door } from "@/lib/supportMail/core";

/** The organization the tickets of people with no account sit in. */
export const NO_ACCOUNT_ORG_SLUG = "jobflex-support-mail";
const NO_ACCOUNT_ORG_NAME = "No account (by email)";

const letterKey = (messageId: string) => `supportLetter:${createHash("sha256").update(messageId.trim().replace(/^<|>$/g, "")).digest("hex").slice(0, 40)}`;

/** The ticket a letter (one of these Message-IDs) was made into. */
export async function ticketOfLetter(messageIds: string[]): Promise<string | null> {
  const keys = messageIds.filter(Boolean).slice(0, 50).map(letterKey);
  if (!keys.length) return null;
  const row = await db.syncState.findFirst({ where: { key: { in: keys } }, select: { cursor: true } });
  return row?.cursor ?? null;
}

/** One of the team: our own domain, a platform admin, an address the support notices go to. */
export async function isTeamAddress(address: string): Promise<boolean> {
  const a = address.trim().toLowerCase();
  if (isTeamDomain(a)) return true;
  if (await db.user.findFirst({ where: { email: a, isPlatformAdmin: true }, select: { id: true } })) return true;
  return (await supportRecipients().catch(() => [] as string[])).includes(a);
}

async function noAccountOrgId(): Promise<string> {
  const found = await db.organization.findUnique({ where: { slug: NO_ACCOUNT_ORG_SLUG }, select: { id: true } });
  if (found) return found.id;
  const made = await db.organization.upsert({
    where: { slug: NO_ACCOUNT_ORG_SLUG },
    update: {},
    create: { slug: NO_ACCOUNT_ORG_SLUG, name: NO_ACCOUNT_ORG_NAME, leadOffersEnabled: false },
    select: { id: true },
  });
  await setStatsHidden(made.id, true, "support mail").catch(() => undefined);
  return made.id;
}

/** "Re: Fwd: Your receipt" → "Your receipt". */
export function letterSubject(raw: string): string {
  let s = raw.replace(/\s+/g, " ").trim();
  for (let i = 0; i < 5; i++) s = s.replace(/^(re|fw|fwd|aw|wg|sv|ответ|отв)\s*(\[\d+\])?\s*:\s*/i, "");
  return s.slice(0, 200).trim();
}

export async function openTicketFromLetter(input: { door: Door; address: string; name: string | null; subject: string; body: string; messageId: string | null }): Promise<{ ticketId: string }> {
  if (input.messageId) {
    const had = await ticketOfLetter([input.messageId]);
    if (had) return { ticketId: had };
  }
  const email = input.address.trim().toLowerCase();
  // An address an account holds without having proven it (lib/emailProof) is not that account's word.
  const user = (await unprovenAmong([email])).size
    ? null
    : await db.user.findUnique({
        where: { email },
        select: { id: true, name: true, memberships: { where: { organization: { deletedAt: null } }, orderBy: { createdAt: "asc" }, select: { organizationId: true, role: true } } },
      });
  const seat = user?.memberships.find((m) => m.role === "OWNER") ?? user?.memberships[0] ?? null;
  const organizationId = seat?.organizationId ?? (await noAccountOrgId());
  const subject = letterSubject(input.subject) || input.body.split("\n").find((l) => l.trim())?.trim().slice(0, 80) || "(no subject)";
  const sender: EmailSender = { email, name: user?.name?.trim() || input.name, door: input.door, subject: input.subject.trim().slice(0, 300), account: !!user };

  const ticket = await db.$transaction(async (tx) => {
    const t = await tx.supportTicket.create({
      data: { organizationId, userId: user?.id ?? null, subject, body: input.body, category: "general", priority: "normal", status: "OPEN" },
      select: { id: true, organization: { select: { name: true } } },
    });
    await tx.syncState.create({ data: { key: emailSenderKey(t.id), cursor: JSON.stringify(sender) } });
    if (input.messageId) await tx.syncState.create({ data: { key: letterKey(input.messageId), cursor: t.id } });
    return t;
  });
  const ref = supportTicketRef(ticket.id);
  console.info(`[support-mail] ${ref}: a letter to ${input.door}@ is a ticket (${user ? "an account" : "no account"})`);

  await notifySupportTicket({
    ticketId: ticket.id,
    replyTo: ticketReplyTo(ticket.id),
    ref,
    subject,
    body: input.door === "no-reply" ? `(Replied to no-reply · "${sender.subject || subject}")\n\n${input.body}` : input.body,
    category: "general",
    priority: "normal",
    orgName: ticket.organization.name,
    submitterEmail: email,
  });
  await alertSupportTicket({ orgName: seat ? ticket.organization.name : (sender.name ?? email), subject, ref });
  const ask = () =>
    answerTicketWithAi(ticket.id, { trigger: "new" }).then(
      () => undefined,
      (err) => console.error(`[support-ai] ticket ${ref} was not answered:`, err instanceof Error ? err.message : err),
    );
  try {
    after(ask);
    revalidatePath("/dashboard/support");
    revalidatePath("/admin/support");
    revalidatePath("/admin");
  } catch {
    /* outside a request (a script): the safety net's cron answers it, and there is nothing to re-read */
  }
  return { ticketId: ticket.id };
}

// ── The note to a writer to no-reply@ ───────────────────────────────────────

const ACK_EVERY_MS = 24 * 3600_000;
const ackKey = (email: string) => `supportMail:ack:${email}`;

/** Once a day to one address: the day is claimed before the send, and given back when it did not go. */
export async function acknowledgeNoReply(input: { address: string; ticketId: string; subject: string; messageId: string | null }): Promise<boolean> {
  const email = input.address.trim().toLowerCase();
  const key = ackKey(email);
  const now = Date.now();
  const row = await db.syncState.findUnique({ where: { key }, select: { cursor: true } });
  if (row && now - Number(row.cursor) < ACK_EVERY_MS) return false;
  const cursor = String(now);
  if (row) {
    const r = await db.syncState.updateMany({ where: { key, cursor: row.cursor }, data: { cursor } });
    if (r.count !== 1) return false;
  } else {
    try {
      await db.syncState.create({ data: { key, cursor } });
    } catch {
      return false;
    }
  }
  const id = input.messageId ? `<${input.messageId.replace(/^<|>$/g, "")}>` : null;
  try {
    const ref = supportTicketRef(input.ticketId);
    await sendEmail({
      mailClass: "transactional",
      to: email,
      subject: replySubject({ subject: letterSubject(input.subject), ref }),
      html: `<p style="font:15px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1a1a1a;">${ACK_WORDS}</p><p style="font:13px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#6a6a6a;">${HELP_LINE}</p>`,
      text: `${ACK_WORDS}\n\n${HELP_LINE}`,
      // Their answer joins the same ticket.
      replyTo: ticketReplyTo(input.ticketId) ?? undefined,
      // A machine's letter, said so: another machine does not answer it (RFC 3834).
      headers: { "Auto-Submitted": "auto-replied", "X-Auto-Response-Suppress": "All", ...(id ? { "In-Reply-To": id, References: id } : {}) },
      kind: "support",
    });
    return true;
  } catch (err) {
    console.error(`[support-mail] the note to a writer to no-reply@ did not go:`, err instanceof Error ? err.message : err);
    await db.syncState.deleteMany({ where: { key, cursor } }).catch(() => undefined);
    return false;
  }
}
