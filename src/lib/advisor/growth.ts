// BUSINESS ADVISOR · THE SCALING READINESS REPORT, PART 1: THE TARGET AND WHAT IT TAKES (2026-11-26, stage 15 — the
// prompt's §63.2 "Establish the target", §63.4 "deterministic, assumption-driven calculations … If baseline data is
// insufficient, return transparent ranges or conditional scenarios rather than invented exact figures", §63.5 point 8
// three scenarios, §63.7 "must not assert that the contractor needs exactly six crews … without defensible
// calculations", §63.8 "Not all owners should scale"; SCALE-01). Pure: no model, no database.
//
// The founder's choices (2026-11-26): the three scenarios are three PACES — the same target reached in 12, 6 or 3
// months — so every figure comes from the owner's own; and the report lives on its own tab, Growth.
//
// The rules:
//   · THE TARGET SAYS WHAT IT COUNTS. Sold, work completed, invoiced or collected — four different things. Nothing is
//     calculated until the owner has said which, and a starting figure is used only when it counts the same thing
//     (SCALE-01). A figure the owner told without saying what it counts is asked about, never guessed.
//   · EVERY FIGURE IS A RANGE from the figures under it, with how it was worked out written beside it.
//   · NO FIGURE OF JOBFLEX'S OWN. No assumed improvement, no assumed cost, no cash reserve: what cannot be worked out
//     from the owner's figures and JobFlex's records is said to be not known.
//   · CODE'S VERDICT DECIDES WHICH PACE IS ADVISED (./readiness): while it says not yet, no pace is; the bold one only
//     when nothing is a gap.
import { WIN_RATE_MIN, money, type NumbersRaw } from "./numbers";
import { AREAS, type Readiness } from "./readiness";
import type { ToldFact } from "./snapshot";
import type { FieldValue } from "./understand";

// ── the target ───────────────────────────────────────────────────────────────

export const MEASURES = [
  { id: "sold", name: "Sold", line: "the price of the work customers agreed to" },
  { id: "completed", name: "Work completed", line: "the price of the work finished" },
  { id: "invoiced", name: "Invoiced", line: "what you asked customers to pay" },
  { id: "collected", name: "Collected", line: "the money that actually came in" },
] as const;
export type MeasureId = (typeof MEASURES)[number]["id"];
export const isMeasure = (v: unknown): v is MeasureId => typeof v === "string" && MEASURES.some((m) => m.id === v);
const measureName = (id: MeasureId) => MEASURES.find((m) => m.id === id)!.name;

/** A month's target: at least this, at most this. Said on the page when refused. */
export const TARGET_MIN = 1_000;
export const TARGET_MAX = 50_000_000;
export const HISTORY_MAX = 20;

export type TargetChange = { at: string; by: string | null; measure: MeasureId; amount: number };
/**
 * `pace`: the pace the owner chose for the roadmap (stage 15 part 2), and when; none until they choose — the roadmap
 * then follows the careful one. `start`: "file" when the owner picked their past file's average month as where they
 * are now (stage 16 part 2b — the founder's choice: a file overrides JobFlex's figures only when picked).
 */
export type GrowthRecord = { v: 1; measure: MeasureId | null; amount: number | null; setAt: string | null; by: string | null; history: TargetChange[]; pace: PaceId | null; paceAt: string | null; start: "file" | null; startAt: string | null };
export const EMPTY_GROWTH: GrowthRecord = { v: 1, measure: null, amount: null, setAt: null, by: null, history: [], pace: null, paceAt: null, start: null, startAt: null };

export function cleanGrowth(raw: unknown): GrowthRecord {
  if (!raw || typeof raw !== "object") return { ...EMPTY_GROWTH, history: [] };
  const r = raw as Record<string, unknown>;
  const amountOk = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= TARGET_MIN && v <= TARGET_MAX;
  const history = (Array.isArray(r.history) ? r.history : [])
    .flatMap((h): TargetChange[] => {
      const x = h as Record<string, unknown>;
      return typeof x?.at === "string" && isMeasure(x.measure) && amountOk(x.amount) ? [{ at: x.at, by: typeof x.by === "string" ? x.by : null, measure: x.measure, amount: x.amount }] : [];
    })
    .slice(0, HISTORY_MAX);
  const whole = isMeasure(r.measure) && amountOk(r.amount);
  const pace = isPace(r.pace) ? r.pace : null;
  const start = r.start === "file" ? "file" : null;
  return { v: 1, measure: whole ? (r.measure as MeasureId) : null, amount: whole ? (r.amount as number) : null, setAt: whole && typeof r.setAt === "string" ? r.setAt : null, by: whole && typeof r.by === "string" ? r.by : null, history, pace, paceAt: pace && typeof r.paceAt === "string" ? r.paceAt : null, start, startAt: start && typeof r.startAt === "string" ? r.startAt : null };
}

export type TargetResult = { ok: true; record: GrowthRecord; changed: boolean } | { ok: false; error: string };

/** A new target. The one it replaces goes to the dated history — never lost (as the focus does, ./focus). */
export function applyTarget(rec: GrowthRecord, input: { measure: unknown; amount: unknown }, who: string | null, now: string): TargetResult {
  if (!isMeasure(input.measure)) return { ok: false, error: "Pick what the target counts: sold, work completed, invoiced or collected." };
  const amount = typeof input.amount === "number" ? input.amount : typeof input.amount === "string" ? Number(input.amount.replace(/[$,\s]/g, "")) : NaN;
  if (!Number.isFinite(amount) || amount < TARGET_MIN || amount > TARGET_MAX) return { ok: false, error: `Type a month's target between ${money(TARGET_MIN)} and ${money(TARGET_MAX)}.` };
  const rounded = Math.round(amount);
  if (rec.measure === input.measure && rec.amount === rounded) return { ok: true, record: rec, changed: false };
  const history = rec.measure && rec.amount !== null && rec.setAt ? [{ at: rec.setAt, by: rec.by, measure: rec.measure, amount: rec.amount }, ...rec.history].slice(0, HISTORY_MAX) : rec.history;
  return { ok: true, record: { ...rec, v: 1, measure: input.measure, amount: rounded, setAt: now, by: who, history }, changed: true };
}

/** The pace the owner chose for the roadmap. Its date starts the roadmap's days; choosing the same one again changes nothing. */
export function applyPace(rec: GrowthRecord, pace: unknown, now: string): TargetResult {
  if (!isPace(pace)) return { ok: false, error: "Pick one of the three paces." };
  if (!rec.measure) return { ok: false, error: "Set a target first." };
  if (rec.pace === pace) return { ok: true, record: rec, changed: false };
  return { ok: true, record: { ...rec, pace, paceAt: now }, changed: true };
}

/** Where "now" is read from: the owner's past file (only when they pick it), or JobFlex's records and their words. */
export function applyStart(rec: GrowthRecord, start: unknown, now: string): TargetResult {
  if (start !== "file" && start !== "records") return { ok: false, error: "Pick where to start from." };
  const next = start === "file" ? "file" : null;
  if (rec.start === next) return { ok: true, record: rec, changed: false };
  return { ok: true, record: { ...rec, start: next, startAt: next ? now : null }, changed: true };
}

// ── where the business is now, in the same measure ──────────────────────────

export type Range = { min: number; max: number };
export type Figure = { range: Range; how: string; source: "recorded" | "told" | "file" };
/** The fewest records of a kind in 90 days before a month is worked out from them. */
export const BASE_MIN = 3;

const rangeOf = (v: FieldValue | null | undefined): Range | null => {
  if (!v) return null;
  if (v.kind === "count") return { min: v.n, max: v.n };
  if (v.kind === "range" || v.kind === "money") return v.max > 0 ? { min: v.min, max: v.max } : null;
  return null;
};
const told = (list: readonly ToldFact[], key: string) => list.find((t) => t.key === key) ?? null;

/** What a figure the owner said counts, from their own words — or null when they did not say. */
export function measureOfWords(text: string): MeasureId | null {
  const t = text.toLowerCase();
  if (/\b(?:complet\w*|finish\w*|install\w*|done|produc\w*)\b/.test(t)) return "completed";
  if (/\b(?:collect\w*|received|in the bank|deposited|came in|paid to (?:me|us))\b/.test(t)) return "collected";
  if (/\b(?:invoic\w*|bill(?:ed|ing)?)\b/.test(t)) return "invoiced";
  if (/\b(?:sold|sell|sales booked|booked|sign(?:ed)?|contract\w*|won)\b/.test(t)) return "sold";
  return null;
}

export type Baseline = { figure: Figure | null; /** Why there is none, or what the owner told that could not be used. */ note: string | null };

export const FILE_PICKED = "From your past file, as you picked: JobFlex's records and your words are not used for where you are now.";
export const FILE_FALLBACK = "I start from your past file until then.";

/**
 * Where the company is now in the target's own measure: JobFlex's records first, then what the owner told it — and
 * the owner's past file (`file`, ./pastFile fileFigures) only when they picked it (`start`), or when neither of the
 * others gives a figure.
 */
export function baselineFor(measure: MeasureId, nums: NumbersRaw, list: readonly ToldFact[], file: Figure | null = null, start: "file" | null = null): Baseline {
  if (start === "file" && file) return { figure: file, note: FILE_PICKED };
  const own = ownBaseline(measure, nums, list);
  if (!own.figure && file) {
    const note = own.note ?? "";
    const ask = note.match(/ Tell me about how much you (\w+) in a month\.$/);
    return { figure: file, note: ask ? `${note.slice(0, ask.index)} Until you tell me how much you ${ask[1]} in a month, I start from your past file.` : `${note} ${FILE_FALLBACK}`.trim() };
  }
  return own;
}

function ownBaseline(measure: MeasureId, nums: NumbersRaw, list: readonly ToldFact[]): Baseline {
  const per = nums.windowDays / 30;
  const rec = (total: number, n: number, kind: string): Figure | null =>
    n >= BASE_MIN ? { range: { min: total / per, max: total / per }, how: `the ${money(total)} of ${n} ${kind} in the last ${nums.windowDays} days, divided by ${per}`, source: "recorded" } : null;
  const fromRecords =
    measure === "sold" ? rec(nums.accepted.beforeTax, nums.accepted.n, "accepted proposals") : measure === "invoiced" ? rec(nums.invoiced.asked, nums.invoiced.n, "invoices") : measure === "collected" ? rec(nums.collected.gross - nums.collected.refunded, nums.collected.n, "payments") : null;
  if (fromRecords) return { figure: fromRecords, note: "JobFlex holds only what was entered in it: work done outside it is not in this figure." };
  const sales = told(list, "monthlySales");
  const range = rangeOf(sales?.value);
  if (sales && range) {
    const says = measureOfWords(sales.text);
    if (says === measure) return { figure: { range, how: `the “${sales.text}” a month you told me`, source: "told" }, note: null };
    return { figure: null, note: says ? `You told me “${sales.text}” a month — that is ${measureName(says).toLowerCase()}, not ${measureName(measure).toLowerCase()}, so I cannot start from it.` : `You told me “${sales.text}” a month, but not what it counts — sold, completed, invoiced or collected. Tell me which, in your own words, and I can start from it.` };
  }
  const recorded = measure === "completed" ? "JobFlex does not record finished work as a sum." : `JobFlex holds fewer than ${BASE_MIN} ${measure === "sold" ? "accepted proposals" : measure === "invoiced" ? "invoices" : "payments"} in the last ${nums.windowDays} days.`;
  return { figure: null, note: `${recorded} Tell me about how much you ${measure === "sold" ? "sell" : measure === "completed" ? "finish" : measure === "invoiced" ? "invoice" : "collect"} in a month.` };
}

/** What a typical job brings in: what the owner said, or their two figures divided, or JobFlex's accepted proposals. */
export function jobSize(nums: NumbersRaw, list: readonly ToldFact[], figuresDisagree: boolean): { figure: Figure | null; note: string | null } {
  if (figuresDisagree) return { figure: null, note: "Your figures for a typical job and for a month's sales divided by jobs do not agree. Settle which is right first; I will not build on either." };
  const avg = told(list, "avgJob");
  const a = rangeOf(avg?.value);
  if (avg && a) return { figure: { range: a, how: `the “${avg.text}” you told me`, source: "told" }, note: null };
  const s = rangeOf(told(list, "monthlySales")?.value);
  const j = rangeOf(told(list, "jobsPerMonth")?.value);
  if (s && j && j.min > 0) return { figure: { range: { min: s.min / j.max, max: s.max / j.min }, how: "your monthly sales divided by your jobs a month", source: "told" }, note: null };
  if (nums.accepted.n >= BASE_MIN) return { figure: { range: { min: nums.accepted.beforeTax / nums.accepted.n, max: nums.accepted.beforeTax / nums.accepted.n }, how: `the ${money(nums.accepted.beforeTax)} of ${nums.accepted.n} accepted proposals, divided by ${nums.accepted.n}`, source: "recorded" }, note: null };
  return { figure: null, note: "I do not know what a typical job brings in. Tell me, or how many jobs you do in a month." };
}

// ── what the target takes, at three paces ───────────────────────────────────

export const PACES = [
  { id: "careful", name: "Careful", months: 12 },
  { id: "middle", name: "Middle", months: 6 },
  { id: "bold", name: "Bold", months: 3 },
] as const;
export type PaceId = (typeof PACES)[number]["id"];
export const isPace = (v: unknown): v is PaceId => typeof v === "string" && PACES.some((p) => p.id === v);

export type Need = { what: string; value: string; how: string };
export type PaceView = { id: PaceId; name: string; months: number; advised: boolean; why: string; perMonth: Need[] };
export type GrowthView = {
  record: GrowthRecord;
  target: { measure: MeasureId; measureName: string; amount: string } | null;
  baseline: { value: string; how: string; source: "recorded" | "told" | "file" } | null;
  baselineNote: string | null;
  /** Stage 16 part 2b: the past file's figure in the target's measure, offered to start from instead; null when it is the start already, or there is none. */
  fileOption: { value: string; how: string } | null;
  /** The owner picked the file: the page offers to go back. */
  fromFile: boolean;
  /** "Already there" or what is missing before anything can be worked out. */
  stop: string | null;
  gap: Need | null;
  needs: Need[];
  /** What cannot be worked out, said so. */
  unknown: string[];
  cash: string | null;
  paces: PaceView[];
  /** The figures under the words, for the roadmap (./roadmap): more jobs a month, and crews' worth of work. */
  jobs: Range | null;
  crewsWorth: Range | null;
};

const r1 = (n: number) => Math.round(n * 10) / 10;
const whole = (n: number) => (n >= 10 ? Math.round(n) : r1(n));
export const spanN = (r: Range) => (whole(r.min) === whole(r.max) ? `about ${whole(r.min)}` : `about ${whole(r.min)}–${whole(r.max)}`);
const spanM = (r: Range) => (Math.round(r.min) === Math.round(r.max) ? `about ${money(r.min)}` : `about ${money(r.min)}–${money(r.max)}`);
const div = (a: Range, b: Range): Range => ({ min: Math.max(0, a.min / b.max), max: Math.max(0, a.max / b.min) });

export const PACE_RULE = "Each pace is the same target reached in a different time: every figure under it is the extra work spread over those months. No improvement is assumed — at today's job size, jobs per crew and win rate.";

/**
 * The target beside where the business is, and what reaching it takes at three paces. `readiness`: code's verdict
 * from the owner's answers (./readiness), which decides which pace is advised.
 */
export function growthView(rec: GrowthRecord, nums: NumbersRaw, list: readonly ToldFact[], readiness: Readiness, figuresDisagree = false, files: Partial<Record<MeasureId, Figure>> = {}): GrowthView {
  const empty: Omit<GrowthView, "record"> = { target: null, baseline: null, baselineNote: null, fileOption: null, fromFile: false, stop: null, gap: null, needs: [], unknown: [], cash: null, paces: [], jobs: null, crewsWorth: null };
  if (!rec.measure || rec.amount === null) return { record: rec, ...empty, stop: "Set a target first: what it counts, and how much a month." };
  const target = { measure: rec.measure, measureName: measureName(rec.measure), amount: money(rec.amount) };
  const file = files[rec.measure] ?? null;
  const base = baselineFor(rec.measure, nums, list, file, rec.start);
  const fromFile = rec.start === "file" && base.figure?.source === "file";
  const fileOption = file && base.figure?.source !== "file" ? { value: spanM(file.range), how: file.how } : null;
  if (!base.figure) return { record: rec, ...empty, target, baselineNote: base.note, stop: "I need where you are now, counted the same way as the target, before I can work anything out." };
  const baseline = { value: spanM(base.figure.range), how: base.figure.how, source: base.figure.source };
  const gapR: Range = { min: rec.amount - base.figure.range.max, max: rec.amount - base.figure.range.min };
  if (gapR.max <= 0) return { record: rec, ...empty, target, baseline, baselineNote: base.note, fileOption, fromFile, stop: "Your target is at or below where you are now. Set a higher one, or hold what you have and look at what you keep from it." };
  const gapClamped = { min: Math.max(0, gapR.min), max: gapR.max };
  const gap: Need = { what: `More ${target.measureName.toLowerCase()} a month`, value: spanM(gapClamped), how: `${target.amount} a month, less ${baseline.value} now` };

  const needs: Need[] = [];
  const unknown: string[] = [];
  const size = jobSize(nums, list, figuresDisagree);
  let jobs: Range | null = null;
  if (size.figure) {
    jobs = div(gapClamped, size.figure.range);
    needs.push({ what: "More jobs a month", value: spanN(jobs), how: `that, divided by a typical job of ${spanM(size.figure.range)} (${size.figure.how})` });
  } else unknown.push(size.note!);

  const crews = rangeOf(told(list, "crews")?.value);
  const jobsMonth = rangeOf(told(list, "jobsPerMonth")?.value);
  let perCrew: Range | null = null;
  if (crews && jobsMonth && crews.min > 0) perCrew = { min: jobsMonth.min / crews.max, max: jobsMonth.max / crews.min };
  if (jobs && perCrew && perCrew.min > 0) needs.push({ what: "Crews' worth of extra work", value: spanN(div(jobs, perCrew)), how: `those jobs, at the ${spanN(perCrew).replace("about ", "")} jobs a month each crew does now — your own crews, subcontracted, or both` });
  else if (jobs) unknown.push("How many crews that is: I need your crews and your jobs a month.");

  const decided = nums.decided.accepted + nums.decided.declined;
  if (jobs && decided >= WIN_RATE_MIN && nums.decided.accepted > 0) {
    const rate = nums.decided.accepted / decided;
    needs.push({ what: "More proposals answered a month", value: spanN({ min: jobs.min / rate, max: jobs.max / rate }), how: `those jobs, at your win rate of ${Math.round(rate * 100)}% (${nums.decided.accepted} of ${decided} answered in the last ${nums.windowDays} days)` });
  } else if (jobs) unknown.push(`How many more proposals that takes: JobFlex holds fewer than ${WIN_RATE_MIN} answered proposals to work out a win rate from.`);
  unknown.push("What the extra work ties up in cash: JobFlex does not hold what a job costs you before its customer pays.");

  const terms = list.find((t) => t.key === "q.terms")?.text ?? null;
  const cashAns = list.find((t) => t.key === "q.cash")?.text ?? null;
  const cash = terms === "Everything at the end" ? `Customers pay everything at the end, so every extra job is paid for by you first — its wages and materials go out before its customer pays.${cashAns ? ` And you told me your cash would last ${cashAns.toLowerCase()} with no money coming in.` : ""}` : cashAns === "Less than 2 weeks" || cashAns === "About a month" ? `You told me your cash would last ${cashAns.toLowerCase()} with no money coming in: extra work is paid for before it is paid.` : null;

  const v = readiness.verdict;
  const fix = readiness.binding ? AREAS[readiness.binding].name.toLowerCase() : null;
  const paces: PaceView[] = PACES.map((p) => {
    const advised = v === "notYet" ? false : p.id === "bold" ? v === "ready" : p.id === "middle" ? v === "ready" || v === "readyIf" : true;
    const why =
      v === "notYet"
        ? `Not advised yet: Ready to grow says not yet — fix ${fix} first.`
        : p.id === "bold" && !advised
          ? v === "cannotTell"
            ? "Not advised while Ready to grow cannot tell yet."
            : `Not advised while ${fix} is a gap.`
          : p.id === "middle" && !advised
            ? "Not advised while Ready to grow cannot tell yet."
            : p.id === "careful"
              ? v === "cannotTell"
                ? "The pace to start at while Ready to grow cannot tell yet — answer what it still needs."
                : "The pace that leaves the most room to check cash and the money on each job after each step."
              : p.id === "middle"
                ? v === "readyIf"
                  ? `Once ${fix} is fixed.`
                  : "Possible: check cash and the money on each job every month."
                : "The hardest: every month adds a lot of work. Check cash every two weeks.";
    const perMonth: Need[] = [];
    if (jobs) perMonth.push({ what: "Jobs added each month", value: spanN({ min: jobs.min / p.months, max: jobs.max / p.months }), how: `the more jobs a month, reached step by step over ${p.months} months` });
    if (jobs && perCrew && perCrew.min > 0) perMonth.push({ what: "Crews' worth of work added each month", value: spanN({ min: div(jobs, perCrew).min / p.months, max: div(jobs, perCrew).max / p.months }), how: `the crews' worth of extra work, over ${p.months} months` });
    perMonth.push({ what: "More each month", value: spanM({ min: gapClamped.min / p.months, max: gapClamped.max / p.months }), how: `the gap to your target, over ${p.months} months` });
    return { id: p.id, name: p.name, months: p.months, advised, why, perMonth };
  });
  return { record: rec, target, baseline, baselineNote: base.note, fileOption, fromFile, stop: null, gap, needs, unknown, cash, paces, jobs, crewsWorth: jobs && perCrew && perCrew.min > 0 ? div(jobs, perCrew) : null };
}

export const GROWTH_INTRO = "Set where you want to be in a month, and what that counts. Plain code works out what it takes from your own figures and JobFlex's records, at three paces. No AI, no score, and no figure of JobFlex's own.";
