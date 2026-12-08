// The Business Advisor, stage 16 part 2b — the monthly sums kept from a past file, put to use (owner's prompt: "use it
// to compare past and current operations without claiming unverified continuity"; Case 7 "calculate only comparable
// periods, show trends with provenance"; §63.2 baseline, seasonality and confidence; "An imported spreadsheet may
// override a dashboard only if explicitly selected and reconciled"). The founder's choices (2026-11-27): the health
// report shows comparisons inside the file only and busy/quiet months, marked "from your file"; Growth starts from the
// file only when he picks it (or when nothing else gives a figure); the report's AI may use the file facts, checked as
// all the others.
//
// Run: NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-past.check.ts

import fs from "node:fs";
import path from "node:path";
import { AVG_MIN, PAST_RULE, RUN, averageOf, fileFigures, pastOf, quietRisk, seasonFor, seasonOf, seriesFor, spanOf, yearApart } from "../../../src/lib/advisor/pastFile";
import { cleanHistory, type HistoryRecord } from "../../../src/lib/advisor/history";
import { areaOf, frameOf, healthView, type Trends } from "../../../src/lib/advisor/health";
import { checkReport, cleanKeptReport, reportFacts, reportSchema, reportSystem } from "../../../src/lib/advisor/report";
import { compareReports } from "../../../src/lib/advisor/reportHistory";
import { EMPTY_GROWTH, FILE_PICKED, applyStart, applyTarget, baselineFor, cleanGrowth, growthView, type GrowthRecord } from "../../../src/lib/advisor/growth";
import { roadmapOf } from "../../../src/lib/advisor/roadmap";
import { readiness } from "../../../src/lib/advisor/readiness";
import type { NumbersRaw } from "../../../src/lib/advisor/numbers";
import { FACT_WORD, assemble, type AssembleInput, type ToldFact } from "../../../src/lib/advisor/snapshot";
import { ADVISOR_NOT_YET, ADVISOR_STAGE, ADVISOR_TODAY } from "../../../src/lib/advisor/gate";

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

const NOW = "2026-11-27T12:00:00.000Z";
// A deck builder's two years: busy summers, quiet winters, 2025 a fifth up on 2024.
const BASE = [20, 22, 30, 40, 50, 60, 62, 58, 45, 35, 25, 18].map((k) => k * 1000);
const key = (y: number, m: number) => `${y}-${String(m + 1).padStart(2, "0")}`;
const months: Record<string, { rows: number; sums: Record<string, number> }> = {};
for (const [y, f] of [[2024, 1], [2025, 1.2]] as const) BASE.forEach((v, m) => (months[key(y, m)] = { rows: 4, sums: { completed: Math.round(v * f), cost: Math.round(v * f * 0.6) } }));
// Collected from March 2025 only (so no year apart); sold in two months only (too few for an average).
for (let m = 2; m < 12; m++) months[key(2025, m)].sums.collected = Math.round(BASE[m] * 1.1);
months["2025-11"].sums.sold = 40000;
months["2025-12"].sums.sold = 30000;
const REC: HistoryRecord = cleanHistory({
  v: 1,
  imports: [
    { id: "h1", file: "decks-2024-2025.xlsx", at: "2026-11-26T20:00:00.000Z", by: "Owner", measures: ["completed", "collected", "sold", "cost"], from: "2024-01", to: "2025-12", months, flags: [] },
    // An older, smaller file: six months of work completed (fewer than the big file — not used for it) and invoices.
    { id: "h2", file: "old-2023.csv", at: "2026-11-26T21:00:00.000Z", by: "Owner", measures: ["completed", "invoiced"], from: "2023-01", to: "2023-06", months: Object.fromEntries([1, 2, 3, 4, 5, 6].map((m) => [`2023-0${m}`, { rows: 3, sums: { completed: 30000, invoiced: 28000 } }])), flags: [] },
  ],
});

function main() {
  console.log("one measure, from one file");
  {
    const c = seriesFor(REC, "completed")!;
    ok(c.file === "decks-2024-2025.xlsx" && c.points.length === 24, "work completed is read from the file that holds the most months of it — never the two files added together");
    eq(seriesFor(REC, "invoiced")?.file, "old-2023.csv", "invoiced is only in the older file, so it comes from there");
    ok(seriesFor(REC, "sold")?.points.length === 2 && seriesFor(null, "sold") === null, "a measure is only the months that hold it; no file, nothing");
  }

  console.log("an average month, the same months a year apart, the year's shape");
  {
    const c = seriesFor(REC, "completed")!;
    eq(averageOf(c, NOW), { avg: 46500, n: 12, from: "2025-01", to: "2025-12", ago: 11 }, "the average of the newest twelve months with entries, and how long ago its newest month is");
    eq(yearApart(c, RUN), { now: { from: "2025-10", to: "2025-12", sum: 93600 }, before: { from: "2024-10", to: "2024-12", sum: 78000 }, word: "more" }, "the newest 3 months beside the same 3 a year before: two sums and a word");
    eq(yearApart(c, 12)?.word, "more", "a whole year beside the year before, when the file holds both");
    const se = seasonOf(c)!;
    eq([se.busy, se.quiet, se.even, Math.round(se.busyAvg), Math.round(se.quietAvg), Math.round(se.avg)], [["Jun", "Jul", "Aug"], ["Jan", "Feb", "Dec"], false, 66000, 22000, 42625], "busiest and quietest three months, each an average of the two years");
    const col = seriesFor(REC, "collected")!;
    ok(yearApart(col, RUN) === null, "collected starts in March 2025: there is no year before it, so nothing is compared");
    // A month the file does not hold is not a zero.
    const gap = { ...c, points: c.points.filter((p) => p.k !== "2024-11") };
    ok(yearApart(gap, RUN) === null && seasonOf(gap) !== null, "a month missing a year before stops the comparison — it is never read as nothing");
    const flat = { ...c, points: c.points.map((p) => ({ ...p, sum: 40000 + (p.i % 2) * 1000 })) };
    ok(seasonOf(flat)?.even === true, "a year with no month standing apart says so");
    ok(seasonOf({ ...c, points: c.points.filter((p) => !p.k.endsWith("-07")) }) === null, "the year's shape needs every calendar month");
    eq(spanOf("2025-10", "2025-12"), "Oct–Dec 2025", "a span of months as a person reads it");
    eq(spanOf("2024-11", "2025-01"), "Nov 2024 – Jan 2025", "across a year's end");
  }

  console.log("what the health report gets: facts labelled “from your file”");
  const past = pastOf(REC, NOW)!;
  {
    eq(past.facts.map((f) => f.id), ["f.completed.avg", "f.completed.year", "f.completed.year12", "f.invoiced.avg", "f.collected.avg", "f.season"], "the facts: averages, year-apart comparisons where the file holds them, and the year's shape");
    ok(past.facts.every((f) => f.label === "file") && FACT_WORD.file === "From your file", "every one is labelled as from the file");
    ok(past.facts.find((f) => f.id === "f.completed.year")!.text === "$93,600 in Oct–Dec 2025; $78,000 in Oct–Dec 2024 — more. From decks-2024-2025.xlsx.", "a comparison says both sums, both periods, a word — and the file");
    ok(/Its newest month is 11 months ago/.test(past.facts.find((f) => f.id === "f.completed.avg")!.text) && /old-2023\.csv/.test(past.facts.find((f) => f.id === "f.invoiced.avg")!.text), "an average says how old its newest month is, and which file");
    ok(/busiest Jun, Jul and Aug, about \$66,000 a month; quietest Jan, Feb and Dec, about \$22,000 a month; an average month about \$42,625/.test(past.facts.find((f) => f.id === "f.season")!.text), "the year's shape in sums — no percentage");
    ok(!past.facts.some((f) => /%/.test(f.text)), "no percentage anywhere");
    ok(past.notes.some((x) => /^Sold: your file holds fewer than 3 months/.test(x)) && past.notes.some((x) => /^Collected: your file does not hold its newest 3 months and the same months a year before/.test(x)) && past.notes.some((x) => /Costs from your file are kept but not compared/.test(x)), "what could not be worked out is said: too few months, no year before, costs not compared");
    eq(past.files.map((f) => f.file).sort(), ["decks-2024-2025.xlsx", "old-2023.csv"], "the files it came from are named");
    ok(pastOf(null, NOW) === null && pastOf({ v: 1, imports: [] }, NOW) === null, "nothing kept: nothing shown");
    ok(AVG_MIN === 3 && RUN === 3 && /never two files added together/.test(PAST_RULE) && /not counted as nothing/.test(PAST_RULE) && /a file and JobFlex are not one record/.test(PAST_RULE), "the rule, as the page prints it");
  }

  console.log("in the health frame: set apart, and changing nothing about now");
  {
    eq(["f.completed.avg", "f.collected.avg", "f.invoiced.year", "f.sold.avg", "f.season"].map(areaOf), ["operations", "cash", "cash", "sales", "resilience"], "each sits where its measure does; the year's shape with what the business leans on");
    const TOLD: ToldFact[] = [{ key: "trades", text: "Decks", value: { kind: "list", items: ["Decks"] } }];
    const INPUT: AssembleInput = { goal: "understand", goalName: "Understand my business", also: [], told: TOLD, known: [], metrics: [], windowLabel: "Last 90 days", aging: { known: false, total: null, n: 0, late: null, note: "x" } } as unknown as AssembleInput;
    const base = assemble(INPUT);
    const NO: Trends = { shown: [], not: [], none: "too young", periodNow: "the last 90 days", periodBefore: "the 90 days before" };
    const without = healthView(base, NO, "today", null);
    const withPast = healthView(base, NO, "today", null, past);
    eq(withPast.areas.map((a) => a.confidence), without.areas.map((a) => a.confidence), "how far each area stands on records or words does not change: a past file is not today");
    eq(withPast.areas.find((a) => a.id === "operations")!.past.map((f) => f.id), ["f.completed.avg", "f.completed.year", "f.completed.year12"], "work completed's facts sit apart in Operations");
    ok(withPast.areas.every((a) => a.observed.every((f) => f.label !== "file") && a.told.every((f) => f.label !== "file")), "never among what JobFlex recorded or what the owner told");
    eq([withPast.count.file, withPast.past?.shown, without.past], [6, 6, null], "counted as from the file; nothing kept, no box");
    ok(frameOf([...base, ...past.facts]).areas.find((a) => a.id === "resilience")!.past.some((f) => f.id === "f.season"), "the year's shape in What the business leans on");
  }

  console.log("in the report's reading: the AI may use them, code keeps them to the past");
  {
    const TOLD: ToldFact[] = [
      { key: "trades", text: "Decks", value: { kind: "list", items: ["Decks"] } },
      { key: "holdsBack", text: "Winters are slow", value: { kind: "text", text: "Winters are slow" } },
      // Told crews: Operations stands on the owner's words, so only the new rule can take a strength off.
      { key: "crews", text: "2", value: { kind: "count", n: 2 } },
    ];
    const INPUT = { goal: "understand", goalName: "Understand my business", also: [], told: TOLD, known: [{ id: "money", label: "Invoices and payments", value: "34 invoices, 29 payments received", recorded: true }], metrics: [{ id: "collected", title: "Collected", value: "$150,000", count: "29 payments", what: "x", caveats: [], label: "recorded" }], windowLabel: "Last 90 days", aging: { known: true, total: "$62,000", n: 9, late: null, note: "From the invoices in JobFlex." } } as unknown as AssembleInput;
    const NO: Trends = { shown: [], not: [], none: "too young", periodNow: "the last 90 days", periodBefore: "the 90 days before" };
    const facts = reportFacts(assemble(INPUT), NO, past.facts);
    ok(past.facts.every((f) => facts.some((x) => x.id === f.id)), "reportFacts hands the file's facts to the reading");
    const sys = reportSystem("understand");
    ok(/file \(monthly sums from a past file the owner brought in and confirmed — the ids that start with f\./.test(sys) && /never say it is how the business is now, and never set a file figure against a JobFlex figure/.test(sys) && /A file fact alone is never a strength/.test(sys), "the AI is told what a file fact is, and that it is the past — never set against JobFlex's figures");
    const raw = reportSchema.parse({
      summary: "Your work runs in seasons: summers are busy and winters slow, so cash in the winter needs watching.",
      areas: [
        { id: "operations", strengths: ["Work completed grew: $93,600 in Oct–Dec 2025 against $78,000 a year before."], weaknesses: ["I cannot see how many crews carry the summer."], urgency: "watch", next: "Write down how many crews you run in July.", basedOn: ["f.completed.year"] },
        { id: "resilience", strengths: [], weaknesses: ["Jan, Feb and Dec are your quietest months, about $22,000 a month."], urgency: "soon", next: "Line up winter work before December.", basedOn: ["f.season", "t.holdsBack"] },
      ],
      priorities: [{ area: "resilience", title: "Plan the winter before it comes", why: "You told me winters are slow, and your file shows Jan, Feb and Dec at about $22,000 a month.", firstStep: "List the winter jobs you could sell in October.", basedOn: ["f.season", "t.holdsBack"] }],
      consequences: [],
      plan7: ["List the winter jobs you could sell"],
      plan30: [],
      plan90: [],
    });
    const c = checkReport(raw, facts, "understand");
    const ops = c.report?.areas.find((a) => a.id === "operations");
    ok(frameOf(facts.filter((f) => !f.id.startsWith("h."))).areas.find((a) => a.id === "operations")!.confidence === "words", "(Operations stands on the owner's words here, so the area may have strengths)");
    ok(ops && ops.strengths.length === 0 && ops.weaknesses.length === 1 && c.dropped.some((d) => d.why === "no_basis" && /grew/.test(d.what)), "a strength standing on the file alone is taken off — the past is not something working now; the rest of the area stays");
    const both = checkReport(reportSchema.parse({ ...raw, areas: [{ ...raw.areas[0], basedOn: ["f.completed.year", "t.crews"] }] }), facts, "understand");
    ok(both.report?.areas.find((a) => a.id === "operations")?.strengths.length === 1, "a strength that also stands on a fact about now may stay");
    ok(c.report?.priorities[0]?.basedOn.includes("f.season") && c.report.areas.some((a) => a.id === "resilience" && a.basedOn.includes("f.season")), "a weakness or a priority may stand on the file's facts, with their figures");
    const kept = cleanKeptReport({ v: 1, madeAt: NOW, goal: "understand", facts, report: c.report });
    ok(kept !== null && kept.facts.some((f) => f.label === "file"), "a kept report keeps the file facts it stood on");
    const later = { ...kept!, madeAt: "2026-12-27T12:00:00.000Z", facts: kept!.facts.map((f) => (f.id === "f.completed.avg" ? { ...f, text: "$1 a month" } : f)) };
    ok(!compareReports(kept!, later).facts.some((x) => /from your file/.test(x.name)), "“since your last report” leaves the file's facts out: a file added is not the business changing");
  }

  console.log("on the Growth tab: the file only when picked, or when nothing else gives a figure");
  {
    const nums = (collected: number, n: number): NumbersRaw => ({ asOf: NOW, windowDays: 90, ever: { proposalsSent: 0, invoices: 0, payments: n, leads: 0, costs: 0 }, accepted: { n: 0, beforeTax: 0, tax: 0 }, changeOrders: { n: 0, beforeTax: 0 }, invoiced: { n: 0, asked: 0 }, collected: { n, gross: collected, refunded: 0 }, openInvoices: [], decided: { accepted: 0, declined: 0 }, stillOpen: 0, replies: { leads: 0, minutes: [], waiting: 0 }, costs: { receipts: 0, crewPay: 0, project: 0, onReview: 0, jobsStarted: 0, jobsWithCost: 0 } });
    const files = fileFigures(REC, NOW);
    ok(files.completed?.source === "file" && files.completed.range.min === 46500 && /decks-2024-2025\.xlsx — its newest month is 11 months ago$/.test(files.completed.how), "the file's average month, in each measure a target can count, with its file and its age");
    ok(/old-2023\.csv — its newest month is 41 months ago, so the business may not be where it was then$/.test(files.invoiced!.how), "an old file says so");
    ok(!("sold" in files), "no average for a measure with too few months");
    // Records first: the file is offered, not used.
    const set = (measure: string, start?: "file"): GrowthRecord => {
      const r = applyTarget(EMPTY_GROWTH, { measure, amount: 120000 }, "Owner", NOW);
      if (!r.ok) throw new Error(r.error);
      return start ? (applyStart(r.record, start, NOW) as { ok: true; record: GrowthRecord }).record : r.record;
    };
    const R = readiness({});
    const v1 = growthView(set("collected"), nums(150000, 9), [], R, false, { collected: fileFigures(REC, NOW).collected });
    ok(v1.baseline?.source === "recorded" && v1.fileOption !== null && !v1.fromFile, "JobFlex's records stay first; the file is offered beside them");
    const v2 = growthView(set("collected", "file"), nums(150000, 9), [], R, false, files);
    ok(v2.baseline?.source === "file" && v2.fromFile && v2.fileOption === null && v2.baselineNote === FILE_PICKED, "picked: the file is where you are now, said so, and the way back is offered");
    const v3 = growthView(set("completed"), nums(0, 0), [], R, false, files);
    ok(v3.baseline?.source === "file" && !v3.fromFile && /Until you tell me how much you finish in a month, I start from your past file\./.test(v3.baselineNote ?? ""), "nothing recorded and nothing told: the file is used on its own, and the page says why");
    const told: ToldFact[] = [{ key: "monthlySales", text: "About $50K sold", value: { kind: "money", min: 50000, max: 50000, approx: true } }];
    eq(baselineFor("sold", nums(0, 0), told, null, "file").figure?.source, "told", "picked, but the file has no figure in that measure: the owner's words, as before");
    ok(growthView(set("invoiced"), nums(0, 0), [], R, false, {}).stop !== null, "no file and nothing else: still asks, as before");
    // The pick is kept, read back strictly, and undone.
    const picked = applyStart(set("completed"), "file", NOW);
    ok(picked.ok && picked.changed && picked.record.start === "file" && picked.record.startAt === NOW, "picking the file is kept, with when");
    ok(picked.ok && applyStart(picked.record, "records", NOW).ok && (applyStart(picked.record, "records", NOW) as { ok: true; record: GrowthRecord }).record.start === null, "and can be undone");
    ok(!applyStart(set("completed"), "the moon", NOW).ok && cleanGrowth({ ...set("completed"), start: "anything" }).start === null && cleanGrowth({ ...set("completed"), start: "file", startAt: NOW }).start === "file", "only file or records; read back strictly");
  }

  console.log("on the roadmap: the quiet months, while growing");
  {
    const risk = quietRisk(REC, "completed")!;
    ok(risk.area === "Quiet months" && /Jan, Feb and Dec as your quietest months in work completed — about \$22,000 a month, against about \$42,625 in an average month/.test(risk.risk) && /Do not count on a growth step landing in them/.test(risk.mitigation), "the quiet months from the file, in sums, and what to do about them");
    eq(seasonFor(REC, "collected")?.measure, "completed", "the target's own measure first — and when it has no year's shape, the next that has");
    const rec = (applyTarget(EMPTY_GROWTH, { measure: "completed", amount: 300000 }, "Owner", NOW) as { ok: true; record: GrowthRecord }).record;
    const nums: NumbersRaw = { asOf: NOW, windowDays: 90, ever: { proposalsSent: 0, invoices: 0, payments: 0, leads: 0, costs: 0 }, accepted: { n: 0, beforeTax: 0, tax: 0 }, changeOrders: { n: 0, beforeTax: 0 }, invoiced: { n: 0, asked: 0 }, collected: { n: 0, gross: 0, refunded: 0 }, openInvoices: [], decided: { accepted: 0, declined: 0 }, stillOpen: 0, replies: { leads: 0, minutes: [], waiting: 0 }, costs: { receipts: 0, crewPay: 0, project: 0, onReview: 0, jobsStarted: 0, jobsWithCost: 0 } };
    const told: ToldFact[] = [
      { key: "crews", text: "2", value: { kind: "count", n: 2 } },
      { key: "jobsPerMonth", text: "About 10", value: { kind: "range", min: 10, max: 10, approx: true } },
      { key: "monthlySales", text: "About $100K in work completed", value: { kind: "money", min: 100000, max: 100000, approx: true } },
    ];
    const READY = readiness({ cash: "2 to 3 months", terms: "A deposit, then the rest at the end", jobCost: "Yes, I track it job by job", overBudget: "Rarely", backlog: "1 to 3 weeks", leads: "About right", reply: "The same day", ownerTime: "Selling and estimates" });
    const NOT_YET = readiness({ cash: "Less than 2 weeks", terms: "Everything at the end" });
    const grow = roadmapOf(growthView(rec, nums, told, READY), READY, NOW, risk)!;
    const hold = roadmapOf(growthView(rec, nums, told, NOT_YET), NOT_YET, NOW, risk)!;
    ok(grow.risks.some((r) => r.area === "Quiet months") && !hold.risks.some((r) => r.area === "Quiet months"), "a risk while growing; not while the roadmap is the fix");
    ok(quietRisk(null, null) === null, "no file, no quiet months");
  }

  console.log("the server side and the page");
  {
    const server = code("src/lib/advisor/server.ts");
    ok(/pastOf\(history, now\.toISOString\(\)\)/.test(server) && /loadHealth\(org, raw, nums90, facts90, now, past\)/.test(server), "the health frame is given what the kept sums show, read from the company's one history row");
    const action = code("src/actions/advisor.ts");
    const make = action.slice(action.indexOf("export async function makeAdvisorReport"), action.indexOf("export async function answerAdvisorQuestion"));
    ok(/readHistory\(g\.org\)/.test(make) && /pastOf\(history, now\.toISOString\(\)\)\?\.facts \?\? \[\]/.test(make), "the report's reading is given the file's facts — the founder's yes");
    const startFn = action.slice(action.indexOf("export async function saveAdvisorStart"), action.indexOf("// ── stage 16: past records from a file"));
    ok(startFn.indexOf("await gate()") >= 0 && startFn.indexOf("await gate()") < startFn.indexOf("readGrowth(") && /writeGrowth\(g\.org, next\.record\)/.test(startFn) && !/db\./.test(startFn), "picking where Growth starts: the lock first, and only the company's growth row is written");
    const ui = code("src/components/v3/advisor/advisor-growth.tsx");
    ok(/fileFigures\(history, input\.nums\.asOf\)/.test(ui) && /Start from my file instead/.test(ui) && /data-growth-start="records"/.test(ui) && /data-src=\{view\.baseline\.source\}/.test(ui), "the Growth tab: the file's figure offered, a way back, and where now comes from marked");
    const hv = code("src/components/v3/advisor/advisor-health.tsx");
    ok(/data-health-past=\{a\.id\}/.test(hv) && /From your past file — the months it names, not today/.test(hv) && /data-health-past-rules/.test(hv) && /\{PAST_RULE\}/.test(hv), "the health report: the file's facts apart in each area, and what the files can and cannot show");
    ok(/\.src\[data-src="file"\]/.test(read("src/components/v3/advisor/advisor.module.css")), "a file fact looks different from a JobFlex record");
    ok(ADVISOR_STAGE.now >= 16 && ADVISOR_TODAY.some((l) => /same months a year apart/.test(l) && /quietest months/.test(l) && /Start from my file instead/.test(l)) && !ADVISOR_NOT_YET.some((l) => /not yet used in the health report/.test(l)), "what works today says how the kept sums are used now");
  }

  console.log(failed.length ? `advisor-past: ${failed.length} of ${n} FAILED` : `advisor-past: ${n} checks ok`);
  process.exit(failed.length ? 1 : 0);
}

main();
