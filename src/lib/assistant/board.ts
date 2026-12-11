// THE OPERATOR'S BOARD (2026-12-03) — the conversation read as tasks. The owner, with two demos of the screen he wants
// in the App Store: "this is the interface … when the results coming back it should show as well, and offer to open
// it, actual proposal or deck or anything. So make it super smart."
//
// The Operator keeps one conversation per person (AssistantMessage) and its changes as actions (AssistantAction).
// The new screen (components/v3/operator-app) shows the same thing as a board: every request a card — working, next
// in line, waiting for a yes, done, didn't go — with what it is about one tap away. Nothing new is stored for that:
// a card is the person's words, the replies that followed, the change that reply carried, and the records the reply
// was kept with (shared MessageMeta). This file is that reading, and it is PURE — no database, no browser: the same
// function draws the screen and is checked in qa/tests/logic/assistant-board.check.ts.
//
// What a card may offer:
//  · OPEN — the real page of each record the answer named (a proposal, a client, a lead, a job, a project, a crew
//    member), the ones the answer's own words mention first; and the page a plain look-up is about (the calendar for
//    a schedule, the proposals list, the financials).
//  · NEXT STEP — one or two requests that usually follow, typed for them when tapped ("Send it", "Remind them").
//    They are requests like any other: a change is still read back and waits for a yes.

import { CATALOG } from "@/lib/assistant/catalog.generated";
import { BUILD_STEPS, SCHEDULED_TOOLS, TOOL_LABEL, isBuild, isSetForLater, quickReply, stepIndex, type AssistantFeed, type FeedAction, type FeedMessage, type WorkItem, type WorkKind } from "@/lib/assistant/shared";
import type { LiveTurn } from "@/lib/assistant/stream";
import { OUT_FOR_MS } from "@/lib/assistant/many";
import { RECORD_HREF, cardsFor, type MiniCard } from "@/lib/assistant/cards";

export type BoardState = "next" | "working" | "needs" | "done" | "failed" | "off";
export type BoardKind = "proposal" | "schedule" | "money" | "people" | "project" | "crew" | "build" | "reminder" | "answer";

export interface BoardOpen {
  /** "Open proposal", "View schedule". */
  label: string;
  href: string;
  /** The record's own name, when it has one ("Smith — 12 × 12 deck"). */
  name: string;
  kind: WorkKind | "page";
  /** The one record the answer is about (it names it, or it is the only one of the card's kind) — what a next step
   *  may act on. A list of ten proposals is about none of them. */
  about?: boolean;
}

export interface BoardNext {
  label: string;
  /** The request sent when it is tapped. */
  say: string;
}

/** WHAT A CARD CAN SHOW (2026-12-07, the owner after his first roof estimates on the board: "for roof estimate need
 *  to show roof when found at AI Operator and when building deck need show at AI Operator — make smart show,
 *  interactivity, agentic"): the picture of what was built or found, drawn by the page from routes that already
 *  exist for the phone's sheet. Pure here: which picture a card may ask for, never the picture itself. */
export interface BoardShow {
  /** The proposal whose drawing it is (api/assistant/drawing): a deck's plan in its build order, a fence on its lot,
   *  a roof from the air with the pin on it. Null while nothing is saved yet. */
  proposalId: string | null;
  /** A roof being measured right now: the house from the air, asked for by the change's own id
   *  (api/assistant/aerial) — there is no proposal yet. */
  aerial: string | null;
  /** What the picture will be, when the tool says so (the frame it is drawn in while it loads); null when only the
   *  proposal knows (a card about a proposal found, not built here). */
  hint: "deck" | "roof" | "fence" | null;
  /** One or two facts to stand on the picture ("12 × 16 ft · 192 sq ft"). */
  tags: string[];
}

export interface BoardTask {
  id: string;
  /** Its name on the screen for as long as the page is open: a request asked here keeps the one it was given when
   *  it went out (`BoardLive.key`), so its card stays the same card once the conversation has it. */
  uid: string;
  /** Their own words; null for what the Operator said on its own (the morning summary, an alert). */
  asked: string | null;
  title: string;
  state: BoardState;
  kind: BoardKind;
  /** The small label on the card: "Working", "Needs you", "Proposal found". */
  chip: string;
  /** The answer, without the link and the tap prompt (the card has its own buttons). */
  text: string | null;
  /** The answer's first sentence, for the card's face. */
  line: string | null;
  action: FeedAction | null;
  /** This card's change is the one read-back that takes Do it / Cancel now. */
  waiting: boolean;
  /** The desk's conversation (`BoardInput.split`): its change was answered further down, where the yes or the no is a
   *  message of its own — here it is settled: its words stay, its card and its buttons go. */
  answered?: boolean;
  /** A build under way: its step, and how far along (`at` of `of`). */
  progress: { label: string; at: number; of: number; names?: readonly string[] } | null;
  /** What it looked up or did, in the tools' own short names. */
  steps: { label: string; done: boolean }[];
  opens: BoardOpen[];
  /** What the answer is about, as small square cards (2026-12-08, lib/assistant/cards): the records its look-ups
   *  returned, each with what it said of them — the desk's conversation shows these in place of `opens` and `next`. */
  cards: MiniCard[];
  next: BoardNext[];
  /** The picture of what it built or found, when there is one to ask for. */
  show: BoardShow | null;
  /** What a build or a change of this request made, read off its own words (madeFrom): the price, the price before,
   *  what was done. Null for everything else. */
  made: BoardMade | null;
  /** Landing on this page it is shown large by itself (2026-12-07, "everything pops up instantly"): something was
   *  built or changed, or one record was asked to be opened. */
  pop: boolean;
  at: string;
  /** How long the answer took, when it was timed. */
  ms: number | null;
}

export interface Board {
  /** Newest first. */
  tasks: BoardTask[];
  counts: { working: number; needs: number; done: number; failed: number };
}

// ── where a record opens ─────────────────────────────────────────────────────

// (one list with the cards' — lib/assistant/cards RECORD_HREF: a client opens on /dashboard/client-detail, as the
//  app's own lists open it; a visit and a crew member on their own pages)
const HREF: Record<WorkKind, (id: string) => string> = RECORD_HREF;
const OPEN_WORD: Record<WorkKind, string> = { client: "Open client", lead: "Open lead", proposal: "Open proposal", job: "Open job", project: "Open project", worker: "Open crew member", visit: "Open visit" };

/** The page a plain look-up is about, when its answer names no single record. */
const TOOL_PAGE: Record<string, { label: string; href: string }> = {
  today: { label: "View schedule", href: "/dashboard/calendar" },
  schedule: { label: "View schedule", href: "/dashboard/calendar" },
  open_times: { label: "View schedule", href: "/dashboard/calendar" },
  open_proposals: { label: "All proposals", href: "/dashboard/proposals" },
  pipeline: { label: "All proposals", href: "/dashboard/proposals" },
  money: { label: "Open financials", href: "/dashboard/financials" },
  jobs_money: { label: "Open financials", href: "/dashboard/financials" },
  spending: { label: "Open financials", href: "/dashboard/financials" },
  sales_commission: { label: "Open financials", href: "/dashboard/financials" },
  inbox: { label: "Open messages", href: "/dashboard/messages" },
  crew: { label: "Open crew", href: "/dashboard/workers" },
  who_is_on_site: { label: "Open crew", href: "/dashboard/workers" },
  client_list: { label: "All clients", href: "/dashboard/clients" },
  lead_sources: { label: "All leads", href: "/dashboard/leads" },
  projects_overview: { label: "All projects", href: "/dashboard/projects" },
};

/** What a card of each kind is about first: a sent proposal's card opens the proposal before the client it went to. */
const KIND_RECORDS: Record<BoardKind, readonly WorkKind[]> = { proposal: ["proposal"], build: ["proposal"], schedule: ["job", "visit"], people: ["client", "lead"], project: ["project"], crew: ["worker"], money: [], reminder: [], answer: [] };

/** What a card offers to open, each once, a few at most. First what a change made (its own link); then the one
 *  record the answer is about — the one its words name, or the only one of the card's kind; for a list that is
 *  about none of them, the page the look-up is about (the proposals list before the first proposal on it); then
 *  the other records, the card's own kind first. */
export function opensFor(records: readonly WorkItem[], text: string | null, tools: readonly string[], link: string | null = null, kind: BoardKind = "answer"): BoardOpen[] {
  const out: BoardOpen[] = [];
  const seen = new Set<string>();
  const push = (o: BoardOpen) => {
    if (seen.has(o.href)) return;
    seen.add(o.href);
    out.push(o);
  };
  const said = (text ?? "").toLowerCase();
  const named = (r: WorkItem) => r.label.length >= 3 && said.includes(r.label.toLowerCase());
  const own = (r: WorkItem) => KIND_RECORDS[kind].includes(r.kind);
  const rank = (r: WorkItem) => (own(r) ? 0 : 2) + (named(r) ? 0 : 1);
  // (a stable sort: among equals, the order they were named in)
  const ranked = [...records].sort((a, b) => rank(a) - rank(b));
  const owns = records.filter(own);
  // The card's own kind before a name that is merely mentioned ("Sent … to Dana Smith" is about the proposal).
  const subject = ranked.find((r) => own(r) && named(r)) ?? (owns.length === 1 ? owns[0] : null) ?? ranked.find(named) ?? (records.length === 1 ? records[0] : null);
  const open = (r: WorkItem, about: boolean): BoardOpen => ({ label: OPEN_WORD[r.kind], href: HREF[r.kind](r.id), name: r.label, kind: r.kind, ...(about ? { about: true } : {}) });
  if (link) {
    const made = records.find((r) => r.kind === "proposal" && link.endsWith(`/${r.id}`));
    push({ label: "Open proposal", href: link, name: made?.label ?? "", kind: "proposal", about: true });
  }
  if (subject) push(open(subject, !link));
  const pages = () => {
    for (const t of tools) {
      const page = TOOL_PAGE[t];
      if (page) push({ ...page, name: "", kind: "page" });
    }
  };
  if (!subject && !link) pages();
  for (const r of ranked) push(open(r, false));
  pages();
  return out.slice(0, 6);
}

// ── words ────────────────────────────────────────────────────────────────────

const PROMPT = /\s*(Tap Do it to go ahead, or Cancel\.|Enter your PIN and tap Do it, or Cancel\.|Reply YES to do it, or NO\.|Reply YES and your PIN \(like YES 1234\), or NO\.)\s*$/;

/** A reply as a card shows it: the link is a button there, and the tap prompt is its own buttons. */
export function cardText(body: string): string {
  return body
    .replace(PROMPT, "")
    .replace(/\s*Open it:\s*https?:\/\/\S+/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
}

/** The first sentence, short enough for a card's face. */
export function firstLine(text: string, max = 150): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return "";
  // A sentence ends at . ! ? followed by a space and a capital or a digit — never inside "$1,200.50" or "9:30 a.m. site".
  // What someone said, quoted at the very start ("No problem. See you at 3" — Olga told the AI desk.), is one piece:
  // a full stop inside the quote does not end the sentence (a desk call's news, lib/aiDesk/askedCallShared).
  const quoted = /^"[^"]*"/.exec(flat)?.[0] ?? "";
  const m = new RegExp(`^(.{${Math.max(1, 12 - quoted.length)},}?[.!?])(?=\\s+[A-Z0-9"“(]|$)`).exec(flat.slice(quoted.length));
  const first = m ? quoted + m[1] : flat;
  if (first.length <= max) return first;
  const cut = first.slice(0, max);
  const at = cut.lastIndexOf(" ");
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[,;:–—-]+$/, "")}…`;
}

/** Their words as a card's title: one line, a capital first, no full stop. */
export function titleOf(asked: string, max = 64): string {
  const flat = asked.replace(/\s+/g, " ").trim().replace(/[.!\s]+$/, "");
  if (!flat) return "Request";
  const cap = flat.charAt(0).toUpperCase() + flat.slice(1);
  if (cap.length <= max) return cap;
  const cut = cap.slice(0, max);
  const at = cut.lastIndexOf(" ");
  return `${at > max * 0.6 ? cut.slice(0, at) : cut}…`;
}

// ── what kind of thing a card is ─────────────────────────────────────────────

const GROUP_KIND: Record<string, BoardKind> = { proposals: "proposal", estimates: "build", schedule: "schedule", visits: "schedule", money: "money", people: "people", projects: "project", crew: "crew", reminders: "reminder" };
const TOOL_KIND: Record<string, BoardKind> = {
  today: "schedule",
  schedule: "schedule",
  open_proposals: "proposal",
  money: "money",
  jobs_money: "money",
  spending: "money",
  crew: "crew",
  client_story: "people",
  lead_sources: "people",
  company_pulse: "money",
  reminders: "reminder",
};
const RECORD_KIND: Record<WorkKind, BoardKind> = { proposal: "proposal", client: "people", lead: "people", job: "schedule", visit: "schedule", worker: "crew", project: "project" };

function kindOfTool(tool: string): BoardKind | null {
  if (TOOL_KIND[tool]) return TOOL_KIND[tool];
  if (isBuild(tool)) return "build";
  const group = (CATALOG as Record<string, { group?: string } | undefined>)[tool]?.group;
  return group ? (GROUP_KIND[group] ?? null) : null;
}

/** A card's kind: its change's, else what its look-ups were about, else what its records are. `find` says nothing
 *  by itself — what it found does. */
export function kindOf(action: FeedAction | null, tools: readonly string[], records: readonly WorkItem[]): BoardKind {
  if (action) return kindOfTool(action.tool) ?? "answer";
  for (const t of tools) {
    const k = kindOfTool(t);
    if (k) return k;
  }
  return records.length ? RECORD_KIND[records[0].kind] : "answer";
}

const DONE_CHIP: Record<BoardKind, string> = { proposal: "Proposals", schedule: "Schedule ready", money: "Numbers ready", people: "People", project: "Project update", crew: "Crew", build: "Ready", reminder: "Reminders", answer: "Answered" };
/** …and when the answer is about one of them. */
const FOUND_CHIP: Partial<Record<BoardKind, string>> = { proposal: "Proposal found", people: "Found" };

// ── the next step ────────────────────────────────────────────────────────────

/** One or two requests that usually follow this answer. Requests like any other: a change still waits for a yes. */
export function nextFor(t: { state: BoardState; kind: BoardKind; asked: string | null; action: FeedAction | null; opens: readonly BoardOpen[] }): BoardNext[] {
  if (t.state === "failed" && t.asked) return [{ label: "Try again", say: t.asked }];
  if (t.state !== "done") return [];
  const asked = (t.asked ?? "").toLowerCase();
  const out: BoardNext[] = [];
  // Only the record the answer is about: "Send it" under a list of ten proposals would be a guess.
  const first = t.opens.find((o) => o.about && o.name);
  if (t.action) {
    // A change that is done: what follows a sent proposal is whether it was opened.
    if (t.action.tool === "send_proposal" && first) out.push({ label: "Did they open it?", say: `Has the proposal "${first.name}" been opened?` });
    // What was just built: the changes people ask for next, each a request like any other (read back before it runs).
    out.push(...buildNext(t.action, first?.kind === "proposal" ? first.name : ""));
    return out.slice(0, 3);
  }
  if (first?.kind === "proposal") {
    out.push({ label: "Send it", say: `Send the proposal "${first.name}"` });
    out.push({ label: "Did they open it?", say: `Has the proposal "${first.name}" been opened?` });
  } else if (first?.kind === "client") {
    out.push({ label: "Their story", say: `Tell me about ${first.name}` });
    out.push({ label: "Book a visit", say: `Book a visit with ${first.name}` });
  } else if (first?.kind === "lead") {
    out.push({ label: "Follow up", say: `Send a follow-up to ${first.name}` });
  } else if (t.kind === "money") {
    if (/\b(owe|owes|owed|overdue|unpaid|late)\b/.test(asked)) out.push({ label: "Remind them", say: "Send a payment reminder for every overdue invoice" });
    else out.push({ label: "Who owes us?", say: "Who owes us money?" });
  } else if (t.kind === "schedule") {
    if (!asked.includes("tomorrow")) out.push({ label: "And tomorrow?", say: "What's on tomorrow?" });
    out.push({ label: "Who's on site?", say: "Who is on site right now?" });
  }
  return out.slice(0, 2);
}

const SHOW_HINT: Record<string, BoardShow["hint"]> = { build_deck: "deck", change_deck: "deck", build_roof: "roof", build_fence: "fence" };

const factOf = (a: FeedAction, k: string): string | null => a.facts.find((f) => f.k === k)?.v ?? null;

/** What was built, in a few words a request can name it by ("the 12 × 16 ft deck estimate"): the proposal's own
 *  name when the card knows it, else what the change was asked. */
function builtWords(a: FeedAction, name: string): string {
  if (name) return `the proposal "${name}"`;
  const where = factOf(a, "Where");
  if (a.tool === "build_deck") {
    const size = /^(.+? ft)\b/.exec(factOf(a, "Deck") ?? "")?.[1];
    return size ? `the ${size} deck estimate you just built` : "the deck estimate you just built";
  }
  if (a.tool === "change_deck") return "the deck estimate you just changed";
  if (a.tool === "build_roof") return where ? `the roof estimate at ${where}` : "the roof estimate you just built";
  if (a.tool === "build_fence") return where ? `the fence estimate at ${where}` : "the fence estimate you just built";
  return "the estimate you just built";
}

/** After a deck, a roof or a fence is built: what is not on it yet, then sending it. */
function buildNext(a: FeedAction, name: string): BoardNext[] {
  if (a.status !== "DONE" || !SHOW_HINT[a.tool]) return [];
  const it = builtWords(a, name);
  const out: BoardNext[] = [];
  if (a.tool === "build_deck") {
    if (!factOf(a, "Stairs")) out.push({ label: "Add stairs", say: `Add stairs to ${it}` });
    if (!factOf(a, "Rail")) out.push({ label: "Add a railing", say: `Add a railing to ${it}` });
    else if (!factOf(a, "Cover")) out.push({ label: "Add a roof over it", say: `Add a roof over ${it}` });
  } else if (a.tool === "build_roof") {
    const metal = /metal/i.test(factOf(a, "Roof") ?? "");
    out.push(metal ? { label: "Price it in shingles", say: `Price ${it} in architectural shingles instead` } : { label: "Price it in metal", say: `Price ${it} in standing seam metal instead` });
  } else if (a.tool === "build_fence") {
    if (factOf(a, "Gates") === "None") out.push({ label: "Add a gate", say: `Add a 4 ft gate to ${it}` });
  }
  out.push({ label: "Send it", say: `Send ${it} to the client` });
  return out;
}

/** The picture a card may ask for. A deck, a roof or a fence built here: its drawing once it is saved — and for a
 *  roof, the house from the air from the moment the address is known, while it is still being measured. A card that
 *  is about one proposal found (not built here) may have a drawing too: only the proposal knows. */
export function showFor(t: { state: BoardState; action: FeedAction | null; opens: readonly BoardOpen[] }): BoardShow | null {
  const a = t.action;
  const idIn = (href: string | null | undefined) => /\/dashboard\/proposals\/([A-Za-z0-9_-]{6,64})(?:[/?#]|$)/.exec(href ?? "")?.[1] ?? null;
  const hint = a ? SHOW_HINT[a.tool] : undefined;
  if (a && hint) {
    const tags = [a.tool === "build_deck" ? factOf(a, "Deck") : hint === "roof" ? factOf(a, "Roof") : hint === "fence" ? factOf(a, "Fence") : null].filter((x): x is string => Boolean(x));
    if (t.state === "done") {
      const proposalId = idIn(a.link);
      return proposalId ? { proposalId, aerial: null, hint, tags } : null;
    }
    // Being measured (or waiting to start): the house from the air, by the change's own id.
    if (t.state === "working" && a.tool === "build_roof" && (a.status === "QUEUED" || a.status === "RUNNING")) return { proposalId: null, aerial: a.id, hint, tags };
    return null;
  }
  // (a change that is not a build — the send a build offers, waiting for its yes — still shows the proposal it is
  //  about: the deck just drawn does not vanish from its card because sending it was offered)
  if (t.state !== "done" && !(a && t.state === "needs")) return null;
  const about = t.opens.find((o) => o.about && o.kind === "proposal");
  const proposalId = idIn(about?.href);
  return proposalId ? { proposalId, aerial: null, hint: null, tags: [] } : null;
}

/** WHAT A BUILD MADE, AT A GLANCE (2026-12-07, the owner: "it doesn't show what it's doing"). */
export interface BoardMade {
  /** The total as the proposal has it: "$9,840". */
  price: string;
  /** The total of the draft it replaced, when this was a change. */
  was: string | null;
  /** What was done and what is in it, in the estimator's own words — a sentence or two. */
  detail: string | null;
  changed: boolean;
}

const MONEY = "\\$\\d[\\d,]*(?:\\.\\d{2})?";
/** A build's own words (lib/assistant/build builtWords: 'Built "…" for …: $9,840 (… tax) — was $9,200. …') read back
 *  into the price, the price before and what was done. Null for words that are not a build's. */
export function madeFrom(body: string | null | undefined): BoardMade | null {
  const text = cardText(body ?? "");
  const head = new RegExp(`^(Built|Changed) "[^"]{1,200}"[^:]{0,120}: (${MONEY})(?: \\([^)]*\\))?(?: — was (${MONEY}))?\\.\\s*`).exec(text);
  if (!head) return null;
  // What follows the price, up to where the reply turns to what happens next (the archive, sending it, a read-back).
  const rest = text.slice(head[0].length).split(/\n/)[0] ?? "";
  const end = rest.search(/(?:^|\s)(?:The earlier draft is archived\.|Tell me |Who's it for\?|Send it\b)/);
  let detail = (end >= 0 ? rest.slice(0, end) : rest).replace(/\s+/g, " ").trim();
  // A CHANGE says what was done, then the whole deck again in the estimator's shorthand ("12 ft × 16 ft deck · 192 sq
  // ft · …"). The card shows the first: the deck itself is drawn right above it.
  if (head[1] === "Changed") {
    const facts = detail.indexOf(" · ");
    const cut = facts > 0 ? detail.lastIndexOf(". ", facts) : -1;
    if (cut > 0) detail = detail.slice(0, cut + 1);
  }
  return { price: head[2], was: head[3] ?? null, detail: detail || null, changed: head[1] === "Changed" };
}

/** The proposal a build of this request made, with the build's own words ("Built \"…\" for …: $…") — what its card is
 *  made of when the request has gone on to offer the send (lib/assistant/cards `cardsFor`). */
export function builtOf(outs: readonly FeedMessage[]): { id: string; words: string } | null {
  for (let i = outs.length - 1; i >= 0; i--) {
    const x = outs[i].action;
    const id = x && isBuild(x.tool) && x.result && x.link ? (/\/dashboard\/proposals\/([A-Za-z0-9_-]+)/.exec(x.link)?.[1] ?? null) : null;
    if (x && id && x.result) return { id, words: x.result };
  }
  // A build run inside its own turn (the board, a text): no message carries the build, only its words in the reply
  // that offers the send — builtWords / landed head it "Built \"…\"" and give its page.
  for (let i = outs.length - 1; i >= 0; i--) {
    const body = outs[i].body.trim();
    const id = /^(?:Built|Changed) "/.test(body) ? (/\/dashboard\/proposals\/([A-Za-z0-9_-]+)/.exec(body)?.[1] ?? null) : null;
    if (id) return { id, words: body };
  }
  return null;
}

/** A build's result as it is SAID aloud: the price and what was done — two sentences — never the whole answer (its
 *  facts, its link and what to do next are on the screen). Anything that is not a build's words is said as it is. */
export function spokenResult(words: string): string {
  if (!/^(?:Built|Changed) "/.test(words)) return words;
  const made = madeFrom(words);
  const text = cardText(words).split(/\n/)[0] ?? "";
  const head = firstLine(text, 200);
  if (!made?.detail) return head;
  return `${head} ${firstLine(made.detail, 160)}`;
}

/** What to try when nothing is on the board yet. */
export const TRY_SAYING: readonly string[] = ["What needs my attention today?", "What's on tomorrow?", "Who owes us money?", "Show my open proposals"];

// ── the conversation as tasks ────────────────────────────────────────────────

/** A tap on a read-back's own button, as the conversation keeps it. Always an answer, never a request. */
export function isTapLine(body: string): boolean {
  return /^(do it(\s*\(with pin\))?|cancel)$/i.test(body.trim());
}

/** A line that answers the read-back or the Operator's own question (a yes, a no, "the first one") rather than asks
 *  for something. `afterChange`: the card just before it carries a change — only then is a bare "yes" or "send it"
 *  an answer; with nothing to answer, the same words are a request and the engine treats them as one. */
export function isAnswerLine(body: string, afterChange = true): boolean {
  return isTapLine(body) || (afterChange && quickReply(body) !== null);
}

interface Draft {
  id: string;
  asked: string | null;
  at: string;
  outs: FeedMessage[];
  action: FeedAction | null;
  /** Its change was answered by a message of its own (`BoardInput.split`). */
  answered?: boolean;
  /** It IS that message: a yes or a no, with what it did under it (`BoardInput.split`). */
  reply?: boolean;
}

function stateOf(d: Draft, waiting: ReadonlySet<string>, stale: boolean): BoardState {
  const a = d.action;
  if (a) {
    if (a.status === "AWAITING") return waiting.has(a.id) ? "needs" : "off";
    // A reminder, or a call or a message set for its own time (lib/assistant/later): set is as far as it goes for now.
    if (a.status === "QUEUED") return SCHEDULED_TOOLS.includes(a.tool) || isSetForLater(a) ? "done" : "working";
    if (a.status === "RUNNING") return "working";
    if (a.status === "DONE") return "done";
    if (a.status === "FAILED") return "failed";
    return "off";
  }
  if (d.outs.length) return "done";
  // Their words with no answer after them: the request died on the way (a dropped line), unless it is still out.
  return stale ? "failed" : "working";
}

function chipOf(state: BoardState, kind: BoardKind, a: FeedAction | null, one = false): string {
  if (state === "next") return "Next";
  if (state === "needs") return "Needs you";
  if (state === "failed") return "Didn't go";
  if (state === "off") return a?.status === "CANCELED" ? "Cancelled" : "Expired";
  if (state === "working") return a && !isBuild(a.tool) && a.status === "QUEUED" ? "Going out soon" : "Working";
  if (a) return isBuild(a.tool) ? "Ready" : SCHEDULED_TOOLS.includes(a.tool) || isSetForLater(a) ? "Set" : "Done";
  return (one ? FOUND_CHIP[kind] : undefined) ?? DONE_CHIP[kind];
}

function progressOf(a: FeedAction | null): BoardTask["progress"] {
  if (!a || !isBuild(a.tool) || (a.status !== "RUNNING" && a.status !== "QUEUED")) return null;
  const steps = BUILD_STEPS[a.tool] ?? [];
  const i = stepIndex(a.tool, a.progress);
  // One part for "started", one for each step it names: a build that has only begun is not at nought.
  return { label: i >= 0 ? steps[i] : a.status === "QUEUED" ? "Starting" : (a.progress ?? "Working"), at: i + 1, of: steps.length + 1, names: steps };
}

/** A build that runs INSIDE its own request (2026-12-07: a deck drawn and priced in the turn) tells its steps to the
 *  page as they happen — the same steps a build behind the page writes down. Read here as the same progress, so the
 *  card counts and names them the one way. */
function liveProgress(t: LiveTurn | null): BoardTask["progress"] {
  const built = (t?.steps ?? []).filter((x) => x.kind === "build");
  const last = built[built.length - 1];
  if (!last?.tool) return null;
  const names = BUILD_STEPS[last.tool] ?? [];
  if (!names.length) return { label: last.label, at: built.length, of: built.length + 1 };
  // (the tool's own step comes first, under the tool's name, before the build says its first step: it has begun)
  const i = built.reduce((far, s) => (s.tool === last.tool ? Math.max(far, stepIndex(last.tool!, s.label)) : far), -1);
  return { label: i >= 0 ? names[i] : "Starting", at: i + 1, of: names.length + 1, names };
}

/** Changes whose real news comes after they ran (2026-12-08): a desk call is "done" the moment it is placed, and how
 *  it went — reached, a message taken, a voicemail, no answer — is said minutes later, on the same change
 *  (lib/aiDesk/askedCall). */
export const LATER_NEWS_TOOLS: readonly string[] = ["desk_call"];
/** The chip a placed call wears until its news comes. */
export const CALLING_CHIP = "Calling";

/** What came back about a change after it ran — the newest line on its card, unless that line is still the change's
 *  own "it's going" or its read-back. Null when no news has come yet. */
export function laterNews(a: FeedAction | null, outs: readonly FeedMessage[]): string | null {
  if (!a || a.status !== "DONE" || !a.result || !LATER_NEWS_TOOLS.includes(a.tool)) return null;
  const newest = outs[outs.length - 1]?.body.trim() ?? "";
  if (!newest) return null;
  const going = a.result.trim().slice(0, 40);
  const asked = a.readback.trim().slice(0, 40);
  // (nor the "Set — …" said when a call set for later was approved: lib/assistant/later)
  return newest.startsWith(going) || (asked && newest.includes(asked)) || newest.startsWith("Set — ") ? null : newest;
}

function finish(d: Draft, waiting: ReadonlySet<string>, stale: boolean): BoardTask {
  const a = d.action;
  const tools = [...new Set(d.outs.flatMap((m) => m.tools ?? []))];
  // Each record once — and by its name wherever one of them knows it (a change is given an id; the look-up before
  // it read the name).
  const records: WorkItem[] = [];
  const seen = new Map<string, number>();
  for (const r of [...(a?.records ?? []), ...d.outs.flatMap((m) => m.records ?? [])]) {
    const key = `${r.kind}:${r.id}`;
    const had = seen.get(key);
    if (had === undefined) {
      seen.set(key, records.length);
      records.push(r);
    } else if (!records[had].label && r.label) records[had] = { ...records[had], label: r.label };
  }
  // The newest reply is the card's answer (a build says "On it…" first and its result later); a change's own words
  // when it has run.
  const last = d.outs[d.outs.length - 1] ?? null;
  // (answered further down: settled here, with the words it read back — what the yes or the no did is told there)
  const state = d.answered ? "done" : stateOf(d, waiting, stale);
  // (a desk call's news — how it went — replaces its "calling now" once it comes)
  const news = d.answered ? null : laterNews(a, d.outs);
  const ran = news ? news : a && (a.status === "DONE" || a.status === "FAILED") && a.result ? a.result : null;
  const said = d.answered
    ? // (the read-back keeps the words it read back; an earlier yes keeps what came back to it — "That PIN isn't right")
      d.reply
      ? (last?.body ?? a?.readback ?? null)
      : (a?.readback ?? last?.body ?? null)
    : // (a yes or a no of its own says what it did — never the read-back again; still waiting, what came back to it)
      d.reply
      ? state === "needs"
        ? (last?.body ?? null)
        : (ran ?? last?.body ?? null)
      : state === "needs"
        ? (a?.readback ?? last?.body ?? null)
        : (ran ?? last?.body ?? a?.readback ?? null);
  const text = state === "failed" && !said ? "No answer came back. Ask again." : said ? cardText(said) : null;
  const kind = kindOf(a, tools, records);
  const opens = state === "working" || state === "off" ? [] : opensFor(records, text, a ? [] : tools, a?.link ?? null, kind);
  const ms = d.outs.reduce<number | null>((sum, m) => (typeof m.ms === "number" ? (sum ?? 0) + m.ms : sum), null);
  const base = { state, kind, asked: d.asked, action: a, opens };
  // What a build of this request made — from the build's own words, wherever they are (its result, or the reply that
  // carried the send it offered).
  const over = state === "done" || state === "needs";
  const made = over ? (madeFrom(a && isBuild(a.tool) ? a.result : null) ?? [...d.outs].reverse().map((m) => madeFrom(m.body)).find(Boolean) ?? null) : null;
  const pop = over && (made !== null || (tools.includes("open_record") && opens.some((o) => o.about)));
  return {
    id: d.id,
    uid: d.id,
    asked: d.asked,
    title: d.asked ? titleOf(d.asked) : a ? (TOOL_LABEL[a.tool] ?? "Change") : "From your operator",
    state,
    kind,
    // (a call that was placed and has not been heard of yet is still being made)
    // (a call set for later is "Set" until it is placed — then "Calling" until its news comes)
    chip: state === "done" && a && LATER_NEWS_TOOLS.includes(a.tool) && a.status === "DONE" && !news ? CALLING_CHIP : chipOf(state, kind, a, opens.some((o) => o.about)),
    text,
    line: text ? firstLine(text) : null,
    action: a,
    waiting: state === "needs",
    ...(d.answered ? { answered: true } : {}),
    progress: d.answered ? null : progressOf(a),
    steps: (a && !tools.length ? [a.tool] : tools).map((t) => ({ label: TOOL_LABEL[t] ?? t, done: true })),
    opens,
    // (settled above a yes or a no of its own: its records are shown once, under what the yes did)
    cards: state === "working" || state === "off" || d.answered ? [] : cardsFor({ cards: d.outs.flatMap((m) => m.cards ?? []), records, action: a, text, built: builtOf(d.outs), asked: d.asked }),
    next: nextFor(base),
    show: showFor(base),
    made,
    pop,
    at: last?.createdAt ?? d.at,
    ms,
  };
}

export interface BoardInput {
  feed: AssistantFeed | null;
  /** The request that is out right now (shown before the server has it), and how it is going. */
  pending?: string | null;
  turn?: LiveTurn | null;
  /** Requests waiting their turn, oldest first. */
  queue?: readonly { id: string; text: string }[];
  /** A Do it / Cancel is on its way for this change. */
  answering?: string | null;
  /** The newest request in the conversation is still being answered elsewhere (a build's "On it…" is in already). */
  busy?: boolean;
  /** THE BOARD (2026-12-07, lib/assistant/many): every request asked on this page that is not over — out now (each
   *  with how it is going), waiting its turn, or one that didn't go. With it, `pending` / `turn` / `queue` are not
   *  read, and a message with no answer is taken to be still out for a while (it may have been asked elsewhere). */
  lives?: readonly BoardLive[];
  /** Yes or no on its way for these changes (several may be answered at once on the board). */
  answeringAll?: ReadonlySet<string>;
  /** The names this page gave to requests the conversation now has: message id → `BoardLive.key`. */
  alias?: ReadonlyMap<string, string>;
  /** THE DESK'S CONVERSATION (owner, 2026-12-09: "buttons like … do it are supposed to create new message instead of
   *  working with existing card from the top messages, to make it easier for person to navigate what's happening"):
   *  a yes or a no — tapped or said — is a message of its own at the bottom, and what it does is told under it; the
   *  read-back it answers settles where it is. Not on the board, whose cards keep their place. */
  split?: boolean;
  now?: Date;
}

/** A request asked on the board, for as long as the page knows more about it than the conversation does. */
export interface BoardLive {
  /** Its name on this page, kept for the whole visit. */
  key: string;
  text: string;
  /** How it is going (null while it waits its turn). */
  turn: LiveTurn | null;
  /** Its message in the conversation, once the server said it kept it. */
  inId: string | null;
  state: "line" | "out" | "failed";
  /** Why it didn't go. */
  error?: string | null;
}

/** The conversation, the request that is out and the ones in line — as the board's cards, newest first. */
export function boardFrom(input: BoardInput): Board {
  const { feed, pending = null, turn = null, queue = [], answering = null, busy = false, split = false } = input;
  const now = input.now ?? new Date();
  // Every read-back still waiting (one, unless requests were asked side by side); a conversation read before the
  // list existed names only the newest.
  const waitingIds: ReadonlySet<string> = new Set(feed?.waiting ? feed.waiting.map((a) => a.id) : feed?.awaiting ? [feed.awaiting.id] : []);
  const drafts: Draft[] = [];
  const byAction = new Map<string, Draft>();
  /** A request's card by its own message (2026-12-07): a reply names the message it answers, so answers that come
   *  back in another order than they were asked still land on their own card. */
  const byMessage = new Map<string, Draft>();
  let current: Draft | null = null;
  const lines = feed?.messages ?? [];
  /** Did this yes or no really answer that change? A tap only ever answers a read-back (buttons are on nothing else) —
   *  once per read-back, or again after a PIN that did not match; a said "yes" / "ok thanks" only when the change still
   *  waits, or its answer names the change. Anything else after a change that is over is a request of its own. */
  const answers = (i: number, to: Draft): boolean => {
    const a = to.action;
    if (!a) return false;
    if (isTapLine(lines[i].body)) return !to.answered && (!to.reply || to.outs.length > 0);
    if (to.answered || to.reply) return false;
    if (a.status === "AWAITING" || waitingIds.has(a.id)) return true;
    const next = lines.slice(i + 1).find((x) => x.direction === "OUT");
    return Boolean(next && (next.about === a.id || next.action?.id === a.id));
  };
  for (const [i, m] of lines.entries()) {
    if (m.direction === "IN") {
      if (isAnswerLine(m.body, Boolean(drafts[drafts.length - 1]?.action))) {
        // What follows answers the last card that carries a change (its Done, its "OK — I won't do it").
        const to = [...drafts].reverse().find((d) => d.action) ?? null;
        if (split && to?.action && !answers(i, to)) {
          // (the desk: not an answer after all — a request of its own)
          current = { id: m.id, asked: m.body, at: m.createdAt, outs: [], action: null };
          drafts.push(current);
          byMessage.set(m.id, current);
          continue;
        }
        if (split && to?.action) {
          // The desk: the yes or the no is a message of its own, and the change's news lands under it from now on.
          to.answered = true;
          current = { id: m.id, asked: m.body, at: m.createdAt, outs: [], action: to.action, reply: true };
          drafts.push(current);
          byMessage.set(m.id, current);
          byAction.set(to.action.id, current);
          continue;
        }
        current = to ?? current;
        continue;
      }
      current = { id: m.id, asked: m.body, at: m.createdAt, outs: [], action: null };
      drafts.push(current);
      byMessage.set(m.id, current);
      continue;
    }
    // A reply about a change belongs to the card that change is on, wherever it lands (a build reports minutes later;
    // the answer to a tap names the read-back that was tapped); then the card of the message it answers.
    let target: Draft | null = (m.action ? byAction.get(m.action.id) : null) ?? (m.about ? byAction.get(m.about) : null) ?? (m.re ? byMessage.get(m.re) : null) ?? current;
    if (!target) {
      // Said by the Operator on its own: the morning summary, an alert, a reminder that came due.
      target = { id: m.id, asked: null, at: m.createdAt, outs: [], action: null };
      drafts.push(target);
    }
    target.outs.push(m);
    if (m.action) {
      target.action = m.action;
      byAction.set(m.action.id, target);
    }
    // What the Operator said on its own stands alone: the next line it says unasked is another card.
    if (target.asked === null && !m.action) current = null;
  }

  const lives = input.lives ?? null;
  const alias = input.alias ?? null;
  const answeringAll = input.answeringAll ?? null;
  const onWay = (id: string | undefined) => Boolean(id && (id === answering || answeringAll?.has(id)));
  /** A yes or a no that is out right now (tapped: "Do it" / "Cancel"; said: "yes, send it"). */
  const answerOut = pending !== null && answering !== null && isAnswerLine(pending, true);
  /** A request of this page that the conversation already has a line for. */
  const liveOf = new Map<string, BoardLive>();
  for (const l of lives ?? []) if (l.inId && l.state === "out") liveOf.set(l.inId, l);
  const shown = new Set<string>();
  /** A request that is out, drawn from what the page is being told: its look-ups, its words so far, a read-back
   *  just planned. */
  const liveTask = (base: { id: string; uid: string; asked: string; at: string }, t: LiveTurn | null): BoardTask => {
    const card = t?.cards[t.cards.length - 1] ?? null;
    return {
      ...base,
      title: titleOf(base.asked),
      state: "working",
      kind: card ? kindOf(card, [], []) : kindOf(null, (t?.steps ?? []).flatMap((x) => (x.tool ? [x.tool] : [])), []),
      chip: "Working",
      text: t?.words ? cardText(t.words) : null,
      line: t?.words ? firstLine(cardText(t.words)) : null,
      action: card,
      waiting: false,
      progress: liveProgress(t),
      steps: (t?.steps ?? []).filter((x) => x.kind !== "build").map((x) => ({ label: x.label, done: x.done })),
      opens: [],
      cards: [],
      next: [],
      show: showFor({ state: "working", action: card, opens: [] }),
      made: null,
      pop: false,
      ms: null,
    };
  };

  const lastId = drafts[drafts.length - 1]?.id ?? null;
  const tasks: BoardTask[] = drafts.map((d) => {
    const uid = alias?.get(d.id) ?? d.id;
    const live = liveOf.get(d.id);
    // Still being answered on this page, and nothing of it is in the conversation yet but their own words.
    if (live && !d.outs.length && !d.action) {
      shown.add(live.key);
      return liveTask({ id: d.id, uid: live.key, asked: d.asked ?? live.text, at: d.at }, live.turn);
    }
    if (live) shown.add(live.key);
    // On the board a message with no answer may be out elsewhere (another device, a page since reloaded): it is
    // "working" for a while, then it didn't go. Before the board: only the newest, while a request is out.
    const stale = lives ? now.getTime() - new Date(d.at).getTime() >= OUT_FOR_MS : !(busy && d.id === lastId);
    const t = { ...finish(d, waitingIds, stale), uid };
    if (onWay(d.action?.id)) {
      if (split) {
        // The desk: the yes or the no, out — its own message works on it, its buttons at rest until it is back…
        // (one that already had its answer — a PIN that did not match — settles like a read-back: the new tap is below)
        if (d.reply && !(answerOut && t.waiting && d.outs.length > 0)) return { ...t, state: t.state === "needs" ? ("working" as const) : t.state, chip: "On it", waiting: false, next: [] };
        // …and the read-back it answers settles at once (the yes or the no goes out below it, just after this list);
        // tapped while another request is still out, it rests until its turn comes.
        if (!answerOut) return { ...t, chip: "On it", waiting: false, next: [] };
        return t.waiting ? { ...t, state: "done" as const, answered: true, waiting: false, next: [], cards: [] } : t;
      }
      // A yes or a no on its way: the card stays where it is, its buttons at rest, until the answer is back.
      return { ...t, chip: "On it", waiting: false, next: [] };
    }
    return t;
  });

  if (lives) {
    for (const l of lives) {
      if (shown.has(l.key)) continue;
      const at = now.toISOString();
      if (l.state === "out") tasks.push(liveTask({ id: l.key, uid: l.key, asked: l.text, at }, l.turn));
      else {
        const failed = l.state === "failed";
        const text = failed ? (l.error ?? "That didn't go through. Check your connection and try again.") : null;
        tasks.push({
          id: l.key,
          uid: l.key,
          asked: l.text,
          title: titleOf(l.text),
          state: failed ? "failed" : "next",
          kind: "answer",
          chip: failed ? "Didn't go" : "Next",
          text,
          line: text,
          action: null,
          waiting: false,
          progress: null,
          steps: [],
          opens: [],
          cards: [],
          next: failed ? [{ label: "Try again", say: l.text }] : [],
          show: null,
          made: null,
          pop: false,
          at,
          ms: null,
        });
      }
    }
  } else {
    // The request that is out now — unless it is a yes or a no (that one shows on its own card, above; on the desk, as a
    // message of its own below, its change's card under it).
    // (until the conversation has the yes or the no as a line of its own)
    const holder = split && answerOut ? ([...drafts].reverse().find((d) => d.action?.id === answering) ?? null) : null;
    const change = holder && (!holder.reply || (holder.outs.length > 0 && waitingIds.has(holder.action?.id ?? ""))) ? holder.action : null;
    if (change && pending) tasks.push({ ...liveTask({ id: "live", uid: "live", asked: pending, at: now.toISOString() }, null), action: change, kind: kindOf(change, [], []), chip: "On it" });
    else if (pending && (split || !answering) && !isAnswerLine(pending, waitingIds.size > 0)) tasks.push(liveTask({ id: "live", uid: "live", asked: pending, at: now.toISOString() }, turn));
    for (const q of queue) {
      tasks.push({ id: q.id, uid: q.id, asked: q.text, title: titleOf(q.text), state: "next", kind: "answer", chip: "Next", text: null, line: null, action: null, waiting: false, progress: null, steps: [], opens: [], cards: [], next: [], show: null, made: null, pop: false, at: now.toISOString(), ms: null });
    }
  }

  tasks.reverse();
  const today = now.toDateString();
  const counts = { working: 0, needs: 0, done: 0, failed: 0 };
  for (const t of tasks) {
    if (t.state === "working" || t.state === "next") counts.working += 1;
    else if (t.state === "needs") counts.needs += 1;
    else if (t.state === "failed") counts.failed += 1;
    else if (t.state === "done" && new Date(t.at).toDateString() === today) counts.done += 1;
  }
  return { tasks, counts };
}

/** The count line under the title: only what there is ("2 working · 1 needs you"), or that all is quiet. */
export function countLine(c: Board["counts"]): string {
  const parts: string[] = [];
  if (c.working) parts.push(`${c.working} working`);
  if (c.done) parts.push(`${c.done} done today`);
  if (c.needs) parts.push(`${c.needs} ${c.needs === 1 ? "needs" : "need"} you`);
  if (c.failed) parts.push(`${c.failed} didn't go`);
  return parts.length ? parts.join(" · ") : "All quiet. Ask for anything.";
}

/** How long an answer took, in words ("1.2 s", "2 min"). */
export function tookWords(ms: number | null): string {
  if (ms === null) return "";
  if (ms < 950) return `${Math.max(0.1, Math.round(ms / 100) / 10)} s`;
  if (ms < 60_000) return `${Math.round(ms / 100) / 10} s`;
  return `${Math.round(ms / 60_000)} min`;
}

// ── a conversation, not only a button (2026-12-07) ──────────────────────────
// The owner: "would talk to me while it's doing something, asking for anything else". On the board the voice does
// not stop at the answer: when what it just said leaves the next word to them, the microphone opens by itself for a
// few seconds; while a build is still being made it asks whether there is anything else, and listens. The rules are
// here, pure and checked; the screen's voice (operator-app/use-board-voice) only follows them.

/** Said while a build is still being made, when the answer itself asked nothing. Made ahead, so they start at once. */
export const ELSE_LINES = ["Anything else while I work on that?", "What else can I do in the meantime?", "Anything else while that runs?"] as const;
/** Not asked again sooner than this. */
export const ELSE_EVERY_MS = 60_000;
/** A follow-up's microphone closes by itself after this long with nothing said — quietly. */
export const FOLLOW_IDLE_MS = 7000;
/** The voice follows up only on somebody who has been talking to it lately. */
export const VOICE_ACTIVE_MS = 3 * 60_000;

/** What was just said aloud leaves the next word to them: it asks, or it invites an answer ("Tell me their email
 *  and I'll send it.", "Go on."). Only its last two sentences count — a question three sentences back was answered
 *  by what came after it. */
export function expectsAnswer(said: string): boolean {
  const parts = said
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.!?…])\s+/)
    .filter(Boolean);
  if (!parts.length) return false;
  if (parts.slice(-2).some((p) => /\?["”')\]]*$/.test(p))) return true;
  return /^(tell me|give me|which one|go on)\b/i.test(parts[parts.length - 1]);
}

export type AfterSaid = "listen" | "ask-else" | "rest";

/** What the voice does when it has finished saying something and nothing else waits to be said.
 *  · `rest` — nothing: they were not talking to it lately, the last time it listened by itself nobody spoke, or what
 *    it said was a read-back (a change now waits on its own card: that yes is theirs to give with a tap or a new
 *    request, never whatever the room says next into a microphone they did not open).
 *  · `listen` — it asked, or invited an answer: the microphone opens for them.
 *  · `ask-else` — a build is still being made and the answer asked nothing: it asks whether there is anything else. */
export function afterSaid(i: { said: string; building: number; needsBefore: number; needsNow: number; voiceActive: boolean; quietBefore: boolean; askedElseAgoMs: number | null }): AfterSaid {
  if (!i.voiceActive || i.quietBefore) return "rest";
  if (i.needsNow > i.needsBefore) return "rest";
  if (expectsAnswer(i.said)) return "listen";
  if (i.building > 0 && (i.askedElseAgoMs === null || i.askedElseAgoMs >= ELSE_EVERY_MS)) return "ask-else";
  return "rest";
}

/** The builds still being made (a change that runs behind: a roof, a deck) — a look-up that takes a second is not
 *  something to keep them company through. */
export function buildingNow(tasks: readonly Pick<BoardTask, "state" | "action">[]): number {
  return tasks.filter((t) => t.state === "working" && t.action !== null && (t.action.status === "QUEUED" || t.action.status === "RUNNING")).length;
}
