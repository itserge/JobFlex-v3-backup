// THE DRIVEWAY, FOUND (2026-11-20 — owner, after trying the one-tap "driveway & paving" on real addresses: "make better
// accuracy for driveways, it's not reading right"). The first reading offered every pixel the photo's classes called
// "hard surface", and that class is whatever is left when a pixel is neither green nor earth-coloured — so on real
// lots (Mill Creek and Kenmore, Washington; Naperville, Illinois) it offered the SHADE beside a house as paving, and
// missed a pale concrete drive altogether (cream concrete is "warm": it read as a planting bed).
//
// A driveway is told by what it does, not by its colour alone: it runs from the street to the house or the garage, a
// car's width and more. So, from the photo's own pixels:
//   paving for sure — lit ground that is not green and is grey or bluish (asphalt, concrete, pavers; paving in open
//     shade is lit by the sky and reads blue);
//   pale ground — lit, not green, warm and bright (cream concrete, exposed aggregate, gravel — but dry grass and bare
//     soil too): paving only when it is shaped and placed like a driveway, or touches the house or the drive;
//   shade — too dark to tell: paving only where it lies INSIDE the paving's own shape (a tree's shadow across the
//     drive, a parked dark car, the house's shadow between the lit drive and the garage door); grey ground in open
//     shade with no green left in it may also be a drive wholly in shadow — taken only when it is plainly one;
//   a thin strip hugging a wall — the roof's own edge showing past the building's outline, not a walk;
//   the street — the big paved ground outside the lot line; a rural lot line that runs down the middle of the road
//     has that strip of road taken out.
// The driveway is the paving a car's width across that reaches the street and comes up to a building; paths are too
// narrow to be it, and what is left — the patio, the walks — is offered apart. Under a tree's crown the ground is not
// seen from the air and nothing is claimed there. A reading to adjust, never the measure. Pure.
import { distanceTo } from "./geo";
import { CLS, type Raster } from "./classify";

export const PAVED = { NONE: 0, DRIVE: 1, OTHER: 2 } as const;

export type PavingInput = {
  raster: Raster;
  /** The photo's classes as read (for the buildings, the water, the crowns). */
  labels: Uint8Array;
  /** 1 inside the lot. */
  lot: Uint8Array;
  /** The photo's own lines, from the classifier. */
  vegT: number;
  shadowT: number;
  /** The lot line is the county's: the street lies outside it. False on a stand-in square, where the street can't be
   *  told from the lot — nothing is called a driveway then. */
  parcel: boolean;
};

const KIND = { NONE: 0, SURE: 1, PALE: 2, SHADE: 3, DIM: 4 } as const;

/** Pixels within `r` of an `on` pixel. */
function grow(on: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const d = distanceTo(on, w, h);
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = d[i] <= r ? 1 : 0;
  return out;
}
/** Pixels deeper than `r` inside `on` (the picture's own border is not an edge). */
function shrink(on: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const off = new Uint8Array(w * h);
  for (let i = 0; i < off.length; i++) off[i] = on[i] ? 0 : 1;
  const d = distanceTo(off, w, h);
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = on[i] && d[i] > r ? 1 : 0;
  return out;
}

type Piece = { px: number[] };
/** Connected pieces of a mask (corners touch). */
function pieces(on: Uint8Array, w: number, h: number): Piece[] {
  const seen = new Uint8Array(w * h);
  const out: Piece[] = [];
  for (let i0 = 0; i0 < on.length; i0++) {
    if (!on[i0] || seen[i0]) continue;
    const px: number[] = [];
    const q = [i0];
    seen[i0] = 1;
    while (q.length) {
      const i = q.pop()!;
      px.push(i);
      const x = i % w;
      const y = (i - x) / w;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const k = yy * w + xx;
          if (on[k] && !seen[k]) {
            seen[k] = 1;
            q.push(k);
          }
        }
    }
    out.push({ px });
  }
  return out;
}

/** Holes in a mask smaller than `maxPx` (a parked car, a planter) filled in. */
function fillHoles(on: Uint8Array, w: number, h: number, maxPx: number): void {
  const off = new Uint8Array(w * h);
  for (let i = 0; i < off.length; i++) off[i] = on[i] ? 0 : 1;
  for (const p of pieces(off, w, h)) {
    if (p.px.length > maxPx) continue;
    let edge = false;
    for (const i of p.px) {
      const x = i % w;
      const y = (i - x) / w;
      if (!x || !y || x === w - 1 || y === h - 1) {
        edge = true;
        break;
      }
    }
    if (!edge) for (const i of p.px) on[i] = 1;
  }
}

/** The driveway and the other paving on a lot, a class a pixel (PAVED). */
export function findPaving(inp: PavingInput): Uint8Array {
  const { raster, labels, lot, vegT, shadowT, parcel } = inp;
  const { w, h, gsdM, rgb, nir, chm } = raster;
  const N = w * h;
  const px = (m: number) => m / gsdM;
  const sqm = gsdM * gsdM;

  // What each pixel could be. "Lit" is well clear of the photo's shadows.
  const litT = shadowT + 40;
  const kind = new Uint8Array(N);
  const built = new Uint8Array(N);
  let anyBuilt = false;
  for (let i = 0; i < N; i++) {
    const c = labels[i];
    if (c === CLS.BUILDING) {
      built[i] = 1;
      anyBuilt = true;
      continue;
    }
    if (c === CLS.WATER) continue;
    // Under a crown the ground is not seen.
    if (chm && chm[i] >= 2.5 && c === CLS.TREE) continue;
    const r = rgb[i * 3];
    const g = rgb[i * 3 + 1];
    const b = rgb[i * 3 + 2];
    const br = (r + g + b) / 3;
    const ndvi = (nir[i] - r) / (nir[i] + r + 1e-6);
    const hi = Math.max(r, g, b);
    const chroma = (hi - Math.min(r, g, b)) / Math.max(1, hi);
    const cool = chroma < 0.14 || b >= r - 4;
    if (br < litT && (cool || br < shadowT + 6)) {
      // In shade. Not green even there: it may be paving — where it lies inside the paving's own shape (SHADE), and,
      // when it is grey or blue with no green left in it at all, as part of a driveway's shape (DIM).
      if (ndvi < vegT) kind[i] = br >= shadowT + 6 && ndvi < vegT - 0.05 ? KIND.DIM : KIND.SHADE;
      continue;
    }
    if (ndvi > vegT) continue;
    // Grey or cool, and lit: paving. Never soil, never dry grass.
    if (cool) kind[i] = chroma < 0.2 || b >= r + 6 ? KIND.SURE : KIND.NONE;
    // Warm and bright: cream concrete, aggregate, gravel — or dry grass. Told by its shape, below.
    else if (br >= 128 && chroma < 0.45) kind[i] = KIND.PALE;
    // Warm and dark is earth: mulch, bark, soil. A bed.
  }

  // Shade that lies inside the paving's own shape: the gaps between lit paving — and between lit paving and a wall —
  // closed over, three metres at most; then each closed piece kept only when the paving, not the lawn, is what it
  // mostly borders.
  const lit = new Uint8Array(N);
  for (let i = 0; i < N; i++) lit[i] = kind[i] === KIND.SURE || kind[i] === KIND.PALE ? 1 : 0;
  const solid = new Uint8Array(N);
  for (let i = 0; i < N; i++) solid[i] = lit[i] || built[i] ? 1 : 0;
  const R_CLOSE = px(3);
  const closed = shrink(grow(solid, w, h, R_CLOSE), w, h, R_CLOSE - 0.5);
  const shade = new Uint8Array(N);
  for (let i = 0; i < N; i++) shade[i] = closed[i] && (kind[i] === KIND.SHADE || kind[i] === KIND.DIM) ? 1 : 0;
  // P: the paving seen. Pd: with the dim ground that may be paving in open shade — the street's shaded half, a drive
  // under a house's shadow — which counts only as part of a driveway's own shape.
  const P = new Uint8Array(lit);
  for (const p of pieces(shade, w, h)) {
    let toLit = 0;
    let open = 0;
    let all = 0;
    for (const i of p.px) {
      const x = i % w;
      const y = (i - x) / w;
      for (const [xx, yy] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const k = yy * w + xx;
        if (shade[k]) continue;
        all++;
        if (built[k]) continue;
        open++;
        if (lit[k]) toLit++;
      }
    }
    // Lit paving along a quarter of its whole edge and more (the shade between two houses has a wall on both sides
    // and paving at one end at most), and along most of the edge that is not a wall.
    if (open && toLit / open >= 0.45 && toLit / all >= 0.25) for (const i of p.px) P[i] = 1;
  }
  const Pd = new Uint8Array(P);
  for (let i = 0; i < N; i++) if (kind[i] === KIND.DIM) Pd[i] = 1;

  // The street: the big paved ground outside the lot line (a neighbour's drive runs into it and is part of it) — some
  // of it lit paving for sure, so a patch of shade outside the line is never taken for a street.
  const road = new Uint8Array(N);
  if (parcel) {
    const outside = new Uint8Array(N);
    for (let i = 0; i < N; i++) outside[i] = Pd[i] && !lot[i] ? 1 : 0;
    for (const p of pieces(outside, w, h)) {
      let border = false;
      let sure = 0;
      for (const i of p.px) {
        if (kind[i] === KIND.SURE) sure++;
        const x = i % w;
        const y = (i - x) / w;
        if (!x || !y || x === w - 1 || y === h - 1) border = true;
      }
      const a = p.px.length * sqm;
      if (sure * sqm >= 20 && (a >= 90 || (border && a >= 30))) for (const i of p.px) road[i] = 1;
    }
    // A lot line down the middle of the road: the paved strip just inside the line that the street runs into, when it
    // is more than a driveway's own apron (45 m²), is the road. Three and a half metres deep, once: half a country
    // road is about that, and what is left of a wider one is a sliver the driveway's own width test drops — while a
    // paved court the width of the lot behind an alley loses its first strip only, not the whole of it.
    const STRIP = px(3.5);
    for (let pass = 0; pass < 1; pass++) {
      const off = new Uint8Array(N);
      for (let i = 0; i < N; i++) off[i] = !lot[i] || road[i] ? 1 : 0;
      const dEdge = distanceTo(off, w, h);
      const dRoad0 = distanceTo(road, w, h);
      const strip = new Uint8Array(N);
      for (let i = 0; i < N; i++) strip[i] = Pd[i] && lot[i] && !road[i] && dEdge[i] <= STRIP ? 1 : 0;
      let grew = false;
      for (const p of pieces(strip, w, h)) {
        if (p.px.length * sqm < 45) continue;
        if (!p.px.some((i) => dRoad0[i] <= 1.5)) continue;
        for (const i of p.px) road[i] = 1;
        grew = true;
      }
      if (!grew) break;
    }
  }

  const out = new Uint8Array(N);
  const dRoad = parcel ? distanceTo(road, w, h) : null;
  const dBuilt = anyBuilt ? distanceTo(built, w, h) : null;
  /** A piece's facts; `depth` is how deep each pixel lies inside the mask the piece was cut from. */
  const facts = (p: Piece, depth: Float32Array) => {
    let sure = 0;
    let pale = 0;
    let dim = 0;
    let toRoad = Infinity;
    let toBuilt = Infinity;
    let half = 0;
    for (const i of p.px) {
      if (kind[i] === KIND.SURE) sure++;
      else if (kind[i] === KIND.PALE) pale++;
      else if (!P[i]) dim++;
      if (dRoad && dRoad[i] < toRoad) toRoad = dRoad[i];
      if (dBuilt && dBuilt[i] < toBuilt) toBuilt = dBuilt[i];
      if (depth[i] > half) half = depth[i];
    }
    return { n: p.px.length, a: p.px.length * sqm, sure, pale, dim, toRoad, toBuilt, half };
  };
  const depthOf = (m: Uint8Array) => {
    const off = new Uint8Array(N);
    for (let i = 0; i < N; i++) off[i] = m[i] ? 0 : 1;
    return distanceTo(off, w, h);
  };

  // THE DRIVEWAY: the lot's paving a car's width across (paths and slivers opened away) that reaches the street and
  // comes up to a building.
  if (dRoad) {
    const own = new Uint8Array(N);
    for (let i = 0; i < N; i++) own[i] = Pd[i] && lot[i] && !road[i] ? 1 : 0;
    const R_OPEN = Math.max(1.2, px(0.9));
    const wide = new Uint8Array(N);
    const core = shrink(own, w, h, R_OPEN);
    const back = grow(core, w, h, R_OPEN + 0.5);
    for (let i = 0; i < N; i++) wide[i] = own[i] && back[i] ? 1 : 0;
    const depth = depthOf(own);
    for (const p of pieces(wide, w, h)) {
      const f = facts(p, depth);
      if (f.a < 9) continue;
      // Reaches the street (or all but: a planting strip, an apron under a street tree) and comes up to a building.
      const nearBuilt = f.toBuilt <= px(4.5);
      const reaches = f.toRoad <= px(1.2) || (f.toRoad <= px(4.5) && nearBuilt);
      if (!reaches || !(nearBuilt || f.a >= 25)) continue;
      // Pale ground wider than any driveway (a three-car drive is nine metres) is a dry lawn or a bare field.
      if (f.pale > f.sure && f.half > px(5)) continue;
      // Mostly dim: a drive wholly in shade is taken only when it is plainly one — on the street, up to the building,
      // no wider than a three-car drive.
      if (f.dim > f.n * 0.6 && !(f.toRoad <= px(1.2) && nearBuilt && f.half <= px(5))) continue;
      for (const i of p.px) out[i] = PAVED.DRIVE;
    }
  }
  // THE REST of the lot's paving, from what was SEEN (no dim ground): sure paving of a fair size; pale ground only
  // where it touches the drive or the house (a patio, the walk to the door) and is no wider than one.
  {
    const drive = new Uint8Array(N);
    let any = false;
    for (let i = 0; i < N; i++)
      if (out[i] === PAVED.DRIVE) {
        drive[i] = 1;
        any = true;
      }
    const dDrive = any ? distanceTo(drive, w, h) : null;
    const rest = new Uint8Array(N);
    for (let i = 0; i < N; i++) rest[i] = P[i] && lot[i] && !road[i] && !drive[i] ? 1 : 0;
    // A thin strip that hugs a wall is the roof's own edge showing past the building's outline (the outline is drawn
    // from another flight and is seldom the roof's exact shape), not paving: strips under about 2.4 m across, most of
    // them within 2.5 m of a building, are left out. A walk across the lawn is thin too, but stands clear of the wall.
    if (dBuilt) {
      const R_THIN = Math.max(1.2, px(1.2));
      const wideRest = grow(shrink(rest, w, h, R_THIN), w, h, R_THIN + 0.5);
      const thin = new Uint8Array(N);
      for (let i = 0; i < N; i++) thin[i] = rest[i] && !wideRest[i] ? 1 : 0;
      for (const p of pieces(thin, w, h)) {
        let hug = 0;
        for (const i of p.px) if (dBuilt[i] <= px(2.5)) hug++;
        if (hug >= p.px.length * 0.6) for (const i of p.px) rest[i] = 0;
      }
    }
    const depth = depthOf(rest);
    for (const p of pieces(rest, w, h)) {
      const f = facts(p, depth);
      if (f.a < 4 || f.half < 1.2) continue;
      if (f.pale > f.sure) {
        let toDrive = Infinity;
        if (dDrive) for (const i of p.px) if (dDrive[i] < toDrive) toDrive = dDrive[i];
        if (!(toDrive <= 1.5 || f.toBuilt <= px(1.5)) || f.half > px(5)) continue;
      } else if (!f.sure) continue;
      for (const i of p.px) out[i] = PAVED.OTHER;
    }
  }
  // A parked car, a planter: holes under 20 m² in the drive are the drive.
  for (const v of [PAVED.DRIVE, PAVED.OTHER] as const) {
    const m = new Uint8Array(N);
    let any = false;
    for (let i = 0; i < N; i++)
      if (out[i] === v) {
        m[i] = 1;
        any = true;
      }
    if (!any) continue;
    fillHoles(m, w, h, Math.ceil((v === PAVED.DRIVE ? 20 : 6) / sqm));
    for (let i = 0; i < N; i++) if (m[i] && !out[i] && lot[i] && !built[i]) out[i] = v;
  }
  return out;
}
