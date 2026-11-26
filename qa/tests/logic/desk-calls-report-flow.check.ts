// The desk's calls in Reports, and test calls — the whole way through, at the data level (2026-11-26;
// lib/aiDesk/callsReportServer). Against a throwaway company in a COPY of a database, removed at the end. No model, no
// Twilio, no mail.
//
//   DATABASE_URL=file:/path/to/a/COPY.db NODE_PATH=.cache/shim/node_modules npx tsx --tsconfig tsconfig.json qa/tests/logic/desk-calls-report-flow.check.ts
//
// Covered: the team's numbers — a member's own mobile, a crew phone, an extra office number, however they were typed
// — and NOT the company's main phone · a call from one of them is a test by itself, a customer's is not · a mark by
// hand wins both ways and can be taken back · another company's call cannot be marked · Reports counts each range
// with the tests left out, only the calls the desk itself handled, a person who called twice as one lead · the whole
// report (getReportsRollup) carries the desk's numbers beside its own.
import "../_lib/_server-only";

for (const k of ["SMTP_HOST", "SMTP_USER", "RESEND_API_KEY", "OPENAI_API_KEY", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_PHONE_NUMBER", "TWILIO_MESSAGING_SERVICE_SID"]) process.env[k] = "";

import { PrismaClient } from "@prisma/client";
import { callTests, deskCallsRollup, setCallTest, teamNumbers } from "../../../src/lib/aiDesk/callsReportServer";
import { getReportsRollup } from "../../../src/actions/reports";

const db = new PrismaClient();
const TAG = "qa-deskreport";
const DESK = "+18665550195";
let failures = 0;
let n = 0;
const check = (label: string, ok: unknown, detail: unknown = ""): void => {
  n++;
  if (!ok) {
    failures++;
    console.error(`  ✗ ${label}${detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
  }
};
let sidN = 0;

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL (a COPY of a database) is needed.");
  await db.organization.deleteMany({ where: { slug: { startsWith: TAG } } });
  await db.aiPhoneCall.deleteMany({ where: { callSid: { startsWith: `CA${TAG}` } } });
  await db.user.deleteMany({ where: { email: { startsWith: `${TAG}-` } } });
  const stamp = Date.now();
  // The company's MAIN phone is a customer-facing line that may forward to the desk: never a "team number".
  const org = await db.organization.create({ data: { name: "Cedar Ridge Builders", slug: `${TAG}-${stamp}`, timezone: "America/Los_Angeles", phone: "(425) 555-0100" } });
  const other = await db.organization.create({ data: { name: "Another Shop", slug: `${TAG}-other-${stamp}`, timezone: "America/Los_Angeles" } });
  const id = org.id;
  const owner = await db.user.create({ data: { email: `${TAG}-owner-${stamp}@acme.test`, name: "Alex Rivera", smsPhone: "+14255550171" } });
  const crew = await db.user.create({ data: { email: `${TAG}-crew-${stamp}@acme.test`, name: "Sam Crew" } });
  await db.membership.create({ data: { userId: owner.id, organizationId: id, role: "OWNER" } });
  await db.membership.create({ data: { userId: crew.id, organizationId: id, role: "WORKER" } });
  await db.workerProfile.create({ data: { organizationId: id, userId: crew.id, displayName: "Sam Crew", phone: "(425) 555-0172" } });
  await db.notificationPhone.create({ data: { organizationId: id, phone: "425-555-0173", name: "Front office" } });

  const now = new Date();
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);
  type Seed = { from: string; at: Date; outcome?: Record<string, unknown> | null; direction?: "INBOUND" | "OUTBOUND"; leadId?: string | null; orgId?: string; seconds?: number };
  const seed = async (o: Seed) => {
    const sid = `CA${TAG}${String(++sidN).padStart(4, "0")}${stamp}`;
    const outbound = o.direction === "OUTBOUND";
    const call = await db.aiPhoneCall.create({ data: { organizationId: o.orgId ?? id, direction: outbound ? "OUTBOUND" : "INBOUND", fromNumber: outbound ? DESK : o.from, toNumber: outbound ? o.from : DESK, status: "COMPLETED", durationSeconds: o.seconds ?? 120, callSid: sid, startedAt: new Date(o.at.getTime() - 120_000), endedAt: o.at, leadId: o.leadId ?? null } });
    if (o.outcome !== null) await db.syncState.create({ data: { key: `callout:${sid}`, cursor: JSON.stringify({ outcome: "done", appointmentId: null, seconds: o.seconds ?? 120, messageTaken: false, at: o.at.toISOString(), error: null, spoke: true, ...o.outcome }) } });
    return { sid, callId: call.id };
  };

  try {
    // ── the team's numbers ──
    const team = await teamNumbers(id);
    check("a member's own mobile, a crew phone and an extra office number are the team's — however they were typed", team.has("+14255550171") && team.has("+14255550172") && team.has("+14255550173") && team.size === 3, [...team]);
    check("the company's main phone is NOT a team number", !team.has("+14255550100"));
    check("another company has none of them", (await teamNumbers(other.id)).size === 0);

    // ── the calls ──
    const lead = await db.lead.create({ data: { organizationId: id, name: "Dana Lee", phone: "+14255550181", source: "phone", status: "NEW" } });
    const cust = await seed({ from: "+14255550181", at: daysAgo(1), outcome: { messageTaken: true }, leadId: lead.id });
    const cust2 = await seed({ from: "+14255550181", at: daysAgo(0.5), outcome: { appointmentId: "appt-x" }, leadId: lead.id });
    const wanted = await seed({ from: "+14255550182", at: daysAgo(1), outcome: { asks: { offered: 2, notOpen: ["Thursday at 2 PM"], none: null } } });
    const fromOwner = await seed({ from: "+14255550171", at: daysAgo(1), outcome: { messageTaken: true } });
    const fromCrew = await seed({ from: "+14255550172", at: daysAgo(1), outcome: {} });
    const fromOffice = await seed({ from: "+14255550173", at: daysAgo(1), outcome: {} });
    const fromMain = await seed({ from: "+14255550100", at: daysAgo(1), outcome: {} });
    const silent = await seed({ from: "+14255550183", at: daysAgo(1), outcome: { spoke: false, outcome: "voicemail" }, seconds: 6 });
    const placed = await seed({ from: "+14255550184", at: daysAgo(1), outcome: {}, direction: "OUTBOUND" });
    const toOwner = await seed({ from: "+14255550171", at: daysAgo(1), outcome: {}, direction: "OUTBOUND" });
    const notDesk = await seed({ from: "+14255550185", at: daysAgo(1), outcome: null });
    const theirs = await seed({ from: "+14255550186", at: daysAgo(1), outcome: {}, orgId: other.id });
    const old = await seed({ from: "+14255550187", at: daysAgo(400), outcome: { messageTaken: true } });
    const rows = await db.aiPhoneCall.findMany({ where: { organizationId: id }, select: { callSid: true, direction: true, fromNumber: true, toNumber: true } });

    let tests = await callTests(id, rows);
    check("a customer's call is not a test", JSON.stringify(tests.get(cust.sid)) === JSON.stringify({ on: false, by: null }), tests.get(cust.sid));
    check("a call from the owner's own mobile is a test by itself", JSON.stringify(tests.get(fromOwner.sid)) === JSON.stringify({ on: true, by: "team" }), tests.get(fromOwner.sid));
    check("…from a crew phone and from an extra office number too", tests.get(fromCrew.sid)?.by === "team" && tests.get(fromOffice.sid)?.by === "team");
    check("a call from the company's main phone is NOT marked by itself", tests.get(fromMain.sid)?.on === false, tests.get(fromMain.sid));
    check("the desk's own call TO a team number is a test too", tests.get(toOwner.sid)?.on === true && tests.get(placed.sid)?.on === false);

    // ── the mark by hand ──
    check("Not a test call: the owner's call counts as real", JSON.stringify(await setCallTest(id, fromOwner.callId, false)) === JSON.stringify({ on: false, by: "hand" }));
    check("Mark as a test call: a customer's call becomes a test", JSON.stringify(await setCallTest(id, wanted.callId, true)) === JSON.stringify({ on: true, by: "hand" }));
    tests = await callTests(id, rows);
    check("the marks by hand are read back, and win over the team rule", tests.get(fromOwner.sid)?.on === false && tests.get(fromOwner.sid)?.by === "hand" && tests.get(wanted.sid)?.on === true && tests.get(wanted.sid)?.by === "hand", [tests.get(fromOwner.sid), tests.get(wanted.sid)]);
    check("another company's call cannot be marked from here", (await setCallTest(id, theirs.callId, true)) === null && (await db.syncState.findUnique({ where: { key: `calltest:${theirs.sid}` } })) === null);
    check("a call id that is nobody's is not found", (await setCallTest(id, "nope", true)) === null);

    // ── Reports ──
    const starts = { week: daysAgo(7), day: daysAgo(0.75), ever: daysAgo(500) };
    let rep = await deskCallsRollup(id, starts, starts.ever);
    // In the week, real: Dana's message + her booking, the owner's (marked real: a message), the main phone's, the silent one.
    // Tests: the customer marked by hand ("wanted"), the crew's, the office's, the desk's own call to the owner.
    check("the week: the calls the desk answered, tests left out", rep.week.calls === 5 && rep.week.tests === 4, rep.week);
    check("…by result: a booking, two messages, an answered one, a silent one — and no 'wanted' (that one is a test)", rep.week.booked === 1 && rep.week.message === 2 && rep.week.answered === 1 && rep.week.none === 1 && rep.week.wanted === 0, rep.week);
    check("…a person who called twice is one lead", rep.week.leads === 1, rep.week.leads);
    check("…the desk's own calls: one placed and reached (the one to the owner is a test)", rep.week.placed === 1 && rep.week.reached === 1, [rep.week.placed, rep.week.reached]);
    check("…a call that never reached the desk is not counted at all", rep.week.calls + rep.week.tests + rep.week.placed === 10);
    check("a shorter range holds only its own calls", rep.day.calls === 1 && rep.day.booked === 1 && rep.day.tests === 0, rep.day);
    check("the longest range reaches the old call too", rep.ever.calls === 6 && rep.ever.message === 3, rep.ever);
    check("the read does not go back past its window", (await deskCallsRollup(id, { week: daysAgo(7) }, daysAgo(7))).week.calls === 5);
    check("another company's report has only its own call", (await deskCallsRollup(other.id, { week: daysAgo(7) }, daysAgo(7))).week.calls === 1);

    // Taking the mark back: the customer's call counts again.
    await setCallTest(id, wanted.callId, false);
    rep = await deskCallsRollup(id, starts, starts.ever);
    check("unmarked: it counts again, as 'wanted a visit — not booked'", rep.week.calls === 6 && rep.week.wanted === 1 && rep.week.tests === 3, rep.week);

    // ── the whole report ──
    const full = await getReportsRollup(id);
    check("the Reports page's own numbers carry the desk's, for all four ranges", !!full.desk && ["mtd", "q", "ytd", "12m"].every((k) => typeof full.desk?.[k as "mtd"]?.calls === "number"), full.desk && Object.keys(full.desk));
    check("…and the last 12 months hold these calls, without the one from 400 days ago", full.desk?.["12m"].calls === 6 && full.desk["12m"].message === 2, full.desk?.["12m"]);
    check("…beside the report's own figures, untouched", Array.isArray(full.funnel["12m"]) && full.funnel["12m"][0][0] === "Leads" && full.months.length === 12);
    void [cust2, silent, notDesk, old];
  } finally {
    await db.syncState.deleteMany({ where: { OR: [{ key: { startsWith: `callout:CA${TAG}` } }, { key: { startsWith: `calltest:CA${TAG}` } }] } }).catch(() => null);
    await db.aiPhoneCall.deleteMany({ where: { organizationId: { in: [id, other.id] } } }).catch(() => null);
    await db.organization.deleteMany({ where: { id: { in: [id, other.id] } } }).catch(() => null);
    await db.user.deleteMany({ where: { id: { in: [owner.id, crew.id] } } }).catch(() => null);
    await db.$disconnect();
  }
  console.log(failures ? `\n${failures} of ${n} FAILED` : `\nall ${n} ok`);
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
