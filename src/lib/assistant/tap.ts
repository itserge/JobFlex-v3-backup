// A TAP ON A READ-BACK, AND THE CONVERSATION AS IT IS NOW — one body for the panel's actions (actions/assistant) and
// for the board's own routes (/api/assistant/answer, /api/assistant/feed, 2026-12-08).
//
// WHY THE BOARD HAS ROUTES OF ITS OWN. Owner, 2026-12-08: "I'm just manually confirming, and it's still not sending."
// His tap never reached the server: no answer was timed and no "Do it" was kept. The tap was a server action, and a
// server action can be lost before a line of ours runs, two ways. It is called by a name its own build gives it: a
// new version of the app had gone live seven minutes before, and the board on his phone — a home-screen app that
// stays open for days — was the page of the version before. And it waits its turn behind every other server action
// of the page: the board read the conversation through one every second and a half while an estimate was built.
// Which of the two it was cannot be told from here; neither can happen to a route, which is called by an address no
// version changes and waits for nothing. So everything the board asks of the server goes to an address: a request
// (/api/assistant/turn), a yes or a no, the conversation, the voice it keeps.
import "server-only";
import { z } from "zod";
import type { AssistantActor } from "@/lib/assistant/actor";
import { approve, callOff, readFeed } from "@/lib/assistant/engine";
import { packMeta, type AssistantFeed } from "@/lib/assistant/shared";
import { span, traceFacts } from "@/lib/assistant/trace";
import { db } from "@/lib/db";

// `many` (2026-12-07): answered on the Operator's board, where other read-backs may wait beside this one (lib/assistant/many).
export const answerInput = z.object({ actionId: z.string().min(1).max(64), answer: z.enum(["yes", "no"]), pin: z.string().regex(/^\d{4}$/).optional(), many: z.boolean().optional() });
export type AnswerInput = z.infer<typeof answerInput>;

/** "Do it" / "Cancel" on a read-back. The answer is kept in the conversation as if typed, so the log reads the same
 *  on every channel; the read-back card itself carries the action (its stamp turns Done / Cancelled), so these two
 *  lines are plain ones. Called inside a trace (lib/assistant/trace): what it runs is its `tool` stage. */
export async function answerTap(actor: AssistantActor, input: AnswerInput): Promise<{ reply: string; feed: AssistantFeed }> {
  traceFacts({ organizationId: actor.organizationId, userId: actor.userId, channel: actor.channel, kind: "quick" });
  const { actionId, answer, pin } = input;
  const keep = (direction: "IN" | "OUT", body: string, meta: string | null = null) =>
    db.assistantMessage.create({ data: { organizationId: actor.organizationId, userId: actor.userId, channel: actor.channel, direction, body, ...(meta ? { metaJson: meta } : {}) }, select: { id: true } });
  // The PIN itself is never kept in the conversation.
  const [tap, many] = await span("start", Promise.all([keep("IN", answer === "yes" ? (pin ? "Do it (with PIN)" : "Do it") : "Cancel"), input.many ? import("@/lib/assistant/open").then((m) => m.operatorAppFor(actor.userId)) : false]));
  const stopped = answer === "yes" ? 0 : await span("tool:cancel", callOff(actor, actionId));
  const reply = answer === "yes" ? await span("tool:approve", approve(actor, actionId, new Date(), pin ?? null, { many })) : stopped > 1 ? "OK — I won't do any of it." : stopped ? "OK — I won't do it." : "That's no longer waiting.";
  // The reply names the tap it answers and the change it was on (shared MessageMeta `re`, `about`): other requests
  // may be answered around it, and other read-backs may wait beside that one.
  await span("keep", keep("OUT", reply, packMeta({ re: tap.id, about: actionId })));
  return { reply, feed: await span("feed", readFeed(actor)) };
}

/** The version of the app this server is (Vercel names every deployment); null on a laptop. The board compares it
 *  with the one its own page came from (components/v3/operator-app/use-operator-many). OPERATOR_BUILD_ID is a
 *  stand's own name for its version (qa/walks/operator-board.walk.ts) — never VERCEL_DEPLOYMENT_ID there: next.config
 *  stamps that one onto every asset. */
export function serverBuild(): string | null {
  return process.env.VERCEL_DEPLOYMENT_ID?.trim() || process.env.OPERATOR_BUILD_ID?.trim() || null;
}

/** A page of this site asked: a browser sends Origin with every POST, and another site's is refused (the session
 *  cookie alone is never the whole permission to change something). */
export function sameSite(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
