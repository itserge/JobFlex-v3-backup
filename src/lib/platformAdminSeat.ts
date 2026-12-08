// A COMPANY A JOBFLEX ADMIN WORKS IN (2026-11-19). Inside such a company every page is open to the admin
// (lib/fullAccess, 2026-10-17), so what they send goes out. What happens with nobody signed in — a sub opening the
// link they were sent, a sub's text back forwarded to the office, a price in texted to the office, a sweep's
// reminder — is asked of the COMPANY: a seat held in it, never who is visiting. Such a company works as an open one
// there too, whatever its plan says:
//   - its outside links are never paused (lib/customPageAccess linkPaused — owner, 2026-11-19: subs got "This link is
//     paused" on the requests the owner's own Free company sent);
//   - its texts from webhooks and crons go (lib/paidCaps orgMayText — owner, 2026-11-19: "send SMS as well, to user
//     when they get something received"; the sub's text back was held as "plan-ended");
//   - the sweeps treat it as open (lib/customPageAccess lapsedOrgIds: the reminders, the estimate reads);
//   - its AI desk answers its calls and calls its leads, on the top tier's minutes (lib/aiDesk/calls assistantOnPlan,
//     lib/aiDesk/minutes includedDeskMinutes, lib/aiDesk/leadCalls leadCallReadiness — owner, 2026-11-22: his own Free
//     company's number told every caller "We can't take your call right now" while the page said the desk was live).
// A company with nobody of JobFlex's in it keeps its plan's rules exactly as they were.

import { db } from "@/lib/db";

/** A JobFlex platform admin holds a seat in this organization (any role). An unreadable answer is "no": the plan
 *  then decides, as before. */
export async function companyHasPlatformAdmin(organizationId: string): Promise<boolean> {
  const seat = await db.membership
    .findFirst({ where: { organizationId, user: { isPlatformAdmin: true } }, select: { id: true } })
    .catch(() => null);
  return !!seat;
}
