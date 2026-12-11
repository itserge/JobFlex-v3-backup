// /api/assistant/feed — THE CONVERSATION AS IT IS NOW, AND THE VOICE THE BOARD KEEPS (2026-12-08).
//   GET                → {feed, build}
//   GET ?tasks=1       → {tasks}          (the person's own changes of the last week — the board's history)
//   POST {say: voice}  → {say}            (the voice picked by ear on the board's menu; null = the company's own)
//   POST {conversation: "new" | id} → {feed}  (2026-12-10, lib/assistant/threads: a new conversation, or back to a kept one)
//
// The board read the conversation, and kept its voice, through the panel's server actions; a page from an older
// version of the app can lose those the moment a new one goes live, and each waits behind the others — a reading
// every second and a half stood in the way of a tap (lib/assistant/tap). These are addresses, the same in every
// version. `build` is the version answering: a board from an older one brings itself up to date when it is
// next opened (components/v3/operator-app/use-operator-many). Own auth — the middleware does not match /api.
import { NextResponse } from "next/server";
import { z } from "zod";
import { actorForSession, requireOperator } from "@/lib/assistant/actor";
import { readFeed, readTasks } from "@/lib/assistant/engine";
import { sameSite, serverBuild } from "@/lib/assistant/tap";
import { VOICES } from "@/lib/aiDesk/shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(req: Request) {
  try {
    const actor = await actorForSession();
    if (new URL(req.url).searchParams.get("tasks")) return NextResponse.json({ tasks: await readTasks(actor) }, { headers: NO_STORE });
    return NextResponse.json({ feed: await readFeed(actor), build: serverBuild() }, { headers: NO_STORE });
  } catch {
    return NextResponse.json({ error: "Not signed in." }, { status: 403, headers: NO_STORE });
  }
}

export async function POST(req: Request) {
  if (!sameSite(req)) return NextResponse.json({ error: "Not allowed from there." }, { status: 403 });
  const body = await req.json().catch(() => null);
  const thread = z.object({ conversation: z.string().min(1).max(40) }).safeParse(body);
  if (thread.success) {
    try {
      const actor = await actorForSession();
      await requireOperator(actor);
      const { newThread, openThread } = await import("@/lib/assistant/threads");
      if (thread.data.conversation === "new") await newThread(actor);
      else if (!(await openThread(actor, thread.data.conversation))) return NextResponse.json({ error: "That conversation is no longer kept." }, { status: 404 });
      return NextResponse.json({ feed: await readFeed(actor) }, { headers: NO_STORE });
    } catch {
      return NextResponse.json({ error: "That conversation could not be opened." }, { status: 403 });
    }
  }
  const parsed = z.object({ say: z.enum(VOICES).nullable() }).safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "That voice couldn't be read." }, { status: 400 });
  try {
    const actor = await actorForSession();
    await requireOperator(actor);
    const { readPrefs, writePrefs } = await import("@/lib/assistant/prefs");
    const before = await readPrefs(actor.organizationId, actor.userId);
    await writePrefs(actor.organizationId, actor.userId, { ...before, say: parsed.data.say });
    return NextResponse.json({ say: parsed.data.say });
  } catch {
    return NextResponse.json({ error: "That voice could not be kept." }, { status: 403 });
  }
}
