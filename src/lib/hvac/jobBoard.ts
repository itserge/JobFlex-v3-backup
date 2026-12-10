// MY HVAC JOBS — one row per HVAC job, read from the records the work already leaves (2026-12-10; the HVAC
// workspace, part 1): the saved estimate, the proposal made from it, the job on the calendar and the money
// collected. Nothing new is stored. The step a job is at is worked out here, in one place, so the home's list and
// its three counters cannot disagree. Pure — no database, no clock.

import { jobDef, JOBS, type JobKind } from "./jobs";

/** A customer the home's picker can start a job for. */
export type HomeClient = { id: string; name: string; place: string | null };

/** Where a job stands, in the order the work goes. */
export type JobStep = "estimate" | "proposal" | "sent" | "sold" | "scheduled" | "done" | "paid" | "lost";

export type BoardSource = {
  estimateId: string;
  jobKind: string | null;
  address: string;
  title: string;
  /** ISO. */
  createdAt: string;
  /** The estimate's own figure, before tax. */
  subtotal: number;
  proposal: null | {
    id: string;
    status: string;
    canceled: boolean;
    clientName: string | null;
    /** "Everett, WA". */
    place: string | null;
    /** The proposal's total with approved changes, tax in. */
    contract: number;
    collected: number;
    job: null | { status: string; startsAt: string | null };
  };
};

export type BoardRow = {
  estimateId: string;
  proposalId: string | null;
  /** The customer's name, or the estimate's title or address while there is no customer. */
  who: string;
  place: string | null;
  kind: string;
  /** The kind as the nine tiles name it ("replace-system", "service"…), for its icon and picture; null on an old estimate with none. */
  kindId: JobKind | null;
  step: JobStep;
  stepWords: string;
  amount: number;
  /** An estimate is before tax; a proposal's figure has the tax in. */
  amountNote: "before tax" | "with tax";
  /** Still to collect on sold work. */
  left: number;
  /** When the work is on the calendar (ISO instant), when it is. */
  scheduledFor: string | null;
  createdAt: string;
};

export const STEP_WORDS: Record<JobStep, string> = {
  estimate: "Estimate",
  proposal: "Proposal not sent",
  sent: "Waiting for the customer",
  sold: "Accepted · to schedule",
  scheduled: "Scheduled",
  done: "Work done · to collect",
  paid: "Paid",
  lost: "Closed, not sold",
};

const SOLD = new Set(["ACCEPTED", "COMPLETED", "PAID"]);
const LOST = new Set(["DECLINED", "EXPIRED", "ARCHIVED"]);
const cents = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100);

export function stepOf(src: BoardSource): JobStep {
  const p = src.proposal;
  if (!p) return "estimate";
  if (p.canceled || LOST.has(p.status)) return "lost";
  // Paid is the money, not a status someone set: everything on the contract is in.
  if (SOLD.has(p.status) && cents(p.contract) > 0 && cents(p.collected) >= cents(p.contract)) return "paid";
  if (p.status === "PAID") return "paid";
  if (p.status === "COMPLETED" || p.job?.status === "COMPLETED") return "done";
  if (p.status === "ACCEPTED") return p.job && p.job.status !== "CANCELED" && p.job.startsAt ? "scheduled" : "sold";
  if (p.status === "SENT" || p.status === "VIEWED") return "sent";
  return "proposal";
}

const isJobKind = (k: string | null): k is JobKind => !!k && JOBS.some((j) => j.id === k);

export function boardRow(src: BoardSource): BoardRow {
  const step = stepOf(src);
  const p = src.proposal;
  const owes = step === "sold" || step === "scheduled" || step === "done";
  return {
    estimateId: src.estimateId,
    proposalId: p?.id ?? null,
    who: p?.clientName?.trim() || src.title.trim() || src.address.trim() || "HVAC job",
    place: p?.place ?? null,
    kind: isJobKind(src.jobKind) ? jobDef(src.jobKind).title : "HVAC job",
    kindId: isJobKind(src.jobKind) ? src.jobKind : null,
    step,
    stepWords: STEP_WORDS[step],
    amount: p ? p.contract : src.subtotal,
    amountNote: p ? "with tax" : "before tax",
    left: p && owes ? Math.max(0, (cents(p.contract) - cents(p.collected)) / 100) : 0,
    scheduledFor: step === "scheduled" && p?.job?.startsAt ? p.job.startsAt : null,
    createdAt: src.createdAt,
  };
}

/** The three counters over the list: jobs still open, jobs paid, and what is still to collect. */
export function boardTotals(rows: readonly BoardRow[]): { open: number; paid: number; left: number } {
  let open = 0, paid = 0, left = 0;
  for (const r of rows) {
    if (r.step === "paid") paid++;
    else if (r.step !== "lost") open++;
    left += cents(r.left);
  }
  return { open, paid, left: left / 100 };
}
