// THE OPERATOR'S NEW ENGINE (2026-11-13, owner: "understand me better and speak back faster … the best voice
// recognition and even accents"): who gets it while it is tested, the company's own words the ears are given, what
// the new models are asked, the prompt's order (what never changes first, so OpenAI keeps it ready), and the readout.
// 2026-11-16 ("instant, but not mess with what I want to do"): what our code looks up, or answers outright, before
// the model (lib/assistant/quickAsks — the instant lane).
// Pure — the routes and the screens are walked on the stand (qa/walks/operator-speed.walk.ts).
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/assistant-speed.check.ts
import "../_lib/_server-only";
import { KEYWORDS_MAX, MY_WORDS_MAX, NEW_BRAIN_MODEL, NEW_EARS_MODEL, brainOptions, engineFor, keywordsFrom, newEarsParams, parseMyWords, secs, speedLine, streetOf, tidyWord, tidyWords } from "../../../src/lib/assistant/words";
import { parsePrefs, DEFAULT_PREFS } from "../../../src/lib/assistant/prefs";
import { systemPrompt } from "../../../src/lib/assistant/engine";
import { earlyAsk, instantReply, mayAskMore, type InstantKind, type ReplyStyle } from "../../../src/lib/assistant/quickAsks";
import { TOOLS } from "../../../src/lib/assistant/tools";
import type { AssistantActor } from "../../../src/lib/assistant/actor";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};

// ── who gets it ────────────────────────────────────────────────────────────────────────────────────────────────────
check("a platform admin is on the new engine unless they switched back", engineFor(true, null) === "new" && engineFor(true, "new") === "new" && engineFor(true, "classic") === "classic");
check("everyone else stays on the engine before, whatever was saved", engineFor(false, null) === "classic" && engineFor(false, "new") === "classic");
check("the settings keep the switch and the words; anything odd reads as unset", parsePrefs(JSON.stringify({ engine: "classic", words: ["Snohomish", "  ", "Snohomish", 7] })).engine === "classic" && parsePrefs(JSON.stringify({ engine: "classic", words: ["Snohomish", "  ", "Snohomish", 7] })).words.join() === "Snohomish" && parsePrefs(JSON.stringify({ engine: "fastest" })).engine === null && DEFAULT_PREFS.engine === null && DEFAULT_PREFS.words.length === 0);

// ── the words ──────────────────────────────────────────────────────────────────────────────────────────────────────
check("a word is one line, no angle brackets, trimmed and cut", tidyWord("  Trex <b>Transcend</b>\nLineage ") === "Trex b Transcend /b Lineage" && tidyWord("x".repeat(80)).length === 48 && tidyWord(7) === "");
check("a list drops the empty, the one-letter and the repeated (case aside)", tidyWords(["Mike", "mike", " ", "A", "Ana", null]).join() === "Mike,Ana");
check("my words: a line or a comma each, sixty at most", parseMyWords("Snohomish\nPresidential shingles, Dmitriy;Trex").join("|") === "Snohomish|Presidential shingles|Dmitriy|Trex" && parseMyWords(Array.from({ length: 90 }, (_, i) => `word${i}`).join("\n")).length === MY_WORDS_MAX);
check("the street of an address, without the house number or the unit", streetOf("12103 202nd St SE, Snohomish, WA 98296") === "202nd St SE" && streetOf("4518B 132nd Ave NE Apt 4") === "132nd Ave NE" && streetOf("77 Lakeview Dr") === "Lakeview Dr" && streetOf("PO Box 12") === "" && streetOf(null) === "");
{
  const k = keywordsFrom({
    mine: ["Presidential shingles", "Dmitriy"],
    crew: ["Mike Alvarez", "Ana"],
    clients: [{ name: "Sarah Lee", address: "12103 202nd St SE", city: "Snohomish" }, { name: "John Smith", address: null, city: "Bellevue" }],
    leads: [{ name: "Kowalczyk Family", address: "77 Lakeview Dr, Kirkland", city: "Kirkland" }],
  });
  check("keywords: my words first, then the crew (full name and first name), the clients and leads", k.slice(0, 8).join("|") === "Presidential shingles|Dmitriy|Mike Alvarez|Mike|Ana|Sarah Lee|John Smith|Kowalczyk Family", k.slice(0, 8));
  check("…then their cities and streets, then the trade's words", k.includes("Snohomish") && k.includes("202nd St SE") && k.includes("Lakeview Dr") && k.includes("EagleView") && k.indexOf("Snohomish") > k.indexOf("Kowalczyk Family") && k.indexOf("EagleView") > k.indexOf("Lakeview Dr"));
  const many = keywordsFrom({ mine: [], crew: [], clients: Array.from({ length: 300 }, (_, i) => ({ name: `Client ${i}`, address: `${i} Elm${i} St`, city: `Town${i}` })) });
  check(`never more than ${KEYWORDS_MAX}, and the names leave room for the places and the brands`, many.length === KEYWORDS_MAX && many.filter((w) => w.startsWith("Client")).length === 75 && many.some((w) => w.startsWith("Town")));
}

// ── what the new models are asked ──────────────────────────────────────────────────────────────────────────────────
{
  const p = newEarsParams("en", "JobFlex words…", ["Sarah Lee", "Snohomish"]);
  check("the ears: gpt-transcribe, the language as a list, the prompt and the keywords", p.model === NEW_EARS_MODEL && NEW_EARS_MODEL === "gpt-transcribe" && p.languages.join() === "en" && p.prompt === "JobFlex words…" && p.keywords?.join() === "Sarah Lee,Snohomish" && !("language" in p));
  const bare = newEarsParams("ru", null, []);
  check("…another language has no English word list, and no keywords are sent when there are none", bare.languages.join() === "ru" && !("prompt" in bare) && !("keywords" in bare));
  check("the brain: a GPT-6 model with its thinking off (a tool call needs that), no temperature", NEW_BRAIN_MODEL === "gpt-6-luna" && brainOptions("gpt-6-luna").reasoning_effort === "none" && brainOptions("gpt-6-luna").temperature === undefined);
  check("…a GPT-5 or o-series model thinks briefly; the others take the temperature they always had", brainOptions("gpt-5.4-mini").reasoning_effort === "low" && brainOptions("o4-mini").reasoning_effort === "low" && brainOptions("gpt-4o").temperature === 0.2 && brainOptions("gpt-4.1").reasoning_effort === undefined);
}

// ── the prompt's order ─────────────────────────────────────────────────────────────────────────────────────────────
{
  const a: AssistantActor = { organizationId: "o1", userId: "u1", role: "OWNER", channel: "app", timezone: "America/Los_Angeles", orgName: "Summit Ridge Roofing", userName: "Dmitriy" };
  const b: AssistantActor = { ...a, organizationId: "o2", userId: "u2", orgName: "Lakeside Decks", userName: "Ana" };
  const t1 = new Date("2026-11-13T18:00:00Z"), t2 = new Date("2026-11-14T03:41:00Z");
  const fa = systemPrompt(a, t1, null, [], TOOLS, "", true, { words: ["Snohomish"] });
  const fb = systemPrompt(b, t2, "Send PRO-12 to Sarah Lee?", ["proposalId=p1"], TOOLS, "", true, { words: [] });
  const cut = (s: string) => s.slice(0, s.indexOf("THIS CONVERSATION"));
  check("new engine: everything before the moment is the same for any company at any time", fa.includes("THIS CONVERSATION") && cut(fa) === cut(fb) && cut(fa).length > 20000, { a: cut(fa).length, b: cut(fb).length });
  check("…and the moment still says who, when, their own words and what waits", /for Summit Ridge Roofing, a contracting business\. You help Dmitriy \(role OWNER\)/.test(fa) && /Today's date is 2026-11-13/.test(fa) && /THEIR OWN WORDS[^\n]*Snohomish/.test(fa) && /WAITING FOR THEIR ANSWER: "Send PRO-12/.test(fb) && !/THEIR OWN WORDS/.test(fb));
  const ca = systemPrompt(a, t1, null, [], TOOLS, "", true);
  check("the engine before: the prompt as it always was — who on the first line, the clock on the second", ca.startsWith("You are the JobFlex AI Operator for Summit Ridge Roofing") && ca.split("\n")[1].startsWith("Now: ") && !ca.includes("THIS CONVERSATION") && !ca.includes("THEIR OWN WORDS"));
  const rules = (s: string) => s.slice(s.indexOf("RULES"), s.indexOf("- SPOKEN"));
  check("the rules and what the tools do are word for word the same on both", rules(fa) === rules(ca) && rules(fa).length > 15000);
}

// ── the readout ────────────────────────────────────────────────────────────────────────────────────────────────────
{
  const server = { turnMs: 2100, modelMs: 1900, rounds: 2, model: "gpt-6-luna", engine: "new" as const };
  check("seconds to one decimal", secs(1840) === "1.8 s" && secs(0) === "0.0 s" && secs(-5) === "0.0 s");
  check("a spoken turn: the whole wait from the last word, then its three parts", speedLine({ sentMs: 1800, heardMs: 600, answeredMs: 2300, voiceMs: 500, server }) === "Speed test · 4.6 s from your last word to its voice · sent after 1.8 s (written down in 0.6 s) · answered in 2.3 s (model 1.9 s, 2 rounds, gpt-6-luna) · voice after 0.5 s", speedLine({ sentMs: 1800, heardMs: 600, answeredMs: 2300, voiceMs: 500, server }));
  check("…before the voice starts (or muted) it runs to the answer", speedLine({ sentMs: 1800, heardMs: null, answeredMs: 2300, voiceMs: null, server }) === "Speed test · 4.1 s from your last word to the answer · sent after 1.8 s · answered in 2.3 s (model 1.9 s, 2 rounds, gpt-6-luna)");
  // 2026-11-13, the owner's first try ("sent after 22.7 s"): the line says how the pause was noticed and what was waited for.
  check("words that sounded unfinished: the line says the rest of the sentence was waited for", speedLine({ sentMs: 4700, heardMs: 1000, answeredMs: 2300, voiceMs: null, ears: "meter", rest: true, server }) === "Speed test · 7.0 s from your last word to the answer · sent after 4.7 s (written down in 1.0 s, waited for the rest of the sentence) · answered in 2.3 s (model 1.9 s, 2 rounds, gpt-6-luna)");
  check("no level could be read from the microphone: no last word to count from, and the line says so", speedLine({ sentMs: null, heardMs: 1000, answeredMs: 2300, voiceMs: 500, ears: "timed", rest: false, server }) === "Speed test · the microphone's level could not be read, heard in timed pieces (written down in 1.0 s) · answered in 2.3 s (model 1.9 s, 2 rounds, gpt-6-luna) · voice after 0.5 s");
  check("…a timed turn never shows a 'sent after', whatever number came with it", !/sent after/.test(speedLine({ sentMs: 22700, heardMs: 1000, answeredMs: 3400, voiceMs: null, ears: "timed", rest: false, server })));
  check("the share of the prompt OpenAI had kept ready is in the model part when it is told", speedLine({ sentMs: null, heardMs: null, answeredMs: 900, voiceMs: null, server: { ...server, cachedPct: 96 } }) === "Speed test · answered in 0.9 s (model 1.9 s, 2 rounds, gpt-6-luna, cache 96%)" && speedLine({ sentMs: null, heardMs: null, answeredMs: 900, voiceMs: null, server: { ...server, cachedPct: 0 } }).endsWith("cache 0%)") && !/cache/.test(speedLine({ sentMs: null, heardMs: null, answeredMs: 900, voiceMs: null, server: { ...server, cachedPct: null } })));
  check("a typed turn says only how long the answer took; one answered without the model has no model part", speedLine({ sentMs: null, heardMs: null, answeredMs: 900, voiceMs: null, server }) === "Speed test · answered in 0.9 s (model 1.9 s, 2 rounds, gpt-6-luna)" && speedLine({ sentMs: null, heardMs: null, answeredMs: 300, voiceMs: null, server: { ...server, modelMs: 0, rounds: 0, model: null } }) === "Speed test · answered in 0.3 s");
}

// ── asked before the model: the instant lane (2026-11-16) ─────────────────────────────────────────────────────────
{
  // 7 AM in Seattle on the 16th; "tomorrow" is the 17th on the company's clock — at 11:30 at night too.
  const NOW = new Date("2026-11-16T15:00:00Z");
  const LATE = new Date("2026-11-17T07:30:00Z");
  const TZ = "America/Los_Angeles";
  const is = (t: string) => {
    const r = earlyAsk(t, NOW, TZ);
    return r ? `${r.tool}${r.instant ? " instant" : ""}` : "model";
  };
  const all = (list: string[], want: string) => list.filter((t) => is(t) !== want);
  let off = all(["What's on today?", "What’s on today?", "whats on for today", "Hey, what needs my attention today?", "what should I do first", "OK so what should we do now please", "Today's list"], "today instant");
  check("the plainest Today questions are answered outright", !off.length, off);
  off = all(["what do I have today", "Who owes me money?", "any new leads", "How are we doing today?", "today's plan", "Что у меня на сегодня?", "¿Qué tengo para hoy?"], "today");
  check("…one part of the list, the day's plan or another language: looked up early, and the model answers", !off.length, off);
  off = all(["Which proposals aren't signed yet?", "what proposals haven't been signed", "Any unsigned proposals?"], "open_proposals instant");
  check("unsigned proposals are answered outright; 'who should I follow up with' goes to the model with them", !off.length && is("who should I follow up with") === "open_proposals", off);
  off = all(["What's on tomorrow?", "what's on for tomorrow", "What do I have tomorrow?", "what's my schedule for tomorrow", "Tomorrow's schedule", "anything on tomorrow", "what does tomorrow look like", "What's on my calendar today?", "today's schedule", "what's happening today"], "schedule instant");
  check("a day's calendar, today or tomorrow, is answered outright", !off.length, off);
  const tomorrow = earlyAsk("what's on tomorrow", NOW, TZ);
  check("…on the company's clock: tomorrow is the 17th, late at night as well; today is the 16th", JSON.stringify(tomorrow?.args) === JSON.stringify({ from: "2026-11-17", to: null }) && tomorrow?.label === "Tomorrow" && earlyAsk("what's on tomorrow", LATE, TZ)?.args.from === "2026-11-17" && earlyAsk("today's schedule", NOW, TZ)?.args.from === "2026-11-16" && earlyAsk("today's schedule", NOW, TZ)?.label === "Today", tomorrow);
  off = all(["How much did we make?", "how much have we made this month", "how much money did we make this month", "What's our profit?", "what's the profit so far this month", "how much did we make last month", "what was our profit last month"], "money instant");
  check("a month's money, this month or last, is answered outright", !off.length && earlyAsk("how much did we make last month", NOW, TZ)?.args.period === "last_month" && earlyAsk("what's our profit", NOW, TZ)?.args.period === "this_month", off);
  check("…'are we better than last month' is a judgement: looked up early, and the model answers", is("are we doing better than last month") === "money");
  off = all(["what's on today and text the crew", "what's on friday", "what's on tomorrow for Mike", "is Mike busy tomorrow", "what's on today for Mike", "who owes me money and how much", "which proposals aren't signed for Sarah", "unsigned proposals from last month", "how much did we make on the Miller deck", "", "1"], "model");
  check("anything more than the plain question goes to the model as before", !off.length, off);
  check("a single change asked plainly ends at its read-back; two asks keep the model's round", !mayAskMore("text Mike I'm running late") && mayAskMore("put it on Monday and tell the crew") && mayAskMore("send it, then remind her"));

  const say = (instant: InstantKind, data: unknown, style: ReplyStyle, label = "") => instantReply({ instant, label }, data, style);
  const words = (s: string | null) => (s ?? "").split(/\s+/).filter(Boolean).length;
  const item = (title: string, labels: string[] = [], more = 0) => ({ title, why: "", count: labels.length, amount: null, items: labels.map((label) => ({ label, detail: "", amount: null })), more });
  const today = (checks: unknown[], onSiteNow: unknown[] = []) => ({ heading: "Monday, November 16", line: "", checks, owed: null, onSiteNow, paidToday: null });
  const five = [item("3 payments overdue", ["Sarah Miller", "Tom Lee", "Ana Ruiz", "Bo Chen", "Jo Park"], 4), item("2 leads not called back", ["Bo Chen", "Jo Park"]), item("1 proposal expiring within 3 days", ["Miller deck"]), item("The AI desk called 3 leads · 1 booked"), item("2 follow-ups due")];
  check("Today, nothing open: a plain all-clear, with who is on site", say("today", today([]), "spoken") === "Nothing's waiting on you today." && say("today", today([], [{ title: "Miller deck" }, { title: "Lee fence" }]), "spoken") === "Nothing's waiting on you today. On site now: Miller deck and Lee fence.");
  check("Today, read aloud: the count and the checks", say("today", today([item("1 payment overdue")]), "spoken") === "One thing today: 1 payment overdue." && say("today", today(five.slice(0, 2)), "spoken") === "2 things today: 3 payments overdue and 2 leads not called back.");
  let r = say("today", today(five), "spoken");
  check("…five: the first three, under the spoken rule's 30 words", r === "5 things today. First: 3 payments overdue, 2 leads not called back and 1 proposal expiring within 3 days." && words(r) <= 30, r);
  check("…eight handed over means at least eight", (say("today", today([...five, item("a"), item("b"), item("c")]), "spoken") ?? "").startsWith("At least 8 things today. First: "));
  r = say("today", today(Array.from({ length: 3 }, (_, i) => item(`${i + 1} ${"very ".repeat(9)}long check title here`))), "spoken");
  check("…long titles: fewer are read, so it stays under 30 words", words(r) <= 30 && (r ?? "").startsWith("3 things today. First: "), r);
  r = say("today", today(five), "text");
  check("Today, typed: a short list with the names, the brief's dots read as commas", r === "5 things today:\n• 3 payments overdue — Sarah Miller, Tom Lee and 7 more\n• 2 leads not called back — Bo Chen, Jo Park\n• 1 proposal expiring within 3 days — Miller deck\n• The AI desk called 3 leads, 1 booked\n• 2 follow-ups due", r);
  check("…past five the rest is on the Today list; who is on site comes last", (say("today", today([...five, item("6th")], [{ title: "Miller deck" }]), "text") ?? "").endsWith("…and 1 more on the Today list.\nOn site now: Miller deck."));

  const prop = (client: string | null, title: string, sent: string, opened: string) => ({ id: "p", title, client, total: "$12,400", sent, opened });
  const four = [prop("Sarah Miller", "Deck rebuild", "Mon, Nov 2", "not opened yet"), prop("Tom Lee", "Fence", "Wed, Nov 4", "opened once, last Thu, Nov 5"), prop("Sarah Miller", "Pergola", "Fri, Nov 6", "not opened yet"), prop(null, "Lakeview roof", "Sat, Nov 7", "not opened yet")];
  const six = ["Ana", "Bo", "Cy", "Di", "Ed", "Flo"].map((n, i) => prop(`${n} Smith`, `Job ${i}`, `Mon, Nov ${i + 1}`, "not opened yet"));
  check("unsigned, none waiting", say("unsigned", { proposals: [] }, "spoken") === "No proposals are waiting on a signature.");
  check("…one, read aloud: when it went out and was read, the weekdays left to the screen", say("unsigned", { proposals: [prop("Sarah Miller", "Deck rebuild", "Mon, Nov 2", "opened twice, last Tue, Nov 10")] }, "spoken") === "One proposal waiting on a signature: Sarah Miller (sent Nov 2, opened twice, last Nov 10).");
  r = say("unsigned", { proposals: four }, "spoken");
  check("…a client named once, the title when there's no client", r === "4 proposals waiting on a signature, oldest first: Sarah Miller (sent Nov 2, not opened yet), then Tom Lee and Lakeview roof.", r);
  r = say("unsigned", { proposals: six }, "spoken");
  check("…six: the oldest, two more by name, the rest counted, under 30 words", r === "6 proposals waiting on a signature, oldest first: Ana Smith (sent Nov 1, not opened yet), then Bo Smith, Cy Smith and 3 more." && words(r) <= 30, r);
  r = say("unsigned", { proposals: six }, "text");
  check("…typed: five lines with the price and the dates, then the rest", (r ?? "").split("\n").length === 7 && (r ?? "").includes("• Ana Smith — Job 0 · $12,400 · sent Mon, Nov 1 · not opened yet") && (r ?? "").endsWith("…and 1 more."), r);
  check("…fifteen read means at least fifteen", (say("unsigned", { proposals: Array.from({ length: 15 }, (_, i) => prop(`Client ${i}`, `Job ${i}`, "Mon, Nov 2", "not opened yet")) }, "spoken") ?? "").startsWith("At least 15 proposals waiting on a signature"));
  check("a text message stays under 300 characters", (say("unsigned", { proposals: six }, "sms") ?? "x".repeat(301)).length <= 300);

  const slot = (when: string, title: string, client: string | null = null, crew: string[] = []) => ({ kind: "job", when, title, client, crew });
  const cal = (items: unknown[]) => ({ from: "Tue, Nov 17", to: "Tue, Nov 17", items });
  check("a day's calendar, empty", say("schedule", cal([]), "spoken", "Tomorrow") === "Nothing on the calendar tomorrow.");
  r = say("schedule", cal([slot("Tue, Nov 17, 9:00 AM–2:00 PM", "Deck build", "Sarah Miller", ["Mike", "Jo"])]), "spoken", "Tomorrow");
  check("…one, read aloud by its start, on the hour without the :00 (the clock's narrow space too)", r === "Tomorrow: 9 AM Deck build for Sarah Miller.", r);
  const day3 = [slot("Mon, Nov 16, 8:00 AM – Wed, Nov 18, 5:00 PM", "Lee fence"), slot("Tue, Nov 17, 8:30 AM–12:00 PM", "Deck for Sarah Miller", "Sarah Miller"), slot("Tue, Nov 17, 1:00 PM–2:00 PM", "Site visit", "Tom Lee")];
  r = say("schedule", cal(day3), "spoken", "Tomorrow");
  check("…one begun the day before is continuing; a client in the title isn't said twice", r === "Tomorrow: Lee fence, continuing, 8:30 AM Deck for Sarah Miller and 1 PM Site visit for Tom Lee." && words(r) <= 30, r);
  r = say("schedule", cal([...day3, slot("Tue, Nov 17, 3:00 PM–4:00 PM", "Gate repair"), slot("Tue, Nov 17, 4:30 PM–5:00 PM", "Call back")]), "spoken", "Tomorrow");
  check("…five: the count, then the first three", (r ?? "").startsWith("Tomorrow, 5 things. First: Lee fence, continuing, 8:30 AM") && words(r) <= 30, r);
  r = say("schedule", cal([slot("Tue, Nov 17, 9:00 AM–2:00 PM", "Deck build", "Sarah Miller", ["Mike", "Jo"]), slot("Mon, Nov 16, 8:00 AM – Wed, Nov 18, 5:00 PM", "Lee fence")]), "text", "Tomorrow");
  check("…typed: the day, then each with its hours and its crew", r === "Tomorrow, Tue, Nov 17:\n• 9:00 AM–2:00 PM · Deck build for Sarah Miller · Mike, Jo\n• Mon, Nov 16, 8:00 AM – Wed, Nov 18, 5:00 PM · Lee fence", r);

  const month = { period: "Nov", collected: "$12,400", expenses: "$3,100", profit: "$9,300", lastMonth: { period: "Oct", collected: "$20,000", profit: "$8,000" } };
  check("money, read aloud: the month's three figures", say("money", month, "spoken", "This month so far") === "This month so far: $12,400 collected, $3,100 in expenses, $9,300 profit.");
  r = say("money", month, "text", "This month so far");
  check("…typed: the month by name, last month under it", r === "This month so far (Nov): $12,400 collected · $3,100 expenses · $9,300 profit\nLast month (Oct): $20,000 collected · $8,000 profit", r);
  check("…last month on its own", say("money", { ...month, period: "Oct", lastMonth: null }, "spoken", "Last month") === "Last month: $12,400 collected, $3,100 in expenses, $9,300 profit.");
  check("data not in the shape expected → no instant answer (the model answers)", say("today", { proposals: [] }, "spoken") === null && say("unsigned", { checks: [] }, "text") === null && say("today", null, "spoken") === null && say("schedule", { items: [] }, "spoken", "Tomorrow") === null && say("money", { error: "No figures for that month." }, "spoken", "Last month") === null);
}

console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);
