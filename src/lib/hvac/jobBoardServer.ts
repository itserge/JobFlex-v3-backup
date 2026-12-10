import "server-only";
// MY HVAC JOBS, READ FROM THE DATABASE (2026-12-10; the HVAC workspace, part 1). One read of the company's latest
// saved HVAC estimates, and one of the proposals made from them with their money and their job. The step each is
// at is worked out by lib/hvac/jobBoard — the same records the Proposals, Jobs and Invoices pages show, seen from
// the HVAC side. Nothing is written here.

import { db } from "@/lib/db";
import { MONEY_SELECT, moneyOf } from "@/lib/proposalRow/server";
import { boardRow, type BoardRow, type BoardSource, type HomeClient } from "./jobBoard";

const titleOf = (draftJson: string): string => {
  try {
    const t = (JSON.parse(draftJson) as { title?: unknown })?.title;
    return typeof t === "string" ? t : "";
  } catch {
    return "";
  }
};

/** The company's latest HVAC jobs, newest first. Never throws: a company without the HVAC tables reads as none. */
export async function loadHvacJobs(organizationId: string, take = 40): Promise<BoardRow[]> {
  try {
    const estimates = await db.hvacEstimate.findMany({
      where: { organizationId },
      orderBy: { createdAt: "desc" },
      take,
      select: { id: true, address: true, subtotal: true, createdAt: true, draftJson: true, jobKind: true, proposalId: true },
    });
    const ids = [...new Set(estimates.map((e) => e.proposalId).filter((x): x is string => !!x))];
    const proposals = ids.length
      ? await db.proposal.findMany({
          where: { organizationId, id: { in: ids } },
          select: {
            id: true,
            status: true,
            canceledAt: true,
            client: { select: { name: true, city: true, state: true } },
            jobs: { where: { kind: { not: "REPAIR" } }, orderBy: { createdAt: "asc" }, take: 1, select: { status: true, startsAt: true } },
            ...MONEY_SELECT,
          },
        })
      : [];
    const byId = new Map(proposals.map((p) => [p.id, p]));
    return estimates.map((e) => {
      // A deleted proposal leaves its id behind on the estimate: such a job reads as an estimate again.
      const p = e.proposalId ? byId.get(e.proposalId) : undefined;
      const m = p ? moneyOf(p) : null;
      const job = p?.jobs[0] ?? null;
      const src: BoardSource = {
        estimateId: e.id,
        jobKind: e.jobKind,
        address: e.address,
        title: titleOf(e.draftJson),
        createdAt: e.createdAt.toISOString(),
        subtotal: e.subtotal,
        proposal: p && m
          ? {
              id: p.id,
              status: p.status,
              canceled: !!p.canceledAt,
              clientName: p.client?.name ?? null,
              place: [p.client?.city, p.client?.state].filter(Boolean).join(", ") || null,
              contract: m.contract,
              collected: m.collected,
              job: job ? { status: job.status, startsAt: job.startsAt ? job.startsAt.toISOString() : null } : null,
            }
          : null,
      };
      return boardRow(src);
    });
  } catch {
    return [];
  }
}

/** The customers a new HVAC job can be started for: the latest ones, enough for the home's picker to search. */
export async function loadHomeClients(organizationId: string, take = 500): Promise<HomeClient[]> {
  try {
    const rows = await db.client.findMany({
      where: { organizationId, deletedAt: null },
      orderBy: { updatedAt: "desc" },
      take,
      select: { id: true, name: true, city: true, state: true },
    });
    return rows.map((c) => ({ id: c.id, name: c.name, place: [c.city, c.state].filter(Boolean).join(", ") || null }));
  } catch {
    return [];
  }
}
