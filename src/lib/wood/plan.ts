// WOOD STUDIO · ONE PLAN FROM ONE DESIGN (2026-11-20). Runs every engine in order — the parts, the joints, the cut
// list on the shop's boards, the build steps on its tools, the schedule over its people, the cost and the margin,
// the checks — so every number on the page comes from the same design at the same moment. Change the design and the
// whole plan is computed again (in the browser, in a few milliseconds). Also: three concepts from a brief, and the
// changes that would improve the margin, each worked out by running the whole plan again. Pure.

import { buildModel, type Model } from "./geometry";
import { chooseJoints, type Joint } from "./joinery";
import { planCuts, type CutPlan } from "./cutlist";
import { planSteps, planReady, type Step } from "./operations";
import { schedule, type Schedule } from "./schedule";
import { costJob, type Money } from "./money";
import { runChecks, type Check } from "./checks";
import type { ShopProfile } from "./machines";
import type { Inventory } from "./inventory";
import { cleanDesign, newDesign, defaultBoard, type WoodDesign } from "./design";
import { readBrief, sizeForSeats, type Brief } from "./brief";
import { designFromBrief, featureWords } from "./describe";
import { freeQty } from "./inventory";
import { refPricePerBf, speciesName, speciesOf } from "./species";
import { money, roundTo } from "./units";

export type ProjectPlan = {
  design: WoodDesign;
  model: Model;
  joints: Joint[];
  cut: CutPlan;
  steps: Step[];
  sched: Schedule;
  money: Money;
  checks: Check[];
  ready: ReturnType<typeof planReady>;
};

/** A thick part is glued up from 8/4 layers — unless the shop's own boards are thick enough to cut every one of them
 *  solid (no glue lines on a leg), in which case it is cut solid. */
export function preferSolid(model: Model, inv: Inventory | null, shop: ShopProfile, projectId: string | null, qty: number): Model {
  if (!inv || !model.parts.some((p) => p.lam)) return model;
  const s = shop.setup;
  const parts = model.parts.map((p) => {
    if (!p.lam) return p;
    const need = p.qty * qty;
    let fit = 0;
    for (const it of inv.items) {
      if (it.species !== p.species || it.kind === "plywood" || it.kind === "slab") continue;
      if ((it.surfaced ? it.t - 0.0625 : it.t - s.millingAllowanceIn) + 1e-6 < p.t) continue;
      const across = Math.floor((it.w + s.kerfIn) / (p.w + s.widthAllowanceIn + s.kerfIn));
      const along = Math.floor((it.l - 2 * s.endTrimIn + s.kerfIn) / (p.l + s.lengthAllowanceIn + 2 + s.kerfIn));
      fit += Math.max(0, across) * Math.max(0, along) * freeQty(it, projectId);
    }
    return fit >= need ? { ...p, lam: undefined, note: [p.note, "Cut solid from your own thick stock."].filter(Boolean).join(" ") } : p;
  });
  return { ...model, parts, glueUps: model.glueUps.filter((g) => g.kind !== "lamination" || g.partIds.some((id) => parts.find((x) => x.id === id)?.lam)) };
}

export function planProject(d0: WoodDesign, shop: ShopProfile, inv: Inventory | null, projectId: string | null): ProjectPlan {
  const design = cleanDesign(d0);
  const model = preferSolid(buildModel(design, shop), inv, shop, projectId, Math.max(1, design.sell.qty));
  const qty = Math.max(1, design.sell.qty);
  const joints = chooseJoints(design, model, shop);
  const forCut: Model = qty > 1 ? { ...model, parts: model.parts.map((p) => ({ ...p, qty: p.qty * qty })) } : model;
  const cut = planCuts(forCut, joints, shop, inv, projectId);
  const steps = planSteps({ d: design, model, joints, cut, shop });
  const sched = schedule(steps, shop);
  const m = costJob({ d: design, model, joints, cut, steps, sched, shop });
  const checks = runChecks(design, model, joints, shop, inv, projectId);
  return { design, model, joints, cut, steps, sched, money: m, checks, ready: planReady(steps) };
}

// ── Making the margin better ─────────────────────────────────────────────────────────────────────────────────────

export type Suggestion = { id: string; title: string; text: string; gain: number | null; patch: (d: WoodDesign) => WoodDesign };

const FURNITURE_WOODS = ["white-oak", "cherry", "hard-maple", "white-ash", "red-oak", "walnut", "soft-maple"];

export function suggestions(base: ProjectPlan, shop: ShopProfile, inv: Inventory | null, projectId: string | null): Suggestion[] {
  const d = base.design;
  const out: Suggestion[] = [];
  const cost0 = base.money.totalCost;
  const m = base.money;
  if (m.revenue !== null && m.margin !== null && m.margin < m.targetMargin && m.priceForTarget !== null) {
    out.push({ id: "price", title: `Price it at ${money(m.priceForTarget)}`, text: `Your ${Math.round(m.targetMargin * 100)}% target margin at today's estimated cost of ${money(m.perUnitCost)} each.`, gain: roundTo((m.priceForTarget - (d.sell.price ?? 0)) * m.qty, 2), patch: (x) => ({ ...x, sell: { ...x.sell, price: m.priceForTarget } }) });
  }
  const tryPatch = (id: string, title: string, text: (c: number) => string, patch: (x: WoodDesign) => WoodDesign) => {
    const p = planProject(patch(structuredClone(d)), shop, inv, projectId);
    const gain = roundTo(cost0 - p.money.totalCost, 2);
    if (gain >= 15 && p.ready.blocked.length <= base.ready.blocked.length) out.push({ id, title, text: text(gain), gain, patch });
  };
  if (d.kind !== "board") {
    const now = refPricePerBf(d.species, 1)?.price ?? null;
    const cheaper = FURNITURE_WOODS.filter((w) => w !== d.species).map((w) => ({ w, p: refPricePerBf(w, 1)?.price ?? null })).filter((x) => x.p !== null && (now === null || x.p < now)).sort((a, b) => (a.p ?? 0) - (b.p ?? 0)).slice(0, 2);
    for (const c of cheaper) tryPatch(`wood-${c.w}`, `Make it in ${speciesName(c.w).toLowerCase()}`, (g) => `Saves about ${money(g)} on the wood (reference prices). ${speciesOf(c.w)?.uses ?? ""}`, (x) => ({ ...x, species: c.w }));
  }
  if (d.kind === "table") {
    const legJ = base.joints.find((j) => j.connection.kind === "leg-apron");
    if (legJ?.kind === "mortise-tenon") for (const k of ["domino", "dowel"] as const) tryPatch(`joint-${k}`, k === "domino" ? "Join the aprons with Dominos" : "Join the aprons with dowels", (g) => `About ${money(g)} less labor than mortise and tenon — still a strong joint for a table.`, (x) => ({ ...x, table: { ...x.table, joints: { ...x.table.joints, leg: k } } }));
    if (d.table.top.kind === "boards" && d.table.top.thickIn > 1.05) tryPatch("top-1", "Make the top 1 in. thick", (g) => `Saves about ${money(g)}: 5/4 boards instead of thicker ones.`, (x) => ({ ...x, table: { ...x.table, top: { ...x.table.top, thickIn: 1 } } }));
    if (d.table.top.breadboard) tryPatch("no-bb", "Leave off the breadboard ends", (g) => `About ${money(g)} less: the most time-consuming joint on the top.`, (x) => ({ ...x, table: { ...x.table, top: { ...x.table.top, breadboard: false } } }));
  }
  if (d.kind === "board" && d.board.grain === "end") tryPatch("edge-grain", "Make it edge grain", (g) => `About ${money(g)} less: one glue-up instead of two, no slicing.`, (x) => ({ ...x, board: { ...defaultBoard("edge"), lengthIn: x.board.lengthIn, widthIn: x.board.widthIn, woods: x.board.woods } }));
  return out.sort((a, b) => (b.gain ?? 0) - (a.gain ?? 0)).slice(0, 4);
}

// ── Three concepts from a brief ──────────────────────────────────────────────────────────────────────────────────

export type Concept = { id: string; name: string; pitch: string; design: WoodDesign; plan: ProjectPlan; uses: string[]; challenges: string[] };

/** The wood the brief names, else the wood the shop holds most of, else walnut. */
function woodFor(brief: Brief, inv: Inventory | null, projectId: string | null): { id: string; why: string } {
  if (brief.species) return { id: brief.species, why: "" };
  const bf = new Map<string, number>();
  for (const it of inv?.items ?? []) if (it.kind !== "plywood" && speciesOf(it.species)?.group === "hardwood") bf.set(it.species, (bf.get(it.species) ?? 0) + (it.t * it.w * it.l * freeQty(it, projectId)) / 144);
  const most = [...bf.entries()].sort((a, b) => b[1] - a[1])[0];
  return most ? { id: most[0], why: `the ${speciesName(most[0]).toLowerCase()} you have in stock` } : { id: "walnut", why: "" };
}

/** The thickest top the shop's own boards of this wood give (rough thickness less the milling allowance), when
 *  it has enough of them for a top — "using my existing materials": a concept's top is made to fit them. */
function topFromStock(wood: string, inv: Inventory | null, shop: ShopProfile, projectId: string | null, areaSqIn: number): number | null {
  const by = new Map<number, number>();
  for (const it of inv?.items ?? []) {
    if (it.species !== wood || it.kind === "plywood" || it.kind === "slab") continue;
    const usable = it.surfaced ? it.t - 0.0625 : it.t - shop.setup.millingAllowanceIn;
    if (usable < 0.75 || usable > 1.75) continue;
    by.set(usable, (by.get(usable) ?? 0) + it.w * it.l * freeQty(it, projectId));
  }
  const fit = [...by.entries()].filter(([, a]) => a >= areaSqIn * 1.25).sort((a, b) => b[0] - a[0])[0];
  return fit ? roundTo(fit[0], 4) : null;
}

function applyBrief(d: WoodDesign, b: Brief): WoodDesign {
  const x = structuredClone(d);
  if (b.sellPrice !== null) x.sell.price = b.sellPrice;
  if (b.qty) x.sell.qty = b.qty;
  if (b.finish) x.finish = b.finish;
  if (x.kind === "table") {
    const seat = b.seats ? sizeForSeats(b.seats) : null;
    x.table.lengthIn = b.lengthIn ?? seat?.lengthIn ?? x.table.lengthIn;
    x.table.widthIn = b.widthIn ?? seat?.widthIn ?? x.table.widthIn;
    if (b.heightIn) x.table.heightIn = b.heightIn;
    if (b.shape) x.table.top.shape = b.shape;
    if (b.shape === "round") x.table.widthIn = x.table.lengthIn;
  }
  return cleanDesign(x);
}

/** What the concept leans on in this shop, and what stands in its way — read off its own plan. */
function readPlan(p: ProjectPlan): { uses: string[]; challenges: string[] } {
  const uses: string[] = [];
  const challenges: string[] = [];
  for (const s of p.steps) {
    if (s.choice.state === "blocked") challenges.push(`${s.title}: ${s.unblock[0] ?? s.choice.words}`);
    else if (s.choice.state === "confirm") challenges.push(`${s.title}: ${s.choice.words}`);
  }
  const sections = p.steps.find((s) => s.id === "glue-sections");
  const flat = p.steps.find((s) => s.id === "flatten-top");
  if (sections) uses.push(`${sections.title} narrow enough for your planer, then joined: no wide machine needed.`);
  else if (flat?.choice.way) uses.push(`The top is flattened: ${flat.choice.way.label.toLowerCase()}.`);
  if (p.model.topBoards) uses.push(`Top: ${p.model.topBoards.why}`);
  const legJ = p.joints.find((j) => j.connection.kind === "leg-apron" || j.connection.kind === "post-foot");
  if (legJ) uses.push(`${legJ.label}: ${legJ.choice.way?.label.toLowerCase() ?? "no way in this shop yet"}.`);
  const stock = p.cut.boards.filter((b) => b.source === "stock").length;
  if (stock) uses.push(`${stock} of your own board${stock === 1 ? "" : "s"}; ${p.cut.boards.length - stock} to buy.`);
  for (const c of p.checks.filter((c) => c.tone === "risk")) challenges.push(c.title);
  return { uses, challenges: [...new Set(challenges)].slice(0, 5) };
}

export function conceptsFor(brief: Brief, shop0: ShopProfile, inv: Inventory | null, projectId: string | null): { concepts: Concept[]; shop: ShopProfile } {
  // the brief's labor rate prices the workers who have none yet (the page offers to keep it)
  const shop: ShopProfile = brief.laborRate !== null ? { ...shop0, workers: shop0.workers.map((w) => (w.rate === null ? { ...w, rate: brief.laborRate } : w)) } : shop0;
  const wood = woodFor(brief, inv, projectId);
  const make = (patch: (d: WoodDesign) => void, kind: WoodDesign["kind"] = brief.kind): WoodDesign => {
    const d = newDesign(kind, brief.use ?? "dining");
    d.species = wood.id;
    if (brief.accent) d.accent = brief.accent;
    patch(d);
    return applyBrief(d, brief);
  };
  const defs: Array<{ id: string; name: string; pitch: string; d: WoodDesign }> = [];
  if (brief.kind === "board") {
    const woods = brief.species ? [brief.species, brief.accent ?? (brief.species === "walnut" ? "hard-maple" : "walnut")] : ["hard-maple", "walnut"];
    defs.push({ id: "edge", name: "Edge-grain stripes", pitch: "Quickest to make, sells well: strips glued on edge.", d: make((d) => { d.board = { ...defaultBoard("edge"), woods: [woods[0], woods[1], woods[0]] }; d.title = "Edge-grain cutting board"; }) });
    defs.push({ id: "end", name: "End-grain checkerboard", pitch: "Kind to knives, the premium board: two glue-ups.", d: make((d) => { d.board = { ...defaultBoard("end"), woods }; d.title = "End-grain cutting board"; }) });
    defs.push({ id: "face", name: "Face-grain serving board", pitch: "One wide board shows off the figure; fast, little waste.", d: make((d) => { d.board = { ...defaultBoard("face"), woods: [woods[0]] }; d.species = woods[0]; d.title = "Serving board"; }) });
  } else if (brief.kind === "box") {
    defs.push({ id: "spline", name: "Mitred, with splines", pitch: "Clean corners, accent splines.", d: make((d) => { d.box.corner = "miter-spline"; }) });
    defs.push({ id: "fingers", name: "Box joints", pitch: "Strong, honest corners from a jig.", d: make((d) => { d.box.corner = "box-joint"; }) });
    defs.push({ id: "dovetail", name: "Dovetails", pitch: "The classic: the most work, the highest price.", d: make((d) => { d.box.corner = "dovetail"; d.box.lid = "hinged"; }) });
  } else {
    const special = brief.top === "river" ? "river" : brief.top === "slab" ? "slab" : brief.base && brief.base.startsWith("metal") ? "steel" : null;
    defs.push({ id: "classic", name: "Tapered legs and aprons", pitch: "The timeless four-legged table: light to look at, strong.", d: make((d) => { d.table.legs.style = brief.legs ?? "tapered"; if (brief.top === "slab" || brief.top === "river") d.table.top.kind = brief.top; }) });
    defs.push({ id: "trestle", name: "Trestle", pitch: "No legs at the corners — chairs fit anywhere; a showpiece joint.", d: make((d) => { d.table.base.style = "trestle"; d.table.top.thickIn = 1.25; d.title = "Trestle table"; if (brief.top) d.table.top.kind = brief.top; }) });
    if (special === "river") defs.push({ id: "river", name: "River table on steel", pitch: "Two slabs, an epoxy river, a bought steel base.", d: make((d) => { d.title = "River table"; d.table.top.kind = "river"; d.table.top.thickIn = 1.5; d.table.base.style = brief.base?.startsWith("metal") ? brief.base : "metal-u"; }) });
    else if (special === "slab" || special === "steel") defs.push({ id: "steel", name: special === "slab" ? "Live-edge slab on steel" : "Solid top on a steel base", pitch: "Modern: the wood is the whole show; the base is bought.", d: make((d) => { d.title = special === "slab" ? "Slab table" : "Table on a steel base"; d.table.base.style = brief.base?.startsWith("metal") ? brief.base : "metal-u"; d.table.top.thickIn = 1.5; if (special === "slab") d.table.top.kind = "slab"; }) });
    else if (brief.base === "pedestal" || brief.shape === "round") defs.push({ id: "pedestal", name: "Round pedestal", pitch: "A round top on one column: everyone faces everyone.", d: make((d) => { d.title = "Round pedestal table"; d.table.base.style = "pedestal"; d.table.top.shape = "round"; d.table.widthIn = d.table.lengthIn; d.table.aprons.on = false; }) });
    else defs.push({ id: "farmhouse", name: "Farmhouse, breadboard ends", pitch: "Sturdy straight legs, an H stretcher, breadboard ends.", d: make((d) => { d.title = "Farmhouse table"; d.table.legs.style = "straight"; d.table.legs.sizeIn = 3.5; d.table.stretcher.style = "h"; d.table.top.breadboard = true; d.table.top.thickIn = 1.25; d.table.top.edge = "chamfer"; }) });
  }
  // FIRST, THE ONE THEY ASKED FOR (2026-11-24): every feature the words (or the photo) named, put in as said; the others
  // are other ways to make the same kind of piece — the ones that look like it are left out
  const mine = designFromBrief(brief);
  if (!brief.species && mine.kind !== "board") mine.species = wood.id;
  const sameAs = (x: WoodDesign) => x.kind === mine.kind && (x.kind !== "table" || (x.table.base.style === mine.table.base.style && (x.table.base.style !== "legs" || x.table.legs.style === mine.table.legs.style) && x.table.top.kind === mine.table.top.kind)) && (x.kind !== "board" || x.board.grain === mine.board.grain);
  const others = defs.filter((x) => !sameAs(x.d));
  defs.length = 0;
  defs.push({ id: "yours", name: brief.est ? "Copied from your photo" : "As you described it", pitch: `${featureWords(mine).replace(/^./, (c) => c.toUpperCase())}.`, d: mine }, ...others);
  // a board top is made as thick as the shop's own stock of that wood allows, when it holds enough for one
  for (const x of defs) {
    if (x.id === "yours" && brief.thickIn) continue;
    if (x.d.kind !== "table" || x.d.table.top.kind !== "boards") continue;
    const own = topFromStock(x.d.species, inv, shop, projectId, x.d.table.lengthIn * x.d.table.widthIn);
    if (own !== null && Math.abs(own - x.d.table.top.thickIn) > 0.01) x.d = cleanDesign({ ...x.d, table: { ...x.d.table, top: { ...x.d.table.top, thickIn: own } } });
  }
  const want = Math.max(1, Math.min(defs.length, brief.concepts));
  const concepts = defs.slice(0, want).map((x, i) => {
    const plan = planProject(x.d, shop, inv, projectId);
    const r = readPlan(plan);
    return { id: x.id, name: x.name, pitch: `${x.pitch}${i === 0 && wood.why ? ` In ${wood.why}.` : ""}`, design: plan.design, plan, uses: r.uses, challenges: r.challenges };
  });
  return { concepts, shop };
}

export { readBrief };
