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
  check("…a tap's yes and a build started from the page ask the same rule", /approve\(actor, actionId, new Date\(\), pin \?\? null, \{ many \}\)/.test(actions) && /parsed\.data\.many \? import\("@\/lib\/assistant\/open"\)\.then\(\(m\) => m\.operatorAppFor\(actor\.userId\)\) : false/.test(actions) && /many: many && \(await operatorAppFor\(actor\.userId\)\)/.test(runRoute) && /many/.test(turnRoute));
  check("everyone else keeps one read-back at a time: a new one expires the rest", /if \(!many\) \{\s+await db\.assistantAction\.updateMany\(\{ where: \{ \.\.\.mine, id: \{ notIn: ids \} \}, data: \{ status: "EXPIRED" \} \}\);\s+return;/.test(engine) && /if \(!many\) await clearChain\(actor\);/.test(engine));
  check("a reply is kept with the message it answers, and the page is told which message is its request's", /re: inboundId/.test(engine) && /\{ t: "kept", id: inbound\.id \}/.test(engine) && /case "kept":/.test(src("src/lib/assistant/stream.ts")));
  check("a request asked beside others is not told of the ones still out", /historyFor\(history\.reverse\(\), \{ dropOpen: many, nowMs: [^}]+, keep: HISTORY \}\)/.test(engine));
  check("a bare yes with several waiting is asked which, never guessed", /whichOneWords\(/.test(engine) && /about/.test(engine.slice(engine.indexOf("const awaiting ="), engine.indexOf("const awaiting =") + 200)));
  check("chains of read-backs are kept apart, one for each request", /setChain\(actor, ids, many\)/.test(engine) && /key: \{ startsWith: `\$\{base\}:` \}/.test(workset) && /clearChain\(actor, actionId\)/.test(engine));

  // The page of the board.
  check("the page asks every request beside the others and never re-asks one it is unsure of", /many: true/.test(many) && /MANY_AT_ONCE/.test(many) && /standsAlone/.test(many) && /unsure/.test(many));
  check("…and takes the newer of two conversations, whichever lands last", /fresherFeed/.test(src("src/components/v3/assistant/use-assistant.ts")) || /fresherFeed/.test(many));
  check("the microphone is given only to a tap or a hold, never by itself", (voice.match(/speech\.start\(/g) ?? []).length === 1 && /const begin = \(mode: "once" \| "hold"\) => \{/.test(voice) && !/"live"|useOperatorCall\(/.test(noComments(voice)) && !/useEffect\(\(\) => \{[^}]*begin\(/.test(voice) && /onPointerDown=\{onMicDown\}/.test(board));
  check("the screen is still a platform admin's, and a phone gets the board", /if \(!\(await operatorAppFor\(userId\)\)\) redirect\("\/mobile-assistant-v1"\);/.test(page) && /look === "board" \? <OperatorBoard \/> : <OperatorDesk named=\{named\} \/>/.test(page) && /themeColor: look === "board"/.test(page));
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

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
