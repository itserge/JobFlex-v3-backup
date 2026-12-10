import "server-only";
// THE HVAC JOB FILE, READ FROM THE DATABASE (2026-12-10; the HVAC workspace, part 1). Everything one job's page
// shows, in one read: the saved estimate and its lines, the proposal made from it with its money, its payment
// stages and payments, the customer, the unit, and the latest activity. Nothing is written here; the page's
// buttons call the actions the Proposals page already uses.

import { db } from "@/lib/db";
import { MONEY_SELECT, moneyOf } from "@/lib/proposalRow/server";
import { contractSchedule } from "@/lib/contractTotal";
import { fromMinor, resolveSchedule } from "@/lib/paymentSchedule";
import { equipmentLabel } from "@/lib/equipment";
import { boardRow, type BoardRow } from "./jobBoard";
import { unitLine } from "./jobFile";

export type FileLine = { name: string; quantity: number; unitPrice: number; total: number };

export type JobFile = {
  row: BoardRow;
  estimate: { id: string; title: string; address: string; createdAt: string; subtotal: number; lines: FileLine[]; unit: string | null };
  proposal: null | {
    id: string;
    title: string;
    status: string;
    sentAt: string | null;
    viewedAt: string | null;
    acceptedAt: string | null;
    subtotal: number;
    discountTotal: number;
    discountLabel: string | null;
    taxRate: number;
    taxTotal: number;
    total: number;
    lines: FileLine[];
    client: null | { id: string; name: string; phone: string | null; email: string | null; address: string | null };
    stages: Array<{ id: string; label: string; status: string; amount: number; synthetic: boolean }>;
    /** The earliest stage still open: the one a payment link asks for. */
    openStageId: string | null;
    paid: number;
    remaining: number;
    payments: Array<{ id: string; amount: number; how: string; at: string }>;
  };
  activity: Array<{ at: string; who: string | null; summary: string }>;
};

const parse = <T,>(json: string | null | undefined): T | null => {
  if (!json) return null;
  try { return JSON.parse(json) as T; } catch { return null; }
};

const HOW: Record<string, string> = { CASH: "Cash", CHECK: "Check", BANK_TRANSFER: "Bank transfer", OTHER: "Other", card: "Card", us_bank_account: "Bank payment" };
const howOf = (provider: string, method: string | null): string => (method && HOW[method]) || (provider === "MANUAL" ? "Recorded by hand" : "Card");

type SavedLine = { name?: unknown; quantity?: unknown; unitPrice?: unknown };
const savedLines = (rows: unknown): FileLine[] =>
  (Array.isArray(rows) ? (rows as SavedLine[]) : []).flatMap((l) => {
    const quantity = Number(l.quantity), unitPrice = Number(l.unitPrice);
    if (typeof l.name !== "string" || !Number.isFinite(quantity) || !Number.isFinite(unitPrice)) return [];
    return [{ name: l.name, quantity, unitPrice, total: quantity * unitPrice }];
  });

/** One job's file, or null when the estimate is not this company's. Never throws on a missing table. */
export async function loadHvacJobFile(organizationId: string, estimateId: string): Promise<JobFile | null> {
  const e = await db.hvacEstimate
    .findFirst({ where: { id: estimateId, organizationId }, select: { id: true, address: true, subtotal: true, createdAt: true, draftJson: true, modelJson: true, jobKind: true, proposalId: true } })
    .catch(() => null);
  if (!e) return null;
  const draft = parse<{ title?: string; materials?: unknown; labor?: unknown }>(e.draftJson);
  const model = parse<{ existing?: { kind?: string; brand?: string; model?: string; serial?: string; tons?: number; yearMade?: number } }>(e.modelJson);
  const title = typeof draft?.title === "string" ? draft.title : "";

  const p = e.proposalId
    ? await db.proposal
        .findFirst({
          where: { id: e.proposalId, organizationId },
          select: {
            id: true, title: true, status: true, canceledAt: true, currency: true,
            sentAt: true, viewedAt: true, acceptedAt: true,
            subtotal: true, discountTotal: true, taxRate: true,
            discounts: { select: { label: true }, take: 1 },
            lineItems: { orderBy: { position: "asc" }, select: { name: true, quantity: true, unitPrice: true, total: true } },
            client: { select: { id: true, name: true, phone: true, email: true, address: true, city: true, state: true, zip: true } },
            installments: { orderBy: { position: "asc" } },
            jobs: { where: { kind: { not: "REPAIR" } }, orderBy: { createdAt: "asc" }, take: 1, select: { status: true, startsAt: true } },
            ...MONEY_SELECT,
          },
        })
        .catch(() => null)
    : null;

  const m = p ? moneyOf(p) : null;
  const job = p?.jobs[0] ?? null;
  const row = boardRow({
    estimateId: e.id,
    jobKind: e.jobKind,
    address: e.address,
    title,
    createdAt: e.createdAt.toISOString(),
    subtotal: e.subtotal,
    proposal: p && m
      ? {
          id: p.id, status: p.status, canceled: !!p.canceledAt,
          clientName: p.client?.name ?? null,
          place: [p.client?.city, p.client?.state].filter(Boolean).join(", ") || null,
          contract: m.contract, collected: m.collected,
          job: job ? { status: job.status, startsAt: job.startsAt ? job.startsAt.toISOString() : null } : null,
        }
      : null,
  });

  let proposal: JobFile["proposal"] = null;
  if (p && m) {
    const schedule = resolveSchedule({ ...contractSchedule(p.total, p.changeOrders), currency: p.currency, installments: p.installments });
    const paidRows = await db.payment
      .findMany({ where: { proposalId: p.id, status: { in: ["PAID", "PARTIAL", "PARTIALLY_REFUNDED"] } }, orderBy: { createdAt: "asc" }, select: { id: true, amount: true, refundedAmount: true, provider: true, method: true, paidAt: true, createdAt: true } })
      .catch(() => []);
    const open = schedule.stages.find((s) => (s.status === "UNPAID" || s.status === "PENDING") && !s.synthetic);
    proposal = {
      id: p.id,
      title: p.title,
      status: p.status,
      sentAt: p.sentAt?.toISOString() ?? null,
      viewedAt: p.viewedAt?.toISOString() ?? null,
      acceptedAt: p.acceptedAt?.toISOString() ?? null,
      subtotal: p.subtotal,
      discountTotal: p.discountTotal,
      discountLabel: p.discounts[0]?.label?.trim() || null,
      taxRate: p.taxRate,
      taxTotal: p.taxTotal ?? 0,
      total: p.total,
      lines: p.lineItems.map((l) => ({ name: l.name, quantity: l.quantity, unitPrice: l.unitPrice, total: l.total })),
      client: p.client
        ? { id: p.client.id, name: p.client.name, phone: p.client.phone, email: p.client.email, address: [p.client.address, p.client.city, [p.client.state, p.client.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null }
        : null,
      stages: schedule.stages.map((s) => ({ id: s.id, label: s.label, status: s.status, amount: fromMinor(s.amountMinor), synthetic: s.synthetic })),
      openStageId: open?.id ?? null,
      paid: fromMinor(schedule.paidMinor),
      remaining: fromMinor(schedule.remainingMinor),
      payments: paidRows.map((x) => ({ id: x.id, amount: Math.max(0, x.amount - (x.refundedAmount ?? 0)), how: howOf(x.provider, x.method), at: (x.paidAt ?? x.createdAt).toISOString() })),
    };
  }

  const events = p
    ? await db.activityEvent
        .findMany({ where: { organizationId, proposalId: p.id }, orderBy: { createdAt: "desc" }, take: 12, select: { createdAt: true, summary: true, actor: { select: { name: true } } } })
        .catch(() => [])
    : [];

  return {
    row,
    estimate: {
      id: e.id,
      title,
      address: e.address,
      createdAt: e.createdAt.toISOString(),
      subtotal: e.subtotal,
      lines: [...savedLines(draft?.materials), ...savedLines(draft?.labor)],
      unit: unitLine(model?.existing, equipmentLabel),
    },
    proposal,
    activity: events.map((a) => ({ at: a.createdAt.toISOString(), who: a.actor?.name ?? null, summary: a.summary })),
  };
}
