// STAGES FROM THE BUDGET (2026-11-18 — owner: "if I have a budget list, it pretty much matches the stages. And if
// it's for example budget for foundation, it's $20,000. So this stage probably could have substage like a backfill,
// so make it smart."). Pure.
//
// A builder's budget is a list of the WORK — site prep, foundation, framing, roofing, plumbing — with a figure
// beside each, and a few lines that are money only (contingency, the fee, the loan). So the stages can be read off
// it: each line of work becomes a stage, in the order a building goes up, carrying its figure and the steps the work
// is made of (Foundation → lay out and excavate, footings, walls or slab, waterproofing, backfill, the inspection).
//
//   · stagesFromBudget — the budget's lines → the stages to offer: which lines are work (ticked) and which are
//     money only (left out, with the reason), the building order, the steps, two lines of one work made one stage.
//   · stageBudgets     — the other way round, for the Stages card: what the budget holds for each stage, by the
//     same reading — "Framing" finds "Framing lumber" and "Framing labor". Nothing is stored for the link.
//
// The book below is the common lines of a remodel and a new home. A line it does not know is still a stage — the
// budget says it is work — placed after the line before it, with the steps the stage templates have for a stage of
// that name ("Kitchen" → the kitchen remodel's), or none.
import { suggestTasks } from "./shared";

export type BudgetLine = { name: string; amount: number };

type BookEntry = {
  key: string;
  /** The stage's name when two of the budget's lines are this one work. */
  name: string;
  /** Where it falls in the order a building goes up. */
  order: number;
  re: RegExp;
  steps: readonly string[];
};

/** Money only: a line of the budget that is not a step of the work. Read BEFORE the book, after permits and design
 *  (which are steps: nothing starts without them). */
const MONEY_ONLY: ReadonlyArray<[RegExp, string]> = [
  [/contingenc|reserve|buffer|cushion/i, "a reserve, not a step of the work"],
  [/overhead|profit|mark-?up|margin|\bo\s*&\s*p\b|contractor'?s? fee|builder'?s? fee|management fee|general conditions|supervision|project management/i, "the builder's own fee, not a step of the work"],
  [/insurance|builder'?s? risk|\bbond(s|ing)?\b|warranty/i, "insurance, not a step of the work"],
  [/\bloan\b|interest|financ|closing costs?|lender|draw fee|origination|apprais/i, "the loan's cost, not a step of the work"],
  [/\btax(es)?\b|sales tax/i, "tax, not a step of the work"],
  [/land (cost|purchase|acquisition)|lot (cost|purchase|price)|realtor|commission|marketing|staging/i, "buying or selling, not a step of the work"],
  [/dumpster|porta|portable toilet|temporary (power|utilit|fenc|toilet|heat)|temp (power|fence)|equipment rental|tool rental|misc|miscellaneous|^other\b/i, "a running cost, not a step of the work"],
  [/^(materials?|labor|labour|subcontractors?|subs|equipment( (&|and) rentals)?)$/i, "a kind of cost, not a step of the work"],
];

// The book, in the order the names are TRIED (the narrow before the wide: "concrete driveway" is flatwork, not the
// foundation). `order` is the building's order, not this list's.
const BOOK: readonly BookEntry[] = [
  { key: "permits", name: "Permits", order: 20, re: /permit|impact fee|plan review|utility (connection|hook-?up|tap) fee|inspection fees?/i, steps: ["Apply for the building permit", "Pay the impact and utility fees", "Permit issued and posted on site"] },
  { key: "design", name: "Plans and engineering", order: 10, re: /\bplans?\b|design|architect|engineer|drafting|blueprint|survey|soils|geotech/i, steps: ["Survey and site measure", "Plans drawn and approved by the client", "Engineering stamped"] },
  { key: "flatwork", name: "Driveway and flatwork", order: 200, re: /driveway|flatwork|sidewalk|walkway|\bpatio\b(?! cover)|paving|asphalt|\bcurb/i, steps: ["Grade, base and forms", "Pour or pave", "Cure, strip the forms and clean up"] },
  { key: "septic", name: "Septic", order: 46, re: /septic|drain ?field|\bperc\b/i, steps: ["Septic design and permit", "Tank set", "Drainfield installed", "Septic inspection and cover"] },
  { key: "well", name: "Well", order: 47, re: /\bwell\b|pump house|pressure tank/i, steps: ["Well drilled", "Pump, pressure tank and the line to the house", "Water test"] },
  { key: "demolition", name: "Demolition", order: 30, re: /\bdemo\b|demolition|tear-?(out|off)|abatement|asbestos|haul-?(off|away)/i, steps: ["Protect what stays and shut off the utilities", "Demolition", "Haul away and clean up"] },
  { key: "site", name: "Site work", order: 40, re: /site ?(prep|work|development)|clearing|grubbing|excavat|grading|earth-?work|erosion|lot prep|rough grade/i, steps: ["Call 811 — utilities located", "Clear and grub the lot", "Erosion control and the construction entrance", "Rough grade and stake the building"] },
  { key: "utilities", name: "Utilities", order: 45, re: /utilit|trench|sewer|water (line|service|meter|main)|power (drop|service|line)|gas (line|service)|meter base/i, steps: ["Trench for water, sewer and power", "Utilities run to the building", "Utility inspections", "Backfill the trenches"] },
  { key: "foundation", name: "Foundation", order: 50, re: /foundation|footing|stem ?wall|\bslab\b|basement|crawl ?space|concrete|rebar|backfill|waterproof(?!.*(shower|tile))/i, steps: ["Lay out and excavate", "Form and pour the footings", "Foundation walls or slab, with the under-slab plumbing", "Waterproofing and drain tile", "Backfill and compact", "Foundation inspection"] },
  { key: "framing", name: "Framing", order: 60, re: /fram(e|ing)|lumber|truss|structural|sheathing|rough carpentry|carpentry rough|steel beam/i, steps: ["Floor system", "Walls framed and stood", "Trusses or rafters set", "Sheathing and house wrap", "Framing inspection"] },
  { key: "gutters", name: "Gutters", order: 75, re: /gutter|downspout/i, steps: ["Gutters hung", "Downspouts and drains connected"] },
  { key: "roofing", name: "Roofing", order: 70, re: /roof|shingle/i, steps: ["Dry-in: underlayment and flashing", "Roofing installed", "Vents, ridge and edge metal", "Roof checked and the site cleaned"] },
  { key: "garage-door", name: "Garage doors", order: 82, re: /garage door|overhead door/i, steps: ["Garage doors hung", "Openers set and tested"] },
  { key: "plumbing", name: "Plumbing", order: 100, re: /plumb|water heater|tankless/i, steps: ["Under-slab and rough-in plumbing", "Water and drain lines tested", "Rough plumbing inspection", "Fixtures set and trimmed out"] },
  { key: "electrical", name: "Electrical", order: 110, re: /electric|wiring|\bpanel\b|low-?voltage|lighting|light fixtures?|\blights\b/i, steps: ["Service and panel", "Rough-in wiring and boxes", "Rough electrical inspection", "Devices, fixtures and trim-out", "Final electrical inspection"] },
  { key: "fireplace", name: "Fireplace", order: 125, re: /fireplace|chimney|wood ?stove/i, steps: ["Fireplace or stove set and vented", "Hearth and surround", "Inspection"] },
  { key: "hvac", name: "HVAC", order: 120, re: /hvac|heat(ing)?\b|cooling|furnace|air ?condition|\bac\b|mechanical|duct|mini-?split|heat pump|ventilation/i, steps: ["Ducts and line sets roughed in", "Equipment set", "Mechanical inspection", "Start-up, balance and the thermostat"] },
  { key: "insulation", name: "Insulation", order: 130, re: /insulat|air seal|vapor barrier/i, steps: ["Air sealing", "Insulation installed", "Insulation inspection"] },
  { key: "drywall", name: "Drywall", order: 140, re: /drywall|sheet ?rock|gypsum|\btap(e|ing)\b|texture|plaster/i, steps: ["Hang the board", "Tape, mud and sand", "Texture", "Prime"] },
  { key: "cabinets", name: "Cabinets", order: 160, re: /cabinet|vanit/i, steps: ["Cabinets delivered and checked", "Cabinets set and leveled", "Hardware and adjustments"] },
  { key: "countertops", name: "Countertops", order: 165, re: /counter-?tops?|\bcounters?\b|granite|quartz|solid surface/i, steps: ["Template the tops", "Tops fabricated and installed", "Backsplash and sealing"] },
  { key: "tile", name: "Tile", order: 170, re: /\btile|backsplash|shower (pan|surround|walls?)/i, steps: ["Waterproof the wet areas", "Set the tile", "Grout and seal"] },
  { key: "flooring", name: "Flooring", order: 175, re: /floor|carpet|hardwood|\blvp\b|vinyl plank|laminate/i, steps: ["Prep and level the subfloor", "Flooring installed", "Transitions and base shoe"] },
  { key: "painting", name: "Painting", order: 180, re: /paint|\bstain(ing)?\b|finish coats?/i, steps: ["Prep, mask and prime", "Walls and ceilings", "Trim and doors", "Touch-ups"] },
  { key: "fixtures", name: "Appliances and fixtures", order: 185, re: /appliance|fixture|hardware|mirror|shower door|accessor/i, steps: ["Appliances delivered and set", "Fixtures, mirrors and hardware installed", "Everything tested"] },
  { key: "deck", name: "Deck and porch", order: 190, re: /\bdeck|porch|patio cover|pergola/i, steps: ["Footings and posts", "Frame", "Decking, stairs and rails", "Final check"] },
  { key: "interior-trim", name: "Interior doors and trim", order: 150, re: /interior (trim|doors?|finish)|millwork|trim carpentry|finish carpentry|baseboard|casing|crown|\bstairs?\b|stair rail|closet|shelving|doors? (and|&) trim|trim/i, steps: ["Interior doors hung", "Casing, baseboard and crown", "Stairs, rails and built-ins", "Fill, caulk and prep for paint"] },
  { key: "windows", name: "Windows and exterior doors", order: 80, re: /window|exterior doors?|entry door|patio door|skylight|\bdoors?\b/i, steps: ["Check the rough openings against the order", "Set and flash the windows", "Hang the exterior doors", "Seal and adjust"] },
  { key: "siding", name: "Siding and exterior", order: 90, re: /siding|stucco|masonry|brick|stone veneer|exterior (trim|finish|paint)|soffit|fascia|house wrap/i, steps: ["Weather barrier and flashing checked", "Siding or masonry installed", "Trim, soffit and fascia", "Caulk and paint"] },
  { key: "landscaping", name: "Landscaping", order: 210, re: /landscap|\blawn\b|\bsod\b|irrigation|sprinkler|planting|fenc(e|ing)|final grade|retaining wall/i, steps: ["Final grade", "Irrigation", "Planting, sod or seed", "Fence and gates"] },
  { key: "final", name: "Final clean and punch list", order: 220, re: /clean(ing|-?up)?\b|punch|close-?out|walk-?through|final/i, steps: ["Punch list", "Final clean", "Walk-through with the client", "Final inspection and sign-off"] },
];

const tidy = (s: string) => s.replace(/\s+/g, " ").trim();
const norm = (s: string) => tidy(s).toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

/** What a line of the budget is: one of the book's works, money only, or a work the book does not know. */
export function readLine(name: string): { kind: "work"; entry: BookEntry } | { kind: "money"; why: string } | { kind: "unknown" } {
  const n = tidy(name);
  if (!n) return { kind: "unknown" };
  // Permits and plans are steps even though they read like fees.
  const first = BOOK.slice(0, 2).find((e) => e.re.test(n));
  if (first && !/contractor|builder|management/i.test(n)) return { kind: "work", entry: first };
  const money = MONEY_ONLY.find(([re]) => re.test(n));
  if (money) return { kind: "money", why: money[1] };
  const entry = BOOK.find((e) => e.re.test(n));
  return entry ? { kind: "work", entry } : { kind: "unknown" };
}

/** The key a stage and a budget line meet on: the book's work, else the name itself. */
export function workKey(name: string): string {
  const r = readLine(name);
  return r.kind === "work" ? r.entry.key : `name:${norm(name)}`;
}

export type StageDraft = {
  /** The stage's name: the budget's own line, or the work's name when several lines are one work. */
  name: string;
  /** What the budget holds for it. */
  amount: number;
  /** Offered as a stage (ticked). Money-only lines are listed unticked, with `why`. */
  stage: boolean;
  why: string | null;
  /** The steps it is made of — the stage's tasks. Empty for a work the book does not know. */
  steps: string[];
  /** The budget's lines it was read from. */
  lines: string[];
  /** In the book. */
  known: boolean;
  order: number;
};

/** The budget's lines as the stages to offer, in the order a building goes up. */
export function stagesFromBudget(lines: readonly BudgetLine[]): StageDraft[] {
  const drafts = new Map<string, StageDraft>();
  let last = 0;
  let seq = 0;
  for (const raw of lines) {
    const name = tidy(raw.name).slice(0, 80);
    const amount = Number.isFinite(raw.amount) && raw.amount > 0 ? Math.round(raw.amount * 100) / 100 : 0;
    if (!name) continue;
    seq += 1;
    const r = readLine(name);
    if (r.kind === "money") {
      drafts.set(`money:${seq}`, { name, amount, stage: false, why: r.why, steps: [], lines: [name], known: true, order: 1000 + seq });
      continue;
    }
    if (r.kind === "unknown") {
      const key = `name:${norm(name)}`;
      const have = drafts.get(key);
      if (have) {
        have.amount = Math.round((have.amount + amount) * 100) / 100;
        have.lines.push(name);
        continue;
      }
      // A work the book does not know keeps its place: right after the line before it.
      last += 0.01;
      drafts.set(key, { name, amount, stage: true, why: null, steps: suggestTasks(name).slice(0, 6), lines: [name], known: false, order: last });
      continue;
    }
    const have = drafts.get(r.entry.key);
    if (have) {
      // Two lines of one work ("Framing lumber", "Framing labor"): one stage, by the work's own name, the figures added.
      have.amount = Math.round((have.amount + amount) * 100) / 100;
      have.lines.push(name);
      have.name = r.entry.name;
      continue;
    }
    last = r.entry.order;
    drafts.set(r.entry.key, { name, amount, stage: true, why: null, steps: [...r.entry.steps], lines: [name], known: true, order: r.entry.order });
  }
  return [...drafts.values()].sort((a, b) => a.order - b.order);
}

/** Each ticked stage's share of the cost — the stage's weight, so "% done" counts framing more than cleanup. A budget
 *  with no figures weighs them the same. */
export function stageShares(drafts: ReadonlyArray<Pick<StageDraft, "amount">>): number[] {
  const total = drafts.reduce((n, d) => n + Math.max(0, d.amount), 0);
  if (!(total > 0)) return drafts.map(() => (drafts.length ? 1 / drafts.length : 0));
  // A stage with no figure still counts for a little: a zero weight would make it invisible to the percentage.
  const floor = total * 0.01;
  const sum = drafts.reduce((n, d) => n + Math.max(floor, d.amount), 0);
  return drafts.map((d) => Math.max(floor, d.amount) / sum);
}

const SMALL = new Set(["and", "the", "for", "with", "work", "stage", "phase", "new", "all"]);
const wordsOf = (s: string) => norm(s).split(" ").filter((w) => w.length >= 3 && !SMALL.has(w));

/** A stage and a budget line (or two stages) are the same work: the book says so, or — for a work the book does not
 *  know — one's words are all in the other's ("Solar" and "Solar array"), so a stage renamed a little keeps its line. */
export function sameWork(a: string, b: string): boolean {
  const ka = workKey(a);
  const kb = workKey(b);
  if (ka === kb) return true;
  if (!ka.startsWith("name:") || !kb.startsWith("name:")) return false;
  const wa = wordsOf(a);
  const wb = wordsOf(b);
  if (!wa.length || !wb.length) return false;
  const [few, many] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  return few.every((w) => many.includes(w));
}

/** What the budget holds for each stage (and what was spent on those lines), read by the same book — for the
 *  Stages card. A stage no line answers to is not in the map. */
export function stageBudgets(stages: ReadonlyArray<{ id: string; name: string }>, lines: ReadonlyArray<{ name: string; amount: number; spent?: number }>): Map<string, { budget: number; spent: number; lines: string[] }> {
  const work = lines.filter((l) => (l.amount > 0 || (l.spent ?? 0) > 0) && readLine(l.name).kind !== "money");
  const taken = new Set<number>();
  const out = new Map<string, { budget: number; spent: number; lines: string[] }>();
  for (const st of stages) {
    // The first stage of a work takes its lines: two stages named alike do not both claim the same money.
    const mine = work.map((l, i) => ({ l, i })).filter(({ l, i }) => !taken.has(i) && sameWork(st.name, l.name));
    if (!mine.length) continue;
    for (const { i } of mine) taken.add(i);
    out.set(st.id, { budget: Math.round(mine.reduce((n, { l }) => n + Math.max(0, l.amount), 0) * 100) / 100, spent: Math.round(mine.reduce((n, { l }) => n + Math.max(0, l.spent ?? 0), 0) * 100) / 100, lines: mine.map(({ l }) => l.name) });
  }
  return out;
}

/** A budget split only by the kind of cost (materials, labor, subs…) says nothing about the stages. */
const COST_KINDS = /^(materials?|labor|labour|subcontractors?|subs|permits?( & fees| and fees)?|equipment( & rentals| and rentals)?|other)$/i;
export function namesTheWork(lines: readonly BudgetLine[]): boolean {
  const work = lines.filter((l) => l.amount > 0 && !COST_KINDS.test(tidy(l.name)));
  return work.filter((l) => readLine(l.name).kind !== "money").length >= 2;
}

/** The book's works, for the AI's hint and the checks. */
export const KNOWN_WORKS: ReadonlyArray<{ key: string; name: string; order: number }> = BOOK.map((e) => ({ key: e.key, name: e.name, order: e.order })).sort((a, b) => a.order - b.order);

/** The Budget card says "build the stages from this budget"; the Stages card, on the same page, opens its sheet. */
export const STAGES_FROM_BUDGET_EVENT = "jf:stages-from-budget";
