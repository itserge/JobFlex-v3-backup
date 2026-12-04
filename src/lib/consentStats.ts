import "server-only";
// THE COOKIE BANNER'S OWN COUNT (owner, 2026-11-30: "how many saw it, accepted, refused, did not choose; the US
// apart"). PostHog cannot be the count: a visitor in an opt-in country sends it nothing before a yes, and one who
// refuses analytics must not be reported to it — so the banner posts each of its moments to api/consent, and the
// number is kept HERE: one counter per day, country, model and moment (SyncState `consent:<day>:<CC>:<model>:<ev>`,
// the cursor is the count — no schema change). Nothing about the person: no id, no IP, no user agent.
//   shown      the banner opened by itself (once per browser — the page marks it)
//   accept     "Accept all" (or Manage → Save with anything on)
//   essential  "Essential only" (or Manage → Save with everything off)
//   dns        the footer's "Do not sell or share"
import { db } from "@/lib/db";
import type { ConsentMode } from "@/lib/consent";

export const CONSENT_MOMENTS = ["shown", "accept", "essential", "dns"] as const;
export type ConsentMoment = (typeof CONSENT_MOMENTS)[number];
const PREFIX = "consent:";
const KEEP_DAYS = 120;

/** ISO 3166-1 alpha-2 as Vercel sends it, else "ZZ" (no header — a local stand). */
export function countryOf(header: string | null | undefined): string {
  const c = (header ?? "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(c) ? c : "ZZ";
}

const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/** One more of this moment today. Never throws; a count lost is a count lost. */
export async function countConsent(ev: ConsentMoment, mode: ConsentMode, country: string, now = new Date()): Promise<void> {
  const key = `${PREFIX}${dayOf(now)}:${country}:${mode}:${ev}`;
  try {
    for (let i = 0; i < 4; i++) {
      const row = await db.syncState.findUnique({ where: { key }, select: { cursor: true } });
      if (!row) {
        try {
          await db.syncState.create({ data: { key, cursor: "1" } });
          return;
        } catch {
          continue; // another request made it first — add to it
        }
      }
      const n = Number(row.cursor);
      const next = String((Number.isSafeInteger(n) && n >= 0 ? n : 0) + 1);
      // Only if nobody added in between; else read again.
      const done = await db.syncState.updateMany({ where: { key, cursor: row.cursor }, data: { cursor: next } });
      if (done.count) return;
    }
  } catch {
    /* the page never hears of it */
  }
}

export interface ConsentTally { shown: number; accept: number; essential: number; dns: number; undecided: number }
export interface ConsentSummary {
  days: number;
  from: string;
  to: string;
  all: ConsentTally;
  us: ConsentTally;
  optin: ConsentTally;
  /** Countries by banners shown, the first eight. */
  countries: Array<{ country: string } & ConsentTally>;
}

const blank = (): ConsentTally => ({ shown: 0, accept: 0, essential: 0, dns: 0, undecided: 0 });
const settle = (t: ConsentTally): ConsentTally => ({ ...t, undecided: Math.max(0, t.shown - t.accept - t.essential) });

/** The last `days` days (UTC days, today included). Also drops counters older than KEEP_DAYS. */
export async function consentSummary(days = 7, now = new Date()): Promise<ConsentSummary> {
  const from = dayOf(new Date(now.getTime() - (days - 1) * 86_400_000));
  const to = dayOf(now);
  const rows = await db.syncState.findMany({ where: { key: { gte: `${PREFIX}${from}`, lte: `${PREFIX}${to}:￿` } }, select: { key: true, cursor: true } }).catch(() => []);
  const all = blank(), us = blank(), optin = blank();
  const by = new Map<string, ConsentTally>();
  for (const r of rows) {
    const [, day, country, mode, ev] = r.key.split(":");
    const n = Number(r.cursor);
    if (!day || day < from || day > to || !Number.isSafeInteger(n) || n <= 0) continue;
    if (!(CONSENT_MOMENTS as readonly string[]).includes(ev)) continue;
    const m = ev as ConsentMoment;
    all[m] += n;
    if (country === "US") us[m] += n;
    if (mode === "optin") optin[m] += n;
    const c = by.get(country) ?? blank();
    c[m] += n;
    by.set(country, c);
  }
  const old = dayOf(new Date(now.getTime() - KEEP_DAYS * 86_400_000));
  void db.syncState.deleteMany({ where: { key: { gte: PREFIX, lt: `${PREFIX}${old}` } } }).catch(() => undefined);
  const countries = [...by.entries()].map(([country, t]) => ({ country, ...settle(t) })).sort((a, b) => b.shown - a.shown).slice(0, 8);
  return { days, from, to, all: settle(all), us: settle(us), optin: settle(optin), countries };
}
