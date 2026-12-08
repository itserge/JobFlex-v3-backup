// BUSINESS ADVISOR · THE LOCK (owner, 2026-11-23: the prompt "JobFlex AI Business Advisor", its admin-only release
// override; stage 2 of the staged plan). Pure: no database, no clock — the page, the admin page, the server actions
// and the checks read one set of rules.
//
// The Advisor is built in the open code but shown to nobody: a switch that is OFF until someone turns it on, and a
// list of testers that is empty until someone is put on it. A tester is ONE PERSON IN ONE COMPANY — the pair — so a
// tester who steps into another company (a platform admin can) does not carry the Advisor there, and no customer's
// records are ever read by it during the test. Being a platform admin does not open it: production has several, and
// the owner's word was "only me". Only the founder decides when it is released.
//
//   · allowed            — the one rule: the switch is on AND this person-in-this-company is on the list.
//   · cleanTesters / cleanLog — what is kept, read back tolerantly (anything odd is dropped: the lock fails closed).
//   · withTester / withoutTester / pushLog — the changes, checked.

export const ADVISOR_HREF = "/dashboard/advisor";
export const ADVISOR_ADMIN_HREF = "/admin/advisor";
export const ADVISOR_LABEL = "Business Advisor";
/** The words every Advisor screen carries until the founder releases it (the prompt's own). */
export const INTERNAL_TEST = "Internal test · Not released";

export type AdvisorTester = { userId: string; organizationId: string; addedBy: string | null; addedAt: string };
export type AdvisorLogRow = { at: string; by: string | null; what: string };
export type AdvisorGate = { on: boolean; testers: AdvisorTester[] };

export const TESTERS_MAX = 20;
export const LOG_MAX = 100;

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const isId = (v: unknown): v is string => typeof v === "string" && ID.test(v);
const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const iso = (v: unknown): string => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : new Date(0).toISOString());

/** The switch as it is stored: "1" is on; anything else — nothing, "0", rubbish — is off. */
export const switchOn = (cursor: string | null | undefined): boolean => cursor === "1";

export function cleanTesters(raw: unknown): AdvisorTester[] {
  if (!Array.isArray(raw)) return [];
  const out: AdvisorTester[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const t = r as Record<string, unknown>;
    if (!isId(t.userId) || !isId(t.organizationId)) continue;
    const key = `${t.userId}:${t.organizationId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ userId: t.userId, organizationId: t.organizationId, addedBy: text(t.addedBy, 120), addedAt: iso(t.addedAt) });
    if (out.length >= TESTERS_MAX) break;
  }
  return out;
}

export function cleanLog(raw: unknown): AdvisorLogRow[] {
  if (!Array.isArray(raw)) return [];
  const out: AdvisorLogRow[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const x = r as Record<string, unknown>;
    const what = text(x.what, 300);
    if (!what) continue;
    out.push({ at: iso(x.at), by: text(x.by, 120), what });
    if (out.length >= LOG_MAX) break;
  }
  return out;
}

/** THE RULE. On, and this person in this company is on the list. Nothing else opens the Advisor. */
export function allowed(gate: AdvisorGate, userId: string | null | undefined, organizationId: string | null | undefined): boolean {
  if (!gate.on || !userId || !organizationId) return false;
  return gate.testers.some((t) => t.userId === userId && t.organizationId === organizationId);
}

export type TestersChange = { ok: true; testers: AdvisorTester[] } | { ok: false; error: string };

export function withTester(testers: AdvisorTester[], add: { userId: string; organizationId: string }, by: string | null, now: string): TestersChange {
  if (!isId(add.userId) || !isId(add.organizationId)) return { ok: false, error: "That account could not be read." };
  if (testers.some((t) => t.userId === add.userId && t.organizationId === add.organizationId)) return { ok: false, error: "That account is already a tester in that company." };
  if (testers.length >= TESTERS_MAX) return { ok: false, error: `The test has room for ${TESTERS_MAX} testers. Remove one first.` };
  return { ok: true, testers: [...testers, { userId: add.userId, organizationId: add.organizationId, addedBy: by, addedAt: now }] };
}

export function withoutTester(testers: AdvisorTester[], userId: string, organizationId: string): TestersChange {
  const next = testers.filter((t) => !(t.userId === userId && t.organizationId === organizationId));
  if (next.length === testers.length) return { ok: false, error: "That account is not on the list." };
  return { ok: true, testers: next };
}

/** Newest first, capped. */
export const pushLog = (log: AdvisorLogRow[], row: AdvisorLogRow): AdvisorLogRow[] => [row, ...log].slice(0, LOG_MAX);

// ── where the build stands, said on the page and in Admin ────────────────────

export const ADVISOR_STAGE = { now: 21, of: 25, name: "Spanish understood, answers in English — and electrical trade notes" } as const;

export const ADVISOR_TODAY: readonly string[] = [
  "Only the testers named in Admin see the Advisor, and one switch there turns it off at once.",
  "You pick what you want help with first; it shows what JobFlex already holds about your company, and your numbers.",
  "You tell it about your business in your own words, by talking or typing. It shows what it understood, and you save what is right.",
  "It gives a first advice: up to three things, the most important first, each with why, the steps for this week, another way, and what would change it.",
  "Under each piece of advice it shows what it stands on: what you told it, what JobFlex recorded, what it calculated, and what it does not know.",
  "It fits its advice to your trade. For roofing, gutters, remodeling, HVAC, decks, fences, lawn care and landscaping, painting, concrete, plumbing and electrical it carries trade notes — what to look at in that kind of work — and shows the one it used under the advice as a “Trade note”. A note is never a fact about your company.",
  "It understands Spanish as well as English — typed, or spoken into the microphone — and keeps what you said in your own words; its advice, answers and reports are written in English. A trade said in Spanish (techos, plomería, electricidad…) finds its trade notes, and a question asked in Spanish finds its kind.",
  "You can ask it your own question, by typing or talking. It goes deep on six: work but no cash, hiring another crew, spending more on advertising, jobs that cost more than their price, what you really keep, and whether you are ready to grow.",
  "On the Growth tab, a “Ready to grow?” card says ready, ready once one thing is fixed, not yet, or that it cannot tell yet — worked out by plain code from your answers, with no score — and what would break first if the work doubled.",
  "Also on the Growth tab: you set a target — how much a month, and whether it counts work sold, completed, invoiced or collected — and plain code works out what it takes from your own figures and JobFlex's records: more jobs a month, crews' worth of work, more proposals at your own win rate, each as a range with how it was worked out. Three paces reach the same target in 12, 6 or 3 months, and Ready to grow decides which one is advised. It never starts from a figure that counts something else.",
  "Pick a pace and the Growth tab lays out your 30, 60 and 90-day roadmap: what to fix first, each growth step as a share of your target, a check on cash and the money on each job before every next step, and the target — each with who, by when, what to look at, how sure it is and where in JobFlex to do it — plus the risks and what to do about each. While Ready to grow says not yet, the 90 days are the fix, not growth.",
  "On My business you can bring in a past job list, estimates or a money spreadsheet (CSV or Excel). Rules read each column; for a column they cannot name (a short or Spanish header, say), an AI suggests what it is from its name and a few of its sums or values — never names or addresses. You set what each one is — a date, sold, work completed, invoiced, collected or a cost — and it shows the months and everything it left out (rows without a date, a total row, the same row twice, cancelled work, open estimates) before you keep anything. Only the monthly sums are kept: the file is thrown away, with no customer name or row.",
  "The monthly sums you keep from a past file show on the health report — the same months a year apart and your busiest and quietest months, worked out inside the file only and marked “from your file” — and the report's reading may use them, but never as how the business is now. On the Growth tab you can press “Start from my file instead” to start your target from the file's average month, and the file's quietest months show among the roadmap's risks.",
  "A profit figure you give it stays yours: it explains what such a figure can and cannot mean and asks what it leaves out. It never confirms one, and never states one of its own.",
  "It answers with your choices — one of them always a choice you can undo — what it would do first, and a rule for deciding. Its first step is never the big move itself.",
  "It asks one question at a time, with answers to tap. “I’m not sure” is always an answer.",
  "When you come back you land on Today: your focus, your priorities, the one next thing to do and a big Talk button — no setup again. Today, Talk, My business and My plan are tabs.",
  "On other JobFlex pages a small black “Advisor” button stands in the bottom-right corner, above Help and the AI Operator’s button. It opens Talk / Type / Open full Advisor — the same conversation as this page — and it can be hidden for today.",
  "On a job or a proposal, the button offers to read it: tick “Ask about this job” and it reads that one record from JobFlex — its status, dates and money, never the client’s name or address. If it cannot read it, it says so instead of guessing.",
  "You mark a priority done (or undo it) on Today, and see what changed since your advice: what you told it since, and JobFlex’s own counts — compared by plain code. A new advice starts a new plan; the old one is kept.",
  "Under it on Today, a weekly review: what changed since last time, up to three things that need a decision, money at risk and money waiting, your goal, what happened to the advice you were given, what can wait, and what it learned — worked out by plain code, no AI. You mark each piece of advice Doing, Done, Put off or Not for me, or Do this first; where JobFlex's records can check it (late money, how fast new leads hear back, costs recorded on jobs), it says whether they show it. “Done with this week” keeps the week, and next week is set beside it.",
  "Where the AI Operator can look it up, a piece of advice in the weekly review has a “Hand to AI Operator” button: it opens the Operator with a question in its box — who owes you money, which proposals aren't signed, who is waiting for an answer, or which lead source is best. Nothing is sent until you send it, and anything the Operator would then do it reads back and asks your Yes first. The review notes when you handed it over; your own mark stays as it was.",
  "Once you pick a pace on the Growth tab, each step of your roadmap is followed too: you mark it like a piece of advice, and JobFlex's records check the growth steps (jobs started in JobFlex in the step's 30 days, against the 30 days before the plan) and the target (that month's sold, invoiced or collected). A step behind, or a check that did not pass, says hold the next step — with the slower pace offered — and the plan's dates never move on their own. The weekly review shows the steps due this week and those past due.",
  "A Health report tab sorts every fact into eight areas of the business — sales, profit, cash, operations, team, jobs and changes, marketing, and what the business leans on — as what JobFlex recorded, what you told it and what is not known. It says in words what each area stands on, lets you answer a missing thing with a tap, and sets the last 90 days beside the 90 days before where the records carry a comparison. Plain code builds it; it gives no score.",
  "On that tab, “Write my health report” has the Advisor read those facts: where the business stands, what is working and what is a risk in each area, how soon each matters, the top three things to do, what it costs to leave them, and a plan for 7, 30 and 90 days — with the facts each part stands on shown under it. Code checks every line against your facts; money that is late comes first, and cash comes first when cash is your worry. Each report is kept with its date, and a new one is set beside the one before: what changed in the facts, where each area moved among the top three, and how soon each matters now.",
  "It uses no number that is not in your facts, names no source it has not checked, and gives no profit figure or score.",
  "In Admin → Business Advisor, “Price & trial” sets what the screen before the Advisor shows a new customer — the monthly price, the free days, what is included and how to cancel — and “Preview as a new customer” shows that screen to platform admins: what the Advisor does, the price and its terms, a box to agree, and “Get started”. In this test, Get started only records the consent with the exact price and terms shown: no card is asked for, nothing is charged or billed, and nothing is turned on.",
  "For a pilot with real contractors, Admin → Business Advisor adds a contractor by their JobFlex email: it shows the person and each company they own or manage, and one press adds them there — nobody else gets the Advisor. Before a first use, each person reads the pilot terms (it is a test, what is kept, that an AI reads what they tell it, how to leave) and ticks to agree; “Leave the pilot” at the foot of the page takes them off the list in one press. Each company also has its own daily AI limit, inside the overall one.",
  "Under each advice, health report and weekly review: “Was this useful?” — 👍 or 👎 and one line if you like. Admin → Business Advisor → Pilot shows each tester's numbers: when they accepted the terms, minutes to a first advice, details told and corrected, how often they used it, their ratings and notes, and their company's AI cost.",
  "An AI reads only what you tell it and the facts listed on the page, inside a daily spending limit set in Admin.",
  "Where a point of the advice is supported by a source approved in Admin’s evidence library, the advice shows that source: its exact quotation, its link and its limits.",
  "In Admin there is a test round — every blocking test of your prompt, step by step, with Passed / Failed and the QA report — a test bench of thirty made-up contractors (first advices and the questions above) and seven health-report cases, and the evidence library, where each source is checked against its page and approved by a person.",
];

export const ADVISOR_NOT_YET: readonly string[] = [
  "Most advice still shows no outside source: the library is small, and where nothing in it fits a point, the advice says it is a reasoned view.",
  "A file's figures are never set against JobFlex's as one record, and the costs in a file are kept but not compared. A plain “Total” or “Amount” column is always yours to set: neither the rules nor the AI say what it counts. PDFs are not read.",
  "A health report attaches no outside source yet.",
  "The trade notes for lawn care and landscaping, painting, concrete, plumbing and electrical are first drafts, and other trades (flooring, siding and windows, drywall and more) have none yet: their advice is written without them.",
  "“Ready to grow?” reads only your answers, not your JobFlex records yet. The Growth tab cannot say what extra work ties up in cash: JobFlex does not hold what a job costs before it is paid. A question outside the six gets a general answer, by the same rules.",
  "It sends no reminders and no weekly email: the weekly review waits on Today for you to come back. Most advice cannot be checked against JobFlex's records — it rests on your word — and work kept outside JobFlex is not counted in a growth step.",
  "The Advisor never acts itself: it hands a question to the AI Operator only, and only for advice one of the Operator's look-ups fits — not, for example, advice about recording your costs. On a phone the Operator opens on its own page without the question filled in: the question is shown beside the button to ask it yourself.",
  "No profit figure: without the cost of every job and your overhead it would be a guess.",
  "It does not talk back, and it writes in English only for now — Spanish is understood, not written. The floating button reads only a job or a proposal; on any other page it answers general questions and says so. JobFlex has no invoice page of its own yet for it to read.",
  "Nobody is added to the pilot until you add them. The pilot numbers count what the Advisor itself keeps; they do not yet show where in a screen someone got stuck.",
  "No price, no billing, no emails to anyone: no customer sees the price screen, and a consent there turns nothing on. How the Advisor is sold — a tool in the new plans, or an add-on on every plan — is decided at launch. Those stay off until you release it.",
];

/** The blocking admin-only tests of the prompt, in words a person can follow by hand. */
export const ADVISOR_CHECKLIST: readonly { id: string; what: string; how: string }[] = [
  { id: "ADMIN-01", what: "An approved tester sees and opens the Advisor.", how: "Switch on, your account on the list: “Business Advisor” is in the menu and the page opens." },
  { id: "ADMIN-02", what: "Nobody else sees it, and the typed address is refused.", how: "Sign in as any other account and open /dashboard/advisor: “not found”, and no menu row." },
  { id: "ADMIN-03", what: "Testing cannot charge, notify or change anyone’s records.", how: "Nothing in this stage bills, sends or writes to a customer record; the checks hold that for every stage." },
  { id: "ADMIN-04", what: "Changing company, role or session does not get around the lock.", how: "Step into another company as the same person: the Advisor is not there." },
  { id: "ADMIN-05", what: "Turning the switch off removes access at once; AI Operator keeps working.", how: "Turn it off here, reload the dashboard: the row and the page are gone, the Operator is as before." },
  { id: "ADMIN-06", what: "No public release without your later, explicit approval.", how: "The switch is off after every deploy and for every new sign-up until you turn it on." },
];
