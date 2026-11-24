// THE COMPLIMENTARY COMPANIES ON ADMIN → USER ACTIVITY (owner, 2026-11-23: "in the user activity at admin add the
// complimentary accounts to see what they do, and also add and show how they buy something from complimentary and
// become a paying user — but important to know that it is from a free account"). Server only; read-only.
//
// One read for the page: every company that took the free plan (its mark, ./server readCompRecords), with
//   · who it is — the company and its owner;
//   · what it did in the page's range — proposals made and sent, clients added, screens opened — and when it was last
//     seen (all time);
//   · where it stands (./journey) — still free, bought a plan and in its free days, paying, overdue, ended — with what
//     it bought and, from Stripe's last saved read (lib/revenueSaved — never a new read), what it pays a month and has
//     paid; and any instant roof report its owner bought with the same email (live money only);
//   · its steps, for the page's trail.
// The statistics still leave a company out until it buys (./stats) — this is a list of companies, not a count.
// Accounts hidden from the stats (the team's own tests) are left out, as "Working right now" leaves them out.
import "server-only";
import { db } from "@/lib/db";
import { statsHiddenIds } from "@/lib/statsHidden";
import { readSavedRevenueReport } from "@/lib/revenueSaved";
import { listPurchases } from "@/lib/roofReportShop/store";
import { TOOLS_RECORD_PREFIX } from "@/lib/toolPlans/billing";
import { isToolsSlug, parseToolsRecord, toolById, toolPlanBySlug, type ToolId } from "@/lib/toolPlans/shared";
import { readCompRecords } from "./server";
import { compJourney, compSteps, type CompJourney, type CompStep, type CompTag } from "./journey";

export interface CompActivityRow {
  orgId: string;
  company: string;
  owner: { id: string; name: string; email: string | null } | null;
  memberIds: string[];
  /** The day it took the free plan, and the day its two years end. */
  since: string;
  endsAt: string;
  journey: CompJourney;
  /** What it bought, in words ("Professional + Deck Studio"); null when nothing, or not known. */
  planWords: string | null;
  /** From Stripe's last saved read: its monthly bill and what it has paid (cents); null when the read has no row. */
  monthlyCents: number | null;
  paidCents: number | null;
  /** Instant roof reports its owner bought with the same email (live money only). */
  roof: { sales: number; reports: number; cents: number };
  /** In the page's range. */
  did: { proposals: number; sent: number; clients: number; screens: number; actions: number };
  /** Its last screen or saved action, all time. */
  lastSeen: string | null;
  steps: CompStep[];
}

export interface CompActivity {
  rows: CompActivityRow[];
  totals: { claimed: number; active: number; bought: number; paying: number; paidCents: number; roofCents: number };
  /** When Stripe's saved read was taken (what the paid figures are as of); null when there is none. */
  revenueAsOf: string | null;
  /** Each member's tag (user id → "comp" still free / "from-comp" bought), for the page's other lists. */
  userTags: Record<string, CompTag>;
  /** Each company's tag, by organization id. */
  orgTags: Record<string, CompTag>;
}

const cents$ = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const maxIso = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);
const lower = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();

/** Never throws: an unreadable database is null (the page then shows the section as not read). */
export async function readCompActivity(opts: { since: Date | null; now: number }): Promise<CompActivity | null> {
  try {
    return await read(opts);
  } catch (err) {
    console.warn("[comp-plan] activity not read:", err);
    return null;
  }
}

async function read({ since, now }: { since: Date | null; now: number }): Promise<CompActivity> {
  const [marks, hidden] = await Promise.all([readCompRecords(), statsHiddenIds().catch(() => [] as string[])]);
  const skip = new Set(hidden);
  const markedIds = [...marks.keys()].filter((id) => !skip.has(id));
  const empty: CompActivity = { rows: [], totals: { claimed: 0, active: 0, bought: 0, paying: 0, paidCents: 0, roofCents: 0 }, revenueAsOf: null, userTags: {}, orgTags: {} };
  if (!markedIds.length) return empty;

  const orgs = await db.organization.findMany({
    where: { id: { in: markedIds }, deletedAt: null },
    select: {
      id: true,
      name: true,
      subscription: { select: { plan: true, status: true, provider: true, externalSubId: true, externalCustomerId: true, trialEndsAt: true, canceledAt: true } },
      memberships: { select: { role: true, createdAt: true, user: { select: { id: true, name: true, email: true } } }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!orgs.length) return empty;
  const ids = orgs.map((o) => o.id);
  const inRange = since ? { gte: since } : undefined;

  const [made, sent, clients, screensIn, screensAll, actionsIn, actionsAll, tools, classic, revenue, purchases] = await Promise.all([
    db.proposal.groupBy({ by: ["organizationId"], where: { organizationId: { in: ids }, ...(inRange ? { createdAt: inRange } : {}) }, _count: { _all: true } }),
    db.proposal.groupBy({ by: ["organizationId"], where: { organizationId: { in: ids }, sentAt: inRange ?? { not: null } }, _count: { _all: true } }),
    db.client.groupBy({ by: ["organizationId"], where: { organizationId: { in: ids }, deletedAt: null, ...(inRange ? { createdAt: inRange } : {}) }, _count: { _all: true } }),
    db.pageView.groupBy({ by: ["organizationId"], where: { organizationId: { in: ids }, userId: { not: null }, ...(inRange ? { at: inRange } : {}) }, _count: { _all: true } }).catch(() => []),
    db.pageView.groupBy({ by: ["organizationId"], where: { organizationId: { in: ids }, userId: { not: null } }, _max: { at: true } }).catch(() => []),
    db.activityEvent.groupBy({ by: ["organizationId"], where: { organizationId: { in: ids }, actorId: { not: null }, kind: { not: "TEST" }, ...(inRange ? { createdAt: inRange } : {}) }, _count: { _all: true } }),
    db.activityEvent.groupBy({ by: ["organizationId"], where: { organizationId: { in: ids }, actorId: { not: null }, kind: { not: "TEST" } }, _max: { createdAt: true } }),
    db.syncState.findMany({ where: { key: { in: ids.map((id) => `${TOOLS_RECORD_PREFIX}${id}`) } }, select: { key: true, cursor: true } }),
    db.pricingPlan.findMany({ select: { slug: true, name: true } }).catch(() => []),
    readSavedRevenueReport().catch(() => null),
    listPurchases().catch(() => []),
  ]);
  const count = <T extends { organizationId: string; _count: { _all: number } }>(rows: T[]) => new Map(rows.map((r) => [r.organizationId, r._count._all]));
  const madeBy = count(made), sentBy = count(sent), clientsBy = count(clients), screensBy = count(screensIn), actionsBy = count(actionsIn);
  const seenBy = new Map<string, string | null>();
  for (const r of screensAll) seenBy.set(r.organizationId, r._max.at?.toISOString() ?? null);
  for (const r of actionsAll) seenBy.set(r.organizationId, maxIso(seenBy.get(r.organizationId) ?? null, r._max.createdAt?.toISOString() ?? null));
  const toolsBy = new Map(tools.map((t) => [t.key.slice(TOOLS_RECORD_PREFIX.length), parseToolsRecord(t.cursor)]));
  const classicName = new Map(classic.map((p) => [p.slug, p.name]));
  const customer = new Map((revenue?.customers ?? []).map((c) => [c.id, c]));

  // The owner's roof reports: bought with an address a member of the company signs in with.
  const orgOfEmail = new Map<string, string>();
  for (const o of orgs) for (const m of o.memberships) if (m.user.email) orgOfEmail.set(lower(m.user.email), o.id);
  const roofBy = new Map<string, Array<{ at: string; cents: number; reports: number }>>();
  for (const p of purchases) {
    if (p.mode !== "live" || !(p.cents > 0)) continue;
    const orgId = orgOfEmail.get(lower(p.email));
    if (!orgId) continue;
    roofBy.set(orgId, [...(roofBy.get(orgId) ?? []), { at: p.at, cents: p.cents, reports: p.reports }]);
  }

  const rows: CompActivityRow[] = [];
  const userTags: Record<string, CompTag> = {};
  const orgTags: Record<string, CompTag> = {};
  for (const o of orgs) {
    const mark = marks.get(o.id);
    if (!mark) continue;
    const journey = compJourney({ since: mark.since, paidAt: mark.paidAt ?? null, sub: o.subscription, now: new Date(now) });
    const sub = o.subscription;
    const paid = journey.bought && sub?.externalCustomerId ? customer.get(sub.externalCustomerId) : undefined;
    const planWords = !journey.bought || !sub ? null : paid?.plans?.trim() || namePlan(sub.plan, toolsBy.get(o.id) ?? null, classicName);
    const ownerM = o.memberships.find((m) => m.role === "OWNER") ?? o.memberships[0];
    const roof = roofBy.get(o.id) ?? [];
    const tag: CompTag = journey.bought ? "from-comp" : "comp";
    orgTags[o.id] = tag;
    for (const m of o.memberships) userTags[m.user.id] = tag;
    const monthlyCents = paid ? paid.monthly : null;
    rows.push({
      orgId: o.id,
      company: o.name,
      owner: ownerM ? { id: ownerM.user.id, name: ownerM.user.name?.trim() || ownerM.user.email?.split("@")[0] || "Owner", email: ownerM.user.email } : null,
      memberIds: o.memberships.map((m) => m.user.id),
      since: mark.since,
      endsAt: mark.endsAt,
      journey,
      planWords,
      monthlyCents,
      paidCents: paid ? paid.collected : null,
      roof: { sales: roof.length, reports: roof.reduce((n, r) => n + r.reports, 0), cents: roof.reduce((n, r) => n + r.cents, 0) },
      did: { proposals: madeBy.get(o.id) ?? 0, sent: sentBy.get(o.id) ?? 0, clients: clientsBy.get(o.id) ?? 0, screens: screensBy.get(o.id) ?? 0, actions: actionsBy.get(o.id) ?? 0 },
      lastSeen: seenBy.get(o.id) ?? null,
      steps: compSteps({ since: mark.since, journey, planWords, monthlyCents, roofBuys: roof, money: cents$ }),
    });
  }
  // The ones that bought first (newest purchase first), then the rest by when they were last seen.
  rows.sort((a, b) => {
    if (a.journey.bought !== b.journey.bought) return a.journey.bought ? -1 : 1;
    if (a.journey.bought) return (b.journey.boughtAt ?? "").localeCompare(a.journey.boughtAt ?? "");
    return (b.lastSeen ?? "").localeCompare(a.lastSeen ?? "") || b.since.localeCompare(a.since);
  });
  const totals = {
    claimed: rows.length,
    active: rows.filter((r) => r.did.screens + r.did.actions + r.did.proposals > 0).length,
    bought: rows.filter((r) => r.journey.bought).length,
    paying: rows.filter((r) => r.journey.stage === "paying" || r.journey.stage === "overdue").length,
    paidCents: rows.reduce((n, r) => n + (r.paidCents ?? 0), 0),
    roofCents: rows.reduce((n, r) => n + r.roof.cents, 0),
  };
  return { rows, totals, revenueAsOf: revenue?.asOf ?? null, userTags, orgTags };
}

/** A plan named from the rows when Stripe's read has no line for it: the new plans' size and tools, a Classic plan's
 *  catalog name, or the slug as stored. */
function namePlan(slug: string, record: ReturnType<typeof parseToolsRecord>, classic: ReadonlyMap<string, string>): string {
  if (isToolsSlug(slug)) {
    const size = toolPlanBySlug(slug)?.name ?? "A tools plan";
    const picked = record ? [...new Set([record.main, ...(Object.keys(record.lines) as ToolId[])].filter((t): t is ToolId => !!t))] : [];
    return picked.length ? `${size} + ${picked.map((t) => toolById(t).label).join(", ")}` : size;
  }
  return classic.get(slug) ?? slug;
}
