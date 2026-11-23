// Shared loader for the Team Activity feed — used by the Company → Team
// activity tab and the (legacy, unlinked) company/team page so the query and
// row mapping can't drift between the two.
import { db } from "@/lib/db";
import type { TeamActivityRow, TeamMember } from "@/lib/teamActivityView";

/** Who the company sees behind a line: one of its own people by name — a JobFlex admin who is not on its team only as
 *  "JobFlex support", never by name or address (owner, 2026-11-22). */
export function actorShown(actor: { name: string | null; email: string | null; isPlatformAdmin: boolean } | null, onTeam: boolean): string | null {
  if (!actor) return null;
  if (actor.isPlatformAdmin && !onTeam) return "JobFlex support";
  return actor.name ?? actor.email ?? null;
}

const STAFF_KEYS = new Set(["actorEmail", "adminEmail", "adminId"]);
/** The line's details without the admin who made the change. */
export function metaShown(meta: string | null): string | null {
  if (!meta || !/"(actorEmail|adminEmail|adminId)"/.test(meta)) return meta;
  try {
    return JSON.stringify(JSON.parse(meta), (k, v) => (STAFF_KEYS.has(k) ? undefined : v));
  } catch {
    return null;
  }
}

export async function loadTeamActivity(
  organizationId: string,
  { take = 200, since }: { take?: number; since?: Date | null } = {},
): Promise<{ activities: TeamActivityRow[]; members: TeamMember[] }> {
  const [memberships, events] = await Promise.all([
    db.membership.findMany({
      where: { organizationId },
      include: { user: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: "asc" },
    }),
    db.activityEvent.findMany({
      where: { organizationId, ...(since ? { createdAt: { gte: since } } : {}) },
      include: {
        actor: { select: { id: true, name: true, email: true, isPlatformAdmin: true } },
        proposal: { select: { title: true } },
        client: { select: { name: true } },
        lead: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take,
    }),
  ]);

  const roleByUser = new Map(memberships.map((m) => [m.userId, m.role]));
  return {
    activities: events.map((e) => ({
      id: e.id,
      kind: e.kind,
      summary: e.summary,
      createdAt: e.createdAt.toISOString(),
      actorId: e.actorId,
      actorName: actorShown(e.actor, !!e.actorId && roleByUser.has(e.actorId)),
      actorRole: e.actorId ? (roleByUser.get(e.actorId) ?? null) : null,
      meta: metaShown(e.meta),
      proposalId: e.proposalId,
      proposalTitle: e.proposal?.title ?? null,
      clientId: e.clientId,
      clientName: e.client?.name ?? null,
      leadId: e.leadId,
      leadName: e.lead?.name ?? null,
    })),
    members: memberships.map((m) => ({
      id: m.userId,
      name: m.user?.name ?? m.user?.email ?? "Member",
      role: m.role,
    })),
  };
}
