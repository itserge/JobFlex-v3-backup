// REQUESTS OUR CODE READS BEFORE THE MODEL (2026-11-16, the owner: "i want it to be instant but also not mess with
// what i want to do"). Pure — no model, no database; the engine (lib/assistant/engine) asks these on every turn.
//   · earlyAsk — the plainest common questions always open with the same look-up, so it starts with the turn and is
//     handed to the model as if it had asked: it answers in one round instead of two, in its own words and the
//     person's language. On the new engine the plainest English ones are answered outright from that look-up, with no
//     model at all (instantReply — the instant lane). Only the whole sentence being one of these questions counts:
//     "what's on today and text the crew" goes to the model exactly as before.
//   · mayAskMore — after one change is planned, whether the request may ask for another, so the model is asked once
//     more only when it might; a plain single ask ends at the read-back, one round sooner.
//   · instantSay (2026-12-07, the owner after his first five spoken requests on the phone board: "it is very slow not
//     instant") — what has only one possible answer and needs nothing looked up: a hello or "are you here?", and a bare
//     "can you do a proposal?" with no job in it. Each waited two to three seconds on the model for one line; they are
//     answered by this code at once.
import { dayOf } from "@/lib/assistant/shared";

/** The look-ups a plain question opens with (lib/assistant/tools). */
export type EarlyTool = "today" | "open_proposals" | "schedule" | "money" | "open_record";
/** What the instant lane answers outright: the whole Today list, the proposals waiting on a signature, a day's
 *  calendar (today or tomorrow), a month's money (this month or last). */
export type InstantKind = "today" | "unsigned" | "schedule" | "money" | "open";
/** The look-up to start with the turn, its arguments, whether its data may be the answer, and the answer's lead word. */
export type EarlyAsk = { tool: EarlyTool; args: Record<string, unknown>; instant: InstantKind | null; label: string };
/** How an answer is given: read aloud, typed in the app, or a text message. */
export type ReplyStyle = "spoken" | "text" | "sms";

// ── one change, one round less ──────────────────────────────────────────────────────────────────────────────────
// After a change is planned the model was asked once more, only to see whether the request held another change;
// when it didn't, its words were never used (finishChain answers with the read-back). A plain single ask now ends at
// the read-back. Anything that may ask for more keeps that round, so no change it asked for is ever left out.

/** Words that join two asks in one request, in the Operator's languages (lib/assistant/shared SPEECH_LANGS). */
const JOINERS = new Set([
  "and", "then", "also", "plus", "after", "afterwards", "before", "too", "next", "another", "both", "each", "every",
  "y", "luego", "también", "tambien", "después", "despues", "además", "ademas", "otro", "otra",
  "e", "depois", "também", "além", "alem", "outro", "outra",
  "и", "а", "потом", "затем", "также", "тоже", "ещё", "еще", "после",
  "і", "й", "та", "потім", "також", "теж", "ще", "після",
  "và", "rồi", "cũng",
]);

/** May this request ask for more than one change? A list, a joining word, a long request, or a script the joining
 *  words don't cover (Chinese, Japanese, Korean) counts as maybe — erring that way costs only the old speed. */
export function mayAskMore(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t || /[,;&+\n…]|\.\.\.|\bas well\b|sau đó/.test(t)) return true;
  if (/[぀-ヿ㐀-鿿가-힯豈-﫿]/.test(t)) return true;
  const words = t.split(/[\s.!?:"'()]+/).filter(Boolean);
  return words.length > 20 || words.some((w) => JOINERS.has(w));
}

// ── the plain common questions ──────────────────────────────────────────────────────────────────────────────────

/** The words of a request with case, curly quotes, punctuation and leading or trailing filler taken off. */
export function plainAsk(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[.!?¿¡,]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:(?:hey|hi|ok|okay|so|um|uh|well|operator)\s+)+/, "")
    .replace(/\s+please$/, "");
}

type At = { now: Date; tz: string };
/** A day on the company's clock, `plus` days after today: "2026-11-17". */
function dayOn(at: At, plus: number): string {
  const [y, m, d] = dayOf(at.now, at.tz).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + plus)).toISOString().slice(0, 10);
}

const WHATS = "(?:what's|whats|what is)";
/** A day's calendar, asked plainly: "what's on tomorrow", "what's on my schedule today", "what does tomorrow look like"
 *  (the schedule card: "'What's on tomorrow', 'what's Thursday look like'"). "What's on today" is the Today list's
 *  (its card says so); a weekday name stays with the model, which knows which Friday is meant. */
function calendarAsk(day: "today" | "tomorrow"): RegExp {
  return new RegExp(
    [
      `^${WHATS} on (?:the|my|our) (?:schedule|calendar)(?: for)? ${day}$`,
      `^${WHATS} (?:the|my|our) (?:schedule|calendar)(?: for)? ${day}$`,
      `^${day}'s (?:schedule|calendar)$`,
      `^${WHATS} happening ${day}$`,
      `^what does ${day} look like$`,
      ...(day === "tomorrow" ? [`^${WHATS} on(?: for)? tomorrow$`, "^what (?:do|have) (?:i|we) (?:got |have )?(?:on )?tomorrow$", "^(?:is there )?anything (?:on |for )?tomorrow$"] : []),
    ].join("|"),
  );
}

type Rule = { re: RegExp; tool: EarlyTool; instant: InstantKind | null; label?: string; args?: (at: At) => Record<string, unknown> };
/** Whole questions, the look-up each opens with, and whether the instant lane may answer it (the cards' own `when`
 *  phrasings). Instant only where the look-up's data is the whole answer, and only in English (the lane's words are
 *  English): "who owes me" or "any new leads" is one part of the Today list, "what do I have today" may want the
 *  calendar too, "who should I follow up with" may mean leads as well, and "are we better than last month" is a
 *  judgement — the model answers those, with the look-up already made. */
const RULES: readonly Rule[] = [
  { re: /^(?:what's|whats|what is) on(?: for)? today$|^what needs (?:my |our )?attention(?: today)?$|^what should (?:i|we) do(?: today| first| now| next)?$|^today's list$/, tool: "today", instant: "today" },
  // (2026-12-07, his first words to the phone board: "Hey, what's up?" — the model read it as this and took 2.1 s)
  // ("what's happening today" stays the calendar's, below; "what's going on today" the model's, with the list in hand)
  { re: /^(?:what's|whats|what is) (?:up|new)(?: today| right now| now)?$|^(?:what's|whats|what is) (?:going on|happening)(?: right now| now)?$|^anything new(?: today)?$|^what did i miss$|^catch me up$|^what do (?:i|we) need to do today$/, tool: "today", instant: "today" },
  { re: /^what (?:do|have) (?:i|we) (?:got |have )?(?:on |going on )?today$|^who owes (?:me|us)(?: money)?$|^any new leads(?: today)?$|^how are we doing(?: today)?$|^today's (?:plan|agenda)$/, tool: "today", instant: null },
  { re: /^что (?:у (?:меня|нас) )?(?:на )?сегодня$|^qué (?:hay|tengo|tenemos)(?: para)? hoy$/, tool: "today", instant: null },
  { re: /^(?:which|what) proposals (?:aren't|are not|haven't been|have not been) signed(?: yet)?$|^(?:any |which )?unsigned proposals$/, tool: "open_proposals", instant: "unsigned" },
  { re: /^who should (?:i|we) follow up with$/, tool: "open_proposals", instant: null },
  { re: calendarAsk("today"), tool: "schedule", instant: "schedule", label: "Today", args: (at) => ({ from: dayOn(at, 0), to: null }) },
  { re: calendarAsk("tomorrow"), tool: "schedule", instant: "schedule", label: "Tomorrow", args: (at) => ({ from: dayOn(at, 1), to: null }) },
  { re: /^how much (?:money )?(?:did|have) we (?:make|made)(?: so far)?(?: this month)?$|^(?:what's|whats|what is) (?:our|the) profit(?: so far)?(?: this month)?$|^how much profit (?:did|have) we (?:make|made)(?: so far)?(?: this month)?$/, tool: "money", instant: "money", label: "This month so far", args: () => ({ period: "this_month" }) },
  { re: /^how much (?:money )?did we make last month$|^(?:what was|what's|whats) (?:our|the) profit last month$|^(?:what was|what's|whats) last month's profit$/, tool: "money", instant: "money", label: "Last month", args: () => ({ period: "last_month" }) },
  { re: /^are we (?:doing )?better than last month$/, tool: "money", instant: null, args: () => ({ period: "this_month" }) },
];

/** The look-up to start with the turn — its dates on the company's clock — and whether its data may be the answer;
 *  null for anything else. */
export function earlyAsk(text: string, now: Date, tz: string): EarlyAsk | null {
  const t = plainAsk(text);
  for (const r of RULES) if (r.re.test(t)) return { tool: r.tool, args: r.args?.({ now, tz }) ?? {}, instant: r.instant, label: r.label ?? "" };
  const open = openAsk(t);
  if (open) return { tool: "open_record", args: open, instant: "open", label: "" };
  return null;
}

// ── "open my last roof proposal" (2026-12-07) ───────────────────────────────────────────────────────────────────
// The owner: "I'm asking open me a roof proposal and it couldn't open me the last roof proposal." Asked plainly — open,
// show, pull up; the last / the newest / my; a trade or none; proposal or estimate — it has one meaning and one
// look-up (lib/assistant/openRecord), so our code makes it with the turn and the record is on the screen with no model.
// A name in it ("open the Smith proposal") is the model's: it knows which words are the name.

/** Words that only ever mean "put it in front of me" — and softer ones ("get me", "give me", "find") that mean it
 *  only beside "the last": "get me a roof estimate" asks for a new one to be priced. */
const OPEN_ONLY = "(?:open|open up|show|pull up|bring up|bring back|see|view|display|load)";
const OPEN_VERB = "(?:open|open up|show|pull up|bring up|bring back|get|give|find|see|view|display|load)";
const OPEN_LEAD = "(?:(?:can|could|will|would) you (?:please )?|please |i (?:want|need|would like|'d like) to (?:see |open )?|let me see |let's (?:see|open) |go to |take me to )?";
const OPEN_TRADE: Record<string, "roof" | "deck" | "fence" | "hvac" | "lawn"> = { roof: "roof", roofing: "roof", deck: "deck", gazebo: "deck", pergola: "deck", porch: "deck", fence: "fence", fencing: "fence", hvac: "hvac", furnace: "hvac", lawn: "lawn", yard: "lawn" };
const OPEN_RE = new RegExp(
  `^${OPEN_LEAD}(?:${OPEN_VERB} )?(?:me |us )?(?:up )?(?:the |my |our |that |this |a |an )?(?:very )?(?:last |latest |newest |most recent |recent |previous )?(?:(${Object.keys(OPEN_TRADE).join("|")}) )?(?:proposal|estimate|quote|bid)(?: (?:that )?(?:i|we|you) (?:just )?(?:made|built|did|created|priced))?(?: again| for me| now)?$`,
);
/** "Open it", "show it to me", "open that one": the proposal the conversation touched last (the look-up knows which). */
const OPEN_IT = new RegExp(`^${OPEN_LEAD}${OPEN_ONLY} (?:it|that|that one|this|this one)(?: up)?(?: to me| for me| again| now)?$|^(?:show|give) me (?:it|that|that one)$|^let me see (?:it|that)$`);

/** A plain "open the (last) (roof) proposal": what to open. Null for anything with more in it. */
export function openAsk(plain: string): { what: "proposal"; id: null; trade: "roof" | "deck" | "fence" | "hvac" | "lawn" | null; query: null } | null {
  if (!plain || plain.length > 80) return null;
  if (OPEN_IT.test(plain)) return { what: "proposal", id: null, trade: null, query: null };
  const m = OPEN_RE.exec(plain);
  // (a verb or "the last" must be there: a bare "roof estimate" is a job to price, not a record to open)
  if (!m || !new RegExp(`\\b${OPEN_ONLY}\\b|\\b(?:last|latest|newest|recent|previous)\\b|^(?:go to|take me to)\\b`).test(plain)) return null;
  return { what: "proposal", id: null, trade: m[1] ? OPEN_TRADE[m[1]] : null, query: null };
}

// ── said, not asked: a hello, and a job with no job in it ────────────────────────────────────────────────────────
// Whole sentences only, English only, nothing looked up and nothing changed: the one thing there is to say back.

/** `hello`: it was greeted, or asked whether it is there. `job`: asked for a proposal or an estimate, of nothing yet. */
export type SayLane = "hello" | "job";
export type InstantSay = { lane: SayLane };

const HELLO =
  /^(?:(?:hey|hi|hello|yo)(?: there| operator| jobflex)?|operator|good (?:morning|afternoon|evening)|(?:are )?you (?:still )?(?:here|there|with me|listening|ready|awake)|(?:can|do|did) you hear me(?: now| ok| okay)?|(?:is )?(?:anybody|anyone) (?:here|there)|(?:testing|test)(?: (?:testing|test|one|two|three|1|2|3))*|mic check)$/;
const MAKE = "(?:do|make|create|build|write|prepare|draft|start|generate|put together|work up|price)";
const A_JOB = "(?:a |an |the |one |another |a new |new )?(?:smart |quick |new )?(?:proposal|estimate|quote|bid)";
const JOB = new RegExp(
  [
    `^(?:can|could|will|would) (?:you|we) ${MAKE}(?: me| us)? ${A_JOB}(?: for me| for us| now)?$`,
    `^(?:(?:let's|lets|let us|i need to|i want to|i'd like to|i would like to|we need to|help me|time to) )?${MAKE}(?: me| us)? ${A_JOB}(?: for me| for us| now)?$`,
    `^(?:i|we) (?:need|want) ${A_JOB}$`,
    `^(?:smart |new |another )?(?:proposal|estimate|quote|bid)$`,
  ].join("|"),
);

/** What is only said back, at once — or null (the usual case: it is a request, and the model or a look-up answers). */
export function instantSay(text: string): InstantSay | null {
  const t = plainAsk(text);
  if (!t || t.length > 60) return null;
  // (a greeting is read whole too: plainAsk takes a leading "hi" or "hey" off, and "hi there" is one)
  const whole = text.toLowerCase().replace(/[.!?¿¡,]+/g, " ").replace(/\s+/g, " ").trim();
  if (HELLO.test(t) || HELLO.test(whole)) return { lane: "hello" };
  if (JOB.test(t)) return { lane: "job" };
  return null;
}

/** The last question the Operator asked, if what it said last ends on one: "…and how big?" (a sentence, 160 at most). */
export function lastQuestion(reply: string | null | undefined): string | null {
  const t = (reply ?? "").replace(/\s+/g, " ").trim();
  if (!t.endsWith("?")) return null;
  const from = Math.max(t.lastIndexOf(". ", t.length - 2), t.lastIndexOf("! ", t.length - 2), t.lastIndexOf("? ", t.length - 2));
  const q = t.slice(from < 0 ? 0 : from + 2).trim();
  return q.length >= 6 && q.length <= 160 ? q : null;
}

const HELLO_SAID = "I'm here. What do you need?";
const JOB_SAID = "Sure. What's the job, and about how big: a deck, a roof, a fence, anything?";
/** What it says aloud that is always the same words: the page has these sounds made ahead, so they start at once
 *  (components/v3/assistant/ack). */
export const INSTANT_SAID: readonly string[] = [HELLO_SAID, JOB_SAID];

/** Its words. `asked`: the question it asked just before and is still waiting on — a hello gets it again, so "are
 *  you here?" in the middle of an estimate does not lose the thread. */
export function instantSayReply(say: InstantSay, style: ReplyStyle, asked: string | null = null): string {
  if (say.lane === "hello") return asked ? `I'm here. ${asked.charAt(0).toUpperCase()}${asked.slice(1)}` : HELLO_SAID;
  // (one sentence, the question first: a card shows a reply's first sentence, and a hello after it gets the question
  //  again — lastQuestion)
  return style === "spoken" ? JOB_SAID : "Sure. What's the job, and about how big: a deck, a roof, a fence, HVAC, a lawn, anything else?";
}

// ── the instant lane's words ────────────────────────────────────────────────────────────────────────────────────

/** The today look-up hands over eight open checks at most, open_proposals fifteen proposals (lib/assistant/tools). */
const TODAY_KEPT = 8;
const PROPOSALS_KEPT = 15;
/** The model's spoken rule (engine systemPrompt): one short sentence, two at most, under 30 words. */
const SPOKEN_WORDS = 30;

/** A field of the look-up as one plain line: the brief's " · " read as a comma, cut at 80 characters. */
function field(v: unknown): string {
  if (typeof v !== "string") return "";
  const s = v.replace(/\s*·\s*/g, ", ").replace(/\s+/g, " ").trim();
  return s.length > 80 ? `${s.slice(0, 79).trimEnd()}…` : s;
}
/** "a", "a and b", "a, b and c". */
function andList(parts: readonly string[]): string {
  return parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}
/** For the voice "Mon, Nov 2" is "Nov 2": the weekday stays in writing. */
const spokenDays = (s: string) => s.replace(/\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), /g, "");
const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;
const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : []);

/** The instant answer from the look-up's own data, in the words the model is asked for (engine systemPrompt: read
 *  aloud, one or two short sentences; typed, a few short lines; a text, under 300 characters). Null when the data
 *  isn't the shape this expects — the model answers then, as before. */
export function instantReply(ask: { instant: InstantKind; label: string }, data: unknown, style: ReplyStyle): string | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  const reply =
    ask.instant === "today" ? todayReply(d, style) : ask.instant === "unsigned" ? unsignedReply(d, style) : ask.instant === "schedule" ? scheduleReply(d, ask.label, style) : ask.instant === "open" ? openReply(d, style) : moneyReply(d, ask.label, style);
  if (!reply) return null;
  return style === "sms" && reply.length > 300 ? `${reply.slice(0, 298).trimEnd()}…` : reply;
}

/** "Open my last roof proposal": what opened, in a sentence — by text with its link (the screen has its own button).
 *  Nothing to open is the model's to say (it may offer to build one): null. */
function openReply(d: Record<string, unknown>, style: ReplyStyle): string | null {
  if (d.opened !== true || typeof d.proposalId !== "string") return null;
  const title = field(d.title);
  const client = field(d.client);
  const total = field(d.total);
  const status = field(d.status).toLowerCase();
  if (!title) return null;
  const what = client && !title.toLowerCase().includes(client.toLowerCase()) ? `"${title}" for ${client}` : `"${title}"`;
  const facts = [total, status === "draft" ? "a draft" : status].filter(Boolean).join(", ");
  const say = `Here it is: ${what}${facts ? ` — ${facts}` : ""}.`;
  const link = typeof d.link === "string" && /^https?:\/\//.test(d.link) ? d.link : "";
  return style === "spoken" || !link ? say : `${say} Open it: ${link}`;
}

/** "What's on today": the open checks of the Today list, first ones first (its own order — money, then sales …). */
function todayReply(d: Record<string, unknown>, style: ReplyStyle): string | null {
  if (!Array.isArray(d.checks)) return null;
  const checks = rows(d.checks)
    .map((c) => ({ title: field(c.title), names: rows(c.items).map((i) => field(i.label)).filter(Boolean), more: typeof c.more === "number" && c.more > 0 ? c.more : 0 }))
    .filter((c) => c.title);
  const onSite = rows(d.onSiteNow).map((j) => field(j.title)).filter(Boolean).slice(0, 3);
  const site = onSite.length ? `On site now: ${andList(onSite)}.` : "";
  const n = checks.length;
  if (!n) return ["Nothing's waiting on you today.", site].filter(Boolean).join(style === "text" ? "\n" : " ");
  const count = n >= TODAY_KEPT ? `At least ${n} things today` : n === 1 ? "One thing today" : `${n} things today`;
  if (style !== "text") {
    const top = checks.slice(0, 3).map((c) => c.title);
    const say = () => (n > top.length ? `${count}. First: ${andList(top)}.` : `${count}: ${andList(top)}.`);
    while (top.length > 1 && wordCount(say()) > SPOKEN_WORDS) top.pop();
    return say();
  }
  const lines = checks.slice(0, 5).map((c) => {
    const names = c.names.slice(0, 2);
    const left = c.names.length - names.length + c.more;
    return `• ${c.title}${names.length ? ` — ${names.join(", ")}${left > 0 ? ` and ${left} more` : ""}` : ""}`;
  });
  const rest = n > 5 ? (n >= TODAY_KEPT ? "…and more on the Today list." : `…and ${n - 5} more on the Today list.`) : "";
  return [`${count}:`, ...lines, rest, site].filter(Boolean).join("\n");
}

/** "Which proposals aren't signed": the ones sent and waiting, oldest first, with when they went out and were read. */
function unsignedReply(d: Record<string, unknown>, style: ReplyStyle): string | null {
  if (!Array.isArray(d.proposals)) return null;
  const list = rows(d.proposals)
    .map((p) => ({ who: field(p.client) || field(p.title), title: field(p.title), total: field(p.total), sent: field(p.sent), opened: field(p.opened) }))
    .filter((p) => p.who);
  const n = list.length;
  if (!n) return "No proposals are waiting on a signature.";
  const count = n >= PROPOSALS_KEPT ? `At least ${n} proposals` : n === 1 ? "One proposal" : `${n} proposals`;
  const head = `${count} waiting on a signature${n > 1 ? ", oldest first" : ""}`;
  if (style !== "text") {
    const first = list[0];
    const when = spokenDays([first.sent ? `sent ${first.sent}` : "", first.opened].filter(Boolean).join(", "));
    const others = [...new Set(list.slice(1).map((p) => p.who))].filter((w) => w !== first.who);
    const shown = others.slice(0, 2);
    const say = () => {
      const tail = others.length > shown.length ? (n >= PROPOSALS_KEPT ? "more" : `${others.length - shown.length} more`) : "";
      const then = shown.length ? `, then ${tail ? `${shown.join(", ")} and ${tail}` : andList(shown)}` : "";
      return `${head}: ${first.who}${when ? ` (${when})` : ""}${then}.`;
    };
    while (shown.length && wordCount(say()) > SPOKEN_WORDS) shown.pop();
    return say();
  }
  const lines = list.slice(0, 5).map((p) => `• ${[p.title && p.title !== p.who ? `${p.who} — ${p.title}` : p.who, p.total, p.sent ? `sent ${p.sent}` : "", p.opened].filter(Boolean).join(" · ")}`);
  const rest = n > 5 ? (n >= PROPOSALS_KEPT ? "…and more." : `…and ${n - 5} more.`) : "";
  return [`${head}:`, ...lines, rest].filter(Boolean).join("\n");
}

/** "What's on tomorrow": the day's jobs and visits in time order (the schedule look-up's own rows). Read aloud, each
 *  by its start ("9 AM Deck build for Sarah Miller"); one that began on an earlier day is "continuing". */
function scheduleReply(d: Record<string, unknown>, label: string, style: ReplyStyle): string | null {
  const day = field(d.from);
  if (!Array.isArray(d.items) || !day || !label) return null;
  const items = rows(d.items)
    .map((i) => {
      const when = field(i.when);
      const own = when.startsWith(`${day}, `);
      const span = own ? when.slice(day.length + 2) : when;
      const title = field(i.title);
      const client = field(i.client);
      const what = `${title}${client && !title.toLowerCase().includes(client.toLowerCase()) ? ` for ${client}` : ""}`;
      const crew = Array.isArray(i.crew) ? i.crew.map((c) => field(c)).filter(Boolean) : [];
      return { own, span, start: own ? (span.split(/\s*–\s*/)[0] ?? "") : "", title, what, crew };
    })
    .filter((i) => i.title);
  const n = items.length;
  if (!n) return `Nothing on the calendar ${label.toLowerCase()}.`;
  if (style !== "text") {
    const top = items.slice(0, 3).map((i) => (i.own && i.start ? `${i.start.replace(/:00(?=\s?[AP]M)/i, "")} ${i.what}` : `${i.what}, continuing`));
    const say = () => (n > top.length ? `${label}, ${n} things. First: ${andList(top)}.` : `${label}: ${andList(top)}.`);
    while (top.length > 1 && wordCount(say()) > SPOKEN_WORDS) top.pop();
    return say();
  }
  const lines = items.slice(0, 8).map((i) => `• ${[i.span, i.what, i.crew.join(", ")].filter(Boolean).join(" · ")}`);
  const rest = n > 8 ? `…and ${n - 8} more on the calendar.` : "";
  return [`${label}, ${day}:`, ...lines, rest].filter(Boolean).join("\n");
}

/** "How much did we make": the month's money as the Financials page counts it — collected, expenses, profit. */
function moneyReply(d: Record<string, unknown>, label: string, style: ReplyStyle): string | null {
  const collected = field(d.collected);
  const expenses = field(d.expenses);
  const profit = field(d.profit);
  if (!collected || !profit || !label) return null;
  if (style !== "text") return `${label}: ${collected} collected, ${expenses ? `${expenses} in expenses, ` : ""}${profit} profit.`;
  const period = field(d.period);
  const lm = d.lastMonth && typeof d.lastMonth === "object" ? (d.lastMonth as Record<string, unknown>) : null;
  const head = `${label}${period ? ` (${period})` : ""}: ${[`${collected} collected`, expenses ? `${expenses} expenses` : "", `${profit} profit`].filter(Boolean).join(" · ")}`;
  const before = lm && field(lm.collected) && field(lm.profit) ? `Last month${field(lm.period) ? ` (${field(lm.period)})` : ""}: ${field(lm.collected)} collected · ${field(lm.profit)} profit` : "";
  return [head, before].filter(Boolean).join("\n");
}
