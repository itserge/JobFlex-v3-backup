import "server-only";

// WHAT A CALL ASKED THE CALENDAR (2026-11-25, lib/aiDesk/callResult). The desk looks for open times with open_times
// and check_time; both are answered by the app (/api/desk/open-times, /api/desk/tool), so the app knows — while the
// call is still running — that the caller asked about a visit, which day and hour they named, and whether anything
// was open. Kept beside the call (SyncState `callasks:<callSid>`, no schema change) and taken into the call's outcome
// when it ends (lib/aiDesk/liveCall finishCall): a call that asked and booked nothing is "wanted a visit — not
// booked", not "answered".

import { db } from "@/lib/db";
import { addAsk, cleanAsks, type CallAsks } from "./callResult";

const key = (callSid: string) => `callasks:${callSid}`;

async function read(callSid: string): Promise<CallAsks | null> {
  const row = await db.syncState.findUnique({ where: { key: key(callSid) }, select: { cursor: true } }).catch(() => null);
  if (!row) return null;
  try {
    return cleanAsks(JSON.parse(row.cursor));
  } catch {
    return null;
  }
}

/** One look at the calendar on this call. Never throws: the caller is waiting for the times, not for this note. */
export async function noteCallAsk(callSid: string, more: Parameters<typeof addAsk>[1]): Promise<void> {
  if (!callSid) return;
  try {
    const next = JSON.stringify(addAsk(await read(callSid), more));
    await db.syncState.upsert({ where: { key: key(callSid) }, create: { key: key(callSid), cursor: next }, update: { cursor: next } });
  } catch (err) {
    console.warn("[desk] call ask not noted:", err instanceof Error ? err.message : err);
  }
}

/** What the call asked, taken off the scratch row — the call is over. */
export async function takeCallAsks(callSid: string): Promise<CallAsks | null> {
  const asks = await read(callSid);
  await db.syncState.deleteMany({ where: { key: key(callSid) } }).catch(() => null);
  return asks;
}
