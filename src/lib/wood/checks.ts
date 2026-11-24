// WOOD STUDIO · WHAT COULD GO WRONG (2026-11-20). The checks a careful maker runs in their head, run on the real
// numbers: how far the top moves through the year and whether its fasteners allow it (./movement — the USDA Wood
// Handbook's method); two woods glued together that move differently; a slab or board wetter than the room it will
// live in; how hard a push on the end of the top tips the table; how far an apron bends, and how close it comes to
// breaking, under a stated load (beam formulas with the handbook's stiffness and strength of clear wood at 12 %).
//
// The structural figures are estimates under the loads written beside them, for clear, straight-grained wood (real
// boards have knots and are weaker). They are not an engineer's certification, and the studio says so every time.
// Pure.

import type { WoodDesign } from "./design";
import { metalBase } from "./design";
import type { Model, Part } from "./geometry";
import type { Joint } from "./joinery";
import type { ShopProfile } from "./machines";
import type { Inventory } from "./inventory";
import { climateOf, emcPct, moveMismatch, seasonalMove, slotEachWayIn } from "./movement";
import { densityLbFt3, speciesName, speciesOf } from "./species";
import { fmtIn, roundTo } from "./units";
import { epoxyOf, pourLayers, CU_IN_PER_GAL } from "./consumables";

export type CheckTone = "ok" | "info" | "warn" | "risk";
export type Check = { id: string; area: "movement" | "structure" | "material" | "safety" | "epoxy"; tone: CheckTone; title: string; text: string; basis: string };

/** Assumed loads, printed beside every result. */
export const LOADS = {
  /** A person sitting on the middle of an apron's span, or on the table's edge. */
  pointLb: 250,
  /** Weight spread over a top, pounds per square foot (a heavy dinner, people leaning on it). */
  spreadPsf: 40,
};

function weightLb(model: Model): number {
  let w = 0;
  for (const p of model.parts) {
    if (p.material !== "wood" || p.drawOnly) continue;
    const dens = densityLbFt3(speciesOf(p.species)) ?? 40;
    // a curved leg weighs its own section, not the blank it is sawn from (the offcut is waste)
    const vol = p.shape.type === "outline" && p.shape.plane === "xz" ? polyArea(p.shape.pts) * p.t : p.shape.type === "sweep" ? ((p.shape.size + p.shape.endSize) / 2) ** 2 * p.l : p.t * p.w * p.l;
    w += (vol * p.qty * dens) / 1728;
  }
  return w;
}

function polyArea(pts: ReadonlyArray<[number, number]>): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [a, b] = pts[i];
    const [c, d] = pts[(i + 1) % pts.length];
    s += a * d - c * b;
  }
  return Math.abs(s) / 2;
}

/** How hard a push down on the end (or side) of the top tips the table: weight × base half-span ÷ overhang. */
export function tipLoad(weight: number, baseHalf: number, topHalf: number): number | null {
  const e = topHalf - baseHalf;
  if (e <= 0.25) return null;
  return (weight * baseHalf) / e;
}

/** A simply supported beam with a point load in the middle: deflection (in.) and the bending stress (psi). */
export function beamPoint(spanIn: number, bIn: number, hIn: number, eMpsi: number, loadLb: number): { deflIn: number; stressPsi: number } {
  const I = (bIn * hIn ** 3) / 12;
  const E = eMpsi * 1e6;
  return { deflIn: (loadLb * spanIn ** 3) / (48 * E * I), stressPsi: (loadLb * spanIn) / 4 / ((bIn * hIn ** 2) / 6) };
}

/** A simply supported beam under an even load (lb total): deflection, in. */
export function beamSpread(spanIn: number, bIn: number, hIn: number, eMpsi: number, totalLb: number): number {
  const I = (bIn * hIn ** 3) / 12;
  const E = eMpsi * 1e6;
  const q = totalLb / spanIn;
  return (5 * q * spanIn ** 4) / (384 * E * I);
}

const part = (m: Model, id: string): Part | undefined => m.parts.find((p) => p.id === id);

export function runChecks(d: WoodDesign, model: Model, joints: readonly Joint[], shop: ShopProfile, inv: Inventory | null, projectId: string | null): Check[] {
  const out: Check[] = [];
  const climate = climateOf(shop.setup.climateId);
  const handbook = "USDA Wood Handbook (FPL-GTR-282), Eq. 13-3 and Table 13-5";
  const sp = speciesOf(d.species);

  // ── Movement of the top (tables)
  if (d.kind === "table") {
    const t = d.table;
    const W = t.top.kind === "river" ? (part(model, "slab-a")?.w ?? t.widthIn / 2) : t.widthIn;
    const mv = seasonalMove(d.species, W, t.top.kind === "boards" ? t.top.sawn : "flat", climate, shop.setup.shopMcPct);
    const attach = joints.find((j) => j.connection.kind === "top-base" || j.connection.kind === "steel-top");
    if (mv) {
      const edge = slotEachWayIn(mv, W, W / 2);
      out.push({
        id: "move-top", area: "movement", tone: mv.totalIn > 0.25 ? "warn" : "info",
        title: `The top moves about ${fmtIn(mv.totalIn)} across its ${t.top.kind === "river" ? "slabs" : "width"} through the year`,
        text: `${speciesName(d.species)}, ${t.top.kind === "boards" ? `${t.top.sawn}-sawn` : "slab"}, ${fmtIn(W)} wide: from ${roundTo(mv.mcLowPct, 1)}% moisture content in the dry season to ${roundTo(mv.mcHighPct, 1)}% in the damp one (${climate.label.toLowerCase()}). Built at ${shop.setup.shopMcPct}%, it shrinks ${fmtIn(mv.shrinkIn)} and swells ${fmtIn(mv.swellIn)}. ${attach ? `${attach.label}: ${attach.size}.` : ""} The edges move about ${fmtIn(edge)} each way from the middle.${mv.inRange ? "" : " One end of the range is outside the handbook's 6–14% limits: treat the figure as rough."}${mv.from === "computed" ? " (This wood's coefficient is computed from its shrinkage — the handbook's table does not list it.)" : ""}`,
        basis: handbook,
      });
      if (t.top.breadboard && t.top.kind === "boards") out.push({ id: "move-bb", area: "movement", tone: "warn", title: "Breadboard ends: glue only the middle", text: `The top moves ${fmtIn(mv.totalIn)} across its width, but the breadboard does not move along its length. Glue only the middle 2–3 in.; the outer pegs need holes slotted ${fmtIn(slotEachWayIn(mv, W, W / 2 - 2))} each way.`, basis: handbook });
    } else if (!sp) {
      out.push({ id: "move-unknown", area: "movement", tone: "warn", title: "This wood's movement is not known", text: `${speciesName(d.species)} is not in the wood library, so its movement cannot be worked out. Leave at least 1/4 in. each way at the fasteners, or pick a library wood.`, basis: "" });
    }
    if (t.top.kind === "river") {
      const e = epoxyOf(t.top.river.epoxy);
      const gal = model.river ? (model.river.volumeCuIn * 1.1) / CU_IN_PER_GAL : 0;
      const lay = pourLayers(e, t.top.thickIn, gal);
      out.push({ id: "epoxy-layers", area: "epoxy", tone: lay.layers > 1 ? "info" : "ok", title: `${roundTo(gal, 2)} gal of epoxy in ${lay.layers} pour${lay.layers === 1 ? "" : "s"}`, text: `${e.name}: ${e.maxLayerIn} in. at most per layer${e.maxPourQt ? ` and ${e.maxPourQt} qt a pour` : ""} (the maker). The ${fmtIn(t.top.thickIn)} river is poured in ${lay.layers} layer${lay.layers === 1 ? "" : "s"} of ${fmtIn(lay.layerIn)}.${e.minLayerIn && lay.layerIn < e.minLayerIn ? ` That is thinner than the ${e.minLayerIn} in. the maker says it is meant for: pick another epoxy.` : ""}`, basis: e.source.url });
      if (e.minLayerIn && lay.layerIn < e.minLayerIn) out[out.length - 1].tone = "risk";
      out.push({ id: "epoxy-move", area: "movement", tone: "warn", title: "Wood moves, epoxy does not", text: "The slabs swell and shrink with the seasons; the cured epoxy stays the same size. Pour only into slabs dried to about the shop's moisture content, seal the live edges first, and finish both faces the same so they take on and lose moisture evenly.", basis: handbook });
    }
  }

  // ── Two woods glued together (cutting boards, accent strips)
  if (d.kind === "board") {
    const woods = [...new Set(d.board.woods)];
    for (let i = 0; i < woods.length; i++) for (let k = i + 1; k < woods.length; k++) {
      const r = moveMismatch(woods[i], woods[k]);
      if (r !== null && r > 1.35) out.push({ id: `mix-${i}-${k}`, area: "movement", tone: d.board.grain === "end" ? "warn" : "info", title: `${speciesName(woods[i])} and ${speciesName(woods[k])} move differently`, text: `One moves ${roundTo(r, 2)}× as much as the other with the same change of humidity. Glued side by side they pull on each other's glue lines as the seasons change${d.board.grain === "end" ? " — most of all in an end-grain board" : ""}: keep the board oiled so its moisture changes slowly.`, basis: handbook });
    }
    for (const w of woods) {
      const s = speciesOf(w);
      if (s && s.board === "avoid") out.push({ id: `board-${w}`, area: "material", tone: "risk", title: `${s.name} is a poor wood for a cutting board`, text: s.boardWhy, basis: "" });
      else if (s && s.board === "ok") out.push({ id: `board-${w}`, area: "material", tone: "info", title: `${s.name} on a cutting board`, text: s.boardWhy, basis: "" });
    }
  }

  // ── Moisture of the boards the plan uses
  if (inv) {
    const avg = (emcPct(climate.rhLowPct) + emcPct(climate.rhHighPct)) / 2;
    for (const it of inv.items) {
      if (it.mcPct === null || it.species !== d.species) continue;
      if (it.mcPct > avg + 3) out.push({ id: `wet-${it.id}`, area: "material", tone: "risk", title: `A ${speciesName(it.species).toLowerCase()} board reads ${it.mcPct}% moisture`, text: `The piece will live at about ${roundTo(avg, 1)}% (${climate.label.toLowerCase()}). Worked this wet, it will shrink and may crack in the house: let it dry first.`, basis: "USDA Wood Handbook, Eq. 4-5" });
    }
    void projectId;
  }

  // ── Structure (tables)
  if (d.kind === "table") {
    const t = d.table;
    const weight = weightLb(model);
    const L = t.lengthIn;
    const W = t.widthIn;
    let baseHalfL = 0;
    let baseHalfW = 0;
    if (t.base.style === "legs") {
      const s = t.legs.sizeIn;
      const splay = t.legs.style === "splayed" ? Math.sin((t.legs.splayDeg * Math.PI) / 180) * (t.heightIn - t.top.thickIn) / Math.SQRT2 : 0;
      baseHalfL = L / 2 - t.legs.insetIn + splay;
      baseHalfW = W / 2 - t.legs.insetIn + splay;
      void s;
    } else if (t.base.style === "trestle") {
      baseHalfL = L / 2 - t.trestle.insetIn + t.trestle.thickIn / 2;
      baseHalfW = (W - 6) / 2;
    } else if (t.base.style === "pedestal") {
      const span = Math.min(L, W) * 0.72;
      baseHalfL = span / 2;
      baseHalfW = span / 2;
    } else if (t.base.style === "waterfall") {
      // it stands on its two sides, the full width and the full length
      baseHalfL = L / 2;
      baseHalfW = W / 2;
    } else if (t.base.style === "metal-spider") {
      // where its four feet stand (./geometry, the spider base)
      const curvedTop = t.top.shape === "round" || t.top.shape === "oval";
      baseHalfL = Math.max(8, curvedTop ? L * 0.3 : Math.min(L / 2 - t.metal.insetIn, L * 0.36));
      baseHalfW = Math.max(6, curvedTop ? W * 0.3 : W / 2 - Math.max(3, t.metal.insetIn));
    } else if (t.base.style === "metal-hourglass") {
      baseHalfL = Math.max(7, Math.min(L, W) * 0.25);
      baseHalfW = baseHalfL;
    } else if (t.base.style === "hairpin") {
      baseHalfL = L / 2 - t.metal.insetIn + 0.75;
      baseHalfW = W / 2 - t.metal.insetIn + 0.75;
    } else {
      baseHalfL = L / 2 - t.metal.insetIn;
      baseHalfW = (W - 2 * Math.max(3, t.metal.insetIn)) / 2;
    }
    const tipEnd = tipLoad(weight, baseHalfL, L / 2);
    const tipSide = tipLoad(weight, baseHalfW, (t.top.shape === "round" ? L : W) / 2);
    const worst = [tipEnd, tipSide].filter((x): x is number => x !== null).sort((a, b) => a - b)[0];
    if (worst !== undefined) out.push({
      id: "tip", area: "structure", tone: worst < 100 ? "risk" : worst < 200 ? "warn" : "ok",
      title: worst < 100 ? `It tips over if about ${Math.round(worst)} lb presses on the edge` : `It takes about ${Math.round(worst)} lb on the edge to tip it`,
      text: `The table weighs about ${Math.round(weight)} lb${metalBase(t) ? " plus its steel base" : ""}. ${tipEnd !== null ? `On the end of the top: ${Math.round(tipEnd)} lb. ` : ""}${tipSide !== null ? `On the side: ${Math.round(tipSide)} lb. ` : ""}${worst < 200 ? "Someone sitting on the edge can tip it: bring the base out or the overhang in." : ""}`,
      basis: "Weight from the handbook's specific gravity at 12%; tipping about the base's outer edge. An estimate, not an engineer's check.",
    });
    const apron = part(model, "apron-long");
    const asp = speciesOf(apron?.species);
    if (apron && asp?.moeMpsi && asp.morPsi) {
      const r = beamPoint(apron.l, apron.t, apron.w, asp.moeMpsi, LOADS.pointLb);
      const share = r.stressPsi / asp.morPsi;
      out.push({
        id: "apron", area: "structure", tone: share > 0.33 ? "risk" : r.deflIn > apron.l / 360 ? "warn" : "ok",
        title: `A ${LOADS.pointLb} lb load mid-apron bends it ${fmtIn(r.deflIn, 32)}`,
        text: `The ${fmtIn(apron.l)} apron, ${fmtIn(apron.t)} × ${fmtIn(apron.w)} ${asp.name.toLowerCase()}, on its own (the top stiffens it further): it bends ${roundTo(r.deflIn, 3)} in. (${r.deflIn > apron.l / 360 ? "more" : "less"} than span ÷ 360, the stiffness the building code asks of a floor) and works at ${Math.round(share * 100)}% of clear wood's breaking strength.${share > 0.33 ? " Too close: make it taller or add a centre leg." : ""}`,
        basis: "Simple beam, point load at mid-span; modulus of elasticity and rupture of clear wood at 12% (Wood Handbook Table 5-3b). An estimate, not an engineer's check.",
      });
    }
    if ((t.base.style === "trestle" || t.base.style === "pedestal" || t.base.style === "waterfall" || metalBase(t)) && sp?.moeMpsi) {
      const span = t.base.style === "trestle" ? L - 2 * t.trestle.insetIn : t.base.style === "waterfall" ? L - 2 * t.top.thickIn : metalBase(t) ? L - 2 * t.metal.insetIn : 0;
      if (span > 24) {
        const total = (LOADS.spreadPsf * L * W) / 144;
        const sag = beamSpread(span, W, t.top.thickIn, sp.moeMpsi, total);
        out.push({ id: "top-sag", area: "structure", tone: sag > span / 240 ? "warn" : "ok", title: `The top sags ${fmtIn(sag, 32)} between the ${t.base.style === "trestle" ? "trestles" : "frames"} under ${LOADS.spreadPsf} lb/sq ft`, text: `The ${fmtIn(t.top.thickIn)} top spans ${fmtIn(span)} along its grain.${sag > span / 240 ? " Noticeable: a thicker top, a centre support or a stiffening rail under it." : ""}`, basis: "Simple beam, even load; Wood Handbook Table 5-3b. An estimate, not an engineer's check." });
      }
    }
    if (t.base.style === "legs") {
      const s = t.legs.style === "tapered" || t.legs.style === "curved" || t.legs.style === "round" ? t.legs.taperToIn : t.legs.sizeIn;
      if (t.heightIn >= 28 && s < 1.25) out.push({ id: "legs-thin", area: "structure", tone: "warn", title: "The legs are slender for a table this tall", text: `${fmtIn(s)} at the foot under a ${fmtIn(t.heightIn)} table: it may rack. A stretcher or thicker legs (a rule of thumb).`, basis: "" });
    }
    if (t.base.style === "legs" && t.legs.style === "splayed") out.push({ id: "splay", area: "safety", tone: "info", title: "Splayed legs: compound angles", text: "Every joint meets at two angles at once: make a test joint in scrap first.", basis: "" });
    if (t.base.style === "legs" && t.legs.style === "curved") {
      // a curve sawn from straight stock cuts across the grain: the more it sweeps, the shorter the grain at the foot
      const share = t.legs.curveIn / Math.max(0.5, t.legs.taperToIn);
      out.push({
        id: "curve-grain", area: "structure", tone: share > 2.5 ? "risk" : share > 1.6 ? "warn" : "info",
        title: share > 1.6 ? "The curve runs across the grain at the foot" : "Curved legs: lay the curve along the grain",
        text: `The foot sweeps ${fmtIn(t.legs.curveIn)} on a ${fmtIn(t.legs.taperToIn)} foot. Sawn from a straight blank, the grain runs out of the curve near the foot${share > 2.5 ? ": this much sweep leaves short grain that can snap if the table is dragged — use less sweep, a thicker foot, or bend-laminate the legs from thin strips instead" : share > 1.6 ? ": pick blanks whose grain already curves the same way, or reduce the sweep a little" : ": pick straight-grained blanks and lay the template so the grain follows the curve as far as it can"}. (A rule of thumb.)`,
        basis: "",
      });
    }
    if (t.base.style === "hairpin" && L > 60) out.push({ id: "hairpin-long", area: "structure", tone: "warn", title: "Hairpin legs on a long table", text: "Two-rod hairpin legs flex sideways: past about 60 in., choose three-rod legs or add a frame under the top (a rule of thumb).", basis: "" });
    if (t.base.style === "waterfall" && !t.shelf.on && L > 40) out.push({ id: "waterfall-rack", area: "structure", tone: "warn", title: "A waterfall this long can rack", text: `It stands on its two sides only, ${fmtIn(L)} apart: pushed from the end, the corners carry it all. A shelf let into the sides, or a rail under the top set back from the front, stiffens it (a rule of thumb).`, basis: "" });
  }

  // ── Safety notes that apply to the whole job
  if (d.kind === "board" && d.board.grain === "end") out.push({ id: "end-planer", area: "safety", tone: "risk", title: "Never plane the end-grain board", text: "A thickness planer can break an end-grain board apart and throw the pieces. Flatten it with a drum sander, a router sled or by hand.", basis: "" });
  const dusty = [d.species, ...(d.kind === "board" ? d.board.woods : [])].map((w) => speciesOf(w)).filter((s) => s && /sensitizer|irritant|irritates/i.test(s.cautions));
  for (const s of [...new Set(dusty)]) if (s) out.push({ id: `dust-${s.id}`, area: "safety", tone: "warn", title: `${s.name} dust`, text: s.cautions, basis: "" });
  return out;
}
