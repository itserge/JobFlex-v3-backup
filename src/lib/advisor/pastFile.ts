// BUSINESS ADVISOR · USING THE MONTHLY SUMS KEPT FROM A PAST FILE (2026-11-27, stage 16 part 2b — the prompt's "use it
// to compare past and current operations without claiming unverified continuity"; Case 7 "calculate only comparable
// periods, show trends with provenance"; §63.2 "Establish actual baseline, reporting period, seasonality and
// confidence"; "An imported spreadsheet may override a dashboard only if explicitly selected and reconciled"). Pure:
// no model, no database.
//
// The founder's choices (2026-11-27): the health report shows comparisons INSIDE the file only (the same months a
// year apart, both in the file) and the busiest and quietest months when the file holds every month of a year — each
// marked "from your file", never set against JobFlex's figures; the Growth tab starts from the file's average month
// only when the owner picks it (or when JobFlex has no figure and the owner told none); the health report's AI
// reading may use these facts, labelled "file", and code checks every figure it writes as it does all the others.
//
// The rules:
//   · ONE FILE PER MEASURE. Two files are never added together (part 1): each measure is read from the file that
//     holds the most months of it, and that file is named.
//   · A MONTH THE FILE DOES NOT HOLD IS NOT A ZERO. It is left out of an average, and a comparison that needs it is
//     not made — and the page says why.
//   · COMPARABLE PERIODS ONLY: the newest months of the file beside the same calendar months a year before, every one
//     of them in the file. Two figures and a word for the direction — never a percentage (as ./health).
//   · COSTS ARE KEPT BUT NOT COMPARED: a file's costs often leave out crew pay (part 1 flags it).
import type { Figure, MeasureId } from "./growth";
import { TREND_SAME } from "./health";
import { MEASURE_NAME, monthName, type HistoryRecord } from "./history";
import { money } from "./numbers";
import type { SnapFact } from "./snapshot";

export const PAST_MEASURES = ["sold", "completed", "invoiced", "collected"] as const satisfies readonly MeasureId[];
export type PastMeasure = (typeof PAST_MEASURES)[number];
/** The fewest months with entries before an average month is given; the most recent months it is taken over. */
export const AVG_MIN = 3;
export const AVG_MONTHS = 12;
/** How many of the newest months are set beside the same months a year before. */
export const RUN = 3;
/** Busy and quiet: the three months furthest above and below an average month, said only when they stand this far apart. */
export const SEASON_APART = 0.25;
/** The order a measure is looked at for the year's shape: work done shows the season best; money follows it. */
const SEASON_ORDER: PastMeasure[] = ["completed", "invoiced", "collected", "sold"];
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type Point = { k: string; i: number; sum: number };
export type Series = { id: string; file: string; at: string; measure: PastMeasure; points: Point[] };

const idx = (k: string) => Number(k.slice(0, 4)) * 12 + Number(k.slice(5, 7)) - 1;
const keyAt = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
/** "Mar–May 2025", or "Nov 2024 – Jan 2025" across a year's end. */
export const spanOf = (a: string, b: string) => (a === b ? monthName(a) : a.slice(0, 4) === b.slice(0, 4) ? `${monthName(a).slice(0, 3)}–${monthName(b)}` : `${monthName(a)} – ${monthName(b)}`);
export const agoWords = (n: number) => (n <= 0 ? "this month" : n === 1 ? "last month" : `${n} months ago`);
const listOf = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** One measure, from the file that holds the most months of it (the newer file when two hold as many). */
export function seriesFor(rec: HistoryRecord | null, m: PastMeasure): Series | null {
  let best: Series | null = null;
  for (const imp of rec?.imports ?? []) {
    const points = Object.entries(imp.months)
      .filter(([, r]) => typeof r.sums[m] === "number" && Number.isFinite(r.sums[m]))
      .map(([k, r]) => ({ k, i: idx(k), sum: r.sums[m]! }))
      .sort((a, b) => a.i - b.i);
    if (!points.length) continue;
    const s: Series = { id: imp.id, file: imp.file, at: imp.at, measure: m, points };
    const newest = (x: Series) => x.points[x.points.length - 1].i;
    if (!best || points.length > best.points.length || (points.length === best.points.length && newest(s) > newest(best))) best = s;
  }
  return best;
}

export type Average = { avg: number; n: number; from: string; to: string; ago: number };
/** The average of the months with entries among the file's newest twelve; `ago`: how many months before `now` its newest month is. */
export function averageOf(s: Series, now: string): Average | null {
  const newest = s.points[s.points.length - 1].i;
  const pts = s.points.filter((p) => p.i > newest - AVG_MONTHS);
  if (pts.length < AVG_MIN) return null;
  return { avg: mean(pts.map((p) => p.sum)), n: pts.length, from: pts[0].k, to: pts[pts.length - 1].k, ago: idx(now.slice(0, 7)) - newest };
}

export type YearApart = { now: { from: string; to: string; sum: number }; before: { from: string; to: string; sum: number }; word: "more" | "less" | "about the same" };
/** The file's newest `run` months beside the same months a year before — only when every one of them is in the file. */
export function yearApart(s: Series, run: number): YearApart | null {
  const at = new Map(s.points.map((p) => [p.i, p.sum]));
  const newest = s.points[s.points.length - 1].i;
  const months = Array.from({ length: run }, (_, j) => newest - run + 1 + j);
  if (!months.every((i) => at.has(i) && at.has(i - 12))) return null;
  const a = months.reduce((t, i) => t + at.get(i)!, 0);
  const b = months.reduce((t, i) => t + at.get(i - 12)!, 0);
  const word = Math.abs(a - b) <= Math.abs(b) * TREND_SAME ? "about the same" : a > b ? "more" : "less";
  return { now: { from: keyAt(months[0]), to: keyAt(newest), sum: a }, before: { from: keyAt(months[0] - 12), to: keyAt(newest - 12), sum: b }, word };
}

export type Season = { measure: PastMeasure; file: string; busy: string[]; quiet: string[]; busyAvg: number; quietAvg: number; avg: number; n: number; from: string; to: string; even: boolean };
/** The year's shape from the newest two years of the file: every calendar month must be in it at least once. */
export function seasonOf(s: Series): Season | null {
  const newest = s.points[s.points.length - 1].i;
  const pts = s.points.filter((p) => p.i > newest - 24);
  const cal: number[][] = Array.from({ length: 12 }, () => []);
  for (const p of pts) cal[p.i % 12].push(p.sum);
  if (cal.some((l) => !l.length)) return null;
  const avgs = cal.map(mean);
  const avg = mean(avgs);
  if (!(avg > 0)) return null;
  const order = avgs.map((v, m) => ({ v, m })).sort((a, b) => b.v - a.v || a.m - b.m);
  const busy = order.slice(0, 3).map((x) => x.m).sort((a, b) => a - b);
  const quiet = order.slice(-3).map((x) => x.m).sort((a, b) => a - b);
  const busyAvg = mean(busy.map((m) => avgs[m]));
  const quietAvg = mean(quiet.map((m) => avgs[m]));
  const even = busyAvg < avg * (1 + SEASON_APART) && quietAvg > avg * (1 - SEASON_APART);
  return { measure: s.measure, file: s.file, busy: busy.map((m) => SHORT[m]), quiet: quiet.map((m) => SHORT[m]), busyAvg, quietAvg, avg, n: pts.length, from: pts[0].k, to: pts[pts.length - 1].k, even };
}

/** The year's shape, from the first measure that has it — `prefer` first (the Growth target's own measure). */
export function seasonFor(rec: HistoryRecord | null, prefer: MeasureId | null = null): Season | null {
  const order = prefer && (PAST_MEASURES as readonly string[]).includes(prefer) ? [prefer as PastMeasure, ...SEASON_ORDER.filter((m) => m !== prefer)] : SEASON_ORDER;
  for (const m of order) {
    const s = seriesFor(rec, m);
    const se = s ? seasonOf(s) : null;
    if (se) return se;
  }
  return null;
}

const measureWord = (m: PastMeasure) => MEASURE_NAME[m].toLowerCase();
export const seasonText = (se: Season) =>
  se.even
    ? `In ${measureWord(se.measure)}, no month stands well apart: an average month is about ${money(se.avg)}. From ${se.n} months, ${monthName(se.from)} to ${monthName(se.to)}, in ${se.file}.`
    : `In ${measureWord(se.measure)}: busiest ${listOf(se.busy)}, about ${money(se.busyAvg)} a month; quietest ${listOf(se.quiet)}, about ${money(se.quietAvg)} a month; an average month about ${money(se.avg)}. From ${se.n} months, ${monthName(se.from)} to ${monthName(se.to)}, in ${se.file}.`;

export type PastView = {
  /** Facts labelled "file", ids `f.<measure>.avg|year|year12` and `f.season`: for the health report and its reading. */
  facts: SnapFact[];
  /** What could not be worked out, and why. */
  notes: string[];
  /** The files the facts come from, with when each was kept. */
  files: { file: string; at: string }[];
};

export const PAST_RULE = `From your past files: each measure from the file that holds the most months of it, never two files added together. A month the file does not hold is left out, not counted as nothing. The newest ${RUN} months are set beside the same months a year before only when every one of them is in the file. Busy and quiet months need every month of the year. None of it is set against JobFlex's figures: a file and JobFlex are not one record.`;

/** What the health report shows from the kept monthly sums — null when nothing has been kept. */
export function pastOf(rec: HistoryRecord | null, now: string): PastView | null {
  if (!rec?.imports.length) return null;
  const facts: SnapFact[] = [];
  const notes: string[] = [];
  const files = new Map<string, string>();
  for (const m of PAST_MEASURES) {
    const s = seriesFor(rec, m);
    if (!s) continue;
    files.set(s.file, s.at);
    const name = MEASURE_NAME[m];
    const a = averageOf(s, now);
    if (a) facts.push({ id: `f.${m}.avg`, label: "file", name: `${name}, an average month — from your file`, text: `${money(a.avg)} a month: the average of the ${a.n} months with entries from ${monthName(a.from)} to ${monthName(a.to)}, in ${s.file}. Its newest month is ${agoWords(a.ago)}.` });
    else notes.push(`${name}: your file holds fewer than ${AVG_MIN} months of it — too few for an average month.`);
    const y = yearApart(s, RUN);
    if (y) facts.push({ id: `f.${m}.year`, label: "file", name: `${name}, the same ${RUN} months a year apart — from your file`, text: `${money(y.now.sum)} in ${spanOf(y.now.from, y.now.to)}; ${money(y.before.sum)} in ${spanOf(y.before.from, y.before.to)} — ${y.word}. From ${s.file}.` });
    else notes.push(`${name}: your file does not hold its newest ${RUN} months and the same months a year before, so they are not compared.`);
    const y12 = yearApart(s, 12);
    if (y12) facts.push({ id: `f.${m}.year12`, label: "file", name: `${name}, a year beside the year before — from your file`, text: `${money(y12.now.sum)} in ${spanOf(y12.now.from, y12.now.to)}; ${money(y12.before.sum)} in ${spanOf(y12.before.from, y12.before.to)} — ${y12.word}. From ${s.file}.` });
  }
  const se = seasonFor(rec);
  if (se) {
    files.set(se.file, files.get(se.file) ?? rec.imports.find((i) => i.file === se.file)?.at ?? "");
    facts.push({ id: "f.season", label: "file", name: "Busy and quiet months — from your file", text: seasonText(se) });
  } else if (files.size) notes.push("Busy and quiet months need a file that holds every month of the year for sold, work completed, invoiced or collected.");
  if (rec.imports.some((i) => i.measures.includes("cost"))) notes.push("Costs from your file are kept but not compared: a file's costs often leave out crew pay.");
  if (!facts.length && !notes.length) return null;
  return { facts, notes, files: [...files].map(([file, at]) => ({ file, at })) };
}

/**
 * Where the business was, from the file, in each measure a Growth target can count: the average month (./growth's
 * Figure, source "file"). An old file says how old in its own words.
 */
export function fileFigures(rec: HistoryRecord | null, now: string): Partial<Record<MeasureId, Figure>> {
  const out: Partial<Record<MeasureId, Figure>> = {};
  for (const m of PAST_MEASURES) {
    const s = seriesFor(rec, m);
    const a = s ? averageOf(s, now) : null;
    if (!s || !a) continue;
    out[m] = { range: { min: a.avg, max: a.avg }, how: `the average of the ${a.n} months with entries from ${monthName(a.from)} to ${monthName(a.to)} in your file ${s.file} — its newest month is ${agoWords(a.ago)}${a.ago > 12 ? ", so the business may not be where it was then" : ""}`, source: "file" };
  }
  return out;
}

/** The quiet months, as a roadmap risk: null when the file does not show the year's shape, or no month stands apart. */
export function quietRisk(rec: HistoryRecord | null, prefer: MeasureId | null): { area: string; risk: string; mitigation: string } | null {
  const se = seasonFor(rec, prefer);
  if (!se || se.even) return null;
  return { area: "Quiet months", risk: `Your file shows ${listOf(se.quiet)} as your quietest months in ${measureWord(se.measure)} — about ${money(se.quietAvg)} a month, against about ${money(se.avg)} in an average month.`, mitigation: "Do not count on a growth step landing in them: use them for the fixes and the checks." };
}
