// Yard and Lawn Works, the reading (2026-11-20 — owner: "make better accuracy for driveways, it's not reading right,
// and not reading good on trees"). On a made-up photo of a lot — a street, a cream concrete drive from it to the
// garage with a tree's shadow across it and a dark car on it, the house's shade on the lawn beside it, a dry lawn, a
// grey patio at the back door, the roof's edge showing past the building's outline, a walk across the lawn:
//   the DRIVEWAY is found by its shape and place (it reaches the street and comes up to the house), cream concrete and
//     all, with the shadow across it and the parked car counted in — and the shade beside the house, the dry lawn and
//     the roof's edge are NOT paving; the patio and the walk are offered apart from the drive;
//   gravel is offered the driveway alone, a wash the driveway and the patio each by name; a tap outlines one piece;
//   a lot with no county line (the street can't be told from the lot) names no driveway; a lot line down the middle
//     of the road leaves the road out;
//   the building's OUTLINE, drawn a metre and a half off the roof in the photo, is slid back onto it — and one that
//     already lies on its roof, or a photo with nothing to go by, is left where it is;
//   every TREE is found where it stands on the photo, at its own height — five crowns under one smooth mound of the
//     height map are five trees — and ground drawn to clear counts the trees standing INSIDE its line, by size.
//   npx tsx qa/tests/logic/lawn-read.check.ts
import { CLS, type Raster } from "../../../src/lib/lawn/classify";
import { findPaving, PAVED } from "../../../src/lib/lawn/paving";
import { footprintShift } from "../../../src/lib/lawn/align";
import { findTreeTops } from "../../../src/lib/lawn/treetops";
import { packCanopy, readClearing } from "../../../src/lib/lawn/clearing";
import { slopeBands } from "../../../src/lib/lawn/measure";
import { encodeLabels, pavedOf, treesOf, type LawnSite } from "../../../src/lib/lawn/site";
import { fromPx, type Grid } from "../../../src/lib/lawn/geo";
import { notMowedInside, outlineAt, piecesSqft, readPieces, ringSqft, treesInside } from "../../../src/lib/lawn/shapes";

let bad = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

/* The photo: 200 × 200 px at 0.3 m (60 m square). The lot is x 30–170, y 20–150; the street runs along its foot
   (y 160–200). Colours as the USDA photo gives them: red, green, blue, near-infrared. */
const W = 200;
const N = W * W;
const GSD = 0.3;
const SQFT = (GSD * 3.280839895) ** 2;
type Px = [number, number, number, number];
const LAWN: Px = [70, 110, 60, 200]; // green, bright in near-infrared
const SHADED_LAWN: Px = [40, 48, 44, 110]; // dark, still green there
const ASPHALT: Px = [150, 150, 148, 140];
const CREAM: Px = [200, 190, 150, 205]; // cream concrete: warm, bright
const DRY: Px = [190, 178, 128, 215]; // a dry lawn: warm, bright — the same to the eye
const GREY: Px = [170, 172, 170, 165]; // grey concrete
const SHADOW: Px = [42, 44, 46, 44]; // too dark to tell
const ROOF: Px = [120, 122, 126, 118];
const CAR: Px = [38, 38, 40, 40];

function world(opts: { dryLawn?: boolean } = {}) {
  const rgb = new Uint8Array(N * 3);
  const nir = new Uint8Array(N);
  const labels = new Uint8Array(N);
  const lot = new Uint8Array(N);
  const put = (i: number, c: Px, cls: number) => {
    rgb[i * 3] = c[0];
    rgb[i * 3 + 1] = c[1];
    rgb[i * 3 + 2] = c[2];
    nir[i] = c[3];
    labels[i] = cls;
  };
  const inBox = (x: number, y: number, x0: number, y0: number, x1: number, y1: number) => x >= x0 && x < x1 && y >= y0 && y < y1;
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (inBox(x, y, 30, 20, 170, 150)) lot[i] = 1;
      put(i, LAWN, CLS.LAWN);
      if (y >= 160) put(i, ASPHALT, CLS.HARD); // the street
      // the driveway: 20 px (6 m) wide, from the street up to the garage door — cream concrete, read as a bed
      if (inBox(x, y, 100, 90, 120, 160)) put(i, CREAM, CLS.BED);
      // a tree's shadow across it, 8 px deep, running on over the lawn each side
      if (inBox(x, y, 80, 120, 140, 128)) put(i, inBox(x, y, 100, 120, 120, 128) ? SHADOW : SHADED_LAWN, inBox(x, y, 100, 120, 120, 128) ? CLS.HARD : CLS.LAWN);
      // a dark car parked on it
      if (inBox(x, y, 104, 100, 112, 114)) put(i, CAR, CLS.HARD);
      // the house's shade on the lawn beside it — the old reading called it paving
      if (inBox(x, y, 40, 60, 60, 90)) put(i, SHADOW, CLS.HARD);
      // a grey patio at the back door, 20 × 16 px
      if (inBox(x, y, 80, 34, 100, 50)) put(i, GREY, CLS.HARD);
      // a walk across the lawn, 1.2 m wide, clear of every wall
      if (inBox(x, y, 130, 100, 134, 150)) put(i, GREY, CLS.HARD);
      // a dry front lawn, 40 × 40 px (12 m square): as bright and warm as the drive, on the street, but no driveway
      if (opts.dryLawn && inBox(x, y, 36, 104, 76, 144)) put(i, DRY, CLS.BED);
      // the house (its outline as the county drew it): x 60–120, y 50–90
      if (inBox(x, y, 60, 50, 120, 90)) put(i, ROOF, CLS.BUILDING);
      // … and the roof's own edge showing 3 px past the outline along its right wall
      if (inBox(x, y, 120, 50, 123, 90)) put(i, ROOF, CLS.HARD);
    }
  const raster: Raster = { w: W, h: W, gsdM: GSD, rgb, nir, chm: null };
  return { raster, labels, lot };
}
const at = (m: Uint8Array, x: number, y: number) => m[y * W + x];
const sqftOf = (m: Uint8Array, v: number) => {
  let n = 0;
  for (let i = 0; i < m.length; i++) if (m[i] === v) n++;
  return Math.round(n * SQFT);
};

console.log("── the driveway, found by its shape and place");
const w1 = world({ dryLawn: true });
const paved = findPaving({ ...w1, vegT: 0.2, shadowT: 50, parcel: true });
const driveSq = sqftOf(paved, PAVED.DRIVE);
const wantDrive = Math.round(20 * 60 * SQFT); // the drive inside the lot line: 20 px wide, y 90–150
check("the cream concrete drive is the driveway, from the lot line to the garage", at(paved, 110, 95) === PAVED.DRIVE && at(paved, 110, 145) === PAVED.DRIVE && Math.abs(driveSq - wantDrive) <= wantDrive * 0.08, `${driveSq} sq ft of ${wantDrive}`);
check("the tree's shadow across the drive is the drive", at(paved, 110, 124) === PAVED.DRIVE);
check("… and stops at the drive's edge: the shaded lawn beside it is lawn", at(paved, 92, 124) === PAVED.NONE && at(paved, 125, 124) === PAVED.NONE, `${at(paved, 92, 124)} ${at(paved, 125, 124)}`);
check("the dark car parked on it is the drive", at(paved, 108, 106) === PAVED.DRIVE);
check("the house's shade on the lawn is not paving (the old reading offered it)", at(paved, 50, 75) === PAVED.NONE);
check("the dry lawn — as pale as the drive, on the street — is not paving", at(paved, 55, 125) === PAVED.NONE && at(paved, 45, 110) === PAVED.NONE, `${at(paved, 55, 125)}`);
check("the roof's edge showing past the building's outline is not paving", at(paved, 121, 60) === PAVED.NONE && at(paved, 121, 80) === PAVED.NONE);
check("the grey patio at the back door is paving, apart from the drive", at(paved, 90, 42) === PAVED.OTHER);
check("the walk across the lawn is paving too — too narrow to be a drive", at(paved, 132, 120) === PAVED.OTHER);
check("the street itself, outside the line, is nobody's to wash", at(paved, 110, 175) === PAVED.NONE && at(paved, 30, 180) === PAVED.NONE);
check("nothing under the house", at(paved, 90, 70) === PAVED.NONE);

console.log("── a lot with no county line, and a line down the middle of the road");
const assumed = findPaving({ ...w1, vegT: 0.2, shadowT: 50, parcel: false });
check("no county line: nothing is called a driveway (the street can't be told from the lot)", sqftOf(assumed, PAVED.DRIVE) === 0);
check("… the grey patio is still paving", at(assumed, 90, 42) === PAVED.OTHER);
const w2 = world();
for (let y = 150; y < 172; y++) for (let x = 30; x < 170; x++) w2.lot[y * W + x] = 1; // the line runs down the road, 3.6 m in
const midRoad = findPaving({ ...w2, vegT: 0.2, shadowT: 50, parcel: true });
const wantDrive2 = Math.round(20 * 70 * SQFT); // … the drive now runs to the road's edge: y 90–160
check("a lot line down the middle of the road: the road inside it is left out", at(midRoad, 50, 168) === PAVED.NONE && at(midRoad, 150, 164) === PAVED.NONE && at(midRoad, 110, 170) === PAVED.NONE, `${sqftOf(midRoad, PAVED.DRIVE)} sq ft of drive`);
check("… and the driveway is still found, up to the road", at(midRoad, 110, 110) === PAVED.DRIVE && Math.abs(sqftOf(midRoad, PAVED.DRIVE) - wantDrive2) <= wantDrive2 * 0.12, `${sqftOf(midRoad, PAVED.DRIVE)} of ${wantDrive2}`);

console.log("── what the map offers from it");
const grid: Grid = { box: [0, 0, W * GSD, W * GSD], w: W, h: W, gsdM: GSD, lat: 0 };
const ringOf = (pts: Array<[number, number]>) => pts.map(([x, y]) => fromPx(grid, { x, y }));
const labelsRead = new Uint8Array(w1.labels);
for (let i = 0; i < N; i++) if (paved[i] && labelsRead[i] !== CLS.BUILDING) labelsRead[i] = CLS.HARD;
const baseSite = {
  v: 1,
  address: "",
  lat: 0,
  lng: 0,
  state: "WA",
  place: "",
  locationFactor: 1,
  photo: null,
  grid,
  lot: { ring: ringOf([[30, 20], [170, 20], [170, 150], [30, 150]]), source: "parcel", parcelId: null, acreage: null, stories: null },
  labels: encodeLabels(labelsRead),
  readLabels: encodeLabels(labelsRead),
  slope: slopeBands(null, 0, 0, 1),
  sources: { parcel: true, footprints: true, canopyMap: false, lidar: false },
  readAt: "",
} as unknown as LawnSite;
const site = { ...baseSite, paved: encodeLabels(paved) } as LawnSite;
const wash = readPieces(site, "wash");
const gravel = readPieces(site, "gravel");
check("a wash is offered the driveway by name, then the patio and walks", wash[0]?.name === "Driveway" && wash[0].part === "drive" && wash.slice(1).every((x) => x.part === "other" && /^Patio & walks/.test(x.name)) && wash.length === 3, wash.map((x) => `${x.name} ${Math.round(ringSqft(x.ring))}`).join("; "));
check("the driveway's outline measures the driveway", Math.abs(ringSqft(wash[0].ring) - wantDrive) <= wantDrive * 0.1, `${Math.round(ringSqft(wash[0].ring))} of ${wantDrive}`);
check("… drawn in a few straight sides, not along every pixel", wash[0].ring.length <= 8, `${wash[0].ring.length} corners`);
check("gravel is offered the driveway alone", gravel.length === 1 && gravel[0].kind === "gravel" && gravel[0].name === "Driveway gravel" && Math.abs(piecesSqft(gravel) - wantDrive) <= wantDrive * 0.1);
const tapDrive = outlineAt(site, labelsRead, fromPx(grid, { x: 110, y: 110 }));
const tapPatio = outlineAt(site, labelsRead, fromPx(grid, { x: 90, y: 42 }));
check("a tap on the drive outlines the driveway, on the patio the patio", tapDrive?.kind === "wash" && tapDrive.name === "Driveway" && tapPatio?.name === "Patio & walks", `${tapDrive?.name} / ${tapPatio?.name}`);
const lawnRing = ringOf([[32, 92], [168, 92], [168, 148], [32, 148]]);
const cuts = notMowedInside(site, lawnRing);
check("grass drawn round the front yard: the drive and the walk come out of it — the shade does not", cuts.length === 2 && cuts.every((x) => x.name.startsWith("Drive & paving")), cuts.map((x) => `${x.name} ${Math.round(ringSqft(x.ring))}`).join("; "));
const none = { ...baseSite, paved: "" } as LawnSite;
check("a property where no paving was found offers none", readPieces(none, "wash").length === 0 && pavedOf(none)?.every((v) => v === 0) === true);
check("an estimate read before today still offers what its classes call hard", pavedOf(baseSite) === null && readPieces(baseSite, "wash").length >= 1 && readPieces(baseSite, "wash")[0].name === "Driveway & paving");

console.log("── the building's outline, slid onto the photo's own roof");
const photo = (() => {
  const rgb = new Uint8Array(N * 3);
  const nir = new Uint8Array(N);
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      // two roofs, each lit on one half and shaded on the other, on lawn
      const roof = (x >= 60 && x < 120 && y >= 50 && y < 90) || (x >= 140 && x < 180 && y >= 120 && y < 160);
      const c: Px = roof ? ((x + y) % 2 === 0 || y < 70 ? [170, 170, 172, 150] : [120, 120, 124, 110]) : LAWN;
      rgb[i * 3] = c[0];
      rgb[i * 3 + 1] = c[1];
      rgb[i * 3 + 2] = c[2];
      nir[i] = c[3];
    }
  return { w: W, h: W, gsdM: GSD, rgb, nir };
})();
const box = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const off = footprintShift(photo, [box(64, 47, 124, 87), box(144, 117, 184, 157)]);
check("outlines drawn 4 px east and 3 px north of their roofs are slid back onto them", off.dx === -4 && off.dy === 3, `${off.dx}, ${off.dy}`);
const on = footprintShift(photo, [box(60, 50, 120, 90), box(140, 120, 180, 160)]);
check("outlines that lie on their roofs stay where they are", on.dx === 0 && on.dy === 0, `${on.dx}, ${on.dy}`);
const far = footprintShift(photo, [box(80, 70, 140, 110), box(160, 140, 200, 180)]);
check("outlines too far off to be sure of are left alone (never a guess)", far.dx === 0 && far.dy === 0, `${far.dx}, ${far.dy}`);
const flat = { ...photo, rgb: new Uint8Array(N * 3).fill(120), nir: new Uint8Array(N).fill(120) };
check("a photo with nothing to go by moves nothing", footprintShift(flat, [box(60, 50, 120, 90)]).dx === 0 && footprintShift(photo, []).dy === 0);

console.log("── every tree, found on the photo");
// Five firs in a stand (one smooth mound on the height map), a lone maple, and a shrub — on lawn.
const trees: Array<{ x: number; y: number; r: number; top: number }> = [
  { x: 40, y: 40, r: 9, top: 138 }, // firs: needles are dark in near-infrared
  { x: 60, y: 44, r: 9, top: 136 },
  { x: 48, y: 60, r: 9, top: 134 },
  { x: 68, y: 64, r: 9, top: 137 },
  { x: 84, y: 48, r: 9, top: 135 },
  { x: 150, y: 150, r: 14, top: 215 }, // a maple: leaves are bright
];
const tw = (() => {
  const rgb = new Uint8Array(N * 3);
  const nir = new Uint8Array(N);
  const labels = new Uint8Array(N).fill(CLS.LAWN);
  const chm = new Float32Array(N);
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      rgb[i * 3] = 70;
      rgb[i * 3 + 1] = 110;
      rgb[i * 3 + 2] = 60;
      nir[i] = 200;
      let best = 0;
      for (const t of trees) {
        const d = Math.hypot(x - t.x, y - t.y);
        if (d > t.r) continue;
        // a crown: brightest at its top, darker to its rim (and dark between crowns)
        best = Math.max(best, 60 + (t.top - 60) * (1 - d / t.r));
      }
      if (best) {
        nir[i] = Math.round(best);
        labels[i] = CLS.TREE;
      }
      // the height map: one smooth mound over the stand (24 m), the maple by itself (12 m), a shrub (1.5 m)
      const stand = Math.hypot(x - 60, y - 52) < 40 ? 24 : 0;
      const maple = Math.hypot(x - 150, y - 150) < 16 ? 12 : 0;
      chm[i] = Math.max(stand, maple);
      if (Math.hypot(x - 30, y - 150) < 5) {
        chm[i] = 1.5;
        labels[i] = CLS.TREE;
        nir[i] = 180;
      }
    }
  return { raster: { w: W, h: W, gsdM: GSD, rgb, nir, chm } as Raster, labels };
})();
const tops = findTreeTops(tw);
const nearTree = (t: { x: number; y: number }) => trees.findIndex((q) => Math.hypot(q.x - t.x, q.y - t.y) <= 3);
check("six trees stand on the photo: six are found, each at its own top", tops.length === 6 && new Set(tops.map(nearTree)).size === 6 && tops.every((t) => nearTree(t) >= 0), `${tops.length}: ${tops.map((t) => `${t.x},${t.y}`).join(" ")}`);
check("five crowns under one mound of the height map are five trees, at the mound's height", tops.filter((t) => t.m === 24).length === 5);
check("the lone maple at its own height; the shrub is no tree", tops.some((t) => t.m === 12 && nearTree(t) === 5) && !tops.some((t) => t.m < 3));
check("with no height map there is nothing to call a tree", findTreeTops({ raster: { ...tw.raster, chm: null }, labels: tw.labels }).length === 0);

console.log("── ground drawn to clear counts the trees standing inside its line");
const packed = packCanopy(tw.raster.chm!, tw.raster.nir, tw.labels, grid);
const flatTops = tops.flatMap((t) => [t.x, t.y, Math.round(t.m * 10)]);
const tSite = { ...baseSite, labels: encodeLabels(tw.labels), readLabels: encodeLabels(tw.labels), canopy: { k: packed.k, w: packed.w, h: packed.h, data: encodeLabels(packed.cells) }, trees: flatTops } as LawnSite;
check("the trees travel with the estimate and come back as they were", treesOf(tSite)?.length === 6 && treesOf(tSite)![0].m === tops[0].m && treesOf(baseSite) === null);
const standRing = ringOf([[26, 26], [76, 26], [76, 76], [26, 76]]); // round four of the five firs
const read = readClearing({ grid, canopy: packed, labels: tw.labels, rings: [standRing], tops });
check("a line round four firs counts four large trees — not the fifth outside it, not the maple", read?.trees.large === 4 && read.trees.medium === 0 && read.trees.small === 0, JSON.stringify(read?.trees));
check("… the tallest of them, in feet", read?.tallestFt === Math.round(24 * 3.280839895), `${read?.tallestFt}`);
const underRing = ringOf([[30, 30], [66, 30], [66, 66], [30, 66]]); // wholly under the stand's canopy: three tops in it
const readU = readClearing({ grid, canopy: packed, labels: tw.labels, rings: [underRing], tops });
const marksU = treesInside(tSite, [underRing]).length;
check("under a closed canopy the count is still the trees seen — the count and the marks agree", !!readU && readU.cover >= 0.6 && readU.trees.small + readU.trees.medium + readU.trees.large === marksU && marksU === 3, `${JSON.stringify(readU?.trees)} / ${marksU} marks, ${Math.round((readU?.cover ?? 0) * 100)}% cover`);
const mapleRing = ringOf([[130, 130], [170, 130], [170, 170], [130, 170]]);
const readM = readClearing({ grid, canopy: packed, labels: tw.labels, rings: [mapleRing], tops });
check("a line round the maple counts one medium tree", readM?.trees.medium === 1 && readM.trees.large === 0, JSON.stringify(readM?.trees));
const marks = treesInside(tSite, [standRing]);
check("the map marks those four trees where they stand, with their height in feet", marks.length === 4 && marks.every((m) => m.ft >= 72 && m.ft <= 86), marks.map((m) => m.ft).join(" "));
check("an estimate read before today marks none and counts the old way", treesInside(baseSite, [standRing]).length === 0 && (readClearing({ grid, canopy: packed, labels: tw.labels, rings: [standRing] })?.sqft ?? 0) > 0);

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
