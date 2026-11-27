// BUSINESS ADVISOR · THE PRICE SCREEN, IN TEST MODE (2026-11-27, stage 19 — the prompt's price screens "may be built
// and tested in admin preview using sandbox/test mode only; no real customer billing"; before the Advisor is turned on,
// "a concise explanation of concrete benefits, included features, actual current … trial price and conditions, and a
// clearly consented activation action. Do not invent pricing or silently enroll users";
// "Show real price, recurring period, trial/renewal terms and cancellation access before payment confirmation. No
// automatic paid enrollment"; "Packaging and price must be decided before launch; do not hardcode one business
// model"). Pure: no database.
//
// The founder's choices (2026-11-27): the price is set in Admin and the packaging is decided at launch; "Get started"
// in the test only RECORDS A CONSENT — who, when, and the exact words and price that were shown — and charges, bills
// and enables nothing; only platform admins see the screen, as a preview in Admin.
//
// The rules:
//   · NO PRICE OF ITS OWN. Until a price, a trial length, what is included and how to cancel are all set in Admin, the
//     screen says no price is set and offers nothing to press.
//   · WHAT IS SHOWN IS WHAT IS KEPT. A consent keeps the exact lines the person saw, and the price's set-at time — a
//     consent for a price that has changed since is refused.
//   · THE BENEFITS ARE WHAT IS BUILT, in the words the stage list uses; nothing promised that does not exist.
import { money } from "./numbers";

export const PRICE_MIN_CENTS = 100;
export const PRICE_MAX_CENTS = 200_000;
export const TRIAL_MAX_DAYS = 30;
export const INCLUDED_MAX = 8;
export const CONSENTS_MAX = 30;

export type Offer = { v: 1; monthlyCents: number; trialDays: number; included: string[]; cancel: string; setAt: string; by: string | null };

const isIso = (x: unknown): x is string => typeof x === "string" && x.length <= 40 && !Number.isNaN(Date.parse(x));
const clean = (s: unknown, max: number) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** A kept price, or none: anything that does not read cleanly is no price — never a guessed one. */
export function cleanOffer(raw: unknown): Offer | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const cents = r.monthlyCents;
  const days = r.trialDays;
  if (typeof cents !== "number" || !Number.isInteger(cents) || cents < PRICE_MIN_CENTS || cents > PRICE_MAX_CENTS) return null;
  if (typeof days !== "number" || !Number.isInteger(days) || days < 0 || days > TRIAL_MAX_DAYS) return null;
  const included = (Array.isArray(r.included) ? r.included : []).map((x) => clean(x, 120)).filter(Boolean).slice(0, INCLUDED_MAX);
  const cancel = clean(r.cancel, 300);
  if (!included.length || cancel.length < 10 || !isIso(r.setAt)) return null;
  return { v: 1, monthlyCents: cents, trialDays: days, included, cancel, setAt: r.setAt, by: typeof r.by === "string" ? r.by.slice(0, 80) : null };
}

export type OfferResult = { ok: true; offer: Offer } | { ok: false; error: string };

/** A price set in Admin. Every part is required: a screen with half a price would be an invented one. */
export function applyOffer(input: { monthly: unknown; trialDays: unknown; included: unknown; cancel: unknown }, by: string | null, now: string): OfferResult {
  const amount = typeof input.monthly === "number" ? input.monthly : typeof input.monthly === "string" ? Number(input.monthly.replace(/[$,\s]/g, "")) : NaN;
  const cents = Math.round(amount * 100);
  if (!Number.isFinite(amount) || cents < PRICE_MIN_CENTS || cents > PRICE_MAX_CENTS) return { ok: false, error: `Type a monthly price from ${money(PRICE_MIN_CENTS / 100)} to ${money(PRICE_MAX_CENTS / 100)}.` };
  const days = typeof input.trialDays === "number" ? input.trialDays : Number(String(input.trialDays ?? "").trim());
  if (!Number.isInteger(days) || days < 0 || days > TRIAL_MAX_DAYS) return { ok: false, error: `Type the free days, from 0 to ${TRIAL_MAX_DAYS}.` };
  const included = (Array.isArray(input.included) ? input.included : String(input.included ?? "").split("\n")).map((x) => clean(x, 120)).filter(Boolean);
  if (!included.length) return { ok: false, error: "Write at least one line of what is included." };
  if (included.length > INCLUDED_MAX) return { ok: false, error: `At most ${INCLUDED_MAX} lines of what is included.` };
  const cancel = clean(input.cancel, 300);
  if (cancel.length < 10) return { ok: false, error: "Say how to cancel, in a sentence." };
  return { ok: true, offer: { v: 1, monthlyCents: cents, trialDays: days, included, cancel, setAt: now, by } };
}

/** What the Advisor does today — the benefits the screen may promise, because they are built. */
export const BENEFITS: readonly string[] = [
  "Talk or type about your business: it shows what it understood, and you keep only what is right.",
  "A first advice: up to three things, the most important first, each with the steps for this week.",
  "A health report of your business, area by area — what JobFlex recorded, what you told it, and what is not known. No score.",
  "Growth: what your target takes at three paces, and a 30, 60 and 90-day plan, followed week by week.",
  "A weekly review: what changed, what needs a decision, and how your advice went.",
  "Your past job lists and money spreadsheets, kept as monthly sums — and handing a question to your AI Operator when it can look something up.",
];
export const OFFER_TITLE = "Meet your Business Advisor";
export const OFFER_LEAD = "Tell me how your business works, and I'll help you find your next best move.";

/** The lines the screen shows about money — every one from the price set in Admin, none of the Advisor's own. */
export type OfferLines = { price: string; trial: string | null; renewal: string; today: string; cancel: string; consent: string; included: string[] };

export function offerLines(o: Offer): OfferLines {
  const price = `${money(o.monthlyCents / 100)} a month`;
  const trial = o.trialDays > 0 ? `The first ${o.trialDays} ${o.trialDays === 1 ? "day is" : "days are"} free.` : null;
  const renewal = o.trialDays > 0 ? `After the free days, ${money(o.monthlyCents / 100)} is charged every month on the same day, until you cancel.` : `${money(o.monthlyCents / 100)} is charged today, then every month on the same day, until you cancel.`;
  const today = o.trialDays > 0 ? "Nothing is charged today." : `${money(o.monthlyCents / 100)} is charged today.`;
  const consent = o.trialDays > 0 ? `I agree: after ${o.trialDays} free ${o.trialDays === 1 ? "day" : "days"}, ${money(o.monthlyCents / 100)} will be charged every month until I cancel.` : `I agree: ${money(o.monthlyCents / 100)} will be charged today and every month until I cancel.`;
  return { price, trial, renewal, today, cancel: o.cancel, consent, included: o.included };
}

// ── a consent, recorded in the test ──────────────────────────────────────────

export type TestConsent = { at: string; by: string; userId: string | null; offerSetAt: string; shown: OfferLines };

export function cleanConsents(raw: unknown): TestConsent[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .flatMap((c): TestConsent[] => {
      const r = c as Record<string, unknown>;
      const s = r?.shown as Record<string, unknown> | undefined;
      if (!r || !isIso(r.at) || typeof r.by !== "string" || !isIso(r.offerSetAt) || !s || typeof s.price !== "string" || typeof s.consent !== "string" || typeof s.renewal !== "string" || typeof s.cancel !== "string" || typeof s.today !== "string") return [];
      const shown: OfferLines = { price: s.price.slice(0, 80), trial: typeof s.trial === "string" ? s.trial.slice(0, 120) : null, renewal: s.renewal.slice(0, 200), today: s.today.slice(0, 80), cancel: s.cancel.slice(0, 300), consent: s.consent.slice(0, 200), included: (Array.isArray(s.included) ? s.included : []).filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 120)).slice(0, INCLUDED_MAX) };
      return [{ at: r.at, by: r.by.slice(0, 80), userId: typeof r.userId === "string" ? r.userId : null, offerSetAt: r.offerSetAt, shown }];
    })
    .slice(0, CONSENTS_MAX);
}

export type ConsentResult = { ok: true; consents: TestConsent[]; consent: TestConsent } | { ok: false; error: string };

/**
 * "Get started", in the test: a consent is kept only when the box was ticked and the price shown is the price set
 * now. It keeps the exact lines shown. It charges, bills and turns on nothing.
 */
export function recordConsent(list: readonly TestConsent[], offer: Offer | null, input: { agreed: unknown; offerSetAt: unknown }, who: { by: string; userId: string | null }, now: string): ConsentResult {
  if (!offer) return { ok: false, error: "No price is set yet." };
  if (input.agreed !== true) return { ok: false, error: "Tick the box to agree first." };
  if (input.offerSetAt !== offer.setAt) return { ok: false, error: "The price changed since this screen was opened. Open it again." };
  const consent: TestConsent = { at: now, by: who.by, userId: who.userId, offerSetAt: offer.setAt, shown: offerLines(offer) };
  return { ok: true, consent, consents: [consent, ...list].slice(0, CONSENTS_MAX) };
}

export const TEST_BANNER = "Test preview — only platform admins see this. Getting started here records a consent and nothing else: no card is asked for, nothing is charged or billed, and nothing is turned on.";
