import "server-only";
// THE STAGE AFTER A SUB IS PAID (2026-11-20 — owner: "make sure when something paid and job done, it closes the stages,
// if they match. And track the budget after the invoice paid and closed."). The database half of ./shared's stage
// rules: each stage's subs and their money, read in one pass; after a payment, the stage closes by itself when every
// sub on it is paid for the work and no task is open (markStage — its inspection gate still holds), else the panel
// offers the close. A sub's payment is booked on the stage's own budget line when the budget is written by the work
// (a kind of its own, "Site Prep"), so the Budget card and the Stages card count it there; else under Subcontractors.

import { db } from "@/lib/db";
import { categoryLabel, isBudgetCategory } from "@/lib/projectBudget";
import { stageBudgets } from "@/lib/projectStages/fromBudget";
import { markStage, stageHeldBy } from "@/lib/projectStages/server";
import { stageSubsBudget } from "@/lib/projectSubs/shared";
import { paidOf } from "@/lib/subQuotes/shared";
import { contractTotal } from "@/lib/subContracts/shared";
import { BILLED, heldOf, settledOf, stageNextOf, stageSubsSettled, type StageNext, type StageState, type StageSub } from "./shared";

const r2 = (n: number) => Math.round(n * 100) / 100;

type BudgetRow = { category: string; label: string | null; amount: number };

/** Each stage's own budget line(s), read by the same book as the Stages card (lib/projectStages/fromBudget), with the
 *  line kinds they came from; the budget's category lines only (a change order's labelled line is not one). */
function ownLines(stages: ReadonlyArray<{ id: string; name: string }>, lines: readonly BudgetRow[]) {
  const byKind = new Map<string, { amount: number; category: string }>();
  for (const l of lines) {
    if (l.label != null) continue;
    const name = categoryLabel(l.category);
    const cur = byKind.get(name);
    byKind.set(name, { amount: (cur?.amount ?? 0) + l.amount, category: cur?.category ?? l.category });
  }
  const own = stageBudgets(stages, [...byKind].map(([name, v]) => ({ name, amount: v.amount })));
  return { own, byKind };
}

/** The budget kind a sub's payment on a stage is booked under: the stage's own line when that line is a kind of its own
 *  (a budget written by the work — "Site Prep", "Framing"), its biggest when it has several; else Subcontractors (a
 *  budget split by the kind of cost keeps subs under Subcontractors, even for a stage named "Labor on site"). */
export async function subCostKind(projectId: string, stageId: string | null): Promise<string> {
  if (!stageId) return "SUBCONTRACTORS";
  const [stages, lines] = await Promise.all([
    db.projectStage.findMany({ where: { projectId }, select: { id: true, name: true } }),
    db.projectBudgetLine.findMany({ where: { projectId }, select: { category: true, label: true, amount: true } }),
  ]);
  const { own, byKind } = ownLines(stages, lines);
  const mine = own.get(stageId);
  if (!mine || !(mine.budget > 0)) return "SUBCONTRACTORS";
  const pick = mine.lines
    .map((name) => byKind.get(name))
    .filter((v): v is { amount: number; category: string } => !!v && !isBudgetCategory(v.category))
    .sort((a, b) => b.amount - a.amount)[0];
  return pick ? pick.category : "SUBCONTRACTORS";
}

/** The stages of a project that carry sub work (or the ones asked for), each with its subs' money, open tasks, the
 *  inspection holding it (read only when its subs are all paid and it is still open) and its budget. */
export async function stageStates(organizationId: string, projectId: string, only?: readonly string[]): Promise<Map<string, StageState>> {
  const [stages, lines, quotes] = await Promise.all([
    db.projectStage.findMany({ where: { projectId }, select: { id: true, name: true, status: true, weight: true, _count: { select: { tasks: { where: { doneAt: null } } } } } }),
    db.projectBudgetLine.findMany({ where: { projectId }, select: { category: true, label: true, amount: true } }),
    db.projectSubQuote.findMany({
      where: { projectId, organizationId, stageId: only ? { in: [...only] } : { not: null } },
      select: {
        stageId: true,
        status: true,
        amount: true,
        invoiceAmount: true,
        contractor: { select: { name: true } },
        contracts: { where: { status: "EXECUTED" }, take: 1, select: { amount: true, changeOrders: { select: { status: true, amount: true } } } },
        invoices: { select: { id: true, amount: true, status: true } },
        payments: { where: { status: "RECORDED" }, select: { amount: true, retainageHeld: true, retainageRelease: true, status: true, invoiceId: true } },
      },
    }),
  ]);
  const { own } = ownLines(stages, lines);
  const subsLines = lines.filter((l) => l.category === "SUBCONTRACTORS" && l.label == null);
  const subsBudget = subsLines.length ? subsLines.reduce((n, l) => n + Math.max(0, l.amount), 0) : null;
  const totalWeight = stages.reduce((n, s) => n + Math.max(0, s.weight), 0);
  const out = new Map<string, StageState>();
  for (const st of stages) {
    if (only && !only.includes(st.id)) continue;
    const mine = quotes.filter((q) => q.stageId === st.id);
    if (!mine.length) continue;
    let paid = 0;
    let held = 0;
    const subs: StageSub[] = mine.map((q) => {
      const c = q.contracts[0];
      const total = c ? contractTotal(c.amount, c.changeOrders) : Math.max(q.amount ?? 0, q.invoiceAmount ?? 0);
      const billedRows = q.invoices.filter((i) => (BILLED as readonly string[]).includes(i.status));
      const billed = r2(billedRows.reduce((n, i) => n + (i.amount ?? 0), 0));
      const settled = r2(billedRows.reduce((n, i) => n + settledOf(i.id, q.payments).settled, 0));
      const open = q.invoices.filter((i) => i.status === "RECEIVED" || i.status === "APPROVED").length;
      const cash = r2(q.payments.reduce((n, p) => n + p.amount, 0));
      paid += paidOf({ stageId: q.stageId, status: q.status, amount: q.amount, invoiceAmount: q.invoiceAmount, paidOut: cash });
      held += heldOf(q.payments);
      return { name: q.contractor.name, status: q.status, total, billed, settled, open };
    });
    const ownLine = own.get(st.id);
    const share = subsBudget != null ? stageSubsBudget(st.weight, totalWeight, subsBudget) : null;
    const budget = ownLine && ownLine.budget > 0 ? ownLine.budget : share;
    const from = ownLine && ownLine.budget > 0 ? ("stage" as const) : share != null ? ("subs" as const) : null;
    const settledAll = stageSubsSettled(subs).settled;
    const holdWords = settledAll && st.status !== "DONE" ? await stageHeldBy(st.id, st.name).catch(() => null) : null;
    out.set(st.id, { id: st.id, name: st.name, status: st.status, openTasks: st._count.tasks, held: holdWords, subs, money: { budget, from, paid: r2(paid), held: r2(held) } });
  }
  return out;
}

export type StageAfterPay = { stageId: string; projectId: string; name: string; closedNow: boolean; next: StageNext };

/** After a sub's payment (or a quote marked paid): the stage of that work, closed when every sub on it is paid for the
 *  work and no task is open; else what comes next, for the panel's note. Never throws — a payment stands either way. */
export async function afterSubPaid(organizationId: string, quoteId: string, actorId: string | null): Promise<StageAfterPay | null> {
  try {
    const q = await db.projectSubQuote.findFirst({ where: { id: quoteId, organizationId }, select: { projectId: true, stageId: true } });
    if (!q?.stageId) return null;
    const st = (await stageStates(organizationId, q.projectId, [q.stageId])).get(q.stageId);
    if (!st) return null;
    let next = stageNextOf(st);
    let closedNow = false;
    if (next.kind === "close" && st.openTasks === 0) {
      const r = await markStage(organizationId, st.id, "DONE", actorId);
      closedNow = r.changed;
      next = stageNextOf({ ...st, status: "DONE" });
    }
    return { stageId: st.id, projectId: q.projectId, name: st.name, closedNow, next };
  } catch (err) {
    console.warn(`[subInvoices] the stage after ${quoteId}'s payment could not be read: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

/** The words for the note after a payment: the stage closed, or what comes next, and its money. */
export function afterPayWords(a: StageAfterPay | null): string | null {
  if (!a) return null;
  const head = a.closedNow ? `${a.name} is closed — every sub on it is paid in full.` : a.next.kind === "none" ? "" : a.next.words;
  return [head, a.next.money].filter(Boolean).join(" ") || null;
}
