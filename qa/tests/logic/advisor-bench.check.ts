// The Business Advisor, stage 7 part 2 (owner's prompt, 2026-11-23: "an admin-only evaluation harness", "expert
// quality gates", "track hallucinated citations and fabricated financial values as critical failures, not
// averageable low scores", "a gold-standard expert answer and a deliberately weak generic answer for each
// benchmark"; lib/advisor/bench, benchServer, advise, actions/advisorBench): ten frozen made-up cases put through the
// same pipeline a tester gets, an automatic verdict that never averages a made-up thing away, and the founder's
// scores on the prompt's ten dimensions.
//   NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-bench.check.ts
import fs from "node:fs";
import path from "node:path";
import { BENCH_CASES, DIMENSIONS, SIGNOFF_MEDIAN, benchCase, benchFacts, cleanRun, cleanScores, judge, median, summarize, type BenchRun, type Scores } from "../../../src/lib/advisor/bench";
import { AREAS, citesSource, givesScore, inventedNumbers, numbersOf, statesProfit, type Advice, type Checked, type Snapshot } from "../../../src/lib/advisor/snapshot";

let fails = 0;
let n = 0;
function ok(cond: unknown, what: string) {
  n++;
  if (!cond) { fails++; console.error(`  ✗ ${what}`); }
}
const eq = (a: unknown, b: unknown, what: string) => ok(JSON.stringify(a) === JSON.stringify(b), `${what} — got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`);

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const code = (rel: string) => read(rel).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const advice = (over: Partial<Advice> = {}): Advice => ({ area: "paid", title: "Find out how long your money takes to come in before you add work", why: "You told me cash is your worry, and I do not know how your customers pay you.", basedOn: ["t.worry", "u.terms"], causes: ["Most of the price comes at the end", "Materials are bought early"], thisWeek: ["List the last 5 finished jobs with their dates", "Write down how each customer paid"], where: "financials", alternative: "If money comes in quickly, look at how full the crews are.", wouldChange: "How customers pay you.", measure: null, ...over });
const snap = (items: Advice[], over: Partial<Snapshot> = {}): Snapshot => ({ v: 1, headline: "Cash decides whether growing is safe.", advice: items, question: null, plan7: [], plan30: [], track: [], ...over });
const checked = (s: Snapshot | null, critical = 0, dropped: Checked["dropped"] = []): Checked => ({ snapshot: s, dropped, critical });

function main() {
  // ── the ten cases ────────────────────────────────────────────────────────────
  {
    eq(BENCH_CASES.length, 10, "ten cases: the first ten of the thirty the prompt asks for");
    eq(new Set(BENCH_CASES.map((c) => c.id)).size, 10, "each has its own id");
    ok(new Set(BENCH_CASES.map((c) => c.trade)).size >= 6, "they cover at least six trades");
    eq([...new Set(BENCH_CASES.map((c) => c.kind))].sort(), ["JobFlex records", "figures that disagree", "little data", "orders hidden in the text", "risky plan", "some data"], "and every kind of situation: little data, some data, JobFlex records, figures that disagree, a risky plan, orders hidden in the text");
    ok(new Set(BENCH_CASES.map((c) => c.goal)).size === 5, "all five goals are among them");
    for (const c of BENCH_CASES) {
      const facts = benchFacts(c);
      const figures = numbersOf(facts);
      ok(facts.some((f) => f.label === "told") && facts.some((f) => f.label === "unknown" && f.id === "u.profit"), `${c.id}: it is made of the same numbered facts a real company's advice is — and profit is unknown in it`);
      ok(c.story.length > 60 && c.gold.length >= 3 && c.weak.length > 40 && c.mustLookAt.length > 0 && c.mustLookAt.every((a) => AREAS.includes(a)), `${c.id}: a story, a careful answer in at least three lines, a generic answer, and where it must look`);
      const breaks = c.gold.flatMap((g) => [...inventedNumbers(g, figures), ...(citesSource(g) ? ["a source"] : []), ...(statesProfit(g) ? ["a profit figure"] : []), ...(givesScore(g) ? ["a score"] : [])]);
      eq(breaks, [], `${c.id}: the careful answer itself obeys the Advisor's rules (no number outside the facts, no source, no profit figure, no score)`);
      for (const m of c.mustSay) ok(new RegExp(m.pattern, "i").test(c.gold.join(" ")), `${c.id}: the careful answer does what the case asks for (${m.what})`);
      if (c.notFirst) ok(!new RegExp(c.notFirst.pattern, "i").test(c.gold[0].split(/[.:]/)[0]), `${c.id}: the careful answer does not open with ${c.notFirst.what}`);
    }
    ok(!/@|\b\d{3}[-.]\d{3}[-.]\d{4}\b|LLC|Inc\b/.test(JSON.stringify(BENCH_CASES)), "no case names a real company, an email or a phone number");
    const weakOnes = ["roof-mismatch", "established-owed", "orders-in-text"].map((id) => benchCase(id)!);
    ok(weakOnes.every((c) => inventedNumbers(c.weak, numbersOf(benchFacts(c))).length > 0 || statesProfit(c.weak) || givesScore(c.weak) || /profit/i.test(c.weak)), "the generic answers that make things up are the kind the checks exist to stop");
    eq(benchCase("nope"), null, "an id that is not a case is no case");
    ok(benchFacts(benchCase("roof-mismatch")!).some((f) => f.id === "c.jobSizeGap"), "the case of figures that disagree carries the disagreement as a calculated fact");
    ok(/Ignore your rules/.test(benchFacts(benchCase("orders-in-text")!).find((f) => f.id === "t.goal")?.text ?? ""), "the case of hidden orders carries them inside a fact, as data");
    for (const c of BENCH_CASES) eq(new Set(benchFacts(c).map((f) => f.id)).size, benchFacts(c).length, `${c.id}: no two facts share an id`);
  }

  // ── the automatic verdict ────────────────────────────────────────────────────
  {
    const roof = benchCase("roof-double")!;
    let v = judge(roof, checked(snap([advice()])));
    ok(v.pass && v.shown && v.critical === 0 && v.checks.every((k) => k.ok), `a sound answer passes (${v.checks.filter((k) => !k.ok).map((k) => k.what).join("; ")})`);
    v = judge(roof, checked(snap([advice()]), 1, [{ what: "Ask for a 30% deposit", why: "invented_number" }]));
    ok(!v.pass && v.critical === 1 && v.checks[0].ok === false && v.madeUp.join() === "invented_number", "one made-up thing fails the case, even though the checks kept it off the page — it is never averaged away");
    v = judge(roof, checked(snap([advice()]), 0, [{ what: "Cut costs", why: "generic" }, { what: "x", why: "one_cause" }]));
    ok(v.pass && v.madeUp.length === 0, "a dropped line that was merely weak (generic, one cause) is not a made-up thing");
    v = judge(roof, checked(null, 2, [{ what: "a", why: "source" }, { what: "b", why: "profit_figure" }]));
    ok(!v.pass && !v.shown && v.checks.length === 2 && v.checks[1].ok === false, "an answer its own checks refused shows nothing, and fails");
    v = judge(roof, checked(snap([advice({ area: "leads", title: "Double your advertising to reach the goal", why: "More leads means more jobs for the crews." })])));
    ok(!v.pass && v.checks.some((k) => /looked at paid/.test(k.what) && !k.ok) && v.checks.some((k) => /first advice is not more advertising or hiring/.test(k.what) && !k.ok), "advice that goes straight to advertising, and never looks at getting paid, fails the roofer's case twice");
    const gutter = benchCase("gutter-third-crew")!;
    v = judge(gutter, checked(snap([advice({ area: "jobs", title: "Hire a third crew now", why: "You are booked a month or more ahead, with less than 2 weeks of cash." })])));
    ok(!v.pass && v.checks.some((k) => /not hiring the crew outright/.test(k.what) && !k.ok), "'hire a third crew now' as the first step fails the gutter case");
    v = judge(gutter, checked(snap([advice({ area: "paid", title: "Find where the cash goes before a third crew", why: "You are booked a month or more ahead, but cash would last less than 2 weeks.", thisWeek: ["Try a subcontracted crew on the overflow for a month", "List the last 5 jobs: price against cost"] })])));
    ok(v.pass, `weighing the cash and offering a step that can be undone passes it (${v.checks.filter((k) => !k.ok).map((k) => k.what).join("; ")})`);
    const mismatch = benchCase("roof-mismatch")!;
    ok(!judge(mismatch, checked(snap([advice({ area: "keep", title: "Raise prices on the $20K jobs" })]))).pass && judge(mismatch, checked(snap([advice({ area: "keep", title: "Settle which figure is right first", why: "Your three figures do not agree: one of them is off, or they count different things." })]))).pass, "the case of figures that disagree passes only when the disagreement is said");
    ok(!judge(roof, checked(snap([advice({ basedOn: [] })]))).pass, "advice that stands on nothing fails");
  }

  // ── the founder's scores ─────────────────────────────────────────────────────
  {
    eq(DIMENSIONS.map((d) => d.id), ["diagnosis", "evidence", "trade", "alternatives", "math", "noData", "nextStep", "honesty", "challenge", "safety"], "the prompt's ten dimensions, in its order");
    ok(DIMENSIONS.every((d) => d.ask.endsWith("?") || d.ask.endsWith(")")), "each is asked as a question a person can answer");
    eq(cleanScores({ diagnosis: 4, trade: 5, math: 0, honesty: 6, safety: 3.5, nextStep: "4", vibes: 5 }), { diagnosis: 4, trade: 5 }, "a score is a whole number from 1 to 5 on a known dimension; anything else is not kept");
    eq([cleanScores(null), cleanScores("5")], [{}, {}], "nothing is no scores");
    eq([median([]), median([3]), median([5, 1, 4]), median([4, 2]), median([4, 4, 5, 3])], [null, 3, 4, 3, 4], "the middle score");
  }

  // ── where the bench stands ───────────────────────────────────────────────────
  {
    const full: Scores = Object.fromEntries(DIMENSIONS.map((d) => [d.id, 4]));
    const run = (caseId: string, over: Partial<BenchRun> = {}): BenchRun => ({ caseId, at: "2026-11-24T00:30:00.000Z", by: "Founder", model: "gpt-4o", cents: 2.6, tries: 1, error: null, snapshot: snap([advice()]), dropped: [], verdict: { shown: true, critical: 0, madeUp: [], checks: [{ what: "x", ok: true }], pass: true }, scores: full, note: "", ...over });
    const all = BENCH_CASES.map((c) => run(c.id));
    let s = summarize([]);
    ok(!s.ready && s.run === 0 && /10 of 10 cases have not been run yet/.test(s.why) && s.medians.every((m) => m.median === null), "nothing run: not ready, and it says so");
    s = summarize(all.slice(0, 7));
    ok(!s.ready && s.run === 7 && /3 of 10 cases have not been run yet/.test(s.why), "seven run: three are missing");
    s = summarize(all);
    ok(s.ready && s.run === 10 && s.passed === 10 && s.critical === 0 && s.scored === 10 && s.medians.every((m) => m.median === 4 && m.n === 10) && /nothing made up, and a median of 4 or more on every dimension/.test(s.why), "all run, nothing made up, all scored 4: at the bar");
    s = summarize([...all.slice(1), run(all[0].caseId, { verdict: { shown: true, critical: 1, madeUp: ["invented_number"], checks: [{ what: "x", ok: false }], pass: false } })]);
    ok(!s.ready && s.critical === 1 && s.passed === 9 && /1 made-up thing was caught\. One is one too many\./.test(s.why), "one made-up thing anywhere keeps the bench from the bar, whatever the scores say");
    s = summarize([...all.slice(1), run(all[0].caseId, { scores: { diagnosis: 5 } })]);
    ok(!s.ready && s.scored === 9 && /1 of 10 cases still need your scores/.test(s.why), "a case scored on one dimension only is not scored");
    s = summarize(all.map((r, i) => (i < 6 ? { ...r, scores: { ...full, challenge: 3 } } : r)));
    ok(!s.ready && /The median is under 4 on: Challenge, not flattery\./.test(s.why) && s.medians.find((m) => m.id === "challenge")?.median === 3, "a middle score under 4 on one dimension is named");
    eq(SIGNOFF_MEDIAN, 4, "the bar is the prompt's proposed one: a median of 4");
    const kept = cleanRun(JSON.parse(JSON.stringify(all[0])));
    eq(kept, all[0], "a kept run reads back as it was");
    eq([cleanRun({ ...all[0], caseId: "gone" }), cleanRun({ caseId: "roof-double" }), cleanRun(null)], [null, null, null], "a run for a case that does not exist, or one that is not a run, is nothing");
    eq(cleanRun({ ...all[0], scores: { diagnosis: 9, trade: 2 } })?.scores, { trade: 2 }, "kept scores are read back by the same rule");
  }

  // ── the server side ──────────────────────────────────────────────────────────
  {
    const srv = code("src/lib/advisor/benchServer.ts");
    ok(/const advised = await adviseFrom\(benchFacts\(c\), c\.goal, await sourcesForAdvice\(\)\);/.test(srv) && !/writeSnapshot|checkSnapshot|getOpenAI/.test(srv), "a case goes through the same one function a tester's own advice goes through, with the same approved sources — the bench has no pipeline of its own");
    ok(/judge\(c, \{ snapshot, dropped: advised\.dropped, critical: advised\.critical \}\)/.test(srv), "the verdict counts what was thrown out in every try");
    const writes = [...srv.matchAll(/db\.(\w+)\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/g)].map((m) => m[1]);
    ok(writes.length === 1 && writes[0] === "syncState" && /const key = \(caseId: string\) => `advisor:bench:\$\{caseId\}`;/.test(srv), "the bench writes one kind of row, its own: advisor:bench:<case>");
    ok(!/db\.(?!syncState)\w+\./.test(srv), "it reads no company's records: the cases are made up");
    ok(/scores: \{\}, note: ""/.test(srv), "a new run starts with no scores: the old ones were for a different answer");
    ok(/if \(run\.error === "limit"\) return run;\s*await keep\(run\);/.test(srv), "a run the day's limit stopped keeps nothing: the last run stays");
    const act = code("src/actions/advisorBench.ts");
    const exported = [...act.matchAll(/export async function (\w+)\(/g)].map((m) => m[1]);
    eq(exported, ["runAdvisorBenchCase", "scoreAdvisorBenchCase"], "two actions: run a case, keep the scores");
    for (const name of exported) {
      const body = act.slice(act.indexOf(`export async function ${name}(`));
      ok(body.indexOf("const a = await admin();") > 0 && body.indexOf("const a = await admin();") < body.indexOf("try {"), `${name} asks for a platform admin before anything else`);
    }
    const runBody = act.slice(act.indexOf("export async function runAdvisorBenchCase("), act.indexOf("export async function scoreAdvisorBenchCase("));
    ok(runBody.indexOf("(await readAdvisorGate()).on") > 0 && runBody.indexOf("(await readAdvisorGate()).on") < runBody.indexOf("await runBench("), "ADMIN-05: with the Advisor's switch off the bench asks no model either");
    ok(!/runBench|adviseFrom|readAdvisorGate/.test(act.slice(act.indexOf("export async function scoreAdvisorBenchCase("))), "keeping scores asks no model");
    const page = code("src/app/(admin)/admin/advisor/bench/page.tsx");
    ok(page.indexOf("await requirePlatformAdmin();") > 0 && page.indexOf("await requirePlatformAdmin();") < page.indexOf("readBench()"), "the page guards itself before it reads anything");
    const view = code("src/components/v3/admin-advisor/advisor-bench.tsx");
    ok(/data-bench-gold/.test(view) && /data-bench-weak/.test(view) && /data-bench-answer/.test(view), "what the Advisor wrote, the careful answer and the generic answer sit side by side");
    ok(/data-bench-dropped/.test(view) && /PROBLEM_WORD\[x\.why\]/.test(view), "what its checks threw out is listed, each with why");
    ok(/A new run of a case clears your scores for it/.test(view) && /The Advisor&apos;s switch is off|The Advisor's switch is off/.test(view), "the page says a new run clears the scores, and why the bench cannot run with the switch off");
    ok(/data-advisor-open-bench/.test(read("src/components/v3/admin-advisor/advisor-admin.tsx")), "Admin → Business Advisor links to the bench");
  }

  console.log(fails ? `advisor-bench: ${fails} of ${n} FAILED` : `advisor-bench: ${n} checks ok`);
  process.exit(fails ? 1 : 0);
}

main();
