// THE HVAC WORKSPACE'S FRAME (2026-12-10). Every HVAC page — the home, a job's file, the quick repair, the
// estimator, the service desk, the inventory, the catalog — is drawn inside it for the people with the new look
// (a platform admin with a seat, the rule the HVAC home uses): the six buttons stay on top, and the older pages
// wear the workspace's look (components/v3/hvac-home/hvac-shell, hvac-one-look.css). Everyone else gets the page
// exactly as it was: no frame, no buttons, no new look.
//
// The frame decides nothing about access — each page still asks its own questions.

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { hasFullAccess } from "@/lib/fullAccess";
import { HvacShell } from "@/components/v3/hvac-home/hvac-shell";
import "@/components/v3/hvac-home/hvac-one-look.css";

export default async function HvacWorkspaceLayout({ children }: { children: React.ReactNode }) {
  let newLook = false;
  try {
    const userId = (await auth())?.user?.id;
    const orgId = userId ? (await db.user.findUnique({ where: { id: userId }, select: { activeOrgId: true } }))?.activeOrgId : null;
    newLook = !!userId && !!orgId && (await hasFullAccess(orgId, userId));
  } catch {
    newLook = false;
  }
  return newLook ? <HvacShell>{children}</HvacShell> : <>{children}</>;
}
