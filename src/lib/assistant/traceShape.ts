// ONE OPERATOR REQUEST, TIMED — THE PURE PART (2026-12-02). Owner's brief: "measure the time of every stage … add a
// unique Trace ID for every command … use p50, p95 and p99 … create a baseline before optimizing … do not claim a
// speed-up without measurements".
//
// A request to the Operator is a few stages one after another: who is asking (auth), what is kept and checked before
// the model (start), what the model is given (context), the model's rounds, the tools it called, keeping the answer,
// and reading the conversation back for the page (feed). Each is timed on the server as it happens, under one id —
// the Trace ID — that the page, the response header and the server log all carry. Every database query made inside
// the request is counted and timed too (lib/db → lib/assistant/trace).
//
// What a trace holds is names and times: the tools called, the model, how many tokens. Never the words said or
// answered. This file has no server import: the admin page's client code and the logic checks read it as it is.

/** A stage as it ran: its name, when it began (ms after the request began) and how long it took. */
export interface Span {
  n: string;
  at: number;
  ms: number;
}

/** The stages a request's time is split into, in the order they run. `other` is what is left of the whole. */
export const STAGES = ["auth", "start", "context", "model", "tool", "keep", "feed"] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_WORDS: Record<Stage | "other", string> = {
  auth: "Who is asking (sign-in, company, role)",
  start: "Before the model (the request kept, the plan and what waits checked)",
  context: "What the model is given (the conversation, the records, the tools)",
  model: "The AI model (all its rounds)",
  tool: "JobFlex's own work (the look-ups and changes it asked for)",
  keep: "Keeping the answer",
  feed: "Reading the conversation back for the page",
  other: "Everything else",
};

/** How a request was answered. */
export const TRACE_KINDS = ["model", "quick", "pick", "closed", "limit", "error"] as const;
export type TraceKind = (typeof TRACE_KINDS)[number];

/** A span's stage: "model" and "model:2" are the model, "tool:schedule" is a tool. */
export function stageOf(name: string): Stage | null {
  const head = name.split(":")[0];
  return (STAGES as readonly string[]).includes(head) ? (head as Stage) : null;
}

/**
 * How long each stage took on the clock. Stages run one after another, but the spans inside one may overlap (three
 * look-ups asked for at once): overlapping spans of a stage are merged, so three 100 ms look-ups made together are
 * 100 ms of waiting, not 300.
 */
export function stageTimes(spans: readonly Span[]): Record<Stage, number> {
  const out = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
  for (const stage of STAGES) {
    const mine = spans.filter((s) => stageOf(s.n) === stage && s.ms >= 0).map((s) => [s.at, s.at + s.ms] as const).sort((a, b) => a[0] - b[0]);
    let end = -Infinity;
    let total = 0;
    for (const [from, to] of mine) {
      if (to <= end) continue;
      total += to - Math.max(from, end);
      end = to;
    }
    out[stage] = Math.round(total);
  }
  return out;
}

/** The p-th percentile by nearest rank: of 20 values, p95 is the 19th smallest. Null for no values. */
export function percentile(values: readonly number[], p: number): number | null {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const rank = Math.ceil((Math.min(100, Math.max(0, p)) / 100) * sorted.length);
  return sorted[Math.max(0, rank - 1)];
}

export interface Pcts {
  n: number;
  p50: number | null;
  p95: number | null;
  p99: number | null;
  max: number | null;
}

export function pcts(values: readonly (number | null | undefined)[]): Pcts {
  const v = values.filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  return { n: v.length, p50: percentile(v, 50), p95: percentile(v, 95), p99: percentile(v, 99), max: v.length ? Math.max(...v) : null };
}

/** A trace as the summary reads it (the table's own columns; lib/assistant/trace readTraces). */
export interface TraceRow {
  id: string;
  createdAt: string;
  channel: string;
  entry: string;
  kind: string;
  spoken: boolean;
  ok: boolean;
  engine: string | null;
  model: string | null;
  rounds: number;
  tools: string;
  toolsShown: number;
  promptTokens: number;
  cachedTokens: number;
  totalMs: number;
  replyMs: number | null;
  firstMs: number | null;
  authMs: number;
  startMs: number;
  contextMs: number;
  modelMs: number;
  modelFirstMs: number | null;
  toolMs: number;
  keepMs: number;
  feedMs: number;
  dbCount: number;
  dbMs: number;
  /** The page's own times, when it told them: from the last word to the request going out, the writing down, the
   *  request to the answer, the answer to its sound. */
  client: ClientTimes | null;
}

export interface ClientTimes {
  sentMs: number | null;
  heardMs: number | null;
  answeredMs: number | null;
  voiceMs: number | null;
  /** Where the time went on the phone itself (2026-12-07, the Operator's board; absent on what was kept before):
   *  the recorder handing over the last piece once told to stop, how many pieces the request was written down in,
   *  and — where the answer's sound is asked for in parts — how long its first part took to be made and fetched. */
  cutMs?: number | null;
  pieces?: number | null;
  madeMs?: number | null;
  /** The live ears (2026-12-08, components/v3/deck-voice/live-ears): how long the last piece's words took after its
   *  turn was ended when they were the live ears' (absent: written down the way before), and what stood in their
   *  way as a number (use-deck-speech lists them). */
  liveMs?: number | null;
  liveFail?: number | null;
  /** …and what the service said about itself (2026-12-08, after the first real try came back only "refused"): its
   *  own error code and the message it was about (`commit:input_audio_buffer_commit_empty`), the same for the
   *  session's message, which of its events were seen at all (live-ears LIVE_SEEN, +128 when words came while they
   *  were said), and how many turns it ended by itself. Identifiers and counts — never anybody's words. */
  liveErr?: string | null;
  liveCfg?: string | null;
  liveSeen?: number | null;
  liveAuto?: number | null;
}

/** The page's times as it may send them: whole milliseconds between 0 and ten minutes, anything else dropped. */
export function cleanClientTimes(raw: unknown): ClientTimes | null {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Record<string, unknown>;
  const ms = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 600_000 ? Math.round(x) : null);
  const out: ClientTimes = { sentMs: ms(v.sentMs), heardMs: ms(v.heardMs), answeredMs: ms(v.answeredMs), voiceMs: ms(v.voiceMs) };
  if (!Object.values(out).some((x) => x !== null)) return null;
  // (the phone's own extra marks ride along only when they were told)
  const cutMs = ms(v.cutMs);
  const pieces = ms(v.pieces);
  const madeMs = ms(v.madeMs);
  const liveMs = ms(v.liveMs);
  const liveFail = typeof v.liveFail === "number" && Number.isInteger(v.liveFail) && v.liveFail >= 1 && v.liveFail <= 20 ? v.liveFail : null;
  // (an identifier of the service's — no spaces, so never a sentence)
  const code = (x: unknown): string | null => (typeof x === "string" && /^[a-z0-9_.:@|[\]-]{1,160}$/.test(x) ? x : null);
  const liveErr = code(v.liveErr);
  const liveCfg = code(v.liveCfg);
  const small = (x: unknown): number | null => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= 1000 ? x : null);
  const liveSeen = small(v.liveSeen);
  const liveAuto = small(v.liveAuto);
  return {
    ...out,
    ...(cutMs !== null ? { cutMs } : {}),
    ...(pieces !== null ? { pieces } : {}),
    ...(madeMs !== null ? { madeMs } : {}),
    ...(liveMs !== null ? { liveMs } : {}),
    ...(liveFail !== null ? { liveFail } : {}),
    ...(liveErr !== null ? { liveErr } : {}),
    ...(liveCfg !== null ? { liveCfg } : {}),
    ...(liveSeen !== null ? { liveSeen } : {}),
    ...(liveAuto !== null ? { liveAuto } : {}),
  };
}

export function parseClientTimes(json: string | null | undefined): ClientTimes | null {
  if (!json) return null;
  try {
    return cleanClientTimes(JSON.parse(json));
  } catch {
    return null;
  }
}

/** What the owner's brief asks of each operation (its §16), as the summary checks them. */
export interface Target {
  id: string;
  words: string;
  pct: 50 | 95;
  maxMs: number;
}

export const TARGETS: readonly Target[] = [
  { id: "db", words: "One database look-up, typical of a request's own", pct: 95, maxMs: 100 },
  { id: "first", words: "First sign of life on the page after a request", pct: 95, maxMs: 500 },
  { id: "quick", words: "A yes, a no or an undo, whole", pct: 95, maxMs: 500 },
  { id: "simple", words: "A simple request, whole (one look-up or none)", pct: 95, maxMs: 3000 },
  { id: "voice", words: "Spoken: from the last word to its voice", pct: 50, maxMs: 1000 },
];

export interface TargetResult extends Target {
  n: number;
  gotMs: number | null;
  /** null: nothing measured yet */
  met: boolean | null;
}

export interface TraceSummary {
  n: number;
  failed: number;
  /** by how it was answered */
  kinds: Record<string, number>;
  whole: Pcts;
  reply: Pcts;
  first: Pcts;
  stages: Record<Stage | "other", Pcts>;
  /** of the typical model request, each stage's share of the whole (0–100), from the medians */
  share: Record<Stage | "other", number>;
  model: { rounds: Pcts; perRound: Pcts; firstPiece: Pcts; promptTokens: Pcts; cachedPct: number | null; toolsShown: Pcts };
  db: { count: Pcts; ms: Pcts; perQuery: Pcts };
  client: { sent: Pcts; heard: Pcts; answered: Pcts; voice: Pcts; lastWordToVoice: Pcts };
  targets: TargetResult[];
  /** the tools called, most often first, with how long a call took */
  tools: Array<{ tool: string; n: number }>;
}

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

export function otherMs(r: Pick<TraceRow, "totalMs" | "authMs" | "startMs" | "contextMs" | "modelMs" | "toolMs" | "keepMs" | "feedMs">): number {
  return Math.max(0, r.totalMs - (r.authMs + r.startMs + r.contextMs + r.modelMs + r.toolMs + r.keepMs + r.feedMs));
}

/** The tools a trace called, as a list. */
export function toolsOf(r: Pick<TraceRow, "tools">): string[] {
  return r.tools ? r.tools.split(",").filter(Boolean) : [];
}

/**
 * A period's traces as the admin page shows them. The percentiles of the stages are over the requests the model
 * answered (a yes or a no has no model part and would pull every stage toward nothing); the whole is told for both.
 */
export function summarize(rows: readonly TraceRow[]): TraceSummary {
  const model = rows.filter((r) => r.kind === "model");
  const quick = rows.filter((r) => r.kind === "quick" || r.kind === "pick");
  const kinds: Record<string, number> = {};
  for (const r of rows) kinds[r.kind] = (kinds[r.kind] ?? 0) + 1;
  const stage = (pick: (r: TraceRow) => number) => pcts(model.map(pick));
  const stages: TraceSummary["stages"] = {
    auth: stage((r) => r.authMs),
    start: stage((r) => r.startMs),
    context: stage((r) => r.contextMs),
    model: stage((r) => r.modelMs),
    tool: stage((r) => r.toolMs),
    keep: stage((r) => r.keepMs),
    feed: stage((r) => r.feedMs),
    other: stage(otherMs),
  };
  const medians = Object.fromEntries(Object.entries(stages).map(([k, v]) => [k, v.p50 ?? 0])) as Record<Stage | "other", number>;
  const all = sum(Object.values(medians));
  const share = Object.fromEntries(Object.entries(medians).map(([k, v]) => [k, all ? Math.round((v / all) * 100) : 0])) as Record<Stage | "other", number>;
  const prompt = sum(model.map((r) => r.promptTokens));
  const cached = sum(model.map((r) => r.cachedTokens));
  const clients = rows.map((r) => r.client).filter((c): c is ClientTimes => c !== null);
  const lastWordToVoice = clients.map((c) => (c.sentMs !== null && c.answeredMs !== null && c.voiceMs !== null ? c.sentMs + c.answeredMs + c.voiceMs : null));
  const simple = model.filter((r) => toolsOf(r).length <= 1);
  const count = new Map<string, number>();
  for (const r of rows) for (const t of toolsOf(r)) count.set(t, (count.get(t) ?? 0) + 1);

  const measured: Record<string, Pcts> = {
    db: pcts(rows.filter((r) => r.dbCount > 0).map((r) => r.dbMs / r.dbCount)),
    first: pcts(model.map((r) => r.firstMs)),
    quick: pcts(quick.map((r) => r.totalMs)),
    simple: pcts(simple.map((r) => r.replyMs ?? r.totalMs)),
    voice: pcts(lastWordToVoice),
  };
  const targets: TargetResult[] = TARGETS.map((t) => {
    const m = measured[t.id];
    const got = m ? (t.pct === 50 ? m.p50 : m.p95) : null;
    return { ...t, n: m?.n ?? 0, gotMs: got === null ? null : Math.round(got), met: got === null ? null : got <= t.maxMs };
  });

  return {
    n: rows.length,
    failed: rows.filter((r) => !r.ok).length,
    kinds,
    whole: pcts(model.map((r) => r.totalMs)),
    reply: pcts(model.map((r) => r.replyMs ?? r.totalMs)),
    first: measured.first,
    stages,
    share,
    model: {
      rounds: pcts(model.map((r) => r.rounds)),
      perRound: pcts(model.filter((r) => r.rounds > 0).map((r) => r.modelMs / r.rounds)),
      firstPiece: pcts(model.filter((r) => r.rounds > 0 && r.modelFirstMs !== null).map((r) => (r.modelFirstMs as number) / r.rounds)),
      promptTokens: pcts(model.filter((r) => r.rounds > 0).map((r) => r.promptTokens / r.rounds)),
      cachedPct: prompt ? Math.round((cached / prompt) * 100) : null,
      toolsShown: pcts(model.map((r) => r.toolsShown)),
    },
    db: { count: pcts(model.map((r) => r.dbCount)), ms: pcts(model.map((r) => r.dbMs)), perQuery: measured.db },
    client: {
      sent: pcts(clients.map((c) => c.sentMs)),
      heard: pcts(clients.map((c) => c.heardMs)),
      answered: pcts(clients.map((c) => c.answeredMs)),
      voice: pcts(clients.map((c) => c.voiceMs)),
      lastWordToVoice: measured.voice,
    },
    targets,
    tools: [...count.entries()].map(([tool, n]) => ({ tool, n })).sort((a, b) => b.n - a.n || (a.tool < b.tool ? -1 : 1)),
  };
}

/** The way a request took, as its trace says (the engine's `engine` fact): the engine before, the new one's long way,
 *  the short way switched on but not a plain look-up, and the short way with the look-up made ahead. */
export const WAY_WORDS: Record<string, string> = {
  classic: "The engine before",
  new: "The long way",
  short: "Short way on, not a plain look-up",
  "short+ahead": "Short way: looked up ahead",
  "short+instant": "Short way: answered instantly, no model",
};

/** A way in plain words; "+fit" on the end is the fitted tool list (lib/assistant/route fitGroups). */
export function wayWords(way: string): string {
  const fit = way.endsWith("+fit");
  const base = fit ? way.slice(0, -4) : way;
  return `${WAY_WORDS[base] ?? base}${fit ? ", fewer tools" : ""}`;
}

export interface WayRow {
  way: string;
  words: string;
  n: number;
  reply: Pcts;
  rounds: number | null;
}

/** A period's model-answered requests by the way they took — the long way against the short one, from real use. */
export function byWay(rows: readonly TraceRow[]): WayRow[] {
  const groups = new Map<string, TraceRow[]>();
  for (const r of rows) {
    if (r.kind !== "model") continue;
    const way = r.engine ?? "classic";
    groups.set(way, [...(groups.get(way) ?? []), r]);
  }
  const order = Object.keys(WAY_WORDS).flatMap((w) => [w, `${w}+fit`]);
  return [...groups.entries()]
    .map(([way, rs]) => ({ way, words: wayWords(way), n: rs.length, reply: pcts(rs.map((r) => r.replyMs ?? r.totalMs)), rounds: percentile(rs.map((r) => r.rounds), 50) }))
    .sort((a, b) => (order.indexOf(a.way) + 99) % 99 - ((order.indexOf(b.way) + 99) % 99));
}

/** Milliseconds as the page prints them: 84 → "84 ms", 1840 → "1.84 s", nothing measured → "—". */
export function msWords(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;
}

/** A Trace ID as the Operator makes them: "op_" and sixteen hex digits. */
export const TRACE_ID_RE = /^op_[0-9a-f]{16}$/;
