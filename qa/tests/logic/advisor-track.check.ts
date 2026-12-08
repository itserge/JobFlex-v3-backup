// The Business Advisor, stage 17 part 2 — the Growth roadmap followed week by week (owner's prompt SCALE-05: "Given the
// owner accepts a 90-day growth plan, then weekly reviews track actual milestones and recommend adjustments based on
// observed changes"). The founder's choices (2026-11-27): steps marked like advice and verified by the records where
// they can; a growth step by the jobs started in JobFlex that month; behind → hold, never re-date.
//
// Run: NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-track.check.ts

import fs from "node:fs";
import path from "node:path";
import { dueSteps, spansNeeded, stepKey, trackOf, type Span } from "../../../src/lib/advisor/track";
import { roadmapOf } from "../../../src/lib/advisor/roadmap";
import { EMPTY_GROWTH, applyPace, applyTarget, growthView, type GrowthRecord } from "../../../src/lib/advisor/growth";
import { readiness } from "../../../src/lib/advisor/readiness";
import type { NumbersRaw } from "../../../src/lib/advisor/numbers";
import type { ToldFact } from "../../../src/lib/advisor/snapshot";
import { EMPTY_FOLLOW, ITEM_KEY, NO_MEASURES, applyFollow, type FollowRecord } from "../../../src/lib/advisor/weekly";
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
const code = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/^[ \t]*\/\*[\s\S]*?\*\/[ \t]*$/gm, "").replace(/^\s*\/\/.*$/gm, "");

const START = "2026-11-01T12:00:00.000Z";
const DAY = 86_400_000;
const at = (days: number) => new Date(Date.UTC(2026, 10, 1) + days * DAY).toISOString(); // the plan's days start at 00:00 UTC
const NUMS = (asOf: string): NumbersRaw => ({ asOf, windowDays: 90, ever: { proposalsSent: 0, invoices: 0, payments: 0, leads: 0, costs: 0 }, accepted: { n: 0, beforeTax: 0, tax: 0 }, changeOrders: { n: 0, beforeTax: 0 }, invoiced: { n: 0, asked: 0 }, collected: { n: 0, gross: 0, refunded: 0 }, openInvoices: [], decided: { accepted: 0, declined: 0 }, stillOpen: 0, replies: { leads: 0, minutes: [], waiting: 0 }, costs: { receipts: 0, crewPay: 0, project: 0, onReview: 0, jobsStarted: 0, jobsWithCost: 0 } });
const TOLD = (what: string): ToldFact[] => [
  { key: "crews", text: "2", value: { kind: "count", n: 2 } },
  { key: "jobsPerMonth", text: "About 10", value: { kind: "range", min: 10, max: 10, approx: true } },
  { key: "monthlySales", text: `About $100K ${what}`, value: { kind: "money", min: 100000, max: 100000, approx: true } },
];
const READY = readiness({ cash: "2 to 3 months", terms: "A deposit, then the rest at the end", jobCost: "Yes, I track it job by job", overBudget: "Rarely", backlog: "1 to 3 weeks", leads: "About right", reply: "The same day", ownerTime: "Selling and estimates" });
const rec = (measure: string, pace: string | null): GrowthRecord => {
  const t = applyTarget(EMPTY_GROWTH, { measure, amount: 300000 }, "Owner", START);
  if (!t.ok) throw new Error(t.error);
  if (!pace) return t.record;
  const p = applyPace(t.record, pace, START);
  if (!p.ok) throw new Error(p.error);
  return p.record;
};
const planFor = (r: GrowthRecord, what: string, now: string) => {
  const view = growthView(r, NUMS(now), TOLD(what), READY);
  return { view, plan: roadmapOf(view, READY, now, null)! };
};
const span = (id: string, from: string, to: string, jobs: number, collected = 0): [string, Span] => [id, { from, to, jobs, sold: 0, invoiced: 0, collected }];

function main() {
  console.log("a plan is followed once its pace is picked");
  {
    const { view, plan } = planFor(rec("completed", null), "completed", at(40));
    ok(!plan.chosen && spansNeeded(plan, at(40)).length === 0 && trackOf(plan, view, {}, EMPTY_FOLLOW, READY, at(40)).followed === false, "no pace picked: nothing followed, nothing read — the plan's days would move every day");
    const m = planFor(rec("completed", "middle"), "completed", at(40));
    eq(m.plan.milestones.filter((x) => x.kind === "step").map((x) => [x.id, x.jobs ? Math.round(x.jobs.min * 100) / 100 : null]), [["step-30", 3.33], ["step-60", 6.67], ["step-90", 10]], "each growth step carries its more jobs a month in all, as figures");
    eq(spansNeeded(m.plan, at(40)).map((x) => [x.id, x.from.slice(0, 10), x.to.slice(0, 10)]), [["base", "2026-10-02", "2026-11-01"], ["step-30", "2026-11-01", "2026-12-01"], ["step-60", "2026-12-01", "2026-12-11"]], "the records read: the 30 days before the plan, and each step's 30 days once begun — up to today");
    ok(stepKey(m.plan.start, "step-30") === "g:2026-11-01T00:00:00.000Z:step-30" && ITEM_KEY.test(stepKey(m.plan.start, "step-30")) && ITEM_KEY.test(stepKey(m.plan.start, "check-60")), "a step's name: the plan's first day and the step — a key the owner's marks accept");
  }

  console.log("the records' check on each step");
  {
    const now = at(40);
    const { view, plan } = planFor(rec("completed", "middle"), "completed", now);
    const need = spansNeeded(plan, now);
    const by = Object.fromEntries(need.map((x) => [x.id, x]));
    const spans = Object.fromEntries([span("base", by.base.from, by.base.to, 10), span("step-30", by["step-30"].from, by["step-30"].to, 15), span("step-60", by["step-60"].from, by["step-60"].to, 3)]);
    const t = trackOf(plan, view, spans, EMPTY_FOLLOW, READY, now);
    const s30 = t.steps.find((x) => x.id === "step-30")!;
    eq([s30.check.kind, s30.check.text], ["verified", "15 jobs started in JobFlex in this step's 30 days, against 10 in the 30 days before the plan — 5 more; the step is 4 more."], "step 1 met: 5 more jobs started than before the plan, against 4 needed");
    eq([s30.state, s30.stateWord], ["open", "Suggested"], "…but not marked: the owner's mark and the records' check are two things");
    eq(t.steps.find((x) => x.id === "step-60")!.check.kind, "onTheWay", "step 2's days are still running: so far");
    eq(t.steps.find((x) => x.id === "step-90")!.check.kind, "cannot", "step 3's days have not begun: nothing to count yet");
    eq(t.steps.find((x) => x.id === "target")!.check.text, "JobFlex does not record finished work as a sum, so it cannot check this target.", "a work-completed target cannot be checked by JobFlex — said so");
    eq(t.hold, null, "nothing behind: no hold");
    const done = applyFollow(EMPTY_FOLLOW, s30.key, "done", { who: "u1", now, measures: NO_MEASURES });
    const t2 = done.ok ? trackOf(plan, view, spans, done.record, READY, now) : null;
    eq(t2?.steps.find((x) => x.id === "step-30")?.stateWord, "Verified in JobFlex", "marked Done and the records agree: Verified in JobFlex");
    // A span read for other days (the plan changed since) is not held against the step.
    const moved = Object.fromEntries([span("base", by.base.from, by.base.to, 10), span("step-30", at(5), at(35), 30)]);
    eq(trackOf(plan, view, moved, EMPTY_FOLLOW, READY, now).steps.find((x) => x.id === "step-30")!.check.kind, "cannot", "records read for other days are never held against a step");
  }

  console.log("behind: hold the next step, never re-date");
  {
    const now = at(65);
    const { view, plan } = planFor(rec("completed", "middle"), "completed", now);
    const by = Object.fromEntries(spansNeeded(plan, now).map((x) => [x.id, x]));
    const spans = Object.fromEntries([span("base", by.base.from, by.base.to, 10), span("step-30", by["step-30"].from, by["step-30"].to, 12), span("step-60", by["step-60"].from, by["step-60"].to, 18)]);
    const t = trackOf(plan, view, spans, EMPTY_FOLLOW, READY, now);
    const s30 = t.steps.find((x) => x.id === "step-30")!;
    eq(s30.check.kind, "behind", "step 1's days are over with 2 more jobs against 4: behind");
    ok(t.hold && /^Behind: “About 3\.3 more jobs a month in all” — 12 jobs started/.test(t.hold.text) && /Hold the next step until this one is done\. The dates stay as they are\./.test(t.hold.text), `hold: the step, the records, and that the dates stay — got ${t.hold?.text}`);
    eq(t.hold?.slower, { id: "careful", name: "Careful", months: 12 }, "…and the slower pace is offered");
    eq(planFor(rec("completed", "middle"), "completed", now).plan.milestones.map((m) => m.due), plan.milestones.map((m) => m.due), "the plan's dates are the same as before — never moved by being behind");
    const careful = planFor(rec("completed", "careful"), "completed", now);
    const cb = Object.fromEntries(spansNeeded(careful.plan, now).map((x) => [x.id, x]));
    const tc = trackOf(careful.plan, careful.view, Object.fromEntries([span("base", cb.base.from, cb.base.to, 10), span("step-30", cb["step-30"].from, cb["step-30"].to, 10)]), EMPTY_FOLLOW, READY, now);
    ok(tc.hold !== null && tc.hold.slower === null, "at the careful pace there is no slower one to offer");
    const turned = applyFollow(EMPTY_FOLLOW, s30.key, "no", { who: null, now, measures: NO_MEASURES });
    eq(turned.ok ? trackOf(plan, view, spans, turned.record, READY, now).hold : "x", null, "a step the owner turned down does not hold the plan");
    // A check that did not pass holds the next step too.
    const check = t.steps.find((x) => x.kind === "check")!;
    const nope = applyFollow(EMPTY_FOLLOW, check.key, "no", { who: null, now, measures: NO_MEASURES });
    const tn = nope.ok ? trackOf(plan, view, {}, nope.record, READY, now) : null;
    ok(tn?.hold && /A check did not pass/.test(tn.hold.text) && tn.steps.find((x) => x.key === check.key)?.stateWord === "Did not pass", "a check marked Did not pass holds the next step");
    const pass = applyFollow(EMPTY_FOLLOW, check.key, "done", { who: null, now, measures: NO_MEASURES });
    eq(pass.ok ? trackOf(plan, view, {}, pass.record, READY, now).steps.find((x) => x.key === check.key)?.stateWord : "x", "Passed — your word", "a check passed is the owner's word");
  }

  console.log("the target, in its own measure");
  {
    const now = at(200);
    const { view, plan } = planFor(rec("collected", "middle"), "collected", now);
    const target = plan.milestones.find((m) => m.kind === "target")!;
    const by = Object.fromEntries(spansNeeded(plan, now).map((x) => [x.id, x]));
    ok(!!by.target, "the target's last 30 days are read once they begin");
    const hit = trackOf(plan, view, Object.fromEntries([span("target", by.target.from, by.target.to, 0, 310000)]), EMPTY_FOLLOW, READY, now).steps.find((x) => x.id === "target")!;
    eq([hit.check.kind, hit.check.text], ["verified", "$310,000 collected in JobFlex in the target's last 30 days, against $300,000."], "collected in its last 30 days reached the target: verified");
    const miss = trackOf(plan, view, Object.fromEntries([span("target", by.target.from, by.target.to, 0, 120000)]), EMPTY_FOLLOW, READY, now);
    ok(miss.steps.find((x) => x.id === "target")!.check.kind === (Date.parse(target.due) <= Date.parse(now) ? "behind" : "onTheWay"), "short of it: behind once its day has passed, so far before");
  }

  console.log("the fix and the answers rest on the owner's answers");
  {
    const NOT_YET = readiness({ cash: "Less than 2 weeks", terms: "Everything at the end" });
    const r = rec("completed", "careful");
    const view = growthView(r, NUMS(at(10)), TOLD("completed"), NOT_YET);
    const plan = roadmapOf(view, NOT_YET, at(10), null)!;
    const t = trackOf(plan, view, {}, EMPTY_FOLLOW, NOT_YET, at(10));
    const fix = t.steps.find((x) => x.kind === "fix")!;
    ok(/By your answers, cash is still the gap on Ready to grow\./.test(fix.check.text) && fix.check.kind === "cannot", "the fix: by the owner's answers — never verified by records");
  }

  console.log("put off, and what the weekly review shows");
  {
    const now = at(40);
    const { view, plan } = planFor(rec("completed", "middle"), "completed", now);
    const s60 = plan.milestones.find((m) => m.id === "step-60")!;
    let f: FollowRecord = EMPTY_FOLLOW;
    const later = applyFollow(f, stepKey(plan.start, "check-60"), "later", { days: 7, who: null, now: at(20), measures: NO_MEASURES });
    if (later.ok) f = later.record;
    const t = trackOf(plan, view, {}, f, READY, now);
    eq(t.steps.find((x) => x.id === "check-60")!.back, true, "put off a week, the week has passed: it comes back");
    const due = dueSteps(t, now);
    ok(due.every((x) => x.state !== "done" && x.state !== "no") && due.some((x) => x.id === "step-30" && x.late) && !due.some((x) => x.id === s60.id && Date.parse(s60.due) > Date.parse(now) + 7 * DAY), "the weekly review: steps past due and not done, and those due in seven days — no further");
  }

  console.log("the server side and the page");
  {
    const ns = code("src/lib/advisor/numbersServer.ts");
    const fn = ns.slice(ns.indexOf("export async function readSpan("), ns.indexOf("export async function readNumbers("));
    ok(/db\.job\.count\(\{ where: \{ \.\.\.by, startsAt: span \} \}\)/.test(fn) && /acceptedAt: span/.test(fn) && /status: \{ in: RECEIVED \}, livemode: true, paidAt: span/.test(fn) && !/\.(create|update|upsert|delete)\w*\(/.test(fn), "the span reader: jobs by their start, money by readNumbers' own rules, every query by the company's id, nothing written");
    const server = code("src/lib/advisor/server.ts");
    ok(/const need = plan \? spansNeeded\(plan, now\.toISOString\(\)\) : \[\];/.test(server) && /readSpan\(org, new Date\(n\.from\), new Date\(n\.to\)\)/.test(server), "only the spans a picked plan needs are read");
    ok(/trackOf\(plan, gv, p\.spans, p\.follow, r, p\.nums90\.asOf\)/.test(server) && /steps: track\.steps\.map\(\(x\) => x\.key\)/.test(server), "the weekly review follows the plan the Growth tab shows, on the same answers");
    const action = code("src/actions/advisor.ts");
    const mark = action.slice(action.indexOf("export async function markAdvisorStep("), action.indexOf("export async function firstAdvisorFollow("));
    ok(/const g = await gate\(\);\s*if \(!g\.ok\) return g;/.test(mark) && /\(loaded\.input\.steps \?\? \[\]\)\.includes\(key\)/.test(mark) && /writeFollow\(g\.org, next\.record\)/.test(mark) && !/writeGrowth|saveAdvisorPace|db\./.test(mark), "a mark on a step: the lock first, only a step of the plan as it is, only the owner's marks written — never the plan or its pace");
    const ui = code("src/components/v3/advisor/advisor-growth.tsx");
    ok(/trackOf\(plan, view, input\.spans \?\? \{\}, follow, ready, input\.nums\.asOf\)/.test(ui) && /data-growth-hold/.test(ui) && /data-growth-slower/.test(ui) && /onClick=\{\(\) => choose\(track\.hold!\.slower!\.id\)\}/.test(ui) && /Did not pass/.test(ui) && /Verified in JobFlex: /.test(ui), "the Growth tab: each step's mark and check, the hold, and the slower pace as the owner's own choice");
    const wk = code("src/components/v3/advisor/advisor-weekly.tsx");
    ok(/data-week-due=\{m\.key\}/.test(wk) && /data-week-hold/.test(wk) && /Pick a pace on the Growth tab to follow your plan week by week/.test(wk), "the weekly review: the steps due, the hold, and how to start following");
    ok(ADVISOR_TODAY.some((l) => /each step of your roadmap is followed too/.test(l) && /never move on their own/.test(l)) && ADVISOR_NOT_YET.some((l) => /work kept outside JobFlex is not counted in a growth step/.test(l)), "what works today and what does not say so");
  }

  console.log(failed.length ? `advisor-track: ${failed.length} of ${n} FAILED` : `advisor-track: ${n} checks ok`);
  process.exit(failed.length ? 1 : 0);
}

main();
