// The owner's second try of AI Photo to Deck (2026-11-21 — "better, but rails against windows, fix; also gaps between
// rails; and it didn't recognize the jog from the picture, that it's not 90 degrees, check, make smart"):
//   · a diagonal the model read as a narrow section of its own is the deeper part's corner cut at 45° (angledJogs), and
//     a cut toward a shallower part runs back to that part's front;
//   · a piece of edge too short for a rail section beside a stair's opening is railed, not left open (lib/deck/rails);
//   · windows drawn by rule keep clear of where the deck's side rails meet the wall (lib/deck/house).
// The reading below is the owner's own (production, read-only), less its words about the house.
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/deck-photo-angles.check.ts
import { parsePhotoDeckRead, type PhotoDeckRead } from "@/lib/deck/photoDeckRead";
import { angledJogs, photoDeckDesign } from "@/lib/deck/photoDeck";
import { defaultDeckDesign, normalizeDeckDesign, type DeckDesign } from "@/lib/deck/design";
import { applyDeckPatch } from "@/lib/deck/checks";
import { buildStructure } from "@/lib/deck/structure";
import { houseDrawn } from "@/lib/deck/wallOpenings";
import { houseScene } from "@/lib/deck/house";

let bad = 0;
const check = (name: string, ok: boolean, info: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || info === "" ? "" : `  — ${typeof info === "string" ? info : JSON.stringify(info)}`}`);
};

const OWNER = {
  subject: { kind: "deck", confidence: 0.95, reason: "a deck" },
  summary: "A warm reddish-brown raised wood deck attached to the house, with black metal balusters in wood railings and a broad straight stair flight at the front-right. Its front outline has several angled sections rather than one straight edge.",
  placement: "attached",
  shape: { kind: "other", widthToDepth: 1.7, notchCorner: "none", notchWidthShare: 0, notchDepthShare: 0, other: "Irregular polygonal front edge with angled jogs; stairs leave through an opening near the front-right.", certainty: "partly", sections: [{ from: 0, to: 0.5, depthShare: 1, clipLeft: false, clipRight: false }, { from: 0.5, to: 0.68, depthShare: 0.72, clipLeft: false, clipRight: false }, { from: 0.68, to: 1, depthShare: 0.82, clipLeft: false, clipRight: false }] },
  size: { statedWidthFt: 0, statedDepthFt: 0, statedHeightIn: 0, estWidthFt: 16, estDepthFt: 10, estHeightIn: 36, basis: "", heightClass: "mid" },
  levels: { count: 1, lower: "none", widthShare: 0, depthShare: 0, align: "centre", stepsDown: 0, certainty: "seen" },
  decking: { material: "wood", colorName: "Warm reddish brown", hex: "#75452f", direction: "along-house", border: 0, borderHex: "", breakers: 0, certainty: "seen" },
  railing: { present: "yes", system: "wood", infill: "balusters", balusters: "round", colorName: "brown wood rails with black metal balusters", hex: "#75452f", drinkCap: true, lights: false, where: "all-open-edges", certainty: "seen" },
  stairs: [{ side: "front", along: 0.84, widthFt: 4, steps: 7, shape: "straight", from: "upper", certainty: "partly" }],
  roof: { kind: "none", other: "", from: 0, to: 1, depthShare: 1, certainty: "seen" },
  house: { seen: "no", storeys: 0, roof: "unknown", sidingHex: "", roofHex: "" },
  skirt: "unknown",
  features: [],
  seen: ["Wood deck boards are laid parallel to the house."],
  assumed: [],
  missing: [],
  notable: ["The front perimeter has an angular jog before the stair opening."],
  confidence: 0.7,
};
const read = (over: Record<string, unknown> = {}): PhotoDeckRead => {
  const r = parsePhotoDeckRead({ ...OWNER, ...over, shape: { ...OWNER.shape, ...((over.shape as object) ?? {}) } });
  if (!r) throw new Error("the reading did not read");
  return r;
};
const SIZES = { widthFt: 16, depthFt: 10, heightIn: 36, from: { width: "estimate", depth: "estimate", height: "estimate" } } as const;
const base: DeckDesign = normalizeDeckDesign({ ...defaultDeckDesign({ state: "WA" }), house: { ...defaultDeckDesign({ state: "WA" }).house, storeys: 2, leftFt: 4, rightFt: 4 } });
const build = (r: PhotoDeckRead) => photoDeckDesign(base, r, SIZES);

console.log("— the angled jog —");
const j = angledJogs(read(), 16, 10);
check("the narrow shallow section is the diagonal from the deep part to the stair part: two sections, the deep one's right corner cut", j.sections.length === 2 && j.sections[0].clipRight && !j.sections[0].clipLeft && Math.abs(j.sections[0].to - 0.68) < 1e-9 && Math.abs(j.sections[1].depthShare - 0.72) < 1e-9, j.sections);
check("…and the contractor is told so", !!j.merged && /angled jog in the photo \(3 ft back, at 45°\)/.test(j.merged), j.merged);
const owner = build(read());
const front = owner.design.shape.kind === "wall" ? owner.design.shape.front ?? [] : [];
check("the owner's deck: 10 ft deep to 11 ft along, its right corner cut 3 ft, then 7 ft deep to the end", front.length === 2 && front[0].x1Ft === 11 && front[0].yFt === 10 && front[0].clipRightFt === 3 && front[1].yFt === 7, front);
check("…the stairs in the 7-ft part, where the photo has them", owner.design.stairs.length === 1 && owner.design.stairs[0].atFt >= 11 && owner.design.stairs[0].atFt <= 16);
check("…said among what was assumed", owner.notes.assumed.some((t) => /angled jog/.test(t)));
const noWords = angledJogs(read({ summary: "A deck.", notable: [], shape: { other: "" } }), 16, 10);
check("no word of an angle: the sections are left as read (a notch stays a notch)", noWords.sections.length === 3 && noWords.merged === null);
const clipped = angledJogs(read({ shape: { sections: [{ from: 0, to: 0.68, depthShare: 1, clipLeft: false, clipRight: true }, { from: 0.68, to: 1, depthShare: 0.7, clipLeft: false, clipRight: false }] } }), 16, 10);
check("a reading that already cut the corner is left as it is", clipped.sections.length === 2 && clipped.merged === null);
const wide = angledJogs(read({ shape: { sections: [{ from: 0, to: 0.4, depthShare: 1, clipLeft: false, clipRight: false }, { from: 0.4, to: 0.75, depthShare: 0.72, clipLeft: false, clipRight: false }, { from: 0.75, to: 1, depthShare: 0.9, clipLeft: false, clipRight: false }] } }), 16, 10);
check("a middle part wider than a quarter of the deck is a part, not a diagonal", wide.sections.length === 3 && wide.merged === null);
const steep = angledJogs(read({ shape: { sections: [{ from: 0, to: 0.5, depthShare: 1, clipLeft: false, clipRight: false }, { from: 0.5, to: 0.55, depthShare: 0.4, clipLeft: false, clipRight: false }, { from: 0.55, to: 1, depthShare: 0.95, clipLeft: false, clipRight: false }] } }), 16, 10);
check("a narrow part far deeper back than it is wide is no 45° line: left as read", steep.sections.length === 3 && steep.merged === null);
const modelCut = build(read({ shape: { sections: [{ from: 0, to: 0.7, depthShare: 1, clipLeft: false, clipRight: true }, { from: 0.7, to: 1, depthShare: 0.6, clipLeft: false, clipRight: false }] } }));
const mc = modelCut.design.shape.kind === "wall" ? modelCut.design.shape.front ?? [] : [];
check("a corner the model cut toward a shallower part runs back to that part's front (4 ft here), not a third of the part", mc.length === 2 && mc[0].clipRightFt === 4 && mc[1].yFt === 6, mc);

console.log("— no gaps between the rails —");
const s = buildStructure(owner.design);
const covered = (x: number, y: number) => s.rails.segments.some((g) => {
  const L = Math.hypot(g.x1 - g.x0, g.y1 - g.y0) || 1;
  const t = ((x - g.x0) * (g.x1 - g.x0) + (y - g.y0) * (g.y1 - g.y0)) / (L * L);
  const px = g.x0 + t * (g.x1 - g.x0), py = g.y0 + t * (g.y1 - g.y0);
  return t >= -0.01 && t <= 1.01 && Math.hypot(px - x, py - y) < 1;
});
const st = s.stairs[0].footprint.slice(0, 2).map((p) => p.x).sort((a, b) => a - b);
const holes: string[] = [];
// every 2 in. of the deck's open edge: the front (and its angled cut) and both sides
for (let x = 0; x <= 192; x += 2) {
  const y = x <= 96 ? 120 : x <= 132 ? 120 - (x - 96) : 84;
  if (x >= st[0] - 0.5 && x <= st[1] + 0.5) continue;
  if (!covered(x, y)) holes.push(`(${x}, ${y})`);
}
for (let y = 2; y <= 118; y += 2) if (!covered(0, y)) holes.push(`(0, ${y})`);
for (let y = 2; y <= 82; y += 2) if (!covered(192, y)) holes.push(`(192, ${y})`);
check("every open edge of the owner's deck has its rail — the angled cut and the 6-in. pieces beside the stairs too", holes.length === 0, holes.slice(0, 8));
const tiny = buildStructure(applyDeckPatch(normalizeDeckDesign({ ...defaultDeckDesign({ state: "WA" }), heightIn: 36 }), { stairs: [{ ...defaultDeckDesign({ state: "WA" }).stairs[0] ?? {}, id: "s1", side: "front", atFt: 13.85, widthFt: 4, level: "upper" } as never] }));
const lastFront = tiny.rails.segments.filter((g) => g.key === "upper-front").map((g) => Math.abs(g.x1 - g.x0));
check("a piece under 4 in. beside a stair is left open (the 4-in. sphere passes it)", !lastFront.some((len) => len > 0 && len < 4), lastFront);

console.log("— windows clear of the rails' ends —");
const hd = houseDrawn(s)!;
const deckRow = (houseScene(hd.shape, owner.design.house, hd.ctx).windows ?? []).filter((w) => w[4] < hd.ctx.deckHeightFt + 3 && w[4] + w[3] > hd.ctx.deckHeightFt);
check("no window at the deck's floor spans where a side rail meets the wall (with 9 in. to spare)", deckRow.every((w) => [0, 16].every((e) => w[0] + w[2] / 2 <= e - 0.75 + 1e-6 || w[0] - w[2] / 2 >= e + 0.75 - 1e-6)), deckRow);
check("…they are moved aside (narrower where the wall is short), not all left out", deckRow.length >= 2, deckRow);
const noRail = buildStructure(applyDeckPatch(owner.design, { rail: { ...owner.design.rail, type: "none" as never } }));
const hd2 = houseDrawn(noRail);
check("a deck with no guard keeps the windows where the rule puts them", !!hd2 && hd2.ctx.railFt === undefined);
const photoHouse = applyDeckPatch(owner.design, { house: { openings: [{ id: "w1", kind: "window", xFt: 0, widthFt: 3, heightFt: 4, sillFt: 4 }] } });
check("windows read off a photo stand where they are (they are measured, not drawn by rule)", (houseScene(houseDrawn(buildStructure(photoHouse))!.shape, photoHouse.house, houseDrawn(buildStructure(photoHouse))!.ctx).windows ?? []).some((w) => Math.abs(w[0]) < 0.01));

console.log(bad ? `\n${bad} FAILED` : "\nALL PASS");
if (bad) process.exit(1);
