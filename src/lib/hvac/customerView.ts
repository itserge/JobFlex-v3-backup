// THE CUSTOMER'S VIEW of an HVAC estimate (2026-11-17 — owner: "make it … very useful, and wow").
//
// The estimator's design step is written for the contractor: SEER2, staging, Manual S, PASS / VERIFY chips. At the
// kitchen table the contractor turns the tablet round, and the homeowner needs three things: what am I choosing
// between, what does each cost, and why should I believe the size. This file turns the same engine result and the
// same priced tiers (lib/hvac/ledger tiersFor) into that — plain words, nothing the engine did not work out, and
// nothing that reads as a promise of savings. Pure and client-safe; the page draws it (customer-view.tsx) and
// qa/tests/logic/hvac-customer-view.check.ts holds the words to the facts.

import type { BuildingModel, CatalogItem, EngineResult, SelectionCandidate } from "./types";
import { efficiencyFloor, incentivesFor } from "./data/rules";

type Tier = NonNullable<CatalogItem["tier"]>;

export interface CustomerCard {
  tier: Tier;
  label: "Good" | "Better" | "Best";
  /** "Carrier 26TPA8-036". */
  unit: string;
  /** "Two-speed air conditioner". */
  kind: string;
  /** "2.5 ton" / "60k BTU" — said on every card, because a tier can be the next size up. */
  size: string;
  /** What the homeowner gets, in sentences. */
  points: string[];
  /** The equipment that comes with this choice (the furnace, the coil, the heat kit). */
  includes: string[];
  /** The whole job, before tax. */
  price: number;
  itemId: string;
  /** The one on the estimate now. */
  on: boolean;
  /** The one the estimate opened on — the shop's recommendation for this house. */
  recommended: boolean;
}

const LABEL: Record<Tier, CustomerCard["label"]> = { value: "Good", mid: "Better", premium: "Best" };

const n = (v: number) => Math.round(v).toLocaleString("en-US");

function speedWord(i: CatalogItem): string {
  return i.staging === "variable" ? "Variable-speed" : i.staging === "two-stage" ? "Two-speed" : "Single-speed";
}

/** "Two-speed air conditioner", "Cold-climate variable-speed heat pump", "96% gas furnace". */
export function customerKind(i: CatalogItem): string {
  switch (i.kind) {
    case "air-conditioner": return `${speedWord(i)} air conditioner`;
    case "heat-pump": return `${i.coldClimate ? "Cold-climate " : ""}${i.coldClimate ? speedWord(i).toLowerCase() : speedWord(i)} heat pump`;
    case "ductless": return `Ductless ${i.coldClimate ? "cold-climate " : ""}heat pump (no ducts)`;
    case "package": return `${speedWord(i)} package unit${i.heatKind === "heat-pump" ? " — heat pump" : i.heatKind === "electric" ? " — electric heat" : " — gas heat"}`;
    case "furnace": return `${i.afue ? `${Math.round(i.afue * 100)}% ` : ""}${i.staging === "variable" ? "modulating " : i.staging === "two-stage" ? "two-stage " : ""}gas furnace`;
    case "air-handler": return "Electric furnace (air handler + heat kit)";
    default: return "Unit";
  }
}

/** What this grade of unit means to the person living with it. Only from what the catalog row carries. */
export function customerPoints(i: CatalogItem, state: string): string[] {
  const out: string[] = [];
  const cools = i.kind === "air-conditioner" || i.kind === "heat-pump" || i.kind === "ductless" || i.kind === "package";
  if (cools || i.kind === "furnace") {
    if (i.staging === "variable") out.push(i.kind === "furnace" ? "Modulating flame: it runs low and steady instead of blasting on and off — the most even heat." : "Variable speed: it speeds up and slows down with the weather — the quietest, the most even temperature, and the best at drying the air.");
    else if (i.staging === "two-stage") out.push(i.kind === "furnace" ? "Two stages: low heat most days, high heat on the coldest — steadier and quieter than a single stage." : "Two speeds: it runs on low most of the time — quieter and steadier than a single speed.");
    else if (i.staging === "single") out.push(i.kind === "furnace" ? "One stage: full heat, then off. Simple and dependable." : "One speed: full on, then off. Simple and dependable.");
  }
  if (cools && i.seer2) {
    const heatPumpClass = i.kind === "heat-pump" || i.kind === "ductless" || (i.kind === "package" && i.heatKind === "heat-pump");
    const floor = efficiencyFloor(state, heatPumpClass ? "heat-pump" : "air-conditioner", i.coolingBtuh ?? (i.tons ?? 0) * 12000, i.kind === "package").seer2;
    // Cooling electricity runs as 1 ÷ SEER2: the rating's own arithmetic, said as the rating's, not as a bill.
    const less = floor > 0 ? Math.round((1 - floor / i.seer2) * 100) : 0;
    out.push(less >= 5 ? `${i.seer2} SEER2: by its rating, about ${less}% less electricity to cool than the least-efficient unit sold here today.` : `${i.seer2} SEER2: meets today's efficiency standard for cooling.`);
  }
  if ((i.kind === "heat-pump" || i.kind === "ductless" || (i.kind === "package" && i.heatKind === "heat-pump"))) {
    if (i.coldClimate) out.push("Cold-climate rated: it keeps heating through a hard freeze, so the backup heat runs less.");
    else if (i.hspf2) out.push(`Heats as well as cools (${i.hspf2} HSPF2): one system for both seasons.`);
    else out.push("Heats as well as cools: one system for both seasons.");
  }
  if (i.kind === "furnace" && i.afue) {
    const pct = Math.round(i.afue * 100);
    out.push(`${pct}% AFUE: about ${pct}¢ of every dollar of gas becomes heat in the house.`);
  }
  if (i.kind === "air-handler") out.push("Electric heat: no gas line, no flue, nothing to vent.");
  if (i.kind === "ductless") out.push("No ductwork: a quiet unit on the wall for this room, with its own remote.");
  return out;
}

/** "Goodman GR9S80-060 — 60k BTU furnace · 80% AFUE" → "60k BTU furnace · 80% AFUE (Goodman GR9S80-060)". */
function includeWords(line: string): string {
  const [who, what] = line.split(" — ");
  if (!what) return line;
  const head = what.split(" · ").slice(0, 2).join(" · ").replace(/\s*\(.*$/, "");
  return `${head.charAt(0).toUpperCase()}${head.slice(1)} (${who})`;
}

/**
 * The cards, in Good → Better → Best order. `onId` is the unit on the estimate now; `recommendedId` the one the
 * estimate opened on. `equipment` is each tier's own equipment lines from its ledger (tiersFor), main unit first.
 */
export function customerCards(tiers: Array<{ tier: Tier; candidate: SelectionCandidate; subtotal: number; equipment?: string[] }>, opts: { state: string; onId: string | null; recommendedId: string | null }): CustomerCard[] {
  return tiers.map((t) => {
    const i = t.candidate.item;
    return {
      tier: t.tier,
      label: LABEL[t.tier],
      unit: `${i.brand} ${i.model}`.trim(),
      kind: customerKind(i),
      size: i.kind === "furnace" ? (i.btuInput ? `${Math.round(i.btuInput / 1000)}k BTU` : "") : i.tons ? `${i.tons} ton` : "",
      points: customerPoints(i, opts.state),
      // The main unit is the card's own title; what comes WITH it is the list.
      includes: (t.equipment ?? []).slice(1).map(includeWords),
      price: t.subtotal,
      itemId: i.id,
      on: opts.onId === i.id,
      recommended: opts.recommendedId === i.id,
    };
  });
}

/**
 * "How we sized it" — why the homeowner can believe the number. Each line is something the engine did for THIS
 * house; a line whose fact is missing is left out, never filled in.
 */
export function whatWeChecked(engine: EngineResult, m: BuildingModel): string[] {
  const out: string[] = [];
  const c = engine.conditions;
  const sel = engine.selection;
  const load = engine.load;
  if (load.coolingTotalBtuh > 0 || load.heatingBtuh > 0) {
    const where = c.county ? `${c.county}${/county|parish|borough/i.test(c.county) ? "" : " County"}` : c.state;
    out.push(`Sized from your home, not from a rule of thumb: ${n(m.conditionedSqft)} sq ft${m.yearBuilt ? `, built ${m.yearBuilt}` : ""} needs about ${n(load.coolingTotalBtuh)} BTU/h of cooling and ${n(load.heatingBtuh)} BTU/h of heating on ${where}'s design days (${c.coolingF} °F in summer, ${c.heatingF} °F in winter).`);
  }
  const unit = sel.chosen?.item;
  if (unit?.tons) out.push(`${sel.systems > 1 ? `${sel.systems} systems of ${unit.tons} tons each` : `A ${unit.tons}-ton system`}: the size that fits that load. Bigger is not better — an oversized system short-cycles, costs more and dries the air less.`);
  if (sel.chosen?.heatAtDesignBtuh && load.heatingBtuh > 0 && (unit?.kind === "heat-pump" || unit?.kind === "package")) {
    const share = Math.min(100, Math.round((sel.chosen.heatAtDesignBtuh / load.heatingBtuh) * 100));
    out.push(share >= 100 ? `On the coldest design night (${c.heatingF} °F) the heat pump alone carries the house.` : `On the coldest design night (${c.heatingF} °F) the heat pump carries about ${share}% of the heat and the ${engine.dualFuel ? "furnace" : "backup heat"} adds the rest.`);
  }
  const air = engine.airflow;
  if (air && air.verifiedBy !== "none") out.push(`Your ducts were measured against the ${n(air.targetCfm)} CFM of air this size moves${air.sizedToDucts ? " — and the size was chosen to suit them" : ""}.`);
  else if (air && m.ducts.location !== "none" && engine.job !== "ductless") out.push(`Before we install we measure that your ducts carry the ${n(air.targetCfm)} CFM of air this size moves.`);
  const pass = engine.checks.filter((x) => x.status === "pass").length;
  const verify = engine.checks.filter((x) => x.status === "verify").length;
  if (pass + verify > 0) out.push(`${pass + verify} code and safety points looked at for this house — refrigerant, efficiency rules, electrical, ${m.gas.available === false ? "" : "gas, "}permits${verify ? `: ${pass} settled, ${verify} we confirm at your home before work starts` : ""}.`);
  const open = incentivesFor(m.state).filter((r) => r.status === "active");
  if (open.length) out.push(`Ask us about ${open.map((r) => `${r.program}${r.amount ? ` (${r.amount})` : ""}`).join("; ")} — we check what is open when you sign.`);
  return out;
}

/** Under the cards: what the price is, and what the ratings are not. */
export const CUSTOMER_FOOTNOTE = "Each price is the whole job as written in the estimate, before sales tax where it applies. Efficiency figures are the manufacturers' ratings, not a promise of savings on your bill.";
