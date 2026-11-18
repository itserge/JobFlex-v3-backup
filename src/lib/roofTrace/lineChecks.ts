// ROOF TRACE · LINE BY LINE (2026-11-17). The owner, on the automatic diagram: "just draw like with the pencil each
// valley, each hip, and even if it's gonna take you 5 minutes, that's okay … you carefully zoom in and running each
// line." After the whole-roof rounds and the close-ups of each part, every inside line — ridge, hip, valley, flashing —
// gets a picture of its own: the photo zoomed in on that one line, the line drawn bright, its neighbours thin. The AI
// runs along it and answers with that one line where the crease really is (or with none: no roof line there). The
// answers are put back into the drawing here. Pure — the run (./autoRun) asks the questions.
//
// Window metres, x right, y down (lib/roofFacets/server PictureWindow). The outline (eaves and rakes) is not checked
// this way: it is set on the gutters by the photo rules, and a corner of the outline never moves here.

import { compact, type EditPoint, type EditState } from "./edit";
import type { AiDrawing } from "./autoDraw";
import type { FacetEdgeType } from "@/lib/roofFacets/model";

export interface LineCheck {
  /** the line's place in the drawing's list */
  line: number;
  /** its picture: the piece of ground, window metres */
  x0: number;
  y0: number;
  w: number;
  h: number;
  /** pixels, and metres a pixel */
  px: number;
  py: number;
  mPerPx: number;
}

/** The kinds that get a look of their own (the outline does not). */
const CHECKED: ReadonlySet<FacetEdgeType> = new Set<FacetEdgeType>(["RIDGE", "HIP", "VALLEY", "STEP", "WALL"]);
const dist = (p: EditPoint, q: EditPoint) => Math.hypot(q.x - p.x, q.y - p.y);

export interface LineCheckOptions {
  /** at most this many lines, the longest first */
  max: number;
  /** a line shorter than this is left alone (metres) */
  minLenM: number;
  /** ground shown round the line, and the least a picture's side shows (metres) */
  marginM: number;
  minSideM: number;
  /** the picture's long side, pixels (the photo's own pixels enlarged up to 4 times) */
  longPx: number;
}
export const LINE_CHECK_DEFAULTS: LineCheckOptions = { max: 40, minLenM: 0.9, marginM: 2, minSideM: 5, longPx: 640 };

/** The inside lines to look at one by one, the longest first, each with the piece of the photo that shows it. */
export function lineChecks(st: EditState, win: { widthM: number; heightM: number }, photoMPerPx: number, o: LineCheckOptions = LINE_CHECK_DEFAULTS): LineCheck[] {
  if (o.max < 1) return [];
  const picked = st.lines
    .map((l, i) => ({ i, l, len: dist(st.pts[l.a], st.pts[l.b]) }))
    .filter((x) => CHECKED.has(x.l.type) && x.len >= o.minLenM)
    .sort((p, q) => q.len - p.len)
    .slice(0, o.max);
  return picked.map(({ i, l }) => {
    const a = st.pts[l.a], b = st.pts[l.b];
    let x0 = Math.min(a.x, b.x) - o.marginM, x1 = Math.max(a.x, b.x) + o.marginM;
    let y0 = Math.min(a.y, b.y) - o.marginM, y1 = Math.max(a.y, b.y) + o.marginM;
    // never a sliver: a line straight along the picture still shows the roof on both sides of it
    if (x1 - x0 < o.minSideM) { const c = (x0 + x1) / 2; x0 = c - o.minSideM / 2; x1 = c + o.minSideM / 2; }
    if (y1 - y0 < o.minSideM) { const c = (y0 + y1) / 2; y0 = c - o.minSideM / 2; y1 = c + o.minSideM / 2; }
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(win.widthM, x1); y1 = Math.min(win.heightM, y1);
    const w = Math.max(photoMPerPx * 2, x1 - x0), h = Math.max(photoMPerPx * 2, y1 - y0);
    const scale = Math.min(4, o.longPx / (Math.max(w, h) / photoMPerPx));
    const mPerPx = photoMPerPx / Math.max(1, scale);
    return { line: i, x0, y0, w, h, px: Math.max(2, Math.round(w / mPerPx)), py: Math.max(2, Math.round(h / mPerPx)), mPerPx };
  });
}

/** The drawing moved into a line's picture (metres from its corner): the lines that touch it, and where the checked one is now. */
export function checkDrawing(st: EditState, c: LineCheck): { st: EditState; focus: number } {
  const inBox = (p: EditPoint) => p.x >= c.x0 - 0.5 && p.x <= c.x0 + c.w + 0.5 && p.y >= c.y0 - 0.5 && p.y <= c.y0 + c.h + 0.5;
  const keep = st.lines.map((l, i) => i === c.line || inBox(st.pts[l.a]) || inBox(st.pts[l.b]));
  const lines = st.lines.filter((_, i) => keep[i]);
  const focus = keep.slice(0, c.line).filter(Boolean).length;
  return { st: compact({ pts: st.pts.map((p) => ({ x: p.x - c.x0, y: p.y - c.y0 })), lines }), focus };
}

/** The words of one line's look. */
export function lineCheckPrompt(input: { k: number; n: number; c: LineCheck; st: EditState; pitch: string | null }): string {
  const { c, st } = input;
  const l = st.lines[c.line];
  const px = (v: number) => Math.round(v / c.mPerPx);
  const a = st.pts[l.a], b = st.pts[l.b];
  return [
    `Line ${input.k} of ${input.n}, close up: ONE line of this roof — ${c.px} × ${c.py} pixels, ${Math.round(c.mPerPx * 1000) / 10} cm a pixel (this picture's corner sits ${c.x0.toFixed(1)} m right and ${c.y0.toFixed(1)} m down in the whole roof picture).`,
    "Picture 1: the photo here. Picture 2: the same with the line to check drawn bright with a ring at each end; the thin grey lines are the other lines near it (not yours to change).",
    "The line (kind x1,y1 x2,y2):",
    `${l.type} ${px(a.x - c.x0)},${px(a.y - c.y0)} ${px(b.x - c.x0)},${px(b.y - c.y0)}`,
    "Run along it from end to end, the way a person runs a pencil along a crease:",
    "- If the crease it belongs to lies a little to one side, or turns a little, give the line where the crease really is.",
    "- Put each end exactly where the crease ends: at the roof's corner, at the ridge, or where it meets another line. An end that already sits on a corner or on a grey line's end keeps its coordinates.",
    "- If it is another kind of line than said (a valley called a hip, a wall line called a valley), give its right kind.",
    "- If the photo shows no roof line there at all (a shadow, a stain, a row of shingles, a tree's edge), answer with no lines.",
    input.pitch ? `The roof's main pitch is ${input.pitch}.` : "",
    "Answer in the schema with this one line only (or with none). Do not add other lines: the rule to return the complete drawing is for the whole-roof pictures, not for this one.",
  ].filter(Boolean).join("\n");
}

export interface LineCheckResult {
  st: EditState;
  /** answers that could be read (a line, or "no line there") */
  used: number;
  /** lines an end of which moved */
  moved: number;
  dropped: number;
  retyped: number;
}

/** How far an answer may take a line before it is taken for an answer about something else. */
export const LINE_CHECK_LIMITS = { maxMidM: 1.5, maxTurnDeg: 25, minLenShare: 0.5, maxLenShare: 2, maxPointM: 1.2, maxDropShare: 0.25, sameM: 0.08 } as const;

/**
 * The answers put back. A line the AI gave again is taken when it is still that line (its middle within 1.5 m, turned
 * no more than 25°, between half and twice as long): its kind is the answer's, and each end proposes a new place for
 * its point. A point is shared by the lines that meet there, so they move together: it goes to the middle of what was
 * proposed, at most 1.2 m; on a line that runs straight on through it (a valley meeting a ridge) it slides along that
 * line; a corner of the outline stays. "No line there" removes the line — unless more than a quarter of the lines
 * looked at came back that way, which is the AI misreading the pictures, not the roof.
 */
export function applyLineChecks(st: EditState, checks: LineCheck[], answers: Array<AiDrawing | null>): LineCheckResult {
  const L = LINE_CHECK_LIMITS;
  const proposals = new Map<number, Array<{ at: EditPoint; line: number }>>();
  const types = new Map<number, FacetEdgeType>();
  const drops: number[] = [];
  let used = 0;
  checks.forEach((c, k) => {
    const ans = answers[k];
    const line = st.lines[c.line];
    if (!ans || !line) return;
    const a = st.pts[line.a], b = st.pts[line.b];
    const len = dist(a, b);
    const given = ans.lines.filter((l) => [l.x1, l.y1, l.x2, l.y2].every(Number.isFinite));
    if (!given.length) { if (!ans.lines.length) { drops.push(c.line); used++; } return; }
    // the answer's line nearest the one asked about (an answer with more than one is read, not trusted blindly)
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const cand = given
      .map((l) => ({ p: { x: c.x0 + l.x1 * c.mPerPx, y: c.y0 + l.y1 * c.mPerPx }, q: { x: c.x0 + l.x2 * c.mPerPx, y: c.y0 + l.y2 * c.mPerPx }, type: l.type as FacetEdgeType }))
      .map((s) => ({ ...s, off: dist(mid, { x: (s.p.x + s.q.x) / 2, y: (s.p.y + s.q.y) / 2 }) }))
      .sort((s, t) => s.off - t.off)[0];
    const nl = dist(cand.p, cand.q);
    if (cand.off > L.maxMidM || nl < len * L.minLenShare || nl > len * L.maxLenShare) return;
    // the same way round as the line
    const flip = dist(a, cand.p) + dist(b, cand.q) > dist(a, cand.q) + dist(b, cand.p);
    const na = flip ? cand.q : cand.p, nb = flip ? cand.p : cand.q;
    const cos = ((b.x - a.x) * (nb.x - na.x) + (b.y - a.y) * (nb.y - na.y)) / ((len || 1) * (nl || 1));
    if (cos < Math.cos((L.maxTurnDeg * Math.PI) / 180)) return;
    used++;
    if (cand.type !== line.type) types.set(c.line, cand.type);
    for (const [pt, at] of [[line.a, na], [line.b, nb]] as const) proposals.set(pt, [...(proposals.get(pt) ?? []), { at, line: c.line }]);
  });

  // the points: a corner of the outline stays; a point on a line running straight on through it (a valley meeting a
  // ridge) is moved sideways only by that through line's own answers, and along it only by the lines that meet it
  const onOutline = new Set<number>();
  for (const l of st.lines) if (l.type === "EAVE" || l.type === "RAKE") { onOutline.add(l.a); onOutline.add(l.b); }
  const through = (i: number): { u: EditPoint; arms: [number, number] } | null => {
    const arms = st.lines.map((l, k) => ({ l, k })).filter(({ l }) => l.a === i || l.b === i).map(({ l, k }) => ({ k, o: st.pts[l.a === i ? l.b : l.a] }));
    const p = st.pts[i];
    for (let s = 0; s < arms.length; s++) for (let t = s + 1; t < arms.length; t++) {
      const u = { x: arms[s].o.x - p.x, y: arms[s].o.y - p.y }, v = { x: arms[t].o.x - p.x, y: arms[t].o.y - p.y };
      const lu = Math.hypot(u.x, u.y), lv = Math.hypot(v.x, v.y);
      if (lu < 1e-6 || lv < 1e-6) continue;
      // two arms pointing opposite ways (within 12°): one line through the point
      if ((u.x * v.x + u.y * v.y) / (lu * lv) <= -Math.cos((12 * Math.PI) / 180)) return { u: { x: u.x / lu, y: u.y / lu }, arms: [arms[s].k, arms[t].k] };
    }
    return null;
  };
  const mean = (v: number[]) => (v.length ? v.reduce((s, q) => s + q, 0) / v.length : 0);
  const pts = [...st.pts];
  const movedPts = new Set<number>();
  for (const [i, props] of proposals) {
    if (onOutline.has(i)) continue;
    const p = st.pts[i];
    const t = through(i);
    let x: number, y: number;
    if (t && st.lines.filter((l) => l.a === i || l.b === i).length > 2) {
      const own = props.filter((q) => t.arms.includes(q.line)), side = props.filter((q) => !t.arms.includes(q.line));
      const along = mean(side.map((q) => (q.at.x - p.x) * t.u.x + (q.at.y - p.y) * t.u.y));
      const across = mean(own.map((q) => -(q.at.x - p.x) * t.u.y + (q.at.y - p.y) * t.u.x));
      x = p.x + t.u.x * along - t.u.y * across;
      y = p.y + t.u.y * along + t.u.x * across;
    } else {
      x = mean(props.map((q) => q.at.x));
      y = mean(props.map((q) => q.at.y));
    }
    const d = Math.hypot(x - p.x, y - p.y);
    if (d < L.sameM) continue;
    if (d > L.maxPointM) { x = p.x + ((x - p.x) * L.maxPointM) / d; y = p.y + ((y - p.y) * L.maxPointM) / d; }
    pts[i] = { x, y };
    movedPts.add(i);
  }
  const dropNow = drops.length <= Math.max(1, Math.floor(checks.length * L.maxDropShare)) ? new Set(drops) : new Set<number>();
  let moved = 0, retyped = 0;
  const lines = st.lines
    .map((l, i) => {
      if (dropNow.has(i)) return null;
      if (CHECKED.has(l.type) && (movedPts.has(l.a) || movedPts.has(l.b))) moved++;
      const type = types.get(i);
      if (!type || type === l.type) return l;
      retyped++;
      // a new kind that is not flashing loses a flashing line's eave mark (lib/roofTrace/edit setType)
      return type === "STEP" || type === "WALL" ? { ...l, type } : { a: l.a, b: l.b, type };
    })
    .filter((l): l is EditState["lines"][number] => !!l);
  return { st: compact({ pts, lines }), used, moved, dropped: dropNow.size, retyped };
}
