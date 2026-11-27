// THE BRAND FILES (owner, 2026-11-26): every file of the JobFlex mark, written
// from the one vector in src/lib/brand/mark.ts. Re-run after any change there:
//
//   node scripts/brand-icons.mts   (Node 24 runs the TypeScript as is)
//
// Writes:
//   public/brand/jf-mark-white.svg / .png   the glyph alone, white (dark surfaces)
//   public/brand/jf-mark-ink.svg / .png     the glyph alone, --ink (light surfaces; also the Safari mask-icon)
//   public/brand/jf-mark-tile.svg / .png    white on the black square, as in the owner's file (avatars, cards)
//   public/brand/jf-mark-app.svg / .png     the same with rounded corners (app icons)
//   public/brand/jf-mark-email.png          the tile, 152 px, for the email header (shown at 38 / 46 px)
//   public/favicon.ico                      16, 32, 48 (the 16 and 32 with the gap opened a little)
//   public/brand/jf-icon-32.png, -192, -512 the browser tab and Google's icon (layout.tsx metadata)
//   public/brand/jf-apple-touch-180.png     the home screen on iOS (full square: iOS rounds it)
//   public/brand/jf-app-192.png, -512       the manifest's "any" icons (rounded)
//   public/brand/jf-maskable-512.png        the manifest's maskable icon (the glyph inside the 80% circle)
//
// The names are new on purpose: browsers and mail clients keep an old icon by
// its address. When the mark changes again, give the files new names (or a new
// ?v= in layout.tsx and manifest.ts), never reuse these.
import sharp from "sharp";
import { mkdirSync, writeFileSync } from "node:fs";
import { MARK_INK, MARK_PAPER, MARK_RATIO, markSvg } from "../src/lib/brand/mark.ts";

const TILE = MARK_INK; // the black square (the ink token)
const APP_RADIUS = 0.225; // the app icon's corner, a share of its side
const OUT = "public/brand";
mkdirSync(OUT, { recursive: true });

async function png(svg: string, w: number, h = w): Promise<Buffer> {
  // Rendered large and brought down with lanczos, so small sizes stay crisp.
  const big = Math.max(w, h) * 4;
  return sharp(Buffer.from(svg), { density: 72 * (big / 1024) })
    .resize(w, h, { fit: "fill", kernel: "lanczos3" })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

// The four drawings, as SVG and as a 1024 px PNG.
const glyphH = Math.round(1024 / MARK_RATIO);
const files: Array<[string, string, number, number]> = [
  ["jf-mark-white", markSvg({ fill: MARK_PAPER }), 1024, glyphH],
  ["jf-mark-ink", markSvg({ fill: MARK_INK }), 1024, glyphH],
  ["jf-mark-tile", markSvg({ fill: MARK_PAPER, tile: TILE }), 1024, 1024],
  ["jf-mark-app", markSvg({ fill: MARK_PAPER, tile: TILE, radius: APP_RADIUS }), 1024, 1024],
];
for (const [name, svg, w, h] of files) {
  writeFileSync(`${OUT}/${name}.svg`, svg + "\n");
  writeFileSync(`${OUT}/${name}.png`, await png(svg, w, h));
}

// The email header's picture: the tile at 152 px (4× the 38 px it is shown at, 3.3× the 46 px of a wide screen).
writeFileSync(`${OUT}/jf-mark-email.png`, await png(markSvg({ fill: MARK_PAPER, tile: TILE }), 152));

/** A square icon. The smallest sizes draw the glyph larger and open its gap a little. */
function icon(size: number, opts: { radius?: number; scale?: number } = {}) {
  const path = size <= 16 ? "tiny" : size <= 32 ? "small" : "true";
  const scale = opts.scale ?? (size <= 16 ? 0.86 : size <= 32 ? 0.8 : size <= 48 ? 0.76 : undefined);
  return png(markSvg({ fill: MARK_PAPER, tile: TILE, radius: opts.radius, scale, path }), size);
}

/** One ICO entry as a 32-bit BMP (BITMAPINFOHEADER, BGRA bottom-up, an empty AND mask). */
async function bmpEntry(size: number) {
  const { data } = await sharp(await icon(size)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const rowMask = Math.ceil(size / 32) * 4;
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8); // XOR + AND
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  header.writeUInt32LE(size * size * 4 + rowMask * size, 20);
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const s = (y * size + x) * 4;
      const d = ((size - 1 - y) * size + x) * 4;
      pixels[d] = data[s + 2];
      pixels[d + 1] = data[s + 1];
      pixels[d + 2] = data[s];
      pixels[d + 3] = data[s + 3];
    }
  }
  return Buffer.concat([header, pixels, Buffer.alloc(rowMask * size)]);
}

async function ico(sizes: number[]) {
  const images = await Promise.all(sizes.map(bmpEntry));
  const dir = Buffer.alloc(6 + 16 * sizes.length);
  dir.writeUInt16LE(0, 0);
  dir.writeUInt16LE(1, 2);
  dir.writeUInt16LE(sizes.length, 4);
  let offset = dir.length;
  sizes.forEach((size, i) => {
    const e = 6 + 16 * i;
    dir.writeUInt8(size >= 256 ? 0 : size, e);
    dir.writeUInt8(size >= 256 ? 0 : size, e + 1);
    dir.writeUInt16LE(1, e + 4);
    dir.writeUInt16LE(32, e + 6);
    dir.writeUInt32LE(images[i].length, e + 8);
    dir.writeUInt32LE(offset, e + 12);
    offset += images[i].length;
  });
  return Buffer.concat([dir, ...images]);
}

writeFileSync("public/favicon.ico", await ico([16, 32, 48]));
writeFileSync(`${OUT}/jf-icon-32.png`, await icon(32));
writeFileSync(`${OUT}/jf-icon-192.png`, await icon(192));
writeFileSync(`${OUT}/jf-icon-512.png`, await icon(512));
writeFileSync(`${OUT}/jf-apple-touch-180.png`, await icon(180));
writeFileSync(`${OUT}/jf-app-192.png`, await icon(192, { radius: APP_RADIUS }));
writeFileSync(`${OUT}/jf-app-512.png`, await icon(512, { radius: APP_RADIUS }));
// Maskable: the launcher crops to a circle of 80% of the side; the glyph's box fits inside it at 0.58.
writeFileSync(`${OUT}/jf-maskable-512.png`, await icon(512, { scale: 0.58 }));
console.log("brand files written");
