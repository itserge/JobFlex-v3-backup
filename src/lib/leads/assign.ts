import "server-only";
// A LEAD GIVEN TO SOMEONE ON THE TEAM (owner, 2026-12-08, the AI Operator's voice control part 2: "give a lead to a
// salesperson"; "full voice control of CRM"). Until now a lead could only be CLAIMED by whoever pressed the button —
// nothing in JobFlex put a lead in another person's hands. "Give Dana's lead to Mike" / "I'll take Dana" now does:
//   · the lead becomes that person's (assigned and claimed by them), and leaves the shared pool when it was still new;
//   · a manager gives any lead to anyone who works leads (not the crew, not an estimator); a sales rep only takes one
//     for themselves — a new one, or one that is already theirs (lib/leads/salesAccess, as on the page);
//   · a Lead Center lead not accepted yet is accepted first, on its own page (its contact details are locked);
//   · the person it was given to hears it at once, by text and email, through their own "Lead assigned" settings;
//   · the trail says who gave it to whom.
import { db } from "@/lib/db";
import { LeadStatus } from "@/lib/prismaEnums";
import { isEstimatorRole, isSalesRole, isWorkerRole } from "@/lib/orgContext";
import { salesCanTouchLead } from "@/lib/leads/salesAccess";
import { contactsLocked } from "@/lib/leadCenter/contacts";
import { logActivity } from "@/lib/activityLog";
import { appBaseUrl } from "@/lib/appUrl";
import { toE164 } from "@/lib/phone";
import { prettyPhone } from "@/lib/aiDesk/shared";
import { textOffice } from "@/lib/sms/send";
import { sendToUserByPref } from "@/lib/notificationPrefs";
import { renderEmail } from "@/lib/email/renderEmail";
import { buildLeadGiven, leadGivenLine } from "@/lib/email/build/leadGiven";

/** Who may be given a lead: a member who works leads (not the crew, not an estimator). */
export const worksLeads = (role: string | null | undefined): boolean => !isWorkerRole(role) && !isEstimatorRole(role);

export type TeamMember = { userId: string; name: string; role: string };

/** The members who work leads, with the names people call them by. */
export async function leadPeople(organizationId: string): Promise<TeamMember[]> {
  const rows = await db.membership.findMany({ where: { organizationId }, select: { userId: true, role: true, user: { select: { name: true, email: true } } } });
  return rows.filter((r) => worksLeads(r.role)).map((r) => ({ userId: r.userId, role: r.role, name: r.user.name?.trim() || r.user.email?.split("@")[0] || "Someone" }));
}

export type GiveLeadResult =
  | { ok: true; unchanged: boolean; lead: { id: string; name: string }; to: TeamMember; self: boolean }
  | { ok: false; error: string };

export async function giveLeadAs(who: { organizationId: string; userId: string; role: string | null; name?: string | null }, leadId: string, toUserId: string, now = new Date()): Promise<GiveLeadResult> {
  const lead = await db.lead.findFirst({ where: { id: leadId, organizationId: who.organizationId } });
  if (!lead) return { ok: false, error: "I couldn't find that lead." };
  if (contactsLocked(lead)) return { ok: false, error: `${lead.name} is a Lead Center lead you haven't accepted yet — accept it on its page first.` };
  const team = await leadPeople(who.organizationId);
  const to = team.find((m) => m.userId === toUserId);
  if (!to) return { ok: false, error: "That person doesn't work leads in this company (the crew and estimators don't get leads)." };
  const self = toUserId === who.userId;
  if (isSalesRole(who.role)) {
    if (!self) return { ok: false, error: "Only an owner or a manager can give a lead to someone else. You can take a lead for yourself." };
    if (!salesCanTouchLead(lead, who.userId)) return { ok: false, error: `${lead.name} is another rep's lead — only a manager can move it.` };
  }
  const unchanged = lead.assignedToId === toUserId && lead.claimedById === toUserId;
  if (!unchanged) {
    const fresh = lead.status === LeadStatus.NEW || lead.status === LeadStatus.ROUTED;
    await db.lead.update({
      where: { id: lead.id },
      data: { assignedToId: toUserId, claimedById: toUserId, claimedAt: now, ...(fresh ? { status: LeadStatus.CLAIMED } : {}) },
    });
    await logActivity({ organizationId: who.organizationId, actorId: who.userId, kind: "UPDATED", summary: self ? `${lead.name} → taken by ${to.name}` : `${lead.name} → given to ${to.name}`, leadId: lead.id });
    if (!self) {
      // Told at once, by their own settings — never a failure of the change itself.
      const base = await appBaseUrl().catch(() => "");
      const phone = toE164(lead.phone ?? "");
      const by = who.name?.trim() || "Your team";
      const notice = { by, lead: lead.name, project: lead.projectType?.trim() || null, phone: phone ? prettyPhone(phone) : null, href: `${base}/dashboard/leads/${lead.id}` };
      await textOffice(who.organizationId, "lead-assigned", leadGivenLine(notice), { roles: [], alsoUserIds: [toUserId], excludeUserIds: [who.userId], now }).catch(() => null);
      const mail = renderEmail(buildLeadGiven(notice));
      await sendToUserByPref(toUserId, "lead-assigned", mail).catch(() => null);
    }
  }
  return { ok: true, unchanged, lead: { id: lead.id, name: lead.name }, to, self };
}
