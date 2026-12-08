// The call's result card — the whole way through, at the data level (2026-11-25; lib/aiDesk/callResult, the AI desk
// audit's "a clear action at the end of each call"). Against a throwaway company in a COPY of a database, removed at
// the end. No model, no Twilio, no mail: every send is off.
//
//   DATABASE_URL=file:/path/to/a/COPY.db NODE_PATH=.cache/shim/node_modules npx tsx --tsconfig tsconfig.json qa/tests/logic/desk-call-result-flow.check.ts
//
// Covered: what a call asks the calendar is kept while it runs and taken into its outcome when it ends · a new caller
// who asked for a time that was not open and hung up is put on a lead that says so — with no model to guess it · a
// caller with a lead on file gains the line on that lead, never a second lead · a caller who asked and then booked is
// "booked", with nothing left of the asking · a plain question, a silent line and a promise nobody wrote down each
// keep their own facts · the desk's own call back is on the card with its time · the Calls page's card for each, and
// "done" once a visit is booked for them · CRM Today lists the callers who wanted a visit, once · a client told
// "someone will call you back" is on the promise tracker, once.
import "../_lib/_server-only";

for (const k of ["SMTP_HOST", "SMTP_USER", "RESEND_API_KEY", "OPENAI_API_KEY", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_PHONE_NUMBER", "TWILIO_MESSAGING_SERVICE_SID"]) process.env[k] = "";

import { PrismaClient } from "@prisma/client";
import { startInboundCall } from "../../../src/lib/aiPhoneCalls";
import { bookVisit, checkTime, finishCall, openTimes, readCallOutcome, takeMessage } from "../../../src/lib/aiDesk/liveCall";
import { noteCallAsk } from "../../../src/lib/aiDesk/callAsks";
import { deskPromise } from "../../../src/lib/aiDesk/onFile";
import { askedForVisit, callResult, cleanAsks, nextStepState, NOTHING_AFTER, wantedShort, type CallFacts } from "../../../src/lib/aiDesk/callResult";
import { writeCallBack } from "../../../src/lib/aiDesk/callBackStore";
import { isPageLocked } from "../../../src/lib/customPageAccess";

const db = new PrismaClient();
const TAG = "qa-deskresult";
const DESK = "+18665550193";
const TZ = "America/Los_Angeles";
let failures = 0;
let n = 0;
const check = (label: string, ok: unknown, detail: unknown = ""): void => {
  n++;
  if (!ok) {
    failures++;
    console.error(`  ✗ ${label}${detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
  }
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let sidN = 0;

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL (a COPY of a database) is needed.");
  await db.organization.deleteMany({ where: { slug: { startsWith: TAG } } });
  await db.aiPhoneCall.deleteMany({ where: { callSid: { startsWith: `CA${TAG}` } } });
  const org = await db.organization.create({ data: { name: "Cedar Ridge Builders", slug: `${TAG}-${Date.now()}`, timezone: TZ } });
  const id = org.id;
  const call = async (from: string): Promise<string> => {
    const sid = `CA${TAG}${String(++sidN).padStart(4, "0")}${Date.now()}`;
    await startInboundCall(sid, from, DESK, id);
    return sid;
  };
  const leads = (phone: string) => db.lead.findMany({ where: { organizationId: id, phone }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, status: true, description: true, contactedAt: true } });
  const scratch = (sid: string) => db.syncState.findUnique({ where: { key: `callasks:${sid}` }, select: { cursor: true } });
  const talk = [
    { role: "desk", text: "Hello, it's Cedar Ridge on a recorded line. How can I help you?" },
    { role: "caller", text: "Can someone come Thursday at two to look at my closet?" },
    { role: "desk", text: "Thursday at two is not open. I have Friday at ten or Monday at one." },
    { role: "caller", text: "No, those don't work. Thanks anyway." },
  ];
  /** The card for a call, as the Calls page works it out, from what is kept beside it. */
  const card = async (sid: string, over: Partial<CallFacts> = {}) => {
    const o = await readCallOutcome(sid);
    const row = await db.aiPhoneCall.findUnique({ where: { callSid: sid }, select: { endedAt: true, startedAt: true, direction: true } });
    if (!o || !row) return null;
    return callResult(
      { direction: row.direction === "OUTBOUND" ? "OUTBOUND" : "INBOUND", outcome: o.outcome, at: row.endedAt ?? row.startedAt, booked: o.appointmentId ? { startsAt: null, with: null } : null, messageTaken: o.messageTaken, callBackAt: o.callBackAt ? new Date(o.callBackAt) : null, promised: o.promised === true, asks: cleanAsks(o.asks), spoke: typeof o.spoke === "boolean" ? o.spoke : null, error: o.error ?? null, owner: null, ...over },
      TZ,
    );
  };

  try {
    // ── a new caller asks for a time that is not open, and hangs up ──
    const A = "+14255550151";
    let sid = await call(A);
    await noteCallAsk(sid, { offered: 2, notOpen: "Thursday, November 26 at 2:00 PM" });
    await noteCallAsk(sid, { offered: 2 });
    check("what the call asked the calendar is kept while it runs", cleanAsks(JSON.parse((await scratch(sid))?.cursor ?? "null"))?.offered === 4 && cleanAsks(JSON.parse((await scratch(sid))?.cursor ?? "null"))?.notOpen[0] === "Thursday, November 26 at 2:00 PM", (await scratch(sid))?.cursor);
    await finishCall({ callSid: sid, organizationId: id }, { outcome: "voicemail", transcript: talk, seconds: 48, booked: null, messageTaken: false });
    check("…and taken off the scratch row when the call ends", (await scratch(sid)) === null);
    let o = await readCallOutcome(sid);
    check("the call's outcome keeps the facts: what it asked, that they spoke, no promise", askedForVisit(cleanAsks(o?.asks)) && o?.spoke === true && o?.promised === false && o?.callBackAt === null && o?.seconds === 48, o);
    let rows = await leads(A);
    check("a lead is made — with no model to guess that it should be", rows.length === 1 && rows[0].status === "NEW", rows.length);
    check("the lead opens with what happened and what to do", /^Wanted a visit — none was booked on the call\. They asked for Thursday, November 26 at 2:00 PM — not open\. The desk offered other times, and none was booked\. Please call them to set a time\./.test(rows[0]?.description ?? ""), rows[0]?.description);
    check("the call's row points at it", (await db.aiPhoneCall.findUnique({ where: { callSid: sid }, select: { leadId: true } }))?.leadId === rows[0]?.id);
    check("the lead's trail says why it exists", (await db.activityEvent.findMany({ where: { organizationId: id, leadId: rows[0]?.id }, select: { summary: true } })).some((e) => /asked the AI desk about a visit \(\+14255550151\) — none was booked/.test(e.summary ?? "")));
    let c = await card(sid);
    check("the card: wanted a visit — not booked, the team calls to set a time", c?.kind === "no-time" && c.owed && c.next === "Call them and set a time for the visit." && /Thursday, November 26 at 2:00 PM — not open/.test(c.why ?? ""), c);
    // The quality check (2026-11-26, lib/aiDesk/callQuality), worked out as the call ended: the hello said "recorded";
    // with no model the lead is named by its number and has no job or address; nothing promised; the voice server
    // sent no counts here, so "short answers" is not checked.
    const q1 = o?.quality;
    check("its quality check is kept beside it: the hello passed; name, job and address missed", q1?.total === 5 && q1.passed === 2 && q1.checks.map((k) => `${k.key}:${k.ok ? 1 : 0}`).join(" ") === "recorded:1 name:0 job:0 address:0 next:1", q1 && q1.checks.map((k) => `${k.key}:${k.ok ? 1 : 0}`));

    // ── the same person rings again and asks again: their lead, never a second ──
    sid = await call(A);
    await noteCallAsk(sid, { none: "nothing-open", notOpen: "Saturday, November 28" });
    const before = rows[0].description ?? "";
    await finishCall({ callSid: sid, organizationId: id }, { outcome: "done", transcript: [{ role: "caller", text: "Anything on Saturday?" }, { role: "desk", text: "Nothing is open near Saturday, I'm sorry." }], seconds: 20, booked: null, messageTaken: false });
    rows = await leads(A);
    check("a caller on file who asks again: still one lead", rows.length === 1, rows.length);
    check("the lead gained the dated line under what it said", (rows[0].description ?? "").startsWith(before) && /\n\nCalled again \w{3} \d+\. Wanted a visit — none was booked on the call\. They asked for Saturday, November 28 — not open\. Please call them to set a time\.$/.test(rows[0].description ?? ""), (rows[0].description ?? "").slice(-200));
    check("the trail tells the team to set a time", (await db.activityEvent.findMany({ where: { organizationId: id, leadId: rows[0].id }, select: { summary: true } })).some((e) => /called again and asked the AI desk about a visit — none was booked\. Please call them to set a time\.$/.test(e.summary ?? "")));
    check("that call is the lead's too", (await db.aiPhoneCall.findUnique({ where: { callSid: sid }, select: { leadId: true } }))?.leadId === rows[0].id);
    c = await card(sid);
    check("its card says nothing was open near the day they asked", c?.kind === "no-time" && c.why === "They asked for Saturday, November 28 — not open.", c?.why);

    // ── the calendar itself says why there is nothing: asked through the desk's own two tools ──
    const none = await checkTime(id, { service: null, day: "tomorrow", time: "3 am", part: null });
    check("check_time answers in the desk's words either way", none.ok || typeof none.error === "string");
    const times = await openTimes(id, null, 14);
    check("the stand-in company has times to book", times.ok && times.times.length > 0, times.ok ? times.times.length : times.error);
    await db.organization.update({ where: { id }, data: { bookingSettingsJson: JSON.stringify({ enabled: false }) } });
    const off = await openTimes(id, null, 14);
    check("booking by phone off: a plain reason beside the desk's words", !off.ok && off.none === "booking-off" && /take a message/.test(off.error), off);
    const offCheck = await checkTime(id, { service: null, day: "tomorrow", time: "2 pm", part: null });
    check("…from check_time too", !offCheck.ok && offCheck.none === "booking-off", offCheck);
    await db.organization.update({ where: { id }, data: { bookingSettingsJson: null } });

    // ── a caller who asked, then booked ──
    if (times.ok && times.times.length > 0) {
      const B = "+14255550152";
      sid = await call(B);
      await noteCallAsk(sid, { offered: 2, notOpen: "Thursday, November 26 at 2:00 PM" });
      const booked = await bookVisit(id, sid, { timeId: times.times[0].id, name: "Lee Park", phone: B, address: "500 Main St, Bothell WA", notes: "Job: Garage shelves" });
      check("the visit is booked", booked.ok, booked);
      await finishCall({ callSid: sid, organizationId: id }, { outcome: "done", transcript: talk, seconds: 90, booked: booked.ok ? { appointmentId: booked.appointmentId } : null, messageTaken: false });
      o = await readCallOutcome(sid);
      check("booked: nothing is left of the asking", o?.appointmentId !== null && (o?.asks ?? null) === null && (await scratch(sid)) === null, o);
      rows = await leads(B);
      check("the lead says nothing about a visit that was not booked", rows.length === 1 && !/Wanted a visit/.test(rows[0].description ?? ""), rows[0]?.description);
      c = await card(sid);
      check("the card: booked a visit, nobody owes a call", c?.kind === "booked" && !c.owed, c);

      // …and a visit booked afterwards for the first caller settles their card.
      const firstLead = (await leads(A))[0];
      const firstSid = (await db.aiPhoneCall.findFirst({ where: { organizationId: id, leadId: firstLead.id }, orderBy: { startedAt: "asc" }, select: { callSid: true } }))?.callSid ?? "";
      const owedCard = await card(firstSid);
      check("the first caller's step is still to do", owedCard && nextStepState(owedCard, NOTHING_AFTER, new Date(), TZ).state === "open");
      check("a visit booked for them since: done", owedCard && nextStepState(owedCard, { ...NOTHING_AFTER, visitAt: new Date() }, new Date(), TZ).state === "done");
    }

    // ── a plain question, a silent line, a promise nobody wrote down ──
    const C = "+14255550153";
    sid = await call(C);
    await finishCall({ callSid: sid, organizationId: id }, { outcome: "done", transcript: [{ role: "desk", text: "Hello." }, { role: "caller", text: "Are you open on Saturdays?" }, { role: "desk", text: "Yes, nine to two." }], seconds: 15, booked: null, messageTaken: false });
    o = await readCallOutcome(sid);
    c = await card(sid);
    check("a plain question: answered, nothing asked of the calendar, no lead with no model", (o?.asks ?? null) === null && o?.spoke === true && c?.kind === "answered" && !c.owed && (await leads(C)).length === 0, [o, c?.kind]);
    sid = await call(C);
    await finishCall({ callSid: sid, organizationId: id }, { outcome: "done", transcript: [{ role: "desk", text: "Hi, Cedar Ridge." }, { role: "caller", text: "Are you open Sunday?" }, { role: "desk", text: "No, Monday to Saturday." }], seconds: 30, booked: null, messageTaken: false, heard: { interruptions: 4, nudges: 0, late: 1, ignored: 2 } });
    o = await readCallOutcome(sid);
    check("the voice server's counts are kept, and a caller who cut in 4 times fails 'short answers'", o?.heard?.interruptions === 4 && o.quality?.checks.find((k) => k.key === "listened")?.ok === false, o?.heard);
    check("…a hello without 'recorded' is missed; a question needs no name or address", o?.quality?.checks.map((k) => `${k.key}:${k.ok ? 1 : 0}`).join(" ") === "recorded:0 next:1 listened:0", o?.quality?.checks.map((k) => `${k.key}:${k.ok ? 1 : 0}`));
    sid = await call(C);
    await finishCall({ callSid: sid, organizationId: id }, { outcome: "voicemail", transcript: [{ role: "desk", text: "Hello, it's Cedar Ridge. How can I help you?" }], seconds: 6, booked: null, messageTaken: false });
    o = await readCallOutcome(sid);
    c = await card(sid);
    check("a line nobody spoke on: said so, nothing to do", o?.spoke === false && c?.kind === "silent" && !c.owed, [o?.spoke, c?.kind]);
    const D = "+14255550154";
    sid = await call(D);
    await finishCall({ callSid: sid, organizationId: id }, { outcome: "done", transcript: [{ role: "caller", text: "Can someone call me about a roof?" }, { role: "desk", text: "Of course. Someone from the team will call you back today." }], seconds: 25, booked: null, messageTaken: false });
    o = await readCallOutcome(sid);
    c = await card(sid);
    check("a promise nobody wrote down: kept as that, the team calls", o?.promised === true && c?.kind === "promised" && c.owed && (await leads(D)).length === 1, [o?.promised, c?.kind]);
    sid = await call(D);
    await noteCallAsk(sid, { offered: 2 });
    await finishCall({ callSid: sid, organizationId: id }, { outcome: "failed", transcript: [], seconds: 0, booked: null, messageTaken: false, error: "session never opened" });
    c = await card(sid);
    check("the desk could not start: the reason, and a call back owed", c?.kind === "failed" && c.owed && /session never opened/.test(c.why ?? ""), c);

    // ── a message from a caller who asked about a visit ──
    const E = "+14255550155";
    sid = await call(E);
    await noteCallAsk(sid, { offered: 3 });
    const m = await takeMessage(id, sid, { name: "Ana Cruz", phone: E, about: "Job: Pantry shelves\nPrefers: Saturday morning" });
    await finishCall({ callSid: sid, organizationId: id }, { outcome: "done", transcript: talk, seconds: 70, booked: null, messageTaken: true });
    o = await readCallOutcome(sid);
    c = await card(sid);
    check("a message after hearing the times: one lead, the message's", m.ok && (await leads(E)).length === 1 && !/Wanted a visit — none was booked/.test((await leads(E))[0].description ?? ""));
    check("its card: took a message — and says they wanted a visit", c?.kind === "message" && c.why === "The desk read out open times, and none was booked." && c.next === "Call them back and set a time for the visit.", c);

    // ── the desk's own call back, set on a call ──
    const F = "+14255550156";
    sid = await call(F);
    const cbLead = await takeMessage(id, sid, { name: "Raj Patel", phone: F, about: "Deck repair." }, { callBack: "today at 4:00 PM" });
    const due = new Date(Date.now() + 20 * 60_000);
    if (cbLead.ok) await writeCallBack({ organizationId: id, leadId: cbLead.leadId, phone: F, name: "Raj Patel", about: "Deck repair.", asked: "in twenty minutes", dueAt: due.toISOString(), madeAt: new Date().toISOString(), fromCallSid: sid, status: "waiting", note: null, callSid: null, endedAt: null });
    await finishCall({ callSid: sid, organizationId: id }, { outcome: "done", transcript: [{ role: "caller", text: "Call me back in twenty minutes." }, { role: "desk", text: "I will call you back then." }], seconds: 30, booked: null, messageTaken: false });
    o = await readCallOutcome(sid);
    c = await card(sid);
    check("a call back the desk set on the call is on its outcome, with the time", o?.callBackAt === due.toISOString(), o?.callBackAt);
    check("the card: the desk calls them itself, at that time — the team owes nothing", c?.kind === "call-back" && c.whoKind === "desk" && c.by?.at === due.toISOString() && !c.owed, c);
    check("…waiting until it calls", c && nextStepState(c, { ...NOTHING_AFTER, callBack: { status: "waiting", note: null } }, new Date(), TZ).state === "open");

    // ── CRM Today's source: the callers who wanted a visit, from the rows beside the calls ──
    const mine = await db.aiPhoneCall.findMany({ where: { organizationId: id, leadId: { not: null } }, select: { callSid: true, leadId: true } });
    const outs = await db.syncState.findMany({ where: { key: { in: mine.map((x) => `callout:${x.callSid}`) } }, select: { key: true, cursor: true } });
    const wanting = new Set<string>();
    for (const r of outs) {
      const oc = JSON.parse(r.cursor) as { appointmentId: string | null; callBackAt?: string | null; asks?: unknown };
      if (!oc.appointmentId && !oc.callBackAt && askedForVisit(cleanAsks(oc.asks))) wanting.add(mine.find((x) => `callout:${x.callSid}` === r.key)?.leadId ?? "");
    }
    const names = (await db.lead.findMany({ where: { id: { in: [...wanting] } }, select: { phone: true } })).map((l) => l.phone).sort();
    // (D's last call never started and is on no lead: a call with no lead is nobody's row.)
    check("the day's list would name exactly the callers who asked and have no visit", JSON.stringify(names) === JSON.stringify([A, E].sort()), names);
    check("…with the newest call's few words", wantedShort(cleanAsks((await readCallOutcome((await db.aiPhoneCall.findFirst({ where: { organizationId: id, fromNumber: A }, orderBy: { startedAt: "desc" }, select: { callSid: true } }))?.callSid ?? ""))?.asks)) === "asked for Saturday, November 28");

    // ── a client told "someone will call you back" ──
    const G = "+14255550157";
    const client = await db.client.create({ data: { organizationId: id, name: "Priya Shah", phone: "(425) 555-0157" } });
    const locked = await isPageLocked(id, "smart-crm");
    const promises = () => db.clientPromise.findMany({ where: { organizationId: id, clientId: client.id }, select: { text: true, kind: true, status: true, direction: true, sourceKind: true, sourceId: true, dueAt: true, ownerId: true } });
    sid = await call(G);
    await takeMessage(id, sid, { name: "Priya", phone: G, about: "The closet door sticks." });
    let ps = await promises();
    for (let i = 0; i < 40 && !locked && !ps.length; i++) {
      await sleep(150);
      ps = await promises();
    }
    console.log(locked ? "  (the throwaway company's plan has no Smart CRM: the promise is checked as not written)" : "  (Smart CRM is open to the throwaway company: the promise is checked as written)");
    if (locked) {
      check("a company without Smart CRM: the message is taken, no promise row", ps.length === 0, ps);
      check("…and the promise's own rule says so", (await deskPromise(id, client.id, { callSid: sid, words: "x" })) === false);
    } else {
      check("a client's message puts 'call them back' on the promise tracker", ps.length === 1 && ps[0].kind === "CALL" && ps[0].direction === "OURS" && ps[0].status === "OPEN" && ps[0].sourceKind === "CALL" && ps[0].sourceId === sid && ps[0].ownerId === null, ps);
      check("in words, with what they said", ps[0]?.text === "Call them back — the AI desk took a message: The closet door sticks.", ps[0]?.text);
      check("due a real day", ps[0]?.dueAt instanceof Date && Math.abs(ps[0].dueAt.getTime() - Date.now()) < 2 * 86_400_000, ps[0]?.dueAt);
      sid = await call(G);
      await takeMessage(id, sid, { name: "Priya", phone: G, about: "Also the drawer." });
      await sleep(900);
      check("a second message the same day: still one promise of the desk's", (await promises()).length === 1, (await promises()).length);
      await db.clientPromise.updateMany({ where: { organizationId: id, clientId: client.id }, data: { status: "KEPT", keptAt: new Date() } });
      sid = await call(G);
      await finishCall({ callSid: sid, organizationId: id }, { outcome: "done", transcript: [{ role: "caller", text: "Can someone call me about my invoice?" }, { role: "desk", text: "Of course. Someone from the team will call you back today." }], seconds: 22, booked: null, messageTaken: false });
      ps = await promises();
      check("a promise nobody wrote down, made to a client: on the tracker too, once the first was kept", ps.filter((p) => p.status === "OPEN").length === 1 && ps.some((p) => p.status === "OPEN" && p.text === "Call them back — the AI desk told them someone would call"), ps.map((p) => `${p.status}: ${p.text}`));
    }
  } finally {
    const leadIds = (await db.lead.findMany({ where: { organizationId: id }, select: { id: true } }).catch(() => [])).map((l) => l.id);
    await db.syncState
      .deleteMany({ where: { OR: [{ key: { startsWith: `callout:CA${TAG}` } }, { key: { startsWith: `callasks:CA${TAG}` } }, { key: { startsWith: `deskcbname:CA${TAG}` } }, { key: { startsWith: `deskcb:${id}:` } }, { key: `aidesk:${id}` }, { key: { startsWith: `deskuse:${id}` } }, { key: { in: leadIds.map((x) => `leadcall:${x}`) } }, { key: { startsWith: "aptsrc:" }, cursor: { contains: `CA${TAG}` } }] } })
      .catch(() => null);
    await db.aiPhoneCall.deleteMany({ where: { organizationId: id } }).catch(() => null);
    await db.organization.deleteMany({ where: { id } }).catch(() => null);
    await db.$disconnect();
  }
  console.log(failures ? `\n${failures} of ${n} FAILED` : `\nall ${n} ok`);
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
