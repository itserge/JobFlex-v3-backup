// The Business Advisor, stage 8 (owner's prompt, 2026-11-23: the "evidence registry" — "source links must resolve",
// "store small, lawful quotations", "build curator tools to add, update, retire and correct entries", "do not
// silently treat AI-generated summaries as original sources", "no fabricated citations"; lib/advisor/evidence,
// evidenceServer, actions/advisorEvidence): a source is one short exact quotation from a real page; it can be
// approved only after those words were found on that page; a person approves; nothing is deleted.
//   NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-evidence.check.ts
import fs from "node:fs";
import path from "node:path";
import { CHECK_BY_HAND, CHECK_FOUND, CHECK_NOT_FOUND, DOC_TYPES, EVIDENCE_CANDIDATES, EVIDENCE_TOPICS, EVIDENCE_TOPIC_NAME, GRADES, GRADE_WORD, QUOTE_MAX_WORDS, checkRefused, cleanSourceInput, htmlText, needsRecheck, quoteOnPage, reviewMonths, safeUrl, summarizeLibrary, whyNotApprove, wordsOf, type Source, type SourceInput } from "../../../src/lib/advisor/evidence";

let fails = 0;
let n = 0;
function ok(cond: unknown, what: string) {
  n++;
  if (!cond) { fails++; console.error(`  ✗ ${what}`); }
}
const eq = (a: unknown, b: unknown, what: string) => ok(JSON.stringify(a) === JSON.stringify(b), `${what} — got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`);

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
// Comments out — but only a block comment that starts its own line: the checker's Accept header holds "*/*".
const code = (rel: string) => read(rel).replace(/^[ \t]*\/\*[\s\S]*?\*\/[ \t]*$/gm, "").replace(/^\s*\/\/.*$/gm, "");

const P334 = EVIDENCE_CANDIDATES.find((c) => c.key === "irs-p334-net-profit")!;
const source = (over: Partial<Source> = {}): Source => ({ ...P334, id: "s1", status: "PROPOSED", checkedAt: null, checkOk: null, checkHow: null, checkNote: null, checkedBy: null, approvedBy: null, approvedAt: null, retiredAt: null, nextReviewAt: null, ...over });

function main() {
  // ── is the quotation on the page? ────────────────────────────────────────────
  {
    const page = "<html><head><style>p{color:red}</style><script>var x = 'net profit';</script></head><body><h2>Figuring Net Profit or Loss</h2><p>After figuring your business income and expenses, you are ready to figure the net profit or net loss from your business.&nbsp;You do this by subtracting business expenses from business income.</p></body></html>";
    const text = htmlText(page);
    ok(!/color:red|var x/.test(text) && /Figuring Net Profit or Loss/.test(text), "a page's visible words: styles and scripts are not words");
    ok(quoteOnPage(text, P334.quote), "the quotation is found on its page");
    ok(quoteOnPage("…“After figuring your business income and expenses,\n you are ready to figure the net profit — or net loss — from your business. You do this by subtracting business expenses from business income.”", P334.quote), "line breaks, dashes and quotation marks do not matter: the same words in the same order do");
    ok(!quoteOnPage(text.replace("subtracting business expenses", "subtracting all business expenses"), P334.quote), "one word added on the page: not the same quotation");
    ok(!quoteOnPage(text.replace("net loss", "loss"), P334.quote), "one word missing on the page: not the same quotation");
    ok(!quoteOnPage("You do this by subtracting business expenses from business income. After figuring your business income and expenses, you are ready to figure the net profit or net loss from your business.", P334.quote), "the same sentences in another order: not the same quotation");
    ok(!quoteOnPage(text, "net profit"), "two words are too few to count as a quotation");
    ok(quoteOnPage("Don&rsquo;t is read as don’t: Don't pay the full amount for the project up front.".replace("&rsquo;", "’"), "Don’t pay the full amount for the project up front."), "a curly apostrophe and a straight one are the same apostrophe");
    ok(quoteOnPage("Under the Act: • Advertising must be truthful and non‑deceptive; • Advertisers must have evidence to back up their claims; and • Advertisements cannot be unfair.", EVIDENCE_CANDIDATES.find((c) => c.key === "ftc-advertising-faq")!.quote), "a quotation that is three bullets on the page is found across them");
    ok(quoteOnPage("The rate of social security tax on taxable wages is 6.2% each for the employer and employee.", "The rate of social security tax on taxable wages is 6.2% each for the employer and employee.") && !quoteOnPage("The rate of social security tax on taxable wages is 6.5% each for the employer and employee.", "The rate of social security tax on taxable wages is 6.2% each for the employer and employee."), "a figure on the page must be the figure in the quotation");
    eq(wordsOf("Don’t pay $32.82 — or 70.0 percent — up-front."), ["don't", "pay", "32.82", "or", "70.0", "percent", "up", "front"], "how words are read");
    eq(htmlText("a &amp; b &lt;c&gt; &#8217;x&#x2019; &ldquo;q&rdquo;"), "a & b <c> ’x’ “q”", "entities are read");
  }

  // ── which addresses may be fetched ───────────────────────────────────────────
  {
    ok(safeUrl("https://www.irs.gov/publications/p334")?.hostname === "www.irs.gov" && safeUrl(" https://www.fdic.gov/x.pdf ") !== null, "a public https page");
    for (const bad of ["http://www.irs.gov/publications/p334", "https://127.0.0.1/admin", "https://10.0.0.5/", "https://[::1]/", "https://localhost/x", "https://intranet/x", "https://db.internal/x", "https://printer.local/x", "https://user:pw@irs.gov/", "https://irs.gov:8443/", "ftp://irs.gov/x", "file:///etc/passwd", "javascript:alert(1)", "irs.gov/p334", "", null, 42]) ok(safeUrl(bad) === null, `not fetched: ${JSON.stringify(bad)}`);
  }

  // ── what a curator may type ──────────────────────────────────────────────────
  {
    const good = cleanSourceInput(P334);
    ok(good.ok && good.input.key === P334.key && good.input.url === P334.url, "a complete source is taken");
    const bad = (over: Partial<Record<keyof SourceInput, unknown>>) => { const r = cleanSourceInput({ ...P334, ...over }); return r.ok ? "taken" : r.error; };
    ok(/Link must be a public https address|The link must be a public https address/.test(bad({ url: "http://www.irs.gov/p334" })), "a plain http link is refused, in words");
    ok(/over 60 words/.test(bad({ quote: Array.from({ length: 70 }, (_, i) => `w${i % 9}`).join(" ") })) && QUOTE_MAX_WORDS === 60, "a quotation over 60 words is refused: one passage, not a page");
    ok(/too short to be checked/.test(bad({ quote: "Net profit is income less expenses" })) || /Quotation/.test(bad({ quote: "Net profit" })), "a quotation too short to check is refused");
    ok(/Limits/.test(bad({ limits: "" })), "limits are required: a source must say where it stops");
    ok(/Licence/.test(bad({ license: "" })), "so is its licence");
    ok(/Short name/.test(bad({ key: "IRS P334!" })) && /Grade/.test(bad({ grade: "E" })) && /Topic/.test(bad({ topic: "weather" })) && /Kind of document/.test(bad({ docType: "Blog post" })), "a short name, a grade, a topic and a kind of document are each one of the known ones");
    ok(cleanSourceInput(null).ok === false && cleanSourceInput("a source").ok === false, "something that is not a source is refused");
    ok(!DOC_TYPES.some((t) => /blog|vendor|ai/i.test(t)), "a blog post, a vendor page or an AI summary is not a kind of document the library has");
    ok(needsRecheck(P334, { url: P334.url, quote: P334.quote.replace("net loss", "loss") }) && needsRecheck(P334, { url: "https://www.irs.gov/publications/p535", quote: P334.quote }), "a changed link or a changed word means what was checked was a different source");
    ok(!needsRecheck(P334, { url: P334.url, quote: `  ${P334.quote.replace(/\. /g, ".\n")}` }), "re-typing the same words with other spacing does not");
  }

  // ── a person approves, and only what was found on its page ───────────────────
  {
    ok(/has not been found on the page yet/.test(whyNotApprove(source()) ?? ""), "never checked: cannot be approved");
    ok(/has not been found on the page yet/.test(whyNotApprove(source({ checkOk: false, checkNote: CHECK_NOT_FOUND })) ?? ""), "checked and not found: cannot be approved");
    eq(whyNotApprove(source({ checkOk: true, checkHow: "auto", checkNote: CHECK_FOUND })), null, "found on its page by code: can be approved");
    eq(whyNotApprove(source({ checkOk: true, checkHow: "hand", checkNote: CHECK_BY_HAND })), null, "confirmed by hand where the site refuses automated reading: can be approved");
    eq(whyNotApprove(source({ status: "RETIRED", checkOk: true })), null, "a retired source that is checked can be approved again");
    ok(/already approved/.test(whyNotApprove(source({ status: "APPROVED", checkOk: true })) ?? ""), "an approved one is not approved twice");
    ok(/not a public https address/.test(whyNotApprove(source({ checkOk: true, url: "http://example.com/x" })) ?? ""), "nor one whose link is not a public page");
    ok(/refused an automated read \(it answered 403\)/.test(checkRefused(403)) && /confirm it by hand/.test(checkRefused(403)), "a site that refuses is said in words, with what to do");
    ok(/answered 404: the page may have moved or been removed/.test(checkRefused(404)) && /correct the link or retire the source/.test(checkRefused(404)) && !/refused/.test(checkRefused(404)), "a page that is gone is said to be gone, not to have refused");
  }

  // ── the researched candidates ────────────────────────────────────────────────
  {
    eq(EVIDENCE_CANDIDATES.length, 18, "eighteen candidates");
    eq(new Set(EVIDENCE_CANDIDATES.map((c) => c.key)).size, 18, "each with its own short name");
    eq(new Set(EVIDENCE_CANDIDATES.map((c) => c.url)).size, 18, "and its own link");
    for (const c of EVIDENCE_CANDIDATES) {
      const r = cleanSourceInput(c);
      ok(r.ok, `${c.key}: passes the same rules a curator's own entry does${r.ok ? "" : ` (${r.error})`}`);
      ok(wordsOf(c.quote).length <= 40, `${c.key}: its quotation is 40 words or fewer`);
      ok(c.limits.length > 25, `${c.key}: it says where it does not apply`);
    }
    eq(EVIDENCE_TOPICS.map((t) => EVIDENCE_CANDIDATES.filter((c) => c.topic === t).length), [3, 4, 4, 3, 4], "every topic has at least three");
    ok(EVIDENCE_CANDIDATES.every((c) => /\.gov$|^cfma\.org$|^www\.nahb\.org$|^www\.fedsmallbusiness\.org$/.test(new URL(c.url).hostname)), "all are government pages, the Federal Reserve Banks' survey site, or one of two trade bodies — no blog, no vendor");
    ok(/non-commercial/.test(EVIDENCE_CANDIDATES.find((c) => c.key === "fed-sbcs-2025-cash")!.note ?? ""), "the survey with a non-commercial licence carries a warning");
    ok(/not yet in effect/.test(EVIDENCE_CANDIDATES.find((c) => c.key === "dol-misclassification")!.note ?? "") && reviewMonths("dol-misclassification") === 2 && reviewMonths("irs-p334-net-profit") === 6, "the page whose rule is about to change is looked at again sooner");
    ok(/Single-family home builders only/.test(EVIDENCE_CANDIDATES.find((c) => c.key === "nahb-builder-margins-2025")!.appliesTo) && /Not remodelers/.test(EVIDENCE_CANDIDATES.find((c) => c.key === "nahb-builder-margins-2025")!.limits), "the builders' margins say they are builders' only");
    ok(/federal government contracts only/.test(EVIDENCE_CANDIDATES.find((c) => c.key === "far-52-243-4-changes")!.appliesTo) && EVIDENCE_CANDIDATES.find((c) => c.key === "far-52-243-4-changes")!.grade === "C", "the federal contract clause is graded as an example from another setting, and says so");
    eq([...GRADES], ["A", "B", "C", "D"], "the prompt's four grades");
    ok(/never|aid|promise/i.test(read("src/lib/advisor/evidence.ts").slice(0, 3000)) && GRADES.every((g) => GRADE_WORD[g].length > 8), "each grade is said in plain words");
  }

  // ── where the library stands ─────────────────────────────────────────────────
  {
    const list = [source({ topic: "profit", status: "APPROVED", checkOk: true }), source({ topic: "profit" }), source({ topic: "cash", checkOk: false }), source({ topic: "hiring", status: "RETIRED", checkOk: true })];
    const s = summarizeLibrary(list);
    eq([s.total, s.approved, s.proposed, s.retired, s.unchecked], [4, 1, 2, 1, 2], "counts by status, and how many live ones are not yet found on their page");
    eq(s.byTopic.find((t) => t.topic === "profit"), { topic: "profit", name: EVIDENCE_TOPIC_NAME.profit, approved: 1, total: 2 }, "by topic: approved of live");
    eq(s.thin, [EVIDENCE_TOPIC_NAME.cash, EVIDENCE_TOPIC_NAME.hiring, EVIDENCE_TOPIC_NAME.advertising, EVIDENCE_TOPIC_NAME.jobCosting], "the topics with no approved source are named: there the advice stays a reasoned view");
    eq(summarizeLibrary([]).thin.length, 5, "an empty library has no approved source anywhere");
  }

  // ── the server side ──────────────────────────────────────────────────────────
  {
    const srv = code("src/lib/advisor/evidenceServer.ts");
    ok(!/getOpenAI|anthropic|adviseFrom|writeSnapshot/i.test(srv), "no model is asked anything: finding words on a page is code's job");
    const writes = [...srv.matchAll(/db\.(\w+)\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/g)].map((m) => `${m[1]}.${m[2]}`);
    ok(writes.length >= 5 && writes.every((w) => w === "advisorSource.create" || w === "advisorSource.update"), `the library writes one table, its own, and deletes nothing (${[...new Set(writes)].join(", ")})`);
    ok(!/db\.(?!advisorSource)\w+\./.test(srv), "it reads no company's records");
    const check = srv.slice(srv.indexOf("export async function checkSource("), srv.indexOf("export async function confirmByHand("));
    ok(check.indexOf("safeUrl(row.url)") > 0 && check.indexOf("safeUrl(row.url)") < check.indexOf("await fetch(url"), "the link is checked to be a public https page before any request is made");
    ok(/if \(!safeUrl\(res\.url\)\) note = CHECK_UNREACHABLE;/.test(check), "…and again where a redirect ended");
    ok(/AbortSignal\.timeout\(25_000\)/.test(check) && /bytes\.byteLength > MAX_BYTES/.test(check), "a slow or huge page is given up on");
    ok(/ok = quoteOnPage\(text, row\.quote\);/.test(check) && /pdfTextOf\(bytes, 400\)/.test(check), "the words are looked for in the page's own text, a PDF included");
    ok(/disproved && row\.status === "APPROVED" \? \{ status: "PROPOSED", approvedBy: null, approvedAt: null \}/.test(check), "a page that no longer carries the quotation takes the approval away at once");
    ok(/const keepHand = !ok && !disproved && row\.checkOk === true && row\.checkHow === "hand";/.test(check), "a site that merely refuses a later automated read does not undo a confirmation by hand");
    ok(!/status: "APPROVED"/.test(check), "checking approves nothing");
    const approve = srv.slice(srv.indexOf("export async function approveSource("), srv.indexOf("export async function retireSource("));
    ok(approve.indexOf("whyNotApprove(toSource(row))") > 0 && approve.indexOf("whyNotApprove(toSource(row))") < approve.indexOf('status: "APPROVED"'), "approval asks the rule first");
    const save = srv.slice(srv.indexOf("export async function saveSource("), srv.indexOf("const MAX_BYTES"));
    ok(/const reset = needsRecheck\(before, input\);/.test(save) && /checkedAt: null, checkOk: null, checkHow: null, checkNote: null, checkedBy: null, approvedBy: null, approvedAt: null/.test(save), "correcting the link or the quotation clears the check and the approval");
    ok(/if \(have\.has\(c\.key\)\) continue;/.test(srv) && /status: "PROPOSED", addedBy: by/.test(srv), "loading the candidates adds the missing ones as proposals and leaves a row already there exactly as it is");
    ok(/where: \{ status: "APPROVED" \}/.test(srv.slice(srv.indexOf("export async function approvedSources("), srv.indexOf("export async function missingCandidates("))), "the Advisor is handed approved sources only");
    const act = code("src/actions/advisorEvidence.ts");
    const exported = [...act.matchAll(/export async function (\w+)\(/g)].map((m) => m[1]);
    eq(exported, ["loadAdvisorCandidates", "saveAdvisorSource", "checkAdvisorSource", "confirmAdvisorSourceByHand", "approveAdvisorSource", "retireAdvisorSource"], "six actions: add the candidates, add or correct, check, confirm by hand, approve, retire");
    for (const name of exported) {
      const body = act.slice(act.indexOf(`export async function ${name}(`));
      ok(body.indexOf("const a = await admin();") > 0 && body.indexOf("const a = await admin();") < body.indexOf("try {"), `${name} asks for a platform admin before anything else`);
    }
    ok((act.match(/await logAdvisorChange\(a\.by,/g) ?? []).length === 5, "every change to the library is written to the Advisor's log, with who made it");
    const page = code("src/app/(admin)/admin/advisor/evidence/page.tsx");
    ok(page.indexOf("await requirePlatformAdmin();") > 0 && page.indexOf("await requirePlatformAdmin();") < page.indexOf("listSources()"), "the page guards itself before it reads anything");
    const view = code("src/components/v3/admin-advisor/advisor-evidence.tsx");
    ok(/target="_blank" rel="noopener noreferrer"/.test(view) && /data-source-quote/.test(view) && /<dt>Limits<\/dt>/.test(view) && /<dt>Licence<\/dt>/.test(view), "each source shows its link, its exact quotation, its limits and its licence");
    ok(/disabled=\{busy !== null \|\| blocked !== null\}/.test(view), "Approve cannot be pressed until the quotation was found");
    ok(/A summary written by an AI is not a source/.test(view), "the page says an AI's summary is not a source");
    ok(/data-advisor-open-evidence/.test(read("src/components/v3/admin-advisor/advisor-admin.tsx")), "Admin → Business Advisor links to the library");
    const schema = read("prisma/schema.prisma");
    const model = schema.slice(schema.indexOf("model AdvisorSource {"), schema.indexOf("}", schema.indexOf("model AdvisorSource {")));
    ok(/key\s+String\s+@unique/.test(model) && !/organizationId|@relation/.test(model), "the table is JobFlex's own: a unique short name, no company and no link to one");
    const sql = read("prisma/sql/prod-2026-11-24-advisor-sources.sql");
    ok(/^BEGIN;/m.test(sql) && /^COMMIT;/m.test(sql) && (sql.match(/CREATE TABLE IF NOT EXISTS/g) ?? []).length === 1 && !/DROP|ALTER TABLE|INSERT|DELETE|UPDATE/.test(sql), "the production SQL adds the one table, can be run again, and touches nothing else");
  }

  console.log(fails ? `advisor-evidence: ${fails} of ${n} FAILED` : `advisor-evidence: ${n} checks ok`);
  process.exit(fails ? 1 : 0);
}

main();
