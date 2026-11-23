// HOW A CALL LISTENS WHILE DETAILS ARE TAKEN — the owner's call of 2026-11-22 ("its not understanding address and
// dont want to lissten braking me up"): the desk answered inside the pauses of a dictated address, read "12103 202nd
// Street" back as "1210 3rd Avenue" five times, and threw away every short "No" said over it. Straight on the Call,
// no sockets:   cd voice && node --test test/listening.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { asksDetail, Call, claimsBooked, figures, LISTEN_EVENT, looksUnfinished, overDeskSays, roundHundredStreet, TURN, wrapsUp } from "../call.mjs";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function mk(app) {
  const sent = { ai: [], twilio: [] };
  const posts = [];
  const logs = [];
  const twilio = { on() {}, readyState: 1, send: (d) => sent.twilio.push(JSON.parse(d)), close() {} };
  const call = new Call({ twilio, openAI: async () => null, app: app ?? { post: async (path, body) => (posts.push({ path, body }), { ok: true }) }, log: (l) => logs.push(l), quiet: { firstMs: 0, nextMs: 0, asks: 0 } });
  call.ai = { readyState: 1, send: (d) => sent.ai.push(JSON.parse(d)), close() {} };
  call.streamSid = "MZx";
  call.token = "tok";
  call.brief = { instructions: "x", listen: { mode: "semantic", eagerness: "medium" }, transcribe: { languages: ["en"], prompt: "" } };
  const ev = (o) => call.onOpenAI(JSON.stringify(o));
  const desk = (text) => ev({ type: "response.output_audio_transcript.done", transcript: text });
  const turn = async (id) => {
    await ev({ type: "input_audio_buffer.speech_started" });
    await ev({ type: "input_audio_buffer.committed", item_id: id });
  };
  const wrote = (id, text) => ev({ type: "conversation.item.input_audio_transcription.completed", item_id: id, transcript: text });
  const kinds = () => sent.ai.map((m) => (m.type === "conversation.item.create" ? `item:${m.item.role ?? m.item.type}` : m.type));
  const done = () => { for (const t of call.timers) clearTimeout(t); };
  return { call, sent, posts, logs, ev, desk, turn, wrote, kinds, done };
}
const with_ = async (knobs, fn) => {
  const before = { ...TURN };
  Object.assign(TURN, knobs);
  try {
    await fn();
  } finally {
    Object.assign(TURN, before);
  }
};

test("what the desk asked for, and whether the answer is plainly a piece of it", () => {
  for (const q of ["What's the address for the job?", "And the ZIP code?", "What's the best number to reach you?", "Could you spell that for me?", "And your full name?", "Let's go piece by piece — just the house number?", "That's 14103 302nd Street Southeast — did I get that right?"]) assert.ok(asksDetail(q), q);
  for (const q of ["How can I help you?", "The quickest way to a real number is an estimate — shall I set one up?", "I have Tuesday at ten or Thursday at two; which is better?", "Is there anything else I can help you with?"]) assert.ok(!asksDetail(q), q);
  const A = "What's the address for the job?";
  const P = "What's your name and the best number to reach you?";
  assert.ok(looksUnfinished(A, "It's one-two-one-zero-three."), "a house number alone, to 'the address?'");
  assert.ok(looksUnfinished(A, "It's 12103."));
  assert.ok(looksUnfinished(A, "The house number is 12103."));
  assert.ok(!looksUnfinished(A, "It's 12103 202nd Street Southeast."));
  assert.ok(!looksUnfinished(A, "Two hundred second street southeast."));
  assert.ok(!looksUnfinished("Just the house number, one digit at a time?", "One two one zero three."), "asked for the number alone, the number is the answer");
  assert.ok(looksUnfinished(P, "It's four-two-five."), "three digits of a phone number");
  assert.ok(looksUnfinished(P, "It's four-two-five. 555"));
  assert.ok(!looksUnfinished(P, "It's 425-555-0142."));
  assert.ok(!looksUnfinished(P, "Tom Baker."));
  assert.ok(looksUnfinished("How can I help?", "We want to replace the carpet and"), "words that trail off");
  assert.ok(!looksUnfinished(A, "How much is it going to cost me?"));
  assert.ok(!looksUnfinished(A, ""));
});

test("a caller's words over the desk: words to answer, a nod to talk through, or noise", () => {
  for (const t of ["No.", "No. Wait.", "Hold on.", "The address is wrong.", "That's not right", "555", "wait"]) assert.equal(overDeskSays(t), "words", t);
  for (const t of ["Mm-hmm.", "Okay.", "Yeah, okay.", "Thank you.", "Yes.", "Bye."]) assert.equal(overDeskSays(t), "nod", t);
  // The owner's calls: a sound the transcriber made a word of.
  for (const t of ["", "Kindion.", "ChatGPT", "Иди"]) assert.equal(overDeskSays(t), "noise", t);
});

test("numbers as figures: a numbered street said in words, and digits said one at a time", () => {
  // The owner's own address, 12103 202nd St SE — and what the transcriber and the model made of it.
  assert.equal(figures("one two one zero three two hundred second street southeast"), "12103 202nd street southeast");
  assert.equal(figures("It's 12103 two hundred second street southeast, Snohomish, Washington 98296."), "It's 12103 202nd street southeast, Snohomish, Washington 98296.");
  assert.equal(figures("Three hundred Second Street Southeast."), "302nd Street Southeast.", "not \"300 Second Street\"");
  assert.equal(figures("Two hundred seconds."), "202nd.", "what the transcriber wrote for \"two hundred second\"");
  assert.equal(figures("The street is three hundred second, 302, Southeast."), "The street is 302nd, 302, Southeast.");
  for (const [said, n] of [["One sixty-fourth Street", "164th Street"], ["two hundred twenty-first place", "221st place"], ["two twelfth street", "212th street"], ["three oh second street", "302nd street"], ["one hundred and fifth street", "105th street"], ["nine hundredth street", "900th street"], ["Forty-fifth Avenue", "45th Avenue"], ["one hundred eleventh street", "111th street"]]) assert.equal(figures(said), n);
  // The hundreds in figures and the rest in a word — what the transcriber wrote on the owner's real call (read back as 200).
  assert.equal(figures("It's 12103 200 Second Street Southeast, Snohomish."), "It's 12103 202nd Street Southeast, Snohomish.");
  assert.equal(figures("12103 200 2nd St SE"), "12103 202nd St SE");
  assert.equal(figures("200 seconds."), "202nd.");
  assert.equal(figures("The street is 200 second, southeast."), "The street is 202nd, southeast.");
  assert.equal(figures("300 2nd Street Southeast"), "302nd Street Southeast");
  assert.equal(figures("100 twelfth Avenue"), "112th Avenue");
  assert.equal(figures("200th second street"), "202nd street");
  for (const t of ["200 second-hand chairs", "about 200 square feet", "wait 200 seconds please", "200 Street Southeast", "It's 200."]) assert.equal(figures(t), t, t);
  // Figures said one at a time are one number.
  assert.equal(figures("It's 1-4-1-0-3."), "It's 14103.");
  assert.equal(figures("It's one-four-one-zero-three."), "It's 14103.");
  assert.equal(figures("No, no, listen. The house number is one, four, one, zero, three."), "No, no, listen. The house number is 14103.");
  assert.equal(figures("It's four two five, five five five, zero one four two."), "It's 4255550142.");
  // Ordinary talk is left alone.
  for (const t of ["The first one works for me.", "Wait one second.", "Give me a second.", "The second floor, third room.", "I have two kids and one dog.", "About five hundred square feet, and three hundred square feet.", "425-555-0142", "Kent, Washington, 98042", ""]) assert.equal(figures(t), t);
});

test("while an address or a number is taken, a turn ends on a longer quiet — and the usual way comes back after", async () => {
  const c = mk();
  await c.desk("Great. What's the address for the job?");
  let ups = c.sent.ai.filter((m) => m.type === "session.update");
  assert.equal(ups.length, 1);
  assert.equal(ups[0].event_id, LISTEN_EVENT);
  assert.deepEqual(ups[0].session.audio.input.turn_detection, { type: "server_vad", threshold: 0.7, prefix_padding_ms: 300, silence_duration_ms: TURN.detailSilenceMs, create_response: false, interrupt_response: false });
  assert.deepEqual(ups[0].session.audio.input.transcription, { model: "gpt-4o-mini-transcribe", language: "en" }, "the rest of the input settings go with it, unchanged");
  assert.ok(!ups[0].session.audio.output && !ups[0].session.instructions && !ups[0].session.tools, "nothing else of the session is touched (a voice cannot change mid-call)");
  await c.desk("And the ZIP code?");
  assert.equal(c.sent.ai.filter((m) => m.type === "session.update").length, 1, "still taking details: not sent again");
  await c.desk("Thanks, Tom. Which day works better for you?");
  ups = c.sent.ai.filter((m) => m.type === "session.update");
  assert.equal(ups.length, 2);
  assert.deepEqual(ups[1].session.audio.input.turn_detection, { type: "semantic_vad", eagerness: "medium", create_response: false, interrupt_response: false });
  // An API that will not change it mid-call: the call keeps what it has, is not thrown back to the old settings, and does not ask again.
  await c.ev({ type: "error", error: { event_id: LISTEN_EVENT, message: "cannot update turn detection" } });
  assert.equal(c.call.fellBack, null);
  assert.equal(c.logs.filter((l) => /could not be changed mid-call/.test(l)).length, 1);
  await c.desk("What's the best number to reach you?");
  assert.equal(c.sent.ai.filter((m) => m.type === "session.update").length, 2);
  c.done();
});

test("an address is answered with its written version before the model: a second reading of the numbers", async () => {
  const c = mk();
  await c.desk("What's the address for the job?");
  await c.turn("i1");
  assert.ok(!c.kinds().includes("response.create"), "not answered before the words are written down");
  await c.wrote("i1", "It's 12103 202nd Street Southeast, Snohomish.");
  const k = c.kinds();
  assert.deepEqual(k.slice(-2), ["item:system", "response.create"]);
  const note = c.sent.ai.find((m) => m.type === "conversation.item.create" && m.item.role === "system");
  assert.match(note.item.content[0].text, /^NOTE-TAKER/);
  assert.match(note.item.content[0].text, /12103 202nd Street Southeast/);
  assert.ok(!/as figures/.test(note.item.content[0].text), "already in figures: said once");
  c.done();
  // Written in words, the note says it in figures too — "two hundred second street" must not become "200 Second Street".
  const d = mk();
  await d.desk("What's the address for the job?");
  await d.turn("i1");
  await d.wrote("i1", "It's one two one zero three two hundred second street southeast.");
  const words = d.sent.ai.find((m) => m.type === "conversation.item.create" && m.item.role === "system").item.content[0].text;
  assert.match(words, /wrote them down: "It's one two one zero three two hundred second street southeast\."/);
  assert.match(words, /with the numbers as figures: "It's 12103 202nd street southeast\."/);
  d.done();
});

test("…and when the written version never comes, the answer does not wait for it for long", async () => {
  await with_({ noteWaitMs: 80 }, async () => {
    const c = mk();
    await c.desk("What's the best number to reach you?");
    await c.turn("i1");
    assert.ok(!c.kinds().includes("response.create"));
    await wait(130);
    assert.ok(c.kinds().includes("response.create"));
    assert.ok(!c.kinds().includes("item:system"));
    c.done();
  });
});

test("half an address is waited on: the caller goes on, and both pieces are answered together", async () => {
  await with_({ moreMs: 150 }, async () => {
    const c = mk();
    await c.desk("What's the address for the job?");
    await c.turn("i1");
    await c.wrote("i1", "It's 12103.");
    assert.ok(!c.kinds().includes("response.create"), "a house number alone is not answered");
    await c.turn("i2"); // they go on: the street
    assert.equal(c.call.stats.continued, 1);
    await c.wrote("i2", "202nd Street Southeast.");
    assert.deepEqual(c.kinds().slice(-2), ["item:system", "response.create"]);
    const note = c.sent.ai.filter((m) => m.type === "conversation.item.create" && m.item.role === "system").pop();
    assert.match(note.item.content[0].text, /It's 12103\. 202nd Street Southeast\./);
    assert.equal(c.sent.ai.filter((m) => m.type === "response.create").length, 1, "one answer, to the whole address");
    c.done();
    // Nobody goes on: after a moment the desk answers what it has (it asks for the rest).
    const d = mk();
    await d.desk("What's the address for the job?");
    await d.turn("j1");
    await d.wrote("j1", "It's 12103.");
    assert.ok(!d.kinds().includes("response.create"));
    await wait(220);
    assert.ok(d.kinds().includes("response.create"));
    d.done();
  });
});

test("numbers written down after the answer began are still shown to the model, for the next turn", async () => {
  const c = mk();
  await c.desk("Sure — go ahead.");
  await c.turn("i1");
  assert.deepEqual(c.kinds().slice(-1), ["response.create"], "not a detail turn: answered at once");
  await c.wrote("i1", "My number is 425-555-0142.");
  assert.deepEqual(c.kinds().slice(-1), ["item:system"]);
  const d = mk();
  await d.desk("Sure — go ahead.");
  await d.turn("i1");
  await d.wrote("i1", "Yes please, that would be great.");
  assert.ok(!d.kinds().includes("item:system"), "plain talk gets no note");
  c.done();
  d.done();
});

test("a short 'No' over the desk is no longer thrown away: the desk stops and answers it", async () => {
  const over = async (text) => {
    const c = mk();
    c.call.unplayed = 3; // the desk is speaking
    c.call.item = { id: "it_desk", startedAt: Date.now() - 600, ms: 4000 };
    c.call.responding = true;
    await c.turn("i_over");
    assert.equal(c.kinds().length, 0, "not loud or long enough to stop the desk at once — and nothing is decided yet");
    await c.wrote("i_over", text);
    return c;
  };
  const no = await over("No.");
  assert.ok(no.sent.ai.some((m) => m.type === "conversation.item.truncate" && m.item_id === "it_desk"), "the desk is stopped where it was");
  assert.ok(no.sent.twilio.some((m) => m.event === "clear"));
  assert.ok(no.sent.ai.some((m) => m.type === "response.cancel"));
  assert.ok(!no.sent.ai.some((m) => m.type === "conversation.item.delete"), "the words stay in the conversation");
  await no.ev({ type: "response.done", response: { status: "cancelled" } });
  assert.ok(no.kinds().includes("response.create"), "and they are answered");
  assert.equal(no.call.stats.late, 1);
  assert.equal(no.call.stats.ignored, 0);
  no.done();
  const nod = await over("Mm-hmm.");
  assert.equal(nod.kinds().length, 0, "a nod: the desk goes on, the nod stays");
  assert.equal(nod.sent.twilio.filter((m) => m.event === "clear").length, 0);
  nod.done();
  const noise = await over("Kindion.");
  assert.deepEqual(noise.sent.ai, [{ type: "conversation.item.delete", item_id: "i_over" }], "a sound the transcriber made a word of is taken out, as before");
  noise.done();
  const silent = await over("");
  assert.deepEqual(silent.sent.ai, [{ type: "conversation.item.delete", item_id: "i_over" }]);
  silent.done();
});

test("…a sound whose written version never comes is taken out after a moment", async () => {
  await with_({ overWaitMs: 80 }, async () => {
    const c = mk();
    c.call.unplayed = 3;
    c.call.item = { id: "it_desk", startedAt: Date.now() - 600, ms: 4000 };
    await c.turn("i_over");
    assert.equal(c.kinds().length, 0);
    await wait(130);
    assert.deepEqual(c.sent.ai, [{ type: "conversation.item.delete", item_id: "i_over" }]);
    c.done();
  });
});

test("a call that answered into the caller's pause waits longer from then on", async () => {
  await with_({ holdStepMs: 90 }, async () => {
    const c = mk();
    await c.desk("How can I help you?");
    await c.turn("i1");
    assert.equal(c.sent.ai.filter((m) => m.type === "response.create").length, 1, "the first turn is answered at once");
    await c.turn("i2"); // …but they were not finished: they go on while the answer is being made
    assert.equal(c.call.cutShort, 1);
    assert.ok(c.call.hold, "the next answer is held");
    await c.ev({ type: "response.created" });
    await c.ev({ type: "response.done", response: { status: "completed" } });
    await wait(140);
    assert.equal(c.call.hold, null);
    c.done();
  });
});

test("times were offered and nothing was booked: the desk cannot end the call on 'you're all set' — once", async () => {
  const posts = [];
  const app = { post: async (path, body) => (posts.push({ path, body }), path === "/api/desk/open-times" ? { ok: true, times: [{ id: "t1", label: "Tuesday 10 AM" }], note: "" } : { ok: true, appointmentId: "a1", when: "Tuesday 10 AM", serviceLabel: "Estimate" }) };
  const c = mk(app);
  await c.call.tool("open_times", "c1", "{}");
  await c.call.tool("end_call", "c2", "{}");
  const out = JSON.parse(c.sent.ai.filter((m) => m.type === "conversation.item.create").pop().item.output);
  assert.equal(out.ended, false);
  assert.match(out.say, /book_visit was never called/);
  assert.equal(c.call.pendingClose, null);
  await c.call.tool("end_call", "c3", "{}");
  assert.equal(c.call.pendingClose, "ended", "asked again, it ends (the caller did not want a time after all)");
  c.done();
  // A visit booked, a message taken, or no times ever offered: the call ends as asked.
  const d = mk(app);
  await d.call.tool("end_call", "c1", "{}");
  assert.equal(d.call.pendingClose, "ended");
  d.done();
});

test("a visit is not booked without the job's address the first time it is tried", async () => {
  const posts = [];
  const app = { post: async (path, body) => (posts.push({ path, body }), { ok: true, appointmentId: "a1", when: "Tuesday 10 AM", serviceLabel: "Estimate" }) };
  const c = mk(app);
  await c.call.tool("book_visit", "c1", JSON.stringify({ time_id: "t1", name: "Tom Baker", phone: "425-555-0142" }));
  assert.equal(posts.length, 0, "the app is not asked");
  assert.match(JSON.parse(c.sent.ai.find((m) => m.type === "conversation.item.create").item.output).error, /address of the job is missing/);
  assert.equal(c.call.booked, null);
  await c.call.tool("book_visit", "c2", JSON.stringify({ time_id: "t1", name: "Tom Baker", phone: "425-555-0142", address: "12103 202nd St SE, Snohomish, WA 98296" }));
  assert.equal(posts[0].path, "/api/desk/book");
  assert.ok(c.call.booked);
  // No time, or a phone number where the name goes: sent back, the app not asked.
  const e = mk(app);
  posts.length = 0;
  await e.call.tool("book_visit", "c1", JSON.stringify({ name: "Tom Baker", phone: "425-555-0142", address: "12 Oak St" }));
  assert.match(JSON.parse(e.sent.ai.filter((m) => m.type === "conversation.item.create").pop().item.output).error, /time_id is missing/);
  await e.call.tool("book_visit", "c2", JSON.stringify({ time_id: "t1", name: "425-555-0142", phone: "425-555-0142", address: "12 Oak St" }));
  assert.match(JSON.parse(e.sent.ai.filter((m) => m.type === "conversation.item.create").pop().item.output).error, /caller's name is missing/);
  assert.equal(posts.length, 0);
  await e.call.tool("book_visit", "c3", JSON.stringify({ time_id: "t1", name: "Tom Baker", phone: "425-555-0142", address: "12 Oak St" }));
  assert.equal(posts.length, 1);
  e.done();
  // Tried again without one (a showroom visit): it goes through.
  const d = mk(app);
  posts.length = 0;
  await d.call.tool("book_visit", "c1", JSON.stringify({ time_id: "t1", name: "Tom", phone: "1" }));
  await d.call.tool("book_visit", "c2", JSON.stringify({ time_id: "t1", name: "Tom", phone: "1" }));
  assert.equal(posts.length, 1);
  c.done();
  d.done();
});

test("'the visit is set' with nothing booked: the desk is told at once, and books it", async () => {
  for (const t of ["Great. Here's what we have: the visit is set for Tuesday at 10 AM. The team has it.", "You're all set, Tom.", "So we have your appointment for Tuesday, November 24, at 10 AM.", "I've booked the estimate for Thursday.", "The team will be there at ten.", "Your estimate is confirmed for Tuesday.", "You’re booked for Tuesday at ten."]) assert.ok(claimsBooked(t), t);
  for (const t of ["I can get that booked for you — which day works?", "Let's get you on the calendar.", "Would you like to set up a time?", "I have Tuesday at ten or Thursday at two.", "Once it's booked, the team will call ahead.", "Is the address all set?", ""]) assert.ok(!claimsBooked(t), t);
  const app = { post: async (path) => (path === "/api/desk/open-times" ? { ok: true, times: [{ id: "t1", label: "Tuesday 10 AM" }], note: "" } : { ok: true, appointmentId: "a1", when: "Tuesday 10 AM", serviceLabel: "Estimate" }) };
  const c = mk(app);
  await c.call.tool("open_times", "c1", "{}");
  c.sent.ai.length = 0;
  await c.ev({ type: "response.created" });
  await c.desk("Great. The visit is set for Tuesday at 10 AM — the team has it. Is there anything else?");
  await c.ev({ type: "response.done", response: { status: "completed" } });
  assert.deepEqual(c.kinds(), ["item:system", "response.create"]);
  assert.match(c.sent.ai[0].item.content[0].text, /nothing is booked: book_visit has not answered/);
  assert.match(c.sent.ai[0].item.content[0].text, /ask for whichever you do not have, then call book_visit/);
  // Winding up with a chosen time unbooked ("We'll book the visit for Tuesday. Is there anything else?") is the same slip.
  assert.ok(wrapsUp("Is there anything else I can help you with?") && !wrapsUp("What kind of flooring?"));
  const w = mk(app);
  await w.call.tool("open_times", "c1", "{}");
  w.sent.ai.length = 0;
  await w.ev({ type: "response.created" });
  await w.desk("We'll book the visit for Tuesday at 10 AM. Is there anything else I can help you with?");
  await w.ev({ type: "response.done", response: { status: "completed" } });
  assert.deepEqual(w.kinds(), ["item:system", "response.create"]);
  w.done();
  // Said and booked in the same turn: nothing to put right.
  const d = mk(app);
  await d.call.tool("open_times", "c1", "{}");
  d.sent.ai.length = 0;
  await d.ev({ type: "response.created" });
  await d.desk("You're booked for Tuesday at 10 AM.");
  await d.ev({ type: "response.function_call_arguments.done", name: "book_visit", call_id: "c2", arguments: JSON.stringify({ time_id: "t1", name: "Tom", phone: "1", address: "12 Oak St" }) });
  await d.ev({ type: "response.done", response: { status: "completed" } });
  assert.ok(!d.kinds().includes("item:system"));
  // No times were ever offered (a message call: "you're all set, the team will call you"): left alone. And never more than twice.
  const e = mk(app);
  await e.ev({ type: "response.created" });
  await e.desk("You're all set — the team will call you back today.");
  await e.ev({ type: "response.done", response: { status: "completed" } });
  assert.ok(!e.kinds().includes("item:system"));
  for (let i = 0; i < 4; i++) {
    await c.ev({ type: "response.created" });
    await c.desk("You're all set for Tuesday.");
    await c.ev({ type: "response.done", response: { status: "completed" } });
  }
  assert.equal(c.sent.ai.filter((m) => m.type === "conversation.item.create" && m.item.role === "system").length, 2);
  c.done();
  d.done();
  e.done();
});


test("a street written down as a round hundred is asked about before it is said back — 200th may be 202nd", async () => {
  assert.equal(roundHundredStreet("It's 12103 200th Street Southeast"), 200);
  assert.equal(roundHundredStreet("14103 300 Street SE"), 300);
  assert.equal(roundHundredStreet("12103 202nd Street Southeast"), 0);
  assert.equal(roundHundredStreet("about 200 square feet"), 0);
  assert.equal(roundHundredStreet("1200th Street"), 0);
  // The owner's real call: the transcriber wrote his "two hundred second" as "200th".
  const c = mk();
  await c.desk("What's the address for the job?");
  await c.turn("i1");
  await c.wrote("i1", "It's 12103 200th Street Southeast, Snohomish.");
  const note = c.sent.ai.find((m) => m.type === "conversation.item.create" && m.item.role === "system").item.content[0].text;
  assert.match(note, /CAREFUL — "200th" is how "two hundred second" \(202nd\) is often written down by mistake/);
  assert.match(note, /Do not say this street back yet\. Ask which it is, once: "Is that two-zero-zero, or two-zero-two\?"/);
  // Asked once: the same street written the same way again carries no second warning.
  await c.ev({ type: "response.created" });
  await c.desk("Is that two-zero-zero, or two-zero-two?");
  await c.ev({ type: "response.done", response: { status: "completed" } });
  assert.ok(asksDetail("Is that two-zero-zero, or two-zero-two?"), "digits are coming back: the answer is waited for like any detail");
  await c.turn("i2");
  await c.wrote("i2", "It's 200th Street.");
  const notes = c.sent.ai.filter((m) => m.type === "conversation.item.create" && m.item.role === "system").map((m) => m.item.content[0].text);
  assert.equal(notes.length, 2);
  assert.ok(!/CAREFUL/.test(notes[1]));
  c.done();
  // A street that is not a round hundred gets no warning.
  const d = mk();
  await d.desk("What's the address for the job?");
  await d.turn("i1");
  await d.wrote("i1", "12103 two hundred second street southeast");
  assert.ok(!/CAREFUL/.test(d.sent.ai.find((m) => m.type === "conversation.item.create" && m.item.role === "system").item.content[0].text));
  d.done();
});
