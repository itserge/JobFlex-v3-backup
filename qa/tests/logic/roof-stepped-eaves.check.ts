// THE OWNER'S RULES OF 2026-11-17 (a roof in Redmond: "there is like missing some valleys"; "Yes, add those three
// rules"), on made-up roofs whose heights are true roof geometry — every point as high as its distance to the nearest
// edge (all slopes alike: a hip at every outer corner, a valley at every inside corner):
//   1. a stepped eave: the hip from the step's outer corner (drawn by the draft as step flashing) is made a hip, and the
//      valley from its inside corner, which the draft has not got, is followed along the photo's crease and added;
//   2. a dark low gap between two wings that the draft's edge runs straight across is cut out: the edge steps in round
//      it, the line drawn in the gap goes, a line ending in it ends on the new edge;
//   3. a flashing line with a higher roof's eave and gutter along it carries the eave — kept through the editor's
//      steps and saving, counted as eave and as flashing.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/roof-stepped-eaves.check.ts
import { grayFrom, type HeightMap } from "../../../src/lib/roofTrace/autoDraw";
import { compact, editFromTrace, mergePoints, setType, splitLine, traceFromEdit, type EditPoint, type EditState } from "../../../src/lib/roofTrace/edit";
import { cutEdgeGaps, eavesOverFlashing, steppedEaves, type Gutter } from "../../../src/lib/roofTrace/photoRules";
import { cleanTrace, traceTotals } from "../../../src/lib/roofTrace/trace";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;
const GROUND = 100;

/**
 * A made-up lot: the house laid out in its own metres (u along, v across, v south), turned `deg`, as photo and heights.
 * The house is rectangles, each under a hip roof of the same pitch; where they meet, the higher roof is the roof — the
 * way a real roof over a stepped wall is built (a hip at each outer corner, a valley where two roofs meet).
 */
function lot(rects: Array<[number, number, number, number]>, deg: number, W: number, H: number, extra?: (u: number, v: number) => [number, number, number] | null) {
  const th = (deg * Math.PI) / 180, O = { x: 6, y: 2 };
  const toWorld = (u: number, v: number): EditPoint => ({ x: O.x + u * Math.cos(th) - v * Math.sin(th), y: O.y + u * Math.sin(th) + v * Math.cos(th) });
  const toLocal = (x: number, y: number) => { const dx = x - O.x, dy = y - O.y; return { u: dx * Math.cos(th) + dy * Math.sin(th), v: -dx * Math.sin(th) + dy * Math.cos(th) }; };
  const inside = (u: number, v: number) => rects.some(([u0, v0, u1, v1]) => u >= u0 && u <= u1 && v >= v0 && v <= v1);
  const hipH = (u: number, v: number) => Math.max(-Infinity, ...rects.filter(([u0, v0, u1, v1]) => u >= u0 && u <= u1 && v >= v0 && v <= v1).map(([u0, v0, u1, v1]) => 0.5 * Math.min(u - u0, u1 - u, v - v0, v1 - v)));
  // near the house's edge: some point 13 cm away is off the house
  const edgeDist = (u: number, v: number) => ([[0.13, 0], [-0.13, 0], [0, 0.13], [0, -0.13], [0.09, 0.09], [-0.09, 0.09], [0.09, -0.09], [-0.09, -0.09]].some(([du, dv]) => !inside(u + du, v + dv)) ? 0 : 1);
  const roofH = (u: number, v: number) => (inside(u, v) ? GROUND + 3 + hipH(u, v) : GROUND);
  const hm: HeightMap = { at: (x, y) => (x < 0 || y < 0 || x > W || y > H ? null : roofH(toLocal(x, y).u, toLocal(x, y).v)), ground: GROUND };
  const MPP = 0.1, PW = W / MPP, PH = H / MPP;
  const rgb = new Uint8Array(PW * PH * 3);
  const sun = [-0.55, 0.45, 0.7];
  for (let py = 0; py < PH; py++) for (let px = 0; px < PW; px++) {
    const s = [0, 0, 0];
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      const L = toLocal((px + (i + 0.5) / 2) * MPP, (py + (j + 0.5) / 2) * MPP);
      const ex = extra?.(L.u, L.v);
      let c: [number, number, number];
      if (ex) c = ex;
      else if (!inside(L.u, L.v)) c = [112, 128, 94];
      else if (edgeDist(L.u, L.v) < 0.13) c = [236, 236, 232]; // the gutter round every eave
      else {
        // each face lit by the way it faces
        const e = 0.05, hx = (roofH(L.u + e, L.v) - roofH(L.u - e, L.v)) / (2 * e), hy = (roofH(L.u, L.v + e) - roofH(L.u, L.v - e)) / (2 * e);
        const gx = hx * Math.cos(th) - hy * Math.sin(th), gy = hx * Math.sin(th) + hy * Math.cos(th);
        const nl = Math.hypot(gx, gy, 1), lit = Math.max(0, (-gx * sun[0] - gy * sun[1] + sun[2]) / (nl * Math.hypot(...sun)));
        const v = 60 + 150 * lit;
        c = [v, v, v + 6];
      }
      s[0] += c[0]; s[1] += c[1]; s[2] += c[2];
    }
    for (let k = 0; k < 3; k++) rgb[(py * PW + px) * 3 + k] = Math.round(s[k] / 4);
  }
  return { toWorld, toLocal, hm, gray: grayFrom(rgb, PW, PH, MPP), W, H };
}
type L = [number, number, number, number, string];
const drawing = (toWorld: (u: number, v: number) => EditPoint, lines: L[]): EditState => {
  const st: EditState = { pts: [], lines: [] };
  const at = (p: EditPoint) => { const k = st.pts.findIndex((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1e-6); if (k >= 0) return k; st.pts.push(p); return st.pts.length - 1; };
  for (const [u1, v1, u2, v2, t] of lines) st.lines.push({ a: at(toWorld(u1, v1)), b: at(toWorld(u2, v2)), type: t as EditState["lines"][number]["type"] });
  return st;
};

// ── 1. A stepped eave: the eave steps out a metre at u = 8 (outer corner 8,2 — inside corner 8,3) ─────────────────
const S = lot([[0, 3, 20, 13], [8, 2, 20, 13]], 20, 34, 30);
const draft = drawing(S.toWorld, [
  [0, 3, 8, 3, "EAVE"], [8, 3, 8, 2, "RAKE"], [8, 2, 20, 2, "EAVE"], [20, 2, 20, 13, "EAVE"], [20, 13, 0, 13, "EAVE"], [0, 13, 0, 3, "EAVE"],
  // the draft's one line at the step: the hip from the outer corner, called step flashing
  [8, 2, 13, 7, "STEP"],
]);
const se = steppedEaves(draft, S.hm, S.gray);
const loc = (st: EditState, i: number) => [S.toLocal(st.pts[st.lines[i].a].x, st.pts[st.lines[i].a].y), S.toLocal(st.pts[st.lines[i].b].x, st.pts[st.lines[i].b].y)];
const hip = se.st.lines.findIndex((l, i) => { const [a, b] = loc(se.st, i); return l.type === "HIP" && ((near(a.u, 8, 0.05) && near(a.v, 2, 0.05)) || (near(b.u, 8, 0.05) && near(b.v, 2, 0.05))); });
check("1 · the line from the step's outer corner, called step flashing, is made a hip", se.retyped >= 1 && hip >= 0, { retyped: se.retyped });
const valley = se.st.lines.findIndex((l, i) => { const [a, b] = loc(se.st, i); return l.type === "VALLEY" && ((near(a.u, 8, 0.05) && near(a.v, 3, 0.05)) || (near(b.u, 8, 0.05) && near(b.v, 3, 0.05))); });
check("…the valley from its inside corner, missing in the draft, is added", se.added >= 1 && valley >= 0, { added: se.added, missing: se.missing.length });
if (valley >= 0) {
  const [a, b] = loc(se.st, valley);
  const from = near(a.u, 8, 0.05) ? a : b, to = from === a ? b : a;
  const ang = (Math.atan2(to.v - from.v, to.u - from.u) * 180) / Math.PI, length = Math.hypot(to.u - from.u, to.v - from.v);
  check("…running into the roof beside the hip (45°, within 5°), along the photo's crease for metres", near(ang, 45, 5) && length >= 2.5, { ang, length });
}
const again = steppedEaves(se.st, S.hm, S.gray);
check("…and read again, nothing more to add or change", again.added === 0 && again.retyped === 0, { added: again.added, retyped: again.retyped });

// ── 2. A dark low gap between two wings, the draft's edge straight across it ───────────────────────────────────────
// the true house: wings u 0–6 and 14–20 reach v = 4; between them the main block's eave is set back to v = 5; the
// gap u 6–14, v 4–5 is ground in shade
const gapLot = lot([[0, 4, 6, 13], [14, 4, 20, 13], [6, 5, 14, 13]], 15, 32, 26, (u, v) => (u > 6 && u < 14 && v > 4 && v < 5 ? [30, 34, 44] : null));
const gapDraft = drawing(gapLot.toWorld, [
  [0, 4, 20, 4, "EAVE"], [20, 4, 20, 13, "EAVE"], [20, 13, 0, 13, "EAVE"], [0, 13, 0, 4, "EAVE"],
  [7, 4.5, 13, 4.5, "WALL"], // a line the draft put in the gap
  [6.5, 4.4, 10, 8.5, "HIP"], // a line from inside the gap into the roof
]);
const gc = cutEdgeGaps(gapDraft, gapLot.gray, gapLot.hm, gapLot.W, gapLot.H);
const gl = gc.st.pts.map((p) => gapLot.toLocal(p.x, p.y));
const has = (u: number, v: number, tol = 0.35) => gl.some((p) => near(p.u, u, tol) && near(p.v, v, tol));
check("2 · the edge drawn straight across the gap is cut back round it (corners at the gap's ends, a metre in)", gc.cut === 1 && has(6, 4) && has(6, 5) && has(14, 5) && has(14, 4), { cut: gc.cut, pts: gl });
check("…the line drawn in the gap goes", !gc.st.lines.some((l) => l.type === "WALL"));
const hipEnd = gc.st.lines.filter((l) => l.type === "HIP").map((l) => [gl[l.a], gl[l.b]]).flat().find((p) => p.v < 6);
check("…and the line from the gap into the roof now starts on the new edge", !!hipEnd && near(hipEnd.v, 5, 0.2), hipEnd);
const roofOnly = cutEdgeGaps(drawing(gapLot.toWorld, [[0, 4, 6, 4, "EAVE"], [6, 4, 6, 5, "EAVE"], [6, 5, 14, 5, "EAVE"], [14, 5, 14, 4, "EAVE"], [14, 4, 20, 4, "EAVE"], [20, 4, 20, 13, "EAVE"], [20, 13, 0, 13, "EAVE"], [0, 13, 0, 4, "EAVE"]]), gapLot.gray, gapLot.hm, gapLot.W, gapLot.H);
check("…an edge already going round it is left alone", roofOnly.cut === 0);

// ── 3. The eave of a higher roof along a flashing line ─────────────────────────────────────────────────────────────
const two: EditState = { pts: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 5 }], lines: [{ a: 0, b: 1, type: "WALL" }, { a: 1, b: 2, type: "EAVE" }] };
const insideGutter: Gutter = { a: { x: 0.2, y: 0.05 }, b: { x: 5.8, y: 0.05 }, len: 5.6, strength: 90, inside: true };
const ef = eavesOverFlashing(two, [insideGutter]);
check("3 · a wall-flashing line with an inside gutter along it carries the higher roof's eave", ef.marked === 1 && ef.st.lines[0].eave === true && !ef.st.lines[1].eave);
check("…an outside gutter (the roof's own edge) does not", eavesOverFlashing(two, [{ ...insideGutter, inside: false }]).marked === 0);
const split = splitLine(ef.st, 0, { x: 3, y: 0 })[0];
check("…kept through the editor's steps: a split keeps it on both halves, a join keeps it", split.lines.filter((l) => l.eave).length === 2 && mergePoints(split, 3, 0).lines.some((l) => l.eave) && compact(split).lines.filter((l) => l.eave).length === 2);
check("…retyped to a kind that has no eave over it (a hip), it goes; to step flashing, it stays", !setType(ef.st, 0, "HIP").lines[0].eave && setType(ef.st, 0, "STEP").lines[0].eave === true);
const W0 = { e0: 500000, n0: 5280000 };
const body = traceFromEdit(ef.st, W0, "auto");
const cleaned = cleanTrace(body);
check("…saved and read back with it", cleaned.ok && cleaned.body.lines.some((l) => l.type === "WALL" && l.eave === true) && editFromTrace(body, W0).lines.some((l) => l.eave));
check("…a saved eave mark on a kind that cannot have one is dropped", (() => { const c = cleanTrace({ points: [{ e: 0, n: 0 }, { e: 5, n: 0 }], lines: [{ a: 0, b: 1, type: "HIP", eave: true }], source: "hand" }); return c.ok && !c.body.lines[0].eave; })());
const tot = traceTotals(body, 6);
check("…counted twice: 6 m (19.7 ft) of wall flashing and the same as eave, with the gable's own eave", near(tot.feet.WALL, 19.69, 0.05) && near(tot.feet.EAVE, 19.69 + 16.4, 0.1), tot.feet);
const unmarked = eavesOverFlashing(ef.st, []);
check("…and a mark no gutter supports any more is taken off", unmarked.marked === 0 && !unmarked.st.lines[0].eave);

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
