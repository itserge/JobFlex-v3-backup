// PRICING THE YARD (2026-10-18). Lawn work is priced the way the trade prices it — by the TIME it takes a crew, from
// production rates per machine, at the company's own rate, never below its minimum stop — and every price is held up
// against what the market charges. Production rates are the industry's baseline table (SingleOps; NALP-sourced): a 21"
// push mower 12,500 / 10,000 / 7,500 sq ft an hour on easy / moderate / difficult lawns, a 36" walk-behind 25k / 22.5k /
// 20k, a 48" 35k / 31k / 27k, a 52–61" walk-behind 50k / 45k / 40k, a 52–61" rider 65k / 57.5k / 50k, a 72" rider 90k /
// 80k / 70k; string trimming 1,500 ft an hour and 60 obstacles; edging 9,000 ft hard / 4,000 soft; blowing 25,000 sq ft;
// a push spreader 43,000 sq ft; mulch by hand 2.5 cu yd; bed detail 6,000 sq ft; shrubs 15 small / 10 medium / 6 large.
// The market check is LawnStarter's (2M+ mows a year; per visit by lot size: ≤¼ acre $41–61, ¼–½ $49–69, ½–1 $59–114,
// 1–2 $99–264) scaled by the JobFlex city index — matched by the LAWN's size, not the lot's (2026-10-19: a 6-acre wooded
// lot with 4,000 sq ft of lawn is a quarter-acre mow), and the cleanups by the yard's own size and its own trees. Every
// number a company can set is in LawnSettings; the defaults are the research's middle. Pure.
//
// GRAVEL, PRESSURE WASHING, ROOF WASHING AND ROOF TREATMENT (2026-11-20 — owner: "if something needs to be regraveled
// or add gravel, like driveways or something else, that you can measure and this is where the gravel will be, and also
// pressure washing driveways. And pressure washing the roofs. And roof treatment"). Gravel is priced like mulch — the
// cubic yards the area takes at its depth (area × inches ÷ 324, a tenth over for the edges and settling), spread and
// raked at 1.5 cu yd a person-hour, the stone at the company's cost a yard with its markup, one delivery; a new layer
// (3 in and up) is compacted, which is the machine's fee. The three washes are priced the way that trade prices them —
// by the square foot, at the company's own figure — because the market does: driveways and walks $0.30–0.55 a sq ft
// (Angi / HomeAdvisor 2026; the rate eases on big areas, as HomeGuide notes), a roof $0.20–0.75 a sq ft washed (This
// Old House 2026; soft wash on shingles), a moss-prevention treatment $100–250 a roof (HomeGuide, This Old House). A
// roof is drawn from above, so its real surface is that area times its slope (a 4/12 roof 1.05, 6/12 1.12, 9/12
// 1.25); a steep roof and a second or third story slow the work and are priced for it.
import type { YardMeasures } from "./measure";
import { climateFor, mowVisits, type StateClimate } from "./season";
import { clearingWork, treeKind, type TreeCounts } from "./clearing";

export type Mower = "21" | "36" | "48" | "52wb" | "61rider" | "72rider";
export const MOWERS: Array<{ id: Mower; name: string; rate: [number, number, number] }> = [
  { id: "21", name: '21" push mower', rate: [12500, 10000, 7500] },
  { id: "36", name: '36" walk-behind', rate: [25000, 22500, 20000] },
  { id: "48", name: '48" walk-behind', rate: [35000, 31000, 27000] },
  { id: "52wb", name: '52–61" walk-behind', rate: [50000, 45000, 40000] },
  { id: "61rider", name: '52–61" zero-turn', rate: [65000, 57500, 50000] },
  { id: "72rider", name: '72" zero-turn', rate: [90000, 80000, 70000] },
];
const RATE = {
  trimFtPerHr: 1500,
  obstaclesPerHr: 60,
  edgeHardFtPerHr: 9000,
  edgeSoftFtPerHr: 4000,
  blowSqftPerHr: 25000,
  spreaderSqftPerHr: 43000,
  aerateSqftPerHr: 12000,
  dethatchSqftPerHr: 8000,
  mulchYdPerHr: 2.5,
  bedDetailSqftPerHr: 6000,
  cleanupSqftPerHr: 2000,
  shrubsPerHr: { small: 15, medium: 10, large: 6 },
  hedgeFaceSqftPerHr: 1500,
};

export type LawnSettings = {
  /** What the company bills for one person's hour on a property (crew time is people × hours). */
  ratePerPersonHour: number;
  crewSize: number;
  /** The machines the crew carries; the biggest that suits the lawn is used. */
  mowers: Mower[];
  /** Never less than this a stop. */
  minimumStop: number;
  /** Driving and unloading per stop, minutes (the whole crew rides). */
  stopMinutes: number;
  /** Materials: cost and the markup on it. */
  mulchCostPerYd: number;
  deliveryFee: number;
  fertCostPer1000: number;
  seedCostPer1000: number;
  materialMarkupPct: number;
  /** Disposal of debris from a cleanup. */
  haulFee: number;
  /** Aerator / dethatcher on the trailer: a charge a job for the machine. */
  equipmentFee: number;
  /** Driveway gravel (crushed rock), the company's cost a cubic yard. */
  gravelCostPerYd: number;
  /** Pressure washing drives, walks and patios; washing a roof; a moss treatment on a roof — dollars a square foot. */
  washPerSqft: number;
  roofWashPerSqft: number;
  roofTreatPerSqft: number;
};

export const DEFAULT_LAWN_SETTINGS: LawnSettings = {
  ratePerPersonHour: 55,
  crewSize: 2,
  mowers: ["21", "48", "61rider"],
  minimumStop: 45,
  stopMinutes: 8,
  mulchCostPerYd: 38,
  deliveryFee: 75,
  fertCostPer1000: 4.5,
  seedCostPer1000: 14,
  materialMarkupPct: 30,
  haulFee: 55,
  equipmentFee: 45,
  gravelCostPerYd: 45,
  washPerSqft: 0.4,
  roofWashPerSqft: 0.38,
  roofTreatPerSqft: 0.1,
};

/** GRAVEL: how deep it goes down. */
export type GravelDepth = 2 | 3 | 4;
export const GRAVEL_DEPTHS: GravelDepth[] = [2, 3, 4];
/** Hand work: a wheelbarrow and a rake from the pile the truck leaves. */
const GRAVEL_YD_PER_HR = 1.5;
const GRAVEL_RAKE_SQFT_PER_HR = 2500;
/** Cubic yards for an area at a depth, a tenth over, to the half yard. */
export const gravelYards = (sqft: number, depthIn: number): number => (sqft > 0 ? Math.max(0.5, Math.ceil(((sqft * depthIn) / 324) * 1.1 * 2) / 2) : 0);
/** Crushed rock weighs about 1.4 tons a cubic yard — what the quarry's ticket says. */
export const gravelTons = (yd: number): number => Math.round(yd * 1.4 * 10) / 10;

/** A ROOF: how steep it is (what the photo can't see), and how much grows on it. */
export type RoofPitch = "low" | "medium" | "steep";
export type RoofMoss = "light" | "heavy";
export const ROOF_PITCH: Record<RoofPitch, { rise: string; /** Surface over the area seen from above. */ slope: number; /** Slower, roped work. */ work: number }> = {
  low: { rise: "4/12", slope: 1.05, work: 1 },
  medium: { rise: "6/12", slope: 1.12, work: 1 },
  steep: { rise: "9/12 and up", slope: 1.25, work: 1.25 },
};
/** A roof's real surface from its outline seen from above. */
export const roofSurface = (planSqft: number, pitch: RoofPitch): number => Math.round(planSqft * ROOF_PITCH[pitch].slope);
/** A second story is a longer ladder and more hose; a third, more again. */
const storyWork = (stories: number) => (stories >= 3 ? 1.25 : stories === 2 ? 1.1 : 1);
/** A wash's price a square foot eases on a big area: full to 600 sq ft, a fifth less from 3,000 up. */
const washEase = (sqft: number) => 1 - 0.2 * Math.min(1, Math.max(0, (sqft - 600) / 2400));

export type Difficulty = "easy" | "moderate" | "difficult";

/** How hard the lawn is to mow: trees to go around, slope, and how broken up it is (edge per area). */
export function difficultyOf(m: YardMeasures): { level: Difficulty; why: string[] } {
  const why: string[] = [];
  let score = 0;
  const per1000 = m.lawnSqft > 0 ? (m.treesInLawn / m.lawnSqft) * 1000 : 0;
  if (per1000 > 1.5) {
    score += 2;
    why.push(`${m.treesInLawn} trees in the lawn`);
  } else if (m.treesInLawn >= 2) {
    score += 1;
    why.push(`${m.treesInLawn} trees to mow around`);
  }
  if (m.slope.steep > 0.2) {
    score += 2;
    why.push(`${Math.round(m.slope.steep * 100)}% of it steeper than 20%`);
  } else if (m.slope.moderate + m.slope.steep > 0.3) {
    score += 1;
    why.push("rolling ground");
  }
  const edgeFt = m.edges.hardFt + m.edges.bedFt + m.edges.houseFt + m.edges.treeFt + m.edges.lotLineFt;
  const edgePer1000 = m.lawnSqft > 0 ? (edgeFt / m.lawnSqft) * 1000 : 0;
  if (edgePer1000 > 110) {
    score += 2;
    why.push("many small pieces of lawn");
  } else if (edgePer1000 > 70) {
    score += 1;
    why.push("broken up by beds and walks");
  }
  return { level: score >= 4 ? "difficult" : score >= 2 ? "moderate" : "easy", why };
}

/** The mower that suits the lawn among those the crew has: the biggest it carries that the lawn is big enough for —
 *  a small lawn takes the push mower, a typical yard a 36–48" walk-behind (it fits a backyard gate), only a big open
 *  lawn the rider. */
export function pickMower(m: YardMeasures, have: Mower[]): Mower {
  const order: Mower[] = ["21", "36", "48", "52wb", "61rider", "72rider"];
  const owned = order.filter((x) => have.includes(x));
  if (!owned.length) return "21";
  const cap: Mower = m.lawnSqft < 1500 ? "21" : m.lawnSqft < 6000 ? "48" : m.lawnSqft < 15000 ? "61rider" : "72rider";
  const fits = owned.filter((x) => order.indexOf(x) <= order.indexOf(cap));
  return fits.length ? fits[fits.length - 1] : owned[0];
}

const money = (n: number) => Math.max(0, Math.round(n));
const round5 = (n: number) => Math.round(n / 5) * 5;

export type ServiceId =
  | "mow"
  | "fert"
  | "aerate"
  | "overseed"
  | "dethatch"
  | "springCleanup"
  | "fallCleanup"
  | "mulch"
  | "bedWeeding"
  | "shrubs"
  | "hedges"
  | "irrigationStart"
  | "irrigationBlowout"
  | "gutters"
  | "snow"
  | "clearing"
  | "gravel"
  | "pressureWash"
  | "roofWash"
  | "roofTreat";
export const SERVICE_IDS: ServiceId[] = ["mow", "fert", "aerate", "overseed", "dethatch", "springCleanup", "fallCleanup", "mulch", "bedWeeding", "shrubs", "hedges", "irrigationStart", "irrigationBlowout", "gutters", "snow", "clearing", "gravel", "pressureWash", "roofWash", "roofTreat"];

/** Units the proposal speaks. */
export type LawnUnit = "visit" | "application" | "sqft" | "cu yd" | "ea" | "ln ft" | "lot" | "push";

export type PricedService = {
  id: ServiceId;
  name: string;
  desc: string;
  /** Per visit / application / job. */
  unitPrice: number;
  unit: LawnUnit;
  /** How many a season (a mow: the season's visits; mulch: cubic yards; a cleanup: 1). */
  qty: number;
  /** The share of the price that is labour (for the proposal's lines). */
  labor: number;
  /** Person-hours a visit — for the schedule and the crew's day. */
  hours: number;
  /** What the market charges for the same, when the research has a number. */
  market?: { low: number; high: number; basis: string };
  /** The estimator's own price, when the contractor typed theirs over it (lib/lawn/job). */
  suggested?: number;
  /** Maintenance (a service), install (an improvement) or materials — sales tax treats them apart in some states. */
  taxClass: "service" | "install";
};

/** One visit and one payment, or a regular service billed by the month (2026-11-17 — owner: "if it's just a one-time
 *  job, they should understand this. Or if they want to offer the plan"). */
export type JobType = "once" | "plan";
export type PriceMap = Partial<Record<ServiceId, number>>;

/** LAND CLEARING (2026-11-17 — owner: "add option for clearing the land. Either it's brushes, small trees, they can
 *  take a look on the map and send the estimate, measure the area"). Priced like the rest, by the crew's time: a
 *  brush mower through tall grass and weeds about 5,000 sq ft a person-hour, thick brush and blackberries cut and
 *  raked about 1,500, brush with small trees (trunks under 6 in — chainsaw, limb, drag) about 600; a trailer load of
 *  debris for every 6,000 sq ft of brush or 3,000 of small trees, three quarters of a person-hour to load each. The
 *  market check is LawnLove's 2026 guide by the acre — brush removal $330–630, lightly wooded $580–2,100, heavily
 *  wooded $3,300–5,600 — shown from a quarter acre up: a smaller patch is a crew's half day, not a slice of an acre. */
/** "auto" (2026-11-17 — owner: "understand how heavy is it forested … how many trees … evaluate what needs to be
 *  done"): as the tree-height map reads the ground (lib/lawn/clearing) — the trees counted by size, the brush and
 *  the open ground measured, the work summed from them. With no map there, or a level picked by hand, the three
 *  plain levels below. The contractor's own tree count, typed, is priced on top of either. */
export type ClearLevel = "auto" | "grass" | "brush" | "trees";
export const CLEARING: Record<Exclude<ClearLevel, "auto">, { sqftPerHr: number; loadSqft: number; market: [number, number]; word: string; basis: string }> = {
  grass: { sqftPerHr: 5000, loadSqft: 0, market: [330, 630], word: "tall grass and weeds", basis: "LawnLove 2026, brush removal $330–630 an acre" },
  brush: { sqftPerHr: 1500, loadSqft: 6000, market: [580, 2100], word: "thick brush and blackberries", basis: "LawnLove 2026, lightly wooded $580–2,100 an acre" },
  trees: { sqftPerHr: 600, loadSqft: 3000, market: [2100, 5600], word: "brush with small trees (trunks under 6 in)", basis: "LawnLove 2026, $2,100–5,600 an acre, between lightly and heavily wooded" },
};

export type ServiceOptions = {
  frequency: "weekly" | "biweekly";
  /** Fertilizer and weed-control rounds a year. */
  fertRounds: number;
  mulchDepthIn: 2 | 3;
  /** Shrubs by size, hedge face (length × height), irrigation zones, the house's stories — what the photo can't see. */
  shrubs: { small: number; medium: number; large: number };
  hedgeFaceSqft: number;
  irrigationZones: number;
  stories: number;
  /** Snow: pushes a season (a contract) — 0 for none. */
  snowPushes: number;
  /** One visit, or a regular service. */
  jobType: JobType;
  /** The contractor's own prices, typed over the estimator's — kept apart for a one-time job and for a plan. */
  prices: Record<JobType, PriceMap>;
  /** What stands on the ground to clear, and whether the debris is hauled off. */
  clearing: { level: ClearLevel; haul: boolean; /** Grind the stumps out (else cut low). */ stumps: boolean; /** The contractor's own count, over the photo's; null = as read. */ trees: TreeCounts | null };
  /** Gravel: a top-up (2 in), a fresh layer (3 in) or a new drive (4 in). */
  gravelDepthIn: GravelDepth;
  /** The roof: its slope, and how much moss is on it. */
  roof: { pitch: RoofPitch; moss: RoofMoss };
};

export const DEFAULT_OPTIONS: ServiceOptions = { frequency: "weekly", fertRounds: 5, mulchDepthIn: 2, shrubs: { small: 0, medium: 0, large: 0 }, hedgeFaceSqft: 0, irrigationZones: 0, stories: 1, snowPushes: 0, jobType: "plan", prices: { once: {}, plan: {} }, clearing: { level: "auto", haul: true, stumps: false, trees: null }, gravelDepthIn: 2, roof: { pitch: "medium", moss: "light" } };

export type PricingContext = {
  measures: YardMeasures;
  settings: LawnSettings;
  options: ServiceOptions;
  /** The JobFlex city index (1 = US average) — scales the market check, and the default rate until the company sets its own. */
  locationFactor: number;
  state: string | null;
  /** The company set its own rate (else the default is scaled to the market). */
  ownRate: boolean;
};

export type LawnQuote = {
  mower: Mower;
  difficulty: { level: Difficulty; why: string[] };
  climate: StateClimate;
  visits: number;
  services: PricedService[];
  rate: number;
};

/** The company's hour, scaled to the market when it hasn't set its own. */
export const effectiveRate = (c: Pick<PricingContext, "settings" | "locationFactor" | "ownRate">) => (c.ownRate ? c.settings.ratePerPersonHour : Math.round(c.settings.ratePerPersonHour * c.locationFactor));

/** LawnStarter prices a mow by the lot; a lot's lawn runs about half of it, so the bands are read by the lawn: up to
 *  5,000 sq ft a ¼-acre lot's, 10,000 a ½-acre's, 20,000 an acre's, 43,560 a 1–2 acre lot's — and a bigger lawn than
 *  that, the 1–2 acre band scaled by its acres. */
export function mowBand(lawnSqft: number): { band: [number, number]; lotWord: string } {
  if (lawnSqft <= 5000) return { band: [41, 61], lotWord: "lot up to ¼ acre" };
  if (lawnSqft <= 10000) return { band: [49, 69], lotWord: "¼–½ acre lot" };
  if (lawnSqft <= 20000) return { band: [59, 114], lotWord: "½–1 acre lot" };
  const k = Math.max(1, lawnSqft / 43560);
  return { band: [Math.round(99 * k), Math.round(264 * k)], lotWord: k > 1 ? `lot with ${(lawnSqft / 43560).toFixed(1)} acres of lawn` : "1–2 acre lot" };
}

/** The share of the yard (lawn, beds and the crowns over and beside them) under trees — what slows a leaf cleanup.
 *  Estimates measured before 2026-10-19 have only the whole lot's canopy. */
export function yardCanopyShare(m: Pick<YardMeasures, "lawnSqft" | "bedSqft" | "treeCanopySqft" | "lotSqft" | "yardCanopySqft">): number {
  if (m.yardCanopySqft == null) return m.lotSqft ? m.treeCanopySqft / m.lotSqft : 0;
  const ground = m.lawnSqft + m.bedSqft + m.yardCanopySqft;
  return ground ? Math.min(0.85, m.yardCanopySqft / ground) : 0;
}

export function priceYard(ctx: PricingContext): LawnQuote {
  const { measures: m, settings: s, options: o } = ctx;
  const rate = effectiveRate(ctx);
  const mk = 1 + s.materialMarkupPct / 100;
  const stopHrs = (s.stopMinutes / 60) * s.crewSize;
  const diff = difficultyOf(m);
  const di = diff.level === "easy" ? 0 : diff.level === "moderate" ? 1 : 2;
  const mower = pickMower(m, s.mowers);
  const mowRate = MOWERS.find((x) => x.id === mower)!.rate[di];
  const slopeK = 1 + m.slope.moderate * 0.15 + m.slope.steep * 0.35;
  const climate = climateFor(ctx.state);
  const visits = mowVisits(climate, o.frequency);
  const lf = ctx.locationFactor;
  const out: PricedService[] = [];
  const push = (p: PricedService) => {
    if (p.qty > 0 && p.unitPrice > 0) out.push(p);
  };

  // Mowing: mow, string-trim the house, trees and fence lines, edge the pavement, blow the hard surfaces off.
  if (m.lawnSqft > 0) {
    const mowH = (m.lawnSqft / mowRate) * slopeK;
    const trimH = (m.edges.houseFt + m.edges.treeFt + m.edges.lotLineFt + m.edges.bedFt * 0.5) / RATE.trimFtPerHr + m.treesInLawn / RATE.obstaclesPerHr;
    const edgeH = m.edges.hardFt / RATE.edgeHardFtPerHr;
    const blowH = Math.min(m.hardSqft, 4000) / RATE.blowSqftPerHr;
    const hours = mowH + trimH + edgeH + blowH + stopHrs;
    const price = Math.max(s.minimumStop, round5(hours * rate));
    const { band, lotWord } = mowBand(m.lawnSqft);
    push({
      id: "mow",
      name: o.frequency === "weekly" ? "Weekly mowing" : "Every-other-week mowing",
      desc: `Mow ${m.lawnSqft.toLocaleString("en-US")} sq ft (${MOWERS.find((x) => x.id === mower)!.name}), string-trim along the house, trees and fence lines, edge ${m.edges.hardFt} ft of walks and drive, blow the hard surfaces clean — ${visits} visits a season`,
      unitPrice: price,
      unit: "visit",
      qty: visits,
      labor: 0.92,
      hours: Math.round(hours * 100) / 100,
      market: { low: money(band[0] * lf), high: money(band[1] * lf), basis: `LawnStarter, a ${lotWord} (that much lawn), at this city's index` },
      taxClass: "service",
    });
  }
  // Fertilizer and weed control: per application, by the thousand square feet.
  if (m.lawnSqft > 0 && o.fertRounds > 0) {
    const hours = m.lawnSqft / RATE.spreaderSqftPerHr + 0.25 + stopHrs / s.crewSize;
    const price = Math.max(s.minimumStop, round5(hours * rate + (m.lawnSqft / 1000) * s.fertCostPer1000 * mk));
    push({
      id: "fert",
      name: "Fertilizer & weed control",
      desc: `${o.fertRounds} applications a year on ${m.lawnSqft.toLocaleString("en-US")} sq ft — slow-release feeding, pre-emergent for crabgrass in spring, broadleaf weeds spot-treated`,
      unitPrice: price,
      unit: "application",
      qty: o.fertRounds,
      labor: 0.45,
      hours: Math.round(hours * 100) / 100,
      market: { low: money(50 * lf), high: money(100 * lf), basis: "Fixr 2025, per visit in a program" },
      taxClass: "service",
    });
  }
  // Core aeration, and overseeding behind it.
  if (m.lawnSqft > 0) {
    const hours = m.lawnSqft / RATE.aerateSqftPerHr + 0.3 + stopHrs / s.crewSize;
    const price = round5(Math.max(85 * lf, hours * rate + s.equipmentFee));
    push({
      id: "aerate",
      name: "Core aeration",
      desc: `Core-aerate ${m.lawnSqft.toLocaleString("en-US")} sq ft, two passes on compacted ground; sprinkler heads flagged first`,
      unitPrice: price,
      unit: "lot",
      qty: 1,
      labor: 0.7,
      hours: Math.round(hours * 100) / 100,
      market: { low: money(((m.lawnSqft / 10000) * 120 + 20) * lf), high: money(((m.lawnSqft / 10000) * 175 + 40) * lf), basis: "HomeAdvisor, $120–175 per 10,000 sq ft" },
      taxClass: "service",
    });
    const seedH = m.lawnSqft / RATE.spreaderSqftPerHr + 0.2;
    push({
      id: "overseed",
      name: "Overseeding",
      desc:
        climate.zone !== "warm"
          ? `Seed spread behind the aerator over ${m.lawnSqft.toLocaleString("en-US")} sq ft, the grass the lawn has (${climate.grasses})`
          : climate.grasses.toLowerCase().startsWith("bermuda")
            ? `Winter rye overseeded into ${m.lawnSqft.toLocaleString("en-US")} sq ft of bermuda in October, for a green winter`
            : `Bare spots patched in spring — St. Augustine and centipede with plugs or sod, seed only where the grass takes it`,
      unitPrice: round5(seedH * rate + (m.lawnSqft / 1000) * s.seedCostPer1000 * mk),
      unit: "lot",
      qty: 1,
      labor: 0.35,
      hours: Math.round(seedH * 100) / 100,
      taxClass: "service",
    });
    const dH = m.lawnSqft / RATE.dethatchSqftPerHr + 0.3;
    push({
      id: "dethatch",
      name: "Dethatching",
      desc: "Power-rake the thatch out and haul it away",
      unitPrice: round5(dH * rate + s.equipmentFee + s.haulFee * 0.5),
      unit: "lot",
      qty: 1,
      labor: 0.75,
      hours: Math.round(dH * 100) / 100,
      market: { low: money(((m.lawnSqft / 1000) * 10) * lf), high: money(((m.lawnSqft / 1000) * 30) * lf), basis: "Angi, $10–30 per 1,000 sq ft" },
      taxClass: "service",
    });
  }
  // Cleanups: the whole yard (lawn and beds), slower the more trees drop leaves on it — the trees over and beside the
  // yard, not the woods beyond it.
  const yard = m.lawnSqft + m.bedSqft;
  if (yard > 0) {
    const canopy = yardCanopyShare(m);
    const springH = (yard / RATE.cleanupSqftPerHr) * (1 + canopy * 1.5) + stopHrs;
    const fallH = (yard / RATE.cleanupSqftPerHr) * (1 + canopy * 3) + stopHrs;
    const acres = yard / 43560;
    push({ id: "springCleanup", name: "Spring cleanup", desc: "Winter debris raked out of the lawn and beds, beds tidied, the first cut's height set", unitPrice: Math.max(s.minimumStop * 2, round5(springH * rate + s.haulFee)), unit: "lot", qty: 1, labor: 0.85, hours: Math.round(springH * 100) / 100, market: { low: money(Math.max(150, acres * 900) * lf), high: money(Math.max(250, acres * 1600) * lf * (1 + canopy * 0.5)), basis: `Jobber, a ¼-acre yard $225–400${canopy >= 0.2 ? ", more under trees" : ""}` }, taxClass: "service" });
    push({ id: "fallCleanup", name: "Fall leaf cleanup", desc: `Leaves blown and mulched or hauled from the lawn and beds — ${Math.round(canopy * 100)}% of the yard is under or beside trees`, unitPrice: Math.max(s.minimumStop * 2, round5(fallH * rate + s.haulFee)), unit: "lot", qty: 1, labor: 0.85, hours: Math.round(fallH * 100) / 100, market: { low: money(Math.max(70, acres * 400) * lf), high: money(Math.max(200, acres * 1000) * lf * (1 + canopy * 1.5)), basis: `HomeAdvisor, $400–1,000 an acre of yard${canopy >= 0.2 ? ", the top end raised for the trees over it" : ""}` }, taxClass: "service" });
  }
  // Mulch: cubic yards = bed area × depth ÷ 324, plus 10% for settling and edges; the beds re-edged.
  if (m.bedSqft > 0) {
    const yd = Math.ceil(((m.bedSqft * o.mulchDepthIn) / 324) * 1.1 * 2) / 2;
    const hours = yd / RATE.mulchYdPerHr + m.bedPerimeterFt / RATE.edgeSoftFtPerHr;
    const perYd = round5((hours * rate) / yd + s.mulchCostPerYd * mk);
    push({
      id: "mulch",
      name: `Mulch, ${o.mulchDepthIn}" deep`,
      desc: `${yd} cu yd over ${m.bedSqft.toLocaleString("en-US")} sq ft of beds, beds edged (${m.bedPerimeterFt} ft), weeds pulled first; delivery ${s.deliveryFee ? `$${s.deliveryFee}` : "included"}`,
      unitPrice: perYd,
      unit: "cu yd",
      qty: yd,
      labor: 0.55,
      hours: Math.round(hours * 100) / 100,
      market: { low: money(35 * lf), high: money(170 * lf), basis: "HomeAdvisor 2026, installed per cu yd" },
      taxClass: "install",
    });
    const wH = m.bedSqft / RATE.bedDetailSqftPerHr + 0.1;
    push({ id: "bedWeeding", name: "Bed weeding & detail", desc: `Weeds pulled and beds tidied, ${m.bedSqft.toLocaleString("en-US")} sq ft — each visit it's booked`, unitPrice: Math.max(25, round5(wH * rate)), unit: "visit", qty: Math.max(1, Math.round(visits / 4)), labor: 0.95, hours: Math.round(wH * 100) / 100, taxClass: "service" });
  }
  const shrubCount = o.shrubs.small + o.shrubs.medium + o.shrubs.large;
  if (shrubCount > 0) {
    const hours = o.shrubs.small / RATE.shrubsPerHr.small + o.shrubs.medium / RATE.shrubsPerHr.medium + o.shrubs.large / RATE.shrubsPerHr.large + 0.2;
    push({ id: "shrubs", name: "Shrub trimming", desc: `${o.shrubs.small} small, ${o.shrubs.medium} medium and ${o.shrubs.large} large shrubs shaped, clippings hauled`, unitPrice: round5(hours * rate + s.haulFee * 0.5), unit: "lot", qty: 1, labor: 0.9, hours: Math.round(hours * 100) / 100, market: { low: money(shrubCount * 5 * lf), high: money(shrubCount * 20 * lf), basis: "Jobber, $5–20 a bush" }, taxClass: "service" });
  }
  if (o.hedgeFaceSqft > 0) {
    const hours = o.hedgeFaceSqft / RATE.hedgeFaceSqftPerHr + 0.25;
    push({ id: "hedges", name: "Hedge trimming", desc: `${o.hedgeFaceSqft} sq ft of hedge face (both sides and the top) sheared, clippings hauled`, unitPrice: round5(hours * rate + s.haulFee * 0.5), unit: "lot", qty: 1, labor: 0.9, hours: Math.round(hours * 100) / 100, taxClass: "service" });
  }
  if (o.irrigationZones > 0) {
    const z = o.irrigationZones;
    const blow = z <= 2 ? [50, 85] : z <= 4 ? [80, 100] : z <= 6 ? [100, 135] : [150, 235];
    push({ id: "irrigationStart", name: "Sprinkler start-up", desc: `${z} zones turned on, heads checked and aimed, the controller set to the season`, unitPrice: round5(((blow[0] + blow[1]) / 2) * lf), unit: "lot", qty: 1, labor: 0.8, hours: 0.15 * z + 0.3, market: { low: money(50 * lf), high: money(150 * lf), basis: "start-up $50–150" }, taxClass: "service" });
    push({ id: "irrigationBlowout", name: "Sprinkler winterization (blowout)", desc: `${z} zones blown out with compressed air before the first freeze, the backflow drained`, unitPrice: round5(((blow[0] + blow[1]) / 2) * lf), unit: "lot", qty: 1, labor: 0.8, hours: 0.12 * z + 0.3, market: { low: money(blow[0] * lf), high: money(blow[1] * lf), basis: `LawnStarter, ${z} zones` }, taxClass: "service" });
  }
  // Gutters: the house's outline is the gutter line (from the footprint); the stories set the ladder.
  if (m.houseSqft > 0) {
    const gutterFt = Math.round(Math.sqrt(m.houseSqft) * 4 * 1.05);
    const perFt = o.stories >= 3 ? 1.75 : o.stories === 2 ? 1.4 : 1.1;
    push({ id: "gutters", name: "Gutter cleaning", desc: `About ${gutterFt} ft of gutter on a ${o.stories}-story house, downspouts flushed`, unitPrice: Math.max(s.minimumStop * 2, round5(gutterFt * perFt * lf)), unit: "lot", qty: 1, labor: 0.9, hours: Math.round((gutterFt / 120) * 100) / 100, market: { low: money(gutterFt * (o.stories >= 2 ? 1 : 0.95) * lf), high: money(gutterFt * (o.stories >= 2 ? 1.85 : 1.25) * lf), basis: "HomeAdvisor, per linear foot" }, taxClass: "service" });
  }
  // Snow: the driveway and walks (the hard surfaces in the lot) cleared a push at a time.
  if (o.snowPushes > 0 && m.hardSqft > 0) {
    const area = Math.min(m.hardSqft, 6000);
    const per = Math.max(45 * lf, round5((35 + area * 0.03) * lf));
    push({ id: "snow", name: "Snow clearing", desc: `Driveway and walks (about ${area.toLocaleString("en-US")} sq ft) cleared after each snowfall of 2" or more; salt billed apart`, unitPrice: per, unit: "push", qty: o.snowPushes, labor: 0.85, hours: area / 3000 + 0.2, market: { low: money(45 * lf), high: money(160 * lf), basis: "LawnStarter 2025, per visit" }, taxClass: "service" });
  }
  // Land clearing: the ground drawn to clear, by what stands on it. A one-time job, never a plan's visit.
  const clearSqft = m.clearSqft ?? 0;
  if (clearSqft > 0) {
    const acres = clearSqft / 43560;
    const sq = clearSqft.toLocaleString("en-US");
    const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
    // As the height map reads it (when it is asked and there is one); the contractor's own count over either.
    const read = o.clearing.level === "auto" ? (m.clearing ?? null) : null;
    const level = o.clearing.level === "auto" ? "brush" : o.clearing.level;
    const counts = o.clearing.trees ?? read?.trees ?? null;
    if (read || counts) {
      // The ground: the read's own shares, held to the area as drawn; or the level picked, over all of it.
      const f = read && read.sqft > 0 ? clearSqft / read.sqft : 1;
      const ground = read ? { openSqft: read.openSqft * f, brushSqft: read.brushSqft * f, canopySqft: read.canopySqft * f } : level === "grass" ? { openSqft: clearSqft, brushSqft: 0, canopySqft: 0 } : { openSqft: 0, brushSqft: clearSqft, canopySqft: 0 };
      const trees = counts ?? { small: 0, medium: 0, large: 0 };
      const work = clearingWork(ground, trees, o.clearing);
      const n = trees.small + trees.medium + trees.large;
      const hours = work.hours + stopHrs;
      const price = Math.max(s.minimumStop * 2, round5(hours * rate + work.machines * s.equipmentFee + work.loads * s.haulFee + work.stumpDollars * lf));
      const parts = [trees.small ? `${trees.small} small under 25 ft` : "", trees.medium ? `${trees.medium} medium 25–60 ft` : "", trees.large ? `${trees.large} large over 60 ft` : ""].filter(Boolean);
      const kind = read ? treeKind(read.needles) : null;
      const wooded = read ? { open: "open ground", light: "lightly wooded", moderate: "moderately wooded", heavy: "heavily wooded" }[read.density] : "";
      const range = read ? ({ open: [330, 630], light: [580, 2100], moderate: [2100, 3300], heavy: [3300, 5600] } as const)[read.density] : CLEARING[level].market;
      push({
        id: "clearing",
        name: "Land clearing",
        desc: [
          `Clear ${sq} sq ft${read ? ` — ${wooded}, ${Math.round(read.cover * 100)}% under trees` : ` of ${CLEARING[level].word}`}`,
          n ? `about ${plural(n, "tree")} (${parts.join(", ")}${kind ? `; ${kind === "needles" ? "mostly evergreen" : kind === "leaves" ? "mostly leafy" : "evergreen and leafy mixed"}` : ""}) felled, limbed and bucked` : "",
          ground.brushSqft + ground.canopySqft > 0 ? `${Math.round(ground.brushSqft + ground.canopySqft).toLocaleString("en-US")} sq ft of brush and undergrowth cut` : "the grass and weeds mown down",
          work.loads ? `debris loaded and hauled away (about ${plural(work.loads, "trailer load")})` : "debris chipped or piled on site",
          work.stumps ? `${plural(work.stumps, "stump")} ground out` : n ? "stumps cut low, not ground out" : "",
          read?.nearBuilding ? `${plural(read.nearBuilding, "tree")} within reach of a building taken down in sections` : "",
          trees.large ? `the large ${trees.large === 1 ? "tree" : "trees"} felled by a tree crew` : "",
        ]
          .filter(Boolean)
          .join("; "),
        unitPrice: price,
        unit: "lot",
        qty: 1,
        labor: 0.8,
        hours: Math.round(hours * 100) / 100,
        ...(clearSqft >= 10890 ? { market: { low: money(acres * range[0] * lf), high: money(acres * range[1] * lf), basis: read ? `LawnLove 2026, ${wooded} land $${range[0].toLocaleString("en-US")}–${range[1].toLocaleString("en-US")} an acre` : CLEARING[level].basis } } : {}),
        taxClass: "service",
      });
    } else {
      const c = CLEARING[level];
      const loads = o.clearing.haul && c.loadSqft ? Math.ceil(clearSqft / c.loadSqft) : 0;
      const hours = clearSqft / c.sqftPerHr + loads * 0.75 + stopHrs;
      const price = Math.max(s.minimumStop * 2, round5(hours * rate + (level === "grass" ? 0 : s.equipmentFee) + loads * s.haulFee));
      push({
        id: "clearing",
        name: "Land clearing",
        desc: `Clear ${sq} sq ft of ${c.word}: cut to the ground, ${loads ? `loaded and hauled away (${plural(loads, "trailer load")})` : level === "grass" ? "mulched where it falls" : "piled on site"}; stumps cut low, not ground out`,
        unitPrice: price,
        unit: "lot",
        qty: 1,
        labor: 0.8,
        hours: Math.round(hours * 100) / 100,
        ...(clearSqft >= 10890 ? { market: { low: money(acres * c.market[0] * lf), high: money(acres * c.market[1] * lf), basis: c.basis } } : {}),
        taxClass: "service",
      });
    }
  }
  // The washes' and the roof's per-square-foot figures: the company's own as set, else the default at this city's index.
  const own = (dollars: number) => (ctx.ownRate ? dollars : dollars * lf);
  const sqw = (n: number) => Math.round(n).toLocaleString("en-US");
  // Gravel: the cubic yards the area takes at its depth, spread and raked; a new layer compacted.
  const gravelSqft = m.gravelSqft ?? 0;
  if (gravelSqft > 0) {
    const depth = o.gravelDepthIn;
    const yd = gravelYards(gravelSqft, depth);
    const compact = depth >= 3;
    const hours = yd / GRAVEL_YD_PER_HR + gravelSqft / GRAVEL_RAKE_SQFT_PER_HR + stopHrs;
    const price = Math.max(s.minimumStop * 3, round5(hours * rate + yd * s.gravelCostPerYd * mk + s.deliveryFee + (compact ? s.equipmentFee : 0)));
    // The market's $1–3 a square foot is a new 4-inch drive; a thinner layer in proportion.
    const k = depth / 4;
    push({
      id: "gravel",
      name: depth === 2 ? "Gravel top-up, 2 in" : `Gravel, ${depth} in deep`,
      desc: `${yd} cu yd (about ${gravelTons(yd)} tons) of crushed rock over ${sqw(gravelSqft)} sq ft, ${depth} in deep — delivered, spread and raked to grade${compact ? ", then compacted" : ""}; ${depth === 2 ? "a top-up over the gravel that is there" : "weeds and soft spots dealt with first"}`,
      unitPrice: price,
      unit: "lot",
      qty: 1,
      labor: Math.min(0.9, Math.max(0.1, Math.round(((hours * rate) / price) * 100) / 100)),
      hours: Math.round(hours * 100) / 100,
      market: { low: money(gravelSqft * 1 * k * lf), high: money(gravelSqft * 3 * k * lf), basis: `Angi / LawnStarter 2026, a gravel drive $1–3 a sq ft installed at 4 in${depth === 4 ? "" : `; ${depth} in in proportion`}` },
      taxClass: "install",
    });
  }
  // Pressure washing: the paving drawn — a surface cleaner on the flat, the wand along the edges, rinsed down.
  const washSqft = m.washSqft ?? 0;
  if (washSqft > 0) {
    const hours = washSqft / 1000 + 0.5 + stopHrs / s.crewSize;
    push({
      id: "pressureWash",
      name: "Pressure washing",
      desc: `${sqw(washSqft)} sq ft of driveway, walks and paving pressure washed — a surface cleaner on the flat, the edges and joints by wand, rinsed down; plants and doors kept clear of the spray`,
      unitPrice: round5(Math.max(s.minimumStop * 2.5, washSqft * own(s.washPerSqft) * washEase(washSqft))),
      unit: "lot",
      qty: 1,
      labor: 0.85,
      hours: Math.round(hours * 100) / 100,
      market: { low: money(washSqft * 0.3 * lf), high: money(washSqft * 0.55 * lf), basis: "Angi / HomeAdvisor 2026, a driveway $0.30–0.55 a sq ft" },
      taxClass: "service",
    });
  }
  // The roof: washed, and treated against moss. Drawn from above; the slope makes it bigger, the stories and the
  // slope make it slower.
  const roofPlan = m.roofSqft ?? 0;
  if (roofPlan > 0) {
    const pitch = ROOF_PITCH[o.roof.pitch];
    const roof = roofSurface(roofPlan, o.roof.pitch);
    const work = pitch.work * storyWork(o.stories);
    const heavy = o.roof.moss === "heavy";
    const how = `${o.stories}-story, ${pitch.rise} slope`;
    const washH = (roof / (heavy ? 350 : 500)) * work + 1;
    push({
      id: "roofWash",
      name: "Roof washing",
      desc: `${sqw(roof)} sq ft of roof (${how}) washed — ${heavy ? "the heavy moss brushed and washed off" : "moss, algae and dirt washed off"} at a pressure the roofing takes (soft wash on shingles), the wash-off rinsed from the walls, gutters and walks`,
      unitPrice: Math.max(s.minimumStop * 5, round5(roof * own(s.roofWashPerSqft) * (heavy ? 1.4 : 1) * work * washEase(roof))),
      unit: "lot",
      qty: 1,
      labor: 0.85,
      hours: Math.round(washH * 100) / 100,
      market: { low: money(roof * 0.2 * lf), high: money(roof * 0.75 * lf), basis: "This Old House 2026, roof cleaning $0.20–0.75 a sq ft" },
      taxClass: "service",
    });
    const treatH = (roof / 2000) * work + 0.5;
    const size = Math.max(1, roof / 2000);
    push({
      id: "roofTreat",
      name: "Roof moss treatment",
      desc: `A moss and algae treatment applied over ${sqw(roof)} sq ft of roof (${how}) — it works with the rain over the following weeks and keeps new growth off; the plants below rinsed`,
      unitPrice: Math.max(s.minimumStop * 3, round5(roof * own(s.roofTreatPerSqft) * work)),
      unit: "lot",
      qty: 1,
      labor: 0.6,
      hours: Math.round(treatH * 100) / 100,
      market: { low: money(100 * size * lf), high: money(250 * size * lf), basis: `HomeGuide / This Old House, a moss-prevention treatment $100–250 a roof${size > 1 ? ", scaled to this roof" : ""}` },
      taxClass: "service",
    });
  }
  return { mower, difficulty: diff, climate, visits, services: out, rate };
}

const clampNum = (v: unknown, lo: number, hi: number, d: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};

/** A company's lawn rates from anything (a form, a stored row), every number held to sense. */
export function cleanLawnSettings(raw: unknown): LawnSettings {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_LAWN_SETTINGS;
  const mowers = Array.isArray(o.mowers) ? (o.mowers.filter((m) => MOWERS.some((x) => x.id === m)) as Mower[]) : d.mowers;
  return {
    ratePerPersonHour: clampNum(o.ratePerPersonHour, 15, 400, d.ratePerPersonHour),
    crewSize: Math.round(clampNum(o.crewSize, 1, 8, d.crewSize)),
    mowers: mowers.length ? mowers : d.mowers,
    minimumStop: clampNum(o.minimumStop, 0, 1000, d.minimumStop),
    stopMinutes: clampNum(o.stopMinutes, 0, 120, d.stopMinutes),
    mulchCostPerYd: clampNum(o.mulchCostPerYd, 0, 400, d.mulchCostPerYd),
    deliveryFee: clampNum(o.deliveryFee, 0, 1000, d.deliveryFee),
    fertCostPer1000: clampNum(o.fertCostPer1000, 0, 100, d.fertCostPer1000),
    seedCostPer1000: clampNum(o.seedCostPer1000, 0, 200, d.seedCostPer1000),
    materialMarkupPct: clampNum(o.materialMarkupPct, 0, 300, d.materialMarkupPct),
    haulFee: clampNum(o.haulFee, 0, 1000, d.haulFee),
    equipmentFee: clampNum(o.equipmentFee, 0, 1000, d.equipmentFee),
    // Rates saved before 2026-11-20 carry none of these: the defaults.
    gravelCostPerYd: clampNum(o.gravelCostPerYd, 0, 500, d.gravelCostPerYd),
    washPerSqft: clampNum(o.washPerSqft, 0.01, 10, d.washPerSqft),
    roofWashPerSqft: clampNum(o.roofWashPerSqft, 0.01, 10, d.roofWashPerSqft),
    roofTreatPerSqft: clampNum(o.roofTreatPerSqft, 0.01, 10, d.roofTreatPerSqft),
  };
}

export function cleanOptions(raw: unknown): ServiceOptions {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_OPTIONS;
  const sh = (o.shrubs && typeof o.shrubs === "object" ? o.shrubs : {}) as Record<string, unknown>;
  return {
    frequency: o.frequency === "biweekly" ? "biweekly" : "weekly",
    fertRounds: Math.round(clampNum(o.fertRounds, 0, 10, d.fertRounds)),
    mulchDepthIn: o.mulchDepthIn === 3 ? 3 : 2,
    shrubs: { small: Math.round(clampNum(sh.small, 0, 500, 0)), medium: Math.round(clampNum(sh.medium, 0, 500, 0)), large: Math.round(clampNum(sh.large, 0, 500, 0)) },
    hedgeFaceSqft: Math.round(clampNum(o.hedgeFaceSqft, 0, 100000, 0)),
    irrigationZones: Math.round(clampNum(o.irrigationZones, 0, 60, 0)),
    stories: Math.round(clampNum(o.stories, 1, 4, d.stories)),
    snowPushes: Math.round(clampNum(o.snowPushes, 0, 60, 0)),
    jobType: o.jobType === "once" ? "once" : "plan",
    prices: { once: cleanPrices((o.prices as Record<string, unknown> | undefined)?.once), plan: cleanPrices((o.prices as Record<string, unknown> | undefined)?.plan) },
    clearing: (() => {
      const c = (o.clearing && typeof o.clearing === "object" ? o.clearing : {}) as Record<string, unknown>;
      const t = (c.trees && typeof c.trees === "object" ? c.trees : null) as Record<string, unknown> | null;
      const n = (v: unknown) => Math.round(clampNum(v, 0, 5000, 0));
      return { level: c.level === "grass" || c.level === "trees" || c.level === "brush" ? c.level : "auto", haul: c.haul !== false, stumps: c.stumps === true, trees: t ? { small: n(t.small), medium: n(t.medium), large: n(t.large) } : null };
    })(),
    gravelDepthIn: o.gravelDepthIn === 3 ? 3 : o.gravelDepthIn === 4 ? 4 : 2,
    roof: (() => {
      const r = (o.roof && typeof o.roof === "object" ? o.roof : {}) as Record<string, unknown>;
      return { pitch: r.pitch === "low" || r.pitch === "steep" ? r.pitch : "medium", moss: r.moss === "heavy" ? "heavy" : "light" };
    })(),
  };
}

/** The contractor's own prices off the wire: known services only, a price a job could carry. */
function cleanPrices(raw: unknown): PriceMap {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out: PriceMap = {};
  for (const id of SERVICE_IDS) {
    const n = typeof o[id] === "number" ? (o[id] as number) : NaN;
    if (Number.isFinite(n) && n >= 0 && n <= 1_000_000) out[id] = Math.round(n * 100) / 100;
  }
  return out;
}
