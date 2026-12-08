// The Business Advisor, stage 14 part 1 (owner's prompt, Phase 2: "Full Business Health Report with trends and
// historical comparison where data supports it"; §62.2 the assessment dimensions — "for each dimension show observed
// facts, owner-reported facts, unknowns…"; "Do not invent an overall numerical health score"; §62.3 "Data coverage and
// confidence, including as-of dates"; §70.5 a one-screen summary, expandable sections, "Discuss This with Advisor" and
// "Add Missing Information"; BHA-01, BHA-02, UX-10). lib/advisor/health is pure: plain code sorts the numbered facts
// into eight areas and sets one period beside the one before. No model is asked anything in this part.
//
// Run: NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-health.check.ts

import fs from "node:fs";
import path from "node:path";
import { CONFIDENCE_RULE, CONFIDENCE_WORD, HEALTH_AREAS, HEALTH_INTRO, HEALTH_NEXT, TREND_MIN, TREND_RULE, areaOf, askFor, frameOf, healthView, isHealthArea, subjectOf, trendLine, trendsOf } from "../../../src/lib/advisor/health";
import { WIN_RATE_MIN, type NumbersRaw } from "../../../src/lib/advisor/numbers";
import { NOT_SURE, assemble, type AssembleInput, type SnapFact, type ToldFact } from "../../../src/lib/advisor/snapshot";
import { ADVISOR_TABS } from "../../../src/lib/advisor/launcher";
import { ADVISOR_STAGE, ADVISOR_TODAY } from "../../../src/lib/advisor/gate";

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

// A roofer JobFlex knows a little: leads and proposals recorded, money owed, no costs, a few things said.
const TOLD: ToldFact[] = [
  { key: "trades", text: "Roofing", value: { kind: "list", items: ["Roofing"] } },
  { key: "crews", text: "3", value: { kind: "count", n: 3 } },
  { key: "jobsPerMonth", text: "About 10", value: { kind: "range", min: 10, max: 10, approx: true } },
  { key: "monthlySales", text: "About $80K–$100K", value: { kind: "money", min: 80000, max: 100000, approx: true } },
  { key: "holdsBack", text: "On the phone all day", value: { kind: "text", text: "On the phone all day" } },
  { key: "worry", text: "Cash", value: { kind: "text", text: "Cash" } },
  { key: "goal", text: "Double the business", value: { kind: "text", text: "Double the business" } },
  { key: "q.terms", text: "Everything at the end", value: null },
];
const INPUT: AssembleInput = {
  goal: "scale",
  goalName: "Scale my business",
  also: [],
  told: TOLD,
  known: [
    { id: "trades", label: "Trades", value: "Not set in JobFlex", recorded: false },
    { id: "radius", label: "Works within", value: "50 miles", recorded: true },
    { id: "members", label: "People with a sign-in", value: "4 in all: 1 in the office, 3 in the field", recorded: true },
    { id: "leads", label: "Leads", value: "118", recorded: true },
    { id: "proposals", label: "Proposals", value: "61 made, 52 sent, 11 accepted", recorded: true },
    { id: "jobs", label: "Jobs and projects", value: "0 jobs, 0 projects", recorded: true },
    { id: "money", label: "Invoices and payments", value: "34 invoices, 29 payments received", recorded: true },
  ],
  metrics: [
    { id: "sold", title: "Sold", value: "$240,000", count: "11 accepted proposals", what: "x", caveats: [], label: "recorded" },
    { id: "invoiced", title: "Invoiced", value: "$205,000", count: "34 invoices", what: "x", caveats: [], label: "recorded" },
    { id: "collected", title: "Collected", value: "$150,000", count: "29 payments", what: "x", caveats: [], label: "recorded" },
    { id: "winRate", title: "Win rate", value: "28%", count: "11 of 40 answered", what: "x", caveats: [], label: "calculated" },
    { id: "replySpeed", title: "Reply speed", value: "9 hours", count: "the middle of 96 leads", what: "x", caveats: [], label: "calculated" },
    { id: "costs", title: "Costs recorded", value: null, count: null, what: "x", caveats: ["No cost has been recorded in JobFlex."], label: "unknown" },
    { id: "profit", title: "What you kept (profit)", value: null, count: null, what: "x", caveats: ["Sold minus costs is not profit."], label: "unknown" },
  ],
  windowLabel: "Last 90 days",
  aging: { known: true, total: "$62,000", n: 9, late: "$38,000", note: "From the invoices in JobFlex." },
};
const FACTS = assemble(INPUT);
const ids = (list: readonly SnapFact[]) => list.map((f) => f.id);

const raw = (over: Partial<NumbersRaw> = {}): NumbersRaw => ({
  asOf: "2026-11-26T12:00:00.000Z",
  windowDays: 90,
  ever: { proposalsSent: 60, invoices: 40, payments: 30, leads: 200, costs: 0 },
  accepted: { n: 11, beforeTax: 240000, tax: 0 },
  changeOrders: { n: 0, beforeTax: 0 },
  invoiced: { n: 34, asked: 205000 },
  collected: { n: 29, gross: 151000, refunded: 1000 },
  openInvoices: [],
  decided: { accepted: 11, declined: 29 },
  stillOpen: 3,
  replies: { leads: 118, minutes: Array.from({ length: 96 }, () => 540), waiting: 22 },
  costs: { receipts: 0, crewPay: 0, project: 0, onReview: 0, jobsStarted: 0, jobsWithCost: 0 },
  ...over,
});
const OLD = "2025-01-10T00:00:00.000Z";

function main() {
  console.log("the eight areas");
  {
    eq(HEALTH_AREAS.map((a) => a.id), ["sales", "profit", "cash", "operations", "team", "projects", "marketing", "resilience"], "the prompt's eight dimensions, in its order");
    ok(HEALTH_AREAS.every((a) => a.name.length > 3 && a.covers.length > 30 && !/\d/.test(a.covers)), "each says in plain words what it covers, with no figure");
    ok(isHealthArea("cash") && !isHealthArea("score") && !isHealthArea(null), "an area is one of the eight");
    eq([subjectOf("t.q.cash"), subjectOf("n.sold"), subjectOf("u.owed"), subjectOf("c.salesPerJob"), subjectOf("t.crews")], ["cash", "sold", "owed", "salesPerJob", "crews"], "a fact's subject is its id without the label's prefix");
    eq([areaOf("n.sold"), areaOf("u.jobCost"), areaOf("t.q.terms"), areaOf("t.crews"), areaOf("u.ownerTime"), areaOf("t.q.changes"), areaOf("t.leadSources"), areaOf("r.radius"), areaOf("k.roofing.pay"), areaOf("c.readiness")], ["sales", "profit", "cash", "operations", "team", "projects", "marketing", "resilience", null, null], "each subject sits in one area; a trade note and the Advisor's own verdict sit in none");
  }

  console.log("the frame");
  const frame = frameOf(FACTS);
  {
    eq(ids(frame.aims), ["t.focus", "t.holdsBack", "t.worry", "t.goal"], "what the owner wants and what worries them sit above the areas, in their words");
    const placed = [...ids(frame.aims), ...frame.areas.flatMap((a) => [...ids(a.observed), ...ids(a.told), ...ids(a.unknown)])];
    const all = FACTS.filter((f) => f.label !== "trade").map((f) => f.id);
    eq(all.filter((id) => !placed.includes(id)), ["u.profit"], "every fact has a place — what is kept is said as the profit area's limit, not as one more unknown");
    ok(new Set(placed).size === placed.length, "no fact is shown twice");
    ok(FACTS.some((f) => f.label === "trade") && !placed.some((id) => id.startsWith("k.")), "the trade notes are not part of the frame: they are what to look at, not facts about the company");
    const area = (id: string) => frame.areas.find((a) => a.id === id)!;
    eq([ids(area("sales").observed), ids(area("sales").told), ids(area("sales").unknown)], [["r.leads", "r.proposals", "n.sold", "n.winRate", "n.replySpeed"], ["t.jobsPerMonth", "t.monthlySales", "c.salesPerJob"], ["u.leads"]], "sales: what JobFlex recorded and worked out; what the owner said and what code worked out from it; what is not known");
    eq([ids(area("cash").observed), ids(area("cash").told), ids(area("cash").unknown)], [["r.money", "n.invoiced", "n.collected", "n.owed"], ["t.q.terms"], ["u.cash"]], "cash: invoiced, collected and owed stay three facts, with how customers pay as told");
    eq([area("sales").confidence, area("cash").confidence, area("operations").confidence, area("profit").confidence, area("projects").confidence, area("resilience").confidence], ["records", "records", "words", "little", "little", "records"], "what each area stands on: records, the owner's words, or too little");
    ok(ids(area("operations").observed).includes("r.jobs") && area("operations").confidence === "words", "a count of nothing in JobFlex is not a record: the area stands on what was said");
    // BHA-01: reliable lead and invoice data but no costs.
    ok(area("profit").limit !== null && /Not known\. JobFlex does not hold the full cost of every job or your overhead/.test(area("profit").limit!) && !ids(area("profit").unknown).includes("u.profit") && ids(area("profit").unknown).includes("u.costs"), "BHA-01: with leads and invoices recorded and no costs, sales and cash stand on records and profit says what is kept is not known");
    ok(/not tied to where they came from/.test(area("marketing").limit ?? "") && area("sales").limit === null, "marketing says what JobFlex cannot tell yet; an area with no such limit says none");
    eq([area("sales").untold, area("team").untold, area("marketing").untold, area("resilience").untold, area("operations").untold], [["A typical job"], ["People", "Subcontractors"], ["Leads come from"], ["Area"], []], "what the owner has not told it yet is named, area by area");
    const set = assemble({ ...INPUT, told: TOLD.filter((t) => t.key !== "trades"), known: INPUT.known.map((k) => (k.id === "trades" ? { ...k, value: "Roofing", recorded: true } : k)) });
    ok(!frameOf(set).areas.find((a) => a.id === "resilience")!.untold.includes("Trade"), "a trade set in JobFlex is not asked for again");
    eq(frame.count, { told: 9, recorded: 10, calculated: 5, unknown: 12, trade: 0, file: 0 }, "how many facts of each kind the report shows");
    eq(frame.open.length, frame.areas.flatMap((a) => a.unknown).filter((f) => askFor(f)).length, "the unknowns the owner can answer with a tap are counted");
    const cash = area("cash").unknown.find((f) => f.id === "u.cash")!;
    ok(askFor(cash)?.topic === "cash" && askFor(cash)!.options.includes("Less than 2 weeks") && askFor(cash)!.options.at(-1) === NOT_SURE, "Add missing information: an unknown that is one of the Advisor's questions carries its tap answers, 'I'm not sure' among them");
    ok(askFor(area("profit").unknown.find((f) => f.id === "u.costs")!) === null && askFor(FACTS.find((f) => f.id === "t.crews")!) === null, "a number JobFlex does not hold is not something to tap in");
    // BHA-02: no growth intent needed.
    const steady = frameOf(assemble({ ...INPUT, goal: "understand", goalName: "Understand my business", told: TOLD.filter((t) => t.key !== "goal") }));
    ok(steady.areas.length === 8 && ids(steady.aims).includes("t.focus") && !ids(steady.aims).includes("t.goal"), "BHA-02: the report is the same eight areas for an owner who only wants to understand the business");
    const brandNew = frameOf(assemble({ ...INPUT, told: [], known: [{ id: "leads", label: "Leads", value: "0", recorded: true }], metrics: INPUT.metrics.map((m) => ({ ...m, value: null, count: null, label: "unknown" as const, caveats: ["Nothing recorded."] })), aging: { known: false, total: "$0", n: 0, late: null, note: "No invoice has been made in JobFlex." } }));
    ok(brandNew.areas.every((a) => a.confidence === "little"), "a brand-new account: every area says there is too little to say, and none is scored");
  }

  console.log("no score");
  {
    ok(Object.values(CONFIDENCE_WORD).every((w) => !/\d|score|grade|%/i.test(w)) && /This is not a score\./.test(CONFIDENCE_RULE), "how far an area can be trusted is said in words, by a stated rule — never a number, a grade or a percentage");
    const view = healthView(FACTS, trendsOf(raw(), raw(), null), "Nov 26, 4:00 AM PST", "Nov 20");
    ok(!/"(?:score|grade|rating|percent)"/.test(JSON.stringify(view)), "the report's view carries no score of any kind");
    eq([view.standing.records + view.standing.words + view.standing.little, view.standing], [8, { records: 4, words: 1, little: 3 }], "the one-screen summary: how many of the eight areas stand on what (sales, cash, team and what it leans on: records; operations: words; profit, jobs and marketing: too little)");
    eq([view.recordsAsOf, view.toldAsOf, view.canAnswer], ["Nov 26, 4:00 AM PST", "Nov 20", frame.open.length], "the as-of dates of the records and of what the owner told it, and how many things can be answered with a tap");
    ok(view.areas.every((a) => a.confidenceWord === CONFIDENCE_WORD[a.confidence]) && view.aims.length === 4, "each area wears its words; the aims come with it");
    eq(view.areas.find((a) => a.id === "profit")!.unknown.find((u) => u.id === "u.costs"), { id: "u.costs", name: "Costs recorded", why: "No cost has been recorded in JobFlex.", ask: null }, "an unknown JobFlex number comes with the reason it is not known");
  }

  console.log("this period against the one before");
  {
    let t = trendsOf(raw(), raw(), "2026-08-01T00:00:00.000Z");
    ok(t.shown.length === 0 && t.not.length === 0 && /do not yet reach back two periods of 90 days/.test(t.none ?? ""), "an account younger than two periods has no earlier period: nothing is compared, and the report says why");
    ok(trendsOf(raw(), raw(), null).none !== null, "…and so does an account whose start is not known");
    const before = raw({ accepted: { n: 9, beforeTax: 180000, tax: 0 }, invoiced: { n: 30, asked: 200000 }, collected: { n: 31, gross: 190000, refunded: 0 }, decided: { accepted: 9, declined: 11 }, replies: { leads: 80, minutes: Array.from({ length: 70 }, () => 300), waiting: 10 } });
    t = trendsOf(raw(), before, OLD);
    eq(t.shown.map((x) => `${x.id}:${x.area}:${x.direction}:${x.word}`), ["leads:sales:up:more", "sold:sales:up:more", "winRate:sales:down:lower", "replySpeed:sales:up:slower", "invoiced:cash:same:about the same", "collected:cash:down:less"], "each comparison sits in its area and says which way it went in that number's own words");
    const sold = t.shown.find((x) => x.id === "sold")!;
    eq([sold.now, sold.before], ["$240,000 — 11 proposals", "$180,000 — 9 proposals"], "both figures are shown with what they are made of");
    const win = t.shown.find((x) => x.id === "winRate")!;
    eq([win.now, win.before], ["28% — 11 of 40 answered", "45% — 9 of 20 answered"], "a win rate comes with its count in both periods");
    ok(t.shown.every((x) => !/%/.test(x.word)) && !/\d\s?%\s?(?:more|less|up|down|higher|lower)/.test(JSON.stringify(t.shown)), "no percentage change is given: two periods of records are not that exact");
    eq(trendLine(sold, t.periodNow, t.periodBefore), "Sold: $240,000 — 11 proposals in the last 90 days; $180,000 — 9 proposals in the 90 days before — more.", "a comparison as one sentence");
    eq(t.not.map((x) => x.id), ["costs"], "costs are not compared while they are entered on too few jobs — a rise in what is entered is not a rise in what was spent");
    // Too few records in one period.
    t = trendsOf(raw({ accepted: { n: 4, beforeTax: 90000, tax: 0 }, decided: { accepted: 4, declined: 5 } }), before, OLD);
    ok(!t.shown.some((x) => x.id === "sold" || x.id === "winRate") && /4 proposals in the last 90 days and 9 in the 90 days before: fewer than 5 in one of them\./.test(t.not.find((x) => x.id === "sold")?.why ?? "") && new RegExp(`fewer than ${WIN_RATE_MIN} in one of them`).test(t.not.find((x) => x.id === "winRate")?.why ?? ""), "a number with fewer than five records in either period — ten answered proposals for a win rate — is not compared, and the report says how many there were");
    ok(TREND_MIN === 5 && new RegExp(`at least ${TREND_MIN} records`).test(TREND_RULE) && /I give no percentage/.test(TREND_RULE) && /about the same/.test(TREND_RULE), "the rule is printed on the page as the code applies it");
    // Costs, when most started jobs carry one in both periods.
    const withCosts = (receipts: number) => raw({ costs: { receipts, crewPay: 0, project: 0, onReview: 0, jobsStarted: 10, jobsWithCost: 8 } });
    t = trendsOf(withCosts(50000), withCosts(30000), OLD);
    eq(t.shown.filter((x) => x.id === "costs").map((x) => `${x.area}:${x.now}:${x.word}`), ["profit:$50,000 — on 8 of 10 jobs started:more"], "costs are compared only when most started jobs carry a cost in both periods, and say on how many");
    // A faster reply is a smaller number.
    t = trendsOf(raw({ replies: { leads: 100, minutes: Array.from({ length: 90 }, () => 60), waiting: 10 } }), before, OLD);
    eq(t.shown.filter((x) => x.id === "replySpeed").map((x) => `${x.direction}:${x.word}:${x.now}`), ["down:faster:1 h — the middle of 90 replies"], "a shorter wait reads 'faster'");
    const view = healthView(FACTS, trendsOf(raw(), before, OLD), "now", null);
    eq([view.areas.find((a) => a.id === "sales")!.trends.length, view.areas.find((a) => a.id === "cash")!.trends.length, view.trends.shown, view.trends.not.length, view.toldAsOf], [4, 2, 6, 1, null], "the comparisons are shown inside their areas; what is not compared is listed with its reason");
  }

  console.log("the server side and the page");
  {
    const lib = code("src/lib/advisor/health.ts");
    ok(!/from "@\/lib\/db"|getOpenAI|server-only|fetch\(/.test(lib), "the report's frame is pure: no database, no model, no network");
    const server = code("src/lib/advisor/server.ts");
    ok(/readNumbers\(org, DEFAULT_WINDOW, new Date\(now\.getTime\(\) - DEFAULT_WINDOW \* DAY\)\)/.test(server) && /trendsOf\(nums90, before, raw\.company\.createdAt\)/.test(server), "the earlier period is the same read at an earlier moment, and the account's age decides whether there is one");
    ok(/const health = await loadHealth\(org, raw, nums90, facts90, now, past\)\.catch\(\(\) => null\);/.test(server) && /healthView\(facts90,/.test(server), "it stands on the same numbered facts as the advice, over the same 90 days; if it cannot be read the page still opens");
    const loadHealth = server.slice(server.indexOf("export async function loadHealth"));
    ok(!/\.(create|update|upsert|delete)\w*\(/.test(loadHealth), "reading the report writes nothing");
    ok(/findFirst\(\{ where: \{ organizationId: org, status: "CONFIRMED" \}, orderBy: \{ confirmedAt: "desc" \}/.test(code("src/lib/advisor/profile.ts")), "the as-of of what the owner told it is their latest confirmed fact, read by the company's id");
    eq([...ADVISOR_TABS].includes("health"), true, "the report is a tab of the full page");
    const page = code("src/components/v3/advisor/advisor-page.tsx");
    ok(/\{ id: "health", label: "Health report" \}/.test(page) && /<AdvisorHealth ratings=\{view\.ratings\} health=\{view\.health\}/.test(page) && /hidden=\{tab !== "health"\}/.test(page) && /onAnswer=\{answerQuestion\}/.test(page), "the page has the tab, and a tapped answer is kept by the same action as the Advisor's other questions");
    const ui = code("src/components/v3/advisor/advisor-health.tsx");
    ok(/\{HEALTH_INTRO\}/.test(ui) && /\{CONFIDENCE_RULE\}/.test(ui) && /\{TREND_RULE\}/.test(ui) && /\{ready \? HEALTH_NEXT : NOT_READY\}/.test(ui), "the page prints what the frame is, both rules, and what the reading is — or what is needed before one can be written");
    ok(/Discuss this with the Advisor/.test(ui) && /Add missing information/.test(ui) && /data-health-answer=\{o\}/.test(ui) && /onClick=\{\(\) => onAnswer\(u\.ask!\.topic, o\)\}/.test(ui), "UX-10: 'Discuss this with the Advisor', 'Add missing information', and answers that are tapped, not typed");
    ok(/<details className=\{s\.hArea\}/.test(ui) && /data-health-standing/.test(ui) && ui.indexOf("data-health-standing") < ui.indexOf("data-health-areas"), "a one-screen summary first; each area opens for its detail");
    ok(/Records as of \{health\.recordsAsOf\}/.test(ui) && /you last told me something on/.test(ui), "the as-of dates are on the page");
    ok(!/getOpenAI|@\/actions\//.test(ui) && /The facts carry no opinion and no score\./.test(HEALTH_INTRO) && /An AI writes that reading and code checks it against the facts above/.test(HEALTH_NEXT) && /part of the day's AI limit/.test(HEALTH_NEXT), "the frame itself asks no AI anything; the page says the reading is an AI's, checked by code, and costs part of the day's limit");
    ok(ADVISOR_STAGE.now >= 14 && ADVISOR_STAGE.of === 25, "stage 14 or later, of 25");
    ok(ADVISOR_TODAY.some((l) => /A Health report tab sorts every fact into eight areas/.test(l) && /it gives no score/.test(l)) && ADVISOR_TODAY.some((l) => /a new one is set beside the one before/.test(l)), "what works today says the report's frame, and that each report is set beside the one before");
  }

  console.log(failed.length ? `advisor-health: ${failed.length} of ${n} FAILED` : `advisor-health: ${n} checks ok`);
  process.exit(failed.length ? 1 : 0);
}

main();
