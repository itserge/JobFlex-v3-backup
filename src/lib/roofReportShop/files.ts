import "server-only";

// A ROOF REPORT'S PDF, MADE ONCE AND KEPT (2026-11-19). A report costs to make — its photos are fetched from EagleView
// or Google — and EagleView stops serving a measurement's photos after a while, so a report made today could not be
// made the same next month. So the PDF is made the first time it is asked for and kept in the private file store
// (lib/media/privateStore); every later download is that file.
//   · a subscriber's report on their own measured roof: one file per measurement, copy, design and the company's
//     branding as it stood (./subscriberPdf);
//   · a report bought on its own: its two files are kept on its order row (./orderPdf).
// REPORT_DESIGN is part of a subscriber file's name and is written on a bought report's order: raise it when the PDF's
// design changes and the reports are made again on their next download. Where there is no file store (a server with
// neither the blob token nor a local folder), nothing is kept and each download makes the PDF anew.
//
// A REPORT IS MADE FROM THE WHOLE MEASUREMENT (owner, 2026-11-20, on the first bought report: "missing pitch, missing
// facets … it just give us a report without waiting all the measurements"). EagleView's details land seconds after its
// area; before a report is made they are collected (lib/roofInstantFinish finishMeasurement). A report made while one
// is still missing, or without its cover photo, says so and is NOT kept — the next download makes it again, whole.

import { createHash } from "crypto";
import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { db } from "@/lib/db";
import { putPrivate, readStoredBytes } from "@/lib/media/privateStore";
import { RoofReportPdfDocument } from "@/lib/pdf/RoofReportPdf";
import type { RoofReportCopy } from "@/lib/roofReport/report";
import { finishMeasurement } from "@/lib/roofInstantFinish";
import { loadRoofReport } from "@/lib/roofReport/server";
import type { ReportOrder } from "./shared";
import { readOrder, writeOrder } from "./store";

/** Raise when the PDF's design changes: kept copies (a subscriber's, a bought one's) are then made again. */
export const REPORT_DESIGN = 5;
/** How long a download waits for EagleView's late details before the report is made without them (and not kept). */
const FINISH_WAIT_MS = 45_000;
const MAX_PDF_BYTES = 24 * 1024 * 1024;

/** `whole`: every figure was in and the cover had its photo — the only report worth keeping. */
export type MadePdf = { ok: true; pdf: Buffer; name: string; whole: boolean } | { ok: false; reason: string };

const fileName = (line1: string, copy: RoofReportCopy) => `roof-report-${(line1 || "roof").replace(/[^a-z0-9]+/gi, "-").toLowerCase().replace(/^-|-$/g, "") || "roof"}-${copy}.pdf`;

/**
 * The report made now: EagleView's late details collected first (up to `finishMs`), then the measurement and
 * whatever photos can be had today.
 */
export async function makeReportPdf(measurementId: string, copy: RoofReportCopy, preparedBy?: { name: string; phone: string | null }, finishMs = FINISH_WAIT_MS): Promise<MadePdf> {
  const fin = await finishMeasurement(measurementId, finishMs).catch((err) => {
    console.warn("[roof-report] details not collected:", err instanceof Error ? err.message : err);
    return null;
  });
  const r = await loadRoofReport(measurementId, copy, { ...(preparedBy ? { preparedBy } : {}), waitingGone: fin?.gone === true });
  if (!r.ok) return { ok: false, reason: r.reason };
  const pdf = await renderToBuffer(createElement(RoofReportPdfDocument, { data: r.report.data, pictures: r.report.pictures }) as unknown as Parameters<typeof renderToBuffer>[0]);
  return { ok: true, pdf, name: fileName(r.report.data.address.line1, copy), whole: r.report.data.waiting.length === 0 && !!r.report.pictures.hero };
}

/** Keep a PDF; the URL to find it by, or null where there is no store to keep it in. */
async function keep(pathname: string, pdf: Buffer): Promise<string | null> {
  try {
    const put = await putPrivate(pathname, pdf, "application/pdf");
    return put.mode === "blob" || put.mode === "local" ? put.url : null;
  } catch (err) {
    console.warn("[roof-report] the PDF was not kept:", err instanceof Error ? err.message : err);
    return null;
  }
}

const kept = async (url: string | null | undefined): Promise<Buffer | null> => (url ? readStoredBytes(url, MAX_PDF_BYTES).catch(() => null) : null);

/**
 * What a company prints on its reports, as a short mark: a kept report is the company's as it was when made, so a
 * logo uploaded or a phone changed afterwards must make a new one — a new shop measures its first roof before it
 * sets up its brand.
 */
async function brandMark(measurementId: string): Promise<string> {
  const row = await db.roofMeasurement.findUnique({ where: { id: measurementId }, select: { organization: { select: { name: true, phone: true, website: true, address: true, logoUrl: true, primaryColor: true } } } }).catch(() => null);
  return createHash("sha256").update(JSON.stringify(row?.organization ?? null)).digest("hex").slice(0, 10);
}

/** A subscriber's report on their own measured roof: the kept file, else made now and kept. */
export async function subscriberPdf(measurementId: string, copy: RoofReportCopy): Promise<MadePdf> {
  const mark = await brandMark(measurementId);
  const key = `roofReportFile:${measurementId}:${copy}:v${REPORT_DESIGN}:${mark}`;
  const row = await db.syncState.findUnique({ where: { key }, select: { cursor: true } }).catch(() => null);
  let file: { url?: string; name?: string } | null = null;
  try {
    file = row ? (JSON.parse(row.cursor) as { url?: string; name?: string }) : null;
  } catch {
    file = null;
  }
  const bytes = await kept(file?.url);
  if (bytes && file?.name) return { ok: true, pdf: bytes, name: file.name, whole: true };
  const made = await makeReportPdf(measurementId, copy);
  if (!made.ok || !made.whole) return made;
  const url = await keep(`roof-reports/${measurementId}/${copy}-v${REPORT_DESIGN}-${mark}.pdf`, made.pdf);
  if (url) await db.syncState.upsert({ where: { key }, create: { key, cursor: JSON.stringify({ url, name: made.name }) }, update: { cursor: JSON.stringify({ url, name: made.name }) } }).catch(() => null);
  return made;
}

/** A bought report's PDF: the file kept on its order, else made now (in its buyer's name) and kept there. */
export async function orderPdf(order: ReportOrder, copy: RoofReportCopy, preparedBy: { name: string; phone: string | null }): Promise<MadePdf> {
  if (!order.ok || !order.measurementId) return { ok: false, reason: "This report did not come out." };
  // A file kept by an older design (or before the details were waited for: the first bought reports) is made again.
  const current = order.files?.v === REPORT_DESIGN;
  const bytes = current ? await kept(order.files?.[copy]) : null;
  const made: MadePdf = bytes ? { ok: true, pdf: bytes, name: fileName(order.address.split(",")[0] ?? "roof", copy), whole: true } : await makeReportPdf(order.measurementId, copy, preparedBy);
  if (!made.ok || bytes || !made.whole) return made;
  const url = await keep(`roof-reports/bought/${order.id}/${copy}-v${REPORT_DESIGN}.pdf`, made.pdf);
  if (url) {
    // the other copy may have been kept meanwhile: the order is read again before it is written
    const now = (await readOrder(order.id).catch(() => null)) ?? order;
    const same = now.files?.v === REPORT_DESIGN;
    await writeOrder({ ...now, files: { contractor: same ? (now.files?.contractor ?? null) : null, homeowner: same ? (now.files?.homeowner ?? null) : null, v: REPORT_DESIGN, [copy]: url } }).catch(() => null);
  }
  return made;
}
