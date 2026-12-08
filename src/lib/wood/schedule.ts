// WOOD STUDIO · LABOR HOURS AND ELAPSED DAYS (2026-11-20). Two different numbers, never mixed up: the labor hours a
// job costs (every person's hands-on time added up — a glue-up two people do counts twice), and the days it takes
// from the first cut to the last coat (hands-on time spread over working days, plus every wait: glue curing
// overnight, a coat drying, an epoxy layer setting — waits run day and night and on weekends, work does not).
//
// Each step is done by one person, or two when it needs two pairs of hands; a second worker does not make a step go
// twice as fast — they make the plan faster only by doing a different step at the same time (a top glue-up while the
// base is being cut). The schedule lays the steps out in the order their dependencies allow, each on the earliest
// free worker. Working days Monday to Friday from 8:00, each worker their own hours a day. Pure.

import type { Step } from "./operations";
import type { ShopProfile, Worker } from "./machines";

export type Slot = { stepId: string; workers: string[]; start: number; end: number; readyAt: number };

export type Schedule = {
  slots: Slot[];
  /** Hands-on minutes, every person counted. */
  laborMin: number;
  byWorker: Array<{ worker: Worker; minutes: number }>;
  /** From the first cut (Monday 8:00 = 0) to the end of the last step, minutes. */
  elapsedMin: number;
  waitMin: number;
  days: number;
  workDays: number;
};

const DAY = 1440;
const START = 0; // Monday 8:00

const isWorkday = (day: number) => day % 7 < 5;

/** The next moment at or after `t` when a worker with `hours` a day is at work. */
function nextOpen(t: number, hours: number): number {
  let day = Math.floor((t - START) / DAY);
  let within = t - START - day * DAY;
  for (let i = 0; i < 14; i++) {
    if (isWorkday(day) && within < hours * 60) return START + day * DAY + Math.max(0, within);
    day++;
    within = 0;
  }
  return t;
}

/** Spend `minutes` of work from `t`: when the work started, when it ended, and the days it was worked on. */
function spend(t: number, minutes: number, hours: number): { start: number; end: number; days: number[] } {
  let now = nextOpen(t, hours);
  const start = now;
  let left = minutes;
  const days: number[] = [];
  for (let guard = 0; left > 0 && guard < 400; guard++) {
    const day = Math.floor((now - START) / DAY);
    const dayEnd = START + day * DAY + hours * 60;
    const take = Math.min(left, dayEnd - now);
    if (take > 0) days.push(day);
    left -= take;
    now += take;
    if (left > 0) now = nextOpen(now, hours);
  }
  return { start, end: now, days };
}

export function schedule(steps: readonly Step[], shop: ShopProfile): Schedule {
  const workers = shop.workers.length ? shop.workers : [{ id: "w1", name: "Me", rate: null, skill: shop.skill, hoursPerDay: 8 } as Worker];
  const free = new Map(workers.map((w) => [w.id, START]));
  const done = new Map<string, Slot & { waitEnd: number }>();
  const slots: Slot[] = [];
  const pending = [...steps];
  const minutes = new Map(workers.map((w) => [w.id, 0]));
  const workDaySet = new Set<number>();
  let waitMin = 0;
  for (let guard = 0; pending.length && guard < 1000; guard++) {
    const ready = pending.filter((s) => s.after.every((a) => done.has(a)));
    if (!ready.length) {
      // a step waiting on something that never comes: run it now rather than lose it
      ready.push(pending[0]);
    }
    const readyAt = (s: Step) => s.after.reduce((a, id) => Math.max(a, done.get(id)?.waitEnd ?? START), START);
    ready.sort((a, b) => readyAt(a) - readyAt(b) || steps.indexOf(a) - steps.indexOf(b));
    const s = ready[0];
    const at = readyAt(s);
    const need = Math.min(workers.length, Math.max(1, s.people));
    const crew = [...workers].sort((a, b) => Math.max(free.get(a.id)!, at) - Math.max(free.get(b.id)!, at) || workers.indexOf(a) - workers.indexOf(b)).slice(0, need);
    const hours = Math.min(...crew.map((w) => w.hoursPerDay));
    const from = Math.max(at, ...crew.map((w) => free.get(w.id)!));
    const { start, end, days } = s.laborMin > 0 ? spend(from, s.laborMin, hours) : { start: from, end: from, days: [] as number[] };
    for (const d of days) workDaySet.add(d);
    for (const w of crew) {
      free.set(w.id, end);
      minutes.set(w.id, (minutes.get(w.id) ?? 0) + s.laborMin);
    }
    // when a two-person step found only one worker, the one does it, and the plan says so on the step (./plan)
    const slot = { stepId: s.id, workers: crew.map((w) => w.id), start, end, readyAt: at };
    slots.push(slot);
    done.set(s.id, { ...slot, waitEnd: end + s.waitMin });
    waitMin += s.waitMin;
    pending.splice(pending.indexOf(s), 1);
  }
  const elapsedMin = slots.reduce((a, x) => Math.max(a, x.end), 0);
  const laborMin = [...minutes.values()].reduce((a, b) => a + b, 0);
  return {
    slots,
    laborMin,
    byWorker: workers.map((w) => ({ worker: w, minutes: minutes.get(w.id) ?? 0 })),
    elapsedMin,
    waitMin,
    days: Math.max(1, Math.ceil(elapsedMin / DAY)),
    workDays: Math.max(1, workDaySet.size),
  };
}

/** "Tue, day 2, 10:30" for a minute of the schedule. */
export function whenWords(t: number): string {
  const day = Math.floor(t / DAY);
  const m = t - day * DAY;
  const h = 8 + Math.floor(m / 60);
  const mm = Math.round(m % 60);
  const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const hh = h % 24;
  return `${names[day % 7]}, day ${day + 1}, ${hh}:${String(mm).padStart(2, "0")}`;
}
