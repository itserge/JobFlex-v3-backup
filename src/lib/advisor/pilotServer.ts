import "server-only";
// BUSINESS ADVISOR · THE PILOT TERMS, ACCEPTED (2026-11-27, stage 20 part 1; the words are ./pilot). One SyncState row
// per person per company: `advisor:pilot:<org>:<user>`. Written only by that person (actions/advisor acceptAdvisorPilot),
// read by the Advisor's page, its actions and its recording route before anything else is done.
import { db } from "@/lib/db";
import { PILOT_VERSION, cleanPilot, type PilotAccept } from "./pilot";

const pilotKey = (org: string, userId: string) => `advisor:pilot:${org}:${userId}`;

export async function readPilot(org: string, userId: string): Promise<PilotAccept | null> {
  const row = await db.syncState.findUnique({ where: { key: pilotKey(org, userId) }, select: { cursor: true } }).catch(() => null);
  if (!row?.cursor) return null;
  try {
    return cleanPilot(JSON.parse(row.cursor));
  } catch {
    return null;
  }
}

export async function acceptPilot(org: string, userId: string, now: Date): Promise<PilotAccept> {
  const accept: PilotAccept = { at: now.toISOString(), version: PILOT_VERSION };
  const cursor = JSON.stringify(accept);
  await db.syncState.upsert({ where: { key: pilotKey(org, userId) }, create: { key: pilotKey(org, userId), cursor }, update: { cursor } });
  return accept;
}
