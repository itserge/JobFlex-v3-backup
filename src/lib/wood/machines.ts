// WOOD STUDIO · MY VIRTUAL WOODSHOP (2026-11-20). The shop a design is planned for: its machines with the limits
// that decide what it can make (a planer's width, a table saw's rip, a band saw's resaw height), its jigs and bits,
// its clamps, its people and its money settings. Every plan the studio writes is checked against this profile
// (./operations) — a limit that was never entered is "not known", flagged, and never assumed.
//
// A machine picked from the catalog (./machineCatalog) arrives with the maker's printed figures and a list of the
// ones the shop has not confirmed yet (`toConfirm`); a figure the shop typed is its own. Pure.

export type Skill = "beginner" | "intermediate" | "pro";

export const SKILLS: ReadonlyArray<{ id: Skill; label: string; note: string }> = [
  { id: "beginner", label: "Beginner", note: "Simpler joints, every step explained, the safer way first." },
  { id: "intermediate", label: "Intermediate", note: "The usual furniture joints, shorter instructions." },
  { id: "pro", label: "Professional", note: "Every joint and setting, settings and tolerances shown, short instructions." },
];

export type MachineKind =
  | "table_saw" | "miter_saw" | "track_saw" | "circular_saw" | "jigsaw" | "band_saw" | "scroll_saw"
  | "planer" | "jointer" | "drum_sander"
  | "router" | "router_table" | "cnc" | "laser" | "lathe"
  | "drill_press" | "drill" | "mortiser"
  | "domino" | "biscuit_joiner" | "dowel_jig" | "pocket_jig" | "dovetail_jig"
  | "belt_sander" | "orbital_sander" | "spindle_sander"
  | "clamps" | "workbench"
  | "hand_plane" | "chisels" | "hand_saw" | "card_scraper" | "measuring"
  | "dust_collection" | "spray_gun" | "finishing_basic";

export type MachineGroup = "Saws" | "Milling" | "Shaping" | "Joinery" | "Sanding" | "Clamping and benches" | "Hand tools" | "Finishing and dust";

export type FieldUnit = "in" | "mm" | "w" | "count" | "";
export type FieldDef = {
  key: string;
  label: string;
  type: "number" | "bool" | "list" | "choice";
  unit?: FieldUnit;
  /** The limit plans are checked against: asked for first, flagged when missing. */
  key_?: boolean;
  help?: string;
  options?: ReadonlyArray<{ id: string; label: string }>;
};

export type KindDef = { kind: MachineKind; label: string; group: MachineGroup; fields: FieldDef[]; hint?: string };

const num = (key: string, label: string, unit: FieldUnit = "in", key_ = false, help?: string): FieldDef => ({ key, label, type: "number", unit, ...(key_ ? { key_: true } : {}), ...(help ? { help } : {}) });
const bool = (key: string, label: string, help?: string): FieldDef => ({ key, label, type: "bool", ...(help ? { help } : {}) });

/** The router bits a plan can ask for. An edge profile that needs a bit the shop does not list is flagged. */
export const ROUTER_BITS: ReadonlyArray<{ id: string; label: string }> = [
  { id: "roundover-1/8", label: "Round-over 1/8 in." },
  { id: "roundover-1/4", label: "Round-over 1/4 in." },
  { id: "roundover-3/8", label: "Round-over 3/8 in." },
  { id: "roundover-1/2", label: "Round-over 1/2 in." },
  { id: "chamfer-45", label: "Chamfer 45°" },
  { id: "flush-trim", label: "Flush trim / pattern" },
  { id: "straight-1/4", label: "Straight or spiral 1/4 in." },
  { id: "straight-3/8", label: "Straight or spiral 3/8 in." },
  { id: "straight-1/2", label: "Straight or spiral 1/2 in." },
  { id: "rabbet", label: "Rabbet set" },
  { id: "slot-1/4", label: "Slot cutter 1/4 in." },
  { id: "cove-1/2", label: "Cove 1/2 in." },
  { id: "ogee", label: "Roman ogee" },
  { id: "core-box-1/2", label: "Core box (round nose) 1/2 in. — juice grooves" },
  { id: "dovetail-14", label: "Dovetail 14°" },
  { id: "surfacing", label: "Surfacing / slab-flattening bit" },
];

export const HAND_PLANES: ReadonlyArray<{ id: string; label: string }> = [
  { id: "block", label: "Block plane" },
  { id: "smoother", label: "Smoothing plane (No. 4)" },
  { id: "jack", label: "Jack plane (No. 5)" },
  { id: "jointer", label: "Jointer plane (No. 7)" },
  { id: "shoulder", label: "Shoulder plane" },
  { id: "router-plane", label: "Router plane" },
  { id: "spokeshave", label: "Spokeshave (for curves)" },
];

export const HAND_SAWS: ReadonlyArray<{ id: string; label: string }> = [
  { id: "crosscut", label: "Crosscut / panel saw" },
  { id: "rip", label: "Rip saw" },
  { id: "tenon", label: "Tenon or carcass saw" },
  { id: "dovetail", label: "Dovetail saw" },
  { id: "pull", label: "Japanese pull saw (ryoba / dozuki)" },
  { id: "flush", label: "Flush-cut saw" },
];

export const DOMINO_CUTTERS = ["4", "5", "6", "8", "10", "12", "14"].map((mm) => ({ id: mm, label: `${mm} mm` }));
export const DOWEL_SIZES = ["1/4", "5/16", "3/8", "1/2"].map((s) => ({ id: s, label: `${s} in.` }));
export const CLAMP_STYLES = [
  { id: "parallel", label: "Parallel-jaw" },
  { id: "bar", label: "Bar / F-style" },
  { id: "pipe", label: "Pipe" },
  { id: "strap", label: "Band / strap" },
  { id: "hand", label: "Handscrew / spring / quick-grip" },
];

// prettier-ignore
export const MACHINE_KINDS: readonly KindDef[] = [
  { kind: "table_saw", label: "Table saw", group: "Saws", fields: [num("depth90In", "Cut depth at 90°", "in", true), num("depth45In", "Cut depth at 45°"), num("ripIn", "Rip capacity (fence to blade)", "in", true), bool("dado", "Takes a dado stack"), num("dadoMaxIn", "Widest dado"), bool("sled", "Crosscut sled or good mitre gauge"), bool("taperJig", "Tapering jig"), bool("tenonJig", "Tenoning jig")] },
  { kind: "miter_saw", label: "Mitre saw", group: "Saws", fields: [num("crosscutIn", "Widest crosscut at 90°", "in", true), num("cutHeightIn", "Thickest stock it crosscuts"), bool("sliding", "Sliding")] },
  { kind: "track_saw", label: "Track saw", group: "Saws", fields: [num("depth90In", "Cut depth at 90°", "in", true), num("trackIn", "Longest track")] },
  { kind: "circular_saw", label: "Circular saw", group: "Saws", fields: [num("depth90In", "Cut depth at 90°", "in", true), bool("guide", "Straightedge or rip guide")] },
  { kind: "jigsaw", label: "Jigsaw", group: "Saws", fields: [] },
  { kind: "band_saw", label: "Band saw", group: "Saws", fields: [num("resawIn", "Resaw height", "in", true), num("throatIn", "Throat"), bool("fence", "Resaw fence")] },
  { kind: "scroll_saw", label: "Scroll saw", group: "Saws", fields: [num("throatIn", "Throat")] },
  { kind: "planer", label: "Thickness planer", group: "Milling", fields: [num("widthIn", "Widest board", "in", true), num("thickMaxIn", "Thickest board"), num("thickMinIn", "Thinnest board"), num("lengthMinIn", "Shortest board", "in", false, "From the manual. Boards shorter than this must not be planed."), bool("helical", "Helical / spiral head")] },
  { kind: "jointer", label: "Jointer", group: "Milling", fields: [num("widthIn", "Widest face", "in", true), num("bedIn", "Bed length")] },
  { kind: "drum_sander", label: "Drum sander", group: "Milling", fields: [num("drumIn", "Drum width", "in", true), bool("openEnd", "Open end (a panel twice the drum's width in two passes)"), num("thickMaxIn", "Thickest work"), num("thickMinIn", "Thinnest work"), num("lengthMinIn", "Shortest work")] },
  { kind: "router", label: "Router", group: "Shaping", fields: [bool("half", "Takes 1/2 in. shank bits"), bool("plunge", "Plunge base"), { key: "bits", label: "Bits on hand", type: "list", options: ROUTER_BITS }, bool("flatSled", "Slab-flattening sled or rails"), bool("mortiseJig", "Mortising jig or edge guide")] },
  { kind: "router_table", label: "Router table", group: "Shaping", fields: [bool("fence", "Fence"), bool("lift", "Lift")] },
  { kind: "cnc", label: "CNC router", group: "Shaping", fields: [num("xIn", "Cutting area, X", "in", true), num("yIn", "Cutting area, Y", "in", true), num("zIn", "Z travel")] },
  { kind: "laser", label: "Laser cutter / engraver", group: "Shaping", fields: [num("xIn", "Work area, X", "in", true), num("yIn", "Work area, Y", "in", true), num("watts", "Laser power", "w")] },
  { kind: "lathe", label: "Lathe", group: "Shaping", fields: [num("swingIn", "Swing over bed", "in", true), num("centersIn", "Between centres", "in", true)] },
  { kind: "drill_press", label: "Drill press", group: "Joinery", fields: [num("swingIn", "Swing"), num("quillIn", "Quill travel")] },
  { kind: "drill", label: "Drill / driver", group: "Joinery", fields: [] },
  { kind: "mortiser", label: "Hollow-chisel mortiser", group: "Joinery", fields: [] },
  { kind: "domino", label: "Domino joiner", group: "Joinery", fields: [{ key: "cutters", label: "Cutters on hand", type: "list", options: DOMINO_CUTTERS }, num("depthMm", "Deepest mortise", "mm", true)] },
  { kind: "biscuit_joiner", label: "Biscuit joiner", group: "Joinery", fields: [] },
  { kind: "dowel_jig", label: "Dowelling jig", group: "Joinery", fields: [{ key: "sizes", label: "Dowel sizes", type: "list", options: DOWEL_SIZES }] },
  { kind: "pocket_jig", label: "Pocket-hole jig", group: "Joinery", fields: [num("thickMinIn", "Thinnest stock"), num("thickMaxIn", "Thickest stock")] },
  { kind: "dovetail_jig", label: "Dovetail jig", group: "Joinery", fields: [num("widthIn", "Widest board", "in", true)] },
  { kind: "belt_sander", label: "Belt sander", group: "Sanding", fields: [] },
  { kind: "orbital_sander", label: "Random-orbit sander", group: "Sanding", fields: [] },
  { kind: "spindle_sander", label: "Spindle sander", group: "Sanding", fields: [] },
  { kind: "clamps", label: "Clamps", group: "Clamping and benches", hint: "One row for each set: six 24-inch bar clamps, four 50-inch parallel clamps.", fields: [num("qty", "How many", "count", true), num("openingIn", "Opening", "in", true), { key: "style", label: "Style", type: "choice", options: CLAMP_STYLES }] },
  { kind: "workbench", label: "Workbench", group: "Clamping and benches", fields: [num("lengthIn", "Length"), bool("vise", "Vise")] },
  { kind: "hand_plane", label: "Hand planes", group: "Hand tools", fields: [{ key: "types", label: "Planes", type: "list", options: HAND_PLANES }] },
  { kind: "chisels", label: "Chisels", group: "Hand tools", fields: [bool("mortise", "Mortise chisels")] },
  { kind: "hand_saw", label: "Hand saws", group: "Hand tools", fields: [{ key: "types", label: "Saws", type: "list", options: HAND_SAWS }] },
  { kind: "card_scraper", label: "Card scraper", group: "Hand tools", fields: [] },
  { kind: "measuring", label: "Measuring and marking", group: "Hand tools", fields: [bool("meter", "Moisture meter"), bool("calipers", "Calipers")] },
  { kind: "dust_collection", label: "Dust collection", group: "Finishing and dust", fields: [{ key: "style", label: "Kind", type: "choice", options: [{ id: "vac", label: "Shop vacuum" }, { id: "collector", label: "Dust collector" }, { id: "both", label: "Collector and air filter" }] }] },
  { kind: "spray_gun", label: "Spray equipment (HVLP)", group: "Finishing and dust", fields: [] },
  { kind: "finishing_basic", label: "Brushes, rags and pads", group: "Finishing and dust", fields: [] },
];

const KIND_BY_ID = new Map(MACHINE_KINDS.map((k) => [k.kind, k]));
export const MACHINE_GROUPS: readonly MachineGroup[] = ["Saws", "Milling", "Shaping", "Joinery", "Sanding", "Clamping and benches", "Hand tools", "Finishing and dust"];

export function kindDef(kind: MachineKind): KindDef {
  const d = KIND_BY_ID.get(kind);
  if (!d) throw new Error(`wood shop: unknown machine kind ${kind}`);
  return d;
}

export function isMachineKind(x: unknown): x is MachineKind {
  return typeof x === "string" && KIND_BY_ID.has(x as MachineKind);
}

export type SpecValue = number | boolean | string | string[] | null;

export type Machine = {
  id: string;
  kind: MachineKind;
  maker: string;
  model: string;
  /** The shop's own name for it ("the big planer"). */
  label: string;
  specs: Record<string, SpecValue>;
  /** Spec keys filled from the catalog that the shop has not confirmed against its own machine. */
  toConfirm: string[];
  catalogId: string | null;
  /** What an hour of running it costs (blades, belts, power), when the shop tracks it. */
  costPerHour: number | null;
  note: string;
};

export type Worker = {
  id: string;
  name: string;
  /** Dollars an hour this person's time costs the job; null = not set yet (the profit page says so). */
  rate: number | null;
  skill: Skill;
  hoursPerDay: number;
};

export type ShopMoney = {
  /** Shop overhead charged to a job for each labor hour (rent, power, insurance, tooling) — the shop's own figure. */
  overheadPerLaborHour: number;
  /** Extra on top of the estimated cost for the unknown, percent. */
  contingencyPct: number;
  /** The margin the shop wants on a job, percent of the selling price. */
  targetMarginPct: number;
  /** Added to the lumber for mistakes and hidden defects, percent (the cut plan's own offcuts are already in it). */
  wastePct: number;
  /** Sandpaper, rags, tape and the like, dollars per square foot finished; null = not set. */
  suppliesPerSqFt: number | null;
};

export type ShopSetup = {
  kerfIn: number;
  /** Taken off a rough board's thickness to flatten and plane it. */
  millingAllowanceIn: number;
  /** Added to each part's length and width when it is first cut from the board, trimmed off later. */
  lengthAllowanceIn: number;
  widthAllowanceIn: number;
  /** Cut from each end of a rough board before anything is laid out on it (checks). */
  endTrimIn: number;
  climateId: string;
  /** The wood's moisture content when it is worked, percent. A pin meter says; 8 is common for kiln-dried stock acclimated in a heated shop. */
  shopMcPct: number;
};

export type ShopProfile = {
  v: 1;
  name: string;
  skill: Skill;
  machines: Machine[];
  workers: Worker[];
  money: ShopMoney;
  setup: ShopSetup;
  /** What the shop pays: "glue:<id>" a gallon, "finish:<id>" a container, "epoxy:<id>" a gallon, "hw:<name>" each,
   *  "lumber:<species>:4/4" a board foot (beats the reference list). Nothing here is filled in for the shop. */
  prices: Record<string, number>;
  /** Its own pace against the time book (1 = as written): learned from finished jobs, set by the shop. */
  timeFactor: number;
  updatedAt: string | null;
};

export const DEFAULT_SETUP: ShopSetup = { kerfIn: 0.125, millingAllowanceIn: 0.25, lengthAllowanceIn: 1, widthAllowanceIn: 0.25, endTrimIn: 1, climateId: "heated-cold", shopMcPct: 8 };
export const DEFAULT_MONEY: ShopMoney = { overheadPerLaborHour: 0, contingencyPct: 0, targetMarginPct: 30, wastePct: 0, suppliesPerSqFt: null };

export function emptyShop(): ShopProfile {
  return { v: 1, name: "My woodshop", skill: "intermediate", machines: [], workers: [{ id: "w1", name: "Me", rate: null, skill: "intermediate", hoursPerDay: 8 }], money: { ...DEFAULT_MONEY }, setup: { ...DEFAULT_SETUP }, prices: {}, timeFactor: 1, updatedAt: null };
}

// ── Reading a profile that came from storage or a form: nothing trusted, nothing invented ───────────────────────────

const str = (v: unknown, max = 120): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const posNum = (v: unknown, max = 100000): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= max ? n : null;
};

export function cleanSpec(def: FieldDef, v: unknown): SpecValue {
  if (def.type === "number") {
    const n = posNum(v);
    return n !== null && n > 0 ? n : null;
  }
  if (def.type === "bool") return v === true;
  if (def.type === "choice") return def.options?.some((o) => o.id === v) ? (v as string) : null;
  const ids = new Set((def.options ?? []).map((o) => o.id));
  return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && ids.has(x)))] : [];
}

export function cleanMachine(raw: unknown): Machine | null {
  const o = raw as Partial<Machine> | null;
  if (!o || typeof o !== "object" || !isMachineKind(o.kind)) return null;
  const def = kindDef(o.kind);
  const specs: Record<string, SpecValue> = {};
  const given = (o.specs && typeof o.specs === "object" ? o.specs : {}) as Record<string, unknown>;
  for (const f of def.fields) specs[f.key] = cleanSpec(f, given[f.key]);
  const keys = new Set(def.fields.map((f) => f.key));
  return {
    id: str(o.id, 40) || `m${Math.random().toString(36).slice(2, 10)}`,
    kind: o.kind,
    maker: str(o.maker, 60),
    model: str(o.model, 80),
    label: str(o.label, 80),
    specs,
    toConfirm: Array.isArray(o.toConfirm) ? o.toConfirm.filter((k): k is string => typeof k === "string" && keys.has(k) && specs[k] !== null) : [],
    catalogId: str(o.catalogId, 60) || null,
    costPerHour: posNum(o.costPerHour, 1000),
    note: str(o.note, 400),
  };
}

const isSkill = (v: unknown): v is Skill => v === "beginner" || v === "intermediate" || v === "pro";

export function cleanShop(raw: unknown): ShopProfile {
  const base = emptyShop();
  const o = raw as Partial<ShopProfile> | null;
  if (!o || typeof o !== "object") return base;
  const machines = (Array.isArray(o.machines) ? o.machines : []).map(cleanMachine).filter((m): m is Machine => m !== null).slice(0, 200);
  const workers = (Array.isArray(o.workers) ? o.workers : [])
    .map((w): Worker | null => {
      const x = w as Partial<Worker> | null;
      if (!x || typeof x !== "object") return null;
      return { id: str(x.id, 40) || `w${Math.random().toString(36).slice(2, 8)}`, name: str(x.name, 60) || "Worker", rate: posNum(x.rate, 1000), skill: isSkill(x.skill) ? x.skill : "intermediate", hoursPerDay: Math.min(16, Math.max(1, posNum(x.hoursPerDay, 24) ?? 8)) };
    })
    .filter((w): w is Worker => w !== null)
    .slice(0, 12);
  const m = (o.money ?? {}) as Partial<ShopMoney>;
  const s = (o.setup ?? {}) as Partial<ShopSetup>;
  const within = (v: unknown, lo: number, hi: number, d: number) => {
    const n = posNum(v);
    return n !== null && n >= lo && n <= hi ? n : d;
  };
  return {
    v: 1,
    name: str(o.name, 80) || base.name,
    skill: isSkill(o.skill) ? o.skill : base.skill,
    machines,
    workers: workers.length ? workers : base.workers,
    money: {
      overheadPerLaborHour: within(m.overheadPerLaborHour, 0, 1000, 0),
      contingencyPct: within(m.contingencyPct, 0, 100, 0),
      targetMarginPct: within(m.targetMarginPct, 0, 95, 30),
      wastePct: within(m.wastePct, 0, 100, 0),
      suppliesPerSqFt: posNum(m.suppliesPerSqFt, 100),
    },
    prices: Object.fromEntries(
      Object.entries(o.prices && typeof o.prices === "object" ? (o.prices as Record<string, unknown>) : {})
        .filter(([k, v]) => /^(glue|finish|epoxy|hw|lumber|sheet):[\w .×/:,()#-]{1,80}$/.test(k) && typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100000)
        .slice(0, 300) as Array<[string, number]>,
    ),
    timeFactor: within(o.timeFactor, 0.3, 3, 1),
    setup: {
      kerfIn: within(s.kerfIn, 0.03, 0.25, DEFAULT_SETUP.kerfIn),
      millingAllowanceIn: within(s.millingAllowanceIn, 0, 1, DEFAULT_SETUP.millingAllowanceIn),
      lengthAllowanceIn: within(s.lengthAllowanceIn, 0, 6, DEFAULT_SETUP.lengthAllowanceIn),
      widthAllowanceIn: within(s.widthAllowanceIn, 0, 2, DEFAULT_SETUP.widthAllowanceIn),
      endTrimIn: within(s.endTrimIn, 0, 6, DEFAULT_SETUP.endTrimIn),
      climateId: str(s.climateId, 40) || DEFAULT_SETUP.climateId,
      shopMcPct: within(s.shopMcPct, 4, 20, DEFAULT_SETUP.shopMcPct),
    },
    updatedAt: typeof o.updatedAt === "string" ? o.updatedAt : null,
  };
}

// ── What the shop can do ─────────────────────────────────────────────────────────────────────────────────────────

export function machinesOf(shop: ShopProfile, kind: MachineKind): Machine[] {
  return shop.machines.filter((m) => m.kind === kind);
}

export function hasKind(shop: ShopProfile, ...kinds: MachineKind[]): boolean {
  return shop.machines.some((m) => kinds.includes(m.kind));
}

/** What the shop calls a machine: its own label, else maker and model, else the kind. */
export function machineName(m: Machine): string {
  return m.label || [m.maker, m.model].filter(Boolean).join(" ") || kindDef(m.kind).label;
}

export type Capacity =
  | { state: "none" }
  /** A machine of the kind is in the shop, but this limit was never entered. */
  | { state: "unknown"; machine: Machine }
  /** `toConfirm`: the figure is the catalog's, not yet checked against the shop's own machine. */
  | { state: "known"; value: number; machine: Machine; toConfirm: boolean };

/** The best (largest) value of a numeric limit across the shop's machines of this kind. */
export function capacity(shop: ShopProfile, kind: MachineKind, field: string): Capacity {
  const all = machinesOf(shop, kind);
  if (!all.length) return { state: "none" };
  let best: { value: number; machine: Machine } | null = null;
  for (const m of all) {
    const v = m.specs[field];
    if (typeof v === "number" && v > 0 && (!best || v > best.value)) best = { value: v, machine: m };
  }
  if (!best) return { state: "unknown", machine: all[0] };
  return { state: "known", value: best.value, machine: best.machine, toConfirm: best.machine.toConfirm.includes(field) };
}

/** Any machine of the kind has this switch on (a dado stack, a tapering jig, a plunge base). */
export function flagOn(shop: ShopProfile, kind: MachineKind, field: string): Machine | null {
  return machinesOf(shop, kind).find((m) => m.specs[field] === true) ?? null;
}

/** Any machine of the kind lists this item (a router bit, a plane, a Domino cutter). */
export function listHas(shop: ShopProfile, kind: MachineKind, field: string, item: string): Machine | null {
  return machinesOf(shop, kind).find((m) => { const v = m.specs[field]; return Array.isArray(v) ? v.includes(item) : v === item; }) ?? null;
}

/** How many clamps open at least this far. */
export function clampsOpening(shop: ShopProfile, openingIn: number): number {
  let n = 0;
  for (const m of machinesOf(shop, "clamps")) {
    const open = m.specs.openingIn;
    const qty = m.specs.qty;
    if (typeof open === "number" && typeof qty === "number" && open + 1e-6 >= openingIn) n += Math.floor(qty);
  }
  return n;
}

/** The widest opening among the shop's clamps, or null when none is entered. */
export function widestClampIn(shop: ShopProfile): number | null {
  let best: number | null = null;
  for (const m of machinesOf(shop, "clamps")) {
    const open = m.specs.openingIn;
    if (typeof open === "number" && (best === null || open > best)) best = open;
  }
  return best;
}

/** The limits a shop should fill in first: key limits of machines it lists that are still empty. */
export function missingLimits(shop: ShopProfile): Array<{ machine: Machine; field: FieldDef }> {
  const out: Array<{ machine: Machine; field: FieldDef }> = [];
  for (const m of shop.machines) for (const f of kindDef(m.kind).fields) if (f.key_ && (m.specs[f.key] === null || m.specs[f.key] === undefined)) out.push({ machine: m, field: f });
  return out;
}

/** Catalog figures the shop has not confirmed yet. */
export function unconfirmed(shop: ShopProfile): Array<{ machine: Machine; field: FieldDef }> {
  const out: Array<{ machine: Machine; field: FieldDef }> = [];
  for (const m of shop.machines) for (const f of kindDef(m.kind).fields) if (m.toConfirm.includes(f.key)) out.push({ machine: m, field: f });
  return out;
}

/** The lowest-paid rate among the workers who have one, the highest, and whether anyone's is missing. */
export function laborRates(shop: ShopProfile): { rates: number[]; missing: number } {
  const rates = shop.workers.map((w) => w.rate).filter((r): r is number => r !== null && r > 0);
  return { rates, missing: shop.workers.length - rates.length };
}
