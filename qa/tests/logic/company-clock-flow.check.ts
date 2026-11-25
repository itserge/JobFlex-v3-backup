// The company's clock — the whole way through, at the data level (2026-11-25; the AI desk audit's "Visit time": the
// desk said 10:00 AM, the calendar showed 7:00 AM). Against throwaway companies in a COPY of a database, removed at
// the end.
//
//   DATABASE_URL=file:/path/to/a/COPY.db NODE_PATH=.cache/shim/node_modules npx tsx --tsconfig tsconfig.json qa/tests/logic/company-clock-flow.check.ts
//
// Covered: who is asked (a zone nobody chose and nothing backs) and who is not (an address that says Eastern, a zone
// a person kept or picked) · "keep Eastern" survives the hourly address sweep · a change lists the visits booked on
// the old clock with the time the customer was told — not one a person moved by hand, a cancelled one, or one booked
// after the change · moving them puts each on that reading, once · leaving them moves nothing and stops the list ·
// a second pick within a day still knows the clock the visits were booked on.
import "../_lib/_server-only";
import { PrismaClient } from "@prisma/client";
import { chooseCompanyClock, clockChosenAmong, companyClock, companyClockView, readClockChoice, settleOldClockVisits, visitsOnOldClock } from "../../../src/lib/companyClockServer";
import { dayTimeWords, wallInstant } from "../../../src/lib/companyClock";
import { runOrgTimezoneSweep } from "../../../src/lib/orgTimezoneSweep";

const db = new PrismaClient();
const TAG = "qa-orgclock";
const NY = "America/New_York";
const LA = "America/Los_Angeles";
let failures = 0;
let n = 0;
const check = (label: string, ok: unknown, detail: unknown = ""): void => {
  n++;
  if (!ok) {
    failures++;
    console.error(`  ✗ ${label}${detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
  }
};

const ids: string[] = [];
async function company(name: string, data: { timezone?: string; address?: string | null; phone?: string | null } = {}): Promise<string> {
  const org = await db.organization.create({ data: { name, slug: `${TAG}-${ids.length}-${Date.now()}`, ...data } });
  ids.push(org.id);
  return org.id;
}

/** A visit as the AI desk books it: the appointment and its booking, on one instant. */
async function booked(organizationId: string, who: string, startsAt: Date, createdAt: Date, over: { status?: string; aptStartsAt?: Date; aptStatus?: string } = {}): Promise<{ bookingId: string; appointmentId: string }> {
  const endsAt = new Date(startsAt.getTime() + 60 * 60_000);
  const aptStart = over.aptStartsAt ?? startsAt;
  const apt = await db.appointment.create({ data: { organizationId, title: `Estimate visit — ${who}`, startsAt: aptStart, endsAt: new Date(aptStart.getTime() + 60 * 60_000), status: over.aptStatus ?? "SCHEDULED" } });
  const b = await db.booking.create({ data: { organizationId, appointmentId: apt.id, serviceKey: "estimate", serviceLabel: "Estimate visit", minutes: 60, name: who, phone: "+14255550100", startsAt, endsAt, status: over.status ?? "BOOKED", createdAt } });
  return { bookingId: b.id, appointmentId: apt.id };
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL (a COPY of a database) is needed.");
  await db.organization.deleteMany({ where: { slug: { startsWith: TAG } } });
  const now = new Date();
  // Three days on, 10:00 AM on the Eastern clock — what the desk told the caller.
  const day = new Date(now.getTime() + 3 * 86_400_000);
  const told = wallInstant(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), 10, 0, NY);
  const earlier = new Date(now.getTime() - 3_600_000);

  try {
    // ── who is asked ──
    const bare = await company("Bare Co");
    check("a company on the starting zone with no address and no phone: asked", (await companyClock(bare)).ask === true);
    const york = await company("Hudson Roofing", { address: "12 Pine St, Albany, NY 12207" });
    check("an address that says Eastern: not asked", (await companyClock(york)).ask === false);
    const coast = await company("Cedar Ridge", { timezone: LA });
    check("a zone that is not the starting one (the address or a person gave it): not asked", (await companyClock(coast)).ask === false);

    // ── "keep Eastern" ──
    const kept = await company("Keeps Eastern", { address: "500 Main St, Seattle, WA 98101" });
    check("the starting zone with an address pointing elsewhere: asked (until the sweep or a person settles it)", (await companyClock(kept)).ask === true);
    await chooseCompanyClock(kept, NY, null, null);
    check("kept by a person: not asked again", (await companyClock(kept)).ask === false);
    check("the choice is on file with no clock before it", (await readClockChoice(kept))?.zone === NY && (await readClockChoice(kept))?.previous === null);
    const moves = await company("Follows Its Address", { address: "500 Main St, Seattle, WA 98101" });
    check("the chosen are told apart from the rest", (await clockChosenAmong([kept, moves, bare])).has(kept) && !(await clockChosenAmong([kept, moves, bare])).has(moves));
    await runOrgTimezoneSweep();
    const [keptRow, movesRow] = await Promise.all([db.organization.findUnique({ where: { id: kept }, select: { timezone: true } }), db.organization.findUnique({ where: { id: moves }, select: { timezone: true } })]);
    check("the hourly sweep leaves a kept zone alone", keptRow?.timezone === NY, keptRow);
    check("and still moves a company nobody asked", movesRow?.timezone === LA, movesRow);

    // ── the audit's case: booked on Eastern, then the company's clock is set to Pacific ──
    const shop = await company("Smart Space Closets");
    const a = await booked(shop, "Dana Lee", told, earlier);
    const hand = await booked(shop, "Moved By Hand", told, earlier, { aptStartsAt: new Date(told.getTime() + 2 * 3_600_000) });
    const gone = await booked(shop, "Cancelled", told, earlier, { status: "CANCELED", aptStatus: "CANCELED" });
    check("nothing is listed before any change", (await visitsOnOldClock(shop)) === null);
    await db.organization.update({ where: { id: shop }, data: { timezone: LA } });
    await chooseCompanyClock(shop, LA, null, NY);
    const after = await booked(shop, "Booked After", wallInstant(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), 14, 0, LA), new Date(Date.now() + 5_000));
    const old = await visitsOnOldClock(shop);
    check("the change lists the visit booked on the old clock — only that one", old?.visits.length === 1 && old.visits[0].id === a.bookingId, old?.visits);
    check("with the time the customer was told", old?.visits[0].told === dayTimeWords(told, NY) && / · 10:00 AM$/.test(old?.visits[0].told ?? ""), old?.visits[0]);
    check("and what the calendar shows now: 7:00 AM", / · 7:00 AM$/.test(old?.visits[0].now ?? ""), old?.visits[0]);
    check("from Eastern to Pacific", old?.from === NY && old?.to === LA);
    const view = await companyClockView(shop);
    check("the notice's read carries them", view.zone === LA && view.ask === false && view.pending.length === 1, view);

    const moved = await settleOldClockVisits(shop, true);
    const [bRow, aptRow, handRow, goneRow, afterRow] = await Promise.all([
      db.booking.findUnique({ where: { id: a.bookingId }, select: { startsAt: true, endsAt: true } }),
      db.appointment.findUnique({ where: { id: a.appointmentId }, select: { startsAt: true, endsAt: true } }),
      db.appointment.findUnique({ where: { id: hand.appointmentId }, select: { startsAt: true } }),
      db.booking.findUnique({ where: { id: gone.bookingId }, select: { startsAt: true } }),
      db.booking.findUnique({ where: { id: after.bookingId }, select: { startsAt: true } }),
    ]);
    check("one visit moved", moved === 1, moved);
    check("the visit now reads 10:00 AM on the Pacific clock", !!aptRow && / · 10:00 AM$/.test(dayTimeWords(aptRow.startsAt, LA)), aptRow && dayTimeWords(aptRow.startsAt, LA));
    check("its booking moved with it, the same length", bRow?.startsAt.getTime() === aptRow?.startsAt.getTime() && !!bRow && bRow.endsAt.getTime() - bRow.startsAt.getTime() === 60 * 60_000);
    check("the one a person moved by hand stayed where they put it", handRow?.startsAt.getTime() === told.getTime() + 2 * 3_600_000);
    check("the cancelled one was not touched", goneRow?.startsAt.getTime() === told.getTime());
    check("the one booked after the change was not touched", !!afterRow && / · 2:00 PM$/.test(dayTimeWords(afterRow.startsAt, LA)), afterRow && dayTimeWords(afterRow.startsAt, LA));
    check("once: nothing is listed after", (await visitsOnOldClock(shop)) === null && (await settleOldClockVisits(shop, true)) === 0);
    check("the choice says when they were moved", !!(await readClockChoice(shop))?.movedAt);

    // ── "leave as they are" ──
    const stays = await company("Leaves Them");
    const s1 = await booked(stays, "Left Alone", told, earlier);
    await db.organization.update({ where: { id: stays }, data: { timezone: LA } });
    await chooseCompanyClock(stays, LA, null, NY);
    check("listed first", (await visitsOnOldClock(stays))?.visits.length === 1);
    check("leaving them moves nothing", (await settleOldClockVisits(stays, false)) === 0 && (await db.booking.findUnique({ where: { id: s1.bookingId }, select: { startsAt: true } }))?.startsAt.getTime() === told.getTime());
    check("and they are not listed again", (await visitsOnOldClock(stays)) === null);

    // ── the wrong row of the list, picked again within the day ──
    const slip = await company("Picks Twice");
    const s2 = await booked(slip, "Twice", told, earlier);
    await db.organization.update({ where: { id: slip }, data: { timezone: "America/Denver" } });
    await chooseCompanyClock(slip, "America/Denver", null, NY);
    await db.organization.update({ where: { id: slip }, data: { timezone: LA } });
    await chooseCompanyClock(slip, LA, null, "America/Denver");
    const twice = await visitsOnOldClock(slip);
    check("a second pick still knows the visits were booked on Eastern", twice?.from === NY && twice.visits.length === 1 && / · 10:00 AM$/.test(twice.visits[0].told), twice);
    await settleOldClockVisits(slip, true);
    const s2Row = await db.appointment.findUnique({ where: { id: s2.appointmentId }, select: { startsAt: true } });
    check("and moves them to 10:00 AM on the clock picked last", !!s2Row && / · 10:00 AM$/.test(dayTimeWords(s2Row.startsAt, LA)), s2Row && dayTimeWords(s2Row.startsAt, LA));
    // Back to where it started: nothing was booked on another clock.
    const back = await company("There And Back");
    await booked(back, "Round Trip", told, earlier);
    await db.organization.update({ where: { id: back }, data: { timezone: LA } });
    await chooseCompanyClock(back, LA, null, NY);
    await db.organization.update({ where: { id: back }, data: { timezone: NY } });
    await chooseCompanyClock(back, NY, null, LA);
    check("picked away and back within the day: nothing to move", (await visitsOnOldClock(back)) === null);
  } finally {
    await db.syncState.deleteMany({ where: { key: { in: ids.map((id) => `orgclock:${id}`) } } }).catch(() => null);
    await db.booking.deleteMany({ where: { organizationId: { in: ids } } }).catch(() => null);
    await db.appointment.deleteMany({ where: { organizationId: { in: ids } } }).catch(() => null);
    await db.organization.deleteMany({ where: { id: { in: ids } } }).catch(() => null);
    await db.$disconnect();
  }
  console.log(failures ? `\n${failures} of ${n} FAILED` : `\nall ${n} ok`);
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
