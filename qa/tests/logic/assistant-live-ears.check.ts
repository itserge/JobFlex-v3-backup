// The Operator's live ears (components/v3/deck-voice/live-ears, 2026-12-08) — the page's side of OpenAI's live
// transcription, run here against a played service: every message the service may send, in the orders it may send
// them, and what the page does with each. Written after the owner's first real try came back "refused by the
// service" with nothing to say what had been refused: an error is about ONE message and never ends the listening by
// itself; a piece is whatever the service wrote down since the piece before; and what the service said about itself
// is kept as identifiers, never words.
//
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/assistant-live-ears.check.ts
import { LIVE_RUNGS, LIVE_SEEN, LIVE_TAKE_MAX_MS, STRAY_MAX, liveIdent, modelRefused, openLiveEars, type LiveEars, type LivePass } from "../../../src/components/v3/deck-voice/live-ears";
import { cleanClientTimes } from "../../../src/lib/assistant/traceShape";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${JSON.stringify(detail)}`}`);
};

// ── a browser, as far as the ears need one ──
const g = globalThis as unknown as Record<string, unknown>;
g.window = globalThis;
type Sent = { type: string; event_id?: string; audio?: string; session?: Record<string, unknown> };
class Socket {
  static OPEN = 1;
  static last: Socket | null = null;
  readyState = 0;
  sent: Sent[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((m: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(
    public url: string,
    public protocols: string[],
  ) {
    Socket.last = this;
  }
  send(data: string) {
    this.sent.push(JSON.parse(data) as Sent);
  }
  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.();
  }
  // (the service's side)
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  say(o: unknown) {
    this.onmessage?.({ data: JSON.stringify(o) });
  }
  types() {
    return this.sent.map((s) => s.type);
  }
  commits() {
    return this.sent.filter((s) => s.type === "input_audio_buffer.commit");
  }
}
g.WebSocket = Socket;
/** The microphone: a reader whose `onaudioprocess` the test calls with a tenth of a second of sound. */
const mic = () => {
  const reader: { onaudioprocess: ((e: { inputBuffer: { getChannelData: () => Float32Array } }) => void) | null; connect: () => void; disconnect: () => void } = { onaudioprocess: null, connect: () => {}, disconnect: () => {} };
  const node = { connect: () => {}, disconnect: () => {}, gain: { value: 1 } };
  const ctx = { sampleRate: 48000, destination: {}, createMediaStreamSource: () => node, createScriptProcessor: () => reader, createGain: () => node } as unknown as AudioContext;
  const speak = (n = 1) => {
    for (let i = 0; i < n; i++) reader.onaudioprocess?.({ inputBuffer: { getChannelData: () => new Float32Array(4096).fill(0.1) } });
  };
  return { ctx, speak };
};
const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const FULL = { type: "transcription", audio: { input: { transcription: { model: "gpt-live-transcribe", languages: ["en"], keywords: ["Smith"] } } } };
const PLAIN = { type: "transcription", audio: { input: { transcription: { model: "gpt-live-transcribe" } } } };
const PASS: LivePass = { key: "ek_test", url: "wss://example.test/v1/realtime?intent=transcription", session: FULL, plain: PLAIN };
/** Ears on a played service, connected and announced. */
async function connected(pass: LivePass | null = PASS) {
  const { ctx, speak } = mic();
  const partials: Array<{ text: string; early: boolean }> = [];
  const ears: LiveEars = openLiveEars(Promise.resolve(pass), {} as MediaStream, ctx, { onPartial: (text, early) => partials.push({ text, early }) });
  await tick();
  const ws = Socket.last as Socket;
  return { ears, ws, speak, partials };
}
const committed = (item_id: string) => ({ type: "input_audio_buffer.committed", item_id });
const completed = (item_id: string, transcript: string) => ({ type: "conversation.item.input_audio_transcription.completed", item_id, transcript });
const delta = (item_id: string, d: string) => ({ type: "conversation.item.input_audio_transcription.delta", item_id, delta: d });
const error = (code: string, more: Record<string, unknown> = {}) => ({ type: "error", error: { type: "invalid_request_error", code, message: `The service says: ${code}.`, ...more } });

async function main() {
  // ── the connection ──
  {
    const { ears, ws, speak } = await connected();
    check("the key goes with the connection itself, never in its address", ws.protocols.join() === "realtime,openai-insecure-api-key.ek_test" && !/ek_test/.test(ws.url));
    speak(3);
    check("sound said before the connection is up is kept, not sent", ws.sent.length === 0);
    const first = ears.take();
    ws.open();
    check("on connecting the session is said, as it was asked for", ws.sent.length === 1 && ws.sent[0].type === "session.update" && ws.sent[0].event_id === "jf_session" && JSON.stringify(ws.sent[0].session) === JSON.stringify(FULL), ws.types());
    ws.say({ type: "session.created" });
    check("…then what was kept goes in order: the sound, and the turn's end after it", ws.types().join() === "session.update,input_audio_buffer.append,input_audio_buffer.append,input_audio_buffer.append,input_audio_buffer.commit" && typeof ws.sent[1].audio === "string" && (ws.sent[1].audio ?? "").length > 100, ws.types());
    speak(1);
    check("…and sound goes straight out from then on", ws.types().slice(-1)[0] === "input_audio_buffer.append");
    ws.say(committed("item_1"));
    ws.say(delta("item_1", "Who still "));
    ws.say(delta("item_1", "owes me"));
    ws.say(completed("item_1", "Who still owes me money?"));
    const words = await first;
    check("a turn the page ended comes back as its final words", words?.text === "Who still owes me money?" && typeof words.ms === "number" && ears.worked() && ears.mark() === null, words);
    const said = ears.report();
    check("…and what was seen of the service is kept: the session, the turn's end, the words, no error", said.seen === (LIVE_SEEN.created | LIVE_SEEN.committed | LIVE_SEEN.delta | LIVE_SEEN.completed) && said.err === null && said.cfg === null && said.auto === 0, said);
    ears.close();
    check("closed, it answers nothing more and holds nothing", (await ears.take()) === null && ws.readyState === 3);
  }

  // ── words while they are said ──
  {
    const { ears, ws, speak, partials } = await connected();
    ws.open();
    ws.say({ type: "session.created" });
    speak(4);
    ws.say(delta("item_1", "Roof estimate"));
    ws.say(delta("item_1", " at 9 Elm"));
    check("words that come before the turn is ended are shown as they are said", partials.length === 2 && partials[1].text === "Roof estimate at 9 Elm" && partials.every((p) => p.early) && ears.report().early, partials);
    const t = ears.take();
    ws.say(committed("item_1"));
    ws.say(delta("item_1", " St"));
    check("…after it, they are that turn's own (not 'while said')", partials[2]?.text === "Roof estimate at 9 Elm St" && partials[2].early === false, partials[2]);
    ws.say(completed("item_1", "Roof estimate at 9 Elm St."));
    check("…and the final words are the service's own sentence, not the pieces glued", (await t)?.text === "Roof estimate at 9 Elm St.");
    // The next piece is its own.
    speak(2);
    ws.say(delta("", "And a"));
    check("words with no name on them yet are the piece being said", partials[partials.length - 1].text === "And a" && partials[partials.length - 1].early, partials.slice(-1));
    const t2 = ears.take();
    ws.say(committed("item_2"));
    ws.say(completed("item_2", "And a deck."));
    check("…and take the name the service gives them: a piece never carries the one before", (await t2)?.text === "And a deck.");
    ears.close();
  }

  // ── an error is about one message, not the connection ──
  {
    // The owner's first real try: an error while no turn was waiting ended the listening for the visit.
    const { ears, ws, speak } = await connected();
    ws.open();
    ws.say({ type: "session.created" });
    ws.say(error("invalid_value", { param: "session.audio.input.transcription.keywords" }));
    check("an error with no name on it, before any turn: the listening goes on", ears.mark() === null && ws.readyState === 1);
    check("…it may be the session's, so the session is said once more the plainest way — the model alone", ws.sent.filter((s) => s.type === "session.update").length === 2 && ws.sent[ws.sent.length - 1].event_id === "jf_session_plain" && JSON.stringify(ws.sent[ws.sent.length - 1].session) === JSON.stringify(PLAIN), ws.types());
    ws.say({ type: "session.updated" });
    ws.say(error("invalid_value"));
    check("…once only", ws.sent.filter((s) => s.type === "session.update").length === 2);
    speak(3);
    const t = ears.take();
    ws.say(committed("item_1"));
    ws.say(completed("item_1", "What needs my attention today?"));
    check("…and the turn after it is heard", (await t)?.text === "What needs my attention today?" && ears.worked());
    const said = ears.report();
    check("what was refused is kept as the service's own code and the field it named — and its sentence for the log", said.err === "none:invalid_value@session.audio.input.transcription.keywords" && said.msg === "The service says: invalid_value." && (said.seen & LIVE_SEEN.error) > 0 && (said.seen & LIVE_SEEN.updated) > 0, said);
    ears.close();
  }
  {
    const { ears, ws, speak } = await connected();
    ws.open();
    ws.say({ type: "session.created" });
    ws.say(error("unknown_parameter", { param: "session.audio.input.transcription.languages", event_id: "jf_session" }));
    check("the session's own message refused by name: noted as the session's, said the plain way, never a turn's", ears.report().cfg === "unknown_parameter@session.audio.input.transcription.languages" && ears.report().err === null && ws.sent[ws.sent.length - 1].event_id === "jf_session_plain" && ears.mark() === null, ears.report());
    ws.say(error("invalid_value", { event_id: "jf_session_plain" }));
    check("…the plain way refused too is noted beside it, and asked no third time", ears.report().cfg === "unknown_parameter@session.audio.input.transcription.languages|plain:invalid_value" && ws.sent.filter((s) => s.type === "session.update").length === 2, ears.report());
    speak(2);
    const t = ears.take();
    ws.say(committed("item_1"));
    ws.say(completed("item_1", "Still heard."));
    check("…and a session that stood all along still hears", (await t)?.text === "Still heard.");
    ears.close();
  }
  {
    const { ears, ws, speak } = await connected();
    ws.open();
    ws.say({ type: "session.created" });
    speak(2);
    const t = ears.take();
    const mine = ws.commits()[0].event_id ?? "";
    ws.say(error("input_audio_buffer_commit_empty", { event_id: mine }));
    check("a turn's end refused, with nothing written down for it: that turn has no words — and only that turn", (await t) === null && ears.mark() === 4 && ears.report().err === "commit:input_audio_buffer_commit_empty" && ws.readyState === 1, ears.report());
    speak(3);
    const t2 = ears.take();
    ws.say(committed("item_1"));
    ws.say(completed("item_1", "The next one is fine."));
    check("…the next turn on the same connection is heard", (await t2)?.text === "The next one is fine." && ears.worked());
    ears.close();
  }
  {
    const { ears, ws, speak } = await connected();
    ws.open();
    ws.say({ type: "session.created" });
    speak(2);
    const t = ears.take();
    ws.say(error("server_error"));
    check("an error with no name on it while a turn waits is that turn's answer", (await t) === null && ears.mark() === 4 && ears.report().err === "commit:server_error");
    for (let i = 0; i < STRAY_MAX - 1; i++) ws.say(error("invalid_audio"));
    check("a few more with no turn waiting: still listening", ws.readyState === 1 && ears.mark() === 4);
    ws.say(error("invalid_audio"));
    check(`…${STRAY_MAX} of them and the service is not listening: the connection is let go, and the page goes on the way before`, ws.readyState === 3 && (await ears.take()) === null && ears.mark() === 4);
  }

  // ── a piece is whatever the service wrote down since the piece before ──
  {
    const { ears, ws, speak } = await connected();
    ws.open();
    ws.say({ type: "session.created" });
    speak(6);
    // The service ends the turn by itself and writes it down…
    ws.say(committed("self_1"));
    ws.say(completed("self_1", "Deck estimate, twelve by sixteen."));
    check("a turn the service ended by itself is counted", ears.report().auto === 1);
    // …so the page's own commit finds the buffer empty.
    const t = ears.take();
    ws.say(error("input_audio_buffer_commit_empty", { event_id: ws.commits()[0].event_id }));
    const words = await t;
    check("…and its words are the piece's, though the page's own commit was refused as empty", words?.text === "Deck estimate, twelve by sixteen." && ears.worked() && ears.report().err === "commit:input_audio_buffer_commit_empty", words);
    // Two turns of the service's, and the rest by the page's commit — all one piece, in order, whenever they land.
    speak(4);
    ws.say(committed("self_2"));
    speak(4);
    ws.say(committed("self_3"));
    speak(2);
    const t2 = ears.take();
    ws.say(committed("item_4"));
    ws.say(completed("item_4", "for Mark."));
    ws.say(completed("self_3", "in cedar"));
    check("a piece waits for every turn of it to be written down", ears.report().auto === 3 && (await Promise.race([t2, tick().then(() => "waiting")])) === "waiting");
    ws.say(completed("self_2", "Price it"));
    check("…and is all of them, in the order they were said — not the order they came back", (await t2)?.text === "Price it in cedar for Mark.");
    ears.close();
  }
  {
    const { ears, ws, speak } = await connected();
    ws.open();
    ws.say({ type: "session.created" });
    speak(3);
    ws.say(committed("noise_1"));
    ws.say(completed("noise_1", "Thank you."));
    ears.clear();
    check("a take started over on silence drops what the service made of it, and the sound still unsent to a turn", ws.types().slice(-1)[0] === "input_audio_buffer.clear");
    speak(3);
    const t = ears.take();
    ws.say(committed("item_2"));
    ws.say(completed("item_2", "Send it."));
    check("…the piece after it is only its own", (await t)?.text === "Send it.");
    ears.close();
  }
  {
    const { ears, ws, speak } = await connected();
    ws.open();
    ws.say({ type: "session.created" });
    speak(3);
    const t = ears.take();
    ws.say(committed("item_1"));
    ws.say({ type: "conversation.item.input_audio_transcription.failed", item_id: "item_1", error: { code: "audio_unintelligible" } });
    const words = await t;
    check("a turn the service could not write down comes back with nothing in it (the recording is written down the way before)", words !== null && words.text === "" && ears.mark() === 5 && !ears.worked(), words);
    ears.close();
  }

  // ── every wait has an end ──
  {
    const { ears } = await connected(null);
    check("no key: nothing is opened, and a turn has no words at once", ears.mark() === 1 && (await ears.take()) === null);
  }
  {
    const { ears, ws, speak } = await connected();
    ws.open();
    ws.say({ type: "session.created" });
    speak(2);
    const t = ears.take();
    ws.close();
    check("the connection drops while a turn waits: no words, at once", (await t) === null && ears.mark() === 3);
  }
  {
    const { ears, ws, speak } = await connected();
    ws.open();
    ws.say({ type: "session.created" });
    speak(2);
    const at = Date.now();
    const words = await ears.take();
    check(`a turn the service never answers is given up after ${LIVE_TAKE_MAX_MS / 1000} s`, words === null && ears.mark() === 5 && Date.now() - at >= LIVE_TAKE_MAX_MS - 50 && Date.now() - at < LIVE_TAKE_MAX_MS + 1500, Date.now() - at);
    ears.close();
  }

  // ── what is kept of it ──
  check("an identifier of the service's is letters, digits and . _ [ ] - — a sentence is not one", liveIdent("input_audio_buffer_commit_empty") === "input_audio_buffer_commit_empty" && liveIdent("session.audio.input.transcription.keywords[3]") === "session.audio.input.transcription.keywords[3]" && liveIdent("Invalid keyword John Smith") === "" && liveIdent(null) === "" && liveIdent("x".repeat(61)) === "");
  const kept = cleanClientTimes({ sentMs: 2700, heardMs: 1900, liveFail: 4, liveErr: "commit:input_audio_buffer_commit_empty", liveCfg: "unknown_parameter@session.audio.input.transcription.languages|plain:invalid_value", liveSeen: 91, liveAuto: 2 });
  check("the request's trace keeps the service's codes, what was seen and the turns it ended itself", kept?.liveErr === "commit:input_audio_buffer_commit_empty" && kept.liveCfg === "unknown_parameter@session.audio.input.transcription.languages|plain:invalid_value" && kept.liveSeen === 91 && kept.liveAuto === 2, kept);
  const words = cleanClientTimes({ sentMs: 1, liveErr: "send the proposal to John", liveCfg: "Invalid keyword", liveSeen: "x", liveAuto: -1 });
  check("…and never a sentence: anything with a space in it is dropped", words !== null && !("liveErr" in words) && !("liveCfg" in words) && !("liveSeen" in words) && !("liveAuto" in words), words);

  // ── the service has no such model (2026-12-07: what the owner's phone was answered, every time) ──
  check("'model_not_found' is read off what the service said — of the connection, of the session, with a field named", modelRefused({ err: "none:model_not_found", cfg: null }) && modelRefused({ err: null, cfg: "model_not_found@session.audio.input.transcription.model" }) && modelRefused({ err: "other:model_not_found", cfg: "invalid_value|plain:model_not_found" }));
  check("…and nothing else is: a turn's own error, a refused field, no report at all", !modelRefused({ err: "commit:input_audio_buffer_commit_empty", cfg: null }) && !modelRefused({ err: "none:invalid_value@session.model_not_found_x", cfg: null }) && !modelRefused({ err: null, cfg: null }) && !modelRefused(null));
  check("there is a second model to ask for, and no third", LIVE_RUNGS === 2);
  {
    // The connection answers with that one error and closes, as it did: the opening never worked, and says why.
    const { ears, ws, speak } = await connected();
    ws.open();
    ws.say(error("model_not_found"));
    speak(1);
    ws.onclose?.();
    const words = await ears.take();
    check("refused the model: the piece is written down the way before, and the report says it was the model", words === null && !ears.worked() && modelRefused(ears.report()) && (ears.report().seen & LIVE_SEEN.second) === 0, ears.report());
    ears.close();
  }
  {
    // The opening after: the key made for the second model. Which model listened is told with what was seen.
    const { ears, ws, speak } = await connected({ ...PASS, rung: 1 });
    ws.open();
    ws.say({ type: "session.created" });
    speak(2);
    const got = ears.take();
    ws.say({ type: "input_audio_buffer.committed", item_id: "i1" });
    ws.say({ type: "conversation.item.input_audio_transcription.completed", item_id: "i1", transcript: "add steps all the way around" });
    const words = await got;
    check("on the second model the words come back the same way — and the trace says which model listened", words?.text === "add steps all the way around" && ears.worked() && (ears.report().seen & LIVE_SEEN.second) > 0 && !modelRefused(ears.report()), ears.report());
    ears.close();
  }
  const marked = cleanClientTimes({ sentMs: 900, liveMs: 120, liveFail: 11, liveSeen: LIVE_SEEN.second | LIVE_SEEN.created | LIVE_SEEN.committed | LIVE_SEEN.completed });
  check("the request's trace keeps the change of model: its mark, and which one listened", marked?.liveFail === 11 && marked.liveSeen === 281 && marked.liveMs === 120, marked);

  console.log(bad ? `\n${bad} FAILED` : "\nall passed");
  process.exit(bad ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
