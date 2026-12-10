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
    // (2026-12-07: "Hey, what's up?" — said to the phone board first thing; the model read it as the Today list)
    /^what(?:'s| is) (?:up|new|going on|happening)(?: right now| now)?$/.test(t) ||
    /^anything new(?: today)?$|^what did i miss$|^catch me up$|^what do (?:i|we) (?:need|have) to do today$/.test(t) ||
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

  // ── the business in one breath (2026-12-08, the owner: "give user quick overview of his business") ──
  if (
    /^how(?:'s| is| are) (?:my |the |our )?(?:business|company|shop)(?: doing| going| looking)?(?: overall| right now| lately)?$/.test(t) ||
    /^how(?:'s| is| are) (?:things|everything)(?: going| looking)?(?: overall)?$/.test(t) ||
    /^(?:a |an |the |my )?(?:quick |brief |short |fast )?(?:business |company )?(?:overview|rundown|run down|snapshot|big picture)(?: (?:of|on|for) (?:my |the |our )?(?:business|company|shop))?$/.test(t) ||
    /^(?:a |an |the |my )?(?:quick |brief |short |fast )?(?:summary|status|status report|update) (?:of|on|for) (?:my |the |our )?(?:business|company|shop)$/.test(t) ||
    /^brief me$|^where do we stand$|^where are we at$/.test(t)
  )
    return { tool: "business_overview", args: {} };

  // ── the AI desk's calls (2026-12-08) ──
  if (
    /^(?:what|which|how many) calls did (?:the |my |our )?(?:ai )?desk (?:make|place|take|get|answer)(?: today)?$/.test(t) ||
    /^(?:any|did we get any|do we have any|were there any) (?:new |missed )?(?:phone )?calls(?: today| while i was (?:out|away|gone))?$/.test(t)
  )
    return { tool: "desk_calls", args: { which: "today", name: null } };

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
  "business_overview",
  "desk_calls",
];

/** How a request's tools are chosen: `all` — as before, every round of the model; `short` — a plain look-up is made
 *  ahead and the model is asked once. */
export type OperatorRoute = "all" | "short";

/** The short way is for whoever is on the new engine, unless they switched it off (Settings → AI Operator). */
export function routeFor(engine: "new" | "classic", pick: OperatorRoute | null | undefined): OperatorRoute {
  return engine === "new" && pick !== "all" ? "short" : "all";
}

// ── only the tools a request needs ────────────────────────────────────────────
// Measured on production (the speed test, 2026-12-02): one round of the model takes 1.41 s when it is shown all 102
// tools (about 24,000 tokens to read) and 0.67 s when it is shown 14 (about 3,000) — every round, every request. Three
// groups are most of the weight: the projects' tools, the estimators', and the clients'. So the model is shown the
// small groups always, a heavy group when the request or the conversation points at it, and ONE more tool —
// more_tools — that brings in any group it turns out to need. A miss costs one short round; nothing is ever out of
// reach. After a look-up made ahead the model has its answer in front of it, so only the look-ups are shown.

/** How a request's tool list is chosen: `all` — every live tool, as before; `fit` — the groups it needs. */
export type OperatorTools = "all" | "fit";

/** The fitted list is for whoever is on the new engine AND switched it on (Settings → AI Operator): unlike the
 *  short way it changes what the model can pick from, so it stays off until its tool test has been looked at. */
export function toolsFor(engine: "new" | "classic", pick: OperatorTools | null | undefined): OperatorTools {
  return engine === "new" && pick === "fit" ? "fit" : "all";
}

/** The tools' groups, as lib/assistant/tools names them (kept here as plain words: this file imports no server code). */
export const GROUPS = ["lookups", "people", "visits", "schedule", "crew", "proposals", "money", "reminders", "estimates", "projects"] as const;
export type Group = (typeof GROUPS)[number];

/** Always shown: the look-ups and the small groups — 33 tools, about a quarter of what the whole list weighs. */
export const CORE_GROUPS: readonly Group[] = ["lookups", "reminders", "proposals", "crew", "visits", "schedule", "money"];
/** Shown after a look-up made ahead: the answer is already there, so only more look-ups can be wanted. */
export const AHEAD_GROUPS: readonly Group[] = ["lookups", "reminders"];
/** Shown when the request or the conversation points at them: the three that weigh the most. */
export const HEAVY_GROUPS = ["people", "estimates", "projects"] as const satisfies readonly Group[];

/** The words that point at a heavy group. Loose on purpose: a group shown without need costs a fraction of a second,
 *  a group missing costs a round. */
const HINTS: Record<(typeof HEAVY_GROUPS)[number], RegExp> = {
  // (2026-12-08: "use AI desk and call this lead", "send SMS to the client" — a call, a text and the desk are this group's)
  people: /\b(?:clients?|customers?|leads?|inbox|repl(?:y|ies|ied)|wrote|write|writes|e-?mails?|messages?|calls?|called|calling|ring|dial|desk|texts?|texting|sms|voicemail|reach out|get in touch|follow[- ]?ups?|promis\w*|campaigns?|merge|duplicates?|page|link|heard from|bring back|phone|address|was built|built in|house facts|waiting for an answer|unanswered|haven't answered|notes?|remember that|assign\w*|give (?:\w+ )?(?:the )?lead|hand (?:it |the lead )?(?:over|to)|i'll take|claim\w*|won|lost|archive\w*|contacted|urgent|(?:close|reopen)\b[^.?!]{0,30}\b(?:conversations?|threads?|messages?)|reopen|smart ?book|offer (?:\w+ )?times|pause|paused|turn (?:on|off|back on)|switch\w*|call backs?|callbacks?|ring first|answer every call|permission|agree\w* to texts?|okay to text|ok to text|can we text)\b/,
  // (2026-12-07: "Can you do a proposal?" and "Let's do smart proposal" each cost a round asking for this group —
  //  a proposal somebody wants MADE is an estimate; one they want sent or found is not, and stays out)
  estimates: /\b(?:estimates?|price|pricing|quote|bid|build|deck|pergola|gazebo|roof\w*|shingles?|metal|fence|fencing|gate|hvac|furnace|heat pump|air condition\w*|lawn|yard|mow\w*|fertiliz\w*|paint\w*|floor\w*|siding|gutters?|concrete|driveway|patio|insulation|drywall|square f(?:ee|oo)t|sq\.? ?ft|\d+ ?(?:by|x) ?\d+|make it|change it|cheaper|wider|taller|longer|composite|cedar|the best one|smart proposal|new proposal|another proposal|stairs?|(?<!next )steps|box steps|rail(?:ing)?s?|handrails?|decking|boards?|joists?|hot tub|bench(?:es)?|skirt(?:ing)?|pavilion|porch|ice (?:and|&) water|underlayment|plywood|sheathing|tear[- ]?off|drip edge|fascia|chimneys?|skylights?|waste)\b|\b(?:do|make|create|write|prepare|draft|start|generate|put together|work up|need|want)\b[^.?!]{0,24}\bproposals?\b|\b\d{2,6} [a-z0-9 ]{2,30} (?:st|street|ave|avenue|rd|road|dr|drive|ln|lane|ct|court|pl|place|blvd|way)\b/,
  projects: /\b(?:projects?|stages?|tasks?|subs?|subcontractors?|contractors?|framers?|framing|plumb\w*|electric\w*|quotes?|award|draws?|lender|bank|funded|inspections?|rough-?in|punch|selections?|allowance|picked|chose|permit|materials?|order\w*|bought|buy|railing|site|gate|budget|kitchen|bath\w*|remodel\w*|addition|new build|house|footings?|install|slipped|push|sign(?:ed)? off|finish\w*|update|problems?|files?|plans?|need to do this week|on my plate)\b/,
};

export interface FitContext {
  /** a look-up was made ahead (the short way): the answer is in hand */
  ahead?: boolean;
  /** the question the Operator asked last and the request it was asked about, while this one may be its answer
   *  (2026-12-07): "a 12 by 16 one" after "what's the job?" belongs to the group the question was about */
  thread?: string | null;
  /** the tool of a read-back still waiting for its yes */
  awaitingGroup?: Group | null;
  /** the kinds of record the conversation touched in the last minutes (freshKinds) */
  kinds?: readonly string[];
  /** an estimate was built and its proposal touched in the last minutes: "make it wider", "send it" mean that one */
  builtLately?: boolean;
}

/** How long a record the conversation touched keeps its group shown: "call him", "make it wider" and "send it"
 *  come within minutes. Later than that the words have to point at the group again — or the model asks for it. */
export const FRESH_MS = 15 * 60_000;

/** The kinds of record touched in the last fifteen minutes (the conversation's records carry when — shared WorkItem). */
export function freshKinds(items: ReadonlyArray<{ kind: string; at: string }>, nowMs: number): string[] {
  return [...new Set(items.filter((it) => nowMs - Date.parse(it.at) < FRESH_MS).map((it) => it.kind))];
}

/** The groups a request is shown. Pure: the words, and what the conversation already holds. */
export function fitGroups(text: string, ctx: FitContext = {}): Group[] {
  if (ctx.ahead) return [...AHEAD_GROUPS];
  const t = `${text} ${ctx.thread ?? ""}`.toLowerCase().replace(/[’‘`]/g, "'");
  const want = new Set<Group>(CORE_GROUPS);
  for (const g of HEAVY_GROUPS) if (HINTS[g].test(t)) want.add(g);
  if (ctx.awaitingGroup) want.add(ctx.awaitingGroup);
  const kinds = new Set(ctx.kinds ?? []);
  if (kinds.has("project")) want.add("projects");
  if (kinds.has("client") || kinds.has("lead")) want.add("people");
  if (ctx.builtLately) want.add("estimates");
  return GROUPS.filter((g) => want.has(g));
}

/** What each group is for, in a line — the directory the model reads to know what more_tools can bring in. */
export const GROUP_ABOUT: Record<Group, string> = {
  lookups: "today's list, the business overview, the schedule, find any record, money for a month, jobs' profit, spending, the crew, a client's story, lead sources, the company's pulse, my reminders",
  people: "add or update a client or a lead, a note on a lead or a client, give a lead to someone or take it, mark a lead contacted / won / lost, merge duplicates, the inbox (read it; close, urgent, mine), text or email a client or a lead (now or at a time), ask someone's OK to text them, have the AI desk phone a lead or a client (now or at a time) and the desk's calls, the AI desk's switches (pause, answer first, call new leads, call backs), SmartBook for a lead (offer times, pause), follow-ups, promises made to clients, campaigns, a client's page, a house's facts",
  visits: "book, move or cancel a visit with a client or a lead",
  schedule: "put a job on the calendar with its crew, open times, book a repair",
  crew: "text the crew, who is on site, come-backs",
  proposals: "send a proposal, the pipeline of deals, move a deal",
  money: "send an invoice, payment reminders, a financing link, commissions, pay a sub's invoice",
  reminders: "remind me at a time, cancel a reminder — or a call or a message set for later",
  estimates: "build or change an estimate — a deck, a roof, a fence, HVAC, a lawn or yard, or any other job",
  projects: "remodel and new-construction projects — status, stages, tasks, selections, inspections, punch list, draws and the lender, materials, subs with their quotes and invoices, site problems, client updates, files",
};

export const MORE_TOOLS = "more_tools";

/** The prompt's lines about the groups not shown: what each is for, and that one call brings it in. Empty when
 *  nothing is hidden. */
export function moreToolsPrompt(shown: readonly Group[]): string {
  const hidden = GROUPS.filter((g) => !shown.includes(g));
  if (!hidden.length) return "";
  return [
    `MORE TOOLS (not shown yet — one call brings them in). You are shown the tools this request seemed to need. When what they ask needs something below, call ${MORE_TOOLS} with its group first, then use the tool it brings. Never say you can't do something a group below covers, and never use a tool that only half fits when a group below has the right one.`,
    ...hidden.map((g) => `- ${g}: ${GROUP_ABOUT[g]}`),
  ].join("\n");
}

/**
 * What is shown after a more_tools call: what was shown plus the groups it asked for. A call that adds nothing new
 * (it asked for a group it already had), or a second call in the same request, shows EVERYTHING — the model has
 * said twice that it cannot find its tool, and with nothing hidden more_tools is no longer offered: it can never
 * go round in circles asking.
 */
export function widen(shown: readonly Group[], asked: readonly Group[], again: boolean): Group[] {
  const adds = asked.some((g) => !shown.includes(g));
  if (again || !adds) return [...GROUPS];
  return GROUPS.filter((g) => shown.includes(g) || asked.includes(g));
}

/** The groups a more_tools call asked for, as far as they are groups (anything else asked for means: all of them). */
export function groupsAsked(raw: unknown): Group[] {
  const list = raw && typeof raw === "object" && Array.isArray((raw as { groups?: unknown }).groups) ? ((raw as { groups: unknown[] }).groups as unknown[]) : [];
  const known = list.filter((g): g is Group => typeof g === "string" && (GROUPS as readonly string[]).includes(g));
  return known.length && known.length === list.length ? known : [...GROUPS];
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

/** The speed test's third way: the short way AND only the tools the request needs (fitGroups) — a request as it
 *  runs with both switched on. (Its first version, `few`, showed the look-up tools alone to measure the idea: a
 *  round took 0.67 s against 1.41 s with every tool, which is why the fitted list was built.) */
export type SpeedTestWay = OperatorRoute | "fit";
export const SPEED_TEST_WAYS: readonly SpeedTestWay[] = ["all", "short", "fit"];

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

// ── the tool test ─────────────────────────────────────────────────────────────
// Speed is not the only thing a shorter tool list could change: the model has to pick the RIGHT tool from it. Every
// tool's card carries the sentences a person says to get it (lib/assistant/tools `samples`). The tool test asks the
// model each of them once with every tool shown and once with the fitted list — its first step only, so nothing is
// looked up and nothing changed — and counts how often it picked the card's tool each way.

export interface ToolTestRow {
  say: string;
  /** the tool whose card the sentence is from */
  expect: string;
  way: OperatorTools;
  /** the tools the model called on its first step (after more_tools, when it asked for more: the step after) */
  got: string[];
  /** the model asked for more tools first */
  more: boolean;
  /** how many tools it was shown to begin with */
  shown: number;
  right: boolean;
  /** the request failed (the row counts as not right) */
  note: string | null;
}

export interface ToolTestSummary {
  n: number;
  right: number;
  /** how often it asked for more tools first */
  more: number;
  /** the tools it was shown at the start, typical */
  shown: number | null;
}

export function summarizeToolTest(rows: readonly ToolTestRow[], way: OperatorTools): ToolTestSummary {
  const mine = rows.filter((r) => r.way === way);
  return { n: mine.length, right: mine.filter((r) => r.right).length, more: mine.filter((r) => r.more).length, shown: median(mine.map((r) => r.shown)) };
}

export interface ToolTestDiff {
  say: string;
  expect: string;
  all: string[];
  fit: string[];
  /** fit asked for more tools first */
  more: boolean;
  /** which way got it right: the list of these is what the fitted list changed */
  rightWith: "all" | "fit" | "neither";
}

/** The sentences on which the two ways did not both pick the card's tool — first the ones only every-tool got right
 *  (what the fitted list would cost), then the ones only the fitted list got right, then the ones neither did. */
export function toolTestDiffs(rows: readonly ToolTestRow[]): ToolTestDiff[] {
  const by = new Map<string, { all?: ToolTestRow; fit?: ToolTestRow }>();
  for (const r of rows) {
    const key = `${r.expect}\n${r.say}`;
    by.set(key, { ...(by.get(key) ?? {}), [r.way]: r });
  }
  const out: ToolTestDiff[] = [];
  for (const { all, fit } of by.values()) {
    if (!all || !fit || (all.right && fit.right)) continue;
    out.push({ say: all.say, expect: all.expect, all: all.got, fit: fit.got, more: fit.more, rightWith: all.right ? "all" : fit.right ? "fit" : "neither" });
  }
  const order = { all: 0, fit: 1, neither: 2 } as const;
  return out.sort((a, b) => order[a.rightWith] - order[b.rightWith] || (a.expect < b.expect ? -1 : a.expect > b.expect ? 1 : 0));
}

/** A request's first step is the same both ways when the same tools were called (whatever their order). */
const sameStep = (a: readonly string[], b: readonly string[]) => [...new Set(a)].sort().join(",") === [...new Set(b)].sort().join(",");

export interface ToolTestAgreement {
  /** the sentences asked both ways */
  n: number;
  /** …on which the model's first step was the same */
  same: number;
  /** …and the ones on which it was not, with what each way did */
  differ: ToolTestDiff[];
}

/**
 * What the tool test is for (2026-12-03, after its first run on production): does a shorter tool list change what
 * the model does FIRST? "Picked the card's tool at once" undercounts both ways alike — for most requests that name
 * a client or a project the right first step is to find that record — so the two ways are compared with each other.
 */
export function toolTestAgreement(rows: readonly ToolTestRow[]): ToolTestAgreement {
  const by = new Map<string, { all?: ToolTestRow; fit?: ToolTestRow }>();
  for (const r of rows) {
    const key = `${r.expect}\n${r.say}`;
    by.set(key, { ...(by.get(key) ?? {}), [r.way]: r });
  }
  let n = 0;
  let same = 0;
  const differ: ToolTestDiff[] = [];
  for (const { all, fit } of by.values()) {
    if (!all || !fit) continue;
    n++;
    if (sameStep(all.got, fit.got)) same++;
    else differ.push({ say: all.say, expect: all.expect, all: all.got, fit: fit.got, more: fit.more, rightWith: all.right && !fit.right ? "all" : fit.right && !all.right ? "fit" : "neither" });
  }
  const order = { all: 0, neither: 1, fit: 2 } as const;
  return { n, same, differ: differ.sort((a, b) => order[a.rightWith] - order[b.rightWith] || (a.expect < b.expect ? -1 : a.expect > b.expect ? 1 : 0)) };
}
