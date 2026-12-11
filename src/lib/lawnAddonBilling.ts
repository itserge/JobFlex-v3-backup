import "server-only";
// THE YARD AND LAWN WORKS ADD-ON ON STRIPE — a Classic shop's way to the tool (owner, 2026-11-20; lib/lawnAddon for
// the rules). One more line on the subscription the shop already has, the way Deck Studio's add-on is
// (lib/deckAddonBilling):
//   · ADD — the rest of this period is invoiced and charged at once (proration "always_invoice") under
//     "pending_if_incomplete", so a declined card adds NOTHING (the pending update's invoice is voided). The charging
//     call carries no metadata: Stripe takes only a short list of fields with pending_if_incomplete.
//     Never in a trial: a Classic trial holds every tool, and nothing is put on the subscription for after it.
//   · REMOVE — Stripe's own proration ("create_prorations"): the unused rest of the period is a credit on the next
//     bill, and the tool closes now. The same rule as Deck Studio's add-on.
//   · ONLY A CLASSIC SHOP. A shop on the new plans is refused ("not-classic"): it adds the TOOL on its Subscription
//     page (lib/toolPlans/billing), never this line. A plan that ended has nothing to add a line to.
// WHAT OPENS THE TOOL is our record, SyncState `lawnAddon:<orgId>` ({ subId, itemId }), written when the line is
// added and kept to Stripe by the webhook (mirrorLawnAddon). A record names its subscription, so a new one never
// inherits it. A line keeps the price it was bought at.

import type Stripe from "stripe";
import { db } from "@/lib/db";
import { getStripeClient, isStripeEnabled } from "@/lib/sdk/stripe";
import type { StripeMode } from "@/lib/stripeMode";
import { ensureRecurringPrice } from "@/lib/stripePriceCache";
import { readScheduledSwitch } from "@/lib/planChange";
import { onFreePlan } from "@/lib/freePlan";
import { hasFullAccess } from "@/lib/fullAccess";
import { planLine } from "@/lib/deckAddon";
import { isToolsSlug } from "@/lib/toolPlans/shared";
import { readToolCatalog } from "@/lib/toolPlans/prices";
import {
  LAWN_ADDON_CENTS,
  LAWN_ADDON_KIND,
  LAWN_ADDON_NAME,
  isLawnAddonLine,
  lawnAddonOn,
  lawnAddonTermCents,
  lawnComesWithPlan,
  lawnTrialWords,
  parseLawnAddonRecord,
  type LawnAddonInterval,
  type LawnAddonRecord,
  type LawnAddonView,
} from "@/lib/lawnAddon";

const keyOf = (organizationId: string) => `lawnAddon:${organizationId}`;
const LIVE = new Set(["active", "trialing"]);
type Deps = { stripe: Stripe; mode: StripeMode };

export async function readLawnAddonRecord(organizationId: string): Promise<LawnAddonRecord | null> {
  const row = await db.syncState.findUnique({ where: { key: keyOf(organizationId) } });
  return parseLawnAddonRecord(row?.cursor);
}

async function writeRecord(organizationId: string, record: LawnAddonRecord | null): Promise<void> {
  if (!record) {
    await db.syncState.deleteMany({ where: { key: keyOf(organizationId) } });
    return;
  }
  const cursor = JSON.stringify(record);
  await db.syncState.upsert({ where: { key: keyOf(organizationId) }, update: { cursor }, create: { key: keyOf(organizationId), cursor } });
}

/** The add-on is on this organization's subscription (the one the mirror holds now). */
export async function lawnAddonHeld(organizationId: string, externalSubId?: string | null): Promise<boolean> {
  const subId =
    externalSubId !== undefined
      ? externalSubId
      : (await db.subscription.findUnique({ where: { organizationId }, select: { externalSubId: true } }))?.externalSubId ?? null;
  if (!subId) return false;
  return lawnAddonOn(await readLawnAddonRecord(organizationId), subId);
}

/**
 * WHETHER A CLASSIC SHOP HOLDS THE TOOL NOW (lib/lawn/access asks): its add-on is on its live subscription, or it is
 * in its trial (a Classic trial holds every tool, as it holds Deck Studio), or its plan was given by hand — the tool
 * comes with that one, as its Subscription page says (lib/lawnAddon lawnComesWithPlan). A plan that ended holds
 * nothing; a shop on the new plans is not answered here.
 */
export async function classicLawnOpen(organizationId: string): Promise<boolean> {
  const row = await db.subscription.findUnique({ where: { organizationId }, select: { plan: true, status: true, trialEndsAt: true, externalSubId: true, provider: true } });
  if (!row || isToolsSlug(row.plan) || onFreePlan(row)) return false;
  if (row.status === "TRIALING") return true;
  if (lawnComesWithPlan(row)) return true;
  return lawnAddonOn(await readLawnAddonRecord(organizationId), row.externalSubId);
}

/** The month's list price: the tool's own, as Admin → Plans has it. */
export async function lawnAddonMonthCents(): Promise<number> {
  try {
    return (await readToolCatalog()).tools.find((t) => t.id === "lawn")?.cents ?? LAWN_ADDON_CENTS;
  } catch {
    return LAWN_ADDON_CENTS;
  }
}

export async function lawnAddonPrice(stripe: Stripe, mode: StripeMode, interval: LawnAddonInterval): Promise<string> {
  const cents = lawnAddonTermCents(await lawnAddonMonthCents(), interval);
  return ensureRecurringPrice({ stripe, mode, kind: LAWN_ADDON_KIND, name: LAWN_ADDON_NAME, interval, cents });
}

/** The term the plan is billed on — the add-on's line must match it. */
function termOf(sub: Stripe.Subscription): LawnAddonInterval {
  return planLine(sub.items.data)?.price?.recurring?.interval === "year" ? "YEAR" : "MONTH";
}

export type LawnAddonFailure = "not-classic" | "no-subscription" | "unreachable" | "not-live" | "trial" | "past-due" | "booked-switch" | "declined" | "failed";
type Fail = { ok: false; error: string; code: LawnAddonFailure };
type Ready = { ok: true; stripe: Stripe; mode: StripeMode; sub: Stripe.Subscription } | Fail;

const NO_PAID_PLAN = "Yard and Lawn Works goes on a paid plan. Pick a plan on Subscription first, then add it.";
const NEW_PLANS = "On your plan Yard and Lawn Works is a tool: add it under Upgrade your plan on the Subscription page.";

/** The organization's live Classic subscription on Stripe, or why the add-on cannot be put on it. */
async function liveSubscription(organizationId: string, forChange: boolean, deps?: Deps): Promise<Ready> {
  const row = await db.subscription.findUnique({ where: { organizationId } });
  if (row && isToolsSlug(row.plan)) return { ok: false, code: "not-classic", error: NEW_PLANS };
  // The Free plan (an ended trial, a cancelled plan — lib/freePlan) has nothing to add a line to.
  if (!row || onFreePlan(row)) return { ok: false, code: "not-live", error: NO_PAID_PLAN };
  // A card-less trial: no subscription yet, and the trial holds the tool anyway.
  if (!row.externalSubId && row.status === "TRIALING") return { ok: false, code: "trial", error: lawnTrialWords(await lawnAddonMonthCents()) };
  if (!row.externalSubId || row.provider !== "STRIPE" || !isStripeEnabled()) {
    return { ok: false, code: "no-subscription", error: "Your plan isn't billed to a card on file, so the add-on can't go on it from here. Write to us from Help and we'll add it." };
  }
  if (forChange) {
    // A booked YEAR → MONTH switch holds the subscription on a schedule (lib/planChange): lines wait until it is done.
    const booked = await readScheduledSwitch(organizationId).catch(() => null);
    if (booked) {
      return { ok: false, code: "booked-switch", error: `A switch to ${booked.planName} is booked for ${new Date(booked.at).toLocaleDateString("en-US")}. Cancel it on Subscription first, or add Yard and Lawn Works after it.` };
    }
  }
  const { stripe, mode } = deps ?? (await getStripeClient());
  let sub: Stripe.Subscription;
  try {
    sub = await stripe.subscriptions.retrieve(row.externalSubId);
  } catch {
    return { ok: false, code: "unreachable", error: "Couldn't reach your subscription. Try again in a minute." };
  }
  if (!LIVE.has(sub.status)) {
    return sub.status === "past_due" || sub.status === "unpaid"
      ? { ok: false, code: "past-due", error: "Your last payment didn't go through. Update the card on Subscription first, then add Yard and Lawn Works." }
      : { ok: false, code: "not-live", error: "Your subscription isn't active, so nothing can be added to it." };
  }
  return { ok: true, stripe, mode, sub };
}

function recordOf(sub: Stripe.Subscription, line: Stripe.SubscriptionItem, since?: string): LawnAddonRecord {
  const cents = line.price?.unit_amount ?? null;
  return { subId: sub.id, itemId: line.id, interval: termOf(sub), since: since ?? new Date().toISOString(), ...(cents ? { cents } : {}) };
}

/**
 * WHAT THE SUBSCRIPTION PAGE'S ROW AND THE TOOL'S OWN PAGE SHOW A CLASSIC SHOP. No Stripe call but one: the plan's
 * term, read off the subscription when the add-on is to be offered (the line must bill on the plan's term).
 */
export async function lawnAddonView(organizationId: string, deps?: Deps): Promise<LawnAddonView> {
  const row = await db.subscription.findUnique({ where: { organizationId } });
  if (!row || isToolsSlug(row.plan) || onFreePlan(row)) return { kind: "none" };
  const month = await lawnAddonMonthCents();
  const record = await readLawnAddonRecord(organizationId);
  if (lawnAddonOn(record, row.externalSubId)) {
    const interval = record!.interval;
    return { kind: "held", termCents: record!.cents ?? lawnAddonTermCents(month, interval), interval };
  }
  if (row.status === "TRIALING") return { kind: "trial", monthCents: month };
  if (await hasFullAccess(organizationId).catch(() => false)) return { kind: "included" };
  if (lawnComesWithPlan(row)) return { kind: "included" };
  const ready = await liveSubscription(organizationId, true, deps);
  if (!ready.ok) return { kind: "offer", termCents: month, interval: "MONTH", canAdd: false, reason: ready.error };
  const interval = termOf(ready.sub);
  // A line already on the subscription (put on in Stripe, or an add whose record write was lost): it is held.
  const there = ready.sub.items.data.find(isLawnAddonLine);
  if (there) {
    const rec = recordOf(ready.sub, there, record?.since);
    await writeRecord(organizationId, rec);
    return { kind: "held", termCents: rec.cents ?? lawnAddonTermCents(month, interval), interval };
  }
  return { kind: "offer", termCents: lawnAddonTermCents(month, interval), interval, canAdd: true, reason: null };
}

export type LawnAddonChange =
  | {
      ok: true;
      /** Charged at once for the rest of this period (prorated). */
      chargedCents: number;
      /** The line's price per term, and the term. */
      termCents: number;
      interval: LawnAddonInterval;
      /** It was on the subscription already: nothing was charged, the record caught up. */
      already: boolean;
    }
  | Fail;

/** PUT THE ADD-ON ON THE PLAN: prorated and charged now, all or nothing on the card. Never in a trial. */
export async function addLawnAddon(organizationId: string, deps?: Deps): Promise<LawnAddonChange> {
  const ready = await liveSubscription(organizationId, true, deps);
  if (!ready.ok) return ready;
  const { stripe, mode } = ready;
  let sub = ready.sub;
  const interval = termOf(sub);
  const month = await lawnAddonMonthCents();

  const there = sub.items.data.find(isLawnAddonLine);
  if (there) {
    const rec = recordOf(sub, there, (await readLawnAddonRecord(organizationId))?.since);
    await writeRecord(organizationId, rec);
    return { ok: true, chargedCents: 0, termCents: rec.cents ?? lawnAddonTermCents(month, interval), interval, already: true };
  }
  if (sub.status === "trialing") return { ok: false, code: "trial", error: lawnTrialWords(month) };

  let price: string;
  try {
    price = await lawnAddonPrice(stripe, mode, interval);
  } catch (err) {
    console.warn("[lawnAddon] the price could not be made:", err);
    return { ok: false, code: "failed", error: "Couldn't add Yard and Lawn Works. Try again." };
  }
  const startedAt = Math.floor(Date.now() / 1000) - 5;
  try {
    sub = await stripe.subscriptions.update(sub.id, {
      items: [{ price, quantity: 1 }],
      proration_behavior: "always_invoice",
      payment_behavior: "pending_if_incomplete",
      expand: ["latest_invoice"],
    });
  } catch (err) {
    console.warn("[lawnAddon] adding the line failed:", err);
    return { ok: false, code: "failed", error: "Couldn't add Yard and Lawn Works. Try again." };
  }
  if (sub.pending_update) {
    // The card did not pay for the rest of the period: nothing was added. Void the pending update's invoice so no
    // stray charge is retried.
    const inv = sub.latest_invoice;
    const invId = typeof inv === "string" ? inv : inv?.id;
    if (invId) await stripe.invoices.voidInvoice(invId).catch((err) => console.warn("[lawnAddon] void failed:", err));
    return { ok: false, code: "declined", error: "The card on file was declined. Yard and Lawn Works wasn't added and nothing was charged." };
  }
  const line = sub.items.data.find(isLawnAddonLine);
  if (!line) {
    console.warn(`[lawnAddon] ${sub.id}: updated, but no add-on line came back`);
    return { ok: false, code: "failed", error: "Couldn't add Yard and Lawn Works. Try again." };
  }
  let chargedCents = 0;
  const inv = sub.latest_invoice;
  if (inv && typeof inv !== "string" && (inv.created ?? 0) >= startedAt && inv.billing_reason === "subscription_update") {
    chargedCents = inv.amount_paid ?? 0;
  }
  const rec = recordOf(sub, line);
  await writeRecord(organizationId, rec);
  return { ok: true, chargedCents, termCents: rec.cents ?? lawnAddonTermCents(month, interval), interval, already: false };
}

/** TAKE IT OFF: Stripe prorates — the unused rest of the period is a credit on the next bill; the tool closes now. */
export async function removeLawnAddon(organizationId: string, deps?: Deps): Promise<{ ok: true } | Fail> {
  const ready = await liveSubscription(organizationId, false, deps);
  if (!ready.ok) {
    // Nothing billable to take it off: the record goes, so nothing stays open on it.
    const nothing = ready.code === "no-subscription" || ready.code === "not-live" || ready.code === "trial" || ready.code === "not-classic";
    if (nothing) await writeRecord(organizationId, null);
    return nothing ? { ok: true } : ready;
  }
  const { stripe, sub } = ready;
  const lines = sub.items.data.filter(isLawnAddonLine);
  if (lines.length) {
    try {
      await stripe.subscriptions.update(sub.id, {
        items: lines.map((l) => ({ id: l.id, deleted: true as const })),
        proration_behavior: "create_prorations",
      });
    } catch (err) {
      console.warn("[lawnAddon] removing the line failed:", err);
      return { ok: false, code: "failed", error: "Couldn't remove Yard and Lawn Works. Try again." };
    }
  }
  await writeRecord(organizationId, null);
  return { ok: true };
}

/** The add-on line's price on a subscription, when it bills on `interval` — what a replacement checkout carries on
 *  (a plan bought again through Stripe's page keeps the tool, at the price it was bought at). */
export async function heldLawnAddonPrice(stripe: Stripe, subId: string, interval: LawnAddonInterval): Promise<string | null> {
  try {
    const sub = await stripe.subscriptions.retrieve(subId);
    const line = sub.items.data.find(isLawnAddonLine);
    return line && termOf(sub) === interval ? line.price.id : null;
  } catch {
    return null;
  }
}

/** A CHANGE OF TERM (lib/planChange): the old term's line comes off with the plan's — Stripe bills one term per
 *  subscription — and the add-on goes on again at the new term's price, so the shop keeps the tool. Empty when the
 *  subscription holds none. */
export async function lawnAddonCarry(stripe: Stripe, mode: StripeMode, sub: Stripe.Subscription, interval: LawnAddonInterval): Promise<string[]> {
  if (!sub.items.data.some(isLawnAddonLine)) return [];
  return [await lawnAddonPrice(stripe, mode, interval)];
}

/**
 * THE WEBHOOK'S SIDE: keep the record to what Stripe holds. The line on a live subscription writes it (the add that
 * returned before its write, a line an admin put on in Stripe, a line carried over a change of term); a line gone —
 * removed in Stripe — or the subscription ended takes it away. `sub` is Stripe's current copy.
 */
export async function mirrorLawnAddon(sub: Stripe.Subscription, ended = false, knownOrganizationId?: string | null): Promise<void> {
  const organizationId =
    knownOrganizationId ||
    sub.metadata?.organizationId ||
    (await db.subscription.findFirst({ where: { externalSubId: sub.id }, select: { organizationId: true } }))?.organizationId;
  if (!organizationId) return;
  const record = await readLawnAddonRecord(organizationId);
  const line = sub.items?.data?.find(isLawnAddonLine);
  const over = ended || sub.status === "canceled" || sub.status === "incomplete_expired";
  if (over || !line) {
    if (record?.subId === sub.id) await writeRecord(organizationId, null);
    return;
  }
  // Only the subscription the organization is on carries it (a second, stray subscription never does).
  const current = await db.subscription.findUnique({ where: { organizationId }, select: { externalSubId: true } });
  if (current?.externalSubId && current.externalSubId !== sub.id) return;
  if (record?.subId === sub.id && record.itemId === line.id && record.cents === (line.price?.unit_amount ?? undefined)) return;
  await writeRecord(organizationId, recordOf(sub, line, record?.subId === sub.id ? record.since : undefined));
}
