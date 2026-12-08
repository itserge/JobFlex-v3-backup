// FROM THE COMPLIMENTARY PLAN TO A PAID ONE (owner, 2026-11-19: "subscription page keep to let them upgrade it and
// start paying"; lib/compPlan). A complimentary company has no Stripe customer: its first paid plan is a Stripe
// Checkout in subscription mode — the size and the tools picked on the Subscription page's builder, priced here from
// the prices in force (lib/signupPricing, the same lines a sign-up is billed), with the free days a first plan carries
// (lib/trialEligibility). The return writes the shop's tools record and mirrors the subscription; from then on the
// company is an ordinary shop on the new plans. If the trial or the plan ever ends, its mark puts it back on the
// complimentary plan (./server compPlanOn).
//
// The Classic plans (the Plans switch off) are bought on their own cards, through /api/checkout/subscription — that
// route already serves a company with no live plan; nothing of it is repeated here.
//
// A PLAN THAT ENDED COMES BACK THE SAME WAY (owner, 2026-11-20 — lib/comeBack: "if they cancel their subscription and
// later want to get back again should use new subscription plan like we have now"). A company on the Free plan —
// cancelled, an ended trial — builds its plan on the same builder and pays on the same Checkout: it keeps its Stripe
// customer, carries no new trial (one per company), and from the return on it is an ordinary shop on the new plans,
// whatever plan it had before.
import "server-only";
import type Stripe from "stripe";
import { db } from "@/lib/db";
import { getStripeClient, isStripeEnabled } from "@/lib/sdk/stripe";
import { planLapsed } from "@/lib/planStatus";
import { onFreePlan } from "@/lib/freePlan";
import { resolveSignupPrice, PLANS_CHANGED, type SignupInterval } from "@/lib/signupPricing";
import { CARD_ONLY_CHECKOUT } from "@/lib/stripeCheckoutCard";
import { syncSubscriptionFromStripe } from "@/lib/stripeSync";
import { firstToolsRecord } from "@/lib/toolPlans/cards";
import { readToolsRecord, writeToolsRecord } from "@/lib/toolPlans/billing";
import { toolsPlansOn } from "@/lib/toolPlans/server";
import { isToolId, isToolsSlug, toolPlanBySlug, type ToolId } from "@/lib/toolPlans/shared";
import { trialDaysFor } from "@/lib/trialEligibility";
import { readCompRecord } from "./server";
import { compLive } from "./shared";

export const COMP_UPGRADE_PURPOSE = "comp-upgrade";

export type CompUpgradeStart = { ok: true; url: string } | { ok: false; error: string };

/** Stripe's card page for the plan as built. For a company on the complimentary plan, or one whose plan ended (the
 *  Free plan); refused for a company that holds a plan now. */
export async function openCompUpgradeCheckout(opts: {
  organizationId: string;
  email: string | null;
  origin: string;
  planSlug: string;
  /** The pick: tool ids, comma-separated, the first the main tool ("" none). */
  tools: string | null;
  interval: SignupInterval;
}): Promise<CompUpgradeStart> {
  const { organizationId } = opts;
  if (!isStripeEnabled()) return { ok: false, error: "Checkout isn't available right now. Try again in a minute." };
  if (!isToolsSlug(opts.planSlug) || !(await toolsPlansOn())) return { ok: false, error: PLANS_CHANGED };
  const [sub, rec] = await Promise.all([db.subscription.findUnique({ where: { organizationId } }), readCompRecord(organizationId)]);
  if (sub && !planLapsed(sub)) return { ok: false, error: "You already have a plan. Change it on the Subscription page." };
  // The complimentary plan, or a plan that ended. A company that never had a plan starts at the sign-up's own step.
  if (!compLive(rec) && !(sub && onFreePlan(sub))) return { ok: false, error: "This is for a company whose plan has ended. Pick your plan from the sign-up page." };

  const { stripe, mode } = await getStripeClient();
  const priced = await resolveSignupPrice({ stripe, mode, planSlug: opts.planSlug, interval: opts.interval, customPages: [], mainTool: opts.tools ?? "" });
  if (!priced.ok) return { ok: false, error: priced.error };
  const trialDays = await trialDaysFor(organizationId, priced.trialDays);
  const meta: Record<string, string> = {
    organizationId,
    planSlug: priced.planLabel,
    interval: priced.interval,
    mainTool: priced.mainTool ?? "",
    extraTools: (priced.extraTools ?? []).join(","),
  };
  const back = `${opts.origin}/dashboard/subscription`;
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    ...CARD_ONLY_CHECKOUT,
    // A company that had a paid plan before keeps its Stripe customer; a first plan makes one from the owner's address.
    ...(sub?.externalCustomerId ? { customer: sub.externalCustomerId } : opts.email ? { customer_email: opts.email } : {}),
    client_reference_id: organizationId,
    line_items: priced.lineItems,
    subscription_data: { ...(trialDays > 0 ? { trial_period_days: trialDays } : {}), metadata: meta },
    ...(priced.interval === "MONTH" ? { allow_promotion_codes: true } : {}),
    metadata: { ...meta, jf_purpose: COMP_UPGRADE_PURPOSE },
    success_url: `${back}?upgrade=done&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${back}?upgrade=cancelled#plans`,
  });
  if (!session.url) return { ok: false, error: "Couldn't open checkout. Try again." };
  return { ok: true, url: session.url };
}

const toolsOf = (raw: unknown): ToolId[] => (typeof raw === "string" ? [...new Set(raw.split(",").map((w) => w.trim()).filter(isToolId))] : []);

/**
 * The return from Stripe's page (and safe to run twice — the webhook's mirror may have come first): the shop's tools
 * record with its main tool and its free tries (lib/toolPlans/cards firstToolsRecord: in the free days never billed,
 * with none 7 days), then the subscription mirrored as Stripe holds it.
 * Returns the plan's name for the page's notice, or null when the session is not this company's finished upgrade.
 */
export async function finishCompUpgrade(organizationId: string, sessionOrId: string | Stripe.Checkout.Session): Promise<{ plan: string; trialEndsAt: string | null } | null> {
  try {
    const { stripe } = await getStripeClient();
    const session = typeof sessionOrId === "string" ? await stripe.checkout.sessions.retrieve(sessionOrId, { expand: ["subscription"] }) : sessionOrId;
    if (session.metadata?.organizationId !== organizationId || session.metadata?.jf_purpose !== COMP_UPGRADE_PURPOSE) return null;
    if (session.status !== "complete") return null;
    const sub = typeof session.subscription === "string" ? await stripe.subscriptions.retrieve(session.subscription) : session.subscription;
    if (!sub || (sub.status !== "active" && sub.status !== "trialing")) return null;
    const size = toolPlanBySlug(session.metadata?.planSlug);
    if (!size) return null;
    const trialEnd = sub.trial_end ? new Date(sub.trial_end * 1000) : null;
    const main = toolsOf(session.metadata?.mainTool)[0] ?? null;
    const extras = toolsOf(session.metadata?.extraTools).filter((id) => id !== main);
    // The record before the mirror, so the lines join it with the main tool kept (as the sign-up does). One the
    // webhook's mirror made first has the lines and no main tool: it is given the pick's.
    const existing = await readToolsRecord(organizationId).catch(() => null);
    const first = firstToolsRecord({ plan: size.id, main, extras, subId: sub.id, trialEnd, now: new Date() });
    if (!existing || existing.subId !== sub.id) await writeToolsRecord(organizationId, first);
    else if (!existing.main && main) await writeToolsRecord(organizationId, { ...existing, main, chosenTrade: first.chosenTrade, tries: { ...first.tries, ...existing.tries } });
    await syncSubscriptionFromStripe(sub, stripe);
    return { plan: size.name, trialEndsAt: trialEnd ? trialEnd.toISOString() : null };
  } catch (err) {
    console.warn("[comp-plan] upgrade return failed:", err);
    return null;
  }
}
