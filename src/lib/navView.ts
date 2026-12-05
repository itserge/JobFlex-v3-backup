import "server-only";
// THE MENU'S VIEW OF A COMPANY — which rows the sidebar and the handheld drawer draw beyond the role's map: the
// edition's view (lib/editions: the workspace, the Deck rows unlocked, the switch) and the preview tools listed for this
// person — the Home Design Studio, Wood Studio, Yard and Lawn Works and the Business Advisor.
//
// Read in ONE place (2026-12-03) because two layouts publish it: app/dashboard/layout (the blueprint tree, desk and
// handheld) and app/(dashboard)/layout (the classic tree, whose phones carry the same black bar and drawer since that
// day). Two copies of these rules would let the two drawers disagree on what a shop holds. Each read fails closed: a
// failed read draws no row. What a person may OPEN is still decided by each page and action, never by this list.
import { isLimitedRole } from "@/lib/orgContext";
import { workspaceOf } from "@/lib/editionAccess";
import { unlockedByEdition } from "@/lib/editions";
import { canUseDesignStudio } from "@/lib/design/access";
import { canUseWoodStudio, WOOD_HREF } from "@/lib/wood/access";
import { canUseAdvisor } from "@/lib/advisor/access";
import { ADVISOR_HREF } from "@/lib/advisor/gate";
import { isCustomBlockedPath, PLAN_ENDED_MARK, TOOLS_MARK } from "@/lib/customPlan";
import { COMP_MARK } from "@/lib/compPlan/shared";
import type { NavView } from "@/components/v3/blueprint-shell/nav-role";

/** Yard and Lawn Works' own address: its menu row is listed for whoever holds it (lib/lawn/access). */
const LAWN_HREF = "/dashboard/lawn-estimator";

/** The view, and whether the Business Advisor opened to this person here (its floating button asks the same answer). */
export async function navViewFor(
  ctx: { organizationId: string; role: string; user: { id: string; email?: string | null } },
  lockedPages: string[] | null,
): Promise<{ view: NavView; advisorOpen: boolean }> {
  // The Home Design Studio (lib/design/access): its sidebar row is drawn only for the accounts it opens to.
  // Yard and Lawn Works (lib/lawn/access — on sale since 2026-11-20): its row is drawn for whoever holds it — the
  // tool on a new plan, a preview account — and for nobody else (the menu shows only what the shop has).
  const [ws, designPreview, woodPreview, advisorOpen] = await Promise.all([
    workspaceOf(ctx.organizationId).catch(() => null),
    isLimitedRole(ctx.role) ? Promise.resolve(false) : canUseDesignStudio({ id: ctx.user.id, email: ctx.user.email }).catch(() => false),
    // Wood Studio (lib/wood/access, an admin test since 2026-11-20): its row is drawn only for the accounts it opens to.
    isLimitedRole(ctx.role) ? Promise.resolve(false) : canUseWoodStudio({ id: ctx.user.id, email: ctx.user.email }).catch(() => false),
    // Business Advisor (lib/advisor/access, an internal test since 2026-11-23): its row is drawn only for a tester named
    // in Admin → Business Advisor, in the company they were added in, while the switch there is on.
    canUseAdvisor(ctx.user, ctx.organizationId).catch(() => false),
  ]);
  // Read off the blocked list already in hand (no second trip to the database): a live new-plan shop's list carries
  // the new plans' mark and every address it does not hold — the lawn's is open when it is not among them. A
  // Classic shop on a paid plan (no mark of the new plans, of an ended plan, or of the complimentary plan) sees the
  // row whether it holds the add-on or not: a Classic menu shows every tool, and the page offers the add-on. The
  // preview accounts hold it whatever the plan. The pages and the actions ask lib/lawn/access themselves.
  const marks = lockedPages ?? [];
  const onNewPlans = marks.includes(TOOLS_MARK);
  const classicLive = !onNewPlans && !marks.includes(PLAN_ENDED_MARK) && !marks.includes(COMP_MARK);
  const lawnOpen = !isLimitedRole(ctx.role) && (designPreview || (onNewPlans ? !isCustomBlockedPath(lockedPages, LAWN_HREF) : classicLive));
  // The studio opens to its preview too (owner, 2026-10-19): the row and the New estimate card open for every
  // account; the studio itself says what the add-on opens. A platform admin holds it (lib/editions, hasFullAccess).
  let view: NavView = { workspace: "platform", unlocked: [], switchable: false };
  if (ws) view = { workspace: ws.workspace, unlocked: ws.deckLevel !== "none" ? [...unlockedByEdition("deck")] : [], switchable: ws.switchable };
  const listed = [...(designPreview ? ["/dashboard/design-studio"] : []), ...(woodPreview ? [WOOD_HREF] : []), ...(lawnOpen ? [LAWN_HREF] : []), ...(advisorOpen ? [ADVISOR_HREF] : [])];
  if (listed.length) view = { ...view, tools: listed };
  return { view, advisorOpen };
}
