import "server-only";

// ROOF FACETS — FROM A SAVED MEASUREMENT (2026-11-11). The roof facet lab (/admin/roof-lab, platform admins only)
// runs the engine on what a measurement already left behind — nothing is ordered and, for the drawing itself, nothing
// is fetched: EagleView's outline and figures come off the RoofMeasurement row, Google's height map, mask and roof
// segments off the SolarCache row of the same address. Two pictures can be cut for the drawing to sit on: the height
// map shaded as a relief (always there), and Google's aerial photograph of the same tile (one GeoTIFF fetch; the
// stored link is tried first, a fresh dataLayers answer second). Both share the height map's grid, so the lines land
// on the roof without lining anything up.
//
// A roof measured from Google alone (no EagleView answer — the account's roof-area pack was being refused when this
// was written, 2026-11-12) has no EagleView outline and no saved height map. For those the height map is fetched once
// (one dataLayers answer and two rasters, then frozen in SolarCache like every other) and the outline is read off that
// height map inside the building Google's mask shows under the pin (./roofOutline), which needs no sliding onto it.
//
// A roof with no height map at all (2026-11-18 — the owner, on the first roof he tried once the diagram was drawn by
// Claude: "Google has no height map of this roof … so its facets cannot be read") has no facet drawing — but its
// DIAGRAM is drawn from the aerial photo alone (lib/roofTrace/claudeDraw), and a photo can be had without a height map:
// EagleView's own picture of the parcel, placed by its own corners, or Google's photograph at whatever detail Google
// has there. For such a roof the diagram's three readers (roofDiagramFrame, roofLabPicture's photo, roofDrawContext)
// work from that photo and a patch of ground worked out from the measured outline or the pin (./photoOnly).
//
// The callers gate on requirePlatformAdmin; nothing here checks who is asking.

import { gunzipSync } from "node:zlib";
import { db } from "@/lib/db";
import { instantAddressKey, isEagleViewEnabled, type InstantRoofData } from "@/lib/eagleview";
import { mainStructureOf } from "@/lib/roofDiagram/instantTotals";
import { buildStructureFootprints } from "@/lib/roofRecon/footprint";
import { SOLAR_DEFAULT_RADIUS_M, fetchRaster, fetchRgbRaster, getBuildingInsights, getDataLayers, isSolarEnabled, type BuildingInsights, type DataLayerUrls, type Raster, type RgbRaster } from "@/lib/solar";
import { solarCacheKey, writeSolarCache } from "@/lib/solarCache";
import { buildFacets } from "./engine";
import { isUtm, latLngToPixel, type RasterFrame } from "./geo";
import { toFacetModel, type FacetModel } from "./model";
import { roofOutline } from "./roofOutline";
import { bboxCoverage, bboxMetresPerPixel, emptyFacetModel, photoOnlyFrame } from "./photoOnly";
import { snapToPhoto } from "./photoSnap";
import { cutPhoto, orthoOnGrid, photoSlide, tileOnGrid, type GridArea, type GridPhoto } from "./evPhoto";
import { decodePng, encodePng } from "./png";
import { orthoImage } from "@/lib/roofPictureFetch";

/** The patch of ground a lab picture shows: the UTM corner of its top-left pixel and its size. East grows right, north falls. */
export interface PictureWindow {
  e0: number;
  n0: number;
  widthM: number;
  heightM: number;
}

export interface RoofLabDrawing {
  model: FacetModel;
  window: PictureWindow;
  imagery: { quality: string | null; date: string | null; pixelSizeM: number };
  /** whether there is an aerial photograph to draw on */
  photo: boolean;
  /** whose photograph it is: EagleView's own (when the measurement came with one and it could be lined up), else Google's */
  photoFrom: "eagleview" | "google" | null;
  /** the day EagleView's picture was flown, as they give it */
  photoDate: string | null;
}

interface Loaded {
  at: number;
  dsm: Raster;
  layers: DataLayerUrls;
  solar: { id: string; lat: number; lng: number; radiusM: number };
  drawing: RoofLabDrawing;
  /** the photograph the lines were set on and the page draws on, on the height map's grid */
  photo: GridPhoto | null;
}

/** Under this share of the outline showing a building in the height map, there is no roof there to read. */
const NO_BUILDING_SHARE = 0.45;

// What one look at a roof needs three times over (the drawing, then two pictures). Small and short-lived on purpose.
const KEEP_MS = 10 * 60_000;
const kept = new Map<string, Loaded>();
function remember(id: string, v: Loaded) {
  kept.delete(id);
  kept.set(id, v);
  while (kept.size > 6) kept.delete(kept.keys().next().value as string);
}

const unpackRaster = (meta: string, data: Uint8Array): Raster => {
  const m = JSON.parse(meta) as Omit<Raster, "data">;
  const raw = gunzipSync(Buffer.from(data));
  const out = new Float32Array(m.width * m.height);
  Buffer.from(out.buffer).set(raw.subarray(0, out.byteLength));
  return { ...m, data: out };
};

type Fail = { ok: false; reason: string };

type Structure = InstantRoofData["structures"][number];
type Outlined = Structure & { outline: NonNullable<Structure["outline"]> };
const hasOutline = (st: Structure | null): st is Outlined => Boolean(st?.outline && st.outline.length >= 3);
const mainOf = (inst: InstantRoofData | null, prov: Record<string, unknown>, origin: { lat: number | null; lng: number | null }): Structure | null => {
  if (!inst?.structures?.length) return null;
  const pick = mainStructureOf({ structures: inst.structures, provenance: prov, origin });
  return pick.index != null ? (inst.structures[pick.index] ?? null) : null;
};

/**
 * What a measurement left behind, as both ways of showing its roof read it: the row, EagleView's answer, and the
 * main building — with the outline of the same house measured another day when this measurement came without one.
 */
async function readMeasured(measurementId: string) {
  const row = await db.roofMeasurement.findUnique({
    where: { id: measurementId },
    select: { id: true, source: true, address: true, city: true, state: true, zip: true, lat: true, lng: true, areaSqft: true, predominantPitch: true, instantJson: true, provenanceJson: true },
  });
  if (!row) return null;
  let instant: InstantRoofData | null = null;
  let provenance: Record<string, unknown> = {};
  try {
    instant = row.instantJson ? (JSON.parse(row.instantJson) as InstantRoofData) : null;
    provenance = ((JSON.parse(row.provenanceJson ?? "{}") as { provenance?: Record<string, unknown> }).provenance ?? {}) as Record<string, unknown>;
  } catch {
    /* an unreadable row is treated as one without the data */
  }
  let structure: Structure | null = mainOf(instant, provenance, { lat: row.lat, lng: row.lng });
  const notes: string[] = [];
  if (!hasOutline(structure) && row.lat != null && row.lng != null) {
    // This measurement came without an outline (the outlines pack was not on that day, or the order failed). The same
    // house measured another day has one — EagleView's outline of a building does not change between orders.
    const others = await db.roofMeasurement.findMany({
      where: { id: { not: row.id }, instantJson: { not: null }, lat: { gte: row.lat - 0.0003, lte: row.lat + 0.0003 }, lng: { gte: row.lng - 0.0004, lte: row.lng + 0.0004 } },
      orderBy: { createdAt: "desc" },
      take: 12,
      select: { createdAt: true, lat: true, lng: true, instantJson: true, provenanceJson: true },
    });
    for (const o of others) {
      try {
        const inst = JSON.parse(o.instantJson ?? "null") as InstantRoofData | null;
        const prov = ((JSON.parse(o.provenanceJson ?? "{}") as { provenance?: Record<string, unknown> }).provenance ?? {}) as Record<string, unknown>;
        const st = mainOf(inst, prov, { lat: o.lat, lng: o.lng });
        if (hasOutline(st)) {
          structure = st;
          notes.push(`this measurement came without an outline; the outline and figures of the same address measured on ${o.createdAt.toISOString().slice(0, 10)} were used`);
          break;
        }
      } catch {
        /* an unreadable sibling is skipped */
      }
    }
  }
  return { row, instant, provenance, structure, notes };
}

async function load(measurementId: string): Promise<{ ok: true; v: Loaded } | Fail> {
  const hit = kept.get(measurementId);
  if (hit && Date.now() - hit.at < KEEP_MS) return { ok: true, v: hit };

  const measured = await readMeasured(measurementId);
  if (!measured) return { ok: false, reason: "That measurement is gone." };
  const { row, instant, provenance, structure, notes } = measured;
  // No EagleView outline anywhere: the roof is drawn inside an outline read off Google's own data instead.
  const fromGoogle = !hasOutline(structure);

  // The height map: the SolarCache row(s) of the same address, else the nearest one to the pin — else, fetched now.
  const place = instantAddressKey(row);
  const find = async () => {
    let c = place.replace(/\|/g, "")
      ? await db.solarCache.findMany({ where: { addressKey: { startsWith: `${place}#r` } }, select: { id: true, addressKey: true, dsmMetaJson: true } })
      : [];
    if (!c.length && row.lat != null && row.lng != null) {
      c = await db.solarCache.findMany({
        where: { lat: { gte: row.lat - 0.0005, lte: row.lat + 0.0005 }, lng: { gte: row.lng - 0.0007, lte: row.lng + 0.0007 } },
        select: { id: true, addressKey: true, dsmMetaJson: true },
        take: 8,
      });
    }
    return c;
  };
  let candidates = await find();
  if (!candidates.length && row.lat != null && row.lng != null && isSolarEnabled()) {
    // Never saved (a Google-only estimate keeps the segments, not the rasters): one dataLayers answer and its two
    // rasters, frozen for next time exactly as a measurement would have frozen them.
    try {
      const layers = await getDataLayers(row.lat, row.lng, SOLAR_DEFAULT_RADIUS_M);
      if (layers.dsmUrl && layers.maskUrl) {
        const [dsm0, mask0, insights0] = await Promise.all([fetchRaster(layers.dsmUrl), fetchRaster(layers.maskUrl), getBuildingInsights(row.lat, row.lng).catch(() => null)]);
        await writeSolarCache(solarCacheKey({ address: row.address ?? undefined, city: row.city ?? undefined, state: row.state ?? undefined, zip: row.zip ?? undefined, lat: row.lat, lng: row.lng }, SOLAR_DEFAULT_RADIUS_M), { lat: row.lat, lng: row.lng, layers, insights: insights0, dsm: dsm0, mask: mask0 });
        candidates = await find();
        if (candidates.length) notes.push("Google's height map of this roof was not saved with the measurement; it was fetched now and kept");
      }
    } catch (err) {
      console.warn("[roof-lab] height map fetch failed:", err instanceof Error ? err.message : err);
    }
  }
  if (!candidates.length) return { ok: false, reason: "Google has no height map of this roof (none was saved with the measurement, and none could be fetched now), so its facets cannot be read." };
  const widthOf = (c: { dsmMetaJson: string }) => { try { return (JSON.parse(c.dsmMetaJson) as { width?: number }).width ?? 0; } catch { return 0; } };
  const best = [...candidates].sort((a, b) => widthOf(b) - widthOf(a))[0];
  const solar = await db.solarCache.findUnique({ where: { id: best.id } });
  if (!solar) return { ok: false, reason: "The saved height map could not be read." };
  let dsm: Raster, mask: Raster, layers: DataLayerUrls, insights: BuildingInsights | null;
  try {
    dsm = unpackRaster(solar.dsmMetaJson, solar.dsmData);
    mask = unpackRaster(solar.maskMetaJson, solar.maskData);
    layers = JSON.parse(solar.layersJson) as DataLayerUrls;
    insights = solar.insightsJson ? (JSON.parse(solar.insightsJson) as BuildingInsights) : null;
  } catch {
    return { ok: false, reason: "The saved height map could not be read." };
  }
  if (!isUtm(dsm.epsg)) return { ok: false, reason: "The saved height map is in a projection the facet engine does not read." };
  const frame: RasterFrame = { originX: dsm.originX, originY: dsm.originY, pixelSizeM: dsm.pixelSizeM, epsg: dsm.epsg };

  const sameGrid = mask.width === dsm.width && mask.height === dsm.height;
  const priors = (insights?.segments ?? []).map((s) => {
    const c = latLngToPixel(frame, s.centerLat, s.centerLng);
    return { pitchDeg: s.pitchDegrees, azimuthDeg: s.azimuthDegrees, cx: c.x, cy: c.y, zc: s.planeHeightAtCenterMeters, areaM2: s.areaMeters2 };
  });
  let outline: Array<{ x: number; y: number }>;
  let leftOut: FacetModel["leftOut"] = null;
  if (hasOutline(structure)) {
    outline = structure.outline.map((p) => latLngToPixel(frame, p.lat, p.lng));
  } else {
    // No EagleView outline. Google's building mask says where to look (the building under the pin); the roof's own
    // outline is then read off the height map inside it (./roofOutline) — the mask alone takes in decks, driveways
    // and the strip beside a wall, and its traced edges run off square (owner, 2026-11-12: "should draw only roof").
    if (!sameGrid) return { ok: false, reason: "Google's building mask does not line up with its height map here, so there is no outline to draw inside." };
    const found = buildStructureFootprints(mask, { rawFallback: true }).structures.filter((x) => x.ring && x.ring.length >= 3);
    const pick = found.find((x) => x.onParcel) ?? [...found].sort((a, b) => b.maskAreaSqft - a.maskAreaSqft)[0];
    if (!pick?.ring) return { ok: false, reason: "Google's mask shows no building at this measurement's pin, and EagleView gave no outline, so there is nothing to draw inside." };
    // the footprint's frame is feet from the tile's centre, north up
    const stepFt = mask.pixelSizeM * 3.28084;
    const seed = pick.ring.map((p) => ({ x: p.x / stepFt + mask.width / 2, y: mask.height / 2 - p.y / stepFt }));
    const found2: string[] = [];
    const roof = roofOutline({ dsm, mask, seed, priors, trace: found2 });
    if (roof) {
      outline = roof.ring;
      const sqft = (m2: number) => Math.round(m2 * 10.7639);
      leftOut = { lowSqft: sqft(roof.leftOut.ground), deckSqft: sqft(roof.leftOut.deck), besideWallSqft: sqft(roof.leftOut.side), pastEdgeSqft: sqft(roof.leftOut.offPlane) };
      notes.push("EagleView gave no outline for this roof; the outline is read off Google's height map — what stands as high as a roof and lies on its planes — and squared to the building", ...found2);
    } else {
      outline = seed;
      notes.push("EagleView gave no outline for this roof; Google's own outline of the building is used as it came (the roof's edge could not be read off the height map)");
    }
  }

  const result = buildFacets({ dsm, mask: sameGrid ? mask : null, outline, register: !fromGoogle, priors, trace: notes });
  if (!result || !result.facets.length) return { ok: false, reason: "The height map shows no roof planes inside the roof's outline here (the outline may fall off the saved tile)." };
  // The lines are then set on the edges Google's photograph of the same tile shows (./photoSnap; owner, 2026-11-13:
  // "it's offset, not following the roof" — the height map is soft at an edge, the photograph is not). One GeoTIFF,
  // kept for the picture the page asks for next; without it the drawing stands as the height map gave it.
  const rgb = await aerialPhoto(layers, { lat: solar.lat, lng: solar.lng, radiusM: Number(/#r(\d+)$/.exec(solar.addressKey)?.[1]) || Math.round((dsm.width * dsm.pixelSizeM) / 2) }, dsm.epsg);
  // the patch of the grid the photograph is kept for: the drawing and 8 m all round (the page's picture is the
  // drawing and 5 m, measured after the lines have moved)
  const area: GridArea = (() => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const q of result.vertices) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
    const pad = Math.round(8 / dsm.pixelSizeM);
    return { x0: Math.max(0, Math.floor(x0) - pad), y0: Math.max(0, Math.floor(y0) - pad), x1: Math.min(dsm.width, Math.ceil(x1) + pad), y1: Math.min(dsm.height, Math.ceil(y1) + pad) };
  })();
  let photo: GridPhoto | null = rgb && rgb.pixelSizeM <= dsm.pixelSizeM * 2.01 ? tileOnGrid(rgb, frame, area) : null;
  let photoFrom: RoofLabDrawing["photoFrom"] = photo ? "google" : null;
  let photoDate: string | null = null;
  // EagleView's own picture of the parcel, when this measurement came with one (./evPhoto): twice as sharp as
  // Google's. It is lined up against Google's photograph, and used only when that lining-up is clear.
  const ortho = (instant?.imagery ?? [])
    .filter((im) => im.view === "ortho" && im.bbox && im.masked === false)
    .sort((a, b) => (b.bbox![2] - b.bbox![0]) * (b.bbox![3] - b.bbox![1]) - (a.bbox![2] - a.bbox![0]) * (a.bbox![3] - a.bbox![1]))[0];
  if (ortho?.bbox && photo && Math.abs(photo.scale - 1) < 0.01 && sameGrid) {
    try {
      const got = await orthoImage(ortho.token);
      const img = { ...decodePng(got.bytes), bbox: ortho.bbox };
      const aw = area.x1 - area.x0, ah = area.y1 - area.y0;
      const on = new Uint8Array(aw * ah);
      for (let y = 0; y < ah; y++) for (let x = 0; x < aw; x++) on[y * aw + x] = mask.data[(y + area.y0) * mask.width + x + area.x0] > 0 ? 1 : 0;
      const slide = photoSlide(photo, orthoOnGrid(img, frame, area, 1), on);
      const ftOf = (pxl: number) => (Math.abs(pxl) * dsm.pixelSizeM * 3.28084).toFixed(1);
      if (slide.clear) {
        photo = orthoOnGrid(img, frame, area, 2, slide);
        photoFrom = "eagleview";
        photoDate = ortho.shotDate ?? null;
        notes.push(`EagleView's own aerial picture${photoDate ? ` (flown ${photoDate})` : ""} is the photograph here: placed by its own corners it sat ${ftOf(slide.dx)} ft ${slide.dx >= 0 ? "east" : "west"} and ${ftOf(slide.dy)} ft ${slide.dy >= 0 ? "south" : "north"} of Google's, and was lined up with it`);
      } else {
        notes.push("EagleView's own aerial picture could not be lined up with the height map here (a steep roof photographed at a slant leans in the picture; so do trees over the roof), so Google's photograph is used");
      }
    } catch (err) {
      console.warn("[roof-lab] EagleView's picture was not used:", err instanceof Error ? err.message : err);
    }
  }
  if (photo) {
    const ph = photo;
    const rep = snapToPhoto(result, { width: ph.width, height: ph.height, data: ph.data, scale: ph.scale, toPhoto: (q) => ({ x: (q.x - ph.x0) * ph.scale, y: (q.y - ph.y0) * ph.scale }) }, dsm);
    const ft = (pxl: number) => (pxl * dsm.pixelSizeM * 3.28084).toFixed(1);
    if (rep.moved) notes.push(`${rep.moved} of the drawing's ${rep.lines} straight lines were set on the edge the aerial photograph shows (${ft(rep.meanPx)} ft on average, ${ft(rep.maxPx)} ft at the most)`);
  }
  // Google's elevation can be years older than the house. Where it shows no building under the outline there are no
  // facets to read, and a drawing made of the ground and the trees would be worse than none.
  if (!fromGoogle && result.quality.buildingShare < NO_BUILDING_SHARE) {
    const year = /^(\d{4})/.exec(solar.imageryDate ?? "")?.[1];
    return {
      ok: false,
      reason: `Google's height map of this spot${year ? ` is from ${year} and` : ""} shows a building under only ${Math.round(result.quality.buildingShare * 100)}% of EagleView's outline — the roof is newer than Google's data, or hidden from it. The facets are read off that height map, so this roof cannot be drawn yet.`,
    };
  }
  // What the drawing is held against: EagleView's figures for the structure, or — measured from Google alone —
  // Google's own estimate as the measurement saved it.
  const googleSegments = (provenance.solar as { segmentCount?: number } | undefined)?.segmentCount ?? null;
  const model = hasOutline(structure) && structure.areaSqft != null
    ? toFacetModel({ result, frame, eagleView: { areaSqft: structure.areaSqft, facetCount: structure.facetCount, pitch: structure.pitch }, reference: "EagleView", outlineFrom: fromGoogle ? "google" : "eagleview", notes })
    : toFacetModel({ result, frame, eagleView: { areaSqft: row.areaSqft, facetCount: googleSegments, pitch: row.predominantPitch?.split(" ")[0] ?? null }, reference: row.source === "solar" ? "Google" : "EagleView", outlineFrom: fromGoogle ? "google" : "eagleview", leftOut, notes });

  // The picture: the drawing plus 5 m all round, on whole pixels, inside the tile.
  const px = dsm.pixelSizeM;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of result.vertices) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  const pad = Math.round(5 / px);
  x0 = Math.max(0, Math.floor(x0) - pad); y0 = Math.max(0, Math.floor(y0) - pad);
  x1 = Math.min(dsm.width, Math.ceil(x1) + pad); y1 = Math.min(dsm.height, Math.ceil(y1) + pad);
  const window: PictureWindow = { e0: dsm.originX + x0 * px, n0: dsm.originY - y0 * px, widthM: (x1 - x0) * px, heightM: (y1 - y0) * px };

  const radius = Number(/#r(\d+)$/.exec(solar.addressKey)?.[1]) || Math.round((dsm.width * px) / 2);
  const v: Loaded = {
    at: Date.now(),
    dsm,
    layers,
    solar: { id: solar.id, lat: solar.lat, lng: solar.lng, radiusM: radius },
    drawing: {
      model,
      window,
      imagery: { quality: insights?.imageryQuality ?? layers.imageryQuality ?? null, date: solar.imageryDate ?? null, pixelSizeM: px },
      photo: photo != null,
      photoFrom,
      photoDate,
    },
    photo,
  };
  remember(measurementId, v);
  return { ok: true, v };
}

/** The facet drawing of one saved measurement, and the patch of ground its pictures show. */
export async function roofLabDrawing(measurementId: string): Promise<({ ok: true } & RoofLabDrawing) | Fail> {
  const r = await load(measurementId);
  return r.ok ? { ok: true, ...r.v.drawing } : r;
}

// ── A roof with no height map: on a photo alone ─────────────────────────────────────────────────────────────────────

/** A roof shown on an aerial photo with no height map behind it: the patch of ground, the photo cut to it, and why. */
interface PhotoOnly {
  at: number;
  window: PictureWindow;
  epsg: number;
  /** RGB at the photo's own sharpness, cut to the window */
  photo: { width: number; height: number; data: Uint8Array; mPerPx: number };
  photoFrom: "eagleview" | "google";
  photoDate: string | null;
  /** Google's word for its photo's detail (HIGH, MEDIUM, LOW); null for EagleView's */
  quality: string | null;
  model: FacetModel;
  /** why there is no facet drawing — the height-map engine's own sentence */
  why: string;
}
const keptPhoto = new Map<string, PhotoOnly>();
function rememberPhoto(id: string, v: PhotoOnly) {
  keptPhoto.delete(id);
  keptPhoto.set(id, v);
  while (keptPhoto.size > 6) keptPhoto.delete(keptPhoto.keys().next().value as string);
}

const dateWords = (d: unknown): string | null => {
  if (typeof d === "string") return d || null;
  const q = d as { year?: number; month?: number; day?: number } | null;
  return q?.year ? `${q.year}-${String(q.month ?? 1).padStart(2, "0")}-${String(q.day ?? 1).padStart(2, "0")}` : null;
};

/**
 * An aerial photo of a measured roof found without a height map, and the patch of ground it shows (./photoOnly):
 * EagleView's own picture of the parcel when the measurement came with one that covers the roof, placed by its own
 * corners; else Google's photograph of the place at the best detail Google has (its 10 cm flights first — the height
 * map may have failed for a reason of its own — then 25 cm, then 50 cm). `why` is the reason the height-map way gave.
 */
async function loadPhotoOnly(measurementId: string, why: string): Promise<{ ok: true; v: PhotoOnly } | Fail> {
  const hit = keptPhoto.get(measurementId);
  if (hit && Date.now() - hit.at < KEEP_MS) return { ok: true, v: hit };
  const measured = await readMeasured(measurementId);
  if (!measured) return { ok: false, reason: "That measurement is gone." };
  const { row, instant, structure } = measured;
  const pin = row.lat != null && row.lng != null ? { lat: row.lat, lng: row.lng } : null;
  const outline = hasOutline(structure) ? structure.outline : null;
  const first = photoOnlyFrame({ pin, outline });
  if (!first) return { ok: false, reason: `${why} And this measurement has no place on the map (no pin and no outline), so no aerial photo of it can be looked for.` };

  let frame = first;
  let photo: PhotoOnly["photo"] | null = null;
  let photoFrom: PhotoOnly["photoFrom"] = "google";
  let photoDate: string | null = null;
  let quality: string | null = null;
  const tried: string[] = [];

  // 1. EagleView's own picture of the parcel, by its own corners
  const ortho = (instant?.imagery ?? [])
    .filter((im) => im.view === "ortho" && im.bbox && im.masked === false && im.token)
    .sort((a, b) => (b.bbox![2] - b.bbox![0]) * (b.bbox![3] - b.bbox![1]) - (a.bbox![2] - a.bbox![0]) * (a.bbox![3] - a.bbox![1]))[0];
  if (!ortho?.bbox) tried.push("EagleView sent no aerial picture with this measurement");
  else if (!isEagleViewEnabled()) tried.push("EagleView's picture cannot be fetched on this server");
  else if (bboxCoverage(ortho.bbox, frame.window, frame.epsg) < 0.9) tried.push("EagleView's picture does not cover the whole roof");
  else {
    try {
      const got = await orthoImage(ortho.token);
      const img = { ...decodePng(got.bytes), bbox: ortho.bbox };
      // at the picture's own sharpness (EagleView's is about 5 cm a pixel), within reason
      const mPerPx = Math.min(0.3, Math.max(0.04, bboxMetresPerPixel(ortho.bbox, img.width)));
      const w = frame.window;
      const on = orthoOnGrid(img, { originX: w.e0, originY: w.n0, pixelSizeM: mPerPx, epsg: frame.epsg }, { x0: 0, y0: 0, x1: Math.round(w.widthM / mPerPx), y1: Math.round(w.heightM / mPerPx) }, 1);
      photo = { width: on.width, height: on.height, data: on.data, mPerPx: w.widthM / on.width };
      photoFrom = "eagleview";
      photoDate = ortho.shotDate ?? null;
    } catch (err) {
      tried.push("EagleView no longer serves this measurement's picture");
      console.warn("[roof-lab] photo alone: EagleView's picture was not used:", err instanceof Error ? err.message : err);
    }
  }

  // 2. Google's photograph of the place, at the best detail it has
  if (!photo && !isSolarEnabled()) tried.push("no Google key is set on this server");
  if (!photo && isSolarEnabled()) {
    for (const want of ["HIGH", "MEDIUM", "LOW"] as const) {
      try {
        const layers = await getDataLayers(frame.centre.lat, frame.centre.lng, SOLAR_DEFAULT_RADIUS_M, want);
        if (!layers.rgbUrl) continue;
        const rgb = await fetchRgbRaster(layers.rgbUrl);
        // the photograph's own zone, should it differ (a place on a zone's edge)
        const fr = isUtm(rgb.epsg) && rgb.epsg !== frame.epsg ? photoOnlyFrame({ pin, outline, epsg: rgb.epsg }) ?? frame : frame;
        const px = rgb.pixelSizeM, w = fr.window;
        // the patch on the photograph's own pixels, kept inside it
        const x0 = Math.max(0, Math.floor((w.e0 - rgb.originX) / px)), y0 = Math.max(0, Math.floor((rgb.originY - w.n0) / px));
        const x1 = Math.min(rgb.width, Math.ceil((w.e0 + w.widthM - rgb.originX) / px)), y1 = Math.min(rgb.height, Math.ceil((rgb.originY - (w.n0 - w.heightM)) / px));
        if (x1 - x0 < 24 || y1 - y0 < 24 || (x1 - x0) * (y1 - y0) * px * px < 0.6 * w.widthM * w.heightM) continue;
        const data = new Uint8Array((x1 - x0) * (y1 - y0) * 3);
        for (let y = y0; y < y1; y++) data.set(rgb.data.subarray((y * rgb.width + x0) * 3, (y * rgb.width + x1) * 3), (y - y0) * (x1 - x0) * 3);
        frame = { ...fr, window: { e0: rgb.originX + x0 * px, n0: rgb.originY - y0 * px, widthM: (x1 - x0) * px, heightM: (y1 - y0) * px } };
        photo = { width: x1 - x0, height: y1 - y0, data, mPerPx: px };
        photoFrom = "google";
        photoDate = dateWords(layers.imageryDate);
        quality = layers.imageryQuality && layers.imageryQuality !== "UNKNOWN" ? layers.imageryQuality : want;
        break;
      } catch (err) {
        console.warn(`[roof-lab] photo alone: Google's ${want} photograph was not had:`, err instanceof Error ? err.message : err);
      }
    }
    if (!photo) tried.push("Google has no aerial photograph of this place at any detail");
  }
  if (!photo) return { ok: false, reason: `${why} No other aerial photo of it was found either (${tried.join("; ")}), so the diagram cannot be drawn. The estimate is not affected.` };

  const notes = [
    why,
    photoFrom === "eagleview"
      ? `The diagram is drawn on EagleView's own aerial picture${photoDate ? ` (flown ${photoDate})` : ""}, placed by its own corners.`
      : `The diagram is drawn on Google's aerial photograph${quality && quality !== "HIGH" ? ` at its ${quality.toLowerCase()} detail (${Math.round(photo.mPerPx * 100)} cm a pixel)` : ""}.`,
  ];
  const v: PhotoOnly = {
    at: Date.now(),
    window: frame.window,
    epsg: frame.epsg,
    photo,
    photoFrom,
    photoDate,
    quality,
    model: emptyFacetModel({
      epsg: frame.epsg,
      corners: frame.corners,
      pitch: (hasOutline(structure) ? structure.pitch : null) ?? row.predominantPitch?.split(" ")[0] ?? null,
      outlineFrom: outline ? "eagleview" : "google",
      reference: row.source === "solar" ? "Google" : "EagleView",
      areaSqft: (hasOutline(structure) ? structure.areaSqft : null) ?? row.areaSqft,
      facetCount: hasOutline(structure) ? structure.facetCount ?? null : null,
      notes,
    }),
    why,
  };
  rememberPhoto(measurementId, v);
  return { ok: true, v };
}

/** The roof as either way shows it: with its height map (the lab's drawing), or on a photo alone. */
async function either(measurementId: string): Promise<{ ok: true; lab: Loaded; alone: null } | { ok: true; lab: null; alone: PhotoOnly } | Fail> {
  const kept1 = keptPhoto.get(measurementId);
  if (kept1 && Date.now() - kept1.at < KEEP_MS) return { ok: true, lab: null, alone: kept1 };
  const r = await load(measurementId);
  if (r.ok) return { ok: true, lab: r.v, alone: null };
  if (r.reason === "That measurement is gone.") return r;
  const p = await loadPhotoOnly(measurementId, r.reason);
  return p.ok ? { ok: true, lab: null, alone: p.v } : p;
}

/**
 * What the roof diagram's card needs to begin (2026-11-18): the patch of ground and whether there is a photo — from
 * the height-map drawing when the roof has one (`engine` true: the facet drawing comes with it), else from a photo
 * alone (`engine` false, an empty facet model, and `why` there is no height-map drawing).
 */
export async function roofDiagramFrame(measurementId: string): Promise<({ ok: true; engine: boolean; why: string | null } & RoofLabDrawing) | Fail> {
  const r = await either(measurementId);
  if (!r.ok) return r;
  if (r.lab) return { ok: true, engine: true, why: null, ...r.lab.drawing };
  const a = r.alone;
  return { ok: true, engine: false, why: a.why, model: a.model, window: a.window, imagery: { quality: a.quality, date: a.photoFrom === "google" ? a.photoDate : null, pixelSizeM: a.photo.mPerPx }, photo: true, photoFrom: a.photoFrom, photoDate: a.photoFrom === "eagleview" ? a.photoDate : null };
}

/** The height map over `w`, shaded as a relief (light from the north-west), two picture pixels a raster pixel. */
function reliefPng(dsm: Raster, w: PictureWindow): Buffer {
  const px = dsm.pixelSizeM, S = 2;
  const x0 = (w.e0 - dsm.originX) / px, y0 = (dsm.originY - w.n0) / px;
  const W = Math.round((w.widthM / px) * S), H = Math.round((w.heightM / px) * S);
  const at = (x: number, y: number) => dsm.data[Math.min(dsm.height - 1, Math.max(0, y)) * dsm.width + Math.min(dsm.width - 1, Math.max(0, x))];
  const zAt = (fx: number, fy: number) => {
    const xi = Math.floor(fx), yi = Math.floor(fy), tx = fx - xi, ty = fy - yi;
    return (at(xi, yi) * (1 - tx) + at(xi + 1, yi) * tx) * (1 - ty) + (at(xi, yi + 1) * (1 - tx) + at(xi + 1, yi + 1) * tx) * ty;
  };
  const out = new Uint8Array(W * H * 3);
  for (let py = 0; py < H; py++) for (let qx = 0; qx < W; qx++) {
    const fx = x0 + (qx + 0.5) / S - 0.5, fy = y0 + (py + 0.5) / S - 0.5;
    const dzdx = (zAt(fx + 1, fy) - zAt(fx - 1, fy)) / (2 * px), dzdy = (zAt(fx, fy + 1) - zAt(fx, fy - 1)) / (2 * px);
    const shade = Math.max(0, (dzdx * 0.5 + dzdy * 0.5 + 0.707) / Math.hypot(dzdx, dzdy, 1));
    const v = 46 + 200 * Math.min(1, shade * 1.15);
    const i = (py * W + qx) * 3;
    out[i] = v * 0.96; out[i + 1] = v * 0.95; out[i + 2] = v;
  }
  return encodePng(out, W, H);
}

/**
 * Google's aerial photograph of a tile, or null: the link saved with the height map first (Google's links age), a
 * fresh answer for the same tile second. Never throws.
 */
async function aerialPhoto(layers: DataLayerUrls, tile: { lat: number; lng: number; radiusM: number }, epsg: number | null): Promise<RgbRaster | null> {
  if (!isSolarEnabled()) return null;
  for (const url of [layers.rgbUrl, null]) {
    try {
      const link = url ?? (await getDataLayers(tile.lat, tile.lng, tile.radiusM)).rgbUrl;
      if (!link) continue;
      const rgb = await fetchRgbRaster(link);
      if (rgb.epsg != null && rgb.epsg !== epsg) continue;
      return rgb;
    } catch (err) {
      console.warn("[roof-lab] aerial photograph fetch failed:", err instanceof Error ? err.message : err);
    }
  }
  return null;
}

/**
 * EagleView's own aerial picture of a measurement's parcel (their widest clear ortho), with where it lies — for the
 * lab to be checked against (2026-11-13, the first day their imagery pack answered). Bytes as EagleView sent them.
 */
export async function roofLabOrtho(measurementId: string): Promise<{ ok: true; bytes: Uint8Array; contentType: string; bbox: [number, number, number, number]; shotDate: string | null } | Fail> {
  const row = await db.roofMeasurement.findUnique({ where: { id: measurementId }, select: { instantJson: true } });
  if (!row?.instantJson) return { ok: false, reason: "That measurement has no EagleView answer." };
  let instant: InstantRoofData;
  try { instant = JSON.parse(row.instantJson) as InstantRoofData; } catch { return { ok: false, reason: "The saved EagleView answer could not be read." }; }
  const wide = (instant.imagery ?? [])
    .filter((im) => im.view === "ortho" && im.bbox && im.masked === false)
    .sort((a, b) => (b.bbox![2] - b.bbox![0]) * (b.bbox![3] - b.bbox![1]) - (a.bbox![2] - a.bbox![0]) * (a.bbox![3] - a.bbox![1]))[0];
  if (!wide?.bbox) return { ok: false, reason: "EagleView sent no aerial picture with this measurement (measure the roof again now that their imagery is on)." };
  try {
    const img = await orthoImage(wide.token);
    return { ok: true, bytes: img.bytes, contentType: img.contentType, bbox: wide.bbox, shotDate: wide.shotDate ?? null };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : "EagleView did not return the picture." };
  }
}

/** One of the lab's two pictures of a measurement's roof, as PNG bytes. */
export async function roofLabPicture(measurementId: string, kind: "photo" | "relief"): Promise<{ ok: true; png: Buffer } | Fail> {
  // a roof with no height map has no relief, but its diagram's photo is served here all the same
  if (kind === "photo") {
    const e = await either(measurementId);
    if (!e.ok) return e;
    if (e.alone) return { ok: true, png: encodePng(e.alone.photo.data, e.alone.photo.width, e.alone.photo.height) };
  }
  const r = await load(measurementId);
  if (!r.ok) return r;
  const v = r.v;
  if (kind === "relief") return { ok: true, png: reliefPng(v.dsm, v.drawing.window) };
  if (!v.photo) return { ok: false, reason: isSolarEnabled() ? "Google did not return the aerial photograph for this tile." : "No Google key is set, so the aerial photograph cannot be fetched." };
  const w = v.drawing.window, px = v.dsm.pixelSizeM;
  const wx0 = Math.round((w.e0 - v.dsm.originX) / px), wy0 = Math.round((v.dsm.originY - w.n0) / px);
  const cut = cutPhoto(v.photo, { x0: wx0, y0: wy0, x1: wx0 + Math.round(w.widthM / px), y1: wy0 + Math.round(w.heightM / px) });
  return { ok: true, png: encodePng(cut.data, cut.width, cut.height) };
}

/**
 * What the automatic drawing (lib/roofTrace/autoServer, 2026-11-16) works from: the picture's window, the facet
 * drawing (its lines are the first draft), the aerial photo cut to the window at its own resolution (EagleView's when
 * it could be lined up, else Google's; null without one), and the height map over the window — heights above sea
 * level by the window's metres (x right, y down), and the ground's, taken as the low 15th percentile of the window.
 */
export interface RoofDrawContext {
  window: PictureWindow;
  model: FacetModel;
  photo: { width: number; height: number; rgb: Uint8Array; mPerPx: number; from: "eagleview" | "google" } | null;
  heights: { at(x: number, y: number): number | null; ground: number };
  imageryDate: string | null;
  /** when the photo was taken: EagleView's flight, or Google's (the heights' own date) */
  photoDate: string | null;
  /**
   * Set when the roof has no height map and is shown on a photo alone: why (the engine's sentence). The model then
   * has no lines and the heights answer nothing — only a drawer that works from the photo alone can use it.
   */
  photoOnly?: string;
}

export async function roofDrawContext(measurementId: string): Promise<({ ok: true } & RoofDrawContext) | Fail> {
  const e = await either(measurementId);
  if (!e.ok) return e;
  if (e.alone) {
    const a = e.alone;
    return { ok: true, window: a.window, model: a.model, photo: { width: a.photo.width, height: a.photo.height, rgb: a.photo.data, mPerPx: a.photo.mPerPx, from: a.photoFrom }, heights: { at: () => null, ground: 0 }, imageryDate: a.photoFrom === "google" ? a.photoDate : null, photoDate: a.photoDate, photoOnly: a.why };
  }
  const v = e.lab, w = v.drawing.window, dsm = v.dsm, px = dsm.pixelSizeM;
  let photo: RoofDrawContext["photo"] = null;
  if (v.photo) {
    const wx0 = Math.round((w.e0 - dsm.originX) / px), wy0 = Math.round((dsm.originY - w.n0) / px);
    const cut = cutPhoto(v.photo, { x0: wx0, y0: wy0, x1: wx0 + Math.round(w.widthM / px), y1: wy0 + Math.round(w.heightM / px) });
    photo = { width: cut.width, height: cut.height, rgb: cut.data, mPerPx: w.widthM / cut.width, from: v.drawing.photoFrom ?? "google" };
  }
  const raw = (x: number, y: number) => dsm.data[Math.min(dsm.height - 1, Math.max(0, y)) * dsm.width + Math.min(dsm.width - 1, Math.max(0, x))];
  const at = (xm: number, ym: number): number | null => {
    const fx = (w.e0 + xm - dsm.originX) / px - 0.5, fy = (dsm.originY - (w.n0 - ym)) / px - 0.5;
    if (fx < 0 || fy < 0 || fx >= dsm.width - 1 || fy >= dsm.height - 1) return null;
    const xi = Math.floor(fx), yi = Math.floor(fy), tx = fx - xi, ty = fy - yi;
    const h = (raw(xi, yi) * (1 - tx) + raw(xi + 1, yi) * tx) * (1 - ty) + (raw(xi, yi + 1) * (1 - tx) + raw(xi + 1, yi + 1) * tx) * ty;
    return Number.isFinite(h) ? h : null;
  };
  const sample: number[] = [];
  const stepM = Math.max(px, Math.max(w.widthM, w.heightM) / 120);
  for (let y = 0; y < w.heightM; y += stepM) for (let x = 0; x < w.widthM; x += stepM) { const h = at(x, y); if (h != null) sample.push(h); }
  sample.sort((a, b) => a - b);
  const ground = sample.length ? sample[Math.floor(sample.length * 0.15)] : 0;
  return { ok: true, window: w, model: v.drawing.model, photo, heights: { at, ground }, imageryDate: v.drawing.imagery.date, photoDate: photo?.from === "eagleview" ? v.drawing.photoDate ?? null : v.drawing.imagery.date };
}
