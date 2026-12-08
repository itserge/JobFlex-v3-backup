// Lawn estimator — the pencil's geometry (2026-11-16): a wobbly loop made a clean area, the overshoot past the start
// cut off, a figure eight kept to its bigger loop, closing when the pencil comes back to the start (and not on a pause
// there), a point laid onto another area's edge or corner, and one stroke across a locked area's edge pushing it out,
// pulling it in or redrawing most of it.
//   npx tsx qa/tests/logic/lawn-pencil.check.ts
import { areaPx, closesAt, PENCIL, reshapeRing, snapPoint, tidyRing, untangle } from "../../../src/lib/lawn/pencil";
import { notMowedInside, ringSqft, shapeAreas, type LawnShape } from "../../../src/lib/lawn/shapes";
import { encodeLabels, type LawnSite } from "../../../src/lib/lawn/site";
import { fromPx, type Grid } from "../../../src/lib/lawn/geo";
import { CLS } from "../../../src/lib/lawn/classify";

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

/* Grass drawn round the house and the drive (2026-11-16 — the owner's first area took both in): they come out as "not
   mowed" areas, read from the photo, and the grass counts only grass. A 0.3 m grid, 200 × 200 px. */
{
  const W = 200;
  const H = 200;
  const grid: Grid = { box: [0, 0, 60, 60], w: W, h: H, gsdM: 0.3, lat: 0 };
  const L = new Uint8Array(W * H).fill(CLS.LAWN);
  const block = (x0: number, y0: number, x1: number, y1: number, c: number) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) L[y * W + x] = c;
  };
  block(80, 60, 120, 100, CLS.BUILDING); // a 12 × 12 m house
  block(125, 60, 140, 160, CLS.HARD); // a 4.5 × 30 m drive
  block(60, 130, 70, 140, CLS.WATER); // a 3 × 3 m pool
  block(150, 40, 153, 43, CLS.HARD); // a speck of paving — too small to bother with
  const ringPx = [[40, 30], [170, 30], [170, 180], [40, 180]].map(([x, y]) => fromPx(grid, { x, y }));
  const site = { v: 1, grid, lot: { ring: ringPx, source: "parcel", parcelId: null, acreage: null, stories: null }, labels: encodeLabels(L), readLabels: encodeLabels(L) } as unknown as LawnSite;
  const sqPx = (0.3 * 3.280839895) ** 2;
  const lawn: LawnShape = { id: "g1", kind: "lawn", name: "Front lawn", ring: ringPx };
  const out = notMowedInside(site, lawn.ring, ["Front lawn"]);
  const named = (w: string) => out.find((x) => x.name === w);
  const house = named("House");
  const drive = named("Drive & paving");
  const pool = named("Pool");
  check("the house inside the grass comes out as its own area", !!house && house.kind === "cut" && near(ringSqft(house.ring), 40 * 40 * sqPx, 0.12), house && Math.round(ringSqft(house.ring)));
  check("… and the drive", !!drive && near(ringSqft(drive.ring), 15 * 100 * sqPx, 0.12), drive && Math.round(ringSqft(drive.ring)));
  check("… and the pool", !!pool && near(ringSqft(pool.ring), 10 * 10 * sqPx, 0.3), pool && Math.round(ringSqft(pool.ring)));
  check("a speck of paving is left alone", out.length === 3, out.map((x) => x.name));
  const a = shapeAreas(site, [lawn, ...out]);
  const cutSum = out.reduce((t, x) => t + ringSqft(x.ring), 0);
  check("the grass counts only grass", near(a.lawnSqft, ringSqft(lawn.ring) - cutSum, 0.02), { lawn: a.lawnSqft, drawn: Math.round(ringSqft(lawn.ring)), cut: Math.round(cutSum) });
  const outside = notMowedInside(site, [[10, 10], [35, 10], [35, 25], [10, 25]].map(([x, y]) => fromPx(grid, { x, y })));
  check("grass with nothing in it takes nothing out", outside.length === 0, outside.map((x) => x.name));
}

// A driveway or a roof drawn free hand (2026-11-20): what is built has straight sides, so more of the hand's wander is
// taken out of its line than out of a lawn's — a wobbly rectangle comes out as its four sides, the same size.
{
  console.log("── something built, drawn free hand");
  const wob: Array<{ x: number; y: number }> = [];
  const side = (ax: number, ay: number, bx: number, by: number) => {
    for (let i = 0; i < 40; i++) {
      const t = i / 40;
      // the hand wanders up to a pixel and a half off the side
      const w = 1.5 * Math.sin(i * 0.9 + ax * 0.01);
      const nx = -(by - ay) / Math.hypot(bx - ax, by - ay);
      const ny = (bx - ax) / Math.hypot(bx - ax, by - ay);
      wob.push({ x: ax + (bx - ax) * t + nx * w, y: ay + (by - ay) * t + ny * w });
    }
  };
  side(100, 100, 400, 100);
  side(400, 100, 400, 300);
  side(400, 300, 100, 300);
  side(100, 300, 100, 100);
  const asLawn = tidyRing(wob);
  const asBuilt = tidyRing(wob, PENCIL.tolBuiltPx);
  check("drawn as a lawn the line keeps the hand's turns", asLawn.length > 12, asLawn.length);
  check("drawn round something built it comes out as a few straight sides", asBuilt.length >= 4 && asBuilt.length <= 8, asBuilt.length);
  check("… the same size, within two parts in a hundred", near(areaPx(asBuilt), 300 * 200, 0.02), Math.round(areaPx(asBuilt)));
}

if (bad) {
  console.log(`\n${bad} failed`);
  process.exit(1);
}
console.log("\nall pencil checks passed");
