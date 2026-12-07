// SEVERAL REQUESTS AT ONCE — THE PURE PART (2026-12-07). Owner, with the design of the Operator's phone screen
// ("Your business, in motion." — two tasks running, two complete, one waiting for him): "this is multifunction at the
// same time. So check and make it smart … and make sure it works super fast."
//
// Until now the Operator answered one request at a time: one conversation a person, one read-back open at once, and
// the screen kept a line ("Next") for whatever was asked meanwhile. On the board (components/v3/operator-app/
// operator-board) a request goes out the moment it is asked, beside the ones still being answered. What that takes,
// and what is decided here — pure, no database, no browser, checked in qa/tests/logic/assistant-many.check.ts:
//
//  · WHICH REQUESTS MAY GO SIDE BY SIDE (`standsAlone`). "Check overdue invoices" beside "Build a deck estimate":
//    yes. "Send it", "to Smith", "yes", "the second one": no — they lean on what is still being answered, so they
//    wait for it. In doubt a request waits: one after another is always right, only slower.
//  · WHAT EACH REQUEST IS TOLD OF THE CONVERSATION (`historyFor`). Answers come back in any order, so a reply is
//    kept with the message it answers (shared MessageMeta `re`) and the conversation is put back in pairs; a request
//    still out elsewhere is left out of another's reading — the model never sees a question with no answer and
//    answers it twice.
//  · WHICH READ-BACK A NEW ONE REPLACES (`sameThing`). One read-back used to be open at a time: a new one expired
//    the one before. Asked side by side, each keeps its own until it is answered — a new one replaces only the one
//    it corrects (the same change about the same record).
//  · WHICH OF TWO CONVERSATIONS IS THE NEWER (`fresherFeed`): two answers may arrive out of order.

import { quickReply, reOf, type AssistantFeed, type FeedAction } from "@/lib/assistant/shared";

/** How many requests are answered at once for one person; more wait their turn ("Next"). */
export const MANY_AT_ONCE = 4;
/** A request with no answer yet is taken to be still out for this long on the board (nearly all end in seconds; the
 *  server gives a turn five minutes at most). After it: "Didn't go". */
export const OUT_FOR_MS = 90_000;
/** …and is left out of another request's reading of the conversation for this long. */
export const IN_FLIGHT_MS = 6 * 60_000;

/** A word a sentence opens with when it goes on from the one before. */
const OPENS_ON = /^(and|also|then|but|or|so|plus|to|for|with|at|on|in|by|from|instead|actually|no|not|nope|yes|yeah|ok|okay|make it|change it|same|again|one more|another one|и|а|но|или|тоже|также|ещё|еще|вместо|нет|да|для|на|в|к|с)(?![\p{L}\p{N}])/iu;
/** A word that points at something said before. */
const POINTS_BACK = /(?<![\p{L}\p{N}])(it|its|that|this(?!\s+(?:week|month|year|morning|afternoon|evening|weekend|quarter|season|time|monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?![\p{L}\p{N}]))|those|these|them|they|their|him|his|her|hers|he|she|same|again|instead|that one|this one|the one|the first|the second|the third|the last one|one more|another one|его|ее|её|ему|ей|их|им|это|этот|эту|этого|этому|тот|ту|те|них|снова|опять)(?![\p{L}\p{N}])/iu;

/** Whether a request can be answered beside the ones still out: it names what it is about by itself. A yes, a no, a
 *  number, one word, a sentence that goes on from the last one or points back at it — those wait for what they
 *  answer. */
export function standsAlone(raw: string): boolean {
  const t = raw.replace(/\s+/g, " ").trim();
  if (!t) return false;
  if (quickReply(t) !== null) return false;
  if (t.split(" ").length < 2) return false;
  if (OPENS_ON.test(t)) return false;
  return !POINTS_BACK.test(t);
}

// ── the conversation, as one request reads it ───────────────────────────────

export interface HistoryRow {
  id: string;
  direction: string;
  body: string;
  createdAt: Date | string;
  metaJson?: string | null;
}

/**
 * The conversation a request is given, oldest first. `rows` are the newest lines, oldest first, without the request's
 * own. Every reply stands right after the message it answers, whatever order they were kept in. With `dropOpen` (a
 * request asked beside others) a message still waiting for its answer is left out: it is being answered elsewhere.
 * A line kept before replies named their message is paired the old way — by what follows it.
 */
export function historyFor(rows: readonly HistoryRow[], opts: { dropOpen: boolean; nowMs: number; keep: number }): { direction: "IN" | "OUT"; body: string }[] {
  const asked = new Set(rows.filter((r) => r.direction === "IN").map((r) => r.id));
  /** The message in this window a reply names, if it names one. */
  const names = (r: HistoryRow) => {
    const to = r.direction === "OUT" ? reOf(r.metaJson) : null;
    return to && asked.has(to) ? to : null;
  };
  const answers = new Map<string, HistoryRow[]>();
  for (const r of rows) {
    const to = names(r);
    if (!to) continue;
    const list = answers.get(to);
    if (list) list.push(r);
    else answers.set(to, [r]);
  }
  const out: { direction: "IN" | "OUT"; body: string }[] = [];
  const put = (r: HistoryRow) => out.push({ direction: r.direction === "IN" ? "IN" : "OUT", body: r.body });
  rows.forEach((r, i) => {
    if (r.direction !== "IN") {
      // Placed with its message below; a reply that names none stays where it was kept.
      if (!names(r)) put(r);
      return;
    }
    const own = answers.get(r.id) ?? [];
    if (!own.length && opts.dropOpen) {
      const next = rows[i + 1];
      const answeredTheOldWay = Boolean(next && next.direction !== "IN" && !names(next));
      const young = opts.nowMs - new Date(r.createdAt).getTime() < IN_FLIGHT_MS;
      if (young && !answeredTheOldWay) return;
    }
    put(r);
    own.forEach(put);
  });
  return out.slice(-opts.keep);
}

// ── read-backs side by side ─────────────────────────────────────────────────

type Planned = Pick<FeedAction, "tool" | "facts"> & { records?: FeedAction["records"] };

/** Whether a read-back just planned is a new version of an older one still open — the same change about the same
 *  record (or, where neither names a record, the same first fact: "Add client · Dana Smith" twice). Anything else is
 *  another piece of work and keeps its own card. */
export function sameThing(next: Planned, old: Planned): boolean {
  if (next.tool !== old.tool) return false;
  const a = next.records ?? [];
  const b = old.records ?? [];
  if (a.length && b.length) return a.some((x) => b.some((y) => x.kind === y.kind && x.id === y.id));
  const fa = next.facts[0]?.v.trim().toLowerCase() ?? "";
  const fb = old.facts[0]?.v.trim().toLowerCase() ?? "";
  return fa === fb;
}

// ── two conversations, out of order ─────────────────────────────────────────

/** Whether `next` should replace `cur` on the screen: the one the server read later (its `at`); for a conversation
 *  read before that was told, the one whose newest line is newer. */
export function fresherFeed(cur: AssistantFeed | null, next: AssistantFeed): boolean {
  if (!cur) return true;
  if (typeof cur.at === "number" && typeof next.at === "number") return next.at >= cur.at;
  const a = cur.messages[cur.messages.length - 1]?.createdAt ?? "";
  const b = next.messages[next.messages.length - 1]?.createdAt ?? "";
  return b >= a;
}

/** What the Operator says to a bare yes or no when more than one read-back waits: it never guesses which. */
export function whichOneWords(readbacks: readonly string[], inApp: boolean): string {
  const lines = readbacks.slice(0, 5).map((r, i) => `${i + 1}) ${r}`);
  return `${readbacks.length} things are waiting for your OK:\n${lines.join("\n")}\n${inApp ? "Tap the one you mean — each has its own buttons." : "Open JobFlex to answer each one."}`;
}
