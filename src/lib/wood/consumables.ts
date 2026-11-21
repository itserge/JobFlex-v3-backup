// WOOD STUDIO · GLUES, FINISHES AND EPOXIES (2026-11-20). The waits a build plan schedules — how long a glue-up stays
// clamped, how long a coat dries before the next, how deep one epoxy pour may be and how long before the next — come
// from the makers' own data sheets and instructions, read on 2026-11-20. Each product keeps its link and the line as
// printed, and the studio shows them beside the plan. Where a maker prints a range the plan takes the safe side (the
// longer wait, the shallower pour); where a maker prints nothing the field is null and the plan says "the maker
// prints no time — your own". Prices are NOT here: the shop enters what it pays (./money).

export type Source = { url: string; printed: string };

// ── Glues ────────────────────────────────────────────────────────────────────────────────────────────────────────

export type Glue = {
  id: string;
  name: string;
  /** Open time (spread to joint closed), minutes, as printed at 70 °F / 50 % RH. */
  openMin: [number, number] | null;
  /** Total assembly time (spread to clamped), minutes. */
  assemblyMin: [number, number] | null;
  /** Clamp an unstressed joint this long (minutes, the maker's range). */
  clampMin: [number, number] | null;
  /** A stressed joint (a bent lamination, a joint pulled closed) stays clamped this long; and no joint is stressed (machined, loaded) before this. Hours. */
  stressedClampH: number | null;
  noStressH: number | null;
  minTempF: number | null;
  water: string;
  /** What the maker says about food contact, word for word; null when it says nothing. */
  food: string | null;
  /** Square feet per gallon of glue line (the maker's minimum spread). */
  sqFtPerGal: number | null;
  source: Source;
  clampSource: Source | null;
};

const TITEBOND_CLAMP: Source = {
  url: "https://www.titebond.com/resources/use/glues/faqs",
  printed: "For most of our wood glues, we recommend clamping an unstressed joint for thirty minutes to an hour. Stressed joints need to be clamped for 24 hours. We recommend not stressing the new joint for at least 24 hours.",
};

export const GLUES: readonly Glue[] = [
  {
    id: "titebond-3", name: "Titebond III Ultimate", openMin: [8, 10], assemblyMin: [20, 25], clampMin: [30, 60], stressedClampH: 24, noStressH: 24, minTempF: 47,
    water: "Passes ANSI/HPVA Type I water resistance", food: "U.S. FDA approved for indirect food contact (cutting boards)", sqFtPerGal: 250,
    source: { url: "https://www.titebond.com/print/product/e8d40b45-0ab3-49f7-8a9c-b53970f736af", printed: "Open assembly time 8-10 minutes; total assembly time 20-25 minutes (70°F./50%RH); above 47°F; approximately 6 mils or 250 square feet per gallon" },
    clampSource: TITEBOND_CLAMP,
  },
  {
    id: "titebond-2", name: "Titebond II Premium", openMin: [3, 5], assemblyMin: [10, 15], clampMin: [30, 60], stressedClampH: 24, noStressH: 24, minTempF: 55,
    water: "Passes ANSI Type II water resistance", food: "U.S. FDA approved for indirect food contact (cutting boards)", sqFtPerGal: 250,
    source: { url: "https://www.titebond.com/print/product/2ef3e95d-48d2-43bc-8e1b-217a38930fa2", printed: "Open assembly time 3-5 minutes; total assembly time 10-15 minutes (70°F./50%RH); above 55°F; approximately 6 mils or 250 square feet per gallon" },
    clampSource: TITEBOND_CLAMP,
  },
  {
    id: "titebond-original", name: "Titebond Original", openMin: [4, 6], assemblyMin: [10, 15], clampMin: [30, 60], stressedClampH: 24, noStressH: 24, minTempF: 50,
    water: "Not intended for exterior use or where moisture is likely", food: null, sqFtPerGal: 250,
    source: { url: "https://www.titebond.com/print/product/d4d28015-603f-4dfc-a7d9-f684acc71207", printed: "Open assembly time 4-6 minutes; total assembly time 10-15 minutes (70°F./50%RH); above 50°F (10°C); approximately 6 mils or 250 square feet per gallon" },
    clampSource: TITEBOND_CLAMP,
  },
  {
    id: "titebond-extend", name: "Titebond Extend", openMin: [15, 15], assemblyMin: [20, 25], clampMin: [30, 60], stressedClampH: 24, noStressH: 24, minTempF: 40,
    water: "Not intended for exterior use or where moisture is likely", food: null, sqFtPerGal: 250,
    source: { url: "https://www.titebond.com/print/product/d7c6f86b-93cc-4400-99ed-79f8a75a2e95", printed: "Open assembly time 15 minutes; total assembly time 20-25 minutes (70°F./50%RH); above 40°F (4°C)" },
    clampSource: TITEBOND_CLAMP,
  },
  {
    id: "gorilla-wood", name: "Gorilla Wood Glue", openMin: null, assemblyMin: null, clampMin: [20, 30], stressedClampH: null, noStressH: 24, minTempF: null,
    water: "—", food: null, sqFtPerGal: null,
    source: { url: "https://gorillatough.com/shoptalklive", printed: "All Gorilla Wood Glues require only 20–30 minutes of clamp time. Full cure takes 24 hours." },
    clampSource: null,
  },
];

export function glueOf(id: string | null | undefined): Glue {
  return GLUES.find((g) => g.id === id) ?? GLUES[0];
}

// ── Finishes ─────────────────────────────────────────────────────────────────────────────────────────────────────

export type Sheen = "matte" | "satin" | "semi-gloss" | "gloss";
export type FinishKind = "film" | "oil" | "hardwax" | "board-oil" | "none";

export type Finish = {
  id: string;
  name: string;
  kind: FinishKind;
  /** Coats the plan schedules (the maker's number, or the low end of its range). */
  coats: number;
  coatsText: string;
  /** Hours from one coat to the next (the maker's minimum). null = the maker prints none. */
  recoatH: number | null;
  /** Hours after the last coat before light use. */
  lightUseH: number | null;
  /** Days to full cure, as printed (the longer end of a range). */
  cureDays: number | null;
  /** One coat's coverage: square feet per container. */
  cover: { sqFt: number; per: "gal" | "qt" | "L" | "oz" } | null;
  application: string;
  sandBetween: string | null;
  food: string | null;
  sheens: readonly Sheen[];
  source: Source;
};

export const FINISHES: readonly Finish[] = [
  {
    id: "arm-r-seal", name: "General Finishes Arm-R-Seal (oil-based urethane)", kind: "film", coats: 3, coatsText: "3-4 total coats of finish recommended", recoatH: 24, lightUseH: null, cureDays: 30,
    cover: { sqFt: 500, per: "gal" }, application: "Wipe, brush, roll, pad or spray; thin coats with a cloth", sandBetween: null, food: null, sheens: ["satin", "semi-gloss", "gloss"],
    source: { url: "https://ardec.ca/media/catalog/documents/TDS-2020-03-Arm-R-Seal-General-Finishes.pdf", printed: "3-4 total coats of finish recommended. Dry Time (touch): 12+ hours. Dry Time (recoat): 24+ hours. Cure Time: 30 days. Up to 500 sq. ft. per gallon." },
  },
  {
    id: "gf-high-performance", name: "General Finishes High Performance (water-based)", kind: "film", coats: 3, coatsText: "Apply 3 coats of High Performance. More coats will not improve durability.", recoatH: 2, lightUseH: null, cureDays: 21,
    cover: { sqFt: 600, per: "gal" }, application: "Brush, roll or spray", sandBetween: "Fine (220-320) foam sanding pad or grey non-woven pad", food: null, sheens: ["matte", "satin", "semi-gloss", "gloss"],
    source: { url: "https://generalfinishes.com/sites/default/files/documents/files/2019-05/TDS-2019-04-High-Performance-General-Finishes.pdf", printed: "Dry Time (touch): 30 minutes. Dry Time (recoat): 2 hours. Cure Time: 21 days @ 70°F, 50% humidity. Up to 600 sq. ft. per gallon." },
  },
  {
    id: "rubio-2c", name: "Rubio Monocoat Oil Plus 2C (hardwax oil)", kind: "hardwax", coats: 1, coatsText: "Colours and protects in 1 layer", recoatH: null, lightUseH: 36, cureDays: 5,
    cover: { sqFt: 323, per: "L" }, application: "Spread a little with a cloth or pad, work zones, remove all excess within 15 minutes", sandBetween: null, food: null, sheens: ["matte"],
    source: { url: "https://cdn.shopify.com/s/files/1/2280/5849/files/TDS_RMC_OilPlus2C_EN_1.pdf", printed: "Colours and protects in 1 layer. The surface can be used 24 - 36 hours after the application. 80% in 2 days; after 5 days the surface can be cleaned with water and soap. 30 - 50 m2/L." },
  },
  {
    id: "osmo-polyx", name: "Osmo Polyx-Oil (hardwax oil)", kind: "hardwax", coats: 2, coatsText: "1st coat: apply thinly … 2nd coat: apply thinly as above", recoatH: 8, lightUseH: null, cureDays: null,
    cover: { sqFt: 258, per: "L" }, application: "Apply thinly along the grain, remove excess immediately; do not thin", sandBetween: "No need for sanding between coats", food: null, sheens: ["matte", "satin", "semi-gloss"],
    source: { url: "https://cdn.shopify.com/s/files/1/0856/4286/files/3054_ProdInfo_Polyx-Oil_USA.pdf", printed: "Leave to dry for at least 8 - 10 hours. 1 Liter will cover approx. 258 ft2." },
  },
  {
    id: "minwax-fast-poly", name: "Minwax Fast-Drying Polyurethane (oil-based)", kind: "film", coats: 2, coatsText: "No. of coats: 2-3", recoatH: 3, lightUseH: 24, cureDays: null,
    cover: { sqFt: 125, per: "qt" }, application: "Thin coats with a natural-bristle or foam brush", sandBetween: "Lightly sand with 220 grit between coats", food: null, sheens: ["satin", "semi-gloss", "gloss"],
    source: { url: "https://cdn.shopify.com/s/files/1/0525/6478/7352/files/minwax_varnish_TDS.pdf", printed: "No. of coats: 2-3. Recoat: 3-4 hours. After final coat, allow 24 hours before light use. Coverage (sq. ft/qt): 125." },
  },
  {
    id: "watco-danish", name: "Watco Danish Oil", kind: "oil", coats: 1, coatsText: "Apply one coat … if additional coats are needed, reapply", recoatH: 72, lightUseH: 10, cureDays: null,
    cover: null, application: "Brush or rag on liberally, let it soak 15 minutes, wipe off the excess along the grain", sandBetween: null, food: null, sheens: ["satin"],
    source: { url: "https://www.rustoleum.com/-/media/DigitalEncyclopedia/Documents/RustoleumUSA/TDS/English/CBG/Watco/WAT-02_Danish_Oil_TDS_1.ashx", printed: "Touch 6-8 hours. Handle 10 hours. Recoat 72 hours (70-80°F, 50% RH). Coverage varies with type and porosity of wood." },
  },
  {
    id: "howard-bbc", name: "Howard Butcher Block Conditioner (mineral oil and wax)", kind: "board-oil", coats: 2, coatsText: "The maker prints no coat count", recoatH: null, lightUseH: null, cureDays: null,
    cover: null, application: "Wipe on, let it soak in, wipe off the excess", sandBetween: null, food: "The mineral oil used in Butcher Block Conditioner exceeds U.S. FDA regulations for direct and indirect contact with food.", sheens: ["matte"],
    source: { url: "https://ardec.ca/media/catalog/specs/Cutting_Board_and_Butcher_Block_2019.pdf", printed: "The mineral oil used in Butcher Block Conditioner exceeds U.S. FDA regulations for direct and indirect contact with food." },
  },
  {
    id: "odies-oil", name: "Odie's Oil", kind: "hardwax", coats: 1, coatsText: "Buff a little on, wait a while, buff off", recoatH: null, lightUseH: 24, cureDays: 5,
    cover: { sqFt: 20, per: "oz" }, application: "Use sparingly: buff on, wait, buff off", sandBetween: null, food: "Food-safe, Family and Pet Safe, and All-Natural (the maker's words)", sheens: ["satin"],
    source: { url: "https://ardec.ca/media/catalog/documents/ODIES_OIL_SELL_SHEET_V01.pdf", printed: "Most surfaces can be used within 24 hours and can be exposed to liquids within 3-5 days. ~20 sqft. per ounce." },
  },
  {
    id: "none", name: "No finish", kind: "none", coats: 0, coatsText: "", recoatH: null, lightUseH: null, cureDays: null, cover: null, application: "", sandBetween: null, food: null, sheens: ["matte"],
    source: { url: "", printed: "" },
  },
];

export function finishOf(id: string | null | undefined): Finish {
  return FINISHES.find((f) => f.id === id) ?? FINISHES[0];
}

/** Containers of finish a job needs for `sqFt` of surface and `coats` coats, in the maker's container unit. */
export function finishQty(f: Finish, sqFt: number, coats = f.coats): { amount: number; per: string } | null {
  if (!f.cover || !(sqFt > 0) || !(coats > 0)) return null;
  return { amount: (sqFt * coats) / f.cover.sqFt, per: f.cover.per };
}

// ── Epoxies ──────────────────────────────────────────────────────────────────────────────────────────────────────

export type Epoxy = {
  id: string;
  name: string;
  use: "deep" | "coat";
  mix: string;
  /** Deepest single layer for a river table or slab, inches. */
  maxLayerIn: number;
  /** Thinnest pour it is meant for (inches), when the maker says. */
  minLayerIn: number | null;
  /** A layer's volume cap, quarts (Deep Pour 24: "no more than 2 quarts volume per pour"). */
  maxPourQt: number | null;
  /** Hours from one layer to the next (the maker's minimum). */
  layerWaitH: number | null;
  /** Hours before the mould comes off. */
  demoldH: number | null;
  cureDays: number | null;
  tempF: [number, number] | null;
  /** Square feet one gallon coats at 1/8 in. (a flood coat), when printed. */
  coatSqFtPerGal: number | null;
  heat: string | null;
  source: Source;
};

export const EPOXIES: readonly Epoxy[] = [
  {
    id: "totalboat-fathom", name: "TotalBoat ThickSet Fathom (deep pour)", use: "deep", mix: "2:1 by volume", maxLayerIn: 2, minLayerIn: 1, maxPourQt: null, layerWaitH: 36, demoldH: 72, cureDays: 7, tempF: [60, 80], coatSqFtPerGal: null,
    heat: "It is not uncommon for a mass of Fathom epoxy to reach 200-300°F or hotter if it is poured thicker than advised.",
    source: { url: "https://totalboat.com/cdn/shop/files/totalboat-fathom-tds-021225.pdf", printed: "Layers up to 2″ deep for river tables and slab pours … do not use Fathom for pours less than 1\" in depth. Wait a minimum of 36 hours … prior to applying more. Minimum demold 48 hours for deeper or larger pours, 72 hours for smaller pours. Full cure 5-7 days. 60-80°F." },
  },
  {
    id: "totalboat-thickset", name: "TotalBoat ThickSet (1:1, thin layers)", use: "deep", mix: "1:1 by volume", maxLayerIn: 0.5, minLayerIn: null, maxPourQt: null, layerWaitH: 4, demoldH: 24, cureDays: 5, tempF: [65, 75], coatSqFtPerGal: null,
    heat: "Working in conditions over 75°F, ThickSet epoxy may set too quickly … excessive heat during the cure.",
    source: { url: "https://totalboat.com/cdn/shop/files/totalboat-thickset-tds--030525.pdf", printed: "Up to ½” deep for river tables … allowing a minimum of 4 hours between coats. Castings: a minimum cure time of 24 hours before demolding. Fully cured 3-5 days. 65-75°F." },
  },
  {
    id: "ecopoxy-flowcast", name: "EcoPoxy FlowCast", use: "deep", mix: "2:1 by volume", maxLayerIn: 1.5, minLayerIn: 0.5, maxPourQt: null, layerWaitH: 20, demoldH: 72, cureDays: 14, tempF: [68, 77], coatSqFtPerGal: null,
    heat: "FlowCast will react faster and with greater exotherm when poured at higher thicknesses and in larger volumes.",
    source: { url: "https://aircraftspruce.ca/catalog/pdf/NA_EN_FlowCast_TDS_092523_v2.3_c7eb3d29-e9ff-4db5-9bec-bf7f6ad4d59f.pdf", printed: "Recommended casting thickness 13-38mm (0.5-1.5\"). Tacky to touch 20-44 hours (an additional pour without abrading). Demolding 3 days; finishing 7 days; full cure 7-14 days. 68-77°F." },
  },
  {
    id: "superclear-deep", name: "Superclear Liquid Glass Deep Pour (2:1)", use: "deep", mix: "2:1 by volume", maxLayerIn: 4, minLayerIn: null, maxPourQt: null, layerWaitH: 72, demoldH: 72, cureDays: 3, tempF: [70, 84], coatSqFtPerGal: null,
    heat: "When mixed in very large masses, this product can generate excessive heat.",
    source: { url: "https://cdn.shopify.com/s/files/1/0702/2541/files/LIQUID_GLASS_TRI_FOLD-1-13-21_FINAL_FINAL_FINAL.pdf", printed: "You can pour up to 4” thick per pour, depending on ambient temperature and total mass … do not disturb for 72 hours. 70ºF - 84ºF." },
  },
  {
    id: "superclear-24", name: "Superclear Liquid Glass Deep Pour 24", use: "deep", mix: "2:1 by volume", maxLayerIn: 1, minLayerIn: null, maxPourQt: 2, layerWaitH: 24, demoldH: 24, cureDays: null, tempF: [70, 84], coatSqFtPerGal: null,
    heat: "Overheating will result in much quicker cure times, especially when the temperature is above 84ºF.",
    source: { url: "https://cdn.shopify.com/s/files/1/0702/2541/files/DEEP-POUR-24-instructions.pdf", printed: "Up to 1” deep, at no more than 2 quarts volume per pour … do not disturb for at least 24 hours. 70-84°F." },
  },
  {
    id: "totalboat-tabletop", name: "TotalBoat TableTop (flood coat)", use: "coat", mix: "1:1 by volume", maxLayerIn: 0.25, minLayerIn: null, maxPourQt: null, layerWaitH: 2, demoldH: null, cureDays: 7, tempF: [70, 80], coatSqFtPerGal: 12,
    heat: "Working in conditions or with material above 80°F, TableTop Epoxy may set too quickly, which can generate excessive heat.",
    source: { url: "https://www.totalboat.com/cdn/shop/files/totalboat-tabletop-epoxy-tds-instructions-03.08.22_57516faf-f569-46ce-8724-286d0272ed35.pdf", printed: "Do not apply thicker than 1/8\" - 1/4\" per coat … the next layer … around 2-4 hours after pouring. Fully cured 5-7 days. A 1-gallon kit yields roughly 12 sq. ft. from a 1/8\" pour depth." },
  },
];

export function epoxyOf(id: string | null | undefined): Epoxy {
  return EPOXIES.find((e) => e.id === id) ?? EPOXIES[0];
}

/** 231 cubic inches to the US gallon. */
export const CU_IN_PER_GAL = 231;

/** How a pour of `depthIn` is split into layers for this epoxy: as few layers as its limits allow. */
export function pourLayers(e: Epoxy, depthIn: number, volumeGal: number): { layers: number; layerIn: number; capped: "depth" | "volume" | null } {
  if (!(depthIn > 0)) return { layers: 0, layerIn: 0, capped: null };
  let layers = Math.ceil(depthIn / e.maxLayerIn - 1e-9);
  let capped: "depth" | "volume" | null = layers > 1 ? "depth" : null;
  if (e.maxPourQt !== null && volumeGal > 0) {
    const byVol = Math.ceil((volumeGal * 4) / e.maxPourQt - 1e-9);
    if (byVol > layers) {
      layers = byVol;
      capped = "volume";
    }
  }
  return { layers, layerIn: depthIn / layers, capped };
}
