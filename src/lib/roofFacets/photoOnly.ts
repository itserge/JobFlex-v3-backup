// ROOF · ON A PHOTO ALONE (2026-11-18). The owner, on the first roof he tried after the diagram went over to Claude:
// the card said "Google has no height map of this roof (none was saved with the measurement, and none could be fetched
// now), so its facets cannot be read" — and stopped. That sentence is the height-map engine's (./engine): it reads the
// facets off Google's height map, and Google keeps one only where it flew low (its HIGH quality), which is not
// everywhere. But the diagram is no longer read off the height map: Claude draws it from the aerial photo alone
// (lib/roofTrace/claudeDraw). So a roof with no height map can still have its diagram — it needs a photo, and a
// patch of ground to say where the photo's pixels are.
//
// This file is that patch of ground, worked out with no height map: the measured outline (EagleView's) and a margin
// round it, or a square about the measurement's pin; in the UTM zone the place lies in, which is the frame every roof
// drawing is kept in. And the facet model such a roof has: none — only the outline's corners, so the pictures can be
// cut to them, and the pitch the measurement gave. Pure; the fetching is ./server.

import { fromUtm, toUtm } from "./geo";
import { FACET_EDGE_TYPES, type FacetEdgeType, type FacetModel } from "./model";

export interface LatLng {
  lat: number;
  lng: number;
}

/** A patch of ground: the UTM corner of its top-left and its size (the same shape as ./server PictureWindow). */
export interface GroundWindow {
  e0: number;
  n0: number;
  widthM: number;
  heightM: number;
}

/** The UTM zone a place lies in, as its EPSG code (326xx north of the equator, 327xx south). */
export function utmEpsgAt(lat: number, lng: number): number {
  const zone = Math.min(60, Math.max(1, Math.floor(((((lng + 180) % 360) + 360) % 360) / 6) + 1));
  return (lat >= 0 ? 32600 : 32700) + zone;
}

export interface PhotoOnlyFrame {
  epsg: number;
  window: GroundWindow;
  /** where the patch is centred, to ask for a photo of it */
  centre: LatLng;
  /** the measured outline's corners in that frame (none when the measurement has no outline) */
  corners: Array<{ e: number; n: number; lat: number; lng: number }>;
}

export interface PhotoOnlyOptions {
  /** ground kept round the outline (a porch or a skirt the outline missed is inside it) */
  marginM: number;
  /** without an outline: this far each way from the pin */
  halfM: number;
  /** never wider than this (Google's photograph of a place is 80 m across) */
  maxM: number;
}
export const PHOTO_ONLY_DEFAULTS: PhotoOnlyOptions = { marginM: 7, halfM: 26, maxM: 76 };

/**
 * The patch of ground a roof with no height map is shown on: its measured outline and a margin, or a square about its
 * pin. Null when the measurement has neither (nothing says where the roof is). `epsg` keeps a photo's own zone when
 * it differs from the one worked out here (a place right on a zone's edge).
 */
export function photoOnlyFrame(input: { pin: LatLng | null; outline: LatLng[] | null; epsg?: number }, o: PhotoOnlyOptions = PHOTO_ONLY_DEFAULTS): PhotoOnlyFrame | null {
  const ring = (input.outline ?? []).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  const has = ring.length >= 3;
  const pin = input.pin && Number.isFinite(input.pin.lat) && Number.isFinite(input.pin.lng) ? input.pin : null;
  if (!has && !pin) return null;
  const mid = has
    ? { lat: (Math.min(...ring.map((p) => p.lat)) + Math.max(...ring.map((p) => p.lat))) / 2, lng: (Math.min(...ring.map((p) => p.lng)) + Math.max(...ring.map((p) => p.lng))) / 2 }
    : pin!;
  const epsg = input.epsg ?? utmEpsgAt(mid.lat, mid.lng);
  const corners = has ? ring.map((p) => ({ ...toUtm(p.lat, p.lng, epsg), lat: p.lat, lng: p.lng })) : [];
  let e0: number, e1: number, n0: number, n1: number;
  if (has) {
    e0 = Math.min(...corners.map((c) => c.e)) - o.marginM; e1 = Math.max(...corners.map((c) => c.e)) + o.marginM;
    n0 = Math.min(...corners.map((c) => c.n)) - o.marginM; n1 = Math.max(...corners.map((c) => c.n)) + o.marginM;
  } else {
    const c = toUtm(pin!.lat, pin!.lng, epsg);
    e0 = c.e - o.halfM; e1 = c.e + o.halfM; n0 = c.n - o.halfM; n1 = c.n + o.halfM;
  }
  // never wider than a photo of the place can be: cut about the middle
  if (e1 - e0 > o.maxM) { const m = (e0 + e1) / 2; e0 = m - o.maxM / 2; e1 = m + o.maxM / 2; }
  if (n1 - n0 > o.maxM) { const m = (n0 + n1) / 2; n0 = m - o.maxM / 2; n1 = m + o.maxM / 2; }
  const centre = fromUtm((e0 + e1) / 2, (n0 + n1) / 2, epsg);
  return { epsg, window: { e0, n0: n1, widthM: e1 - e0, heightM: n1 - n0 }, centre, corners };
}

/**
 * How much of a patch of ground a picture given by its corners (EagleView's: [minLon, minLat, maxLon, maxLat], north
 * up) covers, 0…1 — read at a grid of places across the patch.
 */
export function bboxCoverage(bbox: [number, number, number, number], w: GroundWindow, epsg: number): number {
  const [lon0, lat0, lon1, lat1] = bbox;
  let inside = 0, all = 0;
  for (let j = 0; j <= 6; j++) for (let i = 0; i <= 6; i++) {
    const p = fromUtm(w.e0 + (w.widthM * i) / 6, w.n0 - (w.heightM * j) / 6, epsg);
    all++;
    if (p.lng >= lon0 && p.lng <= lon1 && p.lat >= lat0 && p.lat <= lat1) inside++;
  }
  return inside / all;
}

/** How many metres of ground one pixel of such a picture shows (across its width, at its own latitude). */
export function bboxMetresPerPixel(bbox: [number, number, number, number], widthPx: number): number {
  const [lon0, lat0, lon1, lat1] = bbox;
  const midLat = ((lat0 + lat1) / 2) * (Math.PI / 180);
  return (((lon1 - lon0) * Math.PI) / 180) * 6378137 * Math.cos(midLat) / Math.max(1, widthPx);
}

/**
 * The facet model of a roof with no height map: no facets and no lines — the height-map engine had nothing to read —
 * only the outline's corners (the diagram's pictures are cut to them) and what the measurement itself says.
 */
export function emptyFacetModel(input: {
  epsg: number;
  corners: Array<{ e: number; n: number; lat: number; lng: number }>;
  pitch: string | null;
  outlineFrom: "eagleview" | "google";
  reference: string;
  areaSqft: number | null;
  facetCount: number | null;
  notes: string[];
}): FacetModel {
  const zero = Object.fromEntries(FACET_EDGE_TYPES.map((t) => [t, 0])) as Record<FacetEdgeType, number>;
  return {
    vertices: input.corners.map((c) => ({ e: c.e, n: c.n, lat: c.lat, lng: c.lng })),
    epsg: input.epsg,
    facets: [],
    edges: [],
    totals: { areaSqft: 0, squares: 0, facets: 0, predominantPitch: input.pitch, feet: { ...zero }, count: { ...zero } },
    outlineFrom: input.outlineFrom,
    leftOut: null,
    compare: { reference: input.reference, eagleViewSqft: input.areaSqft, eagleViewFacets: input.facetCount, eagleViewPitch: input.pitch, googleSegments: 0, areaDeltaPct: null },
    confidence: { level: "low", score: 0, reasons: ["There is no height map of this roof, so no facets were read."] },
    shiftFt: { east: 0, north: 0 },
    quality: { agree: 0, rmsFt: 0 },
    notes: input.notes,
  };
}
