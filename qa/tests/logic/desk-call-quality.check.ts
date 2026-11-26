// A QUALITY CHECK ON EVERY CALL — the rules (2026-11-26; lib/aiDesk/callQuality). The AI desk audit of 2026-11-24:
// "visible quality checks". Until now the only checks of how the desk talked were JobFlex's own practice calls. Here:
// which checks apply to which call, when each passes or is missed, what a missed one tells the team to do, the voice
// server's counts read back clean, the words, and where it is wired (worked out once as a call ends, shown on both
// Calls screens, counted on Reports). Free: no AI reads the call for this.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/desk-call-quality.check.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { callQuality, cleanHeard, cleanQuality, qualityWords, TOO_MANY_CUT_INS, type QualityFacts } from "../../../src/lib/aiDesk/callQuality";
import { deskReportNotes, EMPTY_DESK_REPORT, tallyDeskCalls, type ReportCall } from "../../../src/lib/aiDesk/callsReport";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
};

const HELLO = "Hello, it's Cedar Ridge Builders on a recorded line. How can I help you?";
const good = { name: "Dana Lee", job: "Closet shelves", address: "12 Pine St, Bothell WA" };
const facts = (o: Partial<QualityFacts> = {}): QualityFacts => ({ direction: "INBOUND", kind: "message", firstDeskLine: HELLO, lead: good, visitAddress: null, interruptions: 0, error: null, ...o });
const keys = (q: ReturnType<typeof callQuality>) => q.checks.map((c) => `${c.key}:${c.ok ? "ok" : "MISS"}`).join(" ");

// ── which checks apply ──
let q = callQuality(facts());
check("a message: the hello, the name, the job, nothing left unwritten, short answers — no address check", keys(q) === "recorded:ok name:ok job:ok next:ok listened:ok", keys(q));
check("…all passed, said as that", q.passed === 5 && q.total === 5 && qualityWords(q) === "All 5 checks passed", qualityWords(q));
q = callQuality(facts({ kind: "booked", visitAddress: "12 Pine St" }));
check("a booking: the address is checked too", keys(q) === "recorded:ok name:ok job:ok address:ok next:ok listened:ok", keys(q));
q = callQuality(facts({ kind: "no-time" }));
check("wanted a visit, none booked: the address is checked (from the lead)", keys(q) === "recorded:ok name:ok job:ok address:ok next:ok listened:ok", keys(q));
q = callQuality(facts({ kind: "answered", lead: null }));
check("a question answered: only the hello, the promise and short answers — no name, job or address asked of it", keys(q) === "recorded:ok next:ok listened:ok", keys(q));
q = callQuality(facts({ kind: "transfer", lead: null }));
check("handed to a person: the same three", keys(q) === "recorded:ok next:ok listened:ok", keys(q));
q = callQuality(facts({ kind: "call-back" }));
check("a call back of the desk's own: name and job, no address", keys(q) === "recorded:ok name:ok job:ok next:ok listened:ok", keys(q));
check("nobody spoke: nothing to check", callQuality(facts({ kind: "silent" })).total === 0 && qualityWords(callQuality(facts({ kind: "silent" }))) === "");
check("the desk's own call that reached nobody: nothing to check", callQuality(facts({ kind: "missed", direction: "OUTBOUND" })).total === 0);
q = callQuality(facts({ kind: "talked", direction: "OUTBOUND", lead: null }));
check("the desk's own call that talked: the hello and short answers — 'wrote down what it promised' is about callers who rang in", keys(q) === "recorded:ok listened:ok", keys(q));
q = callQuality(facts({ kind: "failed", error: "session never opened" }));
check("the desk could not take the call: that one check, missed, with what to do", keys(q) === "answered:MISS" && /could not start \(session never opened\)/.test(q.checks[0].words) && /Call them back\./.test(q.checks[0].words), q.checks[0]);

// ── when each is missed ──
q = callQuality(facts({ firstDeskLine: "Hello, Cedar Ridge Builders. How can I help you?" }));
check("a hello that does not say 'recorded': missed, and where to fix it", q.checks.find((c) => c.key === "recorded")?.ok === false && /AI desk setup → Your business/.test(q.checks.find((c) => c.key === "recorded")?.words ?? ""));
check("'this call is being recorded' and 'a recorded line' both pass", callQuality(facts({ firstDeskLine: "This call is being recorded. Thanks for calling." })).checks[0].ok && callQuality(facts({ firstDeskLine: "Hi — you've reached us on a recording line." })).checks[0].ok);
check("the desk said nothing at all: the hello is not checked", !callQuality(facts({ firstDeskLine: null })).checks.some((c) => c.key === "recorded"));
q = callQuality(facts({ lead: { name: "+14255550100", job: null, address: null } }));
check("a lead named by its number, with no job: name and job missed, each with what to do", q.checks.find((c) => c.key === "name")?.ok === false && q.checks.find((c) => c.key === "job")?.ok === false && /Ask for it when you call them back/.test(q.checks.find((c) => c.key === "name")?.words ?? ""));
check("'Caller' is no name", callQuality(facts({ lead: { ...good, name: "Caller" } })).checks.find((c) => c.key === "name")?.ok === false);
check("no lead at all on a message: name and job missed", callQuality(facts({ lead: null })).checks.filter((c) => !c.ok).map((c) => c.key).join() === "name,job");
q = callQuality(facts({ kind: "booked", lead: { ...good, address: null }, visitAddress: null }));
check("a visit booked with no address: missed — confirm it before anyone drives out", q.checks.find((c) => c.key === "address")?.ok === false && /before anyone drives out/.test(q.checks.find((c) => c.key === "address")?.words ?? ""));
check("…the booking's own address is enough", callQuality(facts({ kind: "booked", lead: { ...good, address: null }, visitAddress: "500 Main St" })).checks.find((c) => c.key === "address")?.ok === true);
check("an address of spaces is no address", callQuality(facts({ kind: "no-time", lead: { ...good, address: "   " } })).checks.find((c) => c.key === "address")?.ok === false);
q = callQuality(facts({ kind: "promised" }));
check("told the caller someone would call and wrote nothing down: missed, and the team is told to call", q.checks.find((c) => c.key === "next")?.ok === false && /call them\.$/.test(q.checks.find((c) => c.key === "next")?.words ?? ""));
q = callQuality(facts({ interruptions: TOO_MANY_CUT_INS }));
check(`the caller cut in ${TOO_MANY_CUT_INS} times: answers may be running long`, q.checks.find((c) => c.key === "listened")?.ok === false && new RegExp(`cut in ${TOO_MANY_CUT_INS} times`).test(q.checks.find((c) => c.key === "listened")?.words ?? ""));
check(`…${TOO_MANY_CUT_INS - 1} times is fine`, callQuality(facts({ interruptions: TOO_MANY_CUT_INS - 1 })).checks.find((c) => c.key === "listened")?.ok === true);
check("not counted (an older voice server): not checked", !callQuality(facts({ interruptions: null })).checks.some((c) => c.key === "listened"));
q = callQuality(facts({ firstDeskLine: "Hi there", lead: null, interruptions: 5 }));
check("several missed: the count says so", qualityWords(q) === "1 of 5 checks passed" && q.passed === 1, qualityWords(q));
check("a passed check carries no words, a missed one always does", callQuality(facts()).checks.every((c) => c.words === "") && q.checks.filter((c) => !c.ok).every((c) => c.words.length > 20));

// ── read back clean ──
const kept = JSON.parse(JSON.stringify(callQuality(facts({ kind: "promised", interruptions: 4 }))));
const back = cleanQuality(kept);
check("what is kept beside the call is read back the same", JSON.stringify(back) === JSON.stringify(kept), back);
check("junk is dropped, and the count follows what is left", JSON.stringify(cleanQuality({ checks: [{ key: "name", ok: true, label: "Got the caller's name", words: "" }, { key: "nope", ok: false }, { key: "job" }, 7] })) === JSON.stringify({ checks: [{ key: "name", label: "Got the caller's name", ok: true, words: "" }], passed: 1, total: 1 }));
check("no row, or not an object: nothing", cleanQuality(null) === null && cleanQuality("x") === null && cleanQuality({}) === null);
check("the voice server's counts, read back clean", JSON.stringify(cleanHeard({ interruptions: 4.4, nudges: 1, late: -3, ignored: "x", extra: 9 })) === JSON.stringify({ interruptions: 4, nudges: 1, late: 0, ignored: 0 }));
check("…and none when it sent none", cleanHeard(undefined) === null && cleanHeard({ nudges: 2 }) === null);

// ── on Reports ──
const D = new Date(Date.UTC(2026, 10, 20, 12));
const rc = (o: Partial<ReportCall>): ReportCall => ({ startedAt: D, direction: "INBOUND", seconds: 60, kind: "message", leadId: null, test: false, quality: null, ...o });
let r = tallyDeskCalls([rc({ quality: { passed: 5, total: 5 } }), rc({ quality: { passed: 3, total: 5 } }), rc({ quality: { passed: 0, total: 0 } }), rc({ quality: null }), rc({ quality: { passed: 1, total: 4 }, test: true }), rc({ direction: "OUTBOUND", kind: "talked", quality: { passed: 1, total: 2 } })], new Date(0));
check("Reports: answered calls with a check, and how many missed something — tests and the desk's own calls left out", r.checked === 2 && r.flagged === 1, [r.checked, r.flagged]);
check("…in the notes", deskReportNotes(r).includes("Quality: 1 of 2 calls checked missed something"), deskReportNotes(r));
r = tallyDeskCalls([rc({ quality: { passed: 4, total: 4 } })], new Date(0));
check("…all passed, said as that", deskReportNotes(r).includes("Quality: all 1 call checked passed"), deskReportNotes(r));
check("…no checks yet: no quality note", !deskReportNotes({ ...EMPTY_DESK_REPORT, calls: 3, leads: 1, minutes: 4 }).some((n) => /Quality/.test(n)));

// ── where it is wired ──
const src = (p: string) => readFileSync(join(__dirname, "../../../src", p), "utf8");
const live = src("lib/aiDesk/liveCall.ts");
check("worked out once as the call ends, and kept beside it with the voice server's counts", /facts\.quality = await qualityOf\(t, /.test(live) && /heard: cleanHeard\(input\.heard\)/.test(live) && /firstDeskLine: first \? first\.text : null/.test(live) && /db\.booking\.findFirst\(\{ where: \{ appointmentId: facts\.appointmentId/.test(live));
check("the call's end now passes the voice server's counts on", /heard: r\.body\.heard/.test(src("app/api/desk/call-end/route.ts")));
check("no AI model reads the call for it", !/getOpenAI|askJson|chat\.completions/.test(src("lib/aiDesk/callQuality.ts")));
check("both Calls screens show it", /data-sheet-quality/.test(src("components/v3/phone-blueprint/phone-behavior.ts")) && /data-call-quality/.test(src("app/(mobile)/mobile-phone-v2/mobile-phone.tsx")) && /quality: cleanQuality\(o\.quality\)/.test(src("app/dashboard/phone/load-phone.ts")));
check("Reports counts it, and both exports carry it", /quality: q \? \{ passed: q\.passed, total: q\.total \} : null/.test(src("lib/aiDesk/callsReportServer.ts")) && /Calls with a quality check/.test(src("components/v3/reports-blueprint/reports-behavior.ts")) && /Calls with a quality check/.test(src("app/(mobile)/mobile-reports-v2/reports-data.ts")));
check("the handbook tells support about it", /Quality check/.test(src("lib/support/handbook.ts")) && /Kept its answers short/.test(src("lib/support/handbook.ts")));

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
