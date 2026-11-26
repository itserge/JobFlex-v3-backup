// THE REVENUE CHART'S DAYS (2026-11-26, owner: "why in admin revenue page are not updating"). Admin → Revenue had shown
// the read of Nov 22 for four days: every read after it went quiet right after the bill previews, where this loop ran
// inside lib/revenue-server. For each day of history it went through every payment twice, and for each payment it
// built a new date formatter (about 28 µs each) — payments × days × 2, all in one stretch that never let the read's
// own marks be written. Now each payment's date is worked out once, the days add up as they go, and the history is
// capped at ten years. Same points, day for day (qa/tests/logic/revenue-points.check.ts holds it to the old loop).

import { revenueDate, type RevenuePoint } from "./revenue-contract";

export type PointsInput = {
  /** The read's moment (seconds) and its Pacific day. */
  now: number;
  today: string;
  /** Today's MRR and everything collected so far (cents). */
  mrr: number;
  collected: number;
  movements: ReadonlyArray<{ at: number; amount: number }>;
  coverage: ReadonlyArray<{ start: number; end: number; amount: number }>;
  future: ReadonlyArray<{ at: number; mrrDelta: number; cash: number }>;
  /** The forecast's last moment (seconds). */
  horizon: number;
};

/** The longest history drawn: ten years and the forecast's month. A date older than that can only be a wrong one. */
export const MAX_DAYS = 3700;
const DAY_MS = 86_400_000;
const PT_OFFSET = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", timeZoneName: "shortOffset" });
const nextDay = (day: string) => new Date(Date.parse(day + "T12:00:00Z") + DAY_MS).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / DAY_MS);

/** One point a day from the first payment (or paid period) to the forecast's end; `cappedFrom` when the history was
 *  cut to MAX_DAYS. */
export function revenuePoints(input: PointsInput): { points: RevenuePoint[]; cappedFrom?: string } {
  const { now, today, mrr, collected, coverage, horizon } = input;
  const movements = input.movements.filter((m) => Number.isFinite(m.at) && Number.isFinite(m.amount));
  const future = input.future.filter((e) => Number.isFinite(e.at));
  let first = now;
  for (const m of movements) if (m.at < first) first = m.at;
  for (const c of coverage) if (Number.isFinite(c.start) && c.start < first) first = c.start;
  const endDay = revenueDate(horizon);
  let startDay = revenueDate(first);
  let cappedFrom: string | undefined;
  if (daysBetween(startDay, endDay) > MAX_DAYS) {
    cappedFrom = startDay;
    startDay = new Date(Date.parse(endDay + "T12:00:00Z") - MAX_DAYS * DAY_MS).toISOString().slice(0, 10);
  }
  // Each payment's Pacific day, once; what came in before the first day drawn is already in the running total.
  const byDay = new Map<string, number>();
  let running = 0;
  for (const m of movements) {
    const d = revenueDate(m.at);
    if (d < startDay) running += m.amount;
    else byDay.set(d, (byDay.get(d) ?? 0) + m.amount);
  }
  const points: RevenuePoint[] = [];
  // Date labels are Pacific. Each historical point samples the end of that Pacific calendar day (offset is resolved
  // for DST, never host timezone).
  for (let day = startDay, guard = 0; day <= endDay && guard <= MAX_DAYS + 2; day = nextDay(day), guard++) {
    const offset = PT_OFFSET.formatToParts(new Date(day + "T20:00:00Z")).find((p) => p.type === "timeZoneName")?.value;
    const hours = Number(offset?.replace("GMT", "") || -8);
    const end = Date.parse(day + "T23:59:59Z") / 1000 - hours * 3600;
    const actual = day <= today, current = day === today;
    const at = current ? now : end;
    const daily = byDay.get(day) ?? 0;
    if (actual) running += daily;
    const histMrr = current ? mrr : actual ? coverage.reduce((a, c) => (c.start <= at && c.end > at ? a + c.amount : a), 0) : 0;
    let mrrDelta = 0, cashIn = 0;
    if (!actual || current) for (const e of future) if (e.at <= at) { mrrDelta += e.mrrDelta; cashIn += e.cash; }
    const projected = mrr + mrrDelta;
    const cash = collected + cashIn;
    points.push({
      date: day,
      mrr: actual ? Math.round(histMrr) : null,
      arr: actual ? Math.round(histMrr * 12) : null,
      collected: actual ? running : null,
      daily: actual ? daily : null,
      forecastMrr: !actual || current ? Math.round(projected) : null,
      forecastArr: !actual || current ? Math.round(projected * 12) : null,
      forecastCollected: !actual || current ? cash : null,
    });
  }
  return cappedFrom ? { points, cappedFrom } : { points };
}
