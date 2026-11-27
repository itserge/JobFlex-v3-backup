// BUSINESS ADVISOR · THE WEEKLY REVIEW (2026-11-27, stage 17 part 1 — the prompt's §38.5 "An owner-configurable weekly
// review should include 'What changed,' 'What needs a decision,' 'What can wait,' 'Money at risk or opportunity,'
// 'Goals progress,' and 'What happened to last week's recommendations.' Use existing JobFlex reporting data"; "a
// weekly 'What changed since last time?' review with up to three top decisions … Show what the Advisor learned, what
// remains uncertain, and what results have actually been observed. Support user correction, postponement, opt-out
// and priority changes"; Story 12 "distinguishes 'suggested,' 'requested,' 'received' and 'verified savings'").
// Pure: no model, no database.
//
// The founder's choices (2026-11-27): on the page only — the Advisor still sends nothing; plain code, no AI; the
// owner marks each piece of advice (Doing, Done, Put off until…, Not for me) and JobFlex's records verify it where
// they can.
//
// The rules:
//   · THE ADVICE IS WHAT WAS ALREADY GIVEN: the newest advice's priorities and the newest health report's top three.
//     Nothing new is advised here.
//   · A MARK IS THE OWNER'S WORD; A CHECK IS THE RECORDS'. "Verified in JobFlex" only where a record moved the way the
//     advice meant, measured from the day the owner started (late money, reply speed, costs recorded on jobs).
//     Anything else is "you said done" — never more.
//   · PUT OFF COMES BACK on its day. Not for me stays out until the owner brings it back.
//   · A WEEK IS KEPT WHEN THE OWNER SAYS SO ("Done with this week"), with the facts as they were — next week's "what
//     changed" is measured from it. A week starts on Monday, on the company's clock.
import { goalName, type GoalId } from "./focus";
import { handoffFor } from "./handoff";
import { median, money, waitWords, type NumbersRaw } from "./numbers";
import type { SnapFact } from "./snapshot";
import { whatChanged, type Change } from "./today";

export const FOLLOW_STATES = ["doing", "done", "later", "no"] as const;
export type FollowState = (typeof FOLLOW_STATES)[number];
export type ItemState = FollowState | "open";
export const isFollowState = (v: unknown): v is FollowState => typeof v === "string" && (FOLLOW_STATES as readonly string[]).includes(v);
export const STATE_WORD: Record<ItemState, string> = { open: "Suggested", doing: "Doing", done: "You said done", later: "Put off", no: "Not for me" };
/** How long "Put off" puts something off: the owner picks one. */
export const LATER_DAYS = [7, 14, 30] as const;
export const WEEKS_MAX = 12;
const HISTORY_MAX = 10;
const DAY = 86_400_000;
/** A record counts as moved only past a tenth of where it started — as the health report's trends. */
const MOVED = 0.1;

// ── what JobFlex's records can check ─────────────────────────────────────────

export type Measures = { late: number | null; reply: number | null; costsWith: number | null; costsStarted: number | null };
export const NO_MEASURES: Measures = { late: null, reply: null, costsWith: null, costsStarted: null };
export type MeasureId = "late" | "reply" | "costs";

/** What the records say today, for the three things they can check. A figure JobFlex cannot give is null, never 0. */
export function measuresOf(nums: NumbersRaw): Measures {
  const now = Date.parse(nums.asOf);
  const late = nums.ever.invoices > 0 ? nums.openInvoices.filter((i) => i.dueDate && Date.parse(i.dueDate) < now).reduce((t, i) => t + i.amount, 0) : null;
  return { late, reply: nums.replies.minutes.length >= 5 ? median(nums.replies.minutes) : null, costsWith: nums.costs.jobsStarted > 0 ? nums.costs.jobsWithCost : null, costsStarted: nums.costs.jobsStarted > 0 ? nums.costs.jobsStarted : null };
}

/** Which record checks a piece of advice: by the facts it stood on. Most advice has none — and says so. */
export function measureFor(basedOn: readonly string[]): MeasureId | null {
  if (basedOn.some((id) => id === "n.owed" || id === "u.owed")) return "late";
  if (basedOn.some((id) => /^(?:n|u)\.replySpeed$|^(?:t\.q|u)\.reply$/.test(id))) return "reply";
  if (basedOn.some((id) => /^(?:n|u)\.costs$|^(?:t\.q|u)\.jobCost$/.test(id))) return "costs";
  return null;
}

export type Check = { kind: "verified" | "notYet" | "cannot"; text: string };
const share = (w: number, s: number) => w / s;

/** The records' word on one piece of advice, from where they stood when the owner started (`base`) to today. */
export function checkOf(measure: MeasureId | null, base: Measures | null, now: Measures): Check {
  if (!measure) return { kind: "cannot", text: "JobFlex's records cannot check this one: it rests on your word." };
  if (!base) return { kind: "cannot", text: "Mark it Doing or Done and JobFlex will check it from that day." };
  if (measure === "late") {
    if (base.late === null || now.late === null) return { kind: "cannot", text: "JobFlex holds no invoices to check this against." };
    const text = `Late money: ${money(base.late)} when you started; ${money(now.late)} now.`;
    return { kind: base.late > 0 && now.late < base.late * (1 - MOVED) ? "verified" : "notYet", text };
  }
  if (measure === "reply") {
    if (base.reply === null || now.reply === null) return { kind: "cannot", text: "JobFlex holds too few replies to new leads to check this." };
    const text = `A first reply to a new lead: ${waitWords(base.reply)} when you started; ${waitWords(now.reply)} now.`;
    return { kind: now.reply < base.reply * (1 - MOVED) ? "verified" : "notYet", text };
  }
  if (base.costsStarted === null || now.costsStarted === null || base.costsWith === null || now.costsWith === null) return { kind: "cannot", text: "JobFlex holds no started jobs to check this against." };
  const text = `Jobs with their costs recorded: ${base.costsWith} of ${base.costsStarted} started when you started; ${now.costsWith} of ${now.costsStarted} now.`;
  return { kind: share(now.costsWith, now.costsStarted) > share(base.costsWith, base.costsStarted) + MOVED ? "verified" : "notYet", text };
}

// ── the owner's marks, one row per company ──────────────────────────────────

export type FollowEntry = { state: FollowState; until: string | null; at: string; by: string | null; first: string | null; base: Measures | null; history: { state: FollowState; at: string }[] };
/** `handed`: when each piece of advice was last handed to the AI Operator (stage 18) — a note, never a mark. */
export type FollowRecord = { v: 1; items: Record<string, FollowEntry>; handed?: Record<string, string> };
export const EMPTY_FOLLOW: FollowRecord = { v: 1, items: {} };
/** An item's key: where it came from (advice, report, or — part 2 — a step of the Growth roadmap), when that was written or began, and its place in it. */
export const ITEM_KEY = /^(?:[ar]:\d{4}-\d{2}-\d{2}T[\d:.]+Z:[1-9]|g:\d{4}-\d{2}-\d{2}T[\d:.]+Z:[a-z0-9-]{2,20})$/;
const ITEMS_MAX = 60;

const isIso = (x: unknown): x is string => typeof x === "string" && x.length <= 40 && !Number.isNaN(Date.parse(x));
const numOrNull = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const cleanMeasures = (raw: unknown): Measures | null => {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  return { late: numOrNull(r.late), reply: numOrNull(r.reply), costsWith: numOrNull(r.costsWith), costsStarted: numOrNull(r.costsStarted) };
};

export function cleanFollow(raw: unknown): FollowRecord {
  if (!raw || typeof raw !== "object" || !(raw as { items?: unknown }).items || typeof (raw as { items: unknown }).items !== "object") return { v: 1, items: {} };
  const handed: Record<string, string> = {};
  const h = (raw as { handed?: unknown }).handed;
  if (h && typeof h === "object") for (const [k, v] of Object.entries(h as Record<string, unknown>).slice(0, ITEMS_MAX)) if (ITEM_KEY.test(k) && isIso(v)) handed[k] = v;
  const items: Record<string, FollowEntry> = {};
  for (const [k, v] of Object.entries((raw as { items: Record<string, unknown> }).items).slice(0, ITEMS_MAX)) {
    const e = v as Record<string, unknown>;
    if (!ITEM_KEY.test(k) || !e || !isFollowState(e.state) || !isIso(e.at)) continue;
    const history = (Array.isArray(e.history) ? e.history : []).flatMap((h) => (h && isFollowState((h as { state?: unknown }).state) && isIso((h as { at?: unknown }).at) ? [{ state: (h as { state: FollowState }).state, at: (h as { at: string }).at }] : [])).slice(0, HISTORY_MAX);
    items[k] = { state: e.state, until: e.state === "later" && isIso(e.until) ? e.until : null, at: e.at, by: typeof e.by === "string" ? e.by.slice(0, 60) : null, first: isIso(e.first) ? e.first : null, base: cleanMeasures(e.base), history };
  }
  return Object.keys(handed).length ? { v: 1, items, handed } : { v: 1, items };
}

/** Stage 18: a piece of advice handed to the AI Operator — noted with when; its mark is left as it was. */
export function applyHanded(rec: FollowRecord, key: string, now: string): FollowResult {
  if (!ITEM_KEY.test(key)) return { ok: false, error: "That is not one of your pieces of advice. Reload the page." };
  return { ok: true, record: { ...rec, handed: { ...(rec.handed ?? {}), [key]: now } }, changed: true };
}

export type FollowResult = { ok: true; record: FollowRecord; changed: boolean } | { ok: false; error: string };

/**
 * The owner's mark on one piece of advice. `days`: for "later", how long. The records' figures are kept the first
 * time it is marked Doing or Done — what "verified" is measured from. The mark before it goes to the item's history.
 */
export function applyFollow(rec: FollowRecord, key: string, state: unknown, opts: { days?: unknown; who: string | null; now: string; measures: Measures }): FollowResult {
  if (!ITEM_KEY.test(key)) return { ok: false, error: "That is not one of your pieces of advice. Reload the page." };
  if (!isFollowState(state) && state !== "open") return { ok: false, error: "Pick Doing, Done, Put off or Not for me." };
  const old = rec.items[key] ?? null;
  if (state === "open") {
    if (!old) return { ok: true, record: rec, changed: false };
    const items = { ...rec.items };
    delete items[key];
    return { ok: true, record: { ...rec, v: 1, items }, changed: true };
  }
  const days = state === "later" ? (LATER_DAYS as readonly number[]).find((d) => d === Number(opts.days)) : undefined;
  if (state === "later" && !days) return { ok: false, error: "Pick how long to put it off: a week, two weeks or a month." };
  const until = days ? new Date(Date.parse(opts.now) + days * DAY).toISOString() : null;
  if (old && old.state === state && old.until === until) return { ok: true, record: rec, changed: false };
  const base = old?.base ?? (state === "doing" || state === "done" ? opts.measures : null);
  const history = old ? [{ state: old.state, at: old.at }, ...old.history].slice(0, HISTORY_MAX) : [];
  const items = { ...rec.items, [key]: { state, until, at: opts.now, by: opts.who, first: old?.first ?? null, base, history } };
  if (Object.keys(items).length > ITEMS_MAX) return { ok: false, error: "Too many marks kept. Make a new advice first." };
  return { ok: true, record: { ...rec, v: 1, items }, changed: true };
}

/** "Do this first": the owner's own order wins over the Advisor's. Pressed again, it goes back to its place. */
export function applyFirst(rec: FollowRecord, key: string, on: boolean, who: string | null, now: string, measures: Measures): FollowResult {
  if (!ITEM_KEY.test(key)) return { ok: false, error: "That is not one of your pieces of advice. Reload the page." };
  const old = rec.items[key];
  if (!on && !old?.first) return { ok: true, record: rec, changed: false };
  const entry: FollowEntry = old ? { ...old, first: on ? now : null } : { state: "doing", until: null, at: now, by: who, first: on ? now : null, base: measures, history: [] };
  // Putting something first without a mark means starting it: it becomes Doing.
  return { ok: true, record: { ...rec, v: 1, items: { ...rec.items, [key]: entry } }, changed: true };
}

// ── the weeks the owner has gone through ────────────────────────────────────

export type KeptWeek = { week: string; at: string; by: string | null; facts: SnapFact[]; measures: Measures; states: Record<string, ItemState> };
export type WeeklyRecord = { v: 1; weeks: KeptWeek[] };
export const EMPTY_WEEKLY: WeeklyRecord = { v: 1, weeks: [] };
const WEEK_KEY = /^\d{4}-\d{2}-\d{2}$/;
const LABELS = new Set(["told", "recorded", "calculated", "unknown"]);

export function cleanWeekly(raw: unknown): WeeklyRecord {
  if (!raw || typeof raw !== "object" || !Array.isArray((raw as { weeks?: unknown }).weeks)) return { v: 1, weeks: [] };
  const weeks = ((raw as { weeks: unknown[] }).weeks)
    .flatMap((w): KeptWeek[] => {
      const r = w as Record<string, unknown>;
      if (!r || typeof r.week !== "string" || !WEEK_KEY.test(r.week) || !isIso(r.at) || !Array.isArray(r.facts)) return [];
      const facts = r.facts.flatMap((f): SnapFact[] => {
        const x = f as Record<string, unknown>;
        return x && typeof x.id === "string" && typeof x.name === "string" && typeof x.text === "string" && LABELS.has(String(x.label)) ? [{ id: x.id.slice(0, 60), label: x.label as SnapFact["label"], name: x.name.slice(0, 200), text: x.text.slice(0, 600) }] : [];
      }).slice(0, 140);
      const states: Record<string, ItemState> = {};
      if (r.states && typeof r.states === "object") for (const [k, v] of Object.entries(r.states as Record<string, unknown>)) if (ITEM_KEY.test(k) && (isFollowState(v) || v === "open")) states[k] = v;
      return [{ week: r.week, at: r.at, by: typeof r.by === "string" ? r.by.slice(0, 60) : null, facts, measures: cleanMeasures(r.measures) ?? { ...NO_MEASURES }, states }];
    })
    .slice(0, WEEKS_MAX);
  return { v: 1, weeks };
}

/** This week, kept: the facts as they are, and every piece of advice's state. The same week kept again replaces itself. */
export function keepWeek(rec: WeeklyRecord, week: KeptWeek): WeeklyRecord {
  return { v: 1, weeks: [week, ...rec.weeks.filter((w) => w.week !== week.week)].slice(0, WEEKS_MAX) };
}

/** The Monday a moment falls in, on the company's clock ("2026-11-23"). An unknown zone is UTC. */
export function weekOf(iso: string, tz: string | null): string {
  const d = new Date(iso);
  let y = d.getUTCFullYear(),
    m = d.getUTCMonth() + 1,
    day = d.getUTCDate();
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz || "UTC", year: "numeric", month: "numeric", day: "numeric" }).formatToParts(d);
    y = Number(parts.find((p) => p.type === "year")!.value);
    m = Number(parts.find((p) => p.type === "month")!.value);
    day = Number(parts.find((p) => p.type === "day")!.value);
  } catch {
    /* an unknown zone: UTC */
  }
  const local = Date.UTC(y, m - 1, day);
  const dow = (new Date(local).getUTCDay() + 6) % 7; // Monday 0
  return new Date(local - dow * DAY).toISOString().slice(0, 10);
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const weekLabel = (week: string) => `Week of ${MONTHS[Number(week.slice(5, 7)) - 1]} ${Number(week.slice(8, 10))}`;
const dayLabel = (iso: string) => `${MONTHS[new Date(iso).getUTCMonth()]} ${new Date(iso).getUTCDate()}`;

// ── the review ───────────────────────────────────────────────────────────────

/** A piece of advice already given, as the server hands it over. */
export type Candidate = { key: string; source: "advice" | "report"; n: number; areaName: string; title: string; why: string; firstStep: string | null; basedOn: string[]; madeAt: string; ticked: boolean };
export type WeekItem = { key: string; source: "advice" | "report"; sourceName: string; n: number; areaName: string; title: string; why: string; firstStep: string | null; state: ItemState; stateWord: string; since: string | null; until: string | null; first: boolean; check: Check; back: boolean; /** Stage 18: the AI Operator look-up this piece of advice can be handed to, and when it last was; null when no tool fits. */ handoff: { request: string; handedAt: string | null } | null };
/** Stage 17 part 2: the roadmap's steps due this week or past due, each with its mark and the records' check; and whether the next step should wait. */
export type Goals = { focus: string | null; target: string | null; now: string | null; nowFrom: string | null; due: { key: string; title: string; due: string; late: boolean; stateWord: string; check: string; checkKind: string }[]; followed: boolean; hold: { text: string; slower: string | null } | null };
export type WeeklyView = {
  week: string;
  weekLabel: string;
  /** This week was kept already ("Done with this week"), and when. */
  keptAt: string | null;
  since: { kind: "week" | "advice"; label: string } | null;
  changed: Change[];
  decide: WeekItem[];
  wait: WeekItem[];
  followed: WeekItem[];
  money: { late: string | null; owed: string | null; open: string | null; none: string | null };
  goals: Goals;
  learned: string[];
  uncertain: number;
};

export type WeeklyInput = {
  now: string;
  tz: string | null;
  candidates: Candidate[];
  follow: FollowRecord;
  weekly: WeeklyRecord;
  /** Today's own facts (no trade notes, no comparisons, no file facts) and, when there is advice, the facts it was written from. */
  facts: SnapFact[];
  adviceFacts: SnapFact[] | null;
  adviceMadeAt: string | null;
  nums: NumbersRaw;
  goals: Goals;
  /** What the owner told the Advisor (the field's label and when it was confirmed). */
  told: { label: string; at: string }[];
  /** How many questions about the business are still open. */
  uncertain: number;
  /** Stage 17 part 2: the keys of the picked plan's steps — the only steps a mark may be made on. */
  steps?: string[];
};

const own = (facts: readonly SnapFact[]) => facts.filter((f) => !f.id.startsWith("k.") && !f.id.startsWith("h.") && !f.id.startsWith("f."));

export function weeklyView(input: WeeklyInput): WeeklyView {
  const week = weekOf(input.now, input.tz);
  const kept = input.weekly.weeks.find((w) => w.week === week) ?? null;
  // "Since last time": the last week kept before this one; else the advice.
  const last = input.weekly.weeks.find((w) => w.week < week) ?? null;
  const measures = measuresOf(input.nums);
  const nowMs = Date.parse(input.now);

  const items: WeekItem[] = input.candidates.map((c) => {
    const e = input.follow.items[c.key] ?? null;
    // A piece of the newest advice is done when it is ticked on Today — the tick is the one truth for it; a report's
    // priority is done when the owner marks it so here.
    let state: ItemState = c.source === "advice" ? (c.ticked ? "done" : e && e.state !== "done" ? e.state : "open") : (e?.state ?? "open");
    const back = state === "later" && !!e?.until && Date.parse(e.until) <= nowMs;
    if (back) state = "open";
    const m = measureFor(c.basedOn);
    const check = state === "no" ? { kind: "cannot" as const, text: "" } : checkOf(m, e?.base ?? null, measures);
    const h = handoffFor(c.basedOn);
    return { key: c.key, source: c.source, sourceName: c.source === "advice" ? `Your advice of ${dayLabel(c.madeAt)}` : `Your health report of ${dayLabel(c.madeAt)}`, n: c.n, areaName: c.areaName, title: c.title, why: c.why, firstStep: c.firstStep, state, stateWord: state === "done" && check.kind === "verified" ? "Verified in JobFlex" : STATE_WORD[state], since: e?.at ?? null, until: state === "later" ? (e?.until ?? null) : null, first: !!e?.first, check, back, handoff: h ? { request: h.request, handedAt: input.follow.handed?.[c.key] ?? null } : null };
  });

  // What needs a decision: what is open or under way. The owner's "do this first" leads; then late money when some is
  // late (the nearest money, as the report ranks it); then the newer source; then its own order.
  const lateNow = (measures.late ?? 0) > 0;
  const rank = (x: WeekItem) => [x.first ? 0 : 1, lateNow && measureFor(input.candidates.find((c) => c.key === x.key)!.basedOn) === "late" ? 0 : 1];
  const madeOf = (x: WeekItem) => input.candidates.find((c) => c.key === x.key)!.madeAt;
  const active = items
    .filter((x) => x.state === "open" || x.state === "doing")
    .sort((a, b) => {
      const ra = rank(a),
        rb = rank(b);
      if (ra[0] !== rb[0]) return ra[0] - rb[0];
      if (a.first && b.first) return (input.follow.items[b.key]?.first ?? "").localeCompare(input.follow.items[a.key]?.first ?? "");
      if (ra[1] !== rb[1]) return ra[1] - rb[1];
      return madeOf(b).localeCompare(madeOf(a)) || a.n - b.n;
    });
  const decide = active.slice(0, 3);
  const wait = [...items.filter((x) => x.state === "later"), ...active.slice(3)];
  // What happened since last time: what was finished or turned down since the last kept week (since ever, when no
  // week was kept). What is under way stays above, under what needs a decision, marked Doing — never twice.
  const sinceMs = last ? Date.parse(last.at) : 0;
  // A tick on Today with no mark here (made before this review existed) is news only in the first review.
  const followed = items.filter((x) => (x.state === "done" || x.state === "no") && (x.since === null ? !last : Date.parse(x.since) > sinceMs));

  const changed = whatChanged(own(last?.facts ?? input.adviceFacts ?? []), own(input.facts), 8);
  const since = last ? { kind: "week" as const, label: weekLabel(last.week) } : input.adviceMadeAt ? { kind: "advice" as const, label: `your advice of ${dayLabel(input.adviceMadeAt)}` } : null;

  // Money at risk, and the opportunity in proposals still waiting for an answer — from JobFlex's records only.
  const n = input.nums;
  const owedSum = n.openInvoices.reduce((t, i) => t + i.amount, 0);
  const lateList = n.openInvoices.filter((i) => i.dueDate && Date.parse(i.dueDate) < Date.parse(n.asOf));
  const plural = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
  const money_ = {
    late: lateList.length ? `${money(lateList.reduce((t, i) => t + i.amount, 0))} is late, on ${plural(lateList.length, "invoice")} past their due date.` : null,
    owed: n.openInvoices.length ? `${money(owedSum)} is owed to you on ${plural(n.openInvoices.length, "unpaid invoice")}.` : null,
    open: n.stillOpen > 0 ? `${plural(n.stillOpen, "proposal")} sent and still waiting for an answer.` : null,
    none: !n.openInvoices.length && n.stillOpen === 0 ? (n.ever.invoices || n.ever.proposalsSent ? "Nothing is owed to you in JobFlex and no proposal is waiting for an answer." : "JobFlex holds no invoices or proposals yet, so it cannot show money at risk.") : null,
  };

  const lastMs = last ? Date.parse(last.at) : input.adviceMadeAt ? Date.parse(input.adviceMadeAt) : 0;
  const learned = [...new Set(input.told.filter((t) => Date.parse(t.at) > lastMs).map((t) => t.label))].slice(0, 8);
  return { week, weekLabel: weekLabel(week), keptAt: kept?.at ?? null, since, changed, decide, wait, followed, money: money_, goals: input.goals, learned, uncertain: input.uncertain };
}

/** This week as it is kept: the facts it stands on and each piece of advice's state. */
export function weekToKeep(input: WeeklyInput, view: WeeklyView, by: string | null): KeptWeek {
  const states: Record<string, ItemState> = {};
  for (const x of [...view.decide, ...view.wait, ...view.followed]) states[x.key] = x.state;
  return { week: view.week, at: input.now, by, facts: own(input.facts).filter((f) => LABELS.has(f.label)), measures: measuresOf(input.nums), states };
}

export const goalsOf = (focus: GoalId | null, target: { amount: string; measureName: string } | null, now: { value: string; from: string } | null, due: Goals["due"], plan: { followed: boolean; hold: Goals["hold"] } = { followed: false, hold: null }): Goals => ({ focus: (focus && goalName(focus)) || null, target: target ? `${target.amount} a month, counted as ${target.measureName.toLowerCase()}` : null, now: now?.value ?? null, nowFrom: now?.from ?? null, due, followed: plan.followed, hold: plan.hold });

export const WEEKLY_INTRO = "Once a week: what changed, what needs a decision, what can wait, money at risk, your goal, and what happened to the advice you were given. Worked out by plain code from your records and your own marks — no AI. Nothing is sent to you: it is here when you come back.";
