// THE WALL DRAWING'S VIEW AGAINST ITS BOX ON THE SCREEN (2026-11-20). Pure. Owner: "when I move the toggles and the
// map it's kind of vibrating everything … make it very smooth, not shaking".
//
// The drawing (house-wall-plan) is an SVG whose view — a window onto the plan, in feet — is fitted inside the box the
// page gives it, keeping its proportions and centred. A pointer is read through that fit: where on the screen, so
// where on the plan. While something is dragged the view is held, but the BOX is the page's: words elsewhere change
// with every half foot of the drag, and the box moves or changes its size under the hand. Here is the arithmetic that
// keeps the drawing still all the same: the view that puts every point of the plan back on the pixel it had.

export interface PlanBox {
  left: number;
  top: number;
  width: number;
  height: number;
}
export interface PlanView {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How a view sits in its box: the scale (px per foot — the smaller of the two, the drawing keeps its proportions) and
 *  where the view's own corner lands on the screen (centred in what is left over). */
export function planFrame(box: PlanBox, view: PlanView): { k: number; ox: number; oy: number } {
  const k = Math.min(box.width / view.w, box.height / view.h) || 1;
  return { k, ox: box.left + (box.width - view.w * k) / 2, oy: box.top + (box.height - view.h * k) / 2 };
}

/** The point of the plan (ft) under a point of the screen (px), and the scale. */
export function planFeetAt(box: PlanBox, view: PlanView, clientX: number, clientY: number): { x: number; y: number; k: number } {
  const f = planFrame(box, view);
  return { x: view.x + (clientX - f.ox) / f.k, y: view.y + (clientY - f.oy) / f.k, k: f.k };
}

/** Where a point of the plan (ft) is drawn on the screen (px). */
export function planScreenAt(box: PlanBox, view: PlanView, x: number, y: number): { x: number; y: number } {
  const f = planFrame(box, view);
  return { x: f.ox + (x - view.x) * f.k, y: f.oy + (y - view.y) * f.k };
}

/** Has the box moved or changed its size? Half a pixel is nothing. */
export function planBoxMoved(was: PlanBox, now: PlanBox): boolean {
  return Math.abs(now.left - was.left) >= 0.5 || Math.abs(now.top - was.top) >= 0.5 || Math.abs(now.width - was.width) >= 0.5 || Math.abs(now.height - was.height) >= 0.5;
}

/**
 * The view that keeps every point of the plan on the pixel it had, now that the box has moved or changed its size:
 * the same scale, the new box filled from edge to edge (so nothing is left over to centre), its corner the point of
 * the plan that stood where the new box's corner now is.
 */
export function planViewHeld(was: PlanBox, view: PlanView, now: PlanBox): PlanView {
  const f = planFrame(was, view);
  return { x: view.x + (now.left - f.ox) / f.k, y: view.y + (now.top - f.oy) / f.k, w: now.width / f.k, h: now.height / f.k };
}
