import "server-only";
// "CAN WE TEXT YOU?" — THE PERSON'S OWN YES, ASKED BY EMAIL (owner, 2026-12-08, the AI Operator's voice control part
// 2: "a way for a client to agree to texts"). A company's number texts someone off the team only after THEY agreed
// (lib/sms/consent) — the Facebook form's box, the website's, SmartBook's page, the AI desk on a call. A client typed in
// by hand or a lead from an import had none of those, so every text to them was refused, and the office had no way to
// ask. Now the Operator ("ask Dana if we can text her") emails them one short note with a link; on that page THEY tick
// "Text me" and press the button — the same words and the same box as SmartBook's "Prefer texts?" — and their yes is
// kept as any other ("email-tap"), with a thank-you text that says how to stop. Nobody in the office can tick it for
// them: the yes is the person's own, or there is none.
//
//   askTextConsent   the link for one person (a SyncState row, 30 days), and the email's words
//   consentAskView   what the page shows: the company, the number, already agreed or not
//   sayYesToTexts    the page's button: their yes kept, the trail, one thank-you text from the company's number
import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { toE164 } from "@/lib/phone";
import { prettyPhone } from "@/lib/aiDesk/shared";
import { appBaseUrl } from "@/lib/appUrl";
import { hasTextConsent, recordTextConsent } from "@/lib/sms/consent";
import { replyByText } from "@/lib/inbox/server";

const PREFIX = "txtok:";
const LIFE_MS = 30 * 86_400_000;

type Ask = { org: string; phone: string; name: string; leadId: string | null; clientId: string | null; threadId: string | null; by: string | null; at: string; exp: string; yesAt?: string };

const keyOf = (token: string) => `${PREFIX}${token}`;
const clean = (token: string) => String(token ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);

async function readAsk(token: string): Promise<Ask | null> {
  const t = clean(token);
  if (t.length < 16) return null;
  const row = await db.syncState.findUnique({ where: { key: keyOf(t) }, select: { cursor: true } }).catch(() => null);
  if (!row?.cursor) return null;
  try {
    const a = JSON.parse(row.cursor) as Ask;
    return a && typeof a.org === "string" && typeof a.phone === "string" ? a : null;
  } catch {
    return null;
  }
}

/** The first name a note can greet them by. */
const firstOf = (name: string) => {
  const f = name.trim().split(/\s+/)[0] ?? "";
  return /^[A-Za-z][A-Za-z'’-]{1,}$/.test(f) ? f : null;
};

/** One link for one person's yes, and the email that carries it. Null when the phone cannot be read. */
export async function askTextConsent(input: { organizationId: string; phone: string; name: string; leadId?: string | null; clientId?: string | null; threadId?: string | null; by?: string | null }, now = new Date()): Promise<{ url: string; subject: string; body: string } | null> {
  const phone = toE164(input.phone);
  if (!phone) return null;
  const org = await db.organization.findUnique({ where: { id: input.organizationId }, select: { name: true } });
  const company = org?.name?.trim() || "Our team";
  const token = randomBytes(18).toString("base64url");
  const ask: Ask = { org: input.organizationId, phone, name: input.name.trim(), leadId: input.leadId ?? null, clientId: input.clientId ?? null, threadId: input.threadId ?? null, by: input.by ?? null, at: now.toISOString(), exp: new Date(now.getTime() + LIFE_MS).toISOString() };
  await db.syncState.create({ data: { key: keyOf(token), cursor: JSON.stringify(ask) } });
  const url = `${await appBaseUrl()}/t/${token}`;
  const hi = firstOf(input.name);
  return {
    url,
    subject: `Can ${company} text you?`,
    body: [
      `${hi ? `Hi ${hi}` : "Hi"} — it's ${company}.`,
      `Texting is often the quickest way to reach you about your project (a time to meet, a change, a heads-up we're on the way). May we text you at ${prettyPhone(phone)}?`,
      `If that's OK, tap here and say yes: ${url}`,
      "If not, there's nothing to do — we'll keep writing to you by email.",
    ].join("\n\n"),
  };
}

/** `stopped`: they texted STOP to the company's number — only their own START to it turns texts back on. */
export type ConsentAskView = { company: string; first: string | null; phone: string; state: "ask" | "yes" | "gone" | "stopped" };

export async function consentAskView(token: string, now = new Date()): Promise<ConsentAskView | null> {
  const a = await readAsk(token);
  if (!a) return null;
  const org = await db.organization.findUnique({ where: { id: a.org }, select: { name: true } });
  const company = org?.name?.trim() || "The company";
  const base = { company, first: firstOf(a.name), phone: prettyPhone(a.phone) };
  const stopped = await db.smsOptOut.findUnique({ where: { phone: a.phone }, select: { phone: true } }).catch(() => null);
  if (stopped) return { ...base, state: "stopped" };
  if (a.yesAt || (await hasTextConsent(a.org, a.phone).catch(() => false))) return { ...base, state: "yes" };
  if (Date.parse(a.exp) < now.getTime()) return { ...base, state: "gone" };
  return { ...base, state: "ask" };
}

/** Their yes, from the page's button: kept as any other yes ("email-tap"), once, with a thank-you text. */
export async function sayYesToTexts(token: string, now = new Date()): Promise<{ ok: true; view: ConsentAskView } | { ok: false; error: string }> {
  const t = clean(token);
  const a = await readAsk(t);
  if (!a) return { ok: false, error: "This link isn't active. Please ask the company for a new one." };
  if (Date.parse(a.exp) < now.getTime()) return { ok: false, error: "This link has expired. Please ask the company for a new one." };
  const stopped = await db.smsOptOut.findUnique({ where: { phone: a.phone }, select: { phone: true } }).catch(() => null);
  const already = a.yesAt || (await hasTextConsent(a.org, a.phone).catch(() => false));
  if (!already) {
    const kept = await recordTextConsent(a.org, a.phone, { source: "email-tap", name: a.name, leadId: a.leadId, clientId: a.clientId });
    if (!kept) return { ok: false, error: "That phone number can't get texts. Please ask the company to check it." };
    await db.syncState.update({ where: { key: keyOf(t) }, data: { cursor: JSON.stringify({ ...a, yesAt: now.toISOString() }) } }).catch(() => null);
    // One thank-you from the company's own number, on their conversation — never to a number that texted STOP (that
    // is undone only by texting START to it, which the phone company keeps).
    if (!stopped && a.threadId) {
      const org = await db.organization.findUnique({ where: { id: a.org }, select: { name: true } });
      await replyByText(a.threadId, a.org, { body: `Thanks${firstOf(a.name) ? `, ${firstOf(a.name)}` : ""} — ${org?.name?.trim() || "we"} will text you here about your project. Reply STOP to opt out.`, userId: null }).catch(() => null);
    }
  }
  const view = await consentAskView(t, now);
  return view ? { ok: true, view } : { ok: false, error: "This link isn't active." };
}
