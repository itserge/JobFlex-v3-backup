// THE COMPANY'S CLOCK AND THE CLOCK OF THE DEVICE LOOKING AT IT (2026-11-25).
//
// The AI desk tells callers times on the company's clock (Organization.timezone) and books by it. The calendar draws
// every visit on the clock of the device that is looking. A company still on the zone it was born with (Eastern),
// looked at from a Pacific computer: the desk said "10:00 AM to 12:00 PM", the calendar showed 7:00 AM (the AI desk
// audit of 2026-11-24, "Visit time"). Nothing was booked wrong twice — two clocks were read as one.
//
// Pure: what the two clocks are, how far apart, and what to tell the person. The browser gives the device's zone;
// the server says whether anyone ever chose the company's (lib/companyClockServer).

/** Minutes east of UTC on that zone's clock at that instant. An unreadable zone reads as UTC. */
export function offsetMinutes(tz: string, at: Date = new Date()): number {
  try {
    const dtf = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
    const p = Object.fromEntries(dtf.formatToParts(at).map((x) => [x.type, x.value])) as Record<string, string>;
    const wall = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, 0);
    return Math.round((wall - Math.floor(at.getTime() / 60_000) * 60_000) / 60_000);
  } catch {
    return 0;
  }
}

const HALF_YEAR_MS = 182 * 86_400_000;

/** One clock all year: the same offset today and half a year on (Phoenix and Denver agree only in winter). */
export function sameClock(a: string, b: string, at: Date = new Date()): boolean {
  if (a === b) return true;
  const later = new Date(at.getTime() + HALF_YEAR_MS);
  return offsetMinutes(a, at) === offsetMinutes(b, at) && offsetMinutes(a, later) === offsetMinutes(b, later);
}

// As a contractor says it. British Columbia by name, as on the desk's list (lib/aiDesk/shared US_TIMEZONES).
const SAID: Record<string, string> = {
  "America/New_York": "Eastern",
  "America/Detroit": "Eastern",
  "America/Toronto": "Eastern",
  "America/Chicago": "Central",
  "America/Denver": "Mountain",
  "America/Boise": "Mountain",
  "America/Edmonton": "Mountain",
  "America/Phoenix": "Arizona",
  "America/Los_Angeles": "Pacific",
  "America/Vancouver": "British Columbia",
  "America/Anchorage": "Alaska",
  "Pacific/Honolulu": "Hawaii",
};

/** "Pacific time", "Eastern time" — the zone's everyday name; a zone off the list by the browser's own name for it. */
export function zoneName(tz: string): string {
  if (SAID[tz]) return `${SAID[tz]} time`;
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longGeneric" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value;
    if (part) return part.replace(/\bTime\b/, "time");
  } catch {
    /* an older browser, or a zone it does not know */
  }
  return tz.replace(/_/g, " ");
}

/** "3 hours ahead of", "1 hour behind", "30 minutes ahead of" — the company's clock against the device's. "" = level. */
export function gapWords(company: string, device: string, at: Date = new Date()): string {
  const minutes = offsetMinutes(company, at) - offsetMinutes(device, at);
  if (!minutes) return "";
  const abs = Math.abs(minutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  const size = [h ? `${h} hour${h === 1 ? "" : "s"}` : "", m ? `${m} minutes` : ""].filter(Boolean).join(" ");
  return `${size} ${minutes > 0 ? "ahead of" : "behind"}`;
}

/** The instant when that zone's clock reads y-m-d h:min (read twice: the day the clocks change, the first guess sits
 *  on the other side of the change — lib/booking zonedInstant, kept here so this file stands alone in the browser). */
export function wallInstant(y: number, m: number, d: number, h: number, min: number, tz: string): Date {
  const want = Date.UTC(y, m - 1, d, h, min, 0);
  const first = want - offsetMinutes(tz, new Date(want)) * 60_000;
  return new Date(want - offsetMinutes(tz, new Date(first)) * 60_000);
}

/** That instant's reading on a zone's clock, as numbers. */
export function wallParts(at: Date, tz: string): { y: number; m: number; d: number; h: number; min: number } {
  const t = new Date(at.getTime() + offsetMinutes(tz, at) * 60_000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), h: t.getUTCHours(), min: t.getUTCMinutes() };
}

/**
 * The same reading on another clock: a visit told to a caller as "Tuesday, 10:00 AM" on the old clock, moved so the
 * new clock reads Tuesday, 10:00 AM (a company that fixes its zone — the caller was told the reading, not the instant).
 */
export function sameWallTime(at: Date, from: string, to: string): Date {
  if (from === to) return new Date(at.getTime());
  const p = wallParts(at, from);
  return wallInstant(p.y, p.m, p.d, p.h, p.min, to);
}

const hourWords = (at: Date, tz: string): string => {
  try {
    return at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz });
  } catch {
    return at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  }
};

/**
 * A day's working window on a company's clock (audit brief 05, CAL-001, 2026-11-30): "drop a job on a day" books
 * 9:00–14:00 — and those hours were set with the server's own clock (UTC on the live site), so the visit landed at
 * 1:00–6:00 AM in California. A bare "YYYY-MM-DD" is that day; an instant is the day it falls on on the company's
 * clock. Null for anything unreadable.
 */
export function companyDayWindow(dayOrInstant: string, tz: string, fromHour = 9, toHour = 14): { startsAt: Date; endsAt: Date; day: string } | null {
  const raw = (dayOrInstant ?? "").trim();
  const bare = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  let y: number, m: number, d: number;
  if (bare) {
    [y, m, d] = [Number(bare[1]), Number(bare[2]), Number(bare[3])];
    const check = new Date(Date.UTC(y, m - 1, d));
    if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  } else {
    const at = new Date(raw);
    if (!raw || Number.isNaN(at.getTime())) return null;
    ({ y, m, d } = wallParts(at, tz));
  }
  const day = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return { startsAt: wallInstant(y, m, d, fromHour, 0, tz), endsAt: wallInstant(y, m, d, toHour, 0, tz), day };
}

/** "Tue, Nov 24 · 10:00 AM" on a zone's clock. */
export function dayTimeWords(at: Date, tz: string): string {
  try {
    return `${at.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: tz })} · ${hourWords(at, tz)}`;
  } catch {
    return at.toISOString();
  }
}

/**
 * What to tell the person looking, or null when the two clocks are one.
 *   ask   nobody ever chose the company's zone and nothing backs it (the server's `ask`): which clock is right?
 *   info  the company's zone is chosen, the device is elsewhere (an owner travelling, an office in another state):
 *         only say whose clock the screen is on.
 * `said` / `shows`: a visit the desk books for 10:00 AM on the company's clock, as this device draws it.
 */
export type ClockNotice = { kind: "ask" | "info"; company: string; device: string; gap: string; said: string; shows: string };

export function clockNotice(input: { company: string; device: string | null | undefined; ask: boolean; at?: Date }): ClockNotice | null {
  const at = input.at ?? new Date();
  const device = (input.device ?? "").trim();
  if (!device || !input.company || sameClock(input.company, device, at)) return null;
  const today = wallParts(at, input.company);
  const ten = wallInstant(today.y, today.m, today.d, 10, 0, input.company);
  return { kind: input.ask ? "ask" : "info", company: zoneName(input.company), device: zoneName(device), gap: gapWords(input.company, device, at), said: hourWords(ten, input.company), shows: hourWords(ten, device) };
}

/** The device's own zone, as the browser names it; null on the server or in a browser that will not say. */
export function deviceZone(): string | null {
  try {
    return typeof Intl === "undefined" ? null : Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

/** A visit booked on the old clock, for the "move them" list: what the caller was told, and what the calendar reads now. */
export type OldClockVisit = { id: string; who: string; what: string; told: string; now: string };

/** What the notice is given (components/v3/company-clock): the company's zone; `ask` — nobody chose it and nothing
 *  backs it; `pending` — the visits booked on the clock before the last change, not yet moved or left. */
export type CompanyClockView = { zone: string; ask: boolean; pending: OldClockVisit[] };
