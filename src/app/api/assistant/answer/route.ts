// POST /api/assistant/answer — A YES OR A NO ON A READ-BACK, FROM THE OPERATOR'S BOARD (2026-12-08).
// {actionId, answer: "yes" | "no", pin?, many?} → {ok: true, reply, feed, build} | {ok: false, error}.
//
// The board's Confirm and Don't do it. They were the panel's server action (actions/assistant answerAssistant); on
// the owner's phone the tap never arrived — a server action is called by a name only its own build has, and waits
// its turn behind the page's other server actions (lib/assistant/tap says it in full). This address is the same in
// every version and waits for nothing. The work is the action's own (answerTap): the person resolved from the
// session, the read-back theirs or nothing happens, money still asks for the PIN. It carries its own auth — the
// middleware does not match /api.
import { NextResponse } from "next/server";
import { actorForSession } from "@/lib/assistant/actor";
import { answerInput, answerTap, sameSite, serverBuild } from "@/lib/assistant/tap";
import { span, withTrace } from "@/lib/assistant/trace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: Request) {
  if (!sameSite(req)) return NextResponse.json({ ok: false, error: "Not allowed from there." }, { status: 403 });
  const parsed = answerInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "That answer couldn't be read." }, { status: 400 });
  try {
    // Timed like every request (lib/assistant/trace): a tap is one, and what it runs is its `tool` stage.
    const done = await withTrace("answer", async () => {
      const actor = await span("auth", actorForSession());
      return answerTap(actor, parsed.data);
    });
    return NextResponse.json({ ok: true, reply: done.reply, feed: done.feed, build: serverBuild() });
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    if (name === "UnauthorizedError" || name === "NoOrgError") return NextResponse.json({ ok: false, error: "You're signed out. Sign in and try again." }, { status: 403 });
    console.warn(`[assistant] a tap's answer failed: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`);
    return NextResponse.json({ ok: false, error: "That didn't go through. Try again." }, { status: 500 });
  }
}
