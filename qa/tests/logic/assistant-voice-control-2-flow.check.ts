// Voice control, part 2 — the whole way through, at the data level (owner, 2026-12-08: "full control to follow up
// leads … full voice control of CRM, control everything with voice"). Against a throwaway company in a COPY of a
// database, removed at the end; Twilio's Calls API is a little server of this check's own (TWILIO_API_BASE, dev only),
// so no call is placed; emails go to a folder (EMAIL_DEV_OUTBOX); NO TEXT IS EVER SENT (a text's plan is checked, its
// sending never — the thank-you text after a yes is skipped by giving that one link no conversation).
//
//   DATABASE_URL=file:/path/to/a/COPY.db EMAIL_DEV_OUTBOX=/path/to/a/folder npx tsx --tsconfig tsconfig.json qa/tests/logic/assistant-voice-control-2-flow.check.ts
//
// Covered: a desk call set for tomorrow at 10 — read back with its time, the yes sets it (nothing dialled), the card
// and "what have I set for later" show it, the minute job places it at its time and writes "calling" on its card ·
// one at night refused before the read-back · a text set for later, called off with nothing sent · a note on a lead and
// on a client · a lead given to a rep (and a rep who may only take one), and moved to contacted / lost · the Inbox's
// close, urgent and mine · SmartBook refused in the lead card's own words · the desk's switches, and a rep refused ·
// "can we text you?": the email with its link, the person's own yes on the page, texts open after it.
import "../_lib/_server-only";
import http from "node:http";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { AddressInfo } from "node:net";

for (const k of ["SMTP_HOST", "SMTP_USER", "RESEND_API_KEY", "OPENAI_API_KEY", "TWILIO_MESSAGING_SERVICE_SID"]) process.env[k] = "";
process.env.TWILIO_ACCOUNT_SID = "ACqa00000000000000000000000000v2";
process.env.TWILIO_AUTH_TOKEN = "qa-only";
process.env.TWILIO_PHONE_NUMBER = "+18665550190";
process.env.TWILIO_APP_URL = "https://www.jobflex.app";
process.env.VOICE_SERVER_URL = "wss://voice.qa.invalid";
process.env.VOICE_SERVER_SECRET = "qa-only-secret";

import { PrismaClient } from "@prisma/client";
import { indexVoiceNumber, readDeskSettings, saveDeskSettings } from "../../../src/lib/aiDesk/numbers";
import { DEFAULT_DESK } from "../../../src/lib/aiDesk/shared";
import { EMPTY_PROFILE } from "../../../src/lib/aiDesk/profile";
import { hasTextConsent } from "../../../src/lib/sms/consent";
import { consentAskView, sayYesToTexts } from "../../../src/lib/sms/askConsent";
import { ensureThread } from "../../../src/lib/inbox/server";
import { actorFor, type AssistantActor } from "../../../src/lib/assistant/actor";
import { approve, callTool, readFeed } from "../../../src/lib/assistant/engine";
import { runAndReport } from "../../../src/lib/assistant/runner";
import { toolNamed } from "../../../src/lib/assistant/tools";

const db = new PrismaClient();
const TAG = "qa-voicectl2";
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

// ── Twilio's Calls API, for this check only ──
type Placed = { To: string; From: string; sid: string };
const placed: Placed[] = [];
const twilio = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    res.setHeader("content-type", "application/json");
    const p = new URLSearchParams(body);
    const sid = `CA${TAG}out${placed.length + 1}`;
    placed.push({ To: p.get("To") ?? "", From: p.get("From") ?? "", sid });
    res.statusCode = 201;
    res.end(JSON.stringify({ sid }));
  });
});

// Tuesday 2026-12-08, 12:00 PM Pacific — tomorrow 10 AM is 2026-12-09T18:00Z.
const NOW = new Date("2026-12-08T20:00:00Z");
const TOMORROW_10 = new Date("2026-12-09T18:00:00Z");
const OUTBOX = process.env.EMAIL_DEV_OUTBOX ?? "";

async function main() {
  await new Promise<void>((r) => twilio.listen(0, "127.0.0.1", r));
  process.env.TWILIO_API_BASE = `http://127.0.0.1:${(twilio.address() as AddressInfo).port}`;

  await db.organization.deleteMany({ where: { slug: { startsWith: TAG } } });
  await db.user.deleteMany({ where: { email: { startsWith: `${TAG}-` } } });
  await db.syncState.deleteMany({ where: { key: `voicenum:${DESK}` } });
  const org = await db.organization.create({ data: { name: "Birch Lane Decks", slug: `${TAG}-${Date.now()}`, timezone: "America/Los_Angeles", smsFromNumber: "+18665550192" } });
  const id = org.id;
  const admin = await db.user.create({ data: { email: `${TAG}-${Date.now()}@platform.jobflex.local`, name: "Quinn Admin", isPlatformAdmin: true } });
  await db.membership.create({ data: { userId: admin.id, organizationId: id, role: "OWNER" } });
  const rep = await db.user.create({ data: { email: `${TAG}-rep-${Date.now()}@platform.jobflex.local`, name: "Riley Rep" } });
  await db.membership.create({ data: { userId: rep.id, organizationId: id, role: "SALES" } });
  const crewUser = await db.user.create({ data: { email: `${TAG}-crew-${Date.now()}@platform.jobflex.local`, name: "Casey Crew" } });
  await db.membership.create({ data: { userId: crewUser.id, organizationId: id, role: "INSTALLER" } });
  await indexVoiceNumber(id, DESK);
  await saveDeskSettings(id, { ...DEFAULT_DESK, profile: { ...EMPTY_PROFILE, greeting: "Hello, it's Birch Lane Decks on a recorded line. How can I help you?", about: "Birch Lane Decks builds decks." } });

  const P = { dana: "+12065550152", olga: "+12065550153", sam: "+12065550154", tom: "+12065550155" };
  const dana = await db.lead.create({ data: { organizationId: id, name: "Dana Lee", phone: P.dana, email: "dana@example.com", status: "NEW", projectType: "Cedar deck", source: "website" } });
  const olga = await db.client.create({ data: { organizationId: id, name: "Olga Petrova", phone: P.olga, email: "olga@example.com", city: "Bothell" } });
  const sam = await db.lead.create({ data: { organizationId: id, name: "Sam Rivers", phone: P.sam, status: "CONTACTED", assignedToId: admin.id, claimedById: admin.id } });
  const tom = await db.lead.create({ data: { organizationId: id, name: "Tom Becker", phone: P.tom, status: "NEW" } });

  // The Operator is open to platform admins only until the owner opens it (lib/assistant/open); the rep's turns need it
  // open — in THIS copy of a database, and put back as it was at the end.
  const wasOpen = await db.syncState.findUnique({ where: { key: "assistant:open" } });
  await db.syncState.upsert({ where: { key: "assistant:open" }, create: { key: "assistant:open", cursor: "1" }, update: { cursor: "1" } });
  const me = (await actorFor(id, admin.id, "app")) as AssistantActor;
  const sales = (await actorFor(id, rep.id, "app")) as AssistantActor;
  const ask = async (name: string, args: unknown, now = NOW, actor = me) => callTool(toolNamed(name), JSON.stringify(args), { actor, now });
  const notDone = (r: Awaited<ReturnType<typeof ask>>) => String((r.data as { notDone?: unknown; notAllowed?: unknown })?.notDone ?? (r.data as { notAllowed?: unknown })?.notAllowed ?? "");
  const row = (actionId: string) => db.assistantAction.findUnique({ where: { id: actionId } });
  const run = async (name: string, args: unknown, actor = me) => (await (toolNamed(name) as unknown as { run: (c: unknown, a: unknown) => Promise<Record<string, unknown>> }).run({ actor, now: NOW }, args));
  /** The yes and its answer, as the board's tap gives it (engine approve). */
  const yes = (actionId: string, now = NOW, actor = me) => approve(actor, actionId, now);

  try {
    check("the people are who the check thinks", me?.role === "OWNER" && sales?.role === "SALES", { me: me?.role, sales: sales?.role });

    // ── 1. A desk call set for tomorrow at 10 ──
    const c1 = await ask("desk_call", { name: "Dana Lee", who: null, id: null, ask: "We're on for Friday's measure.", date: "2026-12-09", time: "10:00" });
    check("\"have the desk call Dana tomorrow at 10\": read back with its time where it said now", c1.proposed?.readback === 'Have the AI desk call Dana Lee (lead) at (206) 555-0152 tomorrow at 10:00 AM — to: "We\'re on for Friday\'s measure.". It says it is an AI assistant on a recorded line.', c1.proposed?.readback);
    const a1 = c1.proposed?.id ?? "";
    check("…waiting for its yes, with the time it was asked for kept on it", (await row(a1))?.status === "AWAITING" && (await row(a1))?.executeAfter?.toISOString() === TOMORROW_10.toISOString(), await row(a1));
    const said1 = await yes(a1);
    check("the yes SETS it — said with who and when — and nothing is dialled", said1 === `Set — the AI desk calls Dana Lee tomorrow at 10:00 AM. I'll tell you here how it went. Say "cancel the call to Dana" to call it off.` && placed.length === 0, { said1, placed });
    const r1 = await row(a1);
    check("…queued for 10 AM tomorrow, its card's words the set line", r1?.status === "QUEUED" && r1.executeAfter?.toISOString() === TOMORROW_10.toISOString() && JSON.parse(r1.resultJson ?? "{}").say === said1, r1);
    await db.assistantMessage.create({ data: { organizationId: id, userId: admin.id, channel: "app", direction: "OUT", body: said1, actionId: a1 } });
    const feed = await readFeed(me, NOW);
    const onFeed = feed.messages.find((m) => m.action?.id === a1)?.action;
    check("the screens see when it goes (dueAt)", onFeed?.dueAt === TOMORROW_10.toISOString(), onFeed);
    const set1 = await run("reminders", {});
    check("\"what have I set for later\" lists it, with when", Array.isArray(set1.later) && (set1.later as Array<{ id: string; what: string; when: string }>).some((x) => x.id === a1 && /AI desk call to Dana Lee/.test(x.what) && /10:00 AM/.test(x.when)), set1);
    check("the minute job leaves it until its time", (await runAndReport(a1, NOW)) === false && placed.length === 0);
    const ran1 = await runAndReport(a1, new Date(TOMORROW_10.getTime() + 20_000));
    check("at 10 AM it is placed: her number, from the desk's own", ran1 === true && placed.length === 1 && placed[0].To === P.dana && placed[0].From === DESK, placed);
    const onCard = await db.assistantMessage.findMany({ where: { organizationId: id, actionId: a1, direction: "OUT" }, orderBy: { createdAt: "asc" }, select: { body: true } });
    check("…and what it said when it went is on that call's own card", onCard[onCard.length - 1]?.body === "The AI desk is calling Dana Lee now. I'll tell you here how it went.", onCard);

    const c2 = await ask("desk_call", { name: "Olga Petrova", who: null, id: null, ask: "Quick question about the railing.", date: "2026-12-09", time: "21:00" });
    check("a call set for 9 PM: refused before any read-back, with the hours", !c2.proposed && /between 8 AM and 8 PM/.test(notDone(c2)), c2.data);

    // ── 2. A text set for later, called off ──
    const t1 = await ask("send_message", { name: "Dana Lee", who: null, id: null, channel: "email", subject: null, message: "Hi Dana — following up on your deck. Any questions?", date: "2026-12-11", time: "09:00" });
    check("\"email Dana Friday at 9\": read back with its time", /^Email Dana Lee \(lead\) Fri, Dec 11 at 9:00 AM: "Hi Dana/.test(t1.proposed?.readback ?? ""), t1.proposed?.readback);
    const at1 = t1.proposed?.id ?? "";
    const saidT = await yes(at1);
    check("…the yes sets it", saidT === `Set — the email goes to Dana Lee Fri, Dec 11 at 9:00 AM. Say "cancel the message to Dana" to call it off.` && (await row(at1))?.status === "QUEUED", saidT);
    const off = await run("cancel_reminder", { reminderId: at1 });
    check("\"cancel the message to Dana\": called off, nothing sent", off.cancelled === true && (await row(at1))?.status === "CANCELED", off);
    check("…and cancelling it again says it isn't set", typeof (await run("cancel_reminder", { reminderId: at1 })).error === "string");

    // ── 3. Notes ──
    const n1 = await ask("add_note", { name: "Dana Lee", who: null, id: null, note: "Wants composite. Prefers calls after 5 PM." });
    check("a note on a lead: read back word for word", n1.proposed?.readback === 'Note on Dana Lee (lead): "Wants composite. Prefers calls after 5 PM."', n1.proposed?.readback);
    check("…kept on a yes, on the lead, by the one who asked", (await yes(n1.proposed?.id ?? "")) === "Noted on Dana Lee's lead." && (await db.activityEvent.count({ where: { organizationId: id, leadId: dana.id, kind: "NOTE", actorId: admin.id, summary: "Note: Wants composite. Prefers calls after 5 PM." } })) === 1);
    const n2 = await ask("add_note", { name: "Olga", who: "client", id: null, note: "Gate code is 4411." });
    await yes(n2.proposed?.id ?? "");
    check("a note on a client lands on the client's Activity", (await db.activityEvent.count({ where: { organizationId: id, clientId: olga.id, kind: "NOTE" } })) === 1);

    // ── 4. A lead given, taken, moved ──
    const g1 = await ask("lead_owner", { name: "Dana Lee", id: null, to: "Riley" });
    check("\"give Dana's lead to Riley\": read back, and that Riley is told", g1.proposed?.readback === "Give Dana Lee's lead to Riley Rep — they get a text and an email about it.", g1.proposed?.readback ?? g1.data);
    const gs = await yes(g1.proposed?.id ?? "");
    const danaNow = await db.lead.findUnique({ where: { id: dana.id } });
    check("…on the yes it is Riley's: assigned and claimed, out of the new pool", gs === "Dana Lee's lead is Riley's now — they've been told." && danaNow?.assignedToId === rep.id && danaNow.claimedById === rep.id && danaNow.status === "CLAIMED", { gs, danaNow });
    check("…and the trail says who gave it to whom", (await db.activityEvent.count({ where: { organizationId: id, leadId: dana.id, summary: "Dana Lee → given to Riley Rep" } })) === 1);
    check("the crew don't get leads", /Nobody named Casey works leads here/.test(notDone(await ask("lead_owner", { name: "Tom Becker", id: null, to: "Casey" }))), notDone(await ask("lead_owner", { name: "Tom Becker", id: null, to: "Casey" })));
    check("a sales rep can't give a lead to someone else", /Only an owner or a manager can give a lead to someone else/.test(notDone(await ask("lead_owner", { name: "Tom Becker", id: null, to: "Quinn" }, NOW, sales))));
    const take = await ask("lead_owner", { name: "Tom Becker", id: null, to: "me" }, NOW, sales);
    check("…but can take a new one for themselves", take.proposed?.readback === "Take Tom Becker's lead yourself." && (await yes(take.proposed?.id ?? "", NOW, sales)) === "Tom Becker's lead is yours now." && (await db.lead.findUnique({ where: { id: tom.id } }))?.claimedById === rep.id, take.proposed ?? take.data);
    check("…and can't reach another rep's lead at all", /another rep's lead/.test(notDone(await ask("lead_owner", { name: "Sam Rivers", id: null, to: "me" }, NOW, sales))), notDone(await ask("lead_owner", { name: "Sam Rivers", id: null, to: "me" }, NOW, sales)));
    const s1 = await ask("lead_status", { name: "Tom Becker", id: null, status: "contacted" });
    check("\"mark Tom contacted\": read back with where it was", s1.proposed?.readback === "Mark Tom Becker's lead contacted (it was claimed).", s1.proposed?.readback ?? s1.data);
    await yes(s1.proposed?.id ?? "");
    const tomNow = await db.lead.findUnique({ where: { id: tom.id } });
    check("…moved, and the speed-to-lead clock stops at the first contact", tomNow?.status === "CONTACTED" && !!tomNow.contactedAt, tomNow);
    check("…asked again, it is already so — no read-back", /already contacted/.test(notDone(await ask("lead_status", { name: "Tom Becker", id: null, status: "contacted" }))));
    const lost = await ask("lead_status", { name: "Tom", id: null, status: "lost" });
    await yes(lost.proposed?.id ?? "");
    check("\"the Tom lead is lost\"", (await db.lead.findUnique({ where: { id: tom.id } }))?.status === "LOST");

    // ── 5. The Inbox's buttons ──
    check("no conversation yet: said so", /no conversation with Olga Petrova/.test(String((await run("inbox_mark", { name: "Olga", who: null, id: null, mark: "close" })).notDone)));
    const th = await ensureThread(id, { clientId: olga.id, name: olga.name, email: olga.email, phone: olga.phone });
    const m1 = await run("inbox_mark", { name: "Olga", who: null, id: null, mark: "urgent" });
    check("\"mark Olga's message urgent\": done at once, said", m1.say === "Olga Petrova's conversation is marked urgent." && (await db.clientThread.findUnique({ where: { id: th.id } }))?.urgent === true, m1);
    const m2 = await run("inbox_mark", { name: "Olga", who: null, id: null, mark: "mine" });
    check("\"I'll take Olga's conversation\": it's under Mine", (await db.clientThread.findUnique({ where: { id: th.id } }))?.assignedToId === admin.id && /yours now/.test(String(m2.say)), m2);
    await run("inbox_mark", { name: "Olga", who: null, id: null, mark: "close" });
    const closed = await db.clientThread.findUnique({ where: { id: th.id } });
    check("\"close Olga's conversation\": closed, and urgent comes off with it", closed?.status === "CLOSED" && closed.urgent === false, closed);
    check("…closing it again: already closed", /already is closed/.test(String((await run("inbox_mark", { name: "Olga", who: null, id: null, mark: "close" })).say)));

    // ── 6. SmartBook ──
    const sb = await ask("smartbook", { name: "Sam Rivers", id: null, step: "pause" });
    check("\"pause SmartBook for Sam\" when it isn't writing to him: said, no read-back", !sb.proposed && /SmartBook isn't writing to Sam Rivers right now/.test(notDone(sb)), sb.data);

    // ── 7. The desk's switches ──
    const d1 = await ask("desk_switch", { which: "desk", on: false, minutes: null });
    check("\"pause the AI desk\": read back with what pausing means", d1.proposed?.readback === "Pause the AI desk — calls ring your phone or take a message, and the desk calls nobody, until you turn it back on.", d1.proposed?.readback ?? d1.data);
    check("…paused on the yes", (await yes(d1.proposed?.id ?? "")) === "The AI desk is paused. Calls ring your phone or take a message until you turn it back on." && (await readDeskSettings(id)).paused === true);
    check("…asked again: already so, with the desk's switches in one line", /^Already so — the AI desk paused/.test(notDone(await ask("desk_switch", { which: "desk", on: false, minutes: null }))));
    check("…and the trail says it was by voice", (await db.activityEvent.count({ where: { organizationId: id, summary: "Paused the AI desk — by voice" } })) === 1);
    check("while paused, a call can't be set — the desk's own reason, before any read-back", /paused/.test(notDone(await ask("desk_call", { name: "Dana Lee", who: null, id: null, ask: "Hi.", date: "2026-12-09", time: "11:00" }))));
    await yes((await ask("desk_switch", { which: "desk", on: true, minutes: null })).proposed?.id ?? "");
    check("\"turn the desk back on\"", (await readDeskSettings(id)).paused === false);
    await yes((await ask("desk_switch", { which: "call_backs", on: false, minutes: null })).proposed?.id ?? "");
    check("\"turn off call backs\"", (await readDeskSettings(id)).callBacks.on === false);
    const lc = await ask("desk_switch", { which: "lead_calls", on: true, minutes: 10 });
    check("\"have the desk call new leads after 10 minutes\": read back", /within 10 minutes/.test(lc.proposed?.readback ?? ""), lc.proposed?.readback ?? lc.data);
    await yes(lc.proposed?.id ?? "");
    const ds = await readDeskSettings(id);
    check("…on, after 10 minutes, its hours kept", ds.leadCalls.on === true && ds.leadCalls.afterMinutes === 10, ds.leadCalls);
    check("a wait the setup page doesn't offer is asked again", /5, 10, 15, 30 or 60 minutes/.test(notDone(await ask("desk_switch", { which: "lead_calls", on: true, minutes: 7 }))));
    check("a sales rep can't change the desk", /doesn't allow that/.test(notDone(await ask("desk_switch", { which: "desk", on: false, minutes: null }, NOW, sales))));
    const blurb = await run("desk_calls", { which: "recent", name: null });
    check("\"is the desk on?\": desk_calls says its switches", blurb.desk === "on · answers every call · calls new leads nobody reached in 10 minutes · takes a message when a caller asks for a call back", blurb.desk);

    // ── 8. "Can we text you?" ──
    const before = await ask("send_message", { name: "Olga", who: null, id: null, channel: "text", subject: null, message: "Hi Olga — on our way.", date: null, time: null });
    check("a text to someone who never agreed: refused, the one-tap question offered", /one-tap question asking if you may text them/.test(notDone(before)), notDone(before));
    const q = await ask("ask_text_ok", { name: "Olga", who: null, id: null });
    check("\"ask Olga if we can text her\": read back — to her email, for her number, her own tap", q.proposed?.readback === "Email Olga Petrova (client) at olga@example.com, asking if you may text them at (206) 555-0153. They say yes themselves with one tap — then texts to them open.", q.proposed?.readback ?? q.data);
    const qs = await yes(q.proposed?.id ?? "");
    check("…sent on the yes", qs === "Sent — Olga Petrova got an email asking if you may text them. When they tap yes, texts to them open.", qs);
    const mail = OUTBOX ? readdirSync(OUTBOX).filter((f) => /Can-Birch-Lane-Decks-text-you/.test(f)).sort().pop() : undefined;
    const html = mail ? readFileSync(join(OUTBOX, mail), "utf8") : "";
    const token = /\/t\/([A-Za-z0-9_-]{16,})/.exec(html)?.[1] ?? "";
    check("the email went, carrying her link", !!mail && token.length >= 16, mail ?? "no email in the outbox");
    check("…her number is not open for texts yet", !(await hasTextConsent(id, P.olga)));
    check("the page asks her", (await consentAskView(token, NOW))?.state === "ask");
    // (her conversation is taken off this one link, so the thank-you text — the one text in this flow — is not sent)
    const keyRow = await db.syncState.findUnique({ where: { key: `txtok:${token}` } });
    if (keyRow?.cursor) await db.syncState.update({ where: { key: keyRow.key }, data: { cursor: JSON.stringify({ ...JSON.parse(keyRow.cursor), threadId: null }) } });
    const said = await sayYesToTexts(token, NOW);
    check("her tap: her yes is kept, and the page says texts are on", said.ok && said.view.state === "yes" && (await hasTextConsent(id, P.olga)), said);
    check("…kept as SmartBook's email tap is, on her record's trail", (await db.activityEvent.count({ where: { organizationId: id, clientId: olga.id, summary: { contains: "agreed to texts" } } })) === 1);
    check("…a second tap changes nothing", (await sayYesToTexts(token, NOW)).ok && (await db.activityEvent.count({ where: { organizationId: id, clientId: olga.id, summary: { contains: "agreed to texts" } } })) === 1);
    const after = await ask("send_message", { name: "Olga", who: null, id: null, channel: "text", subject: null, message: "Hi Olga — on our way.", date: null, time: null });
    check("now a text to her is read back (not sent here)", after.proposed?.readback === 'Text Olga Petrova (client): "Hi Olga — on our way."', after.proposed?.readback ?? after.data);
    check("asking again: she already agreed", /can already get texts/.test(notDone(await ask("ask_text_ok", { name: "Olga", who: null, id: null }))));
    check("a link nobody made: not active", (await consentAskView("nope-not-a-real-token-123", NOW)) === null && !(await sayYesToTexts("nope-not-a-real-token-123", NOW)).ok);
  } finally {
    await new Promise((r) => setTimeout(r, 1200));
    const leadIds = (await db.lead.findMany({ where: { organizationId: id }, select: { id: true } })).map((x) => x.id);
    await db.aiPhoneCall.deleteMany({ where: { organizationId: id } }).catch(() => null);
    await db.syncState
      .deleteMany({ where: { OR: [{ key: `aidesk:${id}` }, { key: `voicenum:${DESK}` }, { key: { in: leadIds.map((x) => `leadcall:${x}`) } }, { key: { startsWith: `smsok:${id}` } }, { key: { contains: id } }] } })
      .catch(() => null);
    const tokens = await db.syncState.findMany({ where: { key: { startsWith: "txtok:" } }, select: { key: true, cursor: true } }).catch(() => []);
    for (const t of tokens) if (t.cursor?.includes(id)) await db.syncState.delete({ where: { key: t.key } }).catch(() => null);
    await db.organization.deleteMany({ where: { id } }).catch(() => null);
    await db.user.deleteMany({ where: { id: { in: [admin.id, rep.id, crewUser.id] } } }).catch(() => null);
    if (wasOpen) await db.syncState.update({ where: { key: "assistant:open" }, data: { cursor: wasOpen.cursor } }).catch(() => null);
    else await db.syncState.deleteMany({ where: { key: "assistant:open" } }).catch(() => null);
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
    console.log(failures ? `assistant-voice-control-2-flow: ${failures} of ${n} FAILED` : `assistant-voice-control-2-flow: ${n} checks ok`);
    process.exit(failures ? 1 : 0);
  });
