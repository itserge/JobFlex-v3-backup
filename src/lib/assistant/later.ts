// A CALL OR A MESSAGE AT ITS OWN TIME (owner, 2026-12-08, voice control part 2: "have the desk call her tomorrow at
// 10"). desk_call and send_message take a day and a time on the company's clock. The change is read back with its
// time and approved with ONE yes as any other (the owner's choice, 2026-12-09: calls and messages keep their yes);
// approved, it waits in the queue until that minute and the minute job runs it (lib/assistant/runner) — the same
// change, the same gates, checked again when it goes. Until then the card says "Set" with the time, "what have I set
// for later" lists it (reminders) and "cancel the call to Dana" calls it off (cancel_reminder).
//
// The pure part: reading the time, and the words. No database — the board reads `dueAt` on the client.
import { clockWords, dayOf, dayWords, wallInstant } from "@/lib/assistant/shared";

/** The changes that may be set for a time. */
export const LATER_TOOLS: readonly string[] = ["desk_call", "send_message"];

/** Sooner than this is now: a minute is no time to set anything for. */
export const LATER_MIN_MS = 2 * 60_000;
/** A call set more than a week out is the desk's call-back limit too (lib/aiDesk/callBackShared). */
export const CALL_LATER_MAX_DAYS = 7;
export const MESSAGE_LATER_MAX_DAYS = 30;
/** The desk calls between 8 AM and 8 PM, company time (lib/aiDesk clientCalls, LEAD_CALL_WINDOW). */
export const CALL_FROM_MIN = 8 * 60;
export const CALL_TO_MIN = 20 * 60;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;

const addDay = (day: string): string => {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + 1));
  return t.toISOString().slice(0, 10);
};

const minutesOf = (at: Date, tz: string): number => {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(at).split(":").map(Number);
  return (h % 24) * 60 + m;
};

/** "today at 3:00 PM", "tomorrow at 10:00 AM", "Thu, Dec 10 at 10:00 AM" — on the company's clock. */
export function whenSaid(at: Date, now: Date, tz: string): string {
  const day = dayOf(at, tz);
  const today = dayOf(now, tz);
  const on = day === today ? "today" : day === addDay(today) ? "tomorrow" : dayWords(at, tz);
  return `${on} at ${clockWords(at, tz)}`;
}

export type LaterAsk = { date?: string | null; time?: string | null };
export type LaterWhen = { ok: true; at: Date | null } | { ok: false; say: string };

/**
 * The moment a call or a message was asked for, from the model's day (YYYY-MM-DD) and time (HH:MM) on the company's
 * clock. Neither = now (`at` null). A time with no day is today's, or tomorrow's when it has gone by. Refused in words
 * that can be said as they are: a day with no time, a time gone by, too far out, a call outside 8 AM–8 PM.
 */
export function laterWhen(ask: LaterAsk, now: Date, tz: string, kind: "call" | "message"): LaterWhen {
  const date = ask.date?.trim() || null;
  const time = ask.time?.trim() || null;
  if (!date && !time) return { ok: true, at: null };
  if (date && !DAY_RE.test(date)) return { ok: false, say: "I couldn't read that day." };
  if (time && !TIME_RE.test(time)) return { ok: false, say: "I couldn't read that time." };
  if (!time) return { ok: false, say: kind === "call" ? "At what time should the desk call?" : "At what time should it go?" };
  const today = dayOf(now, tz);
  let day = date ?? today;
  let at = wallInstant(day, time, tz);
  if (!at) return { ok: false, say: "I couldn't read that time." };
  if (!date && at.getTime() <= now.getTime()) {
    day = addDay(today);
    at = wallInstant(day, time, tz);
    if (!at) return { ok: false, say: "I couldn't read that time." };
  }
  const ahead = at.getTime() - now.getTime();
  if (ahead < -60_000) return { ok: false, say: `${whenSaid(at, now, tz)} has already passed. When should it ${kind === "call" ? "call" : "go"}?` };
  if (ahead < LATER_MIN_MS) return { ok: true, at: null };
  const maxDays = kind === "call" ? CALL_LATER_MAX_DAYS : MESSAGE_LATER_MAX_DAYS;
  if (ahead > maxDays * 86_400_000) return { ok: false, say: kind === "call" ? "The desk can be set to call up to a week ahead." : "A message can be set up to 30 days ahead." };
  if (kind === "call") {
    const m = minutesOf(at, tz);
    if (m < CALL_FROM_MIN || m >= CALL_TO_MIN) return { ok: false, say: "The AI desk calls between 8 AM and 8 PM your time. Pick a time inside those hours." };
  }
  return { ok: true, at };
}

/** What is said when a change set for later is approved: it is set, and for when. */
export function laterSetWords(tool: string, payload: unknown, at: Date, now: Date, tz: string): string {
  const p = (payload && typeof payload === "object" ? payload : {}) as { name?: unknown; channel?: unknown };
  const name = typeof p.name === "string" && p.name.trim() ? p.name.trim() : "them";
  const when = whenSaid(at, now, tz);
  if (tool === "desk_call") return `Set — the AI desk calls ${name} ${when}. I'll tell you here how it went. Say "cancel the call to ${name.split(/\s+/)[0]}" to call it off.`;
  if (tool === "send_message") return `Set — the ${p.channel === "email" ? "email" : "text"} goes to ${name} ${when}. Say "cancel the message to ${name.split(/\s+/)[0]}" to call it off.`;
  return `Set for ${when}.`;
}

/** The time a stored change was set for (its payload's `at`), or null. */
export function laterAtOf(payload: unknown): string | null {
  const at = payload && typeof payload === "object" ? (payload as { at?: unknown }).at : null;
  return typeof at === "string" && !Number.isNaN(Date.parse(at)) ? at : null;
}
