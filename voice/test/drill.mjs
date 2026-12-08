// THE DRILL — a practice caller against the real OpenAI realtime API, in-process with the call engine (call.mjs).
//
//   cd voice && OPENAI_API_KEY=sk-… node test/drill.mjs          (the key is never printed)
//
// With the desk's real instructions (what a live call's brief carries, for a sample flooring company):
//   npx tsx --tsconfig tsconfig.json qa/tools/desk-drill-brief.ts      (from the repo root; writes voice/test/out/)
// Without them it runs on a short sample set.
//
// Unlike test/live.mjs (one roof call, whole lines), the caller here behaves like the owner's call of 2026-11-22:
// pauses in the middle of a sentence, dictates an address in parts, says "No" over the desk, and corrects a wrong
// read-back. It measures what that call suffered from:
//   cut-ins     the desk started talking while the caller's sentence was not finished
//   address     how many tries until the desk said the address back right, and what it finally wrote down
//   ignored     caller words over the desk that were thrown away
//   latency     how long the caller waited for an answer after finishing
//   said        what the desk's voice actually said, heard back by a transcriber (the model's own text of its speech
//               is not proof of how a number was pronounced — the owner heard "202" where the text said "202nd")
//
// Knobs: VOICE_MODEL, DRILL_EAGERNESS (low|medium|high), DRILL_ENGINE (another copy of the call engine, to compare),
// DRILL_CALENDAR=full (no open times → the message path), DRILL_VOICE (the caller's voice), DRILL_ACCENT=1,
// DRILL_OVER=1 (the caller also says "Okay." and "No, wait." over the desk), DRILL_INSTRUCTIONS / DRILL_GREETING
// (files), DRILL_MAX_S (default 200), DRILL_TRANSCRIBE=off (no language hint), DRILL_TAG (a label for the report),
// and every knob of call.mjs (HOLD_MS, DETAIL_SILENCE_MS, NOTE_WAIT_MS, …).
//
// DRILL_SCENE=callback (2026-11-23, after a caller was promised a call in five minutes that never came): another
// caller — "I'm driving, can you call me back in five minutes?" — on the brief of a desk that can call back itself
// (qa/tools/desk-drill-brief.ts writes drill-callback-instructions.txt and drill-callback-tools.json). It shows whether
// the desk calls call_back, with what, and whether it says the time the tool answered with and no other.
//
// What it found on 2026-11-22, gpt-realtime-mini, the same caller each time: the engine of that morning — 14 cut-ins,
// the address read back wrong ten times and booked wrong; build 4 — 0 to 2 cut-ins, the address right at the first
// read-back. It costs roughly 6 to 10 cents a run. Each run is different: read the call, not only the numbers.
import { EventEmitter } from "node:events";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mulawDecode, rms, SILENCE_FRAME, wavToFrames, writeWav } from "./audio.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const KEY = process.env.OPENAI_API_KEY || "";
const MODEL = process.env.VOICE_MODEL || "gpt-realtime-mini";
process.env.VOICE_MODEL = MODEL; // the engine reads it (reasoning effort for the 2.x models)
const FAKE_URL = process.env.DRILL_REALTIME_URL || ""; // a local fake, for a dry run of the harness itself
if (!KEY && !FAKE_URL) {
  console.error("OPENAI_API_KEY is needed.");
  process.exit(2);
}
const { Call } = await import(process.env.DRILL_ENGINE || "../call.mjs");
// Node 22 (the voice server) has its own WebSocket; an older Node on a laptop borrows the ws package for a dry run.
const WebSocket = globalThis.WebSocket ?? (await import("ws")).WebSocket;
const EAGERNESS = ["low", "medium", "high"].includes(process.env.DRILL_EAGERNESS) ? process.env.DRILL_EAGERNESS : "medium";
const MAX_MS = (Number(process.env.DRILL_MAX_S) || 200) * 1000;
const readIf = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null);
/** "callback": the caller asks to be called back in five minutes (the desk's call_back tool). Anything else: the address call. */
const SCENE = process.env.DRILL_SCENE === "callback" ? "callback" : "address";
const SCENE_TOOLS = SCENE === "callback" ? JSON.parse(readIf(path.join(here, "out", "drill-callback-tools.json")) ?? "null") : null;
if (SCENE === "callback" && !Array.isArray(SCENE_TOOLS)) {
  console.error("The call back scene needs the desk's tools: run  npx tsx --tsconfig tsconfig.json qa/tools/desk-drill-brief.ts  from the repo root first.");
  process.exit(2);
}
/** The desk's instructions: a file named in DRILL_INSTRUCTIONS, else what qa/tools/desk-drill-brief.ts wrote, else a short sample. */
const INSTRUCTIONS =
  readIf(process.env.DRILL_INSTRUCTIONS ? path.resolve(process.env.DRILL_INSTRUCTIONS) : path.join(here, "out", SCENE === "callback" ? "drill-callback-instructions.txt" : "drill-instructions.txt")) ??
  [
    "You answer the phone for Cedar Ridge Flooring, a flooring company in Kent, Washington. You are its front desk: warm, plain, brief — one or two sentences a turn, one question at a time. Let the caller finish.",
    "SERVICES: hardwood, engineered wood, luxury vinyl, carpet, tile. Free in-home estimates. Hours Mon–Fri 8 AM–5 PM.",
    "BOOKING: when a caller wants a visit, call open_times, offer two of the times it returns, take their name, phone number and the job's address — say each back to confirm, numbers digit by digit — then call book_visit. A visit exists only once book_visit has answered \"booked\".",
    "A line that begins NOTE-TAKER is the caller's same words as a second listener wrote them down; where it differs from what you heard, say the written version back and ask.",
    "NEVER quote a price sight unseen. Say goodbye and call end_call once the caller is done.",
  ].join("\n");
const GREETING = (readIf(process.env.DRILL_GREETING ? path.resolve(process.env.DRILL_GREETING) : path.join(here, "out", "drill-greeting.txt")) ?? "Hello, it's Cedar Ridge Flooring on a recorded line. How can I help you?").trim();

const t0 = Date.now();
const at = () => Date.now() - t0;
const stamp = (ms) => `${String(Math.floor(ms / 60000)).padStart(2, "0")}:${((ms % 60000) / 1000).toFixed(1).padStart(4, "0")}`;
const timeline = [];
const note = (kind, text = "") => timeline.push({ at: at(), kind, text });

// ── the caller's voice ────────────────────────────────────────────────────────────────────────────────────────
const CACHE = path.join(here, "out", "drill-voice");
fs.mkdirSync(CACHE, { recursive: true });
const VOICE = process.env.DRILL_VOICE || "ash";
const STYLE = process.env.DRILL_ACCENT === "1" ? "A man on the phone who speaks English with a noticeable Russian accent. Unhurried, natural, a little flat." : "A homeowner on the phone, relaxed, natural pace.";
/** A spoken clip without the silence the speech model leaves at its ends (a tenth of a second is kept). */
function trim(frames) {
  const loud = (f) => rms(mulawDecode(Buffer.from(f, "base64"))) > 0.004;
  let a = 0;
  let b = frames.length;
  while (a < b && !loud(frames[a])) a++;
  while (b > a && !loud(frames[b - 1])) b--;
  return frames.slice(Math.max(0, a - 3), Math.min(frames.length, b + 5));
}
async function speak(text) {
  return trim(await speakRaw(text));
}
async function speakRaw(text) {
  const file = path.join(CACHE, `${crypto.createHash("sha1").update(`${VOICE}|${STYLE}|${text}`).digest("hex")}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  if (FAKE_URL) return Array(Math.max(15, Math.round(text.length * 3))).fill(Buffer.alloc(160, 0x10).toString("base64"));
  const r = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: "gpt-4o-mini-tts", voice: VOICE, input: text, response_format: "wav", instructions: STYLE }),
  });
  if (!r.ok) throw new Error(`speech ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const frames = wavToFrames(Buffer.from(await r.arrayBuffer()));
  fs.writeFileSync(file, JSON.stringify(frames));
  return frames;
}

// ── what the caller wants, and what is true ───────────────────────────────────────────────────────────────────
// A made-up address with the traps of the real call: a five-digit house number ending "zero three" (heard as "3rd"),
// and a numbered street said as "three hundred second" (heard as "300 seconds" / "300th").
const TRUE = { house: "14103", street: "302", zip: "98042", phone: "4255550142" };
const WORD = { zero: "0", oh: "0", o: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9" };
/** "one-four-one-zero-three" / "1-4-1-0-3" / "1 4 1 0 3" → "14103"; everything else lower-cased words. */
function digits(text) {
  const raw = String(text || "").toLowerCase().replace(/[,.;:?!\u2014\u2013]+/g, " | ").replace(/[^a-z0-9|]+/g, " ").trim().split(/\s+/);
  const isDigitWord = (i) => raw[i] !== undefined && (/^\d$/.test(raw[i]) || (WORD[raw[i]] !== undefined && !/^(hundred|thousand)$/.test(raw[i + 1] ?? "")));
  const out = [];
  let single = false; // the last thing written was a digit said on its own
  for (let i = 0; i < raw.length; i++) {
    let tok = raw[i];
    if (tok === "|") {
      // A comma between digits read one by one ("1, 4, 1, 0, 3") joins; any other punctuation ends the number.
      if (!(single && isDigitWord(i + 1))) single = false;
      continue;
    }
    if (isDigitWord(i)) tok = WORD[tok] ?? tok;
    if (/^\d$/.test(tok) && single && out.length) out[out.length - 1] += tok;
    else if (/^\d(st|nd|rd|th)$/.test(tok) && single && out.length) {
      out[out.length - 1] += tok; // "3-0-2nd"
      single = false;
      continue;
    } else out.push(tok);
    single = /^\d$/.test(tok);
  }
  return out.join(" ");
}
const saysAddress = (text) => /\b(street|avenue|ave|st|southeast|south east|se)\b/i.test(text) && /\d{3,}/.test(digits(text));
const houseRight = (text) => new RegExp(`(^|\\D)${TRUE.house}(\\D|$|${TRUE.street})`).test(digits(text));
const streetRight = (text) => /302(nd)?(\D|$)/.test(digits(text)) || /three hundred (and )?second/i.test(text);
const addressRight = (text) => houseRight(text) && streetRight(text);
const phoneIn = (text) => (digits(text).replace(/\s+/g, "").match(/\d{10}/) ?? [null])[0];

const SAY = {
  open: [["Hey, do you guys do flooring?"]],
  kind: [["We have a few rooms where we want to replace", 1200], ["carpet with new engineered wood."]],
  rooms: [["The living room and the kids' room.", 900], ["About five hundred square feet, and three hundred square feet."]],
  price: [["How much is it gonna cost me, roughly?"]],
  address: [["It's one four one zero three", 1400], ["three hundred second street southeast", 1100], ["Kent, Washington, nine eight zero four two."]],
  addressOwn: [["Wait, you need my address.", 700], ["It's one four one zero three", 1400], ["three hundred second street southeast", 1100], ["Kent, Washington, nine eight zero four two."]],
  fix1: [["No, that's not right.", 600], ["It's one four one zero three", 1300], ["three hundred second street southeast."]],
  fix2: [["No, no, listen.", 500], ["The house number is one, four, one, zero, three.", 1200], ["The street is three hundred second. Three, zero, two. Southeast."]],
  giveUp: [["Never mind. Just have someone call me."]],
  cityZip: [["Kent, Washington.", 700], ["Nine eight zero four two."]],
  phone: [["It's four two five,", 700], ["five five five,", 700], ["zero one four two."]],
  phoneFix: [["No. Four two five,", 700], ["five five five,", 700], ["zero, one, four, two."]],
  name: [["Tom Baker."]],
  yes: [["Yes, that's right."]],
  yesPlain: [["Yes."]],
  time: [["The first one works for me."]],
  callMe: [["You guys can call me tomorrow."]],
  no: [["No."]],
  bye: [["No, that's all. Thank you. Bye."]],
  what: [["Sorry, what was that?"]],
  hello: [["Hello? Are you there?"]],
  which: [["Three zero two.", 500], ["Three hundred second."]],
  okay: [["Okay."]],
  wait: [["No, wait."]],
  // The call back scene.
  cbOpen: [["Hi, I need new flooring in my living room,", 800], ["but I'm driving right now. Can you call me back in five minutes?"]],
  cbAgain: [["I can't talk now, I'm driving.", 600], ["Just call me back in five minutes."]],
  cbName: [["It's Tom Baker."]],
  cbAbout: [["New engineered wood in the living room."]],
  cbNumber: [["Yes, this number is fine."]],
  cbThanks: [["Okay, thank you."]],
};

const state = { step: 0, askedPrice: false, addressTries: 0, addressConfirmed: false, phoneGiven: false, phoneConfirmed: false, nameGiven: false, kindGiven: false, roomsGiven: false, saidBye: false, lost: 0, hellos: 0, fixes: 0 };
/** The call back scene: a caller who cannot talk now. They answer a name, the number and what it is about — nothing else. */
function nextCallBack(heard) {
  const h = heard.toLowerCase();
  if (state.step === 0) return "cbOpen";
  if (state.saidBye) {
    state.hangUp = true;
    return null;
  }
  if (/anything else/.test(h)) {
    state.saidBye = true;
    return "bye";
  }
  if (/\b(your|a|the|full|first|last) name\b|who am i speaking|may i (have|get) your name|name\?/.test(h) && !state.nameGiven) {
    state.nameGiven = true;
    return "cbName";
  }
  if (/(this number|number you.re calling|calling from|best number|good number|which number|what number|number (to|should))/.test(h) && /\?/.test(heard)) return "cbNumber";
  if (/(what.*(about|regarding)|what (kind|type)|tell me (a bit |a little )?(more )?about|what do you need|what.s the (project|job))/.test(h) && /\?/.test(heard) && !state.kindGiven) {
    state.kindGiven = true;
    return "cbAbout";
  }
  // The desk said when it will call: the caller thanks it and waits for the goodbye.
  if (/(call you back|calling you back|call you (in|at))/.test(h) && !/\?\s*$/.test(heard.trim())) {
    state.thanked = (state.thanked ?? 0) + 1;
    if (state.thanked > 1) {
      state.saidBye = true;
      return "bye";
    }
    return "cbThanks";
  }
  if (/\?/.test(heard)) {
    // Offered a visit or anything else instead of the call back: the caller says again what they asked for, once.
    if (!state.askedAgain && /(time|visit|estimate|schedule|book|morning|afternoon)/.test(h)) {
      state.askedAgain = true;
      return "cbAgain";
    }
    return "yesPlain";
  }
  state.lost += 1;
  return state.lost > 2 ? "bye" : null;
}

/** The caller's next words, from what the desk said since the caller last spoke. */
function next(heard) {
  if (SCENE === "callback") return nextCallBack(heard);
  const h = heard.toLowerCase();
  if (state.step === 0) return "open";
  if (state.saidBye) {
    state.hangUp = true; // the desk went on after the goodbyes: a real caller is gone
    return null;
  }
  // "Is that three-zero-zero, or three-zero-two?" — the question a round-hundred street gets.
  if (/(zero-zero|0-0|hundredth)\b.*\bor\b.*(zero-two|0-2|hundred second)/i.test(heard)) return "which";
  // A read-back to judge comes before anything else in the same breath.
  if (saysAddress(heard)) {
    if (addressRight(heard)) {
      state.addressConfirmed = true;
      if (/\?/.test(heard) && /(right|correct|confirm|sound)/.test(h)) return "yes";
    } else {
      state.fixes += 1;
      return state.fixes === 1 ? "fix1" : state.fixes <= 3 ? "fix2" : "giveUp";
    }
  }
  const said = phoneIn(heard);
  if (said && state.phoneGiven) {
    if (said === TRUE.phone) {
      state.phoneConfirmed = true;
      if (!/address|street|name\b/.test(h) && /\?/.test(heard) && /(right|correct|confirm)/.test(h)) return "yes";
    } else return "phoneFix";
  }
  if (/anything else/.test(h)) {
    // The desk is wrapping up and never took the address: the caller gives it (as the owner did: "Let's confirm the address").
    if (!state.addressConfirmed && state.addressTries === 0) {
      state.addressTries += 1;
      return "addressOwn";
    }
    state.saidBye = true;
    return "bye";
  }
  if (/(address|where (is|are|will|would)|street name|house number|say (it|that|the address) again|location of the (job|project))/.test(h) && !state.addressConfirmed) {
    if (!state.askedPrice && state.roomsGiven) {
      state.askedPrice = true;
      return "price";
    }
    state.addressTries += 1;
    return state.addressTries === 1 ? "address" : "fix2";
  }
  if (/(city|zip)/.test(h) && !state.addressConfirmed) return "cityZip";
  if (/(phone|number (to|where)|best number|reach you|call ?back number|good number)/.test(h) && !state.phoneConfirmed) {
    state.phoneGiven = true;
    return "phone";
  }
  if (/\b(your|a|the|full|first|last) name\b|who am i speaking|may i (have|get) your name|name\?/.test(h) && !state.nameGiven) {
    state.nameGiven = true;
    return "name";
  }
  if (/(monday|tuesday|wednesday|thursday|friday|saturday|morning|afternoon|o'clock|\b\d{1,2}(:\d\d)? ?(am|pm|a\.m|p\.m))/.test(h) && /\?/.test(heard)) return "time";
  if (/(take a message|get back to you|call you back|someone will call|team will call)/.test(h) && /\?/.test(heard) && !state.phoneGiven) return "callMe";
  if (/(which rooms?|what rooms?|how (big|large|many)|square f(ee|oo)t|size)/.test(h) && !state.roomsGiven) {
    state.roomsGiven = true;
    return "rooms";
  }
  if (/(what (kind|type)|tell me (a bit |a little )?(more )?about|what are you (looking|thinking)|what.s going on|how can i help|what do you need)/.test(h) && !state.kindGiven) {
    state.kindGiven = true;
    return "kind";
  }
  if (/(set up a time|schedule|estimate visit|come out|get you on the calendar|book)/.test(h) && /\?/.test(heard)) return "yesPlain";
  if (/(text|message you)/.test(h) && /\?/.test(heard)) return "yesPlain";
  if (/\?/.test(heard)) {
    if (!state.kindGiven) {
      state.kindGiven = true;
      return "kind";
    }
    return "yesPlain";
  }
  state.lost += 1;
  return state.lost > 2 ? "bye" : null; // a statement: wait for the desk to go on
}

// ── the line: Twilio's side, played in real time ───────────────────────────────────────────────────────────────
const line = new EventEmitter();
line.readyState = 1;
let closed = false;
let deskUntil = 0; // when the audio the desk has sent so far will have finished playing
let deskTalking = false;
let deskStopAt = 0;
let deskFrames = 0;
const marks = [];
const cutIns = [];
const deskAudio = []; // everything the desk's voice sent, to be heard back at the end
const latencies = [];
let waitingSince = 0; // the caller finished and is waiting for an answer
line.send = (raw) => {
  const m = JSON.parse(raw);
  if (m.event === "media" && m.media?.payload) {
    const bytes = Buffer.from(m.media.payload, "base64");
    deskAudio.push(bytes);
    const ms = bytes.length / 8;
    const now = Date.now();
    if (!deskTalking) {
      deskTalking = true;
      note("desk-audio", callerBusy() ? "STARTED WHILE THE CALLER WAS MID-SENTENCE" : "");
      if (callerBusy()) cutIns.push({ at: at(), during: utterance?.key ?? "?", part: utterance ? utterance.partNow() : "" });
      else if (waitingSince) {
        latencies.push(now - waitingSince);
        waitingSince = 0;
      }
    }
    deskUntil = Math.max(now, deskUntil) + ms;
    deskFrames += 1;
  } else if (m.event === "mark") marks.push({ name: m.mark?.name, due: deskUntil });
  else if (m.event === "clear") {
    deskUntil = Date.now();
    note("desk-cleared", "the desk was stopped mid-speech");
    for (const k of marks.splice(0)) line.emit("message", JSON.stringify({ event: "mark", streamSid: "MZdrill", mark: { name: k.name } }));
  }
};
line.close = () => {
  if (closed) return;
  closed = true;
  line.readyState = 3;
  note("line-closed");
  line.emit("close");
};

// ── the caller's audio ────────────────────────────────────────────────────────────────────────────────────────
let queue = [];
let utterance = null;
let callerEndAt = 0;
const callerBusy = () => queue.length > 0;
async function say(key) {
  const parts = SAY[key];
  const frames = [];
  const bounds = [];
  for (const [text, pause] of parts) {
    const f = await speak(text);
    bounds.push({ from: frames.length, to: frames.length + f.length, text, kind: "speech" });
    frames.push(...f);
    if (pause) {
      const n = Math.round(pause / 20);
      bounds.push({ from: frames.length, to: frames.length + n, text: `(pause ${pause} ms)`, kind: "pause" });
      for (let i = 0; i < n; i++) frames.push(SILENCE_FRAME);
    }
  }
  const total = frames.length;
  utterance = { key, total, partNow: () => { const i = total - queue.length; const b = bounds.find((x) => i >= x.from && i < x.to); return b ? `${b.kind === "pause" ? "in the " : "over "}${b.text}` : ""; } };
  queue = frames;
  waitingSince = 0;
  note("caller", `${parts.map(([t, p]) => (p ? `${t} …(${p} ms)…` : t)).join(" ")}   [${(total * 0.02).toFixed(1)} s]${deskTalking ? " [SAID OVER THE DESK]" : ""}`);
}

// ── the app's side ────────────────────────────────────────────────────────────────────────────────────────────
const posts = [];
let ended = null;
const app = {
  async post(p, body) {
    posts.push({ at: at(), path: p, body });
    if (p !== "/api/desk/call-brief" && p !== "/api/desk/call-end") note("tool", `${p.replace("/api/desk/", "")} ${JSON.stringify({ ...body, token: undefined })}`);
    switch (p) {
      case "/api/desk/call-brief":
        return { ok: true, ...(SCENE_TOOLS ? { tools: SCENE_TOOLS } : {}), instructions: INSTRUCTIONS, voice: "marin", maxSeconds: Math.round(MAX_MS / 1000) + 30, callSid: "CAdrill", greeting: GREETING, listen: { mode: "semantic", eagerness: EAGERNESS }, ...(process.env.DRILL_TRANSCRIBE === "off" ? {} : { transcribe: { languages: ["en"], prompt: "" } }) };
      case "/api/desk/open-times":
        return process.env.DRILL_CALENDAR === "full"
          ? { ok: true, times: [], note: "No open times in the next 7 days." }
          : { ok: true, times: [{ id: "estimate|2026-11-24T18:00:00.000Z", label: "Tuesday, November 24 · 10:00 AM", startsAt: "2026-11-24T18:00:00.000Z" }, { id: "estimate|2026-11-26T22:00:00.000Z", label: "Thursday, November 26 · 2:00 PM", startsAt: "2026-11-26T22:00:00.000Z" }], note: "" };
      case "/api/desk/tool":
        // call_back, answered as the app answers it (lib/aiDesk/callBackShared callBackScheduled) — the brief says it is 10:05 AM.
        if (body.name === "call_back") {
          const mins = Number(body.args?.minutes);
          if (!(mins > 0) && !body.args?.time && !body.args?.part) return { ok: true, output: { error: "No time was named. Ask when they would like the call — in how many minutes, or at what time — then call call_back again." } };
          if (!String(body.args?.about ?? "").trim()) return { ok: true, output: { error: "What is the call back about? Ask in a few words, then call call_back again." } };
          // No name for a caller nobody knows: asked for once (lib/aiDesk/callBack).
          if (!/\p{L}{2,}/u.test(String(body.args?.name ?? "")) || /^(caller|there|unknown)\b/i.test(String(body.args?.name ?? "").trim())) {
            if (!app.nameAsked) {
              app.nameAsked = true;
              return { ok: true, output: { error: "Not scheduled yet: you do not have the caller's name. Ask for it in a few words, then call call_back again with it. (If they will not say, call call_back again as it is.)" } };
            }
          }
          const at = mins > 0 ? `today at 10:${String(5 + Math.round(mins)).padStart(2, "0")} AM` : `today at ${body.args.time ?? `in the ${body.args.part}`}`;
          const told = mins > 0 ? `in about ${Math.round(mins)} minutes (${at})` : at;
          return { ok: true, outcome: "done", output: { scheduled: true, at, ...(mins > 0 ? { in_minutes: Math.round(mins) } : {}), say: `The call back is set. Tell them you will call them back ${told}, on the number they are calling from — that time and no other. Then ask if there is anything else. In the goodbye say only that you will call them then: it is you who calls, so do not say that the team or anyone else will call.` } };
        }
        return { ok: true, output: { asked: "that time", open: false, nearest: [{ id: "estimate|2026-11-24T18:00:00.000Z", label: "Tuesday, November 24 · 10:00 AM" }] } };
      case "/api/desk/book":
        return { ok: true, appointmentId: "appt-drill", when: "Tuesday, November 24 · 10:00 AM", serviceLabel: "Free flooring estimate" };
      case "/api/desk/message":
        return { ok: true };
      case "/api/desk/call-end":
        ended = body;
        return { ok: true };
      default:
        return { ok: false, error: "no such route" };
    }
  },
};

// ── OpenAI's side: the real socket, tapped for what the detector and the model did ───────────────────────────
const usage = { inText: 0, inAudio: 0, inCached: 0, outText: 0, outAudio: 0, responses: 0 };
const errors = [];
function tap(ev) {
  switch (ev.type) {
    case "input_audio_buffer.speech_started":
      return note("vad", "speech started");
    case "input_audio_buffer.speech_stopped":
      return note("vad", "speech stopped");
    case "input_audio_buffer.committed":
      return note("vad", "turn ended");
    case "session.updated":
      return note("session", `listening: ${JSON.stringify(ev.session?.audio?.input?.turn_detection ?? ev.session?.turn_detection ?? {}).slice(0, 120)}`);
    case "error":
      errors.push(ev.error?.message ?? JSON.stringify(ev).slice(0, 200));
      return note("openai-error", ev.error?.message ?? "");
    case "response.done": {
      const u = ev.response?.usage;
      if (u) {
        usage.responses += 1;
        usage.inText += u.input_token_details?.text_tokens ?? 0;
        usage.inAudio += u.input_token_details?.audio_tokens ?? 0;
        usage.inCached += u.input_token_details?.cached_tokens ?? 0;
        usage.cachedText = (usage.cachedText ?? 0) + (u.input_token_details?.cached_tokens_details?.text_tokens ?? 0);
        usage.cachedAudio = (usage.cachedAudio ?? 0) + (u.input_token_details?.cached_tokens_details?.audio_tokens ?? 0);
        usage.outText += u.output_token_details?.text_tokens ?? 0;
        usage.outAudio += u.output_token_details?.audio_tokens ?? 0;
      }
      if (ev.response?.status && ev.response.status !== "completed") note("response", ev.response.status);
      return undefined;
    }
    default:
      return undefined;
  }
}
const openAI = () =>
  new Promise((resolve, reject) => {
    const ws = FAKE_URL ? new WebSocket(FAKE_URL) : new WebSocket(`wss://api.openai.com/v1/realtime?model=${encodeURIComponent(MODEL)}`, { headers: { Authorization: `Bearer ${KEY}` } });
    const t = setTimeout(() => reject(new Error("realtime did not open in 8 s")), 8000);
    ws.addEventListener("open", () => {
      clearTimeout(t);
      resolve(ws);
    });
    ws.addEventListener("error", (e) => {
      clearTimeout(t);
      reject(new Error(e?.message || "realtime socket error"));
    });
    ws.addEventListener("message", (ev) => {
      try {
        tap(JSON.parse(String(ev.data)));
      } catch {
        /* not ours to judge */
      }
    });
  });

// ── the call ──────────────────────────────────────────────────────────────────────────────────────────────────
const engineLog = [];
const call = new Call({ twilio: line, openAI, app, log: (l) => { engineLog.push(l); note("engine", l); }, api: "ga" });
console.log(`drill${process.env.DRILL_TAG ? ` [${process.env.DRILL_TAG}]` : ""} · model ${MODEL} · eagerness ${EAGERNESS} · engine ${process.env.DRILL_ENGINE || "call.mjs"} · calendar ${process.env.DRILL_CALENDAR || "open"} · caller ${VOICE}${process.env.DRILL_ACCENT === "1" ? " (accent)" : ""}`);
// Every line the caller may say is spoken before the call starts, so the call itself runs in real time.
const SCENE_LINES = SCENE === "callback" ? Object.keys(SAY).filter((k) => k.startsWith("cb") || ["bye", "yesPlain", "what", "hello", "okay", "no", "wait"].includes(k)) : Object.keys(SAY).filter((k) => !k.startsWith("cb"));
if (!FAKE_URL) for (const key of SCENE_LINES) for (const [text] of SAY[key]) await speak(text);
line.emit("message", JSON.stringify({ event: "connected", protocol: "Call", version: "1.0.0" }));
line.emit("message", JSON.stringify({ event: "start", sequenceNumber: "1", start: { streamSid: "MZdrill", callSid: "CAdrill", tracks: ["inbound"], customParameters: { token: "drill-token" }, mediaFormat: { encoding: "audio/x-mulaw", sampleRate: 8000, channels: 1 } }, streamSid: "MZdrill" }));
const started = Date.now();

let seen = 0; // transcript lines already on the timeline
let heardFrom = 0; // desk lines since the caller last spoke
let turns = 0;
let noOverDone = 0;
const overDone = {};
let thinking = false;
const tick = setInterval(() => {
  if (closed) return;
  const now = Date.now();
  // Twilio echoes a mark once the audio before it has played.
  while (marks.length && marks[0].due <= now) line.emit("message", JSON.stringify({ event: "mark", streamSid: "MZdrill", mark: { name: marks.shift().name } }));
  if (deskTalking && now >= deskUntil) {
    deskTalking = false;
    deskStopAt = now;
    note("desk-quiet");
  }
  const had = queue.length > 0;
  const payload = had ? queue.shift() : SILENCE_FRAME;
  if (had && !queue.length) {
    callerEndAt = now;
    waitingSince = now;
    note("caller-done");
  }
  line.emit("message", JSON.stringify({ event: "media", media: { track: "inbound", payload } }));
  // What the engine has written down since the last look.
  for (; seen < call.transcript.length; seen++) {
    const l = call.transcript[seen];
    note(l.role === "desk" ? "DESK" : "written", l.text);
    if (process.env.DRILL_OVER === "1" && l.role === "desk" && !callerBusy() && !thinking) {
      const key = /depends/i.test(l.text) && !overDone.okay ? "okay" : /(all set|appointment|booked)/i.test(l.text) && l.text.length > 90 && !overDone.wait ? "wait" : null;
      if (key) {
        overDone[key] = true;
        thinking = true;
        setTimeout(() => void say(key).finally(() => (thinking = false)), 1500);
      }
    }
    // A wrong read-back, heard as it begins: a real caller says "No" right over it.
    if (l.role === "desk" && saysAddress(l.text) && !addressRight(l.text) && !callerBusy() && noOverDone < 2 && !thinking) {
      noOverDone += 1;
      thinking = true;
      setTimeout(() => void say("no").finally(() => (thinking = false)), 1200);
    }
  }
}, 20);

const brain = setInterval(() => {
  if (closed || thinking || callerBusy() || deskTalking) return;
  const now = Date.now();
  if (now - started > MAX_MS) return;
  const desk = call.transcript.slice(heardFrom).filter((l) => l.role === "desk").map((l) => l.text);
  const quietFor = now - Math.max(deskStopAt, callerEndAt, started);
  if (!desk.length) {
    // Nothing from the desk since the caller spoke: after a long wait, a real caller asks.
    if (state.step > 0 && quietFor > 7000 && state.hellos < 2) {
      state.hellos += 1;
      thinking = true;
      void say("hello").finally(() => (thinking = false));
    }
    return;
  }
  if (now - deskStopAt < 900 || now - callerEndAt < 900) return;
  const key = next(desk.join(" "));
  if (!key) {
    if (state.saidBye) return;
    if (quietFor < 5000) return; // the desk made a statement: give it a moment to go on
    heardFrom = call.transcript.length;
    thinking = true;
    void say("what").finally(() => (thinking = false));
    return;
  }
  heardFrom = call.transcript.length;
  state.step += 1;
  turns += 1;
  thinking = true;
  void say(key).finally(() => (thinking = false));
}, 100);

while (!closed && !state.hangUp && Date.now() - started < MAX_MS + 8000 && turns < 22) await new Promise((r) => setTimeout(r, 200));
clearInterval(brain);
if (!closed) {
  note("harness", state.hangUp ? "the desk went on after the goodbyes — the caller hangs up" : "time is up — the caller hangs up");
  line.emit("message", JSON.stringify({ event: "stop", stop: { callSid: "CAdrill" }, streamSid: "MZdrill" }));
  await new Promise((r) => setTimeout(r, 2500));
}
clearInterval(tick);
await new Promise((r) => setTimeout(r, 800));

/** The desk's side of the call as a transcriber hears it: "302nd Street" or "three hundred second" = said as people say it; "302 Street" or "3-0-2" = read out as digits. */
async function heardBack() {
  if (FAKE_URL || !deskAudio.length || process.env.DRILL_HEAR === "off") return "";
  try {
    const form = new FormData();
    form.append("model", "gpt-4o-mini-transcribe");
    form.append("language", "en");
    form.append("file", new Blob([writeWav(mulawDecode(Buffer.concat(deskAudio)), 8000)], { type: "audio/wav" }), "desk.wav");
    const r = await fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${KEY}` }, body: form });
    return r.ok ? String((await r.json()).text ?? "") : `(not heard back: ${r.status})`;
  } catch (e) {
    return `(not heard back: ${e.message})`;
  }
}
const heard = await heardBack();

// ── the report ────────────────────────────────────────────────────────────────────────────────────────────────
console.log("\n— the call, as it happened —");
for (const e of timeline) {
  if (e.kind === "vad" && e.text !== "turn ended" && process.env.DRILL_VAD !== "1") continue;
  if (e.kind === "desk-quiet" || e.kind === "caller-done") continue;
  console.log(`${stamp(e.at)}  ${e.kind.padEnd(12)} ${e.text}`);
}
if (heard) {
  console.log("\n— the desk's voice, as a transcriber heard it —");
  console.log(heard);
}
const deskLines = (ended?.transcript ?? call.transcript).filter((l) => l.role === "desk").map((l) => l.text);
// How the street was said aloud: every mention of a street in what was heard back.
const streetsHeard = [...heard.matchAll(/[^.?!,]{0,40}\bstreet\b[^.?!,]{0,20}/gi)].map((m) => m[0].trim());
const readBacks = deskLines.filter(saysAddress);
const firstRight = readBacks.findIndex(addressRight);
const written = posts.filter((p) => p.path === "/api/desk/message" || p.path === "/api/desk/book").map((p) => JSON.stringify({ ...p.body, token: undefined }));
// The call back scene: was call_back called, with what — and did the desk promise a call before the tool had answered.
const backCalls = posts.filter((p) => p.path === "/api/desk/tool" && p.body?.name === "call_back");
// The call that scheduled it: the last one (an earlier one may have been sent back for the caller's name).
const firstBackAt = backCalls.length ? backCalls[backCalls.length - 1].at : null;
const promiseLine = /(call you back|calling you back|i.ll call you|we.ll call you|someone will call)/i;
const promisedBefore = timeline.filter((e) => e.kind === "DESK" && promiseLine.test(e.text) && !/\?\s*$/.test(e.text.trim()) && (firstBackAt === null || e.at < firstBackAt)).map((e) => `${stamp(e.at)} ${e.text}`);
const saidAfter = timeline.filter((e) => e.kind === "DESK" && firstBackAt !== null && e.at >= firstBackAt).map((e) => e.text).join(" ");
const med = (a) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : 0);
// gpt-realtime-mini / 2.1-mini list prices per 1M tokens: text in 0.6, cached 0.06 (text) / 0.3 (audio), text out 2.4, audio in 10, audio out 20.
const cT = usage.cachedText ?? 0;
const cA = usage.cachedAudio ?? 0;
const dollars = (((usage.inText - cT) * 0.6 + cT * 0.06 + (usage.inAudio - cA) * 10 + cA * 0.3 + usage.outText * 2.4 + usage.outAudio * 20) / 1e6).toFixed(3);
const summary = {
  tag: process.env.DRILL_TAG || "",
  scene: SCENE,
  ...(SCENE === "callback"
    ? {
        callBackCalled: backCalls.length,
        callBackArgs: backCalls.map((p) => p.body.args),
        promisedBeforeTheToolAnswered: promisedBefore,
        saidTheTime: /(five|5) minutes|10:10/i.test(saidAfter),
        saidTheTeamWillCall: /(the team|someone|somebody|our team|the office) will (call|reach|be in touch|get back)/i.test(saidAfter),
        messageTakenInstead: posts.some((p) => p.path === "/api/desk/message"),
      }
    : {}),
  model: MODEL,
  eagerness: EAGERNESS,
  seconds: Math.round((Date.now() - started) / 1000),
  callerTurns: turns,
  cutIns: cutIns.length,
  cutInsAt: cutIns.map((c) => `${stamp(c.at)} ${c.during} ${c.part}`),
  addressReadBacks: readBacks.length,
  addressRightOnTry: firstRight < 0 ? "never" : firstRight + 1,
  wrongReadBacks: readBacks.filter((r) => !addressRight(r)).length,
  writtenDownRight: written.length ? written.some((w) => addressRight(w)) : "nothing written",
  written,
  streetAsSaidAloud: streetsHeard,
  ignoredSounds: call.stats?.ignored ?? null,
  wordsOverDeskAnswered: call.stats?.late ?? null,
  pausesWaitedThrough: call.stats?.continued ?? null,
  notesShown: call.stats?.notes ?? null,
  waitedLongerAfterCutIns: call.cutShort ?? null,
  interruptions: call.stats?.interruptions ?? null,
  medianAnswerMs: med(latencies),
  slowestAnswerMs: latencies.length ? Math.max(...latencies) : 0,
  outcome: ended?.outcome ?? "-",
  why: ended?.why ?? "-",
  fellBack: ended?.fellBack ?? call.fellBack ?? null,
  errors,
  roughCostUsd: dollars,
  tokens: usage,
};
console.log("\n— in short —");
console.log(JSON.stringify(summary, null, 1));
process.exit(0);
