import "server-only";
// THE NEW PLANS ON THE BILL (Base + Tools, part 2 — owner, 2026-11-10). One Stripe subscription per shop, the way the
// Deck Studio line already works (lib/deckAddonBilling): the plan's line, one line per tool on the bill, and one
// extra-people line whose quantity is the people past the plan's. Lines are told by their price's jfKind
// (lib/toolPlans/shared: "tools-<plan>", "tool-<id>", "seat") and keep the price they were bought at.
//
// ONLY THE NEW PLANS. Every function here refuses a shop whose plan isn't a "tools-" slug: a Classic shop's bill is
// never touched (code "not-tools").
//
// FREE TRIES (owner, 2026-11-21: "only charge what they came for … during the paying [period] give them more days
// to test it, like 7 days, per each tool"; before: 2026-11-10 "if they didn't cancel any add-ons, it should charge"):
//   · inside the sign-up's free days every tool but the main one is a free try that ends WITH them and is NEVER
//     billed: no line on Stripe, no sweep, no reminder — it simply closes (sign-up extras, welcome-page and
//     Subscription-page tries, and "Add" in the free days alike). Only the size, the main tool and the people are
//     lines, and the trial's end bills those;
//   · once the shop is paying, a try runs 7 days with nothing on the bill; then the sweep (billEndedTries, hourly from
//     /api/cron/trials) puts the line on, charging the rest of the period at once — all or nothing on the card
//     (pending_if_incomplete: a declined card adds nothing, the tool closes). One such try per tool per company; a
//     try of the free days doesn't use it up.
//   · shops that signed up under the old rule (their tries rode the trial as lines): releaseTrialTools, hourly, takes
//     those lines off a trialing subscription (nothing charged), and off an unpaid first bill after the trial with a
//     credit note (owner's choice, 2026-11-21: "take them off"). A first bill already paid is left as it is.
//   · TEXT MESSAGING NEEDS THE COMPANY'S NUMBER FIRST (owner, 2026-11-22: "the trial will start after the Twilio will
//     get approved … and we should give him a note"): texts leave only from the company's own number once the carriers
//     approve it (lib/sms/registration, days). So a paying shop's try of it WAITS — open, nothing billed, no end date —
//     and its 7 free days start at the approval (startWaitingTries, called by the registration; settleWaitingTries
//     hourly is the net under it). As the MAIN tool it has no line at sign-up: it is that same try, billed when it
//     ends, and the record's `main` stays empty meanwhile (lib/toolPlans/cards firstToolsRecord, switchMainTool).
// REMOVING: after the free days the line goes with no refund and the tool stays open until the paid period ends
// (`closing`). PEOPLE: more → the rest of the period charged at once; fewer → no refund.

import type Stripe from "stripe";
import { db } from "@/lib/db";
import { getStripeClient, isStripeEnabled } from "@/lib/sdk/stripe";
import type { StripeMode } from "@/lib/stripeMode";
import { ensureRecurringPrice } from "@/lib/stripePriceCache";
import { countPeoplePool } from "@/lib/limitsEngine";
import { lineIsProration } from "@/lib/stripeCompat";
import { readToolCatalog } from "./prices";
import {
  canTryPaying,
  chosenTradeFor,
  emptyToolsRecord,
  isNumberFirst,
  isToolsSlug,
  isTrialTry,
  kindName,
  payingTry,
  startWaitingTry,
  waitsOver,
  parseToolsRecord,
  planIdOfKind,
  SEAT_KIND,
  shopFromRecord,
  sizeRank,
  toolById,
  tryDayWords,
  tryReminderAt,
  tryReminderWords,
  toolIdOfKind,
  toolKind,
  toolPlanBySlug,
  toolsOpen,
  tryEndsAt,
  tryWords,
  triesToBill,
  YEAR_MONTHS,
  type Catalog,
  type ToolId,
  type ToolPlanId,
  type ToolsRecord,
  type ToolTry,
} from "./shared";

export type Deps = { stripe: Stripe; mode: StripeMode };
type Interval = "MONTH" | "YEAR";

const LIVE = new Set(["active", "trialing"]);
export const TOOLS_RECORD_PREFIX = "orgTools:";
const keyOf = (organizationId: string) => `${TOOLS_RECORD_PREFIX}${organizationId}`;

// ── the record ───────────────────────────────────────────────────────────────

export async function readToolsRecord(organizationId: string): Promise<ToolsRecord | null> {
  const row = await db.syncState.findUnique({ where: { key: keyOf(organizationId) }, select: { cursor: true } });
  return parseToolsRecord(row?.cursor);
}

export async function writeToolsRecord(organizationId: string, record: ToolsRecord): Promise<void> {
  const cursor = JSON.stringify(record);
  await db.syncState.upsert({ where: { key: keyOf(organizationId) }, create: { key: keyOf(organizationId), cursor }, update: { cursor } });
}

// ── prices and lines ─────────────────────────────────────────────────────────

function kindCents(cat: Catalog, kind: string, interval: Interval, plan?: ToolPlanId): number {
  const monthly = (() => {
    const planId = planIdOfKind(kind);
    if (planId) return cat.plans.find((p) => p.id === planId)!.cents;
    const tool = toolIdOfKind(kind);
    if (tool) return cat.tools.find((t) => t.id === tool)!.cents;
    if (kind === SEAT_KIND && plan) return cat.plans.find((p) => p.id === plan)!.seatCents ?? 0;
    throw new Error(`No price for ${kind}`);
  })();
  return interval === "YEAR" ? monthly * YEAR_MONTHS : monthly;
}

async function priceFor(deps: Deps, cat: Catalog, kind: string, interval: Interval, plan?: ToolPlanId): Promise<string> {
  return ensureRecurringPrice({ stripe: deps.stripe, mode: deps.mode, kind, name: kindName(kind), interval, cents: kindCents(cat, kind, interval, plan) });
}

const kindOf = (item: Stripe.SubscriptionItem) => item.price?.metadata?.jfKind ?? "";

function termOf(sub: Stripe.Subscription): Interval {
  const plan = sub.items.data.find((i) => planIdOfKind(kindOf(i))) ?? sub.items.data[0];
  return plan?.price?.recurring?.interval === "year" ? "YEAR" : "MONTH";
}

/** Every line on the subscription (Stripe pages a long list). */
async function allItems(stripe: Stripe, sub: Stripe.Subscription): Promise<Stripe.SubscriptionItem[]> {
  if (!sub.items?.has_more) return sub.items?.data ?? [];
  const out: Stripe.SubscriptionItem[] = [];
  for await (const item of stripe.subscriptionItems.list({ subscription: sub.id, limit: 100 })) out.push(item);
  return out;
}

/**
 * THE SIGN-UP'S LINES (used by the checkout in part 4): the plan, the main tool unless the plan includes it, and the
 * extra people — exactly what will be billed. The other tools ticked are free tries, never lines here (owner,
 * 2026-11-21: "only charge what they came for"); they still decide which two trade tools Advanced includes.
 */
export async function toolsCheckoutItems(opts: {
  deps: Deps;
  plan: ToolPlanId;
  main: ToolId | null;
  /** The other tools ticked in the builder: free tries (lib/toolPlans/cards firstToolsRecord), no line. */
  extras?: readonly ToolId[];
  interval: Interval;
  people?: number;
  catalog?: Catalog;
}): Promise<Array<{ price: string; quantity: number }>> {
  const cat = opts.catalog ?? (await readToolCatalog());
  const plan = cat.plans.find((p) => p.id === opts.plan)!;
  const items: Array<{ price: string; quantity: number }> = [{ price: await priceFor(opts.deps, cat, plan.slug, opts.interval), quantity: 1 }];
  // The same pick the builder priced (lib/toolPlans/cards toolsBuild): Advanced holds the dearest two trade tools ticked,
  // so the main tool has a line only when the size doesn't hold it.
  const picks = [...new Set([...(opts.main ? [opts.main] : []), ...(opts.extras ?? [])])];
  const included = toolsOpen({ plan: opts.plan, main: null, kept: [], chosenTrade: chosenTradeFor(opts.plan, null, picks, cat) });
  // A main tool that needs the company's number first (Text messaging, owner 2026-11-22) has no line here: it is billed
  // 7 days after the number's approval, by the sweep (lib/toolPlans/cards toolsBuild `later`, firstToolsRecord).
  if (opts.main && !included.has(opts.main) && !isNumberFirst(opts.main)) items.push({ price: await priceFor(opts.deps, cat, toolKind(opts.main), opts.interval), quantity: 1 });
  const extra = plan.seatCents === null ? 0 : Math.max(0, (opts.people ?? 1) - plan.seats);
  if (extra > 0) items.push({ price: await priceFor(opts.deps, cat, SEAT_KIND, opts.interval, opts.plan), quantity: extra });
  return items;
}

// ── the shop's subscription ──────────────────────────────────────────────────

export type ToolsFailure = "not-tools" | "no-subscription" | "unreachable" | "not-live" | "past-due" | "declined" | "failed" | "already" | "tried" | "included" | "main" | "not-held" | "basic" | "not-trial" | "people";
type Fail = { ok: false; code: ToolsFailure; error: string };

type Ready =
  | { ok: true; deps: Deps; sub: Stripe.Subscription; record: ToolsRecord; row: { plan: string; status: string; trialEndsAt: Date | null; externalSubId: string | null } }
  | { ok: false; code: ToolsFailure; error: string };

async function ready(organizationId: string, deps?: Deps, opts: { allowCardless?: boolean } = {}): Promise<Ready | { ok: true; cardless: true; record: ToolsRecord; row: { plan: string; status: string; trialEndsAt: Date | null; externalSubId: string | null } }> {
  const row = await db.subscription.findUnique({ where: { organizationId }, select: { plan: true, status: true, trialEndsAt: true, externalSubId: true, provider: true } });
  const planDef = toolPlanBySlug(row?.plan);
  if (!row || !isToolsSlug(row.plan) || !planDef) return { ok: false, code: "not-tools", error: "This works on the new plans only." };
  const record = (await readToolsRecord(organizationId)) ?? emptyToolsRecord(planDef.id);
  record.plan = planDef.id;
  if (!row.externalSubId) {
    if (opts.allowCardless && row.status === "TRIALING") return { ok: true, cardless: true, record, row };
    return { ok: false, code: "no-subscription", error: "Your plan isn't billed to a card yet. Add a card on Subscription first." };
  }
  if (row.provider !== "STRIPE" || !isStripeEnabled()) return { ok: false, code: "no-subscription", error: "Your plan isn't billed to a card on file, so this can't be changed from here. Write to us from Help." };
  const d = deps ?? (await getStripeClient());
  let sub: Stripe.Subscription;
  try {
    sub = await d.stripe.subscriptions.retrieve(row.externalSubId);
  } catch {
    return { ok: false, code: "unreachable", error: "Couldn't reach your subscription. Try again in a minute." };
  }
  if (!LIVE.has(sub.status)) {
    return sub.status === "past_due" || sub.status === "unpaid"
      ? { ok: false, code: "past-due", error: "Your last payment didn't go through. Update the card on Subscription first." }
      : { ok: false, code: "not-live", error: "Your subscription isn't active, so nothing can be changed on it." };
  }
  record.subId = sub.id;
  return { ok: true, deps: d, sub, record, row };
}

/** Add one line. In a trial: no proration (billed with the plan). After it: the rest of the period now, all or nothing.
 *  `charge: false` puts it on with no proration after the trial too (a tool already paid for this period, put back).
 *  A charging call carries no metadata: Stripe takes only a short list of fields with pending_if_incomplete. */
async function addLine(deps: Deps, sub: Stripe.Subscription, organizationId: string, price: string, quantity = 1, opts: { charge?: boolean } = {}): Promise<{ ok: true; sub: Stripe.Subscription } | Fail> {
  const charge = sub.status !== "trialing" && opts.charge !== false;
  let next: Stripe.Subscription;
  try {
    next = await deps.stripe.subscriptions.update(sub.id, {
      items: [{ price, quantity }],
      proration_behavior: charge ? "always_invoice" : "none",
      ...(charge ? { payment_behavior: "pending_if_incomplete" as const } : { metadata: { ...(sub.metadata ?? {}), organizationId } }),
      expand: ["latest_invoice"],
    });
  } catch (err) {
    console.warn("[toolPlans] adding a line failed:", err);
    return { ok: false, code: "failed", error: "Couldn't change your plan. Try again." };
  }
  if (next.pending_update) {
    const inv = next.latest_invoice;
    const invId = typeof inv === "string" ? inv : inv?.id;
    if (invId) await deps.stripe.invoices.voidInvoice(invId).catch((err) => console.warn("[toolPlans] void failed:", err));
    return { ok: false, code: "declined", error: "The card on file was declined. Nothing was added and nothing was charged." };
  }
  return { ok: true, sub: next };
}

function lineOf(sub: Stripe.Subscription, kind: string): Stripe.SubscriptionItem | undefined {
  return sub.items.data.find((i) => kindOf(i) === kind);
}

// ── free tries ───────────────────────────────────────────────────────────────

export type TryResult =
  | { ok: true; endsAt: string; words: string; onLine: boolean; /** A try of the free days: never billed. */ trial: boolean; /** Waiting for the texting number: the free days haven't started. */ waiting?: boolean }
  | { ok: false; code: ToolsFailure; error: string };

/** In the sign-up's free days (the subscription row's trial still running). */
const inFreeDays = (row: { status: string; trialEndsAt: Date | null }, now: Date) => row.status === "TRIALING" && !!row.trialEndsAt && row.trialEndsAt.getTime() > now.getTime();

/** When the carriers approved the company's texting number (lib/sms/registration), or null while they haven't. Read
 *  only for a tool that needs the number first; a hiccup reads as "not approved" — the try then waits, and the hourly
 *  sweep starts it. Imported on demand: that module asks this one when an approval arrives. */
export type NumberApproval = (organizationId: string) => Promise<Date | null>;
const numberApprovedAt: NumberApproval = async (organizationId) => {
  try {
    const { readRegistration } = await import("@/lib/sms/registration");
    const state = await readRegistration(organizationId);
    if (state.stage !== "approved") return null;
    const at = Date.parse(state.approvedAt ?? state.checkedAt ?? "");
    return new Date(Number.isFinite(at) ? at : 0);
  } catch {
    return null;
  }
};

/** START A FREE TRY (owner, 2026-11-21). In the free days: any tool, any time — it ends with them and is never billed,
 *  nothing goes on Stripe. Once paying: one free try of 7 days per tool per company (a try of the free days doesn't
 *  count), then the sweep bills it unless removed. Its end: lib/toolPlans/shared tryEndsAt. A paying shop's try of
 *  Text messaging WAITS while its number isn't approved (owner, 2026-11-22): the 7 days start at the approval. */
export async function startToolTry(organizationId: string, tool: ToolId, now = new Date(), deps?: Deps, approval: NumberApproval = numberApprovedAt): Promise<TryResult> {
  const r = await ready(organizationId, deps, { allowCardless: true });
  if (!r.ok) return r;
  const record = r.record;
  if (toolsOpen({ plan: record.plan, main: null, kept: [], chosenTrade: record.chosenTrade }).has(tool)) return { ok: false, code: "included", error: "Your plan already includes it." };
  if (toolsOpen(shopFromRecord(record, now)).has(tool)) return { ok: false, code: "already", error: "It's already on your plan." };
  const trial = inFreeDays(r.row, now);
  if (!trial && !canTryPaying(record.tries[tool])) return { ok: false, code: "tried", error: "You've already had its 7 free days. Add it from Subscription." };
  const cat = await readToolCatalog();
  // A try of the free days replaces an old one of the free days (it ended, or it was removed); nothing is on Stripe.
  const tr: ToolTry = trial
    ? { startedAt: now.toISOString(), endsAt: tryEndsAt(now, r.row.trialEndsAt).toISOString(), onLine: false, trial: true }
    : payingTry(tool, now, isNumberFirst(tool) ? await approval(organizationId) : null);
  record.tries[tool] = tr;
  await writeToolsRecord(organizationId, record);
  return { ok: true, endsAt: tr.endsAt, words: tryWords(tool, new Date(tr.endsAt), undefined, cat, { trial, waiting: !!tr.waiting }), onLine: false, trial, ...(tr.waiting ? { waiting: true } : {}) };
}

/** REMOVE A TOOL. A try: it won't be billed and stays open until its end. On the bill: the line goes now, no refund,
 *  and the tool stays open until the paid period ends. THE MAIN TOOL (owner, 2026-11-12: "during the trial they can
 *  remove and leave what they needed"): in the sign-up's free days it comes off like a try — its line goes, nothing was
 *  paid, it stays open until the free days end, never billed; the shop is left with no main tool (the other tools it
 *  tried stay as they are). After the free days the main tool is a tool on the bill like any other. */
export async function removeTool(organizationId: string, tool: ToolId, now = new Date(), deps?: Deps): Promise<{ ok: true; openUntil: string | null; wasTry: boolean } | Fail> {
  const r = await ready(organizationId, deps, { allowCardless: true });
  if (!r.ok) return r;
  const record = r.record;
  const freeDays = inFreeDays(r.row, now);
  const isMain = record.main === tool;
  if (isMain && sizeHolds(record).has(tool)) return { ok: false, code: "included", error: "Your plan includes it, so there's nothing to remove." };
  if (isMain && freeDays) {
    // In the free days the main tool is free like any try of them, ending with them: removed below as one.
    record.tries[tool] = { startedAt: record.tries[tool]?.startedAt ?? now.toISOString(), endsAt: r.row.trialEndsAt!.toISOString(), onLine: false, trial: true };
  }
  const tr = record.tries[tool];
  const trying = !!tr && !tr.billedAt && !tr.failedAt && !tr.removedAt && Date.parse(tr.endsAt) > now.getTime();
  const line = record.lines[tool];
  if (!trying && !line) return { ok: false, code: "not-held", error: "It isn't on your plan." };
  let openUntil: string | null = null;
  if (line && "sub" in r) {
    try {
      await r.deps.stripe.subscriptions.update(r.sub.id, { items: [{ id: line.itemId, deleted: true }], proration_behavior: "none" });
    } catch (err) {
      console.warn("[toolPlans] removing a line failed:", err);
      return { ok: false, code: "failed", error: "Couldn't remove it. Try again." };
    }
    delete record.lines[tool];
    if (!trying) {
      // Paid for this period: open until it ends, never refunded.
      const periodEnd = r.sub.items.data.find((i) => i.id === line.itemId)?.current_period_end ?? (r.sub as unknown as { current_period_end?: number }).current_period_end;
      openUntil = periodEnd ? new Date(periodEnd * 1000).toISOString() : now.toISOString();
      record.closing[tool] = openUntil;
    }
  }
  if (trying && tr) {
    if (tr.waiting) {
      // Still waiting for its number: it never worked, so it simply goes — closed now, and free to be tried again.
      delete record.tries[tool];
    } else {
      tr.removedAt = now.toISOString();
      openUntil = tr.endsAt;
    }
  }
  // The main tool removed: the shop has none now (it is open through its try or its paid month, as any removed tool).
  if (isMain) record.main = null;
  await writeToolsRecord(organizationId, record);
  return { ok: true, openUntil, wasTry: trying };
}

// ── people ───────────────────────────────────────────────────────────────────

/** HOW MANY PEOPLE: the extra-people line follows (quantity = people past the plan's). Basic has no extra people. */
export async function setPeople(organizationId: string, people: number, deps?: Deps): Promise<{ ok: true; extra: number } | { ok: false; code: ToolsFailure; error: string }> {
  const r = await ready(organizationId, deps, { allowCardless: true });
  if (!r.ok) return r;
  const cat = await readToolCatalog();
  const plan = cat.plans.find((p) => p.id === r.record.plan)!;
  // Basic is said first, whatever the card: the answer is the same with one or without.
  if (plan.seatCents === null) return { ok: false, code: "basic", error: "Basic is just you. Move to Professional to add people." };
  if (!("sub" in r)) return { ok: false, code: "no-subscription", error: "Adding people needs a card on file. Add a card on Subscription first." };
  const extra = Math.max(0, Math.floor(people) - plan.seats);
  const line = lineOf(r.sub, SEAT_KIND);
  const have = line?.quantity ?? 0;
  if (extra === have) return { ok: true, extra };
  const trialing = r.sub.status === "trialing";
  if (!line) {
    const price = await priceFor(r.deps, cat, SEAT_KIND, termOf(r.sub), r.record.plan);
    const added = await addLine(r.deps, r.sub, organizationId, price, extra);
    if (!added.ok) return added;
    const l = lineOf(added.sub, SEAT_KIND);
    r.record.seat = l ? { itemId: l.id, quantity: extra, cents: l.price?.unit_amount ?? 0 } : null;
  } else {
    const more = extra > have;
    try {
      const next = await r.deps.stripe.subscriptions.update(r.sub.id, {
        items: [extra === 0 ? { id: line.id, deleted: true } : { id: line.id, quantity: extra }],
        proration_behavior: more && !trialing ? "always_invoice" : "none",
        ...(more && !trialing ? { payment_behavior: "pending_if_incomplete" as const } : {}),
        expand: ["latest_invoice"],
      });
      if (next.pending_update) {
        const inv = next.latest_invoice;
        const invId = typeof inv === "string" ? inv : inv?.id;
        if (invId) await r.deps.stripe.invoices.voidInvoice(invId).catch(() => undefined);
        return { ok: false, code: "declined", error: "The card on file was declined. Nobody was added and nothing was charged." };
      }
    } catch (err) {
      console.warn("[toolPlans] changing people failed:", err);
      return { ok: false, code: "failed", error: "Couldn't change the number of people. Try again." };
    }
    r.record.seat = extra === 0 ? null : { itemId: line.id, quantity: extra, cents: line.price?.unit_amount ?? 0 };
  }
  await writeToolsRecord(organizationId, r.record);
  return { ok: true, extra };
}

// ── buying a tool, switching the main tool, changing the size (part 3b) ───────

const running = (tr: ToolTry | undefined, now: Date): tr is ToolTry => !!tr && !tr.billedAt && !tr.failedAt && Date.parse(tr.endsAt) > now.getTime();
const sizeHolds = (record: ToolsRecord, plan: ToolPlanId = record.plan, chosenTrade: readonly ToolId[] = record.chosenTrade) =>
  toolsOpen({ plan, main: null, kept: [], chosenTrade });
/** The paid period's end on a line (or the subscription), as an ISO date; null when Stripe gave none. */
function periodEndOf(sub: Stripe.Subscription, item?: Stripe.SubscriptionItem): string | null {
  const end = item?.current_period_end ?? (sub as unknown as { current_period_end?: number }).current_period_end;
  return end ? new Date(end * 1000).toISOString() : null;
}

export type AddResult =
  | { ok: true; chargedNow: boolean; backOnTry: boolean; /** In the free days: a free try of them, never billed. */ trial?: { endsAt: string }; /** Text messaging with no approved number: open, waiting — its free days start at the approval. */ waiting?: boolean }
  | Fail;

/**
 * ADD A TOOL NOW (owner, 2026-11-10) — without a try, or after its try was used. In the sign-up's free days nothing
 * is added to the bill (owner, 2026-11-21: "only charge what they came for"): the tool opens as a free try of the free
 * days, never billed. After them the rest of the month is charged at once, all or nothing on the card. A tool removed
 * from the bill but still open to the month's end goes back on with no second charge for the month. A try removed but
 * still running is simply taken back (it bills at its end, as if never removed). Buying needs a card: a card-less
 * shop is refused in words.
 */
export async function addTool(organizationId: string, tool: ToolId, now = new Date(), deps?: Deps, approval: NumberApproval = numberApprovedAt): Promise<AddResult> {
  const r = await ready(organizationId, deps, { allowCardless: true });
  if (!r.ok) return r;
  const record = r.record;
  if (record.main === tool) return { ok: false, code: "main", error: "That's your main tool. It's on your plan already." };
  if (sizeHolds(record).has(tool)) return { ok: false, code: "included", error: "Your plan already includes it." };
  if (record.lines[tool] && !running(record.tries[tool], now)) return { ok: false, code: "already", error: "It's on your bill already." };
  const tr = record.tries[tool];
  if (inFreeDays(r.row, now)) {
    // The free days: a try of them (open now, closes with them, never billed) — taken back if it was removed.
    if (running(tr, now) && isTrialTry(tr)) {
      delete tr.removedAt;
    } else {
      const started = await startToolTry(organizationId, tool, now, deps, approval);
      if (!started.ok) return started;
      return { ok: true, chargedNow: false, backOnTry: false, trial: { endsAt: started.endsAt } };
    }
    await writeToolsRecord(organizationId, record);
    return { ok: true, chargedNow: false, backOnTry: true, trial: { endsAt: tr!.endsAt } };
  }
  // A paying shop's try (a try of the free days still open is never billed: adding the tool buys it, below).
  if (running(tr, now) && !isTrialTry(tr)) {
    if (tr.waiting) return { ok: false, code: "already", error: "It's open and waiting for your texting number. Its 7 free days start the day the number is approved." };
    if (!tr.removedAt) return { ok: false, code: "already", error: "It's on a free try. It goes on your bill by itself when the try ends." };
    // Taken back: it bills at its end, as if never removed.
    delete tr.removedAt;
    await writeToolsRecord(organizationId, record);
    return { ok: true, chargedNow: false, backOnTry: true };
  }
  if (!("sub" in r)) return { ok: false, code: "no-subscription", error: "Adding a tool needs a card on file. Add a card on Subscription first." };
  // Text messaging is never bought before it can send (owner, 2026-11-22): with no approved number it opens as a
  // waiting try — its 7 free days start at the approval, and only then does it go on the bill.
  if (isNumberFirst(tool) && !record.lines[tool] && !(await approval(organizationId))) {
    record.tries[tool] = payingTry(tool, now, null);
    await writeToolsRecord(organizationId, record);
    return { ok: true, chargedNow: false, backOnTry: false, waiting: true };
  }
  const until = record.closing[tool];
  const paidThisMonth = !!until && Date.parse(until) > now.getTime();
  const cat = await readToolCatalog();
  let price: string;
  try {
    price = await priceFor(r.deps, cat, toolKind(tool), termOf(r.sub));
  } catch (err) {
    console.warn("[toolPlans] the price could not be made:", err);
    return { ok: false, code: "failed", error: "Couldn't add it. Try again." };
  }
  const added = await addLine(r.deps, r.sub, organizationId, price, 1, { charge: !paidThisMonth });
  if (!added.ok) return added;
  const line = lineOf(added.sub, toolKind(tool));
  if (line) record.lines[tool] = { itemId: line.id, cents: line.price?.unit_amount ?? 0, since: now.toISOString() };
  delete record.closing[tool];
  await writeToolsRecord(organizationId, record);
  return { ok: true, chargedNow: r.sub.status !== "trialing" && !paidThisMonth, backOnTry: false };
}

/**
 * SWITCH THE MAIN TOOL — only in the sign-up's free days (owner, 2026-11-10: "the 7 days keep counting; switch as
 * often as they like"). The old main tool's line goes and the new one's goes on, with no proration (nothing has been
 * paid yet); a line the size includes is never put on, and one it now includes comes off. Advanced's two included
 * trade tools follow the main tool. A card-less trial: the record alone. After the free days: refused in words.
 *
 * TEXT MESSAGING AS THE MAIN TOOL (owner, 2026-11-22): it is billed only after 7 free days counted from its number's
 * approval. When those days fit inside the plan's own free days it is an ordinary main tool (its line rides the
 * trial). Otherwise no line goes on: it is kept as a try the sweep bills at its end — waiting while the number isn't
 * approved — and the shop has no main tool on the bill (`later` says so).
 */
export async function switchMainTool(
  organizationId: string,
  tool: ToolId,
  now = new Date(),
  deps?: Deps,
  approval: NumberApproval = numberApprovedAt,
): Promise<{ ok: true; main: ToolId; /** Billed later, as a try: waiting for the number, or until that day. */ later?: { waiting: boolean; endsAt: string } } | Fail> {
  const r = await ready(organizationId, deps, { allowCardless: true });
  if (!r.ok) return r;
  const freeDays = r.row.status === "TRIALING" && !!r.row.trialEndsAt && r.row.trialEndsAt.getTime() > now.getTime();
  if (!freeDays) return { ok: false, code: "not-trial", error: "After your free days, add the new tool and remove the old one." };
  const record = r.record;
  const old = record.main;
  if (old === tool) return { ok: false, code: "already", error: "That's your main tool already." };
  if (sizeHolds(record, record.plan, []).has(tool)) return { ok: false, code: "included", error: "Your plan already includes it, so it can't be the main tool." };
  const cat = await readToolCatalog();
  const size = cat.plans.find((p) => p.id === record.plan)!;
  let chosen = record.chosenTrade;
  if (typeof size.includedTrade === "number" && size.includedTrade > 0) {
    const others = chosen.filter((id) => id !== old && id !== tool);
    chosen = [...(toolById(tool).kind === "trade" ? [tool] : []), ...others].slice(0, size.includedTrade);
  }
  const holds = sizeHolds(record, record.plan, chosen);
  // Billed later (see above): the try it is kept as, or null for an ordinary main tool.
  let later: ToolTry | null = null;
  if (isNumberFirst(tool) && !holds.has(tool) && !record.lines[tool]) {
    const approvedAt = await approval(organizationId);
    const dated = approvedAt ? startWaitingTry({ startedAt: approvedAt.toISOString(), endsAt: now.toISOString(), onLine: false }, approvedAt, now) : null;
    if (!dated) later = payingTry(tool, now, null);
    else if (Date.parse(dated.endsAt) > r.row.trialEndsAt!.getTime()) later = { ...dated, startedAt: now.toISOString() };
  }
  const drop = (Object.keys(record.lines) as ToolId[]).filter((id) => id === old || holds.has(id));
  const needLine = !later && !holds.has(tool) && !record.lines[tool];
  if ("sub" in r && (drop.length || needLine)) {
    let price: string | null = null;
    try {
      if (needLine) price = await priceFor(r.deps, cat, toolKind(tool), termOf(r.sub));
    } catch {
      return { ok: false, code: "failed", error: "Couldn't switch your main tool. Try again." };
    }
    let next: Stripe.Subscription;
    try {
      next = await r.deps.stripe.subscriptions.update(r.sub.id, {
        items: [...drop.map((id) => ({ id: record.lines[id]!.itemId, deleted: true })), ...(price ? [{ price, quantity: 1 }] : [])],
        proration_behavior: "none",
        metadata: { ...(r.sub.metadata ?? {}), organizationId },
      });
    } catch (err) {
      console.warn("[toolPlans] switching the main tool failed:", err);
      return { ok: false, code: "failed", error: "Couldn't switch your main tool. Try again." };
    }
    for (const id of drop) delete record.lines[id];
    const line = price ? lineOf(next, toolKind(tool)) : undefined;
    if (line) record.lines[tool] = { itemId: line.id, cents: line.price?.unit_amount ?? 0, since: now.toISOString() };
  }
  // The new main tool and the tools the size now includes are never billed as tries.
  for (const id of [...(later ? [] : [tool]), ...holds]) {
    const tr = record.tries[id];
    if (running(tr, now) && !tr.removedAt) tr.removedAt = now.toISOString();
  }
  // The old main tool stays open as a try of the free days — until they end, never billed (owner, 2026-11-21).
  if (old && old !== tool && !holds.has(old) && r.row.trialEndsAt) {
    record.tries[old] = { startedAt: record.tries[old]?.startedAt ?? now.toISOString(), endsAt: r.row.trialEndsAt.toISOString(), onLine: false, trial: true };
  }
  // Billed later: the tool is that try, and no main tool is on the bill meanwhile.
  if (later) record.tries[tool] = later;
  record.main = later ? null : tool;
  record.chosenTrade = chosen;
  await writeToolsRecord(organizationId, record);
  return { ok: true, main: tool, ...(later ? { later: { waiting: !!later.waiting, endsAt: later.endsAt } } : {}) };
}

export type PlanChangeResult = { ok: true; plan: ToolPlanId; chargedNow: boolean; leftover: boolean } | Fail;

/**
 * MOVE TO ANOTHER SIZE (owner, 2026-11-10). The plan's line takes the new size's price: up, the rest of the month is
 * charged at once, all or nothing (in the free days, nothing); down, no proration and no refund. The tool lines the
 * new size includes come off (no proration); Advanced picks its two trade tools — the main tool if it is one, then the
 * dearest on the bill. The people line follows the people on the team at the new size's price (Basic: the owner alone,
 * so a team must go first). Going down, the tools the old size included close at the end of the paid month (at once in
 * the free days, when nothing was paid) — except the main tool, which goes on the bill. Subscription.plan moves too.
 */
export async function changeToolsPlan(organizationId: string, toPlan: ToolPlanId, deps?: Deps, now = new Date()): Promise<PlanChangeResult> {
  const r = await ready(organizationId, deps, { allowCardless: true });
  if (!r.ok) return r;
  const record = r.record;
  const from = record.plan;
  const cat = await readToolCatalog();
  const target = cat.plans.find((p) => p.id === toPlan);
  if (!target) return { ok: false, code: "failed", error: "That plan doesn't exist." };
  if (from === toPlan) return { ok: false, code: "already", error: `You're on ${target.name} already.` };
  const people = (await countPeoplePool(organizationId)) + 1;
  if (target.seatCents === null && people > 1) {
    const n = people - 1;
    return { ok: false, code: "people", error: `Basic is just you. Remove the other ${n} ${n === 1 ? "person" : "people"} first, then switch.` };
  }
  const up = sizeRank(toPlan) > sizeRank(from);
  const lineIds = Object.keys(record.lines) as ToolId[];
  const chosen = chosenTradeFor(toPlan, record.main, lineIds, cat);
  const holdsAfter = sizeHolds(record, toPlan, chosen);
  const before = record.chosenTrade.length ? record.chosenTrade : chosenTradeFor(from, record.main, lineIds, cat);
  const holdsBefore = sizeHolds(record, from, before);
  const drop = lineIds.filter((id) => holdsAfter.has(id));
  const main = record.main;
  const mainNeedsLine = !!main && !holdsAfter.has(main) && !record.lines[main];
  const lost = [...holdsBefore].filter((id) => id !== main && !holdsAfter.has(id) && !record.lines[id]);
  const extra = target.seatCents === null ? 0 : Math.max(0, people - target.seats);
  const finish = async (chargedNow: boolean, leftover: boolean, closeAt: string | null, planPrice: string | null) => {
    record.plan = toPlan;
    record.chosenTrade = chosen;
    for (const id of lost) {
      if (closeAt && Date.parse(closeAt) > now.getTime()) record.closing[id] = closeAt;
    }
    for (const id of holdsAfter) {
      const tr = record.tries[id];
      if (running(tr, now) && !tr.removedAt) tr.removedAt = now.toISOString();
    }
    await db.subscription.update({ where: { organizationId }, data: { plan: target.slug.toUpperCase(), ...(planPrice ? { stripePriceId: planPrice } : {}) } });
    await writeToolsRecord(organizationId, record);
    return { ok: true as const, plan: toPlan, chargedNow, leftover };
  };
  // A card-less trial: nothing is billed yet, the record and the plan alone.
  if (!("sub" in r)) return finish(false, false, null, null);

  const sub = r.sub;
  const trialing = sub.status === "trialing";
  const interval = termOf(sub);
  const planItem = sub.items.data.find((i) => planIdOfKind(kindOf(i)));
  if (!planItem) return { ok: false, code: "failed", error: "Couldn't find your plan on the bill. Write to us from Help." };
  let planPrice: string;
  let seatPrice: string | null = null;
  let mainPrice: string | null = null;
  try {
    planPrice = await priceFor(r.deps, cat, target.slug, interval);
    if (extra > 0) seatPrice = await priceFor(r.deps, cat, SEAT_KIND, interval, toPlan);
    if (mainNeedsLine) mainPrice = await priceFor(r.deps, cat, toolKind(main!), interval);
  } catch (err) {
    console.warn("[toolPlans] the price could not be made:", err);
    return { ok: false, code: "failed", error: "Couldn't change your plan. Try again." };
  }
  const seatLine = lineOf(sub, SEAT_KIND);
  type Item = Stripe.SubscriptionUpdateParams.Item;
  const swap: Item[] = [{ id: planItem.id, price: planPrice }];
  const seat: Item[] = seatPrice ? [seatLine ? { id: seatLine.id, price: seatPrice, quantity: extra } : { price: seatPrice, quantity: extra }] : [];
  const rest: Item[] = [
    ...(!seatPrice && seatLine ? [{ id: seatLine.id, deleted: true }] : []),
    ...drop.map((id) => ({ id: record.lines[id]!.itemId, deleted: true })),
    ...(mainPrice ? [{ price: mainPrice, quantity: 1 }] : []),
  ];
  const metadata = { ...(sub.metadata ?? {}), organizationId, planSlug: target.slug };
  const charge = up && !trialing;
  let next: Stripe.Subscription;
  let leftover = false;
  try {
    if (charge) {
      // The charge first, all or nothing (only the fields a pending update takes); then what comes off, no proration.
      next = await r.deps.stripe.subscriptions.update(sub.id, { items: [...swap, ...seat], proration_behavior: "always_invoice", payment_behavior: "pending_if_incomplete", expand: ["latest_invoice"] });
      if (next.pending_update) {
        const inv = next.latest_invoice;
        const invId = typeof inv === "string" ? inv : inv?.id;
        if (invId) await r.deps.stripe.invoices.voidInvoice(invId).catch((err) => console.warn("[toolPlans] void failed:", err));
        return { ok: false, code: "declined", error: "The card on file was declined. Your plan didn't change and nothing was charged." };
      }
      try {
        next = await r.deps.stripe.subscriptions.update(sub.id, { ...(rest.length ? { items: rest } : {}), proration_behavior: "none", metadata });
      } catch (err) {
        // On the bigger plan already; a line it includes could not come off. Said to the owner, mirrored as it is.
        console.warn("[toolPlans] taking included lines off failed:", err);
        leftover = rest.length > 0;
      }
    } else {
      next = await r.deps.stripe.subscriptions.update(sub.id, { items: [...swap, ...seat, ...rest], proration_behavior: "none", metadata });
    }
  } catch (err) {
    console.warn("[toolPlans] changing the plan failed:", err);
    return { ok: false, code: "failed", error: "Couldn't change your plan. Try again." };
  }
  if (!leftover) for (const id of drop) delete record.lines[id];
  if (mainPrice && main && !leftover) {
    const line = lineOf(next, toolKind(main));
    if (line) record.lines[main] = { itemId: line.id, cents: line.price?.unit_amount ?? 0, since: now.toISOString() };
  }
  const seatNow = lineOf(next, SEAT_KIND);
  record.seat = extra > 0 && seatNow ? { itemId: seatNow.id, quantity: extra, cents: seatNow.price?.unit_amount ?? 0 } : leftover ? record.seat : null;
  // Going down: the old size's tools were paid to the month's end (in the free days nothing was — they close now).
  return finish(charge, leftover, trialing ? null : periodEndOf(sub, planItem), planPrice);
}

// ── the reminder a day before a try ends (part 3b) ───────────────────────────

export const TRY_REMINDER_KIND = "PLAN_TOOL_TRY";
export const TOOLS_SUBSCRIPTION_HREF = "/dashboard/subscription#tools";

export interface ReminderResult {
  scanned: number;
  sent: number;
  skipped: number;
  failed: number;
}

/**
 * "FREE UNTIL TOMORROW" (owner, 2026-11-10: "a reminder a day before (email + the in-app bell)"). Hourly from
 * /api/cron/trials: for each shop, the tries that end within a day, not removed, not billed and not reminded yet —
 * ONE email to the owner and ONE bell row (the owner's only) naming them all, then each try is stamped remindedAt so
 * it is never sent twice (stamped before the send, as lib/trialEndingMail does). A card-less trial is left to its own
 * letters (nothing is billed without a card), a Classic or lapsed shop to nothing.
 */
export async function sendTryReminders(now = new Date()): Promise<ReminderResult> {
  const out: ReminderResult = { scanned: 0, sent: 0, skipped: 0, failed: 0 };
  const rows = await db.syncState.findMany({ where: { key: { startsWith: TOOLS_RECORD_PREFIX } }, select: { key: true, cursor: true } });
  const dueOf = (record: ToolsRecord) => {
    const holds = sizeHolds(record);
    // A try of the free days is never billed, so there is nothing to warn about (owner, 2026-11-21); one waiting for
    // its number has no end yet (owner, 2026-11-22).
    return (Object.entries(record.tries) as Array<[ToolId, ToolTry]>)
      .filter(([id, tr]) => !isTrialTry(tr) && !tr.waiting && id !== record.main && !holds.has(id) && !tr.removedAt && !tr.billedAt && !tr.failedAt && !tr.remindedAt)
      .filter(([, tr]) => Date.parse(tr.endsAt) > now.getTime() && tryReminderAt(new Date(tr.startedAt), new Date(tr.endsAt)).getTime() <= now.getTime())
      .map(([id]) => id);
  };
  for (const row of rows) {
    const organizationId = row.key.slice(TOOLS_RECORD_PREFIX.length);
    const first = parseToolsRecord(row.cursor);
    if (!first) continue;
    out.scanned++;
    if (!dueOf(first).length) continue;
    try {
      const sub = await db.subscription.findUnique({ where: { organizationId }, select: { plan: true, status: true, externalSubId: true } });
      if (!sub || !isToolsSlug(sub.plan) || !sub.externalSubId || !["TRIALING", "ACTIVE", "PAST_DUE"].includes(sub.status)) {
        out.skipped++;
        continue;
      }
      // Read again just before the stamp, so a Remove made a moment ago isn't written over.
      const record = (await readToolsRecord(organizationId)) ?? first;
      const due = dueOf(record);
      if (!due.length) continue;
      for (const id of due) record.tries[id]!.remindedAt = now.toISOString();
      await writeToolsRecord(organizationId, record);

      const [cat, org] = await Promise.all([
        readToolCatalog(),
        db.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } }),
      ]);
      const tz = org?.timezone || undefined;
      const items = due.map((id) => ({
        label: cat.tools.find((t) => t.id === id)!.label,
        cents: cat.tools.find((t) => t.id === id)!.cents,
        day: tryDayWords(new Date(record.tries[id]!.endsAt), now, tz),
      }));
      const words = tryReminderWords(items);
      await db.activityEvent.create({
        data: { organizationId, actorId: null, kind: TRY_REMINDER_KIND, summary: words.line, meta: JSON.stringify({ href: TOOLS_SUBSCRIPTION_HREF, tools: due }) },
      });
      const [{ ownerContact }, { isQaEmail }, { appBaseUrl }, { renderEmail }, { sendEmail }, { buildToolTryEnding }] = await Promise.all([
        import("@/lib/cardUpdate"),
        import("@/lib/qaEmail"),
        import("@/lib/appUrl"),
        import("@/lib/email/renderEmail"),
        import("@/lib/sdk/resend"),
        import("@/lib/email/build/trial"),
      ]);
      const to = await ownerContact(organizationId);
      if (to && !isQaEmail(to.email)) {
        const base = (await appBaseUrl()).replace(/\/$/, "");
        const { subject, html } = renderEmail(buildToolTryEnding({ name: to.name, subject: words.subject, line: words.line, items, href: `${base}${TOOLS_SUBSCRIPTION_HREF}` }));
        await sendEmail({ mailClass: "transactional", to: to.email, subject, html, kind: "dunning", organizationId });
      }
      out.sent++;
    } catch (err) {
      out.failed++;
      console.warn(`[toolPlans] try reminder ${organizationId}:`, err instanceof Error ? err.message : err);
    }
  }
  return out;
}

// ── a try that waits for the company's number (owner, 2026-11-22) ────────────

export type StartedTry = { tool: ToolId; label: string; cents: number; endsAt: string };

/**
 * THE TEXTING NUMBER WAS APPROVED (called by lib/sms/registration at the approval): the tries that waited for it start
 * their free days — 7 from the approval (lib/toolPlans/shared startWaitingTry). Returns what started, for the notice
 * the owner gets (the tool, its price, its last free day). Never throws: an approval must not fail on this.
 */
export async function startWaitingTries(organizationId: string, approvedAt: Date, now = new Date()): Promise<StartedTry[]> {
  try {
    const record = await readToolsRecord(organizationId);
    if (!record) return [];
    const started: ToolId[] = [];
    for (const [id, tr] of Object.entries(record.tries) as Array<[ToolId, ToolTry]>) {
      if (!tr.waiting || tr.billedAt || tr.failedAt || !isNumberFirst(id)) continue;
      record.tries[id] = startWaitingTry(tr, approvedAt, now);
      started.push(id);
    }
    if (!started.length) return [];
    await writeToolsRecord(organizationId, record);
    const cat = await readToolCatalog();
    return started.map((id) => {
      const d = cat.tools.find((t) => t.id === id) ?? toolById(id);
      return { tool: id, label: d.label, cents: d.cents, endsAt: record.tries[id]!.endsAt };
    });
  } catch (err) {
    console.warn(`[toolPlans] starting the waiting tries of ${organizationId}:`, err instanceof Error ? err.message : err);
    return [];
  }
}

export interface WaitingResult {
  scanned: number;
  /** Waiting tries whose number turned out approved (the approval's own call missed them): their free days started. */
  started: number;
  /** Waited NUMBER_WAIT_DAYS with no approved number: gone — never billed, free to be tried again. */
  closed: number;
  failed: number;
}

/**
 * THE HOURLY LOOK AT WAITING TRIES (/api/cron/trials, before billEndedTries). A try of Text messaging waits for the
 * company's number (owner, 2026-11-22: "the trial will start after the Twilio will get approved"); the approval itself
 * starts it (startWaitingTries, with the owner's notice). This is the net under it: a waiting try whose number is
 * approved by now starts (and the owner is told), and one that waited out its time with no approved number is dropped.
 */
export async function settleWaitingTries(now = new Date(), approval: NumberApproval = numberApprovedAt): Promise<WaitingResult> {
  const out: WaitingResult = { scanned: 0, started: 0, closed: 0, failed: 0 };
  const rows = await db.syncState.findMany({ where: { key: { startsWith: TOOLS_RECORD_PREFIX } }, select: { key: true, cursor: true } });
  for (const row of rows) {
    const first = parseToolsRecord(row.cursor);
    if (!first) continue;
    out.scanned++;
    if (!(Object.values(first.tries) as ToolTry[]).some((tr) => tr.waiting && !tr.billedAt)) continue;
    const organizationId = row.key.slice(TOOLS_RECORD_PREFIX.length);
    try {
      const approvedAt = await approval(organizationId);
      if (approvedAt) {
        const started = await startWaitingTries(organizationId, approvedAt, now);
        if (started.length) {
          out.started += started.length;
          const { notifyNumberApproved } = await import("@/lib/sms/approvalNotice");
          await notifyNumberApproved(organizationId, started).catch((err) => console.warn(`[toolPlans] approval notice ${organizationId}:`, err instanceof Error ? err.message : err));
        }
        continue;
      }
      const record = (await readToolsRecord(organizationId)) ?? first;
      const over = waitsOver(record, now);
      if (!over.length) continue;
      for (const id of over) delete record.tries[id];
      await writeToolsRecord(organizationId, record);
      out.closed += over.length;
    } catch (err) {
      out.failed++;
      console.warn(`[toolPlans] waiting tries ${organizationId}:`, err instanceof Error ? err.message : err);
    }
  }
  return out;
}

// ── the old rule's tries come off the bill (owner, 2026-11-21) ───────────────

export interface ReleaseResult {
  scanned: number;
  /** Trialing shops whose tried tools came off the coming bill. */
  released: number;
  /** Shops whose unpaid first bill had the tried tools taken off it (a credit note). */
  credited: number;
  /** Tool lines taken off, over both. */
  lines: number;
  /** A first bill already paid: left as it is (the owner's choice); the tries are marked so they're not looked at again. */
  settled: number;
  /** A first bill Stripe hasn't finalized yet: looked at again next hour. */
  waiting: number;
  failed: number;
}

/** The tools on the bill only because they were tried in the free days under the old rule (their try rode the trial
 *  as a line): not the main tool, not held by the size. */
function trialLinesOf(record: ToolsRecord): ToolId[] {
  const holds = sizeHolds(record);
  return (Object.keys(record.lines) as ToolId[]).filter((id) => id !== record.main && !holds.has(id) && isTrialTry(record.tries[id]));
}

/**
 * THE OLD RULE'S TRIES COME OFF THE BILL (owner, 2026-11-21: "those people who already add some tools, as additional
 * besides their original subscription … make it for them already in the new rules"). Before that day a try in the
 * free days rode the trial as a Stripe line and the trial's end billed it. Hourly from /api/cron/trials, before
 * billEndedTries, for every new-plan shop holding such a line:
 *   · TRIALING — the lines come off at once with no proration (nothing has been charged); each tool stays open as a try
 *     of the free days until they end, never billed;
 *   · the trial is over and the FIRST BILL IS UNPAID (open: the card failed, or not tried yet) — the owner's choice
 *     ("take them off"): those lines come off that bill with a credit note (no money moves; the next retry charges only
 *     the plan, the main tool and the people), then off the subscription, and those tools close;
 *   · a first bill already PAID is left exactly as it is (owner: "leave it as it is"): tools on the bill like any other,
 *     removed only by the shop. A bill Stripe hasn't finalized yet (a draft) is looked at again next hour.
 * It reads Stripe's own lines each time and is safe to run again; a shop with nothing to release costs no Stripe call.
 */
export async function releaseTrialTools(now = new Date(), deps?: Deps): Promise<ReleaseResult> {
  const out: ReleaseResult = { scanned: 0, released: 0, credited: 0, lines: 0, settled: 0, waiting: 0, failed: 0 };
  const rows = await db.syncState.findMany({ where: { key: { startsWith: TOOLS_RECORD_PREFIX } }, select: { key: true, cursor: true } });
  const candidates: string[] = [];
  for (const row of rows) {
    const record = parseToolsRecord(row.cursor);
    if (!record) continue;
    out.scanned++;
    if (trialLinesOf(record).length) candidates.push(row.key.slice(TOOLS_RECORD_PREFIX.length));
  }
  if (!candidates.length) return out;
  const subs = await db.subscription.findMany({
    where: { organizationId: { in: candidates } },
    select: { organizationId: true, plan: true, provider: true, externalSubId: true },
  });
  let d: Deps | null = deps ?? null;
  for (const row of subs) {
    if (!isToolsSlug(row.plan) || row.provider !== "STRIPE" || !row.externalSubId) continue;
    try {
      if (!d) {
        if (!isStripeEnabled()) return out;
        d = await getStripeClient();
      }
      const res = await releaseOne(d, row.organizationId, row.externalSubId, now);
      if (res.kind === "released") out.released++;
      else if (res.kind === "credited") out.credited++;
      out.lines += res.lines;
      out.settled += res.settled;
      out.waiting += res.waiting;
    } catch (err) {
      out.failed++;
      console.warn(`[toolPlans] releasing tried tools ${row.organizationId}:`, err instanceof Error ? err.message : err);
    }
  }
  return out;
}

const DAY_MS = 86_400_000;

async function releaseOne(d: Deps, organizationId: string, subId: string, now: Date): Promise<{ kind: "released" | "credited" | "none"; lines: number; settled: number; waiting: number }> {
  const none = { kind: "none" as const, lines: 0, settled: 0, waiting: 0 };
  const sub = await d.stripe.subscriptions.retrieve(subId);
  if (!["trialing", "active", "past_due", "unpaid"].includes(sub.status)) return none; // an ended plan: the mirror clears it
  const items = await allItems(d.stripe, sub);
  const record = await readToolsRecord(organizationId);
  if (!record || (record.subId && record.subId !== sub.id)) return none;
  const tools = trialLinesOf(record);
  if (!tools.length) return none;
  const itemOf = new Map<ToolId, Stripe.SubscriptionItem>();
  for (const i of items) {
    const t = toolIdOfKind(kindOf(i));
    if (t && tools.includes(t)) itemOf.set(t, i);
  }
  const live = tools.filter((t) => itemOf.has(t));
  const gone = tools.filter((t) => !itemOf.has(t));
  /** A try of the free days again: no line, never billed; open until `endsAt` (the trial's end), closed after it. */
  const asTrialTry = (ids: readonly ToolId[], endsAt?: string) => {
    for (const id of ids) {
      delete record.lines[id];
      const tr = record.tries[id];
      record.tries[id] = {
        startedAt: tr?.startedAt ?? now.toISOString(),
        endsAt: endsAt ?? tr?.endsAt ?? now.toISOString(),
        onLine: false,
        trial: true,
        ...(tr?.removedAt ? { removedAt: tr.removedAt } : {}),
        ...(tr?.remindedAt ? { remindedAt: tr.remindedAt } : {}),
      };
    }
  };

  if (sub.status === "trialing") {
    // Nothing has been charged: the lines simply go (no proration), the tools stay open to the trial's end.
    if (live.length) {
      await d.stripe.subscriptions.update(sub.id, { items: live.map((t) => ({ id: itemOf.get(t)!.id, deleted: true })), proration_behavior: "none" });
    }
    asTrialTry([...live, ...gone], sub.trial_end ? new Date(sub.trial_end * 1000).toISOString() : undefined);
    await writeToolsRecord(organizationId, record);
    return { kind: live.length ? "released" : "none", lines: live.length, settled: 0, waiting: 0 };
  }

  // The trial is over: the first bill, which started where those tries ended (the free days' end).
  const itemTool = new Map<string, ToolId>(live.map((t) => [itemOf.get(t)!.id, t]));
  const firstBillLine = (l: Stripe.InvoiceLineItem): ToolId | null => {
    const si = l.parent?.subscription_item_details?.subscription_item;
    const tool = si ? itemTool.get(si) : undefined;
    if (!tool || lineIsProration(l)) return null;
    const startMs = (l.period?.start ?? 0) * 1000;
    return Math.abs(startMs - Date.parse(record.tries[tool]!.endsAt)) <= 2 * DAY_MS ? tool : null;
  };
  const linesOf = async (inv: Stripe.Invoice): Promise<Stripe.InvoiceLineItem[]> => {
    if (!inv.lines?.has_more) return inv.lines?.data ?? [];
    const all: Stripe.InvoiceLineItem[] = [];
    for await (const l of d.stripe.invoices.listLineItems(inv.id!, { limit: 100 })) all.push(l);
    return all;
  };
  const credited = new Set<ToolId>();
  const open = await d.stripe.invoices.list({ subscription: sub.id, status: "open", limit: 10 });
  for (const inv of open.data) {
    const mine = (await linesOf(inv)).map((l) => ({ l, tool: firstBillLine(l) })).filter((x): x is { l: Stripe.InvoiceLineItem; tool: ToolId } => !!x.tool);
    if (!mine.length) continue;
    // Never twice: a line a credit note already covers (a run that credited, then failed to take the line off) is done.
    const notes = await d.stripe.creditNotes.list({ invoice: inv.id!, limit: 100 });
    const done = new Set(notes.data.flatMap((n) => (n.lines?.data ?? []).map((x) => x.invoice_line_item ?? "")).filter(Boolean));
    const todo = mine.filter(({ l }) => !done.has(l.id));
    if (todo.length) {
      await d.stripe.creditNotes.create({
        invoice: inv.id!,
        lines: todo.map(({ l }) => ({ type: "invoice_line_item" as const, invoice_line_item: l.id, quantity: l.quantity ?? 1 })),
        reason: "order_change",
        memo: "Tools tried in the free trial are not billed.",
      });
    }
    for (const { tool } of mine) credited.add(tool);
  }
  const waitingTools = new Set<ToolId>();
  const rest = live.filter((t) => !credited.has(t));
  if (rest.length) {
    const drafts = await d.stripe.invoices.list({ subscription: sub.id, status: "draft", limit: 10 });
    for (const inv of drafts.data) for (const l of await linesOf(inv)) {
      const tool = firstBillLine(l);
      if (tool && rest.includes(tool)) waitingTools.add(tool);
    }
  }
  if (credited.size) {
    await d.stripe.subscriptions.update(sub.id, { items: [...credited].map((t) => ({ id: itemOf.get(t)!.id, deleted: true })), proration_behavior: "none" });
  }
  // Taken off the unpaid bill: a try of the free days that has ended (closed, never billed). Paid (or no first bill
  // with them on it): tools on the bill like any other — a plain billed try, never looked at again.
  asTrialTry([...credited, ...gone]);
  const settled = rest.filter((t) => !waitingTools.has(t));
  for (const t of settled) {
    const tr = record.tries[t]!;
    record.tries[t] = { ...tr, onLine: false, billedAt: tr.billedAt ?? tr.endsAt };
    delete record.tries[t]!.trial;
  }
  await writeToolsRecord(organizationId, record);
  return { kind: credited.size ? "credited" : "none", lines: credited.size, settled: settled.length, waiting: waitingTools.size };
}

// ── the hourly sweep ─────────────────────────────────────────────────────────

export interface SweepResult {
  scanned: number;
  billed: number;
  declined: number;
  settled: number;
  closed: number;
  failed: number;
}

/** TRIES THAT ENDED: a paying shop's try not removed → on the bill (the owner's rule); a try of the free days never
 *  (triesToBill). An old-rule try still on the bill after the trial (its first bill paid, or not finalized yet — see
 *  releaseTrialTools, which runs first) is marked billed. Removed-from-bill tools whose paid period ran out are closed. */
export async function billEndedTries(now = new Date(), deps?: Deps): Promise<SweepResult> {
  const out: SweepResult = { scanned: 0, billed: 0, declined: 0, settled: 0, closed: 0, failed: 0 };
  const rows = await db.syncState.findMany({ where: { key: { startsWith: TOOLS_RECORD_PREFIX } }, select: { key: true, cursor: true } });
  for (const row of rows) {
    const organizationId = row.key.slice(TOOLS_RECORD_PREFIX.length);
    const record = parseToolsRecord(row.cursor);
    if (!record) continue;
    out.scanned++;
    let changed = false;
    // Rode the trial: the line is on the subscription already; the trial's end bills it.
    for (const [id, tr] of Object.entries(record.tries) as Array<[ToolId, NonNullable<ToolsRecord["tries"][ToolId]>]>) {
      if (tr.onLine && !tr.removedAt && !tr.billedAt && !tr.failedAt && Date.parse(tr.endsAt) <= now.getTime() && record.lines[id]) {
        tr.billedAt = tr.endsAt;
        out.settled++;
        changed = true;
      }
    }
    for (const [id, until] of Object.entries(record.closing) as Array<[ToolId, string]>) {
      if (Date.parse(until) <= now.getTime()) {
        delete record.closing[id];
        out.closed++;
        changed = true;
      }
    }
    if (changed) await writeToolsRecord(organizationId, record);
    const due = triesToBill(record, now);
    if (!due.length) continue;
    const r = await ready(organizationId, deps);
    if (!r.ok || !("sub" in r)) {
      out.failed++;
      continue;
    }
    const cat = await readToolCatalog();
    let sub = r.sub;
    for (const id of due) {
      const tr = r.record.tries[id]!;
      let price: string;
      try {
        price = await priceFor(r.deps, cat, toolKind(id), termOf(sub));
      } catch {
        out.failed++;
        continue;
      }
      const added = await addLine(r.deps, sub, organizationId, price);
      if (!added.ok) {
        if (added.code === "declined") {
          tr.failedAt = now.toISOString();
          out.declined++;
        } else out.failed++;
        continue;
      }
      sub = added.sub;
      const line = lineOf(sub, toolKind(id));
      if (line) r.record.lines[id] = { itemId: line.id, cents: line.price?.unit_amount ?? 0, since: now.toISOString() };
      tr.billedAt = now.toISOString();
      out.billed++;
    }
    await writeToolsRecord(organizationId, r.record);
  }
  return out;
}

// ── the webhook's side ───────────────────────────────────────────────────────

/** KEEP THE RECORD TO WHAT STRIPE HOLDS: the tool lines and the people line on the shop's subscription. A Classic
 *  subscription (no line of the new plans) is left alone without a database read. */
export async function mirrorToolLines(sub: Stripe.Subscription, ended = false, knownOrganizationId?: string | null, stripe?: Stripe): Promise<void> {
  const items = stripe ? await allItems(stripe, sub) : (sub.items?.data ?? []);
  const planItem = items.find((i) => planIdOfKind(kindOf(i)));
  if (!planItem && !ended) return;
  const organizationId =
    knownOrganizationId ||
    sub.metadata?.organizationId ||
    (await db.subscription.findFirst({ where: { externalSubId: sub.id }, select: { organizationId: true } }))?.organizationId;
  if (!organizationId) return;
  const existing = await readToolsRecord(organizationId);
  const over = ended || sub.status === "canceled" || sub.status === "incomplete_expired";
  if (over) {
    if (existing && existing.subId === sub.id) {
      /* THE PLAN ENDED (a trial that ran out with no card, a cancellation): its lines are gone, and so is every free try
         still waiting to be billed — marked removed, so a plan started again later (lib/cardlessTrial's restart bills
         the size and the main tool it shows) is never charged, a day on, for tools ticked in a trial that lapsed
         (owner, 2026-11-12: the builder makes several tools on a trial the usual case). */
      const stamp = new Date().toISOString();
      let closed = false;
      for (const tr of Object.values(existing.tries)) {
        if (tr && !tr.billedAt && !tr.failedAt && !tr.removedAt) {
          tr.removedAt = stamp;
          closed = true;
        }
      }
      if (closed || Object.keys(existing.lines).length || existing.seat) await writeToolsRecord(organizationId, { ...existing, lines: {}, seat: null });
    }
    return;
  }
  const current = await db.subscription.findUnique({ where: { organizationId }, select: { externalSubId: true } });
  if (current?.externalSubId && current.externalSubId !== sub.id) return;
  const planId = planIdOfKind(kindOf(planItem!))!;
  const record: ToolsRecord = existing ?? emptyToolsRecord(planId);
  record.plan = planId;
  record.subId = sub.id;
  const lines: ToolsRecord["lines"] = {};
  let seat: ToolsRecord["seat"] = null;
  for (const item of items) {
    const tool = toolIdOfKind(kindOf(item));
    if (tool) lines[tool] = { itemId: item.id, cents: item.price?.unit_amount ?? 0, since: record.lines[tool]?.since ?? new Date().toISOString() };
    else if (kindOf(item) === SEAT_KIND) seat = { itemId: item.id, quantity: item.quantity ?? 0, cents: item.price?.unit_amount ?? 0 };
  }
  // A try that rode the trial and was removed in Stripe directly: it is removed here too.
  for (const [id, tr] of Object.entries(record.tries) as Array<[ToolId, NonNullable<ToolsRecord["tries"][ToolId]>]>) {
    if (tr.onLine && !tr.billedAt && !tr.removedAt && record.lines[id] && !lines[id]) tr.removedAt = new Date().toISOString();
  }
  const same = JSON.stringify({ l: record.lines, s: record.seat }) === JSON.stringify({ l: lines, s: seat }) && existing?.subId === sub.id;
  if (same && existing) return;
  record.lines = lines;
  record.seat = seat;
  await writeToolsRecord(organizationId, record);
}
