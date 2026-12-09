// THE COMPANY'S PAPERS FOR ITS PROPOSALS — the rules, checked (lib/companyDocs/shared, 2026-12-08): what a file's
// name says it is, the name the client reads, which files are taken, which papers one proposal carries, and the
// words the client's page uses.
//   npx tsx --tsconfig tsconfig.json qa/tests/logic/proposal-documents.check.ts
import {
  COMPANY_DOC_MAX_BYTES,
  attachedDocs,
  companyDocFolder,
  companyDocNameOf,
  companyDocPathname,
  companyDocRefusal,
  companyDocTag,
  companyDocTypeOf,
  docNamesLine,
  guessCompanyDocKind,
  isSettledStatus,
  opensInBrowser,
  papersTitle,
  parseAcceptedDocs,
  parseDocIds,
  proposalDocHref,
  safeCompanyDocFile,
  sortCompanyDocs,
} from "../../../src/lib/companyDocs/shared";

let bad = 0;
let good = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  else good++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${JSON.stringify(extra)}`}`);
};

// ── a file's name says what it is ──
const kinds: Array<[string, string]> = [
  ["Acme_Warranty_2026.pdf", "WARRANTY"],
  ["Warranty terms.pdf", "WARRANTY"],
  ["5-year workmanship guarantee.PDF", "WARRANTY"],
  ["Terms and Conditions.pdf", "TERMS"],
  ["T&C.docx", "TERMS"],
  ["Customer agreement v3.pdf", "TERMS"],
  ["cancellation-policy.docx", "POLICY"],
  ["Refund policy.pdf", "POLICY"],
  ["Privacy.pdf", "POLICY"],
  ["scan0001.pdf", "OTHER"],
  ["License and insurance.pdf", "OTHER"],
  // a word inside another word is not that word
  ["Determination letter.pdf", "OTHER"],
];
for (const [file, kind] of kinds) check(`"${file}" reads as ${kind}`, guessCompanyDocKind(file) === kind, guessCompanyDocKind(file));

// ── the name the client reads ──
check("the name comes off the file's own, tidied", companyDocNameOf("Acme_Warranty_2026.pdf") === "Acme Warranty 2026" && companyDocNameOf("cancellation-policy.docx") === "Cancellation policy", [companyDocNameOf("Acme_Warranty_2026.pdf"), companyDocNameOf("cancellation-policy.docx")]);
check("a file named nothing useful takes its kind's name", companyDocNameOf("scan0001.pdf") === "Other document" && companyDocNameOf("document (2).pdf", "TERMS") === "Terms & conditions" && companyDocNameOf("", "WARRANTY") === "Warranty", [companyDocNameOf("scan0001.pdf"), companyDocNameOf("document (2).pdf", "TERMS")]);
check("a long name is cut to what a row holds", companyDocNameOf(`${"Very long name ".repeat(12)}.pdf`).length <= 80);

// ── which files are taken ──
check("a PDF, a picture and a Word file are taken — by type, or by ending when the browser names none", companyDocTypeOf("application/pdf", "x") === "application/pdf" && companyDocTypeOf("", "a.DOCX")?.includes("wordprocessingml") === true && companyDocTypeOf("application/octet-stream", "a.png") === "image/png" && companyDocTypeOf("image/jpg", "a") === "image/jpeg");
check("anything else is not — and an ending cannot dress up a type that was named", companyDocTypeOf("text/plain", "notes.txt") === null && companyDocTypeOf("text/html", "page.pdf") === null && companyDocTypeOf("", "run.exe") === null);
check("the refusals are in plain words", /PDF, a Word file or a picture/.test(companyDocRefusal("notes.txt", "text/plain", 10) ?? "") && /empty/.test(companyDocRefusal("a.pdf", "application/pdf", 0) ?? "") && /limit is 25 MB/.test(companyDocRefusal("a.pdf", "application/pdf", COMPANY_DOC_MAX_BYTES + 1) ?? "") && companyDocRefusal("a.pdf", "application/pdf", 5000) === null);
check("the tags and what opens in the browser", companyDocTag("application/pdf") === "PDF" && companyDocTag("image/jpeg") === "JPG" && companyDocTag("application/msword") === "WORD" && opensInBrowser("application/pdf") && opensInBrowser("image/png") && !opensInBrowser("application/msword"));
check("a stored file sits in the company's own folder under a safe name", companyDocPathname("org1", "Acme Warranty (2026).pdf", "application/pdf", 5).startsWith(`${companyDocFolder("org1")}5-Acme-Warranty-2026`) && safeCompanyDocFile("../../etc/passwd", "application/pdf") === "..-..-etc-passwd.pdf" && !safeCompanyDocFile("a/b\\c.pdf", "application/pdf").includes("/"), [companyDocPathname("org1", "Acme Warranty (2026).pdf", "application/pdf", 5), safeCompanyDocFile("../../etc/passwd", "application/pdf")]);

// ── which papers one proposal carries ──
const all = [
  { id: "t", kind: "TERMS" as const, name: "Terms", attachDefault: true, removed: false },
  { id: "w", kind: "WARRANTY" as const, name: "Warranty", attachDefault: true, removed: false },
  { id: "p", kind: "POLICY" as const, name: "Policy", attachDefault: false, removed: false },
  { id: "x", kind: "OTHER" as const, name: "Old terms", attachDefault: true, removed: true },
];
const ids = (rows: Array<{ id: string }>) => rows.map((r) => r.id).join();
check("with no ticks of its own, a proposal carries what goes with every proposal — never a removed paper", ids(attachedDocs(all, null)) === "t,w", ids(attachedDocs(all, null)));
check("with its own ticks, exactly those — a paper off the usual set included, a removed one still not", ids(attachedDocs(all, ["p", "t", "x", "nope"])) === "t,p", ids(attachedDocs(all, ["p", "t", "x", "nope"])));
check("its own empty set means none", ids(attachedDocs(all, [])) === "");
check("the stored ticks read back; anything unreadable means the usual set", parseDocIds('["a","b","a"]')?.join() === "a,b" && parseDocIds(null) === null && parseDocIds("{oops") === null && parseDocIds('{"a":1}') === null && parseDocIds('["ok","bad id!",5]')?.join() === "ok");
check("what was agreed to reads back by name and kind", parseAcceptedDocs('[{"id":"t","name":"Terms","kind":"TERMS","fileName":"t.pdf","contentType":"application/pdf","bytes":10},{"nope":1}]')?.map((d) => `${d.name}:${d.kind}`).join() === "Terms:TERMS" && parseAcceptedDocs(null) === null);
check("accepted, finished and paid are settled; sent, viewed and declined are not", ["ACCEPTED", "COMPLETED", "PAID"].every(isSettledStatus) && !["DRAFT", "SENT", "VIEWED", "DECLINED", "ARCHIVED", null].some((s) => isSettledStatus(s)));
check("the list reads terms, warranty, policies, the rest", ids(sortCompanyDocs([all[2], all[3], all[1], all[0]])) === "t,w,p,x");

// ── the words the client's page uses ──
check("the heading follows what is there", papersTitle(["TERMS"]) === "Terms & conditions" && papersTitle(["WARRANTY"]) === "Warranty" && papersTitle(["POLICY", "POLICY"]) === "Policies" && papersTitle(["WARRANTY", "TERMS"]) === "Terms & warranty" && papersTitle(["TERMS", "WARRANTY", "POLICY"]) === "Terms, warranty & policies" && papersTitle(["OTHER"]) === "Documents" && papersTitle(["TERMS", "OTHER"]) === "Terms & documents", [papersTitle(["TERMS", "OTHER"]), papersTitle(["POLICY", "POLICY"])]);
check("names are joined the way a sentence reads", docNamesLine(["A"]) === "A" && docNamesLine(["A", "B"]) === "A and B" && docNamesLine(["A", "B", "C"]) === "A, B and C" && docNamesLine([]) === "");
check("the client's link names the proposal and the paper", proposalDocHref("pub-1", "doc1") === "/api/public-quote/pub-1/document/doc1" && proposalDocHref("pub-1", "doc1", true).endsWith("?download=1"));

console.log(`\n${good} ok, ${bad} failed`);
process.exit(bad ? 1 : 0);
