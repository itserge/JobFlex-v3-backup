// The Business Advisor's lock, stage 2 (owner, 2026-11-23: the prompt "JobFlex AI Business Advisor" — its admin-only
// release override; lib/advisor): off until turned on, open only to a named person in a named company, closed again
// by one switch — and asked by the menu, the page and the admin actions alike. The prompt's ADMIN-01…06.
//   NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-gate.check.ts
import fs from "node:fs";
import path from "node:path";
import {
  ADVISOR_ADMIN_HREF,
  ADVISOR_CHECKLIST,
  ADVISOR_HREF,
  ADVISOR_NOT_YET,
  ADVISOR_STAGE,
  ADVISOR_TODAY,
  INTERNAL_TEST,
  LOG_MAX,
  TESTERS_MAX,
  allowed,
  cleanLog,
  cleanTesters,
  pushLog,
  switchOn,
  withTester,
  withoutTester,
  type AdvisorGate,
  type AdvisorTester,
} from "../../../src/lib/advisor/gate";
import { ADMIN_NAV_SECTIONS } from "../../../src/components/v3/admin-shell/admin-nav";
import { NAV_SECTIONS, navSectionsFor } from "../../../src/components/v3/blueprint-shell/nav-map";

let fails = 0;
let n = 0;
function ok(cond: unknown, what: string) {
  n++;
  if (!cond) { fails++; console.error(`  ✗ ${what}`); }
}
const eq = (a: unknown, b: unknown, what: string) => ok(JSON.stringify(a) === JSON.stringify(b), `${what} — got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`);

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const NOW = "2026-11-23T20:00:00.000Z";
const T = (userId: string, organizationId: string): AdvisorTester => ({ userId, organizationId, addedBy: "Dana", addedAt: NOW });

function main() {
  // ── the switch: on is exactly "1" ────────────────────────────────────────────
  {
    ok(switchOn("1"), "\"1\" is on");
    for (const off of [null, undefined, "", "0", "true", "on", "yes", " 1", "1 ", "11"]) ok(!switchOn(off as string | null), `${JSON.stringify(off)} is off`);
  }

  // ── the rule: on AND this person in this company (ADMIN-01, 02, 04, 05) ──────
  {
    const gate: AdvisorGate = { on: true, testers: [T("founder", "acme")] };
    ok(allowed(gate, "founder", "acme"), "ADMIN-01: the named tester, in the named company, is in");
    ok(!allowed(gate, "someone", "acme"), "ADMIN-02: another person in the same company is out");
    ok(!allowed(gate, "founder", "customer-co"), "ADMIN-04: the same tester inside another company is out");
    ok(!allowed(gate, "someone", "customer-co"), "ADMIN-02: a stranger is out");
    ok(!allowed({ ...gate, on: false }, "founder", "acme"), "ADMIN-05: the switch off closes it for the tester too");
    ok(!allowed({ on: true, testers: [] }, "founder", "acme"), "ADMIN-06: on with an empty list opens it to nobody");
    for (const [u, o] of [[null, "acme"], ["founder", null], [undefined, undefined], ["", "acme"], ["founder", ""]] as const) ok(!allowed(gate, u, o), `no id, no entry (${JSON.stringify([u, o])})`);
    // There is no "admin" in the rule at all: the function takes no role, no flag, no plan.
    eq(allowed.length, 3, "the rule looks at the gate, the person and the company — nothing else");
  }

  // ── the list ─────────────────────────────────────────────────────────────────
  {
    const one = withTester([], { userId: "founder", organizationId: "acme" }, "Dana", NOW);
    ok(one.ok && one.testers.length === 1 && one.testers[0].addedBy === "Dana" && one.testers[0].addedAt === NOW, "a tester is added with who added them and when");
    if (one.ok) {
      eq(withTester(one.testers, { userId: "founder", organizationId: "acme" }, "Dana", NOW), { ok: false, error: "That account is already a tester in that company." }, "the same pair is not added twice");
      const two = withTester(one.testers, { userId: "founder", organizationId: "second-co" }, "Dana", NOW);
      ok(two.ok && two.testers.length === 2, "the same person in a second company is a second, separate entry");
      const gone = withoutTester(one.testers, "founder", "acme");
      ok(gone.ok && gone.testers.length === 0, "a tester is removed");
      eq(withoutTester(one.testers, "founder", "second-co"), { ok: false, error: "That account is not on the list." }, "removing a pair that is not there says so");
    }
    eq(withTester([], { userId: "../x", organizationId: "acme" }, "Dana", NOW).ok, false, "an id that is not an id is refused");
    let full: AdvisorTester[] = [];
    for (let i = 0; i < TESTERS_MAX; i++) full = [...full, T(`u${i}`, "acme")];
    const over = withTester(full, { userId: "one-more", organizationId: "acme" }, "Dana", NOW);
    ok(!over.ok && /room for/.test(over.ok ? "" : over.error), `the list stops at ${TESTERS_MAX}`);
  }

  // ── what is kept is read back closed ─────────────────────────────────────────
  {
    eq(cleanTesters(null), [], "nothing kept: an empty list");
    eq(cleanTesters("founder"), [], "rubbish: an empty list");
    eq(cleanTesters({ userId: "founder", organizationId: "acme" }), [], "an object where a list belongs: an empty list");
    const dirty = cleanTesters([T("founder", "acme"), T("founder", "acme"), { userId: "founder" }, { userId: "a b", organizationId: "acme" }, null, 7, { userId: "x", organizationId: "y", addedBy: 42, addedAt: "never" }]);
    eq(dirty.map((t) => `${t.userId}:${t.organizationId}`), ["founder:acme", "x:y"], "duplicates, half rows and bad ids are dropped");
    eq([dirty[1].addedBy, dirty[1].addedAt], [null, "1970-01-01T00:00:00.000Z"], "a bad name and a bad date are neutralised");
    eq(cleanTesters(Array.from({ length: 50 }, (_, i) => T(`u${i}`, "acme"))).length, TESTERS_MAX, "a list that grew by hand is cut to the limit");
    eq(cleanLog([{ at: NOW, by: "Dana", what: "Turned the Advisor ON for the testers" }, { what: "" }, { at: NOW }, "x"]).length, 1, "log rows without words are dropped");
    let log = cleanLog([]);
    for (let i = 0; i < LOG_MAX + 30; i++) log = pushLog(log, { at: NOW, by: null, what: `change ${i}` });
    eq([log.length, log[0].what], [LOG_MAX, `change ${LOG_MAX + 29}`], "the log keeps the newest hundred, newest first");
  }

  // ── the server side: fails closed, asks nothing of the Operator's switch ─────
  {
    const access = read("src/lib/advisor/access.ts");
    ok(/^import "server-only";/.test(access), "the gate's reads are server-only");
    ok(/catch \{\s*return \{ on: false, testers: \[\] \};\s*\}/.test(access), "a failed read is off and empty");
    ok(/if \(!user\?\.id \|\| !organizationId\) return false;/.test(access), "no person or no company: no");
    ok(/return allowed\(await readAdvisorGate\(\), user\.id, organizationId\);/.test(access), "canUseAdvisor is the rule and nothing more");
    ok(!/isPlatformAdmin|readAdminCookie|canSeeEarlyAccess|hasFullAccess|toolPlans|planLimits/.test(access), "no admin flag, early-access list, plan or tool opens the Advisor");
    ok(!/from "@\/lib\/assistant/.test(access) && !/["'`]assistant:/.test(access), "the AI Operator's switch and code are not touched or read");
    ok(/deleteMany\(\{ where: \{ key: ON_KEY \} \}\)/.test(access), "off deletes the row: no row and off are one state");
    const lock = ["src/lib/advisor/gate.ts", "src/lib/advisor/access.ts", "src/actions/advisorAdmin.ts", "src/app/(admin)/admin/advisor/page.tsx", "src/components/v3/admin-advisor/advisor-admin.tsx"].map(read).join("\n");
    const all = lock + "\n" + fs.readdirSync(path.join(ROOT, "src/lib/advisor")).filter((f) => !["gate.ts", "access.ts"].includes(f)).map((f) => read(`src/lib/advisor/${f}`)).join("\n") + "\n" + ["src/actions/advisor.ts", "src/app/dashboard/advisor/page.tsx", "src/components/v3/advisor/advisor-page.tsx"].filter((f) => fs.existsSync(path.join(ROOT, f))).map(read).join("\n");
    // ADMIN-03: nothing in the Advisor can bill, message or call a model.
    const words = all.replace(/No price, no billing, no emails[^"]*"/g, "").replace(/bills, sends[^"]*"/g, "").replace(/Nothing here bills[^\n]*\n/g, "").replace(/nothing is billed and nothing is sent[^\n]*\n/g, "");
    ok(!/stripe|square|sendEmail|sendSMS|sendText|twilio|resend|enforcePlanLimit|subscription/i.test(words), "ADMIN-03: no billing and no message anywhere in the Advisor");
    // A model is asked in exactly one file, and that file touches no database and no company.
    const askers = fs.readdirSync(path.join(ROOT, "src/lib/advisor")).filter((f) => /getOpenAI\(|anthropic/i.test(read(`src/lib/advisor/${f}`)));
    eq(askers, ["decideServer.ts", "hearServer.ts", "historyServer.ts", "reportServer.ts", "snapshotServer.ts", "understandServer.ts"], "a model is asked from six files only: the reader of the owner's words (understandServer), the writer-down of a recording (hearServer), the writer of the first advice (snapshotServer), the writer of an answer to a question (decideServer), the writer of the health report's reading (reportServer) and the reader of a past file's unnamed columns (historyServer)");
    ok(!/getOpenAI|anthropic/i.test(["src/actions/advisor.ts", "src/actions/advisorAdmin.ts", "src/components/v3/advisor/advisor-page.tsx", "src/components/v3/advisor/use-advisor-mic.ts", "src/app/dashboard/advisor/page.tsx", "src/app/api/advisor/transcribe/route.ts"].map(read).join("\n")), "no page, action or route calls a model itself");
    ok(!/db\.(project|proposal|invoice|payment|client|lead|job)\b/.test(lock), "ADMIN-03: the lock itself reads and writes no company record");
    ok(!/db\.(?!syncState|advisorThread|advisorMessage|advisorFact|advisorSource)\w+\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/.test(all), "ADMIN-03: the Advisor writes only its own rows and tables (SyncState advisor:*, AdvisorThread, AdvisorMessage, AdvisorFact, AdvisorSource) — never a company\'s records");
  }

  // ── the page: the gate before anything else, "not found" for everyone else ───
  {
    const page = read("src/app/dashboard/advisor/page.tsx");
    ok(/open = await canUseAdvisor\(ctx\.user, ctx\.organizationId\);/.test(page) && /if \(!open\) notFound\(\);/.test(page), "ADMIN-02: the page is 'not found' unless the gate says yes");
    ok(page.indexOf("if (!open) notFound();") < page.indexOf("return <AdvisorPage"), "nothing is drawn before the gate");
    ok(!/loadAdvisor\(/.test(page) || page.indexOf("if (!open) notFound();") < page.indexOf("loadAdvisor("), "and no record is read before the gate");
    ok(/robots: \{ index: false, follow: false \}/.test(page), "never a search result");
    const view = read("src/components/v3/advisor/advisor-page.tsx");
    ok(/INTERNAL_TEST/.test(view) && /data-advisor-internal/.test(view), "the page carries the INTERNAL TEST label");
    eq(INTERNAL_TEST, "Internal test · Not released", "the label's words");
    ok(/Internal test — no charge/.test(view) && /No price is set yet/.test(view), "it says there is no charge and no price yet (no invented price)");
    ok(!/\$\s?\d/.test(view.replace(/For example:[^<]*/g, "")), "no dollar figure on the page (the example sentence a person is shown apart)");
    ok(/data-nest=""/.test(view), "the page's root is nested for the shell's reset (CLAUDE.md)");
    const css = read("src/components/v3/advisor/advisor.module.css");
    ok(css.split("\n").filter((l) => /^\.root/.test(l)).every((l) => /^\.root\[data-nest\]/.test(l)), "every rule sits under .root[data-nest]");
  }

  // ── the menu: one row, drawn only where the layout lists it ──────────────────
  {
    const rows = NAV_SECTIONS.flatMap((sec) => sec.items.flatMap((it) => [it, ...(it.children ?? [])]));
    const mine = rows.filter((r) => r.href === ADVISOR_HREF);
    eq(mine.length, 1, "one menu row opens the Advisor");
    eq([mine[0]?.label, mine[0]?.preview], ["Business Advisor", true], "named Business Advisor, and a preview row (fail-closed)");
    const hrefs = (tools?: string[]) => navSectionsFor("OWNER", [], [], tools ? { tools } : undefined).flatMap((sec) => sec.items.map((it) => it.href));
    ok(!hrefs().includes(ADVISOR_HREF), "ADMIN-02: an owner on any plan has no row when the layout does not list it");
    ok(!hrefs(["/dashboard/wood-studio"]).includes(ADVISOR_HREF), "another preview tool being listed does not bring it along");
    ok(hrefs([ADVISOR_HREF]).includes(ADVISOR_HREF), "ADMIN-01: the row is drawn when the layout lists it");
    for (const role of ["INSTALLER", "SALES", "ESTIMATOR"]) ok(!navSectionsFor(role, [], [], undefined).flatMap((sec) => sec.items.map((it) => it.href)).includes(ADVISOR_HREF), `${role}: no row`);
    // The menu's rows are read in one place (lib/navView, 2026-12-03) that both layouts ask — the blueprint tree's and
    // the classic tree's, whose phones carry the same drawer.
    const navView = read("src/lib/navView.ts");
    ok(/canUseAdvisor\(ctx\.user, ctx\.organizationId\)\.catch\(\(\) => false\)/.test(navView), "the menu's view asks the same gate, and a failed read is no");
    ok(/\.\.\.\(advisorOpen \? \[ADVISOR_HREF\] : \[\]\)/.test(navView), "and lists the row only on a yes");
    ok(/await navViewFor\(ctx, lockedPages\)/.test(read("src/app/dashboard/layout.tsx")), "the blueprint layout draws its menu from it");
    ok(/await navViewFor\(/.test(read("src/app/(dashboard)/layout.tsx")), "…and so does the classic layout, for its handheld drawer");
    ok(read("src/components/v3/responsive-shell/responsive-dashboard-shell.tsx").includes(`"${ADVISOR_HREF}",`), "a phone gets the handheld frame around the page");
    for (const sprite of ["src/components/v3/proposals-blueprint/sprite.tsx", "src/components/v3/mobile-shell/sprite.tsx"]) ok(read(sprite).includes(`<symbol id="${mine[0]?.icon}"`), `${sprite.split("/").slice(-2).join("/")} draws its icon`);
  }

  // ── Admin → Business Advisor: platform admins, every action guarded ──────────
  {
    const page = read("src/app/(admin)/admin/advisor/page.tsx");
    ok(/await requirePlatformAdmin\(\);/.test(page) && page.indexOf("requirePlatformAdmin()") < page.indexOf("readAdvisorGate()"), "the admin page guards itself before it reads");
    const actions = read("src/actions/advisorAdmin.ts");
    const exported = [...actions.matchAll(/export async function (\w+)\(/g)].map((m) => m[1]);
    eq(exported, ["setAdvisorEnabled", "addThisAccountAsAdvisorTester", "removeAdvisorTesterAction", "setAdvisorCeiling", "saveAdvisorOffer", "recordAdvisorTestConsent", "lookUpAdvisorTester", "addAdvisorTesterByEmail", "setAdvisorCompanyCeiling"], "the nine admin actions (stage 19: the price for the test screen and its test consent; stage 20: a pilot contractor looked up and added by email, each company's daily limit)");
    const byEmail = actions.slice(actions.indexOf("export async function addAdvisorTesterByEmail("), actions.indexOf("export async function setAdvisorCompanyCeiling("));
    ok(/db\.membership\.findUnique\(\{ where: \{ userId_organizationId:/.test(byEmail) && /if \(!m \|\| m\.organization\.deletedAt\) return/.test(byEmail) && /if \(isLimitedRole\(m\.role\)\) return/.test(byEmail), "stage 20 (the founder's choice): a contractor added by email is checked on the server — a member of that company, an owner or a manager — or refused");
    for (const name of exported) {
      const body = actions.slice(actions.indexOf(`export async function ${name}(`));
      ok(/^[^\n]*\n\s*const a = await admin\(\);\n\s*if \(!a\.ok\) return a;/.test(body), `${name} asks for a platform admin before anything else`);
    }
    ok(/await requirePlatformAdmin\(\)/.test(actions), "…through requirePlatformAdmin");
    ok(/const ctx = await requireOrg\(\);\s*userId = ctx\.user\.id;\s*organizationId = ctx\.organizationId;/.test(actions), "a tester is added as the dashboard account signed in on that browser, in its own company — never a typed id");
    const rows = ADMIN_NAV_SECTIONS.flatMap((sec) => sec.items.map((it) => ({ ...it, section: sec.label })));
    const row = rows.filter((r) => r.href === ADVISOR_ADMIN_HREF);
    eq([row.length, row[0]?.label, row[0]?.kind, row[0]?.section], [1, "Business Advisor (test)", "setup", "Operate"], "one admin row, named as a test, with the platform's tools");
  }

  // ── nowhere else: nothing public points at the Advisor (ADMIN-06) ────────────
  {
    const allowedFiles = new Set([...fs.readdirSync(path.join(ROOT, "src/lib/advisor")).map((f) => `src/lib/advisor/${f}`), "src/actions/advisor.ts", "src/actions/advisorAdmin.ts", "src/app/dashboard/advisor/page.tsx", "src/app/dashboard/layout.tsx", "src/lib/navView.ts", "src/components/v3/advisor/advisor-page.tsx", "src/components/v3/advisor/use-advisor-mic.ts", "src/components/v3/advisor/advisor-ask.tsx", "src/components/v3/advisor/advisor-ready.tsx", "src/components/v3/advisor/advisor-health.tsx", "src/components/v3/advisor/advisor-growth.tsx", "src/components/v3/advisor/advisor-history.tsx", "src/components/v3/advisor/advisor-weekly.tsx", "src/components/v3/advisor/advisor-pilot.tsx", "src/components/v3/advisor/advisor-rate.tsx", "src/app/(admin)/admin/advisor/pilot/page.tsx", "src/app/(admin)/admin/advisor/offer/page.tsx", "src/components/v3/admin-advisor/advisor-offer.tsx", "src/components/v3/admin-advisor/advisor-report-bench.tsx", "src/components/v3/advisor/advisor-launcher.tsx", "src/app/api/advisor/transcribe/route.ts", "src/lib/micOwner.ts", "src/actions/advisorBench.ts", "src/app/(admin)/admin/advisor/bench/page.tsx", "src/components/v3/admin-advisor/advisor-bench.tsx", "src/actions/advisorEvidence.ts", "src/app/(admin)/admin/advisor/evidence/page.tsx", "src/components/v3/admin-advisor/advisor-evidence.tsx", "src/actions/advisorRound.ts", "src/app/(admin)/admin/advisor/round/page.tsx", "src/components/v3/admin-advisor/advisor-round.tsx", "src/app/(admin)/admin/advisor/page.tsx", "src/components/v3/admin-advisor/advisor-admin.tsx", "src/components/v3/admin-shell/admin-nav.ts", "src/components/v3/blueprint-shell/nav-map.ts", "src/components/v3/responsive-shell/responsive-dashboard-shell.tsx"]);
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
        const rel = `${dir}/${e.name}`;
        if (e.isDirectory()) walk(rel);
        else if (/\.(tsx?|mdx?)$/.test(e.name) && !allowedFiles.has(rel) && /@\/lib\/advisor\/|\/dashboard\/advisor|\/admin\/advisor|Business Advisor|canUseAdvisor/.test(read(rel))) hits.push(rel);
      }
    };
    walk("src");
    eq(hits, [], "ADMIN-06: no landing page, pricing page, handbook line, tutorial, email or other menu names the Advisor");
  }

  // ── what the page and Admin say about the build ──────────────────────────────
  {
    ok(ADVISOR_STAGE.now >= 2 && ADVISOR_STAGE.now <= ADVISOR_STAGE.of && ADVISOR_STAGE.of === 25, `a stage of the 25 (${ADVISOR_STAGE.now})`);
    ok(ADVISOR_TODAY.length >= 3 && ADVISOR_NOT_YET.length >= 3, "both lists have something to say");
    eq(new Set([...ADVISOR_TODAY, ...ADVISOR_NOT_YET]).size, ADVISOR_TODAY.length + ADVISOR_NOT_YET.length, "no line is printed twice");
    ok(/Most advice still shows no outside source/.test(ADVISOR_NOT_YET[0]) && /it is a reasoned view/.test(ADVISOR_NOT_YET[0]), "first thing it says about itself: most advice is still a reasoned view");
    eq(ADVISOR_CHECKLIST.map((c) => c.id), ["ADMIN-01", "ADMIN-02", "ADMIN-03", "ADMIN-04", "ADMIN-05", "ADMIN-06"], "the prompt's six admin-only tests, in order");
    for (const l of [...ADVISOR_TODAY, ...ADVISOR_NOT_YET, ...ADVISOR_CHECKLIST.flatMap((c) => [c.what, c.how])]) ok(!/guarantee|save[sd]? \$|increase your profit by|% (more|growth)/i.test(l), `no line promises a result: "${l.slice(0, 50)}"`);
  }

  console.log(fails ? `advisor-gate: ${fails} of ${n} FAILED` : `advisor-gate: ${n} checks ok`);
  process.exit(fails ? 1 : 0);
}

main();
