"use server";
// THE YARD AND LAWN WORKS ADD-ON — the buttons (owner, 2026-11-20: "users that came before new sign up pricing just
// add it to their subscription as a tool to add $55"; lib/lawnAddonBilling). For a Classic shop only: a shop on the
// new plans adds the tool on its Subscription page (actions/toolPlans). Billing is the owner's, as everywhere: an
// estimator or a manager sees the offer and is told the owner adds it.

import { revalidatePath } from "next/cache";
import { isOwnerRole, NoOrgError, requireOrg, UnauthorizedError } from "@/lib/orgContext";
import { addLawnAddon, lawnAddonView, removeLawnAddon } from "@/lib/lawnAddonBilling";
import { lawnAddonWords, type LawnAddonInterval, type LawnAddonView } from "@/lib/lawnAddon";
import { logActivity, TRAIL_KINDS } from "@/lib/activityLog";
import { logServerError } from "@/lib/server-events";

export type LawnAddonScreen = { view: LawnAddonView; owner: boolean };

type Who = { ok: true; organizationId: string; userId: string; owner: boolean } | { ok: false; error: string };

async function who(): Promise<Who> {
  try {
    const ctx = await requireOrg();
    return { ok: true, organizationId: ctx.organizationId, userId: ctx.user.id, owner: isOwnerRole(ctx.role) };
  } catch (err) {
    if (err instanceof UnauthorizedError) return { ok: false, error: "Sign in first." };
    if (err instanceof NoOrgError) return { ok: false, error: "Sign in to an organization first." };
    throw err;
  }
}

function revalidateLawn() {
  revalidatePath("/dashboard", "layout");
  revalidatePath("/dashboard/lawn-estimator");
  revalidatePath("/dashboard/subscription");
}

/** What the add-on is for this account today: on the plan, offered (with its price), in the trial, or not offered. */
export async function getLawnAddonView(): Promise<{ ok: true; screen: LawnAddonScreen } | { ok: false; error: string }> {
  const w = await who();
  if (!w.ok) return w;
  try {
    return { ok: true, screen: { view: await lawnAddonView(w.organizationId), owner: w.owner } };
  } catch (err) {
    logServerError("lawnAddon.view", err, { kind: "action", organizationId: w.organizationId });
    return { ok: false, error: "Couldn't read your plan. Try again." };
  }
}

export type AddLawnWorksResult = { ok: true; chargedCents: number; termCents: number; interval: LawnAddonInterval } | { ok: false; error: string };

/** Put Yard and Lawn Works on the plan: the rest of this period is charged now. Refused in a trial ("Included in
 *  your trial") — nothing is put on the subscription. */
export async function addLawnWorks(): Promise<AddLawnWorksResult> {
  const w = await who();
  if (!w.ok) return w;
  if (!w.owner) return { ok: false, error: "Only the account owner can add to the plan." };
  try {
    const res = await addLawnAddon(w.organizationId);
    if (!res.ok) return { ok: false, error: res.error };
    revalidateLawn();
    if (!res.already) {
      await logActivity({
        organizationId: w.organizationId,
        actorId: w.userId,
        kind: TRAIL_KINDS.SETTINGS,
        summary: `Updated billing settings — Yard and Lawn Works added (${lawnAddonWords(res.termCents, res.interval, true)})${res.chargedCents > 0 ? `, $${(res.chargedCents / 100).toFixed(2)} charged` : ""}`,
        meta: { area: "billing", lawnAddon: true, chargedCents: res.chargedCents, interval: res.interval },
      }).catch(() => undefined);
    }
    return { ok: true, chargedCents: res.chargedCents, termCents: res.termCents, interval: res.interval };
  } catch (err) {
    logServerError("lawnAddon.add", err, { kind: "action", organizationId: w.organizationId });
    return { ok: false, error: "Couldn't add Yard and Lawn Works. Try again." };
  }
}

/** Take it off: the tool closes now; the unused rest of the period is a credit on the next bill. */
export async function removeLawnWorks(): Promise<{ ok: true } | { ok: false; error: string }> {
  const w = await who();
  if (!w.ok) return w;
  if (!w.owner) return { ok: false, error: "Only the account owner can change the plan." };
  try {
    const res = await removeLawnAddon(w.organizationId);
    if (!res.ok) return { ok: false, error: res.error };
    revalidateLawn();
    await logActivity({
      organizationId: w.organizationId,
      actorId: w.userId,
      kind: TRAIL_KINDS.SETTINGS,
      summary: "Updated billing settings — Yard and Lawn Works removed",
      meta: { area: "billing", lawnAddon: false },
    }).catch(() => undefined);
    return { ok: true };
  } catch (err) {
    logServerError("lawnAddon.remove", err, { kind: "action", organizationId: w.organizationId });
    return { ok: false, error: "Couldn't remove Yard and Lawn Works. Try again." };
  }
}
