// The AI desk's calls in the CRM — the whole way through, at the data level (2026-11-25; the owner, after the AI
// desk audit: "how about AI desk, if it's getting connected with CRM, follow-up, check"). Against a throwaway company
// in a COPY of a database, removed at the end. No model, no Twilio, no mail: every send is off.
//
//   DATABASE_URL=file:/path/to/a/COPY.db NODE_PATH=.cache/shim/node_modules npx tsx --tsconfig tsconfig.json qa/tests/logic/desk-on-file-flow.check.ts
//
// Covered: a new caller's message makes one lead and moves their Inbox thread to "needs a reply" · the same number
// calling again adds to that lead — no second lead — and the thread counts two · a caller whose lead is closed starts
// a new one · a client's message goes on the client's own thread · a call back asked by a caller on file stays on
// their lead · a call that booked nothing and left no message is still that lead's call · a promise nobody wrote
// down lands on the lead on file, not on a new one · a visit the desk books marks its caller reached (a new caller
// and one with a lead on file) · the desk's own calls read as outgoing in the Inbox thread.
import "../_lib/_server-only";

for (const k of ["SMTP_HOST", "SMTP_USER", "RESEND_API_KEY", "OPENAI_API_KEY", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_PHONE_NUMBER", "TWILIO_MESSAGING_SERVICE_SID"]) process.env[k] = "";

import { PrismaClient } from "@prisma/client";
import { startInboundCall } from "../../../src/lib/aiPhoneCalls";
import { bookVisit, finishCall, openTimes, takeMessage } from "../../../src/lib/aiDesk/liveCall";
import { PROMISED_NOTE } from "../../../src/lib/aiDesk/onFileShared";
import { readThreadMessages } from "../../../src/lib/inbox/server";

const db = new PrismaClient();
const TAG = "qa-deskfile";
const DESK = "+18665550192";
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
  const org = await db.organization.create({ data: { name: "Cedar Ridge Builders", slug: `${TAG}-${Date.now()}`, timezone: "America/Los_Angeles" } });
  const id = org.id;
  const call = async (from: string): Promise<string> => {
    const sid = `CA${TAG}${String(++sidN).padStart(4, "0")}${Date.now()}`;
    await startInboundCall(sid, from, DESK, id);
    return sid;
  };
  const leads = (phone: string) => db.lead.findMany({ where: { organizationId: id, phone }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, status: true, description: true, contactedAt: true, address: true } });
  // What runs after the reply is detached outside a request: wait for the thread to say so.
  const thread = async (where: { phone?: string; clientId?: string }, wantUnread: number) => {
    for (let i = 0; i < 40; i++) {
      const t = where.clientId ? await db.clientThread.findFirst({ where: { organizationId: id, clientId: where.clientId } }) : await db.clientThread.findFirst({ where: { organizationId: id, clientId: null, phone: where.phone } });
      if (t && t.unread >= wantUnread) return t;
      await sleep(150);
    }
    return where.clientId ? db.clientThread.findFirst({ where: { organizationId: id, clientId: where.clientId } }) : db.clientThread.findFirst({ where: { organizationId: id, clientId: null, phone: where.phone } });
  };

  try {
    // ── a new caller's message ──
    const A = "+14255550141";
    let sid = await call(A);
    const first = await takeMessage(id, sid, { name: "Dana Lee", phone: A, about: "Job: Closet shelves\nAddress: 12 Pine St, Bothell WA\nWants a quote this week." });
    check("a new caller's message makes a lead", first.ok && first.known === false, first);
    let rows = await leads(A);
    check("one lead, new, with the job's address on it", rows.length === 1 && rows[0].status === "NEW" && rows[0].address === "12 Pine St, Bothell WA", rows);
    let t = await thread({ phone: A }, 1);
    check("their Inbox thread waits for a reply", t?.status === "NEEDS_REPLY" && t.lastChannel === "CALL" && t.unread === 1 && t.leadId === rows[0].id, t && { status: t.status, ch: t.lastChannel, unread: t.unread });
    check("the thread's line says what the desk took", /^Message taken by the AI desk: /.test(t?.lastPreview ?? ""), t?.lastPreview);

    // ── the same number calls again ──
    sid = await call(A);
    const again = await takeMessage(id, sid, { name: "Dana", phone: "(425) 555-0141", about: "The gate code is 4411. Please call before coming." });
    rows = await leads(A);
    check("called again: the same lead, said as known", again.ok && again.known === true && again.leadId === rows[0].id, again);
    check("no second lead", rows.length === 1, rows.length);
    check("the lead gained the dated message under what it said", /Wants a quote this week\./.test(rows[0].description ?? "") && /\n\nCalled again \w{3} \d+ — message taken by the AI desk: The gate code is 4411\. Please call before coming\./.test(rows[0].description ?? ""), rows[0].description);
    check("the call's row points at that lead", (await db.aiPhoneCall.findUnique({ where: { callSid: sid }, select: { leadId: true, summary: true } }))?.leadId === rows[0].id);
    const trail = await db.activityEvent.findMany({ where: { organizationId: id, leadId: rows[0].id }, orderBy: { createdAt: "desc" }, select: { summary: true, kind: true } });
    check("the lead's trail says they called again", trail.some((e) => /^Dana Lee \(\+14255550141\) called again and left a message with the AI desk: The gate code/.test(e.summary ?? "")), trail.map((e) => e.summary));
    t = await thread({ phone: A }, 2);
    check("the thread counts both, still waiting", t?.unread === 2 && t.status === "NEEDS_REPLY", t?.unread);

    // ── a call back asked by a caller on file ──
    sid = await call(A);
    const cb = await takeMessage(id, sid, { name: "Dana Lee", phone: A, about: "Wants to talk about colours." }, { callBack: "today at 4:00 PM" });
    rows = await leads(A);
    check("a call back from a caller on file stays on their lead", cb.ok && cb.known === true && rows.length === 1 && /Call back: they asked to be called back — the AI desk calls them today at 4:00 PM\./.test(rows[0].description ?? ""), rows[0]?.description);

    // ── a caller whose lead is closed ──
    const B = "+14255550142";
    sid = await call(B);
    await takeMessage(id, sid, { name: "Sam Ortiz", phone: B, about: "Deck repair." });
    await db.lead.updateMany({ where: { organizationId: id, phone: B }, data: { status: "LOST" } });
    sid = await call(B);
    const reopened = await takeMessage(id, sid, { name: "Sam Ortiz", phone: B, about: "A new job: fence." });
    rows = await leads(B);
    check("a closed lead is not written on: a new one starts", reopened.ok && reopened.known === false && rows.length === 2 && rows[0].status === "LOST" && rows[1].status === "NEW" && !/fence/.test(rows[0].description ?? ""), rows.map((r) => r.status));

    // ── a client's message ──
    const C = "+14255550143";
    const client = await db.client.create({ data: { organizationId: id, name: "Priya Shah", phone: "(425) 555-0143" } });
    sid = await call(C);
    const fromClient = await takeMessage(id, sid, { name: "Priya", phone: C, about: "The closet door sticks." });
    const ct = await thread({ clientId: client.id }, 1);
    check("a client's message goes on the client's own thread", fromClient.ok && ct?.clientId === client.id && ct.status === "NEEDS_REPLY" && ct.lastChannel === "CALL" && ct.name === "Priya Shah", ct && { clientId: ct.clientId, name: ct.name });
    check("…and no stray thread for the bare number", (await db.clientThread.count({ where: { organizationId: id, clientId: null, phone: C } })) === 0);

    // ── a call that booked nothing and left no message, from a caller on file ──
    sid = await call(A);
    await finishCall({ callSid: sid, organizationId: id }, { outcome: "done", transcript: [{ role: "desk", text: "Hello, it's Cedar Ridge on a recorded line. How can I help you?" }, { role: "caller", text: "Are you open on Saturdays?" }, { role: "desk", text: "Yes, nine to two." }], seconds: 40, booked: null, messageTaken: false });
    rows = await leads(A);
    check("a question from a caller on file: the call is their lead's, and still one lead", rows.length === 1 && (await db.aiPhoneCall.findUnique({ where: { callSid: sid }, select: { leadId: true } }))?.leadId === rows[0].id);
    check("the trail says they called and talked", (await db.activityEvent.findMany({ where: { organizationId: id, leadId: rows[0].id }, select: { summary: true } })).some((e) => e.summary === "Dana Lee called again and talked with the AI desk"));

    // ── a promise nobody wrote down, from a caller on file ──
    const before = rows[0].description ?? "";
    sid = await call(A);
    await finishCall({ callSid: sid, organizationId: id }, { outcome: "done", transcript: [{ role: "caller", text: "Can someone call me about the invoice?" }, { role: "desk", text: "Of course. Someone from the team will call you back today." }], seconds: 25, booked: null, messageTaken: false });
    rows = await leads(A);
    check("a promise nobody wrote down lands on the lead on file", rows.length === 1 && (rows[0].description ?? "").startsWith(before) && (rows[0].description ?? "").endsWith(PROMISED_NOTE), (rows[0].description ?? "").slice(-160));
    check("and the trail tells the team to call", (await db.activityEvent.findMany({ where: { organizationId: id, leadId: rows[0].id }, select: { summary: true } })).some((e) => /told them they would be called back, and no message was written down — please call them\.$/.test(e.summary ?? "")));
    // The same words from a stranger still make the lead that tells the team (the net from 2026-11-23).
    const D = "+14255550144";
    sid = await call(D);
    await finishCall({ callSid: sid, organizationId: id }, { outcome: "done", transcript: [{ role: "caller", text: "Can someone call me about a roof?" }, { role: "desk", text: "Of course. Someone from the team will call you back today." }], seconds: 25, booked: null, messageTaken: false });
    check("a stranger's unwritten promise still makes its lead", (await leads(D)).length === 1, (await leads(D)).length);

    // ── a visit the desk books marks its caller reached ──
    const times = await openTimes(id, null, 14);
    check("the stand-in company has times to book", times.ok && times.times.length > 0, times.ok ? times.times.length : times.error);
    if (times.ok && times.times.length > 1) {
      const E = "+14255550145";
      sid = await call(E);
      const booked = await bookVisit(id, sid, { timeId: times.times[0].id, name: "Lee Park", phone: E, address: "500 Main St, Bothell WA", notes: "Job: Garage shelves" });
      rows = await leads(E);
      check("a new caller's visit is booked", booked.ok, booked);
      check("their lead is reached — not left NEW for 'nobody has reached them'", rows.length === 1 && rows[0].status === "CONTACTED" && rows[0].contactedAt instanceof Date, rows[0] && { status: rows[0].status, contactedAt: rows[0].contactedAt });
      // A caller who left a message first (a lead, NEW, nobody reached) and rings back to book.
      const F = "+14255550146";
      sid = await call(F);
      await takeMessage(id, sid, { name: "Ana Cruz", phone: F, about: "Pantry shelves." });
      sid = await call(F);
      const second = await bookVisit(id, sid, { timeId: times.times[1].id, name: "Ana Cruz", phone: F, address: "9 Elm St, Bothell WA", notes: null });
      rows = await leads(F);
      check("a caller with a lead on file who books: the same lead, now reached", second.ok && rows.length === 1 && rows[0].status === "CONTACTED" && !!rows[0].contactedAt, rows.map((r) => r.status));
    }

    // ── the desk's own calls read as outgoing in the thread ──
    t = await thread({ phone: A }, 2);
    await db.aiPhoneCall.create({ data: { organizationId: id, direction: "OUTBOUND", fromNumber: DESK, toNumber: A, status: "COMPLETED", durationSeconds: 61, callSid: `CA${TAG}out${Date.now()}`, summary: "The AI desk called back, as they asked" } });
    const msgs = t ? await readThreadMessages({ id: t.id, organizationId: id, email: t.email, phone: t.phone }) : [];
    const outCall = msgs.find((m) => m.body === "The AI desk called back, as they asked");
    check("the desk's call to them reads as outgoing in their thread", outCall?.direction === "OUT" && outCall.channel === "CALL", outCall);
    check("their own calls read as incoming", msgs.some((m) => m.channel === "CALL" && m.direction === "IN"));
  } finally {
    const leadIds = (await db.lead.findMany({ where: { organizationId: id }, select: { id: true } }).catch(() => [])).map((l) => l.id);
    await db.syncState.deleteMany({ where: { OR: [{ key: { startsWith: `callout:CA${TAG}` } }, { key: { startsWith: `deskcbname:CA${TAG}` } }, { key: `aidesk:${id}` }, { key: { startsWith: `deskuse:${id}` } }, { key: { in: leadIds.map((x) => `leadcall:${x}`) } }, { key: { startsWith: "aptsrc:" }, cursor: { contains: `CA${TAG}` } }] } }).catch(() => null);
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
