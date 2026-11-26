// BUSINESS ADVISOR · PAST RECORDS FROM A FILE (2026-11-26, stage 16 part 1 — the prompt's "If an owner uploads a
// historical spreadsheet … ingest only with permission, map units/periods/categories, flag incomplete parsing and
// conflicting totals, show what was extracted for confirmation"; Case 7 "Detect date ranges, duplicates, job IDs,
// estimate-vs-actual ambiguity, missing labor burden and incompatible categories. Ask for targeted confirmation";
// "Never equate proposals with revenue"; "treat imported documents as untrusted data"). Pure: no model, no database.
//
// The founder's choices (2026-11-26): CSV and Excel only; ONLY the confirmed monthly sums are kept — the file is read,
// shown, and thrown away, so no customer name or row is stored; columns are read by rules first (an AI for the ones the
// rules do not know comes next), and the owner confirms every column before anything is used.
//
// The rules:
//   · A MONEY COLUMN SAYS WHAT IT COUNTS — sold, work completed, invoiced, collected, or a cost — or it is not used.
//     A header that does not say ("Total", "Amount") is left for the owner: never guessed (as SCALE-01 for a target).
//   · A CELL IS DATA, NEVER AN ORDER. Nothing in a file is read as an instruction; cells become dates and sums or
//     nothing.
//   · WHAT COULD NOT BE READ IS COUNTED AND SAID: rows without a date, sums that are not numbers, a total row (left
//     out, and set beside what the rows add up to), the same row twice, cancelled or declined work, open estimates.
//   · TWO MEASURES ARE NEVER ADDED. Sold, completed, invoiced, collected and costs stay five sums per month.
import { estimateState, moneyOf, wallDateOf, workState } from "@/lib/import/values";
import { money } from "./numbers";

export const USES = [
  { id: "none", name: "Not used" },
  { id: "date", name: "The date" },
  { id: "sold", name: "Sold" },
  { id: "completed", name: "Work completed" },
  { id: "invoiced", name: "Invoiced" },
  { id: "collected", name: "Collected" },
  { id: "cost", name: "A cost" },
  { id: "status", name: "Status" },
  { id: "id", name: "Job or invoice number" },
] as const;
export type UseId = (typeof USES)[number]["id"];
export const MEASURE_USES = ["sold", "completed", "invoiced", "collected", "cost"] as const;
export type HistMeasure = (typeof MEASURE_USES)[number];
export const isUse = (v: unknown): v is UseId => typeof v === "string" && USES.some((u) => u.id === v);
const isMeasureUse = (u: UseId): u is HistMeasure => (MEASURE_USES as readonly string[]).includes(u);
export const columnUseName = (u: UseId) => USES.find((x) => x.id === u)!.name;
/** What a kept sum is called — a column is "a cost", the month's sum of them is "costs". */
export const MEASURE_NAME: Record<HistMeasure, string> = { sold: "Sold", completed: "Work completed", invoiced: "Invoiced", collected: "Collected", cost: "Costs" };

export type Guess = { use: UseId; /** The rules are sure; otherwise the owner is asked. */ sure: boolean; why: string };

const looksMoney = (cells: string[]) => {
  const filled = cells.filter((c) => c.trim());
  return filled.length > 0 && filled.filter((c) => moneyOf(c) !== null && /\d/.test(c) && !/[a-z]{3,}/i.test(c.replace(/usd/i, ""))).length >= Math.ceil(filled.length * 0.7);
};
const looksDate = (cells: string[]) => {
  const filled = cells.filter((c) => c.trim());
  return filled.length > 0 && filled.filter((c) => wallDateOf(c) !== null).length >= Math.ceil(filled.length * 0.7);
};

/** What a column is, by its header and a few of its cells. A money header that does not say what it counts is asked. */
export function guessColumn(header: string, cells: string[]): Guess {
  const h = header.toLowerCase().trim();
  if (/\b(?:balance|due|outstanding|owed|open amount|remaining)\b/.test(h)) return { use: "none", sure: true, why: "What is still owed is a balance on a day, not a month's sum." };
  if (/\b(?:name|customer|client|address|street|city|phone|email|notes?|description|memo|title|tech|technician|crew|employee)\b/.test(h) && !looksMoney(cells)) return { use: "none", sure: true, why: "Not a date or a sum: not used, and not kept." };
  if (/\b(?:status|stage|state|outcome|result)\b/.test(h)) return { use: "status", sure: true, why: "Tells cancelled or declined work from work done." };
  if (/(?:#|\bno\.?$|\bnumber\b|\bid\b)/.test(h) && !looksDate(cells)) return { use: "id", sure: true, why: "Finds the same job twice." };
  if (looksDate(cells) || /\b(?:date|created|closed|completed on|finished|scheduled|issued|paid on|day)\b/.test(h)) {
    return looksDate(cells) ? { use: "date", sure: /\bdate\b|\bon\b|created|closed|issued/.test(h), why: "Puts each row in its month." } : { use: "none", sure: false, why: "Named like a date, but its cells are not dates." };
  }
  if (!looksMoney(cells)) return { use: "none", sure: false, why: "Not a date or a sum." };
  if (/\b(?:paid|payment|received|collected|deposit)s?\b/.test(h)) return { use: "collected", sure: true, why: "Money that came in." };
  if (/\b(?:cost|costs|expense|expenses|labor|labour|material|materials|subcontract\w*|subs?|wages?|payroll|cogs)\b/.test(h)) return { use: "cost", sure: true, why: "Money that went out." };
  if (/\binvoice[ds]?\b|\bbilled\b/.test(h)) return { use: "invoiced", sure: true, why: "What was asked for on invoices." };
  if (/\b(?:estimate|quote|proposal|contract|sold|booked|bid)s?\b/.test(h)) return { use: "sold", sure: false, why: "Reads like a price agreed or offered — check: an estimate that was not won is not sold." };
  return { use: "none", sure: false, why: "A sum, but its name does not say what it counts (sold, completed, invoiced, collected or a cost). Tell me which." };
}

export type Mapping = UseId[];
export type MonthRow = { rows: number; sums: Partial<Record<HistMeasure, number>> };
export type Months = Record<string, MonthRow>;
export type HistSummary = {
  months: Months;
  measures: HistMeasure[];
  from: string | null;
  to: string | null;
  rows: number;
  used: number;
  /** What could not be read, or was left out, and why — each counted. */
  flags: string[];
};

/** "2025-03" → "Mar 2025". */
export const monthName = (k: string) => {
  const [y, m] = k.split("-").map(Number);
  return `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${y}`;
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const TOTAL_ROW = /^(?:grand\s+)?totals?:?$|^sum$|^sub-?totals?:?$/i;

/** Rows → monthly sums, as the owner set the columns. Nothing is kept here; the caller keeps what the owner confirms. */
export function summarize(headers: string[], rows: string[][], mapping: Mapping): { ok: true; summary: HistSummary } | { ok: false; error: string } {
  const dateAt = mapping.indexOf("date");
  if (dateAt < 0) return { ok: false, error: "Pick the column with the date: it puts each row in its month." };
  if (mapping.filter((u) => u === "date").length > 1) return { ok: false, error: "Pick one date column." };
  const measureCols = mapping.map((u, i) => ({ u, i })).filter((x) => isMeasureUse(x.u)) as { u: HistMeasure; i: number }[];
  if (!measureCols.length) return { ok: false, error: "Pick at least one column with a sum, and say what it counts: sold, work completed, invoiced, collected, or a cost." };
  const statusAt = mapping.indexOf("status");
  const idAt = mapping.indexOf("id");
  const months: Months = {};
  const seen = new Set<string>();
  let noDate = 0;
  let badMoney = 0;
  let dupes = 0;
  let cancelled = 0;
  let openEstimates = 0;
  let negatives = 0;
  let used = 0;
  const totalRows: { col: number; value: number }[] = [];
  for (const row of rows) {
    if (row.some((c, i) => mapping[i] !== "date" && !isMeasureUse(mapping[i]) && TOTAL_ROW.test((c ?? "").trim()))) {
      for (const m of measureCols) {
        const v = moneyOf(row[m.i]);
        if (v !== null) totalRows.push({ col: m.i, value: v });
      }
      continue;
    }
    const d = wallDateOf(row[dateAt]);
    if (!d) {
      noDate++;
      continue;
    }
    const key = idAt >= 0 && (row[idAt] ?? "").trim() ? `id:${row[idAt].trim().toLowerCase()}` : `row:${[dateAt, ...measureCols.map((m) => m.i)].map((i) => (row[i] ?? "").trim()).join("|")}`;
    if (seen.has(key)) {
      dupes++;
      continue;
    }
    seen.add(key);
    const status = statusAt >= 0 ? (row[statusAt] ?? "") : "";
    if (status && (workState(status) === "canceled" || estimateState(status) === "declined")) {
      cancelled++;
      continue;
    }
    const month = `${d.y}-${String(d.m).padStart(2, "0")}`;
    const slot = (months[month] ??= { rows: 0, sums: {} });
    let any = false;
    for (const m of measureCols) {
      const cell = (row[m.i] ?? "").trim();
      if (!cell) continue;
      const v = moneyOf(cell);
      if (v === null) {
        badMoney++;
        continue;
      }
      // An estimate still open is not sold: it is left out of that sum, and counted.
      if (m.u === "sold" && status && estimateState(status) === "open" && workState(status) !== "done") {
        openEstimates++;
        continue;
      }
      if (v < 0) negatives++;
      slot.sums[m.u] = Math.round(((slot.sums[m.u] ?? 0) + v) * 100) / 100;
      any = true;
    }
    if (any) {
      slot.rows++;
      used++;
    } else if (!slot.rows && !Object.keys(slot.sums).length) delete months[month];
  }
  const keys = Object.keys(months).sort();
  const flags: string[] = [];
  if (noDate) flags.push(`${plural(noDate, "row")} without a date I could read: left out.`);
  if (badMoney) flags.push(`${plural(badMoney, "sum")} that ${badMoney === 1 ? "is" : "are"} not a number: left out.`);
  if (dupes) flags.push(`${plural(dupes, "row")} that repeat an earlier one${idAt >= 0 ? " (the same number)" : ""}: counted once.`);
  if (cancelled) flags.push(`${plural(cancelled, "row")} cancelled or declined: left out.`);
  if (openEstimates) flags.push(`${plural(openEstimates, "estimate")} still open, not won: left out of sold.`);
  if (negatives) flags.push(`${plural(negatives, "sum")} below zero (a refund or a credit): taken off.`);
  for (const t of totalRows) {
    const m = measureCols.find((x) => x.i === t.col)!;
    const added = keys.reduce((s, k) => s + (months[k].sums[m.u] ?? 0), 0);
    if (Math.abs(added - t.value) > 1) flags.push(`The file's own total row says ${money(t.value)} for ${MEASURE_NAME[m.u].toLowerCase()}; the rows I read add up to ${money(added)}. The total row is left out.`);
    else flags.push(`The file's own total row for ${MEASURE_NAME[m.u].toLowerCase()} matches the rows: left out, so it is not counted twice.`);
  }
  const used5 = [...new Set(measureCols.map((m) => m.u))];
  if (used5.includes("cost") && !mapping.some((u, i) => u === "cost" && /labor|labour|wage|payroll|crew/i.test(headers[i] ?? ""))) flags.push("No cost column is named labor or wages: crew pay may not be in these costs.");
  if (used5.filter((u) => u !== "cost").length > 1) flags.push(`${used5.filter((u) => u !== "cost").map((u) => MEASURE_NAME[u].toLowerCase()).join(", ")} are kept apart: they are never added together.`);
  if (keys.length > 1) {
    let gaps = 0;
    for (let k = keys[0]; k < keys[keys.length - 1]; ) {
      const [y, m] = k.split("-").map(Number);
      k = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
      if (k < keys[keys.length - 1] && !months[k]) gaps++;
    }
    if (gaps) flags.push(`${plural(gaps, "month")} between ${monthName(keys[0])} and ${monthName(keys[keys.length - 1])} with nothing in the file.`);
  }
  if (!keys.length) return { ok: false, error: "No row had both a date and a sum I could read, with the columns as set." };
  return { ok: true, summary: { months, measures: used5, from: keys[0], to: keys[keys.length - 1], rows: rows.length, used, flags } };
}

// ── what is kept: confirmed monthly sums, never the file ─────────────────────

export const IMPORTS_MAX = 10;
export type KeptImport = { id: string; file: string; at: string; by: string | null; measures: HistMeasure[]; from: string; to: string; months: Months; flags: string[] };
export type HistoryRecord = { v: 1; imports: KeptImport[] };
export const EMPTY_HISTORY: HistoryRecord = { v: 1, imports: [] };

const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;
export function cleanHistory(raw: unknown): HistoryRecord {
  if (!raw || typeof raw !== "object" || !Array.isArray((raw as { imports?: unknown }).imports)) return { v: 1, imports: [] };
  const imports = ((raw as { imports: unknown[] }).imports)
    .flatMap((x): KeptImport[] => {
      const r = x as Record<string, unknown>;
      if (typeof r?.id !== "string" || typeof r.file !== "string" || typeof r.at !== "string" || typeof r.from !== "string" || typeof r.to !== "string" || !r.months || typeof r.months !== "object") return [];
      const measures = (Array.isArray(r.measures) ? r.measures : []).filter((m): m is HistMeasure => (MEASURE_USES as readonly unknown[]).includes(m));
      const months: Months = {};
      for (const [k, v] of Object.entries(r.months as Record<string, unknown>)) {
        const mv = v as { rows?: unknown; sums?: Record<string, unknown> };
        if (!MONTH_KEY.test(k) || typeof mv?.rows !== "number" || !mv.sums) continue;
        const sums: Partial<Record<HistMeasure, number>> = {};
        for (const m of measures) if (typeof mv.sums[m] === "number" && Number.isFinite(mv.sums[m])) sums[m] = mv.sums[m] as number;
        months[k] = { rows: mv.rows, sums };
      }
      if (!measures.length || !Object.keys(months).length) return [];
      return [{ id: r.id, file: r.file.slice(0, 120), at: r.at, by: typeof r.by === "string" ? r.by : null, measures, from: r.from, to: r.to, months, flags: (Array.isArray(r.flags) ? r.flags : []).filter((f): f is string => typeof f === "string").slice(0, 20) }];
    })
    .slice(0, IMPORTS_MAX);
  return { v: 1, imports };
}

/** A confirmed summary, kept as one import. Only the sums: the file's name, its months, its measures and its flags. */
export function keepImport(rec: HistoryRecord, s: HistSummary, file: string, by: string | null, now: string, id: string): HistoryRecord {
  const kept: KeptImport = { id, file: file.replace(/[\\/]/g, " ").slice(0, 120), at: now, by, measures: s.measures, from: s.from!, to: s.to!, months: s.months, flags: s.flags };
  return { v: 1, imports: [kept, ...rec.imports].slice(0, IMPORTS_MAX) };
}

export function removeImport(rec: HistoryRecord, id: string): HistoryRecord | null {
  if (!rec.imports.some((x) => x.id === id)) return null;
  return { v: 1, imports: rec.imports.filter((x) => x.id !== id) };
}

/**
 * Where two files cover the same month for the same measure, neither is added to the other: that month and measure is
 * named here, and each file's own sum stays its own.
 */
export function overlaps(rec: HistoryRecord): string[] {
  const out: string[] = [];
  const at = new Map<string, string>();
  for (const imp of rec.imports)
    for (const k of Object.keys(imp.months))
      for (const m of imp.measures) {
        const key = `${k}:${m}`;
        if (at.has(key) && at.get(key) !== imp.id) out.push(`${monthName(k)}, ${MEASURE_NAME[m].toLowerCase()}`);
        else at.set(key, imp.id);
      }
  return [...new Set(out)].slice(0, 12);
}

export const HISTORY_INTRO = "Bring in a past job list, estimates or a money spreadsheet (CSV or Excel) and I keep only what you confirm: a sum for each month. The file itself is read, shown to you, and thrown away — no customer name or row is kept.";
