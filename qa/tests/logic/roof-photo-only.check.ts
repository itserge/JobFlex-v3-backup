// A ROOF WITH NO HEIGHT MAP IS STILL DRAWN — ON A PHOTO ALONE (2026-11-18). The owner, on the first roof he tried once
// the diagram was drawn by Claude: the card said "Google has no height map of this roof (none was saved with the
// measurement, and none could be fetched now), so its facets cannot be read" and stopped. The diagram is drawn from
// the photo, not from the height map — so such a roof gets a patch of ground worked out from its measured outline or
// its pin (lib/roofFacets/photoOnly), a photo laid on it (EagleView's own picture by its own corners, or Google's at
// lower detail — lib/roofFacets/server), and a facet model with nothing in it but the outline's corners.
// Here: the zone a place lies in; the patch of ground with an outline, with a pin only, with neither, too wide, and in
// a photo's own zone; how much of it a picture covers and how sharp the picture is; EagleView's picture laid on the
// patch landing where it should; the empty model; and the Claude drawer's pictures cut to that model's corners.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/roof-photo-only.check.ts
import { orthoOnGrid } from "../../../src/lib/roofFacets/evPhoto";
import { fromUtm, toUtm } from "../../../src/lib/roofFacets/geo";
import { FACET_EDGE_TYPES } from "../../../src/lib/roofFacets/model";
import { PHOTO_ONLY_DEFAULTS, bboxCoverage, bboxMetresPerPixel, emptyFacetModel, photoOnlyFrame, utmEpsgAt } from "../../../src/lib/roofFacets/photoOnly";
import { planPictures } from "../../../src/lib/roofTrace/claudeDraw";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};

// ── The zone a place lies in ────────────────────────────────────────────────────────────────────────────────────────
check("the map zone a place lies in: Seattle 10 north, Miami 17 north, Sydney 56 south; the date line's two sides are zones 1 and 60", utmEpsgAt(47.6, -122.3) === 32610 && utmEpsgAt(25.77, -80.19) === 32617 && utmEpsgAt(-33.87, 151.21) === 32756 && utmEpsgAt(10, -180) === 32601 && utmEpsgAt(10, 179.99) === 32660, [utmEpsgAt(47.6, -122.3), utmEpsgAt(25.77, -80.19), utmEpsgAt(-33.87, 151.21), utmEpsgAt(10, -180), utmEpsgAt(10, 179.99)]);

// ── The patch of ground ─────────────────────────────────────────────────────────────────────────────────────────────
// a house 20 m east–west by 12 m north–south in Snohomish, WA: its outline as EagleView gives it (lat/lng)
const EPSG = 32610, E = 560_000, N = 5_300_000;
const ll = (de: number, dn: number) => fromUtm(E + de, N + dn, EPSG);
const outline = [ll(-10, 6), ll(10, 6), ll(10, -6), ll(-10, -6)];
const pin = ll(1, -2);
const f = photoOnlyFrame({ pin, outline })!;
const M = PHOTO_ONLY_DEFAULTS.marginM;
check("a measured outline: the patch is the outline and 7 m round it, in the place's own zone", !!f && f.epsg === EPSG && Math.abs(f.window.e0 - (E - 10 - M)) < 0.01 && Math.abs(f.window.n0 - (N + 6 + M)) < 0.01 && Math.abs(f.window.widthM - (20 + 2 * M)) < 0.02 && Math.abs(f.window.heightM - (12 + 2 * M)) < 0.02, f?.window);
check("…the outline's corners come with it in that frame (to a centimetre), and its middle is where a photo is asked for", f.corners.length === 4 && f.corners.every((c, i) => Math.abs(c.e - (E + [-10, 10, 10, -10][i])) < 0.01 && Math.abs(c.n - (N + [6, 6, -6, -6][i])) < 0.01) && Math.hypot(toUtm(f.centre.lat, f.centre.lng, EPSG).e - E, toUtm(f.centre.lat, f.centre.lng, EPSG).n - N) < 0.02, f.corners);
const p = photoOnlyFrame({ pin, outline: null })!;
const H = PHOTO_ONLY_DEFAULTS.halfM;
check("no outline, a pin: a square 26 m each way about the pin, and no corners", !!p && p.corners.length === 0 && Math.abs(p.window.widthM - 2 * H) < 1e-6 && Math.abs(p.window.heightM - 2 * H) < 1e-6 && Math.abs(p.window.e0 + H - (E + 1)) < 0.01 && Math.abs(p.window.n0 - H - (N - 2)) < 0.01, p?.window);
check("neither an outline nor a pin: no patch (nothing says where the roof is); an outline of two points or of junk is none", photoOnlyFrame({ pin: null, outline: null }) === null && photoOnlyFrame({ pin: null, outline: outline.slice(0, 2) }) === null && photoOnlyFrame({ pin: null, outline: [{ lat: Number.NaN, lng: 1 }, { lat: 2, lng: Number.NaN }, { lat: Number.NaN, lng: Number.NaN }] }) === null && photoOnlyFrame({ pin: { lat: Number.NaN, lng: 0 }, outline: null }) === null);
const long = photoOnlyFrame({ pin: null, outline: [ll(-60, 6), ll(60, 6), ll(60, -6), ll(-60, -6)] })!;
check("a building longer than a photo of the place can be: the patch is cut to 76 m about its middle", Math.abs(long.window.widthM - PHOTO_ONLY_DEFAULTS.maxM) < 1e-6 && Math.abs(long.window.e0 + long.window.widthM / 2 - E) < 0.02 && Math.abs(long.window.heightM - (12 + 2 * M)) < 0.02, long.window);
const other = photoOnlyFrame({ pin, outline, epsg: 32611 })!;
const o0 = toUtm(outline[0].lat, outline[0].lng, 32611);
check("a photo in the neighbouring zone keeps its own: the patch and the corners are worked out in the zone handed in", other.epsg === 32611 && Math.abs(other.corners[0].e - o0.e) < 0.01 && Math.abs(other.corners[0].n - o0.n) < 0.01 && Math.abs(other.window.e0 - (Math.min(...other.corners.map((c) => c.e)) - M)) < 0.01);

// ── A picture given by its corners ──────────────────────────────────────────────────────────────────────────────────
const sw = fromUtm(f.window.e0 - 5, f.window.n0 - f.window.heightM - 5, EPSG), ne = fromUtm(f.window.e0 + f.window.widthM + 5, f.window.n0 + 5, EPSG);
const whole: [number, number, number, number] = [sw.lng, sw.lat, ne.lng, ne.lat];
const mid = fromUtm(f.window.e0 + f.window.widthM / 2, f.window.n0, EPSG);
const westHalf: [number, number, number, number] = [sw.lng, sw.lat, mid.lng, ne.lat];
check("how much of the patch a picture covers: all of it, about half, none", bboxCoverage(whole, f.window, EPSG) === 1 && Math.abs(bboxCoverage(westHalf, f.window, EPSG) - 0.5) < 0.1 && bboxCoverage([sw.lng - 1, sw.lat, sw.lng - 0.9, ne.lat], f.window, EPSG) === 0, [bboxCoverage(whole, f.window, EPSG), bboxCoverage(westHalf, f.window, EPSG)]);
const widthM = toUtm(sw.lat, ne.lng, EPSG).e - toUtm(sw.lat, sw.lng, EPSG).e;
check("how sharp such a picture is: its ground's width over its pixels (to 1%)", Math.abs(bboxMetresPerPixel(whole, 880) - widthM / 880) / (widthM / 880) < 0.01, [bboxMetresPerPixel(whole, 880), widthM / 880]);

// EagleView's picture of the parcel (5 cm a pixel, north up by its corners), the roof grey on green with a white mark
// on the roof's north-east corner; laid on the patch by its own corners, the mark is where the corner is
const PX = 0.05, IW = Math.round(widthM / PX), IH = Math.round((toUtm(ne.lat, sw.lng, EPSG).n - toUtm(sw.lat, sw.lng, EPSG).n) / PX);
const img = { width: IW, height: IH, data: new Uint8Array(IW * IH * 3), bbox: whole };
for (let y = 0; y < IH; y++) for (let x = 0; x < IW; x++) {
  const lng = whole[0] + ((x + 0.5) / IW) * (whole[2] - whole[0]), lat = whole[3] - ((y + 0.5) / IH) * (whole[3] - whole[1]);
  const u = toUtm(lat, lng, EPSG), de = u.e - E, dn = u.n - N;
  const roof = Math.abs(de) <= 10 && Math.abs(dn) <= 6, mark = Math.hypot(de - 10, dn - 6) < 0.3;
  img.data.set(mark ? [255, 255, 255] : roof ? [120, 122, 130] : [70, 110, 60], (y * IW + x) * 3);
}
const G = 0.05, w = f.window;
const on = orthoOnGrid(img, { originX: w.e0, originY: w.n0, pixelSizeM: G, epsg: EPSG }, { x0: 0, y0: 0, x1: Math.round(w.widthM / G), y1: Math.round(w.heightM / G) }, 1);
const at = (xm: number, ym: number) => { const i = (Math.floor(ym / G) * on.width + Math.floor(xm / G)) * 3; return [on.data[i], on.data[i + 1], on.data[i + 2]]; };
// the roof's north-east corner in the patch's own metres (x right, y down)
const cx = E + 10 - w.e0, cy = w.n0 - (N + 6);
check("EagleView's picture laid on the patch by its own corners: the photo is the patch's size at the picture's sharpness", on.width === Math.round(w.widthM / G) && on.height === Math.round(w.heightM / G), [on.width, on.height]);
check("…the mark on the roof's corner lands on the corner (within 10 cm), the roof inside the outline, the lawn outside", at(cx, cy)[0] > 200 && at(cx - 3, cy + 3).join() === "120,122,130" && at(cx + 3, cy - 3)[1] > 100 && at(cx + 3, cy - 3)[0] < 90 && at(cx + 0.45, cy)[0] < 200 && at(cx, cy + 0.45)[0] < 200, [at(cx, cy), at(cx - 3, cy + 3), at(cx + 3, cy - 3)]);

// ── The roof's facet model: none ────────────────────────────────────────────────────────────────────────────────────
const model = emptyFacetModel({ epsg: f.epsg, corners: f.corners, pitch: "6/12", outlineFrom: "eagleview", reference: "EagleView", areaSqft: 2840, facetCount: 9, notes: ["Google has no height map of this roof."] });
check("a roof with no height map has no facets and no lines — only its outline's corners, its zone, and what the measurement says", model.facets.length === 0 && model.edges.length === 0 && model.vertices.length === 4 && model.epsg === EPSG && model.totals.predominantPitch === "6/12" && model.totals.areaSqft === 0 && model.compare.eagleViewSqft === 2840 && model.compare.eagleViewFacets === 9 && model.confidence.level === "low" && model.notes.length === 1, model.totals);
check("…its totals name every kind of edge at zero (a page that lists them shows none)", FACET_EDGE_TYPES.every((t) => model.totals.feet[t] === 0 && model.totals.count[t] === 0));

// ── The diagram's pictures on such a roof ───────────────────────────────────────────────────────────────────────────
// the photo over the patch, 5 cm a pixel; the model's corners in the photo's pixels, as the drawer works them out
const photo = { width: on.width, height: on.height, rgb: on.data, mPerPx: w.widthM / on.width };
const house = model.vertices.map((v) => ({ x: (v.e - w.e0) / photo.mPerPx, y: (w.n0 - v.n) / photo.mPerPx }));
const cut = planPictures(photo, undefined, house), uncut = planPictures(photo, undefined, []);
check("the drawer's pictures are cut to the outline's corners when the measurement has an outline; with a pin only, the whole patch is shown", cut.cut === true && uncut.cut === false && cut.images.length >= 5 && uncut.images.length >= 5);
// the cut picture shows the roof larger: fewer metres across than the whole patch
const acrossM = (pp: ReturnType<typeof planPictures>) => { const a = pp.frame.toPhoto(0, 0), b = pp.frame.toPhoto(pp.frame.width, 0); return Math.hypot(b.x - a.x, b.y - a.y) * photo.mPerPx; };
check("…cut, the roof and 4.5 m round it fill the picture (about 29 m across, not the patch's 34)", acrossM(cut) < acrossM(uncut) - 3 && Math.abs(acrossM(cut) - 29) < 1.5, [acrossM(cut), acrossM(uncut)]);

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
