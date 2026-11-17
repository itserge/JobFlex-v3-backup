// Lawn estimator — the pencil's geometry (2026-11-16): a wobbly loop made a clean area, the overshoot past the start
// cut off, a figure eight kept to its bigger loop, closing when the pencil comes back to the start (and not on a pause
// there), a point laid onto another area's edge or corner, and one stroke across a locked area's edge pushing it out,
// pulling it in or redrawing most of it.
//   npx tsx qa/tests/logic/lawn-pencil.check.ts
import { areaPx, closesAt, reshapeRing, snapPoint, tidyRing, untangle } from "../../../src/lib/lawn/pencil";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
};
const near = (a: number, b: number, tolShare: number) => Math.abs(a - b) <= Math.abs(b) * tolShare;
type P = { x: number; y: number };

let seed = 7;
const jitter = (amp: number) => {
  seed = (seed * 16807) % 2147483647;
  return ((seed / 2147483647) * 2 - 1) * amp;
};
/** A hand-drawn circle: `turns` of it, a point every ~2.5 px, wobbling by `wob` px. */
const circle = (cx: number, cy: number, r: number, turns = 1, wob = 1.2): P[] => {
  const n = Math.round((2 * Math.PI * r * turns) / 2.5);
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 2 * Math.PI * turns;
    return { x: cx + r * Math.cos(a) + jitter(wob), y: cy + r * Math.sin(a) + jitter(wob) };
  });
};

/* A wobbly loop → a clean area. */
{
  const raw = circle(300, 300, 150);
  const r = tidyRing(raw);
  check("a hand-drawn circle keeps its area (within 2%)", near(areaPx(r), Math.PI * 150 * 150, 0.02), { got: Math.round(areaPx(r)), want: Math.round(Math.PI * 150 * 150) });
  check("… with far fewer corners than points drawn", r.length < raw.length / 3 && r.length >= 12, { drawn: raw.length, kept: r.length });
}

/* The loop that came back past its start. */
{
  const raw = circle(300, 300, 150, 1.18);
  const r = tidyRing(raw);
  check("an overshoot past the start is cut off (area within 3% of the circle)", near(areaPx(r), Math.PI * 150 * 150, 0.03), { got: Math.round(areaPx(r)) });
}

/* A figure eight: the bigger loop stays. */
{
  const big = circle(200, 300, 120, 1, 0);
  const small = circle(380, 300, 60, 1, 0).map((p) => ({ x: 2 * 380 - p.x, y: p.y }));
  // Joined at the waist into one crossing path.
  const eight = [...big, ...small];
  const r = untangle(eight);
  check("a figure eight keeps its bigger loop", areaPx(r) > Math.PI * 100 * 100 && areaPx(r) < Math.PI * 130 * 130, { got: Math.round(areaPx(r)) });
}

/* Closing by coming back. */
{
  const loop = circle(300, 300, 150, 0.97, 0);
  check("lifting near the start after going round closes it", closesAt(loop, { x: 300 + 150 + 5, y: 300 - 6 }));
  const pause = [{ x: 300, y: 300 }, { x: 310, y: 302 }, { x: 318, y: 305 }];
  check("a short scribble at the start doesn't", !closesAt(pause, { x: 302, y: 301 }));
  check("lifting far from the start doesn't", !closesAt(loop, { x: 300, y: 300 }));
}

/* Snapping onto the other areas. */
{
  const lawn: P[] = [{ x: 100, y: 100 }, { x: 400, y: 100 }, { x: 400, y: 400 }, { x: 100, y: 400 }];
  const e = snapPoint({ x: 250, y: 106 }, [lawn]);
  check("a point 6 px from an edge goes onto it", e.snapped && e.p.y === 100 && e.p.x === 250, e);
  const c = snapPoint({ x: 108, y: 405 }, [lawn]);
  check("a point near a corner goes onto the corner", c.snapped && c.p.x === 100 && c.p.y === 400, c);
  const f = snapPoint({ x: 250, y: 130 }, [lawn]);
  check("a point 30 px off stays where it was drawn", !f.snapped && f.p.y === 130, f);
}

/* One stroke across the edge. */
{
  const sq: P[] = [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 300 }, { x: 100, y: 300 }];
  const A = areaPx(sq);
  // Out past the top edge between x 150 and 250, 40 px.
  const out: P[] = [{ x: 150, y: 102 }, { x: 150, y: 60 }, { x: 200, y: 58 }, { x: 250, y: 60 }, { x: 250, y: 101 }];
  const r1 = reshapeRing(sq, out);
  check("a stroke out past the edge takes more in", !!r1 && near(areaPx(r1), A + 100 * 41, 0.04), { got: r1 && Math.round(areaPx(r1)), want: A + 4100 });
  // In from the right edge, 50 px deep, y 150–250.
  const into: P[] = [{ x: 301, y: 150 }, { x: 250, y: 150 }, { x: 250, y: 250 }, { x: 299, y: 250 }];
  const r2 = reshapeRing(sq, into);
  check("a stroke in from the edge leaves some out", !!r2 && near(areaPx(r2), A - 50 * 100, 0.04), { got: r2 && Math.round(areaPx(r2)), want: A - 5000 });
  // Most of the outline redrawn: from the top edge round three sides, wider, to the bottom edge.
  const most: P[] = [{ x: 120, y: 100 }, { x: 120, y: 60 }, { x: 340, y: 60 }, { x: 340, y: 340 }, { x: 120, y: 340 }, { x: 120, y: 300 }];
  const r3 = reshapeRing(sq, most);
  check("a stroke round most of it redraws those sides", !!r3 && areaPx(r3) > A * 1.4, { got: r3 && Math.round(areaPx(r3)) });
  const loose: P[] = [{ x: 200, y: 160 }, { x: 260, y: 200 }];
  check("a stroke that doesn't start on the edge is not a reshape", reshapeRing(sq, loose) === null);
}

if (bad) {
  console.log(`\n${bad} failed`);
  process.exit(1);
}
console.log("\nall pencil checks passed");
