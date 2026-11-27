/* THE JOBFLEX MARK (owner, 2026-11-26): the white "JF" on a black square —
   two forms, the upper one an L with a round foot, the lower one running into
   the arc. Drawn by hand over the owner's file (straight edges on the axes,
   circular corners, one cubic pair per curve) and checked by overlay: no edge
   more than 1.7 px off the original at 1024 px.

   This file is the ONE source of the mark's geometry. The UI component
   (components/brand/BrandMark.tsx), the files in public/brand/ and the site
   icons (scripts/brand-icons.mts) are all made from these paths. Never redraw
   the mark anywhere else, and never put a raster of it in the app.

   Coordinates are in the 1024 × 1024 frame of the square tile. The glyph is
   centred in it at the original's size (71% of the tile's width). */

/** The tile's side, in path units. */
export const MARK_FRAME = 1024;

/** The glyph's own box inside the frame. */
export const MARK_BOX = { x: 148.7, y: 192.2, w: 726.6, h: 639.5 } as const;

/** width : height of the glyph alone (≈ 1.136). */
export const MARK_RATIO = MARK_BOX.w / MARK_BOX.h;

/** The glyph-only viewBox, with no margin. Use it for the mark beside the wordmark. */
export const MARK_VIEWBOX = `${MARK_BOX.x} ${MARK_BOX.y} ${MARK_BOX.w} ${MARK_BOX.h}`;

/** Both forms in one path (fill, nonzero). */
export const MARK_PATH =
  "M378.7 192.2H854.1A21.2 21.2 0 0 1 875.3 213.5V295.6A21.2 21.2 0 0 1 854.1 316.9H497.2A23.7 23.7 0 0 0 473.5 340.5V582.9C473.5 617.7 443.9 649.5 406.4 649.5C370.8 649.5 342 623.3 342 585.4V229A36.7 36.7 0 0 1 378.7 192.2Z" +
  "M548 395H815.6A21.2 21.2 0 0 1 836.8 416.2V489.9A21.2 21.2 0 0 1 815.6 511.2H668.5A17.1 17.1 0 0 0 651.3 528.3V587.5C651.3 750.3 509.6 831.8 397.7 831.8C246.5 831.8 148.7 710.2 148.7 576.8V574.6A13.9 13.9 0 0 1 162.6 560.8H273.2A13.9 13.9 0 0 1 287.1 574.6V579.2C287.1 645.7 340.7 699.2 405 699.2C469.6 699.2 522.7 647 522.7 584.4V420.3A25.3 25.3 0 0 1 548 395Z";

/** The same mark with the gap between the two forms opened about 1.2×, for
    the 32 px icon only: there the true gap (49 units, 1.5 px) starts to blur.
    Each form gives up half the extra width on the side that faces the gap.
    Nothing else changes. */
export const MARK_PATH_SMALL =
  "M384.4 192.2H854.1A21.2 21.2 0 0 1 875.3 213.5V295.6A21.2 21.2 0 0 1 854.1 316.9H491.5A23.7 23.7 0 0 0 467.8 340.5V582.9C467.8 614.7 440.6 643.7 406.4 643.7C373.9 643.7 347.7 620 347.7 585.4V229A36.7 36.7 0 0 1 384.4 192.2Z" +
  "M553.7 395H815.6A21.2 21.2 0 0 1 836.8 416.2V489.9A21.2 21.2 0 0 1 815.6 511.2H668.5A17.1 17.1 0 0 0 651.3 528.3V587.5C651.3 750.3 509.6 831.8 397.7 831.8C246.5 831.8 148.7 710.2 148.7 576.8V574.6A13.9 13.9 0 0 1 162.6 560.8H267.5A13.9 13.9 0 0 1 281.4 574.6V579.2C281.4 649 337.5 704.9 405 704.9C472.7 704.9 528.4 650 528.4 584.4V420.3A25.3 25.3 0 0 1 553.7 395Z";

/** The 16 px favicon's mark: the gap opened about 1.4×, which keeps it
    under a pixel without closing. */
export const MARK_PATH_TINY =
  "M389.3 192.2H854.1A21.2 21.2 0 0 1 875.3 213.5V295.6A21.2 21.2 0 0 1 854.1 316.9H486.6A23.7 23.7 0 0 0 462.9 340.5V582.9C462.9 612.1 437.8 638.8 406.4 638.8C376.6 638.8 352.6 617.1 352.6 585.4V229A36.7 36.7 0 0 1 389.3 192.2Z" +
  "M558.6 395H815.6A21.2 21.2 0 0 1 836.8 416.2V489.9A21.2 21.2 0 0 1 815.6 511.2H668.5A17.1 17.1 0 0 0 651.3 528.3V587.5C651.3 750.3 509.6 831.8 397.7 831.8C246.5 831.8 148.7 710.2 148.7 576.8V574.6A13.9 13.9 0 0 1 162.6 560.8H262.6A13.9 13.9 0 0 1 276.5 574.6V579.2C276.5 651.8 334.9 709.8 405 709.8C475.4 709.8 533.3 652.6 533.3 584.4V420.3A25.3 25.3 0 0 1 558.6 395Z";

/** The mark's own colours: ink on light, white on dark. Pages use the CSS
    tokens --mark-ink / --mark-paper (globals.css). These literals are for the
    files the CSS never reaches: icons, email and PDF. */
export const MARK_INK = "#0a0a0a";
export const MARK_PAPER = "#ffffff";

/** The version on the one icon whose name cannot change (/favicon.ico). Bump it with the mark. */
export const BRAND_ICON_V = "jf2";

export type MarkSvgOptions = {
  /** The glyph's colour. */
  fill: string;
  /** A square behind the glyph (the tile). Without one, you get the glyph alone, cropped to its box. */
  tile?: string;
  /** The tile's corner radius as a share of its side (0 = square). */
  radius?: number;
  /** The glyph's width as a share of the tile's side (the original is 0.71). */
  scale?: number;
  /** Which drawing to use: the true one, or one of the opened gaps for tiny icons. */
  path?: "true" | "small" | "tiny";
  /** Pixel width written on the root (the viewBox decides the shape). */
  size?: number;
};

/** The mark as a standalone SVG document. The public files, the icons and the email picture are written from it. */
export function markSvg({ fill, tile, radius = 0, scale, path = "true", size }: MarkSvgOptions): string {
  const d = path === "tiny" ? MARK_PATH_TINY : path === "small" ? MARK_PATH_SMALL : MARK_PATH;
  if (!tile) {
    const wh = size ? ` width="${size}" height="${r1(size / MARK_RATIO)}"` : "";
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${MARK_VIEWBOX}"${wh}><title>JobFlex</title><path fill="${fill}" d="${d}"/></svg>`;
  }
  const F = MARK_FRAME;
  const k = scale ? scale / (MARK_BOX.w / F) : 1;
  const cx = MARK_BOX.x + MARK_BOX.w / 2;
  const cy = MARK_BOX.y + MARK_BOX.h / 2;
  const t = k === 1 ? "" : ` transform="translate(${r1(F / 2 - cx * k)} ${r1(F / 2 - cy * k)}) scale(${r3(k)})"`;
  const rx = radius ? ` rx="${r1(F * radius)}"` : "";
  const wh = size ? ` width="${size}" height="${size}"` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${F} ${F}"${wh}><title>JobFlex</title><rect width="${F}" height="${F}"${rx} fill="${tile}"/><path fill="${fill}"${t} d="${d}"/></svg>`;
}

function r1(v: number) {
  return Math.round(v * 10) / 10;
}
function r3(v: number) {
  return Math.round(v * 1000) / 1000;
}
