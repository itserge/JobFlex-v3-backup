import "server-only";

// THE COVER PICTURE (2026-11-19). Owner: "lets make professional roof report without diagram, just good polished pic
// of the roof". One aerial photo of the house, made ready for the cover:
//   1. THE SOURCE — EagleView's own aerial of the property when the measurement carried one (about 5 cm a pixel; it
//      came with the measurement, nothing more is bought); else Google's aerial photograph of the place, at the best
//      detail Google has there (one dataLayers call). EagleView stops serving an order's picture after a while (410)
//      — then Google's is used, and the report says whose photo it shows.
//   2. THE CUT — the roof in the middle with a margin of yard, at the cover's shape (./pictureFrame, ./pictureCut).
//   3. THE POLISH — enlarged smoothly to print size, its tones stretched to the full range, a touch more colour,
//      sharpened, and the corners eased darker so the eye rests on the house (./pictureCut). NOTHING IS DRAWN ON IT:
//      no outline, no lines, no pin. The picture is the roof as it was photographed.
// A made picture is kept in memory for a few minutes (the contractor's and the homeowner's copy ask one after the
// other). Returns null when no source could be had — the report then prints without a photo and says so.

import type { InstantRoofData } from "@/lib/eagleview";
import { isEagleViewEnabled } from "@/lib/eagleview";
import { orthoImage } from "@/lib/roofPictureFetch";
import { fetchRgbRaster, getDataLayers, isSolarEnabled, quantiseRadiusM, type SolarDate } from "@/lib/solar";
import { roofDrawContext } from "@/lib/roofFacets/server";
import { cutBboxPicture, cutFacePicture, cutUtmPicture, googleAsk, type CutPicture, type CutSet, type LatLng } from "./pictureCut";
import { showcaseFace, type FaceOnPicture } from "./showFace";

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

/** One face of the roof marked on its photo: the picture, and where the face's lines fall on it. */
export type ReportFace = CutPicture & { on: FaceOnPicture; from: "eagleview" | "google" };

const keptFace = new Map<string, { at: number; face: ReportFace | null }>();

/**
 * ONE FACE, MARKED (./showFace): the roof's reading off the height map (lib/roofFacets — the photo it was set on comes
 * with it), the one face of it worth showing, and that face's picture. Null — and the report prints without it —
 * when the roof has no height map, no photo, or no face clean enough to show.
 */
export async function roofReportFace(measurementId: string): Promise<ReportFace | null> {
  const hit = keptFace.get(measurementId);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.face;
  let face: ReportFace | null = null;
  try {
    const ctx = await roofDrawContext(measurementId);
    if (ctx.ok && !ctx.photoOnly && ctx.photo) {
      const pick = showcaseFace(ctx.model);
      const cut = pick ? await cutFacePicture({ rgb: ctx.photo.rgb, width: ctx.photo.width, height: ctx.photo.height, mPerPx: ctx.photo.mPerPx, window: ctx.window, face: pick }) : null;
      if (cut) face = { ...cut, from: ctx.photo.from };
    }
  } catch (err) {
    console.warn("[roof-report] no marked face:", err instanceof Error ? err.message : err);
  }
  keptFace.delete(measurementId);
  keptFace.set(measurementId, { at: Date.now(), face });
  while (keptFace.size > KEEP_MAX) keptFace.delete(keptFace.keys().next().value!);
  return face;
}
