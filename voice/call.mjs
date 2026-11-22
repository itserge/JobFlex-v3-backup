// ONE CALL — Twilio's media stream on one side, OpenAI's realtime voice on the other,
// JobFlex's internal API for everything the desk does (lib/aiDesk/liveCall in the app).
//
// Twilio sends μ-law 8 kHz frames as base64 ("media"); OpenAI's realtime API takes and
// returns the same format (audio/pcmu), so audio passes straight through, no transcoding.
// The model speaks first (the greeting), listens with server-side turn detection, and
// calls tools: open_times, check_time, book_visit, take_message, transfer_call, end_call. Each tool
// is one POST to the app with the call's token. A brief may bring its own tools instead
// (2026-10-23: JobFlex's own outreach calls to contractors — lib/outreach in the app):
// the session offers those, and any of them but transfer_call / end_call goes to the
// app's /api/desk/tool as { token, name, args }. When the call ends — the caller hangs up,
// the desk says goodbye, a transfer, the time cap — the transcript and outcome go to the
// app (call-end), and the app's TwiML takes it from there (hang up, dial, voicemail).
//
// No Twilio credentials here, no database: the app owns both.

export const TOOLS = [
  {
    type: "function",
    name: "open_times",
    description: "The next open appointment times on the company's calendar. Call it before offering any time. Returns up to 6 options with an id each.",
    parameters: { type: "object", properties: { service: { type: "string", description: "What the visit is for, in the caller's words (estimate, repair, leak…)" }, days: { type: "integer", description: "How many days ahead to look (default 7)" } }, required: [] },
  },
  {
    type: "function",
    name: "check_time",
    description: "Check the very day or time a caller asks for — \"Can you do Thursday at 2?\", \"Anything Friday morning?\". Call it whenever the caller names their own day or time, before you say whether it is open. Returns whether it is open (with its id for book_visit), or the nearest open times.",
    parameters: {
      type: "object",
      properties: {
        day: { type: "string", description: "The day as the caller said it: a weekday (\"thursday\", \"next monday\"), \"today\", \"tomorrow\", or a date (\"november 26\")" },
        time: { type: "string", description: "The time they asked for, when they named one: \"2 pm\", \"9:30 am\"" },
        part: { type: "string", enum: ["morning", "afternoon", "evening"], description: "When they named only a part of the day" },
        service: { type: "string", description: "What the visit is for, in the caller's words (estimate, repair, leak…)" },
      },
      required: ["day"],
    },
  },
  {
    type: "function",
    name: "book_visit",
    description: "Book one of the open times for the caller. Only after the caller chose a time from open_times or check_time and gave their name and phone number.",
    parameters: {
      type: "object",
      properties: {
        time_id: { type: "string", description: "The id of the chosen time from open_times or check_time" },
        name: { type: "string" },
        phone: { type: "string", description: "The caller's phone number; the number they are calling from if they say so" },
        address: { type: "string", description: "The job address, if given" },
        notes: { type: "string", description: "Everything you learned for the team, as short labelled lines: Job, Details, Timeline, Budget, Decision, Email, Heard about us, Access — only the ones you learned. Add a line \"Texts: yes\" or \"Texts: no\" when you asked whether the confirmation may be texted" },
      },
      required: ["time_id", "name", "phone"],
    },
  },
  {
    type: "function",
    name: "take_message",
    description: "Take a message for the company: who called, their number, what it is about. Use when you cannot help or the caller asks for a call back.",
    parameters: { type: "object", properties: { name: { type: "string" }, phone: { type: "string" }, about: { type: "string", description: "What it is about, then everything you learned as short labelled lines: Job, Details, Address, Timeline, Budget, Decision, Email, Heard about us, Access" } }, required: ["name", "phone", "about"] },
  },
  {
    type: "function",
    name: "transfer_call",
    description: "Hand the call to a person at the company (their phone rings). Use when the caller asks for a person or the matter is urgent and the instructions allow it. Say you are transferring first.",
    parameters: { type: "object", properties: { reason: { type: "string" } }, required: [] },
  },
  {
    type: "function",
    name: "end_call",
    description: "End the call after the goodbye, once the caller has what they need.",
    parameters: { type: "object", properties: {}, required: [] },
  },
];

const now = () => Date.now();

/**
 * HOW THE DESK LISTENS (2026-10-14: the owner's first calls — "the voice breaks up and it interrupts real fast, so
 * sensitive"). Every speech_started used to wipe the desk's queued audio and cancel its reply, so a breath, a car,
 * a cough or the desk's own echo cut it off mid-word, and a 0.6 s pause counted as the caller being done. Now:
 *   · the line is cleaned (near-field noise reduction) and the turn detector is stricter and more patient;
 *   · talking over the desk interrupts it only after TURN.bargeMs of real speech energy on the caller's side
 *     (measured here, from Twilio's own frames) — a short sound leaves it talking;
 *   · what the caller said over the desk without interrupting (a cough, an "uh-huh") is dropped, not answered;
 *   · an interruption tells the model where its audio was cut (conversation.item.truncate), so it does not think
 *     the caller heard the rest.
 * Every number can be changed on the server (fly secrets) without a new build.
 *
 * WHEN THE CALLER IS DONE (owner, 2026-11-21: "it listens till the end … and it's very fast reacting"). A pause of
 * 0.8 s used to end the caller's turn whatever they were in the middle of — "I was thinking about, um…" was answered —
 * and a finished sentence still waited the same 0.8 s. The turn is now ended by MEANING (the realtime API's
 * semantic_vad): a finished thought is answered at once, an unfinished one ("um…", a trailing "and…") is waited for.
 * How long it waits on an unfinished one is the `eagerness` — low up to 8 s, medium 4 s, high 2 s — which a company
 * picks in its desk's settings (the brief's `listen`, the app's lib/aiDesk/shared LISTEN); TURN_MODE=server on Fly
 * puts every call back on the pause rule, and a session the API refuses falls back to it by itself (Call.onOpenAI).
 */
const envNum = (v, d) => (v !== undefined && String(v).trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : d);
const EAGERNESS = ["low", "medium", "high", "auto"];
export const TURN = {
  /** "semantic": a turn ends when the thought does; "server": after silenceMs of quiet. */
  mode: process.env.TURN_MODE === "server" ? "server" : "semantic",
  eagerness: EAGERNESS.includes(process.env.VAD_EAGERNESS) ? process.env.VAD_EAGERNESS : "medium",
  threshold: envNum(process.env.VAD_THRESHOLD, 0.7),
  prefixMs: envNum(process.env.VAD_PREFIX_MS, 300),
  silenceMs: envNum(process.env.VAD_SILENCE_MS, 800),
  /** Speech over the desk that interrupts it. */
  bargeMs: envNum(process.env.BARGE_IN_MS, 320),
  /** This much quieter sound in a turn interrupts too, when the loud measure missed it (a quiet caller). */
  bargeFallbackMs: envNum(process.env.BARGE_FALLBACK_MS, 1000),
  noiseReduction: process.env.NOISE_REDUCTION === "off" ? null : process.env.NOISE_REDUCTION === "far_field" ? "far_field" : "near_field",
};
const FRAME_MS = 20;
/** How long the hello waits for the API to say it took the session. */
const SESSION_WAIT_MS = envNum(process.env.SESSION_WAIT_MS, 1500);

/** A quiet line (Call.watchQuiet): how long the desk waits before it asks, between asks, and how many asks go unanswered before it says goodbye. 0 for firstMs turns it off. */
export const QUIET = {
  firstMs: envNum(process.env.QUIET_FIRST_MS, 10_000),
  nextMs: envNum(process.env.QUIET_NEXT_MS, 15_000),
  // Three: a caller who went to find their calendar has most of a minute, with a word from the desk every quarter of it.
  asks: envNum(process.env.QUIET_ASKS, 3),
};

/**
 * What the model is told to open the call with. A brief that carries the greeting's words (the app's, since
 * 2026-11-21) is said exactly — those words and no others; an older brief has it under GREETING in its instructions.
 */
export function greetingOrder(brief) {
  const words = typeof brief?.greeting === "string" ? brief.greeting.replace(/\s+/g, " ").trim().slice(0, 500) : "";
  return words
    ? `The call has just connected. Say exactly these words, in a warm, natural voice, and nothing before or after them — then stop and listen: "${words.replace(/"/g, "'")}"`
    : "Start the call by saying your GREETING exactly as written in your instructions — those words and nothing more — then wait for the caller.";
}

/** μ-law byte → 16-bit sample (G.711). */
const MULAW = new Int16Array(256).map((_, i) => {
  const u = ~i & 0xff;
  const mag = ((((u & 0x0f) << 3) + 0x84) << ((u >> 4) & 7)) - 0x84;
  return u & 0x80 ? -mag : mag;
});
/** The loudness of one Twilio frame (base64 μ-law): its RMS on the 16-bit scale; 0 for silence. */
export function frameLevel(b64) {
  const buf = Buffer.from(String(b64 || ""), "base64");
  if (!buf.length) return 0;
  let sum = 0;
  for (const x of buf) sum += MULAW[x] * MULAW[x];
  return Math.sqrt(sum / buf.length);
}

/** Twilio's event names and OpenAI's, in one place. */
const AUDIO_DELTA = new Set(["response.output_audio.delta", "response.audio.delta"]);
const ASSISTANT_TEXT = new Set(["response.output_audio_transcript.done", "response.audio_transcript.done"]);
const USER_TEXT = new Set(["conversation.item.input_audio_transcription.completed"]);
/** The caller's line in the record when the transcriber failed on a turn. */
export const UNWRITTEN = "(the caller spoke here — the words could not be written down)";

export class Call {
  /**
   * @param {object} o
   * @param {import("ws").WebSocket} o.twilio   the Twilio media-stream socket
   * @param {() => Promise<WebSocket>} o.openAI  opens the realtime socket (the session is set up here, once the brief is in)
   * @param {{ post: (path:string, body:object) => Promise<object> }} o.app  JobFlex's internal API
   * @param {(line:string) => void} [o.log]
   * @param {"ga"|"beta"} [o.api]  the realtime session shape
   * @param {{firstMs:number,nextMs:number,asks:number}} [o.quiet]  the quiet-line timings
   */
  constructor({ twilio, openAI, app, log = () => {}, api = "ga", quiet = QUIET }) {
    this.twilio = twilio;
    this.openOpenAI = openAI;
    this.app = app;
    this.log = log;
    this.api = api;
    /** The quiet-line timings (QUIET; a test brings its own). */
    this.quietMs = quiet;
    this.ai = null;
    this.streamSid = null;
    this.token = null;
    this.brief = null;
    this.transcript = [];
    this.outcome = "voicemail";
    /** The last thing that went wrong — OpenAI's error event, or why the session never opened — for the app to show. */
    this.lastError = null;
    this.booked = null;
    this.messageTaken = false;
    this.startedAt = now();
    this.closing = false;
    this.ended = false;
    this.pendingClose = null;
    this.timers = [];
    // what the desk is saying: audio marks Twilio has not played yet (by generation — a clear starts a new one)
    this.audioGen = 0;
    this.unplayed = 0;
    /** The desk's audio item now playing: its id, when it started, how much audio it has. */
    this.item = null;
    this.responding = false;
    /** A response.create is on its way and the model has not said "created" yet. */
    this.creating = 0;
    /** The next turn to ask for once the one in progress is done: the response's own fields, or {}. */
    this.queued = null;
    /** The desk said something in the response in progress (its goodbye may already be in it). */
    this.spoke = false;
    /** The goodbye is asked for / the "bye" mark is out. */
    this.byeAsked = false;
    this.byeMarked = false;
    /** Which close is under way — a close the caller talked over is called off, and its timer finds another number. */
    this.closeSeq = 0;
    this.greeted = false;
    /** The API refused the session as sent, and the call runs on the settings from before (why, for the app). */
    this.fellBack = null;
    /** The caller's turn the detector opened: whether the desk was talking, how much was loud, interrupted or not. */
    this.turn = null;
    this.noiseFloor = 200;
    /** A quiet line: the timer, and how many times in a row the desk has asked into the silence. */
    this.quiet = { timer: null, asked: 0 };
    /** Tools in flight (the app is looking something up): the line is not "quiet" while the desk works. */
    this.working = 0;
    this.stats = { interruptions: 0, ignored: 0, nudges: 0 };
    this.twilio.on("message", (data) => this.onTwilio(data));
    this.twilio.on("close", () => void this.finish("twilio-closed"));
    this.twilio.on("error", (e) => this.log(`twilio socket error: ${e.message}`));
  }

  // ── Twilio → here
  async onTwilio(data) {
    let msg;
    try {
      msg = JSON.parse(String(data));
    } catch {
      return;
    }
    switch (msg.event) {
      case "start":
        this.streamSid = msg.start?.streamSid ?? null;
        this.callSid = msg.start?.callSid ?? null;
        this.token = msg.start?.customParameters?.token ?? null;
        await this.begin();
        return;
      case "media":
        if (this.ai && this.ai.readyState === 1 && msg.media?.payload) {
          this.ai.send(JSON.stringify({ type: "input_audio_buffer.append", audio: msg.media.payload }));
          this.hear(msg.media.payload);
        }
        return;
      case "stop":
        await this.finish("caller-hung-up");
        return;
      case "mark":
        // Twilio echoes a mark once the audio before it has played (or was cleared).
        if (msg.mark?.name === `a${this.audioGen}`) {
          this.unplayed = Math.max(0, this.unplayed - 1);
          if (!this.unplayed) {
            this.item = null;
            // The desk has finished saying it: from here the line is the caller's.
            this.watchQuiet();
          }
          return;
        }
        // …the goodbye is done.
        if (msg.mark?.name === "bye" && this.pendingClose) {
          const why = this.pendingClose;
          this.pendingClose = null;
          void this.finish(why);
        }
        return;
      default:
        return;
    }
  }

  /**
   * The brief from the app and the realtime socket, both at once (2026-11-21: the socket used to wait for the brief,
   * and a caller heard that wait as silence before the hello). Any failure → close, and the app's TwiML takes a
   * message instead.
   */
  async begin() {
    if (!this.token) return this.fail("no token on the stream");
    const socket = Promise.resolve()
      .then(() => this.openOpenAI())
      .then(
        (ws) => ({ ws }),
        (e) => ({ error: e }),
      );
    const drop = () => void socket.then((s) => { try { s.ws?.close(); } catch { /* never opened */ } });
    try {
      this.brief = await this.app.post("/api/desk/call-brief", { token: this.token });
    } catch (e) {
      drop();
      return this.fail(`no brief: ${e.message}`);
    }
    if (!this.brief || this.brief.ok === false) {
      // The app never accepted the call: nothing to report back for it.
      const why = this.brief?.error ?? "?";
      this.brief = null;
      drop();
      return this.fail(`brief refused: ${why}`);
    }
    const opened = await socket;
    if (opened.error) return this.fail(`openai: ${opened.error.message}`);
    if (this.ended) {
      // The caller hung up while it was opening.
      drop();
      return;
    }
    this.ai = opened.ws;
    this.ai.addEventListener("message", (ev) => this.onOpenAI(ev.data));
    this.ai.addEventListener("close", () => {
      if (!this.ended) void this.finish("openai-closed");
    });
    this.ai.addEventListener("error", () => {
      if (!this.ended) void this.finish("openai-error");
    });
    this.aiSend(sessionUpdate(this.brief, this.api));
    // The desk speaks first — once the API has taken the session (one round trip), so the hello is never said by a
    // session without its instructions, its voice or its way of listening. An API that says nothing is not waited for.
    this.timers.push(setTimeout(() => this.greet(), SESSION_WAIT_MS));
    const max = Math.max(60, Number(this.brief.maxSeconds) || 600) * 1000;
    this.timers.push(setTimeout(() => this.respond({ instructions: "You have about thirty seconds left on this call. Wrap up: confirm anything booked or any message taken, say goodbye, and call end_call." }), max - 30_000));
    this.timers.push(setTimeout(() => void this.finish("time-cap"), max));
  }

  /** The greeting, word for word — once. */
  greet() {
    if (this.greeted || this.ended || !this.brief) return;
    this.greeted = true;
    this.respond({ instructions: greetingOrder(this.brief) });
  }

  /**
   * Ask the model for its next turn. One at a time: while a turn is being made (or its create is on the way) the
   * ask waits for it to finish — a create sent over a turn in progress is refused by the API, and the turn it was
   * for would be lost.
   */
  respond(response = null) {
    // A create the API never answered (no "created", no error) must not hold every later turn back.
    if (this.creating && now() - this.creating > 4000) this.creating = 0;
    if (this.responding || this.creating) {
      this.queued = response ?? this.queued ?? {};
      return;
    }
    this.creating = now();
    if (this.pendingClose) this.byeAsked = true;
    this.aiSend(response ? { type: "response.create", response } : { type: "response.create" });
  }

  /** How much of the desk's audio Twilio still has to play, in ms. */
  queuedMs() {
    return this.item ? Math.max(0, this.item.ms - (now() - this.item.startedAt)) : 0;
  }

  /**
   * The desk's last words are out: hang up once the caller has HEARD them — Twilio echoes the "bye" mark when the audio
   * before it has played. The fallback is that audio's own length and a little (it was three seconds flat, which cut
   * a goodbye longer than that).
   */
  closeWhenPlayed() {
    const why = this.pendingClose;
    if (!why || this.byeMarked) return;
    this.byeMarked = true;
    this.unwatchQuiet();
    const seq = ++this.closeSeq;
    this.twilioSend({ event: "mark", streamSid: this.streamSid, mark: { name: "bye" } });
    this.timers.push(
      setTimeout(() => {
        // Called off since (the caller spoke over the goodbye), or already closed by the mark.
        if (seq !== this.closeSeq || this.pendingClose !== why) return;
        this.pendingClose = null;
        void this.finish(why);
      }, Math.min(20_000, this.queuedMs() + 2500)),
    );
  }

  /**
   * A QUIET LINE (2026-11-21). Nothing used to end a call nobody was on — a pocket dial, a caller who put the phone
   * down — until the ten-minute cap, on the company's minutes. Now, once the desk has finished speaking and the
   * caller says nothing: after QUIET.firstMs the desk asks into the silence (or says "take your time" when they asked
   * it to wait); after QUIET.asks of those unanswered in a row it says goodbye and hangs up. Any word from the caller
   * starts the count again.
   */
  watchQuiet() {
    this.unwatchQuiet();
    if (!this.quietMs.firstMs || this.ended || this.pendingClose || !this.ai) return;
    this.quiet.timer = setTimeout(() => this.onQuiet(), this.quiet.asked ? this.quietMs.nextMs : this.quietMs.firstMs);
  }

  unwatchQuiet() {
    if (this.quiet.timer) clearTimeout(this.quiet.timer);
    this.quiet.timer = null;
  }

  onQuiet() {
    this.quiet.timer = null;
    if (this.ended || this.pendingClose || this.turn || this.deskSpeaking() || this.responding || this.creating || this.working) return;
    if (this.quiet.asked >= this.quietMs.asks) {
      // Nobody there: the last words, then the line closes — a hang-up, not a message to record.
      if (this.outcome === "voicemail") this.outcome = "done";
      this.pendingClose = "ended";
      this.respond({ instructions: "The line has stayed silent. Say, in one short sentence, that you can't hear anyone and that they are welcome to call back any time — then nothing more." });
      return;
    }
    this.quiet.asked += 1;
    this.stats.nudges += 1;
    this.respond({ instructions: "The caller has been silent for several seconds. If they asked you to wait or are looking something up, say only a brief \"Take your time.\" Otherwise ask once, gently, whether they are still there — a few words, a different wording than last time. Do not repeat your last question." });
  }

  /** The desk's audio is still playing to the caller. */
  deskSpeaking() {
    return this.unplayed > 0;
  }

  /** One frame of the caller's audio: the noise floor between turns; inside a turn over the desk, whether it is a real interruption. */
  hear(payload) {
    const level = frameLevel(payload);
    const t = this.turn;
    if (!t) {
      this.noiseFloor = Math.min(3000, Math.max(50, this.noiseFloor * 0.97 + level * 0.03));
      return;
    }
    t.frames += 1;
    if (level > Math.max(400, this.noiseFloor * 2.5)) t.loud += 1;
    // Sound at all, for the quiet caller the loud measure misses. Counted by SOUND, not by time: a detector that ends
    // a turn by meaning keeps a cough's turn open for seconds while it waits for more, and time alone would then
    // have cut the desk off for a cough (2026-11-21).
    if (level > Math.max(150, this.noiseFloor * 1.3)) t.audible += 1;
    if (t.overDesk && !t.interrupted && this.deskSpeaking() && (t.loud * FRAME_MS >= TURN.bargeMs || t.audible * FRAME_MS >= TURN.bargeFallbackMs)) this.interrupt();
  }

  /** The caller really talks over the desk: stop it where it is, and tell the model how much was heard. */
  interrupt() {
    if (this.turn) this.turn.interrupted = true;
    this.stats.interruptions += 1;
    // They spoke over the goodbye — "oh, one more thing": the hang-up is called off and they are answered, as a
    // person at a desk would. (A transfer under way still goes through.)
    if (this.pendingClose === "ended") {
      this.pendingClose = null;
      this.byeAsked = false;
      this.byeMarked = false;
      this.closeSeq += 1;
    }
    if (this.item?.id) {
      const heard = Math.max(0, Math.min(this.item.ms, now() - this.item.startedAt));
      this.aiSend({ type: "conversation.item.truncate", item_id: this.item.id, content_index: 0, audio_end_ms: Math.round(heard) });
    }
    this.twilioSend({ event: "clear", streamSid: this.streamSid });
    this.audioGen += 1;
    this.unplayed = 0;
    this.item = null;
    if (this.responding) this.aiSend({ type: "response.cancel" });
  }

  /** The caller's turn is in: answer it — unless it was a sound over the desk that did not interrupt it. */
  turnDone(itemId) {
    const t = this.turn;
    this.turn = null;
    if (t && t.overDesk && !t.interrupted && this.deskSpeaking()) {
      this.stats.ignored += 1;
      if (itemId) this.aiSend({ type: "conversation.item.delete", item_id: itemId });
      return;
    }
    // The caller is there.
    this.quiet.asked = 0;
    this.respond();
  }

  aiSend(obj) {
    if (this.ai && this.ai.readyState === 1) this.ai.send(JSON.stringify(obj));
  }

  // ── OpenAI → here
  async onOpenAI(raw) {
    let ev;
    try {
      ev = JSON.parse(String(raw));
    } catch {
      return;
    }
    const t = ev.type;
    if (AUDIO_DELTA.has(t) && ev.delta) {
      if (!this.item || (ev.item_id && this.item.id !== ev.item_id)) this.item = { id: ev.item_id ?? null, startedAt: now(), ms: 0 };
      this.item.ms += (String(ev.delta).length * 3) / 4 / 8; // base64 → μ-law bytes → ms at 8 kHz
      this.spoke = true;
      this.creating = 0;
      this.unwatchQuiet();
      this.twilioSend({ event: "media", streamSid: this.streamSid, media: { payload: ev.delta } });
      this.twilioSend({ event: "mark", streamSid: this.streamSid, mark: { name: `a${this.audioGen}` } });
      this.unplayed += 1;
      return;
    }
    if (t === "session.updated") {
      this.greet();
      return;
    }
    if (t === "response.created") {
      this.responding = true;
      this.creating = 0;
      this.spoke = false;
      return;
    }
    if (t === "input_audio_buffer.speech_started") {
      // A turn opens. Whether it interrupts the desk is decided frame by frame (hear) — not on the first sound.
      this.turn = { overDesk: this.deskSpeaking(), loud: 0, audible: 0, frames: 0, interrupted: false };
      this.unwatchQuiet();
      return;
    }
    if (t === "input_audio_buffer.committed") {
      this.turnDone(ev.item_id ?? null);
      return;
    }
    if (USER_TEXT.has(t) && ev.transcript) {
      this.transcript.push({ role: "caller", text: String(ev.transcript).trim() });
      return;
    }
    // The transcriber could not write a turn down (the desk heard it all the same): the record says somebody spoke —
    // so the app still makes a lead of the call — and the log says why, once.
    if (t === "conversation.item.input_audio_transcription.failed") {
      this.transcript.push({ role: "caller", text: UNWRITTEN });
      if (!this.unwritten) this.log(`a caller's words were not written down: ${String(ev.error?.message ?? "no reason given").slice(0, 200)}`);
      this.unwritten = (this.unwritten ?? 0) + 1;
      return;
    }
    if (ASSISTANT_TEXT.has(t) && ev.transcript) {
      this.transcript.push({ role: "desk", text: String(ev.transcript).trim() });
      return;
    }
    if (t === "response.function_call_arguments.done") {
      this.creating = 0;
      this.working += 1;
      try {
        await this.tool(ev.name, ev.call_id, ev.arguments);
      } finally {
        this.working -= 1;
      }
      return;
    }
    if (t === "response.done") {
      this.responding = false;
      this.creating = 0;
      const spoke = this.spoke;
      this.spoke = false;
      // The goodbye (or "putting you through now") has been made: hang up once it has played.
      if (this.pendingClose && this.byeAsked) {
        this.closeWhenPlayed();
        return;
      }
      if (this.queued) {
        const next = this.queued;
        this.queued = null;
        this.respond(Object.keys(next).length ? next : null);
        return;
      }
      // A turn that made no sound (a tool call alone) leaves the line as it was: the quiet clock runs on.
      if (!spoke && !this.deskSpeaking()) this.watchQuiet();
      return;
    }
    if (t === "error") {
      const msg = (ev.error && typeof ev.error.message === "string" ? ev.error.message : JSON.stringify(ev.error ?? ev)).slice(0, 300);
      // The API refused the session itself (a setting this model or this account does not take): the call goes on
      // with the settings every call ran on before — never a hello from a session with no instructions.
      if (ev.error?.event_id === SESSION_EVENT && !this.fellBack) {
        this.fellBack = msg;
        this.log(`session refused, falling back to the settings from before: ${msg}`);
        this.aiSend(sessionUpdate(this.brief, this.api, { safe: true }));
        return;
      }
      // Even the settings from before were refused: a session with no instructions must not answer a customer — the
      // call fails here, and the app's TwiML takes a message instead.
      if (ev.error?.event_id === SESSION_EVENT_SAFE && !this.greeted) {
        this.lastError = msg;
        void this.fail(`openai refused the session: ${msg}`);
        return;
      }
      // A cancel sent while nothing was playing is nothing wrong (the caller spoke in a gap); not a failure to report.
      // Nor is a cut that came after the audio ended, or a dropped sound already gone.
      if (/cancellation failed|no active response|audio_end_ms|truncat|item.*not found|does not exist/i.test(msg)) return;
      // A create the API refused never becomes a turn: do not wait for it.
      this.creating = 0;
      this.lastError = msg;
      this.log(`openai error: ${msg}`);
    }
  }

  async tool(name, callId, argsJson) {
    let args = {};
    try {
      args = argsJson ? JSON.parse(argsJson) : {};
    } catch {
      args = {};
    }
    let output;
    /** The result goes back to the model, and it is not asked for a turn: the line is the caller's. */
    let hold = false;
    try {
      switch (name) {
        case "open_times": {
          const r = await this.app.post("/api/desk/open-times", { token: this.token, service: args.service ?? null, days: args.days ?? 7 });
          output = r.ok === false ? { error: r.error } : { times: r.times, note: r.note };
          break;
        }
        case "book_visit": {
          const r = await this.app.post("/api/desk/book", { token: this.token, timeId: args.time_id, name: args.name, phone: args.phone, address: args.address ?? null, notes: args.notes ?? null });
          if (r.ok) {
            this.booked = { appointmentId: r.appointmentId, when: r.when };
            this.outcome = "done";
          }
          // `with`: who is coming, when the app knows — the desk says it ("You'll be meeting with Jack").
          output = r.ok ? { booked: true, when: r.when, service: r.serviceLabel, ...(r.with ? { with: r.with } : {}), ...(r.texted ? { texted: true } : {}) } : { error: r.error };
          break;
        }
        case "take_message": {
          const r = await this.app.post("/api/desk/message", { token: this.token, name: args.name, phone: args.phone, about: args.about });
          if (r.ok) {
            this.messageTaken = true;
            this.outcome = "done";
          }
          output = r.ok ? { taken: true } : { error: r.error };
          break;
        }
        case "transfer_call":
          this.outcome = "transfer";
          this.pendingClose = "transfer";
          output = { transferring: true, say: "If you have not told the caller yet, say in a few words that you are putting them through now. Nothing else." };
          break;
        case "end_call": {
          // "Is there anything else I can help you with?" and end_call in one breath would hang up on the answer.
          // A question just asked stands: the call stays open and the caller's reply is waited for, in silence.
          const last = this.spoke ? ([...this.transcript].reverse().find((l) => l.role === "desk")?.text ?? "") : "";
          if (/\?["'”’)\s]*$/.test(last)) {
            output = { ended: false, say: "You just asked the caller a question: the call stays open for their answer. End the call only after the goodbyes." };
            hold = true;
            break;
          }
          if (this.outcome === "voicemail") this.outcome = "done";
          this.pendingClose = "ended";
          output = { ending: true, say: "If you have not said goodbye yet, say it now in one short, warm sentence. Nothing else." };
          break;
        }
        default: {
          // A tool the brief brought (an outreach call's), or one of the desk's own that the app runs (check_time,
          // 2026-11-21): the app runs it.
          if (!toolsFor(this.brief).some((t) => t.name === name)) {
            output = { error: `unknown tool ${name}` };
            break;
          }
          const r = await this.app.post("/api/desk/tool", { token: this.token, name, args });
          if (r.ok !== false && r.outcome === "done" && this.outcome === "voicemail") this.outcome = "done";
          output = r.ok === false ? { error: r.error } : (r.output ?? { done: true });
        }
      }
    } catch (e) {
      output = { error: `JobFlex could not do that right now: ${e.message}` };
    }
    this.aiSend({ type: "conversation.item.create", item: { type: "function_call_output", call_id: callId, output: JSON.stringify(output) } });
    // The call is ending and the desk already said its last words in this very turn (the goodbye, then end_call):
    // no second goodbye — hang up once those words have played.
    if (this.pendingClose && this.spoke && (name === "end_call" || name === "transfer_call")) {
      this.byeAsked = true;
      this.closeWhenPlayed();
      return;
    }
    if (hold) return;
    this.respond();
  }

  /** The tools this call's brief brought, if any (else the desk's own, TOOLS). */
  briefTools() {
    return Array.isArray(this.brief?.tools) ? this.brief.tools : [];
  }

  twilioSend(obj) {
    if (this.twilio.readyState === 1) this.twilio.send(JSON.stringify(obj));
  }

  fail(why) {
    this.log(`call failed before the desk spoke: ${why}`);
    this.lastError = this.lastError ?? why;
    this.outcome = "failed";
    return this.finish("failed");
  }

  /** Once: tell the app how the call went, then close both sockets. */
  async finish(why) {
    if (this.ended) return;
    this.ended = true;
    for (const t of this.timers) clearTimeout(t);
    this.unwatchQuiet();
    const seconds = Math.round((now() - this.startedAt) / 1000);
    // The desk never said a word and something went wrong: that is a failed call, not a voicemail.
    if (this.outcome === "voicemail" && !this.transcript.some((l) => l.role === "desk") && (this.lastError || /^openai/.test(why))) {
      this.outcome = "failed";
      this.lastError = this.lastError ?? `the realtime session ended (${why}) before the desk spoke`;
    }
    this.log(`call ${this.callSid ?? "?"} ended (${why}) · ${this.outcome} · ${seconds}s · ${this.transcript.length} lines · ${this.stats.interruptions} interrupted · ${this.stats.ignored} sounds ignored · ${this.stats.nudges} asked into silence${this.lastError ? ` · ${this.lastError}` : ""}`);
    if (this.token && this.brief) {
      try {
        await this.app.post("/api/desk/call-end", { token: this.token, outcome: this.outcome, transcript: this.transcript, seconds, booked: this.booked, messageTaken: this.messageTaken, why, error: this.lastError, fellBack: this.fellBack, heard: this.stats });
      } catch (e) {
        this.log(`call-end not delivered: ${e.message}`);
      }
    }
    try {
      this.ai?.close();
    } catch {
      /* already closed */
    }
    try {
      this.twilio.close();
    } catch {
      /* already closed */
    }
  }
}

/**
 * How this call listens: the brief's `listen` when the app sends one ({ mode, eagerness, silenceMs }), else the
 * server's own settings. TURN_MODE=server on Fly wins over any brief — the way back if the meaning rule misbehaves.
 */
export function listenFor(brief) {
  const l = brief && typeof brief.listen === "object" && brief.listen ? brief.listen : {};
  const mode = process.env.TURN_MODE === "server" ? "server" : l.mode === "server" || l.mode === "semantic" ? l.mode : TURN.mode;
  const silenceMs = Number.isFinite(Number(l.silenceMs)) && Number(l.silenceMs) >= 200 && Number(l.silenceMs) <= 2000 ? Number(l.silenceMs) : TURN.silenceMs;
  return { mode, eagerness: EAGERNESS.includes(l.eagerness) ? l.eagerness : TURN.eagerness, silenceMs };
}

/** The turn detector. Either way the server neither answers nor interrupts by itself — the Call decides. */
export function turnDetection(listen = listenFor(null)) {
  if (listen.mode === "semantic") return { type: "semantic_vad", eagerness: listen.eagerness, create_response: false, interrupt_response: false };
  return { type: "server_vad", threshold: TURN.threshold, prefix_padding_ms: TURN.prefixMs, silence_duration_ms: listen.silenceMs, create_response: false, interrupt_response: false };
}

/** The session as it ran until 2026-11-21 — the pause rule and nothing new — for a session the API refused. */
const SAFE_LISTEN = { mode: "server", eagerness: "medium", silenceMs: 800 };

/** The tools a session offers: the brief's own when it brings them (each a function with a name), else the desk's. */
export function toolsFor(brief) {
  const own = Array.isArray(brief?.tools) ? brief.tools.filter((t) => t && t.type === "function" && typeof t.name === "string") : [];
  return own.length ? own : TOOLS;
}

/** The model that writes down what the caller said (the call's transcript on the Phone page — the desk itself hears the audio). */
const TRANSCRIBE = process.env.TRANSCRIBE_MODEL || "gpt-4o-mini-transcribe";
/** TRANSCRIBE_HINT=off: the transcriber is left to guess the language, as every call ran before build 3. */
const TRANSCRIBE_HINT = process.env.TRANSCRIBE_HINT !== "off";
/** The newer transcribers take a list of expected languages; the 4o ones and whisper take a single one. */
const takesLanguageList = (model) => /^gpt-(?:live-)?transcribe/.test(String(model || ""));

/**
 * What the transcriber is told to expect (build 3, 2026-11-22 — the owner's own call, spoken in English, had "Иди"
 * and "Kindion." in its transcript: left to guess, the model writes a short or unclear sound in whichever language
 * it resembles). The brief's `transcribe` (the app's lib/aiDesk/shared transcribeBrief) brings `languages` — ISO
 * 639-1 codes, when the company's languages are all ones the app knows the code of — and a `prompt` naming them:
 *   one code                     → `language` (the words are written in it)
 *   several codes, a newer model → `languages`
 *   otherwise                    → the prompt, no language forced
 * A brief without it (an older app, JobFlex's own outreach calls) → the model alone, as before. `safe`: as before too,
 * so a session the API refused over this is taken the second time.
 */
export function transcription(brief, { safe = false, model = TRANSCRIBE, hint = TRANSCRIBE_HINT } = {}) {
  if (safe) return { model: "gpt-4o-mini-transcribe" };
  const t = hint && brief && typeof brief.transcribe === "object" && brief.transcribe ? brief.transcribe : null;
  if (!t) return { model };
  const codes = Array.isArray(t.languages) ? [...new Set(t.languages.filter((c) => typeof c === "string" && /^[a-z]{2}$/.test(c)))].slice(0, 5) : [];
  const prompt = typeof t.prompt === "string" ? t.prompt.replace(/[\r\n<>]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200) : "";
  if (codes.length === 1) return takesLanguageList(model) ? { model, languages: codes } : { model, language: codes[0] };
  if (codes.length > 1 && takesLanguageList(model)) return { model, languages: codes };
  return prompt ? { model, prompt } : { model };
}
/** Reasoning models (gpt-realtime-2 and later) think before they speak: the least of it, for the phone. */
const REASONING = ["minimal", "low", "medium", "high"].includes(process.env.REASONING_EFFORT) ? process.env.REASONING_EFFORT : "minimal";
const reasons = (model) => /realtime-(?:[2-9]|\d\d)/.test(String(model || ""));

/**
 * The realtime session for a brief — GA shape, or the beta shape when REALTIME_API=beta. `safe`: the settings every
 * call ran on before 2026-11-21, sent again when the API refuses the session (Call.onOpenAI).
 */
export function sessionUpdate(brief, api = "ga", { safe = false, model = process.env.VOICE_MODEL || "" } = {}) {
  const voice = brief.voice || "marin";
  const listen = safe ? SAFE_LISTEN : listenFor(brief);
  if (api === "beta") {
    return {
      type: "session.update",
      session: {
        modalities: ["audio", "text"],
        instructions: brief.instructions,
        voice,
        input_audio_format: "g711_ulaw",
        output_audio_format: "g711_ulaw",
        input_audio_transcription: transcription(brief, { safe }),
        ...(TURN.noiseReduction ? { input_audio_noise_reduction: { type: TURN.noiseReduction } } : {}),
        turn_detection: turnDetection(listen),
        tools: toolsFor(brief),
        tool_choice: "auto",
      },
    };
  }
  return {
    type: "session.update",
    // The id comes back on an error about THIS event — how a refused session is told from any other error.
    event_id: safe ? SESSION_EVENT_SAFE : SESSION_EVENT,
    session: {
      type: "realtime",
      instructions: brief.instructions,
      output_modalities: ["audio"],
      audio: {
        input: {
          format: { type: "audio/pcmu" },
          transcription: transcription(brief, { safe }),
          ...(TURN.noiseReduction ? { noise_reduction: { type: TURN.noiseReduction } } : {}),
          turn_detection: turnDetection(listen),
        },
        output: { format: { type: "audio/pcmu" }, voice },
      },
      ...(!safe && reasons(model) ? { reasoning: { effort: REASONING } } : {}),
      tools: toolsFor(brief),
      tool_choice: "auto",
    },
  };
}

export const SESSION_EVENT = "desk_session";
export const SESSION_EVENT_SAFE = "desk_session_safe";
