"use server";

// BUSINESS ADVISOR · THE ADMIN SIDE OF THE LOCK (2026-11-23, stages 2 and 5). The four things a platform admin can do
// on Admin → Business Advisor: turn the switch on or off, put the dashboard account signed in on this browser on the
// testers list, take an account off it, and set the day's AI spending limit. Each asks requirePlatformAdmin first;
// each is written to the Advisor's log.
// Nothing here bills, sends a message or touches a company's records.

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { isLimitedRole, requireOrg, requirePlatformAdmin } from "@/lib/orgContext";
import { logServerError } from "@/lib/server-events";
import { ADVISOR_ADMIN_HREF } from "@/lib/advisor/gate";
import { addAdvisorTester, readAdvisorGate, removeAdvisorTester, setAdvisorSwitch, logAdvisorChange } from "@/lib/advisor/access";
import { CEILING_MAX_CENTS, dollars } from "@/lib/advisor/meter";
import { setCeiling, setCompanyCeiling } from "@/lib/advisor/meterServer";
import { applyOffer, recordConsent } from "@/lib/advisor/offer";
import { readConsents, readOffer, writeConsents, writeOffer } from "@/lib/advisor/offerServer";

type Res = { ok: true } | { ok: false; error: string };

async function admin(): Promise<{ ok: true; by: string } | { ok: false; error: string }> {
  try {
    const a = await requirePlatformAdmin();
    return { ok: true, by: a.name?.trim() || a.email || "A platform admin" };
  } catch {
    return { ok: false, error: "Platform admins only. Sign in to the admin console again." };
  }
}

function done(): Res {
  try {
    revalidatePath(ADVISOR_ADMIN_HREF);
    revalidatePath("/dashboard", "layout");
  } catch {
    /* outside a request: nothing to refresh */
  }
  return { ok: true };
}

const fail = (err: unknown, what: string): Res => {
  logServerError(`advisor-admin:${what}`, err, { kind: "action" });
  return { ok: false, error: `Could not ${what}. Try again.` };
};

/** The switch. Off is the kill switch: it removes the Advisor from every tester at once. */
export async function setAdvisorEnabled(on: boolean): Promise<Res> {
  const a = await admin();
  if (!a.ok) return a;
  try {
    await setAdvisorSwitch(on === true, a.by);
    return done();
  } catch (err) {
    return fail(err, on ? "turn it on" : "turn it off");
  }
}

/** Puts the dashboard account signed in on this browser — that person, in that company — on the testers list. */
export async function addThisAccountAsAdvisorTester(): Promise<Res> {
  const a = await admin();
  if (!a.ok) return a;
  let userId: string;
  let organizationId: string;
  try {
    const ctx = await requireOrg();
    userId = ctx.user.id;
    organizationId = ctx.organizationId;
  } catch {
    return { ok: false, error: "Sign in to the JobFlex dashboard in this browser first, with the account that should test the Advisor. Then come back and press this again." };
  }
  try {
    const [u, o] = await Promise.all([db.user.findUnique({ where: { id: userId }, select: { name: true, email: true } }), db.organization.findUnique({ where: { id: organizationId }, select: { name: true, deletedAt: true } })]);
    if (!u || !o || o.deletedAt) return { ok: false, error: "That account or its company could not be found." };
    const res = await addAdvisorTester({ userId, organizationId }, { who: u.name?.trim() || u.email || "an account", company: o.name }, a.by);
    return res.ok ? done() : res;
  } catch (err) {
    return fail(err, "add the tester");
  }
}

export async function removeAdvisorTesterAction(userId: string, organizationId: string): Promise<Res> {
  const a = await admin();
  if (!a.ok) return a;
  if (typeof userId !== "string" || typeof organizationId !== "string") return { ok: false, error: "That account is not on the list." };
  try {
    const res = await removeAdvisorTester(userId, organizationId, a.by);
    return res.ok ? done() : res;
  } catch (err) {
    return fail(err, "remove the tester");
  }
}

/** The most the Advisor's model calls may cost in one day (UTC), in dollars. 0 = it asks no model at all. */
export async function setAdvisorCeiling(amount: number): Promise<Res> {
  const a = await admin();
  if (!a.ok) return a;
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0 || amount * 100 > CEILING_MAX_CENTS) return { ok: false, error: `Type a daily limit from $0 to ${dollars(CEILING_MAX_CENTS)}.` };
  try {
    const cents = await setCeiling(Math.round(amount * 100));
    await logAdvisorChange(a.by, `Set the daily AI limit to ${dollars(cents)}`);
    return done();
  } catch (err) {
    return fail(err, "set the limit");
  }
}

// ── stage 19: the price screen, in test mode ─────────────────────────────────

/**
 * The price and trial set in Admin (the founder's choice: the price is set here; how it is packaged is decided at
 * launch). Every part is required. It is shown only on the admin preview; nothing is charged, billed or turned on.
 */
export async function saveAdvisorOffer(input: { monthly: string; trialDays: string; included: string; cancel: string }): Promise<Res> {
  const a = await admin();
  if (!a.ok) return a;
  const next = applyOffer(input, a.by, new Date().toISOString());
  if (!next.ok) return next;
  try {
    await writeOffer(next.offer);
    await logAdvisorChange(a.by, `Set the price for the test screen: ${dollars(next.offer.monthlyCents)} a month, ${next.offer.trialDays} free days`);
    return done();
  } catch (err) {
    return fail(err, "save the price");
  }
}

export type ConsentRes = { ok: true; at: string } | { ok: false; error: string };

/**
 * "Get started" on the admin preview (the founder's choice: the test records a consent and nothing else). Only a
 * ticked box, only for the price set now; it keeps who, when and the exact lines shown. No card, no charge, no bill,
 * and the Advisor's lock is not touched.
 */
export async function recordAdvisorTestConsent(input: { agreed: boolean; offerSetAt: string }): Promise<ConsentRes> {
  const a = await admin();
  if (!a.ok) return a;
  try {
    const ctx = await requireOrg().catch(() => null);
    const next = recordConsent(await readConsents(), await readOffer(), input, { by: a.by, userId: ctx?.user.id ?? null }, new Date().toISOString());
    if (!next.ok) return next;
    await writeConsents(next.consents);
    await logAdvisorChange(a.by, `Recorded a test consent to ${next.consent.shown.price} (nothing charged)`);
    done();
    return { ok: true, at: next.consent.at };
  } catch (err) {
    logServerError("advisor-admin:consent", err, { kind: "action" });
    return { ok: false, error: "Could not record the consent. Try again." };
  }
}

// ── stage 20: the pilot — a contractor added by email, and each company's own daily AI limit ──────────────────────

export type TesterLookup = { ok: true; person: { userId: string; name: string; email: string }; companies: { organizationId: string; company: string; role: string; already: boolean }[] } | { ok: false; error: string };

/**
 * A JobFlex account found by its email (the founder's choice: he adds pilot contractors himself, by email). It shows
 * the person and each company they are an owner or a manager in — never a crew, sales or estimator seat, which the
 * Advisor is not for. Reads only; nothing is added until a company is picked below.
 */
export async function lookUpAdvisorTester(email: string): Promise<TesterLookup> {
  const a = await admin();
  if (!a.ok) return a;
  const e = typeof email === "string" ? email.trim().toLowerCase().slice(0, 200) : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return { ok: false, error: "Type the contractor's JobFlex email." };
  try {
    const u = (await db.user.findFirst({ where: { email: e }, select: { id: true, name: true, email: true } })) ?? (await db.user.findFirst({ where: { email: email.trim() }, select: { id: true, name: true, email: true } }));
    if (!u) return { ok: false, error: "No JobFlex account has that email." };
    const [rows, gate] = await Promise.all([db.membership.findMany({ where: { userId: u.id }, select: { organizationId: true, role: true, organization: { select: { name: true, deletedAt: true } } } }), readAdvisorGate()]);
    const companies = rows.filter((r) => !r.organization.deletedAt && !isLimitedRole(r.role)).map((r) => ({ organizationId: r.organizationId, company: r.organization.name, role: r.role, already: gate.testers.some((t) => t.userId === u.id && t.organizationId === r.organizationId) }));
    if (!companies.length) return { ok: false, error: "That account is not an owner or a manager in any company." };
    return { ok: true, person: { userId: u.id, name: u.name?.trim() || u.email || "An account", email: u.email ?? e }, companies };
  } catch (err) {
    logServerError("advisor-admin:lookup", err, { kind: "action" });
    return { ok: false, error: "Could not look that up. Try again." };
  }
}

/**
 * Adds a pilot contractor — that person, in that company — after the lookup above. The server checks again that the
 * person is an owner or a manager of that company; an id that does not fit is refused. They see the pilot terms first.
 */
export async function addAdvisorTesterByEmail(userId: string, organizationId: string): Promise<Res> {
  const a = await admin();
  if (!a.ok) return a;
  try {
    const m = await db.membership.findUnique({ where: { userId_organizationId: { userId: String(userId), organizationId: String(organizationId) } }, select: { role: true, user: { select: { name: true, email: true } }, organization: { select: { name: true, deletedAt: true } } } });
    if (!m || m.organization.deletedAt) return { ok: false, error: "That person is not in that company." };
    if (isLimitedRole(m.role)) return { ok: false, error: "The Advisor is for owners and managers, not this seat." };
    const res = await addAdvisorTester({ userId: String(userId), organizationId: String(organizationId) }, { who: m.user.name?.trim() || m.user.email || "an account", company: m.organization.name }, a.by);
    return res.ok ? done() : res;
  } catch (err) {
    return fail(err, "add the contractor");
  }
}

/** Each pilot company's daily AI limit (the founder's choice), inside the overall one. */
export async function setAdvisorCompanyCeiling(amount: number): Promise<Res> {
  const a = await admin();
  if (!a.ok) return a;
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0 || amount * 100 > CEILING_MAX_CENTS) return { ok: false, error: `Type a daily limit from $0 to ${dollars(CEILING_MAX_CENTS)}.` };
  try {
    const cents = await setCompanyCeiling(Math.round(amount * 100));
    await logAdvisorChange(a.by, `Set each company's daily AI limit to ${dollars(cents)}`);
    return done();
  } catch (err) {
    return fail(err, "set the company limit");
  }
}

