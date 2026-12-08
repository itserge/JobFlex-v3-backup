// AI PHOTO TO DECK (2026-11-20; lib/deck/photoDeck*) — the owner's eleven test scenarios, as far as they run without a
// browser: what the model's reading becomes (a deck the studio's own engine builds, prices and checks), the sizes the
// contractor confirms, what is said where the studio differs from the photo, saving and reopening, editing and the
// estimate following, and every way the read can fail — the picture refused, the model busy, an answer outside the
// shape (sent back once with what was wrong), a picture with no deck in it. The read itself runs against a stand-in
// for Anthropic's API on this machine (the check starts it), so nothing here spends anything.
// The readings below are shaped on what Claude really read off five public deck photos on 2026-11-20.
// The window, the build in the studio and the review are walked in a browser (qa/walks/deck-photo-deck.walk.ts).
//   npx tsx --tsconfig tsconfig.json qa/tests/logic/deck-photo-deck.check.ts
import "../_lib/_server-only";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { defaultDeckDesign, normalizeDeckDesign, type DeckDesign } from "../../../src/lib/deck/design";
import { PD_LIMITS, cleanAsk, normalizeFromPhoto, parsePhotoDeckRead, readByClaude, readerCaution, refusedPhotoDeck, refusedPick, sniffImage, type PhotoDeckRead, type PhotoDeckSizes } from "../../../src/lib/deck/photoDeckRead";
import { checkPhotoDeckSizes, colourGap, estimateLines, nearestColour, photoDeckDesign, photoDeckSizeOffers, photoDeckUnconfirmed } from "../../../src/lib/deck/photoDeck";
import { photoDeckIssues, photoDeckJsonSchema, photoDeckSchema, unquote } from "../../../src/lib/deck/photoDeckSchema";
import { outlineParts, parseOutline, snapHeading, type PdEdge } from "../../../src/lib/deck/photoDeckOutline";
import { priceDeck } from "../../../src/lib/deck/pricing";
import { settleDesign } from "../../../src/lib/deck/settle";
import { checkSummary, deckChecks, applyDeckPatch } from "../../../src/lib/deck/checks";
import { patchDesign } from "../../../src/lib/deck/edit";
import { deckConvertSchema, parseDeckPlan } from "../../../src/lib/deck/convertSchema";
import { deckScene } from "../../../src/lib/deck/scene";
import { buildStructure } from "../../../src/lib/deck/structure";
import { clientCopyOf, forTheClient, mergeClientDesign } from "../../../src/lib/deck/clientDesign";
import { ownReferencePhoto } from "../../../src/lib/deck/proposalWrite";
import { DECK_SAMPLES, sampleDesign } from "../../../src/lib/deck/samples";
import { deckingProduct, railColors, treatedDecking } from "../../../src/lib/deck/catalog";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && detail !== "" ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
};

/** A reading as the model writes it: the defaults of a plain deck, and the fields a scenario sets. */
type Over = { [K in keyof PhotoDeckRead]?: PhotoDeckRead[K] extends Array<unknown> ? PhotoDeckRead[K] : PhotoDeckRead[K] extends object ? Partial<PhotoDeckRead[K]> : PhotoDeckRead[K] };
function answer(over: Over = {}): Record<string, unknown> {
  const base: PhotoDeckRead = {
    subject: { kind: "deck", confidence: 0.95, reason: "a deck" },
    summary: "A deck.",
    placement: "attached",
    shape: { kind: "rectangle", widthToDepth: 1.33, notchCorner: "none", notchWidthShare: 0, notchDepthShare: 0, other: "", certainty: "seen", sections: [], outline: [] },
    size: { statedWidthFt: 0, statedDepthFt: 0, statedHeightIn: 0, estWidthFt: 0, estDepthFt: 0, estHeightIn: 0, basis: "", heightClass: "unknown" },
    levels: { count: 1, lower: "none", widthShare: 0, depthShare: 0, align: "centre", stepsDown: 0, certainty: "seen" },
    decking: { material: "wood", colorName: "", hex: "", direction: "along-house", border: 0, borderHex: "", breakers: 0, certainty: "seen" },
    railing: { present: "no", system: "unknown", infill: "unknown", balusters: "unknown", colorName: "", hex: "", drinkCap: false, lights: false, where: "all-open-edges", certainty: "seen" },
    stairs: [],
    roof: { kind: "none", other: "", from: 0, to: 1, depthShare: 1, certainty: "seen" },
    house: { seen: "no", storeys: 0, roof: "unknown", sidingHex: "", roofHex: "" },
    skirt: "unknown",
    features: [],
    seen: [],
    assumed: [],
    missing: [],
    notable: [],
    confidence: 0.7,
  };
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(over)) {
    const cur = (base as unknown as Record<string, unknown>)[k];
    out[k] = v && typeof v === "object" && !Array.isArray(v) && cur && typeof cur === "object" ? { ...cur, ...v } : v;
  }
  return out;
}
const read = (over: Over = {}) => {
  const r = parsePhotoDeckRead(answer(over));
  if (!r) throw new Error("the test reading did not read");
  return r;
};
const sizes = (widthFt: number, depthFt: number, heightIn: number, from: PhotoDeckSizes["from"] = { width: "typed", depth: "typed", height: "typed" }): PhotoDeckSizes => ({ widthFt, depthFt, heightIn, from });
const base = defaultDeckDesign({ state: "WA" });
const settle = (d: DeckDesign) => settleDesign(d, {}).design;
const build = (r: PhotoDeckRead, s: PhotoDeckSizes, on: DeckDesign = base) => photoDeckDesign(on, r, s, { settle, photo: { url: "", w: 0, h: 0 }, at: 1, by: "claude-opus-5-5" });
const priced = (d: DeckDesign) => {
  const pkg = priceDeck(d, {});
  return { pkg, checks: checkSummary(deckChecks(pkg.structure)) };
};
const has = (list: string[], re: RegExp) => list.some((l) => re.test(l));

(async () => {
  console.log("── 1. a simple rectangular deck with no railings");
  {
    const r = read({ size: { heightClass: "low" }, decking: { material: "wood" }, railing: { present: "no" }, seen: ["Treated pine boards"] });
    const { design: d, notes } = build(r, sizes(12, 10, 16));
    const { pkg, checks } = priced(d);
    check("an ordinary deck: a 12 × 10 ft rectangle 16 in. up, on the house", d.shape.kind === "rect" && d.shape.widthFt === 12 && d.shape.depthFt === 10 && d.heightIn === 16 && d.placement === "attached" && d.structure === "deck", d.shape);
    check("no railing — and at 16 in. none is asked for", d.rail.type === "none" && pkg.railFt === 0 && !has(notes.assumed, /code asks for a guard/));
    check("wood boards in the photo: the region's treated board (the shop's framing lumber stays)", d.decking.product === treatedDecking("WA") && deckingProduct(d.decking.product).family === "treated" && d.framing.species === base.framing.species, d.decking.product);
    check("the estimate is the studio's own: priced lines, a material list, the area", pkg.lines.length > 0 && pkg.bom.length > 0 && pkg.areaSqFt === 120 && pkg.subtotal > 0, { lines: pkg.lines.length, area: pkg.areaSqFt });
    check("the studio's code checks pass on it", checks.fail === 0, checks);
    check("the frame is sized by the tables, never copied from a photo", d.framing.joist === "auto" && d.framing.beam === "auto" && has(notes.assumed, /code tables, not copied from the photo/));
  }

  console.log("── 2. an elevated deck with stairs and railings");
  {
    const r = read({
      size: { heightClass: "high", estHeightIn: 96, basis: "Twelve risers to the ground." },
      railing: { present: "yes", system: "composite", infill: "balusters", balusters: "round", hex: "#f0eee9", colorName: "white" },
      stairs: [{ side: "right", along: 0.7, widthFt: 4, steps: 12, shape: "turn-left", from: "upper", certainty: "seen" }, { side: "front", along: 0.25, widthFt: 5, steps: 12, shape: "straight", from: "upper", certainty: "partly" }],
    });
    const { design: d } = build(r, sizes(20, 14, 96, { width: "typed", depth: "typed", height: "estimate" }));
    const { pkg, checks } = priced(d);
    check("a composite railing, white, with round balusters", d.rail.type === "composite" && d.rail.color === "white" && d.rail.baluster === "round", d.rail);
    check("two stairs, each on the edge it leaves from, where it stands along it", d.stairs.length === 2 && d.stairs[0].side === "right" && Math.abs(d.stairs[0].atFt - 0.7 * 14) <= 1 && d.stairs[1].side === "front" && Math.abs(d.stairs[1].atFt - 5) <= 1, d.stairs.map((s) => [s.side, s.atFt]));
    check("the stair that turns gets a landing half-way, turned left", d.stairs[0].landings.length === 1 && d.stairs[0].landings[0].turn === "left" && Math.abs(d.stairs[0].landings[0].heightIn - 48) <= 1, d.stairs[0].landings);
    check("the second stair keeps the width seen (5 ft)", d.stairs[1].widthFt === 5);
    check("the takeoff counts the rail and the stair treads", pkg.railFt > 40 && pkg.stairSteps > 10, { rail: pkg.railFt, steps: pkg.stairSteps });
    check("the studio's code checks pass (the frame of a 96-in. deck sized by the tables)", checks.fail === 0, checks);
  }

  console.log("── 3. composite decking with a railing of a contrasting colour");
  {
    const r = read({ decking: { material: "composite", hex: "#a87d52", colorName: "warm tan brown", border: 1, borderHex: "#5a4030" }, railing: { present: "yes", system: "aluminum", infill: "horizontal", hex: "#1c1c1c", colorName: "black" } });
    const { design: d, notes } = build(r, sizes(16, 12, 36));
    check("composite boards in the photo's own colour, named, matched by eye — and said so", d.decking.product === "composite-better" && d.decking.ownColor?.hex === "#a87d52" && d.decking.ownColor.name === "Warm tan brown" && has(notes.assumed, /matched by eye/), d.decking);
    check("a black aluminum railing with horizontal bars", d.rail.type === "aluminum" && d.rail.color === "black" && d.rail.infill === "horizontal", d.rail);
    check("a picture-frame border", d.decking.border === 1);
    const black = nearestColour(railColors("aluminum"), "#1c1c1c");
    check("the nearest stock colour is the one the eye would pick", black?.id === "black" && colourGap("#1c1c1c", "#1f1f1e") < colourGap("#1c1c1c", "#4d4435"));
    // A shop already on a maker's line keeps that line: the nearest of ITS colours.
    const trex = applyDeckPatch(base, { decking: { product: "trex-select" } });
    const t = build(read({ decking: { material: "composite", hex: "#866a5a" } }), sizes(16, 12, 36), trex).design;
    check("…on the shop's own composite line, the nearest colour that line is sold in", t.decking.product === "trex-select" && t.decking.color === "whiskey-barrel" && t.decking.ownColor === null, t.decking);
  }

  console.log("── 4. a multi-level deck");
  {
    const two = build(read({ levels: { count: 2, lower: "front", widthShare: 0.5, depthShare: 0.6, align: "right", stepsDown: 2 } }), sizes(18, 12, 48)).design;
    check("two levels: a lower level in front, half the width, at the right, two steps down", two.lower.on && two.lower.place === "front" && two.lower.widthFt === 9 && two.lower.align === "right" && two.lower.dropIn === 15, two.lower);
    const dbl = build(read({ levels: { count: 2, lower: "under" } }), sizes(16, 12, 126)).design;
    check("a deck under a deck (two floors) at 10 ft 6 in.: the studio's double deck", dbl.lower.on && dbl.lower.place === "under" && dbl.heightIn === 126, dbl.lower);
    const low = build(read({ levels: { count: 2, lower: "under" } }), sizes(16, 12, 60));
    check("…too low to stand under: left out, and said why", !low.design.lower.on && has(low.notes.differs, /no room to stand under it/), low.notes.differs);
    const three = build(read({ levels: { count: 3, lower: "front", widthShare: 0.6, depthShare: 0.5, stepsDown: 2 } }), sizes(18, 12, 48));
    check("three levels in the photo: two built, and the difference said", three.design.lower.on && has(three.notes.differs, /shows 3 levels; the studio builds two/));
    const side = build(read({ levels: { count: 2, lower: "side", widthShare: 0.5, depthShare: 0.5, stepsDown: 1 } }), sizes(18, 12, 48));
    check("part of the deck lower, BESIDE the rest: one height (the studio's lower level is in front or under), and said", !side.design.lower.on && has(side.notes.differs, /lower, beside the rest.*one height/), side.notes.differs);
    check("each multi-level deck still passes the code checks", [two, dbl, three.design].every((d) => priced(d).checks.fail === 0), [two, dbl, three.design].map((d) => priced(d).checks));
  }

  console.log("── 5. a photo with parts hidden");
  {
    const r = read({
      shape: { certainty: "partly" },
      stairs: [{ side: "unknown", along: 0.5, widthFt: 0, steps: 0, shape: "straight", from: "upper", certainty: "partly" }],
      seen: ["Composite decking"],
      assumed: ["The left side is out of frame — taken to match the right"],
      missing: ["How high the deck stands: the ground is hidden by plants"],
    });
    check("how it knows each part is kept: partly seen", r.shape.certainty === "partly" && r.stairs[0].certainty === "partly");
    const { design: d, notes } = build(r, sizes(14, 12, 30));
    check("a stair whose edge is hidden: drawn on the front at its usual width, and said so", d.stairs.length === 1 && d.stairs[0].side === "front" && d.stairs[0].widthFt === 4 && has(notes.assumed, /could not be told — it is drawn on the front/));
    check("what the model assumed and what it could not tell are carried to the review", has(notes.assumed, /out of frame/) && has(notes.missing, /ground is hidden/));
  }

  console.log("── 6. a photo with no known dimensions");
  {
    const r = read({ shape: { widthToDepth: 0 }, size: { heightClass: "unknown" } });
    const o = photoDeckSizeOffers(r);
    check("nothing to judge by: every box empty — no size is made up", o.width.value === null && o.depth.value === null && o.height.value === null && /can't tell/.test(o.width.words), o);
    check("an empty size is refused, with the box named", (() => { const c = checkPhotoDeckSizes({ widthFt: null, depthFt: 12, heightIn: 30 }); return !c.ok && c.field === "width"; })());
    check("a size outside the studio's limits is refused", (() => { const c = checkPhotoDeckSizes({ widthFt: 16, depthFt: 12, heightIn: 500 }); return !c.ok && c.field === "height"; })());
    const said = read({ size: { statedWidthFt: 16, statedDepthFt: 12, estHeightIn: 60, basis: "Eight risers to the ground." } });
    const s = photoDeckSizeOffers(said);
    check("the note's sizes are taken as said; the height the photo gives is an ESTIMATE, named so", s.width.value === 16 && s.width.from === "note" && s.depth.from === "note" && s.height.value === 60 && s.height.from === "estimate" && /^Estimate from the photo \(eight risers/.test(s.height.words), s);
    const one = photoDeckSizeOffers(read({ shape: { widthToDepth: 2 }, size: { estWidthFt: 24 } }));
    check("one side judged and the proportions seen: the other side offered from them, as an estimate", one.width.value === 24 && one.depth.value === 12 && one.depth.from === "estimate" && /proportions/.test(one.depth.words), one);
    const cls = photoDeckSizeOffers(read({ size: { heightClass: "mid" } }));
    check("only how high it looks: a height offered, as an estimate", cls.height.value === 36 && cls.height.from === "estimate" && /looks about waist high/.test(cls.height.words), cls.height);
    const { design: d } = build(said, sizes(16, 12, 60, { width: "note", depth: "note", height: "estimate" }));
    check("built: the estimate is kept as one until it is measured", estimateLines(d).length === 1 && /Height 60 in\..*estimate/.test(estimateLines(d)[0]), estimateLines(d));
    const typed = patchDesign(d, { heightIn: 54 }, settle);
    check("…the height typed in by hand: no longer an estimate", estimateLines(typed).length === 0);
  }

  console.log("── 7. an unsupported or unusually complex deck");
  {
    const r = read({
      shape: { kind: "other", other: "an octagon with an angled bay" },
      decking: { direction: "out-from-house", material: "hardwood", breakers: 1 },
      stairs: [{ side: "back", along: 0.85, widthFt: 6, steps: 5, shape: "curved", from: "upper", certainty: "seen" }],
      roof: { kind: "other", other: "a sail shade" },
      features: [{ kind: "hot-tub", side: "front", along: 0.5, lengthFt: 0, name: "hot tub" }, { kind: "other", side: "left", along: 0.5, lengthFt: 0, name: "a swing bed" }, { kind: "bench", side: "front", along: 0.5, lengthFt: 40, name: "a long bench" }],
      notable: ["The fascia is painted black"],
    });
    const { design: d, notes } = build(r, sizes(16, 12, 30));
    check("an outline the studio does not draw: the rectangle it fits in, and said", d.shape.kind === "rect" && has(notes.differs, /octagon with an angled bay.*rectangle it fits in/));
    check("boards running out from the house: laid along it, and said", has(notes.differs, /run out from the house/));
    check("a curved stair off the back: a straight flight on the front, both said", d.stairs[0].side === "front" && d.stairs[0].landings.length === 0 && has(notes.differs, /Curved stairs/) && has(notes.differs, /off the back of the deck/));
    check("a cover the studio has no roof for: left off, and said", d.structure === "deck" && has(notes.differs, /sail shade.*was not copied/));
    check("a hot tub: the studio's tub spot", d.spa.on === true);
    check("a part the studio has none of: not copied, and named", has(notes.differs, /no such part: a swing bed/));
    const bench = (d.extras.builtIns ?? [])[0];
    const stair = d.stairs[0];
    check("a bench longer than its edge, where the stair is: shortened and slid clear of the stair's top", (d.extras.builtIns ?? []).length === 1 && bench.lengthFt <= 15.5 && (bench.atFt + bench.lengthFt / 2 <= stair.atFt - stair.widthFt / 2 - 3 || bench.atFt - bench.lengthFt / 2 >= stair.atFt + stair.widthFt / 2 + 3) && has(notes.assumed, /clear of the stair's top/), { bench, stair: [stair.atFt, stair.widthFt] });
    const crowded = build(read({ stairs: [{ side: "front", along: 0.5, widthFt: 4, steps: 4, shape: "straight", from: "upper", certainty: "seen" }], features: [{ kind: "kitchen", side: "front", along: 0.5, lengthFt: 8, name: "an outdoor kitchen" }] }), sizes(10, 10, 30));
    check("no room beside the stair for it: left out, and said", !(crowded.design.extras.builtIns ?? []).length && has(crowded.notes.differs, /no room for it beside the stairs.*outdoor kitchen/), crowded.notes.differs);
    check("hardwood boards: the studio's hardwood", d.decking.product === "ipe-54");
    check("what else the model noticed goes with what was seen, not with the differences", has(notes.seen, /fascia is painted black/) && !has(notes.differs, /fascia/));
    const diag = build(read({ decking: { direction: "diagonal", breakers: 1 } }), sizes(16, 12, 30));
    check("a divider board on diagonal boards: not drawn, and said", diag.design.decking.pattern === "diagonal" && !diag.design.decking.breakers && has(diag.notes.differs, /divider board/));
    const straight = build(read({ decking: { direction: "along-house", breakers: 1 } }), sizes(16, 12, 30)).design;
    check("…on straight boards: a breaker board", straight.decking.breakers === 1);
    const tiny = build(read({ features: [{ kind: "hot-tub", side: "front", along: 0.5, lengthFt: 0, name: "hot tub" }] }), sizes(6, 5, 30));
    check("a hot tub that does not fit the deck: left out, and said", !tiny.design.spa.on && has(tiny.notes.differs, /hot tub.*does not fit/));
    const cover = build(read({ roof: { kind: "gable" } }), sizes(16, 12, 30)).design;
    check("a gable roof over the deck: a covered deck with a gable", cover.structure === "covered-deck" && cover.roof.kind === "gable");
    check("…and a pergola: a pergola on the deck", build(read({ roof: { kind: "pergola" } }), sizes(16, 12, 30)).design.structure === "pergola");
    // The conversion makes no conflict of its own; what the code asks of the PHOTO'S deck is the studio's own check, with
    // its own fix (a 5-riser stair with no railing in the photo asks for a handrail), shown in the review.
    const fails = (x: DeckDesign) => deckChecks(priceDeck(x, {}).structure).filter((c) => c.level === "fail");
    check("the conversion makes no conflict of its own (nothing built across a stair)", !fails(d).some((c) => /builtin|spa|lower/.test(c.id)), fails(d).map((c) => c.id));
    check("what the code asks of the photo's deck is the studio's own check, with its fix: the handrail on 5 risers", fails(d).length === 1 && /handrail/.test(fails(d)[0].id) && !!fails(d)[0].fix, fails(d).map((c) => c.id));
    check("the covered deck passes the code checks", fails(cover).length === 0, fails(cover).map((c) => c.id));
  }

  console.log("── 7b. the owner's first real photo (2026-11-21): parts, a pergola over part, a hot tub at the left, a stain, the house");
  {
    // Shaped on what Claude read off it: a long deck, the dining end standing out farther with its right corner cut,
    // a pergola over that end, box steps round the hot-tub end, a railed stair, lattice, a 2-storey grey house.
    const r = read({
      summary: "A cedar-toned deck: a hot-tub end on the left with box steps, a dining end on the right under a pergola.",
      shape: { kind: "other", other: "two sections side by side", sections: [{ from: 0, to: 0.55, depthShare: 0.75, clipLeft: false, clipRight: false }, { from: 0.55, to: 1, depthShare: 1, clipLeft: false, clipRight: true }] },
      levels: { count: 2, lower: "side", widthShare: 0.5, depthShare: 1, align: "left", stepsDown: 2 },
      decking: { material: "wood", hex: "#b5804f", colorName: "warm cedar brown", direction: "along-house" },
      railing: { present: "yes", system: "wood", infill: "balusters", balusters: "round", hex: "#b5804f", drinkCap: true, where: "part" },
      stairs: [
        { side: "front", along: 0.25, widthFt: 14, steps: 4, shape: "wrap-around", from: "lower", certainty: "partly" },
        { side: "front", along: 0.5, widthFt: 4, steps: 4, shape: "straight", from: "upper", certainty: "seen" },
        { side: "right", along: 0.6, widthFt: 6, steps: 4, shape: "straight", from: "upper", certainty: "partly" },
      ],
      roof: { kind: "pergola", from: 0.6, to: 1, depthShare: 0.9 },
      skirt: "lattice",
      features: [
        { kind: "hot-tub", side: "left", along: 0.6, lengthFt: 7, name: "hot tub" },
        { kind: "privacy-screen", side: "left", along: 0.3, lengthFt: 6, name: "lattice privacy screen" },
        { kind: "planter", side: "front", along: 0.1, lengthFt: 2, name: "planter at the steps" },
      ],
      house: { seen: "yes", storeys: 2, roof: "gable-side", sidingHex: "#8e9297", roofHex: "#4a4a4c" },
    });
    const { design: d, notes } = build(r, sizes(36, 16, 30, { width: "estimate", depth: "estimate", height: "estimate" }));
    const front = d.shape.kind === "wall" ? d.shape.front ?? [] : [];
    check("the front in two parts as the photo has it: the left part shallower, the right part the deepest with its right corner cut", d.shape.kind === "wall" && front.length === 2 && front[0].yFt === 12 && front[1].yFt === 16 && Math.abs(front[0].x1Ft - 20) <= 0.5 && (front[1].clipRightFt ?? 0) > 0 && !front[0].clipLeftFt, d.shape);
    check("the pergola over the dining end only: about 14 ft along, about 14 ft out, to the right of the middle", d.structure === "pergola" && d.roof.plan.shape === "rect" && Math.abs(d.roof.plan.widthFt - 14.5) <= 0.5 && Math.abs(d.roof.plan.depthFt - 14.5) <= 0.5 && d.roof.plan.offsetFt > 8 && d.roof.attach === "free", d.roof.plan);
    check("the hot tub's spot at the left end", d.spa.on && d.spa.align === "left");
    check("the boards in the photo's own stain, named", d.decking.ownColor?.hex === "#b5804f" && /cedar/i.test(d.decking.ownColor.name));
    check("round black balusters in a wood rail with its cap", d.rail.type === "treated" && d.rail.baluster === "round" && d.rail.cap === true);
    check("the box steps along the left part: a flight as wide as the studio builds, on that part — and said", d.stairs.some((s) => !s.wrap && s.widthFt === 12 && s.atFt < 20) && has(notes.differs, /Box steps along part of the deck/), d.stairs.map((s) => [s.side, s.atFt, s.widthFt, s.wrap]));
    check("…a privacy screen seen along the left side keeps its place: no flight inferred down that side", !d.stairs.some((s) => s.side === "left"), d.stairs.map((s) => [s.side, s.atFt, s.widthFt]));
    const open = build(read({ ...r, features: r.features.filter((f) => f.kind !== "privacy-screen") } as Over), sizes(36, 16, 30)).design;
    check("…with nothing there, box steps that wrap the left end get a flight down the left side too", open.stairs.some((s) => s.side === "left" && s.widthFt >= 8), open.stairs.map((s) => [s.side, s.atFt, s.widthFt]));
    check("no stair stands in a pergola post's way (the studio's own fix slid it clear)", !deckChecks(priceDeck(d, {}).structure).some((c) => /^roof-post-stair/.test(c.id) && c.level === "fail"));
    check("the lattice skirt, the privacy screen, the planter", d.extras.skirt === "lattice" && (d.extras.builtIns ?? []).some((b) => b.kind === "screen") && (d.extras.builtIns ?? []).some((b) => b.kind === "planter"));
    check("the house as the photo shows it: two storeys, a gable roof, grey", d.house.storeys === 2 && d.house.roof === "gable" && d.house.siding === "#8e9297" && d.house.roofColour === "#4a4a4c", d.house);
    check("one height (the lower part beside the rest) and railing on only part of it: both said", has(notes.differs, /one height/) && has(notes.differs, /railing on only part/));
    const fails = deckChecks(priceDeck(d, {}).structure).filter((c) => c.level === "fail");
    check("the studio's code checks pass on it", fails.length === 0, fails.map((c) => c.id));
    const own = applyDeckPatch(base, { house: { storeys: 1, siding: "cream", locked: true } });
    const kept = build(r, sizes(36, 16, 30), own).design;
    check("a house the contractor already locked or built from its own photo is kept, not redrawn", kept.house.storeys === 1 && kept.house.siding === "cream");
    const whole = build(read({ roof: { kind: "pergola" } }), sizes(16, 12, 30)).design;
    check("a pergola over all of it: the studio's own, following the deck", whole.structure === "pergola" && whole.roof.plan.shape === base.roof.plan.shape);
    const same = build(read({ decking: { material: "wood", hex: "#a58a5c" } }), sizes(16, 12, 30)).design;
    check("a wood board the photo shows in the board's own tone: no colour of its own", same.decking.ownColor === null);
  }

  console.log("── 8. saved and opened again");
  {
    const r = read({ railing: { present: "yes", system: "aluminum" }, stairs: [{ side: "left", along: 0.5, widthFt: 4, steps: 4, shape: "straight", from: "upper", certainty: "seen" }] });
    const d = photoDeckDesign(base, r, sizes(16, 12, 30, { width: "note", depth: "estimate", height: "typed" }), { settle, photo: { url: "local:deck-photos/org1/abc.jpg", w: 1200, h: 900 }, ask: "Make it 16 feet wide.", by: "claude-opus-5-5", at: 1763680000000 }).design;
    const back = normalizeDeckDesign(JSON.parse(JSON.stringify(d)));
    check("a draft read back: the same deck, its photo, its reading, its sizes, its notes", JSON.stringify(back) === JSON.stringify(d), "differs after a round trip");
    check("the reference photo and the note are kept", back.fromPhoto?.url === "local:deck-photos/org1/abc.jpg" && back.fromPhoto.ask === "Make it 16 feet wide." && back.fromPhoto.sizes.from.depth === "estimate");
    const scene = deckScene(buildStructure(back, {}));
    const payload = deckConvertSchema.safeParse({ title: "Deck", assumptions: [], lines: priceDeck(back, {}).lines.map((l) => ({ name: l.name, quantity: l.quantity, unit: l.unit, materialCost: l.materialCost, laborCost: l.laborCost })), plan: { design: back, scene } });
    check("a proposal takes it as it takes any deck", payload.success && !!payload.data.plan?.design.fromPhoto, payload.success ? "" : payload.error.issues[0]);
    const plan = parseDeckPlan({ design: back, scene, address: null });
    check("…and the deck opens again from the proposal, photo and all", !!plan && JSON.stringify(plan.design) === JSON.stringify(back));
    check("a deck drawn by hand has nothing of it", !("fromPhoto" in normalizeDeckDesign(JSON.parse(JSON.stringify(base)))));
    const foreign = ownReferencePhoto({ ...back, fromPhoto: { ...back.fromPhoto!, url: "local:deck-photos/other-org/x.jpg" } }, "org1");
    check("another shop's picture address is dropped when saved (the reading and the deck stay)", foreign.fromPhoto?.url === "" && foreign.fromPhoto.read.subject.kind === "deck" && ownReferencePhoto(back, "org1").fromPhoto?.url === back.fromPhoto?.url);
    check("the client's copy has no photo, no reading, no notes", !("fromPhoto" in clientCopyOf(back)) && !("fromPhoto" in forTheClient(back, () => true)));
    const merged = mergeClientDesign(back, { ...clientCopyOf(back), heightIn: 24 });
    check("a design that comes back from the client keeps the contractor's reference", JSON.stringify(merged.fromPhoto) === JSON.stringify(back.fromPhoto) && merged.heightIn === 24);
    check("a broken record of it reads back as nothing, never a crash", normalizeFromPhoto({ read: { subject: "x" } }) === null && normalizeFromPhoto({ read: answer(), sizes: { widthFt: 0 } }) === null && normalizeDeckDesign({ ...d, fromPhoto: 42 }).fromPhoto === undefined);
    check("a picture address that is not the shop's private store is not kept", normalizeFromPhoto({ ...d.fromPhoto, url: "x".repeat(700) })?.url === "");
  }

  console.log("── 9. sizes changed by hand: the estimate follows");
  {
    const { design: d } = build(read({ railing: { present: "yes", system: "composite" }, stairs: [{ side: "front", along: 0.5, widthFt: 4, steps: 5, shape: "straight", from: "upper", certainty: "seen" }] }), sizes(16, 12, 36, { width: "estimate", depth: "estimate", height: "estimate" }));
    const a = priceDeck(d, {});
    const wider = patchDesign(d, { shape: { ...d.shape, widthFt: 20 } }, settle);
    const b = priceDeck(wider, {});
    check("4 ft wider: more area, more boards, more railing, a higher price", b.areaSqFt === 240 && a.areaSqFt === 192 && b.subtotal > a.subtotal && b.railFt > a.railFt, { a: [a.areaSqFt, Math.round(a.subtotal), a.railFt], b: [b.areaSqFt, Math.round(b.subtotal), b.railFt] });
    const higher = patchDesign(d, { heightIn: 60 }, settle);
    const c = priceDeck(higher, {});
    check("higher: more stair treads and a higher price", c.stairSteps > a.stairSteps && c.subtotal > a.subtotal, { a: a.stairSteps, c: c.stairSteps });
    // (Boards run along the house: a wider deck takes longer boards, a deeper one more rows of them.)
    const boardsLine = (p: typeof a) => p.bom.filter((l) => l.step === "decking" && !/screw|clip|fasten|plug/i.test(l.label)).reduce((n, l) => n + l.qty, 0);
    const deeper = priceDeck(patchDesign(d, { shape: { ...d.shape, depthFt: 16 } }, settle), {});
    check("the material list is counted from the deck as it stands, never from the photo: 4 ft deeper, more boards", boardsLine(deeper) > boardsLine(a) && deeper.subtotal > a.subtotal, { a: boardsLine(a), deeper: boardsLine(deeper) });
    check("the width typed: that estimate is gone, the others stay", estimateLines(wider).length === 2 && !has(estimateLines(wider), /^Width/));
    check("the edited deck is still the photo's (its reference kept)", !!wider.fromPhoto && wider.fromPhoto.read.subject.kind === "deck");
    check("not confirmed until its contractor says so; confirmed, it is", photoDeckUnconfirmed(d) && !photoDeckUnconfirmed(applyDeckPatch(d, { fromPhoto: { ...d.fromPhoto!, confirmed: true } })) && !photoDeckUnconfirmed(base));
  }

  console.log("── 10. failures: the picture, the model's answer, the service");
  {
    check("a reading with no subject or shape is no reading", parsePhotoDeckRead(null) === null && parsePhotoDeckRead("x") === null && parsePhotoDeckRead({ subject: { kind: "boat" }, shape: { kind: "rectangle" } }) === null && parsePhotoDeckRead({ subject: { kind: "deck" } }) === null);
    const odd = parsePhotoDeckRead({ ...answer(), size: { statedWidthFt: 5000, estHeightIn: -3, heightClass: "sky-high" }, decking: { material: "gold", hex: "red", border: 9 }, stairs: Array.from({ length: 20 }, () => ({ side: "up", along: 7, widthFt: 99, steps: -1, shape: "spiral" })), seen: Array.from({ length: 40 }, (_, i) => `line ${i}`), confidence: 9 })!;
    check("out-of-range numbers and unknown words are brought inside or dropped", odd.size.statedWidthFt === 0 && odd.size.estHeightIn === 0 && odd.size.heightClass === "unknown" && odd.decking.material === "unknown" && odd.decking.hex === "" && odd.decking.border === 2 && odd.stairs.length === PD_LIMITS.stairs && odd.stairs[0].side === "unknown" && odd.stairs[0].along === 1 && odd.stairs[0].widthFt === 0 && odd.stairs[0].shape === "straight" && odd.seen.length === PD_LIMITS.lines && odd.confidence === 1, odd.size);
    check("a picture with no deck in it is refused in words; a doubtful one is read", !!refusedPhotoDeck(read({ subject: { kind: "not-a-deck", confidence: 0.9 } })) && !refusedPhotoDeck(read({ subject: { kind: "not-a-deck", confidence: 0.3 } })) && !refusedPhotoDeck(read({ subject: { kind: "patio" } })));
    check("a patio is built as a ground deck of its outline, and said", has(build(read({ subject: { kind: "patio" } }), sizes(12, 12, 6)).notes.differs, /patio of stone or concrete/));
    const bytes = (...b: number[]) => Uint8Array.from(b);
    check("a file is judged by its own first bytes: JPEG, PNG, WebP — not a PDF, an SVG, a page called .jpg", sniffImage(bytes(0xff, 0xd8, 0xff, 0xe0)) === "image/jpeg" && sniffImage(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) === "image/png" && sniffImage(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50)) === "image/webp" && sniffImage(new TextEncoder().encode("%PDF-1.7")) === null && sniffImage(new TextEncoder().encode("<svg onload=alert(1)>")) === null && sniffImage(new TextEncoder().encode("<html>")) === null);
    check("picked in the browser: JPG, PNG, WEBP up to 25 MB; HEIC, GIF, empty and huge files refused in words", refusedPick({ name: "d.jpg", type: "image/jpeg", size: 3e6 }) === null && refusedPick({ name: "d.webp", type: "", size: 1e6 }) === null && /HEIC/.test(refusedPick({ name: "IMG_1.HEIC", type: "image/heic", size: 2e6 }) ?? "") && /JPG, PNG or WEBP/.test(refusedPick({ name: "d.gif", type: "image/gif", size: 1e6 }) ?? "") && /empty/.test(refusedPick({ name: "d.png", type: "image/png", size: 0 }) ?? "") && /25 MB/.test(refusedPick({ name: "d.png", type: "image/png", size: 30e6 }) ?? ""));
    check("the note is one paragraph, no longer than the box", cleanAsk(`a\n\n${"b".repeat(900)}`).length === PD_LIMITS.ask && !/\n/.test(cleanAsk("a\nb")));
    const wrong = photoDeckSchema.safeParse({ ...answer(), railing: { ...(answer().railing as object), system: "bamboo" } }, { reportInput: true });
    check("an answer outside the schema: what was wrong, in words the model can act on", !wrong.success && /railing\.system: .*got "bamboo"/.test(photoDeckIssues(wrong.error)), wrong.success ? "" : photoDeckIssues(wrong.error));
    check("the schema takes every reading the model writes as asked", photoDeckSchema.safeParse(answer()).success && (photoDeckJsonSchema() as { properties?: object }).properties !== undefined);
    check("a word written in two pairs of quotes is read as the word", JSON.stringify(unquote({ skirt: '"unknown"', seen: ['"x"', "plain"], n: 1 })) === JSON.stringify({ skirt: "unknown", seen: ["x", "plain"], n: 1 }) && unquote('"') === '"');

    // THE READ, against a stand-in for Anthropic's API on this machine: what it answers is set per test.
    let plan: Array<(body: Record<string, unknown>) => { status: number; sse?: unknown[]; json?: unknown }> = [];
    const seenBodies: Array<Record<string, unknown>> = [];
    // (The same stand-in answers as OpenAI's API too: which models the key's project has, and one structured response.)
    const openaiMissing = new Set<string>();
    const openaiBodies: Array<Record<string, unknown>> = [];
    let openaiAnswer: unknown = null;
    const server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        const model = /\/models\/([^/?]+)/.exec(req.url ?? "")?.[1];
        if (req.method === "GET" && model) {
          const gone = openaiMissing.has(decodeURIComponent(model));
          res.writeHead(gone ? 404 : 200, { "content-type": "application/json" });
          res.end(JSON.stringify(gone ? { error: { message: "no such model", type: "invalid_request_error", code: "model_not_found" } } : { id: model, object: "model", created: 0, owned_by: "openai" }));
          return;
        }
        if (/\/responses$/.test(req.url ?? "")) {
          const sent = JSON.parse(raw || "{}") as Record<string, unknown>;
          openaiBodies.push(sent);
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ id: "resp_1", object: "response", created_at: 0, status: "completed", model: sent.model, output: [{ id: "msg_1", type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: JSON.stringify(openaiAnswer), annotations: [] }] }], usage: { input_tokens: 10, output_tokens: 10, total_tokens: 20 } }));
          return;
        }
        const body = JSON.parse(raw || "{}") as Record<string, unknown>;
        seenBodies.push(body);
        const step = plan.shift();
        const out = step ? step(body) : { status: 500, json: { type: "error", error: { type: "api_error", message: "no plan" } } };
        if (out.sse) {
          res.writeHead(200, { "content-type": "text/event-stream" });
          for (const ev of out.sse) res.write(`event: ${(ev as { type: string }).type}\ndata: ${JSON.stringify(ev)}\n\n`);
          res.end();
        } else {
          res.writeHead(out.status, { "content-type": "application/json", "retry-after-ms": "10" });
          res.end(JSON.stringify(out.json));
        }
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    process.env.ANTHROPIC_API_KEY = "stand-in";
    delete process.env.OPENAI_API_KEY;
    delete process.env.DECK_PHOTO_AI;
    const toolAnswer = (input: unknown, stop = "tool_use") => () => ({
      status: 200,
      sse: [
        { type: "message_start", message: { id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-5", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1500, output_tokens: 1 } } },
        { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "toolu_1", name: "record_deck_reading", input: {} } },
        { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify(input) } },
        { type: "content_block_stop", index: 0 },
        { type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 900 } },
        { type: "message_stop" },
      ],
    });
    const textAnswer = (text: string, stop = "end_turn") => () => ({
      status: 200,
      sse: [
        { type: "message_start", message: { id: "msg_2", type: "message", role: "assistant", model: "claude-opus-5-5", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1500, output_tokens: 1 } } },
        { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
        { type: "content_block_stop", index: 0 },
        { type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 20 } },
        { type: "message_stop" },
      ],
    });
    const busy = () => ({ status: 529, json: { type: "error", error: { type: "overloaded_error", message: "Overloaded" } } });
    const { readDeckFromPhotoImage } = await import("../../../src/lib/deck/photoDeckServer");
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 7)]);
    const form = (over: { file?: File | string; w?: string; h?: string; ask?: string } = {}) => {
      const f = new FormData();
      f.set("file", over.file ?? new File([jpeg], "deck.jpg", { type: "image/jpeg" }));
      f.set("w", over.w ?? "1600");
      f.set("h", over.h ?? "1200");
      f.set("ask", over.ask ?? "Make it 16 feet wide");
      return f;
    };
    // (an empty organization: nothing is written to a spend meter from a check)
    const ask = (f: FormData) => readDeckFromPhotoImage(f, { organizationId: "" });

    plan = [toolAnswer(answer({ size: { statedWidthFt: 16 } }))];
    let r = await ask(form());
    const sent = seenBodies.at(-1) as { messages: Array<{ content: Array<{ type: string; source?: { media_type: string; data: string }; text?: string }> }>; tools: Array<{ name: string; strict?: boolean }>; output_config: { effort: string } };
    check("the read: the picture sent as bytes, the note with it, the tool to record with — and the reading back, read by Claude", r.ok && r.fallback === null && r.read.size.statedWidthFt === 16 && r.by === "claude-opus-5-5" && sent.messages[0].content[0].source?.media_type === "image/jpeg" && sent.messages[0].content[0].source.data === jpeg.toString("base64") && /Make it 16 feet wide/.test(sent.messages[0].content[1].text ?? "") && sent.tools[0].name === "record_deck_reading" && !sent.tools[0].strict && sent.output_config.effort === "medium", r);

    plan = [toolAnswer({ ...answer(), railing: { ...(answer().railing as object), system: "bamboo" } }), toolAnswer(answer({ summary: "corrected" }))];
    seenBodies.length = 0;
    r = await ask(form());
    const second = seenBodies[1] as { messages: Array<{ role: string; content: unknown }> } | undefined;
    const fed = JSON.stringify(second?.messages.at(-1) ?? "");
    check("an answer outside the schema is sent back once with what was wrong; the corrected one is used", r.ok && r.read.summary === "corrected" && seenBodies.length === 2 && /tool_result/.test(fed) && /is_error/.test(fed) && /railing\.system/.test(fed), fed.slice(0, 200));

    plan = [toolAnswer({ junk: true }), toolAnswer({ junk: true })];
    r = await ask(form());
    check("wrong twice: \"could not be read\", nothing built", !r.ok && r.reason === "unreadable" && /could not be read/.test(r.error), r);

    plan = [textAnswer("I think it is a nice deck."), toolAnswer(answer())];
    seenBodies.length = 0;
    r = await ask(form());
    check("no tool call at all: asked once more to record it, and that answer is used", r.ok && seenBodies.length === 2 && /Record the reading with the record_deck_reading tool now/.test(JSON.stringify(seenBodies[1])));

    plan = [textAnswer("", "refusal")];
    r = await ask(form());
    check("declined by the model: said, nothing built", !r.ok && /would not read that picture/.test(r.error), r);

    plan = [toolAnswer({ subject: { kind: "deck" } }, "max_tokens")];
    r = await ask(form());
    check("an answer cut off: never half a reading", !r.ok && r.reason === "unreadable", r);

    plan = [busy, busy];
    r = await ask(form());
    check("the service busy (after its one retry): \"busy, try again\"", !r.ok && r.reason === "busy" && /busy/.test(r.error), r);

    plan = [busy, toolAnswer(answer())];
    r = await ask(form());
    check("busy once, then answered: the reading", r.ok);

    plan = [toolAnswer(answer({ subject: { kind: "not-a-deck", confidence: 0.95 } }))];
    r = await ask(form());
    check("no deck in the picture: refused in words, nothing built", !r.ok && r.reason === "not-a-deck" && /can't find a deck/.test(r.error), r);

    plan = [];
    const refusedFiles: Array<[string, FormData]> = [
      ["a PDF renamed deck.jpg", form({ file: new File([Buffer.from("%PDF-1.7 ...")], "deck.jpg", { type: "image/jpeg" }) })],
      ["an SVG", form({ file: new File([Buffer.from("<svg onload=alert(1)>")], "deck.svg", { type: "image/svg+xml" }) })],
      ["no file", form({ file: "not a file" })],
      ["an empty file", form({ file: new File([], "deck.jpg", { type: "image/jpeg" }) })],
      ["too big for the server", form({ file: new File([Buffer.concat([jpeg, Buffer.alloc(7 * 1024 * 1024)])], "deck.jpg", { type: "image/jpeg" }) })],
      ["a size that is not a picture's", form({ w: "0", h: "abc" })],
    ];
    const before = seenBodies.length;
    for (const [what, f] of refusedFiles) {
      const res = await ask(f);
      check(`refused before anything is sent: ${what}`, !res.ok && res.reason === "picture", res);
    }
    check("…and none of them reached the model", seenBodies.length === before);

    delete process.env.ANTHROPIC_API_KEY;
    r = await ask(form());
    check("no AI key on the server: said, nothing to try again", !r.ok && r.reason === "no-key" && r.configured === false, r);

    // WHICH MODEL READ IT (2026-11-22 — production had no Anthropic key: OpenAI's cheapest model read the owner's decks, and nothing said so).
    check("a deck says when it was not Claude that read it — and says nothing when it was, or when it is not known", readByClaude("claude-opus-5-5") && !readByClaude("gpt-6-luna") && readerCaution("claude-opus-5-5") === null && readerCaution("") === null && /Read by gpt-6-luna, not Claude/.test(readerCaution("gpt-6-luna") ?? ""));
    process.env.OPENAI_API_KEY = "stand-in";
    process.env.OPENAI_BASE_URL = `${process.env.ANTHROPIC_BASE_URL}/v1`;
    delete process.env.OPENAI_DECK_PHOTO_MODEL;
    delete process.env.OPENAI_DECK_PHOTO_EFFORT;
    openaiAnswer = answer({ summary: "read by the other one" });
    r = await ask(form());
    const oa = openaiBodies.at(-1) as { model: string; reasoning?: { effort: string }; input: Array<{ content: Array<{ type: string; image_url?: string }> | string }>; text: { format: { type: string; strict?: boolean } } } | undefined;
    const img = Array.isArray(oa?.input[1]?.content) ? oa?.input[1].content.find((c) => c.type === "input_image") : undefined;
    check("no Claude key on the server: OpenAI reads it — its larger model, thinking hard, held to the schema — and the reading SAYS so", r.ok && r.read.summary === "read by the other one" && r.by === "gpt-6.1-sol" && r.fallback?.why === "no-claude-key" && /Claude key is not set on this server \(ANTHROPIC_API_KEY/.test(r.fallback.words) && /gpt-6\.1-sol/.test(r.fallback.words) && oa?.model === "gpt-6.1-sol" && oa.reasoning?.effort === "high" && /^data:image\/jpeg;base64,/.test(img?.image_url ?? "") && oa.text.format.type === "json_schema" && oa.text.format.strict === true, r.ok ? { by: r.by, fallback: r.fallback, model: oa?.model, effort: oa?.reasoning } : r);

    // (Whether a model is the project's is asked once and remembered: a model named in the environment that it has not
    // got is passed over for the next in line.)
    openaiMissing.add("gpt-9-none");
    process.env.OPENAI_DECK_PHOTO_MODEL = "gpt-9-none";
    r = await ask(form());
    check("a model the key's project does not have is passed over for the next one", r.ok && r.by === "gpt-6.1-sol" && (openaiBodies.at(-1) as { model?: string }).model === "gpt-6.1-sol", r.ok ? r.by : r);
    delete process.env.OPENAI_DECK_PHOTO_MODEL;

    process.env.ANTHROPIC_API_KEY = "stand-in";
    plan = [() => ({ status: 401, json: { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } } })];
    r = await ask(form());
    check("Claude's key refused: OpenAI reads it, and the reading says Claude failed and why", r.ok && r.fallback?.why === "claude-failed" && /Anthropic key on the server was not accepted/.test(r.fallback.words), r.ok ? r.fallback : r);
    plan = [toolAnswer(answer())];
    r = await ask(form());
    check("…and with Claude answering again, nothing is said", r.ok && r.fallback === null && r.by === "claude-opus-5-5");
    server.close();
  }

  console.log("── 12. the outline traced from above (owner 2026-11-22: count the walls, the jogs, the angles)");
  {
    const e = (heading: number, length: number, kind: PdEdge["kind"] = "rail", seen: PdEdge["seen"] = "seen"): PdEdge => ({ heading, length, kind, seen });
    check("a heading is put on the studio's eight ways, and how far off it was is known", snapHeading(312).snapped === 315 && snapHeading(312).off === 3 && snapHeading(-45).snapped === 315 && snapHeading(60).off === 15);
    const rect = outlineParts([e(90, 12), e(0, 16), e(270, 12)], 16, 12)!;
    check("a plain rectangle: one part, no cut, nothing said", rect.parts.length === 1 && !rect.parts[0].clipLeftFt && !rect.parts[0].clipRightFt && rect.differs.length === 0 && rect.edges === 3);
    // The owner's photo: left side out, the deep part's front, a 45° run back, the shallower part's front (the stair), the right side back.
    const jog = outlineParts([e(90, 12), e(0, 8), e(315, 3), e(0, 6, "stairs"), e(270, 9.9)], 20, 14)!;
    check("a front that angles back at 45°: two parts, the deep one's right corner cut by the drop, the shallower one starting where the cut ends", jog.parts.length === 2 && jog.parts[0].yFt === 14 && (jog.parts[0].clipRightFt ?? 0) >= 2 && Math.abs(jog.parts[0].yFt - (jog.parts[0].clipRightFt ?? 0) - jog.parts[1].yFt) <= 0.5 && jog.parts[0].x1Ft === jog.parts[1].x0Ft && jog.parts[1].x1Ft === 20 && jog.angled === 1, jog.parts);
    const corner = outlineParts([e(90, 9), e(45, 4.2), e(0, 12), e(270, 12)], 16, 12)!;
    check("the deck's own front-left corner cut at 45°: one part, its left corner cut", corner.parts.length === 1 && (corner.parts[0].clipLeftFt ?? 0) >= 2.5 && corner.parts[0].x0Ft === 0, corner.parts);
    const both = outlineParts([e(90, 9), e(45, 4.2), e(0, 10), e(315, 4.2), e(270, 9)], 18, 12)!;
    check("both front corners cut: one part, both corners", both.parts.length === 1 && (both.parts[0].clipLeftFt ?? 0) > 0 && (both.parts[0].clipRightFt ?? 0) > 0, both.parts);
    const step = outlineParts([e(90, 12), e(0, 8), e(270, 4), e(0, 8), e(270, 8)], 16, 12)!;
    check("a square step in the front: two parts at their depths, no cut", step.parts.length === 2 && step.parts[0].yFt === 12 && step.parts[1].yFt === 8 && !step.parts[0].clipRightFt && step.steps === 1, step.parts);
    const bay = outlineParts([e(90, 8), e(0, 5), e(90, 4), e(0, 6), e(270, 4), e(0, 5), e(270, 8)], 16, 12)!;
    check("a bay out of the middle: three parts, the middle deepest", bay.parts.length === 3 && bay.parts[1].yFt === 12 && bay.parts[0].yFt === 8 && bay.parts[2].yFt === 8, bay.parts);
    const sixty = outlineParts([e(90, 12), e(0, 8), e(300, 4), e(0, 6), e(270, 8.5)], 20, 14)!;
    check("an edge at an angle the studio does not draw (60° on the plan): drawn at the nearest, and said with its angle", !!sixty && sixty.differs.some((d) => /angle the studio does not draw \(300°/.test(d)), sixty?.differs);
    const slant = outlineParts([e(45, 10), e(0, 12), e(270, 7)], 16, 10)!;
    check("a side that leaves the house at an angle: drawn square, and said", !!slant && slant.differs.some((d) => /left side leaves the house at an angle/.test(d)));
    check("a U, or an edge back along the house the way it came: no front in parts (the sections are used)", outlineParts([e(90, 12), e(0, 8), e(270, 6), e(180, 4), e(270, 6)], 16, 12) === null);
    check("too short a trace, or no side out from the house: none", outlineParts([e(0, 10), e(270, 10)], 16, 12) === null && outlineParts([e(0, 10), e(0, 4), e(270, 10)], 16, 12) === null);
    check("a trace read back: junk dropped, headings kept in 0–360, a hidden edge carried on is said so", parseOutline([{ heading: -45, length: 3, kind: "rail", seen: "inferred" }, { heading: "x", length: 2 }, { heading: 90, length: 0 }, null]).length === 1 && parseOutline([{ heading: -45, length: 3 }])[0].heading === 315);

    // The trace wins over the sections, and a reading that has both builds the trace.
    const r = read({ shape: { kind: "other", other: "angled front", sections: [{ from: 0, to: 0.4, depthShare: 1, clipLeft: false, clipRight: false }, { from: 0.4, to: 1, depthShare: 0.6, clipLeft: false, clipRight: false }], outline: [e(90, 12), e(0, 8), e(315, 3), e(0, 6, "stairs"), e(270, 9.9)] }, railing: { present: "yes", system: "wood", balusters: "round" }, stairs: [{ side: "front", along: 0.9, widthFt: 4, steps: 5, shape: "straight", from: "upper", certainty: "seen" }] });
    const { design: d, notes } = build(r, sizes(20, 14, 36));
    const front = d.shape.kind === "wall" ? d.shape.front ?? [] : [];
    check("built from the trace: the deep part's corner cut at 45° back to the shallower part — not the square notch the sections said", front.length === 2 && (front[0].clipRightFt ?? 0) >= 2 && front[1].yFt < front[0].yFt && has(notes.assumed, /traced from the photo, edge by edge \(5 edges\)/) && !has(notes.differs, /rectangle it fits in/), { front, assumed: notes.assumed.filter((a) => /traced/.test(a)), differs: notes.differs });
    check("…the stair on the shallower part, and every code check passes", d.stairs[0].atFt > front[0].x1Ft - 1 && deckChecks(priceDeck(d, {}).structure).every((c) => c.level !== "fail"), deckChecks(priceDeck(d, {}).structure).filter((c) => c.level === "fail").map((c) => c.id));
    const hidden = build(read({ shape: { kind: "other", outline: [e(90, 12, "rail", "inferred"), e(0, 8), e(315, 3), e(0, 6), e(270, 9.9)] } }), sizes(20, 14, 36));
    check("an edge carried on to a railing piece where the deck is hidden: built, and said", has(hidden.notes.assumed, /carried on to a railing piece/));
    const flat = build(read({ shape: { kind: "rectangle", outline: [e(90, 12), e(0, 16), e(270, 12)] } }), sizes(16, 12, 36)).design;
    check("a trace of a plain rectangle leaves the studio's own rectangle", flat.shape.kind === "rect");
  }

  console.log("── 11. the manual workflow is as it was");
  {
    const s = DECK_SAMPLES[0];
    const a = sampleDesign(s, base);
    check("a sample deck is applied as before, with nothing of a photo", !("fromPhoto" in a) && a.shape.widthFt === 16);
    check("the default deck reads back exactly as it was", JSON.stringify(normalizeDeckDesign(JSON.parse(JSON.stringify(base)))) === JSON.stringify(base));
    const fromPhoto = build(read(), sizes(16, 12, 36)).design;
    const sampled = applyDeckPatch(applyDeckPatch(fromPhoto, s.patch), { fromPhoto: undefined });
    check("a sample laid over a photo's deck is the sample's deck (the reference goes)", !sampled.fromPhoto);
    check("a hand edit of a photo's deck goes through the same door as any other", patchDesign(fromPhoto, { heightIn: 40 }, settle).heightIn === 40 && priced(patchDesign(fromPhoto, { heightIn: 40 }, settle)).checks.fail === 0);
    check("the deck the photo was built over is never changed", JSON.stringify(base) === JSON.stringify(defaultDeckDesign({ state: "WA" })));
  }

  console.log(bad ? `\n${bad} FAILED` : "\nall ok");
  process.exit(bad ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
