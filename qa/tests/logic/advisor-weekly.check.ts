// The Business Advisor, stage 17 part 1 — the weekly review (owner's prompt §38.5: what changed, what needs a decision,
// what can wait, money at risk or opportunity, goals progress, what happened to last week's recommendations; "up to
// three top decisions … what the Advisor learned, what remains uncertain, and what results have actually been
// observed. Support user correction, postponement, opt-out and priority changes"; Story 12 "suggested, requested,
// received, verified"). The founder's choices (2026-11-27): on the page only, plain code with no AI, the owner marks
// and the records verify.
//
// Run: NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-weekly.check.ts

import fs from "node:fs";
import path from "node:path";
import { EMPTY_FOLLOW, EMPTY_WEEKLY, LATER_DAYS, NO_MEASURES, STATE_WORD, WEEKLY_INTRO, WEEKS_MAX, applyFirst, applyFollow, checkOf, cleanFollow, cleanWeekly, goalsOf, keepWeek, measureFor, measuresOf, weekLabel, weekOf, weekToKeep, weeklyView, type Candidate, type FollowRecord, type Measures, type WeeklyInput } from "../../../src/lib/advisor/weekly";
import type { NumbersRaw } from "../../../src/lib/advisor/numbers";
import type { SnapFact } from "../../../src/lib/advisor/snapshot";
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

const NOW = "2026-11-27T15:00:00.000Z"; // a Friday
const nums = (over: Partial<NumbersRaw> = {}): NumbersRaw => ({ asOf: NOW, windowDays: 90, ever: { proposalsSent: 4, invoices: 6, payments: 3, leads: 10, costs: 1 }, accepted: { n: 0, beforeTax: 0, tax: 0 }, changeOrders: { n: 0, beforeTax: 0 }, invoiced: { n: 0, asked: 0 }, collected: { n: 0, gross: 0, refunded: 0 }, openInvoices: [{ amount: 12000, dueDate: "2026-11-01T00:00:00.000Z" }, { amount: 8000, dueDate: "2026-10-15T00:00:00.000Z" }, { amount: 5000, dueDate: "2026-12-20T00:00:00.000Z" }, { amount: 1000, dueDate: null }], decided: { accepted: 0, declined: 0 }, stillOpen: 2, replies: { leads: 10, minutes: [60, 120, 600, 30, 240], waiting: 1 }, costs: { receipts: 0, crewPay: 0, project: 0, onReview: 0, jobsStarted: 6, jobsWithCost: 1 }, ...over });
const ADVICE_AT = "2026-11-20T18:00:00.000Z";
const REPORT_AT = "2026-11-25T18:00:00.000Z";
const cand = (source: "advice" | "report", k: number, basedOn: string[], title: string, ticked = false): Candidate => ({ key: `${source === "advice" ? "a" : "r"}:${source === "advice" ? ADVICE_AT : REPORT_AT}:${k}`, source, n: k, areaName: "Getting paid", title, why: "Because.", firstStep: "Call them.", basedOn, madeAt: source === "advice" ? ADVICE_AT : REPORT_AT, ticked });
const CANDS: Candidate[] = [
  cand("advice", 1, ["t.crews"], "Hire a part-time office helper"),
  cand("advice", 2, ["n.replySpeed"], "Answer new leads the same day"),
  cand("advice", 3, ["u.costs"], "Write down what each job costs"),
  cand("report", 1, ["n.owed"], "Go after the $20,000 that is late"),
  cand("report", 2, ["t.worry"], "Plan the winter"),
  cand("report", 3, ["t.holdsBack"], "Take yourself off the phone"),
];
const F = (id: string, text: string, label: SnapFact["label"] = "recorded"): SnapFact => ({ id, label, name: id, text });
const base = (over: Partial<WeeklyInput> = {}): WeeklyInput => ({ now: NOW, tz: "America/Los_Angeles", candidates: CANDS, follow: EMPTY_FOLLOW, weekly: EMPTY_WEEKLY, facts: [F("n.owed", "$26,000 owed; $20,000 late"), F("t.crews", "2", "told"), F("k.decks.x", "trade", "trade"), F("f.completed.avg", "file", "file")], adviceFacts: [F("n.owed", "$30,000 owed; $25,000 late"), F("t.crews", "2", "told")], adviceMadeAt: ADVICE_AT, nums: nums(), goals: goalsOf("profit", { amount: "$300,000", measureName: "Work completed" }, { value: "about $100,000 a month", from: "You told me" }, []), told: [{ label: "Crews", at: "2026-11-19T00:00:00.000Z" }, { label: "Monthly sales", at: "2026-11-26T00:00:00.000Z" }], uncertain: 3, ...over });
const mark = (rec: FollowRecord, key: string, state: string, at: string, measures: Measures = measuresOf(nums()), days?: number) => {
  const r = applyFollow(rec, key, state, { days, who: "u1", now: at, measures });
  if (!r.ok) throw new Error(r.error);
  return r.record;
};

function main() {
  console.log("what the records can check");
  {
    eq(measuresOf(nums()), { late: 20000, reply: 120, costsWith: 1, costsStarted: 6 }, "late money is only what is past its due date; the middle reply; jobs with a cost of those started");
    eq(measuresOf(nums({ ever: { proposalsSent: 0, invoices: 0, payments: 0, leads: 0, costs: 0 }, openInvoices: [], replies: { leads: 2, minutes: [5, 9], waiting: 0 }, costs: { receipts: 0, crewPay: 0, project: 0, onReview: 0, jobsStarted: 0, jobsWithCost: 0 } })), NO_MEASURES, "what JobFlex cannot give is not known — never a zero");
    eq([measureFor(["n.owed"]), measureFor(["t.q.reply"]), measureFor(["u.jobCost"]), measureFor(["t.crews", "t.worry"])], ["late", "reply", "costs", null], "which record checks a piece of advice, by what it stood on — most have none");
    const was = measuresOf(nums());
    const paid = measuresOf(nums({ openInvoices: [{ amount: 5000, dueDate: "2026-12-20T00:00:00.000Z" }] }));
    eq(checkOf("late", was, paid), { kind: "verified", text: "Late money: $20,000 when you started; $0 now." }, "late money gone: verified, with both figures");
    eq(checkOf("late", was, was).kind, "notYet", "late money the same: not in the records yet");
    eq(checkOf("reply", was, measuresOf(nums({ replies: { leads: 10, minutes: [20, 30, 40, 50, 60], waiting: 0 } }))).text, "A first reply to a new lead: 2 h when you started; 40 min now.", "reply speed, in words");
    eq(checkOf("costs", was, measuresOf(nums({ costs: { receipts: 0, crewPay: 0, project: 0, onReview: 0, jobsStarted: 6, jobsWithCost: 5 } }))).kind, "verified", "costs recorded on more of the jobs started: verified");
    eq([checkOf(null, was, was).kind, checkOf("late", null, was).kind, checkOf("reply", { ...was, reply: null }, was).kind], ["cannot", "cannot", "cannot"], "no record to check, nothing marked yet, or no figure then: it says it cannot — never verified");
  }

  console.log("the owner's marks");
  {
    const k = CANDS[3].key;
    ok(!applyFollow(EMPTY_FOLLOW, "x:1", "done", { who: null, now: NOW, measures: NO_MEASURES }).ok && !applyFollow(EMPTY_FOLLOW, k, "finished", { who: null, now: NOW, measures: NO_MEASURES }).ok, "only a real piece of advice, and only Doing, Done, Put off or Not for me");
    ok(!applyFollow(EMPTY_FOLLOW, k, "later", { days: 3, who: null, now: NOW, measures: NO_MEASURES }).ok && LATER_DAYS.join() === "7,14,30", "put off: a week, two weeks or a month — nothing else");
    const doing = mark(EMPTY_FOLLOW, k, "doing", "2026-11-21T10:00:00.000Z");
    ok(doing.items[k].state === "doing" && doing.items[k].base?.late === 20000, "Doing keeps the records' figures that day — what verified is measured from");
    const later = mark(doing, k, "later", "2026-11-22T10:00:00.000Z", NO_MEASURES, 14);
    ok(later.items[k].until === "2026-12-06T10:00:00.000Z" && later.items[k].base?.late === 20000 && later.items[k].history[0].state === "doing", "put off for two weeks: until that day; the first figures stay; the mark before is kept");
    ok(!("x" in mark(later, k, "open", NOW).items) && Object.keys(mark(later, k, "open", NOW).items).length === 0, "back to suggested takes the mark away");
    const no = mark(EMPTY_FOLLOW, k, "no", NOW);
    ok(no.items[k].base === null, "Not for me keeps no figures");
    const same = applyFollow(doing, k, "doing", { who: null, now: NOW, measures: NO_MEASURES });
    ok(same.ok && !same.changed, "the same mark again changes nothing");
    const f1 = applyFirst(EMPTY_FOLLOW, k, true, "u1", NOW, measuresOf(nums()));
    ok(f1.ok && f1.record.items[k].state === "doing" && f1.record.items[k].first === NOW && f1.record.items[k].base?.late === 20000, "Do this first on something unmarked starts it: Doing, first, with today's figures");
    const f2 = f1.ok ? applyFirst(f1.record, k, false, "u1", NOW, NO_MEASURES) : null;
    ok(f2?.ok && f2.record.items[k].first === null && f2.record.items[k].state === "doing", "pressed again, it goes back to its place");
    eq(cleanFollow({ items: { [k]: { state: "doing", at: NOW, base: { late: "lots" } }, "bad:key": { state: "done", at: NOW }, [CANDS[0].key]: { state: "maybe", at: NOW } } }).items[k]?.base, { late: null, reply: null, costsWith: null, costsStarted: null }, "a kept row is read back strictly: a figure that is not a number is not known; a bad key or state is left out");
    eq(Object.keys(cleanFollow({ items: { "bad:key": { state: "done", at: NOW } } }).items), [], "…left out");
  }

  console.log("a week starts on Monday, on the company's clock");
  {
    eq([weekOf("2026-11-27T15:00:00.000Z", "America/Los_Angeles"), weekOf("2026-11-30T03:00:00.000Z", "America/Los_Angeles"), weekOf("2026-11-30T03:00:00.000Z", null), weekOf("2026-11-30T03:00:00.000Z", "Not/AZone")], ["2026-11-23", "2026-11-23", "2026-11-30", "2026-11-30"], "Sunday night in Seattle is still the week before; an unknown zone is UTC");
    eq(weekLabel("2026-11-23"), "Week of Nov 23", "the week's name");
  }

  console.log("the review");
  {
    const v = weeklyView(base());
    eq([v.week, v.weekLabel, v.keptAt, v.since], ["2026-11-23", "Week of Nov 23", null, { kind: "advice", label: "your advice of Nov 20" }], "this week, not kept yet, measured from the advice");
    eq(v.decide.map((x) => x.key), [CANDS[3].key, CANDS[4].key, CANDS[5].key], "up to three to decide: late money first when some is late, then the newer report's own order");
    eq(v.wait.map((x) => x.key), [CANDS[0].key, CANDS[1].key, CANDS[2].key], "the rest can wait");
    ok(v.decide.every((x) => x.state === "open" && x.stateWord === "Suggested"), "nothing marked: each is Suggested");
    eq(v.changed.map((c) => [c.name, c.was, c.now]), [["n.owed", "$30,000 owed; $25,000 late", "$26,000 owed; $20,000 late"]], "what changed since the advice — trade notes and a file's sums are never a change");
    eq(v.money, { late: "$20,000 is late, on 2 invoices past their due date.", owed: "$26,000 is owed to you on 4 unpaid invoices.", open: "2 proposals sent and still waiting for an answer.", none: null }, "money at risk and money waiting, from JobFlex's invoices and proposals");
    eq([v.learned, v.uncertain], [["Monthly sales"], 3], "what it learned since the advice, and how many questions are still open");
    eq(v.goals, { focus: "Increase my profit", target: "$300,000 a month, counted as work completed", now: "about $100,000 a month", nowFrom: "You told me", due: [], followed: false, hold: null }, "the goal: the focus and the Growth target with where the business is");
  }
  {
    // A week of marks: one ticked on Today, one Doing with late money paid since, one put off that has come back, one not for me, one first.
    let fol = mark(EMPTY_FOLLOW, CANDS[3].key, "done", "2026-11-26T10:00:00.000Z", measuresOf(nums()));
    fol = mark(fol, CANDS[4].key, "later", "2026-11-12T10:00:00.000Z", NO_MEASURES, 7);
    fol = mark(fol, CANDS[5].key, "no", "2026-11-26T11:00:00.000Z");
    const f = applyFirst(fol, CANDS[0].key, true, "u1", "2026-11-26T12:00:00.000Z", measuresOf(nums()));
    if (!f.ok) throw new Error("first");
    const paidNow = nums({ openInvoices: [{ amount: 5000, dueDate: "2026-12-20T00:00:00.000Z" }] });
    const cands = CANDS.map((c) => (c.key === CANDS[2].key ? { ...c, ticked: true } : c));
    const v = weeklyView(base({ follow: f.record, nums: paidNow, candidates: cands }));
    const by = (k: string) => [...v.decide, ...v.wait, ...v.followed].find((x) => x.key === k)!;
    eq([by(CANDS[3].key).state, by(CANDS[3].key).stateWord, by(CANDS[3].key).check.kind], ["done", "Verified in JobFlex", "verified"], "Done, and the late money is gone: Verified in JobFlex");
    eq([by(CANDS[2].key).state, by(CANDS[2].key).stateWord], ["done", "You said done"], "ticked on Today: done — in the owner's word, since its records cannot check it yet");
    eq([by(CANDS[4].key).state, by(CANDS[4].key).back], ["open", true], "put off a week, the week has passed: it comes back");
    eq(v.decide[0].key, CANDS[0].key, "the owner's Do this first leads what needs a decision");
    ok(v.decide[0].first && v.decide[0].state === "doing", "…and it is under way");
    eq(v.followed.map((x) => x.key).sort(), [CANDS[2].key, CANDS[3].key, CANDS[5].key].sort(), "what happened to the advice: done and not for me — what is under way stays above, never twice");
    ok(!v.followed.some((x) => v.decide.some((d) => d.key === x.key) || v.wait.some((w) => w.key === x.key)), "no piece of advice shows in two sections");
    ok(!v.decide.some((x) => x.state === "no") && !v.wait.some((x) => x.state === "no"), "Not for me stays out of what needs a decision and what can wait");
    // An advice item ticked off again on Today is not done, whatever its mark said.
    const undone = weeklyView(base({ follow: mark(EMPTY_FOLLOW, CANDS[1].key, "done", NOW), candidates: CANDS }));
    eq([...undone.decide, ...undone.wait].find((x) => x.key === CANDS[1].key)?.state, "open", "a piece of the newest advice is done only while it is ticked on Today — one truth");
    // Keep the week; next week compares with it.
    const kept = weekToKeep(base({ follow: f.record, nums: paidNow, candidates: cands }), v, "u1");
    ok(kept.week === "2026-11-23" && kept.facts.every((x) => !x.id.startsWith("k.") && !x.id.startsWith("f.")) && kept.states[CANDS[3].key] === "done" && kept.measures.late === 0, "a kept week: its own facts, every piece of advice's state, and the records' figures");
    const rec = keepWeek(EMPTY_WEEKLY, kept);
    eq(keepWeek(rec, { ...kept, at: "2026-11-28T00:00:00.000Z" }).weeks.length, 1, "kept again the same week, it replaces itself");
    ok(cleanWeekly(JSON.parse(JSON.stringify(rec))).weeks[0].facts.length === kept.facts.length && cleanWeekly({ weeks: [{ week: "nope", at: NOW, facts: [] }] }).weeks.length === 0, "read back strictly");
    let many = EMPTY_WEEKLY;
    for (let i = 0; i < 15; i++) many = keepWeek(many, { ...kept, week: `2026-0${1 + Math.floor(i / 4)}-0${1 + (i % 4)}` });
    ok(many.weeks.length === WEEKS_MAX, "twelve weeks at most");
    const thisWeek = weeklyView(base({ weekly: rec, follow: f.record, nums: paidNow, candidates: cands }));
    ok(thisWeek.keptAt === NOW, "this week kept: the page says so");
    const next = weeklyView(base({ now: "2026-12-02T15:00:00.000Z", weekly: rec, follow: f.record, nums: paidNow, candidates: cands, facts: [F("n.owed", "$5,000 owed; none late"), F("t.crews", "3", "told")] }));
    eq([next.week, next.since, next.keptAt], ["2026-11-30", { kind: "week", label: "Week of Nov 23" }, null], "next week: measured from the week kept");
    eq(next.changed.map((c) => c.name), ["n.owed", "t.crews"], "what changed since that week");
    eq(next.followed.length, 0, "marks made before the kept week are not news this week — nor an old tick on Today");
    eq(goalsOf("nonsense" as never, null, null, []).focus, null, "a goal it does not know is no goal");
  }

  console.log("the server side and the page");
  {
    const w = code("src/lib/advisor/weekly.ts");
    ok(!/from "@\/lib\/db"|getOpenAI|server-only|fetch\(|sendEmail|sendSMS/.test(w), "the rules are pure: no database, no model, nothing sent");
    const server = code("src/lib/advisor/server.ts");
    ok(/export async function loadWeekly\(org: string\)/.test(server) && /weekly = weeklyView\(weeklyInputOf\(/.test(server) && /readFollow\(org\), readWeekly\(org\)/.test(server), "the page's review is worked out with everything else it reads, from the company's own rows");
    ok(/report\?\.report\.priorities\.forEach/.test(server) && /kept\?\.snapshot\.advice\.forEach/.test(server), "it follows the newest advice and the newest report — nothing new is advised");
    const action = code("src/actions/advisor.ts");
    for (const fn of ["markAdvisorFollow", "firstAdvisorFollow", "keepAdvisorWeek", "readAdvisorWeekly"]) {
      const body = action.slice(action.indexOf(`export async function ${fn}(`));
      const one = body.slice(0, body.indexOf("\nexport ", 10) > 0 ? body.indexOf("\nexport ", 10) : undefined);
      ok(/const g = await gate\(\);\s*if \(!g\.ok\) return g;/.test(one) && !/db\.|getOpenAI|adviseFrom|reportFrom|decideFrom/.test(one), `${fn}: the lock first; no direct database write and no AI`);
    }
    const markFn = action.slice(action.indexOf("export async function markAdvisorFollow("), action.indexOf("export async function firstAdvisorFollow("));
    ok(/loaded\.input\.candidates\.find\(\(c\) => c\.key === key\)/.test(markFn) && /That is not in your newest advice or report any more/.test(markFn), "a mark only on a piece of the company's own newest advice or report");
    ok(/state === "done", g\.userId, now\)/.test(markFn) && /writeProgress\(g\.org, ticked\)/.test(markFn), "a mark on the newest advice ticks or unticks it on Today too — they never disagree");
    ok(/writeWeekly\(g\.org, keepWeek\(await readWeekly\(g\.org\), weekToKeep\(/.test(action), "Done with this week keeps the week in the company's own row");
    const ui = code("src/components/v3/advisor/advisor-weekly.tsx");
    ok(/data-week-decide/.test(ui) && /data-week-money/.test(ui) && /data-week-changed/.test(ui) && /data-week-goals/.test(ui) && /data-week-followed/.test(ui) && /data-week-wait/.test(ui) && /data-week-learned/.test(ui), "the page has the six sections and what it learned");
    ok(/Doing/.test(ui) && /Put off…/.test(ui) && /Not for me/.test(ui) && /Do this first/.test(ui) && /Done with this week/.test(ui) && /Verified in JobFlex: /.test(ui), "the marks, the owner's order, and keeping the week");
    ok(/<AdvisorWeekly ratings=\{view\.ratings\} initial=\{view\.weekly\} done=\{done\} hidden=\{tab !== "today"\} onDone=\{setDone\} \/>/.test(code("src/components/v3/advisor/advisor-page.tsx")), "on Today, sharing the ticks with the Today list");
    ok(/no AI/.test(WEEKLY_INTRO) && /Nothing is sent to you/.test(WEEKLY_INTRO) && STATE_WORD.done === "You said done", "the page says: no AI, nothing sent, and a mark is the owner's word");
    ok(ADVISOR_STAGE.now >= 17 && ADVISOR_TODAY.some((l) => /a weekly review/.test(l) && /Done with this week/.test(l)) && ADVISOR_NOT_YET.some((l) => /no weekly email/.test(l)) && !ADVISOR_NOT_YET.some((l) => /A weekly review comes in Phase 2/.test(l)), "stage 17; what works today and what is not there yet say so");
  }

  console.log(failed.length ? `advisor-weekly: ${failed.length} of ${n} FAILED` : `advisor-weekly: ${n} checks ok`);
  process.exit(failed.length ? 1 : 0);
}

main();
