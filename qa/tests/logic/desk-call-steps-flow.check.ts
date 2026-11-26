// A call's next step, said again — the whole way through, at the data level (2026-11-25; lib/aiDesk/callSteps). The
// owner: "Email + text" to the owner and the person who has the lead, once at 3 PM the day it is due and once more at
// 9 AM the next morning; and the desk does not call such a caller by itself. Against a throwaway company in a COPY of
// a database, removed at the end. No model, no Twilio; every email is written to a folder of the check's own (the dev
// outbox) instead of being sent, so who would have got it can be read.
//
//   DATABASE_URL=file:/path/to/a/COPY.db NODE_PATH=.cache/shim/node_modules npx tsx --tsconfig tsconfig.json qa/tests/logic/desk-call-steps-flow.check.ts
//
// Covered: nothing before 3 PM, one reminder at 3 PM, none again that day, one more at 9 AM the next morning, never a
// third · the email goes to the owner and to the person who has the lead, once each · a call after 5 PM is chased a
// day later · Mark done stops it (and says who) · a visit booked for them stops it · their Inbox conversation closed
// stops it · a call from before the card was kept is never chased · someone who rang twice is one reminder · two runs
// at once send one · Mark done refuses a call with nothing owed and another company's call · the lead's trail says
// what was sent.
import "../_lib/_server-only";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

for (const k of ["SMTP_HOST", "SMTP_USER", "RESEND_API_KEY", "OPENAI_API_KEY", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_PHONE_NUMBER", "TWILIO_MESSAGING_SERVICE_SID"]) process.env[k] = "";
const OUTBOX = mkdtempSync(join(tmpdir(), "qa-desksteps-"));
process.env.EMAIL_DEV_OUTBOX = OUTBOX;

import { PrismaClient } from "@prisma/client";
import { callCards, markStepDone, sweepCallSteps } from "../../../src/lib/aiDesk/callSteps";
import { cleanStepLog } from "../../../src/lib/aiDesk/callResult";

const db = new PrismaClient();
const TAG = "qa-desksteps";
const DESK = "+18665550194";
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
/** A moment on Seattle's clock in late November (UTC−8): pt(23, 15) is Nov 23, 3:00 PM. */
const pt = (day: number, hour: number, min = 0) => new Date(Date.UTC(2026, 10, day, hour + 8, min));
let sidN = 0;
/** The emails written so far: who each was to, and its subject. */
const mails = () =>
  readdirSync(OUTBOX)
    .map((f) => /^<!-- to: (.*?) \| subject: (.*?) -->/.exec(readFileSync(join(OUTBOX, f), "utf8")))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ to: m[1], subject: m[2] }));

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL (a COPY of a database) is needed.");
  await db.organization.deleteMany({ where: { slug: { startsWith: TAG } } });
  await db.aiPhoneCall.deleteMany({ where: { callSid: { startsWith: `CA${TAG}` } } });
  await db.user.deleteMany({ where: { email: { startsWith: `${TAG}-` } } });
  const stamp = Date.now();
  const org = await db.organization.create({ data: { name: "Cedar Ridge Builders", slug: `${TAG}-${stamp}`, timezone: TZ } });
  const other = await db.organization.create({ data: { name: "Another Shop", slug: `${TAG}-other-${stamp}`, timezone: TZ } });
  const id = org.id;
  const owner = await db.user.create({ data: { email: `${TAG}-owner-${stamp}@acme.test`, name: "Alex Rivera" } });
  const sales = await db.user.create({ data: { email: `${TAG}-sales-${stamp}@acme.test`, name: "Dana Cruz" } });
  const bystander = await db.user.create({ data: { email: `${TAG}-office-${stamp}@acme.test`, name: "Pat Office" } });
  await db.membership.create({ data: { userId: owner.id, organizationId: id, role: "OWNER" } });
  await db.membership.create({ data: { userId: sales.id, organizationId: id, role: "SALES" } });
  await db.membership.create({ data: { userId: bystander.id, organizationId: id, role: "MANAGER" } });

  type Seed = { name: string | null; phone: string; ended: Date; outcome: Record<string, unknown>; lead?: Record<string, unknown>; leadId?: string; orgId?: string };
  const seed = async (o: Seed) => {
    const sid = `CA${TAG}${String(++sidN).padStart(4, "0")}${stamp}`;
    const organizationId = o.orgId ?? id;
    const leadId = o.leadId ?? (o.name ? (await db.lead.create({ data: { organizationId, name: o.name, phone: o.phone, source: "phone", status: "NEW", createdAt: new Date(o.ended.getTime() - 60_000), ...o.lead } })).id : null);
    const call = await db.aiPhoneCall.create({ data: { organizationId, direction: "INBOUND", fromNumber: o.phone, toNumber: DESK, status: "COMPLETED", durationSeconds: 90, callSid: sid, startedAt: new Date(o.ended.getTime() - 90_000), endedAt: o.ended, leadId } });
    await db.syncState.create({ data: { key: `callout:${sid}`, cursor: JSON.stringify({ outcome: "done", appointmentId: null, seconds: 90, messageTaken: false, at: o.ended.toISOString(), error: null, spoke: true, ...o.outcome }) } });
    return { sid, callId: call.id, leadId };
  };
  const log = async (sid: string) => {
    const row = await db.syncState.findUnique({ where: { key: `callstep:${sid}` }, select: { cursor: true } });
    return row ? cleanStepLog(JSON.parse(row.cursor)) : null;
  };
  const trail = async (leadId: string | null) => (leadId ? (await db.activityEvent.findMany({ where: { organizationId: id, leadId }, select: { summary: true } })).map((e) => e.summary ?? "") : []);
  const asks = { offered: 2, notOpen: ["Thursday, November 26 at 2:00 PM"], none: null };

  try {
    // Monday Nov 23, 10 AM: the calls of the morning.
    const A = await seed({ name: "Dana Lee", phone: "+14255550161", ended: pt(23, 10), outcome: { asks }, lead: { assignedToId: sales.id } });
    const B = await seed({ name: "Sam Ortiz", phone: "+14255550162", ended: pt(23, 10), outcome: { messageTaken: true } });
    const C = await seed({ name: "Priya Shah", phone: "+14255550163", ended: pt(23, 10), outcome: { asks } });
    await db.appointment.create({ data: { organizationId: id, leadId: C.leadId, title: "Estimate visit", startsAt: pt(26, 10), endsAt: pt(26, 11), status: "SCHEDULED", createdAt: pt(23, 13) } });
    const D = await seed({ name: "Old Caller", phone: "+14255550164", ended: pt(23, 10), outcome: { messageTaken: true, spoke: undefined } });
    const E1 = await seed({ name: "Lee Park", phone: "+14255550165", ended: pt(23, 9), outcome: { messageTaken: true } });
    const E2 = await seed({ name: null, phone: "+14255550165", ended: pt(23, 11), outcome: { asks }, leadId: E1.leadId ?? undefined });
    const F = await seed({ name: "Ana Cruz", phone: "+14255550166", ended: pt(23, 17, 30), outcome: { promised: true } });
    const G = await seed({ name: "Raj Patel", phone: "+14255550167", ended: pt(23, 10), outcome: { messageTaken: true } });
    await db.clientThread.create({ data: { organizationId: id, leadId: G.leadId, name: "Raj Patel", phone: "+14255550167", status: "CLOSED", lastDirection: "IN", lastChannel: "CALL", lastAt: pt(23, 10), updatedAt: pt(23, 12) } });
    const H = await seed({ name: null, phone: "+14255550168", ended: pt(23, 10), outcome: {} });
    const X = await seed({ name: "Their Caller", phone: "+14255550169", ended: pt(23, 10), outcome: { asks }, orgId: other.id });

    // ── Mark done, before any reminder ──
    const marked = await markStepDone(id, B.callId, { id: owner.id, name: "Alex Rivera" }, pt(23, 12));
    check("Mark done on a message: written, and the card's tag says who", marked.ok && marked.words === "Done — marked by Alex Nov 23", marked);
    check("the lead's trail says who marked it", (await trail(B.leadId)).some((s) => /^Alex marked the AI desk call's next step done: Call them back, or answer from the Inbox\.$/.test(s)), await trail(B.leadId));
    const again = await markStepDone(id, B.callId, { id: sales.id, name: "Dana Cruz" }, pt(23, 13));
    check("pressed again by someone else: still the first mark", again.ok && again.words === "Done — marked by Alex Nov 23", again);
    const nothing = await markStepDone(id, H.callId, { id: owner.id, name: "Alex Rivera" }, pt(23, 12));
    check("a call with nothing owed cannot be marked", !nothing.ok && nothing.error === "Nothing is owed on that call.", nothing);
    const theirs = await markStepDone(id, X.callId, { id: owner.id, name: "Alex Rivera" }, pt(23, 12));
    check("another company's call is not found", !theirs.ok && theirs.error === "That call was not found.", theirs);

    // ── 11 AM: too early ──
    await sweepCallSteps(pt(23, 11));
    check("11 AM: nobody is reminded yet", (await log(A.sid)) === null && mails().length === 0, [await log(A.sid), mails()]);

    // ── 3 PM: the day it is due — two runs at once ──
    await Promise.all([sweepCallSteps(pt(23, 15)), sweepCallSteps(pt(23, 15))]);
    const a1 = await log(A.sid);
    check("3 PM: the caller who wanted a visit is said again", a1?.due === pt(23, 15).toISOString() && !a1.late, a1);
    const aTrail = (await trail(A.leadId)).filter((s) => /^Reminder to the team/.test(s));
    check("two runs at once: one reminder", aTrail.length === 1, aTrail);
    check("the lead's trail says what was sent", aTrail[0] === "Reminder to the team (due today): Dana Lee wanted a visit and none was booked — Call them and set a time for the visit.", aTrail[0]);
    let got = mails().filter((m) => /Dana Lee/.test(m.subject));
    check("the email goes to the owner and to the person who has the lead — once each, and to nobody else", got.length === 2 && got.some((m) => m.to === owner.email) && got.some((m) => m.to === sales.email) && !mails().some((m) => m.to === bystander.email), got);
    check("in the words of the day it is due", got.every((m) => m.subject === "Still to do today: call Dana Lee to set a time"), got.map((m) => m.subject));
    check("the one marked done is not chased", (await log(B.sid))?.due == null && !mails().some((m) => /Sam Ortiz/.test(m.subject)), await log(B.sid));
    check("the one a visit was booked for is not chased", (await log(C.sid)) === null && !mails().some((m) => /Priya Shah/.test(m.subject)));
    check("a call from before the card was kept is never chased", (await log(D.sid)) === null && !mails().some((m) => /Old Caller/.test(m.subject)));
    check("someone who rang twice: one reminder, for the newest call", (await log(E2.sid))?.due === pt(23, 15).toISOString() && (await log(E1.sid)) === null && mails().filter((m) => /Lee Park/.test(m.subject)).length === 1, [await log(E1.sid), await log(E2.sid)]);
    check("the one whose Inbox conversation was closed is not chased", (await log(G.sid)) === null && !mails().some((m) => /Raj Patel/.test(m.subject)));
    check("a call with nothing owed, and another company's caller for this company's people: nothing", (await log(H.sid)) === null && !mails().some((m) => /Their Caller/.test(m.subject) && [owner.email, sales.email].includes(m.to)));
    check("the 5:30 PM call has not even happened by its own clock: nothing", (await log(F.sid)) === null);

    // ── later that day: nothing more ──
    const before = mails().length;
    await sweepCallSteps(pt(23, 16));
    await sweepCallSteps(pt(23, 18));
    await sweepCallSteps(pt(23, 19));
    check("4 PM, 6 PM, 7 PM: no second reminder that day, and none for the evening call", mails().length === before && !(await log(A.sid))?.late && (await log(F.sid)) === null, [mails().length, before]);

    // ── the next morning ──
    await sweepCallSteps(pt(24, 8));
    check("8 AM the next morning: not yet", !(await log(A.sid))?.late && mails().length === before);
    await sweepCallSteps(pt(24, 9));
    const a2 = await log(A.sid);
    check("9 AM: said once more, as late", a2?.late === pt(24, 9).toISOString() && a2.due === pt(23, 15).toISOString(), a2);
    got = mails().filter((m) => m.subject === "Late: Dana Lee is still waiting for a call");
    check("the late email, to the same two people", got.length === 2 && got.some((m) => m.to === owner.email) && got.some((m) => m.to === sales.email), got);
    check("the trail says it was the late one", (await trail(A.leadId)).some((s) => /^Reminder to the team \(late\): Dana Lee wanted a visit/.test(s)));
    check("the evening call is due today — not chased in the morning", (await log(F.sid)) === null);
    const cards = await callCards(id, await db.aiPhoneCall.findMany({ where: { organizationId: id } }), TZ, pt(24, 10));
    check("the card says late, offers Mark done, and names the reminders", cards.get(A.sid)?.view.state === "late" && cards.get(A.sid)?.view.canMark === true && cards.get(A.sid)?.view.reminded === "The team was reminded twice — last Nov 24, 9:00 AM", cards.get(A.sid)?.view);
    check("the marked one reads done on the card, with no button", cards.get(B.sid)?.view.state === "done" && cards.get(B.sid)?.view.stateWords === "Done — marked by Alex Nov 23" && cards.get(B.sid)?.view.canMark === false, cards.get(B.sid)?.view);
    check("the closed conversation reads done on the card", cards.get(G.sid)?.view.stateWords === "Done — closed in the Inbox Nov 23", cards.get(G.sid)?.view);
    check("the booked one reads done on the card", cards.get(C.sid)?.view.stateWords === "Done — a visit was booked Nov 23", cards.get(C.sid)?.view);

    const afterLate = mails().length;
    await sweepCallSteps(pt(24, 10));
    check("10 AM: never a third", mails().filter((m) => /Dana Lee/.test(m.subject)).length === 4 && mails().length === afterLate);

    // ── the call after 5 PM: a day later ──
    await sweepCallSteps(pt(24, 15));
    check("3 PM the day after an evening call: its first reminder", (await log(F.sid))?.due === pt(24, 15).toISOString() && mails().some((m) => m.subject === "Still to do today: call Ana Cruz back" && m.to === owner.email), [await log(F.sid), mails().filter((m) => /Ana Cruz/.test(m.subject))]);
    check("…and nothing more for the first caller", mails().filter((m) => /Dana Lee/.test(m.subject)).length === 4);
    await sweepCallSteps(pt(25, 9));
    check("9 AM the morning after that: its late one", (await log(F.sid))?.late === pt(25, 9).toISOString() && mails().some((m) => m.subject === "Late: Ana Cruz is still waiting for a call"));

    // ── Mark done after the reminders keeps what was sent, and counts for the person ──
    const lateMark = await markStepDone(id, E2.callId, { id: sales.id, name: "Dana Cruz" }, pt(25, 9, 30));
    const e2 = await log(E2.sid);
    check("Mark done after the reminders: done, and their times are kept beside it", lateMark.ok && lateMark.words === "Done — marked by Dana Nov 25" && e2?.due === pt(23, 15).toISOString() && e2.late === pt(24, 9).toISOString() && e2.doneBy === "Dana", [lateMark, e2]);
    const total = mails().length;
    await sweepCallSteps(pt(25, 10));
    check("…and that person is not chased again — not for the earlier call either", mails().length === total && (await log(E1.sid)) === null, [mails().slice(total), await log(E1.sid)]);
    const both = await callCards(id, await db.aiPhoneCall.findMany({ where: { organizationId: id } }), TZ, pt(25, 10));
    check("the mark counts for the person: their earlier call reads done too", both.get(E1.sid)?.view.stateWords === "Done — marked by Dana Nov 25" && both.get(E2.sid)?.view.stateWords === "Done — marked by Dana Nov 25", [both.get(E1.sid)?.view.stateWords, both.get(E2.sid)?.view.stateWords]);
    check("…and for nobody else", both.get(A.sid)?.view.state === "late" && both.get(F.sid)?.view.state === "late", [both.get(A.sid)?.view.state, both.get(F.sid)?.view.state]);
    check("nothing was ever written to a caller", !mails().some((m) => !m.to.includes("@acme.test")));
  } finally {
    const leadIds = (await db.lead.findMany({ where: { organizationId: { in: [id, other.id] } }, select: { id: true } }).catch(() => [])).map((l) => l.id);
    await db.syncState.deleteMany({ where: { OR: [{ key: { startsWith: `callout:CA${TAG}` } }, { key: { startsWith: `callstep:CA${TAG}` } }, { key: { in: leadIds.map((x) => `leadcall:${x}`) } }] } }).catch(() => null);
    await db.aiPhoneCall.deleteMany({ where: { organizationId: { in: [id, other.id] } } }).catch(() => null);
    await db.organization.deleteMany({ where: { id: { in: [id, other.id] } } }).catch(() => null);
    await db.user.deleteMany({ where: { id: { in: [owner.id, sales.id, bystander.id] } } }).catch(() => null);
    await db.$disconnect();
    rmSync(OUTBOX, { recursive: true, force: true });
  }
  console.log(failures ? `\n${failures} of ${n} FAILED` : `\nall ${n} ok`);
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
