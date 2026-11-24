// The Business Advisor, stage 13 part 2 (owner's prompt, 2026-11-23: the blocking acceptance tests — ADMIN-01..06,
// ENTRY-01..03, FLOAT-01..08, NEW-01, VOICE-01..03, EXIST-01, HEALTH-01, GROW-01, RETURN-01, SEC-01, REG-01, UX-01 —
// and point 9 "before requesting public launch, deliver a demo and QA report … include known limitations and open
// issues"; "only the founder decides when to release"). lib/advisor/round is pure; the row, the action and the page
// are read as text.
//
// Run: NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-round.check.ts

import fs from "node:fs";
import path from "node:path";
import { EMPTY_ROUND, KNOWN_LIMITS, QA_REPORT, ROUND_IDS, ROUND_TESTS, cleanRound, markTest, reportStatus, roundSummary, roundTest, statusOf } from "../../../src/lib/advisor/round";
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
const NOW = new Date("2026-11-24T12:00:00.000Z");

const PROMPT_IDS = [
  "ADMIN-01", "ADMIN-02", "ADMIN-03", "ADMIN-04", "ADMIN-05", "ADMIN-06",
  "ENTRY-01", "ENTRY-02", "ENTRY-03",
  "FLOAT-01", "FLOAT-02", "FLOAT-03", "FLOAT-04", "FLOAT-05", "FLOAT-06", "FLOAT-07", "FLOAT-08",
  "NEW-01", "VOICE-01", "VOICE-02", "VOICE-03", "EXIST-01", "HEALTH-01", "GROW-01", "RETURN-01", "SEC-01", "REG-01", "UX-01",
];

function main() {
  // ── every blocking test of the prompt is in the round ────────────────────────
  {
    const text = JSON.stringify(ROUND_TESTS);
    for (const id of PROMPT_IDS) ok(ROUND_IDS.includes(id) || new RegExp(`\\(${id} is the same`).test(text), `${id} is in the round (its own test, or said to be the same journey as one)`);
    eq(new Set(ROUND_IDS).size, ROUND_IDS.length, "each test once");
    ok(ROUND_IDS.includes("EVAL-30"), "the thirty-case bench run with the real AI is a test of its own");
    for (const t of ROUND_TESTS) {
      if (t.later) ok(t.steps.length === 0 && /^Due /.test(t.later), `${t.id}: not part of this round, and says when it is due`);
      else ok(t.steps.length >= 1 && t.expect.length > 10 && t.proved.length > 20, `${t.id}: steps to follow, what you should see, and what was already proved`);
    }
    eq(ROUND_TESTS.filter((t) => t.later).map((t) => t.id), ["ENTRY-01", "UX-01"], "two are due later: the price at release, and real contractors before rollout");
    for (const t of ROUND_TESTS.filter((x) => x.realAi && !x.later)) ok(/stand-in|stand\b|Not yet with the real|real run is yours|Not on|Not with a real|Not on your real|seeded/i.test(t.proved), `${t.id}: uses the real AI — and what was proved says it was a stand-in, never more`);
    ok(!/guarantee|will make|\d+% (more|better)|score of/i.test(text), "no promise or score anywhere in the round");
  }

  // ── the founder's verdicts ───────────────────────────────────────────────────
  {
    eq(statusOf(EMPTY_ROUND, "ADMIN-01"), "open", "nothing marked: not tried yet");
    eq(statusOf(EMPTY_ROUND, "UX-01"), "na", "a test due later: not for this round");
    let r = markTest(EMPTY_ROUND, "ADMIN-01", "pass", "  Both open.  ", "Founder", NOW)!;
    ok(r.results["ADMIN-01"].status === "pass" && r.results["ADMIN-01"].note === "Both open." && r.results["ADMIN-01"].by === "Founder" && r.results["ADMIN-01"].at === NOW.toISOString(), "a verdict keeps the note, who and when");
    ok(markTest(r, "UX-01", "pass", "", "Founder", NOW) === null && markTest(r, "UX-01", "na", "", "Founder", NOW) !== null, "a test due later cannot be passed in this round");
    ok(markTest(r, "NOPE-1", "pass", "", "Founder", NOW) === null && markTest(r, "ADMIN-02", "maybe" as never, "", "Founder", NOW) === null, "an unknown test or verdict is refused");
    eq(markTest(r, "ADMIN-02", "fail", "x".repeat(900), "Founder", NOW)!.results["ADMIN-02"].note.length, 600, "a note is cut to 600 characters");
    eq(cleanRound(JSON.parse(JSON.stringify(r))), r, "a kept round reads back as it was");
    eq(cleanRound({ v: 1, results: { "ADMIN-01": { status: "pass", at: "nope" }, "GONE-1": { status: "pass", at: NOW.toISOString() }, "ADMIN-02": { status: "weird", at: NOW.toISOString() } } }), EMPTY_ROUND, "only known tests with a real verdict and date are read back");
    eq(cleanRound(null), EMPTY_ROUND, "nothing stored: an empty round");

    let s = roundSummary(EMPTY_ROUND);
    const due = ROUND_TESTS.filter((t) => !t.later).length;
    ok(!s.ready && s.passed === 0 && s.open === due && s.why === `${due} of ${due} tests not tried yet.`, "nothing marked: not ready, and it says how many are left");
    for (const t of ROUND_TESTS.filter((x) => !x.later)) r = markTest(r, t.id, "pass", "", "Founder", NOW)!;
    s = roundSummary(r);
    ok(s.ready && s.passed === due && /All \d+ tests passed\. Phase 2 starts only on your word; a wider release is a separate decision\./.test(s.why), "all passed: ready — and it still says the release is a separate decision");
    s = roundSummary(markTest(r, "FLOAT-05", "fail", "covers the Save bar", "Founder", NOW)!);
    ok(!s.ready && s.failed === 1 && /1 test has failed: fix before Phase 2\./.test(s.why), "one failed test keeps it from ready, whatever else passed");
  }

  // ── the QA report: the prompt's point 9 ──────────────────────────────────────
  {
    eq(QA_REPORT.map((x) => x.id), ["admin", "denial", "billing", "notify", "onboarding", "entries", "shared", "provenance", "operator", "phone", "switch"], "the eleven things the prompt lists: admin access, denial, no billing, no notifications, onboarding, both entry points, one conversation, provenance, the Operator, a phone's edges, the switch");
    ok(QA_REPORT.every((x) => x.tests.length && x.tests.every((id) => roundTest(id))), "each is shown by tests that exist in the round");
    eq(reportStatus(EMPTY_ROUND, QA_REPORT[0]), "notYet", "not tried: not shown yet");
    const passAll = ROUND_TESTS.filter((t) => !t.later).reduce((r, t) => markTest(r, t.id, "pass", "", "F", NOW)!, EMPTY_ROUND);
    ok(QA_REPORT.every((x) => reportStatus(passAll, x) === "shown"), "every test passed: every item shown");
    eq(reportStatus(markTest(passAll, "ADMIN-04", "fail", "", "F", NOW)!, QA_REPORT[1]), "failed", "one of its tests failed: the item failed");
    ok(KNOWN_LIMITS.length >= 8 && /tried with the real AI yet/.test(KNOWN_LIMITS[0]) && KNOWN_LIMITS.some((l) => /figure from your own question/.test(l)) && KNOWN_LIMITS.some((l) => /real phone/.test(l)) && KNOWN_LIMITS.some((l) => /UX-01/.test(l)), "the known limits say plainly what is untried and what slips through");
  }

  // ── the row, the action, the pages ───────────────────────────────────────────
  {
    const srv = code("src/lib/advisor/roundServer.ts");
    ok(/^import "server-only";/.test(read("src/lib/advisor/roundServer.ts")) && /const KEY = "advisor:round";/.test(srv), "one row of its own: advisor:round");
    ok([...srv.matchAll(/db\.(\w+)\.(\w+)\(/g)].every((m) => m[1] === "syncState"), "it reads and writes nothing else");
    const act = code("src/actions/advisorRound.ts");
    ok(/^"use server";/.test(read("src/actions/advisorRound.ts")) && act.indexOf("await requirePlatformAdmin()") > 0 && act.indexOf("await requirePlatformAdmin()") < act.indexOf("readRound()"), "the action asks for a platform admin before anything else");
    eq([...act.matchAll(/export async function (\w+)\(/g)].map((m) => m[1]), ["markAdvisorRoundTest"], "one action: mark a test");
    ok(!/getOpenAI|adviseFrom|decideFrom|sendSms|sendEmail|stripe|db\./i.test(act), "it asks no AI, sends nothing, bills nothing and touches no company's records");
    const page = code("src/app/(admin)/admin/advisor/round/page.tsx");
    ok(page.indexOf("await requirePlatformAdmin();") > 0 && page.indexOf("await requirePlatformAdmin();") < page.indexOf("readRound()"), "the page guards itself before it reads anything");
    ok(/summarize\(runs\)/.test(page), "the report carries the test bench's own summary");
    const view = code("src/components/v3/admin-advisor/advisor-round.tsx");
    ok(/data-round-report/.test(view) && /data-round-items/.test(view) && /data-round-limits/.test(view) && /data-round-test=\{t\.id\}/.test(view), "the page shows the report, its items, the known limits and every test");
    ok(/data-round-mark="pass"/.test(view) && /data-round-mark="fail"/.test(view) && /data-round-mark="open"/.test(view) && /data-round-note/.test(view), "each test: Passed, Failed, Not tried yet, and a note");
    ok(/Only you mark a test passed, and the release stays your decision\./.test(view), "it says only the founder marks a test passed, and the release is his");
    ok(/data-advisor-open-round/.test(code("src/components/v3/admin-advisor/advisor-admin.tsx")), "Admin → Business Advisor links to the round");
  }

  ok(ADVISOR_TODAY.some((l) => /test round/.test(l) && /QA report/.test(l)), "what works today names the test round and the QA report");

  console.log(failed.length ? `advisor-round: ${failed.length} of ${n} FAILED` : `advisor-round: ${n} checks ok`);
  if (failed.length) process.exit(1);
}

main();
