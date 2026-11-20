import "server-only";
// A PDF'S WORDS, ON THE SERVER (2026-11-08, the subcontractors plan, part 2): the text layer of an estimate, read in
// Node with pdf.js's legacy build (no worker, no canvas — words only; next.config lists pdfjs-dist as a server-external
// package so it loads from node_modules at run time). A scanned PDF has no words: the reader then sends the file
// itself to the vision model.

import { readIsSparse } from "./shared";

/** `pageTexts`: each page's words, in order (2026-11-19: a 39-page closet proposal had its "Total Net Cost" on its
 *  last pages; reading the first 20 never saw the price — the reader picks pages by them, ./shared pagesForRead). */
/** `links`: the web addresses its pages link to (2026-11-20: an invoice's own "Pay now" — lib/subPay/payLink picks
 *  the one on a payment site it knows; nothing else is done with them). */
export type PdfText = { pages: number; text: string; sparse: boolean; pageTexts: string[]; links: string[] };

/** pdf.js in Node runs its worker in the same thread (a "fake worker") and loads pdf.worker.mjs by a path it builds
 *  at run time — a path a server function's file tracing never sees, so on the server the file can be missing and
 *  every PDF then fails to open (2026-11-19: the first estimate a sub emailed read "The PDF could not be opened").
 *  Handed the worker module here, by a name the tracing does read, pdf.js uses it and never looks for the file. */
async function ensureWorker(): Promise<void> {
  const g = globalThis as { pdfjsWorker?: unknown };
  if (g.pdfjsWorker) return;
  g.pdfjsWorker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
}

/** The words of up to `maxPages` pages — every page of an estimate, the price is often on the last — tidied, and each
 *  page's own; `sparse` when the pages carry almost no letters (a scan). Throws on a file that is not a PDF. */
export async function pdfTextOf(bytes: Uint8Array, maxPages = 300): Promise<PdfText> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  await ensureWorker();
  const doc = await pdfjs.getDocument({ data: bytes, useSystemFonts: true, disableFontFace: true, isEvalSupported: false }).promise;
  try {
    const pageTexts: string[] = [];
    const links: string[] = [];
    const n = Math.min(doc.numPages, maxPages);
    for (let i = 1; i <= n; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      pageTexts.push(content.items.map((it) => ("str" in it ? it.str : "")).join(" ").replace(/[ \t]+/g, " ").trim());
      // The page's links (a "Pay now" button is often a picture with a link over it — no words to read).
      if (links.length < 200) {
        const notes = (await page.getAnnotations().catch(() => [])) as Array<{ url?: unknown; unsafeUrl?: unknown }>;
        for (const a of notes) {
          const u = typeof a.url === "string" ? a.url : typeof a.unsafeUrl === "string" ? a.unsafeUrl : null;
          if (u && !links.includes(u) && links.length < 200) links.push(u);
        }
      }
      page.cleanup();
    }
    const clean = pageTexts.join("\n").replace(/\s*\n\s*/g, "\n").trim();
    return { pages: doc.numPages, text: clean, sparse: readIsSparse(clean, n), pageTexts, links };
  } finally {
    await doc.destroy().catch(() => undefined);
  }
}
