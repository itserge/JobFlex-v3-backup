// ASK THE PLAN — the rules (2026-11-18 — owner: "for the remodeler or contractor to extract from that plan what they
// needed. Like if they're gonna buy something by themselves, so they can request it and get it. Quantity, sizing, or
// whatever it is. Make it smart."). Pure: the shapes, the prompts, the cleaning, the by-rules fallbacks.
//
// A plan set is 20–60 sheets; what a builder needs for one purchase sits on two or three of them (the window
// schedule, the floor plans the windows are drawn on). So a question is answered in four steps:
//
//   1. THE INDEX — once per plan, kept (lib/projectPlans/askServer): what each sheet is and what is on it. A sheet
//      with a text layer (a CAD export) is indexed from its own words, no model; a scan gets one quick look.
//   2. THE PICK — the index and the question → the few sheets that answer it, and what to take off them.
//   3. THE READ — each picked sheet, big, with close-ups and its text layer → rows: item, size, quantity, unit,
//      where, the spec.
//   4. THE LIST — the sheets' rows made one list: the same window on the plan, the elevation and the schedule is one
//      window; what the sheets do not say is said, not guessed.
//
// The rows go on the project's to-buy list (source TAKEOFF), where they are ordered from a supplier.
import { z } from "zod";

// ── what the reader is asked ─────────────────────────────────────────────────

/** The asks a builder makes most, one press each. */
export const ASK_CHIPS: Array<{ label: string; ask: string }> = [
  { label: "Windows", ask: "Every window: its mark, size, type and how many of each" },
  { label: "Doors", ask: "Every door, inside and outside: its mark, size, type, swing and how many of each" },
  { label: "Framing lumber", ask: "Framing lumber: studs, plates, joists, rafters, beams and headers with their sizes, spacing and lengths" },
  { label: "Concrete", ask: "Concrete: footings, foundation walls and slabs with their sizes, thickness and rebar" },
  { label: "Roofing", ask: "Roofing: the roof area, pitch, roofing material, underlayment, flashing and gutters" },
  { label: "Drywall", ask: "Drywall: wall and ceiling areas by room, board type and thickness" },
  { label: "Flooring", ask: "Flooring by room: the material and the area of each room" },
  { label: "Cabinets & tops", ask: "Cabinets and countertops: every cabinet with its size, and countertop lengths" },
  { label: "Plumbing fixtures", ask: "Plumbing fixtures: every sink, toilet, tub, shower, faucet and water heater, by room" },
  { label: "Electrical", ask: "Electrical: outlets, switches, light fixtures, panels and special circuits, counted by type" },
  { label: "Insulation", ask: "Insulation: where it goes, its R-value, type and the areas" },
  { label: "Trim & millwork", ask: "Interior trim and millwork: baseboard, casing and crown by size, with lengths" },
];

export const ASK_MIN = 3;
export const ASK_MAX = 400;
/** How many sheets one question reads closely. */
export const MAX_READ_SHEETS = 6;
/** How many rows one list keeps. */
export const MAX_ROWS = 120;

// ── the index ────────────────────────────────────────────────────────────────

/** One sheet of the set, as the index knows it. */
export type SheetNote = { page: number; title: string; about: string };

// A drawing's or a schedule's own head: up to four words in capitals, then what it is ("WINDOW SCHEDULE", "MAIN FLOOR PLAN").
const HEADS = /\b((?:[A-Z][A-Z&/'-]*\s+){0,4}(?:SCHEDULE|PLAN|PLANS|ELEVATION|ELEVATIONS|SECTION|SECTIONS|DETAIL|DETAILS|NOTES|LEGEND|LAYOUT|DIAGRAM|RISER|SPECIFICATIONS|INDEX))\b/g;

const tidy = (s: string) => s.replace(/\s+/g, " ").trim();

/** A sheet with a text layer, indexed from its own words — no model: the title block, the drawings' and schedules'
 *  own heads, and the start of what is written on it. */
export function noteFromText(page: number, titleText: string, text: string): SheetNote {
  const heads: string[] = [];
  for (const m of text.matchAll(HEADS)) {
    const head = tidy(m[1]);
    if (head.length >= 6 && !heads.includes(head)) heads.push(head);
    if (heads.length >= 14) break;
  }
  const title = tidy(titleText).slice(0, 90) || heads[0] || `Sheet ${page}`;
  const start = tidy(text).slice(0, 320);
  return { page, title, about: tidy(`${heads.join("; ")}${heads.length ? " — " : ""}${start}`).slice(0, 600) };
}

/** Enough words on a sheet to index it without a look (pdfClient's own line for "a scan": under 60 text items). */
export const textIndexes = (textItems: number, text: string) => textItems >= 60 && text.trim().length >= 300;

export const SkimReply = z.object({ title: z.string(), about: z.string() });
export const SKIM_NAME = "plan_skim";
export const SKIM_SYSTEM =
  "You index the sheets of a construction plan set so a builder can find things in it later. From a quick look at one sheet you say what the sheet is called and list what is on it. You never describe what you cannot see.";
export function skimPrompt(page: number, pages: number, images: number): string {
  return [
    `Sheet ${page} of ${pages}. The first picture is the whole sheet, small${images > 1 ? "; the next ones are its quarters — top left, top right, bottom left, bottom right" : ""}.`,
    'title — the sheet\'s own number and title from its title block ("A-3 MAIN FLOOR PLAN"); what it draws when it has none.',
    'about — every drawing, schedule and block of notes on the sheet, by its own title, separated by "; " ("MAIN FLOOR PLAN; WINDOW SCHEDULE; DOOR SCHEDULE; GENERAL FRAMING NOTES"). 400 characters at most.',
  ].join("\n");
}
export function cleanNote(page: number, raw: unknown): SheetNote {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return { page, title: tidy(String(o.title ?? "")).slice(0, 90) || `Sheet ${page}`, about: tidy(String(o.about ?? "")).slice(0, 600) };
}

/** An index as it was kept: every sheet once, in order, or nothing. */
export function cleanIndex(raw: unknown, pages: number): SheetNote[] | null {
  if (!Array.isArray(raw) || raw.length !== pages || pages < 1) return null;
  const out: SheetNote[] = [];
  for (let i = 0; i < raw.length; i++) {
    const o = raw[i] as Record<string, unknown> | null;
    if (!o || Number(o.page) !== i + 1) return null;
    out.push(cleanNote(i + 1, o));
  }
  return out;
}

// ── the pick ─────────────────────────────────────────────────────────────────

export const PickReply = z.object({
  pages: z.array(z.object({ page: z.number(), why: z.string() })),
  focus: z.string(),
  cannot: z.string(),
});
export const PICK_NAME = "plan_pick";
export const PICK_SYSTEM = [
  "You help a builder find things in a construction plan set. You are given the set's index — each sheet with its title and what is on it — and what the builder needs.",
  `Pick the sheets that must be read closely to answer exactly and completely: the schedule that lists it, the plans it is drawn on, the notes or details that specify it. The fewest sheets that answer fully — ${MAX_READ_SHEETS} at most, the most useful first. A schedule beats a drawing; every floor's plan when the thing is on every floor.`,
  "focus — one or two sentences telling the reader of those sheets exactly what to take off them for this builder (what to count, which sizes and specs to copy).",
  'cannot — "" when the set can answer. When nothing in the index could answer (the question is not about this building, or the set has no sheet for it), pages is empty and cannot says so in one plain sentence, naming the kind of sheet that is missing.',
].join("\n");
export function pickPrompt(question: string, notes: SheetNote[]): string {
  return [`THE BUILDER NEEDS: ${question}`, "", `THE SET — ${notes.length} sheet${notes.length === 1 ? "" : "s"}:`, ...notes.map((n) => `p.${n.page} — ${n.title}${n.about ? ` — ${n.about}` : ""}`)].join("\n");
}
export type SheetPick = { pages: Array<{ page: number; why: string }>; focus: string; cannot: string };
export function cleanPick(raw: unknown, pages: number): SheetPick {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const seen = new Set<number>();
  const out: SheetPick["pages"] = [];
  for (const p of Array.isArray(o.pages) ? o.pages : []) {
    const n = Math.round(Number((p as Record<string, unknown>)?.page));
    if (!Number.isFinite(n) || n < 1 || n > pages || seen.has(n)) continue;
    seen.add(n);
    out.push({ page: n, why: tidy(String((p as Record<string, unknown>)?.why ?? "")).slice(0, 160) });
    if (out.length >= MAX_READ_SHEETS) break;
  }
  return { pages: out, focus: tidy(String(o.focus ?? "")).slice(0, 500), cannot: out.length ? "" : tidy(String(o.cannot ?? "")).slice(0, 300) };
}

const STOP = new Set(["the", "and", "for", "with", "all", "every", "each", "its", "how", "many", "what", "size", "sizes", "type", "types", "of", "in", "on", "by", "to", "a", "an", "is", "are", "need", "list", "their", "them", "that", "this", "from", "plan", "plans", "mark", "quantity"]);
export const askWords = (question: string): string[] => [...new Set(question.toLowerCase().match(/[a-z]{3,}/g) ?? [])].filter((w) => !STOP.has(w)).map((w) => w.replace(/(es|s)$/, ""));

/** The pick without a model (it failed, or the limit was reached): the sheets whose index says the asked words most. */
export function pickByWords(question: string, notes: SheetNote[]): SheetPick {
  const words = askWords(question);
  const scored = notes
    .map((n) => {
      const hay = `${n.title} ${n.about}`.toLowerCase();
      const hits = words.filter((w) => w.length >= 3 && hay.includes(w));
      // A schedule lists; a plan shows.
      return { n, score: hits.length * 3 + (hits.length && /schedule/.test(hay) ? 2 : 0) + (hits.length && /plan/.test(hay) ? 1 : 0) };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.n.page - b.n.page)
    .slice(0, MAX_READ_SHEETS);
  if (!scored.length) return { pages: [], focus: "", cannot: "The sheets' titles don't mention that — say it in the words the plans would use (window schedule, floor plan, framing)." };
  return { pages: scored.map((x) => ({ page: x.n.page, why: x.n.title })), focus: question, cannot: "" };
}

// ── the read ─────────────────────────────────────────────────────────────────

export const SURE = ["high", "medium", "low"] as const;
export type Sure = (typeof SURE)[number];

const RowReply = z.object({
  item: z.string(),
  size: z.string(),
  qty: z.number().nullable(),
  unit: z.string(),
  where: z.string(),
  note: z.string(),
  sure: z.enum(SURE),
});
export const SheetReply = z.object({ seen: z.string(), rows: z.array(RowReply) });
export const SHEET_NAME = "plan_sheet";
export const SHEET_SYSTEM = [
  "You read ONE sheet of a construction plan set for a builder who is about to buy materials or order work, and you take off the sheet exactly what answers what they need — nothing else.",
  "Each row is one thing to buy or order:",
  '- item: what it is, with its mark or tag when the sheet gives one ("Window W3", "Door 104", "Beam B2", "Floor joists").',
  '- size: the size and spacing exactly as the sheet writes them (3\'-0" x 5\'-0"; 2x10 @ 16" o.c.; 5/8" Type X; 4" slab). "" when the sheet gives none.',
  "- qty: the number the sheet states, or the number you counted on this sheet. null when this sheet does not let you count or work it out — never a guess.",
  "- unit: each, lf, sf, sy, cy, sheets, squares, lbs… The unit the trade buys it in.",
  '- where: the room, floor, elevation or grid line as the sheet names it ("Kitchen", "Upper floor", "North elevation"). "" when it applies to the whole sheet.',
  "- note: the spec a supplier needs — material, grade, glazing, operation, hand, hardware, finish, manufacturer and model — and how you got the number when you counted or worked it out. Short.",
  "- sure: high when the sheet states it in a schedule, a tag or a note; medium when you counted symbols or read a dimension; low when the print is hard to read or you worked it out from a scale.",
  "Read a schedule row by row and give every row. On a plan, count each mark or symbol once. Trust the sheet's text layer for exact strings when it is given, and the pictures for where things are and how many.",
  "Never invent an item, a size or a number that is not on this sheet. If the sheet has nothing for what they need, rows is empty.",
  "seen — one sentence: what this sheet has for what they need (and what it is missing).",
].join("\n");
export function sheetPrompt(input: { question: string; focus: string; page: number; pages: number; title: string; textLayer: string; images: number; grid: [number, number] | null }): string {
  const tiles = input.images - 1;
  return [
    `THE BUILDER NEEDS: ${input.question}`,
    input.focus ? `TAKE OFF THIS SHEET: ${input.focus}` : "",
    "",
    `Sheet ${input.page} of ${input.pages}${input.title ? ` — ${input.title}` : ""}.`,
    `The first picture is the whole sheet.${tiles > 0 ? ` The next ${tiles} are close-ups of it${input.grid ? `, a ${input.grid[0]} × ${input.grid[1]} grid in reading order (left to right, top to bottom), overlapping a little — a thing on a seam shows in two of them and is still one thing` : ""}.` : ""}`,
    input.textLayer.trim() ? `\nTHE SHEET'S OWN TEXT (exact). Each line is one row of lettering, top of the sheet first: "y=" is its height on the sheet, and "@x…" after a piece of text is where that piece starts from the left edge — the cells of one schedule column share an x, and a mark's "@x" and "y" say where on the plan it sits:\n${input.textLayer}` : "\nThis sheet has no text layer (a scan or drawn lettering) — read it from the pictures.",
  ]
    .filter((x) => x !== "")
    .join("\n");
}

/** One row of a list. `pages`: the sheets it was read off. */
export type PlanItem = { item: string; size: string; qty: number | null; unit: string; where: string; note: string; sure: Sure; pages: number[] };
export type SheetRows = { page: number; title: string; seen: string; rows: PlanItem[] };

const UNIT_WORDS: Record<string, string> = { ea: "each", "ea.": "each", pc: "each", pcs: "each", piece: "each", pieces: "each", unit: "each", units: "each", "": "each", "lin ft": "lf", "linear feet": "lf", "linear ft": "lf", ft: "lf", feet: "lf", "sq ft": "sf", sqft: "sf", "square feet": "sf", "cu yd": "cy", "cubic yards": "cy", yd3: "cy", sheet: "sheets", square: "squares" };
export function unitOf(raw: unknown): string {
  const u = tidy(String(raw ?? "")).toLowerCase().replace(/\.$/, "");
  return (UNIT_WORDS[u] ?? u).slice(0, 20) || "each";
}

function cleanRow(raw: unknown, pages: number[]): PlanItem | null {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const item = tidy(String(o.item ?? "")).slice(0, 120);
  if (!item) return null;
  const q = o.qty === null || o.qty === undefined || o.qty === "" ? NaN : Number(o.qty);
  const qty = Number.isFinite(q) && q > 0 && q <= 1_000_000 ? Math.round(q * 100) / 100 : null;
  const sure = (SURE as readonly string[]).includes(String(o.sure)) ? (o.sure as Sure) : "low";
  return { item, size: tidy(String(o.size ?? "")).slice(0, 80), qty, unit: unitOf(o.unit), where: tidy(String(o.where ?? "")).slice(0, 80), note: tidy(String(o.note ?? "")).slice(0, 240), sure: qty === null && sure === "high" ? "medium" : sure, pages };
}

export function cleanSheet(page: number, title: string, raw: unknown): SheetRows {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rows = (Array.isArray(o.rows) ? o.rows : []).map((r) => cleanRow(r, [page])).filter((r): r is PlanItem => !!r).slice(0, MAX_ROWS);
  return { page, title, seen: tidy(String(o.seen ?? "")).slice(0, 300), rows };
}

// ── the list ─────────────────────────────────────────────────────────────────

export const AnswerReply = z.object({
  answer: z.string(),
  rows: z.array(RowReply.extend({ pages: z.array(z.number()) })),
  check: z.array(z.string()),
});
export const ANSWER_NAME = "plan_answer";
export const ANSWER_SYSTEM = [
  "You make ONE buying list for a builder out of what was read off several sheets of the same plan set.",
  "The same thing is on more than one sheet — a window is drawn on the floor plan, drawn again on the elevation, and listed in the window schedule. It is ONE thing: never add the same item up across sheets.",
  "- A schedule's quantity wins. When the schedule lists the item without a quantity, use the count from the plan it is drawn on. When two floors' plans each show their own, add the floors.",
  "- When sheets disagree, keep the schedule's figure and say so in check.",
  "- One row per distinct item and size. Keep marks, sizes and specs exactly as read; put the fullest spec in note; where = the places it goes, short.",
  "- qty stays null when no sheet let it be counted — say in note what to measure. Never guess a number to fill a row.",
  "- sure: the weakest of what the row rests on.",
  "- pages: the sheets the row came from.",
  "answer — two or three plain sentences for a contractor: what the list is, the totals that matter (\"14 windows in 5 sizes\"), and what the plans do not say. No preamble.",
  "check — up to five short things to verify before ordering (a count that came from a drawing, sheets that disagree, a size that was hard to read, something the set does not show). Empty when there is nothing.",
  "Only what the sheets' rows say: no item, size or number of your own.",
].join("\n");
export function answerPrompt(question: string, sheets: SheetRows[]): string {
  return [
    `THE BUILDER NEEDS: ${question}`,
    "",
    ...sheets.flatMap((sh) => [
      `── p.${sh.page}${sh.title ? ` — ${sh.title}` : ""}: ${sh.seen || (sh.rows.length ? "" : "nothing for this")}`,
      ...sh.rows.map((r) => JSON.stringify({ item: r.item, size: r.size, qty: r.qty, unit: r.unit, where: r.where, note: r.note, sure: r.sure })),
      "",
    ]),
  ].join("\n");
}

export type PlanAnswer = { answer: string; rows: PlanItem[]; check: string[]; pages: number[] };

export function cleanAnswer(raw: unknown, sheets: SheetRows[]): PlanAnswer {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const read = new Set(sheets.map((s) => s.page));
  const rows = (Array.isArray(o.rows) ? o.rows : [])
    .map((r) => {
      const pg = [...new Set((Array.isArray((r as Record<string, unknown>)?.pages) ? ((r as Record<string, unknown>).pages as unknown[]) : []).map((n) => Math.round(Number(n))).filter((n) => read.has(n)))].sort((a, b) => a - b);
      return cleanRow(r, pg);
    })
    .filter((r): r is PlanItem => !!r)
    .slice(0, MAX_ROWS);
  const check = (Array.isArray(o.check) ? o.check : []).map((c) => tidy(String(c ?? "")).slice(0, 200)).filter(Boolean).slice(0, 5);
  return { answer: tidy(String(o.answer ?? "")).slice(0, 600), rows, check, pages: [...read].sort((a, b) => a - b) };
}

const keyOf = (r: PlanItem) => `${r.item.toLowerCase()}|${r.size.toLowerCase().replace(/\s+/g, "")}`;
const weaker = (a: Sure, b: Sure): Sure => (SURE.indexOf(a) >= SURE.indexOf(b) ? a : b);

/** The list without a model (it failed): the sheets' rows, the same item and size kept once — the row with a number
 *  from the sheet that is surest of it — never added up across sheets, and the builder told to check. */
export function answerByRules(sheets: SheetRows[]): PlanAnswer {
  const byKey = new Map<string, PlanItem>();
  for (const sh of sheets) {
    for (const r of sh.rows) {
      const k = keyOf(r);
      const have = byKey.get(k);
      if (!have) {
        byKey.set(k, { ...r, pages: [...r.pages] });
        continue;
      }
      const better = have.qty === null ? r.qty !== null : r.qty !== null && SURE.indexOf(r.sure) < SURE.indexOf(have.sure);
      const pages = [...new Set([...have.pages, ...r.pages])].sort((a, b) => a - b);
      byKey.set(k, better ? { ...r, note: r.note || have.note, where: r.where || have.where, sure: weaker(r.sure, "medium"), pages } : { ...have, note: have.note || r.note, where: have.where || r.where, pages });
    }
  }
  const rows = [...byKey.values()].slice(0, MAX_ROWS);
  const many = sheets.filter((s) => s.rows.length).length > 1;
  return {
    answer: rows.length ? `${rows.length} line${rows.length === 1 ? "" : "s"} read off ${sheets.length === 1 ? "one sheet" : `${sheets.length} sheets`}.` : "Those sheets have nothing for that.",
    rows,
    check: many ? ["These lines came from more than one sheet — where the same item is on two sheets, one count was kept. Check the counts before ordering."] : [],
    pages: sheets.map((s) => s.page).sort((a, b) => a - b),
  };
}

// ── onto the to-buy list ─────────────────────────────────────────────────────

/** A row as a to-buy line: "Window W3 — 3'-0" x 5'-0" (double-hung, tempered)". */
export function buyName(r: Pick<PlanItem, "item" | "size" | "note">): string {
  const base = r.size ? `${r.item} — ${r.size}` : r.item;
  const spec = r.note && base.length + r.note.length <= 150 ? ` (${r.note})` : "";
  return `${base}${spec}`.slice(0, 200);
}

/** The list as words to paste into a message or a spreadsheet: tab between columns. */
export function listAsText(rows: PlanItem[]): string {
  return ["Item\tSize\tQty\tUnit\tWhere\tNote", ...rows.map((r) => [r.item, r.size, r.qty ?? "", r.unit, r.where, r.note].join("\t"))].join("\n");
}

/** A kept answer, as the card lists it. */
export type SavedAsk = { id: string; at: string; question: string; result: PlanAnswer };
export const MAX_SAVED = 8;

export function cleanSaved(raw: unknown): SavedAsk[] {
  if (!Array.isArray(raw)) return [];
  const out: SavedAsk[] = [];
  for (const x of raw) {
    const o = x as Record<string, unknown> | null;
    if (!o || typeof o.id !== "string" || typeof o.question !== "string" || !o.result || typeof o.result !== "object") continue;
    const res = o.result as Record<string, unknown>;
    const pages = (Array.isArray(res.pages) ? res.pages : []).map((n) => Math.round(Number(n))).filter((n) => Number.isFinite(n) && n > 0);
    const rows = (Array.isArray(res.rows) ? res.rows : [])
      .map((r) => cleanRow(r, (Array.isArray((r as Record<string, unknown>)?.pages) ? ((r as Record<string, unknown>).pages as unknown[]) : []).map((n) => Math.round(Number(n))).filter((n) => Number.isFinite(n) && n > 0)))
      .filter((r): r is PlanItem => !!r);
    out.push({ id: o.id.slice(0, 40), at: typeof o.at === "string" ? o.at : new Date(0).toISOString(), question: tidy(o.question).slice(0, ASK_MAX), result: { answer: tidy(String(res.answer ?? "")).slice(0, 600), rows, check: (Array.isArray(res.check) ? res.check : []).map((c) => tidy(String(c ?? "")).slice(0, 200)).filter(Boolean).slice(0, 5), pages } });
    if (out.length >= MAX_SAVED) break;
  }
  return out;
}
