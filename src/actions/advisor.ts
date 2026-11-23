"use server";

// BUSINESS ADVISOR · THE TESTER'S SIDE (2026-11-23, stage 3). One thing a person can do so far: choose what they
// want help with first. The action asks the lock first (lib/advisor/access canUseAdvisor — the same rule as the page
// and the menu), then the role, then keeps the choice for the company. It reads the company's records to answer with
// the page's whole view; it changes none of them, bills nothing, sends nothing and asks no model anything.

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { isLimitedRole, requireOrg } from "@/lib/orgContext";
import { logServerError } from "@/lib/server-events";
import { canUseAdvisor } from "@/lib/advisor/access";
import { ADVISOR_HREF } from "@/lib/advisor/gate";
import { applyFocus } from "@/lib/advisor/focus";
import { readFocus, readKnown, viewOf, writeFocus, type AdvisorView } from "@/lib/advisor/server";

export type AdvisorResult = { ok: true; view: AdvisorView } | { ok: false; error: string };

type Gate = { ok: true; org: string; who: string | null } | { ok: false; error: string };

async function gate(): Promise<Gate> {
  try {
    const ctx = await requireOrg();
    // The same sentence for "off", "not a tester" and "not this company": nobody learns the Advisor exists from it.
    if (!(await canUseAdvisor(ctx.user, ctx.organizationId))) return { ok: false, error: "Not found." };
    if (isLimitedRole(ctx.role)) return { ok: false, error: "The Business Advisor is for the owner and managers." };
    const who = await db.user.findUnique({ where: { id: ctx.user.id }, select: { name: true, email: true } }).catch(() => null);
    return { ok: true, org: ctx.organizationId, who: who?.name?.trim() || who?.email || null };
  } catch {
    return { ok: false, error: "Sign in again to use the Business Advisor." };
  }
}

/** What the company wants help with first: one focus, and up to two more. */
export async function saveAdvisorFocus(input: { primary: string; also?: string[] }): Promise<AdvisorResult> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const [focus, raw] = await Promise.all([readFocus(g.org), readKnown(g.org)]);
    if (!raw) return { ok: false, error: "Not found." };
    const next = applyFocus(focus, { primary: input?.primary, also: input?.also }, g.who, new Date().toISOString());
    if (!next.ok) return next;
    if (next.changed) await writeFocus(g.org, next.record);
    try {
      revalidatePath(ADVISOR_HREF);
    } catch {
      /* outside a request: nothing to refresh */
    }
    return { ok: true, view: viewOf(next.record, raw) };
  } catch (err) {
    logServerError("advisor:focus", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: "Could not save your focus. Try again." };
  }
}
