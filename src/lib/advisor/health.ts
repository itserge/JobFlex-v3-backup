// BUSINESS ADVISOR · THE BUSINESS HEALTH REPORT, ITS FRAME (2026-11-26, stage 14 part 1 — Phase 2 began on the
// founder's word; the prompt's §62 "Business Health Assessment", §62.2 its dimensions, §62.3 "Data coverage and
// confidence, including as-of dates", §70.5 the report's design; BHA-01, BHA-02, UX-10). Pure: no model, no database.
//
// This part is the frame, and plain code builds all of it: the same numbered facts the first advice is written from
// (./snapshot assemble), sorted into the eight areas of a contractor's business, each fact under what it is —
// JobFlex-recorded, told by the owner, or not known — and, beside them, this period against the one before it.
// Nothing here is an opinion; the Advisor's reading of each area (strengths, weaknesses, what to do first) is part 2.
//
// The rules the frame follows:
//   · NO SCORE. "Do not invent an overall numerical health score." How far an area can be trusted is said in words,
//     by a stated rule that judges nothing: it stands on records, on the owner's words, or on too little to say.
//   · A FACT SITS IN ONE AREA, by its id. What the owner wants and what worries them sit above the areas.
//   · PROFIT STAYS UNKNOWN. The profit area says what is recorded about costs and that what is kept is not known.
//   · A TREND ONLY WHERE THE RECORDS CARRY IT: both periods must hold enough records of that kind, and the company
//     must have been on JobFlex for both. Otherwise the report says why there is none. Two figures and a direction in
//     words — never a percentage change, which would look more exact than two periods of records are.
//   · ARITHMETIC IS CODE, as everywhere in the Advisor.
import { WIN_RATE_MIN, median, money, waitWords, type NumbersRaw } from "./numbers";
import { NONE_ENTERED, TOPICS, isTopic, topicOptions, type FactLabel, type SnapFact, type TopicId } from "./snapshot";
import { FIELD_IDS, FIELD_META, type FieldId } from "./understand";

export const HEALTH_AREAS = [
  { id: "sales", name: "Sales", covers: "Leads, how fast they hear back, proposals, how many are won, and what is sold." },
  { id: "profit", name: "Profit", covers: "What a job costs against its price, overhead, and what is kept. Sales, what a job leaves and cash are three different things." },
  { id: "cash", name: "Cash", covers: "What is invoiced, what is actually received, who owes you, and how customers pay." },
  { id: "operations", name: "Operations", covers: "Crews, how far ahead they are booked, and how much work each carries." },
  { id: "team", name: "Team and you", covers: "Who is in the company, subcontractors, and where your own week goes." },
  { id: "projects", name: "Jobs and changes", covers: "Jobs that cost more than their price, where they go over, and changes agreed before the work." },
  { id: "marketing", name: "Marketing", covers: "Where your leads come from. JobFlex does not yet tie a sale to where its lead came from, so this is what you told me." },
  { id: "resilience", name: "What the business leans on", covers: "The trades you do, where you work, and how long JobFlex has held your records." },
] as const;
export type HealthAreaId = (typeof HEALTH_AREAS)[number]["id"];
export const isHealthArea = (v: unknown): v is HealthAreaId => typeof v === "string" && HEALTH_AREAS.some((a) => a.id === v);

/** What a fact is about — its id without the label's prefix: "t.q.cash" → "cash", "n.sold" → "sold", "u.owed" → "owed". */
export function subjectOf(id: string): string {
  return id.startsWith("t.q.") ? id.slice(4) : id.slice(id.indexOf(".") + 1);
}

/** Where each subject sits. A subject that is not here is in no area (the trade notes, the Advisor's own verdicts). */
const AREA_OF: Record<string, HealthAreaId> = {
  leads: "sales", clients: "sales", proposals: "sales", sold: "sales", winRate: "sales", replySpeed: "sales", reply: "sales", jobsPerMonth: "sales", monthlySales: "sales", avgJob: "sales", salesPerJob: "sales", jobSizeGap: "sales",
  costs: "profit", profit: "profit", jobCost: "profit", overhead: "profit", profitMeans: "profit", profitBasis: "profit",
  invoiced: "cash", collected: "cash", owed: "cash", money: "cash", terms: "cash", cash: "cash",
  crews: "operations", backlog: "operations", salesPerCrew: "operations", jobsPerCrew: "operations", jobs: "operations",
  people: "team", subs: "team", ownerTime: "team", members: "team", workers: "team",
  overBudget: "projects", changes: "projects", overWhere: "projects",
  leadSources: "marketing",
  trades: "resilience", area: "resilience", place: "resilience", radius: "resilience", since: "resilience",
};
/** What the owner wants and what worries them: said above the areas, in their own words. */
const AIMS = ["focus", "goal", "worry", "holdsBack"];
/** A past file's facts (./pastFile, ids `f.<measure>.<what>`) sit where their measure does; the year's shape with what the business leans on. */
const FILE_AREA: Record<string, HealthAreaId> = { sold: "sales", completed: "operations", invoiced: "cash", collected: "cash", season: "resilience" };
export const areaOf = (id: string): HealthAreaId | null => (id.startsWith("k.") ? null : id.startsWith("f.") ? (FILE_AREA[id.split(".")[1]] ?? null) : (AREA_OF[subjectOf(id)] ?? null));

// ── how far an area can be trusted, in words ─────────────────────────────────

export type Confidence = "records" | "words" | "little";
export const CONFIDENCE_WORD: Record<Confidence, string> = { records: "Stands on JobFlex records", words: "Stands on what you told me", little: "Too little to say yet" };
/** The rule, as the page prints it. It judges nothing: it says what the area is made of. */
export const CONFIDENCE_RULE = "An area stands on JobFlex records when JobFlex holds at least one record of it; on what you told me when it holds none but you said something about it; otherwise there is too little to say. This is not a score.";

/** A recorded fact that is a real record — not a count of nothing, which only says nothing was entered. */
const isRecord = (f: SnapFact): boolean => (f.label === "recorded" || (f.label === "calculated" && f.id.startsWith("n."))) && f.note !== NONE_ENTERED;

export type AreaFrame = {
  id: HealthAreaId;
  name: string;
  covers: string;
  /** What JobFlex holds, and what code worked out from it. */
  observed: SnapFact[];
  /** What the owner said and confirmed, and what code worked out from that. */
  told: SnapFact[];
  unknown: SnapFact[];
  /** Stage 16 part 2b: what the owner's past file shows of this area — the past, set apart; it does not change how far the area stands on records or words. */
  past: SnapFact[];
  /** The things about this area the owner has not told the Advisor yet (the profile's own fields), by their names. */
  untold: string[];
  confidence: Confidence;
  /** What this area cannot say, whatever is recorded (profit: what is kept). */
  limit: string | null;
  trends: Trend[];
};

export type Frame = { aims: SnapFact[]; areas: AreaFrame[]; count: Record<FactLabel, number>; open: TopicId[] };

/**
 * The numbered facts, sorted into the eight areas. `trends`: this period against the one before (./trendsOf), each
 * placed in its area. The count is of the facts shown here — the trade notes are not part of the frame.
 */
export function frameOf(facts: readonly SnapFact[], trends: readonly Trend[] = []): Frame {
  const aims = facts.filter((f) => f.label === "told" && AIMS.includes(subjectOf(f.id)));
  // What is known about a subject, told or recorded (the trade set in JobFlex stands in for a trade never said).
  const has = new Set(facts.filter((f) => f.label !== "unknown" && f.label !== "trade" && f.note !== NONE_ENTERED && !f.id.startsWith("t.q.")).map((f) => subjectOf(f.id)));
  const areas: AreaFrame[] = HEALTH_AREAS.map((a) => {
    const mine = facts.filter((f) => areaOf(f.id) === a.id && !AIMS.includes(subjectOf(f.id)));
    const observed = mine.filter((f) => f.label === "recorded" || (f.label === "calculated" && f.id.startsWith("n.")));
    const told = mine.filter((f) => f.label === "told" || (f.label === "calculated" && !f.id.startsWith("n.")));
    const unknown = mine.filter((f) => f.label === "unknown");
    const past = mine.filter((f) => f.label === "file");
    const confidence: Confidence = observed.some(isRecord) ? "records" : told.length ? "words" : "little";
    const limit = a.id === "profit" ? (unknown.find((f) => f.id === "u.profit")?.text ?? null) : a.id === "marketing" ? "Which leads became sales is not tied to where they came from yet, so I cannot say which source pays." : null;
    // A profile field nobody has filled in is not in the facts at all: it is named here, so the area says what is missing.
    const untold = (FIELD_IDS as readonly FieldId[]).filter((k) => AREA_OF[k] === a.id && !has.has(k)).map((k) => FIELD_META[k].label);
    return { id: a.id, name: a.name, covers: a.covers, observed, told, unknown: unknown.filter((f) => f.id !== "u.profit"), past, untold, confidence, limit, trends: trends.filter((t) => t.area === a.id) };
  });
  const shown = [...aims, ...areas.flatMap((a) => [...a.observed, ...a.told, ...a.unknown, ...a.past]), ...facts.filter((f) => f.id === "u.profit")];
  const count: Record<FactLabel, number> = { told: 0, recorded: 0, calculated: 0, unknown: 0, trade: 0, file: 0 };
  for (const f of shown) count[f.label]++;
  const open = areas.flatMap((a) => a.unknown.map((f) => subjectOf(f.id)).filter(isTopic));
  return { aims, areas, count, open };
}

/** The question behind an unknown, when it is one the owner can answer with a tap ("Add missing information"). */
export function askFor(f: SnapFact): { topic: TopicId; ask: string; options: string[] } | null {
  const topic = subjectOf(f.id);
  return f.label === "unknown" && isTopic(topic) ? { topic, ask: TOPICS[topic].ask, options: topicOptions(topic) } : null;
}

// ── this period against the one before ───────────────────────────────────────

/** The fewest records of a kind a period needs before it is set beside another. Said on the page. */
export const TREND_MIN = 5;
/** Two periods closer than this share of the earlier one are "about the same". Said on the page. */
export const TREND_SAME = 0.1;
/** Two win rates closer than this many points are "about the same". */
export const WIN_SAME_POINTS = 5;
const DAY = 86_400_000;

export type TrendId = "leads" | "sold" | "winRate" | "replySpeed" | "invoiced" | "collected" | "costs";
export type Direction = "up" | "down" | "same";
export type Trend = { id: TrendId; area: HealthAreaId; name: string; now: string; before: string; direction: Direction; /** The direction in the words of that number: "faster", "more", "about the same". */ word: string };
export type NoTrend = { id: TrendId; name: string; why: string };
export type Trends = { shown: Trend[]; not: NoTrend[]; /** Why nothing at all is compared, or null. */ none: string | null; periodNow: string; periodBefore: string };

export const TREND_RULE = `I set two periods side by side only when each holds at least ${TREND_MIN} records of that kind (${WIN_RATE_MIN} answered proposals for a win rate). Within a tenth of the earlier figure I call it about the same. I give no percentage: two periods of records are not that exact.`;

const side = (now: number, before: number, same: number): Direction => (Math.abs(now - before) <= same ? "same" : now > before ? "up" : "down");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * `now` and `before` are the same period length read at two moments (./numbersServer readNumbers with an earlier
 * "now"). Only what belongs to a period is compared — never the "ever" counts or today's unpaid invoices, which a
 * read at an earlier moment does not hold as they were then. `onJobFlexSince`: an account younger than both periods
 * has no earlier period to compare with.
 */
export function trendsOf(now: NumbersRaw, before: NumbersRaw, onJobFlexSince: string | null): Trends {
  const days = now.windowDays;
  const periodNow = `the last ${days} days`;
  const periodBefore = `the ${days} days before`;
  const base: Omit<Trends, "shown" | "not" | "none"> = { periodNow, periodBefore };
  const since = onJobFlexSince ? Date.parse(onJobFlexSince) : NaN;
  if (!Number.isFinite(since) || Date.parse(now.asOf) - since < 2 * days * DAY) {
    return { ...base, shown: [], not: [], none: `Your records in JobFlex do not yet reach back two periods of ${days} days, so there is no earlier period to compare with.` };
  }
  const shown: Trend[] = [];
  const not: NoTrend[] = [];
  const few = (id: TrendId, name: string, a: number, b: number, kind: string, min = TREND_MIN) => {
    if (a >= min && b >= min) return false;
    not.push({ id, name, why: `${plural(a, kind)} in ${periodNow} and ${b} in ${periodBefore}: fewer than ${min} in one of them.` });
    return true;
  };
  const amount = (id: TrendId, area: HealthAreaId, name: string, a: number, b: number, na: number, nb: number, kind: string) => {
    if (few(id, name, na, nb, kind)) return;
    const d = side(a, b, Math.abs(b) * TREND_SAME);
    shown.push({ id, area, name, now: `${money(a)} — ${plural(na, kind)}`, before: `${money(b)} — ${plural(nb, kind)}`, direction: d, word: d === "same" ? "about the same" : d === "up" ? "more" : "less" });
  };

  // Leads that came in.
  if (!few("leads", "Leads", now.replies.leads, before.replies.leads, "lead")) {
    const d = side(now.replies.leads, before.replies.leads, before.replies.leads * TREND_SAME);
    shown.push({ id: "leads", area: "sales", name: "Leads that came in", now: plural(now.replies.leads, "lead"), before: plural(before.replies.leads, "lead"), direction: d, word: d === "same" ? "about the same" : d === "up" ? "more" : "fewer" });
  }
  amount("sold", "sales", "Sold", now.accepted.beforeTax, before.accepted.beforeTax, now.accepted.n, before.accepted.n, "proposal");
  // Win rate: of the proposals that got an answer.
  const da = now.decided.accepted + now.decided.declined;
  const dbf = before.decided.accepted + before.decided.declined;
  if (!few("winRate", "Win rate", da, dbf, "answered proposal", WIN_RATE_MIN)) {
    const a = Math.round((now.decided.accepted / da) * 100);
    const b = Math.round((before.decided.accepted / dbf) * 100);
    const d = side(a, b, WIN_SAME_POINTS);
    shown.push({ id: "winRate", area: "sales", name: "Win rate", now: `${a}% — ${now.decided.accepted} of ${da} answered`, before: `${b}% — ${before.decided.accepted} of ${dbf} answered`, direction: d, word: d === "same" ? "about the same" : d === "up" ? "higher" : "lower" });
  }
  // Reply speed: the middle wait. A shorter wait is "faster" — the direction says which way the number went.
  const ma = median(now.replies.minutes);
  const mb = median(before.replies.minutes);
  if (!few("replySpeed", "Reply speed", now.replies.minutes.length, before.replies.minutes.length, "recorded reply", TREND_MIN) && ma !== null && mb !== null) {
    const d = side(ma, mb, mb * TREND_SAME);
    shown.push({ id: "replySpeed", area: "sales", name: "Reply speed", now: `${waitWords(ma)} — the middle of ${plural(now.replies.minutes.length, "reply", "replies")}`, before: `${waitWords(mb)} — the middle of ${plural(before.replies.minutes.length, "reply", "replies")}`, direction: d, word: d === "same" ? "about the same" : d === "up" ? "slower" : "faster" });
  }
  amount("invoiced", "cash", "Invoiced", now.invoiced.asked, before.invoiced.asked, now.invoiced.n, before.invoiced.n, "invoice");
  amount("collected", "cash", "Collected", now.collected.gross - now.collected.refunded, before.collected.gross - before.collected.refunded, now.collected.n, before.collected.n, "payment");
  // Costs are compared only when most started jobs carry a cost in both periods: a rise in what is ENTERED is not a rise in what was spent.
  const covered = (r: NumbersRaw) => r.costs.jobsStarted >= TREND_MIN && r.costs.jobsWithCost * 2 >= r.costs.jobsStarted;
  const costOf = (r: NumbersRaw) => r.costs.receipts + r.costs.crewPay + r.costs.project;
  if (covered(now) && covered(before)) {
    const a = costOf(now);
    const b = costOf(before);
    const d = side(a, b, Math.abs(b) * TREND_SAME);
    shown.push({ id: "costs", area: "profit", name: "Costs recorded", now: `${money(a)} — on ${now.costs.jobsWithCost} of ${plural(now.costs.jobsStarted, "job")} started`, before: `${money(b)} — on ${before.costs.jobsWithCost} of ${plural(before.costs.jobsStarted, "job")} started`, direction: d, word: d === "same" ? "about the same" : d === "up" ? "more" : "less" });
  } else {
    not.push({ id: "costs", name: "Costs recorded", why: "Costs are entered on too few of the jobs started in one of the two periods, so a change would only show how much was entered." });
  }
  return { ...base, shown, not, none: null };
}

/** A trend as one sentence, for the model and for a screen reader: both figures, then the direction in words. */
export const trendLine = (t: Trend, periodNow: string, periodBefore: string): string => `${t.name}: ${t.now} in ${periodNow}; ${t.before} in ${periodBefore} — ${t.word}.`;

// ── the page's view of it ────────────────────────────────────────────────────

export type HealthFact = { id: string; label: FactLabel; name: string; text: string; note: string | null };
export type HealthAreaView = {
  id: HealthAreaId;
  name: string;
  covers: string;
  confidence: Confidence;
  confidenceWord: string;
  observed: HealthFact[];
  told: HealthFact[];
  /** `why`: the reason JobFlex cannot say it ("No invoice has been made in JobFlex."); `ask`: the question to tap an answer to, when it is one. */
  unknown: { id: string; name: string; why: string; ask: { topic: TopicId; ask: string; options: string[] } | null }[];
  untold: string[];
  limit: string | null;
  trends: Trend[];
  past: HealthFact[];
};
export type HealthView = {
  /** When the records were read, and when the owner last told the Advisor something — each written out on the company's clock. */
  recordsAsOf: string;
  toldAsOf: string | null;
  aims: HealthFact[];
  areas: HealthAreaView[];
  count: Record<FactLabel, number>;
  /** How many areas stand on what. */
  standing: Record<Confidence, number>;
  trends: { none: string | null; not: NoTrend[]; periodNow: string; periodBefore: string; shown: number };
  /** How many of the unknowns the owner can answer with a tap. */
  canAnswer: number;
  /** Stage 16 part 2b: what the owner's past files could and could not show; null when nothing was kept from a file. */
  past: { shown: number; notes: string[]; files: { file: string; at: string }[] } | null;
};

const asFact = (f: SnapFact): HealthFact => ({ id: f.id, label: f.label, name: f.name, text: f.text, note: f.note ?? null });

/** `past`: what ./pastFile pastOf made of the kept monthly sums — its facts join the frame, set apart in each area. */
export function healthView(facts: readonly SnapFact[], trends: Trends, recordsAsOf: string, toldAsOf: string | null, past: { facts: SnapFact[]; notes: string[]; files: { file: string; at: string }[] } | null = null): HealthView {
  const frame = frameOf([...facts, ...(past?.facts ?? [])], trends.shown);
  const areas: HealthAreaView[] = frame.areas.map((a) => ({
    id: a.id,
    name: a.name,
    covers: a.covers,
    confidence: a.confidence,
    confidenceWord: CONFIDENCE_WORD[a.confidence],
    observed: a.observed.map(asFact),
    told: a.told.map(asFact),
    unknown: a.unknown.map((f) => ({ id: f.id, name: f.name, why: f.text, ask: askFor(f) })),
    untold: a.untold,
    limit: a.limit,
    trends: a.trends,
    past: a.past.map(asFact),
  }));
  const standing: Record<Confidence, number> = { records: 0, words: 0, little: 0 };
  for (const a of areas) standing[a.confidence]++;
  return { recordsAsOf, toldAsOf, aims: frame.aims.map(asFact), areas, count: frame.count, standing, trends: { none: trends.none, not: trends.not, periodNow: trends.periodNow, periodBefore: trends.periodBefore, shown: trends.shown.length }, canAnswer: frame.open.length, past: past ? { shown: past.facts.length, notes: past.notes, files: past.files } : null };
}

export const HEALTH_INTRO = "Where the facts stand, area by area. Plain code sorts them: what JobFlex recorded, what you told me, and what is not known. The facts carry no opinion and no score.";
export const HEALTH_NEXT = "The Advisor can read these facts for you: what is strong, what is weak, the top three things to do and a plan for 7, 30 and 90 days. An AI writes that reading and code checks it against the facts above. It uses part of the day's AI limit.";
