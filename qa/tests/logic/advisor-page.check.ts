// The Business Advisor, stage 12 part 2 (owner's prompt, 2026-11-23: FLOAT-01 "from a permitted job screen … a
// permission-scoped, evidence-based answer"; FLOAT-08 "when a record is not accessible, say it cannot verify the
// context rather than hallucinating"; guardrail 2 "only verified context adapters for the pages actually audited";
// "ask before assuming which record is meant"). lib/advisor/page is pure; pageServer, the action, the instructions
// and the button are read as text.
//
// Run: NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-page.check.ts

import fs from "node:fs";
import path from "node:path";
import { PAGE_OFFER, PAGE_UNREADABLE, cleanPage, jobFacts, pageKindIn, pageOf, proposalFacts, type JobRaw, type ProposalRaw } from "../../../src/lib/advisor/page";
import { money } from "../../../src/lib/advisor/numbers";
import { CASES, decisionSystem } from "../../../src/lib/advisor/decision";
import { numbersOf, statesProfit } from "../../../src/lib/advisor/snapshot";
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
const day = (d: number) => new Date(NOW.getTime() + d * 86_400_000).toISOString();
const ID = "cmwt4ct6k0004ns6x747sgcga";

function main() {
  // ── which pages it can read: two, audited ────────────────────────────────────
  {
    eq(pageOf(`/dashboard/jobs/${ID}`), { kind: "job", id: ID }, "a job's own page");
    eq(pageOf("/dashboard/manual-blueprint", `?proposal=${ID}`), { kind: "proposal", id: ID }, "a proposal, in the builder");
    for (const [p, q] of [["/dashboard/jobs", ""], ["/dashboard/jobs/new", ""], [`/dashboard/jobs/${ID}/edit`, ""], ["/dashboard/manual-blueprint", ""], ["/dashboard/manual-blueprint", "?proposal=new"], ["/dashboard/financials", ""], [`/dashboard/clients/${ID}`, ""], ["/dashboard/jobs/ABC", ""]] as const) eq(pageOf(p, q), null, `not a page it reads: ${p}${q}`);
    eq(cleanPage({ kind: "job", id: ID }), { kind: "job", id: ID }, "a page sent by the browser is checked…");
    for (const bad of [null, "job", { kind: "invoice", id: ID }, { kind: "job", id: "x" }, { kind: "job", id: `${ID}' OR 1=1` }]) eq(cleanPage(bad), null, `…and anything else is no page: ${JSON.stringify(bad)}`);
    ok(/You are on a job\. Tick below/.test(PAGE_OFFER("job")) && /never the client's name or address/.test(PAGE_OFFER("job")), "the offer says what it would read, and what it never reads");
    ok(/I can't read this job from JobFlex, so I won't guess anything about it/.test(PAGE_UNREADABLE("job")), "FLOAT-08: what it says when it cannot read it");
  }

  // ── a job's facts: status, dates, money — nothing about the client ───────────
  const job: JobRaw = {
    status: "IN_PROGRESS",
    startsAt: day(-5),
    endsAt: day(2),
    price: { total: 18500, status: "ACCEPTED" },
    changes: { approved: 1, approvedTotal: 1200, waiting: 1, waitingTotal: 800 },
    costs: { total: 9650, n: 4, byKind: [{ kind: "MATERIALS", amount: 7400 }, { kind: "Crew pay", amount: 2250 }], pending: 2 },
    billed: { invoiced: 9250, invoices: 2, collected: 5000, owed: 4250, late: 4250 },
  };
  {
    const f = jobFacts(job, money, NOW);
    const by = (id: string) => f.find((x) => x.id === id)?.text ?? "";
    eq(f.map((x) => x.id), ["p.kind", "p.status", "p.dates", "p.price", "p.changes", "p.costs", "p.billed"], "a job: what page, status, dates, price, change orders, costs, invoiced");
    ok(f.every((x) => x.label === "recorded"), "every one is JobFlex-recorded");
    eq(by("p.dates"), "Started 5 days ago; ends in 2 days", "dates in words, from today");
    eq(by("p.price"), "$18,500 on its proposal (accepted)", "the price is its proposal's total");
    eq(by("p.changes"), "1 approved, adding $1,200; 1 waiting for the client, $800", "change orders: approved and waiting, apart");
    ok(/^\$9,650 on 4 entries \(materials \$7,400, crew pay \$2,250\)$/.test(by("p.costs")) && /Crew pay or bills not entered are missing; 2 more waiting for review are not counted/.test(f.find((x) => x.id === "p.costs")?.note ?? ""), "costs: what was entered, by kind — and what is missing or waiting is said");
    eq(by("p.billed"), "Invoiced $9,250 on 2 invoices; collected $5,000; still owed $4,250, of which $4,250 is past its due date", "invoiced, collected and owed kept apart");
    ok(!f.some((x) => statesProfit(`${x.name}. ${x.text}. ${x.note ?? ""}`)) && !f.some((x) => /profit|margin/i.test(x.text)), "no profit or margin is worked out from the price and the costs");
    ok(numbersOf(f).money.includes(18500) && numbersOf(f).money.includes(9650), "its figures become ones an answer may use");
    const bare = jobFacts({ ...job, startsAt: null, endsAt: null, price: null, changes: { approved: 0, approvedTotal: 0, waiting: 0, waitingTotal: 0 }, costs: { total: 0, n: 0, byKind: [], pending: 0 }, billed: null }, money, NOW);
    eq(bare.map((x) => x.text).slice(2), ["No dates are set on it", "No proposal is linked to it, so JobFlex does not hold its price", "None", "No cost has been entered on this job"], "a bare job says what JobFlex does not hold — never zero for unknown");
    eq(pageKindIn(f), "job", "the page is read back from its facts");
  }

  // ── a proposal's facts ───────────────────────────────────────────────────────
  const prop: ProposalRaw = { status: "VIEWED", total: 24300, subtotal: 22500, taxTotal: 1800, discountTotal: 0, sentAt: day(-9), viewedAt: day(-2), viewCount: 3, acceptedAt: null, declinedAt: null, validUntil: day(6), markups: { materials: 20, labor: 15, overhead: 10 }, items: 7 };
  {
    const f = proposalFacts(prop, money, NOW);
    const by = (id: string) => f.find((x) => x.id === id)?.text ?? "";
    eq(f.map((x) => x.id), ["p.kind", "p.status", "p.total", "p.sent", "p.valid", "p.markups"], "a proposal: what page, status, total, sent and opened, good until, markups");
    eq(by("p.status"), "Opened by the client", "the status in plain words");
    eq(by("p.total"), "$24,300 with $1,800 tax", "the total and its tax");
    eq(by("p.sent"), "Sent 9 days ago; opened by the client 3 times, last 2 days ago", "sent and opened, in days");
    eq(by("p.valid"), "Expires in 6 days", "how long it is good for");
    ok(by("p.markups") === "materials 20%, labor 15%, overhead 10%" && /A markup on cost is not a margin on the price/.test(f.find((x) => x.id === "p.markups")?.note ?? ""), "markups on cost — said not to be a margin; a profit percentage is never taken from it");
    ok(proposalFacts({ ...prop, validUntil: day(-3) }, money, NOW).find((x) => x.id === "p.valid")?.text === "Expired 3 days ago", "an expired one says so");
    ok(proposalFacts({ ...prop, sentAt: null, viewCount: 0, viewedAt: null }, money, NOW).find((x) => x.id === "p.sent")?.text === "Not sent yet", "a draft: not sent yet");
    eq(pageKindIn(f), "proposal", "the page is read back from its facts");
  }

  // ── the server reads one record, inside the company, and nothing about the client ─
  {
    const srv = code("src/lib/advisor/pageServer.ts");
    ok(/^import "server-only";/.test(read("src/lib/advisor/pageServer.ts")), "server-only");
    ok(/db\.job\.findFirst\(\{ where: \{ id, organizationId: org \}/.test(srv) && /db\.proposal\.findFirst\(\{\s*where: \{ id, organizationId: org \}/.test(srv), "FLOAT-06/08: the record is found by its id AND this company — another company's id finds nothing");
    ok(/db\.proposal\.findFirst\(\{ where: \{ id: job\.proposalId, organizationId: org \}/.test(srv) && /db\.changeOrder\.findMany\(\{ where: \{ organizationId: org,/.test(srv) && /db\.invoice\.findMany\(\{ where: \{ organizationId: org, proposalId: job\.proposalId/.test(srv), "everything else it reads is this company's too (or hangs off the job it already found)");
    const selects = [...srv.matchAll(/select: \{([^}]*(?:\{[^}]*\}[^}]*)*)\}/g)].map((m) => m[1]).join(" ");
    ok(!/\b(name|title|address|notes|description|scopeOfWork|note|vendor|email|phone|reason|linesJson|client)\b\s*:/.test(selects), "no client, name, title, address, note or typed text is selected at all");
    ok(!/\b(create|update|upsert|delete)(Many)?\(/.test(srv), "it only reads");
  }

  // ── the action and the instructions ──────────────────────────────────────────
  {
    const act = code("src/actions/advisor.ts");
    const body = act.split("export async function askAdvisor")[1]?.split("\nexport ")[0] ?? "";
    ok(/const on = cleanPage\(page\);/.test(body) && /const pageFacts = on \? await readPageFacts\(g\.org, on, now\) : \[\];/.test(body) && /if \(on && !pageFacts\) return \{ ok: false, error: PAGE_UNREADABLE\(on\.kind\) \};/.test(body), "askAdvisor reads the page inside the company, and when it cannot, says so and answers nothing");
    ok(body.indexOf("readPageFacts") < body.indexOf("addMessage") && body.indexOf("readPageFacts") > body.indexOf("const g = await gate()"), "…after the lock, before anything is kept");
    ok(/\.\.\.\(pageFacts \?\? \[\]\)\];/.test(body), "its facts join the others on the one shared path, with the same checks");
    const sys = decisionSystem(CASES.noCash, false, "job");
    ok(/THE PAGE: the owner asked this from a job in JobFlex/.test(sys) && /The facts whose ids start with \[p\.\] are that one job/.test(sys) && /say so rather than guess/.test(sys) && /Never work out a profit or a margin from its price and its costs/.test(sys), "the model is told: the [p.] facts are that one job, nothing about it is guessed, no margin from price and costs");
    ok(!/THE PAGE/.test(decisionSystem(CASES.noCash)), "a general question gets no page instructions");
  }

  // ── the button: offered, never assumed ───────────────────────────────────────
  {
    const c = code("src/components/v3/advisor/advisor-launcher.tsx");
    ok(/const here = pageOf\(window\.location\.pathname, window\.location\.search\);/.test(c) && /if \(here\?\.id !== page\?\.id\) setUsePage\(false\);/.test(c) && /const \[usePage, setUsePage\] = useState\(false\);/.test(c), "the page is offered when the panel opens, unticked — and a different page is never ticked for you");
    ok(/askAdvisor\(words, spoken \? "voice" : "text", page && usePage \? page : null\)/.test(c), "it is sent only when ticked");
    ok(/data-advisor-use-page/.test(c) && /Ask about this \{PAGE_NAME\[page\.kind\]\}/.test(c) && /\{PAGE_OFFER\(page\.kind\)\}/.test(c), "the tick and what it means are on the panel");
    ok(/data-advisor-sheet-page=\{answer\.page\}/.test(c) && /data-ask-page=\{decision\.page\}/.test(code("src/components/v3/advisor/advisor-ask.tsx")), "the answer says it was about that record, on the panel and on the full page");
  }

  ok(ADVISOR_TODAY.some((l) => /Ask about this job/.test(l) && /never the client’s name or address/.test(l) && /says so instead of guessing/.test(l)), "what works today says: a job or a proposal, what is read, and the honest refusal");

  console.log(failed.length ? `advisor-page: ${failed.length} of ${n} FAILED` : `advisor-page: ${n} checks ok`);
  if (failed.length) process.exit(1);
}

main();
