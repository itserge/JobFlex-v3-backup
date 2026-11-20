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
import { fromUtm, toUtm } from "@/lib/roofFacets/geo";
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
  holds?: boolean;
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
/** Ground added round the reading's patch when Google's photo is fetched for the parts page, metres a side. */
const PARTS_PAD_M = 9;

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
  // Why a report goes without the page is said in the log, every time (2026-11-20: a roof whose pins were found in a
  // test printed no page on the live site, and nothing said why).
  const skip = (why: string) => console.warn(`[roof-report] no parts page for ${measurementId}: ${why}`);
  try {
    const ctx = await roofDrawContext(measurementId);
    if (!ctx.ok) skip(`the roof's reading failed — ${ctx.reason}`);
    else if (ctx.photoOnly) skip(`the roof has no height map — ${ctx.photoOnly}`);
    else {
      const w = ctx.window;
      const outline = modelOutline(ctx.model, w);
      const at = (v: { e: number; n: number }) => ({ x: v.e - w.e0, y: w.n0 - v.n });
      const lines = ctx.model.edges.map((e) => ({ type: e.type as string, a: at(ctx.model.vertices[e.a]), b: at(ctx.model.vertices[e.b]) }));
      const placed = (faces ?? []).map((f) => ({ ...at(toUtm(f.centerLat, f.centerLng, ctx.model.epsg)), planeHeight: f.planeHeightAtCenterMeters ?? null, pitchDegrees: f.pitchDegrees, areaM2: f.areaMeters2 }));
      const pins = roofPins({ outline, height: ctx.heights.at, lines, faces: placed });
      // The picture the pins go on: the reading's own (the photo its lines were set on); else — or when that photo is
      // too tight to hold the whole roof at the page's shape — Google's photograph of the same spot with more ground
      // round it, fetched now. Google's photo and its height map share one grid, so the pins land true on it.
      const google = async () => {
        const g = await googleWindowPhoto(w, ctx.model.epsg, PARTS_PAD_M).catch((err) => {
          console.warn("[roof-report] Google's photo for the parts page:", err instanceof Error ? err.message : err);
          return null;
        });
        if (!g) return null;
        const shift = (p: { x: number; y: number }) => ({ x: p.x + PARTS_PAD_M, y: p.y + PARTS_PAD_M });
        const cut = await cutPartsPicture({ rgb: g.rgb, width: g.width, height: g.height, mPerPx: g.mPerPx, outline: outline.map(shift), pins: pins.map((p) => ({ ...p, ...shift(p) })) });
        return cut ? { ...cut, from: g.from } : null;
      };
      if (pins.length < 2) skip(`only ${pins.length} part(s) confirmed on the height map`);
      else {
        const own = ctx.photo ? await cutPartsPicture({ rgb: ctx.photo.rgb, width: ctx.photo.width, height: ctx.photo.height, mPerPx: ctx.photo.mPerPx, outline, pins }) : null;
        const ownCut = own && ctx.photo ? { ...own, from: ctx.photo.from } : null;
        const cut = ownCut?.holds ? ownCut : ((await google()) ?? ownCut);
        if (!cut) skip("no photo of the roof could be had (neither the reading's nor Google's)");
        else if (cut.pins.length < 2) skip(`the pins fell outside the photo's cut (${cut.pins.length} on it)`);
        else parts = { ...cut, eaveM: eaveHeightAboveGround(outline, ctx.heights.at, ctx.heights.ground) };
      }
    }
  } catch (err) {
    skip(`it threw — ${err instanceof Error ? err.message : String(err)}`);
  }
  keptParts.delete(measurementId);
  // a miss is asked again next time (a photo may answer then); a page made is kept for the other copy
  if (parts) keptParts.set(measurementId, { at: Date.now(), parts });
  while (keptParts.size > KEEP_MAX) keptParts.delete(keptParts.keys().next().value!);
  return parts;
}

/**
 * Google's aerial photograph over a reading's patch of ground (UTM `window`, x east and y south from its top-left
 * corner), on that patch's own grid at the photo's resolution — the parts page's picture when the reading came
 * without one. Null when Google has no photo of the place in the same projection.
 */
async function googleWindowPhoto(w0: { e0: number; n0: number; widthM: number; heightM: number }, epsg: number, padM = 0): Promise<{ rgb: Uint8Array; width: number; height: number; mPerPx: number; from: "google" } | null> {
  if (!isSolarEnabled()) return null;
  const w = { e0: w0.e0 - padM, n0: w0.n0 + padM, widthM: w0.widthM + 2 * padM, heightM: w0.heightM + 2 * padM };
  const centre = fromUtm(w.e0 + w.widthM / 2, w.n0 - w.heightM / 2, epsg);
  const radius = quantiseRadiusM(Math.max(25, Math.hypot(w.widthM, w.heightM) / 2 + 5));
  for (const want of ["HIGH", "MEDIUM"] as const) {
    const layers = await getDataLayers(centre.lat, centre.lng, radius, want).catch(() => null);
    if (!layers?.rgbUrl) continue;
    const r = await fetchRgbRaster(layers.rgbUrl);
    if (r.epsg != null && r.epsg !== epsg) continue;
    const px = r.pixelSizeM;
    const width = Math.max(1, Math.round(w.widthM / px)), height = Math.max(1, Math.round(w.heightM / px));
    const rgb = new Uint8Array(width * height * 3);
    let inside = 0;
    for (let j = 0; j < height; j++) {
      const sy = Math.floor((r.originY - (w.n0 - (j + 0.5) * px)) / px);
      for (let i = 0; i < width; i++) {
        const sx = Math.floor((w.e0 + (i + 0.5) * px - r.originX) / px);
        if (sx < 0 || sy < 0 || sx >= r.width || sy >= r.height) continue;
        const s = (sy * r.width + sx) * 3, d = (j * width + i) * 3;
        rgb[d] = r.data[s];
        rgb[d + 1] = r.data[s + 1];
        rgb[d + 2] = r.data[s + 2];
        inside++;
      }
    }
    if (inside > width * height * 0.8) return { rgb, width, height, mPerPx: px, from: "google" };
  }
  return null;
}
