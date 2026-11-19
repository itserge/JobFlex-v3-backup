// THE COMPLIMENTARY PLAN'S OWN NUMBERS (owner, 2026-11-19 — lib/compPlan; Admin → Trials). Complimentary companies
// took no trial, so the trial statistics leave them out (./server compOnlyOrgIds); this is where they are counted:
// how many claimed the plan, how many use it, and how many went on to a paid plan — the whole point of giving it.
// Read from the marks and the rows as they stand; nothing is stored for it.
import "server-only";
import { db } from "@/lib/db";
import { isCompOnlyRow } from "./shared";
import { readCompRecords } from "./server";

export interface CompNumbers {
  /** Companies that claimed the plan (deleted accounts left out). */
  claimed: number;
  /** Of them: claimed today (UTC), and in the last seven days. */
  today: number;
  week: number;
  /** Made at least one proposal · sent at least one. */
  madeProposal: number;
  sentProposal: number;
  /** Started a paid plan at some point (a trial counts) · on a paid plan or its trial now · paying now. */
  startedPaid: number;
  onPaidNow: number;
  payingNow: number;
}

export const EMPTY_COMP_NUMBERS: CompNumbers = { claimed: 0, today: 0, week: 0, madeProposal: 0, sentProposal: 0, startedPaid: 0, onPaidNow: 0, payingNow: 0 };

/** Never throws: an unreadable database reads as nothing counted. */
export async function readCompNumbers(now: Date = new Date()): Promise<CompNumbers> {
  try {
    const marks = await readCompRecords();
    if (!marks.size) return EMPTY_COMP_NUMBERS;
    const orgs = await db.organization.findMany({
      where: { id: { in: [...marks.keys()] }, deletedAt: null },
      select: { id: true, subscription: { select: { plan: true, status: true, provider: true, externalSubId: true, externalCustomerId: true } } },
    });
    const ids = orgs.map((o) => o.id);
    const [made, sent] = await Promise.all([
      db.proposal.groupBy({ by: ["organizationId"], where: { organizationId: { in: ids } }, _count: { _all: true } }),
      db.proposal.groupBy({ by: ["organizationId"], where: { organizationId: { in: ids }, sentAt: { not: null } }, _count: { _all: true } }),
    ]);
    const dayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const weekStart = now.getTime() - 7 * 86_400_000;
    const out: CompNumbers = { ...EMPTY_COMP_NUMBERS, claimed: orgs.length, madeProposal: made.length, sentProposal: sent.length };
    for (const o of orgs) {
      const since = Date.parse(marks.get(o.id)?.since ?? "");
      if (since >= dayStart) out.today++;
      if (since >= weekStart) out.week++;
      const sub = o.subscription;
      if (!sub || isCompOnlyRow(sub)) continue;
      out.startedPaid++;
      const status = sub.status.toUpperCase();
      if (sub.provider === "STRIPE" && ["TRIALING", "ACTIVE", "PAST_DUE"].includes(status)) out.onPaidNow++;
      if (sub.provider === "STRIPE" && status === "ACTIVE") out.payingNow++;
    }
    return out;
  } catch (err) {
    console.warn("[comp-plan] numbers not read:", err);
    return EMPTY_COMP_NUMBERS;
  }
}
