// The Business Advisor, stage 15 part 2 (owner's prompt §63.6: "a concrete 30/60/90-day plan plus longer milestones.
// Every milestone should have an owner, metric, due date, prerequisite, expected impact, confidence and a link to
// existing JobFlex workflows … Recalculate when sales, capacity, prices or costs change. Distinguish recommendations from
// actions"; §63.5 points 5–7 and 10; §63.8 "Not all owners should scale"). lib/advisor/roadmap is pure: plain code, on
// the owner's own target, figures and answers.
//
// Run: NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-roadmap.check.ts

import fs from "node:fs";
import path from "node:path";
import { CHECK, FIX_METRIC, ROADMAP_NOTE, roadmapOf, type Roadmap } from "../../../src/lib/advisor/roadmap";
import { EMPTY_GROWTH, applyPace, applyTarget, cleanGrowth, growthView, type GrowthRecord } from "../../../src/lib/advisor/growth";
import type { NumbersRaw } from "../../../src/lib/advisor/numbers";
import { readiness } from "../../../src/lib/advisor/readiness";
import type { ToldFact } from "../../../src/lib/advisor/snapshot";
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

const NOW = "2026-11-26T12:00:00.000Z";
const NUMS: NumbersRaw = { asOf: NOW, windowDays: 90, ever: { proposalsSent: 0, invoices: 0, payments: 0, leads: 0, costs: 0 }, accepted: { n: 0, beforeTax: 0, tax: 0 }, changeOrders: { n: 0, beforeTax: 0 }, invoiced: { n: 0, asked: 0 }, collected: { n: 0, gross: 0, refunded: 0 }, openInvoices: [], decided: { accepted: 0, declined: 0 }, stillOpen: 0, replies: { leads: 0, minutes: [], waiting: 0 }, costs: { receipts: 0, crewPay: 0, project: 0, onReview: 0, jobsStarted: 0, jobsWithCost: 0 } };
const TOLD: ToldFact[] = [
  { key: "crews", text: "2", value: { kind: "count", n: 2 } },
  { key: "jobsPerMonth", text: "About 10", value: { kind: "range", min: 10, max: 10, approx: true } },
  { key: "monthlySales", text: "About $100K in work completed", value: { kind: "money", min: 100000, max: 100000, approx: true } },
];
const target = (): GrowthRecord => {
  const r = applyTarget(EMPTY_GROWTH, { measure: "completed", amount: 300000 }, "Owner", NOW);
  if (!r.ok) throw new Error(r.error);
  return r.record;
};
const withPace = (rec: GrowthRecord, pace: string, at = NOW) => {
  const r = applyPace(rec, pace, at);
  if (!r.ok) throw new Error(r.error);
  return r.record;
};
const READY = readiness({ cash: "2 to 3 months", terms: "A deposit, then the rest at the end", jobCost: "Yes, I track it job by job", overBudget: "Rarely", backlog: "1 to 3 weeks", leads: "About right", reply: "The same day", ownerTime: "Selling and estimates" });
const READY_IF = readiness({ cash: "2 to 3 months", terms: "A deposit, then the rest at the end", jobCost: "Yes, I track it job by job", overBudget: "Rarely", backlog: "A month or more", leads: "About right", reply: "The same day", ownerTime: "Selling and estimates" });
const NOT_YET = readiness({ cash: "Less than 2 weeks", terms: "Everything at the end" });
const CANNOT = readiness({});
const plan = (rec: GrowthRecord, r = READY, told = TOLD): Roadmap => roadmapOf(growthView(rec, NUMS, told, r), r, NOW)!;
const line = (p: Roadmap) => p.milestones.map((m) => `${m.when}:${m.kind}`).join(" ");

function main() {
  console.log("the pace the owner chose");
  {
    const rec = target();
    eq([rec.pace, rec.paceAt], [null, null], "a new target has no pace chosen");
    ok(!applyPace(rec, "fast", NOW).ok && !applyPace(EMPTY_GROWTH, "careful", NOW).ok, "only one of the three paces, and only once there is a target");
    const bold = withPace(rec, "bold", "2026-12-01T09:00:00.000Z");
    eq([bold.pace, bold.paceAt, bold.measure, bold.amount], ["bold", "2026-12-01T09:00:00.000Z", "completed", 300000], "choosing a pace keeps the target and says when");
    const again = applyPace(bold, "bold", "2026-12-05T00:00:00.000Z");
    ok(again.ok && !again.changed, "the same pace again changes nothing — the roadmap's start stays put");
    const retarget = applyTarget(bold, { measure: "completed", amount: 250000 }, "Owner", "2026-12-02T00:00:00.000Z");
    ok(retarget.ok && retarget.record.pace === "bold" && retarget.record.history.length === 1, "a new target keeps the chosen pace; the old target goes to the history");
    eq(cleanGrowth({ ...bold, pace: "turbo" }).pace, null, "a kept pace that is not one of the three is no pace");
  }

  console.log("ready: steps, a check before each, the target");
  {
    const p = plan(target());
    eq([p.pace, p.chosen, p.months, p.start], ["careful", false, 12, "2026-11-26T00:00:00.000Z"], "until one is chosen, the careful pace, from today");
    eq(line(p), "30:step 60:check 60:step 90:check 90:step target:target", "§63.6: the first 30 days, days 31 to 60, days 61 to 90, and the target — a check before every next step");
    eq(p.milestones.filter((m) => m.kind === "step").map((m) => m.title), ["About 1.7 more jobs a month in all", "About 3.3 more jobs a month in all", "About 5 more jobs a month in all"], "each step is a share of the owner's own target: about 20 more jobs over 12 months");
    eq(p.milestones.map((m) => m.due.slice(0, 10)), ["2026-12-26", "2027-01-18", "2027-01-25", "2027-02-17", "2027-02-24", "2027-11-26"], "every milestone has a due date: steps at 30, 60, 90 days, each check a week before its step, the target at 12 months");
    ok(p.milestones.every((m) => m.owner === "You" && m.metric.length > 10 && m.confidence.length > 10), "every milestone has an owner, what to look at, and how sure it is");
    ok(p.milestones.filter((m) => m.kind !== "target").every((m) => m.link && m.link.href.startsWith("/dashboard/")), "…and a link to where in JobFlex it is done");
    ok(p.milestones.find((m) => m.id === "step-60")?.prerequisite === "The check before it, passed" && p.milestones.find((m) => m.id === "check-60")?.metric === CHECK, "a step comes after its check; the check is cash and the money on each job");
    ok(p.milestones.filter((m) => m.kind === "step").every((m) => /range, not a promise/.test(m.confidence)), "a growth step says it is a range, not a promise");
    eq(p.checkpoints, ["Day 60: your cash still lasts as long as it did, and the newest finished jobs cost no more than their price.", "Day 90: your cash still lasts as long as it did, and the newest finished jobs cost no more than their price."], "§63.5 point 10: the decision checkpoints, listed");
    eq(p.risks.map((x) => x.area), ["Cash for the extra work"], "ready: the one risk left is what the extra work ties up in cash, which JobFlex cannot see");
    const b = plan(withPace(target(), "bold", "2026-12-01T09:00:00.000Z"));
    eq([b.pace, b.chosen, b.start.slice(0, 10), b.milestones.filter((m) => m.kind === "step").map((m) => m.title).join(" | "), b.milestones.at(-1)!.due.slice(0, 10)], ["bold", true, "2026-12-01", "About 6.7 more jobs a month in all | About 13 more jobs a month in all | About 20 more jobs a month in all", "2027-03-02"], "the bold pace: the whole extra in three monthly steps, from the day it was chosen");
    ok(b.risks.some((x) => x.area === "The pace" && /check cash every two weeks/i.test(x.mitigation)), "…with its own risk: check cash every two weeks");
  }

  console.log("fix before grow");
  {
    const ifr = plan(withPace(target(), "middle"), READY_IF);
    eq(line(ifr), "30:fix 60:step 90:check 90:step target:target", "ready once one thing is fixed: the fix in the first 30 days, growth after it");
    const fix = ifr.milestones[0];
    eq([fix.title, fix.metric, fix.link?.href], ["Try the extra work with a subcontracted crew on a few overflow jobs before hiring anyone.", FIX_METRIC.delivery, "/dashboard/jobs"], "the fix is Ready to grow's own, with how to know it is done and where");
    ok(ifr.milestones.find((m) => m.id === "step-60")?.prerequisite === "The first 30 days' fix, done" && ifr.milestones.at(-1)!.due.slice(0, 10) === "2027-06-27", "the first step waits for the fix; the target moves out by those 30 days");
    const no = plan(target(), NOT_YET);
    eq(line(no), "30:fix 60:check 90:answer", "§63.8 not yet: the 90 days are the fix and the checks that it held — no growth step");
    ok(no.milestones[0].title.startsWith("Change how new jobs are paid") && /cash would last a month or more/.test(no.milestones[0].metric) && /Ready to grow no longer says not yet/.test(no.milestones[2].metric), "fix cash first, and ask Ready to grow again at 90 days");
    eq(no.checkpoints, ["Day 60: the fix held.", "Day 90: Ready to grow, asked again, no longer says not yet."], "…with its own checkpoints");
    ok(no.risks[0].area === "Cash" && no.risks.every((x) => x.mitigation.length > 10), "the risks, cash first, each with what to do about it");
    const cant = plan(target(), CANNOT);
    eq(line(cant), "30:answer 60:step", "cannot tell yet: the answers first, then the first step if it then says ready");
    ok(/, and 5 more$/.test(cant.milestones[0].title) && /If Ready to grow then says ready/.test(cant.milestones[1].title), "the answers it still needs, the first three named");
  }

  console.log("what it will not do");
  {
    ok(roadmapOf(growthView(EMPTY_GROWTH, NUMS, TOLD, READY), READY, NOW) === null, "no target, no roadmap");
    const collected = applyTarget(EMPTY_GROWTH, { measure: "collected", amount: 300000 }, "Owner", NOW);
    ok(collected.ok && roadmapOf(growthView(collected.record, NUMS, TOLD, READY), READY, NOW) === null, "a target the starting figure cannot be counted against: no roadmap either");
    const noSize = plan(target(), READY, [TOLD[2]]);
    ok(noSize.milestones.length === 0 && /what a typical job brings in/.test(noSize.note ?? ""), "without a typical job there are no growth steps, and the page says what is needed");
    const all = JSON.stringify([plan(target()), plan(target(), READY_IF), plan(target(), NOT_YET)]);
    ok(!/\d+(?:\.\d+)?\s?%|reserve|hire \d|\d+ crews?\b/i.test(all), "no percentage, no cash reserve, no number of crews to hire");
    ok(/A plan to follow, not something JobFlex does for you/.test(ROADMAP_NOTE) && /Worked out again every time you open this tab/.test(ROADMAP_NOTE), "§63.6: a recommendation, not an action — and recalculated each time");
  }

  console.log("the server side and the page");
  {
    ok(!/from "@\/lib\/db"|getOpenAI|server-only|fetch\(/.test(code("src/lib/advisor/roadmap.ts")), "the roadmap is pure code: no database, no model");
    const action = code("src/actions/advisor.ts");
    const save = action.slice(action.indexOf("export async function saveAdvisorPace"), action.indexOf("export type TellResult"));
    ok(save.indexOf("await gate()") < save.indexOf("applyPace(") && /if \(next\.changed\) await writeGrowth\(g\.org, next\.record\);/.test(save) && !/getOpenAI|db\./.test(save), "the pace is saved after the lock, in the same one row, with no model");
    ok(/timezone: raw\.company\.timezone/.test(code("src/lib/advisor/server.ts")), "the page is handed the company's clock for the dates");
    const ui = code("src/components/v3/advisor/advisor-growth.tsx");
    ok(/roadmapOf\(view, ready, input\.nums\.asOf, quietRisk\(history, record\?\.measure \?\? null\)\)/.test(ui), "the page works the roadmap out on the answers it holds, from the moment the records were read — so the server's render and the browser's agree");
    ok(/saveAdvisorPace\(id\)/.test(ui) && /data-growth-choose=\{p\.id\}/.test(ui) && /"Your pace" : "Plan at this pace"/.test(ui), "each pace can be chosen for the roadmap");
    ok(/data-milestone=\{m\.id\}/.test(ui) && /<dt>Who<\/dt>/.test(ui) && /<dt>Done when<\/dt>/.test(ui) && /<dt>After<\/dt>/.test(ui) && /<dt>What it does<\/dt>/.test(ui) && /<dt>How sure<\/dt>/.test(ui) && /by \{dayOf\(m\.due, input\.timezone\)\}/.test(ui) && /Open \{m\.link\.name\}/.test(ui), "§63.6: each milestone shows who, when it is done, after what, what it does, how sure, by when, and where");
    ok(/Decision checkpoints/.test(ui) && /Risks, and what to do about each/.test(ui) && /\{ROADMAP_NOTE\}/.test(ui), "the checkpoints and the risks with their mitigations are on the page");
    ok(ADVISOR_TODAY.some((l) => /30, 60 and 90-day roadmap/.test(l)) && !ADVISOR_NOT_YET.some((l) => /no 30, 60 and 90-day roadmap yet/.test(l)), "what works today says the roadmap; it is no longer listed as not there yet");
  }

  console.log(failed.length ? `advisor-roadmap: ${failed.length} of ${n} FAILED` : `advisor-roadmap: ${n} checks ok`);
  process.exit(failed.length ? 1 : 0);
}

main();
