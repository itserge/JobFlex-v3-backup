// A COMPLIMENTARY COMPANY'S ROAD TO A PAID PLAN, FOR ADMIN → USER ACTIVITY (owner, 2026-11-23: "in the user activity
// at admin add the complimentary accounts to see what they do, and also add and show how they buy something from
// complimentary and become a paying user — but important to know that it is from a free account").
//
// Where a company that took the free plan stands now, read off the two records it has (./shared): its MARK (the day
// it took the plan; `paidAt`, the moment its first paid plan started) and its Subscription row as Stripe's mirror
// keeps it. Every step it took is said with the words "from a free account" — the page never shows a Complimentary
// company's purchase as an ordinary sign-up's.
//
//   free     still on the row the sign-up wrote — nothing bought;
//   trial    picked a paid plan with its card, in the plan's free days (nothing charged yet);
//   paying   on a paid plan, the card charged;
//   overdue  on a paid plan whose bill did not go through;
//   ended    had a paid plan and it ended — back on the Complimentary plan while its two years run;
//   given    put on a plan by support (no card) — not a purchase.
//
// Pure and client-safe: the page's loader (./activityRead) reads the rows, the screen and the checks share the words.
import { TEAM_TZ } from "@/lib/adminTasks/teamShared";
import { isCompOnlyRow } from "./shared";

export type CompStage = "free" | "trial" | "paying" | "overdue" | "ended" | "given";

/** The tag the page's other lists give a Complimentary company's people and rows: still free, or bought from it. */
export type CompTag = "comp" | "from-comp";
export const COMP_TAG_WORDS: Record<CompTag, string> = { comp: "Complimentary", "from-comp": "From Complimentary" };

/** The admin table's chip tones (components/v3/admin-influencers/admin-ui Tone). */
export type CompTone = "ok" | "wait" | "bp" | "mute" | "bad";

export interface CompSubRow {
  plan: string;
  status: string;
  provider: string;
  externalSubId: string | null;
  externalCustomerId: string | null;
  trialEndsAt: Date | string | null;
  canceledAt: Date | string | null;
}

export interface CompJourney {
  stage: CompStage;
  /** The chip: "Still free", "Paying", … */
  label: string;
  tone: CompTone;
  /** It bought a paid plan with a card at some point (a trial counts) — the giveaway's whole point. */
  bought: boolean;
  /** When its first paid plan started (the mark's paidAt); null when nothing was bought, or when it was bought
   *  before the moment was kept (2026-11-20). */
  boughtAt: string | null;
  /** Whole days from taking the free plan to buying. */
  daysToBuy: number | null;
  /** The plan's free days end (trial), or ended (paying after a trial). */
  trialEndsAt: string | null;
  /** When the card was first charged, as far as the rows tell: the end of the free days, or the purchase itself when
   *  the plan carried none. Only while it pays (paying, overdue). */
  payingSince: string | null;
  /** When the paid plan ended (ended). */
  endedAt: string | null;
}

const DAY = 86_400_000;
const iso = (v: Date | string | null | undefined): string | null => {
  if (!v) return null;
  const t = typeof v === "string" ? Date.parse(v) : v.getTime();
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

const LABEL: Record<CompStage, { label: string; tone: CompTone }> = {
  free: { label: "Still free", tone: "mute" },
  trial: { label: "Bought a plan · free days", tone: "wait" },
  paying: { label: "Paying", tone: "ok" },
  overdue: { label: "Paying · bill overdue", tone: "bad" },
  ended: { label: "Paid plan ended", tone: "bad" },
  given: { label: "Plan set by support", tone: "bp" },
};

export function compStageLabel(stage: CompStage): { label: string; tone: CompTone } {
  return LABEL[stage];
}

/** Where a company that took the Complimentary plan stands now. */
export function compJourney(input: { since: string; paidAt?: string | null; sub: CompSubRow | null; now?: Date }): CompJourney {
  const now = (input.now ?? new Date()).getTime();
  const sub = input.sub;
  const since = Date.parse(input.since);
  const paidAt = iso(input.paidAt ?? null);
  const fromStripe = !!sub && !isCompOnlyRow(sub) && (!!sub.externalSubId || !!sub.externalCustomerId);
  let stage: CompStage;
  if (!sub || isCompOnlyRow(sub)) stage = paidAt ? "ended" : "free";
  else if (!fromStripe) stage = "given";
  else {
    const status = sub.status.toUpperCase();
    if (status === "TRIALING") stage = "trial";
    else if (status === "ACTIVE") stage = "paying";
    else if (status === "PAST_DUE" || status === "UNPAID" || status === "INCOMPLETE") stage = "overdue";
    else stage = "ended";
  }
  const bought = fromStripe || (stage === "ended" && !!paidAt);
  const boughtAt = bought ? paidAt : null;
  const trialEndsAt = sub && fromStripe ? iso(sub.trialEndsAt) : null;
  const trialOver = trialEndsAt ? Date.parse(trialEndsAt) <= now : false;
  // After free days, the first charge is their end; with none (or ended early by Stripe) it is the purchase itself.
  const payingSince = stage === "paying" || stage === "overdue" ? (trialEndsAt && trialOver ? trialEndsAt : boughtAt) : null;
  const endedAt = stage === "ended" ? iso(sub?.canceledAt ?? null) : null;
  const daysToBuy = boughtAt && Number.isFinite(since) ? Math.max(0, Math.floor((Date.parse(boughtAt) - since) / DAY)) : null;
  return { stage, ...LABEL[stage], bought, boughtAt, daysToBuy, trialEndsAt, payingSince, endedAt };
}

/** "the same day" · "1 day after signing up free" · "12 days after signing up free". */
export function daysToBuyWords(days: number | null): string {
  if (days === null) return "";
  if (days === 0) return "the same day it signed up free";
  return `${days} day${days === 1 ? "" : "s"} after signing up free`;
}

// ── the trail's rows (Admin → User activity weaves them in) ──────────────────

/** The kinds the trail gives a Complimentary company's steps. Not ActivityEvent kinds: they are read off the mark,
 *  the Subscription row and the roof-report shop, never stored. */
export const COMP_TRAIL_KINDS = ["COMP_CLAIMED", "COMP_BOUGHT", "COMP_PAYING", "COMP_ENDED", "COMP_ROOF"] as const;
export type CompTrailKind = (typeof COMP_TRAIL_KINDS)[number];

export function isCompTrailKind(kind: string): kind is CompTrailKind {
  return (COMP_TRAIL_KINDS as readonly string[]).includes(kind);
}

/** The words every purchase row carries, so it is never read as an ordinary sign-up's. */
export const FROM_FREE = "From a free Complimentary account";

export interface CompStep {
  kind: CompTrailKind;
  at: string;
  summary: string;
}

/**
 * The steps a company took, each with its moment: took the free plan; bought a paid plan; first charged; the plan
 * ended; and any instant roof report its owner bought. Only steps with a known moment.
 */
export function compSteps(input: {
  since: string;
  journey: CompJourney;
  /** What it bought, in words ("Professional + Deck Studio"); null when not known. */
  planWords: string | null;
  /** What it pays a month (cents), from Stripe's last read; null when not known. */
  monthlyCents: number | null;
  /** Instant roof reports its owner bought with the same email (live money only). */
  roofBuys?: ReadonlyArray<{ at: string; cents: number; reports: number }>;
  money: (cents: number) => string;
}): CompStep[] {
  const { journey: j, planWords, money } = input;
  const out: CompStep[] = [];
  const since = iso(input.since);
  if (since) out.push({ kind: "COMP_CLAIMED", at: since, summary: "Signed up free for the Thanksgiving Complimentary plan — no card" });
  if (j.boughtAt) {
    const what = planWords ? `bought ${planWords}` : "bought a paid plan";
    const when = daysToBuyWords(j.daysToBuy);
    const free = j.trialEndsAt && Date.parse(j.trialEndsAt) > Date.parse(j.boughtAt) ? ` — free days until ${dayWords(j.trialEndsAt)}` : "";
    out.push({ kind: "COMP_BOUGHT", at: j.boughtAt, summary: `${FROM_FREE}: ${what}${when ? `, ${when}` : ""}${free}` });
  }
  if (j.payingSince) {
    const a = input.monthlyCents && input.monthlyCents > 0 ? ` · ${money(input.monthlyCents)} a month` : "";
    const first = j.trialEndsAt && j.payingSince === j.trialEndsAt ? "the card charged after the free days" : "the card charged";
    out.push({ kind: "COMP_PAYING", at: j.payingSince, summary: `${FROM_FREE}: became a paying customer — ${first}${a}` });
  }
  if (j.endedAt) out.push({ kind: "COMP_ENDED", at: j.endedAt, summary: "The paid plan ended — back on the free Complimentary plan" });
  for (const r of input.roofBuys ?? []) {
    const at = iso(r.at);
    if (!at || !(r.cents > 0)) continue;
    out.push({ kind: "COMP_ROOF", at, summary: `${FROM_FREE}: bought ${r.reports === 1 ? "an Instant roof report" : `${r.reports} Instant roof reports`} — ${money(r.cents)}` });
  }
  return out;
}

/** "Dec 2" — the day, on the team's clock. */
function dayWords(at: string, timeZone = TEAM_TZ): string {
  return new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone });
}
