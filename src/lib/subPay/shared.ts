// PAYING A SUB BY CARD THROUGH JOBFLEX — the pure rules (2026-11-20 — owner: "keep Ramp and let the user just pay
// subs with a regular card"; asked who pays the card fee: "My company pays it"). The office pays an approved invoice
// on Stripe's card page; JobFlex's Stripe sends the invoice's amount on to the sub's own deposit account (an Express
// account the sub set up once — a destination charge), so the sub gets the full amount and the card fee is added on
// top. The fee is exactly what Stripe takes for it — 2.9% + 30¢ on what the card is charged, and 0.25% + 25¢ for the
// payout to the sub's bank (stripe.com/connect/pricing, platform pricing) — rounded up a cent at a time until JobFlex
// keeps nothing and loses nothing; JobFlex absorbs Stripe's $2 a month for each sub paid that month. The database half
// is ./server.

/** Stripe's card fee in the US: 2.9% + 30¢ of the amount charged. */
export const CARD_PCT = 0.029;
export const CARD_FIXED_CENTS = 30;
/** Stripe's fee for paying the money out to the sub's bank: 0.25% + 25¢ of what is paid out. */
export const PAYOUT_PCT = 0.0025;
export const PAYOUT_FIXED_CENTS = 25;
/** Stripe's smallest card charge. */
export const MIN_CARD_CENTS = 50;

export const SUB_CARD_PURPOSE = "sub-card";
export const SUB_PAYOUT_PURPOSE = "sub-payout";

const stripeCardFee = (totalCents: number) => Math.ceil(totalCents * CARD_PCT) + CARD_FIXED_CENTS;
const stripePayoutFee = (amountCents: number) => Math.ceil(amountCents * PAYOUT_PCT) + PAYOUT_FIXED_CENTS;

/** What the card is charged for `amountCents` to reach the sub: the amount, the card fee, the total. The total is the
 *  smallest that leaves, after Stripe's card fee on it and the payout fee on the amount, the whole amount for the sub. */
export function cardTotals(amountCents: number): { amountCents: number; feeCents: number; totalCents: number } {
  const amount = Math.max(0, Math.round(amountCents));
  let total = Math.ceil((amount + CARD_FIXED_CENTS + stripePayoutFee(amount)) / (1 - CARD_PCT));
  while (total - stripeCardFee(total) - stripePayoutFee(amount) < amount) total += 1;
  return { amountCents: amount, feeCents: total - amount, totalCents: total };
}

export const cents = (dollars: number) => Math.round(dollars * 100);
/** "$7,482.50" — always with cents. */
export const money = (c: number) => "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The line under "Pay by card": what the card is charged, what the sub gets, and why the fee. */
export function cardChargeWords(sub: string, t: { amountCents: number; feeCents: number; totalCents: number }): string {
  return `Your card is charged ${money(t.totalCents)}: ${money(t.amountCents)} to ${sub} plus a ${money(t.feeCents)} card fee (Stripe's own fees). They get the full ${money(t.amountCents)} in their bank, usually within 2 business days.`;
}

// ── the sub's deposit account ────────────────────────────────────────────────

export type PayoutStatus = "NONE" | "ONBOARDING" | "READY" | "RESTRICTED";
export const payoutStatusOf = (s: string | null | undefined): PayoutStatus => (s === "ONBOARDING" || s === "READY" || s === "RESTRICTED" ? s : "NONE");

/** A Stripe account's readiness for being paid: transfers active and payouts on → ready; details in but something
 *  missing → restricted; else still onboarding. */
export function accountStatusOf(a: { details_submitted?: boolean | null; payouts_enabled?: boolean | null; capabilities?: { transfers?: string | null } | null }): Exclude<PayoutStatus, "NONE"> {
  if (a.payouts_enabled && a.capabilities?.transfers === "active") return "READY";
  return a.details_submitted ? "RESTRICTED" : "ONBOARDING";
}

/** Stripe's requirement keys in a sub's words, each said once, at most five. */
const DUE: ReadonlyArray<[RegExp, string]> = [
  [/^external_account/, "their bank account"],
  [/^tos_acceptance/, "accepting Stripe's terms"],
  [/^business_type$/, "the kind of business"],
  [/verification\.(additional_)?document/, "a photo ID"],
  [/(^|\.)(ssn_last_4|id_number)$/, "the owner's Social Security number"],
  [/(^|\.)dob\./, "the owner's date of birth"],
  [/(^|\.)address\./, "an address"],
  [/(^|\.)(first_name|last_name)$/, "the owner's name"],
  [/(^|\.)(email|phone)$/, "a phone or email"],
  [/^business_profile\.(url|product_description)/, "a website or what the business does"],
  [/^business_profile\.mcc/, "the kind of work"],
  [/^company\.tax_id/, "the business tax ID (EIN)"],
  [/^company\.(name|structure)/, "the business name"],
  [/^(representative|owners|directors|executives|person_)/, "the owner's details"],
];
export function dueWordsOf(keys: readonly string[] | null | undefined): string | null {
  const out: string[] = [];
  for (const k of keys ?? []) {
    const hit = DUE.find(([re]) => re.test(k))?.[1] ?? "a few more details";
    if (!out.includes(hit)) out.push(hit);
  }
  if (!out.length) return null;
  const list = out.slice(0, 5);
  return list.length === 1 ? list[0] : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}

export type PayoutView = { status: PayoutStatus; dueWords: string | null; linkSentAt: string | null; readyAt: string | null };

/** The pay box's line about the sub's card deposits. */
export function depositsWords(sub: string, v: PayoutView | null): string {
  const st = v?.status ?? "NONE";
  if (st === "READY") return `${sub} is set up to be paid by card.`;
  if (st === "RESTRICTED") return `Stripe needs more from ${sub} before they can be paid by card${v?.dueWords ? `: ${v.dueWords}` : ""}.`;
  if (st === "ONBOARDING") return `${sub} started setting up card deposits but hasn't finished${v?.dueWords ? ` — Stripe still needs ${v.dueWords}` : ""}.`;
  return `${sub} hasn't set up card deposits yet. They do it once, on Stripe's secure page — about 5 minutes — and every card payment then goes to their bank.`;
}

/** Why "Pay by card" cannot be offered on this server, in the office's words; null when it can. */
export function cardOffWords(c: { stripe: boolean; liveWritesAllowed: boolean; mode: "live" | "test" }): string | null {
  if (!c.stripe) return "Card payments to subs need Stripe, which is not set up on this server.";
  if (c.mode === "live" && !c.liveWritesAllowed) return "Card payments to subs are switched off on this server — Stripe's live payments need STRIPE_ALLOW_LIVE_WRITES set to true.";
  return null;
}

export type CardPayRead = {
  /** Null when cards can be offered; else why not. */
  off: string | null;
  mode: "live" | "test";
  /** Each sub's deposit account in the current mode, by contractor id. */
  accounts: Record<string, PayoutView>;
};
