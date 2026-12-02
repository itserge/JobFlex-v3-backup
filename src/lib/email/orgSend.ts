// Server-only. Sends an org's outbound email the "right" way: through the org's
// connected Gmail when they've opted in, otherwise through the platform transport
// (Resend/SMTP) under the company's name, with the contractor set as reply-to.
// Centralizes the decision so follow-ups (and future senders) share one code path.
import { db } from "@/lib/db";
import { sendEmail, withoutBlocked, withoutBounced } from "@/lib/sdk/resend";
import { companyFrom } from "@/lib/email/senders";
import { parseGmailSettings } from "@/lib/settings";
import { gmailErrorText, isGmailGrantDead, isGmailOAuthConfigured, openGmailTokens, sendViaGmail } from "@/lib/sdk/gmail";
import { ActivityKind } from "@/lib/prismaEnums";
import type { EmailKind } from "@/lib/emailLog";
import type { MailClass } from "@/lib/mailBlockShared";

export interface OrgEmailSender {
  /** When known, a dead Gmail grant is marked on the row by id; without it
   *  the row is found by the stored grant itself. */
  id?: string;
  name: string | null;
  gmailSettingsJson: string | null;
  gmailTokensJson: string | null;
  billingEmail: string | null;
}

/** Reply-to: the org's configured reply-to, else its billing email. */
export function orgReplyTo(org: {
  gmailSettingsJson: string | null;
  billingEmail: string | null;
}): string | undefined {
  const rt = parseGmailSettings(org.gmailSettingsJson).replyTo?.trim();
  return rt || org.billingEmail || undefined;
}

/** A company's reply address with nothing set for it: its owner's (one that is a real mailbox). */
export async function ownerReplyTo(organizationId: string | null | undefined): Promise<string | undefined> {
  if (!organizationId) return undefined;
  const m = await db.membership
    .findFirst({ where: { organizationId, role: "OWNER" }, orderBy: { createdAt: "asc" }, select: { user: { select: { email: true } } } })
    .catch(() => null);
  const email = m?.user.email ?? "";
  return email && !/\.(invalid|local)\s*$/i.test(email) ? email : undefined;
}

/** From and Reply-To for a company's letter sent with sendEmail itself (to its crew, or a price from its website): the
 *  company's name on our address, the answer to the company. */
export async function companySender(organizationId: string): Promise<{ from: string; replyTo?: string }> {
  const org = await db.organization.findUnique({ where: { id: organizationId }, select: { name: true, gmailSettingsJson: true, billingEmail: true } }).catch(() => null);
  const replyTo = (org ? orgReplyTo(org) : undefined) ?? (await ownerReplyTo(organizationId));
  return { from: companyFrom(org?.name), ...(replyTo ? { replyTo } : {}) };
}

export interface OrgEmailResult {
  via: "gmail" | "resend";
  /** Every recipient is on the do-not-email list (lib/mailBlock): nothing went, by either transport. */
  blocked?: true;
  /** Set when the org meant to send from Gmail and the platform sent instead:
   *  "revoked" — Google refused the grant and it has been dropped (Settings
   *  now says so); "failed" — a passing error, the grant is kept. */
  gmailFallback?: "failed" | "revoked";
}

/** Google refused the grant for good: drop the tokens and remember why, so
 *  Settings stops saying "Connected" and offers Reconnect. */
async function markGmailRevoked(org: OrgEmailSender, reason: string): Promise<void> {
  const settings = parseGmailSettings(org.gmailSettingsJson);
  const next = { ...settings, connected: false, revokedAt: new Date().toISOString(), revokedReason: reason.slice(0, 160) };
  const where = org.id ? { id: org.id } : { gmailTokensJson: org.gmailTokensJson ?? "" };
  await db.organization
    .updateMany({ where, data: { gmailTokensJson: null, gmailSettingsJson: JSON.stringify(next) } })
    .catch((err) => console.warn("[sendOrgEmail] could not mark the Gmail grant revoked:", err instanceof Error ? err.message : err));
}

/** The two transports, replaceable by scripts/qa/gmail-fallback.check.ts. */
export interface OrgEmailTransports {
  gmail: typeof sendViaGmail;
  platform: typeof sendEmail;
}

export async function sendOrgEmail(
  org: OrgEmailSender,
  opts: {
    to: string | string[];
    subject: string;
    html: string;
    kind?: EmailKind;
    /** Marketing (stopped for a listed address) or transactional (always goes); absent = marketing (lib/mailBlockShared). */
    mailClass?: MailClass;
    /** A Reply-To of the caller's own (2026-11-08, the subcontractors plan, part 2: a request's reply address,
     *  rfq-<token>@<inbound domain>, so the sub's answer lands in JobFlex). Default: the org's reply-to. */
    replyTo?: string;
    /** Extra mail headers (the inbox's In-Reply-To / References; List-Unsubscribe). The Gmail transport carries only
     *  the two List-Unsubscribe headers. */
    headers?: Record<string, string>;
    /** The client this letter is for (Smart CRM part 2): with the inbox receiving, the Reply-To becomes the
     *  client's thread address, so their answer lands in JobFlex — unless the caller set replyTo itself. */
    clientId?: string | null;
    /** The company, for the thread lookup, when the org row the caller holds was selected without its id. */
    organizationId?: string | null;
  },
  transports: OrgEmailTransports = { gmail: sendViaGmail, platform: sendEmail },
): Promise<OrgEmailResult> {
  const settings = parseGmailSettings(org.gmailSettingsJson);
  // THE DO-NOT-EMAIL LIST (lib/mailBlock, 2026-11-11), asked before either transport — the company's own Gmail too.
  // THE UNDELIVERABLE LIST (lib/mailBounce, 2026-12-02) first: a client's address that does not exist gets nothing.
  const all = Array.isArray(opts.to) ? opts.to : [opts.to];
  const deliverable = await withoutBounced(all, opts.kind);
  const kept = await withoutBlocked(deliverable, opts.mailClass);
  if (!kept.length) {
    try {
      const { recordEmail } = await import("@/lib/emailLog");
      await recordEmail({ to: all, subject: opts.subject, kind: opts.kind, transport: "skipped", status: "skipped", providerId: deliverable.length ? "mail-block:skipped" : "mail-bounce:skipped", durationMs: 0, organizationId: org.id ?? opts.organizationId ?? null });
    } catch {
      /* the log never stops anything */
    }
    return { via: "resend", blocked: true };
  }
  if (kept.length < all.length) opts = { ...opts, to: kept };
  let threadReplyTo: string | null = null;
  const orgId = org.id ?? opts.organizationId ?? null;
  if (!opts.replyTo?.trim() && opts.clientId && orgId) {
    const { clientReplyTo } = await import("@/lib/inbox/server");
    threadReplyTo = await clientReplyTo(orgId, opts.clientId).catch(() => null);
  }
  // Always the company's: a client's answer never lands with JobFlex support.
  const replyTo = opts.replyTo?.trim() || threadReplyTo || orgReplyTo(org) || (await ownerReplyTo(orgId));
  let gmailFallback: OrgEmailResult["gmailFallback"];

  // Prefer the org's own Gmail when connected + opted in + OAuth configured.
  if (settings.connected && settings.sendFromUser && isGmailOAuthConfigured() && org.gmailTokensJson) {
    try {
      const tokens = openGmailTokens(org.gmailTokensJson);
      if (tokens && tokens.refreshToken && tokens.email) {
        const to = Array.isArray(opts.to) ? opts.to.join(", ") : opts.to;
        await transports.gmail(tokens, {
          to,
          subject: opts.subject,
          html: opts.html,
          fromName: settings.displayName || org.name || undefined,
          replyTo,
          headers: opts.headers,
        });
        return { via: "gmail" };
      }
    } catch (err) {
      // Never let a Gmail hiccup drop the email — fall through to the platform.
      const text = gmailErrorText(err);
      console.warn("[sendOrgEmail] Gmail send failed, falling back to Resend:", text);
      if (isGmailGrantDead(err)) {
        await markGmailRevoked(org, text);
        gmailFallback = "revoked";
      } else {
        gmailFallback = "failed";
      }
    }
  }

  await transports.platform({ to: opts.to, subject: opts.subject, html: opts.html, from: companyFrom(org.name), replyTo, headers: opts.headers, kind: opts.kind, mailClass: opts.mailClass, organizationId: orgId });
  return gmailFallback ? { via: "resend", gmailFallback } : { via: "resend" };
}

/** The one line the contractor sees in the proposal's activity when the mail
 *  they meant to send from Gmail went out from the JobFlex address instead. */
export async function noteGmailFallback(
  res: OrgEmailResult,
  ctx: { organizationId: string; proposalId?: string | null; clientId?: string | null; what: string },
): Promise<void> {
  if (!res.gmailFallback) return;
  const summary =
    res.gmailFallback === "revoked"
      ? `${ctx.what} went out from the JobFlex address — Google no longer accepts your Gmail connection. Reconnect it in Settings → Integrations → Gmail.`
      : `${ctx.what} went out from the JobFlex address — the send from your Gmail failed this time.`;
  await db.activityEvent
    .create({
      data: {
        organizationId: ctx.organizationId,
        proposalId: ctx.proposalId ?? null,
        clientId: ctx.clientId ?? null,
        kind: ActivityKind.EMAIL,
        summary,
        meta: JSON.stringify({ gmailFallback: res.gmailFallback }),
      },
    })
    .catch((err) => console.warn("[sendOrgEmail] could not write the fallback note:", err instanceof Error ? err.message : err));
}
