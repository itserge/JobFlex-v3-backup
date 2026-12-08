import "server-only";
// BUSINESS ADVISOR · THE FOUNDER'S TEST ROUND, KEPT (2026-11-24, stage 13 part 2; the tests and the report are
// ./round). One SyncState row, `advisor:round`: his verdict on each test, with a note, when and by whom. Nothing else
// is read or written here.
import { db } from "@/lib/db";
import { cleanRound, type Round } from "./round";

const KEY = "advisor:round";

export async function readRound(): Promise<Round> {
  const row = await db.syncState.findUnique({ where: { key: KEY }, select: { cursor: true } }).catch(() => null);
  if (!row?.cursor) return cleanRound(null);
  try {
    return cleanRound(JSON.parse(row.cursor));
  } catch {
    return cleanRound(null);
  }
}

export async function writeRound(round: Round): Promise<void> {
  const cursor = JSON.stringify(cleanRound(round));
  await db.syncState.upsert({ where: { key: KEY }, create: { key: KEY, cursor }, update: { cursor } });
}
