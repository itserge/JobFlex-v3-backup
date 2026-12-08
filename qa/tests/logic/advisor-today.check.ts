// The Business Advisor, stage 11 (owner's prompt, 2026-11-23: Phase 1 item 8 "Advisor Today: one screen with primary
// goal, up to three priorities, a large Talk to Advisor action, and next follow-up. Preserve user context and plan
// history"; item 9 "basic progress check-in: mark steps done, correct assumptions, ask 'What changed?' No aggressive
// notifications by default"; RETURN-01 "returning owner sees goal, next action and progress; no repeated onboarding";
// UX-15; scenario H). lib/advisor/today is pure: the ticks belong to the advice they were made on, an older plan is
// kept, what changed is code's comparison, and the next thing is picked in a fixed order.
//
// Run: NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-today.check.ts

import fs from "node:fs";
import path from "node:path";
import { EMPTY_PROGRESS, cleanProgress, doneFor, nextUp, pastPlans, tick, whatChanged, type Progress } from "../../../src/lib/advisor/today";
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

const A = "2026-11-23T20:00:00.000Z";
const B = "2026-11-30T20:00:00.000Z";
const T1 = new Date("2026-11-24T10:00:00.000Z");
const T2 = new Date("2026-12-01T10:00:00.000Z");

function main() {
  // ── ticks belong to the advice they were made on ─────────────────────────────
  {
    let p: Progress | null = tick(EMPTY_PROGRESS, A, 3, 1, true, "u1", T1);
    ok(p !== null && p.madeAt === A && p.of === 3 && doneFor(p, A).join() === "1", "a tick on priority 1 of the advice made at A");
    p = tick(p!, A, 3, 3, true, "u1", T1)!;
    eq(doneFor(p, A), [1, 3], "a second tick: 1 and 3 done");
    const again = tick(p, A, 3, 1, true, "u2", T2)!;
    ok(again.done["1"].at === T1.toISOString() && again.done["1"].by === "u1", "ticking it again keeps when and who ticked it first");
    p = tick(p, A, 3, 1, false, "u1", T2)!;
    eq(doneFor(p, A), [3], "Undo takes the tick away");
    for (const bad of [0, 4, -1, 1.5, Number.NaN]) ok(tick(p, A, 3, bad, true, "u1", T1) === null, `priority ${bad} is not one of the three: refused`);
    ok(tick(p, A, 10, 1, true, "u1", T1) === null, "an advice of more than nine priorities is not something the Advisor makes: refused");
    eq(doneFor(p, B), [], "the ticks do not show on another advice");

    // A new advice: a clean list, the old one kept.
    const fresh = tick(p, B, 2, 2, true, "u1", T2)!;
    ok(fresh.madeAt === B && doneFor(fresh, B).join() === "2" && fresh.history.length === 1 && fresh.history[0].madeAt === A && fresh.history[0].done === 1 && fresh.history[0].of === 3, "ticking on a newer advice starts a clean list and keeps the old plan: 1 of 3 done");
    eq(pastPlans(p, B), [{ madeAt: A, done: 1, of: 3, closedAt: B }], "before any tick on the newer advice, the old plan already shows as an earlier plan");
    eq(pastPlans(fresh, B).length, 1, "…and once moved, it is shown once, not twice");
    eq(pastPlans(tick(EMPTY_PROGRESS, A, 3, 1, false, "u1", T1)!, B), [], "an old advice with nothing ticked is not an earlier plan");
    let many = EMPTY_PROGRESS;
    for (let i = 0; i < 25; i++) many = tick(many, new Date(Date.UTC(2026, 0, 1 + i)).toISOString(), 3, 1, true, "u1", T1)!;
    ok(many.history.length === 20, "the history keeps the newest twenty plans");
  }

  // ── a stored row that does not read is empty, never guessed ──────────────────
  {
    for (const raw of [null, "x", 7, [], { v: 2 }]) eq(cleanProgress(raw), EMPTY_PROGRESS, `unreadable row ${JSON.stringify(raw)}: empty`);
    const c = cleanProgress({ v: 1, madeAt: A, of: 3, done: { "1": { at: A, by: "u1" }, "12": { at: A, by: "u1" }, x: {}, "2": { at: "not a date", by: "u1" } }, history: [{ madeAt: A, done: 1, of: 3, closedAt: B }, { madeAt: "bad" }] });
    ok(Object.keys(c.done).join() === "1" && c.history.length === 1 && c.madeAt === A && c.of === 3, "only well-formed ticks and plans are kept");
  }

  // ── what changed is code's comparison ────────────────────────────────────────
  {
    const f = (id: string, label: SnapFact["label"], name: string, text: string): SnapFact => ({ id, label, name, text });
    const before: SnapFact[] = [
      f("t.focus", "told", "What you want help with first", "Scale my business"),
      f("t.crews", "told", "Crews", "2"),
      f("u.cash", "unknown", "How long your cash would last with no money coming in", "Not known yet."),
      f("u.backlog", "unknown", "How far ahead your crews are booked", "Not known yet."),
      f("n.collected", "recorded", "Collected (last 90 days)", "$40,000 — 6 payments"),
      f("u.sold", "unknown", "Sold", "No proposal has been accepted in JobFlex."),
      f("r.clients", "recorded", "Clients", "4"),
      f("c.salesPerJob", "calculated", "Sales per job", "About $8K a job"),
      f("u.profit", "unknown", "What you keep (profit)", "Not known."),
    ];
    const now: SnapFact[] = [
      f("t.focus", "told", "What you want help with first", "Scale my business"),
      f("t.crews", "told", "Crews", "3"),
      f("t.q.cash", "told", "If no money came in, how long could you cover payroll and bills?", "About a month"),
      f("u.backlog", "unknown", "How far ahead your crews are booked", "Not known yet."),
      f("n.collected", "recorded", "Collected (last 90 days)", "$52,000 — 8 payments"),
      f("n.sold", "recorded", "Sold (last 90 days)", "$30,000 — 2 proposals"),
      f("r.clients", "recorded", "Clients", "4"),
      f("c.salesPerJob", "calculated", "Sales per job", "About $9K a job"),
      f("u.profit", "unknown", "What you keep (profit)", "Not known."),
      f("u.overWhere", "unknown", "Where the extra cost comes from", "Not known yet."),
    ];
    const ch = whatChanged(before, now);
    eq(ch.map((c) => [c.name, c.was, c.now]), [
      ["Crews", "2", "3"],
      ["How long your cash would last with no money coming in", "Not known", "About a month"],
      ["Collected (last 90 days)", "$40,000 — 6 payments", "$52,000 — 8 payments"],
      ["Sold (last 90 days)", "Not known", "$30,000 — 2 proposals"],
    ], "a corrected figure, a question answered, a JobFlex total that moved, a number that became known");
    ok(!ch.some((c) => /Clients|focus|Sales per job|profit|booked|extra cost/i.test(c.name)), "not a change: the same text, still not known, a new question never asked, the never-known profit, and code's own arithmetic on the others");
    eq(whatChanged(before, before), [], "nothing different: nothing listed");
    eq(whatChanged([f("t.crews", "told", "Crews", "2")], []).map((c) => c.now), ["No longer there"], "a fact that is gone is said to be gone");
    eq(whatChanged(before, now, 2).length, 2, "at most the number asked for");
  }

  // ── the one next thing, in a fixed order ─────────────────────────────────────
  {
    eq(nextUp({ ready: false, advice: [], done: [], question: false }), { kind: "tell", n: null }, "nothing told: tell me about your business");
    eq(nextUp({ ready: true, advice: [], done: [], question: false }), { kind: "advice", n: null }, "enough told, no advice: get the first advice");
    eq(nextUp({ ready: true, advice: [1, 2, 3], done: [], question: true }), { kind: "answer", n: null }, "an open question: answer it first");
    eq(nextUp({ ready: true, advice: [1, 2, 3], done: [1], question: false }), { kind: "priority", n: 2 }, "the first priority not done");
    eq(nextUp({ ready: true, advice: [1, 2, 3], done: [1, 2, 3], question: false }), { kind: "update", n: null }, "all done: update the advice");
  }

  // ── the server, the action and the page ──────────────────────────────────────
  {
    const server = code("src/lib/advisor/server.ts");
    ok(/const progressKey = \(org: string\) => `advisor:progress:\$\{org\}`;/.test(server), "one row per company: advisor:progress:<org>");
    ok(/const facts90 = snapshotFacts\(focus, raw, nums90, all\);/.test(server) && /const changes: Change\[\] \| null = kept \? whatChanged\(kept\.facts, facts90\) : null;/.test(server) && /windowDays === DEFAULT_WINDOW \? nums : await readNumbers\(org, DEFAULT_WINDOW, now\)/.test(server), "what changed: the advice's own facts against the same 90 days today");
    ok(/readProgress\(org\)\.catch\(\(\) => EMPTY_PROGRESS\)/.test(server), "an unreadable progress row never stops the page");
    const action = code("src/actions/advisor.ts");
    const body = action.split("export async function markAdvisorDone")[1]?.split("\nexport ")[0] ?? "";
    ok(/^\(n: number, done: boolean\): Promise<TickResult> \{\s*const g = await gate\(\);\s*if \(!g\.ok\) return g;/.test(body), "markAdvisorDone asks the lock first");
    ok(/const kept = await latestSnapshot\(g\.org\);/.test(body) && /tick\(await readProgress\(g\.org\), kept\.madeAt, kept\.snapshot\.advice\.length, n, done === true, g\.userId, now\)/.test(body) && /await writeProgress\(g\.org, next\);/.test(body) && /await writeFollow\(g\.org, mark\.record\)/.test(body) && !/db\./.test(body), "…ticks only a priority of the company's own newest advice, and writes only the Advisor's own rows (stage 17: the first tick keeps the records' figures for the weekly review)");
    ok(!/getOpenAI|adviseFrom|decideFrom|addSpend|sendSms|sendEmail|db\.(job|proposal|invoice|client|lead)\./.test(body), "…asks no AI, spends nothing, sends nothing and changes no JobFlex record");
    const page = code("src/components/v3/advisor/advisor-page.tsx");
    ok(/const returning = Boolean\(initial\.snapshot \|\| initial\.told\.length \|\| initial\.answers\.length \|\| initial\.decision\);\s*const \[tab, setTab\] = useState<Tab>\(openOn \?\? \(returning \? "today" : "talk"\)\);/.test(page), "RETURN-01: a returning owner lands on Today; a new one on Talk — no setup again");
    ok(/data-advisor-tab=\{t\.id\}/.test(page) && /\{ id: "today", label: "Today" \},\s*\{ id: "talk", label: "Talk" \},\s*\{ id: "business", label: "My business" \},\s*\{ id: "plan", label: "My plan" \}/.test(page), "the four tabs of the approved preview");
    for (const [sel, t] of [["data-today-screen", "today"], ["data-advisor-business", "business"], ["data-advisor-advice", "plan"], ["data-advisor-numbers", "business"], ["data-advisor-tell", "talk"]] as const) ok(new RegExp(`${sel}[^>]*hidden=\\{tab !== "${t}"\\}`).test(page), `${sel} sits under ${t}`);
    ok(/<div className=\{s\.tabPart\} hidden=\{tab !== "talk"\}>\s*<AdvisorAsk/.test(page), "Ask me a question sits under Talk");
    ok(/\.root\[data-nest\] \[hidden\] \{ display: none !important; \}/.test(read("src/components/v3/advisor/advisor.module.css")), "a hidden part stays hidden whatever its own display rule");
    ok(/Your focus: <b>\{goalName\(focus\.primary\)\}<\/b>/.test(page) && /data-today-count="priorities"/.test(page) && /data-today-count="done"/.test(page) && /Not a score for your company\./.test(page), "Today: the focus, counts of priorities, done and details known — not a score");
    ok(/data-today-next=\{next\.kind\}/.test(page) && /nextUp\(\{ ready: adviceReady, advice: advice\.map\(\(a\) => a\.n\), done, question: Boolean\(snapshot\?\.question\) \}\)/.test(page), "the one next thing, picked by code");
    ok(/onClick=\{\(\) => mark\(a\.n, !isDone\)\} data-today-done=\{a\.n\}/.test(page) && /\{isDone \? "Undo" : "Mark done"\}/.test(page), "each priority: Mark done, and Undo");
    ok(/data-today-talk/.test(page) && /Talk to Advisor/.test(page) && /data-today-correct/.test(page) && /Correct it/.test(page), "a large Talk to Advisor button, and a way to correct what it has wrong");
    ok(/data-today-changed=\{view\.today\.changes\.length\}/.test(page) && /Compared by plain code/.test(page) && /Nothing I can see has changed since then\./.test(page), "what changed since the advice, said to be plain code");
    ok(/No reminders or messages are sent\./.test(page), "no notifications: it says so");
    ok(/data-plan-progress/.test(page) && /data-plan-history/.test(page) && /Earlier plans/.test(page), "My plan: progress, and the earlier plans kept");
    ok(/setDone\(\[\]\);/.test(page.split("const makeAdvice")[1]?.split("const answerQuestion")[0] ?? ""), "a new advice starts a clean list on the page too");
  }

  ok(ADVISOR_STAGE.now >= 11 && ADVISOR_STAGE.of === 25, "stage 11 or later, of 25");
  ok(ADVISOR_TODAY.some((l) => /land on Today/.test(l) && /no setup again/.test(l)) && ADVISOR_TODAY.some((l) => /mark a priority done/.test(l) && /what changed/.test(l)), "what works today says: Today, the ticks, and what changed");
  ok(ADVISOR_NOT_YET.some((l) => /sends no reminders/.test(l)), "what is not there yet: reminders");

  console.log(failed.length ? `advisor-today: ${failed.length} of ${n} FAILED` : `advisor-today: ${n} checks ok`);
  if (failed.length) process.exit(1);
}

main();
