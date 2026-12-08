// THE ROOF DRAWN BY CLAUDE (2026-11-17, owner, after the first live run on OpenAI: "no good — is it because OpenAI
// did?" → the switch to Claude). One careful look at the whole photo and its four quarters, answered with named points
// (the first picture's own pixels) and lines between them (lib/roofTrace/claudeDraw). Then the owner on the first
// Claude drawing: "make sure lower roof identified … and jogs … straight lines, no bowing … logic corrections if don't
// see, and triangles are bad … if needed make zoom with different angles to look" — so the picture is the photo turned
// to stand the house square (the photo as taken goes along as a second angle), every roof is listed with its level, a
// flashing line under a higher roof's eave says so, and the answer is made straight and square by rule.
// On a made-up hip-roofed house with a lower lean-to, photographed square and turned 28°, with a stand-in for the AI:
// the pictures it is shown, the words, the answer held to its shape, the answer as a drawing in the roof's own metres,
// a whole run ending on the true lines, what goes wrong said in words, and the waiting card's step for it.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/roof-claude-draw.check.ts
import { matchScore, type HeightMap } from "../../../src/lib/roofTrace/autoDraw";
import type { AutoStep } from "../../../src/lib/roofTrace/autoRun";
import { CLAUDE_SYSTEM, PLAN_LONG_PX, cleanPlan, planPictures, planPrompt, planToEdit, quarterBoxes, runClaudeDraw, type ClaudeAnswer, type ClaudeAsker, type ClaudePlan } from "../../../src/lib/roofTrace/claudeDraw";
import { editFromTrace, type EditPoint, type EditState } from "../../../src/lib/roofTrace/edit";
import { JOB_STALE_MS, STUDY_SECONDS, stepShare, stepWords } from "../../../src/lib/roofTrace/jobState";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};

// ── The made-up lot ─────────────────────────────────────────────────────────────────────────────────────────────────
// The house in its own metres (u right, v down, 34 × 26): a hip roof on 6–28 × 6–20 (ridge 13–21 along v = 13) and a
// lower lean-to against its right wall, 28–32 × 9–17 (its eave at u = 32). 10 cm a pixel. `turn` degrees turns the
// house about the lot's middle, the way a street sets a house at an angle to north.
const W = 34, H = 26, MPP = 0.1, GROUND = 100, PW = W / MPP, PH = H / MPP;
type L = [number, number, number, number, string, boolean?];
const HOUSE: L[] = [
  [6, 6, 28, 6, "EAVE"], [28, 6, 28, 9, "EAVE"], [28, 9, 28, 17, "WALL", true], [28, 17, 28, 20, "EAVE"], [28, 20, 6, 20, "EAVE"], [6, 20, 6, 6, "EAVE"],
  [13, 13, 21, 13, "RIDGE"], [6, 6, 13, 13, "HIP"], [28, 6, 21, 13, "HIP"], [28, 20, 21, 13, "HIP"], [6, 20, 13, 13, "HIP"],
  [28, 9, 32, 9, "RAKE"], [32, 9, 32, 17, "EAVE"], [32, 17, 28, 17, "RAKE"],
];
const inMain = (u: number, v: number) => u >= 6 && u <= 28 && v >= 6 && v <= 20, inLean = (u: number, v: number) => u > 28 && u <= 32 && v >= 9 && v <= 17;
/** the roof's tone at a place of the house's own metres (each face its own grey, a pale fascia round the edge), or the ground's */
const tone = (u: number, v: number): [number, number, number] => {
  if (inLean(u, v)) return u > 31.75 ? [236, 236, 232] : [128, 130, 138];
  if (!inMain(u, v)) return u < 5 && v < 5 ? [200, 40, 40] : [112, 128, 94];
  const d = Math.min(u - 6, 28 - u, v - 6, 20 - v);
  if (d < 0.25) return [236, 236, 232];
  const g = d === v - 6 ? 164 : d === 20 - v ? 138 : d === u - 6 ? 152 : 146;
  return [g, g, g + 6];
};
function lot(turn: number) {
  const a = (turn * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a), cx = W / 2, cy = H / 2;
  // the house's own metres ↔ the lot's (the photo's)
  const toLot = (u: number, v: number): EditPoint => ({ x: cx + ca * (u - cx) - sa * (v - cy), y: cy + sa * (u - cx) + ca * (v - cy) });
  const toHouse = (x: number, y: number) => ({ u: cx + ca * (x - cx) + sa * (y - cy), v: cy - sa * (x - cx) + ca * (y - cy) });
  const rgb = new Uint8Array(PW * PH * 3);
  for (let py = 0; py < PH; py++) for (let px = 0; px < PW; px++) {
    // five by five looks a pixel, so a slanted edge is as soft as a photo's
    const c = [0, 0, 0];
    for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) { const h = toHouse((px + (i + 0.5) / 5) * MPP, (py + (j + 0.5) / 5) * MPP), t = tone(h.u, h.v); c[0] += t[0]; c[1] += t[1]; c[2] += t[2]; }
    rgb.set([Math.round(c[0] / 25), Math.round(c[1] / 25), Math.round(c[2] / 25)], (py * PW + px) * 3);
  }
  const truth: EditState = { pts: [], lines: [] };
  const at = (p: EditPoint) => { const k = truth.pts.findIndex((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1e-6); if (k >= 0) return k; truth.pts.push(p); return truth.pts.length - 1; };
  for (const [u1, v1, u2, v2, t, eave] of HOUSE) truth.lines.push({ a: at(toLot(u1, v1)), b: at(toLot(u2, v2)), type: t as EditState["lines"][number]["type"], ...(eave ? { eave: true as const } : {}) });
  const hm: HeightMap = { at: () => null, ground: GROUND };
  const input = { window: { e0: E0, n0: N0, widthM: W, heightM: H }, model: { vertices: [], edges: [], totals: { predominantPitch: "6/12" } }, photo: { width: PW, height: PH, rgb, mPerPx: MPP, from: "google" as const }, heights: hm };
  return { input, truth, toLot };
}
const E0 = 500000, N0 = 5280026;
const square = lot(0), turned = lot(28);
const off = (a: number, b: number) => { const d = Math.abs(a - b) % 90; return Math.min(d, 90 - d); };

// ── The pictures ────────────────────────────────────────────────────────────────────────────────────────────────────
const pngSize = (b64: string) => { const b = Buffer.from(b64, "base64"); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
const pics = planPictures(square.input.photo);
check("a house photographed square: the first picture is the whole photo, its long side 1,500 pixels, its shape kept", pics.frame.width === PLAN_LONG_PX && Math.abs(pics.frame.height - Math.round((PH / PW) * PLAN_LONG_PX)) <= 1 && pics.axisDeg !== null && Math.abs(pics.axisDeg) < 0.5 && pngSize(pics.images[0]).join() === [pics.frame.width, pics.frame.height].join(), { w: pics.frame.width, h: pics.frame.height, axis: pics.axisDeg });
const boxes = quarterBoxes(pics.frame.width, pics.frame.height);
check("…then its four quarters, each a little more than half the photo, enlarged beyond the first picture's scale — five pictures, PNG", pics.images.length === 5 && !pics.asTaken && pics.images.every((b) => b.startsWith("iVBORw0KGgo")) && pics.images.slice(1).every((b, i) => { const [w, h] = pngSize(b); return w > boxes[i].w * 1.5 && w < boxes[i].w * 1.7 && h > boxes[i].h * 1.5; }) && boxes.every((q) => q.w > pics.frame.width * 0.55 && q.w < pics.frame.width * 0.62), pics.images.map(pngSize));
const px = (img: { width: number; data: Uint8Array }, x: number, y: number) => [img.data[(y * img.width + x) * 3], img.data[(y * img.width + x) * 3 + 1], img.data[(y * img.width + x) * 3 + 2]];
const quads = boxes.map((q) => pics.frame.render(q.x, q.y, q.w, q.h, 200, 150));
check("…top-left first (the red corner of the ground is only in it), bottom-right last", quads.map((q) => { const c = px(q, 5, 5); return c[0] > 180 && c[1] < 80; }).join() === "true,false,false,false", quads.map((q) => px(q, 5, 5)));

const tpics = planPictures(turned.input.photo);
check("a house at 28° to north: its direction is read off the photo's own edges, to a third of a degree", tpics.axisDeg !== null && off(tpics.axisDeg, 28) < 0.35, tpics.axisDeg);
check("…the first picture is the photo turned so the house stands square, whole, its long side 1,500 pixels; the photo as taken goes along as a sixth picture", tpics.asTaken && tpics.images.length === 6 && Math.max(tpics.frame.width, tpics.frame.height) === PLAN_LONG_PX && pngSize(tpics.images[0]).join() === [tpics.frame.width, tpics.frame.height].join() && Math.max(...pngSize(tpics.images[5])) === 1100, { n: tpics.images.length, size: [tpics.frame.width, tpics.frame.height], last: tpics.images[5] ? pngSize(tpics.images[5]) : null });
// the main roof's top eave (v = 6, u 6–28) in the turned picture: level
const eaveA = turned.toLot(6, 6), eaveB = turned.toLot(28, 6);
const fa = tpics.frame.toPicture(eaveA.x / MPP, eaveA.y / MPP), fb = tpics.frame.toPicture(eaveB.x / MPP, eaveB.y / MPP);
check("…in it the house's eave runs level (within a pixel in two hundred)", Math.abs(fa.y - fb.y) < Math.abs(fa.x - fb.x) * 0.006, [fa, fb]);
const back = tpics.frame.toPhoto(fa.x, fa.y);
check("…and a place in it is the same place on the photo", Math.hypot(back.x - eaveA.x / MPP, back.y - eaveA.y / MPP) < 1e-6);
check("every picture is under the size an image may have", [...pics.images, ...tpics.images].every((b) => (b.length * 3) / 4 < 5_000_000));

// ── The words ───────────────────────────────────────────────────────────────────────────────────────────────────────
const words = planPrompt({ width: pics.frame.width, height: pics.frame.height, turnDeg: pics.axisDeg, asTaken: false, pitch: "6/12" });
check("the words say the first picture's size, that the quarters are for looking only, and ask for the roofs, named points and lines", new RegExp(`${pics.frame.width} × ${pics.frame.height} pixels`).test(words) && /four quarters enlarged/.test(words) && /every x,y you give is in picture 1's pixels/.test(words) && /list every separate roof/.test(words) && /every point the drawing needs/.test(words) && /every line as two point ids and its kind/.test(words) && /main pitch is 6\/12/.test(words) && /Pictures 2 to 5 are for looking only/.test(words) && !/Picture 6/.test(words));
const twords = planPrompt({ width: tpics.frame.width, height: tpics.frame.height, turnDeg: tpics.axisDeg, asTaken: true, pitch: null });
check("…for a turned photo: that it was turned so the house stands square, that level edges share a y, and the sixth picture as a second angle; nothing about a pitch that is not known", /turned 28 degrees so that the house stands square/.test(twords) && /two corners of one level edge have the same y/.test(twords) && /Picture 6: the photo as it was taken/.test(twords) && /second angle/.test(twords) && /Pictures 2 to 6 are for looking only/.test(twords) && !/main pitch/.test(twords), twords.slice(0, 400));
check("…and nothing about standing square when the photo's direction could not be read", !/stands square/.test(planPrompt({ width: 1500, height: 1100, turnDeg: null, asTaken: false, pitch: null })));
check("the standing rules: answer in the first picture's pixels, named points, the edge closed, no line ending in mid-air", /pixels of the FIRST picture/.test(CLAUDE_SYSTEM) && /NAMED POINTS/.test(CLAUDE_SYSTEM) && /the outer edge is closed/.test(CLAUDE_SYSTEM) && /Never stop a line in mid-air/.test(CLAUDE_SYSTEM));
check("…the owner's five: lower roofs named with their level and the eave over them (a roof built against a higher block has no ridge, its hips end on the wall), every jog kept square, a straight edge one line, what is hidden finished by logic, the house's shadow is not roof, no thin scraps", /"lower"/.test(CLAUDE_SYSTEM) && /eaveAbove = true/.test(CLAUDE_SYSTEM) && /Look for lower roofs on every side/.test(CLAUDE_SYSTEM) && /It has NO ridge of its own/.test(CLAUDE_SYSTEM) && /ends ON the block's wall line/.test(CLAUDE_SYSTEM) && /Never cut across a jog/.test(CLAUDE_SYSTEM) && /ONE straight line — never a bow/.test(CLAUDE_SYSTEM) && /finish it by the roof's logic/.test(CLAUDE_SYSTEM) && /never a thin sliver/.test(CLAUDE_SYSTEM) && /never the far side of that band/.test(CLAUDE_SYSTEM));
check("…and the owner's answer about the pale strip beside his house (\"a path or patio\"): paving is never roof, and when in doubt it is ground", /Paving is not roof/.test(CLAUDE_SYSTEM) && /Never draw it and never list it as a roof/.test(CLAUDE_SYSTEM) && /When in doubt, it is ground/.test(CLAUDE_SYSTEM) && !/pale membrane, often beside the house's wall\) is roof too/.test(CLAUDE_SYSTEM));

// ── The answer, held to its shape ───────────────────────────────────────────────────────────────────────────────────
check("an answer that is not a plan is none", cleanPlan(null) === null && cleanPlan("lines") === null && cleanPlan({ points: [] }) === null && cleanPlan({ lines: [] }) === null);
const messy = cleanPlan({ reading: 7, points: [{ id: "A", what: "north corner", x: 10, y: 20, seen: true }, { id: "", x: 1, y: 2 }, { id: "B", x: "5", y: 2 }, { id: "C", x: 30, y: Number.NaN }, { id: "D", x: 40, y: 50 }], lines: [{ a: "A", b: "D", type: "EAVE", eaveAbove: true }, { a: "A", b: "D", type: "GUTTER" }, { a: "A", type: "HIP" }, { a: "D", b: "A", type: "WALL", eaveAbove: true }], roofs: [{ name: "  porch  ", level: "lower", x: 5, y: 6 }, { name: "tower", level: "sky", x: 1, y: 1 }, { level: "upper", x: "1", y: 1 }], notRoof: ["a deck", 3] });
check("…junk points and lines are left out, a point said nothing about is taken as seen", !!messy && messy.points.map((p) => p.id).join() === "A,D" && messy.points[1].seen === true && messy.points[1].what === "" && messy.lines.length === 2 && messy.reading === "" && messy.notRoof.join() === "a deck", messy);
check("…only a flashing line can carry a higher roof's eave; a roof of no known level is left out", !!messy && messy.lines[0].eaveAbove === false && messy.lines[1].eaveAbove === true && messy.roofs.length === 1 && messy.roofs[0].name === "porch" && messy.roofs[0].level === "lower", messy?.roofs);
check("…an answer from before the roofs were asked for still reads (no roofs)", cleanPlan({ points: [], lines: [] })?.roofs.length === 0);

// ── The answer as a drawing ─────────────────────────────────────────────────────────────────────────────────────────
/** the true roof as the stand-in would answer it: in the first picture's pixels of `p`, each place `nudge`d */
const answerOf = (l: ReturnType<typeof lot>, p: ReturnType<typeof planPictures>, nudge: (i: number) => [number, number] = () => [0, 0]): ClaudePlan => {
  const ids = new Map<string, string>(), points: ClaudePlan["points"] = [], lines: ClaudePlan["lines"] = [];
  const id = (u: number, v: number) => {
    const k = `${u},${v}`;
    if (!ids.has(k)) {
      const m = l.toLot(u, v), q = p.frame.toPicture(m.x / MPP, m.y / MPP), [dx, dy] = nudge(ids.size);
      ids.set(k, `P${ids.size + 1}`);
      points.push({ id: ids.get(k)!, what: `corner at ${u}, ${v} m of the house`, x: q.x + dx, y: q.y + dy, seen: true });
    }
    return ids.get(k)!;
  };
  for (const [u1, v1, u2, v2, t, eave] of HOUSE) lines.push({ a: id(u1, v1), b: id(u2, v2), type: t as "EAVE", eaveAbove: !!eave });
  const tag = (u: number, v: number) => { const m = l.toLot(u, v); return p.frame.toPicture(m.x / MPP, m.y / MPP); };
  return { reading: "A hip-roofed main block — four eaves, a ridge along its middle, a hip from each corner — with a lower lean-to against its east wall.", roofs: [{ name: "main house", level: "upper", ...tag(17, 10) }, { name: "east lean-to", level: "lower", ...tag(30, 13) }], points, lines, notRoof: ["a deck on the south side"] };
};
const plan = answerOf(square, pics);
const st = planToEdit(plan, pics.frame, square.input.photo);
check("the picture's pixels become the roof's own metres; each named point is one point", st.pts.length === 10 && st.lines.length === 14 && matchScore(st, square.truth, 0.05).refCovered > 0.99 && matchScore(st, square.truth, 0.05).sameKind > 0.99, { pts: st.pts.length, lines: st.lines.length });
check("…a flashing line under a higher roof's eave carries the eave, and no other line does", st.lines.filter((l) => l.eave).length === 1 && st.lines.find((l) => l.eave)?.type === "WALL");
const tst = planToEdit(answerOf(turned, tpics), tpics.frame, turned.input.photo);
check("…from a turned picture too: back through the turn to the photo's own metres", matchScore(tst, turned.truth, 0.05).refCovered > 0.99 && matchScore(turned.truth, tst, 0.05).refCovered > 0.99, matchScore(tst, turned.truth, 0.05));
const twice = planToEdit({ ...plan, points: [...plan.points, { id: "P1", what: "given twice", x: 900, y: 900, seen: true }], lines: [...plan.lines, { a: "P1", b: "P99", type: "HIP", eaveAbove: false }, { a: "P2", b: "P2", type: "HIP", eaveAbove: false }] }, pics.frame, square.input.photo);
check("…a name given twice keeps its first place; a line to a point that is not there, or from a point to itself, is not drawn", twice.pts.length === 10 && twice.lines.length === 14);
const far = planToEdit({ reading: "", roofs: [], points: [{ id: "A", what: "", x: -5000, y: 100, seen: true }, { id: "B", what: "", x: 700, y: 100, seen: true }], lines: [{ a: "A", b: "B", type: "EAVE", eaveAbove: false }], notRoof: [] }, pics.frame, square.input.photo);
check("…a point given far outside the photo is kept within 2 m of it", far.pts.some((p) => Math.abs(p.x + 2) < 1e-9), far.pts);

// ── A whole run ─────────────────────────────────────────────────────────────────────────────────────────────────────
const asked: Array<Parameters<ClaudeAsker["plan"]>[0]> = [];
const asker = (answer: () => ClaudeAnswer | Promise<ClaudeAnswer>): ClaudeAsker => ({
  provider: "test", model: "stand-in", ready: () => true, cents: (i, o) => (i * 4 + o * 20) / 1e4,
  plan: async (req) => { asked.push(req); return answer(); },
  explain: (err) => `said in words: ${err instanceof Error ? err.message : "unknown"}`,
});
/** how far a drawing's lines are off the house's two directions and their diagonals, degrees (the worst line) */
const offSquare = (s: EditState, axis: number) => Math.max(...s.lines.map((l) => { const a = s.pts[l.a], b = s.pts[l.b], g = (((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI - axis) % 45 + 45) % 45; return Math.min(g, 45 - g); }));
(async () => {
  const steps: AutoStep[] = [];
  // the answer as a careful eye gives it: every corner a few pixels off (up to 14 cm), and the south-west hip's
  // lower end placed 40 cm short of its corner — a loose end to be joined
  const jitter = (i: number): [number, number] => [((i * 37) % 13) - 6, ((i * 53) % 11) - 5];
  const loose = answerOf(turned, tpics, jitter);
  const sw = loose.points.find((p) => /corner at 6, 20 m/.test(p.what))!;
  const short = turned.toLot(6.3, 19.75), sp = tpics.frame.toPicture(short.x / MPP, short.y / MPP);
  loose.points.push({ id: "X", what: "the south-west hip's lower end, placed a little short of the corner", x: sp.x, y: sp.y, seen: false });
  loose.lines = loose.lines.map((l) => (l.type === "HIP" && l.a === sw.id ? { ...l, a: "X" } : l));
  const raw = planToEdit(loose, tpics.frame, turned.input.photo);
  const run = await runClaudeDraw(turned.input, asker(() => ({ plan: loose, stop: "end_turn", tokensIn: 14_000, tokensOut: 21_000 })), { onStep: (s) => steps.push(s) });
  check("a run with the stand-in on the turned house: it draws", run.ok, run.ok ? "" : run.reason);
  if (run.ok) {
    const req = asked[0], rep = run.draft.report;
    check("…Claude is asked once, with the six pictures as PNG and the standing rules", asked.length === 1 && req.images.length === 6 && req.images.every((b) => b.startsWith("iVBORw0KGgo")) && req.system === CLAUDE_SYSTEM && req.timeoutMs >= 600_000 && /turned 28 degrees/.test(req.prompt), { asked: asked.length, images: req.images.length });
    const drawn = editFromTrace(run.draft.body, { e0: E0, n0: N0 });
    const sc = matchScore(drawn, turned.truth, 0.2);
    check("…the drawing is the true roof: every line there, none extra, the kinds right — the loose end joined to its corner", sc.refCovered > 0.98 && sc.autoOnRef > 0.98 && sc.sameKind > 0.98 && rep.joined >= 1 && run.draft.body.lines.length === 14, { ...sc, joined: rep.joined, lines: run.draft.body.lines.length });
    check("…and straight: as answered its lines lean up to a few degrees; drawn, every one runs along the house's own directions or at 45° to them", offSquare(raw, 28) > 1 && offSquare(drawn, 28) < 0.6 && (rep.heldStraight ?? 0) >= 14, { answered: offSquare(raw, 28), drawn: offSquare(drawn, 28), held: rep.heldStraight });
    check("…the flashing line under the main roof's eave carries the eave", run.draft.body.lines.filter((l) => l.eave).length === 1 && run.draft.body.lines.find((l) => l.eave)?.type === "WALL");
    check("…kept as an automatic drawing, in map coordinates", run.draft.body.source === "auto" && run.draft.body.points.every((p) => p.e > E0 && p.e < E0 + W && p.n < N0 && p.n > N0 - H));
    const lean = turned.toLot(30, 13), tags = run.draft.roofs ?? [];
    check("…each roof is kept with its level and a place inside it, in map coordinates: the lean-to is a lower roof", tags.length === 2 && tags[0].level === "upper" && tags[1].level === "lower" && tags[1].name === "east lean-to" && Math.hypot(tags[1].e - (E0 + lean.x), tags[1].n - (N0 - lean.y)) < 0.05 && rep.lowerRoofs === 1, tags);
    check("…its report says who drew it, the corners placed and how many were hidden, the turn, the time, the tokens and their cost, how the roof was read, what was left out", rep.provider === "test" && rep.model === "stand-in" && rep.points === 11 && rep.hiddenPoints === 1 && rep.rounds === 1 && off(rep.turnedDeg ?? 0, 28) < 0.4 && rep.tokensIn === 14_000 && rep.tokensOut === 21_000 && Math.abs(rep.cents - 47.6) < 0.01 && /hip-roofed main block/.test(rep.notes[0] ?? "") && rep.notRoof.join() === "a deck on the south side" && rep.lines === 14 && rep.photoFrom === "google", rep);
    check("…and that nothing is left against a roof's logic: no line ending in mid-air, the outer edge closed, no crossing", rep.looseEnds === 0 && rep.openEdges === 0 && rep.crossings === 0, rep);
    check("…the waiting card is told it is studying the roof, then finishing", steps.map((s) => s.key).join() === "study,finishing", steps);
  }

  // what goes wrong, in words
  const thrown = await runClaudeDraw(square.input, asker(() => { throw new Error("no credit"); }));
  check("an AI that fails is said in the asker's own words", !thrown.ok && thrown.reason === "said in words: no credit", thrown);
  const none = async (stop: string, plan: ClaudePlan | null = null) => runClaudeDraw(square.input, asker(() => ({ plan, stop, tokensIn: 1, tokensOut: 1 })));
  const declined = await none("refusal"), cut = await none("max_tokens"), blank = await none("end_turn"), empty = await none("end_turn", { reading: "nothing", roofs: [], points: [], lines: [], notRoof: [] });
  check("declined, cut short, no drawing, an empty drawing: each said plainly, none kept", !declined.ok && /declined/.test(declined.reason) && !cut.ok && /ran out of room/.test(cut.reason) && !blank.ok && /without a drawing/.test(blank.reason) && !empty.ok && /without a drawing/.test(empty.reason), [declined, cut, blank, empty].map((r) => (r.ok ? "ok" : r.reason)));
  const dots = await none("end_turn", { reading: "", roofs: [], points: [{ id: "A", what: "", x: 100, y: 100, seen: true }, { id: "B", what: "", x: 100.2, y: 100.1, seen: true }], lines: [{ a: "A", b: "B", type: "EAVE", eaveAbove: false }], notRoof: [] });
  check("a drawing of nothing but a speck comes out empty, and is said so", !dots.ok && /came out empty/.test(dots.reason), dots);

  // ── The waiting card's step ───────────────────────────────────────────────────────────────────────────────────────
  check("the card says it is studying the roof", /^Studying the roof/.test(stepWords({ key: "study" })), stepWords({ key: "study" }));
  const s0 = stepShare({ key: "study" }, 0), s1 = stepShare({ key: "study" }, STUDY_SECONDS / 2), s2 = stepShare({ key: "study" }, STUDY_SECONDS), s3 = stepShare({ key: "study" }, STUDY_SECONDS * 3);
  check("…its bar moves with the clock while Claude looks (it says nothing meanwhile), and never reads full before the end", s0 > stepShare({ key: "loading" }) && s1 > s0 && s2 > s1 && s3 === s2 && s2 < stepShare({ key: "finishing" }), [s0, s1, s2, s3]);
  check("a job is given 800 seconds before it is read as stopped", JOB_STALE_MS >= 800_000 && JOB_STALE_MS <= 900_000, JOB_STALE_MS);

  console.log(bad ? `\n${bad} FAILED` : "\nall ok");
  process.exit(bad ? 1 : 0);
})();
