import "server-only";
// A LEAD MOVED ON — the one way, for the Leads page (actions/leads updateLeadStatus) and the AI Operator
// (lib/assistant/crm lead_status, owner 2026-12-08: "full voice control of CRM"). Pulled out of the page's action so
// the two can never disagree: a sales rep moves only their own leads, a first "contacted" stops the speed-to-lead
// clock, and the trail says who moved it where.
import { db } from "@/lib/db";
import { LeadStatus } from "@/lib/prismaEnums";
import { isSalesRole } from "@/lib/orgContext";
import { salesCanTouchLead } from "@/lib/leads/salesAccess";
import { markLeadContacted } from "@/lib/leads/contacted";

export const LEAD_STATUSES = [LeadStatus.NEW, LeadStatus.ROUTED, LeadStatus.CLAIMED, LeadStatus.CONTACTED, LeadStatus.QUOTED, LeadStatus.WON, LeadStatus.LOST, LeadStatus.ARCHIVED] as const;
export type LeadStatusValue = (typeof LEAD_STATUSES)[number];

/** The statuses that mean somebody at the company has spoken with the lead. */
const REACHED = new Set<string>([LeadStatus.CONTACTED, LeadStatus.QUOTED, LeadStatus.WON]);

export type LeadStatusResult = { ok: true; unchanged: boolean; name: string } | { ok: false; reason: "not-found" | "not-yours" };

export async function setLeadStatusAs(who: { organizationId: string; userId: string; role: string | null }, leadId: string, status: LeadStatusValue): Promise<LeadStatusResult> {
  const lead = await db.lead.findUnique({ where: { id: leadId } });
  if (!lead || lead.organizationId !== who.organizationId) return { ok: false, reason: "not-found" };
  if (isSalesRole(who.role) && !salesCanTouchLead(lead, who.userId)) return { ok: false, reason: "not-yours" };
  if (lead.status === status) return { ok: true, unchanged: true, name: lead.name };
  await db.lead.update({ where: { id: leadId }, data: { status } });
  // Moved on by hand to "contacted" (or straight to quoted / won): that is the first reply, so the clock stops here
  // — before 2026-11-10 only a booked visit or a desk call set the time, and a lead a person phoned and marked
  // contacted counted as "still waiting" in the speed-to-lead numbers for good. The time only, and never moved once
  // set (lib/leads/contacted).
  if (REACHED.has(status) && !lead.contactedAt) await markLeadContacted(who.organizationId, leadId).catch(() => {});
  await db.activityEvent.create({
    data: {
      organizationId: who.organizationId,
      actorId: who.userId,
      kind: "UPDATED",
      summary: `${lead.name} → ${status.toLowerCase()}`,
    },
  });
  return { ok: true, unchanged: false, name: lead.name };
}
