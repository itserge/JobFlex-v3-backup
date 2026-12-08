import "server-only";
// BUSINESS ADVISOR · THE METER, KEPT (2026-11-23, stage 5; the rules are ./meter). Two kinds of SyncState row:
//   advisor:ceiling          the daily ceiling in cents (no row = the default, $10)
//   advisor:spend:<day>      what the Advisor's model calls cost on that UTC day, in cents
// The whole Advisor shares one total; stage 20 (the founder's choice for the pilot) adds each company's own total
// and limit inside it:
//   advisor:orgceiling          each company's daily limit in cents (no row = the default, $2)
//   advisor:orgspend:<day>:<org> what one company's model calls cost that day
// A call made for a company (`org`) asks both limits and is added to both totals; a call made for no company (the
// admin's test bench) asks and adds to the overall one only. JobFlex's own AI meter (lib/sdk/openai meteredFetch →
// the company's API spend) keeps counting as it always does, beside this one.
import { db } from "@/lib/db";
import { cleanCeiling, cleanSpent, dayKey, mayAsk, DEFAULT_CEILING_CENTS, DEFAULT_COMPANY_CEILING_CENTS } from "./meter";

const CEILING_KEY = "advisor:ceiling";
const ORG_CEILING_KEY = "advisor:orgceiling";
const spendKey = (day: string) => `advisor:spend:${day}`;
const orgSpendKey = (day: string, org: string) => `advisor:orgspend:${day}:${org}`;

export type MeterRead = { day: string; spentCents: number; ceilingCents: number; open: boolean; /** Stage 20: the company's own total and limit, when the call is made for one. */ company: { spentCents: number; ceilingCents: number; open: boolean } | null };

export async function readMeter(now = new Date(), org: string | null = null): Promise<MeterRead> {
  const day = dayKey(now);
  try {
    const [c, s, oc, os] = await Promise.all([
      db.syncState.findUnique({ where: { key: CEILING_KEY }, select: { cursor: true } }),
      db.syncState.findUnique({ where: { key: spendKey(day) }, select: { cursor: true } }),
      org ? db.syncState.findUnique({ where: { key: ORG_CEILING_KEY }, select: { cursor: true } }) : null,
      org ? db.syncState.findUnique({ where: { key: orgSpendKey(day, org) }, select: { cursor: true } }) : null,
    ]);
    const ceilingCents = c ? cleanCeiling(c.cursor) : DEFAULT_CEILING_CENTS;
    const spentCents = cleanSpent(s?.cursor);
    const company = org ? { spentCents: cleanSpent(os?.cursor), ceilingCents: oc ? cleanCeiling(oc.cursor) : DEFAULT_COMPANY_CEILING_CENTS, open: false } : null;
    if (company) company.open = mayAsk(company.spentCents, company.ceilingCents);
    return { day, spentCents, ceilingCents, open: mayAsk(spentCents, ceilingCents) && (company ? company.open : true), company };
  } catch {
    // A meter that cannot be read lets nothing through.
    return { day, spentCents: 0, ceilingCents: 0, open: false, company: null };
  }
}

async function addTo(key: string, add: number): Promise<void> {
  const row = await db.syncState.findUnique({ where: { key }, select: { cursor: true } });
  const next = String(Math.round((cleanSpent(row?.cursor) + add) * 100) / 100);
  await db.syncState.upsert({ where: { key }, create: { key, cursor: next }, update: { cursor: next } });
}

/** Adds what one call cost to today's total — and to the company's, when it was made for one. */
export async function addSpend(cents: number, now = new Date(), org: string | null = null): Promise<void> {
  const add = cleanSpent(cents);
  if (!add) return;
  const day = dayKey(now);
  await addTo(spendKey(day), add);
  if (org) await addTo(orgSpendKey(day, org), add);
}

/** Stage 20: each company's daily limit, set in Admin. */
export async function setCompanyCeiling(cents: number): Promise<number> {
  const v = cleanCeiling(cents);
  await db.syncState.upsert({ where: { key: ORG_CEILING_KEY }, create: { key: ORG_CEILING_KEY, cursor: String(v) }, update: { cursor: String(v) } });
  return v;
}

export async function readCompanyCeiling(): Promise<number> {
  const row = await db.syncState.findUnique({ where: { key: ORG_CEILING_KEY }, select: { cursor: true } }).catch(() => null);
  return row ? cleanCeiling(row.cursor) : DEFAULT_COMPANY_CEILING_CENTS;
}

export async function setCeiling(cents: number): Promise<number> {
  const v = cleanCeiling(cents);
  await db.syncState.upsert({ where: { key: CEILING_KEY }, create: { key: CEILING_KEY, cursor: String(v) }, update: { cursor: String(v) } });
  return v;
}
