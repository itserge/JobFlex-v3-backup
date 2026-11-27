import "server-only";
// BUSINESS ADVISOR · WHAT THE PAGE READS AND KEEPS (2026-11-23, stage 3). The company's focus is the one thing the
// Advisor writes: one SyncState row per company —
//   advisor:focus:<org>     the primary focus, up to two more, and the history of changes (./focus FocusRecord)
// Everything else here is READ from the company's own records, by its id, and counted — never changed. The caller has
// already asked ./access canUseAdvisor; these functions are given the company's id and read nothing outside it.
import { db } from "@/lib/db";
import { parseTradeTypes } from "@/lib/tradeTypes";
import { cleanFocus, goalName, type FocusRecord } from "./focus";
import { asOfLabel, dataState, dayLabel, knownFacts, knownTiles, placeOf, ASK_YOU, type DataState, type KnownFact, type KnownRaw } from "./known";
import { WINDOW_LABEL, aging, metrics, money, type Aging, type Metric, type NumbersRaw, type WindowDays } from "./numbers";
import { readNumbers, readSpan } from "./numbersServer";
import { sourcesForAdvice } from "./evidenceServer";
import { decisionView, type DecisionView, type KeptDecision } from "./decision";
import { HEALTH_AREAS, frameOf, healthView, trendsOf, type HealthView, type Trends } from "./health";
import { latestDecision, latestSnapshot, readDraft, recentReports, savedFacts, toldAsOf, toldFacts, type SavedFact } from "./profile";
import { reportHistory, type PastReport, type ReportCompare } from "./reportHistory";
import { reportView, type KeptReport, type ReportView } from "./report";
import { cleanGrowth, growthView, type GrowthRecord } from "./growth";
import { cleanHistory, overlaps, type HistoryRecord } from "./history";
import { fileFigures, pastOf, quietRisk } from "./pastFile";
import { roadmapOf, type Roadmap } from "./roadmap";
import { dueSteps, spansNeeded, trackOf, type Span } from "./track";
import { cleanRatings, mineOf, type Rating } from "./ratings";
import { cleanFollow, cleanWeekly, goalsOf, weeklyView, type Candidate, type FollowRecord, type WeeklyInput, type WeeklyRecord, type WeeklyView } from "./weekly";
import { AREA_NAME, FACT_WORD, TOPICS, assemble, isTopic, readyFor, snapshotView, type KeptSnapshot, type SnapFact, type SnapSource, type SnapshotView, type ToldFact } from "./snapshot";
import { draftView, type Draft, type DraftView } from "./understand";
import { paceOf, readiness, type Answers, type Pace } from "./readiness";
import { DEFAULT_WINDOW } from "./numbers";
import { EMPTY_PROGRESS, cleanProgress, doneFor, pastPlans, whatChanged, type Change, type Progress } from "./today";

const focusKey = (org: string) => `advisor:focus:${org}`;
const FIELD_ROLES = ["INSTALLER", "WORKER"];
/** A proposal that has left the office: sent, seen, or decided. */
const SENT = ["SENT", "VIEWED", "ACCEPTED", "DECLINED", "PAID"];

export async function readFocus(org: string): Promise<FocusRecord> {
  const row = await db.syncState.findUnique({ where: { key: focusKey(org) }, select: { cursor: true } }).catch(() => null);
  if (!row?.cursor) return cleanFocus(null);
  try {
    return cleanFocus(JSON.parse(row.cursor));
  } catch {
    return cleanFocus(null);
  }
}

export async function writeFocus(org: string, rec: FocusRecord): Promise<void> {
  const cursor = JSON.stringify(cleanFocus(rec));
  await db.syncState.upsert({ where: { key: focusKey(org) }, create: { key: focusKey(org), cursor }, update: { cursor } });
}

/** The company's own records, counted. Null when the company is gone. No amount of money is read here. */
export async function readKnown(org: string, now = new Date()): Promise<KnownRaw | null> {
  const o = await db.organization.findFirst({ where: { id: org, deletedAt: null }, select: { name: true, address: true, timezone: true, tradeTypesJson: true, otherTrade: true, serviceRadiusMiles: true, createdAt: true } });
  if (!o) return null;
  const by = { organizationId: org };
  const [seats, workers, clients, leads, proposals, proposalsSent, proposalsAccepted, jobs, projects, invoices, paymentsReceived] = await Promise.all([
    db.membership.findMany({ where: by, select: { role: true } }),
    db.workerProfile.count({ where: by }),
    db.client.count({ where: { ...by, deletedAt: null } }),
    db.lead.count({ where: by }),
    db.proposal.count({ where: by }),
    db.proposal.count({ where: { ...by, OR: [{ sentAt: { not: null } }, { status: { in: SENT } }] } }),
    db.proposal.count({ where: { ...by, acceptedAt: { not: null } } }),
    db.job.count({ where: by }),
    db.project.count({ where: by }),
    db.invoice.count({ where: by }),
    db.payment.count({ where: { ...by, status: { in: ["PAID", "PARTIAL"] } } }),
  ]);
  const field = seats.filter((m) => FIELD_ROLES.includes(m.role)).length;
  return {
    asOf: now.toISOString(),
    company: { name: o.name, address: o.address, timezone: o.timezone, trades: parseTradeTypes(o.tradeTypesJson), otherTrade: o.otherTrade, serviceRadiusMiles: o.serviceRadiusMiles, createdAt: o.createdAt.toISOString() },
    team: { members: seats.length, office: seats.length - field, field, workers },
    counts: { clients, leads, proposals, proposalsSent, proposalsAccepted, jobs, projects, invoices, paymentsReceived },
  };
}

// ── stage 15: the growth target, one row per company ──────────────────────────────────────────────────────────────
const growthKey = (org: string) => `advisor:growth:${org}`;

export async function readGrowth(org: string): Promise<GrowthRecord> {
  const row = await db.syncState.findUnique({ where: { key: growthKey(org) }, select: { cursor: true } }).catch(() => null);
  if (!row?.cursor) return cleanGrowth(null);
  try {
    return cleanGrowth(JSON.parse(row.cursor));
  } catch {
    return cleanGrowth(null);
  }
}

export async function writeGrowth(org: string, rec: GrowthRecord): Promise<void> {
  const cursor = JSON.stringify(cleanGrowth(rec));
  await db.syncState.upsert({ where: { key: growthKey(org) }, create: { key: growthKey(org), cursor }, update: { cursor } });
}

/**
 * What the Growth tab works its figures out from (stage 15): the target, the last 90 days of records, what the owner
 * told it, and whether two of their figures disagree. The page runs ./growth growthView on it, so a tapped answer
 * shows at once — the same way Ready to grow does.
 */
export type GrowthInput = { record: GrowthRecord; nums: NumbersRaw; told: ToldFact[]; disagree: boolean; /** The company's clock, for the roadmap's dates. */ timezone: string | null; /** Stage 17 part 2: the records for following the plan, and the owner's marks on its steps. */ spans?: Record<string, Span>; follow?: FollowRecord };

// ── stage 16: past records from a file — only the confirmed monthly sums, one row per company ───────────────────────
const historyKey = (org: string) => `advisor:history:${org}`;

export async function readHistory(org: string): Promise<HistoryRecord> {
  const row = await db.syncState.findUnique({ where: { key: historyKey(org) }, select: { cursor: true } }).catch(() => null);
  if (!row?.cursor) return cleanHistory(null);
  try {
    return cleanHistory(JSON.parse(row.cursor));
  } catch {
    return cleanHistory(null);
  }
}

export async function writeHistory(org: string, rec: HistoryRecord): Promise<void> {
  const cursor = JSON.stringify(cleanHistory(rec));
  await db.syncState.upsert({ where: { key: historyKey(org) }, create: { key: historyKey(org), cursor }, update: { cursor } });
}

/** The page's view of the kept sums: each file's, and where two files cover the same month for the same measure. */
export type HistoryView = { record: HistoryRecord; overlaps: string[] };

// ── stage 17: the weekly review — the owner's marks on their advice, and the weeks they kept; one row each ─────────
const followKey = (org: string) => `advisor:follow:${org}`;
const weeklyKey = (org: string) => `advisor:weekly:${org}`;

const parsed = (cursor: string | null | undefined): unknown => {
  try {
    return cursor ? JSON.parse(cursor) : null;
  } catch {
    return null;
  }
};

export async function readFollow(org: string): Promise<FollowRecord> {
  const row = await db.syncState.findUnique({ where: { key: followKey(org) }, select: { cursor: true } }).catch(() => null);
  return cleanFollow(parsed(row?.cursor));
}

export async function writeFollow(org: string, rec: FollowRecord): Promise<void> {
  const cursor = JSON.stringify(cleanFollow(rec));
  await db.syncState.upsert({ where: { key: followKey(org) }, create: { key: followKey(org), cursor }, update: { cursor } });
}

// Stage 20 part 2: "was this useful?" — the company's ratings, one row.
const ratingsKey = (org: string) => `advisor:ratings:${org}`;

export async function readRatings(org: string): Promise<Rating[]> {
  const row = await db.syncState.findUnique({ where: { key: ratingsKey(org) }, select: { cursor: true } }).catch(() => null);
  return cleanRatings(parsed(row?.cursor));
}

export async function writeRatings(org: string, list: Rating[]): Promise<void> {
  const cursor = JSON.stringify(cleanRatings(list));
  await db.syncState.upsert({ where: { key: ratingsKey(org) }, create: { key: ratingsKey(org), cursor }, update: { cursor } });
}

export async function readWeekly(org: string): Promise<WeeklyRecord> {
  const row = await db.syncState.findUnique({ where: { key: weeklyKey(org) }, select: { cursor: true } }).catch(() => null);
  return cleanWeekly(parsed(row?.cursor));
}

export async function writeWeekly(org: string, rec: WeeklyRecord): Promise<void> {
  const cursor = JSON.stringify(cleanWeekly(rec));
  await db.syncState.upsert({ where: { key: weeklyKey(org) }, create: { key: weeklyKey(org), cursor }, update: { cursor } });
}

/** The advice already given that the weekly review follows: the newest advice's priorities and the newest health report's top three. */
export function candidatesOf(kept: KeptSnapshot | null, report: KeptReport | null, ticked: readonly number[]): Candidate[] {
  const out: Candidate[] = [];
  kept?.snapshot.advice.forEach((a, i) => out.push({ key: `a:${kept.madeAt}:${i + 1}`, source: "advice", n: i + 1, areaName: AREA_NAME[a.area], title: a.title, why: a.why, firstStep: a.thisWeek[0] ?? null, basedOn: a.basedOn, madeAt: kept.madeAt, ticked: ticked.includes(i + 1) }));
  report?.report.priorities.forEach((p, i) => out.push({ key: `r:${report.madeAt}:${i + 1}`, source: "report", n: i + 1, areaName: HEALTH_AREAS.find((a) => a.id === p.area)?.name ?? p.area, title: p.title, why: p.why, firstStep: p.firstStep, basedOn: p.basedOn, madeAt: report.madeAt, ticked: false }));
  return out;
}

export type WeeklyParts = { now: Date; raw: KnownRaw; nums90: NumbersRaw; facts90: SnapFact[]; focus: FocusRecord; kept: KeptSnapshot | null; report: KeptReport | null; progress: Progress; growth: GrowthRecord; history: HistoryRecord; all: ToldFact[]; saved: SavedFact[]; follow: FollowRecord; weekly: WeeklyRecord; uncertain: number; spans: Record<string, Span> };

/** The Growth plan as the server sees it: the Growth tab's own code, on the answers given. Pure. */
export function planOf(p: Pick<WeeklyParts, "all" | "growth" | "nums90" | "facts90" | "history">) {
  const answers: Answers = {};
  for (const t of p.all) if (t.key.startsWith("q.") && isTopic(t.key.slice(2))) answers[t.key.slice(2) as keyof Answers] = t.text;
  const r = readiness(answers, paceOf(p.all));
  const gv = growthView(p.growth, p.nums90, p.all, r, p.facts90.some((f) => f.id === "c.jobSizeGap"), fileFigures(p.history, p.nums90.asOf));
  const plan = gv.target ? roadmapOf(gv, r, p.nums90.asOf, quietRisk(p.history, p.growth.measure)) : null;
  return { r, gv, plan };
}

/** Stage 17 part 2: the records for following the plan — the spans of days its steps need, each read by the company's id. */
export async function readSpans(org: string, plan: Roadmap | null, now: Date): Promise<Record<string, Span>> {
  const need = plan ? spansNeeded(plan, now.toISOString()) : [];
  const rows = await Promise.all(need.map(async (n) => [n.id, { from: n.from, to: n.to, ...(await readSpan(org, new Date(n.from), new Date(n.to))) }] as const));
  return Object.fromEntries(rows);
}

/** Everything the weekly review is worked out from, out of what has been read already. Pure. */
export function weeklyInputOf(p: WeeklyParts): WeeklyInput {
  const tz = p.raw.company.timezone;
  // Goals progress: the focus, the Growth target with where the business is now, and — once a pace is picked — the
  // roadmap's steps due this week or past due, each with the owner's mark and the records' check (stage 17 part 2).
  const { r, gv, plan } = planOf(p);
  const track = trackOf(plan, gv, p.spans, p.follow, r, p.nums90.asOf);
  const due = dueSteps(track, p.nums90.asOf).map((x) => ({ key: x.key, title: x.title, due: dayLabel(x.due, tz), late: x.late, stateWord: x.stateWord, check: x.check.text, checkKind: x.check.kind }));
  const hold = track.hold ? { text: track.hold.text, slower: track.hold.slower ? `the ${track.hold.slower.name.toLowerCase()} pace, ${track.hold.slower.months} months` : null } : null;
  const goals = goalsOf(p.focus.primary, gv.target, gv.baseline ? { value: `${gv.baseline.value} a month`, from: FACT_WORD[gv.baseline.source] } : null, due, { followed: track.followed, hold });
  return {
    now: p.now.toISOString(),
    tz,
    candidates: candidatesOf(p.kept, p.report, doneFor(p.progress, p.kept?.madeAt ?? null)),
    follow: p.follow,
    weekly: p.weekly,
    facts: p.facts90,
    adviceFacts: p.kept?.facts ?? null,
    adviceMadeAt: p.kept?.madeAt ?? null,
    nums: p.nums90,
    goals,
    told: p.saved.map((t) => ({ label: t.label, at: t.confirmedAt })),
    uncertain: p.uncertain,
    steps: track.steps.map((x) => x.key),
  };
}

/** The weekly review alone, read afresh — for the actions that change a mark or keep a week. */
export async function loadWeekly(org: string): Promise<{ input: WeeklyInput; view: WeeklyView } | null> {
  const now = new Date();
  const [focus, raw] = await Promise.all([readFocus(org), readKnown(org, now)]);
  if (!raw) return null;
  const [nums90, all, saved, kept, reports, progress, growth, history, follow, weekly] = await Promise.all([readNumbers(org, DEFAULT_WINDOW, now), toldFacts(org), savedFacts(org), latestSnapshot(org), recentReports(org, 1).catch(() => []), readProgress(org).catch(() => EMPTY_PROGRESS), readGrowth(org), readHistory(org), readFollow(org), readWeekly(org)]);
  const facts90 = snapshotFacts(focus, raw, nums90, all);
  const spans = await readSpans(org, planOf({ all, growth, nums90, facts90, history }).plan, now).catch(() => ({}));
  const input = weeklyInputOf({ now, raw, nums90, facts90, focus, kept, report: reports[0] ?? null, progress, growth, history, all, saved, follow, weekly, uncertain: frameOf(facts90).open.length, spans });
  return { input, view: weeklyView(input) };
}

// ── stage 11: Today — the owner's ticks on their priorities, one row per company ──────────────────────────────────
const progressKey = (org: string) => `advisor:progress:${org}`;

export async function readProgress(org: string): Promise<Progress> {
  const row = await db.syncState.findUnique({ where: { key: progressKey(org) }, select: { cursor: true } }).catch(() => null);
  if (!row?.cursor) return cleanProgress(null);
  try {
    return cleanProgress(JSON.parse(row.cursor));
  } catch {
    return cleanProgress(null);
  }
}

export async function writeProgress(org: string, p: Progress): Promise<void> {
  const cursor = JSON.stringify(cleanProgress(p));
  await db.syncState.upsert({ where: { key: progressKey(org) }, create: { key: progressKey(org), cursor }, update: { cursor } });
}

/** What Today shows besides the advice itself: what is ticked, earlier plans, and what changed since the advice. */
export type TodayView = {
  done: number[];
  past: { label: string; done: number; of: number }[];
  /** Null when there is no advice to compare with. */
  changes: Change[] | null;
};
export const EMPTY_TODAY: TodayView = { done: [], past: [], changes: null };

export type AdvisorView = {
  focus: FocusRecord;
  company: string;
  place: string | null;
  asOf: string;
  /** The same moment, written out on the company's clock (made on the server, so the page never re-formats it). */
  asOfLabel: string;
  state: DataState;
  tiles: { label: string; value: string; note: string }[];
  facts: KnownFact[];
  askYou: string[];
  /** The numbers for one period (./numbers): each a single meaning, with where it comes from and what it leaves out. */
  numbers: { windowDays: WindowDays; windowLabel: string; metrics: Metric[]; aging: Aging };
  /** What the owner told the Advisor and confirmed (its own notes), and what it understood but has not been told to keep. */
  told: SavedFact[];
  draft: DraftView;
  /** The owner's answers to the Advisor's own questions (stage 7), shown beside what they told it. */
  answers: { topic: string; ask: string; text: string }[];
  /** The newest first advice, with when it was made on the company's clock; null when none has been made. */
  snapshot: (SnapshotView & { madeLabel: string }) | null;
  /** Is there enough to ask for a first advice? (./snapshot readyFor) */
  snapshotReady: boolean;
  /** The newest answer to the owner's own question (stage 9), or null when none was asked. */
  decision: (DecisionView & { madeLabel: string }) | null;
  /** Jobs a month and crews, as the owner said them (stage 10): the "at today's pace" line of Ready to grow? */
  pace: Pace;
  /** Today (stage 11). */
  today: TodayView;
  /** The Business Health Report's frame (stage 14 part 1): the facts by area, always over the last 90 days. Null when it could not be read. */
  health: HealthView | null;
  /** The newest reading of the report (stage 14 part 2), with when it was written and when to look again; null when none was written. */
  report: ShownReport | null;
  /** Stage 15: what the Growth tab works its figures out from. */
  growth: GrowthInput | null;
  /** Stage 16: the monthly sums the owner confirmed from past files. */
  history: HistoryView | null;
  /** Stage 17: the weekly review — null when it could not be worked out. */
  weekly: WeeklyView | null;
  /** Stage 20 part 2: this person's ratings, by "kind:key". */
  ratings: Record<string, { verdict: "up" | "down"; note: string }>;
};

export type ShownReport = ReportView & {
  madeLabel: string;
  reviewLabel: string;
  /** Stage 14 part 3: the report before this one set beside it, and the earlier ones listed — each with its date written out. */
  compare: (ReportCompare & { sinceLabel: string }) | null;
  past: (PastReport & { label: string })[];
};

/**
 * A kept report as the page shows it: a question answered since is not asked again; dates are written out on the
 * company's clock. `earlier`: the company's other reports, any order — the one before this is set beside it.
 */
export function shownReport(kept: KeptReport, told: ToldFact[], raw: Pick<KnownRaw, "company">, earlier: readonly KeptReport[] = []): ShownReport {
  const view = reportView(kept, told.filter((t) => t.key.startsWith("q.")).map((t) => t.key.slice(2)));
  const history = reportHistory([kept, ...earlier.filter((k) => k.madeAt !== kept.madeAt && Date.parse(k.madeAt) < Date.parse(kept.madeAt))]);
  const tz = raw.company.timezone;
  return {
    ...view,
    madeLabel: asOfLabel({ asOf: kept.madeAt, company: raw.company }),
    reviewLabel: dayLabel(view.reviewOn, tz),
    compare: history.compare ? { ...history.compare, sinceLabel: asOfLabel({ asOf: history.compare.since, company: raw.company }) } : null,
    past: history.past.map((p) => ({ ...p, label: asOfLabel({ asOf: p.madeAt, company: raw.company }) })),
  };
}

/** A kept answer as the page shows it: what was answered since is not asked again; dates are written out here. */
export function shownDecision(kept: KeptDecision, told: ToldFact[], raw: Pick<KnownRaw, "company">, approved: readonly SnapSource[] | null = null): DecisionView & { madeLabel: string } {
  const answered = told.filter((t) => t.key.startsWith("q.")).map((t) => t.key.slice(2));
  const view = decisionView(kept, answered, approved ? new Map(approved.map((x) => [x.key, x.quote])) : null);
  return { ...view, sources: view.sources.map((x) => ({ ...x, checkedLabel: dayLabel(x.checkedAt, raw.company.timezone) })), madeLabel: asOfLabel({ asOf: kept.madeAt, company: raw.company }) };
}

/** What never goes to the model that writes the advice: the company's name and its street address. */
const NOT_SENT = new Set(["name", "address"]);

/**
 * The numbered facts a first advice is made from, for one company at one moment. Always the last 90 days. They are
 * counts, totals and what the owner said — the company's name and street address are left out (the town and state
 * stay: weather and season matter to a contractor), and no client, lead or record is in them at all.
 */
export function snapshotFacts(focus: FocusRecord, raw: KnownRaw, nums: NumbersRaw, told: ToldFact[]): SnapFact[] {
  const owed = aging(nums);
  const town = placeOf(raw.company.address);
  return assemble({
    goal: focus.primary,
    goalName: goalName(focus.primary),
    also: focus.also.map((g) => goalName(g)),
    told,
    known: [...knownFacts(raw).filter((f) => !NOT_SENT.has(f.id)), ...(town ? [{ id: "place", label: "Where the company is", value: town, recorded: true }] : [])].map((f) => ({ id: f.id, label: f.label, value: f.value, recorded: f.recorded })),
    metrics: metrics(nums).map((m) => ({ id: m.id, title: m.title, value: m.value, count: m.count, what: m.what, caveats: m.caveats, label: m.label })),
    windowLabel: WINDOW_LABEL[nums.windowDays],
    aging: { known: owed.known, total: money(owed.total), n: owed.n, late: owed.late > 0 ? money(owed.late) : null, note: owed.note },
  });
}

/**
 * A kept advice as the page shows it: the question already answered since is not asked again, and a source it
 * attached that is no longer approved word for word in the library (`approved`: today's) is marked as stale.
 */
export function shownSnapshot(kept: KeptSnapshot, told: ToldFact[], raw: Pick<KnownRaw, "company">, approved: readonly SnapSource[] | null = null): SnapshotView & { madeLabel: string } {
  const answered = told.filter((t) => t.key.startsWith("q.")).map((t) => t.key.slice(2));
  const view = snapshotView(kept, answered, approved ? new Map(approved.map((x) => [x.key, x.quote])) : null);
  // Dates are written out here, on the company's clock: the page formats none itself.
  const advice = view.advice.map((a) => ({ ...a, sources: a.sources.map((x) => ({ ...x, checkedLabel: dayLabel(x.checkedAt, raw.company.timezone) })) }));
  return { ...view, advice, madeLabel: asOfLabel({ asOf: kept.madeAt, company: raw.company }) };
}

export function viewOf(focus: FocusRecord, raw: KnownRaw, nums: NumbersRaw, told: SavedFact[], draft: Draft, all: ToldFact[] = [], kept: KeptSnapshot | null = null, approved: readonly SnapSource[] | null = null, asked: KeptDecision | null = null, today: TodayView = EMPTY_TODAY, health: HealthView | null = null, reports: readonly KeptReport[] = [], growth: GrowthInput | null = null, history: HistoryRecord | null = null, weekly: WeeklyView | null = null, ratings: Record<string, { verdict: "up" | "down"; note: string }> = {}): AdvisorView {
  const answers = all.flatMap((t) => {
    const topic = t.key.startsWith("q.") ? t.key.slice(2) : "";
    return isTopic(topic) ? [{ topic, ask: TOPICS[topic].ask, text: t.text }] : [];
  });
  return { ratings, weekly, history: history ? { record: history, overlaps: overlaps(history) } : null, growth, health, report: reports[0] ? shownReport(reports[0], all, raw, reports.slice(1)) : null, answers, pace: paceOf(all), today, decision: asked ? shownDecision(asked, all, raw, approved) : null, snapshot: kept ? shownSnapshot(kept, all, raw, approved) : null, snapshotReady: readyFor(all, dataState(raw).kind), focus, company: raw.company.name, place: placeOf(raw.company.address), asOf: raw.asOf, asOfLabel: asOfLabel(raw), state: dataState(raw), tiles: knownTiles(raw), facts: knownFacts(raw), askYou: [...ASK_YOU], numbers: { windowDays: nums.windowDays, windowLabel: WINDOW_LABEL[nums.windowDays], metrics: metrics(nums), aging: aging(nums) }, told, draft: draftView(draft) };
}

/** Everything the Advisor page shows for a company, or null when the company is gone. */
export async function loadAdvisor(org: string, userId: string, windowDays: WindowDays): Promise<AdvisorView | null> {
  const now = new Date();
  const [focus, raw] = await Promise.all([readFocus(org), readKnown(org, now)]);
  if (!raw) return null;
  const [nums, told, draft, all, kept, asked, progress, reports, target, past, follow, weeks, rated] = await Promise.all([readNumbers(org, windowDays, now), savedFacts(org), readDraft(org, userId), toldFacts(org), latestSnapshot(org), latestDecision(org), readProgress(org).catch(() => EMPTY_PROGRESS), recentReports(org).catch(() => []), readGrowth(org), readHistory(org), readFollow(org), readWeekly(org), readRatings(org).catch(() => [])]);
  // Today's approved sources are looked up only when the advice or the answer on screen attached one.
  const approved = kept?.snapshot.sources.length || asked?.decision.sources.length ? await sourcesForAdvice() : null;
  // The advice's 90 days, read once: what changed since the advice, and the health report's facts, both stand on it.
  const nums90 = windowDays === DEFAULT_WINDOW ? nums : await readNumbers(org, DEFAULT_WINDOW, now);
  const facts90 = snapshotFacts(focus, raw, nums90, all);
  // What changed is the advice's own facts against the same facts today — always over the advice's 90 days.
  const changes: Change[] | null = kept ? whatChanged(kept.facts, facts90) : null;
  const health = await loadHealth(org, raw, nums90, facts90, now, past).catch(() => null);
  const madeAt = kept?.madeAt ?? null;
  const today: TodayView = {
    done: doneFor(progress, madeAt),
    past: pastPlans(progress, madeAt).map((p) => ({ label: dayLabel(p.madeAt, raw.company.timezone), done: p.done, of: p.of })),
    changes,
  };
  // Stage 17 part 2: the records each step of a picked plan is held against.
  const spans = await readSpans(org, planOf({ all, growth: target, nums90, facts90, history: past }).plan, now).catch(() => ({}));
  const growth: GrowthInput = { record: target, nums: nums90, told: all, disagree: facts90.some((f) => f.id === "c.jobSizeGap"), timezone: raw.company.timezone, spans, follow };
  // Stage 17: the weekly review, from what was read above — plain code; a review that cannot be worked out is left off.
  let weekly: WeeklyView | null = null;
  try {
    weekly = weeklyView(weeklyInputOf({ now, raw, nums90, facts90, focus, kept, report: reports[0] ?? null, progress, growth: target, history: past, all, saved: told, follow, weekly: weeks, uncertain: health?.canAnswer ?? 0, spans }));
  } catch (err) {
    console.warn(`[advisor] weekly review: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`);
  }
  return viewOf(focus, raw, nums, told, draft, all, kept, approved, asked, today, health, reports, growth, past, weekly, mineOf(rated, userId));
}

const DAY = 86_400_000;

/**
 * The Business Health Report's frame for one company: today's facts sorted by area, and the last 90 days set beside
 * the 90 days before them. The earlier period is the same read at an earlier moment — records only, nothing written.
 */
export async function loadHealth(org: string, raw: KnownRaw, nums90: NumbersRaw, facts90: SnapFact[], now: Date, history: HistoryRecord | null = null): Promise<HealthView> {
  const [trends, saidAt] = await Promise.all([readTrends(org, raw, nums90, now), toldAsOf(org)]);
  // Stage 16 part 2b: what the kept monthly sums show — inside the file only, set apart in each area.
  return healthView(facts90, trends, asOfLabel(raw), saidAt ? dayLabel(saidAt, raw.company.timezone) : null, pastOf(history, now.toISOString()));
}

/** The last 90 days set beside the 90 days before them: the earlier period is the same read at an earlier moment. */
export async function readTrends(org: string, raw: KnownRaw, nums90: NumbersRaw, now: Date): Promise<Trends> {
  const before = await readNumbers(org, DEFAULT_WINDOW, new Date(now.getTime() - DEFAULT_WINDOW * DAY));
  return trendsOf(nums90, before, raw.company.createdAt);
}
