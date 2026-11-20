import "server-only";
// A PDF'S WORDS, ON THE SERVER (2026-11-08, the subcontractors plan, part 2): the text layer of an estimate, read in
// Node with pdf.js's legacy build (no worker, no canvas — words only; next.config lists pdfjs-dist as a server-external
// package so it loads from node_modules at run time). A scanned PDF has no words: the reader then sends the file
// itself to the vision model.

import { readIsSparse } from "./shared";

export type PdfText = { pages: number; text: string; sparse: boolean };

/** pdf.js in Node runs its worker in the same thread (a "fake worker") and loads pdf.worker.mjs by a path it builds
 *  at run time — a path a server function's file tracing never sees, so on the server the file can be missing and
 *  every PDF then fails to open (2026-11-19: the first estimate a sub emailed read "The PDF could not be opened").
 *  Handed the worker module here, by a name the tracing does read, pdf.js uses it and never looks for the file. */
async function ensureWorker(): Promise<void> {
  const g = globalThis as { pdfjsWorker?: unknown };
  if (g.pdfjsWorker) return;
  g.pdfjsWorker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
}

/** The words of up to `maxPages` pages, tidied; `sparse` when a page carries almost no letters (a scan). Throws on a
 *  file that is not a PDF. */
export async function pdfTextOf(bytes: Uint8Array, maxPages = 20): Promise<PdfText> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  await ensureWorker();
  const doc = await pdfjs.getDocument({ data: bytes, useSystemFonts: true, disableFontFace: true, isEvalSupported: false }).promise;
  try {
    let text = "";
    const n = Math.min(doc.numPages, maxPages);
    for (let i = 1; i <= n; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      text += content.items.map((it) => ("str" in it ? it.str : "")).join(" ") + "\n";
    }
    const clean = text.replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
    return { pages: doc.numPages, text: clean, sparse: readIsSparse(clean, n) };
  } finally {
    await doc.destroy().catch(() => undefined);
  }
}
