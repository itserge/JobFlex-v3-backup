import "server-only";
// BUSINESS ADVISOR · THE NUMBERS, READ FROM THE COMPANY'S RECORDS (2026-11-23, stage 4; the meanings are ./numbers).
// One function: it reads the company's own proposals, change orders, invoices, payments, leads, receipts, crew pay
// and project expenses for a period — every query by the company's id — adds them up to the cent, and hands the raw
// counts to the pure dictionary. It writes nothing. The caller has already asked ./access canUseAdvisor.
//
// The record rules are JobFlex's own, so a number here can be traced on its page:
//   · accepted proposal   — Proposal.acceptedAt in the period; price before tax = total − taxTotal
//   · approved change     — ChangeOrder status APPROVED, approvedAt in the period; `amount` is before tax
//   · invoice             — Invoice.createdAt in the period; asked = billedAmount, else amount
//   · open invoice        — Invoice status PENDING (the Financials page's "pending")
//   · payment received    — Payment status PAID / PARTIAL / PARTIALLY_REFUNDED / REFUNDED with paidAt in the period,
//                           live mode only; what was refunded out of it is taken off in ./numbers
//   · counted receipt     — JobExpense APPROVED or REIMBURSED (lib/expenseTotals), dated by spentAt, else createdAt
//   · crew pay            — JobAssignment.pay handed over (paidAt) in the period
import { db } from "@/lib/db";
import { EXPENSE_COUNTED } from "@/lib/expenseTotals";
import type { NumbersRaw, WindowDays } from "./numbers";

const DAY = 86_400_000;
const SENT = ["SENT", "VIEWED", "ACCEPTED", "DECLINED", "PAID"];
const RECEIVED = ["PAID", "PARTIAL", "PARTIALLY_REFUNDED", "REFUNDED"];
const COUNTED = [...EXPENSE_COUNTED];
const sum = (rows: number[]) => Math.round(rows.reduce((s, n) => s + (Number.isFinite(n) ? n : 0), 0) * 100) / 100;

/**
 * Stage 17 part 2: one span of days, for following the Growth roadmap — the jobs started (Job.startsAt) and the money
 * sold, invoiced and collected, by the same rules as readNumbers below. Reads only, every query by the company's id.
 */
export async function readSpan(org: string, from: Date, to: Date): Promise<{ jobs: number; sold: number; invoiced: number; collected: number }> {
  const by = { organizationId: org };
  const span = { gte: from, lte: to };
  const [jobs, accepted, invoices, payments] = await Promise.all([
    db.job.count({ where: { ...by, startsAt: span } }),
    db.proposal.findMany({ where: { ...by, acceptedAt: span }, select: { total: true, taxTotal: true } }),
    db.invoice.findMany({ where: { ...by, createdAt: span }, select: { amount: true, billedAmount: true } }),
    db.payment.findMany({ where: { ...by, status: { in: RECEIVED }, livemode: true, paidAt: span }, select: { amount: true, refundedAmount: true } }),
  ]);
  return {
    jobs,
    sold: sum(accepted.map((p) => p.total - p.taxTotal)),
    invoiced: sum(invoices.map((i) => i.billedAmount ?? i.amount)),
    collected: sum(payments.map((p) => p.amount - Math.min(p.refundedAmount, p.amount))),
  };
}

export async function readNumbers(org: string, windowDays: WindowDays, now = new Date()): Promise<NumbersRaw> {
  const from = new Date(now.getTime() - windowDays * DAY);
  const by = { organizationId: org };
  const span = { gte: from, lte: now };
  // A receipt belongs to the company by its own id or by its job's; it is dated when the money was spent.
  const ofOrg = { OR: [{ organizationId: org }, { job: { organizationId: org } }] };
  const spent = { OR: [{ spentAt: span }, { spentAt: null, createdAt: span }] };

  const [everSent, everInvoices, everPayments, everLeads, everReceipts, everCrewPay, everProject, accepted, changes, invoices, payments, open, declined, stillOpen, leads, receipts, onReview, crewPay, project, jobs] = await Promise.all([
    db.proposal.count({ where: { ...by, OR: [{ sentAt: { not: null } }, { status: { in: SENT } }] } }),
    db.invoice.count({ where: by }),
    db.payment.count({ where: { ...by, status: { in: RECEIVED }, livemode: true } }),
    db.lead.count({ where: by }),
    db.jobExpense.count({ where: { status: { in: COUNTED }, AND: [ofOrg] } }),
    db.jobAssignment.count({ where: { job: by, pay: { gt: 0 } } }),
    db.projectExpense.count({ where: { project: by } }),
    db.proposal.findMany({ where: { ...by, acceptedAt: span }, select: { total: true, taxTotal: true } }),
    db.changeOrder.findMany({ where: { ...by, status: "APPROVED", approvedAt: span }, select: { amount: true } }),
    db.invoice.findMany({ where: { ...by, createdAt: span }, select: { amount: true, billedAmount: true } }),
    db.payment.findMany({ where: { ...by, status: { in: RECEIVED }, livemode: true, paidAt: span }, select: { amount: true, refundedAmount: true } }),
    db.invoice.findMany({ where: { ...by, status: "PENDING" }, select: { amount: true, dueDate: true } }),
    db.proposal.count({ where: { ...by, declinedAt: span, acceptedAt: null } }),
    db.proposal.count({ where: { ...by, status: { in: ["SENT", "VIEWED"] }, acceptedAt: null, declinedAt: null } }),
    db.lead.findMany({ where: { ...by, createdAt: span }, select: { createdAt: true, contactedAt: true } }),
    db.jobExpense.findMany({ where: { status: { in: COUNTED }, AND: [ofOrg, spent] }, select: { amount: true, jobId: true } }),
    db.jobExpense.findMany({ where: { status: "SUBMITTED", AND: [ofOrg, spent] }, select: { amount: true } }),
    db.jobAssignment.findMany({ where: { job: by, paidAt: span, pay: { gt: 0 } }, select: { pay: true, jobId: true } }),
    db.projectExpense.findMany({ where: { project: by, spentAt: span }, select: { amount: true } }),
    db.job.findMany({ where: { ...by, startsAt: span }, select: { id: true } }),
  ]);

  const replied = leads.filter((l) => l.contactedAt && l.contactedAt.getTime() >= l.createdAt.getTime());
  // A job "has a cost" when a counted receipt or a crew payment is on it — whenever that cost is dated.
  const started = jobs.map((j) => j.id);
  const [withReceipt, withPay] = started.length
    ? await Promise.all([
        db.jobExpense.findMany({ where: { status: { in: COUNTED }, jobId: { in: started }, AND: [ofOrg] }, select: { jobId: true }, distinct: ["jobId"] }),
        db.jobAssignment.findMany({ where: { job: by, jobId: { in: started }, pay: { gt: 0 } }, select: { jobId: true }, distinct: ["jobId"] }),
      ])
    : [[], []];
  const costed = new Set<string>([...withReceipt.map((r) => r.jobId).filter((id): id is string => !!id), ...withPay.map((r) => r.jobId)]);

  return {
    asOf: now.toISOString(),
    windowDays,
    ever: { proposalsSent: everSent, invoices: everInvoices, payments: everPayments, leads: everLeads, costs: everReceipts + everCrewPay + everProject },
    accepted: { n: accepted.length, beforeTax: sum(accepted.map((p) => p.total - p.taxTotal)), tax: sum(accepted.map((p) => p.taxTotal)) },
    changeOrders: { n: changes.length, beforeTax: sum(changes.map((c) => c.amount)) },
    invoiced: { n: invoices.length, asked: sum(invoices.map((i) => i.billedAmount ?? i.amount)) },
    collected: { n: payments.length, gross: sum(payments.map((p) => p.amount)), refunded: sum(payments.map((p) => Math.min(p.refundedAmount, p.amount))) },
    openInvoices: open.map((i) => ({ amount: i.amount, dueDate: i.dueDate ? i.dueDate.toISOString() : null })),
    decided: { accepted: accepted.length, declined },
    stillOpen,
    replies: { leads: leads.length, minutes: replied.map((l) => (l.contactedAt!.getTime() - l.createdAt.getTime()) / 60_000), waiting: leads.length - replied.length },
    costs: { receipts: sum(receipts.map((r) => r.amount)), crewPay: sum(crewPay.map((c) => c.pay)), project: sum(project.map((p) => p.amount)), onReview: sum(onReview.map((r) => r.amount)), jobsStarted: started.length, jobsWithCost: costed.size },
  };
}
