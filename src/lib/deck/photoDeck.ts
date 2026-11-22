// AI PHOTO TO DECK · THE READING MADE INTO A DECK (2026-11-20) — pure.
//
// Owner: "The conversion pipeline should be: Uploaded Photo → AI Visual Analysis → Structured Deck Configuration →
// Validation → Existing Deck Studio 3D Engine … use the existing supported geometry and component types … if the
// photograph contains features that Deck Studio does not support, recreate the closest supported configuration and
// clearly identify any differences."
//
// This is the step between the model's reading (./photoDeckRead) and the studio: the reading, and the three sizes the
// contractor confirmed, become a PATCH over their own design — the door a sample deck goes through (./samples): the
// job's address, site, house, lumber, footings and prices stay as they were set; the photo brings the outline, the
// height, the boards, the railing, the stairs, the levels, the roof and what is built in. The patch is laid with
// applyDeckPatch, so every number ends inside the studio's own rails and every combination the studio does not build
// is dropped by the same rules a hand-made deck is held to (normalizeDeckDesign). What the studio then did NOT build as
// the photo shows it is said, line by line (`differs`), from comparing what was asked with what stands.
//
// Three things it never does: it takes no size from the model that the contractor has not confirmed; it sizes no
// joist, beam, post or footing (the frame is left on "auto" — the code tables size it, and the checks still judge it);
// and it counts no material (the takeoff counts the built deck). The picture decides how the deck LOOKS, the engine
// what it is made of.

import { applyDeckPatch, deckChecks, type DeckPatch } from "./checks";
import { buildStructure } from "./structure";
import { deckingProduct, railColors, treatedDecking, type DeckingFamily, type RailTypeId } from "./catalog";
import { deckingColors } from "./deckingColors";
import { BUILT_IN_LIMITS, STAIR_LANDING_IN, defaultBuiltIn, type BuiltIn, type BuiltInKind } from "./builtins";
import { DECK_LIMITS, LOWER_LIMITS, ROOF_LIMITS, STAIR_LIMITS, defaultLowerLevel, defaultRailDesign, defaultSpa, defaultStair, type DeckDesign, type DeckShape, type LowerLevel, type RailDesign, type RailInfill, type StairDesign, type StairSide, type Structure } from "./design";
import { KINDS_FOR, switchStructure } from "./edit";
import { houseForShape } from "./house";
import { outlineParts, outlineWords } from "./photoDeckOutline";
import { PD_LIMITS, type DeckFromPhoto, type PdSection, type PdSizeFrom, type PhotoDeckNotes, type PhotoDeckRead, type PhotoDeckSizes } from "./photoDeckRead";

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const half = (v: number) => Math.round(v * 2) / 2;
const feet = (ft: number) => (Number.isInteger(ft) ? `${ft} ft` : `${Math.floor(ft)} ft ${Math.round((ft - Math.floor(ft)) * 12)} in.`);
const inches = (n: number) => (n >= 24 ? `${n} in. (${feet(Math.round((n / 12) * 12) / 12)})` : `${n} in.`);

/* ------------------------------------------------------------------ */
/*  A diagonal read as a section of its own                            */
/* ------------------------------------------------------------------ */

/** The words a reading uses for an angled edge. */
const ANGLE_WORDS = /\bangl|diagonal|\b45\b|chamfer|slant|canted|bevel/i;

/**
 * A 45° JOG READ AS A NOTCH (2026-11-21 — owner, of a photo whose front angled back from a deep part to a shallower one
 * before the stairs: "didn't recognize the jog from the picture, that it's not 90 degrees"). The model said "angled
 * jogs" in words, then described the front as three square sections: deep, a narrow shallow one, less deep — and the
 * studio built a notch with rails round it. A diagonal between two depths is the deeper part's corner cut at an angle.
 *
 * When the reading cuts no corner but its own words speak of an angle, a narrow section (a quarter of the width at
 * most) beside a deeper one, as wide as the drop between their depths (a 45° line — within half its width, or 18 in.),
 * is that diagonal: it is given to the deeper neighbour, whose corner on that side is cut; the section past it, when
 * within 18 in. of the diagonal's end, starts at that depth (no step of a few inches). Back come the sections and what
 * to say, or the reading's own sections untouched.
 */
export function angledJogs(read: Pick<PhotoDeckRead, "shape" | "summary" | "notable" | "seen">, widthFt: number, depthFt: number): { sections: PdSection[]; merged: string | null } {
  const secs = read.shape.sections;
  const said = [read.shape.other, read.summary, ...read.notable, ...read.seen].some((t) => ANGLE_WORDS.test(t ?? ""));
  if (secs.length < 3 || !said || secs.some((q) => q.clipLeft || q.clipRight)) return { sections: secs, merged: null };
  const deepest = Math.max(...secs.map((q) => q.depthShare));
  const ft = (q: PdSection) => (depthFt * q.depthShare) / deepest;
  let best: { i: number; into: number; miss: number } | null = null;
  secs.forEach((q, i) => {
    const wide = (q.to - q.from) * widthFt;
    if (q.to - q.from > 0.25) return;
    for (const j of [i - 1, i + 1]) {
      const n = secs[j];
      if (!n || ft(n) < ft(q) + 0.75) continue;
      const miss = Math.abs(wide - (ft(n) - ft(q)));
      if (miss <= Math.max(1.5, wide / 2) && (!best || miss < best.miss)) best = { i, into: j, miss };
    }
  });
  if (!best) return { sections: secs, merged: null };
  const { i, into } = best as { i: number; into: number; miss: number };
  const q = secs[i];
  const toRight = into < i;
  const out = secs.map((s) => ({ ...s }));
  // the deeper part runs on over the diagonal, its corner cut on that side
  if (toRight) Object.assign(out[into], { to: q.to, clipRight: true });
  else Object.assign(out[into], { from: q.from, clipLeft: true });
  // the part past the diagonal starts at the diagonal's end, when it stands within 18 in. of it
  const past = out[toRight ? i + 1 : i - 1];
  if (past && Math.abs(ft(past) - ft(q)) <= 1.5) past.depthShare = q.depthShare;
  out.splice(i, 1);
  const drop = Math.round((ft(secs[into]) - ft(q)) * 2) / 2;
  return { sections: out, merged: `The angled jog in the photo (${drop} ft back, at 45°) is drawn as the ${toRight ? "deeper part's right" : "deeper part's left"} corner cut at an angle — the photo's reading had it as a narrow part of its own. Set it in the Size step (Any shape) if it is not right.` };
}

/* ------------------------------------------------------------------ */
/*  The sizes to confirm                                               */
/* ------------------------------------------------------------------ */

/** One size as the size step offers it: the number to start from (null = the box is empty), where it came from, and what to say beside it. */
export interface SizeOffer {
  value: number | null;
  from: PdSizeFrom | null;
  words: string;
}

/** How high each class of deck usually stands, inches — only a starting number, always said as an estimate. */
const CLASS_HEIGHT_IN: Record<PhotoDeckRead["size"]["heightClass"], number | null> = { ground: 8, low: 18, mid: 36, high: 84, "second-storey": 108, unknown: null };
const CLASS_WORDS: Record<PhotoDeckRead["size"]["heightClass"], string> = { ground: "at the ground", low: "low", mid: "about waist high", high: "high", "second-storey": "a full floor up", unknown: "" };

/**
 * THE THREE SIZES AS THE SIZE STEP OFFERS THEM. A size the note said is taken as said; one the model judged against
 * something in the picture is offered as an ESTIMATE and named so; one side known and the picture's proportions give
 * the other, also as an estimate. Nothing to go by: the box is empty and the contractor types it — no number is made
 * up to fill it.
 */
export function photoDeckSizeOffers(read: PhotoDeckRead): { width: SizeOffer; depth: SizeOffer; height: SizeOffer } {
  const sz = read.size;
  const ratio = read.shape.widthToDepth;
  const basis = sz.basis ? ` (${sz.basis.replace(/\.$/, "").replace(/^./, (c) => c.toLowerCase())})` : "";
  const pick = (stated: number, est: number, other: { stated: number; est: number }, fromRatio: (o: number) => number, lim: { min: number; max: number }): SizeOffer => {
    if (stated > 0) return { value: stated, from: "note", words: "From your note." };
    if (est > 0) return { value: est, from: "estimate", words: `Estimate from the photo${basis}. Measure it.` };
    const o = other.stated || other.est;
    if (o > 0 && ratio > 0) return { value: Math.round(clamp(fromRatio(o), lim.min, lim.max)), from: "estimate", words: "Estimate from the photo's proportions. Measure it." };
    return { value: null, from: null, words: "The photo can't tell this. Type it." };
  };
  const width = pick(sz.statedWidthFt, sz.estWidthFt, { stated: sz.statedDepthFt, est: sz.estDepthFt }, (d) => d * ratio, PD_LIMITS.widthFt);
  const depth = pick(sz.statedDepthFt, sz.estDepthFt, { stated: sz.statedWidthFt, est: sz.estWidthFt }, (w) => w / ratio, PD_LIMITS.depthFt);
  const classIn = CLASS_HEIGHT_IN[sz.heightClass];
  const height: SizeOffer =
    sz.statedHeightIn > 0
      ? { value: sz.statedHeightIn, from: "note", words: "From your note." }
      : sz.estHeightIn > 0
        ? { value: sz.estHeightIn, from: "estimate", words: `Estimate from the photo${basis}. Measure it.` }
        : classIn
          ? { value: classIn, from: "estimate", words: `Estimate — the deck in the photo looks ${CLASS_WORDS[sz.heightClass]}. Measure it.` }
          : { value: null, from: null, words: "The photo can't tell this. Type it." };
  return { width, depth, height };
}

/** The sizes typed in the size step, checked: each inside the studio's limits, or the words for the box that is not. */
export function checkPhotoDeckSizes(raw: { widthFt: number | null; depthFt: number | null; heightIn: number | null }): { ok: true; widthFt: number; depthFt: number; heightIn: number } | { ok: false; field: "width" | "depth" | "height"; error: string } {
  const bad = (v: number | null, lim: { min: number; max: number }) => v === null || !Number.isFinite(v) || v < lim.min || v > lim.max;
  if (bad(raw.widthFt, DECK_LIMITS.widthFt)) return { ok: false, field: "width", error: `Type the deck's width along the house: ${DECK_LIMITS.widthFt.min} to ${DECK_LIMITS.widthFt.max} ft.` };
  if (bad(raw.depthFt, DECK_LIMITS.depthFt)) return { ok: false, field: "depth", error: `Type the deck's depth out from the house: ${DECK_LIMITS.depthFt.min} to ${DECK_LIMITS.depthFt.max} ft.` };
  if (bad(raw.heightIn, DECK_LIMITS.heightIn)) return { ok: false, field: "height", error: `Type how high the deck stands above the ground: ${DECK_LIMITS.heightIn.min} to ${DECK_LIMITS.heightIn.max} in.` };
  return { ok: true, widthFt: raw.widthFt as number, depthFt: raw.depthFt as number, heightIn: raw.heightIn as number };
}

/* ------------------------------------------------------------------ */
/*  Colours                                                            */
/* ------------------------------------------------------------------ */

const rgb = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
/** How far apart two colours look (0–~765): the "redmean" weighting, close enough to the eye for picking a stock colour. */
export function colourGap(a: string, b: string): number {
  const [r1, g1, b1] = rgb(a);
  const [r2, g2, b2] = rgb(b);
  const rm = (r1 + r2) / 2;
  const dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
  return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db);
}
/** The stock colour nearest a colour seen in a photo. */
export function nearestColour<T extends { hex: string }>(list: readonly T[], hex: string): T | null {
  let best: T | null = null;
  let gap = Infinity;
  for (const c of list) {
    const g = colourGap(c.hex, hex);
    if (g < gap) { gap = g; best = c; }
  }
  return best;
}
/** A wood board's own tone and the photo's are "the same wood" inside this gap; past it the photo shows a stain or
 *  weathering — drawn in the photo's own tone (2026-11-21: a cedar-brown stain came back the treated board's green). */
const SAME_TONE = 30;

/* ------------------------------------------------------------------ */
/*  The reading → the patch                                            */
/* ------------------------------------------------------------------ */

type BoardClass = "wood" | "hardwood" | "composite" | "pvc";
const CLASS_OF: Record<DeckingFamily, BoardClass | null> = { treated: "wood", softwood: "wood", modified: "wood", hardwood: "hardwood", composite: "composite", mineral: "composite", pvc: "pvc", aluminum: null };
const BOARD_WORDS: Record<BoardClass, string> = { wood: "wood", hardwood: "hardwood", composite: "composite", pvc: "PVC" };

const INFILL_OF: Record<PhotoDeckRead["railing"]["infill"], RailInfill | null> = { balusters: "balusters", cable: "cable", glass: "glass", horizontal: "horizontal", panel: "panel", mesh: "mesh", unknown: null };
const RAIL_WORDS: Record<RailTypeId, string> = { none: "no railing", treated: "a treated-wood railing", cedar: "a cedar railing", composite: "a composite railing", vinyl: "a vinyl railing", aluminum: "an aluminum railing", cable: "a cable railing", glass: "a glass railing", custom: "a custom railing" };
const BUILT_KIND: Record<PhotoDeckRead["features"][number]["kind"], BuiltInKind | "spa" | null> = { bench: "bench", "bench-back": "bench-back", planter: "planter", "privacy-screen": "screen", kitchen: "kitchen", fire: "fire", "hot-tub": "spa", other: null };
const STAIR_WORDS: Record<StairSide, string> = { front: "the front", left: "the left side", right: "the right side" };

export interface PhotoDeckBuild {
  design: DeckDesign;
  notes: PhotoDeckNotes;
}

export interface PhotoDeckOptions {
  /** The studio's settle (lib/deck/settle): the frame sized to the tables. Left out, the frame stays on "auto" unsized. */
  settle?: (next: DeckDesign) => DeckDesign;
  /** The kept reference photo, the note typed with it, the model that read it, and when. */
  photo?: { url: string; w: number; h: number } | null;
  ask?: string;
  by?: string;
  at?: number;
}

/**
 * THE DECK A READING MAKES, over the contractor's own design, at the sizes they confirmed.
 * `base` is never changed; the design that comes back is whole and inside every limit, with `fromPhoto` set.
 */
export function photoDeckDesign(base: DeckDesign, read: PhotoDeckRead, sizes: PhotoDeckSizes, opts: PhotoDeckOptions = {}): PhotoDeckBuild {
  const assumed = [...read.assumed];
  const differs: string[] = [];
  const W = clamp(sizes.widthFt, DECK_LIMITS.widthFt.min, DECK_LIMITS.widthFt.max);
  const D = clamp(sizes.depthFt, DECK_LIMITS.depthFt.min, DECK_LIMITS.depthFt.max);
  const H = Math.round(clamp(sizes.heightIn, DECK_LIMITS.heightIn.min, DECK_LIMITS.heightIn.max));
  const state = base.site.state;

  // WHAT IS BUILT: a bare deck, or the roof the photo shows over it — always standing on a deck.
  const roofKind = read.roof.kind;
  const structure: Structure = roofKind === "pergola" ? "pergola" : roofKind === "gazebo" ? "gazebo" : roofKind === "shed" || roofKind === "gable" || roofKind === "hip" ? "covered-deck" : "deck";
  let d = switchStructure(base, structure);
  if (structure === "covered-deck" && KINDS_FOR["covered-deck"].includes(roofKind as "shed")) d = applyDeckPatch(d, { roof: { kind: roofKind as "shed" | "gable" | "hip" } });
  // OVER PART OF THE DECK (2026-11-21 — the owner's first real try: a pergola over the dining end of a long deck came
  // back over all of it): the studio's own rectangle of roof, its size and its place along the deck — on its own posts.
  const rf = read.roof;
  const partRoof = structure !== "deck" && structure !== "gazebo" && (rf.to - rf.from < 0.9 || rf.depthShare < 0.9);
  const roofPlan = partRoof
    ? {
        shape: "rect" as const,
        widthFt: clamp(half((rf.to - rf.from) * W), ROOF_LIMITS.planFt.min, Math.min(ROOF_LIMITS.planFt.max, W)),
        depthFt: clamp(half(rf.depthShare * D), ROOF_LIMITS.planFt.min, Math.min(ROOF_LIMITS.planFt.max, D)),
        offsetFt: half(((rf.from + rf.to) / 2 - 0.5) * W),
      }
    : null;
  if (roofPlan) assumed.push(`The ${structure === "pergola" ? "pergola" : "roof"} stands over the part of the deck the photo shows it over — ${feet(roofPlan.widthFt)} × ${feet(roofPlan.depthFt)} on its own posts; its height and pitch are the studio's usual. Set them in the Roof step.`);
  else if (structure !== "deck") assumed.push("The roof is drawn over the whole deck, at the studio's usual size and pitch — set it in the Roof step.");
  if (roofKind === "other") differs.push(`The cover over the deck${read.roof.other ? ` (${read.roof.other})` : ""} was not copied — add a roof in the Roof step.`);
  if (read.subject.kind === "patio") differs.push("The photo shows a patio of stone or concrete, not boards: it is built as a deck of the same outline.");

  // THE OUTLINE.
  let shape: DeckShape = { kind: "rect", widthFt: W, depthFt: D };
  if (read.shape.kind === "l-shape" && read.shape.notchCorner !== "none") {
    const nw = half(W * clamp(read.shape.notchWidthShare || 0.4, 0.2, 0.7));
    const nd = half(D * clamp(read.shape.notchDepthShare || 0.4, 0.2, 0.7));
    shape = { kind: "L", widthFt: W, depthFt: D, notch: { corner: read.shape.notchCorner, widthFt: nw, depthFt: nd } };
    if (!read.shape.notchWidthShare || !read.shape.notchDepthShare) assumed.push("The size of the L's cut-out corner could not be judged — it is drawn at two fifths of each side. Set it in the Size step.");
  } else if (read.shape.kind === "clipped-corners") {
    shape = { kind: "rect", widthFt: W, depthFt: D, front: { kind: "clipped", bulgeFt: 2, clipFt: clamp(half(Math.min(W, D) * 0.2), DECK_LIMITS.clipFt.min, DECK_LIMITS.clipFt.max) } };
  } else if (read.shape.kind === "curved-front") {
    shape = { kind: "rect", widthFt: W, depthFt: D, front: { kind: "curve", bulgeFt: clamp(half(W * 0.12), DECK_LIMITS.bulgeFt.min, DECK_LIMITS.bulgeFt.max), clipFt: 2 } };
  }
  // THE FRONT IN SECTIONS (2026-11-21): a part that stands out farther than another, a single corner cut at an angle —
  // the studio's deck in parts ("Any shape"), each part as deep as the photo shows it, its corners cut where they are.
  // (A diagonal the model read as a narrow section of its own is made the corner cut it is: angledJogs.)
  // THE OUTLINE TRACED FROM ABOVE (2026-11-22; lib/deck/photoDeckOutline) comes first: every edge, every 45° cut and
  // square step, by geometry — the sections are the fallback when the trace does not read. (Not for a bowed front, which
  // the trace's straight edges cannot say, nor for an L notched at the back, which is the house stepping in.)
  const traceable = read.shape.kind !== "curved-front" && !(read.shape.kind === "l-shape" && read.shape.notchCorner.startsWith("back"));
  const traced = traceable ? outlineParts(read.shape.outline, W, D) : null;
  const useTrace = !!traced && (traced.parts.length >= 2 || traced.parts.some((q) => q.clipLeftFt || q.clipRightFt));
  const jogs = angledJogs(read, W, D);
  if (jogs.merged && !useTrace) assumed.push(jogs.merged);
  const secs = jogs.sections;
  const inParts = !useTrace && shape.kind !== "L" && (secs.length >= 2 || secs.some((q) => q.clipLeft || q.clipRight));
  if (useTrace && traced) {
    shape = { kind: "wall", widthFt: W, depthFt: D, back: [{ x0Ft: 0, x1Ft: W, yFt: 0 }], front: traced.parts };
    assumed.push(outlineWords(traced));
    differs.push(...traced.differs);
  } else if (traced?.differs.length) differs.push(...traced.differs);
  if (inParts) {
    const deepest = Math.max(...secs.map((q) => q.depthShare));
    shape = {
      kind: "wall",
      widthFt: W,
      depthFt: D,
      back: [{ x0Ft: 0, x1Ft: W, yFt: 0 }],
      front: secs.map((q, i) => {
        const x0 = i === 0 ? 0 : half(q.from * W);
        const x1 = i === secs.length - 1 ? W : half(q.to * W);
        const y = Math.max(DECK_LIMITS.legFt.min, half((D * q.depthShare) / deepest));
        // A corner cut at the deck's own end: about a third of the part; one toward a shallower neighbour runs back to
        // that neighbour's front (a 45° jog from one depth to the other — 2026-11-21).
        const yOf = (n: PdSection | undefined) => (n ? Math.max(DECK_LIMITS.legFt.min, half((D * n.depthShare) / deepest)) : null);
        const own = clamp(half(Math.min(x1 - x0, y) * 0.3), 1, 4);
        const toward = (n: PdSection | undefined) => {
          const ny = yOf(n);
          return ny !== null && ny < y - 0.5 ? clamp(y - ny, 1, x1 - x0) : own;
        };
        return { x0Ft: x0, x1Ft: x1, yFt: y, ...(q.clipLeft ? { clipLeftFt: toward(secs[i - 1]) } : {}), ...(q.clipRight ? { clipRightFt: toward(secs[i + 1]) } : {}) };
      }),
    };
    assumed.push(`The front is drawn in ${secs.length === 1 ? "one part" : `${secs.length} parts`} as the photo shows it — each part's width and depth are judged from the photo. Set them in the Size step (Any shape).`);
  } else if (read.shape.kind === "other" && !useTrace) {
    differs.push(`The deck's outline in the photo${read.shape.other ? ` (${read.shape.other})` : ""} is not one the studio draws by itself: it is built as the ${feet(W)} × ${feet(D)} rectangle it fits in. Reshape it part by part in the Size step.`);
  }
  /** The part of the front a place along it is on: its ends, ft. */
  const partAt = (t: number): [number, number] => {
    const q = shape.kind === "wall" && shape.front ? shape.front.find((p) => t * W >= p.x0Ft - 1e-6 && t * W <= p.x1Ft + 1e-6) : null;
    return q ? [q.x0Ft, q.x1Ft] : [0, W];
  };

  // HOW IT MEETS THE HOUSE.
  const placement = read.placement === "freestanding" ? "detached" : "attached";
  if (read.placement === "unknown") assumed.push("No house wall shows in the photo — the deck is drawn on the house. Change it in the House step.");

  // THE BOARDS: the photo's kind of board in the line the contractor already uses when it is that kind, else the
  // studio's plain board of that kind; the colour the nearest the line is sold in, or — a wood, a generic board — the
  // photo's own tone under its own name.
  const baseBoard = deckingProduct(base.decking.product);
  const want = read.decking.material === "unknown" ? null : read.decking.material;
  const product = !want || CLASS_OF[baseBoard.family] === want ? baseBoard.id : want === "wood" ? treatedDecking(state) : want === "hardwood" ? "ipe-54" : want === "composite" ? "composite-better" : "pvc";
  const board = deckingProduct(product);
  const stock = deckingColors(product);
  let color = "";
  let ownColor: DeckDesign["decking"]["ownColor"] = null;
  let borderColor = "";
  if (read.decking.hex) {
    const near = nearestColour(stock, read.decking.hex);
    if (near) {
      color = near.id;
      assumed.push(`Boards: ${board.label} in ${near.name} — the nearest to the photo in that line. Pick the real line and colour in Materials.`);
    } else if (CLASS_OF[board.family] !== "wood" || colourGap(board.color, read.decking.hex) > SAME_TONE) {
      ownColor = { name: read.decking.colorName ? read.decking.colorName.replace(/^./, (c) => c.toUpperCase()) : "Colour from the photo", hex: read.decking.hex };
      assumed.push(`Board colour "${ownColor.name}" is matched by eye to the photo, on ${board.label}. Pick the real line and colour in Materials before you order.`);
    }
    if (read.decking.border > 0 && read.decking.borderHex && stock.length) {
      const nb = nearestColour(stock, read.decking.borderHex);
      if (nb && nb.id !== color) borderColor = nb.id;
    }
  }
  if (!want) assumed.push(`What the boards are made of could not be told — drawn in ${board.label}, the board this design already had.`);
  else if (product !== baseBoard.id) assumed.push(`The photo shows ${BOARD_WORDS[want]} boards — drawn in ${board.label}. Pick your own line in Materials.`);
  const pattern = read.decking.direction === "diagonal" ? "diagonal" : read.decking.direction === "herringbone" ? "herringbone" : "straight";
  if (read.decking.direction === "out-from-house") differs.push("The boards in the photo run out from the house; the studio lays them along the house, square to the joists.");

  // THE RAILING.
  const rail: RailDesign = { ...defaultRailDesign(), heightIn: base.rail.heightIn, postSpacingFt: base.rail.postSpacingFt };
  const r = read.railing;
  if (r.present === "yes") {
    const kit = (CLASS_OF[board.family] ?? "wood") === "wood" || CLASS_OF[board.family] === "hardwood" ? "treated" : "composite";
    const type: RailTypeId = r.system === "wood" ? "treated" : r.system !== "unknown" ? r.system : r.infill === "cable" ? "cable" : r.infill === "glass" ? "glass" : kit;
    rail.type = type;
    if (r.system === "unknown") assumed.push(`What the railing is made of could not be told — drawn as ${RAIL_WORDS[type]}. Pick it in the Railing step.`);
    const infill = INFILL_OF[r.infill];
    // (A system's own infill is "auto": a cable rail's cables, a glass rail's glass, pickets on the rest.)
    rail.infill = !infill || (type === "cable" && infill === "cable") || (type === "glass" && infill === "glass") || (type !== "cable" && type !== "glass" && infill === "balusters") ? "auto" : infill;
    const colours = railColors(type);
    if (r.hex && colours.length) rail.color = nearestColour(colours, r.hex)?.id ?? "";
    if (r.balusters === "round") rail.baluster = "round";
    if (type === "treated") rail.cap = r.certainty === "assumed" ? rail.cap : r.drinkCap;
    else rail.drink = r.drinkCap;
    if (r.lights) rail.lighting = "post-caps";
  }

  // A LOWER LEVEL: the studio builds two levels — one in front of the main deck, or a deck under it (a double deck).
  let lower: LowerLevel = { ...defaultLowerLevel(), on: false };
  const lv = read.levels;
  if (lv.lower === "under") {
    if (H - LOWER_LIMITS.heightIn.min >= LOWER_LIMITS.storeyIn) lower = { ...defaultLowerLevel(), on: true, place: "under", heightIn: Math.min(18, H - LOWER_LIMITS.storeyIn) };
    else differs.push(`The photo shows a deck under a deck (two floors). At ${inches(H)} high there is no room to stand under it: the lower deck was left out — raise the deck to 9 ft or more and turn on the double deck in the Size step.`);
  } else if (lv.lower === "side") {
    // (The studio builds a lower level in front of a deck or under it — never beside it: one level, the outline as seen.)
    differs.push(`The photo shows part of the deck${lv.stepsDown ? ` about ${lv.stepsDown} step${lv.stepsDown === 1 ? "" : "s"}` : ""} lower, beside the rest; the studio builds a lower level only in front of a deck or under it, so the whole deck is drawn at one height.`);
  } else if (lv.lower === "front") {
    const dropIn = clamp((lv.stepsDown || 2) * 7.5, LOWER_LIMITS.dropIn.min, Math.max(LOWER_LIMITS.dropIn.min, Math.min(LOWER_LIMITS.dropIn.max, H - 4)));
    lower = {
      ...defaultLowerLevel(),
      on: true,
      place: "front",
      widthFt: half(clamp(W * clamp(lv.widthShare || 0.6, 0.25, 1), LOWER_LIMITS.widthFt.min, LOWER_LIMITS.widthFt.max)),
      depthFt: half(clamp(D * clamp(lv.depthShare || 0.6, 0.3, 1.5), LOWER_LIMITS.depthFt.min, LOWER_LIMITS.depthFt.max)),
      dropIn,
      align: lv.align,
    };
    if (!lv.widthShare || !lv.depthShare || !lv.stepsDown) assumed.push("The lower level's size and its drop could not be judged in full — set them in the Size step.");
  }
  if (lv.count > 2) differs.push(`The photo shows ${lv.count} levels; the studio builds two — the main deck and one lower level.`);

  // THE STAIRS: each flight on the edge it leaves from, where it stands along it; a turn becomes a landing half-way down.
  const lowerHeightIn = lower.on ? (lower.place === "under" ? lower.heightIn : H - lower.dropIn) : 0;
  const stairs: StairDesign[] = [];
  let curved = false, back = false, wrapped = false, boxPart = 0;
  for (const s of read.stairs.slice(0, STAIR_LIMITS.count)) {
    const level: "upper" | "lower" = s.from === "lower" && lower.on ? "lower" : "upper";
    if (s.side === "back") back = true;
    // (Box steps on a deck in parts keep their edge — a side's run as a flight down that side; on a plain deck they are the studio's own, round the front.)
    const side: StairSide = s.side === "back" || s.side === "unknown" || (s.shape === "wrap-around" && shape.kind !== "wall") ? "front" : s.side;
    const along = side === "front" ? (level === "lower" ? lower.widthFt : W) : level === "lower" ? lower.depthFt : D;
    const widthFt = Math.min(s.widthFt || 4, STAIR_LIMITS.widthFt.max, along);
    // (Where the studio will stand it: the whole flight on its edge — so what is kept clear of it is where it really is.)
    const st: StairDesign = { ...defaultStair(`s${stairs.length + 1}`, side, half(clamp(clamp(s.along, 0, 1) * along, widthFt / 2, Math.max(widthFt / 2, along - widthFt / 2)))), widthFt, level };
    const from = level === "lower" ? lowerHeightIn : H;
    if (s.shape === "wrap-around" && level === "upper" && shape.kind === "wall") {
      // Box steps along PART of a deck in parts: the studio's box steps run the whole front — a flight as wide as that
      // part (or that side), and where they wrap the deck's end, a second flight down that end's side.
      const front = shape.front ?? [];
      if (side === "front") {
        const [p0, p1] = partAt(clamp(s.along, 0, 1));
        st.widthFt = Math.min(STAIR_LIMITS.widthFt.max, Math.max(STAIR_LIMITS.widthFt.min, Math.floor(p1 - p0)));
        st.atFt = half((p0 + p1) / 2);
        const end: StairSide | null = p0 < 1e-6 ? "left" : p1 > W - 1e-6 ? "right" : null;
        const endLen = end === "left" ? front[0]?.yFt ?? D : front[front.length - 1]?.yFt ?? D;
        // (Only where the photo has nothing else along that side: what was seen there wins over a flight inferred.)
        if (end && !read.stairs.some((o) => o.side === end) && !read.features.some((f) => f.side === end && f.kind !== "hot-tub") && read.stairs.length + stairs.length < STAIR_LIMITS.count && endLen >= STAIR_LIMITS.widthFt.min + 2) {
          const w = Math.min(STAIR_LIMITS.widthFt.max, Math.floor(endLen - 2));
          stairs.push({ ...defaultStair(`s${stairs.length + 2}`, end, half(endLen - w / 2)), widthFt: w, level });
        }
      } else {
        st.widthFt = Math.min(STAIR_LIMITS.widthFt.max, Math.max(st.widthFt, Math.floor(along - 2)));
        st.atFt = half(clamp(st.atFt, st.widthFt / 2, along - st.widthFt / 2));
      }
      boxPart = Math.max(boxPart, st.widthFt);
    } else if (s.shape === "wrap-around" && !wrapped) {
      wrapped = true;
      st.wrap = true;
      st.wrapSides = 3;
      st.atFt = along / 2;
    } else if ((s.shape === "turn-left" || s.shape === "turn-right" || s.shape === "switchback") && from >= 2 * STAIR_LIMITS.landingApartIn + 6) {
      st.landings = [{ id: "t1", heightIn: Math.round(from / 2), turn: s.shape === "turn-left" ? "left" : s.shape === "turn-right" ? "right" : "back-right" }];
    } else if (s.shape === "curved") curved = true;
    stairs.push(st);
  }
  stairs.forEach((st, i) => (st.id = `s${i + 1}`));
  if (curved) differs.push("Curved stairs are drawn as a straight flight — the studio builds straight flights and landings.");
  if (boxPart) differs.push(`Box steps along part of the deck are drawn as a flight ${feet(boxPart)} wide on that part — the studio's box steps run the whole front.`);
  if (back) differs.push("A stair off the back of the deck is drawn on the front — move it in the Stairs step.");
  if (read.stairs.some((s) => s.side === "unknown")) assumed.push("Which edge a stair leaves from could not be told — it is drawn on the front. Move it in the Stairs step.");

  // WHAT IS BUILT IN — each along its edge, and never across the top of a stair (the code's clear landing, 36 in., is
  // kept each side of it): slid along the edge clear of it, shortened to the room there is, or left out and said.
  const builtIns: BuiltIn[] = [];
  let tub = false;
  const left: string[] = [];
  const blocked: string[] = [];
  const CLEAR_FT = STAIR_LANDING_IN / 12 + 0.25;
  const freeRuns = (side: "front" | "left" | "right", edge: number): Array<[number, number]> => {
    const taken = stairs
      .filter((st) => st.level === "upper" && (st.side === side || (st.wrap && side === "front")))
      .map((st): [number, number] => (st.wrap ? [0, edge] : [st.atFt - st.widthFt / 2 - CLEAR_FT, st.atFt + st.widthFt / 2 + CLEAR_FT]))
      .sort((x, y) => x[0] - y[0]);
    const runs: Array<[number, number]> = [];
    let from = 0;
    for (const [a0, a1] of taken) {
      if (a0 > from) runs.push([from, Math.min(a0, edge)]);
      from = Math.max(from, a1);
    }
    if (from < edge) runs.push([from, edge]);
    return runs.filter(([x0, x1]) => x1 - x0 > 0);
  };
  for (const f of read.features) {
    const kind = BUILT_KIND[f.kind];
    if (kind === "spa") { tub = true; continue; }
    if (!kind) { left.push(f.name || "a built-in part"); continue; }
    if (builtIns.length >= BUILT_IN_LIMITS.count) { left.push(f.name || kind); continue; }
    const b = defaultBuiltIn(`b${builtIns.length + 1}`, kind, W);
    const side = f.side === "unknown" ? b.side : f.side;
    const edge = side === "front" ? W : D;
    const min = kind === "kitchen" ? BUILT_IN_LIMITS.kitchenFt.min : kind === "fire" ? BUILT_IN_LIMITS.fireFt.min : kind === "screen" ? BUILT_IN_LIMITS.screenFt.min : BUILT_IN_LIMITS.lengthFt.min;
    // (No longer than the edge it stands along: a ledge the photo shows running past the deck's ends is the deck's length.)
    let lengthFt = Math.min(f.lengthFt || b.lengthFt, Math.max(min, half(edge - 1)));
    let atFt = half(clamp(f.along, 0, 1) * edge);
    // (A fire table stands out on the deck, not along its edge: no stair is in its way.)
    if (kind !== "fire") {
      const runs = freeRuns(side, edge);
      const fits = runs.find(([x0, x1]) => atFt - lengthFt / 2 >= x0 - 1e-6 && atFt + lengthFt / 2 <= x1 + 1e-6);
      if (!fits) {
        const room = runs.reduce<[number, number] | null>((best, r) => (!best || r[1] - r[0] > best[1] - best[0] ? r : best), null);
        if (!room || room[1] - room[0] < min) {
          blocked.push(f.name || kind);
          continue;
        }
        lengthFt = Math.min(lengthFt, Math.floor((room[1] - room[0]) * 2) / 2);
        atFt = half(clamp(atFt, room[0] + lengthFt / 2, room[1] - lengthFt / 2));
        assumed.push(`${(f.name || kind).replace(/^./, (c) => c.toUpperCase())} is moved along the edge, clear of the stair's top.`);
      }
    }
    builtIns.push({ ...b, side, atFt, lengthFt });
  }
  if (blocked.length) differs.push(`Left out — no room for it beside the stairs on its edge: ${blocked.join("; ")}. Place it by hand in the Accessories step.`);
  // The hot tub's spot: the studio frames it at the deck's front edge, slid to the end the photo has it at.
  const tubAt = read.features.find((f) => f.kind === "hot-tub");
  const tubAlign: "left" | "centre" | "right" = !tubAt ? "right" : tubAt.side === "left" ? "left" : tubAt.side === "right" ? "right" : tubAt.along < 0.38 ? "left" : tubAt.along > 0.62 ? "right" : "centre";
  if (tub) assumed.push(`The hot tub's spot is drawn at the ${tubAlign === "centre" ? "middle" : `${tubAlign} end`} of the front edge — where the studio frames it (the tub itself is by others). Move it in the Accessories step.`);
  if (left.length) differs.push(`Not copied — the studio has no such part: ${left.join("; ")}. Add it as your own item in Extras if it is in the price.`);
  if (read.decking.breakers > 0 && pattern !== "straight") differs.push("The divider board across the field is not drawn: the studio lays breaker boards on boards square to the joists only.");

  const patch: DeckPatch = {
    floor: "deck",
    placement,
    shape,
    heightIn: H,
    framing: { joist: "auto", spacingIn: "auto", beam: "auto", beamStyle: "auto", overhangFt: "auto", backOverhangFt: "auto", postSpacingFt: "auto", pins: [], beamLines: [], bracesOff: [] },
    decking: { product, pattern, diagonal: pattern === "diagonal", border: clamp(read.decking.border, 0, 2) as 0 | 1 | 2, breakers: pattern === "straight" && read.decking.breakers > 0 ? (read.decking.breakers as 1 | 2) : undefined, color, ownColor, borderColor },
    extras: { railFt: "auto", underDeckDrain: false, builtIns, skirt: read.skirt === "lattice" || read.skirt === "boards" ? read.skirt : undefined },
    rail,
    stairs,
    lower,
    spa: { ...defaultSpa(), on: tub, align: tubAlign },
    ...(roofPlan ? { roof: { ...d.roof, attach: "free" as const, plan: { ...d.roof.plan, ...roofPlan } } } : {}),
    electrical: { fixtures: [] },
    // (A deck that ran past the house's corner: the wall is behind the new one again, as a sample's — the studio's applySample.)
    ...(base.house.leftFt < 0 || base.house.rightFt < 0 ? { house: { leftFt: Math.max(0, base.house.leftFt), rightFt: Math.max(0, base.house.rightFt) } } : {}),
  };
  // THE HOUSE BEHIND IT (2026-11-21): storeys, its roof, its colours as the photo shows them — unless the contractor's own
  // house is already drawn from a photo of it, or its wall is locked: that one is the real house, and stays.
  const hs = read.house;
  const ownHouse = !!base.house.photo || !!base.house.locked;
  if (hs.seen === "yes" && !ownHouse) {
    const roofOf = { hip: "hip", "gable-side": "gable", "gable-end": "gable-end", shed: "shed", flat: "flat" } as const;
    patch.house = {
      ...(patch.house ?? {}),
      ...(hs.storeys === 1 || hs.storeys === 2 ? { storeys: hs.storeys as 1 | 2 } : {}),
      ...(hs.roof !== "unknown" ? { roof: roofOf[hs.roof] } : {}),
      ...(hs.sidingHex ? { siding: hs.sidingHex as `#${string}` } : {}),
      ...(hs.roofHex ? { roofColour: hs.roofHex as `#${string}` } : {}),
    };
    assumed.push(`The house is drawn as the photo shows it${hs.storeys ? `: ${hs.storeys === 2 ? "two storeys" : "one storey"}` : ""}${hs.roof !== "unknown" ? `, a ${hs.roof.replace("-side", "").replace("-", " ")} roof` : ""} — or build it from a photo of your own house in the House step.`);
  }
  let next = applyDeckPatch(d, patch);
  const h2 = houseForShape(next.house, next.shape);
  if (h2 !== next.house) next = applyDeckPatch(next, { house: h2 });
  if (opts.settle) next = opts.settle(next);
  // Where the conversion stood a stair in a roof post's way, the studio's own fix slides it clear ("Slide the stair clear of the post").
  for (let round = 0; round < 4; round++) {
    const fix = deckChecks(buildStructure(next, {})).find((c) => c.level === "fail" && /^roof-post-stair-/.test(c.id) && c.fix)?.fix;
    if (!fix) break;
    next = applyDeckPatch(next, fix.patch);
    if (opts.settle) next = opts.settle(next);
  }

  // WHAT STANDS AGAINST WHAT WAS ASKED: the studio's own rules dropped what it does not build; say each.
  if (lower.on && !next.lower.on) differs.push("A lower level in front can't stand on this outline (an L, or a bowed front) or this low a deck: it was left out.");
  if (tub && !next.spa.on) differs.push("The hot tub in the photo does not fit a deck this size: it was left out.");
  if (next.stairs.length < stairs.length) differs.push(`${stairs.length - next.stairs.length} of the photo's stairs could not be placed and ${stairs.length - next.stairs.length === 1 ? "was" : "were"} left out.`);
  if ((next.extras.builtIns ?? []).length < builtIns.length) differs.push("Not every built-in part fitted the deck at this size: check the Accessories step.");
  if (placement === "attached" && next.placement !== "attached") assumed.push("This house wall takes no ledger — the deck stands beside it on its own posts.");
  if (next.stairs.length) assumed.push(`Stairs: ${next.stairs.map((s) => (s.wrap ? "box steps round the front" : `${feet(s.widthFt)} wide off ${STAIR_WORDS[s.side]}${s.level === "lower" ? " of the lower level" : ""}`)).join("; ")} — their exact place and width are judged from the photo.`);
  else if (H > 8 && !read.stairs.length) assumed.push("No stairs show in the photo, so none are drawn. Add them in the Stairs step.");
  if (r.present === "yes" && r.where === "part") differs.push("The photo has railing on only part of the deck; the studio rails every open edge that has no stairs. Change it in the Railing step.");
  if (r.present !== "yes" && H >= 30) assumed.push("No railing is drawn — at this height the code asks for a guard. Pick one in the Railing step.");
  assumed.push("Joists, beams, posts and footings are sized by Deck Studio's code tables, not copied from the photo.");

  // (What else the model noticed goes with what was seen: it is not a difference unless the studio says so above.)
  const notes: PhotoDeckNotes = { seen: tidy([...read.seen, ...read.notable]), assumed: tidy(assumed), missing: tidy(read.missing), differs: tidy(differs) };
  const fromPhoto: DeckFromPhoto = {
    url: opts.photo?.url ?? "",
    w: opts.photo?.w ?? 0,
    h: opts.photo?.h ?? 0,
    at: opts.at ?? 0,
    ask: opts.ask ?? "",
    by: opts.by ?? "",
    read,
    sizes: { widthFt: W, depthFt: D, heightIn: H, from: sizes.from },
    notes,
    confirmed: false,
  };
  return { design: applyDeckPatch(next, { fromPhoto }), notes };
}

/** A list for the review: no line twice, no more than it shows. */
const tidy = (list: string[]): string[] => [...new Set(list.map((l) => l.trim()).filter(Boolean))].slice(0, PD_LIMITS.lines);

/* ------------------------------------------------------------------ */
/*  The review                                                          */
/* ------------------------------------------------------------------ */

/**
 * THE SIZES THAT ARE STILL ONLY ESTIMATES: a size left as the model judged it, and not changed since. Shown until the
 * contractor confirms the design or types the size — "do not invent exact physical dimensions from a single photograph".
 */
export function estimateLines(design: Pick<DeckDesign, "fromPhoto" | "shape" | "heightIn">): string[] {
  const fp = design.fromPhoto;
  if (!fp) return [];
  const out: string[] = [];
  if (fp.sizes.from.width === "estimate" && Math.abs(design.shape.widthFt - fp.sizes.widthFt) < 1 / 24) out.push(`Width ${feet(fp.sizes.widthFt)} is an estimate from the photo — measure it.`);
  if (fp.sizes.from.depth === "estimate" && Math.abs(design.shape.depthFt - fp.sizes.depthFt) < 1 / 24) out.push(`Depth ${feet(fp.sizes.depthFt)} is an estimate from the photo — measure it.`);
  if (fp.sizes.from.height === "estimate" && design.heightIn === fp.sizes.heightIn) out.push(`Height ${inches(fp.sizes.heightIn)} is an estimate from the photo — measure it.`);
  return out;
}

/** A deck made from a photo that its contractor has not confirmed yet: asked before a proposal is made of it. */
export const photoDeckUnconfirmed = (design: Pick<DeckDesign, "fromPhoto">): boolean => !!design.fromPhoto && !design.fromPhoto.confirmed;

/** Said wherever the photo's deck is shown: what it is, and what it is not. */
export const PHOTO_DECK_NOT_ENGINEERED = "Made from a photo: a starting design, not an engineered or permit-approved drawing. Deck Studio's own code checks still apply — see Checks.";
