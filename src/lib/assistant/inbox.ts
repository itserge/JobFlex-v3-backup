import "server-only";
// THE INBOX, FOR THE OPERATOR (Smart CRM part 2, 2026-11-08): "who's waiting for an answer", "what did Olga
// write" — read from the same threads the Inbox page draws (lib/inbox); and "tell Olga we'll switch to composite"
// — reply_client, read back word for word and sent only on a yes, by email or text through the same cores.
//
// SEND_MESSAGE (owner, 2026-12-08: "send SMS to the client so that it would do it … full control for text messaging,
// also full control to follow up leads, write emails, follow-ups"). reply_client reached CLIENTS only, by name; a
// lead — the person a follow-up is most often for — could not be texted or emailed at all, and a text that could not
// go was read back, approved, and then answered "Texts can't go out from here right now" with no reason. send_message
// is the same send for a client OR a lead (lib/assistant/contact), and it asks what texting needs BEFORE the read-back:
// the company's number, STOP, and the person's own yes to texts (lib/sms/consent — a company's number texts someone
// off the team only after they agreed). When a text cannot go it says exactly why and offers the email or the desk's
// call. reply_client stays for the read-backs already waiting, and is no longer shown to the model.

import { z } from "zod";
import { db } from "@/lib/db";
import type { ReadTool, WriteTool } from "@/lib/assistant/tools";
import { findClients } from "@/lib/assistant/find";
import { contactNamed } from "@/lib/assistant/contact";
import { ensureThread, readThreadMessages, replyByEmail, replyByText } from "@/lib/inbox/server";
import { findClientForLead } from "@/lib/leadClient";
import { toE164 } from "@/lib/phone";
import { hasTextConsent, isTeamPhone } from "@/lib/sms/consent";
import { TEXTING_NOT_ON_PLAN_MESSAGE, TRIAL_TEXT_MESSAGE, type SendTextResult } from "@/lib/sms/send";
import { houseLineFor } from "@/lib/sms/houseLine";

const dayWords = (d: Date, tz: string) => {
  try {
    return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: tz }).format(d);
  } catch {
    return d.toISOString().slice(0, 16).replace("T", " ");
  }
};

const inbox: ReadTool<{ which: "waiting" | "urgent" | "all"; name: string | null }> = {
  kind: "read",
  name: "inbox",
  need: "clients.read",
  card: {
    label: "Inbox",
    purpose: "Client conversations: who is waiting for an answer, what is urgent, and one client's latest messages with the AI's reading of them.",
    when: "'Who's waiting for an answer', 'any urgent messages', 'what did Olga write': inbox(which, name). With a name, it returns that client's last messages and what the AI read in them; without, the threads that need us.",
    objects: ["client"],
    effect: "read",
    group: "people",
    version: 1,
    since: "2026-11-08",
    samples: [
      { say: "who's waiting for an answer?", args: { which: "waiting", name: null } },
      { say: "what did Olga write?", args: { which: "all", name: "Olga" } },
    ],
  },
  description:
    "The client inbox. Without a name: the threads that need an answer (waiting), the urgent ones, or every open one, newest first, each with its last line. With a name: that client's last messages (texts, emails, calls) oldest first, and the AI's reading of their newest message (intent, changes, deadlines, promises) — an AI reading, not a record.",
  params: z.object({
    which: z.enum(["waiting", "urgent", "all"]).describe("waiting = needs our answer; urgent = flagged urgent; all = every open thread"),
    name: z.string().max(120).nullable().describe("one client's name to read their thread; null for the list"),
  }),
  async run({ actor }, args) {
    const org = actor.organizationId;
    const tz = actor.timezone;
    if (args.name) {
      let hits = await findClients(org, args.name);
      if (!hits.length) return { notFound: `No client matches ${args.name}.` };
      // Several by that name: the one we're actually talking with, when exactly one has a conversation.
      if (hits.length > 1) {
        const talking = await db.clientThread.findMany({ where: { organizationId: org, clientId: { in: hits.map((h) => h.id) } }, select: { clientId: true } });
        const ids = new Set(talking.map((t) => t.clientId));
        const withThread = hits.filter((h) => ids.has(h.id));
        if (withThread.length === 1) hits = withThread;
      }
      if (hits.length > 1) return { several: hits.slice(0, 3).map((h) => `${h.name}${h.city ? ` (${h.city})` : ""}`).join("; ") };
      const c = hits[0];
      const t = await ensureThread(org, { clientId: c.id, name: c.name, email: c.email, phone: c.phone });
      const msgs = await readThreadMessages({ id: t.id, organizationId: org, email: c.email, phone: c.phone }, 8);
      const read = t.aiReadJson ? (JSON.parse(t.aiReadJson) as Record<string, unknown>) : null;
      return {
        client: c.name,
        status: t.status === "NEEDS_REPLY" ? "waiting for our answer" : t.status === "WAITING" ? "we're waiting on them" : t.status.toLowerCase(),
        messages: msgs.map((m) => `${dayWords(m.at, tz)} · ${m.direction === "IN" ? "they" : "we"} (${m.channel.toLowerCase()}): ${m.body.slice(0, 240)}`),
        aiReading: read ? { intent: read.intent, summary: read.summary, changes: read.changes, deadlines: read.deadlines, promises: read.promises, suggested: read.suggested } : null,
      };
    }
    const where =
      args.which === "urgent" ? { organizationId: org, urgent: true, status: { not: "CLOSED" } } : args.which === "waiting" ? { organizationId: org, status: "NEEDS_REPLY" } : { organizationId: org, status: { not: "CLOSED" } };
    const rows = await db.clientThread.findMany({ where, orderBy: { lastAt: "desc" }, take: 12, select: { name: true, lastAt: true, lastPreview: true, lastChannel: true, urgent: true, status: true } });
    return {
      count: rows.length,
      threads: rows.map((r) => `${r.name}${r.urgent ? " [URGENT]" : ""} — ${dayWords(r.lastAt, tz)} by ${(r.lastChannel ?? "message").toLowerCase()}: ${r.lastPreview ?? ""}`),
      page: "/dashboard/inbox",
    };
  },
};

const replyArgs = z.object({
  name: z.string().min(1).max(120).describe("the client's name"),
  channel: z.enum(["email", "text"]).describe("email or text"),
  message: z.string().min(2).max(1200).describe("the words to send, exactly as they should read"),
});
type ReplyArgs = z.infer<typeof replyArgs>;
const replyPayload = replyArgs.extend({ clientId: z.string(), threadId: z.string() });

const replyClient: WriteTool<ReplyArgs, z.infer<typeof replyPayload>> = {
  kind: "write",
  name: "reply_client",
  need: "clients.write",
  card: {
    label: "Reply to a client",
    purpose: "Answer a client by email or text from the inbox — read back word for word, sent on a yes, filed on their thread.",
    when: "'Tell Olga we'll switch to composite', 'text John the visit is at 9': reply_client(name, channel, message). Write the message as it will read, in first person; never promise a price or a date the conversation didn't give.",
    objects: ["client"],
    effect: "message",
    group: "people",
    version: 1,
    since: "2026-11-08",
    // (send_message does this for clients and leads; what was already read back still sends)
    deprecated: "2026-12-08",
    samples: [{ say: "email Olga that we'll switch the deck to composite and send the new price today", args: { name: "Olga", channel: "email", message: "Hi Olga — we'll switch the deck to composite and send you the updated price today." } }],
  },
  description:
    "Send a client a message by email or text, from the company, on their inbox thread. The message is read back word for word and goes only on a yes. Email goes with the thread's reply address so their answer lands back in the inbox; a text goes from the company's number (consent and quiet hours apply).",
  params: replyArgs,
  payload: replyPayload,
  async plan({ actor }, args) {
    const hits = await findClients(actor.organizationId, args.name);
    if (!hits.length) return { ok: false, say: `I can't find a client named ${args.name}.` };
    if (hits.length > 1) return { ok: false, say: `Which one? ${hits.slice(0, 3).map((h, i) => `${i + 1}. ${h.name}${h.city ? ` (${h.city})` : ""}`).join(" ")}` };
    const c = hits[0];
    if (args.channel === "email" && !c.email) return { ok: false, say: `${c.name} has no email on file — text them, or add one first.` };
    if (args.channel === "text" && !c.phone) return { ok: false, say: `${c.name} has no phone on file — email them, or add one first.` };
    const t = await ensureThread(actor.organizationId, { clientId: c.id, name: c.name, email: c.email, phone: c.phone });
    return { ok: true, payload: { ...args, clientId: c.id, threadId: t.id }, readback: `${args.channel === "email" ? "Email" : "Text"} ${c.name}: "${args.message}"` };
  },
  async execute({ actor }, p) {
    if (p.channel === "email") {
      const r = await replyByEmail(p.threadId, actor.organizationId, actor.userId, { body: p.message });
      return { say: r.ok ? `Emailed ${p.name}. It's on their thread in the Inbox.` : `That email didn't go: ${r.error}` };
    }
    const r = await replyByText(p.threadId, actor.organizationId, { body: p.message, userId: actor.userId });
    return { say: textResultWords(r, p.name) };
  },
};

// ── send_message: a client or a lead, by text or email ───────────────────────

const NO_NUMBER = "Your company has no texting number yet (Settings → Text messaging).";

/** What a text's own result means, said plainly — every reason the texting core gives (lib/sms/send). */
export function textResultWords(r: SendTextResult, name: string): string {
  if (r.ok) {
    if (r.status !== "SKIPPED") return r.status === "HELD" ? `Held for the morning (quiet hours) — it texts ${name} on its own.` : `Sent — the text went to ${name}.`;
    if (r.why === "no-number") return `No text went out: ${NO_NUMBER} I can email them instead.`;
    if (r.why === "no-consent") return `No text went out: ${name} hasn't agreed to get texts from your number yet. I can email them instead.`;
    return "No text went out: texting isn't connected here.";
  }
  const why: Record<typeof r.reason, string> = {
    "invalid-number": `${name}'s phone number on file isn't one a text can reach.`,
    "opted-out": `${name} texted STOP, so no text can go to that number.`,
    duplicate: `the same text went to ${name} a few minutes ago.`,
    cap: "today's limit of texts is reached.",
    trial: TRIAL_TEXT_MESSAGE,
    "plan-ended": "your plan has ended, so the company's number sends nothing.",
    allowance: "this month's texts are used up.",
    "not-on-plan": TEXTING_NOT_ON_PLAN_MESSAGE,
    "limiter-down": "texting is paused for a moment — try again in a minute.",
    failed: "the phone company refused it.",
  };
  return `No text went out: ${why[r.reason] ?? "it failed."}`;
}

/** Why a text cannot go to this person from this company — asked before the read-back — or null. */
async function textBlock(organizationId: string, name: string, rawPhone: string | null): Promise<string | null> {
  const phone = toE164(rawPhone ?? "");
  if (!phone) return `${name} has no mobile number on file that a text can reach.`;
  const [org, stopped, team] = await Promise.all([
    db.organization.findUnique({ where: { id: organizationId }, select: { smsFromNumber: true } }),
    db.smsOptOut.findUnique({ where: { phone }, select: { phone: true } }).catch(() => null),
    isTeamPhone(organizationId, phone).catch(() => false),
  ]);
  if (stopped) return `${name} texted STOP to your number, so no text can go to them.`;
  if (!org?.smsFromNumber && !(await houseLineFor(organizationId).catch(() => null))) return NO_NUMBER;
  if (!team && !(await hasTextConsent(organizationId, phone).catch(() => false))) return `${name} hasn't agreed to get texts from your number yet, so a text can't go to them.`;
  return null;
}

const sendArgs = z.object({
  name: z.string().min(1).max(120).describe("the person's name as said"),
  who: z.enum(["client", "lead"]).nullable().describe("what they said the person is; null when they didn't say — both are searched"),
  id: z.string().min(1).max(64).nullable().describe("the client's or the lead's id when a look-up in this conversation gave it; null otherwise"),
  channel: z.enum(["text", "email"]).describe("text (SMS) or email — what they asked for; when they didn't say: text for a line or two, email for anything longer"),
  subject: z.string().max(160).nullable().describe("an email's subject line; null for a text, or to answer under the conversation's own subject"),
  message: z.string().min(2).max(1200).describe("the words to send, exactly as they should read, in first person as the company"),
});
type SendArgs = z.infer<typeof sendArgs>;
const sendPayload = z.object({ what: z.enum(["client", "lead"]), id: z.string(), name: z.string(), threadId: z.string(), channel: z.enum(["text", "email"]), subject: z.string().nullable(), message: z.string() });

const sendMessage: WriteTool<SendArgs, z.infer<typeof sendPayload>> = {
  kind: "write",
  name: "send_message",
  need: "clients.write",
  card: {
    label: "Message to a client or lead",
    purpose: "Send one client or one lead a text message or an email from the company — a reply, a follow-up, a heads-up — read back word for word, sent on a yes, filed on their conversation.",
    when: "'Text John we're running an hour late', 'send an SMS to the lead Dana', 'email Olga the new price is coming today', 'follow up with Mike about his estimate', 'write to the lead from yesterday': send_message(name, who, id, channel, subject, message). YOU write the message from what they said — short, friendly, first person as the company, signed with nothing — and never promise a price or a date they didn't give. A follow-up says what it follows up on and asks one easy question. If a text can't go to that person the answer says why: offer the email or a desk call.",
    objects: ["client", "lead"],
    effect: "message",
    group: "people",
    version: 1,
    since: "2026-12-08",
    samples: [
      { say: "text John Smith that we're running an hour late", args: { name: "John Smith", who: null, id: null, channel: "text", subject: null, message: "Hi John — we're running about an hour late today. Sorry for the wait, see you soon." } },
      { say: "email the lead Dana and follow up on her fence estimate", args: { name: "Dana", who: "lead", id: null, channel: "email", subject: "Your fence estimate", message: "Hi Dana — just checking in on the fence estimate we sent. Any questions I can answer, or a good time to talk it through?" } },
    ],
  },
  description:
    "Send ONE client or ONE lead a message from the company, by text (SMS, from the company's own number) or by email, on their inbox conversation so the answer comes back to the Inbox. The message is read back word for word and goes only on a yes. A text needs the company's texting number and the person's own agreement to texts, and never goes to someone who replied STOP — when it can't go the reason comes back at once, before any read-back. Use for a reply, a follow-up with a lead or a client, a heads-up about timing. Not for the crew (text_crew), a proposal (send_proposal), an invoice or a payment reminder.",
  params: sendArgs,
  payload: sendPayload,
  async plan({ actor }, a) {
    const got = await contactNamed(actor, { name: a.name, who: a.who, id: a.id }, { prefer: "client" });
    if (!got.ok) return got;
    const c = got.c;
    const org = actor.organizationId;
    const canEmail = Boolean(c.email?.trim());
    if (a.channel === "email" && !canEmail) return { ok: false, say: `${c.name} has no email on file — text them, or add an email first.` };
    if (a.channel === "text") {
      const no = await textBlock(org, c.name, c.phone);
      if (no) return { ok: false, say: `${no} ${canEmail ? `I can email them at ${c.email} instead — want me to?` : "They have no email on file either — a call is the way to reach them."}` };
    }
    // A lead who is already a client keeps ONE conversation: the client's.
    const asClient = c.what === "lead" ? await findClientForLead(org, { email: c.email, phone: c.phone }).catch(() => null) : null;
    const t = await ensureThread(org, c.what === "client" ? { clientId: c.id, name: c.name, email: c.email, phone: c.phone } : { ...(asClient ? { clientId: asClient.id } : {}), leadId: c.id, name: c.name, email: c.email, phone: c.phone });
    const subject = a.channel === "email" ? a.subject?.trim() || null : null;
    return {
      ok: true,
      payload: { what: c.what, id: c.id, name: c.name, threadId: t.id, channel: a.channel, subject, message: a.message.trim() },
      readback: `${a.channel === "email" ? "Email" : "Text"} ${c.name} (${c.what})${subject ? ` — subject "${subject}"` : ""}: "${a.message.trim()}"`,
    };
  },
  async execute({ actor }, p) {
    // A message that did not go is a change that FAILED (thrown: the card then says so) — never "Completed".
    if (p.channel === "email") {
      const r = await replyByEmail(p.threadId, actor.organizationId, actor.userId, { body: p.message, subject: p.subject });
      if (!r.ok) throw new Error(`That email didn't go: ${r.error ?? "it was refused."}`);
      return { say: `Sent — the email went to ${p.name}. Their answer lands in the Inbox.` };
    }
    const r = await replyByText(p.threadId, actor.organizationId, { body: p.message, userId: actor.userId });
    const say = textResultWords(r, p.name);
    if (!r.ok || r.status === "SKIPPED") throw new Error(say);
    return { say };
  },
};

export const INBOX_TOOLS = [inbox, replyClient, sendMessage] as const;
