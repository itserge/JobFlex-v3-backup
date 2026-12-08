// THE JOB (2026-11-17 — owner: "if it's just a one-time job, they should understand this. Or if they want to offer the
// plan like a weekly … see the pricing, and they can adjust it as well"). The same yard is priced two ways, and the
// page shows both side by side:
//   a ONE-TIME JOB — the crew comes once and is paid once: one mowing (a third dearer than a weekly visit — a lawn
//     nobody keeps is taller and slower), one application, the mulch, the cleanup, the land clearing;
//   a REGULAR SERVICE — the season on a calendar, billed in twelve equal months. Land clearing never joins the
//     monthly bill: it is a one-time job beside the plan.
// GRAVEL AND A ROOF WASH (2026-11-20) are one-time work too — never on the monthly bill. A pressure wash of the drive
// and a moss treatment on the roof can be either: done once, or once a year on a regular service (ticked by hand).
// The contractor's own price, typed over the estimator's, wins — kept apart for each kind of job. Pure.
import type { JobType, LawnQuote, PriceMap, PricedService, ServiceId } from "./pricing";
import type { PlanVisit } from "./calendar";
import type { YardMeasures } from "./measure";

/** A one-time mowing against a weekly visit: the grass is taller, the clippings heavier. */
export const ONCE_MOW_FACTOR = 1.3;
/** Never part of the monthly bill. */
export const ONE_TIME_ONLY = new Set<ServiceId>(["clearing", "gravel", "roofWash"]);
const round5 = (n: number) => Math.round(n / 5) * 5;

/** The contractor's prices over the estimator's: the line keeps what the estimator said as `suggested`. */
export function withPrices(quote: LawnQuote, prices: PriceMap | undefined): LawnQuote {
  if (!prices || !Object.keys(prices).length) return quote;
  return {
    ...quote,
    services: quote.services.map((x) => {
      const own = prices[x.id];
      return own == null || !Number.isFinite(own) || own === x.unitPrice ? x : { ...x, unitPrice: own, suggested: x.unitPrice };
    }),
  };
}

/** The season's quote as one visit: each service once (mulch keeps its cubic yards), the mowing priced as a one-time
 *  cut, the words saying so. */
export function onceQuote(quote: LawnQuote): LawnQuote {
  return {
    ...quote,
    services: quote.services.map((x) => {
      if (x.id === "mow") {
        const k = ONCE_MOW_FACTOR;
        return { ...x, name: "One-time mowing", desc: `${x.desc.replace(/ — \d+ visits a season$/, "")} — one visit; a one-time cut is priced ${Math.round((k - 1) * 100)}% over a weekly visit (taller grass)`, unitPrice: round5(x.unitPrice * k), qty: 1, market: x.market ? { low: Math.round(x.market.low * k), high: Math.round(x.market.high * k), basis: `${x.market.basis}, a one-time cut` } : undefined };
      }
      if (x.id === "fert") return { ...x, name: "Fertilizer & weed control (one application)", desc: x.desc.replace(/^\d+ applications a year on/, "One application on"), qty: 1 };
      if (x.id === "bedWeeding") return { ...x, desc: x.desc.replace(/ — each visit it's booked$/, ""), qty: 1 };
      if (x.id === "snow") return { ...x, qty: 1 };
      return x;
    }),
  };
}

/** The yard priced for the kind of job, the contractor's own prices on top. */
export function jobQuote(season: LawnQuote, jobType: JobType, prices: Record<JobType, PriceMap> | undefined): LawnQuote {
  return withPrices(jobType === "once" ? onceQuote(season) : season, prices?.[jobType]);
}

/** Ticked to start with. A plan: the season's core and what the yard plainly needs — and the one-time work that was
 *  drawn, billed beside it. A one-time job: what was drawn — the mowing for grass, the mulch for beds, the clearing
 *  for ground to clear, the gravel, the pressure wash, the roof wash (its moss treatment is offered, not ticked). */
export function defaultPicked(services: PricedService[], jobType: JobType): Set<ServiceId> {
  const on = new Set<ServiceId>(jobType === "plan" ? ["mow", "fert", "aerate", "springCleanup", "fallCleanup", "mulch", "irrigationStart", "irrigationBlowout", "shrubs", "hedges", "snow", "clearing", "gravel", "pressureWash", "roofWash"] : ["mow", "mulch", "clearing", "gravel", "pressureWash", "roofWash"]);
  return new Set(services.filter((x) => on.has(x.id)).map((x) => x.id));
}

/** The lines of the job: a plan's visits counted from its calendar (mowing, bed weeding, the fertilizer rounds the
 *  rules left in); a one-time job's as priced. */
export function jobLines(quote: LawnQuote, chosen: Set<ServiceId>, jobType: JobType, calendar: PlanVisit[]): PricedService[] {
  const picked = quote.services.filter((x) => chosen.has(x.id));
  if (jobType === "once") return picked;
  const count = (id: ServiceId) => calendar.filter((v) => v.service === id).length;
  return picked.map((x) => (x.id === "mow" || x.id === "bedWeeding" || x.id === "fert" ? { ...x, qty: count(x.id) || x.qty } : x));
}

export type JobTotals = {
  /** Everything on the estimate. */
  total: number;
  /** A plan: the season's recurring work, and a twelfth of it a month. A one-time job: 0. */
  season: number;
  monthly: number;
  /** One-time work — the whole job, or (beside a plan) what is billed apart from the monthly. */
  oneTime: number;
  /** The mowing visit's price, when mowing is on the job. */
  perVisit: number | null;
  /** The sum of the lines the state taxes (the rate is the proposal's). */
  taxable: number;
};

const sum = (lines: PricedService[]) => lines.reduce((t, l) => t + l.unitPrice * l.qty, 0);

export function jobTotals(lines: PricedService[], jobType: JobType, taxed: (cls: PricedService["taxClass"]) => boolean): JobTotals {
  const apart = jobType === "plan" ? lines.filter((l) => ONE_TIME_ONLY.has(l.id)) : lines;
  const recurring = jobType === "plan" ? lines.filter((l) => !ONE_TIME_ONLY.has(l.id)) : [];
  const season = sum(recurring);
  const mow = lines.find((l) => l.id === "mow");
  return {
    total: sum(lines),
    season,
    monthly: Math.round((season / 12) * 100) / 100,
    oneTime: sum(apart),
    perVisit: mow ? mow.unitPrice : null,
    taxable: lines.reduce((t, l) => t + (taxed(l.taxClass) ? l.unitPrice * l.qty : 0), 0),
  };
}

/** A price as typed: dollars, never negative, to the cent — or null to go back to the estimator's. */
export function typedPrice(raw: string): number | null {
  const n = Number(raw.replace(/[^0-9.]/g, ""));
  return raw.trim() === "" || !Number.isFinite(n) ? null : Math.min(1_000_000, Math.round(n * 100) / 100);
}

/** One step up or down from a price: $5 under $200, $25 under $1,000, $50 beyond — landing on the step's multiples. */
export function stepPrice(price: number, dir: 1 | -1): number {
  const step = price < 200 ? 5 : price < 1000 ? 25 : 50;
  const next = dir > 0 ? Math.floor(price / step) * step + step : Math.ceil(price / step) * step - step;
  return Math.max(0, next);
}

/** What a lawn client's row reads (the estimator's "My clients"): the plan is running and nothing is past due
 *  (paying), running with a bill past its due date (late), sent and not answered (waiting), made and never sent
 *  (unsent), canceled or run out (stopped). */
export type LawnClientState = "paying" | "late" | "waiting" | "unsent" | "stopped";
export function lawnClientState(status: string, unpaidDue: Array<Date | null>, now: Date): LawnClientState {
  if (status === "ACTIVE") return unpaidDue.some((d) => d && d.getTime() < now.getTime()) ? "late" : "paying";
  if (status === "SENT") return "waiting";
  if (status === "DRAFT") return "unsent";
  return "stopped";
}

/** THE QUICK ESTIMATE (2026-11-17 — owner: "instead of looking into the address … if the person knows exactly … just
 *  add like a manual simple estimate. Make it smart"): the yard by three numbers, no map. What the map would have
 *  measured is taken as a plain yard has it — a lawn about as long as it is wide, three tenths of its edge along
 *  pavement, two tenths along the house, four tenths along the fence, the beds a third longer round than a square;
 *  flat, no trees in it, no house to clean gutters on. The contractor's − and + do the rest. */
export const QUICK_SIZES = {
  lawn: [2500, 5000, 10000, 21780, 43560],
  bed: [0, 200, 500, 1000],
  clear: [0, 1000, 10890, 21780, 43560],
  // 2026-11-20: a two-car drive is about 640 sq ft; a house from above 1,200–3,200.
  gravel: [0, 400, 800, 1600, 3200],
  wash: [0, 400, 800, 1600, 3200],
  roof: [0, 1200, 1800, 2400, 3200],
} as const;
export type QuickKey = keyof typeof QUICK_SIZES;
export const QUICK_KEYS: QuickKey[] = ["lawn", "bed", "clear", "gravel", "wash", "roof"];
/** `gravel`, `wash`, `roof`: absent on a quick estimate kept before 2026-11-20. */
export function quickMeasures(n: { lawn: number; bed: number; clear: number; gravel?: number; wash?: number; roof?: number }): YardMeasures {
  const whole = (v: number | undefined) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(2_000_000, Math.round(v))) : 0);
  const lawn = whole(n.lawn);
  const bed = whole(n.bed);
  const clear = whole(n.clear);
  const gravel = whole(n.gravel);
  const wash = whole(n.wash);
  const roof = whole(n.roof);
  const around = lawn > 0 ? 4 * Math.sqrt(lawn) : 0;
  const bedAround = bed > 0 ? Math.round(4 * Math.sqrt(bed) * 1.3) : 0;
  return {
    lotSqft: lawn + bed + clear + gravel + wash + roof + (lawn > 0 ? 2500 : 0),
    lawnSqft: lawn,
    lawnByZone: { front: Math.round(lawn * 0.4), back: lawn - Math.round(lawn * 0.4), side: 0 },
    bedSqft: bed,
    treeCanopySqft: 0,
    yardCanopySqft: 0,
    yardSqft: lawn + bed,
    canopyOverLawnSqft: 0,
    hardSqft: lawn > 0 ? 600 : 0,
    houseSqft: 0,
    poolSqft: 0,
    treesInLawn: 0,
    edges: { hardFt: Math.round(around * 0.3), bedFt: Math.min(bedAround, Math.round(around * 0.3)), houseFt: Math.round(around * 0.2), treeFt: 0, lotLineFt: Math.round(around * 0.4) },
    bedPerimeterFt: bedAround,
    slope: { flat: 1, moderate: 0, steep: 0, tooSteep: 0, samples: 0, source: "none" },
    frontEdge: null,
    confidence: { level: "amber", score: 60, reasons: ["Typed in, not measured"] },
    clearSqft: clear,
    gravelSqft: gravel,
    washSqft: wash,
    roofSqft: roof,
  };
}
