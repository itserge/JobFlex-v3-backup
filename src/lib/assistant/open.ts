import "server-only";
// WHO HAS THE ASSISTANT YET (owner, 2026-11-04: just me first — the same rule as the
// website estimators' "do not publish to all users till I tested it in admin
// account", lib/webEstimatorServer). Until the owner opens it, only platform admins
// see and use the Assistant: the rows, the panel, the page, Settings → Assistant,
// texts and calls. One switch, in Settings → Assistant (platform admins only),
// opens it to every account. Asked by lib/assistant/actor refusal(), so every path
// is closed the same way.
import { db } from "@/lib/db";

const OPEN_KEY = "assistant:open";

/** True once the owner opened the Assistant to every account. */
export async function assistantOpenToAll(): Promise<boolean> {
  const row = await db.syncState.findUnique({ where: { key: OPEN_KEY }, select: { cursor: true } }).catch(() => null);
  return row?.cursor === "1";
}

export async function setAssistantOpenToAll(on: boolean): Promise<void> {
  if (on) await db.syncState.upsert({ where: { key: OPEN_KEY }, create: { key: OPEN_KEY, cursor: "1" }, update: { cursor: "1" } });
  else await db.syncState.deleteMany({ where: { key: OPEN_KEY } });
}

/** May this person use the Assistant now: everyone once it's open, platform admins before. */
export async function assistantOpenFor(userId: string): Promise<boolean> {
  // Asked together (2026-12-02): one round trip to the database instead of two in a row on every request.
  const [all, u] = await Promise.all([assistantOpenToAll(), db.user.findUnique({ where: { id: userId }, select: { isPlatformAdmin: true } }).catch(() => null)]);
  return all || Boolean(u?.isPlatformAdmin);
}

/** THE OPERATOR'S OWN SCREEN (/operator, components/v3/operator-app — owner, 2026-12-03: "we need to start
 *  implementing this interface. For admin for now, for tests"): a platform admin's, whatever the switch above says,
 *  until the owner opens it. One rule; the page asks it, and nothing else opens the screen. */
export async function operatorAppFor(userId: string): Promise<boolean> {
  const u = await db.user.findUnique({ where: { id: userId }, select: { isPlatformAdmin: true } }).catch(() => null);
  return Boolean(u?.isPlatformAdmin);
}
