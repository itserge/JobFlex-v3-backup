// Main jobs — Blueprint edition. Pixel-identical port of the canonical jobs
// donor (jobflex-jobs-blueprint.html).
//
// The sidebar, topbar and sprite come from the shared shell mounted in
// ../layout.tsx, so this page renders only the donor's `.content` children.
// Child routes (/new, /[id]) live under the (dashboard) route group and keep
// the classic layout.
//
// Like Workers, this is NOT a fixture: the board is read from the database here
// and the dialog / row menu call the real job server actions (see
// jobs-behavior.ts). The query is the archived classic page's — same joins,
// same `createdAt: desc` ordering, same field-worker scoping — so both editions
// describe the same board. The two option lists (clients, crew) are the classic
// /dashboard/jobs/new page's queries, because the create dialog replaces that
// form on this surface.

import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { requireOrg, isWorkerRole, isOwnerOrManager, NoOrgError, UnauthorizedError } from "@/lib/orgContext";
import { db } from "@/lib/db";
import { JobsContent } from "@/components/v3/jobs-blueprint/jobs-content";
import { wallParts } from "@/lib/companyClock";
import { DEFAULT_TIMEZONE } from "@/lib/usTimezone";
import {
  type Job,
  type JobClientOption,
  type JobCrewOption,
  type JobProposalOption,
  type JobStatus,
  type MyAssignmentStatus,
} from "@/components/v3/jobs-blueprint/jobs-data";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "JobFlex · Jobs",
  description: "Jobs — status tabs and the full delivery board on one sheet.",
};

export default async function JobsPage() {
  let organizationId: string;
  let role: string | null;
  let userId: string;
  try {
    const ctx = await requireOrg();
    organizationId = ctx.organizationId;
    role = ctx.role;
    userId = ctx.user.id;
  } catch (err) {
    if (err instanceof UnauthorizedError) redirect("/auth/login?next=%2Fdashboard%2Fjobs");
    if (err instanceof NoOrgError) redirect("/dashboard?error=forbidden");
    throw err;
  }

  const isWorker = isWorkerRole(role);
  const canManage = isOwnerOrManager(role);

  // A field worker only sees jobs they're assigned to. Resolve their profile id
  // and scope the query; a missing profile collapses to "no jobs" (never the
  // whole org).
  let workerId: string | null = null;
  if (isWorker) {
    const wp = await db.workerProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    workerId = wp?.id ?? null;
  }

  const [jobs, clientRows, workerRows, proposalRows] = await Promise.all([
    db.job.findMany({
      where: isWorker
        ? { organizationId, assignments: { some: { workerId: workerId ?? "__none__" } } }
        : { organizationId },
      // Newest job at the top — the classic page's ordering. Was startsAt:asc,
      // which buried just-created jobs at the bottom.
      orderBy: { createdAt: "desc" },
      include: {
        client: { select: { name: true } },
        assignments: { include: { worker: { select: { id: true, displayName: true } } } },
        // Its visits on the Calendar, for a job whose own window was never set (audit brief 05, 2026-11-30).
        events: { orderBy: { startsAt: "asc" }, select: { startsAt: true, endsAt: true } },
      },
    }),
    db.client.findMany({
      where: { organizationId, deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    // Installers are auto-assigned to their own jobs server-side and can't staff
    // anyone else, so they get no crew list at all.
    isWorker
      ? Promise.resolve([] as JobCrewOption[])
      : db.workerProfile.findMany({
          where: { organizationId },
          orderBy: { displayName: "asc" },
          select: { id: true, displayName: true },
        }),
    // The create dialog's OPTIONAL "Attach proposal" picker (`Job.proposalId`,
    // the same relation the projects board's attach flow writes). Managers
    // only — an installer creating their own job has no business browsing the
    // org's paperwork, and the picker is simply absent for them.
    isWorker
      ? Promise.resolve([])
      : db.proposal.findMany({
          where: { organizationId },
          orderBy: { createdAt: "desc" },
          // Enough to search through without shipping the whole archive to the
          // client; the field is a filter, not a browser.
          take: 200,
          select: {
            id: true,
            title: true,
            status: true,
            total: true,
            clientId: true,
            client: { select: { name: true } },
          },
        }),
  ]);

  // THE DAYS ON THE COMPANY'S CLOCK (audit brief 05, CAL-001, 2026-11-30): `toDay` read the server's own clock — UTC
  // on the live site — so a Friday-evening install was listed on Saturday. A job whose own window was never set, but
  // that is on the Calendar, shows its visits' days (it read "Unscheduled" over a booked visit).
  const org = await db.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } }).catch(() => null);
  const tz = org?.timezone?.trim() || DEFAULT_TIMEZONE;
  const companyDay = (d: Date | null | undefined): string | null => {
    if (!d) return null;
    const p = wallParts(d, tz);
    return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
  };
  const entries: Job[] = jobs.map((j) => ({
    id: j.id,
    title: j.title,
    client: j.client?.name ?? null,
    status: j.status as JobStatus,
    start: companyDay(j.startsAt ?? j.events[0]?.startsAt),
    end: companyDay(j.startsAt ? j.endsAt : j.events[j.events.length - 1]?.endsAt),
    crew: j.assignments.map((a) => a.worker.displayName),
    // The row menu's crew editor writes with these: `assignWorker` takes the
    // worker id, `unassignAssignment` takes the assignment id.
    assignments: j.assignments.map((a) => ({ id: a.id, workerId: a.worker.id })),
    // The offer state (2026-08-21). Same include, no extra query: the
    // assignment rows already carry `status`. A worker's row headlines THEIR
    // answer ("Not accepted yet" / "Declined"); a manager's row gets the
    // "awaiting crew" hint while anyone assigned hasn't answered.
    myAssignment: isWorker
      ? ((j.assignments.find((a) => a.workerId === workerId)?.status as
          | MyAssignmentStatus
          | undefined) ?? null)
      : null,
    pendingCrew: isWorker ? 0 : j.assignments.filter((a) => a.status === "PENDING").length,
  }));

  const clients: JobClientOption[] = clientRows.map((c) => ({ id: c.id, name: c.name }));
  const crew: JobCrewOption[] = (workerRows as { id: string; displayName: string }[]).map((w) => ({
    id: w.id,
    name: w.displayName,
  }));
  const proposals: JobProposalOption[] = proposalRows.map((p) => ({
    id: p.id,
    title: p.title,
    clientId: p.clientId,
    client: p.client?.name ?? null,
    status: p.status,
    total: p.total,
  }));

  return (
    <JobsContent
      entries={entries}
      clients={clients}
      crew={crew}
      proposals={proposals}
      canManage={canManage}
      workerView={isWorker}
    />
  );
}
