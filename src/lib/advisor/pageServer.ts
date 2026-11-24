import "server-only";
// BUSINESS ADVISOR · READING THE PAGE THE FLOATING BUTTON WAS OPENED ON (2026-11-24, stage 12 part 2). One record, by
// its id, INSIDE the asking person's company — the caller has already asked the Advisor's lock and the role — and
// only its status, dates and money: no client, address, title or typed text is selected at all. Counted the way the
// Advisor's numbers count (./numbersServer): receipts with a counted status, crew pay that was paid, payments
// received less what was refunded. Null when the record is not this company's or is gone (FLOAT-08: never a guess).

import { db } from "@/lib/db";
import { EXPENSE_COUNTED } from "@/lib/expenseTotals";
import { money } from "./numbers";
import { jobFacts, proposalFacts, type JobRaw, type PageRef, type ProposalRaw } from "./page";
import type { SnapFact } from "./snapshot";

const RECEIVED = ["PAID", "PARTIAL", "PARTIALLY_REFUNDED", "REFUNDED"];
const sum = (xs: number[]) => xs.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
const iso = (d: Date | null) => (d ? d.toISOString() : null);

async function readJob(org: string, id: string, now: Date): Promise<JobRaw | null> {
  const job = await db.job.findFirst({ where: { id, organizationId: org }, select: { status: true, startsAt: true, endsAt: true, proposalId: true } });
  if (!job) return null;
  const [proposal, changes, receipts, crewPay, invoices] = await Promise.all([
    job.proposalId ? db.proposal.findFirst({ where: { id: job.proposalId, organizationId: org }, select: { total: true, status: true } }) : Promise.resolve(null),
    db.changeOrder.findMany({ where: { organizationId: org, OR: [{ jobId: id }, ...(job.proposalId ? [{ proposalId: job.proposalId }] : [])] }, select: { status: true, amount: true, total: true } }),
    db.jobExpense.findMany({ where: { jobId: id }, select: { category: true, amount: true, status: true } }),
    db.jobAssignment.findMany({ where: { jobId: id, paidAt: { not: null }, pay: { gt: 0 } }, select: { pay: true } }),
    job.proposalId ? db.invoice.findMany({ where: { organizationId: org, proposalId: job.proposalId, status: { notIn: ["VOID", "CANCELED", "CANCELLED"] } }, select: { amount: true, billedAmount: true, status: true, dueDate: true, payments: { where: { status: { in: RECEIVED } }, select: { amount: true, refundedAmount: true } } } }) : Promise.resolve(null),
  ]);
  const counted = receipts.filter((r) => (EXPENSE_COUNTED as readonly string[]).includes(r.status));
  const byKind = new Map<string, number>();
  for (const r of counted) byKind.set(r.category, (byKind.get(r.category) ?? 0) + r.amount);
  const pay = sum(crewPay.map((c) => c.pay));
  if (pay > 0) byKind.set("Crew pay", (byKind.get("Crew pay") ?? 0) + pay);
  const approved = changes.filter((c) => c.status === "APPROVED");
  const waiting = changes.filter((c) => c.status === "SENT");
  let billed: JobRaw["billed"] = null;
  if (invoices) {
    const rows = invoices.map((i) => {
      const asked = i.billedAmount ?? i.amount;
      const got = sum(i.payments.map((p) => p.amount - Math.min(p.refundedAmount ?? 0, p.amount)));
      return { asked, got, late: i.status !== "PAID" && i.dueDate !== null && i.dueDate < now ? Math.max(0, asked - got) : 0 };
    });
    const invoiced = sum(rows.map((r) => r.asked));
    const collected = sum(rows.map((r) => r.got));
    billed = { invoiced, invoices: rows.length, collected, owed: Math.max(0, invoiced - collected), late: sum(rows.map((r) => r.late)) };
  }
  return {
    status: job.status,
    startsAt: iso(job.startsAt),
    endsAt: iso(job.endsAt),
    price: proposal ? { total: proposal.total, status: proposal.status } : null,
    changes: { approved: approved.length, approvedTotal: sum(approved.map((c) => c.total ?? c.amount)), waiting: waiting.length, waitingTotal: sum(waiting.map((c) => c.total ?? c.amount)) },
    costs: { total: sum([...byKind.values()]), n: counted.length + crewPay.length, byKind: [...byKind.entries()].map(([kind, amount]) => ({ kind, amount })), pending: receipts.filter((r) => r.status === "SUBMITTED").length },
    billed,
  };
}

async function readProposal(org: string, id: string): Promise<ProposalRaw | null> {
  const p = await db.proposal.findFirst({
    where: { id, organizationId: org },
    select: { status: true, total: true, subtotal: true, taxTotal: true, discountTotal: true, sentAt: true, viewedAt: true, viewCount: true, acceptedAt: true, declinedAt: true, validUntil: true, materialMarkupPct: true, laborMarkupPct: true, overheadPct: true, _count: { select: { lineItems: true } } },
  });
  if (!p) return null;
  return {
    status: p.status,
    total: p.total,
    subtotal: p.subtotal,
    taxTotal: p.taxTotal,
    discountTotal: p.discountTotal,
    sentAt: iso(p.sentAt),
    viewedAt: iso(p.viewedAt),
    viewCount: p.viewCount,
    acceptedAt: iso(p.acceptedAt),
    declinedAt: iso(p.declinedAt),
    validUntil: iso(p.validUntil),
    markups: { materials: p.materialMarkupPct, labor: p.laborMarkupPct, overhead: p.overheadPct },
    items: p._count.lineItems,
  };
}

/** The facts of the page the question was asked from, or null when it cannot be read for this company. */
export async function readPageFacts(org: string, page: PageRef, now = new Date()): Promise<SnapFact[] | null> {
  if (page.kind === "job") {
    const raw = await readJob(org, page.id, now);
    return raw ? jobFacts(raw, money, now) : null;
  }
  const raw = await readProposal(org, page.id);
  return raw ? proposalFacts(raw, money, now) : null;
}
