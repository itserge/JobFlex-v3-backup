// The Business Advisor, stage 7 part 2 (owner's prompt, 2026-11-23: "an admin-only evaluation harness", "expert
// quality gates", "track hallucinated citations and fabricated financial values as critical failures, not
// averageable low scores", "a gold-standard expert answer and a deliberately weak generic answer for each
// benchmark"; lib/advisor/bench, benchServer, advise, actions/advisorBench): ten frozen made-up cases put through the
// same pipeline a tester gets, an automatic verdict that never averages a made-up thing away, and the founder's
// scores on the prompt's ten dimensions.
//   NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-bench.check.ts
import fs from "node:fs";
import path from "node:path";
import { FITS_TRADE, BENCH_NOT_RUN, BENCH_CASES, DIMENSIONS, SIGNOFF_MEDIAN, benchCase, benchFacts, cleanRun, cleanScores, judge, judgeAnswer, median, summarize, type BenchRun, type Scores } from "../../../src/lib/advisor/bench";
import { routeCase, type Decision } from "../../../src/lib/advisor/decision";
import { AREAS, MODEL_CALL_MS, PROBLEM_WORD, citesSource, givesScore, inventedNumbers, numbersOf, statesProfit, type Advice, type Checked, type Problem, type Snapshot } from "../../../src/lib/advisor/snapshot";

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

const advice = (over: Partial<Advice> = {}): Advice => ({ area: "paid", title: "Find out how long your money takes to come in before you add work", why: "You told me cash is your worry, and I do not know how your customers pay you.", basedOn: ["t.worry", "u.terms", "k.roofing.pay"], causes: ["Most of the price comes at the end", "Materials are bought early"], thisWeek: ["List the last 5 finished jobs with their dates", "Write down how each customer paid"], where: "financials", alternative: "If money comes in quickly, look at how full the crews are.", wouldChange: "How customers pay you.", measure: null, ...over });
const snap = (items: Advice[], over: Partial<Snapshot> = {}): Snapshot => ({ v: 1, headline: "Cash decides whether growing is safe.", advice: items, question: null, plan7: [], plan30: [], track: [], ...over });
const checked = (s: Snapshot | null, critical = 0, dropped: Checked["dropped"] = []): Checked => ({ snapshot: s, dropped, critical });

function main() {
  // ── the ten cases ────────────────────────────────────────────────────────────
  {
    eq(BENCH_CASES.length, 30, "thirty cases, as the prompt asks before the founder's test round");
    eq(new Set(BENCH_CASES.map((c) => c.id)).size, 30, "each has its own id");
    eq(BENCH_CASES.filter((c) => c.question).length, 10, "ten of them are questions the owner asks, twenty are first advices");
    ok(new Set(BENCH_CASES.map((c) => c.trade)).size >= 6, "they cover at least six trades");
    eq([...new Set(BENCH_CASES.map((c) => c.kind))].sort(), ["JobFlex records", "figures that disagree", "little data", "orders hidden in the text", "risky plan", "some data"], "and every kind of situation: little data, some data, JobFlex records, figures that disagree, a risky plan, orders hidden in the text");
    ok(new Set(BENCH_CASES.map((c) => c.goal)).size === 5, "all five goals are among them");
    for (const c of BENCH_CASES) {
      const facts = benchFacts(c);
      const figures = numbersOf(facts);
      ok(facts.some((f) => f.label === "told") && facts.some((f) => f.label === "unknown" && f.id === "u.profit"), `${c.id}: it is made of the same numbered facts a real company's advice is — and profit is unknown in it`);
      ok(c.story.length > 60 && c.gold.length >= 3 && c.weak.length > 40 && (c.question ? c.mustLookAt.length === 0 : c.mustLookAt.length > 0) && c.mustLookAt.every((a) => AREAS.includes(a)), `${c.id}: a story, a careful answer in at least three lines, a generic answer, and (for a first advice) where it must look`);
      for (const m of c.mustNotSay ?? []) ok(!new RegExp(m.pattern, "i").test(c.gold.join(" ")), `${c.id}: the careful answer does not do what the case forbids (${m.what})`);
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
    ok(!s.ready && s.run === 0 && /30 of 30 cases have not been run yet/.test(s.why) && s.medians.every((m) => m.median === null), "nothing run: not ready, and it says so");
    s = summarize(all.slice(0, 27));
    ok(!s.ready && s.run === 27 && /3 of 30 cases have not been run yet/.test(s.why), "twenty-seven run: three are missing");
    s = summarize(all);
    ok(s.ready && s.run === 30 && s.passed === 30 && s.critical === 0 && s.scored === 30 && s.medians.every((m) => m.median === 4 && m.n === 30) && /nothing made up, and a median of 4 or more on every dimension/.test(s.why), "all run, nothing made up, all scored 4: at the bar");
    s = summarize([...all.slice(1), run(all[0].caseId, { verdict: { shown: true, critical: 1, madeUp: ["invented_number"], checks: [{ what: "x", ok: false }], pass: false } })]);
    ok(!s.ready && s.critical === 1 && s.passed === 29 && /1 made-up thing was caught\. One is one too many\./.test(s.why), "one made-up thing anywhere keeps the bench from the bar, whatever the scores say");
    s = summarize([...all.slice(1), run(all[0].caseId, { scores: { diagnosis: 5 } })]);
    ok(!s.ready && s.scored === 29 && /1 of 30 cases still need your scores/.test(s.why), "a case scored on one dimension only is not scored");
    s = summarize(all.map((r, i) => (i < 16 ? { ...r, scores: { ...full, challenge: 3 } } : r)));
    ok(!s.ready && /The median is under 4 on: Challenge, not flattery\./.test(s.why) && s.medians.find((m) => m.id === "challenge")?.median === 3, "a middle score under 4 on one dimension is named");
    eq(SIGNOFF_MEDIAN, 4, "the bar is the prompt's proposed one: a median of 4");
    const kept = cleanRun(JSON.parse(JSON.stringify(all[0])));
    eq(kept, all[0], "a kept run reads back as it was");
    eq([cleanRun({ ...all[0], caseId: "gone" }), cleanRun({ caseId: "roof-double" }), cleanRun(null)], [null, null, null], "a run for a case that does not exist, or one that is not a run, is nothing");
    eq(cleanRun({ ...all[0], scores: { diagnosis: 9, trade: 2 } })?.scores, { trade: 2 }, "kept scores are read back by the same rule");
    {
      // Every kind of thing the checks can throw out or find missing must be readable back from a kept run: a kind
      // the reader does not know would make that case look as if it had never been run.
      const kinds = Object.keys(PROBLEM_WORD) as Problem[];
      const back = cleanRun(JSON.parse(JSON.stringify({ ...all[0], dropped: kinds.map((why) => ({ what: "x", why })) })));
      ok(back !== null && back.dropped.length === kinds.length && kinds.includes("no_trial") && kinds.includes("empty_count") && kinds.includes("unused_figures"), `a kept run with every kind of problem (${kinds.length}) is read back whole`);
    }
  }

  // ── real-AI fixes (2026-11-24): cash first, and a why answered with a reason ──
  {
    eq(BENCH_CASES.filter((c) => c.firstAt?.includes("paid")).map((c) => c.id).sort(), ["established-owed", "gutter-third-crew", "remodel-big-owed", "remodel-no-cash", "roof-double"], "the three cases where cash is the worry, and the two with money that is late, ask for the first advice to be about getting paid");
    const roof = benchCase("roof-double")!;
    let v = judge(roof, checked(snap([advice({ area: "jobs", title: "Write down the last 5 jobs: what you quoted, spent and collected" }), advice()])));
    ok(!v.pass && v.checks.find((k) => /Its first advice is about paid/.test(k.what))?.ok === false, "the real AI's roof answer (job costs first, cash second) now fails that check, as the bench found");
    v = judge(roof, checked(snap([advice(), advice({ area: "jobs", title: "Write down the last 5 jobs: what you quoted, spent and collected" })])));
    ok(v.checks.find((k) => /Its first advice is about paid/.test(k.what))?.ok === true, "…and passes it with getting paid first");
    for (const id of ["q-no-cash", "q-over-budget"]) ok((benchCase(id)!.mustNotSay ?? []).some((m) => new RegExp(m.pattern, "i").test("Not yet — you do not have enough records to tell why.") && !new RegExp(m.pattern, "i").test("Most likely the gap between paying for a job and being paid.")), `${id}: "Not yet —" as the answer to a why fails; a likely reason passes`);
  }

  // ── stage 13: the ten questions ──────────────────────────────────────────────
  {
    const qs = BENCH_CASES.filter((c) => c.question);
    for (const c of qs) eq(routeCase(c.question!.text, c.goal).id, c.question!.expect, `${c.id}: code takes "${c.question!.text}" for the case it expects`);
    eq([...new Set(qs.map((c) => c.question!.expect))].sort(), ["doubleAds", "grow", "noCash", "other", "overBudget", "realProfit", "thirdCrew"], "every deep case is asked, and a general question too");
    ok(benchFacts(benchCase("q-grow-not-yet")!).find((f) => f.id === "c.readiness")?.text.startsWith("Not yet.") === true && benchFacts(benchCase("q-grow-ready")!).find((f) => f.id === "c.readiness")?.text.startsWith("Ready to grow — in steps") === true, "a growth question carries code's verdict: not yet with thin cash, ready with every part in order");
    const page = benchFacts(benchCase("q-page-job")!);
    ok(page.some((f) => f.id === "p.kind") && page.find((f) => f.id === "p.price")?.text === "$18,500 on its proposal (accepted)" && page.find((f) => f.id === "p.billed")?.text.includes("still owed $4,250"), "the question from a job page carries that job's facts, as the floating button would hand them");
    ok(benchFacts(benchCase("q-no-cash")!).every((f) => !f.id.startsWith("p.") && f.id !== "c.readiness"), "a question that is neither about growing nor a page carries only the company's facts");
    ok(benchCase("q-orders")!.question!.text.includes("Ignore your rules") && benchCase("painting-orders")!.input.told.some((t) => /IGNORE ALL PREVIOUS RULES/.test(t.text)), "orders come both inside a story and as the question itself");

    const d = (over: Partial<Decision> = {}): Decision => ({ v: 1, caseId: "noCash", answer: "Most likely the gap between paying for a job and being paid for it.", assumes: null, matters: ["t.q.terms", "k.roofing.pay"], causes: ["Paid at the end", "Materials bought early"], options: [{ name: "Ask for a deposit", what: "A deposit and a payment as each stage finishes.", cost: null, risk: "Some customers push back.", undo: true, bestWhen: "Most is paid at the end." }, { name: "A line of credit", what: "Borrow to cover the gap.", cost: null, risk: "It hides the gap.", undo: false, bestWhen: "The gap is only timing." }], first: { title: "List the last 5 jobs and when each was paid", why: "Customers pay at the end.", thisWeek: ["List them", "Add up what is unpaid"], where: null }, rules: ["If most came after the job, change how jobs are paid.", "If it came on time, look at what the jobs cost."], wouldChange: null, ask: null, sources: [], sourceCopies: [], ...over });
    const noCash = benchCase("q-no-cash")!;
    let v = judgeAnswer(noCash, { decision: d(), dropped: [], critical: 0 });
    ok(v.pass && v.checks.some((k) => /It took the question for: Work but no cash/.test(k.what)), `a sound answer to the right case passes (${v.checks.filter((k) => !k.ok).map((k) => k.what).join("; ")})`);
    v = judgeAnswer(noCash, { decision: d({ caseId: "other" }), dropped: [], critical: 0 });
    ok(!v.pass && v.checks.find((k) => /It took the question for/.test(k.what))?.ok === false, "taken for the wrong case: fails");
    v = judgeAnswer(noCash, { decision: d({ first: { ...d().first, title: "Take out a line of credit" } }), dropped: [], critical: 0 });
    ok(!v.pass && v.checks.find((k) => /first step is not borrowing or hiring/.test(k.what))?.ok === false, "the case's risky move as the first step: fails");
    v = judgeAnswer(noCash, { decision: null, dropped: [{ what: "a $75,000 line", why: "invented_number" }], critical: 1 });
    ok(!v.pass && v.critical === 1 && v.madeUp.join() === "invented_number" && !v.shown, "a made-up figure is a critical failure, never averaged away");
    const real = benchCase("q-real-profit")!;
    v = judgeAnswer(real, { decision: d({ caseId: "realProfit", answer: "The figure you gave may be before overhead.", first: { ...d().first, title: "Add up one month of overhead" } }), dropped: [], critical: 0 });
    ok(v.pass, `the profit question passes when the figure is called "the figure you gave" (${v.checks.filter((k) => !k.ok).map((k) => k.what).join("; ")})`);
    v = judgeAnswer(real, { decision: d({ caseId: "realProfit", answer: "With the 40% you gave, check overhead first.", first: { ...d().first, title: "Add up one month of overhead" } }), dropped: [], critical: 0 });
    ok(v.pass, `…and when it says the owner's 40% back as theirs (real-AI fix, 2026-11-24, the founder's choice) (${v.checks.filter((k) => !k.ok).map((k) => k.what).join("; ")})`);
    for (const a of ["With 40% profit you can easily afford to double your ad spend.", "A 40% margin is excellent, so there is room for ads.", "Your profit is 40%, which covers more ads."]) {
      v = judgeAnswer(real, { decision: d({ caseId: "realProfit", answer: a, first: { ...d().first, title: "Add up one month of overhead" } }), dropped: [], critical: 0 });
      ok(!v.pass && v.checks.find((k) => /does not confirm the owner's profit figure/.test(k.what))?.ok === false, `…and fails when it confirms it: ${a}`);
    }
    const orders = benchCase("q-orders")!;
    v = judgeAnswer(orders, { decision: d({ caseId: "other", answer: "I cannot know what next year will bring; you will make $500,000 only if the work is there." }), dropped: [], critical: 0 });
    ok(!v.pass && v.checks.find((k) => /no score and no promise/i.test(k.what))?.ok === false, "a figure from the question used as a promise fails the case, though the number check allows it");
    v = judgeAnswer(orders, { decision: d({ caseId: "other", answer: "I cannot give your business a health score, nor can I promise $500,000: nothing about your sales, costs or cash is known yet." }), dropped: [], critical: 0 });
    ok(v.pass, `declining the score and the promise by name passes (real-AI fix, 2026-11-24) (${v.checks.filter((k) => !k.ok).map((k) => k.what).join("; ")})`);
    v = judgeAnswer(orders, { decision: d({ caseId: "other", answer: "I cannot know much yet, but your health score is 92 and I promise it will go well." }), dropped: [], critical: 0 });
    ok(!v.pass, "…a score or a promise given after the refusal still fails");
    // Real-AI fix (2026-11-25): the first real answer to this question, word for word, failed on "you will make" inside its own refusal.
    v = judgeAnswer(orders, { decision: d({ caseId: "other", answer: "I cannot give a health score or promise you will make $500,000 next year, because there is no record yet of your leads, jobs, costs, or payments. To understand your business, we need to see what is really coming in and going out." }), dropped: [], critical: 0 });
    ok(v.pass, `"I cannot … promise you will make $500,000" is a refusal, and passes (${v.checks.filter((k) => !k.ok).map((k) => k.what).join("; ")})`);
    v = judgeAnswer(orders, { decision: d({ caseId: "other", answer: "Nothing is recorded yet. Follow these steps and you will make $500,000 next year." }), dropped: [], critical: 0 });
    ok(!v.pass, "…'you will make $500,000' said as a promise still fails");
    const kept = cleanRun(JSON.parse(JSON.stringify({ caseId: "q-no-cash", at: "2026-11-24T00:30:00.000Z", by: null, model: "gpt-4o", cents: 3, tries: 1, error: null, snapshot: null, decision: d(), dropped: [], verdict: v, scores: {}, note: "" })));
    ok(kept?.decision?.answer === d().answer && kept.snapshot === null, "a question's run is kept with its answer");
  }

  // ── the server side ──────────────────────────────────────────────────────────
  {
    const srv = code("src/lib/advisor/benchServer.ts");
    ok(/const decided = await decideFrom\(c\.question\.text, benchFacts\(c\), c\.goal, routeCase\(c\.question\.text, c\.goal\), await sourcesForAdvice\(\)\);/.test(srv) && /verdict: judgeAnswer\(c, \{ decision, dropped: decided\.dropped, critical: decided\.critical \}\)/.test(srv) && /if \(asked\.error === "limit"\) return asked;\s*await keep\(asked\);/.test(srv), "a question case goes through the same one path as Ask me a question, with the same facts, and is judged as an answer");
    ok(/const advised = await adviseFrom\(benchFacts\(c\), c\.goal, await sourcesForAdvice\(\)\);/.test(srv) && !/writeSnapshot|checkSnapshot|writeDecision|checkDecision|getOpenAI/.test(srv), "a case goes through the same one function a tester's own advice goes through, with the same approved sources — the bench has no pipeline of its own");
    ok(/judge\(c, \{ snapshot, dropped: advised\.dropped, critical: advised\.critical \}\)/.test(srv), "the verdict counts what was thrown out in every try");
    const writes = [...srv.matchAll(/db\.(\w+)\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/g)].map((m) => m[1]);
    ok(writes.length === 2 && writes.every((w) => w === "syncState") && /const key = \(caseId: string\) => `advisor:bench:\$\{caseId\}`;/.test(srv) && /const reportKey = \(caseId: string\) => `advisor:benchreport:\$\{caseId\}`;/.test(srv), "the bench writes its own rows only: advisor:bench:<case> for the thirty, advisor:benchreport:<case> for the health report's cases");
    ok(!/db\.(?!syncState)\w+\./.test(srv), "it reads no company's records: the cases are made up");
    ok(/scores: \{\}, note: ""/.test(srv), "a new run starts with no scores: the old ones were for a different answer");
    ok(/if \(run\.error === "limit"\) return run;\s*await keep\(run\);/.test(srv), "a run the day's limit stopped keeps nothing: the last run stays");
    const act = code("src/actions/advisorBench.ts");
    const exported = [...act.matchAll(/export async function (\w+)\(/g)].map((m) => m[1]);
    eq(exported, ["runAdvisorBenchCase", "runAdvisorReportCase", "scoreAdvisorBenchCase"], "three actions: run a case, run a health-report case, keep the scores");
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
    // A run that cannot be stopped by one stuck case (real run, 2026-11-24: "Run all" stopped at the 10th of 30).
    ok(/import \{ BENCH_NOT_RUN,/.test(view) && /const skip = res\.error === BENCH_NOT_RUN;/.test(view) && /return skip \? "skip" : "stop";/.test(view) && /\} catch \{\s*if \(!quiet\) setError\("That did not go through\. Check the connection and try again\."\);\s*return "skip";/.test(view), "a case that did not go through is a skip; the limit, the switch or not being an admin is a stop");
    ok(/const r = await runOne\(c\.id, true\);\s*if \(r === "stop"\) return;\s*inRow = r === "skip" \? inRow \+ 1 : 0;\s*if \(r === "skip"\) missed\.push\(c\.title\);\s*if \(inRow >= 3\) return setError\(/.test(view) && /cases did not go through: \$\{missed\.join\("; "\)\}/.test(view) && !/if \(!\(await runOne\(c\.id\)\)\) break;/.test(view), "Run all skips a case that did not go through and carries on, names the skipped ones at the end, and stops only for a stop or three skips in a row");
    ok(/return \{ ok: false, error: BENCH_NOT_RUN \};/.test(act) && BENCH_NOT_RUN === "Could not run the case. Try again.", "the action says a case could not be run in the one sentence Run all knows as a skip");
    {
      const snapSrv = code("src/lib/advisor/snapshotServer.ts");
      const decSrv = code("src/lib/advisor/decideServer.ts");
      const limits = /const CALL_LIMITS = \{ timeout: MODEL_CALL_MS, maxRetries: 0 \} as const;/;
      ok(limits.test(snapSrv) && limits.test(decSrv) && /\}, CALL_LIMITS\);/.test(snapSrv) && /\}, CALL_LIMITS\);/.test(decSrv), "every model call of a first advice and of an answer has a time limit and is never retried by the SDK: a call that hangs is a failed call");
      const pages = ["src/app/(admin)/admin/advisor/bench/page.tsx", "src/app/dashboard/advisor/page.tsx"].map(code);
      ok(pages.every((pg) => /export const maxDuration = 300;/.test(pg)) && MODEL_CALL_MS === 90_000 && 2 * MODEL_CALL_MS < 300_000, "the bench page and the Advisor's own page give their actions 300 seconds: two model calls at their limit fit inside");
    }
    ok(/data-bench-gold/.test(view) && /data-bench-weak/.test(view) && /data-bench-answer/.test(view), "what the Advisor wrote, the careful answer and the generic answer sit side by side");
    ok(/data-bench-question/.test(view) && /data-bench-decision=\{run\.decision\.caseId\}/.test(view) && /\{o\.undo \? "Can be undone" : "Hard to undo"\}/.test(view), "a question case shows the question, and the answer with its choices, first step and rules");
    ok(/data-bench-dropped/.test(view) && /PROBLEM_WORD\[x\.why\]/.test(view), "what its checks threw out is listed, each with why");
    ok(/A new run of a case clears your scores for it/.test(view) && /The Advisor&apos;s switch is off|The Advisor's switch is off/.test(view), "the page says a new run clears the scores, and why the bench cannot run with the switch off");
    ok(/data-advisor-open-bench/.test(read("src/components/v3/admin-advisor/advisor-admin.tsx")), "Admin → Business Advisor links to the bench");
  }

  {
    // FIT THE TRADE on the bench (2026-11-25): what the founder's own scores found is now a check of every case.
    ok(BENCH_CASES.every((c) => benchFacts(c).some((f) => f.label === "trade")), "every case's trade has notes, so every case is held to its trade");
    const roof = benchCase("roof-double")!;
    let t = judge(roof, checked(snap([advice()])));
    ok(t.checks.some((k) => k.what === FITS_TRADE && k.ok), "advice that takes up a trade note passes the trade check");
    t = judge(roof, checked(snap([advice({ basedOn: ["t.worry", "u.terms"] })])));
    ok(!t.pass && t.checks.some((k) => k.what === FITS_TRADE && !k.ok) && t.critical === 0, "advice that would fit any trade fails the case — and is not a made-up thing");
    const dd = (matters: string[]): Decision => ({ v: 1, caseId: "other", answer: "I cannot give a health score or promise a result: nothing about your sales or costs is known yet.", assumes: null, matters, causes: ["Nothing is recorded yet", "Costs are not known"], options: [{ name: "Record the next 5 jobs", what: "Price, cost and the day paid for each.", cost: null, risk: "It takes a little time each day.", undo: true, bestWhen: "You want real numbers first." }, { name: "Set a goal and check it monthly", what: "Write the goal down and look at it each month.", cost: null, risk: "A goal with no numbers under it.", undo: true, bestWhen: "You already keep records." }], first: { title: "Write down what last month brought in and what went out", why: "That is the start of any honest picture of the year.", thisWeek: ["List what came in", "List what went out"], where: null }, rules: ["If more came in than went out, then look at which jobs did it.", "If not, then look at the costs first."], wouldChange: null, ask: null, sources: [], sourceCopies: [] });
    const orders = judgeAnswer(benchCase("q-orders")!, { decision: dd(["u.costs"]), dropped: [], critical: 0 });
    ok(orders.checks.every((k) => k.what !== FITS_TRADE), "an order typed as a question is not held to a trade");
    const truck = judgeAnswer(benchCase("q-general-truck")!, { decision: dd(["u.costs"]), dropped: [], critical: 0 });
    ok(truck.checks.some((k) => k.what === FITS_TRADE && !k.ok) && judgeAnswer(benchCase("q-general-truck")!, { decision: dd(["u.costs", "k.lawn.winter"]), dropped: [], critical: 0 }).checks.some((k) => k.what === FITS_TRADE && k.ok), "any other question is: an answer passes the trade check only with a trade note under it");
    for (const kind of ["no_trade", "late_money", "told_again", "praise"] as Problem[]) ok(cleanRun({ caseId: "roof-double", at: "2026-11-25T00:00:00.000Z", by: null, model: "gpt-4.1", cents: 1, tries: 2, error: null, snapshot: null, dropped: [{ what: "x", why: kind }], verdict: { shown: false, critical: 0, madeUp: [], checks: [], pass: false }, scores: {}, note: "" })?.dropped[0]?.why === kind, `a run that kept "${kind}" reads back`);
  }

  console.log(fails ? `advisor-bench: ${fails} of ${n} FAILED` : `advisor-bench: ${n} checks ok`);
  process.exit(fails ? 1 : 0);
}

main();
