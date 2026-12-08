// A LIVE CALL, served to the voice server — server only (the /api/desk routes call this).
//
//   callBrief   what the desk needs for this call: its instructions (the profile +
//               today's date and time, the caller's number, a client the shop knows by
//               it), its voice, the time cap
//   openTimes   the next open visits from the online-booking calendar, in words
//   checkTime   the very day and hour a caller asks for ("can you do Thursday at 2?") — open or not, and the nearest
//               open times when it is not (2026-11-21, lib/aiDesk/askedTime)
//   bookVisit   one of them, booked the way the booking page books (lib/bookingBook)
//   takeMessage a lead with the caller's words, and the office told (the new-lead text and email, 2026-11-23 — until
//               then the lead only appeared in the list); "Texts: yes" in them is the caller's yes to SmartBook's
//               texts (2026-10-31)
//   A call back the desk places itself (2026-11-23, lib/aiDesk/callBack): the brief brings call_back when the company
//               can dial, and says what to do when it cannot; a caller who rings in before their call back is told so
//   A caller SmartBook is scheduling (lib/smartbook/phone): the brief says so and brings tools that act on their lead
//   finishCall  the transcript and outcome on the Phone page; the summary as before — and what the call's result card
//               is worked out from (2026-11-25, lib/aiDesk/callResult): what it asked the calendar, a promise nobody
//               wrote down, the desk's own call back. A caller who asked about a visit and has none is on a lead, with
//               the team told to set a time
import { db } from "@/lib/db";
import { toE164 } from "@/lib/phone";
import { clientByPhone, createBooking, deskAvailabilityFor, openLeadByPhone, settingsOf } from "@/lib/bookingBook";
import { calledAgain, deskPromise, messageOnLead, messageToInbox } from "./onFile";
import { askedForVisit, callResult, wantedNote, type CallAsks } from "./callResult";
import { callQuality, cleanHeard, type CallQuality, type HeardStats } from "./callQuality";
import { takeCallAsks } from "./callAsks";
import { slotLabel, type BookingService } from "@/lib/booking";
import { attachTranscript } from "@/lib/aiPhoneCalls";
import { logActivity } from "@/lib/activityLog";
import { afterResponse } from "@/lib/server-events";
import { appBaseUrl } from "@/lib/appUrl";
import { shopToday } from "@/lib/deskHours";
import { recordTextConsent } from "@/lib/sms/consent";
import { sendText } from "@/lib/sms/send";
import { textingFrom } from "@/lib/sms/houseLine";
import { orgMayText } from "@/lib/paidCaps";
import { toolsTextingClosed } from "@/lib/toolPlans/allowances";
import { addDays, askedDay, askedMinutes, askedPart, askedWords, pickAsked, type DayPart } from "./askedTime";
import { detailsFromNotes, emailFromNotes, textsAnswer, withoutTextsLine } from "./intakeNotes";
import { DESK_TOOLS } from "./testCall";
import { bookedText, CONFIRM_BY_TEXT, NO_WRITTEN_CONFIRMATION } from "./confirm";
import { companyFacts } from "./facts";
import { readDeskSettings } from "./numbers";
import { listenBrief, transcribeBrief, type TranscribeBrief } from "./shared";
import { deskInstructions, profileFromFacts, withFinancingAnswer } from "./profile";
import { deskFinancingAnswer } from "@/lib/financing/desk";
import { noteDeskUse } from "./usage";
import { callBackWaitingLine, CALL_BACK_TOOL, CAN_CALL_BACK, CANNOT_CALL_BACK, promisedCallBack } from "./callBackShared";
import { readCallBack, waitingCallBackFor } from "./callBackStore";
import { deskBalanceFor, settleDeskUse } from "./minutes";

const ORG_SELECT = { id: true, name: true, slug: true, timezone: true, logoUrl: true, phone: true, billingEmail: true, gmailSettingsJson: true, gmailTokensJson: true, tradeTypesJson: true, bookingSettingsJson: true } as const;

/** How a call went, kept beside the call (SyncState `callout:<callSid>` — no schema change). */
export type CallOutcome = {
  outcome: "done" | "transfer" | "voicemail" | "failed";
  appointmentId: string | null;
  seconds: number;
  messageTaken: boolean;
  at: string;
  /** Why the desk could not take the call — OpenAI's error, or the session never opening (voice/call.mjs). */
  error?: string | null;
  /** The API refused the session as sent and the call ran on the settings from before — its words (voice/call.mjs fellBack). */
  fellBack?: string | null;
  // What the call's result card is worked out from (2026-11-25, lib/aiDesk/callResult) — absent on older calls.
  /** What the call asked the calendar: the caller wanted a visit (lib/aiDesk/callAsks). */
  asks?: CallAsks | null;
  /** The desk told them someone would call, wrote nothing down and could not keep it itself: the team was told. */
  promised?: boolean;
  /** A call back of the desk's own was set on this call — when it is due (ISO). */
  callBackAt?: string | null;
  /** Somebody spoke on the other end. */
  spoke?: boolean;
  /** The voice server's counts for the call — how often the caller cut in, and the rest (2026-11-26). */
  heard?: HeardStats | null;
  /** The call's quality check, worked out as it ended (2026-11-26, lib/aiDesk/callQuality). */
  quality?: CallQuality | null;
};

const outcomeKey = (callSid: string) => `callout:${callSid}`;

export async function readCallOutcome(callSid: string): Promise<CallOutcome | null> {
  const row = await db.syncState.findUnique({ where: { key: outcomeKey(callSid) }, select: { cursor: true } }).catch(() => null);
  if (!row) return null;
  try {
    return JSON.parse(row.cursor) as CallOutcome;
  } catch {
    return null;
  }
}

/** A client the shop knows by this number, for the desk to greet by name. */
async function knownCaller(organizationId: string, from: string): Promise<{ name: string; lastVisit: string | null } | null> {
  const e164 = toE164(from);
  if (!e164) return null;
  const tail = e164.slice(-7);
  const candidates = await db.client.findMany({ where: { organizationId, deletedAt: null, phone: { contains: tail } }, select: { id: true, name: true, phone: true }, take: 10 });
  const match = candidates.find((c) => toE164(c.phone ?? "") === e164);
  if (!match) return null;
  const last = await db.appointment.findFirst({ where: { organizationId, clientId: match.id }, orderBy: { startsAt: "desc" }, select: { title: true, startsAt: true } });
  return { name: match.name, lastVisit: last ? `${last.title} (${last.startsAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })})` : null };
}

/** What the voice server is sent for a call. `greeting`: the hello, said word for word as the call opens; `listen`:
 *  how long an unfinished thought is waited for (both read by voice/call.mjs since its build 2 — an older server says
 *  the GREETING section of the instructions and listens by its own settings). `transcribe`: the languages the call's
 *  note-taker is told to expect (shared transcribeBrief; read since build 3 — an older server lets it guess). */
export type CallBrief = { ok: true; instructions: string; voice: string; maxSeconds: number; callSid: string; greeting: string; listen: ReturnType<typeof listenBrief>; transcribe: TranscribeBrief; tools?: unknown[] };

export async function callBrief(t: { callSid: string; organizationId: string; from: string }): Promise<CallBrief | { ok: false; error: string }> {
  const [facts, settings, caller, balance, smart] = await Promise.all([
    companyFacts(t.organizationId),
    readDeskSettings(t.organizationId),
    knownCaller(t.organizationId, t.from).catch(() => null),
    deskBalanceFor(t.organizationId).catch(() => null),
    // SmartBook (2026-10-31): a lead it is scheduling — their times, their request — and the tools that act on that lead.
    import("@/lib/smartbook/phone").then((m) => m.deskCallExtras(t.organizationId, t.from)).catch(() => null),
  ]);
  // A call back of the desk's own (2026-11-23): may it promise one on this call, and does it owe this caller one.
  const [canBack, owed] = await Promise.all([
    import("./leadCalls").then((m) => m.deskCanCallBack(t.organizationId)).then((r) => r.ok).catch(() => false),
    waitingCallBackFor(t.organizationId, toE164(t.from) ?? "").catch(() => null),
  ]);
  if (!facts) return { ok: false, error: "no such company" };
  // Out of minutes: the webhook already routed the call elsewhere; this is the second lock.
  if (balance?.out) return { ok: false, error: "out of minutes" };
  // An approved Wisetack company says yes to financing (lib/financing/desk).
  const profile = withFinancingAnswer(settings.profile ?? profileFromFacts(facts), await deskFinancingAnswer(t.organizationId).catch(() => null));
  const nowWords = new Date().toLocaleString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: facts.timezone });
  const extras = [
    `THIS CALL: it is ${nowWords} (${facts.timezone}). The caller's number is ${t.from}${caller ? `, which belongs to ${caller.name}, a client the company knows${caller.lastVisit ? ` (last visit: ${caller.lastVisit})` : ""} — greet them by name once they confirm it is them` : " — not a client the company knows yet"}.`,
    "Offer only times that open_times or check_time returns, and book only with book_visit. When the caller gives no other number, their phone is the number they are calling from.",
    // SmartBook follows a message up with times — by text only with the caller's yes (owner, 2026-10-31, decision 2).
    // …and the caller is told what happens next, so no message ends in "someone will call" when a text is on its way.
    !smart && (await textsAfterMessage(t.organizationId))
      ? "TEXTS: before take_message, ask whether the company may text them at that number about times for a visit, and add a line \"Texts: yes\" or \"Texts: no\" to the message. If they said yes, tell them a text with a few open times is on its way and they can pick one by replying; if no, that the office will call them. When no open time suits them, put the day and time they would like in the message (\"Prefers: Saturday morning\") — the team answers it."
      : "",
    // A visit booked on the call (2026-11-21): the confirmation by text, with the caller's yes — and never a promise
    // of a text or an email the company cannot send.
    !smart ? ((await canTextCallers(t.organizationId)) ? CONFIRM_BY_TEXT : NO_WRITTEN_CONFIRMATION) : "",
    canBack ? CAN_CALL_BACK : CANNOT_CALL_BACK,
    owed ? callBackWaitingLine(owed, new Date(), facts.timezone) : "",
    smart?.lines ?? "",
  ].filter(Boolean).join("\n");
  // A call is capped at ten minutes, or at what is left on the balance (a minute at least, so the desk can say so).
  const maxSeconds = balance ? Math.max(60, Math.min(600, balance.remainingSeconds)) : 600;
  return { ok: true, instructions: `${deskInstructions(profile, facts, settings.mode, settings.forwarding)}\n\n${extras}`, voice: settings.voice, maxSeconds, callSid: t.callSid, greeting: profile.greeting, listen: listenBrief(settings.listen), transcribe: transcribeBrief(profile.languages), tools: [...(smart ? smart.tools : deskCallTools()), ...(canBack ? [CALL_BACK_TOOL] : [])] };
}

/** SmartBook would text a caller who left a message (it is on, answers desk messages, and texts). */
async function textsAfterMessage(organizationId: string): Promise<boolean> {
  try {
    const [{ readSmartBookSettings }, org] = await Promise.all([import("@/lib/smartbook/engine"), db.organization.findUnique({ where: { id: organizationId }, select: { smsFromNumber: true } })]);
    const s = await readSmartBookSettings(organizationId);
    return s.on && s.sources.desk && s.text && !!(await textingFrom(organizationId, org?.smsFromNumber));
  } catch {
    return false;
  }
}

/**
 * The desk's tools, sent with every call's brief (2026-11-21). The voice server keeps its own copy for a brief that
 * brings none, but a tool the app learns after the server was last deployed — check_time — would never reach a call
 * that way; a tool the server does not run itself comes back to /api/desk/tool (voice/README "A brief's own tools").
 */
export function deskCallTools(): unknown[] {
  return DESK_TOOLS.map((t) => ({ ...t }));
}

/** The company's own number may text a caller: it has a registered number, the plan carries texts, and texting clients is on it. */
export async function canTextCallers(organizationId: string): Promise<boolean> {
  try {
    const org = await db.organization.findUnique({ where: { id: organizationId }, select: { smsFromNumber: true } });
    if (!(await textingFrom(organizationId, org?.smsFromNumber))) return false;
    return (await orgMayText(organizationId)) && !(await toolsTextingClosed(organizationId));
  } catch {
    return false;
  }
}

/** First names of the people the desk's times belong to (reserved hours): "You'll be meeting with Jack." */
async function firstNames(organizationId: string, userIds: ReadonlyArray<string | null | undefined>): Promise<Map<string, string>> {
  const ids = Array.from(new Set(userIds.filter((u): u is string => !!u)));
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const [users, workers] = await Promise.all([
    db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }).catch(() => []),
    db.workerProfile.findMany({ where: { organizationId, userId: { in: ids } }, select: { userId: true, displayName: true } }).catch(() => []),
  ]);
  const first = (name: string | null | undefined) => (name ?? "").trim().split(/\s+/)[0] ?? "";
  for (const u of users) if (first(u.name)) out.set(u.id, first(u.name));
  for (const w of workers) if (!out.has(w.userId) && first(w.displayName)) out.set(w.userId, first(w.displayName));
  return out;
}

type OrgRow = { id: string; name: string | null; slug: string; timezone: string; logoUrl: string | null; phone: string | null; billingEmail: string | null; gmailSettingsJson: string | null; gmailTokensJson: string | null; tradeTypesJson: string | null; bookingSettingsJson: string | null };

/** The booked service that fits the caller's words — an estimate unless they said repair, leak, no heat…; "other" for anything else. */
function serviceFor(services: BookingService[], words: string | null): BookingService | null {
  const w = (words ?? "").toLowerCase();
  const by = (pred: (s: BookingService) => boolean) => services.find(pred) ?? null;
  if (/leak|no (heat|cool|hot water|water)|broke|not working|repair|emergency|urgent|today/.test(w)) return by((s) => s.kind === "emergency" && !!s.urgent) ?? by((s) => s.kind === "diagnostic") ?? by((s) => s.kind === "estimate") ?? services[0] ?? null;
  if (/tune|maintenance|service/.test(w)) return by((s) => s.kind === "tune-up") ?? by((s) => s.kind === "estimate") ?? services[0] ?? null;
  return by((s) => s.kind === "estimate") ?? by((s) => s.kind === "consult") ?? by((s) => s.kind === "diagnostic") ?? services[0] ?? null;
}

/** `with`: whose time it is — the person coming, when the company reserved hours by person. */
export type OpenTime = { id: string; label: string; startsAt: string; with?: string };

/** `none`: why there was nothing to offer, for the call's result card (lib/aiDesk/callResult) — the voice server reads only `error`. */
export async function openTimes(organizationId: string, serviceWords: string | null, days = 7, now = new Date()): Promise<{ ok: true; times: OpenTime[]; note: string; serviceKey: string } | { ok: false; error: string; none?: CallAsks["none"] }> {
  const org = (await db.organization.findUnique({ where: { id: organizationId }, select: ORG_SELECT })) as OrgRow | null;
  if (!org) return { ok: false, error: "no such company" };
  const settings = settingsOf(org);
  if (!settings.enabled) return { ok: false, error: "The company does not book visits by phone right now — offer to take a message instead.", none: "booking-off" };
  const service = serviceFor(settings.services, serviceWords);
  if (!service) return { ok: false, error: "No visit types are set up — offer to take a message.", none: "booking-off" };
  // Open hours, or — when the company chose them — only the hours someone reserved for the desk.
  const { mode, days: daysOut } = await deskAvailabilityFor(org, service, now);
  const tz = org.timezone || "America/New_York";
  const times: OpenTime[] = [];
  const picked = [];
  for (const d of daysOut.slice(0, Math.max(1, Math.min(days, 14)))) {
    // Two a day — enough to offer without reading a list.
    for (const s of d.slots.slice(0, 2)) picked.push(s);
    if (picked.length >= 6) break;
  }
  const names = await firstNames(organizationId, picked.map((s) => s.userId));
  for (const s of picked) times.push(openTime(service.key, s, tz, settings.arrivalWindow, names));
  if (!times.length) return { ok: false, error: mode === "reserved" ? "No reserved hours are open in that time — offer to take a message so the office can find a time." : "Nothing is open in that time — offer to take a message so the office can find a time.", none: "nothing-open" };
  return { ok: true, times, note: `${service.label} — ${service.priceText}${settings.arrivalWindow ? `, a ${settings.arrivalWindow / 60}-hour arrival window` : ""}.`, serviceKey: service.key };
}

const openTime = (serviceKey: string, s: { startsAt: Date; endsAt: Date; userId: string | null }, tz: string, arrivalWindow: number, names: Map<string, string>): OpenTime => {
  const who = s.userId ? names.get(s.userId) : undefined;
  return { id: `${serviceKey}|${s.startsAt.toISOString()}`, label: slotLabel(s, tz, arrivalWindow), startsAt: s.startsAt.toISOString(), ...(who ? { with: who } : {}) };
};

export type CheckedTime =
  | { ok: true; asked: string; open: boolean; time: OpenTime | null; nearest: OpenTime[]; note: string; say: string; serviceKey: string }
  | { ok: false; error: string; none?: CallAsks["none"]; asked?: string };

/**
 * "Can you do Thursday at 2?" — the day and hour the caller named, against the same calendar open_times reads. Open:
 * the time itself, with the id book_visit takes. Not open: that day's nearest open times, or the nearest days' when
 * the day is full. The day comes as the caller said it ("thursday", "tomorrow", "november 26") — worked out here on the
 * shop's calendar, not by the voice model.
 */
export async function checkTime(organizationId: string, input: { service: string | null; day: string | null; time: string | null; part: string | null }, now = new Date()): Promise<CheckedTime> {
  const org = (await db.organization.findUnique({ where: { id: organizationId }, select: ORG_SELECT })) as OrgRow | null;
  if (!org) return { ok: false, error: "no such company" };
  const settings = settingsOf(org);
  if (!settings.enabled) return { ok: false, error: "The company does not book visits by phone right now — offer to take a message instead.", none: "booking-off" };
  const service = serviceFor(settings.services, input.service);
  if (!service) return { ok: false, error: "No visit types are set up — offer to take a message.", none: "booking-off" };
  const tz = org.timezone || "America/New_York";
  const today = shopToday(now, tz);
  const words = `${input.day ?? ""} ${input.time ?? ""}`;
  const named = askedDay(input.day, today) ?? askedDay(input.time, today);
  if (!named) return { ok: false, error: "No day was named. Ask the caller which day they mean, then call check_time again with it." };
  let day: string = named;
  if (day < today) return { ok: false, error: "That day has already passed. Ask the caller which day they mean." };
  const { mode, days } = await deskAvailabilityFor(org, service, now);
  // "Thursday", said on a Thursday with nothing left today, is next Thursday (unless they said "today").
  if (day === today && !days.some((d) => d.day === today && d.slots.length) && !/\btoday\b|\btonight\b|\bthis (?:morning|afternoon|evening)\b/i.test(words)) {
    const week = addDays(today, 7);
    if (askedDay(input.day, week) === week || askedDay(input.time, week) === week) day = week;
  }
  const minutes = askedMinutes(input.time);
  const part: DayPart | null = input.part === "morning" || input.part === "afternoon" || input.part === "evening" ? input.part : minutes === null ? (askedPart(input.time) ?? askedPart(input.day)) : null;
  const asked = { day, minutes, part };
  const pick = pickAsked(days, asked, tz, 3);
  const names = await firstNames(organizationId, [pick.exact?.userId, ...pick.nearest.map((s) => s.userId)]);
  const note = `${service.label} — ${service.priceText}${settings.arrivalWindow ? `, a ${settings.arrivalWindow / 60}-hour arrival window` : ""}.`;
  const said = askedWords(asked);
  if (pick.exact) {
    return { ok: true, asked: said, open: true, time: openTime(service.key, pick.exact, tz, settings.arrivalWindow, names), nearest: [], note, say: "That time is open. Tell the caller, and book it with book_visit and this id once they say yes.", serviceKey: service.key };
  }
  const nearest = pick.nearest.map((s) => openTime(service.key, s, tz, settings.arrivalWindow, names));
  if (!nearest.length) return { ok: false, error: mode === "reserved" ? "No reserved hours are open near that day — offer to take a message so the office can find a time." : "Nothing is open near that day — offer to take a message so the office can find a time.", none: "nothing-open", asked: said };
  // A day further out than the calendar books: the desk says how far it goes, not that the day is "full".
  const lastOpen = days.filter((d) => d.slots.length).at(-1)?.day ?? null;
  const say = pick.dayOpen
    ? minutes !== null
      ? "That exact time is not open. Say so in a few words and offer the nearest open times that day (listed) — two at most."
      : "These are that day's open times. Offer two."
    : lastOpen && day > lastOpen
      ? `The calendar is open only through ${askedWords({ day: lastOpen, minutes: null, part: null })}. Say so in a few words, and offer the latest open times (listed) — or take a message so the office can set a later day.`
      : "Nothing is open that day. Say so in a few words and offer the nearest days' times (listed).";
  return { ok: true, asked: said, open: false, time: null, nearest, note, say, serviceKey: service.key };
}

export async function bookVisit(organizationId: string, callSid: string, input: { timeId: string; name: string; phone: string; address: string | null; notes: string | null }): Promise<{ ok: true; appointmentId: string; when: string; serviceLabel: string; with: string | null; texted: boolean } | { ok: false; error: string }> {
  const org = (await db.organization.findUnique({ where: { id: organizationId }, select: ORG_SELECT })) as OrgRow | null;
  if (!org) return { ok: false, error: "no such company" };
  const [serviceKey, startsAtISO] = (input.timeId ?? "").split("|");
  if (!serviceKey || !startsAtISO) return { ok: false, error: "Pick one of the open times first." };
  const name = input.name.trim().slice(0, 80);
  if (!name) return { ok: false, error: "The caller's name is needed." };
  const phone = toE164(input.phone) ?? input.phone.trim().slice(0, 30);
  // channel "ai-desk": the visit is tagged as the desk's on the calendar, the
  // office text says "by the AI desk", a caller the shop knows by this number
  // is booked as that client (or onto their open lead) instead of a new lead.
  // "Texts: yes" in the notes is the caller's yes to a text confirmation (the brief's TEXT CONFIRMATION) — the desk's
  // word to JobFlex, not part of what the team reads about the job.
  const textsOk = textsAnswer(input.notes) === true;
  const notes = withoutTextsLine(input.notes).slice(0, 1500) || null;
  const address = input.address?.trim().slice(0, 200) || detailsFromNotes(notes).address || null;
  const r = await createBooking(org, { serviceKey, startsAtISO, name, phone, address, email: emailFromNotes(notes), notes, answers: [], channel: "ai-desk", callSid });
  if (!r.ok) return r;
  const appt = await db.booking.findUnique({ where: { manageToken: r.manageToken }, select: { appointmentId: true, leadId: true } });
  // The call row points at the lead it booked, so the phone log opens it.
  await db.aiPhoneCall.updateMany({ where: { callSid }, data: { summary: `Booked ${r.serviceLabel} — ${r.when}`, ...(appt?.leadId ? { leadId: appt.leadId } : {}) } });
  const who = appt?.appointmentId ? await visitPerson(appt.appointmentId) : null;
  // The caller said yes to a text: their yes is kept first (the company's number texts only people who agreed), then
  // the confirmation goes — after the answer, so the caller is not kept waiting on the line for it.
  if (textsOk) {
    const manageHref = `${await appBaseUrl()}/book/manage/${r.manageToken}`;
    const body = bookedText({ company: org.name, service: r.serviceLabel, when: r.when, who, address, manageHref });
    afterResponse(async () => {
      await recordTextConsent(organizationId, phone, { source: "phone-call", name, leadId: appt?.leadId ?? null });
      await sendText({ organizationId, to: phone, body, kind: "desk-booked" });
    });
  }
  return { ok: true, appointmentId: appt?.appointmentId ?? "", when: r.when, serviceLabel: r.serviceLabel, with: who, texted: textsOk };
}

/** Who a booked visit is with: the person it is assigned to, or the one whose reserved hours it was made in. */
async function visitPerson(appointmentId: string): Promise<string | null> {
  const a = await db.appointment
    .findUnique({ where: { id: appointmentId }, select: { createdBy: { select: { name: true } }, assignments: { select: { worker: { select: { displayName: true, user: { select: { name: true } } } } }, take: 1 } } })
    .catch(() => null);
  const name = a?.assignments[0]?.worker.user?.name || a?.assignments[0]?.worker.displayName || a?.createdBy?.name || "";
  return name.trim().split(/\s+/)[0] || null;
}

/** `callBack`: the message is a call back the desk will place itself (lib/aiDesk/callBack) — "today at 12:21 PM". The
 *  lead says so, SmartBook leaves it alone (the desk is calling them), and the caller's team notice is sent by the
 *  scheduler once the promise is written. */
export async function takeMessage(organizationId: string, callSid: string, input: { name: string; phone: string; about: string }, opts: { callBack?: string } = {}): Promise<{ ok: true; leadId: string; known: boolean } | { ok: false; error: string }> {
  const name = input.name.trim().slice(0, 80) || "Caller";
  const phone = toE164(input.phone) ?? input.phone.trim().slice(0, 30);
  const about = input.about.trim().slice(0, 2000);
  const words = stripTextsLine(about);
  // WHO IS CALLING (2026-11-25, lib/aiDesk/onFile). A visit the desk books knows its caller — the client, or their
  // open lead (lib/bookingBook). A message did not: every one made a new lead, so a person who rang three times was
  // three leads. A caller with an open lead now adds to it (`known`), and the team hears "called again".
  const [onFile, client] = await Promise.all([openLeadByPhone(organizationId, phone).catch(() => null), clientByPhone(organizationId, phone).catch(() => null)]);
  if (onFile) {
    const joined = await messageOnLead(organizationId, onFile.id, callSid, { name, phone, about, words, callBack: opts.callBack }).catch(() => null);
    if (joined) {
      // The Inbox, where the team answers people: this person's thread now waits for a reply.
      if (!opts.callBack) {
        afterResponse(async () => {
          await messageToInbox(organizationId, { clientId: client?.id ?? null, leadId: onFile.id, name: joined.who, phone }, words).catch(() => undefined);
          // "Someone will call you back", said to a client: on the promise tracker (lib/aiDesk/onFile deskPromise).
          if (client) await deskPromise(organizationId, client.id, { callSid, words }).catch(() => undefined);
        });
      }
      return { ok: true, leadId: onFile.id, known: true };
    }
  }
  // What the desk learned goes onto the lead as fields too (2026-11-21), not only as lines of text: the job and the address.
  const learned = detailsFromNotes(about);
  const lead = await db.lead.create({ data: { organizationId, name, phone, email: emailFromNotes(about), ...(learned.address ? { address: learned.address.slice(0, 200) } : {}), ...(learned.job ? { projectType: learned.job.slice(0, 120) } : {}), description: [words, opts.callBack ? `Call back: they asked to be called back — the AI desk calls them ${opts.callBack}.` : ""].filter(Boolean).join("\n"), source: "phone", status: "NEW" }, select: { id: true } });
  await db.aiPhoneCall.updateMany({ where: { callSid }, data: { leadId: lead.id, summary: opts.callBack ? `Call back ${opts.callBack} — ${name}: ${about.slice(0, 100)}` : `Message from ${name}: ${about.slice(0, 100)}` } });
  await logActivity({ organizationId, actorId: null, kind: "CREATED", summary: opts.callBack ? `${name} (${phone}) asked the AI desk for a call back: ${about.slice(0, 120)}` : `The AI desk took a message from ${name} (${phone}): ${about.slice(0, 120)}`, leadId: lead.id });
  if (opts.callBack) return { ok: true, leadId: lead.id, known: false };
  // The office is told, as for any new lead (2026-11-23): "someone will call you back" needs someone to know.
  afterResponse(async () => {
    await import("@/lib/notify").then((m) => m.notifyLeadCreated(lead.id)).catch(() => undefined);
    // And the Inbox (2026-11-25): a client's message goes on the client's own thread, anyone else's on the thread
    // for that number — waiting for a reply either way.
    await messageToInbox(organizationId, { clientId: client?.id ?? null, leadId: lead.id, name: client?.name ?? name, phone }, words).catch(() => undefined);
    if (client) await deskPromise(organizationId, client.id, { callSid, words }).catch(() => undefined);
  });
  // SmartBook (2026-10-31) follows up with times — by text only when the caller said yes on the call ("Texts: yes",
  // asked by the brief); an email heard on a call is never used (the desk's rule, bookingBook).
  const textsOk = /^\s*texts?\s*:\s*yes\b/im.test(about);
  void import("@/lib/smartbook/engine").then((m) => m.startSmartBook(lead.id, "desk", { trustEmail: false, consent: { text: textsOk ? "phone-call" : null } })).catch(() => null);
  return { ok: true, leadId: lead.id, known: false };
}

/** The desk's "Texts: yes/no" line is for SmartBook, not the lead's description. */
const stripTextsLine = (about: string) => about.replace(/^\s*texts?\s*:\s*(yes|no)\b.*$/gim, "").replace(/\n{2,}/g, "\n").trim();

/** `newLead: false` — the desk's own call to a lead (lib/aiDesk/leadCalls): its transcript never makes a second lead; SmartBook's callers
 *  pass it too (the lead is on file). */
export async function finishCall(t: { callSid: string; organizationId: string }, input: { outcome: CallOutcome["outcome"]; transcript: Array<{ role: string; text: string }>; seconds: number; booked: { appointmentId: string } | null; messageTaken: boolean; error?: string | null; fellBack?: string | null; heard?: unknown }, opts: { newLead?: boolean } = {}): Promise<void> {
  const text = input.transcript.map((l) => `${l.role === "desk" ? "Desk" : "Caller"}: ${l.text}`).join("\n").slice(0, 20_000);
  const outcome: CallOutcome = { outcome: input.outcome, appointmentId: input.booked?.appointmentId ?? null, seconds: Math.max(0, Math.round(input.seconds)), messageTaken: input.messageTaken, at: new Date().toISOString(), error: typeof input.error === "string" && input.error ? input.error.slice(0, 300) : null, ...(typeof input.fellBack === "string" && input.fellBack ? { fellBack: input.fellBack.slice(0, 300) } : {}) };
  const key = outcomeKey(t.callSid);
  await db.syncState.upsert({ where: { key }, create: { key, cursor: JSON.stringify(outcome) }, update: { cursor: JSON.stringify(outcome) } });
  await db.aiPhoneCall.updateMany({ where: { callSid: t.callSid, organizationId: t.organizationId }, data: { status: "COMPLETED", endedAt: new Date(), durationSeconds: outcome.seconds } });
  // The month's minutes (the settings card, the Phone page; the plan's allowance in step 5), and the spend.
  await noteDeskUse(t.organizationId, { callSeconds: outcome.seconds, calls: 1 }).catch(() => null);
  // Overage off the packs, auto top-up, the out-of-minutes notice (lib/aiDesk/minutes).
  await settleDeskUse(t.organizationId);
  void import("@/lib/trialMeter").then((m) => m.notePaidCall("openai", "realtime-minute", { units: Math.max(1, Math.ceil(outcome.seconds / 60)), orgId: t.organizationId })).catch(() => null);
  // The transcript on the Phone page, summarized as before; a lead only when the desk booked nothing and took no
  // message — and somebody actually spoke (a silent line the desk hung up on is nobody's request).
  const callerSpoke = input.transcript.some((l) => l.role !== "desk" && l.text.trim().length > 0);
  // A call that is already on a lead — a call back scheduled on it (lib/aiDesk/callBack) — never makes a second one.
  const row = await db.aiPhoneCall.findUnique({ where: { callSid: t.callSid }, select: { leadId: true, fromNumber: true, direction: true } }).catch(() => null);
  // They rang in before the call back they were promised, and talked: this call is that lead's too, and the promise
  // is off (a promise made on this very call stands — it is this call's own).
  const owed = callerSpoke && row && row.direction !== "OUTBOUND" ? await waitingCallBackFor(t.organizationId, toE164(row.fromNumber) ?? "").catch(() => null) : null;
  const theirs = owed && owed.fromCallSid !== t.callSid ? owed : null;
  if (theirs && !row?.leadId) await db.aiPhoneCall.updateMany({ where: { callSid: t.callSid, organizationId: t.organizationId }, data: { leadId: theirs.leadId } }).catch(() => null);
  const mayLead = opts.newLead !== false && !input.booked && !input.messageTaken && callerSpoke && !row?.leadId && !theirs;
  // A caller with an open lead who rang again, talked, booked nothing and left no message (2026-11-25): the call is
  // that lead's — never a second lead made from its transcript. (A promise the desk keeps itself lands on it too:
  // call_back reads the call's lead.)
  const known = mayLead && row && row.direction !== "OUTBOUND" ? await openLeadByPhone(t.organizationId, row.fromNumber).catch(() => null) : null;
  if (known) await db.aiPhoneCall.updateMany({ where: { callSid: t.callSid, organizationId: t.organizationId }, data: { leadId: known.id } }).catch(() => null);
  // The desk told them they would be called and wrote nothing down (2026-11-23: the owner's caller waited on a call
  // nobody knew about). They said how long ("in five minutes") and the desk can dial: the promise is written now and
  // the desk keeps it (lib/aiDesk/callBack keepUnwrittenPromise). Otherwise the lead is made and the office told to
  // call, whatever the summary makes of the call.
  const promised = mayLead && promisedCallBack(input.transcript);
  const kept = promised && row ? await import("./callBack").then((m) => m.keepUnwrittenPromise({ organizationId: t.organizationId, callSid: t.callSid, from: row.fromNumber, transcript: input.transcript })).catch(() => false) : false;
  // WANTED A VISIT, NONE BOOKED (2026-11-25, lib/aiDesk/callResult). The call asked the calendar (lib/aiDesk/callAsks)
  // and booked nothing: until now it read "answered", and whether a lead was made was left to the summary's guess. A
  // caller nothing else holds — no message, no call back — is on a lead either way, and the team is told to set a time.
  const asks = await takeCallAsks(t.callSid).catch(() => null);
  const wanted = mayLead && !kept && askedForVisit(asks) ? wantedNote(asks) : null;
  if (text) await attachTranscript(t.callSid, text, { lead: mayLead && !kept && !known, promised: promised && !kept && !known, wanted: known ? null : wanted }).catch(() => null);
  // The lead on file says they called — and, when the desk promised a call nobody wrote down, tells the team to call.
  if (known && row) await calledAgain(t.organizationId, known.id, t.callSid, { phone: row.fromNumber, promised: promised && !kept, wanted }).catch(() => null);
  if (theirs) await import("./callBack").then((m) => m.callerRangFirst(theirs, t.callSid)).catch(() => null);
  // The note that call_back asked for a name on this call (lib/aiDesk/callBack) has done its work.
  await db.syncState.deleteMany({ where: { key: `deskcbname:${t.callSid}` } }).catch(() => null);
  // A promise nobody wrote down, made to a CLIENT: it goes on the promise tracker too (lib/promises), so the office
  // is reminded the day it is due. (A message's promise is written by takeMessage.)
  if (promised && !kept && row) {
    const client = await clientByPhone(t.organizationId, row.fromNumber).catch(() => null);
    if (client) await deskPromise(t.organizationId, client.id, { callSid: t.callSid, words: null }).catch(() => null);
  }
  // What the result card reads, beside the call (the first write above is the one Twilio waits for).
  const lead = (await db.aiPhoneCall.findUnique({ where: { callSid: t.callSid }, select: { leadId: true } }).catch(() => null))?.leadId ?? null;
  const cb = lead ? await readCallBack(t.organizationId, lead).catch(() => null) : null;
  const facts: CallOutcome = { ...outcome, asks: input.booked ? null : asks, promised: promised && !kept, callBackAt: cb && cb.fromCallSid === t.callSid ? cb.dueAt : null, spoke: callerSpoke, heard: cleanHeard(input.heard) };
  // THE QUALITY CHECK (2026-11-26, lib/aiDesk/callQuality): what the desk got on this call, worked out now — the
  // team filling a name in later does not change it. A failure here never costs the call its other facts.
  facts.quality = await qualityOf(t, row?.direction === "OUTBOUND" ? "OUTBOUND" : "INBOUND", facts, lead, input.transcript).catch(() => null);
  await db.syncState.update({ where: { key }, data: { cursor: JSON.stringify(facts) } }).catch(() => null);
}

/** The facts the quality check reads: the call's result, its hello, the lead it is on, the booked visit's address. */
async function qualityOf(t: { callSid: string; organizationId: string }, direction: "INBOUND" | "OUTBOUND", facts: CallOutcome, leadId: string | null, transcript: ReadonlyArray<{ role: string; text: string }>): Promise<CallQuality> {
  const [org, lead, visit] = await Promise.all([
    db.organization.findUnique({ where: { id: t.organizationId }, select: { timezone: true } }),
    leadId ? db.lead.findFirst({ where: { id: leadId, organizationId: t.organizationId }, select: { name: true, projectType: true, scope: true, description: true, address: true } }) : Promise.resolve(null),
    facts.appointmentId ? db.booking.findFirst({ where: { appointmentId: facts.appointmentId, organizationId: t.organizationId }, select: { address: true } }) : Promise.resolve(null),
  ]);
  const kind = callResult(
    { direction, outcome: facts.outcome, at: new Date(), booked: facts.appointmentId ? { startsAt: null, with: null } : null, messageTaken: facts.messageTaken, callBackAt: facts.callBackAt ? new Date(facts.callBackAt) : null, promised: facts.promised === true, asks: facts.asks ?? null, spoke: facts.spoke ?? null, error: facts.error ?? null, owner: null },
    org?.timezone || "America/New_York",
  ).kind;
  const notes = detailsFromNotes([lead?.scope, lead?.description].filter(Boolean).join("\n"));
  const first = transcript.find((l) => l.role === "desk" && l.text.trim());
  return callQuality({
    direction,
    kind,
    firstDeskLine: first ? first.text : null,
    lead: lead ? { name: lead.name, job: lead.projectType || notes.job || null, address: lead.address || notes.address || null } : null,
    visitAddress: visit?.address ?? null,
    interruptions: facts.heard ? facts.heard.interruptions : null,
    error: facts.error ?? null,
  });
}
