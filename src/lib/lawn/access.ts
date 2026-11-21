import "server-only";
// WHO MAY USE YARD AND LAWN WORKS (the lawn estimator).
// Until 2026-11-20 it was an admin preview — the same accounts as the Home Design Studio. That day the owner put it
// on sale: "yard and lawn estimator should be live to users that already using new way of sign up, add it to the
// pricing on landing page and in the subscriptions to select tools and price it $55 … users that came before new sign
// up pricing just add it to their subscription as a tool to add $55".
//   A shop on the NEW PLANS (Base + Tools) holds it as a tool (lib/toolPlans/shared TOOLS, id "lawn"): its main tool,
//     a tool on its bill, a free try still running, one of Advanced's two trade tools, or Complete. The page gate
//     (lib/customPageAccess, id "lawn-estimator") answers that — a plan that ended closes it like every other tool.
//   A CLASSIC shop holds it as an add-on line on its subscription (lib/lawnAddonBilling, $55 — the tool's own
//     price), or while its trial runs (a Classic trial holds every tool, as it holds Deck Studio); otherwise not.
//   The preview accounts — platform admins, the admin console's sign-in, the owner's early-access account — and a
//     company with full access hold it whatever the plan.
// The pages, the photo route, every server action and the AI Operator's lawn tools ask here.
import { canUseDesignStudio } from "@/lib/design/access";
import { isPageLocked, isToolsShop } from "@/lib/customPageAccess";
import { hasFullAccess } from "@/lib/fullAccess";
import { classicLawnOpen } from "@/lib/lawnAddonBilling";

/** The gated page's id (lib/customPlan TOOLS_PAGES; the tool's `opens`). */
export const LAWN_PAGE = "lawn-estimator" as const;

/** The accounts that hold it whatever the plan. */
export const canUseLawnEstimator = (user: { id: string; email?: string | null }) => canUseDesignStudio(user);

/** Whether this person, in this company, may use Yard and Lawn Works now. Fails closed. */
export async function lawnOpenFor(user: { id: string; email?: string | null }, organizationId: string): Promise<boolean> {
  if (await canUseLawnEstimator(user)) return true;
  try {
    if (await isToolsShop(organizationId)) return !(await isPageLocked(organizationId, LAWN_PAGE, { as: user.id }));
    if (await hasFullAccess(organizationId, user.id)) return true;
    return await classicLawnOpen(organizationId);
  } catch {
    return false;
  }
}
