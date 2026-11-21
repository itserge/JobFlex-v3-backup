"use server";

// THE LAWN & LANDSCAPE ESTIMATOR'S SERVER SIDE (2026-10-18 — owner: "a landscaper types the client's address and
// sees how much grass to service … estimate it and keep them on a service plan"; admin preview).
//   readLawnProperty — the address → the lot, the USDA aerial photo, every pixel classed, the slope (lib/lawn/read).
//   saveLawnDraft / listLawnDrafts / loadLawnDraft / deleteLawnDraft — SyncState `lawndraft:<org>:<id>`, at most 60.
//   readLawnSettings / saveLawnSettings — the company's lawn rates, SyncState `lawnsettings:<org>`.
//   findLawnClients — the client picker.
//   convertLawnToProposal — the priced yard → a draft proposal (trade "lawn"), the yard riding along as an activity.
//   loadLawnFromProposal / updateLawnProposal — that proposal opened again in the estimator (the map with its areas,
//     or the yard typed in; the job, the ticks, the prices) and re-priced from it instead of making a second one.
//   createLawnPlan — the season's calendar → a service plan for the client (trade "lawn", billed monthly), its visits
//     kept beside it for the plan engine to book; sent to the client to accept when asked.
//   loadLawnBoard / lawnTabCounts / setLawnPlanPrice — the lawn clients (2026-11-17): who is active and paying, who hasn't said yes, who
//     owes, the one-time jobs — the estimator's "My clients".
//   lawnQuickWhere / lawnClientById — the quick estimate (no map): the state and the city's price index from an
//     address or the company's own; a client opened from My clients.
//   loadRouteWeek / startLawnPlan / scheduleLawnJob / moveLawnStop / doneLawnStop / balanceMowingDays / rainDelay — the schedule: a week's lawn visits in driving order, the yards
//     given a mowing weekday by where they are, a rained-out day pushed to the next.
import { cleanShapes } from "@/lib/lawn/shapes";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { checkPlanLimit } from "@/lib/limitsEngine";
import { PLAN_LIMIT_MESSAGE } from "@/lib/planLimits";
import { clearFilingContext, readFilingContext } from "@/lib/filingContext";
import { logActivity, TRAIL_KINDS } from "@/lib/activityLog";
import { isLimitedRole, requireOrg } from "@/lib/orgContext";
import { logServerError } from "@/lib/server-events";
import { enforceRateLimit, HOUR, RateLimitError } from "@/lib/rateLimit";
import { lawnOpenFor } from "@/lib/lawn/access";
import { readProperty, ReadError } from "@/lib/lawn/read";
import type { LawnSite } from "@/lib/lawn/site";
import { cleanLawnSettings, cleanOptions, DEFAULT_LAWN_SETTINGS, type LawnSettings, type ServiceOptions } from "@/lib/lawn/pricing";
import { toSchedule, type PlanVisit } from "@/lib/lawn/calendar";
import { writeLawnSchedule } from "@/lib/lawn/planStore";
import { balanceDays, driveMinutes, nearStart, nextWorkday, onWeekday, orderStops } from "@/lib/lawn/routes";
import { lawnClientState, type LawnClientState } from "@/lib/lawn/job";
import { atLocalHour } from "@/lib/servicePlans";
import { activatePlan, markVisitDone, sendPlan } from "@/lib/servicePlanBook";
import { DAY_MS, dayStops, jobPlace, lawnPlans, localDay, placeLawnPlan, pointOf, retimeDay, shopAt, tzOf } from "@/lib/lawn/routeServer";
import { locationIndex } from "@/lib/estimate/location-index";
import { stateFromAddress } from "@/lib/pricing/salesTax";
import { lawnConvertSchema, openLawnProposal, rewriteLawnProposal, writeLawnProposal, type LawnLinked } from "@/lib/lawn/proposalWrite";

type Gate = { ok: true; organizationId: string; userId: string; role: string } | { ok: false; error: string };

async function gate(): Promise<Gate> {
  try {
    const ctx = await requireOrg();
    if (isLimitedRole(ctx.role)) return { ok: false, error: "Yard and Lawn Works isn't open to this role." };
    // On sale since 2026-11-20: the tool on a new plan, a Classic shop's add-on, or a preview account (lib/lawn/access).
    if (!(await lawnOpenFor(ctx.user, ctx.organizationId))) return { ok: false, error: "Yard and Lawn Works isn't on your plan. Add it on the Subscription page." };
    return { ok: true, organizationId: ctx.organizationId, userId: ctx.user.id, role: String(ctx.role) };
  } catch {
    return { ok: false, error: "Sign in again to use Yard and Lawn Works." };
  }
}

const latLng = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });

/** The address (or a point, or the contractor's own lot line) → the property read. */
export async function readLawnProperty(raw: unknown): Promise<{ ok: true; site: LawnSite } | { ok: false; error: string }> {
  const g = await gate();
  if (!g.ok) return g;
  const parsed = z.object({ address: z.string().max(300).optional(), lat: z.number().optional(), lng: z.number().optional(), ring: z.array(latLng).min(3).max(400).optional() }).safeParse(raw);
  if (!parsed.success) return { ok: false, error: "That address couldn't be read." };
  try {
    await enforceRateLimit(`lawn-read:${g.organizationId}`, 80, HOUR, "property reads");
    const site = await readProperty(parsed.data);
    return { ok: true, site };
  } catch (err) {
    if (err instanceof ReadError) return { ok: false, error: err.message };
    if (err instanceof RateLimitError) return { ok: false, error: err.message };
    logServerError("lawn-read", err, { kind: "action", organizationId: g.organizationId });
    return { ok: false, error: "The aerial photo couldn't be read right now — try again in a minute." };
  }
}

/* ── Drafts ──────────────────────────────────────────────────────────────────────────────────────────────────── */

const PREFIX = "lawndraft:";
const DRAFT_MAX = 60;
const draftKey = (org: string, id: string) => `${PREFIX}${org}:${id}`;

export type LawnDraft = {
  site: LawnSite;
  options: ServiceOptions;
  /** The services ticked for the estimate. */
  picked: string[];
  clientId: string | null;
  title: string;
};
export type LawnDraftRow = { id: string; title: string; address: string; updatedAt: string; by: string | null; lawnSqft: number | null };
type StoredDraft = { v: 1; updatedAt: string; by: string | null; lawnSqft: number | null; draft: LawnDraft };

function readStored(cursor: string): StoredDraft | null {
  try {
    const o = JSON.parse(cursor) as StoredDraft;
    return o && o.v === 1 && o.draft?.site?.v === 1 ? o : null;
  } catch {
    return null;
  }
}

function cleanDraft(raw: unknown): LawnDraft | null {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  const site = o?.site as LawnSite | undefined;
  if (!site || site.v !== 1 || typeof site.labels !== "string" || !site.grid || !Array.isArray(site.lot?.ring)) return null;
  if (site.labels.length > 2_000_000) return null;
  return {
    site: { ...site, shapes: cleanShapes(site.shapes) },
    options: cleanOptions(o?.options),
    picked: Array.isArray(o?.picked) ? (o!.picked as unknown[]).filter((x): x is string => typeof x === "string" && x.length < 40).slice(0, 30) : [],
    clientId: typeof o?.clientId === "string" && o.clientId.length < 64 ? o.clientId : null,
    title: typeof o?.title === "string" ? o.title.trim().slice(0, 160) : "",
  };
}

export async function saveLawnDraft(input: { id?: string | null; draft: unknown; lawnSqft?: number | null }): Promise<{ ok: true; id: string; updatedAt: string } | { ok: false; error: string }> {
  const g = await gate();
  if (!g.ok) return g;
  const draft = cleanDraft(input.draft);
  if (!draft) return { ok: false, error: "There's nothing to save yet." };
  const id = input.id && /^[a-f0-9-]{8,40}$/i.test(input.id) ? input.id : randomUUID();
  const updatedAt = new Date().toISOString();
  const who = await db.user.findUnique({ where: { id: g.userId }, select: { name: true, email: true } }).catch(() => null);
  const body = JSON.stringify({ v: 1, updatedAt, by: who?.name ?? who?.email ?? null, lawnSqft: Number.isFinite(input.lawnSqft) ? Math.round(Number(input.lawnSqft)) : null, draft } satisfies StoredDraft);
  try {
    const key = draftKey(g.organizationId, id);
    const exists = await db.syncState.findUnique({ where: { key }, select: { key: true } });
    if (!exists) {
      const all = await db.syncState.findMany({ where: { key: { startsWith: `${PREFIX}${g.organizationId}:` } }, select: { key: true, cursor: true } });
      if (all.length >= DRAFT_MAX) {
        const oldest = all.map((r) => ({ key: r.key, at: readStored(r.cursor)?.updatedAt ?? "" })).sort((a, b) => a.at.localeCompare(b.at))[0];
        if (oldest) await db.syncState.delete({ where: { key: oldest.key } }).catch(() => {});
      }
    }
    await db.syncState.upsert({ where: { key }, create: { key, cursor: body }, update: { cursor: body } });
    return { ok: true, id, updatedAt };
  } catch (err) {
    logServerError("lawn-save", err, { kind: "action", organizationId: g.organizationId });
    return { ok: false, error: "The estimate could not be saved — it's still on this page; try again in a moment." };
  }
}

export async function listLawnDrafts(): Promise<{ ok: true; drafts: LawnDraftRow[] } | { ok: false; error: string }> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const rows = await db.syncState.findMany({ where: { key: { startsWith: `${PREFIX}${g.organizationId}:` } }, select: { key: true, cursor: true } });
    const drafts = rows
      .map((r) => {
        const s = readStored(r.cursor);
        return s ? { id: r.key.slice(`${PREFIX}${g.organizationId}:`.length), title: s.draft.title || s.draft.site.address, address: s.draft.site.address, updatedAt: s.updatedAt, by: s.by, lawnSqft: s.lawnSqft } : null;
      })
      .filter((d): d is LawnDraftRow => !!d)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return { ok: true, drafts };
  } catch (err) {
    logServerError("lawn-list", err, { kind: "action", organizationId: g.organizationId });
    return { ok: false, error: "Your lawn estimates could not be listed right now." };
  }
}

export async function loadLawnDraft(id: string): Promise<{ ok: true; id: string; draft: LawnDraft; updatedAt: string } | { ok: false; error: string }> {
  const g = await gate();
  if (!g.ok) return g;
  if (!/^[a-f0-9-]{8,40}$/i.test(id)) return { ok: false, error: "That estimate was not found." };
  const row = await db.syncState.findUnique({ where: { key: draftKey(g.organizationId, id) }, select: { cursor: true } }).catch(() => null);
  const s = row ? readStored(row.cursor) : null;
  if (!s) return { ok: false, error: "That estimate was not found." };
  return { ok: true, id, draft: s.draft, updatedAt: s.updatedAt };
}

export async function deleteLawnDraft(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const g = await gate();
  if (!g.ok) return g;
  if (!/^[a-f0-9-]{8,40}$/i.test(id)) return { ok: false, error: "That estimate was not found." };
  await db.syncState.deleteMany({ where: { key: draftKey(g.organizationId, id) } }).catch(() => {});
  return { ok: true };
}

/* ── The company's lawn rates ────────────────────────────────────────────────────────────────────────────────── */

const settingsKey = (org: string) => `lawnsettings:${org}`;

export async function readLawnSettings(): Promise<{ ok: true; settings: LawnSettings; own: boolean } | { ok: false; error: string }> {
  const g = await gate();
  if (!g.ok) return g;
  const row = await db.syncState.findUnique({ where: { key: settingsKey(g.organizationId) }, select: { cursor: true } }).catch(() => null);
  if (!row) return { ok: true, settings: { ...DEFAULT_LAWN_SETTINGS }, own: false };
  try {
    return { ok: true, settings: cleanLawnSettings(JSON.parse(row.cursor)), own: true };
  } catch {
    return { ok: true, settings: { ...DEFAULT_LAWN_SETTINGS }, own: false };
  }
}

export async function saveLawnSettings(raw: unknown): Promise<{ ok: true; settings: LawnSettings } | { ok: false; error: string }> {
  const g = await gate();
  if (!g.ok) return g;
  const settings = cleanLawnSettings(raw);
  try {
    const cursor = JSON.stringify(settings);
    await db.syncState.upsert({ where: { key: settingsKey(g.organizationId) }, create: { key: settingsKey(g.organizationId), cursor }, update: { cursor } });
    return { ok: true, settings };
  } catch (err) {
    logServerError("lawn-settings", err, { kind: "action", organizationId: g.organizationId });
    return { ok: false, error: "Your rates could not be saved — try again in a moment." };
  }
}

/* ── Clients ─────────────────────────────────────────────────────────────────────────────────────────────────── */

export type LawnClient = { id: string; name: string; email: string | null; phone: string | null; address: string | null };

export async function findLawnClients(q: string): Promise<{ ok: true; clients: LawnClient[] } | { ok: false; error: string }> {
  const g = await gate();
  if (!g.ok) return g;
  const t = q.trim().slice(0, 80);
  const select = { id: true, name: true, email: true, phone: true, address: true } as const;
  const where = t
    ? { organizationId: g.organizationId, deletedAt: null, OR: [{ name: { contains: t, mode: "insensitive" as const } }, { email: { contains: t, mode: "insensitive" as const } }, { phone: { contains: t } }, { address: { contains: t, mode: "insensitive" as const } }] }
    : { organizationId: g.organizationId, deletedAt: null };
  try {
    const rows = await db.client.findMany({ where, select, orderBy: { updatedAt: "desc" }, take: 8 });
    return { ok: true, clients: rows };
  } catch {
    // SQLite (the stand) has no case-insensitive mode.
    const rows = await db.client.findMany({ where: { organizationId: g.organizationId, deletedAt: null, ...(t ? { OR: [{ name: { contains: t } }, { email: { contains: t } }, { phone: { contains: t } }, { address: { contains: t } }] } : {}) }, select, orderBy: { updatedAt: "desc" }, take: 8 }).catch(() => []);
    return { ok: true, clients: rows };
  }
}

/** A client of this company by id — the estimator opened from My clients. */
export async function lawnClientById(id: string): Promise<{ ok: true; client: LawnClient } | { ok: false; error: string }> {
  const g = await gate();
  if (!g.ok) return g;
  const c = await db.client.findFirst({ where: { id: String(id).slice(0, 64), organizationId: g.organizationId, deletedAt: null }, select: { id: true, name: true, email: true, phone: true, address: true, city: true, state: true, zip: true } }).catch(() => null);
  if (!c) return { ok: false, error: "That client was not found." };
  return { ok: true, client: { id: c.id, name: c.name, email: c.email, phone: c.phone, address: [c.address, c.city, [c.state, c.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null } };
}

/** THE QUICK ESTIMATE'S PLACE (2026-11-17 — owner: "instead of looking into the address … just add like a manual simple
 *  estimate"): the state (for the season and the sales tax) and the city's price index from the address typed — or,
 *  with none, from the company's own address. No aerial photo, no lot: one line of text. `at` is the point, when
 *  the address is looked up, for the route days. */
export async function lawnQuickWhere(input: { address?: string | null; locate?: boolean }): Promise<{ ok: true; address: string; state: string | null; factor: number; placeName: string; at: { lat: number; lng: number } | null; own: boolean } | { ok: false; error: string }> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const typed = String(input.address ?? "").trim().slice(0, 300);
    const org = typed ? null : await db.organization.findUnique({ where: { id: g.organizationId }, select: { address: true } });
    const text = typed || org?.address?.trim() || "";
    const loc = locationIndex(text);
    const at = typed && input.locate ? await pointOf(typed) : null;
    return { ok: true, address: typed, state: stateFromAddress(text) ?? null, factor: loc.factor, placeName: loc.place ?? "", at, own: !typed };
  } catch (err) {
    logServerError("lawn-quick-where", err, { kind: "action", organizationId: g.organizationId });
    return { ok: false, error: "That address couldn't be read." };
  }
}

/* ── The proposal ────────────────────────────────────────────────────────────────────────────────────────────── */

// The line and convert schemas and the proposal itself live in lib/lawn/proposalWrite (2026-11-05), shared with the AI Operator.

export async function convertLawnToProposal(raw: unknown): Promise<{ ok: true; id: string; ref: string } | { ok: false; error: string; code?: string }> {
  const g = await gate();
  if (!g.ok) return g;
  const quota = await checkPlanLimit(g.organizationId, "proposalsCreated");
  if (!quota.allowed) return { ok: false, code: "PLAN_LIMIT_REACHED", error: PLAN_LIMIT_MESSAGE };
  const parsed = lawnConvertSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: `The estimate didn't validate — ${parsed.error.issues[0]?.path.join(".") ?? ""} ${parsed.error.issues[0]?.message ?? ""}`.trim() };
  const data = parsed.data;
  try {
    // Started from a project, a client's page or a lead, the picker recorded where this estimate files (lib/filingContext).
    const filing = await readFilingContext(g.organizationId);
    const id = await writeLawnProposal({ organizationId: g.organizationId, userId: g.userId, role: g.role }, data, filing);
    if (filing) await clearFilingContext();
    const made = await db.proposal.findUnique({ where: { id }, select: { publicId: true } }).catch(() => null);
    return { ok: true, id, ref: made ? `PRO-${made.publicId.slice(-4).toUpperCase()}` : "" };
  } catch (err) {
    logServerError("lawn-convert", err, { kind: "action", organizationId: g.organizationId });
    return { ok: false, error: "The proposal could not be saved. Try again in a moment." };
  }
}

/** A lawn proposal opened again in the estimator (2026-11-17 — owner: "when the proposal is already converted … give
 *  me the option to edit — to come back with the map and options to add like clearing or gutter"): the yard kept
 *  with it and what the estimator had picked. */
export type LawnFromProposal = { ok: true; linked: LawnLinked; site: LawnSite | null; manual: unknown; options: ServiceOptions; picked: string[] | null; client: LawnClient | null };

export async function loadLawnFromProposal(proposalId: string): Promise<LawnFromProposal | { ok: false; error: string }> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const o = await openLawnProposal(g.organizationId, String(proposalId).slice(0, 64));
    if (!o) return { ok: false, error: "That proposal was not found." };
    const plan = (o.plan && typeof o.plan === "object" ? o.plan : {}) as Record<string, unknown>;
    const s = o.site as LawnSite | null;
    const site = s && typeof s === "object" && s.v === 1 && typeof s.labels === "string" && !!s.grid && Array.isArray(s.lot?.ring) ? { ...s, shapes: cleanShapes(s.shapes) } : null;
    const manual = plan.manual && typeof plan.manual === "object" ? plan.manual : null;
    if (!site && !manual) return { ok: false, error: "This proposal has no yard kept with it — it was made outside the estimator. Measure the address again." };
    const options = cleanOptions(plan.options);
    if (o.jobType) options.jobType = o.jobType;
    const picked = Array.isArray(plan.picked) ? plan.picked.filter((x): x is string => typeof x === "string" && x.length < 40).slice(0, 30) : null;
    const c = o.linked.clientId ? await db.client.findFirst({ where: { id: o.linked.clientId, organizationId: g.organizationId, deletedAt: null }, select: { id: true, name: true, email: true, phone: true, address: true } }).catch(() => null) : null;
    return { ok: true, linked: o.linked, site, manual, options, picked, client: c };
  } catch (err) {
    logServerError("lawn-from-proposal", err, { kind: "action", organizationId: g.organizationId });
    return { ok: false, error: "The proposal could not be opened right now." };
  }
}

/** The estimator's lines put on THAT proposal again: its own lines replaced, lines added in the builder kept, a
 *  signed or paid one refused (lib/lawn/proposalWrite rewriteLawnProposal). */
export async function updateLawnProposal(raw: unknown): Promise<{ ok: true; id: string; ref: string; kept: number; seen: boolean } | { ok: false; error: string; code?: string }> {
  const g = await gate();
  if (!g.ok) return g;
  const id = raw && typeof raw === "object" ? String((raw as { proposalId?: unknown }).proposalId ?? "").slice(0, 64) : "";
  const parsed = lawnConvertSchema.safeParse(raw);
  if (!id || !parsed.success) return { ok: false, error: "The estimate didn't validate — check the lines." };
  try {
    const r = await rewriteLawnProposal({ organizationId: g.organizationId, userId: g.userId }, id, parsed.data);
    if (!r.ok) return { ok: false, error: r.error, code: r.code };
    return { ok: true, id: r.id, ref: r.ref, kept: r.kept, seen: r.seen };
  } catch (err) {
    logServerError("lawn-update", err, { kind: "action", organizationId: g.organizationId });
    return { ok: false, error: "The proposal could not be updated. Try again in a moment." };
  }
}

/* ── The service plan ────────────────────────────────────────────────────────────────────────────────────────── */

const visitSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  service: z.string().max(40),
  label: z.string().trim().min(1).max(120),
  minutes: z.number().int().min(5).max(1440),
  price: z.number().min(0).max(1_000_000),
  checklist: z.array(z.string().max(300)).max(12),
});
const planSchema = z.object({
  clientId: z.string().min(1).max(64),
  name: z.string().trim().min(2).max(80),
  description: z.string().max(600).default(""),
  address: z.string().max(300).nullable().optional(),
  monthly: z.number().min(0).max(100_000),
  visits: z.array(visitSchema).min(1).max(120),
  benefits: z.array(z.string().max(200)).max(20).default([]),
  send: z.boolean().default(false),
  /** The client already said yes: the plan starts now — no email to accept (2026-11-17). */
  start: z.boolean().default(false),
  place: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).nullable().optional(),
});

/** The season → a service plan: monthly billing at a twelfth of the season, every visit booked when it starts. */
export async function createLawnPlan(raw: unknown): Promise<{ ok: true; planId: string; sent: boolean; emailed: boolean; acceptHref: string | null; started: boolean; visits: number; weekday: number | null; why: "near" | "light" | "first" | null; near: number } | { ok: false; error: string }> {
  const g = await gate();
  if (!g.ok) return g;
  const parsed = planSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: `The plan didn't validate — ${parsed.error.issues[0]?.path.join(".") ?? ""} ${parsed.error.issues[0]?.message ?? ""}`.trim() };
  const d = parsed.data;
  try {
    const client = await db.client.findFirst({ where: { id: d.clientId, organizationId: g.organizationId, deletedAt: null }, select: { id: true, name: true } });
    if (!client) return { ok: false, error: "Pick the client first." };
    const plan = await db.servicePlan.create({
      data: {
        organizationId: g.organizationId,
        clientId: client.id,
        status: "DRAFT",
        name: d.name,
        description: d.description || null,
        trade: "lawn",
        visitsPerYear: d.visits.length,
        termMonths: 12,
        priceCents: Math.round(d.monthly * 100),
        billing: "MONTHLY",
        discountPct: 0,
        benefitsJson: JSON.stringify(d.benefits),
        priorityScheduling: true,
        waivedDiagnostic: false,
        propertyAddress: d.address?.trim() || null,
      },
    });
    // Where the yard is, for the route days: the map's own point, else (a quick estimate) the address looked up.
    const at = d.place ?? (await pointOf(d.address));
    await writeLawnSchedule(plan.id, toSchedule(d.visits as PlanVisit[], at ? { lat: at.lat, lng: at.lng, address: d.address?.trim() || null } : null));
    await logActivity({ organizationId: g.organizationId, actorId: g.userId, kind: TRAIL_KINDS.ESTIMATE, summary: `Put ${client.name} on a lawn plan — ${d.visits.length} visits, $${Math.round(d.monthly).toLocaleString("en-US")} a month`, meta: { trade: "lawn", planId: plan.id } }).catch(() => {});
    if (d.start) {
      const r = await activatePlan(plan.id, { acceptedName: "Agreed with the crew", actorId: g.userId });
      const placed = r.ok ? await placeLawnPlan(plan.id).catch(() => null) : null;
      revalidatePath("/dashboard/service-plans");
      revalidatePath("/dashboard/calendar");
      return { ok: true, planId: plan.id, sent: false, emailed: false, acceptHref: null, started: r.ok, visits: r.visits, weekday: placed?.weekday ?? null, why: placed?.why ?? null, near: placed?.near ?? 0 };
    }
    let sent = false;
    let emailed = false;
    let acceptHref: string | null = null;
    if (d.send) {
      const r = await sendPlan(plan.id, g.userId);
      sent = r.ok;
      emailed = r.emailed;
      acceptHref = r.href || null;
    }
    revalidatePath("/dashboard/service-plans");
    return { ok: true, planId: plan.id, sent, emailed, acceptHref, started: false, visits: 0, weekday: null, why: null, near: 0 };
  } catch (err) {
    logServerError("lawn-plan", err, { kind: "action", organizationId: g.organizationId });
    return { ok: false, error: "The plan could not be saved. Try again in a moment." };
  }
}

/* ── My clients ──────────────────────────────────────────────────────────────────────────────────────────────── */

// THE LAWN CLIENTS (2026-11-17 — owner: "fully adjustable client base, how many clients they have … make verbiage very
// understandable which client is active and paying"). Each lawn plan is one client in one plain state:
//   paying  — the plan is running and nothing is past due;
//   late    — the plan is running and a bill is past its due date;
//   waiting — sent, the client hasn't said yes;
//   unsent  — made, never sent;
//   stopped — canceled or run out.
// And the one-time jobs: the lawn estimates (proposals), by where they stand.
export type LawnClientRow = {
  planId: string;
  clientId: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  state: LawnClientState;
  /** Dollars a month. */
  monthly: number;
  /** Bills sent and not paid: their sum, how many, the oldest one (to mark paid) and when it was due. */
  owed: number;
  /** Of that, what is past its due date. */
  lateOwed: number;
  owedCount: number;
  oldestInvoiceId: string | null;
  oldestDue: string | null;
  nextBill: string | null;
  nextVisit: { label: string; at: string } | null;
  visitsDone: number;
  visitsTotal: number;
  sentAt: string | null;
  startedAt: string | null;
  stoppedAt: string | null;
  /** The page where the client says yes (a plan that is waiting or unsent). */
  acceptHref: string | null;
};
export type LawnJobState = "unsent" | "sent" | "seen" | "won" | "done" | "paid" | "lost";
export type LawnJobRow = { id: string; title: string; client: string | null; address: string | null; total: number; state: LawnJobState; at: string };
/** A client of the company with no lawn plan yet (2026-11-17 — owner: "it says 0 when I have clients"). */
export type LawnOtherRow = { clientId: string; name: string; phone: string | null; email: string | null; address: string | null };
export type LawnBoard = {
  clients: LawnClientRow[];
  /** The rest of the company's clients — no lawn plan yet — the 300 touched last. */
  others: LawnOtherRow[];
  jobs: LawnJobRow[];
  /** `owed` is what is past due; `billed` is what was billed and isn't due yet. */
  stats: { /** Every client of the company. */ total: number; /** Those with no lawn plan. */ noPlan: number; paying: number; monthly: number; late: number; owed: number; billed: number; waiting: number; unsent: number; stopped: number; jobsOpen: number; jobsWon: number };
  timeZone: string;
};

const JOB_STATE: Record<string, LawnJobState> = { DRAFT: "unsent", SENT: "sent", VIEWED: "seen", ACCEPTED: "won", COMPLETED: "done", PAID: "paid", DECLINED: "lost", EXPIRED: "lost" };

export async function loadLawnBoard(): Promise<{ ok: true; board: LawnBoard } | { ok: false; error: string }> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const now = new Date();
    const [org, plans, proposals] = await Promise.all([
      db.organization.findUnique({ where: { id: g.organizationId }, select: { timezone: true } }),
      db.servicePlan.findMany({
        where: { organizationId: g.organizationId, trade: "lawn" },
        orderBy: { createdAt: "desc" },
        take: 400,
        select: {
          id: true, status: true, priceCents: true, billing: true, propertyAddress: true, acceptToken: true, sentAt: true, startsAt: true, canceledAt: true, endsAt: true, nextBillingAt: true,
          client: { select: { id: true, name: true, phone: true, email: true } },
          invoices: { where: { status: "PENDING" }, orderBy: { dueDate: "asc" }, select: { id: true, amount: true, dueDate: true } },
          visits: { select: { status: true, label: true, dueAt: true, appointment: { select: { startsAt: true } } } },
        },
      }),
      db.proposal.findMany({ where: { organizationId: g.organizationId, trade: "lawn", status: { not: "ARCHIVED" } }, orderBy: { updatedAt: "desc" }, take: 80, select: { id: true, title: true, address: true, total: true, status: true, updatedAt: true, client: { select: { name: true } } } }),
    ]);
    const clients: LawnClientRow[] = [];
    for (const p of plans) {
      const state = lawnClientState(p.status, p.invoices.map((i) => i.dueDate), now);
      const ahead = p.visits.filter((v) => v.status === "SCHEDULED" && (v.appointment?.startsAt ?? v.dueAt).getTime() >= now.getTime() - 86400000).sort((a, b) => (a.appointment?.startsAt ?? a.dueAt).getTime() - (b.appointment?.startsAt ?? b.dueAt).getTime())[0];
      clients.push({
        planId: p.id,
        clientId: p.client.id,
        name: p.client.name,
        phone: p.client.phone,
        email: p.client.email,
        address: p.propertyAddress,
        state,
        monthly: Math.round(p.billing === "YEARLY" ? p.priceCents / 12 : p.priceCents) / 100,
        owed: Math.round(p.invoices.reduce((a, i) => a + i.amount, 0) * 100) / 100,
        lateOwed: Math.round(p.invoices.reduce((a, i) => a + (i.dueDate && i.dueDate.getTime() < now.getTime() ? i.amount : 0), 0) * 100) / 100,
        owedCount: p.invoices.length,
        oldestInvoiceId: p.invoices[0]?.id ?? null,
        oldestDue: p.invoices[0]?.dueDate?.toISOString() ?? null,
        nextBill: state === "paying" || state === "late" ? (p.nextBillingAt?.toISOString() ?? null) : null,
        nextVisit: ahead && (state === "paying" || state === "late") ? { label: ahead.label, at: (ahead.appointment?.startsAt ?? ahead.dueAt).toISOString() } : null,
        visitsDone: p.visits.filter((v) => v.status === "DONE").length,
        visitsTotal: p.visits.filter((v) => v.status !== "SKIPPED").length,
        sentAt: p.sentAt?.toISOString() ?? null,
        startedAt: p.startsAt?.toISOString() ?? null,
        stoppedAt: (p.canceledAt ?? (p.status === "EXPIRED" ? p.endsAt : null))?.toISOString() ?? null,
        acceptHref: state === "waiting" || state === "unsent" ? `/plan/${p.acceptToken}` : null,
      });
    }
    const order: Record<LawnClientState, number> = { late: 0, paying: 1, waiting: 2, unsent: 3, stopped: 4 };
    clients.sort((a, b) => order[a.state] - order[b.state] || a.name.localeCompare(b.name));
    const jobs: LawnJobRow[] = proposals.map((p) => ({ id: p.id, title: p.title, client: p.client?.name ?? null, address: p.address, total: p.total, state: JOB_STATE[p.status] ?? "unsent", at: p.updatedAt.toISOString() }));
    const running = clients.filter((c) => c.state === "paying" || c.state === "late");
    const onPlan = [...new Set(clients.map((c) => c.clientId))];
    const [rest, total] = await Promise.all([
      db.client.findMany({ where: { organizationId: g.organizationId, deletedAt: null, id: { notIn: onPlan } }, orderBy: { updatedAt: "desc" }, take: 300, select: { id: true, name: true, phone: true, email: true, address: true, city: true, state: true } }),
      db.client.count({ where: { organizationId: g.organizationId, deletedAt: null } }),
    ]);
    const others: LawnOtherRow[] = rest.map((c) => ({ clientId: c.id, name: c.name, phone: c.phone, email: c.email, address: [c.address, c.city, c.state].filter(Boolean).join(", ") || null }));
    return {
      ok: true,
      board: {
        clients,
        others,
        jobs,
        stats: {
          total,
          noPlan: Math.max(0, total - onPlan.length),
          paying: running.length,
          monthly: Math.round(running.reduce((a, c) => a + c.monthly, 0) * 100) / 100,
          late: clients.filter((c) => c.state === "late").length,
          owed: Math.round(running.reduce((a, c) => a + c.lateOwed, 0) * 100) / 100,
          billed: Math.round(running.reduce((a, c) => a + c.owed - c.lateOwed, 0) * 100) / 100,
          waiting: clients.filter((c) => c.state === "waiting").length,
          unsent: clients.filter((c) => c.state === "unsent").length,
          stopped: clients.filter((c) => c.state === "stopped").length,
          jobsOpen: jobs.filter((j) => j.state === "unsent" || j.state === "sent" || j.state === "seen").length,
          jobsWon: jobs.filter((j) => j.state === "won" || j.state === "done" || j.state === "paid").length,
        },
        timeZone: org?.timezone || "America/New_York",
      },
    };
  } catch (err) {
    logServerError("lawn-board", err, { kind: "action", organizationId: g.organizationId });
    return { ok: false, error: "Your lawn clients couldn't be listed right now." };
  }
}

/** A lawn client's monthly price, changed on their row ("fully adjustable client base"): the plan's price from the next
 *  bill on — bills already sent keep their amount; a plan not yet accepted is accepted at the new price. */
export async function setLawnPlanPrice(input: { planId: string; monthly: number }): Promise<{ ok: true; monthly: number } | { ok: false; error: string }> {
  const g = await gate();
  if (!g.ok) return g;
  const monthly = Math.round(Number(input.monthly) * 100) / 100;
  if (!Number.isFinite(monthly) || monthly <= 0 || monthly > 100_000) return { ok: false, error: "Type the new price a month, in dollars." };
  try {
    const plan = await db.servicePlan.findFirst({ where: { id: String(input.planId), organizationId: g.organizationId, trade: "lawn" }, select: { id: true, status: true, billing: true, priceCents: true, clientId: true, client: { select: { name: true } } } });
    if (!plan) return { ok: false, error: "That plan was not found." };
    if (plan.status === "CANCELED" || plan.status === "EXPIRED") return { ok: false, error: "That plan is stopped — start a new one from the estimator." };
    const priceCents = Math.round(monthly * 100) * (plan.billing === "YEARLY" ? 12 : 1);
    await db.servicePlan.update({ where: { id: plan.id }, data: { priceCents } });
    const was = Math.round(plan.billing === "YEARLY" ? plan.priceCents / 12 : plan.priceCents) / 100;
    await logActivity({ organizationId: g.organizationId, actorId: g.userId, kind: TRAIL_KINDS.ESTIMATE, clientId: plan.clientId, summary: `Changed ${plan.client.name}'s lawn plan from $${was.toLocaleString("en-US")} to $${monthly.toLocaleString("en-US")} a month`, meta: { trade: "lawn", planId: plan.id } }).catch(() => {});
    revalidatePath("/dashboard/service-plans");
    return { ok: true, monthly };
  } catch (err) {
    logServerError("lawn-plan-price", err, { kind: "action", organizationId: g.organizationId });
    return { ok: false, error: "The price could not be changed right now." };
  }
}

/** The numbers on the estimator's tabs: clients on a running plan, and those who haven't answered. */
export async function lawnTabCounts(): Promise<{ ok: true; clients: number; paying: number; waiting: number; monthly: number } | { ok: false; error: string }> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const rows = await db.servicePlan.findMany({ where: { organizationId: g.organizationId, trade: "lawn", status: { in: ["ACTIVE", "SENT"] } }, select: { status: true, priceCents: true, billing: true }, take: 1000 });
    const active = rows.filter((r) => r.status === "ACTIVE");
    const clients = await db.client.count({ where: { organizationId: g.organizationId, deletedAt: null } });
    return { ok: true, clients, paying: active.length, waiting: rows.length - active.length, monthly: Math.round(active.reduce((a, r) => a + (r.billing === "YEARLY" ? r.priceCents / 12 : r.priceCents), 0)) / 100 };
  } catch {
    return { ok: true, clients: 0, paying: 0, waiting: 0, monthly: 0 };
  }
}

/* ── The schedule ────────────────────────────────────────────────────────────────────────────────────────────── */

// THE SCHEDULE (route days 2026-10-18; made plain and smart 2026-11-17 — owner: "how is this work? The scheduling. Make
// it more understandable … make smart scheduling"). A week of lawn stops, day by day in driving order: the running
// plans' visits AND the one-time jobs put on a day. Beside the week: what is coming after it, who is not on the
// schedule yet (plans waiting for a yes, estimates with no day), and what each stop can do — done, another day.
// A plan that starts is given its mowing weekday by where the yard is (lib/lawn/routeServer placeLawnPlan).
export type RouteStop = {
  appointmentId: string;
  /** The plan's visit; null for a one-time job. */
  visitId: string | null;
  kind: "visit" | "job";
  proposalId: string | null;
  client: string;
  phone: string | null;
  address: string | null;
  label: string;
  minutes: number;
  startsAt: string;
  driveFromPrev: number;
  located: boolean;
};
export type RouteDay = { date: string; stops: RouteStop[]; driveMinutes: number; crewMinutes: number };
export type RouteWaiting = { planId: string; client: string; monthly: number; state: "waiting" | "unsent" };
export type RouteJob = { proposalId: string; client: string | null; title: string; address: string | null; total: number; won: boolean };
export type RouteComing = { date: string; client: string; label: string };
export type RouteWeekData = {
  days: RouteDay[];
  plans: number;
  unlocated: number;
  shop: boolean;
  timeZone: string;
  /** The day of the next lawn stop from now (YYYY-MM-DD in the company's zone), for a week with nothing in it. */
  next: string | null;
  /** The stops after the week shown. */
  coming: RouteComing[];
  /** Not on the schedule yet: plans the client hasn't said yes to, and estimates with no day. */
  waiting: RouteWaiting[];
  jobs: RouteJob[];
};

/** The week's lawn stops, day by day, each day in driving order from the shop. */
export async function loadRouteWeek(input: { weekStart: string }): Promise<({ ok: true } & RouteWeekData) | { ok: false; error: string }> {
  const g = await gate();
  if (!g.ok) return g;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.weekStart)) return { ok: false, error: "That week couldn't be read." };
  try {
    const tz = await tzOf(g.organizationId);
    const from = atLocalHour(new Date(`${input.weekStart}T00:00:00Z`), 0, tz);
    const to = new Date(from.getTime() + 7 * DAY_MS);
    const now = new Date();
    const { plans, places } = await lawnPlans(g.organizationId);
    const byPlan = new Map(plans.map((p) => [p.id, p]));
    const [{ visits, jobs }, shop, comingRows, waitingRows, openJobs] = await Promise.all([
      dayStops(g.organizationId, from, to),
      shopAt(g.organizationId),
      plans.length
        ? db.servicePlanVisit.findMany({
            where: { planId: { in: plans.map((p) => p.id) }, status: "SCHEDULED", appointment: { startsAt: { gte: now }, status: { not: "CANCELED" } } },
            orderBy: { dueAt: "asc" },
            take: 60,
            select: { planId: true, label: true, appointment: { select: { startsAt: true } } },
          })
        : Promise.resolve([]),
      db.servicePlan.findMany({ where: { organizationId: g.organizationId, trade: "lawn", status: { in: ["SENT", "DRAFT"] } }, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, status: true, priceCents: true, billing: true, client: { select: { name: true } } } }),
      db.proposal.findMany({
        where: { organizationId: g.organizationId, trade: "lawn", status: { in: ["SENT", "VIEWED", "ACCEPTED"] }, appointments: { none: { status: { in: ["SCHEDULED", "COMPLETED"] } } } },
        orderBy: { updatedAt: "desc" },
        take: 30,
        select: { id: true, title: true, address: true, total: true, status: true, client: { select: { name: true } } },
      }),
    ]);
    type Raw = { id: string; at: { lat: number; lng: number }; located: boolean; minutes: number; stop: Omit<RouteStop, "driveFromPrev" | "located"> };
    const groups = new Map<string, Raw[]>();
    const add = (day: string, r: Raw) => groups.set(day, [...(groups.get(day) ?? []), r]);
    const mins = (a: { startsAt: Date; endsAt: Date }) => Math.round((a.endsAt.getTime() - a.startsAt.getTime()) / 60000);
    for (const v of visits) {
      if (!v.appointment) continue;
      const p = byPlan.get(v.planId);
      if (!p) continue;
      const at = places.get(v.planId) ?? null;
      add(localDay(v.appointment.startsAt, tz), {
        id: v.id,
        at: at ?? { lat: 0, lng: 0 },
        located: !!at,
        minutes: mins(v.appointment),
        stop: { appointmentId: v.appointment.id, visitId: v.id, kind: "visit", proposalId: null, client: p.client.name, phone: p.client.phone, address: p.propertyAddress, label: v.label, minutes: mins(v.appointment), startsAt: v.appointment.startsAt.toISOString() },
      });
    }
    for (const j of jobs) {
      const at = j.proposal ? await jobPlace(j.proposal.id, j.proposal.address) : null;
      add(localDay(j.startsAt, tz), {
        id: j.id,
        at: at ?? { lat: 0, lng: 0 },
        located: !!at,
        minutes: mins(j),
        stop: { appointmentId: j.id, visitId: null, kind: "job", proposalId: j.proposal?.id ?? null, client: j.proposal?.client?.name ?? j.title, phone: j.proposal?.client?.phone ?? null, address: j.proposal?.address ?? null, label: j.proposal?.title ?? j.title, minutes: mins(j), startsAt: j.startsAt.toISOString() },
      });
    }
    const days: RouteDay[] = [];
    for (let i = 0; i < 7; i++) {
      const date = localDay(new Date(from.getTime() + i * DAY_MS + 12 * 3600000), tz);
      const list = groups.get(date) ?? [];
      // A shop nowhere near the day's stops (a wrong address, a yard far from home) is not the day's start.
      const base = nearStart(shop, list.filter((s) => s.located));
      const { order, driveMinutes: drive } = orderStops(base, list.filter((s) => s.located));
      const all = [...order, ...list.filter((s) => !s.located)];
      let prev = base;
      days.push({
        date,
        driveMinutes: drive,
        crewMinutes: all.reduce((a, s) => a + s.minutes, 0),
        stops: all.map((s) => {
          const d = s.located && prev ? driveMinutes(prev, s.at) : 0;
          if (s.located) prev = s.at;
          return { ...s.stop, driveFromPrev: d, located: s.located };
        }),
      });
    }
    const first = comingRows.find((v) => v.appointment);
    return {
      ok: true,
      days,
      plans: plans.length,
      unlocated: [...places.values()].filter((x) => !x).length,
      shop: !!shop,
      timeZone: tz,
      next: first?.appointment ? localDay(first.appointment.startsAt, tz) : null,
      coming: comingRows
        .filter((v) => v.appointment && v.appointment.startsAt.getTime() >= to.getTime())
        .slice(0, 8)
        .map((v) => ({ date: localDay(v.appointment!.startsAt, tz), client: byPlan.get(v.planId)?.client.name ?? "", label: v.label })),
      waiting: waitingRows.map((p) => ({ planId: p.id, client: p.client.name, monthly: Math.round(p.billing === "YEARLY" ? p.priceCents / 12 : p.priceCents) / 100, state: p.status === "SENT" ? "waiting" : "unsent" })),
      jobs: openJobs.map((p) => ({ proposalId: p.id, client: p.client?.name ?? null, title: p.title, address: p.address, total: p.total, won: p.status === "ACCEPTED" })),
    };
  } catch (err) {
    logServerError("lawn-routes", err, { kind: "action", organizationId: g.organizationId });
    return { ok: false, error: "The schedule couldn't be read right now." };
  }
}

/** The client said yes (by phone, at the door): the plan starts today, its visits land on the calendar, and its
 *  mowing day is picked by where the yard is. */
export async function startLawnPlan(input: { planId: string }): Promise<{ ok: true; visits: number; weekday: number | null; why: "near" | "light" | "first" | null; near: number } | { ok: false; error: string }> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const plan = await db.servicePlan.findFirst({ where: { id: String(input.planId), organizationId: g.organizationId, trade: "lawn" }, select: { id: true, status: true } });
    if (!plan) return { ok: false, error: "That plan was not found." };
    if (plan.status !== "DRAFT" && plan.status !== "SENT") return { ok: false, error: "That plan is already running or stopped." };
    const r = await activatePlan(plan.id, { acceptedName: "Agreed with the crew", actorId: g.userId });
    if (!r.ok) return { ok: false, error: "The plan could not be started." };
    const placed = await placeLawnPlan(plan.id).catch(() => null);
    revalidatePath("/dashboard/calendar");
    revalidatePath("/dashboard/service-plans");
    return { ok: true, visits: r.visits, weekday: placed?.weekday ?? null, why: placed?.why ?? null, near: placed?.near ?? 0 };
  } catch (err) {
    logServerError("lawn-plan-start", err, { kind: "action", organizationId: g.organizationId });
    return { ok: false, error: "The plan could not be started right now." };
  }
}

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** A one-time job (a lawn estimate) put on a day: an appointment for it, as long as its price says the crew is there,
 *  in the day's driving order. Put on a day again, it moves. */
export async function scheduleLawnJob(input: { proposalId: string; date: string }): Promise<{ ok: true; date: string; minutes: number } | { ok: false; error: string }> {
  const g = await gate();
  if (!g.ok) return g;
  if (!dateSchema.safeParse(input.date).success) return { ok: false, error: "Pick the day." };
  try {
    const p = await db.proposal.findFirst({ where: { id: String(input.proposalId), organizationId: g.organizationId, trade: "lawn" }, select: { id: true, title: true, address: true, total: true, client: { select: { name: true } }, appointments: { where: { status: "SCHEDULED" }, select: { id: true, startsAt: true } } } });
    if (!p) return { ok: false, error: "That estimate was not found." };
    const tz = await tzOf(g.organizationId);
    const row = await db.syncState.findUnique({ where: { key: settingsKey(g.organizationId) }, select: { cursor: true } }).catch(() => null);
    let rates = DEFAULT_LAWN_SETTINGS;
    try {
      if (row) rates = cleanLawnSettings(JSON.parse(row.cursor));
    } catch {
      /* the defaults */
    }
    // The crew is there as long as the price pays for: the total over the crew's hour, to the five minutes.
    const minutes = Math.max(30, Math.min(480, Math.round(((p.total / (rates.ratePerPersonHour * rates.crewSize)) * 60) / 5) * 5));
    const start = atLocalHour(new Date(`${input.date}T00:00:00Z`), 8, tz);
    const end = new Date(start.getTime() + minutes * 60000);
    const old = p.appointments[0];
    const oldDay = old ? localDay(old.startsAt, tz) : null;
    if (old) await db.appointment.update({ where: { id: old.id }, data: { startsAt: start, endsAt: end } });
    else await db.appointment.create({ data: { organizationId: g.organizationId, proposalId: p.id, createdById: g.userId, title: `Lawn job · ${p.client?.name ?? p.title}`, startsAt: start, endsAt: end, status: "SCHEDULED", notes: p.title } });
    await jobPlace(p.id, p.address);
    const [shop, { places }] = await Promise.all([shopAt(g.organizationId), lawnPlans(g.organizationId)]);
    await retimeDay(g.organizationId, input.date, tz, shop, places, 8);
    if (oldDay && oldDay !== input.date) await retimeDay(g.organizationId, oldDay, tz, shop, places, 8);
    await logActivity({ organizationId: g.organizationId, actorId: g.userId, kind: TRAIL_KINDS.ESTIMATE, proposalId: p.id, summary: `Put "${p.title}" on the lawn schedule — ${input.date}`, meta: { trade: "lawn" } }).catch(() => {});
    revalidatePath("/dashboard/calendar");
    return { ok: true, date: input.date, minutes };
  } catch (err) {
    logServerError("lawn-job-day", err, { kind: "action", organizationId: g.organizationId });
    return { ok: false, error: "The job could not be put on that day right now." };
  }
}

/** A lawn stop of this company: the appointment, with its plan visit or its estimate. */
async function lawnStop(organizationId: string, appointmentId: string) {
  const a = await db.appointment.findFirst({ where: { id: String(appointmentId), organizationId }, select: { id: true, startsAt: true, endsAt: true, status: true, planVisit: { select: { id: true, plan: { select: { trade: true } } } }, proposal: { select: { trade: true } } } });
  return a && (a.planVisit?.plan.trade === "lawn" || (!a.planVisit && a.proposal?.trade === "lawn")) ? a : null;
}

/** A stop moved to another day: same length, in that day's driving order; the day it left is put in order again. */
export async function moveLawnStop(input: { appointmentId: string; date: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const g = await gate();
  if (!g.ok) return g;
  if (!dateSchema.safeParse(input.date).success) return { ok: false, error: "Pick the day." };
  try {
    const a = await lawnStop(g.organizationId, input.appointmentId);
    if (!a || a.status !== "SCHEDULED") return { ok: false, error: "That stop was not found." };
    const tz = await tzOf(g.organizationId);
    const was = localDay(a.startsAt, tz);
    if (was === input.date) return { ok: true };
    const start = atLocalHour(new Date(`${input.date}T00:00:00Z`), 8, tz);
    await db.appointment.update({ where: { id: a.id }, data: { startsAt: start, endsAt: new Date(start.getTime() + (a.endsAt.getTime() - a.startsAt.getTime())) } });
    if (a.planVisit) await db.servicePlanVisit.update({ where: { id: a.planVisit.id }, data: { dueAt: start } });
    const [shop, { places }] = await Promise.all([shopAt(g.organizationId), lawnPlans(g.organizationId)]);
    await retimeDay(g.organizationId, input.date, tz, shop, places, 8);
    await retimeDay(g.organizationId, was, tz, shop, places, 8);
    revalidatePath("/dashboard/calendar");
    return { ok: true };
  } catch (err) {
    logServerError("lawn-stop-move", err, { kind: "action", organizationId: g.organizationId });
    return { ok: false, error: "The stop could not be moved right now." };
  }
}

/** A stop done: the plan's visit closed (its report and the client's notice follow as from the calendar), or the
 *  one-time job's appointment completed. */
export async function doneLawnStop(input: { appointmentId: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const a = await lawnStop(g.organizationId, input.appointmentId);
    if (!a) return { ok: false, error: "That stop was not found." };
    if (a.planVisit) await markVisitDone(a.planVisit.id, g.organizationId, g.userId);
    else await db.appointment.update({ where: { id: a.id }, data: { status: "COMPLETED" } });
    revalidatePath("/dashboard/calendar");
    return { ok: true };
  } catch (err) {
    logServerError("lawn-stop-done", err, { kind: "action", organizationId: g.organizationId });
    return { ok: false, error: "The stop could not be closed right now." };
  }
}

/** Every yard on the plans gets a mowing weekday by where it is — nearby yards on the same day, the days about even —
 *  and its coming mowings move to that weekday of their own week, re-timed along the route. */
export async function balanceMowingDays(input: { days?: number; startHour?: number }): Promise<{ ok: true; moved: number; perDay: Array<{ weekday: number; yards: number; minutes: number }> } | { ok: false; error: string }> {
  const g = await gate();
  if (!g.ok) return g;
  const days = Math.max(1, Math.min(6, Math.round(input.days ?? 5)));
  const startHour = Math.max(5, Math.min(11, Math.round(input.startHour ?? 8)));
  try {
    const tz = await tzOf(g.organizationId);
    const { plans, places } = await lawnPlans(g.organizationId);
    const located = plans.filter((p) => places.get(p.id));
    if (!located.length) return { ok: false, error: "No lawn plan has its property's location yet — plans made in Yard and Lawn Works carry it." };
    const now = new Date();
    const mows = await db.servicePlanVisit.findMany({ where: { planId: { in: located.map((p) => p.id) }, status: "SCHEDULED", dueAt: { gt: now }, label: { startsWith: "Mow" } }, select: { id: true, planId: true, dueAt: true, appointment: { select: { id: true, startsAt: true, endsAt: true } } } });
    const minutesOf = new Map<string, number>();
    for (const v of mows) if (v.appointment && !minutesOf.has(v.planId)) minutesOf.set(v.planId, Math.round((v.appointment.endsAt.getTime() - v.appointment.startsAt.getTime()) / 60000));
    const stops = located.map((p) => ({ id: p.id, at: places.get(p.id)!, minutes: minutesOf.get(p.id) ?? 45 }));
    // As few days as the work fills (seven hours on site and driving a day, driving about a quarter on top), never more
    // than the crew mows — six small yards are one day's route, not one a day.
    const total = stops.reduce((a, x) => a + x.minutes, 0);
    const routeDays = Math.max(1, Math.min(days, Math.ceil((total * 1.25) / 420)));
    const dayOf = balanceDays(stops, routeDays);
    const touched = new Set<string>();
    let moved = 0;
    for (const v of mows) {
      if (!v.appointment) continue;
      const weekday = (dayOf.get(v.planId) ?? 0) + 1;
      let target = onWeekday(new Date(`${localDay(v.appointment.startsAt, tz)}T00:00:00Z`), weekday);
      if (target.getTime() < now.getTime() - DAY_MS) target = new Date(target.getTime() + 7 * DAY_MS);
      const date = target.toISOString().slice(0, 10);
      const start = atLocalHour(target, startHour, tz);
      const len = v.appointment.endsAt.getTime() - v.appointment.startsAt.getTime();
      if (localDay(v.appointment.startsAt, tz) !== date) moved++;
      await db.appointment.update({ where: { id: v.appointment.id }, data: { startsAt: start, endsAt: new Date(start.getTime() + len) } });
      await db.servicePlanVisit.update({ where: { id: v.id }, data: { dueAt: start } });
      touched.add(date);
    }
    const shop = await shopAt(g.organizationId);
    for (const date of touched) await retimeDay(g.organizationId, date, tz, shop, places, startHour);
    const perDay = Array.from({ length: routeDays }, (_, i) => ({ weekday: i + 1, yards: stops.filter((s) => dayOf.get(s.id) === i).length, minutes: stops.filter((s) => dayOf.get(s.id) === i).reduce((a, s) => a + s.minutes, 0) }));
    await logActivity({ organizationId: g.organizationId, actorId: g.userId, kind: TRAIL_KINDS.ESTIMATE, summary: `Balanced the mowing days — ${located.length} yards over ${days} days, ${moved} mowings moved`, meta: { trade: "lawn" } }).catch(() => {});
    revalidatePath("/dashboard/calendar");
    return { ok: true, moved, perDay };
  } catch (err) {
    logServerError("lawn-balance", err, { kind: "action", organizationId: g.organizationId });
    return { ok: false, error: "The mowing days couldn't be balanced right now." };
  }
}

/** Rained out: the day's lawn stops — visits and one-time jobs — move to the next working day, after that day's own
 *  route. */
export async function rainDelay(input: { date: string }): Promise<{ ok: true; moved: number; to: string } | { ok: false; error: string }> {
  const g = await gate();
  if (!g.ok) return g;
  if (!dateSchema.safeParse(input.date).success) return { ok: false, error: "That day couldn't be read." };
  try {
    const tz = await tzOf(g.organizationId);
    const from = atLocalHour(new Date(`${input.date}T00:00:00Z`), 0, tz);
    const { visits, jobs } = await dayStops(g.organizationId, from, new Date(from.getTime() + DAY_MS));
    const toDay = nextWorkday(new Date(`${input.date}T00:00:00Z`));
    const to = toDay.toISOString().slice(0, 10);
    const shift = toDay.getTime() - new Date(`${input.date}T00:00:00Z`).getTime();
    let moved = 0;
    for (const v of visits) {
      if (!v.appointment) continue;
      await db.appointment.update({ where: { id: v.appointment.id }, data: { startsAt: new Date(v.appointment.startsAt.getTime() + shift), endsAt: new Date(v.appointment.endsAt.getTime() + shift) } });
      await db.servicePlanVisit.update({ where: { id: v.id }, data: { dueAt: new Date(v.appointment.startsAt.getTime() + shift) } });
      moved++;
    }
    for (const j of jobs) {
      await db.appointment.update({ where: { id: j.id }, data: { startsAt: new Date(j.startsAt.getTime() + shift), endsAt: new Date(j.endsAt.getTime() + shift) } });
      moved++;
    }
    const { places } = await lawnPlans(g.organizationId);
    await retimeDay(g.organizationId, to, tz, await shopAt(g.organizationId), places, 8);
    revalidatePath("/dashboard/calendar");
    return { ok: true, moved, to };
  } catch (err) {
    logServerError("lawn-rain", err, { kind: "action", organizationId: g.organizationId });
    return { ok: false, error: "The day couldn't be moved right now." };
  }
}
