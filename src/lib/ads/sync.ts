import "server-only";
// READING EACH AD ACCOUNT (2026-11-16, multi-account plan part 1). For one account: who it is (name, currency, time
// zone, Meta's account status), every campaign it has (active, paused, archived — kept after they stop), and each
// campaign's spend / impressions / clicks / link clicks / reach per day. Then its Pixel: when it last received an event.
//
// RULES (owner's brief §11):
//  · Each account on its own — one failing (expired key, no access, Meta asking us to wait) never stops the others.
//  · Nothing is written until the whole read worked: a failed or half-read list never replaces figures already kept.
//  · Re-reading a day replaces that campaign's day (Meta corrects recent days); days outside the read stay.
//  · Every read is logged (AdSyncLog) with what came back or the error.
// Read by the hourly cron (api/cron/ad-accounts), "Read now" on the admin page, and a stale-check when the page opens.
// lib/metaAdSpend (the investors' figures from the deployment's account) is separate and unchanged.
import { db } from "@/lib/db";
import { accessKeyFor, ensureAdDefaults } from "@/lib/ads/accounts";
import { graphGet, graphList, MetaGraphError } from "@/lib/ads/metaGraph";
import { accountStatusWord, dayMinus, pixelStateFrom, stateCodeOf, syncWindowDays, type AccountStatus } from "@/lib/ads/shared";

export interface AccountSyncResult { accountId: string; ok: boolean; campaigns: number; rows: number; days: number; error: string | null; status: AccountStatus }

interface AccountInfo { id?: string; name?: string; currency?: string; timezone_name?: string; account_status?: number }
interface CampaignRow { id?: string; name?: string; status?: string; effective_status?: string; objective?: string; start_time?: string; stop_time?: string }
interface InsightRow { campaign_id?: string; campaign_name?: string; date_start?: string; spend?: string; impressions?: string; clicks?: string; inline_link_clicks?: string; reach?: string }
interface GeoRow { campaign_id?: string; date_start?: string; region?: string; spend?: string; impressions?: string; clicks?: string; reach?: string }
interface PixelInfo { id?: string; name?: string; last_fired_time?: string; is_unavailable?: boolean }

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const int = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0; };
const cents = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : 0; };
const when = (v: unknown) => { if (typeof v !== "string") return null; const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d; };
const CAMPAIGN_FIELDS = "id,name,status,effective_status,objective,start_time,stop_time";
// The list edge leaves archived campaigns out unless asked for them by status.
const ALL_STATUSES = JSON.stringify(["ACTIVE", "PAUSED", "ARCHIVED", "IN_PROCESS", "WITH_ISSUES"]);

/** Today in the account's own time zone (Meta's days are the account's days). */
function todayIn(tz: string | null): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz || "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

async function readCampaigns(ext: string, key: string): Promise<CampaignRow[]> {
  try {
    return await graphList<CampaignRow>(`act_${ext}/campaigns`, { fields: CAMPAIGN_FIELDS, effective_status: ALL_STATUSES, limit: "200" }, key);
  } catch (e) {
    // An API version that refuses one of those statuses (code 100) → the plain list, which still has every live one.
    if (e instanceof MetaGraphError && e.code === 100) return graphList<CampaignRow>(`act_${ext}/campaigns`, { fields: CAMPAIGN_FIELDS, limit: "200" }, key);
    throw e;
  }
}

/** Read one account now. Never throws. */
export async function syncAdAccount(accountId: string, trigger: "cron" | "admin" | "page", days?: number): Promise<AccountSyncResult> {
  const a = await db.adAccount.findUnique({ where: { id: accountId } });
  if (!a) return { accountId, ok: false, campaigns: 0, rows: 0, days: 0, error: "No such account.", status: "ERROR" };
  const startedAt = new Date();
  const log = await db.adSyncLog.create({ data: { accountId, trigger, startedAt }, select: { id: true, startedAt: true } });
  // ONE READ AT A TIME PER ACCOUNT: the page's own stale read, "Read now" and the hourly job can meet. Every read logs
  // itself first; a read that finds an unfinished one that started before it (the last 5 minutes) steps aside — of
  // two that start together exactly one goes on (the earlier, or the smaller id on a tie).
  const running = await db.adSyncLog.findMany({
    where: { accountId, finishedAt: null, id: { not: log.id }, startedAt: { gte: new Date(startedAt.getTime() - 5 * 60_000), lte: log.startedAt } },
    select: { id: true, startedAt: true },
  });
  if (running.some((r) => r.startedAt < log.startedAt || r.id < log.id)) {
    const error = "Another read of this account is running — try again in a moment.";
    await db.adSyncLog.update({ where: { id: log.id }, data: { finishedAt: new Date(), ok: false, error } }).catch(() => undefined);
    return { accountId, ok: false, campaigns: 0, rows: 0, days: 0, error, status: a.status as AccountStatus };
  }
  const finish = async (r: Omit<AccountSyncResult, "accountId">, accountData: Record<string, unknown>) => {
    await db.adSyncLog.update({ where: { id: log.id }, data: { finishedAt: new Date(), ok: r.ok, campaigns: r.campaigns, rows: r.rows, days: r.days, error: r.error } }).catch(() => undefined);
    await db.adAccount.update({ where: { id: accountId }, data: { lastAttemptAt: startedAt, ...accountData } }).catch(() => undefined);
    return { accountId, ...r };
  };

  const key = accessKeyFor(a);
  if (!key) {
    const error = a.tokenSource === "own" ? "This account's own access key can't be read — paste it again." : "JobFlex's Meta key (META_ADS_ACCESS_TOKEN) isn't set on this deployment.";
    return finish({ ok: false, campaigns: 0, rows: 0, days: 0, error, status: "RECONNECT" }, { status: "RECONNECT", statusDetail: error, lastError: error });
  }

  try {
    // 1 · who the account is — this is also the access check.
    const info = await graphGet<AccountInfo>(`act_${a.externalId}`, { fields: "name,currency,timezone_name,account_status" }, key);
    const tz = typeof info.timezone_name === "string" ? info.timezone_name : a.timezone;
    const until = todayIn(tz);
    const span = syncWindowDays(a.lastSyncAt, days);
    const since = dayMinus(until, span - 1);

    // 2 · every campaign, and 3 · each campaign's days — both read in full before anything is written.
    const listed = await readCampaigns(a.externalId, key);
    const insights = await graphList<InsightRow>(`act_${a.externalId}/insights`, {
      level: "campaign", time_increment: "1", fields: "campaign_id,campaign_name,spend,impressions,clicks,inline_link_clicks,reach",
      time_range: JSON.stringify({ since, until }), limit: "500",
    }, key);

    // Campaigns: the list, plus any campaign the figures name that the list did not (a deleted one with spend).
    const byExt = new Map<string, CampaignRow>();
    for (const c of listed) if (typeof c.id === "string" && c.id) byExt.set(c.id, c);
    for (const r of insights) if (typeof r.campaign_id === "string" && r.campaign_id && !byExt.has(r.campaign_id)) byExt.set(r.campaign_id, { id: r.campaign_id, name: r.campaign_name, status: "", effective_status: "" });
    const idOf = new Map<string, string>();
    for (const c of byExt.values()) {
      const ext = c.id as string;
      const fields = { name: (c.name ?? "").slice(0, 200), objective: c.objective ?? null, startAt: when(c.start_time), stopAt: when(c.stop_time) };
      const statusFields = c.status || c.effective_status ? { status: (c.status ?? "").slice(0, 40), effectiveStatus: (c.effective_status ?? "").slice(0, 40) } : {};
      const row = await db.adCampaign.upsert({
        where: { accountId_externalId: { accountId, externalId: ext } },
        create: { accountId, externalId: ext, ...fields, status: (c.status ?? "").slice(0, 40), effectiveStatus: (c.effective_status ?? "").slice(0, 40) },
        update: { ...fields, ...(fields.name ? {} : { name: undefined }), ...statusFields },
        select: { id: true },
      });
      idOf.set(ext, row.id);
    }

    // Days: replace the read window for the campaigns Meta reported on; one row per campaign and day.
    const rows = new Map<string, { accountId: string; campaignId: string; date: string; spendCents: number; impressions: number; clicks: number; linkClicks: number; reach: number }>();
    for (const r of insights) {
      const campaignId = typeof r.campaign_id === "string" ? idOf.get(r.campaign_id) : undefined;
      const date = typeof r.date_start === "string" && DATE.test(r.date_start) ? r.date_start : null;
      if (!campaignId || !date) continue;
      rows.set(`${campaignId}|${date}`, { accountId, campaignId, date, spendCents: cents(r.spend), impressions: int(r.impressions), clicks: int(r.clicks), linkClicks: int(r.inline_link_clicks), reach: int(r.reach) });
    }
    const reported = [...new Set([...rows.values()].map((r) => r.campaignId))];
    const datesRead = new Set([...rows.values()].map((r) => r.date));
    await db.$transaction([
      // The window, and any day Meta returned outside it (its day can run ahead of ours across time zones).
      db.adDailyStat.deleteMany({ where: { accountId, campaignId: { in: reported }, OR: [{ date: { gte: since, lte: until } }, { date: { in: [...datesRead] } }] } }),
      db.adDailyStat.createMany({ data: [...rows.values()] }),
    ]);

    const campaignCount = await db.adCampaign.count({ where: { accountId } });
    const word = accountStatusWord(typeof info.account_status === "number" ? info.account_status : null);
    return finish(
      { ok: true, campaigns: byExt.size, rows: rows.size, days: datesRead.size, error: null, status: "CONNECTED" },
      {
        name: typeof info.name === "string" ? info.name.slice(0, 120) : a.name, currency: typeof info.currency === "string" ? info.currency : a.currency, timezone: tz,
        status: "CONNECTED", statusDetail: word, lastSyncAt: new Date(), lastError: null, campaignCount,
      },
    );
  } catch (e) {
    // Not Meta: saving went wrong (the database). Its last line says why; nothing saved before is lost (one transaction).
    if (!(e instanceof MetaGraphError)) console.warn("[ads] saving an account's read failed:", e instanceof Error ? e.message.slice(0, 600) : e);
    const own = e instanceof Error ? (e.message.trim().split("\n").filter(Boolean).pop() ?? "").slice(0, 160) : "";
    const err = e instanceof MetaGraphError ? e : new MetaGraphError(`Saving Meta's figures failed — the figures kept before stay as they were.${own ? ` ${own}` : ""}`, "ERROR", null, 0);
    const words: Partial<Record<AccountStatus, string>> = {
      RECONNECT: "Meta says the access key has expired or was revoked — paste a new one.",
      NO_ACCESS: "Meta says this key can't read that ad account — give the system user access to it in Business settings.",
      RATE_LIMITED: "Meta asked us to slow down — the next read tries again.",
      ERROR: e instanceof MetaGraphError ? "Meta answered with an error — the next read tries again." : undefined,
    };
    const detail = words[err.kind] ?? null;
    const error = `${detail ? `${detail} ` : ""}(${err.message})`.trim();
    // Saved figures stay as they were. A key that has worked before keeps CONNECTED through a rate limit.
    const status: AccountStatus = err.kind === "RATE_LIMITED" && a.status === "CONNECTED" ? "CONNECTED" : err.kind;
    return finish({ ok: false, campaigns: 0, rows: 0, days: 0, error, status: err.kind }, { status, statusDetail: detail, lastError: error });
  }
}

/** META'S GEOGRAPHY (part 5, the all-accounts map): each campaign's figures by region and day — where the ads were
 *  shown. Once a day per account (SyncState `adgeo:<account>`): the first read 30 days, later 7 (Meta corrects recent
 *  days). Its own failure never fails the account's read; the figures kept stay. Never throws. */
const GEO_EVERY_MS = 20 * 60 * 60 * 1000;
export async function readGeo(accountId: string, opts: { force?: boolean } = {}): Promise<{ ok: boolean; rows: number; error: string | null; skipped?: boolean }> {
  const a = await db.adAccount.findUnique({ where: { id: accountId } });
  if (!a) return { ok: false, rows: 0, error: "No such account." };
  const mark = `adgeo:${accountId}`;
  const was = await db.syncState.findUnique({ where: { key: mark } }).catch(() => null);
  let last: { at?: string; ok?: boolean } = {};
  try { last = was ? JSON.parse(was.cursor) : {}; } catch { last = {}; }
  if (!opts.force && last.ok && last.at && Date.now() - Date.parse(last.at) < GEO_EVERY_MS) return { ok: true, rows: 0, error: null, skipped: true };
  const key = accessKeyFor(a);
  if (!key) return { ok: false, rows: 0, error: "No access key." };
  const save = (v: object) => db.syncState.upsert({ where: { key: mark }, update: { cursor: JSON.stringify(v) }, create: { key: mark, cursor: JSON.stringify(v) } }).catch(() => undefined);
  try {
    const until = todayIn(a.timezone);
    const since = dayMinus(until, (last.ok ? 7 : 30) - 1);
    const rows = await graphList<GeoRow>(`act_${a.externalId}/insights`, {
      level: "campaign", breakdowns: "region", time_increment: "1", fields: "campaign_id,spend,impressions,clicks,reach",
      time_range: JSON.stringify({ since, until }), limit: "500",
    }, key, { maxPages: 120 });
    const campaigns = await db.adCampaign.findMany({ where: { accountId }, select: { id: true, externalId: true } });
    const idOf = new Map(campaigns.map((c) => [c.externalId, c.id]));
    const out = new Map<string, { accountId: string; campaignId: string; date: string; region: string; state: string | null; spendCents: number; impressions: number; clicks: number; reach: number }>();
    for (const r of rows) {
      const campaignId = typeof r.campaign_id === "string" ? idOf.get(r.campaign_id) : undefined;
      const date = typeof r.date_start === "string" && DATE.test(r.date_start) ? r.date_start : null;
      const region = typeof r.region === "string" && r.region.trim() ? r.region.trim().slice(0, 80) : "Unknown";
      if (!campaignId || !date) continue;
      out.set(`${campaignId}|${date}|${region}`, { accountId, campaignId, date, region, state: stateCodeOf(region), spendCents: cents(r.spend), impressions: int(r.impressions), clicks: int(r.clicks), reach: int(r.reach) });
    }
    const reported = [...new Set([...out.values()].map((r) => r.campaignId))];
    const dates = [...new Set([...out.values()].map((r) => r.date))];
    await db.$transaction([
      db.adGeoStat.deleteMany({ where: { accountId, campaignId: { in: reported }, OR: [{ date: { gte: since, lte: until } }, { date: { in: dates } }] } }),
      db.adGeoStat.createMany({ data: [...out.values()] }),
    ]);
    await save({ at: new Date().toISOString(), ok: true, rows: out.size, since, until });
    return { ok: true, rows: out.size, error: null };
  } catch (e) {
    const error = e instanceof MetaGraphError ? e.message : e instanceof Error ? e.message.split("\n").pop()?.slice(0, 160) ?? "failed" : "failed";
    await save({ ...last, lastTryAt: new Date().toISOString(), error });
    return { ok: false, rows: 0, error };
  }
}

/** When the account's Pixel last received an event. Never throws. */
export async function checkAdPixel(accountId: string): Promise<{ ok: boolean; error: string | null }> {
  const a = await db.adAccount.findUnique({ where: { id: accountId } });
  if (!a) return { ok: false, error: "No such account." };
  if (!a.pixelId) {
    await db.adAccount.update({ where: { id: accountId }, data: { pixelStatus: "NONE", pixelDetail: null, pixelCheckedAt: new Date() } });
    return { ok: true, error: null };
  }
  const key = accessKeyFor(a);
  if (!key) return { ok: false, error: "No access key to read the Pixel with." };
  try {
    const p = await graphGet<PixelInfo>(a.pixelId, { fields: "name,last_fired_time,is_unavailable" }, key);
    const last = when(p.last_fired_time);
    const state = p.is_unavailable ? "ERROR" : pixelStateFrom(last);
    const detail = p.is_unavailable ? "Meta says this Pixel is unavailable." : typeof p.name === "string" ? p.name.slice(0, 120) : null;
    await db.adAccount.update({ where: { id: accountId }, data: { pixelStatus: state, pixelDetail: detail, pixelLastFiredAt: last, pixelCheckedAt: new Date() } });
    return { ok: true, error: null };
  } catch (e) {
    const msg = e instanceof MetaGraphError ? (e.kind === "NO_ACCESS" ? `This key can't read Pixel ${a.pixelId} — share the Pixel with the system user, or check the number. (${e.message})` : e.message) : "Meta did not answer.";
    await db.adAccount.update({ where: { id: accountId }, data: { pixelStatus: "ERROR", pixelDetail: msg.slice(0, 240), pixelCheckedAt: new Date() } }).catch(() => undefined);
    return { ok: false, error: msg };
  }
}

/** Every account whose reads are on, one after another (each its own limit at Meta). `staleMinutes` skips the ones
 *  read more recently than that. Never throws. */
export async function syncAllAdAccounts(trigger: "cron" | "admin" | "page", staleMinutes = 0): Promise<AccountSyncResult[]> {
  try { await ensureAdDefaults(); } catch { return []; }
  const accounts = await db.adAccount.findMany({ where: { syncEnabled: true }, orderBy: { createdAt: "asc" }, select: { id: true, lastAttemptAt: true, pixelId: true, pixelCheckedAt: true } });
  const cutoff = Date.now() - staleMinutes * 60_000;
  const out: AccountSyncResult[] = [];
  for (const a of accounts) {
    if (staleMinutes > 0 && a.lastAttemptAt && a.lastAttemptAt.getTime() > cutoff) continue;
    const r = await syncAdAccount(a.id, trigger).catch((e) => ({ accountId: a.id, ok: false, campaigns: 0, rows: 0, days: 0, error: e instanceof Error ? e.message : "failed", status: "ERROR" as const }));
    out.push(r);
    if (r.ok && a.pixelId) await checkAdPixel(a.id).catch(() => undefined);
    // Meta's geography for the map, once a day (part 5); its failure is its own.
    if (r.ok) await readGeo(a.id).catch(() => undefined);
  }
  return out;
}
