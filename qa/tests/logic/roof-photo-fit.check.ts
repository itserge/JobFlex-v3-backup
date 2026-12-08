// WHAT SPOILS THE DRAWING, AND THE FIX FOR EACH (owner, 2026-11-17: "all"), on made-up houses — rectangles under hip
// (or flat) roofs, photographed the way real photos come:
//   1. the photo a little out of line with the heights → the one shift that puts the lines on the photo is found;
//   2. a photo taken at a lean (higher parts shown further over) → the lean is measured from the lines;
//   3. the house's own shadow → which way shadows fall, and a line running that way is not pulled onto a shadow;
//   4. a step in the heights under a storey with nothing in the photo to back it → no flashing; with a wall band → flashing;
//   5. heights showing roof where the photo shows leaves; a photo and heights years apart;
//   6. solar panels (dark, blue-black, seams at a panel's spacing) → found, the lines round them go; a plain shadow is none;
//   7. a flat part → found as low-slope, hips drawn across it go, the pitched part's stay;
//   8. lines on the neighbour's house go; a wall shared with the house next door is found.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/roof-photo-fit.check.ts
import { grayFrom, retype, snapDrawing, type HeightMap } from "../../../src/lib/roofTrace/autoDraw";
import type { EditPoint, EditState } from "../../../src/lib/roofTrace/edit";
import { alignToPhoto, applyShift, compassWord, measureLean, shadowDirection } from "../../../src/lib/roofTrace/photoFit";
import { dropFlatCreases, dropPanelLines, findFlatAreas, findPanels, heightsVsPhoto, houseArea, keepToHouse, sharedEdges, yearsApart } from "../../../src/lib/roofTrace/photoRules";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;
const GROUND = 100, W = 32, H = 28, MPP = 0.1;
type Rect = { u0: number; v0: number; u1: number; v1: number; base: number; flat?: boolean };

/**
 * A made-up lot (house axes = window axes, metres): rectangles each under a hip roof from `base` metres up (or flat at
 * `base`), the higher where two meet; painted with each face lit by the way it faces, gutters round the eaves. The photo
 * can be moved against the heights (`shift`), taken at a lean (`lean`: metres a point moves each metre up from
 * `href`), and painted over (`paint`, given the ground plan's u, v).
 */
function lot(rects: Rect[], o: { shift?: EditPoint; lean?: EditPoint; href?: number; paint?: (u: number, v: number, h: number) => [number, number, number] | null } = {}) {
  const roofH = (u: number, v: number) => {
    let h = GROUND;
    for (const r of rects) if (u >= r.u0 && u <= r.u1 && v >= r.v0 && v <= r.v1) h = Math.max(h, GROUND + r.base + (r.flat ? 0 : 0.5 * Math.min(u - r.u0, r.u1 - u, v - r.v0, r.v1 - v)));
    return h;
  };
  const onRoof = (u: number, v: number) => roofH(u, v) > GROUND;
  const hm: HeightMap = { at: (x, y) => (x < 0 || y < 0 || x > W || y > H ? null : roofH(x, y)), ground: GROUND };
  const sun = [-0.55, 0.45, 0.7];
  const color = (u: number, v: number): [number, number, number] => {
    const h = roofH(u, v);
    const p = o.paint?.(u, v, h);
    if (p) return p;
    if (!onRoof(u, v)) return [112, 128, 94];
    if ([[0.13, 0], [-0.13, 0], [0, 0.13], [0, -0.13]].some(([du, dv]) => roofH(u + du, v + dv) < h - 0.5)) return [236, 236, 232];
    const e = 0.05, gx = (roofH(u + e, v) - roofH(u - e, v)) / (2 * e), gy = (roofH(u, v + e) - roofH(u, v - e)) / (2 * e);
    const lit = Math.max(0, (-gx * sun[0] - gy * sun[1] + sun[2]) / (Math.hypot(gx, gy, 1) * Math.hypot(...sun)));
    const g = 60 + 150 * lit;
    return [g, g, g + 6];
  };
  const PW = W / MPP, PH = H / MPP, rgb = new Uint8Array(PW * PH * 3);
  for (let py = 0; py < PH; py++) for (let px = 0; px < PW; px++) {
    const s = [0, 0, 0];
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      // the photo's point → the ground-plan point it shows (moved; leaning by height: solved by a few steps)
      const qx = (px + (i + 0.5) / 2) * MPP - (o.shift?.x ?? 0), qy = (py + (j + 0.5) / 2) * MPP - (o.shift?.y ?? 0);
      let u = qx, v = qy;
      if (o.lean) for (let k = 0; k < 5; k++) { const d = roofH(u, v) - (o.href ?? GROUND); u = qx - o.lean.x * d; v = qy - o.lean.y * d; }
      const c = color(u, v);
      s[0] += c[0]; s[1] += c[1]; s[2] += c[2];
    }
    for (let k = 0; k < 3; k++) rgb[(py * PW + px) * 3 + k] = Math.round(s[k] / 4);
  }
  return { hm, img: { width: PW, height: PH, rgb, mPerPx: MPP }, gray: grayFrom(rgb, PW, PH, MPP) };
}
type L = [number, number, number, number, string];
const drawing = (lines: L[]): EditState => {
  const st: EditState = { pts: [], lines: [] };
  const at = (p: EditPoint) => { const k = st.pts.findIndex((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1e-6); if (k >= 0) return k; st.pts.push(p); return st.pts.length - 1; };
  for (const [x1, y1, x2, y2, t] of lines) st.lines.push({ a: at({ x: x1, y: y1 }), b: at({ x: x2, y: y2 }), type: t as EditState["lines"][number]["type"] });
  return st;
};
// a hip roof on 6–22 × 6–18 (ridge 12–16 along v = 12), its lines as the heights give them
const hipHouse: L[] = [[6, 6, 22, 6, "EAVE"], [22, 6, 22, 18, "EAVE"], [22, 18, 6, 18, "EAVE"], [6, 18, 6, 6, "EAVE"], [12, 12, 16, 12, "RIDGE"], [6, 6, 12, 12, "HIP"], [22, 6, 16, 12, "HIP"], [22, 18, 16, 12, "HIP"], [6, 18, 12, 12, "HIP"]];
const house: Rect[] = [{ u0: 6, v0: 6, u1: 22, v1: 18, base: 3 }];

// ── 1. Out of line ──────────────────────────────────────────────────────────────────────────────────────────────────
const off = lot(house, { shift: { x: 0.6, y: -0.4 } });
const al = alignToPhoto(drawing(hipHouse), off.gray);
check("1 · a photo 0.6 m east and 0.4 m north of the heights: the shift is found (within 10 cm)", near(al.dx, 0.6, 0.1) && near(al.dy, -0.4, 0.1), al);
const onLine = lot(house);
const al0 = alignToPhoto(drawing(hipHouse), onLine.gray);
check("…a photo in line: no shift", al0.dx === 0 && al0.dy === 0, al0);
const moved = applyShift(drawing(hipHouse), off.hm, al.dx, al.dy);
check("…the heights then read in the photo's frame (the ridge's height where the photo shows the ridge)", near(moved.hm.at(14 + al.dx, 12 + al.dy)!, GROUND + 3 + 3, 0.15), moved.hm.at(14 + al.dx, 12 + al.dy));

// ── 2. A leaning photo: a two-level house (a high block on a low one) ──────────────────────────────────────────────
const twoLevel: Rect[] = [{ u0: 4, v0: 5, u1: 26, v1: 22, base: 2.6 }, { u0: 10, v0: 9, u1: 20, v1: 18, base: 6.5 }];
const leanLines: L[] = [
  [4, 5, 26, 5, "EAVE"], [26, 5, 26, 22, "EAVE"], [26, 22, 4, 22, "EAVE"], [4, 22, 4, 5, "EAVE"],
  [10, 9, 20, 9, "EAVE"], [20, 9, 20, 18, "EAVE"], [20, 18, 10, 18, "EAVE"], [10, 18, 10, 9, "EAVE"],
  [14.5, 13.5, 15.5, 13.5, "RIDGE"], [10, 9, 14.5, 13.5, "HIP"], [20, 9, 15.5, 13.5, "HIP"], [20, 18, 15.5, 13.5, "HIP"], [10, 18, 14.5, 13.5, "HIP"],
];
const leaning = lot(twoLevel, { lean: { x: 0.07, y: -0.05 }, href: GROUND + 2.6 });
const le = measureLean(drawing(leanLines), leaning.gray, leaning.hm);
check("2 · a photo taken at a lean (7 cm east and 5 cm north for each metre up): the lean is measured (within 2.5 cm)", !!le && near(le.lx, 0.07, 0.025) && near(le.ly, -0.05, 0.025), le);
check("…a photo straight down: no lean", measureLean(drawing(leanLines), lot(twoLevel).gray, lot(twoLevel).hm) === null);

// ── 3. Shadows ──────────────────────────────────────────────────────────────────────────────────────────────────────
// the house casts its shadow to the north-east: a dark band beyond its north and east eaves
const shady = lot(house, { paint: (u, v, h) => (h === GROUND && ((v < 6 && v > 3.5 && u > 7 && u < 24.5) || (u > 22 && u < 24.5 && v > 3.5 && v < 17)) ? [38, 42, 40] : (u > 13.6 && u < 13.9 && v > 6.5 && v < 11.3 && h > GROUND ? [40, 40, 44] : null)) });
const sd = shadowDirection(drawing(hipHouse), shady.gray, shady.hm);
check("3 · shadows falling north-east are read off the house's own shadow", !!sd && compassWord(sd) === "north-east", sd && { sd, word: compassWord(sd) });
// a shadow streak on the roof running north-south (as from a chimney with the sun low in the south) 30 cm beside a line
const streak: EditState = drawing([[14.05, 6.6, 14.05, 11]]);
streak.lines[0].type = "VALLEY";
const pulled = snapDrawing(streak, shady.gray);
const kept = snapDrawing(streak, shady.gray, undefined, undefined, new Set(), { x: 0, y: -1 });
check("…a line running the way shadows fall is not pulled onto a shadow streak beside it (it is without that)", Math.abs(kept.st.pts[0].x - 14.05) <= 0.16 && Math.abs(pulled.st.pts[0].x - 13.75) < 0.12, { kept: kept.st.pts[0].x, pulled: pulled.st.pts[0].x });

// ── 4. A step in the heights with nothing in the photo to back it ──────────────────────────────────────────────────
// two flat-ish roofs side by side, the east one 1.1 m higher, the photo one even tone (as a narrow face blurred)
const stepLots = (band: boolean) => lot([{ u0: 6, v0: 6, u1: 14, v1: 18, base: 3.0, flat: true }, { u0: 14, v0: 6, u1: 22, v1: 18, base: 4.1, flat: true }], { paint: (u, v, h) => (h > GROUND ? (band && u > 13.6 && u < 14 ? [55, 55, 60] : [140, 140, 146]) : null) });
const seam: EditState = drawing([[14, 7, 14, 17, "VALLEY"]]);
const plain = stepLots(false), banded = stepLots(true);
const r1 = retype(seam, plain.hm, [], plain.gray), r2 = retype(seam, banded.hm, [], banded.gray);
check("4 · a 1.1 m step with nothing in the photo (a blurred narrow face?) is not made flashing", r1.levels === 0 && r1.st.lines[0].type !== "WALL" && r1.st.lines[0].type !== "STEP", r1.st.lines[0].type);
check("…with the wall's shadow beside it, it is (wall flashing)", r2.levels === 1 && r2.st.lines[0].type === "WALL", r2.st.lines[0].type);

// ── 5. Heights against the photo ────────────────────────────────────────────────────────────────────────────────────
const treed = lot(house, { paint: (u, v, h) => ((u - 9) ** 2 + (v - 9) ** 2 < 2.2 ** 2 && h > GROUND ? [70, 118, 60] : null) });
const mm = heightsVsPhoto(drawing(hipHouse), treed.img, treed.hm, W, H);
check("5 · where the heights show roof and the photo leaves (a tree), it is found", mm.length === 1 && near((mm[0].x0 + mm[0].x1) / 2, 9, 1) && near((mm[0].y0 + mm[0].y1) / 2, 9, 1), mm);
check("…none on a clear roof", heightsVsPhoto(drawing(hipHouse), onLine.img, onLine.hm, W, H).length === 0);
check("…a photo of 2019 and heights of 2024 are 5 years apart; unknown dates say nothing", near(yearsApart("2019-06-01", "2024-06-15")!, 5, 0.1) && yearsApart(null, "2024") === null);

// ── 6. Solar panels ─────────────────────────────────────────────────────────────────────────────────────────────────
// panels on the south face (u 10–16, v 14.4–16.6): blue-black with light seams every 1 m along u; a shadow patch of the
// same darkness in the shingles' own colour on the north face
const panelLot = lot(house, { paint: (u, v, h) => {
  if (h <= GROUND) return null;
  if (u > 10 && u < 16 && v > 14.4 && v < 16.6) return (u - 10) % 1 < 0.08 ? [120, 124, 132] : [28, 34, 52];
  if (u > 10 && u < 16 && v > 7.2 && v < 9.4) return [40, 40, 42];
  return null;
} });
const boxed = drawing([...hipHouse, [10, 14.4, 16, 14.4, "EAVE"], [16, 14.4, 16, 16.6, "RAKE"], [16, 16.6, 10, 16.6, "EAVE"], [10, 16.6, 10, 14.4, "RAKE"]]);
const panels = findPanels(drawing(hipHouse), panelLot.img, panelLot.gray, panelLot.hm, W, H, 0);
check("6 · solar panels are found (one block), the shadow patch of the same darkness is not", panels.length === 1 && near((panels[0].y0 + panels[0].y1) / 2, 15.5, 0.6), panels);
const dp = dropPanelLines(boxed, panels);
check("…the four lines drawn round them go, the roof's own stay", dp.dropped === 4 && dp.st.lines.length === hipHouse.length, dp.dropped);

// ── 7. A flat part ──────────────────────────────────────────────────────────────────────────────────────────────────
const flatLot = lot([{ u0: 4, v0: 6, u1: 14, v1: 18, base: 3 }, { u0: 14, v0: 6, u1: 26, v1: 18, base: 3, flat: true }]);
const flatDraft = drawing([[4, 6, 26, 6, "EAVE"], [26, 6, 26, 18, "EAVE"], [26, 18, 4, 18, "EAVE"], [4, 18, 4, 6, "EAVE"], [4, 6, 9, 11, "HIP"], [4, 18, 9, 13, "HIP"], [15, 7, 20, 12, "HIP"], [25, 7, 20, 12, "HIP"]]);
const flats = findFlatAreas(flatDraft, flatLot.hm, W, H);
const flatM2 = flats.reduce((t, f) => t + f.areaM2, 0);
check("7 · the flat part is found as low-slope (about 12 × 12 m less its edge)", flats.length >= 1 && flatM2 > 90 && flatM2 < 150, flats);
const df = dropFlatCreases(flatDraft, flats, flatLot.hm, flatLot.gray);
check("…the hips drawn across it go; the pitched part's hips stay", df.dropped === 2 && df.st.lines.filter((l) => l.type === "HIP").length === 2, df.dropped);

// ── 8. This house only ──────────────────────────────────────────────────────────────────────────────────────────────
const inHouse = houseArea(drawing(hipHouse), W, H);
const withNeighbour = drawing([...hipHouse, [26, 6, 30, 6, "EAVE"], [30, 6, 30, 18, "EAVE"]]);
const kh = keepToHouse(withNeighbour, inHouse);
check("8 · lines the AI drew on the neighbour's roof (4 m and more off this house) go; this house's stay", kh.dropped === 2 && kh.st.lines.length === hipHouse.length, kh.dropped);
// two townhouses joined at u = 14 under one roof line: the drawing of the west one has its east edge on the shared wall
const town = lot([{ u0: 4, v0: 6, u1: 24, v1: 18, base: 3 }]);
const shared = sharedEdges(drawing([[4, 6, 14, 6, "EAVE"], [14, 6, 14, 18, "RAKE"], [14, 18, 4, 18, "EAVE"], [4, 18, 4, 6, "EAVE"]]), town.hm);
check("…the edge shared with the house next door is found (12 m), the real eaves are not", shared.length === 1 && near(shared[0].a.x, 14, 0.01) && near(shared[0].lengthM, 12, 0.01), shared);

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
