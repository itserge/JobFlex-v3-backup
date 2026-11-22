import "server-only";
// THE NEW PLANS ON SCREEN (Base + Tools, part 3b — owner, 2026-11-10). The one read behind the Subscription page's
// "Your plan / Your tools / Upgrade your plan" section and the welcome page: the shop's record, its people, the prices
// in force (Admin → Plans) and its subscription row, handed to the pure view (lib/toolPlans/shared
// toolsSubscriptionModel). Null for a Classic shop, so a Classic page never changes.
//
// THE WELCOME PAGE, ONCE: the first time a new-plan shop's owner opens the Overview (/dashboard) they land on
// /dashboard/welcome, which stamps SyncState `toolsWelcome:<orgId>` when it renders. After that the Subscription page
// holds the same cards.

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { countPeoplePool } from "@/lib/limitsEngine";
import { isOwnerRole, requireOrg } from "@/lib/orgContext";
import { planLapsed } from "@/lib/planStatus";
import { readAccessSubscription } from "@/lib/subscriptionAccess";
import { readToolsRecord } from "./billing";
import { readToolCatalog } from "./prices";
import { isToolsSlug, toolsSubscriptionModel, type ToolsNumberState, type ToolsSubscriptionModel } from "./shared";

/**
 * THE COMPANY'S NUMBER, for the plan pages (owner, 2026-11-22): the AI desk answers a number the minute it is bought,
 * Text messaging sends only once the carriers approve it (lib/sms/registration) — so the pages say which try waits and
 * offer "Get your number now". Null when it can't be read: the pages then say nothing about it.
 */
async function numberState(organizationId: string): Promise<ToolsNumberState | null> {
  try {
    const [{ readRegistration }, { numbersAssignedTo }] = await Promise.all([import("@/lib/sms/registration"), import("@/lib/aiDesk/numbers")]);
    const [state, lent, org] = await Promise.all([
      readRegistration(organizationId),
      numbersAssignedTo(organizationId).catch(() => [] as string[]),
      db.organization.findUnique({ where: { id: organizationId }, select: { smsFromNumber: true } }).catch(() => null),
    ]);
    // A number on the company in any way — its own, a line JobFlex lent it, or one from before registrations existed:
    // the same test "Get your number" itself makes (lib/sms/registration getNumberForCalls), so the card never offers
    // a number the server would answer "you already have one" to.
    return { has: Boolean(state.number) || lent.length > 0 || Boolean(org?.smsFromNumber), approved: state.stage === "approved", pending: state.stage === "pending", approvedAt: state.approvedAt ?? null };
  } catch {
    return null;
  }
}

/** The view, or null for a Classic shop (or one whose plan can't be read). */
export async function loadToolsModel(organizationId: string, now = new Date()): Promise<(ToolsSubscriptionModel & { lapsed: boolean }) | null> {
  const sub = await readAccessSubscription(organizationId).catch(() => null);
  if (!sub || !isToolsSlug(sub.plan)) return null;
  const [record, catalog, pool, org, number] = await Promise.all([
    readToolsRecord(organizationId),
    readToolCatalog(),
    countPeoplePool(organizationId).catch(() => 0),
    db.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } }).catch(() => null),
    numberState(organizationId),
  ]);
  const model = toolsSubscriptionModel({
    record,
    planSlug: sub.plan,
    people: pool + 1,
    catalog,
    now,
    status: sub.status,
    trialEndsAt: sub.trialEndsAt,
    hasCard: sub.provider === "STRIPE" && !!sub.externalSubId,
    timeZone: org?.timezone || undefined,
    number,
  });
  return model ? { ...model, lapsed: planLapsed(sub) } : null;
}

export const TOOLS_WELCOME_PREFIX = "toolsWelcome:";
const welcomeKey = (organizationId: string) => `${TOOLS_WELCOME_PREFIX}${organizationId}`;

/**
 * Should the Overview send this person to the welcome page? Only a new-plan shop's owner, once. A Classic shop is
 * answered from the subscription row the layout has already read in this request (no extra query); only a new-plan
 * shop's owner costs the sign-in check and one SyncState read. Never throws: any doubt is "no".
 */
export async function toolsWelcomeDue(): Promise<boolean> {
  try {
    const session = await auth();
    const hint = (session?.user as { activeOrgId?: string | null } | undefined)?.activeOrgId ?? null;
    if (hint) {
      const sub = await readAccessSubscription(hint).catch(() => null);
      if (!isToolsSlug(sub?.plan)) return false;
    }
    const ctx = await requireOrg();
    if (!isOwnerRole(ctx.role)) return false;
    const sub = await readAccessSubscription(ctx.organizationId);
    if (!sub || !isToolsSlug(sub.plan) || planLapsed(sub)) return false;
    const row = await db.syncState.findUnique({ where: { key: welcomeKey(ctx.organizationId) }, select: { key: true } });
    return !row;
  } catch {
    return false;
  }
}

/** The welcome page was shown: the Overview opens as itself from now on. */
export async function markToolsWelcomeShown(organizationId: string, now = new Date()): Promise<void> {
  const key = welcomeKey(organizationId);
  await db.syncState
    .upsert({ where: { key }, create: { key, cursor: now.toISOString() }, update: {} })
    .catch((err) => console.warn("[toolPlans] welcome stamp:", err));
}
