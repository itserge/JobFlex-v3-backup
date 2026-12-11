// WHAT A SCREEN OF THE OPERATOR ASKS THE SERVER FOR, BY ADDRESS (2026-12-08; lib/assistant/tap says why): the
// conversation as it is now, a yes or a no on a read-back, the week's changes, the voice it keeps. These were the
// panel's server actions: a page from an older version of the app can lose those the moment a new one goes live, and
// each waits its turn behind the others — the owner's Confirm that "still did not send" never reached the server.
// An address is the same in every version, and waits for nothing.
import type { AssistantFeed, FeedAction } from "@/lib/assistant/shared";

const FEED_URL = "/api/assistant/feed";
const ANSWER_URL = "/api/assistant/answer";
const JSON_POST = { method: "POST", headers: { "Content-Type": "application/json" } } as const;

/** The version of the app that last answered this page (Vercel's name for the deployment); null before any answer,
 *  and on a stand. */
let answeredBy: string | null = null;
export const serverBuildSeen = () => answeredBy;
const note = (build: unknown) => {
  if (typeof build === "string" && build) answeredBy = build;
};

/** The conversation as it is now. Throws when it could not be read. */
export async function feedNow(): Promise<AssistantFeed> {
  const res = await fetch(FEED_URL, { cache: "no-store" });
  const said = (await res.json().catch(() => null)) as { feed?: AssistantFeed; build?: unknown } | null;
  if (!res.ok || !said?.feed) throw new Error("The conversation could not be read.");
  note(said.build);
  return said.feed;
}

/** A new conversation, or back to a kept one (lib/assistant/threads); the conversation then open. Throws when it
 *  could not be done. */
export async function conversationTo(id: "new" | string): Promise<AssistantFeed> {
  const res = await fetch(FEED_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversation: id }) });
  const said = (await res.json().catch(() => null)) as { feed?: AssistantFeed } | null;
  if (!res.ok || !said?.feed) throw new Error("That conversation could not be opened.");
  return said.feed;
}

/** The person's own changes of the last week, newest first. Throws when they could not be read. */
export async function tasksNow(): Promise<FeedAction[]> {
  const res = await fetch(`${FEED_URL}?tasks=1`, { cache: "no-store" });
  const said = (await res.json().catch(() => null)) as { tasks?: FeedAction[] } | null;
  if (!res.ok || !Array.isArray(said?.tasks)) throw new Error("The changes could not be read.");
  return said.tasks;
}

export type TapResult = { ok: true; reply: string; feed: AssistantFeed } | { ok: false; error: string };

/** "Do it" / "Cancel" on a read-back. Throws only when the server could not be reached at all (the caller then
 *  reads the conversation to see where the change stands: a yes is never sent twice on a guess). */
export async function answerTap(input: { actionId: string; answer: "yes" | "no"; pin?: string; many?: boolean }): Promise<TapResult> {
  const res = await fetch(ANSWER_URL, { ...JSON_POST, body: JSON.stringify(input) });
  const said = (await res.json().catch(() => null)) as { ok?: unknown; reply?: unknown; feed?: AssistantFeed; error?: unknown; build?: unknown } | null;
  if (said?.ok === true && typeof said.reply === "string" && said.feed) {
    note(said.build);
    return { ok: true, reply: said.reply, feed: said.feed };
  }
  if (typeof said?.error === "string") return { ok: false, error: said.error };
  throw new Error(`The answer did not arrive (${res.status}).`);
}

/** Keep the voice picked by ear (null: the company's own). Throws when it could not be kept. */
export async function keepVoice(say: string | null): Promise<void> {
  const res = await fetch(FEED_URL, { ...JSON_POST, body: JSON.stringify({ say }) });
  if (!res.ok) throw new Error("That voice could not be kept.");
}
