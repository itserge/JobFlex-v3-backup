// THE HAND-TRACED ROOF LINES (2026-11-16, owner: "imagine that you're an artist … just draw the lines … the hips,
// valleys, edges", then "make this auto draw tool … for admin only"): a trace is cleaned before it is saved, its lines
// get their lengths along the roof at the main pitch, the editor's steps (snap to a point, split a line, join two
// points, move, retype, delete, tidy) do what they say, and the facet engine's lines can be taken as a start. Pure, on
// a made-up hip house.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/roof-trace.check.ts
import type { FacetModel } from "../../../src/lib/roofFacets/model";
import { cleanTrace, pitchRise, slopeFactor, traceFromEngine, traceLengthsFt, traceTotals, toWindow, fromWindow } from "../../../src/lib/roofTrace/trace";
import { EMPTY_EDIT, addPoint, compact, connect, deleteLine, editFromTrace, looseEnds, mergePoints, movePoint, nearestLine, nearestPoint, setType, splitLine, traceFromEdit } from "../../../src/lib/roofTrace/edit";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};
const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) <= tol;
const FT = 3.28084;

// ── Cleaning a trace before it is saved ─────────────────────────────────────────────────────────────────────────────
const E0 = 500000, N0 = 5280000;
const P = (e: number, n: number) => ({ e: E0 + e, n: N0 + n });
check("junk is refused: no points or lines", !cleanTrace(null).ok && !cleanTrace({ points: [] }).ok && !cleanTrace("x").ok);
check("a point with no place, a line to nowhere, an unknown kind are refused",
  !cleanTrace({ points: [{ e: "a", n: 1 }], lines: [] }).ok &&
  !cleanTrace({ points: [P(0, 0)], lines: [{ a: 0, b: 3, type: "EAVE" }] }).ok &&
  !cleanTrace({ points: [P(0, 0), P(5, 0)], lines: [{ a: 0, b: 1, type: "GUTTER" }] }).ok);
const messy = cleanTrace({ points: [P(0, 0), P(9, 9), P(10, 0), P(10, 0.01), P(0, 0)], lines: [{ a: 0, b: 2, type: "EAVE" }, { a: 2, b: 0, type: "EAVE" }, { a: 2, b: 3, type: "RAKE" }, { a: 0, b: 0, type: "HIP" }], source: "weird" });
check("a line twice, a line of no length and a line from a point to itself go; unused points go; points renumbered",
  messy.ok && messy.body.lines.length === 1 && messy.body.points.length === 2 && messy.body.lines[0].a === 0 && messy.body.lines[0].b === 1 && messy.body.source === "hand", messy);
check("a drawing spread wider than one lot is refused", !cleanTrace({ points: [P(0, 0), P(900, 0)], lines: [{ a: 0, b: 1, type: "EAVE" }] }).ok);
check("too many lines is refused", !cleanTrace({ points: [P(0, 0), P(1, 0)], lines: Array.from({ length: 3001 }, () => ({ a: 0, b: 1, type: "EAVE" })) }).ok);

// ── Lengths along the roof ──────────────────────────────────────────────────────────────────────────────────────────
check("pitch words to rise: 6/12 → 6, flat → 0, 6.5/12 → 6.5, nonsense → null", pitchRise("6/12") === 6 && pitchRise("flat") === 0 && pitchRise(" 6.5 / 12 ") === 6.5 && pitchRise("steep") === null && pitchRise(null) === null);
check("level lines keep their plan length; rakes climb the slope; hips and valleys half as steeply",
  slopeFactor("EAVE", 6) === 1 && slopeFactor("RIDGE", 12) === 1 && near(slopeFactor("RAKE", 12), Math.SQRT2) && near(slopeFactor("HIP", 12), Math.sqrt(1.5)) && near(slopeFactor("VALLEY", 6), Math.sqrt(1 + 0.125)) && slopeFactor("RAKE", null) === 1);
// a hip house traced: eaves round a 17 × 10 m box, ridge, four hips — the eave on the south drawn in three clicks
const house = {
  points: [P(0, 0), P(6, 0), P(11, 0), P(17, 0), P(17, 10), P(0, 10), P(5, 5), P(12, 5)],
  lines: [
    { a: 0, b: 1, type: "EAVE" as const }, { a: 1, b: 2, type: "EAVE" as const }, { a: 2, b: 3, type: "EAVE" as const },
    { a: 3, b: 4, type: "EAVE" as const }, { a: 4, b: 5, type: "EAVE" as const }, { a: 5, b: 0, type: "EAVE" as const },
    { a: 6, b: 7, type: "RIDGE" as const },
    { a: 0, b: 6, type: "HIP" as const }, { a: 3, b: 7, type: "HIP" as const }, { a: 4, b: 7, type: "HIP" as const }, { a: 5, b: 6, type: "HIP" as const },
  ],
};
const tt = traceTotals(house, 6);
check("feet: eaves round the box, the ridge, four hips at 6/12", near(tt.feet.EAVE, (17 * 2 + 10 * 2) * FT, 1e-6) && near(tt.feet.RIDGE, 7 * FT, 1e-6) && near(tt.feet.HIP, 4 * Math.hypot(5, 5) * FT * Math.sqrt(1 + 0.125), 1e-6), tt.feet);
check("runs: the south eave drawn in three clicks counts once — four eaves, one ridge, four hips", tt.count.EAVE === 4 && tt.count.RIDGE === 1 && tt.count.HIP === 4, tt.count);
check("each line's length in the trace's order", traceLengthsFt(house, 6).length === house.lines.length && near(traceLengthsFt(house, 6)[0], 6 * FT, 1e-9));

// ── The editor's steps ─────────────────────────────────────────────────────────────────────────────────────────────
const W = { e0: E0 - 5, n0: N0 + 15 };
check("photo metres and map metres there and back", (() => { const q = toWindow(P(3, 4), W); const b = fromWindow(q, W); return near(q.x, 8) && near(q.y, 11) && near(b.e, E0 + 3) && near(b.n, N0 + 4); })());
let st = EMPTY_EDIT;
const step = <T,>(r: [typeof st, T]): T => { st = r[0]; return r[1]; };
const k0 = step(addPoint(st, { x: 0, y: 0 }));
const k1 = step(addPoint(st, { x: 10, y: 0 }));
st = connect(st, k0, k1, "EAVE");
check("a line between two points; the same line again, or a point to itself, adds nothing", st.lines.length === 1 && connect(st, k1, k0, "RAKE") === st && connect(st, k0, k0, "EAVE") === st);
check("a click near a point lands on it; far away lands on nothing; points no line uses are not found",
  nearestPoint(st, 0.2, 0.1, 0.5) === k0 && nearestPoint(st, 5, 5, 0.5) === -1 && (() => { const [s2, k] = addPoint(st, { x: 3, y: 3 }); return nearestPoint(s2, 3, 3, 0.5) === -1 && k === 2; })());
const hit = nearestLine(st, 4, 0.3, 0.5);
check("a click near a line finds it and the foot of the click on it", !!hit && hit.i === 0 && near(hit.at.x, 4) && near(hit.at.y, 0) && nearestLine(st, 4, 3, 0.5) === null);
const k2 = step(splitLine(st, 0, { x: 4, y: 0.2 }));
check("a line split where a new one meets it: two lines of its kind, the new point on the line", st.lines.length === 2 && st.lines.every((l) => l.type === "EAVE") && near(st.pts[k2].y, 0) && near(st.pts[k2].x, 4));
const k3 = step(addPoint(st, { x: 4, y: 5 }));
st = connect(st, k2, k3, "VALLEY");
check("a loose end is counted until it is joined", looseEnds(st) === 3);
st = movePoint(st, k3, { x: 4.1, y: 5.2 });
check("a point moved; its line follows", near(st.pts[st.lines[2].b].x, 4.1));
st = setType(st, 2, "HIP");
check("a line retyped", st.lines[2].type === "HIP" && setType(st, 2, "HIP") === st);
const k4 = step(addPoint(st, { x: 10, y: 5 }));
const merged = mergePoints(st, k3, k4);
check("a point dropped on another joins it: its lines now end there", merged.lines.length === 3 && merged.lines[2].a === k2 && merged.lines[2].b === k4);
check("…a line between the two goes; a line that would be drawn twice goes", mergePoints(merged, k2, k1).lines.length === 2 && mergePoints(st, k3, k1).lines.length === 2);
const deleted = deleteLine(st, 2);
check("a line deleted", deleted.lines.length === 2 && compact(deleted).pts.length === 3);
const tidy = compact({ pts: [{ x: 9, y: 9 }, ...st.pts], lines: st.lines.map((l) => ({ ...l, a: l.a + 1, b: l.b + 1 })) });
check("tidy: points no line uses go, the rest renumbered", tidy.pts.length === 4 && tidy.lines.every((l) => l.a < 4 && l.b < 4));
const body = traceFromEdit(st, W, "hand");
const back = editFromTrace(body, W);
check("the editor's drawing to a trace and back: same lines, same places", body.lines.length === 3 && back.lines.length === 3 && near(back.pts[back.lines[2].b].x, 4.1, 1e-6));

// ── Starting from the facet engine's lines ─────────────────────────────────────────────────────────────────────────
const V: Array<[number, number]> = [[0, 0], [17, 0], [17, 10], [0, 10], [5, 5], [12, 5]];
const engineEdges: FacetModel["edges"] = [
  { a: 0, b: 1, type: "EAVE", lengthFt: 17 * FT, left: 0, right: -1 }, { a: 1, b: 2, type: "EAVE", lengthFt: 10 * FT, left: 3, right: -1 },
  { a: 2, b: 3, type: "EAVE", lengthFt: 17 * FT, left: 1, right: -1 }, { a: 3, b: 0, type: "EAVE", lengthFt: 10 * FT, left: 2, right: -1 },
  { a: 4, b: 5, type: "RIDGE", lengthFt: 7 * FT, left: 0, right: 1 },
  { a: 0, b: 4, type: "HIP", lengthFt: 25, left: 0, right: 2 }, { a: 1, b: 5, type: "HIP", lengthFt: 25, left: 0, right: 3 },
  { a: 2, b: 5, type: "HIP", lengthFt: 25, left: 1, right: 3 }, { a: 3, b: 4, type: "HIP", lengthFt: 25, left: 1, right: 2 },
];
const fromEngine = traceFromEngine({ vertices: V.map(([e, n]) => P(e, n)), edges: engineEdges });
check("the engine's lines as a start: every edge, its kind kept, marked as the engine's", fromEngine.lines.length === 9 && fromEngine.lines.filter((l) => l.type === "HIP").length === 4 && fromEngine.source === "engine");

// The roof report drew a saved trace until 2026-11-19 — on the photo, in its lines drawing, its lines table and its
// order list. The report has no drawing any more (owner: "forget about roof diagram … professional roof report without
// diagram"; qa/tests/logic/roof-report.check.ts), so nothing of a trace reaches it and nothing is checked here.
console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
