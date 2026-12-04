import "server-only";
// A MESSAGE TO A SUBCONTRACTOR, FROM JOBFLEX — the sending (2026-11-18; the words are ./shared).
//
//   · contractorChannels — what can reach this sub right now: their email, their mobile, the company's texting number,
//     and the one thing in a text's way if there is one (no yes yet, STOP, no number, the plan).
//   · messageContractor  — one message on one channel. Email through the company's own email (sendOrgEmail, the same
//     transport as every other letter); a text through THE chokepoint (lib/sms/send), which keeps every rule it has —
//     nothing here goes around it. The message is put on the sub's thread in the Inbox (theirs by phone or email,
//     named for them), so their answer lands under their name and the office answers from one place; and on the
//     project's trail.
//   · setContractorTexts — the office records that the sub said yes (their name and the day are kept), or takes it
//     back.
import { db } from "@/lib/db";
import { toE164 } from "@/lib/phone";
import { logActivity, TRAIL_KINDS } from "@/lib/activityLog";
import { sendOrgEmail } from "@/lib/email/orgSend";
import { isTwilioEnabled } from "@/lib/sdk/twilio";
import { sendText } from "@/lib/sms/send";
import { dropTextConsent, isTeamPhone, recordSubTextConsent, textConsentOf } from "@/lib/sms/consent";
import { houseLineFor } from "@/lib/sms/houseLine";
import { toolsTextingClosed } from "@/lib/toolPlans/allowances";
import { firstLine, MESSAGE_MAX, type MessageChannel, type PersonChannels, type TextState } from "./shared";
import { inboundReplyTo } from "@/lib/subInbound/config";
import { subjectTag } from "@/lib/subInbound/shared";

const SUB = { id: true, name: true, email: true, phone: true, textsOptOut: true } as const;

export async function contractorChannels(organizationId: string, contractorId: string): Promise<PersonChannels | null> {
  const c = await db.contractor.findFirst({ where: { id: contractorId, organizationId }, select: SUB });
  if (!c) return null;
  const phone = toE164(c.phone ?? "");
  const [org, consent, twilio] = await Promise.all([
    db.organization.findUnique({ where: { id: organizationId }, select: { smsFromNumber: true } }),
    textConsentOf(organizationId, c.phone),
    isTwilioEnabled().catch(() => false),
  ]);
  const from = org?.smsFromNumber ?? (await houseLineFor(organizationId).catch(() => null));
  let text: TextState = "ok";
  if (!phone) text = "no-phone";
  else if (c.textsOptOut || (await db.smsOptOut.findUnique({ where: { phone }, select: { phone: true } }).catch(() => null))) text = "opted-out";
  else if (!from) text = "no-number";
  else {
    const team = await isTeamPhone(organizationId, phone).catch(() => false);
    if (!team && (await toolsTextingClosed(organizationId).catch(() => false))) text = "not-on-plan";
    else if (!team && !consent) text = "no-consent";
    else if (!twilio) text = "off";
  }
  return { name: c.name, email: c.email?.trim() || null, phone: c.phone?.trim() || null, from, text, consent };
}

/**
 * WHETHER A TEXT CAN GO TO THIS PHONE, AND IF NOT THE ONE THING IN THE WAY — for anyone by their number (audit brief 09,
 * 2026-11-30). The Inbox asked only for the company's own number, so it greyed out Text for a phone the Clients message
 * window texted fine: the sender also lends JobFlex's own line to JobFlex's own company (lib/sms/houseLine). The same
 * order as lib/sms/send decides it: a phone, no STOP, a number to send from, the plan's texting, their yes (a team
 * phone needs none), and texting switched on here.
 */
export async function phoneTextState(organizationId: string, rawPhone: string | null | undefined): Promise<{ text: TextState; from: string | null }> {
  const phone = toE164(rawPhone ?? "");
  const [org, consent, twilio] = await Promise.all([
    db.organization.findUnique({ where: { id: organizationId }, select: { smsFromNumber: true } }),
    phone ? textConsentOf(organizationId, phone).catch(() => null) : Promise.resolve(null),
    isTwilioEnabled().catch(() => false),
  ]);
  const from = org?.smsFromNumber ?? (await houseLineFor(organizationId).catch(() => null));
  let text: TextState = "ok";
  if (!phone) text = "no-phone";
  else if (await db.smsOptOut.findUnique({ where: { phone }, select: { phone: true } }).catch(() => null)) text = "opted-out";
  else if (!from) text = "no-number";
  else {
    const team = await isTeamPhone(organizationId, phone).catch(() => false);
    if (!team && (await toolsTextingClosed(organizationId).catch(() => false))) text = "not-on-plan";
    else if (!team && !consent) text = "no-consent";
    else if (!twilio) text = "off";
  }
  return { text, from };
}

/** The typed words as an email's body: everything literal, a blank line a new paragraph. */
function textToHtml(body: string): string {
  const escaped = body.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return escaped
    .split(/\n{2,}/)
    .map((para) => `<p style="margin:0 0 14px">${para.replace(/\n/g, "<br>")}</p>`)
    .join("");
}

export type MessageResult = { ok: true; channel: MessageChannel; delivered: boolean } | { ok: false; error: string };

export async function messageContractor(
  organizationId: string,
  actor: { id: string; name: string | null; email: string | null },
  input: { contractorId: string; projectId: string | null; channel: MessageChannel; subject?: string | null; body: string },
): Promise<MessageResult> {
  const body = input.body.trim();
  if (!body) return { ok: false, error: "Write the message first." };
  const c = await db.contractor.findFirst({ where: { id: input.contractorId, organizationId }, select: SUB });
  if (!c) return { ok: false, error: "That subcontractor is not on your list any more." };
  const project = input.projectId ? await db.project.findFirst({ where: { id: input.projectId, organizationId }, select: { id: true, name: true } }) : null;
  let delivered = true;
  let subject: string | null = null;

  if (input.channel === "email") {
    if (!c.email?.trim()) return { ok: false, error: `${c.name} has no email on file.` };
    const org = await db.organization.findUnique({ where: { id: organizationId }, select: { id: true, name: true, gmailSettingsJson: true, gmailTokensJson: true, billingEmail: true } });
    if (!org) return { ok: false, error: "Company not found." };
    subject = (input.subject ?? "").trim().slice(0, MESSAGE_MAX.subject) || (project ? `${project.name} — a message from ${org.name ?? "your contractor"}` : `A message from ${org.name ?? "your contractor"}`);
    // A sub still pricing a request on this project (2026-11-19 — owner: a sub "returned their quote and price and it
    // didn't appear here"; their answer to a message went to the company's own inbox): the letter carries that
    // request's own reply address and its [RFQ-n] tag, like the request's email, so what they answer — a price, their
    // estimate — lands on their quote (lib/subInbound). Replies by email off, or nothing open: the company's reply-to.
    const open = project
      ? await db.projectSubQuote
          .findFirst({ where: { organizationId, projectId: project.id, contractorId: c.id, status: { in: ["ASKED", "VIEWED", "QUOTED", "REVISION"] } }, orderBy: [{ sentAt: "desc" }, { askedAt: "desc" }], select: { publicToken: true, request: { select: { number: true } } } })
          .catch(() => null)
      : null;
    const replyTo = open ? inboundReplyTo(open.publicToken) : null;
    if (replyTo && open?.request) {
      const tag = subjectTag(open.request.number);
      if (!subject.includes(tag)) subject = `${subject} ${tag}`;
    }
    try {
      await sendOrgEmail(org, { mailClass: "transactional", to: c.email.trim(), subject, html: textToHtml(body.slice(0, MESSAGE_MAX.email)), organizationId, ...(replyTo ? { replyTo } : {}) });
    } catch (err) {
      console.warn("[project-message] email failed:", err instanceof Error ? err.message : err);
      return { ok: false, error: "The email did not go out — check the address and try again." };
    }
  } else {
    if (!c.phone?.trim()) return { ok: false, error: `${c.name} has no mobile number on file.` };
    if (c.textsOptOut) return { ok: false, error: `Texts are turned off for ${c.name}.` };
    // From the company's own number, through the one chokepoint: STOP, the caps, the plan and the yes are its rules.
    const res = await sendText({ organizationId, to: c.phone, body: body.slice(0, MESSAGE_MAX.sms), kind: "sub-message" });
    if (!res.ok) {
      const why: Record<string, string> = {
        "opted-out": `${c.name} replied STOP — they get no texts.`,
        "invalid-number": `${c.name}'s number is not a US or Canadian mobile.`,
        duplicate: "That same text just went to them — wait a few minutes before sending it again.",
        cap: "Today's limit of texts is reached — try tomorrow, or email them.",
        trial: "The free trial without a card sends no texts. Add a card to unlock texting.",
        "plan-ended": "Your plan has ended, so texts are paused.",
        allowance: "This month's texts are used up — they start again next month.",
        "not-on-plan": "Texts to people outside your team come with Text messaging — add it to your plan.",
        "limiter-down": "Texting is paused for a moment — try again shortly.",
        failed: "The text did not go out — try again.",
      };
      return { ok: false, error: why[res.reason] ?? "The text did not go out." };
    }
    if (res.status === "SKIPPED" && res.why === "no-number") return { ok: false, error: "Your company has no texting number of its own yet — get one on the Texting page." };
    if (res.status === "SKIPPED" && res.why === "no-consent") return { ok: false, error: `${c.name} hasn't agreed to texts yet — record their yes first, or text them from your own phone.` };
    delivered = res.status === "SENT" || res.status === "HELD";
  }

  // On their thread in the Inbox, under their name; and on the project's trail.
  try {
    const { recordOutboundTo } = await import("@/lib/inbox/server");
    await recordOutboundTo(organizationId, { name: c.name, email: c.email, phone: c.phone }, { channel: input.channel === "email" ? "EMAIL" : "SMS", subject, body, toAddr: input.channel === "email" ? c.email : c.phone, userId: actor.id });
  } catch (err) {
    console.warn("[project-message] not put on the inbox thread:", err instanceof Error ? err.message : err);
  }
  await logActivity({
    organizationId,
    actorId: actor.id,
    kind: TRAIL_KINDS.PROJECT,
    summary: input.channel === "email" ? `Emailed ${c.name} — ${firstLine(subject || body)}` : `Texted ${c.name} — ${firstLine(body)}`,
    meta: { projectId: project?.id ?? null, contractorId: c.id, channel: input.channel },
  }).catch(() => {});
  return { ok: true, channel: input.channel, delivered };
}

/** The office records the sub's yes, or takes it back. */
export async function setContractorTexts(organizationId: string, actor: { id: string; name: string | null; email: string | null }, contractorId: string, yes: boolean, projectId: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const c = await db.contractor.findFirst({ where: { id: contractorId, organizationId }, select: SUB });
  if (!c) return { ok: false, error: "That subcontractor is not on your list any more." };
  if (!c.phone?.trim() || !toE164(c.phone)) return { ok: false, error: `${c.name} has no mobile number on file.` };
  if (yes) await recordSubTextConsent(organizationId, c.phone, { source: "office", name: c.name, by: actor.name?.trim() || actor.email || "The office", actorId: actor.id, projectId, contractorId: c.id });
  else await dropTextConsent(organizationId, c.phone, { name: c.name, actorId: actor.id, contractorId: c.id });
  return { ok: true };
}
