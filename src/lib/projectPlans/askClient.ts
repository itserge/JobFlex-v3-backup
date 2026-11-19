"use client";
// ASK THE PLAN — the browser's half (2026-11-18; the rules are ./ask, the server's calls actions/projectPlanAsk).
// The set is opened HERE: the file comes down once through the office's stream, pdf.js draws its sheets
// (lib/plans/pdfClient — the Blueprint estimator's own reader), and only the few sheets a question needs travel to
// the reader, one request each. So a 60 MB set is never sent anywhere whole.
//
//   open → index (once per plan: a sheet's own words, or one quick look at a scan) → pick → read → the list
import { openPlanFiles, type PlanPage } from "@/lib/plans/pdfClient";
import { fitImages, pool } from "@/lib/plans/readClient";
import { formatTextLayer } from "@/lib/plans/readPrompt";
import { finishPlanAsk, keepPlanIndex, pickPlanSheets, readPlanSheetFor, skimPlanSheetFor } from "@/actions/projectPlanAsk";
import { noteFromText, textIndexes, type SavedAsk, type SheetNote, type SheetRows } from "./ask";
import { planHref } from "./shared";

export class PlanAskError extends Error {}

export type AskStep = { step: "open" | "index" | "pick" | "read" | "list"; words: string; done?: number; total?: number };
export type AskPlan = { id: string; name: string; contentType: string | null };
/** Pressed Stop: the run ends at its next step. */
export type AskStop = { stopped: boolean };

export type AskOutcome =
  | { kind: "list"; saved: SavedAsk; all: SavedAsk[]; index: SheetNote[]; notRead: number[]; byRules: boolean }
  | { kind: "cannot"; words: string; index: SheetNote[] };

// The set last opened, kept while the page lives: a second question does not download and draw it again.
let opened: { fileId: string; pages: PlanPage[] } | null = null;

const check = (stop: AskStop) => {
  if (stop.stopped) throw new PlanAskError("Stopped.");
};

async function download(plan: AskPlan, onPct: (pct: number) => void): Promise<File> {
  let res: Response;
  try {
    res = await fetch(planHref(plan.id), { credentials: "same-origin" });
  } catch {
    throw new PlanAskError("The connection dropped while opening the plan — try again.");
  }
  if (!res.ok) throw new PlanAskError(res.status === 404 ? "That plan is not on the project any more — reload the page." : "The plan could not be opened — try again.");
  const type = plan.contentType ?? res.headers.get("content-type") ?? "application/pdf";
  const name = /\.[a-z0-9]{2,5}$/i.test(plan.name) ? plan.name : `${plan.name}.${type === "application/pdf" ? "pdf" : type.split("/")[1] ?? "jpg"}`;
  const total = Number(res.headers.get("content-length")) || 0;
  if (!res.body || !total) return new File([await res.blob()], name, { type });
  const reader = res.body.getReader();
  const chunks: BlobPart[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value as unknown as BlobPart);
    got += value.length;
    onPct(Math.min(99, Math.round((got / total) * 100)));
  }
  return new File(chunks, name, { type });
}

async function openSet(plan: AskPlan, on: (s: AskStep) => void, stop: AskStop): Promise<PlanPage[]> {
  if (opened?.fileId === plan.id) return opened.pages;
  on({ step: "open", words: "Opening the plan…" });
  const file = await download(plan, (pct) => on({ step: "open", words: `Opening the plan… ${pct}%`, done: pct, total: 100 }));
  check(stop);
  let n = 0;
  const { pages, skipped } = await openPlanFiles([file], () => on({ step: "open", words: `Opening the plan — sheet ${++n}` }));
  if (!pages.length) throw new PlanAskError(skipped[0] ? `The plan could not be opened: ${skipped[0].replace(/^.*? — /, "")}.` : "The plan could not be opened.");
  opened = { fileId: plan.id, pages };
  return pages;
}

async function indexSet(fileId: string, pages: PlanPage[], kept: SheetNote[] | null, on: (s: AskStep) => void, stop: AskStop): Promise<SheetNote[]> {
  if (kept && kept.length === pages.length) return kept;
  const notes: SheetNote[] = pages.map((p) => noteFromText(p.page, p.titleText, p.text));
  const looks = pages.filter((p) => !textIndexes(p.textItems.length, p.text));
  let done = 0;
  let failed = 0;
  let firstError: string | null = null;
  if (looks.length) on({ step: "index", words: `Getting to know the set — ${looks.length} sheet${looks.length === 1 ? "" : "s"} to look at (once per plan)`, done: 0, total: looks.length });
  await pool(looks, 3, async (p) => {
    if (stop.stopped) return;
    try {
      const images = await p.glance();
      const r = await skimPlanSheetFor({ fileId, page: p.page, pages: pages.length, images: images.map((url) => ({ url })) });
      if (r.ok) notes[p.page - 1] = r.note;
      else {
        failed += 1;
        firstError ??= r.error;
      }
    } catch (err) {
      failed += 1;
      firstError ??= err instanceof Error ? err.message : "A sheet could not be looked at.";
    }
    on({ step: "index", words: `Getting to know the set — sheet ${++done} of ${looks.length} (once per plan)`, done, total: looks.length });
  });
  check(stop);
  // Not one sheet could be looked at and none has words of its own: there is nothing to pick from.
  if (looks.length === pages.length && failed === looks.length) throw new PlanAskError(firstError ?? "The sheets could not be looked at — try again.");
  // Only a whole index is kept; a set with a missed sheet is looked at again next time.
  if (!failed) void keepPlanIndex({ fileId, notes }).catch(() => null);
  return notes;
}

/** One question, start to finish. `kept`: the plan's index when it was made before. */
export async function askThePlan(plan: AskPlan, question: string, kept: SheetNote[] | null, on: (s: AskStep) => void, stop: AskStop): Promise<AskOutcome> {
  const pages = await openSet(plan, on, stop);
  check(stop);
  const index = await indexSet(plan.id, pages, kept, on, stop);
  on({ step: "pick", words: `Finding the sheets that answer it — ${pages.length} in the set` });
  const pk = await pickPlanSheets({ fileId: plan.id, question, notes: index });
  if (!pk.ok) throw new PlanAskError(pk.error);
  check(stop);
  const picked = pk.pick.pages.filter((x) => pages[x.page - 1]);
  if (!picked.length) return { kind: "cannot", words: pk.pick.cannot || "The set has no sheet that answers that.", index };

  const sheets: SheetRows[] = [];
  const notRead: number[] = [];
  let firstError: string | null = null;
  let done = 0;
  const names = picked.map((x) => `p.${x.page}`).join(", ");
  on({ step: "read", words: `Reading ${picked.length === 1 ? "one sheet" : `${picked.length} sheets`} closely — ${names}`, done: 0, total: picked.length });
  await pool(picked, 3, async ({ page }) => {
    if (stop.stopped) return;
    const p = pages[page - 1];
    const title = index[page - 1]?.title ?? "";
    try {
      // A sheet with its own words needs the pictures for where and how many; a scan needs every close-up.
      const drawn = await p.render({ light: textIndexes(p.textItems.length, p.text) });
      const images = fitImages(drawn.overview, drawn.tiles);
      const r = await readPlanSheetFor({ fileId: plan.id, question, focus: pk.pick.focus, page, pages: pages.length, title, textLayer: formatTextLayer(p.textItems, 14_000), images: images.map((url) => ({ url })), grid: images.length - 1 === drawn.tiles.length ? drawn.grid : null });
      if (r.ok) sheets.push(r.sheet);
      else {
        notRead.push(page);
        firstError ??= r.error;
      }
    } catch (err) {
      notRead.push(page);
      firstError ??= err instanceof Error ? err.message : "A sheet could not be read.";
    }
    on({ step: "read", words: `Reading the sheets closely — ${++done} of ${picked.length} done`, done, total: picked.length });
  });
  check(stop);
  if (!sheets.length) throw new PlanAskError(firstError ?? "The sheets could not be read — try again.");
  sheets.sort((a, b) => a.page - b.page);
  on({ step: "list", words: "Putting the list together…" });
  const fin = await finishPlanAsk({ fileId: plan.id, question, sheets });
  if (!fin.ok) throw new PlanAskError(fin.error);
  return { kind: "list", saved: fin.saved, all: fin.all, index, notRead: notRead.sort((a, b) => a - b), byRules: fin.byRules };
}

/** The opened set is let go (the sheet closed): a 60-sheet set holds a lot of memory. */
export function closeSet(fileId?: string): void {
  if (!fileId || opened?.fileId === fileId) opened = null;
}
