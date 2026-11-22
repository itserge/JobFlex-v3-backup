// THE HOURS THE AI DESK KEEPS (owner, 2026-11-22: "can't find where to set in the AI desk time to call to AI desk from
// what time to what time or 24 hours any time" — and, asked which he meant, the hours it answers or the hours it calls
// new leads: "both"). Pure, browser-safe.
//
//   ANSWERING   any time (24 hours — the default, and how every desk ran before), or only the hours picked for each
//               day. Outside them a call goes the way it does while the desk is paused (lib/aiDesk/calls): the company
//               phone rings when it can be rung, else the caller leaves a message. A day that ends at or before the
//               time it starts runs on past midnight ("6 PM – 8 AM" is the night; "12 AM – 12 AM" the whole day).
//   LEAD CALLS  the hours and days the desk places its AUTOMATIC call to a new lead (lib/aiDesk/leadCalls): any hours
//               inside 8 AM – 8 PM, the window calling rules allow — never round the clock. 9 AM – 7 PM, Monday to
//               Saturday, until the owner changes it (what it was before there was a setting).
//
// Both are read on the company's own clock (Organization.timezone). They live in the desk's settings row
// (`aidesk:<orgId>`, lib/aiDesk/shared) — no schema change.

/** The company's clock: day of the week (0 = Sunday) and minutes past midnight. */
export function zoneClock(now: Date, timeZone: string): { day: number; minutes: number } {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
    return { day: day < 0 ? now.getUTCDay() : day, minutes: Number(get("hour")) * 60 + Number(get("minute")) };
  } catch {
    return { day: now.getUTCDay(), minutes: now.getUTCHours() * 60 + now.getUTCMinutes() };
  }
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutesOfDay = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Minutes past midnight as a contractor reads a time: "8 AM", "6:30 PM", "noon", "midnight". */
export function minuteWords(m: number): string {
  const mm = ((Math.round(m) % 1440) + 1440) % 1440;
  if (mm === 0) return "midnight";
  if (mm === 720) return "noon";
  const h = Math.floor(mm / 60);
  const min = mm % 60;
  return `${h % 12 === 0 ? 12 : h % 12}${min ? `:${String(min).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
}
export const timeWords = (hhmm: string): string => (HHMM.test(hhmm) ? minuteWords(minutesOfDay(hhmm)) : hhmm);

const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
/** Monday first, the way a contractor reads a week; the settings keep Sunday at 0. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** Runs of the week that share a value, Monday first: "Mon–Fri", "Sat", "every day". */
function runs<T>(byDay: ReadonlyArray<T | null>, same: (a: T, b: T) => boolean): Array<{ days: string; value: T }> {
  const out: Array<{ from: number; to: number; value: T }> = [];
  WEEK_ORDER.forEach((day, i) => {
    const v = byDay[day];
    if (v === null || v === undefined) return;
    const last = out[out.length - 1];
    if (last && last.to === i - 1 && same(last.value, v)) last.to = i;
    else out.push({ from: i, to: i, value: v });
  });
  return out.map((r) => ({
    value: r.value,
    days: r.from === 0 && r.to === 6 ? "every day" : r.from === r.to ? DAY_SHORT[WEEK_ORDER[r.from]] : `${DAY_SHORT[WEEK_ORDER[r.from]]}–${DAY_SHORT[WEEK_ORDER[r.to]]}`,
  }));
}

/* ── answering ──────────────────────────────────────────────────────────── */

/** One day's answering window, "HH:MM" on a 24-hour clock; null = the desk does not answer that day. */
export type AnswerDay = { from: string; to: string } | null;
export type DeskAnswerHours = {
  /** false = any time, 24 hours. */
  limited: boolean;
  /** 0 = Sunday … 6 = Saturday. Kept while `limited` is off, so switching back brings the owner's hours back. */
  days: AnswerDay[];
};

export const DEFAULT_ANSWER_DAY: { from: string; to: string } = { from: "08:00", to: "18:00" };
export const defaultAnswerDays = (): AnswerDay[] => Array.from({ length: 7 }, () => ({ ...DEFAULT_ANSWER_DAY }));
export const DEFAULT_ANSWER_HOURS: DeskAnswerHours = { limited: false, days: defaultAnswerDays() };

/** The window runs on past midnight into the next morning (it ends at or before the time it starts). */
export const overnight = (d: { from: string; to: string }): boolean => minutesOfDay(d.to) <= minutesOfDay(d.from);

/** The stored hours read tolerantly: anything unreadable is "any time". Limited with no day left is "any time" too —
 *  a desk is never silenced by a row nobody could have meant. */
export function cleanAnswerHours(raw: unknown): DeskAnswerHours {
  const o = raw && typeof raw === "object" ? (raw as { limited?: unknown; days?: unknown }) : {};
  if (!Array.isArray(o.days) || o.days.length !== 7) return { limited: false, days: defaultAnswerDays() };
  const days: AnswerDay[] = (o.days as unknown[]).map((d) => {
    const x = d && typeof d === "object" ? (d as { from?: unknown; to?: unknown }) : null;
    return x && typeof x.from === "string" && typeof x.to === "string" && HHMM.test(x.from) && HHMM.test(x.to) ? { from: x.from, to: x.to } : null;
  });
  return { limited: o.limited === true && days.some(Boolean), days };
}

/** What the owner sent from the page, checked: the hours to save, or what to fix — in their words. */
export function checkAnswerHours(raw: unknown): { ok: true; hours: DeskAnswerHours } | { ok: false; error: string } {
  const o = raw && typeof raw === "object" ? (raw as { limited?: unknown; days?: unknown }) : {};
  if (!Array.isArray(o.days) || o.days.length !== 7) return { ok: false, error: "Check the hours, then save again." };
  const days: AnswerDay[] = [];
  for (const d of o.days as unknown[]) {
    if (d === null) {
      days.push(null);
      continue;
    }
    const x = (d && typeof d === "object" ? d : {}) as { from?: unknown; to?: unknown };
    const from = String(x.from ?? ""), to = String(x.to ?? "");
    if (!HHMM.test(from) || !HHMM.test(to)) return { ok: false, error: "Each day the desk answers needs a start and an end time." };
    days.push({ from, to });
  }
  const limited = o.limited === true;
  if (limited && !days.some(Boolean)) return { ok: false, error: "Pick at least one day — or choose Any time." };
  return { ok: true, hours: { limited, days } };
}

/** Does the desk answer at this moment, on the company's clock? */
export function deskAnswersAt(h: DeskAnswerHours, now: Date, timeZone: string): boolean {
  if (!h.limited) return true;
  const c = zoneClock(now, timeZone);
  const today = h.days[c.day];
  if (today) {
    const f = minutesOfDay(today.from), t = minutesOfDay(today.to);
    if (t > f ? c.minutes >= f && c.minutes < t : c.minutes >= f) return true;
  }
  // Yesterday's window, when it ran on past midnight.
  const before = h.days[(c.day + 6) % 7];
  return !!before && overnight(before) && c.minutes < minutesOfDay(before.to);
}

/** One day's window in words: "8 AM – 6 PM", "6 PM – 8 AM the next morning", "all day and night". */
export function answerDayWords(d: { from: string; to: string }): string {
  if (d.from === d.to) return d.from === "00:00" ? "all day and night" : `${timeWords(d.from)} – ${timeWords(d.to)} the next day`;
  return `${timeWords(d.from)} – ${timeWords(d.to)}${overnight(d) ? " the next morning" : ""}`;
}

/** The week in a line: "any time" · "Mon–Fri 8 AM – 6 PM, Sat 9 AM – 1 PM" · "every day 6 PM – 8 AM the next morning". */
export function answerHoursWords(h: DeskAnswerHours): string {
  if (!h.limited) return "any time";
  const r = runs(h.days, (a, b) => a.from === b.from && a.to === b.to);
  return r.length ? r.map((x) => `${x.days} ${answerDayWords(x.value)}`).join(", ") : "any time";
}

/* ── the automatic call to a new lead ───────────────────────────────────── */

/** `from`/`to` in minutes past midnight; `days[0]` is Sunday. */
export type LeadCallHours = { from: number; to: number; days: boolean[] };

/** What calling rules allow, and what a person's press of "Have the AI desk call" keeps to: 8 AM – 8 PM, any day. */
export const LEAD_CALL_WINDOW = { from: 8 * 60, to: 20 * 60 } as const;
/** The half hours an owner picks from. */
export const LEAD_CALL_TIMES: readonly number[] = Array.from({ length: (LEAD_CALL_WINDOW.to - LEAD_CALL_WINDOW.from) / 30 + 1 }, (_, i) => LEAD_CALL_WINDOW.from + i * 30);
/** 9 AM – 7 PM, Monday to Saturday — inside the stricter state calling-hour rules, and never a Sunday surprise. */
export const DEFAULT_LEAD_CALL_HOURS: LeadCallHours = { from: 9 * 60, to: 19 * 60, days: [false, true, true, true, true, true, true] };

/** The stored hours read tolerantly: anything unreadable, outside 8 AM – 8 PM or with no day left is the default. */
export function cleanLeadCallHours(raw: unknown): LeadCallHours {
  const o = raw && typeof raw === "object" ? (raw as { from?: unknown; to?: unknown; days?: unknown }) : {};
  const from = Number(o.from), to = Number(o.to);
  const timesOk = LEAD_CALL_TIMES.includes(from) && LEAD_CALL_TIMES.includes(to) && to > from;
  const days = Array.isArray(o.days) && o.days.length === 7 ? (o.days as unknown[]).map((d) => d === true) : null;
  return {
    from: timesOk ? from : DEFAULT_LEAD_CALL_HOURS.from,
    to: timesOk ? to : DEFAULT_LEAD_CALL_HOURS.to,
    days: days && days.some(Boolean) ? days : [...DEFAULT_LEAD_CALL_HOURS.days],
  };
}

/** What the owner sent from the page, checked: the hours to save, or what to fix. */
export function checkLeadCallHours(raw: unknown): { ok: true; hours: LeadCallHours } | { ok: false; error: string } {
  const o = raw && typeof raw === "object" ? (raw as { from?: unknown; to?: unknown; days?: unknown }) : {};
  const from = Number(o.from), to = Number(o.to);
  if (!LEAD_CALL_TIMES.includes(from) || !LEAD_CALL_TIMES.includes(to)) return { ok: false, error: "The desk calls leads between 8 AM and 8 PM — pick times inside that." };
  if (to <= from) return { ok: false, error: "The calling hours have to end after they start." };
  const days = Array.isArray(o.days) && o.days.length === 7 ? (o.days as unknown[]).map((d) => d === true) : null;
  if (!days || !days.some(Boolean)) return { ok: false, error: "Keep at least one day — or turn the switch off." };
  return { ok: true, hours: { from, to, days } };
}

/** May the desk place its automatic call at this moment, on the company's clock? */
export function inLeadCallHours(h: LeadCallHours, now: Date, timeZone: string): boolean {
  const c = zoneClock(now, timeZone);
  return h.days[c.day] === true && c.minutes >= h.from && c.minutes < h.to;
}

/** "9 AM–7 PM" and "Monday to Saturday" · "every day" · "Mon–Fri and Sun" — for the card and the trail. */
export function leadCallHoursWords(h: LeadCallHours): { hours: string; days: string } {
  const on = WEEK_ORDER.filter((d) => h.days[d]);
  const r = runs(h.days.map((d) => (d ? true : null)), () => true);
  const days =
    on.length === 7
      ? "every day"
      : r.length === 1 && on.length > 1
        ? `${DAY_NAMES[on[0]]} to ${DAY_NAMES[on[on.length - 1]]}`
        : r.length === 1
          ? `${DAY_NAMES[on[0]]}s only`
          : r.map((x) => x.days).join(", ").replace(/, ([^,]*)$/, " and $1");
  return { hours: `${minuteWords(h.from)}–${minuteWords(h.to)}`, days };
}
