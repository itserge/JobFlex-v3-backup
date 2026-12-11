// THE OWNER'S MOBILE PHONE, CONFIRMED BEFORE WORK (owner, 2026-12-10) — who owes it, and where a confirmed one is kept.
//
// WHO: the owner of a company (an OWNER seat in a company that is not deleted) whose account was made at or after
// PHONE_CONFIRM_SINCE — by an email, Google or /thanksgiving sign-up alike. Not a person invited to a team, not a crew
// member, not a platform admin, not the admin console's own login or a released stand-in. Every account made before the
// boundary: nothing changes and nothing is shown. A sign-up by text proved its number with its own code
// (lib/phoneLogin: the number signs in to this account) and owes nothing.
//
// WHERE IT IS KEPT (no schema change): SyncState `phoneConfirmed:<userId>` = { phone (E.164), at, via: "sms" | "call" },
// and User.phone = that number, so the company's own screens, Admin and the repeat-trial badge (lib/trialSignupFacts,
// actions/trialWatch) see it. User.smsPhone is NOT set: a code is not a yes to the office's texts.
//
// WHAT IT GATES: lib/phoneGate (every write of a server action or an API route, the paid look-ups, the letters and texts
// to clients) and the window (lib/emailFix "phone", components/v3/email-ribbon). The code is Twilio Verify's, as the
// sign-up by text (lib/sms/verify), by text or by a call (actions/phoneConfirm).
//
import { isQaEmail } from "@/lib/qaEmail";

// No "server-only" import: stays importable from scripts and checks.
async function database() {
  return (await import("@/lib/db")).db;
}

/** THE BOUNDARY (owner, 2026-12-10): the moment this rule went live. Accounts made before it are never asked; kept in
 *  CLAUDE.md beside the rule. Move it to the real deploy time if the release went out later. */
export const PHONE_CONFIRM_SINCE = new Date("2026-12-11T06:00:00Z");
/** Made at or after the boundary: the phone is owed by this account (if it owns a company). */
export const phoneAsked = (createdAt: Date | string | null | undefined): boolean => !!createdAt && new Date(createdAt).getTime() >= PHONE_CONFIRM_SINCE.getTime();

const NOT_ASKED = /@(platform\.jobflex\.local|unproven\.jobflex\.invalid)$/i;
/** NOT A PERSON'S OWN ACCOUNT (owner, 2026-12-10): the QA Lab's addresses (@qa.jobflex.test, lib/qaEmail) — among them
 *  the investors' demo guest (lib/investorDemoShared DEMO_GUEST_EMAIL), whom a reader of the link and an admin's own
 *  look from Admin → Investors both are signed in as — and the agents' own QA owner. Neither the step nor the server's
 *  refusal ever stands in front of them, whenever the account was made. */
const QA_OWNER = "qa@acme.test";
export const phoneExempt = (email: string | null | undefined): boolean =>
  isQaEmail(email) || String(email ?? "").trim().toLowerCase() === QA_OWNER;

export const phoneConfirmedKey = (userId: string) => `phoneConfirmed:${userId}`;
export const phoneDraftKey = (userId: string) => `phoneConfirmDraft:${userId}`;

export interface ConfirmedPhone {
  phone: string;
  at: string;
  via: "sms" | "call" | "signup";
}

function parse<T>(cursor: string | null | undefined): T | null {
  try {
    return cursor ? (JSON.parse(cursor) as T) : null;
  } catch {
    return null;
  }
}

/** The number this person proved with a code: in the window or Settings, or at a sign-up by text. */
export async function confirmedPhoneOf(userId: string): Promise<ConfirmedPhone | null> {
  const db = await database();
  const row = await db.syncState.findUnique({ where: { key: phoneConfirmedKey(userId) }, select: { cursor: true } });
  const kept = parse<ConfirmedPhone>(row?.cursor);
  if (kept?.phone) return kept;
  // A sign-up by text: the number that signs in to this account (lib/phoneLogin) was proven by its code.
  const user = await db.user.findUnique({ where: { id: userId }, select: { phone: true } });
  const e164 = user?.phone && /^\+[1-9]\d{6,14}$/.test(user.phone) ? user.phone : null;
  if (!e164) return null;
  const login = await db.syncState.findUnique({ where: { key: `phone-login:${e164}` }, select: { cursor: true, updatedAt: true } });
  const owner = parse<{ userId?: string; at?: string }>(login?.cursor);
  return owner?.userId === userId ? { phone: e164, at: owner.at ?? login!.updatedAt.toISOString(), via: "signup" } : null;
}

export type PhoneDue = { due: false; reason: "before" | "admin" | "stand-in" | "qa" | "not-owner" | "confirmed" | "no-user" } | { due: true; userCreatedAt: string };

/** Does this person still owe a confirmed phone? With the reason it does not, for the checks. */
export async function phoneDueWhy(userId: string): Promise<PhoneDue> {
  const db = await database();
  const u = await db.user.findUnique({ where: { id: userId }, select: { createdAt: true, isPlatformAdmin: true, email: true } });
  if (!u) return { due: false, reason: "no-user" };
  if (!phoneAsked(u.createdAt)) return { due: false, reason: "before" };
  if (u.isPlatformAdmin) return { due: false, reason: "admin" };
  if (u.email && NOT_ASKED.test(u.email)) return { due: false, reason: "stand-in" };
  if (phoneExempt(u.email)) return { due: false, reason: "qa" };
  const owns = await db.membership.findFirst({ where: { userId, role: "OWNER", organization: { deletedAt: null } }, select: { id: true } });
  if (!owns) return { due: false, reason: "not-owner" };
  if (await confirmedPhoneOf(userId)) return { due: false, reason: "confirmed" };
  return { due: true, userCreatedAt: u.createdAt.toISOString() };
}

export async function phoneDue(userId: string): Promise<boolean> {
  return (await phoneDueWhy(userId)).due;
}

/** Of these people, the ones whose phone is confirmed (Admin's lists): ids → the number. */
export async function confirmedPhonesAmong(userIds: readonly string[]): Promise<Map<string, ConfirmedPhone>> {
  const out = new Map<string, ConfirmedPhone>();
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return out;
  const db = await database();
  const rows = await db.syncState.findMany({ where: { key: { in: ids.map(phoneConfirmedKey) } }, select: { key: true, cursor: true } });
  for (const r of rows) {
    const v = parse<ConfirmedPhone>(r.cursor);
    if (v?.phone) out.set(r.key.slice("phoneConfirmed:".length), v);
  }
  const rest = ids.filter((id) => !out.has(id));
  if (rest.length) {
    const users = await db.user.findMany({ where: { id: { in: rest }, phone: { startsWith: "+" } }, select: { id: true, phone: true } });
    const logins = users.length ? await db.syncState.findMany({ where: { key: { in: users.map((u) => `phone-login:${u.phone}`) } }, select: { key: true, cursor: true, updatedAt: true } }) : [];
    const byKey = new Map(logins.map((l) => [l.key, l]));
    for (const u of users) {
      const l = byKey.get(`phone-login:${u.phone}`);
      const owner = parse<{ userId?: string; at?: string }>(l?.cursor);
      if (l && owner?.userId === u.id) out.set(u.id, { phone: u.phone!, at: owner.at ?? l.updatedAt.toISOString(), via: "signup" });
    }
  }
  return out;
}

/* ── The code in flight ─────────────────────────────────────────────────────────────────────────────────────────────── */

export interface PhoneDraft {
  phone: string;
  channel: "sms" | "call";
  /** When the last code went out (the 30 s before "Send again"). */
  sentAt: number;
  /** When the live code stops working. */
  exp: number;
  tries: number;
}

export async function readPhoneDraft(userId: string): Promise<PhoneDraft | null> {
  const db = await database();
  const row = await db.syncState.findUnique({ where: { key: phoneDraftKey(userId) }, select: { cursor: true } });
  return parse<PhoneDraft>(row?.cursor);
}

export async function savePhoneDraft(userId: string, d: PhoneDraft): Promise<void> {
  const db = await database();
  const cursor = JSON.stringify(d);
  await db.syncState.upsert({ where: { key: phoneDraftKey(userId) }, create: { key: phoneDraftKey(userId), cursor }, update: { cursor } });
}

/** The number is this person's, confirmed: the mark, and User.phone. The draft goes. */
export async function markPhoneConfirmed(userId: string, phone: string, via: "sms" | "call"): Promise<void> {
  const db = await database();
  const cursor = JSON.stringify({ phone, at: new Date().toISOString(), via } satisfies ConfirmedPhone);
  await db.$transaction([
    db.syncState.upsert({ where: { key: phoneConfirmedKey(userId) }, create: { key: phoneConfirmedKey(userId), cursor }, update: { cursor } }),
    db.user.update({ where: { id: userId }, data: { phone } }),
    db.syncState.deleteMany({ where: { key: phoneDraftKey(userId) } }),
  ]);
}
