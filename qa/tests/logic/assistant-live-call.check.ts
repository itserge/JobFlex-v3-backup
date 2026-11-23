// The Operator on a live voice line (owner, 2026-11-22, after the AI desk's first real calls: "can you make ai
// operator speak like that as well?") — the pure part: what the voice is told, the session a one-conversation key is
// made for, how the line listens (and when that changes), the written second opinion on numbers, the words of the
// turn that says JobFlex's answer, what the page does with the line's events, and who gets the line at all.
//   NODE_PATH=.cache/shim/node_modules npx tsx --tsconfig tsconfig.json qa/tests/logic/assistant-live-call.check.ts
import fs from "node:fs";
import path from "node:path";
import { figures, roundHundredStreet } from "../../../src/lib/assistant/figures";
import {
  asksDetail,
  firstNameOf,
  heardAs,
  heardForRequest,
  LIVE_HANG_UP,
  LIVE_TOOL,
  LIVE_TOOLS,
  liveCallsUrl,
  liveGreet,
  liveHello,
  liveInstructions,
  liveListen,
  liveNews,
  liveNote,
  liveSay,
  liveSession,
  liveToolOutput,
  liveToolResult,
  liveTurn,
  modeAfter,
  needsNote,
  readLiveEvent,
} from "../../../src/lib/assistant/liveCall";
import { parsePrefs } from "../../../src/lib/assistant/prefs";
import { liveVoiceFor } from "../../../src/lib/assistant/words";

let fails = 0;
let n = 0;
function check(what: string, cond: unknown, extra: unknown = "") {
  n++;
  if (!cond) {
    fails++;
    console.error(`  ✗ ${what}${extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
  }
}
const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

async function main() {
  // ── who gets the line ──────────────────────────────────────────────────────────────────────────────────────
  {
    check("the live voice is for whoever is on the new engine, unless they switched it off", liveVoiceFor("new", null) && liveVoiceFor("new", "live") && !liveVoiceFor("new", "classic") && !liveVoiceFor("classic", null) && !liveVoiceFor("classic", "live"));
    check("the switch is kept with the person's settings; anything odd reads as unset", parsePrefs(JSON.stringify({ voice: "classic" })).voice === "classic" && parsePrefs(JSON.stringify({ voice: "live" })).voice === "live" && parsePrefs(JSON.stringify({ voice: "loud" })).voice === null && parsePrefs(null).voice === null);
    const actions = read("src/actions/assistant.ts");
    check("…and neither settings form loses it", /voice: input\.voice \?\? before\.voice/.test(actions) && /words: before\.words,\s+voice: before\.voice,/.test(actions));
    const route = read("src/app/api/assistant/live/route.ts");
    check("a key is made only for a signed-in person of this site whose conversations are on the line", /if \(!sameSite\(req\)\)/.test(route) && /actorForSession\(\)/.test(route) && /refusal\(actor, "today", false\)/.test(route) && /operatorLiveVoice\(organizationId, actor\.userId\)/.test(route) && /if \(!live\) return no\("The live voice is not on for you\.", 403\)/.test(route));
    check("…a limited number an hour, and anyone else is told to talk the way before", /rateLimitShared\(`assistant-live:\$\{organizationId\}`, 40, HOUR\)/.test(route) && /fallback = true/.test(route));
    check("…the company's key stays on the server: the page gets the one made for this conversation", /realtime\/\$\{api === "beta" \? "sessions" : "client_secrets"\}/.test(route) && /expires_after: \{ anchor: "created_at", seconds: 600 \}/.test(route) && !/key: process\.env/.test(route));
    check("…a session that is refused is asked for again the plain way, and such a line is not retuned", /res = await mint\(true\)/.test(route) && /listen: plainly \? null : liveListen\(sessionFor\(false\), api\)/.test(route));
    check("…and a conversation's minutes are noted when it ends", /notePaidCall\("openai", "realtime-minute"/.test(route));
  }

  // ── what the voice is told ─────────────────────────────────────────────────────────────────────────────────
  {
    const told = liveInstructions({ userName: "Alex Morgan", orgName: "Cedar Ridge Builders", lang: "en-US", now: new Date("2026-11-23T18:15:00Z"), timezone: "America/Los_Angeles", words: ["Sarah Lee", "302nd St SE", " ", "Trex"] });
    check("who it is talking to, and that this is their line, not a customer's", /on a live voice line with Alex at Cedar Ridge Builders/.test(told) && /This is their line, not a customer's/.test(told));
    check("it knows nothing itself: everything is looked up or done through the one tool, in their words", /You know nothing about their business yourself/.test(told) && /in THEIR words, not yours/.test(told) && /never say something is done, booked, sent or cancelled unless `jobflex` has just said so/.test(told));
    check("the line is never silent before a look-up", /Right before you call it, say two or three words/.test(told));
    check("a read-back is said whole and waited on; a yes, a no and a correction all go through the tool", /A CHANGE READ BACK/.test(told) && /has NOT happened yet/.test(told) && /call `jobflex` with "yes"/.test(told) && /you cannot cancel anything yourself/.test(told) && /Silence is never a yes/.test(told));
    check("a PIN is never said aloud", /A PIN is never said aloud/.test(told));
    check("numbers: the note-taker's written version wins over the ear, and an address is said back before it is used", /NOTE-TAKER/.test(told) && /go by the note/.test(told) && /A note marked CAREFUL tells you what to ask/.test(told) && /say it back once/.test(told) && /"two hundred second", never "two hundred two"/.test(told));
    check("…but a request is not checked back by the voice — JobFlex reads every change back itself", /Do NOT check a request back yourself before you call `jobflex`/.test(told) && /they would be asked twice/.test(told));
    check("a goodbye ends the line", new RegExp(`call \`${LIVE_HANG_UP}\` in the same turn`).test(told));
    check("the moment and their own words", /it is Monday, November 23, 2026 at 10:15 AM \(America\/Los_Angeles\)/.test(told) && /THEIR OWN WORDS[^\n]*: Sarah Lee, 302nd St SE, Trex$/.test(told), told.slice(-260));
    const ru = liveInstructions({ userName: "x@y.z", orgName: "", lang: "ru-RU", now: new Date(), timezone: "America/Los_Angeles" });
    check("another language is answered in; an email is no name; no words, no empty line of them", /They speak Russian — answer in Russian/.test(ru) && /with a member of the team at a contracting company/.test(ru) && !/THEIR OWN WORDS/.test(ru) && !/\n\n\n/.test(ru));
    check("the hello is short, by first name when there is one", liveHello("Alex Morgan") === "Hi Alex. What do you need?" && liveHello("") === "Hi. What do you need?" && firstNameOf("qa@acme.test") === "" && firstNameOf("Jean-Luc Picard") === "Jean-Luc");
    check("small enough for a line that sends it with every turn", told.length < 5600, told.length);
  }

  // ── the session and how the line listens ───────────────────────────────────────────────────────────────────
  {
    const s = liveSession({ instructions: "X", voice: "marin", model: "gpt-realtime-mini", api: "ga", lang: "ru-RU" }) as { type: string; audio: { input: { turn_detection: Record<string, unknown>; transcription: Record<string, unknown> }; output: { voice: string } }; tools: unknown[] };
    check("one tool that reaches JobFlex and a hang-up — nothing else", JSON.stringify(LIVE_TOOLS.map((t) => t.name)) === `["${LIVE_TOOL}","${LIVE_HANG_UP}"]` && s.tools === LIVE_TOOLS && JSON.stringify(LIVE_TOOLS[0].parameters.required) === '["request"]');
    check("the session: the thought's end ends a turn, the page asks for every turn of the voice, talking over it stops it", s.type === "realtime" && s.audio.input.turn_detection.type === "semantic_vad" && s.audio.input.turn_detection.create_response === false && s.audio.input.turn_detection.interrupt_response === true && s.audio.output.voice === "marin");
    check("…written down in the person's language", s.audio.input.transcription.language === "ru" && s.audio.input.transcription.model === "gpt-4o-mini-transcribe");
    const plain = liveSession({ instructions: "X", voice: "marin", model: "m", api: "ga", lang: "ru-RU", plain: true }) as typeof s;
    check("the plain way: a pause ends a turn, no language named — and still the page's own turns", plain.audio.input.turn_detection.type === "server_vad" && plain.audio.input.turn_detection.silence_duration_ms === 900 && plain.audio.input.turn_detection.create_response === false && plain.audio.input.transcription.language === undefined);
    check("three ways of listening: the usual, a long pause for a detail, a short one for a yes", liveTurn("usual").type === "semantic_vad" && liveTurn("detail").silence_duration_ms === 1500 && liveTurn("answer").silence_duration_ms === 700 && [liveTurn("detail"), liveTurn("answer"), liveTurn(null)].every((t) => t.create_response === false));
    const listen = liveListen(s as unknown as Record<string, unknown>, "ga");
    const turnOf = (e: Record<string, unknown> | undefined) => ((e?.session as { audio: { input: Record<string, unknown> } }).audio.input.turn_detection as Record<string, unknown>).type;
    check("…as events for the line that change only how it listens (the note-taker's language stays)", listen !== null && turnOf(listen.usual) === "semantic_vad" && turnOf(listen.detail) === "server_vad" && ((listen.answer.session as { audio: { input: { transcription: { language: string } } } }).audio.input.transcription.language === "ru"));
    check("…and none for a line opened the plain way, or on the older API", liveListen(plain as unknown as Record<string, unknown>, "ga") === null && liveListen(s as unknown as Record<string, unknown>, "beta") === null);
    const beta = liveSession({ instructions: "X", voice: "marin", model: "m", api: "beta", lang: "en-US" }) as { turn_detection: Record<string, unknown>; tools: unknown };
    check("the older API's shape is still made", beta.turn_detection.type === "server_vad" && beta.tools === LIVE_TOOLS && liveCallsUrl("beta", "m 1") === "https://api.openai.com/v1/realtime?model=m%201" && liveCallsUrl("ga", "m") === "https://api.openai.com/v1/realtime/calls");
    // When the way of listening changes.
    const asks = ["Where's the address for the roof estimate?", "Mm-hm. Now the street name and city?", "What's the best phone number for her?", "Can you spell the last name?", "One-four-one-oh-three, three hundred second Street Southeast, Kent — right?", "Got it — 12103, 302nd Street Southeast, right?", "Let me know the address and I'll get that ready.", "Is that three-zero-zero, or three-zero-two?"];
    const plainLines = ["Booked. Sarah Lee is set for Thursday at 10 AM.", "What size is the deck?", "Two visits tomorrow: Sarah Lee at 10 and Mike Johnson at 2.", "Anything else?", "Your phone number is on file."];
    check("a detail asked for, or a number said back to be checked: the patient way", asks.every((l) => asksDetail(l)) && plainLines.every((l) => !asksDetail(l)), [...asks.filter((l) => !asksDetail(l)), ...plainLines.filter((l) => asksDetail(l))]);
    check("after a read-back: the quick way; a 'go on' is the patient one (they stopped mid-way); otherwise the usual", modeAfter("Send it to John? Say yes to do it, or no.", "usual", true) === "answer" && modeAfter("Go on.", "detail", false) === "detail" && modeAfter("Mm-hm.", "usual", false) === "detail" && modeAfter("Go on.", "usual", false) === "detail" && modeAfter("Got it.", "detail", false) === "detail" && modeAfter("Got it.", "usual", false) === "usual" && modeAfter("Done — it is sent.", "answer", false) === "usual" && modeAfter("What's the address?", "usual", false) === "detail");
    check("…and JobFlex's own answer being said is not the voice asking for a detail, whatever numbers are in it", modeAfter("You have 3 proposals waiting, worth $18,450. Want the list?", "usual", false, false) === "usual" && modeAfter("You have 3 proposals waiting, worth $18,450. Want the list?", "usual", false) === "detail" && modeAfter("Send invoice 1042? Say yes to do it, or no.", "usual", true, false) === "answer");
  }

  // ── the written second opinion ─────────────────────────────────────────────────────────────────────────────
  {
    check("a turn's written version goes to the voice when a detail was asked for, or there are numbers in it", needsNote("Kent.", "detail") && needsNote("Remind me at 3", "usual") && needsNote("a twenty by sixteen deck", "usual") && !needsNote("What's on tomorrow?", "usual") && !needsNote("the second one", "usual") && !needsNote("", "detail"));
    const note = liveNote("The address is one four one zero three,  three hundred second street southeast.") as { type: string; item: { role: string; content: Array<{ text: string }> } };
    check("…as a NOTE-TAKER line, with the numbers as figures beside the words", note.type === "conversation.item.create" && note.item.role === "system" && note.item.content[0].text === 'NOTE-TAKER — their last words, as a second listener wrote them down: "The address is one four one zero three, three hundred second street southeast." — with the numbers as figures: "The address is 14103, 302nd street southeast."', note.item.content[0].text);
    check("…and without the second half when there is nothing to turn into figures", !/with the numbers as figures/.test((liveNote("Remind me at 3.") as typeof note).item.content[0].text));
    const round = (liveNote("12103 200th Street Southeast") as typeof note).item.content[0].text;
    check("a street written down as a round hundred is asked about before it is said back (the owner's 202nd, written 200th)", roundHundredStreet("12103 200th Street Southeast") === 200 && roundHundredStreet("14103 302nd St SE") === 0 && heardAs("Three hundred second street").round === 0 && / CAREFUL — "200th" is how "two hundred second" \(202nd\) is often written down by mistake\. Do not say this street back yet\. Ask which it is, once: "Is that two-zero-zero, or two-zero-two\?"$/.test(round), round);
    check("…once on a line: asked about already, the same street is only written down", !/CAREFUL/.test((liveNote("12103 200th Street Southeast", false) as typeof note).item.content[0].text));
    check("what was written down goes to JobFlex with the request when it has numbers in it — as figures, the last turns together", heardForRequest(["I need a roof estimate.", "The address is one four one zero three,", "three hundred second street southeast"]) === "I need a roof estimate. The address is 14103, 302nd street southeast" && heardForRequest(["What's on tomorrow?"]) === null && heardForRequest([]) === null);
    // The app's copy of the voice server's `figures` answers as the original does.
    const voice = (await import("../../../voice/call.mjs")) as { figures: (t: string) => string };
    const cases = ["Three hundred Second Street Southeast.", "one four one zero three, three hundred second street southeast, Kent, Washington, nine eight zero four two.", "12103 200 seconds street southeast", "200 Second Street", "200 2nd St", "the second one is better", "a twenty by sixteen deck", "four two five, five five five, zero one four two", "one sixty-fourth avenue", "two twelfth street", "nine hundredth street", "it took 200 seconds", "No. One four one zero three.", ""];
    const off = cases.filter((c) => figures(c) !== voice.figures(c));
    check("the app's copy of the voice server's figures() gives the same answers", off.length === 0 && figures("one two one zero three two hundred second street southeast") === "12103 202nd street southeast", off);
  }

  // ── JobFlex's answer, and the turn that says it ────────────────────────────────────────────────────────────
  {
    const readBack = liveToolOutput("Book a visit with Sarah Lee on Thursday, November 26 at 10:00 AM? Say yes to do it, or no.");
    check("an answer is words to say; a read-back also says to wait for the yes", JSON.stringify(liveToolOutput("Tomorrow you have two visits.")) === '{"say":"Tomorrow you have two visits."}' && "say" in readBack && readBack.waits === "yes" && readBack.then === "Wait for their yes or no.");
    const pin = liveToolOutput("Send invoice 1042 for $3,200 to Mike Johnson? Enter your PIN on the screen, then tap Do it.");
    check("a PIN is for the screen, never asked for aloud", "say" in pin && pin.waits === "pin" && /Do not ask for it aloud/.test(pin.then ?? ""));
    check("no answer is said to be no answer", "error" in liveToolOutput(null) && "error" in liveToolOutput("  "));
    const say = liveSay(readBack) as { type: string; response: { instructions: string } };
    check("the turn that says it is told JobFlex's exact words, all of them, then to wait for the yes", say.type === "response.create" && say.response.instructions.includes('"Book a visit with Sarah Lee on Thursday, November 26 at 10:00 AM? Say yes to do it, or no."') && /nothing left out and nothing added/.test(say.response.instructions) && /Only these words: no question, comment or offer of your own after them/.test(say.response.instructions) && /say them even if they are not what you expected/.test(say.response.instructions) && /Then stop and wait for their yes or no\.$/.test(say.response.instructions));
    check("…quotes inside the words cannot end them early", !/"He said "/.test((liveSay({ say: 'He said "call me".' }) as typeof say).response.instructions) && /He said 'call me'\./.test((liveSay({ say: 'He said "call me".' }) as typeof say).response.instructions));
    check("…and a request that did not go through is said so", /did not go through/.test((liveSay({ error: "x" }) as typeof say).response.instructions));
    const news = liveNews("The roof estimate landed: 28 squares, $18,450.") as Array<{ type: string; item?: { role: string; content: Array<{ text: string }> }; response?: { instructions: string } }>;
    check("news from the app: a line in the conversation, and a turn that tells it", news.length === 2 && news[0].item?.role === "system" && news[0].item.content[0].text === "JOBFLEX: The roof estimate landed: 28 squares, $18,450." && /News from the app/.test(news[1].response?.instructions ?? ""));
    const result = liveToolResult("call_1", { say: "x" }) as { item: { type: string; call_id: string; output: string } };
    check("a tool's result goes back under its own call", result.item.type === "function_call_output" && result.item.call_id === "call_1" && result.item.output === '{"say":"x"}');
    const hello = liveGreet('Hi "Alex". What do you need?') as { response: { instructions: string } };
    check("the Operator speaks first, in exactly its hello", /Say exactly these words/.test(hello.response.instructions) && /"Hi 'Alex'\. What do you need\?"$/.test(hello.response.instructions));
  }

  // ── the line's events ──────────────────────────────────────────────────────────────────────────────────────
  {
    const ev = (o: Record<string, unknown>) => readLiveEvent(JSON.stringify(o));
    const tool = ev({ type: "response.function_call_arguments.done", name: "jobflex", call_id: "c1", arguments: '{"request":"What is on tomorrow?"}' });
    check("the voice called its tool", tool?.kind === "tool" && tool.name === "jobflex" && tool.callId === "c1" && tool.args.request === "What is on tomorrow?" && ev({ type: "response.function_call_arguments.done", name: "jobflex", call_id: "c2", arguments: "{not json" })?.kind === "tool");
    const over = ev({ type: "input_audio_buffer.committed", item_id: "i1" });
    const heard = ev({ type: "conversation.item.input_audio_transcription.completed", item_id: "i1", transcript: " Yes. " });
    const failed = ev({ type: "conversation.item.input_audio_transcription.failed", item_id: "i1" });
    check("the person's turn is over, and its written version — or that there will be none", over?.kind === "turn-over" && over.itemId === "i1" && heard?.kind === "heard" && heard.final && heard.text === "Yes." && heard.itemId === "i1" && failed?.kind === "heard" && failed.final && failed.text === "");
    check("words as they come, from either side — the GA names and the older ones", ev({ type: "conversation.item.input_audio_transcription.delta", item_id: "i1", delta: "Ye" })?.kind === "heard" && ev({ type: "response.output_audio_transcript.delta", delta: "One" })?.kind === "said" && ev({ type: "response.audio_transcript.done", transcript: "One sec." })?.kind === "said");
    check("who is talking, and when a turn of the voice's begins and ends", ev({ type: "input_audio_buffer.speech_started" })?.kind === "user-speaking" && ev({ type: "output_audio_buffer.stopped" })?.kind === "voice" && ev({ type: "response.created" })?.kind === "response" && ev({ type: "response.done" })?.kind === "response");
    const err = ev({ type: "error", error: { message: "Conversation already has an active response", code: "conversation_already_has_active_response" } });
    check("an error with its code; anything else is nothing", err?.kind === "error" && err.code === "conversation_already_has_active_response" && readLiveEvent("{nope") === null && ev({ type: "rate_limits.updated" }) === null && readLiveEvent(7) === null);
  }

  // ── the page ───────────────────────────────────────────────────────────────────────────────────────────────
  {
    const hook = read("src/components/v3/assistant/use-operator-call.ts");
    check("a request from the voice goes through the same ask as everything else, one at a time — with what was written down", /const heard = heardForRequest\(c\.written\);/.test(hook) && /optsRef\.current\.ask\(text, \{ spoken: true, heard \}\)/.test(hook) && /optsRef\.current\.isBusy\(\) && !c\.ended/.test(hook));
    check("its answer goes back under the call, and the turn that says it is told the exact words", /send\(c, liveToolResult\(callId,/.test(hook) && /respond\(c, liveSay\(output\), true\)/.test(hook) && /c\.expectYes = !\("error" in output\) && output\.waits === "yes"/.test(hook));
    check("a turn of the voice's is never asked for into one in progress: it waits its turn, in order", /if \(c\.responseOpen\) \{\s+c\.queue\.push\(\{ event, jobflex \}\);/.test(hook) && /const next = c\.queue\.shift\(\);/.test(hook));
    check("the person's turn is answered at once — except while a detail is given: then it waits a moment for its written version, and a cough is not answered", /if \(c\.mode !== "detail"\) answerTurn\(c, itemId, null\);/.test(hook) && /window\.setTimeout\(\(\) => answerTurn\(c, itemId, null\), LIVE_NOTE_WAIT_MS\)/.test(hook) && /if \(transcript !== null && !transcript\.trim\(\)\) return;/.test(hook));
    check("…a turn with numbers in it is noted for the voice, whenever its written version lands; a round-hundred street asked about once", /if \(transcript && needsNote\(transcript, c\.mode\)\) giveNote\(c, itemId, transcript\);/.test(hook) && /needsNote\(ev\.text, c\.mode\)\) giveNote\(c, ev\.itemId, ev\.text\);/.test(hook) && /send\(c, liveNote\(transcript, !c\.roundAsked\.has\(round\)\)\);/.test(hook));
    check("how the line listens follows what the voice has just said — its own words, not JobFlex's answer", /modeAfter\(ev\.text, c\.mode, c\.expectYes, !c\.sayingJobflex\)/.test(hook) && /if \(c\.listen\) send\(c, c\.listen\[next\]\)/.test(hook));
    check("the line closes on the goodbye, a long quiet and its time limit — and its minutes are told", /ev\.name === LIVE_HANG_UP/.test(hook) && /Date\.now\(\) - c\.lastSound > r\.idleSeconds \* 1000/.test(hook) && /r\.maxSeconds \* 1000/.test(hook) && /JSON\.stringify\(\{ ended: secs \}\)/.test(hook));
    check("no line, no key or no microphone: said, or the way before", /return giveUp\("failed", "The microphone is off for this site/.test(hook) && /if \(!r\) return giveUp\("fallback"\)/.test(hook) && /return r\.fallback \? giveUp\("fallback"\) : giveUp\("failed", r\.error\)/.test(hook));
    const sheet = read("src/components/v3/assistant/operator-sheet.tsx");
    check("the sheet: a tap opens the line for whoever has it, else — or when it cannot be opened — the way before", /if \(liveVoice && call\.supported && !lineOff\.current\)/.test(sheet) && /if \(how !== "fallback"\) return;/.test(sheet) && /speech\.start\("live"\)/.test(sheet) && /data-operator-call=\{call\.phase\}/.test(sheet));
    check("…a build that lands, a typed answer and a Do it tapped are told by the voice while the line is open", /if \(onCallRef\.current\) tellRef\.current\(forSpeech\(landed\.text\)\)/.test(sheet) && /They tapped \$\{yes \? "Do it" : "Cancel"\} on the screen\./.test(sheet));
    const panel = read("src/components/v3/assistant/conversation.tsx");
    check("the desk panel's Talk opens the same line, and its end turns Talk off", /call\.start\(\)\.then\(\(how\) =>/.test(panel) && /onEnd: \(\) => \{\s+talkRef\.current = false;\s+setTalk\(false\);/.test(panel) && /data-operator-call=\{onCall \? call\.phase : undefined\}/.test(panel));
    const engine = read("src/lib/assistant/engine.ts");
    const turnRoute = read("src/app/api/assistant/turn/route.ts");
    check("the engine is given both listeners' versions of a spoken request, and the conversation keeps only the request", /heard\?: string \| null;/.test(engine) && /\.\.\.\(heard \? \[\{ role: "system" as const, content: `NOTE-TAKER — this request came by voice/.test(engine) && /do not pick one silently/.test(engine) && /heard: z\.string\(\)\.trim\(\)\.max\(600\)\.optional\(\)/.test(turnRoute) && /heard: parsed\.data\.heard \|\| null/.test(turnRoute));
    const settings = read("src/components/v3/assistant/assistant-settings.tsx");
    check("Settings → AI Operator says what the live voice is and what it costs, with its own switch", /data-operator-voice="live"/.test(settings) && /data-operator-voice="classic"/.test(settings) && /About 2 to 5 cents a minute while you talk/.test(settings));
  }

  console.log(fails ? `assistant-live-call: ${fails} of ${n} FAILED` : `assistant-live-call: ${n} checks ok`);
  process.exit(fails ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
