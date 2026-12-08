// THE COMPLIMENTARY PLAN — the reads and writes (the rules are ./shared). Server only.
import "server-only";
import { cache } from "react";
import { createHash } from "crypto";
import { db } from "@/lib/db";
import { planLapsed } from "@/lib/planStatus";
import { readAccessSubscription } from "@/lib/subscriptionAccess";
import { canonicalTrialEmail } from "@/lib/trialGuard";
import { COMP_KEY_PREFIX, COMP_OFFER, COMP_PLAN_SLUG, compKey, compLive, newCompRecord, parseCompRecord, type CompRecord } from "./shared";

/** The company's mark (SyncState `compPlan:<orgId>`), or null. Deduplicated within a server render. Throws when the
 *  database cannot be read — the page gate and the limits fail closed behind it. */
export const readCompRecord = cache(async (organizationId: string): Promise<CompRecord | null> => {
  const row = await db.syncState.findUnique({ where: { key: compKey(organizationId) }, select: { cursor: true } });
  return parseCompRecord(row?.cursor);
});

/**
 * THE COMPANY IS ON THE COMPLIMENTARY PLAN NOW: its two years are running and it holds no live paid plan or trial
 * (lib/planStatus — the row a sign-up starts with is FREE, and so is a paid plan that ended). Returns the mark, or
 * null. One question for every door: the page gate, the limits, the screens' plan name.
 */
export async function compPlanOn(organizationId: string | null | undefined, now: Date = new Date()): Promise<CompRecord | null> {
  if (!organizationId) return null;
  const rec = await readCompRecord(organizationId);
  if (!compLive(rec, now)) return null;
  const sub = await readAccessSubscription(organizationId);
  return !sub || planLapsed(sub, now) ? rec : null;
}

/** compPlanOn for a screen: an unreadable answer is "no" (the screen then names the plan as it did before). */
export async function compPlanOnSafe(organizationId: string | null | undefined, now: Date = new Date()): Promise<CompRecord | null> {
  return compPlanOn(organizationId, now).catch(() => null);
}

/**
 * A NEW COMPANY STARTS ON THE PLAN (actions/signupCheckout finishComplimentarySignup): the Subscription row —
 * COMPLIMENTARY, FREE, MANUAL, no Stripe ids — and the mark with its two years. Never overwrites either: a second
 * call is the first one's answer.
 */
export async function startCompPlan(organizationId: string, opts: { offer?: string; now?: Date } = {}): Promise<CompRecord> {
  const rec = newCompRecord(opts.now ?? new Date(), opts.offer ?? COMP_OFFER);
  await db.$transaction([
    db.subscription.upsert({
      where: { organizationId },
      create: { organizationId, plan: COMP_PLAN_SLUG, status: "FREE", provider: "MANUAL" },
      update: {},
    }),
    db.syncState.upsert({ where: { key: compKey(organizationId) }, create: { key: compKey(organizationId), cursor: JSON.stringify(rec) }, update: {} }),
  ]);
  const kept = await db.syncState.findUnique({ where: { key: compKey(organizationId) }, select: { cursor: true } });
  return parseCompRecord(kept?.cursor) ?? rec;
}

/**
 * THE COMPANY'S FIRST PAID PLAN STARTED (lib/subscriptionRecord recordMirrorReference — every way a company is put on
 * a plan passes there: Stripe's mirror, a checkout's return, the admin's editor). Written once on the mark and never
 * moved: the statistics count a complimentary company from this moment, not from the day it took the free plan
 * (./stats). A company with no mark is not the offer's: nothing is written. Never throws.
 */
export async function markCompPaidStart(organizationId: string, at: Date = new Date()): Promise<void> {
  try {
    const row = await db.syncState.findUnique({ where: { key: compKey(organizationId) }, select: { cursor: true } });
    const rec = parseCompRecord(row?.cursor);
    if (!rec || rec.paidAt) return;
    const paidAt = new Date(Math.max(at.getTime(), Date.parse(rec.since))).toISOString();
    await db.syncState.update({ where: { key: compKey(organizationId) }, data: { cursor: JSON.stringify({ ...rec, paidAt }) } });
  } catch (err) {
    console.warn("[comp-plan] paid start not marked:", err);
  }
}

/** Every company's mark, by organization — for the admin's tables (one read, not one a row). */
export async function readCompRecords(): Promise<Map<string, CompRecord>> {
  const rows = await db.syncState.findMany({ where: { key: { startsWith: COMP_KEY_PREFIX } }, select: { key: true, cursor: true } });
  const out = new Map<string, CompRecord>();
  for (const row of rows) {
    const rec = parseCompRecord(row.cursor);
    if (rec) out.set(row.key.slice(COMP_KEY_PREFIX.length), rec);
  }
  return out;
}

/**
 * THE COMPANIES THAT HAVE ONLY EVER BEEN ON THE COMPLIMENTARY PLAN — still on the row the sign-up wrote, nothing
 * bought. They took no trial, so the trial statistics (the investor's "how each trial ended", the trial board, the
 * trial watch) leave them out; the day one starts a paid plan its row is Stripe's and it is counted like any other.
 * Never throws: an unreadable answer leaves nobody out.
 */
export async function compOnlyOrgIds(): Promise<string[]> {
  try {
    const rows = await db.subscription.findMany({
      where: { plan: COMP_PLAN_SLUG, externalSubId: null, externalCustomerId: null },
      select: { organizationId: true },
    });
    return rows.map((r) => r.organizationId);
  } catch {
    return [];
  }
}

// ── the offer's switch (Admin → Trials) ──────────────────────────────────────

export const COMP_OFFER_KEY = "compOffer";

export interface CompOfferState {
  /** The landing page takes sign-ups. */
  open: boolean;
  /** ISO day the offer closes by itself (the end of that day, UTC), or null: until it is switched off. */
  closesAt: string | null;
  updatedAt: string | null;
  by: string | null;
}

const OFFER_DEFAULT: CompOfferState = { open: true, closesAt: null, updatedAt: null, by: null };

/** The switch as it stands; with no row, the offer is open with no closing day. Never throws. */
export async function readCompOffer(): Promise<CompOfferState> {
  try {
    const row = await db.syncState.findUnique({ where: { key: COMP_OFFER_KEY }, select: { cursor: true } });
    if (!row?.cursor) return OFFER_DEFAULT;
    const r = JSON.parse(row.cursor) as Partial<CompOfferState>;
    const closesAt = typeof r.closesAt === "string" && Number.isFinite(Date.parse(r.closesAt)) ? r.closesAt : null;
    return { open: r.open !== false, closesAt, updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : null, by: typeof r.by === "string" ? r.by : null };
  } catch {
    return OFFER_DEFAULT;
  }
}

/** The landing page takes sign-ups right now: switched on, and its closing day (if one is set) not over. */
export function offerOpenNow(state: CompOfferState, now: Date = new Date()): boolean {
  if (!state.open) return false;
  if (!state.closesAt) return true;
  return now.getTime() < Date.parse(state.closesAt) + 24 * 3_600_000;
}

export async function compOfferOpen(now: Date = new Date()): Promise<boolean> {
  return offerOpenNow(await readCompOffer(), now);
}

export async function writeCompOffer(next: { open: boolean; closesAt: string | null }, by: string | null): Promise<CompOfferState> {
  const state: CompOfferState = { open: next.open, closesAt: next.closesAt, updatedAt: new Date().toISOString(), by };
  await db.syncState.upsert({ where: { key: COMP_OFFER_KEY }, create: { key: COMP_OFFER_KEY, cursor: JSON.stringify(state) }, update: { cursor: JSON.stringify(state) } });
  return state;
}

// ── one plan a mailbox ───────────────────────────────────────────────────────
// Each complimentary company has its own ten proposals a month, so one person must not hold several: the mailbox is
// read as a person (lib/trialGuard canonicalTrialEmail — Gmail's dots and any "+tag" folded away). The mark is
// written when the plan starts and never removed.

const compEmailKey = (email: string) => `comp-email:${createHash("sha256").update(canonicalTrialEmail(email)).digest("hex")}`;

/** Why this address may not start a complimentary plan, or null when it may. */
export async function compSignupRefusal(email: string): Promise<string | null> {
  const used = await db.syncState.findUnique({ where: { key: compEmailKey(email) }, select: { key: true } }).catch(() => null);
  return used ? "This email already has a complimentary plan. Sign in to open it." : null;
}

export async function markCompSignup(email: string, organizationId: string): Promise<void> {
  const key = compEmailKey(email);
  await db.syncState
    .upsert({ where: { key }, update: {}, create: { key, cursor: JSON.stringify({ orgId: organizationId, at: new Date().toISOString() }) } })
    .catch((err) => console.warn("[comp-plan] sign-up mark not written:", err));
}
