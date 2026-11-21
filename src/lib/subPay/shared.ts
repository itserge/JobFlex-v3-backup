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

/** The line under "Pay by card": what the card is charged, what the sub gets, whose the fee is — and, when Stripe
 *  shows it, the bank account the money lands in, so the office sees where it goes before paying. */
export function cardChargeWords(sub: string, t: { amountCents: number; feeCents: number; totalCents: number }, to: string | null = null): string {
  return `Your card is charged ${money(t.totalCents)}: ${money(t.amountCents)} to ${sub} plus a ${money(t.feeCents)} card fee (Stripe's own fees). They get the full ${money(t.amountCents)} in their bank${to ? ` (${to})` : ""}, usually within 2 business days.`;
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

/** A sub's card deposits as the pay box shows them. `to`: where the money lands once set up ("CHASE ••••6789"), so
 *  the office sees it before paying; `linkSentAt`: when the setup link was last emailed (known before any account). */
export type PayoutView = { status: PayoutStatus; dueWords: string | null; linkSentAt: string | null; readyAt: string | null; to: string | null };

/** The bank a Stripe account pays out to, in a few characters: "CHASE ••••6789"; null when Stripe shows none. */
export function payoutToOf(a: { external_accounts?: { data?: ReadonlyArray<{ bank_name?: string | null; last4?: string | null; brand?: string | null }> | null } | null }): string | null {
  const x = a.external_accounts?.data?.[0];
  if (!x?.last4) return null;
  const name = (x.bank_name ?? x.brand ?? "Bank account").trim().replace(/\s+/g, " ").slice(0, 40);
  // A no-break space before the dots: the last four never sit alone on the next line.
  return `${name} ••••${x.last4}`;
}

/** The pay box's line about the sub's card deposits. `sent`: the day the setup link was emailed, in words ("Nov 20"). */
export function depositsWords(sub: string, v: PayoutView | null, sent: string | null = null): string {
  const st = v?.status ?? "NONE";
  const mailed = sent ? ` The setup link was emailed ${sent}.` : "";
  if (st === "READY") return `${sub} is set up to be paid by card.`;
  if (st === "RESTRICTED") return `Stripe needs more from ${sub} before they can be paid by card${v?.dueWords ? `: ${v.dueWords}` : ""}.`;
  if (st === "ONBOARDING") return `${sub} started setting up card deposits but hasn't finished${v?.dueWords ? ` — Stripe still needs ${v.dueWords}` : ""}.${mailed}`;
  return sent
    ? `${sub} hasn't set up card deposits yet.${mailed} They do it once, on Stripe's secure page — about 5 minutes.`
    : `${sub} hasn't set up card deposits yet. They do it once, on Stripe's secure page — about 5 minutes — and every card payment then goes to their bank.`;
}

/** Why "Pay by card" cannot be offered just now, in the office's words (no setting names — every company's office
 *  reads this; the operator's reason is in the pull request and the server's own checks); null when it can. */
export function cardOffWords(c: { stripe: boolean; liveWritesAllowed: boolean; mode: "live" | "test" }): string | null {
  if (!c.stripe) return "Paying subs by card is not set up here yet.";
  if (c.mode === "live" && !c.liveWritesAllowed) return "Paying subs by card is not switched on yet.";
  return null;
}

/** The same, for JobFlex's own operator (a platform admin looking at the pay box): the setting to change. Customers
 *  never see this line. */
export function cardOffOperatorWords(c: { stripe: boolean; liveWritesAllowed: boolean; mode: "live" | "test" }): string | null {
  if (!c.stripe) return "Operator note: this server has no Stripe key (STRIPE_SECRET_KEY).";
  if (c.mode === "live" && !c.liveWritesAllowed) return "Operator note: Stripe's live writes are off on this server — add STRIPE_ALLOW_LIVE_WRITES = true to the server's settings (Vercel → Settings → Environment Variables → Production) and redeploy.";
  return null;
}

/** The small key-value rows beside the tables (SyncState): when the setup link was emailed to a sub, where a ready
 *  account pays out. Every key starts with the company's prefix, so a deleted company's go with it. */
export const subPayPrefix = (organizationId: string) => `subpay:${organizationId}:`;
export const linkSentKey = (organizationId: string, contractorId: string) => `${subPayPrefix(organizationId)}link:${contractorId}`;
export const payoutToKey = (organizationId: string, stripeAccountId: string) => `${subPayPrefix(organizationId)}to:${stripeAccountId}`;
/** The sub's own "Pay now" link kept on an invoice (./payLink). */
export const payLinkKey = (organizationId: string, invoiceId: string) => `${subPayPrefix(organizationId)}paylink:${invoiceId}`;

export type CardPayRead = {
  /** Null when cards can be offered; else why not. */
  off: string | null;
  /** For a platform admin only: the setting that keeps cards off (cardOffOperatorWords); null for everyone else. */
  operatorNote?: string | null;
  mode: "live" | "test";
  /** Each sub's deposit account in the current mode, by contractor id. */
  accounts: Record<string, PayoutView>;
};
