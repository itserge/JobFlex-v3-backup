// A DECK SEEN FROM ITS LEFT SIDE (2026-12-07) — pure.
//
// Owner: "make sure the direction can change on any shape, anywhere". A deck whose joists run ALONG the house is
// framed by the one engine as the same deck seen from its left side (lib/deck/frame turnedFrame): there the joists run
// out from that view's own back line like any deck's, and every piece is laid back on the plan with x and y changed
// over. That was one plain rectangle only. This file gives the side view of EVERY outline:
//
//   · a rectangle, bowed or not, is a rectangle seen from its side too — its bows change sides with it;
//   · any other outline (an L, a deck in parts along the wall or round the house's corner, a front set part by part,
//     corners cut at an angle) is given as GEOMETRY the engine frames directly: its rectangles, its edges, its ring
//     and its cut corners, all in the side view's axes — x out from the real house, y along it.
//
// THE RECTANGLES. The plan's own rectangles stand side by side along the house, each from its back to its front (the
// joists run that way). Seen from the side the deck is cut the other way: into BANDS out from the house — a new band
// wherever the back or the front steps — and each band into the stretches of deck it crosses. Each stretch is one
// rectangle whose joists run along the house from its left end to its right end, on beams of its own that run out
// from the house; two stretches of one band with a gap between them (a notch in the front, a bump-out of the wall,
// a deck that wraps both ends of the house) are two rectangles on one stretch of x — the engine frames each.
//
// THE CUT CORNERS. A corner of the real front cut at 45° lies, seen from the side, on the deck's far (right) edge at
// one END of the joists: the far end for a right-hand corner, the NEAR end for a left-hand one (`back`).

import { frontClips, shapeAreaSqFt, shapeBows, shapeEdges, shapeOutline, shapeZones, type DeckEdge, type DeckShape, type FrontClip, type Placement, type Zone } from "./design";

/** An outline as the frame engine reads it, when it is not one of the design's own shapes (a deck seen from its side). */
export interface FrameGeom {
  /** The rectangles the joists span, each from its near end (`y0`) to its far end (`y1`). Two may share a stretch of x. */
  zones: Zone[];
  edges: DeckEdge[];
  /** The outline as a ring, the deck on each edge's left (as design shapeOutline gives it). */
  outline: Array<{ x: number; y: number }>;
  /** The corners cut at an angle, at either end of the joists. */
  clips: FrontClip[];
  areaSqFt: number;
}

/** The side of the deck an edge is, as the side view sees it: the house's wall stands on ITS left. */
export const SIDE_SEEN: Record<DeckEdge["side"], DeckEdge["side"]> = { back: "left", front: "right", left: "back", right: "front" };
/** …and a side the side view names, back on the plan. */
export const SIDE_ON_PLAN: Record<DeckEdge["side"], DeckEdge["side"]> = { left: "back", right: "front", back: "left", front: "right" };

/** The plan's edges as the side view has them. `open`: every edge an open one (the frame is built standing free). */
export function sideEdges(edges: readonly DeckEdge[], open = false): DeckEdge[] {
  return edges.map((e) => ({ ...e, x0: e.y0, y0: e.x0, x1: e.y1, y1: e.x1, side: SIDE_SEEN[e.side], ...(open ? { house: false } : {}) }));
}

/** A cut corner of the plan's front as the side view has it — and back again. */
export function sideClip(k: FrontClip): FrontClip {
  return { x: k.y, y: k.x, dir: -1, c: k.c, ...(k.dir === 1 ? { back: true as const } : {}) };
}
export function planClip(k: FrontClip): FrontClip {
  return { x: k.y, y: k.x, dir: k.back ? 1 : -1, c: k.c };
}

/** The plan's rectangles cut into the side view's: bands out from the house, each stretch of deck in a band one rectangle. */
export function sideZones(zones: readonly Zone[]): Zone[] {
  const ys = [...new Set(zones.flatMap((z) => [z.y0, z.y1]))].sort((a, b) => a - b);
  const out: Zone[] = [];
  let growing: Zone[] = [];
  for (let i = 0; i + 1 < ys.length; i++) {
    const ya = ys[i];
    const yb = ys[i + 1];
    if (yb - ya < 0.01) continue;
    const under = zones.filter((z) => z.y0 <= ya + 0.01 && z.y1 >= yb - 0.01).sort((a, b) => a.x0 - b.x0);
    const runs: Array<[number, number]> = [];
    for (const z of under) {
      const last = runs[runs.length - 1];
      if (last && z.x0 <= last[1] + 0.5) last[1] = Math.max(last[1], z.x1);
      else runs.push([z.x0, z.x1]);
    }
    const next: Zone[] = [];
    for (const [a, b] of runs) {
      // (The same stretch as in the band before it: one rectangle, grown — only another stretch stepped there.)
      const same = growing.find((q) => Math.abs(q.y0 - a) < 0.5 && Math.abs(q.y1 - b) < 0.5 && Math.abs(q.x1 - ya) < 0.01);
      if (same) {
        same.x1 = yb;
        next.push(same);
      } else {
        const z: Zone = { id: "", x0: ya, x1: yb, y0: a, y1: b };
        out.push(z);
        next.push(z);
      }
    }
    growing = next;
  }
  out.sort((p, q) => p.x0 - q.x0 || p.y0 - q.y0);
  out.forEach((z, i) => {
    z.id = String.fromCharCode(97 + i);
  });
  return out;
}

/**
 * The deck seen from its left side: the shape to hand the engine and — where that is not one of the design's own
 * shapes — its geometry. The shape is always a rectangle: the bowed or plain one the deck really is from its side, or
 * (with `geom`) only the box round the outline, there for whatever reads a size off it.
 */
export function sideViewOf(shape: DeckShape, placement: Placement): { shape: DeckShape; geom: FrameGeom | null } {
  if (shape.kind === "rect" && shape.front?.kind !== "clipped") {
    // A rectangle: as wide as it is deep, as deep as it is wide. Its bows go round with it: the real front's becomes
    // the side view's right side's, the real right side's its front's, the real left side's its back's, and the real
    // back's (a deck standing free) its left side's.
    const b = shapeBows(shape);
    const bowed = b.front > 0 || b.left > 0 || b.right > 0 || b.back > 0;
    const front = bowed ? { kind: "curve" as const, bulgeFt: b.right, clipFt: shape.front?.clipFt ?? 0, ...(b.back > 0 ? { leftFt: b.back } : {}), ...(b.front > 0 ? { rightFt: b.front } : {}), ...(b.left > 0 ? { backFt: b.left } : {}) } : undefined;
    return { shape: { kind: "rect", widthFt: shape.depthFt, depthFt: shape.widthFt, ...(front ? { front } : {}) }, geom: null };
  }
  const plan = shapeZones(shape);
  const zones = sideZones(plan);
  const x0 = Math.min(...zones.map((z) => z.x0));
  const x1 = Math.max(...zones.map((z) => z.x1));
  const y1 = Math.max(...zones.map((z) => z.y1));
  const geom: FrameGeom = {
    zones,
    edges: sideEdges(shapeEdges(shape, placement), true),
    // (x and y changed over turns the ring's hand round: read backwards, the deck is on each edge's same side again.)
    outline: shapeOutline(shape).map((p) => ({ x: p.y, y: p.x })).reverse(),
    clips: frontClips(shape).map(sideClip),
    areaSqFt: shapeAreaSqFt(shape),
  };
  return { shape: { kind: "rect", widthFt: (x1 - x0) / 12, depthFt: y1 / 12 }, geom };
}
