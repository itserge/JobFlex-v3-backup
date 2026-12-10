// CUSTOMER DEVELOPMENT · THE COMPANIES BEHIND A FIGURE (owner, 2026-12-09: "каждое число было кликабельным и
// открывало список компаний за ним, а из списка — полную активность каждой компании").
//
// Pure: what the panel shows of each company and of one company's days, and the few rules it decides by — how a
// company left, whether a paying one has gone quiet, what it did first. The server reads (lib/custDev/companiesRead)
// and the drawer (components/v3/admin-custdev/custdev-cell-sheet) both use it; qa/tests/logic/custdev-cells checks it.
//
// Which companies are listed is NOT decided here: that is lib/custDev/model `cellPick`, the rule the table's figures
// are counted by. Nothing about a contractor's own clients is carried — no name, phone, address or email of theirs:
// counts and sums only. The owner's own name and email are JobFlex's customer's, and are shown.

export const DAY_MS = 86_400_000;
/** A paying company with no sign-in for this long is at risk ("давно не заходил"). */
export const QUIET_DAYS = 14;

export type LeftWhen = "trial" | "after-trial" | "after-paying" | "unknown";
export const LEFT_WHEN_WORDS: Record<LeftWhen, string> = {
  trial: "During the trial",
  "after-trial": "Right after the trial — never paid",
  "after-paying": "After paying",
  unknown: "Ended — when not recorded",
};

export interface CancelFacts {
  at: number;
  /** "Didn't have time" / "Tools didn't work" / "Something else" / "Before the questions". */
  branch: string;
  /** The answers in one line (lib/cancelTree answersSummary), or the old reason labels. */
  summary: string;
  /** The words they typed under Other, as they wrote them. */
  text: string | null;
  /** "Yes — email me when it's fixed" with the box left on. The cancel tree asks no call. */
  emailMe: boolean;
  /** Cancelled by a JobFlex platform admin, not by the customer. */
  byAdmin: boolean;
}

export interface FailedPayments {
  count: number;
  lastAt: number;
  /** Stripe's decline / error code of the latest, e.g. "insufficient_funds". */
  code: string | null;
  /** Recovered later (paid on a retry). */
  recovered: boolean;
  /** The bill at the trial's end. */
  atTrialEnd: boolean;
}

export interface CompanyRow {
  id: string;
  name: string;
  owner: { name: string | null; email: string | null } | null;
  createdAt: number;
  status: string;
  plan: string | null;
  /** MRR in cents from Admin → Revenue's last saved read; null = not on it (or never read). */
  monthlyCents: number | null;
  source: { label: string; fromAd: boolean; campaign: string | null; landing: string | null };
  lastSeenAt: number | null;
  /** Days with a sign-in, all time; null when the list left it to the page's own count. */
  activeDays: number | null;
  proposals: number;
  sent: number;
  accepted: number;
  clients: number;
  leads: number;
  projects: number;
  /** Estimates made, by estimator ("roof", "hvac", "deck", "fence", "lawn", "kitchen", "smart", "ai", "other"). */
  estimates: Record<string, number>;
  /** The first estimate, proposal, Smart Proposal brief or plan drawn — the same five sources as the table's. */
  first: { at: number; what: string } | null;
  firstSentAt: number | null;
  trialEndsAt: number | null;
  canceledAt: number | null;
  /** Paid at least once — lib/custDev/model orgState's rule, the one the table counts Trial → paid by. */
  everPaid: boolean;
  /** Paid plan bills from Admin → Revenue's saved book; null = the book holds nothing for this company. */
  paid: { firstAt: number | null; bills: number; cents: number; refundedCents: number } | null;
  last30: { activeDays: number; sent: number; accepted: number; invoicesPaid: number; invoicesPaidCents: number };
  failed: FailedPayments | null;
  cancel: CancelFacts | null;
  /** A later company of the same business (same person, phone, company mail domain or name). */
  cameBack: { id: string; name: string; createdAt: number; status: string; why: string } | null;
}

/** When a company that left, left. `everPaid` and the dates are the model's (orgState). */
export function leftWhen(c: Pick<CompanyRow, "trialEndsAt" | "canceledAt" | "paid">, everPaid: boolean): LeftWhen {
  if (everPaid || (c.paid && c.paid.bills > 0 && c.paid.cents - c.paid.refundedCents > 0)) return "after-paying";
  if (c.canceledAt !== null && c.trialEndsAt !== null && c.canceledAt <= c.trialEndsAt) return "trial";
  if (c.trialEndsAt !== null) return "after-trial";
  return "unknown";
}

/** Months paid: the paid bills when the book has them, else the time from the trial's end to the cancellation. */
export function monthsPaid(c: Pick<CompanyRow, "paid" | "trialEndsAt" | "canceledAt">, now: number): number | null {
  if (c.paid && c.paid.bills > 0) return c.paid.bills;
  if (c.trialEndsAt === null) return null;
  const end = c.canceledAt ?? now;
  return end > c.trialEndsAt ? Math.max(1, Math.round((end - c.trialEndsAt) / (30 * DAY_MS))) : null;
}

export type LeftHow = "cancel-tree" | "admin" | "failed-payment" | "ended";
/** How it left: the cancel questions when it answered them, a JobFlex admin, a payment that failed (a failure on
 *  record, or a plan Stripe holds as past due / unpaid), else the plan simply ended. */
export function leftHow(c: Pick<CompanyRow, "cancel" | "failed" | "status">): LeftHow {
  if (c.cancel?.byAdmin) return "admin";
  if (c.cancel) return "cancel-tree";
  if ((c.failed && !c.failed.recovered) || /^(PAST_DUE|UNPAID)$/i.test(c.status)) return "failed-payment";
  return "ended";
}
export const LEFT_HOW_WORDS: Record<LeftHow, string> = {
  "cancel-tree": "Cancelled through the questions",
  admin: "Cancelled by a JobFlex admin",
  "failed-payment": "Payment failed / card declined",
  ended: "Plan ended — no cancellation recorded",
};

/** A paying company nobody has signed in to for QUIET_DAYS or more (never signed in counts). */
export function isQuiet(c: Pick<CompanyRow, "lastSeenAt">, now: number): boolean {
  return c.lastSeenAt === null || now - c.lastSeenAt >= QUIET_DAYS * DAY_MS;
}

/** The estimator words, the most first: "5 deck · 2 roof". */
const TOOL_WORDS: ReadonlyArray<[string, string]> = [
  ["roof", "roof"], ["hvac", "HVAC"], ["deck", "deck"], ["fence", "fence"], ["lawn", "lawn"], ["kitchen", "kitchen"], ["smart", "Smart Proposal"], ["ai", "AI draft"], ["other", "other"],
];
export function toolSplit(by: Readonly<Record<string, number>>): string {
  return TOOL_WORDS.map(([k, w], i) => ({ w, c: by[k] ?? 0, i }))
    .filter((x) => x.c > 0)
    .sort((a, b) => b.c - a.c || a.i - b.i)
    .map((x) => `${x.c} ${x.w}`)
    .join(" · ");
}
export const totalEstimates = (by: Readonly<Record<string, number>>) => Object.values(by).reduce((a, b) => a + b, 0);

/* ── one company's days ─────────────────────────────────────────────────────────────────────────────────────────── */

export type TimelineKind =
  | "signup"
  | "card"
  | "email"
  | "seen"
  | "client"
  | "lead"
  | "project"
  | "proposal"
  | "sent"
  | "accepted"
  | "paid-by-client"
  | "invoice"
  | "invoice-paid"
  | "estimate"
  | "plan"
  | "payment"
  | "payment-failed"
  | "cancel"
  | "trial-request"
  | "ticket"
  | "mail";
export type TimelineTone = "bp" | "ok" | "bad" | "wait" | "mute";

export interface TimelineItem {
  at: number;
  kind: TimelineKind;
  text: string;
  tone: TimelineTone;
  /** Several of the same on one day are one line ("3 clients added"). */
  n?: number;
}
export interface TimelineDay {
  day: string;
  /** Day number from the sign-up: day 1 is the sign-up day. */
  nth: number;
  items: TimelineItem[];
}
export interface TimelineTotal {
  key: string;
  label: string;
  count: number;
  first: number | null;
  last: number | null;
}
export interface CompanyTimeline {
  company: CompanyRow;
  signup: { path: string; card: string; email: string };
  totals: TimelineTotal[];
  days: TimelineDay[];
  links: { activity: string | null; subscribers: string };
  /** Parts of the record this database does not keep, said once. */
  notes: string[];
}

/** Same-kind items of one day folded into one line, the count in front. Items in, newest last. */
export function foldDay(items: readonly TimelineItem[]): TimelineItem[] {
  const out: TimelineItem[] = [];
  const at = new Map<string, number>();
  for (const it of [...items].sort((a, b) => a.at - b.at)) {
    const foldable = it.kind === "client" || it.kind === "lead" || it.kind === "project" || it.kind === "proposal" || it.kind === "estimate" || it.kind === "invoice";
    const key = `${it.kind}|${it.text}`;
    const i = foldable ? at.get(key) : undefined;
    if (i !== undefined) {
      out[i] = { ...out[i], n: (out[i].n ?? 1) + 1 };
      continue;
    }
    if (foldable) at.set(key, out.length);
    out.push(it);
  }
  return out;
}

/** The items grouped by day (the team's zone), the sign-up day first, each day's items folded. */
export function timelineDays(items: readonly TimelineItem[], createdAt: number, dayOf: (t: number) => string): TimelineDay[] {
  const by = new Map<string, TimelineItem[]>();
  for (const it of items) {
    const d = dayOf(it.at);
    by.set(d, [...(by.get(d) ?? []), it]);
  }
  const start = Date.parse(`${dayOf(createdAt)}T00:00:00Z`);
  return [...by.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([day, list]) => ({ day, nth: Math.round((Date.parse(`${day}T00:00:00Z`) - start) / DAY_MS) + 1, items: foldDay(list) }));
}

/** Each kind of record: how many, the first and the last. */
export function timelineTotals(items: readonly TimelineItem[], labels: ReadonlyArray<[string, string, (it: TimelineItem) => boolean]>): TimelineTotal[] {
  return labels.map(([key, label, of]) => {
    const list = items.filter(of);
    const count = list.reduce((a, it) => a + (it.n ?? 1), 0);
    return { key, label, count, first: list.length ? Math.min(...list.map((x) => x.at)) : null, last: list.length ? Math.max(...list.map((x) => x.at)) : null };
  });
}
