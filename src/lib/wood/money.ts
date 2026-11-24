// WOOD STUDIO · WHAT IT COSTS AND WHAT IT MAKES (2026-11-20). Before a cut is made:
//
//   Total estimated cost = materials + labor + equipment + consumables + hardware + overhead + outsourcing + contingency
//   Estimated profit     = selling price − total estimated cost
//   Gross project margin = profit ÷ selling price × 100   (shown only when the price is above zero)
//   Markup               = profit ÷ cost × 100            (a different number; both are shown, never confused)
//   Price for a target margin m (a decimal under 1): cost ÷ (1 − m)
//
// This is the job's gross margin — the shop's net profit is what is left after everything the job does not carry.
// Every line says where its price came from: the shop's inventory, the shop's own price, the reference list (a named
// retailer's public list on a stated date), or "price needed". A line without a price is shown and left out of the
// total, and the total says it is incomplete. Nothing is filled in for the shop. Pure.

import type { WoodDesign } from "./design";
import { metalBase } from "./design";
import type { Model } from "./geometry";
import { jointHardware, type Joint } from "./joinery";
import type { CutPlan } from "./cutlist";
import type { Step } from "./operations";
import type { Schedule } from "./schedule";
import { machinesOf, type ShopProfile, type MachineKind } from "./machines";
import { CU_IN_PER_GAL, epoxyOf, finishOf, finishQty, glueOf } from "./consumables";
import { REF_PRICE_SOURCE, speciesName } from "./species";
import { money, roundTo } from "./units";

export type MoneyGroup = "materials" | "consumables" | "hardware" | "labor" | "equipment" | "overhead" | "outsourcing" | "other" | "contingency";

export const MONEY_GROUPS: ReadonlyArray<{ id: MoneyGroup; label: string }> = [
  { id: "materials", label: "Materials" },
  { id: "consumables", label: "Consumables" },
  { id: "hardware", label: "Hardware" },
  { id: "labor", label: "Labor" },
  { id: "equipment", label: "Equipment" },
  { id: "overhead", label: "Overhead" },
  { id: "outsourcing", label: "Outsourcing" },
  { id: "other", label: "Other" },
  { id: "contingency", label: "Contingency" },
];

export type PriceFrom = "inventory" | "yours" | "reference" | "needed" | "computed";

export type MoneyLine = {
  group: MoneyGroup;
  name: string;
  qty: string;
  amount: number | null;
  from: PriceFrom;
  note: string;
  /** The price book key the shop can fill to price this line. */
  key: string | null;
  unitWords: string | null;
};

export type Money = {
  lines: MoneyLine[];
  byGroup: Record<MoneyGroup, number>;
  totalCost: number;
  complete: boolean;
  missing: MoneyLine[];
  qty: number;
  /** The selling price of the whole batch (each × how many), null when none is set. */
  revenue: number | null;
  profit: number | null;
  margin: number | null;
  markup: number | null;
  targetMargin: number;
  priceForTarget: number | null;
  perUnitCost: number;
  laborHours: number;
  warnings: Array<{ tone: "rose" | "amber"; text: string }>;
};

const empty = (): Record<MoneyGroup, number> => ({ materials: 0, consumables: 0, hardware: 0, labor: 0, equipment: 0, overhead: 0, outsourcing: 0, other: 0, contingency: 0 });

export type MoneyInput = { d: WoodDesign; model: Model; joints: readonly Joint[]; cut: CutPlan; steps: readonly Step[]; sched: Schedule; shop: ShopProfile };

export function priceOf(shop: ShopProfile, key: string): number | null {
  const v = shop.prices[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export function costJob({ d, model, joints, cut, steps, sched, shop }: MoneyInput): Money {
  const lines: MoneyLine[] = [];
  const qty = Math.max(1, d.sell.qty);
  const push = (l: MoneyLine) => lines.push(l);

  // ── Materials: the boards, from the cut plan (the shop's own price per board foot beats the reference list)
  const bySpecies = new Map<string, { bf: number; cost: number; from: Set<PriceFrom>; boards: number; noPrice: number }>();
  for (const b of cut.boards) {
    const k = `${b.species}|${b.kind}`;
    const now = bySpecies.get(k) ?? { bf: 0, cost: 0, from: new Set<PriceFrom>(), boards: 0, noPrice: 0 };
    now.boards++;
    now.bf += b.kind === "plywood" ? 0 : b.chargedBf;
    const own = b.kind === "lumber" ? priceOf(shop, `lumber:${b.species}:${b.t > 1.3 ? "8/4" : "4/4"}`) : priceOf(shop, `sheet:${b.species}:${b.t}`);
    if (b.source === "buy" && own !== null) {
      now.cost += b.kind === "plywood" ? roundTo(own * (b.usedBf / Math.max(b.boardBf, 1e-6)), 2) : roundTo(own * b.chargedBf, 2);
      now.from.add("yours");
    } else if (b.cost !== null) {
      now.cost += b.cost;
      now.from.add(b.costFrom === "inventory" ? "inventory" : "reference");
    } else {
      now.noPrice++;
      now.from.add("needed");
    }
    bySpecies.set(k, now);
  }
  for (const [k, v] of bySpecies) {
    const [species, kind] = k.split("|");
    const priced = v.noPrice === 0;
    const from: PriceFrom = v.from.has("needed") ? "needed" : v.from.has("reference") ? "reference" : v.from.has("yours") ? "yours" : "inventory";
    push({
      group: "materials",
      name: kind === "plywood" ? `${speciesName(species)} plywood` : speciesName(species),
      qty: kind === "plywood" ? `${v.boards} sheet${v.boards === 1 ? "" : "s"} (share used)` : `${v.boards} board${v.boards === 1 ? "" : "s"} · ${roundTo(v.bf, 1)} bd ft`,
      amount: priced ? roundTo(v.cost, 2) : null,
      from,
      note: from === "reference" ? `Reference list: ${REF_PRICE_SOURCE.retailer}, ${REF_PRICE_SOURCE.readOn} — your supplier's price will differ.` : from === "needed" ? "No price on these boards: enter what you pay." : "",
      key: kind === "plywood" ? null : `lumber:${species}:4/4`,
      unitWords: kind === "plywood" ? null : "a board foot",
    });
  }
  for (const u of cut.unplaced) {
    if (!u.piece.fromSlab) continue;
    const ex = d.extras.some((e) => /slab/i.test(e.name));
    if (!ex) push({ group: "materials", name: `${speciesName(u.piece.species)} slab — to buy`, qty: `${roundTo(u.piece.finalT, 2)} × ${roundTo(u.piece.cutW, 1)} × ${roundTo(u.piece.cutL, 1)} in.`, amount: null, from: "needed", note: "Slabs are sold by the piece: add its price under Extras.", key: null, unitWords: null });
  }
  if (shop.money.wastePct > 0) {
    const lumber = lines.filter((l) => l.group === "materials" && l.amount !== null).reduce((a, l) => a + (l.amount ?? 0), 0);
    push({ group: "materials", name: "Waste allowance", qty: `${shop.money.wastePct}% of the lumber`, amount: roundTo((lumber * shop.money.wastePct) / 100, 2), from: "computed", note: "Your allowance for mistakes and hidden defects.", key: null, unitWords: null });
  }

  // ── Consumables
  const glue = glueOf(d.glue);
  const glueSqIn = model.glueUps.reduce((a, g) => a + g.lines * g.lineIn * g.depthIn, 0) * qty;
  const glueGal = glue.sqFtPerGal ? (glueSqIn / 144 / glue.sqFtPerGal) * 1.2 : null;
  if (glueSqIn > 0) {
    const p = priceOf(shop, `glue:${glue.id}`);
    push({ group: "consumables", name: glue.name, qty: glueGal !== null ? `${roundTo(glueGal * 128, 1)} fl oz` : `${roundTo(glueSqIn / 144, 1)} sq ft of glue line`, amount: p !== null && glueGal !== null ? roundTo(p * glueGal, 2) : null, from: p !== null ? "yours" : "needed", note: glue.sqFtPerGal ? `At the maker's ${glue.sqFtPerGal} sq ft a gallon, and a fifth more for the joints.` : "", key: `glue:${glue.id}`, unitWords: "a gallon" });
  }
  const fin = finishOf(d.finish);
  if (fin.coats > 0) {
    const q = finishQty(fin, model.finishSqFt * qty);
    const p = priceOf(shop, `finish:${fin.id}`);
    push({ group: "consumables", name: fin.name, qty: q ? `${roundTo(q.amount, 2)} ${q.per} for ${fin.coats} coat${fin.coats === 1 ? "" : "s"} on ${roundTo(model.finishSqFt * qty, 1)} sq ft` : `${fin.coats} coats on ${roundTo(model.finishSqFt * qty, 1)} sq ft — the maker prints no coverage`, amount: p !== null && q ? roundTo(p * q.amount, 2) : null, from: p !== null && q ? "yours" : "needed", note: fin.cover ? `The maker's coverage: ${fin.cover.sqFt} sq ft a ${fin.cover.per}.` : "Enter the price of what one job uses.", key: `finish:${fin.id}`, unitWords: fin.cover ? `a ${fin.cover.per}` : "a job" });
  }
  if (d.kind === "table" && d.table.top.kind === "river" && model.river) {
    const e = epoxyOf(d.table.top.river.epoxy);
    const gal = ((model.river.volumeCuIn * 1.1) / CU_IN_PER_GAL) * qty;
    const p = priceOf(shop, `epoxy:${e.id}`);
    push({ group: "consumables", name: e.name, qty: `${roundTo(gal, 2)} gal mixed`, amount: p !== null ? roundTo(p * gal, 2) : null, from: p !== null ? "yours" : "needed", note: `The river's ${roundTo(model.river.volumeCuIn, 0)} cu in, plus a tenth for the seal coat and what stays in the bucket (231 cu in a gallon).`, key: `epoxy:${e.id}`, unitWords: "a gallon mixed" });
  }
  if (shop.money.suppliesPerSqFt !== null) push({ group: "consumables", name: "Sandpaper and shop supplies", qty: `${roundTo(model.finishSqFt * qty, 1)} sq ft`, amount: roundTo(shop.money.suppliesPerSqFt * model.finishSqFt * qty, 2), from: "yours", note: "", key: null, unitWords: null });
  else push({ group: "consumables", name: "Sandpaper and shop supplies", qty: `${roundTo(model.finishSqFt * qty, 1)} sq ft`, amount: null, from: "needed", note: "Set your figure per square foot in My woodshop → Money.", key: null, unitWords: null });

  // ── Hardware the joints need, and bought parts
  for (const h of jointHardware(joints)) {
    const p = priceOf(shop, `hw:${h.name}`);
    push({ group: "hardware", name: h.name, qty: `${h.qty * qty}`, amount: p !== null ? roundTo(p * h.qty * qty, 2) : null, from: p !== null ? "yours" : "needed", note: h.note ?? "", key: `hw:${h.name}`, unitWords: "each" });
  }
  for (const p of model.parts.filter((x) => x.bought && x.material === "rubber")) {
    const pr = priceOf(shop, `hw:${p.name}`);
    push({ group: "hardware", name: p.name, qty: `${p.qty * qty}`, amount: pr !== null ? roundTo(pr * p.qty * qty, 2) : null, from: pr !== null ? "yours" : "needed", note: "", key: `hw:${p.name}`, unitWords: "each" });
  }

  // ── Labor: each worker's hours at their own rate
  for (const w of sched.byWorker) {
    if (!w.minutes) continue;
    const h = w.minutes / 60;
    push({ group: "labor", name: w.worker.name, qty: `${roundTo(h, 1)} h`, amount: w.worker.rate !== null ? roundTo(h * w.worker.rate, 2) : null, from: w.worker.rate !== null ? "yours" : "needed", note: w.worker.rate !== null ? `${money(w.worker.rate)} an hour` : "Set this person's hourly cost in My woodshop → People.", key: null, unitWords: null });
  }
  const laborHours = sched.laborMin / 60;

  // ── Equipment: running cost by the hour, where the shop tracks it
  const machineMin = new Map<MachineKind, number>();
  for (const s of steps) {
    const kinds = new Set<MachineKind>();
    for (const n of s.choice.way?.needs ?? []) if ("has" in n) kinds.add(n.has);
    for (const k of kinds) machineMin.set(k, (machineMin.get(k) ?? 0) + s.laborMin);
  }
  for (const [k, min] of machineMin) {
    const m = machinesOf(shop, k).find((x) => x.costPerHour !== null);
    if (!m || m.costPerHour === null) continue;
    push({ group: "equipment", name: m.label || [m.maker, m.model].filter(Boolean).join(" ") || k, qty: `${roundTo(min / 60, 1)} h`, amount: roundTo((min / 60) * m.costPerHour, 2), from: "yours", note: `${money(m.costPerHour)} an hour`, key: null, unitWords: null });
  }

  // ── Overhead by the labor hour
  if (shop.money.overheadPerLaborHour > 0) push({ group: "overhead", name: "Shop overhead", qty: `${roundTo(laborHours, 1)} labor h`, amount: roundTo(shop.money.overheadPerLaborHour * laborHours, 2), from: "yours", note: `${money(shop.money.overheadPerLaborHour)} a labor hour`, key: null, unitWords: null });

  // ── The shop's own lines: outsourcing, bought parts, delivery
  for (const e of d.extras) {
    const group: MoneyGroup = e.kind === "outsourced" ? "outsourcing" : e.kind === "hardware" ? "hardware" : e.kind === "consumable" ? "consumables" : "other";
    push({ group, name: e.name, qty: "", amount: e.cost !== null ? roundTo(e.cost * (e.kind === "delivery" ? 1 : qty), 2) : null, from: e.cost !== null ? "yours" : "needed", note: e.note, key: null, unitWords: null });
  }
  if (d.kind === "table" && metalBase(d.table) && !d.extras.some((e) => e.kind === "outsourced" || /base|steel|metal|hairpin/i.test(e.name))) push({ group: "outsourcing", name: d.table.base.style === "hairpin" ? "Hairpin legs (bought)" : d.table.base.style === "metal-spider" ? "Steel spider base (bought)" : d.table.base.style === "metal-hourglass" ? "Steel hourglass pedestal (bought)" : "Steel base (bought)", qty: "1", amount: null, from: "needed", note: "Add the base's price under Extras.", key: null, unitWords: null });
  for (const s of steps.filter((x) => x.choice.state === "blocked")) push({ group: "outsourcing", name: `Not possible in your shop yet: ${s.title.toLowerCase()}`, qty: "", amount: null, from: "needed", note: s.unblock[0] ?? s.choice.words, key: null, unitWords: null });

  // ── Contingency
  const known = (g?: MoneyGroup) => lines.filter((l) => (g ? l.group === g : true) && l.amount !== null).reduce((a, l) => a + (l.amount ?? 0), 0);
  const before = known();
  if (shop.money.contingencyPct > 0) push({ group: "contingency", name: "Contingency", qty: `${shop.money.contingencyPct}%`, amount: roundTo((before * shop.money.contingencyPct) / 100, 2), from: "computed", note: "Your allowance for the unknown.", key: null, unitWords: null });

  const byGroup = empty();
  for (const l of lines) if (l.amount !== null) byGroup[l.group] = roundTo(byGroup[l.group] + l.amount, 2);
  const totalCost = roundTo(known(), 2);
  const missing = lines.filter((l) => l.amount === null);
  const each = d.sell.price;
  const revenue = each !== null && each > 0 ? roundTo(each * qty, 2) : each === 0 ? 0 : null;
  const profit = revenue !== null ? roundTo(revenue - totalCost, 2) : null;
  const margin = revenue !== null && revenue > 0 && profit !== null ? profit / revenue : null;
  const markup = profit !== null && totalCost > 0 ? profit / totalCost : null;
  const targetMargin = shop.money.targetMarginPct / 100;
  const priceForTarget = targetMargin < 1 && totalCost > 0 ? roundTo(totalCost / (1 - targetMargin) / qty, 2) : null;

  const warnings: Money["warnings"] = [];
  if (profit !== null && profit < 0) warnings.push({ tone: "rose", text: `At ${money(each)} this job loses ${money(-profit)}${missing.length ? " — and some costs are still unpriced" : ""}.` });
  else if (margin !== null && margin < targetMargin) warnings.push({ tone: "amber", text: `The margin, ${roundTo(margin * 100, 1)}%, is under your ${shop.money.targetMarginPct}% target: ${priceForTarget !== null ? `${money(priceForTarget)} each reaches it` : ""}.` });
  if (missing.length) warnings.push({ tone: "amber", text: `${missing.length} cost${missing.length === 1 ? " is" : "s are"} not priced yet, so the cost is low and the profit high: ${missing.slice(0, 4).map((m) => m.name).join(", ")}${missing.length > 4 ? "…" : ""}.` });
  if (lines.some((l) => l.from === "reference")) warnings.push({ tone: "amber", text: `Lumber is priced from a reference list (${REF_PRICE_SOURCE.retailer}, ${REF_PRICE_SOURCE.readOn}): check your supplier's price.` });
  if (steps.some((s) => s.choice.state === "blocked")) warnings.push({ tone: "rose", text: "Some steps need a tool your shop does not have: buy it, borrow it, or send that step out — and price it." });
  if (revenue === null) warnings.push({ tone: "amber", text: "No selling price yet: enter one to see the profit and the margin." });

  return { lines, byGroup, totalCost, complete: !missing.length, missing, qty, revenue, profit, margin, markup, targetMargin, priceForTarget, perUnitCost: roundTo(totalCost / qty, 2), laborHours: roundTo(laborHours, 2), warnings };
}

/** The required price for a margin (a decimal under 1): cost ÷ (1 − m). null when it cannot be reached. */
export function priceForMargin(cost: number, margin: number): number | null {
  if (!(margin < 1) || margin < 0 || !(cost > 0)) return null;
  return roundTo(cost / (1 - margin), 2);
}

/** Margin of a price over a cost, as a decimal; null without a price above zero. */
export function marginOf(price: number | null, cost: number): number | null {
  return price !== null && price > 0 ? (price - cost) / price : null;
}

// ── Estimated against actual ─────────────────────────────────────────────────────────────────────────────────────

export type Actuals = { laborHours: number | null; materials: number | null; other: number | null; price: number | null; finishedAt: string | null; note: string };

export type Compare = { rows: Array<{ name: string; est: number | null; act: number | null; diff: number | null; pct: number | null }>; laborRatio: number | null };

export function compareActual(m: Money, a: Actuals): Compare {
  const estMaterials = m.byGroup.materials + m.byGroup.consumables + m.byGroup.hardware;
  const estOther = m.totalCost - estMaterials - m.byGroup.labor;
  const ratePerHour = m.laborHours > 0 ? m.byGroup.labor / m.laborHours : 0;
  const actLaborCost = a.laborHours !== null ? a.laborHours * ratePerHour : null;
  const actCost = a.materials !== null && actLaborCost !== null ? a.materials + actLaborCost + (a.other ?? estOther) : null;
  const price = a.price ?? m.revenue;
  const row = (name: string, est: number | null, act: number | null) => ({ name, est, act, diff: est !== null && act !== null ? roundTo(act - est, 2) : null, pct: est && act !== null ? roundTo((act - est) / est, 4) : null });
  return {
    rows: [
      row("Labor hours", m.laborHours, a.laborHours),
      row("Materials", roundTo(estMaterials, 2), a.materials),
      row("Total cost", m.totalCost, actCost),
      row("Profit", m.profit, actCost !== null && price !== null ? roundTo(price - actCost, 2) : null),
      row("Margin %", m.margin !== null ? roundTo(m.margin * 100, 1) : null, actCost !== null && price ? roundTo(((price - actCost) / price) * 100, 1) : null),
    ],
    laborRatio: a.laborHours !== null && m.laborHours > 0 ? roundTo(a.laborHours / m.laborHours, 3) : null,
  };
}

/** The shop's pace from its finished jobs: the average of actual ÷ estimated labor, over the jobs that have both. */
export function learnedPace(ratios: readonly number[]): number | null {
  const ok = ratios.filter((r) => r > 0.2 && r < 5);
  if (ok.length < 2) return null;
  return roundTo(ok.reduce((a, b) => a + b, 0) / ok.length, 2);
}
