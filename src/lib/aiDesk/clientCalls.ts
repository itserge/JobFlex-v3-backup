// THE AI DESK CALLS A CLIENT (owner, 2026-12-08: "teach AI operator when you say to him use AI desk and call this
// and this lead or person … so that it would do it") — server only.
//
// Until now the desk dialed out to LEADS only (lib/aiDesk/leadCalls): the button on the lead page, the automatic call
// to a new lead, a call back a caller asked for. A client — somebody the company already works for — could not be
// called at all. This is that call, and it is always one somebody asked for, with a reason of their own:
//
//   callClient          one call to one client, from the desk's number, with WHAT TO SAY OR ASK (askedCallShared):
//                       the company's side ready (leadCalls leadCallReadiness — the same desk, number, plan and
//                       minutes), a US/Canadian phone on the client's record, not STOP, not "don't call", not while
//                       the desk is on the line with them, three a day at the most, 8 AM–8 PM company time
//   clientCallAnswered  the TwiML when it connects: a person → the live desk (token kind "client"); a machine, after
//                       its beep → a short voicemail in the company's name that asks them to call back
//   clientCallBrief     the desk's own instructions with THIS CALL turned around: the desk placed it, to a client, for
//                       the team's reason. It takes messages, puts them through, or ends the call — it does NOT offer
//                       or book times on this call (those tools are a caller's and a lead's)
//   clientCallMessage   take_message: what they said, onto the client's own trail (never a lead)
//   clientCallTool      do_not_call
//   finishClientCall    the transcript, the outcome and the minutes (liveCall finishCall, never a new lead), then how
//                       it went onto the client's trail — and to the person who asked (askedCall tellAsker)
//   clientCallStatus    Twilio's word on how it ended: no answer, busy, a voicemail, a call that never connected
//
// WHO MAY BE CALLED: a client on the company's own book, at the number on their record — the number they gave the
// company about their own job. Never a number that is nobody's record, and never a list: one person, one reason, one
// yes. The desk says at once that it is an AI assistant and that the line is recorded, as on every call it places.
//
// State: SyncState `clientcall:<clientId>` — the desk's last call to that client (no schema change). The call itself
// is an AiPhoneCall row (direction OUTBOUND, no lead) beside its `callout:<callSid>` outcome, so the Phone page shows
// it; the client's page reads the trail.
import "server-only";
import { db } from "@/lib/db";
import { isUsCanadaNumber, toE164 } from "@/lib/phone";
import { logActivity, TRAIL_KINDS } from "@/lib/activityLog";
import { SAY } from "@/lib/sdk/twilioVoice";
import { companyFacts } from "./facts";
import { deskNumberFor } from "./forwardTest";
import { finishCall, type CallOutcome } from "./liveCall";
import { deskBalanceFor } from "./minutes";
import { readDeskSettings } from "./numbers";
import { deskInstructions, profileFromFacts } from "./profile";
import { listenBrief, transcribeBrief, type TranscribeBrief } from "./shared";
import { DESK_TOOLS } from "./testCall";
import { signCallToken, voiceServerConfigured, voiceStreamUrl, type CallToken } from "./voiceToken";
import { callbackBase, deskMayNotDial, DO_NOT_CALL_TOOL, inCallingHours, leadCallReadiness, noteDoNotCall, placeCall, twilioWords } from "./leadCalls";
import { askBriefLines, cleanAsk, parseAsker, type CallAsker } from "./askedCallShared";
import { tellAsker } from "./askedCall";

export type ClientCallStatus = "calling" | "talking" | "done" | "voicemail" | "no-answer" | "busy" | "failed";

export type ClientCall = {
  sid: string | null;
  /** When the call was placed (ISO). */
  at: string;
  /** Who asked for it. */
  by: string | null;
  status: ClientCallStatus;
  /** What the desk got done on a call it talked on. */
  result: "message" | "transfer" | "talked" | null;
  seconds: number;
  error: string | null;
  /** They told the desk not to call again. */
  dnc: boolean;
  /** When each desk call to this client was placed, newest last — the cap reads it. */
  times: string[];
  /** What the team asked the desk to say or ask. */
  ask: string;
  /** Asked for through the AI Operator: who asked, and their change — they are told how it went, once (`told`). */
  op?: CallAsker;
  told?: boolean;
};

const KEY = (clientId: string) => `clientcall:${clientId}`;
const STATUSES: ClientCallStatus[] = ["calling", "talking", "done", "voicemail", "no-answer", "busy", "failed"];
const IN_CALL_MS = 15 * 60_000;
const DAY_MS = 24 * 3600_000;
/** Desk calls to one client in 24 hours. */
export const CLIENT_CALLS_PER_DAY = 3;
const HANGUP = `<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>`;
export const CLIENT_CALL_HOURS = "The desk calls between 8 AM and 8 PM your time — try again then.";

const CLIENT_SELECT = { id: true, organizationId: true, name: true, phone: true, email: true, address: true, city: true, state: true, zip: true } as const;
type ClientForCall = { id: string; organizationId: string; name: string; phone: string | null; email: string | null; address: string | null; city: string | null; state: string | null; zip: string | null };

const xmlEsc = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c] ?? c);
const firstName = (name: string) => name.trim().split(/\s+/)[0] || "there";
const spokenPhone = (e164: string) => e164.replace(/^\+1/, "").replace(/(\d{3})(\d{3})(\d{4})/, "$1-$2-$3");

/* ── State ────────────────────────────────────────────────────────────── */

function parseCall(raw: string): ClientCall | null {
  try {
    const o = JSON.parse(raw) as Partial<ClientCall>;
    if (typeof o.at !== "string" || !STATUSES.includes(o.status as ClientCallStatus)) return null;
    return {
      sid: typeof o.sid === "string" ? o.sid : null,
      at: o.at,
      by: typeof o.by === "string" ? o.by : null,
      status: o.status as ClientCallStatus,
      result: o.result === "message" || o.result === "transfer" || o.result === "talked" ? o.result : null,
      seconds: Number.isFinite(o.seconds) ? Math.max(0, Math.round(Number(o.seconds))) : 0,
      error: typeof o.error === "string" ? o.error.slice(0, 300) : null,
      dnc: o.dnc === true,
      times: Array.isArray(o.times) ? o.times.filter((t): t is string => typeof t === "string").slice(-10) : [],
      ask: cleanAsk(typeof o.ask === "string" ? o.ask : ""),
      ...(parseAsker(o.op) ? { op: parseAsker(o.op)! } : {}),
      ...(o.told === true ? { told: true } : {}),
    };
  } catch {
    return null;
  }
}

export async function readClientCall(clientId: string): Promise<ClientCall | null> {
  const row = await db.syncState.findUnique({ where: { key: KEY(clientId) }, select: { cursor: true } }).catch(() => null);
  return row ? parseCall(row.cursor) : null;
}

async function writeClientCall(clientId: string, call: ClientCall): Promise<void> {
  const cursor = JSON.stringify(call);
  await db.syncState.upsert({ where: { key: KEY(clientId) }, create: { key: KEY(clientId), cursor }, update: { cursor } });
}

/** Change the client's call — only while it is still the call this event is about. */
async function patchClientCall(clientId: string, callSid: string | null | undefined, change: Partial<ClientCall>): Promise<ClientCall | null> {
  const cur = await readClientCall(clientId);
  if (!cur || (cur.sid && callSid && cur.sid !== callSid)) return null;
  const next = { ...cur, ...change };
  await writeClientCall(clientId, next);
  return next;
}

const inProgress = (call: ClientCall | null, now: Date) => !!call && (call.status === "calling" || call.status === "talking") && now.getTime() - Date.parse(call.at) < IN_CALL_MS;

/* ── May the desk call them ───────────────────────────────────────────── */

/** Why this client cannot be called by the desk, or null. */
async function clientBlock(client: ClientForCall, call: ClientCall | null, now: Date): Promise<string | null> {
  const phone = toE164(client.phone ?? "");
  if (!phone || !isUsCanadaNumber(phone)) return `${client.name} has no US or Canadian phone number on file to call.`;
  const never = await deskMayNotDial(client.organizationId, phone);
  if (never) return never;
  if (call?.dnc) return "They asked the desk not to call them again.";
  if (inProgress(call, now)) return "The desk is calling them now.";
  if ((call?.times ?? []).filter((t) => now.getTime() - Date.parse(t) < DAY_MS).length >= CLIENT_CALLS_PER_DAY) return "The desk has called them three times today — a person should try next.";
  return null;
}

/** May the desk call this client now — and if not, why (null when it may). The Operator's read-back asks first. */
export async function clientCallBlocker(organizationId: string, clientId: string, timeZone: string, now = new Date()): Promise<string | null> {
  const client = (await db.client.findFirst({ where: { id: clientId, organizationId, deletedAt: null }, select: CLIENT_SELECT })) as ClientForCall | null;
  if (!client) return "That client isn't here any more.";
  const ready = await leadCallReadiness(organizationId);
  if (!ready.ok) return ready.why;
  const blocked = await clientBlock(client, await readClientCall(clientId), now);
  if (blocked) return blocked;
  return inCallingHours(now, timeZone, false) ? null : CLIENT_CALL_HOURS;
}

/* ── Placing the call ─────────────────────────────────────────────────── */

/** One desk call to one client, for the team's reason. `by`: who asked; `op`: the Operator's change it was asked
 *  through (they are told how it went). */
export async function callClient(organizationId: string, clientId: string, opts: { by: string | null; ask: string; now?: Date; op?: CallAsker | null }): Promise<{ ok: true; call: ClientCall } | { ok: false; error: string }> {
  const now = opts.now ?? new Date();
  const ask = cleanAsk(opts.ask);
  if (!ask) return { ok: false, error: "Say what the desk should tell or ask them." };
  const client = (await db.client.findFirst({ where: { id: clientId, organizationId, deletedAt: null }, select: CLIENT_SELECT })) as ClientForCall | null;
  if (!client) return { ok: false, error: "That client isn't here any more." };
  const [ready, prior, facts] = await Promise.all([leadCallReadiness(organizationId), readClientCall(clientId), companyFacts(organizationId).catch(() => null)]);
  if (!ready.ok) return { ok: false, error: ready.why };
  const blocked = await clientBlock(client, prior, now);
  if (blocked) return { ok: false, error: blocked };
  if (!inCallingHours(now, facts?.timezone || "America/New_York", false)) return { ok: false, error: CLIENT_CALL_HOURS };

  const phone = toE164(client.phone ?? "")!;
  const times = [...(prior?.times ?? []).filter((t) => now.getTime() - Date.parse(t) < DAY_MS), now.toISOString()];
  const call: ClientCall = { sid: null, at: now.toISOString(), by: opts.by, status: "calling", result: null, seconds: 0, error: null, dnc: false, times, ask, ...(opts.op ? { op: opts.op } : {}) };
  // Written before the call is placed: the answer can reach the app before Twilio's reply to the REST call does.
  await writeClientCall(clientId, call);
  const base = await callbackBase();
  const q = `?c=${encodeURIComponent(clientId)}&o=${encodeURIComponent(organizationId)}`;
  let sid: string;
  try {
    sid = await placeCall({ to: phone, from: ready.from, url: `${base}/api/twilio/voice/client-call${q}`, statusCallback: `${base}/api/twilio/voice/client-call/status${q}` });
  } catch (err) {
    const error = twilioWords(err instanceof Error ? err.message : "");
    console.warn("[clientCalls] call not placed:", err instanceof Error ? err.message : err);
    await writeClientCall(clientId, { ...call, status: "failed", error });
    return { ok: false, error };
  }
  const placed = (await patchClientCall(clientId, null, { sid })) ?? { ...call, sid };
  // The Phone page's row (OUTBOUND, no lead) — finishClientCall and the status callback fill it in.
  await db.aiPhoneCall
    .create({ data: { organizationId, direction: "OUTBOUND", fromNumber: ready.from, toNumber: phone, status: "IN_PROGRESS", callSid: sid, summary: `The AI desk called ${client.name}, a client` } })
    .catch((err) => console.warn("[clientCalls] call row not written:", err instanceof Error ? err.message : err));
  await logActivity({ organizationId, actorId: opts.by, kind: TRAIL_KINDS.CLIENT, summary: `The AI desk is calling ${client.name} — asked to: ${ask}`, clientId, meta: { callSid: sid } });
  return { ok: true, call: placed };
}

/* ── Twilio's webhooks ────────────────────────────────────────────────── */

function voicemailTwiml(client: ClientForCall, company: string, callBack: string | null): string {
  const say = `Hi ${firstName(client.name)}, this is the AI assistant for ${company}, calling with a short message from the team. Sorry we missed you.${callBack ? ` Please call us back at ${spokenPhone(callBack)}.` : " We'll try you again soon."} Thank you, and have a good day.`;
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Pause length="1"/><Say ${SAY}>${xmlEsc(say)}</Say><Hangup/></Response>`;
}

/** The call connected: a person gets the live desk; a machine, after its beep, the voicemail. */
export async function clientCallAnswered(organizationId: string, clientId: string, params: Record<string, string>, base: string): Promise<string> {
  const call = await readClientCall(clientId);
  if (!call || (call.sid && params.CallSid && call.sid !== params.CallSid)) return HANGUP;
  const client = (await db.client.findFirst({ where: { id: clientId, organizationId, deletedAt: null }, select: CLIENT_SELECT })) as ClientForCall | null;
  if (!client) return HANGUP;
  const answeredBy = (params.AnsweredBy ?? "").slice(0, 40);
  if (/^machine_end/.test(answeredBy)) {
    const [facts, from] = await Promise.all([companyFacts(organizationId).catch(() => null), deskNumberFor(organizationId).catch(() => null)]);
    await patchClientCall(clientId, params.CallSid, { status: "voicemail" });
    return voicemailTwiml(client, facts?.name || "our company", from ?? toE164(facts?.phone ?? ""));
  }
  if (/^machine/.test(answeredBy) || answeredBy === "fax") {
    await patchClientCall(clientId, params.CallSid, { status: "no-answer" });
    return HANGUP;
  }
  const ws = voiceStreamUrl();
  if (!ws || !voiceServerConfigured()) {
    await patchClientCall(clientId, params.CallSid, { status: "failed", error: "The live desk was off when they answered." });
    return HANGUP;
  }
  await patchClientCall(clientId, params.CallSid, { status: "talking" });
  const token = signCallToken({ callSid: params.CallSid ?? call.sid ?? "", organizationId, from: toE164(client.phone ?? "") ?? "", kind: "client", ref: clientId }, 30 * 60_000);
  // (after the desk's part: a transfer rings the company phone, anything else hangs up — leadCalls leadCallAfter)
  const q = `?c=${encodeURIComponent(clientId)}&o=${encodeURIComponent(organizationId)}`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <Stream url="${xmlEsc(ws)}">
      <Parameter name="token" value="${xmlEsc(token)}"/>
    </Stream>
  </Connect>
  <Redirect method="POST">${xmlEsc(`${base}/api/twilio/voice/client-call/after${q}`)}</Redirect>
</Response>`;
}

/** Twilio's last word on the call (StatusCallback, "completed"). */
export async function clientCallStatus(organizationId: string, clientId: string, params: Record<string, string>): Promise<void> {
  const status = (params.CallStatus ?? "").toLowerCase();
  const sid = params.CallSid || null;
  const cur = await readClientCall(clientId);
  if (!cur || (cur.sid && sid && cur.sid !== sid)) return;
  const seconds = Number(params.CallDuration) || 0;
  let change: Partial<ClientCall> = { seconds: Math.max(cur.seconds, seconds) };
  if (status === "no-answer" || status === "canceled") change = { ...change, status: "no-answer" };
  else if (status === "busy") change = { ...change, status: "busy" };
  else if (status === "failed") change = { ...change, status: "failed", error: cur.error ?? "The call didn't connect." };
  // Completed while still "calling": no person ever reached the desk (a machine Twilio hung up on).
  else if (status === "completed" && cur.status === "calling") change = { ...change, status: "no-answer" };
  else if (status === "completed" && cur.status === "talking") change = { ...change, status: "done" };
  const next = await patchClientCall(clientId, sid, change);
  if (!next) return;
  const missed = next.status === "no-answer" || next.status === "busy" || next.status === "voicemail" || next.status === "failed";
  if (!missed) return;
  const client = await db.client.findFirst({ where: { id: clientId, organizationId }, select: { name: true } }).catch(() => null);
  const name = client?.name ?? "the client";
  const summary = next.status === "voicemail" ? `Voicemail left for ${name}` : next.status === "busy" ? `${name}'s line was busy` : next.status === "failed" ? `The call to ${name} didn't connect` : `${name} didn't answer`;
  if (sid) await db.aiPhoneCall.updateMany({ where: { callSid: sid, organizationId }, data: { status: next.status === "failed" ? "FAILED" : "COMPLETED", endedAt: new Date(), durationSeconds: seconds, summary } }).catch(() => null);
  if (next.told) return;
  await patchClientCall(clientId, sid, { told: true });
  await logActivity({ organizationId, actorId: null, kind: "CALL", summary: `The AI desk called ${name}: ${next.status === "voicemail" ? "no answer — a voicemail was left" : next.status === "busy" ? "their line was busy" : next.status === "failed" ? "the call didn't connect" : "no answer"}`, clientId, meta: { callSid: sid } });
  await tellAsker(organizationId, next.op, { name, end: next.status as "voicemail" | "no-answer" | "busy" | "failed", result: null, callSid: sid, error: next.error });
}

/* ── What the voice server asks while the desk talks ─────────────────── */

/** The desk's own tools a call to a client keeps: a message, a hand-over to a person, the goodbye. Offering and
 *  booking times stay with callers and leads (their bookings are made on a lead). */
const CLIENT_CALL_TOOLS = new Set(["take_message", "transfer_call", "end_call"]);

export async function clientCallBrief(t: CallToken): Promise<{ ok: true; instructions: string; voice: string; maxSeconds: number; callSid: string; greeting: string; listen: ReturnType<typeof listenBrief>; transcribe: TranscribeBrief; tools: unknown[] } | { ok: false; error: string }> {
  const client = t.ref ? ((await db.client.findFirst({ where: { id: t.ref, organizationId: t.organizationId, deletedAt: null }, select: CLIENT_SELECT })) as ClientForCall | null) : null;
  if (!client) return { ok: false, error: "no such client" };
  const [facts, settings, balance, call] = await Promise.all([companyFacts(t.organizationId), readDeskSettings(t.organizationId), deskBalanceFor(t.organizationId).catch(() => null), readClientCall(client.id)]);
  if (!facts) return { ok: false, error: "no such company" };
  if (balance?.out) return { ok: false, error: "out of minutes" };
  if (call?.dnc) return { ok: false, error: "asked not to be called" };
  const first = firstName(client.name);
  // A call the desk PLACES says what it is and that the line is recorded, at once (as on its calls to leads).
  const greeting = `Hi, this is the AI assistant for ${facts.name}, calling on a recorded line. Am I speaking with ${first}?`;
  const profile = { ...(settings.profile ?? profileFromFacts(facts)), greeting };
  const nowWords = new Date().toLocaleString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: facts.timezone });
  const where = [client.address, client.city, [client.state, client.zip].filter(Boolean).join(" ")].filter((x) => x && x.trim()).join(", ");
  const extras = [
    `THIS CALL IS DIFFERENT: you are not answering the company's line. You placed this call to ${client.name}, a client of the company. It is ${nowWords} (${facts.timezone}). Their number is ${t.from}${client.email ? `, their email ${client.email}` : ""}${where ? `, their address ${where}` : ""}.`,
    askBriefLines(call?.ask ?? "", first),
    `HOW THIS CALL GOES: first make sure you are speaking with ${first}. If someone else answers, ask whether ${first} is there; if not, say the company will try again, say goodbye and call end_call. With ${first}: say why you are calling, then listen. On this call you cannot offer or book visit times — if they want a visit or a time, take it as a message and say the team will confirm. If they ask for a person, say you are putting them through and call transfer_call. If they ask not to be called, call do_not_call. Keep it short and friendly; when it is done, thank them, say goodbye and call end_call.`,
  ]
    .filter(Boolean)
    .join("\n\n");
  const maxSeconds = balance ? Math.max(60, Math.min(600, balance.remainingSeconds)) : 600;
  const tools = [...DESK_TOOLS.filter((x) => CLIENT_CALL_TOOLS.has(x.name)), DO_NOT_CALL_TOOL];
  return { ok: true, instructions: `${deskInstructions(profile, facts, "ANSWER", settings.forwarding)}\n\n${extras}`, voice: settings.voice, maxSeconds, callSid: t.callSid, greeting, listen: listenBrief(settings.listen), transcribe: transcribeBrief(profile.languages), tools };
}

/** do_not_call, the one tool a client call brings beside the desk's own. */
export async function clientCallTool(t: CallToken, name: string, args: Record<string, unknown>): Promise<{ ok: true; output: unknown; outcome?: "done" } | { ok: false; error: string }> {
  if (name !== "do_not_call" || !t.ref) return { ok: false, error: "no such tool on this call" };
  const client = (await db.client.findFirst({ where: { id: t.ref, organizationId: t.organizationId }, select: CLIENT_SELECT })) as ClientForCall | null;
  if (!client) return { ok: false, error: "no such client" };
  const phone = toE164(client.phone ?? "");
  if (phone) await noteDoNotCall(t.organizationId, phone);
  await patchClientCall(client.id, t.callSid, { dnc: true });
  const reason = typeof args.reason === "string" ? args.reason.trim().slice(0, 200) : "";
  await logActivity({ organizationId: t.organizationId, actorId: null, kind: "CALL", summary: `${client.name} asked the AI desk not to call again${reason ? `: "${reason}"` : ""}`, clientId: client.id });
  return { ok: true, output: { noted: true, say: "Apologise briefly, say the company won't call again, say goodbye, then call end_call." }, outcome: "done" };
}

/** take_message on a client call: what they said joins the client's own trail — never a lead. */
export async function clientCallMessage(t: CallToken, input: { name: string; phone: string; about: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const client = t.ref ? await db.client.findFirst({ where: { id: t.ref, organizationId: t.organizationId }, select: { id: true, name: true } }) : null;
  if (!client) return { ok: false, error: "no such client" };
  const about = input.about.trim().slice(0, 2000);
  if (!about) return { ok: false, error: "What is the message?" };
  const phone = toE164(input.phone) ?? input.phone.trim().slice(0, 30);
  await db.aiPhoneCall.updateMany({ where: { callSid: t.callSid, organizationId: t.organizationId }, data: { summary: `Message from ${client.name}: ${about.slice(0, 100)}` } });
  await logActivity({ organizationId: t.organizationId, actorId: null, kind: "CALL", summary: `The AI desk took a message from ${client.name}${phone && phone !== t.from ? ` (call back on ${phone})` : ""}: ${about.slice(0, 160)}`, clientId: client.id });
  return { ok: true };
}

/** The call is over: the desk's usual bookkeeping, then the client's own trail — and the person who asked. */
export async function finishClientCall(
  t: CallToken,
  input: { outcome: CallOutcome["outcome"]; transcript: Array<{ role: string; text: string }>; seconds: number; booked: { appointmentId: string } | null; messageTaken: boolean; error?: string | null; heard?: unknown },
): Promise<void> {
  // The transcript and summary go on the call's own row — a call to a client never makes a lead.
  await finishCall({ callSid: t.callSid, organizationId: t.organizationId }, input, { newLead: false });
  const clientId = t.ref ?? "";
  if (!clientId) return;
  const spoke = input.transcript.some((l) => l.role === "caller");
  const result: ClientCall["result"] = input.messageTaken ? "message" : input.outcome === "transfer" ? "transfer" : spoke ? "talked" : null;
  const ended = await patchClientCall(clientId, t.callSid, { status: input.outcome === "failed" && !spoke ? "failed" : "done", result, seconds: Math.max(0, Math.round(input.seconds)), error: input.error ? input.error.slice(0, 300) : null });
  const client = await db.client.findFirst({ where: { id: clientId, organizationId: t.organizationId }, select: { name: true } }).catch(() => null);
  const name = client?.name ?? "the client";
  if (spoke) {
    const what = result === "message" ? "wrote down what they said" : result === "transfer" ? "put them through to the office" : "talked with them";
    await logActivity({ organizationId: t.organizationId, actorId: null, kind: "CALL", summary: `The AI desk reached ${name} and ${what}`, clientId, meta: { callSid: t.callSid, seconds: Math.round(input.seconds) } });
  }
  if (ended?.op && !ended.told) {
    await patchClientCall(clientId, t.callSid, { told: true });
    await tellAsker(t.organizationId, ended.op, { name, end: ended.status === "failed" ? "failed" : "done", result, callSid: t.callSid, error: ended.error, on: { clientId } });
  }
}
