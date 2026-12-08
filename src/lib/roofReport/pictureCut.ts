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
import { PARTS_CROP, WIDE_CROP, closeUpCrops, printSize, reportCrop, type PictureCrop, type PictureSource } from "./pictureFrame";
import { insidePoint, type RoofPin } from "./roofPins";

export type LatLng = { lat: number; lng: number };

export interface CutPicture {
  jpeg: Buffer;
  width: number;
  height: number;
  /** the ground it shows across, feet */
  widthFt: number;
  /**
   * where the measured house stands in the picture, 0..1 across and down — the pin the PDF sets on it (owner,
   * 2026-11-20: "put a kind of a pin on the middle, which roof is it"); null when it is not known or off the picture
   */
  pin?: { x: number; y: number } | null;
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
  // The house's pin: a spot well inside its roof (an L's middle can fall in the yard), else the measurement's point.
  const house = (roofPx && roofPx.length >= 3 ? insidePoint(roofPx) : null) ?? pinPx;
  const pinOn = (c: PictureCrop) => (house ? onCut(house, c) : null);
  const hero = { ...(await polish(source, crop)), widthFt: crop.widthM * FT_PER_M, pin: pinOn(crop) };
  const wideCrop = reportCrop(src, roofPx, pinPx, WIDE_CROP);
  // The property view is worth its place only when it shows clearly more ground than the cover does — and the whole
  // house with yard round it (2026-11-20: a big house on a narrow photo came out cut off at the bottom).
  const wide = wideCrop && wideCrop.widthM > crop.widthM * 1.25 && holdsRoof(wideCrop, roofPx, src, 2) ? { ...(await polish(source, wideCrop, 1500)), widthFt: wideCrop.widthM * FT_PER_M, pin: pinOn(wideCrop) } : null;
  const closeUps: CutSet["closeUps"] = [];
  for (const c of closeUpCrops(src, roofPx)) closeUps.push({ label: c.label, ...(await polish(source, c, 900)), widthFt: c.widthM * FT_PER_M });
  return { hero, wide, closeUps };
}

/** True when the cut holds the whole roof with `marginM` of ground round it (no outline: nothing to check). */
export function holdsRoof(c: Pick<PictureCrop, "left" | "top" | "width" | "height">, roofPx: ReadonlyArray<{ x: number; y: number }> | null, src: Pick<PictureSource, "mPerPxX" | "mPerPxY">, marginM: number): boolean {
  if (!roofPx || roofPx.length < 3) return true;
  const mx = marginM / src.mPerPxX, my = marginM / src.mPerPxY;
  return roofPx.every((p) => p.x >= c.left + mx && p.x <= c.left + c.width - mx && p.y >= c.top + my && p.y <= c.top + c.height - my);
}

/** A spot of the source picture in a cut's own frame (0..1 across and down); null when it falls outside the cut. */
function onCut(p: { x: number; y: number }, c: Pick<PictureCrop, "left" | "top" | "width" | "height">, edge = 0.03): { x: number; y: number } | null {
  const x = (p.x - c.left) / c.width, y = (p.y - c.top) / c.height;
  return x >= edge && x <= 1 - edge && y >= edge && y <= 1 - edge ? { x, y } : null;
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
 * THE ROOF'S PARTS, PINNED — the picture: the photo the roof's height map was lined up with (bare pixels on the
 * reading's own patch of ground, `mPerPx` a pixel, x east and y south from its top-left corner), cut tight round the
 * roof, and where each pin falls on that cut. The pins are drawn by the PDF, over the picture; nothing is drawn into
 * the picture here. Pins that fall outside the cut are left out.
 */
export async function cutPartsPicture(input: { rgb: Uint8Array; width: number; height: number; mPerPx: number; outline: ReadonlyArray<{ x: number; y: number }>; pins: ReadonlyArray<RoofPin> }): Promise<(CutPicture & { pins: Array<RoofPin & { at: { x: number; y: number } }>; holds: boolean }) | null> {
  const { mPerPx } = input;
  if (!(mPerPx > 0) || input.outline.length < 3) return null;
  const px = (p: { x: number; y: number }) => ({ x: p.x / mPerPx, y: p.y / mPerPx });
  const crop = reportCrop({ width: input.width, height: input.height, mPerPxX: mPerPx, mPerPxY: mPerPx }, input.outline.map(px), null, PARTS_CROP);
  if (!crop) return null;
  const pins = input.pins.flatMap((p) => {
    const at = onCut(px(p), crop, 0.04);
    return at ? [{ ...p, at }] : [];
  });
  const house = insidePoint(input.outline.map(px));
  const cut = await polish({ raw: input.rgb, width: input.width, height: input.height }, { ...crop, focus: house ? { x: (house.x - crop.left) / crop.width, y: (house.y - crop.top) / crop.height } : { x: 0.5, y: 0.5 } }, 1400);
  return { ...cut, widthFt: crop.widthM * FT_PER_M, pins, holds: holdsRoof(crop, input.outline.map(px), { mPerPxX: mPerPx, mPerPxY: mPerPx }, 0.5) };
}
