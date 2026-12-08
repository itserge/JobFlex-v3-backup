"use server";
// THE COMPLIMENTARY PLAN's actions (lib/compPlan, owner 2026-11-19): what a closed page's preview needs to say what
// the tool costs, and the offer's switch (Admin → Trials; platform admin only).
import { requireOrg, requireOwner, requirePlatformAdmin } from "@/lib/orgContext";
import { appBaseUrl } from "@/lib/appUrl";
import { openCompUpgradeCheckout } from "@/lib/compPlan/upgrade";
import { getPlanCatalog } from "@/lib/planCatalogServer";
import { readToolCatalog } from "@/lib/toolPlans/prices";
import { toolsPlansOn } from "@/lib/toolPlans/server";
import { trialDaysFor } from "@/lib/trialEligibility";
import { storedTrialOffer } from "@/lib/trialOffer";
import { readCompOffer, readCompRecord, writeCompOffer, type CompOfferState } from "@/lib/compPlan/server";

export interface CompGateInfo {
  /** The plans sold now: Base + Tools, or the Classic catalog (Admin → Trials → Plans · new sign-ups). */
  model: "tools" | "classic";
  /** Basic's and Professional's monthly price in force, in cents. */
  plans: { basic: number | null; professional: number | null };
  /** Each tool's monthly price in force, by tool id. */
  tools: Record<string, number>;
  /** The cheapest Classic plan, in cents (model "classic"). */
  classicFromCents: number | null;
  /** The free days this company's first paid plan carries; 0 once it has had a plan. */
  trialDays: number;
  /** ISO: the day the complimentary plan ends; null when the company has no mark. */
  endsAt: string | null;
}

/** For the preview at a closed page (components/v3/upgrade-gate/comp-preview). Null for a signed-out caller. */
export async function compGateInfo(): Promise<CompGateInfo | null> {
  let organizationId: string;
  try {
    organizationId = (await requireOrg()).organizationId;
  } catch {
    return null;
  }
  try {
    const [tools, cat, classic, trialDays, rec] = await Promise.all([
      toolsPlansOn(),
      readToolCatalog(),
      getPlanCatalog().catch(() => []),
      trialDaysFor(organizationId, storedTrialOffer().days).catch(() => 0),
      readCompRecord(organizationId).catch(() => null),
    ]);
    const paid = classic.filter((p) => !p.isFree && p.priceCents > 0).map((p) => p.priceCents);
    return {
      model: tools ? "tools" : "classic",
      plans: {
        basic: cat.plans.find((p) => p.id === "basic")?.cents ?? null,
        professional: cat.plans.find((p) => p.id === "professional")?.cents ?? null,
      },
      tools: Object.fromEntries(cat.tools.map((t) => [t.id, t.cents])),
      classicFromCents: paid.length ? Math.min(...paid) : null,
      trialDays,
      endsAt: rec?.endsAt ?? null,
    };
  } catch {
    return null;
  }
}

/** The offer's switch: the landing page takes sign-ups or not, and the day it closes by itself (or none). */
export async function setCompOfferAction(input: Record<string, unknown> = {}): Promise<{ ok: true; offer: CompOfferState } | { ok: false; error: string }> {
  const admin = await requirePlatformAdmin();
  if (typeof input.open !== "boolean") return { ok: false, error: "Say whether the offer is open." };
  let closesAt: string | null = null;
  if (typeof input.closesAt === "string" && input.closesAt.trim()) {
    const day = input.closesAt.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(`${day}T00:00:00Z`))) return { ok: false, error: "Pick the closing day from the calendar." };
    closesAt = `${day}T00:00:00.000Z`;
  }
  try {
    return { ok: true, offer: await writeCompOffer({ open: input.open, closesAt }, admin.name || admin.email || null) };
  } catch {
    return { ok: false, error: "The switch could not be saved. Try again." };
  }
}

export async function readCompOfferAction(): Promise<CompOfferState> {
  await requirePlatformAdmin();
  return readCompOffer();
}

/**
 * THE FIRST PAID PLAN, from the Subscription page's builder (components/v3/comp-plan/comp-upgrade): Stripe's card page
 * for the size and the tools picked. Owner only; priced on the server (lib/compPlan/upgrade), never from the browser.
 */
export async function startCompUpgrade(input: Record<string, unknown> = {}): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  let ctx: Awaited<ReturnType<typeof requireOwner>>;
  try {
    ctx = await requireOwner();
  } catch {
    return { ok: false, error: "Only the account owner can change the plan." };
  }
  const planSlug = typeof input.plan === "string" ? input.plan.slice(0, 60) : "";
  const tools = typeof input.tools === "string" ? input.tools.slice(0, 400) : "";
  const interval = input.term === "YEAR" ? ("YEAR" as const) : ("MONTH" as const);
  try {
    return await openCompUpgradeCheckout({ organizationId: ctx.organizationId, email: ctx.user.email ?? null, origin: await appBaseUrl(), planSlug, tools, interval });
  } catch (err) {
    console.error("[comp-plan] checkout did not open:", err);
    return { ok: false, error: "Couldn't open checkout. Try again in a minute." };
  }
}
