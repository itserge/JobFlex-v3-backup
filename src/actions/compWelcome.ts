"use server";
// The complimentary plan's welcome film opened by itself: remember it for this person in this company (lib/compPlan/welcome),
// so the dashboard never throws it up again on any device. Signed-in members only; never throws to the player.
import { requireOrg } from "@/lib/orgContext";
import { markCompWelcomeSeen } from "@/lib/compPlan/welcome";

export async function noteCompWelcomeSeen(): Promise<void> {
  try {
    const ctx = await requireOrg();
    await markCompWelcomeSeen(ctx.organizationId, ctx.user.id);
  } catch {
    // Signed out, or the write failed: the film may open by itself once more — nothing worse.
  }
}
