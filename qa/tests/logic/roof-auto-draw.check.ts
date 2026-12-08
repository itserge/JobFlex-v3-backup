// THE ROOF DRAWN AUTOMATICALLY (2026-11-16, owner: "do it … let's just finish the drawing model"; and: "make sure …
// you understand where the lower roof … and where is the higher roof"): the AI's answer becomes a drawing, each line
// is set on the crease the photo shows and the corners solved again, loose ends are joined, the kinds are checked
// against the heights (a ridge stands above both sides, a valley below; where a lower roof meets the wall under a
// higher one it is a flashing line, never a hip or valley), and a whole run — the engine's draft, two rounds of a
// stand-in AI that answers a few pixels off and with some kinds wrong — ends on the made-up roof's true lines (the
// close-ups after the rounds have their own check, roof-closeups; off here).
// Pure: a made-up hip-roofed house with a lower porch roof on its east side, its photo and its heights made here.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/roof-auto-draw.check.ts
import { aiToEdit, creaseScore, editToAiLines, grayFrom, matchScore, retype, roundPrompt, snapDrawing, snapLine, tidy, ROOF_DRAW_SYSTEM, type AiDrawing, type HeightMap } from "../../../src/lib/roofTrace/autoDraw";
import { drawLines, heightPicture, resizeRgb, slopePicture } from "../../../src/lib/roofTrace/autoImages";
import { runAutoDraw, type RoofAi, type RoofAiRound } from "../../../src/lib/roofTrace/autoRun";
import { editFromTrace, type EditState } from "../../../src/lib/roofTrace/edit";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

// ── The made-up roof: window 20 × 16 m; a hip roof over x 4–16, y 3–13 (y runs south); a porch roof x 16–19, y 6–10 ──
const WM = 20, HM = 16, MPP = 0.05, PW = WM / MPP, PH = HM / MPP;
const GROUND = 100;
const main = (x: number, y: number) => x >= 4 && x <= 16 && y >= 3 && y <= 13;
const porch = (x: number, y: number) => x > 16 && x <= 19 && y >= 6 && y <= 10;
const height = (x: number, y: number) => {
  if (main(x, y)) return GROUND + 5 + 0.5 * Math.min(x - 4, 16 - x, y - 3, 13 - y);
  if (porch(x, y)) return GROUND + 2.5 + 0.3 * (19 - x);
  return GROUND;
};
const hm: HeightMap = { at: (x, y) => (x < 0 || y < 0 || x > WM || y > HM ? null : height(x, y)), ground: GROUND };
// the photo: each face lit by which way it faces (south light, north dark), the porch lighter, the ground mid-grey
const rgb = new Uint8Array(PW * PH * 3);
for (let py = 0; py < PH; py++) for (let px = 0; px < PW; px++) {
  const x = (px + 0.5) * MPP, y = (py + 0.5) * MPP;
  let v = 110 + ((px * 7 + py * 13) % 5);
  if (main(x, y)) {
    const d = { W: x - 4, E: 16 - x, N: y - 3, S: 13 - y };
    const face = (Object.entries(d).sort((a, b) => a[1] - b[1])[0][0]) as "W" | "E" | "N" | "S";
    v = { S: 205, N: 95, W: 140, E: 170 }[face];
  } else if (porch(x, y)) v = 182;
  const o = (py * PW + px) * 3;
  rgb[o] = v; rgb[o + 1] = v; rgb[o + 2] = v + 4;
}
const gray = grayFrom(rgb, PW, PH, MPP);
// the true lines
const TRUE: Array<[number, number, number, number, string]> = [
  [4, 3, 16, 3, "EAVE"], [16, 3, 16, 13, "EAVE"], [16, 13, 4, 13, "EAVE"], [4, 13, 4, 3, "EAVE"],
  [9, 8, 11, 8, "RIDGE"], [4, 3, 9, 8, "HIP"], [16, 3, 11, 8, "HIP"], [16, 13, 11, 8, "HIP"], [4, 13, 9, 8, "HIP"],
  [16, 6, 19, 6, "RAKE"], [19, 6, 19, 10, "EAVE"], [19, 10, 16, 10, "RAKE"],
];

// ── The AI's answer to a drawing ───────────────────────────────────────────────────────────────────────────────────
const asAi = (lines: typeof TRUE, mPerPx: number, shiftPx = 0, kinds: Record<number, string> = {}): AiDrawing => ({
  lines: lines.map(([x1, y1, x2, y2, t], i) => ({ x1: x1 / mPerPx + shiftPx, y1: y1 / mPerPx + shiftPx, x2: x2 / mPerPx + shiftPx, y2: y2 / mPerPx + shiftPx, type: (kinds[i] ?? t) as AiDrawing["lines"][number]["type"] })),
  notRoof: ["a deck on the north side"],
  notes: "",
});
const frame = { mPerPx: 0.0125, widthM: WM, heightM: HM };
const fromAi = aiToEdit(asAi(TRUE, 0.0125), frame);
check("the AI's lines become a drawing: ends that meet are one point (12 lines, 10 corners)", fromAi.lines.length === 12 && fromAi.pts.length === 10, { lines: fromAi.lines.length, pts: fromAi.pts.length });
check("…in the window's metres", fromAi.pts.some((p) => near(p.x, 9, 1e-6) && near(p.y, 8, 1e-6)));
check("…a line drawn twice, or of no length, is one line or none", aiToEdit({ lines: [{ x1: 0, y1: 0, x2: 100, y2: 0, type: "EAVE" }, { x1: 100, y1: 0, x2: 0, y2: 0, type: "EAVE" }, { x1: 50, y1: 50, x2: 50, y2: 50, type: "HIP" }], notRoof: [], notes: "" }, frame).lines.length === 1);
check("…and back to the AI's pixels, whole numbers", editToAiLines(fromAi, 0.0125).every((l) => Number.isInteger(l.x1) && Number.isInteger(l.y2)));

// ── Onto the photo's creases ───────────────────────────────────────────────────────────────────────────────────────
check("the photo shows the ridge as a change of light (north dark, south light)", creaseScore(gray, { x: 10, y: 8 }, { x: 1, y: 0 }, 2, "RIDGE") > 20);
check("…and nothing in the middle of one face", creaseScore(gray, { x: 10, y: 4.5 }, { x: 1, y: 0 }, 2, "RIDGE") < 4);
const off = snapLine(gray, { x: 4.3, y: 3.25 }, { x: 15.7, y: 3.25 }, "EAVE");
check("an eave drawn 25 cm in is slid back onto the roof's edge", !!off && near(off.c.y, 3, 0.06), off);
check("…a line with no crease near it stays where it is", snapLine(gray, { x: 6, y: 10.5 }, { x: 8, y: 10.5 }, "VALLEY") === null);
const shifted = aiToEdit(asAi(TRUE.slice(0, 9), 0.0125, 14), frame);
const snapped = snapDrawing(shifted, gray);
const corner = snapped.st.pts.find((p) => near(p.x, 4, 0.5) && near(p.y, 3, 0.5));
check("a drawing 25 cm off: most lines set on their creases", snapped.moved >= 6, snapped.moved);
check("…and its corner solved where the moved lines cross (within 7 cm)", !!corner && near(corner.x, 4, 0.07) && near(corner.y, 3, 0.07), corner);

// ── Tidy ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const messy: EditState = {
  pts: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10.1, y: 0.1 }, { x: 10, y: 8 }, { x: 5, y: 0.4 }, { x: 5, y: 6 }],
  lines: [{ a: 0, b: 1, type: "EAVE" }, { a: 2, b: 3, type: "EAVE" }, { a: 5, b: 4, type: "VALLEY" }],
};
const tidied = tidy(messy);
check("tidy: points 14 cm apart become one (the two eaves meet)", tidied.st.pts.filter((p) => near(p.x, 10, 0.1) && near(p.y, 0, 0.1)).length === 1);
check("…a loose end 40 cm from a line is joined to it (the line split there)", tidied.st.lines.length === 4 && tidied.st.pts.some((p) => near(p.x, 5, 0.01) && near(p.y, 0, 0.05)) && tidied.st.lines.some((l) => l.type === "VALLEY" && near(tidied.st.pts[l.b].y, 0, 0.05)), tidied);

// ── Kinds from the heights; a lower roof is not the higher one ─────────────────────────────────────────────────────
const wrong: EditState = editFromTrace({ points: [], lines: [] }, { e0: 0, n0: 0 });
const kinded = (lines: Array<[number, number, number, number, string]>) => {
  const st: EditState = { pts: [], lines: [] };
  for (const [x1, y1, x2, y2, t] of lines) {
    st.pts.push({ x: x1, y: y1 }, { x: x2, y: y2 });
    st.lines.push({ a: st.pts.length - 2, b: st.pts.length - 1, type: t as EditState["lines"][number]["type"] });
  }
  return st;
};
void wrong;
const rt = retype(kinded([[9, 8, 11, 8, "VALLEY"], [4.2, 3.2, 8.8, 7.8, "VALLEY"], [16, 6.3, 16, 9.7, "VALLEY"], [4.5, 3, 15.5, 3, "RIDGE"], [16, 6.2, 19, 6.2, "EAVE"], [4.2, 12.8, 8.8, 8.2, "STEP"]]), hm);
const kindOf = (i: number) => rt.st.lines[i].type;
check("a level line above both sides is a ridge (it came in as a valley)", kindOf(0) === "RIDGE");
check("a sloped line above both sides is a hip", kindOf(1) === "HIP");
check("where the porch meets the house wall (one side 1.6 m higher) it is wall flashing — never a valley", kindOf(2) === "WALL", kindOf(2));
check("…and it is counted as a lower-higher meeting", rt.levels >= 1);
check("on the roof's edge a level line is an eave (it came in as a ridge)", kindOf(3) === "EAVE");
check("on the porch's side, the sloped edge is a rake", kindOf(4) === "RAKE", kindOf(4));
check("a 'step flashing' line with no step in height under it, on a hip, becomes the hip", kindOf(5) === "HIP", kindOf(5));
const again = retype(rt.st, hm);
check("read again, every line keeps the kind it was given", again.changed === 0, again.changed);
// Google's height map is a few centimetres rough: the true lines keep their kinds on it
const rough: HeightMap = { at: (x, y) => { const h = hm.at(x, y); return h == null ? null : h + 0.05 * Math.sin(x * 37.1 + y * 11.3) * Math.cos(y * 23.7 - x * 5.1); }, ground: GROUND };
const onRough = retype(kinded(TRUE), rough);
check("on heights a few cm rough, the true lines all keep their kinds", onRough.changed === 0 && onRough.levels === 0, onRough.st.lines.map((l, i) => (l.type === TRUE[i][4] ? null : `${TRUE[i][4]}→${l.type}`)).filter(Boolean));
const onEdge = retype(kinded([[5, 3, 15, 3, "WALL"], [4, 4, 4, 12, "VALLEY"], [16.3, 6, 16.3, 10, "WALL"]]), hm);
check("flashing or a valley with the ground beside it is the roof's edge (an eave)", onEdge.st.lines[0].type === "EAVE" && onEdge.st.lines[1].type === "EAVE", onEdge.st.lines.map((l) => l.type));
check("…but the porch against the house wall stays wall flashing", onEdge.st.lines[2].type === "WALL", onEdge.st.lines[2].type);
// a steep (12/12) gable, the sides 1.4 m apart differ by 1.4 m: still one surface, not a lower roof under a wall
const steep: HeightMap = { at: (x, y) => (x < 0 || y < 0 || x > 20 || y > 16 ? null : x >= 2 && x <= 18 && y >= 2 && y <= 14 ? GROUND + 4 + Math.min(y - 2, 14 - y) : GROUND), ground: GROUND };
const onSteep = retype(kinded([[4, 5, 16, 5, "VALLEY"], [4, 8, 16, 8, "WALL"], [2, 4, 2, 7, "EAVE"]]), steep);
check("a line across a steep slope is never taken for a lower roof meeting a higher one", onSteep.levels === 0 && onSteep.st.lines[0].type === "VALLEY", onSteep.st.lines.map((l) => l.type));
check("…the steep gable's ridge (it came in as wall flashing, no step under it) is the ridge", onSteep.st.lines[1].type === "RIDGE", onSteep.st.lines[1].type);
check("…and its gable end, climbing along the edge, is a rake", onSteep.st.lines[2].type === "RAKE", onSteep.st.lines[2].type);

// ── How close two drawings are ─────────────────────────────────────────────────────────────────────────────────────
const truth = kinded(TRUE);
const same = matchScore(truth, truth);
check("a drawing against itself: all covered, all on it, all the same kind", near(same.refCovered, 1, 1e-9) && near(same.autoOnRef, 1, 1e-9) && near(same.sameKind, 1, 1e-9));
const far = matchScore({ pts: truth.pts.map((p) => ({ x: p.x + 1.5, y: p.y })), lines: truth.lines }, truth);
check("…moved 1.5 m east, most of it is missed", far.refCovered < 0.6, far);

// ── The pictures ───────────────────────────────────────────────────────────────────────────────────────────────────
const small = resizeRgb({ width: PW, height: PH, data: rgb }, 200, 160);
check("the photo resized to the AI's size", small.width === 200 && small.height === 160 && small.data.length === 200 * 160 * 3);
const lined = drawLines(small, truth, 0.1);
const px = (img: typeof small, x: number, y: number) => Array.from(img.data.subarray((y * img.width + x) * 3, (y * img.width + x) * 3 + 3));
check("the lines drawn on it in the report's colours (the ridge red)", px(lined, 100, 80).join() === "178,58,58", px(lined, 100, 80));
const slope = slopePicture(hm, 200, 160, 0.1);
const north = px(slope, 100, 40), south = px(slope, 100, 120), groundPx = px(slope, 10, 10);
check("the slope picture: the north face red, the south face cyan, the ground grey", north[0] > north[2] && north[0] > north[1] && south[2] > south[0] && south[1] > south[0] && groundPx.join() === "110,110,110", { north, south, groundPx });
const heights = heightPicture(hm, 200, 160, 0.1);
check("the heights picture: the house brighter than the porch, the porch brighter than the ground", px(heights, 100, 80)[0] > px(heights, 175, 80)[0] && px(heights, 175, 80)[0] > px(heights, 10, 10)[0]);

// ── What the AI is told ────────────────────────────────────────────────────────────────────────────────────────────
const words = roundPrompt({ width: 1280, height: 1024, round: 1, rounds: 2, lines: editToAiLines(truth, 0.0156), pitch: "6/12", photoFrom: "eagleview", slopeMap: true });
check("round 1 names the size, the four pictures, the pitch and every draft line", /1280 × 1024/.test(words) && /Picture 4/.test(words) && /6\/12/.test(words) && words.split("\n").filter((l) => /^(EAVE|RIDGE|HIP|RAKE) /.test(l)).length === 12);
check("the rules say a lower roof is not one surface with the higher roof", /Lower and higher roofs are not one surface/.test(ROOF_DRAW_SYSTEM) && /STEP|WALL/.test(ROOF_DRAW_SYSTEM));

(async () => {
// ── A whole run, with a stand-in AI ────────────────────────────────────────────────────────────────────────────────
const asked: RoofAiRound[] = [];
const fake: RoofAi = {
  provider: "test",
  model: async () => "test-model",
  ready: () => true,
  cents: (_m, i, o) => (i * 2 + o * 10) / 10_000,
  async ask(round) {
    asked.push(round);
    const size = /(\d+) × (\d+) pixels/.exec(round.prompt)!;
    const mPerPx = WM / Number(size[1]);
    // round 1: the true lines 20 cm off, the ridge called a valley, the porch-house line called a valley;
    // round 2: the same lines, the kinds as the heights say
    const lines = asked.length === 1 ? [...TRUE, [16, 6, 16, 10, "VALLEY"] as [number, number, number, number, string]] : [...TRUE, [16, 6, 16, 10, "WALL"] as [number, number, number, number, string]];
    return { drawing: asAi(lines, mPerPx, asked.length === 1 ? 0.2 / mPerPx : 0, asked.length === 1 ? { 4: "VALLEY" } : {}), tokensIn: 10_000, tokensOut: 3_000 };
  },
};
const run = await runAutoDraw({ window: { e0: 500000, n0: 5280016, widthM: WM, heightM: HM }, model: { vertices: [], edges: [], totals: { predominantPitch: "6/12" } }, photo: { width: PW, height: PH, rgb, mPerPx: MPP, from: "google" }, heights: hm }, fake, { rounds: 2, longPx: 640, closeUps: 0, lineChecks: 0 });
check("a whole run: two rounds asked, four pictures each, the system rules sent", run.ok && asked.length === 2 && asked.every((a) => a.images.length === 4 && a.images.every((u) => u.startsWith("data:image/png;base64,")) && a.system === ROOF_DRAW_SYSTEM), run.ok ? "" : run.reason);
check("…round 2 is shown round 1's drawing", /Round 2 of 2/.test(asked[1]?.prompt ?? "") && /RIDGE /.test(asked[1]?.prompt ?? ""));
if (run.ok) {
  const out = editFromTrace(run.draft.body, { e0: 500000, n0: 5280016 });
  const score = matchScore(out, kinded([...TRUE, [16, 6, 16, 10, "WALL"]]), 0.12);
  check("…ends on the roof's true lines (within 12 cm) and kinds", score.refCovered > 0.95 && score.autoOnRef > 0.95 && score.sameKind > 0.95, score);
  const ridge = out.lines.find((l) => l.type === "RIDGE");
  check("…the ridge is a ridge, the porch-house line wall flashing", !!ridge && out.lines.some((l) => l.type === "WALL"), out.lines.map((l) => l.type));
  const r = run.draft.report;
  check("…the report: rounds, tokens, cost, what was left out as not roof", r.rounds === 2 && r.tokensIn === 20_000 && r.tokensOut === 6_000 && near(r.cents, (20_000 * 2 + 6_000 * 10) / 10_000, 0.05) && r.notRoof[0] === "a deck on the north side" && r.provider === "test", r);
}
const failing: RoofAi = { ...fake, ask: async () => { throw new Error("rate limited"); } };
const failed = await runAutoDraw({ window: { e0: 0, n0: 0, widthM: WM, heightM: HM }, model: { vertices: [], edges: [], totals: { predominantPitch: null } }, photo: { width: PW, height: PH, rgb, mPerPx: MPP, from: "google" }, heights: hm }, failing, { rounds: 2, longPx: 320, closeUps: 0, lineChecks: 0 });
check("an AI that does not answer: a plain reason, nothing drawn", !failed.ok && /did not answer/.test(failed.reason));
// time: each question carries what is left of the run's time; a round as long as the last that would not fit is not
// started (the page stops at 300 s, and a cut-off run would lose everything)
check("each question is told how long it may take (what is left of the run's time)", asked.length === 2 && asked[0].timeoutMs > 100_000 && asked[0].timeoutMs <= 230_000 && asked[1].timeoutMs <= asked[0].timeoutMs, asked.map((a) => a.timeoutMs));
let slowAsks = 0;
const slow: RoofAi = { ...fake, ask: async (round) => { slowAsks++; await new Promise((r) => setTimeout(r, 120)); return fake.ask(round); } };
asked.length = 0;
const tight = await runAutoDraw({ window: { e0: 0, n0: 0, widthM: WM, heightM: HM }, model: { vertices: [], edges: [], totals: { predominantPitch: null } }, photo: { width: PW, height: PH, rgb, mPerPx: MPP, from: "google" }, heights: hm }, slow, { rounds: 3, longPx: 320, timeBudgetMs: 200, closeUps: 0, lineChecks: 0 });
check("…a second round that would run past the time is not started: round 1's drawing, and it says so", tight.ok && slowAsks === 1 && tight.draft.report.rounds === 1 && tight.draft.report.notes.some((n) => /time limit/.test(n)), tight.ok ? { slowAsks, notes: tight.draft.report.notes } : tight.reason);

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
})();
