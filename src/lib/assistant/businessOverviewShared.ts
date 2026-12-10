// THE BUSINESS IN ONE BREATH — THE PURE PART (owner, 2026-12-08: "teach him how to give user quick overview of his
// business, make him talk smart"). No server import: the tool, and the logic check, read this file as it is.
//
// Asked "how's my business?", the Operator used to answer with the Today list — a to-do list read out row by row —
// or with one period's pulse. Neither is what an owner means. An overview is what a sharp office manager says in
// twenty seconds: where the money stands and which way it is moving, what is in the pipeline, the ONE thing that
// needs them first, and what else is waiting — each a number the CRM already holds (lib/crm/brief: the same sheet
// the dashboard draws), never a figure worked out here or by the model.
//
// So the code does the thinking a list cannot: it writes the opening sentence from the numbers, picks what moved
// against the period before, and ranks what needs the person — worst first (overdue money, then what is going cold,
// then the rest). The model only has to say it well.
import type { CrmBrief, Stat, TodayCheck, Tone } from "@/lib/crm/brief";
import { money } from "@/lib/assistant/shared";

export type OverviewExtras = {
  /** "Tuesday, December 8, 3:10 PM" on the company's clock. */
  asOf: string;
  /** This week so far in one sentence (lib/pulse pulseLine) — the office's; null for anyone else or a quiet week. */
  week: string | null;
  /** The last 30 days of money (the Financials' own rollup) — the office's. */
  last30: { collected: number; expenses: number; profit: number } | null;
  /** Client conversations waiting for the company's answer. */
  inbox: { waiting: number; urgent: number } | null;
  /** Follow-ups the agent wrote that wait for this person's OK. */
  followUps: number | null;
  /** The AI desk's calls today. */
  desk: { placed: number; answered: number } | null;
};

export type BusinessOverview = {
  asOf: string;
  /** The opening sentence, written from the numbers. */
  inOneBreath: string;
  /** What is happening this minute: crews, visits, money in today. */
  rightNow: string | null;
  /** The numbers that describe the business, each with how it moved when the sheet knows. */
  numbers: string[];
  /** What moved against the period before — the good first, then what slipped. */
  moved: { better: string[]; worse: string[] };
  /** The ONE thing to do first, and why. Null when nothing is open. */
  first: string | null;
  /** What else is open, worst first. */
  alsoOpen: string[];
  /** What waits for this person's own answer or OK. */
  waitingOnYou: string[];
  thisWeek: string | null;
  last30Days: string | null;
  /** The next seven days on the calendar. */
  ahead: string | null;
  aiDesk: string | null;
  page: string;
};

const TONE_RANK: Record<Tone, number> = { danger: 0, warn: 1, info: 2, ok: 3 };
const GROUP_RANK: Record<TodayCheck["group"], number> = { money: 0, sales: 1, schedule: 2, clients: 3, team: 4 };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A check as one clause: "3 payments overdue ($4,200) — Send each a reminder." */
const checkWords = (c: TodayCheck) => `${c.title}${c.amount ? ` (${money(c.amount)})` : ""} — ${c.why}`;

/** A tile as a clause: "Collected this month: $41,200 (up 12%; $36,800 by this day last month)". The tile's own short
 *  money ("$41.2K") is for the screen; said aloud it is the whole number. */
function statWords(s: Stat, isMoney: boolean): string {
  const value = isMoney ? money(s.raw) : s.value;
  const moved = s.delta && s.delta.words !== "about the same" ? `${s.delta.words}; ` : "";
  return `${s.label}: ${value}${s.sub ? ` (${moved}${s.sub})` : ""}`;
}

const MONEY_STATS = new Set(["mtd", "week", "outstanding", "pipeline"]);

export function businessOverview(b: CrmBrief, x: OverviewExtras): BusinessOverview {
  const office = b.office;
  const stat = (key: string) => office?.health.find((s) => s.key === key) ?? null;
  const open = b.today.checks
    .filter((c) => !c.done && c.count > 0)
    .sort((p, q) => TONE_RANK[p.tone] - TONE_RANK[q.tone] || GROUP_RANK[p.group] - GROUP_RANK[q.group]);

  // ── the opening sentence ──
  const parts: string[] = [];
  const mtd = stat("mtd");
  const owed = stat("outstanding");
  const pipe = stat("pipeline");
  if (office && mtd) parts.push(`${money(mtd.raw)} collected this month${mtd.delta && mtd.delta.pct !== null && mtd.delta.words !== "about the same" ? `, ${mtd.delta.words} on this point last month` : ""}`);
  if (office && owed && owed.raw > 0) parts.push(`${money(owed.raw)} still owed${office.cash.overdue > 0 ? `, ${money(office.cash.overdue)} of it overdue` : ""}`);
  if (office && pipe && pipe.raw > 0) parts.push(`${money(pipe.raw)} out for a decision`);
  const inOneBreath = parts.length ? `${parts.join("; ")}.` : b.today.line;

  // ── what moved ──
  const better: string[] = [];
  const worse: string[] = [];
  for (const s of office?.health ?? []) {
    if (!s.delta || s.delta.pct === null || s.delta.words === "about the same") continue;
    (s.delta.tone === "danger" ? worse : better).push(`${s.label} ${s.delta.words} (${MONEY_STATS.has(s.key) ? money(s.raw) : s.value})`);
  }

  // ── waiting on this person ──
  const waitingOnYou: string[] = [];
  if (x.inbox && x.inbox.waiting > 0) waitingOnYou.push(`${plural(x.inbox.waiting, "client conversation")} waiting for an answer${x.inbox.urgent > 0 ? `, ${x.inbox.urgent} urgent` : ""}`);
  if (x.followUps && x.followUps > 0) waitingOnYou.push(`${plural(x.followUps, "follow-up")} written and waiting for your OK`);

  const week = office?.week ?? null;
  return {
    asOf: x.asOf,
    inOneBreath,
    rightNow: office?.now.line ?? null,
    numbers: (office?.health ?? []).map((s) => statWords(s, MONEY_STATS.has(s.key))),
    moved: { better, worse },
    first: open[0] ? checkWords(open[0]) : null,
    alsoOpen: open.slice(1, 5).map(checkWords),
    waitingOnYou,
    thisWeek: x.week,
    last30Days: x.last30 ? `collected ${money(x.last30.collected)}, expenses ${money(x.last30.expenses)}, profit ${money(x.last30.profit)}${x.last30.collected > 0 ? ` (${Math.round((x.last30.profit / x.last30.collected) * 100)}% margin)` : ""}` : null,
    ahead: week ? `${plural(week.booked, "visit or job", "visits and jobs")} on the calendar in the next 7 days${week.hours > 0 ? `, about ${Math.round(week.hours)} crew hours` : ""}` : null,
    aiDesk: x.desk && x.desk.placed + x.desk.answered > 0 ? `the AI desk answered ${plural(x.desk.answered, "call")} and placed ${x.desk.placed} today` : null,
    page: "/dashboard/crm",
  };
}

/** How the overview is said — the tool's line in the prompt, kept here beside what it describes. */
export const OVERVIEW_HOW =
  "Say it the way a sharp office manager would in twenty seconds — never read the result out. FIRST `inOneBreath` in your own words. THEN one thing that moved, with its number (`moved`). THEN the one thing to do first (`first`) and an offer to handle it now ('Want me to send those reminders?'). Mention `waitingOnYou` only when it is not empty. Spoken, this answer may take four short sentences. Every figure exactly as given; if they ask for more, give the next part — don't start over.";
