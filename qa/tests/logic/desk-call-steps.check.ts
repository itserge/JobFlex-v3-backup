// A CALL'S NEXT STEP, SAID AGAIN — the rules and the words (2026-11-25; lib/aiDesk/callResult stepReminder,
// lib/email/build/deskCallStep). The owner, asked how the team should be reminded when a call's card says "Late":
// "Email + text" — to the owner and the person who has the lead, once at 3 PM the day it is due and once more at 9 AM
// the next morning; and whether the desk should call such a caller by itself: "Not yet, team only". Here: when a
// reminder is owed and when it is not (the hours, the grace after the call, one of each, never a third, never once it
// is done), "Mark done" and a closed Inbox conversation as "done", what the card says of a reminder, the email and
// the office text, and every place it is wired.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/desk-call-steps.check.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  addAsk,
  callResult,
  cleanStepLog,
  nextStepState,
  NOTHING_AFTER,
  remindedWords,
  resultView,
  stepNoticeLine,
  stepReminder,
  stepShort,
  stepWhat,
  type CallFacts,
  type StepNotice,
} from "../../../src/lib/aiDesk/callResult";
import { buildCallStep } from "../../../src/lib/email/build/deskCallStep";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
};
const TZ = "America/Los_Angeles";
/** A moment on Seattle's clock in late November (UTC−8): pt(25, 15) is Nov 25, 3:00 PM. */
const pt = (day: number, hour: number, min = 0) => new Date(Date.UTC(2026, 10, day, hour + 8, min));
const facts = (o: Partial<CallFacts> = {}): CallFacts => ({ direction: "INBOUND", outcome: "done", at: pt(25, 10), booked: null, messageTaken: false, callBackAt: null, promised: false, asks: null, spoke: true, error: null, owner: null, ...o });
const wantedAsks = addAsk(null, { offered: 2, notOpen: "Thursday, November 26 at 2:00 PM" });
/** What is owed for a call that ended at `ended`, looked at `now`, with `log` already sent. */
const owed = (ended: Date, now: Date, log = {}, f: Partial<CallFacts> = { asks: wantedAsks }, after = NOTHING_AFTER) => {
  const r = callResult(facts({ at: ended, ...f }), TZ);
  return stepReminder(r, nextStepState(r, after, now, TZ), log, ended, now, TZ);
};

// ── the day it is due ──
check("a call at 10 AM: nothing at 11, nothing at 2 PM", owed(pt(25, 10), pt(25, 11)) === null && owed(pt(25, 10), pt(25, 14)) === null);
check("…the reminder at 3 PM", owed(pt(25, 10), pt(25, 15)) === "due");
check("…and at 4 PM when the 3 PM run was missed", owed(pt(25, 10), pt(25, 16)) === "due");
check("once: nothing more that day", owed(pt(25, 10), pt(25, 16), { due: pt(25, 15).toISOString() }) === null && owed(pt(25, 10), pt(25, 18), { due: pt(25, 15).toISOString() }) === null);
check("a call at 2 PM is not said again an hour later: two hours' grace", owed(pt(25, 14), pt(25, 15)) === null && owed(pt(25, 14), pt(25, 16)) === "due");
check("a call at 4:50 PM is due that day — and two hours on is the evening: no reminder that day", owed(pt(25, 16, 50), pt(25, 17)) === null && owed(pt(25, 16, 50), pt(25, 18)) === null && owed(pt(25, 16, 50), pt(25, 19)) === null && owed(pt(25, 16, 50), pt(25, 21)) === null);

// ── the next morning ──
check("still not done the next morning: nothing at 8, the reminder at 9", owed(pt(25, 10), pt(26, 8), { due: pt(25, 15).toISOString() }) === null && owed(pt(25, 10), pt(26, 9), { due: pt(25, 15).toISOString() }) === "late");
check("…also for the 4:50 PM call that had none the day before", owed(pt(25, 16, 50), pt(26, 9)) === "late");
check("once: nothing more after the morning one", owed(pt(25, 10), pt(26, 10), { due: pt(25, 15).toISOString(), late: pt(26, 9).toISOString() }) === null && owed(pt(25, 10), pt(27, 9), { due: pt(25, 15).toISOString(), late: pt(26, 9).toISOString() }) === null);
check("a morning run that was missed is caught the day after — and then it is left to CRM Today", owed(pt(25, 10), pt(27, 9)) === "late" && owed(pt(25, 10), pt(28, 9)) === null);
check("a 'late' already sent means no 'due' is ever sent after it", owed(pt(25, 10), pt(25, 16), { late: pt(25, 9).toISOString() }) === null);

// ── a call after 5 PM is due the next day ──
check("a call at 5:30 PM: nothing that evening, nothing the next morning", owed(pt(25, 17, 30), pt(25, 18)) === null && owed(pt(25, 17, 30), pt(26, 9)) === null && owed(pt(25, 17, 30), pt(26, 14)) === null);
check("…the reminder at 3 PM the next day, and the late one the morning after", owed(pt(25, 17, 30), pt(26, 15)) === "due" && owed(pt(25, 17, 30), pt(27, 9), { due: pt(26, 15).toISOString() }) === "late");

// ── the hours ──
check("never before 8 AM or from 7 PM on the company's clock", owed(pt(25, 10), pt(26, 7)) === null && owed(pt(25, 10), pt(25, 19)) === null && owed(pt(25, 10), pt(25, 23)) === null);
check("the clock is the company's: 3 PM in New York is noon in Seattle", stepReminder(callResult(facts({ at: pt(25, 7), asks: wantedAsks }), "America/New_York"), { state: "open", words: "Still to do" }, {}, pt(25, 7), pt(25, 12), "America/New_York") === "due" && owed(pt(25, 7), pt(25, 12)) === null);

// ── what is never chased ──
check("a call with nothing owed", owed(pt(25, 10), pt(25, 15), {}, {}) === null && owed(pt(25, 10), pt(25, 15), {}, { booked: { startsAt: pt(27, 10), with: null } }) === null && owed(pt(25, 10), pt(25, 15), {}, { outcome: "transfer" }) === null && owed(pt(25, 10), pt(25, 15), {}, { spoke: false }) === null);
check("the desk's own call back — the desk keeps that one", owed(pt(25, 10), pt(25, 15), {}, { callBackAt: pt(25, 10, 20) }) === null);
check("a step that is done: a visit booked, the lead reached, a call that got through, an answer", [{ visitAt: pt(25, 12) }, { reachedAt: pt(25, 12) }, { calledAt: pt(25, 12) }, { answeredAt: pt(25, 12) }, { closed: true }].every((a) => owed(pt(25, 10), pt(25, 15), {}, { asks: wantedAsks }, { ...NOTHING_AFTER, ...a }) === null));
check("…their Inbox conversation closed by the team", owed(pt(25, 10), pt(25, 15), {}, { messageTaken: true }, { ...NOTHING_AFTER, inboxClosedAt: pt(25, 12) }) === null);
check("…or someone pressed Mark done", owed(pt(25, 10), pt(25, 15), {}, { asks: wantedAsks }, { ...NOTHING_AFTER, markedAt: pt(25, 12), markedBy: "Dana" }) === null && owed(pt(25, 10), pt(26, 9), {}, { asks: wantedAsks }, { ...NOTHING_AFTER, markedAt: pt(25, 12), markedBy: "Dana" }) === null);
check("every kind the team owes is chased: a message, wanted a visit, a promise, a call the desk could not take, a lead it did not reach", [{ messageTaken: true }, { asks: wantedAsks }, { promised: true }, { outcome: "failed" as const, spoke: false }, { direction: "OUTBOUND" as const, spoke: false }].every((f) => owed(pt(25, 10), pt(25, 15), {}, f) === "due"));

// ── done, in words ──
const r = callResult(facts({ asks: wantedAsks }), TZ);
check("Mark done: said with who and when", JSON.stringify(nextStepState(r, { ...NOTHING_AFTER, markedAt: pt(25, 14), markedBy: "Dana" }, pt(26, 10), TZ)) === JSON.stringify({ state: "done", words: "Done — marked by Dana Nov 25" }), nextStepState(r, { ...NOTHING_AFTER, markedAt: pt(25, 14), markedBy: "Dana" }, pt(26, 10), TZ));
check("…and without a name", nextStepState(r, { ...NOTHING_AFTER, markedAt: pt(25, 14), markedBy: null }, pt(26, 10), TZ).words === "Done — marked Nov 25");
check("a closed Inbox conversation: done, said as that", nextStepState(r, { ...NOTHING_AFTER, inboxClosedAt: pt(26, 9) }, pt(26, 10), TZ).words === "Done — closed in the Inbox Nov 26");
check("what JobFlex saw outranks the button in the words", nextStepState(r, { ...NOTHING_AFTER, visitAt: pt(25, 13), markedAt: pt(25, 14), markedBy: "Dana" }, pt(26, 10), TZ).words === "Done — a visit was booked Nov 25");

// ── what the card says ──
let v = resultView(facts({ asks: wantedAsks }), NOTHING_AFTER, pt(25, 16), TZ, { due: pt(25, 15).toISOString() });
check("the card offers Mark done while the step is open, and says a reminder went", v.canMark === true && v.reminded === "Reminder sent to the team Nov 25, 3:00 PM", v);
v = resultView(facts({ asks: wantedAsks }), NOTHING_AFTER, pt(26, 10), TZ, { due: pt(25, 15).toISOString(), late: pt(26, 9).toISOString() });
check("late, reminded twice: still offered, and the last one is named", v.canMark === true && v.state === "late" && v.reminded === "The team was reminded twice — last Nov 26, 9:00 AM", v.reminded);
v = resultView(facts({ asks: wantedAsks }), { ...NOTHING_AFTER, markedAt: pt(25, 14), markedBy: "Dana" }, pt(26, 10), TZ, { doneAt: pt(25, 14).toISOString(), doneBy: "Dana" });
check("done: the button goes, no reminder is named", v.canMark === false && v.state === "done" && v.reminded === null, v);
check("a call with nothing owed never offers it", resultView(facts(), NOTHING_AFTER, pt(25, 16), TZ).canMark === false && resultView(facts({ callBackAt: pt(25, 10, 20) }), { ...NOTHING_AFTER, callBack: { status: "waiting", note: null } }, pt(25, 16), TZ).canMark === false);
check("no reminder yet: nothing said of one", remindedWords({}, TZ) === null && remindedWords(null, TZ) === null);

// ── what is kept beside the call ──
check("the row beside a call is read back clean", JSON.stringify(cleanStepLog({ due: "2026-11-25T23:00:00.000Z", late: "not a date", doneAt: 7, doneBy: "  Dana   Lee  ", x: 1 })) === JSON.stringify({ due: "2026-11-25T23:00:00.000Z", late: null, doneAt: null, doneBy: "Dana Lee" }), cleanStepLog({ due: "2026-11-25T23:00:00.000Z", late: "not a date", doneAt: 7, doneBy: "  Dana   Lee  ", x: 1 }));
check("a row that is not an object is empty", JSON.stringify(cleanStepLog(null)) === "{}" && JSON.stringify(cleanStepLog("x")) === "{}");

// ── the words that go out ──
const notice: StepNotice = { kind: "no-time", caller: "Dana Lee", phone: "(425) 555-0100", why: "They asked for Thursday, November 26 at 2:00 PM — not open.", next: "Call them and set a time for the visit.", late: false, lateWords: "Late", href: "https://www.jobflex.app/dashboard/phone?call=abc" };
let line = stepNoticeLine(notice);
check("the office text is one line: still to do, who, what happened, the number, how to stop it, the link", !/\n/.test(line) && line === 'Still to do: Dana Lee wanted a visit and none was booked. Call to set a time: (425) 555-0100. Already done? Open the call and press "Mark done": https://www.jobflex.app/dashboard/phone?call=abc', line);
line = stepNoticeLine({ ...notice, kind: "message", late: true });
check("late, a message: said as late, call them back", /^Late: Dana Lee left a message with the AI desk\. Call them back: \(425\) 555-0100\./.test(line), line);
check("each kind has its own words", stepWhat("promised") === "was told by the AI desk that someone would call back" && stepWhat("failed") === "called, and the AI desk could not take the call" && stepWhat("missed") === "was not reached by the AI desk" && stepShort("talked") === "Call to set a time" && stepShort("promised") === "Call them back");
let mail = buildCallStep(notice);
check("the email the day it is due", mail.subject === "Still to do today: call Dana Lee to set a time" && mail.headline === "Dana Lee is waiting for a call" && mail.kicker?.tone === "warn", [mail.subject, mail.headline]);
check("it carries the number, what happened, the next step and when it is due", ["(425) 555-0100", "not open", "Call them and set a time for the visit.", "Today"].every((w) => JSON.stringify(mail.box).includes(w)), mail.box);
check("it says how to stop the reminders, and why JobFlex cannot know", /press "Mark done", and the reminders stop/.test((mail.prose ?? []).join(" ")) && /your own phone is not something JobFlex can see/.test((mail.prose ?? []).join(" ")));
check("its button opens the call", mail.cta?.label === "Open the call" && mail.cta.href === notice.href);
mail = buildCallStep({ ...notice, kind: "message", late: true, lateWords: "1 day late", why: null });
check("the late email: said as late, in the danger tone, with how late", mail.subject === "Late: Dana Lee is still waiting for a call" && mail.headline === "Dana Lee is still waiting" && mail.kicker?.tone === "bad" && JSON.stringify(mail.box).includes("1 day late") && JSON.stringify(mail.box).includes("Was due") && !JSON.stringify(mail.box).includes("What happened"), [mail.subject, mail.box]);
check("a message's first reminder", buildCallStep({ ...notice, kind: "message" }).subject === "Still to do today: call Dana Lee back");

// ── where it is wired ──
const src = (p: string) => readFileSync(join(__dirname, "../../../src", p), "utf8");
const steps = src("lib/aiDesk/callSteps.ts");
check("the sweep: per person the newest owed call, never a call from before the card was kept, claimed before it is sent", /typeof card\.outcome\.spoke !== "boolean"\) continue;/.test(steps) && /if \(seen\.has\(who\)\) continue;/.test(steps) && /if \(!step \|\| !\(await claim\(card, step, now\)\)\) continue;/.test(steps) && /await remind\(org\.id, card, step, base, now\);/.test(steps));
check("the reminder goes to the owner and the person who has the lead, by text and email — and to nobody else", /textOffice\(organizationId, "lead-assigned", stepNoticeLine\(notice\), \{ roles: \["OWNER"\], alsoUserIds: theirs, now \}\)/.test(steps) && /sendToMembersByPref\(organizationId, "lead-assigned", doc, \{ roles: \["OWNER"\], now \}\)/.test(steps) && /role: \{ not: "OWNER" \}/.test(steps) && /sendToUserByPref\(m\.userId, "lead-assigned", mail\)/.test(steps));
check("nothing in it is ever sent to a caller", !/sendText\(|sendEmail\(|callLead\(/.test(steps));
check("its link opens the call", /\/dashboard\/phone\?call=\$\{encodeURIComponent\(card\.call\.id\)\}/.test(steps));
check("the hourly job runs it", /m\.sweepCallSteps\(\)/.test(src("app/api/cron/follow-ups/route.ts")));
check("the Calls page and the reminders read 'done' from one place", /callCards\(organizationId, calls, tz, new Date\(\), \{/.test(src("app/dashboard/phone/load-phone.ts")) && /const cards = await callCards\(org\.id, calls, tz, now, \{ outcomes \}\)/.test(steps));
check("Mark done is a signed-in action, kept to the company's own calls", /export async function markCallStepDone/.test(src("actions/aiPhoneCalls.ts")) && /requireSalesOrManager\(\)/.test(src("actions/aiPhoneCalls.ts")) && /findFirst\(\{ where: \{ id: callId, organizationId \}/.test(steps));
check("both Calls screens have the button and open a call from a reminder's link", /data-act="step-done"/.test(src("components/v3/phone-blueprint/phone-behavior.ts")) && /get\("call"\)/.test(src("components/v3/phone-blueprint/phone-behavior.ts")) && /data-act="step-done"/.test(src("app/(mobile)/mobile-phone-v2/mobile-phone.tsx")) && /useSearchParams\(\)\.get\("call"\)/.test(src("app/(mobile)/mobile-phone-v2/mobile-phone.tsx")));
check("the handbook tells support about the reminders and Mark done", /Mark done/.test(src("lib/support/handbook.ts")) && /3 PM/.test(src("lib/support/handbook.ts")));

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
