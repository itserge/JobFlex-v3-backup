import "server-only";
// THE LAWN SCHEDULE'S SERVER SIDE (2026-11-17 — owner: "how is this work? The scheduling. Make it more understandable …
// make smart scheduling"). Shared by the estimator's actions and the plan engine:
//   shopAt        — where the crew starts (the company's address, geocoded once and kept);
//   lawnPlans     — the running lawn plans and where their yards are;
//   jobPlace      — where a one-time job is (the estimate's address, geocoded once and kept);
//   retimeDay     — one local day's lawn stops (plan visits and one-time jobs) put in driving order from the shop;
//   placeLawnPlan — SMART PLACEMENT: a plan that just started gets its mowing weekday by where the yard is — the
//                   day of the clients nearest it when that day has room, else the lightest day — and its coming
//                   mowings move there. Nobody has to press "Sort my days" for a new client.
import { db } from "@/lib/db";
import { atLocalHour } from "@/lib/servicePlans";
import { geocodePlace } from "@/lib/maps";
import { censusGeocode } from "@/lib/hvac/publicGeo";
import { readLawnSchedule } from "./planStore";
import { bestWeekday, driveMinutes, MAX_LEG_MINUTES, nearStart, onWeekday, orderStops, type Placed } from "./routes";

export const DAY_MS = 86400000;
export const localDay = (d: Date, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
type At = { lat: number; lng: number };

export async function tzOf(organizationId: string): Promise<string> {
  const org = await db.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } });
  return org?.timezone || "America/New_York";
}

async function kept(key: string): Promise<At | null | undefined> {
  const row = await db.syncState.findUnique({ where: { key }, select: { cursor: true } }).catch(() => null);
  if (!row) return undefined;
  try {
    const p = JSON.parse(row.cursor) as { lat?: number; lng?: number };
    return Number.isFinite(p.lat) && Number.isFinite(p.lng) ? { lat: p.lat!, lng: p.lng! } : null;
  } catch {
    return undefined;
  }
}
async function geocodeKept(key: string, address: string | null | undefined): Promise<At | null> {
  const have = await kept(key);
  if (have) return have;
  const a = address?.trim();
  if (!a) return null;
  const g = (await geocodePlace(a).catch(() => null)) ?? (await censusGeocode(a).catch(() => null));
  if (!g) return null;
  const cursor = JSON.stringify({ lat: g.lat, lng: g.lng, address: a });
  await db.syncState.upsert({ where: { key }, create: { key, cursor }, update: { cursor } }).catch(() => {});
  return { lat: g.lat, lng: g.lng };
}

/** Where the crew starts: the shop's address, geocoded once and kept. */
export async function shopAt(organizationId: string): Promise<At | null> {
  const org = await db.organization.findUnique({ where: { id: organizationId }, select: { address: true } });
  return geocodeKept(`lawnshop:${organizationId}`, org?.address);
}

/** Where a one-time job is: the estimate's address, geocoded once and kept. */
export const jobPlace = (proposalId: string, address: string | null | undefined) => geocodeKept(`lawnjobplace:${proposalId}`, address);

/** A point for an address, or null (the estimator's quick estimate; a plan made without the map). */
export async function pointOf(address: string | null | undefined): Promise<At | null> {
  const a = address?.trim();
  if (!a) return null;
  const g = (await geocodePlace(a).catch(() => null)) ?? (await censusGeocode(a).catch(() => null));
  return g ? { lat: g.lat, lng: g.lng } : null;
}

export async function lawnPlans(organizationId: string) {
  const plans = await db.servicePlan.findMany({ where: { organizationId, trade: "lawn", status: "ACTIVE" }, select: { id: true, name: true, propertyAddress: true, client: { select: { name: true, phone: true } } } });
  const places = new Map<string, At | null>();
  for (const p of plans) places.set(p.id, (await readLawnSchedule(p.id))?.place ?? null);
  return { plans, places };
}

/** The lawn stops of one local day: the running plans' visits, and the one-time lawn jobs put on that day. */
export async function dayStops(organizationId: string, from: Date, to: Date) {
  const [visits, jobs] = await Promise.all([
    db.servicePlanVisit.findMany({
      where: { organizationId, status: "SCHEDULED", plan: { trade: "lawn", status: "ACTIVE" }, appointment: { startsAt: { gte: from, lt: to }, status: { not: "CANCELED" } } },
      select: { id: true, planId: true, label: true, appointment: { select: { id: true, startsAt: true, endsAt: true } } },
    }),
    db.appointment.findMany({
      where: { organizationId, startsAt: { gte: from, lt: to }, status: "SCHEDULED", proposal: { trade: "lawn" }, planVisit: null },
      select: { id: true, startsAt: true, endsAt: true, title: true, proposal: { select: { id: true, address: true, title: true, client: { select: { name: true, phone: true } } } } },
    }),
  ]);
  return { visits, jobs };
}

/** Re-time one local day's lawn stops along their route: the first ON SITE at `startHour` (the shop decides the order,
 *  not the clock — and a shop nowhere near the stops decides nothing), each after the last plus the drive, a leg never
 *  counted longer than two hours. Stops with no known place keep their order at the day's end. */
export async function retimeDay(organizationId: string, date: string, tz: string, shop: At | null, places: Map<string, At | null>, startHour: number) {
  const from = atLocalHour(new Date(`${date}T00:00:00Z`), 0, tz);
  const { visits, jobs } = await dayStops(organizationId, from, new Date(from.getTime() + DAY_MS));
  type S = { id: string; at: At; minutes: number; appointmentId: string; visitId: string | null };
  const located: S[] = [];
  const loose: Array<Omit<S, "at">> = [];
  const mins = (a: { startsAt: Date; endsAt: Date }) => Math.max(5, Math.round((a.endsAt.getTime() - a.startsAt.getTime()) / 60000));
  for (const v of visits) {
    if (!v.appointment) continue;
    const at = places.get(v.planId) ?? null;
    const s = { id: v.id, minutes: mins(v.appointment), appointmentId: v.appointment.id, visitId: v.id };
    if (at) located.push({ ...s, at });
    else loose.push(s);
  }
  for (const j of jobs) {
    const at = j.proposal ? await jobPlace(j.proposal.id, j.proposal.address) : null;
    const s = { id: j.id, minutes: mins(j), appointmentId: j.id, visitId: null };
    if (at) located.push({ ...s, at });
    else loose.push(s);
  }
  const { order } = orderStops(nearStart(shop, located), located);
  let t = atLocalHour(new Date(`${date}T00:00:00Z`), startHour, tz).getTime();
  let prev: At | null = null;
  const put = async (s: Omit<S, "at">) => {
    const start = new Date(t);
    const end = new Date(t + s.minutes * 60000);
    await db.appointment.update({ where: { id: s.appointmentId }, data: { startsAt: start, endsAt: end } });
    if (s.visitId) await db.servicePlanVisit.update({ where: { id: s.visitId }, data: { dueAt: start } });
    t = end.getTime();
  };
  for (const s of order) {
    if (prev) t += Math.min(MAX_LEG_MINUTES, driveMinutes(prev, s.at)) * 60000;
    prev = s.at;
    await put(s);
  }
  for (const s of loose) await put(s);
}

/** A local date's weekday, Monday 1 … Sunday 7. */
const weekdayOf = (d: Date, tz: string) => {
  const n = new Date(`${localDay(d, tz)}T00:00:00Z`).getUTCDay();
  return n === 0 ? 7 : n;
};

/** SMART PLACEMENT (see the head). Returns the weekday it chose and why, or null when there was nothing to place. */
export async function placeLawnPlan(planId: string, opts: { days?: number; startHour?: number } = {}): Promise<{ weekday: number; why: "near" | "light" | "first"; near: number; moved: number } | null> {
  const plan = await db.servicePlan.findUnique({ where: { id: planId }, select: { id: true, organizationId: true, trade: true, status: true } });
  if (!plan || plan.trade !== "lawn" || plan.status !== "ACTIVE") return null;
  const startHour = opts.startHour ?? 8;
  const tz = await tzOf(plan.organizationId);
  const { plans, places } = await lawnPlans(plan.organizationId);
  const now = new Date();
  const mows = await db.servicePlanVisit.findMany({
    where: { planId: { in: plans.map((p) => p.id) }, status: "SCHEDULED", dueAt: { gt: now }, label: { startsWith: "Mow" } },
    select: { id: true, planId: true, appointment: { select: { id: true, startsAt: true, endsAt: true } } },
  });
  const mine = mows.filter((v) => v.planId === planId && v.appointment);
  if (!mine.length) return null;
  // Every other yard's day: the weekday most of its coming mowings fall on.
  const others: Placed[] = [];
  for (const p of plans) {
    const at = places.get(p.id);
    if (p.id === planId || !at) continue;
    const its = mows.filter((v) => v.planId === p.id && v.appointment);
    if (!its.length) continue;
    const tally = new Map<number, number>();
    for (const v of its) tally.set(weekdayOf(v.appointment!.startsAt, tz), (tally.get(weekdayOf(v.appointment!.startsAt, tz)) ?? 0) + 1);
    const weekday = [...tally.entries()].sort((a, b) => b[1] - a[1])[0][0];
    others.push({ at, weekday, minutes: Math.round((its[0].appointment!.endsAt.getTime() - its[0].appointment!.startsAt.getTime()) / 60000) });
  }
  const minutes = Math.round((mine[0].appointment!.endsAt.getTime() - mine[0].appointment!.startsAt.getTime()) / 60000);
  const best = bestWeekday({ at: places.get(planId) ?? null, minutes }, others, { days: opts.days ?? 5 });
  const touched = new Set<string>();
  let moved = 0;
  for (const v of mine) {
    const a = v.appointment!;
    let target = onWeekday(new Date(`${localDay(a.startsAt, tz)}T00:00:00Z`), best.weekday);
    if (target.getTime() < now.getTime() - DAY_MS) target = new Date(target.getTime() + 7 * DAY_MS);
    const date = target.toISOString().slice(0, 10);
    if (localDay(a.startsAt, tz) !== date) moved++;
    const start = atLocalHour(target, startHour, tz);
    await db.appointment.update({ where: { id: a.id }, data: { startsAt: start, endsAt: new Date(start.getTime() + (a.endsAt.getTime() - a.startsAt.getTime())) } });
    await db.servicePlanVisit.update({ where: { id: v.id }, data: { dueAt: start } });
    touched.add(date);
  }
  // Only the days where another stop already is need their order worked out again.
  const shop = await shopAt(plan.organizationId);
  if (others.length) for (const date of touched) await retimeDay(plan.organizationId, date, tz, shop, places, startHour);
  return { ...best, moved };
}
