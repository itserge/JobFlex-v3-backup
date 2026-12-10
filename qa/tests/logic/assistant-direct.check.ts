// Said = done, and which question a yes answers (lib/assistant/direct — owner, 2026-12-08: "when I tell him to send
// proposal. It asking me say yes or no. I'm saying yes, and it's not sending it, and then I'm just manually
// confirming, and it's still not sending. So keep it simple. If I said send it, just show it you send it and just
// confirm it's been sent."). The pure part: which sentences order a send outright, which read-back a bare yes or no
// answers when several wait — and the glue read from the source: the engine does a send without a yes only in the
// app, only for the one change of a request, never one that takes a PIN; and everything the board asks of the server
// goes to an address, not a server action (a page from an older version of the app loses those).
//
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/assistant-direct.check.ts
import "../_lib/_server-only";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DIRECT_TOOLS, LAST_ASKED_GAP_MS, lastAsked, saidOutright } from "../../../src/lib/assistant/direct";
import { PIN_TOOLS, SEND_TOOLS, quickReply } from "../../../src/lib/assistant/shared";
import { CATALOG } from "../../../src/lib/assistant/catalog.generated";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail !== "" ? ` — ${JSON.stringify(detail)}` : ""}`);
};
const root = join(__dirname, "../../../");
const src = (rel: string) => readFileSync(join(root, rel), "utf8");
const noComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

// ── a send said outright ──
{
  const orders = [
    "Send the Smith proposal",
    "send it",
    "Send it to sarah@example.com",
    "send the proposal to John",
    "Please send the roof proposal to Dana Smith",
    "Can you send the Lee fence proposal?",
    "could you send it to her",
    "Email the proposal to the Johnsons",
    "resend the Miller proposal",
    "OK send the HVAC one to him now",
    "Go ahead and send the proposal",
    "Отправь предложение Смиту",
    "отправить его клиенту",
    "Envía la propuesta a Smith",
    "mándale la propuesta",
    "Надішли пропозицію клієнту",
  ];
  const wrong = orders.filter((t) => !saidOutright("send_proposal", t));
  check("an order to send is one, however it is put — and in the board's other languages", wrong.length === 0, wrong);

  const notOrders = [
    "Did you send the Smith proposal?",
    "did we send it",
    "Was the proposal sent?",
    "Has it been sent to her?",
    "Should I send the proposal?",
    "Don't send it yet",
    "do not send the Smith proposal",
    "Send it after the visit",
    "send the proposal once she confirms the colour",
    "send it when the client calls back",
    "Send it if it's under ten thousand",
    "Before you send it, change the price",
    "hold off on sending, wait",
    "What's in the Smith proposal?",
    "Is the proposal sent?",
    "Не отправляй пока",
    "no lo envíes todavía",
    "",
  ];
  const obeyed = notOrders.filter((t) => saidOutright("send_proposal", t));
  check("a question about a send, a don't, an after, an if — none of them is an order to send now", obeyed.length === 0, obeyed);
  check("an order is short: a page of text with “send” somewhere in it is not one", !saidOutright("send_proposal", `send ${"the proposal and also ".repeat(30)}`));
  check("only a tool on the list: nothing else is done without a yes, whatever was said", !saidOutright("schedule_job", "send the crew Thursday") && !saidOutright("text_crew", "send Mike a text") && !saidOutright("create_invoice", "send her an invoice") && !saidOutright("no_such_tool", "send it"));
  check("the list is sends of a proposal, today", JSON.stringify(DIRECT_TOOLS) === JSON.stringify(["send_proposal"]), DIRECT_TOOLS);
  check("…every tool on it exists, reaches a client (a message), and none takes a PIN: money always asks", DIRECT_TOOLS.every((n) => n in CATALOG && CATALOG[n as keyof typeof CATALOG].effect === "message" && !PIN_TOOLS.includes(n)), DIRECT_TOOLS);
}

// ── the question asked last ──
{
  const T = new Date("2026-12-09T01:22:04.000Z").getTime();
  const a = (id: string, secAgo: number) => ({ id, createdAt: new Date(T - secAgo * 1000).toISOString() });
  check("nothing waits: nothing is answered", lastAsked([], []) === null);
  check("one waits: a yes is its answer", lastAsked([a("x", 5)], ["x"])?.id === "x");
  // The owner's evening, with its own times: an estimate's "send it?" from 92 s before, his own send read back 23 s before.
  check("an older read-back beside the one just asked: the yes answers the one asked last", lastAsked([a("mine", 23), a("offer", 92)], ["mine"])?.id === "mine");
  check("two read back in the same breath (side by side on the board): that is a question, never a guess", lastAsked([a("b", 20), a("a", 24)], ["b"]) === null);
  check(`…the line is ${LAST_ASKED_GAP_MS / 1000} seconds: under it a question, at it an answer`, lastAsked([a("b", 20), a("a", 20 + LAST_ASKED_GAP_MS / 1000 - 1)], ["b"]) === null && lastAsked([a("b", 20), a("a", 20 + LAST_ASKED_GAP_MS / 1000)], ["b"])?.id === "b");
  check("changes read back as one (a chain) are one thing: with nothing else waiting, one yes", lastAsked([a("s2", 20), a("s1", 21)], ["s1", "s2"])?.id === "s2");
  check("…and a chain is asked when its FIRST part was read back: something else read back just before it makes it a question", lastAsked([a("s2", 20), a("s1", 28), a("other", 33)], ["s1", "s2"]) === null && lastAsked([a("s2", 20), a("s1", 28), a("other", 60)], ["s1", "s2"])?.id === "s2");
  check("three waiting, the newest clearly last: it is the one", lastAsked([a("c", 15), a("b", 80), a("a", 200)], ["c"])?.id === "c");
  check("dates or strings, the same answer", lastAsked([{ id: "n", createdAt: new Date(T - 5000) }, { id: "o", createdAt: new Date(T - 90_000).toISOString() }], ["n"])?.id === "n");
}

// ── a yes said aloud is rarely one word ──
{
  const kind = (t: string) => quickReply(t)?.kind ?? null;
  const yes = ["yes", "Yes.", "Yes, send it.", "Yeah, go ahead", "OK do it", "okay, send it please", "Yes yes", "Sure, go ahead and send it", "yep send", "Yes, that's right", "sounds good", "да", "Да, давай", "all right, do it", "Go ahead.", "send it", "Send it now", "yes please", "ok thanks"];
  check("a yes of several words is a yes — it is not sent to the model to be asked for again", yes.filter((t) => kind(t) !== "yes").length === 0, yes.filter((t) => kind(t) !== "yes"));
  const no = ["no", "No.", "No, cancel it", "nope don't", "No no", "cancel that", "never mind", "no thanks", "don't send it", "нет", "Нет, не надо"];
  check("…and a no of several words is a no", no.filter((t) => kind(t) !== "no").length === 0, no.filter((t) => kind(t) !== "no"));
  const requests = ["yes but make it Friday", "ok send it to dana@example.test", "no, make it Friday", "send it to Dana", "yes?", "send the Smith proposal", "right after lunch", "go to the Smith job", "ok what's on today", "sure thing boss send everything to everyone", "the second one", "perfect weather today", "confirm the appointment"];
  check("a sentence with anything else in it is still a request, and the model's", requests.filter((t) => kind(t) === "yes" || kind(t) === "no").length === 0, requests.filter((t) => kind(t) === "yes" || kind(t) === "no"));
  const said = (t: string) => (quickReply(t) as { said?: true } | null)?.said === true;
  check("a yes of several words is marked as said — the one-word answers are as they always were", said("Yes, send it.") && said("Yeah, go ahead") && said("sounds good") && said("No, cancel it") && !said("yes") && !said("send it") && !said("ok thanks") && !said("no") && !said("never mind"));
  check("…and with nothing waiting it is conversation, not a yes to nothing: the engine hands it to the model", /if \(\(quick\?\.kind === "yes" \|\| quick\?\.kind === "no"\) && quick\.said && !awaiting\) quick = null;/.test(noComments(src("src/lib/assistant/engine.ts"))));
  check("the keywords keep their own meaning: UNDO, STOP, a PIN with the yes, a choice by number", kind("hold on") === "undo" && kind("don't send") === "undo" && kind("stop") === "stop" && quickReply("yes 1234")?.kind === "yes" && (quickReply("yes 1234") as { pin?: string }).pin === "1234" && kind("the second one") === "digit");
}

// ── the glue, read from the source ──
{
  const engine = noComments(src("src/lib/assistant/engine.ts"));
  const lane = /if \(actor\.channel === "app" && !picked && !input\.about && !chain\.length && calls\.length === 1 && !needsPin\(result\.proposed\.tool\) && saidOutright\(result\.proposed\.tool, ask\)\) \{([\s\S]*?)\n        \}/.exec(engine);
  check("the engine does a send without a yes only in the app, for the one change of the request, never one that takes a PIN or changes a read-back already waiting, and only when the words order it", Boolean(lane));
  const body = lane?.[1] ?? "";
  check("…the plan passed first (it is the tool's own read-back that is approved), then it is run and its own words are the answer", /status: "AWAITING" \}, data: \{ status: "QUEUED", approvedAt: now/.test(body) && /runAction\(sent\.id/.test(body) && /return say\(ran\.say, ran\.proposed, sent\.id\)/.test(body), body.slice(0, 200));
  check("…an older read-back of the very same send leaves the board; nothing else that waits is touched", /replaceOpen\(actor, \[sent\], true\);/.test(body));
  check("a bare yes or no with several waiting answers the one asked last, or is asked which — UNDO and STOP are always asked", /const last = !input\.about && \(quick\.kind === "yes" \|\| quick\.kind === "no"\) \? lastAsked\(open, together\) : null;\s*if \(!last\) return say\(whichOneWords\(/.test(engine) && /awaiting = last;/.test(engine));
  check("“send it” is still a yes to what waits (and a request when nothing does)", quickReply("send it")?.kind === "yes" && /quick\?\.kind === "yes" && !awaiting && !\/\\bsend\\b\/i\.test\(text\)/.test(engine));

  // Everything the board asks of the server goes to an address.
  const boardFiles = ["src/components/v3/operator-app/operator-board.tsx", "src/components/v3/operator-app/use-operator-many.ts", "src/components/v3/operator-app/use-board-voice.ts", "src/components/v3/operator-app/build-show.tsx"];
  const withActions = boardFiles.filter((f) => /from "@\/actions\//.test(noComments(src(f))));
  check("the board calls no server action: a page from an older version of the app would lose it", withActions.length === 0, withActions);
  const hook = noComments(src("src/components/v3/assistant/use-assistant.ts"));
  check("…and the conversation it stands on reads the feed, the week's changes and a tap's answer by address too", !/loadAssistantFeed|loadAssistantTasks|answerAssistant/.test(hook) && /answerTap, feedNow as feedByAddress, tasksNow/.test(hook));
  const wire = noComments(src("src/components/v3/assistant/wire.ts"));
  check("the addresses: /api/assistant/answer and /api/assistant/feed", /"\/api\/assistant\/feed"/.test(wire) && /"\/api\/assistant\/answer"/.test(wire) && existsSync(join(root, "src/app/api/assistant/answer/route.ts")) && existsSync(join(root, "src/app/api/assistant/feed/route.ts")));
  const answer = noComments(src("src/app/api/assistant/answer/route.ts"));
  check("a tap's route refuses another site, resolves the person from the session itself, and is timed like every request", /if \(!sameSite\(req\)\)/.test(answer) && /actorForSession\(\)/.test(answer) && /withTrace\("answer"/.test(answer) && /answerTap\(actor, parsed\.data\)/.test(answer));
  const feed = noComments(src("src/app/api/assistant/feed/route.ts"));
  check("the feed's route reads only the signed-in person's own conversation, and keeping a voice asks for the Operator", /const actor = await actorForSession\(\);/.test(feed) && /readFeed\(actor\)/.test(feed) && /requireOperator\(actor\)/.test(feed) && /if \(!sameSite\(req\)\)/.test(feed));
  const tap = noComments(src("src/lib/assistant/tap.ts"));
  check("the panel's action and the board's route share one body: the yes is approved for the person who tapped, with the PIN when money asks", /approve\(actor, actionId, new Date\(\), pin \?\? null, \{ many \}\)/.test(tap) && /answerTap\(actor, parsed\.data\)/.test(noComments(src("src/actions/assistant.ts"))));
  const many = noComments(src("src/components/v3/operator-app/use-operator-many.ts"));
  check("a tap that did not get through is never sent again on a guess: the conversation is read, and the sheet is told why", /const after = await feedNow\(\)\.catch\(\(\) => null\);[\s\S]{0,300}if \(!still\) return null;\s*setError\(FAILED\);\s*return FAILED;/.test(many) && /return r\.ok \? r\.reply : r\.error;/.test(many));
  const board = noComments(src("src/components/v3/operator-app/operator-board.tsx"));
  check("a newer version live: the board opens itself again only at rest, and once for a version", /const atRest = !sheet && voice\.phase === "off" && !running && !answering\.size;/.test(board) && /if \(!many\.stale \|\| !atRest\) return;/.test(board) && /sessionStorage\.getItem\(UPDATED_KEY\) === to\) return;/.test(board) && /window\.location\.reload\(\)/.test(board));
  check("…no pause button came with any of it", !/data-opb-pause|>\s*Pause\s*</.test(board));
  // "Just confirm it's been sent."
  check("a finished card that sent something says Sent — on the card and on its sheet, and only when the change's own words say it was sent (a text with no number to go from is never Sent) — and everything else still says Completed (part 2: a reminder or a call or message set for later says Set)", SEND_TOOLS.includes("send_proposal") && SEND_TOOLS.includes("text_crew") && !SEND_TOOLS.includes("add_client") && !SEND_TOOLS.includes("build_deck") && /const doneWord = \(t: BoardTask\) => \(t\.chip === CALLING_CHIP \? "Calling" : t\.chip === "Set" \? "Set" : t\.action && t\.action\.status === "DONE" && SEND_TOOLS\.includes\(t\.action\.tool\) && \/\^sent\\b\/i\.test\(\(t\.text \?\? ""\)\.trim\(\)\) \? "Sent" : "Completed"\);/.test(board) && (board.match(/tone === "done" \? doneWord\(t\)/g) ?? []).length === 2);
  check("…and a sent proposal's words begin with who it went to", /say: r\.to \? `Sent to \$\{r\.client \? `\$\{r\.client\}: "\$\{title\}"\. It went to \$\{r\.to\}\.`/.test(noComments(src("src/lib/assistant/tools.ts"))));
}

console.log(bad ? `\n${bad} failed` : "\nall ok");
process.exit(bad ? 1 : 0);
