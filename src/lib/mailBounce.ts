// THE UNDELIVERABLE LIST — the database half (2026-12-02; the words and the rules are lib/mailBounceShared).
//
// SyncState `mailBounce:<address>` (no schema change), written by the support-mail cron (lib/supportMail/run) from a
// delivery report that says the address does not exist; read by the two senders (lib/sdk/resend sendEmail,
// lib/email/orgSend sendOrgEmail) before every letter that the person did not ask for; shown on the admin's user card,
// Admin → Mail → Do not email, and to the person themselves (lib/emailFix). The do-not-email rows of source "bounce"
// written before this list existed (lib/mailBlock) are read as bounces too.
//
// No "server-only" import: lib/sdk/resend loads this lazily and stays importable from scripts.
import { MAIL_BLOCK_PREFIX, mailBlockKey, normalizeEmail, parseMailBlock } from "./mailBlockShared";
import { MAIL_BOUNCE_PREFIX, bounceFromLegacy, mailBounceDayKey, mailBounceKey, parseMailBounce, type MailBounce } from "./mailBounceShared";

async function database() {
  return (await import("@/lib/db")).db;
}

/** The undeliverable addresses among these (lower case), with their records. Throws when the list cannot be read. */
export async function bouncedAmong(addresses: readonly string[]): Promise<Map<string, MailBounce>> {
  const emails = [...new Set(addresses.map((a) => normalizeEmail(a)).filter((a): a is string => !!a))];
  const out = new Map<string, MailBounce>();
  if (!emails.length) return out;
  const db = await database();
  const rows = await db.syncState.findMany({ where: { key: { in: [...emails.map(mailBounceKey), ...emails.map(mailBlockKey)] } }, select: { key: true, cursor: true } });
  // The do-not-email list's own bounce rows first, so a record of this list wins over them.
  for (const r of rows) {
    if (!r.key.startsWith(MAIL_BLOCK_PREFIX)) continue;
    const email = r.key.slice(MAIL_BLOCK_PREFIX.length);
    const b = parseMailBlock(email, r.cursor);
    if (b?.source === "bounce") out.set(email, bounceFromLegacy(email, b.reason, b.at));
  }
  for (const r of rows) {
    if (!r.key.startsWith(MAIL_BOUNCE_PREFIX)) continue;
    const email = r.key.slice(MAIL_BOUNCE_PREFIX.length);
    const b = parseMailBounce(email, r.cursor);
    if (b) out.set(email, b);
  }
  return out;
}

export async function readMailBounce(address: string): Promise<MailBounce | null> {
  const email = normalizeEmail(address);
  if (!email) return null;
  return (await bouncedAmong([email])).get(email) ?? null;
}

/** A report said the address does not exist: write it, or count one more report on it. False: not an address. */
export async function writeMailBounce(address: string, report: { code: string; why: string; at?: Date }): Promise<boolean> {
  const email = normalizeEmail(address);
  if (!email) return false;
  const db = await database();
  const at = (report.at ?? new Date()).toISOString();
  const prev = await db.syncState.findUnique({ where: { key: mailBounceKey(email) }, select: { cursor: true } });
  const old = prev ? parseMailBounce(email, prev.cursor) : null;
  const record = { code: report.code, why: report.why.slice(0, 200), at, first: old?.first || at, count: (old?.count ?? 0) + 1 };
  const cursor = JSON.stringify(record);
  await db.syncState.upsert({ where: { key: mailBounceKey(email) }, create: { key: mailBounceKey(email), cursor }, update: { cursor } });
  return true;
}

/** The address was proven (a code from it typed back) or an admin took it off: it gets letters again. The do-not-email
 *  list's old bounce row goes with it; a person's own unsubscribe there is never touched. */
export async function removeMailBounce(address: string): Promise<boolean> {
  const email = normalizeEmail(address);
  if (!email) return false;
  const db = await database();
  const { count } = await db.syncState.deleteMany({ where: { key: mailBounceKey(email) } });
  const legacy = await db.syncState.findUnique({ where: { key: mailBlockKey(email) }, select: { cursor: true } });
  let gone = 0;
  if (legacy && parseMailBlock(email, legacy.cursor)?.source === "bounce") gone = (await db.syncState.deleteMany({ where: { key: mailBlockKey(email) } })).count;
  return count + gone > 0;
}

/** The list, newest first (both kinds of row); `q` narrows by part of the address. */
export async function listMailBounces(opts: { q?: string; take?: number } = {}): Promise<MailBounce[]> {
  const db = await database();
  const q = (opts.q ?? "").trim().toLowerCase();
  const rows = await db.syncState.findMany({
    where: { key: q ? { startsWith: MAIL_BOUNCE_PREFIX, contains: q } : { startsWith: MAIL_BOUNCE_PREFIX } },
    orderBy: { updatedAt: "desc" },
    take: Math.min(opts.take ?? 1000, 2000),
    select: { key: true, cursor: true },
  });
  return rows.map((r) => parseMailBounce(r.key.slice(MAIL_BOUNCE_PREFIX.length), r.cursor)).filter((b): b is MailBounce => !!b);
}

/** One report of any kind counted on its UTC day, by code ("4.2.2": 3). Never throws. */
export async function countBounceReport(code: string, cls: string, at = new Date()): Promise<void> {
  try {
    const db = await database();
    const key = mailBounceDayKey(at.toISOString().slice(0, 10));
    const row = await db.syncState.findUnique({ where: { key }, select: { cursor: true } });
    let day: { codes: Record<string, number>; classes: Record<string, number> } = { codes: {}, classes: {} };
    try {
      if (row) {
        const v = JSON.parse(row.cursor) as Partial<typeof day>;
        day = { codes: v.codes ?? {}, classes: v.classes ?? {} };
      }
    } catch {
      /* a broken row starts again */
    }
    const c = code || "?";
    day.codes[c] = (day.codes[c] ?? 0) + 1;
    day.classes[cls] = (day.classes[cls] ?? 0) + 1;
    const cursor = JSON.stringify(day);
    await db.syncState.upsert({ where: { key }, create: { key, cursor }, update: { cursor } });
  } catch (err) {
    console.warn("[mail-bounce] report not counted:", err instanceof Error ? err.message : err);
  }
}
