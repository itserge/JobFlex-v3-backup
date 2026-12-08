// ADMIN → USER ACTIVITY: WHAT A TRAIL ROW IS, AND WHAT IT COUNTS AS (owner, 2026-12-07: "the history shows what they
// do, but the summary shows accepted and 0 sent, 0 created … make sure the activity shows an accurate count and an
// accurate activity").
//
// The summary counted a proposal as created only where the trail held a row of the kind CREATED on it. Deck Studio,
// Fence Studio and Yard and Lawn Works make a proposal and write "Priced a deck …" (kind ESTIMATE) or the drawing's
// own row instead, so every proposal made there read 0 — while a change order's "Drafted change order" (CREATED, on
// the proposal) counted as one. "Estimates made" counted the roof measurements and HVAC sizings alone: a deck, a
// fence, a lawn, a kitchen and a Smart Proposal estimate were in the trail and in no count.
//
// So the counts that have a table read the table (lib: the page) — a proposal made, sent or accepted is a row of
// Proposal with its own dates, whatever tool wrote it and whatever it wrote to the trail — and the estimates the
// tables do not hold are read off the trail HERE, by the sentence each estimator writes. One place says which
// sentence is an estimate made, which only repeats a roof measurement or an HVAC sizing the tables already hold, and
// which is something else filed under the kind ESTIMATE (a payment plan, a commission, a lawn schedule).
//
// Pure: no database, no clock. qa/tests/logic/admin-activity-trail.check.ts pins every sentence, and fails when a new
// estimator writes one this file has not been told about.

export type TrailTone = "bp" | "ok" | "bad" | "wait" | "mute";
export interface TrailRow {
  kind: string;
  summary: string;
  proposalId: string | null;
  leadId: string | null;
  clientId: string | null;
}

/* ── the kind ESTIMATE, sentence by sentence ── */

/** What a row of the kind ESTIMATE is:
 *   made     — an estimator priced a job: counted in "Estimates made";
 *   tabled   — the trail's copy of a roof measurement or an HVAC sizing: their own tables count those, once;
 *   repriced — an estimate priced again or updated: work on one already counted;
 *   other    — filed under ESTIMATE, not an estimate: a payment plan, a commission, a lawn plan, a design link. */
export type EstimateStep = "made" | "tabled" | "repriced" | "other";

/** The sentence starts each estimator writes (the writers are listed in the check). `trade` names the estimator. */
const ESTIMATE_SENTENCES: ReadonlyArray<{ starts: string; step: EstimateStep; trade: string }> = [
  // The roof measurements (RoofMeasurement) and HVAC sizings (HvacEstimate) have tables: the page counts the rows.
  { starts: "Ordered an aerial roof measurement", step: "tabled", trade: "roof" },
  { starts: "Measured the roof at", step: "tabled", trade: "roof" },
  { starts: "Created a Google aerial roof estimate", step: "tabled", trade: "roof" },
  { starts: "Saved an HVAC estimate", step: "tabled", trade: "hvac" },
  { starts: "Updated an HVAC estimate", step: "repriced", trade: "hvac" },
  { starts: "Re-priced the roof", step: "repriced", trade: "roof" },
  { starts: "Re-priced the deck", step: "repriced", trade: "deck" },
  { starts: "Re-priced the lawn", step: "repriced", trade: "lawn" },
  { starts: "Re-priced", step: "repriced", trade: "other" },
  { starts: "Priced a fence", step: "made", trade: "fence" },
  { starts: "Priced a roof", step: "made", trade: "roof" },
  { starts: "Priced a deck", step: "made", trade: "deck" },
  { starts: "Priced a lawn", step: "made", trade: "lawn" },
  { starts: "Priced a kitchen", step: "made", trade: "kitchen" },
  { starts: "Priced ", step: "made", trade: "other" },
  { starts: "Drafted an AI proposal", step: "made", trade: "ai" },
  // Smart Proposal, the video and the blueprint estimator: "Saved a <kind of job> estimate …".
  { starts: "Saved a ", step: "made", trade: "smart" },
  { starts: "Saved an ", step: "made", trade: "smart" },
];

const sentenceOf = (summary: string) => ESTIMATE_SENTENCES.find((s) => summary.startsWith(s.starts)) ?? null;
/** What a row of the kind ESTIMATE is, by its sentence. */
export const estimateStep = (summary: string): EstimateStep => sentenceOf(summary)?.step ?? "other";
/** Which estimator wrote it ("deck", "fence", "roof", "lawn", "kitchen", "hvac", "smart", "ai"); "other" when unknown. */
export const estimateTrade = (summary: string): string => sentenceOf(summary)?.trade ?? "other";

/** Fence Studio writes no ESTIMATE row: the drawing saved with a new proposal is its estimate made. */
export const FENCE_PLAN_KIND = "FENCE_PLAN";
const FENCE_MADE = "Fence layout drawn for the proposal";

/** A trail row that is an estimate made, and by which estimator; null for every other row. */
export function madeEstimate(e: Pick<TrailRow, "kind" | "summary">): string | null {
  if (e.kind === "ESTIMATE") return estimateStep(e.summary) === "made" ? estimateTrade(e.summary) : null;
  if (e.kind === FENCE_PLAN_KIND) return e.summary.startsWith(FENCE_MADE) ? "fence" : null;
  return null;
}

/** The same rule as a database filter (Prisma's shape), so the count over the whole range and the trail agree:
 *  every "made" start, less the sentences a longer start files elsewhere ("Saved an HVAC estimate" is tabled). */
export function madeEstimateWhere(): { OR: Array<Record<string, unknown>> } {
  const made = ESTIMATE_SENTENCES.filter((s) => s.step === "made").map((s) => s.starts);
  // A start is shadowed when an earlier, longer sentence of another step begins with it.
  const not = ESTIMATE_SENTENCES.filter((s) => s.step !== "made" && made.some((m) => s.starts.startsWith(m))).map((s) => ({ summary: { startsWith: s.starts } }));
  return {
    OR: [
      { kind: "ESTIMATE", OR: made.map((m) => ({ summary: { startsWith: m } })), ...(not.length ? { NOT: not } : {}) },
      { kind: FENCE_PLAN_KIND, summary: { startsWith: FENCE_MADE } },
    ],
  };
}

/** The estimators in the order the page names them, each in the words of its screen. */
const TRADE_WORDS: ReadonlyArray<[string, string]> = [
  ["roof", "roof"], ["hvac", "hvac"], ["deck", "deck"], ["fence", "fence"], ["lawn", "lawn"], ["kitchen", "kitchen"], ["smart", "smart proposal"], ["ai", "AI draft"], ["other", "other"],
];
/** "5 deck · 2 roof · 1 hvac" — the estimates made, by estimator, the most first; "" for none. An estimator this
 *  file has no words for is counted with "other". */
export function estimateSplit(byTrade: Readonly<Record<string, number>>): string {
  const known = new Set(TRADE_WORDS.map(([k]) => k));
  const n: Record<string, number> = {};
  for (const [k, c] of Object.entries(byTrade)) if (c > 0) n[known.has(k) ? k : "other"] = (n[known.has(k) ? k : "other"] ?? 0) + c;
  return TRADE_WORDS.filter(([k]) => n[k])
    .map(([k, w], i) => ({ w, c: n[k], i }))
    .sort((a, b) => b.c - a.c || a.i - b.i)
    .map((x) => `${x.c} ${x.w}`)
    .join(" · ");
}

/* ── a row's group and its verb ── */

export type TrailGroup = "PROPOSALS" | "ESTIMATES" | "PEOPLE" | "SCREENS" | "OTHER";

/** A change order drafted on a proposal is filed as CREATED on it: not a proposal created. */
export const isChangeOrderDraft = (e: Pick<TrailRow, "kind" | "summary">) => e.kind === "CREATED" && /^Drafted change order\b/.test(e.summary);

/** Which tab a trail row sits under. An estimator's row is an estimate even when it carries a proposal. */
export function trailGroup(e: TrailRow): TrailGroup {
  if (e.kind === "SCREEN") return "SCREENS";
  if (e.kind === "ESTIMATE_ROOF" || e.kind === "ESTIMATE_HVAC") return "ESTIMATES";
  if (e.kind === "ESTIMATE" && estimateStep(e.summary) !== "other") return "ESTIMATES";
  if (madeEstimate(e)) return "ESTIMATES";
  if (e.proposalId) return "PROPOSALS";
  if (e.leadId || e.clientId) return "PEOPLE";
  return "OTHER";
}

const TRADE_NOUN: Record<string, string> = { roof: "a roof", hvac: "an HVAC job", deck: "a deck", fence: "a fence", lawn: "a lawn", kitchen: "a kitchen" };

/** The words on a row's mark, for the kinds this file knows; null leaves the page its own words for the kind. */
export function trailVerb(e: TrailRow): { verb: string; tone: TrailTone } | null {
  switch (e.kind) {
    case "CREATED":
      if (isChangeOrderDraft(e)) return { verb: "Drafted a change order", tone: "mute" };
      return e.proposalId ? { verb: "Created a proposal", tone: "bp" } : e.leadId ? { verb: "Added a lead", tone: "bp" } : { verb: "Created", tone: "bp" };
    case "ESTIMATE": {
      const step = estimateStep(e.summary);
      const trade = estimateTrade(e.summary);
      if (step === "made") return { verb: trade === "smart" ? "Saved an estimate" : trade === "ai" ? "Drafted with AI" : `Priced ${TRADE_NOUN[trade] ?? "an estimate"}`, tone: "wait" };
      if (step === "tabled") return trade === "hvac" ? { verb: "Sized an HVAC system", tone: "wait" } : { verb: "Measured a roof", tone: "wait" };
      if (step === "repriced") return { verb: e.summary.startsWith("Updated") ? "Updated an estimate" : "Re-priced an estimate", tone: "mute" };
      return { verb: e.proposalId ? "Updated a proposal" : /\blawn plan\b|\bmowing\b/.test(e.summary) ? "Lawn plan" : /\blink\b/.test(e.summary) ? "Made a design link" : "Estimator", tone: "mute" };
    }
    case FENCE_PLAN_KIND:
      return madeEstimate(e) ? { verb: "Priced a fence", tone: "wait" } : { verb: "Saved the fence layout", tone: "mute" };
    case "DECK_PLAN":
      return { verb: e.summary.startsWith("Deck design changed") ? "Changed the deck design" : "Saved the deck design", tone: "mute" };
    case "ROOF_PLAN":
      return { verb: "Saved the roof plan", tone: "mute" };
    case "LAWN_SITE":
      return { verb: "Saved the yard drawing", tone: "mute" };
    case "fence.takeoff":
      return { verb: "Kept the material list", tone: "mute" };
    case "INVENTORY_LINK":
      return { verb: "Inventory link", tone: "mute" };
    case "INVENTORY_STOCK_POLICY":
      return { verb: "Stock rule", tone: "mute" };
    case "AUTH_GOOGLE_LINKED":
      return { verb: "Linked Google sign-in", tone: "mute" };
    default:
      return null;
  }
}

/* ── the same thing done many times in one go ── */

export interface BurstRow {
  id: string;
  /** ISO time. */
  at: string;
  kind: string;
  actorId: string | null;
  orgId: string;
  proposalId: string | null;
  leadId: string | null;
  clientId: string | null;
}
/** An estimator's rows are the work this page counts: four estimates priced in a row stay four rows. */
const NEVER_FOLDS: ReadonlySet<string> = new Set(["ESTIMATE", FENCE_PLAN_KIND]);
/** A row and how many more like it it stands for (0 for a row on its own), back to `since`. */
export type Folded<T> = T & { more: number; since: string | null };

/** ONE CLICK, HUNDREDS OF ROWS. A stock list brought in, a rule set on every item: the trail takes a row an item, and
 *  a few hundred of them push everything else a member did out of the newest rows the page reads. Rows by the same
 *  member, in the same company, of the same kind, on no proposal, lead or client, each within `gapMs` of the next,
 *  are one go: from `min` of them up, the newest stands for the rest and says how many. Fewer stay as they are, and a
 *  row on a proposal, a lead or a client, or an estimator's, never folds — each of those is its own piece of work.
 *  In: newest first. Out: newest first. */
export function foldBursts<T extends BurstRow>(rows: readonly T[], opts: { gapMs?: number; min?: number } = {}): Array<Folded<T>> {
  const gap = opts.gapMs ?? 120_000;
  const min = Math.max(2, opts.min ?? 4);
  const out: Array<Folded<T>> = [];
  // The burst each key is in: where its head sits in `out`, the rows held back, and its oldest time so far.
  const open = new Map<string, { head: number; held: T[]; oldest: number }>();
  const close = (b: { head: number; held: T[] }) => {
    if (b.held.length + 1 >= min) {
      const last = b.held[b.held.length - 1];
      out[b.head] = { ...out[b.head], more: b.held.length, since: last.at };
    } else for (const r of b.held) out.push({ ...r, more: 0, since: null });
  };
  for (const r of rows) {
    const folds = !!r.actorId && !r.proposalId && !r.leadId && !r.clientId && !NEVER_FOLDS.has(r.kind);
    if (!folds) { out.push({ ...r, more: 0, since: null }); continue; }
    const key = `${r.actorId}|${r.orgId}|${r.kind}`;
    const t = Date.parse(r.at);
    const b = open.get(key);
    if (b && b.oldest - t <= gap) { b.held.push(r); b.oldest = t; continue; }
    if (b) close(b);
    open.set(key, { head: out.length, held: [], oldest: t });
    out.push({ ...r, more: 0, since: null });
  }
  for (const b of open.values()) close(b);
  // Rows held back from a burst too small to fold went to the end: back in order.
  return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}
