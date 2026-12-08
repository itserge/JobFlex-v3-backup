import "server-only";
// ONE OPERATOR REQUEST, TIMED — THE SERVER PART (2026-12-02; the pure part and the why are in ./traceShape).
//
// A request runs inside a trace: an id made when it arrives (the Trace ID) and a list of stages as they finish. The
// trace rides along with the request itself (node's AsyncLocalStorage), so the engine, the tools and the database
// client all add to the same one without being handed it. The database client (lib/db) asks, per query, whether a
// trace is open and tells it how long the query took: every query a request made is counted, whoever made it.
//
// Nothing here may slow or break a request: a stage is timed around work that runs anyway, the row is written after
// the answer has gone, and a database without the table yet (before its SQL is applied) only loses the measurement.
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { TRACE_ID_RE, cleanClientTimes, parseClientTimes, stageTimes, type ClientTimes, type Span, type TraceKind, type TraceRow } from "@/lib/assistant/traceShape";

const MAX_SPANS = 80;
const SLOWEST = 5;

interface Facts {
  organizationId: string | null;
  userId: string | null;
  channel: string | null;
  kind: TraceKind;
  spoken: boolean;
  ok: boolean;
  engine: string | null;
  model: string | null;
  rounds: number;
  tools: string[];
  toolsShown: number;
  promptTokens: number;
  cachedTokens: number;
  modelFirstMs: number | null;
}

export interface LiveTrace {
  id: string;
  entry: string;
  t0: number;
  spans: Span[];
  first: number | null;
  reply: number | null;
  dbCount: number;
  dbMs: number;
  slow: Array<{ q: string; ms: number }>;
  facts: Facts;
  /** Closed: nothing more is added to it. Its whole time is fixed at that moment. */
  closed: boolean;
  totalMs: number | null;
  saved: boolean;
  /** What the database client calls for every query made while this trace is open. */
  query: (model: string | undefined, operation: string, ms: number) => void;
}

// On globalThis, like the database client and the trial lock's notes (lib/db, lib/trialLock): the client's hook and
// this module must share ONE store even when they are reached through different copies of the module.
const STORE = "__jobflexOperatorTraceStore";
const TIMER = "__jobflexQueryTimer";
const g = globalThis as unknown as Record<string, unknown>;
const store: AsyncLocalStorage<LiveTrace> = (g[STORE] as AsyncLocalStorage<LiveTrace> | undefined) ?? new AsyncLocalStorage<LiveTrace>();
g[STORE] = store;
g[TIMER] = () => {
  const t = store.getStore();
  return t && !t.closed ? t.query : undefined;
};

const now = () => performance.now();

export function beginTrace(entry: string): LiveTrace {
  const t: LiveTrace = {
    id: `op_${randomBytes(8).toString("hex")}`,
    entry,
    t0: now(),
    spans: [],
    first: null,
    reply: null,
    dbCount: 0,
    dbMs: 0,
    slow: [],
    facts: { organizationId: null, userId: null, channel: null, kind: "quick", spoken: false, ok: true, engine: null, model: null, rounds: 0, tools: [], toolsShown: 0, promptTokens: 0, cachedTokens: 0, modelFirstMs: null },
    closed: false,
    totalMs: null,
    saved: false,
    query: () => undefined,
  };
  t.query = (model, operation, ms) => {
    if (t.closed) return;
    t.dbCount++;
    t.dbMs += ms;
    // The few slowest, by name: which table and which kind of query — never its values.
    if (t.slow.length < SLOWEST || ms > t.slow[t.slow.length - 1].ms) {
      t.slow.push({ q: `${model ?? "raw"}.${operation}`, ms: Math.round(ms) });
      t.slow.sort((a, b) => b.ms - a.ms);
      if (t.slow.length > SLOWEST) t.slow.length = SLOWEST;
    }
  };
  return t;
}

/** Run work inside a trace: everything it awaits adds to that trace. */
export function inTrace<T>(t: LiveTrace, fn: () => Promise<T>): Promise<T> {
  return store.run(t, fn);
}

export function currentTrace(): LiveTrace | null {
  const t = store.getStore();
  return t && !t.closed ? t : null;
}

export function currentTraceId(): string | null {
  return currentTrace()?.id ?? null;
}

/** A stage starts now; call what comes back when it is over. Outside a trace it does nothing. */
export function startSpan(name: string): () => void {
  const t = currentTrace();
  if (!t) return () => undefined;
  const at = now();
  let done = false;
  return () => {
    if (done || t.closed) return;
    done = true;
    if (t.spans.length < MAX_SPANS) t.spans.push({ n: name, at: Math.round(at - t.t0), ms: Math.round(now() - at) });
  };
}

/** Time work that is already under way (or about to be): its result and its failure pass through untouched. */
export function span<T>(name: string, work: Promise<T>): Promise<T> {
  const stop = startSpan(name);
  return work.finally(stop);
}

/** The first sign of life handed to the page, and the answer's words handed to it: each noted once. */
export function traceMark(what: "first" | "reply"): void {
  const t = currentTrace();
  if (!t || t[what] !== null) return;
  t[what] = Math.round(now() - t.t0);
}

export function traceFacts(facts: Partial<Facts>): void {
  const t = currentTrace();
  if (t) Object.assign(t.facts, facts);
}

export function traceTool(name: string): void {
  const t = currentTrace();
  if (t && t.facts.tools.length < 40) t.facts.tools.push(name);
}

let keepOffUntil = 0;

/** The request is over: from here on nothing is added to its trace, and its whole time is what the clock says now. */
export function closeTrace(t: LiveTrace): void {
  if (t.closed) return;
  t.totalMs = Math.round(now() - t.t0);
  t.closed = true;
}

/** The request is over: the trace is closed and its row written, once. Never throws; a request nobody was resolved
 *  for (not signed in) leaves no row. */
export async function endTrace(t: LiveTrace): Promise<void> {
  closeTrace(t);
  if (t.saved) return;
  t.saved = true;
  const totalMs = t.totalMs ?? 0;
  const f = t.facts;
  if (!f.organizationId || !f.userId || Date.now() < keepOffUntil) return;
  const stages = stageTimes(t.spans);
  try {
    await db.assistantTrace.create({
      data: {
        id: t.id,
        organizationId: f.organizationId,
        userId: f.userId,
        channel: f.channel ?? "app",
        entry: t.entry,
        kind: f.kind,
        spoken: f.spoken,
        ok: f.ok,
        engine: f.engine,
        model: f.model,
        rounds: f.rounds,
        tools: f.tools.join(",").slice(0, 600),
        toolsShown: f.toolsShown,
        promptTokens: f.promptTokens,
        cachedTokens: f.cachedTokens,
        totalMs,
        replyMs: t.reply,
        firstMs: t.first,
        authMs: stages.auth,
        startMs: stages.start,
        contextMs: stages.context,
        modelMs: stages.model,
        modelFirstMs: f.modelFirstMs === null ? null : Math.round(f.modelFirstMs),
        toolMs: stages.tool,
        keepMs: stages.keep,
        feedMs: stages.feed,
        dbCount: t.dbCount,
        dbMs: Math.round(t.dbMs),
        spansJson: JSON.stringify({ s: t.spans, q: t.slow }).slice(0, 8000),
      },
      select: { id: true },
    });
  } catch (err) {
    // A database without the table yet, or one that is down: the measurement is lost, the request is not. Said once,
    // then left alone for ten minutes.
    keepOffUntil = Date.now() + 10 * 60_000;
    console.warn(`[assistant] trace ${t.id} not kept: ${err instanceof Error ? err.message.slice(0, 160) : String(err)}`);
  }
}

/** Closed now; the row is written after the answer has gone (Next's `after`), or — outside a request (a script, a
 *  check, the minute job) — right away. */
function endLater(t: LiveTrace): void {
  closeTrace(t);
  void import("next/server")
    .then(({ after }) => after(() => endTrace(t)))
    .catch(() => endTrace(t));
}

/**
 * Run a whole request inside a trace of its own — unless one is open already (the route that tells a turn as it
 * happens opens it before the sign-in is read), in which case the work simply joins it.
 */
export async function withTrace<T>(entry: string, fn: () => Promise<T>): Promise<T> {
  if (store.getStore()) return fn();
  const t = beginTrace(entry);
  try {
    return await inTrace(t, fn);
  } catch (err) {
    t.facts.ok = false;
    t.facts.kind = "error";
    throw err;
  } finally {
    endLater(t);
  }
}

// ── reading them back ───────────────────────────────────────────────────────

const ROW = {
  id: true,
  createdAt: true,
  channel: true,
  entry: true,
  kind: true,
  spoken: true,
  ok: true,
  engine: true,
  model: true,
  rounds: true,
  tools: true,
  toolsShown: true,
  promptTokens: true,
  cachedTokens: true,
  totalMs: true,
  replyMs: true,
  firstMs: true,
  authMs: true,
  startMs: true,
  contextMs: true,
  modelMs: true,
  modelFirstMs: true,
  toolMs: true,
  keepMs: true,
  feedMs: true,
  dbCount: true,
  dbMs: true,
  clientJson: true,
} as const;

/** The newest traces since a moment — every company's (the platform admin's page). At most `take`. */
export async function readTraces(since: Date, take = 5000): Promise<TraceRow[]> {
  const rows = await db.assistantTrace.findMany({ where: { createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, take, select: ROW });
  return rows.map(({ clientJson, createdAt, ...r }) => ({ ...r, createdAt: createdAt.toISOString(), client: parseClientTimes(clientJson) }));
}

/** One trace's stages in full, for the admin page's "slowest" rows. */
export async function readTraceSpans(id: string): Promise<{ spans: Span[]; slow: Array<{ q: string; ms: number }> } | null> {
  if (!TRACE_ID_RE.test(id)) return null;
  const row = await db.assistantTrace.findUnique({ where: { id }, select: { spansJson: true } });
  if (!row) return null;
  try {
    const v = JSON.parse(row.spansJson) as { s?: Span[]; q?: Array<{ q: string; ms: number }> };
    return { spans: Array.isArray(v.s) ? v.s : [], slow: Array.isArray(v.q) ? v.q : [] };
  } catch {
    return { spans: [], slow: [] };
  }
}

/** The page's own times for a request it made (the wait after the last word, the writing down, the voice): kept on
 *  that person's own trace, once. Returns whether a row took them. */
export async function noteClientTimes(id: string, userId: string, raw: unknown): Promise<boolean> {
  if (!TRACE_ID_RE.test(id)) return false;
  const times: ClientTimes | null = cleanClientTimes(raw);
  if (!times) return false;
  try {
    const r = await db.assistantTrace.updateMany({ where: { id, userId, clientJson: null }, data: { clientJson: JSON.stringify(times) } });
    return r.count === 1;
  } catch {
    return false;
  }
}

export const TRACE_KEEP_DAYS = 30;

/** Traces older than thirty days go (the hourly slot of the Operator's minute job). */
export async function pruneTraces(nowAt = new Date()): Promise<number> {
  try {
    const r = await db.assistantTrace.deleteMany({ where: { createdAt: { lt: new Date(nowAt.getTime() - TRACE_KEEP_DAYS * 86_400_000) } } });
    return r.count;
  } catch {
    return 0;
  }
}
