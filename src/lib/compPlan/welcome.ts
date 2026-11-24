// THE COMPLIMENTARY PLAN'S WELCOME FILM (owner, 2026-11-24: "pop up and start playing when they get first time to their
// dashboard … only in this complementary plan … a button … what's included in my plan"). Server only.
//
// Seen once per person in a company, on any device (owner's choice: "per account, any device"): a SyncState row
// `compWelcome:<orgId>:<userId>` written when the film first opens by itself — no schema change, the same kind of row as
// lib/ownerName's `ownerNameDue:<userId>`. The top bar's "What's included in my plan" opens it again at any time.
import "server-only";
import { db } from "@/lib/db";

export const compWelcomeKey = (organizationId: string, userId: string) => `compWelcome:${organizationId}:${userId}`;

/** The film has opened by itself for this person in this company before. An unreadable answer is "seen": a database
 *  hiccup must not throw the film over every page. */
export async function compWelcomeSeen(organizationId: string, userId: string): Promise<boolean> {
  try {
    return Boolean(await db.syncState.findUnique({ where: { key: compWelcomeKey(organizationId, userId) }, select: { key: true } }));
  } catch {
    return true;
  }
}

/** Remember it (the first time only — the day it was first shown is kept). */
export async function markCompWelcomeSeen(organizationId: string, userId: string): Promise<void> {
  const key = compWelcomeKey(organizationId, userId);
  await db.syncState.upsert({ where: { key }, create: { key, cursor: new Date().toISOString() }, update: {} });
}
