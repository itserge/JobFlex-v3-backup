// The AI desk calls back — the whole way through, at the data level (owner, 2026-11-23: a caller asked "call me back
// in five minutes", the desk said yes, and no call went out). Against a throwaway company in a COPY of a database,
// removed at the end; Twilio is a little server of this check's own (TWILIO_API_BASE, dev only), so no call is placed.
//
//   DATABASE_URL=file:/path/to/a/COPY.db NODE_PATH=.cache/shim/node_modules npx tsx --tsconfig tsconfig.json qa/tests/logic/ai-desk-call-back-flow.check.ts
//
// Covered: the tool writes the promise on a lead and answers with the time to say · nothing is dialled before the
// time · the sweep dials at the time, once, from the desk's number · the call back's hello, brief (the earlier call
// word for word) and voicemail · how it ended is written on the promise · a person who reached them first, a caller
// who rang in first, a team member's "Don't call" — each calls it off · the desk that cannot dial promises nothing ·
// Twilio's no, or the switch turned off, tells the team to call · a promise nobody wrote down still makes the lead.
import "../_lib/_server-only";
import http from "node:http";
import type { AddressInfo } from "node:net";

for (const k of ["SMTP_HOST", "SMTP_USER", "RESEND_API_KEY", "OPENAI_API_KEY", "TWILIO_MESSAGING_SERVICE_SID"]) process.env[k] = "";
process.env.TWILIO_ACCOUNT_SID = "ACqa00000000000000000000000000cb";
process.env.TWILIO_AUTH_TOKEN = "qa-only";
process.env.TWILIO_PHONE_NUMBER = "+18665550190";
process.env.TWILIO_APP_URL = "https://www.jobflex.app";
process.env.VOICE_SERVER_URL = "wss://voice.qa.invalid";
process.env.VOICE_SERVER_SECRET = "qa-only-secret";

import { PrismaClient } from "@prisma/client";
import { indexVoiceNumber, readDeskSettings, saveDeskSettings } from "../../../src/lib/aiDesk/numbers";
import { DEFAULT_DESK } from "../../../src/lib/aiDesk/shared";
import { EMPTY_PROFILE } from "../../../src/lib/aiDesk/profile";
import { startInboundCall } from "../../../src/lib/aiPhoneCalls";
import { callBrief, finishCall, takeMessage } from "../../../src/lib/aiDesk/liveCall";
import { deskCanCallBack, finishLeadCall, leadCallAnswered, leadCallBrief, leadCallStatus, readLeadCall } from "../../../src/lib/aiDesk/leadCalls";
import { cancelCallBack, scheduleCallBack, scheduledCalls, sweepCallBacks } from "../../../src/lib/aiDesk/callBack";
import { readCallBack } from "../../../src/lib/aiDesk/callBackStore";
import { scheduledCallState } from "../../../src/lib/aiDesk/callBackShared";
import { verifyCallToken, type CallToken } from "../../../src/lib/aiDesk/voiceToken";

const db = new PrismaClient();
const TAG = "qa-deskcb";
const DESK = "+18665550191";
let failures = 0;
let n = 0;
const check = (label: string, ok: unknown, detail: unknown = ""): void => {
  n++;
  if (!ok) {
    failures++;
    console.error(`  ✗ ${label}${detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
  }
};

// ── Twilio, for this check only ────────────────────────────────────────────────────────────────────────────────
type Placed = { To: string; From: string; Url: string; sid: string };
const placed: Placed[] = [];
let refuse = false;
const twilio = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    res.setHeader("content-type", "application/json");
    if (refuse) {
      res.statusCode = 400;
      res.end(JSON.stringify({ message: "The number is not reachable" }));
      return;
    }
    const p = new URLSearchParams(body);
    const sid = `CA${TAG}out${placed.length + 1}`;
    placed.push({ To: p.get("To") ?? "", From: p.get("From") ?? "", Url: p.get("Url") ?? "", sid });
    res.statusCode = 201;
    res.end(JSON.stringify({ sid }));
  });
});

// Monday 2026-11-23, 12:16:20 PM Pacific — the owner's call.
const NOW = new Date("2026-11-23T20:16:20Z");
const plus = (seconds: number, from = NOW) => new Date(from.getTime() + seconds * 1000);
const BASE = "https://www.jobflex.app";
let sidN = 0;
const sid = () => `CA${TAG}in${++sidN}`;

async function main() {
  await new Promise<void>((r) => twilio.listen(0, "127.0.0.1", r));
  process.env.TWILIO_API_BASE = `http://127.0.0.1:${(twilio.address() as AddressInfo).port}`;

  await db.organization.deleteMany({ where: { slug: { startsWith: TAG } } });
  await db.user.deleteMany({ where: { email: { startsWith: `${TAG}-` } } });
  await db.syncState.deleteMany({ where: { key: `voicenum:${DESK}` } });
  await db.aiPhoneCall.deleteMany({ where: { callSid: { startsWith: `CA${TAG}` } } });
  const org = await db.organization.create({ data: { name: "Cedar Ridge Builders", slug: `${TAG}-${Date.now()}`, timezone: "America/Los_Angeles" } });
  const id = org.id;
  // A JobFlex admin works in it: the desk is on whatever the plan (lib/platformAdminSeat), with the top tier's minutes.
  const admin = await db.user.create({ data: { email: `${TAG}-${Date.now()}@platform.jobflex.local`, name: "QA admin", isPlatformAdmin: true } });
  await db.membership.create({ data: { userId: admin.id, organizationId: id, role: "OWNER" } });
  await indexVoiceNumber(id, DESK);
  await saveDeskSettings(id, { ...DEFAULT_DESK, profile: { ...EMPTY_PROFILE, greeting: "Hello, it's Cedar Ridge Builders on a recorded line. How can I help you?", about: "Cedar Ridge Builders builds decks." } });

  const inbound = async (from: string) => {
    const callSid = sid();
    await startInboundCall(callSid, from, DESK, id);
    const token: CallToken = { callSid, organizationId: id, from, exp: Date.now() + 600_000 };
    return { callSid, token };
  };
  const leads = () => db.lead.count({ where: { organizationId: id } });
  const said = (o: unknown) => (o && typeof o === "object" && "output" in o ? ((o as { output: Record<string, unknown> }).output ?? {}) : {});

  try {
    // 1. The desk can promise a call back, and its brief says so.
    const can = await deskCanCallBack(id);
    check("the desk can call back: Twilio, its number, its setup, minutes", can.ok, can.ok ? "" : can.why);
    const A = "+12065550142";
    const a = await inbound(A);
    const brief = await callBrief({ callSid: a.callSid, organizationId: id, from: A });
    check("a call's brief brings call_back and says how", brief.ok && (brief.tools ?? []).some((t) => (t as { name?: string }).name === "call_back") && /CALLING BACK: you can call a caller back yourself/.test(brief.instructions) && !/CALL BACK WAITING/.test(brief.instructions));

    // 2. "Call me back in five minutes."
    const about = "Job: a new cedar deck\nAddress: 14103 302nd Street Southeast, Kent, WA 98042";
    const r = await scheduleCallBack(a.token, { minutes: 5, name: "Alex Morgan", about, asked: "in five minutes" }, NOW);
    const out = said(r);
    check("call_back answers \"scheduled\", the time to say, and marks the call as done", r.ok && r.outcome === "done" && out.scheduled === true && out.in_minutes === 5 && out.at === "today at 12:21 PM" && /in about 5 minutes/.test(String(out.say)), r);
    const lead = await db.lead.findFirst({ where: { organizationId: id, phone: A } });
    check("the promise is on a lead: their name, number, the job, and that the desk will call", !!lead && lead.name === "Alex Morgan" && lead.source === "phone" && /a new cedar deck/.test(lead.description ?? "") && /Call back: they asked to be called back — the AI desk calls them today at 12:21 PM\./.test(lead.description ?? "") && /14103 302nd Street Southeast/.test(lead.address ?? ""), lead);
    const leadId = lead?.id ?? "";
    const rowA = await db.aiPhoneCall.findUnique({ where: { callSid: a.callSid } });
    check("…the call on the Phone page points at it", rowA?.leadId === leadId && /^Call back today at 12:21 PM/.test(rowA?.summary ?? ""), rowA?.summary);
    let cb = await readCallBack(id, leadId);
    check("…waiting, due five minutes on, with what it is about", cb?.status === "waiting" && cb.dueAt === plus(300).toISOString() && cb.phone === A && cb.fromCallSid === a.callSid && cb.asked === "in five minutes" && cb.about === about, cb);
    check("…on the lead's trail", (await db.activityEvent.count({ where: { leadId, summary: { contains: "will call Alex Morgan back today at 12:21 PM" } } })) === 1);
    let list = await scheduledCalls(id, NOW);
    check("the AI desk's list shows it: who, the number, when", list.length === 1 && list[0].status === "waiting" && list[0].name === "Alex Morgan" && list[0].phone === "(206) 555-0142" && list[0].when === "today at 12:21 PM" && list[0].about === "Job: a new cedar deck", list);
    check("nothing is dialled when the promise is made", placed.length === 0);

    // 3. The call ends: no second lead, the promise stands.
    const talkA = [{ role: "desk", text: "Hello, it's Cedar Ridge Builders on a recorded line. How can I help you?" }, { role: "caller", text: "I need a new cedar deck but I'm driving. Call me back in five minutes." }, { role: "desk", text: "Of course, Alex. I'll call you back in about five minutes." }];
    await finishCall({ callSid: a.callSid, organizationId: id }, { outcome: "done", transcript: talkA, seconds: 124, booked: null, messageTaken: false });
    check("the call's end makes no second lead and leaves the promise waiting", (await leads()) === 1 && (await readCallBack(id, leadId))?.status === "waiting");

    // 4. Not before the time; then at the time, once.
    let s = await sweepCallBacks(plus(120));
    check("two minutes on: nothing is dialled", s.placed === 0 && s.waiting === 1 && placed.length === 0, s);
    s = await sweepCallBacks(plus(280));
    check("at the minute it falls due: the desk dials", s.placed === 1 && placed.length === 1, s);
    const p1 = placed[0];
    check("…their number, from the desk's own, to the lead-call route", p1?.To === A && p1.From === DESK && p1.Url === `${BASE}/api/twilio/voice/lead-call?l=${leadId}&o=${id}`, p1);
    cb = await readCallBack(id, leadId);
    const lc = await readLeadCall(leadId);
    check("…the promise is \"calling\", on that call", cb?.status === "calling" && cb.callSid === p1?.sid && lc?.callback === true && lc.auto === false && lc.status === "calling", { cb, lc });
    const rowOut = await db.aiPhoneCall.findUnique({ where: { callSid: p1?.sid ?? "" } });
    check("…an outgoing call on the Phone page, on the lead", rowOut?.direction === "OUTBOUND" && rowOut.leadId === leadId && rowOut.toNumber === A && /called back, as they asked/.test(rowOut.summary ?? ""), rowOut);
    s = await sweepCallBacks(plus(340));
    check("the next minute: not dialled a second time", s.placed === 0 && placed.length === 1, s);

    // 5. They pick up: the call back's hello and brief.
    const xml = await leadCallAnswered(id, leadId, { CallSid: p1.sid, AnsweredBy: "human", To: A }, BASE);
    const tokenValue = /<Parameter name="token" value="([^"]+)"/.exec(xml)?.[1] ?? "";
    const leadToken = verifyCallToken(tokenValue);
    check("a person answers: the live desk, on a token for this lead and number", /<Stream /.test(xml) && leadToken?.kind === "lead" && leadToken.ref === leadId && leadToken.from === A, xml.slice(0, 200));
    const lb = leadToken ? await leadCallBrief(leadToken) : null;
    check("the hello says it is the call back they asked for, on a recorded line, and asks for them", lb?.ok === true && lb.greeting === "Hi, this is the AI assistant for Cedar Ridge Builders, calling you back on a recorded line, as you asked. Am I speaking with Alex?", lb && lb.ok ? lb.greeting : lb);
    check("the brief has what it is about and the earlier call word for word", lb?.ok === true && /asked you to call them back \("in five minutes"\)/.test(lb.instructions) && /WHAT IT IS ABOUT:\nJob: a new cedar deck/.test(lb.instructions) && /THE EARLIER CALL[\s\S]*Caller: I need a new cedar deck but I'm driving\. Call me back in five minutes\./.test(lb.instructions) && !/you sent us/.test(lb.instructions));
    check("…and the desk's tools, with do_not_call and call_back", lb?.ok === true && ["open_times", "book_visit", "take_message", "do_not_call", "call_back"].every((name) => lb.tools.some((t) => (t as { name?: string }).name === name)));

    // 6. It ends: written on the promise, the lead marked reached.
    if (leadToken) await finishLeadCall(leadToken, { outcome: "done", transcript: [{ role: "desk", text: "Hi, calling you back." }, { role: "caller", text: "Yes, this is Alex." }], seconds: 61, booked: null, messageTaken: true });
    cb = await readCallBack(id, leadId);
    check("the promise is done, with what the desk got done", cb?.status === "done" && cb.note === "the desk took a message" && !!cb.endedAt, cb);
    check("…and the lead is marked reached", !!(await db.lead.findUnique({ where: { id: leadId }, select: { contactedAt: true } }))?.contactedAt);
    list = await scheduledCalls(id, plus(400));
    check("the list keeps it as called", list.length === 1 && scheduledCallState(list[0]).label === "Called", list);

    // 7. A machine answers: the call back's own voicemail, and "no answer" on the promise.
    const B = "+12065550143";
    const b = await inbound(B);
    await scheduleCallBack(b.token, { minutes: 5, name: "Sarah Lee", about: "Job: a fence repair" }, NOW);
    await finishCall({ callSid: b.callSid, organizationId: id }, { outcome: "done", transcript: [{ role: "caller", text: "Call me in five." }, { role: "desk", text: "Will do." }], seconds: 20, booked: null, messageTaken: false });
    const leadB = (await db.lead.findFirst({ where: { organizationId: id, phone: B } }))?.id ?? "";
    await sweepCallBacks(plus(290));
    const p2 = placed[1];
    const vm = await leadCallAnswered(id, leadB, { CallSid: p2?.sid ?? "", AnsweredBy: "machine_end_beep", To: B }, BASE);
    check("a machine: the voicemail says it is the call back they asked for, with the desk's number", /Hi Sarah, this is the AI assistant for Cedar Ridge Builders, calling you back as you asked\. Sorry we missed you\. Please call us back at 866-555-0191/.test(vm) && /<Hangup\/>/.test(vm), vm.replace(/\s+/g, " ").slice(0, 260));
    await leadCallStatus(id, leadB, { CallStatus: "completed", CallSid: p2?.sid ?? "", CallDuration: "21" });
    cb = await readCallBack(id, leadB);
    check("…and the promise says so", cb?.status === "done" && cb.note === "no answer — a voicemail was left" && scheduledCallState({ status: "done", note: cb.note }).label === "Called — no answer", cb);
    check("…on the lead's trail too", (await db.activityEvent.count({ where: { leadId: leadB, summary: { contains: "called Sarah Lee back as promised: no answer — a voicemail was left" } } })) === 1);

    // 8. A person on the team reached them first.
    const C = "+12065550144";
    const c = await inbound(C);
    await scheduleCallBack(c.token, { minutes: 5, name: "Mike Johnson", about: "A roof leak" }, NOW);
    const leadC = (await db.lead.findFirst({ where: { organizationId: id, phone: C } }))?.id ?? "";
    await db.lead.update({ where: { id: leadC }, data: { contactedAt: plus(60) } });
    const before = placed.length;
    s = await sweepCallBacks(plus(290));
    cb = await readCallBack(id, leadC);
    check("someone on the team reached them first: the desk does not call", s.cancelled === 1 && placed.length === before && cb?.status === "cancelled" && cb.note === "someone on the team reached them first", { s, cb });

    // 9. They ring in before the time and talk.
    const D = "+12065550145";
    const d1 = await inbound(D);
    await scheduleCallBack(d1.token, { time: "3 pm", name: "Dana Cruz", about: "A deck quote" }, NOW);
    await finishCall({ callSid: d1.callSid, organizationId: id }, { outcome: "done", transcript: [{ role: "caller", text: "Call me at three." }, { role: "desk", text: "I will." }], seconds: 30, booked: null, messageTaken: false });
    const leadD = (await db.lead.findFirst({ where: { organizationId: id, phone: D } }))?.id ?? "";
    check("a clock time is kept on the company's clock", (await readCallBack(id, leadD))?.dueAt === "2026-11-23T23:00:00.000Z");
    const d2 = await inbound(D);
    const briefD = await callBrief({ callSid: d2.callSid, organizationId: id, from: D });
    check("they ring in first: the desk is told about the call back it owes them", briefD.ok && /CALL BACK WAITING: today at 12:16 PM you promised this caller \(Dana Cruz\) a call back today at 3 PM, about: A deck quote/.test(briefD.instructions), briefD.ok ? briefD.instructions.slice(-420) : briefD);
    const count = await leads();
    await finishCall({ callSid: d2.callSid, organizationId: id }, { outcome: "done", transcript: [{ role: "desk", text: "I was about to call you back." }, { role: "caller", text: "I have a minute now." }], seconds: 76, booked: null, messageTaken: false });
    cb = await readCallBack(id, leadD);
    check("…and once they have talked, the promise is off — the call is on their lead, no second lead", cb?.status === "cancelled" && cb.note === "they called in first" && (await leads()) === count && (await db.aiPhoneCall.findUnique({ where: { callSid: d2.callSid } }))?.leadId === leadD, cb);
    // …they ring in again and ask for another time: the same lead, one promise — the new one.
    const O = "+12065550156";
    const o1 = await inbound(O);
    await scheduleCallBack(o1.token, { minutes: 30, name: "Omar Diaz", about: "A patio" }, NOW);
    await finishCall({ callSid: o1.callSid, organizationId: id }, { outcome: "done", transcript: [{ role: "caller", text: "Call me in thirty minutes." }, { role: "desk", text: "Will do." }], seconds: 30, booked: null, messageTaken: false });
    const leadO = (await db.lead.findFirst({ where: { organizationId: id, phone: O } }))?.id ?? "";
    const o2 = await inbound(O);
    const moved = await scheduleCallBack(o2.token, { minutes: 60, name: "Omar Diaz", about: "A patio — make it an hour" }, plus(120));
    await finishCall({ callSid: o2.callSid, organizationId: id }, { outcome: "done", transcript: [{ role: "caller", text: "Make it an hour instead." }, { role: "desk", text: "Done." }], seconds: 20, booked: null, messageTaken: false });
    cb = await readCallBack(id, leadO);
    check("they ring in and ask for another time: one lead, one promise — the new time", moved.ok && said(moved).scheduled === true && (await db.lead.count({ where: { organizationId: id, phone: O } })) === 1 && cb?.status === "waiting" && cb.dueAt === plus(120 + 3600).toISOString() && cb.fromCallSid === o2.callSid && (await scheduledCalls(id, plus(130))).filter((x) => x.leadId === leadO).length === 1, cb);
    await cancelCallBack(id, leadO, admin.id);

    // …a ring that nobody speaks on changes nothing.
    const E = "+12065550146";
    const e1 = await inbound(E);
    await scheduleCallBack(e1.token, { minutes: 30, name: "Eli Park", about: "Gutters" }, NOW);
    const leadE = (await db.lead.findFirst({ where: { organizationId: id, phone: E } }))?.id ?? "";
    const e2 = await inbound(E);
    await finishCall({ callSid: e2.callSid, organizationId: id }, { outcome: "voicemail", transcript: [{ role: "desk", text: "Hello?" }], seconds: 5, booked: null, messageTaken: false });
    check("a ring nobody spoke on leaves the promise waiting", (await readCallBack(id, leadE))?.status === "waiting");

    // 10. A team member's "Don't call".
    const off = await cancelCallBack(id, leadE, admin.id);
    cb = await readCallBack(id, leadE);
    check("\"Don't call\": called off, by the team, on the trail — and only once", off.ok && cb?.status === "cancelled" && cb.note === "called off by the team" && !(await cancelCallBack(id, leadE, admin.id)).ok && (await db.activityEvent.count({ where: { leadId: leadE, summary: { contains: "was called off" } } })) === 1, cb);

    // 11. What the desk will not promise.
    const F = "+12065550147";
    const f = await inbound(F);
    const night = await scheduleCallBack(f.token, { minutes: 600, name: "Fay Wu", about: "A porch" }, NOW);
    check("a time at night: refused in words, nothing written", night.ok && /between 8 AM and 8 PM/.test(String(said(night).error)) && (await db.lead.count({ where: { organizationId: id, phone: F } })) === 0, night);
    const none = await scheduleCallBack(f.token, { name: "Fay Wu", about: "A porch" }, NOW);
    check("no time named: the desk is told to ask", none.ok && /No time was named/.test(String(said(none).error)));
    const abroad = await scheduleCallBack({ ...f.token, from: "+442071234567" }, { minutes: 5, name: "Fay Wu", about: "A porch" }, NOW);
    check("a number the desk cannot call: it asks for another", abroad.ok && /no US or Canadian number/.test(String(said(abroad).error)));

    // …no name for a caller nobody knows: asked for once, then scheduled as they are.
    const M = "+12065550154";
    const mc = await inbound(M);
    const noName = await scheduleCallBack(mc.token, { minutes: 5, name: "Caller", about: "A floor" }, NOW);
    check("no name: the desk is told to ask for it, and nothing is written yet", noName.ok && /you do not have the caller's name/.test(String(said(noName).error)) && (await db.lead.count({ where: { organizationId: id, phone: M } })) === 0, noName);
    const still = await scheduleCallBack(mc.token, { minutes: 5, name: "", about: "A floor" }, NOW);
    check("…asked once and still none: scheduled as they are", still.ok && said(still).scheduled === true && (await db.lead.findFirst({ where: { organizationId: id, phone: M } }))?.name === "Caller" && (await db.syncState.count({ where: { key: `deskcbname:${mc.callSid}` } })) === 0, still);
    await finishCall({ callSid: mc.callSid, organizationId: id }, { outcome: "done", transcript: [{ role: "caller", text: "Five minutes." }, { role: "desk", text: "Will do." }], seconds: 30, booked: null, messageTaken: false });
    await cancelCallBack(id, (await db.lead.findFirst({ where: { organizationId: id, phone: M } }))?.id ?? "", admin.id);

    // 12. Twilio says no: the team is told to call.
    refuse = true;
    const g = await scheduleCallBack(f.token, { minutes: 5, name: "Fay Wu", about: "A porch" }, NOW);
    const leadF = (await db.lead.findFirst({ where: { organizationId: id, phone: F } }))?.id ?? "";
    // While they are still on the line with the desk, the sweep waits.
    s = await sweepCallBacks(plus(290));
    check("still on the line with the desk when it falls due: the sweep waits a minute", s.held === 1 && s.missed === 0 && (await readCallBack(id, leadF))?.status === "waiting", s);
    await finishCall({ callSid: f.callSid, organizationId: id }, { outcome: "done", transcript: [{ role: "caller", text: "Five minutes, please." }, { role: "desk", text: "Will do." }], seconds: 300, booked: null, messageTaken: false });
    s = await sweepCallBacks(plus(350));
    cb = await readCallBack(id, leadF);
    check("Twilio refuses the call: the promise is \"missed\", with why", g.ok && s.missed === 1 && cb?.status === "missed" && /couldn't be placed/.test(cb.note ?? ""), { s, cb });
    check("…and the lead's trail tells the team to call them, with the number", (await db.activityEvent.count({ where: { leadId: leadF, summary: { contains: "could not call Fay Wu back today at 12:21 PM" } } })) === 1 && (await db.activityEvent.count({ where: { leadId: leadF, summary: { contains: "Please call them — (206) 555-0147" } } })) === 1);
    list = await scheduledCalls(id, plus(400));
    check("…the list says so", scheduledCallState(list.find((x) => x.leadId === leadF) ?? { status: "waiting", note: null }).label === "Not placed — call them");
    refuse = false;

    // 13. The switch off: nothing is promised, and one promised before is handed to the team.
    const H = "+12065550148";
    const h = await inbound(H);
    await scheduleCallBack(h.token, { minutes: 5, name: "Hana Ito", about: "Siding" }, NOW);
    const leadH = (await db.lead.findFirst({ where: { organizationId: id, phone: H } }))?.id ?? "";
    await finishCall({ callSid: h.callSid, organizationId: id }, { outcome: "done", transcript: [{ role: "caller", text: "Five minutes." }, { role: "desk", text: "Will do." }], seconds: 30, booked: null, messageTaken: false });
    await saveDeskSettings(id, { ...(await readDeskSettings(id)), callBacks: { on: false } });
    const offBrief = await callBrief({ callSid: h.callSid, organizationId: id, from: "+12065550149" });
    check("turned off: the brief brings no call_back and tells the desk never to agree to a time", offBrief.ok && !(offBrief.tools ?? []).some((t) => (t as { name?: string }).name === "call_back") && /you cannot place calls yourself/.test(offBrief.instructions));
    const no = await scheduleCallBack(h.token, { minutes: 5, name: "X", about: "Y" }, NOW);
    check("…and the tool, if called anyway, says to take a message", no.ok && /cannot place a call back yourself/.test(String(said(no).error)));
    const dialled = placed.length;
    s = await sweepCallBacks(plus(290));
    cb = await readCallBack(id, leadH);
    check("…a promise made before it was turned off is not dialled: the team is told", s.missed === 1 && placed.length === dialled && cb?.status === "missed" && /turned off/.test(cb.note ?? ""), { s, cb });
    await saveDeskSettings(id, { ...(await readDeskSettings(id)), callBacks: { on: true } });

    // 14. Too late is not placed late.
    const I = "+12065550150";
    const i = await inbound(I);
    await scheduleCallBack(i.token, { minutes: 5, name: "Ivan Roe", about: "A shed" }, NOW);
    const leadI = (await db.lead.findFirst({ where: { organizationId: id, phone: I } }))?.id ?? "";
    await finishCall({ callSid: i.callSid, organizationId: id }, { outcome: "done", transcript: [{ role: "caller", text: "Five minutes." }, { role: "desk", text: "Will do." }], seconds: 30, booked: null, messageTaken: false });
    const dialled2 = placed.length;
    s = await sweepCallBacks(plus(300 + 31 * 60));
    check("more than half an hour late: not dialled, the team is told", s.missed === 1 && placed.length === dialled2 && (await readCallBack(id, leadI))?.status === "missed", s);

    // 15. A promise nobody wrote down.
    const J = "+12065550151";
    const j = await inbound(J);
    const countJ = await leads();
    await finishCall({ callSid: j.callSid, organizationId: id }, { outcome: "voicemail", transcript: [{ role: "caller", text: "Can someone call me back about a quote?" }, { role: "desk", text: "Sure, someone will call you back shortly." }], seconds: 40, booked: null, messageTaken: false });
    const leadJ = await db.lead.findFirst({ where: { organizationId: id, phone: J } });
    check("the desk said it would call and wrote nothing down: a lead is made, saying so", (await leads()) === countJ + 1 && /told this caller they would be called back, and no message was written down\. Please call them\./.test(leadJ?.description ?? "") && (await db.aiPhoneCall.findUnique({ where: { callSid: j.callSid } }))?.leadId === leadJ?.id, leadJ?.description);
    const K = "+12065550152";
    const k = await inbound(K);
    const countK = await leads();
    await finishCall({ callSid: k.callSid, organizationId: id }, { outcome: "voicemail", transcript: [{ role: "caller", text: "What are your hours?" }, { role: "desk", text: "Eight to five. Would you like someone to call you back?" }, { role: "caller", text: "No thanks." }], seconds: 25, booked: null, messageTaken: false });
    check("an offer the caller turned down is no promise: no lead", (await leads()) === countK);

    // …and when they said how long, the desk keeps the promise itself: written at the call's end, as the tool would have.
    const N = "+12065550155";
    const nc = await inbound(N);
    const countN = await leads();
    const t0 = Date.now();
    await finishCall({ callSid: nc.callSid, organizationId: id }, { outcome: "voicemail", transcript: [{ role: "caller", text: "I'm driving right now. Can you call me back in five minutes?" }, { role: "desk", text: "Sure, I can call you back in five minutes. What's your name?" }], seconds: 15, booked: null, messageTaken: false });
    const leadN = await db.lead.findFirst({ where: { organizationId: id, phone: N } });
    cb = leadN ? await readCallBack(id, leadN.id) : null;
    const dueIn = cb ? Date.parse(cb.dueAt) - t0 : 0;
    check("the desk agreed to \"in five minutes\" and the caller hung up before it was written: the call back is scheduled anyway", (await leads()) === countN + 1 && cb?.status === "waiting" && cb.phone === N && dueIn > 295_000 && dueIn < 320_000 && /I'm driving right now/.test(cb.about) && cb.asked.includes("call me back in five minutes"), { cb, dueIn });
    check("…its lead says the desk will call, not \"please call them\"", /the AI desk calls them/.test(leadN?.description ?? "") && !/Please call them/.test(leadN?.description ?? "") && (await db.aiPhoneCall.findUnique({ where: { callSid: nc.callSid } }))?.leadId === leadN?.id, leadN?.description);
    if (leadN) await cancelCallBack(id, leadN.id, admin.id);

    // 16. A plain message still makes its lead, and says nothing of a call back.
    const L = "+12065550153";
    const l = await inbound(L);
    const m = await takeMessage(id, l.callSid, { name: "Lou Kim", phone: L, about: "Please call about an invoice" });
    const leadL = m.ok ? await db.lead.findUnique({ where: { id: m.leadId } }) : null;
    check("take_message answers with its lead, as before", m.ok && leadL?.name === "Lou Kim" && !/Call back:/.test(leadL?.description ?? ""));
  } finally {
    // The notices sent after the answer (afterResponse) run detached here: let them finish before the rows go.
    await new Promise((r) => setTimeout(r, 1500));
    await db.aiPhoneCall.deleteMany({ where: { organizationId: id } }).catch(() => null);
    const leadIds = (await db.lead.findMany({ where: { organizationId: id }, select: { id: true } })).map((x) => x.id);
    await db.syncState.deleteMany({ where: { OR: [{ key: { startsWith: `deskcb:${id}:` } }, { key: `aidesk:${id}` }, { key: `voicenum:${DESK}` }, { key: { in: leadIds.map((x) => `leadcall:${x}`) } }, { key: { startsWith: `callout:CA${TAG}` } }, { key: { startsWith: `deskcbname:CA${TAG}` } }] } }).catch(() => null);
    await db.organization.deleteMany({ where: { id } }).catch(() => null);
    await db.user.deleteMany({ where: { id: admin.id } }).catch(() => null);
    twilio.close();
  }
}

main()
  .catch((err) => {
    failures++;
    console.error(err);
  })
  .finally(async () => {
    await db.$disconnect();
    console.log(failures ? `ai-desk-call-back-flow: ${failures} of ${n} FAILED` : `ai-desk-call-back-flow: ${n} checks ok`);
    process.exit(failures ? 1 : 0);
  });
