// THE DESK'S CALL BACKS — the rows (server only). One per lead, SyncState `deskcb:<orgId>:<leadId>` (no schema
// change): what was promised, when it is due, and how it ended. lib/aiDesk/callBack writes a promise and sweeps the
// due ones; lib/aiDesk/leadCalls (the call itself) and lib/aiDesk/liveCall (a caller who rings in first) read and
// close them here — which is why the rows live apart from both.
import "server-only";
import { db } from "@/lib/db";
import { callBackCursor, callBackKey, CALL_BACK_PREFIX, parseCallBack, WAITING_MARK, type CallBack } from "./callBackShared";

export async function readCallBack(organizationId: string, leadId: string): Promise<CallBack | null> {
  const row = await db.syncState.findUnique({ where: { key: callBackKey(organizationId, leadId) }, select: { cursor: true } }).catch(() => null);
  return row ? parseCallBack(row.cursor) : null;
}

export async function writeCallBack(cb: CallBack): Promise<void> {
  const key = callBackKey(cb.organizationId, cb.leadId);
  const cursor = callBackCursor(cb);
  await db.syncState.upsert({ where: { key }, create: { key, cursor }, update: { cursor } });
}

/**
 * Change a call back — only while it is still the promise this event is about (`madeAt`), in one of the states the
 * event may move it from. A caller who asked again in the meantime has a new promise; an old event leaves it alone.
 */
export async function patchCallBack(organizationId: string, leadId: string, only: { madeAt?: string; from: ReadonlyArray<CallBack["status"]> }, change: Partial<CallBack>): Promise<CallBack | null> {
  const cur = await readCallBack(organizationId, leadId);
  if (!cur || !only.from.includes(cur.status) || (only.madeAt && cur.madeAt !== only.madeAt)) return null;
  const next = { ...cur, ...change };
  await writeCallBack(next);
  return next;
}

/** Every call back still waiting, soonest first (the sweep). */
export async function waitingCallBacks(take = 300): Promise<CallBack[]> {
  const rows = await db.syncState.findMany({ where: { key: { startsWith: CALL_BACK_PREFIX }, cursor: { contains: WAITING_MARK } }, select: { cursor: true }, take }).catch(() => []);
  return rows
    .map((r) => parseCallBack(r.cursor))
    .filter((c): c is CallBack => !!c && c.status === "waiting")
    .sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
}

/** The call back this company still owes this number, if any (a caller who rings in before it). */
export async function waitingCallBackFor(organizationId: string, e164: string): Promise<CallBack | null> {
  if (!e164) return null;
  const rows = await db.syncState
    .findMany({ where: { key: { startsWith: `${CALL_BACK_PREFIX}${organizationId}:` }, AND: [{ cursor: { contains: WAITING_MARK } }, { cursor: { contains: e164 } }] }, select: { cursor: true }, take: 5 })
    .catch(() => []);
  return rows.map((r) => parseCallBack(r.cursor)).find((c) => !!c && c.status === "waiting" && c.phone === e164) ?? null;
}
