// THE DESK'S CALLS IN REPORTS, AND TEST CALLS — the rules (2026-11-26; lib/aiDesk/callsReport). The AI desk audit of
// 2026-11-24: "calls in the Reports funnel, tests apart". The owner's two answers: a call is a test by itself when it
// comes from the team's own number, and anyone can mark or unmark one by hand ("Automatic + a button"); a test call is
// tagged and left out of Reports and changes nothing else ("Nothing else"). Here: what is a test, the tally Reports
// draws — every answered call on exactly one line, tests in none of them — the card's rows and notes, and where it is
// wired (and that a test call still makes its lead and gets its reminders).
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/desk-calls-report.check.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { callTest, callTestWords, deskReportNotes, deskReportRows, EMPTY_DESK_REPORT, parseTestMark, tallyDeskCalls, type ReportCall } from "../../../src/lib/aiDesk/callsReport";
import type { CallResultKind } from "../../../src/lib/aiDesk/callResult";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
};

// ── what is a test call ──
check("an ordinary call is not a test", JSON.stringify(callTest(null, false)) === JSON.stringify({ on: false, by: null }));
check("a call from a team number is a test by itself", JSON.stringify(callTest(null, true)) === JSON.stringify({ on: true, by: "team" }));
check("a mark by hand wins: a team call marked 'not a test' counts as real", JSON.stringify(callTest(false, true)) === JSON.stringify({ on: false, by: "hand" }));
check("…and a customer's call marked by hand is a test", JSON.stringify(callTest(true, false)) === JSON.stringify({ on: true, by: "hand" }));
check("no mark stored is no mark", callTest(undefined, false).on === false && callTest(undefined, true).by === "team");
check("the stored mark: 1 a test, 0 not, anything else nothing", parseTestMark("1") === true && parseTestMark("0") === false && parseTestMark("") === null && parseTestMark(null) === null && parseTestMark("yes") === null);
check("the sheet says why a team call is a test, and that nothing else changes", /came from one of your team's numbers/.test(callTestWords({ on: true, by: "team" })) && /left out of Reports; everything else about the call is the same/.test(callTestWords({ on: true, by: "team" })));
check("…a test marked by hand", callTestWords({ on: true, by: "hand" }) === "Marked as a test. Test calls are left out of Reports; everything else about the call is the same.");
check("…a team call counted as real by hand", /Marked as a real call by hand — it counts in Reports\./.test(callTestWords({ on: false, by: "hand" })));
check("…and nothing for an ordinary call", callTestWords({ on: false, by: null }) === "");

// ── the tally ──
const D = (day: number, hour = 12) => new Date(Date.UTC(2026, 10, day, hour));
let n = 0;
const call = (kind: CallResultKind, o: Partial<ReportCall> = {}): ReportCall => ({ startedAt: D(20), direction: "INBOUND", seconds: 120, kind, leadId: `lead-${++n}`, test: false, ...o });
const calls: ReportCall[] = [
  call("booked"),
  call("booked", { leadId: "same" }),
  call("message", { leadId: "same" }),
  call("promised"),
  call("no-time"),
  call("call-back"),
  call("answered", { leadId: null }),
  call("transfer", { leadId: null }),
  call("silent", { leadId: null, seconds: 6 }),
  call("failed", { leadId: null, seconds: 0 }),
  call("booked", { test: true }),
  call("message", { test: true, direction: "INBOUND" }),
  call("talked", { direction: "OUTBOUND", seconds: 60 }),
  call("missed", { direction: "OUTBOUND", seconds: 20 }),
  call("booked", { direction: "OUTBOUND", seconds: 180 }),
  call("booked", { startedAt: D(1) }),
];
const r = tallyDeskCalls(calls, D(10));
check("calls answered: the inbound ones in the range, tests left out", r.calls === 10, r.calls);
check("booked, messages (a promised call back with them), wanted a visit, call backs", r.booked === 2 && r.message === 2 && r.wanted === 1 && r.callBack === 1, r);
check("answered (handed over with them), and no conversation (silent, could not take it)", r.answered === 2 && r.none === 2, r);
check("every answered call is on exactly one line", r.booked + r.message + r.wanted + r.callBack + r.answered + r.none === r.calls);
check("leads: the different leads those calls are on — one person who called twice is one", r.leads === 5, r.leads);
check("the desk's own calls: placed, and how many reached the person", r.placed === 3 && r.reached === 2, [r.placed, r.reached]);
check("tests are counted as tests and in nothing else", r.tests === 2);
check("minutes: both ways, tests left out, rounded", r.minutes === Math.round((120 * 8 + 6 + 0 + 60 + 20 + 180) / 60), r.minutes);
check("a call from before the range is not in it", tallyDeskCalls(calls, D(10)).booked === 2 && tallyDeskCalls(calls, D(1)).booked === 3);
check("no calls: all zeros", JSON.stringify(tallyDeskCalls([], D(1))) === JSON.stringify(EMPTY_DESK_REPORT));
check("only tests: nothing answered, the tests named", tallyDeskCalls([call("booked", { test: true })], D(1)).calls === 0 && tallyDeskCalls([call("booked", { test: true })], D(1)).tests === 1 && tallyDeskCalls([call("booked", { test: true })], D(1)).minutes === 0);
check("a test of the desk's own calling is a test too", tallyDeskCalls([call("talked", { direction: "OUTBOUND", test: true })], D(1)).placed === 0 && tallyDeskCalls([call("talked", { direction: "OUTBOUND", test: true })], D(1)).tests === 1);

// ── the card ──
const rows = deskReportRows(r);
check("the card's lines, in order, with their counts", rows.map((x) => `${x.key}:${x.count}`).join(" ") === "booked:2 message:2 wanted:1 callBack:1 answered:2 none:2", rows.map((x) => `${x.key}:${x.count}`));
check("…in plain words", rows.map((x) => x.label).join(" | ") === "Booked a visit | Took a message | Wanted a visit — not booked | Set a call back | Answered — nothing more needed | No conversation");
check("the lines add up to the calls answered", rows.reduce((a, x) => a + x.count, 0) === r.calls);
const notes = deskReportNotes(r);
check("the notes: leads, the desk's own calls, minutes, tests left out", JSON.stringify(notes) === JSON.stringify(["5 leads from these calls", "The desk placed 3 calls itself and reached 2", `${r.minutes} minutes on the line`, "2 test calls left out"]), notes);
check("one of each is said in the singular", JSON.stringify(deskReportNotes({ ...EMPTY_DESK_REPORT, calls: 1, leads: 1, placed: 1, reached: 1, minutes: 1, tests: 1 })) === JSON.stringify(["1 lead from these calls", "The desk placed 1 call itself and reached 1", "1 minute on the line", "1 test call left out"]));
check("nothing to say: no notes", deskReportNotes(EMPTY_DESK_REPORT).length === 0);
check("only tests in the range: the one note says so", JSON.stringify(deskReportNotes({ ...EMPTY_DESK_REPORT, tests: 3 })) === JSON.stringify(["3 test calls left out"]));

// ── where it is wired ──
const src = (p: string) => readFileSync(join(__dirname, "../../../src", p), "utf8");
const server = src("lib/aiDesk/callsReportServer.ts");
check("the team's numbers: members' mobiles, crew phones, extra office numbers — never the company's main phone", /membership\.findMany\(\{ where: \{ organizationId, user: \{ smsPhone: \{ not: null \} \} \}/.test(server) && /workerProfile\.findMany/.test(server) && /notificationPhone\.findMany/.test(server) && !/organization\.findUnique\(\{[^}]*select: \{[^}]*\bphone: true/.test(server));
check("a mark by hand is read with the team's numbers, and wins", /callTest\(byHand\.get\(c\.callSid\) \?\? null, !!other && team\.has\(other\)\)/.test(server));
check("Reports counts only calls the desk itself handled, tests marked", /const desk = rows\.filter\(\(c\) => outcomes\.has\(c\.callSid\)\);/.test(server) && /test: tests\.get\(c\.callSid\)\?\.on === true/.test(server) && /tallyDeskCalls\(calls, starts\[key\]\)/.test(server));
check("the mark is a signed-in action, kept to the company's own calls", /export async function markCallTest/.test(src("actions/aiPhoneCalls.ts")) && /setCallTest\(organizationId, String\(callId \?\? ""\)\.slice\(0, 60\), test === true\)/.test(src("actions/aiPhoneCalls.ts")) && /findFirst\(\{ where: \{ id: callId, organizationId \}/.test(server));
check("Reports reads the desk's calls in its own step — a failure there leaves the rest of the sheet", /deskCallsRollup\(organizationId, starts, windowStart\)\)\.catch\(\(\) => undefined\)/.test(src("actions/reports.ts")));
check("both Reports screens draw the card and both exports carry it", /id="deskCard"/.test(src("components/v3/reports-blueprint/reports-content.tsx")) && /function renderDesk\(\)/.test(src("components/v3/reports-blueprint/reports-behavior.ts")) && /AI desk calls \(test calls left out\)/.test(src("components/v3/reports-blueprint/reports-behavior.ts")) && /data-desk-calls/.test(src("app/(mobile)/mobile-reports-v2/mobile-reports.tsx")) && /AI desk calls \(test calls left out\)/.test(src("app/(mobile)/mobile-reports-v2/reports-data.ts")));
check("both Calls screens tag a test call and have the button", /data-act="test-toggle"/.test(src("components/v3/phone-blueprint/phone-behavior.ts")) && /data-test-flag/.test(src("components/v3/phone-blueprint/phone-behavior.ts")) && /data-act="test-toggle"/.test(src("app/(mobile)/mobile-phone-v2/mobile-phone.tsx")) && /data-test-flag/.test(src("app/(mobile)/mobile-phone-v2/mobile-phone.tsx")));
// The owner's second answer: a test call changes nothing else.
const live = src("lib/aiDesk/liveCall.ts");
const steps = src("lib/aiDesk/callSteps.ts");
check("a test call still makes its lead, lands in the Inbox and gets its reminders: none of them asks whether it is a test", !/callTest|calltest|isTeamPhone|teamNumbers/.test(live) && !/callTest|calltest|isTeamPhone|teamNumbers/.test(steps) && !/callTest|calltest|teamNumbers/.test(src("lib/aiPhoneCalls.ts")));
check("the handbook tells support about test calls and the Reports card", /Test call/.test(src("lib/support/handbook.ts")) && /AI desk calls/.test(src("lib/support/handbook.ts")));

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
