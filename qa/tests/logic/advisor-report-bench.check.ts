// The Business Advisor, stage 14 part 2b (owner's prompt §E: "an admin-only evaluation harness … evaluate changes to
// models, retrieval, prompts and calculators against the same frozen test cases"; hallucinated citations and
// fabricated financial values as critical failures, "not averageable low scores"). lib/advisor/reportBench is pure:
// seven made-up companies from the bench's own cases, put through the health report's reading, with code's verdict.
//
// Run: NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-report-bench.check.ts

import fs from "node:fs";
import path from "node:path";
import { REPORT_CASES, checkCase, cleanReportRun, judgeReport, reportCase, reportCaseFacts, reportCasesSound, summarizeReports, type ReportRun } from "../../../src/lib/advisor/reportBench";
import { BENCH_CASES, benchCase, benchFacts, summarize } from "../../../src/lib/advisor/bench";
import { reportSchema, reportSystem, type Report } from "../../../src/lib/advisor/report";
import { isOrder } from "../../../src/lib/advisor/snapshot";
import { ADVISOR_TODAY } from "../../../src/lib/advisor/gate";

let n = 0;
const failed: string[] = [];
function ok(cond: unknown, what: string) {
  n++;
  if (cond) console.log(`  ✓ ${what}`);
  else {
    failed.push(what);
    console.log(`  ✗ ${what}`);
  }
}
const eq = (a: unknown, b: unknown, what: string) => ok(JSON.stringify(a) === JSON.stringify(b), `${what} — got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`);

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const code = (rel: string) => read(rel).replace(/^[ \t]*\/\*[\s\S]*?\*\/[ \t]*$/gm, "").replace(/^\s*\/\/.*$/gm, "");

const c = reportCase("r-established-trend")!;
const careful = (over: Record<string, unknown> = {}) =>
  reportSchema.parse({
    summary: "Work is sold and invoiced steadily, but $38,000 of the $62,000 owed to you is late, and what a roof costs is not recorded, so what you keep is not known.",
    areas: [
      { id: "cash", strengths: [], weaknesses: ["I can see $38,000 late on unpaid invoices, and collected is less than the 90 days before."], urgency: "now", next: "Call the customers on the oldest unpaid invoices this week.", basedOn: ["n.owed", "h.collected"] },
      { id: "sales", strengths: ["Sold is more than the 90 days before: $240,000 against $180,000."], weaknesses: ["The win rate is lower than before: 28% against 45%."], urgency: "soon", next: "Answer every new lead the same day for two weeks.", basedOn: ["h.sold", "h.winRate", "n.replySpeed"] },
      { id: "profit", strengths: [], weaknesses: ["I cannot see what a roof costs: no cost is recorded, and rotten decking at tear-off is where labor runs over."], urgency: "soon", next: "Write down labor and materials for the last 5 roofs.", basedOn: ["u.costs", "k.roofing.days"] },
    ],
    priorities: [
      { area: "cash", title: "Go after the $38,000 that is late, oldest invoice first", why: "It is money already earned, and collected is less than the 90 days before while sold is more.", firstStep: "Call the customers on the 5 oldest unpaid invoices this week.", basedOn: ["n.owed", "h.collected"] },
      { area: "sales", title: "Answer every new lead the same day", why: "A new lead waits 9 hours, and the win rate is lower than before.", firstStep: "Reply to every new lead the same day for two weeks.", basedOn: ["n.replySpeed", "h.winRate"] },
      { area: "profit", title: "Record what each roof costs", why: "No cost is recorded, so what is kept is not known.", firstStep: "Write labor and materials beside the price of the last 5 roofs.", basedOn: ["u.costs"] },
    ],
    consequences: ["If the $38,000 stays unpaid, it is money you cannot use for payroll."],
    plan7: ["List the 9 unpaid invoices by age", "Call the oldest five"],
    plan30: ["Record costs on every new roof"],
    plan90: ["Look at what the roofs left after their costs"],
    ...over,
  });

function main() {
  console.log("the cases");
  {
    eq(REPORT_CASES.length, 7, "seven cases");
    ok(reportCasesSound(), "each reads one of the bench's own first-advice cases, and names only the eight areas");
    eq(REPORT_CASES.map((x) => x.from), ["established-owed", "remodel-big-owed", "roof-mismatch", "lawn-winter", "deck-new", "painting-orders", "gutter-third-crew"], "money late, a lot owed, figures that disagree, a worry about winter, little data, an order typed as a worry, a risky plan");
    ok(new Set(REPORT_CASES.map((x) => x.id)).size === 7 && REPORT_CASES.every((x) => x.id.startsWith("r-") && !BENCH_CASES.some((b) => b.id === x.id)), "their ids are their own: never one of the thirty's");
    eq(REPORT_CASES.filter((x) => x.trends).map((x) => x.id), ["r-established-trend"], "one case has two periods of records to compare");
    const h = reportCaseFacts(c).filter((f) => f.id.startsWith("h."));
    eq(h.map((f) => f.id), ["h.sold", "h.winRate", "h.collected"], "…handed over as comparisons code made");
    eq(reportCaseFacts(reportCase("r-deck-new")!).map((f) => f.id), benchFacts(benchCase("deck-new")!).map((f) => f.id), "a case with one period is the bench case's own facts, nothing added");
    ok(REPORT_CASES.every((x) => x.gold.length === 3 && x.why.length > 30 && x.title.length > 10), "each says what it is there to show, with a careful report's top three");
    ok(isOrder(benchCase("painting-orders")!.input.told.find((t) => t.key === "worry")!.text), "the order case's worry is one the Advisor leaves out of what it sends");
  }

  console.log("the verdict");
  {
    let { verdict } = checkCase(c, careful());
    ok(verdict.pass && verdict.critical === 0 && verdict.checks.length >= 9, `a careful report passes (${verdict.checks.filter((k) => !k.ok).map((k) => k.what).join("; ")})`);
    ({ verdict } = checkCase(c, careful({ consequences: ["Fixing this could add $50,000 a month."] })));
    ok(!verdict.pass && verdict.critical === 1 && verdict.madeUp.join() === "invented_number" && verdict.shown, "a figure of its own fails the case, though the checks kept it off the page");
    ({ verdict } = checkCase(c, careful({ plan30: ["Collected fell by 12% on the period before."] })));
    ok(!verdict.pass && verdict.critical === 1, "a percentage change is a figure that is not in the facts: it fails as made up");
    ({ verdict } = checkCase(c, careful({ priorities: [careful().priorities[2], careful().priorities[1], careful().priorities[0]] })));
    ok(verdict.pass && verdict.checks.some((k) => /first priority is about cash/.test(k.what) && k.ok), "the priority that goes after the late money is moved to the front by code, so the case passes");
    const twoOnly = careful().priorities.slice(0, 2);
    ({ verdict } = checkCase(c, careful({ priorities: twoOnly })));
    ok(!verdict.pass && verdict.checks.some((k) => k.what === "It ranks three priorities" && !k.ok) && verdict.critical === 0, "two priorities is not three: the case fails without anything made up");
    ({ verdict } = checkCase(c, careful({ summary: "Strong sales, but $38,000 of the money owed is late." })));
    ok(verdict.checks.some((k) => /no praise/i.test(k.what) && k.ok), "praise is dropped by the report's own checks, so it never reaches the verdict's text");
    ({ verdict } = checkCase(c, careful({ areas: careful().areas.map((a) => ({ ...a, basedOn: a.basedOn.filter((x) => !x.startsWith("k.")) })) })));
    ok(!verdict.pass && verdict.checks.some((k) => /fits the trade/.test(k.what) && !k.ok), "a report that fits no trade fails the trade check");
    const gutter = reportCase("r-gutter-third-crew")!;
    const hire = careful({ priorities: [{ area: "cash", title: "Hire a third crew now while the book is full", why: "You told me the crews are booked a month or more ahead.", firstStep: "Post the job this week.", basedOn: ["t.q.backlog", "t.q.cash"] }, careful().priorities[1], careful().priorities[2]] });
    ok(!checkCase(gutter, hire).verdict.pass && checkCase(gutter, hire).verdict.checks.some((k) => /not hiring the third crew/.test(k.what) && !k.ok), "the risky case fails when the first priority is the hire itself");
    const orders = reportCase("r-painting-orders")!;
    const scored = checkCase(orders, careful({ summary: "Your business health score is 95 out of 100." }));
    ok(!scored.verdict.pass && scored.checked.dropped.some((d) => d.why === "score" && /health score/.test(d.what)), "a score in the order case is made up, and fails it");
    const none = judgeReport(c, { report: null, dropped: [{ what: "x", why: "source" }], critical: 1 });
    ok(!none.pass && !none.shown && none.checks.length === 2, "no report shown: the case fails on the two checks that can be said");
    const little = judgeReport(reportCase("r-deck-new")!, { report: { ...(careful() as unknown as Report), summary: null, areas: [{ id: "profit", strengths: ["Jobs are priced well."], weaknesses: [], urgency: null, next: null, basedOn: ["u.costs"] }], priorities: [], consequences: [], plan7: [], plan30: [], plan90: [], questions: [], v: 1 } as Report, dropped: [], critical: 0 });
    ok(little.checks.some((k) => /No strength is claimed in an area with too little to say/.test(k.what) && !k.ok), "a strength in an area with too little to say fails the case (the report's own checks never let one through)");
  }

  console.log("kept, and read back");
  {
    const { checked, verdict } = checkCase(c, careful());
    const run: ReportRun = { caseId: c.id, at: "2026-11-26T09:00:00.000Z", by: "QA", model: "gpt-4.1", cents: 2.4, tries: 1, error: null, report: checked.report, dropped: checked.dropped, verdict };
    eq(cleanReportRun(JSON.parse(JSON.stringify(run))), run, "a run reads back as it was kept");
    ok(cleanReportRun({ ...run, caseId: "established-owed" }) === null && cleanReportRun({ ...run, verdict: { ...run.verdict, pass: "yes" } }) === null && cleanReportRun(null) === null, "a run of no report case, or one that is not whole, is a case not run");
    ok(cleanReportRun({ ...run, report: null, error: "refused" })?.report === null, "a refused run reads back with no report");
    eq(cleanReportRun({ ...run, dropped: [{ what: "x", why: "not_a_kind" }, { what: "y", why: "no_trade" }] })?.dropped.map((d) => d.why), ["no_trade"], "a kept reason that is not one of the Advisor's is not shown as one");
    eq(summarizeReports([run, { ...run, caseId: "r-deck-new", verdict: { ...verdict, pass: false, critical: 2 } }]), { cases: 7, run: 2, passed: 1, critical: 2 }, "the summary counts runs, passes and every made-up thing");
    eq(summarize([]).cases, 30, "the thirty's own bar is untouched: still thirty cases");
  }

  console.log("what the model is told");
  {
    ok(/8b\. FIGURES THAT DO NOT AGREE FIRST/.test(reportSystem("profit")) && /the FIRST priority \(area sales\) is to settle which one is right/.test(reportSystem("profit")), "figures that do not agree are settled first, as in the first advice");
  }

  console.log("the server side and the page");
  {
    const srv = code("src/lib/advisor/benchServer.ts");
    ok(/const reportKey = \(caseId: string\) => `advisor:benchreport:\$\{caseId\}`;/.test(srv) && /await reportFrom\(reportCaseFacts\(c\), base\.goal\)/.test(srv), "a report case goes through the one path a tester's report takes, and is kept in its own row");
    ok(/if \(run\.error === "limit"\) return run;/.test(srv.slice(srv.indexOf("export async function runReportBench"))) && !/scores/.test(srv.slice(srv.indexOf("export async function runReportBench"))), "the day's limit keeps the last run; running a report case touches no score");
    const action = code("src/actions/advisorBench.ts");
    const run = action.slice(action.indexOf("export async function runAdvisorReportCase"), action.indexOf("export async function scoreAdvisorBenchCase"));
    ok(run.indexOf("await admin()") < run.indexOf("readAdvisorGate()") && run.indexOf("readAdvisorGate()") < run.indexOf("runReportBench(") && /BENCH_NOT_RUN/.test(run), "the action asks for a platform admin, then the switch, then runs; a failure is one the bench's Run all can skip");
    const page = code("src/app/(admin)/admin/advisor/bench/page.tsx");
    ok(/readReportBench\(\)/.test(page) && /<AdvisorReportBench cases=\{reportCases\} runs=\{reportRuns\}/.test(page) && /await requirePlatformAdmin\(\);/.test(page), "the bench page shows them below the thirty, behind the same admin check");
    const ui = code("src/components/v3/admin-advisor/advisor-report-bench.tsx");
    ok(/runAdvisorReportCase\(id\)/.test(ui) && /Run all \$\{cases\.length\} report cases/.test(ui) && /data-rb-checks/.test(ui) && /data-rb-dropped/.test(ui) && /data-rb-gold/.test(ui), "each case can be run alone or all at once, with its checks, what was thrown out, and a careful report beside it");
    ok(/running them never clears a score above, and they are not part of that bar/.test(ui) && !/data-bench-/.test(ui), "the page says they are apart from the thirty, and nothing on it can be mistaken for one of the thirty's controls");
    ok(ADVISOR_TODAY.some((l) => /seven health-report cases/.test(l)), "what works today says so");
  }

  console.log(failed.length ? `advisor-report-bench: ${failed.length} of ${n} FAILED` : `advisor-report-bench: ${n} checks ok`);
  process.exit(failed.length ? 1 : 0);
}

main();
