// THE COVER PICTURE'S CUT (2026-11-19) — pure. Owner: "just good polished pic of the roof".
//
// An aerial picture comes as it was flown: the lot, the street, the neighbours. The report's cover wants the HOUSE —
// the roof in the middle, a margin of yard round it, at the shape of the cover's picture box. This works the cut out
// in the source picture's own pixels; ./picture makes it. Nothing is drawn on the picture: the roof's outline is read
// here only to know where the roof is (owner, 2026-10-12: "never send any outlines for the roof").

export interface PictureSource {
  width: number;
  height: number;
  /** metres of ground one pixel covers, across and down (an image placed by a lat/lng box is not square in metres) */
  mPerPxX: number;
  mPerPxY: number;
}

export interface PictureCrop {
  left: number;
  top: number;
  width: number;
  height: number;
  /** the ground the cut shows, metres */
  widthM: number;
  heightM: number;
  /** where the roof's middle sits in the cut, 0..1 across and down */
  focus: { x: number; y: number };
}

export interface CropOptions {
  /** the cover box's shape: width over height */
  aspect: number;
  /** yard kept round the roof: this share of the roof's longer side… */
  marginShare: number;
  /** …and never less than this, metres */
  minMarginM: number;
  /** the roof's assumed size when there is no outline, metres */
  defaultSideM: number;
}

// Tight on the house (owner, 2026-11-20: "the house is too zoomed out"): a tenth of the roof's size round it, 2 m at least.
export const REPORT_CROP: CropOptions = { aspect: 1.6, marginShare: 0.1, minMarginM: 2, defaultSideM: 20 };

/**
 * The cut for the cover: the roof (its outline's points, in source pixels) centred with its margin, widened to the
 * cover's shape, kept inside the picture. With no outline, a house-sized patch round `centre`. Null when there is
 * nothing to centre on, or the picture is too small to cut.
 */
export function reportCrop(src: PictureSource, roof: ReadonlyArray<{ x: number; y: number }> | null, centre: { x: number; y: number } | null, o: CropOptions = REPORT_CROP): PictureCrop | null {
  if (!(src.width >= 32 && src.height >= 32 && src.mPerPxX > 0 && src.mPerPxY > 0)) return null;
  let cx: number, cy: number, roofWm: number, roofHm: number;
  const pts = (roof ?? []).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (pts.length >= 3) {
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    cx = (minX + maxX) / 2;
    cy = (minY + maxY) / 2;
    roofWm = (maxX - minX) * src.mPerPxX;
    roofHm = (maxY - minY) * src.mPerPxY;
  } else if (centre && Number.isFinite(centre.x) && Number.isFinite(centre.y)) {
    cx = centre.x;
    cy = centre.y;
    roofWm = roofHm = o.defaultSideM;
  } else return null;
  // A roof that is not on the picture at all is not this picture's roof.
  if (cx < 0 || cy < 0 || cx > src.width || cy > src.height) return null;

  const margin = Math.max(o.minMarginM, o.marginShare * Math.max(roofWm, roofHm));
  let wM = Math.max(roofWm + 2 * margin, (roofHm + 2 * margin) * o.aspect);
  let hM = wM / o.aspect;
  // No wider than the picture itself — the shape is kept, the margin gives way.
  const k = Math.min(1, (src.width * src.mPerPxX) / wM, (src.height * src.mPerPxY) / hM);
  wM *= k;
  hM *= k;
  const width = Math.max(1, Math.min(src.width, Math.round(wM / src.mPerPxX)));
  const height = Math.max(1, Math.min(src.height, Math.round(hM / src.mPerPxY)));
  if (width < 24 || height < 24) return null;
  const left = Math.max(0, Math.min(src.width - width, Math.round(cx - width / 2)));
  const top = Math.max(0, Math.min(src.height - height, Math.round(cy - height / 2)));
  return {
    left,
    top,
    width,
    height,
    widthM: width * src.mPerPxX,
    heightM: height * src.mPerPxY,
    focus: { x: Math.max(0, Math.min(1, (cx - left) / width)), y: Math.max(0, Math.min(1, (cy - top) / height)) },
  };
}

/** The property view: the house small in its lot — the drive, the street, where a dumpster and a delivery go. */
export const WIDE_CROP: CropOptions = { aspect: 3, marginShare: 0.9, minMarginM: 9, defaultSideM: 22 };

/** The roof's parts, pinned (./roofPins): the roof filling the picture, a metre and a half of yard round it. */
export const PARTS_CROP: CropOptions = { aspect: 2, marginShare: 0.06, minMarginM: 1.5, defaultSideM: 14 };

/** A close-up is worth printing only from a picture this sharp (metres a pixel) — EagleView's, not Google's 10 cm. */
export const CLOSE_UP_MAX_M_PER_PX = 0.075;

export interface CloseUpCrop extends PictureCrop {
  /** which part of the roof: "North-west" … */
  label: string;
}

/**
 * THE ROOF, CLOSE UP (2026-11-19, owner: "something else that would replace that we don't have diagram"): the roof
 * cut into its four quarters, each enlarged to the cover's shape — every face, vent and skylight seen near, in the
 * photograph itself. The quarters overlap a little so nothing falls on a seam. Empty when the picture is not sharp
 * enough (CLOSE_UP_MAX_M_PER_PX), there is no outline, or the roof is too small for four cuts to show more than one.
 */
export function closeUpCrops(src: PictureSource, roof: ReadonlyArray<{ x: number; y: number }> | null, o: CropOptions = REPORT_CROP): CloseUpCrop[] {
  const pts = (roof ?? []).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (pts.length < 3 || Math.max(src.mPerPxX, src.mPerPxY) > CLOSE_UP_MAX_M_PER_PX) return [];
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const pad = 1.5; // metres of yard kept outside the roof's edge
  const x0 = Math.min(...xs) - pad / src.mPerPxX, x1 = Math.max(...xs) + pad / src.mPerPxX;
  const y0 = Math.min(...ys) - pad / src.mPerPxY, y1 = Math.max(...ys) + pad / src.mPerPxY;
  const wM = (x1 - x0) * src.mPerPxX, hM = (y1 - y0) * src.mPerPxY;
  if (wM < 9 || hM < 6) return [];
  // Each quarter: a little over half the roof each way, widened to the cover's shape.
  const share = 0.56;
  let qW = wM * share, qH = hM * share;
  if (qW / qH < o.aspect) qW = qH * o.aspect;
  else qH = qW / o.aspect;
  const wPx = Math.round(qW / src.mPerPxX), hPx = Math.round(qH / src.mPerPxY);
  if (wPx < 120 || hPx < 80 || wPx > src.width || hPx > src.height) return [];
  const out: CloseUpCrop[] = [];
  for (const [label, fx, fy] of [["North-west", 0, 0], ["North-east", 1, 0], ["South-west", 0, 1], ["South-east", 1, 1]] as Array<[string, number, number]>) {
    // the quarter's own middle, then the cut round it, kept inside the picture
    const cx = x0 + (x1 - x0) * (0.25 + 0.5 * fx), cy = y0 + (y1 - y0) * (0.25 + 0.5 * fy);
    const left = Math.max(0, Math.min(src.width - wPx, Math.round(cx - wPx / 2)));
    const top = Math.max(0, Math.min(src.height - hPx, Math.round(cy - hPx / 2)));
    out.push({ label, left, top, width: wPx, height: hPx, widthM: wPx * src.mPerPxX, heightM: hPx * src.mPerPxY, focus: { x: 0.5, y: 0.5 } });
  }
  return out;
}

/**
 * The size the cut is printed at: wide enough for a sharp Letter page (about 1,650 px), never blown up more than
 * four times (a 10 cm photo enlarged further is only blur).
 */
export function printSize(crop: Pick<PictureCrop, "width" | "widthM" | "heightM">, targetWidth = 1650, maxEnlarge = 4): { width: number; height: number; enlarge: number } {
  const enlarge = Math.min(maxEnlarge, targetWidth / crop.width);
  const width = Math.max(24, Math.round(crop.width * enlarge));
  return { width, height: Math.max(16, Math.round((width * crop.heightM) / crop.widthM)), enlarge };
}

/** A scale bar for a picture `widthFt` across: a round number of feet near a fifth of the width. */
export function scaleBarFt(widthFt: number): number {
  const want = widthFt / 5;
  const steps = [5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200];
  return steps.reduce((best, s) => (Math.abs(s - want) < Math.abs(best - want) ? s : best), steps[0]);
}
