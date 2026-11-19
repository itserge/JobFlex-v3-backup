// THE COVER PICTURE, CUT AND POLISHED (2026-11-19) — the image work behind ./picture, with no network in it: an
// aerial picture already in hand goes in, the cover's JPEG comes out. Kept apart from the fetching so it can be run
// on any picture (qa/tests/logic/roof-report.check.ts makes its own).
//
// A picture arrives one of two ways: placed by a lat/lng box (EagleView's aerial — north up, its four corners given),
// or on a UTM grid (Google's photograph — an origin and a pixel size in metres). Either way the roof's outline, given
// as lat/lng, is turned into the picture's own pixels ONLY to find where the roof is; the cut (./pictureFrame) puts
// it in the middle. Nothing is drawn on the picture.

import { isUtm, toUtm } from "@/lib/roofFacets/geo";
import { utmEpsgAt } from "@/lib/roofFacets/photoOnly";
import type { RgbRaster } from "@/lib/solar";
import { printSize, reportCrop, type PictureCrop } from "./pictureFrame";

export type LatLng = { lat: number; lng: number };

export interface CutPicture {
  jpeg: Buffer;
  width: number;
  height: number;
  /** the ground it shows across, feet */
  widthFt: number;
}

const FT_PER_M = 3.28084;

/** The cut, polished: enlarged smoothly, its tones stretched, a touch more colour, sharpened, the corners eased. */
export async function polish(source: { bytes: Uint8Array } | { raw: Uint8Array; width: number; height: number }, crop: PictureCrop): Promise<{ jpeg: Buffer; width: number; height: number }> {
  const sharp = (await import("sharp")).default;
  const base = "bytes" in source ? sharp(Buffer.from(source.bytes)) : sharp(Buffer.from(source.raw.buffer, source.raw.byteOffset, source.raw.byteLength), { raw: { width: source.width, height: source.height, channels: 3 } });
  const size = printSize(crop);
  // The corners a little darker, centred on the roof: a soft frame, never a shape.
  const fx = Math.round(crop.focus.x * 100), fy = Math.round(crop.focus.y * 100);
  const frame = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}"><defs><radialGradient id="g" cx="${fx}%" cy="${fy}%" r="78%"><stop offset="52%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity="0.30"/></radialGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`,
  );
  const cut = await base
    .removeAlpha()
    .extract({ left: crop.left, top: crop.top, width: crop.width, height: crop.height })
    .resize(size.width, size.height, { kernel: "lanczos3", fit: "fill" })
    .normalise({ lower: 0.5, upper: 99.6 })
    .modulate({ saturation: 1.1 })
    .sharpen({ sigma: size.enlarge > 2 ? 1.5 : 1 })
    .toColourspace("srgb")
    .png()
    .toBuffer();
  const jpeg = await sharp(cut).composite([{ input: frame }]).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
  return { jpeg, width: size.width, height: size.height };
}

/** A picture placed by its lat/lng corners ([minLon, minLat, maxLon, maxLat], north up) → the cover's cut. */
export async function cutBboxPicture(input: { bytes: Uint8Array; bbox: [number, number, number, number]; outline: LatLng[] | null; pin: LatLng | null }): Promise<CutPicture | null> {
  const sharp = (await import("sharp")).default;
  const meta = await sharp(Buffer.from(input.bytes)).metadata();
  const width = meta.width ?? 0, height = meta.height ?? 0;
  const [minLon, minLat, maxLon, maxLat] = input.bbox;
  if (!width || !height || !(maxLon > minLon) || !(maxLat > minLat)) return null;
  const midLat = (minLat + maxLat) / 2;
  const mPerPxX = ((maxLon - minLon) * Math.cos((midLat * Math.PI) / 180) * 111_320) / width;
  const mPerPxY = ((maxLat - minLat) * 110_574) / height;
  const toPx = (p: LatLng) => ({ x: ((p.lng - minLon) / (maxLon - minLon)) * width, y: ((maxLat - p.lat) / (maxLat - minLat)) * height });
  const crop = reportCrop({ width, height, mPerPxX, mPerPxY }, input.outline ? input.outline.map(toPx) : null, input.pin ? toPx(input.pin) : null);
  if (!crop) return null;
  return { ...(await polish({ bytes: input.bytes }, crop)), widthFt: crop.widthM * FT_PER_M };
}

/** A photograph on a UTM grid (Google's) → the cover's cut. */
export async function cutUtmPicture(input: { raster: RgbRaster; outline: LatLng[] | null; pin: LatLng | null }): Promise<CutPicture | null> {
  const rgb = input.raster;
  const at = input.outline?.[0] ?? input.pin;
  if (!at || !(rgb.pixelSizeM > 0)) return null;
  const epsg = isUtm(rgb.epsg) ? rgb.epsg : utmEpsgAt(at.lat, at.lng);
  const toPx = (p: LatLng) => {
    const u = toUtm(p.lat, p.lng, epsg);
    return { x: (u.e - rgb.originX) / rgb.pixelSizeM, y: (rgb.originY - u.n) / rgb.pixelSizeM };
  };
  const pts = input.outline && input.outline.length >= 3 ? input.outline : null;
  const crop = reportCrop({ width: rgb.width, height: rgb.height, mPerPxX: rgb.pixelSizeM, mPerPxY: rgb.pixelSizeM }, pts ? pts.map(toPx) : null, input.pin ? toPx(input.pin) : null);
  if (!crop) return null;
  return { ...(await polish({ raw: rgb.data, width: rgb.width, height: rgb.height }, crop)), widthFt: crop.widthM * FT_PER_M };
}

/**
 * Where to ask Google for its photograph, and how far out: the roof's middle, and far enough for the roof, its
 * margin and the cover's shape — the roof's half-diagonal and nearly as much again, 25 m at least. Null with neither
 * an outline nor a pin.
 */
export function googleAsk(outline: LatLng[] | null, pin: LatLng | null): { centre: LatLng; radiusM: number } | null {
  const pts = outline && outline.length >= 3 ? outline : null;
  if (!pts) return pin ? { centre: pin, radiusM: 30 } : null;
  const lats = pts.map((p) => p.lat), lngs = pts.map((p) => p.lng);
  const centre = { lat: (Math.min(...lats) + Math.max(...lats)) / 2, lng: (Math.min(...lngs) + Math.max(...lngs)) / 2 };
  const halfM = Math.hypot((Math.max(...lats) - Math.min(...lats)) * 110_574, (Math.max(...lngs) - Math.min(...lngs)) * Math.cos((centre.lat * Math.PI) / 180) * 111_320) / 2;
  return { centre, radiusM: Math.max(25, halfM * 1.9) };
}
