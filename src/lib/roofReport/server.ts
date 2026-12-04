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
//   · THE ROOF'S PARTS, PINNED on its photo (./roofPins, owner 2026-11-20: "don't draw any lines, but … pins with the
//     names above it") — each pin a spot the roof's height map confirms; only when the roof has a height map;
//   · WHAT THE ROOF IS COVERED WITH, when EagleView did not say: read off the cover photo by the AI once a roof
//     (./photoMaterialRead, 2026-11-27), so a tile roof is offered tile. The one OpenAI call here.
// The measurement must be whole first: the callers collect EagleView's late details (lib/roofInstantFinish) before
// they load a report, and a report made while one is still missing says which (`waiting`).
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
import { familyOfMaterial } from "@/lib/roofPackage/catalog";
import { isFlatRoof } from "@/lib/roofPackage/flatRule";
import { roofFactsFromMeasurement } from "@/lib/roofPackage/measurementFacts";
import type { RoofFacts } from "@/lib/roofPackage/takeoff";
import type { ReportPdfPictures } from "@/lib/pdf/RoofReportPdf";
import { runVisionJson } from "@/lib/sdk/openaiVision";
import { PHOTO_MATERIAL_SYSTEM, PHOTO_MATERIAL_USER, photoMaterialKey, photoMaterialWord, savedPhotoMaterial, type PhotoMaterialSaved } from "./photoMaterialRead";
import { roofReportParts, roofReportPicture, shotDateWords } from "./picture";
import { roofReportData, storiesFromEave, type PitchFrom, type RoofFaceReading, type RoofReportCopy, type RoofReportData } from "./report";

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
      if (faces.length >= 2) {
        return faces.map((s) => ({
          pitchDegrees: s.pitchDegrees,
          azimuthDegrees: s.azimuthDegrees,
          areaMeters2: s.areaMeters2,
          ...(typeof s.centerLat === "number" && typeof s.centerLng === "number" ? { centerLat: s.centerLat, centerLng: s.centerLng, planeHeightAtCenterMeters: typeof s.planeHeightAtCenterMeters === "number" ? s.planeHeightAtCenterMeters : null } : {}),
        }));
      }
    } catch {
      /* an unreadable row says nothing */
    }
  }
  return null;
}

const jpegSrc = (jpeg: Buffer) => `data:image/jpeg;base64,${jpeg.toString("base64")}`;

/** How long a report waits for the photo read before it goes on without it (the answer is still kept when it comes). */
const PHOTO_READ_WAIT_MS = 12_000;

/**
 * What the roof is covered with, read off the report's cover photo by the AI (./photoMaterialRead) — ONE OpenAI vision
 * call a roof: the answer, sure or not, is kept in a SyncState row by the measurement and read from there after. Null
 * when the read is not sure, when there is no AI key, or when it took too long.
 */
async function materialFromPhoto(measurementId: string, jpeg: Buffer): Promise<string | null> {
  const key = photoMaterialKey(measurementId);
  const kept = savedPhotoMaterial((await db.syncState.findUnique({ where: { key }, select: { cursor: true } }))?.cursor);
  if (kept) return photoMaterialWord(kept.answer);
  const ask = runVisionJson<unknown>({ systemPrompt: PHOTO_MATERIAL_SYSTEM, userPrompt: PHOTO_MATERIAL_USER, imageUrl: jpegSrc(jpeg), detail: "high" })
    .then(async (answer) => {
      // no answer (no key, or not JSON): nothing kept, so the next report asks again
      if (answer == null) return null;
      const cursor = JSON.stringify({ answer, at: new Date().toISOString() } satisfies PhotoMaterialSaved);
      await db.syncState.upsert({ where: { key }, update: { cursor }, create: { key, cursor } });
      return answer;
    })
    .catch((err) => {
      console.warn("[roof-report] the photo read failed:", err instanceof Error ? err.message : err);
      return null;
    });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((done) => {
    timer = setTimeout(() => done(null), PHOTO_READ_WAIT_MS);
  });
  const answer = await Promise.race([ask, late]);
  clearTimeout(timer);
  return photoMaterialWord(answer);
}

/**
 * `preparedBy`: the name and phone the report carries in place of the measuring company's — a report bought on its
 * own (lib/roofReportShop) is measured under the shop's company and prepared by its buyer. No logo, the report's own
 * accent.
 */
export async function loadRoofReport(measurementId: string, copy: RoofReportCopy, opts: { preparedBy?: { name: string; phone: string | null }; waitingGone?: boolean } = {}): Promise<{ ok: true; report: LoadedRoofReport } | { ok: false; reason: string }> {
  const row = await db.roofMeasurement.findUnique({ where: { id: measurementId }, include: { organization: { select: { name: true, phone: true, website: true, address: true, logoUrl: true, primaryColor: true } } } });
  if (!row) return { ok: false, reason: "That roof measurement is not on file." };
  const dto = toDTO(row);
  const provenance = (dto.provenance ?? {}) as unknown as Record<string, unknown>;
  const figures = rowFigures({ instant: dto.instant, provenance, columns: { areaSqft: row.areaSqft, squares: row.squares, lat: row.lat, lng: row.lng } });
  const main = dto.instant && figures.mainIndex != null ? dto.instant.structures[figures.mainIndex] ?? null : null;
  const org = row.organization;
  // The job's state: the measurement's own, else read off its address, else the company's.
  const state = resolveStateCode(row.state) ?? stateFromAddress([row.address, row.city, row.state, row.zip].filter(Boolean).join(", ")) ?? stateFromAddress(org?.address ?? null);
  // THE PITCH IS EAGLEVIEW'S (owner, 2026-11-20: "make sure it gives EagleView accurate data"). The roof page shows
  // the pitch measured off the height map when it has one; the report prints the figure EagleView measured, and the
  // height map's beside it when the two differ by a whole step. Without EagleView's, the height map's, and said so.
  const evPitch = typeof main?.pitch === "string" && /^\d+(\.\d+)?\/12/.test(main.pitch.trim()) ? main.pitch.trim().split(" ")[0] : null;
  const rowPitch = figures.predominantPitch ?? row.predominantPitch;
  const rowFrom: PitchFrom | null = !rowPitch ? null : figures.pitchKind === "measured" || figures.pitchKind === "legacy" ? "measured" : figures.pitchKind === "solar" || row.source === "solar" ? "google" : "eagleview";
  const riseOf = (p: string | null) => (p ? Number(p.split("/")[0]) : NaN);
  const pitch = evPitch ?? rowPitch;
  const pitchFrom: PitchFrom | null = evPitch ? "eagleview" : rowFrom;
  const pitchOther = evPitch && rowPitch && rowFrom === "measured" && Math.abs(Math.round(riseOf(rowPitch)) - Math.round(riseOf(evPitch))) >= 1 ? { label: rowPitch.split(" ")[0], from: "measured" as const } : null;
  const shown = { areaSqft: figures.areaSqft ?? row.areaSqft, squares: figures.squares ?? row.squares, pitch, facetCount: figures.facetCount ?? row.facetCount };
  // EagleView's packs still out when the report is made (the callers waited for them first).
  const waiting = ((provenance.instantPacks as { pending?: string[] } | undefined)?.pending ?? []).filter((p) => typeof p === "string");
  const outline = main?.outline && main.outline.length >= 4 ? main.outline : null;
  const quiet = <T,>(what: string, p: Promise<T>): Promise<T | null> =>
    p.catch((err) => {
      console.warn(`[roof-report] ${what}:`, err instanceof Error ? err.message : err);
      return null;
    });
  const faces = await quiet("no faces reading", googleFaces(row));
  const placed = (faces ?? []).flatMap((f) => (f.centerLat != null && f.centerLng != null ? [{ centerLat: f.centerLat, centerLng: f.centerLng, planeHeightAtCenterMeters: f.planeHeightAtCenterMeters ?? null, pitchDegrees: f.pitchDegrees, areaMeters2: f.areaMeters2 }] : []));
  const [picture, parts] = await Promise.all([
    quiet("no cover picture", roofReportPicture({ measurementId, instant: dto.instant, outline, pin: row.lat != null && row.lng != null ? { lat: row.lat, lng: row.lng } : null })),
    quiet("no parts pinned", roofReportParts(measurementId, placed)),
  ]);
  // Stories: EagleView's eave height; else the height map's, when its eaves read clearly.
  const eaveFromHeightsFt = parts?.eaveM != null ? Math.round(parts.eaveM * 3.28084 * 10) / 10 : null;
  const evEaves = main?.eaveHeightFt ? Object.values(main.eaveHeightFt).filter((n): n is number => typeof n === "number" && n > 0) : [];
  const storeys = storiesFromEave(evEaves.length ? Math.max(...evEaves) : null) ?? storiesFromEave(eaveFromHeightsFt);
  const said = roofFactsFromMeasurement(dto, { state, storeys: (storeys ?? 1) as 1 | 2 | 3, existingSaid: null }) ?? plainFacts(shown, state);
  // WHAT THE ROOF IS (2026-11-27): when EagleView did not say (or Google measured it), the AI reads it off the cover
  // photo — a sloped roof only (a flat one is offered membranes whatever it is), and not while EagleView's material
  // pack is still on its way.
  const materialComing = waiting.includes("property_data_id_003") && opts.waitingGone !== true;
  const seen =
    said && picture && !familyOfMaterial(said.existingMaterial) && !isFlatRoof(said) && !materialComing
      ? await quiet("no material read off the photo", materialFromPhoto(measurementId, picture.hero.jpeg))
      : null;
  const facts: RoofFacts | null = said && seen ? { ...said, existingMaterial: seen, existingMaterialFrom: "photo" } : said;
  const flown = (dto.instant?.imagery ?? []).find((im) => im.shotDate)?.shotDate ?? null;
  // Other buildings the measurement saw on the lot and this report does not cover.
  const ms = provenance.mainStructure as { others?: number; othersSqft?: number } | undefined;
  const others = ms && typeof ms.others === "number" && ms.others > 0 ? { count: ms.others, sqft: typeof ms.othersSqft === "number" && ms.othersSqft > 0 ? Math.round(ms.othersSqft) : null } : null;
  const data = roofReportData({
    copy,
    measurement: { id: row.id, address: row.address, city: row.city, state: row.state, zip: row.zip, measuredAt: row.createdAt },
    figures: shown,
    pitchFrom,
    pitchOther,
    eaveFromHeightsFt,
    waiting,
    waitingGone: opts.waitingGone === true,
    source: row.source === "solar" ? "google" : "eagleview",
    main,
    facts,
    state,
    photo: { from: picture?.from ?? null, date: picture?.date ?? null, widthFt: picture?.hero.widthFt ?? null },
    imageryDate: shotDateWords(flown),
    faces,
    others,
    company: opts.preparedBy
      ? { name: opts.preparedBy.name, phone: opts.preparedBy.phone, website: null, address: null, logoSrc: null, accent: null }
      : { name: org?.name ?? "JobFlex", phone: org?.phone ?? null, website: org?.website ?? null, address: org?.address ?? null, logoSrc: await pdfLogoSrc(org?.logoUrl ?? null), accent: brandAccent(org?.primaryColor)?.accent ?? null },
    now: new Date(),
  });
  // A pin for a part the report's own figures say the roof has none of would contradict them (EagleView calls a roof
  // "hip" and the lines have no rake): only the parts the lines count are pinned, and the face.
  const counted = new Set(data.lines.filter((l) => l.feet > 0).map((l) => l.key.toUpperCase()));
  const shownPins = (parts?.pins ?? []).filter((p) => p.kind === "FACE" || counted.has(p.kind));
  const pictures: ReportPdfPictures = {
    hero: picture ? jpegSrc(picture.hero.jpeg) : null,
    heroPin: picture?.hero.pin ?? null,
    wide: picture?.wide ? { src: jpegSrc(picture.wide.jpeg), widthFt: picture.wide.widthFt, pin: picture.wide.pin ?? null } : null,
    closeUps: (picture?.closeUps ?? []).map((c) => ({ label: c.label, src: jpegSrc(c.jpeg) })),
    parts: parts && shownPins.length >= 2 ? { src: jpegSrc(parts.jpeg), widthFt: parts.widthFt, pins: shownPins.map((p) => ({ kind: p.kind, x: p.at.x, y: p.at.y, ...(p.pitch ? { pitch: p.pitch } : {}) })) } : null,
  };
  return { ok: true, report: { data, pictures } };
}
