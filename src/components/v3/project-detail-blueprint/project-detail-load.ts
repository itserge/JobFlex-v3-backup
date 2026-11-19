// PROJECT DETAIL — the one server read behind both routes that render a
// project (/dashboard/projects/[id] and the handheld /mobile-project-detail-v2/
// [id]), so the two can never describe the same project differently.
// Server-only: it takes the caller's organization and answers null for a
// project that is not theirs.

import { db } from "@/lib/db";
import { contractSchedule, contractTotal } from "@/lib/contractTotal";
import { BALANCE_STAGE_ID, BALANCE_STAGE_LABEL, fromMinor, resolveSchedule } from "@/lib/paymentSchedule";
import { categoryOf } from "@/lib/projectBudget";
import { projectMoney } from "@/lib/projectMoney";
import { stagesOf } from "@/lib/projectStages/server";
import { parseAnswers } from "@/lib/projectKind";
import { buyingOf } from "@/lib/projectBuying/server";
import { subsOf } from "@/lib/projectSubs/server";
import { projectField } from "@/lib/crewField/server";
import { timelineOf } from "@/lib/projectTimeline/server";
import { finishOf } from "@/lib/projectFinish/server";
import { shareOf } from "@/lib/projectClient/server";
import { selectionsOf } from "@/lib/projectSelections/server";
import { lotOf, phasesOf } from "@/lib/projectPhases/server";
import { drawsOf } from "@/lib/projectDraws/server";
import { moneyPlanOf } from "@/lib/projectMoneyPlan/server";
import { answersWords, type BuildAnswers } from "@/lib/projectPhases/shared";
import { invoicesOf } from "@/lib/subInvoices/server";
import { plansOf, type PlanRow } from "@/lib/projectPlans/server";
import { projectSiteAddress } from "@/lib/subFinder/server";
import { toE164 } from "@/lib/phone";
import { finishFlags } from "@/lib/projectFinish/shared";
import { overviewOf, type Overview, type OverviewInput } from "@/lib/projectOverview/shared";
import { readSummary } from "@/lib/projectOverview/summary";
import { spaceOf, type SpaceId } from "@/lib/projectSpaces";
import type { PdAvailProposal, PdBudget, PdBuying, PdSubs, PdField, PdFinish, PdJob, PdLooseProposal, PdDraws, PdLot, PdMoneyPlan, PdPayments, PdPhases, PdProject, PdProposal, PdSelections, PdShare, PdStages, PdTimeline, PdWorker } from "./project-detail-data";

export type ProjectDetailProps = {
  project: PdProject;
  /** The order of the work and its tasks (2026-11-05). */
  stages: PdStages;
  /** The to-buy list and the orders (2026-11-05). */
  buying: PdBuying;
  subs: PdSubs;
  /** What the client has to choose, by the day its stage needs it (2026-11-07). */
  selections: PdSelections;
  /** A new build (part 4, 2026-11-07): its phases with the one it is on, the lot's record, the client's address for
   *  the parcel lookup, the start questions and their words. Empty / null on a remodel. */
  phases: PdPhases;
  lot: PdLot;
  lotAddress: string | null;
  build: BuildAnswers | null;
  buildWords: string | null;
  /** Who it is for and the money (part 5): the figures by phase and the advisor's list. */
  moneyPlan: PdMoneyPlan;
  /** A lender's draws on a new build (part 6). */
  draws: PdDraws;
  /** On site: problems, hours, the subs' bills (2026-11-05). */
  field: PdField;
  /** The stages across the weeks, deliveries and inspections on them (2026-11-06). */
  timeline: PdTimeline;
  /** The punch list and the seven steps to the end (2026-11-06). */
  finish: PdFinish;
  /** The client's page and the files (2026-11-06). */
  share: PdShare;
  /** The building plans (2026-11-18, lib/projectPlans): the set the whole project works from, newest first. */
  plans: PlanRow[];
  /** Where the job is (the lot's address, else the client's, else the company's) — the Subcontractors card's finder
   *  looks for subs near it (2026-11-18). */
  siteAddress: string | null;
  jobs: PdJob[];
  proposals: PdProposal[];
  availableProposals: PdAvailProposal[];
  /** The project's client's proposals that are in no project yet. */
  looseProposals: PdLooseProposal[];
  budget: PdBudget;
  /** Each sold proposal's payment schedule (2026-11-04). */
  payments: PdPayments;
  /** The company's crew, for Schedule & crew. */
  roster: PdWorker[];
  /** The Overview at the top (2026-11-09, lib/projectOverview): the status line, Do now, the next 14 days, the people,
   *  the money, the road and what happened last. */
  overview: Overview;
  /** The workspace the project lives in (lib/projectSpaces): its colour, its name, the way back. */
  space: SpaceId;
};

export async function loadProjectDetail(id: string, organizationId: string): Promise<ProjectDetailProps | null> {
  const r = await readProject(id, organizationId);
  return r ? r.props : null;
}

/** The page's read and the Overview's own input — for the Operator's "what's holding up framing?" (part 3), which asks
 *  the rules about one stage. Server-only; the input never goes to a browser. */
export async function loadProjectRules(id: string, organizationId: string): Promise<{ props: ProjectDetailProps; input: OverviewInput } | null> {
  return readProject(id, organizationId);
}

async function readProject(id: string, organizationId: string): Promise<{ props: ProjectDetailProps; input: OverviewInput } | null> {
  const project = await db.project.findUnique({
    where: { id },
    include: {
      client: { select: { id: true, name: true, address: true } },
      budgetLines: { orderBy: { position: "asc" }, select: { id: true, category: true, amount: true, label: true } },
      // The newest costs for the list on the card; the totals are summed in the database (lib/projectMoney).
      expenses: { orderBy: { spentAt: "desc" }, take: 60, select: { id: true, category: true, amount: true, vendor: true, note: true, spentAt: true } },
      // The project's own proposals (Proposal.projectId, 2026-09-18), with the
      // change orders that move each one's contract.
      proposals: {
        where: { status: { not: "ARCHIVED" } },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          title: true,
          status: true,
          total: true,
          currency: true,
          updatedAt: true,
          client: { select: { name: true } },
          changeOrders: { where: { status: { in: ["DRAFT", "SENT", "APPROVED"] } }, select: { status: true, total: true } },
          // The Payments card: the schedule as the client's portal resolves it (lib/paymentSchedule).
          installments: { orderBy: { position: "asc" } },
        },
      },
      jobs: {
        include: {
          client: { select: { name: true } },
          // What the job has spent — part of the project's spend (2026-09-18).
          expenses: { where: { status: { in: ["APPROVED", "REIMBURSED"] } }, orderBy: { createdAt: "desc" }, take: 60, select: { id: true, category: true, amount: true, note: true, vendor: true, spentAt: true, createdAt: true } },
          // The contract behind the job: original → approved changes → current.
          proposal: { select: { total: true, changeOrders: { where: { status: "APPROVED" }, select: { status: true, total: true } } } },
          // Who is on it — the project's Schedule & crew (2026-11-04).
          assignments: { orderBy: { assignedAt: "asc" }, select: { workerId: true, status: true, worker: { select: { displayName: true } } } },
        },
        orderBy: [{ startsAt: "asc" }, { createdAt: "asc" }],
      },
    },
  });

  if (!project || project.organizationId !== organizationId) return null;

  // Attach candidates: the org's live proposals that are not on this project —
  // the project's own client's first, then the rest, newest first.
  const candidates = await db.proposal.findMany({
    where: { organizationId, status: { not: "ARCHIVED" }, OR: [{ projectId: null }, { projectId: { not: project.id } }] },
    select: {
      id: true,
      title: true,
      status: true,
      total: true,
      clientId: true,
      client: { select: { name: true } },
      project: { select: { name: true } },
    },
    orderBy: { updatedAt: "desc" },
    take: 100,
  });
  const isMine = (clientId: string | null) => Boolean(project.clientId && clientId === project.clientId);
  const looseProposals = candidates
    .filter((p) => isMine(p.clientId) && !p.project)
    .map((p) => ({ id: p.id, title: p.title, total: p.total }));
  const availableProposals = [...candidates]
    .sort((a, b) => Number(isMine(b.clientId)) - Number(isMine(a.clientId)))
    .map((p) => ({
      id: p.id,
      title: p.title,
      status: p.status,
      total: p.total,
      clientName: p.client?.name ?? null,
      projectName: p.project?.name ?? null,
      blocked: null,
    }));

  // ── the Budget card ──
  const jobSpends = project.jobs.flatMap((j) =>
    // A receipt's own day and vendor (2026-11-04: it showed the day it was typed and its category as the vendor).
    j.expenses.map((e) => ({ id: e.id, source: "job" as const, jobTitle: j.title, category: categoryOf(e.category), amount: e.amount, vendor: e.vendor || e.category, note: e.note, at: (e.spentAt ?? e.createdAt).toISOString() })),
  );
  const projectSpends = project.expenses.map((e) => ({
    id: e.id,
    source: "project" as const,
    jobTitle: null,
    category: e.category,
    amount: e.amount,
    vendor: e.vendor,
    note: e.note,
    at: e.spentAt.toISOString(),
  }));
  // The money — the same read as the Projects list and Financials (lib/projectMoney): before tax, crew and stock in.
  const [moneyAll, stageRead, buying, field, timeline, finish, share, subs, selections, phases, lot, moneyPlan, draws, subInvoices, plans, siteAddress] = await Promise.all([
    projectMoney(organizationId, [project.id]),
    stagesOf(project.id),
    buyingOf(organizationId, project.id),
    projectField(organizationId, project.id),
    timelineOf(organizationId, project.id),
    finishOf(organizationId, project.id),
    shareOf(organizationId, project.id),
    subsOf(organizationId, project.id),
    selectionsOf(organizationId, project.id),
    phasesOf(project.id),
    lotOf(project.id),
    moneyPlanOf(organizationId, project.id),
    drawsOf(organizationId, project.id),
    // The subs' invoices waiting on the office, for the Overview (2026-11-09); the page does without them on a failure.
    invoicesOf(organizationId, project.id).catch(() => null),
    // The building plans; the page opens without them on a failure.
    plansOf(organizationId, project.id).catch(() => [] as PlanRow[]),
    projectSiteAddress(organizationId, project.id).catch(() => null),
  ]);
  const answers = parseAnswers(project.answersJson);
  const build = project.kind === "NEW_BUILD" ? (answers.build ?? {}) : null;
  const money = moneyAll.get(project.id)!;
  const budget: PdBudget = {
    summary: money,
    collected: money.collected,
    owed: money.owed,
    lines: project.budgetLines,
    expenses: [...projectSpends, ...jobSpends].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60),
  };

  const props: Omit<ProjectDetailProps, "overview" | "space"> = {
    budget,
    stages: { ...stageRead, draftedByAi: Boolean(project.stagesDraftedAt) },
    buying,
    subs,
    selections,
    phases,
    lot,
    lotAddress: project.client?.address?.split("\n").map((x) => x.trim()).filter(Boolean).join(", ") || null,
    build,
    buildWords: build ? answersWords(build) : null,
    moneyPlan,
    draws,
    field,
    timeline,
    finish,
    share,
    plans,
    siteAddress,
    project: {
        id: project.id,
        name: project.name,
        startsAt: project.startsAt,
        endsAt: project.endsAt,
        budget: project.budget,
        client: project.client ? { id: project.client.id, name: project.client.name } : null,
        description: project.description,
        status: project.status,
        number: project.number,
        kind: project.kind,
        occupied: answers.occupied === true,
        kindLocked: (await db.projectStage.count({ where: { projectId: project.id, status: "DONE" } })) > 0,
        forWhom: project.forWhom,
        moneyMode: project.moneyMode,
        marginPct: project.marginPct,
        feeAmount: project.feeAmount,
        salePrice: project.salePrice,
    },
    proposals: project.proposals.map((p) => {
        const approved = p.changeOrders.filter((c) => c.status === "APPROVED");
        const pending = p.changeOrders.filter((c) => c.status !== "APPROVED");
        return {
        id: p.id,
        title: p.title,
        status: p.status,
        total: p.total,
        contract: contractTotal(p.total, p.changeOrders),
        clientName: p.client?.name ?? null,
        updatedAt: p.updatedAt,
        co: {
          count: p.changeOrders.length,
          approved: approved.length,
          pending: pending.length,
          approvedTotal: approved.reduce((n, c) => n + (c.total ?? 0), 0),
          pendingTotal: pending.reduce((n, c) => n + (c.total ?? 0), 0),
        },
      };
    }),
    jobs: project.jobs.map((j) => ({
      id: j.id,
      title: j.title,
      status: j.status,
      startsAt: j.startsAt,
      endsAt: j.endsAt,
      clientName: j.client?.name ?? null,
      crew: j.assignments.map((a) => ({ workerId: a.workerId, name: a.worker.displayName, status: a.status })),
      contract: j.proposal
        ? {
            original: j.proposal.total,
            changes: Math.round((contractTotal(j.proposal.total, j.proposal.changeOrders) - j.proposal.total) * 100) / 100,
            current: contractTotal(j.proposal.total, j.proposal.changeOrders),
          }
        : null,
    })),
    availableProposals,
    looseProposals,
    payments: project.proposals
      .filter((p) => SOLD.has(p.status))
      .map((p) => {
        const sch = resolveSchedule({ ...contractSchedule(p.total, p.changeOrders), currency: p.currency, installments: p.installments });
        const row = new Map(p.installments.map((i) => [i.id, i]));
        return {
          proposalId: p.id,
          title: p.title,
          status: p.status,
          billed: fromMinor(sch.totalMinor),
          base: p.total,
          paid: fromMinor(sch.paidMinor),
          remaining: fromMinor(sch.remainingMinor),
          stages: [
            ...sch.stages.map((st) => {
              const r = row.get(st.id);
              return {
                id: st.id,
                label: st.label,
                amount: fromMinor(st.amountMinor),
                status: st.status,
                payable: st.payable,
                synthetic: st.synthetic,
                paidAt: r?.paidAt ? r.paidAt.toISOString() : null,
                invoiceSentAt: r?.invoiceSentAt ? r.invoiceSentAt.toISOString() : null,
                remindedAt: r?.remindedAt ? r.remindedAt.toISOString() : null,
              };
            }),
            // What the stages leave unscheduled is the "Balance" — not a stage the resolver returns, the row every
            // schedule view draws for it; payable once nothing ahead of it is.
            ...(sch.hasBalanceRow
              ? [
                  {
                    id: BALANCE_STAGE_ID,
                    label: BALANCE_STAGE_LABEL,
                    amount: fromMinor(sch.balanceMinor),
                    status: "UNPAID" as const,
                    payable: sch.nextPayableId === null,
                    synthetic: true,
                    paidAt: null,
                    invoiceSentAt: null,
                    remindedAt: null,
                  },
                ]
              : []),
          ],
        };
      }),
    roster: (
      await db.workerProfile.findMany({
        where: { organizationId, inviteStatus: { not: "DECLINED" } },
        orderBy: { displayName: "asc" },
        select: { id: true, displayName: true, specialties: true },
      })
    ).map((w) => ({ id: w.id, name: w.displayName, trade: firstTrade(w.specialties) })),
  };
  const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
  // The subs' texts back to the company's number (2026-11-18): the panel's "what the subs did" shows them.
  const subPhones = new Map<string, string>();
  for (const q of subs.quotes) {
    const e = toE164(q.contractorPhone ?? "");
    if (e && !subPhones.has(e)) subPhones.set(e, q.contractorId);
  }
  const subReplies = subPhones.size
    ? (
        await db.smsMessage
          .findMany({ where: { organizationId, direction: "IN", from: { in: [...subPhones.keys()] }, createdAt: { gte: new Date(Date.now() - 60 * 86_400_000) } }, orderBy: { createdAt: "desc" }, take: 30, select: { from: true, body: true, createdAt: true } })
          .catch(() => [])
      ).map((m) => ({ contractorId: subPhones.get(m.from ?? "") ?? "", at: m.createdAt.toISOString(), text: m.body }))
        .filter((m) => m.contractorId)
    : [];
  const input: OverviewInput = {
    today: timeline.today,
    project: { id: project.id, kind: project.kind, status: project.status, endsAt: iso(project.endsAt), clientName: project.client?.name ?? null, clientPhone: null, clientEmail: null, budget: project.budget },
    stages: stageRead.stages,
    done: stageRead.done,
    phases,
    field,
    timeline,
    buying,
    selections,
    subs,
    subReplies,
    invoices: subInvoices,
    money: moneyPlan,
    payments: props.payments,
    draws,
    share,
    finish: finishFlags(finish),
    jobs: props.jobs.map((j) => ({ title: j.title, status: j.status, startsAt: j.startsAt ? j.startsAt.toISOString() : null, endsAt: j.endsAt ? j.endsAt.toISOString() : null, crew: (j.crew ?? []).map((c) => ({ name: c.name, status: c.status })) })),
    collected: money.collected,
    owed: money.owed,
    subsHref: `/dashboard/projects/${project.id}/subs`,
  };
  const overview = overviewOf(input);
  // The sentence at its top (part 3): today's, when it still stands on today's facts; the page writes a new one after
  // it is sent when not (summaryFresh false — lib/projectOverview/summary).
  const summary = await readSummary(project.id, timeline.today, project.name, overview).catch(() => null);
  const withSummary: Overview = summary ? { ...overview, summary: summary.text, summaryBy: summary.by, summaryFresh: summary.fresh } : overview;
  return { props: { ...props, overview: withSummary, space: spaceOf(project.kind, project.answersJson) }, input };
}

const SOLD = new Set(["ACCEPTED", "COMPLETED", "PAID"]);

/** A worker's first specialty (a JSON list in WorkerProfile.specialties), for the crew picker. */
function firstTrade(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) && typeof v[0] === "string" && v[0].trim() ? v[0].trim() : null;
  } catch {
    return null;
  }
}

/** THE PROJECT TOOLS ON THE FREE PLAN (owner, 2026-11-09; lib/customPlan PAID_FEATURES "project-tools"): the page
 *  opens with its jobs, proposals, payments and budget, and the tools' reads are left out of what reaches the
 *  browser — the content draws the plan's card in their place (toolsLocked). */
const TOOL_PROPS = ["overview", "stages", "buying", "subs", "selections", "phases", "lot", "moneyPlan", "field", "timeline", "finish", "share", "plans", "siteAddress"] as const;
export function withoutProjectTools(props: ProjectDetailProps): ProjectDetailProps {
  const out: Record<string, unknown> = { ...props, draws: null };
  for (const k of TOOL_PROPS) delete out[k];
  return out as ProjectDetailProps;
}
