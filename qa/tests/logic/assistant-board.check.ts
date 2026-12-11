// The Operator's board (lib/assistant/board, 2026-12-03 — the owner's two demos of the screen that is to be the App
// Store app: "when the results coming back it should show as well, and offer to open it, actual proposal or deck or
// anything"). The conversation read as tasks — the pure part: which lines start a card and which answer one, a card's
// state and colour from its change, what it offers to open (the records the answer names, the ones its words mention
// first) and the next step; the notes a reply is kept with (shared packMeta / metaOf); and the glue read from the
// source: the engine keeps those notes with every reply, the screen is a platform admin's, and it never pretends to
// pause a request.
//
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/assistant-board.check.ts
import "../_lib/_server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ELSE_EVERY_MS, ELSE_LINES, FOLLOW_IDLE_MS, afterSaid, boardFrom, buildingNow, cardText, countLine, expectsAnswer, firstLine, isAnswerLine, isTapLine, kindOf, madeFrom, nextFor, opensFor, showFor, spokenResult, titleOf, tookWords, TRY_SAYING } from "../../../src/lib/assistant/board";
import { parsePrefs } from "../../../src/lib/assistant/prefs";
import { DEFAULT_HEAR_MODEL, FALLBACK_HEAR_MODEL, HEAR_SAMPLE_RATE, hearConfig, hearKeywords, hearSession } from "../../../src/lib/assistant/liveEars";
import { MADE_UP, OTHER_SCRIPT, cleanHeard } from "../../../src/lib/assistant/heard";
import { cleanClientTimes } from "../../../src/lib/assistant/traceShape";
import { speechParts } from "../../../src/components/v3/deck-voice/use-deck-speech";
import { metaOf, packMeta, type AssistantFeed, type FeedAction, type FeedMessage, type WorkItem } from "../../../src/lib/assistant/shared";
import { CARDS_KEPT, CARD_TOOLS, RECORD_HREF, asksForOne, calledOff, cardsFor, cardsFrom, cleanCards, keepCards, mergeCards, toneOf } from "../../../src/lib/assistant/cards";
import { BEGINNING, parseThreads, spansWhere, startThread, switchThread, threadRows } from "../../../src/lib/assistant/threadsShared";
import { EMPTY_TURN, takeEvent, type LiveTurn } from "../../../src/lib/assistant/stream";
import { APP_HREF, CLASSIC_HREF, MOBILE_HREF, operatorHref } from "../../../src/components/v3/assistant/events";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail !== "" ? ` — ${JSON.stringify(detail)}` : ""}`);
};
const src = (rel: string) => readFileSync(join(__dirname, "../../../", rel), "utf8");

const NOW = new Date("2026-12-03T18:00:00.000Z");
const at = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();
const rec = (kind: WorkItem["kind"], id: string, label: string): WorkItem => ({ kind, id, label, at: at(5) });
let n = 0;
const msg = (direction: "IN" | "OUT", body: string, min: number, more: Partial<FeedMessage> = {}): FeedMessage => ({ id: `m${++n}`, direction, body, createdAt: at(min), action: null, ...more });
const action = (tool: string, status: FeedAction["status"], more: Partial<FeedAction> = {}): FeedAction => ({ id: `a-${tool}-${status}`, tool, status, readback: `Read back: ${tool}.`, result: null, createdAt: at(9), facts: [], progress: null, link: null, records: [], ...more });
const feedOf = (messages: FeedMessage[], awaiting: FeedAction | null = null): AssistantFeed => ({ messages, awaiting, usage: { used: 3, limit: 300 }, lang: "en-US" });

// ── a reply's notes ──
{
  const packed = packMeta({ records: [rec("proposal", "p1", "Smith roof replacement"), rec("client", "c1", "Dana Smith")], tools: ["find", "find", "open_proposals"], ms: 1234.6 });
  const back = metaOf(packed, at(1));
  check("a reply's notes are kept as names, ids, tools and a time — and read back the same", back !== null && back.records.length === 2 && back.records[0].id === "p1" && back.records[0].label === "Smith roof replacement" && back.records[0].at === at(1), back);
  check("…a tool is noted once, the time in whole milliseconds", back?.tools.join() === "find,open_proposals" && back?.ms === 1235);
  check("nothing to keep is kept as nothing", packMeta({ records: [], tools: [], ms: null }) === null && packMeta({}) === null);
  check("at most eight records and twelve tools are kept", (metaOf(packMeta({ records: Array.from({ length: 20 }, (_, i) => rec("client", `c${i}`, `Client ${i}`)), tools: Array.from({ length: 30 }, (_, i) => `t${i}`) }), at(0))?.records.length ?? 0) === 8 && (metaOf(packMeta({ tools: Array.from({ length: 30 }, (_, i) => `t${i}`) }), at(0))?.tools.length ?? 0) === 12);
  check("notes that are not of the shape are left out, never thrown on", metaOf("not json", at(0)) === null && metaOf(null, at(0)) === null && metaOf(JSON.stringify({ records: [{ kind: "invoice", id: "x" }, { kind: "client" }, { kind: "client", id: "c9", label: 5 }], tools: "find", ms: -4 }), at(0))?.records.length === 1);
  check("…an id too long to be one of ours is left out", metaOf(JSON.stringify({ records: [{ kind: "client", id: "x".repeat(80), label: "A" }] }), at(0))?.records.length === 0);
}

// ── words ──
{
  check("a card's text has no link and no tap prompt (it has its own buttons)", cardText("Sent to Dana. Open it: https://www.jobflex.app/dashboard/proposals/abc123 Tap Do it to go ahead, or Cancel.") === "Sent to Dana.", cardText("Sent to Dana. Open it: https://www.jobflex.app/dashboard/proposals/abc123 Tap Do it to go ahead, or Cancel."));
  check("…the PIN prompt and the texting prompts go too", cardText("Pay $500 to Ace Plumbing? Enter your PIN and tap Do it, or Cancel.") === "Pay $500 to Ace Plumbing?" && cardText("Send it? Reply YES to do it, or NO.") === "Send it?");
  check("the first sentence is the card's face — a price's point or a time's is not its end", firstLine("You collected $12,480.50 last month. Three invoices are still open.") === "You collected $12,480.50 last month." && firstLine("Tomorrow: 9:30 a.m. site visit at Lee's, then the Smith roof. Mike's crew is on both.") === "Tomorrow: 9:30 a.m. site visit at Lee's, then the Smith roof.", firstLine("Tomorrow: 9:30 a.m. site visit at Lee's, then the Smith roof. Mike's crew is on both."));
  check("…a long one is cut at a word, with an ellipsis", firstLine("word ".repeat(80)).length <= 151 && firstLine("word ".repeat(80)).endsWith("…"));
  check("their words as a title: one line, a capital, no full stop, cut at a word", titleOf("  send the smith proposal.  ") === "Send the smith proposal" && titleOf("how much did we make last month and who still owes us money and what is on the calendar for tomorrow").endsWith("…") && titleOf("how much did we make last month and who still owes us money and what is on the calendar for tomorrow").length <= 65);
  check("how long it took, in words", tookWords(700) === "0.7 s" && tookWords(1650) === "1.7 s" && tookWords(125_000) === "2 min" && tookWords(null) === "");
}

// ── which lines are answers ──
{
  check("a tap on Do it or Cancel is an answer, not a request", isAnswerLine("Do it") && isAnswerLine("Do it (with PIN)") && isAnswerLine("Cancel") && isAnswerLine("yes") && isAnswerLine("the first one"));
  check("…a request is not", !isAnswerLine("Send the Smith proposal") && !isAnswerLine("What's on tomorrow?") && !isAnswerLine("no, make it Friday at nine"));
  check("…and a bare yes with nothing to answer is a request, as the engine takes it", !isAnswerLine("send it", false) && !isAnswerLine("yes", false) && isAnswerLine("Do it", false) && isTapLine("Cancel") && !isTapLine("yes"));
}

// ── what a card offers to open ──
{
  const records = [rec("proposal", "p1", "Lee fence"), rec("proposal", "p2", "Smith roof replacement"), rec("client", "c1", "Dana Smith"), rec("visit", "v1", "Site visit")];
  const opens = opensFor(records, "The Smith roof replacement proposal is $18,400, sent Monday.", ["find"]);
  check("the record the answer's own words name comes first", opens[0].href === "/dashboard/proposals/p2" && opens[0].label === "Open proposal" && opens[0].name === "Smith roof replacement", opens[0]);
  check("…then the others, each on its own page", opens.map((o) => o.href).join() === "/dashboard/proposals/p2,/dashboard/proposals/p1,/dashboard/client-detail?client=c1,/dashboard/visits/v1", opens.map((o) => o.href));
  check("…and only that one is what the answer is about", opens[0].about === true && opens.slice(1).every((o) => !o.about));
  const list = opensFor([rec("proposal", "p1", "Lee fence"), rec("proposal", "p2", "Smith roof replacement")], "Two proposals are waiting.", ["open_proposals"], null, "proposal");
  check("a list is about none of them: the list's own page comes first, then each record", list[0].href === "/dashboard/proposals" && list[0].kind === "page" && list.length === 3 && list.every((o) => !o.about), list.map((o) => o.href));
  check("…and no next step guesses at one of them", nextFor({ state: "done", kind: "proposal", asked: "how many proposals are waiting", action: null, opens: list }).length === 0);
  check("every kind of record has a page", opensFor([rec("lead", "l1", "A"), rec("job", "j1", "B"), rec("project", "pr1", "C"), rec("worker", "w1", "D")], null, []).map((o) => o.href).join() === "/dashboard/leads/l1,/dashboard/jobs/j1,/dashboard/projects/pr1,/dashboard/workers/w1");
  check("a plain look-up with no record opens the page it is about", opensFor([], "Two visits tomorrow.", ["schedule"])[0]?.href === "/dashboard/calendar" && opensFor([], null, ["money"])[0]?.label === "Open financials" && opensFor([], null, ["open_proposals"])[0]?.href === "/dashboard/proposals");
  check("what a change made is the first thing to open, once", opensFor([rec("proposal", "p9", "12 × 12 deck")], null, [], "/dashboard/proposals/p9").length === 1 && opensFor([rec("proposal", "p9", "12 × 12 deck")], null, [], "/dashboard/proposals/p9")[0].name === "12 × 12 deck");
  const sentRecords = [rec("client", "c1", "Dana Smith"), rec("proposal", "p2", "")];
  check("a card opens what it is about first: a sent proposal's card the proposal, before the client it went to", opensFor(sentRecords, "Sent to Dana Smith.", [], null, "proposal")[0].href === "/dashboard/proposals/p2" && opensFor(sentRecords, "Sent to Dana Smith.", [], null, "people")[0].href === "/dashboard/client-detail?client=c1");
  // (a client's record is client-detail, as the app's own lists open it — lib/roleRoutes; a crew member has their own page)
  check("every record opens on a page that exists", Object.entries(RECORD_HREF).every(([, f]) => { const path = f("x1").split("?")[0]; return ["/dashboard/proposals/x1", "/dashboard/client-detail", "/dashboard/leads/x1", "/dashboard/jobs/x1", "/dashboard/visits/x1", "/dashboard/projects/x1", "/dashboard/workers/x1"].includes(path); }) && /export default async function/.test(src("src/app/(dashboard)/dashboard/workers/[id]/page.tsx")), Object.values(RECORD_HREF).map((f) => f("x1")));
  check("two crew members are two ways in, each to their own page", opensFor([rec("worker", "w1", "Mike"), rec("worker", "w2", "Dana")], null, ["crew"], null, "crew").filter((o) => o.href.startsWith("/dashboard/workers/")).length === 2);
  check("six at most", opensFor(Array.from({ length: 12 }, (_, i) => rec("client", `c${i}`, `Client ${i}`)), null, []).length === 6);
}

// ── kinds and next steps ──
{
  check("a card's kind: its change's, else its look-ups', else its records'", kindOf(action("send_proposal", "DONE"), [], []) === "proposal" && kindOf(action("build_deck", "RUNNING"), [], []) === "build" && kindOf(null, ["find", "money"], []) === "money" && kindOf(null, ["find"], [rec("client", "c1", "Dana")]) === "people" && kindOf(null, [], []) === "answer");
  const found = { state: "done" as const, kind: "proposal" as const, asked: "find the smith proposal", action: null, opens: opensFor([rec("proposal", "p2", "Smith roof replacement")], null, []) };
  check("a proposal found offers to send it and to ask whether it was opened — by its own name", nextFor(found).map((x) => x.label).join() === "Send it,Did they open it?" && nextFor(found)[0].say === 'Send the proposal "Smith roof replacement"');
  check("money owed offers the reminder; money in general offers who owes", nextFor({ state: "done", kind: "money", asked: "who owes us money", action: null, opens: [] })[0]?.label === "Remind them" && nextFor({ state: "done", kind: "money", asked: "how much did we make last month", action: null, opens: [] })[0]?.label === "Who owes us?");
  check("a request that didn't go offers to try again, in their own words", nextFor({ state: "failed", kind: "answer", asked: "what's on tomorrow", action: null, opens: [] })[0]?.say === "what's on tomorrow");
  check("nothing is offered on a card that is working or waiting for a yes", nextFor({ ...found, state: "working" }).length === 0 && nextFor({ ...found, state: "needs" }).length === 0);
  check("there is something to try on an empty board", TRY_SAYING.length >= 3 && TRY_SAYING.every((s) => !isAnswerLine(s)));
}

// ── the conversation as tasks ──
{
  n = 0;
  const waiting = action("send_proposal", "AWAITING", { id: "a-wait", readback: "Send the Smith roof replacement proposal ($18,400) to Dana Smith by email? Tap Do it to go ahead, or Cancel.", records: [rec("proposal", "p2", "Smith roof replacement")] });
  const build = action("build_deck", "RUNNING", { id: "a-build", progress: null, readback: "On it: a 12 × 12 deck for Lee." });
  const sent = action("text_crew", "DONE", { id: "a-sent", result: "Sent to Mike and Ana." });
  const feed = feedOf(
    [
      msg("OUT", "Good morning. Two visits today and one proposal to follow up.", 240),
      msg("IN", "what's on tomorrow", 60),
      msg("OUT", "Tomorrow: 9:30 a.m. site visit at Lee's, then the Smith roof. Mike's crew is on both.", 59, { records: [rec("visit", "v1", "Site visit"), rec("job", "j1", "Smith roof")], tools: ["schedule"], ms: 900 }),
      msg("IN", "text the crew the schedule", 50),
      msg("OUT", "Text Mike and Ana tomorrow's schedule? Tap Do it to go ahead, or Cancel.", 49, { action: sent }),
      msg("IN", "Do it", 48),
      msg("OUT", "Sent to Mike and Ana.", 47),
      msg("IN", "build a 12 by 12 deck for lee", 30),
      msg("OUT", "On it: a 12 × 12 deck for Lee.", 29, { action: build }),
      msg("IN", "find the smith proposal", 20),
      msg("OUT", "The Smith roof replacement proposal is $18,400, sent Monday.", 19, { records: [rec("proposal", "p1", "Lee fence"), rec("proposal", "p2", "Smith roof replacement")], tools: ["find"], ms: 1400 }),
      msg("IN", "send it", 10),
      msg("OUT", waiting.readback, 9, { action: waiting }),
    ],
    waiting,
  );
  const board = boardFrom({ feed, now: NOW });
  const by = (asked: string | null) => board.tasks.find((t) => t.asked === asked);
  check("every request is a card, newest first; a tap on Do it is not one", board.tasks.length === 6 && board.tasks[0].asked === "send it" && !board.tasks.some((t) => t.asked === "Do it"), board.tasks.map((t) => t.asked));
  check("what the Operator said on its own is its own card", by(null)?.title === "From your operator" && by(null)?.state === "done");
  const sched = by("what's on tomorrow");
  check("an answer is done, with its first sentence, its time and the page to open", sched?.state === "done" && sched.chip === "Schedule ready" && sched.kind === "schedule" && sched.ms === 900 && sched.line?.startsWith("Tomorrow: 9:30 a.m.") === true && sched.opens.some((o) => o.href === "/dashboard/jobs/j1"), sched);
  const text = by("text the crew the schedule");
  check("the reply after a yes lands on the card of the change it answers", text?.state === "done" && text.chip === "Done" && text.text === "Sent to Mike and Ana." && text.kind === "crew", text);
  const deck = by("build a 12 by 12 deck for lee");
  check("a build under way is working, with its progress — begun is not nought", deck?.state === "working" && deck.kind === "build" && deck.progress !== null && deck.progress.at === 0 && deck.progress.of >= 2 && deck.opens.length === 0, deck?.progress);
  const found = by("find the smith proposal");
  check("the proposal the answer names opens first, and the next step is offered", found?.opens[0]?.href === "/dashboard/proposals/p2" && found.opens[0]?.about === true && found.next[0]?.label === "Send it" && found.chip === "Proposal found", found?.opens);
  const need = by("send it");
  check("the one open read-back needs a yes: its words without the tap prompt", need?.state === "needs" && need.waiting && need.chip === "Needs you" && need.text === "Send the Smith roof replacement proposal ($18,400) to Dana Smith by email?" && need.opens[0]?.href === "/dashboard/proposals/p2", need);
  check("the counts: one working, one needing a yes, the rest done today", board.counts.working === 1 && board.counts.needs === 1 && board.counts.done === 4 && board.counts.failed === 0, board.counts);
  check("…said in one line", countLine(board.counts) === "1 working · 4 done today · 1 needs you" && countLine({ working: 0, needs: 0, done: 0, failed: 0 }).startsWith("All quiet") && countLine({ working: 2, needs: 2, done: 0, failed: 1 }) === "2 working · 2 need you · 1 didn't go");

  // A newer read-back takes the older one's place: the older shows as expired, never as waiting.
  const older = action("book_visit", "AWAITING", { id: "a-older" });
  const b2 = boardFrom({ feed: feedOf([msg("IN", "book a visit with lee friday", 40), msg("OUT", "Book it?", 39, { action: older }), msg("IN", "send the smith proposal", 10), msg("OUT", waiting.readback, 9, { action: waiting })], waiting), now: NOW });
  check("only the open read-back takes a yes; one it replaced is off", b2.tasks.filter((t) => t.state === "needs").length === 1 && b2.tasks.find((t) => t.action?.id === "a-older")?.state === "off" && b2.tasks.find((t) => t.action?.id === "a-older")?.chip === "Expired");

  // The states of a change.
  // A change is given an id; the look-up before it read the name: the card has both.
  const named = boardFrom({ feed: feedOf([msg("IN", "send the smith proposal", 6), msg("OUT", "Send it?", 5, { action: action("send_proposal", "DONE", { id: "a-n", result: 'Sent "Smith roof replacement" to Dana.', records: [rec("client", "c1", "Dana Smith"), rec("proposal", "p2", "")] }), records: [rec("proposal", "p2", "Smith roof replacement")], tools: ["find", "send_proposal"] }), msg("IN", "Do it", 4), msg("OUT", 'Sent "Smith roof replacement" to Dana.', 3)]), now: NOW }).tasks[0];
  check("a sent proposal's card opens the proposal, by its name, and offers what follows", named.state === "done" && named.opens[0]?.href === "/dashboard/proposals/p2" && named.opens[0]?.name === "Smith roof replacement" && named.next[0]?.label === "Did they open it?", named.opens);
  const stateOf = (a: FeedAction) => boardFrom({ feed: feedOf([msg("IN", "do the thing", 5), msg("OUT", "ok", 4, { action: a })]), now: NOW }).tasks[0];
  check("a change that failed didn't go, and offers to try again", stateOf(action("send_proposal", "FAILED", { result: "No email on file." })).state === "failed" && stateOf(action("send_proposal", "FAILED", { result: "No email on file." })).text === "No email on file." && stateOf(action("send_proposal", "FAILED")).next[0]?.label === "Try again");
  check("a cancelled one is off and says so", stateOf(action("send_proposal", "CANCELED")).chip === "Cancelled" && stateOf(action("send_proposal", "EXPIRED")).chip === "Expired");
  check("a reminder set for later is done, as Set", stateOf(action("remind_me", "QUEUED")).state === "done" && stateOf(action("remind_me", "QUEUED")).chip === "Set");
  check("a build that landed is Ready and opens what it made", stateOf(action("build_deck", "DONE", { link: "/dashboard/proposals/p9", result: "Done: $14,969 with tax." })).chip === "Ready" && stateOf(action("build_deck", "DONE", { link: "/dashboard/proposals/p9" })).opens[0]?.href === "/dashboard/proposals/p9");

  // Words with no answer after them.
  const lost = feedOf([msg("IN", "what's on tomorrow", 30)]);
  check("their words with no answer after them didn't go — unless the request is still out", boardFrom({ feed: lost, now: NOW }).tasks[0].state === "failed" && boardFrom({ feed: lost, now: NOW }).tasks[0].text === "No answer came back. Ask again." && boardFrom({ feed: lost, busy: true, now: NOW }).tasks[0].state === "working");

  // The request that is out, and the line behind it.
  let turn = takeEvent(EMPTY_TURN, { t: "step", id: "0:0", tool: "money", label: "Money", kind: "read" });
  const live = boardFrom({ feed: feedOf([]), pending: "how much did we make last month", turn, queue: [{ id: "q:2", text: "who owes us" }, { id: "q:3", text: "what's on tomorrow" }], now: NOW });
  check("the request that is out is a working card that says what it is checking; the ones in line are Next, in order", live.tasks.length === 3 && live.tasks[2].id === "live" && live.tasks[2].state === "working" && live.tasks[2].kind === "money" && live.tasks[2].steps[0].label === "Money" && !live.tasks[2].steps[0].done && live.tasks[1].id === "q:2" && live.tasks[0].id === "q:3" && live.tasks[0].state === "next", live.tasks.map((t) => [t.id, t.state]));
  check("…all three count as working", live.counts.working === 3);
  turn = takeEvent(turn, { t: "stepDone", id: "0:0" });
  turn = takeEvent(turn, { t: "words", text: "You collected $12,480 last month." });
  check("…and shows the answer's words as they are written", boardFrom({ feed: feedOf([]), pending: "how much", turn, now: NOW }).tasks[0].line === "You collected $12,480 last month." && boardFrom({ feed: feedOf([]), pending: "how much", turn, now: NOW }).tasks[0].steps[0].done);
  const onWay = boardFrom({ feed, pending: "Do it", answering: "a-wait", now: NOW });
  check("a yes on its way is not a card of its own: the change's card stays, its buttons at rest, until the answer is back", onWay.tasks.filter((t) => t.id === "live").length === 0 && onWay.tasks[0].state === "needs" && onWay.tasks[0].chip === "On it" && onWay.tasks[0].waiting === false && onWay.counts.needs === 1);
  check("no conversation yet is an empty board, not an error", boardFrom({ feed: null, now: NOW }).tasks.length === 0);

  // THE DESK (owner, 2026-12-09: "buttons like … do it are supposed to create new message instead of working with
  // existing card from the top messages"): a yes or a no is a message of its own at the bottom, what it did under it.
  const desk = boardFrom({ feed, split: true, now: NOW });
  const deskText = desk.tasks.find((t) => t.asked === "text the crew the schedule");
  const yes = desk.tasks.find((t) => t.asked === "Do it");
  check("on the desk a Do it is a message of its own, after the read-back it answers", desk.tasks.length === 7 && yes !== undefined && desk.tasks.indexOf(yes) < desk.tasks.indexOf(deskText!), desk.tasks.map((t) => t.asked));
  check("…what it did is told under it, with its change", yes?.text === "Sent to Mike and Ana." && yes.state === "done" && yes.action?.id === "a-sent" && !yes.answered, yes);
  check("…and the read-back above settles: its own words, no buttons, no card", deskText?.answered === true && deskText.state === "done" && deskText.waiting === false && deskText.text === "Read back: text_crew." && deskText.progress === null, deskText);
  check("…the board keeps its cards where they are (no split there)", !board.tasks.some((t) => t.asked === "Do it") && by("text the crew the schedule")?.answered === undefined);
  const deskOut = boardFrom({ feed, pending: "Do it", answering: "a-wait", split: true, now: NOW });
  const outYes = deskOut.tasks[0];
  check("tapped, the Do it goes out at once as its own message, working on the change", outYes.id === "live" && outYes.asked === "Do it" && outYes.state === "working" && outYes.action?.id === "a-wait" && outYes.chip === "On it" && outYes.kind === "proposal", outYes);
  const settled = deskOut.tasks.find((t) => t.asked === "send it");
  check("…and the read-back it answers settles at once, its words kept", settled?.answered === true && settled.state === "done" && !settled.waiting && settled.text?.startsWith("Send the Smith roof replacement proposal") === true && deskOut.counts.needs === 0, settled);
  // The conversation already has the yes while its answer is still on the way: one Do it, never two.
  const had = feedOf([...feed.messages, msg("IN", "Do it", 8)], waiting);
  const twice = boardFrom({ feed: had, pending: "Do it", answering: "a-wait", split: true, now: NOW });
  check("…once: when the conversation has it, the page does not add it again", twice.tasks.filter((t) => t.asked === "Do it" && t.action?.id === "a-wait").length === 1 && twice.tasks[0].asked === "Do it" && twice.tasks[0].state === "working" && twice.tasks[0].waiting === false && twice.tasks[0].text === null, twice.tasks.slice(0, 2));
  // A cancel is its own message too, and says what it did.
  const off = feedOf([msg("IN", "send the smith proposal", 6), msg("OUT", "Send it?", 5, { action: action("send_proposal", "CANCELED", { id: "a-c" }) }), msg("IN", "Cancel", 4), msg("OUT", "OK — I won't send it.", 3, { about: "a-c" })]);
  const offB = boardFrom({ feed: off, split: true, now: NOW });
  check("a Cancel is its own message, with its answer; the read-back keeps its words", offB.tasks.length === 2 && offB.tasks[0].asked === "Cancel" && offB.tasks[0].text === "OK — I won't send it." && offB.tasks[1].answered === true && offB.tasks[1].text === "Read back: send_proposal.", offB.tasks.map((t) => [t.asked, t.text, t.state]));
  // A PIN that did not match: the change still waits — its buttons come with the newest message.
  const pinA = action("pay_bill", "AWAITING", { id: "a-pin", readback: "Pay $500 to Ace Plumbing?" });
  const pin = boardFrom({ feed: feedOf([msg("IN", "pay ace", 6), msg("OUT", "Pay $500 to Ace Plumbing?", 5, { action: pinA }), msg("IN", "Do it (with PIN)", 4), msg("OUT", "That PIN didn't match.", 3, { about: "a-pin" })], pinA), split: true, now: NOW });
  check("a PIN that did not match: the buttons are under the newest message, with what came back", pin.tasks[0].asked === "Do it (with PIN)" && pin.tasks[0].state === "needs" && pin.tasks[0].waiting && pin.tasks[0].text === "That PIN didn't match." && pin.tasks[1].answered === true && !pin.tasks[1].waiting, pin.tasks.map((t) => [t.asked, t.state, t.waiting, t.text]));
  // (review, 2026-12-09) A "thanks" after a change that is over is a request of its own — it never moves the result.
  const doneA = action("send_proposal", "DONE", { id: "a-d", result: "Sent to Dana." });
  const thanks = boardFrom({ feed: feedOf([msg("IN", "send the smith proposal", 9), msg("OUT", "Send it?", 8, { action: doneA }), msg("IN", "Do it", 7), msg("OUT", "Sent to Dana.", 6, { about: "a-d" }), msg("IN", "ok thanks", 5), msg("OUT", "Any time.", 4)]), split: true, now: NOW });
  check("a thanks after it is done is its own message; the Do it keeps its result, the read-back its words", thanks.tasks.length === 3 && thanks.tasks[0].asked === "ok thanks" && thanks.tasks[0].text === "Any time." && thanks.tasks[0].action === null && thanks.tasks[1].asked === "Do it" && thanks.tasks[1].text === "Sent to Dana." && !thanks.tasks[1].answered && thanks.tasks[2].answered === true, thanks.tasks.map((t) => [t.asked, t.text, t.answered]));
  check("…and the read-back's records are shown once, under what the yes did", thanks.tasks[2].cards.length === 0);
  // A second PIN tap: the first keeps "That PIN didn't match.", the second is its own message with the result.
  const pinB = action("pay_bill", "DONE", { id: "a-pin2", readback: "Pay $500 to Ace Plumbing?", result: "Paid." });
  const pin2 = boardFrom({ feed: feedOf([msg("IN", "pay ace", 9), msg("OUT", "Pay $500 to Ace Plumbing?", 8, { action: pinB }), msg("IN", "Do it (with PIN)", 7), msg("OUT", "That PIN didn't match.", 6, { about: "a-pin2" }), msg("IN", "Do it (with PIN)", 5), msg("OUT", "Paid.", 4, { about: "a-pin2" })]), split: true, now: NOW });
  check("a second PIN tap is its own message; the first keeps what came back to it", pin2.tasks.length === 3 && pin2.tasks[0].text === "Paid." && pin2.tasks[1].answered === true && pin2.tasks[1].text === "That PIN didn't match." && pin2.tasks[2].text === "Pay $500 to Ace Plumbing?", pin2.tasks.map((t) => [t.asked, t.text, t.answered]));
  // …and tapped again while the first's answer is on the screen: it goes out at once as its own message.
  const pinW = action("pay_bill", "AWAITING", { id: "a-pin3", readback: "Pay $500 to Ace Plumbing?" });
  const pin3 = boardFrom({ feed: feedOf([msg("IN", "pay ace", 9), msg("OUT", "Pay $500 to Ace Plumbing?", 8, { action: pinW }), msg("IN", "Do it (with PIN)", 7), msg("OUT", "That PIN didn't match.", 6, { about: "a-pin3" })], pinW), pending: "Do it (with PIN)", answering: "a-pin3", split: true, now: NOW });
  check("…a retry out now is a new message, and the one before settles", pin3.tasks[0].id === "live" && pin3.tasks[0].action?.id === "a-pin3" && pin3.tasks[1].answered === true && pin3.tasks[1].text === "That PIN didn't match." && pin3.tasks.filter((t) => t.waiting).length === 0, pin3.tasks.map((t) => [t.id, t.asked, t.text, t.answered, t.waiting]));
  // Tapped while another request is still out: the read-back rests, no buttons, until its turn comes.
  const resting = boardFrom({ feed, pending: "what's on friday", answering: "a-wait", split: true, now: NOW });
  check("a Do it tapped while another request is out rests its read-back as On it, no buttons", resting.tasks.find((t) => t.asked === "send it")?.chip === "On it" && resting.tasks.find((t) => t.asked === "send it")?.waiting === false);
}

// ── the glue, read from the source ──
{
  const engine = src("src/lib/assistant/engine.ts");
  const app = src("src/components/v3/operator-app/operator-app.tsx");
  const boardHook = src("src/components/v3/operator-app/use-operator-board.ts");
  const page = src("src/app/(mobile)/operator/page.tsx");
  const open = src("src/lib/assistant/open.ts");
  const css = src("src/components/v3/operator-app/operator-app.css");
  // (three places a result comes from, each noted once: a look-up made ahead, the instant lane's, the model's own calls)
  check("the engine keeps a reply with its notes: every tool result is noted once, for the workset and for the reply", /const noteResult = \(name: string, data: unknown\) => \{[\s\S]{0,400}void noteWorkset\(actor, items\);/.test(engine) && (engine.match(/noteResult\(/g) ?? []).length === 3 && /noteResult\(hit\.tool, data\);\s+return say\(reply\);/.test(engine) &&/meta: packMeta\(\{ records: mergeWorkItems\(\[\], touched, 8\), tools: ran, ms: Date\.now\(\) - t0, re: inboundId, cards: keepCards\(shownCards, reply\) \}\)/.test(engine) && /shownCards\.push\(\.\.\.cardsFrom\(name, data\)\);/.test(engine));
  check("…written only when there are any, and read back with the conversation", /\.\.\.\(extra\.meta \? \{ metaJson: extra\.meta \} : \{\}\)/.test(engine) && /metaJson: true/.test(engine) && /metaOf\(r\.metaJson, at\)/.test(engine));
  check("a change's card knows its records: what it made first, then what it was given", /records = mergeWorkItems\(workItemsFrom\(args, at\), workItemsFrom\(made, at\), 6\);/.test(engine));
  check("the screen is a platform admin's, by one rule the page asks", /export async function operatorAppFor\(userId: string\): Promise<boolean>/.test(open) && /isPlatformAdmin: true/.test(open.slice(open.indexOf("operatorAppFor"))) && /if \(!\(await operatorAppFor\(userId\)\)\) redirect\("\/mobile-assistant-v1"\);/.test(page));
  check("…and signs a stranger in first", /redirect\(`\/auth\/login\?next=\$\{encodeURIComponent\("\/operator"\)\}`\)/.test(page) && /"\/operator": "\/dashboard\/proposals"/.test(src("src/app/(mobile)/layout.tsx")));
  check("a request asked while another is out waits its turn and is never refused", /while \(alive\.current && line\.current\.length\)/.test(boardHook) && /if \(stateRef\.current\.isBusy\(\)\) \{\s+await sleep\(120\);\s+continue;/.test(boardHook) && /next\.resolve\(reply\)/.test(boardHook));
  check("a yes waits for a request that is out, never lost to a refusal", /for \(let i = 0; i < 400 && stateRef\.current\.isBusy\(\); i\+\+\) await sleep\(120\);/.test(boardHook));
  check("the screen never pretends to pause a request", !/pause/i.test(app.replace(/\/\/.*$/gm, "")) && !/pause/i.test(boardHook.replace(/\/\/.*$/gm, "")));
  check("a record opens on its real page, in a new tab — the whole card is the link", /<a className="opx-card" href=\{c\.href\} target="_blank" rel="noopener noreferrer"/.test(app));
  check("a change's two buttons, and the PIN when it is money", /data-opx-do/.test(app) && /data-opx-cancel/.test(app) && /PIN_TOOLS\.includes\(a\.tool\)/.test(app) && /disabled=\{busy \|\| \(needPin && pin\.length !== 4\)\}/.test(app));
  // Every colour, radius and shadow is a token of the first rule: no rule after it names one.
  const afterTokens = css.slice(css.indexOf("position: fixed;"));
  check("the look is changed in one place: no colour is named outside the screen's own tokens", !/#[0-9a-fA-F]{3,8}\b/.test(afterTokens) && !/rgba?\(/.test(afterTokens), (afterTokens.match(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g) ?? []).slice(0, 5));
  check("motion stops for whoever asks for less of it", /@media \(prefers-reduced-motion: reduce\)/.test(css));
}

// ── what an answer is about, as cards (owner, 2026-12-08: "this individual square where it shows the things I ask, for
//    example proposal, the price to accept a proposal, or a client, or it shows like a mini version card of it") ──
{
  const props = cardsFrom("open_proposals", { proposals: [
    { id: "p1", title: "Smith roof replacement", client: "Dana Smith", total: 18400, opened: "opened 2 times, last Mon", sent: "Dec 1" },
    { id: "p2", title: "Lee fence", client: "Kim Lee", total: "$4,250.50", opened: "not opened yet", sent: "Nov 30" },
  ] });
  check("a proposal is a card of its name, its client, its price and whether it was opened — on its own page", props.length === 2 && props[0].title === "Smith roof replacement" && props[0].sub === "Dana Smith" && props[0].amount === "$18,400" && props[0].status === "Opened" && props[0].tone === "info" && props[0].foot === "Sent Dec 1" && props[0].href === "/dashboard/proposals/p1" && props[1].amount === "$4,250.50" && props[1].status === "Not opened" && props[1].tone === null, props);
  const found = cardsFrom("find", { proposals: [{ id: "p1", title: "Smith roof", status: "VIEWED", total: 18400 }], clients: [{ id: "c1", name: "Dana Smith", phone: "+1 555 010 2030", address: "14 Oak St" }], workers: [{ id: "w1", name: "Mike", specialties: ["roofing"] }] });
  check("a look-up's records each come as a card of their own kind, a client with their phone, on the client's page", found.map((c) => c.kind).join() === "proposal,client,worker" && found[1].foot === "(555) 010-2030" && found[1].href === "/dashboard/client-detail?client=c1" && found[0].status === "Opened" && found[2].href === "/dashboard/workers/w1" && found.every((c) => c.found === true), found);
  const money = cardsFrom("money", { period: "this month", collected: 12480.5, expenses: 3100, profit: 9380.5, marginPct: 75.2, lastMonth: { period: "November", collected: 9000 } });
  check("money is one card of its figures — the tool's own numbers, never one worked out here", money.length === 1 && money[0].kind === "money" && money[0].title === "This month" && money[0].figures?.map((f) => `${f.k}=${f.v}`).join() === "Collected=$12,480.50,Expenses=$3,100,Profit=$9,380.50,Margin=75%" && money[0].sub === "November: $9,000 collected" && cardsFrom("money", { period: "Dec", collected: 1, lastMonth: { period: "Nov", collected: 2 } })[0]?.title === "December" && cardsFrom("money", { period: "Dec", collected: 1, lastMonth: { period: "Nov", collected: 2 } })[0]?.sub === "November: $2 collected", money[0]);
  check("a refusal, an error, nothing found or a tool with no cards is no card, never a throw", cardsFrom("find", { error: "x" }).length === 0 && cardsFrom("find", { notAllowed: true }).length === 0 && cardsFrom("send_proposal", { ok: true }).length === 0 && cardsFrom("find", "nope").length === 0 && cardsFrom("open_proposals", { proposals: [null, 4, { title: 5 }] }).length === 0);
  check("every look-up with records or figures has its cards", ["find", "open_record", "open_proposals", "schedule", "today", "money", "client_story", "crew", "project_status", "inbox"].every((t) => CARD_TOOLS.includes(t)));
  check("a status is stamped by what it means", toneOf("Declined") === "bad" && toneOf("Overdue") === "warn" && toneOf("Signed") === "ok" && toneOf("Sent") === "info" && toneOf("Not opened") === null);
  check("the same record from two look-ups is one card that keeps what either knew", (() => { const m = mergeCards([{ ...props[0], amount: null }, props[0]]); return m.length === 1 && m[0].amount === "$18,400"; })());
  check("at most eight are kept with a reply", mergeCards(Array.from({ length: 20 }, (_, i) => ({ ...props[0], id: `p${i}` }))).length === CARDS_KEPT);

  const words = "The Smith roof replacement is $18,400 and was opened twice.";
  const asked = cardsFor({ cards: [...props, ...found], records: [], action: null, text: words });
  check("a search's hits show only those the answer names (not its other hits, not the crew it did not ask about)", asked.length === 1 && asked[0].id === "p1" && asked[0].amount === "$18,400", asked.map((c) => c.title));
  // (review, 2026-12-09: a whole kind used to drop out when the words named one row and said the rest their own way)
  const today = cardsFrom("today", { checks: [{ title: "3 payments overdue", why: "$4,200 waiting" }, { title: "2 new leads" }], onSiteNow: [{ title: "Lee fence install", client: "Kim Lee", crew: ["Mike"] }], owed: { total: 4200, overdue: 4200 } });
  const todayShown = cardsFor({ cards: today, records: [], action: null, text: "You have three overdue payments worth $4,200 and two new leads waiting. Mike is on site at the Lee fence install." });
  check("a list's rows all stay when the words say them their own way (today's to-dos beside the job it names)", todayShown.map((c) => c.kind).join() === "todo,todo,job,money", todayShown.map((c) => `${c.kind}:${c.title}`));
  const week = cardsFor({ cards: cardsFrom("schedule", { items: [{ kind: "job", jobId: "j1", title: "Lee fence install", client: "Kim Lee", when: "Tue all day" }, { kind: "visit", visitId: "v1", title: "Estimate visit", client: "Dana Smith", when: "Wed 9:00" }] }), records: [], action: null, text: "Tuesday is the Lee fence install with Mike all day, and you meet Dana at 9 for an estimate." });
  check("…and the week's visit stays beside the job the words name", week.map((c) => `${c.kind}:${c.id}`).join() === "job:j1,visit:v1", week.map((c) => `${c.kind}:${c.id}`));
  const dana = cardsFrom("find", { proposals: Array.from({ length: 6 }, (_, i) => ({ id: `d${i}`, title: `Job ${i + 1}`, client: "Dana Smith", total: 1000 + i })), clients: [{ id: "c9", name: "Dana Smith", phone: "5550102030" }] });
  const phoneShown = cardsFor({ cards: dana, records: [], action: null, text: "Dana Smith's phone is (555) 010-2030." });
  check("\"Dana's phone?\" shows Dana — not the six proposals that carry her name ahead of her", phoneShown.length === 1 && phoneShown[0].kind === "client" && phoneShown[0].foot === "(555) 010-2030", phoneShown.map((c) => `${c.kind}:${c.title}`));
  const three = cardsFor({ cards: cardsFrom("find", { proposals: ["Pool deck", "Front steps", "Kitchen remodel", "Roof", "Fence", "Porch"].map((t, i) => ({ id: `n${i}`, title: t, total: 100 * (i + 1) })) }), records: [], action: null, text: "Your newest 3: Pool deck; Front steps; Kitchen remodel." });
  check("\"my last three proposals\" shows the three the answer names", three.map((c) => c.title).join() === "Pool deck,Front steps,Kitchen remodel", three.map((c) => c.title));
  check("a list's row and a search's hit of one record is the list's row", mergeCards([{ ...props[0], found: true }, { ...props[0], found: undefined }])[0].found === undefined && mergeCards([{ ...props[0], found: true }, { ...props[0], found: true }])[0].found === true && cleanCards([{ kind: "proposal", title: "A", found: true }])[0].found === true && cleanCards([{ kind: "proposal", title: "A" }])[0].found === undefined);
  const laterSet = cardsFrom("reminders", { reminders: [{ id: "r1", what: "Call the supplier", when: "Fri 9:00 AM" }], later: [{ id: "q1", what: "AI desk call to Dana Smith", when: "Sat 10:00 AM" }] });
  check("what is set for later — reminders, and the desk's calls and texts — is a card each", laterSet.map((c) => `${c.kind}:${c.title}`).join() === "reminder:Call the supplier,reminder:AI desk call to Dana Smith" && laterSet[1].status === "Set", laterSet);
  const overview = cardsFrom("business_overview", { last30Days: "collected $12,480, expenses $3,100, profit $9,380 (75% margin)" });
  check("the business overview's last thirty days is one money card of its own figures", overview.length === 1 && overview[0].title === "Last 30 days" && overview[0].figures?.map((f) => `${f.k}=${f.v}`).join() === "Collected=$12,480,Expenses=$3,100,Profit=$9,380,Margin=75%" && cardsFrom("business_overview", { last30Days: null }).length === 0, overview);
  const late = cardsFrom("project_status", { id: "pr1", name: "Lee addition", status: "ACTIVE", late: ["Framing 2 days late"] });
  check("a project with a late stage is stamped Late", late[0]?.status === "Late" && late[0].tone === "warn" && cardsFrom("project_status", { id: "pr1", name: "Lee addition", status: "ACTIVE", late: [] })[0]?.status === "Active", late);
  check("…all of them when it names none: \"here are your newest three\"", cardsFor({ cards: props, records: [], action: null, text: "Here are your newest two." }).length === 2);
  const sending = action("send_proposal", "AWAITING", { records: [rec("proposal", "p1", "Smith roof replacement"), rec("client", "c1", "Dana Smith")] });
  const forChange = cardsFor({ cards: [...props, ...found], records: [], action: sending, text: null });
  check("a change shows only what it is about — the proposal it sends, not the others a look-up found", forChange.map((c) => `${c.kind}:${c.id}`).join() === "proposal:p1,client:c1" && forChange[0].amount === "$18,400", forChange.map((c) => `${c.kind}:${c.id}`));
  check("with no look-up, the records the reply touched, by name", cardsFor({ cards: [], records: [rec("job", "j1", "Smith roof")], action: null, text: "Done." })[0]?.href === "/dashboard/jobs/j1");
  // (review, 2026-12-09: with the "Open proposal" line gone, a build showed nothing to open what it made)
  const built = action("build_deck", "DONE", { link: "/dashboard/proposals/p9", result: 'Built "Pool deck, 24 × 30" for The Brooks Family: $52,300. 24 ft × 30 ft deck. Open it: https://app.example/dashboard/proposals/p9', records: [rec("proposal", "p9", "")] });
  const builtShown = cardsFor({ cards: [], records: [], action: built, text: null });
  check("a proposal a build made is a card of its own words, the way to it", builtShown.length === 1 && builtShown[0].title === "Pool deck, 24 × 30" && builtShown[0].sub === "The Brooks Family" && builtShown[0].amount === "$52,300" && builtShown[0].href === "/dashboard/proposals/p9", builtShown);
  // (seen on the stand: "build a deck 12 by 16 for Vincent Leone" builds, then offers the send — the request's action is
  //  the send by then, its record the new proposal with no name, and no look-up returned it)
  const deckWords = 'Built "12 ft × 16 ft deck" for Vincent Leone: $11,989.09 ($11,310.46 + $678.63 tax). 12 ft × 16 ft deck. Open it: https://app.example/dashboard/proposals/p7';
  const deckBuilt = action("build_deck", "DONE", { link: "/dashboard/proposals/p7", result: deckWords, records: [rec("proposal", "p7", "")] });
  const offer = { ...action("send_proposal", "AWAITING", { records: [rec("proposal", "p7", "")] }), id: "a-send" };
  const thenSend = boardFrom({ feed: feedOf([msg("IN", "build a deck 12 by 16 for Vincent Leone", 2), msg("OUT", "On it — drawing the deck.", 2, { action: deckBuilt }), msg("OUT", deckWords, 2, { action: offer })], offer), lives: [], now: NOW });
  check("…and still once the build has offered the send: the card is the proposal it made, before the send", thenSend.tasks[0]?.state === "needs" && thenSend.tasks[0].cards.length === 1 && thenSend.tasks[0].cards[0].title === "12 ft × 16 ft deck" && thenSend.tasks[0].cards[0].amount === "$11,989.09" && thenSend.tasks[0].cards[0].href === "/dashboard/proposals/p7", thenSend.tasks[0]?.cards);
  check("…and a change's record with no name takes the one the request knows", cardsFor({ cards: [], records: [rec("client", "c1", "Dana Smith")], action: action("send_text", "DONE", { records: [rec("client", "c1", "")] }), text: null })[0]?.title === "Dana Smith");
  // (pre-push review, 2026-12-09)
  const inches = 'Built "12\'-6" × 16 ft deck" for Vincent Leone: $9,400. Open it: https://app.example/dashboard/proposals/p8';
  const inchCard = cardsFor({ cards: [], records: [], action: action("build_deck", "DONE", { link: "/dashboard/proposals/p8", result: inches, records: [rec("proposal", "p8", "")] }), text: null })[0];
  check("a build whose title holds its own inches (12'-6\") still has its card", inchCard?.title === "12'-6\" × 16 ft deck" && inchCard.sub === "Vincent Leone" && inchCard.amount === "$9,400", inchCard);
  const inTurn = boardFrom({ feed: feedOf([msg("IN", "build a deck 12 by 16 for Vincent Leone and send it", 2), msg("OUT", `${deckWords}\nSend it to Vincent Leone?`, 2, { action: offer })], offer), lives: [], now: NOW });
  check("a build run inside its own turn (the board, a text) has its card too — its words are only in the reply that offers the send", inTurn.tasks[0]?.cards.length === 1 && inTurn.tasks[0].cards[0].id === "p7" && inTurn.tasks[0].cards[0].title === "12 ft × 16 ft deck", inTurn.tasks[0]?.cards);
  const fifteen = cardsFrom("open_proposals", { proposals: Array.from({ length: 15 }, (_, i) => (i === 11 ? { id: "p12", title: "Roof replacement", client: "John Smith", total: 18400, opened: true } : { id: `p${i + 1}`, title: `Job ${i + 1} remodel`, client: `Client ${i + 1}` })) });
  const smithSaid = "Yes — John Smith opened the Roof replacement on Dec 1.";
  const smithKept = keepCards(fifteen, smithSaid);
  check("fifteen unsigned proposals: the one the answer is about is never cut before the answer is known", fifteen.length === 15 && smithKept.length === CARDS_KEPT && smithKept.some((c) => c.id === "p12") && cardsFor({ cards: smithKept, records: [], action: null, text: smithSaid }).map((c) => c.id).join() === "p12", smithKept.map((c) => c.id));
  check("…and with nothing named, the look-ups' own order", keepCards(fifteen, "You have fifteen out.").map((c) => c.id).join() === "p1,p2,p3,p4,p5,p6,p7,p8");
  const decks = cardsFrom("open_proposals", { proposals: [{ id: "p1", title: "Pool deck", client: "Mark Henderson" }, { id: "p2", title: "Deck", client: "Ana Diaz" }, { id: "p3", title: "Roof replacement", client: "Bo Chen" }] });
  check("a one-word title (\"Deck\") does not outrank the record the answer names by its client", cardsFor({ cards: decks, records: [], action: null, text: "Yes — Mark Henderson opened his deck proposal on Dec 3." }).map((c) => c.id).join() === "p1" && cardsFor({ cards: decks, records: [], action: null, text: "Ana Diaz's Deck is waiting." }).map((c) => c.id).join() === "p2");
  check("…and a word inside another word names nothing (roofing is not Roof replacement's)", cardsFor({ cards: decks, records: [], action: null, text: "Roofing season is slow." }).length === 3);
  const leadHit = cardsFrom("find", { leads: [{ id: "L1", name: "Dana Lee", phone: "555-0100" }] });
  const calling = cardsFor({ cards: leadHit, records: [], action: action("desk_call", "AWAITING", { records: [rec("lead", "L1", "Dana Lee")] }), text: "Have the desk call Dana Lee about her fence request?" });
  check("a call or a message the desk makes shows the person it reaches", calling.length === 1 && calling[0].kind === "lead" && calling[0].id === "L1", calling);
  const set = cardsFrom("reminders", { reminders: [{ id: "r1", what: "Order lumber", when: "Fri 9:00 AM" }], later: [{ id: "q1", what: "AI desk call to Dana", when: "Sat 10:00 AM" }] });
  const off = calledOff(set, { cancelled: true, reminderId: "q1" });
  check("a call called off is stamped Cancelled on its card — the others stay Set", off.find((c) => c.id === "q1")?.status === "Cancelled" && off.find((c) => c.id === "q1")?.tone === "bad" && off.find((c) => c.id === "r1")?.status === "Set" && calledOff(set, { error: "x" }).every((c) => c.status === "Set"));

  const kept = metaOf(packMeta({ cards: props }), at(1));
  check("cards are kept with the reply and read back the same", kept?.cards.length === 2 && kept.cards[0].amount === "$18,400" && kept.cards[0].href === "/dashboard/proposals/p1", kept?.cards);
  check("a card that is not of the shape is left out, and a page is only ever one of this app's", cleanCards([{ kind: "proposal", title: "A", href: "https://evil.example/x" }, { kind: "spell", title: "B" }, { kind: "client" }, { kind: "client", title: "C", href: "/dashboard/client-detail?client=c1" }]).map((c) => `${c.title}:${c.href}`).join() === "A:null,C:/dashboard/client-detail?client=c1" && cleanCards("x").length === 0);
  const board = boardFrom({ feed: feedOf([msg("IN", "show me my last two proposals", 3), msg("OUT", "Here are your newest two.", 3, { cards: props })]), lives: [], now: NOW });
  check("the board hands each answer its cards", board.tasks[0]?.cards.length === 2 && board.tasks[0].state === "done", board.tasks[0]?.cards);
}

// ── on a phone, the Operator is the one they have (owner, 2026-12-03: "mobile still same interface on ai operator") ──
{
  check("the row and the dial go to the new screen for those who have it, the handheld page for everyone else", operatorHref(true) === "/operator" && operatorHref(false) === "/mobile-assistant-v1" && APP_HREF === "/operator" && MOBILE_HREF === "/mobile-assistant-v1");
  check("…listening when it was the dial, tapped", operatorHref(true, true) === "/operator?talk=1" && operatorHref(false, true) === "/mobile-assistant-v1?talk=1");
  check("the handheld page stays reachable by name", CLASSIC_HREF === "/mobile-assistant-v1?classic=1");
  const actions = src("src/actions/assistant.ts");
  const row = src("src/components/v3/assistant/assistant-row.tsx");
  const fab = src("src/components/v3/assistant/operator-fab.tsx");
  const old = src("src/app/(mobile)/mobile-assistant-v1/page.tsx");
  const page = src("src/app/(mobile)/operator/page.tsx");
  const app = src("src/components/v3/operator-app/operator-app.tsx");
  const door = actions.slice(actions.indexOf("export async function assistantDoor"), actions.indexOf("export async function setAssistantOpen"));
  check("which one is theirs is the one rule's answer, asked with the row's own question — and never yes for someone without the Operator", /operatorAppFor\(actor\.userId\)/.test(door) && /return \{ visible, app: visible && app \};/.test(door) && /return \{ visible: false, app: false \};/.test(door), door.slice(0, 200));
  check("…one question per page load for the rows and the dial together", (row.match(/assistantDoor\(\)/g) ?? []).length === 1 && /asked \?\?= assistantDoor\(\)\.catch\(\(\) => SHUT\)/.test(row) && /useAssistantDoor\(\)/.test(fab) && !/assistantDoor\(\)/.test(fab));
  check("the row's link and the dial's tap ask the same helper", /href=\{operatorHref\(app\) as Route\}/.test(row) && /router\.push\(operatorHref\(app, true\) as Route\)/.test(fab));
  check("the dial is not drawn on either Operator's own page", /pathname === MOBILE_HREF \|\| pathname === APP_HREF/.test(fab));
  check("the new screen's people are not shown the sheet before it on a hold", /const timer = app\s+\? 0\s+: window\.setTimeout/.test(fab));
  check("the handheld page sends them on, unless they asked for it by name — after its own gates", /if \(sp\.classic !== "1" && \(await operatorAppFor\(userId\)\)\) redirect\(sp\.talk === "1" \? "\/operator\?talk=1" : "\/operator"\);/.test(old) && old.indexOf("assistantOpenFor(userId)") < old.indexOf("operatorAppFor(userId)") && old.indexOf("operatorAppFor(userId)") < old.indexOf("customPageGate("));
  check("…and its menu leads back to the Operator before", /href=\{CLASSIC_HREF\} data-opx-classic/.test(app));
  const voice = src("src/components/v3/operator-app/use-operator-voice.ts");
  const ears = src("src/components/v3/deck-voice/use-deck-speech.ts");
  const captions = src("src/components/v3/deck-voice/hold-captions.ts");
  // (owner, 2026-12-06: "for now remove the live voice feature" — this screen only; the sheet and the panel keep theirs)
  check("the new screen has no live conversation: the button is tapped to talk, and nothing starts the microphone by itself", /speech\.start\("hold"\);/.test(voice) && !/start\("live"\)|useOperatorCall\(/.test(voice) && !/live voice/i.test(app.replace(/\/\/.*$/gm, "")) && /<OperatorDesk named=\{named\} \/>/.test(page) && /<OperatorApp \/>/.test(src("src/components/v3/operator-app/operator-desk.tsx")));
  // (owner, 2026-12-08: "when I clip hold, it's not supposed to be hold, but it's supposed to be tap. So tap it works and tap to end")
  check("tapped, the button listens; tapped again, what was said goes — no holding", /aria-label=\{!canTalk \? "No microphone here" : voice\.on \? "Send" : "Tap to talk"\}/.test(app) && /voice\.on \? "Tap to send" : "Tap to talk"/.test(app) && /if \(voice\.on\) voice\.send\(\);\s+else if \(voice\.start\(\)\) toEnd\(\);/.test(app) && /const holdSend = \(\) => \{\s+if \(!holdingRef\.current\) return;[\s\S]{0,160}speech\.stop\(\);/.test(voice) && !/onPointerDown|onPointerUp|Hold to talk|Let go to send/.test(app.replace(/\/\/.*$/gm, "")));
  // (owner, 2026-12-08: "I wanted to respond to me not in just in text, but also with the text and the with the voice … in the corner … the turn off voice")
  check("a typed request is answered aloud too, and short, unless the voice is off — the switch is in the corner", /ask: \(text\) => \{[\s\S]{0,160}void talkTurn\(text, true\);/.test(voice) && /spoken: !typed \|\| !mutedRef\.current,/.test(voice) && /<header[\s\S]{0,4000}role="switch"\s+aria-checked=\{!muted\}[\s\S]{0,400}data-opx-mute/.test(app) && !/function MenuSheet[\s\S]*data-opx-mute/.test(app));
  check("an answer is never read out over a button that is held again (it would throw that recording away), nor once the screen is gone", /const quiet = \(\) => !alive\.current \|\| mutedRef\.current \|\| holdingRef\.current;/.test(voice) && /if \(!quiet\(\)\) speakRef\.current/.test(voice) && /alive\.current = true;\s+return \(\) => \{\s+alive\.current = false;\s+endRef\.current\(\);/.test(voice));
  // (review, 2026-12-09: listening the held way never ends by itself — a tap with no second tap kept the microphone on)
  check("a Do it or Cancel tapped on the desk is answered aloud too, unless the voice is off", /tell: \(reply\) => \{\s+if \(!alive\.current \|\| mutedRef\.current \|\| holdingRef\.current \|\| !reply\) return;\s+speakRef\.current\(forSpeech\(reply\)\);/.test(voice) && /void answer\(id, yes, pin\)\.then\(\(r\) => \{\s+if \(r\) voice\.tell\(r\);/.test(app));
  check("with the browser's own ears, a tap after an empty tap-tap starts its count over (nothing earlier can land under it)", /if \(speech\.mode === "native"\) sent\.current = 0;\s+holdingRef\.current = true;/.test(voice));
  const engineSrc = src("src/lib/assistant/engine.ts");
  check("a call, a text or a note names its person as {what, id, name}: that person is the change's record", /\(p\.what === "client" \|\| p\.what === "lead"\) && typeof p\.id === "string"/.test(engineSrc) && /if \(name === "cancel_reminder"\) shownCards\.splice\(0, shownCards\.length, \.\.\.calledOff\(shownCards, data\)\);/.test(engineSrc) && /\{ cancelled: true, reminderId: a\.reminderId \}/.test(src("src/lib/assistant/remind.ts")));
  check("a tap that is never tapped again ends by itself, and sends nothing", /const TAP_IDLE_MS = 15_000;/.test(voice) && /const TAP_MAX_MS = 40_000;/.test(voice) && /tapRef\.current\.cancel\(\);/.test(voice) && /cancel: holdCancel/.test(voice) && !/TAP_[A-Z]+_MS[\s\S]{0,300}speech\.stop\(\)/.test(voice));
  // (owner, 2026-12-06: "when you come in, there's gonna be empty screen … remove need you working done today … things to say")
  // (owner, 2026-12-08: "if the AI operator is empty, first it will show tap, speak, ask about … but it's supposed to be really short")
  // (owner, 2026-12-10: the last five conversations are kept, and it opens on the one open — never empty while it loads)
  check("an empty conversation shows one short line of what to ask — no counts, no headline, no list of things to say — and only once it has loaded", /data-opx-hello/.test(app) && /Tap and ask/.test(app) && !/opx-fbar|opx-big|opx-try|TRY_SAYING|Just say the word|Things to say/.test(app) && /\{turns\.length \|\| talking \? null : feed \? \(/.test(app) && /data-opx-loading/.test(app));
  check("it opens on the conversation open now, whole, what was there drawn still", /const turns = board\.tasks\.slice\(0, shownEarlier\)\.reverse\(\);/.test(app) && !/opened\.past/.test(app) && /className=\{atOpen\?\.has\(t\.id\) \? "opx-was" : undefined\}/.test(app));
  check("…and a panel opened again starts from the conversation last read on the page", /let lastFeed: AssistantFeed \| null = null;/.test(src("src/components/v3/assistant/use-assistant.ts")) && /useState<AssistantFeed \| null>\(\(\) => lastFeed\)/.test(src("src/components/v3/assistant/use-assistant.ts")));
  const turn = app.slice(app.indexOf("function Turn("), app.indexOf("function Job("));
  check("a request reads: their words, the card of what is being done, the Operator's words, then what it is about", turn.indexOf('opx-bub mine') > 0 && turn.indexOf('opx-bub mine') < turn.indexOf("<Job ") && turn.indexOf("<Job ") < turn.indexOf("data-opx-answer") && turn.indexOf("data-opx-answer") < turn.indexOf("<Cards "));
  // (owner, 2026-12-08: "I do not want to see those little link texts like open proposal … and I also don't want to see the respond buttons like send it or did they open it")
  check("…with no line of links and no suggested next requests under it", !/data-opx-open-record|data-opx-next|t\.opens/.test(app) && (app.match(/t\.next/g) ?? []).length === 2 && /\{t\.state === "failed" && t\.next\.length \? \(/.test(turn) && /<Yes key=\{a\.id\}/.test(turn));
  check("…but a request that got no answer still offers Try again", /data-opx-retry/.test(turn) && /onClick=\{\(\) => onSay\(n\.say\)\}/.test(turn) && /onSay=\{say\}/.test(app));
  // (owner, 2026-12-09: "remove the word that appear besides the badge … after the Checked … Done … it should animation it
  //  disappears … type a question from the bottom text field … only text field … but send button there")
  const css = src("src/components/v3/operator-app/operator-app.css");
  const job = app.slice(app.indexOf("function Job("), app.indexOf("function Yes("));
  check("the card's stamp stands alone — no words beside it", /<span className="opx-stamp" data-tone=\{stamp\.tone\}>\s+\{stamp\.word\}\s+<\/span>\s+<\/div>/.test(job) && !/data-opx-line|opx-js|workingLine/.test(app) && !/\.opx-js\b/.test(css));
  check("the card stays only while it works, waits for an OK or didn't go; over, it shows Done a moment and folds away", /const live = !t\.answered && \(t\.state === "working" \|\| t\.state === "next" \|\| t\.state === "needs" \|\| t\.state === "failed"\)/.test(turn) && /const fold = useFold\(live, Boolean\(t\.answered\)\);/.test(turn) && /setPhase\(phase === "done" \? "fold" : null\), phase === "done" \? DONE_HOLD_MS : FOLD_MS\)/.test(app) && /\.jf-opx \.opx-fold\[data-fold\] \{\s+grid-template-rows: 0fr;/.test(css));
  check("a message points at its side: a sharp wedge, frame and fill, square corner by it", /\.jf-opx \.opx-bub\.mine::before,\s+\.jf-opx \.opx-bub\.mine::after \{\s+left: 100%;\s+clip-path: polygon\(0 0, 0 100%, 100% 100%\);/.test(css) && /\.jf-opx \.opx-bub\.theirs::before,\s+\.jf-opx \.opx-bub\.theirs::after \{\s+right: 100%;/.test(css) && /border-bottom-right-radius: 0;/.test(css) && /border-bottom-left-radius: 0;/.test(css));
  // (owner, 2026-12-09: "make my messages not red but white")
  check("…their messages are white, the listening one too, and what was said stays where it stands", !/\.opx-bub\.hearing \{/.test(css) && !/opx-settle/.test(css) && /\.jf-opx \.opx-bub\.mine\.said \{\s+animation: none;/.test(css) && /mine\$\{wasSaid \? " said" : ""\}/.test(turn));
  const foot = app.slice(app.indexOf('<footer className="opx-deck"'), app.indexOf("</footer>"));
  check("the foot is one field and one button: the microphone while it is empty, Send once something is typed — no captions", /<textarea/.test(foot) && /data-opx-box/.test(foot) && /\{draft\.trim\(\) && !voice\.on \? \(/.test(foot) && /onClick=\{sendDraft\}/.test(foot) && /onClick=\{onDial\}/.test(foot) && !/opx-mid|opx-hint|<Hint|Tap to talk<|Messages</.test(foot) && !/TypeSheet|sheet === "type"|"change" \| "menu"/.test(app));
  check("…Enter sends, Shift+Enter is a new line; a question handed in waits in the field, never sent by itself", /if \(e\.key === "Enter" && !e\.shiftKey && !e\.nativeEvent\.isComposing\) \{\s+e\.preventDefault\(\);\s+sendDraft\(\);/.test(foot) && /setDraft\(pre\.text\);/.test(app) && !/sendDraft\(\)[^;]*handed/.test(app));
  check("…a part of the screen, folding to a line while they read up and opening again at the newest line", /if \(gap > LOW_AT\) setLow\(true\);\s+else if \(gap <= 2\) setLow\(false\);/.test(app) && /data-low=\{low && !focused && !draft && !voice\.on \? "" : undefined\}/.test(foot) && /\.jf-opx \.opx-deck \{\s+flex: none;/.test(css) && /new ResizeObserver\(\(\) => \{\s+if \(stick\.current\) el\.scrollTop = el\.scrollHeight;/.test(app));
  check("…a read-back's Change takes its words in the field; Messages is a square in the head", /const toChange = \(\) => \{\s+if \(voice\.on\) return;\s+setHint\("change"\);/.test(app) && /const shownHint = waiting \? hint : "ask";/.test(app) && /onChange=\{toChange\}/.test(app) && /data-opx-messages/.test(app.slice(app.indexOf('<header className="opx-hd">'), app.indexOf("</header>"))));
  check("the desk's conversation splits a yes from its read-back; the board does not", /split: true \}\)/.test(src("src/components/v3/operator-app/use-operator-board.ts")) && !/split:/.test(src("src/components/v3/operator-app/use-operator-many.ts")));
  // (owner, 2026-12-09: "move the ai operator on the right side and it will be connected fully to the sides of the tab")
  const panelSrc = src("src/components/v3/assistant/assistant-panel.tsx");
  check("on a laptop it stands over the page against the right edge, top to bottom: nothing under it moves", /const mark = app \? "data-operator-open" : "data-assistant-open";/.test(panelSrc) && /\.jf-opx\.opx-panel \{\s+inset: 0 0 0 auto;[\s\S]{0,120}width: 380px;[\s\S]{0,60}border: 0;\s+border-left: 1px solid var\(--opx-ink\);\s+border-radius: 0;\s+box-shadow: none;/.test(src("src/components/v3/operator-app/operator-app.css")) && /@keyframes opx-slide \{\s+from \{\s+transform: translateX\(100%\);/.test(src("src/components/v3/operator-app/operator-app.css")) && !/html\[data-operator-open\][^{]*\{[^}]*padding/.test(src("src/app/globals.css")) && /html\[data-operator-open\] \.jfsup-fab\.jfsup-fab \{\s+right: calc\(380px \+ 22px\);/.test(src("src/app/globals.css")) && /html\[data-operator-open\] \.jfsup-fab\.jfsup-fab--op/.test(src("src/components/v3/support-widget/support-widget.css")) && !/beside/.test(app.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "")));
  check("the words fill in while they are said, and can never cost the request: a recorder of its own, shown and not sent", /holdWords: true/.test(voice) && /if \(\(m\.how === "hold" && h\.current\.holdWords\) \|\| \(m\.how === "live" && h\.current\.snap\)\)/.test(ears) && /if \(media\.current === m\) h\.current\.onInterim\(words\);/.test(ears) && /new MediaRecorder\(stream/.test(captions) && !/onFinal|onError/.test(captions));
}

// ── what a card built or found, SHOWN (2026-12-07) ──
// Owner, after his first roof estimates by voice on the board: "for roof estimate need to show roof when found at AI
// Operator and when building deck need show at AI Operator — make smart show, interactivity, agentic."
{
  const link = "https://www.jobflex.app/dashboard/proposals/prop_abc123";
  const deck = action("build_deck", "DONE", { link, facts: [{ k: "Deck", v: "12 × 16 ft · 192 sq ft" }] });
  const roofRun = action("build_roof", "RUNNING", { facts: [{ k: "Where", v: "14 Oak St, Tacoma WA" }, { k: "Roof", v: "Architectural shingles" }], progress: "Aerial read" });
  const roofDone = action("build_roof", "DONE", { link, facts: [{ k: "Where", v: "14 Oak St, Tacoma WA" }, { k: "Roof", v: "Architectural shingles" }] });
  const fence = action("build_fence", "DONE", { link, facts: [{ k: "Where", v: "9 Elm Ct" }, { k: "Gates", v: "None" }, { k: "Fence", v: "6 ft cedar privacy" }] });
  const s1 = showFor({ state: "done", action: deck, opens: [] });
  check("a deck that is built shows its own drawing, by its proposal, with its size on it", s1?.proposalId === "prop_abc123" && s1.aerial === null && s1.hint === "deck" && s1.tags.join() === "12 × 16 ft · 192 sq ft", s1);
  const s2 = showFor({ state: "working", action: roofRun, opens: [] });
  check("a roof being measured shows the house from the air at once, by the change's own id — no proposal exists yet", s2?.aerial === roofRun.id && s2.proposalId === null && s2.hint === "roof", s2);
  check("…queued counts too, and once it is saved the card shows the measurement's own picture", showFor({ state: "working", action: action("build_roof", "QUEUED"), opens: [] })?.aerial === "a-build_roof-QUEUED" && showFor({ state: "done", action: roofDone, opens: [] })?.proposalId === "prop_abc123");
  check("a deck still being drawn has nothing to show yet, and neither has a build that failed or waits for a yes", showFor({ state: "working", action: action("build_deck", "RUNNING"), opens: [] }) === null && showFor({ state: "failed", action: action("build_roof", "FAILED"), opens: [] }) === null && showFor({ state: "needs", action: action("build_roof", "AWAITING"), opens: [] }) === null);
  check("a change that draws nothing shows nothing", showFor({ state: "done", action: action("send_proposal", "DONE", { link }), opens: [] }) === null && showFor({ state: "done", action: action("build_hvac", "DONE", { link }), opens: [] }) === null);
  const found = opensFor([rec("proposal", "prop_found9", "Henderson deck")], "Found the Henderson deck proposal.", ["find"], null, "proposal");
  check("an answer about ONE proposal may show its drawing too — only the proposal knows whether it has one", showFor({ state: "done", action: null, opens: found })?.proposalId === "prop_found9" && showFor({ state: "done", action: null, opens: found })?.hint === null);
  check("…a list of proposals is about none of them, and shows none", showFor({ state: "done", action: null, opens: opensFor([rec("proposal", "prop_a11111", "A"), rec("proposal", "prop_b22222", "B")], "You have 2 open proposals.", ["open_proposals"], null, "proposal") }) === null);

  const dn = nextFor({ state: "done", kind: "build", asked: "build a 12 by 16 deck", action: deck, opens: [] });
  check("after a deck: what is not on it yet, then sending it — each a request in plain words", dn.map((x) => x.label).join() === "Add stairs,Add a railing,Send it" && dn[0].say === "Add stairs to the 12 × 16 ft deck estimate you just built", dn);
  const dn2 = nextFor({ state: "done", kind: "build", asked: "deck", action: action("build_deck", "DONE", { link, facts: [{ k: "Deck", v: "12 × 16 ft · 192 sq ft" }, { k: "Stairs", v: "Yes" }, { k: "Rail", v: "cable" }] }), opens: [] });
  check("…what it already has is not offered again", dn2.map((x) => x.label).join() === "Add a roof over it,Send it", dn2);
  const rn = nextFor({ state: "done", kind: "build", asked: "roof", action: roofDone, opens: [] });
  check("after a roof: the other material, by its address", rn[0]?.label === "Price it in metal" && rn[0].say === "Price the roof estimate at 14 Oak St, Tacoma WA in standing seam metal instead" && rn[1]?.label === "Send it", rn);
  check("…a metal roof is offered in shingles", nextFor({ state: "done", kind: "build", asked: "roof", action: action("build_roof", "DONE", { link, facts: [{ k: "Roof", v: "standing seam metal" }] }), opens: [] })[0]?.label === "Price it in shingles");
  check("after a fence with no gate: a gate", nextFor({ state: "done", kind: "build", asked: "fence", action: fence, opens: [] })[0]?.say === "Add a 4 ft gate to the fence estimate at 9 Elm Ct");
  const named = opensFor([rec("proposal", "prop_abc123", "Smith — 12 × 16 deck")], "Built it.", [], link, "build");
  check("the proposal's own name is used when the card knows it", nextFor({ state: "done", kind: "build", asked: "deck", action: deck, opens: named })[0]?.say === 'Add stairs to the proposal "Smith — 12 × 16 deck"');
  check("a build that is still running offers nothing yet", nextFor({ state: "working", kind: "build", asked: "roof", action: roofRun, opens: [] }).length === 0);

  const board = boardFrom({ feed: feedOf([msg("IN", "roof estimate at 14 Oak St, Tacoma WA", 3), msg("OUT", "On it — measuring the roof.", 3, { action: roofRun })]), lives: [], now: NOW });
  check("the board's card carries what to show", board.tasks[0]?.show?.aerial === roofRun.id && board.tasks[0].state === "working", board.tasks[0]?.show);

  const show = src("src/components/v3/operator-app/build-show.tsx");
  const screen = src("src/components/v3/operator-app/operator-board.tsx");
  const aerial = src("src/app/api/assistant/aerial/[actionId]/route.ts");
  check("the picture comes from the routes the phone's sheet already draws from — nothing new about the picture", /fetch\(`\/api\/assistant\/drawing\/\$\{id\}`\)/.test(show) && /src=\{`\/api\/assistant\/aerial\/\$\{id\}`\}/.test(show));
  check("…read once for the visit; 'no drawing' is an answer that is kept, a failed read is not", /if \(r\.status === 404\) return null;/.test(show) && /asked\.delete\(id\);/.test(show));
  check("a picture that cannot be had shows nothing — a card is never left with an empty frame or an empty strip", /if \(!d\.photo \|\| got === "bad"\) return null;/.test(show) && /if \(got === "bad"\) return null;/.test(show) && /else if \(!d\) pic = null;/.test(show) && /if \(!pic \|\| gone\) return null;/.test(show) && /onLost\(\);/.test(show));
  check("the card shows it under its words, and a touch opens the whole of it; the sheet shows it large with the price and what was asked", /<button type="button" className="opb-show-b" onClick=\{onOpen\}/.test(show) && /<BuildShow show=\{t\.show\} size="card" onOpen=\{onOpen\} \/>/.test(screen) && /<BuildShow show=\{t\.show\} size="sheet" \/>/.test(screen) && /data-opb-price/.test(screen) && /data-opb-built-facts/.test(screen));
  const card = screen.slice(screen.indexOf("function Card("), screen.indexOf("// ── atoms"));
  check("the picture is never a control inside the card's own button", card.indexOf("data-opb-card-open") > 0 && card.indexOf("data-opb-card-open") < card.indexOf("</button>") && card.indexOf("</button>") < card.indexOf("<BuildShow"));
  check("the photo is never a thing to drag: a swipe that starts on it turns the page as anywhere", (show.match(/draggable=\{false\}/g) ?? []).length === 2 && /\.opb-show img \{[^}]*pointer-events: none;/.test(src("src/components/v3/operator-app/operator-board.css")));
  check("the house from the air is a person's own roof build only, behind the Operator's own gates, and its pictures are counted", /tool: "build_roof"/.test(aerial) && /userId: actor\.userId/.test(aerial) && /organizationId: actor\.organizationId/.test(aerial) && /pageLockedResponse\(actor\.organizationId, "operator"/.test(aerial) && /rateLimitShared\(`assistant-aerial:/.test(aerial));
}

// ── the answer's voice on an iPhone, and the phone's own times (2026-12-07) ──
{
  const ears = src("src/components/v3/deck-voice/use-deck-speech.ts");
  const voice = src("src/components/v3/operator-app/use-board-voice.ts");
  const speak = src("src/app/api/assistant/speak/route.ts");
  check("on Apple's player the board asks for the answer's sound in parts — whole files — and plays them in order; elsewhere it streams", /partSpeech: true/.test(voice) && /if \(h\.current\.partSpeech && h\.current\.speakUrl && appleMedia\(\)\) \{/.test(ears) && ears.indexOf("h.current.partSpeech && h.current.speakUrl && appleMedia()) {") < ears.indexOf("if (h.current.streamSpeech && h.current.speakUrl) {"));
  check("…the parts are asked for all at once, and the answer behind a 'one sec' while those words still sound", /const files = parts\.map\(\(part\) =>\s+fetch\(url, \{ method: "POST"/.test(ears) && /partsAhead\.current = askParts\(text, h\.current\.speakUrl\);/.test(ears));
  check("…a part that cannot be had or played is said by the browser's voice, with what is left", /browserVoice\(parts\.slice\(i\)\.join\(" "\)\);/.test(ears));
  check("…the voice's allowance counts calls, so it has room for three a reply", /rateLimitShared\(`assistant-speak:\$\{organizationId\}`, 600, HOUR\)/.test(speak));
  check("the phone tells where its time went: the recorder's hand-over, the pieces, the first part of the sound", /cutMs: ears\?\.cutMs \?\? null, pieces: ears\?\.pieces \?\? null, madeMs: mark\.madeMs/.test(voice) && /lastCutMs\.current = Math\.round\(performance\.now\(\) - t\.endAt\);/.test(ears));
  const built = speechParts('Built "Deck 12 × 16" for Dana Smith: $12,345.00 ($11,300.00 + $1,045.00 tax). 12 × 16 ft composite deck with cable rail. Tell me Dana\'s email and I\'ll send it. One more thing to know.');
  check("a reply in parts: its first sentence alone, its second, then all the rest — a price's point is not a sentence's end", built.length === 3 && built[0] === 'Built "Deck 12 × 16" for Dana Smith: $12,345.00 ($11,300.00 + $1,045.00 tax).' && built[1] === "12 × 16 ft composite deck with cable rail." && built[2] === "Tell me Dana's email and I'll send it. One more thing to know.", built);
  check("…one sentence is one part, nothing is nothing, and the whole is never more than the voice route takes", speechParts("You have 3 jobs tomorrow.").length === 1 && speechParts("  ").length === 0 && speechParts("Done. " + "word ".repeat(300)).join(" ").length <= 600 && speechParts("I'm here. What do you need?").join(" ") === "I'm here. What do you need?");
  check("…the parts put together are the reply, word for word", speechParts("Tomorrow you have two visits. The first is at 9:30 a.m. at 14 Oak St. The second is at 2 p.m.").join(" ") === "Tomorrow you have two visits. The first is at 9:30 a.m. at 14 Oak St. The second is at 2 p.m.");
  const kept = cleanClientTimes({ sentMs: 2400, heardMs: 1100, answeredMs: 1500, voiceMs: 900, cutMs: 310, pieces: 2, madeMs: 820, words: "never kept" });
  check("…and the trace keeps those numbers, and nothing but numbers", kept?.cutMs === 310 && kept.pieces === 2 && kept.madeMs === 820 && !("words" in kept) && cleanClientTimes({ sentMs: 100 }) !== null && !("cutMs" in (cleanClientTimes({ sentMs: 100 }) ?? {})), kept);
}

// ── a card slides away (2026-12-07) ──
// Owner: "make slide cards to move away, make smart agentic wow."
{
  const screen = src("src/components/v3/operator-app/operator-board.tsx");
  const css = src("src/components/v3/operator-app/operator-board.css");
  const slide = screen.slice(screen.indexOf("function Slide("), screen.indexOf("// ── one request, as a card"));
  check("only a card that is over (or still in line) may leave on a slide — one that is working or waits for a yes cannot", /const canPutAway = \(t: BoardTask\) => t\.state === "done" \|\| t\.state === "failed" \|\| t\.state === "next";/.test(screen) && /<Slide key=\{t\.uid\} can=\{canPutAway\(t\)\}/.test(screen));
  check("…what cannot leave gives a little and comes back, and says why", /setDx\(can \? mx : Math\.sign\(mx\) \* Math\.min\(64, Math\.abs\(mx\) \* 0\.22\)\);/.test(slide) && /if \(can && \(far \|\| flick\)\) \{/.test(slide) && /stay=\{t\.state === "needs" \? "Needs your OK" : "Still working"\}/.test(screen));
  check("a slide that starts on a card is the card's: the pages do not turn under it — and up and down stays the page's scroll", /const down = [\s\S]{0,260}e\.stopPropagation\(\);/.test(slide) && /if \(Math\.abs\(my\) > SLIDE_START && Math\.abs\(my\) >= Math\.abs\(mx\)\) \{\s+d\.current = null;/.test(slide) && /\.opb-slide \{[^}]*touch-action: pan-y;/.test(css));
  check("a slide is not a tap: what is under the finger when it lifts is not pressed", /onClickCapture=\{\(e\) => \{\s+if \(!dragged\.current\) return;\s+dragged\.current = false;\s+e\.preventDefault\(\);\s+e\.stopPropagation\(\);/.test(slide));
  check("the finger taken away mid-slide (the system's own gesture) puts the card back where it was", /onPointerCancel=\{lost\}/.test(slide) && /onLostPointerCapture=\{lost\}/.test(slide));
  const put = screen.slice(screen.indexOf("const putAway = "), screen.indexOf("const bringBack = "));
  check("put away: one in line leaves the line as its own button does; one that is over leaves the page only", /if \(t\.state === "next"\) drop\(t\.id\);/.test(put) && /ids\.push\(t\.id\);/.test(put) && /writeAway\(next\);/.test(put));
  check("…nothing is deleted: Results is read from the whole board, never from what is left on the page", /const results = useMemo\(\(\) => board\.tasks\.filter\(\(t\) => t\.state === "done"\), \[board\.tasks\]\);/.test(screen) && /still on Results/.test(put));
  check("…and it can be taken back from the toast", /undo: ids \}\);/.test(put) && /if \(undo\) bringBack\(undo\);/.test(screen) && /<b>\{toast\.undo \? "Undo" : "View"\}<\/b>/.test(screen));
  check("a card put away that needs them again, or is working again, is back on the page", /if \(away\.has\(t\.id\) && \(t\.state === "done" \|\| t\.state === "failed"\)\) return false;/.test(screen));
  check("what is put away is kept on this device by the request's id, for two days, and read only once the page is awake", /const AWAY_KEEP_MS = 2 \* 24 \* 3_600_000;/.test(screen) && /const id = setTimeout\(\(\) => setAway\(readAway\(\)\), 0\);/.test(screen));
  check("one touch tidies the board, and the same can be done without a slide from a card's own sheet", /data-opb-tidy/.test(screen) && /Clear \{finished\.length\} finished/.test(screen) && /data-opb-away/.test(screen) && /Clear from the board/.test(screen));
  check("still no pause: a slide never stops a request", !/pause/i.test(slide) && !/pause/i.test(put));
}

// ── somebody to talk to (2026-12-07) ──
// Owner: "also make nice voice and that would talk to me while its doing something asking for anything else and can
// talk to me on other subjects besides job flex, recommend if i ask, make smart."
{
  // What was just said leaves the next word to them.
  check("a question at the end expects an answer", expectsAnswer("Cedar lasts longer outside. Want me to price it in cedar too?"));
  check("…so does an invitation to say something, and a sentence they were asked to finish", expectsAnswer('Built "12 ft × 16 ft deck" for Mark Johnson: $11,989.09. Tell me Mark\'s email and I\'ll send it.') && expectsAnswer("Go on."));
  check("…a plain answer does not, nor a question three sentences back", !expectsAnswer("Nothing's waiting on you today.") && !expectsAnswer("Which one? I found two. The first is in Tacoma. The second is in Kent."));
  check("…and nothing said expects nothing", !expectsAnswer("") && !expectsAnswer("   "));

  const base = { said: "Nothing's waiting on you today.", building: 0, needsBefore: 0, needsNow: 0, voiceActive: true, quietBefore: false, askedElseAgoMs: null };
  check("it asked: the microphone opens for them", afterSaid({ ...base, said: "Who is it for?" }) === "listen");
  check("a plain answer with nothing being made: it rests", afterSaid(base) === "rest");
  check("a build still being made and the answer asked nothing: it asks whether there is anything else", afterSaid({ ...base, said: "On it — measuring the roof from the air. You'll see the price here in about half a minute.", building: 1 }) === "ask-else");
  check("…once, not after every answer while that build runs", afterSaid({ ...base, building: 1, askedElseAgoMs: 20_000 }) === "rest" && afterSaid({ ...base, building: 1, askedElseAgoMs: ELSE_EVERY_MS }) === "ask-else");
  check("…and what it then asks opens the microphone", ELSE_LINES.every((l) => afterSaid({ ...base, said: l, building: 1, askedElseAgoMs: 100 }) === "listen"));
  check("a read-back is never followed up on: that yes is theirs to give, not the room's", afterSaid({ ...base, said: "Send the Smith proposal to John Smith?", needsBefore: 0, needsNow: 1 }) === "rest");
  check("nobody was talking to it: it does not open a microphone on its own", afterSaid({ ...base, said: "Who is it for?", voiceActive: false }) === "rest");
  check("it listened and nobody spoke: it does not try again until they do", afterSaid({ ...base, said: "Who is it for?", quietBefore: true }) === "rest" && afterSaid({ ...base, building: 1, quietBefore: true }) === "rest");
  check("a follow-up's microphone gives up in seconds, not the quarter minute a tap gets", FOLLOW_IDLE_MS >= 5000 && FOLLOW_IDLE_MS <= 9000);

  const t = (state: string, status: string | null) => ({ state, action: status ? action("build_roof", status as FeedAction["status"]) : null }) as Parameters<typeof buildingNow>[0][number];
  check("what is 'being made' is a build that runs behind — not a look-up that takes a second, not a build that is over", buildingNow([t("working", "RUNNING"), t("working", "QUEUED"), t("working", null), t("done", "DONE"), t("needs", "AWAITING")]) === 2);

  // The voice follows those rules, and only those.
  const voice = src("src/components/v3/operator-app/use-board-voice.ts");
  const ears = src("src/components/v3/deck-voice/use-deck-speech.ts");
  const end = voice.slice(voice.indexOf("// Everything has been said."), voice.indexOf("// The microphone it opened closed again"));
  check("the voice asks the rules when everything has been said — never while it is muted, they talk, the page is hidden or they type", /const what = afterSaid\(\{ said, building: w\.building, needsBefore: needsSeen\.current, needsNow: w\.needs, voiceActive: [^}]+\}\);/.test(end) && /if \(!said \|\| mutedRef\.current \|\| busyRef\.current \|\| !canFollow\.current\) return;/.test(end) && /document\.visibilityState !== "visible"/.test(end) && /INPUT\|TEXTAREA\|SELECT/.test(end));
  check("…a 'One sec.' is not something to follow up on: only what was told", /lastSaid\.current = t;/.test(voice.slice(voice.indexOf("const tell = useCallback"), voice.indexOf("/** A voice tried by ear"))) && !/lastSaid\.current = ack/.test(voice.slice(voice.indexOf("const talkTurn"), voice.indexOf("// The ears' way of listening never changes"))));
  check("…the microphone it opens is a tap's, with the shorter give-up", /beginRef\.current\("tap", \{ idleMs: FOLLOW_IDLE_MS \}\);/.test(end) && /speech\.start\(mode === "hold" \? "hold" : tapWay\(\), opts\);/.test(voice) && /idleFor\.current = opts\?\.idleMs && opts\.idleMs > 0 \? opts\.idleMs : IDLE_TAKE_MS;/.test(ears) && /if \(!t\.spoke && age > idleFor\.current\) \{/.test(ears));
  check("…it closes without a word, and is theirs the moment they touch the button", /if \(follow\.current\) return;\s+setNote\(\{ text: "Didn't catch that/.test(voice) && (voice.match(/follow\.current = false;\s+quietBefore\.current = false;/g) ?? []).length === 2 && /quietBefore\.current = false;\s+follow\.current = false;\s+needsSeen\.current = watchRef\.current\(\)\.needs;/.test(voice));
  check("…and only where the server writes it down (the browser's own recogniser complains about a silence)", /canFollow\.current = speech\.mode === "record";/.test(voice));
  check("the screen says whose turn it is", /voice\.followUp \? "Your turn…" : "Listening…"/.test(src("src/components/v3/operator-app/operator-board.tsx")));

  // Other subjects and a recommendation: the rules, on the board only.
  const engine = src("src/lib/assistant/engine.ts");
  const rules = engine.slice(engine.indexOf("export const COMPANION_RULES"), engine.indexOf("/** The prompt for a turn:"));
  check("on its own screen it answers other subjects itself, with no tool — and their business still comes only from the tools", /OTHER SUBJECTS/.test(rules) && /never call a tool or ask for more tools for it/.test(rules) && /still comes only from the tools/.test(rules) && /no live news, weather or store prices/.test(rules) && /licensed professional/.test(rules));
  check("…asked what it thinks, it picks one and says why", /RECOMMEND/.test(rules) && /ONE clear pick/.test(rules) && /Never answer 'it depends' alone/.test(rules));
  check("…it offers the next step as a question, and leaves 'anything else?' to the screen", /KEEP IT A CONVERSATION/.test(rules) && /Never ask 'anything else\?'/.test(rules));
  check("only requests asked on the board are told so, after the rules everyone shares", /companion \? COMPANION_RULES : "",\s+fast \? `THIS CONVERSATION/.test(engine) && /: null, boardNote, many\);/.test(engine) && (engine.match(/COMPANION_RULES/g) ?? []).length === 2);

  // Its voice, picked by ear.
  const speak = src("src/app/api/assistant/speak/route.ts");
  check("a picked voice is one of the desk's, kept with the person's own settings", parsePrefs(JSON.stringify({ say: "coral" })).say === "coral" && parsePrefs(JSON.stringify({ say: "robot" })).say === null && parsePrefs("{}").say === null);
  check("…it speaks in the one they picked, else the shop's desk voice as before — and a voice can be heard before it is kept", /const voice = tryVoice \?\? prefs\?\.say \?\? \(desk\?\.voice && \(VOICES as readonly string\[\]\)\.includes\(desk\.voice\) \? desk\.voice : "marin"\);/.test(speak) && /\(VOICES as readonly string\[\]\)\.includes\(body\.voice\) \? body\.voice : null/.test(speak));
  check("…warmer on the Operator's own screen only: everyone else hears what they did", /(?:instructions|how): own \? HOW_WARM : HOW/.test(speak) && /operatorAppFor\(actor\.userId\)\.catch\(\(\) => false\)/.test(speak));
  const screen = src("src/components/v3/operator-app/operator-board.tsx");
  check("the voices are in the open on the menu, and a tap keeps one and says a line in it", /data-opb-voices/.test(screen) && /\{VOICES\.map\(\(v\) => \(/.test(screen) && /void keepVoice\(v\)\s+\.then\(\(\) => \{\s+forgetClips\(\);\s+voice\.preview\(VOICE_SAMPLE\);/.test(screen));
  check("…the other settings form does not lose it", /say: before\.say,/.test(src("src/actions/assistant.ts")));
}

// ── live listening (2026-12-08) ──
// Owner, after his phone's own numbers ("it is very slow not instant" — a request left 2.4–3.6 s after his last word,
// 1.0–1.9 s of that the write-down): "Live listening, OpenAI" on a one-click question. The microphone is streamed to
// OpenAI's live transcription while he speaks, BESIDE the recorder; whatever the live ears cannot do, the piece is
// written down the way before.
{
  // The pass.
  const on = hearConfig({ OPENAI_API_KEY: "sk-test" });
  check("on wherever the AI is set up, with OpenAI's live model, connecting where the key is made", on !== null && on.model === DEFAULT_HEAR_MODEL && on.base === "https://api.openai.com/v1" && on.socket === "wss://api.openai.com/v1/realtime?intent=transcription", on);
  check("…off by one setting, and off with no key at all", hearConfig({ OPENAI_API_KEY: "sk-test", ASSISTANT_HEAR: "off" }) === null && hearConfig({}) === null);
  const stand = hearConfig({ OPENAI_API_KEY: "sk-test", OPENAI_BASE_URL: "http://127.0.0.1:4721/v1/" });
  check("…a stand's pretend service is never left for the real one: the connection follows the key", stand?.socket === "ws://127.0.0.1:4721/v1/realtime?intent=transcription" && stand.base === "http://127.0.0.1:4721/v1", stand);
  check("…and both can be named", hearConfig({ OPENAI_API_KEY: "k", ASSISTANT_HEAR_MODEL: "other-model", ASSISTANT_HEAR_URL: "wss://example.test/x" })?.model === "other-model" && hearConfig({ OPENAI_API_KEY: "k", ASSISTANT_HEAR_URL: "wss://example.test/x" })?.socket === "wss://example.test/x");
  const kw = hearKeywords(["Smith", "smith", " 202nd  St SE ", "a", "<b>GAF</b>", "x".repeat(51), "two\nlines", ...Array.from({ length: 150 }, (_, i) => `word ${i}`)]);
  check("the company's words go as the live model takes them: each once, one line, no angle brackets, 2–50 characters, a hundred at most", kw[0] === "Smith" && kw[1] === "202nd St SE" && kw[2] === "b GAF /b" && kw[3] === "two lines" && kw.length === 100 && kw.every((w) => !/[<>\n]/.test(w) && w.length >= 2 && w.length <= 50), kw.slice(0, 6));
  const full = hearSession({ model: DEFAULT_HEAR_MODEL }, "en", ["Smith"], false) as { type: string; audio: { input: { format?: { type: string; rate: number }; turn_detection?: unknown; transcription: { model: string; languages?: string[]; keywords?: string[] } } } };
  check("the key is made for a session that can ONLY transcribe: 24 kHz PCM, the language, the words — and the page ends the turn (no turn detection asked)", full.type === "transcription" && full.audio.input.format?.rate === HEAR_SAMPLE_RATE && HEAR_SAMPLE_RATE === 24000 && full.audio.input.format.type === "audio/pcm" && full.audio.input.transcription.languages?.join() === "en" && full.audio.input.transcription.keywords?.join() === "Smith" && !("turn_detection" in full.audio.input), full);
  const plain = hearSession({ model: DEFAULT_HEAR_MODEL }, "en", ["Smith"], true) as typeof full;
  check("…asked the plainest way when that is not taken: the model alone", plain.type === "transcription" && JSON.stringify(plain.audio.input) === JSON.stringify({ transcription: { model: DEFAULT_HEAR_MODEL } }) && !("keywords" in (hearSession({ model: "m" }, "en", [], false) as typeof full).audio.input.transcription), plain);
  // (2026-12-07: the service answered the owner's phone "model_not_found" — the page may ask for the second model)
  const second = hearConfig({ OPENAI_API_KEY: "sk-test" }, 1);
  check("the live ears have a second model to ask for: the write-down's own, on the same connection", second?.model === FALLBACK_HEAR_MODEL && second.rung === 1 && second.socket === on?.socket && on?.rung === 0, second);
  check("…which can be named, or turned off — and is never the first one again", hearConfig({ OPENAI_API_KEY: "k", ASSISTANT_HEAR_FALLBACK_MODEL: "other" }, 1)?.model === "other" && hearConfig({ OPENAI_API_KEY: "k", ASSISTANT_HEAR_FALLBACK_MODEL: "off" }, 1) === null && hearConfig({ OPENAI_API_KEY: "k", ASSISTANT_HEAR_MODEL: "m", ASSISTANT_HEAR_FALLBACK_MODEL: "m" }, 1) === null && hearConfig({ OPENAI_API_KEY: "k", ASSISTANT_HEAR: "off" }, 1) === null);
  const old = hearSession({ model: FALLBACK_HEAR_MODEL, rung: 1 }, "es", ["Smith", "Oak Street"], false) as { type: string; audio: { input: { format?: { type: string; rate: number }; turn_detection?: unknown; transcription: Record<string, unknown> } } };
  check("…its session in its own words: one language, the company's words as a line, the turn left to the page", old.type === "transcription" && old.audio.input.format?.rate === HEAR_SAMPLE_RATE && old.audio.input.turn_detection === null && JSON.stringify(old.audio.input.transcription) === JSON.stringify({ model: FALLBACK_HEAR_MODEL, language: "es", prompt: "Smith, Oak Street" }), old);
  check("…and the plainest way is the model alone, as for the first", JSON.stringify((hearSession({ model: FALLBACK_HEAR_MODEL, rung: 1 }, "en", ["Smith"], true) as typeof old).audio.input) === JSON.stringify({ transcription: { model: FALLBACK_HEAR_MODEL } }));
  const lib = src("src/lib/assistant/liveEars.ts");
  check("…the company's key never reaches the page: the key handed over is made for it, short-lived", /realtime\/client_secrets/.test(lib) && /expires_after: \{ anchor: "created_at", seconds: HEAR_KEY_SECONDS \}/.test(lib) && /Authorization: `Bearer \$\{cfg\.key\}`/.test(lib) && /import "server-only";/.test(lib));

  // Who may have one.
  const route = src("src/app/api/assistant/hear/route.ts");
  const order = (a: string, b: string) => route.indexOf(a) > 0 && route.indexOf(b) > route.indexOf(a);
  check("a key is handed only to somebody signed in whom the Operator is open to — and whose own screen it is", /actorForSession\(\)/.test(route) && /refusal\(actor, "today", false\)/.test(route) && /if \(!\(await operatorAppFor\(userId\)\)\) return NextResponse\.json\(OFF, \{ status: 404 \}\)/.test(route) && order("operatorAppFor(userId)", "mintHear(") && order("actorForSession()", "mintHear("));
  check("…from this site's own page, within the hour's allowance and the trial's — and what it hands over is not kept anywhere", /if \(!sameSite\(req\)\)/.test(route) && /rateLimitShared\(`assistant-live-ears:\$\{organizationId\}`/.test(route) && /takeTrialCap\(organizationId, "aiCalls"\)/.test(route) && /"Cache-Control": "no-store"/.test(route) && order("rateLimitShared(", "mintHear("));
  check("…a key that could not be made costs the trial nothing, and the minutes streamed are noted for the cost page", /await trial\.refund\(\);/.test(route) && /notePaidCall\("openai", "live-transcribe-minute"/.test(route) && /"live-transcribe-minute": 1\.7/.test(src("src/lib/paidApiCosts.ts")));

  // Beside the recorder, never instead of it.
  const ears = src("src/components/v3/deck-voice/live-ears.ts");
  const hook = src("src/components/v3/deck-voice/use-deck-speech.ts");
  const words = hook.slice(hook.indexOf("const wordsOf = React.useCallback("), hook.indexOf("const livePassFor = React.useCallback("));
  check("every piece is still recorded, and its words are the live ears' only when they are there in a moment", /const LIVE_HEDGE_MS = 350;/.test(hook) && /if \(!live\) return writeDown\(blob\);/.test(words) && /Promise\.race\(\[theirs, new Promise<null>\(\(r\) => window\.setTimeout\(\(\) => r\(null\), LIVE_HEDGE_MS\)\)\]\)/.test(words));
  check("…late, not usable or not to be had: the recording is written down the way before — and whichever has words first is used", /const old = writeDown\(blob, quiet\);/.test(words) && /Promise\.race\(\[theirs\.then\(\(text\) => \(\{ live: text \}\)\), old\.then\(\(o\) => \(\{ old: o \}\)\)\]\)/.test(words) && (words.match(/return old;/g) ?? []).length === 2 && /quiet\.off = true;/.test(words));
  check("…the live words are made ready as the server makes its own ready, and words in another script than the English asked for are not taken", /cleanHeard\(w\.text\)\.slice\(0, 600\)/.test(words) && /english && OTHER_SCRIPT\.test\(text\)/.test(words) && cleanHeard("Thank you.") === "" && MADE_UP.test("Thanks for watching!") && OTHER_SCRIPT.test("Президеншиал руф") && !OTHER_SCRIPT.test("Presidential roof at 12103 202nd St SE"));
  check("…a write-down the live words beat says nothing afterwards — no error for a request that was heard", /if \(quiet\?\.off\) return \{ text: "", failed: false \};[\s\S]{0,120}lastHeardMs\.current = /.test(hook) && (hook.match(/if \(quiet\?\.off\) return \{ text: "", failed: false \};/g) ?? []).length === 2);
  check("the live ears' turn ends exactly where the recorder's piece does — at the pause, and at the tap or the lift that ends it", /if \(m\.live\) t\.live = \{ words: m\.live\.take\(\), mark: m\.live\.mark, report: m\.live\.report \};\s+try \{\s+t\.recorder\.stop\(\);/.test(hook) && /if \(send && t && t\.recorder\.state !== "inactive"\) t\.live = \{ words: live\.take\(\), mark: live\.mark, report: live\.report \};\s+live\.close\(send\);/.test(hook) && /void hearLive\(blob, t\.spoke, t\.live\);\s+else void transcribe\(blob, m\.how, t\.live\);/.test(hook));
  check("…a take thrown away on silence is dropped by them too", /old\.send = false;\s+try \{\s+old\.recorder\.stop\(\);[\s\S]{0,160}m\.live\?\.clear\(\);/.test(hook));
  check("they are opened only where a screen asks for them and listens for one request — the Operator's board; nobody else's microphone is streamed", /if \(h\.current\.liveEarsUrl && h\.current\.snap && \(m\.how === "live" \|\| m\.how === "hold"\)\) \{/.test(hook) && (hook.match(/openLiveEars\(/g) ?? []).length === 1);
  const others = ["src/components/v3/assistant/conversation.tsx", "src/components/v3/assistant/operator-sheet.tsx", "src/components/v3/operator-app/use-operator-voice.ts", "src/components/v3/deck-voice/deck-voice.tsx"];
  check("…and only the board asks: the conversation, the old sheet and Deck Studio listen the way they did", /liveEarsUrl: "\/api\/assistant\/hear",/.test(src("src/components/v3/operator-app/use-board-voice.ts")) && others.every((f) => !/liveEarsUrl/.test(src(f))), others);
  check("they never throw and every wait has an end: a key not had, a connection that never opens or drops, a turn refused or never back — each answers null", /if \(!p\) return giveUp\(1\);/.test(ears) && /if \(!ready\) giveUp\(2\);/.test(ears) && /socket\.onclose = \(\) => giveUp\(ready \? 3 : 2\);/.test(ears) && /miss = 4;/.test(ears) && /miss = 5;\s+finish\(w, null\);\s+\}, LIVE_TAKE_MAX_MS\);/.test(ears) && /export const LIVE_TAKE_MAX_MS = 4000;/.test(ears) && /for \(const w of \[\.\.\.waiting\]\) finish\(w, null\);/.test(ears));
  check("…the first words are not lost to the handshake: sound is kept while the connection comes up, then sent in order with the turn ends between", /pending\.push\(pcm\);/.test(ears) && /else pending\.push\(\{ commit: w\.id \}\);/.test(ears) && /if \(p instanceof Int16Array\) append\(p\);\s+else send\(\{ type: "input_audio_buffer\.commit", event_id: p\.commit \}\);/.test(ears));
  check("…the session is said on connecting, and a refusal of that message is the session's own — never a turn's, never the end of the listening", /send\(\{ type: "session\.update", event_id: SESSION_EVENT, session: p\.session \}\)/.test(ears) && /if \(about === SESSION_EVENT \|\| about === SESSION_PLAIN_EVENT\) \{/.test(ears) && /if \(about === SESSION_EVENT\) sayPlain\(\);\s+return;/.test(ears));
  // (what the played service proves of all this, message by message: assistant-live-ears.check)
  check("…an error ends the listening only as a run of them: one is about one message", /if \(\+\+strays >= STRAY_MAX\) giveUp\(4\);/.test(ears) && (ears.match(/giveUp\(4\)/g) ?? []).length === 1 && /export const STRAY_MAX = 6;/.test(ears));
  check("…the key goes with the connection itself, never in its address", /new WebSocket\(p\.url, \["realtime", `openai-insecure-api-key\.\$\{p\.key\}`\]\)/.test(ears) && !/[?&]key=|client_secret=/.test(ears));
  check("three microphone openings in a row they could not be used on and they are left alone for the visit; a route that says they're off is not asked again", /const LIVE_STRIKES = 3;/.test(hook) && /if \(\+\+liveStrikes\.current >= LIVE_STRIKES\) liveOff\.current = true;/.test(hook) && /if \(res\.status === 404 \|\| res\.status === 409\) liveOff\.current = true;/.test(hook) && /if \(b\.ears\.worked\(\)\) \{\s+liveStrikes\.current = 0;/.test(hook));
  check("…the service having no such model is no strike either: the next model is asked for, and the phone remembers for a day", /if \(rung \+ 1 < LIVE_RUNGS && modelRefused\(b\.ears\.report\(\)\)\) \{\s+liveRung\.current = rung \+ 1;\s+keepLiveRung\(rung \+ 1\);\s+livePass\.current = null;/.test(hook) && /const LIVE_RUNG_MS = 24 \* 60 \* 60_000;/.test(hook) && /\.\.\.\(rung \? \{ rung \} : \{\}\)/.test(hook));
  check("…a kept key that is not taken is no strike: a new key for every opening from then on", /if \(b\.reused && \(mark === 1 \|\| mark === 2\)\) \{\s+liveKeep\.current = false;\s+livePass\.current = null;/.test(hook) && /if \(kept && liveKeep\.current && Date\.now\(\) - kept\.at < LIVE_PASS_MS\)/.test(hook));
  check("words that come while they are said show on the screen, and the second recorder that wrote them down for the eye is let go", /if \(early && m\.captions\) \{\s+m\.captions\(\);\s+m\.captions = undefined;/.test(hook) && /ev\.onPartial\(text, !waiting\.length\)/.test(ears));

  // The phone's own numbers.
  const kept = cleanClientTimes({ sentMs: 1050, heardMs: 280, answeredMs: 1500, voiceMs: 900, liveMs: 280, liveFail: 6, words: "never kept" });
  check("the trace is told how long the live words took and what stood in their way — numbers only", kept?.liveMs === 280 && kept.liveFail === 6 && !("words" in kept) && !("liveFail" in (cleanClientTimes({ sentMs: 1, liveFail: "x" }) ?? {})) && !("liveFail" in (cleanClientTimes({ sentMs: 1, liveFail: 99 }) ?? {})) && !("liveMs" in (cleanClientTimes({ sentMs: 1 }) ?? {})), kept);
  const glue = src("src/components/v3/operator-app/use-board-voice.ts");
  check("…from the ears through the board to the request's own times", /liveMs: lastLiveMs\.current, liveFail: lastLiveFail\.current, liveSaid: lastLiveSaid\.current \}\);\s+lastLiveMs\.current = null;\s+lastLiveFail\.current = null;\s+lastLiveSaid\.current = null;/.test(hook) && /liveMs: t\.liveMs \?\? null, liveFail: t\.liveFail \?\? null, liveErr: t\.liveSaid\?\.err \?\? null, liveCfg: t\.liveSaid\?\.cfg \?\? null,/.test(glue) && /liveFail: ears\?\.liveFail \?\? null, liveErr: ears\?\.liveErr \?\? null, liveCfg: ears\?\.liveCfg \?\? null, liveSeen: ears\?\.liveSeen \?\? null, liveAuto: ears\?\.liveAuto \?\? null \}\),/.test(glue));
  check("…what the service said about itself goes with them as its own codes, and its sentence only to the server's log — where nothing they said is written", /lastLiveSaid\.current = said;/.test(hook) && /body: JSON\.stringify\(\{ said \}\)/.test(hook) && /console\.warn\(`\[assistant\] live ears on a page: /.test(route) && /rateLimitShared\(`assistant-live-ears-said:\$\{organizationId\}`, 30, HOUR\)/.test(route) && order("operatorAppFor(userId)", "live ears on a page"));
  check("the live voice line stays off this screen, and so do the other vendor's ears: this only writes down what is said", !/useOperatorCall\(|streamEarsUrl/.test(glue));
}

// ── it SHOWS what it did, by itself (2026-12-07) ──
// Owner, after a day of speaking to the board: "it doesn't show what it's doing … the old cards, I cannot delete it …
// I would command with voice and everything pops up instantly."
{
  const link = "https://www.jobflex.app/dashboard/proposals/prop_gaz001";
  const changedWords = `Changed "20 ft × 20 ft gazebo": $25,741.29 — was $24,180.00. Box steps around 4 sides. They take the place of the 2 stairs that were there. 20 ft × 20 ft gazebo · 400 sq ft · 3 ft high. The earlier draft is archived. Open it: ${link}`;
  const m1 = madeFrom(changedWords);
  check("a change's own words are read back into what it made: the price, the price before, what was done", m1?.price === "$25,741.29" && m1.was === "$24,180.00" && m1.changed && m1.detail === "Box steps around 4 sides. They take the place of the 2 stairs that were there." && !/archived|Open it|http|sq ft/.test(m1.detail ?? ""), m1);
  const mRoof = madeFrom('Changed "Roof — Architectural shingle, 30-yr, 14 squares" for Dana Lee: $11,327.41 ($10,636.07 + $691.34 tax) — was $10,412.00. With 15% waste, ice & water on the whole roof, 4 sheets of plywood. 14 squares sized from a 2,400 sq ft, 2-story house at a 6/12 pitch · Architectural shingle · 30-yr · tear-off 1 layer. The earlier draft is archived. Open it: https://x.test/dashboard/proposals/p2')!;
  check("…a roof changed by what was said reads the same way: the price before, and what it now carries — not the whole roof again", mRoof.changed && mRoof.price === "$11,327.41" && mRoof.was === "$10,412.00" && mRoof.detail === "With 15% waste, ice & water on the whole roof, 4 sheets of plywood.", mRoof);
  const builtWords = `Built "Roof — Architectural shingles, 32 squares" for Dana Lee: $18,400.00 ($17,000.00 + $1,400.00 tax). 32 squares read from the air · Architectural shingles · tear-off 1 layer · 15% waste. Open it: ${link} Tell me Dana's email and I'll send it.`;
  const m2 = madeFrom(builtWords);
  check("…a new estimate has no price before, and its tax is not taken for the price", m2?.price === "$18,400.00" && m2.was === null && !m2.changed && /15% waste/.test(m2.detail ?? "") && !/Tell me/.test(m2.detail ?? ""), m2);
  check("…an answer that is not a build's makes nothing", madeFrom("You have 2 open proposals worth $40,000.") === null && madeFrom(null) === null && madeFrom('Here it is: "Roof" for Dana — $18,400, a draft.') === null);
  const spoken = spokenResult(changedWords);
  check("said aloud, a build is its price and what was done — never its facts, its link or the archive", /^Changed "20 ft × 20 ft gazebo": \$25,741\.29 — was \$24,180\.00\. Box steps around 4 sides\.$/.test(spoken) && spokenResult("Tomorrow: two visits.") === "Tomorrow: two visits.", spoken);

  // A deck changed inside its own request: the card that lands knows what was made, shows the drawing, and pops.
  const done = action("change_deck", "DONE", { id: "a-gaz", link, result: changedWords, facts: [{ k: "Deck Studio", v: "Box steps around 4 sides." }] });
  const feed = feedOf([msg("IN", "add steps around all four sides of the gazebo", 2), msg("OUT", changedWords, 2, { action: done, records: [rec("proposal", "prop_gaz001", "20 ft × 20 ft gazebo")], tools: ["change_deck"], ms: 1300 })]);
  const t1 = boardFrom({ feed, lives: [], now: NOW }).tasks[0];
  check("a change that landed is a card that knows what it made, shows its drawing, and is shown by itself", t1?.state === "done" && t1.made?.price === "$25,741.29" && t1.made.was === "$24,180.00" && t1.pop && t1.show?.proposalId === "prop_gaz001", t1 && { state: t1.state, made: t1.made, pop: t1.pop, show: t1.show });
  // "Open my last roof proposal": the record asked for is shown by itself too; a plain look-up is not.
  const opened = feedOf([msg("IN", "open me a roof proposal", 2), msg("OUT", 'Here it is: "Roof — Architectural shingles, 32 squares" for Dana Lee — $18,400, a draft.', 2, { records: [rec("proposal", "prop_roof01", "Roof — Architectural shingles, 32 squares")], tools: ["open_record"], ms: 240 })]);
  const t2 = boardFrom({ feed: opened, lives: [], now: NOW }).tasks[0];
  const looked = feedOf([msg("IN", "how much is the lee roof", 2), msg("OUT", "The Lee roof is $18,400, a draft.", 2, { records: [rec("proposal", "prop_roof01", "Roof — Architectural shingles, 32 squares")], tools: ["find"], ms: 900 })]);
  const t3 = boardFrom({ feed: looked, lives: [], now: NOW }).tasks[0];
  check("a record asked to be OPENED is shown by itself, with its own picture; one only looked up is not", t2?.pop === true && t2.made === null && t2.show?.proposalId === "prop_roof01" && t3?.pop === false, { opened: t2 && { pop: t2.pop, show: t2.show }, looked: t3?.pop });

  // While it works: the look-ups it made, then the build's own steps as the request tells them.
  const turn: LiveTurn = {
    words: "",
    cards: [],
    steps: [
      { id: "s1", label: "Find", kind: "read", done: true, tool: "find" },
      { id: "s2.0", label: "Deck Studio", kind: "build", done: true, tool: "change_deck" },
      { id: "s2.1", label: "Rate book", kind: "build", done: false, tool: "change_deck" },
    ],
  };
  const live = boardFrom({ feed: feedOf([]), lives: [{ key: "q:1", text: "make the gazebo 2 feet wider", turn, inId: null, state: "out" }], now: NOW }).tasks[0];
  check("a build run inside its request counts and names its steps like one run behind the page", live?.state === "working" && live.progress?.label === "Rate book" && live.progress.at === 2 && live.progress.of === 5 && live.progress.names?.join() === "Deck Studio,Rate book,Priced,Saved" && live.steps.length === 1 && live.steps[0].label === "Find", live && { progress: live.progress, steps: live.steps });

  const screen = src("src/components/v3/operator-app/operator-board.tsx");
  const css = src("src/components/v3/operator-app/operator-board.css");
  // (the tool's own step comes first, before the studio says anything: the build has begun, and its steps are named ahead)
  const begun = boardFrom({ feed: feedOf([]), lives: [{ key: "q:2", text: "make the gazebo 2 feet wider", turn: { words: "", cards: [], steps: [{ id: "s2", label: "Deck change", kind: "build", done: false, tool: "change_deck" }] }, inId: null, state: "out" }], now: NOW }).tasks[0];
  check("…from its first moment: begun, none of its steps done yet, all four named", begun?.progress?.label === "Starting" && begun.progress.at === 0 && begun.progress.of === 5 && begun.progress.names?.length === 4, begun?.progress);
  check("the screen: a card that pops stands first and large on Tasks — never over a sheet being read — until the next request", /if \(t\.pop && open === null\) \{\s+setSpot\(t\.uid\);\s+setPage\("tasks"\);/.test(screen) && /setSpot\(null\);\s+const reply = request\(text, opts\);/.test(screen) && /data-spot=\{large \? "" : undefined\}/.test(screen) && /\.opb-card\[data-spot\]/.test(css));
  check("…with its price counted up from the price before, what was done, and what to do next", /<Money to=\{m\.price\} from=\{m\.was\} \/>/.test(screen) && /data-opb-made-detail/.test(screen) && /large && onSay && t\.next\.length/.test(screen) && /prefers-reduced-motion: reduce/.test(screen));
  check("a running card names its steps as they happen, and thinks before the first", /data-opb-trail/.test(screen) && /data-opb-think/.test(screen) && /\.opb-trail > span\[data-st="now"\]/.test(css) && /@keyframes opb-think/.test(css));
  check("a finished card has a control that can be SEEN to clear it, the board tidies from the first one, and says how", /data-opb-clear/.test(screen) && /aria-label="Clear from the board" onClick=\{onAway\}/.test(screen) && /finished\.length >= 1 \?/.test(screen) && /data-opb-hint/.test(screen) && /\.opb-card-x \{/.test(css));
  const voice = src("src/components/v3/operator-app/use-board-voice.ts");
  const many = src("src/components/v3/operator-app/use-operator-many.ts");
  check("a build's result is said short, in its own request and when it lands behind the page", /tell\(spokenResult\(words\)\);/.test(voice) && /tellRef\.current\(firstLine\(spokenResult\(landed\.text\), 260\)\)/.test(screen));
  check("a build behind the page is read the moment its run is over, and looked for more often", /\.then\(\(\) => \(alive\.current \? feedNow\(\)\.then\(take\) : undefined\)\)/.test(many) && /const POLL_MS = 1500;/.test(many));
}

console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);

// ── the panel over the page, the conversations kept, one card for one record, the wave as loud as the voice
//    (owner, 2026-12-10) ──
{
  const css = src("src/components/v3/operator-app/operator-app.css");
  const app = src("src/components/v3/operator-app/operator-app.tsx");
  check("the page under the panel is a little darker and out of focus, and a click on it closes the panel", /\.jf-opx\.opx-scrim \{[\s\S]{0,200}background: var\(--opx-scrim\);[\s\S]{0,120}backdrop-filter: blur\(var\(--opx-blur\)\);/.test(css) && /\{panel \? <div className="jf-opx opx-scrim" aria-hidden onClick=\{panel\.close\} data-opx-scrim \/> : null\}/.test(app));
  check("the panel's head line runs on from JobFlex's top bar", /\.jf-opx\.opx-panel \.opx-hd \{\s+height: var\(--topbar-h, 62px\);[\s\S]{0,80}border-bottom-width: 2px;/.test(css));
  check("the wave stands as tall as the voice is loud, from the meter that already listens", /noteLevel\(rms\);/.test(src("src/components/v3/deck-voice/use-deck-speech.ts")) && /\.opx-wave\[data-live\] i \{[\s\S]{0,80}transform: scaleY\(calc\(0\.18 \+ var\(--lv, 0\) \* var\(--k\)\)\);/.test(css) && /useMicLevel\(voice\.on, wave\);/.test(app));
  check("what is heard comes in softly, word by word", /\.opx-bub\.hearing \.opx-w \{\s+animation: opx-word/.test(css) && /className="opx-w"/.test(app));

  // the conversations: five kept, the one used longest ago let go of, never the open one
  const t0 = new Date("2026-12-10T10:00:00Z");
  const at = (m: number) => new Date(t0.getTime() + m * 60_000);
  const first = startThread(null, at(0), "a", "What needs me today?");
  check("the first new conversation keeps everything said before as one, named by the last thing asked", first.state.list.length === 2 && first.state.list[0].spans[0].from === BEGINNING && first.state.list[0].spans[0].to === at(0).toISOString() && first.state.list[0].title === "What needs me today?" && first.state.current === "a" && first.dropped.length === 0, first.state);
  const st = [1, 2, 3].reduce((acc, i) => startThread(acc.state, at(i), `n${i}`, null), first);
  check("five are kept", st.state.list.length === 5 && st.dropped.length === 0);
  const back = switchThread(st.state, "a", at(5));
  check("going back to one opens it again from now, the one left closed", back.current === "a" && back.list.find((t) => t.id === "a")?.spans.at(-1)?.to === null && back.list.find((t) => t.id === "n3")?.spans.every((s) => s.to !== null) === true);
  const six = startThread(back, at(6), "n4", null);
  check("a sixth lets go of the one used longest ago — the first, not the one just gone back to", six.state.list.length === 5 && six.dropped.length === 1 && six.dropped[0].id === "a-0" && six.state.list.some((t) => t.id === "a"), six.dropped.map((t) => t.id));
  const rows = threadRows(six.state, at(7));
  check("they are listed the open one first, then the newest used", rows[0].id === "n4" && rows[0].current && rows[1].id === "a" && rows.slice(1).every((r, i, a) => i === 0 || a[i - 1].at >= r.at), rows.map((r) => r.id));
  check("a new conversation is named by its first request at once", threadRows(six.state, at(7), "What's on tomorrow?")[0].title === "What's on tomorrow?" && threadRows(six.state, at(7))[0].title === "New conversation");
  check("a conversation is the time it was open, as a filter", JSON.stringify(spansWhere({ id: "x", title: null, spans: [{ from: at(0).toISOString(), to: at(1).toISOString() }, { from: at(5).toISOString(), to: null }] })) === JSON.stringify({ OR: [{ createdAt: { gte: at(0), lt: at(1) } }, { createdAt: { gte: at(5) } }] }));
  check("a stored list that makes no sense is no conversations at all — the one stream, as before", parseThreads("{") === null && parseThreads(JSON.stringify({ current: "zz", list: [] })) === null && parseThreads(JSON.stringify(six.state))?.list.length === 5);
  check("forgetting keeps the rows the monthly command count reads", /deleteMany\(\{ where: \{ \.\.\.where, countsAsCommand: false \} \}\)/.test(src("src/lib/assistant/threads.ts")) && /updateMany\(\{ where: \{ \.\.\.where, countsAsCommand: true \}, data: \{ body: "", metaJson: null \} \}\)/.test(src("src/lib/assistant/threads.ts")));
  check("the model reads only the conversation open now", /readThreads\(actor\)\.then\(\(threads\) =>\s+db\.assistantMessage\.findMany\(\{\s+where: \{ \.\.\.messagesWhere\(actor, threads\), id: \{ not: inbound\.id \} \}/.test(src("src/lib/assistant/engine.ts")));

  // one record asked for, one card (owner: "when I asked to show last accepted proposal it showed all cards of proposal")
  const hits = cardsFrom("find", { proposals: [
    { id: "p1", title: "Patel Residence — Roof Replacement", client: "Rohan Patel", status: "ACCEPTED", total: 18444 },
    { id: "p2", title: "Diaz — Kitchen Remodel Quote", client: "Elena Diaz", status: "SENT", total: 45368 },
    { id: "p3", title: "Lee Fence", client: "Kim Lee", status: "VIEWED", total: 4250 },
  ] });
  const shown = (text: string, asked: string | null) => cardsFor({ cards: hits, records: [], action: null, text, asked }).map((c) => c.id).join();
  check("an answer that names a record in its own words shows that record alone", shown("Your last accepted one was the Patel roof, signed Dec 2.", null) === "p1", shown("Your last accepted one was the Patel roof, signed Dec 2.", null));
  check("…or by its price", shown("That one came to $18,444 and was accepted on Tuesday.", null) === "p1");
  check("a request for ONE shows one, even when the words name none", shown("Here it is.", "show me the last accepted proposal") === "p1" && asksForOne("my latest estimate") && !asksForOne("my last three proposals") && !asksForOne("show my last proposals"));
  check("a request for several still shows them all", shown("Here are your newest three.", "my latest 3 proposals") === "p1,p2,p3");
}
