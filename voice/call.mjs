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
  /** How long a finished turn is held before it is answered: a caller who goes on in that time is not cut in on. */
  holdMs: envNum(process.env.HOLD_MS, 0),
  /** …and this much more each time this call has answered into the caller's pause (twice at most). */
  holdStepMs: envNum(process.env.HOLD_STEP_MS, 450),
  /** While the caller gives an address, a number, a name: the quiet that ends their turn — people pause between the
   *  parts ("one two one zero three … two hundred second street … Snohomish"). 0 = the call's usual way of listening. */
  detailSilenceMs: envNum(process.env.DETAIL_SILENCE_MS, 1200),
  /** …and how long the written version of those words is waited for before the desk answers them. 0 = never. */
  noteWaitMs: envNum(process.env.NOTE_WAIT_MS, 800),
  /** A piece that is plainly not the whole thing ("It's one two one zero three." to "What's the address?"): how much
   *  longer the caller is given to go on before the desk asks for the rest. */
  moreMs: envNum(process.env.DETAIL_MORE_MS, 3000),
  /** How long a sound over the desk waits for its written version before it is taken out of the conversation. */
  overWaitMs: envNum(process.env.OVER_WAIT_MS, 4000),
};

/** The desk has just asked for something people say in pieces — or read one back to be corrected. */
const DETAIL_ASK = /\b(address|street|avenue|house number|zip|postal|phone|number to reach|best number|good number|callback number|digits?|e-?mail|spell|your (full |first |last )?name|say (it|that) again|one more time|piece by piece|slowly)\b/i;
/** …or said digits one by one ("Is that two-zero-zero, or two-zero-two?"): digits are coming back. */
const SAID_DIGITS = /\b(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)-(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)\b/i;
export const asksDetail = (text) => DETAIL_ASK.test(String(text || "")) || SAID_DIGITS.test(String(text || ""));
const NUMBER_WORD = { zero: "0", oh: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9" };
const SMALL_WORDS = new Set(["it", "its", "it's", "is", "the", "my", "our", "number", "house", "address", "phone", "at", "um", "uh", "okay", "ok", "so", "and", "yes", "yeah", "sure", "that's", "thats"]);
/**
 * Whether what the caller said is plainly a piece of what the desk asked for, with more to come:
 * to "the address?" — a number and nothing else ("It's 12103."); to "your phone number?" — fewer than ten digits;
 * to anything — words that trail off ("and", "at", a comma).
 */
export function looksUnfinished(asked, said) {
  const text = String(said || "").trim();
  if (!text) return false;
  if (/(,|\.\.\.|…|-)$/.test(text) || /\b(and|at|on|in|the|its|it's|is|my|to)[.]?$/i.test(text)) return true;
  const tokens = text.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").split(/\s+/).filter(Boolean).map((w) => NUMBER_WORD[w] ?? w);
  const digits = tokens.filter((w) => /^\d+$/.test(w)).join("").length;
  const words = tokens.filter((w) => !/^\d+(st|nd|rd|th)?$/.test(w) && !SMALL_WORDS.has(w)).length;
  const q = String(asked || "");
  if (/\b(phone|number to reach|best number|good number|callback number)\b/i.test(q) && digits > 0 && digits < 10 && words <= 1) return true;
  // (asked for the house number alone, digits are the whole answer)
  if (/\b(address|street|avenue)\b/i.test(q) && digits > 0 && words === 0) return true;
  return false;
}
/** A caller's words over the desk that are only a listener's noise — the desk goes on talking through them. */
const BACKCHANNEL = /^(m+h?m+|mm+ ?h+m+|uh+ ?huh|mhm+|h+m+|u+h+|u+m+|a+h+|oh+|ok(ay)?|yeah|yep|yup|yes|right|sure|got it|i see|thanks?( you)?|all ?right)( (ok(ay)?|yeah|yes|right|sure))?$/;
/** One word said over the desk that is plainly meant to stop it. Any other single word is as likely a cough the
 *  transcriber made a word of ("Kindion.", "ChatGPT" — the owner's calls of 2026-11-22) as something said. */
const STOP_WORD = /^(no|nope|nah|wait|stop|hello|what|pardon|sorry|wrong|incorrect|excuse me|hold on|hang on|one moment|one second|not right|not correct)$/;
/** What a caller said over the desk without stopping it at once: "words" to answer, a "nod" the desk talks through, or "noise". */
export function overDeskSays(text) {
  const words = String(text || "").toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim();
  if (!words) return "noise";
  if (BACKCHANNEL.test(words) || /^(bye|goodbye|bye bye)$/.test(words)) return "nod";
  if (STOP_WORD.test(words) || /\d/.test(words)) return "words";
  return words.split(" ").length >= 2 ? "words" : "noise";
}
// ── numbers as figures ──────────────────────────────────────────────────────────────────────────────────────
// "Three hundred Second Street Southeast" is what the transcriber writes for 302nd Street — and what the model, in
// the rehearsals of 2026-11-22, read back as "300 Second Street" three times running (the owner's own address is
// 12103 202nd St SE: "two hundred second"). The written version goes to the model with its numbers as figures.
const ONES = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const TEENS = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const ORDINALS = {
  first: 1, second: 2, seconds: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12,
  thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17, eighteenth: 18, nineteenth: 19, twentieth: 20, thirtieth: 30,
  fortieth: 40, fiftieth: 50, sixtieth: 60, seventieth: 70, eightieth: 80, ninetieth: 90, hundredth: 100,
};
const CARDINAL_WORD = `(?:${[...Object.keys(ONES), ...Object.keys(TEENS), ...Object.keys(TENS), "zero", "oh", "hundred", "and"].join("|")})`;
const STREET_WORD = "(?:street|st|avenue|ave|place|pl|drive|dr|road|rd|way|court|ct|lane|ln|boulevard|blvd|circle|terrace|parkway)";
const ORDINAL_PHRASE = new RegExp(`\\b((?:${CARDINAL_WORD}[\\s-]+)*)(${Object.keys(ORDINALS).join("|")})\\b(?=(\\s+${STREET_WORD}\\b)?)`, "gi");
/** "200 second", "300 2nd", "100 twelfth" — where a street, a direction or the end of the sentence follows (never "200 second-hand", "200 square feet"). */
const HUNDRED_AND_ORDINAL = new RegExp(`\\b([1-9])00(?:th)?[\\s-]+(${Object.keys(ORDINALS).filter((w) => w !== "hundredth").join("|")}|\\d{1,2}(?:st|nd|rd|th))\\b(?=\\s+(?:${STREET_WORD}|north|south|east|west|northeast|northwest|southeast|southwest|ne|nw|se|sw)\\b|\\s*[,.;!?]|\\s*$)`, "gi");
const suffix = (n) => (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th");
/** "three hundred" + "second" → 302; "one sixty" + "fourth" → 164; "two" + "twelfth" → 212. null = not a street number. */
function ordinalValue(words, ordinal) {
  const last = ORDINALS[ordinal.toLowerCase()];
  if (last === 100) return words.length === 1 && ONES[words[0]] ? ONES[words[0]] * 100 : null; // "nine hundredth"
  let hundreds = 0;
  let rest = words;
  const at = words.indexOf("hundred");
  if (at >= 0) {
    if (at > 1 || (at === 1 && !ONES[words[0]])) return null;
    hundreds = (at === 1 ? ONES[words[0]] : 1) * 100;
    rest = words.slice(at + 1);
  } else if (words.length && ONES[words[0]] && (words.length > 1 || last >= 10)) {
    // "one sixty-fourth", "two twelfth", "three oh second": the first figure is the hundreds.
    hundreds = ONES[words[0]] * 100;
    rest = words.slice(1);
  }
  let tens = 0;
  if (rest.length === 1 && TENS[rest[0]] && last < 10) tens = TENS[rest[0]];
  else if (rest.length === 1 && (rest[0] === "oh" || rest[0] === "zero") && last < 10) tens = 0;
  else if (rest.length) return null;
  return hundreds + tens + last;
}
/** A caller's written words with their numbers as figures: numbered streets ("302nd Street"), and digits said one by one ("14103"). */
export function figures(text) {
  // "200 Second Street", "200 2nd St", "200 seconds" — the hundreds in figures and the rest in a word is what the
  // transcriber writes for "two hundred second" when it takes the first words for a number of their own (the owner's
  // real call on build 4, 2026-11-22: the desk read his 202nd Street back as 200). One street number.
  let out = String(text || "").replace(HUNDRED_AND_ORDINAL, (whole, hundreds, ordinal) => {
    const word = ordinal.toLowerCase();
    const rest = ORDINALS[word] ?? Number.parseInt(word, 10);
    if (!Number.isFinite(rest) || rest < 1 || rest > 99) return whole;
    const n = Number(hundreds) * 100 + rest;
    return `${n}${suffix(n)}`;
  });
  out = out.replace(ORDINAL_PHRASE, (whole, before, ordinal, street) => {
    // The number words before the ordinal, each with where it starts: a house number said just before the street
    // ("one two one zero three two hundred second street") is not part of the street's number — the longest run that
    // reads as one is taken, and what stands before it is left as it was.
    const found = [...before.matchAll(/[a-z]+/gi)].map((m) => ({ word: m[0].toLowerCase(), at: m.index }));
    for (let k = 0; k <= found.length; k++) {
      const words = found.slice(k).map((f) => f.word).filter((w) => w !== "and");
      const n = ordinalValue(words, ordinal);
      // A lone "second" or "first" is a word, not a street — unless a street follows it, or hundreds come before it.
      if (n === null || (!street && n < 100)) continue;
      return `${before.slice(0, k < found.length ? found[k].at : before.length)}${n}${suffix(n)}`;
    }
    return whole;
  });
  // "one-four-one-zero-three", "1-4-1-0-3", "three, zero, two": figures said one at a time are one number.
  out = out.replace(/\b(?:(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|\d)(?:[\s,-]+|\b(?=\W|$))){3,}/gi, (run) => {
    const tail = /[\s,-]+$/.exec(run)?.[0] ?? "";
    const digits = run.toLowerCase().split(/[\s,-]+/).filter(Boolean).map((w) => (w === "oh" || w === "zero" ? "0" : (ONES[w] ?? w))).join("");
    return digits + tail;
  });
  return out;
}

/**
 * A street written down as a round hundred — "200th Street" — is how "two hundred second Street" (202nd) comes out
 * of a transcriber that drops the last word. It happened to the owner's own address on a real call (2026-11-22, the
 * desk read 202nd back as 200), and the rehearsal's hear-back wrote the desk's own spoken "302nd" as "300th". Neither
 * the ear nor the written version settles it; a question does. Returns the hundred (200), or 0.
 */
export function roundHundredStreet(text) {
  const m = new RegExp(`\\b([1-9])00(?:th)?\\s+${STREET_WORD}\\b`, "i").exec(String(text || ""));
  return m ? Number(m[1]) * 100 : 0;
}
const DIGIT_WORD = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

/** Digits or number words in a row: what a second, written reading is worth having for. */
const HAS_NUMBERS = /\d{3,}|\b(zero|oh|one|two|three|four|five|six|seven|eight|nine)\b[\s,.-]+\b(zero|oh|one|two|three|four|five|six|seven|eight|nine|hundred)\b/i;
export const LISTEN_EVENT = "desk_listen";

/** The desk telling a caller that a visit exists ("the visit is set for Tuesday", "you're all set", "the team will be there"). */
const BOOKED_CLAIM = new RegExp(
  [
    "\\b(?:visit|appointment|estimate|booking|consultation)\\s+(?:is|'s)\\s+(?:all\\s+)?(?:set|booked|scheduled|confirmed)\\b",
    "\\byou(?:'re| are)\\s+(?:all\\s+set|booked|scheduled|confirmed|on the (?:calendar|schedule))\\b",
    "\\b(?:we|i)(?:'ve| have)\\s+(?:got\\s+)?(?:you|your (?:appointment|visit|estimate))\\s+(?:down|booked|scheduled|set|for|on)\\b",
    "\\b(?:i|we)(?:'ve| have)\\s+(?:booked|scheduled)\\b",
    "\\bthe team will (?:be there|meet you|see you then|come out)\\b",
  ].join("|"),
  "i",
);
export const claimsBooked = (text) => BOOKED_CLAIM.test(String(text || "").replace(/\u2019/g, "'"));
/** The desk winding the call up ("Is there anything else I can help you with?"). */
export const wrapsUp = (text) => /\banything else\b/i.test(String(text || ""));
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
  /** `model`: the OpenAI model this call's socket was opened for (server.mjs picks it per call, ./models.mjs) — the
   *  session asks it for what it supports (a 2.x model is given its reasoning setting). */
  constructor({ twilio, openAI, app, log = () => {}, api = "ga", quiet = QUIET, model = process.env.VOICE_MODEL || "" }) {
    this.twilio = twilio;
    this.openOpenAI = openAI;
    this.app = app;
    this.log = log;
    this.api = api;
    this.model = model;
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
    this.stats = { interruptions: 0, ignored: 0, nudges: 0, continued: 0, late: 0, notes: 0 };
    /** The desk's last line asked for an address, a number, a name: the caller's turn ends on a longer quiet. */
    this.detail = false;
    /** …that line itself (what was asked for decides whether an answer is plainly unfinished). */
    this.asked = "";
    /** Times were looked up on this call (a visit was on the table). */
    this.timesOffered = false;
    this.endHeld = false;
    this.addressAsked = false;
    this.nameAsked = false;
    /** Round-hundred streets already asked about on this call ("Is that two-zero-zero, or two-zero-two?"). */
    this.roundAsked = new Set();
    /** The desk just told the caller a visit is set, and none is booked: put right when its turn is done (twice at most). */
    this.claimPending = false;
    this.claimFixes = 0;
    /** The API would not change the way of listening mid-call: not asked again on this call. */
    this.noRetune = false;
    /** A finished turn waiting to be answered: { seq, itemId, readyAt }. */
    this.hold = null;
    this.holdSeq = 0;
    /** How many times this call answered into the caller's pause — each one makes it wait longer. */
    this.cutShort = 0;
    this.lastTurnAt = 0;
    /** Caller words written down and not yet shown to the model: [{ itemId, text }]. */
    this.unnoted = [];
    /** Turns over the desk that did not stop it, waiting for their written version: itemId → when. */
    this.over = new Map();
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
    this.aiSend(sessionUpdate(this.brief, this.api, { model: this.model }));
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
      // Not loud or long enough to stop the desk at once: a cough — or a short word ("No."). What was said decides,
      // once it is written down (overWords): a sound is taken out, words are answered.
      if (itemId) {
        this.over.set(itemId, now());
        this.timers.push(setTimeout(() => {
          if (!this.over.delete(itemId) || this.ended) return;
          this.aiSend({ type: "conversation.item.delete", item_id: itemId });
        }, TURN.overWaitMs));
      }
      return;
    }
    // The caller is there.
    this.quiet.asked = 0;
    this.answer(itemId);
  }

  /** Answer the caller's turn: after the hold — and, while details are being taken, once their written version is in. */
  answer(itemId) {
    this.lastTurnAt = now();
    const hold = TURN.holdMs + Math.min(2, this.cutShort) * TURN.holdStepMs;
    const waitNote = this.detail && TURN.noteWaitMs > 0 && itemId && !this.unnoted.some((u) => u.itemId === itemId);
    if (hold <= 0 && !waitNote) return this.noteThenRespond();
    const seq = ++this.holdSeq;
    this.hold = { seq, itemId: waitNote ? itemId : null, readyAt: now() + hold };
    this.timers.push(setTimeout(() => this.release(seq), Math.max(hold, waitNote ? TURN.noteWaitMs : 0)));
  }

  /** The hold is over (or what it waited for has come): answer, unless the caller went on meanwhile. */
  release(seq) {
    if (!this.hold || this.hold.seq !== seq || this.ended) return;
    this.hold = null;
    this.noteThenRespond();
  }

  /** Show the model the written version of what the caller just said, when it is worth a second reading, then answer. */
  noteThenRespond() {
    this.note();
    this.respond();
  }

  note() {
    const lines = this.unnoted.splice(0).map((u) => u.text).filter(Boolean);
    if (!lines.length) return;
    if (!this.detail && !lines.some((l) => HAS_NUMBERS.test(l))) return;
    this.stats.notes += 1;
    const said = lines.join(" ").slice(0, 400);
    const asFigures = figures(said);
    // A round-hundred street is asked about before it is said back — once for each such street on a call.
    const round = roundHundredStreet(asFigures);
    let careful = "";
    if (round && !this.roundAsked.has(round)) {
      this.roundAsked.add(round);
      const d = DIGIT_WORD[round / 100];
      careful = ` CAREFUL — "${round}th" is how "${d} hundred second" (${round + 2}nd) is often written down by mistake. Do not say this street back yet. Ask which it is, once: "Is that ${d}-zero-zero, or ${d}-zero-two?"`;
    }
    const text = `NOTE-TAKER — the caller's last words, as a second listener wrote them down: "${said}"${asFigures !== said ? ` — with the numbers as figures: "${asFigures}"` : ""}${careful}`;
    this.aiSend({ type: "conversation.item.create", item: { type: "message", role: "system", content: [{ type: "input_text", text }] } });
  }

  /** The written version of a caller's turn (the transcriber's): kept for the model's second reading. */
  written(itemId, text) {
    if (itemId && this.over.has(itemId)) {
      this.over.delete(itemId);
      return this.overWords(itemId, text);
    }
    if (text) this.unnoted.push({ itemId, text });
    if (this.unnoted.length > 6) this.unnoted.shift();
    // A held answer that was waiting for exactly this goes ahead (not before its hold is over).
    if (this.hold && this.hold.itemId && this.hold.itemId === itemId) {
      const { seq, readyAt } = this.hold;
      // Half of what was asked for: the caller is given time to go on (their next word calls the answer off; nothing
      // more from them, and the desk asks for the rest).
      const more = this.detail && looksUnfinished(this.asked, this.unnoted.map((u) => u.text).join(" ")) ? TURN.moreMs : 0;
      const left = Math.max(readyAt - now(), more);
      this.hold.itemId = null;
      if (left <= 0) this.release(seq);
      else this.timers.push(setTimeout(() => this.release(seq), left));
      return;
    }
    // Written after the answer began: still shown, for the next turn (a read-back the caller is about to correct).
    if (!this.hold && !this.turn && (this.responding || this.creating)) this.note();
  }

  /** Words said over the desk that did not stop it at once. A sound or "mm-hm": the desk goes on. Real words: answered. */
  overWords(itemId, text) {
    const kind = overDeskSays(text);
    if (kind === "noise") {
      this.aiSend({ type: "conversation.item.delete", item_id: itemId });
      return;
    }
    if (kind === "nod") return;
    this.stats.ignored = Math.max(0, this.stats.ignored - 1);
    this.stats.late += 1;
    this.unnoted.push({ itemId, text });
    // They are speaking again: that turn will be answered, with this one before it.
    if (this.turn || this.hold) return;
    if (this.deskSpeaking()) this.interrupt();
    this.quiet.asked = 0;
    this.noteThenRespond();
  }

  /** The desk asked for an address, a number, a name (or read one back): the caller's turn ends on a longer quiet. */
  setDetail(on) {
    if (on === this.detail) return;
    this.detail = on;
    if (this.noRetune || !TURN.detailSilenceMs) return;
    const usual = this.fellBack ? SAFE_LISTEN : listenFor(this.brief);
    const listen = on ? { mode: "server", eagerness: usual.eagerness, silenceMs: TURN.detailSilenceMs } : usual;
    const session = sessionUpdate(this.brief, this.api, { safe: !!this.fellBack, model: this.model }).session;
    this.aiSend({
      type: "session.update",
      event_id: LISTEN_EVENT,
      session: this.api === "beta" ? { turn_detection: turnDetection(listen) } : { type: "realtime", audio: { input: { ...session.audio.input, turn_detection: turnDetection(listen) } } },
    });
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
      // The caller goes on after a pause that ended their turn: a held answer is called off (nothing was said over
      // them); an answer already begun was a cut-in, and the call waits longer from here.
      if (this.hold) {
        this.hold = null;
        this.holdSeq += 1;
        this.stats.continued += 1;
      } else if (this.lastTurnAt && now() - this.lastTurnAt < 3000 && (this.creating || this.responding || (this.item && now() - this.item.startedAt < 1500))) {
        this.cutShort += 1;
      }
      this.turn = { overDesk: this.deskSpeaking(), loud: 0, audible: 0, frames: 0, interrupted: false };
      this.unwatchQuiet();
      return;
    }
    if (t === "input_audio_buffer.committed") {
      this.turnDone(ev.item_id ?? null);
      return;
    }
    if (USER_TEXT.has(t)) {
      const text = String(ev.transcript ?? "").trim();
      if (text) this.transcript.push({ role: "caller", text });
      this.written(ev.item_id ?? null, text);
      return;
    }
    // The transcriber could not write a turn down (the desk heard it all the same): the record says somebody spoke —
    // so the app still makes a lead of the call — and the log says why, once.
    if (t === "conversation.item.input_audio_transcription.failed") {
      this.transcript.push({ role: "caller", text: UNWRITTEN });
      if (ev.item_id && this.over.delete(ev.item_id)) this.aiSend({ type: "conversation.item.delete", item_id: ev.item_id });
      if (this.hold && this.hold.itemId === ev.item_id) this.release(this.hold.seq);
      if (!this.unwritten) this.log(`a caller's words were not written down: ${String(ev.error?.message ?? "no reason given").slice(0, 200)}`);
      this.unwritten = (this.unwritten ?? 0) + 1;
      return;
    }
    if (ASSISTANT_TEXT.has(t) && ev.transcript) {
      const text = String(ev.transcript).trim();
      this.transcript.push({ role: "desk", text });
      this.asked = text;
      this.setDetail(asksDetail(text));
      // "The visit is set for Tuesday — the team has it", or "anything else?", with times offered and book_visit
      // never called (the mini model, in four rehearsals of 2026-11-22 — once for want of a name it never asked
      // for again): the caller would wait for a visit nobody knows about.
      if (this.timesOffered && !this.booked && !this.messageTaken && this.claimFixes < 2 && (claimsBooked(text) || wrapsUp(text))) this.claimPending = true;
      return;
    }
    if (t === "response.function_call_arguments.done") {
      this.creating = 0;
      // The booking (or the message) is being made in this very turn: what the desk said is being made true.
      if (ev.name === "book_visit" || ev.name === "take_message") this.claimPending = false;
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
      if (this.claimPending && !this.booked && !this.messageTaken && !this.pendingClose) {
        this.claimPending = false;
        this.claimFixes += 1;
        this.queued = null;
        this.aiSend({
          type: "conversation.item.create",
          item: { type: "message", role: "system", content: [{ type: "input_text", text: "CHECK — times were offered on this call and nothing is booked: book_visit has not answered. If the caller chose a time, book it now — you need their name, their phone number and the job's address: ask for whichever you do not have, then call book_visit. Do not say or imply that the visit is set before it answers. If they did not want a time after all, carry on." }] },
        });
        this.respond();
        return;
      }
      this.claimPending = false;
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
        this.aiSend(sessionUpdate(this.brief, this.api, { safe: true, model: this.model }));
        return;
      }
      // The way of listening could not be changed mid-call: the call keeps the one it has, and does not ask again.
      if (ev.error?.event_id === LISTEN_EVENT) {
        if (!this.noRetune) this.log(`the way of listening could not be changed mid-call: ${msg}`);
        this.noRetune = true;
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
          if (r.ok !== false && Array.isArray(r.times) && r.times.length) this.timesOffered = true;
          break;
        }
        case "book_visit": {
          // A visit with no address is one the estimator cannot drive to: the first time, the desk is sent back for
          // it (the mini model books as soon as it has a name and a number). Asked once — a second call without one
          // goes through (a showroom visit, a caller who will not say).
          // The time the caller chose travels as its id, and a visit has a person's name on it: the mini model has
          // sent neither (a rehearsal of 2026-11-22 booked "425-555-0142" as the name, with no time at all).
          if (!String(args.time_id ?? "").trim()) {
            output = { error: "Not booked: time_id is missing. Send the id of the time the caller chose, exactly as open_times or check_time gave it." };
            break;
          }
          if (!/\p{L}{2,}/u.test(String(args.name ?? "")) && !this.nameAsked) {
            this.nameAsked = true;
            output = { error: "Not booked yet: the caller's name is missing. Ask for it, then call book_visit again." };
            break;
          }
          if (!String(args.address ?? "").trim() && !this.addressAsked) {
            this.addressAsked = true;
            output = { error: "Not booked yet: the address of the job is missing. Ask for it, say it back to confirm, then call book_visit again with it. (If this visit needs no address, call book_visit again as it is.)" };
            break;
          }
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
          // Times were offered and nothing was booked or taken down: a desk that says "you're all set" without
          // book_visit leaves the caller waiting for a visit nobody knows about. Once, the end is held for it.
          if (this.timesOffered && !this.booked && !this.messageTaken && !this.endHeld) {
            this.endHeld = true;
            output = { ended: false, say: "Nothing is booked: you offered times on this call but book_visit was never called, so no visit exists. If the caller chose a time, ask for their name and phone number if you do not have them, and call book_visit now. If they did not want a time after all, call end_call again." };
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
          if (name === "check_time" && r.ok !== false) this.timesOffered = true;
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
    this.log(`call ${this.callSid ?? "?"} ended (${why}) · ${this.outcome} · ${seconds}s · ${this.transcript.length} lines · ${this.stats.interruptions} interrupted · ${this.stats.ignored} sounds ignored · ${this.stats.late} words over the desk answered · ${this.stats.continued} pauses waited through · ${this.stats.notes} notes · ${this.stats.nudges} asked into silence${this.lastError ? ` · ${this.lastError}` : ""}`);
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
