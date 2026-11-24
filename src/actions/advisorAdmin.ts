"use server";

// BUSINESS ADVISOR · THE ADMIN SIDE OF THE LOCK (2026-11-23, stages 2 and 5). The four things a platform admin can do
// on Admin → Business Advisor: turn the switch on or off, put the dashboard account signed in on this browser on the
// testers list, take an account off it, and set the day's AI spending limit. Each asks requirePlatformAdmin first;
// each is written to the Advisor's log.
// Nothing here bills, sends a message or touches a company's records.

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireOrg, requirePlatformAdmin } from "@/lib/orgContext";
import { logServerError } from "@/lib/server-events";
import { ADVISOR_ADMIN_HREF } from "@/lib/advisor/gate";
import { addAdvisorTester, removeAdvisorTester, setAdvisorSwitch, logAdvisorChange } from "@/lib/advisor/access";
import { CEILING_MAX_CENTS, dollars } from "@/lib/advisor/meter";
import { setCeiling } from "@/lib/advisor/meterServer";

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
