// SAID = DONE, AND WHICH QUESTION A YES ANSWERS — THE PURE PART (2026-12-08). Owner, after an evening of spoken
// requests on the phone board: "when I tell him to send proposal. It asking me say yes or no. I'm saying yes, and
// it's not sending it, and then I'm just manually confirming, and it's still not sending. So keep it simple. If I
// said send it, just show it you send it and just confirm it's been sent."
//
// What had happened (production, that evening — statuses and times only): two estimates had each left their own
// "send it?" waiting, his "send the proposal" was read back as a third question, and his spoken "yes" was answered
// "2 things are waiting — which one?" (lib/assistant/many: a bare yes never picked one). Nothing was sent.
//
// Two rules, decided here — no database, no model; checked in qa/tests/logic/assistant-direct.check.ts:
//
//  · SAID OUTRIGHT (`saidOutright`). A send the person ORDERED in so many words ("send the Smith proposal", "email it
//    to her") is not read back for a yes: it is planned by the tool's own code as ever (the proposal found, an email
//    on file — a plan that cannot go is still said, and asks for what is missing), then done, and the answer is that
//    it was sent and to whom. A question about a send, a "don't", an "after" is not an order and goes the old way.
//    Only where the list below says so (never money: a PIN tool is not on it), only in the app (by text a change
//    keeps its read-back and its two minutes to UNDO), and only for one change — two planned together are read back.
//
//  · THE QUESTION ASKED LAST (`lastAsked`). When more than one read-back waits, a bare yes or no answers the one
//    asked last — as in any conversation — provided it was clearly the last: every other one was read back more than
//    LAST_ASKED_GAP_MS before it. Two read back in the same breath (side by side on the board) are still a question.

/** The changes an outright order does without a yes, each with the words that order it — English, and the board's
 *  other spoken languages where the verb is unmistakable. */
const ORDERS: Record<string, RegExp> = {
  send_proposal: /(?<![\p{L}\p{N}])(send|resend|re-send|email|e-mail|mail|forward|shoot|env[ií]a(?:le|selo|sela)?|enviar|m[aá]nda(?:le|selo|sela|me)?|mandar|отправ\p{L}*|пошли|вышли|скинь|відправ\p{L}*|надішли|envie|mande)(?![\p{L}\p{N}])/iu,
};

/** Words that make a sentence with "send" in it something other than an order to send now. */
const NOT_NOW =
  /(?<![\p{L}\p{N}])(don'?t|do not|not yet|never|no need|hold off|wait|before (?:you|we|i)|after (?:you|we|i|the|he|she|they)|once (?:he|she|they|the)|when (?:he|she|they|the)|unless|if (?:he|she|they|the|it)|did (?:you|we|i|he|she|they|it)|didn'?t|have (?:you|we|i)|has (?:it|he|she)|was (?:it|the)|were (?:they|the)|is (?:it|the)\b.*\bsent|should (?:i|we)|whether|no (?:lo |la )?(?:env|mand)\p{L}*|не (?:отправ|посыл|высыл|шли)\p{L}*|пока не|ne (?:pas )?env\p{L}*)(?![\p{L}\p{N}])/iu;

/** Names of the tools an outright order may do without a yes. */
export const DIRECT_TOOLS: readonly string[] = Object.keys(ORDERS);

/** Whether the person's own words order this change outright, now. */
export function saidOutright(tool: string, text: string): boolean {
  const order = ORDERS[tool];
  if (!order) return false;
  const t = text.replace(/\s+/g, " ").trim();
  if (!t || t.length > 400) return false;
  // A question about a send is answered, not obeyed. ("Can you send it?" and "would you send it" are orders.)
  if (/\?\s*$/.test(t) && !/^(can|could|will|would|please)\b/i.test(t)) return false;
  return order.test(t) && !NOT_NOW.test(t);
}

/** A bare yes or no answers the newest read-back only when every other one was read back at least this long before. */
export const LAST_ASKED_GAP_MS = 10_000;

/**
 * Which read-back a bare yes or no answers. `open` is every one still waiting, the newest first; `together` the ids
 * read back as one with the newest (its chain: one yes does them all). The newest — when nothing else waits, or when
 * it was clearly asked last; null when two were asked in the same breath: that one is a question.
 */
export function lastAsked<T extends { id: string; createdAt: Date | string }>(open: readonly T[], together: readonly string[]): T | null {
  const newest = open[0];
  if (!newest) return null;
  const mine = open.filter((a) => a.id === newest.id || together.includes(a.id));
  const others = open.filter((a) => !mine.includes(a));
  if (!others.length) return newest;
  const at = (a: T) => new Date(a.createdAt).getTime();
  const askedAt = Math.min(...mine.map(at));
  const before = Math.max(...others.map(at));
  return askedAt - before >= LAST_ASKED_GAP_MS ? newest : null;
}
