// POST /api/assistant/speed-test — THE OPERATOR'S SPEED TEST, TOLD A ROW AT A TIME (2026-12-02, lib/assistant/bench).
// Platform admins only. Eight everyday questions asked the long way and the short way with the real AI model and the
// admin's own company's records; each row comes back as it finishes (JSON lines), so the page fills while it runs —
// a run takes about a minute. Nothing is changed, nothing is kept in a conversation, nothing counts toward a plan.
// It carries its own auth — the middleware does not match /api — and refuses a request another site started.
//
// {test: "tools"} runs THE TOOL TEST instead (2026-12-02): every tool's example sentences asked with every tool
// shown and with the fitted list — the model's first step only, nothing looked up, nothing changed — to count how
// often it picks the right tool each way. About a minute, around ten cents of AI use.
import { after, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { actorFor, actorForSession, type AssistantActor } from "@/lib/assistant/actor";
import { runSpeedTest, runToolTest, type SpeedTestEvent, type ToolTestEvent } from "@/lib/assistant/bench";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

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

/** One run at a time on a server: a second click while one runs is told so, and spends nothing. */
let running = false;

export async function POST(req: Request) {
  if (!sameSite(req)) return NextResponse.json({ error: "Not allowed from there." }, { status: 403 });
  let admin: Awaited<ReturnType<typeof requirePlatformAdmin>>;
  try {
    admin = await requirePlatformAdmin();
  } catch {
    return NextResponse.json({ error: "Platform admins only." }, { status: 403 });
  }
  // Whose records the look-ups read: the admin's own company — the one open in this browser, else their first.
  let actor: AssistantActor | null = await actorForSession().catch(() => null);
  if (actor && actor.userId !== admin.id) actor = null;
  if (!actor) {
    const seat = await db.membership.findFirst({ where: { userId: admin.id, organization: { deletedAt: null } }, orderBy: { createdAt: "asc" }, select: { organizationId: true } });
    actor = seat ? await actorFor(seat.organizationId, admin.id, "app") : null;
  }
  if (!actor) return NextResponse.json({ error: "Your admin account has no company of its own to ask about. Sign in to JobFlex as a company first." }, { status: 400 });
  if (running) return NextResponse.json({ error: "A test is already running. Give it a minute." }, { status: 409 });
  const asked = (await req.json().catch(() => null)) as { test?: unknown } | null;
  const tools = asked?.test === "tools";
  running = true;
  const who = actor;

  const encoder = new TextEncoder();
  const out: { to: ReadableStreamDefaultController<Uint8Array> | null } = { to: null };
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      out.to = c;
    },
    cancel() {
      out.to = null;
    },
  });
  const send = (ev: SpeedTestEvent | ToolTestEvent) => {
    if (!out.to) return;
    try {
      out.to.enqueue(encoder.encode(`${JSON.stringify(ev)}\n`));
    } catch {
      out.to = null;
    }
  };
  const work = (async () => {
    try {
      if (tools) {
        const run = await runToolTest(who, send);
        console.info(`[assistant] tool test by ${admin.id}: ${run.rows.length} rows on ${run.model}`);
        send({ t: "done", run });
      } else {
        const run = await runSpeedTest(who, send);
        console.info(`[assistant] speed test by ${admin.id}: ${run.rows.length} rows on ${run.model}`);
        send({ t: "done", run });
      }
    } catch (err) {
      console.error(`[assistant] ${tools ? "tool" : "speed"} test failed: ${err instanceof Error ? err.message.slice(0, 300) : String(err)}`);
      send({ t: "error", error: err instanceof Error ? err.message.slice(0, 200) : "The test didn't run." });
    } finally {
      running = false;
      try {
        out.to?.close();
      } catch {
        /* closed already */
      }
      out.to = null;
    }
  })();
  after(work);
  return new Response(body, { status: 200, headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" } });
}
