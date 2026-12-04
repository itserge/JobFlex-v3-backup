// Calendar, Jobs and trade scheduling after the usability audit's brief 05 (2026-11-30; owner: "Start brief 05").
//   CAL-001 — the job page read dispatch times on the server's clock (UTC on the live site): a 9:30 AM roof dispatch
//             read 5:30 PM, a 5:15 PM deck install read 1:15 AM the next day, and a job dropped on a day was booked
//             9:00–14:00 UTC (1:00–6:00 AM in California). lib/companyClock companyDayWindow books on the company's
//             clock; the job page reads every time on it (wallParts) and names the zone.
//   Lawn    — the Calendar offered the HVAC visit page (thermostat, filter, blower) on a lawn job: lib/equipment
//             otherTradeOfVisit says which visits are another trade's, by the proposal's own trade or the title.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/audit05-clock-visits.check.ts
import { companyDayWindow, wallParts, zoneName } from "../../../src/lib/companyClock";
import { otherTradeOfVisit } from "../../../src/lib/equipment";

let bad = 0;
function check(name: string, ok: boolean, extra?: unknown) {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && extra !== undefined ? `  ${JSON.stringify(extra)}` : ""}`);
}
const PT = "America/Los_Angeles";
const ET = "America/New_York";
const hm = (d: Date, tz: string) => {
  const p = wallParts(d, tz);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")} ${String(p.h).padStart(2, "0")}:${String(p.min).padStart(2, "0")}`;
};

console.log("── CAL-001: one instant, one reading");
{
  // The audit's two dispatches, as stored instants.
  const roof = new Date("2026-11-19T17:30:00.000Z");
  const deck = new Date("2026-12-05T01:15:00.000Z");
  check("the roof dispatch reads Nov 19, 9:30 AM on a Pacific company's clock (it read 5:30 PM on the server's)", hm(roof, PT) === "2026-11-19 09:30", hm(roof, PT));
  check("the evening deck install stays on Friday Dec 4, 5:15 PM (it read Dec 5, 1:15 AM)", hm(deck, PT) === "2026-12-04 17:15", hm(deck, PT));
  check("an Eastern company reads the same instant three hours later, same day", hm(deck, ET) === "2026-12-04 20:15", hm(deck, ET));
  check("the zone is named on the line", zoneName(PT) === "Pacific time" && zoneName(ET) === "Eastern time");
}

console.log("── CAL-001: a job dropped on a day is booked 9:00–14:00 on the company's clock");
{
  const w = companyDayWindow("2026-12-04", PT);
  check("a bare day: 9:00–14:00 Pacific (17:00–22:00 UTC), not 9:00 UTC", !!w && w.startsAt.toISOString() === "2026-12-04T17:00:00.000Z" && w.endsAt.toISOString() === "2026-12-04T22:00:00.000Z" && w.day === "2026-12-04", w);
  const fromMidnight = companyDayWindow("2026-12-04T08:00:00.000Z", PT);
  check("an instant (a Pacific device's midnight) books that same day", fromMidnight?.day === "2026-12-04" && fromMidnight.startsAt.toISOString() === "2026-12-04T17:00:00.000Z", fromMidnight);
  const lateEvening = companyDayWindow("2026-12-05T01:15:00.000Z", PT);
  check("an instant past UTC midnight is still the company's Friday", lateEvening?.day === "2026-12-04", lateEvening);
  const east = companyDayWindow("2026-12-04", ET);
  check("an Eastern company: 9:00 Eastern (14:00 UTC)", east?.startsAt.toISOString() === "2026-12-04T14:00:00.000Z", east);
  const spring = companyDayWindow("2026-03-08", PT);
  check("the day the clocks change: 9:00 is 9:00 daylight time (16:00 UTC)", spring?.startsAt.toISOString() === "2026-03-08T16:00:00.000Z", spring);
  check("a day that does not exist, or nothing, is refused", companyDayWindow("2026-02-31", PT) === null && companyDayWindow("", PT) === null && companyDayWindow("someday", PT) === null);
  const hours = companyDayWindow("2026-12-04", PT, 8, 17);
  check("other hours can be asked for", hm(hours!.startsAt, PT) === "2026-12-04 08:00" && hm(hours!.endsAt, PT) === "2026-12-04 17:00");
}

console.log("── Lawn and other trades: which visits the HVAC visit page fits");
{
  check("a lawn proposal's visit is a Lawn visit", otherTradeOfVisit({ title: "Visit", proposalTrade: "lawn" }) === "Lawn");
  check("the lawn estimator's own title says so too", otherTradeOfVisit({ title: "Lawn job · Sam Ortiz" }) === "Lawn");
  check("roof, fence and deck work are theirs", otherTradeOfVisit({ title: "Roof inspection — Lee" }) === "Roofing" && otherTradeOfVisit({ title: "x", proposalTrade: "fencing" }) === "Fence" && otherTradeOfVisit({ title: "Deck walk-through" }) === "Deck");
  check("an HVAC proposal's visit fits the HVAC page", otherTradeOfVisit({ title: "Lawn-side condenser", proposalTrade: "hvac" }) === null);
  check("a plan visit or a report on file is HVAC whatever the words", otherTradeOfVisit({ title: "Lawn job", planVisit: true }) === null && otherTradeOfVisit({ title: "Lawn job", report: true }) === null);
  check("a tune-up, an AC repair, a plain service call: the HVAC page", [ "Spring tune-up — Hale", "AC repair · Jane", "Service call" ].every((t) => otherTradeOfVisit({ title: t }) === null));
  check("a word inside another is not a trade (\"Deckard\", \"proof\")", otherTradeOfVisit({ title: "Visit — Deckard" }) === null && otherTradeOfVisit({ title: "Fireproof check" }) === null);
}

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
