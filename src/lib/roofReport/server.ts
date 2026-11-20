import "server-only";

// THE ROOF REPORT — FROM A SAVED MEASUREMENT. First built 2026-11-13 on the facet drawing; since 2026-11-19 (owner:
// "forget about roof diagram … professional roof report without diagram, just good polished pic of the roof") it
// reads what the measurement itself left behind — nothing is ordered:
//   · the measurement row, opened the way the roof page opens it (lib/roofDiagram/dto, instantTotals): the same main
//     building, the same area, squares and pitch;
//   · the estimator's facts for that roof (lib/roofPackage/measurementFacts) — so the report's lines and its material
//     list are the estimator's own figures;
//   · the company that measured it (its name, phone, logo, brand colour);
//   · the pictures (./picture): the cover's, the property view and the close-ups, from EagleView's aerial when the
//     measurement has one, else Google's;
//   · Google's reading of the roof's faces, when one is on file with the roof's height map (SolarCache) — for "which
//     way the roof faces" and its steepness by area;
//   · ONE FACE MARKED on the photo (./showFace, owner 2026-11-19: "showing like one facet on the roof … where the
//     edge, where the valley, where the hip, ridge") — only when the roof has a height map and a face clean enough.
// Then ./report says what the report says and lib/pdf/RoofReportPdf lays it out.
//
// Admins only while it is tested (owner, 2026-11-13: "show it only for admin for testing"): the callers gate on
// requirePlatformAdmin; nothing here checks who is asking.

import { brandAccent } from "@/lib/brandColor";
import { db } from "@/lib/db";
import { instantAddressKey } from "@/lib/eagleview";
import { pdfLogoSrc } from "@/lib/orgLogoServer";
import { resolveStateCode, stateFromAddress } from "@/lib/pricing/salesTax";
import { toDTO } from "@/lib/roofDiagram/dto";
import { rowFigures } from "@/lib/roofDiagram/instantTotals";
import { roofFactsFromMeasurement } from "@/lib/roofPackage/measurementFacts";
import type { RoofFacts } from "@/lib/roofPackage/takeoff";
import type { ReportPdfPictures } from "@/lib/pdf/RoofReportPdf";
import { roofReportFace, roofReportPicture, shotDateWords } from "./picture";
import { roofReportData, type RoofFaceReading, type RoofReportCopy, type RoofReportData } from "./report";

export interface LoadedRoofReport {
  data: RoofReportData;
  /** every picture the report prints, as data URLs; each one absent when it could not be had */
  pictures: ReportPdfPictures;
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

/**
 * Google's reading of the roof's faces, from the height map kept with the roof (the address's own row, else the
 * nearest one to the pin). Null when none is on file — nothing is fetched for it.
 */
async function googleFaces(row: { address: string | null; city: string | null; state: string | null; zip: string | null; lat: number | null; lng: number | null }): Promise<RoofFaceReading[] | null> {
  const place = instantAddressKey(row);
  let rows = place.replace(/\|/g, "") ? await db.solarCache.findMany({ where: { addressKey: { startsWith: `${place}#r` } }, select: { insightsJson: true }, take: 4 }) : [];
  if (!rows.length && row.lat != null && row.lng != null) {
    rows = await db.solarCache.findMany({ where: { lat: { gte: row.lat - 0.0005, lte: row.lat + 0.0005 }, lng: { gte: row.lng - 0.0007, lte: row.lng + 0.0007 } }, select: { insightsJson: true }, take: 4 });
  }
  for (const r of rows) {
    try {
      const segments = (r.insightsJson ? (JSON.parse(r.insightsJson) as { segments?: Array<Partial<RoofFaceReading>> }).segments : null) ?? [];
      const faces = segments.filter((s): s is RoofFaceReading => typeof s.pitchDegrees === "number" && typeof s.azimuthDegrees === "number" && typeof s.areaMeters2 === "number" && s.areaMeters2 > 0);
      if (faces.length >= 2) return faces.map((s) => ({ pitchDegrees: s.pitchDegrees, azimuthDegrees: s.azimuthDegrees, areaMeters2: s.areaMeters2 }));
    } catch {
      /* an unreadable row says nothing */
    }
  }
  return null;
}

const jpegSrc = (jpeg: Buffer) => `data:image/jpeg;base64,${jpeg.toString("base64")}`;

/**
 * `preparedBy`: the name and phone the report carries in place of the measuring company's — a report bought on its
 * own (lib/roofReportShop) is measured under the shop's company and prepared by its buyer. No logo, the report's own
 * accent.
 */
export async function loadRoofReport(measurementId: string, copy: RoofReportCopy, opts: { preparedBy?: { name: string; phone: string | null } } = {}): Promise<{ ok: true; report: LoadedRoofReport } | { ok: false; reason: string }> {
  const row = await db.roofMeasurement.findUnique({ where: { id: measurementId }, include: { organization: { select: { name: true, phone: true, website: true, address: true, logoUrl: true, primaryColor: true } } } });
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
  const quiet = <T,>(what: string, p: Promise<T>): Promise<T | null> =>
    p.catch((err) => {
      console.warn(`[roof-report] ${what}:`, err instanceof Error ? err.message : err);
      return null;
    });
  const [picture, face, faces] = await Promise.all([
    quiet("no cover picture", roofReportPicture({ measurementId, instant: dto.instant, outline, pin: row.lat != null && row.lng != null ? { lat: row.lat, lng: row.lng } : null })),
    quiet("no marked face", roofReportFace(measurementId)),
    quiet("no faces reading", googleFaces(row)),
  ]);
  const flown = (dto.instant?.imagery ?? []).find((im) => im.shotDate)?.shotDate ?? null;
  // Other buildings the measurement saw on the lot and this report does not cover.
  const ms = provenance.mainStructure as { others?: number; othersSqft?: number } | undefined;
  const others = ms && typeof ms.others === "number" && ms.others > 0 ? { count: ms.others, sqft: typeof ms.othersSqft === "number" && ms.othersSqft > 0 ? Math.round(ms.othersSqft) : null } : null;
  const data = roofReportData({
    copy,
    measurement: { id: row.id, address: row.address, city: row.city, state: row.state, zip: row.zip, measuredAt: row.createdAt },
    figures: shown,
    source: row.source === "solar" ? "google" : "eagleview",
    main,
    facts,
    state,
    photo: { from: picture?.from ?? null, date: picture?.date ?? null, widthFt: picture?.hero.widthFt ?? null },
    imageryDate: shotDateWords(flown),
    faces,
    others,
    markedFace: face ? { feet: face.on.feet } : null,
    company: opts.preparedBy
      ? { name: opts.preparedBy.name, phone: opts.preparedBy.phone, website: null, address: null, logoSrc: null, accent: null }
      : { name: org?.name ?? "JobFlex", phone: org?.phone ?? null, website: org?.website ?? null, address: org?.address ?? null, logoSrc: await pdfLogoSrc(org?.logoUrl ?? null), accent: brandAccent(org?.primaryColor)?.accent ?? null },
    now: new Date(),
  });
  const pictures: ReportPdfPictures = {
    hero: picture ? jpegSrc(picture.hero.jpeg) : null,
    wide: picture?.wide ? { src: jpegSrc(picture.wide.jpeg), widthFt: picture.wide.widthFt } : null,
    closeUps: (picture?.closeUps ?? []).map((c) => ({ label: c.label, src: jpegSrc(c.jpeg) })),
    face: face ? { src: jpegSrc(face.jpeg), ...face.on } : null,
  };
  return { ok: true, report: { data, pictures } };
}
