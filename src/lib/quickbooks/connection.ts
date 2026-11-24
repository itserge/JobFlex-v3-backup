import "server-only";
// A SHOP'S QUICKBOOKS CONNECTION (2026-11-24, plan part 1) — server. The tokens Intuit granted JobFlex on one
// QuickBooks company, encrypted in SyncState `qbo:<org>` (lib/crypto/secretBox, like Ramp and Square), with the
// company's name and the setup answers. Nothing else read from QuickBooks is kept: the lists the setup questions
// show are read live and dropped. Disconnect revokes the tokens and deletes the row — Intuit's rule is that what an
// app read is gone within 30 days of a disconnect; here it is gone at once.
//
// THE REFRESH LOCK. Intuit's refresh token changes when it is used, and two renewals with the same one make the
// second fail (invalid_grant) — enough of those and the shop must connect again. Serverless means two requests can
// race, so a renewal takes `qboLock:<org>` first (a row whose create fails while another holds it); the loser waits
// and reads the winner's new token instead. A lock older than 30 s is taken as abandoned.
//
// THE READ COUNT. Intuit meters reads across every shop together (lib/quickbooks/shared QBO_FREE_READS). Each read
// adds one to `qboReads:<YYYY-MM>`. Read-then-write: two reads at the same instant can count as one, which is fine
// for a warning.
import { db } from "@/lib/db";
import { decryptSecret, encryptSecret, isSecretBoxConfigured } from "@/lib/crypto/secretBox";
import { QboApi, QboApiError, qboEnv, qboQuote, qboRevoke, qboToken, type QboAccount, type QboEnv, type QboItem } from "./client";
import { qboMonthKey, qboNeedsRefresh, qboOpenTo, QBO_NEW_ITEM_NAME, type QboChoices, type QboSetup, type QboView } from "./shared";

export interface QboConnection {
  realmId: string;
  companyName: string;
  env: "sandbox" | "production";
  accessToken: string;
  refreshToken: string;
  /** Unix ms. */
  expiresAt: number;
  /** Unix ms — the refresh token's rolling end (about 100 days unused). */
  refreshExpiresAt: number | null;
  /** Unix ms — the refresh token's hard end (five years). */
  refreshHardExpiresAt: number | null;
  connectedAt: string;
  actorId: string;
  lastError: string | null;
  setup: QboSetup | null;
}

const connKey = (org: string) => `qbo:${org}`;
const lockKey = (org: string) => `qboLock:${org}`;
const readsKey = (at: Date) => `qboReads:${qboMonthKey(at)}`;

export async function readQboConnection(organizationId: string): Promise<QboConnection | null> {
  if (!isSecretBoxConfigured()) return null;
  const row = await db.syncState.findUnique({ where: { key: connKey(organizationId) }, select: { cursor: true } }).catch(() => null);
  if (!row) return null;
  try {
    const c = JSON.parse(decryptSecret(row.cursor)) as Partial<QboConnection>;
    if (!c.accessToken || !c.refreshToken || !c.realmId) return null;
    return {
      realmId: c.realmId,
      companyName: c.companyName ?? "",
      env: c.env === "production" ? "production" : "sandbox",
      accessToken: c.accessToken,
      refreshToken: c.refreshToken,
      expiresAt: typeof c.expiresAt === "number" ? c.expiresAt : 0,
      refreshExpiresAt: typeof c.refreshExpiresAt === "number" ? c.refreshExpiresAt : null,
      refreshHardExpiresAt: typeof c.refreshHardExpiresAt === "number" ? c.refreshHardExpiresAt : null,
      connectedAt: c.connectedAt ?? new Date(0).toISOString(),
      actorId: c.actorId ?? "",
      lastError: c.lastError ?? null,
      setup: c.setup ?? null,
    };
  } catch {
    return null;
  }
}

export async function writeQboConnection(organizationId: string, conn: QboConnection): Promise<void> {
  const cursor = encryptSecret(JSON.stringify(conn));
  await db.syncState.upsert({ where: { key: connKey(organizationId) }, create: { key: connKey(organizationId), cursor }, update: { cursor } });
}

export async function patchQboConnection(organizationId: string, patch: Partial<QboConnection>): Promise<QboConnection | null> {
  const conn = await readQboConnection(organizationId);
  if (!conn) return null;
  const next = { ...conn, ...patch };
  await writeQboConnection(organizationId, next);
  return next;
}

/** The connection as the token endpoint left it (the callback and every renewal). */
export function qboConnectionFromTokens(base: Omit<QboConnection, "accessToken" | "refreshToken" | "expiresAt" | "refreshExpiresAt" | "refreshHardExpiresAt">, t: { access_token: string; refresh_token: string; expires_in?: number; x_refresh_token_expires_in?: number; x_refresh_token_hard_expires_in?: number }, now: number, keepHard: number | null = null): QboConnection {
  return {
    ...base,
    accessToken: t.access_token,
    refreshToken: t.refresh_token,
    expiresAt: now + (t.expires_in ?? 3600) * 1000,
    refreshExpiresAt: t.x_refresh_token_expires_in ? now + t.x_refresh_token_expires_in * 1000 : null,
    refreshHardExpiresAt: t.x_refresh_token_hard_expires_in ? now + t.x_refresh_token_hard_expires_in * 1000 : keepHard,
  };
}

/** Disconnect: tokens revoked, the row (tokens, company name, setup) deleted. */
export async function clearQboConnection(organizationId: string): Promise<QboConnection | null> {
  const conn = await readQboConnection(organizationId);
  const env = qboEnv();
  if (conn && env) await qboRevoke(env, conn.refreshToken);
  await db.syncState.deleteMany({ where: { key: { in: [connKey(organizationId), lockKey(organizationId)] } } }).catch(() => null);
  return conn;
}

/* ── the refresh lock ─────────────────────────────────────────────────── */

const LOCK_STALE_MS = 30_000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function takeLock(organizationId: string): Promise<boolean> {
  try {
    await db.syncState.create({ data: { key: lockKey(organizationId), cursor: String(Date.now()) } });
    return true;
  } catch {
    const row = await db.syncState.findUnique({ where: { key: lockKey(organizationId) }, select: { cursor: true } }).catch(() => null);
    if (row && Date.now() - Number(row.cursor) > LOCK_STALE_MS) await db.syncState.deleteMany({ where: { key: lockKey(organizationId), cursor: row.cursor } }).catch(() => null);
    return false;
  }
}
const dropLock = (organizationId: string) => db.syncState.deleteMany({ where: { key: lockKey(organizationId) } }).catch(() => null);

/** A fresh connection: renewed under the lock when the access token is about to end; null when renewal failed. */
async function freshConnection(env: QboEnv, organizationId: string, conn: QboConnection): Promise<QboConnection | null> {
  if (!qboNeedsRefresh(conn.expiresAt, Date.now())) return conn;
  for (let attempt = 0; attempt < 40; attempt++) {
    if (await takeLock(organizationId)) {
      try {
        // Someone may have renewed between our read and the lock.
        const latest = (await readQboConnection(organizationId)) ?? conn;
        if (!qboNeedsRefresh(latest.expiresAt, Date.now())) return latest;
        try {
          const t = await qboToken(env, { grant_type: "refresh_token", refresh_token: latest.refreshToken });
          const base = { realmId: latest.realmId, companyName: latest.companyName, env: latest.env, connectedAt: latest.connectedAt, actorId: latest.actorId, lastError: null, setup: latest.setup };
          const next = qboConnectionFromTokens(base, t, Date.now(), latest.refreshHardExpiresAt);
          await writeQboConnection(organizationId, next);
          return next;
        } catch (err) {
          const words = err instanceof QboApiError && err.status === 400 ? "QuickBooks ended JobFlex's sign-in. Connect again." : "QuickBooks didn't renew JobFlex's sign-in. It will try again; if this stays, connect again.";
          await writeQboConnection(organizationId, { ...latest, lastError: words });
          return null;
        }
      } finally {
        await dropLock(organizationId);
      }
    }
    await sleep(250);
    const other = await readQboConnection(organizationId);
    if (!other) return null;
    if (!qboNeedsRefresh(other.expiresAt, Date.now())) return other;
  }
  return null;
}

/* ── the read count ───────────────────────────────────────────────────── */

export async function countQboRead(): Promise<void> {
  const key = readsKey(new Date());
  const row = await db.syncState.findUnique({ where: { key }, select: { cursor: true } }).catch(() => null);
  const n = (Number(row?.cursor) || 0) + 1;
  await db.syncState.upsert({ where: { key }, create: { key, cursor: String(n) }, update: { cursor: String(n) } }).catch(() => null);
}

export async function qboReadsThisMonth(): Promise<number> {
  const row = await db.syncState.findUnique({ where: { key: readsKey(new Date()) }, select: { cursor: true } }).catch(() => null);
  return Number(row?.cursor) || 0;
}

/* ── the API for a shop ──────────────────────────────────────────────── */

/** The API for an org, its token fresh. Null when there is no app, no connection, or the renewal failed. */
export async function qboApiFor(organizationId: string): Promise<{ api: QboApi; conn: QboConnection; env: QboEnv } | null> {
  const env = qboEnv();
  if (!env || !isSecretBoxConfigured()) return null;
  const stored = await readQboConnection(organizationId);
  if (!stored) return null;
  const conn = await freshConnection(env, organizationId, stored);
  if (!conn) return null;
  return { api: new QboApi(env, conn.realmId, conn.accessToken, countQboRead), conn, env };
}

/* ── who sees the card, and what it shows ─────────────────────────────── */

export async function isPlatformAdminUser(userId: string): Promise<boolean> {
  const u = await db.user.findUnique({ where: { id: userId }, select: { isPlatformAdmin: true } }).catch(() => null);
  return !!u?.isPlatformAdmin;
}

/** May this person see and use QuickBooks here? (Sandbox: JobFlex staff only.) */
export async function qboOpenToUser(userId: string): Promise<boolean> {
  const env = qboEnv();
  return qboOpenTo(env?.env ?? null, await isPlatformAdminUser(userId));
}

export async function qboConnectionView(organizationId: string, userId: string): Promise<QboView> {
  const env = qboEnv();
  const staff = await isPlatformAdminUser(userId);
  const enabled = !!env && isSecretBoxConfigured();
  const visible = qboOpenTo(env?.env ?? null, staff);
  const conn = enabled && visible ? await readQboConnection(organizationId) : null;
  return {
    enabled,
    env: env?.env ?? null,
    visible,
    connected: !!conn,
    companyName: conn?.companyName ?? "",
    connectedAt: conn?.connectedAt ?? null,
    lastError: conn?.lastError ?? null,
    setup: conn?.setup ?? null,
    readsThisMonth: staff && enabled ? await qboReadsThisMonth() : null,
    connectHref: "/api/integrations/quickbooks/connect",
  };
}

/* ── the setup questions ──────────────────────────────────────────────── */

const SELLABLE = new Set(["Service", "NonInventory"]);

/** A refusal in the office's words; a sign-out (401) is remembered on the card so it says "connect again". */
async function faultWords(organizationId: string, err: unknown): Promise<string> {
  if (!(err instanceof QboApiError)) return "QuickBooks didn't answer. Try again in a minute.";
  if (err.status === 401) await patchQboConnection(organizationId, { lastError: err.words }).catch(() => null);
  return err.words;
}

/** The products/services the shop can pick and the income accounts a new one can book to — two reads, never stored. */
export async function qboSetupChoices(organizationId: string): Promise<{ ok: true; choices: QboChoices } | { ok: false; error: string }> {
  const door = await qboApiFor(organizationId);
  if (!door) return { ok: false, error: (await readQboConnection(organizationId))?.lastError ?? "QuickBooks is not connected." };
  try {
    const [items, accounts] = await Promise.all([
      door.api.query<QboItem>("Item", "select * from Item where Active = true maxresults 1000"),
      door.api.query<QboAccount>("Account", "select * from Account where AccountType = 'Income' and Active = true maxresults 1000"),
    ]);
    return {
      ok: true,
      choices: {
        items: items
          .filter((i) => i.Id && i.Name && SELLABLE.has(i.Type ?? ""))
          .map((i) => ({ id: i.Id, name: i.Name, incomeAccountName: i.IncomeAccountRef?.name ?? "" }))
          .sort((a, b) => a.name.localeCompare(b.name)),
        accounts: accounts
          .filter((a) => a.Id && a.Name)
          .map((a) => ({ id: a.Id, name: a.FullyQualifiedName || a.Name }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      },
    };
  } catch (err) {
    return { ok: false, error: await faultWords(organizationId, err) };
  }
}

/** Save the setup: an existing product/service (checked in QuickBooks), or "JobFlex work" made on the chosen income account. */
export async function saveQboSetup(
  organizationId: string,
  input: { itemId: string | null; incomeAccountId: string | null; startDate: string },
  byUserId: string,
): Promise<{ ok: true; setup: QboSetup } | { ok: false; error: string }> {
  const door = await qboApiFor(organizationId);
  if (!door) return { ok: false, error: (await readQboConnection(organizationId))?.lastError ?? "QuickBooks is not connected." };
  try {
    let item: QboItem | null = null;
    if (input.itemId) {
      item = await door.api.item(input.itemId);
      if (!item || item.Active === false || !SELLABLE.has(item.Type ?? "")) return { ok: false, error: "That product or service isn't in QuickBooks any more. Pick another." };
    } else {
      if (!input.incomeAccountId) return { ok: false, error: "Pick the income account for the new product or service." };
      // Already made on an earlier try? Use it rather than fail on QuickBooks' duplicate name.
      const [found] = await door.api.query<QboItem>("Item", `select * from Item where Name = ${qboQuote(QBO_NEW_ITEM_NAME)}`);
      item = found && found.Active !== false ? found : await door.api.createServiceItem(QBO_NEW_ITEM_NAME, input.incomeAccountId);
    }
    const setup: QboSetup = {
      itemId: item.Id,
      itemName: item.Name,
      incomeAccountName: item.IncomeAccountRef?.name ?? "",
      startDate: input.startDate,
      savedAt: new Date().toISOString(),
      savedById: byUserId,
    };
    await patchQboConnection(organizationId, { setup, lastError: null });
    return { ok: true, setup };
  } catch (err) {
    return { ok: false, error: await faultWords(organizationId, err) };
  }
}
