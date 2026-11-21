// WOOD STUDIO · THE WOOD LIBRARY (2026-11-20). What the studio knows about each wood, and where each number came
// from — the tool's rule is that a technical figure is never invented:
//
//   · Shrinkage, green to ovendry (radial R, tangential T, volumetric V, percent) — USDA Forest Products Laboratory,
//     Wood Handbook (FPL-GTR-282, 2021), Table 4-3 (domestic woods) and Table 4-4 (imported woods).
//   · Dimensional change coefficients CR / CT (per 1 % moisture content, 6-14 %) — the same handbook, Table 13-5.
//     Imported woods are not in that table; theirs are computed from R and T with the handbook's Eq. 13-2
//     (./movement dccFromShrinkage) and marked `dccComputed`.
//   · Specific gravity, modulus of rupture, modulus of elasticity and side (Janka) hardness at 12 % moisture
//     content — Table 5-3b (domestic) and Table 5-5b (imported; specific gravity there is on the green-volume basis).
//     `null` = the handbook prints no value ("—"), and the studio says "not listed" instead of guessing.
//   · Reference prices — one named retailer's public price list read on the date given (REF_PRICE_SOURCE); shown as
//     a reference, never as a live price. The shop's own price always wins.
//
// The colours and grain numbers (`look`) are how the 3D draws the wood — a picture, not a specification. The notes
// on working and finishing are the common knowledge of the trade, written short.
// Check: qa/tests/logic/wood-library.check.ts (every CT/CR re-derived from its shrinkage with Eq. 13-2).

export type SpeciesGroup = "hardwood" | "softwood";
export type PoreKind = "ring" | "semi-ring" | "diffuse" | "none";

/** How the 3D draws it: heartwood early/late colours, ring width, how strong the rings, pores, ray fleck and dark streaks read. */
export type WoodLook = {
  early: string;
  late: string;
  /** Average growth-ring width, inches. */
  ringIn: number;
  /** 0..1 — how far the latewood colour stands from the earlywood. */
  contrast: number;
  /** 0..1 — the open-pore lines of a ring-porous wood (oak, ash); 0 for maple or pine. */
  pore: number;
  /** 0..1 — ray fleck on a quartersawn face (oak, sycamore, beech). */
  fleck: number;
  /** 0..1 — random dark streaks (rosewood, goncalo alves). */
  streak: number;
  /** 0..1 — how much one board's tone differs from the next. */
  vary: number;
};

export type RefPrice = { q4: number | null; q8: number | null; note?: string };

export type Species = {
  id: string;
  name: string;
  /** The row's name in the handbook's tables. */
  handbook: string;
  group: SpeciesGroup;
  origin: "domestic" | "imported";
  /** Shrinkage green → ovendry, percent of the green dimension. */
  R: number;
  T: number;
  V: number;
  /** Table 13-5; null for imported woods (computed from R and T instead). */
  CR: number | null;
  CT: number | null;
  /** Moisture content where shrinkage starts: 30 unless the handbook says 22 (western redcedar, redwood). */
  fsp: number;
  /** Table 13-5 gives one row for the true hickories: its CR / CT are the group's, not this species' own. */
  dccGroupAverage?: boolean;
  /** Specific gravity at 12 % MC (domestic) — or on the green-volume basis (imported, `sgGreenBasis`). */
  sg12: number | null;
  sgGreenBasis: number | null;
  morPsi: number | null;
  /** Modulus of elasticity, million psi. */
  moeMpsi: number | null;
  /** Side hardness (Janka), lbf at 12 % MC. */
  janka: number | null;
  pores: PoreKind;
  look: WoodLook;
  /** A cutting board made of it: "good" closed grain and hard; "ok" with a caution; "avoid". */
  board: "good" | "ok" | "avoid";
  boardWhy: string;
  uses: string;
  working: string;
  finishing: string;
  cautions: string;
  price: RefPrice | null;
};

export const WOOD_DATA_SOURCE = {
  name: "USDA Forest Products Laboratory — Wood Handbook: Wood as an Engineering Material (FPL-GTR-282, 2021)",
  tables: "Tables 4-3, 4-4 (shrinkage), 13-5 (dimensional change), 5-3b, 5-5b (strength and hardness at 12% moisture content)",
  url: "https://www.fpl.fs.usda.gov/documnts/fplgtr/fplgtr282/fpl_gtr282.pdf",
  readOn: "2026-11-20",
} as const;

export const REF_PRICE_SOURCE = {
  retailer: "Steve Wall Lumber Co. (Mayodan, NC)",
  urls: ["https://walllumber.com/premier-hardwood/", "https://walllumber.com/fine-softwoods/", "https://walllumber.com/exotic-hardwoods/"],
  readOn: "2026-11-20",
  basis: "Select grade unless noted, per board foot, the list's 100-board-foot price (the retailer adds $0.10 a board foot under 100)",
} as const;

type Row = [
  id: string, name: string, handbook: string, group: SpeciesGroup, origin: "domestic" | "imported",
  R: number, T: number, V: number, CR: number | null, CT: number | null,
  sg: number | null, mor: number | null, moe: number | null, janka: number | null,
];

// prettier-ignore
const ROWS: Row[] = [
  ["walnut", "Black walnut", "Walnut, black", "hardwood", "domestic", 5.5, 7.8, 12.8, 0.00190, 0.00274, 0.55, 14600, 1.68, 1010],
  ["white-oak", "White oak", "Oak, white (White)", "hardwood", "domestic", 5.6, 10.5, 16.3, 0.00194, 0.00376, 0.68, 15200, 1.78, 1360],
  ["red-oak", "Red oak", "Oak, red (Northern red)", "hardwood", "domestic", 4.0, 8.6, 13.7, 0.00137, 0.00304, 0.63, 14300, 1.82, 1290],
  ["hard-maple", "Hard maple", "Maple, sugar", "hardwood", "domestic", 4.8, 9.9, 14.7, 0.00165, 0.00353, 0.63, 15800, 1.83, 1450],
  ["soft-maple", "Soft maple", "Maple, red", "hardwood", "domestic", 4.0, 8.2, 12.6, 0.00137, 0.00289, 0.54, 13400, 1.64, 950],
  ["cherry", "Cherry", "Cherry, black", "hardwood", "domestic", 3.7, 7.1, 11.5, 0.00126, 0.00248, 0.50, 12300, 1.49, 950],
  ["white-ash", "White ash", "Ash, white", "hardwood", "domestic", 4.9, 7.8, 13.3, 0.00169, 0.00274, 0.60, 15400, 1.74, 1320],
  ["yellow-birch", "Yellow birch", "Birch, yellow", "hardwood", "domestic", 7.3, 9.5, 16.8, 0.00256, 0.00338, 0.62, 16600, 2.01, 1260],
  ["hickory", "Hickory", "Hickory, true (Shagbark)", "hardwood", "domestic", 7.0, 10.5, 16.7, 0.00259, 0.00411, 0.72, 20200, 2.16, 1880],
  ["pecan", "Pecan", "Hickory, pecan (Pecan)", "hardwood", "domestic", 4.9, 8.9, 13.6, 0.00169, 0.00315, 0.66, 13700, 1.73, 1820],
  ["poplar", "Poplar", "Yellow-poplar", "hardwood", "domestic", 4.6, 8.2, 12.7, 0.00158, 0.00289, 0.42, 10100, 1.58, 540],
  ["alder", "Red alder", "Alder, red", "hardwood", "domestic", 4.4, 7.3, 12.6, 0.00151, 0.00256, 0.41, 9800, 1.38, 590],
  ["beech", "Beech", "Beech, American", "hardwood", "domestic", 5.5, 11.9, 17.2, 0.00190, 0.00431, 0.64, 14900, 1.72, 1300],
  ["basswood", "Basswood", "Basswood, American", "hardwood", "domestic", 6.6, 9.3, 15.8, 0.00230, 0.00330, 0.37, 8700, 1.46, 410],
  ["butternut", "Butternut", "Butternut", "hardwood", "domestic", 3.4, 6.4, 10.6, 0.00116, 0.00223, 0.38, 8100, 1.18, 490],
  ["elm", "American elm", "Elm, American", "hardwood", "domestic", 4.2, 9.5, 14.6, 0.00144, 0.00338, 0.50, 11800, 1.34, 830],
  ["sycamore", "Sycamore", "Sycamore, American", "hardwood", "domestic", 5.0, 8.4, 14.1, 0.00172, 0.00297, 0.49, 10000, 1.42, 770],
  ["sassafras", "Sassafras", "Sassafras", "hardwood", "domestic", 4.0, 6.2, 10.3, 0.00137, 0.00216, 0.46, 9000, 1.12, null],
  ["eastern-white-pine", "Eastern white pine", "Pine, eastern white", "softwood", "domestic", 2.1, 6.1, 8.2, 0.00071, 0.00212, 0.35, 8600, 1.24, 380],
  ["southern-yellow-pine", "Southern yellow pine", "Pine, loblolly", "softwood", "domestic", 4.8, 7.4, 12.3, 0.00165, 0.00259, 0.51, 12800, 1.79, 690],
  ["ponderosa-pine", "Ponderosa pine", "Pine, ponderosa", "softwood", "domestic", 3.9, 6.2, 9.7, 0.00133, 0.00216, 0.40, 9400, 1.29, 460],
  ["sugar-pine", "Sugar pine", "Pine, sugar", "softwood", "domestic", 2.9, 5.6, 7.9, 0.00099, 0.00194, 0.36, 8200, 1.19, 380],
  ["douglas-fir", "Douglas-fir", "Douglas-fir, Coast", "softwood", "domestic", 4.8, 7.6, 12.4, 0.00165, 0.00267, 0.48, 12400, 1.95, 710],
  ["western-redcedar", "Western red cedar", "Cedar, western redcedar", "softwood", "domestic", 2.4, 5.0, 6.8, 0.00111, 0.00234, 0.32, 7500, 1.11, 350],
  ["aromatic-cedar", "Aromatic red cedar", "Cedar, eastern redcedar", "softwood", "domestic", 3.1, 4.7, 7.8, 0.00106, 0.00162, 0.47, 8800, 0.88, null],
  ["redwood", "Redwood", "Redwood, young growth", "softwood", "domestic", 2.2, 4.9, 7.0, 0.00101, 0.00229, 0.35, 7900, 1.10, 420],
  ["sitka-spruce", "Sitka spruce", "Spruce, Sitka", "softwood", "domestic", 4.3, 7.5, 11.5, 0.00148, 0.00263, 0.40, 10200, 1.57, 510],
  ["western-hemlock", "Western hemlock", "Hemlock, western", "softwood", "domestic", 4.2, 7.8, 12.4, 0.00144, 0.00274, 0.45, 11300, 1.63, 540],
  ["mahogany", "Genuine mahogany", "Mahogany, true (Swietenia macrophylla)", "hardwood", "imported", 3.0, 4.1, 7.8, null, null, 0.45, 11500, 1.5, 800],
  ["african-mahogany", "African mahogany", "Mahogany, African (Khaya spp.)", "hardwood", "imported", 2.5, 4.5, 8.8, null, null, 0.42, 10700, 1.4, 830],
  ["sapele", "Sapele", "Sapele (Entandrophragma cylindricum)", "hardwood", "imported", 4.6, 7.4, 14.0, null, null, 0.55, 15300, 1.82, 1510],
  ["teak", "Teak", "Teak (Tectona grandis)", "hardwood", "imported", 2.5, 5.8, 7.0, null, null, 0.55, 14600, 1.55, 1000],
  ["purpleheart", "Purpleheart", "Purpleheart (Peltogyne spp.)", "hardwood", "imported", 3.2, 6.1, 9.9, null, null, 0.67, 19200, 2.27, 1860],
  ["ipe", "Ipe", "Ipe (Tabebuia spp., lapacho group)", "hardwood", "imported", 6.6, 8.0, 13.2, null, null, 0.92, 25400, 3.14, 3680],
  ["bubinga", "Bubinga", "Bubinga (Guibourtia spp.)", "hardwood", "imported", 5.8, 8.4, 14.2, null, null, 0.71, 22600, 2.48, 2690],
  ["iroko", "Iroko", "Iroko (Chlorophora spp.)", "hardwood", "imported", 2.8, 3.8, 8.8, null, null, 0.54, 12400, 1.46, 1260],
  ["jatoba", "Jatoba", "Courbaril (Hymenaea courbaril)", "hardwood", "imported", 4.5, 8.5, 12.7, null, null, 0.71, 19400, 2.16, 2350],
  ["goncalo-alves", "Goncalo alves", "Goncalo alves (Astronium graveolens)", "hardwood", "imported", 4.0, 7.6, 10.0, null, null, 0.84, 16600, 2.23, 2160],
  ["spanish-cedar", "Spanish cedar", "Spanish-cedar (Cedrela spp.)", "hardwood", "imported", 4.2, 6.3, 10.3, null, null, 0.41, 11500, 1.44, 600],
  ["indian-rosewood", "Indian rosewood", "Rosewood, Indian (Dalbergia latifolia)", "hardwood", "imported", 2.7, 5.8, 8.5, null, null, 0.75, 16900, 1.78, 3170],
];

/** Shrinkage is taken to start at 22 % for these (Table 13-5, footnote b). */
const FSP_22 = new Set(["western-redcedar", "redwood"]);

type Extra = { pores: PoreKind; look: WoodLook; board: Species["board"]; boardWhy: string; uses: string; working: string; finishing: string; cautions: string; price?: RefPrice };

const L = (early: string, late: string, ringIn: number, contrast: number, pore: number, fleck: number, streak: number, vary: number): WoodLook => ({ early, late, ringIn, contrast, pore, fleck, streak, vary });

// prettier-ignore
const EXTRA: Record<string, Extra> = {
  walnut: { pores: "semi-ring", look: L("#5e4232", "#3b2a20", 0.16, 0.38, 0.35, 0, 0.1, 0.55), board: "good", boardWhy: "Hard enough, tight enough and dark: the classic contrast strip beside maple.",
    uses: "Dining and coffee tables, desks, cabinets, gunstocks, cutting boards, turned work.", working: "Machines, glues and turns very well; planes cleanly with sharp knives.", finishing: "Takes oil and film finishes beautifully; a clear oil brings out the chocolate brown. Lightens slowly in sunlight.", cautions: "The pale sapwood stands out against the heartwood — cut it away or plan it in. The dust irritates some people.", price: { q4: 8.25, q8: 10.0 } },
  "white-oak": { pores: "ring", look: L("#c2a476", "#8f7650", 0.1, 0.6, 0.85, 0.9, 0, 0.35), board: "ok", boardWhy: "Hard and its pores are plugged (it holds water in barrels), but the grain is coarse: fine for serving boards, less so for a butcher block.",
    uses: "Tables, chairs, Mission and Arts & Crafts furniture, flooring, outdoor furniture, boat parts.", working: "Hard on edges; pre-drill for screws. Quartersawn boards show ray fleck and move about half as much.", finishing: "Stains evenly. Fuming or a dye reads well. Open pores: fill them for a glass-smooth top.", cautions: "Iron stains it blue-black where it is wet — use stainless or brass, and keep steel wool and clamps off wet glue lines.", price: { q4: 7.0, q8: 9.5 } },
  "red-oak": { pores: "ring", look: L("#c79a76", "#9a6f52", 0.11, 0.6, 0.9, 0.7, 0, 0.35), board: "avoid", boardWhy: "Its pores are open tubes: they hold water and food. Not for cutting boards.",
    uses: "Tables, cabinets, trim, flooring, stair parts.", working: "Machines well; splinters at the exit of a cut — back the cut up.", finishing: "Stains readily; pores stay open unless filled.", cautions: "Not for outdoor work: the open pores wick water. Iron stains it where wet.", price: { q4: 3.15, q8: 3.95 } },
  "hard-maple": { pores: "diffuse", look: L("#e6d3ae", "#cfb78e", 0.07, 0.25, 0.05, 0.15, 0, 0.3), board: "good", boardWhy: "The standard for butcher blocks: hard, tight-grained, pale and without taste.",
    uses: "Cutting boards and butcher blocks, workbench tops, tables, cabinets, drawer sides, flooring.", working: "Hard: burns under a dull or slow router bit or saw blade — keep the feed moving. Tear-out in figured boards.", finishing: "Blotches under oil stain; use a dye or a wash coat first. Clear finishes stay pale; oil-based ones amber it.", cautions: "Figured boards (curly, bird's-eye) tear out in the planer: take light cuts, or sand to thickness.", price: { q4: 5.0, q8: 6.2 } },
  "soft-maple": { pores: "diffuse", look: L("#ddc9a6", "#c2a985", 0.09, 0.25, 0.05, 0.1, 0.05, 0.35), board: "ok", boardWhy: "Tight-grained but a third softer than hard maple: it shows knife marks sooner.",
    uses: "Painted furniture, table bases, drawer parts, cabinet frames.", working: "Easier on tools than hard maple; machines and glues well.", finishing: "Blotches under stain like hard maple; paints very well.", cautions: "Grey or brown mineral streaks are common.", price: { q4: 4.85, q8: 6.0 } },
  cherry: { pores: "diffuse", look: L("#bd7a52", "#93573a", 0.1, 0.35, 0.08, 0.05, 0.05, 0.45), board: "good", boardWhy: "Tight-grained and kind to knives; softer than maple, so it marks sooner.",
    uses: "Tables, cabinets, Shaker furniture, boxes, cutting boards.", working: "A pleasure to plane and carve. Burns easily under a router bit or saw blade — sharp tools, steady feed.", finishing: "Blotches under stain; best left clear. Darkens to a deep red-brown in light over the first months — cover nothing on a new top.", cautions: "Sapwood is nearly white and never darkens. Gum pockets show as dark flecks.", price: { q4: 4.9, q8: 5.75 } },
  "white-ash": { pores: "ring", look: L("#dcc79f", "#a78b62", 0.12, 0.6, 0.8, 0.1, 0, 0.3), board: "avoid", boardWhy: "Open pores like red oak: they hold water and food.",
    uses: "Tables, chairs, tool handles, bent parts, baseball bats.", working: "Tough and springy; bends well with steam; machines well.", finishing: "Takes stain like oak; pores need filling for a smooth top.", cautions: "Supply is shrinking (the emerald ash borer) — check availability before promising it.", price: { q4: 4.5, q8: 5.25 } },
  "yellow-birch": { pores: "diffuse", look: L("#dcc194", "#bfa272", 0.08, 0.3, 0.05, 0.05, 0, 0.3), board: "good", boardWhy: "Hard and tight-grained; a quieter look than maple.",
    uses: "Cabinets, chairs, tables, plywood faces, turned parts.", working: "Machines well; glue with care on the dense boards.", finishing: "Blotches under stain; dye or a wash coat first.", cautions: "Moves a good deal with humidity (see its shrinkage) — allow for it in wide panels." },
  hickory: { pores: "ring", look: L("#cfae7d", "#8d6c45", 0.11, 0.7, 0.75, 0.1, 0.1, 0.7), board: "ok", boardWhy: "Very hard, but ring-porous and it moves a lot: stable only in narrow strips.",
    uses: "Rustic tables, chairs, tool handles, ladder rungs, flooring.", working: "The hardest common domestic wood: dulls edges fast, pre-drill everything, feed slowly.", finishing: "Strong contrast between heartwood and sapwood — a look to sell, or to sort out.", cautions: "Large seasonal movement: wide tops need room to move.", price: { q4: 3.1, q8: 5.05, note: "Listed by the retailer as Hickory-Pecan." } },
  pecan: { pores: "ring", look: L("#c9a57a", "#8f6b47", 0.11, 0.6, 0.7, 0.1, 0.1, 0.6), board: "ok", boardWhy: "Hard but ring-porous, like hickory.",
    uses: "Tables, chairs, flooring, cabinets.", working: "Like hickory: hard on tools; pre-drill.", finishing: "Stains evenly enough; strong colour range board to board.", cautions: "Sold mixed with hickory at most yards.", price: { q4: 3.1, q8: 5.05, note: "Listed by the retailer as Hickory-Pecan." } },
  poplar: { pores: "diffuse", look: L("#d6cc94", "#b4a973", 0.14, 0.3, 0.03, 0, 0.2, 0.5), board: "avoid", boardWhy: "Too soft: a knife cuts into it.",
    uses: "Painted furniture, drawer boxes, hidden frames, jigs and templates.", working: "Easy to cut and glue; fuzzes when routed — sand after.", finishing: "The best paint-grade hardwood. Green and purple streaks turn brown in light; stain rarely looks good.", cautions: "Dents easily: not for a table top that will be used hard.", price: { q4: 2.85, q8: 3.2 } },
  alder: { pores: "diffuse", look: L("#cb9f72", "#ab825a", 0.12, 0.25, 0.03, 0.05, 0, 0.3), board: "avoid", boardWhy: "Too soft for a cutting board.",
    uses: "Cabinets, painted or stained furniture, doors.", working: "Soft and even: cuts, sands and glues easily.", finishing: "Often stained to look like cherry; blotches without a conditioner.", cautions: "Dents easily." },
  beech: { pores: "diffuse", look: L("#dfc39d", "#c4a57e", 0.08, 0.3, 0.05, 0.6, 0, 0.3), board: "good", boardWhy: "Hard, tight-grained and plain: a European butcher-block standard.",
    uses: "Workbenches, chairs, tool handles, cutting boards, bent parts.", working: "Machines and turns well; bends very well with steam.", finishing: "Takes stain and clear finishes evenly.", cautions: "One of the largest movers in the library: avoid wide flat-sawn panels held at both edges." },
  basswood: { pores: "diffuse", look: L("#e7d9b7", "#d4c5a2", 0.12, 0.15, 0.02, 0, 0, 0.2), board: "avoid", boardWhy: "Far too soft.",
    uses: "Carving, shutters, painted mouldings, pattern work.", working: "The carver's wood: soft, even, no grain fight.", finishing: "Paints well; stains unevenly.", cautions: "Dents under a fingernail: not for furniture tops.", price: { q4: 3.25, q8: 4.0 } },
  butternut: { pores: "semi-ring", look: L("#bd9664", "#977343", 0.13, 0.5, 0.4, 0, 0.05, 0.4), board: "avoid", boardWhy: "Soft for a board.",
    uses: "Carving, boxes, panels, light furniture.", working: "Soft and easy; fuzzes if tools are dull.", finishing: "Oils to a warm tan; often called white walnut.", cautions: "Dents easily; supply is limited.", price: { q4: 4.25, q8: null, note: "The retailer lists 4/4 in grade 1 Common." } },
  elm: { pores: "ring", look: L("#b6936a", "#896a43", 0.12, 0.6, 0.7, 0.1, 0, 0.4), board: "avoid", boardWhy: "Ring-porous and woolly.",
    uses: "Chair seats, rustic tables, bent parts.", working: "Interlocked grain: hard to split, hard to plane clean — sharp knives, light cuts.", finishing: "Takes stain well; strong grain pattern.", cautions: "Tends to warp as it dries: let boards settle in the shop before milling." },
  sycamore: { pores: "diffuse", look: L("#dfcba5", "#c3aa82", 0.1, 0.3, 0.05, 0.95, 0, 0.35), board: "ok", boardWhy: "Tight-grained and tasteless (the old butcher-block wood), but softer than maple.",
    uses: "Drawer sides, boxes, quartersawn show panels (lacewood figure).", working: "Flat-sawn boards warp; quartersawn is stable and showy. Machines well.", finishing: "Quartersawn shows a strong fleck under any clear finish.", cautions: "Buy it quartersawn for anything flat." },
  sassafras: { pores: "ring", look: L("#bd9f6c", "#8f7447", 0.13, 0.6, 0.7, 0, 0, 0.35), board: "avoid", boardWhy: "Soft, ring-porous and scented.",
    uses: "Boxes, light furniture, outdoor pieces.", working: "Light and easy to work; brittle at thin edges.", finishing: "Looks like a lighter ash or chestnut under oil.", cautions: "The handbook lists no hardness for it." },
  "eastern-white-pine": { pores: "none", look: L("#e8d2a1", "#cbac70", 0.18, 0.4, 0, 0, 0, 0.3), board: "avoid", boardWhy: "Softwood: far too soft.",
    uses: "Country and painted furniture, shelving, boxes, carving.", working: "Soft and stable — the least movement of the common pines. Pitch gums up blades.", finishing: "Blotches badly under stain; shellac the knots before paint.", cautions: "Dents easily; knots bleed through paint without a sealer.", price: { q4: 2.0, q8: 2.15, note: "Listed by the retailer as White Pine." } },
  "southern-yellow-pine": { pores: "none", look: L("#e3c078", "#b27d3a", 0.16, 0.85, 0, 0, 0, 0.35), board: "avoid", boardWhy: "Softwood, resinous.",
    uses: "Workbenches, farmhouse tables, shop furniture, framing.", working: "Hard latewood bands and soft earlywood: sands unevenly, so plane or scrape the last pass.", finishing: "Strong grain contrast under any finish; resin bleeds in heat.", cautions: "Construction lumber is sold wet: let it dry in the shop for weeks before milling, or it will move.", price: { q4: 2.75, q8: 2.85, note: "Listed by the retailer as Yellow Pine, Clear." } },
  "ponderosa-pine": { pores: "none", look: L("#e5cb94", "#c59d5c", 0.16, 0.45, 0, 0, 0, 0.3), board: "avoid", boardWhy: "Softwood.",
    uses: "Doors, windows, mouldings, knotty furniture.", working: "Even and easy to machine; holds detail.", finishing: "Blotches under stain; conditioner first.", cautions: "Soft: dents easily." },
  "sugar-pine": { pores: "none", look: L("#e9d6ab", "#d0b47e", 0.18, 0.3, 0, 0, 0, 0.25), board: "avoid", boardWhy: "Softwood.",
    uses: "Pattern making, carving, mouldings, large stable panels.", working: "Very stable and easy to cut in any direction.", finishing: "Paints and clear-coats well.", cautions: "Soft; resin canals leave small brown flecks." },
  "douglas-fir": { pores: "none", look: L("#dda46b", "#a8612f", 0.12, 0.85, 0, 0, 0, 0.3), board: "avoid", boardWhy: "Softwood with hard and soft bands.",
    uses: "Workbenches, timber-frame style tables, vertical-grain trim, doors.", working: "Splinters; brittle at edges. Vertical-grain boards are stable and plane well.", finishing: "Strong reddish stripe; darkens orange in light.", cautions: "Flat-sawn faces dent between the hard bands." },
  "western-redcedar": { pores: "none", look: L("#b9744e", "#8c5233", 0.14, 0.45, 0, 0, 0.1, 0.5), board: "avoid", boardWhy: "Very soft and aromatic.",
    uses: "Outdoor furniture, planters, chests, siding, shingles.", working: "Very soft and light; crushes under clamps — use pads.", finishing: "Weathers silver outdoors if left bare.", cautions: "The dust is a known irritant: collect it and wear a respirator. Use stainless fasteners — it stains around steel.", price: { q4: 5.75, q8: 5.75, note: "The retailer's 8/4 is air-dried." } },
  "aromatic-cedar": { pores: "none", look: L("#a94a3d", "#7e322b", 0.12, 0.4, 0, 0, 0.35, 0.6), board: "avoid", boardWhy: "Soft, knotty and strongly scented.",
    uses: "Chest and closet linings, boxes, small gifts.", working: "Brittle around its many knots; glue fresh-cut surfaces.", finishing: "Leave linings bare so the scent lasts; a film finish seals it in.", cautions: "The handbook lists no hardness for it. The scent taints food.", price: { q4: 3.35, q8: null, note: "The retailer lists 4/4 in grade 1 Common and Better." } },
  redwood: { pores: "none", look: L("#a04e36", "#763322", 0.12, 0.45, 0, 0, 0.05, 0.4), board: "avoid", boardWhy: "Softwood.",
    uses: "Outdoor furniture, planters, garden structures.", working: "Soft and stable; splits at the ends — pre-drill.", finishing: "Weathers grey outdoors unless finished.", cautions: "Tannins stain around steel fasteners: use stainless." },
  "sitka-spruce": { pores: "none", look: L("#ead9b2", "#cfb888", 0.1, 0.35, 0, 0, 0, 0.2), board: "avoid", boardWhy: "Softwood.",
    uses: "Instrument soundboards, light frames, ladders.", working: "Light, straight and strong for its weight.", finishing: "Clear-coats well; stains unevenly.", cautions: "Soft: marks easily." },
  "western-hemlock": { pores: "none", look: L("#e1cca4", "#c4a779", 0.1, 0.35, 0, 0, 0, 0.25), board: "avoid", boardWhy: "Softwood.",
    uses: "Doors, mouldings, painted furniture, ladders.", working: "Even-textured, no pitch; machines cleanly.", finishing: "Paints and stains evenly for a softwood.", cautions: "Soft." },
  mahogany: { pores: "diffuse", look: L("#a25f41", "#7c442b", 0.2, 0.25, 0.3, 0.05, 0.05, 0.35), board: "ok", boardWhy: "Stable and tight enough, but on the soft side and costly for a board.",
    uses: "Fine furniture, boats, instrument necks, pattern making.", working: "The benchmark for workability: stable, cuts cleanly in every direction.", finishing: "Fill the pores for a classic gloss; deepens red-brown in light.", cautions: "Trade in it is regulated (CITES): ask the supplier for the paperwork." },
  "african-mahogany": { pores: "diffuse", look: L("#ad6f4f", "#834d33", 0.2, 0.25, 0.3, 0.05, 0.05, 0.4), board: "ok", boardWhy: "Soft for a board.",
    uses: "Tables, cabinets, doors, boat interiors.", working: "Interlocked grain tears out on quartersawn faces: light cuts or a high cutting angle.", finishing: "Ribbon stripe shows well under a clear finish; fill the pores for gloss.", cautions: "Colour and density vary a lot board to board.", price: { q4: 5.75, q8: 5.95 } },
  sapele: { pores: "diffuse", look: L("#91503a", "#6c3826", 0.2, 0.3, 0.25, 0.1, 0.05, 0.3), board: "ok", boardWhy: "Hard enough; used for accent strips.",
    uses: "Tables, doors, cabinets, instrument backs.", working: "Interlocked grain: quartersawn faces tear out in the planer — light cuts.", finishing: "Quartersawn shows a strong ribbon stripe. Darkens red-brown.", cautions: "Stains where iron and water meet.", price: { q4: 5.75, q8: 6.0 } },
  teak: { pores: "ring", look: L("#ab8049", "#7f5c2e", 0.15, 0.45, 0.4, 0, 0.1, 0.4), board: "ok", boardWhy: "Stable and water-shedding, but its silica dulls knives and its oil can turn rancid-tasting to some.",
    uses: "Outdoor furniture, boat decks, bathroom and kitchen pieces.", working: "Silica dulls steel fast: carbide only. Oily: wipe joints with acetone just before gluing.", finishing: "Outdoors: leave bare to silver, or oil. Film finishes struggle to hold on the oil.", cautions: "The dust irritates; very expensive — check the price before quoting." },
  purpleheart: { pores: "diffuse", look: L("#74346a", "#53224a", 0.2, 0.2, 0.2, 0, 0.05, 0.3), board: "ok", boardWhy: "Very hard and tight: a common accent strip in boards.",
    uses: "Accent strips, inlay, boxes, tool handles.", working: "Hard and dense: dulls tools, burns if the feed stops, and gives off a sticky resin when heated.", finishing: "Freshly cut it is grey-brown, turns purple in days, then slowly brown in sunlight — a UV-blocking finish slows it.", cautions: "Pre-drill; glue soon after machining.", price: { q4: 11.75, q8: 12.25 } },
  ipe: { pores: "diffuse", look: L("#644a33", "#463120", 0.2, 0.2, 0.15, 0, 0.05, 0.35), board: "avoid", boardWhy: "Too hard on knives; hard to glue.",
    uses: "Decking, outdoor furniture, benches.", working: "Extremely hard and dense (it sinks in water): carbide tooling, pre-drill everything, slow feed.", finishing: "Outdoors it silvers; an oil keeps the brown.", cautions: "The fine yellow-green dust is an irritant. Hard to glue: fresh surfaces, solvent wipe, and mechanical fasteners as well." },
  bubinga: { pores: "diffuse", look: L("#93493a", "#6d3127", 0.2, 0.3, 0.2, 0.05, 0.2, 0.35), board: "ok", boardWhy: "Very hard and tight; costly.",
    uses: "Slab tables, instrument parts, accents.", working: "Dense with interlocked grain: tear-out on figured boards, gum pockets.", finishing: "Polishes to a high lustre.", cautions: "Trade is regulated (CITES): expensive and hard to source.", price: { q4: 19.0, q8: 21.0 } },
  iroko: { pores: "diffuse", look: L("#a98143", "#805f2c", 0.2, 0.3, 0.35, 0, 0.05, 0.4), board: "avoid", boardWhy: "Coarse and its dust is a sensitizer.",
    uses: "Outdoor furniture, counters, boat work (a teak stand-in).", working: "Hard stone-like deposits chip edges; interlocked grain.", finishing: "Yellow when cut, turns golden brown in light.", cautions: "The dust is a known sensitizer: collect it and wear a respirator.", price: { q4: 7.0, q8: 8.0 } },
  jatoba: { pores: "diffuse", look: L("#a05432", "#763a22", 0.2, 0.3, 0.25, 0, 0.1, 0.35), board: "ok", boardWhy: "Very hard and tight; used as an accent.",
    uses: "Flooring, tables, stair treads, accents.", working: "Very hard: dulls tools, pre-drill, slow feed; interlocked grain tears out.", finishing: "Deepens to a strong red in light.", cautions: "Heavy: a jatoba top needs two people to move.", price: { q4: 6.5, q8: null } },
  "goncalo-alves": { pores: "diffuse", look: L("#ab6832", "#5a3218", 0.2, 0.3, 0.1, 0, 0.75, 0.4), board: "ok", boardWhy: "Very hard and dense; used as an accent.",
    uses: "Accent strips, boxes, turned work, knife handles.", working: "Dense and uneven in hardness between the streaks: sharp carbide, light cuts.", finishing: "Naturally lustrous; strong dark streaks.", cautions: "Oily: wipe with solvent before gluing.", price: { q4: 15.0, q8: null } },
  "spanish-cedar": { pores: "ring", look: L("#bc805a", "#956242", 0.18, 0.35, 0.4, 0, 0, 0.35), board: "avoid", boardWhy: "Soft and scented.",
    uses: "Humidors, boxes, light outdoor work, instrument necks.", working: "Soft and easy; fuzzes — sharp tools.", finishing: "May bleed resin through a finish in heat.", cautions: "Soft; the scent taints food.", price: { q4: 6.0, q8: 6.5 } },
  "indian-rosewood": { pores: "diffuse", look: L("#62392a", "#301b15", 0.2, 0.35, 0.2, 0, 0.6, 0.35), board: "avoid", boardWhy: "Oily, costly and a known sensitizer.",
    uses: "Instrument backs and fingerboards, inlay, small fine work.", working: "Hard and oily; dulls edges; wipe with solvent before gluing.", finishing: "Polishes very well; the oil slows oil-based finishes — seal with shellac.", cautions: "The dust is a sensitizer. Trade is regulated (CITES)." },
};

function build(r: Row): Species {
  const [id, name, handbook, group, origin, R, T, V, CR, CT, sg, mor, moe, janka] = r;
  const x = EXTRA[id];
  if (!x) throw new Error(`wood library: no notes for ${id}`);
  return {
    id, name, handbook, group, origin, R, T, V, CR, CT,
    fsp: FSP_22.has(id) ? 22 : 30,
    ...(id === "hickory" ? { dccGroupAverage: true } : {}),
    sg12: origin === "domestic" ? sg : null,
    sgGreenBasis: origin === "imported" ? sg : null,
    morPsi: mor, moeMpsi: moe, janka,
    pores: x.pores, look: x.look, board: x.board, boardWhy: x.boardWhy, uses: x.uses, working: x.working, finishing: x.finishing, cautions: x.cautions,
    price: x.price ?? null,
  };
}

export const SPECIES: readonly Species[] = ROWS.map(build);
const BY_ID = new Map(SPECIES.map((s) => [s.id, s]));

export function speciesOf(id: string | null | undefined): Species | null {
  return (id && BY_ID.get(id)) || null;
}

/** The wood a new design starts in. */
export const DEFAULT_SPECIES = "walnut";

/** A name for any id — a library wood, or what the shop typed for one the library does not hold. */
export function speciesName(id: string | null | undefined): string {
  const s = speciesOf(id);
  if (s) return s.name;
  const t = (id ?? "").replace(/^custom:/, "").trim();
  return t || "Wood";
}

/** A wood the library does not hold is kept as `custom:<name>`: drawn in a neutral tone, and every figure the
 *  handbook would give is "not known" — movement and strength checks say so instead of borrowing another wood's. */
export function isCustomSpecies(id: string | null | undefined): boolean {
  return !!id && id.startsWith("custom:");
}

export const NEUTRAL_LOOK: WoodLook = L("#c8a878", "#a08458", 0.12, 0.4, 0.2, 0, 0, 0.3);

export function lookOf(id: string | null | undefined): WoodLook {
  return speciesOf(id)?.look ?? NEUTRAL_LOOK;
}

/** Pounds per cubic foot at about 12 % moisture content — for a weight a person can plan a lift by, not a
 *  specification. Domestic: the handbook's SG at 12 % (ovendry weight, volume at 12 %) × water × 1.12. Imported:
 *  only the green-volume SG is printed; its volume at 12 % is smaller by about 60 % of the volumetric shrinkage. */
export function densityLbFt3(s: Species | null): number | null {
  if (!s) return null;
  if (s.sg12 !== null) return s.sg12 * 62.4 * 1.12;
  if (s.sgGreenBasis !== null) return (s.sgGreenBasis / (1 - (0.6 * s.V) / 100)) * 62.4 * 1.12;
  return null;
}

/** Hardness in a word a client understands; null when the handbook lists none. */
export function hardnessWord(s: Species | null): string | null {
  const j = s?.janka;
  if (j === null || j === undefined) return null;
  if (j < 600) return "soft";
  if (j < 1000) return "medium";
  if (j < 1500) return "hard";
  if (j < 2200) return "very hard";
  return "extremely hard";
}

/** The reference price a board foot of this wood in this rough thickness starts from, or null when the list has none. */
export function refPricePerBf(id: string | null | undefined, roughIn: number): { price: number; thickness: "4/4" | "8/4"; note?: string } | null {
  const p = speciesOf(id)?.price;
  if (!p) return null;
  // 4/4 and 5/4 are priced off the 4/4 line; 6/4 and thicker off the 8/4 line when it exists.
  if (roughIn > 1.3 && p.q8 !== null) return { price: p.q8, thickness: "8/4", ...(p.note ? { note: p.note } : {}) };
  if (p.q4 !== null) return { price: p.q4, thickness: "4/4", ...(p.note ? { note: p.note } : {}) };
  return null;
}
