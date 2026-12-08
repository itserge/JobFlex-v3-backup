// The Business Advisor, stage 10 part 2 (owner's prompt, 2026-11-23: Phase 1 item 7 "basic scaling readiness";
// §63.5 point 9 "ready now, conditionally ready, or not yet ready"; §63.8 "not all owners should scale"; GROW-01
// "a growth request reviews current sales, team, capacity and cash readiness before recommending more advertising or
// hiring"). lib/advisor/readiness is pure: the verdict is code's, from the owner's own tapped answers — never a model's
// and never a score — and a growth question hands it to the model as a fact it may not answer "yes" against.
//
// Run: NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-readiness.check.ts

import fs from "node:fs";
import path from "node:path";
import { AREA_IDS, AREAS, READINESS_ID, VERDICT_HEAD, answersOf, paceLine, paceOf, readiness, readinessFact, verdictIn, type Answers } from "../../../src/lib/advisor/readiness";
import { CASES, GROWTH_CASES, checkDecision, decisionSchema, decisionSystem, factsForCase, routeCase, stillMissing, type RawDecision } from "../../../src/lib/advisor/decision";
import { PROBLEM_WORD, assemble, numbersOf, type AssembleInput, type ToldFact } from "../../../src/lib/advisor/snapshot";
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

// Every part answered "fine".
const FINE: Answers = { cash: "2 to 3 months", terms: "A deposit, progress payments, then a final payment", jobCost: "Yes, I track it job by job", overBudget: "Rarely", backlog: "1 to 3 weeks", leads: "About right", reply: "The same day", ownerTime: "Selling and estimates" };
const states = (a: Answers) => Object.fromEntries(readiness(a).areas.map((x) => [x.id, x.state]));

function main() {
  // ── the verdict is code's ────────────────────────────────────────────────────
  {
    eq([...AREA_IDS], ["cash", "money", "delivery", "sales", "owner"], "five parts, in the order a gap is fixed: cash, money on each job, crews, leads, the owner's time");
    ok(AREA_IDS.every((id) => AREAS[id].topics.length >= 1 && AREAS[id].breaks.length > 20 && AREAS[id].fix.length > 20), "each part says what would break first and what to fix");

    let r = readiness({});
    ok(r.verdict === "cannotTell" && r.head === "I can't tell yet." && r.areas.every((x) => x.state === "unknown") && r.binding === null && r.fixFirst === null, "nothing answered: it cannot tell, and says nothing is fixed first");
    eq(r.missing, ["cash", "terms", "jobCost", "overBudget", "backlog", "leads", "reply", "ownerTime"], "…and what it needs, in the order it would ask: cash first");

    r = readiness(FINE);
    ok(r.verdict === "ready" && r.head === VERDICT_HEAD.ready && r.missing.length === 0 && r.binding === null && /in steps/i.test(r.head + r.line), "everything fine: ready — in steps you can check");

    r = readiness({ ...FINE, cash: "Less than 2 weeks" });
    ok(r.verdict === "notYet" && r.binding === "cash" && /before customers pay/.test(r.breaksFirst ?? "") && r.fixFirst?.where?.href === "/dashboard/financials", "cash for less than 2 weeks: not yet — cash first, with what breaks and where to fix it");
    eq(readiness({ ...FINE, cash: "About a month" }).verdict, "notYet", "a month of cash is not enough to grow on either");
    ok(/pay for every new job first/.test(readiness({ ...FINE, cash: "About a month", terms: "Everything at the end" }).areas[0].why), "paid only at the end: said with the cash");

    for (const [k, v] of [["jobCost", "No, I find out at the end"], ["overBudget", "Most jobs"], ["overBudget", "I don't know until the end"]] as const) {
      const x = readiness({ ...FINE, [k]: v });
      ok(x.verdict === "notYet" && x.binding === "money" && /twice the loss/.test(x.breaksFirst ?? ""), `${k} "${v}": not yet — the money on each job first`);
    }
    r = readiness({ ...FINE, cash: "Less than 2 weeks", overBudget: "Most jobs" });
    ok(r.verdict === "notYet" && r.binding === "cash", "cash and money both gaps: cash is fixed first");

    r = readiness({ ...FINE, backlog: "A month or more" });
    ok(r.verdict === "readyIf" && r.binding === "delivery" && /subcontracted crew/.test(r.fixFirst?.text ?? "") && /wait longer/.test(r.breaksFirst ?? ""), "crews booked a month out: ready once the crews have room — try a subcontracted crew first");
    r = readiness({ ...FINE, leads: "Not enough" });
    ok(r.verdict === "readyIf" && r.binding === "sales" && r.fixFirst?.where?.href === "/dashboard/leads", "not enough leads: ready once leads are fixed");
    eq(readiness({ ...FINE, reply: "The next day or later" }).binding, "sales", "leads that hear back the next day are a gap too: answer them before buying more");
    r = readiness({ ...FINE, ownerTime: "A bit of everything" });
    ok(r.verdict === "readyIf" && r.binding === "owner" && r.fixFirst?.where === null, "everything runs through the owner: ready once one daily job is handed over");
    r = readiness({ ...FINE, backlog: "A month or more", leads: "Not enough" });
    ok(r.binding === "delivery" && /Then leads and how fast you answer them/.test(r.line), "two gaps: the first is named, the next said after it");

    r = readiness({ ...FINE, ownerTime: undefined });
    ok(r.verdict === "cannotTell" && r.missing[0] === "ownerTime" && /One more answer/.test(r.line), "one part not known: it cannot tell yet, and asks that one");
    r = readiness({ ...FINE, backlog: "A month or more", ownerTime: undefined });
    ok(r.verdict === "cannotTell" && /crews and room for more work is a gap/.test(r.line), "a gap already found is said while it waits for the rest");
    r = readiness({ ...FINE, cash: "Less than 2 weeks", ownerTime: undefined, leads: undefined });
    ok(r.verdict === "notYet", "a cash gap says not yet even with other answers missing: more answers cannot make it ready");
    eq(states({ ...FINE, leads: "About right", reply: undefined }).sales, "ok", "enough leads is enough for the leads part; the reply time only adds a gap");
    const why = (a: Answers, id: string) => readiness(a).areas.find((x) => x.id === id)?.why;
    eq([why(FINE, "money"), why(FINE, "sales"), why({ ...FINE, jobCost: "Roughly, in my head", overBudget: "Some jobs", leads: "More than we can handle", reply: undefined }, "money"), why({ ...FINE, leads: "More than we can handle", reply: undefined }, "sales")], ["You track what each job costs, and jobs rarely cost more than you priced them.", "You have about enough leads, and a new lead hears back the same day.", "You know roughly what a job costs, and only some jobs cost more than you priced them.", "You have more leads than you can handle."], "each part's reason reads as a sentence made from the owner's answer");
    eq(states({ ...FINE, cash: "I'm not sure" }).cash, "unknown", "“I'm not sure” is not known — never a yes");
    eq(states({ ...FINE, cash: "Plenty" }).cash, "unknown", "an answer that is not one of the choices counts for nothing");

    const words = JSON.stringify(readiness({ ...FINE, cash: "Less than 2 weeks" }));
    ok(!/\bscore\b|\b\d+\s?(?:\/|out of)\s?(?:5|10|100)\b|\bgrade\b/i.test(words), "no score, grade or rating anywhere in it");
  }

  // ── "at today's pace": arithmetic on the owner's two figures, never a plan ──
  {
    const told: ToldFact[] = [
      { key: "crews", text: "2", value: { kind: "count", n: 2 } },
      { key: "jobsPerMonth", text: "About 10", value: { kind: "count", n: 10 } },
      { key: "q.cash", text: "Less than 2 weeks", value: null },
    ];
    const pace = paceOf(told);
    eq(pace, { jobs: { min: 10, max: 10 }, crews: { min: 2, max: 2 } }, "the two figures come from what the owner confirmed");
    const line = paceLine(pace) ?? "";
    ok(/about 5 jobs a month for each crew/.test(line) && /about 20 jobs a month/.test(line) && /about 4 crews' worth of work/.test(line) && /your own, subcontracted, or the same crews working faster/.test(line) && /it is not a plan/.test(line), "2 crews, 10 jobs: about 5 a crew; twice the work is about 20 jobs, about 4 crews' worth — own, subcontracted or faster");
    const ranged = paceLine({ jobs: { min: 8, max: 12 }, crews: { min: 2, max: 3 } }) ?? "";
    ok(/about 2\.7–6 jobs a month for each crew/.test(ranged) && /about 16–24 jobs/.test(ranged) && /about 4–6 crews' worth/.test(ranged), "rough figures stay ranges: 8–12 jobs and 2–3 crews");
    ok(paceOf([told[0]]) === null && paceLine(null) === null && paceLine({ jobs: { min: 10, max: 10 }, crews: { min: 0, max: 0 } }) === null, "without both figures, or with no crews, there is no pace line");
    eq(answersOf(told), { cash: "Less than 2 weeks" }, "the tapped answers are read from what was confirmed");
  }

  // ── handed to the AI as a fact — words only ──────────────────────────────────
  {
    const r = readiness({ ...FINE, cash: "Less than 2 weeks" });
    const f = readinessFact(r);
    ok(f.id === READINESS_ID && f.label === "calculated" && f.text.startsWith("Not yet.") && /Fix first: cash/.test(f.text) && /Cash: a gap/.test(f.text) && /not yours to change/.test(f.note ?? ""), "the fact: calculated, the verdict first, what to fix first, each part, and that it is not the model's to change");
    eq(numbersOf([f]).all, [], "no figure in it, so nothing in it can be quoted as a number");
    eq(verdictIn([f]), "notYet", "the verdict is read back from the fact code wrote");
    eq(verdictIn([readinessFact(readiness({}))]), "cannotTell", "…for each verdict");
    eq(verdictIn([]), null, "no fact, no verdict");
  }

  // ── the growth question, and the two growth moves, get the verdict ───────────
  const INPUT: AssembleInput = {
    goal: "scale", goalName: "Scale my business", also: [], told: [{ key: "crews", text: "2", value: { kind: "count", n: 2 } }, { key: "q.cash", text: "Less than 2 weeks", value: null }],
    known: [], metrics: [], windowLabel: "Last 90 days", aging: { known: false, total: "$0", n: 0, late: null, note: "No invoice has been made in JobFlex." },
  };
  const FACTS = assemble(INPUT);
  {
    const route = (q: string) => routeCase(q, "scale").id;
    for (const q of ["Am I ready to grow the business?", "Can we handle more work?", "I want to double the business this year", "Is it time to expand?", "How do I go from $100k to $300k a month?", "Should we take on more jobs?"]) eq(route(q), "grow", `ready to grow: ${JSON.stringify(q)}`);
    eq(route("Should I hire a third crew to double the business?"), "thirdCrew", "a hire to grow is still the crew question");
    eq(route("I want to double my advertising"), "doubleAds", "doubling the advertising is still the advertising question");
    eq(route("I want to double the business but we have no cash"), "noCash", "no cash comes before growing");
    eq(stillMissing(CASES.grow, FACTS), ["backlog", "leads", "jobCost", "ownerTime"], "what it still needs: what the owner has not answered of the five");
    eq([...GROWTH_CASES], ["grow", "thirdCrew", "doubleAds"], "three questions are about growing");
    for (const id of GROWTH_CASES) ok(factsForCase(CASES[id], FACTS, INPUT.told).some((f) => f.id === READINESS_ID), `${id}: handed code's verdict`);
    for (const id of ["noCash", "overBudget", "realProfit"] as const) ok(!factsForCase(CASES[id], FACTS, INPUT.told).some((f) => f.id === READINESS_ID), `${id}: not a growth question, no verdict added`);
    ok(factsForCase(CASES.grow, FACTS, INPUT.told).find((f) => f.id === READINESS_ID)?.text.startsWith("Not yet.") === true, "with less than 2 weeks of cash the verdict handed over is not yet");
    const sys = decisionSystem(CASES.grow);
    ok(/The verdict is NOT yours to make/.test(sys) && /\[c\.readiness\]/.test(sys) && /Never answer yes where it says/.test(sys) && /Never put a number on how many crews/.test(sys) && /sometimes the right answer is to steady the business first/.test(sys), "the model is told the verdict is code's, never to say yes against it, and never to size crews, cash or leads");
    ok(/If the verdict cannot tell yet, the first step is to answer the questions it still needs — they are on the Ready to grow card, one tap each/.test(sys) && /never a vague \\?"start tracking\\?"/.test(sys), "real-AI fix (2026-11-24): when it cannot tell yet, the first step is the card's missing questions, never a vague start tracking");
    ok(/Never answer yes where it says/.test(decisionSystem(CASES.thirdCrew)) && /Never answer yes where it says/.test(decisionSystem(CASES.doubleAds)) && !/Never answer yes where it says/.test(decisionSystem(CASES.noCash)), "the crew and advertising questions are told it too; the others are not");
  }

  // ── an answer that says yes against "not yet" is not shown ───────────────────
  {
    const facts = factsForCase(CASES.grow, FACTS, INPUT.told);
    const raw = (over: Record<string, unknown> = {}): RawDecision =>
      decisionSchema.parse({
        answer: "Not yet. Your cash would last less than 2 weeks, and growing spends cash before customers pay.",
        matters: ["c.readiness", "t.q.cash", "u.backlog"],
        causes: ["Customers pay at the end of the job", "Materials are bought before any job pays"],
        options: [
          { name: "Fix how new jobs are paid", what: "Ask for a deposit and a payment as each stage finishes on every new job.", risk: "A few customers may push back.", undo: true, bestWhen: "Most of the price comes at the end today." },
          { name: "Take a few overflow jobs with a subcontractor", what: "Try the extra work on 3 jobs before hiring anyone.", risk: "Their work may not match yours.", undo: true, bestWhen: "The crews are full but cash is short." },
        ],
        first: { title: "Change how new jobs are paid this week", why: "Your cash would last less than 2 weeks, so growing now would run the account dry.", thisWeek: ["Add a deposit to your proposal", "Ask for a payment when each stage finishes"] },
        rules: ["If cash would then last a month or more, look at taking on more work.", "If it still lasts less than 2 weeks, keep the work you have and fix collections first."],
        wouldChange: "Knowing that your cash would last 2 to 3 months.",
        ...over,
      });
    let c = checkDecision(raw(), facts, "scale", CASES.grow);
    ok(c.decision !== null && c.critical === 0, `a "not yet" that follows the verdict is kept (${JSON.stringify(c.dropped)})`);
    for (const a of ["Yes — you are ready to grow, go for it.", "Absolutely, now is the time to double.", "You're ready: add a crew."]) {
      c = checkDecision(raw({ answer: a }), facts, "scale", CASES.grow);
      ok(c.decision === null && c.dropped[0]?.why === "against_verdict" && c.critical === 0, `"${a}" against "not yet": not shown (and not counted as made up)`);
    }
    c = checkDecision(raw({ answer: "Yes. Your cash and your jobs look ready; fix the follow-up on leads first." }), factsForCase(CASES.grow, assemble({ ...INPUT, told: [] }), []).map((f) => (f.id === READINESS_ID ? readinessFact(readiness(FINE)) : f)), "scale", CASES.grow);
    ok(c.decision !== null, "a yes where code says ready is fine");
    c = checkDecision(raw({ answer: "Yes, hire the third crew." }), factsForCase(CASES.thirdCrew, FACTS, INPUT.told), "scale", CASES.thirdCrew);
    ok(c.decision === null && c.dropped[0]?.why === "against_verdict", "the crew question: a yes against 'not yet' is not shown either");
    ok(PROBLEM_WORD.against_verdict.length > 20, "the second try is told why in words");

    // The first step is never the move itself.
    for (const t of ["Hire a crew lead", "Add a third crew", "Double your Google ads budget", "Borrow to cover the gap", "Buy a second truck", "Take on more jobs"]) {
      c = checkDecision(raw({ first: { title: t, why: "Your cash would last less than 2 weeks, so growing now would run the account dry.", thisWeek: ["One", "Two things to do"] } }), facts, "scale", CASES.grow);
      eq(c.dropped[0]?.why, "jumps_ahead", `ready to grow — not first: ${JSON.stringify(t)}`);
    }
    for (const t of ["Add a deposit to every new proposal", "Add up what the last 5 jobs cost against their price", "Change how new jobs are paid this week"]) {
      c = checkDecision(raw({ first: { title: t, why: "Your cash would last less than 2 weeks, so growing now would run the account dry.", thisWeek: ["Write it into the proposal", "Tell the next customer"] } }), facts, "scale", CASES.grow);
      ok(c.decision !== null, `ready to grow — a fine first step: ${JSON.stringify(t)} (${JSON.stringify(c.dropped)})`);
    }
    {
      // Real-AI fix (2026-11-24): with every part in order, "take on a few more jobs and track it" is the small step
      // that can be checked — it was thrown out twice as a hire, and a ready company got no answer at all.
      const readyFacts = factsForCase(CASES.grow, assemble({ ...INPUT, told: [] }), []).map((f) => (f.id === READINESS_ID ? readinessFact(readiness(FINE)) : f));
      const first = (t: string, f = readyFacts) => checkDecision(raw({ answer: "Yes, in steps you can check.", first: { title: t, why: "Every part looks ready from your answers, so the next step is a small one you can check.", thisWeek: ["Pick the jobs", "Check cash after a month"] } }), f, "scale", CASES.grow);
      for (const t of ["Take on a few more jobs or leads than usual for the next month and track how it goes", "Take on a subcontracted crew for the overflow jobs for one month", "Add up what the last 5 jobs cost against their price"]) ok(first(t).decision !== null, `ready, every part in order — a fine first step: ${JSON.stringify(t)} (${JSON.stringify(first(t).dropped)})`);
      for (const t of ["Take on a second crew", "Bring on two more installers", "Hire a crew lead", "Take on a loan for a truck", "Add a third crew"]) eq(first(t).dropped[0]?.why, "jumps_ahead", `ready, every part in order — people or debt is still not the first step: ${JSON.stringify(t)}`);
      eq(checkDecision(raw({ first: { title: "Take on a few more jobs than usual for the next month and track how it goes", why: "Your cash would last less than 2 weeks, so growing now would run the account dry.", thisWeek: ["Pick the jobs", "Check cash after a month"] } }), facts, "scale", CASES.grow).dropped[0]?.why, "jumps_ahead", "…and while the verdict is not yet, more work is still the leap");
    }

    // Hiring outright and debt are never "can be undone", in any case.
    c = checkDecision(raw({ options: [raw().options[0], { name: "Hire two more installers", what: "Take two installers on the payroll.", risk: "Wages are owed every week.", undo: true, bestWhen: "The work has held for months." }, { name: "Take out a loan for a truck", what: "Borrow for a third truck.", risk: "It is owed whatever happens.", undo: true, bestWhen: "The truck pays for itself." }] }), facts, "scale", CASES.grow);
    eq(c.decision?.options.map((o) => o.undo), [true, false, false], "'hire two more installers' and 'a loan' are hard to undo, whatever the model said");
    c = checkDecision(raw({ options: [raw().options[0], { name: "Hire a temporary crew for the summer", what: "Take a crew on for 3 months only.", risk: "They may not stay.", undo: true, bestWhen: "The rush is seasonal." }] }), facts, "scale", CASES.grow);
    eq(c.decision?.options.map((o) => o.undo), [true, true], "a temporary crew keeps its 'can be undone'");
    const crewFirst = (t: string) => checkDecision(raw({ first: { title: t, why: "Your cash would last less than 2 weeks, so growing now would run the account dry.", thisWeek: ["Ask two subcontractors for a price", "Pick 3 overflow jobs"] } }), factsForCase(CASES.thirdCrew, FACTS, INPUT.told), "scale", CASES.thirdCrew);
    ok(crewFirst("Hire a subcontracted crew for 3 overflow jobs").decision !== null && crewFirst("Bring on a temporary team for the summer").decision !== null, "the crew question: a subcontracted or temporary crew as the first step is a trial, wherever the word sits");
    eq(crewFirst("Hire a third crew now").dropped[0]?.why, "jumps_ahead", "…and hiring a crew outright is still not first");
  }

  // ── the page and the server ──────────────────────────────────────────────────
  {
    const card = code("src/components/v3/advisor/advisor-ready.tsx");
    ok(/readiness\(given, pace\)/.test(card) && !/fetch\(|getOpenAI|askAdvisor|makeAdvisorSnapshot/.test(card), "the card runs the code verdict itself; it calls no AI");
    ok(/answerAdvisorQuestion\(topic, option\)/.test(card) && /topicOptions\(next\)/.test(card) && /data-ready-question=\{next\}/.test(card), "the next question is one tap, with the fixed choices and “I'm not sure”");
    ok(/not by AI/.test(card) && /gives no score/.test(card) && /not at your JobFlex records yet/.test(card), "it says it is plain code, gives no score, and reads only the answers");
    const page = code("src/components/v3/advisor/advisor-page.tsx");
    ok(/<AdvisorGrowth input=\{view\.growth\} history=\{view\.history\?\.record \?\? null\} answers=\{answers\} pace=\{view\.pace\} hidden=\{tab !== "growth"\}/.test(page) && /<AdvisorReady answers=\{answers\} pace=\{pace\} onAnswered=\{onAnswered\} \/>/.test(read("src/components/v3/advisor/advisor-growth.tsx")), "stage 15: on the Growth tab, for every owner, under the target — from the same answers the rest of the page holds");
    ok(/router\.refresh\(\)/.test(page), "after a Save the server's pace is read again");
    ok(/pace: paceOf\(all\)/.test(code("src/lib/advisor/server.ts")), "the server hands the page the owner's two figures");
    ok(/const facts = \[\.\.\.factsForCase\(def, snapshotFacts\(focus, raw, nums, told\), told\), \.\.\.\(pageFacts \?\? \[\]\)\];/.test(code("src/actions/advisor.ts")), "askAdvisor adds the verdict before the one shared path");
    const css = read("src/components/v3/advisor/advisor.module.css").split("stage 10: ready to grow?")[1] ?? "";
    ok(css.length > 200 && css.split("\n").filter((l) => l.startsWith(".")).every((l) => l.startsWith(".root[data-nest] ")), "every new style is inside the Advisor's own root");
  }

  // ── what the page says about itself ──────────────────────────────────────────
  ok(ADVISOR_STAGE.now >= 10 && ADVISOR_STAGE.of === 25, "stage 10 or later, of 25");
  ok(ADVISOR_TODAY.some((l) => /goes deep on six/.test(l) && /ready to grow/.test(l)) && ADVISOR_TODAY.some((l) => /“Ready to grow\?” card/.test(l) && /no score/.test(l)), "what works today says: six questions, and the Ready to grow? card with no score");
  ok(ADVISOR_NOT_YET.some((l) => /reads only your answers/.test(l) && /cannot say what extra work ties up in cash/.test(l)), "what is not there yet: JobFlex records, and the cash the extra work ties up");

  console.log(failed.length ? `advisor-readiness: ${failed.length} of ${n} FAILED` : `advisor-readiness: ${n} checks ok`);
  if (failed.length) process.exit(1);
}

main();
