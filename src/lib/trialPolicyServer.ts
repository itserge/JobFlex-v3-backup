import "server-only";
// THE TRIAL'S CARD, SWITCHED BY THE OWNER (2026-10-07: "a switch in admin so
// I can turn on card needed or no card for free trials — smart, works right,
// and I don't have to worry about it").
//
// ONE ANSWER FOR EVERY DOOR (owner, 2026-10-07, second pass): signupTrialMode()
// says what a new signup gets right now — "card" or "no-card" — and the
// landing (trial line, FAQ, plan cards, footer), /pricing, the register
// page's plan step, the checkout route and requestCardlessTrial all ask it,
// nothing else. It is, in order:
//   1. the owner's switch — SyncState `trialPolicy` = { requiresCard, by, at },
//      set and reset on Admin → Trials;
//   2. with no row, the deployment's default (lib/trialPolicy: a card up
//      front unless TRIAL_REQUIRES_CARD=false);
//   3. when that says no card, the day's ceiling on card-less trials
//      (lib/trialDailyCap): past it the answer is "card" until the count drops.
// So the words a visitor reads and the step they get can never disagree.
// /terms does not ask: its sentence holds on either path.
//
// WHAT CANNOT GO WRONG BY DESIGN:
//   · a flip reaches a signup already on its way: requestCardlessTrial reads
//     the answer fresh and moves the plan step to the card; the checkout route
//     opens Checkout whatever the answer, since the visitor chose the card;
//   · trials already running keep their terms, and a confirmation link already
//     emailed is honoured (only the ceiling applies there — actions/signupCheckout);
//   · the answer is cached ten seconds per server instance, so the landing
//     costs no extra round trip; a flip or a reset clears this instance's copy.
import { db } from "@/lib/db";
import { trialRequiresCardEnv } from "@/lib/trialPolicy";
import type { SignupPlanMode } from "@/lib/signupAutoPlan";
import { isSignupViewMode, type SignupViewMode } from "@/lib/signupView";
import { cardlessCeilingReached, cardlessStartsInLastDay, cardlessTrialsPerDay } from "@/lib/trialDailyCap";

export const TRIAL_POLICY_KEY = "trialPolicy";
/** Every flip of the switch, oldest first (2026-10-13): the investors' page splits the ad spend by the day's policy. */
export const TRIAL_POLICY_HISTORY_KEY = "trialPolicyHistory";
const CACHE_MS = 10_000;

export interface TrialPolicyFlip {
  at: string;
  /** What new signups got from then: a card, or none. */
  requiresCard: boolean;
  by: string | null;
  /** True for a reset to the deployment's default. */
  reset?: boolean;
}

export async function readTrialPolicyHistory(): Promise<TrialPolicyFlip[]> {
  try {
    const row = await db.syncState.findUnique({ where: { key: TRIAL_POLICY_HISTORY_KEY }, select: { cursor: true } });
    const list = row?.cursor ? (JSON.parse(row.cursor) as unknown) : [];
    if (!Array.isArray(list)) return [];
    return list
      .map((x) => x as Record<string, unknown>)
      .filter((x) => typeof x.at === "string" && !Number.isNaN(Date.parse(x.at)) && typeof x.requiresCard === "boolean")
      .map((x) => ({ at: x.at as string, requiresCard: x.requiresCard as boolean, by: typeof x.by === "string" ? x.by : null, reset: x.reset === true }))
      .sort((a, b) => a.at.localeCompare(b.at));
  } catch {
    return [];
  }
}

async function recordFlip(flip: TrialPolicyFlip): Promise<void> {
  try {
    const next = [...(await readTrialPolicyHistory()), flip].slice(-200);
    const cursor = JSON.stringify(next);
    await db.syncState.upsert({ where: { key: TRIAL_POLICY_HISTORY_KEY }, create: { key: TRIAL_POLICY_HISTORY_KEY, cursor }, update: { cursor } });
  } catch (err) {
    console.warn("[trial-policy] the flip was not recorded:", err);
  }
}

export type SignupTrialMode = "card" | "no-card";

export interface SignupTrialState {
  /** What a new signup gets right now. */
  mode: SignupTrialMode;
  /** The switch's own value (or the deployment's, with no row): a card or not. */
  requiresCard: boolean;
  /** Where that value came from: the owner's switch, or the deployment's default. */
  source: "admin" | "env";
  by: string | null;
  at: string | null;
  /** The deployment's own TRIAL_REQUIRES_CARD, for the admin page to show. */
  envDefault: boolean;
  /** The ceiling on card-less trials per day (CARDLESS_TRIALS_PER_DAY). */
  perDay: number;
  /** Card-less trials started in the last 24 hours; null when the switch asks
   *  for a card and the ceiling was not consulted. */
  startsLastDay: number | null;
  /** True when the switch says no card but the ceiling turned it into a card. */
  capReached: boolean;
}

let cache: { at: number; value: SignupTrialState } | null = null;

/** The whole answer. Never throws: a database hiccup falls back to the
 *  deployment's default for that read (not cached). `fresh` skips the cache —
 *  the signup action and the admin page read it that way. */
export async function signupTrialState({ fresh = false }: { fresh?: boolean } = {}): Promise<SignupTrialState> {
  const now = Date.now();
  if (!fresh && cache && now - cache.at < CACHE_MS) return cache.value;
  const envDefault = trialRequiresCardEnv();
  const perDay = cardlessTrialsPerDay();
  const fallback: SignupTrialState = {
    mode: envDefault ? "card" : "no-card", requiresCard: envDefault, source: "env", by: null, at: null,
    envDefault, perDay, startsLastDay: null, capReached: false,
  };
  let value: SignupTrialState;
  try {
    let policy = { requiresCard: envDefault, source: "env" as "admin" | "env", by: null as string | null, at: null as string | null };
    const row = await db.syncState.findUnique({ where: { key: TRIAL_POLICY_KEY }, select: { cursor: true } });
    if (row?.cursor) {
      const r = JSON.parse(row.cursor) as Record<string, unknown>;
      if (typeof r.requiresCard === "boolean") {
        policy = { requiresCard: r.requiresCard, source: "admin", by: typeof r.by === "string" ? r.by : null, at: typeof r.at === "string" ? r.at : null };
      }
    }
    const startsLastDay = policy.requiresCard ? null : await cardlessStartsInLastDay();
    const capReached = startsLastDay !== null && cardlessCeilingReached(startsLastDay, perDay);
    value = { ...policy, mode: policy.requiresCard || capReached ? "card" : "no-card", envDefault, perDay, startsLastDay, capReached };
  } catch (err) {
    console.warn("[trial-policy] read failed, using the deployment's default:", err);
    return fallback; // not cached: the next read tries the row again
  }
  cache = { at: now, value };
  return value;
}

/** "card" or "no-card": what a new signup gets right now. Every door asks this. */
export async function signupTrialMode(opts?: { fresh?: boolean }): Promise<SignupTrialMode> {
  return (await signupTrialState(opts)).mode;
}

/** The owner's switch. */
export async function setTrialRequiresCard(requiresCard: boolean, by: string | null): Promise<SignupTrialState> {
  const at = new Date().toISOString();
  const cursor = JSON.stringify({ requiresCard, by, at });
  await db.syncState.upsert({ where: { key: TRIAL_POLICY_KEY }, create: { key: TRIAL_POLICY_KEY, cursor }, update: { cursor } });
  await recordFlip({ at, requiresCard, by });
  cache = null;
  return signupTrialState({ fresh: true });
}

/** Back to the deployment's default: the row goes, TRIAL_REQUIRES_CARD decides. */
export async function resetTrialPolicy(): Promise<SignupTrialState> {
  await db.syncState.deleteMany({ where: { key: TRIAL_POLICY_KEY } });
  await recordFlip({ at: new Date().toISOString(), requiresCard: trialRequiresCardEnv(), by: null, reset: true });
  cache = null;
  return signupTrialState({ fresh: true });
}

/* ── THE SIGN-UP'S STEPS: gone (owner, 2026-11-15). The 3-step / 2-step / passwordless switch (SyncState
   `signupFlow`) chose between the password sign-ups and the passwordless one; sign-up is always passwordless now,
   so nothing reads or writes the row (an old one on a database is harmless). ─────────────────────────────── */
/** The ten-second per-instance cache the sign-up switches below share. */
const STEPS_CACHE_MS = 10_000;

/* ── THE PLAN AT SIGN-UP (owner, 2026-10-15: "they go automatically into the
   Professional plan, add the card, and once in we tell them they can adjust
   the plan any time" — lib/signupAutoPlan). "pick" = the plan cards, as
   built; "auto" = the short sign-up (name and email, or Google) straight to
   the card page for Professional. SyncState `signupPlan` = { mode, by, at };
   no row = pick. Cached ten seconds per instance like the others. ───────── */
export const SIGNUP_PLAN_KEY = "signupPlan";
export interface SignupPlanSetting { mode: SignupPlanMode; source: "admin" | "default"; by: string | null; at: string | null }
let planCache: { at: number; value: SignupPlanSetting } | null = null;

/** The plan rule in force. Never throws: a hiccup reads as "pick", uncached. */
export async function readSignupPlan({ fresh = false }: { fresh?: boolean } = {}): Promise<SignupPlanSetting> {
  const now = Date.now();
  if (!fresh && planCache && now - planCache.at < STEPS_CACHE_MS) return planCache.value;
  let value: SignupPlanSetting = { mode: "pick", source: "default", by: null, at: null };
  try {
    const row = await db.syncState.findUnique({ where: { key: SIGNUP_PLAN_KEY }, select: { cursor: true } });
    if (row?.cursor) {
      const r = JSON.parse(row.cursor) as Record<string, unknown>;
      if (r.mode === "auto" || r.mode === "pick") value = { mode: r.mode, source: "admin", by: typeof r.by === "string" ? r.by : null, at: typeof r.at === "string" ? r.at : null };
    }
  } catch (err) {
    console.warn("[signup-plan] read failed, using the plan cards:", err);
    return value;
  }
  planCache = { at: now, value };
  return value;
}
export async function setSignupPlan(mode: SignupPlanMode, by: string | null): Promise<SignupPlanSetting> {
  const cursor = JSON.stringify({ mode, by, at: new Date().toISOString() });
  await db.syncState.upsert({ where: { key: SIGNUP_PLAN_KEY }, create: { key: SIGNUP_PLAN_KEY, cursor }, update: { cursor } });
  planCache = null;
  return readSignupPlan({ fresh: true });
}

/* ── THE SIGN-UP SCREEN (owner, 2026-10-22, lib/signupView): the sign-up page as built, the same form in the middle
   of a preview of the app, or half and half for the A/B tab. SyncState `signupView` = { mode, by, at }; no row =
   the page. Cached ten seconds per instance like the others. ───────────────────────────────────────────────── */
export const SIGNUP_VIEW_KEY = "signupView";
export interface SignupViewSetting { mode: SignupViewMode; source: "admin" | "default"; by: string | null; at: string | null }
let viewCache: { at: number; value: SignupViewSetting } | null = null;

/** The screen rule in force. Never throws: a hiccup reads as the page, uncached. */
export async function readSignupView({ fresh = false }: { fresh?: boolean } = {}): Promise<SignupViewSetting> {
  const now = Date.now();
  if (!fresh && viewCache && now - viewCache.at < STEPS_CACHE_MS) return viewCache.value;
  let value: SignupViewSetting = { mode: "page", source: "default", by: null, at: null };
  try {
    const row = await db.syncState.findUnique({ where: { key: SIGNUP_VIEW_KEY }, select: { cursor: true } });
    if (row?.cursor) {
      const r = JSON.parse(row.cursor) as Record<string, unknown>;
      if (isSignupViewMode(r.mode)) value = { mode: r.mode, source: "admin", by: typeof r.by === "string" ? r.by : null, at: typeof r.at === "string" ? r.at : null };
    }
  } catch (err) {
    console.warn("[signup-view] read failed, using the sign-up page:", err);
    return value;
  }
  viewCache = { at: now, value };
  return value;
}
export async function setSignupView(mode: SignupViewMode, by: string | null): Promise<SignupViewSetting> {
  const cursor = JSON.stringify({ mode, by, at: new Date().toISOString() });
  await db.syncState.upsert({ where: { key: SIGNUP_VIEW_KEY }, create: { key: SIGNUP_VIEW_KEY, cursor }, update: { cursor } });
  viewCache = null;
  return readSignupView({ fresh: true });
}
