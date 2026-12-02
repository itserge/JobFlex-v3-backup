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
import { AHEAD_TOOLS, SPEED_TEST_ASKS, addDays, aheadAsks, lookAhead, plainAsk, routeFor, sameLookups, summarizeSpeedTest, weekdayOf, type SpeedTestRow } from "../../../src/lib/assistant/route";
import { TOOLS } from "../../../src/lib/assistant/tools";
import { parsePrefs } from "../../../src/lib/assistant/prefs";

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
}

// ── not recognised: the model reads it, as before ──
{
  const none = (say: string) => lookAhead(say, WED) === null;
  check("the same weekday as today leaves a choice — this one or the next: nobody's guess", none("what's on Wednesday"));
  check("a request with more in it than the question", ["What's on tomorrow and who is free?", "What's on tomorrow for Mike's crew?", "What needs my attention today on the Smith kitchen?", "how much did we make last month on decks", "Which proposals aren't signed yet, and send the Smith one again"].every(none));
  check("a change is never a look-up", ["Send the Smith proposal", "Put the Lee fence on Thursday with Mike's crew", "Tell everybody we start at 7 tomorrow", "Remind me tomorrow at 9 to call the inspector", "Cancel my reminder about the inspector", "Build a 12 by 16 deck for Sarah"].every(none));
  check("a question about one named thing", ["Do we have a client named Lee?", "Where does Olga Holmes stand?", "How far along is the Smith kitchen?", "What did Olga write?", "How was last week?"].every(none));
  check("another language, a yes, a number, nothing at all", ["Что у меня завтра?", "¿Qué hay para mañana?", "yes", "2", "", "   "].every(none));
  check("a long ramble that happens to start like a question", none("what needs my attention today because I have to leave early and I also want to know about the roof on 202nd street and the crew"));
  check("a day that is not one (a month, a date, 'the 20th') is left to the model", ["what's on december 5th", "what's on the 20th", "what's on next month"].every(none));
}

// ── what it may ask for is a known look-up with arguments its tool takes ──
{
  const byName = new Map(TOOLS.map((t) => [t.name, t]));
  check("every tool a look-up may be made ahead with is a live READ tool", AHEAD_TOOLS.every((n) => byName.get(n)?.kind === "read" && !byName.get(n)?.card.deprecated), AHEAD_TOOLS.filter((n) => byName.get(n)?.kind !== "read"));
  const asks = ["What needs my attention today?", "What's on tomorrow?", "what's on friday", "What does next week look like?", "How much did we make last month?", "how much have we made this month", "how much did we collect in the last 30 days", "Which proposals aren't signed yet?", "What reminders do I have?", "Which jobs are losing money?", "How are the open jobs doing?", "Which projects are behind?", "Which projects are at risk?", "How are my projects?", "Who's working today?", "Who's on the crew?"];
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
  check("where it recognises a tool's own example sentence, it picks that tool with those arguments", disagree.length === 0 && recognised >= 8, { recognised, disagree });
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
  check("the getting-ready call opens with the same words as the turn", /systemPrompt\(actor, new Date\(\), null, \[\], live, "", true, \{ words: prefs\?\.words \?\? \[\], short: way\.route === "short" \}\)/.test(engine));
  check("the trace says which way a request took", /engine: route === "short" \? \(aheadAt >= 0 \? "short\+ahead" : "short"\) : engine/.test(engine));
  check("several look-ups at once stay on when the new brain is the platform's own model", /const several = fast && \(newBrain \|\| isGpt6\(resolved\)\) \? newBrainParallel : false;/.test(engine) && /if \(!newBrain\) throw err;/.test(engine));
  check("the other settings form keeps the pick", /voice: before\.voice,\s+route: before\.route,/.test(actions));
  // The speed test changes nothing.
  check("a test keeps nothing in a conversation and plans no change", !/assistantMessage|assistantAction|handleTurn|checkPlanLimit/.test(bench) && /const change = msg\.tool_calls\.find\(\(c\) => toolNamed\(c\.function\.name\)\?\.kind !== "read"\);\s+if \(change\) \{/.test(bench));
  check("…it asks through the turn's own pieces: the same prompt, definitions and gate", /import \{ callTool, openAiToolsFor, systemPrompt \} from "@\/lib\/assistant\/engine";/.test(bench));
  check("…only the numbers of the last run are kept, in one row", /SPEED_TEST_KEY = "assistant:speedtest:last"/.test(bench) && !/content: msg\.content[^,]*\}\s*;?\s*\n\s*run/.test(bench));
  check("the test is a platform admin's, from this site, one at a time", /requirePlatformAdmin\(\)/.test(route) && /if \(!sameSite\(req\)\)/.test(route) && /if \(running\) return NextResponse\.json\(/.test(route));
  check("…and reads only the admin's own company", /if \(actor && actor\.userId !== admin\.id\) actor = null;/.test(route) && /where: \{ userId: admin\.id, organization: \{ deletedAt: null \} \}/.test(route));
}

console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);
