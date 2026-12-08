// THE BOARDS ON TOP (2026-10-04; patterns, borders and shaped fronts M3 2026-10-10) — pure.
//
// Rows of deck boards over the frame, and the fascia around it. The frame
// says where the deck is; this says how many boards of which length to buy
// and where each one lies, so the 3D can lay them down one by one.
//
// HOW BOARDS ARE BOUGHT. A row no longer than the longest stock is one
// board — or half of one, when two rows come out of a single board. A row
// longer than stock is spliced: full boards and one cut piece, the splice
// landing on a joist (12, 16 and 20 ft all fall on a 12-, 16- or 24-in.
// layout). Of the ways to buy a row the one with the least lumber bought
// wins; fewer joints breaks a tie — and the rows take EVERY way that costs no
// more in turn, so their joints stagger and no line of them runs across the
// floor (staggerRows, 2026-11-15). The waste allowance is added in the stock
// length the job uses most.
//
// PATTERNS. Boards on the diagonal are bought by the foot of board the deck
// swallows, in the longest stock, with 5 points more waste than the
// contractor set — a diagonal throws away a triangle at both ends of every
// board; a herringbone 5 more, and its centre seam wants a doubled joist.
// A picture-frame BORDER (one or two boards along the open edges) is bought
// by the edge's length with 5% for the mitres; the field runs inside it.
// ON EVERY SHAPE (2026-11-13 — a deck builder: "the picture-frame border does not change the deck"). The border was
// laid on a plain rectangle only: an L, or a deck that follows the house's wall — a shape the studio sets by itself —
// dropped it without a word. The border's boards always ran every open edge; what stopped it was the FIELD, pulled in
// from a rectangle's three sides. The field is now the deck less the border's bands, whatever the outline: a row is
// cut short of a band beside it and ripped to a band across it, and at an inside corner one border board runs on to
// close the frame.
//
// A SHAPED FRONT (a bow or clipped corners) cuts the last rows to the line:
// those pieces come out as flat rings the 3D draws clipped, and are bought
// by the rectangle that holds them.

import type { DeckFrame } from "./frame";
import type { DeckingProduct } from "./catalog";
import { frontClips, frontEdgeAt, shapeBows, shapeOutline, sideBowAt } from "./design";
import { ringEdges, type RingEdge } from "./ringEdges";

/** One board, or one piece of a spliced row, inches. */
export interface BoardPiece {
  /** Centre of the piece. */
  cx: number;
  cy: number;
  /** Its length along the house and its width out from it. */
  sx: number;
  sy: number;
  /** A border piece turned in plan: its axis's direction, radians from +x. */
  yaw?: number;
  /** A border piece. */
  border?: boolean;
  /** A breaker board's piece (drawn as the border is). */
  breaker?: boolean;
}

export interface DeckSurface {
  product: DeckingProduct;
  diagonal: boolean;
  pattern: "straight" | "diagonal" | "herringbone";
  /** Border boards along the open edges (0, 1 or 2) and the feet of board they take. */
  border: number;
  borderLf: number;
  /** Breaker boards (2026-11-14): each one's line — `x` along the house, from `y0` to `y1` out from it — and the feet of board they take; what was asked for and could not be laid. */
  breakers: Array<{ x: number; y0: number; y1: number }>;
  breakerLf: number;
  breakersLeftOut: number;
  /** What a breaker lies on: a joist under each row of board ends beside it and one length cut into blocks between them — three lengths a breaker, in. */
  breakerBackingIn: number[];
  /** The longest board in a row of the field, in. (a row longer than the longest stock is spliced). */
  longestRowIn: number;
  /** Rows of boards across the deepest part of the deck. */
  rows: number;
  /** Every square piece, for the 3D (square-laid boards only; a diagonal is drawn from the outline). */
  pieces: BoardPiece[];
  /** Pieces cut to the front's shape, as flat rings [x, y, x, y, …] inches, for the 3D. */
  shaped: number[][];
  /** Where the border's own cut pieces start in `shaped` (its length when there are none): the 3D colours them apart. */
  shapedBorderFrom: number;
  /** The field inside the border, as rectangles, inches: what a diagonal's boards are cut to. The deck's own rectangles when there is no border. */
  field: Array<{ x0: number; y0: number; x1: number; y1: number }>;
  /**
   * Backing under the border (2026-11-13): where it runs WITH the joists — along the deck's sides — the field's board
   * ends land between the edge joist and the next one, on nothing. One more joist under each seam: a length for every
   * border board along every such edge, inches. Across the joists (the front) the border lies on them like any board.
   */
  borderBackingIn: number[];
  /** The edges the border runs, inches — for the plans: each from A to B with the deck on its `in` side. */
  borderEdges: Array<{ x0: number; y0: number; x1: number; y1: number; inX: number; inY: number }>;
  /** What to buy: boards per stock length, waste included. */
  stock: Array<{ lengthFt: number; count: number }>;
  /** The border's boards, bought apart when it is in a second colour (empty when it is the deck's own). */
  borderStock: Array<{ lengthFt: number; count: number }>;
  /** Feet of board the deck needs, and feet bought. */
  netLf: number;
  boughtLf: number;
  /** The waste the purchase was figured with, percent. */
  wastePct: number;
  /** Times a board crosses a joist — two screws or one clip each. */
  crossings: number;
  fastening: "screws" | "hidden";
  fascia: {
    on: boolean;
    kind: "wood" | "composite";
    /** Feet of open edge it covers, the board's height, and 12-ft boards to buy. */
    lf: number;
    heightIn: number;
    boards: number;
  };
}

interface RowPlan {
  /** One row's pieces, left to right, inches. */
  cuts: number[];
  /** Boards to buy for `rows` such rows, by stock length (ft). */
  buy: Map<number, number>;
  boughtIn: number;
  joints: number;
}

/** The cheapest way to buy `rows` rows `lengthIn` long from `stocksFt`. */
export function planRow(lengthIn: number, rows: number, stocksFt: readonly number[]): RowPlan {
  const plans = rowPlans(lengthIn, rows, stocksFt);
  return plans.reduce((m, p) => (p.boughtIn < m.boughtIn - 1e-6 || (Math.abs(p.boughtIn - m.boughtIn) <= 1e-6 && p.joints < m.joints) ? p : m));
}

/** Every way to buy `rows` rows `lengthIn` long from `stocksFt`: one board, or whole boards of one stock length and the piece that is left. */
function rowPlans(lengthIn: number, rows: number, stocksFt: readonly number[]): RowPlan[] {
  const stocks = [...stocksFt].sort((a, b) => a - b);
  const longest = stocks[stocks.length - 1] * 12;
  const plans: RowPlan[] = [];
  // A piece no longer than stock: the stock that wastes least, several rows from one board where they fit.
  const piece = (len: number): { stock: number; per: number; boards: number; bought: number } => {
    let best: { stock: number; per: number; boards: number; bought: number } | null = null;
    for (const s of stocks) {
      const per = Math.floor((s * 12) / len + 1e-9);
      if (per < 1) continue;
      const boards = Math.ceil(rows / per - 1e-9);
      const bought = boards * s * 12;
      if (!best || bought < best.bought) best = { stock: s, per, boards, bought };
    }
    return best ?? { stock: stocks[stocks.length - 1], per: 1, boards: rows, bought: rows * longest };
  };
  const add = (buy: Map<number, number>, stock: number, n: number) => buy.set(stock, (buy.get(stock) ?? 0) + n);
  if (lengthIn <= longest + 1e-6) {
    const p = piece(lengthIn);
    const buy = new Map<number, number>();
    add(buy, p.stock, p.boards);
    plans.push({ cuts: [lengthIn], buy, boughtIn: p.bought, joints: 0 });
  }
  // Spliced — only a row longer than any board: whole boards of one stock length, then the piece that is left.
  for (const s of lengthIn <= longest + 1e-6 ? [] : stocks) {
    const full = s * 12;
    for (let n = 1; n * full < lengthIn - 1e-6 && n <= 6; n++) {
      const rest = lengthIn - n * full;
      if (rest > longest + 1e-6 || rest < 12) continue;
      const p = piece(rest);
      const buy = new Map<number, number>();
      add(buy, s, n * rows);
      add(buy, p.stock, p.boards);
      plans.push({ cuts: [...new Array<number>(n).fill(full), rest], buy, boughtIn: n * rows * full + p.bought, joints: n });
    }
  }
  if (plans.length === 0) {
    // Longer than anything above reaches: all longest boards, the last one cut.
    const n = Math.ceil(lengthIn / longest - 1e-9);
    const buy = new Map<number, number>();
    add(buy, stocks[stocks.length - 1], n * rows);
    const cuts = new Array<number>(n - 1).fill(longest);
    cuts.push(lengthIn - (n - 1) * longest);
    return [{ cuts, buy, boughtIn: n * rows * longest, joints: n - 1 }];
  }
  return plans;
}

/** How far apart the joints of two rows side by side are kept where the row can be bought that way, in. (two joist bays at 16 in.). */
export const JOINT_STAGGER_IN = 32;
/** How much more lumber than the cheapest way a way to lay a row may take and still be one of the ways the rows take in turn. */
const STAGGER_COST = 1.03;

/**
 * THE JOINTS OF SPLICED ROWS, STAGGERED (2026-11-15 — the owner, of a 24-ft deck in the 3D: "there is a line on the
 * floor… ten rows in a straight line, which is wrong, should be staggered"). A row longer than the longest board is
 * spliced, and every second row was turned end for end "so the joints stagger" — but the cheapest way to buy a 24-ft
 * row is two 12s, and two 12s turned end for end are two 12s: every row broke on one line down the middle of the deck.
 *
 * Now the rows take, in turn, EVERY way of buying the row that costs no more lumber than the cheapest (within 3%) —
 * a 24-ft row is 12 + 12, 16 + 8 or 20 + 4, each also turned end for end — in an order that keeps a row's joints as
 * far as it can from the joints of the row before (32 in. or more where the stock allows). The same feet of board are
 * bought; which lengths changes (some 16s and 20s among the 12s). A row that needs no splice is one board, as before.
 * Ways with more joints than the fewest are used only when the fewest give under three patterns to turn through.
 */
export function staggerRows(lengthIn: number, rows: number, stocksFt: readonly number[]): { cuts: number[][]; buy: Map<number, number>; lines: number } {
  const best = planRow(lengthIn, rows, stocksFt);
  if (best.joints === 0 || rows <= 1) return { cuts: new Array<number[]>(rows).fill(best.cuts), buy: best.buy, lines: best.joints ? 1 : 0 };
  const key = (cuts: readonly number[]) => [...cuts].sort((a, b) => a - b).map((c) => Math.round(c * 10)).join(",");
  const jointsOf = (cuts: readonly number[]) => {
    const at: number[] = [];
    let x = 0;
    for (const c of cuts.slice(0, -1)) at.push((x += c));
    return at;
  };
  const near = rowPlans(lengthIn, rows, stocksFt).filter((p) => p.boughtIn <= best.boughtIn * STAGGER_COST + 1e-6);
  const patternsOf = (plans: RowPlan[]) => {
    const seen = new Set<string>();
    const out: Array<{ plan: string; cuts: number[]; joints: number[] }> = [];
    for (const p of plans) {
      // Its pieces in the order bought, turned end for end, and — three pieces or more — begun with each piece in turn.
      const orders = [p.cuts, [...p.cuts].reverse(), ...p.cuts.slice(1).map((_, i) => [...p.cuts.slice(i + 1), ...p.cuts.slice(0, i + 1)])];
      for (const cuts of orders) {
        const joints = jointsOf(cuts);
        const id = joints.map((j) => Math.round(j)).join(",");
        if (seen.has(id)) continue;
        seen.add(id);
        out.push({ plan: key(p.cuts), cuts, joints });
      }
    }
    return out;
  };
  let patterns = patternsOf(near.filter((p) => p.joints === best.joints));
  if (patterns.length < 3) patterns = patternsOf(near.filter((p) => p.joints <= best.joints + 1));
  // ONE WAY ONLY (a line sold in one length: a 40-ft row of 20-footers is 20 + 20 and nothing else): every second row
  // has one of its whole boards cut in two and a part laid at each end — the same boards bought, one more joint in
  // that row, and its joints 4 ft or more from the row beside it.
  if (patterns.length < 2) {
    const whole = best.cuts.findIndex((c) => c >= 96 && Math.abs(c / 48 - Math.round(c / 48)) < 1e-6);
    if (whole >= 0) {
      const c = best.cuts[whole];
      const first = Math.max(48, Math.round(c / 2 / 48 - 0.25) * 48);
      const rest = best.cuts.filter((_, i) => i !== whole);
      const split = [first, ...rest, c - first];
      patterns.push({ plan: key(best.cuts), cuts: split, joints: jointsOf(split) });
    }
  }
  // The order they are taken in: each as far from the one before as any still to come, the cheapest plan's own first.
  const apart = (a: readonly number[], b: readonly number[]) => Math.min(...a.flatMap((x) => b.map((y) => Math.abs(x - y))));
  const order = [patterns.find((q) => q.plan === key(best.cuts)) ?? patterns[0]];
  const left = patterns.filter((q) => q !== order[0]);
  while (left.length && order.length < 6) {
    const prev = order[order.length - 1];
    left.sort((a, b) => apart(b.joints, prev.joints) - apart(a.joints, prev.joints) || a.joints.length - b.joints.length);
    order.push(left.shift()!);
  }
  // (Round the turn too: the last of the cycle beside the first. One that would sit on the first's line is left out.)
  while (order.length > 2 && apart(order[order.length - 1].joints, order[0].joints) < JOINT_STAGGER_IN && apart(order[order.length - 2].joints, order[0].joints) >= JOINT_STAGGER_IN) order.pop();
  const cuts = Array.from({ length: rows }, (_, i) => order[i % order.length].cuts);
  // Bought plan by plan, for the rows each lays.
  const count = new Map<string, number>();
  for (let i = 0; i < rows; i++) count.set(order[i % order.length].plan, (count.get(order[i % order.length].plan) ?? 0) + 1);
  const buy = new Map<number, number>();
  for (const [plan, n] of count) {
    const bought = rowPlans(lengthIn, n, stocksFt).find((p) => key(p.cuts) === plan) ?? planRow(lengthIn, n, stocksFt);
    for (const [stock, k] of bought.buy) buy.set(stock, (buy.get(stock) ?? 0) + k);
  }
  return { cuts, buy, lines: new Set(order.flatMap((q) => q.joints.map((j) => Math.round(j)))).size };
}

/** A convex ring clipped to a half-plane: keep the side where ax + by ≤ c. */
function clipHalf(ring: Array<[number, number]>, a: number, b: number, c: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % ring.length];
    const fp = a * p[0] + b * p[1] - c;
    const fq = a * q[0] + b * q[1] - c;
    if (fp <= 0) out.push(p);
    if ((fp < 0 && fq > 0) || (fp > 0 && fq < 0)) {
      const t = fp / (fp - fq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

/** A rectangle clipped to the deck's outline (convex for a rectangle with a shaped front). */
export function clipToOutline(x0: number, y0: number, x1: number, y1: number, outline: Array<{ x: number; y: number }>): Array<[number, number]> {
  let ring: Array<[number, number]> = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  // The outline runs clockwise in plan (x right, y down the page): keep the right-hand side of each edge.
  for (let i = 0; i < outline.length && ring.length; i++) {
    const A = outline[i];
    const B = outline[(i + 1) % outline.length];
    const ex = B.x - A.x;
    const ey = B.y - A.y;
    // Inside is where e × (p − A) ≥ 0, i.e. ex·(py − Ay) − ey·(px − Ax) ≥ 0 → keep ey·px − ex·py ≤ ey·Ax − ex·Ay.
    ring = clipHalf(ring, ey, -ex, ey * A.x - ex * A.y);
  }
  return ring;
}

const ringArea = (ring: Array<[number, number]>) => Math.abs(ring.reduce((a, p, i) => a + p[0] * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * p[1], 0)) / 2;

/** The border as the plans and the notes say it: "a single picture-frame border in Biscayne along 40 ft of open edge", or "" for none. */
export function borderWords(s: Pick<DeckSurface, "border" | "borderLf" | "product">): string {
  if (!s.border) return "";
  return `a ${s.border === 2 ? "double" : "single"} picture-frame border${s.product.border ? ` in ${s.product.border.name}` : ""} along ${Math.round(s.borderLf / s.border)} ft of open edge`;
}

/** "a breaker board across the middle" / "two breaker boards at the thirds" */
export function breakerWords(s: Pick<DeckSurface, "breakers" | "product">): string {
  if (!s.breakers.length) return "";
  return `${s.breakers.length === 1 ? "a breaker board across the middle" : "two breaker boards at the thirds"} of the field${s.product.border ? `, in ${s.product.border.name}` : ""}`;
}

/** The boards and the fascia for a frame. */
/**
 * JOISTS ALONG THE HOUSE (2026-12-03; DeckFrame.turned). The boards always cross the joists, so on a turned frame they
 * run out from the house. They are laid on the deck as it was framed — seen from its side, where they are rows along
 * that view's "house" line like any deck's (and the border keeps off the edge that lies against the real house) — and
 * every piece is then turned back onto the plan with the frame: x and y change places. What is bought, the joints, the
 * waste and the fasteners are the side view's own; a breaker's line stays in that view's axes (`x` out from the house
 * line it was laid from), as a turned frame's beams do.
 */
function turnedSurface(s: DeckSurface): DeckSurface {
  const piece = (p: BoardPiece): BoardPiece => {
    // A piece's own turn is mirrored with it; one that ends up square to the plan is written square, with no turn.
    const yaw = p.yaw === undefined ? 0 : -p.yaw;
    const quarter = Math.abs(Math.abs(yaw) - Math.PI / 2) < 1e-6;
    const flat = Math.abs(yaw) < 1e-6 || Math.abs(Math.abs(yaw) - Math.PI) < 1e-6;
    const { yaw: _turn, ...rest } = p;
    void _turn;
    return { ...rest, cx: p.cy, cy: p.cx, sx: quarter ? p.sx : p.sy, sy: quarter ? p.sy : p.sx, ...(quarter || flat ? {} : { yaw }) };
  };
  const ring = (r: number[]) => r.map((_, i) => r[i % 2 === 0 ? i + 1 : i - 1]);
  return {
    ...s,
    pieces: s.pieces.map(piece),
    shaped: s.shaped.map(ring),
    field: s.field.map((f) => ({ x0: f.y0, y0: f.x0, x1: f.y1, y1: f.x1 })),
    borderEdges: s.borderEdges.map((e) => ({ x0: e.y0, y0: e.x0, x1: e.y1, y1: e.x1, inX: e.inY, inY: e.inX })),
  };
}

export function deckSurface(frame: DeckFrame): DeckSurface {
  if (frame.turned && frame.sideView) return turnedSurface(deckSurface(frame.sideView));
  const { design, decking: product } = frame;
  const pattern = design.decking.pattern;
  const diagonal = pattern !== "straight";
  const zones = frame.zones.map((z) => z.zone);
  const W = Math.max(...zones.map((z) => z.x1));
  const depth = Math.max(...zones.map((z) => z.y1));
  const pitch = product.widthIn + product.gapIn;
  const againstHouse = design.placement !== "detached";
  // A DECK SEEN FROM ITS SIDE whose outline is not one of the design's shapes (2026-12-07; lib/deck/turned): its ring
  // and its cut corners are the frame's own — nothing here reads them off the design's shape then.
  const geom = frame.geom ?? null;
  const front = !geom && design.shape.kind === "rect" ? design.shape.front : undefined;
  const shaped = !!front && front.kind !== "straight";
  const bulgeIn = front?.kind === "curve" ? front.bulgeFt * 12 : 0;
  const outline = geom ? geom.outline : shapeOutline(design.shape);
  const frontAt = (x: number) => (shaped ? frontEdgeAt(design.shape, x) : depth);
  const farthest = depth + bulgeIn;
  const borderBoards = design.decking.border;
  const borderIn = borderBoards * pitch;
  // A quarter inch off the wall, so water and the siding have room; a free-standing deck's border runs along its back
  // too, and the field starts behind it. A deck that follows the wall (2026-10-19) starts at its back-most part — in a
  // set-back, behind the house line.
  const back0 = Math.min(0, ...zones.map((z) => z.y0));
  const first = back0 + (againstHouse ? 0.25 : borderIn);
  // THE SIDES AND THE BACK, BOWED (2026-11-15): the rows run on into a side's bulge, each cut to the arc; behind a free
  // deck's bowed back, more rows — on the same pitch — fill the bulge there.
  const bowIn = geom ? { left: 0, right: 0, back: 0 } : { left: Math.round(shapeBows(design.shape).left * 12), right: Math.round(shapeBows(design.shape).right * 12), back: againstHouse ? 0 : Math.round(shapeBows(design.shape).back * 12) };
  const bowedAside = bowIn.left > 0 || bowIn.right > 0 || bowIn.back > 0;
  const backRows = bowIn.back > 0 ? Math.ceil(bowIn.back / pitch) : 0;
  const rows = Math.max(1, Math.ceil((farthest - first + product.gapIn) / pitch - 1e-9));
  const wastePct = design.decking.wastePct + (diagonal ? 5 : 0) + (pattern === "herringbone" ? 5 : 0) + (borderBoards ? 3 : 0);
  const joistXs = frame.joists.filter((j) => !j.sister).map((j) => j.x);
  const open = (side: "left" | "right" | "front") => frame.edges.some((e) => e.side === side && !e.house);

  // CORNERS CUT AT AN ANGLE on a deck in parts (2026-11-14): the field stops along each cut — behind the border where
  // there is one — and the border's boards are mitred round it. (A rectangle's two clipped corners keep their own way.)
  // (Given geometry: a cut may be at the rows' near end too — `back`, the corner on the deck's back line.)
  const corners = geom ? geom.clips : design.shape.kind === "wall" ? frontClips(design.shape) : [];
  /** A rectangle of board less the corners cut at an angle: what is left of it, as rings ([x, y] pairs) — itself where no cut touches it. */
  const lessCorners = (x0: number, y0: number, x1: number, y1: number): Array<Array<[number, number]>> => {
    let rings: Array<Array<[number, number]>> = [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]];
    for (const k of corners) {
      const t = k.c + borderIn * Math.SQRT2;
      const xa = Math.min(k.x, k.x + k.dir * t);
      const xb = Math.max(k.x, k.x + k.dir * t);
      if ((k.back ? y0 >= k.y + t - 0.01 : y1 <= k.y - t + 0.01) || x1 <= xa + 0.01 || x0 >= xb - 0.01) continue;
      const next: Array<Array<[number, number]>> = [];
      for (const ring of rings) {
        // Beside the corner's square the board is whole; inside it, what lies behind the cut's line is kept.
        const beside = [clipHalf(ring, 1, 0, xa), clipHalf(ring, -1, 0, -xb)];
        const inside = k.back ? clipHalf(clipHalf(clipHalf(ring, -1, 0, -xa), 1, 0, xb), -k.dir, -1, -k.y - k.dir * k.x - t) : clipHalf(clipHalf(clipHalf(ring, -1, 0, -xa), 1, 0, xb), -k.dir, 1, k.y - k.dir * k.x - t);
        for (const q of [...beside, inside]) if (q.length >= 3 && ringArea(q) > 0.5) next.push(q);
      }
      rings = next;
    }
    return rings;
  };
  const isRect = (ring: Array<[number, number]>) => ring.length === 4 && ring.every((q, i) => Math.abs(q[0] - ring[(i + 1) % 4][0]) < 1e-6 || Math.abs(q[1] - ring[(i + 1) % 4][1]) < 1e-6);
  const pieces: BoardPiece[] = [];
  const shapedPieces: number[][] = [];
  const buy = new Map<number, number>();
  let netIn = 0;
  let crossings = 0;
  let borderLf = 0;
  let breakerLf = 0;
  let longestRowIn = 0;

  // The field: inside the border on the open sides, up to the front's line.
  const fieldX0 = (geom ? Math.min(...zones.map((z) => z.x0)) : 0) + (open("left") ? borderIn : 0);
  const fieldX1 = W - (open("right") ? borderIn : 0);
  const fieldFront = (x: number) => frontAt(x) - borderIn;
  // What a cut row of the field is clipped to: the outline with its front let down by the border's depth (the border
  // fills the rest; 2026-10-11 — clipped to the outline itself, a cut row ran on under the border's boards).
  // (Bowed sides or back: the outline let in by the border's depth along every open edge — it is convex, so each
  // edge's own line, moved in, cuts it.)
  const insetOutline = (): Array<{ x: number; y: number }> => {
    let ring: Array<[number, number]> = outline.map((p) => [p.x, p.y]);
    // (Clockwise or not, the clip keeps one side of a line: start from the ring as it runs.)
    for (const e of ringEdges(outline)) {
      if (e.length < 0.5) continue;
      const house = e.A.y < 0.5 && e.B.y < 0.5 && e.A.y > -0.5 && e.B.y > -0.5 && againstHouse;
      if (house) continue;
      ring = clipHalf(ring, e.outX, e.outY, e.outX * e.A.x + e.outY * e.A.y - borderIn);
      if (ring.length < 3) break;
    }
    return ring.length >= 3 ? ring.map(([x, y]) => ({ x, y })) : outline;
  };
  const fieldOutline = borderIn > 0 ? (bowedAside ? insetOutline() : outline.map((p) => (p.y < 0.5 ? p : { x: p.x, y: p.y - borderIn }))) : outline;

  // The border's edges, read once: which carry it, how they meet at the corners, and the bands of deck they cover.
  const bEdges = borderBoards > 0 ? ringEdges(outline) : [];
  const nB = bEdges.length;
  const onEdge = (e: RingEdge, fe: DeckFrame["edges"][number]) => Math.abs((e.A.x + e.B.x) / 2 - (fe.x0 + fe.x1) / 2) < 0.6 && Math.abs((e.A.y + e.B.y) / 2 - (fe.y0 + fe.y1) / 2) < 0.6;
  // (Past the house's corner — 2026-11-14 — a back edge is an open one: the frame's own edges say which.)
  const isHouse = (e: RingEdge) => (e.A.y < 0.5 && e.B.y < 0.5 && againstHouse && !frame.edges.some((fe) => !fe.house && fe.side === "back" && onEdge(e, fe))) || frame.edges.some((fe) => fe.house && onEdge(e, fe));
  const on = bEdges.map((e) => e.length >= 2 && !isHouse(e));
  const square = bEdges.map((e) => Math.abs(e.ux) < 1e-6 || Math.abs(e.uy) < 1e-6);
  const trimA = bEdges.map(() => 0);
  const trimB = bEdges.map(() => 0);
  for (let i = 0; i < nB; i++) {
    const j = (i + 1) % nB;
    if (!on[i] || !on[j] || !square[i] || !square[j]) continue;
    if (bEdges[i].turnAtB > 0) {
      // An outside corner: the longer edge's boards run through, the shorter one's stop against them.
      if (bEdges[i].length >= bEdges[j].length) trimA[j] = borderIn;
      else trimB[i] = borderIn;
    } else if (bEdges[i].turnAtB < 0) {
      // An inside corner (an L's notch): the two bands part there — the longer edge's boards run on to close the frame.
      if (bEdges[i].length >= bEdges[j].length) trimB[i] = -borderIn;
      else trimA[j] = -borderIn;
    }
  }
  /** The bands of deck under the border's square-laid boards: the field keeps out of them. */
  const bands: Array<{ x0: number; x1: number; y0: number; y1: number }> = [];
  bEdges.forEach((e, i) => {
    if (!on[i] || !square[i]) return;
    const a = Math.min(0, trimA[i]);
    const b = e.length - Math.min(0, trimB[i]);
    const xs = [e.A.x + e.ux * a, e.A.x + e.ux * b, e.A.x + e.ux * a - e.outX * borderIn, e.A.x + e.ux * b - e.outX * borderIn];
    const ys = [e.A.y + e.uy * a, e.A.y + e.uy * b, e.A.y + e.uy * a - e.outY * borderIn, e.A.y + e.uy * b - e.outY * borderIn];
    bands.push({ x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) });
  });
  /** A row's stretch from a to b across the deck, lying between ya and yb, less the border's bands: cut short beside one, ripped along one. */
  const lessBands = (a: number, b: number, ya: number, yb: number): Array<{ x0: number; x1: number; y0: number; y1: number }> => {
    if (!bands.length) return [{ x0: a, x1: b, y0: ya, y1: yb }];
    const xs = [a, b];
    for (const r of bands) {
      if (!(r.y1 > ya + 0.01 && r.y0 < yb - 0.01)) continue;
      if (r.x0 > a + 0.01 && r.x0 < b - 0.01) xs.push(r.x0);
      if (r.x1 > a + 0.01 && r.x1 < b - 0.01) xs.push(r.x1);
    }
    xs.sort((p, q) => p - q);
    const out: Array<{ x0: number; x1: number; y0: number; y1: number }> = [];
    for (let i = 0; i + 1 < xs.length; i++) {
      const xa = xs[i];
      const xb = xs[i + 1];
      if (xb - xa < 0.01) continue;
      const xm = (xa + xb) / 2;
      let left: Array<[number, number]> = [[ya, yb]];
      for (const r of bands) {
        if (!(xm > r.x0 && xm < r.x1)) continue;
        left = left.flatMap(([p, q]): Array<[number, number]> => (r.y0 >= q - 0.01 || r.y1 <= p + 0.01 ? [[p, q]] : [[p, Math.min(q, r.y0)], [Math.max(p, r.y1), q]]));
        left = left.filter(([p, q]) => q - p > 0.01);
      }
      const best = left.sort((p, q) => q[1] - q[0] - (p[1] - p[0]))[0];
      if (!best || best[1] - best[0] <= 0.25) continue;
      const last = out[out.length - 1];
      if (last && Math.abs(last.x1 - xa) < 0.01 && Math.abs(last.y0 - best[0]) < 0.01 && Math.abs(last.y1 - best[1]) < 0.01) last.x1 = xb;
      else out.push({ x0: xa, x1: xb, y0: best[0], y1: best[1] });
    }
    return out;
  };
  /** The field as rectangles: the deck's own, less the bands — merged along the house, then out from it. */
  const fieldCells = (): DeckSurface["field"] => {
    const plain = zones.map((z) => ({ x0: z.x0, y0: z.y0, x1: z.x1, y1: z.y1 }));
    if (!bands.length) return plain;
    const cut = (vs: number[]) => [...new Set(vs.map((v) => Math.round(v * 1000) / 1000))].sort((p, q) => p - q);
    const xs = cut([...zones.flatMap((z) => [z.x0, z.x1]), ...bands.flatMap((r) => [r.x0, r.x1])]);
    const ys = cut([...zones.flatMap((z) => [z.y0, z.y1]), ...bands.flatMap((r) => [r.y0, r.y1])]);
    const rowsOut: DeckSurface["field"] = [];
    for (let j = 0; j + 1 < ys.length; j++) {
      const ym = (ys[j] + ys[j + 1]) / 2;
      let run: { x0: number; x1: number } | null = null;
      const flush = () => {
        if (!run) return;
        const prev = rowsOut.find((c) => Math.abs(c.y1 - ys[j]) < 0.001 && Math.abs(c.x0 - run!.x0) < 0.001 && Math.abs(c.x1 - run!.x1) < 0.001);
        if (prev) prev.y1 = ys[j + 1];
        else rowsOut.push({ x0: run.x0, y0: ys[j], x1: run.x1, y1: ys[j + 1] });
        run = null;
      };
      for (let i = 0; i + 1 < xs.length; i++) {
        const xm = (xs[i] + xs[i + 1]) / 2;
        const inside = zones.some((z) => xm > z.x0 && xm < z.x1 && ym > z.y0 && ym < z.y1) && !bands.some((r) => xm > r.x0 && xm < r.x1 && ym > r.y0 && ym < r.y1);
        if (!inside) flush();
        else if (run) run.x1 = xs[i + 1];
        else run = { x0: xs[i], x1: xs[i + 1] };
      }
      flush();
    }
    return rowsOut.filter((c) => c.x1 - c.x0 > 0.5 && c.y1 - c.y0 > 0.5);
  };
  // BREAKER BOARDS (2026-11-14 — the owner: "more options to build luxury"). A board laid ACROSS the field, out from
  // the house, in the border's colour: every row of the field stops against it, so a deck wider than the longest board
  // has no butt joints — each row is two (or three) whole boards — and the floor reads as panels. It is one more band
  // the field keeps out of. One sits in the middle of the field's width, two at its thirds; each runs the whole depth
  // of the field where it stands. Not laid where a row beside it would be shorter than 2 ft, on boards laid on the
  // diagonal or in a herringbone (design.ts reads it off those), or under a bowed or clipped front.
  const breakersAsked = !diagonal && !shaped ? (design.decking.breakers ?? 0) : 0;
  const breakers: DeckSurface["breakers"] = [];
  if (breakersAsked) {
    const before = fieldCells();
    const half = product.widthIn / 2 + product.gapIn;
    /** The stretches of field a breaker at `x` would cross — none where a board beside it would be shorter than 2 ft. */
    const crossed = (x: number) => {
      const here = before.filter((c) => c.x0 < x - half + 0.01 && c.x1 > x + half - 0.01);
      return here.length && !here.some((c) => x - half - c.x0 < 24 || c.x1 - x - half < 24) && !breakers.some((q) => Math.abs(q.x - x) < 30) ? here : null;
    };
    for (let k = 1; k <= breakersAsked; k++) {
      const nominal = Math.round(fieldX0 + ((fieldX1 - fieldX0) * k) / (breakersAsked + 1));
      // Where its own place leaves a stub (an L's inside corner a hand away), the nearest place that does not, within
      // a quarter of the field's width.
      let x = nominal;
      let here = crossed(x);
      for (let step = 6; !here && step <= (fieldX1 - fieldX0) / 4; step += 6) {
        for (const at of [nominal - step, nominal + step]) {
          const got = crossed(at);
          if (got) {
            here = got;
            x = at;
            break;
          }
        }
      }
      if (!here) continue;
      const y0 = Math.min(...here.map((c) => c.y0));
      const y1 = Math.max(...here.map((c) => c.y1));
      if (!(y1 - y0 > 12)) continue;
      bands.push({ x0: x - half, x1: x + half, y0, y1 });
      // (A quarter inch off the wall, as the rows are.)
      breakers.push({ x, y0: againstHouse && y0 <= back0 + 0.01 ? y0 + 0.25 : y0, y1 });
    }
  }
  const field = fieldCells();

  /** Where the field's row at depth y0 (its near edge) runs, on a shaped front: the x range where the front is still past it. */
  const rowRange = (y0: number): [number, number] | null => {
    if (!shaped) return [fieldX0, fieldX1];
    if (fieldFront(W / 2) < y0 + 0.5) return null;
    // Symmetric about the middle: find the left end where the front first reaches y0.
    let lo = 0;
    let hi = W / 2;
    if (fieldFront(lo) >= y0 + 0.5) return [fieldX0, fieldX1];
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (fieldFront(mid) >= y0 + 0.5) hi = mid;
      else lo = mid;
    }
    return [Math.max(fieldX0, hi), Math.min(fieldX1, W - hi)];
  };

  if (!diagonal) {
    // Rows by the length of deck under them; an L has two lengths, a shaped front its own at every row.
    const groups = new Map<string, { x0: number; x1: number; ys: Array<{ y: number; w: number; cut: boolean }> }>();
    for (let r = -backRows; r < rows; r++) {
      const y0 = first + r * pitch;
      const far = shaped ? farthest - borderIn : depth - (open("front") ? borderIn : 0);
      const w = Math.min(product.widthIn, far - y0);
      if (!(w > 0.25)) continue;
      const yc = y0 + w / 2;
      let x0: number;
      let x1: number;
      let cut = false;
      if (shaped) {
        const range = rowRange(y0);
        if (!range) continue;
        [x0, x1] = range;
        // The row is cut to the line when its far edge is past the front anywhere along it.
        cut = fieldFront(x0 + 0.01) < y0 + w + 0.5 || fieldFront(x1 - 0.01) < y0 + w + 0.5;
        // …and where a side bows (2026-11-15) it runs on into the bulge, cut to the arc; behind the deck's own back
        // line (a free deck's bowed back) it is cut to that arc.
        const reach = (side: "left" | "right") => (bowIn[side] > 0 ? Math.max(sideBowAt(design.shape, side, y0), sideBowAt(design.shape, side, y0 + w), sideBowAt(design.shape, side, y0 + w / 2)) : 0);
        const rl = reach("left");
        const rr = reach("right");
        if (rl > 0.5) x0 = Math.min(x0, -rl);
        if (rr > 0.5) x1 = Math.max(x1, W + rr);
        if (rl > 0.5 || rr > 0.5 || y0 < first - 0.01 || (bowIn.back > 0 && borderIn > 0)) cut = true;
      } else {
        // The zones under the row, side by side; a gap between them (a bump-out in the middle of a deck that follows
        // the wall) breaks the row in two — no board runs through the house.
        const under = zones.filter((z) => yc >= z.y0 && yc <= z.y1).sort((a, b) => a.x0 - b.x0);
        if (under.length === 0) continue;
        const runs: Array<[number, number]> = [];
        for (const z of under) {
          const last = runs[runs.length - 1];
          if (last && z.x0 <= last[1] + 0.5) last[1] = Math.max(last[1], z.x1);
          else runs.push([z.x0, z.x1]);
        }
        for (const [a, b] of runs) {
          // Less the border's bands (2026-11-13): on a rectangle that is the three sides the field was always pulled in
          // from; on an L or a deck along a stepped wall it is every open edge, wherever it lies.
          for (const pc of lessBands(a, b, y0, y0 + w)) {
            if (!(pc.x1 - pc.x0 > 2)) continue;
            const key = `${Math.round(pc.x0)}:${Math.round(pc.x1)}`;
            const g = groups.get(key) ?? { x0: pc.x0, x1: pc.x1, ys: [] };
            g.ys.push({ y: (pc.y0 + pc.y1) / 2, w: pc.y1 - pc.y0, cut });
            groups.set(key, g);
          }
        }
        continue;
      }
      if (!(x1 - x0 > 2)) continue;
      const key = `${Math.round(x0)}:${Math.round(x1)}`;
      const g = groups.get(key) ?? { x0, x1, ys: [] };
      g.ys.push({ y: yc, w, cut });
      groups.set(key, g);
    }
    for (const g of groups.values()) {
      const length = g.x1 - g.x0;
      longestRowIn = Math.max(longestRowIn, length);
      // (A spliced row's joints are staggered: the rows take every cheapest way to buy the row in turn — staggerRows.)
      const lay = staggerRows(length, g.ys.length, product.lengthsFt);
      for (const [stock, n] of lay.buy) buy.set(stock, (buy.get(stock) ?? 0) + n);
      netIn += length * g.ys.length;
      crossings += g.ys.length * joistXs.filter((x) => x > g.x0 && x < g.x1).length;
      g.ys.forEach((row, i) => {
        const cuts = lay.cuts[i];
        let at = g.x0;
        for (const c of cuts) {
          if (row.cut) {
            const ring = clipToOutline(at, row.y - row.w / 2, at + c, row.y + row.w / 2, fieldOutline);
            if (ring.length >= 3 && ringArea(ring) > 4) shapedPieces.push(ring.flatMap((p) => [p[0], p[1]]));
          } else if (corners.length) {
            for (const ring of lessCorners(at, row.y - row.w / 2, at + c, row.y + row.w / 2)) {
              if (isRect(ring)) {
                const xs = ring.map((q) => q[0]);
                const ys = ring.map((q) => q[1]);
                pieces.push({ cx: (Math.min(...xs) + Math.max(...xs)) / 2, cy: (Math.min(...ys) + Math.max(...ys)) / 2, sx: Math.max(...xs) - Math.min(...xs), sy: Math.max(...ys) - Math.min(...ys) });
              } else if (ringArea(ring) > 4) shapedPieces.push(ring.flatMap((q) => [q[0], q[1]]));
            }
          } else pieces.push({ cx: at + c / 2, cy: row.y, sx: c, sy: row.w });
          at += c;
        }
      });
    }
  } else {
    // A rectangle's field as it was always figured; any other outline's, the field's own rectangles.
    const areaIn = !geom && design.shape.kind === "rect" ? zones.reduce((a, z) => a + (z.x1 - z.x0) * (z.y1 - z.y0), 0) - (borderBoards ? borderIn * (open("left") ? depth : 0) + borderIn * (open("right") ? depth : 0) + borderIn * W : 0) : field.reduce((a, c) => a + (c.x1 - c.x0) * (c.y1 - c.y0), 0);
    netIn = Math.max(0, areaIn) / pitch;
    // On the diagonal a board meets the joists farther apart by the square root of two.
    crossings = Math.round(netIn / (frame.spacingIn * Math.SQRT2));
    const longest = Math.max(...product.lengthsFt);
    buy.set(longest, Math.ceil(netIn / (longest * 12) - 1e-9));
  }

  // The border: boards along every open edge, one or two deep, INSIDE the outline (2026-10-11). They were laid on the
  // yard's side of each edge — outside the deck — and the pieces along the sides lay across the field instead of along
  // their edge, crossing the field's boards in one plane (the 3D flickered). Square edges get boards butted at a square
  // corner: the longer edge's run through and the shorter one's stop against them. A clipped or bowed front's pieces
  // are cut to fit, as flat rings that follow the front straight down by the border's depth (as the field's cut does)
  // and start above a side's boards where those run up to the corner.
  const shapedBorderFrom = shapedPieces.length;
  const borderStock: DeckSurface["borderStock"] = [];
  if (borderBoards > 0) {
    const edges = bEdges;
    const n = nB;
    // The sides' boards, as rectangles, for the front's pieces to start above.
    const sideRects: Array<{ x0: number; x1: number; y0: number; y1: number }> = [];
    // (A deck in parts with corners cut at an angle: every bordered edge is straight, square to its neighbour or not —
    // each board is cut to the mitre the corner makes, half the turn at each end.)
    const angled = corners.length > 0;
    const mitred = angled || on.every((v, i) => !v || square[i]);
    for (let i = 0; i < n; i++) {
      if (!on[i]) continue;
      const e = edges[i];
      borderLf += (borderBoards * e.length) / 12;
      crossings += borderBoards * Math.round(e.length / frame.spacingIn);
      if (!square[i] && !angled) continue;
      const alongX = Math.abs(e.uy) < 1e-6;
      // MITRED AT THE CORNERS (2026-11-13). Where every bordered edge is straight and square to its neighbours — a
      // rectangle, an L, a deck along a stepped wall — two border boards that meet are cut 45° to each other: at an
      // outside corner each is shorter along its inner edge, at an inside corner longer. They were butted (the longer
      // edge's board ran through) while the note on them said "mitred". A board that meets no other border board at
      // either end (it runs to the house wall both ways) stays a plain board. A bowed or clipped front keeps its own
      // cut pieces, below.
      if (mitred) {
        const p = (i - 1 + n) % n;
        const q = (i + 1) % n;
        // How far along the edge a board's line at depth `o` starts and ends: at the corner's mitre, or square at the edge's own end.
        // (Square corners: a full board's width in or out, as it always was; any other turn, by half its angle.)
        const mitre = (turn: number, o: number) => (Math.abs(Math.abs(turn) - Math.PI / 2) < 1e-6 ? Math.sign(turn) * o : o * Math.tan(turn / 2));
        const meets = (k: number) => on[k] && (square[k] || angled);
        const startAt = (o: number) => (meets(p) && edges[p].turnAtB !== 0 ? mitre(edges[p].turnAtB, o) : 0);
        const endAt = (o: number) => e.length - (meets(q) && e.turnAtB !== 0 ? mitre(e.turnAtB, o) : 0);
        const cut = (meets(p) && edges[p].turnAtB !== 0) || (meets(q) && e.turnAtB !== 0) || !square[i];
        const at = (along: number, off: number): [number, number] => [e.A.x + e.ux * along - e.outX * off, e.A.y + e.uy * along - e.outY * off];
        for (let k = 0; k < borderBoards; k++) {
          const o0 = (k + 0.5) * pitch - product.widthIn / 2;
          const o1 = o0 + product.widthIn;
          if (!cut) {
            const off = (k + 0.5) * pitch;
            pieces.push({ cx: e.A.x + e.ux * (e.length / 2) - e.outX * off, cy: e.A.y + e.uy * (e.length / 2) - e.outY * off, sx: alongX ? e.length : product.widthIn, sy: alongX ? product.widthIn : e.length, border: true });
            continue;
          }
          const ring = [at(startAt(o0), o0), at(endAt(o0), o0), at(endAt(o1), o1), at(startAt(o1), o1)];
          if (ringArea(ring) > 4) shapedPieces.push(ring.flatMap((pt) => [pt[0], pt[1]]));
        }
        continue;
      }
      const len = e.length - trimA[i] - trimB[i];
      if (!(len > 1)) continue;
      const mid = trimA[i] + len / 2;
      for (let k = 0; k < borderBoards; k++) {
        const off = (k + 0.5) * pitch;
        pieces.push({ cx: e.A.x + e.ux * mid - e.outX * off, cy: e.A.y + e.uy * mid - e.outY * off, sx: alongX ? len : product.widthIn, sy: alongX ? product.widthIn : len, border: true });
      }
      if (!alongX) {
        const ya = e.A.y + e.uy * trimA[i];
        const yb = e.A.y + e.uy * (e.length - trimB[i]);
        sideRects.push({ x0: Math.min(e.A.x, e.A.x - e.outX * borderIn), x1: Math.max(e.A.x, e.A.x - e.outX * borderIn), y0: Math.min(ya, yb), y1: Math.max(ya, yb) });
      }
    }
    for (let i = 0; i < n; i++) {
      if (!on[i] || square[i] || angled) continue;
      const e = edges[i];
      const xa = Math.min(e.A.x, e.B.x);
      const xb = Math.max(e.A.x, e.B.x);
      if (!(xb - xa > 0.5)) continue;
      const g = (x: number) => e.A.y + ((x - e.A.x) * (e.B.y - e.A.y)) / (e.B.x - e.A.x);
      for (let k = 0; k < borderBoards; k++) {
        const top = k * pitch + product.gapIn / 2;
        const bot = (k + 1) * pitch - product.gapIn / 2;
        let parts: Array<Array<[number, number]>> = [[[xa, g(xa) - bot], [xb, g(xb) - bot], [xb, g(xb) - top], [xa, g(xa) - top]]];
        for (const r of sideRects) {
          const next: Array<Array<[number, number]>> = [];
          for (const ring of parts) {
            const right = r.x1 >= W - 0.5;
            // Clear of the side's boards: across them (x past their inner edge), or above their last board.
            const across = right ? clipHalf(ring, 1, 0, r.x0) : clipHalf(ring, -1, 0, -r.x1);
            const above = clipHalf(right ? clipHalf(ring, -1, 0, -r.x0) : clipHalf(ring, 1, 0, r.x1), 0, -1, -r.y1);
            for (const q of [across, above]) if (q.length >= 3 && ringArea(q) > 0.5) next.push(q);
          }
          parts = next;
        }
        for (const q of parts) shapedPieces.push(q.flatMap((pt) => [pt[0], pt[1]]));
      }
    }
    const longest = Math.max(...product.lengthsFt);
    netIn += borderLf * 12;
    const borderCount = Math.ceil((borderLf * 12 * 1.05) / (longest * 12) - 1e-9);
    // In a second colour the border is its own order: it cannot be cut from the field's offcuts.
    if (product.border) borderStock.push({ lengthFt: longest, count: borderCount });
    else buy.set(longest, (buy.get(longest) ?? 0) + borderCount);
  }

  // The breaker boards themselves: laid out from the house, in the border's colour — its own order where that is a
  // second colour, the field's stock where it is not.
  for (const b of breakers) {
    const len = b.y1 - b.y0;
    const plan = planRow(len, 1, product.lengthsFt);
    let at = b.y0;
    for (const c of plan.cuts) {
      pieces.push({ cx: b.x, cy: at + c / 2, sx: c, sy: product.widthIn, yaw: Math.PI / 2, border: true, breaker: true });
      at += c;
    }
    breakerLf += len / 12;
    netIn += len;
    crossings += Math.round(len / frame.spacingIn);
    for (const [stockFt, count] of plan.buy) {
      if (product.border) {
        const have = borderStock.find((q) => q.lengthFt === stockFt);
        if (have) have.count += count;
        else borderStock.push({ lengthFt: stockFt, count });
      } else buy.set(stockFt, (buy.get(stockFt) ?? 0) + count);
    }
  }

  // The waste allowance, in the length the job uses most.
  const boughtBefore = [...buy].reduce((a, [s, n]) => a + s * n, 0);
  if (wastePct > 0 && buy.size > 0) {
    const [main] = [...buy].sort((a, b) => b[0] * b[1] - a[0] * a[1])[0];
    buy.set(main, (buy.get(main) ?? 0) + Math.ceil((boughtBefore * wastePct) / 100 / main - 1e-9));
  }
  const stock = [...buy].filter(([, n]) => n > 0).map(([lengthFt, count]) => ({ lengthFt, count })).sort((a, b) => a.lengthFt - b.lengthFt);

  const fasteningAsked = design.decking.fastening;
  const fastening: DeckSurface["fastening"] = fasteningAsked === "hidden" && product.hiddenFasteners ? "hidden" : fasteningAsked === "screws" ? "screws" : product.hiddenFasteners && product.family !== "hardwood" && product.family !== "modified" ? "hidden" : "screws";

  // Fascia: on by default where the boards are not wood, covering the rim on every open edge.
  const synthetic = product.family === "composite" || product.family === "pvc" || product.family === "mineral" || product.family === "aluminum";
  const fasciaOn = design.decking.fascia === "match" || (design.decking.fascia === "auto" && synthetic);
  const fasciaLf = frame.openEdgeFt;
  return {
    product,
    diagonal,
    pattern,
    border: borderBoards,
    borderLf: Math.round(borderLf * 10) / 10,
    rows,
    pieces,
    shaped: shapedPieces,
    shapedBorderFrom,
    field,
    breakers,
    breakerLf: Math.round(breakerLf * 10) / 10,
    breakersLeftOut: (design.decking.breakers ?? 0) - breakers.length,
    breakerBackingIn: breakers.flatMap((b) => new Array<number>(3).fill(Math.round(b.y1 - b.y0))),
    longestRowIn: Math.round(longestRowIn * 10) / 10,
    borderBackingIn: bEdges.flatMap((e, i) => (on[i] && square[i] && Math.abs(e.ux) < 1e-6 ? new Array<number>(borderBoards).fill(Math.round(e.length)) : [])),
    borderEdges: bEdges.filter((_, i) => on[i]).map((e) => ({ x0: e.A.x, y0: e.A.y, x1: e.B.x, y1: e.B.y, inX: -e.outX, inY: -e.outY })),
    stock,
    borderStock,
    netLf: Math.round((netIn / 12) * 10) / 10,
    boughtLf: [...stock, ...borderStock].reduce((a, s) => a + s.lengthFt * s.count, 0),
    wastePct,
    crossings,
    fastening,
    fascia: {
      on: fasciaOn,
      kind: synthetic ? "composite" : "wood",
      lf: fasciaOn ? Math.round(fasciaLf * 10) / 10 : 0,
      heightIn: frame.joistTopIn - frame.joistBottomIn,
      // Ten percent for the mitres and the joints, in 12-ft boards.
      boards: fasciaOn ? Math.ceil((fasciaLf * 1.1) / 12 - 1e-9) : 0,
    },
  };
}
