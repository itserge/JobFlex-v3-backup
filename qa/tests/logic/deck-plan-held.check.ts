// The wall-and-deck drawing held still while something is dragged (2026-11-20, lib/deck/planView + steadyFacts — owner:
// "when I move the toggles and the map it's kind of vibrating everything … make it very smooth, not shaking"). The
// viewer's line of facts wrapped onto a second line and back at every half foot of a drag ("30 ft" / "30'-6\""), and
// the picture under it jumped a line each time; the deck's shape card grew a row above the small drawing as the deck
// crossed a step of the wall. Two things are proved here, pure: the line's room no longer follows its numbers, and the
// view that takes a moved or resized box keeps every point of the plan on the pixel it had.
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/deck-plan-held.check.ts
import { planBoxMoved, planFeetAt, planFrame, planScreenAt, planViewHeld, type PlanBox, type PlanView } from "@/lib/deck/planView";
import { steadyFacts } from "@/lib/deck/steadyFacts";

let bad = 0;
const check = (name: string, ok: boolean, info = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !info ? "" : `  — ${info}`}`);
};
const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) <= tol;

console.log("— the line of facts: its room does not follow its numbers —");
const A = `30 ft × 12 ft following the house wall deck · 375 sq ft · 4 in. high · Treated Southern pine 5/4x6`;
const B = `30'-6" × 12 ft following the house wall deck · 381 sq ft · 4 in. high · Treated Southern pine 5/4x6`;
check("a deck dragged half a foot wider keeps the same room: 30 ft and 30'-6\" read alike", steadyFacts(A) === steadyFacts(B), `${steadyFacts(A)} | ${steadyFacts(B)}`);
check("…every measure at its widest, the decking's own name and size left as they are", steadyFacts(A) === `00'-00" × 00'-00" following the house wall deck · 0,000 sq ft · 00 ft 00 in. high · Treated Southern pine 5/4x6`, steadyFacts(A));
check("the room is never shorter than the words", [A, B].every((t) => steadyFacts(t).length >= t.length));
check("a height in inches, in feet, in feet and inches: one room", new Set(["4 in.", "2 ft", "2 ft 6 in.", "12 ft 11 in."].map((h) => steadyFacts(`16 ft × 12 ft deck · 192 sq ft · ${h} high · Cedar`))).size === 1);
check("an area of two digits or four: one room", steadyFacts("8 ft × 8 ft deck · 64 sq ft · 14 in. high · Cedar") === steadyFacts("47'-6\" × 22 ft deck · 1,045 sq ft · 14 in. high · Cedar") && steadyFacts("x · 1148 sq ft") === "x · 0,000 sq ft");
check("a roof's pitch, a count of stairs and the words stay", steadyFacts("16 ft × 12 ft covered deck · 192 sq ft · 3 ft high · Cedar · gable roof 6:12 · 2 stairs") === `00'-00" × 00'-00" covered deck · 0,000 sq ft · 00 ft 00 in. high · Cedar · gable roof 6:12 · 2 stairs`, steadyFacts("16 ft × 12 ft covered deck · 192 sq ft · 3 ft high · Cedar · gable roof 6:12 · 2 stairs"));
check("a gazebo by its one measure; nothing to do with none", steadyFacts("12 ft octagon gazebo") === `00'-00" octagon gazebo` && steadyFacts("") === "" && steadyFacts("Cedar") === "Cedar");
check("a change of words still changes the room (another shape, another decking)", steadyFacts(A) !== steadyFacts(A.replace(" following the house wall", "")) && steadyFacts(A) !== steadyFacts(A.replace("Treated Southern pine 5/4x6", "Cedar")));

console.log("— the view against its box —");
const box: PlanBox = { left: 778.5, top: 183, width: 566.9, height: 600.6 };
const view: PlanView = { x: -22.3, y: -33.2, w: 80.7, h: 73.9 };
const f = planFrame(box, view);
check("the drawing keeps its proportions: the smaller scale, centred in what is left", near(f.k, Math.min(566.9 / 80.7, 600.6 / 73.9)) && near(f.ox, 778.5) && f.oy > 183);
const at = planFeetAt(box, view, 1000, 500);
const back = planScreenAt(box, view, at.x, at.y);
check("a point of the screen and the point of the plan under it answer each other", near(back.x, 1000) && near(back.y, 500));
check("half a pixel is nothing; a line of words is something", !planBoxMoved(box, { ...box, top: box.top + 0.4, width: box.width - 0.3 }) && planBoxMoved(box, { ...box, top: box.top + 18.7 }) && planBoxMoved(box, { ...box, height: box.height - 18.7 }));
const pts: Array<[number, number]> = [[0, 0], [30.5, 12], [-16, -2], [52, 0], [15.25, 6], [47.5, 22]];
const same = (b0: PlanBox, v0: PlanView, b1: PlanBox) => {
  const v1 = planViewHeld(b0, v0, b1);
  return pts.every(([x, y]) => {
    const p0 = planScreenAt(b0, v0, x, y), p1 = planScreenAt(b1, v1, x, y);
    return near(p0.x, p1.x, 1e-6) && near(p0.y, p1.y, 1e-6);
  });
};
// the viewer's line of facts grew a row: the picture's box starts 18.7 px lower and is that much shorter
const lower: PlanBox = { ...box, top: box.top + 18.7, height: box.height - 18.7 };
check("the box pushed down and made shorter (the line over the picture grew a row): every point of the plan stays on its pixel", same(box, view, lower));
check("…and back again when the row goes", same(lower, planViewHeld(box, view, lower), box));
check("the box moved bodily (the card above the small drawing grew): the same", same({ left: 337.3, top: 376.8, width: 413.3, height: 130.2 }, { x: -23.2, y: -9, w: 85.4, h: 26.9 }, { left: 337.3, top: 480.4, width: 413.3, height: 130.2 }));
check("a box grown wider and taller, a view that began letterboxed: the same", same({ left: 100, top: 100, width: 800, height: 300 }, { x: 0, y: 0, w: 40, h: 30 }, { left: 60, top: 130, width: 900, height: 420 }));
const held = planViewHeld(box, view, lower);
check("the held view fills its new box edge to edge at the old scale", near(planFrame(lower, held).k, f.k) && near(planFrame(lower, held).ox, lower.left) && near(planFrame(lower, held).oy, lower.top));
check("the pointer is read true against the new box: the same pixel, the same point of the plan", (() => {
  const p0 = planFeetAt(box, view, 1100, 640), p1 = planFeetAt(lower, held, 1100, 640);
  return near(p0.x, p1.x) && near(p0.y, p1.y);
})());
check("a box that has not moved leaves the view's scale and place alone", (() => {
  const v = planViewHeld(box, view, box);
  const p0 = planScreenAt(box, view, 10, 5), p1 = planScreenAt(box, v, 10, 5);
  return near(p0.x, p1.x) && near(p0.y, p1.y);
})());

console.log(bad ? `\n${bad} FAILED` : "\nALL PASS");
if (bad) process.exit(1);
