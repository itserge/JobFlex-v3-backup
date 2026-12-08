import "server-only";
// THE LAWN PROPOSAL, WITHOUT A SESSION (2026-11-05): what the lawn estimator's "convert" writes
// (actions/lawnEstimator) — the season's lines at the company's selling prices (no markup on top), sales tax only
// on what the state taxes (lib/lawn/tax), one "season agreement" installment, the yard riding along as LAWN_SITE
// to open it again, and the activity row — as a plain function of who is acting. The action is a wrapper over it
// (the preview gate, the plan's proposal meter, the filing cookie); the AI Operator (lib/assistant/lawn) calls it
// with the filing it worked out from ids.
import { revalidatePath } from "next/cache";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { filedClientId, leadProposalText, type FilingContext } from "@/lib/filingContext";
import { ProposalStatus } from "@/lib/prismaEnums";
import { stateTaxRate } from "@/lib/pricing/salesTax";
import { applyMemberDiscount } from "@/lib/servicePlanBook";
import { logActivity, TRAIL_KINDS } from "@/lib/activityLog";
import { lawnTaxed } from "@/lib/lawn/tax";
import { DECK_LOCK_WORDS, deckProposalLock, deckProposalSeen, deckTextAfter, keptDeckLines, readDeckWritten, type DeckProposalLock, type DeckWritten } from "@/lib/deck/proposalEdit";

export const lawnLineSchema = z.object({
  key: z.string().max(40),
  name: z.string().trim().min(1).max(200),
  description: z.string().max(1500).default(""),
  quantity: z.number().min(0).max(1_000_000),
  unit: z.enum(["visit", "application", "sqft", "cu yd", "ea", "ln ft", "lot", "push"]),
  unitPrice: z.number().min(0).max(10_000_000),
  labor: z.number().min(0).max(1),
  taxClass: z.enum(["service", "install"]),
});
export const lawnConvertSchema = z.object({
  title: z.string().trim().min(1).max(160),
  clientId: z.string().max(64).nullable().optional(),
  address: z.string().max(300).nullable().optional(),
  state: z.string().max(4).nullable().optional(),
  scope: z.string().max(6000).default(""),
  lines: z.array(lawnLineSchema).min(1).max(60),
  draftId: z.string().max(64).nullable().optional(),
  site: z.unknown().optional(),
  measures: z.unknown().optional(),
  /** The estimator's own state — the options (job, prices, clearing), the ticks, a yard typed in without the map —
   *  kept with the proposal so it opens again as it was left (2026-11-17). */
  plan: z.unknown().optional(),
  /** A one-time job is paid when it is done; a season is an agreement (2026-11-17). */
  jobType: z.enum(["once", "plan"]).optional(),
});

const UNIT_TYPE: Record<z.infer<typeof lawnLineSchema>["unit"], string> = { visit: "UNIT", application: "UNIT", "cu yd": "UNIT", ea: "UNIT", push: "UNIT", sqft: "SQFT", "ln ft": "LINEAR_FT", lot: "LUMP_SUM" };
const UNIT_WORD: Record<z.infer<typeof lawnLineSchema>["unit"], string> = { visit: "per visit", application: "per application", "cu yd": "per cubic yard", ea: "each", push: "per snowfall", sqft: "per sq ft", "ln ft": "per linear ft", lot: "" };
export const LAWN_SITE_EVENT = "LAWN_SITE";
export type LawnConvertInput = z.infer<typeof lawnConvertSchema>;

const round2 = (n: number) => Math.round(n * 100) / 100;
/** The estimator's lines as proposal rows. Its prices are selling prices: the proposal is the ticket, no markup. */
function rowsOf(data: Pick<LawnConvertInput, "lines">) {
  return data.lines.map((l, i) => {
    const unitPrice = round2(l.unitPrice);
    const laborCost = round2(unitPrice * l.labor);
    const word = UNIT_WORD[l.unit];
    return { name: word ? `${l.name} (${word})` : l.name, description: l.description || null, measurementType: UNIT_TYPE[l.unit], quantity: l.quantity, unitPrice, materialCost: round2(unitPrice - laborCost), laborCost, total: round2(l.quantity * unitPrice), position: i };
  });
}
/** What rides along with the proposal to open it again (2026-11-17: v2 adds the estimator's own state — the job, the
 *  ticks, the prices, a yard typed in without the map — and what it wrote, to tell its lines from ones added later). */
function yardMeta(data: LawnConvertInput, written: DeckWritten): string {
  return JSON.stringify({ v: 2, draftId: data.draftId ?? null, site: data.site ?? null, measures: data.measures ?? null, plan: data.plan ?? null, jobType: data.jobType ?? null, state: data.state ?? null, written });
}

export async function writeLawnProposal(ctx: { organizationId: string; userId: string; role: string }, data: LawnConvertInput, filing: FilingContext | null): Promise<string> {
  const { organizationId, userId, role } = ctx;
  const named = data.clientId ? ((await db.client.findFirst({ where: { id: data.clientId, organizationId: organizationId, deletedAt: null }, select: { id: true } }))?.id ?? null) : null;
  const clientId = named ?? (await filedClientId(organizationId, role, filing));
  const projectId = filing?.projectId ?? null;
  const text = leadProposalText(filing?.lead ?? null, data.scope);
  const lines = rowsOf(data);
  const subtotal = round2(lines.reduce((a, l) => a + l.total, 0));
  const address = data.address?.trim() || null;
  // Sales tax only on what the state taxes (lawn care, installation, or neither — lib/lawn/tax).
  const org = await db.organization.findUnique({ where: { id: organizationId }, select: { defaultTaxRate: true } });
  const rate = stateTaxRate(data.state ?? null) ?? org?.defaultTaxRate ?? 0;
  const taxable = data.lines.reduce((s, l, i) => s + (lawnTaxed(data.state ?? null, l.taxClass) ? lines[i].total : 0), 0);
  const taxTotal = round2(taxable * rate);
  const taxRate = subtotal > 0 ? Math.round((taxTotal / subtotal) * 1e6) / 1e6 : 0;
  const proposal = await db.proposal.create({
    data: {
      trade: "lawn",
      publicId: randomUUID(),
      organizationId: organizationId,
      ownerId: userId,
      clientId,
      projectId,
      title: data.title,
      scopeOfWork: text.scopeOfWork,
      description: text.overview,
      address,
      status: ProposalStatus.DRAFT,
      subtotal,
      taxRate,
      taxTotal,
      total: round2(subtotal + taxTotal),
      materialMarkupPct: 0,
      laborMarkupPct: 0,
      validUntil: new Date(Date.now() + 1000 * 60 * 60 * 24 * 30),
      lineItems: { create: lines },
      installments: { create: [{ label: data.jobType === "once" ? "When the job is done" : "Season agreement", amount: 100, isPercent: true, position: 0 }] },
    },
  });
  await applyMemberDiscount(proposal.id).catch(() => {});
  // The yard rides along: the lot, the photo it was read from, the classes as left — to open it again.
  try {
    const meta = yardMeta(data, { title: data.title, scope: text.scopeOfWork ?? "", lines: lines.map((l) => l.name.trim()) });
    if (meta.length < 900_000) await db.activityEvent.create({ data: { organizationId: organizationId, actorId: userId, proposalId: proposal.id, kind: LAWN_SITE_EVENT, summary: `Measured in Yard and Lawn Works — ${address ?? data.title}`, meta } });
  } catch {
    /* the yard never blocks the proposal */
  }
  await logActivity({ organizationId: organizationId, actorId: userId, kind: TRAIL_KINDS.ESTIMATE, proposalId: proposal.id, summary: `Priced a lawn — ${address ?? data.title}, $${Math.round(subtotal).toLocaleString("en-US")}`, meta: { trade: "lawn", amount: Math.round(subtotal) } });
  // Outside a request (the AI Operator's minute job) there is no response to wait for: marked stale, errors swallowed.
  try {
    if (projectId) revalidatePath(`/dashboard/projects/${projectId}`);
    revalidatePath("/dashboard/proposals");
  } catch {
    /* not in a request */
  }
  return proposal.id;
}

/* ── Opening a lawn proposal again in the estimator, and re-pricing it from there ────────────────────────────────── */

// OPENING A LAWN PROPOSAL AGAIN (2026-11-17 — owner: "when the client proposal is already converted into the proposal,
// in the landscaper estimator give me the option to edit — to come back with the map and options to add like clearing
// or gutter — so edit it again"). The yard that rides along (LAWN_SITE) is read back: the map with its areas, or the
// yard typed in; the job, the ticks, the prices. "Update" re-prices THAT proposal instead of making a second one, by
// the roof's and the deck's rules (lib/deck/proposalEdit): a signed, paid or finished proposal is never re-priced;
// the estimator's own lines are replaced; lines added in the proposal builder stay after them; the title and the
// scope follow only while they are still what the estimator wrote.

export type LawnLinked = { id: string; ref: string; title: string; status: string; lock: DeckProposalLock | null; seen: boolean; clientId: string | null };
export type LawnOpened = { linked: LawnLinked; site: unknown; plan: unknown; jobType: "once" | "plan" | null };

/** "PRO-XXXX", the spelling the proposal builder prints (manual-blueprint-bridge proposalRef). */
const refOf = (publicId: string) => `PRO-${publicId.slice(-4).toUpperCase()}`;

async function yardOf(organizationId: string, proposalId: string): Promise<{ site: unknown; plan: unknown; jobType: "once" | "plan" | null; written: DeckWritten | null } | null> {
  const ev = await db.activityEvent.findFirst({ where: { organizationId, proposalId, kind: LAWN_SITE_EVENT }, orderBy: { createdAt: "desc" }, select: { meta: true } }).catch(() => null);
  if (!ev?.meta) return null;
  try {
    const m = JSON.parse(ev.meta) as Record<string, unknown>;
    return { site: m.site ?? null, plan: m.plan ?? null, jobType: m.jobType === "once" || m.jobType === "plan" ? m.jobType : null, written: readDeckWritten(m.written) };
  } catch {
    return null;
  }
}

/** The proposal and the yard kept with it, for the estimator to open. Null when it is not a lawn proposal of this
 *  company. */
export async function openLawnProposal(organizationId: string, proposalId: string): Promise<LawnOpened | null> {
  const p = await db.proposal.findFirst({ where: { id: proposalId, organizationId, trade: "lawn" }, select: { id: true, publicId: true, title: true, status: true, clientId: true, installments: { select: { status: true, paidAmount: true } } } });
  if (!p) return null;
  const yard = await yardOf(organizationId, p.id);
  return { linked: { id: p.id, ref: refOf(p.publicId), title: p.title, status: p.status, lock: deckProposalLock(p.status, p.installments), seen: deckProposalSeen(p.status), clientId: p.clientId }, site: yard?.site ?? null, plan: yard?.plan ?? null, jobType: yard?.jobType ?? null };
}

export type LawnRewrite = { ok: true; id: string; ref: string; kept: number; titleKept: boolean; scopeKept: boolean; seen: boolean } | { ok: false; code: "MISSING" | "LOCKED"; error: string };

/** The estimator's lines put on the proposal again (see the head of this section). */
export async function rewriteLawnProposal(ctx: { organizationId: string; userId: string }, proposalId: string, data: LawnConvertInput): Promise<LawnRewrite> {
  const { organizationId, userId } = ctx;
  const row = await db.proposal.findFirst({ where: { id: proposalId, organizationId, trade: "lawn" }, include: { lineItems: { orderBy: { position: "asc" } }, installments: { orderBy: { position: "asc" } } } });
  if (!row) return { ok: false, code: "MISSING", error: "That proposal is gone. Make the estimate as a new one." };
  const lock = deckProposalLock(row.status, row.installments);
  if (lock) return { ok: false, code: "LOCKED", error: `This proposal is ${DECK_LOCK_WORDS[lock]}, so its price stays as it is. Make the extra work as a new estimate.` };
  const yard = await yardOf(organizationId, row.id);
  const written = yard?.written ?? null;
  // The lines added in the builder stay, after the estimator's. A proposal made before the record: all are its own.
  const kept = keptDeckLines(row.lineItems, written);
  const fresh = rowsOf(data);
  const text = deckTextAfter({ title: row.title, scope: row.scopeOfWork }, written, { title: data.title, scope: data.scope }, row.title.split(" — ")[0] || null);
  const address = data.address?.trim() || row.address || null;
  const org = await db.organization.findUnique({ where: { id: organizationId }, select: { defaultTaxRate: true } });
  const rate = stateTaxRate(data.state ?? null) ?? org?.defaultTaxRate ?? 0;
  // Sales tax: the estimator's lines by their own class; a line added by hand as lawn care is taxed there.
  const taxable = data.lines.reduce((s, l, i) => s + (lawnTaxed(data.state ?? null, l.taxClass) ? fresh[i].total : 0), 0) + (lawnTaxed(data.state ?? null, "service") ? kept.reduce((s, l) => s + l.total, 0) : 0);
  const subtotal = round2(fresh.reduce((a, l) => a + l.total, 0) + kept.reduce((a, l) => a + l.total, 0));
  const taxTotal = round2(taxable * rate);
  const client = data.clientId && !row.clientId ? ((await db.client.findFirst({ where: { id: data.clientId, organizationId, deletedAt: null }, select: { id: true } }))?.id ?? null) : null;
  const keptIds = new Set(kept.map((l) => l.id));
  await db.$transaction(async (tx) => {
    await tx.lineItem.deleteMany({ where: { proposalId: row.id, id: { notIn: [...keptIds] } } });
    await tx.lineItem.createMany({ data: fresh.map((l) => ({ ...l, proposalId: row.id })) });
    for (const [i, l] of kept.entries()) await tx.lineItem.update({ where: { id: l.id }, data: { position: fresh.length + i } });
    await tx.proposal.update({
      where: { id: row.id },
      data: { title: text.title, scopeOfWork: text.scope, address, subtotal, taxTotal, taxRate: subtotal > 0 ? Math.round((taxTotal / subtotal) * 1e6) / 1e6 : 0, total: round2(subtotal + taxTotal), ...(client ? { clientId: client } : {}) },
    });
    // The one stage the estimator wrote follows the job: paid when it is done, or the season's agreement.
    const stage = row.installments.length === 1 ? row.installments[0] : null;
    if (stage && data.jobType && (stage.label === "When the job is done" || stage.label === "Season agreement")) await tx.installment.update({ where: { id: stage.id }, data: { label: data.jobType === "once" ? "When the job is done" : "Season agreement" } });
  });
  await applyMemberDiscount(row.id).catch(() => {});
  try {
    const meta = yardMeta(data, { title: data.title, scope: data.scope, lines: fresh.map((l) => l.name.trim()) });
    if (meta.length < 900_000) await db.activityEvent.create({ data: { organizationId, actorId: userId, proposalId: row.id, kind: LAWN_SITE_EVENT, summary: `Changed in Yard and Lawn Works — ${address ?? text.title}`, meta } });
  } catch {
    /* the yard never blocks the proposal */
  }
  await logActivity({ organizationId, actorId: userId, kind: TRAIL_KINDS.ESTIMATE, proposalId: row.id, summary: `Re-priced the lawn estimate from the estimator — $${Math.round(subtotal).toLocaleString("en-US")}`, meta: { trade: "lawn", amount: Math.round(subtotal) } }).catch(() => {});
  try {
    if (row.projectId) revalidatePath(`/dashboard/projects/${row.projectId}`);
    revalidatePath("/dashboard/proposals");
  } catch {
    /* not in a request */
  }
  return { ok: true, id: row.id, ref: refOf(row.publicId), kept: kept.length, titleKept: text.titleKept, scopeKept: text.scopeKept, seen: deckProposalSeen(row.status) };
}
