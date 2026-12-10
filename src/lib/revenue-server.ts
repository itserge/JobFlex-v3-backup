import "server-only";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { readSubscribersData } from "@/lib/subscribersRead";
import { namedPlanParts, planPartsLabel } from "@/lib/planParts";
import { getStripe } from "@/lib/sdk/stripe";
import { invoiceSubscriptionId } from "@/lib/stripeCompat";
import { CARD_EXPAND } from "@/lib/paymentCard";
import { computeMetrics } from "@/components/v3/admin-subscribers/billing-metrics";
import { revenueDate, type RevenueCustomer, type RevenueReport } from "./revenue-contract";
import { readToolPlansNumbers } from "@/lib/toolPlans/numbersServer";
import { collectRevenue } from "@/lib/revenueCollect";
import { revenuePoints } from "@/lib/revenuePoints";
import { computeRenewals, type RenewalBill, type RenewalSub } from "@/lib/revenueRenewals";
import { isYearly, yearlyList, yearlySummary, type YearlyReport } from "@/lib/yearlyPlans";
import { paymentsBookRows, refundedByBill, type BookRow } from "@/lib/stripePaymentsBook";
import { computeStay, type StayReport } from "@/lib/revenueStay";

const idOf = (v: string | { id: string } | null | undefined) => typeof v === "string" ? v : v?.id ?? null;
const CAP = 10000;
/** Each Stripe request gives up after this long (Stripe's own default is 80 s, retried twice — one slow call could
 *  outlast the page). The read runs behind a saved copy (lib/revenueSaved), so a slow one only delays the next figures. */
const REQ = { timeout: 30_000 } as const;
/** THE NEXT-BILL PREVIEWS (the 30-day forecast only) get this long all together, each one this long, and no retry.
 *  2026-11-22: with each part of the read on its mark, the read that died sat in "upcoming invoices" — every part
 *  before it took 0.2–21 s — while a read an hour earlier finished whole in 33 s: Stripe answered the previews slowly
 *  or not at all, and one stuck preview cost the whole read (MRR, Collected, the customers), so nothing was saved.
 *  Previews not done in time are left out of the forecast, and the page says so. */
const PREVIEW_BUDGET_MS = 120_000;
const PREVIEW_ONE = { timeout: 15_000, maxNetworkRetries: 0 } as const;
/** A promise given up on after `ms` (the request's own timeout, should it ever not fire). */
const within = <T>(work: Promise<T>, ms: number): Promise<T> => new Promise<T>((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(`no answer in ${ms} ms`)), ms);
  work.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
});
/** Each part of the read as it starts (ms null) and ends (its ms) — lib/revenueSaved keeps it on the read's mark, so a
 *  read that dies says where it was (2026-11-22: every read after Nov 16 was cut off at the time limit, unseen). */
export type ReadProgress = (part: string, ms: number | null) => void;
/** What the saved copy (lib/revenueSaved) hands the read. 2026-11-26 (owner: "why in admin revenue page are not
 *  updating"): the page showed the read of Nov 22 for four days — every read since went quiet right after the bill
 *  previews, in work that was never timed and never let a mark be written. Now that work is timed too, the marks are
 *  given a moment to land before it, and the figures are saved before the previews: the previews can only ever cost
 *  the 30-day forecast, never MRR, Collected or the customers. */
export type ReadHooks = {
  progress?: ReadProgress;
  /** Waits a moment for the marks written so far: called before work that runs in one stretch. */
  flush?: () => Promise<void>;
  /** The read's figures before the bill previews (the forecast counts cancellations only), to be saved at once. */
  onFirst?: (report: RevenueReport) => Promise<void>;
  /** Every paid plan bill of the read, cut down to a row each (lib/stripePaymentsBook), with whether the account read
   *  is the live one — kept for the investors page, which reads them saved and never asks Stripe itself (2026-12-03:
   *  its own read of the same list had been timing out on every view). */
  onPayments?: (rows: BookRow[], live: boolean) => Promise<void>;
};
/** How long each part of the read took, in the server log and on the read's mark: a slow read says which part was slow. */
function timer(progress?: ReadProgress, flush?: () => Promise<void>) {
  async function timed<T>(name: string, work: Promise<T>): Promise<T> {
    const t = Date.now();
    progress?.(name, null);
    try { return await work; } finally { const ms = Date.now() - t; console.info(`[revenue] ${name} ${ms}ms`); progress?.(name, ms); }
  }
  /** Work done in one stretch: its start is on the mark before it begins, so if it never ends the mark says where. */
  async function timedNow<T>(name: string, work: () => T): Promise<T> {
    progress?.(name, null);
    await flush?.();
    const t = Date.now();
    try { return work(); } finally { const ms = Date.now() - t; console.info(`[revenue] ${name} ${ms}ms`); progress?.(name, ms); }
  }
  return { timed, timedNow };
}
async function collect<T>(list: AsyncIterable<T>): Promise<T[]> {
  const result: T[] = [];
  for await (const item of list) {
    if (result.length >= CAP) throw new Error("Stripe scan limit reached. Revenue totals are unavailable rather than partial.");
    result.push(item);
  }
  return result;
}
async function pool<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const output: R[] = new Array(items.length); let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(6, items.length) }, async () => {
    while (cursor < items.length) { const i = cursor++; output[i] = await fn(items[i]); }
  }));
  return output;
}

/** Read-only. Authorization is checked before any Stripe or customer data is read.
 * No synthetic historic snapshots: history is reconstructed from paid recurring
 * invoice coverage. Today's MRR uses the same facts/rule as Subscribers. */
export async function getRevenueReport(): Promise<RevenueReport> {
  await requirePlatformAdmin();
  return readRevenueReport();
}

/** The read itself, unguarded: the page checks the platform admin first, then this runs — inline or after the
 *  response (lib/revenueSaved), where the request's cookies are gone. */
export async function readRevenueReport(hooks: ReadHooks = {}): Promise<RevenueReport> {
  const { progress, flush, onFirst, onPayments } = hooks;
  const started = Date.now();
  const { timed, timedNow } = timer(progress, flush);
  const stripe = getStripe();
  const [billing, subscriptions, invoices, payments, charges, refunds, disputes] = await Promise.all([
    timed("subscribers", readSubscribersData()),
    timed("subscriptions", collect(stripe.subscriptions.list({ status: "all", limit: 100, expand: [...CARD_EXPAND, "data.default_source"] }, REQ))),
    // Each bill with its own payments too: a charge is tied to its bill through them (lib/revenueCollect).
    timed("invoices", collect(stripe.invoices.list({ limit: 100, expand: ["data.payments"] }, REQ))),
    timed("invoice payments", collect(stripe.invoicePayments.list({ limit: 100 }, REQ))),
    timed("charges", collect(stripe.charges.list({ limit: 100 }, REQ))),
    timed("refunds", collect(stripe.refunds.list({ limit: 100 }, REQ))),
    timed("disputes", collect(stripe.disputes.list({ limit: 100 }, REQ))),
  ]);
  if (!billing.stripeLive || billing.truncated) throw new Error("A complete Stripe subscription read is required.");
  // The bills just read, kept for the investors page before anything else can go wrong with this read. Never worth
  // the figures: a failure here is logged and the read goes on.
  if (onPayments) await timed("payments book", onPayments(paymentsBookRows(invoices, refunds, disputes), invoices[0]?.livemode ?? subscriptions[0]?.livemode ?? !process.env.STRIPE_SECRET_KEY_TEST).catch((error: unknown) => { console.warn("[revenue] payments book not saved:", error instanceof Error ? error.message : error); }));
  const now = Math.floor(Date.now() / 1000), today = revenueDate(now), currency = billing.metrics.currency;
  const warnings = new Set<string>();
  const facts = new Map(billing.rows.filter(r => r.source === "stripe").map(r => [r.id, r]));
  const subById = new Map(subscriptions.map(s => [s.id, s]));
  const invoiceById = new Map(invoices.filter(i => invoiceSubscriptionId(i)).map(i => [i.id, i]));
  const customerBook = new Map<string, RevenueCustomer>();
  for (const s of subscriptions) {
    const id = idOf(s.customer)!; const f = facts.get(s.id);
    const c = typeof s.customer === "object" && !s.customer.deleted ? s.customer : null;
    if (!customerBook.has(id)) customerBook.set(id, { id, name: f?.orgName || c?.name || c?.email || "Deleted customer", email: c?.email || f?.customerEmail || "", plans: "", status: "", paymentMethod: "None", monthly: 0, collected: 0, refunded: 0, overdue: 0, nextDate: null, nextAmount: null, forecast: "Excluded" });
    const row = customerBook.get(id)!;
    // One entry per plan, told apart by its whole name — a new plan's name has " · " in it, so the joined line is never split back.
    const parts = f?.planParts ?? namedPlanParts(s.items.data[0]?.price.nickname || "Legacy plan"); const list = row.planList ?? (row.planList = []);
    if (!list.some(p => planPartsLabel(p) === planPartsLabel(parts))) list.push(parts); row.plans = list.map(planPartsLabel).join(" / ");
    const statuses = new Set(row.status ? row.status.split(" / ") : []); statuses.add(s.status); row.status = [...statuses].join(" / ");
    if (f?.countsTowardMrr) row.monthly += f.amountCents;
    // Paid by the year (lib/yearlyPlans): the row's month is a twelfth of this bill, and the Users tab says so.
    if (f?.countsTowardMrr && isYearly(f.term)) row.yearly = { upfront: (row.yearly?.upfront ?? 0) + (f.termCents ?? 0), renews: f.currentPeriodEnd ? revenueDate(f.currentPeriodEnd.getTime() / 1000) : row.yearly?.renews ?? null };
  }
  // What came in: each captured charge on its plan bill, a paid bill no charge could be tied to from the bill itself,
  // refunds and disputes taken off; bills paid outside Stripe told apart (lib/revenueCollect).
  const money = collectRevenue({ currency, invoices: [...invoiceById.values()], payments, charges, refunds, disputes });
  const { movements, gross, refunded } = money;
  if (money.otherCurrency) warnings.add("Other-currency payments are excluded; no exchange rates are assumed.");
  for (const [customer, cents] of money.refundedBy) { const row = customerBook.get(customer); if (row) row.refunded += cents; }
  for (const [customer, cents] of money.outside.byCustomer) { const row = customerBook.get(customer); if (row) row.outside = (row.outside ?? 0) + cents; }
  for (const m of movements) { const row = customerBook.get(m.customer); if (row) row.collected += m.amount; }
  let overdue = 0;
  for (const inv of invoiceById.values()) if (inv.currency === currency && inv.status === "open" && inv.amount_remaining > 0 && (inv.attempted || (inv.due_date && inv.due_date < now))) {
    overdue += inv.amount_remaining; const row = customerBook.get(idOf(inv.customer)!); if (row) row.overdue += inv.amount_remaining;
  }
  const historic = await timed("invoice lines", pool([...invoiceById.values()].filter(i => i.status === "paid" && i.currency === currency), async i => {
    const lines = i.lines.has_more ? await collect(stripe.invoices.listLineItems(i.id, { limit: 100 }, REQ)) : i.lines.data;
    return { i, lines };
  }));
  const priceIds = new Set(historic.flatMap(({ lines }) => lines.map(l => l.pricing?.price_details?.price).filter((p): p is string => typeof p === "string")));
  const priceBook = new Map((await timed("prices", pool([...priceIds], id => stripe.prices.retrieve(id, {}, REQ)))).map(p => [p.id, p]));
  const coverage: { start: number; end: number; amount: number }[] = [];
  for (const { i, lines } of historic) for (const line of lines) {
    const detail = line.parent?.subscription_item_details;
    const price = priceBook.get(line.pricing?.price_details?.price || "");
    if (!detail || detail.proration || !price?.recurring || price.recurring.usage_type === "metered") continue;
    const sub = subById.get(invoiceSubscriptionId(i)!);
    const end = Math.min(line.period.end, sub?.ended_at || Infinity);
    const start = Math.max(line.period.start, i.status_transitions.paid_at || i.created);
    const net = Math.max(0, line.amount - (line.discount_amounts || []).reduce((a, d) => a + d.amount, 0));
    const r = price.recurring; const months = r.interval_count * ({ month: 1, year: 12, week: 12 / 52, day: 12 / 365 }[r.interval]);
    coverage.push({ start, end, amount: net / months });
  }
  const horizon = now + 30 * 86400;
  type Future = { at: number; mrrDelta: number; cash: number };
  /** Cancellations: known from the subscriptions alone. Trials turning paid and renewals need the bill previews. */
  const stops: Future[] = []; const previewed: Future[] = [];
  let eligibleTrials = 0, excludedTrials = 0;
  // Each subscription once, with no Stripe call: its payment method on the customer's row, its cancellation, and
  // whether its next bill can be previewed.
  const toPreview = await timedNow("next bills", () => {
    const out: Array<{ s: (typeof subscriptions)[number]; f: NonNullable<ReturnType<typeof facts.get>>; row: RevenueCustomer; trial: boolean; stop: number | null; date: number }> = [];
    for (const s of subscriptions) {
      const f = facts.get(s.id); const row = customerBook.get(idOf(s.customer)!)!;
      const trial = s.status === "trialing";
      const stop = s.cancel_at || (s.cancel_at_period_end ? Math.min(...s.items.data.map(i => i.current_period_end)) : null);
      if (f?.countsTowardMrr && stop) stops.push({ at: stop, mrrDelta: -f.amountCents, cash: 0 });
      const c = typeof s.customer === "object" && !s.customer.deleted ? s.customer : null;
      const pm = s.default_payment_method || c?.invoice_settings.default_payment_method;
      const source = s.default_source || c?.default_source;
      const methodName = pm && typeof pm === "object" ? (pm.type === "card" ? "Card" : pm.type === "link" ? "Link" : pm.type.replaceAll("_", " ")) : pm ? "Saved method" : source ? "Saved source" : "None";
      if (row.paymentMethod === "None" || s.status === "trialing" || s.status === "active") row.paymentMethod = methodName;
      const date = trial ? s.trial_end : Math.min(...s.items.data.map(i => i.current_period_end));
      const card = pm && typeof pm === "object" ? pm.card : source && typeof source === "object" && source.object === "card" ? source : null;
      const cardExpiry = card ? Date.UTC(card.exp_year, card.exp_month, 1) / 1000 : null;
      const hasMethod = Boolean(pm || source) && (!cardExpiry || cardExpiry > (date || now)) && (!card || !("checks" in card) || card.checks?.cvc_check !== "fail");
      const eligible = f && f.currency === currency && !f.paused && !f.comped && hasMethod && s.collection_method === "charge_automatically" && (s.status === "active" || trial) && date && (!stop || stop > date);
      if (!eligible) { if (trial) excludedTrials++; continue; }
      out.push({ s, f, row, trial, stop, date });
    }
    return out;
  });
  // RENEWALS (2026-11-29): every plan bill of a new period by outcome — paid at once, paid after failing, still being
  // retried, lost after Stripe's last try — from the bills and subscriptions already read (lib/revenueRenewals).
  // AFTER A PAID MONTH (2026-12-09, lib/revenueStay): the same bills and subscriptions, followed customer by customer —
  // who paid the next month, who canceled before it, whose card failed. Each bill carries what of it went back, each
  // subscription when it was made and whether it is yearly. A failure there costs that block, never the report.
  const { renewals, stay } = await timedNow("renewals", (): { renewals: ReturnType<typeof computeRenewals>; stay: StayReport | undefined } => {
    const backByBill = refundedByBill(invoices, refunds, disputes);
    const bills: RenewalBill[] = [];
    for (const i of invoiceById.values()) {
      const sub = invoiceSubscriptionId(i); const customer = idOf(i.customer);
      if (!sub || !customer || !i.id) continue;
      bills.push({ id: i.id, customer, subscription: sub, created: i.created, currency: i.currency, billingReason: i.billing_reason ?? null, status: i.status ?? "", amountDue: i.amount_due, amountPaid: i.amount_paid, attempts: i.attempt_count ?? 0, attempted: Boolean(i.attempted), nextTry: i.next_payment_attempt ?? null, paidAt: i.status_transitions?.paid_at ?? null, refundedCents: backByBill.get(i.id) ?? 0 });
    }
    const subs: RenewalSub[] = subscriptions.map(s => ({
      id: s.id, customer: idOf(s.customer)!, status: s.status,
      periodEnd: s.items.data.length ? Math.min(...s.items.data.map(i => i.current_period_end)) : null,
      trialEnd: s.trial_end ?? null, cancelAtPeriodEnd: Boolean(s.cancel_at_period_end), cancelAt: s.cancel_at ?? null,
      endedAt: s.ended_at ?? null, canceledAt: s.canceled_at ?? null, cancelReason: s.cancellation_details?.reason ?? null,
      monthlyCents: facts.get(s.id)?.amountCents ?? 0,
      created: s.created, yearly: s.items.data.some(i => i.price?.recurring?.interval === "year"),
    }));
    let stay: StayReport | undefined;
    try { stay = computeStay({ bills, subs, currency, now }); }
    catch (error) { console.error("[revenue] who stays after a paid month failed", error instanceof Error ? `${error.name}: ${error.message}` : "UnknownError"); }
    return { renewals: computeRenewals({ bills, subs, currency, now, nameOf: c => customerBook.get(c)?.name ?? "Customer" }), stay };
  });
  const metrics = computeMetrics(billing.rows, currency), mrr = metrics.mrrCents;
  if (metrics.mrrUnpriced || metrics.mrrPartlyPriced || metrics.mrrRestrictedDiscount) warnings.add("Some recurring prices or restricted discounts are incomplete; MRR is a floor. See Subscribers.");
  // YEARLY PLANS, PAID UP FRONT (2026-12-02, lib/yearlyPlans): from the very rows the MRR is the sum of — each counts
  // there as a twelfth of its year's bill, and its whole payment is in Collected on the day it was paid.
  const yearly = await timedNow("yearly plans", (): YearlyReport => {
    const day = (at: Date) => revenueDate(at.getTime() / 1000);
    return { ...yearlySummary(billing.rows, new Date(now * 1000), mrr, day), list: yearlyList(billing.rows, day) };
  });
  const collected = movements.reduce((a, m) => a + m.amount, 0);
  // The new plans' numbers (Base + Tools, part 5), from these very rows — never a second Stripe read. A failure here
  // leaves them out; it never costs the rest of the report.
  const toolPlans = await timed("new plans", readToolPlansNumbers(billing.rows, "stripe").catch((error: unknown) => {
    console.error("[revenue] new plans' numbers failed", error instanceof Error ? `${error.name}: ${error.message}` : "UnknownError");
    return undefined;
  }));
  const report = (future: Future[], extra: string[]): RevenueReport => {
    const { points, cappedFrom } = revenuePoints({ now, today, mrr, collected, movements, coverage, future, horizon });
    const notes = [...warnings, ...extra];
    if (cappedFrom) notes.push(`The chart starts ten years back: a payment is dated ${cappedFrom}, which cannot be right — see it in Stripe.`);
    const last = points.at(-1)!;
    return { asOf: new Date(now * 1000).toISOString(), currency, live: subscriptions[0]?.livemode ?? !process.env.STRIPE_SECRET_KEY_TEST, mrr, arr: mrr * 12, gross, refunds: refunded, collected, projectedMrr: last.forecastMrr ?? mrr, projectedCollected: last.forecastCollected ?? collected, eligibleTrials, excludedTrials, overdue, fromBills: money.fromBills, outsideStripe: { count: money.outside.count, cents: money.outside.cents }, points, customers: [...customerBook.values()].map(c => ({ ...c, planList: c.planList ? [...c.planList] : c.planList })).sort((a, b) => b.collected - a.collected), warnings: notes, ...(toolPlans ? { toolPlans } : {}), renewals, ...(stay ? { stay } : {}), yearly };
  };
  // THE FIGURES FIRST: everything but the bill previews, saved before they run.
  if (onFirst) {
    const waiting = toPreview.filter(p => p.trial).length;
    const first = await timedNow("figures", () => report(stops, [`The 30-day forecast is still being worked out: until Stripe's previews of the next bills are in, it counts cancellations only${waiting ? ` (${waiting} trial${waiting === 1 ? "" : "s"} waiting)` : ""}.`]));
    await timed("saved before the previews", onFirst({ ...first, excludedTrials: excludedTrials + waiting }));
  }
  const previewsUntil = Date.now() + PREVIEW_BUDGET_MS; let previewsLate = 0, previewsDone = 0;
  await timed("upcoming invoices", pool(toPreview, async ({ s, f, row, trial, stop, date }) => {
    if (Date.now() > previewsUntil) { previewsLate++; if (trial) excludedTrials++; return; }
    try {
      const p = await within(stripe.invoices.createPreview({ subscription: s.id }, PREVIEW_ONE), PREVIEW_ONE.timeout + 5_000);
      if (++previewsDone % 10 === 0) progress?.("previews done (count)", previewsDone);
      if (p.currency !== currency) { if (trial) excludedTrials++; return; }
      const at = Math.max(date, p.next_payment_attempt || date);
      if (trial) {
        eligibleTrials++; previewed.push({ at: date, mrrDelta: f.amountCents, cash: 0 });
        if (stop) previewed.push({ at: stop, mrrDelta: -f.amountCents, cash: 0 });
      }
      if (at > now && at <= horizon && (!stop || at < stop)) previewed.push({ at, mrrDelta: 0, cash: p.amount_due });
      if (!row.nextDate || at < Date.parse(row.nextDate) / 1000) { row.nextDate = new Date(at * 1000).toISOString(); row.nextAmount = p.amount_due; }
      row.forecast = trial ? "Trial → paid" : "Renewal";
      if (s.items.data.some(i => !["month", "year"].includes(i.price.recurring?.interval || ""))) warnings.add("Cash forecast includes the next invoice only for short billing intervals.");
    } catch {
      if (trial) excludedTrials++;
      warnings.add("Some upcoming invoices could not be previewed and are excluded from the forecast.");
    }
  }));
  progress?.("previews done (count)", previewsDone);
  if (previewsLate) warnings.add(`Stripe was slow to preview the next bills: ${previewsLate} of them are left out of the 30-day forecast this time (MRR, Collected and the customers are complete).`);
  const whole = await timedNow("chart", () => report([...stops, ...previewed], []));
  console.info(`[revenue] read ${Date.now() - started}ms — ${subscriptions.length} subscriptions, ${invoices.length} invoices, ${charges.length} charges, ${whole.points.length} days`);
  return whole;
}
