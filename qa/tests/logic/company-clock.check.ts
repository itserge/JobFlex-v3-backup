// THE COMPANY'S CLOCK AND THE DEVICE'S (2026-11-25, lib/companyClock) — the AI desk audit's "Visit time": the desk
// said "10:00 AM to 12:00 PM", the calendar showed 7:00 AM. The desk speaks on the company's clock, the calendar
// draws on the device's; a company still on Eastern, looked at from a Pacific computer, reads three hours apart.
// Here: how far apart two clocks are, when a person is asked (and when only told), what the notice says, the reading
// a visit keeps when the company's zone is fixed, and the setup counter's Booking step while the question is open.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/company-clock.check.ts
import { clockNotice, dayTimeWords, gapWords, offsetMinutes, sameClock, sameWallTime, wallInstant, wallParts, zoneName } from "../../../src/lib/companyClock";
import { deskOverview } from "../../../src/components/v3/ai-desk/desk-overview";
import type { DeskSettingsData } from "../../../src/components/v3/settings-blueprint/settings-data";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
};

const NY = "America/New_York";
const LA = "America/Los_Angeles";
const winter = new Date("2026-11-24T18:00:00Z");
const summer = new Date("2026-07-15T18:00:00Z");

// ── how far apart ──
check("Eastern is 5 hours behind UTC in winter, 4 in summer", offsetMinutes(NY, winter) === -300 && offsetMinutes(NY, summer) === -240, [offsetMinutes(NY, winter), offsetMinutes(NY, summer)]);
check("Pacific is 8 behind in winter", offsetMinutes(LA, winter) === -480);
check("a zone nobody knows reads as UTC, never throws", offsetMinutes("Not/AZone", winter) === 0);
check("one zone is one clock", sameClock(NY, NY, winter));
check("Eastern and Pacific are two clocks", !sameClock(NY, LA, winter));
check("New York and Toronto are one clock all year", sameClock(NY, "America/Toronto", winter) && sameClock(NY, "America/Toronto", summer));
check("Phoenix and Denver agree in winter and are still two clocks (summer)", offsetMinutes("America/Phoenix", winter) === offsetMinutes("America/Denver", winter) && !sameClock("America/Phoenix", "America/Denver", winter));
check("Eastern is 3 hours ahead of Pacific", gapWords(NY, LA, winter) === "3 hours ahead of", gapWords(NY, LA, winter));
check("Pacific is 3 hours behind Eastern", gapWords(LA, NY, winter) === "3 hours behind", gapWords(LA, NY, winter));
check("one hour is said as one hour", gapWords("America/Chicago", NY, winter) === "1 hour behind", gapWords("America/Chicago", NY, winter));
check("level clocks say nothing", gapWords("America/Phoenix", "America/Denver", winter) === "");

// ── the names a contractor uses ──
check("Eastern time, Pacific time", zoneName(NY) === "Eastern time" && zoneName(LA) === "Pacific time", [zoneName(NY), zoneName(LA)]);
check("Arizona and British Columbia by name", zoneName("America/Phoenix") === "Arizona time" && zoneName("America/Vancouver") === "British Columbia time");
check("a zone off the list still gets words, never a blank", zoneName("Europe/Berlin").length > 3 && !/_/.test(zoneName("America/Indiana/Indianapolis")), [zoneName("Europe/Berlin"), zoneName("America/Indiana/Indianapolis")]);

// ── the audit's case: said 10:00 AM, shown 7:00 AM ──
const said = wallInstant(2026, 11, 24, 10, 0, NY);
check("10:00 AM on the Eastern clock is 15:00 UTC in November", said.toISOString() === "2026-11-24T15:00:00.000Z", said.toISOString());
check("the Eastern clock reads it as 10:00 AM", dayTimeWords(said, NY) === "Tue, Nov 24 · 10:00 AM", dayTimeWords(said, NY));
check("a Pacific device draws the same visit at 7:00 AM", dayTimeWords(said, LA) === "Tue, Nov 24 · 7:00 AM", dayTimeWords(said, LA));

// ── asked, told, or nothing ──
let n = clockNotice({ company: NY, device: LA, ask: true, at: winter });
check("nobody chose the zone, the device is elsewhere: asked", n?.kind === "ask");
check("the notice names both clocks", n?.company === "Eastern time" && n?.device === "Pacific time", n);
check("and shows the audit's own numbers: 10:00 AM said, 7:00 AM shown", n?.said === "10:00 AM" && n?.shows === "7:00 AM" && n?.gap === "3 hours ahead of", n);
n = clockNotice({ company: NY, device: LA, ask: false, at: winter });
check("a zone a person chose (or the address gave) is only told, never asked", n?.kind === "info" && n.shows === "7:00 AM", n);
check("the same clock: nothing to say", clockNotice({ company: LA, device: LA, ask: true, at: winter }) === null);
check("one clock under two names: nothing to say", clockNotice({ company: NY, device: "America/Toronto", ask: true, at: winter }) === null);
check("a browser that will not say where it is: nothing", clockNotice({ company: NY, device: null, ask: true, at: winter }) === null && clockNotice({ company: NY, device: "", ask: true, at: winter }) === null);
n = clockNotice({ company: "America/Phoenix", device: "America/Denver", ask: false, at: winter });
check("level today, apart in summer: told, with no gap claimed", n?.kind === "info" && n.gap === "" && n.said === n.shows, n);

// ── the reading a visit keeps when the zone is fixed ──
const moved = sameWallTime(said, NY, LA);
check("told 10:00 AM on the old clock → 10:00 AM on the new one", dayTimeWords(moved, LA) === "Tue, Nov 24 · 10:00 AM" && moved.toISOString() === "2026-11-24T18:00:00.000Z", moved.toISOString());
check("the same zone moves nothing", sameWallTime(said, NY, NY).getTime() === said.getTime());
check("zones on one clock move nothing", sameWallTime(said, NY, "America/Toronto").getTime() === said.getTime());
const late = wallInstant(2026, 11, 24, 22, 30, LA);
check("a late evening stays on its day going east", dayTimeWords(sameWallTime(late, LA, NY), NY) === "Tue, Nov 24 · 10:30 PM", dayTimeWords(sameWallTime(late, LA, NY), NY));
// The day the clocks change (US, 2027-03-14): 9:00 AM told on Eastern is 9:00 AM on Pacific, an hour's offset apart.
const spring = wallInstant(2027, 3, 14, 9, 0, NY);
check("the day the clocks change keeps the reading", dayTimeWords(sameWallTime(spring, NY, LA), LA) === "Sun, Mar 14 · 9:00 AM", dayTimeWords(sameWallTime(spring, NY, LA), LA));
const parts = wallParts(said, NY);
check("a reading comes back as its own numbers", parts.y === 2026 && parts.m === 11 && parts.d === 24 && parts.h === 10 && parts.min === 0, parts);

// ── the setup counter: Booking is not done while the question is open ──
const balance = { includedMinutes: 150, usedSeconds: 0, includedLeftSeconds: 9000, packSeconds: 0, remainingSeconds: 9000, out: false, low: false, autoTopUp: false };
const desk = {
  assistantOnPlan: true, mode: "ANSWER", forwarding: "none", businessPhone: "(425) 555-0100", forwardCheck: null,
  steps: { number: true, profile: true, booking: true, tested: true },
  minutes: { balance }, use: { calls: 3 }, voice: "marin",
  answerHours: { limited: false, days: Array.from({ length: 7 }, () => ({ from: "08:00", to: "18:00" })) },
} as unknown as DeskSettingsData;
let o = deskOverview(desk, "(866) 897-5760", 0, true);
check("the clock settled: 4 of 4, Booking on", o.count === 4 && o.tabs.booking.words === "Booking on" && o.next === null, o.tabs.booking);
o = deskOverview(desk, "(866) 897-5760", 0, true, true);
check("the clock in question: 3 of 4, and Booking is the step to open", o.count === 3 && o.next === "booking" && !o.done.booking, [o.count, o.next]);
check("its tab says what to check", o.tabs.booking.tone === "check" && o.tabs.booking.words === "Clock to check", o.tabs.booking);
o = deskOverview({ ...desk, steps: { ...desk.steps, booking: false } } as DeskSettingsData, "(866) 897-5760", 0, true, true);
check("booking off, the clock still in question: the same words (answering hours follow the clock too)", o.tabs.booking.words === "Clock to check" && o.count === 3, o.tabs.booking);

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
