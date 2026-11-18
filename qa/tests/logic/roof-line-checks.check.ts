// LINE BY LINE, AND THE DIAGRAM AS ITS OWN JOB (2026-11-17, owner: "make it separately after the estimate ready and
// measured … you say waiting for the diagram, preparing the diagram … just draw like with the pencil each valley, each
// hip, and even if it's gonna take you 5 minutes, that's okay … carefully zoom in and running each line"). After the
// whole-roof rounds and the close-ups, every inside line gets a picture of its own and the AI answers with that one
// line where the crease really is, or with none. On a made-up hip-roofed house: which lines are looked at and how each
// is shown; the answers put back (a shared point moves once, an outline corner stays, a point on a ridge slides along
// it, "no line there" removes a line but never a quarter of the roof, a wild answer is not taken); a whole run that
// ends on the true lines only with the line-by-line look; the steps the waiting card is told; the job's words.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/roof-line-checks.check.ts
import { matchScore, type AiDrawing, type HeightMap } from "../../../src/lib/roofTrace/autoDraw";
import { runAutoDraw, type AutoStep, type RoofAi, type RoofAiRound } from "../../../src/lib/roofTrace/autoRun";
import { editFromTrace, type EditPoint, type EditState } from "../../../src/lib/roofTrace/edit";
import { applyLineChecks, checkDrawing, lineCheckPrompt, lineChecks, LINE_CHECK_DEFAULTS } from "../../../src/lib/roofTrace/lineChecks";
import { JOB_STALE_MS, clock, jobStatus, parseJob, stepShare, stepWords, type JobStep, type RoofDiagramJob } from "../../../src/lib/roofTrace/jobState";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};

// ── The made-up lot (the close-ups check's): a hip roof on 6–28 × 6–20 m, ridge 13–21 along y = 13 ──────────────────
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
type Kind = EditState["lines"][number]["type"];
const TRUE: L[] = [[6, 6, 28, 6, "EAVE"], [28, 6, 28, 20, "EAVE"], [28, 20, 6, 20, "EAVE"], [6, 20, 6, 6, "EAVE"], [13, 13, 21, 13, "RIDGE"], [6, 6, 13, 13, "HIP"], [28, 6, 21, 13, "HIP"], [28, 20, 21, 13, "HIP"], [6, 20, 13, 13, "HIP"]];
const drawing = (lines: L[]): EditState => {
  const st: EditState = { pts: [], lines: [] };
  const at = (p: EditPoint) => { const k = st.pts.findIndex((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1e-6); if (k >= 0) return k; st.pts.push(p); return st.pts.length - 1; };
  for (const [x1, y1, x2, y2, t] of lines) st.lines.push({ a: at({ x: x1, y: y1 }), b: at({ x: x2, y: y2 }), type: t as Kind });
  return st;
};
const truth = drawing(TRUE);
const win = { widthM: W, heightM: H };
const lineAt = (st: EditState, x1: number, y1: number, x2: number, y2: number) => st.lines.findIndex((l) => { const a = st.pts[l.a], b = st.pts[l.b]; const d = (p: EditPoint, x: number, y: number) => Math.hypot(p.x - x, p.y - y); return (d(a, x1, y1) < 0.05 && d(b, x2, y2) < 0.05) || (d(a, x2, y2) < 0.05 && d(b, x1, y1) < 0.05); });
const has = (st: EditState, x: number, y: number, tol = 0.05) => st.pts.some((p) => Math.hypot(p.x - x, p.y - y) <= tol);

// ── Which lines are looked at, and how each is shown ────────────────────────────────────────────────────────────────
const picks = lineChecks(truth, win, MPP);
check("every inside line is looked at — the ridge and the four hips — and no outline line", picks.length === 5 && picks.every((c) => ["RIDGE", "HIP"].includes(truth.lines[c.line].type)), picks.map((c) => truth.lines[c.line].type));
const lens = picks.map((c) => { const l = truth.lines[c.line]; return Math.hypot(truth.pts[l.b].x - truth.pts[l.a].x, truth.pts[l.b].y - truth.pts[l.a].y); });
check("…the longest first; no more than asked for", lens.every((v, i) => i === 0 || v <= lens[i - 1] + 1e-9) && lineChecks(truth, win, MPP, { ...LINE_CHECK_DEFAULTS, max: 2 }).length === 2 && lineChecks(truth, win, MPP, { ...LINE_CHECK_DEFAULTS, max: 0 }).length === 0, lens);
check("…each picture holds its whole line with room round it, and is sharper than the photo (enlarged up to 4 times)", picks.every((c) => { const l = truth.lines[c.line], a = truth.pts[l.a], b = truth.pts[l.b]; return [a, b].every((p) => p.x >= c.x0 + 1.9 && p.x <= c.x0 + c.w - 1.9 && p.y >= c.y0 + 1.9 && p.y <= c.y0 + c.h - 1.9) && c.mPerPx < MPP && c.mPerPx >= MPP / 4 - 1e-9 && Math.max(c.px, c.py) <= 641; }), picks.map((c) => [c.w, c.h, c.px, c.py, c.mPerPx]));
const ridgePick = picks.find((c) => truth.lines[c.line].type === "RIDGE")!;
check("…a level line's picture is not a sliver: it shows the roof on both sides", ridgePick.h >= LINE_CHECK_DEFAULTS.minSideM - 1e-9, ridgePick.h);
const words = lineCheckPrompt({ k: 1, n: picks.length, c: picks[0], st: truth, pitch: "6/12" });
check("…its words say which line, the scale, the line in the picture's own pixels, and that none is an answer", /^Line 1 of 5, close up: ONE line of this roof/.test(words) && /cm a pixel/.test(words) && /^HIP -?\d+,-?\d+ -?\d+,-?\d+$/m.test(words) && /answer with no lines/.test(words) && /main pitch is 6\/12/.test(words));
const local = checkDrawing(truth, picks[0]);
check("…its picture's drawing marks the line itself among its neighbours", local.st.lines[local.focus]?.type === truth.lines[picks[0].line].type && local.st.lines.length >= 3 && local.st.lines.length <= truth.lines.length, { focus: local.focus, lines: local.st.lines.length });

// ── The answers put back ────────────────────────────────────────────────────────────────────────────────────────────
// an answer in a line's own picture pixels, from window metres
const ans = (c: (typeof picks)[number], x1: number, y1: number, x2: number, y2: number, type: string): AiDrawing => ({ lines: [{ x1: (x1 - c.x0) / c.mPerPx, y1: (y1 - c.y0) / c.mPerPx, x2: (x2 - c.x0) / c.mPerPx, y2: (y2 - c.y0) / c.mPerPx, type: type as "HIP" }], notRoof: [], notes: "" });
const NONE: AiDrawing = { lines: [], notRoof: [], notes: "" };
// the draft: the ridge's east end, and the two east hips with it, a metre off (21.9, 13.5 for 21, 13)
const OFF: L[] = [...TRUE.slice(0, 4), [13, 13, 21.9, 13.5, "RIDGE"], [6, 6, 13, 13, "HIP"], [28, 6, 21.9, 13.5, "HIP"], [28, 20, 21.9, 13.5, "HIP"], [6, 20, 13, 13, "HIP"]];
{
  const st = drawing(OFF);
  const cs = lineChecks(st, win, MPP);
  const answers = cs.map((c) => { const l = st.lines[c.line], a = st.pts[l.a], b = st.pts[l.b]; const fix = (p: EditPoint) => (Math.hypot(p.x - 21.9, p.y - 13.5) < 0.05 ? { x: 21, y: 13 } : p); const na = fix(a), nb = fix(b); return ans(c, na.x, na.y, nb.x, nb.y, l.type); });
  const r = applyLineChecks(st, cs, answers);
  check("a point three lines share, each answer putting it a metre over: it moves once, and the lines stay joined", has(r.st, 21, 13) && !has(r.st, 21.9, 13.5) && r.st.pts.length === st.pts.length && r.st.lines.length === st.lines.length && r.used === 5 && r.moved === 3, { used: r.used, moved: r.moved, pts: r.st.pts });
}
{
  // a hip's answer that takes its eave-corner end half a metre along the eave: the corner belongs to the outline
  const cs = lineChecks(truth, win, MPP);
  const k = cs.findIndex((c) => c.line === lineAt(truth, 6, 6, 13, 13));
  const answers = cs.map((c, i) => (i === k ? ans(c, 6.5, 6, 13, 13, "HIP") : null));
  const r = applyLineChecks(truth, cs, answers);
  check("a corner of the outline never moves", has(r.st, 6, 6) && !has(r.st, 6.5, 6) && r.moved === 0 && r.used === 1, { moved: r.moved, used: r.used });
}
{
  // a wall line meeting the ridge at 17, 13 (the ridge in two pieces there); its answer puts its top at 17.8, 13.3
  const T: L[] = [...TRUE.slice(0, 4), [13, 13, 17, 13, "RIDGE"], [17, 13, 21, 13, "RIDGE"], [17, 13, 17, 17, "STEP"], ...TRUE.slice(5)];
  const st = drawing(T);
  const cs = lineChecks(st, win, MPP);
  const k = cs.findIndex((c) => c.line === lineAt(st, 17, 13, 17, 17));
  const r = applyLineChecks(st, cs, cs.map((c, i) => (i === k ? ans(c, 17.8, 13.3, 17.6, 17, "STEP") : null)));
  check("a line's end on a ridge slides along the ridge — it never pulls the ridge off its line", has(r.st, 17.8, 13) && !has(r.st, 17.8, 13.3) && has(r.st, 13, 13) && has(r.st, 21, 13), r.st.pts);
  // the ridge's own answers move that point sideways (the whole ridge 0.3 m down), not along
  const ka = cs.findIndex((c) => c.line === lineAt(st, 13, 13, 17, 13)), kb = cs.findIndex((c) => c.line === lineAt(st, 17, 13, 21, 13));
  const r2 = applyLineChecks(st, cs, cs.map((c, i) => (i === ka ? ans(c, 13, 13.3, 17, 13.3, "RIDGE") : i === kb ? ans(c, 17, 13.3, 21, 13.3, "RIDGE") : null)));
  check("…and the ridge's own answers move it sideways, the meeting point with it", has(r2.st, 17, 13.3) && has(r2.st, 13, 13.3) && has(r2.st, 21, 13.3), r2.st.pts);
}
{
  // a line that is not there (drawn across the south face), answered with none
  const FALSE: L[] = [...TRUE, [12, 16, 20, 17, "VALLEY"]];
  const st = drawing(FALSE);
  const cs = lineChecks(st, win, MPP);
  const k = cs.findIndex((c) => c.line === lineAt(st, 12, 16, 20, 17));
  const r = applyLineChecks(st, cs, cs.map((c, i) => (i === k ? NONE : null)));
  check("\"no line there\" takes the line out", r.dropped === 1 && lineAt(r.st, 12, 16, 20, 17) < 0 && r.st.lines.length === st.lines.length - 1, { dropped: r.dropped });
  const all = applyLineChecks(st, cs, cs.map(() => NONE));
  check("…but when most answers say so, the AI is misreading the pictures: nothing is taken out", all.dropped === 0 && all.st.lines.length === st.lines.length && all.used === cs.length, { dropped: all.dropped });
}
{
  const cs = lineChecks(truth, win, MPP);
  const k = cs.findIndex((c) => c.line === lineAt(truth, 13, 13, 21, 13));
  const far = applyLineChecks(truth, cs, cs.map((c, i) => (i === k ? ans(c, 13, 16.5, 21, 16.5, "RIDGE") : null)));
  const turned = applyLineChecks(truth, cs, cs.map((c, i) => (i === k ? ans(c, 14, 10, 20, 16, "RIDGE") : null)));
  const short = applyLineChecks(truth, cs, cs.map((c, i) => (i === k ? ans(c, 16, 13, 18, 13, "RIDGE") : null)));
  check("an answer about some other line — far off, turned round, a fraction of the length — is not taken", [far, turned, short].every((r) => r.used === 0 && r.moved === 0 && has(r.st, 13, 13) && has(r.st, 21, 13)), [far.used, turned.used, short.used]);
  const kh = cs.findIndex((c) => c.line === lineAt(truth, 6, 20, 13, 13));
  const named = applyLineChecks(truth, cs, cs.map((c, i) => (i === kh ? ans(c, 6, 20, 13, 13, "VALLEY") : null)));
  check("a line given back as another kind takes that kind (the heights have the last word after)", named.retyped === 1 && named.st.lines[lineAt(named.st, 6, 20, 13, 13)]?.type === "VALLEY" && named.moved === 0);
  const flipped = applyLineChecks(truth, cs, cs.map((c, i) => (i === kh ? ans(c, 13, 13, 6, 20, "HIP") : null)));
  check("…and one given the other way round is the same line", flipped.used === 1 && flipped.moved === 0 && flipped.retyped === 0);
}

// ── A whole run ─────────────────────────────────────────────────────────────────────────────────────────────────────
const E0 = 500000, N0 = 5280026;
const modelOf = (lines: L[]) => {
  const verts: Array<{ e: number; n: number }> = [], edges: Array<{ a: number; b: number; type: Kind }> = [];
  const id = (x: number, y: number) => { const k = verts.findIndex((v) => Math.abs(v.e - (E0 + x)) < 1e-6 && Math.abs(v.n - (N0 - y)) < 1e-6); if (k >= 0) return k; verts.push({ e: E0 + x, n: N0 - y }); return verts.length - 1; };
  for (const [x1, y1, x2, y2, t] of lines) edges.push({ a: id(x1, y1), b: id(x2, y2), type: t as Kind });
  return { vertices: verts, edges, totals: { predominantPitch: "6/12" } };
};
const asked: RoofAiRound[] = [];
const echoLines = (prompt: string) => prompt.split("\n").map((ln) => /^(EAVE|RAKE|RIDGE|HIP|VALLEY|STEP|WALL) (-?\d+),(-?\d+) (-?\d+),(-?\d+)$/.exec(ln)).filter((m): m is RegExpExecArray => !!m).map((m) => ({ x1: +m[2], y1: +m[3], x2: +m[4], y2: +m[5], type: m[1] as "EAVE" }));
// the stand-in AI: the whole-roof rounds hand the draft back as it is; up close on one line it sees the true line it
// lies along (the words say where the picture sits and its scale), or none
const insideTruth = TRUE.filter((t) => t[4] !== "EAVE");
const ai = (opts: { silent?: boolean } = {}): RoofAi => ({
  provider: "test", model: async () => "test-model", ready: () => true, cents: () => 1,
  async ask(round) {
    asked.push(round);
    const m = /^Line \d+ of \d+, close up: ONE line of this roof — \d+ × \d+ pixels, ([\d.]+) cm a pixel \(this picture's corner sits (-?[\d.]+) m right and (-?[\d.]+) m down/.exec(round.prompt);
    if (!m) return { drawing: { lines: echoLines(round.prompt), notRoof: [], notes: "" }, tokensIn: 1000, tokensOut: 200 };
    if (opts.silent) throw new Error("no answer");
    const mpp = Number(m[1]) / 100, x0 = Number(m[2]), y0 = Number(m[3]);
    const [l] = echoLines(round.prompt);
    const a = { x: x0 + l.x1 * mpp, y: y0 + l.y1 * mpp }, b = { x: x0 + l.x2 * mpp, y: y0 + l.y2 * mpp };
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    // the true line this one lies along (within 12° of it, both its ends within 1.3 m of that line's stretch): the
    // answer is the asked stretch laid on the true line, an end within 1.3 m of the true line's end put on that end
    const along = (t: L) => {
      const tl = Math.hypot(t[2] - t[0], t[3] - t[1]), u = { x: (t[2] - t[0]) / tl, y: (t[3] - t[1]) / tl };
      const foot = (p: EditPoint) => { const d = Math.max(0, Math.min(tl, (p.x - t[0]) * u.x + (p.y - t[1]) * u.y)); return { d, off: Math.hypot(p.x - (t[0] + u.x * d), p.y - (t[1] + u.y * d)) }; };
      const fa = foot(a), fb = foot(b);
      const cos = Math.abs(((b.x - a.x) * u.x + (b.y - a.y) * u.y) / len);
      if (cos < Math.cos((12 * Math.PI) / 180) || fa.off > 1.3 || fb.off > 1.3) return null;
      const end = (d: number) => (d < 1.3 ? 0 : d > tl - 1.3 ? tl : d);
      const da = end(fa.d), db = end(fb.d);
      return { p: { x: t[0] + u.x * da, y: t[1] + u.y * da }, q: { x: t[0] + u.x * db, y: t[1] + u.y * db }, type: t[4], off: fa.off + fb.off };
    };
    const cand = insideTruth.map(along).filter((c): c is NonNullable<ReturnType<typeof along>> => !!c).sort((p, q) => p.off - q.off)[0];
    if (!cand) return { drawing: { lines: [], notRoof: [], notes: "" }, tokensIn: 500, tokensOut: 50 };
    const px = (v: number, o: number) => (v - o) / mpp;
    return { drawing: { lines: [{ x1: px(cand.p.x, x0), y1: px(cand.p.y, y0), x2: px(cand.q.x, x0), y2: px(cand.q.y, y0), type: cand.type as "HIP" }], notRoof: [], notes: "" }, tokensIn: 500, tokensOut: 50 };
  },
});
// the draft: the ridge's east end and the two east hips' tops a metre off, and a valley drawn where there is none
const DRAFT: L[] = [...OFF, [11, 15.5, 19, 17.5, "VALLEY"]];
const input = { window: { e0: E0, n0: N0, widthM: W, heightM: H }, model: modelOf(DRAFT), photo: { width: PW, height: PH, rgb, mPerPx: MPP, from: "google" as const }, heights: hm };
// the inside lines against the true ones (the outline is the photo rules' work, not this look's)
const insideOf = (st: EditState): EditState => ({ pts: st.pts, lines: st.lines.filter((l) => l.type !== "EAVE" && l.type !== "RAKE") });
const score = (r: Awaited<ReturnType<typeof runAutoDraw>>) => (r.ok ? matchScore(insideOf(editFromTrace(r.draft.body, { e0: E0, n0: N0 })), insideOf(truth), 0.25) : null);

(async () => {
  const without = await runAutoDraw(input, ai(), { rounds: 2, longPx: 640, closeUps: 0, lineChecks: 0 });
  const plain = score(without);
  check("without the line-by-line look the run keeps the draft's faults (the end a metre off, the line that is not there)", !!plain && (plain.refCovered < 0.93 || plain.autoOnRef < 0.93), plain);
  check("…and its report says the lines were not looked at", without.ok && without.draft.report.lineChecks === 0);

  asked.length = 0;
  const steps: AutoStep[] = [];
  const run = await runAutoDraw(input, ai(), { rounds: 2, longPx: 640, closeUps: 0, lineChecks: 40, onStep: (s) => steps.push(s) });
  check("with it: it draws", run.ok, run.ok ? "" : run.reason);
  if (run.ok) {
    const ones = asked.filter((a) => /^Line \d+ of \d+, close up/.test(a.prompt));
    const rep = run.draft.report;
    check("…after the rounds every inside line is asked about once, on two pictures (the photo, the photo with the line), thinking lightly", ones.length === rep.lineChecks && ones.length >= 5 && ones.every((a) => a.images.length === 2 && a.effort === "low") && asked.length === 2 + ones.length, { asked: asked.length, ones: ones.length, rep: rep.lineChecks });
    const sc = score(run)!;
    check("…and the drawing ends on the true lines: the end that was off is on the hips' meeting point, the false valley is gone", sc.refCovered > 0.95 && sc.autoOnRef > 0.95 && sc.sameKind > 0.95, sc);
    check("…the report counts what the look did", (rep.lineChecksUsed ?? 0) === ones.length && (rep.linesMoved ?? 0) >= 3 && rep.linesDropped === 1, { used: rep.lineChecksUsed, moved: rep.linesMoved, dropped: rep.linesDropped });
    // what the waiting card is told, in order
    const keys = steps.map((s) => s.key);
    const lineSteps = steps.filter((s): s is Extract<AutoStep, { key: "lines" }> => s.key === "lines");
    check("…the waiting card is told each step in order: the rounds, each line as it is answered, then finishing", keys[0] === "round" && keys.filter((k) => k === "round").length === 2 && keys[keys.length - 1] === "finishing" && keys.indexOf("lines") > keys.lastIndexOf("round") && lineSteps[0].done === 0 && lineSteps[lineSteps.length - 1].done === ones.length && lineSteps.every((s) => s.of === ones.length), keys);
  }

  // an AI that does not answer the small questions: the rounds' drawing stands, and the report says so
  asked.length = 0;
  const quiet = await runAutoDraw(input, ai({ silent: true }), { rounds: 2, longPx: 640, closeUps: 0, lineChecks: 40 });
  check("lines with no answer leave the drawing as the rounds made it, said in the report", quiet.ok && quiet.draft.report.lineChecksUsed === 0 && quiet.draft.report.linesMoved === 0 && quiet.draft.report.notes.some((n) => /lines had no answer in time/.test(n)), quiet.ok ? quiet.draft.report.notes : "");
  // a run short of time never starts the look
  const rushed = await runAutoDraw(input, ai(), { rounds: 1, longPx: 640, closeUps: 0, lineChecks: 40, timeBudgetMs: 5_000 });
  check("with no time left the look is skipped, and said", rushed.ok && rushed.draft.report.lineChecks === 0 && rushed.draft.report.notes.some((n) => /not looked at one by one/.test(n)), rushed.ok ? rushed.draft.report.notes : "");

  // ── The job, as the waiting card reads it ─────────────────────────────────────────────────────────────────────────
  const T0 = Date.parse("2026-11-17T20:00:00.000Z");
  const job = (over: Partial<RoofDiagramJob> = {}): RoofDiagramJob => ({ v: 1, state: "running", startedAt: new Date(T0).toISOString(), at: new Date(T0).toISOString(), step: { key: "loading" }, ...over });
  check("no job on file reads as none", jobStatus(null, T0).state === "none");
  const going = jobStatus(job({ step: { key: "closeups", done: 2, of: 6 } }), T0 + 95_000);
  check("a job under way says how long it has run and where it is", going.state === "running" && going.seconds === 95 && going.step?.key === "closeups" && going.error === null, going);
  const dead = jobStatus(job(), T0 + JOB_STALE_MS + 1_000);
  check("a job still \"running\" past the server's limit has stopped: it reads as failed, to be started again", dead.state === "failed" && /ran out of time/.test(dead.error ?? ""), dead);
  const done = jobStatus(job({ state: "done", at: new Date(T0 + 221_000).toISOString(), step: { key: "finishing" } }), T0 + 900_000);
  check("a finished job says how long it took", done.state === "done" && done.seconds === 221 && done.error === null, done);
  const failed = jobStatus(job({ state: "failed", at: new Date(T0 + 12_000).toISOString(), error: "There is no aerial photo of this roof to draw on." }), T0 + 60_000);
  check("a failed one says why", failed.state === "failed" && /no aerial photo/.test(failed.error ?? ""));
  const order: JobStep[] = [{ key: "loading" }, { key: "round", round: 1, rounds: 2 }, { key: "round", round: 2, rounds: 2 }, { key: "closeups", done: 0, of: 6 }, { key: "closeups", done: 6, of: 6 }, { key: "lines", done: 0, of: 31 }, { key: "lines", done: 12, of: 31 }, { key: "lines", done: 31, of: 31 }, { key: "finishing" }];
  const shares = order.map(stepShare);
  check("the bar only goes forward through the steps, and never reads full before the end", shares.every((v, i) => i === 0 || v >= shares[i - 1]) && shares[0] > 0 && shares[shares.length - 1] < 1, shares);
  check("each step in plain words", stepWords({ key: "loading" }) === "Getting the roof's photo ready…" && stepWords({ key: "round", round: 1, rounds: 2 }) === "Looking at the whole roof — pass 1 of 2…" && stepWords({ key: "closeups", done: 2, of: 6 }) === "Zooming in, part by part — 3 of 6…" && stepWords({ key: "lines", done: 12, of: 31 }) === "Running each line — 13 of 31…" && stepWords({ key: "lines", done: 31, of: 31 }) === "Running each line — 31 of 31…" && stepWords({ key: "finishing" }) === "Putting the lines together…");
  check("the clock reads minutes and seconds", clock(0) === "0:00" && clock(75) === "1:15" && clock(301) === "5:01");
  check("what is kept reads back; junk does not", parseJob(JSON.stringify(job()))?.state === "running" && parseJob("{}") === null && parseJob("not json") === null && parseJob(JSON.stringify({ v: 1, state: "paused", startedAt: "x", step: { key: "loading" } })) === null && parseJob(null) === null);

  console.log(bad ? `\n${bad} FAILED` : "\nall ok");
  process.exit(bad ? 1 : 0);
})();
