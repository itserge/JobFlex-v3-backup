// WOOD STUDIO · WOOD MOVEMENT (2026-11-20). Wood swells and shrinks across its grain as the air's humidity changes,
// and a top that is not given room to move splits or bows its base. The arithmetic here is the USDA Wood Handbook's
// (FPL-GTR-282, 2021) and nothing else:
//
//   · Equilibrium moisture content from relative humidity and temperature — Eq. 4-5 (the handbook's Table 4-2 was
//     calculated with it);
//   · A dimension's change across the grain, 6-14 % moisture content — Eq. 13-3:  ΔD = D × C × (MF − MI), with the
//     dimensional change coefficient C from Table 13-5 (tangential for a flat-sawn face, radial for a quartersawn one);
//   · C for a wood the table does not list — Eq. 13-2:  C = 1 / (FSP × 100 / S − FSP + 10), S the shrinkage green to
//     ovendry and FSP 30 % (22 % for western redcedar and redwood).
//
// The handbook's own caution is kept in the words: commercial lumber is rarely perfectly flat-sawn or quartersawn, so
// the flat-sawn figure "will probably overestimate width shrinkage" — which is the safe side for the slot in a
// fastener. Pure; check: qa/tests/logic/wood-movement.check.ts (Table 4-2's 70 °F row, the white fir example).

import { speciesOf, type Species } from "./species";

/** How a board was cut from the log, as its wide face shows it. */
export type Sawn = "flat" | "quarter" | "rift" | "mixed";

/** Equilibrium moisture content (percent) of wood left in air at this relative humidity (percent) and temperature (°F). */
export function emcPct(rhPct: number, tempF = 70): number {
  const h = Math.min(0.99, Math.max(0, rhPct / 100));
  const T = tempF;
  const W = 330 + 0.452 * T + 0.00415 * T * T;
  const K = 0.791 + 0.000463 * T - 0.000000844 * T * T;
  const K1 = 6.34 + 0.000775 * T - 0.0000935 * T * T;
  const K2 = 1.09 + 0.0284 * T - 0.0000904 * T * T;
  const kh = K * h;
  return (1800 / W) * (kh / (1 - kh) + (K1 * kh + 2 * K1 * K2 * kh * kh) / (1 + K1 * kh + K1 * K2 * kh * kh));
}

/** Eq. 13-2: the coefficient of a wood from its total shrinkage (percent, green to ovendry). */
export function dccFromShrinkage(shrinkPct: number, fsp = 30): number {
  if (!(shrinkPct > 0)) return 0;
  return 1 / ((fsp * 100) / shrinkPct - fsp + 10);
}

export type Coefficients = { CR: number; CT: number; from: "table" | "computed" };

/** The wood's radial and tangential coefficients: the handbook's table, else computed from its shrinkage. */
export function coefficientsOf(s: Species): Coefficients {
  if (s.CR !== null && s.CT !== null) return { CR: s.CR, CT: s.CT, from: "table" };
  return { CR: dccFromShrinkage(s.R, s.fsp), CT: dccFromShrinkage(s.T, s.fsp), from: "computed" };
}

/** The coefficient across a board's WIDTH for the way it was sawn. Flat and "mixed" take the tangential figure — the
 *  larger one, the safe side; rift takes the mean of the two. */
export function widthCoefficient(s: Species, sawn: Sawn): number {
  const c = coefficientsOf(s);
  if (sawn === "quarter") return c.CR;
  if (sawn === "rift") return (c.CR + c.CT) / 2;
  return c.CT;
}

/** Eq. 13-3. Positive = it grows. The handbook's limits are 6-14 % moisture content; `inRange` says whether both ends are inside. */
export function changeIn(dimensionIn: number, coefficient: number, mcFromPct: number, mcToPct: number): { deltaIn: number; inRange: boolean } {
  const inRange = mcFromPct >= 6 && mcFromPct <= 14 && mcToPct >= 6 && mcToPct <= 14;
  return { deltaIn: dimensionIn * coefficient * (mcToPct - mcFromPct), inRange };
}

// ── Where the piece will live ────────────────────────────────────────────────────────────────────────────────────
// The humidity swing indoors is what moves a top. These are assumptions the shop picks and can change — printed with
// every result, never hidden. Temperature is taken at 70 °F: humidity, not temperature, drives the moisture content.

export type Climate = { id: string; label: string; rhLowPct: number; rhHighPct: number; note: string };

export const CLIMATES: readonly Climate[] = [
  { id: "heated-cold", label: "Heated home, cold winters", rhLowPct: 25, rhHighPct: 60, note: "Furnace-dry air in winter, open windows in summer: the widest swing of a normal house." },
  { id: "conditioned", label: "Climate-controlled home", rhLowPct: 35, rhHighPct: 55, note: "Heating and air conditioning with a humidifier: a small swing." },
  { id: "humid", label: "Humid or coastal", rhLowPct: 45, rhHighPct: 75, note: "Damp summers, mild winters, little air conditioning." },
  { id: "dry", label: "Dry or desert", rhLowPct: 15, rhHighPct: 45, note: "Dry all year; drier still with heating." },
];

export const DEFAULT_CLIMATE = "heated-cold";

export function climateOf(id: string | null | undefined): Climate {
  return CLIMATES.find((c) => c.id === id) ?? CLIMATES[0];
}

export type SeasonalMove = {
  /** Moisture content the wood settles at in the dry and the damp season. */
  mcLowPct: number;
  mcHighPct: number;
  /** Total change of the width from the dry season to the damp one, inches. */
  totalIn: number;
  /** From the width it is built at (the shop's moisture content) down to the dry season and up to the damp one. */
  shrinkIn: number;
  swellIn: number;
  coefficient: number;
  /** Both ends inside the handbook's 6-14 % limits. */
  inRange: boolean;
  /** The coefficient came from the handbook's table, or was computed from shrinkage (imported woods). */
  from: "table" | "computed";
};

/**
 * How far a panel's width moves through the year. `builtAtMcPct` is the wood's moisture content when the panel is
 * made (a kiln-dried board acclimated in a shop is commonly 6-9 %; a pin meter says for sure). null when the wood
 * is not in the library: nothing is assumed for it.
 */
export function seasonalMove(speciesId: string | null | undefined, widthIn: number, sawn: Sawn, climate: Climate, builtAtMcPct = 8): SeasonalMove | null {
  const s = speciesOf(speciesId);
  if (!s || !(widthIn > 0)) return null;
  const mcLow = emcPct(climate.rhLowPct);
  const mcHigh = emcPct(climate.rhHighPct);
  const c = widthCoefficient(s, sawn);
  const total = changeIn(widthIn, c, mcLow, mcHigh);
  const down = changeIn(widthIn, c, builtAtMcPct, Math.min(builtAtMcPct, mcLow));
  const up = changeIn(widthIn, c, builtAtMcPct, Math.max(builtAtMcPct, mcHigh));
  return {
    mcLowPct: mcLow,
    mcHighPct: mcHigh,
    totalIn: total.deltaIn,
    shrinkIn: -down.deltaIn,
    swellIn: up.deltaIn,
    coefficient: c,
    inRange: total.inRange && builtAtMcPct >= 6 && builtAtMcPct <= 14,
    from: coefficientsOf(s).from,
  };
}

/** The slot a fastener at this distance from the fixed line needs, each way, to the next sixteenth up and never under
 *  an eighth: the panel moves about its fixed line (the middle of a top that is fastened tight along its centre). */
export function slotEachWayIn(move: SeasonalMove, widthIn: number, distanceFromFixedIn: number): number {
  if (!(widthIn > 0)) return 0.125;
  const share = Math.abs(distanceFromFixedIn) / widthIn;
  const need = Math.max(move.shrinkIn, move.swellIn) * share;
  return Math.max(0.125, Math.ceil(need * 16) / 16);
}

/** Two woods glued edge to edge in one panel (a striped top, an end-grain board): how unevenly they move, as the
 *  ratio of the larger tangential coefficient to the smaller. null when either is not in the library. */
export function moveMismatch(a: string | null | undefined, b: string | null | undefined): number | null {
  const sa = speciesOf(a);
  const sb = speciesOf(b);
  if (!sa || !sb) return null;
  const ca = coefficientsOf(sa).CT;
  const cb = coefficientsOf(sb).CT;
  if (!(ca > 0) || !(cb > 0)) return null;
  return Math.max(ca, cb) / Math.min(ca, cb);
}

/** How stable a wood is in a word, from its tangential coefficient. */
export function stabilityWord(s: Species): "very stable" | "stable" | "average" | "moves a lot" {
  const ct = coefficientsOf(s).CT;
  if (ct < 0.0019) return "very stable";
  if (ct < 0.0027) return "stable";
  if (ct < 0.0034) return "average";
  return "moves a lot";
}
