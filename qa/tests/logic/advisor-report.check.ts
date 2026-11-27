// The Business Advisor, stage 14 part 2 (owner's prompt §62.2: "for each dimension show observed facts, owner-reported
// facts, unknowns, strengths, weaknesses, urgency and recommended next action"; §62.3 the report's structure — an
// executive summary, the top three priorities, consequences with transparent assumptions, a 7/30/90-day plan, the
// questions that would improve it, the next review; "do not overwrite historical baselines"; BHA-01). lib/advisor/
// report is pure: a model writes the reading, and code keeps only what the facts carry — by the same judge as the
// first advice.
//
// Run: NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-report.check.ts

import fs from "node:fs";
import path from "node:path";
import { DEFAULT_SUMMARY, REPORT_VIEW, REVIEW_DAYS, URGENCY_WORD, checkReport, cleanKeptReport, reportFacts, reportSchema, reportSystem, reportView, type KeptReport, type RawReport } from "../../../src/lib/advisor/report";
import type { Trends } from "../../../src/lib/advisor/health";
import { NOT_SURE, PROBLEM_WORD, adviceRules, assemble, secondTry, snapshotSystem, type AssembleInput, type ToldFact } from "../../../src/lib/advisor/snapshot";
import { ADVISOR_NOT_YET, ADVISOR_TODAY } from "../../../src/lib/advisor/gate";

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

// A roofer JobFlex knows well: money owed and late, a reply time, a win rate, no costs.
const TOLD: ToldFact[] = [
  { key: "trades", text: "Roofing", value: { kind: "list", items: ["Roofing"] } },
  { key: "crews", text: "4", value: { kind: "count", n: 4 } },
  { key: "holdsBack", text: "On the phone all day", value: { kind: "text", text: "On the phone all day" } },
];
const INPUT: AssembleInput = {
  goal: "understand",
  goalName: "Understand my business",
  also: [],
  told: TOLD,
  known: [
    { id: "leads", label: "Leads", value: "118", recorded: true },
    { id: "proposals", label: "Proposals", value: "61 made, 52 sent, 11 accepted", recorded: true },
    { id: "money", label: "Invoices and payments", value: "34 invoices, 29 payments received", recorded: true },
  ],
  metrics: [
    { id: "sold", title: "Sold", value: "$240,000", count: "11 accepted proposals", what: "x", caveats: [], label: "recorded" },
    { id: "invoiced", title: "Invoiced", value: "$205,000", count: "34 invoices", what: "x", caveats: [], label: "recorded" },
    { id: "collected", title: "Collected", value: "$150,000", count: "29 payments", what: "x", caveats: [], label: "recorded" },
    { id: "winRate", title: "Win rate", value: "28%", count: "11 of 40 answered", what: "x", caveats: [], label: "calculated" },
    { id: "replySpeed", title: "Reply speed", value: "9 hours", count: "the middle of 96 leads", what: "x", caveats: [], label: "calculated" },
    { id: "costs", title: "Costs recorded", value: null, count: null, what: "x", caveats: ["No cost has been recorded in JobFlex."], label: "unknown" },
  ],
  windowLabel: "Last 90 days",
  aging: { known: true, total: "$62,000", n: 9, late: "$38,000", note: "From the invoices in JobFlex." },
};
const TRENDS: Trends = { shown: [{ id: "sold", area: "sales", name: "Sold", now: "$240,000 — 11 proposals", before: "$180,000 — 9 proposals", direction: "up", word: "more" }], not: [], none: null, periodNow: "the last 90 days", periodBefore: "the 90 days before" };
const NO_TRENDS: Trends = { shown: [], not: [], none: "too young", periodNow: "the last 90 days", periodBefore: "the 90 days before" };
const FACTS = reportFacts(assemble(INPUT), TRENDS);

const cash = (over: Record<string, unknown> = {}) => ({ id: "cash", strengths: ["Invoices go out: $205,000 was invoiced in the period."], weaknesses: ["I can see $38,000 late on unpaid invoices.", "I cannot see how customers pay you."], urgency: "now", next: "Call the customers on the oldest unpaid invoices first.", basedOn: ["n.owed", "n.invoiced", "u.terms"], ...over });
const sales = (over: Record<string, unknown> = {}) => ({ id: "sales", strengths: ["Sold is more than the 90 days before: $240,000 against $180,000."], weaknesses: ["A new lead waits 9 hours for a first reply."], urgency: "soon", next: "Answer every new lead the same day for two weeks.", basedOn: ["n.replySpeed", "h.sold", "n.winRate"], ...over });
const profit = (over: Record<string, unknown> = {}) => ({ id: "profit", strengths: [], weaknesses: ["I cannot see what a job costs: no cost is recorded, and bad decking found at tear-off is where a roof runs over."], urgency: "soon", next: "Write down labor and materials for the last 5 roofs.", basedOn: ["u.costs", "u.jobCost", "k.roofing.days"], ...over });
const chase = (over: Record<string, unknown> = {}) => ({ area: "cash", title: "Go after the $38,000 that is late, oldest invoice first", why: "It is money already earned and the nearest money you have.", firstStep: "Call the customers on the 5 oldest unpaid invoices this week.", basedOn: ["n.owed"], ...over });
const costs = (over: Record<string, unknown> = {}) => ({ area: "profit", title: "Find out what a roof really costs you", why: "No cost is recorded, so what you keep cannot be judged at all.", firstStep: "Write down labor and materials for the last 5 roofs.", basedOn: ["u.costs"], ...over });
const phone = (over: Record<string, unknown> = {}) => ({ area: "team", title: "Take yourself off the phone for first calls", why: "You told me you are on the phone all day, and a new lead waits 9 hours for a reply.", firstStep: "For 5 days, write down every call that reached you.", basedOn: ["t.holdsBack", "n.replySpeed"], ...over });
const report = (over: Record<string, unknown> = {}): RawReport =>
  reportSchema.parse({
    summary: "You sell and invoice steadily, but $38,000 of the $62,000 owed to you is late, and what your jobs cost is not recorded, so what you keep is not known.",
    areas: [cash(), sales(), profit()],
    priorities: [chase(), costs(), phone()],
    consequences: ["If the $38,000 stays unpaid, it is cash you cannot use for payroll."],
    plan7: ["List the 9 unpaid invoices by age", "Call the oldest five", "Write down the costs of the last 5 roofs"],
    plan30: ["Record labor and materials on every new job"],
    plan90: ["Look at what the jobs left after their costs"],
    ...over,
  });
const run = (raw: RawReport, facts = FACTS) => checkReport(raw, facts, "understand");

function main() {
  console.log("the facts a reading is written from");
  {
    const h = FACTS.filter((f) => f.id.startsWith("h."));
    eq(h.map((f) => `${f.id}|${f.label}|${f.name}|${f.text}`), ["h.sold|calculated|Sold, this period against the one before|$240,000 — 11 proposals in the last 90 days; $180,000 — 9 proposals in the 90 days before — more."], "a comparison code made is a fact of its own, with both figures and the direction in words");
    ok(reportFacts(assemble(INPUT), NO_TRENDS).every((f) => !f.id.startsWith("h.")), "no comparison, no such fact");
    eq(FACTS.filter((f) => !f.id.startsWith("h.")).map((f) => f.id), assemble(INPUT).map((f) => f.id), "the rest are the same numbered facts as the first advice");
  }

  console.log("a careful reading");
  {
    const c = run(report());
    ok(c.report !== null && c.dropped.length === 0 && c.critical === 0 && c.again === undefined, `a careful report loses nothing and is not asked for again (${JSON.stringify(c.dropped)})`);
    const r = c.report!;
    eq(r.areas.map((a) => a.id), ["sales", "profit", "cash"], "the areas are shown in the report's own order, whatever order they were written in");
    eq(r.priorities.map((p) => p.area), ["cash", "profit", "team"], "the top three, as ranked");
    eq(r.areas.find((a) => a.id === "profit")!.basedOn, ["u.costs", "u.jobCost", "k.roofing.days"], "an area stands on its own facts, the unknown ones included, and on the trade note its words take up");
    eq(r.areas.find((a) => a.id === "sales")!.basedOn, ["n.replySpeed", "h.sold", "n.winRate"], "a comparison may be stood on, in its own area");
    eq([r.areas.find((a) => a.id === "cash")!.urgency, URGENCY_WORD.now, URGENCY_WORD.soon, URGENCY_WORD.watch], ["now", "Act this week", "Act this month", "Keep an eye on it"], "urgency is one of three, each with its plain words");
    eq(r.questions, ["terms", "jobCost", "leads"], "the questions that would sharpen it are code's: what is still open, in the order the owner's goal asks them — three at most");
    ok(r.summary !== null && r.consequences.length === 1 && r.plan7.length === 3 && r.plan30.length === 1 && r.plan90.length === 1, "a summary, what it costs to leave things, and a plan for 7, 30 and 90 days");
  }

  console.log("what the checks throw out");
  {
    let c = run(report({ areas: [cash(), sales({ strengths: ["You have strong sales.", "Sold is more than the 90 days before: $240,000 against $180,000."] }), profit()] }));
    ok(c.report?.areas.find((a) => a.id === "sales")?.strengths.length === 1 && c.dropped.some((d) => d.why === "praise" && /strong sales/.test(d.what)) && c.critical === 0, "praise with nothing to compare it to is dropped, and is not a made-up thing");
    c = run(report({ areas: [cash(), sales(), profit({ strengths: ["Your margin is healthy at 30%."] })] }));
    ok(c.critical === 1 && c.dropped[0]?.why === "profit_figure" && c.report?.areas.find((a) => a.id === "profit")?.strengths.length === 0, "a profit figure is thrown out and counted as made up");
    c = run(report({ consequences: ["If the $38,000 stays unpaid, it is cash you cannot use for payroll.", "Fixing replies could add $50,000 a month."] }));
    ok(c.report?.consequences.length === 1 && c.critical === 1 && c.dropped[0]?.why === "invented_number", "a consequence with a figure of its own is thrown out: assumptions are said in words, figures come from the facts");
    c = run(report({ plan30: ["Studies show contractors who follow up win more."], summary: "Your business health score is 82 out of 100." }));
    ok(c.report?.plan30.length === 0 && c.report.summary === null && c.critical === 2 && c.dropped.some((d) => d.why === "source") && c.dropped.some((d) => d.why === "score"), "a study and a score are thrown out wherever they stand — no score, in the summary least of all");
    c = run(report({ areas: [cash(), sales(), profit(), { id: "projects", strengths: ["Jobs run smoothly."], weaknesses: [], urgency: "watch", basedOn: ["u.overBudget"] }] }));
    ok(!c.report?.areas.some((a) => a.id === "projects") && c.dropped.some((d) => d.why === "no_basis" && /Jobs run smoothly/.test(d.what)), "an area with too little to say gets no strength: there is nothing it could be read from");
    c = run(report({ areas: [cash({ basedOn: ["n.owed", "n.sold", "t.holdsBack", "u.terms"] }), sales(), profit()] }));
    eq(c.report?.areas.find((a) => a.id === "cash")?.basedOn, ["n.owed", "t.holdsBack", "u.terms"], "a reading of cash stands on cash facts and on what the owner wants and worries about; a fact of another area is taken off");
    c = run(report({ areas: [cash({ basedOn: ["n.sold", "made.up"] }), sales(), profit()] }));
    ok(!c.report?.areas.some((a) => a.id === "cash") && c.dropped.some((d) => d.why === "no_basis" && /^Cash:/.test(d.what)), "a reading left standing on nothing of its own area is not shown");
    c = run(report({ areas: [cash({ urgency: "critical!!" }), cash({ weaknesses: ["A second cash entry."] }), { id: "weather", weaknesses: ["Rain."], basedOn: ["n.owed"] }, sales(), profit()] }));
    ok(c.report?.areas.length === 3 && c.report.areas.find((a) => a.id === "cash")?.urgency === null && c.report.areas.find((a) => a.id === "cash")?.weaknesses.length === 2, "an urgency that is not one of the three is no urgency; an area written twice or one that is not an area is passed over");
    c = run(report({ areas: [cash({ next: "Improve customer service" }), sales(), profit()] }));
    ok(c.report?.areas.find((a) => a.id === "cash")?.next === null && c.dropped.some((d) => d.why === "generic"), "a next step anyone could give is dropped; the rest of the area stands");
    c = run(report({ priorities: [chase(), costs({ title: "Track your KPIs" }), phone({ why: "Because." }), costs({ basedOn: ["nothing.here"] })] }));
    eq([c.report?.priorities.map((p) => p.area), c.dropped.map((d) => d.why)], [["cash"], ["generic", "incomplete", "no_basis", "ignores_worry"]], "a priority that is generic, has no reason or stands on nothing is dropped — and with the one about the owner's phone gone, the worry is asked for again");
    c = run(report({ priorities: [costs({ title: "Cut costs" })] }));
    ok(c.report === null && c.dropped[0]?.why === "generic", "a report with no priority left is not shown at all");
    c = run(report({ priorities: [chase(), costs(), phone(), costs({ title: "A fourth thing to do first", basedOn: ["u.jobCost"] })] }));
    eq(c.report?.priorities.length, 3, "three priorities, never more");
  }

  console.log("what code holds the top three to");
  {
    let c = run(report({ priorities: [costs(), phone(), chase()] }));
    ok(c.again === undefined && c.report?.priorities.map((p) => p.area).join() === "cash,profit,team" && !c.dropped.length, "money that is late is the nearest money: the priority that goes and asks for it is moved to the front");
    c = run(report({ priorities: [costs(), phone(), chase({ title: "List how each customer pays you", firstStep: "Write down the payment terms of each unpaid invoice." })] }));
    ok(c.report !== null && JSON.stringify(c.again) === '["late_money"]' && c.dropped.some((d) => d.why === "late_money" && /\$38,000 of it is late/.test(d.what)) && c.critical === 0, "listing the terms is not asking: the report is shown and asked for once more");
    const worried = reportFacts(assemble({ ...INPUT, told: [...TOLD, { key: "worry", text: "Cash", value: { kind: "text", text: "Cash" } }], aging: { known: true, total: "$62,000", n: 9, late: null, note: "x" } }), NO_TRENDS);
    c = checkReport(report({ areas: [cash({ weaknesses: ["I cannot see how customers pay you."], next: "List the last 5 jobs with the day each was paid.", basedOn: ["u.terms", "t.worry"] }), profit()], priorities: [costs(), phone(), { area: "cash", title: "Find out how long your money takes to come in", why: "You told me cash is your worry, and I do not know how customers pay you.", firstStep: "List the last 5 jobs with the day each was paid.", basedOn: ["t.worry", "u.terms"] }], summary: "Cash is your worry and how your money comes in is not known.", consequences: [], plan7: ["List the last 5 jobs"] }), worried, "understand");
    ok(c.again === undefined && c.report?.priorities[0].area === "cash", "with nothing late and cash the owner's worry, the cash priority is moved to the front");
    c = checkReport(report({ areas: [profit()], priorities: [costs(), phone()], summary: "What your jobs cost is not recorded.", consequences: [], plan7: ["Write down the costs"] }), worried, "understand");
    ok(c.report !== null && (c.again ?? []).includes("cash_not_first"), "…and with no cash priority at all, it is asked for once more");
    c = run(report({ areas: [cash(), sales(), profit()], priorities: [chase(), costs(), costs({ area: "sales", title: "Answer new leads the same day", why: "A new lead waits 9 hours for a first reply.", basedOn: ["n.replySpeed"] })] }));
    ok(JSON.stringify(c.again) === '["ignores_worry"]' && c.dropped.some((d) => d.why === "ignores_worry" && /On the phone all day/.test(d.what)), "what the owner said holds them back is dealt with somewhere in the report, or it is asked for once more");
    c = run(report({ areas: [cash(), sales(), profit({ weaknesses: ["I cannot see what a job costs: no cost is recorded."], basedOn: ["u.costs", "u.jobCost", "k.roofing.days"] })] }));
    ok(JSON.stringify(c.again) === '["no_trade"]' && !c.report?.areas.find((a) => a.id === "profit")?.basedOn.includes("k.roofing.days"), "listing a trade note is not using it: a report that fits no trade is asked for once more");
    ok(/nothing that fits the owner's trade/.test(secondTry(["no_trade"], [], true)) && /keep everything in it that is right/.test(secondTry(["late_money"], [], true)) && /goes and asks for the money that is late/.test(PROBLEM_WORD.late_money), "the second try is handed the first report and told in words what is missing");
  }

  console.log("kept, and shown");
  {
    const c = run(report());
    const kept: KeptReport = { v: 1, madeAt: "2026-11-26T12:00:00.000Z", goal: "understand", facts: FACTS, report: c.report! };
    const back = cleanKeptReport(JSON.parse(JSON.stringify(kept)));
    eq(back, kept, "a report is kept with its date and the facts it stood on, and reads back as it was written");
    ok(cleanKeptReport({ ...kept, report: { ...kept.report, priorities: [] } }) === null && cleanKeptReport(null) === null && cleanKeptReport({ ...kept, v: 2 }) === null, "a kept report that cannot be read back whole is no report");
    const v = reportView(kept);
    eq([v.priorities.map((p) => `${p.n}. ${p.areaName}`), v.priorities[0].based.map((b) => `${b.word}|${b.name}`)], [["1. Cash", "2. Profit", "3. Team and you"], ["JobFlex-recorded|Unpaid invoices"]], "the top three wear their number and their area, with the facts each stands on under it");
    eq([Object.keys(v.areas), v.areas.cash?.urgencyWord, v.areas.profit?.based.map((b) => b.word), v.areas.team], [["sales", "profit", "cash"], "Act this week", ["Unknown", "Unknown", "Trade note"], undefined], "each area's reading is found by its id; an area with no reading has none");
    eq([v.reviewOn, REVIEW_DAYS], ["2026-12-26T12:00:00.000Z", 30], "the next review is thirty days on");
    ok(v.questions.map((q) => q.topic).join() === "terms,jobCost,leads" && v.questions[0].options.at(-1) === NOT_SURE && reportView(kept, ["terms"]).questions.map((q) => q.topic).join() === "jobCost,leads", "its questions come with answers to tap, and one answered since is not asked again");
    ok(reportView({ ...kept, report: { ...kept.report, summary: null } }).summary === DEFAULT_SUMMARY && !/\d/.test(DEFAULT_SUMMARY), "with no summary that survived, a plain line of code's stands in");
    ok(/written by an AI and checked by code/.test(REPORT_VIEW) && /no profit figure and no score/.test(REPORT_VIEW) && /not accounting, legal or tax advice/.test(REPORT_VIEW), "the page says what the reading is and is not");
  }

  console.log("what the model is told");
  {
    const sys = reportSystem("understand");
    ok(["sales", "profit", "cash", "operations", "team", "projects", "marketing", "resilience"].every((id) => new RegExp(`^- ${id}: `, "m").test(sys)), "it is told the eight areas, as the owner sees them");
    ok(adviceRules(false).every((line) => sys.includes(line)) && adviceRules(false).every((line) => snapshotSystem("understand").includes(line)), "its rules are the first advice's own, word for word: no figure of its own, no source, no profit figure, no score");
    ok(/No fact, no strength/.test(sys) && /Not knowing is itself a finding/.test(sys) && /7\. MONEY THAT IS LATE IS THE NEAREST MONEY/.test(sys) && /8\. CASH FIRST/.test(sys) && /9\. THE OWNER'S WORRY/.test(sys) && /10\. FIT THE TRADE/.test(sys), "…and how to read: no strength without a fact, not knowing as a finding, late money and cash first, the owner's worry, the trade");
    ok(/Never a percentage change, never a forecast/.test(sys) && /the ids that start with h\. set this period beside the one before/.test(sys), "a comparison is said only as its fact gives it");
    ok(/"urgency": "now \| soon \| watch"/.test(sys) && /"plan90"/.test(sys) && /exactly the top three/.test(sys) && /leave an area out rather than pad it/.test(sys), "what to write: areas with urgency, exactly three priorities, a plan to 90 days — and nothing padded");
    ok(/THE OWNER HAS NOT CHOSEN A GOAL/.test(reportSystem(null)) && /They want more profit/.test(reportSystem("profit")), "the owner's goal steers it; with none it gives a general reading");
  }

  console.log("the server side and the page");
  {
    const srv = code("src/lib/advisor/reportServer.ts");
    ok(!/from "@\/lib\/db"/.test(srv) && /content: reportSystem\(goal\)/.test(srv) && /THE FACTS FOR THE HEALTH REPORT:\\n\$\{factsForModel\(facts\)\}/.test(srv) && (srv.match(/role: "/g) ?? []).length === 4, "what is sent: the instructions and the numbered facts — and, on the one second try, the first report and what was missing; this file reads no database");
    ok(/samplingOptions\(0, ADVISOR_SEED\)/.test(srv) && /\{ timeout: MODEL_CALL_MS, maxRetries: 0 \}/.test(srv) && /error: "shape", cents, parts: shapeParts\(parsed\.error\)/.test(srv), "the same seed, the same time limit and the same wrong-shape handling as the Advisor's other writers");
    const action = code("src/actions/advisor.ts");
    const make = action.slice(action.indexOf("export async function makeAdvisorReport"), action.indexOf("export async function answerAdvisorQuestion"));
    const order = ["await gate()", "readyFor(told", "readTrends(g.org, raw, nums, now), readHistory(g.org)", "reportFacts(snapshotFacts(focus, raw, nums, told), trends, pastOf(history, now.toISOString())?.facts ?? [])", "await reportFrom(facts, focus.primary, g.org)", "await keepReport("].map((x) => make.indexOf(x));
    ok(order.every((i) => i >= 0) && order.every((i, k) => k === 0 || i > order[k - 1]), "the action: the lock, enough to go on, the facts with the comparisons and the past file's sums, the one shared path (limit, model, price, checks), kept — in that order");
    ok(/REPORT_REFUSED/.test(make) && /LIMIT_REACHED_ADVICE/.test(make) && /facts, report: written\.report/.test(make) && !/\.(update|delete|upsert)\w*\(/.test(make), "a refused report is neither shown nor kept; a kept one carries its facts; nothing else is written");
    const profile = code("src/lib/advisor/profile.ts");
    ok(/addMessage\(org, threadId, "advisor", `Health report\. \$\{said\}`, \{ keptReport: kept, \.\.\.cost \}, "report"\)/.test(profile) && /where: \{ organizationId: org, role: "advisor", kind: "report" \}, orderBy: \{ createdAt: "desc" \}/.test(profile), "BHA-03: each report is added beside the earlier ones with its own date — none is rewritten — and the newest is read by the company's id");
    const server = code("src/lib/advisor/server.ts");
    ok(/recentReports\(org\)\.catch\(\(\) => \[\]\)/.test(server) && /report: reports\[0\] \? shownReport\(reports\[0\], all, raw, reports\.slice\(1\)\) : null/.test(server) && /reviewLabel: dayLabel\(view\.reviewOn, tz\)/.test(server) && /const tz = raw\.company\.timezone;/.test(server), "the page is handed the newest report with its dates written out on the company's clock");
    const page = code("src/components/v3/advisor/advisor-page.tsx");
    ok(/const res = await makeAdvisorReport\(\);/.test(page) && /setReport\(res\.report\)/.test(page) && /report=\{report\} ready=\{view\.snapshotReady\}/.test(page), "the page asks for it on a press, and shows what comes back");
    const ui = code("src/components/v3/advisor/advisor-health.tsx");
    ok(/"Update my health report" : "Write my health report"/.test(ui) && /data-report-write/.test(ui) && /\{ready \? \(/.test(ui), "one button writes it, and later updates it — only when there is enough to go on");
    ok(/Where your business stands today/.test(ui) && /The top three, most important first/.test(ui) && /data-report-priority=\{p\.n\}/.test(ui) && /<BasedOn based=\{p\.based\} \/>/.test(ui), "a one-screen summary and the top three first, each with the facts it stands on");
    ok(/The Advisor&apos;s reading/.test(ui) && /data-kind="strength"/.test(ui) && /data-kind="weakness"/.test(ui) && /data-report-urgency=\{reading\.urgency\}/.test(ui) && /<b>Next:<\/b>/.test(ui), "inside each area: what is working, what is a risk, how soon it matters and what to do next");
    ok(/The next 7 days/.test(ui) && /The 30 days after/.test(ui) && /By 90 days/.test(ui) && /If the top three are left as they are/.test(ui) && /Answers that would sharpen this report/.test(ui) && /Look again on \{report\.reviewLabel\}/.test(ui) && /\{REPORT_VIEW\}/.test(ui), "then what it costs to leave things, the plan for 7, 30 and 90 days, the questions that would sharpen it, the day to look again, and what the reading is");
    ok(ADVISOR_TODAY.some((l) => /“Write my health report” has the Advisor read those facts/.test(l) && /Each report is kept with its date/.test(l)) && ADVISOR_NOT_YET.some((l) => /A health report attaches no outside source yet/.test(l)), "what works today says the reading; what is not there yet says it attaches no source");
  }

  console.log(failed.length ? `advisor-report: ${failed.length} of ${n} FAILED` : `advisor-report: ${n} checks ok`);
  process.exit(failed.length ? 1 : 0);
}

main();
