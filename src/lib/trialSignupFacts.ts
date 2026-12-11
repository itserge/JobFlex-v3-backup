// HOW EACH SIGN-UP WENT (owner, 2026-12-07) — pure.
//
// Admin → Trial watch says, for every company it lists, how the account was made as the sign-up stands today: the way
// in (an email code, an SMS code, Google; from the Complimentary plan; a trial an admin gave), the $1 card check, the
// email's confirmation, the "Finish setting up your company" window, the browser, and whether the same business
// already took a trial. Everything is read from what the app already keeps — the tables, SyncState marks and PostHog —
// by actions/trialWatch; this file only turns those rows into answers, so the QA can run it on made-up ones.
//
// No address ever leaves here beyond the owner's own (already on the page): "corrected" is a fact, not the two
// addresses.

import type { CardHoldRecord } from "@/lib/signupCardHold";

// ── the way in ───────────────────────────────────────────────────────────────

export type SignupPath = "email" | "phone" | "google";
export const PATH_LABEL: Record<SignupPath, string> = { email: "Email code", phone: "SMS code", google: "Google" };

/** A number signs in to this account (SyncState phone-login) = a sign-up by text; else a Google account on the person
 *  = Google; else an email code. (The password form is gone since 2026-11-15; an older account reads "Email".) */
export function signupPathOf(input: { phoneLogin: boolean; providers: readonly string[] }): SignupPath {
  if (input.phoneLogin) return "phone";
  return input.providers.some((p) => p.toLowerCase() === "google") ? "google" : "email";
}

// ── the $1 card check ────────────────────────────────────────────────────────

export type CardCheck = {
  result: CardHoldRecord["result"];
  /** Every check this sign-up went through: the refused ones and the one that made the account. */
  attempts: number;
  declined: number;
  /** The bank's code of the last refusal, or why the check was skipped. */
  why: string | null;
};

/** Refusals are counted for the hour before the account's own check: "Try another card" is the same sitting. */
const SAME_SITTING_MS = 60 * 60 * 1000;

/**
 * The account's own check (the record that names the organization) and the refusals before it on the same address.
 * Null: no record — an account from before the check, the Complimentary plan, or a trial an admin gave.
 */
export function cardCheckOf(orgId: string, holds: readonly CardHoldRecord[]): CardCheck | null {
  const own = holds.find((h) => h.orgId === orgId);
  if (!own) return null;
  const email = own.email.trim().toLowerCase();
  const at = Date.parse(own.at);
  const before = holds.filter((h) => h !== own && h.result === "declined" && h.email.trim().toLowerCase() === email && Date.parse(h.at) <= at && at - Date.parse(h.at) <= SAME_SITTING_MS);
  const last = [...before].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
  return {
    result: own.result,
    attempts: before.length + 1,
    declined: before.length,
    why: own.result === "skipped" ? (own.reason ?? null) : (last?.code ?? null),
  };
}

export function cardCheckWords(c: CardCheck | null): string {
  if (!c) return "No card check";
  const tries = c.declined > 0 ? ` on try ${c.attempts} · ${c.declined} declined${c.why ? ` (${c.why})` : ""}` : "";
  if (c.result === "passed") return `Card check passed${tries}`;
  if (c.result === "skipped") return `Card check skipped${c.why ? ` (${c.why})` : ""}`;
  return `Card check declined (${c.why ?? "card_declined"})`;
}

// ── the email ────────────────────────────────────────────────────────────────

export type EmailFact = {
  /** confirmed: User.emailVerified is set. waiting: asked for a code, not typed yet. not-asked: an account from before
   *  the code window (lib/emailConfirm EMAIL_CONFIRM_SINCE) that never proved its address — it counts as confirmed. */
  state: "confirmed" | "waiting" | "not-asked";
  at: string | null;
  by: "google" | "code" | null;
  /** The account's address is not the one the sign-up gave (fixed in the window, or changed in Settings since). */
  corrected: boolean;
  /** A letter to it came back (lib/mailBounce). */
  bounced: boolean;
};

/** The owner's mobile, confirmed by a code (lib/phoneConfirm, owner 2026-12-10). confirmed: a code typed back in the
 *  window or Settings, or the sign-up by text's own. waiting: asked, not yet. not-asked: an account from before the
 *  boundary (PHONE_CONFIRM_SINCE) — nothing is asked of it. */
export type PhoneFact = { state: "confirmed"; via: "sms" | "call" | "signup"; at: string | null } | { state: "waiting" } | { state: "not-asked" };

export function phoneFactOf(input: { asked: boolean; path: SignupPath; confirmed: { via: "sms" | "call" | "signup"; at: string | null } | null }): PhoneFact {
  if (input.confirmed) return { state: "confirmed", via: input.confirmed.via, at: input.confirmed.at };
  if (input.path === "phone") return { state: "confirmed", via: "signup", at: null };
  return input.asked ? { state: "waiting" } : { state: "not-asked" };
}

export function emailFactOf(input: { email: string | null; emailVerified: string | null; confirmAsked: boolean; path: SignupPath; signupEmail: string | null; bounced: boolean }): EmailFact {
  const now = (input.email ?? "").trim().toLowerCase();
  const then = (input.signupEmail ?? "").trim().toLowerCase();
  const corrected = !!now && !!then && now !== then;
  if (input.emailVerified) return { state: "confirmed", at: input.emailVerified, by: input.path === "google" ? "google" : "code", corrected, bounced: input.bounced };
  return { state: input.confirmAsked ? "waiting" : "not-asked", at: null, by: null, corrected, bounced: input.bounced };
}

// ── "Finish setting up your company" ─────────────────────────────────────────

/** done: asked and finished. open: still owed — "seen" when the person has opened the app since (it stood in front of
 *  them), "unseen" when they have not come back after Stripe. not-asked: Google gave the name and the address, or the
 *  account is from before the window. */
export type SetupWindow = { state: "done" | "open-seen" | "open-unseen" | "not-asked"; at: string | null; owes: Array<"name" | "email-code" | "company-email"> };

export function setupWindowOf(input: {
  path: SignupPath;
  /** SyncState ownerNameDue:<userId>. */
  nameDue: boolean;
  /** SyncState phoneSetup:<orgId> — a sign-up by text still owes its screen. */
  phoneSetupDue: boolean;
  email: EmailFact;
  /** The trail's "Finished the company setup" / "Added their name". */
  finishedAt: string | null;
  /** The window was this sign-up's to meet: a sign-up by text, or an email one made since the code window. */
  asked: boolean;
  /** Page views recorded for the company. */
  views: number;
}): SetupWindow {
  const owes: SetupWindow["owes"] = [];
  if (input.nameDue) owes.push("name");
  if (input.phoneSetupDue) owes.push("company-email");
  else if (input.email.state === "waiting") owes.push("email-code");
  if (owes.length) return { state: input.views > 0 ? "open-seen" : "open-unseen", at: null, owes };
  if (input.finishedAt) return { state: "done", at: input.finishedAt, owes };
  if (input.asked && input.email.state === "confirmed") return { state: "done", at: input.email.at, owes };
  return { state: "not-asked", at: null, owes };
}

export const SETUP_LABEL: Record<SetupWindow["state"], string> = { done: "Setup window finished", "open-seen": "Setup window open — shown, not finished", "open-unseen": "Setup window waiting — not back in the app", "not-asked": "Setup window not asked" };
export const OWES_LABEL: Record<SetupWindow["owes"][number], string> = { name: "their name", "email-code": "the email code", "company-email": "the company email and its code" };

// ── the browser ──────────────────────────────────────────────────────────────

export type SignupBrowser = { app: "instagram" | "facebook" | "browser"; device: "phone" | "tablet" | "computer" | null };

const FB_UA = /FBAN|FBAV|FB_IAB|FBIOS|FB4A/;

/** From the sign-up page's own user agent (PostHog `$raw_user_agent`) and device type. Null: nothing to read. */
export function browserOf(ua: string | null | undefined, deviceType?: string | null): SignupBrowser | null {
  const u = (ua ?? "").trim();
  const d = (deviceType ?? "").trim().toLowerCase();
  if (!u && !d) return null;
  const app: SignupBrowser["app"] = /Instagram/.test(u) ? "instagram" : FB_UA.test(u) ? "facebook" : "browser";
  let device: SignupBrowser["device"] = d === "mobile" ? "phone" : d === "tablet" ? "tablet" : d === "desktop" ? "computer" : null;
  if (!device && u) device = /iPad|Tablet/.test(u) || (/Android/.test(u) && !/Mobile/.test(u)) ? "tablet" : /iPhone|iPod|Android|Mobile/.test(u) ? "phone" : "computer";
  return { app, device };
}

export function browserWords(b: SignupBrowser | null): string {
  if (!b) return "Browser not known";
  const app = b.app === "instagram" ? "Instagram's browser" : b.app === "facebook" ? "Facebook's browser" : "Own browser";
  return b.device ? `${app} · ${b.device}` : app;
}

// ── the same business again ──────────────────────────────────────────────────

export type RepeatReason = "phone" | "domain" | "name";
export const REPEAT_LABEL: Record<RepeatReason, string> = { phone: "same phone", domain: "same email domain", name: "same company name" };

export type RepeatParty = {
  id: string;
  name: string;
  createdAt: string;
  status: string;
  deleted: boolean;
  /** Every phone on it: the company's and its people's. */
  phones: Array<string | null | undefined>;
  /** Every address on it: its people's, the billing email. */
  emails: Array<string | null | undefined>;
  website?: string | null;
};

export type RepeatTrial = { orgId: string; name: string; createdAt: string; status: string; deleted: boolean; reasons: RepeatReason[] };

/** Mailboxes anyone can have: sharing one of these domains says nothing. */
const PUBLIC_MAIL = new Set(["gmail.com", "googlemail.com", "yahoo.com", "ymail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com", "pm.me", "gmx.com", "gmx.net", "mail.com", "zoho.com", "yandex.com", "yandex.ru", "fastmail.com", "hey.com", "comcast.net", "att.net", "verizon.net", "sbcglobal.net", "bellsouth.net", "cox.net", "charter.net", "frontier.com", "centurylink.net", "q.com"]);
/** Our own stand-ins and the seeded test domains. */
const NOT_A_DOMAIN = /(^|\.)(jobflex\.(invalid|local|app)|acme\.test|example\.(com|org))$/i;

/** The last ten digits of a US number; null for anything shorter. */
export function phoneKey(phone: string | null | undefined): string | null {
  const d = (phone ?? "").replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : null;
}

/** A company's own mail domain; null for a public mailbox. */
export function ownDomain(emailOrSite: string | null | undefined): string | null {
  const raw = (emailOrSite ?? "").trim().toLowerCase();
  if (!raw) return null;
  const at = raw.lastIndexOf("@");
  const host = (at >= 0 ? raw.slice(at + 1) : raw.replace(/^[a-z]+:\/\//, "").split(/[/?#]/)[0]).replace(/^www\./, "");
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || PUBLIC_MAIL.has(host) || NOT_A_DOMAIN.test(host)) return null;
  return host;
}

const NAME_NOISE = new Set(["llc", "inc", "co", "corp", "corporation", "company", "ltd", "the", "and", "of"]);
/** "La Bendicion Construction, LLC" → "labendicionconstruction". Null when too short to mean anything. */
export function nameKey(name: string | null | undefined): string | null {
  const key = (name ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !NAME_NOISE.has(w))
    .join("");
  return key.length >= 6 ? key : null;
}

function keysOf(p: RepeatParty) {
  return {
    phones: new Set(p.phones.map(phoneKey).filter((x): x is string => !!x)),
    domains: new Set([...p.emails, p.website].map(ownDomain).filter((x): x is string => !!x)),
    name: nameKey(p.name),
  };
}

/**
 * The earlier company this one repeats: made before it, sharing a phone, a company mail domain or the company's name.
 * Of several, the one sharing the most, then the latest. Null: nothing earlier matches.
 */
export function repeatOf(self: RepeatParty, all: readonly RepeatParty[]): RepeatTrial | null {
  const mine = keysOf(self);
  if (!mine.phones.size && !mine.domains.size && !mine.name) return null;
  const made = Date.parse(self.createdAt);
  let best: RepeatTrial | null = null;
  for (const p of all) {
    if (p.id === self.id || !(Date.parse(p.createdAt) < made)) continue;
    const theirs = keysOf(p);
    const reasons: RepeatReason[] = [];
    if ([...mine.phones].some((x) => theirs.phones.has(x))) reasons.push("phone");
    if ([...mine.domains].some((x) => theirs.domains.has(x))) reasons.push("domain");
    if (mine.name && mine.name === theirs.name) reasons.push("name");
    if (!reasons.length) continue;
    const hit: RepeatTrial = { orgId: p.id, name: p.name, createdAt: p.createdAt, status: p.status, deleted: p.deleted, reasons };
    if (!best || reasons.length > best.reasons.length || (reasons.length === best.reasons.length && Date.parse(p.createdAt) > Date.parse(best.createdAt))) best = hit;
  }
  return best;
}

// ── one company's facts ──────────────────────────────────────────────────────

export type SignupFacts = {
  path: SignupPath;
  /** It came from the Complimentary plan and bought a plan since. */
  comp: boolean;
  /** An admin gave it a trial (lib/adminTrial). */
  adminTrial: boolean;
  card: CardCheck | null;
  email: EmailFact;
  /** Absent on rows worked out before the phone rule. */
  phone?: PhoneFact;
  setup: SetupWindow;
  browser: SignupBrowser | null;
  repeat: RepeatTrial | null;
};
