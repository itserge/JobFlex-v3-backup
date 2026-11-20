import "server-only";

// THE COVER PICTURE (2026-11-19). Owner: "lets make professional roof report without diagram, just good polished pic
// of the roof". One aerial photo of the house, made ready for the cover:
//   1. THE SOURCE — EagleView's own aerial of the property when the measurement carried one (about 5 cm a pixel; it
//      came with the measurement, nothing more is bought); else Google's aerial photograph of the place, at the best
//      detail Google has there (one dataLayers call). EagleView stops serving an order's picture after a while (410)
//      — then Google's is used, and the report says whose photo it shows.
//   2. THE CUT — the roof in the middle with a margin of yard, at the cover's shape (./pictureFrame, ./pictureCut).
//   3. THE POLISH — enlarged smoothly to print size, its tones stretched to the full range, a touch more colour,
//      sharpened, and the corners eased darker so the eye rests on the house (./pictureCut). NOTHING IS DRAWN INTO IT:
//      no outline, no lines. Where the house stands is handed to the PDF, which sets a pin over the picture (owner,
//      2026-11-20: "put a kind of a pin on the middle, which roof is it").
// A made picture is kept in memory for a few minutes (the contractor's and the homeowner's copy ask one after the
// other). Returns null when no source could be had — the report then prints without a photo and says so.

import type { InstantRoofData } from "@/lib/eagleview";
import { isEagleViewEnabled } from "@/lib/eagleview";
import { orthoImage } from "@/lib/roofPictureFetch";
import { fetchRgbRaster, getDataLayers, isSolarEnabled, quantiseRadiusM, type SolarDate } from "@/lib/solar";
import { toUtm } from "@/lib/roofFacets/geo";
import { roofDrawContext } from "@/lib/roofFacets/server";
import { cutBboxPicture, cutPartsPicture, cutUtmPicture, googleAsk, type CutPicture, type CutSet, type LatLng } from "./pictureCut";
import { eaveHeightAboveGround, modelOutline, roofPins, type RoofPin } from "./roofPins";

/** The report's pictures of one roof (the cover's, the property view, the close-ups), and whose photograph they are. */
export interface ReportPicture extends CutSet {
  from: "eagleview" | "google";
  /** when it was flown, in words; null when the source did not say */
  date: string | null;
}

const KEEP_MS = 10 * 60_000;
const KEEP_MAX = 12;
const kept = new Map<string, { at: number; picture: ReportPicture | null }>();

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "April 26, 2026" from EagleView's "04/26/2026" or an ISO date; the text as it came when it is neither. */
export function shotDateWords(raw: string | null | undefined): string | null {
  const t = (raw ?? "").trim();
  if (!t) return null;
  const us = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const [y, m, d] = us ? [Number(us[3]), Number(us[1]), Number(us[2])] : iso ? [Number(iso[1]), Number(iso[2]), Number(iso[3])] : [0, 0, 0];
  if (!y || m < 1 || m > 12) return t;
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

const solarDateWords = (d: SolarDate | null): string | null => (d?.year && d.month ? `${MONTHS[d.month - 1]}${d.day ? ` ${d.day},` : ""} ${d.year}` : d?.year ? String(d.year) : null);

/** EagleView's clear aerial of the property, the widest one: its bytes and its corners. */
async function fromEagleView(instant: InstantRoofData | null, outline: LatLng[] | null, pin: LatLng | null): Promise<ReportPicture | null> {
  const ortho = (instant?.imagery ?? [])
    .filter((im) => im.view === "ortho" && im.bbox && im.masked === false && im.token)
    .sort((a, b) => (b.bbox![2] - b.bbox![0]) * (b.bbox![3] - b.bbox![1]) - (a.bbox![2] - a.bbox![0]) * (a.bbox![3] - a.bbox![1]))[0];
  if (!ortho?.bbox || !isEagleViewEnabled()) return null;
  const got = await orthoImage(ortho.token);
  const cut = await cutBboxPicture({ bytes: got.bytes, bbox: ortho.bbox, outline, pin });
  return cut ? { ...cut, from: "eagleview", date: shotDateWords(ortho.shotDate) } : null;
}

/** Google's aerial photograph of the place, at the best detail it has there. */
async function fromGoogle(outline: LatLng[] | null, pin: LatLng | null): Promise<ReportPicture | null> {
  if (!isSolarEnabled()) return null;
  const ask = googleAsk(outline, pin);
  if (!ask) return null;
  for (const want of ["HIGH", "MEDIUM", "LOW"] as const) {
    try {
      const layers = await getDataLayers(ask.centre.lat, ask.centre.lng, quantiseRadiusM(ask.radiusM), want);
      if (!layers.rgbUrl) continue;
      const cut = await cutUtmPicture({ raster: await fetchRgbRaster(layers.rgbUrl), outline, pin: ask.centre });
      if (cut) return { ...cut, from: "google", date: solarDateWords(layers.imageryDate) };
    } catch (err) {
      console.warn(`[roof-report] Google's ${want} photograph was not had:`, err instanceof Error ? err.message : err);
    }
  }
  return null;
}

/**
 * The cover picture of one measured roof. `outline` is the measured building's outline (to find the roof — it is
 * never drawn), `pin` the measurement's own point. Null when neither EagleView nor Google gave a photo.
 */
export async function roofReportPicture(input: { measurementId: string; instant: InstantRoofData | null; outline: LatLng[] | null; pin: LatLng | null }): Promise<ReportPicture | null> {
  const hit = kept.get(input.measurementId);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.picture;
  let picture: ReportPicture | null = null;
  try {
    picture = await fromEagleView(input.instant, input.outline, input.pin);
  } catch (err) {
    console.warn("[roof-report] EagleView's picture was not used:", err instanceof Error ? err.message : err);
  }
  if (!picture) {
    try {
      picture = await fromGoogle(input.outline, input.pin);
    } catch (err) {
      console.warn("[roof-report] Google's photograph was not used:", err instanceof Error ? err.message : err);
    }
  }
  kept.delete(input.measurementId);
  // a picture is kept; a miss is asked again next time (the source may answer then)
  if (picture) kept.set(input.measurementId, { at: Date.now(), picture });
  while (kept.size > KEEP_MAX) kept.delete(kept.keys().next().value!);
  return picture;
}

/** The roof's parts, pinned on its photo (./roofPins): the picture, the pins on it, and the eaves' height the map shows. */
export type ReportParts = CutPicture & {
  pins: Array<RoofPin & { at: { x: number; y: number } }>;
  from: "eagleview" | "google";
  /** the eaves' height above the ground as the height map reads it, metres; null when no edge reads as an eave */
  eaveM: number | null;
};

/** One of Google's roof faces where it sits: its middle (lat/lng), the plane's height there, its pitch and size. */
export interface PlacedFace {
  centerLat: number;
  centerLng: number;
  planeHeightAtCenterMeters?: number | null;
  pitchDegrees: number;
  areaMeters2: number;
}

const keptParts = new Map<string, { at: number; parts: ReportParts | null }>();

/**
 * THE ROOF'S PARTS, PINNED (owner, 2026-11-20: "don't draw any lines, but … fancy nice pins with the names above it,
 * what it is"). The roof's reading off its height map (lib/roofFacets — the photo it was lined up with comes with it):
 * every pin a spot the height map confirms (./roofPins), on the roof's own photo cut tight. `faces`: Google's faces of
 * this roof, for the face pin. Null — and the report prints without the page — when the roof has no height map, no
 * photo, or nothing confirmed to pin.
 */
export async function roofReportParts(measurementId: string, faces: ReadonlyArray<PlacedFace> | null): Promise<ReportParts | null> {
  const hit = keptParts.get(measurementId);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.parts;
  let parts: ReportParts | null = null;
  try {
    const ctx = await roofDrawContext(measurementId);
    if (ctx.ok && !ctx.photoOnly && ctx.photo) {
      const w = ctx.window;
      const outline = modelOutline(ctx.model, w);
      const at = (v: { e: number; n: number }) => ({ x: v.e - w.e0, y: w.n0 - v.n });
      const lines = ctx.model.edges.map((e) => ({ type: e.type as string, a: at(ctx.model.vertices[e.a]), b: at(ctx.model.vertices[e.b]) }));
      const placed = (faces ?? []).map((f) => ({ ...at(toUtm(f.centerLat, f.centerLng, ctx.model.epsg)), planeHeight: f.planeHeightAtCenterMeters ?? null, pitchDegrees: f.pitchDegrees, areaM2: f.areaMeters2 }));
      const pins = roofPins({ outline, height: ctx.heights.at, lines, faces: placed });
      const cut = pins.length >= 2 ? await cutPartsPicture({ rgb: ctx.photo.rgb, width: ctx.photo.width, height: ctx.photo.height, mPerPx: ctx.photo.mPerPx, outline, pins }) : null;
      if (cut && cut.pins.length >= 2) parts = { ...cut, from: ctx.photo.from, eaveM: eaveHeightAboveGround(outline, ctx.heights.at, ctx.heights.ground) };
    }
  } catch (err) {
    console.warn("[roof-report] the roof's parts were not pinned:", err instanceof Error ? err.message : err);
  }
  keptParts.delete(measurementId);
  keptParts.set(measurementId, { at: Date.now(), parts });
  while (keptParts.size > KEEP_MAX) keptParts.delete(keptParts.keys().next().value!);
  return parts;
}
