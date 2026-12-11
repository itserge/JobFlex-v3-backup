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
import { wallParts } from "@/lib/companyClock";
import { mediaHref } from "@/lib/media/signedLink";
import { mediaOf } from "@/lib/jobMediaShared";
import { isInstallJob, parseCloseout, proposedUnit, type Closeout, type ProposedUnit } from "./closeout";
import { boardRow, type BoardRow } from "./jobBoard";
import { unitLine } from "./jobFile";
import { loadJobParts, materialLines, type JobParts } from "./jobPartsServer";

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
  /** The proposal's own job, once it has one (a day set, a photo added, or the customer's own yes online). */
  job: null | { id: string };
  /** The newest photos on that job (lib/jobMedia: the rows the job's own page and the crew's gallery hold), and how many there are. */
  photos: Array<{ id: string; src: string; kind: string; caption: string | null; video: boolean }>;
  photoCount: number;
  /** The job's parts against the company's stock (lib/hvac/jobParts), from its proposal on; null with no proposal, no part on it, or a proposal that closed unsold. */
  parts: JobParts | null;
  /** Today, and the day the job is on the calendar, as the company's calendar reads them (YYYY-MM-DD). */
  today: string;
  scheduledDay: string | null;
  /** A job that puts equipment in (lib/hvac/closeout): what its closeout form opens with, and the closeout once made. */
  install: null | {
    proposed: ProposedUnit | null;
    /** The customer's units still in service: one of them is the one this job takes out. */
    units: Array<{ id: string; line: string }>;
    /** The unit the form offers as the one replaced, when the file makes it plain. */
    replacesId: string | null;
    closeout: Closeout | null;
    /** The installed unit on one line, once closed out. */
    installed: string | null;
  };
};

/** How many of the job's photos the job file draws; the rest are on the job's own page. */
const PHOTOS_SHOWN = 12;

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
export async function loadHvacJobFile(organizationId: string, estimateId: string, tz = "UTC"): Promise<JobFile | null> {
  const e = await db.hvacEstimate
    .findFirst({ where: { id: estimateId, organizationId }, select: { id: true, address: true, subtotal: true, createdAt: true, draftJson: true, modelJson: true, engineJson: true, closeoutJson: true, jobKind: true, proposalId: true } })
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
            lineItems: { orderBy: { position: "asc" }, select: { name: true, quantity: true, unitPrice: true, total: true, materialCost: true, measurementType: true } },
            client: { select: { id: true, name: true, phone: true, email: true, address: true, city: true, state: true, zip: true } },
            installments: { orderBy: { position: "asc" } },
            jobs: { where: { kind: { not: "REPAIR" } }, orderBy: { createdAt: "asc" }, take: 1, select: { id: true, status: true, startsAt: true, materialsLoadedAt: true } },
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

  // The photos on the job. The page has checked who is reading before it calls this loader, so a private file
  // gets its short signed link here (lib/media/signedLink), as on the job's own page.
  const [shots, photoCount] = job
    ? await Promise.all([
        db.jobPhoto.findMany({ where: { jobId: job.id }, orderBy: { createdAt: "desc" }, take: PHOTOS_SHOWN, select: { id: true, url: true, kind: true, caption: true, analysis: true, media: true, contentType: true, bytes: true } }).catch(() => []),
        db.jobPhoto.count({ where: { jobId: job.id } }).catch(() => 0),
      ])
    : [[], 0];

  // The parts: the proposal's material lines against the stock (lib/hvac/jobPartsServer). They are read from the
  // proposal on, not only from the yes: the strip shows its "Parts" step as soon as there is a proposal, so the
  // number of steps does not change at the moment the customer says yes. The Parts card itself still shows from
  // the yes on (the component decides). A proposal that closed unsold has no parts to wait for.
  const live = !!p && !p.canceledAt && p.status !== "DECLINED" && p.status !== "EXPIRED" && p.status !== "ARCHIVED";
  const parts = p && live
    ? await loadJobParts(organizationId, { proposalId: p.id, materials: materialLines(p.lineItems.filter((l) => l.materialCost > 0)), jobId: job?.id ?? null, takenAt: job?.materialsLoadedAt ?? null })
    : null;

  // The installation: what the closeout form opens with, and the closeout itself once it is made.
  const dayOf = (at: Date) => { const w = wallParts(at, tz); return `${w.y}-${String(w.m).padStart(2, "0")}-${String(w.d).padStart(2, "0")}`; };
  let install: JobFile["install"] = null;
  if (p && isInstallJob(e.jobKind)) {
    const closeout = parseCloseout(e.closeoutJson);
    const active = p.client
      ? await db.clientEquipment.findMany({ where: { organizationId, clientId: p.client.id, removedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, kind: true, brand: true, model: true, serial: true, tons: true, yearMade: true } }).catch(() => [])
      : [];
    // Which unit goes out: the one of the kind the estimate found there — never a guess between two.
    const takesOut = e.jobKind !== "add-ac" && e.jobKind !== "ductless";
    const was = e.jobKind === "water-heater" ? "water-heater" : model?.existing?.kind;
    const same = takesOut ? active.filter((u) => u.kind === was) : [];
    install = {
      proposed: proposedUnit(parse<unknown>(e.engineJson), e.jobKind),
      units: active.filter((u) => u.id !== closeout?.unitId).map((u) => ({ id: u.id, line: unitLine(u, equipmentLabel) ?? equipmentLabel(u.kind) })),
      replacesId: same.length === 1 ? same[0].id : null,
      closeout,
      installed: closeout ? unitLine({ kind: closeout.kind, brand: closeout.brand, model: closeout.model, serial: closeout.serial, tons: closeout.tons, yearMade: closeout.yearMade }, equipmentLabel) : null,
    };
  }

  return {
    row,
    job: job ? { id: job.id } : null,
    photos: shots.map((s) => ({ id: s.id, src: mediaHref(s.url) ?? s.url, kind: s.kind, caption: s.caption, video: mediaOf(s).media === "video" })),
    photoCount,
    parts,
    today: dayOf(new Date()),
    scheduledDay: job?.startsAt && job.status !== "CANCELED" ? dayOf(job.startsAt) : null,
    install,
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
