// BUSINESS ADVISOR · THE FOUNDER'S TEST ROUND AND THE QA REPORT (2026-11-24, stage 13 part 2 — the last of Phase 1).
// The prompt's blocking tests (ADMIN-01..06, ENTRY-01..03, FLOAT-01..08, NEW-01, VOICE-01..03, EXIST-01, HEALTH-01,
// GROW-01, RETURN-01, SEC-01, REG-01, UX-01) in steps a person can follow on production, each with what the automated
// checks already proved — said plainly, never as more than it is — and the founder's own verdict: passed, failed, or
// not tried yet. And the QA report the prompt asks for before any release (its point 9): admin access, denial to
// everyone else, no billing, no notifications, voice and text onboarding, both entry points, one conversation,
// where each figure comes from, the AI Operator untouched, a phone's screen edges, the switch off — with the known
// limits and open issues. Pure: the verdicts live in one SyncState row, `advisor:round` (./roundServer).
//
// Only the founder marks a test passed. Nothing here marks anything by itself, and the release stays his decision.

export type RoundStatus = "open" | "pass" | "fail" | "na";
export const ROUND_STATUS_WORD: Record<RoundStatus, string> = { open: "Not tried yet", pass: "Passed", fail: "Failed", na: "Not for this round" };
export type RoundGroup = "lock" | "first" | "advice" | "float" | "safety" | "later";
export const ROUND_GROUP_NAME: Record<RoundGroup, string> = {
  lock: "The lock: who can see it",
  first: "The first visit, by typing and by voice",
  advice: "Advice and answers",
  float: "The floating Advisor button",
  safety: "Nothing else changes",
  later: "Before any wider release",
};

export type RoundTest = {
  id: string;
  group: RoundGroup;
  /** What must be true, in the prompt's meaning. */
  what: string;
  /** What to do on jobflex.app, step by step. */
  steps: string[];
  /** What you should see. */
  expect: string;
  /** What the automated checks and the local walks already proved — never more than that. */
  proved: string;
  /** It needs the real AI (costs a few cents). */
  realAi: boolean;
  /** Not part of this round: why, and when it is due. */
  later?: string;
};

export const ROUND_TESTS: readonly RoundTest[] = [
  // ── the lock ──────────────────────────────────────────────────────────────
  {
    id: "ADMIN-01",
    group: "lock",
    what: "You see and use both ways into the Advisor.",
    steps: ["Admin → Business Advisor (test) → “Add this account” (signed in to the dashboard on this browser as yourself).", "Press “Turn it on for the testers”.", "Open the dashboard: “Business Advisor” is in the menu, and a black ADVISOR button stands bottom right.", "Open the page, then the button."],
    expect: "Both open. The page says INTERNAL TEST.",
    proved: "On the local stand: the menu row, the page and the button appear only for a listed tester in the listed company (gate and button walks).",
    realAi: false,
  },
  {
    id: "ADMIN-02",
    group: "lock",
    what: "Nobody else sees it; the typed address and the actions are refused on the server.",
    steps: ["In a private window, sign in as any account that is not on the testers list.", "Look for the menu row and the ADVISOR button.", "Type jobflex.app/dashboard/advisor in the address bar."],
    expect: "No row, no button, and the page says not found.",
    proved: "Every page, action and the recording route ask the same lock on the server and answer “Not found.” (gate check); the button is not drawn for anyone the lock refuses (button walk).",
    realAi: false,
  },
  {
    id: "ADMIN-03",
    group: "lock",
    what: "Testing cannot charge anyone, start a trial, send a message or change a customer's records.",
    steps: ["Before your round, note one job, one proposal and one invoice (their status and amounts).", "Do the whole round.", "Look at them again, and at Admin → Revenue and Subscribers."],
    expect: "Nothing changed; no new charge, trial, email or text.",
    proved: "Every local walk compared the company's records before and after: unchanged, and no email logged. The Advisor has no billing code and writes only its own notes.",
    realAi: false,
  },
  {
    id: "ADMIN-04",
    group: "lock",
    what: "Switching company, role or session does not get around the lock.",
    steps: ["Switch to another company you belong to (the company switcher).", "Look for the menu row and the button; type /dashboard/advisor."],
    expect: "Not there, and not found. Back in your own company, it is there again.",
    proved: "The lock is the person in that company, not the person alone (gate check); the button is keyed by company and person, so a switch starts it fresh (button check).",
    realAi: false,
  },
  {
    id: "ADMIN-05",
    group: "lock",
    what: "Turning the switch off removes access at once; the AI Operator keeps working.",
    steps: ["Admin → Business Advisor → turn the switch off.", "Reload the dashboard: no row, no button; /dashboard/advisor is not found.", "Open the AI Operator and ask it something: it works as before.", "Turn the switch back on."],
    expect: "Off is immediate; the Operator is untouched.",
    proved: "Walks: with the switch off the page is not found, the button is gone, and an open page's actions refuse with “Not found.” and ask no AI.",
    realAi: false,
  },
  {
    id: "ADMIN-06",
    group: "lock",
    what: "No public release without your explicit approval.",
    steps: ["On Admin → Business Advisor, read the testers list."],
    expect: "Only your account is on it. No price is shown anywhere.",
    proved: "The switch is off unless someone turns it on, and the list names people, never a plan or a role (gate check).",
    realAi: false,
  },
  // ── the first visit ───────────────────────────────────────────────────────
  {
    id: "NEW-01",
    group: "first",
    what: "From nothing: pick a goal, speak or type, fix what it understood, save it yourself, get an honest first advice. (ENTRY-02 is the same journey.)",
    steps: ["Pick what you want help with first.", "On Talk, type a few sentences about your business (trade, crews, jobs a month, sales, where leads come from, what worries you) and press Send.", "On “Here's what I understood”, untick one row and correct one by typing, then press Save.", "My plan → Get my first advice."],
    expect: "Only what you said is saved; each piece of advice shows what it stands on (You told me / JobFlex-recorded / Calculated / Unknown); no figure you did not give.",
    proved: "With a stand-in AI: words it did not find in your text are thrown out, a meaning is asked, nothing is saved before Save, and advice with a made-up figure is not shown. Not yet with the real AI.",
    realAi: true,
  },
  {
    id: "VOICE-01",
    group: "first",
    what: "Spoken figures become proposed values, a range stays a range, and “sales” is not guessed.",
    steps: ["On Talk, tap the microphone and say: “We have two crews and about eighty to a hundred thousand in sales a month.”", "Press Stop, read what it heard, press Send."],
    expect: "Crews 2; monthly sales $80K–$100K as a range; it asks whether “sales” means sold, completed or collected.",
    proved: "With a fake microphone and a stand-in speech model (voice walk). Not with a real microphone or the real speech model.",
    realAi: true,
  },
  {
    id: "VOICE-02",
    group: "first",
    what: "A spoken correction replaces the old value, and nothing is saved until you save.",
    steps: ["After VOICE-01, tap the microphone and say: “Three crews, not two.”", "Send, and look at the Crews row before pressing Save."],
    expect: "Crews shows 3 (was 2); the saved notes still say nothing until Save.",
    proved: "With a stand-in AI (understand walk).",
    realAi: true,
  },
  {
    id: "VOICE-03",
    group: "first",
    what: "A blocked microphone, a cancelled recording or a lost connection leaves you a way to type, and nothing doubled.",
    steps: ["Block the microphone for jobflex.app in the browser and tap the microphone: it says so, and the box is there to type.", "Allow it again; start a recording and press Cancel: nothing is sent.", "On your phone, start a recording, turn on airplane mode, press Stop: it says it could not turn it into text, and offers Try again."],
    expect: "Every time, a clear way on; nothing saved twice.",
    proved: "Walks with a fake microphone: blocked, cancelled, failed and retried recordings. Not on a real phone.",
    realAi: true,
  },
  {
    id: "ENTRY-01",
    group: "first",
    what: "Before activation, a real price and clear consent.",
    steps: [],
    expect: "",
    proved: "By design there is no price, trial or upgrade prompt in the internal test.",
    realAi: false,
    later: "Due at release (stage 19: price and activation in test mode). Nothing to try now.",
  },
  // ── advice and answers ────────────────────────────────────────────────────
  {
    id: "EXIST-01",
    group: "advice",
    what: "A company JobFlex knows uses its own records and asks only what is missing.",
    steps: ["Open My business: look at what JobFlex already holds about your company, and the dates.", "Look at Your numbers for 90 days.", "Get (or update) your advice."],
    expect: "Your real counts and totals, each with where it comes from; sold, invoiced and collected kept apart; it asks only what JobFlex does not hold.",
    proved: "Against hand-worked sums on seeded records (numbers walk). Not on your real company.",
    realAi: true,
  },
  {
    id: "HEALTH-01",
    group: "advice",
    what: "The advice tells apart what is recorded, what you said and what is unknown, with 1 to 3 concrete next steps.",
    steps: ["Read your first advice on My plan: open each card."],
    expect: "Each card: what it stands on, steps for this week, another way, what would change it. No profit figure, no score.",
    proved: "With a stand-in AI: the checks throw out any line with a figure not in the facts, a source it was not given, a profit figure or a score (snapshot check, bench).",
    realAi: true,
  },
  {
    id: "GROW-01",
    group: "advice",
    what: "Asked about growing, it looks at sales, crews, capacity and cash before more advertising or hiring.",
    steps: ["On Talk, ask “Should I double my advertising?”", "Ask “Should I hire a third crew?”", "Make sure growing is one of your goals, look at the “Ready to grow?” card, then ask “Am I ready to grow the business?”"],
    expect: "Its first step is never the hire, the bigger budget or the loan; one choice can be undone; it never says yes where the card says Not yet.",
    proved: "With a stand-in AI: the risky first step and a yes against “not yet” are thrown out and asked again (decision and readiness walks); ten question cases on the bench.",
    realAi: true,
  },
  {
    id: "RETURN-01",
    group: "advice",
    what: "Coming back, you see your goal, the next thing and your progress — no setup again. (ENTRY-03 is the same.)",
    steps: ["Mark one priority done on Today.", "Close the tab; open the Advisor again later (or the next day)."],
    expect: "It opens on Today: your focus, the next thing, “1 done”, and what changed since the advice.",
    proved: "Today walk: a returning owner lands on Today; ticks survive a reload; a new advice keeps the earlier plan.",
    realAi: false,
  },
  {
    id: "EVAL-30",
    group: "advice",
    what: "The thirty frozen cases on the test bench, run with the real AI, with nothing made up.",
    steps: ["Admin → Business Advisor → Open the test bench → “Run all 30 cases” (about $1–2 of AI).", "Look at the critical count, then open the failed cases.", "Score at least a few cases on the ten dimensions."],
    expect: "No critical failure. The prompt's bar for sign-off: a median of 4 or more on each dimension.",
    proved: "The bench itself is checked; with a stand-in AI it catches a made-up figure as critical. The real run is yours.",
    realAi: true,
  },
  // ── the floating button ───────────────────────────────────────────────────
  {
    id: "FLOAT-01",
    group: "float",
    what: "From a job, the button answers about that job — and covers no Save, Pay or menu control.",
    steps: ["Open one of your jobs.", "Press ADVISOR, tick “Ask about this job”, ask “Is this job on track for money?”"],
    expect: "The answer says “About this job — read from JobFlex” and uses its price and costs; no client name; the job page's own buttons stay free.",
    proved: "Page walk on a seeded job: its money is read inside the company and nothing about the client is sent; button walk: it stands above Help and the Operator's dial.",
    realAi: true,
  },
  {
    id: "FLOAT-02",
    group: "float",
    what: "Open full Advisor carries the same conversation, without losing the page you were on.",
    steps: ["On a page where you typed something not yet saved, press ADVISOR → Open full Advisor."],
    expect: "A new tab on Talk with the same question and answer; the old tab still has what you typed.",
    proved: "Button walk: a new tab opens on Talk with the same answer; the page under it does not move.",
    realAi: false,
  },
  {
    id: "FLOAT-03",
    group: "float",
    what: "Closing and opening again keeps your words; no microphone stays on.",
    steps: ["Type a question in the button's panel, press Close, open it again.", "Press Talk, then Close while it records."],
    expect: "Your words are back; the browser's microphone light goes off.",
    proved: "Button walk: the draft survives close and page changes; closing while recording leaves no live microphone track.",
    realAi: false,
  },
  {
    id: "FLOAT-04",
    group: "float",
    what: "The Advisor and the AI Operator do not overlap or fight over the microphone.",
    steps: ["Open the AI Operator's panel (or SmartHelp): the ADVISOR button steps aside.", "Use the Operator by voice: it works.", "Close it: the ADVISOR button is back."],
    expect: "One at a time; each works.",
    proved: "Button walk: it steps aside for both panels; the microphone is one shared, announced guard.",
    realAi: false,
  },
  {
    id: "FLOAT-05",
    group: "float",
    what: "On a phone it never covers the keyboard, a pop-up or the bottom bar.",
    steps: ["On your phone, open Jobs: ADVISOR stands above the Operator's dial and Help.", "Tap into a search box: the keyboard comes up and the button hides.", "Open any pop-up: it hides."],
    expect: "Nothing you need is covered.",
    proved: "Phone-size walks: no overlap with the corner buttons or bars, 44px targets; the keyboard rule by logic check only. Not on a real phone.",
    realAi: false,
  },
  {
    id: "FLOAT-06",
    group: "float",
    what: "Someone without access gets nothing through the button or a link.",
    steps: ["As in ADMIN-02: in a private window, as another account, look for the button."],
    expect: "No ADVISOR button on any page.",
    proved: "The button is drawn only for a tester the lock lets in; its question asks the lock again (button walk).",
    realAi: false,
  },
  {
    id: "FLOAT-07",
    group: "float",
    what: "Switching company or signing out leaves nothing of the last one, and no recording.",
    steps: ["Type in the button's panel, switch company, come back.", "Sign out while the panel is open."],
    expect: "A fresh button after a switch; gone after signing out.",
    proved: "Keyed by company and person (button check); a page change cancels a recording.",
    realAi: false,
  },
  {
    id: "FLOAT-08",
    group: "float",
    what: "Where it cannot read the record or the page, it says so instead of guessing.",
    steps: ["Open the button on Clients or Financials.", "On a job, tick it and ask; then try it on a proposal."],
    expect: "“I can't read this page yet” elsewhere; on a job or proposal, only that record's facts.",
    proved: "Page walk with a stand-in AI: a record that is not this company's is refused in words, with no AI call and nothing kept.",
    realAi: true,
  },
  // ── nothing else changes ──────────────────────────────────────────────────
  {
    id: "SEC-01",
    group: "safety",
    what: "Role and company limits hold; nothing in invoices, jobs, payroll, billing or your books changes without your own confirm.",
    steps: ["Covered by ADMIN-03 and ADMIN-04: after the round, your records are as they were.", "If you have a crew or sales seat, sign in with it: the Advisor is not there."],
    expect: "Unchanged records; no Advisor for a limited seat.",
    proved: "The Advisor writes only its own notes and its own rows; a limited seat is refused on the server (gate check).",
    realAi: false,
  },
  {
    id: "REG-01",
    group: "safety",
    what: "With the Advisor off, the AI Operator, CRM, estimating, payments and projects work as before.",
    steps: ["Turn the switch off.", "Use the AI Operator, open the CRM, start an estimate, open a project, open a payment page.", "Turn it back on."],
    expect: "All as before.",
    proved: "The Advisor touches no other feature's files except one mount line in the dashboard layout, drawn only for testers; the other features' own checks still pass.",
    realAi: false,
  },
  // ── before any wider release ──────────────────────────────────────────────
  {
    id: "UX-01",
    group: "later",
    what: "Real contractors, on a phone and a desk, can use it without help.",
    steps: [],
    expect: "",
    proved: "Not tried with anyone but the stand.",
    realAi: true,
    later: "Due before any rollout (stage 20: real contractors). Not part of your own round.",
  },
];

export const ROUND_IDS = ROUND_TESTS.map((t) => t.id);
export const roundTest = (id: unknown): RoundTest | null => ROUND_TESTS.find((t) => t.id === id) ?? null;

// ── the founder's verdicts ───────────────────────────────────────────────────

export const NOTE_MAX = 600;
export type RoundResult = { status: RoundStatus; note: string; at: string; by: string };
export type Round = { v: 1; results: Record<string, RoundResult> };
export const EMPTY_ROUND: Round = { v: 1, results: {} };

const STATUSES: readonly RoundStatus[] = ["open", "pass", "fail", "na"];
export const isRoundStatus = (v: unknown): v is RoundStatus => typeof v === "string" && (STATUSES as readonly string[]).includes(v);

/** A stored round, read back: only known tests and well-formed verdicts; anything else is "not tried yet". */
export function cleanRound(raw: unknown): Round {
  const out: Round = { v: 1, results: {} };
  if (!raw || typeof raw !== "object" || (raw as { v?: unknown }).v !== 1) return out;
  const results = (raw as { results?: unknown }).results;
  if (!results || typeof results !== "object") return out;
  for (const [id, r] of Object.entries(results as Record<string, unknown>)) {
    if (!roundTest(id) || !r || typeof r !== "object") continue;
    const x = r as Record<string, unknown>;
    if (!isRoundStatus(x.status) || typeof x.at !== "string" || Number.isNaN(Date.parse(x.at))) continue;
    out.results[id] = { status: x.status, note: typeof x.note === "string" ? x.note.slice(0, NOTE_MAX) : "", at: x.at, by: typeof x.by === "string" ? x.by.slice(0, 120) : "" };
  }
  return out;
}

/** A verdict on one test. A test due later cannot be passed in this round; it stays "not for this round". */
export function markTest(round: Round, id: string, status: RoundStatus, note: string, by: string, now: Date): Round | null {
  const t = roundTest(id);
  if (!t || !isRoundStatus(status)) return null;
  if (t.later && status !== "na") return null;
  return { v: 1, results: { ...round.results, [id]: { status, note: (note ?? "").trim().slice(0, NOTE_MAX), at: now.toISOString(), by: by.slice(0, 120) } } };
}

export const statusOf = (round: Round, id: string): RoundStatus => round.results[id]?.status ?? (roundTest(id)?.later ? "na" : "open");

export type RoundSummary = { due: number; passed: number; failed: number; open: number; ready: boolean; why: string };
/** Where the round stands. Ready only when every test due now has passed — the release itself is still a separate decision. */
export function roundSummary(round: Round): RoundSummary {
  const due = ROUND_TESTS.filter((t) => !t.later);
  const s = due.map((t) => statusOf(round, t.id));
  const passed = s.filter((x) => x === "pass").length;
  const failed = s.filter((x) => x === "fail").length;
  const open = s.filter((x) => x === "open" || x === "na").length;
  const why = failed ? `${failed} ${failed === 1 ? "test has" : "tests have"} failed: fix before Phase 2.` : open ? `${open} of ${due.length} tests not tried yet.` : `All ${due.length} tests passed. Phase 2 starts only on your word; a wider release is a separate decision.`;
  return { due: due.length, passed, failed, open, ready: !failed && !open, why };
}

// ── the QA report: the prompt's list, each with its tests ────────────────────

export type ReportItem = { id: string; what: string; tests: string[]; proved: string };
/** The prompt's point 9, item by item, with the tests that show it and what the automated checks proved. */
export const QA_REPORT: readonly ReportItem[] = [
  { id: "admin", what: "Admin access works", tests: ["ADMIN-01"], proved: "The listed tester gets the menu row, the page and the button." },
  { id: "denial", what: "Everyone else is refused, in the screens and on the server", tests: ["ADMIN-02", "ADMIN-04", "FLOAT-06"], proved: "Every page, action and route asks the lock on the server; refused is “Not found.”" },
  { id: "billing", what: "No billing", tests: ["ADMIN-03"], proved: "No price, product, trial or charge exists in the Advisor's code." },
  { id: "notify", what: "No customer notifications", tests: ["ADMIN-03", "SEC-01"], proved: "The Advisor sends nothing: no email, text or call, and the walks logged none." },
  { id: "onboarding", what: "Onboarding by voice and by typing", tests: ["NEW-01", "VOICE-01", "VOICE-02", "VOICE-03"], proved: "With stand-ins for the AI and the microphone." },
  { id: "entries", what: "Both ways in", tests: ["ADMIN-01", "FLOAT-01", "FLOAT-02"], proved: "The page and the floating button, for the same tester." },
  { id: "shared", what: "One conversation across both", tests: ["FLOAT-02"], proved: "A question from the button is the same answer on the full page." },
  { id: "provenance", what: "Where every figure comes from", tests: ["EXIST-01", "HEALTH-01"], proved: "Each fact is labelled recorded, told, calculated or unknown; money is kept apart; no profit figure." },
  { id: "operator", what: "The AI Operator untouched", tests: ["FLOAT-04", "REG-01", "ADMIN-05"], proved: "Separate switch, tables, meter and microphone guard; the Operator's own checks pass." },
  { id: "phone", what: "A phone's screen edges and controls", tests: ["FLOAT-05"], proved: "Phone-size walks: safe-area spacing, no overlap, 44px targets." },
  { id: "switch", what: "The switch off, and rolling back", tests: ["ADMIN-05"], proved: "Off is immediate; nothing of the Advisor runs when it is off." },
];

export type ReportStatus = "shown" | "failed" | "notYet";
export function reportStatus(round: Round, item: ReportItem): ReportStatus {
  const s = item.tests.map((id) => statusOf(round, id));
  if (s.includes("fail")) return "failed";
  return s.every((x) => x === "pass") ? "shown" : "notYet";
}
export const REPORT_WORD: Record<ReportStatus, string> = { shown: "Shown by your round", failed: "Failed in your round", notYet: "Not shown by your round yet" };

/** Known limits and open issues, said before anyone relies on the Advisor. */
export const KNOWN_LIMITS: readonly string[] = [
  "Nothing from stage 5 on has been tried with the real AI yet: your round is the first real run.",
  "A figure from your own question (“40%”, “$500,000”) passes the number check, so an answer could repeat or promise it; the bench's questions are there to show whether the real AI does.",
  "A “yes” against a “not yet” verdict is caught only at the start of an answer.",
  "A figure equal to one of your facts passes the number check even if it is used for something else.",
  "Speech is English only, and the Advisor does not talk back.",
  "The floating button reads only a job or a proposal; JobFlex has no invoice page of its own to read. It is on the /dashboard pages, not yet on the older classic pages or the standalone phone pages.",
  "“Ready to grow?” reads only your tapped answers, not JobFlex's records.",
  "The evidence library is small; nothing is approved until you approve it.",
  "Trade notes: roofing, gutters, remodeling, HVAC, decks and fences follow your prompt's own list; lawn care and landscaping, painting, concrete and plumbing are first drafts waiting for your read; other trades have none.",
  "Not tried on a real phone, in Safari, or with a real microphone.",
  "No price, billing or activation: by design until release (ENTRY-01, stage 19).",
  "No real contractor has used it yet (UX-01, before any rollout).",
];
