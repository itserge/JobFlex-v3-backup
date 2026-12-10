"use server";
// THE HVAC JOB FILE'S OWN TWO ACTIONS (2026-12-10; the HVAC workspace, part 2). Everything else on the job file
// calls the actions the Proposals page already uses; these two are the ones no page had in one press:
//
//   setHvacInstallDay    — put a sold job on the calendar for a day, or move it. It is the Operator's own path
//                          (lib/jobFromProposal + lib/jobs/scheduleCore): the job is made when there is none, and
//                          the day's window is 9:00–14:00 on the COMPANY's clock, as the calendar's tray books it.
//                          A job that already has its hour keeps it: only the day moves.
//   ensureHvacJob        — the job a photo hangs on (lib/jobMedia): the proposal's own job, made with no day when
//                          there is none yet. The photos themselves go through the uploader every job page uses.
//   closeOutHvacInstall  — the installation's closeout (lib/hvac/closeout): the new unit goes on the customer's
//                          file with its serial, install day and warranty, the unit it replaced stays as history
//                          and is marked taken out, the closeout is kept on the job, and the work is marked done.
//                          It is written once: closing out a job that is closed out is refused, so a double press
//                          or a retry can never put two units on the file.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireManager } from "@/lib/orgContext";
import { requirePage } from "@/lib/customPageAccess";
import { enforcePlanLimit } from "@/lib/limitsEngine";
import { PLAN_LIMIT_MESSAGE } from "@/lib/planLimits";
import { logActivity, TRAIL_KINDS } from "@/lib/activityLog";
import { companyDayWindow, wallInstant, wallParts } from "@/lib/companyClock";
import { createJobFromProposalInternal } from "@/lib/jobFromProposal";
import { scheduleJobAs } from "@/lib/jobs/scheduleCore";
import { equipmentLabel } from "@/lib/equipment";
import { closeoutProblems, isInstallJob, parseCloseout, proposedUnit, swapNote, type Closeout } from "@/lib/hvac/closeout";
import { unitLine } from "@/lib/hvac/jobFile";
import { updateProposalStatus } from "@/actions/proposals";

type Fail = { ok: false; error: string };
const SOLD = ["ACCEPTED", "COMPLETED", "PAID"];
const pad = (n: number) => String(n).padStart(2, "0");

async function tzOf(organizationId: string): Promise<string> {
  return (await db.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } }))?.timezone?.trim() || "America/New_York";
}
/** The company's own day, YYYY-MM-DD. */
function dayIn(tz: string, at = new Date()): string {
  const p = wallParts(at, tz);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}
const dayAt = (day: string) => new Date(`${day}T12:00:00.000Z`);

/** The job's sold proposal, or why there is none to act on. */
async function soldProposal(organizationId: string, estimateId: string) {
  const est = await db.hvacEstimate.findFirst({ where: { id: estimateId, organizationId }, select: { id: true, proposalId: true, jobKind: true, closeoutJson: true, engineJson: true } });
  if (!est) return { ok: false as const, error: "This job could not be found." };
  if (!est.proposalId) return { ok: false as const, error: "This job has no proposal yet." };
  const proposal = await db.proposal.findFirst({ where: { id: est.proposalId, organizationId }, select: { id: true, title: true, status: true, canceledAt: true, clientId: true } });
  if (!proposal) return { ok: false as const, error: "This job's proposal could not be found." };
  if (proposal.canceledAt || !SOLD.includes(proposal.status)) return { ok: false as const, error: "The customer has not said yes to this job yet." };
  return { ok: true as const, est, proposal };
}

const WORK_JOB = { id: true, startsAt: true, endsAt: true, events: { select: { id: true }, take: 1 } } as const;
/**
 * The proposal's own job — its WORK job, never a come-back — made with no day when there is none. A job made here
 * counts toward the plan like one made on the Jobs page (actions/jobs createJobFromProposal); the plan's refusal
 * is thrown as it comes. Made for work that is already done, it is a finished job: it must not sit in the
 * calendar's "Unscheduled" tray asking for a day.
 */
async function workJob(organizationId: string, proposal: { id: string; status: string }, actorId: string) {
  const has = await db.job.findFirst({ where: { organizationId, proposalId: proposal.id, kind: { not: "REPAIR" } }, orderBy: { createdAt: "asc" }, select: WORK_JOB });
  if (has) return has;
  await enforcePlanLimit(organizationId, "jobs", 1, { actorId });
  const made = await createJobFromProposalInternal(proposal.id);
  if (made.created && (proposal.status === "COMPLETED" || proposal.status === "PAID")) await db.job.update({ where: { id: made.id }, data: { status: "COMPLETED" } });
  return { id: made.id, startsAt: null, endsAt: null, events: [] as Array<{ id: string }> };
}

const daySchema = z.object({ estimateId: z.string().min(10).max(40), day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });

/**
 * Put the job on the calendar for that day (9:00–14:00, the company's clock), or move it there. `at` is the
 * instant it now starts, for the screen to say the hour.
 */
export async function setHvacInstallDay(raw: unknown): Promise<{ ok: true; moved: boolean; day: string; at: string } | Fail> {
  const { organizationId, user } = await requireManager();
  await requirePage(organizationId, "hvac-estimator");
  const parsed = daySchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Pick a day." };
  const got = await soldProposal(organizationId, parsed.data.estimateId);
  if (!got.ok) return { ok: false, error: got.error };
  if (got.proposal.status === "COMPLETED" || got.proposal.status === "PAID") return { ok: false, error: "The work on this job is already marked done." };
  const tz = await tzOf(organizationId);
  const slot = companyDayWindow(parsed.data.day, tz);
  if (!slot) return { ok: false, error: "That is not a real day." };
  if (slot.day < dayIn(tz)) return { ok: false, error: "That day has passed. Pick today or a later day." };
  try {
    // The calendar entry's own limit is the scheduler's to check.
    const has = await workJob(organizationId, got.proposal, user.id);
    const jobId = has.id;
    // A job already on the calendar has its hour — set here, or changed on the Calendar since. Moving the day
    // keeps that hour and that length; only a job with no calendar entry yet gets the 9:00–14:00 window.
    let startsAt = slot.startsAt, endsAt = slot.endsAt;
    if (has.startsAt && has.events.length) {
      const was = wallParts(has.startsAt, tz);
      const [y, m, d] = slot.day.split("-").map(Number);
      startsAt = wallInstant(y, m, d, was.h, was.min, tz);
      const length = has.endsAt && has.endsAt.getTime() > has.startsAt.getTime() ? has.endsAt.getTime() - has.startsAt.getTime() : slot.endsAt.getTime() - slot.startsAt.getTime();
      endsAt = new Date(startsAt.getTime() + length);
    }
    const r = await scheduleJobAs({ organizationId, userId: user.id }, { jobId, startsAt, endsAt, from: { note: "Scheduled from the HVAC job file.", via: "hvac-job-file" } });
    revalidatePath(`/dashboard/hvac-estimator/job/${parsed.data.estimateId}`);
    return { ok: true, moved: r.moved, day: slot.day, at: startsAt.toISOString() };
  } catch (err) {
    const why = err instanceof Error ? err.message : "";
    if (why === PLAN_LIMIT_MESSAGE) return { ok: false, error: "Your plan's limit for jobs or calendar entries is reached, so the day was not set. A bigger plan lifts it." };
    return { ok: false, error: why && why !== "Not found" && why.length < 200 ? why : "The day could not be set. Nothing was changed." };
  }
}

/** The job a photo hangs on: the proposal's own job, made with no day when there is none yet. */
export async function ensureHvacJob(raw: unknown): Promise<{ ok: true; jobId: string } | Fail> {
  const { organizationId, user } = await requireManager();
  await requirePage(organizationId, "hvac-estimator");
  const parsed = z.object({ estimateId: z.string().min(10).max(40) }).safeParse(raw);
  if (!parsed.success) return { ok: false, error: "This job could not be found." };
  const got = await soldProposal(organizationId, parsed.data.estimateId);
  if (!got.ok) return { ok: false, error: got.error };
  try {
    const job = await workJob(organizationId, got.proposal, user.id);
    revalidatePath(`/dashboard/hvac-estimator/job/${parsed.data.estimateId}`);
    return { ok: true, jobId: job.id };
  } catch (err) {
    if (err instanceof Error && err.message === PLAN_LIMIT_MESSAGE) return { ok: false, error: "Your plan's limit for jobs is reached, so a photo cannot be added to this job yet. A bigger plan lifts it." };
    return { ok: false, error: "The job could not be opened for photos. Nothing was changed." };
  }
}

const optDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal(""));
const closeoutSchema = z.object({
  estimateId: z.string().min(10).max(40),
  kind: z.string().min(1).max(40),
  brand: z.string().trim().max(60),
  model: z.string().trim().max(60),
  serial: z.string().trim().max(60),
  indoorSerial: z.string().trim().max(60).optional().nullable(),
  tons: z.number().optional().nullable(),
  refrigerant: z.string().trim().max(20).optional().nullable(),
  installedOn: z.string().max(10),
  warrantyPartsUntil: optDay,
  warrantyLaborUntil: optDay,
  replacedUnitId: z.string().max(40).optional().nullable(),
  checks: z.array(z.string().max(20)).max(8),
  staticInWc: z.number().optional().nullable(),
  tempSplitF: z.number().optional().nullable(),
  yearMade: z.number().int().optional().nullable(),
  note: z.string().trim().max(600).optional().nullable(),
});

/** Close out the installation: the new unit on the customer's file, the old one kept as history, the work done. */
export async function closeOutHvacInstall(raw: unknown): Promise<{ ok: true; unitId: string | null; workDone: boolean } | Fail> {
  const { organizationId, user } = await requireManager();
  await requirePage(organizationId, "hvac-estimator");
  const parsed = closeoutSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Something in the closeout is out of range — check what you typed." };
  const d = parsed.data;
  const got = await soldProposal(organizationId, d.estimateId);
  if (!got.ok) return { ok: false, error: got.error };
  const { est, proposal } = got;
  if (!isInstallJob(est.jobKind)) return { ok: false, error: "This kind of job has no closeout — mark the work done instead." };
  if (parseCloseout(est.closeoutJson)) return { ok: false, error: "This installation is already closed out." };

  const tz = await tzOf(organizationId);
  const input = {
    kind: d.kind, brand: d.brand, model: d.model, serial: d.serial, indoorSerial: d.indoorSerial?.trim() || null,
    tons: d.tons ?? null, refrigerant: d.refrigerant?.trim() || null, installedOn: d.installedOn,
    warrantyPartsUntil: d.warrantyPartsUntil || null, warrantyLaborUntil: d.warrantyLaborUntil || null,
    replacedUnitId: d.replacedUnitId || null, checks: [...new Set(d.checks)], staticInWc: d.staticInWc ?? null, tempSplitF: d.tempSplitF ?? null, yearMade: d.yearMade ?? null, note: d.note || null,
  };
  const problems = closeoutProblems(input, dayIn(tz));
  if (problems.length) return { ok: false, error: problems.join(" ") };

  // The unit taken out must be this customer's, and still in service.
  const old = input.replacedUnitId
    ? await db.clientEquipment.findFirst({ where: { id: input.replacedUnitId, organizationId, clientId: proposal.clientId ?? "-", removedAt: null } })
    : null;
  if (input.replacedUnitId && !old) return { ok: false, error: "The unit it replaced is not on this customer's file any more — pick again." };

  const me = await db.user.findUnique({ where: { id: user.id }, select: { name: true, email: true } });
  const proposed = proposedUnit((() => { try { return JSON.parse(est.engineJson || "null") as unknown; } catch { return null; } })(), est.jobKind);
  const installedAt = dayAt(input.installedOn);
  let unitId: string | null = null;
  try {
    unitId = await db.$transaction(async (tx) => {
      // Written once: a second press finds the closeout already there and stops before a second unit is made.
      const fresh = await tx.hvacEstimate.findFirst({ where: { id: est.id, organizationId }, select: { closeoutJson: true } });
      if (parseCloseout(fresh?.closeoutJson)) throw new Error("ALREADY");
      let newId: string | null = null;
      if (proposal.clientId) {
        const unit = await tx.clientEquipment.create({
          data: {
            organizationId, clientId: proposal.clientId, kind: input.kind, label: "Installed by us",
            brand: input.brand || null, model: input.model || null, serial: input.serial, tons: input.tons, refrigerant: input.refrigerant,
            // The year it was MADE only when the plate gave it (read off a photo, or typed); never the install year.
            yearMade: input.yearMade ?? null, installedAt,
            warrantyPartsUntil: input.warrantyPartsUntil ? dayAt(input.warrantyPartsUntil) : null,
            warrantyLaborUntil: input.warrantyLaborUntil ? dayAt(input.warrantyLaborUntil) : null,
            notes: [input.indoorSerial ? `Indoor unit serial ${input.indoorSerial}.` : null, input.note].filter(Boolean).join(" ") || null,
            source: "install",
          },
          select: { id: true },
        });
        newId = unit.id;
        if (old) await tx.clientEquipment.update({ where: { id: old.id }, data: { removedAt: installedAt, replacedById: unit.id } });
      }
      const closeout: Closeout = {
        ...input,
        closedAt: new Date().toISOString(),
        closedBy: me?.name?.trim() || me?.email || null,
        unitId: newId,
        replaced: old ? unitLine(old, equipmentLabel) : null,
        proposed: proposed ? [proposed.brand, proposed.model].filter(Boolean).join(" ") : null,
        swapped: !!swapNote(proposed, input),
      };
      await tx.hvacEstimate.update({ where: { id: est.id }, data: { closeoutJson: JSON.stringify(closeout) } });
      return newId;
    });
  } catch (err) {
    if (err instanceof Error && err.message === "ALREADY") return { ok: false, error: "This installation is already closed out." };
    return { ok: false, error: "The closeout could not be saved. Nothing was changed — try again." };
  }

  await logActivity({
    organizationId,
    actorId: user.id,
    kind: TRAIL_KINDS.JOB,
    proposalId: proposal.id,
    summary: `Installation closed out: ${[input.brand, input.model].filter(Boolean).join(" ")}, serial ${input.serial}${old ? ` — replaced ${unitLine(old, equipmentLabel)}` : ""}`,
    meta: { estimateId: est.id, unitId: unitId ?? undefined, replacedUnitId: old?.id },
  }).catch(() => undefined);

  // The work is done: the same move "The work is done" makes (the review link, the follow-ups), once.
  let workDone = proposal.status !== "ACCEPTED";
  if (proposal.status === "ACCEPTED") {
    try {
      workDone = (await updateProposalStatus(proposal.id, "COMPLETED")).ok;
    } catch {
      workDone = false;
    }
  }
  revalidatePath(`/dashboard/hvac-estimator/job/${est.id}`);
  return { ok: true, unitId, workDone };
}
