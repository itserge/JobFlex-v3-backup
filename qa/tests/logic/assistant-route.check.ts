// The AI Operator's short way to an answer (lib/assistant/route, 2026-12-02 — the owner's brief: "for simple commands
// use the shortest path … do not start multi-step AI orchestration where one function call is enough"). A request
// that is plainly one everyday look-up has it made ahead by code, and the model is asked once. The pure part: what
// is recognised, with which arguments, and — as important — what is NOT (anything longer, vaguer, in another
// language, or naming a day that leaves a choice). Then the speed test's own arithmetic, and the glue read from the
// source: where the look-up is made, what happens when the API will not take it, and that a test never changes anything.
//
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/assistant-route.check.ts
import "../_lib/_server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AHEAD_GROUPS, AHEAD_TOOLS, CORE_GROUPS, FRESH_MS, GROUPS, GROUP_ABOUT, HEAVY_GROUPS, MORE_TOOLS, freshKinds, SPEED_TEST_ASKS, SPEED_TEST_WAYS, addDays, aheadAsks, fitGroups, groupsAsked, lookAhead, moreToolsPrompt, plainAsk, routeFor, sameLookups, summarizeSpeedTest, summarizeToolTest, toolTestAgreement, toolTestDiffs, toolsFor, weekdayOf, widen, type Group, type SpeedTestRow, type ToolTestRow } from "../../../src/lib/assistant/route";
import { TOOLS, TOOL_GROUPS } from "../../../src/lib/assistant/tools";
import { parsePrefs } from "../../../src/lib/assistant/prefs";
import { stageOf } from "../../../src/lib/assistant/traceShape";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail !== "" ? ` — ${JSON.stringify(detail)}` : ""}`);
};
const src = (rel: string) => readFileSync(join(__dirname, "../../../", rel), "utf8");
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// Wednesday, December 2, 2026 on the company's calendar.
const WED = "2026-12-02";

// ── days ──
{
  check("a day moved by whole days, over a month's and a year's end", addDays(WED, 1) === "2026-12-03" && addDays("2026-12-31", 1) === "2027-01-01" && addDays("2027-03-01", -1) === "2027-02-28");
  check("the weekday of a calendar day", weekdayOf(WED) === 3 && weekdayOf("2026-12-06") === 0);
}

// ── what they said, as the patterns read it ──
{
  check("the words in front of a question are set aside, and the punctuation", plainAsk("Hey, can you tell me what's on tomorrow?") === "what's on tomorrow" && plainAsk("OK so, what needs my attention today, please?") === "what needs my attention today");
  check("a curly apostrophe is a plain one", plainAsk("What’s on tomorrow") === "what's on tomorrow");
  check("asked with its capitals kept, a name comes through as it was written", plainAsk("Hey, do we have a client named Lee Walk?", true) === "do we have a client named Lee Walk");
}

// ── recognised ──
{
  const today = (say: string) => same(lookAhead(say, WED), { tool: "today", args: {} });
  check("what needs attention: the Today list", ["What needs my attention today?", "what needs attention today?", "What needs attention?", "What should I do today?", "What's going on today?", "Who owes us money?", "who owes me money", "Any new leads?", "How are we doing today?"].every(today));
  check("the owner's own words from production, accent and all", today("Is anybody paid us today"));

  check("tomorrow is the day after today on the company's calendar", same(lookAhead("What's on tomorrow?", WED), { tool: "schedule", args: { from: "2026-12-03", to: null } }));
  check("a weekday is the next one", same(lookAhead("what's on friday", WED), { tool: "schedule", args: { from: "2026-12-04", to: null } }) && same(lookAhead("What does Monday look like?", WED), { tool: "schedule", args: { from: "2026-12-07", to: null } }));
  check("next week is its Monday to its Friday (the schedule tool's own example)", same(lookAhead("What does next week look like?", WED), { tool: "schedule", args: { from: "2026-12-07", to: "2026-12-11" } }) && same(lookAhead("what does next week look like", "2026-11-06"), { tool: "schedule", args: { from: "2026-11-09", to: "2026-11-13" } }));
  check("…and asked on a Sunday or a Monday it is still the week after", same(lookAhead("what does next week look like", "2026-12-06")?.args, { from: "2026-12-07", to: "2026-12-11" }) && same(lookAhead("what does next week look like", "2026-12-07")?.args, { from: "2026-12-14", to: "2026-12-18" }));
  check("the schedule asked for by name, today included", same(lookAhead("What's my schedule today?", WED), { tool: "schedule", args: { from: WED, to: null } }) && same(lookAhead("schedule for tomorrow", WED)?.args, { from: "2026-12-03", to: null }));

  check("money for a month", same(lookAhead("How much did we make last month?", WED), { tool: "money", args: { period: "last_month" } }) && same(lookAhead("how much have we made so far this month", WED), { tool: "money", args: { period: "this_month" } }) && same(lookAhead("how much did we collect in the last 30 days", WED)?.args, { period: "last_30_days" }));
  check("proposals out and unsigned", ["Which proposals aren't signed yet?", "which proposals are unsigned", "How many proposals are waiting?", "unsigned proposals"].every((s) => same(lookAhead(s, WED), { tool: "open_proposals", args: {} })));
  check("my reminders", same(lookAhead("What reminders do I have?", WED), { tool: "reminders", args: {} }));
  check("jobs and their money", same(lookAhead("Which jobs are losing money?", WED), { tool: "jobs_money", args: { which: "losing" } }) && same(lookAhead("How are the open jobs doing?", WED)?.args, { which: "open" }));
  check("the projects, all of them", same(lookAhead("Which projects are over budget?", WED), { tool: "projects_overview", args: { ask: "over_budget" } }) && same(lookAhead("which projects are behind", WED)?.args, { ask: "behind" }) && same(lookAhead("How are my projects doing?", WED)?.args, { ask: "all" }));
  check("who is out there", same(lookAhead("Who's working today?", WED), { tool: "who_is_on_site", args: { projectId: null, jobId: null } }) && same(lookAhead("who's on the crew?", WED), { tool: "crew", args: {} }));
  // More plain questions (after the first speed test with the real model).
  check("how the company is doing", same(lookAhead("How was last week?", WED), { tool: "company_pulse", args: { period: "last-week" } }) && same(lookAhead("how's this week going", WED)?.args, { period: "week" }) && same(lookAhead("How fast do we answer new leads?", WED)?.args, { period: "30d" }));
  check("what was spent, with the category in their words or none", same(lookAhead("What did we spend on materials this month?", WED), { tool: "spending", args: { period: "this_month", category: "materials" } }) && same(lookAhead("what did we spend last month", WED)?.args, { period: "last_month", category: null }) && same(lookAhead("What are we spending on?", WED)?.args, { period: "last_30_days", category: null }));
  check("the leads, the deals, the clients waiting", same(lookAhead("How did the Facebook leads do this month?", WED), { tool: "lead_sources", args: { days: 30 } }) && same(lookAhead("Who do I need to call today?", WED), { tool: "pipeline", args: { which: "today", stage: null } }) && same(lookAhead("Which deals are at risk?", WED)?.args, { which: "risk", stage: null }) && same(lookAhead("Who's waiting for an answer?", WED), { tool: "inbox", args: { which: "waiting", name: null } }));
  check("follow-ups, promises, who to bring back", same(lookAhead("What follow-ups are waiting for my OK?", WED), { tool: "follow_ups", args: { name: null } }) && same(lookAhead("What promises are due today?", WED), { tool: "promises", args: { which: "due", name: null } }) && same(lookAhead("Who should I bring back?", WED), { tool: "client_list", args: { words: null, ready: null } }));
  check("subs, the site, the sales reps, the week on the projects", same(lookAhead("Which sub invoices are unpaid?", WED), { tool: "sub_invoices", args: { projectId: null, which: "unpaid" } }) && same(lookAhead("Any problems on site?", WED), { tool: "site_problems", args: { projectId: null } }) && same(lookAhead("What do I owe the sales reps?", WED), { tool: "sales_commission", args: { who: null } }) && same(lookAhead("What do I need to do this week?", WED), { tool: "projects_overview", args: { ask: "week" } }));
  check("a record by its name — the name as it was written", same(lookAhead("Do we have a client named Lee?", WED), { tool: "find", args: { query: "Lee", kind: "client" } }) && same(lookAhead("do we have a customer called Olga Holmes", WED)?.args, { query: "Olga Holmes", kind: "client" }) && same(lookAhead("Do we have a lead named Maria Gomez?", WED)?.args, { query: "Maria Gomez", kind: "lead" }) && same(lookAhead("Find the Smith roof proposal", WED), { tool: "find", args: { query: "Smith roof", kind: "proposal" } }));
}

// ── not recognised: the model reads it, as before ──
{
  const none = (say: string) => lookAhead(say, WED) === null;
  check("the same weekday as today leaves a choice — this one or the next: nobody's guess", none("what's on Wednesday"));
  check("a request with more in it than the question", ["What's on tomorrow and who is free?", "What's on tomorrow for Mike's crew?", "What needs my attention today on the Smith kitchen?", "how much did we make last month on decks", "Which proposals aren't signed yet, and send the Smith one again"].every(none));
  check("a change is never a look-up", ["Send the Smith proposal", "Put the Lee fence on Thursday with Mike's crew", "Tell everybody we start at 7 tomorrow", "Remind me tomorrow at 9 to call the inspector", "Cancel my reminder about the inspector", "Build a 12 by 16 deck for Sarah"].every(none));
  check("a question about one named thing that takes more than its name", ["Where does Olga Holmes stand?", "How far along is the Smith kitchen?", "What did Olga write?", "What did we promise Olga?", "How many come-backs did Dan have this year?", "Is the crew busy on Friday afternoon?"].every(none));
  check("a name too short or too long to be one, or none at all", ["do we have a client named", "do we have a client named X", `do we have a client named ${"a".repeat(70)}`].every(none));
  check("another language, a yes, a number, nothing at all", ["Что у меня завтра?", "¿Qué hay para mañana?", "yes", "2", "", "   "].every(none));
  check("a long ramble that happens to start like a question", none("what needs my attention today because I have to leave early and I also want to know about the roof on 202nd street and the crew"));
  check("a day that is not one (a month, a date, 'the 20th') is left to the model", ["what's on december 5th", "what's on the 20th", "what's on next month"].every(none));
}

// ── what it may ask for is a known look-up with arguments its tool takes ──
{
  const byName = new Map(TOOLS.map((t) => [t.name, t]));
  check("every tool a look-up may be made ahead with is a live READ tool", AHEAD_TOOLS.every((n) => byName.get(n)?.kind === "read" && !byName.get(n)?.card.deprecated), AHEAD_TOOLS.filter((n) => byName.get(n)?.kind !== "read"));
  const asks = ["What needs my attention today?", "What's on tomorrow?", "what's on friday", "What does next week look like?", "How much did we make last month?", "how much have we made this month", "how much did we collect in the last 30 days", "Which proposals aren't signed yet?", "What reminders do I have?", "Which jobs are losing money?", "How are the open jobs doing?", "Which projects are behind?", "Which projects are at risk?", "How are my projects?", "Who's working today?", "Who's on the crew?", "How was last week?", "how's this week going", "How fast do we answer new leads?", "What did we spend on materials this month?", "what did we spend last month", "What are we spending on?", "How did our leads do this month?", "Who do I need to call today?", "Which deals are at risk?", "Who's waiting for an answer?", "What follow-ups are waiting?", "What promises are due?", "Who should I bring back?", "Which sub invoices are unpaid?", "Any problems on site?", "What do I owe the sales reps?", "What do I need to do this week?", "Do we have a client named Lee?", "Do we have a lead named Maria Gomez?", "Find the Smith roof proposal"];
  const wrong = asks.filter((say) => {
    const a = lookAhead(say, WED);
    const tool = a ? byName.get(a.tool) : null;
    return !a || !tool || !AHEAD_TOOLS.includes(a.tool) || !tool.params.safeParse(a.args).success;
  });
  check("every look-up it makes ahead passes its own tool's argument rules", wrong.length === 0, wrong);
  // The tools' own example sentences: when the short way recognises one, it must be THAT tool with THOSE arguments
  // (a date in an example is its author's day, so the schedule's are compared by tool only).
  const disagree: string[] = [];
  let recognised = 0;
  for (const t of TOOLS) {
    for (const s of t.card.samples) {
      const a = lookAhead(s.say, WED);
      if (!a) continue;
      recognised++;
      if (a.tool !== t.name || (t.name !== "schedule" && !same(a.args, s.args))) disagree.push(`${s.say} → ${a.tool} ${JSON.stringify(a.args)} (the card says ${t.name} ${JSON.stringify(s.args)})`);
    }
  }
  check("where it recognises a tool's own example sentence, it picks that tool with those arguments", disagree.length === 0 && recognised >= 24, { recognised, disagree });
  check("…and never one that belongs to a change", TOOLS.filter((t) => t.kind === "write").every((t) => t.card.samples.every((s) => lookAhead(s.say, WED) === null)));
}

// ── who gets it ──
{
  check("the short way is the new engine's, unless switched off", routeFor("new", null) === "short" && routeFor("new", "short") === "short" && routeFor("new", "all") === "all");
  check("the engine before never takes it, whatever was picked", routeFor("classic", null) === "all" && routeFor("classic", "short") === "all");
  check("the pick is kept with the person's other switches; anything odd reads as no pick", parsePrefs('{"route":"all"}').route === "all" && parsePrefs('{"route":"short"}').route === "short" && parsePrefs('{"route":"fast"}').route === null && parsePrefs("{}").route === null);
}

// ── the speed test's arithmetic ──
{
  const row = (over: Partial<SpeedTestRow>): SpeedTestRow => ({ say: "q", way: "all", ok: true, ms: 3000, firstWordMs: 2400, modelMs: 2900, rounds: 2, tools: ["today"], promptTokens: 70000, cachedTokens: 60000, ahead: false, note: null, ...over });
  const rows = [row({}), row({ ms: 3400 }), row({ ms: 5000 }), row({ ok: false, ms: 9000 }), row({ way: "short", ms: 1500, rounds: 1, firstWordMs: 900, ahead: true }), row({ way: "short", ms: 1700, rounds: 1, firstWordMs: 1100, ahead: true })];
  const long = summarizeSpeedTest(rows, "all");
  const short = summarizeSpeedTest(rows, "short");
  check("each way is summed on its own, a failed row left out", long.n === 3 && short.n === 2 && long.typicalMs === 3400 && long.slowMs === 5000 && short.typicalMs === 1500 && short.rounds === 1 && long.rounds === 2, { long, short });
  const mixed = [row({ say: "a" }), row({ say: "a", way: "short", ms: 1500, rounds: 1, ahead: true }), row({ say: "b", ms: 9000 }), row({ say: "b", way: "short", ms: 9100 })];
  check("the headline is over the questions the short way looked up ahead — the others do not blur it", aheadAsks(mixed).size === 1 && aheadAsks(mixed).has("a") && summarizeSpeedTest(mixed, "all", aheadAsks(mixed)).typicalMs === 3000 && summarizeSpeedTest(mixed, "short", aheadAsks(mixed)).typicalMs === 1500 && summarizeSpeedTest(mixed, "all").n === 2);
  check("nothing run yet is all dashes", summarizeSpeedTest([], "all").typicalMs === null && summarizeSpeedTest([], "short").firstWordMs === null);
  check("both ways looked up the same thing, whatever the order or the repeats", sameLookups(row({ tools: ["find", "today"] }), row({ way: "short", tools: ["today", "find", "today"] })) === true && sameLookups(row({ tools: ["today"] }), row({ way: "short", tools: ["company_pulse"] })) === false && sameLookups(row({}), undefined) === null && sameLookups(row({ ok: false }), row({ way: "short" })) === null);
  check("the test's questions: eight, each a look-up, and those marked short are ones the short way recognises", SPEED_TEST_ASKS.length === 8 && SPEED_TEST_ASKS.every((a) => (lookAhead(a.say, WED) !== null) === a.short), SPEED_TEST_ASKS.filter((a) => (lookAhead(a.say, WED) !== null) !== a.short));
  check("…one of them is left for the model to read, on purpose", SPEED_TEST_ASKS.filter((a) => !a.short).length === 1);
  check("the test's three ways: the long one, the short one, and the short one with a fitted tool list", SPEED_TEST_WAYS.join(",") === "all,short,fit");
  check("one round of the model and what it read are told per way", summarizeSpeedTest(rows, "all").roundMs === 1450 && summarizeSpeedTest(rows, "short").roundMs === 2900 && summarizeSpeedTest(rows, "all").roundTokens === 35000 && summarizeSpeedTest([row({ way: "fit", modelMs: 1200, rounds: 2, promptTokens: 9000 })], "fit").roundMs === 600, { all: summarizeSpeedTest(rows, "all"), short: summarizeSpeedTest(rows, "short") });
}

// ── the glue, read from the source ──
{
  const engine = src("src/lib/assistant/engine.ts");
  const bench = src("src/lib/assistant/bench.ts");
  const route = src("src/app/api/assistant/speed-test/route.ts");
  const actions = src("src/actions/assistant.ts");
  check("the look-up is made only after every gate: a closed account, a spent plan and a server without a key run nothing", engine.indexOf("const ahead = route === \"short\"") > engine.indexOf("if (!limit.allowed)") && engine.indexOf("const ahead = route === \"short\"") > engine.indexOf("if (!resolved) return say("));
  check("…through the tool's own gate, like any call the model makes", /const result = await span\(`tool:\$\{aheadTool\.name\}`, callTool\(aheadTool, args, ctx\)\);/.test(engine));
  check("…only with a read tool named for it that is live this turn", /const aheadTool = ahead && AHEAD_TOOLS\.includes\(ahead\.tool\) \? live\.find\(\(t\) => t\.name === ahead\.tool && t\.kind === "read"\) \?\? null : null;/.test(engine));
  check("a look-up refused by its gate, or failed, is not handed to the model", /!\("error" in data\) && !\("notAllowed" in data\)/.test(engine));
  check("a numbered reply to the briefing is never guessed at", /route === "short" && !picked && Date\.now\(\) > aheadOffUntil/.test(engine));
  check("refused by the API with a look-up made ahead: asked again without it, and the short way rests — nothing is held against the model", /messages\.splice\(aheadAt, 2\);\s+aheadAt = -1;\s+aheadOffUntil = Date\.now\(\) \+ NEW_BRAIN_REST_MS;/.test(engine) && /got \?\?= await ladder\(\);/.test(engine));
  check("the model is told a look-up may already be there, among the rules that never change", engine.indexOf("A look-up may already have been made for this request") > 0 && engine.indexOf("A look-up may already have been made for this request") < engine.indexOf("capabilityPrompt(tools),"));
  check("the getting-ready call opens with the same words as the turn", /systemPrompt\(actor, new Date\(\), null, \[\], shown, "", true, \{ words: prefs\?\.words \?\? \[\], short: way\.route === "short", more: groups \? moreToolsPrompt\(groups\) : "" \}\)/.test(engine));
  // (an instant answer — lib/assistant/quickAsks, no model — is the short way's too: "short+instant")
  check("the trace says which way a request took", /const shortWay = instantFrom \? "short\+instant" : aheadAt >= 0 \? "short\+ahead" : "short";/.test(engine) && /engine: `\$\{route === "short" \? shortWay : engine\}\$\{fit \? "\+fit" : ""\}`/.test(engine));
  check("several look-ups at once stay on when the new brain is the platform's own model", /const several = fast && \(newBrain \|\| isGpt6\(resolved\)\) \? newBrainParallel : false;/.test(engine) && /if \(!newBrain\) throw err;/.test(engine));
  check("the other settings form keeps the pick", /voice: before\.voice,\s+route: before\.route,/.test(actions));
  // The speed test changes nothing.
  check("the test's fitted way asks as the engine does: the same groups, the same more_tools, the same prompt", /show\(fitGroups\(say, \{ ahead: row\.ahead \}\)\);/.test(bench) && /const tools = groups \? fittedDefs\(shown, groups\) : openAiToolsFor\(all\);/.test(bench) && /more: groups \? moreToolsPrompt\(groups\) : ""/.test(bench));
  check("a test keeps nothing in a conversation and plans no change", !/assistantMessage|assistantAction|handleTurn|checkPlanLimit/.test(bench) && /const change = msg\.tool_calls\.find\(\(c\) => c\.function\.name !== MORE_TOOLS && toolNamed\(c\.function\.name\)\?\.kind !== "read"\);\s+if \(change\) \{/.test(bench));
  check("…it asks through the turn's own pieces: the same prompt, definitions and gate", /import \{ callTool, fittedDefs, openAiToolsFor, systemPrompt \} from "@\/lib\/assistant\/engine";/.test(bench));
  check("…only the numbers of the last run are kept, in one row", /SPEED_TEST_KEY = "assistant:speedtest:last"/.test(bench) && !/content: msg\.content[^,]*\}\s*;?\s*\n\s*run/.test(bench));
  check("the test is a platform admin's, from this site, one at a time", /requirePlatformAdmin\(\)/.test(route) && /if \(!sameSite\(req\)\)/.test(route) && /if \(running\) return NextResponse\.json\(/.test(route));
  check("…and reads only the admin's own company", /if \(actor && actor\.userId !== admin\.id\) actor = null;/.test(route) && /where: \{ userId: admin\.id, organization: \{ deletedAt: null \} \}/.test(route));
}

// ── only the tools a request needs (2026-12-02: a round takes 1.41 s with every tool shown, 0.67 s with 14) ──
{
  check("the groups are the tools' own, in their order", GROUPS.join(",") === TOOL_GROUPS.join(","));
  check("every group is either always shown or one of the three heavy ones", [...CORE_GROUPS, ...HEAVY_GROUPS].sort().join(",") === [...GROUPS].sort().join(",") && CORE_GROUPS.every((g) => !(HEAVY_GROUPS as readonly string[]).includes(g)) && HEAVY_GROUPS.join(",") === "people,estimates,projects");
  check("after a look-up made ahead only the look-ups are shown", AHEAD_GROUPS.join(",") === "lookups,reminders" && fitGroups("which projects are behind", { ahead: true }).join(",") === "lookups,reminders");
  const heavy = (say: string, ctx = {}) => fitGroups(say, ctx).filter((g) => (HEAVY_GROUPS as readonly string[]).includes(g)).join(",");
  check("a request that points at nothing heavy is shown the small groups — every one of them", heavy("what's on tomorrow") === "" && heavy("tell everybody we start at 7") === "" && CORE_GROUPS.every((g) => fitGroups("hello").includes(g)));
  check("the words point at the heavy groups", heavy("build a 12 by 16 deck with a roof") === "estimates" && heavy("add a client John Lee, phone 206-555-0101") === "people" && heavy("the footings on the Smith deck are done") === "estimates,projects" && heavy("price a new furnace at 14 Oak St, Tacoma WA") === "estimates" && heavy("here's the address: 14 Oak St, Tacoma WA") === "people,estimates");
  check("…so does a read-back still open, the conversation's records, and estimates built lately", heavy("yes go ahead", { awaitingGroup: "projects" }) === "projects" && heavy("call him", { kinds: ["client"] }) === "people" && heavy("mark it done", { kinds: ["project"] }) === "projects" && heavy("make it 14 wide", { builtLately: true }) === "estimates" && heavy("send it", { builtLately: true }) === "estimates");
  const at = (minsAgo: number) => new Date(Date.parse("2026-12-02T20:00:00Z") - minsAgo * 60_000).toISOString();
  check("the conversation's records count for fifteen minutes: a client looked up this morning points at nothing now", FRESH_MS === 15 * 60_000 && freshKinds([{ kind: "client", at: at(3) }, { kind: "project", at: at(40) }, { kind: "client", at: at(1) }], Date.parse("2026-12-02T20:00:00Z")).join(",") === "client" && freshKinds([{ kind: "project", at: at(16) }], Date.parse("2026-12-02T20:00:00Z")).length === 0);
  // Every tool's own example sentences: its group is shown without the extra step.
  const byName = new Map(TOOLS.map((t) => [t.name, t]));
  const missed: string[] = [];
  let shownSum = 0;
  let n = 0;
  for (const t of TOOLS) {
    for (const smp of t.card.samples) {
      n++;
      const g = fitGroups(smp.say);
      shownSum += TOOLS.filter((x) => g.includes(x.card.group as Group)).length;
      if (!g.includes(t.card.group as Group)) missed.push(`${t.name}: ${smp.say}`);
    }
  }
  check("every tool's own example sentence has its group shown — none needs the extra step", missed.length === 0 && n > 100, missed);
  check("…and the list is shorter all the same: on average well under two thirds of the tools", shownSum / n < TOOLS.length * 0.66, Math.round(shownSum / n));
  const core = TOOLS.filter((t) => CORE_GROUPS.includes(t.card.group as Group)).length;
  check("the small groups together are about a third of the tools", core >= 25 && core <= 40, core);
  check("a look-up made ahead's own tool is every one a known read tool (it stays shown whatever its group)", AHEAD_TOOLS.every((name) => byName.get(name)?.kind === "read"));

  const more = moreToolsPrompt(["lookups", "reminders"]);
  check("the prompt lists every group not shown, with what it is for, and the tool that brings it in", GROUPS.filter((g) => g !== "lookups" && g !== "reminders").every((g) => more.includes(`- ${g}: ${GROUP_ABOUT[g]}`)) && !more.includes("- lookups:") && more.includes(MORE_TOOLS) && /Never say you can't do something a group below covers/.test(more));
  check("nothing hidden: nothing said", moreToolsPrompt([...GROUPS]) === "");
  check("every group says what it holds", GROUPS.every((g) => GROUP_ABOUT[g].length > 15));
  check("what the model asks for: the groups it named; anything else means all of them", groupsAsked({ groups: ["projects", "people"] }).join(",") === "projects,people" && groupsAsked({ groups: ["projects", "billing"] }).length === GROUPS.length && groupsAsked({}).length === GROUPS.length && groupsAsked(null).length === GROUPS.length && groupsAsked({ groups: [] }).length === GROUPS.length);

  check("asked for a group not shown: it is added to what was shown, nothing else", widen(["lookups", "reminders"], ["projects"], false).join(",") === "lookups,reminders,projects");
  check("asked for what it already had, or asked a second time: everything is shown — it can never go round in circles", widen([...CORE_GROUPS], ["crew"], false).length === GROUPS.length && widen(["lookups", "reminders"], ["projects"], true).length === GROUPS.length && moreToolsPrompt(widen([...CORE_GROUPS], ["crew"], false)) === "");
  check("the fitted list is OFF until switched on, and only ever the new engine's", toolsFor("new", null) === "all" && toolsFor("new", "fit") === "fit" && toolsFor("new", "all") === "all" && toolsFor("classic", "fit") === "all");
  check("the pick is kept with the person's other switches", parsePrefs('{"tools":"fit"}').tools === "fit" && parsePrefs('{"tools":"few"}').tools === null && parsePrefs("{}").tools === null);
}

// ── the tool test's arithmetic ──
{
  const t = (over: Partial<ToolTestRow>): ToolTestRow => ({ say: "s", expect: "find", way: "all", got: ["find"], more: false, shown: 102, right: true, note: null, ...over });
  const rows = [
    t({}),
    t({ way: "fit", shown: 33 }),
    t({ say: "a", expect: "set_stage", got: ["set_stage"] }),
    t({ say: "a", expect: "set_stage", way: "fit", got: ["find"], right: false, shown: 43 }),
    t({ say: "b", expect: "inbox", got: [], right: false }),
    t({ say: "b", expect: "inbox", way: "fit", got: ["inbox"], more: true, shown: 33 }),
    t({ say: "c", expect: "change_deck", got: [], right: false }),
    t({ say: "c", expect: "change_deck", way: "fit", got: [], right: false, shown: 33 }),
  ];
  const all = summarizeToolTest(rows, "all");
  const fit = summarizeToolTest(rows, "fit");
  check("each way is counted on its own: how often right, how often it asked for more, how many tools it was shown", all.n === 4 && all.right === 2 && fit.n === 4 && fit.right === 2 && fit.more === 1 && all.shown === 102 && fit.shown === 33, { all, fit });
  const diffs = toolTestDiffs(rows);
  check("the differences: first what only every-tool got right, then what only fewer got right, then what neither did", diffs.map((d) => `${d.say}:${d.rightWith}`).join(",") === "a:all,b:fit,c:neither", diffs.map((d) => `${d.say}:${d.rightWith}`));
  // What the test is for: did the first step change? (Its first run on production: "at once" read 49 of 131 both ways alike.)
  const agree = toolTestAgreement([...rows, t({ say: "d", expect: "send_proposal", got: ["find"], right: false }), t({ say: "d", expect: "send_proposal", way: "fit", got: ["find"], right: false, shown: 33 })]);
  check("the first step is compared between the two ways: a sentence where both looked the record up first agrees", agree.n === 5 && agree.same === 3 && agree.differ.length === 2, { n: agree.n, same: agree.same, differ: agree.differ.map((d) => d.say) });
  check("…the ones that differ say what each way did and which went straight to the sentence's tool", agree.differ.map((d) => `${d.say}:${d.rightWith}`).join(",") === "a:all,b:fit" && agree.differ[0].fit.join() === "find" && agree.differ[1].more === true, agree.differ);
  check("…and the order of the tools called does not make a difference", toolTestAgreement([t({ say: "e", got: ["find", "crew"] }), t({ say: "e", way: "fit", got: ["crew", "find"] })]).same === 1);
  check("…a sentence both got right is not a difference, and what each picked is told", diffs.every((d) => d.say !== "s") && diffs[0].all.join() === "set_stage" && diffs[0].fit.join() === "find" && diffs[1].more === true);
}

// ── the fitted list's glue, read from the source ──
{
  const engine = src("src/lib/assistant/engine.ts");
  const bench = src("src/lib/assistant/bench.ts");
  const route = src("src/app/api/assistant/speed-test/route.ts");
  check("the list is fitted only for the new engine with the switch on, after every gate and after a look-up made ahead", /if \(fit && fast\) \{/.test(engine) && engine.indexOf("if (fit && fast) {") > engine.indexOf("const ahead = route === \"short\"") && /fit = way\.tools === "fit";/.test(engine));
  check("…from the words, an open read-back, the conversation's records and estimates built lately", /const fresh = freshKinds\(workset, now\.getTime\(\)\);\s+show\(fitGroups\(`\$\{ask\} \$\{heard \?\? ""\}`, \{ ahead: aheadAt >= 0, awaitingGroup, kinds: fresh, builtLately: built\.length > 0 && fresh\.includes\("proposal"\), thread \}\)\);/.test(engine));
  check("a look-up made ahead's own tool stays shown, whatever its group", /shown = live\.filter\(\(t\) => groups\.includes\(t\.card\.group as Group\) \|\| t === aheadKept\);/.test(engine) && /aheadKept = aheadTool;/.test(engine));
  check("more_tools is answered by the engine itself — before any step is shown, and it changes nothing in JobFlex", engine.indexOf("if (shownGroups && call.function.name === MORE_TOOLS) {") > 0 && engine.indexOf("if (shownGroups && call.function.name === MORE_TOOLS) {") < engine.indexOf("step(round, idOf(i), call.function.name);") && !/name: MORE_TOOLS[\s\S]{0,400}db\./.test(engine));
  check("…the groups it named are added to what is shown, the prompt is told again, and the round is given back", /show\(widen\(before, asked, widened\)\);\s+messages\[0\] = \{ role: "system", content: sys\(\) \};\s+widened = true;/.test(engine) && /round < MAX_ROUNDS \+ \(widened \? 1 : 0\)/.test(engine));
  check("the model is offered more_tools only while something is hidden", /return hidden\.length \? \[\.\.\.openAiToolsFor\(shown\), moreToolsDef\(hidden\)\] : openAiToolsFor\(shown\);/.test(engine));
  check("the prompt's rule changes with it: ask for the group before saying it can't be done", /call \$\{MORE_TOOLS\} for the group that covers it/.test(engine) && /fast\?\.more \? fast\.more : ""/.test(engine));
  check("the trace says a request's tool list was fitted", /\$\{fit \? "\+fit" : ""\}/.test(engine));
  check("the getting-ready call opens as a fitted request does", /const groups = way\.tools === "fit" && way\.engine === "new" \? fitGroups\(""\) : null;/.test(engine));
  // The tool test runs nothing.
  const pick = /async function pickOnce[\s\S]*?\n}\n/.exec(bench)?.[0] ?? "";
  check("the tool test is the model's first step only: it runs no tool — not a look-up, not a change", pick.length > 400 && !/callTool|\.run\(|\.plan\(|\.execute\(/.test(pick) && /for \(let step = 0; step < 2; step\+\+\)/.test(pick));
  check("…a few sentences at a time, every live tool's own examples, both ways", /TOOL_TEST_AT_ONCE = 6/.test(bench) && /live\.flatMap\(\(t\) => t\.card\.samples\.map\(\(smp\) => \(\{ say: smp\.say, expect: t\.name \}\)\)\)/.test(bench));
  check("the same route runs either test, behind the same gate and the same one-at-a-time lock", /const tools = asked\?\.test === "tools";/.test(route) && /if \(tools\) \{\s+const run = await runToolTest\(who, send\);/.test(route) && route.indexOf("requirePlatformAdmin()") < route.indexOf("runToolTest(who, send)"));
}

// ── fewer wasted rounds (2026-12-03: four of the owner's spoken requests paid one or two extra rounds fetching tools —
//    two of them for look-ups the shown tools already answered, one for a phone call no tool can place) ──
{
  const engine = src("src/lib/assistant/engine.ts");
  const openCard = TOOLS.find((t) => t.name === "open_proposals")!.card;
  for (const say of ["open estimates on fence", "check if any client accepted the roofing proposal"]) {
    check(`"${say}": one of the unsigned-proposals look-up's own examples, in a group always shown`, openCard.samples.some((smp) => smp.say === say) && (CORE_GROUPS as readonly string[]).includes(openCard.group) && fitGroups(say).includes("lookups"));
  }
  check("…and its card says people call a proposal an estimate, and what 'accepted' means for this list", /also say estimates/.test(openCard.purpose) && /open estimates on fence/.test(openCard.when) && /not accepted yet/.test(openCard.when) && openCard.version >= 2);
  check("the fitted prompt says: look at the tools shown before asking for more — never for a look-up they cover", /Look at the tools you are shown before asking for more\./.test(engine) && /never call \$\{MORE_TOOLS\} for those\./.test(engine));
  check("…and only where there is something to ask for (the whole list has no more_tools)", engine.indexOf("Look at the tools you are shown before asking for more.") > engine.indexOf("fast?.more\n      ? `- If they ask for something none of the tools shown does") && engine.indexOf("Look at the tools you are shown before asking for more.") < engine.indexOf(': "- If they ask for something none of your tools does'));
  // (2026-12-08, voice control part 1: the phone call that cost those rounds can now be placed — by the company's AI
  //  desk, to a lead or a client on file. The prompt names the tool and its group at once, so nothing is looked for.)
  check("one tool places a phone call — the AI desk's — and the prompt says which, and where, at once", TOOLS.filter((t) => /\bcall\b/i.test(t.name.replace(/_/g, " ")) && t.kind === "write").map((t) => t.name).join() === "desk_call" && !/You can't place a phone call for them/.test(engine) && /A PHONE CALL: you never dial yourself, but the company's AI desk does/.test(engine) && /call desk_call \(the people group\)/.test(engine) && /For a number that is nobody's record, say so in one sentence/.test(engine));
  check("a fetch says which groups it went for and whether that brought anything — names of groups, never words", /startSpan\(`more:\$\{asked\.length === GROUPS\.length \? "all" : asked\.join\("\+"\)\}\$\{added\.length \? "" : ":nothing-new"\}`\)\(\);/.test(engine));
  check("…a mark of its own, counted in no stage's time", stageOf("more:people+projects") === null && stageOf("more:all:nothing-new") === null && stageOf("tool:find") === "tool");
}

console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);
