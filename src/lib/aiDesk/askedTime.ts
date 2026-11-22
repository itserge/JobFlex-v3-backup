// "CAN YOU DO THURSDAY AT 2?" — the desk checks the very time a caller asks for (owner, 2026-11-21, after hearing
// another company's desk do it: "if our AI desk work like this, that's the way I want it"). Until now the desk could
// only read out the first two open times of each day, so a caller who named their own time was told what the list had
// and nothing about what they asked. Pure: the day and the hour out of the caller's words, and the pick from the
// calendar's open times — lib/aiDesk/liveCall checkTime reads the calendar and calls this.
import { zonedParts } from "@/lib/booking";

export type AskedSlot = { startsAt: Date; endsAt: Date; userId?: string | null };
export type AskedDay = { day: string; weekday: string; slots: AskedSlot[] };
export type DayPart = "morning" | "afternoon" | "evening";

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"] as const;
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => {
  // Through UTC so "the 31st of a 30-day month" rolls forward instead of naming a day that does not exist.
  const t = new Date(Date.UTC(y, m - 1, d));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
};
export const addDays = (day: string, n: number): string => {
  const [y, m, d] = day.split("-").map(Number);
  return ymd(y, m, d + n);
};
const dowOf = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

/**
 * The day a caller asked for, as the shop's calendar date. Takes what a voice model hands over: "2026-11-26",
 * "thursday", "next thursday", "tomorrow", "today", "november 26", "11/26", "the 26th". A weekday is its next coming
 * date — today counts ("Thursday" said on a Thursday morning is today; `checkTime` moves on a week when today has
 * nothing left) — and "next thursday" said on a Thursday is a week out. Null when no day can be read: the desk asks.
 */
export function askedDay(words: string | null | undefined, today: string): string | null {
  const w = String(words ?? "").toLowerCase().replace(/[.,]/g, " ").replace(/\s+/g, " ").trim();
  if (!w) return null;
  if (/\btoday\b|\btonight\b|\bthis (?:morning|afternoon|evening)\b/.test(w)) return today;
  if (/\bday after tomorrow\b/.test(w)) return addDays(today, 2);
  if (/\btomorrow\b/.test(w)) return addDays(today, 1);
  const [ty, tm, td] = today.split("-").map(Number);
  // "thursday", "thu", "thur", "thurs" — any start of the weekday's name from three letters on.
  const tokens = w.split(/[^a-z]+/).filter((t) => t.length >= 3);
  const wd = WEEKDAYS.findIndex((d) => tokens.some((t) => d.startsWith(t)));
  let byWeekday: string | null = null;
  if (wd >= 0) {
    const ahead = (wd - dowOf(today) + 7) % 7;
    // "next thursday" on a Thursday is a week out; otherwise the nearest one coming.
    byWeekday = addDays(today, ahead === 0 && /\bnext\b/.test(w) ? 7 : ahead);
  }
  let byDate: string | null = null;
  const iso = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(w);
  if (iso) byDate = ymd(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  // "november 26", "nov 26th", "26 november"
  const mon = byDate ? null : new RegExp(`\\b(${MONTHS.map((m) => `${m}|${m.slice(0, 3)}`).join("|")})\\b`).exec(w);
  if (mon) {
    const m = MONTHS.findIndex((x) => x.startsWith(mon[1].slice(0, 3))) + 1;
    const dm = /\b(\d{1,2})(?:st|nd|rd|th)?\b/.exec(w.replace(mon[0], " "));
    const d = dm ? Number(dm[1]) : 0;
    if (d >= 1 && d <= 31) {
      const thisYear = ymd(ty, m, d);
      byDate = thisYear >= today ? thisYear : ymd(ty + 1, m, d);
    }
  }
  const slash = byDate ? null : /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(w);
  if (slash) {
    const m = Number(slash[1]);
    const d = Number(slash[2]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const y = slash[3] ? (Number(slash[3]) < 100 ? 2000 + Number(slash[3]) : Number(slash[3])) : ty;
      const day = ymd(y, m, d);
      byDate = slash[3] || day >= today ? day : ymd(ty + 1, m, d);
    }
  }
  // "the 26th", "on the 3rd" — this month, or the next when that day has passed.
  const nth = byDate ? null : /\b(\d{1,2})(?:st|nd|rd|th)\b/.exec(w);
  if (nth) {
    const d = Number(nth[1]);
    if (d >= 1 && d <= 31) byDate = d >= td ? ymd(ty, tm, d) : ymd(ty, tm + 1, d);
  }
  // A weekday AND a date that do not agree ("Thursday the 25th" when Thursday is the 26th): the caller said the
  // weekday; the date is somebody's arithmetic. The weekday stands.
  if (byDate && byWeekday && dowOf(byDate) !== wd) return byWeekday;
  return byDate ?? byWeekday;
}

/**
 * The hour a caller asked for, in minutes after midnight: "14:00", "2pm", "2:30 p.m.", "2 o'clock", "noon", "half past
 * two". A bare small number is taken the way a visit is booked — "at 2" is 2 PM, "at 9" is 9 AM (1–6 → afternoon).
 * Null when no hour was named (a part of the day, or nothing).
 */
export function askedMinutes(words: string | null | undefined): number | null {
  const w = String(words ?? "").toLowerCase().replace(/\./g, "").replace(/\s+/g, " ").trim();
  if (!w) return null;
  if (/\bnoon\b|\bmidday\b/.test(w)) return 12 * 60;
  const m = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)?\b/.exec(w.replace(/\bo'?clock\b/g, ""));
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : /\bhalf past\b/.test(w) ? 30 : /\bquarter past\b/.test(w) ? 15 : 0;
  if (h > 23 || min > 59) return null;
  const mer = m[3]?.[0] ?? (/\b(?:in the )?(?:afternoon|evening)\b|\btonight\b/.test(w) ? "p" : /\bmorning\b/.test(w) ? "a" : null);
  if (mer === "p" && h < 12) h += 12;
  else if (mer === "a" && h === 12) h = 0;
  // No am/pm and no ":" — a clock hour said aloud: 1–6 are the afternoon's, 7–11 the morning's.
  else if (!mer && !m[2] && h >= 1 && h <= 6) h += 12;
  // "14:00" stays; "2:30" with no am/pm is the afternoon too.
  else if (!mer && m[2] && h >= 1 && h <= 6) h += 12;
  return h * 60 + min;
}

export function askedPart(words: string | null | undefined): DayPart | null {
  const w = String(words ?? "").toLowerCase();
  if (/\bmorning\b|\bbefore noon\b|\bearly\b/.test(w)) return "morning";
  if (/\bafternoon\b|\bafter lunch\b|\bafter noon\b/.test(w)) return "afternoon";
  if (/\bevening\b|\bafter work\b|\btonight\b|\blate\b/.test(w)) return "evening";
  return null;
}

/** The middle of a part of the day, in minutes — what "the afternoon" is nearest to. */
const PART: Record<DayPart, { from: number; to: number; mid: number }> = {
  morning: { from: 0, to: 12 * 60, mid: 9 * 60 + 30 },
  afternoon: { from: 12 * 60, to: 17 * 60, mid: 14 * 60 + 30 },
  evening: { from: 17 * 60, to: 24 * 60, mid: 18 * 60 },
};

export type AskedPick<S extends AskedSlot> = {
  /** The asked day has this exact start open. */
  exact: S | null;
  /** When not exact: the open times to offer instead, nearest first (the same day's, else the nearest days'). */
  nearest: S[];
  /** The asked day has anything open at all. */
  dayOpen: boolean;
};

/**
 * The asked time against the calendar's open times. An hour: that exact start, else the same day's nearest starts.
 * A part of the day: that day's times inside it. A day alone: its first times. A day with nothing open: the nearest
 * days' first times, the closest day first — so the desk says "Wednesday is full; I have Thursday at 8" in one breath.
 */
export function pickAsked<S extends AskedSlot>(days: ReadonlyArray<{ day: string; slots: S[] }>, asked: { day: string; minutes: number | null; part: DayPart | null }, timeZone: string, max = 3): AskedPick<S> {
  const minutesOf = (s: S) => {
    const p = zonedParts(s.startsAt, timeZone);
    return p.h * 60 + p.min;
  };
  const day = days.find((d) => d.day === asked.day);
  const slots = day?.slots ?? [];
  if (slots.length) {
    if (asked.minutes !== null) {
      const want = asked.minutes;
      const exact = slots.find((s) => minutesOf(s) === want) ?? null;
      if (exact) return { exact, nearest: [], dayOpen: true };
      const nearest = [...slots].sort((a, b) => Math.abs(minutesOf(a) - want) - Math.abs(minutesOf(b) - want) || minutesOf(a) - minutesOf(b)).slice(0, max);
      return { exact: null, nearest: nearest.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime()), dayOpen: true };
    }
    if (asked.part) {
      const part = PART[asked.part];
      const inside = slots.filter((s) => minutesOf(s) >= part.from && minutesOf(s) < part.to);
      if (inside.length) return { exact: null, nearest: spread(inside, max), dayOpen: true };
      const near = [...slots].sort((a, b) => Math.abs(minutesOf(a) - part.mid) - Math.abs(minutesOf(b) - part.mid)).slice(0, max);
      return { exact: null, nearest: near.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime()), dayOpen: true };
    }
    return { exact: null, nearest: spread(slots, max), dayOpen: true };
  }
  // Nothing that day: the days around it, the closest first (a later day wins a tie — nobody wants "earlier" by default).
  const dist = (d: string) => Math.abs((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${asked.day}T00:00:00Z`)) / 86400000);
  const around = days.filter((d) => d.slots.length).sort((a, b) => dist(a.day) - dist(b.day) || (a.day > b.day ? -1 : 1));
  const want = asked.minutes ?? (asked.part ? PART[asked.part].mid : null);
  const nearest: S[] = [];
  for (const d of around) {
    const best = want === null ? d.slots[0] : [...d.slots].sort((a, b) => Math.abs(minutesOf(a) - want) - Math.abs(minutesOf(b) - want))[0];
    if (best) nearest.push(best);
    if (nearest.length >= Math.min(max, 2)) break;
  }
  return { exact: null, nearest, dayOpen: false };
}

/** A few times across a list — the first, the last and the middle — not three in a row at eight in the morning. */
function spread<S>(list: S[], max: number): S[] {
  if (list.length <= max) return list;
  if (max <= 1) return [list[0]];
  const out: S[] = [];
  for (let i = 0; i < max; i++) out.push(list[Math.round((i * (list.length - 1)) / (max - 1))]);
  return Array.from(new Set(out));
}

/** "Thursday, November 26" / "Thursday, November 26 at 2:00 PM" / "…in the afternoon" — what the desk says back. */
export function askedWords(asked: { day: string; minutes: number | null; part: DayPart | null }): string {
  const [y, m, d] = asked.day.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d, 12));
  const day = date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
  if (asked.minutes !== null) {
    const h = Math.floor(asked.minutes / 60);
    const min = asked.minutes % 60;
    return `${day} at ${((h + 11) % 12) + 1}:${pad(min)} ${h < 12 ? "AM" : "PM"}`;
  }
  return asked.part ? `${day} in the ${asked.part}` : day;
}
