"use client";

// A STRUCTURE ON ITS OWN FLOOR, SEEN FROM ABOVE (2026-11-27 — owner: "when I build the gazebo on the slab away from the
// house, and I'm moving toggles from the map, it doesn't react on a 3D. Fix that"). With no deck under it, a gazebo's or
// a pergola's size is its roof's own outline (Size & placement: the shape, along the house / out from it, or across);
// the house-and-deck drawing edited a deck outline nothing was built from, beside a house the 3D did not draw. This
// drawing is the outline the 3D stands on — its posts' ring on a 1-ft grid, with its sizes — and its handles set the
// same fields: the right side its width, the front its depth, the corner both (a square stays square), a round or a
// many-sided one its across. Half a foot a step (the arrow keys too); each step reaches the design as it is reached,
// so the 3D follows the hand. Against the house (a roof hung on the wall) the house's wall is drawn behind it.

import * as React from "react";
import type { RoofPlanShape } from "@/lib/deck/design";

export type OwnPlanChange = { widthFt?: number; depthFt?: number; acrossFt?: number };
type Limits = { planFt: { min: number; max: number }; acrossFt: { min: number; max: number } };
type Grab = "width" | "depth" | "corner" | "across";

const STEP = 0.5;
const snap = (ft: number) => Math.round(ft / STEP) * STEP;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const ftWords = (ft: number) => (Number.isInteger(ft) ? `${ft} ft` : `${Math.floor(ft)} ft ${Math.round((ft % 1) * 12)} in.`);
/** How far the right side of a many-sided ring stands from its left, for its across (flat to flat). */
const sidesOf = (shape: RoofPlanShape) => (shape === "hexagon" ? 6 : shape === "octagon" ? 8 : 16);

export function OwnFloorPlan({ ring, shape, widthFt, depthFt, acrossFt, limits, onChange, name, against = false, readOnly = false }: {
  /** The posts' ring as built (inches, lib/deck/roof). */
  ring: ReadonlyArray<{ x: number; y: number }>;
  shape: RoofPlanShape;
  widthFt: number;
  depthFt: number;
  acrossFt: number;
  limits: Limits;
  onChange: (change: OwnPlanChange) => void;
  /** What it is called on the drawing: "the gazebo", "the pergola". */
  name: string;
  /** Its roof hangs on the house's wall: the wall is drawn behind it. */
  against?: boolean;
  readOnly?: boolean;
}) {
  const polygon = shape === "hexagon" || shape === "octagon" || shape === "round";
  const pts = ring.map((p) => ({ x: p.x / 12, y: p.y / 12 }));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = xs.length ? Math.min(...xs) : 0;
  const maxX = xs.length ? Math.max(...xs) : widthFt;
  const minY = ys.length ? Math.min(...ys) : 0;
  const maxY = ys.length ? Math.max(...ys) : depthFt;
  // The drawing's frame: room round the outline to pull it out; held still while a hand is on a handle, so the pointer
  // keeps meaning the same foot on the grid.
  const live = { x0: Math.floor(minX) - 6, y0: Math.floor(minY) - (against ? 9 : 6), x1: Math.ceil(maxX) + 8, y1: Math.ceil(maxY) + 7 };
  const [held, setHeld] = React.useState<typeof live | null>(null);
  const box = held ?? live;
  /** About a foot when the frame is 34 ft wide: the words, the handles and the lines keep their size on the screen. */
  const u = Math.max(0.6, (box.x1 - box.x0) / 34);
  const svgRef = React.useRef<SVGSVGElement>(null);
  const grab = React.useRef<{ kind: Grab; id: number } | null>(null);
  const [active, setActive] = React.useState<Grab | null>(null);

  /** A point on the screen, in feet on the drawing. */
  const toFeet = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    const m = svg?.getScreenCTM();
    if (!svg || !m) return null;
    const p = svg.createSVGPoint();
    p.x = clientX;
    p.y = clientY;
    const q = p.matrixTransform(m.inverse());
    return { x: q.x, y: q.y };
  };
  /** The size a handle at (x, y) asks for — only the numbers that change. */
  const ask = (kind: Grab, at: { x: number; y: number }): OwnPlanChange | null => {
    const { min, max } = limits.planFt;
    if (kind === "across") {
      const across = clamp(snap((at.x - minX) * Math.cos(Math.PI / sidesOf(shape))), limits.acrossFt.min, limits.acrossFt.max);
      return across === acrossFt ? null : { acrossFt: across };
    }
    const w = clamp(snap(at.x - minX), min, max);
    const d = clamp(snap(at.y - minY), min, max);
    if (shape === "square") {
      const side = kind === "width" ? w : kind === "depth" ? d : Math.max(w, d);
      return side === widthFt ? null : { widthFt: side };
    }
    const next: OwnPlanChange = {};
    if ((kind === "width" || kind === "corner") && w !== widthFt) next.widthFt = w;
    if ((kind === "depth" || kind === "corner") && d !== depthFt) next.depthFt = d;
    return next.widthFt === undefined && next.depthFt === undefined ? null : next;
  };
  const down = (kind: Grab) => (e: React.PointerEvent<SVGElement>) => {
    if (readOnly) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    grab.current = { kind, id: e.pointerId };
    setHeld(live);
    setActive(kind);
  };
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const g = grab.current;
    if (!g || g.id !== e.pointerId) return;
    const at = toFeet(e.clientX, e.clientY);
    const next = at ? ask(g.kind, at) : null;
    if (next) onChange(next);
  };
  const up = (e: React.PointerEvent<SVGSVGElement>) => {
    if (grab.current?.id !== e.pointerId) return;
    grab.current = null;
    setHeld(null);
    setActive(null);
  };
  /** The arrow keys: half a foot a press on the handle that has the focus. */
  const key = (kind: Grab) => (e: React.KeyboardEvent<SVGElement>) => {
    if (readOnly) return;
    // The side moves right and left, the front down and up, the corner either way.
    const out = kind === "depth" ? e.key === "ArrowDown" : kind === "corner" ? e.key === "ArrowRight" || e.key === "ArrowDown" : e.key === "ArrowRight";
    const back = kind === "depth" ? e.key === "ArrowUp" : kind === "corner" ? e.key === "ArrowLeft" || e.key === "ArrowUp" : e.key === "ArrowLeft";
    const step = out ? STEP : back ? -STEP : 0;
    if (!step) return;
    e.preventDefault();
    if (kind === "across") return onChange({ acrossFt: clamp(acrossFt + step, limits.acrossFt.min, limits.acrossFt.max) });
    const { min, max } = limits.planFt;
    if (shape === "square") return onChange({ widthFt: clamp(widthFt + step, min, max) });
    if (kind === "width") return onChange({ widthFt: clamp(widthFt + step, min, max) });
    if (kind === "depth") return onChange({ depthFt: clamp(depthFt + step, min, max) });
    onChange({ widthFt: clamp(widthFt + step, min, max), depthFt: clamp(depthFt + step, min, max) });
  };

  const sizeWords = polygon ? `${ftWords(acrossFt)} across` : shape === "square" ? `${ftWords(widthFt)} square` : `${ftWords(widthFt)} × ${ftWords(depthFt)}`;
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;
  const handle = (kind: Grab, x: number, y: number, label: string, value: number, lo: number, hi: number) => (
    <rect
      key={kind}
      className={`v1-own-plan-handle${active === kind ? " is-on" : ""}`}
      x={x - 0.6 * u}
      y={y - 0.6 * u}
      width={1.2 * u}
      height={1.2 * u}
      rx={kind === "corner" ? 0.6 * u : 0.15 * u}
      strokeWidth={0.14 * u}
      role="slider"
      tabIndex={readOnly ? -1 : 0}
      aria-label={label}
      aria-valuemin={lo}
      aria-valuemax={hi}
      aria-valuenow={value}
      aria-valuetext={ftWords(value)}
      onPointerDown={down(kind)}
      onKeyDown={key(kind)}
      data-own-plan-handle={kind}
    />
  );
  const gridX: number[] = [];
  for (let x = Math.ceil(box.x0); x <= box.x1; x++) gridX.push(x);
  const gridY: number[] = [];
  for (let y = Math.ceil(box.y0); y <= box.y1; y++) gridY.push(y);
  return (
    <div className="v1-own-plan" data-own-plan={shape}>
      <svg
        ref={svgRef}
        className="v1-own-plan-svg"
        viewBox={`${box.x0} ${box.y0} ${box.x1 - box.x0} ${box.y1 - box.y0}`}
        preserveAspectRatio="xMidYMid meet"
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        role="group"
        aria-label={`${name} seen from above: ${sizeWords}`}
      >
        {gridX.map((x) => <line key={`x${x}`} className={x % 4 === 0 ? "v1-own-plan-grid is-four" : "v1-own-plan-grid"} x1={x} y1={box.y0} x2={x} y2={box.y1} strokeWidth={(x % 4 === 0 ? 0.06 : 0.035) * u} />)}
        {gridY.map((y) => <line key={`y${y}`} className={y % 4 === 0 ? "v1-own-plan-grid is-four" : "v1-own-plan-grid"} x1={box.x0} y1={y} x2={box.x1} y2={y} strokeWidth={(y % 4 === 0 ? 0.06 : 0.035) * u} />)}
        {against ? (
          <g data-own-plan-house>
            <rect className="v1-own-plan-house" x={minX - 3} y={minY - 6} width={maxX - minX + 6} height={6} strokeWidth={0.06 * u} />
            <line className="v1-own-plan-wall" x1={minX - 3} y1={minY} x2={maxX + 3} y2={minY} strokeWidth={0.2 * u} />
            <text className="v1-own-plan-word" x={midX} y={minY - 2.6} textAnchor="middle" fontSize={0.8 * u}>THE HOUSE</text>
          </g>
        ) : null}
        <polygon className="v1-own-plan-shape" points={pts.map((p) => `${p.x},${p.y}`).join(" ")} strokeWidth={0.12 * u} />
        {pts.map((p, i) => <circle key={i} className="v1-own-plan-post" cx={p.x} cy={p.y} r={0.3 * u} strokeWidth={0.08 * u} />)}
        <text className="v1-own-plan-word" x={midX} y={midY - 0.35 * u} textAnchor="middle" fontSize={0.85 * u}>{name.toUpperCase()}</text>
        <text className="v1-own-plan-size" x={midX} y={midY + 0.9 * u} textAnchor="middle" fontSize={0.75 * u}>{sizeWords}</text>
        {/* the sizes, drawn as a plan would: across the front, down the right */}
        <line className="v1-own-plan-dim" x1={minX} y1={maxY + 1.6} x2={maxX} y2={maxY + 1.6} strokeWidth={0.05 * u} />
        <text className="v1-own-plan-size" x={midX} y={maxY + 1.6 + 1.2 * u} textAnchor="middle" fontSize={0.75 * u}>{ftWords(polygon ? acrossFt : widthFt)}</text>
        {!polygon ? (
          <>
            <line className="v1-own-plan-dim" x1={maxX + 1.6} y1={minY} x2={maxX + 1.6} y2={maxY} strokeWidth={0.05 * u} />
            <text className="v1-own-plan-size" x={maxX + 1.6 + 0.6 * u} y={midY + 0.3 * u} fontSize={0.75 * u}>{ftWords(depthFt)}</text>
          </>
        ) : null}
        {readOnly
          ? null
          : polygon
            ? handle("across", maxX, midY, `${name}: across`, acrossFt, limits.acrossFt.min, limits.acrossFt.max)
            : [
                handle("width", maxX, midY, shape === "square" ? `${name}: its size` : `${name}: its width`, widthFt, limits.planFt.min, limits.planFt.max),
                handle("depth", midX, maxY, shape === "square" ? `${name}: its size` : `${name}: its depth`, shape === "square" ? widthFt : depthFt, limits.planFt.min, limits.planFt.max),
                handle("corner", maxX, maxY, shape === "square" ? `${name}: its size, from the corner` : `${name}: width and depth together`, shape === "square" ? widthFt : Math.max(widthFt, depthFt), limits.planFt.min, limits.planFt.max),
              ]}
      </svg>
      <p className="v1-own-plan-hint" data-own-plan-hint>
        {readOnly ? `${name[0].toUpperCase()}${name.slice(1)} as it stands: ${sizeWords}.` : polygon ? `Drag the blue handle to make ${name} larger or smaller across — the 3D follows. Half a foot a step.` : `Drag a blue handle: the right side sets the width, the front the depth, the corner both${shape === "square" ? " (it stays square)" : ""} — the 3D follows. Half a foot a step; the arrow keys too.`}
        {against ? "" : ` It stands on its own, away from the house.`}
      </p>
    </div>
  );
}
