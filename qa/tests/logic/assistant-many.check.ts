// Several requests at once, and the phone's board (lib/assistant/many, components/v3/operator-app/operator-board —
// owner, 2026-12-07, with his design "Your business, in motion.": "this is multifunction at the same time. So check
// and make it smart … make sure it works super fast. And wow effect."). The pure part: which requests may go side by
// side, the conversation each of them is told (in pairs, without what is still out elsewhere), which read-back a new
// one replaces, which of two conversations is the newer, the cards the board draws from answers that came back in any
// order — and the glue read from the source: side by side is the board's only, by the one access rule; the old
// surfaces keep one read-back at a time; the screen picks the board on a phone and the conversation on a desk; the
// look is changed in one place and never pretends to pause.
//
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/assistant-many.check.ts
import "../_lib/_server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { boardFrom, type BoardLive } from "../../../src/lib/assistant/board";
import { fresherFeed, historyFor, IN_FLIGHT_MS, MANY_AT_ONCE, OUT_FOR_MS, sameThing, standsAlone, whichOneWords, type HistoryRow } from "../../../src/lib/assistant/many";
import { metaOf, packMeta, reOf, type AssistantFeed, type FeedAction, type FeedMessage, type WorkItem } from "../../../src/lib/assistant/shared";
import { EMPTY_TURN, takeEvent } from "../../../src/lib/assistant/stream";
import { BOARD_MAX_WIDTH, isPhone, operatorLook } from "../../../src/components/v3/operator-app/look";
import { earlyAsk, instantSay, instantSayReply, lastQuestion } from "../../../src/lib/assistant/quickAsks";
import { fitGroups, lookAhead } from "../../../src/lib/assistant/route";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail !== "" ? ` — ${JSON.stringify(detail)}` : ""}`);
};
const src = (rel: string) => readFileSync(join(__dirname, "../../../", rel), "utf8");
const noComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

const NOW = new Date("2026-12-07T18:00:00.000Z");
const at = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();
const rec = (kind: WorkItem["kind"], id: string, label: string): WorkItem => ({ kind, id, label, at: at(5) });
const msg = (id: string, direction: "IN" | "OUT", body: string, min: number, more: Partial<FeedMessage> = {}): FeedMessage => ({ id, direction, body, createdAt: at(min), action: null, ...more });
const action = (id: string, tool: string, status: FeedAction["status"], more: Partial<FeedAction> = {}): FeedAction => ({ id, tool, status, readback: `Read back: ${tool}.`, result: null, createdAt: at(9), facts: [], progress: null, link: null, records: [], ...more });
const feedOf = (messages: FeedMessage[], waiting: FeedAction[] = [], more: Partial<AssistantFeed> = {}): AssistantFeed => ({ messages, awaiting: waiting[0] ?? null, waiting, usage: { used: 3, limit: 300 }, lang: "en-US", ...more });

// ── which requests may go side by side ──
{
  const alone = ["Check overdue invoices", "Build a deck estimate for 12 Oak Street", "What's on tomorrow?", "Who owes us money?", "Schedule the Miller roof inspection Friday at nine", "Assign crew to the Johnson job", "What needs my attention today?", "How much did we make this month?", "Show my open proposals", "Покажи открытые предложения"];
  const leans = ["yes", "no", "Do it", "Cancel", "1234", "send it", "Send it to Dana", "to Smith", "and text him", "Also add a note", "make it Friday", "Change it to nine", "the second one", "tomorrow", "What about that job?", "Email them the invoice", "no, make it Friday at nine", "Text her the address", "again", "Отправь ему", "да", ""];
  check("a request that names what it is about goes beside the others", alone.every(standsAlone), alone.filter((t) => !standsAlone(t)));
  check("a yes, a no, a number, one word, or words that go on from the last answer wait for it", leans.every((t) => !standsAlone(t)), leans.filter(standsAlone));
  check("…“this week” points at the calendar, not at the last answer", standsAlone("What is on this week?") && standsAlone("Jobs starting this Monday") && !standsAlone("Send this to Dana"));
  check("four at once, the rest wait their turn", MANY_AT_ONCE === 4);
}

// ── a reply names the message it answers ──
{
  const packed = packMeta({ re: "msg-1", about: "act-9" });
  check("a reply is kept with the message it answers and the change it is about", reOf(packed) === "msg-1" && metaOf(packed, at(0))?.re === "msg-1" && metaOf(packed, at(0))?.about === "act-9", packed);
  check("…nothing to say is still kept as nothing, and an id too long to be ours is left out", packMeta({}) === null && packMeta({ re: "x".repeat(80) }) === null && reOf(JSON.stringify({ re: "x".repeat(80) })) === null && reOf("not json") === null && reOf(null) === null && reOf(JSON.stringify({ tools: ["find"] })) === null);
}

// ── the conversation, as one request reads it ──
{
  const row = (id: string, direction: "IN" | "OUT", body: string, min: number, re?: string): HistoryRow => ({ id, direction, body, createdAt: at(min), metaJson: re ? packMeta({ re }) : null });
  const nowMs = NOW.getTime();
  // Asked A then B; B's answer was kept first.
  const crossed = [row("a", "IN", "check overdue invoices", 3), row("b", "IN", "what's on tomorrow", 3), row("b1", "OUT", "Tomorrow: two jobs.", 2, "b"), row("a1", "OUT", "Three invoices are overdue.", 1, "a")];
  const paired = historyFor(crossed, { dropOpen: true, nowMs, keep: 12 });
  check("answers that came back in another order are put back with their own questions", paired.map((m) => m.body).join("|") === "check overdue invoices|Three invoices are overdue.|what's on tomorrow|Tomorrow: two jobs.", paired);
  // C is still out elsewhere.
  const withOpen = [...crossed, row("c", "IN", "build a deck estimate for 12 Oak Street", 0.5)];
  check("a request still being answered elsewhere is left out of another's reading", !historyFor(withOpen, { dropOpen: true, nowMs, keep: 12 }).some((m) => m.body.startsWith("build a deck")));
  check("…one at a time (the desk, the panel, a text) reads the conversation whole, as before", historyFor(withOpen, { dropOpen: false, nowMs, keep: 12 }).some((m) => m.body.startsWith("build a deck")));
  check("…and one that was never answered is told again once it is plainly over", historyFor([row("old", "IN", "who owes us", IN_FLIGHT_MS / 60_000 + 1), ...crossed], { dropOpen: true, nowMs, keep: 12 })[0].body === "who owes us");
  // Lines kept before replies named their message.
  const before = [row("x", "IN", "who owes us", 9), row("x1", "OUT", "Ace owes $500.", 9), row("y", "IN", "what's on today", 8), row("y1", "OUT", "Nothing today.", 8)];
  check("lines kept before replies named their message are paired by what follows them — none is dropped", historyFor(before, { dropOpen: true, nowMs, keep: 12 }).length === 4 && historyFor(before, { dropOpen: true, nowMs, keep: 12 })[1].body === "Ace owes $500.");
  check("a reply that names a message outside the window stays where it was kept", historyFor([row("z1", "OUT", "Your estimate is ready.", 4, "gone"), ...before], { dropOpen: true, nowMs, keep: 12 })[0].body === "Your estimate is ready.");
  check("only the newest lines are told", historyFor([...before, ...crossed], { dropOpen: true, nowMs, keep: 3 }).length === 3 && historyFor([...before, ...crossed], { dropOpen: true, nowMs, keep: 3 })[2].body === "Tomorrow: two jobs.");
}

// ── read-backs side by side ──
{
  const smith = rec("proposal", "p1", "Smith roof");
  const lee = rec("proposal", "p2", "Lee deck");
  check("a new read-back replaces only the one it corrects: the same change about the same record", sameThing({ tool: "send_proposal", facts: [], records: [smith] }, { tool: "send_proposal", facts: [], records: [smith] }) && !sameThing({ tool: "send_proposal", facts: [], records: [smith] }, { tool: "send_proposal", facts: [], records: [lee] }) && !sameThing({ tool: "send_proposal", facts: [], records: [smith] }, { tool: "schedule_job", facts: [], records: [smith] }));
  check("…where neither names a record, the same first fact", sameThing({ tool: "create_client", facts: [{ k: "Name", v: "Dana Smith" }] }, { tool: "create_client", facts: [{ k: "Name", v: " dana smith " }] }) && !sameThing({ tool: "create_client", facts: [{ k: "Name", v: "Dana Smith" }] }, { tool: "create_client", facts: [{ k: "Name", v: "Ana Lee" }] }));
  const words = whichOneWords(["Send the Smith proposal to Dana?", "Schedule the Miller inspection Friday 9:00?"], true);
  check("a bare yes with more than one waiting is never guessed: it is asked which", /^2 things are waiting for your OK:/.test(words) && words.includes("1) Send the Smith proposal") && words.includes("2) Schedule the Miller") && /Tap the one you mean/.test(words) && /Open JobFlex/.test(whichOneWords(["a", "b"], false)), words);
}

// ── two conversations, out of order ──
{
  const older = feedOf([msg("m1", "IN", "a", 5)], [], { at: 1000 });
  const newer = feedOf([msg("m1", "IN", "a", 5), msg("m2", "OUT", "b", 4)], [], { at: 2000 });
  check("the conversation read later wins, whichever arrives last", fresherFeed(older, newer) && !fresherFeed(newer, older) && fresherFeed(null, older));
  check("…one read before that was told is compared by its newest line", fresherFeed({ ...older, at: undefined }, { ...newer, at: undefined }) && !fresherFeed({ ...newer, at: undefined }, { ...older, at: undefined }));
}

// ── the board ──
{
  // Three requests asked together; the answers were kept B, C, A — C's is a read-back.
  const send = action("act-send", "send_proposal", "AWAITING", { readback: "Send the Smith roof proposal to Dana at dana@example.com?", records: [rec("proposal", "p1", "Smith roof")] });
  const visit = action("act-visit", "schedule_job", "AWAITING", { readback: "Schedule the Miller inspection Friday at 9:00?", createdAt: at(1) });
  const messages = [
    msg("a", "IN", "Check overdue invoices", 3),
    msg("b", "IN", "What's on tomorrow?", 3),
    msg("c", "IN", "Send the Smith roof proposal", 3),
    msg("b1", "OUT", "Tomorrow: two jobs.", 2, { re: "b", tools: ["schedule"] }),
    msg("c1", "OUT", send.readback, 2, { re: "c", action: send }),
    msg("a1", "OUT", "Three invoices are overdue.", 1, { re: "a", tools: ["money"] }),
    msg("d", "IN", "Schedule the Miller inspection Friday at nine", 1),
    msg("d1", "OUT", visit.readback, 1, { re: "d", action: visit }),
  ];
  const board = boardFrom({ feed: feedOf(messages, [visit, send]), lives: [], now: NOW });
  const by = (id: string) => board.tasks.find((t) => t.id === id);
  check("each answer lands on its own card, whatever order they came back in", by("a")?.text === "Three invoices are overdue." && by("b")?.text === "Tomorrow: two jobs." && by("a")?.state === "done" && by("b")?.state === "done", board.tasks.map((t) => [t.id, t.state, t.text]));
  check("two read-backs wait at once, each on its own card with its own buttons", by("c")?.state === "needs" && by("c")?.waiting === true && by("c")?.action?.id === "act-send" && by("d")?.state === "needs" && by("d")?.action?.id === "act-visit" && board.counts.needs === 2);
  check("…a conversation read before the list existed still shows the newest one", boardFrom({ feed: { ...feedOf(messages, [visit, send]), waiting: undefined }, lives: [], now: NOW }).counts.needs === 1);
  const onWay = boardFrom({ feed: feedOf(messages, [visit, send]), lives: [], answeringAll: new Set(["act-send"]), now: NOW });
  check("a yes on its way rests that card's buttons and leaves the other's alone", onWay.tasks.find((t) => t.id === "c")?.chip === "On it" && onWay.tasks.find((t) => t.id === "c")?.waiting === false && onWay.tasks.find((t) => t.id === "d")?.waiting === true);

  // The answer to a tap names the read-back that was tapped.
  const done = { ...send, status: "DONE" as const, result: "Sent to Dana." };
  const tapped = [...messages.slice(0, 4), msg("c1", "OUT", send.readback, 2, { re: "c", action: done }), ...messages.slice(5), msg("t", "IN", "Do it", 0.5), msg("t1", "OUT", "Sent to Dana.", 0.4, { re: "t", about: "act-send" })];
  const after = boardFrom({ feed: feedOf(tapped, [visit]), lives: [], now: NOW });
  check("the answer to a tap lands on the card that was tapped, not on the newest one", after.tasks.find((t) => t.id === "c")?.state === "done" && after.tasks.find((t) => t.id === "c")?.text === "Sent to Dana." && after.tasks.find((t) => t.id === "d")?.state === "needs" && !after.tasks.some((t) => t.asked === "Do it"), after.tasks.map((t) => [t.id, t.state, t.text]));

  // Requests of this page: out (with how each is going), in line, one that didn't go.
  let turn = takeEvent(EMPTY_TURN, { t: "step", id: "0:0", tool: "money", label: "Money", kind: "read" });
  turn = takeEvent(turn, { t: "words", text: "You collected $12,480 this month." });
  const lives: BoardLive[] = [
    { key: "k1", text: "How much did we make this month?", turn, inId: "e", state: "out" },
    { key: "k2", text: "Who owes us money?", turn: EMPTY_TURN, inId: null, state: "out" },
    { key: "k3", text: "and text him", turn: null, inId: null, state: "line" },
    { key: "k4", text: "Show my open proposals", turn: null, inId: null, state: "failed", error: null },
  ];
  const live = boardFrom({ feed: feedOf([...messages, msg("e", "IN", "How much did we make this month?", 0.1)], [visit, send]), lives, alias: new Map([["e", "k1"]]), now: NOW });
  const k = (uid: string) => live.tasks.find((t) => t.uid === uid);
  check("several requests are out at once, each a working card that shows its own look-ups and words", k("k1")?.state === "working" && k("k1")?.id === "e" && k("k1")?.line === "You collected $12,480 this month." && k("k1")?.steps[0]?.label === "Money" && k("k2")?.state === "working" && k("k2")?.id === "k2");
  check("…a request the conversation already has is one card, not two", live.tasks.filter((t) => t.asked === "How much did we make this month?").length === 1);
  check("…one that leans on another is Next, one that didn't go says so and offers to try again", k("k3")?.state === "next" && k("k4")?.state === "failed" && k("k4")?.next[0]?.label === "Try again" && k("k4")?.next[0]?.say === "Show my open proposals" && Boolean(k("k4")?.text));
  check("…and they are counted: running, needs you, complete, didn't go", live.counts.working === 3 && live.counts.needs === 2 && live.counts.done === 2 && live.counts.failed === 1, live.counts);
  check("a card keeps its name on the page when the conversation takes it over (it does not jump)", boardFrom({ feed: feedOf([...messages, msg("e", "IN", "How much did we make this month?", 0.1), msg("e1", "OUT", "You collected $12,480 this month.", 0, { re: "e" })], [visit, send]), lives: [], alias: new Map([["e", "k1"]]), now: NOW }).tasks.find((t) => t.id === "e")?.uid === "k1");

  // A message with no answer, asked elsewhere (another device, a page since reloaded).
  const lone = (min: number) => boardFrom({ feed: feedOf([msg("x", "IN", "Check overdue invoices", min)]), lives: [], now: NOW }).tasks[0];
  check("a request with no answer yet is taken to be still out for a while, then it didn't go", lone(0.5).state === "working" && lone(OUT_FOR_MS / 60_000 + 0.1).state === "failed" && lone(OUT_FOR_MS / 60_000 + 0.1).text === "No answer came back. Ask again.");
  check("the desk's conversation is drawn as before: one request out, the rest in line", boardFrom({ feed: feedOf([]), pending: "how much did we make", turn, queue: [{ id: "q:2", text: "who owes us" }], now: NOW }).tasks.map((t) => t.state).join() === "next,working");
}

// ── which screen ──
{
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
  const android = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
  const tablet = "Mozilla/5.0 (Linux; Android 15; SM-X910) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
  check("a phone says it is one — by its hint or its name", isPhone(iphone) && isPhone(android) && isPhone(mac, "?1") && !isPhone(mac) && !isPhone(mac, "?0") && !isPhone(tablet) && !isPhone(null));
  check("the board on a phone, the conversation on a desk", operatorLook({ userAgent: iphone }).look === "board" && operatorLook({ userAgent: mac }).look === "talk" && operatorLook({ userAgent: mac }).named === false);
  check("…either one by name, on any machine", operatorLook({ userAgent: mac, look: "board" }).look === "board" && operatorLook({ userAgent: iphone, look: "talk" }).look === "talk" && operatorLook({ userAgent: iphone, look: ["talk", "board"] }).named === true && operatorLook({ userAgent: mac, look: "neon" }).look === "talk");
  check("a desk window as narrow as a phone gets the board too", BOARD_MAX_WIDTH === 640 && /max-width: \$\{BOARD_MAX_WIDTH\}px/.test(src("src/components/v3/operator-app/operator-desk.tsx")));
}

// ── the glue, read from the source ──
{
  const engine = src("src/lib/assistant/engine.ts");
  const actions = src("src/actions/assistant.ts");
  const tap = src("src/lib/assistant/tap.ts");
  const turnRoute = src("src/app/api/assistant/turn/route.ts");
  const runRoute = src("src/app/api/assistant/run/route.ts");
  const workset = src("src/lib/assistant/workset.ts");
  const page = src("src/app/(mobile)/operator/page.tsx");
  const board = src("src/components/v3/operator-app/operator-board.tsx");
  const many = src("src/components/v3/operator-app/use-operator-many.ts");
  const voice = src("src/components/v3/operator-app/use-board-voice.ts");
  const deskHook = src("src/components/v3/operator-app/use-operator-board.ts");
  const css = src("src/components/v3/operator-app/operator-board.css");

  // Side by side is the board's only — by the one access rule, asked on the server.
  check("side by side is honoured only for a person whose Operator is the board, in the app", /input\.many && actor\.channel === "app" \? operatorAppFor\(actor\.userId\) : false/.test(engine) && /const many = board === true;/.test(engine));
  check("…a tap's yes and a build started from the page ask the same rule", /approve\(actor, actionId, new Date\(\), pin \?\? null, \{ many \}\)/.test(tap) && /input\.many \? import\("@\/lib\/assistant\/open"\)\.then\(\(m\) => m\.operatorAppFor\(actor\.userId\)\) : false/.test(tap) && /answerTap\(actor, parsed\.data\)/.test(actions) && /many: many && \(await operatorAppFor\(actor\.userId\)\)/.test(runRoute) && /many/.test(turnRoute));
  check("everyone else keeps one read-back at a time: a new one expires the rest", /if \(!many\) \{\s+await db\.assistantAction\.updateMany\(\{ where: \{ \.\.\.mine, id: \{ notIn: ids \} \}, data: \{ status: "EXPIRED" \} \}\);\s+return;/.test(engine) && /if \(!many\) await clearChain\(actor\);/.test(engine));
  check("a reply is kept with the message it answers, and the page is told which message is its request's", /re: inboundId/.test(engine) && /\{ t: "kept", id: inbound\.id \}/.test(engine) && /case "kept":/.test(src("src/lib/assistant/stream.ts")));
  check("a request asked beside others is not told of the ones still out", /historyFor\(history\.reverse\(\), \{ dropOpen: many, nowMs: [^}]+, keep: HISTORY \}\)/.test(engine));
  // (2026-12-08, lib/assistant/direct: it answers the one asked last when that is clear — qa/tests/logic/assistant-direct.check.ts)
  check("a bare yes with several waiting is asked which unless one was clearly asked last — never guessed", /whichOneWords\(/.test(engine) && /lastAsked\(open, together\)/.test(engine) && /about/.test(engine.slice(engine.indexOf("let awaiting ="), engine.indexOf("let awaiting =") + 200)));
  check("chains of read-backs are kept apart, one for each request", /setChain\(actor, ids, many\)/.test(engine) && /key: \{ startsWith: `\$\{base\}:` \}/.test(workset) && /clearChain\(actor, actionId\)/.test(engine));

  // The page of the board.
  check("the page asks every request beside the others and never re-asks one it is unsure of", /many: true/.test(many) && /MANY_AT_ONCE/.test(many) && /standsAlone/.test(many) && /unsure/.test(many));
  check("…and takes the newer of two conversations, whichever lands last", /fresherFeed/.test(src("src/components/v3/assistant/use-assistant.ts")) || /fresherFeed/.test(many));
  // (the ears begin in `begin`, and once more where a touch that began as a hold lifts as a tap — nowhere else)
  // (2026-12-07, the owner: "would talk to me while it's doing something, asking for anything else" — since then it
  // also opens in ONE more place: when the Operator has just asked them something, as lib/assistant/board afterSaid
  // rules; assistant-board.check holds those rules.)
  check("the microphone is given to a tap or a hold — and by itself only where the Operator has just asked them something", (voice.match(/speech\.start\(/g) ?? []).length === 2 && /const begin = \(mode: "tap" \| "hold", opts\?: \{ idleMs\?: number \}\) => \{/.test(voice) && /else if \(d\.began\) speech\.start\(tapWay\(\)\);/.test(voice) && !/useOperatorCall\(|streamEarsUrl/.test(noComments(voice)) && (noComments(voice).match(/beginRef\.current\(/g) ?? []).length === 1 && /\} else if \(what === "listen"\) \{\s+follow\.current = true;\s+setFollowUp\(true\);\s+beginRef\.current\("tap", \{ idleMs: FOLLOW_IDLE_MS \}\);/.test(voice) && /onPointerDown=\{onMicDown\}/.test(board));
  check("the screen is still a platform admin's, and a phone gets the board", /if \(!\(await operatorAppFor\(userId\)\)\) redirect\("\/mobile-assistant-v1"\);/.test(page) && /look === "board" \? <OperatorBoard build=\{serverBuild\(\)\} \/> : <OperatorDesk named=\{named\} \/>/.test(page) && /themeColor: look === "board"/.test(page));
  check("the desk's conversation still answers one request at a time", /while \(alive\.current && line\.current\.length\)/.test(deskHook) && !/many: true/.test(deskHook));
  check("the board never pretends to pause a request", !/pause/i.test(noComments(board)) && !/pause/i.test(noComments(many)) && !/pause/i.test(noComments(voice)));
  check("a change shows what will happen and waits for a yes: Confirm, Change, Later, and the PIN when it is money", /data-opb-do/.test(board) && /data-opb-change/.test(board) && /data-opb-later/.test(board) && /data-opb-cancel-it/.test(board) && /disabled=\{busy \|\| \(needPin && pin\.length !== 4\)\}/.test(board));
  check("a percentage is shown only for work that counts its steps", /pct === null \? " free" : ""/.test(board) && /\.opb-bar\.free i/.test(css));
  check("a record opens on its real page, in a new tab", /href=\{first\.href\} target="_blank" rel="noopener noreferrer"/.test(board) && /href=\{o\.href\} target="_blank" rel="noopener noreferrer"/.test(board));

  // The look.
  const afterTokens = css.slice(css.indexOf("position: fixed;"));
  check("the look is changed in one place: no colour is named outside the board's own tokens", css.indexOf("position: fixed;") > 0 && !/#[0-9a-fA-F]{3,8}\b/.test(afterTokens) && !/rgba?\(/.test(afterTokens), (afterTokens.match(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g) ?? []).slice(0, 5));
  // (each selector of a rule, split at the commas that are not inside brackets; a keyframe's own steps are not selectors)
  const selectors = [...noComments(css).matchAll(/(^|[{}])\s*([^{}@]+)\{/g)].map((m) => m[2].trim()).filter((sel) => sel && !/^(from|to|[\d.,%\s]+)$/.test(sel)).flatMap((sel) => sel.replace(/\([^()]*\)/g, (inner) => inner.replace(/,/g, ";")).split(",").map((one) => one.trim()));
  check("every rule is the board's own (nothing leaks to another page)", selectors.length > 150 && selectors.every((one) => one.startsWith(".jf-opb")), selectors.filter((one) => !one.startsWith(".jf-opb")).slice(0, 5));
  check("what moves is a transform or an opacity, and motion stops for whoever asks for less of it", /@media \(prefers-reduced-motion: reduce\)/.test(css) && !/@keyframes[^}]*\{[^}]*\b(width|height|top|left|margin|padding)\s*:/.test(css));
  check("glass that blurs what is behind it is kept off the cards, which scroll", !/\.opb-card[^{]*\{[^}]*backdrop-filter/.test(css) && !/\.opb-row[^{]*\{[^}]*backdrop-filter/.test(css));
  const used = [...new Set([...board.matchAll(/className=(?:"([^"]+)"|\{`([^`]+)`\})/g)].flatMap((m) => (m[1] ?? m[2] ?? "").replace(/\$\{[^}]*\}/g, " ").split(/\s+/)).filter((c) => c.startsWith("opb-")))];
  check("every class the screen names has its rule", used.length > 60 && used.every((c) => css.includes(`.${c}`) || c === "opb-day-g"), used.filter((c) => !css.includes(`.${c}`)));
}

// ── FAST (2026-12-07, the owner after his first five spoken requests on the board: "it is very slow not instant") ──
// What he said, and what each cost: "Hey, what's up?" 2.1 s (two rounds of the model), "Can you do a proposal?" 2.9 s
// and "Let's do smart proposal." 3.1 s (a round to fetch the estimators, a round to ask what job), "Are you here?"
// 2.0 s, "I need to do..." sent before he had finished. None of them needed the model.
{
  const tz = "America/Los_Angeles";
  const hello = ["Are you here?", "Hey", "Hello.", "hi there", "Can you hear me?", "you there", "Testing, one two three", "Good morning", "Operator?"];
  const job = ["Can you do a proposal?", "Let's do smart proposal.", "I need an estimate", "Make me a quote", "Could you create a new proposal for me?", "New proposal", "let's build an estimate", "Proposal"];
  const neither = [
    "Can you do a proposal for a 12 by 16 deck?",
    "Send the Smith proposal",
    "Are you here tomorrow?",
    "Hello and text Mike we start at seven",
    "Hey, what's up?",
    "I need a proposal for the Johnson roof",
    "Can you hear the crew on site?",
    "Find the Smith proposal",
    "Make it wider",
    "yes",
  ];
  check("a hello, or 'are you here?', is only said back to", hello.every((t) => instantSay(t)?.lane === "hello"), hello.filter((t) => instantSay(t)?.lane !== "hello"));
  check("a proposal or an estimate asked for with no job in it is asked what job", job.every((t) => instantSay(t)?.lane === "job"), job.filter((t) => instantSay(t)?.lane !== "job"));
  check("…and anything that says more than that is a request, read as before", neither.every((t) => instantSay(t) === null), neither.filter((t) => instantSay(t) !== null));
  check("the question it asked last is found, and only when it ended on one", lastQuestion("Yes, I'm here. What kind of job should I price, and what size?") === "What kind of job should I price, and what size?" && lastQuestion("What's the job?") === "What's the job?" && lastQuestion("Done. The proposal went to Smith.") === null && lastQuestion('Send "Smith roof" to Smith? Tap Do it to go ahead, or Cancel.') === null && lastQuestion(null) === null);
  check("a hello in the middle of something gets the open question again", instantSayReply({ lane: "hello" }, "spoken", "What's the job, and about how big?") === "I'm here. What's the job, and about how big?" && instantSayReply({ lane: "hello" }, "spoken") === "I'm here. What do you need?");
  const jobSaid = instantSayReply({ lane: "job" }, "spoken");
  check("what is read aloud stays short, and every way of saying it ends on its question", jobSaid.split(/\s+/).length <= 30 && (["spoken", "text", "sms"] as const).every((st) => /^What's the job, and about how big: .+\?$/.test(lastQuestion(instantSayReply({ lane: "job" }, st)) ?? "")));
  const up = earlyAsk("Hey, what's up?", NOW, tz);
  check("'what's up' is the Today list, answered outright", up?.tool === "today" && up.instant === "today" && earlyAsk("What's new?", NOW, tz)?.instant === "today" && earlyAsk("Catch me up", NOW, tz)?.instant === "today");
  check("…and the calendar's own question keeps its answer", earlyAsk("What's happening today?", NOW, tz)?.tool === "schedule" && earlyAsk("What's on tomorrow?", NOW, tz)?.tool === "schedule");
  check("the short way knows it too (the model with the list in hand, when the lane is not run)", lookAhead("Hey, what's up?", "2026-12-07")?.tool === "today" && lookAhead("what did I miss", "2026-12-07")?.tool === "today");
  const heavy = (t: string, thread: string | null = null) => fitGroups(t, { thread }).includes("estimates");
  check("a proposal somebody wants MADE shows the estimators at once; one to send or find does not", heavy("Can you do a proposal?") && heavy("Let's do smart proposal.") && heavy("I need a new proposal for Dana") && !heavy("Send the Smith proposal") && !heavy("Find the Lee proposal") && !heavy("Which proposals aren't signed yet?"));
  check("the answer to its question belongs to the question's group", !heavy("the one on Oak, for Dana") && heavy("the one on Oak, for Dana", `${instantSayReply({ lane: "job" }, "spoken")} Can you do a proposal?`));

  const engine = src("src/lib/assistant/engine.ts");
  const ears = src("src/components/v3/deck-voice/use-deck-speech.ts");
  const voice = src("src/components/v3/operator-app/use-board-voice.ts");
  const many = src("src/components/v3/operator-app/use-operator-many.ts");
  const hear = src("src/app/api/assistant/transcribe/route.ts");
  check("said back only where the instant lane runs — and never beside a look-up of it", /const talk = hit \|\| picked \|\| engine !== "new" \|\| route !== "short" \|\| \(awaiting && !many\) \? null : instantSay\(ask\);/.test(engine) && /const saying = talk && \(!heard \|\| instantSay\(heard\)\?\.lane === talk\.lane\) \? talk : null;/.test(engine));
  check("…after the plan's limit and the AI's own switch, like any request", engine.indexOf("if (saying) {") > engine.indexOf("if (!limit.allowed) {") && engine.indexOf("if (saying) {") > engine.indexOf("if (!isOpenAIEnabled()) return say("));
  check("a hello is nobody's request: it is not counted toward the plan", /const counted = \(quick\?\.kind !== "digit" \|\| picked\) && saying\?\.lane !== "hello";/.test(engine));
  check("the tools are fitted with the question it asked last", /const thread = askedLast && lastOut \?/.test(engine) && /fresh\.includes\("proposal"\), thread \}\)\);/.test(engine));
  check("a tap listens for one request, the fast way: a piece is written down while the pause runs", /const SNAP_LIVE_QUIET_MS = 600;/.test(ears) && /const SNAP_SEND_QUIET_MS = 1000;/.test(ears) && /snap: true,/.test(voice) && /const tapWay = \(\) => \(speech\.mode === "record" \? "live" : "once"\);/.test(voice));
  check("…a sentence that stops mid-way is waited for, and the ears go off with the request", /if \(unfinished\) left = \(quick \? QUICK_UNFINISHED_WAIT_MS : UNFINISHED_WAIT_MS\) - sinceWords;/.test(ears) && /if \(snap\) endSnapRef\.current\(\);\s+h\.current\.onFinal\(\[said\]\);/.test(ears));
  check("…a second tap sends what was heard at once, and silence leaves no microphone on", /if \(mode === "record" && w === "live" && h\.current\.snap\) \{/.test(ears) && /if \(!inFlight\.current\) finishSnap\(\);/.test(ears) && /snapEmpty\.current >= 2/.test(ears) && /how === "live" && h\.current\.snap && !livePending\.current && !inFlight\.current/.test(ears));
  check("nobody else's listening changed: every snap rule asks for the board's own switch", (noComments(ears).match(/SNAP_[A-Z_]+_MS/g) ?? []).length === 6 && !/snap: true/.test(src("src/components/v3/assistant/operator-sheet.tsx")) && !/snap: true/.test(src("src/components/v3/assistant/conversation.tsx")) && !/snap: true/.test(src("src/components/v3/operator-app/use-operator-voice.ts")));
  check("the microphone starts coming on with the touch, not when the finger lifts", /if \(!hushed\) \{\s+begin\("hold"\);\s+d\.began = true;\s+\}/.test(voice) && /if \(d\.held \|\| d\.began\) cancel\(\);/.test(voice));
  check("…and one already on when the finger lifts goes on listening: it is not closed and opened again", /if \(w === "live" && h\.current\.snap && media\.current\?\.how === "hold"\) \{\s+media\.current\.how = "live";\s+return;\s+\}/.test(ears) && ears.indexOf('media.current.how = "live";') < ears.indexOf("// A take still open (another way of listening) is thrown away; this one opens its own."));
  check("the page tells the server its own times for every request — numbers only", /body: JSON\.stringify\(\{ trace: traceId, client: \{ \.\.\.t, answeredMs \} \}\)/.test(many) && /times: \(\) => \(\{ sentMs:/.test(voice) && !/text|body|said/.test((many.match(/client: \{[^}]*\}/) ?? [""])[0]));
  check("the write-down route reads its settings beside the upload, not after it", hear.indexOf("const earsWay = readWay().catch(() => null);") > 0 && hear.indexOf("const earsWay = readWay()") < hear.indexOf("form = await req.formData();") && /const \{ engine, keywords \} = \(await earsWay\) \?\? \(await readWay\(\)\);/.test(hear));
}

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
