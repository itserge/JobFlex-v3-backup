// The AI Operator's requests, timed (lib/assistant/traceShape + trace, 2026-12-02 — the owner's brief: "measure the
// time of every stage … a unique Trace ID for every command … p50, p95 and p99 … do not claim a speed-up without
// measurements"). The pure part: a stage's time on the clock, the percentiles, a period's summary, the targets, the
// page's own times as it may send them. And the glue, read from the source: where a request is timed, that the
// database client tells an open trace about every query, and that a trace holds names and times — never words.
//
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/assistant-trace.check.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { STAGES, TARGETS, TRACE_ID_RE, byWay, cleanClientTimes, msWords, otherMs, parseClientTimes, pcts, percentile, stageOf, stageTimes, summarize, toolsOf, type TraceRow } from "../../../src/lib/assistant/traceShape";
import { speedLine } from "../../../src/lib/assistant/words";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail !== "" ? ` — ${JSON.stringify(detail)}` : ""}`);
};
const src = (rel: string) => readFileSync(join(__dirname, "../../../", rel), "utf8");

// ── a stage's time on the clock ──
{
  check("a span's stage is its name before the colon; a name that is no stage is none", stageOf("model") === "model" && stageOf("tool:schedule") === "tool" && stageOf("db:User.findUnique") === null && stageOf("") === null);
  const t = stageTimes([
    { n: "auth", at: 0, ms: 20 },
    { n: "start", at: 20, ms: 10 },
    { n: "context", at: 30, ms: 15 },
    { n: "model", at: 45, ms: 1600 },
    // three look-ups asked for at once: 100 ms of waiting, not 300
    { n: "tool:schedule", at: 1645, ms: 100 },
    { n: "tool:today", at: 1645, ms: 80 },
    { n: "tool:money", at: 1650, ms: 95 },
    { n: "model", at: 1745, ms: 900 },
    { n: "keep", at: 2645, ms: 5 },
    { n: "feed", at: 2650, ms: 12 },
  ]);
  check("stages one after another add up; rounds of the model are one stage", t.auth === 20 && t.start === 10 && t.context === 15 && t.model === 2500 && t.keep === 5 && t.feed === 12, t);
  check("look-ups made together are counted once on the clock", t.tool === 100, t.tool);
  check("two look-ups one after another are both counted", stageTimes([{ n: "tool:a", at: 0, ms: 40 }, { n: "tool:b", at: 50, ms: 30 }]).tool === 70);
  check("no spans: every stage is nothing", STAGES.every((s) => stageTimes([])[s] === 0));
}

// ── percentiles ──
{
  const twenty = Array.from({ length: 20 }, (_x, i) => (i + 1) * 100);
  check("nearest rank: of 20 values p50 is the 10th, p95 the 19th, p99 the 20th", percentile(twenty, 50) === 1000 && percentile(twenty, 95) === 1900 && percentile(twenty, 99) === 2000);
  check("one value is every percentile; none is nothing", percentile([7], 50) === 7 && percentile([7], 99) === 7 && percentile([], 50) === null);
  check("the order they came in does not matter, and what is not a number is left out", percentile([300, 100, 200, Number.NaN], 50) === 200);
  const p = pcts([100, null, 300, undefined, 200]);
  check("pcts counts only what was measured", p.n === 3 && p.p50 === 200 && p.max === 300, p);
}

// ── a period's summary ──
const row = (over: Partial<TraceRow>): TraceRow => ({
  id: "op_0000000000000000",
  createdAt: "2026-12-02T10:00:00.000Z",
  channel: "app",
  entry: "turn",
  kind: "model",
  spoken: false,
  ok: true,
  engine: "new",
  model: "gpt-6-luna",
  rounds: 2,
  tools: "schedule",
  toolsShown: 104,
  promptTokens: 70000,
  cachedTokens: 63000,
  totalMs: 3500,
  replyMs: 3400,
  firstMs: 1700,
  authMs: 30,
  startMs: 20,
  contextMs: 30,
  modelMs: 3200,
  modelFirstMs: 2200,
  toolMs: 40,
  keepMs: 10,
  feedMs: 60,
  dbCount: 30,
  dbMs: 90,
  client: null,
  ...over,
});
{
  const rows = [row({}), row({ totalMs: 4500, replyMs: 4400, modelMs: 4200 }), row({ kind: "quick", rounds: 0, tools: "", modelMs: 0, modelFirstMs: null, totalMs: 60, replyMs: 50, firstMs: 50, promptTokens: 0, cachedTokens: 0, dbCount: 20, dbMs: 40 }), row({ ok: false, kind: "error", rounds: 0, modelMs: 0 })];
  const m = summarize(rows);
  check("every request is counted, by how it was answered", m.n === 4 && m.kinds.model === 2 && m.kinds.quick === 1 && m.kinds.error === 1 && m.failed === 1, m.kinds);
  check("the answer's time is over the requests the model answered — a yes or a no does not pull it down", m.reply.n === 2 && m.reply.p50 === 3400 && m.reply.p95 === 4400, m.reply);
  check("the model is the stage that takes the time, and the shares say so", m.share.model > 90 && m.stages.model.p50 === 3200, m.share);
  check("the shares of a typical request add up to a hundred (give or take the rounding)", Math.abs(Object.values(m.share).reduce((x, y) => x + y, 0) - 100) <= 4, m.share);
  check("one round of the model, and the wait before its first word, are per round", m.model.perRound.p50 === 1600 && m.model.firstPiece.p50 === 1100, m.model);
  check("how much of what the model read the AI service had kept ready", m.model.cachedPct === 90, m.model.cachedPct);
  check("one database query's time is the request's queries shared out", m.db.perQuery.p50 === 3 && m.db.count.p50 === 30, m.db);
  check("what is left of the whole is 'other', never below nothing", otherMs(row({})) === 110 && otherMs(row({ totalMs: 10 })) === 0);
  check("the tools called are counted, most often first", m.tools[0]?.tool === "schedule" && m.tools[0]?.n === 3 && toolsOf(row({ tools: "find,send_proposal" })).length === 2 && toolsOf(row({ tools: "" })).length === 0, m.tools);
  const none = summarize([]);
  check("a period with nothing in it is all dashes, not zeros", none.n === 0 && none.reply.p50 === null && none.targets.every((t) => t.met === null) && msWords(none.reply.p50) === "—");
}

// ── by the way a request took (lib/assistant/route) ──
{
  const ways = byWay([row({ engine: "new", replyMs: 3400 }), row({ engine: "new", replyMs: 3600 }), row({ engine: "short+ahead", rounds: 1, replyMs: 1500 }), row({ engine: "short", replyMs: 3300 }), row({ engine: "short+ahead", kind: "quick", rounds: 0, replyMs: 20 }), row({ engine: null, replyMs: 2200 })]);
  check("the model's requests are split by the way they took, the long way first", ways.map((w) => w.way).join(",") === "classic,new,short,short+ahead", ways.map((w) => w.way));
  check("…each with its own count and times — a yes or a no is in none of them", ways.find((w) => w.way === "new")?.n === 2 && ways.find((w) => w.way === "short+ahead")?.n === 1 && ways.find((w) => w.way === "short+ahead")?.reply.p50 === 1500 && ways.find((w) => w.way === "short+ahead")?.rounds === 1, ways);
  check("…in plain words", ways.find((w) => w.way === "short+ahead")?.words === "Short way: looked up ahead" && ways.find((w) => w.way === "new")?.words === "The long way");
}

// ── the targets ──
{
  check("the brief's targets are all there, each with its percentile and its limit", TARGETS.length === 5 && TARGETS.every((t) => (t.pct === 50 || t.pct === 95) && t.maxMs > 0) && TARGETS.find((t) => t.id === "simple")?.maxMs === 3000 && TARGETS.find((t) => t.id === "voice")?.maxMs === 1000 && TARGETS.find((t) => t.id === "db")?.maxMs === 100);
  const m = summarize([row({}), row({ kind: "quick", rounds: 0, tools: "", modelMs: 0, totalMs: 60, replyMs: 50, firstMs: 50 })]);
  const got = Object.fromEntries(m.targets.map((t) => [t.id, t]));
  check("a simple request at 3.4 s misses its 3 s target, and the page says so", got.simple.met === false && got.simple.gotMs === 3400, got.simple);
  check("a yes or a no in 60 ms meets its target", got.quick.met === true && got.quick.gotMs === 60, got.quick);
  check("a database query at 3 ms meets its target", got.db.met === true, got.db);
  check("the first sign of life at 1.7 s misses 500 ms", got.first.met === false && got.first.gotMs === 1700, got.first);
  check("nothing spoken was timed by the page: the voice target is 'not measured', never 'met'", got.voice.met === null && got.voice.n === 0, got.voice);
  const spoken = summarize([row({ spoken: true, client: { sentMs: 1800, heardMs: 900, answeredMs: 3600, voiceMs: 500 } })]);
  check("spoken, from the last word to its voice: the wait, the answer and the voice added up", spoken.client.lastWordToVoice.p50 === 5900 && spoken.targets.find((t) => t.id === "voice")?.met === false, spoken.client.lastWordToVoice);
  const many = summarize([row({ tools: "find,send_proposal", replyMs: 9000 }), row({})]);
  check("a request with two tools is not a 'simple' one", many.targets.find((t) => t.id === "simple")?.n === 1);
}

// ── the page's own times ──
{
  check("whole milliseconds between nothing and ten minutes are kept", JSON.stringify(cleanClientTimes({ sentMs: 1800.4, heardMs: 900, answeredMs: 3600, voiceMs: 500 })) === JSON.stringify({ sentMs: 1800, heardMs: 900, answeredMs: 3600, voiceMs: 500 }));
  check("anything else is dropped: a word, a negative, a day-long wait, an extra field", JSON.stringify(cleanClientTimes({ sentMs: "soon", heardMs: -5, answeredMs: 86_400_000, voiceMs: 400, note: "hello" })) === JSON.stringify({ sentMs: null, heardMs: null, answeredMs: null, voiceMs: 400 }));
  check("nothing usable is nothing at all", cleanClientTimes({}) === null && cleanClientTimes(null) === null && cleanClientTimes("x") === null && cleanClientTimes({ sentMs: "1" }) === null);
  check("kept as JSON and read back; a broken one reads as none", parseClientTimes('{"sentMs":10,"heardMs":null,"answeredMs":20,"voiceMs":null}')?.answeredMs === 20 && parseClientTimes("{oops") === null && parseClientTimes(null) === null);
}

// ── words ──
{
  check("times as the page prints them", msWords(84) === "84 ms" && msWords(1840) === "1.84 s" && msWords(12_340) === "12.3 s" && msWords(null) === "—");
  check("a Trace ID is op_ and sixteen hex digits", TRACE_ID_RE.test("op_0123456789abcdef") && !TRACE_ID_RE.test("op_0123") && !TRACE_ID_RE.test("0123456789abcdef") && !TRACE_ID_RE.test("op_0123456789abcdeg"));
  const server = { turnMs: 2100, modelMs: 1900, rounds: 2, model: "gpt-6-luna", engine: "new" as const };
  check("the readout's line ends with the request's Trace ID when there is one", speedLine({ sentMs: null, heardMs: null, answeredMs: 900, voiceMs: null, server: { ...server, trace: "op_0123456789abcdef" } }) === "Speed test · answered in 0.9 s (model 1.9 s, 2 rounds, gpt-6-luna) · op_0123456789abcdef");
  check("…and reads as before when there is none", speedLine({ sentMs: null, heardMs: null, answeredMs: 900, voiceMs: null, server }) === "Speed test · answered in 0.9 s (model 1.9 s, 2 rounds, gpt-6-luna)");
}

// ── the glue, read from the source ──
{
  const trace = src("src/lib/assistant/trace.ts");
  const dbTs = src("src/lib/db.ts");
  const engine = src("src/lib/assistant/engine.ts");
  const route = src("src/app/api/assistant/turn/route.ts");
  const actions = src("src/actions/assistant.ts");
  const schema = src("prisma/schema.prisma");
  const sql = src("prisma/sql/prod-2026-12-02-assistant-trace.sql");
  const page = src("src/components/v3/assistant/use-assistant.ts");
  check("the trace and the database client share one hook on globalThis, by the same name", /__jobflexQueryTimer/.test(trace) && /__jobflexQueryTimer/.test(dbTs));
  check("the database client imports nothing of the trace (the trace imports the client)", !/^import[^\n]*assistant\/trace/m.test(dbTs));
  check("a request that is not being timed pays nothing but the look: the query runs as it always did", /const timed = queryTimer\(\);\s+if \(!timed\) return query\(args\);/.test(dbTs));
  check("the write lock is still asked before every query, timed or not", /await assertWriteAllowed\(model, operation\);\s+const timed = queryTimer\(\);/.test(dbTs));
  check("a turn runs inside a trace, its own or the route's", /return withTrace\(input\.actor\.channel === "app" \? "action" : input\.actor\.channel, \(\) => turn\(input\)\);/.test(engine));
  check("the stages are timed where they happen", ["span(\"start\"", "span(\"context\"", "startSpan(\"model\")", "span(`tool:${call.function.name}`", "startSpan(\"keep\")"].every((x) => engine.includes(x)));
  check("the route opens the trace before the sign-in is read and hands its id back three ways", /const trace = beginTrace\("turn"\);[\s\S]*span\("auth", actorForSession\(\)\)/.test(route) && /"X-Operator-Trace": trace\.id/.test(route) && /trace: trace\.id/.test(route) && /span\("feed", readFeed\(actor\)\)/.test(route));
  check("the row is written after the answer has gone", /out\.to = null;\s+\/\/[^\n]*\n\s+await endTrace\(trace\);/.test(route));
  check("the page's own times go only onto the signed-in person's own trace, once", /updateMany\(\{ where: \{ id, userId, clientJson: null \}/.test(trace) && /noteClientTimes\(\(raw as \{ trace: string \}\)\.trace, userId,/.test(route));
  check("the panel's own actions are timed too", /withTrace<AskResult>\("action"/.test(actions) && /withTrace<AskResult>\("answer"/.test(actions));
  check("the page tells its times once per request, and never waits for it", /keepalive: true/.test(page) && /timesOut\.current = null;/.test(page));
  // Names and times only.
  const model = /model AssistantTrace \{[\s\S]*?\n\}/.exec(schema)?.[0] ?? "";
  check("the table has no column for words: no body, no text, no reply, no arguments", model.length > 0 && !/\b(body|text|reply|said|words|argsJson|readback|prompt|content)\s+String/.test(model), model.slice(0, 80));
  check("a trace keeps a query's table and kind, never its values", /q: `\$\{model \?\? "raw"\}\.\$\{operation\}`/.test(trace) && !/args/.test(trace));
  check("a database without the table loses the measurement, not the request", /catch \(err\) \{[\s\S]*keepOffUntil = Date\.now\(\) \+ 10 \* 60_000;/.test(trace));
  check("the SQL adds one table and touches nothing else", /CREATE TABLE IF NOT EXISTS "AssistantTrace"/.test(sql) && !/\b(DROP|DELETE|UPDATE|TRUNCATE)\b(?! TABLE "AssistantTrace";)/.test(sql.replace(/ON (DELETE|UPDATE) CASCADE/g, "").replace(/^--.*$/gm, "")), "");
  const cols = [...model.matchAll(/^\s{2}(\w+)\s+(String|Int|Boolean|DateTime)/gm)].map((x) => x[1]);
  check("every column of the model is in the SQL, by the same name", cols.length >= 30 && cols.every((c) => sql.includes(`"${c}"`)), cols.filter((c) => !sql.includes(`"${c}"`)));
  // The cuts: fewer round trips, the same answers.
  check("the open read-back and its two tidy-ups are asked together, and its age is still checked", /const \[rows\] = await Promise\.all\(\[\s+db\.assistantAction\.findMany\(/.test(engine) && /return rows\.filter\(\(a\) => stillAwaiting\(a, now\.getTime\(\)\)\);/.test(engine));
  const actor = src("src/lib/assistant/actor.ts");
  check("the plan's answer for a person is read once per request, keyed by the actor resolved for it", /const closedFor = new WeakMap<AssistantActor, Promise<string \| null>>\(\);/.test(actor) && /const pageLockedFor = new WeakMap<AssistantActor, Map<string, Promise<boolean>>>\(\);/.test(actor));
  check("getting ready is not a request: it is answered before any trace is opened", route.indexOf("warm === true") > 0 && route.indexOf("warm === true") < route.indexOf('beginTrace("turn")'));
  check("getting ready still happens when the platform's own model is already the new brain", /const model = wanted === resolved \? resolved : \(await ensureModel\(wanted\)\) \? wanted : null;/.test(engine));
  // The live voice line tells its own times too (2026-12-03): the hand-on before the request, the answer's first sound.
  const line = src("src/components/v3/assistant/use-operator-call.ts");
  const sheet = src("src/components/v3/assistant/operator-sheet.tsx");
  const desk = src("src/components/v3/assistant/conversation.tsx");
  check("the live line notes when it noticed the person had stopped, and when their words were written down", /if \(!ev\.on\) c\.stoppedAt = Date\.now\(\);/.test(line) && /if \(!ev\.final\) return;\s+c\.writtenAt = Date\.now\(\);/.test(line));
  check("…hands that on right before the request goes to JobFlex", line.indexOf("optsRef.current.onHandOn?.({ sinceVoiceMs:") > 0 && line.indexOf("optsRef.current.onHandOn?.({ sinceVoiceMs:") < line.indexOf("reply = await optsRef.current.ask(text, { spoken: true, heard });"));
  check("…and tells the answer's first sound once — never the voice's own 'one sec' before it", /c\.answerAt = Date\.now\(\);\s+respond\(c, liveSay\(output\), true\);/.test(line) && /if \(ev\.on && c\.answerAt\) \{\s+c\.answerAt = 0;\s+optsRef\.current\.onVoiceStart\?\.\(\);/.test(line));
  check("both screens wire the line's clock to the request's trace", /useOperatorCall\(\{ ask, isBusy, onError: setVoiceError, onHandOn: noteHandOn, onVoiceStart: noteVoiceStart \}\)/.test(sheet) && /onHandOn: noteHandOn,\s+onVoiceStart: noteVoiceStart,/.test(desk));
  check("an approved change still resolves the person anew before it runs", /const actor = await actorFor\(a\.organizationId, a\.userId, a\.channel as AssistantActor\["channel"\]\);/.test(engine));
}

console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);
