// The AI desk calls back (owner, 2026-11-23: "check why ai desk didn't call back as promised to client in 5 min" — a
// caller asked "call me back in five minutes", the desk agreed, and it had no way to do it; his choice: "Desk calls
// back itself"; then "show in the ai desk scheduled calls and when"). The pure half: the time out of the caller's
// words, the words said and written, the promise's row, the sweep's verdict — and that every place it must be wired
// is wired.
//   NODE_PATH=.cache/shim/node_modules npx tsx --tsconfig tsconfig.json qa/tests/logic/ai-desk-call-back.check.ts
import fs from "node:fs";
import path from "node:path";
import {
  callBackBriefLines,
  callBackCursor,
  callBackDue,
  callBackGreeting,
  callBackLine,
  callBackScheduled,
  callBackTimeWords,
  callBackVoicemail,
  callBackWaitingLine,
  callBackWhen,
  askedCallBackIn,
  CALL_BACK_NEEDS_NAME,
  CALL_BACK_TOOL,
  CAN_CALL_BACK,
  CANNOT_CALL_BACK,
  cleanCallBacks,
  parseCallBack,
  promisedCallBack,
  relativeMinutes,
  sayableName,
  scheduledCallState,
  WAITING_MARK,
  type CallBack,
} from "../../../src/lib/aiDesk/callBackShared";
import { DESK_TOOLS } from "../../../src/lib/aiDesk/testCall";
import { DEFAULT_DESK, parseDeskSettings } from "../../../src/lib/aiDesk/shared";
import { deskInstructions, EMPTY_PROFILE, factsFor } from "../../../src/lib/aiDesk/profile";
import { buildCallBackMissed, callBackMissedLine } from "../../../src/lib/email/build/deskCallBack";

let fails = 0;
let n = 0;
function check(what: string, cond: unknown, extra: unknown = "") {
  n++;
  if (!cond) {
    fails++;
    console.error(`  ✗ ${what}${extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
  }
}
const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const TZ = "America/Los_Angeles";
// The owner's call: Monday 2026-11-23, 12:16:20 PM Pacific.
const NOW = new Date("2026-11-23T20:16:20Z");
const at = (r: ReturnType<typeof callBackWhen>) => (r.ok ? r.at.toISOString() : `ERR ${r.error}`);
const when = (ask: Parameters<typeof callBackWhen>[0], now = NOW) => callBackWhen(ask, now, TZ);

// ── a length of time in words ────────────────────────────────────────────────────────────────────────────────
{
  const rel: Array<[string, number | null]> = [
    ["in five minutes", 5],
    ["in 5 minutes", 5],
    ["20 mins", 20],
    ["ten minutes or so", 10],
    ["half an hour", 30],
    ["in a half hour", 30],
    ["an hour", 60],
    ["in an hour and a half", 90],
    ["hour and a half", 90],
    ["a couple of hours", 120],
    ["a few minutes", 3],
    ["2 hours", 120],
    ["1.5 hours", 90],
    ["forty-five minutes", 45],
    ["thirty five minutes", 35],
    ["fifteen more minutes", 15],
    ["a quarter of an hour", 15],
    ["3 pm", null],
    ["tomorrow morning", null],
    ["at five", null],
    ["", null],
  ];
  for (const [words, want] of rel) check(`"${words}" is ${want === null ? "no length of time" : `${want} minutes`}`, relativeMinutes(words) === want, relativeMinutes(words));
}

// ── when the caller asked to be called ───────────────────────────────────────────────────────────────────────
{
  check("the owner's case — \"in five minutes\": five minutes from now, to the second", at(when({ minutes: 5 })) === "2026-11-23T20:21:20.000Z", at(when({ minutes: 5 })));
  check("…the number as a string is the same", at(when({ minutes: "5" })) === "2026-11-23T20:21:20.000Z");
  check("…and so are the words, when the model sends them as the time", at(when({ time: "in five minutes" })) === "2026-11-23T20:21:20.000Z", at(when({ time: "in five minutes" })));
  check("\"in 5 minutes\" is never five o'clock", at(when({ time: "in 5 minutes" })) === "2026-11-23T20:21:20.000Z", at(when({ time: "in 5 minutes" })));
  check("…the words they asked in are read when nothing else came", at(when({ asked: "in half an hour" })) === "2026-11-23T20:46:20.000Z", at(when({ asked: "in half an hour" })));
  check("a clock time is today's, on the company's clock", at(when({ time: "3 pm" })) === "2026-11-23T23:00:00.000Z", at(when({ time: "3 pm" })));
  check("\"at 7\", said after noon, is 7 this evening", at(when({ time: "at 7" })) === "2026-11-24T03:00:00.000Z", at(when({ time: "at 7" })));
  check("\"at 9\", said after noon, is 9 tomorrow morning — 9 PM is outside calling hours", at(when({ time: "9" })) === "2026-11-24T17:00:00.000Z", at(when({ time: "9" })));
  check("a time today that has passed is asked about, not moved", !when({ day: "today", time: "9 am" }).ok && /already passed today/.test(at(when({ day: "today", time: "9 am" }))));
  check("\"tomorrow morning\" is 9:30 tomorrow", at(when({ day: "tomorrow", part: "morning" })) === "2026-11-24T17:30:00.000Z", at(when({ day: "tomorrow", part: "morning" })));
  check("\"this evening\" is 6 PM today", at(when({ part: "evening" })) === "2026-11-24T02:00:00.000Z", at(when({ part: "evening" })));
  check("\"in the morning\", said in the afternoon, is tomorrow's", at(when({ time: "in the morning" })) === "2026-11-24T17:30:00.000Z", at(when({ time: "in the morning" })));
  check("a weekday and a time", at(when({ day: "thursday", time: "2 pm" })) === "2026-11-26T22:00:00.000Z", at(when({ day: "thursday", time: "2 pm" })));
  check("a day with no time is asked for a time", !when({ day: "tomorrow" }).ok && /No time was named/.test(at(when({ day: "tomorrow" }))));
  check("nothing at all is asked for a time", !when({}).ok && /No time was named/.test(at(when({}))));
  check("minutes and a clock time that say the same thing: the minutes, exactly", at(when({ minutes: 5, time: "12:21 pm" })) === "2026-11-23T20:21:20.000Z", at(when({ minutes: 5, time: "12:21 pm" })));
  check("…that disagree: the clock time they named", at(when({ minutes: 5, time: "3 pm" })) === "2026-11-23T23:00:00.000Z", at(when({ minutes: 5, time: "3 pm" })));
  // 8 AM – 8 PM, and a week.
  const late = when({ minutes: 600 });
  check("ten hours from now is night: refused with a time to offer", !late.ok && /between 8 AM and 8 PM/.test(at(late)) && /8 AM the next morning/.test(at(late)), at(late));
  const early = when({ day: "tomorrow", time: "7 am" });
  check("7 AM is before the calling hours", !early.ok && /8 AM that day/.test(at(early)), at(early));
  const evening = new Date("2026-11-24T03:58:00Z"); // 7:58 PM Pacific
  check("\"in five minutes\" at 7:58 PM is past 8 PM", !when({ minutes: 5 }, evening).ok);
  check("…\"in one minute\" at 7:58 PM is not", when({ minutes: 1 }, evening).ok);
  const far = when({ minutes: 60 * 24 * 9 });
  check("more than a week away is a message for the team", !far.ok && /more than a week/.test(at(far)) && /take_message/.test(at(far)), at(far));
  check("the day the clocks change keeps the hour (8 AM on the first Sunday of November)", at(callBackWhen({ day: "2027-11-07", time: "8 am" }, new Date("2027-11-06T20:00:00Z"), TZ)) === "2027-11-07T16:00:00.000Z");
}

// ── what the desk is told and says ───────────────────────────────────────────────────────────────────────────
{
  const due = new Date("2026-11-23T20:21:20Z");
  check("the time in the company's words: today", callBackTimeWords(due, NOW, TZ) === "today at 12:21 PM", callBackTimeWords(due, NOW, TZ));
  check("…tomorrow", callBackTimeWords(new Date("2026-11-24T17:30:00Z"), NOW, TZ) === "tomorrow at 9:30 AM");
  check("…a later day by its name", callBackTimeWords(new Date("2026-11-26T22:00:00Z"), NOW, TZ) === "Thursday, November 26 at 2 PM", callBackTimeWords(new Date("2026-11-26T22:00:00Z"), NOW, TZ));
  const said = callBackScheduled(due, NOW, TZ, null);
  check("call_back answers \"scheduled\" with the minutes and the time to say", said.scheduled === true && said.in_minutes === 5 && said.at === "today at 12:21 PM" && /in about 5 minutes \(today at 12:21 PM\)/.test(said.say) && /the number they are calling from/.test(said.say), said);
  check("…and that the goodbye promises nobody else's call (the first practice call added \"the team will call you soon\")", /it is you who calls, so do not say that the team or anyone else will call/.test(said.say) && /do not also tell them that the team or someone else will call/.test(CAN_CALL_BACK));
  check("…the tool asks for a real name, never a stand-in", /never a stand-in such as "Caller"/.test(CALL_BACK_TOOL.parameters.properties.name.description) && /you do not have the caller's name/.test(CALL_BACK_NEEDS_NAME) && /call call_back again as it is/.test(CALL_BACK_NEEDS_NAME));
  const other = callBackScheduled(new Date("2026-11-24T17:30:00Z"), NOW, TZ, "(425) 555-0142");
  check("…a later one by its day, on the number they gave", other.in_minutes === undefined && /tomorrow at 9:30 AM, on \(425\) 555-0142/.test(other.say), other.say);
  // The tool.
  check("call_back is a tool of its own: a name, an about, and the time three ways", CALL_BACK_TOOL.name === "call_back" && CALL_BACK_TOOL.parameters.required.join() === "name,about" && ["minutes", "day", "time", "part", "phone", "asked"].every((k) => k in CALL_BACK_TOOL.parameters.properties));
  check("…never one of the desk's fixed tools (the voice server keeps a copy of those)", !DESK_TOOLS.some((t) => t.name === "call_back"));
  check("the desk that can call back is told how, and that no call back exists before \"scheduled\"", /call_back with the time as they said it/.test(CAN_CALL_BACK) && /exists only once call_back has answered "scheduled"/.test(CAN_CALL_BACK) && /take_message, and no time is promised/.test(CAN_CALL_BACK));
  check("the desk that cannot is told never to agree to a time", /cannot place calls yourself/.test(CANNOT_CALL_BACK) && /do not agree to the time/.test(CANNOT_CALL_BACK) && /take_message/.test(CANNOT_CALL_BACK));
  const facts = factsFor({ name: "Cedar Ridge Builders", phone: "+12065550100", address: null, website: null, trades: ["decks"], hours: [], services: [], bookingUrl: null, timezone: TZ });
  const brief = deskInstructions({ ...EMPTY_PROFILE, greeting: "Hello" }, facts, "ANSWER", "none");
  check("every desk is told never to name a time for a call back by itself", /Never name a time for that call yourself/.test(brief) && /promised only by call_back/.test(brief));
  // Names.
  check("a placeholder is not a name to say", sayableName("Caller") === null && sayableName("") === null && sayableName("there") === null && sayableName("Alex Morgan") === "Alex" && sayableName("J") === null);
  const cb: CallBack = { organizationId: "o1", leadId: "l1", phone: "+12065550142", name: "Alex Morgan", about: "Job: a new cedar deck\nAddress: 14103 302nd Street Southeast, Kent", asked: "in five minutes", dueAt: due.toISOString(), madeAt: NOW.toISOString(), fromCallSid: "CA1", status: "waiting", note: null, callSid: null, endedAt: null };
  check("the call back's hello says what it is, that the line is recorded, and asks for them by name", callBackGreeting("Cedar Ridge Builders", cb.name) === "Hi, this is the AI assistant for Cedar Ridge Builders, calling you back on a recorded line, as you asked. Am I speaking with Alex?");
  check("…with no name it asks for nobody", callBackGreeting("Cedar Ridge Builders", "Caller") === "Hi, this is the AI assistant for Cedar Ridge Builders, calling you back on a recorded line, as you asked.");
  const lines = callBackBriefLines({ cb, company: "Cedar Ridge Builders", nowWords: "Monday, November 23, 2026 at 12:21 PM", timeZone: TZ, now: due, transcript: "Desk: Hello\nCaller: Call me back in five minutes, I'm driving.", canCallBack: true });
  check("the call back's brief: who, when they asked, what about, and the earlier call word for word", /You placed this call to Alex Morgan: today at 12:16 PM they called Cedar Ridge Builders and asked you to call them back \("in five minutes"\)/.test(lines) && /WHAT IT IS ABOUT:\nJob: a new cedar deck/.test(lines) && /THE EARLIER CALL[\s\S]*Caller: Call me back in five minutes, I'm driving\./.test(lines) && /say in one sentence where the earlier call stopped/.test(lines) && /use call_back once more/.test(lines), lines);
  check("…and no promise of another call back where the desk cannot make one", /take a message so the team calls them/.test(callBackBriefLines({ cb, company: "X", nowWords: "now", timeZone: TZ, now: due, transcript: null, canCallBack: false })) && !/THE EARLIER CALL/.test(callBackBriefLines({ cb, company: "X", nowWords: "now", timeZone: TZ, now: due, transcript: null, canCallBack: false })));
  check("the voicemail of a call back says so, with the number to call", callBackVoicemail("Cedar Ridge Builders", "Alex Morgan", "206-555-0100") === "Hi Alex, this is the AI assistant for Cedar Ridge Builders, calling you back as you asked. Sorry we missed you. Please call us back at 206-555-0100 whenever it suits you. Thank you, and have a good day.");
  const waiting = callBackWaitingLine(cb, new Date("2026-11-23T20:19:31Z"), TZ);
  check("a caller who rings in before their call back: the desk is told, and that the promise is off once they talk", /today at 12:16 PM you promised this caller \(Alex Morgan\) a call back today at 12:21 PM, about: Job: a new cedar deck/.test(waiting) && /were about to call them back/.test(waiting) && /call back is off once you have talked/.test(waiting), waiting);
}

// ── a promise nobody wrote down ──────────────────────────────────────────────────────────────────────────────
{
  const desk = (text: string) => [{ role: "caller", text: "Can you call me back in five minutes?" }, { role: "desk", text }];
  for (const said of ["Sure, I'll call you back in five minutes.", "Of course — someone will call you shortly.", "We'll get back to you this afternoon.", "No problem, the team will reach out to you.", "I can give you a call back at three.", "Okay, calling you back in a few."]) check(`a promise in the desk's words: "${said}"`, promisedCallBack(desk(said)));
  for (const said of ["I can book a visit for Thursday at two.", "What is the best number to reach you?", "Thanks for calling, goodbye.", "Would you like someone to call you back?", "If you'd like, I can have the team call you back.", "Do you want me to take a message so we can call you back?"]) check(`no promise: "${said}"`, !promisedCallBack(desk(said)));
  check("an offer and then the promise in the same turn is a promise", promisedCallBack(desk("Would you like a call back? Okay — I'll call you back in five minutes.")));
  check("the caller's own words are never the desk's promise", !promisedCallBack([{ role: "caller", text: "I'll call you back later." }, { role: "desk", text: "Thank you." }]));
  // What the caller asked for, when the desk agreed and the call ended before it was written down.
  const askedIn = (text: string) => askedCallBackIn([{ role: "desk", text: "Hello." }, { role: "caller", text }, { role: "desk", text: "Sure, I can call you back in five minutes." }]);
  check("the caller's \"call me back in five minutes\" is read from their own line", askedIn("I'm driving right now. Can you call me back in five minutes?")?.minutes === 5 && askedIn("Call me in half an hour.")?.minutes === 30 && askedIn("Just ring me back in an hour, okay?")?.minutes === 60);
  check("…never from the desk's line, a clock hour, or words that ask for no call", askedIn("Yes, that works.") === null && askedIn("Call me at five.") === null && askedIn("I'll be home in ten minutes.") === null && askedCallBackIn([{ role: "desk", text: "I can call you back in five minutes." }]) === null);
}

// ── the promise's row, the sweep, the lists ──────────────────────────────────────────────────────────────────
{
  const cb: CallBack = { organizationId: "o1", leadId: "l1", phone: "+12065550142", name: "Alex Morgan", about: "A deck", asked: "in five minutes", dueAt: "2026-11-23T20:21:20.000Z", madeAt: NOW.toISOString(), fromCallSid: "CA1", status: "waiting", note: null, callSid: null, endedAt: null };
  const row = callBackCursor(cb);
  check("the row round-trips, and a waiting one carries the mark the sweep searches for", JSON.stringify(parseCallBack(row)) === JSON.stringify(cb) && row.includes(WAITING_MARK) && row.includes(cb.phone));
  check("…a row that is not waiting does not", !callBackCursor({ ...cb, status: "done" }).includes(WAITING_MARK));
  check("an unreadable row is no promise", parseCallBack("{}") === null && parseCallBack("nope") === null && parseCallBack(null) === null && parseCallBack(JSON.stringify({ ...cb, status: "soon" })) === null);
  const t = (iso: string) => callBackDue(cb, new Date(iso));
  check("the sweep: not yet a minute before, due within half a minute of the time, and after", t("2026-11-23T20:20:00Z") === "not-yet" && t("2026-11-23T20:21:00Z") === "due" && t("2026-11-23T20:22:00Z") === "due" && t("2026-11-23T20:40:00Z") === "due");
  check("…never placed more than half an hour late", t("2026-11-23T20:52:00Z") === "too-late");
  check("…and only a waiting one is ever due", callBackDue({ ...cb, status: "calling" }, new Date("2026-11-23T20:22:00Z")) === "not-yet");
  check("the lead page's line: waiting, calling, missed — nothing once it is done", /will call them back today at 12:21 PM/.test(callBackLine(cb, NOW, TZ)?.text ?? "") && callBackLine({ ...cb, status: "calling" }, NOW, TZ)?.tone === "info" && /could not call them back today at 12:21 PM — the desk is out of minutes\. Please call them\./.test(callBackLine({ ...cb, status: "missed", note: "the desk is out of minutes" }, NOW, TZ)?.text ?? "") && callBackLine({ ...cb, status: "done" }, NOW, TZ) === null && callBackLine({ ...cb, status: "cancelled" }, NOW, TZ) === null);
  const st = (status: CallBack["status"], note: string | null = null) => scheduledCallState({ status, note }).label;
  check("the list's words", st("waiting") === "Waiting" && st("calling") === "Calling now" && st("missed") === "Not placed — call them" && st("cancelled") === "Called off" && st("done", "the desk booked a visit") === "Called" && st("done", "no answer — a voicemail was left") === "Called — no answer");
  // The setting.
  check("call backs are on until the owner turns them off — also for a desk saved before today", DEFAULT_DESK.callBacks.on === true && parseDeskSettings(null).callBacks.on === true && parseDeskSettings(JSON.stringify({ mode: "ANSWER" })).callBacks.on === true && cleanCallBacks(undefined).on === true);
  check("…and off stays off", parseDeskSettings(JSON.stringify({ callBacks: { on: false } })).callBacks.on === false && cleanCallBacks({ on: false }).on === false);
  // The notice.
  const i = { caller: "Alex Morgan", phone: "(206) 555-0142", when: "today at 12:21 PM", about: "A deck", reason: "The desk is out of minutes — add minutes on the AI desk page.", href: "https://app.test/dashboard/leads/l1" };
  const mail = buildCallBackMissed(i);
  check("the team's notice when the desk could not call: who, the number, when, why, and to call them", mail.subject === "Please call Alex Morgan — the AI desk could not call back" && mail.prose?.[0].includes("promised Alex Morgan a call back today at 12:21 PM") === true && mail.prose?.[0].includes("out of minutes") === true && mail.cta?.href === i.href && mail.box?.at(-1)?.type === "cond");
  check("…and its text line", /promised Alex Morgan a call back today at 12:21 PM and could not place it \(The desk is out of minutes — add minutes on the AI desk page\)\. Please call them: \(206\) 555-0142\./.test(callBackMissedLine(i)), callBackMissedLine(i));
}

// ── wired where it must be ───────────────────────────────────────────────────────────────────────────────────
{
  const tool = read("src/app/api/desk/tool/route.ts");
  check("the app runs call_back for the voice server — on a call the desk answers and on its own call to a lead", /if \(name === CALL_BACK\) \{\s*const out = await scheduleCallBack\(r\.token, args\)/.test(tool) && tool.indexOf("name === CALL_BACK") > tool.indexOf('r.token.kind === "outreach"'));
  const live = read("src/lib/aiDesk/liveCall.ts");
  check("a call's brief brings the tool only when the desk can dial, and says which it is", /canBack \? CAN_CALL_BACK : CANNOT_CALL_BACK/.test(live) && /\.\.\.\(canBack \? \[CALL_BACK_TOOL\] : \[\]\)/.test(live));
  check("…and tells the desk about a call back it owes this caller", /owed \? callBackWaitingLine\(owed/.test(live));
  check("the end of a call: no second lead for a call already on one, the unwritten promise caught, the promise off when they rang first", /!row\?\.leadId/.test(live) && /const promised = mayLead && promisedCallBack\(input\.transcript\)/.test(live) && /keepUnwrittenPromise\(\{ organizationId: t\.organizationId, callSid: t\.callSid, from: row\.fromNumber/.test(live) && /lead: mayLead && !kept && !known, promised: promised && !kept && !known/.test(live) && /callerRangFirst\(theirs, t\.callSid\)/.test(live) && /data: \{ leadId: theirs\.leadId \}/.test(live));
  check("a message the desk takes reaches the office as a new lead does", /notifyLeadCreated\(lead\.id\)/.test(live));
  const calls = read("src/lib/aiPhoneCalls.ts");
  check("a promise nobody wrote down makes the lead whatever the summary thinks, and the office is told", /if \(!asJob && !promised && !wanted\) return;/.test(calls) && /told this caller they would be called back/.test(calls) && /notifyLeadCreated\(lead\.id\)/.test(calls));
  const lead = read("src/lib/aiDesk/leadCalls.ts");
  check("the call back is the desk's call to a lead: its own hello, brief, voicemail, and its end written on the promise", /why\?: "smartbook" \| "callback"/.test(lead) && /callBackGreeting\(facts\.name/.test(lead) && /callBackBriefLines\(/.test(lead) && /callBackVoicemail\(/.test(lead) && /closeCallBack\(t\.organizationId, leadId, t\.callSid/.test(lead));
  check("…never the automatic kind: 8 AM–8 PM any day, whatever the desk called them before", /callLead\(cb\.organizationId, cb\.leadId, \{ by: null, auto: false, now, why: "callback", to: cb\.phone \}\)/.test(read("src/lib/aiDesk/callBack.ts")));
  const cron = JSON.parse(read("vercel.json")) as { crons: Array<{ path: string; schedule: string }> };
  check("the sweep runs every minute", cron.crons.some((c) => c.path === "/api/cron/desk-call-backs" && c.schedule === "* * * * *") && /isCronAuthorized\(req\)/.test(read("src/app/api/cron/desk-call-backs/route.ts")) && /sweepCallBacks\(\)/.test(read("src/app/api/cron/desk-call-backs/route.ts")));
  const sweep = read("src/lib/aiDesk/callBack.ts");
  check("the sweep leaves a call back alone when a person reached them first, the lead is closed, or they are on the line", /someone on the team reached them first/.test(sweep) && /the lead was closed/.test(sweep) && /status: "IN_PROGRESS"/.test(sweep));
  check("…and tells the team when the desk could not place it: the trail, the office text, the owner's email", /textOffice\(cb\.organizationId, "lead-assigned", callBackMissedLine\(input\)/.test(sweep) && /sendToMembersByPref\(cb\.organizationId, "lead-assigned", buildCallBackMissed\(input\)/.test(sweep) && /Please call them/.test(sweep));
  const head = read("src/components/v3/ai-desk/desk-workspace-header.tsx");
  const list = read("src/components/v3/ai-desk/desk-scheduled-calls.tsx");
  check("the AI desk's Calls tab opens with Scheduled calls: who, the number, when, and a way to call one off", /!settingsOpen && settings\?\.scheduled \? <DeskScheduledCalls/.test(head) && /data-desk-scheduled/.test(list) && /data-scheduled-cancel/.test(list) && /cancelLeadCallBack\(r\.leadId\)/.test(list) && /Scheduled calls/.test(list));
  check("the setup has the switch, under Call new leads", /<DeskCallBacks desk=\{desk\} \/>/.test(read("src/components/v3/ai-desk/desk-steps.tsx")) && /setDeskCallBacks\(next\)/.test(read("src/components/v3/ai-desk/desk-call-backs.tsx")));
  check("the lead's page says when the desk will call back, with a way to call it off", /data-lead-call-back-cancel/.test(read("src/components/v3/lead-detail-blueprint/lead-visits.tsx")) && /callBackLine\(callBack, now/.test(read("src/app/dashboard/leads/[id]/page.tsx")));
}

console.log(fails ? `ai-desk-call-back: ${fails} of ${n} FAILED` : `ai-desk-call-back: ${n} checks ok`);
process.exit(fails ? 1 : 0);
