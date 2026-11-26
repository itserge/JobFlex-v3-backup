// THE RESULT OF A CALL, ON ONE CARD — the rules and the day's list (2026-11-25; lib/aiDesk/callResult, lib/crm/brief).
// The AI desk audit of 2026-11-24 asked for "a clear action at the end of each call"; until now a call read as one of
// five words, and a caller who asked for Thursday at two, heard it was not open and hung up read "answered". Here:
// what a call asked the calendar, the card — result, why, next step, who, by when — for every way a call ends, whether
// that step is still open, done or late, the lead's line and the team's notice for a caller who wanted a visit, and
// CRM Today's row for them (listed once, never twice).
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/desk-call-result.check.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  addAsk,
  askedForVisit,
  byWords,
  callResult,
  cleanAsks,
  nextStepState,
  NOTHING_AFTER,
  resultView,
  teamDay,
  wantedNote,
  wantedShort,
  wantedVisit,
  wantedWhy,
  type CallAsks,
  type CallFacts,
} from "../../../src/lib/aiDesk/callResult";
import { buildDeskMessageAgain, deskMessageAgainLine } from "../../../src/lib/email/build/deskMessage";
import { buildToday, type BriefInput, type CallRow, type DeskMessageRow, type LeadRow } from "../../../src/lib/crm/brief";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
};
const TZ = "America/Los_Angeles";

// ── what the call asked the calendar ──
let asks: CallAsks | null = null;
check("a call that asked nothing wanted no visit", !askedForVisit(asks) && !askedForVisit(cleanAsks({})) && cleanAsks({ offered: 0, notOpen: [], none: null }) === null);
asks = addAsk(asks, { offered: 4 });
check("open times were read out: they asked about a visit", askedForVisit(asks) && asks.offered === 4 && wantedWhy(asks) === "The desk read out open times, and none was booked.", wantedWhy(asks));
asks = addAsk(asks, { offered: 2, notOpen: "Thursday, November 26 at 2:00 PM" });
check("the day and hour they named was not open: said, with the times offered beside it", wantedWhy(asks) === "They asked for Thursday, November 26 at 2:00 PM — not open. The desk offered other times, and none was booked." && asks.offered === 6, wantedWhy(asks));
asks = addAsk(asks, { notOpen: "Thursday, November 26 at 2:00 PM" });
check("the same time asked twice is one", asks.notOpen.length === 1);
asks = addAsk(asks, { notOpen: "Friday, November 27 in the morning" });
check("two times asked: both, joined in words", /They asked for Thursday, November 26 at 2:00 PM and Friday, November 27 in the morning — not open\./.test(wantedWhy(asks)), wantedWhy(asks));
check("the row's few words name the last one asked", wantedShort(asks) === "asked for Friday, November 27 in the morning", wantedShort(asks));
const full = addAsk(null, { none: "nothing-open", notOpen: "Saturday, November 28" });
check("nothing open near the day they asked: the day, and no 'offered other times'", wantedWhy(full) === "They asked for Saturday, November 28 — not open." && full.none === "nothing-open", wantedWhy(full));
check("nothing open at all", wantedWhy(addAsk(null, { none: "nothing-open" })) === "They asked for a visit, and the calendar had no open time to offer." && wantedShort(addAsk(null, { none: "nothing-open" })) === "no open time to offer");
check("booking by phone is off: said as that", wantedWhy(addAsk(null, { none: "booking-off" })) === "They asked for a visit, and booking by phone is turned off." && wantedShort(addAsk(null, { none: "booking-off" })) === "booking by phone is off");
check("times found later on the call outrank an earlier 'nothing open'", addAsk(addAsk(null, { none: "nothing-open" }), { offered: 3 }).none === null);
check("five asked times at most are kept, the newest", addAsk({ offered: 0, notOpen: ["a", "b", "c", "d", "e"], none: null }, { notOpen: "f" }).notOpen.join("") === "bcdef");
check("what is kept beside a call is read back clean", JSON.stringify(cleanAsks({ offered: 3.4, notOpen: ["  Thursday   at 2 ", 7, ""], none: "x" })) === JSON.stringify({ offered: 3, notOpen: ["Thursday at 2"], none: null }), cleanAsks({ offered: 3.4, notOpen: ["  Thursday   at 2 ", 7, ""], none: "x" }));
check("a row that is not an object is nothing", cleanAsks(null) === null && cleanAsks("x") === null);
check("the lead's line: what happened, why, what to do", wantedNote(addAsk(null, { offered: 2, notOpen: "Thursday, November 26 at 2:00 PM" })) === "Wanted a visit — none was booked on the call. They asked for Thursday, November 26 at 2:00 PM — not open. The desk offered other times, and none was booked. Please call them to set a time.", wantedNote(addAsk(null, { offered: 2, notOpen: "Thursday, November 26 at 2:00 PM" })));

// ── the day the team owes it by ──
check("a call before 5 PM on the company's clock is answered that day", teamDay(new Date("2026-11-25T20:00:00Z"), TZ) === "2026-11-25"); // noon in Seattle
check("a call from 5 PM on, the next day", teamDay(new Date("2026-11-26T01:30:00Z"), TZ) === "2026-11-26"); // 5:30 PM in Seattle, still Nov 25 there
check("the day is the company's, not UTC's", teamDay(new Date("2026-11-26T05:30:00Z"), TZ) === "2026-11-26" && teamDay(new Date("2026-11-26T05:30:00Z"), "America/New_York") === "2026-11-26"); // 9:30 PM Nov 25 in Seattle → Nov 26; 12:30 AM Nov 26 in New York → Nov 26

// ── the card ──
const AT = new Date("2026-11-25T20:00:00Z"); // Wed Nov 25, noon in Seattle
const facts = (o: Partial<CallFacts> = {}): CallFacts => ({ direction: "INBOUND", outcome: "done", at: AT, booked: null, messageTaken: false, callBackAt: null, promised: false, asks: null, spoke: true, error: null, owner: null, ...o });
const wantedAsks = addAsk(null, { offered: 2, notOpen: "Thursday, November 26 at 2:00 PM" });

let r = callResult(facts({ booked: { startsAt: new Date("2026-11-27T18:00:00Z"), with: "Jack" }, asks: wantedAsks }), TZ);
check("booked: the visit, who is going, when — and nobody owes a call", r.kind === "booked" && r.title === "Booked a visit" && r.who === "Jack" && r.by?.kind === "time" && r.by.at === "2026-11-27T18:00:00.000Z" && !r.owed && r.why === null, r);
check("booked beats everything asked on the way", !wantedVisit(r, wantedAsks));
r = callResult(facts({ booked: { startsAt: null, with: null } }), TZ);
check("booked, the visit gone from the calendar since: still 'booked', no time", r.kind === "booked" && r.by === null && r.who === "Your team");

r = callResult(facts({ callBackAt: new Date("2026-11-25T20:21:00Z") }), TZ);
check("a call back of the desk's own: the desk does it, at that minute", r.kind === "call-back" && r.who === "The AI desk" && r.whoKind === "desk" && r.by?.at === "2026-11-25T20:21:00.000Z" && !r.owed && r.label === "call back set", r);
check("…and the card says when in words", byWords(r.by, AT, TZ) === "today at 12:21 PM", byWords(r.by, AT, TZ));

r = callResult(facts({ messageTaken: true, owner: "Dana" }), TZ);
check("a message: the lead's own person calls back, today", r.kind === "message" && r.who === "Dana" && r.owed && r.by?.kind === "day" && byWords(r.by, AT, TZ) === "today" && r.next === "Call them back, or answer from the Inbox." && r.why === null, r);
r = callResult(facts({ messageTaken: true, asks: wantedAsks }), TZ);
check("a message from a caller who asked about a visit: the card says so, and the step is to set a time", r.kind === "message" && /not open/.test(r.why ?? "") && r.next === "Call them back and set a time for the visit." && wantedVisit(r, wantedAsks), r);
r = callResult(facts({ messageTaken: true, at: new Date("2026-11-26T02:00:00Z") }), TZ);
check("a message taken at 6 PM is owed tomorrow", byWords(r.by, new Date("2026-11-26T02:05:00Z"), TZ) === "tomorrow", byWords(r.by, new Date("2026-11-26T02:05:00Z"), TZ));

r = callResult(facts({ asks: wantedAsks }), TZ);
check("asked about a visit, booked none, left no message: its own result", r.kind === "no-time" && r.title === "Wanted a visit — not booked" && r.label === "wanted a visit — not booked" && r.owed && r.who === "Your team" && r.next === "Call them and set a time for the visit." && /Thursday, November 26 at 2:00 PM — not open/.test(r.why ?? ""), r);
check("…and it is a caller who wanted a visit", wantedVisit(r, wantedAsks));
r = callResult(facts({ asks: wantedAsks, promised: true }), TZ);
check("wanted a visit outranks a promise nobody wrote down", r.kind === "no-time");
r = callResult(facts({ promised: true }), TZ);
check("a promise nobody wrote down: the team calls, today", r.kind === "promised" && r.owed && /no message was written down/.test(r.why ?? "") && /waiting for the call/.test(r.next), r);
r = callResult(facts(), TZ);
check("a question answered: nothing to do, nobody named", r.kind === "answered" && !r.owed && r.who === "" && r.whoKind === "none" && r.by === null && r.label === "answered" && !wantedVisit(r, null), r);
r = callResult(facts({ spoke: null }), TZ);
check("a call from before this was kept reads as it did: answered", r.kind === "answered");
r = callResult(facts({ spoke: false, outcome: "voicemail" }), TZ);
check("nobody spoke: said so, nothing to do", r.kind === "silent" && !r.owed && /wrong number or a dropped call/.test(r.why ?? ""), r);
r = callResult(facts({ outcome: "transfer" }), TZ);
check("handed over: someone should make sure it was picked up", r.kind === "transfer" && !r.owed && r.who === "Your team" && /Make sure someone picked up/.test(r.next), r);
r = callResult(facts({ outcome: "failed", spoke: false, error: "session never opened" }), TZ);
check("the desk could not start: the reason, and a call back owed", r.kind === "failed" && r.owed && r.why === "The desk could not start: session never opened" && /Call them back/.test(r.next), r);
r = callResult(facts({ outcome: "failed", spoke: true, asks: wantedAsks }), TZ);
check("a call that broke off after they talked is read by what it did", r.kind === "no-time");

r = callResult(facts({ direction: "OUTBOUND", spoke: false, outcome: "voicemail" }), TZ);
check("the desk's own call, nobody picked up: didn't reach them, a person tries", r.kind === "missed" && r.owed && /Try them yourself/.test(r.next), r);
r = callResult(facts({ direction: "OUTBOUND" }), TZ);
check("the desk's own call, they talked, nothing booked: follow up from the lead", r.kind === "talked" && !r.owed && r.by === null, r);
r = callResult(facts({ direction: "OUTBOUND", asks: wantedAsks }), TZ);
check("…and when they asked about a visit on it: set a time, today", r.kind === "talked" && r.owed && r.next === "Call them and set a time for the visit." && wantedVisit(r, wantedAsks), r);
r = callResult(facts({ direction: "OUTBOUND", outcome: "failed", spoke: false, error: "busy" }), TZ);
check("the desk's own call that did not go through", r.kind === "missed" && r.why === "The call did not go through: busy", r);

// ── is the next step still open ──
const owed = callResult(facts({ asks: wantedAsks }), TZ);
const later = (h: number) => new Date(AT.getTime() + h * 3_600_000);
check("nothing since, same day: still to do", JSON.stringify(nextStepState(owed, NOTHING_AFTER, later(2), TZ)) === JSON.stringify({ state: "open", words: "Still to do" }));
check("the next day: late, one day", JSON.stringify(nextStepState(owed, NOTHING_AFTER, later(24), TZ)) === JSON.stringify({ state: "late", words: "Late — 1 day" }), nextStepState(owed, NOTHING_AFTER, later(24), TZ));
check("three days on: late, three days", nextStepState(owed, NOTHING_AFTER, later(72), TZ).words === "Late — 3 days");
check("a visit booked for them since: done, with the day", JSON.stringify(nextStepState(owed, { ...NOTHING_AFTER, visitAt: later(26) }, later(72), TZ)) === JSON.stringify({ state: "done", words: "Done — a visit was booked Nov 26" }), nextStepState(owed, { ...NOTHING_AFTER, visitAt: later(26) }, later(72), TZ));
check("the lead reached since: done", nextStepState(owed, { ...NOTHING_AFTER, reachedAt: later(1) }, later(72), TZ).words === "Done — reached Nov 25");
check("a call placed to them since: done", nextStepState(owed, { ...NOTHING_AFTER, calledAt: later(1) }, later(72), TZ).words === "Done — called Nov 25");
check("answered from the Inbox since: done", nextStepState(owed, { ...NOTHING_AFTER, answeredAt: later(30) }, later(72), TZ).words === "Done — answered Nov 26");
check("the lead closed: done, never 'late'", JSON.stringify(nextStepState(owed, { ...NOTHING_AFTER, closed: true }, later(72), TZ)) === JSON.stringify({ state: "done", words: "The lead was closed" }));
check("a visit outranks the rest in what the card says", nextStepState(owed, { ...NOTHING_AFTER, visitAt: later(26), reachedAt: later(1), closed: true }, later(72), TZ).words === "Done — a visit was booked Nov 26");
check("a call with nothing owed has no state", JSON.stringify(nextStepState(callResult(facts(), TZ), NOTHING_AFTER, later(72), TZ)) === JSON.stringify({ state: "none", words: "" }) && nextStepState(callResult(facts({ booked: { startsAt: later(48), with: null } }), TZ), NOTHING_AFTER, later(72), TZ).state === "none");
const cb = callResult(facts({ callBackAt: later(0.35) }), TZ);
check("the desk's call back: waiting until it calls", nextStepState(cb, { ...NOTHING_AFTER, callBack: { status: "waiting", note: null } }, later(0.1), TZ).state === "open");
check("…done, with how it went", JSON.stringify(nextStepState(cb, { ...NOTHING_AFTER, callBack: { status: "done", note: "the desk booked a visit" } }, later(1), TZ)) === JSON.stringify({ state: "done", words: "Done — the desk booked a visit" }));
check("…could not be placed: late, and the team is told to call", nextStepState(cb, { ...NOTHING_AFTER, callBack: { status: "missed", note: "it could not be placed in time" } }, later(1), TZ).state === "late" && /Call them\.$/.test(nextStepState(cb, { ...NOTHING_AFTER, callBack: { status: "missed", note: "it could not be placed in time" } }, later(1), TZ).words));
check("…called off: done, with why", nextStepState(cb, { ...NOTHING_AFTER, callBack: { status: "cancelled", note: "they called in first" } }, later(1), TZ).words === "Called off — they called in first");
check("…replaced by a later call back: this card says nothing of it", nextStepState(cb, NOTHING_AFTER, later(1), TZ).state === "none");

// ── by when, in words ──
check("a day: today, tomorrow, then the date", byWords(owed.by, later(2), TZ) === "today" && byWords(callResult(facts({ asks: wantedAsks, at: new Date("2026-11-26T02:00:00Z") }), TZ).by, later(2), TZ) === "tomorrow" && byWords(owed.by, later(72), TZ) === "Wed, Nov 25", [byWords(owed.by, later(72), TZ)]);
check("a time further out: the weekday and the hour", byWords({ at: "2026-11-27T18:00:00.000Z", kind: "time" }, AT, TZ) === "Friday, November 27 at 10 AM", byWords({ at: "2026-11-27T18:00:00.000Z", kind: "time" }, AT, TZ));
check("nothing to do: no words", byWords(null, AT, TZ) === "");
const view = resultView(facts({ asks: wantedAsks, owner: "Dana" }), NOTHING_AFTER, later(2), TZ);
check("the card as the page draws it", view.kind === "no-time" && view.title === "Wanted a visit — not booked" && view.who === "Dana" && view.by === "today" && view.state === "open" && view.stateWords === "Still to do" && view.next === "Call them and set a time for the visit.", view);

// ── the team's notice for a caller on file who wanted a visit ──
const notice = { caller: "Dana Lee", phone: "(425) 555-0100", about: wantedNote(wantedAsks), href: "https://www.jobflex.app/dashboard/leads/abc", wanted: true };
const mail = buildDeskMessageAgain(notice);
check("the email says they wanted a visit, not that they left a message", mail.subject === "Dana Lee called again and wanted a visit — none was booked" && mail.headline === "Dana Lee wanted a visit" && !/left a message/.test(JSON.stringify(mail)) && /call them to set a time/.test((mail.prose ?? []).join(" ")), mail.subject);
check("it carries what the calendar answered and the next step", JSON.stringify(mail.box).includes("What happened") && JSON.stringify(mail.box).includes("not open") && JSON.stringify(mail.box).includes("Call to set a time"));
const line = deskMessageAgainLine(notice);
check("the office text is one line: asked about a visit, the number, the link", !/\n/.test(line) && /asked the AI desk about a visit — none was booked/.test(line) && line.includes("(425) 555-0100") && line.endsWith(notice.href), line);
check("a message's notice reads as before", buildDeskMessageAgain({ ...notice, wanted: false, about: "The gate is open." }).subject === "Dana Lee called again and left a message" && /left a message with the AI desk: The gate is open\./.test(deskMessageAgainLine({ ...notice, wanted: false, about: "The gate is open." })));

// ── CRM Today ──
const NOW = new Date("2026-11-25T20:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);
const lead = (o: Partial<LeadRow> & { id: string }): LeadRow => ({ name: `Lead ${o.id}`, status: "NEW", projectType: "Closet", createdAt: hoursAgo(5), contactedAt: null, assignedToId: null, claimedById: null, assigneeName: null, ...o });
const call = (o: Partial<CallRow> & { id: string }): CallRow => ({ direction: "INBOUND", status: "COMPLETED", startedAt: hoursAgo(3), summary: null, leadId: null, leadName: null, fromNumber: "+14255550100", desk: null, wanted: null, ...o });
const input = (over: Partial<BriefInput> = {}): BriefInput => ({
  now: NOW, tz: TZ, viewer: "office", userId: "u-owner",
  proposals: [], installments: [], payments: [], invoices: [], leads: [], followUps: [], changeOrders: [], calls: [], bookings: [], appointments: [], jobs: [], jobEvents: [], workDays: [], planVisits: [], reviews: [],
  receiptsToReview: 0, texts: [], members: [{ userId: "u-owner", name: "Alex Rivera", role: "OWNER" }, { userId: "u-sales", name: "Sam Lee", role: "SALES" }], workers: [], activity: [], clients: [], done: [],
  ...over,
});
const row = (t: ReturnType<typeof buildToday>, key: string) => t.checks.find((c) => c.key === key) ?? null;
const W = "asked for Thursday, November 26 at 2:00 PM";

let today = buildToday(input({ leads: [lead({ id: "a", name: "Dana Lee" })], calls: [call({ id: "c1", leadId: "a", wanted: W })] }));
const wr = row(today, "sales.desk-wanted");
check("a caller who wanted a visit is on the day's list, in words", wr?.count === 1 && wr.title === "1 caller wanted a visit — not booked" && wr.cta === "Call to set a time", wr?.title);
check("with who, the time they asked for and how long ago — and it opens the lead", wr?.items[0].label === "Dana Lee" && /^asked for Thursday, November 26 at 2:00 PM · /.test(wr.items[0].sub ?? "") && wr.items[0].href === "/dashboard/leads/a" && wr.href === "/dashboard/leads/a", wr?.items[0]);
check("…and is not ALSO 'not called back': listed once", row(today, "sales.call-back") === null);
today = buildToday(input({ leads: [lead({ id: "a" }), lead({ id: "b" })], calls: [call({ id: "c1", leadId: "a", wanted: W })] }));
check("another lead nobody reached stays 'not called back'", row(today, "sales.call-back")?.count === 1 && row(today, "sales.call-back")?.items[0].label === "Lead b" && row(today, "sales.desk-wanted")?.count === 1);
today = buildToday(input({ leads: [lead({ id: "a" })], calls: [call({ id: "c1", leadId: "a", wanted: W, startedAt: hoursAgo(30) }), call({ id: "c2", leadId: "a", wanted: "heard the open times", startedAt: hoursAgo(2) })] }));
check("two such calls from one person: one line, the newest call's words", row(today, "sales.desk-wanted")?.count === 1 && /^heard the open times · /.test(row(today, "sales.desk-wanted")?.items[0].sub ?? ""), row(today, "sales.desk-wanted")?.items);
today = buildToday(input({ leads: [lead({ id: "a" }), lead({ id: "b" })], calls: [call({ id: "c1", leadId: "a", wanted: W, startedAt: hoursAgo(30) }), call({ id: "c2", leadId: "b", wanted: W })] }));
check("a day old: the row turns red, oldest first", row(today, "sales.desk-wanted")?.tone === "danger" && row(today, "sales.desk-wanted")?.items[0].label === "Lead a" && row(today, "sales.desk-wanted")?.href === "/dashboard/leads", row(today, "sales.desk-wanted")?.tone);
today = buildToday(input({ leads: [lead({ id: "a" })], calls: [call({ id: "c1", leadId: "a", wanted: W })] }));
check("fresh: amber", row(today, "sales.desk-wanted")?.tone === "warn");
today = buildToday(input({ leads: [lead({ id: "a" })], calls: [call({ id: "c1", leadId: "a", wanted: W })], leadVisits: [{ leadId: "a", startsAt: new Date(NOW.getTime() + 86_400_000), status: "SCHEDULED" }] }));
check("a visit on the calendar for them since: off the row (and not 'not called back' either)", row(today, "sales.desk-wanted") === null && row(today, "sales.call-back") === null);
today = buildToday(input({ leads: [lead({ id: "a", status: "CONTACTED", contactedAt: hoursAgo(200) })], calls: [call({ id: "c1", leadId: "a", wanted: W })], leadVisits: [{ leadId: "a", startsAt: hoursAgo(240), status: "COMPLETED" }] }));
check("a visit from before the call does not settle it: a lead reached long ago who rang again is listed", row(today, "sales.desk-wanted")?.count === 1);
today = buildToday(input({ leads: [lead({ id: "a" })], calls: [call({ id: "c1", leadId: "a", wanted: W })], leadVisits: [{ leadId: "a", startsAt: new Date(NOW.getTime() + 86_400_000), status: "CANCELED" }] }));
check("a cancelled visit settles nothing", row(today, "sales.desk-wanted")?.count === 1);
today = buildToday(input({ leads: [lead({ id: "a", status: "CONTACTED", contactedAt: hoursAgo(1) })], calls: [call({ id: "c1", leadId: "a", wanted: W })] }));
check("someone reached them after the call: off the row", row(today, "sales.desk-wanted") === null);
today = buildToday(input({ leads: [lead({ id: "a", contactedAt: new Date(hoursAgo(3).getTime() + 60_000) })], calls: [call({ id: "c1", leadId: "a", wanted: W, direction: "OUTBOUND" })] }));
check("the desk's own call marking its lead reached as it ends is not 'since'", row(today, "sales.desk-wanted")?.count === 1);
today = buildToday(input({ leads: [], calls: [call({ id: "c1", leadId: "gone", wanted: W })] }));
check("a closed lead is nobody's to chase", row(today, "sales.desk-wanted") === null);
today = buildToday(input({ leads: [lead({ id: "a" })], calls: [call({ id: "c1", leadId: "a" }), call({ id: "c2", leadId: null, wanted: W })] }));
check("a call that wanted nothing, and one on no lead: no row", row(today, "sales.desk-wanted") === null);
const msg = (o: Partial<DeskMessageRow> & { id: string }): DeskMessageRow => ({ name: `Person ${o.id}`, leadId: null, clientId: null, lastAt: hoursAgo(3), preview: "Message taken by the AI desk: Saturday would suit.", ...o });
today = buildToday(input({ leads: [lead({ id: "a", status: "CONTACTED", contactedAt: hoursAgo(200) })], calls: [call({ id: "c1", leadId: "a", wanted: W })], deskMessages: [msg({ id: "t1", leadId: "a" })] }));
check("they also left a message: still one line — the row that says to set a time", row(today, "sales.desk-wanted")?.count === 1 && row(today, "sales.desk-messages") === null);
today = buildToday(input({ viewer: "sales", userId: "u-sales", leads: [lead({ id: "mine", status: "CONTACTED", contactedAt: hoursAgo(72), claimedById: "u-sales" }), lead({ id: "theirs", status: "CONTACTED", contactedAt: hoursAgo(72), claimedById: "u-other" })], calls: [call({ id: "c1", leadId: "mine", wanted: W }), call({ id: "c2", leadId: "theirs", wanted: W })] }));
check("a sales rep sees the callers on their own leads only", row(today, "sales.desk-wanted")?.count === 1 && row(today, "sales.desk-wanted")?.items[0].href === "/dashboard/leads/mine", row(today, "sales.desk-wanted")?.items);
today = buildToday(input({ viewer: "estimator", leads: [lead({ id: "a" })], calls: [call({ id: "c1", leadId: "a", wanted: W })] }));
check("an estimator's list has none of it", row(today, "sales.desk-wanted") === null);

// ── where it is wired ──
const src = (p: string) => readFileSync(join(__dirname, "../../../src", p), "utf8");
const live = src("lib/aiDesk/liveCall.ts");
check("the end of a call: what it asked is taken off the scratch row, a caller who wanted a visit is put on a lead, the facts are kept beside the call", /const asks = await takeCallAsks\(t\.callSid\)/.test(live) && /const wanted = mayLead && !kept && askedForVisit\(asks\) \? wantedNote\(asks\) : null/.test(live) && /wanted: known \? null : wanted/.test(live) && /promised: promised && !kept, wanted \}/.test(live) && /asks: input\.booked \? null : asks, promised: promised && !kept, callBackAt: cb && cb\.fromCallSid === t\.callSid \? cb\.dueAt : null, spoke: callerSpoke/.test(live));
check("the calendar's answers carry a plain reason beside the desk's words", (live.match(/none: "booking-off"/g) ?? []).length === 4 && (live.match(/none: "nothing-open"/g) ?? []).length === 2);
check("a client who is told someone will call is on the promise tracker", (live.match(/deskPromise\(/g) ?? []).length === 3 && /kind: "CALL"/.test(src("lib/aiDesk/onFile.ts")) && /sourceKind: "CALL"/.test(src("lib/aiDesk/onFile.ts")) && /isPageLocked\(organizationId, "smart-crm"\)/.test(src("lib/aiDesk/onFile.ts")));
const openRoute = src("app/api/desk/open-times/route.ts");
const toolRoute = src("app/api/desk/tool/route.ts");
check("both ways the desk asks the calendar note it — after the answer, never before", /afterResponse\(\(\) => noteCallAsk\(callSid, \{ offered: out\.times\.length \}\)\)/.test(openRoute) && /noteCallAsk\(callSid, \{ none: out\.none \}\)/.test(openRoute) && /noteCallAsk\(callSid, t\.open \? \{ offered: 1 \} : \{ offered: t\.nearest\.length, notOpen: t\.asked \}\)/.test(toolRoute) && /noteCallAsk\(callSid, \{ none: t\.none, notOpen: t\.asked \?\? null \}\)/.test(toolRoute));
check("the voice server is answered as before: only ok and the desk's words on a no", /return json\(out\.ok \? out : \{ ok: false, error: out\.error \}\)/.test(openRoute) && /t\.ok \? \{ asked: t\.asked, open: t\.open/.test(toolRoute) && /: \{ error: t\.error \} \}\)/.test(toolRoute));
check("a lead is made for a caller who wanted a visit whatever the summary thinks", /if \(!asJob && !promised && !wanted\) return;/.test(src("lib/aiPhoneCalls.ts")));
const loader = src("app/dashboard/phone/load-phone.ts");
const cardsSrc = src("lib/aiDesk/callSteps.ts");
check("the Calls page works the card out for every call the desk took, with what happened since", /callCards\(organizationId, calls, tz, new Date\(\), \{/.test(loader) && /label: result\?\.label \|\| DESK_OUTCOME_LABEL\[word\]/.test(loader) && /nextStepState\(result, after, now, tz\)/.test(cardsSrc) && /callBack: cb && cb\.fromCallSid === c\.callSid/.test(cardsSrc));
check("the three call screens draw it", /data-result="/.test(src("components/v3/phone-blueprint/phone-behavior.ts")) && /data-call-result=/.test(src("app/(mobile)/mobile-phone-v2/mobile-phone.tsx")) && /data-call-result=/.test(src("components/v3/mobile-ai-desk/mobile-ai-desk.tsx")));
check("CRM Today reads how each call went", /wantedBySid\.get\(c\.callSid\)/.test(src("lib/crm/briefServer.ts")) && /!o\.appointmentId && !o\.callBackAt && askedForVisit\(asks\)/.test(src("lib/crm/briefServer.ts")));
check("the handbook tells support about the card", /result card/i.test(src("lib/support/handbook.ts")) && /wanted a visit/i.test(src("lib/support/handbook.ts")));

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
