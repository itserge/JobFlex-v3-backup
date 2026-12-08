import "server-only";
// COMING BACK AFTER A PLAN ENDED (owner, 2026-11-20: "from old users if they cancel their subscription and later want
// to get back again should use new subscription plan like we have now").
//
// A Classic plan is kept by the shop that HOLDS one: a live subscription, a trial still running, a cancellation booked
// for the end of the paid period (it can still be lifted — "Keep <plan>"), a payment being retried. Once the plan has
// ENDED — cancelled and run out, a trial that ended, never paid: the Free plan (lib/freePlan) — there is no Classic
// plan to go back to. With the new plans on sale (Admin → Trial watch → Plans), the company comes back on them: the
// plan builder on its Subscription page (the one a complimentary company upgrades with — lib/compPlan/upgrade), never
// the Classic cards. One trial per company (lib/trialEligibility): it pays from the day it comes back.
// A shop on the new plans whose plan ended comes back the same way — until now its page said "write to us".
// With the Classic plans on sale (the switch off) nothing here applies: everything is as it was.
import { db } from "@/lib/db";
import { onFreePlan } from "@/lib/freePlan";
import { toolsPlansOn } from "@/lib/toolPlans/server";
import { isToolsSlug } from "@/lib/toolPlans/shared";

/** Where a returning company picks its plan. */
export const COME_BACK_HREF = "/dashboard/subscription#plans";
/** What an old page or an old link is told when it asks for a Classic plan for a company whose plan ended. */
export const PLANS_CHANGED_WORDS = "Our plans have changed since you were last on one. Pick your plan on the Subscription page.";

export interface ComeBack {
  /** The plan ended and the new plans are on sale: the builder is the way back. */
  back: boolean;
  /** The plan it had was a Classic one (false: one of the new plans, or none). */
  classic: boolean;
}

const NOT_BACK: ComeBack = { back: false, classic: false };

/** Whether this company, asking for a plan now, comes back on the new plans. Never throws: a hiccup reads as "not
 *  coming back" here — the checkout that would sell a Classic plan asks again and fails closed by itself. */
export async function comeBackState(organizationId: string, known?: { plan: string; status: string } | null): Promise<ComeBack> {
  try {
    const sub = known !== undefined ? known : await db.subscription.findUnique({ where: { organizationId }, select: { plan: true, status: true } });
    if (!sub || !onFreePlan(sub)) return NOT_BACK;
    if (!(await toolsPlansOn())) return NOT_BACK;
    return { back: true, classic: !isToolsSlug(sub.plan) };
  } catch {
    return NOT_BACK;
  }
}
