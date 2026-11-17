// ROOF TRACE · CLOSE-UPS (2026-11-17). The owner, watching a roof traced by hand piece by piece: "zoom … more often, per
// smaller parts. To get the accuracy of lines, hips, valleys, and everything. And teach model in production to do the
// same what you do here." After the whole-roof rounds, the house is cut into a few overlapping parts; each is shown to
// the AI sharp (the photo's own pixels, enlarged) with the lines drawn on it, and the AI corrects the lines of that part;
// the parts are joined back into one drawing. Pure — the run (./autoRun) asks the questions.
//
// Window metres, x right, y down (lib/roofFacets/server PictureWindow). A part's picture has its own pixels; every line
// of the drawing belongs to the one part whose core (the part less half the overlap) holds its middle.

import { connect, compact, type EditPoint, type EditState } from "./edit";
import type { AiDrawing } from "./autoDraw";
import { drawLines, resizeRgb, type Rgb } from "./autoImages";

export interface CloseUpTile {
  /** the part, window metres */
  x0: number;
  y0: number;
  w: number;
  h: number;
  /** the lines of this part: those whose middle lies in here */
  core: { x0: number; y0: number; x1: number; y1: number };
  /** its picture: pixels and metres a pixel */
  px: number;
  py: number;
  mPerPx: number;
}

const len = (p: EditPoint, q: EditPoint) => Math.hypot(q.x - p.x, q.y - p.y);
const inCore = (t: CloseUpTile, p: EditPoint) => p.x >= t.core.x0 && p.x < t.core.x1 && p.y >= t.core.y0 && p.y < t.core.y1;
const mid = (st: EditState, l: EditState["lines"][number]) => ({ x: (st.pts[l.a].x + st.pts[l.b].x) / 2, y: (st.pts[l.a].y + st.pts[l.b].y) / 2 });

/**
 * The parts: the drawing's extent (and `marginM` round it) cut into a grid of parts `tileM` metres or a little more,
 * overlapping by `overlapM`, at most `maxTiles` of them (larger parts when the house is big). Each part's picture is the
 * photo's own pixels enlarged up to 3 times, at most `longPx` on its long side.
 */
export function closeUpTiles(st: EditState, win: { widthM: number; heightM: number }, photoMPerPx: number, o = { maxTiles: 6, tileM: 12, overlapM: 2, marginM: 1.5, longPx: 1024 }): CloseUpTile[] {
  const used = st.pts.filter((_, i) => st.lines.some((l) => l.a === i || l.b === i));
  if (!used.length || o.maxTiles < 1) return [];
  const x0 = Math.max(0, Math.min(...used.map((p) => p.x)) - o.marginM), x1 = Math.min(win.widthM, Math.max(...used.map((p) => p.x)) + o.marginM);
  const y0 = Math.max(0, Math.min(...used.map((p) => p.y)) - o.marginM), y1 = Math.min(win.heightM, Math.max(...used.map((p) => p.y)) + o.marginM);
  const W = x1 - x0, H = y1 - y0;
  let T = o.tileM, nx = 1, ny = 1;
  for (let k = 0; k < 20; k++) {
    nx = Math.max(1, Math.ceil((W - o.overlapM) / (T - o.overlapM)));
    ny = Math.max(1, Math.ceil((H - o.overlapM) / (T - o.overlapM)));
    if (nx * ny <= o.maxTiles) break;
    T *= 1.15;
  }
  const tw = (W + (nx - 1) * o.overlapM) / nx, th = (H + (ny - 1) * o.overlapM) / ny;
  const tiles: CloseUpTile[] = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const tx = x0 + i * (tw - o.overlapM), ty = y0 + j * (th - o.overlapM);
    const scale = Math.min(3, o.longPx / (Math.max(tw, th) / photoMPerPx));
    const mPerPx = photoMPerPx / Math.max(1, scale);
    tiles.push({
      x0: tx, y0: ty, w: tw, h: th,
      core: { x0: i === 0 ? -Infinity : tx + o.overlapM / 2, x1: i === nx - 1 ? Infinity : tx + tw - o.overlapM / 2, y0: j === 0 ? -Infinity : ty + o.overlapM / 2, y1: j === ny - 1 ? Infinity : ty + th - o.overlapM / 2 },
      px: Math.round(tw / mPerPx), py: Math.round(th / mPerPx), mPerPx,
    });
  }
  return tiles;
}

/** A part of the photo (`photo` in the window's frame, `photoMPerPx` metres a pixel), enlarged to the part's picture. */
export function tilePhoto(photo: Rgb, photoMPerPx: number, t: Pick<CloseUpTile, "x0" | "y0" | "w" | "h" | "px" | "py">): Rgb {
  const cx = Math.max(0, Math.floor(t.x0 / photoMPerPx)), cy = Math.max(0, Math.floor(t.y0 / photoMPerPx));
  const cw = Math.max(2, Math.min(photo.width - cx, Math.ceil(t.w / photoMPerPx))), ch = Math.max(2, Math.min(photo.height - cy, Math.ceil(t.h / photoMPerPx)));
  const data = new Uint8Array(cw * ch * 3);
  for (let y = 0; y < ch; y++) data.set(photo.data.subarray(((cy + y) * photo.width + cx) * 3, ((cy + y) * photo.width + cx + cw) * 3), y * cw * 3);
  return resizeRgb({ width: cw, height: ch, data }, t.px, t.py);
}

/** The drawing moved into a part's picture (metres from the part's corner); the lines that touch the part. */
export function tileDrawing(st: EditState, t: CloseUpTile): EditState {
  const touches = (a: EditPoint, b: EditPoint) => {
    // a line touches the part when it crosses its box (Liang–Barsky)
    let lo = 0, hi = 1;
    const dx = b.x - a.x, dy = b.y - a.y;
    for (const [p, q] of [[-dx, a.x - t.x0], [dx, t.x0 + t.w - a.x], [-dy, a.y - t.y0], [dy, t.y0 + t.h - a.y]]) {
      if (Math.abs(p) < 1e-12) { if (q < 0) return false; continue; }
      const r = q / p;
      if (p < 0) lo = Math.max(lo, r); else hi = Math.min(hi, r);
      if (lo > hi) return false;
    }
    return true;
  };
  const lines = st.lines.filter((l) => touches(st.pts[l.a], st.pts[l.b]));
  return compact({ pts: st.pts.map((p) => ({ x: p.x - t.x0, y: p.y - t.y0 })), lines });
}

/** Picture 2 of a part: its photo with its lines on it and the box it answers for, dashed. */
export function tileWithLines(base: Rgb, st: EditState, t: CloseUpTile): Rgb {
  const img = drawLines(base, tileDrawing(st, t), t.mPerPx);
  const box = { x0: Math.max(0, (t.core.x0 - t.x0) / t.mPerPx), y0: Math.max(0, (t.core.y0 - t.y0) / t.mPerPx), x1: Math.min(t.px - 1, (t.core.x1 - t.x0) / t.mPerPx), y1: Math.min(t.py - 1, (t.core.y1 - t.y0) / t.mPerPx) };
  // dashes, white on black, round the part's own box
  const put = (x: number, y: number, c: number) => { const xi = Math.round(x), yi = Math.round(y); if (xi < 0 || yi < 0 || xi >= img.width || yi >= img.height) return; const o = (yi * img.width + xi) * 3; img.data[o] = c; img.data[o + 1] = c; img.data[o + 2] = c; };
  const edge = (x1: number, y1: number, x2: number, y2: number) => {
    const L = Math.hypot(x2 - x1, y2 - y1);
    for (let s = 0; s <= L; s++) { const on = s % 16 < 9; const x = x1 + ((x2 - x1) * s) / (L || 1), y = y1 + ((y2 - y1) * s) / (L || 1); for (const d of [-1, 0, 1]) put(x + (y2 === y1 ? 0 : d), y + (x2 === x1 ? 0 : d), on ? 255 : 0); }
  };
  edge(box.x0, box.y0, box.x1, box.y0); edge(box.x1, box.y0, box.x1, box.y1); edge(box.x1, box.y1, box.x0, box.y1); edge(box.x0, box.y1, box.x0, box.y0);
  return img;
}

/** The words of one part. */
export function closeUpPrompt(input: { k: number; n: number; t: CloseUpTile; st: EditState; pitch: string | null }): string {
  const { t } = input;
  const local = tileDrawing(input.st, t);
  const px = (v: number) => Math.round(v / t.mPerPx);
  const lines = local.lines.map((l) => `${l.type} ${px(local.pts[l.a].x)},${px(local.pts[l.a].y)} ${px(local.pts[l.b].x)},${px(local.pts[l.b].y)}`);
  return [
    `Close-up ${input.k} of ${input.n}: one part of this roof, sharper — ${t.px} × ${t.py} pixels, ${Math.round(t.mPerPx * 1000) / 10} cm a pixel (this part's corner sits ${t.x0.toFixed(1)} m right and ${t.y0.toFixed(1)} m down in the whole roof picture).`,
    "Picture 1: the photo of this part. Picture 2: the same with the current lines (blue eaves, green rakes, red ridges, gold hips, purple valleys, black dashes step flashing, grey dots wall flashing); the dashed box is the part you answer for.",
    "Look at this part closely, the way a person checks a drawing piece by piece: put every line exactly on the edge or crease it belongs to, fix each kind, add what is missing here (a hip, a valley, a jog in an edge, a lower roof's wall), delete what is not there. The same rules as for the whole roof.",
    "Lines that run out of the picture keep their outside ends as given (coordinates may be below 0 or beyond the picture). Return every line of this part, not only the changes.",
    input.pitch ? `The roof's main pitch is ${input.pitch}.` : "",
    `The current lines here (kind x1,y1 x2,y2), ${lines.length} of them:`,
    lines.join("\n") || "(none)",
    "Answer with the complete lines of this part in the schema.",
  ].filter(Boolean).join("\n");
}

/**
 * The parts' answers joined into the drawing: in each part that answered, the drawing's lines whose middle lies in its
 * core are replaced by the answer's lines whose middle does. An answer that keeps under 40% of the part's lines (a
 * part answered badly) is not used. Ends within `mergeM` of each other become one point.
 */
export function mergeCloseUps(st: EditState, tiles: CloseUpTile[], answers: Array<AiDrawing | null>, mergeM = 0.3): { st: EditState; used: number } {
  type Seg = { a: EditPoint; b: EditPoint; type: EditState["lines"][number]["type"] };
  const owner = (p: EditPoint) => tiles.findIndex((t) => inCore(t, p));
  const kept: Seg[] = [];
  const replaced = new Set<number>();
  const fresh: Seg[] = [];
  let used = 0;
  tiles.forEach((t, k) => {
    const ans = answers[k];
    if (!ans) return;
    const segs: Seg[] = ans.lines
      .filter((l) => [l.x1, l.y1, l.x2, l.y2].every(Number.isFinite))
      .map((l) => ({ a: { x: t.x0 + l.x1 * t.mPerPx, y: t.y0 + l.y1 * t.mPerPx }, b: { x: t.x0 + l.x2 * t.mPerPx, y: t.y0 + l.y2 * t.mPerPx }, type: l.type }))
      .filter((s) => len(s.a, s.b) > 0.05 && owner({ x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 }) === k);
    const before = st.lines.filter((l) => owner(mid(st, l)) === k).length;
    if (before > 0 && segs.length < 0.4 * before) return;
    replaced.add(k);
    fresh.push(...segs);
    used++;
  });
  for (const l of st.lines) {
    const k = owner(mid(st, l));
    if (k >= 0 && replaced.has(k)) continue;
    kept.push({ a: st.pts[l.a], b: st.pts[l.b], type: l.type });
  }
  let out: EditState = { pts: [], lines: [] };
  const at = (p: EditPoint) => {
    const k = out.pts.findIndex((q) => len(p, q) <= mergeM);
    if (k >= 0) return k;
    out = { pts: [...out.pts, p], lines: out.lines };
    return out.pts.length - 1;
  };
  for (const s of [...kept, ...fresh]) {
    // the points first: `at` adds them to the drawing that `connect` is then given
    const ia = at(s.a), ib = at(s.b);
    out = connect(out, ia, ib, s.type);
  }
  return { st: compact(out), used };
}
