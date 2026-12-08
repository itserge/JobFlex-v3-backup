// THE ESTIMATORS' WORDS (2026-11-05, the AI Operator): what a person says about a roof, a furnace or a lawn, turned
// into the ids the engines read — pure, checked by qa/tests/logic/assistant.check.ts, no database.
import { familyOfMaterial, likeForLikeSystem, type CatalogLists, type GutterPlan, type IceWaterCoverage, type LineKind, type PkgUnit, type RoofFamily, type RoofSystem, type Underlayment } from "@/lib/roofPackage/catalog";
import type { RoofPackageSpec } from "@/lib/roofPackage/takeoff";
import type { ExistingKey } from "@/lib/publicEstimate/roof";
import type { ServiceId } from "@/lib/lawn/pricing";
import type { YardMeasures } from "@/lib/lawn/measure";

// ── the roof ──────────────────────────────────────────────────────────────────

/** The system to start from per family — the website's rule (lib/webEstimatorTrades). */
export const ROOF_SYSTEM_FOR: Record<RoofFamily, string> = { asphalt: "architectural", metal: "standing_seam", tile: "concrete_tile", shake: "cedar_shake", slate: "slate", synthetic: "synthetic_slate", "low-slope": "tpo" };

/** A system named outright ("standing seam", "3-tab", "clay tile"), most specific first. */
const SYSTEM_WORDS: Array<[RegExp, string]> = [
  [/standing.?seam/i, "standing_seam"],
  [/stone.?coated/i, "stone_coated_steel"],
  [/metal (shingle|shake)/i, "metal_shingle"],
  [/metal panel|exposed.?fastener|corrugated|r.?panel|ag.?panel/i, "metal_panel"],
  [/copper/i, "copper"],
  [/clay/i, "clay_tile"],
  [/concrete|\btile/i, "concrete_tile"],
  [/cedar shingle/i, "cedar_shingle"],
  [/shake|cedar/i, "cedar_shake"],
  [/synthetic shake|composite shake/i, "synthetic_shake"],
  [/synthetic|composite|polymer/i, "synthetic_slate"],
  [/\bslate/i, "slate"],
  [/3.?tab|three.?tab/i, "three_tab"],
  [/impact|class 4|hail/i, "impact_resistant"],
  [/designer|presidential|luxury/i, "designer"],
  [/solar shingle/i, "solar_shingle"],
  [/epdm|rubber/i, "epdm"],
  [/\bpvc\b/i, "pvc"],
  [/mod.?bit|torch/i, "mod_bit"],
  [/silicone|coating/i, "coat_silicone"],
  [/\btpo\b|membrane|flat/i, "tpo"],
];

/** The family the words mean; asphalt when they mean nothing in particular. */
export function roofFamilyFor(words: string | null): RoofFamily {
  return familyOfMaterial(words) ?? "asphalt";
}

/** The catalog system the words mean, in this book: named outright, else the family's usual one. A flat roof
 *  (the family decided by the roof, not the words) takes a membrane whatever was asked. */
export function roofSystemFor(words: string | null, family: RoofFamily, lists: CatalogLists): RoofSystem | null {
  const w = (words ?? "").toLowerCase();
  for (const [re, id] of SYSTEM_WORDS) {
    if (!re.test(w)) continue;
    const s = lists.systems.find((x) => x.id === id && (family !== "low-slope" || x.family === "low-slope"));
    if (s) return s;
  }
  return lists.systems.find((s) => s.id === ROOF_SYSTEM_FOR[family]) ?? likeForLikeSystem(family, lists) ?? lists.systems[0] ?? null;
}

// ── what a hand changes on the roof page, by voice (2026-12-07) ───────────────
// The owner: "check that the AI Operator follows everything that you can manually modify … in a roofing studio". A
// roof by voice took a material and the layers to tear off, and nothing else: "add ice and water on the whole roof",
// "fifteen percent waste", "four sheets of plywood", "new gutters" had nowhere to go. These are the roof page's own
// settings (lib/roofPackage/takeoff RoofPackageSpec), set the way the page sets them — the package then prices them
// with the company's rates, as it does for a hand.

export interface RoofOptions {
  wastePct?: number | null;
  iceWater?: IceWaterCoverage | null;
  underlayment?: string | null;
  plywoodSheets?: number | null;
  gutters?: GutterPlan | null;
  fascia?: boolean | null;
  dripEdge?: boolean | null;
  chimneys?: number | null;
  skylights?: number | null;
  permit?: number | null;
  extras?: Array<{ name: string; qty: number; unit: PkgUnit; unitPrice: number; kind: LineKind }> | null;
}
export type RoofOptionKey = keyof RoofOptions;

/** The underlayment the words mean, in this book: the company's own row by its name, else the usual words for one.
 *  null when they name none the book has. */
export function roofUnderlaymentFor(words: string | null | undefined, lists: CatalogLists): Underlayment | null {
  const w = (words ?? "").toLowerCase().replace(/\bunderlayment\b/g, "").replace(/\s+/g, " ").trim();
  if (!w) return null;
  const real = lists.underlayments.filter((u) => u.id !== "none");
  const named = real.find((u) => u.label.toLowerCase() === w) ?? (w.length >= 4 ? real.find((u) => u.label.toLowerCase().includes(w)) : undefined);
  if (named) return named;
  const usual: Array<[RegExp, string]> = [
    [/peel|stick|self.?adher/, "peel_stick"],
    [/high.?temp|premium/, "synthetic_premium"],
    [/synthetic/, "synthetic"],
    [/\b60\b|sixty|paper/, "paper60"],
    [/\b30\b|#30|thirty/, "felt30"],
    [/\b15\b|#15|fifteen|felt|tar/, "felt15"],
  ];
  for (const [re, id] of usual) {
    if (!re.test(w)) continue;
    const u = real.find((x) => x.id === id);
    if (u) return u;
  }
  return null;
}

/** The said options put on the spec, the roof page's way. `skipped`: the ones that could not be — with why, in
 *  words for the person (`notes`). A flat roof's package has no shingle parts: those are told, not set. */
export function withRoofOptions(spec0: RoofPackageSpec, o: RoofOptions, lists: CatalogLists): { spec: RoofPackageSpec; skipped: RoofOptionKey[]; notes: string[] } {
  let spec = spec0;
  const skipped: RoofOptionKey[] = [];
  const notes: string[] = [];
  const flat = spec.systemFamily === "low-slope";
  const flatOnly: string[] = [];
  /** Whether a shingle-roof setting may be set here. */
  const steep = (key: RoofOptionKey, what: string): boolean => {
    if (!flat) return true;
    skipped.push(key);
    flatOnly.push(what);
    return false;
  };
  const whole = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));
  if (o.wastePct != null) spec = { ...spec, wastePct: Math.max(0, Math.min(40, o.wastePct)) };
  if (o.iceWater != null && steep("iceWater", "ice and water shield")) spec = { ...spec, iceWater: o.iceWater };
  if (o.underlayment && steep("underlayment", "an underlayment row")) {
    const u = roofUnderlaymentFor(o.underlayment, lists);
    if (u) spec = { ...spec, underlaymentId: u.id, underlaymentName: u.label, underlaymentPerSq: u.perSq };
    else {
      skipped.push("underlayment");
      notes.push(`Your roof book has no "${o.underlayment.trim()}" underlayment — it stays ${spec.underlaymentName}.`);
    }
  }
  if (o.plywoodSheets != null) spec = { ...spec, plywoodSheets: whole(o.plywoodSheets, 0, 400), plywoodUnit: "sheet" };
  if (o.fascia != null && steep("fascia", "fascia")) spec = { ...spec, fasciaOn: o.fascia };
  if (o.dripEdge != null && steep("dripEdge", "drip edge")) spec = { ...spec, dripEdgeOn: o.dripEdge };
  if (o.gutters != null && steep("gutters", "gutter work")) {
    spec = { ...spec, gutterPlan: o.gutters };
    // (the page prices gutter work with the fascia it hangs on: with the fascia left alone there is no gutter line)
    if (o.gutters !== "none" && !spec.fasciaOn) {
      skipped.push("gutters");
      notes.push("Gutter work is priced with the fascia — with the fascia left alone there is no gutter line. Say 'replace the fascia too' to price it.");
    }
  }
  if (o.chimneys != null && steep("chimneys", "chimney flashing")) spec = { ...spec, chimneyCount: whole(o.chimneys, 0, 8) };
  if (o.skylights != null && steep("skylights", "skylight flashing")) spec = { ...spec, curbCount: whole(o.skylights, 0, 20) };
  if (o.permit != null) spec = { ...spec, permitLump: Math.max(0, Math.min(10000, Math.round(o.permit * 100) / 100)) };
  const extras = (o.extras ?? []).filter((e) => e.name.trim() && e.qty > 0);
  if (extras.length) {
    // (said again on a change, the list is the whole list: the lines the Operator added before are not doubled)
    const kept = spec.custom.filter((c) => !c.id.startsWith("op-"));
    spec = { ...spec, custom: [...kept, ...extras.slice(0, 8).map((e, i) => ({ id: `op-${i + 1}`, name: e.name.trim().slice(0, 120), qty: e.qty, unit: e.unit, unitPrice: e.unitPrice, kind: e.kind }))] };
  }
  if (flatOnly.length) notes.push(`A flat roof's package has no ${flatOnly.length > 1 ? `${flatOnly.slice(0, -1).join(", ")} or ${flatOnly[flatOnly.length - 1]}` : flatOnly[0]} — left out.`);
  return { spec, skipped, notes };
}

/** What is on the roof now, as the homeowner's range asks it; asphalt when nothing was said. */
export function roofExistingFor(words: string | null): ExistingKey {
  const w = (words ?? "").toLowerCase().trim();
  if (!w) return "asphalt";
  if (/metal|steel|standing|tin\b/.test(w)) return "metal";
  if (/tile|clay|concrete/.test(w)) return "tile";
  if (/shake|cedar|wood/.test(w)) return "shake";
  if (/flat|rubber|membrane|tpo|epdm|tar|gravel|built/.test(w)) return "flat";
  if (/asphalt|shingle|composition|architectural|3.?tab/.test(w)) return "asphalt";
  return "unsure";
}

// ── HVAC ──────────────────────────────────────────────────────────────────────

export const HVAC_JOBS = ["replace-system", "replace-outdoor", "replace-furnace", "add-ac", "heat-pump-conversion", "ductless", "water-heater"] as const;
export type HvacVoiceJob = (typeof HVAC_JOBS)[number];

/** The job in the Operator's words ("sizing a full system for …"). */
export const HVAC_JOB_WORDS: Record<HvacVoiceJob, string> = {
  "replace-system": "a full system",
  "replace-outdoor": "the outdoor unit",
  "replace-furnace": "a furnace",
  "add-ac": "adding AC",
  "heat-pump-conversion": "a heat pump conversion",
  ductless: "a ductless zone",
  "water-heater": "a water heater",
};

export const HVAC_TIERS = ["good", "better", "best"] as const;
export type HvacVoiceTier = (typeof HVAC_TIERS)[number];
/** Good / Better / Best as the catalog's rows carry them (lib/hvac/catalogView TIER_LABEL). */
export const HVAC_TIER_ID: Record<HvacVoiceTier, "value" | "mid" | "premium"> = { good: "value", better: "mid", best: "premium" };

// ── the lawn ──────────────────────────────────────────────────────────────────

export const LAWN_SERVICES: readonly ServiceId[] = ["mow", "fert", "aerate", "overseed", "dethatch", "springCleanup", "fallCleanup", "mulch", "bedWeeding", "shrubs", "hedges", "irrigationStart", "irrigationBlowout", "gutters", "snow"];

/** Ticked by default: the season's core, and what the yard plainly needs (the lawn page's rule). */
export const LAWN_USUAL: readonly ServiceId[] = ["mow", "fert", "aerate", "springCleanup", "fallCleanup", "mulch", "irrigationStart", "irrigationBlowout", "shrubs", "hedges", "snow"];

export const LAWN_SERVICE_WORDS: Record<ServiceId, string> = {
  mow: "mowing",
  fert: "fertilizer & weed control",
  aerate: "aeration",
  overseed: "overseeding",
  dethatch: "dethatching",
  springCleanup: "spring cleanup",
  fallCleanup: "fall cleanup",
  mulch: "mulch",
  bedWeeding: "bed weeding",
  shrubs: "shrub trimming",
  hedges: "hedge trimming",
  irrigationStart: "sprinkler start-up",
  irrigationBlowout: "sprinkler blowout",
  gutters: "gutter cleaning",
  snow: "snow clearing",
  clearing: "land clearing",
  gravel: "gravel",
  pressureWash: "pressure washing",
  roofWash: "roof washing",
  roofTreat: "roof moss treatment",
};

/** A yard sized from what was said ("the lawn is about 8,000 square feet"), not seen: the lawn in the usual
 *  front/back/side shares, the beds as said (else a twelfth of the lawn), a modest house, drive and walks, two
 *  trees, level ground — enough for the pricer's time study; the first visit measures it. */
export function yardFromSaid(lawnSqft: number, bedSqft: number | null): YardMeasures {
  const lawn = Math.max(200, Math.round(lawnSqft));
  const bed = Math.max(0, Math.round(bedSqft ?? lawn / 12));
  const side = Math.sqrt(lawn);
  return {
    lotSqft: Math.round(lawn * 1.8 + bed + 1600),
    lawnSqft: lawn,
    lawnByZone: { front: Math.round(lawn * 0.4), back: Math.round(lawn * 0.5), side: lawn - Math.round(lawn * 0.4) - Math.round(lawn * 0.5) },
    bedSqft: bed,
    treeCanopySqft: Math.round(lawn * 0.1),
    yardCanopySqft: Math.round(lawn * 0.1),
    naturalSqft: 0,
    yardSqft: lawn + bed + 1600,
    canopyOverLawnSqft: 0,
    hardSqft: 1200,
    houseSqft: 1600,
    poolSqft: 0,
    treesInLawn: 2,
    edges: { hardFt: 110, bedFt: Math.round(Math.sqrt(bed) * 4), houseFt: 140, treeFt: 25, lotLineFt: Math.round(side * 2) },
    bedPerimeterFt: Math.round(Math.sqrt(bed) * 4),
    slope: { flat: 1, moderate: 0, steep: 0, tooSteep: 0, samples: 0, source: "none" },
    frontEdge: null,
    confidence: { level: "amber", score: 0.5, reasons: ["The lawn's size was said, not measured — the first visit measures it."] },
  };
}

/** "8,200 sq ft" */
export const sqftWords = (n: number) => `${Math.round(n).toLocaleString("en-US")} sq ft`;
