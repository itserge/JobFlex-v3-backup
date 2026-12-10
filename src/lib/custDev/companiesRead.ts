import "server-only";
// CUSTOMER DEVELOPMENT · READING THE COMPANIES BEHIND A FIGURE (owner, 2026-12-09) — read only, on a click, from
// what JobFlex already keeps: the companies' own rows, their people, what they made and sent, the page views, the
// cancel questions, the failed payments, the support inbox, the letters JobFlex sent them, and Admin → Revenue's
// last saved read (MRR and the paid plan bills — Stripe is never asked from here). No schema change, nothing written.
//
// Which companies: the caller's ids, which the page took from lib/custDev/model `cellPick` (the table's own rule).
// What is never read out: a contractor's clients and leads — only how many, and money as sums.
import { db } from "@/lib/db";
import { signupSource } from "@/lib/traffic-live";
import { ADMIN_REASON, parseReasons, reasonLabel } from "@/lib/cancelFeedback";
import { answersSummary, parseCancelAnswers, pathShort, wantsFollowUp } from "@/lib/cancelTree";
import { madeEstimate, madeEstimateWhere } from "@/lib/adminActivityTrail";
import { screenWords } from "@/lib/trialBoardRead";
import { readSavedRevenueReport } from "@/lib/revenueSaved";
import { PAYMENTS_BOOK_KEY, parsePaymentsBook, type BookRow } from "@/lib/stripePaymentsBook";
import { REPEAT_LABEL, cardCheckOf, cardCheckWords, nameKey, ownDomain, phoneKey, signupPathOf, PATH_LABEL, type RepeatReason } from "@/lib/trialSignupFacts";
import { confirmAsked } from "@/lib/emailConfirm";
import { getPlanNamesBySlug } from "@/lib/planCatalogServer";
import { planDisplayName } from "@/lib/planCatalog";
import { orgState, type OrgFact } from "@/lib/custDev/model";
import { DAY_MS, timelineDays, timelineTotals, type CancelFacts, type CompanyRow, type CompanyTimeline, type FailedPayments, type TimelineItem } from "@/lib/custDev/companies";

const TZ = "America/Los_Angeles";
const DAY_FMT = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
export const dayOf = (t: number): string => {
  const p = Object.fromEntries(DAY_FMT.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
};

const safe = async <T>(p: Promise<T>, fallback: T): Promise<T> => {
  try {
    return await p;
  } catch {
    return fallback;
  }
};
type Grouped = { organizationId: string; _count: { _all: number } };
const countOf = (rows: readonly Grouped[]) => new Map(rows.map((r) => [r.organizationId, r._count._all]));
const minOf = (rows: ReadonlyArray<{ organizationId: string; _min: Record<string, Date | null> }>, field: string) =>
  new Map(rows.flatMap((r) => (r._min[field] ? [[r.organizationId, (r._min[field] as Date).getTime()] as const] : [])));

/** The first estimate, proposal, brief or plan: the same five sources lib/custDev/read takes `firstValueAt` from. */
const FIRST_WORDS = { proposal: "Made a proposal", roof: "Measured a roof", hvac: "Sized an HVAC system", brief: "Drafted a Smart Proposal", DECK_PLAN: "Drew a deck plan", FENCE_PLAN: "Drew a fence plan" } as const;

/* ── the saved money (Admin → Revenue's last read) ─────────────────────────────────────────────────────────────── */

async function savedMoney(): Promise<{ monthly: Map<string, { cents: number; plans: string }>; book: Map<string, BookRow[]> }> {
  const [report, bookRow] = await Promise.all([
    safe(readSavedRevenueReport(), null),
    safe(db.syncState.findUnique({ where: { key: PAYMENTS_BOOK_KEY }, select: { cursor: true } }), null),
  ]);
  const monthly = new Map((report?.customers ?? []).map((c) => [c.id, { cents: Math.round(c.monthly), plans: c.plans }]));
  const book = new Map<string, BookRow[]>();
  for (const r of parsePaymentsBook(bookRow?.cursor)?.rows ?? []) book.set(r.customer, [...(book.get(r.customer) ?? []), r]);
  return { monthly, book };
}

/* ── the list ────────────────────────────────────────────────────────────────────────────────────────────────── */

/** `allViews`: read every page view (one company's days). The list reads only the last 30 days and the last
 *  sign-in — the all-time days in the app are the page's own count (lib/custDev/read `cells.d`), filled in by the drawer. */
export async function readCellCompanies(ids: readonly string[], now = Date.now(), opts: { allViews?: boolean } = {}): Promise<CompanyRow[]> {
  if (!ids.length) return [];
  const inOrgs = { organizationId: { in: [...ids] } };
  const since30 = new Date(now - 30 * DAY_MS);
  const [orgs, names, money, proposals, sent, accepted, clients, leads, projects, roofs, hvacs, briefs, plans, made, views, sent30, accepted30, paid30, failures, cancels] = await Promise.all([
    db.organization.findMany({
      where: { id: { in: [...ids] } },
      select: {
        id: true,
        name: true,
        createdAt: true,
        utmSource: true,
        utmMedium: true,
        utmCampaign: true,
        landingIndustry: true,
        memberships: { orderBy: { createdAt: "asc" }, select: { role: true, user: { select: { name: true, email: true } } } },
        subscription: { select: { status: true, plan: true, trialEndsAt: true, canceledAt: true, createdAt: true, externalCustomerId: true } },
      },
    }),
    safe(getPlanNamesBySlug(), {} as Record<string, string>),
    savedMoney(),
    safe(db.proposal.groupBy({ by: ["organizationId"], where: inOrgs, _count: { _all: true }, _min: { createdAt: true } }), []),
    safe(db.proposal.groupBy({ by: ["organizationId"], where: { ...inOrgs, sentAt: { not: null } }, _count: { _all: true }, _min: { sentAt: true } }), []),
    safe(db.proposal.groupBy({ by: ["organizationId"], where: { ...inOrgs, acceptedAt: { not: null } }, _count: { _all: true } }), []),
    safe(db.client.groupBy({ by: ["organizationId"], where: { ...inOrgs, deletedAt: null }, _count: { _all: true } }), []),
    safe(db.lead.groupBy({ by: ["organizationId"], where: inOrgs, _count: { _all: true } }), []),
    safe(db.project.groupBy({ by: ["organizationId"], where: inOrgs, _count: { _all: true } }), []),
    safe(db.roofMeasurement.groupBy({ by: ["organizationId"], where: inOrgs, _count: { _all: true }, _min: { createdAt: true } }), []),
    safe(db.hvacEstimate.groupBy({ by: ["organizationId"], where: inOrgs, _count: { _all: true }, _min: { createdAt: true } }), []),
    safe(db.aiDraft.groupBy({ by: ["organizationId"], where: inOrgs, _count: { _all: true }, _min: { createdAt: true } }), []),
    safe(db.activityEvent.groupBy({ by: ["organizationId", "kind"], where: { ...inOrgs, kind: { in: ["DECK_PLAN", "FENCE_PLAN"] } }, _min: { createdAt: true } }), []),
    // Every other estimator's "made" sentence (lib/adminActivityTrail — the rule User activity counts by).
    safe(db.activityEvent.findMany({ where: { ...inOrgs, ...madeEstimateWhere() }, select: { organizationId: true, kind: true, summary: true }, take: 50_000 }), []),
    safe(db.pageView.findMany({ where: opts.allViews ? inOrgs : { ...inOrgs, at: { gte: since30 } }, select: { organizationId: true, at: true }, take: 400_000 }), []),
    safe(db.proposal.groupBy({ by: ["organizationId"], where: { ...inOrgs, sentAt: { gte: since30 } }, _count: { _all: true } }), []),
    safe(db.proposal.groupBy({ by: ["organizationId"], where: { ...inOrgs, acceptedAt: { gte: since30 } }, _count: { _all: true } }), []),
    safe(db.invoice.groupBy({ by: ["organizationId"], where: { ...inOrgs, paidAt: { gte: since30 } }, _count: { _all: true }, _sum: { amount: true } }), []),
    safe(db.paymentFailure.findMany({ where: { ...inOrgs, ignored: false }, orderBy: { createdAt: "desc" }, select: { organizationId: true, createdAt: true, declineCode: true, errorCode: true, recoveredAt: true, isTrialEnd: true }, take: 5000 }), []),
    safe(db.cancellationFeedback.findMany({ where: inOrgs, orderBy: { createdAt: "desc" }, select: { organizationId: true, createdAt: true, reasons: true, otherText: true, answersJson: true, wantsFollowUp: true } }), []),
  ]);

  const proposalsBy = countOf(proposals);
  const sentBy = countOf(sent);
  const acceptedBy = countOf(accepted);
  const clientsBy = countOf(clients);
  const leadsBy = countOf(leads);
  const projectsBy = countOf(projects);
  const sent30By = countOf(sent30);
  const accepted30By = countOf(accepted30);
  const firstSent = minOf(sent, "sentAt");
  const firstSources: Array<[string, Map<string, number>]> = [
    [FIRST_WORDS.proposal, minOf(proposals, "createdAt")],
    [FIRST_WORDS.roof, minOf(roofs, "createdAt")],
    [FIRST_WORDS.hvac, minOf(hvacs, "createdAt")],
    [FIRST_WORDS.brief, minOf(briefs, "createdAt")],
    [FIRST_WORDS.DECK_PLAN, new Map(plans.filter((p) => p.kind === "DECK_PLAN" && p._min.createdAt).map((p) => [p.organizationId, (p._min.createdAt as Date).getTime()]))],
    [FIRST_WORDS.FENCE_PLAN, new Map(plans.filter((p) => p.kind === "FENCE_PLAN" && p._min.createdAt).map((p) => [p.organizationId, (p._min.createdAt as Date).getTime()]))],
  ];
  const tools = new Map<string, Record<string, number>>();
  const addTool = (org: string, tool: string, n: number) => {
    const t = tools.get(org) ?? {};
    t[tool] = (t[tool] ?? 0) + n;
    tools.set(org, t);
  };
  for (const r of roofs) addTool(r.organizationId, "roof", r._count._all);
  for (const r of hvacs) addTool(r.organizationId, "hvac", r._count._all);
  for (const r of briefs) addTool(r.organizationId, "smart", r._count._all);
  for (const e of made) {
    const tool = madeEstimate(e);
    if (tool) addTool(e.organizationId, tool, 1);
  }
  const seen = new Map<string, { days: Set<string>; days30: Set<string>; last: number }>();
  for (const v of views) {
    const t = v.at.getTime();
    const e = seen.get(v.organizationId) ?? { days: new Set<string>(), days30: new Set<string>(), last: 0 };
    const d = dayOf(t);
    e.days.add(d);
    if (t >= since30.getTime()) e.days30.add(d);
    e.last = Math.max(e.last, t);
    seen.set(v.organizationId, e);
  }
  // The last sign-in from the index, whatever was read above.
  const lastBy = new Map(
    (await safe(db.pageView.groupBy({ by: ["organizationId"], where: inOrgs, _max: { at: true } }), [])).flatMap((r) => (r._max.at ? [[r.organizationId, r._max.at.getTime()] as const] : [])),
  );
  const paid30By = new Map(paid30.map((r) => [r.organizationId, { n: r._count._all, cents: Math.round((r._sum.amount ?? 0) * 100) }]));
  const failedBy = new Map<string, FailedPayments>();
  for (const f of failures) {
    if (!f.organizationId) continue;
    const cur = failedBy.get(f.organizationId);
    if (cur) cur.count += 1;
    else failedBy.set(f.organizationId, { count: 1, lastAt: f.createdAt.getTime(), code: f.declineCode ?? f.errorCode ?? null, recovered: !!f.recoveredAt, atTrialEnd: f.isTrialEnd });
  }
  const cancelBy = new Map<string, CancelFacts>();
  for (const c of cancels) if (!cancelBy.has(c.organizationId)) cancelBy.set(c.organizationId, cancelFacts(c));

  const left = orgs.filter((o) => {
    const s = (o.subscription?.status ?? "").toUpperCase();
    return !!o.subscription?.canceledAt || ["CANCELED", "EXPIRED", "TRIAL_ENDED", "UNPAID", "PAST_DUE"].includes(s);
  });
  const later = left.length ? await cameBackOf(left.map((o) => ({ id: o.id, name: o.name, createdAt: o.createdAt.getTime() }))) : new Map<string, CompanyRow["cameBack"]>();

  const rows: CompanyRow[] = orgs.map((o) => {
    const owner = o.memberships.find((m) => m.role === "OWNER")?.user ?? o.memberships[0]?.user ?? null;
    const src = signupSource({ utmSource: o.utmSource ?? "", utmMedium: o.utmMedium ?? "" });
    const firsts = firstSources.flatMap(([what, m]) => (m.has(o.id) ? [{ what, at: m.get(o.id) as number }] : [])).sort((a, b) => a.at - b.at);
    const cust = o.subscription?.externalCustomerId ?? null;
    const m = cust ? money.monthly.get(cust) : undefined;
    const bills = cust ? (money.book.get(cust) ?? []) : [];
    const paidAts = bills.map((b) => (b.paidAt ?? b.created) * 1000);
    const s = seen.get(o.id);
    return {
      id: o.id,
      name: o.name,
      owner: owner ? { name: owner.name ?? null, email: owner.email ?? null } : null,
      createdAt: o.createdAt.getTime(),
      status: o.subscription?.status ?? "FREE",
      plan: m?.plans || (o.subscription ? planDisplayName(o.subscription.plan, names) : null),
      monthlyCents: m ? m.cents : null,
      source: { label: src.label, fromAd: src.fromAd, campaign: o.utmCampaign?.trim() || null, landing: o.landingIndustry?.trim() || null },
      lastSeenAt: lastBy.get(o.id) ?? (s?.last || null),
      activeDays: opts.allViews ? (s?.days.size ?? 0) : null,
      proposals: proposalsBy.get(o.id) ?? 0,
      sent: sentBy.get(o.id) ?? 0,
      accepted: acceptedBy.get(o.id) ?? 0,
      clients: clientsBy.get(o.id) ?? 0,
      leads: leadsBy.get(o.id) ?? 0,
      projects: projectsBy.get(o.id) ?? 0,
      estimates: tools.get(o.id) ?? {},
      first: firsts[0] ?? null,
      firstSentAt: firstSent.get(o.id) ?? null,
      trialEndsAt: o.subscription?.trialEndsAt?.getTime() ?? null,
      canceledAt: o.subscription?.canceledAt?.getTime() ?? null,
      everPaid: everPaidOf(o, now),
      paid: bills.length
        ? { firstAt: Math.min(...paidAts), bills: bills.length, cents: bills.reduce((a, b) => a + b.cents, 0), refundedCents: bills.reduce((a, b) => a + b.refundedCents, 0) }
        : null,
      last30: { activeDays: s?.days30.size ?? 0, sent: sent30By.get(o.id) ?? 0, accepted: accepted30By.get(o.id) ?? 0, invoicesPaid: paid30By.get(o.id)?.n ?? 0, invoicesPaidCents: paid30By.get(o.id)?.cents ?? 0 },
      failed: failedBy.get(o.id) ?? null,
      cancel: cancelBy.get(o.id) ?? null,
      cameBack: later.get(o.id) ?? null,
    };
  });
  return rows;
}

/** orgState's own answer, from the subscription the table reads it off. */
function everPaidOf(o: { createdAt: Date; subscription: { status: string; plan: string; trialEndsAt: Date | null; canceledAt: Date | null; createdAt: Date } | null }, now: number): boolean {
  const sub = o.subscription
    ? { status: o.subscription.status, plan: o.subscription.plan, trialEndsAt: o.subscription.trialEndsAt?.getTime() ?? null, canceledAt: o.subscription.canceledAt?.getTime() ?? null, startedAt: o.subscription.createdAt.getTime() }
    : null;
  return orgState({ createdAt: o.createdAt.getTime(), sub, firstValueAt: null } as OrgFact, now).everPaid;
}

function cancelFacts(c: { createdAt: Date; reasons: string; otherText: string | null; answersJson: string | null; wantsFollowUp: boolean }): CancelFacts {
  const reasons = parseReasons(c.reasons);
  const answers = parseCancelAnswers(c.answersJson);
  return {
    at: c.createdAt.getTime(),
    branch: pathShort(answers?.path),
    summary: answers ? answersSummary(answers) : reasons.filter((r) => r !== ADMIN_REASON).map(reasonLabel).join(", "),
    text: c.otherText?.trim() || null,
    emailMe: answers ? wantsFollowUp(answers) : c.wantsFollowUp,
    byAdmin: reasons.includes(ADMIN_REASON),
  };
}

/* ── came back: a later company of the same business ─────────────────────────────────────────────────────────── */

async function cameBackOf(left: ReadonlyArray<{ id: string; name: string; createdAt: number }>): Promise<Map<string, CompanyRow["cameBack"]>> {
  const out = new Map<string, CompanyRow["cameBack"]>();
  const everyone = await safe(
    db.organization.findMany({
      orderBy: { createdAt: "asc" },
      take: 20_000,
      select: { id: true, name: true, createdAt: true, phone: true, billingEmail: true, website: true, subscription: { select: { status: true } }, memberships: { select: { userId: true, user: { select: { email: true, phone: true, smsPhone: true } } } } },
    }),
    [],
  );
  type Keys = { users: Set<string>; phones: Set<string>; domains: Set<string>; name: string | null };
  const keys = new Map<string, Keys>();
  for (const o of everyone)
    keys.set(o.id, {
      users: new Set(o.memberships.map((m) => m.userId)),
      phones: new Set([o.phone, ...o.memberships.flatMap((m) => [m.user.phone, m.user.smsPhone])].map(phoneKey).filter((x): x is string => !!x)),
      domains: new Set([o.billingEmail, o.website, ...o.memberships.map((m) => m.user.email)].map(ownDomain).filter((x): x is string => !!x)),
      name: nameKey(o.name),
    });
  const share = <T,>(a: Set<T>, b: Set<T>) => [...a].some((x) => b.has(x));
  for (const l of left) {
    const mine = keys.get(l.id);
    if (!mine) continue;
    for (const o of everyone) {
      if (o.id === l.id || o.createdAt.getTime() <= l.createdAt) continue;
      const theirs = keys.get(o.id) as Keys;
      const why: string[] = [];
      if (share(mine.users, theirs.users)) why.push("same person");
      const reasons: RepeatReason[] = [];
      if (share(mine.phones, theirs.phones)) reasons.push("phone");
      if (share(mine.domains, theirs.domains)) reasons.push("domain");
      if (mine.name && mine.name === theirs.name) reasons.push("name");
      why.push(...reasons.map((r) => REPEAT_LABEL[r]));
      if (!why.length) continue;
      out.set(l.id, { id: o.id, name: o.name, createdAt: o.createdAt.getTime(), status: o.subscription?.status ?? "FREE", why: why.join(", ") });
      break;
    }
  }
  return out;
}

/* ── one company's days ──────────────────────────────────────────────────────────────────────────────────────── */

const VIEW_LIMIT = 20_000;
const ROWS = 5000;

export async function readCompanyTimeline(orgId: string, now = Date.now()): Promise<CompanyTimeline | null> {
  const [company] = await readCellCompanies([orgId], now, { allViews: true });
  if (!company) return null;
  const org = await db.organization.findUnique({
    where: { id: orgId },
    select: {
      createdAt: true,
      subscription: { select: { status: true, plan: true, trialEndsAt: true, canceledAt: true, createdAt: true, externalCustomerId: true } },
      memberships: { orderBy: { createdAt: "asc" }, select: { role: true, user: { select: { id: true, email: true, emailVerified: true, createdAt: true, accounts: { select: { provider: true } } } } } },
    },
  });
  if (!org) return null;
  const where = { organizationId: orgId };
  const owner = (org.memberships.find((m) => m.role === "OWNER") ?? org.memberships[0])?.user ?? null;
  const emails = org.memberships.map((m) => m.user.email.trim().toLowerCase());
  const madeAt = org.createdAt.getTime();
  const { cardHoldsSince } = await import("@/lib/signupCardHold");
  const [views, clients, leads, projects, proposals, invoices, roofs, hvacs, briefs, trail, failures, cancels, trialAsks, tickets, mail, holds, phoneLogin, money] = await Promise.all([
    safe(db.pageView.findMany({ where, orderBy: { at: "asc" }, take: VIEW_LIMIT, select: { at: true, route: true } }), []),
    safe(db.client.findMany({ where, select: { createdAt: true }, take: ROWS }), []),
    safe(db.lead.findMany({ where, select: { createdAt: true }, take: ROWS }), []),
    safe(db.project.findMany({ where, select: { createdAt: true }, take: ROWS }), []),
    safe(db.proposal.findMany({ where, select: { createdAt: true, sentAt: true, acceptedAt: true, paidAt: true, total: true }, take: ROWS }), []),
    safe(db.invoice.findMany({ where, select: { createdAt: true, paidAt: true, amount: true }, take: ROWS }), []),
    safe(db.roofMeasurement.findMany({ where, select: { createdAt: true }, take: ROWS }), []),
    safe(db.hvacEstimate.findMany({ where, select: { createdAt: true }, take: ROWS }), []),
    safe(db.aiDraft.findMany({ where, select: { createdAt: true }, take: ROWS }), []),
    safe(db.activityEvent.findMany({ where: { ...where, OR: [madeEstimateWhere(), { kind: "DECK_PLAN" }] }, select: { createdAt: true, kind: true, summary: true }, take: ROWS }), []),
    safe(db.paymentFailure.findMany({ where: { ...where, ignored: false }, select: { createdAt: true, amountCents: true, declineCode: true, errorCode: true, recoveredAt: true, isTrialEnd: true } }), []),
    safe(db.cancellationFeedback.findMany({ where, select: { createdAt: true, reasons: true, otherText: true, answersJson: true, wantsFollowUp: true } }), []),
    safe(db.trialExtensionRequest.findMany({ where, select: { createdAt: true } }), []),
    safe(db.supportTicket.findMany({ where, select: { createdAt: true, subject: true, category: true, _count: { select: { messages: true } } } }), []),
    // Letters JobFlex sent to the company's own people — never a letter the company sent its clients through us.
    emails.length ? safe(db.emailLog.findMany({ where: { to: { in: emails } }, orderBy: { createdAt: "asc" }, select: { createdAt: true, subject: true, kind: true, status: true }, take: 500 }), []) : Promise.resolve([]),
    safe(cardHoldsSince(new Date(madeAt - 2 * DAY_MS)), []),
    owner ? safe(db.syncState.findFirst({ where: { key: { startsWith: "phone-login:" }, cursor: { contains: owner.id } }, select: { key: true } }), null) : Promise.resolve(null),
    savedMoney(),
  ]);

  const items: TimelineItem[] = [];
  const push = (at: Date | number | null | undefined, kind: TimelineItem["kind"], text: string, tone: TimelineItem["tone"] = "bp") => {
    if (at === null || at === undefined) return;
    items.push({ at: typeof at === "number" ? at : at.getTime(), kind, text, tone });
  };
  const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

  // The sign-up.
  const path = signupPathOf({ phoneLogin: !!phoneLogin, providers: owner?.accounts.map((a) => a.provider) ?? [] });
  const card = cardCheckWords(cardCheckOf(orgId, holds));
  const verified = owner?.emailVerified ?? null;
  const emailWords = verified ? `Email confirmed${path === "google" ? " by Google" : ""}` : confirmAsked(owner?.createdAt) ? "Email not confirmed yet" : "Email from before the confirm window — counts as confirmed";
  push(madeAt, "signup", `Signed up · ${PATH_LABEL[path]} · ${company.plan ?? "no plan"}${company.source.fromAd ? ` · from ${company.source.label} ad` : ` · ${company.source.label}`}`, "ok");
  if (card !== "No card check") push(madeAt + 1, "card", card, /declined/.test(card) ? "bad" : "mute");
  if (verified) push(verified, "email", emailWords, "ok");

  // The days they signed in, and the screens.
  const byDay = new Map<string, { at: number; n: number; screens: Map<string, number> }>();
  for (const v of views) {
    const d = dayOf(v.at.getTime());
    const e = byDay.get(d) ?? { at: v.at.getTime(), n: 0, screens: new Map<string, number>() };
    e.n += 1;
    const w = screenWords(v.route);
    e.screens.set(w, (e.screens.get(w) ?? 0) + 1);
    byDay.set(d, e);
  }
  for (const e of byDay.values()) {
    const top = [...e.screens.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([w]) => w);
    const more = e.screens.size - top.length;
    items.push({ at: e.at, kind: "seen", text: `In the app · ${e.n} ${e.n === 1 ? "screen" : "screens"}: ${top.join(", ")}${more > 0 ? ` +${more}` : ""}`, tone: "mute" });
  }

  // What they made, sent, and what came of it — counts and money only, never whose.
  for (const c of clients) push(c.createdAt, "client", "Client added");
  for (const l of leads) push(l.createdAt, "lead", "Lead added");
  for (const p of projects) push(p.createdAt, "project", "Project created");
  for (const p of proposals) {
    push(p.createdAt, "proposal", "Proposal made");
    push(p.sentAt, "sent", `Proposal sent · ${usd(Math.round(p.total * 100))}`);
    push(p.acceptedAt, "accepted", `Proposal accepted by the client · ${usd(Math.round(p.total * 100))}`, "ok");
    push(p.paidAt, "paid-by-client", `Proposal paid by the client · ${usd(Math.round(p.total * 100))}`, "ok");
  }
  for (const i of invoices) {
    push(i.createdAt, "invoice", "Invoice made");
    push(i.paidAt, "invoice-paid", `Client invoice paid · ${usd(Math.round(i.amount * 100))}`, "ok");
  }
  for (const r of roofs) push(r.createdAt, "estimate", "Roof measured");
  for (const h of hvacs) push(h.createdAt, "estimate", "HVAC sized");
  for (const b of briefs) push(b.createdAt, "estimate", "Smart Proposal drafted");
  const TOOL = { deck: "Deck estimate", fence: "Fence estimate", lawn: "Lawn estimate", kitchen: "Kitchen estimate", smart: "Smart Proposal estimate", ai: "AI proposal drafted", roof: "Roof estimate", other: "Estimate" } as Record<string, string>;
  for (const e of trail) {
    if (e.kind === "DECK_PLAN") {
      push(e.createdAt, "estimate", "Deck Studio plan drawn");
      continue;
    }
    const tool = madeEstimate(e);
    if (tool) push(e.createdAt, "estimate", TOOL[tool] ?? "Estimate");
  }

  // The plan, the money, the leaving.
  const sub = org.subscription;
  if (sub && sub.createdAt.getTime() - madeAt > 60_000) push(sub.createdAt, "plan", `Plan started · ${company.plan ?? sub.plan}`);
  if (sub?.trialEndsAt && sub.trialEndsAt.getTime() <= now) push(sub.trialEndsAt, "plan", "Trial ended", "wait");
  const bills = sub?.externalCustomerId ? (money.book.get(sub.externalCustomerId) ?? []) : [];
  for (const b of bills) push((b.paidAt ?? b.created) * 1000, "payment", `Paid JobFlex ${usd(b.cents)}${b.refundedCents ? ` · ${usd(b.refundedCents)} refunded` : ""}`, "ok");
  for (const f of failures) push(f.createdAt, "payment-failed", `Payment failed · ${usd(f.amountCents)}${f.declineCode || f.errorCode ? ` · ${f.declineCode ?? f.errorCode}` : ""}${f.isTrialEnd ? " · at the trial's end" : ""}${f.recoveredAt ? " · paid later" : ""}`, f.recoveredAt ? "wait" : "bad");
  for (const c of cancels) {
    const f = cancelFacts(c);
    push(c.createdAt, "cancel", f.byAdmin ? "Cancelled by a JobFlex admin" : `Cancelled · ${f.branch}${f.summary ? ` — ${f.summary}` : ""}${f.text ? ` · “${f.text}”` : ""}${f.emailMe ? " · asked to be emailed when it's fixed" : ""}`, "bad");
  }
  if (sub?.canceledAt && !cancels.length) push(sub.canceledAt, "plan", `Plan ended (${sub.status.toLowerCase().replace(/_/g, " ")})`, "bad");
  for (const t of trialAsks) push(t.createdAt, "trial-request", "Asked for more trial days", "wait");
  for (const t of tickets) push(t.createdAt, "ticket", `Support ticket · ${t.category} · “${t.subject.trim().slice(0, 120)}”${t._count.messages ? ` · ${t._count.messages} messages` : ""}`, "wait");
  for (const m of mail) push(m.createdAt, "mail", `JobFlex emailed them · “${m.subject.slice(0, 120)}”${m.status === "sent" ? "" : ` · ${m.status}`}`, m.status === "sent" ? "mute" : "bad");

  const totals = timelineTotals(items, [
    ["seen", "Days in the app", (it) => it.kind === "seen"],
    ["client", "Clients added", (it) => it.kind === "client"],
    ["lead", "Leads added", (it) => it.kind === "lead"],
    ["project", "Projects", (it) => it.kind === "project"],
    ["estimate", "Estimates", (it) => it.kind === "estimate"],
    ["proposal", "Proposals made", (it) => it.kind === "proposal"],
    ["sent", "Proposals sent", (it) => it.kind === "sent"],
    ["accepted", "Accepted by clients", (it) => it.kind === "accepted"],
    ["invoice-paid", "Client invoices paid", (it) => it.kind === "invoice-paid"],
    ["payment", "Payments to JobFlex", (it) => it.kind === "payment"],
    ["payment-failed", "Failed payments", (it) => it.kind === "payment-failed"],
    ["ticket", "Support tickets", (it) => it.kind === "ticket"],
    ["mail", "Emails from JobFlex", (it) => it.kind === "mail"],
  ]);
  const notes: string[] = [];
  if (views.length >= VIEW_LIMIT) notes.push(`Only the first ${VIEW_LIMIT.toLocaleString("en-US")} screens are read.`);
  if (!bills.length && company.monthlyCents === null) notes.push("No paid bills in Admin → Revenue's last saved read.");
  notes.push("Plan changes are not kept in JobFlex's own records: the plan shown is today's, the bills show what was paid when.");
  return {
    company,
    signup: { path: PATH_LABEL[path], card, email: emailWords },
    totals,
    days: timelineDays(items, madeAt, dayOf),
    links: {
      activity: owner?.email ? `/admin/activity?q=${encodeURIComponent(owner.email)}&range=all` : null,
      subscribers: `/admin/subscribers?org=${encodeURIComponent(orgId)}`,
    },
    notes,
  };
}
