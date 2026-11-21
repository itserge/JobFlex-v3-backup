import "server-only";
// WHO MAY USE WOOD STUDIO (owner, 2026-11-20: "let's build it for admin only to test"). A platform admin (the flag on
// the user, or the admin console's own sign-in) and the owner's early-access account — the same people the Home
// Design Studio opens to (lib/design/access), kept as its own rule so the two can open separately later. No plan or
// edition opens it. The page, its sidebar row and every server action ask this one function.
import { db } from "@/lib/db";
import { readAdminCookie } from "@/lib/adminAuth";
import { canSeeEarlyAccess } from "@/lib/earlyAccess";

export async function canUseWoodStudio(user: { id: string; email?: string | null }): Promise<boolean> {
  if (canSeeEarlyAccess(user.email)) return true;
  try {
    const row = await db.user.findUnique({ where: { id: user.id }, select: { isPlatformAdmin: true } });
    if (row?.isPlatformAdmin) return true;
  } catch {
    /* fall through to the admin cookie */
  }
  try {
    return !!(await readAdminCookie());
  } catch {
    return false;
  }
}

export const WOOD_HREF = "/dashboard/wood-studio";
