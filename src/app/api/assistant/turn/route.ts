// POST /api/assistant/turn — ONE REQUEST TO THE OPERATOR, TOLD AS IT HAPPENS (2026-11-22). Owner, with a
// competitor's ad of an AI on a live call: "the AI operator is so slow … make it work beautiful and responsive as it
// shows on this video". The panel's own action (actions/assistant askAssistant) answers only when the whole turn is
// over and the conversation has been read again; this route answers the same turn a line at a time (JSON lines,
// lib/assistant/stream): each look-up as it starts and ends, the answer's words as the model writes them, a
// read-back the moment it is planned, then `reply` — the words to say, before the conversation is read — and `done`
// with the conversation. The turn itself is the engine's own (lib/assistant/engine handleTurn): every tool's gate is
// asked inside it, per tool, exactly as for the action.
//
// {warm: true} asks nothing: the sheet opened or the microphone came on, and the server gets ready for the first
// request (engine warmTurn). It carries its own auth — the middleware does not match /api.
//
// TIMED (2026-12-02, lib/assistant/trace): the request runs inside a trace opened before the sign-in is read, so the
// sign-in, the turn's own stages and the conversation read back are one measurement under one Trace ID — in the
// X-Operator-Trace header, on the `done` line and in the server log. {trace, client} is the page telling its own
// times for a request it made (the wait after the last word, the writing down, the voice): kept on that trace.
import { after, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { actorForSession } from "@/lib/assistant/actor";
import { handleTurn, readFeed, warmTurn } from "@/lib/assistant/engine";
import type { TurnEvent } from "@/lib/assistant/stream";
import { beginTrace, endTrace, inTrace, noteClientTimes, span, traceFacts, traceMark } from "@/lib/assistant/trace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// `heard` (2026-11-22): on the live voice line, what a speech-to-text model wrote for the words the voice model made the request from.
// `many` / `about` (2026-12-07): asked on the Operator's board, beside other requests — and the read-back it changes
// (lib/assistant/many; the engine honours `many` only for a person whose Operator is that screen).
const askInput = z.object({ text: z.string().trim().min(1).max(1200), spoken: z.boolean().optional(), heard: z.string().trim().max(600).optional(), many: z.boolean().optional(), about: z.string().min(1).max(64).optional() });

/** A page of this site asked: a browser sends Origin with every POST, and another site's is refused (the session
 *  cookie alone is never the whole permission to start a turn). */
function sameSite(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  if (!sameSite(req)) return NextResponse.json({ error: "Not allowed from there." }, { status: 403 });
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    raw = null;
  }
  if (raw && typeof raw === "object" && typeof (raw as { trace?: unknown }).trace === "string") {
    // The page's own times: only the signed-in person's own trace takes them, and only once.
    const session = await auth().catch(() => null);
    const userId = session?.user?.id;
    if (!userId) return NextResponse.json({ error: "Not signed in." }, { status: 403 });
    return NextResponse.json({ ok: await noteClientTimes((raw as { trace: string }).trace, userId, (raw as { client?: unknown }).client) });
  }
  let actor: Awaited<ReturnType<typeof actorForSession>>;
  if (raw && typeof raw === "object" && (raw as { warm?: unknown }).warm === true) {
    try {
      actor = await actorForSession();
    } catch {
      return NextResponse.json({ error: "Not signed in." }, { status: 403 });
    }
    // Answered at once; the getting ready goes on behind the answer. Not a request: not timed as one.
    after(warmTurn(actor).then(() => undefined));
    return NextResponse.json({ ok: true });
  }
  const trace = beginTrace("turn");
  try {
    actor = await inTrace(trace, () => span("auth", actorForSession()));
  } catch {
    return NextResponse.json({ error: "Not signed in." }, { status: 403 });
  }
  const parsed = askInput.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "Say or type what you need." }, { status: 400 });

  const encoder = new TextEncoder();
  /** The page's end of the answer; null once it went away or the answer is over. */
  const out: { to: ReadableStreamDefaultController<Uint8Array> | null } = { to: null };
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      out.to = c;
    },
    cancel() {
      // The page went away: the turn still runs to its end (the answer is in the conversation when they come back).
      out.to = null;
    },
  });
  const send = (line: unknown) => {
    if (!out.to) return;
    try {
      out.to.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
    } catch {
      out.to = null;
    }
  };
  const work = inTrace(trace, async () => {
    try {
      traceFacts({ organizationId: actor.organizationId, userId: actor.userId, channel: actor.channel });
      const turn = await handleTurn({ actor, text: parsed.data.text, spoken: parsed.data.spoken, heard: parsed.data.heard || null, many: parsed.data.many === true, about: parsed.data.about ?? null, onEvent: (ev: TurnEvent) => send(ev) });
      // The words first: the page says them while the conversation is read.
      send({ t: "reply", reply: turn.reply, proposed: turn.proposed, running: turn.running ?? null });
      traceMark("first");
      traceMark("reply");
      const feed = await span("feed", readFeed(actor));
      // How long it took, for the readout — only while this person is on the new engine (lib/assistant/speed).
      send({ t: "done", ok: true, reply: turn.reply, feed, running: turn.running ?? null, speed: turn.speed?.engine === "new" ? turn.speed : null, trace: trace.id });
    } catch (err) {
      traceFacts({ ok: false, kind: "error" });
      console.error(`[assistant] turn failed (${trace.id}): ${err instanceof Error ? err.message.slice(0, 300) : String(err)}`);
      send({ t: "done", ok: false, error: "That didn't go through. Try again in a minute.", trace: trace.id });
    } finally {
      try {
        out.to?.close();
      } catch {
        /* closed already */
      }
      out.to = null;
      // The answer has gone: the trace's row is written now, behind it.
      await endTrace(trace);
    }
  });
  // Kept alive to its end even when nobody reads the answer any more.
  after(work);
  return new Response(body, {
    status: 200,
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no", "X-Operator-Trace": trace.id },
  });
}
