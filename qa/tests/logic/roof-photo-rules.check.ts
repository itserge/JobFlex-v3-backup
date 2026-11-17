// THE OWNER'S SIX POINTS, AS RULES (2026-11-16). He checked a roof from the estimator line by line ("I'm not gonna
// tell you. What's missing?"), was shown six things wrong, added "Usually it's a gutters on the edges. And sometimes
// you can see it in different colors", and said "Yes, do it". A made-up house, turned 25° like a real lot, with each
// of the six built in, and gutters (thin white lines) on its eaves:
//   1. a lower roof under the main roof's south eave (its gutter inside the house) — a line the drawing must have;
//   2. a corner recess (ground, dark) at the north-east, cut on a slant by the draft — made square;
//   3. a chimney the draft boxed in with lines — the lines go;
//   4. a tree over the north eave, the draft's eave stepping in under it — straightened (a real jog of the house stays);
//   5. a dark gap between the house and the garage, the draft's garage running over it — found as not roof;
//   6. the garage's east eave drawn out in the shadow — set on its gutter.
// And a light ridge cap, which is no gutter. Pure: the photo and the heights are made here.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/roof-photo-rules.check.ts
import { grayFrom, retype, roundPrompt, ROOF_DRAW_SYSTEM, type HeightMap } from "../../../src/lib/roofTrace/autoDraw";
import { drawClues } from "../../../src/lib/roofTrace/autoImages";
import { runAutoDraw, type RoofAi, type RoofAiRound } from "../../../src/lib/roofTrace/autoRun";
import type { EditPoint, EditState } from "../../../src/lib/roofTrace/edit";
import { chimneysOnRoof, dropChimneyLines, findChimneys, findGutters, findRecesses, fitToGutters, gutterCover, mainAxis, missingGutters, squareCorners, straightenTreeNotches, type Gutter } from "../../../src/lib/roofTrace/photoRules";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

// ── The made-up lot: the house laid out in its own metres (u along it, v across, v to the south), turned 25° ──────
const WM = 40, HM = 36, MPP = 0.1, PW = WM / MPP, PH = HM / MPP, GROUND = 100;
const TH = (25 * Math.PI) / 180, O = { x: 9, y: 1 };
const toWorld = (u: number, v: number): EditPoint => ({ x: O.x + u * Math.cos(TH) - v * Math.sin(TH), y: O.y + u * Math.sin(TH) + v * Math.cos(TH) });
const toLocal = (x: number, y: number) => { const dx = x - O.x, dy = y - O.y; return { u: dx * Math.cos(TH) + dy * Math.sin(TH), v: -dx * Math.sin(TH) + dy * Math.cos(TH) }; };
const inBox = (u: number, v: number, u0: number, u1: number, v0: number, v1: number) => u >= u0 && u <= u1 && v >= v0 && v <= v1;
const WHITE: [number, number, number] = [236, 236, 232], DARK: [number, number, number] = [32, 36, 46];
function scene(u: number, v: number): { h: number; c: [number, number, number] } {
  // a tree hanging over the north eave, its crown a little textured
  if ((u - 10) ** 2 + (v - 3.7) ** 2 < 1.6 ** 2) { const t = ((Math.floor(u * 7) + Math.floor(v * 5)) % 3) * 9; return { h: GROUND + 8.5, c: [55 + t, 102 + t, 52 + t] }; }
  // the chimney on the main roof
  if (inBox(u, v, 12, 13, 6, 7)) return { h: GROUND + 5 + 0.5 * 2.5 + 1.5, c: [150, 62, 50] };
  // the north-east corner recess (ground, in shade) and the gap between house and garage
  if (inBox(u, v, 17, 20, 4, 5.2)) return { h: GROUND, c: DARK };
  if (inBox(u, v, 20, 22, 8, 14)) return { h: GROUND, c: DARK };
  // the main house: a gable, ridge along u at v = 9, eaves at 5 m
  if (inBox(u, v, 4, 20, 4, 14)) {
    const h = GROUND + 5 + 0.5 * (5 - Math.abs(v - 9));
    const gutter = (v <= 4.15 && u <= 17) || (inBox(u, v, 17, 20, 5.2, 5.35)) || v >= 13.85;
    if (gutter) return { h, c: WHITE };
    if (Math.abs(v - 9) < 0.08) return { h, c: [205, 204, 200] }; // a light ridge cap: no gutter
    return { h, c: v < 9 ? [98, 100, 112] : [140, 141, 150] };
  }
  // the lower roof under the south eave, sloping south
  if (inBox(u, v, 8, 16, 14, 17)) return { h: GROUND + 3 + 0.3 * (17 - v), c: v >= 16.85 ? WHITE : [126, 120, 114] };
  // the garage, low-pitched, gutters on its west and east eaves; shade east of it
  if (inBox(u, v, 22, 28, 8, 14)) return { h: GROUND + 4.2, c: u <= 22.15 || u >= 27.85 ? WHITE : [116, 116, 126] };
  if (inBox(u, v, 28, 28.6, 8, 14.3)) return { h: GROUND, c: DARK };
  return { h: GROUND, c: [112, 128, 94] };
}
const hm: HeightMap = { at: (x, y) => (x < 0 || y < 0 || x > WM || y > HM ? null : scene(toLocal(x, y).u, toLocal(x, y).v).h), ground: GROUND };
const rgb = new Uint8Array(PW * PH * 3);
for (let py = 0; py < PH; py++) for (let px = 0; px < PW; px++) {
  // 3 × 3 samples a pixel, so a 15 cm gutter is the 1–2 grey pixels it is in a real photo
  const s = [0, 0, 0];
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
    const L = toLocal((px + (i + 0.5) / 3) * MPP, (py + (j + 0.5) / 3) * MPP);
    const c = scene(L.u, L.v).c;
    s[0] += c[0]; s[1] += c[1]; s[2] += c[2];
  }
  for (let k = 0; k < 3; k++) rgb[(py * PW + px) * 3 + k] = Math.round(s[k] / 9);
}
const img = { width: PW, height: PH, rgb, mPerPx: MPP };
const gray = grayFrom(rgb, PW, PH, MPP);

// a drawing from lines in the house's own metres
type L = [number, number, number, number, string];
const drawing = (lines: L[]): EditState => {
  const st: EditState = { pts: [], lines: [] };
  const at = (p: EditPoint) => { const k = st.pts.findIndex((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1e-6); if (k >= 0) return k; st.pts.push(p); return st.pts.length - 1; };
  for (const [u1, v1, u2, v2, t] of lines) st.lines.push({ a: at(toWorld(u1, v1)), b: at(toWorld(u2, v2)), type: t as EditState["lines"][number]["type"] });
  return st;
};
const local = (st: EditState) => st.pts.map((p) => toLocal(p.x, p.y));

// the draft as the engine might give it: every one of the six in it
const DRAFT: L[] = [
  // north eave stepping in under the tree (4), then the slanted cut over the corner recess (2)
  [4, 4, 8, 4, "EAVE"], [8, 4, 8, 4.8, "RAKE"], [8, 4.8, 12, 4.8, "EAVE"], [12, 4.8, 12, 4, "RAKE"], [12, 4, 17, 4, "EAVE"],
  [17, 4, 20, 5.2, "EAVE"],
  // east gable end of the main house, the garage over the gap to it (5), the garage's east eave out in the shade (6)
  [20, 5.2, 20, 8, "RAKE"], [20, 8, 28.4, 8, "RAKE"], [28.4, 8, 28.4, 14, "EAVE"], [28.4, 14, 20, 14, "RAKE"], [20, 8, 20, 14, "RAKE"],
  // the south side: eave, then the lower roof's outline with no line where it meets the main eave (1)
  [20, 14, 16, 14, "EAVE"], [16, 14, 16, 17, "RAKE"], [16, 17, 8, 17, "EAVE"], [8, 17, 8, 14, "RAKE"], [8, 14, 4, 14, "EAVE"],
  [4, 14, 4, 4, "RAKE"],
  // the ridge, and the chimney boxed in (3)
  [4, 9, 20, 9, "RIDGE"], [11.9, 5.9, 13.1, 5.9, "HIP"], [13.1, 5.9, 13.1, 7.1, "HIP"], [13.1, 7.1, 11.9, 7.1, "VALLEY"], [11.9, 7.1, 11.9, 5.9, "VALLEY"],
];
const draft = drawing(DRAFT);

// ── The house's direction ──────────────────────────────────────────────────────────────────────────────────────────
const axis = mainAxis(draft);
check("the house's main direction is read off the draft (25°)", near((axis * 180) / Math.PI, 25, 1), (axis * 180) / Math.PI);

// ── A. Gutters ──────────────────────────────────────────────────────────────────────────────────────────────────────
const gutters = findGutters(img, hm, axis);
const covers = (u1: number, v1: number, u2: number, v2: number, list: Gutter[] = gutters, tol = 0.2) => gutterCover(toWorld(u1, v1), toWorld(u2, v2), list, tol);
check("the gutters are found: the north eave (where no tree is)", covers(12.5, 4.07, 16.5, 4.07) > 0.7, covers(12.5, 4.07, 16.5, 4.07));
check("…the south eave, the lower roof's eave, the garage's west and east eaves", covers(4.5, 13.93, 19.5, 13.93) > 0.7 && covers(8.5, 16.93, 15.5, 16.93) > 0.7 && covers(22.07, 8.5, 22.07, 13.5) > 0.7 && covers(27.93, 8.5, 27.93, 13.5) > 0.7, [covers(4.5, 13.93, 19.5, 13.93), covers(8.5, 16.93, 15.5, 16.93), covers(22.07, 8.5, 22.07, 13.5), covers(27.93, 8.5, 27.93, 13.5)]);
const insideOne = gutters.find((g) => { const a = toLocal(g.a.x, g.a.y), b = toLocal(g.b.x, g.b.y); return near((a.v + b.v) / 2, 13.93, 0.25) && Math.min(a.u, b.u) < 15 && Math.max(a.u, b.u) > 9; });
check("…over the lower roof the south eave's gutter is an inside one (a higher roof's eave above a lower roof)", !!insideOne && insideOne.inside, insideOne);
check("the light ridge cap is no gutter (roof on both sides at one level)", covers(5, 9, 19, 9) < 0.2, covers(5, 9, 19, 9));

// 6. the garage's east eave out in the shade, set on its gutter
const shade = drawing([[20, 8, 28.4, 8, "EAVE"], [28.4, 8, 28.4, 14, "EAVE"], [28.4, 14, 20, 14, "EAVE"]]);
const fit = fitToGutters(shade, gutters);
const east = local(fit.st).filter((p) => p.u > 25);
check("6 · an eave drawn 40 cm out in the shade is set on its gutter (within 10 cm)", east.length === 2 && east.every((p) => near(p.u, 27.93, 0.1)), east);
check("…and kept there: it is not left to the crease snap", fit.locked.size >= 1 && fit.moved >= 1, { locked: fit.locked.size, moved: fit.moved });

// 1. the lower roof's meeting with the main eave: a gutter no line runs along
const missing = missingGutters(draft, gutters);
const lacks = missing.find((g) => { const a = toLocal(g.a.x, g.a.y), b = toLocal(g.b.x, g.b.y); return near((a.v + b.v) / 2, 13.93, 0.3) && Math.max(a.u, b.u) > 10 && Math.min(a.u, b.u) < 14; });
check("1 · the main eave above the lower roof has no line: its gutter is listed as missing, an inside one", !!lacks && lacks.inside, missing.map((g) => [toLocal(g.a.x, g.a.y), toLocal(g.b.x, g.b.y)]));
const neighbour: Gutter = { a: toWorld(2, -3), b: toWorld(12, -3), len: 10, strength: 90, inside: false };
check("…a gutter on a neighbour's house (well outside this drawing) is not ours to draw", !missingGutters(draft, [...gutters, neighbour]).includes(neighbour));
const withIt = drawing([...DRAFT, [16, 14, 8, 14, "WALL"]]);
check("…and no longer once the line is drawn", !missingGutters(withIt, gutters).some((g) => { const a = toLocal(g.a.x, g.a.y), b = toLocal(g.b.x, g.b.y); return near((a.v + b.v) / 2, 13.93, 0.3) && Math.max(a.u, b.u) > 10 && Math.min(a.u, b.u) < 14; }));

// ── B. Square corners ───────────────────────────────────────────────────────────────────────────────────────────────
const cut = drawing([[12, 4, 17, 4, "EAVE"], [17, 4, 20, 5.2, "EAVE"], [20, 5.2, 20, 8, "RAKE"]]);
const sq = squareCorners(cut, axis, gutters, gray, hm);
const corner = local(sq.st).find((p) => near(p.u, 17, 0.3) && near(p.v, 5.2, 0.3));
check("2 · the corner cut on a slant over the recess is made square: a corner where the photo has it", sq.squared === 1 && !!corner, { squared: sq.squared, pts: local(sq.st) });
check("…and the house's square edges are left as they were", sq.st.lines.length === 4);

// ── D. Trees never make a notch ─────────────────────────────────────────────────────────────────────────────────────
const notch = drawing([[4, 14, 4, 4, "RAKE"], [4, 4, 8, 4, "EAVE"], [8, 4, 8, 4.8, "RAKE"], [8, 4.8, 12, 4.8, "EAVE"], [12, 4.8, 12, 4, "RAKE"], [12, 4, 17, 4, "EAVE"], [17, 4, 17, 5.2, "RAKE"], [17, 5.2, 20, 5.2, "EAVE"], [20, 5.2, 20, 14, "RAKE"]]);
const nt = straightenTreeNotches(notch, hm, img, gray);
const north = local(nt.st).filter((p) => p.v < 4.9 && p.u > 3 && p.u < 16.5);
check("4 · the eave that steps in under the tree is straightened: the step gone, the eave straight at the gutter", nt.straightened >= 1 && north.length >= 3 && north.every((p) => near(p.v, 4, 0.05)), { straightened: nt.straightened, north });
check("…and the house's real jog at the recess (ground in it) stays", local(nt.st).some((p) => near(p.u, 17, 0.05) && near(p.v, 5.2, 0.05)) && local(nt.st).some((p) => near(p.u, 17, 0.05) && near(p.v, 4, 0.05)));

// ── E. Chimneys ─────────────────────────────────────────────────────────────────────────────────────────────────────
const chimneys = findChimneys(hm, WM, HM, img);
const cc = chimneys.map((c) => toLocal((c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2));
check("3 · the chimney is found in the heights (and not the tree, nor the ridge)", chimneys.length === 1 && near(cc[0].u, 12.5, 0.5) && near(cc[0].v, 6.5, 0.5), cc);
check("…it stands inside the drawing: kept on the roof; a box out in the yard would not be", chimneysOnRoof(draft, chimneys, WM, HM).length === 1 && chimneysOnRoof(drawing([[24, 0.5, 27, 0.5, "EAVE"], [27, 0.5, 27, 2, "EAVE"], [27, 2, 24, 2, "EAVE"], [24, 2, 24, 0.5, "EAVE"]]), chimneys, WM, HM).length === 0);
const dropped = dropChimneyLines(draft, chimneys);
check("…the four lines the draft boxed it in with go, the rest stay", dropped.dropped === 4 && dropped.st.lines.length === DRAFT.length - 4, dropped.dropped);

// ── C. Dark, low areas inside the drawing ───────────────────────────────────────────────────────────────────────────
const over = findRecesses(drawing([[4, 4, 20, 4, "EAVE"], [20, 4, 20, 8, "RAKE"], [20, 8, 28, 8, "RAKE"], [28, 8, 28, 14, "EAVE"], [28, 14, 4, 14, "EAVE"], [4, 14, 4, 4, "RAKE"]]), gray, hm, WM, HM);
const gap = over.map((r) => ({ ...toLocal((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2), area: r.areaM2 }));
check("5 · the dark gap between house and garage, inside the drawing, is found as not roof (about 12 m²)", gap.some((g) => near(g.u, 21, 0.8) && near(g.v, 11, 1) && near(g.area, 12, 4)), gap);
const around = findRecesses(drawing([[4, 4, 20, 4, "EAVE"], [20, 4, 20, 14, "RAKE"], [20, 14, 4, 14, "EAVE"], [4, 14, 4, 4, "RAKE"], [22, 8, 28, 8, "RAKE"], [28, 8, 28, 14, "EAVE"], [28, 14, 22, 14, "RAKE"], [22, 14, 22, 8, "EAVE"]]), gray, hm, WM, HM);
check("…and nothing once the drawing goes round it", !around.some((r) => { const c = toLocal((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2); return near(c.u, 21, 1) && near(c.v, 11, 2); }), around);

// ── Kinds: where the climb does not say, a gutter does ─────────────────────────────────────────────────────────────
const gentle: HeightMap = { at: (x, y) => (x < 0 || y < 0 || x > 20 || y > 20 ? null : x >= 5 && x <= 15 && y >= 5 && y <= 15 ? GROUND + 4 + 0.15 * (x - 5) : GROUND), ground: GROUND };
const edge = { pts: [{ x: 5, y: 5 }, { x: 15, y: 5 }], lines: [{ a: 0, b: 1, type: "RAKE" as const }] };
const gutterOn: Gutter[] = [{ a: { x: 5.2, y: 5.05 }, b: { x: 14.8, y: 5.05 }, len: 9.6, strength: 80, inside: false }];
check("an edge whose climb is unclear (0.15) is an eave when a gutter runs along it", retype(edge, gentle, gutterOn).st.lines[0].type === "EAVE");
check("…and keeps its kind without one", retype(edge, gentle).st.lines[0].type === "RAKE");

// ── What the AI is told and shown ──────────────────────────────────────────────────────────────────────────────────
check("the AI's rules name gutters, square corners, low dark areas, trees and chimneys", ["Gutters are eaves", "Corners are square", "not roof", "never make a notch", "Chimneys"].every((w) => ROOF_DRAW_SYSTEM.includes(w)));
const words = roundPrompt({ width: 400, height: 360, round: 1, rounds: 2, lines: [], pitch: null, photoFrom: "google", slopeMap: true, clues: { gutters: [{ x1: 10, y1: 20, x2: 90, y2: 20, inside: true }], recesses: [{ x1: 5, y1: 5, x2: 30, y2: 30 }], chimneys: [{ x1: 50, y1: 50, x2: 60, y2: 60 }] } });
check("…each round lists what is still lacking, with where", /no line runs along yet[\s\S]*10,20 90,20 \(inside/.test(words) && /Dark low areas[\s\S]*5,5 30,30/.test(words) && /Chimneys found[\s\S]*50,50 60,60/.test(words) && /cyan dashes/.test(words));
const marked = drawClues({ width: 100, height: 100, data: new Uint8Array(100 * 100 * 3).fill(128) }, { gutters: [{ a: { x: 1, y: 5 }, b: { x: 9, y: 5 } }], recesses: [], chimneys: [] }, 0.1);
const cyan = (() => { let n = 0; for (let i = 0; i < 100 * 100; i++) if (marked.data[i * 3] === 0 && marked.data[i * 3 + 1] === 229) n++; return n; })();
check("…and marked on its second picture (cyan dashes for a gutter with no line)", cyan > 50, cyan);

(async () => {
// ── A whole run: a stand-in AI that hands the draft back as it is; the rules do the rest ──────────────────────────
const E0 = 500000, N0 = 5280036;
const verts: Array<{ e: number; n: number }> = [], edges: Array<{ a: number; b: number; type: EditState["lines"][number]["type"] }> = [];
for (const l of draft.lines) {
  const id = (p: EditPoint) => { const k = verts.findIndex((v) => near(v.e, E0 + p.x, 1e-6) && near(v.n, N0 - p.y, 1e-6)); if (k >= 0) return k; verts.push({ e: E0 + p.x, n: N0 - p.y }); return verts.length - 1; };
  edges.push({ a: id(draft.pts[l.a]), b: id(draft.pts[l.b]), type: l.type });
}
const asked: RoofAiRound[] = [];
const echo: RoofAi = {
  provider: "test",
  model: async () => "test-model",
  ready: () => true,
  cents: () => 1,
  async ask(round) {
    asked.push(round);
    const lines = [];
    for (const ln of round.prompt.split("\n")) {
      const m = /^(EAVE|RAKE|RIDGE|HIP|VALLEY|STEP|WALL|BREAK) (-?\d+),(-?\d+) (-?\d+),(-?\d+)$/.exec(ln);
      if (m) lines.push({ x1: +m[2], y1: +m[3], x2: +m[4], y2: +m[5], type: (m[1] === "BREAK" ? "RIDGE" : m[1]) as "EAVE" });
    }
    return { drawing: { lines, notRoof: [], notes: "" }, tokensIn: 1000, tokensOut: 100 };
  },
};
const run = await runAutoDraw({ window: { e0: E0, n0: N0, widthM: WM, heightM: HM }, model: { vertices: verts, edges, totals: { predominantPitch: "6/12" } }, photo: { width: PW, height: PH, rgb, mPerPx: MPP, from: "google" }, heights: hm }, echo, { rounds: 2, longPx: 800 });
check("a whole run with the rules: it draws", run.ok, run.ok ? "" : run.reason);
if (run.ok) {
  const r = run.draft.report;
  check("…the tree's steps straightened, the slanted cut squared, the chimney's box gone, eaves on their gutters", (r.notches ?? 0) >= 1 && (r.squared ?? 0) >= 1 && (r.chimneyLines ?? 0) === 4 && (r.onGutters ?? 0) >= 4, r);
  check("…what is left for a person: the gutter over the lower roof with no line, the dark gap inside the drawing", (r.missingGutters ?? 0) >= 1 && (r.recesses ?? 0) >= 1 && (run.draft.clues?.missingGutters.some((g) => g.inside) ?? false) && (run.draft.clues?.recesses.length ?? 0) >= 1, { missing: r.missingGutters, recesses: r.recesses });
  check("…the AI was told: round 1 lists the gutter with no line and the chimney, its picture marks them", /no line runs along yet/.test(asked[0]?.prompt ?? "") && /Chimneys found/.test(asked[0]?.prompt ?? "") && asked[0]?.images.length === 4);
  const box = run.draft.clues?.chimneys[0];
  check("…positions kept in the roof's own metres (UTM), the chimney's within the window", !!box && box.e0 > E0 && box.e1 < E0 + WM && box.n0 > N0 - HM && box.n1 < N0, box);
}

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
})();
