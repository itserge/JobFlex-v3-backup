// WHAT CAME AND WHAT DIDN'T (2026-11-19 — owner, with a real project's card: "we did test to smart space closet and
// they returned their quote and price and it didn't appear here, so make it smart and show what comes, what's not").
// Each sub's row on the project's Subcontractors card says, step by step, where their price stands: the ask went out
// (by email, by text — or why a way was held), they opened it, their price came in (or not yet, and how long they
// have), it was awarded — and what they sent back besides a price: their texts to the company, their letters. Pure:
// the server reads the mail log, the text log and the letters that came in (lib/projectSubs/server subsOf); the card
// draws it (components/v3/project-links/project-subs-card).

export type ReachState = "sent" | "delivered" | "held" | "failed";
/** One way the ask went out: its state, why it was held or failed (in the office's words), and when. */
export type ReachWay = { state: ReachState; why: string | null; at: string };
export type QuoteReach = { email: ReachWay | null; text: ReachWay | null };
/** Something the sub sent back besides a price — a text to the company, or a letter (replies by email). `when` is
 *  in the company's own time. */
export type QuoteReply = { via: "text" | "email"; at: string; when: string; words: string };
/** The trail's moments in the company's own time ("Nov 19, 6:46 AM"), written by the server so the page and the
 *  browser draw the same words. */
export type TrailWhen = { sent: string | null; viewed: string | null; quoted: string | null; awarded: string | null; reminded: string | null };

const isoOf = (d: Date | string) => (typeof d === "string" ? d : d.toISOString());

/** The mail log's row for the ask (lib/emailLog): sent, failed after the retries, or skipped (held back). A letter
 *  the dev outbox kept counts as sent — it is the test copy's way of sending. */
export function emailReach(row: { status: string; providerId?: string | null; createdAt: Date | string } | null | undefined): ReachWay | null {
  if (!row) return null;
  const at = isoOf(row.createdAt);
  const pid = row.providerId ?? "";
  if (row.status === "sent" || pid.startsWith("dev-outbox:")) return { state: "sent", why: null, at };
  if (row.status === "failed") return { state: "failed", why: "the email did not go out", at };
  return { state: "held", why: pid.startsWith("mail-block") ? "on the do-not-email list" : "not sent", at };
}

/** Why lib/sms/send held a text back, in the office's words. */
const TEXT_HELD: Record<string, string> = {
  "no-consent": "no yes to texts yet",
  "plan-ended": "texts paused, the plan has ended",
  "no-number": "no texting number yet",
  "not-on-plan": "texting is not on the plan",
  allowance: "this month's texts are used up",
  trial: "no texts on the trial without a card",
  "opted-out": "they texted STOP",
  "not-configured": "texting is off on this copy",
  "test-environment": "a test, not sent",
};

/** The text log's row for the ask (SmsMessage): delivered, on its way, held back (and why), or failed. */
export function textReach(row: { status: string; error?: string | null; createdAt: Date | string } | null | undefined): ReachWay | null {
  if (!row) return null;
  const at = isoOf(row.createdAt);
  const err = row.error ?? "";
  switch (row.status) {
    case "DELIVERED":
      return { state: "delivered", why: null, at };
    case "SENT":
    case "QUEUED":
    case "MERGED":
      return { state: "sent", why: null, at };
    case "HELD":
      return { state: "held", why: "goes out after quiet hours", at };
    case "SKIPPED":
      return { state: "held", why: err.startsWith("cap-") ? "today's text limit was reached" : (TEXT_HELD[err] ?? "held back"), at };
    default:
      return { state: "failed", why: "the text did not go through", at };
  }
}

/** "Nov 19, 6:46 AM" in the company's own time zone. */
export function whenWords(at: string | Date | null | undefined, tz: string): string | null {
  if (!at) return null;
  const d = typeof at === "string" ? new Date(at) : at;
  if (Number.isNaN(d.getTime())) return null;
  const opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };
  let out: string;
  try {
    out = d.toLocaleString("en-US", { ...opts, timeZone: tz });
  } catch {
    out = d.toLocaleString("en-US", { ...opts, timeZone: "UTC" });
  }
  // Newer ICU puts a narrow no-break space before AM/PM; one plain space everywhere.
  return out.replace(/[  ]/g, " ");
}

/** A text's or a letter's words for the card: one line, at most `max` letters. */
export function replyWords(body: string | null | undefined, max = 280): string {
  const one = (body ?? "").replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1).trimEnd()}…` : one;
}

/** Each reply goes on the sub's latest ask sent before it — of all the company's asks to them, so a text about
 *  another job never lands on this one. Newest first per ask. */
export function attributeReplies<R extends { contractorId: string; at: string }>(asks: ReadonlyArray<{ id: string; contractorId: string; sentAt: string | null }>, replies: readonly R[]): Map<string, R[]> {
  const byContractor = new Map<string, Array<{ id: string; t: number }>>();
  for (const a of asks) {
    const t = a.sentAt ? Date.parse(a.sentAt) : Number.NaN;
    if (!Number.isFinite(t)) continue;
    byContractor.set(a.contractorId, [...(byContractor.get(a.contractorId) ?? []), { id: a.id, t }]);
  }
  const out = new Map<string, R[]>();
  for (const r of replies) {
    const t = Date.parse(r.at);
    if (!Number.isFinite(t)) continue;
    let best: { id: string; t: number } | null = null;
    for (const a of byContractor.get(r.contractorId) ?? []) if (a.t <= t && (!best || a.t > best.t)) best = a;
    if (best) out.set(best.id, [...(out.get(best.id) ?? []), r]);
  }
  for (const [k, v] of out) out.set(k, [...v].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)));
  return out;
}

/** "7 days left", "due tomorrow", "due today", "2 days late" — the reply-by day against today (ISO days). */
export function dueWords(dueBy: string | null | undefined, today: string): string | null {
  if (!dueBy) return null;
  const d = Math.round((Date.parse(`${dueBy.slice(0, 10)}T00:00:00Z`) - Date.parse(`${today.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
  if (!Number.isFinite(d)) return null;
  if (d > 1) return `${d} days left`;
  if (d === 1) return "due tomorrow";
  if (d === 0) return "due today";
  return d === -1 ? "1 day late" : `${-d} days late`;
}

/** What the trail needs of a quote. */
export type TrailQuote = { status: string; amount: number | null; dueBy: string | null; viewedAt: string | null; overdue: boolean; versions: number; when: TrailWhen };

export type TrailTone = "waiting" | "opened" | "priced" | "revision" | "won" | "closed" | "late";

/** The row's colour and its word: who is waiting on whom. */
export function pillOf(q: Pick<TrailQuote, "status" | "amount" | "overdue">): { tone: TrailTone; words: string } {
  switch (q.status) {
    case "AWARDED":
      return { tone: "won", words: "Awarded" };
    case "INVOICED":
      return { tone: "won", words: "Invoice in" };
    case "PAID":
      return { tone: "won", words: "Paid" };
    case "DECLINED":
      return { tone: "closed", words: "Declined" };
    case "EXPIRED":
      return { tone: "closed", words: "Expired" };
    case "CANCELLED":
      return { tone: "closed", words: "Withdrawn" };
    case "QUOTED":
      return { tone: "priced", words: q.amount != null ? "Price in" : "Estimate in" };
    case "REVISION":
      return { tone: "revision", words: "Revision asked" };
    case "VIEWED":
      return q.overdue ? { tone: "late", words: "Overdue" } : { tone: "opened", words: "Opened" };
    default:
      return q.overdue ? { tone: "late", words: "Overdue" } : { tone: "waiting", words: "Not opened yet" };
  }
}

export type TrailStep = { key: "sent" | "opened" | "price" | "awarded"; label: string; state: "done" | "now" | "todo" | "skip"; caption: string | null };

const money = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: n % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 });
const OPENED_PAST = new Set(["QUOTED", "REVISION", "AWARDED", "INVOICED", "PAID"]);
const WON = new Set(["AWARDED", "INVOICED", "PAID"]);

/** The four steps of a sub's price — sent, opened, price, awarded — each done, the one waited on, still to come, or
 *  skipped (passed, expired, withdrawn), with its few words. */
export function trailOf(q: TrailQuote, today: string): TrailStep[] {
  const closed = q.status === "DECLINED" || q.status === "EXPIRED" || q.status === "CANCELLED";
  const opened = Boolean(q.viewedAt);
  const priced = q.amount != null || q.versions > 0;
  const due = dueWords(q.dueBy, today);
  const sent: TrailStep = { key: "sent", label: "Sent", state: "done", caption: q.when.sent };
  // A price that came without the link being opened (by email, or put on by the office from a call or a text): the
  // step was not needed — greyed, never "opened".
  const open: TrailStep = opened
    ? { key: "opened", label: "Opened", state: "done", caption: q.when.viewed ?? "opened" }
    : OPENED_PAST.has(q.status)
      ? { key: "opened", label: "Opened", state: "skip", caption: null }
      : { key: "opened", label: "Opened", state: closed ? "skip" : "now", caption: closed ? null : "not yet" };
  const closedWords = q.status === "DECLINED" ? "declined" : q.status === "EXPIRED" ? "expired" : "withdrawn";
  const price: TrailStep = priced
    ? { key: "price", label: "Price", state: "done", caption: q.amount != null ? money(q.amount) : "estimate in, price to confirm" }
    : closed
      ? { key: "price", label: "Price", state: "skip", caption: closedWords }
      : q.status === "REVISION"
        ? { key: "price", label: "Price", state: "now", caption: "revision asked" }
        : { key: "price", label: "Price", state: opened ? "now" : "todo", caption: due ? `not yet · ${due}` : "not yet" };
  const award: TrailStep = WON.has(q.status)
    ? { key: "awarded", label: "Awarded", state: "done", caption: q.when.awarded ?? (q.status === "PAID" ? "paid" : "awarded") }
    : closed
      ? { key: "awarded", label: "Awarded", state: "skip", caption: null }
      : q.status === "QUOTED" && q.amount != null
        ? { key: "awarded", label: "Awarded", state: "now", caption: "your pick" }
        : { key: "awarded", label: "Awarded", state: "todo", caption: null };
  if (priced && q.status === "REVISION") price.caption = `${price.caption} · revision asked`;
  return [sent, open, price, award];
}

/** How the ask went, each way in a few words: "Email", "Text delivered", "Text held: no yes to texts yet". */
export function reachParts(r: QuoteReach): Array<{ way: "email" | "text"; ok: boolean; words: string }> {
  const out: Array<{ way: "email" | "text"; ok: boolean; words: string }> = [];
  if (r.email) out.push(r.email.state === "sent" ? { way: "email", ok: true, words: "Email" } : { way: "email", ok: false, words: `Email ${r.email.state}: ${r.email.why ?? ""}`.trim() });
  if (r.text) {
    if (r.text.state === "delivered") out.push({ way: "text", ok: true, words: "Text delivered" });
    else if (r.text.state === "sent") out.push({ way: "text", ok: true, words: "Text" });
    else out.push({ way: "text", ok: false, words: `Text ${r.text.state}: ${r.text.why ?? ""}`.trim() });
  }
  return out;
}
