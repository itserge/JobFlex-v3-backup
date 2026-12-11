// THE YARD AND LAWN WORKS ADD-ON, FOR A CLASSIC SHOP (owner, 2026-11-20: "users that came before new sign up pricing
// just add it to their subscription as a tool to add $55").
// A shop on the new plans holds Yard and Lawn Works as a TOOL (lib/toolPlans/shared, id "lawn"). A Classic shop —
// any plan slug that isn't "tools-…" — holds it as one more LINE on the subscription it already has, the way Deck
// Studio's add-on works (lib/deckAddon): one bill, one card, one cancel; never a plan of its own, never a second
// subscription. A yearly plan carries the yearly line — ten months' price for twelve.
//
// THE PRICE is the tool's own (Admin → Plans, lib/toolPlans/prices; $55 unless changed there): one price for the
// tool, whichever plans the shop is on. A line keeps the price it was bought at — what a shop pays is read off its
// own line (LawnAddonRecord.cents), never from the list.
// Pure and client-safe: the Stripe line's kind, the words, what a stored record says. Billing: lib/lawnAddonBilling.

/** The Stripe price's `jfKind` (lib/stripePriceCache) — how the line is told from the plan's own. */
export const LAWN_ADDON_KIND = "lawn-addon";
export const LAWN_ADDON_NAME = "JobFlex Yard and Lawn Works add-on";
/** The list price when Admin → Plans has set none: $55 a month. */
export const LAWN_ADDON_CENTS = 5500;
/** A yearly plan pays ten months for twelve (lib/customPlan CUSTOM_YEAR_MULTIPLIER, lib/toolPlans YEAR_MONTHS). */
export const LAWN_ADDON_YEAR_MONTHS = 10;

export type LawnAddonInterval = "MONTH" | "YEAR";

/** What the line costs per term, from the month's price. */
export function lawnAddonTermCents(monthCents: number, interval: LawnAddonInterval = "MONTH"): number {
  return interval === "YEAR" ? monthCents * LAWN_ADDON_YEAR_MONTHS : monthCents;
}

/** "$55/mo" · "$550/yr" (long: "/month", "/year") — a term's price in words. */
export function lawnAddonWords(termCents: number, interval: LawnAddonInterval = "MONTH", long = false): string {
  const d = termCents / 100;
  const amount = Number.isInteger(d) ? `$${d.toLocaleString("en-US")}` : `$${d.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `${amount}/${interval === "YEAR" ? (long ? "year" : "yr") : long ? "month" : "mo"}`;
}

/** A Stripe line (or anything with its price's metadata) that is the add-on. */
export function isLawnAddonLine(item: { price?: { metadata?: Record<string, string> | null } | null } | null | undefined): boolean {
  return item?.price?.metadata?.jfKind === LAWN_ADDON_KIND;
}

/** What we keep per organization (SyncState `lawnAddon:<orgId>`): the subscription and the line that carry it. */
export interface LawnAddonRecord {
  subId: string;
  itemId: string;
  interval: LawnAddonInterval;
  /** When it was added (ISO). */
  since: string;
  /** What the line bills per term, from its own price. */
  cents?: number;
}

export function parseLawnAddonRecord(raw: string | null | undefined): LawnAddonRecord | null {
  if (!raw) return null;
  try {
    const r = JSON.parse(raw) as Partial<LawnAddonRecord>;
    if (typeof r.subId !== "string" || !r.subId || typeof r.itemId !== "string" || !r.itemId) return null;
    return {
      subId: r.subId,
      itemId: r.itemId,
      interval: r.interval === "YEAR" ? "YEAR" : "MONTH",
      since: typeof r.since === "string" ? r.since : "",
      ...(typeof r.cents === "number" && r.cents > 0 ? { cents: r.cents } : {}),
    };
  } catch {
    return null;
  }
}

/** The record opens the tool only on the subscription it was bought on: a plan bought again through a new Checkout
 *  (a new subscription) does not carry the old line, so it does not carry the add-on either. */
export function lawnAddonOn(record: LawnAddonRecord | null, externalSubId: string | null | undefined): boolean {
  return !!record && !!externalSubId && record.subId === externalSubId;
}

/**
 * A CLASSIC PLAN GIVEN BY HAND (an admin's grant — nothing on Stripe) has no subscription a line could be added to, so
 * the tool comes with the plan. ONE RULE for what the Subscription page says and for what opens the tool
 * (lib/lawnAddonBilling lawnAddonView and classicLawnOpen): until 2026-12-10 only the first asked it — a company on
 * such a plan read "included" on its Subscription page, saw Yard and Lawn Works in its menu, and its page answered
 * "This page could not be found". A free or ended plan is turned away before this is asked.
 */
export function lawnComesWithPlan(sub: { provider?: string | null }): boolean {
  return sub.provider === "MANUAL";
}

/** What the Subscription page's row and the tool's own page show a Classic shop. */
export type LawnAddonView =
  /** Not a Classic shop with a paid plan: nothing is offered here (the new plans sell it as a tool; a plan that
   *  ended has nothing to add a line to). */
  | { kind: "none" }
  /** On the plan, at its line's own price. */
  | { kind: "held"; termCents: number; interval: LawnAddonInterval }
  /** A Classic trial holds every tool: open now, an add-on after the trial. */
  | { kind: "trial"; monthCents: number }
  /** Open without it: a platform admin's company, a plan given by hand (lawnComesWithPlan). */
  | { kind: "included" }
  /** To add: the price per term; `canAdd` false with the reason when it can't go on from here. */
  | { kind: "offer"; termCents: number; interval: LawnAddonInterval; canAdd: boolean; reason: string | null };

/** What the trial says wherever the add-on is offered. */
export function lawnTrialWords(monthCents: number): string {
  return `Included in your trial. After the trial, Yard and Lawn Works is a ${lawnAddonWords(monthCents)} add-on.`;
}
