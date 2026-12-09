import "server-only";
// THE INVESTOR PAGE'S DATA (owner, 2026-10-06) — what is kept, and the one
// read that builds the report for the admin page, the shared link and the
// PDF alike. Nothing new in the schema: three SyncState rows.
//
//   adSpend          the ad budget, a list of days — typed in by hand until
//                    Meta's API token arrives (then a cron writes the same
//                    rows with source "meta" and the hand entries stay);
//   investorSettings the start day, the daily budget, how far the chart looks,
//                    and the shared links (each its token and switch) — no share of
//                    trials that pay: that is measured (2026-10-24);
//
// The accounts come from the same rows the signups list reads (since the ad
// launch, hidden accounts out, lib/statsHidden), priced the same way (lib/
// trialProjectionRead); the visitors from the live map's totals; what was
// collected from Stripe (lib/investorPayments).
import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { countedOrgs, statsHiddenIds } from "@/lib/statsHidden";
// The complimentary plan (lib/compPlan, 2026-11-19): a company that only ever held it took no trial — it is no row of
// the sign-ups list, no trial in "how each trial ended"; the day it starts a paid plan it counts like any other.
import { COMP_ONLY_ORG } from "@/lib/compPlan/shared";
import { compCountedFrom, signupAt, signupsBetween } from "@/lib/compPlan/stats";
import { signupState, type SignupState } from "@/lib/traffic-live";
import { TRAFFIC_SINCE, TRAFFIC_SINCE_MS, TRAFFIC_TZ } from "@/lib/traffic-visitor";
import { fetchInvestorVisitors } from "@/lib/traffic-server";
import { valueSignups } from "@/lib/trialProjectionRead";
import { isToolsSlug } from "@/lib/toolPlans/shared";
import { investorFigures, splitApart, launchDay, daysBetween, RETRY_DAYS, PLATFORMS, PLATFORM_LABEL, spendPeriods, addDays, type InvestorFigures, type ModelSettings, type PolicySpan, type SpendDay, type SpendPlatform, type SpendPeriod, type TrialCohort, type EndedTrial, type SubscriptionAverage } from "@/lib/investorModel";
import { cardlessKey } from "@/lib/trialState";
import { readTrialPolicyHistory, signupTrialState } from "@/lib/trialPolicyServer";
import { readSubscriptionPayments } from "@/lib/investorPayments";
import { readSubscribersData, type SubscribersData } from "@/lib/subscribersRead";
import { computeMetrics } from "@/components/v3/admin-subscribers/billing-metrics";
import { billedOutside, outsideStart, payingCustomers, type RecurringInput } from "@/lib/investorRecurring";
import { isYearly, yearlySummary } from "@/lib/yearlyPlans";
import { readInvestorUsage, type InvestorUsage } from "@/lib/investorUsage";
import { oneTimeFromReports, type OneTimeSales } from "@/lib/investorOneTime";
import { listPurchases } from "@/lib/roofReportShop/store";

export const AD_SPEND_KEY = "adSpend";
export const INVESTOR_SETTINGS_KEY = "investorSettings";
/** When Meta's figures were last read, and how it went (lib/metaAdSpend). */
export const META_SPEND_STATUS_KEY = "metaAdSpendStatus";
/** Meta's own figures by day and by campaign, the last read (lib/metaAdSpend). */
export const META_INSIGHTS_KEY = "metaInsights";

// The platform list lives in the pure model so the client page can list it.
export { PLATFORMS, PLATFORM_LABEL, type SpendPlatform } from "@/lib/investorModel";

export interface AdSpendEntry {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  platform: SpendPlatform;
  cents: number;
  source: "manual" | "meta";
  note?: string;
  by?: string | null;
  at: string;
}

export interface InvestorSettings extends ModelSettings {
  /** The day the first campaign went live (owner, 2026-10-06: "count only what
   *  happened after that"); null = the live map's start, TRAFFIC_SINCE. */
  sinceDate: string | null;
  /** The day JobFlex launched (owner, 2026-10-24: "add the days count after JobFlex launched"); null = the start day. */
  launchDate: string | null;
  /** The shared links (owner, 2026-11-04: "create two or three … send them to people"): each stays live until it is
   *  closed on its own; "Make a new link" adds one and closes none. Newest first; closed ones are kept so the readers
   *  who came through them can still be told apart. */
  links: InvestorLink[];
  /** The newest live link — read from `links`, never set (the page head, the PDF, the film's tabs). */
  linkToken: string | null;
  /** Any link live. */
  linkEnabled: boolean;
  /** The newest live link's making time. */
  linkMadeAt: string | null;
  /** Each reader waits for an admin's yes before the figures open (owner, 2026-10-20). On unless switched off. */
  approveReaders: boolean;
}

export interface InvestorLink {
  token: string;
  /** When it was made — the readers who came through it carry this (lib/investorVisitors linkMadeAt). */
  madeAt: string;
  enabled: boolean;
}

export const DEFAULT_SETTINGS: InvestorSettings = { horizonDays: 180, trialDays: 7, dailyBudgetCents: null, budgetFrom: null, sinceDate: null, launchDate: null, links: [], linkToken: null, linkEnabled: false, linkMadeAt: null, approveReaders: true };
/** Kept links, live and closed together; past it the oldest closed ones go first. */
const MAX_LINKS = 40;
const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;
const MAX_ENTRIES = 3000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const parse = <T,>(text: string | null | undefined): T | null => {
  try {
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    return null;
  }
};
async function readKey(key: string): Promise<string | null> {
  try {
    return (await db.syncState.findUnique({ where: { key }, select: { cursor: true } }))?.cursor ?? null;
  } catch {
    return null;
  }
}
async function writeKey(key: string, value: unknown): Promise<void> {
  const cursor = JSON.stringify(value);
  await db.syncState.upsert({ where: { key }, create: { key, cursor }, update: { cursor } });
}

/* ── ad spend ─────────────────────────────────────────────────────────── */

export function cleanEntries(raw: unknown): AdSpendEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: AdSpendEntry[] = [];
  for (const e of raw) {
    const r = (e && typeof e === "object" ? e : {}) as Record<string, unknown>;
    const date = typeof r.date === "string" && DATE.test(r.date) ? r.date : null;
    const cents = typeof r.cents === "number" && Number.isFinite(r.cents) ? Math.round(r.cents) : NaN;
    if (!date || !Number.isFinite(cents) || cents < 0 || typeof r.id !== "string") continue;
    out.push({
      id: r.id.slice(0, 40),
      date,
      platform: (PLATFORMS as readonly string[]).includes(String(r.platform)) ? (r.platform as SpendPlatform) : "other",
      cents,
      source: r.source === "meta" ? "meta" : "manual",
      note: typeof r.note === "string" ? r.note.slice(0, 120) : undefined,
      by: typeof r.by === "string" ? r.by : null,
      at: typeof r.at === "string" ? r.at : new Date(0).toISOString(),
    });
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(0, MAX_ENTRIES);
}

export async function readAdSpend(): Promise<AdSpendEntry[]> {
  return cleanEntries(parse(await readKey(AD_SPEND_KEY)));
}

export interface AddSpendInput {
  from: string;
  to: string;
  perDayCents: number;
  platform: SpendPlatform;
  note?: string;
}

/** One entry per day from `from` to `to` (366 days at most), replacing hand entries of the same platform on those days. */
export async function addAdSpend(input: AddSpendInput, by: string | null): Promise<AdSpendEntry[]> {
  const days: string[] = [];
  for (let d = input.from; d <= input.to && days.length < 366; d = new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)) days.push(d);
  const now = new Date().toISOString();
  const fresh: AdSpendEntry[] = days.map((date) => ({ id: `${date}-${input.platform}-${randomBytes(3).toString("hex")}`, date, platform: input.platform, cents: Math.round(input.perDayCents), source: "manual", note: input.note?.trim() || undefined, by, at: now }));
  const have = await readAdSpend();
  const replaced = new Set(days);
  // A hand-typed day replaces whatever that platform had on it — Meta's own figure too, on purpose.
  const kept = have.filter((e) => !(e.platform === input.platform && replaced.has(e.date)));
  const next = cleanEntries([...kept, ...fresh]);
  await writeKey(AD_SPEND_KEY, next);
  return next;
}

/** Meta's own spend per day (lib/metaAdSpend): on those days the Meta figure
 *  replaces anything Meta had, typed or read earlier; other platforms stay. */
export async function writeMetaSpend(days: Array<{ date: string; cents: number }>): Promise<AdSpendEntry[]> {
  const now = new Date().toISOString();
  const clean = days.filter((d) => DATE.test(d.date) && Number.isFinite(d.cents) && d.cents >= 0);
  const replaced = new Set(clean.map((d) => d.date));
  const fresh: AdSpendEntry[] = clean.map((d) => ({ id: `${d.date}-meta-api`, date: d.date, platform: "meta", cents: Math.round(d.cents), source: "meta", by: null, at: now }));
  const kept = (await readAdSpend()).filter((e) => !(e.platform === "meta" && replaced.has(e.date)));
  const next = cleanEntries([...kept, ...fresh]);
  await writeKey(AD_SPEND_KEY, next);
  return next;
}

export interface MetaSpendStatus { lastPulledAt: string | null; lastError: string | null; daysPulled: number }
export interface MetaDay { date: string; spendCents: number; impressions: number; clicks: number; reach: number }
export interface MetaCampaign { id: string; name: string; spendCents: number; impressions: number; clicks: number; reach: number }
/** THE GIVEAWAY'S OWN ADS (lib/metaAdSpend; lib/compPlan/shared isCompCampaignName): the campaigns that sell the
 *  complimentary plan and what they spent a day — already taken OUT of `days`, `campaigns` and the spend entries. */
export interface MetaApartDay { date: string; spendCents: number; impressions: number; clicks: number }
export interface MetaApart { campaigns: MetaCampaign[]; days: MetaApartDay[] }
export interface MetaInsights { at: string; since: string; until: string; /** The campaign totals' first day (the investors' start day when inside the window). */ campaignsSince: string; days: MetaDay[]; campaigns: MetaCampaign[]; apart?: MetaApart }
const n0 = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : 0);
export function cleanInsights(raw: unknown): MetaInsights | null {
  const r = (raw && typeof raw === "object" ? raw : null) as Record<string, unknown> | null;
  if (!r || typeof r.at !== "string") return null;
  const days = Array.isArray(r.days) ? r.days.map((d) => d as Record<string, unknown>).filter((d) => typeof d.date === "string" && DATE.test(d.date)).map((d) => ({ date: d.date as string, spendCents: n0(d.spendCents), impressions: n0(d.impressions), clicks: n0(d.clicks), reach: n0(d.reach) })) : [];
  const campaigns = Array.isArray(r.campaigns) ? r.campaigns.map((c) => c as Record<string, unknown>).filter((c) => typeof c.id === "string").map((c) => ({ id: String(c.id).slice(0, 40), name: typeof c.name === "string" ? c.name.slice(0, 120) : "", spendCents: n0(c.spendCents), impressions: n0(c.impressions), clicks: n0(c.clicks), reach: n0(c.reach) })) : [];
  const since = typeof r.since === "string" ? r.since : "";
  const campaignOf = (c: Record<string, unknown>) => ({ id: String(c.id).slice(0, 40), name: typeof c.name === "string" ? c.name.slice(0, 120) : "", spendCents: n0(c.spendCents), impressions: n0(c.impressions), clicks: n0(c.clicks), reach: n0(c.reach) });
  const ap = (r.apart && typeof r.apart === "object" ? r.apart : null) as Record<string, unknown> | null;
  const apart: MetaApart | null = ap
    ? {
        campaigns: Array.isArray(ap.campaigns) ? ap.campaigns.map((c) => c as Record<string, unknown>).filter((c) => typeof c.id === "string").map(campaignOf) : [],
        days: Array.isArray(ap.days) ? ap.days.map((d) => d as Record<string, unknown>).filter((d) => typeof d.date === "string" && DATE.test(d.date)).map((d) => ({ date: d.date as string, spendCents: n0(d.spendCents), impressions: n0(d.impressions), clicks: n0(d.clicks) })) : [],
      }
    : null;
  return { at: r.at, since, until: typeof r.until === "string" ? r.until : "", campaignsSince: typeof r.campaignsSince === "string" && DATE.test(r.campaignsSince) ? r.campaignsSince : since, days, campaigns, ...(apart && (apart.days.length || apart.campaigns.length) ? { apart } : {}) };
}
export async function readMetaInsights(): Promise<MetaInsights | null> {
  return cleanInsights(parse(await readKey(META_INSIGHTS_KEY)));
}
export async function writeMetaInsights(insights: MetaInsights): Promise<void> {
  await writeKey(META_INSIGHTS_KEY, insights);
}
export async function readMetaStatus(): Promise<MetaSpendStatus> {
  const r = (parse<Record<string, unknown>>(await readKey(META_SPEND_STATUS_KEY)) ?? {}) as Record<string, unknown>;
  return {
    lastPulledAt: typeof r.lastPulledAt === "string" ? r.lastPulledAt : null,
    lastError: typeof r.lastError === "string" ? r.lastError.slice(0, 200) : null,
    daysPulled: typeof r.daysPulled === "number" && Number.isFinite(r.daysPulled) ? Math.round(r.daysPulled) : 0,
  };
}
export async function writeMetaStatus(status: MetaSpendStatus): Promise<void> {
  await writeKey(META_SPEND_STATUS_KEY, status);
}
/** The two deployment variables that connect the ad account. */
export function metaAdsConfigured(): boolean {
  return !!(process.env.META_ADS_ACCESS_TOKEN && process.env.META_AD_ACCOUNT_ID);
}

export async function deleteAdSpend(id: string): Promise<AdSpendEntry[]> {
  const next = (await readAdSpend()).filter((e) => e.id !== id);
  if (next.length === 0) await db.syncState.deleteMany({ where: { key: AD_SPEND_KEY } });
  else await writeKey(AD_SPEND_KEY, next);
  return next;
}

/* ── settings and the shared link ─────────────────────────────────────── */

export function cleanSettings(raw: unknown): InvestorSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown, fallback: number, min: number, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);
  // A stored realisticPct / spendPerDayCents (the assumptions, until 2026-10-24) is read past and dropped on the next save.
  return {
    horizonDays: Math.round(num(r.horizonDays, DEFAULT_SETTINGS.horizonDays, 30, 730)),
    trialDays: Math.round(num(r.trialDays, DEFAULT_SETTINGS.trialDays, 1, 90)),
    dailyBudgetCents: typeof r.dailyBudgetCents === "number" && Number.isFinite(r.dailyBudgetCents) && r.dailyBudgetCents > 0 ? Math.round(r.dailyBudgetCents) : null,
    budgetFrom: typeof r.budgetFrom === "string" && DATE.test(r.budgetFrom) && r.budgetFrom >= "2025-01-01" ? r.budgetFrom : null,
    sinceDate: typeof r.sinceDate === "string" && DATE.test(r.sinceDate) && r.sinceDate >= "2025-01-01" ? r.sinceDate : null,
    launchDate: typeof r.launchDate === "string" && DATE.test(r.launchDate) && r.launchDate >= "2020-01-01" ? r.launchDate : null,
    ...linkFields(r),
    approveReaders: r.approveReaders !== false,
  };
}

/** The links as stored, or — before 2026-11-04 — the one link the settings held, as the first of the list; the
 *  newest live link read back into linkToken / linkEnabled / linkMadeAt. */
function linkFields(r: Record<string, unknown>): Pick<InvestorSettings, "links" | "linkToken" | "linkEnabled" | "linkMadeAt"> {
  const seen = new Set<string>();
  const links: InvestorLink[] = [];
  const stored = Array.isArray(r.links)
    ? (r.links as unknown[])
    : typeof r.linkToken === "string"
      ? [{ token: r.linkToken, madeAt: typeof r.linkMadeAt === "string" ? r.linkMadeAt : "", enabled: r.linkEnabled === true }]
      : [];
  for (const raw of stored) {
    const l = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    if (typeof l.token !== "string" || !TOKEN.test(l.token) || seen.has(l.token)) continue;
    seen.add(l.token);
    links.push({ token: l.token, madeAt: typeof l.madeAt === "string" ? l.madeAt : "", enabled: l.enabled === true });
  }
  const live = links.find((l) => l.enabled) ?? null;
  return { links, linkToken: live?.token ?? null, linkEnabled: !!live, linkMadeAt: live ? live.madeAt || null : null };
}

export async function readInvestorSettings(): Promise<InvestorSettings> {
  return cleanSettings(parse(await readKey(INVESTOR_SETTINGS_KEY)));
}

export async function saveInvestorSettings(patch: Partial<InvestorSettings>): Promise<InvestorSettings> {
  const next = cleanSettings({ ...(await readInvestorSettings()), ...patch });
  await writeKey(INVESTOR_SETTINGS_KEY, next);
  return next;
}

/** One more shared link, live — every other link stays as it is. */
export async function addInvestorLink(): Promise<InvestorSettings> {
  const s = await readInvestorSettings();
  const made: InvestorLink = { token: randomBytes(18).toString("base64url"), madeAt: new Date().toISOString(), enabled: true };
  let links = [made, ...s.links];
  // Over the cap, the oldest closed links go; live ones are never dropped for room.
  while (links.length > MAX_LINKS) {
    const i = links.map((l) => l.enabled).lastIndexOf(false);
    if (i < 0) break;
    links = links.filter((_, j) => j !== i);
  }
  return saveInvestorSettings({ links });
}

/** One link closed (or opened again); the others are untouched. */
export async function setInvestorLinkEnabled(token: string, enabled: boolean): Promise<InvestorSettings> {
  const s = await readInvestorSettings();
  return saveInvestorSettings({ links: s.links.map((l) => (l.token === token ? { ...l, enabled } : l)) });
}

/** The live link `token` names, or null (unknown, or closed). */
export async function investorLinkFor(token: string): Promise<InvestorLink | null> {
  if (!TOKEN.test(token)) return null;
  return (await readInvestorSettings()).links.find((l) => l.enabled && l.token === token) ?? null;
}

/** True when `token` is one of the live shared links. */
export async function investorLinkOpen(token: string): Promise<boolean> {
  return (await investorLinkFor(token)) !== null;
}

/* ── the report ───────────────────────────────────────────────────────── */

export interface InvestorReport {
  figures: InvestorFigures;
  settings: InvestorSettings;
  spend: { entries: AdSpendEntry[]; byPlatform: Array<{ platform: SpendPlatform; label: string; cents: number; days: number }> };
  /** The analytics answered (visitors are real), or not. */
  visitorsKnown: boolean;
  /** Paying accounts whose plan has no list price — counted as $0 in the MRR, and said so. */
  payingUnpriced: number;
  /** Accounts paying from before the start day — counted under With a card as paying (2026-10-13), named here. */
  before: { paying: number; mrrCents: number };
  /** The first day a visitor arrived from an ad (utm_source or fbclid), when the analytics answered. */
  firstAdDay: string | null;
  /** Meta's ad account: connected (the deployment has the token and account id), and the last read. */
  meta: { configured: boolean } & MetaSpendStatus;
  /** The spend by period — today, this week, this month… — off the curve's booked days (lib/investorModel). */
  periods: SpendPeriod[];
  /** Meta's own figures, when read: by day for the bars. */
  insights: MetaInsights | null;
  /** The last 30 card days, one row each: what was spent that day and who signed up with a card. */
  dailyRows: Array<{ date: string; spendCents: number; source: "booked" | "budget" | "none"; clicks: number | null; signups: number }>;
  /** The first campaign's day (the setting, else the live map's start). The card figures may start later: figures.since. */
  startDay: string;

  /** WHAT CAME IN (2026-10-24): Stripe's paid subscription invoices since the start day from the accounts counted
   *  here — all of them, and the part from the customers the period brought (signed up since the start day).
   *  read false = Stripe not read, with why; never a guess. */
  collected: { read: boolean; error: string | null; cents: number; invoices: number; wonCents: number; /** Of those payments, refunded or lost to a chargeback since — already out of `cents` and `wonCents` (2026-11-02). */ refundedCents: number; /** When Stripe was read for them (2026-12-03: from the bills Admin → Revenue keeps each hour — lib/investorPayments); null = not known. */ readAt: string | null };
  /** RECURRING REVENUE — MRR AND ARR (2026-11-02, lib/investorRecurring): what Stripe bills today by the MRR rule —
   *  every subscription it bills, the figure Admin → Revenue shows (2026-12-08) —
   *  a day at a time back to the start day, and the pace ahead's inputs. null = neither Stripe nor the record read. */
  recurring: RecurringInput | null;
  /** WHAT THE ADS' CUSTOMERS PAY A MONTH, ON AVERAGE (owner, 2026-12-03: "find out the average per subscription we
   *  have right now, and keep updating it"): the customers the card days' ads brought and paying today — what Stripe
   *  bills each a month (the MRR rule), worked out with every view, so a plan changed, a tool added or a customer gone
   *  moves it at once. Stripe not read: their plan prices. null = none of them pays. The break-even on a customer
   *  divides by it (lib/investorModel customerBreakEven). */
  subscription: SubscriptionAverage | null;
  /** JOBS PAID WITH FINANCING (2026-10-28, lib/financing): Wisetack's payouts to JobFlex contractors — Payment rows
   *  provider WISETACK + PAID, all time, measured. The page shows the line only once there is one. */
  financed: { jobs: number; cents: number };
  /** DAYS SINCE LAUNCH (2026-10-24): the day JobFlex launched (the setting, else the start day) and which day today
   *  is — the launch day is day 1. */
  launch: { date: string; day: number; set: boolean };
  /** PEOPLE USING JOBFLEX (owner, 2026-11-04): members at work, their companies, estimates made and proposals sent
   *  over 24 hours, 7 and 30 days, 3 months and a year (lib/investorUsage). null = not read. */
  usage: InvestorUsage | null;
  /** KEPT APART (owner, 2026-11-19; lib/compPlan/stats): the companies on the complimentary plan that have bought
   *  nothing, and the giveaway's own ads since the start day — in NO figure above. For the admin's page; a reader of
   *  the shared link gets null (the method note says the rule, without the numbers). null also when there is nothing. */
  keptApart: { accounts: number; adSpendCents: number; adClicks: number; campaigns: string[] } | null;
  /** ONE-TIME SALES TAKEN OFF THE COST OF A CUSTOMER (owner, 2026-11-23; lib/investorOneTime): what JobFlex kept from
   *  the instant roof reports sold on the days the page counts — off the ad spend in every cost of a customer, and in
   *  no other figure. For the admin's page; a reader of the shared link gets null (the method note says the rule,
   *  without the amount). null also when nothing was sold. */
  oneTime: { cents: number; sales: number } | null;
  /** When this was read. */
  at: string;
}

/** The report as a reader of the shared link gets it (2026-10-25: "don't show the free trials' no-card budget
 *  anywhere"): the page's own figures only — not the booked-spend list or Meta's per-day and per-campaign figures,
 *  which carry the no-card days' money and would ride along in the page's data. */
export function forReaders(r: InvestorReport): InvestorReport {
  // The links stay with us (2026-11-04): a reader of one link never receives the others.
  return { ...r, spend: { ...r.spend, entries: [] }, insights: null, keptApart: null, oneTime: null, settings: { ...r.settings, links: [], linkToken: null, linkMadeAt: null } };
}

/** Midnight of `date` in `tz`, as a timestamp (the day's offset read from Intl). */
function dayStartMs(date: string, tz: string): number {
  const guess = Date.parse(`${date}T00:00:00Z`);
  const name = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" }).formatToParts(new Date(guess)).find((x) => x.type === "timeZoneName")?.value ?? "GMT";
  const m = /([+-])(\d{2}):?(\d{2})?/.exec(name);
  const offsetMin = m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) : 0;
  return guess - offsetMin * 60_000;
}

const todayIn = (tz: string) => {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const n = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${n("year")}-${n("month")}-${n("day")}`;
};

/** The subscribers read (lib/subscribersRead) for the recurring revenue: kept ten minutes per instance, as Stripe's
 *  payments are (lib/investorPayments) — the Figures page, the shared link and the PDF each ask. A read that fell back
 *  to the platform's record, or failed, is asked again after a minute; one that takes too long is not waited for. */
let subsKept: { at: number; ttl: number; value: SubscribersData | null } | null = null;
async function subscribersFresh(): Promise<SubscribersData | null> {
  if (subsKept && Date.now() - subsKept.at < subsKept.ttl) return subsKept.value;
  let value: SubscribersData | null = null;
  try {
    value = await Promise.race([readSubscribersData(), new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000))]);
  } catch (err) {
    console.warn("[investors] subscribers read failed:", err instanceof Error ? err.message : err);
  }
  subsKept = { at: Date.now(), ttl: value && (value.stripeLive || !value.stripeEnabled) ? 10 * 60_000 : 60_000, value };
  return value;
}

export async function investorReport({ refreshMeta = false }: { refreshMeta?: boolean } = {}): Promise<InvestorReport> {
  // The admin's own read asks Meta first when the last read is over an hour old
  // (owner, 2026-10-08: "live spending"); the shared link and the PDF read what is kept.
  if (refreshMeta && metaAdsConfigured()) {
    try {
      const { metaPullIfStale } = await import("@/lib/metaAdSpend");
      await metaPullIfStale(60);
    } catch (err) {
      console.warn("[investors] Meta refresh skipped:", err instanceof Error ? err.message : err);
    }
  }
  // Who uses the app is read beside the money; a failed read leaves the page without it, never without the figures.
  const usageRead = readInvestorUsage().catch((err) => {
    console.warn("[investors] usage read failed:", err instanceof Error ? err.message : err);
    return null;
  });
  const [entries, settings, hidden, metaStatus, insights] = await Promise.all([readAdSpend(), readInvestorSettings(), statsHiddenIds(), readMetaStatus(), readMetaInsights()]);
  // THE COMPLIMENTARY PLAN IS KEPT APART (owner, 2026-11-19; lib/compPlan/stats): a company on it that bought nothing is
  // in no figure here (countedOrgs leaves it out); one that bought a plan is a sign-up of THE DAY IT BOUGHT IT — its
  // trial began then — so every date below is `madeAt`, not the day it took the free plan.
  const paidFrom = await compCountedFrom();
  const madeAt = (o: { id: string; createdAt: Date }) => signupAt(paidFrom, o);
  const today = todayIn(TRAFFIC_TZ);
  // Every day on this page is a day on the page's clock (the ad spend's days are): a signup at 6 PM in Seattle is that day's.
  const dayIn = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TRAFFIC_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  // The start day: the first campaign's (owner, 2026-10-06), else the live map's.
  const since = settings.sinceDate ?? TRAFFIC_SINCE;
  const sinceMs = settings.sinceDate ? dayStartMs(since, TRAFFIC_TZ) : TRAFFIC_SINCE_MS;

  // The accounts since the start day, with their subscriptions — the signups list's rows.
  const orgs = await db.organization.findMany({
    where: signupsBetween(hidden, paidFrom, new Date(sinceMs)),
    orderBy: { createdAt: "desc" },
    take: 5000,
    select: { id: true, createdAt: true, utmCampaign: true, utmContent: true, utmSource: true, subscription: { select: { plan: true, status: true, trialEndsAt: true, canceledAt: true, currentPeriodEnd: true, stripePriceId: true, externalSubId: true, externalCustomerId: true, provider: true, createdAt: true } } },
  });
  // Every paying account; the ones from before the start day are named, not counted.
  const payingAll = await db.subscription.findMany({
    where: { status: "ACTIVE", organization: countedOrgs(hidden) },
    select: { organizationId: true, plan: true, status: true, trialEndsAt: true, canceledAt: true, currentPeriodEnd: true, stripePriceId: true, externalSubId: true, externalCustomerId: true, provider: true, createdAt: true, organization: { select: { createdAt: true } } },
  });

  const later = (a: Date, b: Date) => (a.getTime() >= b.getTime() ? a : b);
  const payMade = (p: (typeof payingAll)[number]) => madeAt({ id: p.organizationId, createdAt: p.organization.createdAt });
  const payRow = (p: (typeof payingAll)[number]) => ({ orgId: p.organizationId, createdAt: payMade(p), state: "paying" as SignupState, sub: { plan: p.plan, status: p.status, trialEndsAt: p.trialEndsAt, stripePriceId: p.stripePriceId, externalSubId: p.externalSubId, provider: p.provider }, customer: p.externalCustomerId, subCreatedAt: later(p.createdAt, payMade(p)), trialEndsAt: p.trialEndsAt, canceledAt: p.canceledAt, currentPeriodEnd: p.currentPeriodEnd });
  const listed = [
    ...orgs.map((o) => ({ orgId: o.id, createdAt: madeAt(o), state: signupState(o.subscription?.status ?? ""), sub: o.subscription ? { plan: o.subscription.plan, status: o.subscription.status, trialEndsAt: o.subscription.trialEndsAt, stripePriceId: o.subscription.stripePriceId, externalSubId: o.subscription.externalSubId, provider: o.subscription.provider } : null, customer: o.subscription?.externalCustomerId ?? null, subCreatedAt: later(o.subscription?.createdAt ?? o.createdAt, madeAt(o)), trialEndsAt: o.subscription?.trialEndsAt ?? null, canceledAt: o.subscription?.canceledAt ?? null, currentPeriodEnd: o.subscription?.currentPeriodEnd ?? null })),
    ...payingAll.filter((p) => payMade(p).getTime() >= sinceMs && !orgs.some((o) => o.id === p.organizationId)).map(payRow),
  ];
  const listedBefore = payingAll.filter((p) => payMade(p).getTime() < sinceMs).map(payRow);
  // WHAT CAME IN: Stripe's payments from every account of the period and the ones paying from before it, net of what
  // went back — read once (beside the prices), for the money, for who has left already and for how each trial ended.
  const customers = new Set([...listed, ...listedBefore].map((r) => r.customer).filter((c): c is string => !!c));
  const subsRead = subscribersFresh();
  // THE SUBSCRIPTIONS STRIPE BILLS FROM OUTSIDE THIS LIST (owner, 2026-12-08: "it doesn't match with the revenue page …
  // fix it in the investors"; lib/investorRecurring billedOutside): an account an admin left out of the statistics, a
  // subscription no JobFlex account claims. They stay out of every sign-up, trial and cost figure below — and they
  // are in the MRR, which is what Stripe bills. Their payments are read with the rest, only for the day each began.
  const listedIds = new Set([...listed, ...listedBefore].map((r) => r.orgId));
  const outsideRead = subsRead.then((subs) => billedOutside(subs?.rows ?? [], listedIds));
  const paidRead = outsideRead.then((outside) => readSubscriptionPayments(sinceMs, new Set([...customers, ...outside.map((o) => o.customer).filter((c): c is string => !!c)]), (ms) => dayIn(new Date(ms))));
  let values = new Map<string, { monthlyCents: number | null; chance?: number }>();
  try {
    values = (await valueSignups([...listed, ...listedBefore].map((r) => ({ orgId: r.orgId, createdAt: r.createdAt, state: r.state, sub: r.sub })), Date.now())).values;
  } catch {
    values = new Map();
  }
  const paid = await paidRead;
  // WHAT WAS KEPT (owner, 2026-11-02): a payment counts for what was not refunded or lost to a chargeback. The first
  // payment kept, by customer; and the customers who paid and got every cent back.
  const firstPaid = new Map<string, string>();
  const paidOnce = new Set<string>();
  // …and each customer's payments kept, by day: what one that left since paid before it left (the cost of a customer).
  const keptBy = new Map<string, SpendDay[]>();
  if (paid.ok) {
    for (const p of paid.payments) {
      paidOnce.add(p.customer);
      const d = firstPaid.get(p.customer);
      if (p.cents > p.refundedCents && (!d || p.date < d)) firstPaid.set(p.customer, p.date);
      if (p.cents > p.refundedCents) keptBy.set(p.customer, [...(keptBy.get(p.customer) ?? []), { date: p.date, cents: p.cents - p.refundedCents }]);
    }
  }
  const refundedAll = (customer: string | null) => !!customer && paidOnce.has(customer) && !firstPaid.has(customer);
  // WHO HAS LEFT ALREADY (owner, 2026-11-02: "somebody signs up on a free trial and the next day cancels"): a cancel
  // keeps the days already given, so Stripe says "trialing" (or "active") until they run out. A trial with its cancel
  // booked has ended with no payment from that day; a paying account with its cancel booked and every payment
  // refunded has paid nothing. Both count as gone at once — "Keep my plan" takes the booking back, and them with it.
  // A refund with the plan left on stays paying: Stripe bills it again.
  const leftAlready = (r: (typeof listed)[number]) => r.canceledAt !== null && (r.state === "trial" || (r.state === "paying" && refundedAll(r.customer)));
  const rows = listed.map((r) => (leftAlready(r) ? { ...r, state: "lapsed" as SignupState } : r));
  const beforeRows = listedBefore.filter((r) => !leftAlready(r));

  // HOW EACH TRIAL STARTED (2026-10-13): a card-less trial leaves its record (lib/trialState); everything else took a card.
  const nocardIds = new Set<string>();
  try {
    const ids = rows.map((r) => r.orgId);
    const recs = ids.length ? await db.syncState.findMany({ where: { key: { in: ids.map(cardlessKey) } }, select: { key: true, cursor: true } }) : [];
    for (const rec of recs) {
      const r = parse<{ subId?: unknown }>(rec.cursor);
      if (r?.subId) nocardIds.add(rec.key.slice("cardlessTrial:".length));
    }
  } catch {
    /* no records read: every trial counts as a card trial */
  }
  const cohortOf = (orgId: string): TrialCohort => (nocardIds.has(orgId) ? "nocard" : "card");

  const payRowOf = (r: (typeof rows)[number], preexisting: boolean) => {
    // Paying from the trial's end when there was one, else from the subscription — but one that came back days after
    // its trial ended (canceled, a card that failed, refunded; owner, 2026-11-02: "after a few weeks they decide to
    // come back") pays from its first payment kept, as "came back later" reads it. An account paying from before the
    // start day keeps its own: its first payment read here is a renewal.
    const ends = dayIn(r.trialEndsAt && r.trialEndsAt.getTime() < Date.now() ? r.trialEndsAt : r.subCreatedAt);
    const back = !preexisting && r.customer ? firstPaid.get(r.customer) : undefined;
    // WHAT IT REALLY PAID (owner, 2026-12-03: "counting per amounts, money-wise, not a prefixed formula"): Stripe's
    // payments from it, kept, by day — what "after paying" counts in the cost of a customer. Only where Stripe's
    // payments were read; one paying from before the start day is not in that cost.
    const really = paid.ok && !preexisting ? ((r.customer ? keptBy.get(r.customer) : undefined) ?? []) : undefined;
    return { startedAt: back && daysBetween(ends, back) >= 2 ? back : ends, monthlyCents: values.get(r.orgId)?.monthlyCents ?? 0, signedUpAt: dayIn(r.createdAt), cohort: cohortOf(r.orgId), preexisting, ...(really ? { paid: really } : {}) };
  };
  // The accounts paying from before the start day (owner, 2026-10-13: "add them to With a card, paying"): they
  // took a card, so they sit in that cohort — paying, never signups of the period (lib/investorModel).
  const paying = [...rows.filter((r) => r.state === "paying").map((r) => payRowOf(r, false)), ...beforeRows.map((r) => payRowOf(r, true))];
  const trials = rows.filter((r) => r.state === "trial").map((r) => {
    const v = values.get(r.orgId);
    return { createdAt: dayIn(r.createdAt), endsAt: r.trialEndsAt ? dayIn(r.trialEndsAt) : null, monthlyCents: v?.monthlyCents ?? null, cohort: cohortOf(r.orgId) };
  });
  // Ran out, canceled, or a payment that failed — a trial that did not stay (the measured rate's other side).
  const lapsedRows = rows.filter((r) => r.state === "lapsed");
  const lapsed = lapsedRows.length;
  const lapsedSignups = lapsedRows.map((r) => ({ date: dayIn(r.createdAt), cohort: cohortOf(r.orgId) }));
  // The switch's recorded flips (from 2026-10-13), and what a new signup gets today.
  let policy: PolicySpan[] = [];
  let current: TrialCohort = "card";
  try {
    const [flips, state] = await Promise.all([readTrialPolicyHistory(), signupTrialState({ fresh: true })]);
    // A flip to "no card" counts from its own day; a flip to "card" from the NEXT day — the no-card offer was up for
    // part of the flip day, so that day goes apart whole (lib/investorModel splitApart).
    const spanOf = (at: string, requiresCard: boolean): PolicySpan => ({ from: requiresCard ? addDays(dayIn(new Date(at)), 1) : dayIn(new Date(at)), mode: requiresCard ? "card" : "nocard" });
    policy = flips.map((f) => spanOf(f.at, f.requiresCard));
    current = state.requiresCard ? "card" : "nocard";
    // The switch's own stamp stands in for the last flip when the history began after it.
    const stamp = state.source === "admin" && state.at ? spanOf(state.at, state.requiresCard) : null;
    if (stamp && !policy.some((p) => p.from === stamp.from && p.mode === stamp.mode)) policy.push(stamp);
  } catch {
    /* the deployment's default: a card */
  }
  const cohortInput = {
    lapsed: { card: lapsedRows.filter((r) => cohortOf(r.orgId) === "card").length, nocard: lapsedRows.filter((r) => cohortOf(r.orgId) === "nocard").length },
    signups: rows.filter((r) => r.state === "trial" || r.state === "paying" || r.state === "lapsed").map((r) => ({ date: dayIn(r.createdAt), cohort: cohortOf(r.orgId) })),
    policy,
    current,
  };
  const payingUnpriced = rows.filter((r) => r.state === "paying" && values.get(r.orgId)?.monthlyCents == null).length;

  const before = { paying: beforeRows.length, mrrCents: beforeRows.reduce((a, r) => a + (values.get(r.orgId)?.monthlyCents ?? 0), 0) };

  const spend: SpendDay[] = entries.map((e) => ({ date: e.date, cents: e.cents }));
  // ONE-TIME SALES (owner, 2026-11-23; lib/investorOneTime): what the instant roof reports left comes off the ad spend
  // in the cost of a customer, and is counted nowhere else. Live money only; a purchase by our own people (a platform
  // admin, a member of an account the statistics leave out) is not a sale. A failed read takes nothing off.
  const oneTimeRead = await (async () => {
    const [purchases, staff] = await Promise.all([
      listPurchases(),
      db.user.findMany({ where: { OR: [{ isPlatformAdmin: true }, ...(hidden.length ? [{ memberships: { some: { organizationId: { in: hidden } } } }] : [])] }, select: { email: true }, take: 5000 }),
    ]);
    return oneTimeFromReports(purchases, { dayIn, staffEmails: staff.map((u) => u.email) });
  })().catch((err) => {
    console.warn("[investors] one-time sales read failed:", err instanceof Error ? err.message : err);
    return { days: [], sales: [] } as OneTimeSales;
  });
  // THE PAGE IS THE CARD DAYS' (owner, 2026-10-14; whole days since 2026-10-24; shown nowhere since 2026-10-25: "remove
  // the budget spent on the free trials with no card — don't show it anywhere, only what was with the card"): the
  // whole is figured once — its curve filled by the daily budget — then cut in two (lib/investorModel splitApart): the
  // days the no-card offer was up go out WHOLE, with every signup they brought; the card days are the page, and the
  // no-card trials that pay now join its paying. A first pass finds the card days' first day (the visitor count
  // starts from it) and which accounts are whose.
  const modelInput = { since, today, spend, oneTime: oneTimeRead.days, paying, trials, lapsed, lapsedSignups, settings, visitors: null as number | null, cohorts: cohortInput };
  const whole = investorFigures(modelInput);
  const first = splitApart(modelInput, whole);
  const apartSet = new Set(first.days);
  const onCard = (r: (typeof rows)[number]) => cohortOf(r.orgId) === "card" && !apartSet.has(dayIn(r.createdAt));

  const [cardVisitors, startVisitors] = await Promise.all([
    fetchInvestorVisitors(first.cardSince, TRAFFIC_TZ).catch(() => null),
    first.cardSince === since ? Promise.resolve(null) : fetchInvestorVisitors(since, TRAFFIC_TZ).catch(() => null),
  ]);
  const visitors = cardVisitors ? cardVisitors.visitors : null;
  const firstAdDay = (startVisitors ?? cardVisitors)?.firstAdDay ?? null;

  // HOW EACH TRIAL ENDED (owner, 2026-10-25: "only deduct who cancelled during the trial; if they converted, keep
  // them; how many came back later"). Converted = a payment went through: within a day of the trial's end ("paid"),
  // or later ("came-back" — a retry that went through, a card put in later, a return), one that left since still
  // converted — and it carries what it paid, for the cost of a customer (2026-12-03). Not converted = canceled
  // before the end; a first charge still failing ("retrying" inside its two-week retry window — told apart, and
  // converted the day it pays; "unpaid" after it); paid and refunded in full; a cancel booked during the trial.
  // Stripe not read: paying today = paid, the rest by status — so nothing tells a customer that left from a trial
  // that never paid, and the page says Stripe was not read.
  const outcomeOf = (r: (typeof rows)[number]): EndedTrial => {
    const base = { date: dayIn(r.createdAt), cohort: cohortOf(r.orgId), payingNow: r.state === "paying" };
    const end = r.trialEndsAt ? dayIn(r.trialEndsAt) : null;
    const first = r.customer ? firstPaid.get(r.customer) : undefined;
    if (first) {
      const after = end ? daysBetween(end, first) : 0;
      const gone = base.payingNow ? {} : { paid: (r.customer ? keptBy.get(r.customer) : undefined) ?? [] };
      return after >= 2 ? { ...base, ...gone, outcome: "came-back", afterDays: after } : { ...base, ...gone, outcome: "paid" };
    }
    if (base.payingNow) return { ...base, outcome: "paid" };
    if (refundedAll(r.customer)) return { ...base, outcome: "refunded" };
    const status = (r.sub?.status ?? "").toUpperCase();
    // A first charge still failing: "retrying" inside the two-week retry window, "unpaid" after it — neither is
    // converted; the day it pays it reads "came-back".
    if (status === "PAST_DUE") return r.trialEndsAt && Date.now() - r.trialEndsAt.getTime() > RETRY_DAYS * 86_400_000 ? { ...base, outcome: "unpaid" } : { ...base, outcome: "retrying" };
    if (status === "TRIALING" && r.canceledAt) return { ...base, outcome: "canceled" };
    if (status === "CANCELED" && (!r.trialEndsAt || !r.canceledAt || r.canceledAt.getTime() <= r.trialEndsAt.getTime())) return { ...base, outcome: "canceled" };
    return { ...base, outcome: "unpaid" };
  };
  const outcomes = rows.filter((r) => r.state === "paying" || r.state === "lapsed").map(outcomeOf);

  // The money that came in, from the accounts the page counts: the card days' (paying, or paid before they lapsed),
  // the no-card trials that pay now, and the ones paying from before the start day.
  const wonCustomers = new Set(rows.filter((r) => onCard(r) && r.customer).map((r) => r.customer as string));
  const countedCustomers = new Set([...wonCustomers, ...rows.filter((r) => !onCard(r) && r.state === "paying" && r.customer).map((r) => r.customer as string), ...beforeRows.map((r) => r.customer).filter((c): c is string => !!c)]);
  const sum = (only: (customer: string) => boolean, of: (p: { cents: number; refundedCents: number }) => number = (p) => p.cents - p.refundedCents) => (paid.ok ? paid.payments.filter((p) => only(p.customer)).reduce((a, p) => a + of(p), 0) : 0);
  const collected = paid.ok
    ? { read: true, error: null, cents: sum((c) => countedCustomers.has(c)), invoices: paid.payments.filter((p) => countedCustomers.has(p.customer)).length, wonCents: sum((c) => wonCustomers.has(c)), refundedCents: sum((c) => countedCustomers.has(c), (p) => p.refundedCents), readAt: paid.at ? new Date(paid.at).toISOString() : null }
    : { read: false, error: paid.error, cents: 0, invoices: 0, wonCents: 0, refundedCents: 0, readAt: null };

  const wisetackPaid = await db.payment.findMany({ where: { provider: "WISETACK", status: "PAID" }, select: { proposalId: true, amount: true } }).catch(() => []);
  const financed = { jobs: new Set(wisetackPaid.map((p) => p.proposalId ?? "")).size, cents: Math.round(wisetackPaid.reduce((a, p) => a + p.amount, 0) * 100) };

  const cut = splitApart({ ...modelInput, visitors, outcomes }, whole);
  const figures = cut.card;
  const cardSince = cut.cardSince;
  // The platform split: the card days only.
  const byPlatform = PLATFORMS.map((platform) => {
    const mine = entries.filter((e) => e.platform === platform && e.date >= cardSince && e.date <= today && !apartSet.has(e.date));
    return { platform, label: PLATFORM_LABEL[platform], cents: mine.reduce((a, e) => a + e.cents, 0), days: new Set(mine.map((e) => e.date)).size };
  }).filter((p) => p.cents > 0);
  // Spend by period and the daily rows of the last 30 days — the card days' only.
  const periods = spendPeriods(figures.curve, today);
  // Only the signups the figures count (a trial, a paying account, a lapsed trial, on a card day with a card) — the same rows as "Signed up".
  const counted = new Set(rows.filter((r) => (r.state === "trial" || r.state === "paying" || r.state === "lapsed") && onCard(r)).map((r) => r.orgId));
  const signupsByDay = new Map<string, number>();
  for (const o of orgs) { if (!counted.has(o.id)) continue; const d = dayIn(madeAt(o)); signupsByDay.set(d, (signupsByDay.get(d) ?? 0) + 1); }
  const clicksByDay = new Map((insights?.days ?? []).map((d) => [d.date, d.clicks]));
  const from30 = addDays(today, -29);
  const dailyRows = whole.curve.filter((p) => !p.projected && p.date >= from30 && p.date >= cardSince && p.date <= today && !apartSet.has(p.date)).map((p) => ({
    date: p.date, spendCents: p.spendDayCents, source: p.spendSource === "projected" ? ("none" as const) : p.spendSource, clicks: clicksByDay.has(p.date) ? (clicksByDay.get(p.date) ?? 0) : null, signups: signupsByDay.get(p.date) ?? 0,
  }));
  // RECURRING REVENUE — MRR AND ARR (owner, 2026-11-02; lib/investorRecurring): what Stripe bills, by the MRR rule
  // (billing-metrics) over every subscription of the read — the rows Admin → Revenue adds up, so the two pages show
  // one figure (2026-12-08) — and a day at a time back to the start day: each account counted here from the day it
  // started paying (payRowOf) to the end of its last paid period, each customer billed from outside this list from
  // its first payment. Ahead: the card days' pace, the measured rates of the accounts counted here.
  const subs = await subsRead;
  let recurring: RecurringInput | null = null;
  let billedByOrg: Map<string, number> | null = null;
  if (subs) {
    // The accounts counted here, for what each is billed; every row, for the MRR and who pays it.
    const mine = subs.rows.filter((x) => x.organizationId !== null && listedIds.has(x.organizationId));
    const metrics = computeMetrics(subs.rows, subs.metrics.currency);
    const payers = payingCustomers(subs.rows);
    // YEARLY PLANS, PAID UP FRONT (owner, 2026-12-02; lib/yearlyPlans): of the MRR's own rows — how many, what they
    // paid, their part of the MRR (each a twelfth of its year's bill), the day each one's year ends. No name in it.
    const yearly = yearlySummary(subs.rows, new Date(), metrics.mrrCents, dayIn);
    const yearEnds = new Map<string, string>();
    for (const x of mine) if (x.countsTowardMrr && isYearly(x.term) && x.currentPeriodEnd) yearEnds.set(x.organizationId!, dayIn(x.currentPeriodEnd));
    const billedNow = new Map<string, number>();
    for (const x of mine) if (x.countsTowardMrr) billedNow.set(x.organizationId!, (billedNow.get(x.organizationId!) ?? 0) + x.amountCents);
    if (subs.stripeLive) billedByOrg = billedNow;
    // What an account is (or was, or will be after its trial) billed a month: its own subscription's, else its newest.
    const billOf = (r: (typeof rows)[number]) => {
      const own = mine.filter((x) => x.organizationId === r.orgId);
      const row = own.find((x) => x.externalSubId !== null && x.externalSubId === r.sub?.externalSubId) ?? own.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
      return row && row.amountCents > 0 ? row.amountCents : (values.get(r.orgId)?.monthlyCents ?? 0);
    };
    const keptFirst = (r: (typeof rows)[number]) => (r.customer ? firstPaid.get(r.customer) : undefined);
    const streams: Array<{ start: string; end: string | null; cents: number }> = [];
    for (const [r, preexisting] of [...rows.map((r) => [r, false] as const), ...listedBefore.map((r) => [r, true] as const)]) {
      const now = billedNow.get(r.orgId) ?? 0;
      const start = payRowOf(r, preexisting).startedAt;
      if (now > 0) streams.push({ start: start < today ? start : today, end: null, cents: now });
      else if (keptFirst(r)) {
        const end = dayIn(r.currentPeriodEnd ?? r.canceledAt ?? new Date());
        if (end > start && end <= today) streams.push({ start, end, cents: billOf(r) });
      }
    }
    // …and the customers billed from outside this list, so the last day of the history is the MRR itself.
    for (const o of await outsideRead) streams.push({ start: outsideStart(dayIn(o.createdAt), o.customer ? firstPaid.get(o.customer) : undefined, since, today), end: null, cents: o.cents });
    const on = (d: string) => streams.filter((x) => x.start <= d && (x.end === null || x.end > d));
    const history: RecurringInput["history"] = [];
    for (let d = since; d <= today; d = addDays(d, 1)) { const live = on(d); history.push({ date: d, mrrCents: live.reduce((a, x) => a + x.cents, 0), customers: live.length }); }
    const from = addDays(today, -29) > since ? addDays(today, -29) : since;
    const began = streams.filter((x) => x.start >= from && x.start <= today);
    const left = streams.filter((x) => x.end !== null && x.end >= from && x.end <= today);
    // The trials running now on the card days — the ones the measured rate is applied to — by the day each ends.
    const ending = new Map<string, { cents: number; count: number }>();
    for (const r of rows.filter((r) => r.state === "trial" && onCard(r))) {
      const end = r.trialEndsAt ? dayIn(r.trialEndsAt) : addDays(dayIn(r.createdAt), figures.trials.lengthDays);
      const e = ending.get(end) ?? { cents: 0, count: 0 };
      ending.set(end, { cents: e.cents + billOf(r), count: e.count + 1 });
    }
    const trialsEnding = [...ending].map(([date, e]) => ({ date, ...e })).sort((a, b) => a.date.localeCompare(b.date));
    const trialCents = trialsEnding.reduce((a, t) => a + t.cents, 0);
    const trialCount = trialsEnding.reduce((a, t) => a + t.count, 0);
    // First-month churn: the accounts of the period whose first payment kept is over a month old, and who of them pays
    // no more; else the first renewal still to come.
    const firsts = rows.map((r) => ({ r, first: keptFirst(r) })).filter((x): x is { r: (typeof rows)[number]; first: string } => !!x.first);
    // Whoever paid a year up front has not been up for a renewal while that year runs: no part of the monthly churn
    // until it ends (their MRR is held till then — lib/investorRecurring), and their renewal is that day, not day 30.
    const yearRuns = (orgId: string) => (yearEnds.get(orgId) ?? "") > today;
    const due = firsts.filter((x) => !yearRuns(x.r.orgId) && x.first <= addDays(today, -31));
    const renewals = firsts.filter((x) => (billedNow.get(x.r.orgId) ?? 0) > 0).map((x) => (yearRuns(x.r.orgId) ? yearEnds.get(x.r.orgId)! : addDays(x.first, 30))).filter((d) => d > today).sort();
    recurring = {
      since, today,
      basis: subs.stripeLive ? "stripe" : "record",
      error: subs.stripeError,
      mrrCents: metrics.mrrCents,
      customers: payers,
      history,
      moved: { from, days: daysBetween(from, today) + 1, startCents: on(addDays(from, -1)).reduce((a, x) => a + x.cents, 0), newCents: began.reduce((a, x) => a + x.cents, 0), newCount: began.length, lostCents: left.reduce((a, x) => a + x.cents, 0), lostCount: left.length },
      trialsEnding,
      signupsPerDay: figures.unit.signupsPerDay,
      spendPerDayCents: figures.spend.perDayProjectedCents,
      trialDays: figures.trials.lengthDays,
      newCustomerCents: trialCount > 0 && trialCents > 0 ? Math.round(trialCents / trialCount) : payers > 0 ? Math.round(metrics.mrrCents / payers) : figures.trials.avgMonthlyCents,
      converted: figures.rate.paid,
      ended: figures.rate.ended,
      churn: { left: due.filter((x) => (billedNow.get(x.r.orgId) ?? 0) === 0).length, due: due.length, firstRenewal: renewals[0] ?? null },
      yearly,
    };
  }
  // WHAT THE ADS' CUSTOMERS PAY A MONTH, ON AVERAGE: the card days' customers paying today, each at what Stripe bills
  // it a month now; with Stripe not read, at its plan price. One not billed yet (a first charge still on its way) waits.
  // Of them, the ones on the plans new sign-ups get today (Base + Tools, lib/toolPlans): what a customer won now pays.
  const adsPaying = rows.filter((r) => r.state === "paying" && onCard(r));
  const billedEach = billedByOrg ? adsPaying.map((r) => ({ cents: billedByOrg!.get(r.orgId) ?? 0, fresh: isToolsSlug(r.sub?.plan ?? "") })).filter((x) => x.cents > 0) : [];
  const pricedEach = adsPaying.map((r) => ({ cents: values.get(r.orgId)?.monthlyCents ?? 0, fresh: isToolsSlug(r.sub?.plan ?? "") })).filter((x) => x.cents > 0);
  const each = billedEach.length ? billedEach : pricedEach;
  const mean = (xs: ReadonlyArray<{ cents: number }>) => Math.round(xs.reduce((a, x) => a + x.cents, 0) / xs.length);
  const freshEach = each.filter((x) => x.fresh);
  const subscription: SubscriptionAverage | null = each.length
    ? { avgMonthlyCents: mean(each), customers: each.length, basis: billedEach.length ? "stripe" : "plan", newPlans: freshEach.length ? { avgMonthlyCents: mean(freshEach), customers: freshEach.length } : null }
    : null;
  // What is kept apart, for the admin's page: the complimentary-only companies and the giveaway's ads since the start day.
  const apartDays = (insights?.apart?.days ?? []).filter((d) => d.date >= since && d.date <= today);
  const compAccounts = await db.organization.count({ where: { deletedAt: null, ...COMP_ONLY_ORG } }).catch(() => 0);
  const keptApart = compAccounts > 0 || apartDays.length
    ? { accounts: compAccounts, adSpendCents: apartDays.reduce((a, d) => a + d.spendCents, 0), adClicks: apartDays.reduce((a, d) => a + d.clicks, 0), campaigns: (insights?.apart?.campaigns ?? []).map((c) => c.name).filter(Boolean) }
    : null;
  // The sales the page's cost took off: the card days' own, from the figures' first day.
  const oneTimeSales = oneTimeRead.sales.filter((x) => x.date >= cardSince && x.date <= today && !apartSet.has(x.date)).length;
  const oneTime = figures.unit.offsetCents > 0 ? { cents: figures.unit.offsetCents, sales: oneTimeSales } : null;
  return { figures, settings, startDay: since, keptApart, oneTime, spend: { entries, byPlatform }, visitorsKnown: visitors !== null, payingUnpriced, before, firstAdDay, meta: { configured: metaAdsConfigured(), ...metaStatus }, periods, insights, dailyRows, collected, recurring, subscription, financed, launch: launchDay(settings.launchDate ?? since, today, settings.launchDate !== null), usage: await usageRead, at: new Date().toISOString() };
}
