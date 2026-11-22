// A call to a company's number — data-level check of lib/aiDesk (2026-10-13).
//
//   DATABASE_URL=file:/path/to/a/COPY.db npx tsx --tsconfig tsconfig.json qa/tests/logic/ai-desk-route.check.ts
//
// Against a throwaway company in the given database, removed at the end, pass or fail.
// No network: no Twilio env, so nothing is bought and the webhook's signature check is
// the dev one. Covered:
//   1. the number index: a dialed number (in any writing) finds its company; a released one does not
//   2. a number nobody registered is answered for the first company, as before
//   3. the desk's mode: ANSWER → the assistant's greeting names the company and a call row is written;
//      FORWARD → the company phone rings, and the dial result hangs up a finished call or takes the message
//   4. the settings round-trip
//   5. a company on the Free plan with no phone to ring: "can't take your call" — unless a JobFlex admin works in it
//      (lib/platformAdminSeat): then the desk answers, on the top tier's minutes, and its own calls to leads are not
//      refused for the plan (owner, 2026-11-22: his own Free company's desk told every caller it could not take the call)
//   6. the hours the desk answers in (owner, 2026-11-22; lib/aiDesk/answerHours): inside them the live desk; outside
//      them the business phone rings, else a message — never the live desk; a night that runs past midnight; any time
//   7. the hours the desk calls new leads in: 9 AM–7 PM Monday to Saturday until a company sets its own, inside
//      8 AM–8 PM; a person's press of the button is not held to them
import "../_lib/_server-only";
for (const k of ["SMTP_HOST", "SMTP_USER", "RESEND_API_KEY", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "OPENAI_API_KEY"]) process.env[k] = "";

import { PrismaClient } from "@prisma/client";
import { forgetVoiceNumber, indexVoiceNumber, organizationForCall, readDeskSettings, saveDeskSettings } from "../../../src/lib/aiDesk/numbers";
import { afterDialTwiml, assistantOnPlan, companyForCall, inboundTwiml } from "../../../src/lib/aiDesk/calls";
import { deskBalanceFor, includedDeskMinutes } from "../../../src/lib/aiDesk/minutes";
import { inCallingHours, leadCallHoursFor, leadCallReadiness } from "../../../src/lib/aiDesk/leadCalls";
import type { AnswerDay } from "../../../src/lib/aiDesk/answerHours";

const db = new PrismaClient();
const TAG = "qa-aidesk";
const NUMBER = "+18665550199";
const FREE_NUMBER = "+18665550198";
let failures = 0;
const check = (label: string, ok: boolean, detail = ""): void => {
  if (!ok) failures++;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}${detail ? ": " + detail : ""}`);
};

let freeId = "";
let adminId = "";

async function main() {
  await db.organization.deleteMany({ where: { slug: { startsWith: TAG } } });
  await db.syncState.deleteMany({ where: { key: { in: [`voicenum:${NUMBER}`, `voicenum:${FREE_NUMBER}`] } } });
  await db.user.deleteMany({ where: { email: { startsWith: `${TAG}-admin-` } } });
  const org = await db.organization.create({ data: { name: "QA Desk Roofing", slug: `${TAG}-${Date.now()}`, phone: "(425) 555-0100" } });
  await db.syncState.deleteMany({ where: { key: `aidesk:${org.id}` } });
  const base = "https://www.jobflex.app";
  try {
    // 1. the index
    await indexVoiceNumber(org.id, NUMBER);
    check("a dialed number finds its company, however it is written", (await organizationForCall(NUMBER)) === org.id && (await organizationForCall("(866) 555-0199")) === org.id && (await organizationForCall("8665550199")) === org.id);
    check("a number nobody registered finds no company", (await organizationForCall("+18665550100")) === null && (await organizationForCall("")) === null);
    // 2. the fallback
    const first = await companyForCall("+18665550100");
    check("…but is answered for the first company, as before", !!first && first.id !== org.id);
    // 3. ANSWER
    const a = await inboundTwiml({ to: NUMBER, from: "+12065550123", callSid: `CA${TAG}1`, base });
    const dial = /<Dial /.test(a);
    const record = /<Record[\s>]/.test(a) && a.includes("Thanks for calling QA Desk Roofing.");
    check("ANSWER (or a plan without the assistant): the assistant greets by the company's name, or the company phone rings", record || dial, a.replace(/\s+/g, " ").slice(0, 160));
    if (record) {
      const row = await db.aiPhoneCall.findUnique({ where: { callSid: `CA${TAG}1` } });
      check("…and the call is on the company's Phone page", row?.organizationId === org.id && row.fromNumber === "+12065550123");
    }
    // FORWARD
    await saveDeskSettings(org.id, { mode: "FORWARD" });
    const f = await inboundTwiml({ to: NUMBER, from: "+12065550123", callSid: `CA${TAG}2`, base });
    check("FORWARD: the company phone rings, the caller's number as caller ID, back to the dial result", /<Dial action="https:\/\/www\.jobflex\.app\/api\/twilio\/voice\/dial" method="POST" timeout="25">\+14255550100<\/Dial>/.test(f), f.replace(/\s+/g, " ").slice(0, 160));
    const done = await afterDialTwiml({ to: NUMBER, from: "+12065550123", callSid: `CA${TAG}2`, base, dialStatus: "completed" });
    check("a conversation that ended hangs up — no voicemail after it", /<Hangup\/>/.test(done) && !/<Record/.test(done));
    const missed = await afterDialTwiml({ to: NUMBER, from: "+12065550123", callSid: `CA${TAG}3`, base, dialStatus: "no-answer" });
    check("no answer: the assistant takes the message, or the caller is told to try again", (/<Record[\s>]/.test(missed) && missed.includes("QA Desk Roofing")) || /try again later/.test(missed), missed.replace(/\s+/g, " ").slice(0, 120));
    // 4. settings
    check("the desk settings round-trip", (await readDeskSettings(org.id)).mode === "FORWARD");
    // released
    await forgetVoiceNumber(NUMBER);
    check("a released number finds no company", (await organizationForCall(NUMBER)) === null);

    // 5. the Free plan, no phone to ring — and the same company once a JobFlex admin works in it
    const free = await db.organization.create({ data: { name: "QA Desk Free Co", slug: `${TAG}-free-${Date.now()}` } });
    freeId = free.id;
    await db.subscription.create({ data: { organizationId: free.id, plan: "FREE", status: "FREE", provider: "MANUAL" } });
    await indexVoiceNumber(free.id, FREE_NUMBER);
    const closed = await inboundTwiml({ to: FREE_NUMBER, from: "+12065550123", callSid: `CA${TAG}5`, base });
    check("a Free company with no phone to ring: the caller is told to try again later", /can't take your call right now/.test(closed) && /<Hangup\/>/.test(closed) && !/<Record|<Stream/.test(closed), closed.replace(/\s+/g, " ").slice(0, 160));
    check("…its desk is not on the plan and has no minutes", !(await assistantOnPlan(free.id)) && (await includedDeskMinutes(free.id)) === 0 && (await deskBalanceFor(free.id)).out);
    const admin = await db.user.create({ data: { email: `${TAG}-admin-${Date.now()}@platform.jobflex.local`, name: "Platform admin", isPlatformAdmin: true } });
    adminId = admin.id;
    await db.membership.create({ data: { userId: admin.id, organizationId: free.id, role: "OWNER" } });
    const open = await inboundTwiml({ to: FREE_NUMBER, from: "+12065550123", callSid: `CA${TAG}6`, base });
    check("the same company with a JobFlex admin in it: the desk answers — never \"can't take your call\"", !/can't take your call/.test(open) && (/<Stream /.test(open) || (/<Record[\s>]/.test(open) && open.includes("QA Desk Free Co"))), open.replace(/\s+/g, " ").slice(0, 200));
    const row6 = await db.aiPhoneCall.findUnique({ where: { callSid: `CA${TAG}6` } });
    check("…the call is on its Phone page", row6?.organizationId === free.id);
    const bal = await deskBalanceFor(free.id);
    check("…on the top tier's minutes, not the Free plan's none", (await assistantOnPlan(free.id)) && (await includedDeskMinutes(free.id)) === 500 && !bal.out, JSON.stringify({ included: await includedDeskMinutes(free.id), out: bal.out }));
    const missedAdmin = await afterDialTwiml({ to: FREE_NUMBER, from: "+12065550123", callSid: `CA${TAG}7`, base, dialStatus: "no-answer" });
    check("…a call nobody picked up goes to the desk too", !/can't take your call/.test(missedAdmin), missedAdmin.replace(/\s+/g, " ").slice(0, 160));
    const ready = await leadCallReadiness(free.id);
    check("…and its own calls to leads are never refused for the plan", ready.ok || !/isn't on your plan|this month's calls|out of minutes/.test(ready.why), ready.ok ? "" : ready.why);

    // 6. the hours the desk answers in. The voice server "set up" for this part, so the live desk (<Stream>) and a
    // message (<Record>) can be told apart. Seattle time; 2026-11-22 is a Sunday.
    process.env.VOICE_SERVER_URL = "wss://voice.qa.invalid";
    process.env.VOICE_SERVER_SECRET = "qa-only-secret";
    await db.organization.update({ where: { id: free.id }, data: { timezone: "America/Los_Angeles" } });
    const tue10 = new Date("2026-11-24T18:00:00Z"); // Tuesday 10 AM
    const tue22 = new Date("2026-11-25T06:00:00Z"); // Tuesday 10 PM
    const wed7 = new Date("2026-11-25T15:00:00Z"); // Wednesday 7 AM
    const wed9 = new Date("2026-11-25T17:00:00Z"); // Wednesday 9 AM
    const sat10 = new Date("2026-11-28T18:00:00Z"); // Saturday 10 AM
    const sun3 = new Date("2026-11-29T11:00:00Z"); // Sunday 3 AM
    const d: AnswerDay = { from: "08:00", to: "18:00" };
    const office = { limited: true, days: [null, d, d, d, d, d, null] };
    const night = { limited: true, days: Array.from({ length: 7 }, (): AnswerDay => ({ from: "18:00", to: "08:00" })) };
    let n = 0;
    const call = (now: Date) => inboundTwiml({ to: FREE_NUMBER, from: "+12065550123", callSid: `CA${TAG}h${++n}`, base, now });
    const live = (x: string) => /<Stream /.test(x) && !/<Record|<Dial/.test(x);
    const message = (x: string) => /<Record[\s>]/.test(x) && x.includes("QA Desk Free Co") && !/<Stream|<Dial|can't take your call/.test(x);
    const short = (x: string) => x.replace(/\s+/g, " ").slice(0, 170);
    const set = async (patch: Partial<Awaited<ReturnType<typeof readDeskSettings>>>) => saveDeskSettings(free.id, { ...(await readDeskSettings(free.id)), ...patch });

    await set({ mode: "ANSWER", forwarding: "none", answerHours: office });
    const inHours = await call(tue10);
    check("answering Mon–Fri 8 to 6, Tuesday 10 AM: the live desk answers", live(inHours), short(inHours));
    const outNoPhone = await call(sat10);
    check("…Saturday, no business phone to ring: the caller leaves a message — not the live desk, not \"can't take your call\"", message(outNoPhone), short(outNoPhone));
    await db.organization.update({ where: { id: free.id }, data: { phone: "(425) 555-0111" } });
    const outPhone = await call(sat10);
    check("…Saturday, with a business phone: it rings", /<Dial [^>]*>\+14255550111<\/Dial>/.test(outPhone) && !/<Stream|<Record/.test(outPhone), short(outPhone));
    const outMissed = await afterDialTwiml({ to: FREE_NUMBER, from: "+12065550123", callSid: `CA${TAG}h${++n}`, base, dialStatus: "no-answer", now: sat10 });
    check("…and when nobody picks it up: a message, not the live desk", message(outMissed), short(outMissed));
    const inPhone = await call(tue10);
    check("…inside the hours the desk still answers; the phone is not rung", live(inPhone), short(inPhone));
    await set({ forwarding: "all" });
    const outLoop = await call(sat10);
    check("…a phone that forwards every call to the desk is never rung from here: a message", message(outLoop), short(outLoop));

    await set({ mode: "FORWARD", forwarding: "none" });
    const fwdIn = await afterDialTwiml({ to: FREE_NUMBER, from: "+12065550123", callSid: `CA${TAG}h${++n}`, base, dialStatus: "no-answer", now: tue10 });
    const fwdOut = await afterDialTwiml({ to: FREE_NUMBER, from: "+12065550123", callSid: `CA${TAG}h${++n}`, base, dialStatus: "no-answer", now: sat10 });
    check("ring my phone first: a missed call inside the hours goes to the live desk", live(fwdIn), short(fwdIn));
    check("…outside them: a message", message(fwdOut), short(fwdOut));

    await set({ mode: "ANSWER", answerHours: night });
    check("6 PM to 8 AM: the desk answers at 10 PM and at 7 the next morning", live(await call(tue22)) && live(await call(wed7)));
    const day = await call(wed9);
    check("…and at 9 AM the business phone rings", /<Dial /.test(day) && !/<Stream/.test(day), short(day));
    await set({ answerHours: { limited: false, days: night.days } });
    check("any time: the desk answers at 9 AM and at 3 AM Sunday", live(await call(wed9)) && live(await call(sun3)));
    await saveDeskSettings(free.id, JSON.parse(JSON.stringify({ mode: "ANSWER" })));
    check("a desk saved before there were hours answers at any time", live(await call(sun3)) && !(await readDeskSettings(free.id)).answerHours.limited);
    delete process.env.VOICE_SERVER_URL;
    delete process.env.VOICE_SERVER_SECRET;

    // 7. the hours the desk calls new leads in
    const tz = "America/Los_Angeles";
    const mon859 = new Date("2026-11-23T16:59:00Z");
    const mon9 = new Date("2026-11-23T17:00:00Z");
    const mon19 = new Date("2026-11-24T03:00:00Z");
    const sun10 = new Date("2026-11-29T18:00:00Z");
    const sun21 = new Date("2026-11-30T05:00:00Z");
    check("the automatic call, nothing set: 9 AM–7 PM, Monday to Saturday, as before", inCallingHours(mon9, tz, true) && !inCallingHours(mon859, tz, true) && !inCallingHours(mon19, tz, true) && inCallingHours(sat10, tz, true) && !inCallingHours(sun10, tz, true));
    const own = { from: 600, to: 900, days: [true, false, false, false, false, false, false] };
    check("…a company's own hours and days replace them (10 AM–3 PM, Sundays)", inCallingHours(sun10, tz, true, own) && !inCallingHours(mon9, tz, true, own) && !inCallingHours(sat10, tz, true, own));
    check("a person's press of the button: 8 AM–8 PM any day, whatever the company set — and never at night", inCallingHours(mon859, tz, false, own) && inCallingHours(sun10, tz, false, own) && !inCallingHours(sun21, tz, false, own) && !inCallingHours(sun3, tz, false));
    const before = await leadCallHoursFor(free.id);
    check("a company that set nothing is read as 9 AM–7 PM, Monday to Saturday", before.from === 540 && before.to === 1140 && before.days.join() === "false,true,true,true,true,true,true");
    await set({ leadCalls: { on: false, afterMinutes: 10, hours: own } });
    const after = await leadCallHoursFor(free.id);
    check("…and what it saves is what its automatic calls keep to", JSON.stringify(after) === JSON.stringify(own));
  } finally {
    if (adminId) await db.membership.deleteMany({ where: { userId: adminId } }).catch(() => null);
    if (adminId) await db.user.delete({ where: { id: adminId } }).catch(() => null);
    if (freeId) {
      await db.subscription.deleteMany({ where: { organizationId: freeId } }).catch(() => null);
      await db.syncState.deleteMany({ where: { key: { in: [`voicenum:${FREE_NUMBER}`, `aidesk:${freeId}`] } } }).catch(() => null);
      await db.organization.delete({ where: { id: freeId } }).catch(() => null);
    }
    await db.aiPhoneCall.deleteMany({ where: { callSid: { startsWith: `CA${TAG}` } } });
    await db.syncState.deleteMany({ where: { key: { in: [`voicenum:${NUMBER}`, `aidesk:${org.id}`] } } });
    await db.organization.delete({ where: { id: org.id } }).catch(() => null);
    await db.$disconnect();
  }
}

main()
  .then(() => {
    console.log(failures ? `\n${failures} check(s) FAILED` : "\nall checks passed");
    process.exit(failures ? 1 : 0);
  })
  .catch((e) => {
    console.error(e);
    process.exit(2);
  });
