import "server-only";

// THE COMPANY'S CLOCK, SERVER SIDE (2026-11-25; the rules are in lib/companyClock).
//
// A company's zone (Organization.timezone) starts as Eastern and follows its address or phone while nobody has chosen
// one (lib/usTimezone, lib/orgTimezoneSweep). What was never kept: that a PERSON chose it. So a shop that answered
// "keep Eastern" could be moved again by its address, and a shop nobody asked had no way to be asked. The choice is one
// SyncState row — `orgclock:<org>` — with the zone before it, so the visits booked on the old clock can be put back
// on the reading their callers were told. No schema change.

import { db } from "@/lib/db";
import { DEFAULT_TIMEZONE, timezoneFor } from "@/lib/usTimezone";
import { dayTimeWords, sameWallTime, type CompanyClockView, type OldClockVisit } from "@/lib/companyClock";

const key = (organizationId: string) => `orgclock:${organizationId}`;

/** `previous`: the zone before a change (null when the person kept what was there). `movedAt`: the visits booked on
 *  the old clock were put on the new one — once. */
export type ClockChoice = { zone: string; at: string; by: string | null; previous: string | null; movedAt: string | null };

function parse(json: string | null | undefined): ClockChoice | null {
  if (!json) return null;
  try {
    const o = JSON.parse(json) as Partial<ClockChoice>;
    if (typeof o.zone !== "string" || !o.zone || typeof o.at !== "string") return null;
    return { zone: o.zone, at: o.at, by: typeof o.by === "string" ? o.by : null, previous: typeof o.previous === "string" && o.previous ? o.previous : null, movedAt: typeof o.movedAt === "string" ? o.movedAt : null };
  } catch {
    return null;
  }
}

export async function readClockChoice(organizationId: string): Promise<ClockChoice | null> {
  const row = await db.syncState.findUnique({ where: { key: key(organizationId) }, select: { cursor: true } }).catch(() => null);
  return parse(row?.cursor);
}

/**
 * Nobody chose this zone and nothing says it is right: still the zone every company starts on, no person's choice on
 * file, and the address and the phone do not point to it. Only then is a person asked which clock is right — a zone a
 * person picked, or one the address gave, is never questioned because a laptop is somewhere else.
 */
export function clockUnsure(org: { timezone: string | null; address?: string | null; phone?: string | null }, choice: ClockChoice | null): boolean {
  const zone = org.timezone || DEFAULT_TIMEZONE;
  if (zone !== DEFAULT_TIMEZONE) return false;
  if (choice?.zone === zone) return false;
  return timezoneFor({ address: org.address, phone: org.phone }) !== zone;
}

/** The company's zone, and whether to ask about it (`ask` — see clockUnsure). */
export async function companyClock(organizationId: string): Promise<{ zone: string; ask: boolean }> {
  const [org, choice] = await Promise.all([
    db.organization.findUnique({ where: { id: organizationId }, select: { timezone: true, address: true, phone: true } }).catch(() => null),
    readClockChoice(organizationId),
  ]);
  const zone = org?.timezone || DEFAULT_TIMEZONE;
  return { zone, ask: org ? clockUnsure(org, choice) : false };
}

const SECOND_PICK_MS = 86_400_000;

/**
 * A person chose the company's zone (picked another, or kept the one there). `previous` only when it changed.
 * A second pick within a day of a change whose visits were not moved yet (the wrong row of the list, picked again)
 * keeps the first change's zone and time: the visits waiting were booked on THAT clock, not on the slip in between.
 */
export async function chooseCompanyClock(organizationId: string, zone: string, by: string | null, previous: string | null, now = new Date()): Promise<void> {
  const earlier = await readClockChoice(organizationId);
  const pending = earlier?.previous && !earlier.movedAt && now.getTime() - Date.parse(earlier.at) < SECOND_PICK_MS ? earlier : null;
  const from = pending && previous && previous !== zone ? pending.previous : previous;
  const choice: ClockChoice = { zone, at: pending && from === pending.previous ? pending.at : now.toISOString(), by, previous: from && from !== zone ? from : null, movedAt: null };
  await db.syncState.upsert({ where: { key: key(organizationId) }, create: { key: key(organizationId), cursor: JSON.stringify(choice) }, update: { cursor: JSON.stringify(choice) } });
}

/** The companies (of these) whose zone a person chose — the address never moves those (lib/orgTimezoneSweep). */
export async function clockChosenAmong(organizationIds: string[]): Promise<Set<string>> {
  if (!organizationIds.length) return new Set();
  const rows = await db.syncState.findMany({ where: { key: { in: organizationIds.map(key) } }, select: { key: true } }).catch(() => []);
  return new Set(rows.map((r) => r.key.slice("orgclock:".length)));
}

const MOVE_WINDOW_MS = 30 * 86_400_000;

type OldClockRow = { bookingId: string; appointmentId: string; startsAt: Date; endsAt: Date; to: Date; who: string; what: string };

/**
 * The visits still ahead that were booked — by the AI desk, the booking page or SmartBook — while the company was on
 * its old zone: their callers were told the old clock's reading. Not the ones a person has since moved on the
 * calendar (the visit no longer sits where it was booked), nor one rescheduled after the change.
 */
async function oldClockRows(organizationId: string, now: Date): Promise<{ choice: ClockChoice; rows: OldClockRow[] } | null> {
  const [org, choice] = await Promise.all([db.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } }).catch(() => null), readClockChoice(organizationId)]);
  if (!org || !choice?.previous || choice.movedAt || choice.zone !== (org.timezone || DEFAULT_TIMEZONE)) return null;
  const changedAt = new Date(choice.at);
  if (!Number.isFinite(changedAt.getTime()) || now.getTime() - changedAt.getTime() > MOVE_WINDOW_MS) return null;
  const bookings = await db.booking.findMany({
    where: { organizationId, status: { in: ["BOOKED", "RESCHEDULED"] }, startsAt: { gt: now }, createdAt: { lt: changedAt }, appointmentId: { not: null } },
    orderBy: { startsAt: "asc" },
    take: 200,
    select: { id: true, name: true, serviceLabel: true, status: true, startsAt: true, endsAt: true, updatedAt: true, appointmentId: true, appointment: { select: { startsAt: true, status: true } } },
  });
  const rows: OldClockRow[] = [];
  for (const b of bookings) {
    if (!b.appointmentId || !b.appointment || b.appointment.status === "CANCELED") continue;
    if (b.status === "RESCHEDULED" && b.updatedAt >= changedAt) continue;
    if (b.appointment.startsAt.getTime() !== b.startsAt.getTime()) continue;
    const to = sameWallTime(b.startsAt, choice.previous, choice.zone);
    if (to.getTime() === b.startsAt.getTime()) continue;
    rows.push({ bookingId: b.id, appointmentId: b.appointmentId, startsAt: b.startsAt, endsAt: b.endsAt, to, who: b.name, what: b.serviceLabel });
  }
  return { choice, rows };
}

export async function visitsOnOldClock(organizationId: string, now = new Date()): Promise<{ from: string; to: string; visits: OldClockVisit[] } | null> {
  const found = await oldClockRows(organizationId, now);
  if (!found?.rows.length) return null;
  const { choice, rows } = found;
  return { from: choice.previous!, to: choice.zone, visits: rows.map((r) => ({ id: r.bookingId, who: r.who, what: r.what, told: dayTimeWords(r.startsAt, choice.previous!), now: dayTimeWords(r.startsAt, choice.zone) })) };
}

/** The company's zone, whether to ask about it, and the visits waiting on the old clock — what the notice needs
 *  (components/v3/company-clock), in one read. */
export async function companyClockView(organizationId: string, now = new Date()): Promise<CompanyClockView> {
  const [clock, old] = await Promise.all([companyClock(organizationId), visitsOnOldClock(organizationId, now).catch(() => null)]);
  return { zone: clock.zone, ask: clock.ask, pending: old?.visits ?? [] };
}

/**
 * Each of those visits goes to the reading its caller was told, on the new clock — or, `move` false, they stay where
 * they are. Once either way: the choice is stamped, and they are not listed again.
 */
export async function settleOldClockVisits(organizationId: string, move: boolean, now = new Date()): Promise<number> {
  const found = await oldClockRows(organizationId, now);
  if (!found) return 0;
  let moved = 0;
  for (const r of move ? found.rows : []) {
    const endsAt = new Date(r.to.getTime() + (r.endsAt.getTime() - r.startsAt.getTime()));
    try {
      await db.$transaction([
        db.booking.update({ where: { id: r.bookingId }, data: { startsAt: r.to, endsAt } }),
        db.appointment.update({ where: { id: r.appointmentId }, data: { startsAt: r.to, endsAt } }),
      ]);
      moved++;
    } catch (err) {
      console.warn("[company-clock] visit not moved:", r.bookingId, err instanceof Error ? err.message : err);
    }
  }
  const stamped: ClockChoice = { ...found.choice, movedAt: now.toISOString() };
  await db.syncState.update({ where: { key: key(organizationId) }, data: { cursor: JSON.stringify(stamped) } }).catch(() => null);
  return moved;
}
