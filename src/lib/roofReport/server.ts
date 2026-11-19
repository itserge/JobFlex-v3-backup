import "server-only";

// THE ROOF REPORT — FROM A SAVED MEASUREMENT. First built 2026-11-13 on the facet drawing; since 2026-11-19 (owner:
// "forget about roof diagram … professional roof report without diagram, just good polished pic of the roof") it
// reads only what the measurement itself left behind — no height map, no drawing, nothing ordered:
//   · the measurement row, opened the way the roof page opens it (lib/roofDiagram/dto, instantTotals): the same main
//     building, the same area, squares and pitch;
//   · the estimator's facts for that roof (lib/roofPackage/measurementFacts) — so the report's lines and its material
//     list are the estimator's own figures;
//   · the company that measured it (its name, phone, logo);
//   · the cover picture (./picture): EagleView's aerial when the measurement has one, else Google's.
// Then ./report says what the report says and lib/pdf/RoofReportPdf lays it out.
//
// Admins only while it is tested (owner, 2026-11-13: "show it only for admin for testing"): the callers gate on
// requirePlatformAdmin; nothing here checks who is asking.

import { db } from "@/lib/db";
import { pdfLogoSrc } from "@/lib/orgLogoServer";
import { resolveStateCode, stateFromAddress } from "@/lib/pricing/salesTax";
import { toDTO } from "@/lib/roofDiagram/dto";
import { rowFigures } from "@/lib/roofDiagram/instantTotals";
import { roofFactsFromMeasurement } from "@/lib/roofPackage/measurementFacts";
import type { RoofFacts } from "@/lib/roofPackage/takeoff";
import { roofReportPicture, shotDateWords } from "./picture";
import { roofReportData, type RoofReportCopy, type RoofReportData } from "./report";

export interface LoadedRoofReport {
  data: RoofReportData;
  /** the cover picture as a JPEG data URL; null when no aerial photo could be had */
  pictureSrc: string | null;
}

/** A roof whose answer carried no building (an old row, a hand entry): its size and pitch alone. */
function plainFacts(figures: { areaSqft: number | null; squares: number | null; pitch: string | null; facetCount: number | null }, state: string | null): RoofFacts | null {
  const squares = figures.squares && figures.squares > 0 ? figures.squares : figures.areaSqft && figures.areaSqft > 0 ? figures.areaSqft / 100 : 0;
  if (!(squares > 0)) return null;
  const rise = Number(String(figures.pitch ?? "").split("/")[0]);
  return {
    squares: Math.round(squares * 10) / 10,
    squaresBasis: "estimated",
    pitchFamilies: Number.isFinite(rise) && rise >= 0 ? [{ pitch12: rise, share: 1 }] : [],
    pitchBasis: Number.isFinite(rise) ? "estimated" : null,
    perimeterFt: null,
    footprintSqft: null,
    chimney: null,
    rooftopAcCount: null,
    shape: null,
    facetCount: null,
    facetCountEstimated: figures.facetCount ?? null,
    measured: null,
    existingMaterial: null,
    state,
    buildingUse: "residential",
  };
}

export async function loadRoofReport(measurementId: string, copy: RoofReportCopy): Promise<{ ok: true; report: LoadedRoofReport } | { ok: false; reason: string }> {
  const row = await db.roofMeasurement.findUnique({ where: { id: measurementId }, include: { organization: { select: { name: true, phone: true, website: true, address: true, logoUrl: true } } } });
  if (!row) return { ok: false, reason: "That roof measurement is not on file." };
  const dto = toDTO(row);
  const provenance = (dto.provenance ?? {}) as unknown as Record<string, unknown>;
  const figures = rowFigures({ instant: dto.instant, provenance, columns: { areaSqft: row.areaSqft, squares: row.squares, lat: row.lat, lng: row.lng } });
  const main = dto.instant && figures.mainIndex != null ? dto.instant.structures[figures.mainIndex] ?? null : null;
  const org = row.organization;
  // The job's state: the measurement's own, else read off its address, else the company's.
  const state = resolveStateCode(row.state) ?? stateFromAddress([row.address, row.city, row.state, row.zip].filter(Boolean).join(", ")) ?? stateFromAddress(org?.address ?? null);
  const shown = { areaSqft: figures.areaSqft ?? row.areaSqft, squares: figures.squares ?? row.squares, pitch: figures.predominantPitch ?? row.predominantPitch, facetCount: figures.facetCount ?? row.facetCount };
  const facts = roofFactsFromMeasurement(dto, { state, storeys: 1, existingSaid: null }) ?? plainFacts(shown, state);
  const outline = main?.outline && main.outline.length >= 4 ? main.outline : null;
  const picture = await roofReportPicture({ measurementId, instant: dto.instant, outline, pin: row.lat != null && row.lng != null ? { lat: row.lat, lng: row.lng } : null }).catch((err) => {
    console.warn("[roof-report] no cover picture:", err instanceof Error ? err.message : err);
    return null;
  });
  const flown = (dto.instant?.imagery ?? []).find((im) => im.shotDate)?.shotDate ?? null;
  const data = roofReportData({
    copy,
    measurement: { id: row.id, address: row.address, city: row.city, state: row.state, zip: row.zip, measuredAt: row.createdAt },
    figures: shown,
    source: row.source === "solar" ? "google" : "eagleview",
    main,
    facts,
    state,
    photo: { from: picture?.from ?? null, date: picture?.date ?? null, widthFt: picture?.widthFt ?? null },
    imageryDate: shotDateWords(flown),
    company: { name: org?.name ?? "JobFlex", phone: org?.phone ?? null, website: org?.website ?? null, address: org?.address ?? null, logoSrc: await pdfLogoSrc(org?.logoUrl ?? null) },
    now: new Date(),
  });
  return { ok: true, report: { data, pictureSrc: picture ? `data:image/jpeg;base64,${picture.jpeg.toString("base64")}` : null } };
}
