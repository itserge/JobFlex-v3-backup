// The Business Advisor, stage 14 part 3 (owner's prompt §62.3: "Make it accessible later and comparable over time; do
// not overwrite historical baselines when new data arrives"; item 9 "next review date and outcome-tracking"; BHA-03
// "Given new payment and cost records, then the next health review reflects changed data and preserves prior dated
// baseline"). lib/advisor/reportHistory is pure: plain code sets the newest report beside the one before it.
//
// Run: NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-report-history.check.ts

import fs from "node:fs";
import path from "node:path";
import { HISTORY_NOTE, PAST_MAX, compareReports, reportHistory } from "../../../src/lib/advisor/reportHistory";
import type { KeptReport, Report } from "../../../src/lib/advisor/report";
import type { SnapFact } from "../../../src/lib/advisor/snapshot";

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

const f = (id: string, label: SnapFact["label"], name: string, text: string): SnapFact => ({ id, label, name, text });
const FACTS_THEN: SnapFact[] = [
  f("t.focus", "told", "What you want help with first", "Understand my business"),
  f("n.collected", "recorded", "Collected (last 90 days)", "$150,000 — 29 payments"),
  f("n.owed", "recorded", "Unpaid invoices", "$62,000 on 9 unpaid invoices; $38,000 of it is late"),
  f("u.costs", "unknown", "Costs recorded", "No cost has been recorded in JobFlex."),
  f("u.terms", "unknown", "How customers pay you (deposit, progress, final)", "Not known yet."),
  f("h.sold", "calculated", "Sold, this period against the one before", "$240,000 — 11 proposals … — more."),
  f("k.roofing.pay", "trade", "Roofing: how each kind of roof is paid", "Insurance and storm work…"),
];
// A month on: payments and costs recorded, an answer given, the comparison and the trade note worded the same or not.
const FACTS_NOW: SnapFact[] = [
  f("t.focus", "told", "What you want help with first", "Understand my business"),
  f("n.collected", "recorded", "Collected (last 90 days)", "$188,000 — 35 payments"),
  f("n.owed", "recorded", "Unpaid invoices", "$31,000 on 5 unpaid invoices; $9,000 of it is late"),
  f("n.costs", "calculated", "Costs recorded (last 90 days)", "$41,000 — receipts $26,000 · crew pay $15,000"),
  f("t.q.terms", "told", "How do customers usually pay you?", "A deposit, then the rest at the end"),
  f("h.sold", "calculated", "Sold, this period against the one before", "$260,000 — 12 proposals … — more."),
  f("k.roofing.pay", "trade", "Roofing: how each kind of roof is paid", "Different words, same note…"),
];
const reading = (priorities: { area: string; title: string }[], urgency: Record<string, string> = {}): Report => ({
  v: 1,
  summary: "x",
  areas: Object.entries(urgency).map(([id, u]) => ({ id: id as never, strengths: [], weaknesses: ["A risk."], urgency: u as never, next: null, basedOn: ["n.owed"] })),
  priorities: priorities.map((p) => ({ area: p.area as never, title: p.title, why: "Because the facts say so.", firstStep: null, basedOn: ["n.owed"] })),
  consequences: [],
  plan7: [],
  plan30: [],
  plan90: [],
  questions: [],
});
const THEN: KeptReport = { v: 1, madeAt: "2026-10-27T15:00:00.000Z", goal: "understand", facts: FACTS_THEN, report: reading([{ area: "cash", title: "Go after the $38,000 that is late" }, { area: "profit", title: "Record what each roof costs" }, { area: "sales", title: "Answer new leads the same day" }], { cash: "now", profit: "soon", sales: "soon" }) };
const NOW: KeptReport = { v: 1, madeAt: "2026-11-26T15:00:00.000Z", goal: "understand", facts: FACTS_NOW, report: reading([{ area: "profit", title: "Look at what the roofs left after their costs" }, { area: "cash", title: "Chase the $9,000 still late" }, { area: "team", title: "Hand the first calls to someone else" }], { cash: "soon", profit: "now", sales: "soon" }) };

function main() {
  console.log("what changed in the facts");
  {
    const c = compareReports(THEN, NOW);
    eq(c.since, THEN.madeAt, "the newest is set beside the report before it, by that report's date");
    eq(
      c.facts.map((x) => `${x.name}: ${x.was} → ${x.now}`),
      [
        "Collected (last 90 days): $150,000 — 29 payments → $188,000 — 35 payments",
        "Unpaid invoices: $62,000 on 9 unpaid invoices; $38,000 of it is late → $31,000 on 5 unpaid invoices; $9,000 of it is late",
        "Costs recorded (last 90 days): Not known → $41,000 — receipts $26,000 · crew pay $15,000",
        "How customers pay you (deposit, progress, final): Not known → A deposit, then the rest at the end",
      ],
      "BHA-03: new payment and cost records, and an answer given, show as what they were and what they are now",
    );
    ok(!c.facts.some((x) => /Sold, this period|Roofing:/.test(x.name)), "code's own period comparisons and the trade notes are not facts about the company: left out");
    ok(!c.facts.some((x) => /What you want help with first/.test(x.name)), "a fact that did not change is not listed");
    ok(c.facts.every((x) => !/better|worse|improv|declin|up by|down by/i.test(`${x.was} ${x.now}`)), "both are shown as they are: nothing is said to be better or worse, no change is worked out");
    eq(compareReports(THEN, { ...THEN, madeAt: NOW.madeAt }).facts, [], "the same facts a month on: nothing changed");
  }

  console.log("where each area stands among the top three");
  {
    const c = compareReports(THEN, NOW);
    eq(c.ranks.map((r) => `${r.areaName}: ${r.word}`), ["Profit: 2nd then, 1st now", "Cash: 1st then, 2nd now", "Team and you: New among the top three: 3rd now", "Sales: No longer among the top three (was 3rd)"], "by area, in today's order: moved, new, no longer among them");
    const cash = c.ranks.find((r) => r.area === "cash")!;
    eq([cash.titleThen, cash.titleNow], ["Go after the $38,000 that is late", "Chase the $9,000 still late"], "each keeps the title it had then and the one it has now");
    eq(compareReports(THEN, THEN).ranks.map((r) => r.word), ["1st then and now", "2nd then and now", "3rd then and now"], "the same three in the same order");
  }

  console.log("how soon each area matters");
  {
    eq(compareReports(THEN, NOW).urgency.map((u) => `${u.areaName}: ${u.was} → ${u.now}`), ["Profit: Act this month → Act this week", "Cash: Act this week → Act this month"], "an urgency that changed is listed in plain words; one that did not is not");
    eq(compareReports(THEN, { ...NOW, report: { ...NOW.report, areas: [] } }).urgency, [], "an area read only once has nothing to compare");
  }

  console.log("the history");
  {
    eq(reportHistory([NOW]), { compare: null, past: [] }, "one report: nothing to set it beside");
    eq(reportHistory([]), { compare: null, past: [] }, "no report: no history");
    const h = reportHistory([THEN, NOW]);
    ok(h.compare?.since === THEN.madeAt, "whatever order they come in, the newest is the one set beside the one before");
    eq(h.past.map((p) => [p.madeAt, p.top.map((t) => `${t.areaName}: ${t.title}`)]), [[THEN.madeAt, ["Cash: Go after the $38,000 that is late", "Profit: Record what each roof costs", "Sales: Answer new leads the same day"]]], "the earlier reports are listed with their date and their top three, as they were written");
    const many = Array.from({ length: 10 }, (_, i) => ({ ...THEN, madeAt: new Date(Date.parse(THEN.madeAt) - i * 86_400_000).toISOString() }));
    eq(reportHistory([NOW, ...many]).past.length, PAST_MAX, `at most ${PAST_MAX} earlier reports are listed`);
    ok(JSON.stringify(THEN) === JSON.stringify({ v: 1, madeAt: "2026-10-27T15:00:00.000Z", goal: "understand", facts: FACTS_THEN, report: THEN.report }), "setting them side by side changes neither report");
    ok(/kept as it was written/.test(HISTORY_NOTE) && /none is changed/.test(HISTORY_NOTE), "the page says each report is kept as written and none is changed");
  }

  console.log("the server side and the page");
  {
    const lib = code("src/lib/advisor/reportHistory.ts");
    ok(!/from "@\/lib\/db"|getOpenAI|server-only/.test(lib), "the comparison is pure: no database, no model");
    const profile = code("src/lib/advisor/profile.ts");
    ok(/findMany\(\{ where: \{ organizationId: org, role: "advisor", kind: "report" \}, orderBy: \{ createdAt: "desc" \}, take,/.test(profile) && !/advisorMessage\.(update|delete)/.test(profile), "the newest reports are read by the company's id; none is ever updated or deleted");
    const server = code("src/lib/advisor/server.ts");
    ok(/reportHistory\(\[kept, \.\.\.earlier\.filter\(\(k\) => k\.madeAt !== kept\.madeAt && Date\.parse\(k\.madeAt\) < Date\.parse\(kept\.madeAt\)\)\]\)/.test(server) && /sinceLabel: asOfLabel\(/.test(server), "only a report written before the one on screen is set beside it, and its date is written out on the company's clock");
    const action = code("src/actions/advisor.ts");
    const make = action.slice(action.indexOf("export async function makeAdvisorReport"), action.indexOf("export async function answerAdvisorQuestion"));
    ok(make.indexOf("recentReports(g.org)") > 0 && make.indexOf("recentReports(g.org)") < make.indexOf("await keepReport(") && /shownReport\(kept, told, raw, earlier\)/.test(make), "a new report is shown beside the one before it as soon as it is written");
    const ui = code("src/components/v3/advisor/advisor-health.tsx");
    ok(/Since your report of \{report\.compare\.sinceLabel\}/.test(ui) && /data-report-since-facts/.test(ui) && /data-report-since-ranks/.test(ui) && /data-report-since-urgency/.test(ui) && /None of the facts it stands on changed since then\./.test(ui), "the tab shows what changed in the facts, where each area stands among the top three, and how soon each matters — or that nothing changed");
    ok(/Earlier reports \(\{report\.past\.length\}\)/.test(ui) && /\{HISTORY_NOTE\}/.test(ui) && /Look again on \{report\.reviewLabel\}/.test(ui), "the earlier reports are listed, and the next review date is said");
  }

  console.log(failed.length ? `advisor-report-history: ${failed.length} of ${n} FAILED` : `advisor-report-history: ${n} checks ok`);
  process.exit(failed.length ? 1 : 0);
}

main();
