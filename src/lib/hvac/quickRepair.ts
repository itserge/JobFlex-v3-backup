// THE QUICK REPAIR — a service call priced on one screen (2026-12-10; the HVAC workspace, part 1).
//
// The owner's design starts a repair where the technician stands: the unit, the tasks, the price. The HVAC
// estimator already prices a service call (the "Service / repair" job), but through five steps made for a
// replacement. This is the same job with the same numbers, asked on one screen: the shop's own service menu and
// rate card, the same engine and the same ledger (lib/hvac/ledger serviceLedger), so a quick repair and an
// estimator repair for the same tasks are the same lines to the cent. Nothing here is a second price list.
//
// Two things the screen adds, both from records that exist: the unit comes from the customer's equipment on file,
// and an active service plan's promises are kept — a plan that waives the diagnostic takes it off the bill (it was
// saved on the plan and never read), and the member's percent is shown before the proposal applies it.
//
// Pure: no database, no network.

import { round2 } from "@/lib/pricing/totals";
import { runEngine } from "./engine";
import { applyStatedNested, modelFromSite } from "./intake";
import type { JobInput } from "./jobs";
import { buildLedger, markup, type HvacRateCard, type Ledger, type LedgerLine } from "./ledger";
import { indexedLabor, repairAdvice, serviceLaborIndex, serviceMenuFor, type ServiceGroup } from "./serviceMenu";
import type { BuildingModel, CatalogItem, EngineResult, ExistingKind } from "./types";

/** A unit as the customer's file keeps it (ClientEquipment), or as typed on the screen. */
export type RepairUnit = { id?: string; kind: string; brand?: string | null; model?: string | null; serial?: string | null; tons?: number | null; yearMade?: number | null; refrigerant?: string | null; fuel?: string | null };

/** The customer's active service plan, as far as a repair's price cares. */
export type RepairPlan = { name: string; discountPct: number; waivedDiagnostic: boolean; /** The plan that waives the diagnostic, when it is not the one the percent comes from. */ waiverName?: string };

const ENGINE_KINDS: ExistingKind[] = ["split-ac-furnace", "split-heat-pump", "furnace-only", "package-unit", "ductless", "boiler"];
const REFRIGERANTS = ["R-22", "R-410A", "R-454B", "R-32", "other"];
const FUELS = ["gas", "electric", "propane", "oil"];

/** The file's kind in the engine's words. A water heater or "other" has no row there: the whole menu is offered. */
export function existingKindOf(kind: string | null | undefined): ExistingKind {
  return ENGINE_KINDS.includes(kind as ExistingKind) ? (kind as ExistingKind) : "none";
}

/** The house as far as a repair needs it: the address, the state (labor market, refrigerant rules) and the unit. */
export function repairModel(input: { address: string; state: string; unit: RepairUnit | null }): BuildingModel {
  const m = modelFromSite({ address: input.address.trim(), state: input.state, sources: {} });
  const u = input.unit;
  if (!u) return m;
  const set = (path: string, value: unknown) => { if (value !== undefined && value !== null && value !== "") applyStatedNested(m, path, value); };
  set("existing.kind", existingKindOf(u.kind));
  set("existing.brand", u.brand?.trim());
  set("existing.model", u.model?.trim());
  set("existing.serial", u.serial?.trim());
  set("existing.tons", u.tons && u.tons > 0 ? u.tons : undefined);
  set("existing.yearMade", u.yearMade && u.yearMade > 1950 ? u.yearMade : undefined);
  set("existing.refrigerant", u.refrigerant && REFRIGERANTS.includes(u.refrigerant) ? u.refrigerant : undefined);
  set("existing.fuel", u.fuel && FUELS.includes(u.fuel) ? u.fuel : undefined);
  return m;
}

export type MenuTask = {
  id: string;
  title: string;
  includes: string;
  /** What the customer pays for the labor, in this market, with the shop's own numbers. */
  labor: number;
  /** The part with the shop's markup on it, when the task has one. */
  part: { name: string; price: number } | null;
  /** Billed by the pound (refrigerant): it prices only with pounds entered. */
  perLb: boolean;
  /** A tune-up: it carries the inspection, so no diagnostic visit is billed with it. */
  includesDiagnostic: boolean;
};

/** The shop's service menu for this unit, with the price each task's lines will carry. */
export function repairMenu(model: BuildingModel, card: HvacRateCard): { groups: Array<{ group: ServiceGroup; title: string; tasks: MenuTask[] }>; recommended: string[]; notes: string[]; perLb: { labor: number; refrigerant: number } } {
  const menu = serviceMenuFor(model, card.serviceMenu ?? [], card.serviceOverrides ?? {});
  const idx = serviceLaborIndex(model);
  const adj = card.serviceLaborAdjustPct ?? 0;
  return {
    groups: menu.groups.map((g) => ({
      group: g.group,
      title: g.title,
      tasks: g.tasks.map((t) => ({
        id: t.id,
        title: t.title,
        includes: t.includes,
        labor: indexedLabor(t, idx.factor, adj),
        part: t.part ? { name: t.part.name, price: markup(t.part.costUsd, card.materialsMarkupPct) } : null,
        perLb: t.unit === "lb",
        includesDiagnostic: !!t.includesDiagnostic,
      })),
    })),
    recommended: menu.recommended,
    notes: menu.notes,
    perLb: { labor: card.labor.refrigerantPerLb, refrigerant: markup(model.existing.refrigerant === "R-22" ? card.materials.refrigerantR22PerLb : card.materials.refrigerantPerLb, card.materialsMarkupPct) },
  };
}

export type RepairLine = LedgerLine & { total: number; side: "labor" | "part" };

export type RepairQuote = {
  model: BuildingModel;
  engine: EngineResult;
  input: JobInput;
  /** The estimator's own ledger for these tasks, with the plan's waiver on it. */
  ledger: Ledger;
  /** Labor first, each part under nothing in particular: the order the proposal prints. */
  lines: RepairLine[];
  subtotal: number;
  /** The plan that took the diagnostic visit off, when one did. */
  waivedBy: string | null;
  /** The member's percent, said before the proposal applies it (lib/servicePlanBook applyMemberDiscount). */
  member: { plan: string; pct: number; off: number; after: number } | null;
  /** "Repair or replace" in one line, when the rule has something to say. */
  advice: string | null;
  /** Nothing picked that puts a figure on the bill beyond the visit itself. */
  onlyVisit: boolean;
};

const r2 = (n: number) => Math.round(n * 100) / 100;
export const DIAG_ID = "l-diag";

/** One repair, priced: the same engine and ledger as the estimator's "Service / repair" job. */
export function priceRepair(input: { address: string; state: string; unit: RepairUnit | null; taskIds: string[]; refrigerantLb?: number; card: HvacRateCard; catalog: CatalogItem[]; plan?: RepairPlan | null }): RepairQuote {
  const model = repairModel(input);
  const lbs = input.refrigerantLb && input.refrigerantLb > 0 ? Math.min(input.refrigerantLb, 50) : undefined;
  const job: JobInput = { service: { tasks: [...new Set(input.taskIds)], ...(lbs ? { refrigerantLb: lbs } : {}) } };
  const engine = runEngine(model, { catalog: input.catalog, job: "service", input: job });
  const built = buildLedger(engine, model, input.card, input.catalog, { job: "service", input: job });

  // The plan's promise: "no diagnostic fee". The line stays on the bill at $0 with the plan's name on it, so the
  // customer sees what the plan gave them.
  const plan = input.plan ?? null;
  const waives = !!plan?.waivedDiagnostic && built.labor.some((l) => l.id === DIAG_ID && l.unitPrice > 0);
  const waiver = plan?.waiverName ?? plan?.name ?? "";
  const labor = waives ? built.labor.map((l) => (l.id === DIAG_ID ? { ...l, name: `Diagnostic visit — no charge on the ${waiver}`, unitPrice: 0, note: `Waived by the customer's plan (${waiver}).` } : l)) : built.labor;
  const subtotal = r2([...built.materials, ...labor].reduce((a, l) => a + l.quantity * l.unitPrice, 0));
  const ledger: Ledger = { ...built, labor, subtotal, assumptions: waives ? [...built.assumptions, `Diagnostic visit waived by the customer's plan (${waiver}).`] : built.assumptions };

  const lines: RepairLine[] = [
    ...labor.map((l) => ({ ...l, total: r2(l.quantity * l.unitPrice), side: "labor" as const })),
    ...built.materials.map((l) => ({ ...l, total: r2(l.quantity * l.unitPrice), side: "part" as const })),
  ];
  const off = plan && plan.discountPct > 0 ? round2((subtotal * Math.min(plan.discountPct, 100)) / 100) : 0;
  const advice = repairAdvice({ model, taskIds: job.service?.tasks ?? [], repairSubtotal: subtotal }).line || null;
  return {
    model, engine, input: job, ledger, lines, subtotal,
    waivedBy: waives ? waiver : null,
    member: plan && off > 0 ? { plan: plan.name, pct: plan.discountPct, off, after: round2(subtotal - off) } : null,
    advice,
    onlyVisit: lines.every((l) => l.id === DIAG_ID),
  };
}
