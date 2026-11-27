// The Business Advisor, stage 20 part 2 — "Was this useful?" and the pilot's numbers (owner's prompt: "Iterate on
// comprehension, correction effort, and first useful outcome"; success metrics "time to first useful recommendation …
// structured-field confirmation rate … repeat use"). The founder's choice (2026-11-27): 👍/👎 + one line on each advice,
// report and weekly review; Admin → Pilot shows time to first advice, corrections and ratings.
//
// Run: NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-ratings.check.ts

import fs from "node:fs";
import path from "node:path";
import { NOTE_MAX, RATINGS_MAX, RATE_ASK, applyRating, cleanRatings, mineOf, type Rating } from "../../../src/lib/advisor/ratings";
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

const NOW = "2026-11-27T15:00:00.000Z";
const AD = "2026-11-27T10:00:00.000Z";

function main() {
  console.log("one rating per person per thing, only on what is on the page now");
  {
    const r1 = applyRating([], { kind: "advice", key: AD, verdict: "up", note: "  Clear,\n   and the steps fit  " }, AD, "u1", NOW);
    ok(r1.ok && r1.rating.verdict === "up" && r1.rating.note === "Clear, and the steps fit" && r1.ratings.length === 1, "👍 with a line — the line cut to one line");
    const r2 = r1.ok ? applyRating(r1.ratings, { kind: "advice", key: AD, verdict: "down", note: "" }, AD, "u1", NOW) : null;
    ok(r2?.ok && r2.ratings.length === 1 && r2.ratings[0].verdict === "down", "rated again: replaced — the newest word stands");
    const r3 = r2?.ok ? applyRating(r2.ratings, { kind: "advice", key: AD, verdict: "up", note: "" }, AD, "u2", NOW) : null;
    ok(r3?.ok && r3.ratings.length === 2, "another person's rating is their own");
    eq([applyRating([], { kind: "advice", key: "2026-11-01T00:00:00.000Z", verdict: "up", note: "" }, AD, "u1", NOW).ok, applyRating([], { kind: "advice", key: AD, verdict: "up", note: "" }, null, "u1", NOW).ok], [false, false], "an older advice, or none on the page: refused");
    eq([applyRating([], { kind: "price", key: AD, verdict: "up", note: "" }, AD, "u1", NOW).ok, applyRating([], { kind: "advice", key: AD, verdict: "maybe", note: "" }, AD, "u1", NOW).ok], [false, false], "only an advice, a report or a weekly review; only 👍 or 👎");
    const long = applyRating([], { kind: "weekly", key: "2026-11-23", verdict: "up", note: "x".repeat(500) }, "2026-11-23", "u1", NOW);
    ok(long.ok && long.rating.note.length === NOTE_MAX, `a line is at most ${NOTE_MAX} characters`);
    let many: Rating[] = [];
    for (let i = 0; i < RATINGS_MAX + 10; i++) {
      const x = applyRating(many, { kind: "advice", key: AD, verdict: "up", note: "" }, AD, `u${i}`, NOW);
      if (x.ok) many = x.ratings;
    }
    eq(many.length, RATINGS_MAX, "two hundred kept at most");
    eq(cleanRatings([{ kind: "advice", key: AD, verdict: "up", note: "ok", at: NOW, userId: "u1" }, { kind: "advice", key: "not a date", verdict: "up", at: NOW, userId: "u1" }, { kind: "advice", key: AD, verdict: "sideways", at: NOW, userId: "u1" }]).length, 1, "read back strictly");
    eq(mineOf(r3?.ok ? r3.ratings : [], "u1"), { [`advice:${AD}`]: { verdict: "down", note: "" } }, "the page gets this person's own ratings only");
  }

  console.log("the server side");
  {
    const action = code("src/actions/advisor.ts");
    const fn = action.slice(action.indexOf("export async function rateAdvisor("), action.indexOf("export async function acceptAdvisorPilot("));
    ok(/const g = await gate\(\);\s*if \(!g\.ok\) return g;/.test(fn), "rating: the lock first — and the pilot terms accepted");
    ok(/latestSnapshot\(g\.org\)\)\?\.madeAt/.test(fn) && /recentReports\(g\.org, 1\)/.test(fn) && /weekOf\(now\.toISOString\(\), company\.timezone\)/.test(fn), "the key is checked against the newest advice, the newest report and this week on the company's clock");
    ok(/writeRatings\(g\.org, next\.ratings\)/.test(fn) && !/getOpenAI|adviseFrom|reportFrom|decideFrom|db\.\w+\.(create|update|upsert|delete)/.test(fn), "only the company's ratings row is written; the line goes to no model");
    const server = code("src/lib/advisor/server.ts");
    ok(/const ratingsKey = \(org: string\) => `advisor:ratings:\$\{org\}`;/.test(server) && /mineOf\(rated, userId\)/.test(server), "one row per company; the page gets the person's own");
    const nums = code("src/lib/advisor/pilotNumbers.ts");
    ok(/^import "server-only";/.test(read("src/lib/advisor/pilotNumbers.ts")) && !/db\.(project|proposal|invoice|payment|client|lead|job)\b/.test(nums) && !/\.(create|update|upsert|delete)\w*\(/.test(nums), "the pilot numbers read only the Advisor's own rows — no company record, nothing written");
    ok(/kind: "snapshot", createdAt: \{ gte: new Date\(pilot\.at\) \}/.test(nums) && /status\("RETIRED"\)/.test(nums) && /status\("CONFIRMED"\)/.test(nums), "to first advice: from accepting the terms to the first advice after it; corrected: confirmed details later replaced");
    ok(/key: \{ startsWith: "advisor:orgspend:", endsWith: `:\$\{org\}` \}/.test(nums), "AI cost: the company's own meter totals");
    const page = code("src/app/(admin)/admin/advisor/pilot/page.tsx");
    ok(page.indexOf("await requirePlatformAdmin();") >= 0 && page.indexOf("await requirePlatformAdmin();") < page.indexOf("pilotNumbers()") && /robots: \{ index: false, follow: false \}/.test(page), "Admin → Pilot: platform admins only, guarded before it reads; never indexed");
    ok(/data-pilot-table/.test(page) && /data-pilot-notes/.test(page) && /\{PILOT_NUMBERS_NOTE\}/.test(page), "a row per tester, their notes, and what each number means");
  }

  console.log("the page");
  {
    const rate = code("src/components/v3/advisor/advisor-rate.tsx");
    ok(/rateAdvisor\(kind, itemKey, v, line\)/.test(rate) && /👍 Useful/.test(rate) && /👎 Not useful/.test(rate) && /maxLength=\{NOTE_MAX\}/.test(rate), "two buttons and one optional line");
    ok(/const line = v === verdict \? note : "";/.test(rate), "a different verdict starts a new line: words written for 👍 never stand under a 👎");
    ok(/<AdvisorRate key=\{`advice:\$\{snapshot\.madeAt\}`\} kind="advice"/.test(code("src/components/v3/advisor/advisor-page.tsx")) && /<AdvisorRate key=\{`report:\$\{report\.madeAt\}`\} kind="report"/.test(code("src/components/v3/advisor/advisor-health.tsx")) && /<AdvisorRate key=\{`weekly:\$\{view\.week\}`\} kind="weekly"/.test(code("src/components/v3/advisor/advisor-weekly.tsx")), "under the advice, the health report and the weekly review — each keyed to what it rates");
    ok(/href="\/admin\/advisor\/pilot"/.test(code("src/components/v3/admin-advisor/advisor-admin.tsx")), "Admin → Business Advisor links to the pilot numbers");
    ok(RATE_ASK === "Was this useful?", "the question");
    ok(ADVISOR_STAGE.now >= 20 && ADVISOR_TODAY.some((l) => /Was this useful\?/.test(l) && /Pilot shows each tester's numbers/.test(l)) && ADVISOR_NOT_YET.some((l) => /pilot numbers count what the Advisor itself keeps/.test(l)), "what works today and what does not say so");
  }

  console.log(failed.length ? `advisor-ratings: ${failed.length} of ${n} FAILED` : `advisor-ratings: ${n} checks ok`);
  process.exit(failed.length ? 1 : 0);
}

main();
