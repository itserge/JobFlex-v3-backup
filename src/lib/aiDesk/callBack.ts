// THE DESK CALLS BACK — server only (owner, 2026-11-23: "check why ai desk didn't call back as promised to client in
// 5 min"; his choice: "Desk calls back itself"; then: "show in the ai desk scheduled calls and when").
//
//   scheduleCallBack   the desk's call_back tool (/api/desk/tool): the caller asked to be called back at a time. The
//                      promise is written on their lead (a new one, like a message, when the call has none), the team
//                      gets the lead as any new lead, and the desk is told the time to say
//   keepUnwrittenPromise  the desk agreed on the call ("Sure, I can call you back in five minutes") and the caller
//                      hung up before call_back was called: at the call's end the promise is written from the caller's
//                      own words, as the tool would have (lib/aiDesk/liveCall finishCall)
//   sweepCallBacks     the cron, every minute: the call backs that are due — placed with the desk's own call to a lead
//                      (lib/aiDesk/leadCalls callLead, why "callback"). Not placed when a person on the team reached
//                      them first, when the lead is closed, or while they are on the line with the desk. When the
//                      desk cannot place it (no minutes, paused, turned off, Twilio's no) the team is told to call:
//                      the lead's trail, the office text, the owner's email
//   callerRangFirst    they called in before the call back and talked: the promise is off (lib/aiDesk/liveCall)
//   cancelCallBack     a person on the team called it off (the AI desk's list, the lead page)
//   scheduledCalls     the AI desk's "Scheduled calls" list: who, the number, when, about — and the last few that ended
//
// Pure rules and words: lib/aiDesk/callBackShared. The rows: lib/aiDesk/callBackStore.
import "server-only";
import { db } from "@/lib/db";
import { isUsCanadaNumber, toE164 } from "@/lib/phone";
import { logActivity } from "@/lib/activityLog";
import { afterResponse } from "@/lib/server-events";
import { appBaseUrl } from "@/lib/appUrl";
import { textOffice } from "@/lib/sms/send";
import { sendToMembersByPref } from "@/lib/notificationPrefs";
import { buildCallBackMissed, callBackMissedLine } from "@/lib/email/build/deskCallBack";
import { leadForToken } from "@/lib/smartbook/phone";
import { companyFacts } from "./facts";
import { readDeskSettings } from "./numbers";
import { prettyPhone } from "./shared";
import { callLead, deskCanCallBack, deskMayNotDial, leadCallsCapped } from "./leadCalls";
import { takeMessage } from "./liveCall";
import type { CallToken } from "./voiceToken";
import { askedCallBackIn, callBackDue, callBackKey, callBackScheduled, callBackTimeWords, callBackWhen, CALL_BACK_NEEDS_NAME, parseCallBack, sayableName, type CallBack, type ScheduledCall } from "./callBackShared";
import { patchCallBack, readCallBack, waitingCallBackFor, waitingCallBacks, writeCallBack } from "./callBackStore";

const CLOSED = new Set(["WON", "LOST", "ARCHIVED"]);
const str = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

type ToolAnswer = { ok: true; output: unknown; outcome?: "done" } | { ok: false; error: string };
/** Words for the desk to act on — its next question, not a failure of the call (as check_time answers). */
const back = (error: string): ToolAnswer => ({ ok: true, output: { error } });

/** The desk's call_back tool. */
export async function scheduleCallBack(t: CallToken, args: Record<string, unknown>, now = new Date()): Promise<ToolAnswer> {
  const [facts, can] = await Promise.all([companyFacts(t.organizationId).catch(() => null), deskCanCallBack(t.organizationId).catch(() => ({ ok: false as const, why: "" }))]);
  if (!facts) return { ok: false, error: "no such company" };
  if (!can.ok) return back("You cannot place a call back yourself right now. Do not promise a time: take the message with take_message and say the team will call them back as soon as they can.");
  const tz = facts.timezone || "America/New_York";
  const about = text(args.about, 2000);
  if (!about) return back("What is the call back about? Ask in a few words, then call call_back again.");
  const name = str(args.name, 80);
  const own = toE164(t.from);
  const given = toE164(str(args.phone, 40));
  const phone = given ?? own;
  if (!phone || !isUsCanadaNumber(phone)) return back("There is no US or Canadian number to call them back on. Ask for the number to call, read it back, then call call_back again — or take a message with take_message.");
  const when = callBackWhen({ minutes: args.minutes, day: args.day, time: args.time, part: args.part, asked: args.asked }, now, tz);
  if (!when.ok) return back(when.error);
  const no = await deskMayNotDial(t.organizationId, phone);
  if (no) return back("This number asked not to be called by the company, so you cannot call it back. Say the team has their message, and take it with take_message.");

  // The lead the promise is kept on: the one this call is already about, else a new one — as a message makes.
  let leadId = t.kind === "lead" ? (t.ref ?? null) : await leadForToken(t).catch(() => null);
  if (!leadId) leadId = (await db.aiPhoneCall.findUnique({ where: { callSid: t.callSid }, select: { leadId: true } }).catch(() => null))?.leadId ?? null;
  // They rang in before a call back the desk still owes them and ask for another time: the same lead, and the new
  // promise takes the old one's place — never a second lead and two calls.
  if (!leadId) leadId = ((await waitingCallBackFor(t.organizationId, phone).catch(() => null)) ?? (own && own !== phone ? await waitingCallBackFor(t.organizationId, own).catch(() => null) : null))?.leadId ?? null;
  const whenWords = callBackTimeWords(when.at, now, tz);
  // A caller nobody knows yet, and no name: the desk asks for it — once a call (the first practice call scheduled the
  // call back for "Caller"). A caller who will not say is scheduled as they are.
  const nameKey = `deskcbname:${t.callSid}`;
  if (!leadId && !sayableName(name)) {
    const asked = await db.syncState.findUnique({ where: { key: nameKey }, select: { key: true } }).catch(() => null);
    if (!asked) {
      await db.syncState.upsert({ where: { key: nameKey }, create: { key: nameKey, cursor: now.toISOString() }, update: { cursor: now.toISOString() } }).catch(() => null);
      return back(CALL_BACK_NEEDS_NAME);
    }
  }
  if (leadId && (await leadCallsCapped(leadId, now))) return back("You have already called this person three times today, which is the most you may. Take a message with take_message so someone on the team calls them.");
  let fresh = false;
  if (!leadId) {
    const made = await takeMessage(t.organizationId, t.callSid, { name, phone, about }, { callBack: whenWords });
    if (!made.ok) return back("The call back could not be saved. Take a message with take_message instead, and say the team will call them.");
    leadId = made.leadId;
    // A caller with an open lead: the promise is kept on it (lib/aiDesk/onFile) — nothing new to announce.
    fresh = !made.known;
  } else {
    await db.aiPhoneCall.updateMany({ where: { callSid: t.callSid, organizationId: t.organizationId }, data: { leadId, summary: `Call back ${whenWords}: ${about.slice(0, 100)}` } }).catch(() => null);
  }
  const lead = await db.lead.findFirst({ where: { id: leadId, organizationId: t.organizationId }, select: { name: true } }).catch(() => null);
  const who = name || lead?.name || "Caller";
  const asked = str(args.asked, 120);
  await writeCallBack({ organizationId: t.organizationId, leadId, phone, name: who, about, asked, dueAt: when.at.toISOString(), madeAt: now.toISOString(), fromCallSid: t.callSid || null, status: "waiting", note: null, callSid: null, endedAt: null });
  await db.syncState.deleteMany({ where: { key: nameKey } }).catch(() => null);
  await logActivity({ organizationId: t.organizationId, actorId: null, kind: "CALL", summary: `The AI desk will call ${who} back ${whenWords}${asked ? ` (they asked: "${asked}")` : ""}: ${about.slice(0, 140)}`, leadId, meta: { callSid: t.callSid, callback: true, dueAt: when.at.toISOString() } });
  // A new lead reaches the team as any new lead does — the promise is in its description.
  if (fresh) {
    const id = leadId;
    afterResponse(async () => {
      await import("@/lib/notify").then((m) => m.notifyLeadCreated(id)).catch(() => undefined);
    });
  }
  return { ok: true, outcome: "done", output: callBackScheduled(when.at, now, tz, given && given !== own ? prettyPhone(given) : null) };
}

/**
 * The desk said yes to a call back and the call ended before call_back was called (the practice call of 2026-11-23:
 * "Sure, I can call you back in five minutes. What's your name?" — a caller who is driving may be gone by then). When
 * the caller named how long — "in five minutes" — the promise is written now, as the tool would have written it, on
 * the number they called from, counted from the end of the call. True when it was; false leaves the call to the plain
 * net (a lead that tells the team to call).
 */
export async function keepUnwrittenPromise(input: { organizationId: string; callSid: string; from: string; transcript: ReadonlyArray<{ role: string; text: string }> }, now = new Date()): Promise<boolean> {
  const asked = askedCallBackIn(input.transcript);
  if (!asked) return false;
  const theirs = input.transcript.filter((l) => l.role !== "desk" && l.text.trim()).map((l) => l.text.trim()).join(" ").slice(0, 600);
  // The name was never taken: the tool's one question about it is not asked of a caller who has gone.
  const nameKey = `deskcbname:${input.callSid}`;
  await db.syncState.upsert({ where: { key: nameKey }, create: { key: nameKey, cursor: now.toISOString() }, update: { cursor: now.toISOString() } }).catch(() => null);
  const r = await scheduleCallBack(
    { callSid: input.callSid, organizationId: input.organizationId, from: input.from, exp: 0 },
    { minutes: asked.minutes, name: "", about: `They asked for a call back and the call ended before the desk took their details. What they said: "${theirs}"`, asked: asked.words },
    now,
  );
  await db.syncState.deleteMany({ where: { key: nameKey } }).catch(() => null);
  return r.ok && !!r.output && typeof r.output === "object" && (r.output as { scheduled?: boolean }).scheduled === true;
}

/* ── The sweep ────────────────────────────────────────────────────────── */

/** The promise is off, with the reason on the lead's trail. */
async function callOff(cb: CallBack, note: string, trail: string | null): Promise<boolean> {
  const done = await patchCallBack(cb.organizationId, cb.leadId, { madeAt: cb.madeAt, from: ["waiting"] }, { status: "cancelled", note, endedAt: new Date().toISOString() });
  if (done && trail) await logActivity({ organizationId: cb.organizationId, actorId: null, kind: "CALL", summary: trail, leadId: cb.leadId, meta: { callback: true } });
  return !!done;
}

/** The desk could not keep the promise: the team is told to call — the trail, the office text, the owner's email. */
async function missed(cb: CallBack, reason: string, now: Date): Promise<void> {
  const done = await patchCallBack(cb.organizationId, cb.leadId, { madeAt: cb.madeAt, from: ["waiting", "calling"] }, { status: "missed", note: reason.replace(/\.$/, ""), endedAt: now.toISOString() });
  if (!done) return;
  const facts = await companyFacts(cb.organizationId).catch(() => null);
  const tz = facts?.timezone || "America/New_York";
  const input = {
    caller: sayableName(cb.name) ? cb.name.trim() : prettyPhone(cb.phone),
    phone: prettyPhone(cb.phone),
    when: callBackTimeWords(new Date(cb.dueAt), now, tz),
    about: cb.about,
    reason,
    href: `${(await appBaseUrl()).replace(/\/$/, "")}/dashboard/leads/${cb.leadId}`,
  };
  await logActivity({ organizationId: cb.organizationId, actorId: null, kind: "CALL", summary: `The AI desk could not call ${input.caller} back ${input.when}: ${reason} Please call them — ${input.phone}.`, leadId: cb.leadId, meta: { callback: true, missed: true } });
  await textOffice(cb.organizationId, "lead-assigned", callBackMissedLine(input), { roles: ["OWNER"], now }).catch(() => null);
  await sendToMembersByPref(cb.organizationId, "lead-assigned", buildCallBackMissed(input), { roles: ["OWNER"] }).catch(() => null);
}

/** One due call back: placed, called off, held a minute, or missed. */
async function keep(cb: CallBack, late: boolean, now: Date): Promise<"placed" | "cancelled" | "held" | "missed"> {
  const lead = await db.lead.findFirst({ where: { id: cb.leadId, organizationId: cb.organizationId }, select: { id: true, name: true, status: true, contactedAt: true } }).catch(() => null);
  if (!lead) return (await callOff(cb, "the lead was removed", null)) ? "cancelled" : "held";
  if (CLOSED.has(lead.status)) return (await callOff(cb, "the lead was closed", `The AI desk did not call ${lead.name} back: the lead was closed first`)) ? "cancelled" : "held";
  // A person on the team reached them after the promise was made: the call back is theirs now.
  if (lead.contactedAt && lead.contactedAt.getTime() > Date.parse(cb.madeAt)) return (await callOff(cb, "someone on the team reached them first", `The AI desk did not call ${lead.name} back: someone on the team reached them first`)) ? "cancelled" : "held";
  // On the line with the desk this minute (the call the promise was made on, or one they placed since): wait.
  const live = await db.aiPhoneCall
    .findFirst({ where: { organizationId: cb.organizationId, status: "IN_PROGRESS", startedAt: { gte: new Date(now.getTime() - 12 * 60_000) }, OR: [{ fromNumber: cb.phone }, { toNumber: cb.phone }] }, select: { id: true } })
    .catch(() => null);
  if (live && !late) return "held";
  if (late) {
    await missed(cb, "it could not be placed in time.", now);
    return "missed";
  }
  const settings = await readDeskSettings(cb.organizationId);
  if (!settings.callBacks.on) {
    await missed(cb, "call backs by the desk were turned off.", now);
    return "missed";
  }
  // Marked before the call is placed: the answer can reach the app before Twilio's reply to the REST call does.
  const marked = await patchCallBack(cb.organizationId, cb.leadId, { madeAt: cb.madeAt, from: ["waiting"] }, { status: "calling" });
  if (!marked) return "held";
  const r = await callLead(cb.organizationId, cb.leadId, { by: null, auto: false, now, why: "callback", to: cb.phone });
  if (!r.ok) {
    await missed(cb, r.error, now);
    return "missed";
  }
  await patchCallBack(cb.organizationId, cb.leadId, { madeAt: cb.madeAt, from: ["calling"] }, { callSid: r.call.sid });
  return "placed";
}

/** Every call back that is due, kept. Runs on the minute (/api/cron/desk-call-backs). */
export async function sweepCallBacks(now = new Date(), budgetMs = 40_000): Promise<{ waiting: number; placed: number; cancelled: number; held: number; missed: number }> {
  const out = { waiting: 0, placed: 0, cancelled: 0, held: 0, missed: 0 };
  const until = Date.now() + budgetMs;
  const rows = await waitingCallBacks();
  out.waiting = rows.length;
  for (const cb of rows) {
    if (Date.now() > until) break;
    const due = callBackDue(cb, now);
    if (due === "not-yet") continue;
    try {
      out[await keep(cb, due === "too-late", now)]++;
    } catch (err) {
      console.warn("[desk-call-backs] not kept:", cb.leadId, err instanceof Error ? err.message : err);
      out.held++;
    }
  }
  return out;
}

/* ── Called off ───────────────────────────────────────────────────────── */

/** They rang the desk before their call back and talked: the promise is off — unless that call made a new one. */
export async function callerRangFirst(cb: CallBack, callSid: string): Promise<void> {
  if (cb.fromCallSid === callSid) return;
  await callOff(cb, "they called in first", `The AI desk's call back to ${sayableName(cb.name) ? cb.name.trim() : "the caller"} is off: they called in before it`);
}

/** A person on the team called it off. */
export async function cancelCallBack(organizationId: string, leadId: string, actorId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const cb = await readCallBack(organizationId, leadId);
  if (!cb || cb.status !== "waiting") return { ok: false, error: "That call back is no longer waiting." };
  const done = await patchCallBack(organizationId, leadId, { madeAt: cb.madeAt, from: ["waiting"] }, { status: "cancelled", note: "called off by the team", endedAt: new Date().toISOString() });
  if (!done) return { ok: false, error: "That call back is no longer waiting." };
  await logActivity({ organizationId, actorId, kind: "CALL", summary: `The AI desk's call back to ${sayableName(cb.name) ? cb.name.trim() : prettyPhone(cb.phone)} was called off`, leadId, meta: { callback: true } });
  return { ok: true };
}

/* ── The AI desk's list ───────────────────────────────────────────────── */

/** The call backs still to come, soonest first, then the last few that ended (two days back) — for the AI desk page. */
export async function scheduledCalls(organizationId: string, now = new Date()): Promise<ScheduledCall[]> {
  const [rows, facts] = await Promise.all([
    db.syncState.findMany({ where: { key: { startsWith: callBackKey(organizationId, "") } }, select: { cursor: true }, orderBy: { updatedAt: "desc" }, take: 60 }).catch(() => []),
    companyFacts(organizationId).catch(() => null),
  ]);
  const tz = facts?.timezone || "America/New_York";
  const all = rows.map((r) => parseCallBack(r.cursor)).filter((c): c is CallBack => !!c);
  const open = all.filter((c) => c.status === "waiting" || c.status === "calling").sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
  const ended = all
    .filter((c) => c.status !== "waiting" && c.status !== "calling" && now.getTime() - Date.parse(c.endedAt ?? c.dueAt) < 48 * 3600_000)
    .sort((a, b) => Date.parse(b.dueAt) - Date.parse(a.dueAt))
    .slice(0, 8);
  return [...open, ...ended].map((c) => ({
    leadId: c.leadId,
    name: sayableName(c.name) ? c.name.trim() : "Caller",
    phone: prettyPhone(c.phone),
    when: callBackTimeWords(new Date(c.dueAt), now, tz),
    dueAt: c.dueAt,
    about: c.about.split("\n")[0].slice(0, 160),
    status: c.status,
    note: c.note,
  }));
}
