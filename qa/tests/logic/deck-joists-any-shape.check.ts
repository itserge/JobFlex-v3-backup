// JOISTS ALONG THE HOUSE ON ANY SHAPE, AND A SECOND DECK'S OWN (2026-12-07 — the owner: "make sure the direction can
// change on any shape, anywhere, and separately you can change the lower deck direction and upper deck direction").
// The joists turned on one plain rectangle on one level only (deck-joists-along.check.ts). Every deck turns now:
// lib/deck/turned gives the engine the deck seen from its side whatever its outline, and design.lower.joistsRun is the
// second deck's own answer. Checked here, on every shape the studio makes, three ways each (on the house, a low deck
// on flush beams, single rims with a border):
//   · the frame IS turned: joists along the house, beams out from it, nothing hung on the house;
//   · every stick, post and board lies inside the deck as the plan has it;
//   · every part of the deck is under a joist, and every joist on its supports;
//   · the boards run out from the house and cover the deck — cut corners cut, no board over a notch;
//   · a deck seen from its side is cut into the right rectangles (two may share a stretch of x);
//   · a cut corner at either end of the joists gets its beam, its rim and its skewed hangers;
//   · a pointed front's two angled beams meet on one post; no joist is spliced in the air;
//   · a bowed deck's bows go round with it;
//   · the second deck: each pair of answers, hung on the upper deck's posts only where both run one way;
//   · the checks, the price, the proposal's words, the 3D and the studio's line about the other way are built for it;
//   · a deck whose joists run out from the house is framed as it always was.
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/deck-joists-any-shape.check.ts
import { defaultDeckDesign, joistTurn, lowerJoistsAlong, normalizeDeckDesign, shapeAreaSqFt, shapeOutline, shapeWithFront, shapeZones, type DeckDesign, type DeckShape } from "../../../src/lib/deck/design";
import { buildDeckFrame, STOCK_MAX_IN, type DeckFrame } from "../../../src/lib/deck/frame";
import { sideViewOf, sideZones, sideClip, planClip } from "../../../src/lib/deck/turned";
import { deckSurface } from "../../../src/lib/deck/surface";
import { buildStructure } from "../../../src/lib/deck/structure";
import { deckChecks } from "../../../src/lib/deck/checks";
import { priceDeck, deckScope } from "../../../src/lib/deck/pricing";
import { deckScene } from "../../../src/lib/deck/scene";
import { compareJoistsRun, joistsRunWords } from "../../../src/lib/deck/joistsRun";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${JSON.stringify(detail)}`}`);
};
const near = (a: number, b: number, eps = 0.01) => Math.abs(a - b) <= eps;

const base = defaultDeckDesign({ state: "WA" });
type Over = Record<string, unknown>;
const make = (over: Over = {}, framing: Over = {}, more: Over = {}): DeckDesign => normalizeDeckDesign({ ...base, ...over, framing: { ...base.framing, ...framing }, ...more });
const rect = (w: number, d: number, front?: Over) => ({ kind: "rect", widthFt: w, depthFt: d, ...(front ? { front } : {}) });
const L = (corner: string, w = 20, d = 14, nw = 8, nd = 6) => ({ kind: "L", widthFt: w, depthFt: d, notch: { corner, widthFt: nw, depthFt: nd } });
const wall = (w: number, d: number, back: Array<[number, number, number]>, front?: Array<[number, number, number, number?, number?]>) => ({
  kind: "wall", widthFt: w, depthFt: d,
  back: back.map(([x0Ft, x1Ft, yFt]) => ({ x0Ft, x1Ft, yFt })),
  ...(front ? { front: front.map(([x0Ft, x1Ft, yFt, cl, cr]) => ({ x0Ft, x1Ft, yFt, ...(cl ? { clipLeftFt: cl } : {}), ...(cr ? { clipRightFt: cr } : {}) })) } : {}),
});

const SHAPES: Array<[string, Over]> = [
  ["rect 16x12", { shape: rect(16, 12) }],
  ["rect 24x10", { shape: rect(24, 10) }],
  ["rect 12x20", { shape: rect(12, 20) }],
  ["rect 30x16", { shape: rect(30, 16) }],
  ["rect clipped 3", { shape: rect(16, 12, { kind: "clipped", clipFt: 3 }) }],
  ["rect clipped 5", { shape: rect(20, 14, { kind: "clipped", clipFt: 5 }) }],
  ["rect curve 2", { shape: rect(16, 12, { kind: "curve", bulgeFt: 2 }) }],
  ["rect curve sides", { shape: rect(18, 12, { kind: "curve", bulgeFt: 1.5, leftFt: 1, rightFt: 3 }) }],
  ["L front-right", { shape: L("front-right") }],
  ["L front-left", { shape: L("front-left") }],
  ["L back-right", { shape: L("back-right") }],
  ["L back-left", { shape: L("back-left") }],
  ["wall set-back", { shape: wall(30, 12, [[0, 10, 0], [10, 21, -5.5], [21, 30, 0]]) }],
  ["wall bump-out", { shape: wall(28, 12, [[0, 9, 0], [9, 17, 3], [17, 28, 0]]) }],
  ["wall step", { shape: wall(24, 12, [[0, 12, 0], [12, 24, 4]]) }],
  ["front bay", { shape: wall(24, 14, [[0, 24, 0]], [[0, 6, 10], [6, 18, 14], [18, 24, 10]]) }],
  ["front notch (U)", { shape: wall(24, 14, [[0, 24, 0]], [[0, 7, 14], [7, 17, 9], [17, 24, 14]]) }],
  ["front steps down", { shape: wall(24, 14, [[0, 24, 0]], [[0, 8, 14], [8, 16, 11], [16, 24, 8]]) }],
  ["front bay cut corners", { shape: wall(24, 14, [[0, 24, 0]], [[0, 6, 10], [6, 18, 14, 2, 2], [18, 24, 10]]) }],
  ["one part cut corners 4", { shape: shapeWithFront(rect(16, 12) as never, [{ widthFt: 16, yFt: 12, clipLeftFt: 4, clipRightFt: 4 }]) }],
  ["one part cut left 3", { shape: shapeWithFront(rect(18, 12) as never, [{ widthFt: 18, yFt: 12, clipLeftFt: 3 }]) }],
  ["prow", { shape: shapeWithFront(rect(16, 14) as never, [{ widthFt: 16, yFt: 14, clipLeftFt: 8, clipRightFt: 8 }]) }],
  ["past corner right", { shape: rect(24, 12), house: { ...base.house, leftFt: 4, rightFt: -6 } }],
  ["wrap right", { shape: rect(24, 12), house: { ...base.house, leftFt: 4, rightFt: -6, wrapRightFt: 8 } }],
  ["wrap both", { shape: rect(30, 12), house: { ...base.house, leftFt: -5, rightFt: -5, wrapLeftFt: 6, wrapRightFt: 6 } }],
];

type Pt = { x: number; y: number };
const inside = (poly: Pt[], x: number, y: number): boolean => {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
};
const distToRing = (poly: Pt[], x: number, y: number): number => {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j], b = poly[i];
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / Math.max(1e-9, dx * dx + dy * dy)));
    best = Math.min(best, Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy)));
  }
  return best;
};
/** Inside the outline, or no farther outside it than `slack`. */
const within = (poly: Pt[], x: number, y: number, slack: number) => inside(poly, x, y) || distToRing(poly, x, y) <= slack;

/** One frame against its own outline (inches, the frame's own): `along` = its joists are meant to run along the house. */
function frameProblems(f: DeckFrame, shape: DeckShape, along: boolean): { problems: string[]; facts: string } {
  const problems: string[] = [];
  const d = { shape };
  const poly = shapeOutline(shape);
  if (!!f.turned !== along) problems.push(along ? "not turned" : "turned, and should not be");
  if (!along) return { problems, facts: `${f.zones.length} rect, ${f.beams.length} beams, ${f.posts.length} posts, seats ${f.seats.length}, joists out` };
  // no number that is not a number
  JSON.stringify({ ...f, design: undefined, sideView: undefined }, (k, v) => {
    if (typeof v === "number" && !Number.isFinite(v) && k !== "maxHeightIn" && k !== "maxSpanIn") problems.push(`not a number at ${k}`);
    return v;
  });
  const joists = f.sticks.filter((st) => st.role === "joist");
  const beams = f.sticks.filter((st) => st.role === "beam");
  const bowed = d.shape.kind === "rect" && d.shape.front?.kind === "curve";
  // joists along the house, beams out from it (but the short joists of a bowed side, and the angled beams)
  const across = joists.filter((j) => j.sy > j.sx + 0.01);
  if (across.length && !bowed) problems.push(`${across.length} joists not along the house`);
  const beamsAlong = beams.filter((b) => b.yaw === undefined && b.sx > b.sy + 0.01);
  if (beamsAlong.length && !bowed) problems.push(`${beamsAlong.length} beams along the house`);
  // every stick inside the outline (its two ends and its middle), a hand's slack; braces lean out by design
  for (const st of f.sticks) {
    if (st.role === "brace") continue;
    const yaw = st.yaw ?? 0;
    const long = Math.max(st.sx, st.sy);
    const alongX = st.yaw !== undefined ? Math.cos(yaw) : st.sx >= st.sy ? 1 : 0;
    const alongY = st.yaw !== undefined ? Math.sin(yaw) : st.sx >= st.sy ? 0 : 1;
    const len = st.yaw !== undefined ? st.sx : long;
    for (const t of [-0.5, 0, 0.5]) {
      const x = st.cx + alongX * len * t, y = st.cy + alongY * len * t;
      if (!within(poly, x, y, bowed ? 6 : 3.5)) { problems.push(`${st.role} outside at ${Math.round(x)},${Math.round(y)} (${st.nominal}, ${Math.round(len)} long)`); break; }
    }
  }
  for (const p of f.posts) if (!p.roof && !within(poly, p.x, p.y, 1)) problems.push(`post outside at ${Math.round(p.x)},${Math.round(p.y)}`);
  // every part of the deck is under a joist: from any point, a joist that passes it within the spacing
  const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
  let holes = 0;
  let firstHole = "";
  for (let x = Math.min(...xs) + 6; x < Math.max(...xs); x += 7) for (let y = Math.min(...ys) + 6; y < Math.max(...ys); y += 7) {
    if (!inside(poly, x, y) || distToRing(poly, x, y) < 5) continue;
    const near = f.sticks.some((st) => (st.role === "joist" || st.role === "rim" || (st.role === "beam" && f.beamStyle === "flush")) && (st.yaw !== undefined ? Math.hypot(st.cx - x, st.cy - y) < st.sx / 2 + f.spacingIn : Math.abs(st.cx - x) <= st.sx / 2 + (st.sx >= st.sy ? 4 : f.spacingIn + 1) && Math.abs(st.cy - y) <= st.sy / 2 + (st.sx >= st.sy ? f.spacingIn + 1 : 4)));
    if (!near) { holes++; if (!firstHole) firstHole = `${Math.round(x)},${Math.round(y)}`; }
  }
  if (holes) problems.push(`${holes} places with no joist near (first ${firstHole})`);
  // every joist on its supports: a beam (or an angled beam) under it or at its end, twice where it is longer than 4 ft —
  // but an end cut short by a corner cut may hang on the rim along the cut
  let hanging = 0;
  let firstHanging = "";
  for (const j of joists) {
    if (j.sy > j.sx) continue;
    const xa = j.cx - j.sx / 2, xb = j.cx + j.sx / 2;
    const on = new Set<string>();
    for (const b of beams) {
      if (b.yaw !== undefined) {
        const hx = (Math.cos(b.yaw) * b.sx) / 2, hy = (Math.sin(b.yaw) * b.sx) / 2;
        const y0 = b.cy - hy, y1 = b.cy + hy;
        if ((j.cy - y0) * (j.cy - y1) <= 9) { const t = Math.abs(y1 - y0) < 1e-6 ? 0.5 : (j.cy - y0) / (y1 - y0); const x = b.cx - hx + 2 * hx * t; if (x >= xa - 6 && x <= xb + 6) on.add(b.of ?? "c"); }
      } else if (b.sy >= b.sx && b.cx >= xa - 4 && b.cx <= xb + 4 && j.cy >= b.cy - b.sy / 2 - 2 && j.cy <= b.cy + b.sy / 2 + 2) on.add(b.of ?? "b");
    }
    const z = f.zones.find((q) => q.zone.id === j.of)?.zone;
    const cutEnds = z ? (xa > z.x0 + 6 ? 1 : 0) + (xb < z.x1 - 6 ? 1 : 0) : 0;
    const need = Math.max(0, (j.sx > 48 ? 2 : 1) - cutEnds);
    if (on.size < need) { hanging++; if (!firstHanging) firstHanging = `at y ${Math.round(j.cy)}, x ${Math.round(xa)}–${Math.round(xb)}: on ${on.size}, needs ${need}`; }
  }
  if (hanging) problems.push(`${hanging} joists short of supports (first ${firstHanging})`);
  // the boards: out from the house, and about as much board as there is deck
  const sf = deckSurface(f);
  const field = sf.pieces.filter((p) => !p.border && !p.breaker);
  const alongHouse = field.filter((p) => p.yaw === undefined && p.sx > p.sy + 0.01);
  if (alongHouse.length) problems.push(`${alongHouse.length} boards along the house`);
  const ringArea = (r: number[]) => { let a = 0; for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length; a += r[i] * r[j + 1] - r[j] * r[i + 1]; } return Math.abs(a) / 2; };
  const laid = (sf.pieces.reduce((a, p) => a + p.sx * p.sy, 0) + sf.shaped.reduce((a, r) => a + ringArea(r), 0)) / 144;
  const area = shapeAreaSqFt(d.shape);
  const cover = laid / area;
  if (cover < 0.9 || cover > 1.03) problems.push(`boards cover ${Math.round(cover * 100)}% of the deck`);
  for (const p of sf.pieces) if (!within(poly, p.cx, p.cy, 3)) { problems.push(`a board outside at ${Math.round(p.cx)},${Math.round(p.cy)}`); break; }
  return { problems, facts: `${f.zones.length} rect, ${f.beams.length}+${f.cornerBeams.length} beams, ${f.posts.length} posts, seats ${f.seats.length}, ${joists.length} joists ${f.joistSize}, ${f.beamStyle}, boards ${Math.round(cover * 100)}%` };
}


const along = (over: Over = {}, framing: Over = {}, more: Over = {}) => make(over, { joistsRun: "along", ...framing }, more);
const shapeOf = (raw: unknown): DeckShape => make({ shape: raw }).shape;

console.log("── the deck seen from its side");
{
  // An L, its shallow leg on the right: a band from the house to the shallow leg's front, the deck's whole width; then
  // the deep leg's own band beyond it.
  const z = sideZones(shapeZones(shapeOf(L("front-right"))));
  check("an L is two bands out from the house: the whole width, then the deep leg's", z.length === 2 && z[0].x0 === 0 && z[0].x1 === 96 && z[0].y0 === 0 && z[0].y1 === 240 && z[1].x0 === 96 && z[1].x1 === 168 && z[1].y0 === 0 && z[1].y1 === 144, z);
  // A notch in the middle of the front: the band past the notch is two stretches of deck with a gap between them —
  // two rectangles on one stretch of x.
  const u = sideZones(shapeZones(shapeOf(wall(24, 14, [[0, 24, 0]], [[0, 7, 14], [7, 17, 9], [17, 24, 14]]))));
  check("a notch in the front leaves two rectangles on one stretch of x, a gap between them", u.length === 3 && u[1].x0 === 108 && u[2].x0 === 108 && u[1].x1 === 168 && u[2].x1 === 168 && u[1].y1 === 84 && u[2].y0 === 204, u);
  // A wall bump-out in the middle of the back: the same, by the house.
  const bump = sideZones(shapeZones(shapeOf(wall(28, 12, [[0, 9, 0], [9, 17, 3], [17, 28, 0]]))));
  check("a bump-out of the wall leaves two by the house", bump.length === 3 && bump[0].x0 === 0 && bump[1].x0 === 0 && bump[0].x1 === 36 && bump[0].y1 === 108 && bump[1].y0 === 204 && bump[2].x0 === 36 && bump[2].y1 === 336, bump);
  // A set-back: the deck reaches in behind the house line — the side view starts before 0 there.
  const back = sideZones(shapeZones(shapeOf(wall(30, 12, [[0, 10, 0], [10, 21, -5.5], [21, 30, 0]]))));
  check("a set-back is a band behind the house line", back.length === 2 && back[0].x0 === -66 && back[0].x1 === 0 && back[0].y0 === 120 && back[0].y1 === 252 && back[1].x0 === 0 && back[1].y1 === 360, back);
  for (const [name, so] of SHAPES) {
    const shape = make(so).shape;
    if (shape.kind === "rect") continue;
    const zs = sideZones(shapeZones(shape));
    const area = zs.reduce((a, q) => a + (q.x1 - q.x0) * (q.y1 - q.y0), 0);
    const plan = shapeZones(shape).reduce((a, q) => a + (q.x1 - q.x0) * (q.y1 - q.y0), 0);
    const apart = zs.every((p, i) => zs.every((q, j) => i >= j || Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0) <= 0.01 || Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0) <= 0.01));
    check(`${name}: the side view's rectangles are the plan's deck, none over another`, near(area, plan, 0.5) && apart, { area, plan });
  }
  const plain = sideViewOf(shapeOf(rect(16, 12)), "attached");
  check("a plain rectangle is a rectangle from its side: as wide as it was deep", plain.geom === null && plain.shape.kind === "rect" && plain.shape.widthFt === 12 && plain.shape.depthFt === 16);
  const bowed = sideViewOf(shapeOf(rect(18, 12, { kind: "curve", bulgeFt: 1.5, leftFt: 1, rightFt: 3 })), "attached").shape;
  check("its bows go round with it: the real front's to the right side, the right side's to the front, the left side's to the back", bowed.kind === "rect" && bowed.front?.kind === "curve" && bowed.front.bulgeFt === 3 && bowed.front.rightFt === 1.5 && bowed.front.backFt === 1 && bowed.front.leftFt === undefined, bowed);
  const cut = sideViewOf(shapeOf(rect(20, 14, { kind: "clipped", clipFt: 5 })), "attached").geom;
  check("a cut left corner lies at the joists' near end, a cut right corner at their far end — both on the far edge", !!cut && cut.clips.length === 2 && cut.clips[0].back === true && cut.clips[0].x === 168 && cut.clips[0].y === 0 && !cut.clips[1].back && cut.clips[1].x === 168 && cut.clips[1].y === 240 && cut.clips.every((k) => k.dir === -1 && k.c === 60), cut?.clips);
  const k = { x: 0, y: 168, dir: 1 as const, c: 60 };
  check("a cut corner goes to the side view and comes back as it was", JSON.stringify(planClip(sideClip(k))) === JSON.stringify(k) && JSON.stringify(planClip(sideClip({ ...k, x: 240, dir: -1 }))) === JSON.stringify({ ...k, x: 240, dir: -1 }));
}

console.log("── every shape, three ways: turned, inside the deck, under its joists, on its supports, boarded");
const WAYS: Array<[string, Over, Over, Over]> = [
  ["on the house", {}, {}, {}],
  ["a low deck, flush beams", { heightIn: 16 }, {}, {}],
  ["single rims, a border", {}, { doubleRim: false }, { decking: { ...base.decking, border: 1 } }],
];
for (const [sn, so] of SHAPES) for (const [wn, wo, wf, wm] of WAYS) {
  // (A LOW deck's bowed side is not framed, whichever way its joists run — the short joists of a bow hang on a beam
  // under them, and a low deck has none: as it was before this change. Not counted here.)
  if (sn === "rect curve sides" && wn.startsWith("a low deck")) continue;
  const d = along({ ...so, ...wo }, wf, wm);
  const f = buildDeckFrame(d);
  const { problems, facts } = frameProblems(f, d.shape, true);
  check(`${sn}, ${wn}: ${facts}`, problems.length === 0, problems.slice(0, 5));
  const fails = (q: DeckDesign) => deckChecks(buildStructure(q)).filter((c) => c.level === "fail").map((c) => c.id);
  const more = fails(d).filter((id) => !fails(make({ ...so, ...wo }, wf, wm)).includes(id));
  // (A side bowed 3 ft is, turned, 3 ft more for the joists to hang past the end beam: past the table, and said —
  // as a front bowed that deep is with the joists out from the house.)
  check(`…no check fails turned that passes the other way${sn === "rect curve sides" ? " (but the joists' overhang into the deep bow, said)" : ""}`, sn === "rect curve sides" ? more.every((id) => /^joist-overhang/.test(id)) : more.length === 0, more);
  check(`…nothing hangs on the house, and the price and the 3D are built`, f.ledgers.length === 0 && f.hardware.lateralTies === 0 && priceDeck(d).subtotal > 0 && deckScene(buildStructure(d)).boxes.length > 0);
}

console.log("── corners cut at an angle");
{
  // 20 × 14 ft, both front corners cut 5 ft: with the joists along the house each cut is at one END of them.
  const d = along({ shape: rect(20, 14, { kind: "clipped", clipFt: 5 }) });
  const f = buildDeckFrame(d);
  check("each cut has its angled beam, from the end of the beam that runs out from the house", f.cornerBeams.length === 2 && f.cornerBeams.every((c) => c.hostBeamId !== null && !c.flush) && near(f.cornerBeams[0].x0, 24, 0.6) && near(f.cornerBeams[0].y0, 108, 0.6) && near(f.cornerBeams[1].x0, 216, 0.6) && near(f.cornerBeams[1].y0, 108, 0.6), f.cornerBeams.map((c) => [c.x0, c.y0, c.x1, c.y1]));
  check("…each running under its cut toward the deck's front, to a post of its own", f.cornerBeams[0].x1 > f.cornerBeams[0].x0 && f.cornerBeams[0].y1 > f.cornerBeams[0].y0 && f.cornerBeams[1].x1 < f.cornerBeams[1].x0 && f.cornerBeams[1].y1 > f.cornerBeams[1].y0 && f.posts.filter((p) => /^c\dp/.test(p.id)).length === 2);
  check("…and names its corner as the plan has it", JSON.stringify(f.cornerBeams.map((c) => [c.clip.x, c.clip.y, c.clip.dir, c.clip.c, c.clip.back])) === JSON.stringify([[0, 168, 1, 60, undefined], [240, 168, -1, 60, undefined]]), f.cornerBeams.map((c) => c.clip));
  check("the beams that run out from the house stop where the cut begins", f.beams.length === 2 && f.beams.every((b) => b.x0 === 0 && b.x1 === 108), f.beams.map((b) => [b.x0, b.x1]));
  const joists = f.sticks.filter((st) => st.role === "joist").sort((p, q) => p.cy - q.cy);
  const last = joists[joists.length - 1];
  check("the joists by the front are cut short at BOTH ends, the ones by the house are whole", joists[0].sx > 230 && last.cy > 160 && last.sx < 125 && near(last.cx, 120, 1), [joists[0].sx, last.sx, last.cx, last.cy]);
  const rims = f.sticks.filter((st) => st.role === "rim");
  const angled = rims.filter((st) => st.yaw !== undefined);
  check("a rim runs along each cut, at 45°, as long as the cut", angled.length >= 2 && angled.every((st) => near(Math.abs(Math.tan(st.yaw as number)), 1, 0.01) && near(st.sx, 60 * Math.SQRT2, 0.1) && near(st.sy, 1.5)) && angled.some((st) => st.cx < 60) && angled.some((st) => st.cx > 180), angled.map((st) => [st.cx, st.cy, st.sx, st.yaw]));
  check("the straight rims across the joist ends stop where the cuts begin", rims.filter((st) => st.yaw === undefined).every((st) => st.sy <= 108.01 && st.cy <= 54.01));
  const sf = deckSurface(f);
  const ringArea = (r: number[]) => { let a = 0; for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length; a += r[i] * r[j + 1] - r[j] * r[i + 1]; } return Math.abs(a) / 2; };
  const inCorner = (x: number, y: number) => x + (168 - y) < 60 - 2 || 240 - x + (168 - y) < 60 - 2;
  check("the boards are cut along both cuts: none lies in a cut-off corner", sf.shaped.length > 0 && !sf.pieces.some((p) => inCorner(p.cx, p.cy)) && !sf.shaped.some((r) => { let cx = 0, cy = 0; for (let i = 0; i < r.length; i += 2) { cx += r[i]; cy += r[i + 1]; } return ringArea(r) > 20 && inCorner(cx / (r.length / 2), cy / (r.length / 2)); }));
  // The same deck 16 in. off the ground: no room for a beam under the joists — flush beams, each cut a flush beam.
  const low = buildDeckFrame(along({ shape: rect(20, 14, { kind: "clipped", clipFt: 5 }), heightIn: 16 }));
  check("a low deck: a flush beam along each cut, the joists hung on it in skewed hangers at either end of them", low.beamStyle === "flush" && low.cornerBeams.length === 2 && low.cornerBeams.every((c) => c.flush) && low.hardware.skewHangers > 0 && low.hardware.skewHangers === (low.skewAt ?? []).length && (low.skewAt ?? []).some((q) => q.back) && (low.skewAt ?? []).some((q) => !q.back), [low.hardware.skewHangers, low.skewAt?.length]);
  check("…each hanger where its joist meets the cut, inside the deck", (low.skewAt ?? []).every((q) => q.y > 100 && q.y < 168 && (q.x < 66 || q.x > 174)), low.skewAt);
  const said = deckChecks(buildStructure(d)).find((c) => c.id === "deck-corner-beams");
  check("the checks say what carries the cuts, in the turned frame's words", !!said && /end of the beam that runs out from the house/.test(said.text) && /deck's front/.test(said.text) && !/front beam's end/.test(said.text), said?.text);
}
{
  // A pointed front (16 ft wide, both corners cut 8 ft): seen from the side the two cuts face each other.
  const f = buildDeckFrame(along({ shape: shapeWithFront(shapeOf(rect(16, 14)), [{ widthFt: 16, yFt: 14, clipLeftFt: 8, clipRightFt: 8 }]) }));
  const [a, b] = f.cornerBeams;
  check("a pointed front: the two angled beams run toward each other and meet", f.cornerBeams.length === 2 && near(a.x1, b.x1, 0.01) && near(a.y1, b.y1, 0.01) && near(a.x1, 96, 0.6), f.cornerBeams.map((c) => [c.x0, c.y0, c.x1, c.y1]));
  check("…on one post, which carries both", f.posts.filter((p) => near(p.x, a.x1, 0.6) && near(p.y, a.y1, 0.6)).length === 1);
}

console.log("── no joist spliced in the air");
{
  // Joists along the house run the deck's whole width. A yard stocks 20 ft: a longer joist is two, met over a beam.
  const f20 = buildDeckFrame(along({ shape: rect(20, 12) }));
  const f21 = buildDeckFrame(along({ shape: rect(21, 12) }));
  const longest = (f: DeckFrame) => Math.max(...f.sticks.filter((st) => st.role === "joist").map((st) => st.lengthIn));
  check("a 20-ft deck's joists are one piece on two beams", f20.beams.length === 2 && longest(f20) <= STOCK_MAX_IN && longest(f20) > 230, [f20.beams.length, longest(f20)]);
  check("a 21-ft deck takes a middle beam, and its joists meet over it", f21.beams.length === 3 && f21.beams.some((b) => b.role === "middle") && longest(f21) < 130, [f21.beams.length, longest(f21)]);
  for (const w of [18, 20, 21, 22, 24, 28, 32, 40]) {
    const f = buildDeckFrame(along({ shape: rect(w, 12) }));
    const ends = f.sticks.filter((st) => st.role === "joist").flatMap((st) => [st.cx - st.sx / 2, st.cx + st.sx / 2]).filter((x) => x > 6 && x < w * 12 - 6);
    const onBeam = ends.every((x) => f.beams.some((b) => Math.abs(b.y - x) < b.spec.thickIn / 2 + 0.6));
    check(`${w} ft wide: no joist longer than stock, every joint over a beam`, longest(f) <= STOCK_MAX_IN + 0.01 && onBeam && !f.flags.joistBeyondTable, [longest(f), ends.length]);
  }
}

console.log("── a bowed deck");
{
  // The real front bows 2 ft: from the side that is the deck's RIGHT side, carried as any bowed side — short joists
  // square to it, hung on the outside joist.
  const d = along({ shape: rect(16, 12, { kind: "curve", bulgeFt: 2 }) });
  const f = buildDeckFrame(d);
  check("a bowed front is carried, turned, as a bowed side: short joists out to the arc", f.turned === true && f.sideBows.length === 1 && f.sideBows[0].side === "right" && f.sideBows[0].outriggers > 0 && f.frontExtraCantIn === 0, f.sideBows);
  const out = f.sticks.filter((st) => st.role === "joist" && st.sy > st.sx);
  check("…they run out from the house past the deck's own front line", out.length === f.sideBows[0].outriggers && out.every((st) => st.cy > 144), out.slice(0, 2).map((st) => [st.cx, st.cy, st.sy]));
  const said = deckChecks(buildStructure(d)).find((c) => c.id === "front-curve");
  check("the checks say so of the FRONT, in those words", !!said && /short joists square to the side/.test(said.text) && !/joists cut to the arc and blocked/.test(said.text), said?.text);
  // The real right side bows 2 ft: from the side that is the deck's front — the joists run on to the arc.
  const r = along({ shape: rect(16, 12, { kind: "curve", bulgeFt: 0, rightFt: 2 }) });
  const fr = buildDeckFrame(r);
  check("a bowed right side is carried, turned, as a bowed front: the joists run on to the arc", fr.frontExtraCantIn === 24 && fr.sideBows.length === 0 && fr.sticks.some((st) => st.role === "joist" && st.cx + st.sx / 2 > 200), fr.frontExtraCantIn);
  const saidR = deckChecks(buildStructure(r)).find((c) => c.id === "right-curve");
  check("…and the checks say that of the right side", !!saidR && /joists cut to the arc and blocked/.test(saidR.text), saidR?.text);
}

console.log("── the second deck's own joists");
const two = (over: Over, up: "out" | "along", low: "out" | "along") => normalizeDeckDesign(make({ ...over, lower: { ...(over.lower as object), ...(low === "along" ? { joistsRun: "along" } : {}) } }, { joistsRun: up }));
const DOUBLE: Over = { shape: rect(24, 14), heightIn: 120, lower: { ...base.lower, on: true, place: "under", heightIn: 18 } };
const OWN: Over = { shape: rect(24, 14), heightIn: 120, lower: { ...base.lower, on: true, place: "under", heightIn: 18, shape: L("front-left", 20, 12, 8, 5), offsetFt: 2 } };
const FRONT: Over = { shape: rect(18, 12), lower: { ...base.lower, on: true, place: "front", dropIn: 14 } };
check("the design keeps the second deck's answer; anything but along the house reads as out from it", two(DOUBLE, "out", "along").lower.joistsRun === "along" && !("joistsRun" in two(DOUBLE, "out", "out").lower) && !("joistsRun" in normalizeDeckDesign({ ...make(DOUBLE), lower: { ...make(DOUBLE).lower, joistsRun: "sideways" } }).lower) && !("joistsRun" in base.lower));
check("it is the second deck's own: asked for only where there is one", lowerJoistsAlong(two(DOUBLE, "out", "along")) && !lowerJoistsAlong(two(DOUBLE, "out", "out")) && !lowerJoistsAlong(normalizeDeckDesign({ ...base, lower: { ...base.lower, joistsRun: "along" } })));
for (const [name, over] of [["a double deck", DOUBLE], ["a double deck, the lower floor shaped on its own", OWN], ["a lower level in front", FRONT]] as Array<[string, Over]>) {
  for (const up of ["out", "along"] as const) for (const low of ["out", "along"] as const) {
    const d = two(over, up, low);
    const s = buildStructure(d);
    const a = s.frame ? frameProblems(s.frame, d.shape, up === "along") : { problems: ["no frame"], facts: "" };
    const b = s.lower ? frameProblems(s.lower.frame, s.lower.design.shape, low === "along") : { problems: ["no second deck"], facts: "" };
    check(`${name}, upper ${up}, lower ${low}: each deck runs its own way`, a.problems.length === 0 && b.problems.length === 0, [...a.problems, ...b.problems].slice(0, 5));
    const plain = deckChecks(buildStructure(two(over, "out", "out"))).filter((c) => c.level === "fail").map((c) => c.id);
    check(`…no check fails that passes with both out from the house; priced, and drawn`, deckChecks(s).filter((c) => c.level === "fail").every((c) => plain.includes(c.id)) && priceDeck(d).subtotal > 0 && deckScene(s).boxes.length > 0);
  }
}
{
  // A double deck of one outline: both ways the same → the lower floor hangs on the upper deck's posts.
  for (const way of ["out", "along"] as const) {
    const s = buildStructure(two(DOUBLE, way, way));
    const up = s.frame as DeckFrame;
    const lf = s.lower!.frame;
    check(`both ${way === "out" ? "out from" : "along"} the house: the lower floor has no post of its own — a seat in each post of the upper deck`, lf.posts.length === 0 && lf.seats.length === up.posts.length && lf.seats.every((q) => up.posts.some((p) => near(p.x, q.x, 0.6) && near(p.y, q.y, 0.6))) && lf.hung, [lf.posts.length, lf.seats.length, up.posts.length]);
    const said = deckChecks(s).find((c) => c.id === "double-deck");
    check("…and the checks say two decks on one set of posts", said?.level === "pass" && /on one set of posts/.test(said.text), said?.text);
  }
  // The two ways differ → its beams cross the upper deck's: on beams and posts of its own, said, with the way back.
  for (const [up, low] of [["out", "along"], ["along", "out"]] as const) {
    const d = two(DOUBLE, up, low);
    const s = buildStructure(d);
    const lf = s.lower!.frame;
    check(`upper ${up}, lower ${low}: the lower floor stands on posts of its own`, lf.posts.length >= 4 && !!lf.turned === (low === "along") && !!s.frame!.turned === (up === "along"), [lf.posts.length, lf.seats.length]);
    const said = deckChecks(s).find((c) => c.id === "double-deck");
    check("…the checks say why, and offer to run them one way again", said?.level === "info" && /different ways/.test(said.text) && /posts? of its own/.test(said.text) && said.fix?.label === "Run the lower deck's joists the same way" && (said.fix.patch.lower as { joistsRun?: string }).joistsRun === (up === "along" ? "along" : undefined), said);
    const words = deckScope(priceDeck(d)).join(" ");
    check("…and the proposal says the same, not 'let into the same posts'", new RegExp(`Its joists run ${low === "along" ? "along the house" : "out from the house"}, the other way from the upper deck's`).test(words) && !/let into the same posts/.test(words), words.slice(0, 400));
  }
  const same = deckScope(priceDeck(two(DOUBLE, "out", "out"))).join(" ");
  check("a double deck framed as it always was keeps its own words", /a second deck of the same size under it/.test(same) && /let into the same posts/.test(same));
  const inFront = deckScope(priceDeck(two(FRONT, "out", "along"))).join(" ");
  check("a lower level in front, turned: the proposal says which way its joists run", /A lower level in front/.test(inFront) && /its joists running along the house — the other way from the main deck's — on its own posts/.test(inFront), inFront.slice(-300));
  check("…and as it always was where it is not", /framed the same way on its own posts/.test(deckScope(priceDeck(two(FRONT, "out", "out"))).join(" ")));
  const lowAlong = deckChecks(buildStructure(two(FRONT, "out", "along"))).find((c) => c.id === "lower-joists-along");
  check("the lower deck's own note offers its own way back — it changes the lower deck, not the main one", !!lowAlong && "lower" in (lowAlong.fix?.patch ?? {}) && !("framing" in (lowAlong.fix?.patch ?? {})), lowAlong?.fix);
  const hungNote = deckChecks(buildStructure(two(DOUBLE, "along", "along"))).find((c) => c.id === "lower-joists-along");
  check("…and a floor hung on the upper deck's posts says whose posts they are", !!hungNote && /on the upper deck's posts/.test(hungNote.text), hungNote?.text);
}
{
  // The studio's line about the other way, for the second deck.
  const d = two(DOUBLE, "out", "out");
  const pkg = priceDeck(d);
  const say = compareJoistsRun(d, pkg, {}, "lower");
  check("the studio's line for the lower deck: what it is now, and the other way priced", say.can && say.now?.run === "out" && say.now.posts === 0 && say.now.seats > 0 && say.other?.run === "along" && say.other.posts > 0 && /^Along the house instead: /.test(say.hint) && /about \$[\d,]+ (more|less)|the same price/.test(say.hint), say.hint);
  check("…a floor hung on the upper deck's posts is said so, not '0 posts'", /hung on the upper deck's posts$/.test(joistsRunWords(say.now!)) && !/ 0 posts/.test(joistsRunWords(say.now!)), joistsRunWords(say.now!));
  const turned = two(DOUBLE, "out", "along");
  const back = compareJoistsRun(turned, priceDeck(turned), {}, "lower");
  check("…and the way back from it is the deck it started as", back.now?.run === "along" && back.other?.run === "out" && near(back.other.subtotal, pkg.subtotal, 0.5) && near(back.now.subtotal, say.other!.subtotal, 0.5));
  const upper = compareJoistsRun(d, pkg);
  check("the main deck's own line is still its own", upper.now?.run === "out" && upper.other?.run === "along" && upper.now.posts > 0);
  check("with no second deck there is no line for one", compareJoistsRun(base, priceDeck(base), {}, "lower").can === false);
}

console.log("── a deck whose joists run out from the house");
{
  for (const [sn, so] of SHAPES) {
    const d = make(so);
    const f = buildDeckFrame(d);
    if (f.turned || f.geom || f.sideView) { check(`${sn}: not turned, nothing of the side view on it`, false); continue; }
  }
  check("no deck is turned that did not ask for it, and none carries a side view", true);
  check("every deck can be turned — and a gazebo on a slab has no frame to turn", SHAPES.every(([, so]) => joistTurn(along(so)).on) && !joistTurn(normalizeDeckDesign({ ...base, structure: "gazebo", floor: "slab", framing: { ...base.framing, joistsRun: "along" } })).can);
}

console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);
