// THE HOURS THE AI DESK KEEPS (owner, 2026-11-22: "can't find where to set in the AI desk time to call to AI desk from
// what time to what time or 24 hours any time" — "both": the hours it answers, and the hours it calls new leads).
// Pure: no database. lib/aiDesk/answerHours, the settings row's reading (lib/aiDesk/shared) and the status line.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/ai-desk-answer-hours.check.ts
import {
  answerDayWords,
  answerHoursWords,
  checkAnswerHours,
  checkLeadCallHours,
  cleanAnswerHours,
  cleanLeadCallHours,
  DEFAULT_ANSWER_HOURS,
  DEFAULT_LEAD_CALL_HOURS,
  deskAnswersAt,
  inLeadCallHours,
  LEAD_CALL_TIMES,
  leadCallHoursWords,
  minuteWords,
  zoneClock,
  type AnswerDay,
  type DeskAnswerHours,
  type LeadCallHours,
} from "../../../src/lib/aiDesk/answerHours";
import { parseDeskSettings } from "../../../src/lib/aiDesk/shared";

let bad = 0;
const check = (name: string, ok: boolean, extra = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? " — " + extra : ""}`);
};

// 2026-11-22 is a Sunday. Seattle is on UTC−8 that week, New York on UTC−5.
const PT = "America/Los_Angeles";
const ET = "America/New_York";
const at = (iso: string) => new Date(iso);
const tue630 = at("2026-11-24T14:30:00Z"); // Tue 6:30 AM Pacific · 9:30 AM Eastern
const tue759 = at("2026-11-24T15:59:00Z");
const tue8 = at("2026-11-24T16:00:00Z");
const tue10 = at("2026-11-24T18:00:00Z");
const tue1759 = at("2026-11-25T01:59:00Z");
const tue18 = at("2026-11-25T02:00:00Z");
const tue22 = at("2026-11-25T06:00:00Z");
const wed7 = at("2026-11-25T15:00:00Z");
const wed9 = at("2026-11-25T17:00:00Z");
const fri17 = at("2026-11-28T01:00:00Z");
const fri19 = at("2026-11-28T03:00:00Z");
const sat3 = at("2026-11-28T11:00:00Z");
const sat7 = at("2026-11-28T15:00:00Z");
const sat10 = at("2026-11-28T18:00:00Z");
const sat22 = at("2026-11-29T06:00:00Z");
const sat2359 = at("2026-11-29T07:59:00Z");
const sun0 = at("2026-11-29T08:00:00Z");
const sun3 = at("2026-11-29T11:00:00Z");
const sun10 = at("2026-11-29T18:00:00Z");

const day = (from: string, to: string) => ({ from, to });
const week = (d: AnswerDay, weekend: AnswerDay = null): AnswerDay[] => [weekend, d, d, d, d, d, weekend];
const only = (h: Partial<Record<number, AnswerDay>>): AnswerDay[] => Array.from({ length: 7 }, (_, i) => h[i] ?? null);

/* ── the clock ── */
check("the company's clock: the day and the minute where the company is", JSON.stringify(zoneClock(tue10, PT)) === JSON.stringify({ day: 2, minutes: 600 }) && JSON.stringify(zoneClock(tue10, ET)) === JSON.stringify({ day: 2, minutes: 780 }), JSON.stringify(zoneClock(tue10, PT)));
check("…a zone nobody knows falls back to UTC, never throws", zoneClock(tue10, "Mars/Olympus").minutes === 18 * 60);

/* ── answering ── */
check("nothing set: the desk answers at any time", !DEFAULT_ANSWER_HOURS.limited && deskAnswersAt(DEFAULT_ANSWER_HOURS, sun3, PT) && deskAnswersAt(parseDeskSettings(null).answerHours, sun3, PT));
const office: DeskAnswerHours = { limited: true, days: week(day("08:00", "18:00")) };
check("Mon–Fri 8 to 6: answers at 10 AM Tuesday", deskAnswersAt(office, tue10, PT));
check("…from 8:00 sharp, not a minute before", deskAnswersAt(office, tue8, PT) && !deskAnswersAt(office, tue759, PT));
check("…until 6:00 PM, and not at 6:00 itself", deskAnswersAt(office, tue1759, PT) && !deskAnswersAt(office, tue18, PT));
check("…not on Saturday, not at 3 AM Sunday", !deskAnswersAt(office, sat10, PT) && !deskAnswersAt(office, sun3, PT));
check("the company's own clock decides: 6:30 AM in Seattle is 9:30 AM in New York", !deskAnswersAt(office, tue630, PT) && deskAnswersAt(office, tue630, ET));
check("the same hours kept but switched to any time: answers at 3 AM", deskAnswersAt({ ...office, limited: false }, sun3, PT));

const nights: DeskAnswerHours = { limited: true, days: week(day("18:00", "08:00"), day("18:00", "08:00")) };
check("6 PM to 8 AM (the night): answers at 10 PM", deskAnswersAt(nights, tue22, PT));
check("…and at 7 AM the next morning — the night before's hours run on", deskAnswersAt(nights, wed7, PT));
check("…not at 9 AM, not at 5:59 PM, and again from 6 PM", !deskAnswersAt(nights, wed9, PT) && !deskAnswersAt(nights, tue1759, PT) && deskAnswersAt(nights, tue18, PT));
const fridayNight: DeskAnswerHours = { limited: true, days: only({ 5: day("18:00", "08:00") }) };
check("Friday night only: Friday 7 PM yes, Friday 5 PM no", deskAnswersAt(fridayNight, fri19, PT) && !deskAnswersAt(fridayNight, fri17, PT));
check("…Saturday 7 AM yes (Friday's night), Saturday 10 PM no (Saturday is off)", deskAnswersAt(fridayNight, sat7, PT) && !deskAnswersAt(fridayNight, sat22, PT));
const saturdayNight: DeskAnswerHours = { limited: true, days: only({ 6: day("20:00", "06:00") }) };
check("Saturday night runs into Sunday morning (the week turns over)", deskAnswersAt(saturdayNight, sat22, PT) && deskAnswersAt(saturdayNight, sun3, PT) && !deskAnswersAt(saturdayNight, sun10, PT));
const allSaturday: DeskAnswerHours = { limited: true, days: only({ 6: day("00:00", "00:00") }) };
check("midnight to midnight is the whole day — and stops when the day does", deskAnswersAt(allSaturday, sat3, PT) && deskAnswersAt(allSaturday, sat2359, PT) && !deskAnswersAt(allSaturday, sun0, PT) && !deskAnswersAt(allSaturday, fri19, PT));

check("read back: junk is any time", !cleanAnswerHours(null).limited && !cleanAnswerHours("x").limited && !cleanAnswerHours({ limited: true }).limited && cleanAnswerHours({ limited: true, days: [1, 2] }).days.length === 7);
check("…hours with no day left are any time — a desk is never silenced by an empty week", !cleanAnswerHours({ limited: true, days: [null, null, null, null, null, null, null] }).limited);
const messy = cleanAnswerHours({ limited: true, days: [null, { from: "8:00", to: "18:00" }, { from: "08:00", to: "25:00" }, { from: "08:00", to: "18:00" }, "x", null, null] });
check("…a day with an unreadable time is off; the readable ones stay", messy.limited && messy.days.filter(Boolean).length === 1 && messy.days[3]?.from === "08:00", JSON.stringify(messy.days));
check("…what was saved comes back the same", JSON.stringify(cleanAnswerHours(JSON.parse(JSON.stringify(nights)))) === JSON.stringify(nights));

const good = checkAnswerHours({ limited: true, days: week(day("07:30", "17:00")) });
check("saving: a full week with times is taken as sent", good.ok && good.hours.limited && good.hours.days[1]?.from === "07:30" && good.hours.days[0] === null);
const noDays = checkAnswerHours({ limited: true, days: [null, null, null, null, null, null, null] });
check("…only-these-hours with every day off is refused, in words", !noDays.ok && /at least one day/.test(noDays.error));
const badTime = checkAnswerHours({ limited: true, days: week({ from: "", to: "17:00" }) });
check("…a day without a start time is refused", !badTime.ok && /start and an end time/.test(badTime.error));
check("…fewer than seven days is refused", !checkAnswerHours({ limited: true, days: [null] }).ok && !checkAnswerHours(null).ok);
const backToAny = checkAnswerHours({ limited: false, days: week(day("08:00", "18:00")) });
check("…any time keeps the hours for the day they are wanted again", backToAny.ok && !backToAny.hours.limited && backToAny.hours.days[2]?.to === "18:00");

check("a time in words: 8 AM, 6:30 PM, noon, midnight", minuteWords(480) === "8 AM" && minuteWords(1110) === "6:30 PM" && minuteWords(720) === "noon" && minuteWords(0) === "midnight" && minuteWords(1200) === "8 PM" && minuteWords(750) === "12:30 PM");
check("a day in words", answerDayWords(day("08:00", "18:00")) === "8 AM – 6 PM" && answerDayWords(day("18:00", "08:00")) === "6 PM – 8 AM the next morning" && answerDayWords(day("00:00", "00:00")) === "all day and night", answerDayWords(day("18:00", "08:00")));
check("the week in a line: Mon–Fri 8 AM – 6 PM", answerHoursWords(office) === "Mon–Fri 8 AM – 6 PM", answerHoursWords(office));
check("…every day, when all seven match", answerHoursWords(nights) === "every day 6 PM – 8 AM the next morning", answerHoursWords(nights));
const mixed: DeskAnswerHours = { limited: true, days: [null, day("08:00", "18:00"), day("08:00", "18:00"), null, day("08:00", "18:00"), day("08:00", "18:00"), day("09:00", "13:00")] };
check("…days that differ, and a day off in the middle", answerHoursWords(mixed) === "Mon–Tue 8 AM – 6 PM, Thu–Fri 8 AM – 6 PM, Sat 9 AM – 1 PM", answerHoursWords(mixed));
check("…the weekend reads Sat–Sun (Monday first)", answerHoursWords({ limited: true, days: only({ 6: day("09:00", "13:00"), 0: day("09:00", "13:00") }) }) === "Sat–Sun 9 AM – 1 PM");
check("…any time", answerHoursWords(DEFAULT_ANSWER_HOURS) === "any time");

/* ── the automatic call to a new lead ── */
const D = DEFAULT_LEAD_CALL_HOURS;
const mon859 = at("2026-11-23T16:59:00Z");
const mon9 = at("2026-11-23T17:00:00Z");
const mon1859 = at("2026-11-24T02:59:00Z");
const mon19 = at("2026-11-24T03:00:00Z");
check("nothing set: 9 AM–7 PM, Monday to Saturday — what it was before there was a setting", inLeadCallHours(D, mon9, PT) && !inLeadCallHours(D, mon859, PT) && inLeadCallHours(D, mon1859, PT) && !inLeadCallHours(D, mon19, PT) && inLeadCallHours(D, sat10, PT) && !inLeadCallHours(D, sun10, PT));
const wide: LeadCallHours = { from: 480, to: 1200, days: [true, true, true, true, true, true, true] };
const sun8 = at("2026-11-29T16:00:00Z");
const sun1959 = at("2026-11-30T03:59:00Z");
const sun20 = at("2026-11-30T04:00:00Z");
check("the widest an owner can set: 8 AM–8 PM every day, Sunday too — never past 8 PM", inLeadCallHours(wide, sun8, PT) && inLeadCallHours(wide, sun1959, PT) && !inLeadCallHours(wide, sun20, PT) && !inLeadCallHours(wide, sun3, PT));
const short: LeadCallHours = { from: 600, to: 900, days: [false, true, true, true, true, true, false] };
check("10 AM–3 PM on weekdays: not at 9, not on Saturday", !inLeadCallHours(short, mon9, PT) && inLeadCallHours(short, tue10, PT) && !inLeadCallHours(short, sat10, PT));

check("the half hours to pick from: 8 AM to 8 PM, 25 of them", LEAD_CALL_TIMES.length === 25 && LEAD_CALL_TIMES[0] === 480 && LEAD_CALL_TIMES[24] === 1200 && LEAD_CALL_TIMES[1] === 510);
check("read back: junk is the default", JSON.stringify(cleanLeadCallHours(null)) === JSON.stringify(D) && JSON.stringify(cleanLeadCallHours({ from: "x" })) === JSON.stringify(D));
check("…hours outside 8 AM–8 PM never survive a read (7 AM, 9 PM, 24 hours)", cleanLeadCallHours({ from: 420, to: 1140, days: wide.days }).from === 540 && cleanLeadCallHours({ from: 540, to: 1260, days: wide.days }).to === 1140 && cleanLeadCallHours({ from: 0, to: 1440, days: wide.days }).from === 540);
check("…an end before the start, or a time off the half hour, is the default", cleanLeadCallHours({ from: 900, to: 600, days: wide.days }).from === 540 && cleanLeadCallHours({ from: 545, to: 900, days: wide.days }).from === 540);
check("…no day left is the default days; the times stay", cleanLeadCallHours({ from: 600, to: 900, days: [false, false, false, false, false, false, false] }).days.join() === D.days.join() && cleanLeadCallHours({ from: 600, to: 900, days: [false, false, false, false, false, false, false] }).from === 600);
check("…what was saved comes back the same", JSON.stringify(cleanLeadCallHours(JSON.parse(JSON.stringify(short)))) === JSON.stringify(short));

const tooEarly = checkLeadCallHours({ from: 420, to: 900, days: wide.days });
const tooLate = checkLeadCallHours({ from: 600, to: 1260, days: wide.days });
check("saving: before 8 AM or after 8 PM is refused, in words", !tooEarly.ok && /8 AM and 8 PM/.test(tooEarly.error) && !tooLate.ok);
const backwards = checkLeadCallHours({ from: 900, to: 900, days: wide.days });
check("…an end at or before the start is refused", !backwards.ok && /end after they start/.test(backwards.error));
const noDay = checkLeadCallHours({ from: 600, to: 900, days: [false, false, false, false, false, false, false] });
check("…no day at all is refused", !noDay.ok && /at least one day/.test(noDay.error));
const fine = checkLeadCallHours(short);
check("…good hours are taken as sent", fine.ok && JSON.stringify(fine.hours) === JSON.stringify(short));

const w = leadCallHoursWords;
check("in words: 9 AM–7 PM, Monday to Saturday", w(D).hours === "9 AM–7 PM" && w(D).days === "Monday to Saturday", JSON.stringify(w(D)));
check("…every day; Monday to Friday; one day; days apart", w(wide).days === "every day" && w(short).days === "Monday to Friday" && w({ ...short, days: [false, true, false, false, false, false, false] }).days === "Mondays only" && w({ ...short, days: [true, true, true, true, true, true, false] }).days === "Mon–Fri and Sun", JSON.stringify([w(wide).days, w(short).days, w({ ...short, days: [true, true, true, true, true, true, false] }).days]));
check("…half hours and noon", w({ ...short, from: 510, to: 720 }).hours === "8:30 AM–noon");

/* ── the settings row ── */
const old = parseDeskSettings(JSON.stringify({ mode: "FORWARD", paused: false, leadCalls: { on: true, afterMinutes: 15 } }));
check("a desk saved before today reads as it ran: any time, lead calls 9–7 Mon–Sat, its switch and wait kept", !old.answerHours.limited && old.leadCalls.on && old.leadCalls.afterMinutes === 15 && JSON.stringify(old.leadCalls.hours) === JSON.stringify(D) && old.mode === "FORWARD");
const row = parseDeskSettings(JSON.stringify({ ...old, answerHours: nights, leadCalls: { on: true, afterMinutes: 30, hours: short } }));
check("the hours round-trip through the row", row.answerHours.limited && JSON.stringify(row.answerHours) === JSON.stringify(nights) && JSON.stringify(row.leadCalls.hours) === JSON.stringify(short) && row.leadCalls.afterMinutes === 30);
check("…and through a second save", JSON.stringify(parseDeskSettings(JSON.stringify(row))) === JSON.stringify(row));
check("an unreadable row is the default desk: any time", !parseDeskSettings("{not json").answerHours.limited);

if (bad) {
  console.log(`\n${bad} FAILED`);
  process.exit(1);
}
console.log("\nall passed");
