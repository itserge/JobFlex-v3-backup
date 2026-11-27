// The Business Advisor, stage 20 part 1 — the pilot with real contractors (owner's prompt: "Test with real
// contractors"; "Only the founder decides when to release … request a separate explicit authorization for any wider
// pilot"; consent and retention said plainly). The founder's choices (2026-11-27): the tools are built and nobody new
// gets the Advisor until he adds them himself, by email in Admin; the pilot terms before a first use; a daily AI
// limit per company inside the overall one.
//
// Run: NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-pilot.check.ts

import fs from "node:fs";
import path from "node:path";
import { PILOT_AGREE, PILOT_FIRST, PILOT_TERMS, PILOT_TITLE, PILOT_VERSION, cleanPilot } from "../../../src/lib/advisor/pilot";
import { DEFAULT_CEILING_CENTS, DEFAULT_COMPANY_CEILING_CENTS, mayAsk } from "../../../src/lib/advisor/meter";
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
const fn = (src: string, name: string) => {
  const at = src.indexOf(`export async function ${name}(`);
  const next = src.indexOf("\nexport ", at + 10);
  return src.slice(at, next > 0 ? next : undefined);
};

function main() {
  console.log("the pilot terms: true of what is built, accepted once");
  {
    eq(PILOT_TERMS.length, 4, "four lines: a test, what is kept, the AI, how to leave");
    ok(/This is a test/.test(PILOT_TERMS[0]) && /can be wrong/.test(PILOT_TERMS[0]), "it is a test, and it can be wrong");
    ok(/What is kept:/.test(PILOT_TERMS[1]) && /A recording is turned into text and never kept as sound\./.test(PILOT_TERMS[1]), "what is kept — and a recording is never kept as sound");
    ok(!/\bput\(|writeFile|@vercel\/blob|\.upload\(|storage\.|db\.\w+\.(create|upsert|update)/.test(code("src/lib/advisor/hearServer.ts") + code("src/app/api/advisor/transcribe/route.ts")), "…which is true: the recording code stores nothing (no file, blob store, upload or row)");
    ok(/An AI \(OpenAI\)/.test(PILOT_TERMS[2]) && /sends nothing to your customers and changes nothing in your JobFlex records/.test(PILOT_TERMS[2]), "the AI provider is named; nothing is sent to customers or changed in JobFlex");
    ok(/Leave the pilot/.test(PILOT_TERMS[3]) && /deleted when you ask/.test(PILOT_TERMS[3]), "how to leave, and deletion on request");
    ok(/is a test/.test(PILOT_TITLE) && /want to try/.test(PILOT_AGREE) && /pilot terms/.test(PILOT_FIRST), "the title, the box and the refusal say what they are");
    eq([cleanPilot({ at: "2026-11-27T10:00:00.000Z", version: PILOT_VERSION }), cleanPilot({ at: "2026-11-27T10:00:00.000Z", version: "2026-01-01" }), cleanPilot(null), cleanPilot({ version: PILOT_VERSION })], [{ at: "2026-11-27T10:00:00.000Z", version: PILOT_VERSION }, null, null, null], "accepted these terms, or not at all — an older version asks again");
  }

  console.log("nothing is used before the terms are accepted");
  {
    const action = code("src/actions/advisor.ts");
    const gate = action.slice(action.indexOf("async function gate("), action.indexOf("export async function acceptAdvisorPilot("));
    ok(/if \(terms && !\(await readPilot\(ctx\.organizationId, ctx\.user\.id\)\)\) return \{ ok: false, error: PILOT_FIRST \};/.test(gate), "every Advisor action refuses until this person accepted, in this company");
    eq((action.match(/await gate\(false\)/g) ?? []).length, 2, "only accepting and leaving may come first");
    const accept = fn(action, "acceptAdvisorPilot");
    ok(/const g = await gate\(false\);\s*if \(!g\.ok\) return g;/.test(accept) && /if \(agreed !== true\) return/.test(accept) && /acceptPilot\(g\.org, g\.userId, new Date\(\)\)/.test(accept) && !/db\./.test(accept), "accepting: still a tester, still not a crew seat; the box ticked; only the acceptance written");
    const leave = fn(action, "leaveAdvisorPilot");
    ok(/const g = await gate\(false\);\s*if \(!g\.ok\) return g;/.test(leave) && /removeAdvisorTester\(g\.userId, g\.org, g\.who\)/.test(leave), "leaving: the person takes only themselves off, in this company");
    const page = code("src/app/dashboard/advisor/page.tsx");
    ok(page.indexOf("if (!open) notFound();") < page.indexOf("readPilot(org, userId)") && page.indexOf("readPilot(org, userId)") < page.indexOf("loadAdvisor(") && /if \(!\(await readPilot\(org, userId\)\)\) return <AdvisorPilot \/>;/.test(page), "the page: the gate, then the terms — and nothing of the company is read until they are accepted");
    const route = code("src/app/api/advisor/transcribe/route.ts");
    ok(route.indexOf("isLimitedRole(ctx.role)") < route.indexOf("readPilot(") && route.indexOf("readPilot(") < route.indexOf("readMeter(") && /return no\(PILOT_FIRST, 403\)/.test(route), "the recording route refuses too, before the limit and before any audio is read");
    const srv = code("src/lib/advisor/pilotServer.ts");
    ok(/^import "server-only";/.test(read("src/lib/advisor/pilotServer.ts")) && /const pilotKey = \(org: string, userId: string\) => `advisor:pilot:\$\{org\}:\$\{userId\}`;/.test(srv) && !/db\.(?!syncState)\w+\./.test(srv), "one row per person per company, nothing else");
    const ui = code("src/components/v3/advisor/advisor-pilot.tsx");
    ok(/disabled=\{busy \|\| !agreed\}/.test(ui) && /PILOT_TERMS\.map/.test(ui) && /Yes, leave the pilot/.test(ui) && /data-leave-no/.test(ui), "the screen: the terms, Start only after the box; leaving asks once, and Stay is there");
    ok(/<AdvisorLeave \/>/.test(code("src/components/v3/advisor/advisor-page.tsx")), "“Leave the pilot” sits at the foot of the Advisor");
  }

  console.log("a daily AI limit per company, inside the overall one");
  {
    eq([DEFAULT_CEILING_CENTS, DEFAULT_COMPANY_CEILING_CENTS], [1000, 200], "the overall day $10; each company $2 until set (the founder's example)");
    const m = code("src/lib/advisor/meterServer.ts");
    ok(/open: mayAsk\(spentCents, ceilingCents\) && \(company \? company\.open : true\)/.test(m), "a call made for a company goes ahead only under both limits");
    ok(/if \(org\) await addTo\(orgSpendKey\(day, org\), add\);/.test(m) && /await addTo\(spendKey\(day\), add\);/.test(m), "its cost is added to both totals");
    ok(/const orgSpendKey = \(day: string, org: string\) => `advisor:orgspend:\$\{day\}:\$\{org\}`;/.test(m), "a company's total has its own key — never read as the overall one");
    ok(mayAsk(199, 200) && !mayAsk(200, 200) && !mayAsk(0, 0), "under the limit asks; at it, or a limit of $0, does not");
    const adv = code("src/lib/advisor/advise.ts");
    ok(/readMeter\(new Date\(\), org\)/.test(adv) && /addSpend\(written\.cents, new Date\(\), org\)/.test(adv) && /adviseFrom\([^)]*org: string \| null = null\)/.test(adv) && /reportFrom\([^)]*org: string \| null = null\)/.test(adv), "the one shared path asks and adds for the company it is called for");
    const action = code("src/actions/advisor.ts");
    ok(/adviseFrom\(facts, focus\.primary, approved, g\.org\)/.test(action) && /reportFrom\(facts, focus\.primary, g\.org\)/.test(action) && /decideFrom\(asked, facts, focus\.primary, def, approved, g\.org\)/.test(action) && /readMeter\(new Date\(\), g\.org\)/.test(action), "every company action passes its company");
    const bench = code("src/lib/advisor/benchServer.ts");
    ok(!/g\.org|organizationId/.test(bench.match(/adviseFrom\([^)]*\)|decideFrom\([^)]*\)|reportFrom\([^)]*\)/g)?.join(" ") ?? ""), "the admin's test bench is no company: the overall limit only");
  }

  console.log("Admin: a contractor added by email, by the founder only");
  {
    const actions = code("src/actions/advisorAdmin.ts");
    const look = fn(actions, "lookUpAdvisorTester");
    ok(/const a = await admin\(\);\s*if \(!a\.ok\) return a;/.test(look) && !/addAdvisorTester\(|writeJson|upsert|create\(/.test(look) && /!isLimitedRole\(r\.role\)/.test(look) && /!r\.organization\.deletedAt/.test(look), "looking up: a platform admin; reads only; only companies where the person is an owner or a manager");
    const add = fn(actions, "addAdvisorTesterByEmail");
    ok(/const a = await admin\(\);\s*if \(!a\.ok\) return a;/.test(add) && /db\.membership\.findUnique/.test(add) && /isLimitedRole\(m\.role\)/.test(add) && /addAdvisorTester\(/.test(add), "adding: a platform admin; the membership checked again on the server; then that person in that company");
    const lim = fn(actions, "setAdvisorCompanyCeiling");
    ok(/const a = await admin\(\);\s*if \(!a\.ok\) return a;/.test(lim) && /logAdvisorChange\(a\.by, `Set each company's daily AI limit/.test(lim), "the company limit: a platform admin, and logged");
    const ui = code("src/components/v3/admin-advisor/advisor-admin.tsx");
    ok(/data-pilot-email/.test(ui) && /data-pilot-lookup/.test(ui) && /addAdvisorTesterByEmail\(found\.person\.userId, c\.organizationId\)/.test(ui) && /data-company-limit-save/.test(ui), "Admin: the email, Look up, one press per company, and the company limit");
    ok(ADVISOR_STAGE.now >= 20 && ADVISOR_TODAY.some((l) => /adds a contractor by their JobFlex email/.test(l) && /nobody else gets the Advisor/.test(l)) && ADVISOR_NOT_YET.some((l) => /Nobody is added to the pilot until you add them/.test(l)), "stage 20; what works today and what does not say so");
  }

  console.log(failed.length ? `advisor-pilot: ${failed.length} of ${n} FAILED` : `advisor-pilot: ${n} checks ok`);
  process.exit(failed.length ? 1 : 0);
}

main();
