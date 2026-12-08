// ROOF DIAGRAM · THE JOB — WHERE IT IS, IN WORDS (2026-11-17). The owner: "make it separately after the estimate ready
// and measured, and then you take that picture in the separate place and you say waiting for the diagram, preparing
// the diagram or something like this." The estimate is priced as before; the diagram is its own job, started once the
// roof is measured, that draws for a few minutes on the server (lib/roofTrace/job) while the card waits. This is what
// the job keeps about itself and how the card reads it. Pure — the server and the card both use it.

import type { AutoStep } from "./autoRun";

export type JobStep = { key: "loading" } | AutoStep;

export interface RoofDiagramJob {
  v: 1;
  state: "running" | "done" | "failed";
  startedAt: string;
  /** when it last said where it is */
  at: string;
  step: JobStep;
  error?: string;
}

/**
 * A job still "running" this long after it started has stopped without saying so (the server's function ends at
 * 800 s — Claude's one careful look alone can take five minutes): it is read as failed, and may be started again.
 */
export const JOB_STALE_MS = 840_000;

export interface JobStatus {
  state: "none" | "running" | "done" | "failed";
  step: JobStep | null;
  startedAt: string | null;
  /** how long it has run (running), or ran */
  seconds: number;
  error: string | null;
}

export const NO_JOB: JobStatus = { state: "none", step: null, startedAt: null, seconds: 0, error: null };

export function parseJob(text: string | null | undefined): RoofDiagramJob | null {
  if (!text) return null;
  try {
    const j = JSON.parse(text) as Partial<RoofDiagramJob>;
    if (j?.v !== 1 || (j.state !== "running" && j.state !== "done" && j.state !== "failed")) return null;
    if (typeof j.startedAt !== "string" || !j.step || typeof (j.step as { key?: unknown }).key !== "string") return null;
    return { v: 1, state: j.state, startedAt: j.startedAt, at: typeof j.at === "string" ? j.at : j.startedAt, step: j.step as JobStep, ...(typeof j.error === "string" ? { error: j.error } : {}) };
  } catch {
    return null;
  }
}

export function jobStatus(job: RoofDiagramJob | null, nowMs: number): JobStatus {
  if (!job) return NO_JOB;
  const started = Date.parse(job.startedAt);
  const ran = Number.isFinite(started) ? Math.max(0, nowMs - started) : 0;
  if (job.state === "running") {
    if (ran > JOB_STALE_MS) return { state: "failed", step: job.step, startedAt: job.startedAt, seconds: Math.round(JOB_STALE_MS / 1000), error: "The drawing stopped before it finished — it ran out of time. Start it again." };
    return { state: "running", step: job.step, startedAt: job.startedAt, seconds: Math.round(ran / 1000), error: null };
  }
  const ended = Date.parse(job.at);
  const took = Number.isFinite(ended) && Number.isFinite(started) ? Math.max(0, Math.round((ended - started) / 1000)) : 0;
  return { state: job.state, step: job.step, startedAt: job.startedAt, seconds: took, error: job.state === "failed" ? (job.error ?? "The drawing stopped on this roof.") : null };
}

/** What the card says while it waits. */
export function stepWords(step: JobStep | null): string {
  if (!step) return "Starting…";
  switch (step.key) {
    case "loading":
      return "Getting the roof's photo ready…";
    case "study":
      return "Studying the roof — stood square, the whole of it, then each quarter close up…";
    case "round":
      return step.rounds > 1 ? `Looking at the whole roof — pass ${step.round} of ${step.rounds}…` : "Looking at the whole roof…";
    case "closeups":
      return step.of ? `Zooming in, part by part — ${Math.min(step.done + 1, step.of)} of ${step.of}…` : "Zooming in, part by part…";
    case "lines":
      return step.of ? `Running each line — ${Math.min(step.done + 1, step.of)} of ${step.of}…` : "Running each line…";
    case "finishing":
      return "Putting the lines together…";
  }
}

/** How long Claude's one look usually takes, for the bar (it says nothing while it thinks). */
export const STUDY_SECONDS = 300;

/**
 * How far along, 0–1, for the bar (the steps are not equal in time; this only never goes backwards). The one long
 * step that reports nothing while it runs — Claude's look — moves with the clock (`seconds` since the job started).
 */
export function stepShare(step: JobStep | null, seconds = 0): number {
  if (!step) return 0;
  switch (step.key) {
    case "loading":
      return 0.03;
    case "study":
      return 0.06 + 0.88 * Math.min(1, Math.max(0, seconds) / STUDY_SECONDS);
    case "round":
      return 0.06 + 0.44 * ((step.round - 1) / Math.max(1, step.rounds));
    case "closeups":
      return 0.5 + 0.2 * (step.of ? step.done / step.of : 0);
    case "lines":
      return 0.7 + 0.26 * (step.of ? step.done / step.of : 0);
    case "finishing":
      return 0.97;
  }
}

/** m:ss */
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.max(0, Math.floor(seconds % 60))).padStart(2, "0")}`;
