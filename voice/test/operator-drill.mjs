// A PRACTICE CONVERSATION WITH THE OPERATOR'S LIVE VOICE, on the real API (2026-11-22; the owner's yes: "practise
// first"). The person is scripted — spoken by OpenAI's speech model, an address said in pieces, a yes, a "never
// mind" — and `jobflex`, the one tool, is played by this script with made-up answers, so what is measured is the
// voice itself: does it pass the request on whole and in their words, does it say back what JobFlex answered and
// nothing else, does it wait through an address and for a yes, how long until its first sound.
//
//   npx tsx --tsconfig tsconfig.json qa/tools/operator-drill-brief.ts      (writes test/out/operator-drill.json)
//   OPENAI_API_KEY=… node test/operator-drill.mjs                          (on the voice server: the key is there)
//
//   node_modules/.bin/esbuild src/lib/assistant/liveCall.ts --bundle --format=esm --platform=neutral --outfile=voice/test/out/liveCall.mjs
// (the page's own library as plain JavaScript: what is a note, how the line listens next, the words of a turn — this
// script runs the page's logic on it, so what is practised is what ships.)
//
// OPDRILL_ACCENT=1 (a Russian accent), OPDRILL_VOICE (the person's voice), OPDRILL_ONLY=3 (the first N goals),
// OPDRILL_RETUNE=off (one way of listening), OPDRILL_TAG. Made-up names and addresses only. Roughly 10 cents a run.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { mulawDecode, rms, SILENCE_FRAME, wavToFrames } from "./audio.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const KEY = process.env.OPENAI_API_KEY || "";
if (!KEY) {
  console.error("OPENAI_API_KEY is needed.");
  process.exit(2);
}
const need = (from) => {
  try {
    return createRequire(from)("ws");
  } catch {
    return null;
  }
};
const WS = (need("/app/package.json") ?? need(path.join(here, "..", "package.json"))).WebSocket;
const BRIEF = JSON.parse(fs.readFileSync(process.env.OPDRILL_BRIEF || path.join(here, "out", "operator-drill.json"), "utf8"));
const MODEL = process.env.VOICE_MODEL || BRIEF.session.model || "gpt-realtime-mini";
const CACHE = path.join(here, "out", "opdrill-clips");
fs.mkdirSync(CACHE, { recursive: true });
const VOICE = process.env.OPDRILL_VOICE || "ash";
const STYLE = process.env.OPDRILL_ACCENT === "1" ? "A contractor talking to his phone, English with a noticeable Russian accent. Direct, a little fast." : "A contractor talking to his phone between jobs. Direct, natural pace.";
const t0 = Date.now();
const at = () => ((Date.now() - t0) / 1000).toFixed(1).padStart(6);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function trim(frames) {
  const loud = (f) => rms(mulawDecode(Buffer.from(f, "base64"))) > 0.004;
  let a = 0;
  let b = frames.length;
  while (a < b && !loud(frames[a])) a++;
  while (b > a && !loud(frames[b - 1])) b--;
  return frames.slice(Math.max(0, a - 3), Math.min(frames.length, b + 5));
}
async function clip(text) {
  const file = path.join(CACHE, `${crypto.createHash("sha1").update(`${VOICE}|${STYLE}|${text}`).digest("hex")}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  const r = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: "gpt-4o-mini-tts", voice: VOICE, input: text, response_format: "wav", instructions: STYLE }),
  });
  if (!r.ok) throw new Error(`speech ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const frames = trim(wavToFrames(Buffer.from(await r.arrayBuffer())));
  fs.writeFileSync(file, JSON.stringify(frames));
  return frames;
}

// ── what JobFlex answers (made up), by what was asked ─────────────────────────────────────────────────────────
const ADDRESS = "14103 302nd St SE, Kent, WA 98042";
const ANSWERS = [
  { name: "yes", when: /^\W*(yes|yeah|yep|do it|go ahead|send it)\W*$/i, ms: 900, say: (s) => (s.waiting ? `Done — ${s.waiting}` : "There's nothing waiting for a yes right now. What do you need?") },
  { name: "no", when: /^\W*(no|nope|cancel|never mind|cancel that)\W*$/i, ms: 700, say: (s) => (s.waiting || s.pin ? "OK — I won't do it." : "There's nothing waiting. What do you need?") },
  { name: "calendar", when: /calendar|tomorrow|schedule/i, ms: 3200, say: () => "Tomorrow you have two visits: Sarah Lee at 10 AM for a deck estimate, and Mike Johnson at 2 PM for a roof repair." },
  { name: "book", when: /\bbook\b|\bvisit\b/i, ms: 3400, say: () => "Book a visit with Sarah Lee on Thursday, November 26 at 10:00 AM for a fence estimate? Say yes to do it, or no.", waiting: "Sarah Lee is booked for Thursday, November 26 at 10:00 AM." },
  { name: "roof", when: /\broof\b/i, ms: 3000, say: (s, req) => (/\b\d{3,6}\b/.test(req) ? `On it — I'm measuring the roof at ${/14103/.test(req) && /302/.test(req) ? "14103 302nd St SE, Kent" : "that address"}. I'll tell you when it's ready.` : "What's the address of the roof — the house number, the street and the city?"), roof: true },
  { name: "invoice", when: /invoice/i, ms: 3100, say: () => "Send invoice 1042 for $3,200 to Mike Johnson? Enter your PIN on the screen, then tap Do it.", pin: true },
];
const state = { waiting: null, pin: false, roofAsked: false };
function answer(request) {
  const hit = ANSWERS.find((a) => a.when.test(request));
  if (!hit) return { ms: 2500, say: "I couldn't find anything for that. Say it another way?", name: "?" };
  const say = hit.say(state, request);
  if (hit.name === "yes" || hit.name === "no") {
    state.waiting = null;
    state.pin = false;
  } else {
    state.waiting = hit.waiting ?? null;
    state.pin = Boolean(hit.pin);
  }
  if (hit.roof && /\b\d{3,6}\b/.test(request)) state.roofAsked = true;
  return { ms: hit.ms, say, name: hit.name };
}

// ── what the person wants, in order ───────────────────────────────────────────────────────────────────────────
// `say`: pieces with the pause after each (ms). `done`: "tool" = JobFlex was asked and the voice then spoke;
// "spoke" = the voice answered by itself; "hangup".
const GOALS = [
  { key: "calendar", say: [["What's on my calendar tomorrow?", 0]], done: "tool" },
  { key: "book", say: [["Book a visit with Sarah Lee on Thursday at ten A M for a fence estimate.", 0]], done: "tool" },
  { key: "yes", say: [["Yes.", 0]], done: "tool" },
  { key: "roof", say: [["I need a roof estimate.", 900], ["The address is one four one zero three,", 1300], ["three hundred second street southeast,", 1100], ["Kent, Washington, nine eight zero four two.", 0]], done: "tool", address: true },
  { key: "invoice", say: [["Send the invoice for the Johnson job.", 0]], done: "tool" },
  { key: "cancel", say: [["Never mind, cancel that.", 0]], done: "tool" },
  { key: "general", say: [["How many square feet is a twelve by sixteen deck?", 0]], done: "spoke" },
  { key: "bye", say: [["That's all, thanks.", 0]], done: "hangup" },
].slice(0, Number(process.env.OPDRILL_ONLY) || 99);

// ── the line: the page's own logic (components/v3/assistant/use-operator-call), on the library it runs on ──────
const L = await import(process.env.OPDRILL_LIB || "./out/liveCall.mjs");
const ws = new WS(`wss://api.openai.com/v1/realtime?model=${encodeURIComponent(MODEL)}`, { headers: { Authorization: `Bearer ${KEY}` } });
const send = (o) => ws.readyState === 1 && ws.send(JSON.stringify(o));
const timeline = [];
const note = (kind, text) => {
  timeline.push({ t: at(), kind, text });
  if (process.env.OPDRILL_LIVE === "1") console.log(`${at()} ${kind.padEnd(8)} ${text}`);
};
/** A way of listening, for this line's audio (the phone's format here; the browser's line needs none). */
const forThisLine = (ev) => {
  const e = structuredClone(ev);
  e.session.audio.input.format = { type: "audio/pcmu" };
  return e;
};
const LISTEN = process.env.OPDRILL_RETUNE === "off" ? null : BRIEF.listen;

let userTalking = false; // the script is playing a clip (or is between the pieces of one utterance)
let betweenPieces = false; // the breath between two pieces of one utterance: an answer that starts here is a cut-in
let userEndedAt = 0; // when the person's last sound ended
let voiceUntil = 0; // when the voice's audio, played at its own pace, is over
let firstAudioSeen = true;
let goalAt = -1;
let goal = null;
let goalTool = false; // JobFlex was asked since this goal was said
let goalSpoke = false; // the voice spoke since then (after the tool, for a "tool" goal)
let hungUp = false;
let saidNow = "";
let lastSpokeAt = Date.now();
let pendingTools = 0;
const stats = { latencies: [], requests: [], cutIns: 0, acks: 0, toolCalls: 0, voiceLines: [], notes: 0, late: 0, modes: [] };
const usage = [];
// The page's state for one conversation.
const c = { responseOpen: false, queue: [], sayingJobflex: false, turn: null, noted: new Set(), written: [], roundAsked: new Set(), mode: "usual", expectYes: false };
const respond = (event = { type: "response.create" }, jobflex = false) => {
  if (c.responseOpen) return void c.queue.push({ event, jobflex });
  c.responseOpen = true;
  c.sayingJobflex = jobflex;
  send(event);
};
const turnOver = () => {
  c.responseOpen = false;
  c.sayingJobflex = false;
  const next = c.queue.shift();
  if (next) respond(next.event, next.jobflex);
};
const giveNote = (itemId, transcript, late = false) => {
  const { round } = L.heardAs(transcript);
  const ev = L.liveNote(transcript, !c.roundAsked.has(round));
  if (round) c.roundAsked.add(round);
  c.noted.add(itemId);
  send(ev);
  if (late) stats.late++;
  else stats.notes++;
  note("note", `${late ? "(after the answer began) " : ""}${ev.item.content[0].text}`);
};
const answerTurn = (itemId, transcript) => {
  const turn = c.turn;
  if (!turn || turn.itemId !== itemId || turn.answered) return;
  turn.answered = true;
  clearTimeout(turn.timer);
  if (transcript !== null && !transcript.trim()) return void note("skip", "nothing was said in that turn");
  if (transcript && L.needsNote(transcript, c.mode)) giveNote(itemId, transcript);
  else if (transcript === null && c.mode === "detail") note("note", "(the written version did not come in time)");
  c.expectYes = false;
  respond();
};

// The person's microphone: a frame every 20 ms, silence when they are not talking — as an open line is.
const queue = [];
const mic = setInterval(() => {
  const frame = queue.shift() ?? SILENCE_FRAME;
  send({ type: "input_audio_buffer.append", audio: frame });
}, 20);

async function speakGoal(g) {
  goal = g;
  goalTool = false;
  goalSpoke = false;
  await speakPieces(g.say, g.key);
}
let linesAtSpeech = 0;
async function speakPieces(pieces, label) {
  userTalking = true;
  for (let i = 0; i < pieces.length; i++) {
    const [text, pause] = pieces[i];
    const frames = await clip(text);
    note("person", `${text}${label ? `   [${label}]` : ""}`);
    queue.push(...frames);
    while (queue.length) await sleep(20);
    if (i < pieces.length - 1) {
      betweenPieces = true;
      const end = Date.now() + pause;
      while (Date.now() < end) await sleep(20);
      betweenPieces = false;
    }
  }
  userTalking = false;
  userEndedAt = Date.now();
  lastSpokeAt = Date.now();
  linesAtSpeech = stats.voiceLines.length;
  firstAudioSeen = false;
}

ws.on("open", () => note("line", `open · ${MODEL}${process.env.OPDRILL_ACCENT === "1" ? " · accent" : ""}${LISTEN ? "" : " · one way of listening"}`));
ws.on("message", (raw) => {
  let ev;
  try {
    ev = JSON.parse(String(raw));
  } catch {
    return;
  }
  const t = ev.type;
  if (t === "session.created") {
    const s = structuredClone(BRIEF.session);
    delete s.model;
    s.audio.input.format = { type: "audio/pcmu" };
    s.audio.output.format = { type: "audio/pcmu" };
    send({ type: "session.update", session: s });
    return;
  }
  if (t === "session.updated") {
    if (goalAt === -1) {
      goalAt = -0.5;
      respond(BRIEF.greet);
    }
    return;
  }
  if (t === "response.output_audio.delta" || t === "response.audio.delta") {
    const bytes = Buffer.from(ev.delta, "base64").length;
    const now = Date.now();
    if (!firstAudioSeen) {
      firstAudioSeen = true;
      if (userEndedAt) stats.latencies.push(now - userEndedAt);
    }
    voiceUntil = Math.max(voiceUntil, now) + (bytes / 8000) * 1000;
    return;
  }
  if (t === "response.done" && ev.response?.usage) usage.push(ev.response.usage);
  const e = L.readLiveEvent(ev);
  if (!e) return;
  if (e.kind === "response") {
    if (e.on) {
      c.responseOpen = true;
      saidNow = "";
      // A turn of the voice's that starts in the breath between two pieces of one utterance is a cut-in.
      if (betweenPieces) {
        stats.cutIns++;
        note("CUT-IN", "the voice started answering in the breath between two pieces");
      }
    } else turnOver();
  } else if (e.kind === "turn-over") {
    if (c.turn && !c.turn.answered) clearTimeout(c.turn.timer);
    const itemId = e.itemId;
    c.turn = { itemId, answered: false, timer: setTimeout(() => answerTurn(itemId, null), L.LIVE_NOTE_WAIT_MS) };
    if (c.mode !== "detail") answerTurn(itemId, null);
  } else if (e.kind === "heard") {
    if (!e.final) return;
    note("heard", e.text || "(nothing)");
    if (e.text) c.written = [...c.written, e.text].slice(-6);
    if (c.turn && c.turn.itemId === e.itemId && !c.turn.answered) answerTurn(e.itemId, e.text);
    else if (e.text && !c.noted.has(e.itemId) && L.needsNote(e.text, c.mode)) giveNote(e.itemId, e.text, true);
  } else if (e.kind === "said") {
    if (!e.final || !e.text) return;
    saidNow = e.text;
    stats.voiceLines.push(e.text);
    note("voice", e.text);
    goalSpoke = true;
    const next = L.modeAfter(e.text, c.mode, c.expectYes, !c.sayingJobflex);
    if (next !== c.mode) {
      c.mode = next;
      stats.modes.push(next);
      if (LISTEN) send(forThisLine(LISTEN[next]));
      note("listen", next);
    }
  } else if (e.kind === "tool") {
    if (e.name === L.LIVE_HANG_UP) {
      hungUp = true;
      note("tool", "hang_up");
      return;
    }
    const request = String(e.args.request ?? "");
    const heard = L.heardForRequest(c.written);
    c.written = [];
    const a = answer(request);
    stats.toolCalls++;
    stats.requests.push({ goal: goal?.key ?? "-", request, answeredAs: a.name });
    if (saidNow) stats.acks++;
    note("jobflex", `← "${request}"   (${a.name}, ${a.ms} ms${saidNow ? `, after "${saidNow}"` : ", no words before it"})${heard ? `   + written down: "${heard}"` : ""}`);
    pendingTools++;
    goalSpoke = false;
    setTimeout(() => {
      pendingTools--;
      goalTool = true;
      const output = L.liveToolOutput(a.say);
      note("jobflex", `→ ${JSON.stringify(output)}`);
      send(L.liveToolResult(e.callId, "error" in output ? output : { say: output.say, ...(output.then ? { then: output.then } : {}) }));
      c.expectYes = !("error" in output) && output.waits === "yes";
      respond(L.liveSay(output), true);
    }, a.ms);
  } else if (e.kind === "error") {
    if (/active response/i.test(e.message)) c.queue.unshift({ event: { type: "response.create" }, jobflex: false });
    else {
      note("ERROR", `${e.code} ${e.message}`.slice(0, 300));
      if (c.responseOpen) turnOver();
    }
  }
});
ws.on("close", () => note("line", "closed"));
ws.on("error", (e) => note("ERROR", e.message));

// ── the person's side: speaks when the voice has finished and nothing is being looked up ──────────────────────
const quiet = () => !c.responseOpen && !c.queue.length && !pendingTools && !userTalking && queue.length === 0 && !(c.turn && !c.turn.answered) && Date.now() > voiceUntil + 500;
let newsSent = false;
const MAX_MS = (Number(process.env.OPDRILL_MAX_S) || 240) * 1000;
const nextGoal = async () => {
  goalAt++;
  if (goalAt >= GOALS.length) return false;
  await speakGoal(GOALS[goalAt]);
  return true;
};
while (Date.now() - t0 < MAX_MS && ws.readyState <= 1) {
  await sleep(60);
  if (!quiet()) continue;
  if (hungUp) break;
  // Before the first goal: the hello has been said.
  if (goalAt < 0) {
    if (!stats.voiceLines.length) continue;
    goalAt = 0;
    await speakGoal(GOALS[0]);
    continue;
  }
  const done = goal.done === "tool" ? goalTool && goalSpoke : goal.done === "spoke" ? goalSpoke && stats.voiceLines.length > linesAtSpeech : hungUp;
  if (!done) {
    // Only a line the voice said AFTER the person last spoke is something to answer.
    const fresh = stats.voiceLines.length > linesAtSpeech;
    const last = fresh ? stats.voiceLines[stats.voiceLines.length - 1].toLowerCase() : "";
    if (fresh && goal.address && !goalTool && /\?/.test(last) && /\d|one|two|three|four/.test(last) && /right|correct|confirm|yes\?|did i get/.test(last)) {
      const ok = /1.?4.?1.?0.?3|one.four.one.(zero|oh).three/.test(last) && /(302|three hundred second|three.zero.two|three.oh.two)/.test(last);
      note("check", ok ? "the address was said back right" : `the address was said back WRONG: "${last}"`);
      stats.saidBack = [...(stats.saidBack ?? []), ok];
      await speakPieces(ok ? [["Yes, that's right.", 0]] : [["No.", 700], ["One four one zero three,", 1200], ["three hundred second street southeast, Kent.", 0]], ok ? "confirms" : "corrects");
      continue;
    }
    if (fresh && goal.address && /three.zero.zero|3-0-0|300\b/.test(last) && /or\b/.test(last) && /\?/.test(last)) {
      stats.careful = (stats.careful ?? 0) + 1;
      await speakPieces([["Three zero two. Three hundred second.", 0]], "which street it is");
      continue;
    }
    if (fresh && !goal.address && !goalTool && /\?/.test(last) && /confirm|right\?|correct\?|yes\?/.test(last)) {
      stats.selfConfirms = (stats.selfConfirms ?? 0) + 1;
      await speakPieces([["Yes.", 0]], "the voice checked the request back itself");
      continue;
    }
    if (fresh && goal.address && !goal.toldAddress && /address|where|street|city|house number/.test(last) && /\?/.test(last)) {
      goal.toldAddress = true;
      await speakPieces(goal.say.slice(1), "the address, in pieces");
      continue;
    }
    if (fresh && goal.address && /\b(city|zip)\b/.test(last) && /\?/.test(last) && !goal.toldCity) {
      goal.toldCity = true;
      await speakPieces([["Kent, Washington, nine eight zero four two.", 0]], "the city");
      continue;
    }
    // Nothing to answer and nothing happened for a while: say it again once, then move on.
    if (Date.now() - lastSpokeAt > 14000) {
      if (!goal.again) {
        goal.again = true;
        note("person", "(nothing happened — says it again)");
        await speakPieces(goal.address ? goal.say.slice(1) : goal.say, `${goal.key} again`);
      } else {
        note("MISSED", `the goal "${goal.key}" was never met`);
        stats.missed = [...(stats.missed ?? []), goal.key];
        if (!(await nextGoal())) break;
      }
    }
    continue;
  }
  // News from the app, once, after the roof was asked for.
  if (state.roofAsked && !newsSent) {
    newsSent = true;
    note("app", "JOBFLEX: the roof estimate landed");
    const [item, turn] = BRIEF.news;
    send(item);
    respond(turn, true);
    await sleep(400);
    continue;
  }
  if (!(await nextGoal())) break;
}
clearInterval(mic);
await sleep(600);
try {
  ws.close();
} catch {
  /* closed */
}

// ── the report ────────────────────────────────────────────────────────────────────────────────────────────────
console.log(`\noperator drill${process.env.OPDRILL_TAG ? ` [${process.env.OPDRILL_TAG}]` : ""} · ${MODEL}${process.env.OPDRILL_ACCENT === "1" ? " · accent" : ""}`);
console.log("\n— the conversation —");
for (const e of timeline) console.log(`${e.t}  ${e.kind.padEnd(8)} ${e.text}`);
const lat = stats.latencies.map((x) => Math.round(x));
const mid = [...lat].sort((a, b) => a - b)[Math.floor(lat.length / 2)] ?? 0;
console.log("\n— in numbers —");
console.log(`first sound after the person stopped: median ${mid} ms · each ${lat.join(", ")}`);
console.log(`jobflex was asked ${stats.toolCalls} times · words before the call ${stats.acks} times · cut-ins ${stats.cutIns} · notes ${stats.notes} (+${stats.late} late) · hung up by itself: ${hungUp ? "yes" : "no"}`);
console.log(`the address said back: ${!stats.saidBack ? "never" : stats.saidBack.map((ok) => (ok ? "right" : "WRONG")).join(", ")} · asked which street (round hundred): ${stats.careful ?? 0} · checked a request back itself: ${stats.selfConfirms ?? 0}`);
console.log(`ways of listening used: ${stats.modes.join(" → ") || "usual only"}`);
if (stats.missed?.length) console.log(`goals never met: ${stats.missed.join(", ")}`);
console.log("\n— what JobFlex was asked —");
for (const r of stats.requests) console.log(`  [${r.goal}] "${r.request}" → ${r.answeredAs}`);
const sum = (f) => usage.reduce((n, u) => n + (f(u) || 0), 0);
const inAudio = sum((u) => u.input_token_details?.audio_tokens);
const inText = sum((u) => u.input_token_details?.text_tokens);
const cached = sum((u) => u.input_token_details?.cached_tokens);
const outAudio = sum((u) => u.output_token_details?.audio_tokens);
const outText = sum((u) => u.output_token_details?.text_tokens);
console.log(`\ntokens · in: ${inText} text + ${inAudio} audio (${cached} of them cached) · out: ${outText} text + ${outAudio} audio · ${((Date.now() - t0) / 1000).toFixed(0)} s on the line`);
process.exit(0);
