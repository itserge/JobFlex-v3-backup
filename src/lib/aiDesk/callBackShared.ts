// THE DESK CALLS BACK (owner, 2026-11-23: "check why ai desk didn't call back as promised to client in 5 min").
// A caller said "call me back in five minutes", the desk agreed — and had no way to do it: its tools were book a
// visit, take a message, hand the call over, end it. No call went out, and no message was written down either. The
// owner's choice the same day: "Desk calls back itself".
//
// Pure, browser-safe: the tool the desk is given, the time out of the caller's words, the words said and written, and
// the state kept beside the lead (SyncState `deskcb:<orgId>:<leadId>` — no schema change). The server half is
// lib/aiDesk/callBack (the tool, the every-minute sweep) and lib/aiDesk/callBackStore (the rows); the call itself is
// the desk's call to a lead (lib/aiDesk/leadCalls callLead, `why: "callback"`).
// Relative paths, not "@/": the desk's settings (lib/aiDesk/shared) read this file, and the QA walks read those with a
// tsconfig that has no alias.
import { zonedInstant, zonedParts } from "../booking";
import { shopToday } from "../deskHours";
import { addDays, askedDay, askedMinutes, askedPart, type DayPart } from "./askedTime";
import { LEAD_CALL_WINDOW, minuteWords, zoneClock } from "./answerHours";

/* ── The setting ──────────────────────────────────────────────────────── */

/** On until the owner turns it off: a promise the desk can keep beats "someone will call you". */
export type DeskCallBacks = { on: boolean };
export const DEFAULT_CALL_BACKS: DeskCallBacks = { on: true };
export function cleanCallBacks(raw: unknown): DeskCallBacks {
  const o = raw && typeof raw === "object" ? (raw as Partial<DeskCallBacks>) : {};
  return { on: o.on !== false };
}

/* ── The tool ─────────────────────────────────────────────────────────── */

export const CALL_BACK = "call_back";

/** Brought by a call's brief (never part of DESK_TOOLS: the voice server keeps a copy of those) and run by the app
 *  (/api/desk/tool) — so the voice server needs no new build for it (voice/README "A brief's own tools"). */
export const CALL_BACK_TOOL = {
  type: "function",
  name: CALL_BACK,
  description:
    "Schedule a call back that YOU place yourself, later: the caller asked to be called back — \"call me back in five minutes\", \"call me after three\", \"tomorrow morning\". Only after you have their name and what it is about. It answers with the time to tell the caller; until it has answered \"scheduled\" no call back exists.",
  parameters: {
    type: "object",
    properties: {
      minutes: { type: "integer", description: "When they said how long from now: 5 for \"in five minutes\", 30 for \"in half an hour\", 60 for \"in an hour\"" },
      day: { type: "string", description: "When they named a day, as they said it: \"today\", \"tomorrow\", a weekday, a date" },
      time: { type: "string", description: "When they named a clock time, as they said it: \"3 pm\", \"9:30 am\"" },
      part: { type: "string", enum: ["morning", "afternoon", "evening"], description: "When they named only a part of the day" },
      name: { type: "string", description: "The caller's name — ask for it if they have not said it; never a stand-in such as \"Caller\"" },
      phone: { type: "string", description: "The number to call back, only when they gave one other than the number they are calling from" },
      about: { type: "string", description: "What the call is about, then everything you learned as short labelled lines: Job, Details, Address, Timeline, Budget, Decision, Email, Heard about us, Access" },
      asked: { type: "string", description: "When they asked to be called, in their own words (\"in five minutes\")" },
    },
    required: ["name", "about"],
  },
} as const;

/* ── When ─────────────────────────────────────────────────────────────── */

/** A call back further out than this is a message for the team, not a timer. */
export const CALL_BACK_MAX_DAYS = 7;
/** The sweep runs on the minute: a call due within this is placed now, so "in five minutes" is not six. */
export const CALL_BACK_EARLY_MS = 30_000;
/** A call back the sweep could not place for this long is not placed late — the team is told to call. */
export const CALL_BACK_LATE_MS = 30 * 60_000;

/** Where in a part of the day the desk calls when only the part was named. */
const PART_AT: Record<DayPart, number> = { morning: 9 * 60 + 30, afternoon: 14 * 60, evening: 18 * 60 };

export type CallBackAsk = { minutes?: unknown; day?: unknown; time?: unknown; part?: unknown; asked?: unknown };
export type CallBackWhen = { ok: true; at: Date } | { ok: false; error: string };

const words = (v: unknown, max = 80) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

const ONES: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const TEENS: Record<string, number> = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const alt = (o: Record<string, number>) => Object.keys(o).join("|");
const SPAN = new RegExp(`\\b(\\d+(?:\\.\\d+)?|(?:a )?couple(?: of)?|(?:a )?few|(?:${alt(TENS)})(?:[- ](?:${alt(ONES)}))?|${alt(TEENS)}|${alt(ONES)}|an|a)\\s+(?:more\\s+)?(minutes?|mins?|hours?|hrs?)\\b`);

/** "5", "five", "twenty-five", "a couple of", "an" → the number. */
function countOf(raw: string): number {
  if (/^\d/.test(raw)) return Number(raw);
  const w = raw.replace(/^a /, "").replace(/ of$/, "");
  if (w === "a" || w === "an") return 1;
  if (w === "couple") return 2;
  if (w === "few") return 3;
  const [tens, ones] = w.split(/[- ]/);
  if (tens in TENS) return TENS[tens] + (ones ? (ONES[ones] ?? NaN) : 0);
  return TEENS[w] ?? ONES[w] ?? NaN;
}

/**
 * "In five minutes", "20 mins", "half an hour", "an hour and a half", "a couple of hours" → minutes from now. Null
 * when the words name no length of time (a clock time, a day, nothing). The voice model is asked for the number
 * itself (`minutes`); this reads it out of the caller's words when the model put them in `time` or `asked` instead —
 * "in 5 minutes" must never be read as five o'clock.
 */
export function relativeMinutes(text: string | null | undefined): number | null {
  // A point between two digits stays ("1.5 hours"); any other point or comma is only punctuation.
  const w = String(text ?? "").toLowerCase().replace(/(?<!\d)[.,]|[.,](?!\d)/g, " ").replace(/\s+/g, " ").trim();
  if (!w) return null;
  const half = /\band a half\b/.test(w);
  if (!half && /\bhalf (?:an? )?hour\b/.test(w)) return 30;
  if (/\bquarter of an hour\b/.test(w)) return 15;
  const m = SPAN.exec(w);
  if (!m) return /\b(?:an? )?hour and a half\b/.test(w) ? 90 : null;
  const n = countOf(m[1]);
  if (!Number.isFinite(n) || n <= 0) return null;
  const hours = /^h/.test(m[2]);
  const total = Math.round(n * (hours ? 60 : 1) + (hours && half ? 30 : 0));
  return total > 0 ? total : null;
}

/**
 * The moment the caller asked to be called, from what the voice model hands over: minutes from now ("in five
 * minutes"), or a day and a time in their words, read on the company's clock the way a visit's time is
 * (lib/aiDesk/askedTime). A clock time with no day that has already gone by is this evening's ("call me at 7", said at
 * 2 PM) or tomorrow's. Refused in words the desk can act on: no time named, a time that has passed, outside 8 AM – 8 PM
 * (the hours calling rules allow), more than a week away.
 */
export function callBackWhen(ask: CallBackAsk, now: Date, timeZone: string): CallBackWhen {
  const day = words(ask.day);
  const time = words(ask.time);
  const rawPart = words(ask.part, 20).toLowerCase();
  const given = typeof ask.minutes === "number" ? ask.minutes : typeof ask.minutes === "string" && /^\d+(\.\d+)?$/.test(ask.minutes.trim()) ? Number(ask.minutes) : NaN;
  const n = Number.isFinite(given) && given > 0 ? Math.max(1, Math.round(given)) : null;
  // A length of time in the words wins over reading a number in them as an hour of the day.
  const spoken = relativeMinutes(time) ?? relativeMinutes(day);
  const clock = spoken === null ? askedMinutes(time) : null;
  const part: DayPart | null = spoken !== null ? null : rawPart === "morning" || rawPart === "afternoon" || rawPart === "evening" ? rawPart : clock === null ? (askedPart(time) ?? askedPart(day)) : null;
  const fromNow = (mins: number) => new Date(now.getTime() + mins * 60_000);
  let at: Date;
  if (clock === null && !part) {
    const mins = n ?? spoken ?? (!day && !time ? relativeMinutes(words(ask.asked, 120)) : null);
    if (mins === null) return { ok: false, error: "No time was named. Ask when they would like the call — in how many minutes, or at what time — then call call_back again." };
    at = fromNow(mins);
  } else {
    const today = shopToday(now, timeZone);
    const named = askedDay(day, today) ?? askedDay(time, today);
    let minutes = clock ?? PART_AT[part as DayPart];
    let on = named ?? today;
    if (on < today) return { ok: false, error: "That day has already passed. Ask which day they mean, then call call_back again." };
    const nowMinutes = zoneClock(now, timeZone).minutes;
    if (on === today && minutes <= nowMinutes) {
      // "At 7", said in the afternoon, is 7 this evening — unless they said the morning.
      const flipped = minutes + 12 * 60;
      if (clock !== null && minutes < 12 * 60 && !/\b(?:am|a\.m\.?|morning)\b/i.test(`${time} ${day}`) && flipped > nowMinutes && flipped < LEAD_CALL_WINDOW.to) minutes = flipped;
      else if (!named) on = addDays(today, 1);
      else return { ok: false, error: "That time has already passed today. Ask for a later time, then call call_back again." };
    }
    const [y, m, d] = on.split("-").map(Number);
    at = zonedInstant(y, m, d, Math.floor(minutes / 60), minutes % 60, timeZone);
    // The model sent both a number of minutes and a clock time that say the same thing: the minutes are what was asked.
    if (n !== null && Math.abs(fromNow(n).getTime() - at.getTime()) <= 10 * 60_000) at = fromNow(n);
  }
  if (at.getTime() - now.getTime() > CALL_BACK_MAX_DAYS * 24 * 3600_000) return { ok: false, error: "That is more than a week away — too far for a call back of yours. Take a message with take_message so the team calls them then." };
  const at8 = zoneClock(at, timeZone).minutes;
  if (at8 < LEAD_CALL_WINDOW.from || at8 >= LEAD_CALL_WINDOW.to) {
    const next = at8 < LEAD_CALL_WINDOW.from ? "8 AM that day" : "8 AM the next morning";
    return { ok: false, error: `You call people only between ${minuteWords(LEAD_CALL_WINDOW.from)} and ${minuteWords(LEAD_CALL_WINDOW.to)}, the company's time, and that is outside it. Offer ${next} or another time inside those hours — or take a message with take_message.` };
  }
  return { ok: true, at };
}

/** "today at 12:21 PM" / "tomorrow at 9:30 AM" / "Thursday, November 26 at 2 PM" — on the company's clock. */
export function callBackTimeWords(at: Date, now: Date, timeZone: string): string {
  const day = shopToday(at, timeZone);
  const today = shopToday(now, timeZone);
  const p = zonedParts(at, timeZone);
  const clock = minuteWords(p.h * 60 + p.min);
  if (day === today) return `today at ${clock}`;
  if (day === addDays(today, 1)) return `tomorrow at ${clock}`;
  const [y, m, d] = day.split("-").map(Number);
  return `${new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" })} at ${clock}`;
}

/** What call_back answers the desk with once the call back is on the list. */
export function callBackScheduled(at: Date, now: Date, timeZone: string, otherNumber: string | null): { scheduled: true; at: string; in_minutes?: number; say: string } {
  const when = callBackTimeWords(at, now, timeZone);
  const mins = Math.round((at.getTime() - now.getTime()) / 60_000);
  const soon = mins <= 90;
  const told = soon ? `in about ${mins} minute${mins === 1 ? "" : "s"} (${when})` : when;
  return {
    scheduled: true,
    at: when,
    ...(soon ? { in_minutes: mins } : {}),
    // "…and the team will call you soon" was the goodbye of the first practice call (2026-11-23), after the desk had
    // said it would call itself: one promise, by one caller.
    say: `The call back is set. Tell them you will call them back ${told}${otherNumber ? `, on ${otherNumber}` : ", on the number they are calling from"} — that time and no other. Then ask if there is anything else. In the goodbye say only that you will call them then: it is you who calls, so do not say that the team or anyone else will call.`,
  };
}

/* ── What the desk is told ────────────────────────────────────────────── */

/** On a call where the desk can place the call back itself. */
export const CAN_CALL_BACK =
  "CALLING BACK: you can call a caller back yourself, later. When they ask for it — \"call me back in five minutes\", \"call me after three\", \"tomorrow morning\" — make sure you have their name and what it is about (the number is the one they are calling from unless they give another), then call call_back with the time as they said it. Tell them the time call_back answers with, and only then that you will call. A call back exists only once call_back has answered \"scheduled\": never say you will call back before that, and never at a time it did not give. If call_back answers with an error, do what it says. Once it is scheduled, it is you who calls: do not also tell them that the team or someone else will call. When they want a person on the team to call them instead, that is take_message, and no time is promised for it.";

/** On a call where it cannot (the switch is off, no minutes, no number to call from). */
export const CANNOT_CALL_BACK =
  "CALLING BACK: you cannot place calls yourself on this line. When a caller asks to be called back at a time — \"in five minutes\", \"at three\" — do not agree to the time: say the team will call them back as soon as they can, and take the message with take_message.";

const firstOf = (name: string) => name.trim().split(/\s+/)[0] || "";
/** What call_back answers once when the desk has no name for a new caller (lib/aiDesk/callBack). */
export const CALL_BACK_NEEDS_NAME = "Not scheduled yet: you do not have the caller's name. Ask for it in a few words, then call call_back again with it. (If they will not say, call call_back again as it is.)";

/** A name the desk can say: not the placeholder a message without one is filed under. */
export const sayableName = (name: string): string | null => {
  const first = firstOf(name);
  return first && !/^(caller|there|unknown)$/i.test(first) && /\p{L}{2,}/u.test(first) ? first : null;
};

/** For a caller who rings in before the call back they were promised. */
export function callBackWaitingLine(cb: Pick<CallBack, "name" | "about" | "dueAt" | "madeAt">, now: Date, timeZone: string): string {
  const who = sayableName(cb.name);
  return `CALL BACK WAITING: ${callBackTimeWords(new Date(cb.madeAt), now, timeZone)} you promised this caller${who ? ` (${cb.name.trim()})` : ""} a call back ${callBackTimeWords(new Date(cb.dueAt), now, timeZone)}, about: ${cb.about.slice(0, 400)}. They have called in first. Say you were about to call them back, and pick it up from there now. That call back is off once you have talked on this call; if they want another one later, call call_back again.`;
}

/** The hello of the call back: what it is and that the line is recorded, at once (a call made by an artificial voice). */
export function callBackGreeting(company: string, name: string): string {
  const who = sayableName(name);
  return `Hi, this is the AI assistant for ${company}, calling you back on a recorded line, as you asked.${who ? ` Am I speaking with ${who}?` : ""}`;
}

/** THIS CALL, for the call back: who, why, what was said before — so it picks up where the first call stopped. */
export function callBackBriefLines(input: { cb: Pick<CallBack, "name" | "about" | "asked" | "madeAt" | "phone">; company: string; nowWords: string; timeZone: string; now: Date; transcript: string | null; canCallBack: boolean }): string {
  const { cb } = input;
  const who = sayableName(cb.name);
  const made = callBackTimeWords(new Date(cb.madeAt), input.now, input.timeZone);
  const earlier = (input.transcript ?? "").trim();
  return [
    `THIS CALL IS DIFFERENT: you are not answering the company's line. You placed this call to ${who ? cb.name.trim() : "a caller"}: ${made} they called ${input.company} and asked you to call them back${cb.asked ? ` ("${cb.asked}")` : ""}. This is that call back. It is ${input.nowWords} (${input.timeZone}). Their number is ${cb.phone}.`,
    `WHAT IT IS ABOUT:\n${cb.about.slice(0, 1500)}`,
    earlier ? `THE EARLIER CALL, as it was written down (your words as Desk, theirs as Caller) — pick up where it stopped, and do not ask again for what they already told you:\n${earlier.slice(-3000)}` : "",
    `HOW THIS CALL GOES: ${who ? `first make sure you are speaking with ${who}. If someone else answers, ask whether ${who} is there; if not, say you will let the team know, say goodbye and call end_call. With ${who}: ` : "first make sure you have the person who called earlier. Then: "}say in one sentence where the earlier call stopped, and go on from there as on any call — answer what they ask, offer a visit (open_times or check_time, then book_visit, with the name and number above unless they give others), or take a message with take_message. ${input.canCallBack ? "If now is a bad time again, ask when to call and use call_back once more. " : "If now is a bad time again, take a message so the team calls them. "}If they ask not to be called, call do_not_call. Their name and the job address on the lead are theirs — confirm rather than ask again.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Left after the beep when the call back reaches a machine. */
export function callBackVoicemail(company: string, name: string, numberWords: string | null): string {
  const who = sayableName(name);
  return `Hi${who ? ` ${who}` : ""}, this is the AI assistant for ${company}, calling you back as you asked. Sorry we missed you.${numberWords ? ` Please call us back at ${numberWords} whenever it suits you.` : " We'll let the team know."} Thank you, and have a good day.`;
}

/* ── A promise nobody wrote down ──────────────────────────────────────── */

const PROMISE = /\bcall(?:ing)? (?:you|them) (?:right )?back\b|\b(?:give|giving) you a call(?: back)?\b|\b(?:i|we|someone|somebody|they|the team|the office|a team member)(?:'ll| will| can| are going to| is going to) (?:call|ring|phone|reach out to|get back to|be in touch with) you\b|\bcall you (?:in|at|around|tomorrow|later|again|shortly|soon)\b|\bget back to you\b|\breturn your call\b/i;

/** An offer or a question is not a promise: "Would you like someone to call you back?" */
const OFFER = /\?\s*$|\b(?:would you like|do you want|if you(?:'d| would) like|if you prefer|want (?:me|us) to|should (?:i|we)|shall (?:i|we)|can (?:i|we) have)\b/i;

/**
 * The desk told the caller they would be called — a statement in its own lines of the transcript, never an offer or a
 * question. Read at the end of a call that booked nothing, took no message and scheduled no call back
 * (lib/aiDesk/liveCall finishCall): the team is told anyway, because the caller is now waiting for a call.
 */
export function promisedCallBack(transcript: ReadonlyArray<{ role: string; text: string }>): boolean {
  return transcript.some((l) => l.role === "desk" && l.text.split(/(?<=[.!?])\s+/).some((sentence) => PROMISE.test(sentence) && !OFFER.test(sentence)));
}

/**
 * The caller's own request for a call in so many minutes — "I'm driving, call me back in five minutes" — from their
 * lines of the transcript, the last such one. Only a length of time: a clock hour in a whole sentence is too easy to
 * misread. Null when they asked for none. (lib/aiDesk/callBack keepUnwrittenPromise.)
 */
export function askedCallBackIn(transcript: ReadonlyArray<{ role: string; text: string }>): { minutes: number; words: string } | null {
  for (let i = transcript.length - 1; i >= 0; i--) {
    const l = transcript[i];
    if (l.role === "desk" || !/\bcall\b|\bring\b|\bphone\b|\bget back\b/i.test(l.text)) continue;
    const minutes = relativeMinutes(l.text);
    if (minutes !== null) return { minutes, words: l.text.replace(/\s+/g, " ").trim().slice(0, 200) };
  }
  return null;
}

/* ── The state ────────────────────────────────────────────────────────── */

export type CallBackStatus = "waiting" | "calling" | "done" | "cancelled" | "missed";

export type CallBack = {
  organizationId: string;
  leadId: string;
  /** The number to call, E.164. */
  phone: string;
  name: string;
  about: string;
  /** When they asked to be called, in their words. */
  asked: string;
  /** When the desk calls (ISO). */
  dueAt: string;
  /** When it was promised (ISO), and on which call. */
  madeAt: string;
  fromCallSid: string | null;
  status: CallBackStatus;
  /** Why it was cancelled or missed, or how the call went — for the lead page and the trail. */
  note: string | null;
  /** The call that kept the promise. */
  callSid: string | null;
  endedAt: string | null;
};

export const CALL_BACK_PREFIX = "deskcb:";
export const callBackKey = (organizationId: string, leadId: string) => `${CALL_BACK_PREFIX}${organizationId}:${leadId}`;
const STATUSES: CallBackStatus[] = ["waiting", "calling", "done", "cancelled", "missed"];
const iso = (v: unknown): string | null => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null);

export function parseCallBack(raw: string | null | undefined): CallBack | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as Partial<CallBack>;
    const dueAt = iso(o.dueAt);
    const madeAt = iso(o.madeAt);
    if (!dueAt || !madeAt || typeof o.organizationId !== "string" || typeof o.leadId !== "string" || typeof o.phone !== "string" || !STATUSES.includes(o.status as CallBackStatus)) return null;
    return {
      organizationId: o.organizationId,
      leadId: o.leadId,
      phone: o.phone,
      name: typeof o.name === "string" ? o.name.slice(0, 120) : "",
      about: typeof o.about === "string" ? o.about.slice(0, 2000) : "",
      asked: typeof o.asked === "string" ? o.asked.slice(0, 120) : "",
      dueAt,
      madeAt,
      fromCallSid: typeof o.fromCallSid === "string" ? o.fromCallSid : null,
      status: o.status as CallBackStatus,
      note: typeof o.note === "string" ? o.note.slice(0, 300) : null,
      callSid: typeof o.callSid === "string" ? o.callSid : null,
      endedAt: iso(o.endedAt),
    };
  } catch {
    return null;
  }
}

/** The row as stored. `status` is written first and without spaces: the sweep finds the waiting ones by that text. */
export function callBackCursor(cb: CallBack): string {
  const { status, ...rest } = cb;
  return JSON.stringify({ status, ...rest });
}
export const WAITING_MARK = '"status":"waiting"';

/** The sweep's verdict on one waiting call back, before any call is placed. */
export function callBackDue(cb: Pick<CallBack, "dueAt" | "status">, now: Date): "not-yet" | "due" | "too-late" {
  if (cb.status !== "waiting") return "not-yet";
  const late = now.getTime() - Date.parse(cb.dueAt);
  if (late < -CALL_BACK_EARLY_MS) return "not-yet";
  return late > CALL_BACK_LATE_MS ? "too-late" : "due";
}

/** A row of the AI desk's "Scheduled calls" list (lib/aiDesk/callBack scheduledCalls). */
export type ScheduledCall = {
  leadId: string;
  name: string;
  phone: string;
  /** "today at 12:21 PM", in the company's time. */
  when: string;
  dueAt: string;
  about: string;
  status: CallBackStatus;
  /** How it ended, or why it was not placed. */
  note: string | null;
};

/** The list's word for a row, and its tone. */
export function scheduledCallState(c: Pick<ScheduledCall, "status" | "note">): { label: string; tone: "info" | "done" | "warn" | "off" } {
  if (c.status === "waiting") return { label: "Waiting", tone: "info" };
  if (c.status === "calling") return { label: "Calling now", tone: "info" };
  if (c.status === "missed") return { label: "Not placed — call them", tone: "warn" };
  if (c.status === "cancelled") return { label: "Called off", tone: "off" };
  return /no answer|busy|didn't connect/.test(c.note ?? "") ? { label: "Called — no answer", tone: "warn" } : { label: "Called", tone: "done" };
}

/** The lead page's line for a call back (the Visits & calls card). */
export function callBackLine(cb: Pick<CallBack, "status" | "dueAt" | "note">, now: Date, timeZone: string): { text: string; tone: "info" | "warn" | "done" } | null {
  const when = callBackTimeWords(new Date(cb.dueAt), now, timeZone);
  if (cb.status === "waiting") return { text: `The AI desk will call them back ${when}, as they asked on the phone.`, tone: "info" };
  if (cb.status === "calling") return { text: "The AI desk is calling them back now, as they asked.", tone: "info" };
  if (cb.status === "missed") return { text: `The AI desk could not call them back ${when}${cb.note ? ` — ${cb.note}` : ""}. Please call them.`, tone: "warn" };
  return null;
}
