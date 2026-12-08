// AI PHOTO TO DECK · THE OUTLINE TRACED FROM ABOVE (2026-11-22) — pure.
//
// Owner, of a deck whose front stepped back at 45° and came back built square: "look on the top and from the sides how
// many walls total, not only the depth, but there could be the jogs, and different angles, so you need to identify the
// angle and create at least accurate shape … if you see kind of a handrail piece, that means that's continuation of the
// deck … if they're not 90, or maybe they're 45, then you should build the exact shape. And if it's something in the
// Deck Studio that doesn't build and can't build, then let me know."
//
// The model traces the deck's edge as a floor plan — every straight edge, in order, from where the deck leaves the
// house on the left, round the front, back to the house on the right: the way each one runs (an angle), how long it is
// against the others, and what stands on it. This file turns that trace into the studio's own shape, by geometry:
//
//   · an edge along the house is the front of a PART of the deck, at its depth;
//   · an edge straight out or straight back is a side, or a square step between two parts;
//   · an edge at 45° is a corner CUT — the deck's own front corner, or the deeper part's corner where the front steps
//     back to a shallower part (the studio's cuts are 45°, one leg along the front, one along the side);
//
// and everything the studio cannot draw is named, not hidden: an angle that is not 45° or 90° (drawn at the nearest of
// them), a side that leaves the house at an angle, an edge running back the way the deck came (a U, a wrap round the
// house), more parts than a front is cut in. Null when the trace is not a deck's outline at all — the sections the
// model also gave are used instead.

/** What stands along an edge. */
export const PD_EDGE_KINDS = ["rail", "stairs", "steps", "open", "unknown"] as const;
/** How the model knows the edge: plain in the photo, part of it hidden, or carried on to a railing piece seen beyond. */
export const PD_EDGE_SEEN = ["seen", "partly", "inferred"] as const;

/**
 * One straight edge of the deck seen from above. `heading` is the way it runs, in degrees, the house along the top of
 * the plan: 0 along the house to the right, 90 straight out from the house, 270 straight back toward it, 180 along it
 * to the left; 45 out and to the right at 45°, 315 back toward the house and to the right, 135 out and to the left,
 * 225 back and to the left. `length` is how long it is, in any unit as long as all edges share it (the model gives feet
 * where it can judge them).
 */
export interface PdEdge {
  heading: number;
  length: number;
  kind: (typeof PD_EDGE_KINDS)[number];
  seen: (typeof PD_EDGE_SEEN)[number];
}

export const PD_OUTLINE_LIMITS = { edges: 16, partsMax: 8 } as const;

const half = (v: number) => Math.round(v * 2) / 2;
const num = (v: unknown, f = 0) => (typeof v === "number" && Number.isFinite(v) ? v : f);
const oneOf = <T extends string>(v: unknown, list: readonly T[], f: T): T => (typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : f);

/** The trace read back: in order, a heading in 0–360, a positive length; junk dropped. */
export function parseOutline(raw: unknown): PdEdge[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, PD_OUTLINE_LIMITS.edges)
    .map((v) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {}))
    .map((e) => ({ heading: ((num(e.heading, NaN) % 360) + 360) % 360, length: num(e.length, 0), kind: oneOf(e.kind, PD_EDGE_KINDS, "unknown"), seen: oneOf(e.seen, PD_EDGE_SEEN, "seen") }))
    .filter((e) => Number.isFinite(e.heading) && e.length > 0);
}

/** The eight ways an edge can run in the studio; an edge further than this from all of them is an angle it cannot draw. */
const SNAP_TOLERANCE = 12;
const DIR = { right: 0, outRight: 45, out: 90, outLeft: 135, left: 180, backLeft: 225, back: 270, backRight: 315 } as const;

/** The nearest multiple of 45°, and how far off it the edge was. */
export function snapHeading(h0: number): { snapped: number; off: number } {
  const h = ((h0 % 360) + 360) % 360;
  const snapped = (Math.round(h / 45) * 45) % 360;
  const d = Math.abs(((h - snapped + 540) % 360) - 180);
  return { snapped, off: d };
}

/** A front part as the studio keeps it (lib/deck/design FrontPart), before the studio's own rules settle it. */
export interface TracedPart {
  x0Ft: number;
  x1Ft: number;
  yFt: number;
  clipLeftFt?: number;
  clipRightFt?: number;
}

export interface TracedOutline {
  /** The front, part by part, in feet (normalizeFront settles it). */
  parts: TracedPart[];
  /** How many straight edges the deck has round its open sides, and how many of them were carried on past what shows. */
  edges: number;
  inferred: number;
  /** How many 45° cuts, and how many square steps between parts, were found. */
  angled: number;
  steps: number;
  /** What the studio drew differently from the trace (an angle it has not got, a side at an angle…). */
  differs: string[];
}

/**
 * THE TRACE AS THE STUDIO'S DECK IN PARTS, scaled to the confirmed width and depth. Null when it is not an outline the
 * front can be drawn from (fewer than three edges, no side out from the house, an edge running back the way the deck
 * came along the house, a front that never closes back to the house's line) — the caller then uses the sections.
 */
export function outlineParts(edges: readonly PdEdge[], widthFt: number, depthFt: number): TracedOutline | null {
  if (edges.length < 3) return null;
  const differs: string[] = [];
  // Each edge on the studio's eight ways; one off them by more than the tolerance is said.
  const offAngles: number[] = [];
  const snapped = edges.map((e) => {
    const s = snapHeading(e.heading);
    if (s.off > SNAP_TOLERANCE) offAngles.push(Math.round(e.heading));
    return { ...e, dir: s.snapped };
  });
  if (offAngles.length) differs.push(`${offAngles.length === 1 ? "An edge runs" : `${offAngles.length} edges run`} at an angle the studio does not draw (${offAngles.map((a) => `${a}°`).join(", ")} on the plan): drawn at the nearest 45° or 90°.`);

  // The sides: the first edge leaves the house, the last comes back to it. A side at 45° (a deck that widens or narrows
  // away from the house) is drawn square — the studio's sides leave the house at 90°.
  const first = snapped[0];
  const last = snapped[snapped.length - 1];
  if (![DIR.out, DIR.outRight, DIR.outLeft].includes(first.dir as 90) || ![DIR.back, DIR.backRight, DIR.backLeft].includes(last.dir as 270)) return null;
  if (first.dir !== DIR.out) differs.push("The deck's left side leaves the house at an angle in the photo; the studio's sides leave the house square — drawn square.");
  if (last.dir !== DIR.back) differs.push("The deck's right side meets the house at an angle in the photo; the studio's sides meet the house square — drawn square.");

  // Walk the outline in the trace's own units: x along the house, y out from it.
  // (A slanted side is drawn square: only how far out it reaches is kept, not its run along the house.)
  let x = 0;
  let y = (first.dir === DIR.out ? 1 : Math.SQRT1_2) * first.length;
  type Raw = { x0: number; x1: number; y: number; clipL: number; clipR: number };
  const raw: Raw[] = [];
  let cur: Raw = { x0: 0, x1: 0, y, clipL: 0, clipR: 0 };
  let angled = 0;
  let steps = 0;
  let backwards = false;
  for (const e of snapped.slice(1, -1)) {
    const L = e.length;
    const d = L * Math.SQRT1_2;
    switch (e.dir) {
      case DIR.right:
        x += L;
        cur.x1 = x;
        break;
      case DIR.out:
      case DIR.back: {
        // A square step between two depths: the part so far ends here, the next starts at the new depth.
        const ny = Math.max(0, y + (e.dir === DIR.out ? L : -L));
        if (cur.x1 - cur.x0 > 1e-6) raw.push(cur);
        y = ny;
        cur = { x0: x, x1: x, y, clipL: 0, clipR: 0 };
        steps++;
        break;
      }
      case DIR.backRight: {
        // The front steps back at 45°: the part so far runs on over the diagonal with its right corner cut, the next
        // part starts where the diagonal ends, that much shallower.
        x += d;
        y = Math.max(0, y - d);
        cur.x1 = x;
        cur.clipR = d;
        raw.push(cur);
        cur = { x0: x, x1: x, y, clipL: 0, clipR: 0 };
        angled++;
        break;
      }
      case DIR.outRight: {
        // The front steps out at 45°: the part so far ends where the diagonal starts, the next (deeper) part starts
        // there with its left corner cut.
        if (cur.x1 - cur.x0 > 1e-6) raw.push(cur);
        const x0 = x;
        x += d;
        y += d;
        cur = { x0, x1: x, y, clipL: d, clipR: 0 };
        angled++;
        break;
      }
      default:
        // Back along the house the way the deck came (a U, a wrap round the house's corner): not a front in parts.
        backwards = true;
    }
    if (backwards) break;
  }
  if (backwards) return null;
  // (A 45° cut of the deck's own right corner was traced as a 315° edge before the right side: it is on the part already.)
  if (cur.x1 - cur.x0 > 1e-6) raw.push(cur);
  if (!raw.length) return null;
  const totalX = raw[raw.length - 1].x1;
  const maxY = Math.max(...raw.map((r) => r.y));
  if (!(totalX > 0) || !(maxY > 0)) return null;

  // Scaled to the confirmed sizes: along the house to the width, out from it to the depth. A 45° cut keeps its run along
  // the front and back along the side equal (the studio's cut); between two parts it is the drop from one to the other.
  const sx = widthFt / totalX;
  const sy = depthFt / maxY;
  const parts: TracedPart[] = raw.map((r, i) => {
    const x0 = i === 0 ? 0 : half(r.x0 * sx);
    const x1 = i === raw.length - 1 ? widthFt : half(r.x1 * sx);
    const yFt = Math.max(3, half(r.y * sy));
    const next = raw[i + 1];
    const prev = raw[i - 1];
    const cut = (c: number, other: Raw | undefined) => (other ? Math.max(1, half(r.y * sy - other.y * sy)) : Math.max(1, half(((c * sx + c * sy) / 2))));
    return {
      x0Ft: x0,
      x1Ft: x1,
      yFt,
      ...(r.clipL > 0 ? { clipLeftFt: cut(r.clipL, prev) } : {}),
      ...(r.clipR > 0 ? { clipRightFt: cut(r.clipR, next) } : {}),
    };
  });
  // (A cut between two parts is the drop from one to the other: it ends at the corner where the shallower part's front
  // starts, whatever the photo's two scales — the studio's cut is 45°, as long along the front as back along the side.)
  if (parts.length > PD_OUTLINE_LIMITS.partsMax) differs.push(`The deck's front has ${parts.length} parts in the photo; the studio cuts a front in ${PD_OUTLINE_LIMITS.partsMax} at most — the last ones are drawn as one.`);
  const inferred = edges.filter((e) => e.seen === "inferred").length;
  return { parts, edges: edges.length, inferred, angled, steps, differs };
}

/** "6 edges: 2 sides, 2 fronts, a 45° jog, a square step" — the outline in words for the review. */
export function outlineWords(t: Pick<TracedOutline, "edges" | "angled" | "steps" | "parts" | "inferred">): string {
  const bits = [`${t.parts.length === 1 ? "one part" : `${t.parts.length} parts`} along the house`];
  if (t.angled) bits.push(t.angled === 1 ? "a corner cut at 45°" : `${t.angled} corners cut at 45°`);
  if (t.steps) bits.push(t.steps === 1 ? "a square step in the front" : `${t.steps} square steps in the front`);
  return `The deck's outline is traced from the photo, edge by edge (${t.edges} edges): ${bits.join(", ")}${t.inferred ? ` — ${t.inferred === 1 ? "one edge is" : `${t.inferred} edges are`} carried on to a railing piece where the deck itself is hidden` : ""}. Each part's width and depth are judged from the photo — set them in the Size step (Any shape).`;
}
