// SUBCONTRACTORS, IN THREE STEPS (2026-11-18 — owner: "I can't find how to find subcontractors on the local market,
// contact them and request the quote … too many clicks and hard to understand what's going on … make it a smarter
// approach"). The project's card says where the office stands in the words a contractor uses — find them, ask them,
// pick one — and each step has ONE button. Pure: the counts, the step, the words, the text a person sends from their
// own phone.

/** What the card needs of a quote. */
export type FlowQuote = { status: string; amount: number | null; quotedAt: string | null; stageId: string | null };

const WAITING = new Set(["ASKED", "VIEWED", "REVISION"]);
const LIVE = new Set(["ASKED", "VIEWED", "QUOTED", "REVISION", "AWARDED", "INVOICED", "PAID"]);
const PICKED = new Set(["AWARDED", "INVOICED", "PAID"]);

/** A quote that came in within the last two days: it wears "new". */
export const FRESH_MS = 48 * 60 * 60 * 1000;
export function freshQuote(q: Pick<FlowQuote, "status" | "quotedAt">, now: number): boolean {
  if (q.status !== "QUOTED" || !q.quotedAt) return false;
  const at = Date.parse(q.quotedAt);
  return Number.isFinite(at) && now - at >= 0 && now - at < FRESH_MS;
}

export type SubsFlow = {
  /** Contractors on the company's list. */
  subs: number;
  /** Requests still alive (not declined, expired or cancelled). */
  asked: number;
  /** Of those, the ones the sub has not answered yet. */
  waiting: number;
  /** Opened by the sub, no price yet. */
  opened: number;
  /** A price is in and nobody is picked for it yet. */
  quoted: number;
  /** In within two days. */
  fresh: number;
  /** The lowest price among the ones in. */
  lowest: number | null;
  /** Awarded, invoiced or paid. */
  picked: number;
  /** Where the office stands: 1 find, 2 ask, 3 pick. */
  step: 1 | 2 | 3;
};

export function subsFlow(quotes: readonly FlowQuote[], contractors: number, now: number): SubsFlow {
  const live = quotes.filter((q) => LIVE.has(q.status));
  const quotedRows = live.filter((q) => q.status === "QUOTED");
  const prices = quotedRows.map((q) => q.amount).filter((n): n is number => n != null && n > 0);
  const quoted = quotedRows.length;
  const asked = live.length;
  return {
    subs: contractors,
    asked,
    waiting: live.filter((q) => WAITING.has(q.status)).length,
    opened: live.filter((q) => q.status === "VIEWED").length,
    quoted,
    fresh: quotedRows.filter((q) => freshQuote(q, now)).length,
    lowest: prices.length ? Math.min(...prices) : null,
    picked: live.filter((q) => PICKED.has(q.status)).length,
    step: quoted > 0 ? 3 : asked > 0 || contractors > 0 ? 2 : 1,
  };
}

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const money = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;

/** The three boxes' own lines. */
export function flowWords(f: SubsFlow): { find: string; ask: string; pick: string; head: string } {
  const find = f.subs ? `${n(f.subs, "sub")} on your list` : "Nobody on your list yet";
  const ask = !f.asked ? "Nobody asked yet" : `${f.asked} asked${f.opened ? ` · ${f.opened} opened it` : ""}${f.waiting ? ` · waiting on ${f.waiting}` : ""}`;
  const pick = f.quoted
    ? `${n(f.quoted, "quote")} in${f.lowest != null ? ` · lowest ${money(f.lowest)}` : ""}${f.picked ? ` · ${f.picked} picked` : ""}`
    : f.picked
      ? `${f.picked} picked`
      : f.asked
        ? "No price in yet — you get a text and an email when one comes"
        : "Prices come in here";
  const head = !f.asked && !f.picked ? "Find subs near the job, ask them for a price, pick the best — all from here" : [f.asked ? `${f.asked} asked` : null, f.quoted ? `${n(f.quoted, "quote")} in` : null, f.waiting ? `waiting on ${f.waiting}` : null, f.picked ? `${f.picked} picked` : null].filter(Boolean).join(" · ");
  return { find, ask, pick, head };
}

/** One stage's quotes in a line: "3 asked · 1 quote in · lowest $23,500 · waiting on 2". */
export function groupWords(quotes: readonly FlowQuote[]): string {
  const f = subsFlow(quotes, 0, 0);
  if (!f.asked) return "";
  return [`${f.asked} asked`, f.quoted ? `${n(f.quoted, "quote")} in` : null, f.quoted && f.lowest != null ? `lowest ${money(f.lowest)}` : null, f.waiting ? `waiting on ${f.waiting}` : null, f.picked ? `${f.picked} picked` : null].filter(Boolean).join(" · ");
}

// ── a text from the office's own phone ───────────────────────────────────────
// JobFlex texts a sub from the company's number only once the sub has agreed to texts (the texting rules); a sub
// found today has a phone and often no email. The person's OWN phone may text anyone they like: the link opens their
// Messages with the request written out.

/** Digits and a leading +, or null when it is no phone number. */
export function phoneDigits(phone: string | null | undefined): string | null {
  const raw = (phone ?? "").trim();
  const d = raw.replace(/[^\d]/g, "");
  if (d.length < 7 || d.length > 15) return null;
  return raw.startsWith("+") ? `+${d}` : d.length === 10 ? `+1${d}` : d.length === 11 && d.startsWith("1") ? `+${d}` : d;
}

/** What the text says: who is asking, for what, and the sub's own link. */
export function ownText(input: { project: string; work: string | null; link: string; dueBy?: string | null }): string {
  const work = (input.work ?? "").trim();
  return `Hi — could you give me a price for ${work ? `the ${work.toLowerCase()} on ` : "the work on "}${input.project.trim()}?${input.dueBy ? ` I need it by ${input.dueBy}.` : ""} The details, the plans and a box for your price are here: ${input.link}`;
}

/** `sms:` with the words in it — "?&body=" is the form both iPhone and Android take. */
export function smsHref(phone: string | null | undefined, body: string): string | null {
  const to = phoneDigits(phone);
  return to ? `sms:${to}?&body=${encodeURIComponent(body)}` : null;
}

/** How a sub can be reached, for a found sub's row and a sent request's note. */
export function reachWords(c: { phone?: string | null; email?: string | null }): "email and phone" | "email" | "phone only" | "no phone or email" {
  const p = !!phoneDigits(c.phone);
  const e = !!(c.email ?? "").trim();
  return p && e ? "email and phone" : e ? "email" : p ? "phone only" : "no phone or email";
}

// ── the trades a search starts from ──────────────────────────────────────────

/** The trades a builder most often subs out, for the first press when the project has no stages yet. */
export const COMMON_SUB_TRADES = ["Electrical", "Plumbing", "HVAC", "Concrete", "Carpentry", "Roofing", "Drywall", "Painting", "Flooring", "Insulation", "Tile", "Windows", "Siding", "Landscaping", "Demolition"] as const;

/** The trades to offer first: the stages' own (in the stages' order, once each), then the common ones. `known`: the
 *  trade names the finder takes (lib/tradeTypes). */
export function tradeChips(stageTrades: ReadonlyArray<string | null>, known: readonly string[], max = 12): string[] {
  const out: string[] = [];
  for (const t of [...stageTrades, ...COMMON_SUB_TRADES]) {
    if (!t || out.includes(t) || !known.includes(t)) continue;
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}
