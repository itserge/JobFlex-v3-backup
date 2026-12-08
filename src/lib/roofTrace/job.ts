import "server-only";

// ROOF DIAGRAM · THE JOB ON THE SERVER (2026-11-17). The diagram is drawn apart from the estimate (owner: "make it
// separately after the estimate ready and measured … even if it's gonna take you 5 minutes, that's okay"): the card
// asks for it once (app/api/admin/roof-diagram/start), the answer comes back at once and the drawing goes on in the
// same server function after it (`after`), saying where it is in SyncState `roofTraceJob:<id>` for the card to read
// (…/status). One job per roof at a time: a second ask while one runs is told so. The drawing itself, and where it is
// kept, is lib/roofTrace/autoServer — never over a drawing a person saved. Callers check who asks.

import { db } from "@/lib/db";
import { autoDrawRoof, ROOF_AUTO_PREFIX } from "./autoServer";
import { ROOF_TRACE_PREFIX } from "./server";
import { jobStatus, parseJob, type JobStatus, type JobStep, type RoofDiagramJob } from "./jobState";

export const ROOF_JOB_PREFIX = "roofTraceJob:";
const keyOf = (id: string) => `${ROOF_JOB_PREFIX}${id}`;

export interface DiagramState {
  status: JobStatus;
  /** an automatic drawing is on file */
  hasDraft: boolean;
  /** a drawing a person saved is on file (it is the one shown) */
  saved: boolean;
}

export async function diagramState(measurementId: string): Promise<DiagramState> {
  const keys = [keyOf(measurementId), `${ROOF_AUTO_PREFIX}${measurementId}`, `${ROOF_TRACE_PREFIX}${measurementId}`];
  const [job, others] = await Promise.all([
    db.syncState.findUnique({ where: { key: keys[0] }, select: { cursor: true } }),
    db.syncState.findMany({ where: { key: { in: [keys[1], keys[2]] } }, select: { key: true } }),
  ]);
  return { status: jobStatus(parseJob(job?.cursor), Date.now()), hasDraft: others.some((r) => r.key === keys[1]), saved: others.some((r) => r.key === keys[2]) };
}

/**
 * The job taken for this roof, unless one is running: the row is made, or — when a finished or dead job is on file —
 * swapped only if it is still the one read (two cards asking at once start one drawing).
 */
export async function claimDiagramJob(measurementId: string): Promise<{ started: boolean; job: RoofDiagramJob }> {
  const key = keyOf(measurementId);
  const now = new Date().toISOString();
  const fresh: RoofDiagramJob = { v: 1, state: "running", startedAt: now, at: now, step: { key: "loading" } };
  const cursor = JSON.stringify(fresh);
  const row = await db.syncState.findUnique({ where: { key }, select: { cursor: true } });
  const reread = async () => parseJob((await db.syncState.findUnique({ where: { key }, select: { cursor: true } }))?.cursor) ?? fresh;
  if (!row) {
    try {
      await db.syncState.create({ data: { key, cursor } });
      return { started: true, job: fresh };
    } catch {
      return { started: false, job: await reread() };
    }
  }
  const cur = parseJob(row.cursor);
  if (cur && jobStatus(cur, Date.now()).state === "running") return { started: false, job: cur };
  const swapped = await db.syncState.updateMany({ where: { key, cursor: row.cursor }, data: { cursor } });
  return swapped.count === 1 ? { started: true, job: fresh } : { started: false, job: await reread() };
}

/**
 * The drawing, start to end, the job saying where it is as it goes (one write after another, so "done" is never
 * overtaken by an earlier step; the line-by-line count is written at most every second and a half).
 */
export async function runDiagramJob(measurementId: string, job: RoofDiagramJob): Promise<void> {
  const key = keyOf(measurementId);
  let chain: Promise<unknown> = Promise.resolve();
  let lastStep = JSON.stringify(job.step), lastAt = 0;
  const write = (next: RoofDiagramJob) => {
    chain = chain.then(() => db.syncState.update({ where: { key }, data: { cursor: JSON.stringify(next) } })).catch((err) => console.error("[roof-diagram] status not written:", err));
    return chain;
  };
  const onStep = (step: JobStep) => {
    const s = JSON.stringify(step);
    if (s === lastStep) return;
    const counting = (step.key === "lines" || step.key === "closeups") && step.done > 0 && step.done < step.of;
    if (counting && Date.now() - lastAt < 1500) return;
    lastStep = s;
    lastAt = Date.now();
    void write({ ...job, at: new Date().toISOString(), step });
  };
  let end: RoofDiagramJob;
  try {
    const r = await autoDrawRoof(measurementId, undefined, onStep);
    end = r.ok ? { ...job, state: "done", at: new Date().toISOString(), step: { key: "finishing" } } : { ...job, state: "failed", at: new Date().toISOString(), step: { key: "finishing" }, error: r.reason };
  } catch (err) {
    console.error("[roof-diagram] the drawing failed:", err);
    end = { ...job, state: "failed", at: new Date().toISOString(), step: { key: "finishing" }, error: "The drawing stopped on this roof. The error is in the server log." };
  }
  await write(end);
}
