import "server-only";
// THE OPERATOR'S CONVERSATIONS, READ AND KEPT (2026-12-10; what they are: lib/assistant/threadsShared). One SyncState
// row per person — no schema change. Nobody who never started a new conversation has one: for them the conversation
// is the one stream, exactly as before.
import { db } from "@/lib/db";
import type { AssistantActor } from "@/lib/assistant/actor";
import { parseThreads, spansWhere, startThread, switchThread, titleFrom, type Thread, type Threads } from "@/lib/assistant/threadsShared";

const PREFIX = "assistant:threads:";
const keyOf = (a: Pick<AssistantActor, "organizationId" | "userId">) => `${PREFIX}${a.organizationId}:${a.userId}`;
type Who = Pick<AssistantActor, "organizationId" | "userId">;

export async function readThreads(actor: Who): Promise<Threads | null> {
  const row = await db.syncState.findUnique({ where: { key: keyOf(actor) }, select: { cursor: true } }).catch(() => null);
  return parseThreads(row?.cursor);
}

async function writeThreads(actor: Who, state: Threads): Promise<void> {
  const key = keyOf(actor);
  const cursor = JSON.stringify(state);
  await db.syncState.upsert({ where: { key }, create: { key, cursor }, update: { cursor } });
}

const mine = (actor: Who) => ({ organizationId: actor.organizationId, userId: actor.userId });
const openOf = (state: Threads | null): Thread | null => (state ? (state.list.find((t) => t.id === state.current) ?? null) : null);

/** The messages of the conversation open now — every message, for someone with no conversations. */
export function messagesWhere(actor: Who, state: Threads | null): Record<string, unknown> {
  const open = openOf(state);
  return open ? { ...mine(actor), ...spansWhere(open) } : mine(actor);
}

/** The open conversation's name, from its first request, the first time it has one. */
export async function nameOpen(actor: Who, state: Threads | null, firstAsked: string | null): Promise<void> {
  const open = openOf(state);
  const title = titleFrom(firstAsked);
  if (!state || !open || open.title || !title) return;
  await writeThreads(actor, { ...state, list: state.list.map((t) => (t.id === open.id ? { ...t, title } : t)) }).catch(() => undefined);
}

/** A conversation let go of: its words cleared. A row the monthly command count reads stays, empty; the rest go. */
async function forget(actor: Who, t: Thread): Promise<void> {
  const where = { ...mine(actor), ...spansWhere(t) };
  await db.assistantMessage.deleteMany({ where: { ...where, countsAsCommand: false } });
  await db.assistantMessage.updateMany({ where: { ...where, countsAsCommand: true }, data: { body: "", metaJson: null } });
}

const said = (actor: Who, state: Threads | null) => db.assistantMessage.count({ where: messagesWhere(actor, state) });

/** "New conversation". Nothing happens when the open one has nothing in it yet. */
export async function newThread(actor: Who, now = new Date()): Promise<void> {
  const state = await readThreads(actor);
  if ((await said(actor, state)) === 0) return;
  const before = state ? null : ((await db.assistantMessage.findFirst({ where: { ...mine(actor), direction: "IN" }, orderBy: { createdAt: "desc" }, select: { body: true } }))?.body ?? null);
  const { state: next, dropped } = startThread(state, now, `t${now.getTime().toString(36)}`, before);
  await writeThreads(actor, next);
  for (const t of dropped) await forget(actor, t).catch((err) => console.warn(`[assistant] a conversation could not be cleared: ${err instanceof Error ? err.message : String(err)}`));
}

/** Back to a kept conversation. The one left, if nothing was ever said in it, is not kept. */
export async function openThread(actor: Who, id: string, now = new Date()): Promise<boolean> {
  const state = await readThreads(actor);
  if (!state || !state.list.some((t) => t.id === id)) return false;
  if (id === state.current) return true;
  const empty = (await said(actor, state)) === 0;
  const moved = switchThread(state, id, now);
  await writeThreads(actor, empty ? { ...moved, list: moved.list.filter((t) => t.id !== state.current) } : moved);
  return true;
}
