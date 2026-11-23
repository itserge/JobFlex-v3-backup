// The AI desk checks the very time a caller asks for, says who is coming, texts the confirmation after a spoken yes,
// and shows what it took down as a card (owner, 2026-11-21, after hearing another company's desk book a caller's own
// time: "if our AI desk work like this, that's the way I want it"). Pure parts: the day and hour out of a caller's
// words, the pick from the calendar's open times, the notes read back as fields, the confirmation's words, the tools.
//   NODE_PATH=.cache/shim/node_modules npx tsx --tsconfig tsconfig.json qa/tests/logic/desk-asked-time.check.ts
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { addDays, askedDay, askedMinutes, askedPart, askedWords, pickAsked } from "../../../src/lib/aiDesk/askedTime";
import { bookedText, CONFIRM_BY_TEXT, NO_WRITTEN_CONFIRMATION } from "../../../src/lib/aiDesk/confirm";
import { capturedRows, detailsFromNotes, emailFromNotes, textsAnswer, withoutTextsLine } from "../../../src/lib/aiDesk/intakeNotes";
import { deskManner } from "../../../src/lib/aiDesk/profile";
import { DESK_TOOLS, TEST_TOOL_NAMES } from "../../../src/lib/aiDesk/testCall";
import { zonedInstant } from "../../../src/lib/booking";

let fails = 0;
let n = 0;
function check(what: string, cond: unknown, extra: unknown = "") {
  n++;
  if (!cond) {
    fails++;
    console.error(`  ✗ ${what}${extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
  }
}
const eq = (what: string, got: unknown, want: unknown) => check(what, JSON.stringify(got) === JSON.stringify(want), { got, want });
const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

async function main() {
  // ── the day a caller asked for — today is Saturday, November 21, 2026 ────────
  {
    const T = "2026-11-21";
    eq("a weekday is its next coming date", askedDay("thursday", T), "2026-11-26");
    eq("…capitalised, with a comma", askedDay("Thursday,", T), "2026-11-26");
    eq("…short", askedDay("thu", T), "2026-11-26");
    eq("…'thurs'", askedDay("thurs", T), "2026-11-26");
    eq("monday from a Saturday is in two days", askedDay("monday", T), "2026-11-23");
    eq("the weekday that is today is today", askedDay("saturday", T), "2026-11-21");
    eq("…'next saturday' said on a Saturday is a week out", askedDay("next saturday", T), "2026-11-28");
    eq("…'next monday' from a Saturday is the coming Monday", askedDay("next monday", T), "2026-11-23");
    eq("today", askedDay("today", T), T);
    eq("tomorrow", askedDay("tomorrow", T), "2026-11-22");
    eq("the day after tomorrow", askedDay("the day after tomorrow", T), "2026-11-23");
    eq("this afternoon is today", askedDay("this afternoon", T), T);
    eq("a calendar date as it is", askedDay("2026-11-26", T), "2026-11-26");
    eq("a month and a day", askedDay("november 26", T), "2026-11-26");
    eq("…'Nov 26th'", askedDay("Nov 26th", T), "2026-11-26");
    eq("…'26 november'", askedDay("26 november", T), "2026-11-26");
    eq("…a date that has passed this year is next year's", askedDay("march 3", T), "2027-03-03");
    eq("11/26", askedDay("11/26", T), "2026-11-26");
    eq("11/26/2026", askedDay("11/26/2026", T), "2026-11-26");
    eq("'the 26th' is this month's", askedDay("the 26th", T), "2026-11-26");
    eq("…'the 3rd' has passed: next month's", askedDay("the 3rd", T), "2026-12-03");
    eq("a weekday and a date that agree", askedDay("thursday, november 26", T), "2026-11-26");
    eq("a weekday and a date that do NOT agree: the weekday the caller said stands", askedDay("thursday november 25", T), "2026-11-26");
    eq("…also against a calendar date", askedDay("thursday 2026-11-25", T), "2026-11-26");
    eq("no day in the words", askedDay("whenever works", T), null);
    eq("nothing", askedDay("", T), null);
    eq("across a year end", askedDay("friday", "2026-12-30"), "2027-01-01");
    eq("addDays rolls a month", addDays("2026-11-30", 1), "2026-12-01");
  }

  // ── the hour ─────────────────────────────────────────────────────────────────
  {
    eq("2 pm", askedMinutes("2 pm"), 14 * 60);
    eq("2pm", askedMinutes("2pm"), 14 * 60);
    eq("2 p.m.", askedMinutes("2 p.m."), 14 * 60);
    eq("2:30 PM", askedMinutes("2:30 PM"), 14 * 60 + 30);
    eq("14:00", askedMinutes("14:00"), 14 * 60);
    eq("a bare '2' is the afternoon's", askedMinutes("2"), 14 * 60);
    eq("…'at 2 o'clock'", askedMinutes("at 2 o'clock"), 14 * 60);
    eq("a bare '9' is the morning's", askedMinutes("9"), 9 * 60);
    eq("9:30 am", askedMinutes("9:30 am"), 9 * 60 + 30);
    eq("8 in the morning", askedMinutes("8 in the morning"), 8 * 60);
    eq("7 in the evening", askedMinutes("7 in the evening"), 19 * 60);
    eq("noon", askedMinutes("noon"), 12 * 60);
    eq("12 pm is noon", askedMinutes("12 pm"), 12 * 60);
    eq("12 am is midnight", askedMinutes("12 am"), 0);
    eq("half past two", askedMinutes("half past 2"), 14 * 60 + 30);
    eq("no hour: a part of the day only", askedMinutes("morning"), null);
    eq("…nothing", askedMinutes(""), null);
    eq("the part: morning", askedPart("in the morning"), "morning");
    eq("…afternoon", askedPart("sometime in the afternoon"), "afternoon");
    eq("…after work", askedPart("after work"), "evening");
    eq("…none", askedPart("2 pm"), null);
  }

  // ── the pick from the calendar's open times ──────────────────────────────────
  {
    const tz = "America/Los_Angeles";
    const slot = (d: number, h: number, min = 0, userId: string | null = null) => {
      const startsAt = zonedInstant(2026, 11, d, h, min, tz);
      return { startsAt, endsAt: new Date(startsAt.getTime() + 3600000), userId };
    };
    const days = [
      { day: "2026-11-23", slots: [slot(23, 8), slot(23, 9), slot(23, 10), slot(23, 13), slot(23, 14), slot(23, 15)] },
      { day: "2026-11-24", slots: [slot(24, 8), slot(24, 12, 20)] },
      { day: "2026-11-26", slots: [slot(26, 8), slot(26, 9), slot(26, 14, 0, "u1"), slot(26, 16)] },
    ];
    const hm = (s: { startsAt: Date }) => s.startsAt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz });
    const a = pickAsked(days, { day: "2026-11-26", minutes: 14 * 60, part: null }, tz);
    check("Thursday at 2 is open: that very time", a.exact && hm(a.exact) === "2:00 PM" && a.nearest.length === 0 && a.dayOpen, a);
    check("…and it carries whose time it is", a.exact?.userId === "u1");
    const b = pickAsked(days, { day: "2026-11-26", minutes: 11 * 60, part: null }, tz);
    eq("Thursday at 11 is not open: the same day's nearest, in clock order", b.nearest.map(hm), ["8:00 AM", "9:00 AM", "2:00 PM"]);
    check("…and no exact time is claimed", b.exact === null && b.dayOpen);
    const c = pickAsked(days, { day: "2026-11-24", minutes: 12 * 60, part: null }, tz);
    eq("Tuesday at noon is not open (12:20 is): never rounded to 'open'", [c.exact, c.nearest.map(hm)], [null, ["8:00 AM", "12:20 PM"]]);
    const d = pickAsked(days, { day: "2026-11-23", minutes: null, part: "afternoon" }, tz);
    eq("Monday afternoon: that day's afternoon times", d.nearest.map(hm), ["1:00 PM", "2:00 PM", "3:00 PM"]);
    const e = pickAsked(days, { day: "2026-11-23", minutes: null, part: null }, tz);
    eq("Monday, no hour: the first, one from the middle and the last — not three in a row at eight", e.nearest.map(hm), ["8:00 AM", "1:00 PM", "3:00 PM"]);
    const f = pickAsked(days, { day: "2026-11-25", minutes: 14 * 60, part: null }, tz);
    check("Wednesday has nothing: the nearest days' times, the next day first, each nearest to the asked hour", !f.dayOpen && f.exact === null && f.nearest.length === 2 && hm(f.nearest[0]) === "2:00 PM" && f.nearest[0].startsAt.toISOString().startsWith("2026-11-26") && hm(f.nearest[1]) === "12:20 PM", f.nearest.map((s) => s.startsAt.toISOString()));
    const g = pickAsked(days, { day: "2026-11-24", minutes: null, part: "evening" }, tz);
    eq("Tuesday evening has none: that day's nearest to the evening", g.nearest.map(hm), ["8:00 AM", "12:20 PM"]);
    const h = pickAsked([], { day: "2026-11-24", minutes: 600, part: null }, tz);
    check("an empty calendar: nothing to offer", h.exact === null && h.nearest.length === 0 && !h.dayOpen);
    eq("the asked time in words", askedWords({ day: "2026-11-26", minutes: 14 * 60, part: null }), "Thursday, November 26 at 2:00 PM");
    eq("…a part of the day", askedWords({ day: "2026-11-26", minutes: null, part: "morning" }), "Thursday, November 26 in the morning");
    eq("…a day alone", askedWords({ day: "2026-11-26", minutes: null, part: null }), "Thursday, November 26");
    eq("…12:20 PM", askedWords({ day: "2026-11-24", minutes: 12 * 60 + 20, part: null }), "Tuesday, November 24 at 12:20 PM");
  }

  // ── the desk's notes, read back as fields ────────────────────────────────────
  {
    const notes = "Job: exterior painting\nDetails: whole house, two storeys, south wall peeling\nTimeline: as soon as possible\nEmail: Tom.Savage23@Gmail.com\nHeard about us: Facebook\nTexts: yes";
    const d = detailsFromNotes(notes);
    eq("each answer under its label", [d.job, d.details, d.timeline, d.email, d.heard], ["exterior painting", "whole house, two storeys, south wall peeling", "as soon as possible", "tom.savage23@gmail.com", "Facebook"]);
    eq("…what was not learned is not invented", [d.budget, d.decision, d.access, d.address], [null, null, null, null]);
    const scope = "Free estimate booked by phone with the AI desk.\nOn the call: Job: deck staining\nAddress: 418 Alder St, Spokane\nBudget: around 3,000";
    const s = detailsFromNotes(scope);
    eq("a booking's scope: the first label follows 'On the call:'", [s.job, s.address, s.budget], ["deck staining", "418 Alder St, Spokane", "around 3,000"]);
    eq("a label inside a sentence is not a label", detailsFromNotes("He said the job: it is urgent and the timeline: unknown").job, null);
    eq("semicolons work as line breaks", detailsFromNotes("Job: roof leak; Timeline: today").timeline, "today");
    eq("the first answer under a label wins", detailsFromNotes("Job: fence\nJob: gate").job, "fence");
    eq("'Job address' is the address, not the job", detailsFromNotes("Job address: 12 Pine Rd").address, "12 Pine Rd");
    eq("a dash needs spaces around it: 'Job-site access is tight' is a sentence", detailsFromNotes("Job-site access is tight").job, null);
    eq("emailFromNotes still reads the same line", emailFromNotes(notes), "tom.savage23@gmail.com");
    eq("the caller said yes to texts", textsAnswer(notes), true);
    eq("…no", textsAnswer("Job: x\nTexts: no"), false);
    eq("…not asked", textsAnswer("Job: x"), null);
    eq("…'texts' inside a sentence is not an answer", textsAnswer("He texts: yes he does"), null);
    check("the Texts line is the desk's word to JobFlex, not the team's notes", !/texts/i.test(withoutTextsLine(notes)) && withoutTextsLine(notes).endsWith("Heard about us: Facebook"), withoutTextsLine(notes));
    eq("…nothing else is touched", withoutTextsLine("Job: x\nDetails: y"), "Job: x\nDetails: y");
    const rows = capturedRows({ name: "Tom Savage", phone: "(407) 555-0142", email: null, address: "400 Church St, Kissimmee, FL 34741", notes, visit: { when: "Thu, Nov 5, 2:00 PM", with: "Jack" } });
    eq("the card's rows, in reading order", rows.map((r) => r.label), ["Job", "Customer", "Phone", "Email", "Address", "Details", "Timeline", "Found us", "Visit", "With"]);
    eq("…the email comes from the notes when the lead has none", rows.find((r) => r.key === "email")?.value, "tom.savage23@gmail.com");
    eq("…ten details, as the caller gave them", rows.length, 10);
    eq("nothing known is nothing shown", capturedRows({ name: "Caller", notes: "" }), []);
    eq("a message with no visit has no visit rows", capturedRows({ name: "Dan", notes: "Job: deck" }).map((r) => r.key), ["job", "name"]);
  }

  // ── the confirmation ─────────────────────────────────────────────────────────
  {
    const t = bookedText({ company: "Cosmic Painting LLC", service: "Free estimate", when: "Thu, Nov 5 · 2:00 PM", who: "Jack", address: "400 Church St, Kissimmee, FL 34741", manageHref: "https://www.jobflex.app/book/manage/abc123" });
    eq("the text: what, when, with whom, where, how to change it, how to stop", t, "Cosmic Painting LLC: you're booked — Free estimate, Thu, Nov 5 · 2:00 PM with Jack at 400 Church St, Kissimmee, FL 34741. Change or cancel: https://www.jobflex.app/book/manage/abc123 Reply STOP to opt out.");
    const long = bookedText({ company: "Cosmic Painting LLC", service: "Free estimate", when: "Thu, Nov 5 · 2:00–4:00 PM arrival", who: "Jack", address: "400 Church Street, Building 7, Suite 300, behind the old mill and past the second gate, ".repeat(3), manageHref: "https://www.jobflex.app/book/manage/abcdefghijklmnopqrstuvwxyz0123456789" });
    check("a long address is shortened — the text still fits one message", long.length <= 320, long.length);
    check("…and the link and the opt-out are whole", long.endsWith("https://www.jobflex.app/book/manage/abcdefghijklmnopqrstuvwxyz0123456789 Reply STOP to opt out."));
    const bare = bookedText({ company: null, service: "Roof inspection", when: "Mon, Nov 23 · 8:00 AM", who: null, address: null, manageHref: "https://x.test/m/1" });
    eq("no name, no address: neither is made up", bare, "Your contractor: you're booked — Roof inspection, Mon, Nov 23 · 8:00 AM. Change or cancel: https://x.test/m/1 Reply STOP to opt out.");
    check("the brief asks before the text and keeps the answer in the notes", /Can I text the confirmation to this number\?/.test(CONFIRM_BY_TEXT) && /Texts: yes/.test(CONFIRM_BY_TEXT) && /Never promise an email/.test(CONFIRM_BY_TEXT));
    check("a company that cannot text promises nothing in writing", /never promise one/i.test(NO_WRITTEN_CONFIRMATION) && !/Texts: yes/.test(NO_WRITTEN_CONFIRMATION));
  }

  // ── the tools and the instructions ───────────────────────────────────────────
  {
    const voiceServer = (await import(pathToFileURL(path.resolve(ROOT, "voice/call.mjs")).href)) as { TOOLS: Array<{ name: string }> };
    check("the voice server's tools are the app's, word for word", JSON.stringify(voiceServer.TOOLS) === JSON.stringify(DESK_TOOLS));
    const names = DESK_TOOLS.map((t) => t.name);
    eq("check_time is one of the desk's tools, right after open_times", names.slice(0, 3), ["open_times", "check_time", "book_visit"]);
    check("…and the browser test runs it", (TEST_TOOL_NAMES as readonly string[]).includes("check_time"));
    const checkTool = DESK_TOOLS.find((t) => t.name === "check_time") as unknown as { parameters: { properties: Record<string, unknown>; required: string[] } };
    eq("…it takes the day (required), the time, a part of the day and the service", [Object.keys(checkTool.parameters.properties), checkTool.parameters.required], [["day", "time", "part", "service"], ["day"]]);
    const book = DESK_TOOLS.find((t) => t.name === "book_visit") as unknown as { description: string; parameters: { properties: { time_id: { description: string }; notes: { description: string } } } };
    check("book_visit takes a time from either list", /open_times or check_time/.test(book.description) && /open_times or check_time/.test(book.parameters.properties.time_id.description));
    check("…and the notes carry the caller's answer about texts", /Texts: yes/.test(book.parameters.properties.notes.description));
    const manner = deskManner("Acme Roofing", { recorded: true, canTransfer: false }).join("\n");
    check("the instructions: a caller's own time is checked, never answered from memory", /call check_time/.test(manner) && /Never say a time is open or taken from memory/.test(manner));
    check("…and the desk says who is coming when the time has a name", /You'll be meeting with Jack/.test(manner));
    const call = read("voice/call.mjs");
    check("the voice server sends a tool of its own list that it does not run itself to the app", /toolsFor\(this\.brief\)\.some\(\(t\) => t\.name === name\)/.test(call));
    check("…and passes on who is coming", /with: r\.with/.test(call));
    const live = read("src/lib/aiDesk/liveCall.ts");
    check("every desk call's brief brings the desk's tools (and call_back beside them when the desk can dial, 2026-11-23)", /tools: \[\.\.\.\(smart \? smart\.tools : deskCallTools\(\)\), \.\.\.\(canBack \? \[CALL_BACK_TOOL\] : \[\]\)\]/.test(live));
    check("the caller's yes is kept before the confirmation goes", live.indexOf("recordTextConsent(organizationId, phone") > 0 && live.indexOf("recordTextConsent(organizationId, phone") < live.indexOf('kind: "desk-booked"'));
    const route = read("src/app/api/desk/tool/route.ts");
    check("check_time is answered only on an ordinary desk call", /!r\.token\.kind && name === "check_time"/.test(route));
  }

  console.log(fails ? `desk-asked-time: ${fails} FAILED, ${n - fails} ok` : `desk-asked-time: ${n} checks ok`);
  process.exit(fails ? 1 : 0);
}
void main();
