// The Business Advisor, stage 15 part 1 (owner's prompt §63: "Establish the target … Do not confuse monthly booked work
// with completed or collected revenue"; §63.4 "deterministic, assumption-driven calculations … transparent ranges or
// conditional scenarios rather than invented exact figures"; §63.5 three scenarios; §63.7 "must not assert that the
// contractor needs exactly six crews or a specific cash reserve without defensible calculations"; §63.8; SCALE-01).
// The founder's choices (2026-11-26): the scenarios are three paces; the report lives on a Growth tab.
//
// Run: NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-growth.check.ts

import fs from "node:fs";
import path from "node:path";
import { BASE_MIN, EMPTY_GROWTH, GROWTH_INTRO, MEASURES, PACES, PACE_RULE, TARGET_MAX, TARGET_MIN, applyTarget, baselineFor, cleanGrowth, growthView, jobSize, measureOfWords, type GrowthRecord } from "../../../src/lib/advisor/growth";
import type { NumbersRaw } from "../../../src/lib/advisor/numbers";
import { readiness } from "../../../src/lib/advisor/readiness";
import type { ToldFact } from "../../../src/lib/advisor/snapshot";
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

const NOW = "2026-11-26T12:00:00.000Z";
const nums = (over: Partial<NumbersRaw> = {}): NumbersRaw => ({
  asOf: NOW,
  windowDays: 90,
  ever: { proposalsSent: 0, invoices: 0, payments: 0, leads: 0, costs: 0 },
  accepted: { n: 0, beforeTax: 0, tax: 0 },
  changeOrders: { n: 0, beforeTax: 0 },
  invoiced: { n: 0, asked: 0 },
  collected: { n: 0, gross: 0, refunded: 0 },
  openInvoices: [],
  decided: { accepted: 0, declined: 0 },
  stillOpen: 0,
  replies: { leads: 0, minutes: [], waiting: 0 },
  costs: { receipts: 0, crewPay: 0, project: 0, onReview: 0, jobsStarted: 0, jobsWithCost: 0 },
  ...over,
});
const EMPTY = nums();
// §63.7's own example: two crews, about $100,000 a month, aiming for $300,000.
const TOLD: ToldFact[] = [
  { key: "crews", text: "2", value: { kind: "count", n: 2 } },
  { key: "jobsPerMonth", text: "About 10", value: { kind: "range", min: 10, max: 10, approx: true } },
  { key: "monthlySales", text: "About $100K in work completed", value: { kind: "money", min: 100000, max: 100000, approx: true } },
];
const ASKED: ToldFact[] = [{ key: "monthlySales", text: "About $100K", value: { kind: "money", min: 100000, max: 100000, approx: true } }];
const set = (measure: string, amount: number | string): GrowthRecord => {
  const r = applyTarget(EMPTY_GROWTH, { measure, amount }, "Owner", NOW);
  if (!r.ok) throw new Error(r.error);
  return r.record;
};
const READY = readiness({ cash: "2 to 3 months", terms: "A deposit, then the rest at the end", jobCost: "Yes, I track it job by job", overBudget: "Rarely", backlog: "1 to 3 weeks", leads: "About right", reply: "The same day", ownerTime: "Selling and estimates" });
const NOT_YET = readiness({ cash: "Less than 2 weeks", terms: "Everything at the end" });
const READY_IF = readiness({ cash: "2 to 3 months", terms: "A deposit, then the rest at the end", jobCost: "Yes, I track it job by job", overBudget: "Rarely", backlog: "A month or more", leads: "About right", reply: "The same day", ownerTime: "Selling and estimates" });
const CANNOT = readiness({});

function main() {
  console.log("the target says what it counts");
  {
    eq(MEASURES.map((m) => m.id), ["sold", "completed", "invoiced", "collected"], "four measures, each one thing");
    let r = applyTarget(EMPTY_GROWTH, { measure: "revenue", amount: 300000 }, "Owner", NOW);
    ok(!r.ok && /sold, work completed, invoiced or collected/.test(r.error), "SCALE-01: a target that does not say what it counts is refused, and the four are named");
    r = applyTarget(EMPTY_GROWTH, { measure: "collected", amount: "500" }, "Owner", NOW);
    ok(!r.ok && new RegExp(`between \\$${(TARGET_MIN).toLocaleString("en-US")} and \\$${(TARGET_MAX).toLocaleString("en-US")}`).test(r.error), "a month's target is between the two limits, said in the refusal");
    ok(!applyTarget(EMPTY_GROWTH, { measure: "collected", amount: "a lot" }, "Owner", NOW).ok && !applyTarget(EMPTY_GROWTH, { measure: "collected", amount: Number.NaN }, "Owner", NOW).ok, "an amount that is not a number is refused");
    const first = set("collected", "$300,000");
    eq([first.measure, first.amount, first.by, first.setAt, first.history.length], ["collected", 300000, "Owner", NOW, 0], "“$300,000” is read as 300000, with who set it and when");
    r = applyTarget(first, { measure: "collected", amount: 300000 }, "Owner", "2026-11-27T00:00:00.000Z");
    ok(r.ok && !r.changed && r.record === first, "the same target again changes nothing");
    r = applyTarget(first, { measure: "sold", amount: 250000 }, "Owner", "2026-11-27T00:00:00.000Z");
    ok(r.ok && r.changed && r.record.measure === "sold" && r.record.history[0].measure === "collected" && r.record.history[0].amount === 300000 && r.record.history[0].at === NOW, "a new target sends the old one to a dated history: never lost");
    eq(cleanGrowth({ v: 1, measure: "profit", amount: 300000, history: [{ at: NOW, measure: "sold", amount: 10 }, { at: NOW, measure: "sold", amount: 200000 }] }), { v: 1, measure: null, amount: null, setAt: null, by: null, history: [{ at: NOW, by: null, measure: "sold", amount: 200000 }], pace: null, paceAt: null, start: null, startAt: null }, "a kept record is read back strictly: a target that is not whole is no target; a history line that is not whole is left out");
    eq(cleanGrowth("nonsense"), EMPTY_GROWTH, "an unreadable row is no target");
  }

  console.log("where the business is now, in the same measure");
  {
    eq([measureOfWords("About $100K in work completed"), measureOfWords("About $120K in jobs sold"), measureOfWords("$90K collected"), measureOfWords("We invoice about $80K"), measureOfWords("About $100K"), measureOfWords("About $30K in sales")], ["completed", "sold", "collected", "invoiced", null, null], "what a figure the owner told counts is read from their own words — “sales” alone says nothing");
    let b = baselineFor("completed", EMPTY, TOLD);
    eq([b.figure?.range, b.figure?.source, b.figure?.how], [{ min: 100000, max: 100000 }, "told", "the “About $100K in work completed” a month you told me"], "a told figure is the starting point when it counts the same thing as the target");
    b = baselineFor("collected", EMPTY, TOLD);
    ok(b.figure === null && /that is work completed, not collected, so I cannot start from it/.test(b.note ?? ""), "§63.7: work completed is not collected — the Advisor will not start from it");
    b = baselineFor("completed", EMPTY, ASKED);
    ok(b.figure === null && /but not what it counts — sold, completed, invoiced or collected\. Tell me which/.test(b.note ?? ""), "SCALE-01: a told figure that does not say what it counts is asked about, never guessed");
    const recorded = nums({ collected: { n: 29, gross: 151000, refunded: 1000 }, ever: { proposalsSent: 0, invoices: 0, payments: 29, leads: 0, costs: 0 } });
    b = baselineFor("collected", recorded, TOLD);
    eq([b.figure?.range, b.figure?.source, b.figure?.how], [{ min: 50000, max: 50000 }, "recorded", "the $150,000 of 29 payments in the last 90 days, divided by 3"], "JobFlex's own records come first: the 90 days' sum as a month, with how");
    ok(/only what was entered/.test(b.note ?? ""), "…and the page says records hold only what was entered");
    b = baselineFor("collected", nums({ collected: { n: BASE_MIN - 1, gross: 9000, refunded: 0 } }), []);
    ok(b.figure === null && new RegExp(`fewer than ${BASE_MIN} payments`).test(b.note ?? ""), `fewer than ${BASE_MIN} records in the period: no month is worked out from them`);
    ok(baselineFor("completed", recorded, []).figure === null && /does not record finished work as a sum/.test(baselineFor("completed", recorded, []).note ?? ""), "finished work is not a JobFlex sum: the owner is asked");
  }

  console.log("what a typical job brings in");
  {
    eq(jobSize(EMPTY, TOLD, false).figure?.range, { min: 10000, max: 10000 }, "from the owner's two figures: sales divided by jobs");
    eq(jobSize(EMPTY, [...TOLD, { key: "avgJob", text: "About $12K", value: { kind: "money", min: 12000, max: 12000, approx: true } }], false).figure?.how, "the “About $12K” you told me", "what the owner said a typical job is, first");
    eq(jobSize(nums({ accepted: { n: 11, beforeTax: 240000, tax: 0 } }), [], false).figure?.source, "recorded", "with nothing told, JobFlex's accepted proposals");
    ok(jobSize(EMPTY, TOLD, true).figure === null && /do not agree\. Settle which is right first; I will not build on either/.test(jobSize(EMPTY, TOLD, true).note ?? ""), "figures that disagree: nothing is built on either");
  }

  console.log("what the target takes");
  {
    const v = growthView(set("completed", 300000), EMPTY, TOLD, READY);
    ok(v.stop === null && v.target?.amount === "$300,000" && v.baseline?.value === "about $100,000", "§63.7: $300,000 against about $100,000, both counted as work completed");
    eq(v.gap, { what: "More work completed a month", value: "about $200,000", how: "$300,000 a month, less about $100,000 now" }, "the gap, with how");
    eq(v.needs.map((x) => `${x.what}: ${x.value}`), ["More jobs a month: about 20", "Crews' worth of extra work: about 4"], "more jobs at today's job size; crews' worth of work at today's jobs per crew");
    ok(/your own crews, subcontracted, or both/.test(v.needs[1].how) && !/\bhire\b|\bneed(?:s)? exactly\b/i.test(JSON.stringify(v.needs)), "§63.7: crews' worth of work — own, subcontracted or both — never 'you need N crews'");
    ok(v.unknown.some((u) => /fewer than 10 answered proposals/.test(u)) && v.unknown.some((u) => /ties up in cash: JobFlex does not hold what a job costs you/.test(u)), "what cannot be worked out is said: proposals without a win rate, and cash without costs");
    const withRate = growthView(set("completed", 300000), nums({ decided: { accepted: 11, declined: 29 } }), TOLD, READY);
    eq(withRate.needs.find((x) => /proposals/.test(x.what))?.value, "about 73", "with a win rate on enough answers, more proposals answered a month at that rate");
    ok(/at your win rate of 28% \(11 of 40 answered in the last 90 days\)/.test(withRate.needs.find((x) => /proposals/.test(x.what))!.how), "…with the rate and its count");
    const ranged = growthView(set("completed", 300000), EMPTY, [{ key: "crews", text: "2 or 3", value: { kind: "range", min: 2, max: 3, approx: true } }, { key: "jobsPerMonth", text: "8 to 12", value: { kind: "range", min: 8, max: 12, approx: true } }, { key: "monthlySales", text: "$80K–$100K completed", value: { kind: "money", min: 80000, max: 100000, approx: true } }], READY);
    eq(ranged.needs.map((x) => x.value), ["about 16–33", "about 2.7–12"], "rough figures give ranges, never one exact number: 16–33 more jobs, at 2.7–6 jobs a crew");
    ok(!/\d+(?:\.\d+)?%/.test(JSON.stringify(ranged)) && !/reserve|\bmust have\b/i.test(JSON.stringify(ranged)), "no percentage, no cash reserve, nothing JobFlex made up");
    let stop = growthView(set("completed", 90000), EMPTY, TOLD, READY);
    ok(/at or below where you are now/.test(stop.stop ?? "") && stop.paces.length === 0, "a target at or below today: nothing to work out, and it says so");
    stop = growthView(set("collected", 300000), EMPTY, TOLD, READY);
    ok(/counted the same way as the target/.test(stop.stop ?? "") && stop.needs.length === 0 && /not collected/.test(stop.baselineNote ?? ""), "a target in another measure than the starting figure: nothing is calculated, and the page says why");
    ok(/Set a target first/.test(growthView(EMPTY_GROWTH, EMPTY, TOLD, READY).stop ?? ""), "no target: it asks for one");
  }

  console.log("three paces to the same target");
  {
    const v = growthView(set("completed", 300000), EMPTY, TOLD, READY);
    eq(PACES.map((p) => `${p.name}:${p.months}`), ["Careful:12", "Middle:6", "Bold:3"], "the founder's choice: the same target in 12, 6 or 3 months");
    eq(v.paces.map((p) => p.perMonth.map((x) => x.value).join(" / ")), ["about 1.7 / about 0.3 / about $16,667", "about 3.3 / about 0.7 / about $33,333", "about 6.7 / about 1.3 / about $66,667"], "each pace: jobs, crews' worth of work and money added each month — the extra spread over its months");
    eq(v.paces.map((p) => p.advised), [true, true, true], "ready: every pace is advised");
    ok(/hardest/.test(v.paces[2].why), "…the bold one said to be the hardest");
    const no = growthView(set("completed", 300000), EMPTY, TOLD, NOT_YET);
    ok(no.paces.every((p) => !p.advised && /Ready to grow says not yet — fix cash first/.test(p.why)), "§63.8: while Ready to grow says not yet, no pace is advised — and it says what to fix");
    const ifr = growthView(set("completed", 300000), EMPTY, TOLD, READY_IF);
    eq(ifr.paces.map((p) => `${p.advised}:${p.why}`), ["true:The pace that leaves the most room to check cash and the money on each job after each step.", "true:Once crews and room for more work is fixed.", "false:Not advised while crews and room for more work is a gap."], "ready once one thing is fixed: the bold pace is not advised while that thing is a gap");
    const cant = growthView(set("completed", 300000), EMPTY, TOLD, CANNOT);
    eq(cant.paces.map((p) => p.advised), [true, false, false], "cannot tell yet: only the careful pace, while the answers it needs are given");
    ok(/No improvement is assumed/.test(PACE_RULE) && /same target reached in a different time/.test(PACE_RULE), "the page says what a pace is, and that nothing is assumed to get better");
    const atEnd = growthView(set("completed", 300000), EMPTY, [...TOLD, { key: "q.terms", text: "Everything at the end", value: null }, { key: "q.cash", text: "About a month", value: null }], NOT_YET);
    ok(/every extra job is paid for by you first/.test(atEnd.cash ?? "") && /about a month/.test(atEnd.cash ?? "") && !/\$/.test(atEnd.cash ?? ""), "paid at the end: each extra job is paid for first — said in words, with no dollar figure of its own");
  }

  console.log("the server side and the page");
  {
    const lib = code("src/lib/advisor/growth.ts");
    ok(!/from "@\/lib\/db"|getOpenAI|server-only|fetch\(/.test(lib), "the figures are pure code: no database, no model");
    const server = code("src/lib/advisor/server.ts");
    ok(/const growthKey = \(org: string\) => `advisor:growth:\$\{org\}`;/.test(server) && /growth: GrowthInput = \{ record: target, nums: nums90, told: all, disagree: facts90\.some\(\(f\) => f\.id === "c\.jobSizeGap"\), timezone: raw\.company\.timezone, spans, follow \}/.test(server), "one row per company; the page is handed the target, the advice's own 90 days, what was told, whether figures disagree — and (stage 17 part 2) the records for following the plan and the owner's marks");
    const action = code("src/actions/advisor.ts");
    const save = action.slice(action.indexOf("export async function saveAdvisorGrowth"), action.indexOf("export type TellResult"));
    ok(save.indexOf("await gate()") < save.indexOf("applyTarget(") && /if \(next\.changed\) await writeGrowth\(g\.org, next\.record\);/.test(save) && !/getOpenAI|adviseFrom|reportFrom|db\./.test(save), "the action: the lock first, then the one row — no model, no company record");
    const page = code("src/components/v3/advisor/advisor-page.tsx");
    ok(/\{ id: "growth", label: "Growth" \}/.test(page) && /<AdvisorGrowth input=\{view\.growth\}/.test(page) && !/<AdvisorReady /.test(page), "the founder's choice: a Growth tab, and Ready to grow moved onto it from My business");
    const ui = code("src/components/v3/advisor/advisor-growth.tsx");
    ok(/const ready = readiness\(given, pace\);/.test(ui) && /growthView\(record, input\.nums, told, ready, input\.disagree, files\)/.test(ui) && /<AdvisorReady answers=\{answers\} pace=\{pace\}/.test(ui), "the page runs the same code on the answers it holds, so a tap on Ready to grow changes the paces at once");
    ok(/role="radiogroup" aria-label="What your target counts"/.test(ui) && /inputMode="numeric"/.test(ui) && /data-growth-pace=\{p\.id\} data-advised=/.test(ui) && /\{PACE_RULE\}/.test(ui) && /\{GROWTH_INTRO\}/.test(ui), "what it counts is picked, the amount typed; three paces marked advised or not; both texts printed");
    ok(/No AI, no score, and no figure of JobFlex's own/.test(GROWTH_INTRO), "the page says how the figures are made");
    ok(ADVISOR_STAGE.now >= 15 && ADVISOR_TODAY.some((l) => /On the Growth tab, a “Ready to grow\?” card/.test(l)) && ADVISOR_TODAY.some((l) => /Three paces reach the same target in 12, 6 or 3 months/.test(l) && /never starts from a figure that counts something else/.test(l)) && ADVISOR_NOT_YET.some((l) => /cannot say what extra work ties up in cash/.test(l)), "stage 15; what works today and what is not there yet say so");
  }

  console.log(failed.length ? `advisor-growth: ${failed.length} of ${n} FAILED` : `advisor-growth: ${n} checks ok`);
  process.exit(failed.length ? 1 : 0);
}

main();
