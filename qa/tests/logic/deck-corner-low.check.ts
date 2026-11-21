// A low deck's corners cut at an angle (2026-11-21, lib/deck/frame — owner, a 16-in. deck with two corners cut by the
// map's toggles: "why when cutting corners by toggle on map it's cutting only decking but frame not, check"). Too low for
// a beam under the joists, the frame fell back to flush beams, and that frame ran square to the corners under boards
// cut at the angle: the joists, the front beam and a post out in the cut-off triangle. Now a flush beam runs along each
// cut, the front beam stops where the cut begins, and the joists over the cut are cut short and hung on it in skewed
// hangers. A deck high enough for a dropped beam is framed as before.
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/deck-corner-low.check.ts
import { applyDeckPatch, deckChecks } from "@/lib/deck/checks";
import { defaultDeckDesign, normalizeDeckDesign, shapeOutline, shapeWithFront, type DeckDesign } from "@/lib/deck/design";
import { buildStructure } from "@/lib/deck/structure";
import { deckScene, SCENE_LAYERS } from "@/lib/deck/scene";
import { deckTakeoff } from "@/lib/deck/takeoff";

let bad = 0;
const check = (name: string, ok: boolean, info: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || info === "" ? "" : `  — ${typeof info === "string" ? info : JSON.stringify(info)}`}`);
};

const d0 = defaultDeckDesign({ state: "WA" });
const deck = (heightIn: number, parts: Parameters<typeof shapeWithFront>[1]): DeckDesign => {
  const d = normalizeDeckDesign({ ...d0, heightIn, decking: { ...d0.decking, product: "pt-pine-54" }, shape: { kind: "rect", widthFt: 16, depthFt: 12 } });
  return applyDeckPatch(d, { shape: shapeWithFront(d.shape, parts) });
};
// The owner's: a front in two parts, the left one 10 ft 6 in. out with its left corner cut 3 ft, the right one 12 ft out
// with its right corner cut 3 ft 6 in.
const OWNER = [{ widthFt: 8, yFt: 10.5, clipLeftFt: 3 }, { widthFt: 8, yFt: 12, clipRightFt: 3.5 }];
const low = deck(16, OWNER);
const s = buildStructure(low);
const f = s.frame!;

/** Is a plan point (inches) inside the deck's outline, within `tol` inches? */
const ring = shapeOutline(low.shape);
const inside = (x: number, y: number) => {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
};
const near = (x: number, y: number, tol: number) => [[0, 0], [tol, 0], [-tol, 0], [0, tol], [0, -tol], [tol, tol], [-tol, -tol], [tol, -tol], [-tol, tol]].some(([u, v]) => inside(x + u, y + v));

console.log("— the frame of a 16-in. deck with two corners cut —");
check("the deck is too low for a beam under the joists: its beams are flush", f.beamStyle === "flush");
const angled = f.cornerBeams;
check("each cut has a flush beam of its own along it, level with the joists", angled.length === 2 && angled.every((c) => c.flush && Math.abs(c.bottomIn + c.spec.depthIn - f.joistTopIn) < 0.01), angled.map((c) => ({ flush: c.flush, top: c.bottomIn + c.spec.depthIn, joistTop: f.joistTopIn })));
check("…its outer face on the deck's edge: the centre line half its thickness in from the cut", angled.every((c) => {
  const k = c.clip;
  const cut = (x: number) => k.y - k.c + k.dir * (x - k.x);
  return [[c.x0, c.y0], [c.x1, c.y1]].every(([x, y]) => Math.abs(cut(x) - y - c.spec.thickIn / Math.SQRT2) < 0.6);
}), angled.map((c) => [c.x0, c.y0, c.x1, c.y1]));
// every joist, beam and post as the scene draws it: nothing of the frame out past the boards
const sc = deckScene(s);
const out: string[] = [];
for (const b of sc.boxes) {
  const L = SCENE_LAYERS[b[0]];
  if (!["joist", "beam", "blocking", "rim", "hardware", "post"].includes(L)) continue;
  const [cx, cy, , sx, sy] = [b[1] * 12, b[2] * 12, b[3], b[4] * 12, b[5] * 12];
  const yaw = b[8] ?? 0;
  const c = Math.cos(yaw), si = Math.sin(yaw);
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [cx + (u * sx) / 2 * c - (v * sy) / 2 * si, cy + (u * sx) / 2 * si + (v * sy) / 2 * c]);
  // (out in the yard: the flashing at the house line runs past the deck's ends by design)
  for (const [x, y] of [[cx, cy], ...corners]) if (y > 6 && !near(x, y, 1)) out.push(`${L} (${x.toFixed(1)}, ${y.toFixed(1)})`);
}
check("no joist, beam, rim, blocking or hanger stands past the deck's edge (within an inch; a post's corner under the angled beam within 3)", out.filter((o) => !/^(post|hardware) /.test(o)).length === 0 && out.filter((o) => /^(post|hardware) /.test(o)).every((o) => { const [x, y] = o.match(/-?[\d.]+/g)!.map(Number); return near(x, y, 3); }), out.slice(0, 6));
check("…the hangers on the angled beams are where the frame counts them, one per joist end", (f.skewAt ?? []).length === f.hardware.skewHangers && (f.skewAt ?? []).every((k) => near(k.x, k.y, 1)));
const postsOut = f.posts.filter((p) => !near(p.x, p.y, 0.5));
check("every post stands inside the deck", postsOut.length === 0, postsOut.map((p) => [p.x, p.y]));
const over = (x: number) => Math.max(...sc.boxes.filter((b) => SCENE_LAYERS[b[0]] === "joist" && Math.abs(b[1] * 12 - x) < 1.5).map((b) => (b[2] + b[5] / 2) * 12));
check("the joists over the right cut step down along it, hung on the angled beam; the one before the cut runs to the front beam", over(160) < 133 && over(176) < 117 && over(176) < over(160) && over(144) > 136, { at144: over(144), at160: over(160), at176: over(176) });
check("…they hang in 45° skewed hangers, said in the materials", f.hardware.skewHangers >= 4 && deckTakeoff(s).lines.some((l) => l.id === "skew-hangers" && l.qty === f.hardware.skewHangers && /Skewed 45° joist hangers/.test(l.label)), { skew: f.hardware.skewHangers });
const fronts = f.beams.filter((b) => b.lineY > 100);
check("each front beam stops where its cut begins", fronts.some((b) => Math.abs(b.x0 - 36) < 1) && fronts.some((b) => Math.abs(b.x1 - 150) < 1), fronts.map((b) => [b.x0, b.x1, b.lineY]));
const said = deckChecks(s).find((c) => c.id === "deck-corner-beams");
check("the checks say how the cuts are carried on a low deck", !!said && /a flush .* beam along the cut, level with the joists/.test(said.text) && /skewed hangers/.test(said.text), said?.text);

console.log("— what does not change —");
const tall = buildStructure(deck(30, OWNER)).frame!;
check("a deck 30 in. up is framed as before: dropped beams, the cuts within the joists' overhang, no flush beam, no skewed hanger", tall.beamStyle === "dropped" && tall.cornerBeams.every((c) => !c.flush) && tall.hardware.skewHangers === 0);
const deepCut = buildStructure(deck(36, [{ widthFt: 16, yFt: 12, clipLeftFt: 5, clipRightFt: 5 }])).frame!;
check("…and a deep cut there still takes a dropped angled beam under it", deepCut.beamStyle === "dropped" && deepCut.cornerBeams.length === 2 && deepCut.cornerBeams.every((c) => !c.flush && c.bottomIn + c.spec.depthIn <= deepCut.joistBottomIn + 0.01), deepCut.cornerBeams.map((c) => ({ flush: c.flush, top: c.bottomIn + c.spec.depthIn })));
const short = buildStructure(deck(16, [{ widthFt: 16, yFt: 12, clipLeftFt: 0.5 }])).frame!;
check("a 6-in. cut on a low deck is sawn off the front beam's end: no angled beam, the beam runs to the corner", short.beamStyle === "flush" && short.cornerBeams.length === 0 && short.beams.some((b) => b.lineY > 130 && b.x0 < 1));
const square = buildStructure(deck(16, [{ widthFt: 8, yFt: 10.5 }, { widthFt: 8, yFt: 12 }])).frame!;
check("a low deck with no cut: no angled beam, no skewed hanger", square.cornerBeams.length === 0 && square.hardware.skewHangers === 0);
const rectClip = buildStructure(normalizeDeckDesign({ ...d0, heightIn: 16, shape: { kind: "rect", widthFt: 16, depthFt: 12, front: { kind: "clipped", clipFt: 3 } } })).frame!;
check("a rectangle's two clipped corners on a low deck: a flush beam along each", rectClip.beamStyle === "flush" && rectClip.cornerBeams.length === 2 && rectClip.cornerBeams.every((c) => c.flush));

console.log(bad ? `\n${bad} FAILED` : "\nALL PASS");
if (bad) process.exit(1);
