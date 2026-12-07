// ADMIN · USER ACTIVITY — /admin/activity
//
// What each member of every workspace did — proposals created and sent,
// estimates made, and the rest of what the activity trail records — counted
// per user over a range, with the trail itself underneath and any proposal in
// it open to read. Read-only: nothing here writes; the page queries Prisma
// directly, the way /admin/referrals does (owner's ask 2026-09-18).
//
// Two sources, on purpose. The trail (ActivityEvent) is what a USER did — only
// rows with an actor count; a client opening or accepting a proposal has no
// actor and is an OUTCOME, read off the proposal's own dates.
//
// WHAT IS COUNTED FROM WHERE (2026-12-07 — owner: "the history shows what they
// do, but the summary shows accepted and 0 sent, 0 created … make sure it shows
// an accurate count"). A proposal made, sent or accepted is counted off the
// PROPOSAL'S OWN ROW AND DATES, for its owner — whatever tool made it and
// whatever that tool wrote to the trail. Until then "created" counted trail
// rows of the kind CREATED, which Deck Studio, Fence Studio and Yard and Lawn
// Works do not write: their proposals read 0. Estimates: the roof measurements
// and HVAC sizings from their own tables, and every other estimator's from the
// sentence it writes to the trail (lib/adminActivityTrail — one rule for the
// count and for the trail's Estimates tab). The trail's copy of a roof
// measurement or an HVAC sizing gives way to the table's row, so one act is
// one row; and one click that wrote hundreds of rows (a stock list brought in)
// is one row that says how many.
//
// A search (?q=, 2026-10-19 — owner: "search any client by his company name or email and look what he's doing")
// narrows the whole page to the members it finds — by name, email or company, active in the range or not — and
// weaves the screens they opened (the trial watch's page views) into their trail. Above it all, who is working in
// the app right now, refreshed every half minute.
//
// The Complimentary companies (2026-11-23, lib/compPlan/activityRead): a section of their own — what each did, and
// the ones that bought a paid plan from the free one, marked as such — a tag on their people and rows, their steps in
// the trail, and `?who=comp` to narrow the page to them.

import { requirePlatformAdmin } from "@/lib/orgContext";
import { db } from "@/lib/db";
import { findMembers, readWorkingNow, screenRuns } from "@/lib/adminActivityRead";
import { estimateSplit, estimateStep, foldBursts, madeEstimate, madeEstimateWhere } from "@/lib/adminActivityTrail";
import { readActivityInsights } from "@/lib/activityInsightsRead";
import { readCompActivity } from "@/lib/compPlan/activityRead";
import { TEAM_TZ } from "@/lib/adminTasks/teamShared";
import {
  AdminActivityContent,
  type ActivityEventDTO,
  type ActivityRange,
  type ActivityUserRow,
  type ProposalPeek,
} from "@/components/v3/admin-activity/activity-content";

const RANGES: Record<ActivityRange, number | null> = { "7": 7, "30": 30, "90": 90, all: null };
/** The start of the range, read off the clock at request time (null = all time). */
function sinceFor(range: ActivityRange): Date | null {
  const days = RANGES[range];
  return days ? new Date(Date.now() - days * 86_400_000) : null;
}
/** The trail is read newest-first up to this many rows — light, the sentences only for the rows shown — so one go
 *  is folded and a member's actions counted over the whole range; the counts above it cover the range regardless. */
const READ_LIMIT = 10_000;
/** …and after the rows of one go are folded into one, this many are shown. */
const FEED_LIMIT = 800;
const ESTIMATE_LIMIT = 200;
/** The estimates the trail holds (a deck, a fence, a lawn …) are read whole for the count, up to this many. */
const MADE_LIMIT = 10_000;
/** A searched member's screens: this many page views read, newest first. */
const VIEW_LIMIT = 1500;

export default async function AdminActivityPage({ searchParams }: { searchParams: Promise<{ range?: string; q?: string; who?: string }> }) {
  await requirePlatformAdmin();
  const sp = await searchParams;
  const range: ActivityRange = sp.range && sp.range in RANGES ? (sp.range as ActivityRange) : "30";
  const since = sinceFor(range);
  const inRange = since ? { gte: since } : undefined;
  const at = (field: "createdAt" | "sentAt" | "acceptedAt") =>
    inRange ? { [field]: inRange } : field === "createdAt" ? {} : { [field]: { not: null } };
  // eslint-disable-next-line react-hooks/purity -- one read per request: the clock the trail's "4m ago" and "working now" are drawn from
  const now = Date.now();

  // A search narrows every count and the trail to the members it finds.
  const q = (sp.q ?? "").trim().slice(0, 80);
  // The Complimentary companies (2026-11-23 — owner: "add the complimentary accounts to see what they do … and show
  // how they buy something … and become a paying user — important to know that it is from a free account"): their
  // own section, a tag on each of their people and rows, and their steps in the trail. `?who=comp` narrows the whole
  // page to their people the way a search does (a search wins over it).
  const compOnly = sp.who === "comp" && q.length < 2;
  const compP = readCompActivity({ since, now });
  // The analyst (2026-10-28): what members do across every workspace, read beside the rest; a search narrows the
  // page to people, so it steps aside then. A failed read leaves the page without it, never without the trail.
  const insightsP = q.length >= 2 || compOnly ? Promise.resolve(null) : readActivityInsights(since, now, TEAM_TZ).catch(() => null);
  const [found, working, comp] = await Promise.all([q.length >= 2 ? findMembers(q) : Promise.resolve(null), readWorkingNow(now).catch(() => []), compP]);
  const compMembers = compOnly ? [...new Set((comp?.rows ?? []).flatMap((r) => r.memberIds))] : null;
  const foundIds = found?.map((u) => u.id) ?? compMembers;
  const who = foundIds ? { in: foundIds } : { not: null };
  const tagOfUser = (id: string | null | undefined) => (id ? (comp?.userTags[id] ?? null) : null);
  const tagOfOrg = (id: string | null | undefined) => (id ? (comp?.orgTags[id] ?? null) : null);

  // Rows a user is behind. The notification self-test is the one kind that
  // is nobody's work.
  const userEvents = { actorId: who, kind: { not: "TEST" }, ...at("createdAt") };

  const [events, edits, allWork, madeByOwner, sentByOwner, acceptedByOwner, unsentByOwner, madeRows, roofRows, hvacRows, roofByUser, hvacByUser, views] = await Promise.all([
    // The trail, light: no sentence yet. The sentences of the rows shown, and the proposals they are about, are read
    // once each after the fold (below).
    db.activityEvent.findMany({
      where: userEvents,
      orderBy: { createdAt: "desc" },
      take: READ_LIMIT,
      select: { id: true, kind: true, createdAt: true, actorId: true, organizationId: true, proposalId: true, leadId: true, clientId: true },
    }),
    db.activityEvent.groupBy({ by: ["actorId"], where: { ...userEvents, proposalId: { not: null }, kind: "EDITED" }, _count: { _all: true } }),
    db.activityEvent.groupBy({ by: ["actorId"], where: userEvents, _count: { _all: true }, _max: { createdAt: true } }),
    // A proposal made, sent, accepted: its own row and dates, for its owner — every tool that makes one counts.
    db.proposal.groupBy({ by: ["ownerId"], where: { ownerId: who, ...at("createdAt") }, _count: { _all: true } }),
    db.proposal.groupBy({ by: ["ownerId"], where: { ownerId: who, ...at("sentAt") }, _count: { _all: true }, _sum: { total: true } }),
    db.proposal.groupBy({ by: ["ownerId"], where: { ownerId: who, ...at("acceptedAt") }, _count: { _all: true }, _sum: { total: true } }),
    // …and the ones accepted that JobFlex never sent (the client signed on a link the member shared themselves).
    db.proposal.groupBy({ by: ["ownerId"], where: { ownerId: who, ...at("acceptedAt"), sentAt: null }, _count: { _all: true } }),
    // The estimates the trail holds — a deck, a fence, a lawn, a kitchen, a Smart Proposal priced — over the whole range.
    db.activityEvent.findMany({ where: { ...userEvents, ...madeEstimateWhere() }, orderBy: { createdAt: "desc" }, take: MADE_LIMIT, select: { actorId: true, kind: true, summary: true } }),
    db.roofMeasurement.findMany({
      where: { createdById: who, ...at("createdAt") },
      orderBy: { createdAt: "desc" },
      take: ESTIMATE_LIMIT,
      select: { id: true, createdById: true, createdAt: true, address: true, city: true, state: true, squares: true, predominantPitch: true, organizationId: true },
    }),
    db.hvacEstimate.findMany({
      where: { ...(foundIds ? { createdById: { in: foundIds } } : {}), ...at("createdAt") },
      orderBy: { createdAt: "desc" },
      take: ESTIMATE_LIMIT,
      select: { id: true, createdById: true, createdAt: true, address: true, state: true, sizedTons: true, status: true, subtotal: true, proposalId: true, organizationId: true },
    }),
    db.roofMeasurement.groupBy({ by: ["createdById"], where: { createdById: who, ...at("createdAt") }, _count: { _all: true } }),
    db.hvacEstimate.groupBy({ by: ["createdById"], where: { ...(foundIds ? { createdById: { in: foundIds } } : {}), ...at("createdAt") }, _count: { _all: true } }),
    // The screens a searched member opened — what they've been doing in the app, not only what they saved.
    foundIds?.length
      ? db.pageView
          .findMany({ where: { userId: { in: foundIds }, ...(inRange ? { at: inRange } : {}) }, orderBy: { at: "desc" }, take: VIEW_LIMIT, select: { userId: true, organizationId: true, route: true, at: true } })
          .catch(() => [])
      : Promise.resolve([]),
  ]);
  const runs = screenRuns(views);

  // Everyone the range touched, in one sweep — including members whose only
  // work was an estimate, and owners whose proposals were accepted.
  const userIds = new Set<string>();
  for (const e of events) if (e.actorId) userIds.add(e.actorId);
  for (const g of allWork) if (g.actorId) userIds.add(g.actorId);
  for (const g of madeByOwner) if (g.ownerId) userIds.add(g.ownerId);
  for (const g of sentByOwner) if (g.ownerId) userIds.add(g.ownerId);
  for (const r of madeRows) if (r.actorId) userIds.add(r.actorId);
  for (const g of acceptedByOwner) if (g.ownerId) userIds.add(g.ownerId);
  for (const g of roofByUser) if (g.createdById) userIds.add(g.createdById);
  for (const g of hvacByUser) userIds.add(g.createdById);
  // Everyone a search found, whether or not they did anything in the range.
  for (const id of foundIds ?? []) userIds.add(id);
  const orgIds = new Set<string>();
  for (const r of roofRows) orgIds.add(r.organizationId);
  for (const h of hvacRows) orgIds.add(h.organizationId);
  for (const r of runs) orgIds.add(r.organizationId);
  for (const e of events) orgIds.add(e.organizationId);

  // The trail's copy of a roof measurement or an HVAC sizing names the table's row it is about (in its meta). Such a
  // row is an estimator's with no proposal on it: their sentences and metas are read to tell.
  const looseEstimateIds = events.filter((e) => e.kind === "ESTIMATE" && !e.proposalId).map((e) => e.id);
  const [users, orgs, looseEstimates] = await Promise.all([
    userIds.size
      ? db.user.findMany({
          where: { id: { in: [...userIds] } },
          select: {
            id: true,
            name: true,
            email: true,
            createdAt: true,
            memberships: { select: { role: true, organization: { select: { id: true, name: true } } }, take: 3 },
          },
        })
      : [],
    orgIds.size ? db.organization.findMany({ where: { id: { in: [...orgIds] } }, select: { id: true, name: true } }) : [],
    looseEstimateIds.length ? db.activityEvent.findMany({ where: { id: { in: looseEstimateIds } }, select: { id: true, summary: true, meta: true } }).catch(() => []) : [],
  ]);
  const orgName = new Map(orgs.map((o) => [o.id, o.name]));
  const userById = new Map(users.map((u) => [u.id, u]));

  // ── per-user counts, over the whole range ──
  type Acc = Omit<ActivityUserRow, "id" | "name" | "email" | "orgName" | "role" | "memberSince">;
  const acc = new Map<string, Acc>();
  const rowFor = (id: string): Acc => {
    let a = acc.get(id);
    if (!a) {
      a = { created: 0, sent: 0, edited: 0, actions: 0, lastActive: null, sentValue: 0, accepted: 0, acceptedValue: 0, acceptedUnsent: 0, estimates: 0, estimateSplit: "" };
      acc.set(id, a);
    }
    return a;
  };
  // The estimates each member made, by estimator: the two tables, and the trail's sentences.
  const madeBy = new Map<string, Record<string, number>>();
  const made = (id: string, trade: string, n = 1) => {
    rowFor(id);
    const m = madeBy.get(id) ?? {};
    m[trade] = (m[trade] ?? 0) + n;
    madeBy.set(id, m);
  };
  for (const g of madeByOwner) if (g.ownerId) rowFor(g.ownerId).created += g._count._all;
  for (const g of edits) if (g.actorId) rowFor(g.actorId).edited += g._count._all;
  // ONE GO, ONE ACTION (lib/adminActivityTrail foldBursts): a stock list brought in wrote a row an item — hundreds
  // of them in a few minutes — and read as hundreds of actions. A member's actions are the trail's rows with each go
  // counted once. Where the range holds more rows than were read, the ones not read count a row each.
  const folded = foldBursts(events.map((e) => ({ id: e.id, at: e.createdAt.toISOString(), kind: e.kind, actorId: e.actorId, orgId: e.organizationId, proposalId: e.proposalId, leadId: e.leadId, clientId: e.clientId })));
  const readBy = new Map<string, number>();
  const goesBy = new Map<string, number>();
  for (const e of events) if (e.actorId) readBy.set(e.actorId, (readBy.get(e.actorId) ?? 0) + 1);
  for (const e of folded) if (e.actorId) goesBy.set(e.actorId, (goesBy.get(e.actorId) ?? 0) + 1);
  for (const g of allWork) {
    if (!g.actorId) continue;
    const a = rowFor(g.actorId);
    a.actions += (goesBy.get(g.actorId) ?? 0) + Math.max(0, g._count._all - (readBy.get(g.actorId) ?? 0));
    const last = g._max.createdAt;
    if (last && (!a.lastActive || last.toISOString() > a.lastActive)) a.lastActive = last.toISOString();
  }
  for (const g of sentByOwner) {
    if (!g.ownerId) continue;
    const a = rowFor(g.ownerId);
    a.sent += g._count._all;
    a.sentValue += g._sum.total ?? 0;
  }
  for (const g of unsentByOwner) if (g.ownerId) rowFor(g.ownerId).acceptedUnsent += g._count._all;
  for (const g of acceptedByOwner) {
    if (!g.ownerId) continue;
    const a = rowFor(g.ownerId);
    a.accepted += g._count._all;
    a.acceptedValue += g._sum.total ?? 0;
  }
  for (const g of roofByUser) if (g.createdById) made(g.createdById, "roof", g._count._all);
  for (const g of hvacByUser) made(g.createdById, "hvac", g._count._all);
  for (const r of madeRows) {
    const trade = r.actorId ? madeEstimate(r) : null;
    if (r.actorId && trade) made(r.actorId, trade);
  }
  for (const [id, m] of madeBy) {
    const a = rowFor(id);
    a.estimates = Object.values(m).reduce((n, c) => n + c, 0);
    a.estimateSplit = estimateSplit(m);
  }
  // An estimate is activity too: a member who only measured still shows a last-active time.
  for (const r of roofRows) {
    if (!r.createdById) continue;
    const a = rowFor(r.createdById);
    const iso = r.createdAt.toISOString();
    if (!a.lastActive || iso > a.lastActive) a.lastActive = iso;
  }
  for (const h of hvacRows) {
    const a = rowFor(h.createdById);
    const iso = h.createdAt.toISOString();
    if (!a.lastActive || iso > a.lastActive) a.lastActive = iso;
  }
  // A searched member is listed even with nothing in the range; a screen opened is "last seen" too.
  for (const id of foundIds ?? []) rowFor(id);
  for (const r of runs) {
    const a = rowFor(r.userId);
    if (!a.lastActive || r.at > a.lastActive) a.lastActive = r.at;
  }

  const userRows: ActivityUserRow[] = [...acc.entries()].map(([id, a]) => {
    const u = userById.get(id);
    const m = u?.memberships[0];
    return {
      id,
      name: u?.name?.trim() || u?.email || "Former member",
      email: u?.email ?? null,
      orgName: m?.organization.name ?? null,
      role: m?.role ?? null,
      memberSince: u ? u.createdAt.toISOString() : null,
      comp: tagOfUser(id),
      ...a,
    };
  });

  // ── the trail, with estimates woven in ──
  // ONE ACT, ONE ROW: the trail's copy of a roof measurement or an HVAC sizing that the tables hold here steps aside
  // for the table's own row (woven in below, with its figures).
  const roofIds = new Set(roofRows.map((r) => r.id));
  const hvacIds = new Set(hvacRows.map((h) => h.id));
  const twins = new Set<string>();
  for (const t of looseEstimates) {
    if (estimateStep(t.summary) !== "tabled") continue;
    try {
      const m = t.meta ? (JSON.parse(t.meta) as { measurementId?: unknown; estimateId?: unknown }) : {};
      if ((typeof m.measurementId === "string" && roofIds.has(m.measurementId)) || (typeof m.estimateId === "string" && hvacIds.has(m.estimateId))) twins.add(t.id);
    } catch {
      /* meta that does not read: the row stays */
    }
  }
  // ONE GO, ONE ROW: the newest rows of the fold, with their sentences read now.
  const shownRows = folded.filter((e) => !twins.has(e.id)).slice(0, FEED_LIMIT);
  const sentences = shownRows.length
    ? await db.activityEvent.findMany({ where: { id: { in: shownRows.map((e) => e.id) } }, select: { id: true, summary: true } }).catch(() => [])
    : [];
  const sentenceOf = new Map(sentences.map((r) => [r.id, r.summary]));
  const feed: ActivityEventDTO[] = shownRows.map((e) => {
    const u = e.actorId ? userById.get(e.actorId) : undefined;
    return {
      id: e.id,
      at: e.at,
      kind: e.kind,
      summary: sentenceOf.get(e.id) ?? "",
      actorId: e.actorId,
      actorName: u?.name?.trim() || u?.email || "Former member",
      orgName: orgName.get(e.orgId) ?? "—",
      comp: tagOfOrg(e.orgId),
      proposalId: e.proposalId,
      leadId: e.leadId,
      clientId: e.clientId,
      more: e.more,
      since: e.since,
    };
  });
  for (const r of roofRows) {
    if (!r.createdById) continue;
    const u = userById.get(r.createdById);
    const where = [r.address, r.city, r.state].filter(Boolean).join(", ") || "an address";
    const figs = [r.squares != null ? `${r.squares.toFixed(1)} squares` : null, r.predominantPitch ? `${r.predominantPitch} pitch` : null].filter(Boolean).join(" · ");
    feed.push({
      id: `roof:${r.id}`,
      at: r.createdAt.toISOString(),
      kind: "ESTIMATE_ROOF",
      summary: `Measured the roof at ${where}${figs ? ` — ${figs}` : ""}`,
      actorId: r.createdById,
      actorName: u?.name?.trim() || u?.email || "Former member",
      orgName: orgName.get(r.organizationId) ?? "—",
      comp: tagOfOrg(r.organizationId),
      proposalId: null,
      leadId: null,
      clientId: null,
    });
  }
  for (const h of hvacRows) {
    const u = userById.get(h.createdById);
    const where = [h.address, h.state].filter(Boolean).join(", ") || "an address";
    const figs = [h.sizedTons != null ? `${h.sizedTons} tons` : null, h.status === "converted" ? "converted to a proposal" : null].filter(Boolean).join(" · ");
    feed.push({
      id: `hvac:${h.id}`,
      at: h.createdAt.toISOString(),
      kind: "ESTIMATE_HVAC",
      summary: `Sized the HVAC replacement at ${where}${figs ? ` — ${figs}` : ""}`,
      actorId: h.createdById,
      actorName: u?.name?.trim() || u?.email || "Former member",
      orgName: orgName.get(h.organizationId) ?? "—",
      comp: tagOfOrg(h.organizationId),
      proposalId: h.proposalId,
      leadId: null,
      clientId: null,
    });
  }
  for (const r of runs) {
    const u = userById.get(r.userId);
    feed.push({
      id: `view:${r.userId}:${r.at}`,
      at: r.at,
      kind: "SCREEN",
      summary: `On ${r.screen}${r.views > 1 ? ` · ${r.views} views` : ""}`,
      actorId: r.userId,
      actorName: u?.name?.trim() || u?.email || "Former member",
      orgName: orgName.get(r.organizationId) ?? "—",
      comp: tagOfOrg(r.organizationId),
      proposalId: null,
      leadId: null,
      clientId: null,
    });
  }
  // A Complimentary company's steps — took the free plan, bought a plan, first charged, ended, bought a roof report —
  // each in the range, said as the company's owner's (a search: only the owners it found).
  const sinceIso = since?.toISOString() ?? "";
  const foundSet = foundIds ? new Set(foundIds) : null;
  for (const r of comp?.rows ?? []) {
    if (!r.owner || (foundSet && !foundSet.has(r.owner.id))) continue;
    for (const s of r.steps) {
      if (s.at < sinceIso || Date.parse(s.at) > now) continue;
      feed.push({
        id: `comp:${r.orgId}:${s.kind}:${s.at}`,
        at: s.at,
        kind: s.kind,
        summary: s.summary,
        actorId: r.owner.id,
        actorName: r.owner.name,
        orgName: r.company,
        comp: r.journey.bought ? "from-comp" : "comp",
        proposalId: null,
        leadId: null,
        clientId: null,
      });
    }
  }
  feed.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));

  // The proposals the trail's rows are about, each read once — to show on the row and to open in place.
  const peekIds = [...new Set(feed.map((e) => e.proposalId).filter((id): id is string => !!id))];
  const peekRows = peekIds.length
    ? await db.proposal.findMany({
        where: { id: { in: peekIds } },
        select: {
          id: true,
          title: true,
          status: true,
          address: true,
          subtotal: true,
          discountTotal: true,
          taxTotal: true,
          total: true,
          currency: true,
          createdAt: true,
          sentAt: true,
          viewedAt: true,
          viewCount: true,
          acceptedAt: true,
          declinedAt: true,
          paidAt: true,
          client: { select: { name: true } },
          owner: { select: { name: true, email: true } },
          organization: { select: { name: true } },
          lineItems: { select: { name: true, quantity: true, unitPrice: true, total: true }, orderBy: { position: "asc" }, take: 40 },
        },
      })
    : [];
  const proposals: Record<string, ProposalPeek> = {};
  for (const p of peekRows) {
    proposals[p.id] = {
      id: p.id,
      title: p.title,
      status: p.status,
      address: p.address,
      clientName: p.client?.name ?? null,
      ownerName: p.owner?.name?.trim() || p.owner?.email || null,
      orgName: p.organization.name,
      subtotal: p.subtotal,
      discountTotal: p.discountTotal,
      taxTotal: p.taxTotal,
      total: p.total,
      currency: p.currency,
      createdAt: p.createdAt.toISOString(),
      sentAt: p.sentAt?.toISOString() ?? null,
      viewedAt: p.viewedAt?.toISOString() ?? null,
      viewCount: p.viewCount,
      acceptedAt: p.acceptedAt?.toISOString() ?? null,
      declinedAt: p.declinedAt?.toISOString() ?? null,
      paidAt: p.paidAt?.toISOString() ?? null,
      lineItems: p.lineItems.map((li) => ({ name: li.name, quantity: li.quantity, unitPrice: li.unitPrice, total: li.total })),
    };
  }

  const totals = {
    activeUsers: userRows.filter((r) => r.actions + r.estimates + r.created > 0).length,
    created: userRows.reduce((n, r) => n + r.created, 0),
    sent: userRows.reduce((n, r) => n + r.sent, 0),
    accepted: userRows.reduce((n, r) => n + r.accepted, 0),
    acceptedValue: userRows.reduce((n, r) => n + r.acceptedValue, 0),
    estimates: userRows.reduce((n, r) => n + r.estimates, 0),
    feedTruncated: events.length >= READ_LIMIT || folded.length - twins.size > FEED_LIMIT || madeRows.length >= MADE_LIMIT || roofRows.length >= ESTIMATE_LIMIT || hvacRows.length >= ESTIMATE_LIMIT || views.length >= VIEW_LIMIT,
  };

  const insights = await insightsP;
  return (
    <AdminActivityContent
      range={range}
      users={userRows}
      feed={feed}
      proposals={proposals}
      totals={totals}
      now={now}
      q={q}
      found={found ? found.length : null}
      working={working}
      insights={insights}
      comp={q.length >= 2 ? null : comp}
      compOnly={compOnly ? (compMembers?.length ?? 0) : null}
    />
  );
}
