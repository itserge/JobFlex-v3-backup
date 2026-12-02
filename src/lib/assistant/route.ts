// THE SHORT WAY TO AN ANSWER — THE PURE PART (2026-12-02, part 2 of the owner's speed brief: "for simple commands use
// the shortest path … do not start multi-step AI orchestration where one function call is enough").
//
// Measured in part 1: a look-up is two rounds of the model — one to pick the tool, one to word the answer — and the
// model is nearly all of the wait. For a request that is plainly one of a few everyday look-ups ("what needs my
// attention today", "what's on tomorrow", "how much did we make last month"), the first round has only one possible
// outcome. So the look-up is made AHEAD, by this code, while the turn's own reads run — and the model is asked once,
// with the result already in front of it, exactly as if it had asked for it itself. If the result does not answer
// what was really asked, the model still has every tool and simply goes on as it always did: a wrong guess costs one
// wasted read, never a wrong answer.
//
// What is recognised is deliberately narrow: the whole sentence must be the question (after a greeting or a "can you
// tell me" is set aside), in English. Anything longer, vaguer or in another language is nobody's guess — the model
// reads it as before. No server import: the engine, the speed test and the logic checks read this file as it is.

export interface Ahead {
  tool: string;
  args: Record<string, unknown>;
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;

/** A calendar day moved by whole days: "2026-12-02" + 1 → "2026-12-03". Pure arithmetic on the day itself. */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday, of a calendar day. */
export function weekdayOf(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** What they said as the patterns read it: lower case, plain apostrophes, no punctuation, and without the words
 *  people put in front of a question ("hey", "can you tell me", "please"). `keepCase`: the same with its capitals
 *  kept — a name said in it ("a client named Lee") is handed on as it was written. */
export function plainAsk(text: string, keepCase = false): string {
  let t = (keepCase ? text : text.toLowerCase())
    .replace(/[’‘`]/g, "'")
    .replace(/[?.!,;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const LEAD = /^(?:hey|hi|hello|ok|okay|so|and|please|jobflex|operator|can you|could you|would you|will you|tell me|show me|give me|let me know|i want to know|i need to know|i'd like to know|quickly|real quick)\b ?/i;
  for (let i = 0; i < 6 && LEAD.test(t); i++) t = t.replace(LEAD, "").trim();
  return t.replace(/ (?:please|thanks|thank you)$/i, "").trim();
}

/** The day or days a schedule question names, on the company's calendar — or null when the words leave a choice
 *  ("Thursday" said on a Thursday: today, or a week from now?). */
function daysFor(words: string, today: string): { from: string; to: string | null } | null {
  if (words === "today") return { from: today, to: null };
  if (words === "tomorrow") return { from: addDays(today, 1), to: null };
  if (words === "next week") {
    // The next Monday to its Friday (the schedule tool's own example).
    const untilMonday = ((8 - weekdayOf(today)) % 7) || 7;
    const monday = addDays(today, untilMonday);
    return { from: monday, to: addDays(monday, 4) };
  }
  const wd = WEEKDAYS.indexOf(words.replace(/^(?:this|on) /, "") as (typeof WEEKDAYS)[number]);
  if (wd < 0) return null;
  const ahead = (wd - weekdayOf(today) + 7) % 7;
  // The same weekday as today: this one or the next? Not ours to guess.
  if (ahead === 0) return null;
  return { from: addDays(today, ahead), to: null };
}

const DAY = "(today|tomorrow|next week|(?:this |on )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))";

/**
 * The look-up a request plainly is, with its arguments — or null (the usual case: the model reads the request).
 * `today` is the company's calendar day (shared dayOf). The arguments are in each tool's own shape; the engine
 * still checks them against the tool's schema and asks the tool's own gate before anything runs.
 */
export function lookAhead(text: string, today: string): Ahead | null {
  const t = plainAsk(text);
  if (!t || t.length > 80) return null;
  let m: RegExpExecArray | null;

  // ── today: the CRM's Today list ──
  if (
    /^what(?:'s| is)? ?needs? (?:my |our )?attention(?: today| right now| now)?$/.test(t) ||
    /^what should i do(?: today| now| first)?$/.test(t) ||
    /^what(?:'s| is) (?:on|going on|up|happening)(?: for)? today$/.test(t) ||
    /^who (?:still )?owes (?:me|us)(?: money)?$/.test(t) ||
    /^(?:do we have |are there |got )?any new leads(?: today)?$/.test(t) ||
    /^how are we doing(?: today)?$/.test(t) ||
    /^(?:is|has|did) (?:anybody|anyone) (?:paid|pay)(?: us)?(?: today)?$/.test(t)
  )
    return { tool: "today", args: {} };

  // ── the schedule for a named day ──
  m =
    new RegExp(`^what(?:'s| is)(?: on)?(?: the| my| our)? (?:schedule|calendar)(?: for| on)? ${DAY}$`).exec(t) ??
    new RegExp(`^what(?:'s| is) on(?: for)? ${DAY}$`).exec(t) ??
    new RegExp(`^what does ${DAY} look like$`).exec(t) ??
    new RegExp(`^(?:the |my |our )?schedule (?:for |on )?${DAY}$`).exec(t);
  if (m) {
    const days = daysFor(m[1], today);
    return days ? { tool: "schedule", args: days } : null;
  }

  // ── money for a month ──
  m = /^how much (?:money )?(?:did|have) we (?:make|made|collect|collected|bring in|brought in)(?: so far)? (this month|last month|in the last 30 days|the last 30 days)$/.exec(t);
  if (m) return { tool: "money", args: { period: m[1] === "this month" ? "this_month" : m[1] === "last month" ? "last_month" : "last_30_days" } };

  // ── proposals out and unsigned ──
  if (
    /^(?:which|what) proposals (?:aren't|are not|haven't been|have not been) signed(?: yet)?$/.test(t) ||
    /^(?:which|what|how many) proposals are (?:still )?(?:unsigned|open|waiting|out)$/.test(t) ||
    /^(?:list )?(?:the |my |our )?unsigned proposals$/.test(t)
  )
    return { tool: "open_proposals", args: {} };

  // ── my reminders ──
  if (/^what reminders do i have$/.test(t) || /^(?:list )?my reminders$/.test(t)) return { tool: "reminders", args: {} };

  // ── jobs and their money ──
  if (/^which jobs are losing money$/.test(t)) return { tool: "jobs_money", args: { which: "losing" } };
  if (/^how are the open jobs doing$/.test(t)) return { tool: "jobs_money", args: { which: "open" } };

  // ── the projects, all of them ──
  m = /^which projects are (behind|over budget|at risk)$/.exec(t);
  if (m) return { tool: "projects_overview", args: { ask: m[1] === "behind" ? "behind" : m[1] === "over budget" ? "over_budget" : "at_risk" } };
  if (/^how are my projects(?: doing)?$/.test(t)) return { tool: "projects_overview", args: { ask: "all" } };

  if (/^what do i need to do this week$/.test(t)) return { tool: "projects_overview", args: { ask: "week" } };

  // ── who is out there ──
  if (/^who(?:'s| is) (?:working|on site)(?: today| right now| now)?$/.test(t)) return { tool: "who_is_on_site", args: { projectId: null, jobId: null } };
  if (/^who(?:'s| is) on (?:the|my|our) crew$/.test(t)) return { tool: "crew", args: {} };

  // ── more plain questions (2026-12-02, after the first speed test with the real model: the questions the short
  //    way knew took 1.65 s where the long way took 3.0 s — these are the tools' own example sentences) ──
  // how the company is doing
  if (/^how was last week$/.test(t)) return { tool: "company_pulse", args: { period: "last-week" } };
  if (/^how(?:'s| is) this week(?: going| so far)?$/.test(t)) return { tool: "company_pulse", args: { period: "week" } };
  if (/^how fast do we answer (?:new )?leads$/.test(t)) return { tool: "company_pulse", args: { period: "30d" } };
  // what was spent
  m = /^what did we spend (?:on ([a-z][a-z ]{1,38}) )?(this month|last month)$/.exec(t);
  if (m) return { tool: "spending", args: { period: m[2] === "this month" ? "this_month" : "last_month", category: m[1] ?? null } };
  if (/^what are we spending on$/.test(t)) return { tool: "spending", args: { period: "last_30_days", category: null } };
  // where the leads came from
  if (/^how did (?:the |our )?(?:[a-z]+ )?leads do (?:this month|in the last 30 days)$/.test(t)) return { tool: "lead_sources", args: { days: 30 } };
  // the deals
  if (/^who do i (?:need|have) to call(?: today| first)?$/.test(t)) return { tool: "pipeline", args: { which: "today", stage: null } };
  if (/^which deals are at risk$/.test(t)) return { tool: "pipeline", args: { which: "risk", stage: null } };
  // clients waiting on us
  if (/^who(?:'s| is) waiting for an answer$/.test(t)) return { tool: "inbox", args: { which: "waiting", name: null } };
  if (/^what follow-?ups are waiting(?: for my ok)?$/.test(t)) return { tool: "follow_ups", args: { name: null } };
  if (/^what promises are due(?: today)?$/.test(t)) return { tool: "promises", args: { which: "due", name: null } };
  if (/^who should i bring back$/.test(t)) return { tool: "client_list", args: { words: null, ready: null } };
  // subs, the site, the sales reps
  if (/^which sub invoices are unpaid$/.test(t)) return { tool: "sub_invoices", args: { projectId: null, which: "unpaid" } };
  if (/^(?:are there )?any problems on site$/.test(t)) return { tool: "site_problems", args: { projectId: null } };
  if (/^what do i owe the sales reps$/.test(t)) return { tool: "sales_commission", args: { who: null } };
  // a record by its name — the name as it was written, capitals and all
  const kept = plainAsk(text, true);
  m = /^do we have a (client|customer|lead) (?:named|called) (.{2,60})$/i.exec(kept);
  if (m) return { tool: "find", args: { query: m[2].trim(), kind: m[1].toLowerCase() === "lead" ? "lead" : "client" } };
  m = /^find (?:me )?the (.{2,60}) proposal$/i.exec(kept);
  if (m) return { tool: "find", args: { query: m[1].trim(), kind: "proposal" } };

  return null;
}

/** The tools a look-up may be made ahead with: reads only, each named here on purpose (lookAhead returns no other). */
export const AHEAD_TOOLS: readonly string[] = [
  "today",
  "schedule",
  "money",
  "open_proposals",
  "reminders",
  "jobs_money",
  "projects_overview",
  "who_is_on_site",
  "crew",
  "company_pulse",
  "spending",
  "lead_sources",
  "pipeline",
  "inbox",
  "follow_ups",
  "promises",
  "client_list",
  "sub_invoices",
  "site_problems",
  "sales_commission",
  "find",
];

/** How a request's tools are chosen: `all` — as before, every round of the model; `short` — a plain look-up is made
 *  ahead and the model is asked once. */
export type OperatorRoute = "all" | "short";

/** The short way is for whoever is on the new engine, unless they switched it off (Settings → AI Operator). */
export function routeFor(engine: "new" | "classic", pick: OperatorRoute | null | undefined): OperatorRoute {
  return engine === "new" && pick !== "all" ? "short" : "all";
}

// ── the speed test ────────────────────────────────────────────────────────────

/** The requests the speed test asks, the same every run: everyday look-ups any company can be asked, none of which
 *  changes anything, each answerable with the look-up tools alone. `short`: the short way is expected to recognise
 *  it; the last one is not, on purpose — a question the model has to read. */
export const SPEED_TEST_ASKS: ReadonlyArray<{ say: string; short: boolean }> = [
  { say: "What needs my attention today?", short: true },
  { say: "What's on tomorrow?", short: true },
  { say: "How much did we make last month?", short: true },
  { say: "Which proposals aren't signed yet?", short: true },
  { say: "Which jobs are losing money?", short: true },
  { say: "How was last week?", short: true },
  { say: "Do we have a client named Smith?", short: true },
  { say: "Is the crew busy on Friday afternoon?", short: false },
];

/** A third way, asked only by the speed test (2026-12-02): the long way with nothing but the look-up tools shown —
 *  to MEASURE whether a smaller tool list shortens a round before anything is built on that idea. */
export type SpeedTestWay = OperatorRoute | "few";
export const SPEED_TEST_WAYS: readonly SpeedTestWay[] = ["all", "short", "few"];
/** The groups the `few` way shows: the look-ups and the person's own reminders. */
export const FEW_GROUPS: readonly string[] = ["lookups", "reminders"];

export interface SpeedTestRow {
  say: string;
  /** the way it was asked */
  way: SpeedTestWay;
  /** how many tools the model was shown */
  shown?: number;
  ok: boolean;
  /** the whole request: the look-ups and the model's rounds */
  ms: number;
  /** until the first word of the answer could be shown */
  firstWordMs: number | null;
  modelMs: number;
  rounds: number;
  tools: string[];
  promptTokens: number;
  cachedTokens: number;
  /** a look-up was made ahead */
  ahead: boolean;
  /** why it stopped early: the model asked for a change (never made in a test), or the request failed */
  note: string | null;
}

export interface SpeedTestSummary {
  n: number;
  typicalMs: number | null;
  slowMs: number | null;
  firstWordMs: number | null;
  rounds: number | null;
  /** one round of the model, typical — the model's time shared over its rounds */
  roundMs: number | null;
  /** what the model read per round, typical (tokens) */
  roundTokens: number | null;
}

const median = (xs: number[]): number | null => {
  const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  return v.length ? v[Math.ceil(v.length / 2) - 1] : null;
};

/** The questions the short way made the look-up ahead for — the ones where the two ways really differ. */
export function aheadAsks(rows: readonly SpeedTestRow[]): Set<string> {
  return new Set(rows.filter((r) => r.way === "short" && r.ok && r.ahead).map((r) => r.say));
}

/** One way's rows summed up; `only` narrows it to some questions (the plain look-ups, say). */
export function summarizeSpeedTest(rows: readonly SpeedTestRow[], way: SpeedTestWay, only?: ReadonlySet<string>): SpeedTestSummary {
  const mine = rows.filter((r) => r.way === way && r.ok && (!only || only.has(r.say)));
  const ms = mine.map((r) => r.ms).sort((a, b) => a - b);
  return {
    n: mine.length,
    typicalMs: median(ms),
    slowMs: ms.length ? ms[Math.max(0, Math.ceil(ms.length * 0.95) - 1)] : null,
    firstWordMs: median(mine.map((r) => r.firstWordMs).filter((x): x is number => x !== null)),
    rounds: median(mine.map((r) => r.rounds)),
    roundMs: median(mine.filter((r) => r.rounds > 0).map((r) => Math.round(r.modelMs / r.rounds))),
    roundTokens: median(mine.filter((r) => r.rounds > 0 && r.promptTokens > 0).map((r) => Math.round(r.promptTokens / r.rounds))),
  };
}

/** Did both ways use the same look-ups for a request? (The answer's words differ run to run; the look-ups should not.) */
export function sameLookups(a: SpeedTestRow | undefined, b: SpeedTestRow | undefined): boolean | null {
  if (!a || !b || !a.ok || !b.ok) return null;
  const key = (r: SpeedTestRow) => [...new Set(r.tools)].sort().join(",");
  return key(a) === key(b);
}
