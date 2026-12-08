// CLOSE-UPS (2026-11-17, owner: "zoom … more often, per smaller parts … And teach model in production to do the same
// what you do here"): after the whole-roof rounds, the house is cut into a few overlapping parts, each shown to the AI
// sharp with its lines; the answers are joined back and refined like a round. On a made-up hip-roofed house whose
// draft has one hip 0.6 m off (past what the crease snap moves) and one hip missing, a stand-in AI that only gets them
// right up close (in each part's own pixels) — the whole-roof rounds hand the draft back as it is:
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/roof-closeups.check.ts
import { matchScore, type HeightMap } from "../../../src/lib/roofTrace/autoDraw";
import { runAutoDraw, type RoofAi, type RoofAiRound } from "../../../src/lib/roofTrace/autoRun";
import { closeUpTiles, mergeCloseUps } from "../../../src/lib/roofTrace/closeUps";
import { editFromTrace, type EditPoint, type EditState } from "../../../src/lib/roofTrace/edit";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};

// ── The made-up lot: a hip roof on 6–28 × 6–20 m (ridge 13–21 along y = 13), its photo lit by the way each face faces ──
const W = 34, H = 26, MPP = 0.1, GROUND = 100;
const roofH = (x: number, y: number) => (x >= 6 && x <= 28 && y >= 6 && y <= 20 ? GROUND + 3 + 0.5 * Math.min(x - 6, 28 - x, y - 6, 20 - y) : GROUND);
const hm: HeightMap = { at: (x, y) => (x < 0 || y < 0 || x > W || y > H ? null : roofH(x, y)), ground: GROUND };
const PW = W / MPP, PH = H / MPP, rgb = new Uint8Array(PW * PH * 3);
const sun = [-0.55, 0.45, 0.7];
for (let py = 0; py < PH; py++) for (let px = 0; px < PW; px++) {
  const x = (px + 0.5) * MPP, y = (py + 0.5) * MPP, h = roofH(x, y);
  let c: [number, number, number] = [112, 128, 94];
  if (h > GROUND) {
    if ([[0.13, 0], [-0.13, 0], [0, 0.13], [0, -0.13]].some(([dx, dy]) => roofH(x + dx, y + dy) === GROUND)) c = [236, 236, 232];
    else { const e = 0.05, gx = (roofH(x + e, y) - roofH(x - e, y)) / (2 * e), gy = (roofH(x, y + e) - roofH(x, y - e)) / (2 * e); const lit = Math.max(0, (-gx * sun[0] - gy * sun[1] + sun[2]) / (Math.hypot(gx, gy, 1) * Math.hypot(...sun))); const g = 60 + 150 * lit; c = [g, g, g + 6]; }
  }
  rgb.set(c, (py * PW + px) * 3);
}
type L = [number, number, number, number, string];
const TRUE: L[] = [[6, 6, 28, 6, "EAVE"], [28, 6, 28, 20, "EAVE"], [28, 20, 6, 20, "EAVE"], [6, 20, 6, 6, "EAVE"], [13, 13, 21, 13, "RIDGE"], [6, 6, 13, 13, "HIP"], [28, 6, 21, 13, "HIP"], [28, 20, 21, 13, "HIP"], [6, 20, 13, 13, "HIP"]];
// the draft: the north-east hip 0.6 m off, the south-west hip missing
const DRAFT: L[] = [...TRUE.slice(0, 5), [6, 6, 13, 13, "HIP"], [28.6, 6, 21.6, 13, "HIP"], [28, 20, 21, 13, "HIP"]];
const drawing = (lines: L[]): EditState => {
  const st: EditState = { pts: [], lines: [] };
  const at = (p: EditPoint) => { const k = st.pts.findIndex((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1e-6); if (k >= 0) return k; st.pts.push(p); return st.pts.length - 1; };
  for (const [x1, y1, x2, y2, t] of lines) st.lines.push({ a: at({ x: x1, y: y1 }), b: at({ x: x2, y: y2 }), type: t as EditState["lines"][number]["type"] });
  return st;
};
const E0 = 500000, N0 = 5280026;
const model = (() => {
  const verts: Array<{ e: number; n: number }> = [], edges: Array<{ a: number; b: number; type: EditState["lines"][number]["type"] }> = [];
  const id = (x: number, y: number) => { const k = verts.findIndex((v) => Math.abs(v.e - (E0 + x)) < 1e-6 && Math.abs(v.n - (N0 - y)) < 1e-6); if (k >= 0) return k; verts.push({ e: E0 + x, n: N0 - y }); return verts.length - 1; };
  for (const [x1, y1, x2, y2, t] of DRAFT) edges.push({ a: id(x1, y1), b: id(x2, y2), type: t as EditState["lines"][number]["type"] });
  return { vertices: verts, edges, totals: { predominantPitch: "6/12" } };
})();

// ── The parts ───────────────────────────────────────────────────────────────────────────────────────────────────────
const tiles = closeUpTiles(drawing(TRUE), { widthM: W, heightM: H }, MPP, { maxTiles: 6, tileM: 12, overlapM: 2, marginM: 1.5, longPx: 1024 });
check("the house is cut into a few overlapping parts (at most 6), covering it with room round it", tiles.length >= 2 && tiles.length <= 6 && Math.min(...tiles.map((t) => t.x0)) <= 4.6 && Math.max(...tiles.map((t) => t.x0 + t.w)) >= 29.4 && Math.min(...tiles.map((t) => t.y0)) <= 4.6 && Math.max(...tiles.map((t) => t.y0 + t.h)) >= 21.4, tiles.map((t) => [t.x0, t.y0, t.w, t.h]));
const own = (p: EditPoint) => tiles.filter((t) => p.x >= t.core.x0 && p.x < t.core.x1 && p.y >= t.core.y0 && p.y < t.core.y1).length;
check("…every point of the house belongs to exactly one part's core", [[6, 6], [17, 13], [28, 20], [16.9, 6], [22, 15.5], [6, 20]].every(([x, y]) => own({ x, y }) === 1));
check("…each part's picture is sharper than the photo (enlarged up to 3 times)", tiles.every((t) => t.mPerPx < MPP && t.mPerPx >= MPP / 3 - 1e-9), tiles.map((t) => t.mPerPx));

// ── A whole run: the rounds hand the draft back; the close-ups get it right ────────────────────────────────────────
const asked: RoofAiRound[] = [];
const echoLines = (prompt: string) => prompt.split("\n").map((ln) => /^(EAVE|RAKE|RIDGE|HIP|VALLEY|STEP|WALL) (-?\d+),(-?\d+) (-?\d+),(-?\d+)$/.exec(ln)).filter((m): m is RegExpExecArray => !!m).map((m) => ({ x1: +m[2], y1: +m[3], x2: +m[4], y2: +m[5], type: m[1] as "EAVE" }));
const ai = (closeUpAnswer: (round: RoofAiRound, k: number) => ReturnType<typeof echoLines> | null): RoofAi => ({
  provider: "test", model: async () => "test-model", ready: () => true, cents: () => 1,
  async ask(round) {
    asked.push(round);
    const m = /^Close-up (\d+) of (\d+)/.exec(round.prompt);
    const lines = m ? closeUpAnswer(round, Number(m[1])) : echoLines(round.prompt);
    if (!lines) throw new Error("no answer");
    return { drawing: { lines, notRoof: [], notes: "" }, tokensIn: 1000, tokensOut: 200 };
  },
});
// up close the stand-in AI sees the true lines, in the part's own pixels (the prompt says where the part sits, and its scale)
const truthUpClose = (round: RoofAiRound) => {
  const m = /([\d.]+) cm a pixel \(this part's corner sits (-?[\d.]+) m right and (-?[\d.]+) m down/.exec(round.prompt)!;
  const mpp = Number(m[1]) / 100, x0 = Number(m[2]), y0 = Number(m[3]);
  return TRUE.map(([x1, y1, x2, y2, t]) => ({ x1: Math.round((x1 - x0) / mpp), y1: Math.round((y1 - y0) / mpp), x2: Math.round((x2 - x0) / mpp), y2: Math.round((y2 - y0) / mpp), type: t as "EAVE" }));
};
const input = { window: { e0: E0, n0: N0, widthM: W, heightM: H }, model, photo: { width: PW, height: PH, rgb, mPerPx: MPP, from: "google" as const }, heights: hm };
const truth = drawing(TRUE);
(async () => {
  const without = await runAutoDraw(input, ai(() => null), { rounds: 2, longPx: 640, closeUps: 0, lineChecks: 0 });
  const plain = without.ok ? matchScore(editFromTrace(without.draft.body, { e0: E0, n0: N0 }), truth, 0.15) : null;
  check("without close-ups the run keeps the draft's faults (the missing hip)", !!plain && plain.refCovered < 0.93, plain);

  asked.length = 0;
  const run = await runAutoDraw(input, ai(truthUpClose), { rounds: 2, longPx: 640, closeUps: 6, lineChecks: 0 });
  check("with close-ups: it draws", run.ok, run.ok ? "" : run.reason);
  if (run.ok) {
    const ups = asked.filter((a) => /^Close-up \d+ of \d+/.test(a.prompt));
    check("…after the two rounds, every part is asked once, with its photo and its photo with the lines", ups.length === run.draft.report.closeUps && ups.length >= 2 && ups.every((a) => a.images.length === 2) && asked.length === 2 + ups.length, { asked: asked.length, ups: ups.length });
    check("…each part's words say which part, its scale, and list its lines", /^Close-up 1 of \d+: one part of this roof, sharper/.test(ups[0].prompt) && /cm a pixel/.test(ups[0].prompt) && /The current lines here/.test(ups[0].prompt));
    const sc = matchScore(editFromTrace(run.draft.body, { e0: E0, n0: N0 }), truth, 0.15);
    check("…and the drawing ends on the true lines: the hip that was off is on its crease, the missing hip is there", sc.refCovered > 0.95 && sc.autoOnRef > 0.95 && sc.sameKind > 0.95, sc);
    check("…the report counts them (all used)", (run.draft.report.closeUps ?? 0) === ups.length && run.draft.report.closeUpsUsed === ups.length, { closeUps: run.draft.report.closeUps, used: run.draft.report.closeUpsUsed });
  }

  // a part that does not answer: not used, the rest are, and the report says so
  asked.length = 0;
  const shaky = await runAutoDraw(input, ai((round, k) => (k === 1 ? null : truthUpClose(round))), { rounds: 2, longPx: 640, closeUps: 6, lineChecks: 0 });
  check("a part with no answer is not used (its lines stay), the rest are, and the report says so", shaky.ok && (shaky.draft.report.closeUpsUsed ?? 0) === (shaky.draft.report.closeUps ?? 0) - 1 && shaky.draft.report.notes.some((n) => /close-ups not used/.test(n)), shaky.ok ? { ups: shaky.draft.report.closeUps, used: shaky.draft.report.closeUpsUsed, notes: shaky.draft.report.notes } : "");
  // the join itself, on a drawing whose parts are known: an answer replaces only the lines whose middle lies in its part;
  // a part that has lines and answers with nothing in it is not used
  const st = drawing(TRUE);
  const owns = tiles.map((t) => st.lines.filter((l) => { const m = { x: (st.pts[l.a].x + st.pts[l.b].x) / 2, y: (st.pts[l.a].y + st.pts[l.b].y) / 2 }; return m.x >= t.core.x0 && m.x < t.core.x1 && m.y >= t.core.y0 && m.y < t.core.y1; }).length);
  const busy = owns.findIndex((n) => n > 0);
  const moved = (t: (typeof tiles)[number]) => ({ lines: TRUE.map(([x1, y1, x2, y2, ty]) => ({ x1: Math.round((x1 + 0.5 - t.x0) / t.mPerPx), y1: Math.round((y1 - t.y0) / t.mPerPx), x2: Math.round((x2 + 0.5 - t.x0) / t.mPerPx), y2: Math.round((y2 - t.y0) / t.mPerPx), type: ty as "EAVE" })), notRoof: [], notes: "" });
  const merged = mergeCloseUps(st, tiles, tiles.map((t, i) => (i === busy ? { lines: [], notRoof: [], notes: "" } : moved(t))));
  const shiftedOwn = merged.st.lines.filter((l) => Math.abs(merged.st.pts[l.a].x - Math.round(merged.st.pts[l.a].x)) > 0.3 || Math.abs(merged.st.pts[l.b].x - Math.round(merged.st.pts[l.b].x)) > 0.3).length;
  check("…a part answering with nothing in its own part keeps its lines; the others' answers (moved 0.5 m) replace theirs", merged.used === tiles.length - 1 && shiftedOwn > 0 && merged.st.lines.length >= TRUE.length - 1, { used: merged.used, tiles: tiles.length, owns, lines: merged.st.lines.length });

  console.log(bad ? `\n${bad} FAILED` : "\nall ok");
  process.exit(bad ? 1 : 0);
})();
