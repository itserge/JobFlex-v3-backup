import "server-only";
// PAYING A SUB BY CARD THROUGH JOBFLEX — the database and Stripe half of ./shared (2026-11-20 — owner: "keep Ramp and
// let the user just pay subs with a regular card"; "My company pays it"; "Build it").
//
// THE SUB'S DEPOSITS, ONCE. The office emails the sub a link (/q/<their quote's token>/deposits). Opening it makes —
// the first time — a Stripe Express account on JobFlex's platform for that sub (one per Stripe mode) and sends them to
// Stripe's own onboarding page; Stripe asks for the business, the bank account and the owner's ID, and sends them back
// to the same address (?done=1), where the account is read again. READY = transfers active and payouts on. Stripe's
// account.updated event keeps it current too (both webhook endpoints hand it here), and the panel has "Check again".
//
// A CARD PAYMENT. On an approved invoice whose sub is READY, "Pay $X by card" opens Stripe's Checkout (card only) on
// JobFlex's platform account: the invoice's amount (what is left, less the contract's retainage) as one line and the
// card fee as another; the PaymentIntent's transfer_data sends exactly the amount to the sub's account — a destination
// charge — so the sub gets the full amount and the fee covers Stripe's own two fees (./shared cardTotals). One open
// payment per invoice: an older open session is expired first (and landed instead, if it was paid meanwhile).
//
// RECORDED ONCE, FROM TWO DOORS. Back from Stripe, the subs page reads the session (finishCardPayment); Stripe's
// checkout.session.completed does the same (completeFromSubCardSession) for a tab closed before it came back. The row is
// claimed atomically (OPEN → PAID) and the payment keyed `jfcard:<session>`, so only one of them records it — through
// lib/subInvoices recordPayment, method JFCARD: the cost on the stage's budget line, the sub emailed, the stage closed
// when its subs are paid, as for every payment. A dispute on the charge (charge.dispute.created) marks it and tells the
// office. Live mode needs STRIPE_ALLOW_LIVE_WRITES=true (lib/stripeSafety), as every money-moving Stripe write here.

import type Stripe from "stripe";
import { db } from "@/lib/db";
import { logActivity, TRAIL_KINDS } from "@/lib/activityLog";
import { sendOrgEmail } from "@/lib/email/orgSend";
import { localDayKey } from "@/lib/jobProgressShared";
import { getStripeClient, isStripeEnabled, isStripeMocked, stripeClientForMode } from "@/lib/sdk/stripe";
import { getStripeMode } from "@/lib/stripeMode";
import { isStripeWriteAllowed } from "@/lib/stripeSafety";
import { CARD_ONLY_CHECKOUT } from "@/lib/stripeCheckoutCard";
import { refId } from "@/lib/stripeCompat";
import { tellOffice } from "@/lib/projectSubs/server";
import { recordPayment } from "@/lib/subInvoices/server";
import { invoiceNo, paymentSuggestion, settledOf } from "@/lib/subInvoices/shared";
import { afterPayWords } from "@/lib/subInvoices/stage";
import { MIN_CARD_CENTS, SUB_CARD_PURPOSE, SUB_PAYOUT_PURPOSE, accountStatusOf, cardOffOperatorWords, cardOffWords, cardTotals, cents, dueWordsOf, linkSentKey, money, payoutToKey, payoutToOf, type CardPayRead, type PayoutView } from "./shared";

const TOKEN = /^[A-Za-z0-9_-]{10,80}$/;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Live writes are allowed (test mode and the development stand-in always are). */
function writesAllowed(mode: "live" | "test"): boolean {
  return mode === "test" || isStripeMocked() || isStripeWriteAllowed();
}

async function offWords(): Promise<{ off: string | null; mode: "live" | "test"; operator: string | null }> {
  const stripe = isStripeEnabled();
  const mode = stripe ? await getStripeMode() : "test";
  const c = { stripe, liveWritesAllowed: writesAllowed(mode), mode };
  return { off: cardOffWords(c), mode, operator: cardOffOperatorWords(c) };
}

const clientFor = (livemode: boolean): Stripe | null => stripeClientForMode(livemode ? "live" : "test");

const kvSet = (key: string, cursor: string) => db.syncState.upsert({ where: { key }, create: { key, cursor }, update: { cursor } }).catch(() => null);

/** A sub part way through Stripe's onboarding is asked about again when the page is read — at most this often, and
 *  only a few at a time — so the office sees "ready" on its next look even where Stripe's account.updated does not
 *  reach us (the event has to be ticked on the Connect endpoint in Stripe's dashboard). */
const RECHECK_MS = 60_000;
const RECHECK_MAX = 3;

/** The pay box's read: whether cards can be offered, and each sub's card deposits in the mode in force — the account
 *  when they have one (where it pays out, once ready), and when the setup link was last emailed. */
export async function cardPayRead(organizationId: string, contractorIds: readonly string[], viewer: { operator?: boolean } = {}): Promise<CardPayRead> {
  const { off, mode, operator } = await offWords();
  const accounts: Record<string, PayoutView> = {};
  // The setting that keeps cards off is named to a platform admin only — never to a customer's office.
  if (off || !contractorIds.length) return { off, mode, accounts, operatorNote: off && viewer.operator ? operator : null };
  const livemode = mode === "live";
  let rows = await db.subPayoutAccount.findMany({ where: { organizationId, contractorId: { in: [...contractorIds] }, livemode } }).catch(() => []);
  const stale = rows.filter((r) => r.status !== "READY" && Date.now() - r.updatedAt.getTime() > RECHECK_MS).slice(0, RECHECK_MAX);
  if (stale.length) {
    const stripe = clientFor(livemode);
    if (stripe) {
      await Promise.all(stale.map((r) => stripe.accounts.retrieve(r.stripeAccountId).then((a) => applyAccount(a as unknown as AccountLike)).catch(() => null)));
      rows = await db.subPayoutAccount.findMany({ where: { organizationId, contractorId: { in: [...contractorIds] }, livemode } }).catch(() => rows);
    }
  }
  const keys = [...contractorIds.map((c) => linkSentKey(organizationId, c)), ...rows.map((r) => payoutToKey(organizationId, r.stripeAccountId))];
  const kv = new Map((await db.syncState.findMany({ where: { key: { in: keys } }, select: { key: true, cursor: true } }).catch(() => [])).map((x) => [x.key, x.cursor]));
  for (const c of contractorIds) {
    const r = rows.find((x) => x.contractorId === c);
    const linkSentAt = kv.get(linkSentKey(organizationId, c)) ?? r?.linkSentAt?.toISOString() ?? null;
    if (!r && !linkSentAt) continue;
    accounts[c] = r
      ? { status: r.status === "READY" || r.status === "RESTRICTED" ? r.status : "ONBOARDING", dueWords: r.dueWords, linkSentAt, readyAt: r.readyAt?.toISOString() ?? null, to: r.status === "READY" ? (kv.get(payoutToKey(organizationId, r.stripeAccountId)) ?? null) : null }
      : { status: "NONE", dueWords: null, linkSentAt, readyAt: null, to: null };
  }
  return { off, mode, accounts };
}

// ── the sub's deposits ───────────────────────────────────────────────────────

type AccountLike = {
  id: string;
  details_submitted?: boolean | null;
  payouts_enabled?: boolean | null;
  capabilities?: { transfers?: string | null } | null;
  requirements?: { currently_due?: string[] | null; past_due?: string[] | null } | null;
  external_accounts?: { data?: Array<{ bank_name?: string | null; last4?: string | null; brand?: string | null }> | null } | null;
};

/** A deposit account's row brought up to what Stripe says — and where it pays out, kept for the pay box; the office is
 *  told the first time it is READY. */
async function applyAccount(a: AccountLike): Promise<{ status: string; dueWords: string | null } | null> {
  const row = await db.subPayoutAccount.findUnique({ where: { stripeAccountId: a.id }, select: { id: true, status: true, organizationId: true, contractorId: true, readyAt: true, contractor: { select: { name: true } } } });
  if (!row) return null;
  const status = accountStatusOf(a);
  const dueWords = status === "READY" ? null : dueWordsOf([...(a.requirements?.past_due ?? []), ...(a.requirements?.currently_due ?? [])]);
  const firstReady = status === "READY" && !row.readyAt;
  await db.subPayoutAccount.update({
    where: { id: row.id },
    data: { status, dueWords, detailsSubmitted: !!a.details_submitted, payoutsEnabled: !!a.payouts_enabled, transfersActive: a.capabilities?.transfers === "active", ...(firstReady ? { readyAt: new Date() } : {}) },
  });
  const to = payoutToOf(a);
  if (to) await kvSet(payoutToKey(row.organizationId, a.id), to);
  if (firstReady) {
    // The office hears it on the work it was waiting to pay: the sub's latest approved invoice, else their latest award.
    const inv = await db.subInvoice.findFirst({ where: { organizationId: row.organizationId, contractorId: row.contractorId, status: "APPROVED" }, orderBy: { receivedAt: "desc" }, select: { id: true, projectId: true, quoteId: true } });
    const q = inv ? null : await db.projectSubQuote.findFirst({ where: { organizationId: row.organizationId, contractorId: row.contractorId, status: { in: ["AWARDED", "INVOICED"] } }, orderBy: { updatedAt: "desc" }, select: { id: true, projectId: true } });
    const projectId = inv?.projectId ?? q?.projectId ?? null;
    if (projectId) await tellOffice(row.organizationId, projectId, `${row.contractor.name} set up card deposits — you can pay them by card now.`, { contractorId: row.contractorId, invoiceId: inv?.id ?? null, quoteId: inv?.quoteId ?? q?.id ?? null }, `/dashboard/projects/${projectId}/subs?tab=invoices`);
  }
  return { status, dueWords };
}

/** Stripe's account.updated, from either webhook endpoint: true when it was a sub's deposit account. */
export async function subPayoutAccountUpdated(account: Stripe.Account): Promise<boolean> {
  const r = await applyAccount(account as unknown as AccountLike).catch(() => null);
  return r !== null;
}

type DoorQuote = { id: string; organizationId: string; contractorId: string; projectId: string; contractor: { name: string; email: string | null }; organization: { name: string; deletedAt: Date | null } };

async function doorOf(token: string): Promise<DoorQuote | null> {
  if (!TOKEN.test(token)) return null;
  const q = await db.projectSubQuote.findUnique({ where: { publicToken: token }, select: { id: true, organizationId: true, contractorId: true, projectId: true, contractor: { select: { name: true, email: true } }, project: { select: { organization: { select: { name: true, deletedAt: true } } } } } });
  if (!q || q.project.organization.deletedAt) return null;
  return { id: q.id, organizationId: q.organizationId, contractorId: q.contractorId, projectId: q.projectId, contractor: q.contractor, organization: q.project.organization };
}

export type DepositsStart = { ok: true; url: string } | { ok: false; error: string; company: string | null };

/** The sub opened the setup link: their deposit account (made the first time) and Stripe's onboarding page for it —
 *  or, once they are set up, Stripe's own Express dashboard (their payouts; where the bank account is changed). */
export async function depositsStart(token: string, baseUrl: string): Promise<DepositsStart> {
  const q = await doorOf(token);
  if (!q) return { ok: false, error: "This link is not valid. Ask the company for a new one.", company: null };
  const { off, mode } = await offWords();
  if (off) return { ok: false, error: `Card deposits are not available just now — ${q.organization.name} can still pay you by check, ACH or Zelle.`, company: q.organization.name };
  try {
    const { stripe } = await getStripeClient();
    const livemode = mode === "live";
    let row: { stripeAccountId: string; status?: string } | null = await db.subPayoutAccount.findUnique({ where: { contractorId_livemode: { contractorId: q.contractorId, livemode } }, select: { stripeAccountId: true, status: true } });
    if (row?.status === "READY") {
      const login = await stripe.accounts.createLoginLink(row.stripeAccountId);
      return { ok: true, url: login.url };
    }
    if (!row) {
      const acct = await stripe.accounts.create(
        {
          type: "express",
          country: "US",
          ...(q.contractor.email ? { email: q.contractor.email } : {}),
          capabilities: { transfers: { requested: true } },
          business_profile: { name: q.contractor.name.slice(0, 100), product_description: `Subcontract work for ${q.organization.name}, paid through JobFlex`.slice(0, 200) },
          metadata: { jf_purpose: SUB_PAYOUT_PURPOSE, contractorId: q.contractorId, organizationId: q.organizationId },
        },
        { idempotencyKey: `jf-sub-payout-${q.contractorId}-${mode}` },
      );
      row = await db.subPayoutAccount
        .create({ data: { organizationId: q.organizationId, contractorId: q.contractorId, livemode, stripeAccountId: acct.id, status: "ONBOARDING" }, select: { stripeAccountId: true } })
        .catch(async () => db.subPayoutAccount.findUnique({ where: { contractorId_livemode: { contractorId: q.contractorId, livemode } }, select: { stripeAccountId: true } }));
      if (!row) return { ok: false, error: "Stripe's page could not be opened. Try the link again in a minute.", company: q.organization.name };
      await logActivity({ organizationId: q.organizationId, actorId: null, kind: TRAIL_KINDS.PROJECT, summary: `${q.contractor.name} started setting up card deposits`, meta: { projectId: q.projectId, quoteId: q.id, contractorId: q.contractorId } });
    }
    const link = await stripe.accountLinks.create({ account: row.stripeAccountId, type: "account_onboarding", refresh_url: `${baseUrl}/q/${token}/deposits?again=1`, return_url: `${baseUrl}/q/${token}/deposits?done=1` });
    return { ok: true, url: link.url };
  } catch (err) {
    console.error("[subPay] deposits link not made:", err instanceof Error ? err.message : err);
    return { ok: false, error: "Stripe's page could not be opened. Try the link again in a minute.", company: q.organization.name };
  }
}

export type DepositsDone = { ok: boolean; company: string; sub: string; status: string; dueWords: string | null };

/** Where the sub's deposits stand. `fresh`: asked of Stripe now (back from its onboarding, ?done=1); else as last
 *  known here — the link opened again by a sub who is set up says so instead of sending them into Stripe again. */
export async function depositsDone(token: string, fresh = true): Promise<DepositsDone | null> {
  const q = await doorOf(token);
  if (!q) return null;
  const { mode } = await offWords();
  const row = await db.subPayoutAccount.findUnique({ where: { contractorId_livemode: { contractorId: q.contractorId, livemode: mode === "live" } }, select: { stripeAccountId: true, livemode: true, status: true, dueWords: true } });
  if (!row) return { ok: false, company: q.organization.name, sub: q.contractor.name, status: "NONE", dueWords: null };
  const stripe = fresh ? clientFor(row.livemode) : null;
  const now = stripe ? await stripe.accounts.retrieve(row.stripeAccountId).then((a) => applyAccount(a as unknown as AccountLike)).catch(() => null) : null;
  const status = now?.status ?? row.status;
  return { ok: status === "READY", company: q.organization.name, sub: q.contractor.name, status, dueWords: now ? now.dueWords : row.dueWords };
}

type OfficeInvoice = { id: string; number: number; projectId: string; quoteId: string; contractorId: string; status: string; contractor: { name: string; email: string | null }; quote: { publicToken: string }; project: { name: string } };

async function officeInvoice(organizationId: string, invoiceId: string): Promise<OfficeInvoice> {
  const inv = await db.subInvoice.findFirst({ where: { id: invoiceId, organizationId }, select: { id: true, number: true, projectId: true, quoteId: true, contractorId: true, status: true, contractor: { select: { name: true, email: true } }, quote: { select: { publicToken: true } }, project: { select: { name: true } } } });
  if (!inv) throw new Error("Invoice not found");
  return inv;
}

/** The setup link for an invoice's sub (Copy the link). */
export async function depositsLinkOf(organizationId: string, invoiceId: string, baseUrl: string): Promise<string> {
  const inv = await officeInvoice(organizationId, invoiceId);
  return `${baseUrl}/q/${inv.quote.publicToken}/deposits`;
}

/** "Email them the setup link": from the company, to the sub's email on file. */
export async function sendDepositsLink(organizationId: string, invoiceId: string, actorId: string | null, baseUrl: string): Promise<{ ok: true; words: string; link: string } | { ok: false; error: string; link: string }> {
  const inv = await officeInvoice(organizationId, invoiceId);
  const link = `${baseUrl}/q/${inv.quote.publicToken}/deposits`;
  if (!inv.contractor.email) return { ok: false, error: `${inv.contractor.name} has no email on file — copy the link and text it to them.`, link };
  const org = await db.organization.findUnique({ where: { id: organizationId }, select: { id: true, name: true, phone: true, timezone: true, gmailSettingsJson: true, gmailTokensJson: true, billingEmail: true, deletedAt: true } });
  if (!org) return { ok: false, error: "Company not found", link };
  const html = `<p>Hello ${esc(inv.contractor.name)},</p><p>${esc(org.name)} would like to pay you by card through JobFlex — first for your invoice on ${esc(inv.project.name)}.</p><p>To receive card payments, set up deposits once on Stripe's secure page (about 5 minutes — your business, your bank account and the owner's ID): <a href="${esc(link)}">${esc(link)}</a></p><p>Each payment then goes to your bank account, usually within 2 business days. There is no fee to you: ${esc(org.name)} pays the card fee.</p>${org.phone ? `<p>Questions: ${esc(org.phone)}</p>` : ""}`;
  try {
    await sendOrgEmail(org, { mailClass: "transactional", to: inv.contractor.email, subject: `Get paid by card — ${org.name}`, html });
  } catch (err) {
    console.warn(`[subPay] the deposits link to ${inv.contractor.email} failed: ${err instanceof Error ? err.message : String(err)}`);
    return { ok: false, error: "The email did not go out — copy the link and send it to them yourself.", link };
  }
  // Kept beside the tables (the sub has no account row until they open the link), so the pay box says it was sent.
  const { mode } = await offWords();
  await kvSet(linkSentKey(organizationId, inv.contractorId), new Date().toISOString());
  await db.subPayoutAccount.updateMany({ where: { contractorId: inv.contractorId, livemode: mode === "live" }, data: { linkSentAt: new Date() } }).catch(() => null);
  await logActivity({ organizationId, actorId, kind: TRAIL_KINDS.PROJECT, summary: `Sent ${inv.contractor.name} the link to set up card deposits`, meta: { projectId: inv.projectId, quoteId: inv.quoteId, invoiceId: inv.id, contractorId: inv.contractorId } });
  return { ok: true, words: `Sent ${inv.contractor.name} the link to set up card deposits (${inv.contractor.email}). You'll hear when they're set up.`, link };
}

/** "Check again": the sub's deposit account read from Stripe now. */
export async function checkDeposits(organizationId: string, invoiceId: string): Promise<string> {
  const inv = await officeInvoice(organizationId, invoiceId);
  const { mode } = await offWords();
  const row = await db.subPayoutAccount.findUnique({ where: { contractorId_livemode: { contractorId: inv.contractorId, livemode: mode === "live" } }, select: { stripeAccountId: true, livemode: true } });
  if (!row) return `${inv.contractor.name} hasn't opened the setup link yet.`;
  const stripe = clientFor(row.livemode);
  const r = stripe ? await stripe.accounts.retrieve(row.stripeAccountId).then((a) => applyAccount(a as unknown as AccountLike)).catch(() => null) : null;
  if (!r) return "Stripe could not be asked just now — try again in a minute.";
  return r.status === "READY" ? `${inv.contractor.name} is set up — you can pay them by card.` : `${inv.contractor.name} hasn't finished${r.dueWords ? ` — Stripe still needs ${r.dueWords}` : ""}.`;
}

// ── a card payment ───────────────────────────────────────────────────────────

/** Where Stripe sends the payer back: the subs page they paid from — the phone's own when they paid on a phone. */
const cardBack = (baseUrl: string, projectId: string, invoiceId: string, phone: boolean) => `${baseUrl}${phone ? `/mobile-project-subs-v1/${projectId}` : `/dashboard/projects/${projectId}/subs`}?tab=invoices&invoice=${invoiceId}`;

/** "Pay $X by card": Stripe's card page for what is left on an approved invoice, the sub's account the destination.
 *  `phone`: pressed on the handheld page — Stripe sends them back to that one. */
export async function startCardPayment(organizationId: string, invoiceId: string, actor: { userId: string | null; email: string | null }, baseUrl: string, phone = false): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const inv = await db.subInvoice.findFirst({
    where: { id: invoiceId, organizationId },
    select: { id: true, number: true, status: true, amount: true, invoiceNumber: true, milestoneName: true, projectId: true, quoteId: true, contractorId: true, contract: { select: { retainagePct: true } }, contractor: { select: { name: true } }, project: { select: { name: true } }, payments: { select: { amount: true, retainageHeld: true, retainageRelease: true, status: true, invoiceId: true } } },
  });
  if (!inv) return { ok: false, error: "Invoice not found." };
  if (inv.status !== "APPROVED") return { ok: false, error: inv.status === "PAID" ? "This invoice is paid in full." : "Approve the invoice before paying it." };
  if (inv.amount == null) return { ok: false, error: "Confirm the amount first." };
  const { off, mode } = await offWords();
  if (off) return { ok: false, error: off };
  const livemode = mode === "live";
  const acct = await db.subPayoutAccount.findUnique({ where: { contractorId_livemode: { contractorId: inv.contractorId, livemode } }, select: { stripeAccountId: true, status: true } });
  if (!acct || acct.status !== "READY") return { ok: false, error: `${inv.contractor.name} hasn't finished setting up card deposits yet.` };
  const s = settledOf(inv.id, inv.payments);
  const sug = paymentSuggestion({ invoiceAmount: inv.amount, settledSoFar: s.settled, retainagePct: inv.contract?.retainagePct ?? null });
  const amountCents = cents(sug.amount);
  if (amountCents < MIN_CARD_CENTS) return { ok: false, error: "Nothing is left to pay on it by card." };
  const t = cardTotals(amountCents);
  const { stripe } = await getStripeClient();

  // One card payment open per invoice: an older one is closed first so it can never be paid as well — or landed, when
  // it was paid meanwhile and Stripe's word has not reached us yet.
  const open = await db.subCardPayment.findMany({ where: { invoiceId: inv.id, status: "OPEN" }, select: { id: true, stripeSessionId: true, livemode: true } });
  for (const o of open) {
    const c = clientFor(o.livemode);
    if (o.stripeSessionId && c) {
      const old = await c.checkout.sessions.retrieve(o.stripeSessionId).catch(() => null);
      if (old?.payment_status === "paid") {
        await landSession(o.id, old);
        return { ok: false, error: "A card payment on this invoice just went through — it is recorded now." };
      }
      if (old && old.status === "open") await c.checkout.sessions.expire(o.stripeSessionId).catch(() => null);
    }
    await db.subCardPayment.updateMany({ where: { id: o.id, status: "OPEN" }, data: { status: "EXPIRED" } });
  }

  const cp = await db.subCardPayment.create({ data: { organizationId, projectId: inv.projectId, contractorId: inv.contractorId, quoteId: inv.quoteId, invoiceId: inv.id, stripeAccountId: acct.stripeAccountId, livemode, amountCents: t.amountCents, heldCents: cents(sug.held), feeCents: t.feeCents, totalCents: t.totalCents, createdById: actor.userId }, select: { id: true } });
  const metadata = { jf_purpose: SUB_CARD_PURPOSE, cardPaymentId: cp.id, invoiceId: inv.id, organizationId };
  const what = `${invoiceNo(inv.number)} · ${inv.contractor.name}`;
  const back = cardBack(baseUrl, inv.projectId, inv.id, phone);
  try {
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        ...CARD_ONLY_CHECKOUT,
        line_items: [
          { quantity: 1, price_data: { currency: "usd", unit_amount: t.amountCents, product_data: { name: what, description: `${inv.project.name}${inv.milestoneName ? ` — ${inv.milestoneName}` : ""}${inv.invoiceNumber ? ` · their invoice #${inv.invoiceNumber}` : ""}`.slice(0, 500) } } },
          { quantity: 1, price_data: { currency: "usd", unit_amount: t.feeCents, product_data: { name: "Card fee", description: `Stripe's card fee and its fee for sending the money to ${inv.contractor.name}'s bank, so they get the full ${money(t.amountCents)}`.slice(0, 500) } } },
        ],
        payment_intent_data: { transfer_data: { destination: acct.stripeAccountId, amount: t.amountCents }, description: `${what} · ${inv.project.name}`.slice(0, 500), metadata, ...(actor.email ? { receipt_email: actor.email } : {}) },
        metadata,
        client_reference_id: cp.id,
        ...(actor.email ? { customer_email: actor.email } : {}),
        success_url: `${back}&card=${cp.id}&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${back}&card=cancelled`,
      },
      { idempotencyKey: `jf-sub-card-${cp.id}` },
    );
    if (!session.url) throw new Error("Stripe gave no page address");
    await db.subCardPayment.update({ where: { id: cp.id }, data: { stripeSessionId: session.id } });
    await logActivity({ organizationId, actorId: actor.userId, kind: TRAIL_KINDS.PROJECT, summary: `Opened a card payment of ${money(t.totalCents)} — ${money(t.amountCents)} to ${inv.contractor.name} for ${invoiceNo(inv.number)}, ${money(t.feeCents)} card fee`, meta: { projectId: inv.projectId, quoteId: inv.quoteId, invoiceId: inv.id, cardPaymentId: cp.id } });
    return { ok: true, url: session.url };
  } catch (err) {
    console.error("[subPay] card page not opened:", err instanceof Error ? err.message : err);
    await db.subCardPayment.update({ where: { id: cp.id }, data: { status: "FAILED" } }).catch(() => null);
    return { ok: false, error: "Stripe's card page could not be opened. Try again in a minute." };
  }
}

/** A paid session's payment on its invoice — once, whichever door comes first. `words` is the whole of it (the page's
 *  note); `panel` leaves out the stage, which the invoice panel's own stage block says. */
async function landSession(cardPaymentId: string, session: Stripe.Checkout.Session): Promise<{ words: string; panel: string; already: boolean }> {
  const cp = await db.subCardPayment.findUnique({ where: { id: cardPaymentId }, select: { id: true, organizationId: true, projectId: true, quoteId: true, invoiceId: true, contractorId: true, amountCents: true, heldCents: true, feeCents: true, totalCents: true, status: true, createdById: true, contractor: { select: { name: true } }, invoice: { select: { number: true } } } });
  if (!cp) return { words: "That card payment is not on file.", panel: "That card payment is not on file.", already: true };
  const claimed = await db.subCardPayment.updateMany({ where: { id: cp.id, status: { in: ["OPEN", "EXPIRED", "FAILED"] } }, data: { status: "PAID", paidAt: new Date(), paymentIntentId: refId(session.payment_intent) } });
  if (claimed.count === 0) return { words: `The card payment to ${cp.contractor.name} is recorded already.`, panel: `The card payment to ${cp.contractor.name} is recorded already.`, already: true };
  const org = await db.organization.findUnique({ where: { id: cp.organizationId }, select: { timezone: true } });
  const paidAt = localDayKey(new Date(), org?.timezone || "America/New_York");
  try {
    const r = await recordPayment(
      cp.organizationId,
      { invoiceId: cp.invoiceId, amount: cp.amountCents / 100, held: cp.heldCents / 100, release: false, method: "JFCARD", reference: null, paidAt, waiverKind: null, waiverFile: null, note: `Paid by card through JobFlex — ${money(cp.totalCents)} charged, ${money(cp.feeCents)} card fee`, key: `jfcard:${session.id}` },
      cp.createdById,
    );
    await db.subCardPayment.update({ where: { id: cp.id }, data: { paymentId: r.payment.id } });
    const stage = afterPayWords(r.stage);
    const paid = `${r.payment.words} — ${cp.contractor.name}${r.email === "sent" ? ", who was emailed" : ""}. ${money(cp.totalCents)} was charged to your card (${money(cp.feeCents)} card fee).`;
    return { words: `${paid}${stage ? ` ${stage}` : ""}`, panel: paid, already: r.duplicate };
  } catch (err) {
    // The money moved but the invoice took no payment (paid another way meanwhile, voided): the office is told.
    const why = err instanceof Error ? err.message : String(err);
    console.error(`[subPay] card payment ${cp.id} paid but not recorded: ${why}`);
    await tellOffice(cp.organizationId, cp.projectId, `A card payment of ${money(cp.amountCents)} to ${cp.contractor.name} went through, but ${invoiceNo(cp.invoice.number)} could not take it (${why}). Look at the invoice — a refund goes through JobFlex support.`, { quoteId: cp.quoteId, invoiceId: cp.invoiceId, cardPaymentId: cp.id }, `/dashboard/projects/${cp.projectId}/subs?tab=invoices`);
    const words = `The card payment went through, but ${invoiceNo(cp.invoice.number)} could not take it: ${why}`;
    return { words, panel: words, already: false };
  }
}

/** `words`: the whole of what happened (the page's note); `panel`: what the invoice panel says above its own blocks. */
export type CardFinish = { status: "paid" | "pending" | "invalid"; words: string; panel: string; invoiceId: string | null };

/** Back from Stripe's card page (the subs page with ?card=<id>&session_id=<cs>): the session read, the payment recorded. */
export async function finishCardPayment(organizationId: string, cardPaymentId: string, sessionId: string): Promise<CardFinish> {
  const none: CardFinish = { status: "invalid", words: "", panel: "", invoiceId: null };
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId) || !/^[A-Za-z0-9_-]{8,64}$/.test(cardPaymentId)) return none;
  const cp = await db.subCardPayment.findFirst({ where: { id: cardPaymentId, organizationId }, select: { id: true, invoiceId: true, stripeSessionId: true, livemode: true, status: true, contractor: { select: { name: true } } } });
  if (!cp || cp.stripeSessionId !== sessionId) return none;
  const said = (status: CardFinish["status"], words: string): CardFinish => ({ status, words, panel: words, invoiceId: cp.invoiceId });
  if (cp.status === "PAID") return said("paid", `The card payment to ${cp.contractor.name} is recorded.`);
  const stripe = clientFor(cp.livemode);
  const session = stripe ? await stripe.checkout.sessions.retrieve(sessionId).catch(() => null) : null;
  if (!session || session.metadata?.cardPaymentId !== cp.id) return { ...none, invoiceId: cp.invoiceId };
  if (session.payment_status !== "paid") return said("pending", "Stripe has not confirmed the card payment yet — it is recorded here the moment it does.");
  const r = await landSession(cp.id, session);
  return { status: "paid", words: r.words, panel: r.panel, invoiceId: cp.invoiceId };
}

/** Stripe's checkout.session.completed: true when the session was a sub's card payment (landed, or not paid yet). */
export async function completeFromSubCardSession(session: Stripe.Checkout.Session): Promise<boolean> {
  if (session.metadata?.jf_purpose !== SUB_CARD_PURPOSE) return false;
  const id = session.metadata.cardPaymentId ?? "";
  const cp = id ? await db.subCardPayment.findUnique({ where: { id }, select: { id: true, stripeSessionId: true } }) : null;
  if (!cp || cp.stripeSessionId !== session.id) return true;
  if (session.payment_status === "paid" && refId(session.payment_intent)) await landSession(cp.id, session);
  return true;
}

/** Stripe's checkout.session.expired: the open card payment closed. */
export async function subCardSessionExpired(session: Stripe.Checkout.Session): Promise<boolean> {
  if (session.metadata?.jf_purpose !== SUB_CARD_PURPOSE) return false;
  await db.subCardPayment.updateMany({ where: { stripeSessionId: session.id, status: "OPEN" }, data: { status: "EXPIRED" } });
  return true;
}

/** Stripe's charge.dispute.created on a sub's card payment: marked, and the office told. */
export async function subCardDisputed(dispute: Stripe.Dispute): Promise<boolean> {
  const pi = refId(dispute.payment_intent);
  if (!pi) return false;
  const cp = await db.subCardPayment.findFirst({ where: { paymentIntentId: pi }, select: { id: true, organizationId: true, projectId: true, quoteId: true, invoiceId: true, totalCents: true, contractor: { select: { name: true } }, invoice: { select: { number: true } } } });
  if (!cp) return false;
  await db.subCardPayment.update({ where: { id: cp.id }, data: { status: "DISPUTED", disputedAt: new Date() } });
  await tellOffice(cp.organizationId, cp.projectId, `The card payment of ${money(cp.totalCents)} to ${cp.contractor.name} for ${invoiceNo(cp.invoice.number)} is disputed by the card's bank. JobFlex support will be in touch.`, { quoteId: cp.quoteId, invoiceId: cp.invoiceId, cardPaymentId: cp.id }, `/dashboard/projects/${cp.projectId}/subs?tab=invoices`);
  return true;
}

export type CardReturn = { invoice: string | null; news: { words: string; note?: string; err: boolean } | null };

/** A subs page's own address read for a return from Stripe's card page (the desk page and the phone's both call it):
 *  ?invoice=<id> opens that invoice; ?card=<card payment id>&session_id=<cs_…> records the payment BEFORE the page's
 *  read, so the invoice opens paid; ?card=cancelled says nothing was charged. `news.words` is the panel's line,
 *  `news.note` the whole of it for the page's note. */
export async function cardReturnOf(organizationId: string, sp: Record<string, string | string[] | undefined>): Promise<CardReturn> {
  const invoice = typeof sp.invoice === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(sp.invoice) ? sp.invoice : null;
  if (typeof sp.card === "string" && typeof sp.session_id === "string") {
    const f = await finishCardPayment(organizationId, sp.card, sp.session_id).catch(() => null);
    return { invoice: f?.invoiceId ?? invoice, news: f && f.status !== "invalid" ? { words: f.panel, note: f.words, err: false } : null };
  }
  if (sp.card === "cancelled") return { invoice, news: { words: "The card payment was cancelled — nothing was charged.", err: true } };
  return { invoice, news: null };
}
