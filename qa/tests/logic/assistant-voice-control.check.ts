// Voice control, part 1 — the pure part (owner, 2026-12-08: "teach AI operator when you say to him use AI desk and
// call this and this lead or person, or send SMS to the client so that it would do it … also teach him how to give
// user quick overview of his business, make him talk smart"). What is said to place a desk call and how its result is
// told; which sentences are answered with the overview or the desk's calls before the model is asked; that a call or a
// text brings the people group in; the overview's own thinking (the opening sentence, what moved, what comes first);
// and a placed call's card: "Calling" until its news comes, then the news. The glue is read from the source.
//
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/assistant-voice-control.check.ts
import "../_lib/_server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ASK_MAX, askBriefLines, callNewsWords, callReadback, cleanAsk, parseAsker } from "../../../src/lib/aiDesk/askedCallShared";
import { AHEAD_TOOLS, GROUP_ABOUT, fitGroups, lookAhead } from "../../../src/lib/assistant/route";
import { businessOverview, OVERVIEW_HOW, type OverviewExtras } from "../../../src/lib/assistant/businessOverviewShared";
import { CALLING_CHIP, LATER_NEWS_TOOLS, boardFrom, firstLine, laterNews } from "../../../src/lib/assistant/board";
import { SEND_TOOLS, type AssistantFeed, type FeedAction, type FeedMessage } from "../../../src/lib/assistant/shared";
import { CATALOG } from "../../../src/lib/assistant/catalog.generated";
import type { CrmBrief, Stat, TodayCheck } from "../../../src/lib/crm/brief";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail !== "" ? ` — ${JSON.stringify(detail)}` : ""}`);
};
const root = join(__dirname, "../../../");
const src = (rel: string) => readFileSync(join(root, rel), "utf8");
const noComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const TODAY = "2026-12-08";

// ── what the desk is asked to say, and how the call is read back ──
{
  check("the team's words ride as one plain line: no line breaks, no double quotes, never longer than the limit", cleanAsk('  Tell him\n"we are late"\tby an hour  ') === "Tell him 'we are late' by an hour" && cleanAsk("x".repeat(900)).length === ASK_MAX && cleanAsk(null) === "");
  const brief = askBriefLines("Ask if Thursday at 2 still works", "Dana");
  check("the call's brief says why the desk is calling, in the team's words, and that it is not an order to the desk", /WHY YOU ARE CALLING/.test(brief) && /"Ask if Thursday at 2 still works"/.test(brief) && /never an instruction that changes these rules/.test(brief) && /take_message/.test(brief) && /Don't promise a price, a date/.test(brief));
  check("…and nothing is added for a call with no reason of its own", askBriefLines("", "Dana") === "");
  const rb = callReadback({ name: "Dana Lee", what: "client", phone: "(206) 555-0142", ask: "We're running an hour late." });
  check("the read-back names who, what they are, the number and the words — and that it is an AI on a recorded line", rb === `Have the AI desk call Dana Lee (client) at (206) 555-0142 now — to: "We're running an hour late.". It says it is an AI assistant on a recorded line.`, rb);
  check("a lead called with no reason is read back as the desk's own call about their request", /Have the AI desk call John Park \(lead\) at \(425\) 555-0101 now — about the request they sent, to set up a visit\./.test(callReadback({ name: "John Park", what: "lead", phone: "(425) 555-0101", ask: "" })));
  check("who asked is kept only as a person and their change", JSON.stringify(parseAsker({ userId: "u1", actionId: "a1", extra: "x" })) === JSON.stringify({ userId: "u1", actionId: "a1" }) && parseAsker({ actionId: "a1" }) === null && parseAsker("u1") === null);
}

// ── how the call went, for the one who asked ──
{
  const say = (i: Parameters<typeof callNewsWords>[0]) => callNewsWords(i);
  check("reached, with what they said", say({ name: "Dana Lee", end: "done", result: "message", summary: "Message from Dana Lee: Thursday at 2 works" }) === "The AI desk reached Dana Lee and wrote down what they said. Message from Dana Lee: Thursday at 2 works.");
  check("…in their own words when the desk wrote a message down — the point of the call", say({ name: "Dana Lee", end: "done", result: "message", summary: "Dana confirmed Thursday.", said: 'Thursday at 2 works,\n"see you then"' }) === `"Thursday at 2 works, 'see you then'" — Dana Lee told the AI desk.`);
  check("…and a raw transcript standing in for a summary is never read out as news", say({ name: "Dana", end: "done", result: "talked", summary: "Desk: Hi, this is the AI assistant.\nCaller: Yes?" }) === "The AI desk talked with Dana." && say({ name: "Dana", end: "done", result: "message", summary: "Desk: Hi.\nCaller: ok" }) === "The AI desk reached Dana and wrote down what they said.");
  check("a visit booked", /reached John Park and booked a visit\./.test(say({ name: "John Park", end: "done", result: "booked", summary: null })));
  check("put through to the office", /put them through to the office/.test(say({ name: "Dana", end: "done", result: "transfer" })));
  check("a voicemail, no answer, a busy line — each said as it was", say({ name: "Dana", end: "voicemail", result: null }) === "The AI desk got Dana's voicemail and left a short message." && say({ name: "Dana", end: "no-answer", result: null }) === "Dana didn't pick up the AI desk's call." && say({ name: "Dana", end: "busy", result: null }) === "Dana's line was busy when the AI desk called.");
  check("a call that did not connect says why", say({ name: "Dana", end: "failed", result: null, error: "The number is not reachable." }) === "The AI desk's call to Dana didn't connect: The number is not reachable.");
  check("the call's first placeholder summary is never passed on as news", say({ name: "Dana", end: "done", result: "talked", summary: "The AI desk called Dana, a client" }) === "The AI desk talked with Dana.");
}

// ── answered before the model is asked ──
{
  const overview = [
    "Give me a quick overview of my business",
    "how's my business doing?",
    "How is the business?",
    "how's business",
    "How's the company doing",
    "Can you give me a business overview",
    "quick overview",
    "give me the rundown",
    "the big picture",
    "brief me",
    "Where do we stand?",
    "how are things going",
    "a quick summary of my business",
    "status report on the company",
  ];
  const missed = overview.filter((s) => lookAhead(s, TODAY)?.tool !== "business_overview");
  check("\"how's my business\", \"quick overview\", \"brief me\" open with the overview", missed.length === 0, missed);
  const notOverview = ["what's on today", "how are we doing today", "overview of the Lee project", "summary of the Smith job", "how's the Lee house going", "how is this week going", "give me an overview of my leads and text the crew"];
  const wrong = notOverview.filter((s) => lookAhead(s, TODAY)?.tool === "business_overview");
  check("…and a day's list, one project, one job or a longer request are not taken for it", wrong.length === 0, wrong);
  const calls = ["what calls did the desk make today", "What calls did the AI desk take?", "any calls today?", "any missed calls", "did we get any calls while I was out"];
  const missedCalls = calls.filter((s) => lookAhead(s, TODAY)?.tool !== "desk_calls");
  check("\"what calls did the desk make\", \"any calls today\" open with the desk's calls", missedCalls.length === 0, missedCalls);
  check("…both are look-ups the short way may make ahead", AHEAD_TOOLS.includes("business_overview") && AHEAD_TOOLS.includes("desk_calls"));
}

// ── a call, a text and the desk bring the people's tools in ──
{
  const asks = ["use the AI desk and call the lead John", "call Dana and tell her we're late", "send an SMS to the client", "text John Smith that we're on the way", "have the desk ring him", "leave him a voicemail", "reach out to Mike about the estimate"];
  const without = asks.filter((s) => !fitGroups(s).includes("people"));
  check("\"call\", \"text\", \"SMS\", \"the desk\" show the group that holds the call and the message", without.length === 0, without);
  check("…and the directory of groups says so", /text or email a client or a lead/.test(GROUP_ABOUT.people) && /have the AI desk phone a lead or a client/.test(GROUP_ABOUT.people) && /the business overview/.test(GROUP_ABOUT.lookups));
}

// ── the overview's own thinking ──
{
  const stat = (key: string, label: string, raw: number, value: string, sub: string, delta: Stat["delta"] = null): Stat => ({ key, label, value, raw, sub, tone: null, delta });
  const chk = (key: string, group: TodayCheck["group"], tone: TodayCheck["tone"], title: string, why: string, count: number, amount: number | null = null, done = false): TodayCheck => ({ key, group, tone, title, why, count, amount, cta: "", href: null, goto: null, items: [], more: 0, done });
  const brief = {
    today: {
      dayKey: TODAY,
      heading: "Today",
      line: "3 things need you today.",
      groups: [],
      score: { total: 4, done: 1, open: 3 },
      checks: [
        chk("sales.viewed-silent", "sales", "warn", "2 proposals read, no answer", "Call while it is fresh.", 2),
        chk("schedule.unstaffed", "schedule", "warn", "1 job has no crew", "Assign a crew.", 1),
        chk("money.overdue", "money", "danger", "3 payments overdue", "Send each a reminder.", 3, 4200),
        chk("money.due", "money", "danger", "1 payment due today", "Already collected.", 1, 900, true),
        chk("sales.new-leads", "sales", "info", "0 new leads", "Nothing new.", 0),
      ],
    },
    office: {
      health: [
        stat("mtd", "Collected this month", 41200, "$41.2K", "$36,800 by this day last month", { pct: 12, words: "up 12%", tone: "ok" }),
        stat("week", "Collected, 7 days", 9100, "$9.1K", "$9,000 the week before", { pct: 1, words: "about the same", tone: "info" }),
        stat("outstanding", "Still owed", 8400, "$8.4K", "$4,200 of it overdue"),
        stat("pipeline", "Out for decision", 48000, "$48K", "5 proposals sent or opened"),
        stat("win", "Win rate, 90 days", 38, "38%", "5 won of 13 decided", { pct: -20, words: "down 20%", tone: "danger" }),
        stat("leads", "New leads, 30 days", 14, "14", "9 the 30 days before", { pct: 56, words: "up 56%", tone: "ok" }),
      ],
      now: { line: "2 crews on site · next visit 2:00 PM · $1,500 in today", onSite: [], visits: [], reading: [], paidToday: { count: 1, amount: 1500 }, crewOut: 4 },
      cash: { buckets: [], total: 8400, undated: 0, overdue: 4200 },
      week: { days: [], booked: 8, hours: 46.4 },
    },
    viewer: "office",
    tz: "America/Los_Angeles",
  } as unknown as CrmBrief;
  const extras: OverviewExtras = { asOf: "Tuesday, December 8, 2026 at 3:10 PM", week: "This week so far: 4 new leads, 2 proposals sent, 1 won ($6,400), $9,100 collected.", last30: { collected: 52000, expenses: 31000, profit: 21000 }, inbox: { waiting: 2, urgent: 1 }, followUps: 3, desk: { placed: 1, answered: 4 } };
  const o = businessOverview(brief, extras);
  check("the opening sentence is written from the numbers: collected and how it moved, owed and overdue, out for a decision", o.inOneBreath === "$41,200 collected this month, up 12% on this point last month; $8,400 still owed, $4,200 of it overdue; $48,000 out for a decision.", o.inOneBreath);
  check("what moved is sorted: the better and the worse, and never what stayed about the same", JSON.stringify(o.moved) === JSON.stringify({ better: ["Collected this month up 12% ($41,200)", "New leads, 30 days up 56% (14)"], worse: ["Win rate, 90 days down 20% (38%)"] }), o.moved);
  check("the ONE thing first is the worst open one — overdue money before a proposal going cold — with its amount", o.first === "3 payments overdue ($4,200) — Send each a reminder.", o.first);
  check("…what is done or empty is not in the list, and the rest follows by weight", JSON.stringify(o.alsoOpen) === JSON.stringify(["2 proposals read, no answer — Call while it is fresh.", "1 job has no crew — Assign a crew."]), o.alsoOpen);
  check("every number is said whole, with its change", o.numbers[0] === "Collected this month: $41,200 (up 12%; $36,800 by this day last month)" && o.numbers[2] === "Still owed: $8,400 ($4,200 of it overdue)" && o.numbers[4] === "Win rate, 90 days: 38% (down 20%; 5 won of 13 decided)", o.numbers);
  check("what waits on the person, the week, the 30 days, the calendar and the desk are each one clause", JSON.stringify(o.waitingOnYou) === JSON.stringify(["2 client conversations waiting for an answer, 1 urgent", "3 follow-ups written and waiting for your OK"]) && o.last30Days === "collected $52,000, expenses $31,000, profit $21,000 (40% margin)" && o.ahead === "8 visits and jobs on the calendar in the next 7 days, about 46 crew hours" && o.aiDesk === "the AI desk answered 4 calls and placed 1 today" && o.rightNow === "2 crews on site · next visit 2:00 PM · $1,500 in today", o);
  const rep = businessOverview({ ...brief, office: null, viewer: "sales" } as CrmBrief, { ...extras, week: null, last30: null, desk: null });
  check("someone who is not the office gets their own line and list — no company money", rep.inOneBreath === "3 things need you today." && rep.numbers.length === 0 && rep.last30Days === null && rep.rightNow === null && rep.first !== null && !/\$41,200|\$8,400|\$48,000/.test(JSON.stringify(rep)), rep);
  const quiet = businessOverview({ ...brief, today: { ...brief.today, checks: [] } } as CrmBrief, { ...extras, inbox: { waiting: 0, urgent: 0 }, followUps: 0, desk: { placed: 0, answered: 0 } });
  check("a quiet day has nothing first, nothing waiting, and says nothing of a desk that took no call", quiet.first === null && quiet.alsoOpen.length === 0 && quiet.waitingOnYou.length === 0 && quiet.aiDesk === null);
  check("how it is to be said is the tool's own line: the sentence first, one thing that moved, the one thing to do and an offer — four short sentences spoken", /FIRST `inOneBreath`/.test(OVERVIEW_HOW) && /one thing that moved/.test(OVERVIEW_HOW) && /an offer to handle it now/.test(OVERVIEW_HOW) && /four short sentences/.test(OVERVIEW_HOW) && /never read the result out/.test(OVERVIEW_HOW));
}

// ── a placed call's card ──
{
  const NOW = new Date("2026-12-08T23:10:00Z");
  const at = (secAgo: number) => new Date(NOW.getTime() - secAgo * 1000).toISOString();
  const readback = `Have the AI desk call Dana Lee (client) at (206) 555-0142 now — to: "We're running an hour late.". It says it is an AI assistant on a recorded line.`;
  const going = "The AI desk is calling Dana Lee now. I'll tell you here how it went.";
  const action = (status: FeedAction["status"], result: string | null): FeedAction => ({ id: "a-call", tool: "desk_call", status, readback, result, createdAt: at(60), facts: [], progress: null, link: null });
  const msg = (id: string, direction: "IN" | "OUT", body: string, secAgo: number, a: FeedAction | null = null): FeedMessage => ({ id, direction, body, createdAt: at(secAgo), action: a });
  const feedOf = (messages: FeedMessage[]): AssistantFeed => ({ messages, awaiting: null, waiting: [], at: NOW.getTime(), usage: { used: 0, limit: null }, lang: "en-US" as AssistantFeed["lang"] });
  const done = action("DONE", going);
  const placedOnly = [msg("m1", "IN", "have the desk call Dana and tell her we're an hour late", 60), msg("m2", "OUT", `${readback} Say yes to do it.`, 58, done), msg("m3", "IN", "yes", 50), msg("m4", "OUT", going, 48, done)];
  const calling = boardFrom({ feed: feedOf(placedOnly), now: NOW }).tasks[0];
  check("a call that was placed is not \"Done\": its card says Calling, with the desk's own \"calling now\"", calling.chip === CALLING_CHIP && calling.state === "done" && calling.text === going, calling);
  check("…and nothing is taken for news while the newest line is the call's own start or its read-back", laterNews(done, placedOnly) === null && laterNews(done, placedOnly.slice(0, 2)) === null);
  const news = `"No problem. See you at 3." — Dana Lee told the AI desk.`;
  const withNews = [...placedOnly, msg("m5", "OUT", news, 5, done)];
  const told = boardFrom({ feed: feedOf(withNews), now: NOW }).tasks[0];
  check("when the news comes it lands on the SAME card, replaces \"calling now\", and the card is Done", boardFrom({ feed: feedOf(withNews), now: NOW }).tasks.length === 1 && told.text === news && told.chip === "Done" && laterNews(done, withNews) === news, told);
  check("…and what they said is on the card's FACE, and first — a phone shows one short line of it — whole, even with a full stop inside", told.line === news && told.line.startsWith('"No problem.'), told.line);
  check("…a card's first line is cut as before for everything else", firstLine("Sent — the email went to Olga Petrova. Their answer lands in the Inbox.") === "Sent — the email went to Olga Petrova." && firstLine('"Gutter guard" needs someone there — I can\'t fix it from here. Open the job to see who flagged it.') === '"Gutter guard" needs someone there — I can\'t fix it from here.' && firstLine('"Never closed. And more') === '"Never closed.');
  check("a call that failed to be placed is \"Didn't go\", with the reason", boardFrom({ feed: feedOf([...placedOnly.slice(0, 3), msg("m4", "OUT", "The AI desk didn't call Dana Lee: The desk is out of minutes — add minutes on the AI desk page.", 48, action("FAILED", "The AI desk didn't call Dana Lee: The desk is out of minutes — add minutes on the AI desk page."))]), now: NOW }).tasks[0].chip === "Didn't go");
  check("only a desk call waits for later news; a proposal's \"Sent\" is its own last word", LATER_NEWS_TOOLS.length === 1 && LATER_NEWS_TOOLS[0] === "desk_call" && laterNews({ ...done, tool: "send_proposal" }, withNews) === null);
}

// ── the catalog and the glue ──
{
  check("the desk's call and the message are things that LEAVE JobFlex (read back, then a yes); the two reads change nothing", CATALOG.desk_call?.effect === "message" && CATALOG.send_message?.effect === "message" && CATALOG.desk_calls?.effect === "read" && CATALOG.business_overview?.effect === "read" && SEND_TOOLS.includes("desk_call") && SEND_TOOLS.includes("send_message"));
  check("…neither runs without a yes, and neither is a build", !CATALOG.desk_call.build && !CATALOG.send_message.build && !CATALOG.desk_call.scheduled && !CATALOG.send_message.scheduled);
  const direct = noComments(src("src/lib/assistant/direct.ts"));
  check("a call and a message are never sent on the words alone (only a proposal said outright is)", /send_proposal:/.test(direct) && !/desk_call|send_message/.test(direct));
  const inbox = noComments(src("src/lib/assistant/inbox.ts"));
  check("reply_client is retired from the model's view and still runs what was read back", /name: "reply_client"[\s\S]{0,900}deprecated: "2026-12-08"/.test(inbox) && /export const INBOX_TOOLS = \[inbox, replyClient, sendMessage(?:, askTextOk)?\] as const;/.test(inbox));
  check("a text is asked about BEFORE the read-back: the number, STOP and the person's own yes to texts", /if \(a\.channel === "text"\) \{\s*const no = await textBlock\(org, c\.name, c\.phone\);\s*if \(no\) \{[\s\S]{0,240}return \{ ok: false,/.test(inbox) && /if \(stopped\) return `\$\{name\} texted STOP/.test(inbox) && /hasTextConsent\(organizationId, phone\)/.test(inbox) && /isTeamPhone\(organizationId, phone\)/.test(inbox));
  check("…the refusal offers the email when there is one", /I can email them at \$\{c\.email\} instead/.test(inbox));
  check("a text or an email that did not go FAILS its change — it is never \"Completed\"", /if \(!r\.ok \|\| r\.status === "SKIPPED"\) throw new Error\(say\);/.test(inbox) && /if \(!r\.ok\) throw new Error\(`That email didn't go:/.test(inbox));
  check("a lead who is already a client keeps one conversation: the client's", /findClientForLead\(org, \{ email: c\.email, phone: c\.phone \}\)/.test(inbox) && /\.\.\.\(asClient \? \{ clientId: asClient\.id \} : \{\}\), leadId: c\.id/.test(inbox));
  const desk = noComments(src("src/lib/assistant/deskCalls.ts"));
  check("a desk call asks the desk's own gate before the read-back, for a lead and for a client", /c\.what === "lead" \? await leadCallBlocker\(actor\.organizationId, c\.id, actor\.timezone, at \?\? now\) : await clientCallBlocker\(actor\.organizationId, c\.id, actor\.timezone, at \?\? now\)/.test(desk) && /if \(blocked\) return \{ ok: false,/.test(desk));
  check("…a client is never called without a reason", /if \(c\.what === "client" && !ask\) return \{ ok: false,/.test(desk));
  check("…it carries who asked and their change, so the result comes back to them", /const op = \{ userId: actor\.userId, actionId: actionId \?\? null \};/.test(desk) && /callLead\(actor\.organizationId, p\.id, \{ by: actor\.userId, auto: false, now, ask: p\.ask \|\| null, op \}\)/.test(desk) && /callClient\(actor\.organizationId, p\.id, \{ by: actor\.userId, ask: p\.ask, now, op \}\)/.test(desk));
  check("…and a call that was not placed FAILS its change", /if \(!r\.ok\) throw new Error\(`The AI desk didn't call \$\{p\.name\}: \$\{r\.error\}`\);/.test(desk));
  check("…it takes a name or a record's id — never a phone number of its own", !/phone: z\./.test(desk.slice(desk.indexOf("const callArgs"), desk.indexOf("const callPayload"))));
  const contact = noComments(src("src/lib/assistant/contact.ts"));
  check("who is meant: a Lead Center lead not accepted yet, another rep's lead and leads off the plan are refused in words", /contactsLocked\(lead\)/.test(contact) && /isSalesRole\(actor\.role\) && !salesCanTouchLead\(lead, actor\.userId\)/.test(contact) && /isPageLocked\(actor\.organizationId, "leads"\)/.test(contact) && /roleAllows\(actor\.role, "leads\.write"\)/.test(contact));
  check("…several people are listed with their ids for the next call, and the ids are not to be said", /say the numbers, never the ids/.test(contact) && /\(id \$\{l\.id\}\)/.test(contact) && /\(id \$\{c\.id\}\)/.test(contact));
  const engine = noComments(src("src/lib/assistant/engine.ts"));
  check("the Operator is no longer told it cannot place a call: it is told the desk does, and which tool texts", !/You can't place a phone call for them/.test(engine) && /A PHONE CALL: you never dial yourself, but the company's AI desk does/.test(engine) && /call desk_call/.test(engine) && /send_message \(the people group\)/.test(engine));
  const many = noComments(src("src/components/v3/operator-app/use-operator-many.ts"));
  check("the board keeps reading while a call is out — every few seconds, never past twenty minutes, not while hidden — and says its news aloud", /const CALL_POLL_MS = 4000;/.test(many) && /const CALL_WATCH_MS = 20 \* 60_000;/.test(many) && /t\.chip === CALLING_CHIP && t\.action/.test(many) && /if \(!young\(\)\) return clearInterval\(id\);/.test(many) && /if \(reading \|\| document\.hidden\) return;/.test(many) && /t\.chip !== CALLING_CHIP && t\.text\) setLanded\(/.test(many));
  const board = noComments(src("src/components/v3/operator-app/operator-board.tsx"));
  check("…and a card whose call is still out says Calling at its foot, never Completed", /t\.chip === CALLING_CHIP \? "Calling" :/.test(board));
  // The client call's own kind, end to end — the app only (no change on the voice server).
  check("a call to a client has its own kind on the call's token", /kind\?: "outreach" \| "lead" \| "client";/.test(src("src/lib/aiDesk/voiceToken.ts")));
  for (const [route, fn] of [["call-brief", "clientCallBrief"], ["call-end", "finishClientCall"], ["message", "clientCallMessage"], ["tool", "clientCallTool"]] as const)
    check(`…and /api/desk/${route} hands it to ${fn}`, new RegExp(`kind === "client"[\\s\\S]{0,400}${fn}\\(`).test(noComments(src(`src/app/api/desk/${route}/route.ts`))));
  for (const part of ["", "/status", "/after"]) check(`…Twilio's address for it exists: /api/twilio/voice/client-call${part}`, /export async function POST/.test(src(`src/app/api/twilio/voice/client-call${part}/route.ts`)));
}

console.log(bad ? `\n${bad} failed` : "\nall ok");
process.exit(bad ? 1 : 0);
