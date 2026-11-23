import "server-only";
// BUSINESS ADVISOR · THE METER, KEPT (2026-11-23, stage 5; the rules are ./meter). Two kinds of SyncState row:
//   advisor:ceiling          the daily ceiling in cents (no row = the default, $10)
//   advisor:spend:<day>      what the Advisor's model calls cost on that UTC day, in cents
// The whole Advisor shares one total (it is an internal test with a handful of testers). JobFlex's own AI meter
// (lib/sdk/openai meteredFetch → the company's API spend) keeps counting as it always does, beside this one.
import { db } from "@/lib/db";
import { cleanCeiling, cleanSpent, dayKey, mayAsk, DEFAULT_CEILING_CENTS } from "./meter";

const CEILING_KEY = "advisor:ceiling";
const spendKey = (day: string) => `advisor:spend:${day}`;

export type MeterRead = { day: string; spentCents: number; ceilingCents: number; open: boolean };

export async function readMeter(now = new Date()): Promise<MeterRead> {
  const day = dayKey(now);
  try {
    const [c, s] = await Promise.all([db.syncState.findUnique({ where: { key: CEILING_KEY }, select: { cursor: true } }), db.syncState.findUnique({ where: { key: spendKey(day) }, select: { cursor: true } })]);
    const ceilingCents = c ? cleanCeiling(c.cursor) : DEFAULT_CEILING_CENTS;
    const spentCents = cleanSpent(s?.cursor);
    return { day, spentCents, ceilingCents, open: mayAsk(spentCents, ceilingCents) };
  } catch {
    // A meter that cannot be read lets nothing through.
    return { day, spentCents: 0, ceilingCents: 0, open: false };
  }
}

/** Adds what one call cost to today's total. */
export async function addSpend(cents: number, now = new Date()): Promise<void> {
  const add = cleanSpent(cents);
  if (!add) return;
  const key = spendKey(dayKey(now));
  const row = await db.syncState.findUnique({ where: { key }, select: { cursor: true } });
  const next = String(Math.round((cleanSpent(row?.cursor) + add) * 100) / 100);
  await db.syncState.upsert({ where: { key }, create: { key, cursor: next }, update: { cursor: next } });
}

export async function setCeiling(cents: number): Promise<number> {
  const v = cleanCeiling(cents);
  await db.syncState.upsert({ where: { key: CEILING_KEY }, create: { key: CEILING_KEY, cursor: String(v) }, update: { cursor: String(v) } });
  return v;
}
