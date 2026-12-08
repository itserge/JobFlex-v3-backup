// THE LIGHTS — what the AI desk can do on a call right now (2026-11-26; components/v3/ai-desk/desk-overview deskTasks).
// The AI desk audit of 2026-11-24: "readiness per task instead of 4 of 4". The setup counter said how far the setup
// was and was read as "everything works": Booking counted as done the moment it was switched on — also with "Only
// hours we reserve" and no hours reserved — and nothing said whether the desk could hand a call over, call back or
// text a confirmation. Here: one light per task with its reason, the Booking step no longer done with no hours to
// book from, and where it is wired.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/desk-ready-lights.check.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deskOverview, deskTasks, type DeskTask, type DeskTaskKey } from "../../../src/components/v3/ai-desk/desk-overview";
import type { DeskSettingsData, DeskTaskFacts } from "../../../src/components/v3/settings-blueprint/settings-data";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
};

const balance = { includedMinutes: 150, usedSeconds: 0, includedLeftSeconds: 9000, packSeconds: 0, remainingSeconds: 9000, out: false, low: false, autoTopUp: false };
const facts: DeskTaskFacts = { live: true, hoursMode: "open-hours", reserved: 0, openTimes: 6, canText: true };
const base = {
  assistantOnPlan: true, mode: "ANSWER", forwarding: "none", businessPhone: "(425) 555-0100", forwardCheck: null, paused: false,
  steps: { number: true, profile: true, booking: true, tested: true },
  booking: { enabled: true, hoursWords: "", services: [], hours: [], visits: [] },
  minutes: { balance }, use: { calls: 3 }, voice: "marin",
  answerHours: { limited: false, days: Array.from({ length: 7 }, () => ({ from: "08:00", to: "18:00" })) },
  leadCalls: { on: true, afterMinutes: 5, hours: {}, ready: true, why: null },
  callBacks: { on: true, ready: true, why: null },
  tasks: facts,
} as unknown as DeskSettingsData;
const with_ = (p: Record<string, unknown>) => ({ ...base, ...p }) as unknown as DeskSettingsData;
const tasksWith = (t: Partial<DeskTaskFacts>, p: Record<string, unknown> = {}) => with_({ ...p, tasks: { ...facts, ...t } });
const NUMBER = "(866) 897-5760";
const by = (list: DeskTask[], key: DeskTaskKey) => list.find((t) => t.key === key)!;
const lights = (list: DeskTask[]) => list.map((t) => `${t.key}:${t.light}`).join(" ");

// ── everything set up ──
let list = deskTasks(base, NUMBER);
check("seven lights, in the order a call goes", list.map((t) => t.key).join(",") === "answer,messages,booking,handoff,texts,callbacks,leadcalls", list.map((t) => t.key));
check("everything set up: all seven ready", list.every((t) => t.light === "ok"), lights(list));
check("each says what it does, in a sentence", by(list, "answer").words === "Answering every call." && by(list, "booking").words === "Offers times from your open hours." && by(list, "handoff").words === "Rings (425) 555-0100 when a caller asks for a person." && by(list, "leadcalls").words === "Calls a new lead nobody reached after 5 min.", list.map((t) => t.words));
check("a ready light offers no step to open", list.every((t) => t.tab === null));
check("a fixture with no facts has no lights — nothing is guessed", deskTasks(with_({ tasks: undefined }), NUMBER).length === 0);

// ── answering ──
list = deskTasks(base, null);
check("no number: the desk answers nothing, and says where to get one", by(list, "answer").light === "off" && by(list, "answer").tab === "numbers" && /No desk number yet/.test(by(list, "answer").words));
check("…and nothing that happens on a call is ready either", ["messages", "booking", "handoff", "texts"].every((k) => by(list, k as DeskTaskKey).light === "off" && by(list, k as DeskTaskKey).words === "Not while the desk is not answering."), lights(list));
list = deskTasks(with_({ paused: true }), NUMBER);
check("paused: off, and where calls go meanwhile", by(list, "answer").light === "off" && by(list, "answer").words === "Paused — calls ring (425) 555-0100.", by(list, "answer").words);
list = deskTasks(with_({ assistantOnPlan: false }), NUMBER);
check("not on the plan: off", by(list, "answer").light === "off" && /Not on your plan/.test(by(list, "answer").words));
list = deskTasks(with_({ minutes: { balance: { ...balance, out: true, remainingSeconds: 0 } } }), NUMBER);
check("out of minutes: off, and the minutes step is one press away", by(list, "answer").light === "off" && by(list, "answer").tab === "minutes" && by(list, "booking").light === "off");
list = deskTasks(tasksWith({ live: false }), NUMBER);
check("the live desk not connected: said as that — callers leave a recording", by(list, "answer").light === "warn" && /asked to leave a recording/.test(by(list, "answer").words) && by(list, "booking").words === "Not while the live desk is not connected.", [by(list, "answer"), by(list, "booking").words]);
list = deskTasks(with_({ forwarding: "missed" }), NUMBER);
check("forwarding not confirmed: answering its own number, a warning — the rest still works", by(list, "answer").light === "warn" && by(list, "answer").tab === "numbers" && by(list, "messages").light === "ok" && by(list, "booking").light === "ok", lights(list));
list = deskTasks(with_({ mode: "FORWARD" }), NUMBER);
check("ring my phone first: ready, taking the calls you miss", by(list, "answer").light === "ok" && by(list, "answer").words === "Taking the calls you miss.", by(list, "answer").words);

// ── booking ──
list = deskTasks(with_({ booking: { ...base.booking, enabled: false } }), NUMBER);
check("booking off: off, a message instead, the Booking step one press away", by(list, "booking").light === "off" && by(list, "booking").tab === "booking" && /takes a message instead/.test(by(list, "booking").words));
check("…and no text confirmation with nothing to confirm", by(list, "texts").light === "off" && /Nothing to confirm/.test(by(list, "texts").words));
list = deskTasks(tasksWith({ hoursMode: "reserved", reserved: 0, openTimes: 0 }), NUMBER);
check("“Only hours we reserve” and none reserved: NOT ready, and it says why", by(list, "booking").light === "warn" && /no hours are reserved/.test(by(list, "booking").words) && by(list, "booking").tab === "booking", by(list, "booking"));
list = deskTasks(tasksWith({ hoursMode: "reserved", reserved: 3, openTimes: 0 }), NUMBER);
check("hours reserved, none of them open in 14 days: not now", by(list, "booking").light === "warn" && by(list, "booking").words === "Nothing is open in the next 14 days in the hours you reserved — the desk takes a message instead.", by(list, "booking").words);
list = deskTasks(tasksWith({ openTimes: 0 }), NUMBER);
check("open hours, the calendar full: not now", by(list, "booking").light === "warn" && by(list, "booking").words === "Nothing is open in the next 14 days — the desk takes a message instead.");
list = deskTasks(tasksWith({ hoursMode: "reserved", reserved: 3, openTimes: 4 }), NUMBER);
check("hours reserved and open: ready, from the reserved hours", by(list, "booking").light === "ok" && by(list, "booking").words === "Offers times from the hours you reserved.");
list = deskTasks(tasksWith({ openTimes: null }), NUMBER);
check("the calendar could not be asked: not called 'not now' on a guess", by(list, "booking").light === "ok");
list = deskTasks(base, NUMBER, true);
check("the company's clock is in question: booking is not ready until it is checked", by(list, "booking").light === "warn" && /clock/.test(by(list, "booking").words));

// ── handing over, texting, calling ──
list = deskTasks(with_({ businessPhone: null }), NUMBER);
check("no company phone: the desk cannot hand a call over, and says what it does instead", by(list, "handoff").light === "off" && by(list, "handoff").tab === "numbers" && /takes a message instead/.test(by(list, "handoff").words));
list = deskTasks(with_({ forwarding: "all", forwardCheck: { status: "works" } }), NUMBER);
check("the phone forwards every call to the desk: it cannot ring it back", by(list, "handoff").light === "off" && /forwards every call to the desk/.test(by(list, "handoff").words) && by(list, "answer").light === "ok", by(list, "handoff").words);
list = deskTasks(tasksWith({ canText: false }), NUMBER);
check("no texting number: the confirmation is on the call only", by(list, "texts").light === "off" && /confirmed on the call only/.test(by(list, "texts").words) && by(list, "booking").light === "ok");
list = deskTasks(with_({ callBacks: { on: false, ready: true, why: null }, leadCalls: { on: false, afterMinutes: 5, hours: {}, ready: true, why: null } }), NUMBER);
check("call backs and calls to new leads switched off: off, said as that", by(list, "callbacks").words === "Turned off." && by(list, "leadcalls").words === "Turned off." && by(list, "callbacks").light === "off");
list = deskTasks(with_({ callBacks: { on: true, ready: false, why: "Phone calls aren't connected yet" }, leadCalls: { on: true, afterMinutes: 5, hours: {}, ready: false, why: "Phone calls aren't connected yet." } }), NUMBER);
check("on, and the desk cannot dial: not now, with why — one full stop either way", by(list, "callbacks").light === "warn" && by(list, "callbacks").words === "Phone calls aren't connected yet." && by(list, "leadcalls").words === "Phone calls aren't connected yet.", [by(list, "callbacks").words, by(list, "leadcalls").words]);
list = deskTasks(with_({ paused: true }), NUMBER);
check("its own calls do not hang on the desk answering: a paused desk's switches read as they are", by(list, "callbacks").light === "ok" && by(list, "leadcalls").light === "ok");

// ── the setup counter is honest about booking ──
let o = deskOverview(base, NUMBER, 0, true);
check("all set: 4 of 4, booking on", o.count === 4 && o.done.booking && o.tabs.booking.words === "Booking on");
o = deskOverview(tasksWith({ hoursMode: "reserved", reserved: 0, openTimes: 0 }), NUMBER, 0, true);
check("“Only hours we reserve” with none reserved: Booking is NOT done — 3 of 4, and it is the next step", o.count === 3 && !o.done.booking && o.next === "booking" && o.tabs.booking.tone === "check" && o.tabs.booking.words === "No hours reserved", [o.count, o.tabs.booking]);
o = deskOverview(tasksWith({ hoursMode: "reserved", reserved: 2, openTimes: 0 }), NUMBER, 0, true);
check("hours reserved: the step is done (a full calendar is the light's business, not the setup's)", o.done.booking && o.count === 4);
o = deskOverview(with_({ tasks: undefined }), NUMBER, 0, true);
check("a fixture with no facts counts as before", o.done.booking && o.count === 4);
o = deskOverview(with_({ steps: { number: true, profile: true, booking: false, tested: true }, tasks: { ...facts, hoursMode: "reserved", reserved: 0 } }), NUMBER, 0, true);
check("booking off stays 'Messages only'", !o.done.booking && o.tabs.booking.words === "Messages only");

// ── where it is wired ──
const src = (p: string) => readFileSync(join(__dirname, "../../../src", p), "utf8");
const loader = src("lib/settings/loadSettingsData.ts");
check("the page asks the calendar the way a call asks, and only when booking is on", /bookingSettings\?\.enabled \? openTimes\(organizationId, null, 14\)/.test(loader) && /canTextCallers\(organizationId\)/.test(loader) && /readDeskHours\(organizationId\)/.test(loader) && /live: voiceServerConfigured\(\) && !!voiceStreamUrl\(\)/.test(loader));
check("a calendar that could not be read is 'not looked', never 'nothing open'", /openTimes: !bookingSettings\?\.enabled \|\| !open \? null : open\.ok \? open\.times\.length : 0/.test(loader));
const steps = src("components/v3/ai-desk/desk-steps.tsx");
check("the setup screen draws the lights above the checklist, the state in words", /data-desk-tasks/.test(steps) && /"Ready" : t\.light === "warn" \? "Not now" : "Off"/.test(steps) && steps.indexOf("data-desk-tasks") < steps.indexOf('id="desk-panels"'));
check("a light that a setup step fixes opens that step", /onClick=\{\(\) => go\(t\.tab!\)\}/.test(steps) && /t\.tab && t\.light !== "ok"/.test(steps));
check("the phone-size preview draws them too", /data-desk-tasks/.test(src("components/v3/mobile-ai-desk/mobile-ai-desk.tsx")));
check("the handbook tells support about the lights", /On a call right now/.test(src("lib/support/handbook.ts")) && /No hours reserved/.test(src("lib/support/handbook.ts")));

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
