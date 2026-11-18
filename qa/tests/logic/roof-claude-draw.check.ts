// THE ROOF DRAWN BY CLAUDE (2026-11-17, owner, after the first live run on OpenAI: "no good — is it because OpenAI
// did?" → the switch to Claude). One careful look at the whole photo and its four quarters, answered with named points
// (the first picture's own pixels) and lines between them (lib/roofTrace/claudeDraw). On a made-up hip-roofed house,
// with a stand-in for the AI: the pictures it is shown, the words, the answer held to its shape, the answer as a
// drawing in the roof's own metres, a whole run ending on the true lines, what goes wrong said in words, and the
// waiting card's step for it.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/roof-claude-draw.check.ts
import { matchScore, type HeightMap } from "../../../src/lib/roofTrace/autoDraw";
import type { AutoStep } from "../../../src/lib/roofTrace/autoRun";
import { CLAUDE_SYSTEM, PLAN_LONG_PX, cleanPlan, planPictures, planPrompt, planToEdit, runClaudeDraw, type ClaudeAnswer, type ClaudeAsker, type ClaudePlan } from "../../../src/lib/roofTrace/claudeDraw";
import { editFromTrace, type EditPoint, type EditState } from "../../../src/lib/roofTrace/edit";
import { JOB_STALE_MS, STUDY_SECONDS, stepShare, stepWords } from "../../../src/lib/roofTrace/jobState";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};

// ── The made-up lot: a hip roof on 6–28 × 6–20 m (ridge 13–21 along y = 13), 34 × 26 m of ground, 10 cm a pixel ─────
const W = 34, H = 26, MPP = 0.1, GROUND = 100;
const roofH = (x: number, y: number) => (x >= 6 && x <= 28 && y >= 6 && y <= 20 ? GROUND + 3 + 0.5 * Math.min(x - 6, 28 - x, y - 6, 20 - y) : GROUND);
const hm: HeightMap = { at: (x, y) => (x < 0 || y < 0 || x > W || y > H ? null : roofH(x, y)), ground: GROUND };
const PW = W / MPP, PH = H / MPP, rgb = new Uint8Array(PW * PH * 3);
for (let py = 0; py < PH; py++) for (let px = 0; px < PW; px++) {
  const x = (px + 0.5) * MPP, y = (py + 0.5) * MPP;
  // the roof grey, the ground green, the top-left quarter of the ground red (to tell the quarters apart)
  rgb.set(roofH(x, y) > GROUND ? [150, 150, 156] : x < 5 && y < 5 ? [200, 40, 40] : [112, 128, 94], (py * PW + px) * 3);
}
type L = [number, number, number, number, string];
const TRUE: L[] = [[6, 6, 28, 6, "EAVE"], [28, 6, 28, 20, "EAVE"], [28, 20, 6, 20, "EAVE"], [6, 20, 6, 6, "EAVE"], [13, 13, 21, 13, "RIDGE"], [6, 6, 13, 13, "HIP"], [28, 6, 21, 13, "HIP"], [28, 20, 21, 13, "HIP"], [6, 20, 13, 13, "HIP"]];
const drawing = (lines: L[]): EditState => {
  const st: EditState = { pts: [], lines: [] };
  const at = (p: EditPoint) => { const k = st.pts.findIndex((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1e-6); if (k >= 0) return k; st.pts.push(p); return st.pts.length - 1; };
  for (const [x1, y1, x2, y2, t] of lines) st.lines.push({ a: at({ x: x1, y: y1 }), b: at({ x: x2, y: y2 }), type: t as EditState["lines"][number]["type"] });
  return st;
};
const truth = drawing(TRUE);
const E0 = 500000, N0 = 5280026;
const input = { window: { e0: E0, n0: N0, widthM: W, heightM: H }, model: { vertices: [], edges: [], totals: { predominantPitch: "6/12" } }, photo: { width: PW, height: PH, rgb, mPerPx: MPP, from: "google" as const }, heights: hm };

// ── The pictures ────────────────────────────────────────────────────────────────────────────────────────────────────
const pics = planPictures(input.photo);
check("the first picture is the whole photo, its long side 1,500 pixels, its shape kept", pics.width === PLAN_LONG_PX && Math.abs(pics.height - Math.round((PH / PW) * PLAN_LONG_PX)) <= 1 && pics.whole.width === pics.width && pics.whole.height === pics.height, [pics.width, pics.height]);
check("…then its four quarters, each a little more than half the photo, enlarged beyond the first picture's scale", pics.quads.length === 4 && pics.quads.every((q) => q.width > pics.width * 0.58 * 1.5 && q.width < pics.width * 0.58 * 1.7 && q.height > pics.height * 0.58 * 1.5), pics.quads.map((q) => [q.width, q.height]));
const px = (img: { width: number; data: Uint8Array }, x: number, y: number) => [img.data[(y * img.width + x) * 3], img.data[(y * img.width + x) * 3 + 1], img.data[(y * img.width + x) * 3 + 2]];
check("…top-left first (the red corner of the ground is only in it), bottom-right last", pics.quads.map((q) => { const c = px(q, 20, 20); return c[0] > 180 && c[1] < 80; }).join() === "true,false,false,false", pics.quads.map((q) => px(q, 20, 20)));

// ── The words ───────────────────────────────────────────────────────────────────────────────────────────────────────
const words = planPrompt(pics.width, pics.height, "6/12");
check("the words say the first picture's size, that the quarters are for looking only, and ask for named points and lines", new RegExp(`${pics.width} × ${pics.height} pixels`).test(words) && /four quarters enlarged/.test(words) && /every x,y you give is in picture 1's pixels/.test(words) && /every point the drawing needs/.test(words) && /every line as two point ids and its kind/.test(words) && /main pitch is 6\/12/.test(words));
check("…and nothing about a pitch that is not known", !/main pitch/.test(planPrompt(pics.width, pics.height, null)));
check("the standing rules: answer in the first picture's pixels, named points, the edge closed, no line ending in mid-air", /pixels of the FIRST picture/.test(CLAUDE_SYSTEM) && /NAMED POINTS/.test(CLAUDE_SYSTEM) && /The outer edge is closed|the outer edge is closed/.test(CLAUDE_SYSTEM) && /Never stop a line in mid-air/.test(CLAUDE_SYSTEM));

// ── The answer, held to its shape ───────────────────────────────────────────────────────────────────────────────────
check("an answer that is not a plan is none", cleanPlan(null) === null && cleanPlan("lines") === null && cleanPlan({ points: [] }) === null && cleanPlan({ lines: [] }) === null);
const messy = cleanPlan({ reading: 7, points: [{ id: "A", what: "north corner", x: 10, y: 20, seen: true }, { id: "", x: 1, y: 2 }, { id: "B", x: "5", y: 2 }, { id: "C", x: 30, y: Number.NaN }, { id: "D", x: 40, y: 50 }], lines: [{ a: "A", b: "D", type: "EAVE" }, { a: "A", b: "D", type: "GUTTER" }, { a: "A", type: "HIP" }], notRoof: ["a deck", 3] });
check("…junk points and lines are left out, a point said nothing about is taken as seen", !!messy && messy.points.map((p) => p.id).join() === "A,D" && messy.points[1].seen === true && messy.points[1].what === "" && messy.lines.length === 1 && messy.reading === "" && messy.notRoof.join() === "a deck", messy);

// ── The answer as a drawing ─────────────────────────────────────────────────────────────────────────────────────────
const K = pics.width / W; // the first picture's pixels a metre
const pointsOf = (lines: L[]): ClaudePlan => {
  const ids = new Map<string, string>(), points: ClaudePlan["points"] = [], out: ClaudePlan["lines"] = [];
  const id = (x: number, y: number) => { const k = `${x},${y}`; if (!ids.has(k)) { ids.set(k, `P${ids.size + 1}`); points.push({ id: ids.get(k)!, what: `corner at ${x}, ${y} m`, x: x * K, y: y * K, seen: true }); } return ids.get(k)!; };
  for (const [x1, y1, x2, y2, t] of lines) out.push({ a: id(x1, y1), b: id(x2, y2), type: t as "EAVE" });
  return { reading: "One hip-roofed block: four eaves, a ridge along its middle, a hip from each corner.", points, lines: out, notRoof: ["a deck on the south side"] };
};
const plan = pointsOf(TRUE);
const st = planToEdit(plan, pics, input.window);
check("the picture's pixels become the roof's own metres; each named point is one point", st.pts.length === 6 && st.lines.length === 9 && matchScore(st, truth, 0.05).refCovered > 0.99 && matchScore(st, truth, 0.05).sameKind > 0.99, { pts: st.pts.length, lines: st.lines.length });
const twice = planToEdit({ ...plan, points: [...plan.points, { id: "P1", what: "given twice", x: 900, y: 900, seen: true }], lines: [...plan.lines, { a: "P1", b: "P9", type: "HIP" }, { a: "P2", b: "P2", type: "HIP" }] }, pics, input.window);
check("…a name given twice keeps its first place; a line to a point that is not there, or from a point to itself, is not drawn", twice.pts.length === 6 && twice.lines.length === 9);
const far = planToEdit({ reading: "", points: [{ id: "A", what: "", x: -5000, y: 100, seen: true }, { id: "B", what: "", x: 700, y: 100, seen: true }], lines: [{ a: "A", b: "B", type: "EAVE" }], notRoof: [] }, pics, input.window);
check("…a point given far outside the picture is kept within 2 m of it", far.pts.some((p) => Math.abs(p.x + 2) < 1e-9), far.pts);

// ── A whole run ─────────────────────────────────────────────────────────────────────────────────────────────────────
const asked: Array<Parameters<ClaudeAsker["plan"]>[0]> = [];
const asker = (answer: () => ClaudeAnswer | Promise<ClaudeAnswer>): ClaudeAsker => ({
  provider: "test", model: "stand-in", ready: () => true, cents: (i, o) => (i * 4 + o * 20) / 1e4,
  plan: async (req) => { asked.push(req); return answer(); },
  explain: (err) => `said in words: ${err instanceof Error ? err.message : "unknown"}`,
});
(async () => {
  const steps: AutoStep[] = [];
  // the south-west hip's lower end given 40 cm short of its corner: a loose end to be joined
  const loose = pointsOf(TRUE);
  loose.points.push({ id: "X", what: "the south-west hip's lower end, placed a little short of the corner", x: 6.3 * K, y: 19.75 * K, seen: false });
  loose.lines = loose.lines.map((l) => (l.type === "HIP" && l.a === loose.points.find((p) => Math.abs(p.x - 6 * K) < 1 && Math.abs(p.y - 20 * K) < 1)!.id ? { ...l, a: "X" } : l));
  const run = await runClaudeDraw(input, asker(() => ({ plan: loose, stop: "end_turn", tokensIn: 14_000, tokensOut: 21_000 })), { onStep: (s) => steps.push(s) });
  check("a run with the stand-in: it draws", run.ok, run.ok ? "" : run.reason);
  if (run.ok) {
    const req = asked[0], rep = run.draft.report;
    check("…Claude is asked once, with the five pictures as PNG and the standing rules", asked.length === 1 && req.images.length === 5 && req.images.every((b) => b.startsWith("iVBORw0KGgo")) && req.system === CLAUDE_SYSTEM && req.timeoutMs >= 600_000, { asked: asked.length, images: req.images.length });
    const sc = matchScore(editFromTrace(run.draft.body, { e0: E0, n0: N0 }), truth, 0.1);
    check("…the drawing is the true roof: every line there, none extra, the kinds right — the loose end joined to its corner", sc.refCovered > 0.98 && sc.autoOnRef > 0.98 && sc.sameKind > 0.98 && rep.joined >= 1 && run.draft.body.lines.length === 9, { ...sc, joined: rep.joined, lines: run.draft.body.lines.length });
    check("…kept as an automatic drawing, in map coordinates", run.draft.body.source === "auto" && run.draft.body.points.every((p) => p.e > E0 && p.e < E0 + W && p.n < N0 && p.n > N0 - H));
    check("…its report says who drew it, the corners placed and how many were hidden, the time, the tokens and their cost, how the roof was read, what was left out", rep.provider === "test" && rep.model === "stand-in" && rep.points === 7 && rep.hiddenPoints === 1 && rep.rounds === 1 && rep.tokensIn === 14_000 && rep.tokensOut === 21_000 && Math.abs(rep.cents - 47.6) < 0.01 && /hip-roofed block/.test(rep.notes[0] ?? "") && rep.notRoof.join() === "a deck on the south side" && rep.lines === 9 && rep.photoFrom === "google", rep);
    check("…the waiting card is told it is studying the roof, then finishing", steps.map((s) => s.key).join() === "study,finishing", steps);
  }

  // what goes wrong, in words
  const thrown = await runClaudeDraw(input, asker(() => { throw new Error("no credit"); }));
  check("an AI that fails is said in the asker's own words", !thrown.ok && thrown.reason === "said in words: no credit", thrown);
  const none = async (stop: string, plan: ClaudePlan | null = null) => runClaudeDraw(input, asker(() => ({ plan, stop, tokensIn: 1, tokensOut: 1 })));
  const declined = await none("refusal"), cut = await none("max_tokens"), blank = await none("end_turn"), empty = await none("end_turn", { reading: "nothing", points: [], lines: [], notRoof: [] });
  check("declined, cut short, no drawing, an empty drawing: each said plainly, none kept", !declined.ok && /declined/.test(declined.reason) && !cut.ok && /ran out of room/.test(cut.reason) && !blank.ok && /without a drawing/.test(blank.reason) && !empty.ok && /without a drawing/.test(empty.reason), [declined, cut, blank, empty].map((r) => (r.ok ? "ok" : r.reason)));
  const dots = await none("end_turn", { reading: "", points: [{ id: "A", what: "", x: 100, y: 100, seen: true }, { id: "B", what: "", x: 100.2, y: 100.1, seen: true }], lines: [{ a: "A", b: "B", type: "EAVE" }], notRoof: [] });
  check("a drawing of nothing but a speck comes out empty, and is said so", !dots.ok && /came out empty/.test(dots.reason), dots);

  // ── The waiting card's step ───────────────────────────────────────────────────────────────────────────────────────
  check("the card says it is studying the roof", stepWords({ key: "study" }) === "Studying the roof — the whole photo, then each quarter close up…");
  const s0 = stepShare({ key: "study" }, 0), s1 = stepShare({ key: "study" }, STUDY_SECONDS / 2), s2 = stepShare({ key: "study" }, STUDY_SECONDS), s3 = stepShare({ key: "study" }, STUDY_SECONDS * 3);
  check("…its bar moves with the clock while Claude looks (it says nothing meanwhile), and never reads full before the end", s0 > stepShare({ key: "loading" }) && s1 > s0 && s2 > s1 && s3 === s2 && s2 < stepShare({ key: "finishing" }), [s0, s1, s2, s3]);
  check("a job is given 800 seconds before it is read as stopped", JOB_STALE_MS >= 800_000 && JOB_STALE_MS <= 900_000, JOB_STALE_MS);

  console.log(bad ? `\n${bad} FAILED` : "\nall ok");
  process.exit(bad ? 1 : 0);
})();
