import "server-only";
// AN ADMIN GIVES A TRIAL (owner, 2026-11-20) — the reads and the writes behind "Give trial" on the account's card in
// Admin → Users & subscriptions. The rule and the words: lib/adminTrialRules. Built on what is already there, never a
// second copy of it:
//   · EXTEND a Stripe trial — lib/trialExtensionServer moveTrialEnd, the move an approved request makes: trial_end on
//     the subscription with proration none, the mirror from Stripe's reply, the card-less record's end. The first
//     charge moves with it; the "two days left" letter (lib/trialEndingMail) is keyed on the end, so it comes again
//     two days before the NEW end.
//   · START a trial without a card — an admin grant (lib/planGrant): the Subscription row MANUAL / ACTIVE on the plan,
//     currentPeriodEnd = the end (the limits engine and lib/planStatus lapse it on their own even if no cron ran), the
//     grant record flagged `trial`. Deck Studio opens as on any grant (lib/editions `granted`), the paid features by
//     the plan (lib/fullAccess / the plan checks) — no new door. No Stripe subscription, so no StartTrial and no
//     Purchase (lib/metaStartTrial reads only provider STRIPE; lib/ads/capi only paid invoices).
//   · EXTEND an admin trial — the grant's end, the row's currentPeriodEnd and this module's record move together.
//
// THE TRIAL'S OWN RECORD — SyncState `adminTrial:<orgId>` (no schema change): the plan and tools given, the end, and
// the row as it stood before (`before`, and the new plans' tools record) — on the end date the account goes back to
// exactly that when it was a Free state (CANCELED, TRIAL_ENDED, FREE), else to FREE. The record stays after the end:
// the ribbon reads "Trial ended — you're on Free" from it (lib/cardlessTrial trialView), as after a card-less trial.
//
// THE JOURNAL is the organization's PLAN_CHANGE activity (lib/planGrant recordPlanActivity) with meta.mode
// `admin-trial-start` / `admin-trial-extend`: who, to whom, the mode, the plan, the days, the end, the reason.
//
// ONE PRESS, ONE CHANGE. The window sends a key made when it opened; the key is taken (SyncState `adminTrialOp:<key>`,
// unique) before anything is written, so a double click — or a retried request — gets the first answer, never a
// second extension. And the window says which end it saw (`expectEnd`): a trial whose end moved since (another admin,
// another tab) is refused, not extended twice.
import { z } from "zod";
import { db } from "@/lib/db";
import { ActivityKind, SubscriptionStatus } from "@/lib/prismaEnums";
import { getStripeClient, isStripeEnabled } from "@/lib/sdk/stripe";
import { FREE_STATUSES } from "@/lib/freePlan";
import {
  clearPlanGrant,
  clearSyncingMark,
  grantInForce,
  liveStripeSubscriptionsFor,
  readPlanGrant,
  readSyncingMark,
  recordPlanActivity,
  writePlanGrant,
  type PlanGrant,
} from "@/lib/planGrant";
import { mirrorSubAtKey } from "@/lib/subscriptionRecord";
import { moveTrialEnd } from "@/lib/trialExtensionServer";
import { readCardlessRecord } from "@/lib/trialState";
import { getPlanCatalog, getPlanDisplayName } from "@/lib/planCatalogServer";
import { readToolCatalog } from "@/lib/toolPlans/prices";
import {
  TOOLS,
  TOOL_PLANS,
  emptyToolsRecord,
  isToolId,
  isToolsSlug,
  toolById,
  toolPlanBySlug,
  toolsOpen,
  type ToolId,
  type ToolsRecord,
} from "@/lib/toolPlans/shared";
import { TOOLS_RECORD_PREFIX } from "@/lib/toolPlans/billing";
import { CUSTOM_PLAN_SLUG } from "@/lib/customPlan";
import { isCompOnlyRow } from "@/lib/compPlan/shared";
import { logServerError } from "@/lib/server-events";
import {
  ADMIN_TRIAL_MAX_DAYS,
  ADMIN_TRIAL_REASON_MAX,
  adminTrialEndProblem,
  adminTrialSummary,
  daysBetween,
  trialDay,
  type AdminTrialMode,
  type AdminTrialTarget,
} from "@/lib/adminTrialRules";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
export const adminTrialKey = (organizationId: string) => `adminTrial:${organizationId}`;
const opKey = (key: string) => `adminTrialOp:${key}`;
const mailKey = (organizationId: string, endsAt: string, when: string) => `adminTrialMail:${organizationId}:${endsAt}:${when}`;
const toolsKey = (organizationId: string) => `${TOOLS_RECORD_PREFIX}${organizationId}`;

/** The Subscription row as it stood before the trial — what the end goes back to. */
export interface RowSnapshot {
  plan: string;
  status: string;
  provider: string;
  externalSubId: string | null;
  externalCustomerId: string | null;
  stripePriceId: string | null;
  currentPeriodEnd: string | null;
  trialEndsAt: string | null;
  canceledAt: string | null;
}

export interface AdminTrialRecord {
  /** Uppercase slug, as Subscription.plan stores it. */
  plan: string;
  planName: string;
  tools: ToolId[];
  startedAt: string;
  endsAt: string;
  actorEmail: string;
  /** The row before the trial; null when the organization had none. */
  before: RowSnapshot | null;
  /** The new plans' tools record before the trial (its raw text), null when there was none. */
  beforeTools: string | null;
  /** Set when the end date passed and the account went back. */
  endedAt?: string | null;
  /** Set when the account subscribed during the trial (the grant gave way to a paid plan). */
  supersededAt?: string | null;
}

export async function readAdminTrialRecord(organizationId: string): Promise<AdminTrialRecord | null> {
  const row = await db.syncState.findUnique({ where: { key: adminTrialKey(organizationId) } }).catch(() => null);
  return parseRecord(row?.cursor);
}

function parseRecord(text: string | null | undefined): AdminTrialRecord | null {
  if (!text) return null;
  try {
    const r = JSON.parse(text) as AdminTrialRecord;
    return r && typeof r.plan === "string" && typeof r.endsAt === "string" ? r : null;
  } catch {
    return null;
  }
}

async function writeRecord(organizationId: string, rec: AdminTrialRecord) {
  const cursor = JSON.stringify(rec);
  await db.syncState.upsert({ where: { key: adminTrialKey(organizationId) }, update: { cursor }, create: { key: adminTrialKey(organizationId), cursor } });
}

/** An admin trial is running: a grant flagged `trial`, in force. */
export function adminTrialRunning(grant: PlanGrant | null | undefined, now = new Date()): boolean {
  return !!grant?.trial && grantInForce(grant, now);
}

/* ── the plans and tools it can give ──────────────────────────────────── */

export interface AdminTrialPlanOption {
  slug: string;
  name: string;
  family: "classic" | "tools";
  /** "$79/mo". */
  price: string;
}
export interface AdminTrialToolOption {
  id: ToolId;
  label: string;
  kind: "trade" | "office";
}

const money = (cents: number) => {
  const d = cents / 100;
  return `$${Number.isInteger(d) ? d : d.toFixed(2)}/mo`;
};

async function planOptions(): Promise<AdminTrialPlanOption[]> {
  const [classic, cat] = await Promise.all([getPlanCatalog().catch(() => []), readToolCatalog().catch(() => null)]);
  const out: AdminTrialPlanOption[] = classic
    .filter((p) => p.active && !p.isFree && p.slug !== CUSTOM_PLAN_SLUG && !isToolsSlug(p.slug))
    .map((p) => ({ slug: p.slug, name: p.name, family: "classic", price: money(p.priceCents) }));
  for (const p of cat?.plans ?? TOOL_PLANS) out.push({ slug: p.slug, name: `${p.name} (Base + Tools)`, family: "tools", price: money(p.cents) });
  return out;
}

/** The tools a size includes by itself (Advanced's office set, Complete's all) — not picked, always on. */
export function includedTools(slug: string): ToolId[] {
  const size = toolPlanBySlug(slug);
  return size ? [...toolsOpen({ plan: size.id, main: null, kept: [], chosenTrade: [] })] : [];
}

/** The new plans' record for an admin trial: the first picked tool is the main one, Advanced's two trade picks are its
 *  chosen pair, and every other pick is a try that ends with the trial and is never billed — a try of the free days
 *  (`trial`, owner 2026-11-21), stamped removedAt too, so the hourly sweep neither reminds nor bills it either way. */
function toolsRecordFor(slug: string, picked: ToolId[], startedAt: Date, until: Date): ToolsRecord | null {
  const size = toolPlanBySlug(slug);
  if (!size) return null;
  const inc = new Set(includedTools(slug));
  const extra = picked.filter((t) => !inc.has(t));
  const rec = emptyToolsRecord(size.id, null);
  if (typeof size.includedTrade === "number" && size.includedTrade > 0) {
    rec.chosenTrade = extra.filter((t) => toolById(t).kind === "trade").slice(0, size.includedTrade);
  }
  const rest = extra.filter((t) => !rec.chosenTrade.includes(t));
  rec.main = rest[0] ?? null;
  for (const t of rest.slice(1)) {
    rec.tries[t] = { startedAt: startedAt.toISOString(), endsAt: until.toISOString(), onLine: false, trial: true, removedAt: startedAt.toISOString() };
  }
  return rec;
}

/* ── the journal ──────────────────────────────────────────────────────── */

export interface AdminTrialEntry {
  at: string;
  by: string;
  mode: AdminTrialMode;
  target: AdminTrialTarget | null;
  planName: string;
  tools: string[];
  days: number;
  from: string | null;
  until: string;
  reason: string;
  emailed: boolean;
}

export async function adminTrialJournal(organizationId: string): Promise<AdminTrialEntry[]> {
  const rows = await db.activityEvent
    .findMany({
      where: { organizationId, kind: ActivityKind.PLAN_CHANGE, meta: { contains: '"mode":"admin-trial-' } },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { createdAt: true, meta: true, actor: { select: { email: true } } },
    })
    .catch(() => []);
  const out: AdminTrialEntry[] = [];
  for (const r of rows) {
    try {
      const m = JSON.parse(r.meta ?? "{}") as Record<string, unknown>;
      if (m.mode !== "admin-trial-start" && m.mode !== "admin-trial-extend") continue;
      out.push({
        at: r.createdAt.toISOString(),
        by: (typeof m.actorEmail === "string" && m.actorEmail) || r.actor?.email || "—",
        mode: m.mode === "admin-trial-start" ? "start" : "extend",
        target: (m.target as AdminTrialTarget) ?? null,
        planName: String(m.planName ?? ""),
        tools: Array.isArray(m.toolNames) ? (m.toolNames as string[]) : [],
        days: Number(m.days ?? 0),
        from: typeof m.from === "string" ? m.from : null,
        until: String(m.until ?? ""),
        reason: String(m.reason ?? ""),
        emailed: Boolean(m.notify),
      });
    } catch {
      /* an unreadable row is left out */
    }
  }
  return out;
}

/* ── where the account stands ─────────────────────────────────────────── */

export interface AdminTrialState {
  orgId: string;
  company: string;
  /** What the window offers; null when it offers nothing (see `blocked`). */
  mode: AdminTrialMode | null;
  /** extend: what moves. */
  target: AdminTrialTarget | null;
  /** Why the button is off: "Already a paying subscriber", … */
  blocked: string | null;
  /** The plan the account is on (extend) or was on. */
  planName: string;
  /** extend: the end the window starts from (ISO) — sent back as expectEnd. */
  currentEnd: string | null;
  /** extend of a Stripe trial: a card is on file. */
  card: boolean | null;
  plans: AdminTrialPlanOption[];
  tools: AdminTrialToolOption[];
  /** Tools each new-plan size holds without a pick. */
  includedBySlug: Record<string, ToolId[]>;
  maxDays: number;
  history: { count: number; days: number; entries: AdminTrialEntry[] };
  /** An admin trial running now (the table's tag). */
  adminTrial: { endsAt: string; planName: string } | null;
}

const PAYING = new Set(["ACTIVE", "PAST_DUE", "UNPAID", "INCOMPLETE"]);

interface Read {
  state: AdminTrialState;
  sub: Awaited<ReturnType<typeof db.subscription.findUnique>>;
  grant: PlanGrant | null;
}

async function readState(organizationId: string, now = new Date()): Promise<Read | { error: string }> {
  const org = await db.organization.findUnique({ where: { id: organizationId }, select: { id: true, name: true } });
  if (!org) return { error: "Organization not found." };
  const [sub, grant, mark, plans, cat, history] = await Promise.all([
    db.subscription.findUnique({ where: { organizationId } }),
    readPlanGrant(organizationId),
    readSyncingMark(organizationId),
    planOptions(),
    readToolCatalog().catch(() => null),
    adminTrialJournal(organizationId),
  ]);
  const tools: AdminTrialToolOption[] = (cat?.tools ?? TOOLS).map((t) => ({ id: t.id, label: t.label, kind: t.kind }));
  const includedBySlug: Record<string, ToolId[]> = {};
  for (const p of plans) if (p.family === "tools") includedBySlug[p.slug] = includedTools(p.slug);
  const planName = sub?.plan && sub.plan.toUpperCase() !== "FREE" ? await getPlanDisplayName(sub.plan).catch(() => sub.plan) : "Free";
  const running = adminTrialRunning(grant, now);

  const state: AdminTrialState = {
    orgId: org.id,
    company: org.name,
    mode: null,
    target: null,
    blocked: null,
    planName,
    currentEnd: null,
    card: null,
    plans,
    tools,
    includedBySlug,
    maxDays: ADMIN_TRIAL_MAX_DAYS,
    history: { count: history.length, days: history.reduce((n, e) => n + Math.max(0, e.days), 0), entries: history },
    adminTrial: running && grant?.endsAt ? { endsAt: grant.endsAt, planName } : null,
  };
  const status = (sub?.status ?? "").toUpperCase();

  if (mark) state.blocked = "An earlier change is still syncing with Stripe — verify it in the editor first.";
  else if (running && grant?.endsAt) {
    state.mode = "extend";
    state.target = "admin";
    state.currentEnd = grant.endsAt;
    state.card = false;
  } else if (sub?.provider === "MANUAL" && status === "ACTIVE" && grantInForce(grant ?? { endsAt: sub.currentPeriodEnd?.toISOString() ?? null } as PlanGrant, now)) {
    state.blocked = "On a complimentary plan — change it in the subscription editor.";
  } else if (status === "TRIALING") {
    state.mode = "extend";
    if (sub?.provider === "STRIPE" && sub.externalSubId && isStripeEnabled()) {
      state.target = "stripe";
      state.currentEnd = sub.trialEndsAt?.toISOString() ?? null;
      try {
        const { stripe } = await getStripeClient();
        const live = await stripe.subscriptions.retrieve(sub.externalSubId);
        if (live.status !== "trialing") {
          state.mode = null;
          state.blocked = live.status === "active" || live.status === "past_due" ? "Already a paying subscriber" : `Stripe says the subscription is ${live.status} — sync it from Stripe first.`;
        } else if (live.trial_end) state.currentEnd = new Date(live.trial_end * 1000).toISOString();
      } catch (err) {
        state.mode = null;
        state.blocked = `Stripe could not be read: ${err instanceof Error ? err.message.slice(0, 120) : String(err)}`;
      }
      const cardless = await readCardlessRecord(organizationId).catch(() => null);
      state.card = cardless && cardless.subId === sub.externalSubId ? Boolean(cardless.cardAt) : true;
    } else {
      state.target = "local";
      state.currentEnd = sub?.trialEndsAt?.toISOString() ?? null;
      state.card = false;
    }
  } else if (PAYING.has(status) && sub?.provider !== "MANUAL") {
    state.blocked = "Already a paying subscriber";
  } else {
    // Free, a trial that ended unpaid, a cancelled subscription, a grant run out, no card ever — after one more look
    // at Stripe: a live subscription there is a subscriber whatever the row says.
    if (isStripeEnabled() && (sub?.externalCustomerId || sub?.externalSubId)) {
      try {
        const { stripe } = await getStripeClient();
        const live = await liveStripeSubscriptionsFor(stripe, sub ?? null);
        if (live.length) state.blocked = live.some((s) => s.status === "trialing") ? `Stripe holds a trial (${live[0].id}) the row doesn't show — sync it from Stripe first.` : "Already a paying subscriber";
      } catch (err) {
        // A customer of the other Stripe mode (live ↔ sandbox) holds nothing here; anything else stops the button.
        if ((err as { code?: string } | null)?.code !== "resource_missing") {
          state.blocked = `Stripe could not be read: ${err instanceof Error ? err.message.slice(0, 120) : String(err)}`;
        }
      }
    }
    if (!state.blocked) state.mode = "start";
  }
  return { state, sub, grant };
}

export async function readAdminTrialState(organizationId: string): Promise<AdminTrialState | { error: string }> {
  const r = await readState(organizationId);
  return "error" in r ? r : r.state;
}

/* ── give ─────────────────────────────────────────────────────────────── */

const giveInput = z.object({
  organizationId: z.string().min(1),
  mode: z.enum(["extend", "start"]),
  /** A preset: days past the base (the current end for extend, now for start). */
  days: z.number().int().positive().max(ADMIN_TRIAL_MAX_DAYS).optional(),
  /** Or a set end (ISO). */
  until: z.string().optional(),
  /** start: the plan's catalog slug. */
  planSlug: z.string().optional(),
  /** start on a new plan: the tools picked. */
  tools: z.array(z.string()).max(20).default([]),
  reason: z.string().trim().max(ADMIN_TRIAL_REASON_MAX, `Keep the reason to ${ADMIN_TRIAL_REASON_MAX} characters.`).default(""),
  notify: z.boolean().default(true),
  /** Made when the window opened: one change per key. */
  opKey: z.string().min(8).max(100),
  /** extend: the end the window showed. */
  expectEnd: z.string().nullable().optional(),
});
export type AdminTrialInput = z.input<typeof giveInput>;

export interface AdminTrialActor {
  id: string;
  email: string;
}

export type AdminTrialResult = { ok: true; summary: string; until: string; repeated?: boolean } | { ok: false; error: string };

const SAME_END_MS = 60 * 1000;

/** Give (start or extend) a trial. Idempotent on `opKey`. */
export async function giveAdminTrial(raw: unknown, admin: AdminTrialActor, now = new Date()): Promise<AdminTrialResult> {
  const parsed = giveInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const input = parsed.data;
  if (!input.days && !input.until) return { ok: false, error: "Pick how long, or a date." };

  // The key first: a second press with the same window gets the first answer.
  try {
    await db.syncState.create({ data: { key: opKey(input.opKey), cursor: JSON.stringify({ at: now.toISOString(), org: input.organizationId, by: admin.email, running: true }) } });
  } catch {
    const held = await db.syncState.findUnique({ where: { key: opKey(input.opKey) } }).catch(() => null);
    try {
      const r = JSON.parse(held?.cursor ?? "{}") as { result?: AdminTrialResult };
      if (r.result?.ok) return { ...r.result, repeated: true };
    } catch {
      /* fall through */
    }
    return { ok: false, error: "This change is already being applied — wait a moment and reopen the window." };
  }

  let result: AdminTrialResult;
  try {
    result = await give(input, admin, now);
  } catch (err) {
    logServerError("adminTrial.give", err, { kind: "action", organizationId: input.organizationId });
    result = { ok: false, error: "Something went wrong. Nothing was changed." };
  }
  if (result.ok) {
    await db.syncState
      .update({ where: { key: opKey(input.opKey) }, data: { cursor: JSON.stringify({ at: now.toISOString(), org: input.organizationId, by: admin.email, result }) } })
      .catch(() => {});
  } else {
    // A refusal changed nothing: the same window may try again.
    await db.syncState.deleteMany({ where: { key: opKey(input.opKey) } }).catch(() => {});
  }
  return result;
}

async function give(input: z.output<typeof giveInput>, admin: AdminTrialActor, now: Date): Promise<AdminTrialResult> {
  const { organizationId } = input;
  const read = await readState(organizationId, now);
  if ("error" in read) return { ok: false, error: read.error };
  const { state, sub, grant } = read;
  if (!state.mode) return { ok: false, error: state.blocked ?? "This account can't be given a trial." };
  if (state.mode !== input.mode) {
    return { ok: false, error: "The account changed since the window opened — close it and open Give trial again." };
  }
  const requestedUntil = input.until ? new Date(input.until) : null;
  if (requestedUntil && Number.isNaN(requestedUntil.getTime())) return { ok: false, error: "Pick a real date." };
  const reason = input.reason.trim();

  /* ── extend ── */
  if (input.mode === "extend") {
    const expect = input.expectEnd ? Date.parse(input.expectEnd) : NaN;
    const sameEnd = (was: Date | null) =>
      !Number.isFinite(expect) || !was || Math.abs(was.getTime() - expect) <= SAME_END_MS
        ? null
        : `The trial's end moved since the window opened (now ${trialDay(was)}) — close it and open Give trial again.`;
    const targetFor = (was: Date | null) => (input.days ? new Date(Math.max(was?.getTime() ?? 0, now.getTime()) + input.days * DAY_MS) : requestedUntil!);
    let from: Date | null;
    let until: Date;

    if (state.target === "admin") {
      const was = grant?.endsAt ? new Date(grant.endsAt) : null;
      from = was;
      until = targetFor(was);
      const refused = sameEnd(was) ?? adminTrialEndProblem(was ?? now, until, now);
      if (refused) return { ok: false, error: refused };
      await extendAdminGrant(organizationId, grant!, until);
    } else {
      const moved = await moveTrialEnd(
        organizationId,
        input.days ? { days: input.days } : { until: requestedUntil! },
        { trialingOnly: true, check: (was, to) => sameEnd(was) ?? adminTrialEndProblem(was ?? now, to, now) },
      );
      if (!moved.ok) return moved;
      from = moved.was;
      until = moved.until;
    }
    const days = daysBetween(from ?? now, until);
    const summary = adminTrialSummary({ mode: "extend", company: state.company, planName: state.planName, until, target: state.target, card: state.card });
    await recordPlanActivity({
      organizationId,
      actorId: admin.id,
      summary: `Trial extended to ${trialDay(until)} (+${days} days) by JobFlex support`,
      meta: { mode: "admin-trial-extend", target: state.target, plan: sub?.plan ?? null, planName: state.planName, days, from: from?.toISOString() ?? null, until: until.toISOString(), reason, notify: input.notify, actorEmail: admin.email },
    });
    if (input.notify) {
      await mailOwner(organizationId, async (base, name) => {
        const { buildAdminTrialExtended } = await import("@/lib/email/build/adminTrial");
        return buildAdminTrialExtended({ name, planName: state.planName, until, days, card: state.target === "stripe" && state.card !== false, href: `${base}/dashboard` });
      });
    }
    return { ok: true, summary, until: until.toISOString() };
  }

  /* ── start ── */
  const slug = (input.planSlug ?? "").trim().toLowerCase();
  const plan = state.plans.find((p) => p.slug === slug);
  if (!plan) return { ok: false, error: "Pick a plan." };
  const until = input.days ? new Date(now.getTime() + input.days * DAY_MS) : requestedUntil!;
  const refused = adminTrialEndProblem(now, until, now);
  if (refused) return { ok: false, error: refused };
  const picked = [...new Set(input.tools.filter(isToolId))];
  if (plan.family === "classic" && picked.length) return { ok: false, error: "Tools come with the new plans only." };
  const toolsRec = plan.family === "tools" ? toolsRecordFor(slug, picked, now, until) : null;
  const planName = plan.name.replace(/ \(Base \+ Tools\)$/, "");
  const toolNames = plan.family === "tools" ? [...new Set([...includedTools(slug), ...picked])].map((t) => toolById(t).label) : [];
  const stored = slug.toUpperCase();

  const beforeTools = toolsRec ? (await db.syncState.findUnique({ where: { key: toolsKey(organizationId) } }).catch(() => null))?.cursor ?? null : null;
  const before: RowSnapshot | null = sub
    ? {
        plan: sub.plan,
        status: sub.status,
        provider: sub.provider,
        externalSubId: sub.externalSubId,
        externalCustomerId: sub.externalCustomerId,
        stripePriceId: sub.stripePriceId,
        currentPeriodEnd: sub.currentPeriodEnd?.toISOString() ?? null,
        trialEndsAt: sub.trialEndsAt?.toISOString() ?? null,
        canceledAt: sub.canceledAt?.toISOString() ?? null,
      }
    : null;
  // An earlier admin trial that ran out left the row on its own "before": keep the oldest one.
  const prior = await readAdminTrialRecord(organizationId);
  const keepBefore = prior?.endedAt && !prior.supersededAt && before && FREE_LIKE.has(before.status) && prior.before ? prior.before : before;

  const next = {
    plan: stored,
    status: SubscriptionStatus.ACTIVE,
    provider: "MANUAL",
    externalSubId: null,
    stripePriceId: null,
    currentPeriodEnd: until,
    trialEndsAt: null,
    canceledAt: null,
  };
  await db.subscription.upsert({ where: { organizationId }, update: next, create: { organizationId, ...next } });
  const g: PlanGrant = {
    plan: stored,
    grantedAt: now.toISOString(),
    endsAt: until.toISOString(),
    fallback: "free",
    reason: reason || "Admin trial",
    actorId: admin.id,
    actorEmail: admin.email,
    replaced: null,
    noticeSentAt: null,
    trial: true,
  };
  await writePlanGrant(organizationId, g);
  await clearSyncingMark(organizationId);
  // Nothing created before this moment may write the mirror (lib/stripeSync mirrorAccepts). Written here, not through
  // recordMirrorReference: that one also stamps a complimentary company's first PAID plan (lib/compPlan
  // markCompPaidStart, which counts it in the statistics from then on) — an admin trial is not a paid plan.
  await db.syncState
    .upsert({ where: { key: mirrorSubAtKey(organizationId) }, update: { cursor: String(now.getTime()) }, create: { key: mirrorSubAtKey(organizationId), cursor: String(now.getTime()) } })
    .catch(() => {});
  if (toolsRec) await writeToolsCursor(organizationId, JSON.stringify(toolsRec));
  await writeRecord(organizationId, {
    plan: stored,
    planName,
    tools: picked,
    startedAt: now.toISOString(),
    endsAt: until.toISOString(),
    actorEmail: admin.email,
    before: keepBefore,
    beforeTools: prior?.endedAt && toolsRec ? (prior.beforeTools ?? beforeTools) : beforeTools,
    endedAt: null,
    supersededAt: null,
  });
  const days = daysBetween(now, until);
  await recordPlanActivity({
    organizationId,
    actorId: admin.id,
    summary: `Admin trial: ${planName} until ${trialDay(until)} (${days} days, no card) — given by JobFlex support`,
    meta: { mode: "admin-trial-start", target: "admin", plan: stored, planName, tools: picked, toolNames, days, from: null, until: until.toISOString(), reason, notify: input.notify, actorEmail: admin.email, before: keepBefore },
  });
  if (input.notify) {
    await mailOwner(organizationId, async (base, name) => {
      const { buildAdminTrialGiven } = await import("@/lib/email/build/adminTrial");
      return buildAdminTrialGiven({ name, planName, until, days, tools: toolNames, href: `${base}/dashboard` });
    });
  }
  return { ok: true, summary: adminTrialSummary({ mode: "start", company: state.company, planName, until }), until: until.toISOString() };
}

const FREE_LIKE = new Set<string>(FREE_STATUSES);

async function writeToolsCursor(organizationId: string, cursor: string) {
  await db.syncState.upsert({ where: { key: toolsKey(organizationId) }, update: { cursor }, create: { key: toolsKey(organizationId), cursor } });
}

/** An admin trial's end moves: the grant, the row's period end, the record, and the tries that end with it. */
async function extendAdminGrant(organizationId: string, grant: PlanGrant, until: Date) {
  const was = grant.endsAt;
  await writePlanGrant(organizationId, { ...grant, endsAt: until.toISOString(), noticeSentAt: null });
  await db.subscription.update({ where: { organizationId }, data: { currentPeriodEnd: until } });
  const rec = await readAdminTrialRecord(organizationId);
  if (rec) await writeRecord(organizationId, { ...rec, endsAt: until.toISOString() });
  if (isToolsSlug(grant.plan)) {
    const row = await db.syncState.findUnique({ where: { key: toolsKey(organizationId) } }).catch(() => null);
    if (row) {
      try {
        const tools = JSON.parse(row.cursor) as ToolsRecord;
        for (const t of Object.values(tools.tries ?? {})) if (t && t.removedAt && t.endsAt === was) t.endsAt = until.toISOString();
        await writeToolsCursor(organizationId, JSON.stringify(tools));
      } catch {
        /* the tools record is left as it is */
      }
    }
  }
}

/** The owner's letter; a failure is logged, never returned — the change itself stands. */
async function mailOwner(organizationId: string, build: (base: string, name: string | null) => Promise<Parameters<typeof import("@/lib/email/renderEmail").renderEmail>[0]>) {
  try {
    const [{ ownerContact }, { appBaseUrl }, { renderEmail }, { sendEmail }] = await Promise.all([
      import("@/lib/cardUpdate"),
      import("@/lib/appUrl"),
      import("@/lib/email/renderEmail"),
      import("@/lib/sdk/resend"),
    ]);
    const to = await ownerContact(organizationId);
    if (!to) return;
    const base = (await appBaseUrl()).replace(/\/$/, "");
    const { subject, html } = renderEmail(await build(base, to.name));
    await sendEmail({ mailClass: "transactional", to: to.email, subject, html, organizationId });
  } catch (err) {
    console.warn(`[adminTrial] owner email for ${organizationId} failed:`, err instanceof Error ? err.message : err);
  }
}

/* ── the end: letters two days out and on the day, the way back on the date ─ */

export interface AdminTrialSweep {
  scanned: number;
  soon: number;
  today: number;
  ended: number;
  superseded: number;
}

/** Hourly (/api/cron/trials) and every six hours from the grant sweep (lib/planGrant runPlanGrantExpiry): each letter
 *  is taken by its own key before it is sent, and the end runs once (the grant is gone after it). */
export async function runAdminTrialSweep(now = new Date()): Promise<AdminTrialSweep> {
  const rows = await db.syncState.findMany({ where: { key: { startsWith: "planGrant:" } } });
  const out: AdminTrialSweep = { scanned: 0, soon: 0, today: 0, ended: 0, superseded: 0 };
  for (const r of rows) {
    let grant: PlanGrant;
    try {
      grant = JSON.parse(r.cursor) as PlanGrant;
    } catch {
      continue;
    }
    if (!grant.trial) continue;
    out.scanned++;
    const organizationId = r.key.slice("planGrant:".length);
    try {
      const step = await sweepOne(organizationId, grant, now);
      if (step) out[step]++;
    } catch (err) {
      console.warn(`[adminTrial] sweep ${organizationId}:`, err instanceof Error ? err.message : err);
    }
  }
  return out;
}

/** One admin trial: superseded by a paid plan, ended, or a reminder due. */
export async function sweepOne(organizationId: string, grant: PlanGrant, now = new Date()): Promise<"soon" | "today" | "ended" | "superseded" | null> {
  const mirror = await db.subscription.findUnique({ where: { organizationId } });
  if (!mirror || mirror.provider !== "MANUAL") {
    // It subscribed: the paid plan stands (lib/planGrant's own sweep clears the grant and says so).
    const rec = await readAdminTrialRecord(organizationId);
    if (rec && !rec.supersededAt && !rec.endedAt) await writeRecord(organizationId, { ...rec, supersededAt: now.toISOString() });
    await clearPlanGrant(organizationId);
    return "superseded";
  }
  if (!grant.endsAt) return null;
  const endsAt = new Date(grant.endsAt);
  if (endsAt.getTime() <= now.getTime()) {
    await endAdminTrial(organizationId, grant, now);
    return "ended";
  }
  const left = endsAt.getTime() - now.getTime();
  const when = left <= 24 * HOUR_MS ? "today" : left <= 48 * HOUR_MS ? "soon" : null;
  if (!when) return null;
  // Taken before the send; the "today" letter stands for both when the first look is already inside the last day.
  try {
    await db.syncState.create({ data: { key: mailKey(organizationId, grant.endsAt, when), cursor: now.toISOString() } });
  } catch {
    return null;
  }
  if (when === "today") await db.syncState.create({ data: { key: mailKey(organizationId, grant.endsAt, "soon"), cursor: now.toISOString() } }).catch(() => {});
  const planName = await getPlanDisplayName(grant.plan).catch(() => grant.plan);
  await mailOwner(organizationId, async (base, name) => {
    const { buildAdminTrialReminder } = await import("@/lib/email/build/adminTrial");
    return buildAdminTrialReminder({ name, planName, endsAt, when, href: `${base}/dashboard/upgrade` });
  });
  return when;
}

/** The end date: back to the row as it was when that was a Free state, else the Free plan; the tools record as it
 *  was; the grant removed; the activity and the owner's letter. */
export async function endAdminTrial(organizationId: string, grant: PlanGrant, now = new Date()): Promise<void> {
  const rec = await readAdminTrialRecord(organizationId);
  const b = rec?.before;
  const back =
    b && FREE_LIKE.has(b.status.toUpperCase())
      ? {
          plan: b.plan,
          status: b.status,
          provider: b.provider,
          externalSubId: b.externalSubId,
          externalCustomerId: b.externalCustomerId,
          stripePriceId: b.stripePriceId,
          currentPeriodEnd: b.currentPeriodEnd ? new Date(b.currentPeriodEnd) : null,
          trialEndsAt: b.trialEndsAt ? new Date(b.trialEndsAt) : null,
          canceledAt: b.canceledAt ? new Date(b.canceledAt) : null,
        }
      : {
          plan: "FREE",
          status: SubscriptionStatus.FREE,
          provider: "MANUAL",
          externalSubId: null,
          stripePriceId: null,
          currentPeriodEnd: null,
          trialEndsAt: null,
          canceledAt: null,
        };
  await db.subscription.update({ where: { organizationId }, data: back });
  if (isToolsSlug(grant.plan)) {
    if (rec?.beforeTools) await writeToolsCursor(organizationId, rec.beforeTools);
    else await db.syncState.deleteMany({ where: { key: toolsKey(organizationId) } });
  }
  await clearPlanGrant(organizationId);
  const endedAt = new Date(grant.endsAt ?? now.toISOString());
  if (rec) await writeRecord(organizationId, { ...rec, endedAt: now.toISOString() });
  const planName = rec?.planName ?? (await getPlanDisplayName(grant.plan).catch(() => grant.plan));
  await recordPlanActivity({
    organizationId,
    actorId: null,
    summary: `Admin trial of ${planName} ended — back on the Free plan`,
    meta: { mode: "admin-trial-ended", grant, back: { status: back.status, plan: back.plan } },
  });
  try {
    await db.syncState.create({ data: { key: mailKey(organizationId, grant.endsAt ?? "", "ended"), cursor: now.toISOString() } });
  } catch {
    return;
  }
  await mailOwner(organizationId, async (base, name) => {
    const { buildAdminTrialEnded } = await import("@/lib/email/build/adminTrial");
    return buildAdminTrialEnded({ name, planName, endedAt, href: `${base}/dashboard/upgrade` });
  });
}

/* ── the ribbon's view (lib/cardlessTrial trialView) ──────────────────── */

export interface AdminTrialRibbon {
  kind: "trialing" | "ended";
  endsAt: Date;
  planName: string;
  /** "$75/mo". */
  price: string;
}

/** The admin trial as the trial ribbon draws it: running (the grant in force), or ended and still on the Free plan it
 *  went back to. Null for everyone else — one read for an account that never had one. */
export async function adminTrialRibbon(organizationId: string, now = new Date()): Promise<AdminTrialRibbon | null> {
  const rows = await db.syncState
    .findMany({ where: { key: { in: [adminTrialKey(organizationId), `planGrant:${organizationId}`] } } })
    .catch(() => []);
  const rec = parseRecord(rows.find((r) => r.key === adminTrialKey(organizationId))?.cursor);
  if (!rec || rec.supersededAt) return null;
  let grant: PlanGrant | null = null;
  try {
    const g = rows.find((r) => r.key.startsWith("planGrant:"))?.cursor;
    grant = g ? (JSON.parse(g) as PlanGrant) : null;
  } catch {
    grant = null;
  }
  const sub = await db.subscription.findUnique({ where: { organizationId }, select: { status: true, provider: true, plan: true, currentPeriodEnd: true, externalSubId: true, externalCustomerId: true } }).catch(() => null);
  if (!sub) return null;
  // Back on the Complimentary plan (lib/compPlan): the company is on that plan, not on Free — its own page says so, and
  // a "you're on Free" ribbon would contradict it.
  if (rec.endedAt && isCompOnlyRow(sub)) return null;
  const price = await priceWords(rec.plan);
  if (grant?.trial && sub.provider === "MANUAL" && sub.status === "ACTIVE") {
    const endsAt = new Date(grant.endsAt ?? rec.endsAt);
    // Past the end and the sweep not run yet: the plan has already lapsed (lib/planStatus) — say it ended.
    return { kind: endsAt.getTime() > now.getTime() ? "trialing" : "ended", endsAt, planName: rec.planName, price };
  }
  if (rec.endedAt && FREE_LIKE.has(sub.status.toUpperCase())) return { kind: "ended", endsAt: new Date(rec.endsAt), planName: rec.planName, price };
  return null;
}

async function priceWords(stored: string): Promise<string> {
  const slug = stored.toLowerCase();
  try {
    if (isToolsSlug(slug)) {
      const cat = await readToolCatalog();
      const p = cat.plans.find((x) => x.slug === slug);
      return p ? money(p.cents) : "";
    }
    const p = (await getPlanCatalog({ includeInactive: true })).find((x) => x.slug === slug);
    return p ? money(p.priceCents) : "";
  } catch {
    return "";
  }
}

/** For the admin table: the orgs whose admin trial runs now, and its end. */
export function adminTrialEndsFor(grant: PlanGrant | null | undefined, now = new Date()): string | null {
  return adminTrialRunning(grant, now) && grant?.endsAt ? grant.endsAt : null;
}

