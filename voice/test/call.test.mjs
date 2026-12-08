// The voice server, end to end against the fakes: Twilio's stream in, the fake realtime
// API's scripted call, the tools hitting the fake app, the wrap-up.
//   cd voice && node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { WebSocket as WS, WebSocketServer } from "ws";
import { Call, frameLevel, greetingOrder, listenFor, sessionUpdate, toolsFor, TOOLS, transcription, TURN, turnDetection, UNWRITTEN } from "../call.mjs";
import { fakeApp, fakeRealtime, OUTREACH_TOOLS, SPEECH, twilioClient } from "./fakes.mjs";

function serve({ app, realtime, api = "ga", quiet = undefined }) {
  const wss = new WebSocketServer({ port: 0 });
  const openAI = () =>
    new Promise((resolve, reject) => {
      const ws = new WS(`ws://127.0.0.1:${realtime.port}`);
      ws.on("open", () => {
        // node's ws → the EventTarget shape call.mjs uses (the Call sends session.update itself, once it has the brief)
        resolve({ send: (d) => ws.send(d), close: () => ws.close(), get readyState() { return ws.readyState; }, addEventListener: (ev, fn) => ws.on(ev, (a) => fn(ev === "message" ? { data: a } : a)) });
      });
      ws.on("error", reject);
    });
  const appApi = {
    async post(path, body) {
      const r = await fetch(`http://127.0.0.1:${app.port}${path}`, { method: "POST", headers: { "content-type": "application/json", "x-desk-secret": "test-secret" }, body: JSON.stringify(body) });
      return r.json();
    },
  };
  wss.on("connection", (ws) => new Call({ twilio: ws, openAI, app: appApi, log: () => {}, api, ...(quiet ? { quiet } : {}) }));
  return { url: `ws://127.0.0.1:${wss.address().port}/twilio/stream`, close: () => wss.close() };
}

test("a booked call: greeting, open times, the booking, goodbye, the wrap-up", async () => {
  const app = fakeApp();
  const realtime = fakeRealtime({ scenario: "book" });
  const srv = serve({ app, realtime });
  try {
    const got = await twilioClient({ url: srv.url, token: "tok-1", WS });
    assert.ok(got.closed, "the server closed the stream when the desk ended the call");
    assert.ok(got.media >= 6, `audio reached Twilio (${got.media} frames)`);
    assert.equal(got.clears, 0, "the caller spoke after the desk had finished: nothing to cut");
    const paths = app.log.map((x) => x.path);
    assert.deepEqual(paths, ["/api/desk/call-brief", "/api/desk/open-times", "/api/desk/book", "/api/desk/call-end"]);
    const end = app.log[app.log.length - 1].body;
    assert.equal(end.outcome, "done");
    assert.equal(end.booked.appointmentId, "appt1");
    assert.ok(end.transcript.some((l) => l.role === "caller" && /roof/.test(l.text)) && end.transcript.some((l) => l.role === "desk" && /booked/.test(l.text)), JSON.stringify(end.transcript));
    assert.equal(app.log[2].body.timeId, "t1");
    assert.equal(app.log[2].body.name, "Sam Rivera");
    const session = realtime.seen.sessions[0];
    assert.equal(session.type, "realtime");
    assert.equal(session.audio.input.format.type, "audio/pcmu");
    assert.equal(session.audio.output.voice, "marin");
    assert.deepEqual(session.tools.map((t) => t.name), TOOLS.map((t) => t.name));
    // How it listens: a cleaned line, and a turn that ends when the caller's thought does — the detector neither
    // answers nor interrupts by itself.
    assert.deepEqual(session.audio.input.noise_reduction, { type: "near_field" });
    assert.deepEqual(session.audio.input.turn_detection, { type: "semantic_vad", eagerness: "medium", create_response: false, interrupt_response: false });
    assert.equal(realtime.seen.sessions.length, 1, "the session was taken as sent: no fallback");
    assert.equal(end.fellBack, null);
    // The goodbye was said in the same turn that ended the call: nothing asked for a second one.
    assert.equal(realtime.seen.responses, 3, "the greeting, the offer, the booked-and-goodbye — no fourth turn");
  } finally {
    srv.close();
    app.close();
    realtime.close();
  }
});

test("a transfer: the desk says so, the stream closes, the app hears 'transfer'", async () => {
  const app = fakeApp();
  const realtime = fakeRealtime({ scenario: "transfer" });
  const srv = serve({ app, realtime });
  try {
    const got = await twilioClient({ url: srv.url, token: "tok-2", WS });
    assert.ok(got.closed);
    const end = app.log.find((x) => x.path === "/api/desk/call-end").body;
    assert.equal(end.outcome, "transfer");
    assert.ok(!app.log.some((x) => x.path === "/api/desk/book"));
  } finally {
    srv.close();
    app.close();
    realtime.close();
  }
});

test("a message taken counts as done, and lands in the app", async () => {
  const app = fakeApp();
  const realtime = fakeRealtime({ scenario: "message" });
  const srv = serve({ app, realtime });
  try {
    await twilioClient({ url: srv.url, token: "tok-3", WS });
    const msg = app.log.find((x) => x.path === "/api/desk/message");
    assert.equal(msg.body.name, "Dana Lee");
    const end = app.log.find((x) => x.path === "/api/desk/call-end").body;
    assert.equal(end.outcome, "done");
    assert.equal(end.messageTaken, true);
  } finally {
    srv.close();
    app.close();
    realtime.close();
  }
});

test("an outreach call brings its own tools: the session offers them, one goes to the app's /api/desk/tool, end_call still ends it", async () => {
  const app = fakeApp();
  const realtime = fakeRealtime({ scenario: "outreach" });
  const srv = serve({ app, realtime });
  try {
    const got = await twilioClient({ url: srv.url, token: "tok-outreach", WS });
    assert.ok(got.closed, "the call ended after the goodbye");
    assert.deepEqual(realtime.seen.sessions[0].tools.map((t) => t.name), OUTREACH_TOOLS.map((t) => t.name), "the brief's tools, not the desk's");
    const tool = app.log.find((x) => x.path === "/api/desk/tool");
    assert.ok(tool, JSON.stringify(app.log.map((x) => x.path)));
    assert.deepEqual(tool.body, { token: "tok-outreach", name: "email_trial_link", args: { email: "sam@example.com" } });
    const end = app.log.find((x) => x.path === "/api/desk/call-end").body;
    assert.equal(end.outcome, "done");
    assert.ok(!app.log.some((x) => x.path === "/api/desk/book" || x.path === "/api/desk/open-times"));
  } finally {
    srv.close();
    app.close();
    realtime.close();
  }
});

test("a brief's own tools must be named functions; a brief without any gets the desk's", () => {
  assert.deepEqual(toolsFor({}).map((t) => t.name), TOOLS.map((t) => t.name));
  assert.deepEqual(toolsFor({ tools: [{ type: "function", name: "x" }, { name: "no-type" }] }).map((t) => t.name), ["x"]);
});

test("a refused token: the stream closes before the desk speaks and the app's TwiML takes over", async () => {
  const app = fakeApp();
  const realtime = fakeRealtime({ scenario: "book" });
  const srv = serve({ app, realtime });
  try {
    const got = await twilioClient({ url: srv.url, token: "bad", WS, frames: 10 });
    assert.ok(got.closed);
    assert.equal(got.media, 0);
    assert.deepEqual(app.log.map((x) => x.path), ["/api/desk/call-brief"]);
    assert.equal(realtime.seen.sessions.length, 0, "no realtime session was opened");
  } finally {
    srv.close();
    app.close();
    realtime.close();
  }
});

test("a key OpenAI refuses: the call fails with the reason for the app, before the desk speaks", async () => {
  const app = fakeApp();
  const realtime = fakeRealtime({ scenario: "badkey" });
  const srv = serve({ app, realtime });
  try {
    const got = await twilioClient({ url: srv.url, token: "good", WS, frames: 10 });
    assert.ok(got.closed);
    assert.equal(got.media, 0, "no audio reached the caller");
    const end = app.log.find((x) => x.path === "/api/desk/call-end")?.body;
    assert.equal(end?.outcome, "failed");
    assert.match(end?.error ?? "", /Incorrect API key/);
  } finally {
    srv.close();
    app.close();
    realtime.close();
  }
});

test("the beta session shape, for an account still on it", () => {
  const s = sessionUpdate({ instructions: "x", voice: "cedar" }, "beta").session;
  assert.equal(s.input_audio_format, "g711_ulaw");
  assert.equal(s.voice, "cedar");
  assert.equal(s.tools.length, 6);
});

test("check_time — the caller's own day and hour: the app answers it, with or without the brief bringing the list; who is coming is passed on", async () => {
  const posts = [];
  const sent = [];
  const app = {
    post: async (path, body) => {
      posts.push({ path, body });
      if (path === "/api/desk/book") return { ok: true, appointmentId: "a1", when: "Thu, Nov 26 · 2:00 PM", serviceLabel: "Free estimate", with: "Jack", texted: true };
      return { ok: true, output: { asked: "Thursday, November 26 at 2:00 PM", open: true, time: { id: "estimate|2026-11-26T22:00:00.000Z", label: "Thu, Nov 26 · 2:00 PM", with: "Jack" } } };
    },
  };
  const outputs = () => sent.filter((e) => e.type === "conversation.item.create").map((e) => JSON.parse(e.item.output));
  for (const brief of [{}, { tools: TOOLS }]) {
    posts.length = 0;
    sent.length = 0;
    const call = new Call({ twilio: { on() {}, send() {}, close() {}, readyState: 1 }, openAI: async () => null, app, log: () => {} });
    call.token = "tok";
    call.brief = brief;
    call.ai = { readyState: 1, send: (x) => sent.push(JSON.parse(x)) };
    await call.tool("check_time", "c1", JSON.stringify({ day: "thursday", time: "2 pm" }));
    assert.deepEqual(posts[0], { path: "/api/desk/tool", body: { token: "tok", name: "check_time", args: { day: "thursday", time: "2 pm" } } });
    assert.equal(outputs()[0].open, true);
    assert.equal(outputs()[0].time.with, "Jack", "whose time it is reaches the model");
    await call.tool("book_visit", "c2", JSON.stringify({ time_id: "estimate|2026-11-26T22:00:00.000Z", name: "Tom Savage", phone: "+14075550142", address: "12 Oak St, Orlando", notes: "Job: exterior painting\nTexts: yes" }));
    assert.equal(posts[1].path, "/api/desk/book");
    assert.equal(posts[1].body.notes, "Job: exterior painting\nTexts: yes", "the caller's yes to a text rides in the notes");
    assert.deepEqual(outputs()[1], { booked: true, when: "Thu, Nov 26 · 2:00 PM", service: "Free estimate", with: "Jack", texted: true });
    await call.tool("format_disk", "c3", "{}");
    assert.equal(posts.length, 2, "a tool nobody offered is not sent anywhere");
    assert.match(outputs()[2].error, /unknown tool/);
    for (const t of call.timers ?? []) clearTimeout(t);
    if (call.quiet?.timer) clearTimeout(call.quiet.timer);
  }
});

test("the caller's level: silence is 0, a talking frame is loud", () => {
  assert.equal(frameLevel(Buffer.alloc(160, 0xff).toString("base64")), 0);
  assert.ok(frameLevel(SPEECH) > 3000, String(frameLevel(SPEECH)));
  assert.equal(frameLevel(""), 0);
  assert.equal(TURN.bargeMs, 320);
});

test("a cough over the desk: it keeps talking, nothing is cleared, and the sound is not answered", async () => {
  const app = fakeApp();
  const realtime = fakeRealtime({ scenario: "talkover" });
  const srv = serve({ app, realtime });
  // No written version comes for a cough: it is taken out of the conversation after a moment (TURN.overWaitMs).
  const overWaitMs = TURN.overWaitMs;
  TURN.overWaitMs = 60;
  try {
    // 6 frames (120 ms) of sound while the 2-second greeting plays.
    const got = await twilioClient({ url: srv.url, token: "tok-c", WS, frames: 80, speech: [32, 38], markDelay: 2500, hangUpAfter: 200 });
    assert.equal(got.clears, 0, "the desk's audio was not cut");
    assert.equal(realtime.seen.truncates.length, 0);
    assert.equal(realtime.seen.cancels, 0);
    assert.deepEqual(realtime.seen.deletes, ["item_caller"], "the sound was dropped from the conversation");
    assert.equal(realtime.seen.responses, 1, "only the greeting — nothing answered the cough");
  } finally {
    TURN.overWaitMs = overWaitMs;
    srv.close();
    app.close();
    realtime.close();
  }
});

test("a cough over the desk, its turn kept open for seconds by a detector that waits for more: still not an interruption", async () => {
  const app = fakeApp();
  // The turn opens at 0.6 s and is only closed at 2.1 s — the desk is still speaking the whole time.
  const realtime = fakeRealtime({ scenario: "talkover", commitAt: 105 });
  const srv = serve({ app, realtime });
  // No written version comes for a cough: it is taken out of the conversation after a moment (TURN.overWaitMs).
  const overWaitMs = TURN.overWaitMs;
  TURN.overWaitMs = 60;
  try {
    const got = await twilioClient({ url: srv.url, token: "tok-c2", WS, frames: 125, speech: [32, 38], markDelay: 3200, hangUpAfter: 200 });
    assert.equal(got.clears, 0, "time alone did not cut the desk off");
    assert.equal(realtime.seen.truncates.length, 0);
    assert.equal(realtime.seen.cancels, 0);
    assert.deepEqual(realtime.seen.deletes, ["item_caller"]);
    assert.equal(realtime.seen.responses, 1);
  } finally {
    TURN.overWaitMs = overWaitMs;
    srv.close();
    app.close();
    realtime.close();
  }
});

test("real words over the desk: it stops where it was, the model is told how much was heard, and it answers", async () => {
  const app = fakeApp();
  const realtime = fakeRealtime({ scenario: "talkover" });
  const srv = serve({ app, realtime });
  try {
    // 23 frames (460 ms) of the caller talking over the greeting.
    const got = await twilioClient({ url: srv.url, token: "tok-w", WS, frames: 80, speech: [32, 55], markDelay: 2500, hangUpAfter: 200 });
    assert.equal(got.clears, 1, "Twilio's queued audio was cleared once");
    assert.equal(realtime.seen.truncates.length, 1);
    const cut = realtime.seen.truncates[0];
    assert.equal(cut.item_id, "item_greeting");
    assert.ok(cut.audio_end_ms > 0 && cut.audio_end_ms <= 2000, `cut at ${cut.audio_end_ms} ms`);
    assert.equal(realtime.seen.deletes.length, 0, "what they said stays in the conversation");
    assert.equal(realtime.seen.responses, 2, "the greeting, then the answer to what they said");
  } finally {
    srv.close();
    app.close();
    realtime.close();
  }
});

test("the hello: the brief's own words, said exactly; an older brief's GREETING section otherwise", async () => {
  assert.match(greetingOrder({ greeting: "Hello, it's Smart Space Closet. How can I help you?" }), /Say exactly these words.*"Hello, it's Smart Space Closet\. How can I help you\?"/);
  assert.match(greetingOrder({ greeting: 'Hello, it\'s "Ace" Roofing.' }), /"Hello, it's 'Ace' Roofing\."/, "a quote in the name cannot end the words early");
  assert.match(greetingOrder({}), /your GREETING exactly as written/);
  assert.ok(!/recorded|\bAI\b|assistant/i.test(greetingOrder({ greeting: "Hello." }) + greetingOrder({})), "nothing is added to the greeting's own words");
  const app = fakeApp({ brief: { greeting: "Hello, it's Smart Space Closet. How can I help you?" } });
  const realtime = fakeRealtime({ scenario: "message" });
  const srv = serve({ app, realtime });
  try {
    await twilioClient({ url: srv.url, token: "tok-hello", WS });
    assert.match(realtime.seen.creates[0].instructions, /"Hello, it's Smart Space Closet\. How can I help you\?"/);
    const end = app.log.find((x) => x.path === "/api/desk/call-end").body;
    assert.equal(end.transcript[0].text, "Hello, it's Smart Space Closet. How can I help you?", JSON.stringify(end.transcript[0]));
  } finally {
    srv.close();
    app.close();
    realtime.close();
  }
});

test("how a call listens: the brief's choice, the server's default, and the pause rule as the way back", () => {
  assert.deepEqual(listenFor(null), { mode: "semantic", eagerness: "medium", silenceMs: 800 });
  assert.deepEqual(listenFor({ listen: { mode: "semantic", eagerness: "low" } }), { mode: "semantic", eagerness: "low", silenceMs: 800 });
  assert.deepEqual(listenFor({ listen: { mode: "server", silenceMs: 600 } }), { mode: "server", eagerness: "medium", silenceMs: 600 });
  assert.deepEqual(listenFor({ listen: { mode: "psychic", eagerness: "now", silenceMs: 5 } }), { mode: "semantic", eagerness: "medium", silenceMs: 800 }, "junk is the default");
  assert.deepEqual(turnDetection({ mode: "semantic", eagerness: "low", silenceMs: 800 }), { type: "semantic_vad", eagerness: "low", create_response: false, interrupt_response: false });
  assert.deepEqual(turnDetection({ mode: "server", eagerness: "medium", silenceMs: 600 }), { type: "server_vad", threshold: 0.7, prefix_padding_ms: 300, silence_duration_ms: 600, create_response: false, interrupt_response: false });
  // The session every call ran on before, for an API that refuses the new one.
  const safe = sessionUpdate({ instructions: "x", listen: { mode: "semantic", eagerness: "low" } }, "ga", { safe: true });
  assert.deepEqual(safe.session.audio.input.turn_detection, { type: "server_vad", threshold: 0.7, prefix_padding_ms: 300, silence_duration_ms: 800, create_response: false, interrupt_response: false });
  assert.equal(safe.session.audio.input.transcription.model, "gpt-4o-mini-transcribe");
  assert.notEqual(safe.event_id, sessionUpdate({ instructions: "x" }).event_id);
  // A reasoning model is told to think the least; the model in use today is sent nothing about it.
  assert.deepEqual(sessionUpdate({ instructions: "x" }, "ga", { model: "gpt-realtime-2.1-mini" }).session.reasoning, { effort: "minimal" });
  assert.equal(sessionUpdate({ instructions: "x" }, "ga", { model: "gpt-realtime-mini" }).session.reasoning, undefined);
  assert.equal(sessionUpdate({ instructions: "x" }, "ga", { model: "gpt-realtime-2.1-mini", safe: true }).session.reasoning, undefined);
});

test("an API that refuses the new way of listening: the session is sent again as it ran before, and the call goes on", async () => {
  const app = fakeApp();
  const realtime = fakeRealtime({ scenario: "refuse" });
  const srv = serve({ app, realtime });
  try {
    const got = await twilioClient({ url: srv.url, token: "tok-r", WS });
    assert.ok(got.closed && got.media >= 2, "the desk spoke and the call ran");
    assert.equal(realtime.seen.sessions.length, 2);
    assert.equal(realtime.seen.sessions[0].audio.input.turn_detection.type, "semantic_vad");
    assert.equal(realtime.seen.sessions[1].audio.input.turn_detection.type, "server_vad");
    assert.equal(realtime.seen.sessions[1].audio.input.turn_detection.silence_duration_ms, 800);
    const end = app.log.find((x) => x.path === "/api/desk/call-end").body;
    assert.equal(end.outcome, "done", "a refused setting is not a failed call");
    assert.match(end.fellBack, /semantic_vad/);
    assert.equal(end.error, null);
  } finally {
    srv.close();
    app.close();
    realtime.close();
  }
});

test("end_call without a word: the goodbye is asked for, said, and only then the line closes", async () => {
  const app = fakeApp();
  const realtime = fakeRealtime({ scenario: "silentbye" });
  const srv = serve({ app, realtime });
  try {
    const got = await twilioClient({ url: srv.url, token: "tok-s", WS });
    assert.ok(got.closed);
    const end = app.log.find((x) => x.path === "/api/desk/call-end").body;
    assert.equal(end.outcome, "done");
    assert.equal(end.transcript[end.transcript.length - 1].text, "Thanks for calling — goodbye.", JSON.stringify(end.transcript));
    assert.equal(realtime.seen.responses, 3, "the greeting, the silent end_call, the goodbye");
  } finally {
    srv.close();
    app.close();
    realtime.close();
  }
});

test("a quiet line: the desk asks into the silence, then says goodbye and hangs up — not ten minutes of nobody", async () => {
  const app = fakeApp();
  const realtime = fakeRealtime({ scenario: "quiet" });
  const srv = serve({ app, realtime, quiet: { firstMs: 250, nextMs: 250, asks: 2 } });
  try {
    const started = Date.now();
    const got = await twilioClient({ url: srv.url, token: "tok-q", WS, frames: 20 });
    assert.ok(got.closed, "the server ended the call");
    assert.ok(Date.now() - started < 8000, "well before any time cap");
    const end = app.log.find((x) => x.path === "/api/desk/call-end").body;
    assert.deepEqual(end.transcript.map((l) => l.text).slice(1), ["Are you still there?", "Are you still there?", "I can't hear anyone — feel free to call back any time."]);
    assert.equal(end.outcome, "done", "a hang-up, not a message to record");
    assert.equal(end.heard.nudges, 2);
    assert.ok(!end.transcript.some((l) => l.role === "caller"));
  } finally {
    srv.close();
    app.close();
    realtime.close();
  }
});

test("the caller talks over the goodbye: the hang-up is called off, and they are answered", async () => {
  // A Call with stand-in sockets, driven by hand.
  const sent = { twilio: [], ai: [] };
  const twilio = { on() {}, readyState: 1, send: (d) => sent.twilio.push(JSON.parse(d)), close() {} };
  const call = new Call({ twilio, openAI: async () => null, app: { post: async () => ({ ok: true }) }, quiet: { firstMs: 0, nextMs: 0, asks: 0 } });
  call.ai = { readyState: 1, send: (d) => sent.ai.push(JSON.parse(d)), close() {} };
  call.streamSid = "MZx";
  let finished = null;
  call.finish = async (why) => void (finished = why);
  // The desk said goodbye and ended the call in one turn: the "bye" mark is out, the close is under way.
  call.item = { id: "item_bye", startedAt: Date.now(), ms: 400 };
  call.unplayed = 3;
  call.spoke = true;
  await call.tool("end_call", "c1", "{}");
  assert.equal(call.pendingClose, "ended");
  assert.ok(sent.twilio.some((m) => m.event === "mark" && m.mark.name === "bye"));
  // …and the caller really speaks over it.
  call.turn = { overDesk: true, loud: 20, frames: 20, interrupted: false };
  call.interrupt();
  assert.equal(call.pendingClose, null, "the close is called off");
  assert.ok(sent.twilio.some((m) => m.event === "clear"), "the rest of the goodbye is cut");
  // Twilio echoes the cleared "bye" mark at once; the close's own timer comes due: neither hangs up.
  await call.onTwilio(JSON.stringify({ event: "mark", mark: { name: "bye" } }));
  await new Promise((r) => setTimeout(r, 3100));
  assert.equal(finished, null, "the line stayed open");
  // Their turn is in: it is answered.
  const before = sent.ai.filter((m) => m.type === "response.create").length;
  call.turnDone("item_caller");
  assert.equal(sent.ai.filter((m) => m.type === "response.create").length, before + 1);
  // A transfer under way is not called off by a word from the caller.
  call.spoke = true;
  call.responding = false;
  call.creating = 0;
  await call.tool("transfer_call", "c2", "{}");
  call.turn = { overDesk: true, loud: 20, frames: 20, interrupted: false };
  call.interrupt();
  assert.equal(call.pendingClose, "transfer");
  for (const t of call.timers) clearTimeout(t);
});

test("a question and end_call in one breath: the call is not ended on the answer — the desk waits for it", async () => {
  const sent = { twilio: [], ai: [] };
  const twilio = { on() {}, readyState: 1, send: (d) => sent.twilio.push(JSON.parse(d)), close() {} };
  const call = new Call({ twilio, openAI: async () => null, app: { post: async () => ({ ok: true }) }, quiet: { firstMs: 0, nextMs: 0, asks: 0 } });
  call.ai = { readyState: 1, send: (d) => sent.ai.push(JSON.parse(d)), close() {} };
  call.streamSid = "MZx";
  call.spoke = true;
  call.transcript.push({ role: "desk", text: "You're all set for Tuesday at ten. Is there anything else I can help you with?" });
  await call.tool("end_call", "c1", "{}");
  assert.equal(call.pendingClose, null, "the line stays open");
  assert.ok(!sent.twilio.some((m) => m.event === "mark" && m.mark.name === "bye"));
  const out = JSON.parse(sent.ai.find((m) => m.type === "conversation.item.create").item.output);
  assert.equal(out.ended, false);
  assert.ok(!sent.ai.some((m) => m.type === "response.create"), "and the desk says nothing more until they answer");
  // The caller answers; the desk says goodbye and ends the call: now it closes.
  call.transcript.push({ role: "caller", text: "No, that's everything." }, { role: "desk", text: "Thank you, Sam — have a great day!" });
  await call.tool("end_call", "c2", "{}");
  assert.equal(call.pendingClose, "ended");
  assert.ok(sent.twilio.some((m) => m.event === "mark" && m.mark.name === "bye"));
  // A question asked in an EARLIER turn does not hold a silent end_call back (the goodbye is asked for instead).
  const call2 = new Call({ twilio, openAI: async () => null, app: { post: async () => ({ ok: true }) }, quiet: { firstMs: 0, nextMs: 0, asks: 0 } });
  call2.ai = call.ai;
  call2.transcript.push({ role: "desk", text: "Is there anything else?" });
  call2.spoke = false;
  await call2.tool("end_call", "c3", "{}");
  assert.equal(call2.pendingClose, "ended");
  for (const t of [...call.timers, ...call2.timers]) clearTimeout(t);
});

test("the note-taker is told the company's languages: one is written in that language, several are named, and the way back says nothing", () => {
  const M = "gpt-4o-mini-transcribe";
  // The owner's call of 2026-11-22: English, with "Иди" in the transcript. An English desk's brief says so.
  assert.deepEqual(transcription({ transcribe: { languages: ["en"], prompt: "" } }), { model: M, language: "en" });
  assert.deepEqual(transcription({ transcribe: { languages: ["es"], prompt: "" } }), { model: M, language: "es" });
  // Two languages: this transcriber takes one `language` only, so none is forced — the line names them.
  assert.deepEqual(transcription({ transcribe: { languages: ["en", "es"], prompt: "The caller speaks English or Spanish." } }), { model: M, prompt: "The caller speaks English or Spanish." });
  // A language the app has no code for: the line alone.
  assert.deepEqual(transcription({ transcribe: { languages: [], prompt: "The caller speaks Hmong." } }), { model: M, prompt: "The caller speaks Hmong." });
  // The newer transcribers take a list.
  assert.deepEqual(transcription({ transcribe: { languages: ["en", "es"], prompt: "x" } }, { model: "gpt-transcribe" }), { model: "gpt-transcribe", languages: ["en", "es"] });
  assert.deepEqual(transcription({ transcribe: { languages: ["en"], prompt: "" } }, { model: "gpt-live-transcribe" }), { model: "gpt-live-transcribe", languages: ["en"] });
  // No brief of it (an older app, an outreach call), junk, or switched off: the model alone, as before.
  assert.deepEqual(transcription({}), { model: M });
  assert.deepEqual(transcription(null), { model: M });
  assert.deepEqual(transcription({ transcribe: "en" }), { model: M });
  assert.deepEqual(transcription({ transcribe: { languages: ["english", "EN", 7, "e"], prompt: 5 } }), { model: M }, "only two-letter codes are sent on");
  assert.deepEqual(transcription({ transcribe: { languages: ["en", "en"], prompt: "" } }), { model: M, language: "en" });
  assert.deepEqual(transcription({ transcribe: { languages: ["en"], prompt: "" } }, { hint: false }), { model: M });
  assert.equal(transcription({ transcribe: { languages: [], prompt: `a\n<b>${"x".repeat(400)}` } }).prompt.length, 200, "a prompt is one line, cut to size");
  assert.ok(!/[\n<>]/.test(transcription({ transcribe: { languages: [], prompt: "a\n<b> c" } }).prompt));
  // In the session, both shapes — and never in the session sent again after a refusal.
  const brief = { instructions: "x", transcribe: { languages: ["en"], prompt: "" } };
  assert.deepEqual(sessionUpdate(brief).session.audio.input.transcription, { model: M, language: "en" });
  assert.deepEqual(sessionUpdate(brief, "beta").session.input_audio_transcription, { model: M, language: "en" });
  assert.deepEqual(sessionUpdate(brief, "ga", { safe: true }).session.audio.input.transcription, { model: M });
  assert.deepEqual(sessionUpdate({ instructions: "x" }).session.audio.input.transcription, { model: M }, "a brief without it changes nothing");
});

test("a turn the transcriber could not write down still stands in the record, and the log says why once", async () => {
  const logs = [];
  const call = new Call({ twilio: { on() {}, send() {}, close() {}, readyState: 1 }, openAI: async () => null, app: { post: async () => ({ ok: true }) }, log: (m) => logs.push(m), quiet: { firstMs: 0, nextMs: 0, asks: 0 } });
  call.ai = { readyState: 1, send() {}, close() {} };
  await call.onOpenAI(JSON.stringify({ type: "conversation.item.input_audio_transcription.failed", item_id: "i1", error: { message: "language not supported" } }));
  await call.onOpenAI(JSON.stringify({ type: "conversation.item.input_audio_transcription.failed", item_id: "i2", error: { message: "language not supported" } }));
  await call.onOpenAI(JSON.stringify({ type: "conversation.item.input_audio_transcription.completed", item_id: "i3", transcript: "The floor replacement." }));
  assert.deepEqual(call.transcript, [{ role: "caller", text: UNWRITTEN }, { role: "caller", text: UNWRITTEN }, { role: "caller", text: "The floor replacement." }]);
  assert.equal(logs.filter((l) => /not written down/.test(l)).length, 1);
  assert.match(logs[0], /language not supported/);
  for (const t of call.timers ?? []) clearTimeout(t);
});
