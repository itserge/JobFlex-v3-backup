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
import { FACE_CROP, WIDE_CROP, closeUpCrops, printSize, reportCrop, type PictureCrop, type PictureSource } from "./pictureFrame";
import { faceOnPicture, type FaceOnPicture, type ShownFace } from "./showFace";

export type LatLng = { lat: number; lng: number };

export interface CutPicture {
  jpeg: Buffer;
  width: number;
  height: number;
  /** the ground it shows across, feet */
  widthFt: number;
}

/**
 * Every picture the report prints of one roof, cut from ONE aerial: the cover's (the roof with a margin of yard), the
 * property view (the house small in its lot), and the roof's four quarters close up — the last only from a picture
 * sharp enough to enlarge (./pictureFrame closeUpCrops).
 */
export interface CutSet {
  hero: CutPicture;
  wide: CutPicture | null;
  closeUps: Array<CutPicture & { label: string }>;
}

const FT_PER_M = 3.28084;

/** An aerial picture in hand: an encoded file (PNG, JPEG), or bare red-green-blue pixels. */
export type PictureBytes = { bytes: Uint8Array } | { raw: Uint8Array; width: number; height: number };

/** The whole set from one picture whose pixels are placed on the ground by `src` and `toPx`. */
async function cutSet(source: PictureBytes, src: PictureSource, roofPx: Array<{ x: number; y: number }> | null, pinPx: { x: number; y: number } | null): Promise<CutSet | null> {
  const crop = reportCrop(src, roofPx, pinPx);
  if (!crop) return null;
  const hero = { ...(await polish(source, crop)), widthFt: crop.widthM * FT_PER_M };
  const wideCrop = reportCrop(src, roofPx, pinPx, WIDE_CROP);
  // The property view is worth its place only when it shows clearly more ground than the cover does.
  const wide = wideCrop && wideCrop.widthM > crop.widthM * 1.25 ? { ...(await polish(source, wideCrop, 1500)), widthFt: wideCrop.widthM * FT_PER_M } : null;
  const closeUps: CutSet["closeUps"] = [];
  for (const c of closeUpCrops(src, roofPx)) closeUps.push({ label: c.label, ...(await polish(source, c, 900)), widthFt: c.widthM * FT_PER_M });
  return { hero, wide, closeUps };
}

/** The cut, polished: enlarged smoothly, its tones stretched, a touch more colour, sharpened, the corners eased. */
export async function polish(source: PictureBytes, crop: PictureCrop, targetWidth = 1650): Promise<{ jpeg: Buffer; width: number; height: number }> {
  const sharp = (await import("sharp")).default;
  const base = "bytes" in source ? sharp(Buffer.from(source.bytes)) : sharp(Buffer.from(source.raw.buffer, source.raw.byteOffset, source.raw.byteLength), { raw: { width: source.width, height: source.height, channels: 3 } });
  const size = printSize(crop, targetWidth);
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

/** A picture placed by its lat/lng corners ([minLon, minLat, maxLon, maxLat], north up) → the report's pictures. */
export async function cutBboxPicture(input: { bytes: Uint8Array; bbox: [number, number, number, number]; outline: LatLng[] | null; pin: LatLng | null }): Promise<CutSet | null> {
  const sharp = (await import("sharp")).default;
  const meta = await sharp(Buffer.from(input.bytes)).metadata();
  const width = meta.width ?? 0, height = meta.height ?? 0;
  const [minLon, minLat, maxLon, maxLat] = input.bbox;
  if (!width || !height || !(maxLon > minLon) || !(maxLat > minLat)) return null;
  const midLat = (minLat + maxLat) / 2;
  const mPerPxX = ((maxLon - minLon) * Math.cos((midLat * Math.PI) / 180) * 111_320) / width;
  const mPerPxY = ((maxLat - minLat) * 110_574) / height;
  const toPx = (p: LatLng) => ({ x: ((p.lng - minLon) / (maxLon - minLon)) * width, y: ((maxLat - p.lat) / (maxLat - minLat)) * height });
  return cutSet({ bytes: input.bytes }, { width, height, mPerPxX, mPerPxY }, input.outline ? input.outline.map(toPx) : null, input.pin ? toPx(input.pin) : null);
}

/** A photograph on a UTM grid (Google's) → the report's pictures. */
export async function cutUtmPicture(input: { raster: RgbRaster; outline: LatLng[] | null; pin: LatLng | null }): Promise<CutSet | null> {
  const rgb = input.raster;
  const at = input.outline?.[0] ?? input.pin;
  if (!at || !(rgb.pixelSizeM > 0)) return null;
  const epsg = isUtm(rgb.epsg) ? rgb.epsg : utmEpsgAt(at.lat, at.lng);
  const toPx = (p: LatLng) => {
    const u = toUtm(p.lat, p.lng, epsg);
    return { x: (u.e - rgb.originX) / rgb.pixelSizeM, y: (rgb.originY - u.n) / rgb.pixelSizeM };
  };
  const pts = input.outline && input.outline.length >= 3 ? input.outline : null;
  return cutSet({ raw: rgb.data, width: rgb.width, height: rgb.height }, { width: rgb.width, height: rgb.height, mPerPxX: rgb.pixelSizeM, mPerPxY: rgb.pixelSizeM }, pts ? pts.map(toPx) : null, input.pin ? toPx(input.pin) : null);
}

/**
 * Where to ask Google for its photograph, and how far out: the roof's middle, and far enough for the roof, its
 * margin and the property view — two and a half times the roof's half-diagonal, 35 m at least. Null with neither an
 * outline nor a pin.
 */
export function googleAsk(outline: LatLng[] | null, pin: LatLng | null): { centre: LatLng; radiusM: number } | null {
  const pts = outline && outline.length >= 3 ? outline : null;
  if (!pts) return pin ? { centre: pin, radiusM: 35 } : null;
  const lats = pts.map((p) => p.lat), lngs = pts.map((p) => p.lng);
  const centre = { lat: (Math.min(...lats) + Math.max(...lats)) / 2, lng: (Math.min(...lngs) + Math.max(...lngs)) / 2 };
  const halfM = Math.hypot((Math.max(...lats) - Math.min(...lats)) * 110_574, (Math.max(...lngs) - Math.min(...lngs)) * Math.cos((centre.lat * Math.PI) / 180) * 111_320) / 2;
  return { centre, radiusM: Math.max(35, halfM * 2.5) };
}

/**
 * ONE FACE, MARKED — its picture: the photo the roof's reading was set on (bare pixels on the reading's own patch of
 * ground), cut round the chosen face, and where the face's lines fall on that cut. The lines themselves are drawn by
 * the PDF, over the picture; nothing is drawn into the picture here.
 */
export async function cutFacePicture(input: { rgb: Uint8Array; width: number; height: number; mPerPx: number; window: { e0: number; n0: number }; face: ShownFace }): Promise<(CutPicture & { on: FaceOnPicture }) | null> {
  const { face, window, mPerPx } = input;
  if (!(mPerPx > 0)) return null;
  const px = face.ring.map((p) => ({ x: (p.e - window.e0) / mPerPx, y: (window.n0 - p.n) / mPerPx }));
  const crop = reportCrop({ width: input.width, height: input.height, mPerPxX: mPerPx, mPerPxY: mPerPx }, px, null, FACE_CROP);
  if (!crop) return null;
  const on = faceOnPicture(face, window, mPerPx, crop);
  // every corner of the face has to be inside the cut, or the picture would show half a face
  if (on.ring.some((p) => p.x < 0.02 || p.x > 0.98 || p.y < 0.02 || p.y > 0.98)) return null;
  const cut = await polish({ raw: input.rgb, width: input.width, height: input.height }, { ...crop, focus: { x: 0.5, y: 0.5 } }, 1200);
  return { ...cut, widthFt: crop.widthM * FT_PER_M, on };
}
