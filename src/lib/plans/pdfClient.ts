"use client";
// Browser-only: a plan set (PDF, or photos/scans of sheets) opened in the contractor's
// browser. Each page is rendered here and sent to the reader one sheet at a time, so a
// 60 MB plan set never has to travel to the server whole (Vercel takes ~4.5 MB a
// request). Per page:
//   · its text layer (pdf.js getTextContent) — every dimension string of a CAD export,
//     with positions; empty for a scan
//   · an overview JPEG of the whole sheet, long edge OVERVIEW_PX
//   · four close-up tiles (quarters) when the page has little or no text — the model
//     downsizes an image to ~768 px on its short side, so a whole 24×36 sheet alone
//     would turn 1/8" dimension text into a few pixels
//   · a small thumbnail for the page picker
import type { TextItem } from "./readPrompt";
import { drawPage } from "./pdfDraw";

export const MAX_PLAN_PAGES = 60;
export const MAX_PLAN_FILE_BYTES = 120 * 1024 * 1024;
const OVERVIEW_PX = 1800;
const THUMB_PX = 260;
/**
 * The vision model shrinks every image until its SHORT side is 768 px, so what decides
 * how small a letter it can read is how much sheet a close-up's short side covers — not
 * how many pixels we send. Close-ups of about nine inches of sheet put 1/8" dimension
 * text near 10 px: a 4 × 3 grid on a 36" × 24" set, 3 × 2 on 24" × 18", quarters below.
 */
const MODEL_SHORT_PX = 768;
const TILE_INCHES = 9;
const OVERLAP = 0.06;

/** The close-up grid [across, down] for a sheet of this size (a photo: quarters). */
export function tileGrid(widthIn: number | null, heightIn: number | null): [number, number] {
  if (!widthIn || !heightIn) return [2, 2];
  const long = Math.max(widthIn, heightIn);
  const short = Math.min(widthIn, heightIn);
  const a = Math.min(4, Math.max(2, Math.round(long / TILE_INCHES)));
  const d = Math.min(3, Math.max(2, Math.round(short / TILE_INCHES)));
  return widthIn >= heightIn ? [a, d] : [d, a];
}
/** A page with fewer text items than this gets close-up tiles (a scan, or an image-only export). */
const THIN_TEXT = 60;

export type PlanPage = {
  /** 1-based across everything the contractor added. */
  page: number;
  fileName: string;
  /** Page number inside its own file. */
  filePage: number;
  thumb: string;
  textItems: TextItem[];
  /** Joined text, for the local page classifier. */
  text: string;
  /** The title block's words (bottom right, or a strip down the right edge) — what the sheet calls itself. */
  titleText: string;
  widthIn: number | null;
  heightIn: number | null;
  /**
   * Rendered on demand. `light`: the overview and four close-ups instead of a full grid —
   * for a sheet with nothing small to measure (an elevation, a section, structural notes).
   */
  render: (opts?: { light?: boolean }) => Promise<RenderedSheet>;
  /**
   * A first look: the sheet small, then its four quarters at the size the model reads them
   * (about 64 px an inch on a 36 × 24 sheet) — drawing titles, schedule heads and notes
   * legible enough to say what is on the sheet, without the full close-ups.
   */
  glance: () => Promise<string[]>;
  /**
   * A part of the sheet drawn sharp, for measuring off the drawing (lib/plans/closetsClient): a square `sizeIn`
   * inches of sheet across, centred `cxIn`, `cyIn` inches from the sheet's top-left corner, at `ppi` pixels an inch.
   * Null for a photo: with no sheet size there is no scale to measure by.
   */
  crop: (opts: { cxIn: number; cyIn: number; sizeIn: number; ppi: number }) => Promise<SheetCrop | null>;
};

export type SheetCrop = {
  gray: { w: number; h: number; px: Uint8Array };
  /** Where the crop's own corner is on the sheet, inches. */
  x0In: number;
  y0In: number;
  ppi: number;
  /** A part of the crop as a JPEG, no bigger than `maxPx` on its long side. */
  picture: (x: number, y: number, w: number, h: number, maxPx: number) => string;
  /** Let the bitmap go. */
  free: () => void;
};

type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
let pdfjs: Promise<PdfJs> | null = null;
function loadPdfJs(): Promise<PdfJs> {
  if (!pdfjs) {
    // The legacy build runs on older Safari; the worker is our own module so the
    // bundler (Turbopack or webpack) emits it beside the page.
    pdfjs = import("pdfjs-dist/legacy/build/pdf.mjs").then((m) => {
      m.GlobalWorkerOptions.workerPort = new Worker(new URL("./pdf.worker.ts", import.meta.url), { type: "module" });
      return m;
    });
    pdfjs.catch(() => {
      pdfjs = null;
    });
  }
  return pdfjs;
}

function canvasJpeg(c: HTMLCanvasElement, quality = 0.72): string {
  return c.toDataURL("image/jpeg", quality);
}


function scaledCanvas(src: CanvasImageSource, sw: number, sh: number, maxPx: number, sx = 0, sy = 0, cw = sw, ch = sh): HTMLCanvasElement {
  const k = Math.min(1, maxPx / Math.max(cw, ch));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(cw * k));
  c.height = Math.max(1, Math.round(ch * k));
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(src, sx, sy, cw, ch, 0, 0, c.width, c.height);
  return c;
}

export type RenderedSheet = { overview: string; tiles: string[]; grid: [number, number] | null };

/** What a first look sends: the whole sheet at 1,024 px, then its quarters. */
const GLANCE_PX = 1024;

/** The sheet small, then its four quarters (each at the model's 768 px short side). */
function glanceImages(big: HTMLCanvasElement): string[] {
  const W = big.width;
  const H = big.height;
  const { tiles } = overviewAndTiles(big, [2, 2]);
  return [canvasJpeg(scaledCanvas(big, W, H, GLANCE_PX), 0.6), ...tiles];
}

/** Whole sheet + overlapping close-ups in a grid, in reading order, from one big canvas. */
function overviewAndTiles(big: HTMLCanvasElement, grid: [number, number] | null): RenderedSheet {
  const W = big.width;
  const H = big.height;
  const overview = canvasJpeg(scaledCanvas(big, W, H, OVERVIEW_PX));
  if (!grid) return { overview, tiles: [], grid: null };
  const [cols, rows] = grid;
  const tw = W / cols + W * OVERLAP;
  const th = H / rows + H * OVERLAP;
  const tiles: string[] = [];
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      // Each tile reaches past its cell by half the overlap on every side, kept on the sheet.
      const sx = Math.max(0, Math.min(W - tw, (W / cols) * k - (W * OVERLAP) / 2));
      const sy = Math.max(0, Math.min(H - th, (H / rows) * r - (H * OVERLAP) / 2));
      // Sent at the size the model reads it: short side 768 px (long side at most 2048).
      const k2 = Math.min(1, MODEL_SHORT_PX / Math.min(tw, th), 2048 / Math.max(tw, th));
      tiles.push(canvasJpeg(scaledCanvas(big, W, H, Math.max(tw, th) * k2, sx, sy, tw, th), 0.75));
    }
  }
  return { overview, tiles, grid };
}

async function pdfPages(file: File, start: number, onPage?: () => void): Promise<PlanPage[]> {
  const lib = await loadPdfJs();
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await lib.getDocument({ data, isEvalSupported: false }).promise;
  const n = Math.min(doc.numPages, MAX_PLAN_PAGES);
  const out: PlanPage[] = [];
  for (let i = 1; i <= n; i++) {
    const page = await doc.getPage(i);
    const vp1 = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const textItems: TextItem[] = [];
    for (const it of tc.items) {
      if (!("str" in it) || !it.str || !it.str.trim()) continue;
      // Also where it sits on the sheet as looked at: the viewport turns the PDF's own axes (and a rotated page).
      const [ax, ay] = vp1.convertToViewportPoint(it.transform[4], it.transform[5]);
      const m = vp1.transform;
      const vx = it.transform[0] * m[0] + it.transform[1] * m[2];
      const vy = it.transform[0] * m[1] + it.transform[1] * m[3];
      const vl = Math.hypot(vx, vy) || 1;
      textItems.push({ str: it.str, x: it.transform[4], y: it.transform[5], at: [ax, ay], dir: [vx / vl, vy / vl], len: it.width, high: it.height });
    }
    const thumbScale = THUMB_PX / Math.max(vp1.width, vp1.height);
    const tvp = page.getViewport({ scale: thumbScale });
    const tc2 = document.createElement("canvas");
    tc2.width = Math.round(tvp.width);
    tc2.height = Math.round(tvp.height);
    const tg = tc2.getContext("2d")!;
    tg.fillStyle = "#fff";
    tg.fillRect(0, 0, tc2.width, tc2.height);
    // A thumbnail that will not draw stays blank — the set still opens; its read retries.
    await drawPage(page, tg, tvp).catch(() => undefined);
    const thin = textItems.length < THIN_TEXT;
    // The title block: the bottom-right corner, or a vertical strip down the right edge.
    const titleText = textItems
      .filter((t) => (t.x >= vp1.width * 0.6 && t.y <= vp1.height * 0.3) || t.x >= vp1.width * 0.86)
      .sort((a, b) => b.y - a.y || a.x - b.x)
      .map((t) => t.str)
      .join(" ");
    onPage?.();
    out.push({
      page: start + i,
      fileName: file.name,
      filePage: i,
      thumb: canvasJpeg(tc2, 0.6),
      textItems,
      text: textItems.map((t) => t.str).join(" "),
      titleText,
      widthIn: Math.round((vp1.width / 72) * 10) / 10,
      heightIn: Math.round((vp1.height / 72) * 10) / 10,
      glance: async () => {
        // Each quarter's short side at the model's 768 px: about 64 px an inch on a 36 × 24
        // sheet — ¼" drawing titles at 16 px, ⅛" notes at 8.
        const wIn = vp1.width / 72;
        const hIn = vp1.height / 72;
        const ppi = Math.min(110, Math.max(48, (MODEL_SHORT_PX / (Math.min(wIn, hIn) / 2)) * 1.05));
        const vp = page.getViewport({ scale: ppi / 72 });
        const c = document.createElement("canvas");
        c.width = Math.round(vp.width);
        c.height = Math.round(vp.height);
        const g = c.getContext("2d")!;
        g.fillStyle = "#fff";
        g.fillRect(0, 0, c.width, c.height);
        await drawPage(page, g, vp);
        const out = glanceImages(c);
        c.width = c.height = 0;
        return out;
      },
      crop: async ({ cxIn, cyIn, sizeIn, ppi }) => {
        const scale = ppi / 72;
        const fullW = Math.round(vp1.width * scale);
        const fullH = Math.round(vp1.height * scale);
        const side = Math.max(16, Math.round(sizeIn * ppi));
        const x0 = Math.max(0, Math.min(fullW - 16, Math.round(cxIn * ppi - side / 2)));
        const y0 = Math.max(0, Math.min(fullH - 16, Math.round(cyIn * ppi - side / 2)));
        const cw = Math.max(16, Math.min(side, fullW - x0));
        const ch = Math.max(16, Math.min(side, fullH - y0));
        // Only this part of the page is painted: the viewport is slid so the crop's corner is the canvas's.
        const vp = page.getViewport({ scale, offsetX: -x0, offsetY: -y0 });
        const c = document.createElement("canvas");
        c.width = cw;
        c.height = ch;
        const g = c.getContext("2d", { willReadFrequently: true })!;
        g.fillStyle = "#fff";
        g.fillRect(0, 0, cw, ch);
        await drawPage(page, g, vp);
        const rgba = g.getImageData(0, 0, cw, ch).data;
        const px = new Uint8Array(cw * ch);
        for (let i = 0, j = 0; i < px.length; i++, j += 4) px[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
        return {
          gray: { w: cw, h: ch, px },
          x0In: x0 / ppi,
          y0In: y0 / ppi,
          ppi,
          picture: (x, y, w, h, maxPx) => {
            const bx = Math.max(0, Math.min(cw - 1, Math.round(x)));
            const by = Math.max(0, Math.min(ch - 1, Math.round(y)));
            return canvasJpeg(scaledCanvas(c, cw, ch, maxPx, bx, by, Math.max(1, Math.min(cw - bx, Math.round(w))), Math.max(1, Math.min(ch - by, Math.round(h)))), 0.8);
          },
          free: () => {
            c.width = c.height = 0;
          },
        };
      },
      render: async (opts) => {
        // A scan, or CAD lettering drawn as lines (no text layer), needs the close-ups — and
        // so does any big sheet: a text layer often carries only a table while the notes
        // beside it are drawn. A letter-size page with text is read from its text.
        const wIn = vp1.width / 72;
        const hIn = vp1.height / 72;
        const full = thin || Math.max(wIn, hIn) >= 17 ? tileGrid(wIn, hIn) : null;
        // A light read: four close-ups (quarters) are enough for notes and larger lettering.
        const grid: [number, number] | null = full && opts?.light ? [2, 2] : full;
        // Sharp enough that each close-up's short side has its 768 px, and no bigger than a
        // phone's canvas allows (~16 megapixels).
        const tileShortIn = grid ? Math.min(wIn / grid[0], hIn / grid[1]) * (1 + OVERLAP) : 12;
        const ppi = Math.min(150, Math.max(72, (MODEL_SHORT_PX / tileShortIn) * 1.1), Math.sqrt(15_000_000 / (wIn * hIn)));
        const vp = page.getViewport({ scale: ppi / 72 });
        const c = document.createElement("canvas");
        c.width = Math.round(vp.width);
        c.height = Math.round(vp.height);
        const g = c.getContext("2d")!;
        g.fillStyle = "#fff";
        g.fillRect(0, 0, c.width, c.height);
        await drawPage(page, g, vp);
        const r = overviewAndTiles(c, grid);
        c.width = c.height = 0; // free the big bitmap now
        return r;
      },
    });
  }
  return out;
}

async function imagePage(file: File, start: number): Promise<PlanPage> {
  const bmp = await createImageBitmap(file);
  const thumb = canvasJpeg(scaledCanvas(bmp, bmp.width, bmp.height, THUMB_PX), 0.6);
  return {
    page: start + 1,
    fileName: file.name,
    filePage: 1,
    thumb,
    textItems: [],
    text: "",
    titleText: "",
    widthIn: null,
    heightIn: null,
    glance: async () => [canvasJpeg(scaledCanvas(bmp, bmp.width, bmp.height, GLANCE_PX), 0.6)],
    crop: async () => null,
    render: async () => {
      // A photo of a sheet: quarters, from the photo at up to 3,000 px.
      const c = scaledCanvas(bmp, bmp.width, bmp.height, 3000);
      return overviewAndTiles(c, [2, 2]);
    },
  };
}

export class PlanFileError extends Error {}

/** Open every file the contractor dropped (PDFs and images), as one numbered set of pages. */
export async function openPlanFiles(files: File[], onPage?: () => void): Promise<{ pages: PlanPage[]; skipped: string[] }> {
  const pages: PlanPage[] = [];
  const skipped: string[] = [];
  for (const f of files) {
    if (pages.length >= MAX_PLAN_PAGES) {
      skipped.push(`${f.name} — the ${MAX_PLAN_PAGES}-page limit was reached`);
      continue;
    }
    if (f.size > MAX_PLAN_FILE_BYTES) {
      skipped.push(`${f.name} — larger than ${Math.round(MAX_PLAN_FILE_BYTES / 1024 / 1024)} MB`);
      continue;
    }
    const isPdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name);
    try {
      if (isPdf) pages.push(...(await pdfPages(f, pages.length, onPage)).slice(0, MAX_PLAN_PAGES - pages.length));
      else if (f.type.startsWith("image/") || /\.(jpe?g|png|webp|heic)$/i.test(f.name)) {
        pages.push(await imagePage(f, pages.length));
        onPage?.();
      }
      else skipped.push(`${f.name} — not a PDF or an image`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      skipped.push(`${f.name} — could not be opened${/password/i.test(msg) ? " (it is password-protected)" : ""}`);
    }
  }
  return { pages, skipped };
}
