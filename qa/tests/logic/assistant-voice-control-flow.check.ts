// Voice control, part 1 — the whole way through, at the data level (owner, 2026-12-08: "teach AI operator when you say
// to him use AI desk and call this and this lead or person, or send SMS to the client so that it would do it"). Against
// a throwaway company in a COPY of a database, removed at the end; Twilio is a little server of this check's own
// (TWILIO_API_BASE, dev only), so no call is placed; emails go to a folder (EMAIL_DEV_OUTBOX); no text is ever sent
// (a text's plan is checked, never its sending).
//
//   DATABASE_URL=file:/path/to/a/COPY.db EMAIL_DEV_OUTBOX=/path/to/a/folder npx tsx --tsconfig tsconfig.json qa/tests/logic/assistant-voice-control-flow.check.ts
//
// Covered: the Operator's desk_call to a lead and to a client — the read-back, the yes, the dial from the desk's own
// number, who asked riding on the call · the result told to the asker ONCE, on the change's own card: no answer, and
// a call that reached them with what they said · the client call's hello, brief and tools, its message on the
// client's trail, and no lead made · "don't call me", STOP, the hours, a client with no reason — each refused BEFORE
// the read-back, in words · one person with a lead and a client record · several people listed with ids · another
// rep's lead and a Lead Center lead not accepted · send_message: a text refused for want of the person's yes (with
// the email offered), allowed after it, refused after STOP; an email to a LEAD on a conversation of their own ·
// the desk's calls read back · the business overview.
import "../_lib/_server-only";
import http from "node:http";
import type { AddressInfo } from "node:net";

for (const k of ["SMTP_HOST", "SMTP_USER", "RESEND_API_KEY", "OPENAI_API_KEY", "TWILIO_MESSAGING_SERVICE_SID"]) process.env[k] = "";
process.env.TWILIO_ACCOUNT_SID = "ACqa00000000000000000000000000vc";
process.env.TWILIO_AUTH_TOKEN = "qa-only";
process.env.TWILIO_PHONE_NUMBER = "+18665550180";
process.env.TWILIO_APP_URL = "https://www.jobflex.app";
process.env.VOICE_SERVER_URL = "wss://voice.qa.invalid";
process.env.VOICE_SERVER_SECRET = "qa-only-secret";

import { PrismaClient } from "@prisma/client";
import { indexVoiceNumber, saveDeskSettings } from "../../../src/lib/aiDesk/numbers";
import { DEFAULT_DESK } from "../../../src/lib/aiDesk/shared";
import { EMPTY_PROFILE } from "../../../src/lib/aiDesk/profile";
import { leadCallStatus, readLeadCall } from "../../../src/lib/aiDesk/leadCalls";
import { clientCallAnswered, clientCallBrief, clientCallMessage, clientCallStatus, clientCallTool, finishClientCall, readClientCall } from "../../../src/lib/aiDesk/clientCalls";
import { verifyCallToken } from "../../../src/lib/aiDesk/voiceToken";
import { recordTextConsent } from "../../../src/lib/sms/consent";
import { actorFor, type AssistantActor } from "../../../src/lib/assistant/actor";
import { callTool, readFeed, runAction } from "../../../src/lib/assistant/engine";
import { toolNamed } from "../../../src/lib/assistant/tools";
import { contactNamed } from "../../../src/lib/assistant/contact";
import { boardFrom, CALLING_CHIP } from "../../../src/lib/assistant/board";
import { textResultWords } from "../../../src/lib/assistant/inbox";

const db = new PrismaClient();
const TAG = "qa-voicectl";
const DESK = "+18665550181";
const BASE = "https://www.jobflex.app";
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
const twilio = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    res.setHeader("content-type", "application/json");
    const p = new URLSearchParams(body);
    const sid = `CA${TAG}out${placed.length + 1}`;
    placed.push({ To: p.get("To") ?? "", From: p.get("From") ?? "", Url: p.get("Url") ?? "", sid });
    res.statusCode = 201;
    res.end(JSON.stringify({ sid }));
  });
});

// Monday 2026-11-23, 12:16 PM Pacific — inside the desk's calling hours.
const NOW = new Date("2026-11-23T20:16:20Z");
const NIGHT = new Date("2026-11-23T13:05:00Z"); // 5:05 AM Pacific
const plus = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);

async function main() {
  await new Promise<void>((r) => twilio.listen(0, "127.0.0.1", r));
  process.env.TWILIO_API_BASE = `http://127.0.0.1:${(twilio.address() as AddressInfo).port}`;

  await db.organization.deleteMany({ where: { slug: { startsWith: TAG } } });
  await db.user.deleteMany({ where: { email: { startsWith: `${TAG}-` } } });
  await db.syncState.deleteMany({ where: { key: `voicenum:${DESK}` } });
  await db.aiPhoneCall.deleteMany({ where: { callSid: { startsWith: `CA${TAG}` } } });
  const org = await db.organization.create({ data: { name: "Cedar Ridge Builders", slug: `${TAG}-${Date.now()}`, timezone: "America/Los_Angeles", smsFromNumber: "+18665550182" } });
  const id = org.id;
  // A JobFlex admin works in it: the desk and the Operator are on whatever the plan.
  const admin = await db.user.create({ data: { email: `${TAG}-${Date.now()}@platform.jobflex.local`, name: "Quinn Admin", isPlatformAdmin: true } });
  await db.membership.create({ data: { userId: admin.id, organizationId: id, role: "OWNER" } });
  const rep = await db.user.create({ data: { email: `${TAG}-rep-${Date.now()}@platform.jobflex.local`, name: "Riley Rep" } });
  await db.membership.create({ data: { userId: rep.id, organizationId: id, role: "SALES" } });
  await indexVoiceNumber(id, DESK);
  await saveDeskSettings(id, { ...DEFAULT_DESK, profile: { ...EMPTY_PROFILE, greeting: "Hello, it's Cedar Ridge Builders on a recorded line. How can I help you?", about: "Cedar Ridge Builders builds decks." } });

  const P = { dana: "+12065550142", olga: "+12065550143", mike: "+12065550144", john: "+12065550145", parker: "+12065550146", sam: "+12065550147", lc: "+12065550148" };
  const dana = await db.lead.create({ data: { organizationId: id, name: "Dana Lee", phone: P.dana, email: "dana@example.com", status: "NEW", projectType: "Cedar deck", source: "website" } });
  const olga = await db.client.create({ data: { organizationId: id, name: "Olga Petrova", phone: P.olga, email: "olga@example.com", city: "Bothell" } });
  const mikeClient = await db.client.create({ data: { organizationId: id, name: "Mike Stone", phone: P.mike } });
  const mikeLead = await db.lead.create({ data: { organizationId: id, name: "Mike Stone", phone: "(206) 555-0144", status: "CONTACTED", projectType: "Fence" } });
  const johnLead = await db.lead.create({ data: { organizationId: id, name: "John Park", phone: P.john, status: "NEW" } });
  const johnClient = await db.client.create({ data: { organizationId: id, name: "John Parker", phone: P.parker, email: "parker@example.com", city: "Kent" } });
  const sam = await db.lead.create({ data: { organizationId: id, name: "Sam Rivers", phone: P.sam, status: "CONTACTED", assignedToId: admin.id } });
  const routed = await db.lead.create({ data: { organizationId: id, name: "Lena Cho", phone: P.lc, status: "ROUTED", source: "LEAD_CENTER" } });

  const me = (await actorFor(id, admin.id, "app")) as AssistantActor;
  const sales = (await actorFor(id, rep.id, "app")) as AssistantActor;
  const tool = (name: string) => toolNamed(name);
  const ask = async (name: string, args: unknown, now = NOW, actor = me) => callTool(tool(name), JSON.stringify(args), { actor, now });
  const notDone = (r: Awaited<ReturnType<typeof ask>>) => String((r.data as { notDone?: unknown; notAllowed?: unknown })?.notDone ?? (r.data as { notAllowed?: unknown })?.notAllowed ?? "");
  /** The yes: approved as the board's own "say it and it is done" does, then run. */
  const yes = async (actionId: string, now = NOW) => {
    await db.assistantAction.updateMany({ where: { id: actionId, status: "AWAITING" }, data: { status: "QUEUED", approvedAt: now, executeAfter: now } });
    return runAction(actionId, now);
  };
  /** The conversation's own rows for a request, as the engine keeps them: their words, the read-back on its change,
   *  and — after the yes — what the change said. */
  const heard = async (words: string, actionId: string, readback: string) => {
    await db.assistantMessage.create({ data: { organizationId: id, userId: admin.id, channel: "app", direction: "IN", body: words } });
    await db.assistantMessage.create({ data: { organizationId: id, userId: admin.id, channel: "app", direction: "OUT", body: readback, actionId } });
  };
  const answered = async (actionId: string, say: string) => {
    await db.assistantMessage.create({ data: { organizationId: id, userId: admin.id, channel: "app", direction: "IN", body: "yes" } });
    await db.assistantMessage.create({ data: { organizationId: id, userId: admin.id, channel: "app", direction: "OUT", body: say, actionId } });
  };
  const lines = (actionId: string) => db.assistantMessage.findMany({ where: { organizationId: id, userId: admin.id, actionId, direction: "OUT" }, orderBy: { createdAt: "asc" }, select: { body: true } });
  const leadCount = () => db.lead.count({ where: { organizationId: id } });

  try {
    check("the people are who the check thinks", !!me && !!sales && me.role === "OWNER" && sales.role === "SALES", { me: me?.role, sales: sales?.role });

    // ── 1. A lead, called about their own request ──
    const r1 = await ask("desk_call", { name: "Dana Lee", who: null, id: null, ask: null, date: null, time: null });
    check("\"use the AI desk to call the lead Dana\": read back — who, a lead, the number, what the call is for", r1.proposed?.tool === "desk_call" && r1.proposed.readback === "Have the AI desk call Dana Lee (lead) at (206) 555-0142 now — about the request they sent, to set up a visit. It says it is an AI assistant on a recorded line.", r1.proposed?.readback ?? r1.data);
    check("…and nothing is dialled before the yes", placed.length === 0);
    const a1 = r1.proposed?.id ?? "";
    const ran1 = await yes(a1);
    check("on the yes the desk dials: her number, from the desk's own, to the lead-call route", placed.length === 1 && placed[0].To === P.dana && placed[0].From === DESK && placed[0].Url === `${BASE}/api/twilio/voice/lead-call?l=${dana.id}&o=${id}`, placed[0]);
    check("…and the Operator says it is calling, and that the result will come here", ran1?.say === "The AI desk is calling Dana Lee now. I'll tell you here how it went.", ran1?.say);
    const lc = await readLeadCall(dana.id);
    check("…the call carries who asked and their change, and was a person's (not the automatic one)", lc?.op?.userId === admin.id && lc.op.actionId === a1 && lc.auto === false && lc.by === admin.id && lc.status === "calling", lc);
    check("…an outgoing call on the Phone page, on the lead", (await db.aiPhoneCall.findUnique({ where: { callSid: placed[0].sid } }))?.leadId === dana.id);
    // Nobody picks up.
    await leadCallStatus(id, dana.id, { CallStatus: "no-answer", CallSid: placed[0].sid, CallDuration: "0" });
    let told = await lines(a1);
    check("nobody picked up: the one who asked is told, on that change", told.length === 1 && told[0].body === "Dana Lee didn't pick up the AI desk's call.", told);
    await leadCallStatus(id, dana.id, { CallStatus: "no-answer", CallSid: placed[0].sid, CallDuration: "0" });
    check("…once, however often the phone company repeats itself", (await lines(a1)).length === 1);

    // ── 2. A client needs a reason ──
    const r2 = await ask("desk_call", { name: "Olga", who: "client", id: null, ask: null, date: null, time: null });
    check("a client is never called without a reason: the Operator is told to ask for it", !r2.proposed && /What should the desk tell or ask Olga Petrova\?/.test(notDone(r2)), r2.data);

    // ── 3. A client, called with the team's words ──
    const words = "We're running about an hour late today — is 3 PM still OK?";
    const r3 = await ask("desk_call", { name: "Olga Petrova", who: null, id: null, ask: words, date: null, time: null });
    check("\"have the desk call Olga and tell her we're an hour late\": read back with the words", r3.proposed?.readback === `Have the AI desk call Olga Petrova (client) at (206) 555-0143 now — to: "${words}". It says it is an AI assistant on a recorded line.`, r3.proposed?.readback ?? r3.data);
    const a3 = r3.proposed?.id ?? "";
    const before = await leadCount();
    await heard("have the desk call Olga and tell her we're an hour late", a3, r3.proposed?.readback ?? "");
    const ran3 = await yes(a3);
    await answered(a3, ran3?.say ?? "");
    const p3 = placed[1];
    check("on the yes the desk dials the client, to the client-call route", p3?.To === P.olga && p3.From === DESK && p3.Url === `${BASE}/api/twilio/voice/client-call?c=${olga.id}&o=${id}`, p3);
    const row3 = await db.aiPhoneCall.findUnique({ where: { callSid: p3?.sid ?? "" } });
    check("…an outgoing call on the Phone page, on no lead", row3?.direction === "OUTBOUND" && row3.leadId === null && row3.toNumber === P.olga && /called Olga Petrova, a client/.test(row3.summary ?? ""), row3);
    check("…on the client's trail, with what was asked", (await db.activityEvent.count({ where: { organizationId: id, clientId: olga.id, summary: { contains: "The AI desk is calling Olga Petrova — asked to: We're running about an hour late" } } })) === 1);
    // The card while it rings.
    let feed = await readFeed(me, plus(5));
    let card = boardFrom({ feed, now: plus(5) }).tasks.find((t) => t.action?.id === a3);
    check("while it rings the card says Calling", card?.chip === CALLING_CHIP && /is calling Olga Petrova now/.test(card?.text ?? ""), { chip: card?.chip, text: card?.text });

    // She picks up.
    const xml = await clientCallAnswered(id, olga.id, { CallSid: p3.sid, AnsweredBy: "human", To: P.olga }, BASE);
    const token = verifyCallToken(/<Parameter name="token" value="([^"]+)"/.exec(xml)?.[1] ?? "");
    check("a person answers: the live desk, on a token of the client kind for her", /<Stream /.test(xml) && token?.kind === "client" && token.ref === olga.id && token.from === P.olga && /\/api\/twilio\/voice\/client-call\/after\?c=/.test(xml), xml.slice(0, 240));
    const brief = token ? await clientCallBrief(token) : null;
    check("the hello says what it is and that the line is recorded, and asks for her", brief?.ok === true && brief.greeting === "Hi, this is the AI assistant for Cedar Ridge Builders, calling on a recorded line. Am I speaking with Olga?", brief && brief.ok ? brief.greeting : brief);
    check("the brief has the team's reason, and that no times are offered or booked on this call", brief?.ok === true && brief.instructions.includes(`in their words: "${words}"`) && /You placed this call to Olga Petrova, a client of the company/.test(brief.instructions) && /you cannot offer or book visit times/.test(brief.instructions), brief && brief.ok ? brief.instructions.slice(-900) : brief);
    check("…with only a message, a hand-over, the goodbye and \"don't call me\" as tools", brief?.ok === true && brief.tools.map((t) => (t as { name?: string }).name).sort().join() === "do_not_call,end_call,take_message,transfer_call", brief && brief.ok ? brief.tools.map((t) => (t as { name?: string }).name) : "");
    const msg = token ? await clientCallMessage(token, { name: "Olga Petrova", phone: P.olga, about: "No problem, 3 PM works" }) : null;
    check("what she answers is written down — on the call and on HER trail", msg?.ok === true && (await db.aiPhoneCall.findUnique({ where: { callSid: p3.sid } }))?.summary === "Message from Olga Petrova: No problem, 3 PM works" && (await db.activityEvent.count({ where: { organizationId: id, clientId: olga.id, summary: { contains: "took a message from Olga Petrova: No problem, 3 PM works" } } })) === 1);
    if (token) await finishClientCall(token, { outcome: "done", transcript: [{ role: "desk", text: "Hi, this is the AI assistant for Cedar Ridge Builders." }, { role: "caller", text: "Yes, this is Olga. No problem, 3 PM works." }], seconds: 48, booked: null, messageTaken: true });
    told = await lines(a3);
    const news = told[told.length - 1]?.body ?? "";
    check("the call ends: the one who asked is told what she said, in her words, on that change", news === `"No problem, 3 PM works" — Olga Petrova told the AI desk.`, told);
    await clientCallStatus(id, olga.id, { CallStatus: "completed", CallSid: p3.sid, CallDuration: "48" });
    check("…once — the phone company's own \"completed\" adds nothing", (await lines(a3)).filter((l) => /Olga Petrova told the AI desk/.test(l.body)).length === 1 && (await lines(a3)).length === 3);
    check("…a call to a client makes no lead", (await leadCount()) === before);
    const cc = await readClientCall(olga.id);
    check("…and the call is closed as a message taken", cc?.status === "done" && cc.result === "message" && cc.told === true && cc.seconds === 48, cc);
    feed = await readFeed(me, plus(120));
    card = boardFrom({ feed, now: plus(120) }).tasks.find((t) => t.action?.id === a3);
    check("the card now carries the news — not \"calling now\" — and is Done", card?.chip === "Done" && card?.line === `"No problem, 3 PM works" — Olga Petrova told the AI desk.`, { chip: card?.chip, text: card?.text, line: card?.line });

    // ── 4. The desk's own calls, read back ──
    const dc = (await tool("desk_calls")!.kind) === "read" ? ((await (tool("desk_calls") as { run: (c: unknown, a: unknown) => Promise<unknown> }).run({ actor: me, now: NOW }, { which: "recent", name: null })) as { canCallNow: string; calls: string[]; count: number; minutesLeft: number | null }) : null;
    check("\"what calls did the desk make\": both calls, who with and how each went — and that the desk can dial", dc?.canCallNow === "yes" && dc.count === 2 && dc.calls.some((l) => /the desk called Dana Lee/.test(l) && /didn't answer/.test(l)) && dc.calls.some((l) => /the desk called Olga Petrova · 48 sec/.test(l) && /this is Olga\. No problem, 3 PM works/.test(l) && !/\n/.test(l)), dc);
    const dcOlga = (await (tool("desk_calls") as unknown as { run: (c: unknown, a: unknown) => Promise<{ count: number; note?: string }> }).run({ actor: me, now: NOW }, { which: "recent", name: "Olga" }));
    const dcNone = (await (tool("desk_calls") as unknown as { run: (c: unknown, a: unknown) => Promise<{ count: number; note?: string }> }).run({ actor: me, now: NOW }, { which: "recent", name: "Zed" }));
    check("…one person's calls by name, and a plain \"none on record\" for somebody never called", dcOlga.count === 1 && dcNone.count === 0 && dcNone.note === "No desk call with Zed on record.", { dcOlga, dcNone });

    // ── 5. Refused BEFORE the read-back, in words ──
    const night = await ask("desk_call", { name: "Olga Petrova", who: null, id: null, ask: "Call us back.", date: null, time: null }, NIGHT);
    check("at 5 AM: no read-back — the desk calls 8 AM to 8 PM", !night.proposed && /The AI desk can't call Olga Petrova right now: The desk calls between 8 AM and 8 PM your time/.test(notDone(night)) && /I can email them instead/.test(notDone(night)), night.data);
    // "Don't call me again."
    const r5 = await ask("desk_call", { name: "Olga Petrova", who: null, id: null, ask: "Checking in.", date: null, time: null }, plus(3600));
    await yes(r5.proposed?.id ?? "", plus(3600));
    const p5 = placed[2];
    const xml5 = await clientCallAnswered(id, olga.id, { CallSid: p5?.sid ?? "", AnsweredBy: "human", To: P.olga }, BASE);
    const token5 = verifyCallToken(/<Parameter name="token" value="([^"]+)"/.exec(xml5)?.[1] ?? "");
    const dnc = token5 ? await clientCallTool(token5, "do_not_call", { reason: "stop calling" }) : null;
    check("\"don't call me\": noted on the call", dnc?.ok === true && (await readClientCall(olga.id))?.dnc === true);
    const again = await ask("desk_call", { name: "Olga Petrova", who: null, id: null, ask: "One more thing.", date: null, time: null }, plus(7200));
    check("…and the next request to call her is refused, with the reason", !again.proposed && /They asked the desk not to call them again\./.test(notDone(again)), again.data);
    // STOP.
    await db.smsOptOut.create({ data: { phone: P.john } });
    const stopped = await ask("desk_call", { name: "John Park", who: "lead", id: null, ask: null, date: null, time: null });
    check("a person who texted STOP is not called", !stopped.proposed && /texted STOP/.test(notDone(stopped)), stopped.data);
    await db.smsOptOut.deleteMany({ where: { phone: P.john } });

    // ── 6. Who is meant ──
    const mikeCall = await ask("desk_call", { name: "Mike Stone", who: null, id: null, ask: "Your fence estimate is ready.", date: null, time: null });
    check("one person with a lead AND a client record is one choice — an open lead is called as a lead", mikeCall.proposed?.readback.startsWith("Have the AI desk call Mike Stone (lead) at (206) 555-0144 now") === true, mikeCall.proposed?.readback ?? mikeCall.data);
    const several = await ask("desk_call", { name: "John", who: null, id: null, ask: "Call us.", date: null, time: null });
    const sv = notDone(several);
    check("several people: none is guessed — they are listed, numbered, each with its id for the next call", !several.proposed && /^Several match "John"/.test(sv) && sv.includes(`(id ${johnClient.id})`) && sv.includes(`(id ${johnLead.id})`) && /John Parker — client, Kent/.test(sv) && /John Park — lead/.test(sv) && /never the ids/.test(sv), sv);
    const byId = await ask("desk_call", { name: "John", who: "client", id: johnClient.id, ask: "Call us.", date: null, time: null });
    check("…and the id then names exactly one", byId.proposed?.readback.startsWith("Have the AI desk call John Parker (client) at (206) 555-0146 now") === true, byId.proposed?.readback ?? byId.data);
    const none = await ask("desk_call", { name: "Zed Nobody", who: null, id: null, ask: "Hello.", date: null, time: null });
    check("a name on no record is not called: say so", !none.proposed && notDone(none) === "I can't find a client or a lead named Zed Nobody.", none.data);
    const others = await contactNamed(sales, { name: "Sam Rivers", who: "lead", id: null }, { prefer: "open-lead" });
    check("a sales rep does not reach another rep's lead", !others.ok && others.say === "Sam Rivers is another rep's lead — only they or a manager can reach them.", others);
    const locked = await contactNamed(me, { name: "Lena Cho", who: null, id: null }, { prefer: "client" });
    check("a Lead Center lead nobody accepted keeps its phone and email closed", !locked.ok && /Lena Cho is a Lead Center lead you haven't accepted yet/.test(locked.say), locked);
    void sam;
    void routed;
    void mikeLead;

    // ── 7. A text needs the person's own yes ──
    const text = "Hi Olga — we're running about an hour late today. Sorry for the wait.";
    const t1 = await ask("send_message", { name: "Olga Petrova", who: null, id: null, channel: "text", subject: null, message: text, date: null, time: null });
    check("\"send SMS to the client\" who never agreed to texts: no read-back — the reason, the email offered, and (part 2) the one-tap question for their yes", !t1.proposed && notDone(t1) === "Olga Petrova hasn't agreed to get texts from your number yet, so a text can't go to them. I can email them at olga@example.com instead, or email them a one-tap question asking if you may text them — want me to?", t1.data);
    await recordTextConsent(id, P.olga, { source: "booking", name: "Olga Petrova", clientId: olga.id });
    const t2 = await ask("send_message", { name: "Olga Petrova", who: null, id: null, channel: "text", subject: null, message: text, date: null, time: null });
    check("after her yes to texts: read back word for word", t2.proposed?.tool === "send_message" && t2.proposed.readback === `Text Olga Petrova (client): "${text}"`, t2.proposed?.readback ?? t2.data);
    await db.smsOptOut.create({ data: { phone: P.olga } });
    const t3 = await ask("send_message", { name: "Olga Petrova", who: null, id: null, channel: "text", subject: null, message: text, date: null, time: null });
    check("after STOP: never again, whatever she agreed to before", !t3.proposed && /Olga Petrova texted STOP to your number, so no text can go to them\./.test(notDone(t3)), t3.data);
    await db.smsOptOut.deleteMany({ where: { phone: P.olga } });
    const t4 = await ask("send_message", { name: "Mike Stone", who: null, id: null, channel: "email", subject: null, message: "Hi Mike.", date: null, time: null });
    check("an email to somebody with no email on file is refused in words — and Mike Stone is one person here too (the client)", !t4.proposed && notDone(t4) === "Mike Stone has no email on file — text them, or add an email first.", t4.data);
    const t5 = await ask("send_message", { name: "Mike Stone", who: null, id: null, channel: "text", subject: null, message: "Hi Mike.", date: null, time: null });
    check("…a text to somebody with neither their yes nor an email says a call is the way", !t5.proposed && /hasn't agreed to get texts[\s\S]*They have no email on file either — a call is the way to reach them\./.test(notDone(t5)), t5.data);
    check("every way a text can fail has its own plain words", textResultWords({ ok: false, reason: "opted-out" }, "Dana") === "No text went out: Dana texted STOP, so no text can go to that number." && /hasn't agreed to get texts/.test(textResultWords({ ok: true, id: "x", status: "SKIPPED", why: "no-consent" }, "Dana")) && /no texting number yet/.test(textResultWords({ ok: true, id: "x", status: "SKIPPED", why: "no-number" }, "Dana")) && textResultWords({ ok: true, id: "x", status: "SENT" }, "Dana") === "Sent — the text went to Dana." && /this month's texts are used up/.test(textResultWords({ ok: false, reason: "allowance" }, "Dana")));

    // ── 8. An email to a LEAD ──
    const body = "Hi Dana — just checking in on the cedar deck estimate. Any questions I can answer?";
    const e1 = await ask("send_message", { name: "Dana", who: "lead", id: null, channel: "email", subject: "Your deck estimate", message: body, date: null, time: null });
    check("\"email the lead Dana and follow up on her estimate\": read back with its subject", e1.proposed?.readback === `Email Dana Lee (lead) — subject "Your deck estimate": "${body}"`, e1.proposed?.readback ?? e1.data);
    const thread = await db.clientThread.findFirst({ where: { organizationId: id, leadId: dana.id } });
    check("…on a conversation of her own (a lead's, no client)", !!thread && thread.clientId === null && thread.email === "dana@example.com");
    const ranE = await yes(e1.proposed?.id ?? "");
    const sent = await db.clientMessage.findFirst({ where: { threadId: thread?.id ?? "", direction: "OUT", channel: "EMAIL" } });
    check("on the yes it goes, is filed on the conversation, and the Operator says Sent", ranE?.say === "Sent — the email went to Dana Lee. Their answer lands in the Inbox." && sent?.subject === "Your deck estimate" && sent.body === body && sent.toAddr === "dana@example.com", { say: ranE?.say, sent });
    check("…and the change is Done", (await db.assistantAction.findUnique({ where: { id: e1.proposed?.id ?? "" } }))?.status === "DONE");

    // ── 9. The business in one breath ──
    const ov = (await (tool("business_overview") as unknown as { run: (c: unknown, a: unknown) => Promise<Record<string, unknown>> }).run({ actor: me, now: new Date() }, {})) as { inOneBreath: string; numbers: string[]; first: string | null; aiDesk: string | null; page: string; asOf: string };
    check("\"how's my business\": one look-up — the opening sentence, the office's numbers, what comes first, the desk's calls today", typeof ov.inOneBreath === "string" && ov.inOneBreath.length > 5 && ov.numbers.length >= 6 && ov.page === "/dashboard/crm" && /placed 3 today/.test(ov.aiDesk ?? ""), ov);
    const ovRep = (await (tool("business_overview") as unknown as { run: (c: unknown, a: unknown) => Promise<Record<string, unknown>> }).run({ actor: sales, now: new Date() }, {})) as { numbers: string[]; last30Days: string | null; aiDesk: string | null };
    check("…a sales rep gets no company money in it", ovRep.numbers.length === 0 && ovRep.last30Days === null && ovRep.aiDesk === null, ovRep);
  } finally {
    await new Promise((r) => setTimeout(r, 1500));
    await db.aiPhoneCall.deleteMany({ where: { organizationId: id } }).catch(() => null);
    const leadIds = (await db.lead.findMany({ where: { organizationId: id }, select: { id: true } })).map((x) => x.id);
    const clientIds = (await db.client.findMany({ where: { organizationId: id }, select: { id: true } })).map((x) => x.id);
    await db.smsOptOut.deleteMany({ where: { phone: { in: Object.values(P) } } }).catch(() => null);
    await db.syncState
      .deleteMany({ where: { OR: [{ key: `aidesk:${id}` }, { key: `voicenum:${DESK}` }, { key: { in: leadIds.map((x) => `leadcall:${x}`) } }, { key: { in: clientIds.map((x) => `clientcall:${x}`) } }, { key: { contains: id } }] } })
      .catch(() => null);
    await db.organization.deleteMany({ where: { id } }).catch(() => null);
    await db.user.deleteMany({ where: { id: { in: [admin.id, rep.id] } } }).catch(() => null);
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
    console.log(failures ? `assistant-voice-control-flow: ${failures} of ${n} FAILED` : `assistant-voice-control-flow: ${n} checks ok`);
    process.exit(failures ? 1 : 0);
  });
