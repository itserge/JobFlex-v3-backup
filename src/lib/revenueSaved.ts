import "server-only";
import { after } from "next/server";
import { db } from "@/lib/db";
import { readRevenueReport } from "@/lib/revenue-server";
import type { RevenueReport } from "@/lib/revenue-contract";

// THE REVENUE PAGE'S SAVED COPY (owner, 2026-11-04: "check why the revenue page in admin is loading forever"). The
// read walks all of Stripe's history — every subscription, invoice, payment, charge, refund and dispute, then a
// preview of each upcoming bill — and a slow one outlasted the page's five minutes, leaving "Reading subscriptions
// and payments from Stripe…" on screen for good. So the last good read is kept (SyncState), the page opens on it at
// once, and a new read runs after the response when it is over ten minutes old or Refresh is pressed — one at a time
// across instances. Only the very first read is waited for, and only so long; then the page says it is still reading
// and opens by itself when it is done. Callers check the platform admin first: nothing here does.
//
// 2026-11-22 (owner: "we're getting paid and it's not adding up"): the page still showed the read of Nov 16 — every
// read after it was cut off at the five-minute limit, so none was saved and nothing said so. Now a read has the
// page's 800 s (and the hourly timer's, app/api/cron/revenue), each part it passes is written on its mark, a read
// that died is kept with the part it was in (`revenueReport:stopped`), and an old copy says so on the page.

const SAVED = "revenueReport";
const READING = "revenueReport:reading";
/** The last read that died or failed, with how far it got. */
const STOPPED = "revenueReport:stopped";
/** A saved read younger than this is shown as it is. */
const FRESH_MS = 10 * 60_000;
/** With nothing saved, the page waits this long for the first read before saying it is still reading. */
const WAIT_MS = 25_000;
/** A read not finished by then has died with its function (the page's and the timer's maxDuration are 800 s). */
const READING_MS = 14 * 60_000;
/** After a failed read with nothing saved, the page says so for this long before trying again by itself. */
const FAILED_MS = 2 * 60_000;
/** A saved copy older than this, with the reads after it not finishing, is called out on the page. */
const STALE_MS = 2 * 60 * 60_000;

/** `parts`: each part of the read — its ms once done, null while it runs. */
type ReadMark = { startedAt: number; endedAt?: number; failed?: boolean; error?: string; parts?: Record<string, number | null> };
type StoppedMark = ReadMark & { noticedAt: number };
export type RevenueView = { kind: "report"; report: RevenueReport } | { kind: "reading" } | { kind: "failed" };

/** The last saved read as it stands, or null — for a page that borrows a figure from it (Admin → User activity: what a
 *  company pays). Never starts a read: that is the Revenue page's and the hourly timer's. */
export async function readSavedRevenueReport(): Promise<RevenueReport | null> {
  return readJson<RevenueReport>(SAVED);
}

async function readJson<T>(key: string): Promise<T | null> {
  const row = await db.syncState.findUnique({ where: { key } }).catch(() => null);
  if (!row) return null;
  try {
    return JSON.parse(row.cursor) as T;
  } catch {
    return null;
  }
}
async function writeJson(key: string, value: unknown): Promise<void> {
  const cursor = JSON.stringify(value);
  await db.syncState.upsert({ where: { key }, create: { key, cursor }, update: { cursor } });
}
/** This read's mark, written only while the mark is still this read's (its JSON always opens with its startedAt). */
async function writeOwnMark(mark: ReadMark): Promise<void> {
  await db.syncState.updateMany({ where: { key: READING, cursor: { startsWith: `{"startedAt":${mark.startedAt},` } }, data: { cursor: JSON.stringify(mark) } });
}
const isReading = (m: ReadMark | null) => !!m && !m.endedAt && Date.now() - m.startedAt < READING_MS;

/** A new read, saved when it lands — or null when another is already running. Wrapped, so awaiting this waits for
 *  the start, not the read. */
async function beginRead(): Promise<{ read: Promise<RevenueReport> } | null> {
  const before = await readJson<ReadMark>(READING);
  if (isReading(before)) return null;
  // The read before this one died with its function: keep where it was, for the page and for whoever looks.
  if (before && !before.endedAt) await writeJson(STOPPED, { ...before, noticedAt: Date.now() } satisfies StoppedMark).catch(() => {});
  const mark: ReadMark = { startedAt: Date.now(), parts: {} };
  await writeJson(READING, mark);
  // Each part's start and end on the mark, one write at a time, in order.
  let writing: Promise<void> = Promise.resolve();
  const progress = (part: string, ms: number | null) => {
    mark.parts![part] = ms;
    const snapshot: ReadMark = { ...mark, parts: { ...mark.parts } };
    writing = writing.then(() => writeOwnMark(snapshot)).catch(() => {});
  };
  const read = readRevenueReport(progress).then(
    async (report) => {
      await writing;
      await writeJson(SAVED, report);
      await writeOwnMark({ ...mark, endedAt: Date.now() });
      return report;
    },
    async (error: unknown) => {
      const words = error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 300) : "UnknownError";
      console.error("[revenue] read failed", words);
      await writing;
      const failed: ReadMark = { ...mark, endedAt: Date.now(), failed: true, error: words };
      await writeOwnMark(failed).catch(() => {});
      await writeJson(STOPPED, { ...failed, noticedAt: Date.now() } satisfies StoppedMark).catch(() => {});
      throw error;
    },
  );
  return { read };
}
/** The read keeps going after the response; its failure is logged in beginRead, never thrown at the page. */
const keepGoing = (read: Promise<RevenueReport>) => after(read.then(() => undefined, () => undefined));

/** When the saved copy is old and a read after it did not finish: when that read began and where it stopped. */
async function stalledOf(saved: RevenueReport, mark: ReadMark | null): Promise<RevenueReport["stalled"]> {
  const savedAt = Date.parse(saved.asOf);
  if (!(Date.now() - savedAt >= STALE_MS)) return undefined;
  const stopped = await readJson<StoppedMark>(STOPPED);
  const tries = [mark && !isReading(mark) ? mark : null, stopped]
    .filter((m): m is ReadMark => !!m && m.startedAt > savedAt && !(m.endedAt && !m.failed))
    .sort((a, b) => b.startedAt - a.startedAt);
  const last = tries[0];
  if (!last) return undefined;
  const open = Object.entries(last.parts ?? {}).filter(([, ms]) => ms === null).map(([part]) => part);
  return { triedAt: new Date(last.startedAt).toISOString(), stoppedIn: last.failed ? [last.error ?? "an error"] : open };
}

/** What the page shows: the saved read (and a new one started behind it when it is old), or the first read. */
export async function readRevenueView(): Promise<RevenueView> {
  const [saved, mark] = await Promise.all([readJson<RevenueReport>(SAVED), readJson<ReadMark>(READING)]);
  if (saved) {
    const stalled = await stalledOf(saved, mark).catch(() => undefined);
    const shown = (updating: boolean): RevenueView => ({ kind: "report", report: { ...saved, updating, ...(stalled ? { stalled } : {}) } });
    if (Date.now() - Date.parse(saved.asOf) > FRESH_MS && !isReading(mark)) {
      const begun = await beginRead();
      if (begun) keepGoing(begun.read);
      return shown(!!begun);
    }
    return shown(isReading(mark));
  }
  if (isReading(mark)) return { kind: "reading" };
  if (mark?.failed && mark.endedAt && Date.now() - mark.endedAt < FAILED_MS) return { kind: "failed" };
  const begun = await beginRead();
  if (!begun) return { kind: "reading" };
  const first = await Promise.race([begun.read.then((report) => report, () => "failed" as const), new Promise<null>((done) => setTimeout(() => done(null), WAIT_MS))]);
  if (first === "failed") return { kind: "failed" };
  if (first) return { kind: "report", report: first };
  keepGoing(begun.read);
  return { kind: "reading" };
}

/** Refresh pressed: a new read behind the saved one, unless one is running. */
export async function startRevenueRead(): Promise<void> {
  const begun = await beginRead();
  if (begun) keepGoing(begun.read);
}

/** The hourly timer (app/api/cron/revenue): a read waited for to the end, so the page opens on figures under an hour
 *  old even when nobody has opened it. Skipped while the saved copy is fresh or another read runs. */
export async function readRevenueOnTimer(freshMs = 45 * 60_000): Promise<"fresh" | "running" | "saved" | "failed"> {
  const saved = await readJson<RevenueReport>(SAVED);
  if (saved && Date.now() - Date.parse(saved.asOf) < freshMs) return "fresh";
  const begun = await beginRead();
  if (!begun) return "running";
  return begun.read.then(() => "saved" as const, () => "failed" as const);
}
