import "server-only";
// THE OPERATOR'S SPEED, AS THE ADMIN PAGE SHOWS IT (2026-12-02): the traces of the last day, week and month
// (lib/assistant/trace) put into typical / slow / worst per stage, checked against the targets, with the slowest
// requests listed by their Trace ID. Nothing is synthesised: every number is a request that really ran. A database
// without the table yet (before its SQL is applied) reads as "not ready", never as an error on the page.
import { readTraces } from "@/lib/assistant/trace";
import { byWay, summarize, type TraceRow, type TraceSummary, type WayRow } from "@/lib/assistant/traceShape";

const DAY_MS = 86_400_000;
/** The newest this many traces of the month are read; a busier month is summarised from them and the page says so. */
export const SPEED_ROWS_MAX = 5000;

export interface SpeedPeriod {
  id: "24h" | "7d" | "30d";
  words: string;
  summary: TraceSummary;
  /** the same requests by the way they took (lib/assistant/route) */
  ways: WayRow[];
}

export interface OperatorSpeed {
  ready: boolean;
  generatedAt: string;
  /** more requests ran this month than were read */
  capped: boolean;
  periods: SpeedPeriod[];
  /** the newest requests, newest first — "I just asked something: where is it?" */
  latest: TraceRow[];
  /** the week's slowest requests, slowest first */
  slowest: TraceRow[];
}

export function speedFrom(rows: readonly TraceRow[], now: Date, capped = false): OperatorSpeed {
  const since = (days: number) => rows.filter((r) => now.getTime() - Date.parse(r.createdAt) <= days * DAY_MS);
  const week = since(7);
  return {
    ready: true,
    generatedAt: now.toISOString(),
    capped,
    periods: [
      { id: "24h", words: "Last 24 hours", summary: summarize(since(1)), ways: byWay(since(1)) },
      { id: "7d", words: "Last 7 days", summary: summarize(week), ways: byWay(week) },
      { id: "30d", words: "Last 30 days", summary: summarize(since(30)), ways: byWay(since(30)) },
    ],
    latest: [...rows].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 10),
    slowest: [...week].sort((a, b) => (b.replyMs ?? b.totalMs) - (a.replyMs ?? a.totalMs)).slice(0, 10),
  };
}

export async function operatorSpeed(now = new Date()): Promise<OperatorSpeed> {
  try {
    const rows = await readTraces(new Date(now.getTime() - 30 * DAY_MS), SPEED_ROWS_MAX);
    return speedFrom(rows, now, rows.length >= SPEED_ROWS_MAX);
  } catch {
    return { ready: false, generatedAt: now.toISOString(), capped: false, periods: [], latest: [], slowest: [] };
  }
}
