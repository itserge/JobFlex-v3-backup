// THE ROOF DRAWING MADE STRAIGHT AND SQUARE (2026-11-17). The owner, on the first drawing Claude made of his roof:
// "straight lines, no bowing … and jogs … logic corrections if don't see, and triangles are bad … if needed make zoom
// with different angles to look." What code does about each, on made-up drawings and photos:
//   · the house's direction, off the drawing's own lines and off the photo's edges (lib/roofTrace/upright), and the
//     photo turned by it so the house stands square — there and back;
//   · every line held to the house's directions, the corners moved the least (lib/roofTrace/squareUp): a bowed edge
//     comes out one straight line, a jog a clean square step, a bay built on a slant is left alone;
//   · a line drawn over the start of another, a hip that stopped a step short of its corner, a second hip at an L's
//     ridge corner, a point that only cut a straight edge in two;
//   · each edge set on the pale gutter or fascia line the photo shows along it (lib/roofTrace/edgeSnap) — an eave
//     placed on the shadow beside the roof comes back onto the roof's own edge — and a lower roof's hip ended on the
//     higher roof's wall where its 45° takes it;
//   · what is still against a roof's logic, found by rule.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/roof-square-up.check.ts
import type { EditPoint, EditState } from "../../../src/lib/roofTrace/edit";
import { straighten } from "../../../src/lib/roofTrace/claudeDraw";
import { paleLineOffset, snapEdges } from "../../../src/lib/roofTrace/edgeSnap";
import { SQUARE_DEFAULTS, collapseSlivers, dropExtraHips, houseAxisDeg, logicProblems, mergeStraight, pickAxis, slideHips, splitOverlaps, squareUp } from "../../../src/lib/roofTrace/squareUp";
import { photoAxisDeg, uprightFrame } from "../../../src/lib/roofTrace/upright";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};

type L = [number, number, number, number, string];
/** a drawing from lines in the house's own metres, the house turned `turn` degrees about (17, 13); `nudge` moves each corner a little */
const drawing = (lines: L[], turn = 0, nudge: (i: number) => [number, number] = () => [0, 0]): EditState => {
  const a = (turn * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  const st: EditState = { pts: [], lines: [] }, keys: string[] = [];
  const at = (u: number, v: number) => {
    const key = `${u},${v}`, k = keys.indexOf(key);
    if (k >= 0) return k;
    const [dx, dy] = nudge(keys.length);
    keys.push(key);
    st.pts.push({ x: 17 + ca * (u - 17) - sa * (v - 13) + dx, y: 13 + sa * (u - 17) + ca * (v - 13) + dy });
    return st.pts.length - 1;
  };
  for (const [u1, v1, u2, v2, t] of lines) st.lines.push({ a: at(u1, v1), b: at(u2, v2), type: t as EditState["lines"][number]["type"] });
  return st;
};
const HIP: L[] = [[6, 6, 28, 6, "EAVE"], [28, 6, 28, 20, "EAVE"], [28, 20, 6, 20, "EAVE"], [6, 20, 6, 6, "EAVE"], [13, 13, 21, 13, "RIDGE"], [6, 6, 13, 13, "HIP"], [28, 6, 21, 13, "HIP"], [28, 20, 21, 13, "HIP"], [6, 20, 13, 13, "HIP"]];
const fold90 = (a: number, b: number) => { const d = Math.abs(a - b) % 90; return Math.min(d, 90 - d); };
/** how far each line is off the house's directions and their diagonals, degrees */
const offs = (s: EditState, axis: number) => s.lines.map((l) => { const a = s.pts[l.a], b = s.pts[l.b], g = (((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI - axis) % 45 + 45) % 45; return Math.min(g, 45 - g); });
const isDiag = (t: string) => t === "HIP" || t === "VALLEY";
const offLevel = (s: EditState, axis: number) => Math.max(0, ...offs(s, axis).filter((_, i) => !isDiag(s.lines[i].type)));
const offDiag = (s: EditState, axis: number) => Math.max(0, ...offs(s, axis).filter((_, i) => isDiag(s.lines[i].type)));
const far = (a: EditState, b: EditState) => Math.max(...a.pts.map((p, i) => Math.hypot(p.x - b.pts[i].x, p.y - b.pts[i].y)));
const jitter = (i: number): [number, number] => [(((i * 37) % 13) - 6) * 0.025, (((i * 53) % 11) - 5) * 0.025];

// ── The house's direction, off the drawing ──────────────────────────────────────────────────────────────────────────
check("the house's direction is read off the drawing's own edge lines: a house at 25°", Math.abs((houseAxisDeg(drawing(HIP, 25)) ?? -1) - 25) < 1e-6, houseAxisDeg(drawing(HIP, 25)));
check("…square to north is 0, at 100° is 10 (a quarter turn is the same house)", fold90(houseAxisDeg(drawing(HIP, 0)) ?? -1, 0) < 1e-6 && fold90(houseAxisDeg(drawing(HIP, 100)) ?? -1, 10) < 1e-6);
check("…none from a drawing with too little to tell (under 6 m of edge lines, or hips only)", houseAxisDeg(drawing([[6, 6, 9, 6, "EAVE"]])) === null && houseAxisDeg(drawing(HIP.filter((l) => l[4] === "HIP"))) === null && houseAxisDeg({ pts: [], lines: [] }) === null);
check("the photo's direction is used when the drawing agrees with it within 5° or has none; else the drawing's own", pickAxis(58.9, -32.5) === 57.5 && pickAxis(null, 12) === 12 && pickAxis(20, 28) === 20 && pickAxis(20, null) === 20 && pickAxis(null, null) === null && pickAxis(1, 89) === 89);

// ── Straight and square ─────────────────────────────────────────────────────────────────────────────────────────────
const noisy = drawing(HIP, 25, jitter), exact = drawing(HIP, 25);
const sq = squareUp(noisy, SQUARE_DEFAULTS, 25);
check("a hip roof placed corner by corner (each up to 16 cm off) leans up to a degree or two", Math.max(...offs(noisy, 25)) > 0.8, offs(noisy, 25).map((v) => +v.toFixed(2)));
check("…held square: every eave and the ridge exactly along the house's directions, every hip at 45° to them (within half a degree: a hip follows its corners)", sq.axisDeg === 25 && sq.held === 9 && offLevel(sq.st, 25) < 0.05 && offDiag(sq.st, 25) < 0.5, offs(sq.st, 25).map((v) => +v.toFixed(3)));
check("…the corners moved the least: none more than it was off, all still within 25 cm of the true roof, the points numbered as before", sq.movedM < 0.3 && far(sq.st, exact) < 0.25 && sq.st.pts.length === noisy.pts.length && sq.st.lines === noisy.lines, { moved: sq.movedM, far: far(sq.st, exact) });
const own = squareUp(noisy);
check("…with no photo direction the drawing's own is used, and the result is as square", own.axisDeg !== null && fold90(own.axisDeg, 25) < 1 && offLevel(own.st, own.axisDeg) < 0.05 && offDiag(own.st, own.axisDeg) < 0.5, own.axisDeg);
// a line keeps its place: the north eave drawn 30 cm out (both its corners), and a hip leaning 6° (the ridge's end drawn 1 m along)
const OUT: L[] = [[6, 5.7, 28, 5.7, "EAVE"], [28, 5.7, 28, 20, "EAVE"], [28, 20, 6, 20, "EAVE"], [6, 20, 6, 5.7, "EAVE"], [14, 13, 21, 13, "RIDGE"], [6, 5.7, 14, 13, "HIP"], [28, 5.7, 21, 13, "HIP"], [28, 20, 21, 13, "HIP"], [6, 20, 14, 13, "HIP"]];
const kept = squareUp(drawing(OUT), SQUARE_DEFAULTS, 0);
const nw = kept.st.pts[0], ridgeW = kept.st.pts[kept.st.lines.find((l) => l.type === "RIDGE")!.a];
check("an edge stays where it was drawn (a hip that leans does not drag it): the eave's corner within 3 cm; it is the ridge's end that gives", Math.hypot(nw.x - 6, nw.y - 5.7) < 0.03 && Math.abs(ridgeW.x - 14) > 0.3 && Math.abs(ridgeW.y - 13) < 0.1, { nw, ridgeW });
check("a drawing with nothing to square by is left as it is", squareUp(drawing(HIP.filter((l) => l[4] === "HIP"), 25, jitter)).held === 0);

// a bowed eave: one edge drawn in three pieces, the middle two corners 20 cm out and in
const BOW: L[] = [[6, 6, 13, 6.2, "EAVE"], [13, 6.2, 21, 5.8, "EAVE"], [21, 5.8, 28, 6, "EAVE"], ...HIP.slice(1)];
const bow = squareUp(drawing(BOW, 25), SQUARE_DEFAULTS, 25);
const bowY = bow.st.lines.slice(0, 3).flatMap((l) => [bow.st.pts[l.a], bow.st.pts[l.b]]);
// in the house's own frame all six ends of the three pieces have one v
const vOf = (p: EditPoint) => { const a = (25 * Math.PI) / 180; return 13 - Math.sin(a) * (p.x - 17) + Math.cos(a) * (p.y - 13); };
check("an eave drawn as a bow of three pieces comes out one straight line (its corners within 2 cm of one line)", Math.max(...bowY.map(vOf)) - Math.min(...bowY.map(vOf)) < 0.02, bowY.map((p) => +vOf(p).toFixed(3)));
const joined = mergeStraight(bow.st);
check("…and the two points that only cut it in pieces are taken out: three pieces, one line", joined.merged === 2 && joined.st.lines.length === BOW.length - 2 && joined.st.lines.filter((l) => l.type === "EAVE").length === 4, { merged: joined.merged, lines: joined.st.lines.length });

// a jog: the south eave steps out 0.9 m for 5 m
const JOG: L[] = [[6, 6, 28, 6, "EAVE"], [28, 6, 28, 20, "EAVE"], [28, 20, 20, 20, "EAVE"], [20, 20, 20, 20.9, "EAVE"], [20, 20.9, 15, 20.9, "EAVE"], [15, 20.9, 15, 20, "EAVE"], [15, 20, 6, 20, "EAVE"], [6, 20, 6, 6, "EAVE"], [13, 13, 21, 13, "RIDGE"], [6, 6, 13, 13, "HIP"], [28, 6, 21, 13, "HIP"], [28, 20, 21, 13, "HIP"], [6, 20, 13, 13, "HIP"]];
const jog = straighten(drawing(JOG, 25, jitter), 25);
const jogLines = jog.st.lines.filter((l) => l.type === "EAVE").map((l) => Math.hypot(jog.st.pts[l.a].x - jog.st.pts[l.b].x, jog.st.pts[l.a].y - jog.st.pts[l.b].y));
check("a jog of the edge stays: its two short sides (0.9 m) and its face (5 m) are still there, square, after everything", jog.st.lines.length === JOG.length && jogLines.filter((v) => Math.abs(v - 0.9) < 0.2).length === 2 && jogLines.some((v) => Math.abs(v - 5) < 0.3) && Math.max(...offs(jog.st, 25)) < 0.3, jogLines.map((v) => +v.toFixed(2)));

// a bay built on a slant: a 30° cut across the north-east corner
const BAY: L[] = [[6, 6, 24, 6, "EAVE"], [24, 6, 28, 8.3, "EAVE"], [28, 8.3, 28, 20, "EAVE"], [28, 20, 6, 20, "EAVE"], [6, 20, 6, 6, "EAVE"], [13, 13, 21, 13, "RIDGE"]];
const bay = squareUp(drawing(BAY, 25, jitter), SQUARE_DEFAULTS, 25);
const cut = bay.st.lines[1], cutDeg = (((Math.atan2(bay.st.pts[cut.b].y - bay.st.pts[cut.a].y, bay.st.pts[cut.b].x - bay.st.pts[cut.a].x) * 180) / Math.PI - 25) % 180 + 180) % 180;
check("a wall built on a slant (30° to the house) keeps its slant; the lines round it are still held", bay.held === 5 && Math.abs(cutDeg - 29.9) < 3, { held: bay.held, cutDeg });
// a short return at a corner, one end a hand's width (20 cm) off: 12° of lean on a 0.95 m piece
const RETURN: L[] = [[6, 6, 28, 6, "EAVE"], [28, 6, 28, 20, "EAVE"], [28, 20, 6, 20, "EAVE"], [6, 20, 5.8, 6.95, "WALL"], [5.8, 6.95, 6, 6, "EAVE"], [5.8, 6.95, 3, 6.95, "EAVE"]];
const ret = squareUp(drawing(RETURN), SQUARE_DEFAULTS, 0);
const retPiece = ret.st.lines[4];
check("a short piece of an edge leaning 12° because one end is a hand's width off is squared with the edge it belongs to; a short 45° cut is not", Math.abs(ret.st.pts[retPiece.a].x - ret.st.pts[retPiece.b].x) < 0.01 && squareUp(drawing([[6, 6, 28, 6, "EAVE"], [28, 6, 28, 20, "EAVE"], [28, 20, 6.9, 20, "EAVE"], [6.9, 20, 6, 19.1, "EAVE"], [6, 19.1, 6, 6, "EAVE"]]), SQUARE_DEFAULTS, 0).st.pts.every((q, i) => Math.hypot(q.x - drawing([[6, 6, 28, 6, "EAVE"], [28, 6, 28, 20, "EAVE"], [28, 20, 6.9, 20, "EAVE"], [6.9, 20, 6, 19.1, "EAVE"], [6, 19.1, 6, 6, "EAVE"]]).pts[i].x, q.y - drawing([[6, 6, 28, 6, "EAVE"], [28, 6, 28, 20, "EAVE"], [28, 20, 6.9, 20, "EAVE"], [6.9, 20, 6, 19.1, "EAVE"], [6, 19.1, 6, 6, "EAVE"]]).pts[i].y) < 0.02), [ret.st.pts[retPiece.a], ret.st.pts[retPiece.b]]);
check("no corner is moved further than 60 cm, however far a line leans", squareUp(drawing([[6, 6, 28, 7.6, "EAVE"], ...HIP.slice(1)], 25), SQUARE_DEFAULTS, 25).movedM <= 0.6 + 1e-9);

// ── Scraps and doubles ──────────────────────────────────────────────────────────────────────────────────────────────
// the lean-to's wall line drawn from the main roof's corner, over the first 1.2 m of the eave's return
const OVER: L[] = [[6, 6, 28, 6, "EAVE"], [28, 6, 28, 7.2, "EAVE"], [28, 6, 28.05, 14, "WALL"], [28.05, 14, 32, 14, "RAKE"], [32, 14, 32, 7.2, "EAVE"], [32, 7.2, 28, 7.2, "RAKE"]];
const over = splitOverlaps(drawing(OVER));
const wall = over.st.lines.find((l) => l.type === "WALL")!;
check("a line drawn over the start of another (two lines leaving one corner on top of each other) starts where the short one ends", over.split === 1 && over.st.lines.length === OVER.length && Math.abs(Math.min(over.st.pts[wall.a].y, over.st.pts[wall.b].y) - 7.2) < 1e-9, over);
check("…two lines leaving a corner at a real angle are both kept", splitOverlaps(drawing(HIP)).split === 0);

// a hip that stops 0.8 m short of its corner, on the eave
const SHORT: L[] = [[6, 6, 28, 6, "EAVE"], [28, 6, 28, 20, "EAVE"], [28, 20, 6.8, 20, "EAVE"], [6.8, 20, 6, 20, "EAVE"], [6, 20, 6, 6, "EAVE"], [13, 13, 21, 13, "RIDGE"], [6, 6, 13, 13, "HIP"], [28, 6, 21, 13, "HIP"], [28, 20, 21, 13, "HIP"], [6.8, 20, 13, 13, "HIP"]];
const fixed = collapseSlivers(drawing(SHORT));
const swHip = fixed.st.lines.filter((l) => l.type === "HIP").find((l) => [fixed.st.pts[l.a], fixed.st.pts[l.b]].some((p) => Math.abs(p.x - 6) < 1e-9 && Math.abs(p.y - 20) < 1e-9));
check("a hip that stopped a step short of its corner (a thin three-cornered scrap beside it) ends at the corner; the eave runs on whole", fixed.collapsed === 1 && !!swHip && fixed.st.lines.length === SHORT.length - 1 && fixed.st.pts.length === 6 && logicProblems(fixed.st).length === 0, { collapsed: fixed.collapsed, lines: fixed.st.lines.length, pts: fixed.st.pts.length });
// a dormer's valley dying into the eave 1.8 m from the corner: a real face beside it
const DORMER: L[] = [[6, 20, 7.8, 20, "EAVE"], [7.8, 20, 28, 20, "EAVE"], [7.8, 20, 10, 17.5, "VALLEY"], [10, 17.5, 12.2, 20, "VALLEY"], [10, 17.5, 10, 20, "RIDGE"]];
check("…a valley that dies into the eave a few feet from the corner, at a wide angle, is a real face and stays", collapseSlivers(drawing(DORMER)).collapsed === 0);
check("…a jog's corners (edge lines, no lone hip) are never taken for scraps", collapseSlivers(drawing(JOG)).collapsed === 0);

// an L: two ridges meet at (20, 13); one valley in from the inside corner, a hip out to the outside corner — and a second hip
const ELL: L[] = [[8, 13, 20, 13, "RIDGE"], [20, 13, 20, 24, "RIDGE"], [20, 13, 14, 19, "VALLEY"], [20, 13, 26, 7, "HIP"], [20, 13, 26, 12, "HIP"], [26, 7, 26, 12, "EAVE"]];
const ell = dropExtraHips(drawing(ELL));
const hips = ell.st.lines.filter((l) => l.type === "HIP");
check("where two ridges meet in an L there is one valley and ONE hip: of two hips drawn, the one straight opposite the valley is kept", ell.dropped === 1 && hips.length === 1 && [ell.st.pts[hips[0].a], ell.st.pts[hips[0].b]].some((p) => Math.abs(p.x - 26) < 1e-9 && Math.abs(p.y - 7) < 1e-9), hips);
check("…a hip roof's end (two hips, one ridge, no valley) keeps both", dropExtraHips(drawing(HIP)).dropped === 0);

check("a point that cuts one straight line in two is taken out — not where another line meets it, where the kinds differ, or at a corner", mergeStraight(drawing([[0, 0, 5, 0, "EAVE"], [5, 0, 9, 0, "EAVE"]])).merged === 1 && mergeStraight(drawing([[0, 0, 5, 0, "EAVE"], [5, 0, 9, 0, "EAVE"], [5, 0, 5, 4, "HIP"]])).merged === 0 && mergeStraight(drawing([[0, 0, 5, 0, "EAVE"], [5, 0, 9, 0, "RAKE"]])).merged === 0 && mergeStraight(drawing([[0, 0, 5, 0, "EAVE"], [5, 0, 5, 4, "EAVE"]])).merged === 0);

// ── What is against a roof's logic ──────────────────────────────────────────────────────────────────────────────────
check("a whole hip roof has nothing against it", logicProblems(drawing(HIP)).length === 0);
const kinds = (s: EditState) => logicProblems(s).map((p) => p.kind).sort().join();
check("a ridge ending in mid-air is a loose end", kinds(drawing([...HIP.filter((l) => l[4] !== "RIDGE"), [13, 13, 18, 13, "RIDGE"]])) === "loose", kinds(drawing([...HIP.filter((l) => l[4] !== "RIDGE"), [13, 13, 18, 13, "RIDGE"]])));
check("an outer edge with an eave missing is open at both corners it left", kinds(drawing(HIP.slice(1))) === "open,open", kinds(drawing(HIP.slice(1))));
check("two lines crossing without a shared point are a crossing; two that only touch at an end are not", kinds(drawing([...HIP, [10, 9, 10, 17, "VALLEY"]])).includes("cross") && !kinds(drawing(HIP)).includes("cross"));

// ── The photo's own direction, and the photo stood square ───────────────────────────────────────────────────────────
const PW = 340, PH = 260, MPP = 0.1;
const tone = (u: number, v: number) => { if (!(u >= 6 && u <= 28 && v >= 6 && v <= 20)) return 119; const d = Math.min(u - 6, 28 - u, v - 6, 20 - v); return d < 0.25 ? 235 : d === v - 6 ? 164 : d === 20 - v ? 138 : d === u - 6 ? 152 : 146; };
const photoOf = (turn: number) => {
  const a = (turn * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a), rgb = new Uint8Array(PW * PH * 3);
  for (let py = 0; py < PH; py++) for (let px = 0; px < PW; px++) {
    let c = 0;
    for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) { const x = (px + (i + 0.5) / 5) * MPP, y = (py + (j + 0.5) / 5) * MPP; c += tone(17 + ca * (x - 17) + sa * (y - 13), 13 - sa * (x - 17) + ca * (y - 13)); }
    const v = Math.round(c / 25); rgb.set([v, v, v], (py * PW + px) * 3);
  }
  return { width: PW, height: PH, rgb };
};
const turns = [0, 7, 12, 17, 22.5, 28, 33, 38, 42, 45, 61, 75];
const errs = turns.map((t) => { const r = photoAxisDeg(photoOf(t)); return r === null ? 99 : fold90(r, t); });
check("the photo's direction is read off its own edges within a third of a degree, at every angle a house can stand", errs.every((e) => e < 0.34), turns.map((t, i) => `${t}°: ${errs[i].toFixed(2)}`));
check("…always as the nearest turn (between -45° and 45°)", (photoAxisDeg(photoOf(75)) ?? 99) < 0 && (photoAxisDeg(photoOf(75)) ?? -99) > -45 && Math.abs(photoAxisDeg(photoOf(0)) ?? 99) < 0.34);
const flat = { width: 120, height: 90, rgb: new Uint8Array(120 * 90 * 3).fill(120) };
const noise = { width: 200, height: 160, rgb: new Uint8Array(200 * 160 * 3) };
for (let i = 0, s = 7; i < 200 * 160; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; const v = 60 + (s % 140); noise.rgb.set([v, v, v], i * 3); }
check("…none when nothing stands out: a plain picture, leaves pointing every way, a picture too small", photoAxisDeg(flat) === null && photoAxisDeg(noise) === null && photoAxisDeg({ width: 8, height: 8, rgb: new Uint8Array(192) }) === null, [photoAxisDeg(flat), photoAxisDeg(noise)]);

const photo = photoOf(28), fr = uprightFrame(photo, 28, 1500);
check("the photo turned by its direction is shown whole, its long side as asked", Math.max(fr.width, fr.height) === 1500 && fr.turnDeg === 28 && fr.width > 1400 && fr.height > 1300, [fr.width, fr.height]);
const corners: Array<[number, number]> = [[0, 0], [PW, 0], [0, PH], [PW, PH]];
check("…every corner of the photo is inside it", corners.every(([x, y]) => { const q = fr.toPicture(x, y); return q.x > -1e-6 && q.y > -1e-6 && q.x < fr.width + 1 && q.y < fr.height + 1; }));
const there = fr.toPicture(123.4, 56.7), againBack = fr.toPhoto(there.x, there.y);
check("…a place goes there and back to the same pixel", Math.hypot(againBack.x - 123.4, againBack.y - 56.7) < 1e-9);
// the house's north eave (v = 6) from u = 8 to 26, in the turned picture: level; and the picture there shows the pale fascia
const lotPt = (u: number, v: number) => { const a = (28 * Math.PI) / 180; return { x: (17 + Math.cos(a) * (u - 17) - Math.sin(a) * (v - 13)) / MPP, y: (13 + Math.sin(a) * (u - 17) + Math.cos(a) * (v - 13)) / MPP }; };
const e1 = lotPt(8, 6.12), e2 = lotPt(26, 6.12), q1 = fr.toPicture(e1.x, e1.y), q2 = fr.toPicture(e2.x, e2.y);
const shot = fr.render(0, 0, fr.width, fr.height, fr.width, fr.height);
const lumAt = (x: number, y: number) => shot.data[(Math.round(y) * shot.width + Math.round(x)) * 3];
const along = [0.1, 0.3, 0.5, 0.7, 0.9].map((t) => lumAt(q1.x + (q2.x - q1.x) * t, q1.y));
check("…in it the house stands square: its eave is one level row of pale fascia", Math.abs(q1.y - q2.y) < 0.01 && along.every((v) => v > 200), { dy: q1.y - q2.y, along });
check("…what the turn leaves empty is a flat dark grey", lumAt(2, 2) === 58 && lumAt(fr.width - 3, fr.height - 3) === 58);
const part = fr.render(q1.x - 20, q1.y - 20, 40, 40, 80, 80);
check("…a part of it can be drawn enlarged (a close-up): the fascia runs level across its middle", part.width === 80 && part.height === 80 && part.data[(40 * 80 + 40) * 3] > 200 && part.data[(4 * 80 + 40) * 3] < 140, [part.data[(40 * 80 + 40) * 3], part.data[(4 * 80 + 40) * 3]]);
check("…a photo not turned comes out as it is", (() => { const f0 = uprightFrame(photo, 0, PW); const s0 = f0.render(0, 0, f0.width, f0.height, f0.width, f0.height); return f0.width === PW && f0.height === PH && s0.data.every((v, i) => Math.abs(v - photo.rgb[i]) <= 1); })());

// ── Each edge on its own line ───────────────────────────────────────────────────────────────────────────────────────
// the same house photographed with the sun low in the south-east: a dark band of shadow 1.1 m wide on the ground along
// its north side, beside the pale fascia; and a pale flat deck against its west wall (no fascia to tell from)
const shade = (u: number, v: number) => { const t = tone(u, v); if (t !== 119) return t; if (u >= 5 && u <= 28 && v >= 4.9 && v < 6) return 28; if (u >= 3 && u < 6 && v >= 8 && v <= 18) return 232; return 119; };
const shot28 = (() => {
  const a = (28 * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a), rgb = new Uint8Array(PW * PH * 3);
  for (let py = 0; py < PH; py++) for (let px = 0; px < PW; px++) {
    let c = 0;
    for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) { const x = (px + (i + 0.5) / 5) * MPP, y = (py + (j + 0.5) / 5) * MPP; c += shade(17 + ca * (x - 17) + sa * (y - 13), 13 - sa * (x - 17) + ca * (y - 13)); }
    const v = Math.round(c / 25); rgb.set([v, v, v], (py * PW + px) * 3);
  }
  return { width: PW, height: PH, rgb, mPerPx: MPP };
})();
const m = (u: number, v: number): EditPoint => { const a = (28 * Math.PI) / 180; return { x: 17 + Math.cos(a) * (u - 17) - Math.sin(a) * (v - 13), y: 13 + Math.sin(a) * (u - 17) + Math.cos(a) * (v - 13) }; };
// the house's own v of a place (the fascia's middle is v = 6.125 on the north side)
const vOf28 = (p: EditPoint) => 13 - Math.sin((28 * Math.PI) / 180) * (p.x - 17) + Math.cos((28 * Math.PI) / 180) * (p.y - 13);
const uOf28 = (p: EditPoint) => 17 + Math.cos((28 * Math.PI) / 180) * (p.x - 17) + Math.sin((28 * Math.PI) / 180) * (p.y - 13);
const inShade = paleLineOffset(shot28, m(6, 5.45), m(28, 5.45));
check("an eave drawn on the shadow beside the roof, 65 cm out: its own pale fascia line is found across it, to 6 cm", inShade !== null && Math.abs(Math.abs(inShade) - 0.675) < 0.06, inShade);
check("…an eave already on its fascia is left there (to 5 cm); one drawn the other way out, 50 cm onto the roof, is found too", Math.abs(paleLineOffset(shot28, m(6, 6.125), m(28, 6.125)) ?? 9) < 0.05 && Math.abs(Math.abs(paleLineOffset(shot28, m(6, 6.6), m(28, 6.6)) ?? 9) - 0.475) < 0.06, [paleLineOffset(shot28, m(6, 6.125), m(28, 6.125)), paleLineOffset(shot28, m(6, 6.6), m(28, 6.6))]);
check("…no line is made up: a line out on the lawn, one too far from any edge, one along the pale deck's edge, a short one", paleLineOffset(shot28, m(8, 23), m(26, 23)) === null && paleLineOffset(shot28, m(6, 4.6), m(28, 4.6)) === null && paleLineOffset(shot28, m(3, 8), m(3, 18)) === null && paleLineOffset(shot28, m(6, 5.6), m(7.2, 5.6)) === null, [paleLineOffset(shot28, m(8, 23), m(26, 23)), paleLineOffset(shot28, m(6, 4.6), m(28, 4.6)), paleLineOffset(shot28, m(3, 8), m(3, 18))]);
// the whole roof, its north eave on the shadow and its east eave 40 cm out, every corner a little off
const SHADOW: L[] = [[6, 5.45, 28.4, 5.45, "EAVE"], [28.4, 5.45, 28.4, 20, "EAVE"], [28.4, 20, 6, 20, "EAVE"], [6, 20, 6, 5.45, "EAVE"], [13, 13, 21, 13, "RIDGE"], [6, 5.45, 13, 13, "HIP"], [28.4, 5.45, 21, 13, "HIP"], [28.4, 20, 21, 13, "HIP"], [6, 20, 13, 13, "HIP"]];
const drawnShadow = drawing(SHADOW, 28, (i) => { const [dx, dy] = jitter(i); return [dx * 0.5, dy * 0.5]; });
const snap = snapEdges(drawnShadow, shot28);
check("on the whole drawing: the three eaves with a fascia to tell by are found on the photo and their ends handed on to be held there; the west eave, along the pale deck, is not", snap.snapped === 3 && snap.pins.length === 6 && snap.movedM > 0.5 && snap.movedM < 0.85, { snapped: snap.snapped, pins: snap.pins.length, moved: snap.movedM });
const onPhoto = straighten(drawnShadow, photoAxisDeg(shot28), shot28);
const cornerNW = onPhoto.st.pts[0], cornerNE = onPhoto.st.pts[1];
check("…made straight and square with the photo: the north eave is on the fascia's middle (not on the shadow), the east eave on its own, to 7 cm; the west eave where it was drawn; every line square", onPhoto.onPhoto === 3 && Math.abs(vOf28(cornerNW) - 6.125) < 0.07 && Math.abs(vOf28(cornerNE) - 6.125) < 0.07 && Math.abs(uOf28(cornerNE) - 27.875) < 0.07 && Math.abs(uOf28(cornerNW) - 6) < 0.12 && offLevel(onPhoto.st, 28) < 0.35 && offDiag(onPhoto.st, 28) < 0.8, { nw: [uOf28(cornerNW), vOf28(cornerNW)], ne: [uOf28(cornerNE), vOf28(cornerNE)], level: offLevel(onPhoto.st, 28), diag: offDiag(onPhoto.st, 28) });
const ridgeEnds = onPhoto.st.lines.filter((l) => l.type === "RIDGE").flatMap((l) => [onPhoto.st.pts[l.a], onPhoto.st.pts[l.b]]);
check("…and the ridge followed its hips: it lies on the middle between the two long eaves as found", ridgeEnds.every((p) => Math.abs(vOf28(p) - 13) < 0.2), ridgeEnds.map((p) => +vOf28(p).toFixed(2)));
const withoutPhoto = straighten(drawnShadow, 28);
check("…without a photo nothing is moved onto anything: the eave stays where it was drawn, straight", withoutPhoto.onPhoto === 0 && Math.abs(vOf28(withoutPhoto.st.pts[0]) - 5.45) < 0.1);
// a line found is set through the place it was found at, however its own direction leaned: an eave drawn 3° off
const lean = drawing([[6, 6.1, 28, 7.25, "EAVE"], [28, 7.25, 28, 20, "EAVE"], [28, 20, 6, 20, "EAVE"], [6, 20, 6, 6.1, "EAVE"]]);
const leanPins = [{ point: 0, nx: 0, ny: 1, x: 17, y: 6.125 }, { point: 1, nx: 0, ny: 1, x: 17, y: 6.125 }].map((q) => { const r = (3 * Math.PI) / 180; return { ...q, nx: -Math.sin(r), ny: Math.cos(r) }; });
const leaned = squareUp(lean, { ...SQUARE_DEFAULTS, maxMoveM: 2 }, 0, leanPins);
check("a place found on the photo holds the line through that place along the house's direction, though the line was drawn leaning 3°", Math.abs(leaned.st.pts[0].y - 6.125) < 0.03 && Math.abs(leaned.st.pts[1].y - 6.125) < 0.03, [leaned.st.pts[0], leaned.st.pts[1]]);

// a lower hip roof (6–20 × 6–20) wrapping a higher block whose wall corner is at (14, 12): its north-west hip drawn to that corner
const WRAP: L[] = [[6, 6, 20, 6, "EAVE"], [6, 6, 6, 20, "EAVE"], [14, 12, 20, 12, "WALL"], [14, 12, 14, 20, "WALL"], [6, 6, 14, 12, "HIP"]];
const slid = slideHips(drawing(WRAP), 0);
const hipEnd = slid.st.lines.find((l) => l.type === "HIP")!;
check("a lower roof's hip drawn to the higher roof's corner (leaning 8° off the diagonal) is run at 45° from its outer corner and ends on the wall line where that takes it — the wall line gets a point there", slid.slid === 1 && [slid.st.pts[hipEnd.a], slid.st.pts[hipEnd.b]].some((p) => Math.abs(p.x - 14) < 1e-9 && Math.abs(p.y - 14) < 1e-9) && slid.st.lines.filter((l) => l.type === "WALL").length === 3 && logicProblems(slid.st).filter((p) => p.kind === "cross").length === 0, slid.st.pts);
check("…a hip already at 45°, a hip between two free corners, and one whose 45° meets no wall line near the corner are left alone", slideHips(drawing([[6, 6, 20, 6, "EAVE"], [6, 6, 6, 20, "EAVE"], [12, 12, 20, 12, "WALL"], [12, 12, 12, 20, "WALL"], [6, 6, 12, 12, "HIP"]]), 0).slid === 0 && slideHips(drawing(HIP), 0).slid === 0 && slideHips(drawing([[6, 6, 20, 6, "EAVE"], [6, 6, 6, 20, "EAVE"], [14, 10.5, 20, 10.5, "WALL"], [14, 10.5, 14, 11.5, "WALL"], [6, 6, 14, 10.5, "HIP"]]), 0).slid === 0);

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
