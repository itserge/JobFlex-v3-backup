// A CLOSET, DRAWN ON ITS OWN (owner, 2026-12-09: "draw it separately with sizes"). The outline measured off the sheet
// (lib/plans/spaceTrace), laid out as a small plan: every wall with its length written along it outside the wall,
// every door opening shown as a break in the wall with its width inside. Pure geometry — the screen draws it as SVG
// (measure-report) and the PDF as react-pdf's Svg (measure-pdf) from the same numbers.
import { feetInches, type ClosetDoor } from "./closets";
import type { SpaceOutline } from "./spaceTrace";

export type DrawLabel = {
  x: number;
  y: number;
  text: string;
  /** Degrees, so the words read along the wall and never upside down. */
  rotate: number;
};

export type ClosetDrawing = {
  w: number;
  h: number;
  /** The walls, as "x,y x,y …" for a polygon. */
  points: string;
  corners: Array<[number, number]>;
  walls: DrawLabel[];
  doors: Array<{ x0: number; y0: number; x1: number; y1: number; label: DrawLabel }>;
  /** Pixels of the drawing to a foot of closet. */
  pxPerFt: number;
};

/**
 * The drawing, turned as the closet is on the sheet and sized to its own shape: `max` is the longest the closet's
 * long side is drawn, `pad` the room left round it for the sizes. A long shallow reach-in gets a long shallow drawing.
 */
export function closetDrawing(o: SpaceOutline, doors: ClosetDoor[], size: { max: number; pad: number } = { max: 300, pad: 46 }): ClosetDrawing {
  const { max, pad } = size;
  // …but never so shallow that it is a line: the short side is drawn at least a fifth of the long one's length.
  const k = max / Math.max(o.widthFt, o.depthFt, 0.1);
  const w = Math.round(Math.max(o.widthFt * k, max * 0.2) + 2 * pad);
  const h = Math.round(Math.max(o.depthFt * k, max * 0.2) + 2 * pad);
  const ox = (w - o.widthFt * k) / 2;
  const oy = (h - o.depthFt * k) / 2;
  const at = (x: number, y: number): [number, number] => [Math.round((ox + x * k) * 10) / 10, Math.round((oy + y * k) * 10) / 10];
  const corners = o.points.map(([x, y]) => at(x, y));
  // Which way is outside: the outline's own turning (clockwise on a sheet whose y runs down has its inside on the right).
  let twice = 0;
  for (let i = 0; i < o.points.length; i++) {
    const a = o.points[i];
    const b = o.points[(i + 1) % o.points.length];
    twice += a[0] * b[1] - b[0] * a[1];
  }
  const outward = twice > 0 ? 1 : -1;
  const upright = (deg: number) => (deg > 90 ? deg - 180 : deg < -90 ? deg + 180 : deg);
  const walls: DrawLabel[] = [];
  for (const e of o.edges) {
    const [x0, y0] = at(e.x0, e.y0);
    const [x1, y1] = at(e.x1, e.y1);
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    // A wall drawn shorter than its own label would be a smudge among its neighbours': it is left to the outline
    // (the list under the drawing has every wall).
    if (e.lengthFt < 0.33 || len < 30) continue;
    const nx = ((y1 - y0) / len) * outward;
    const ny = (-(x1 - x0) / len) * outward;
    walls.push({ x: (x0 + x1) / 2 + nx * 13, y: (y0 + y1) / 2 + ny * 13, text: feetInches(e.lengthFt), rotate: upright((Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI) });
  }
  const cx = corners.reduce((a, c) => a + c[0], 0) / (corners.length || 1);
  const cy = corners.reduce((a, c) => a + c[1], 0) / (corners.length || 1);
  // An opening is measured along the middle of its wall; on the drawing it is a break in the wall's own line: laid
  // onto the nearest stretch of the outline.
  const onWall = (d: ClosetDoor): [number, number, number, number] => {
    const mx = (d.x0 + d.x1) / 2;
    const my = (d.y0 + d.y1) / 2;
    let best: SpaceOutline["edges"][number] | null = null;
    let bestD = Infinity;
    for (const e of o.edges) {
      const len2 = (e.x1 - e.x0) ** 2 + (e.y1 - e.y0) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((mx - e.x0) * (e.x1 - e.x0) + (my - e.y0) * (e.y1 - e.y0)) / len2));
      const dist = Math.hypot(mx - (e.x0 + (e.x1 - e.x0) * t), my - (e.y0 + (e.y1 - e.y0) * t));
      // A wall that runs the way the opening does, before one that only passes near it.
      const along = Math.abs((d.x1 - d.x0) * (e.x1 - e.x0) + (d.y1 - d.y0) * (e.y1 - e.y0)) / ((Math.hypot(d.x1 - d.x0, d.y1 - d.y0) || 1) * Math.sqrt(len2));
      const cost = dist + (1 - along) * 2;
      if (cost < bestD) {
        bestD = cost;
        best = e;
      }
    }
    if (!best) return [d.x0, d.y0, d.x1, d.y1];
    const e = best;
    const len2 = (e.x1 - e.x0) ** 2 + (e.y1 - e.y0) ** 2 || 1;
    const lay = (x: number, y: number): [number, number] => {
      const t = Math.max(0, Math.min(1, ((x - e.x0) * (e.x1 - e.x0) + (y - e.y0) * (e.y1 - e.y0)) / len2));
      return [e.x0 + (e.x1 - e.x0) * t, e.y0 + (e.y1 - e.y0) * t];
    };
    return [...lay(d.x0, d.y0), ...lay(d.x1, d.y1)];
  };
  const drawnDoors = doors.map((d) => {
    const [fx0, fy0, fx1, fy1] = onWall(d);
    const [x0, y0] = at(fx0, fy0);
    const [x1, y1] = at(fx1, fy1);
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    const mx = (x0 + x1) / 2;
    const my = (y0 + y1) / 2;
    // The width is written inside the closet: on the side of the opening its middle is on.
    let nx = (y1 - y0) / len;
    let ny = -(x1 - x0) / len;
    if ((cx - mx) * nx + (cy - my) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    // …where there is room for it. In a closet too shallow there (a two-foot reach-in), outside, beyond the wall's own length.
    let room = 0;
    for (let step = 4; step <= 80; step += 4) {
      if (!insideOf(corners, mx + nx * step, my + ny * step)) break;
      room = step;
    }
    const off = room >= 56 ? 14 : -27;
    return { x0, y0, x1, y1, label: { x: mx + nx * off, y: my + ny * off, text: feetInches(d.widthFt), rotate: upright((Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI) } };
  });
  return { w, h, points: corners.map((c) => c.join(",")).join(" "), corners, walls, doors: drawnDoors, pxPerFt: k };
}

/** Is a point inside the outline? (Even–odd.) */
function insideOf(corners: Array<[number, number]>, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) {
    const [xi, yi] = corners[i];
    const [xj, yj] = corners[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
