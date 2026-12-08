import "server-only";
// STRAIGHT TO PROFESSIONAL, ASKED NOW (2026-10-17). The plan the sign-up opens the card page for — or null for the
// plan cards — read from the admin switch (lib/trialPolicyServer readSignupPlan) at the moment it is asked, by the
// one rule (lib/signupAutoPlan autoPlanFor). The register page asks it as the page is drawn (step 1 names the plan);
// the plan step asks it again as it opens (actions/signupPaywall signupPlans), so a tab drawn before the switch was
// turned on — or off — and a draft or intent saved under the other setting still get what the switch says today.
import { readSignupPlan } from "@/lib/trialPolicyServer";
import type { PlanDTO } from "@/lib/planCatalog";
import { AUTO_PLAN_SLUG, autoPlanFor, type AutoPlanOffer } from "@/lib/signupAutoPlan";
import type { SpotlightTool } from "@/lib/planSpotlight";
import { toolsPlansOn } from "@/lib/toolPlans/server";
import { getPublicPlans } from "@/lib/toolPlans/publicPlans";
import { isToolsCatalog, parseToolPicks } from "@/lib/toolPlans/cards";

export type AutoPlanAsk = {
  /** ?plan= — a plan the visitor chose on a pricing page, this visit. */
  asked?: string | null;
  edition?: "deck" | null;
  /** The tool the ad sold (lib/planSpotlight). */
  tool?: SpotlightTool | null;
  /** The new plans' pick (tool ids, comma-separated; the first is the main tool — lib/toolPlans/cards) — read only
   *  while the Plans switch is on. */
  mainTool?: string | null;
};

type Catalog = PlanDTO[];

/* THE CATALOGUE COULD NOT BE READ (owner, 2026-11-15). A read that throws or comes back empty used to make this null,
   and a null here once chose the old password form. The sign-up goes on as usual instead: step 1, then Stripe with
   Professional (the checkout route prices it itself — lib/signupPricing — and a page that cannot open draws the plan
   cards with a line to try again). No price is known, so step 1 says the trial's own line, not "then $N". */
function unpricedProfessional(toolsOn: boolean): AutoPlanOffer {
  return { slug: toolsOn ? "tools-professional" : AUTO_PLAN_SLUG, name: "Professional", priceCents: 0, why: "default", unpriced: true };
}

export async function autoPlanOffer(ask: AutoPlanAsk, catalog?: Catalog): Promise<AutoPlanOffer | null> {
  if ((await readSignupPlan()).mode !== "auto") return null;
  /* THE NEW PLANS (owner, 2026-11-10): Professional + the ad's tool — every tool is sold on every size, so the tool
     never moves the plan; a plan asked for (?plan=tools-basic from a card) wins. The public cards' one read
     (lib/toolPlans/publicPlans); a Classic catalog handed in is used only while the switch is off, as before. */
  const main = parseToolPicks(ask.mainTool)[0] ?? null;
  const toolsOn = await toolsPlansOn();
  let cards: Catalog;
  try {
    cards = catalog && !toolsOn ? catalog : await getPublicPlans({ tool: main });
  } catch (err) {
    console.error("[signup] plan catalogue unavailable:", err);
    return unpricedProfessional(toolsOn);
  }
  if (!cards.length) {
    console.error("[signup] plan catalogue unavailable: the catalogue is empty");
    return unpricedProfessional(toolsOn);
  }
  if (isToolsCatalog(cards)) {
    const pick = autoPlanFor({ plans: cards, tool: null, asked: ask.asked ?? null, preferred: "tools-professional" });
    const plan = pick ? cards.find((p) => p.slug === pick.slug) : null;
    if (!pick || !plan) return null;
    return { slug: plan.slug, name: plan.name, priceCents: plan.priceCents, why: pick.why, tools: { main, fromCents: Math.min(...cards.map((p) => p.priceCents)) } };
  }
  const plans = cards.filter((p) => !p.isFree);
  const pick = autoPlanFor({ plans, tool: ask.tool ?? null, asked: ask.asked ?? null });
  const plan = pick ? plans.find((p) => p.slug === pick.slug) : null;
  return pick && plan ? { slug: plan.slug, name: plan.name, priceCents: plan.priceCents, why: pick.why } : null;
}
